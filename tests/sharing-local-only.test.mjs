// Run with: node --test
// "Local network only": which addresses count as the home network, and that the mode holds where connections arrive, where the router is asked,
// and where a library is opened. Since 1.9.23 it is not a setting: Leaf switches it by itself (the second half of this file). main.cjs needs Electron, so its functions are cut out of the source text and run against stand-ins (no sockets, no router).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const realSharing = require('../src/main/sharing.cjs');
const { isPrivateAddress, hostIsLocal } = realSharing;
const main = fs.readFileSync(new URL('../src/main/main.cjs', import.meta.url), 'utf8');
const count = (text, needle) => text.split(needle).length - 1;
// the source of one top-level function, found by name (braces are balanced in the ones used here)
function functionSource(name) {
  const start = main.search(new RegExp('^(?:async )?function ' + name + '\\(', 'm')); assert.ok(start >= 0, name + ' exists');
  let depth = 0, i = main.indexOf('{', main.indexOf(')', start));
  for (const first = i; i < main.length; i++) { if (main[i] === '{') depth++; else if (main[i] === '}' && --depth === 0) return main.slice(start, i + 1); }
  throw new Error('unbalanced ' + name);
}

test('private, loopback and link-local addresses are the home network', () => {
  for (const address of ['192.168.1.20', '192.168.0.1', '10.0.0.5', '10.255.255.254', '172.16.0.1', '172.31.255.1', '169.254.10.10', '127.0.0.1', '::1', 'fe80::1', 'fe80::abcd%12', 'fc00::1', 'fd12:3456:789a::1', '::ffff:192.168.1.7', '::ffff:10.1.2.3', '::FFFF:127.0.0.1'])
    assert.equal(isPrivateAddress(address), true, address);
});

test('public addresses, the carrier-grade range and odd input are not', () => {
  for (const address of ['8.8.8.8', '203.0.113.4', '172.15.0.1', '172.32.0.1', '192.167.1.1', '192.169.1.1', '11.0.0.1', '100.64.0.1', '100.127.255.254', '0.0.0.0', '169.253.1.1', '2001:db8::1', '2606:4700::1111', '::ffff:8.8.8.8', '::ffff:203.0.113.4', '::', 'fec0::1', 'fbff::1', '', undefined, null, 'localhost', '192.168.1', '192.168.1.1.1', '192.168.1.256', 'not an address'])
    assert.equal(isPrivateAddress(address), false, String(address));
});

test('a library address is local when it is a home-network address or a name that resolves only to one', async () => {
  const lookup = table => async name => { if (!(name in table)) throw Object.assign(new Error('not found'), { code: 'ENOTFOUND' }); return table[name].map(address => ({ address, family: address.includes(':') ? 6 : 4 })); };
  const table = { 'desk.local': ['192.168.1.20'], 'mixed.example': ['192.168.1.20', '203.0.113.4'], 'far.example': ['203.0.113.4'], 'empty.example': [] };
  assert.equal(await hostIsLocal('192.168.1.20', lookup(table)), true);
  assert.equal(await hostIsLocal('203.0.113.4', lookup(table)), false);
  assert.equal(await hostIsLocal('[::1]', lookup(table)), true);
  assert.equal(await hostIsLocal('[2001:db8::1]', lookup(table)), false);
  assert.equal(await hostIsLocal('localhost', lookup(table)), true);
  assert.equal(await hostIsLocal('desk.local', lookup(table)), true);
  assert.equal(await hostIsLocal('mixed.example', lookup(table)), false, 'one public answer is enough to refuse');
  assert.equal(await hostIsLocal('far.example', lookup(table)), false);
  assert.equal(await hostIsLocal('empty.example', lookup(table)), false);
  assert.equal(await hostIsLocal('nowhere.example', lookup(table)), true, 'a name that does not resolve cannot reach anything');
});

test('the beacon and the listener take the option as a getter and keep to home-network addresses', () => {
  const sharingSource = fs.readFileSync(new URL('../src/main/sharing.cjs', import.meta.url), 'utf8');
  assert.match(sharingSource, /function startBeacon\(describe, localOnly = \(\) => false\)/);
  assert.match(sharingSource, /function startListener\(heard, localOnly = \(\) => false\)/);
  assert.equal(count(sharingSource, 'localOnly() && !isPrivateAddress(remote.address)'), 2, 'both refuse datagrams from public addresses');
  assert.equal(count(sharingSource, '!localOnly() || isPrivateAddress('), 2, 'both broadcast only on home-network interfaces');
  assert.match(main, /\(\) => networkLocalOnly\);\n\}/, 'the listener is given the option');
  assert.match(main, /books: catalog\.length \}\), \(\) => networkLocalOnly\);/, 'the beacon is given the option');
  assert.match(main, /!a\.address\.startsWith\('169\.254\.'\) && \(!networkLocalOnly \|\| sharing\.isPrivateAddress\(a\.address\)\)/, 'the addresses shown are ones the option lets in');
});

