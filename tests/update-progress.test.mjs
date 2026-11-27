// Run with: node --test
// The pop-up of an update (src/renderer/update-progress.js says what it shows at each stage; src.js draws it) and how it is wired to the update of main.cjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describeUpdate } from '../src/renderer/update-progress.js';

const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const html = read('../src/renderer/index.html'), src = read('../src/renderer/src.js'), css = read('../src/renderer/style.css'), main = read('../src/main/main.cjs'), readme = read('../docs/DETAILS.md');
const MB = 1048576, size = bytes => Math.round(bytes / MB) + ' MB';

test('while the installer downloads, the pop-up shows the real percentage and the sizes, the three steps with Download in progress, and Cancel download', () => {
  const view = describeUpdate({ phase: 'downloading', latest: '1.8.65', received: 47 * MB, total: 113 * MB }, size);
  assert.equal(view.mode, 'downloading'); assert.equal(view.heading, 'Updating to Version 1.8.65'); assert.equal(view.bar, 'percent'); assert.equal(view.percent, 41);
  assert.equal(view.detail, '41% · 47 MB of 113 MB'); assert.equal(view.action, 'cancel');
  assert.deepEqual(view.steps, [{ label: 'Download', state: 'active' }, { label: 'Install', state: 'todo' }, { label: 'Restart', state: 'todo' }]);
  assert.equal(describeUpdate({ phase: 'downloading', latest: '1', received: 5, total: 5 }, size).percent, 100); assert.equal(describeUpdate({ phase: 'downloading', latest: '1', received: 9, total: 5 }, size).percent, 100, 'never above the whole');
  assert.equal(describeUpdate({ phase: 'downloading', latest: '1', received: 0, total: 100 }, size).percent, 0);
  const unknown = describeUpdate({ phase: 'downloading', latest: '1', received: 12 * MB, total: 0 }, size); assert.equal(unknown.bar, 'busy'); assert.equal(unknown.detail, '12 MB downloaded', 'a size that is not known gives no false percentage');
  assert.equal(describeUpdate({ phase: 'downloading', latest: '1', received: -5, total: 'x' }).bar, 'busy', 'nonsense is not shown as a number');
});

test('while the installer works the bar only moves (the installer says nothing of how far it is), Download is done, Install is in progress, and nothing can be pressed', () => {
  const view = describeUpdate({ phase: 'installing', latest: '1.8.65', received: 113 * MB, total: 113 * MB }, size);
  assert.equal(view.mode, 'installing'); assert.equal(view.bar, 'busy'); assert.equal(view.action, null); assert.match(view.text, /^Installing version 1\.8\.65\. Leaf closes in a moment and opens again by itself/); assert.equal(view.detail, 'Download finished (113 MB).');
  assert.deepEqual(view.steps.map(step => step.state), ['done', 'active', 'todo']);
});

test('a failed update says why and can be closed; the Leaf that opens afterwards says how it went (done, or not finished), and only when nothing else is going on', () => {
  const failed = describeUpdate({ phase: 'failed', latest: '1.8.65', message: 'GitHub did not send the installer (HTTP 500).' }); assert.equal(failed.mode, 'failed'); assert.equal(failed.heading, 'The update did not finish'); assert.equal(failed.text, 'GitHub did not send the installer (HTTP 500).'); assert.equal(failed.bar, 'none'); assert.equal(failed.action, 'close'); assert.equal(failed.okLabel, 'Close');
  assert.equal(describeUpdate({ phase: 'failed' }).text, 'The update could not be made.');
  const done = describeUpdate({ phase: 'idle', outcome: { status: 'done', from: '1.8.64', to: '1.8.65', current: '1.8.65' } }); assert.equal(done.mode, 'done'); assert.equal(done.heading, 'Leaf is now version 1.8.65'); assert.equal(done.text, 'The update from version 1.8.64 is finished.'); assert.equal(done.percent, 100); assert.equal(done.okLabel, 'OK'); assert.deepEqual(done.steps.map(step => step.state), ['done', 'done', 'done']);
  assert.equal(describeUpdate({ phase: 'idle', outcome: { status: 'done', from: '', to: '1.8.65', current: '1.8.65' } }).text, 'The update is finished.');
  const unfinished = describeUpdate({ phase: 'idle', outcome: { status: 'failed', from: '1.8.64', to: '1.8.65', current: '1.8.64' } }); assert.equal(unfinished.mode, 'unfinished'); assert.equal(unfinished.heading, 'The update to version 1.8.65 did not finish'); assert.match(unfinished.text, /^Leaf is still version 1\.8\.64\. To try again, search for an update in Settings/); assert.equal(unfinished.action, 'close');
  for (const nothing of [null, undefined, { phase: 'idle' }, { phase: 'idle', outcome: null }, { phase: 'idle', outcome: { status: 'what' } }, { phase: 'downloading_not', outcome: { status: 'done' } }]) assert.equal(describeUpdate(nothing), null, JSON.stringify(nothing));
  assert.equal(describeUpdate({ phase: 'downloading', latest: '1', received: 1, total: 2, outcome: { status: 'done', current: '1' } }).mode, 'downloading', 'an update that is going on comes first');
});

