// Run with: node --test
// "Search for an update" (Settings > Application): the rules and the download (src/main/updater.cjs, with a fake network), and how it is wired. Nothing here goes online or starts a program.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const updater = require('../src/main/updater.cjs');
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const html = read('../src/renderer/index.html'), src = read('../src/renderer/src.js'), main = read('../src/main/main.cjs'), readme = read('../docs/DETAILS.md');

const REPO = 'someone/leaf';
const NAME = 'Leaf.Book.Library.Setup.1.9.0.exe', RELEASE_URL = 'https://github.com/' + REPO + '/releases/download/v1.9.0/' + NAME;
const bytes = Buffer.concat([Buffer.from('MZ'), crypto.randomBytes(300000)]);
const sha = crypto.createHash('sha256').update(bytes).digest('hex');
const release = (extra = {}) => ({ tag_name: 'v1.9.0', name: 'Leaf 1.9.0', assets: [{ name: 'notes.txt', browser_download_url: 'https://github.com/' + REPO + '/releases/download/v1.9.0/notes.txt', state: 'uploaded' }, { name: NAME, browser_download_url: RELEASE_URL, size: bytes.length, state: 'uploaded', digest: 'sha256:' + sha }], ...extra });
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const tempFile = name => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-up-')), name);

test('an address, a version and the installer among a release\'s files are read the way people write them', () => {
  for (const [typed, expected] of [['someone/leaf', 'someone/leaf'], ['  someone/leaf  ', 'someone/leaf'], ['https://github.com/someone/leaf', 'someone/leaf'], ['github.com/someone/leaf.git', 'someone/leaf'], ['https://github.com/someone/leaf/releases/latest', 'someone/leaf'], ['http://www.github.com/Some-One/Leaf_Book.Library/', 'Some-One/Leaf_Book.Library']]) assert.equal(updater.parseRepository(typed), expected, typed);
  for (const typed of ['', 'leaf', 'github.com/someone', 'someone/', '/leaf', 'https://example.com/someone/leaf-x', 'a b/c', '../..', 'someone/..', null, undefined]) assert.equal(updater.parseRepository(typed), '', String(typed));
  assert.deepEqual(updater.versionOf('v1.8.54'), [1, 8, 54]); assert.deepEqual(updater.versionOf('Leaf Book Library 2.0.10-beta'), [2, 0, 10]); assert.equal(updater.versionOf('nightly'), null);
  assert.equal(updater.compareVersions([1, 8, 54], [1, 8, 9]), 1, 'numbers, not text'); assert.equal(updater.compareVersions([1, 9, 0], [1, 10, 0]), -1); assert.equal(updater.compareVersions([2, 0, 0], [2, 0, 0]), 0);
  const picked = updater.pickInstaller(release(), REPO); assert.deepEqual(picked, { name: NAME, url: RELEASE_URL, size: bytes.length, sha256: sha }, 'GitHub writes the spaces of an uploaded name as dots');
  assert.equal(updater.pickInstaller({ assets: [{ name: 'Leaf Book Library Setup 1.9.0.exe', browser_download_url: RELEASE_URL.replace(NAME, 'Leaf%20Book%20Library%20Setup%201.9.0.exe') }, { name: 'other.exe', browser_download_url: RELEASE_URL.replace(NAME, 'other.exe') }] }, REPO).name, 'Leaf Book Library Setup 1.9.0.exe');
  assert.equal(updater.pickInstaller({ assets: [{ name: 'Leaf.zip', browser_download_url: RELEASE_URL }] }, REPO), null, 'no installer');
  assert.equal(updater.pickInstaller({ assets: [{ name: NAME, browser_download_url: 'https://evil.example/' + NAME }] }, REPO), null, 'an address that is not the repository\'s releases is not taken');
  assert.equal(updater.pickInstaller({ assets: [{ name: NAME, browser_download_url: 'https://github.com/other/leaf/releases/download/v1/' + NAME }] }, REPO), null, 'nor another repository\'s');
  assert.equal(updater.pickInstaller({ assets: [{ name: NAME, browser_download_url: RELEASE_URL, digest: 'md5:abc' }] }, REPO).sha256, '', 'only a SHA-256 is a digest');
});