test('the router and the public-address service are asked from one place only, behind the option', () => {
  assert.equal(count(main, 'sharing.mapPort('), 1, 'every other path (timer, retry, start) must go through establishInternetAccess()');
  assert.equal(count(main, 'sharing.publicAddress('), 1);
  const establish = functionSource('establishInternetAccess');
  const guard = establish.indexOf('if (networkLocalOnly) {'), map = establish.indexOf('sharing.mapPort('), lookup = establish.indexOf('sharing.publicAddress(');
  assert.ok(guard > 0 && map > guard && lookup > guard, 'no port forward request and no public-address lookup before the guard');
  assert.match(establish.slice(guard, map), /return;/, 'the guard returns');
  assert.match(main, /enabled: networkEnabled, localOnly: networkLocalOnly, port/, 'the dialog is told the option');
});

test('the server: routing is case-sensitive, the gate comes before the body parser, and the settings request is for this computer and booleans only', () => {
  const start = main.slice(main.indexOf('async function startServer()'));
  assert.ok(start.indexOf("web.set('case sensitive routing', true)") > 0 && start.indexOf("web.set('case sensitive routing', true)") < start.indexOf('web.use('), 'set before the first web.use');
  const guardAt = start.indexOf('web.use(loopbackHostGuard)'), gateAt = start.indexOf('web.use(accessGate)'), jsonAt = start.indexOf('web.use(express.json(');
  assert.ok(guardAt > 0 && gateAt > guardAt && jsonAt > gateAt, 'host guard, then gate, then the body is read');
  assert.ok(jsonAt < start.indexOf("web.get('/api/state'"), 'and all before the routes');
  assert.ok(!/x-forwarded-for/i.test(main), 'the address is the socket\'s, never a header a caller can set');
  const put = start.slice(start.indexOf("web.put('/api/settings/network'"), start.indexOf("web.put('/api/settings/library'"));
  assert.match(put, /if \(!localRequest\(req\)\) return res\.status\(403\)/);
  assert.match(put, /typeof body\[key\] !== 'boolean'/);
  assert.doesNotMatch(put, /body\.localOnly|wasLocalOnly/, 'the settings request has no "local only" any more (1.9.23): Leaf chooses by itself');
  assert.match(start, /web\.use\(\(error, _req, res, _next\) =>/, 'a request that fails to parse gets a plain answer, not a stack trace');
});

test('connecting to a library on another computer: any address may be used (the connection follows the address); only LEAF_LOCAL_ONLY=1 keeps it to the home network; there is no window to open', () => {
  assert.doesNotMatch(main, /openRemoteLibrary/, 'a library on another computer is shown in this computer\'s own window: nothing opens a second one');
  const line = main.split('\n').find(text => text.trimStart().startsWith('allowHost: async url =>')); assert.ok(line, 'the connection asks before it connects');
  const check = new Function('forceLocalOnly', 'sharing', 'ownAddress', 'return ' + line.trim().replace(/^allowHost: /, '').replace(/,$/, ''));
  const publicHost = { hostIsLocal: async host => /^(192\.168\.|10\.)/.test(host) };
  return (async () => {
    assert.match(await check(true, publicHost, () => false)('http://203.0.113.4:47281'), /LEAF_LOCAL_ONLY=1/, 'a library on the internet is refused while Leaf is started with it');
    assert.equal(await check(true, publicHost, () => false)('http://192.168.1.20:47281'), null, 'one on the home network is fine');
    assert.equal(await check(false, publicHost, () => false)('http://203.0.113.4:47281'), null, 'by default the internet is allowed, even while a computer on the home network uses this library');
    assert.equal(await check(false, publicHost, () => true)('http://192.168.1.5:47281'), 'That is the address of this computer\'s own library.');
    assert.match(main, /networkLocalOnly = false/); assert.doesNotMatch(main, /saved\.networkLocalOnly/, 'nothing about it is loaded'); assert.doesNotMatch(main, /networkEnabled, networkLocalOnly, networkPin, serverPort/, 'and nothing about it is saved');
  })();
});
// ---- the access gate, run for real -------------------------------------------------------------------------------
function gateWorld({ enabled = true, localOnly = true, port = 47281 } = {}) {
  const code = ['localRequest', 'safeEqual', 'accessGate', 'loopbackHostGuard'].map(functionSource).join('\n') +
    `\nlet networkEnabled = ${enabled}, networkLocalOnly = ${localOnly}, networkSession = 'sess', serverPort = ${port};\nreturn { accessGate, loopbackHostGuard, set(o) { if ('localOnly' in o) networkLocalOnly = o.localOnly; if ('enabled' in o) networkEnabled = o.enabled; } };`;
  const api = new Function('crypto', 'sharing', code)(crypto, realSharing);
  const run = (middleware, { remote = '192.168.1.9', url = '/api/state', method = 'GET', cookie = '', host } = {}) => {
    let out = 'next'; const res = { status(c) { out = c; return this; }, send() { return this; }, json() { return this; }, sendStatus(c) { out = c; return this; }, setHeader() {} };
    middleware({ socket: { remoteAddress: remote }, method, path: url, headers: { ...(cookie ? { cookie } : {}), ...(host ? { host } : {}) } }, res, () => { out = 'next'; });
    return out;
  };
  return { api, gate: o => run(api.accessGate, o), guard: o => run(api.loopbackHostGuard, o) };
}

test('the gate refuses a public address before anything else, and lets the home network through to the PIN check', () => {
  const w = gateWorld();
  for (const remote of ['203.0.113.4', '::ffff:203.0.113.4', '100.64.1.1', null]) { assert.equal(w.gate({ remote }), 403, String(remote)); assert.equal(w.gate({ remote, url: '/api/remote/login', method: 'POST' }), 403); assert.equal(w.gate({ remote, url: '/' }), 403, 'not even the page'); }
  assert.equal(w.gate({ remote: '192.168.1.9' }), 401, 'the home network still needs the PIN');
  assert.equal(w.gate({ remote: '192.168.1.9', cookie: 'leaf_session=sess' }), 'next');
  assert.equal(w.gate({ remote: '192.168.1.9', url: '/api/remote/login', method: 'POST' }), 'next', 'the login itself is open');
  assert.equal(w.gate({ remote: '127.0.0.1' }), 'next', 'this computer is always let in');
  w.api.set({ localOnly: false }); assert.equal(w.gate({ remote: '203.0.113.4' }), 401, 'option off: the old behaviour (the PIN decides)');
  w.api.set({ enabled: false }); assert.equal(w.gate({ remote: '192.168.1.9' }), 403, 'sharing off: nobody else');
});

test('the API cannot be reached without the PIN by changing the case or adding slashes to its path', () => {
  const w = gateWorld({ localOnly: false });
  for (const url of ['/API/state', '/Api/state', '/aPI/state', '//api/state', '///API/state', '/api', '/API', '/API/settings/network', '/Api/Book/0123/file'])
    assert.equal(w.gate({ remote: '192.168.1.9', url }), 401, url);
  for (const url of ['/API/settings/network', '/Api/settings/library', '//api/settings/network', '/api/settings/network', '/api/settings/theme', '/API/settings/theme'])
    assert.equal(w.gate({ remote: '192.168.1.9', url, method: 'PUT' }), 403, 'PUT ' + url);
  assert.equal(w.gate({ remote: '192.168.1.9', url: '/api/settings/theme', method: 'PUT', cookie: 'leaf_session=sess' }), 403, 'the colours of Settings > Customization are not on the list of writes another computer may do, PIN or not');
  assert.equal(w.gate({ remote: '192.168.1.9', url: '/API/book/0123abcd/progress', method: 'POST', cookie: 'leaf_session=sess' }), 403, 'the writes another computer may do are matched exactly, not by a look-alike');
  assert.equal(w.gate({ remote: '192.168.1.9', url: '/assets/index.js' }), 'next', 'ordinary files are still served');
});

test('a request from this computer must name this computer in its Host header', () => {
  const w = gateWorld({ port: 47391 });
  for (const host of ['127.0.0.1:47391', 'localhost:47391', 'LOCALHOST:47391', '[::1]:47391', undefined]) assert.equal(w.guard({ remote: '127.0.0.1', host }), 'next', String(host));
  for (const host of ['attacker.example.com:47391', 'attacker.example.com', '127.0.0.1', '127.0.0.1:1234', 'localhost.evil.example:47391', '203.0.113.4:47391']) assert.equal(w.guard({ remote: '127.0.0.1', host }), 403, host);
  assert.equal(w.guard({ remote: '192.168.1.9', host: '192.168.1.5:47391' }), 'next', 'other computers are the gate\'s business, not the guard\'s');
});

// ---- the sharing state machine, run for real ---------------------------------------------------------------------
// (1.9.23: "Local network only" is not a setting any more. It switches itself: on while a computer on the home network uses this library or this computer uses a library on the home network, off when none does.)
const seg = main.slice(main.indexOf('const instanceId'), main.indexOf('// The one host connection of this computer.'));
const handlerSrc = main.slice(main.indexOf("  web.put('/api/settings/network', "), main.indexOf("  web.put('/api/settings/library'"));
function world({ enabled = false, hold = false, failMap = false } = {}) {
  const log = [], timers = new Map(); let id = 0, release = null; const renewals = () => [...timers.values()].filter(x => x.ms === 30 * 60 * 1000);
  const landed = { publicUrl: 'http://203.0.113.9:47281', publicAddress: '203.0.113.9', gateway: '192.168.1.1', internal: '192.168.1.2' };
  const sharing = {
    isPrivateAddress: realSharing.isPrivateAddress, hostIsLocal: realSharing.hostIsLocal,
    startListener: () => ({ stop() {}, query() {} }), startBeacon: () => ({ stop() { log.push('beacon.stop'); } }),
    firewallStatus: async () => 'allowed', allowThroughFirewall: async () => {}, lanAddresses: () => [{ address: '192.168.1.2' }],
    mapPort: () => { log.push('mapPort'); if (failMap) return Promise.reject(new Error('no router')); if (!hold) return Promise.resolve(landed); return new Promise(resolve => { release = () => { log.push('landed'); resolve(landed); }; }); },
    unmapPort: async () => { log.push('unmapPort'); }, publicAddress: async () => { log.push('publicAddress'); return '203.0.113.9'; }
  };
  const ctx = { local: true };
  const code = 'let networkEnabled = ' + enabled + ", networkLocalOnly = false, networkPin = 'PIN', serverPort = 47281, server = { address: () => ({ port: 47281 }) }, libraryPaths = [], catalog = [], hostConn = { publicState: () => ({ saved: false, status: 'none' }) };\n" +
    "function rootFolderName() { return 'x'; } function persist() {} function networkUrls() { return []; } function rebindNetworkServer() {} function localRequest() { return ctx.local; }\nlet networkSession = 'sess';\n" +
    ['safeEqual', 'accessGate', 'noteClient'].map(functionSource).join('\n') + '\n' + seg +
    '\nconst web = { put(route, fn) { ctx.handler = fn; } };\n' + handlerSrc +
    '\nctx.api = { startSharing, sharingState, sharingStatus, noteClientAddress, applyAutoNetwork, wantLocalOnly, localReason, autoNet, AUTO_ACTIVE_MS, askedByPublicAddress, gate: accessGate, note: noteClient, force(value) { forceLocalOnly = value; }, get timer() { return mappingTimer; }, get state() { return { networkEnabled, networkLocalOnly }; } };';
  // (the environment of the machine that runs the tests is not the program's: LEAF_LOCAL_ONLY=1 set here must not change what is tested)
  new Function('ctx', 'crypto', 'os', 'sharing', 'path', 'setTimeout', 'clearTimeout', 'console', 'process', code)(ctx, crypto, os, sharing, path,
    (fn, ms) => { timers.set(++id, { fn, ms }); return id; }, tid => timers.delete(tid), { info() {}, warn() {} }, { env: {} });
  const put = body => { const res = { code: 200, payload: null, on(e, f) { if (e === 'finish') this.finish = f; }, json(v) { this.payload = v; }, status(c) { this.code = c; return this; } }; ctx.handler({ body }, res); if (res.code === 200) res.finish(); return res; };
  return { log, timers, renewals, put, ctx, api: ctx.api, release: () => release(), home: (address = '192.168.1.9', now, host) => ctx.api.noteClientAddress(address, now, host) };
}
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setImmediate(r)); };

