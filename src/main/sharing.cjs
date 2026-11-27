'use strict';
// Reaching a shared library from other computers.
//
// Sharing serves the library over plain HTTP on the app's port. For another computer to reach it, three things
// have to line up, and this module takes care of each:
//   1. Windows Firewall must let connections in (a port rule, added with an elevation prompt);
//   2. across the internet the home router must forward the port to this computer — done automatically through
//      UPnP when the router allows it, with the public address reported back; otherwise the reader is told what to
//      forward by hand;
//   3. on the home network other Leaf apps find this one through a small UDP beacon, so nobody types addresses.
// Only Node's built-in modules are used.
const dgram = require('dgram');
const dns = { get promises() { return require('dns').promises; } };   // (2.0: loaded when an address is first looked up)
const net = require('net');
const http = require('http');
const os = require('os');
const { execFile } = require('child_process');

const SSDP_ADDRESS = '239.255.255.250', SSDP_PORT = 1900, BEACON_PORT = 47282, BEACON_MAGIC = 'LEAF-LIBRARY';
const GATEWAY_TYPES = ['urn:schemas-upnp-org:device:InternetGatewayDevice:1', 'urn:schemas-upnp-org:device:InternetGatewayDevice:2', 'urn:schemas-upnp-org:service:WANIPConnection:1', 'urn:schemas-upnp-org:service:WANIPConnection:2', 'urn:schemas-upnp-org:service:WANPPPConnection:1'];
const WAN_SERVICES = ['urn:schemas-upnp-org:service:WANIPConnection:2', 'urn:schemas-upnp-org:service:WANIPConnection:1', 'urn:schemas-upnp-org:service:WANPPPConnection:1'];

// --- Addresses -------------------------------------------------------------------------------------------
function lanAddresses() {
  return Object.values(os.networkInterfaces()).flat().filter(a => a && a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map(a => ({ address: a.address, netmask: a.netmask }));
}
const ipToNumber = ip => ip.split('.').reduce((n, part) => (n << 8) + Number(part), 0) >>> 0;
function sameSubnet(a, b, netmask) { const mask = ipToNumber(netmask); return (ipToNumber(a) & mask) === (ipToNumber(b) & mask); }
function broadcastAddress({ address, netmask }) { const ip = ipToNumber(address), mask = ipToNumber(netmask); const value = (ip | (~mask >>> 0)) >>> 0; return [24, 16, 8, 0].map(shift => (value >>> shift) & 255).join('.'); }
// The local address that faces a given host (the router, another computer): the one on its subnet, else the first.
function addressFacing(host) { const list = lanAddresses(); return (list.find(entry => sameSubnet(entry.address, host, entry.netmask)) || list[0])?.address || null; }

// --- Is an address on the home network? -----------------------------------------------------------------
// True for this computer itself and for the private ranges a home router hands out (10.x, 172.16-31.x, 192.168.x), link-local
// addresses (169.254.x, fe80::) and IPv6 unique-local addresses (fc00::/7). Anything else, including the carrier-grade range
// 100.64.0.0/10, is treated as "not on the home network" (so unknown forms are refused, never allowed).
function isPrivateAddress(address) {
  let text = String(address || '').trim().toLowerCase();
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(text); if (mapped) text = mapped[1];
  if (net.isIPv4(text)) { const [a, b] = text.split('.').map(Number); return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254); }
  if (net.isIPv6(text)) { if (text === '::1') return true; const first = parseInt(text.split(':')[0] || '0', 16); return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80; }
  return false;
}
// Whether a host name or address in a library address points at the home network. A name is looked up first and must resolve
// only to home-network addresses; one that does not resolve at all is let through, since it cannot reach anything (the window
// then reports that the library is not reachable).
async function hostIsLocal(host, lookup = dns.promises.lookup) {
  const name = String(host || '').replace(/^\[|\]$/g, '');
  if (net.isIP(name)) return isPrivateAddress(name);
  if (/^localhost$/i.test(name)) return true;
  let results; try { results = await lookup(name, { all: true }); } catch { return true; }
  return Array.isArray(results) && results.length > 0 && results.every(entry => isPrivateAddress(entry.address));
}