test('the search says newer, current, ahead, none or the reason it could not look; an older release is never offered', async () => {
  const ask = (answer, current = '1.8.54') => updater.checkLatest({ repository: REPO, current, fetch: async (url, options) => { assert.equal(url, 'https://api.github.com/repos/' + REPO + '/releases/latest'); assert.ok(options.headers['User-Agent']); return typeof answer === 'function' ? answer() : answer; } });
  const newer = await ask(json(release())); assert.equal(newer.status, 'newer'); assert.equal(newer.latest, '1.9.0'); assert.equal(newer.current, '1.8.54'); assert.equal(newer.installer.url, RELEASE_URL);
  assert.equal((await ask(json(release()), '1.9.0')).status, 'current'); assert.match((await ask(json(release()), '1.9.0')).message, /latest version \(1\.9\.0\)/);
  const ahead = await ask(json(release()), '1.10.2'); assert.equal(ahead.status, 'ahead'); assert.equal(ahead.installer, undefined); assert.match(ahead.message, /newer than the latest release/);
  assert.equal((await ask(json({ message: 'Not Found' }, 404))).status, 'none');
  assert.match((await ask(json({}, 403))).message, /asks not to be asked so often/);
  assert.match((await ask(() => { throw new Error('getaddrinfo ENOTFOUND'); })).message, /could not be reached \(getaddrinfo ENOTFOUND\)/);
  assert.match((await ask(new Response('<html>', { status: 200 }))).message, /could not be read/);
  assert.match((await ask(json(release({ tag_name: 'nightly', name: 'nightly' })))).message, /no version number/);
  assert.match((await ask(json(release({ assets: [] })))).message, /no Windows installer/);
  assert.equal((await updater.checkLatest({ repository: REPO, current: 'dev', fetch: async () => json(release()) })).status, 'newer', 'a version it cannot read is not newer than anything');
});

test('the installer is downloaded through GitHub\'s own hosts only, checked against its size and SHA-256, and kept only when it is a Windows program', async () => {
  const stream = (body, headers = {}) => new Response(body, { status: 200, headers });
  const hops = [], fake = (final = () => stream(bytes)) => async url => { hops.push(url); if (url === RELEASE_URL) return new Response(null, { status: 302, headers: { location: 'https://release-assets.githubusercontent.com/file/1' } }); if (url.startsWith('https://release-assets.githubusercontent.com/')) return final(); throw new Error('unexpected ' + url); };
  const progress = [], file = tempFile('Setup.exe'), installer = updater.pickInstaller(release(), REPO);
  const done = await updater.downloadInstaller({ installer, repository: REPO, file, fetch: fake(), onProgress: (received, total) => progress.push([received, total]) });
  assert.deepEqual(hops, [RELEASE_URL, 'https://release-assets.githubusercontent.com/file/1']); assert.equal(done.bytes, bytes.length); assert.equal(done.verified, true);
  assert.ok(fs.readFileSync(file).equals(bytes), 'the file is what was sent'); assert.equal(fs.existsSync(file + '.part'), false); assert.ok(progress.length && progress.at(-1)[0] === bytes.length && progress.at(-1)[1] === bytes.length, 'progress ends at the whole');
  const refuses = async (label, options, pattern) => { const target = tempFile('X.exe'); await assert.rejects(updater.downloadInstaller({ installer, repository: REPO, file: target, ...options }), pattern, label); assert.equal(fs.existsSync(target), false, label + ': nothing was kept'); assert.equal(fs.existsSync(target + '.part'), false, label + ': and no half file'); };
  await refuses('another host', { fetch: async url => new Response(null, { status: 302, headers: { location: 'https://evil.example/Setup.exe' } }) }, /evil\.example/);
  await refuses('plain http', { fetch: async () => new Response(null, { status: 302, headers: { location: 'http://objects.githubusercontent.com/x' } }) }, /does not use/);
  await refuses('a look-alike host', { fetch: async () => new Response(null, { status: 302, headers: { location: 'https://githubusercontent.com.evil.example/x' } }) }, /does not use/);
  await refuses('a loop of redirects', { fetch: async () => new Response(null, { status: 302, headers: { location: 'https://github.com/again' } }) }, /too many times/);
  await refuses('a wrong size', { fetch: fake(() => stream(bytes.subarray(0, bytes.length - 1))) }, /GitHub lists it as/);
  const flipped = Buffer.from(bytes); flipped[flipped.length - 1] ^= 1;
  await refuses('a wrong SHA-256', { fetch: fake(() => stream(flipped)) }, /does not match the SHA-256/);
  const text = Buffer.from('<html>' + 'x'.repeat(bytes.length - 6)); const textSha = crypto.createHash('sha256').update(text).digest('hex');
  await assert.rejects(updater.downloadInstaller({ installer: { ...installer, sha256: textSha }, repository: REPO, file: tempFile('Y.exe'), fetch: fake(() => stream(text)) }), /not a Windows program/);
  await refuses('a server error', { fetch: async () => new Response('no', { status: 500 }) }, /HTTP 500/);
  await assert.rejects(updater.downloadInstaller({ installer: { ...installer, url: 'https://github.com/other/leaf/releases/download/v1/x.exe' }, repository: REPO, file: tempFile('Z.exe'), fetch: async () => { throw new Error('must not be asked'); } }), /not at a release address/);
  const controller = new AbortController(), cancelled = tempFile('Q.exe');
  const slow = async (url, options) => url === RELEASE_URL ? new Response(null, { status: 302, headers: { location: 'https://objects.githubusercontent.com/x' } }) : new Response(new ReadableStream({ start(stream) { options.signal.addEventListener('abort', () => stream.error(Object.assign(new Error('aborted'), { name: 'AbortError' }))); stream.enqueue(bytes.subarray(0, 1000)); } }));
  await assert.rejects(updater.downloadInstaller({ installer: { ...installer, size: 0, sha256: '' }, repository: REPO, file: cancelled, fetch: slow, signal: controller.signal, onProgress: () => controller.abort() }), error => error.name === 'AbortError', 'Cancel stops it');
  assert.equal(fs.existsSync(cancelled), false); assert.equal(fs.existsSync(cancelled + '.part'), false, 'and takes the half file away');
});