test('with the home network in use and sharing on, no request ever reaches the router or the public-address service', async () => {
  for (const e of [false, true])
    for (const body of [{ enabled: true }, {}, { enabled: true }, { localOnly: false }]) {
      const w = world({ enabled: e }); w.home(); if (e) w.api.startSharing(); await settle(); w.log.length = 0;
      w.put(body); await settle(); w.home(); await settle();
      assert.equal(w.api.state.networkLocalOnly, true, JSON.stringify([e, body]));
      if (w.api.state.networkEnabled) {
        assert.ok(!w.log.includes('mapPort') && !w.log.includes('publicAddress'), JSON.stringify([e, body, w.log]));
        assert.equal(w.api.sharingState.internet.status, 'local-only');
        assert.equal(w.api.sharingStatus().localOnly, true);
        assert.equal(w.renewals().length, 0, 'no lease-renewal timer');
      }
    }
});

test('a computer on the home network that starts using the library while this app\'s port forward is in place has it removed, and the renewal timer cannot bring it back', async () => {
  const w = world({ enabled: true }); w.api.startSharing(); await settle();
  assert.equal(w.api.sharingState.internet.status, 'mapped'); assert.ok(w.api.timer, 'a renewal timer is running');
  const stale = w.renewals()[0].fn; w.log.length = 0;
  w.home(); await settle();
  assert.deepEqual(w.log, ['unmapPort']); assert.equal(w.renewals().length, 0); assert.equal(w.api.sharingState.internet.status, 'local-only');
  stale(); await settle();
  assert.deepEqual(w.log, ['unmapPort'], 'a timer that already fired its callback cannot map again');
});