// The same question for the automatic connection method (1.9.23), where a doubt must never count as "home": a name that does not resolve is NOT on the home network.
async function hostIsOnHomeNetwork(host, lookup = dns.promises.lookup) {
  const name = String(host || '').replace(/^\[|\]$/g, '');
  if (net.isIP(name)) return isPrivateAddress(name);
  if (/^localhost$/i.test(name)) return true;
  let results; try { results = await lookup(name, { all: true }); } catch { return false; }
  return Array.isArray(results) && results.length > 0 && results.every(entry => isPrivateAddress(entry.address));
}

// --- Small HTTP helpers ----------------------------------------------------------------------------------
function fetchText(url, { method = 'GET', headers = {}, body = null, timeout = 4000 } = {}) {
  return new Promise((resolve, reject) => {
    let target; try { target = new URL(url); } catch (error) { return reject(error); }
    const request = http.request({ hostname: target.hostname, port: target.port || 80, path: target.pathname + target.search, method, headers: { ...headers, ...(body ? { 'Content-Length': Buffer.byteLength(body) } : {}) }, timeout }, response => {
      const chunks = []; response.on('data', chunk => chunks.push(chunk)); response.on('end', () => resolve({ status: response.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
    });
    request.on('timeout', () => request.destroy(new Error('timed out'))); request.on('error', reject);
    if (body) request.write(body); request.end();
  });
}
const xmlValue = (xml, tag) => { const match = new RegExp('<' + tag + '[^>]*>([\\s\\S]*?)</' + tag + '>', 'i').exec(xml); return match ? match[1].trim() : null; };

// --- UPnP: find the router and forward the port ----------------------------------------------------------
// Sends an SSDP search and collects the description URLs of the gateways that answer.
function discoverGateways(timeout = 2500) {
  return new Promise(resolve => {
    const found = new Set(), socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const finish = () => { try { socket.close(); } catch {} resolve([...found]); };
    socket.on('error', finish);
    socket.on('message', message => { const text = message.toString('utf8'); const location = /^LOCATION:\s*(.+)$/im.exec(text)?.[1]?.trim(); if (location && /^http:\/\//i.test(location)) found.add(location); });
    socket.bind(0, () => {
      try { socket.setBroadcast(true); } catch {}
      for (const type of GATEWAY_TYPES) {
        const search = Buffer.from(['M-SEARCH * HTTP/1.1', 'HOST: ' + SSDP_ADDRESS + ':' + SSDP_PORT, 'MAN: "ssdp:discover"', 'MX: 2', 'ST: ' + type, '', ''].join('\r\n'));
        socket.send(search, 0, search.length, SSDP_PORT, SSDP_ADDRESS, () => {});
      }
      setTimeout(finish, timeout);
    });
  });
}
// Reads a gateway's description and returns the WAN connection service it exposes: {controlURL, serviceType, host}.
async function wanService(location) {
  const { text } = await fetchText(location);
  const base = xmlValue(text, 'URLBase') || new URL(location).origin;
  for (const serviceType of WAN_SERVICES) {
    const block = new RegExp('<service>(?:(?!</service>)[\\s\\S])*?<serviceType>\\s*' + serviceType.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*</serviceType>[\\s\\S]*?</service>', 'i').exec(text);
    const controlPath = block && xmlValue(block[0], 'controlURL');
    if (controlPath) return { controlURL: new URL(controlPath, base + (base.endsWith('/') ? '' : '/')).href, serviceType, host: new URL(location).hostname };
  }
  return null;
}
async function soap(service, action, args = {}) {
  const body = '<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:' + action + ' xmlns:u="' + service.serviceType + '">' + Object.entries(args).map(([key, value]) => '<' + key + '>' + String(value).replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c])) + '</' + key + '>').join('') + '</u:' + action + '></s:Body></s:Envelope>';
  const { status, text } = await fetchText(service.controlURL, { method: 'POST', body, headers: { 'Content-Type': 'text/xml; charset="utf-8"', SOAPAction: '"' + service.serviceType + '#' + action + '"' } });
  if (status !== 200) { const code = xmlValue(text, 'errorCode'), description = xmlValue(text, 'errorDescription'); throw new Error('The router refused ' + action + (code ? ' (' + code + (description ? ' ' + description : '') + ')' : '') + '.'); }
  return text;
}
// Forwards `port` on the router to this computer. Resolves {publicUrl, gateway, internal, lease} or throws.
async function mapPort(port, { lease = 3600, description = 'Leaf Book Library' } = {}) {
  const locations = await discoverGateways();
  if (!locations.length) throw new Error('No router that supports automatic port forwarding (UPnP) answered on this network.');
  let lastError = null;
  for (const location of locations) {
    try {
      const service = await wanService(location);
      if (!service) continue;
      const internal = addressFacing(service.host);
      if (!internal) throw new Error('No network address on this computer faces the router.');
      const args = { NewRemoteHost: '', NewExternalPort: port, NewProtocol: 'TCP', NewInternalPort: port, NewInternalClient: internal, NewEnabled: 1, NewPortMappingDescription: description, NewLeaseDuration: lease };
      try { await soap(service, 'AddPortMapping', args); }
      catch (error) { if (!/725/.test(error.message)) throw error; await soap(service, 'AddPortMapping', { ...args, NewLeaseDuration: 0 }); } // some routers only accept permanent leases
      const external = xmlValue(await soap(service, 'GetExternalIPAddress'), 'NewExternalIPAddress');
      if (!external || /^(?:0\.0\.0\.0|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(external)) throw new Error('The router forwarded the port, but it sits behind another router (address ' + (external || 'unknown') + '), so the library cannot be reached from the internet without forwarding on that router too.');
      return { publicUrl: 'http://' + external + ':' + port, publicAddress: external, gateway: service.host, internal, lease };
    } catch (error) { lastError = error; }
  }
  throw lastError || new Error('The router did not offer port forwarding.');
}
async function unmapPort(port) {
  const locations = await discoverGateways(1500);
  for (const location of locations) { try { const service = await wanService(location); if (service) await soap(service, 'DeletePortMapping', { NewRemoteHost: '', NewExternalPort: port, NewProtocol: 'TCP' }); } catch {} }
}
// Asks a public service what address this computer appears from, for the manual-forwarding instructions.
function publicAddress() {
  return new Promise(resolve => {
    const request = http.get({ hostname: 'api.ipify.org', path: '/', timeout: 4000 }, response => { const chunks = []; response.on('data', chunk => chunks.push(chunk)); response.on('end', () => { const text = Buffer.concat(chunks).toString('utf8').trim(); resolve(/^\d{1,3}(?:\.\d{1,3}){3}$/.test(text) ? text : null); }); });
    request.on('timeout', () => request.destroy()); request.on('error', () => resolve(null));
  });
}

// --- Windows Firewall ------------------------------------------------------------------------------------
const RULE_NAME = 'Leaf Book Library';
function run(file, args, options = {}) { return new Promise(resolve => execFile(file, args, { windowsHide: true, timeout: 20000, ...options }, (error, stdout, stderr) => resolve({ error, stdout: String(stdout || ''), stderr: String(stderr || '') }))); }
// 'allowed', 'blocked' (no rule for our port) or 'unknown' (not Windows, or the check failed).
async function firewallStatus(port) {
  if (process.platform !== 'win32') return 'unknown';
  const { error, stdout } = await run('netsh', ['advfirewall', 'firewall', 'show', 'rule', 'name=' + RULE_NAME, 'verbose']);
  if (error) return 'unknown';
  return new RegExp('LocalPort:\\s*' + port + '\\b', 'i').test(stdout) && /Action:\s*Allow/i.test(stdout) && /Enabled:\s*Yes/i.test(stdout) ? 'allowed' : 'blocked';
}
// Adds an inbound rule for the port. Windows asks for permission (an elevation prompt) because the rule is system-wide.
async function allowThroughFirewall(port) {
  if (process.platform !== 'win32') throw new Error('Firewall rules are only managed on Windows.');
  const script = "$rule = 'advfirewall firewall add rule name=\"" + RULE_NAME + "\" dir=in action=allow protocol=TCP localport=" + port + " profile=private,domain,public enable=yes'; " +
    "Start-Process -FilePath netsh -ArgumentList $rule -Verb RunAs -Wait -WindowStyle Hidden";
  const { error, stderr } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { timeout: 120000 });
  if (error) throw new Error(/canceled|cancelled|denied/i.test(stderr + error.message) ? 'Windows did not get permission to add the firewall rule.' : 'The firewall rule could not be added: ' + (stderr.trim() || error.message));
  const status = await firewallStatus(port);
  if (status !== 'allowed') throw new Error('The firewall rule was not added. You can add it yourself in Windows Defender Firewall: allow inbound TCP port ' + port + '.');
  return status;
}

// --- Finding other Leaf libraries on the home network -----------------------------------------------------
// The beacon announces this library every few seconds by UDP broadcast; every Leaf app listens on the same port and
// keeps a list of the libraries it has heard from recently. A query ("who is there?") makes hosts answer at once.
function startBeacon(describe, localOnly = () => false) {
  let socket = null, timer = null, closed = false;
  const announce = target => {
    if (!socket) return;
    const info = describe(); if (!info) return;
    const message = Buffer.from(JSON.stringify({ magic: BEACON_MAGIC, kind: 'here', ...info }));
    const targets = target ? [target] : lanAddresses().filter(entry => !localOnly() || isPrivateAddress(entry.address)).map(entry => ({ address: broadcastAddress(entry), port: BEACON_PORT }));
    for (const { address, port } of targets) socket.send(message, 0, message.length, port, address, () => {});
  };
  const open = () => {
    socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    socket.on('error', () => { try { socket.close(); } catch {} socket = null; if (!closed) setTimeout(open, 15000); });
    socket.on('message', (message, remote) => { try { if (localOnly() && !isPrivateAddress(remote.address)) return; const data = JSON.parse(message.toString('utf8')); if (data.magic === BEACON_MAGIC && data.kind === 'query') announce({ address: remote.address, port: remote.port }); } catch {} });
    socket.bind(BEACON_PORT, () => { try { socket.setBroadcast(true); } catch {} announce(); });
  };
  open(); timer = setInterval(() => announce(), 5000);
  return { stop() { closed = true; clearInterval(timer); try { socket?.close(); } catch {} socket = null; }, announce: () => announce() };
}
// Listens for beacons; `heard(info, address)` is called for every announcement.
function startListener(heard, localOnly = () => false) {
  let socket = null, closed = false;
  const open = () => {
    socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    socket.on('error', () => { try { socket.close(); } catch {} socket = null; if (!closed) setTimeout(open, 15000); });
    socket.on('message', (message, remote) => { try { if (localOnly() && !isPrivateAddress(remote.address)) return; const data = JSON.parse(message.toString('utf8')); if (data.magic === BEACON_MAGIC && data.kind === 'here') heard(data, remote.address); } catch {} });
    socket.bind(BEACON_PORT, () => { try { socket.setBroadcast(true); } catch {} });
  };
  open();
  const query = () => { if (!socket) return; const message = Buffer.from(JSON.stringify({ magic: BEACON_MAGIC, kind: 'query' })); for (const entry of lanAddresses().filter(item => !localOnly() || isPrivateAddress(item.address))) socket.send(message, 0, message.length, BEACON_PORT, broadcastAddress(entry), () => {}); };
  return { stop() { closed = true; try { socket?.close(); } catch {} socket = null; }, query };
}

module.exports = { isPrivateAddress, hostIsLocal, hostIsOnHomeNetwork, lanAddresses, addressFacing, mapPort, unmapPort, publicAddress, firewallStatus, allowThroughFirewall, startBeacon, startListener, BEACON_PORT };