test('Leaf is started again by a helper that waits for Leaf to end, runs the installer quietly and waits for it, then starts Leaf from where it stands; a start that fails says so', async () => {
  const calls = [], make = (event, payload) => (file, args, options) => { calls.push({ file, args, options }); const listeners = {}; const child = { once: (name, fn) => { listeners[name] = fn; }, unref() { calls.at(-1).unref = true; } }; setTimeout(() => listeners[event]?.(payload), 5); return child; };
  await updater.launchInstaller({ installer: "C:\\x\\Leaf's Setup.exe", exe: 'C:\\Leaf\\Leaf Book Library.exe', pid: 4242 }, make('spawn'));
  assert.equal(calls[0].file, 'cmd.exe'); assert.deepEqual(calls[0].args.slice(0, 11), ['/d', '/c', 'start', '', '/b', 'powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle']); assert.equal(calls[0].args.at(-2), '-EncodedCommand');
  assert.equal(calls[0].options.windowsHide, true); assert.equal(calls[0].options.stdio, 'ignore'); assert.equal(calls[0].unref, true);
  const script = Buffer.from(calls[0].args.at(-1), 'base64').toString('utf16le');
  assert.ok(script.includes('Wait-Process -Id 4242') && script.includes("Start-Process -FilePath 'C:\\x\\Leaf''s Setup.exe' -ArgumentList \"--updated\", \"/S\", \"--force-run\" -Wait") && script.includes("Start-Process -FilePath 'C:\\Leaf\\Leaf Book Library.exe'"), 'a quote in a path is doubled, the installer is waited for');
  assert.ok(script.indexOf('Wait-Process') < script.indexOf('--updated') && script.indexOf('--updated') < script.indexOf('Leaf Book Library.exe'), 'Leaf ends, then the installer runs, then Leaf starts');
  await assert.rejects(updater.launchInstaller({ installer: 'a', exe: 'b', pid: 1 }, make('error', new Error('spawn EACCES'))), /EACCES/);
  await assert.rejects(updater.launchInstaller({ installer: 'a', exe: 'b', pid: 1 }, () => { throw new Error('nope'); }), /nope/);
});