test('a forward that lands after a home-network computer began using the library is taken back, and the delete goes out after the add', async () => {
  const w = world({ enabled: true, hold: true }); w.api.startSharing(); await settle();
  assert.equal(w.api.sharingState.internet.status, 'checking');
  w.log.length = 0; w.home(); await settle();
  assert.deepEqual(w.log, [], 'nothing to delete yet: the router has not answered');
  w.release(); await settle();
  assert.deepEqual(w.log, ['landed', 'unmapPort'], 'the delete follows the add');
  assert.equal(w.api.sharingState.internet.status, 'local-only', 'the status stays "local-only", it is never overwritten with "mapped"');
});

test('a forward that lands after sharing was switched off is taken back too', async () => {
  const w = world({ enabled: true, hold: true }); w.api.startSharing(); await settle(); w.log.length = 0;
  w.put({ enabled: false }); await settle(); w.release(); await settle();
  assert.deepEqual(w.log.filter(x => x !== 'beacon.stop'), ['landed', 'unmapPort']);
  assert.equal(w.api.sharingState.internet.status, 'off');
});

test('only a forward this app made is deleted: with none in place, a home-network computer connecting does not contact the router', async () => {
  const w = world({ enabled: true, failMap: true }); w.api.startSharing(); await settle();
  assert.equal(w.api.sharingState.internet.status, 'manual'); w.log.length = 0;
  w.home(); await settle();
  assert.ok(!w.log.includes('unmapPort') && !w.log.includes('mapPort'), JSON.stringify(w.log));
});