test('wired: the pop-up is in the page after the other dialogs, the poll draws it, the buttons and Escape do the right thing, it returns after a reload, and the Leaf that opens afterwards reads the note', () => {
  for (const piece of ['id="update-backdrop"', 'role="alertdialog"', 'id="update-track"', 'role="progressbar"', 'id="update-bar"', 'id="update-detail"', 'id="update-steps"', 'id="update-dialog-cancel"', 'id="update-dialog-ok"']) assert.ok(html.includes(piece), piece);
  assert.ok(html.indexOf('id="collection-backdrop"') < html.indexOf('id="update-backdrop"'), 'it comes after the Yes/No dialog and Settings, so it is over them');
  assert.ok(src.includes("import { describeUpdate } from './update-progress.js';") && src.includes("catch{updatePollTimer=setTimeout(pollUpdate,1500);return;}\n  renderUpdateDialog(status);"), 'every poll draws it');
  assert.ok(src.includes("$('update-dialog-cancel').onclick=cancelUpdateDownload;$('update-dialog-ok').onclick=closeUpdateDialog;"));
  assert.ok(src.includes("if(mode==='done'||mode==='unfinished')request('/api/update/ack'"), 'the note is only taken away once the person has seen how it went');
  assert.ok(src.includes("if(updateDialogMode!=='downloading'&&updateDialogMode!=='installing')closeUpdateDialog();"), 'Escape does not close it while the update is going on');
  assert.ok(src.includes('initCoverZoom();\nloadState();\nresumeUpdateDialog();') && src.includes("if(status.phase==='downloading'||status.phase==='installing'){updateBusy=true;$('update-check').disabled=true;pollUpdate();}\n  else if(status.outcome)renderUpdateDialog(status);"), 'it comes back after a reload, and after an update');
  assert.ok(src.includes('async function resumeUpdateDialog(){\n  if(!isLocalApp)return;'), 'only on the computer that runs Leaf');
  for (const rule of ['.update-track.busy i{', '@keyframes update-slide', '.update-steps li.done:before', '.update-steps li.active:before', 'prefers-reduced-motion:reduce']) assert.ok(css.includes(rule), rule);
  assert.ok(main.includes("const updateNotePath = () => path.join(app.getPath('userData'), 'update-note.json');") && main.includes("outcome: updateState.phase === 'idle' ? readUpdateOutcome() : null"));
  const writes = main.indexOf('await fsp.writeFile(updateNotePath()'), launches = main.indexOf('await updater.launchInstaller('); assert.ok(writes > 0 && writes < launches, 'the note is written before the helper is started');
  assert.ok(main.includes("catch (error) { fsp.rm(updateNotePath(), { force: true }).catch(() => {}); updateState.phase = 'failed';"), 'a helper that could not be started leaves no note');
  const ack = main.indexOf("web.post('/api/update/ack'"); assert.ok(ack > 0 && main.slice(ack, ack + 260).includes('if (!localRequest(req)) return res.status(403)'), 'the acknowledgement is for this computer only');
  assert.ok(readme.includes('A progress pop-up for updates (1.8.64)'));
});