test('the helper really does it in that order (windowless stand-ins for Leaf, the installer and the program)', { skip: process.platform !== 'win32' }, async () => {
  const { spawn } = require('node:child_process'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-restart-')), at = name => path.join(dir, name), vbs = lines => lines.join('\r\n') + '\r\n';
  const touch = name => 'f.CreateTextFile("' + at(name) + '").Close';
  fs.writeFileSync(at('Setup.vbs'), vbs(['Set f = CreateObject("Scripting.FileSystemObject")', touch('installer-start.txt'), 'a = ""', 'For Each x In WScript.Arguments: a = a & x & " ": Next', 'Set t = f.CreateTextFile("' + at('installer-args.txt') + '"): t.Write Trim(a): t.Close', 'WScript.Sleep 1500', touch('installer-end.txt')]));
  fs.writeFileSync(at('Leaf Book Library.vbs'), vbs(['Set f = CreateObject("Scripting.FileSystemObject")', touch('leaf-start.txt')]));
  const leaf = spawn('cmd.exe', ['/c', 'ping -n 3 127.0.0.1 >nul'], { stdio: 'ignore' }); let leafEnded = 0; leaf.once('exit', () => { leafEnded = Date.now(); });
  await updater.launchInstaller({ installer: at('Setup.vbs'), exe: at('Leaf Book Library.vbs'), pid: leaf.pid }, spawn);
  for (let i = 0; i < 100 && !fs.existsSync(at('leaf-start.txt')); i++) await new Promise(resolve => setTimeout(resolve, 200));
  assert.ok(fs.existsSync(at('leaf-start.txt')), 'Leaf was started again');
  const time = name => fs.statSync(at(name)).mtimeMs;
  assert.ok(leafEnded > 0 && time('installer-start.txt') >= leafEnded - 100, 'the installer began only after Leaf had ended');
  assert.ok(time('installer-end.txt') - time('installer-start.txt') >= 1000, 'it ran its time');
  assert.ok(time('leaf-start.txt') >= time('installer-end.txt'), 'and Leaf was started only after the installer had finished');
  assert.equal(fs.readFileSync(at('installer-args.txt'), 'utf8').trim(), '--updated /S --force-run', 'the installer got the quiet flags');
  await new Promise(resolve => setTimeout(resolve, 500));
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
});

test('the helper writes a done file as its last act when it is given one; the progress window is another script, started after the helper, from a file (cmd.exe takes 8191 characters at most), and its failing does not fail the update', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-win-')), done = path.join(dir, 'finished'), exe = "C:\\Leaf's\\Leaf Book Library.exe";
  const without = updater.restartScript({ installer: 'a.exe', exe: 'b.exe', pid: 1 }); assert.ok(!/Set-Content/.test(without), 'no done file asked for: none written');
  const helper = updater.restartScript({ installer: 'a.exe', exe, pid: 1, doneFile: done });
  assert.ok(helper.indexOf("Start-Process -FilePath 'C:\\Leaf''s\\Leaf Book Library.exe'") < helper.indexOf('Set-Content -LiteralPath') && helper.trim().endsWith('-Value "done"'), 'the done file comes after Leaf was started again, and last');
  const window = updater.progressWindowScript({ version: "9.9'9", exe, doneFile: done });
  assert.ok(window.includes("$version = '9.9''9'") && window.includes("$exe = 'C:\\Leaf''s\\Leaf Book Library.exe'") && window.includes("$done = '" + done.replace(/'/g, "''") + "'"), 'every value is quoted for PowerShell');
  assert.ok(window.includes("'Installing version '") && window.includes('Installed version') && window.includes('ShowWindow($form.Handle, 5)') && window.includes('SetProcessDPIAware') && window.includes('600000'), 'what it says, the second show (a hidden start hides the first window), the ten minutes');
  assert.ok(window.indexOf('SetProcessDPIAware()') < window.indexOf('-AssemblyName System.Windows.Forms'), 'the screen\'s own pixels are asked for before Windows Forms starts');
  const calls = [], make = (fail = false) => (file, args, options) => { calls.push({ file, args, options }); const listeners = {}; const child = { once: (name, fn) => { listeners[name] = fn; }, unref() {} }; setTimeout(() => listeners.spawn?.(), 3); if (fail && calls.length === 2) throw new Error('no window'); return child; };
  await updater.launchInstaller({ installer: 'a.exe', exe, pid: 7, version: '9.9.9', doneFile: done }, make());
  assert.equal(calls.length, 2, 'the helper, then the window'); assert.ok(calls.every(call => call.file === 'cmd.exe' && call.args.slice(0, 6).join(' ') === '/d /c start  /b powershell.exe' && call.options.windowsHide === true && call.args.at(-2) === '-EncodedCommand'));
  assert.ok(Buffer.from(calls[0].args.at(-1), 'base64').toString('utf16le').includes('Wait-Process -Id 7'), 'the helper is first');
  const loader = Buffer.from(calls[1].args.at(-1), 'base64').toString('utf16le'), file = path.join(dir, 'progress-window.ps1');
  assert.ok(loader.length < 400 && loader.includes('[System.IO.File]::ReadAllText(') && loader.includes(file.replace(/'/g, "''")), 'what is handed over is the short line that reads the script'); assert.ok(calls[1].args.join(' ').length < 8000, 'well inside what cmd.exe takes');
  assert.equal(fs.readFileSync(file, 'utf8'), updater.progressWindowScript({ version: '9.9.9', exe, doneFile: done }), 'the file holds the script of the window');
  calls.length = 0; await updater.launchInstaller({ installer: 'a.exe', exe, pid: 7, version: '9.9.9', doneFile: done }, make(true)); assert.equal(calls.length, 2, 'a window that cannot be started is only skipped');
  calls.length = 0; await updater.launchInstaller({ installer: 'a.exe', exe, pid: 7 }, make()); assert.equal(calls.length, 1, 'without a version and a done file there is no window');
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
});

test('the window script is valid PowerShell (parsed, not run)', { skip: process.platform !== 'win32' }, async () => {
  const { execFileSync } = require('node:child_process'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-parse-')), file = path.join(dir, 'window.ps1');
  fs.writeFileSync(file, '\ufeff' + updater.progressWindowScript({ version: '1.8.65', exe: 'C:\\Leaf\\Leaf Book Library.exe', doneFile: path.join(dir, 'finished') }));
  const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', "$e = $null; [void][System.Management.Automation.Language.Parser]::ParseFile('" + file.replace(/'/g, "''") + "', [ref]$null, [ref]$e); if ($e) { $e | ForEach-Object { $_.Message } } else { 'OK' }"], { encoding: 'utf8' }).trim();
  assert.equal(out, 'OK', out); try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
});

test('what became of an update is told from the note the old Leaf left: done when this version is the new one or newer, failed when it is still older, nothing when the note is old or not readable', () => {
  const now = Date.parse('2026-10-16T12:00:00Z'), note = (to, at = '2026-10-16T11:59:00Z', from = '1.8.64') => ({ from, to, at });
  assert.deepEqual(updater.updateOutcome(note('1.8.65'), '1.8.65', now), { status: 'done', from: '1.8.64', to: '1.8.65', current: '1.8.65' });
  assert.equal(updater.updateOutcome(note('1.8.65'), '1.9.0', now).status, 'done', 'a newer one is as good');
  assert.deepEqual(updater.updateOutcome(note('1.8.65'), '1.8.64', now), { status: 'failed', from: '1.8.64', to: '1.8.65', current: '1.8.64' });
  assert.equal(updater.updateOutcome(note('1.8.10'), '1.8.9', now).status, 'failed', 'numbers, not text');
  for (const bad of [null, undefined, {}, { to: 'x', at: '2026-10-16T11:59:00Z' }, { to: '1.8.65' }, note('1.8.65', 'yesterday'), note('1.8.65', '2026-10-14T11:59:00Z'), note('1.8.65', '2026-10-16T14:00:00Z')]) assert.equal(updater.updateOutcome(bad, '1.8.64', now), null, JSON.stringify(bad));
  assert.equal(updater.updateOutcome(note('1.8.65'), 'dev', now), null, 'a version it cannot read says nothing');
  assert.equal(updater.updateOutcome(note('1.8.65', '2026-10-16T11:00:00Z', 'junk'), '1.8.65', now).from, '', 'a version it was that cannot be read is left out');
});

test('wired: the button is in Settings > Application, a newer version asks "Do you want to download version" with Yes and No, only this computer can update, and Leaf closes once the installer has started', () => {
  const application = html.slice(html.indexOf('data-panel="application"'), html.indexOf('data-panel="metadata"'));
  for (const piece of ['id="settings-update"', 'id="update-check"', '>Search for an Update</button>', 'id="update-cancel"', 'id="settings-update-progress"']) assert.ok(application.includes(piece), piece);
  assert.ok(src.includes("title:'Do you want to download version '+result.latest+'?'") && src.includes("confirm:'Yes',cancelLabel:'No'"), 'the question, with Yes and No');
  assert.ok(src.includes("if(!yes){release();return;}"), 'No leaves the person in Settings: the pop-up closes over it and nothing else happens');
  assert.ok(src.includes("function openCollectionDialog({eyebrow,title,text='',confirm,cancelLabel='Cancel',") && src.includes('cancel.textContent=cancelLabel;'), 'the pop-up can name its buttons');
  assert.ok(src.includes("$('update-check').onclick=searchForUpdate;$('update-cancel').onclick=cancelUpdateDownload;"));
  for (const route of ["web.get('/api/update/status'", "web.post('/api/update/check'", "web.post('/api/update/download'", "web.post('/api/update/cancel'"]) { const at = main.indexOf(route); assert.ok(at > 0, route); assert.ok(main.slice(at, at + 260).includes('if (!localRequest(req)) return res.status(403)'), route + ' is for this computer only'); }
  assert.ok(main.includes("await updater.launchInstaller({ installer: file, exe: process.execPath, pid: process.pid, version: offer.latest, doneFile }, require('node:child_process').spawn);") && main.includes('setTimeout(() => app.quit(), 1500);'), 'Leaf ends after the installer has started');
  assert.ok(main.indexOf("await updater.launchInstaller(") < main.indexOf('setTimeout(() => app.quit(), 1500);'));
  assert.ok(!application.includes('update-repository') && !main.includes('updateRepository') && !src.includes('update-repository') && !src.includes('updateRepository') && !main.includes('req.body?.repository'), 'there is no address to set any more');
  assert.ok(!/\/api\/update/.test(main.slice(main.indexOf('function accessGate'), main.indexOf('function loopbackHostGuard'))), 'and another computer is not let through the gate to it');
  assert.ok(readme.includes('**Search for an Update**') && readme.includes('Do you want to download version X?'), 'the README says what it does');
  assert.ok(/^const REPOSITORY = 'jeremybris\/leaf';$/m.test(read('../src/main/updater.cjs')), 'the repository built in is one line');
  assert.equal(updater.REPOSITORY, 'jeremybris/leaf', 'github.com/jeremybris/leaf (public since 2.0.3, with the source) is where updates come from'); assert.equal(updater.parseRepository(updater.REPOSITORY), 'jeremybris/leaf');
  assert.ok(main.includes('const repository = updater.REPOSITORY, current = app.getVersion();'), 'the button always asks that page');
  const code = text => text.split('\n').filter(line => !line.trim().startsWith('//')).join('\n');
  assert.ok(!/jeremybris\/leaf-releases/.test(code(read('../src/main/updater.cjs')) + code(main) + code(src)), 'the old page of installers (jeremybris/leaf-releases) is not asked any more: the public repository is');
  const license = read('../LICENSE'); assert.ok(/All rights reserved\./.test(license) && /prior written permission/.test(license) && /intends to publish Leaf Book Library under the Apache\s+License, Version 2\.0 at a later date/.test(license) && /THIRD-PARTY-NOTICES\.md/.test(license), 'the notice: permission is asked for now, Apache 2.0 later, the parts of others keep their licenses');
  assert.equal(JSON.parse(read('../package.json')).license, 'SEE LICENSE IN LICENSE');
});