test('with no home-network computer connected, the settings request still renews the port forward (the old behaviour)', async () => {
  const w = world({ enabled: true }); w.api.startSharing(); await settle(); w.log.length = 0;
  w.put({ enabled: true }); await settle();
  assert.deepEqual(w.log, ['mapPort']);
});

test('the settings request takes the sharing switch only (true or false) from this computer only, and has no "local only" any more', async () => {
  const w = world({ enabled: false });
  for (const body of [{ enabled: 1 }, { enabled: '' }, { enabled: 'true' }, { enabled: null }]) { const r = w.put(body); assert.equal(r.code, 400, JSON.stringify(body)); assert.deepEqual(w.api.state, { networkEnabled: false, networkLocalOnly: false }); }
  w.ctx.local = false; assert.equal(w.put({ enabled: true }).code, 403); assert.equal(w.api.state.networkEnabled, false, 'another computer cannot switch sharing on'); w.ctx.local = true;
  w.put({ localOnly: true }); await settle(); assert.deepEqual(w.api.state, { networkEnabled: false, networkLocalOnly: false }, 'a "localOnly" in the request does nothing');
  w.put({ enabled: true }); await settle(); assert.deepEqual(w.api.state, { networkEnabled: true, networkLocalOnly: false });
  w.home(); await settle(); assert.deepEqual(w.api.state, { networkEnabled: true, networkLocalOnly: true }, 'a home-network computer is what switches it on');
  w.put({ enabled: false }); await settle(); assert.deepEqual(w.api.state, { networkEnabled: false, networkLocalOnly: true }, 'sharing off leaves what Leaf chose as it was');
});

test('the home network is chosen while a computer on it was heard within the last three minutes, and the internet is asked for again when none was', async () => {
  const w = world({ enabled: true }); w.api.startSharing(); await settle(); const T = Date.now(), window = w.api.AUTO_ACTIVE_MS;
  assert.equal(w.api.state.networkLocalOnly, false, 'nothing seen yet: the old default, the router is asked');
  assert.equal(w.api.sharingState.internet.status, 'mapped'); w.log.length = 0;
  w.home('192.168.1.9', T); await settle();
  assert.equal(w.api.state.networkLocalOnly, true); assert.equal(w.api.localReason(), 'clients'); assert.deepEqual(w.log, ['unmapPort']);
  w.api.applyAutoNetwork(T + window - 1); await settle(); assert.equal(w.api.state.networkLocalOnly, true, 'still in use just before the three minutes are out');
  w.log.length = 0; w.api.applyAutoNetwork(T + window + 1); await settle();
  assert.equal(w.api.state.networkLocalOnly, false, 'nobody on the home network any more'); assert.deepEqual(w.log, ['mapPort']); assert.equal(w.api.sharingState.internet.status, 'mapped'); assert.equal(w.api.localReason(), '');
  w.home('192.168.1.9', T + window + 5000); await settle(); assert.equal(w.api.state.networkLocalOnly, true, 'and again when one is back');
});

test('a computer from outside the home network that uses the library keeps it open to the internet, whoever else is on the home network', async () => {
  const w = world({ enabled: true }); w.api.startSharing(); await settle(); const T = Date.now(), window = w.api.AUTO_ACTIVE_MS;
  w.home('203.0.113.4', T); await settle(); assert.equal(w.api.state.networkLocalOnly, false, 'a public address is no reason to stay on the home network');
  w.log.length = 0; w.home('192.168.1.9', T + 1000); await settle();
  assert.equal(w.api.state.networkLocalOnly, false, 'the home computer joins: the one from outside stays connected');
  assert.ok(!w.log.includes('unmapPort'), 'the forward it uses is not taken away');
  w.api.applyAutoNetwork(T + window + 500); await settle(); assert.equal(w.api.state.networkLocalOnly, true, 'the one from outside is gone (three minutes), the home computer is still heard');
  for (const address of ['::ffff:203.0.113.4', '100.64.1.1', '2001:db8::1']) { const x = world({ enabled: true }); x.home(address, T); assert.ok(x.api.autoNet.wanClientAt === T && x.api.autoNet.lanClientAt === 0, address + ' is outside the home network'); }
  for (const address of ['192.168.1.9', '10.0.0.5', '172.16.4.4', '::ffff:192.168.1.9', 'fe80::1', 'fd12::1']) { const x = world({ enabled: true }); x.home(address, T); assert.ok(x.api.autoNet.lanClientAt === T && x.api.autoNet.wanClientAt === 0, address + ' is on the home network'); }
});

test('this computer stays on the home network while the library it is connected to is on the home network, and says why', async () => {
  const w = world({ enabled: true }); w.api.startSharing(); await settle(); const T = Date.now();
  w.api.autoNet.hostHomeAt = T; w.api.applyAutoNetwork(T); await settle();
  assert.equal(w.api.state.networkLocalOnly, true); assert.equal(w.api.localReason(), 'host'); assert.equal(w.api.sharingStatus().localReason, 'host');
  w.api.applyAutoNetwork(T + w.api.AUTO_ACTIVE_MS + 1); await settle(); assert.equal(w.api.state.networkLocalOnly, false, 'the connection is gone for three minutes');
});

test('LEAF_LOCAL_ONLY=1 keeps it on the home network always (the old box, for anyone who wants no router request ever)', async () => {
  const w = world({ enabled: true }); w.api.force(true); w.api.applyAutoNetwork(); w.api.startSharing(); await settle();
  assert.equal(w.api.state.networkLocalOnly, true); assert.equal(w.api.localReason(), 'forced'); assert.ok(!w.log.includes('mapPort'));
  w.api.applyAutoNetwork(Date.now() + 10 * 60 * 1000); assert.equal(w.api.state.networkLocalOnly, true, 'time does not end it');
  assert.match(main, /let forceLocalOnly = process\.env\.LEAF_LOCAL_ONLY === '1';\nnetworkLocalOnly = forceLocalOnly;/, 'started with it, the very first sharing already keeps to the home network');
});

test('which requests count as a computer using the library: the API with the session of a connected computer, from another address', () => {
  const noted = [];
  const run = (req, { local = false } = {}) => {
    const fn = new Function('localRequest', 'safeEqual', 'networkSession', 'noteClientAddress', functionSource('noteClient') + '\nreturn noteClient;')(() => local, (a, b) => a === b, 'sess', address => noted.push(address));
    let nexted = false; fn({ path: '/api/state', headers: {}, socket: { remoteAddress: '192.168.1.9' }, ...req }, {}, () => { nexted = true; }); return nexted;
  };
  assert.equal(run({ headers: { cookie: 'leaf_session=sess' } }), true); assert.deepEqual(noted, ['192.168.1.9']);
  noted.length = 0;
  run({ headers: { cookie: 'a=b; leaf_session=sess' }, path: '//API/book/1/progress', socket: { remoteAddress: '203.0.113.4' } }); assert.deepEqual(noted, ['203.0.113.4'], 'the path is read the way the gate reads it');
  noted.length = 0;
  assert.equal(run({ headers: { cookie: 'leaf_session=wrong' } }), true, 'it never refuses anything: the gate does'); assert.deepEqual(noted, [], 'a wrong session is nobody');
  assert.equal(run({ headers: {} }), true); assert.equal(run({ path: '/assets/index.js', headers: { cookie: 'leaf_session=sess' } }), true); assert.deepEqual(noted, [], 'no session, or a file of the page: nobody');
  assert.equal(run({ headers: { cookie: 'leaf_session=%E0%A4%A' } }), true); assert.deepEqual(noted, [], 'a cookie that cannot be read is nobody, and does not stop the request');
  assert.equal(run({ headers: { cookie: 'leaf_session=sess' } }, { local: true }), true); assert.deepEqual(noted, [], 'this computer\'s own window is not a computer on the network');
  const start = main.slice(main.indexOf('async function startServer()'));
  assert.ok(start.indexOf('web.use(loopbackHostGuard);\n  web.use(noteClient); web.use(accessGate);') > 0 && start.indexOf('web.use(accessGate)') < start.indexOf('web.use(express.json('), 'after the Host guard, BEFORE the gate (a session from outside counts even when its request is refused), and before the body is read');
  assert.match(start, /noteClientAddress\(req\.socket\.remoteAddress, Date\.now\(\), req\.headers\.host\);\n    res\.setHeader\('Set-Cookie'/, 'a login that was accepted counts at once');
  assert.ok(start.indexOf('if (!pairingPin.matches(req.body?.pin') < start.indexOf('noteClientAddress(req.socket.remoteAddress, Date.now(), req.headers.host);'), 'only after the PIN matched');
  assert.ok(functionSource('noteClient').includes('noteClientAddress(req.socket.remoteAddress, Date.now(), req.headers.host)'), 'what the request asked for is looked at too');
});

test('the library this computer is connected to: on the home network, or not (looked at every few seconds)', async () => {
  const make = (state, local) => {
    const sharing = { hostIsOnHomeNetwork: async host => { if (local === 'throw') throw new Error('dns'); return local; } };
    const autoNet = { hostNetwork: 'x', hostHomeAt: 0 };
    const hostConn = { publicState: () => state };
    const fn = new Function('hostConn', 'sharing', 'autoNet', functionSource('refreshHostNetwork') + '\nreturn refreshHostNetwork;')(hostConn, sharing, autoNet);
    return { fn, autoNet };
  };
  let w = make({ saved: true, status: 'connected', url: 'http://192.168.1.20:47281' }, true); await w.fn(); assert.equal(w.autoNet.hostNetwork, 'home'); assert.ok(w.autoNet.hostHomeAt > 0);
  w = make({ saved: true, status: 'connected', url: 'http://203.0.113.4:47281' }, false); await w.fn(); assert.equal(w.autoNet.hostNetwork, 'internet'); assert.equal(w.autoNet.hostHomeAt, 0, 'a library on the internet does not keep this computer on the home network');
  for (const state of [{ saved: false, status: 'none' }, { saved: true, status: 'offline', url: 'http://192.168.1.20:47281' }, { saved: true, status: 'blocked', url: 'x' }]) { w = make(state, true); await w.fn(); assert.equal(w.autoNet.hostNetwork, '', JSON.stringify(state)); assert.equal(w.autoNet.hostHomeAt, 0); }
  w = make({ saved: true, status: 'connected', url: 'http://desk.example:47281' }, 'throw'); await w.fn(); assert.equal(w.autoNet.hostNetwork, 'internet', 'a name that cannot be looked up is not taken for the home network');
  assert.match(main, /setInterval\(\(\) => \{ refreshHostNetwork\(\)\.catch\(\(\) => \{\}\)\.then\(\(\) => applyAutoNetwork\(\)\); \}, 5000\)\.unref\(\);/, 'looked at every five seconds, and never keeps the program alive');
  assert.match(main, /discovered: discoveredLibraries\(\), host: \{ \.\.\.hostConn\.publicState\(\), network: autoNet\.hostNetwork \}, localReason: localReason\(\) \}/, 'the window is told what Leaf chose and why');
});

test('Sharing & settings has no "Local network only" box any more; the words say that Leaf chooses', () => {
  const html = fs.readFileSync(new URL('../src/renderer/index.html', import.meta.url), 'utf8'), src = fs.readFileSync(new URL('../src/renderer/src.js', import.meta.url), 'utf8'), css = fs.readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8');
  const dialog = html.slice(html.indexOf('data-panel="sharing"'), html.indexOf('data-panel="cleanup"'));   // (the Sharing tab of Settings since 1.9.43)
  for (const gone of ['network-local-only', 'network-local-note', 'Local network only', 'share-scope', 'automatic port forwarding</span>']) assert.ok(!dialog.includes(gone), gone + ' is gone from the window');
  assert.ok(!src.includes("$('network-local-only')") && !src.includes('toggleLocalOnly') && !src.includes("$('network-local-note')"), 'and from the page script');
  assert.ok(!css.includes('.share-scope'), 'and its style');
  assert.ok(dialog.indexOf('<label class="share-toggle"><input type="checkbox" id="network-enabled">') > dialog.indexOf('<p class="settings-explanation">') && dialog.indexOf('<p class="settings-explanation">') > 0, '"Share this library" is the first choice now');
  assert.ok(dialog.includes('Leaf chooses the connection by itself: while a computer on your home network is connected, everything stays on your home network'), 'the "?" of "Share this library" says how');
  assert.ok(src.includes("way.textContent=local?") && src.includes("'Connection: your home network, and the internet when your router allows it.'"), 'the window says which it is');
  assert.ok(src.includes("const status=sharingStatus,local=status?!!status.localOnly:!!state.networkLocalOnly,reason=status?.localReason||'',urls=status&&status.enabled===state.networkEnabled&&Array.isArray(status.lanUrls)?status.lanUrls:state.networkUrls;"), 'it follows what the program says, which changes while the window is open (the mode, the reason and the addresses it lets in)');
  assert.ok(src.includes('if(!urls.length)lan.textContent=') && src.includes('urls.forEach((url,index)') && !src.includes('state.networkUrls.forEach'), 'the list of addresses is the program\'s current one');
  assert.ok(src.includes("host.network==='home'?' It is on your home network, so the connection stays on your home network.'"), 'the connected library says which network it is on');
  assert.ok(src.includes("$('remote-address').placeholder='Address of the other computer, e.g. 192.168.1.20 or 203.0.113.4:47281';"), 'any address may be entered: the connection is chosen by the address');
  assert.ok(css.includes('.network-way{margin:8px 0 2px;font-size:12px;line-height:1.5}'));
});

// ---- after the review of 1.9.23 -----------------------------------------------------------------------------------
test('a request is from outside the home network when its source is public OR when it asked for this computer by a public address written as numbers (a computer at home using the address under "Over the internet")', async () => {
  const w = world({ enabled: true }); const asked = w.api.askedByPublicAddress;
  for (const host of ['203.0.113.9:47281', '203.0.113.9', '[2001:db8::1]:47281', '8.8.8.8:1']) assert.equal(asked(host), true, host);
  for (const host of ['192.168.1.2:47281', '10.0.0.5', '127.0.0.1:47281', 'localhost:47281', '[::1]:47281', '[fe80::1]:47281', 'DESKTOP-ABC:47281', 'desk.local:47281', 'myhome.example.net:47281', '', undefined, null]) assert.equal(asked(host), false, String(host));
  const T = Date.now();
  w.home('192.168.1.1', T, '203.0.113.9:47281'); assert.equal(w.api.autoNet.wanClientAt, T, 'a private source (the router, hairpinning) that asked for the public address is outside use'); assert.equal(w.api.autoNet.lanClientAt, 0);
  w.home('192.168.1.9', T + 5, '192.168.1.2:47281'); assert.equal(w.api.autoNet.lanClientAt, T + 5, 'the same source asking for the home address is home use');
  w.home('192.168.1.9', T + 9, 'DESKTOP-ABC:47281'); assert.equal(w.api.autoNet.lanClientAt, T + 9, 'a name says nothing: the source decides');
  w.home('203.0.113.4', T + 20, '192.168.1.2:47281'); assert.equal(w.api.autoNet.wanClientAt, T + 20, 'a public source is outside whatever it asked for');
});

test('a computer at home that uses the address shown under "Over the internet" does not make the host take away the port forward it is using', async () => {
  const w = world({ enabled: true }); w.api.startSharing(); await settle(); assert.equal(w.api.sharingState.internet.status, 'mapped'); w.log.length = 0;
  w.home('192.168.1.1', Date.now(), '203.0.113.9:47281'); await settle();
  assert.equal(w.api.state.networkLocalOnly, false); assert.deepEqual(w.log, [], 'the forward stays, nothing is asked of the router');
  w.home('192.168.1.9', Date.now() + 10, '192.168.1.2:47281'); await settle();
  assert.equal(w.api.state.networkLocalOnly, false, 'and a home computer beside it does not close the forward either: the outside use wins');
});

test('the order of the middleware, run for real: a computer from outside that holds the session is let in even while the library is on the home network only (and flips it); one without the session is refused', async () => {
  const w = world({ enabled: true }); w.ctx.local = false; w.api.startSharing(); await settle();
  const run = (mw, req) => { let out = 'next'; const res = { status(c) { out = c; return this; }, send() { return this; }, json() { return this; }, sendStatus(c) { out = c; return this; } }; mw(req, res, () => { out = 'next'; }); return out; };
  const chain = req => { run(w.api.note, req); return run(w.api.gate, req); };
  const req = (remote, cookie, host) => ({ socket: { remoteAddress: remote }, method: 'GET', path: '/api/state', headers: { ...(cookie ? { cookie } : {}), host } });
  assert.equal(chain(req('192.168.1.9', 'leaf_session=sess', '192.168.1.2:47281')), 'next'); assert.equal(w.api.state.networkLocalOnly, true, 'the home computer: local');
  assert.equal(chain(req('203.0.113.4', '', '203.0.113.9:47281')), 403, 'no session from outside: refused'); assert.equal(w.api.state.networkLocalOnly, true, 'and it changes nothing');
  assert.equal(chain(req('203.0.113.4', 'leaf_session=wrong', '203.0.113.9:47281')), 403); assert.equal(w.api.state.networkLocalOnly, true, 'a wrong session is nobody');
  assert.equal(chain(req('203.0.113.4', 'leaf_session=sess', '203.0.113.9:47281')), 'next', 'a session from outside is let in'); assert.equal(w.api.state.networkLocalOnly, false, 'and it opens the library to the internet again');
  assert.equal(chain(req('192.168.1.9', 'leaf_session=sess', '192.168.1.2:47281')), 'next'); assert.equal(w.api.state.networkLocalOnly, false, 'while it is there the home computer does not close it');
});

test('"is this library on the home network" for the automatic method fails closed: a name that cannot be looked up is not the home network (the connect check keeps its old way: such a name is let through)', async () => {
  const { hostIsOnHomeNetwork } = realSharing;
  const lookup = table => async name => { if (!(name in table)) throw Object.assign(new Error('not found'), { code: 'ENOTFOUND' }); return table[name].map(address => ({ address, family: address.includes(':') ? 6 : 4 })); };
  const table = { 'desk.local': ['192.168.1.20'], 'mixed.example': ['192.168.1.20', '203.0.113.4'], 'far.example': ['203.0.113.4'], 'empty.example': [] };
  assert.equal(await hostIsOnHomeNetwork('192.168.1.20', lookup(table)), true); assert.equal(await hostIsOnHomeNetwork('203.0.113.4', lookup(table)), false);
  assert.equal(await hostIsOnHomeNetwork('[::1]', lookup(table)), true); assert.equal(await hostIsOnHomeNetwork('localhost', lookup(table)), true);
  assert.equal(await hostIsOnHomeNetwork('desk.local', lookup(table)), true); assert.equal(await hostIsOnHomeNetwork('mixed.example', lookup(table)), false); assert.equal(await hostIsOnHomeNetwork('far.example', lookup(table)), false); assert.equal(await hostIsOnHomeNetwork('empty.example', lookup(table)), false);
  assert.equal(await hostIsOnHomeNetwork('nowhere.example', lookup(table)), false, 'not found: not home');
  assert.equal(await realSharing.hostIsLocal('nowhere.example', lookup(table)), true, 'the old check, used by the connect check, is as it was');
  assert.match(main, /home = await sharing\.hostIsOnHomeNetwork\(new URL\(host\.url\)\.hostname\)/, 'the automatic method uses the strict one');
});
