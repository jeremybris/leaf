// Run with: node --test
// The voice reader: the words of a page in reading order and in pieces a voice can say; the voices' download (the
// Piper engine and two voices, with the GitHub fallback for a voice), the engine run sentence by sentence (a stand-in
// engine here), the settings; and the wiring: the speaker button at the bottom left, the Settings block, the routes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { cleanForSpeech, speakableChunks, orderLines, pagesInReadingOrder } from '../src/renderer/voice-text.js';
const require = createRequire(import.meta.url);
// Windows cannot start a shell script as a program (spawn ... ENOENT), and the stand-in engine of fakePiper() is one: there it is started through Node itself, with the arguments the service gives it. In place before piper.cjs takes spawn from the module.
if (process.platform === 'win32') { const childProcess = require('node:child_process'), realSpawn = childProcess.spawn; childProcess.spawn = (file, args, options) => { const program = path.join(path.dirname(String(file)), 'fake-piper.js'); return path.basename(String(file)) === 'piper' && fs.existsSync(program) ? realSpawn(process.execPath, [program, ...args], options) : realSpawn(file, args, options); }; }
const { createVoiceService, VOICES, RATES } = require('../src/main/voice/piper.cjs');
const { extractTarGz } = require('../src/main/downloads.cjs');
const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const html = read('../src/renderer/index.html'), reader = read('../src/renderer/reader.js'), src = read('../src/renderer/src.js'), css = read('../src/renderer/style.css'), main = read('../src/main/main.cjs'), readme = read('../docs/DETAILS.md'), pkg = JSON.parse(read('../package.json'));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-voice-'));

test('the words as the voice should have them: broken words mended, line breaks gone, stray marks dropped', () => {
  assert.equal(cleanForSpeech('The exam-\nple of a bro-\nken word.\nNext line'), 'The example of a broken word. Next line');
  assert.equal(cleanForSpeech('Hello , world ~ and ) more'), 'Hello world and more', 'lone marks go');
  assert.equal(cleanForSpeech('  many    spaces \n\n here '), 'many spaces here');
});

test('the pieces to say: one sentence each, a long one cut at its commas then at spaces, and nothing for marks alone', () => {
  assert.deepEqual(speakableChunks('First one. Second one! Is this the third? Yes… it is.'), ['First one.', 'Second one!', 'Is this the third?', 'Yes…', 'it is.']);
  const long = Array.from({ length: 12 }, (_, i) => 'clause number ' + i + ' goes on for a while').join(', ') + '.';
  const chunks = speakableChunks(long, { maxLength: 120 });
  assert.ok(chunks.length >= 3 && chunks.every(chunk => chunk.length <= 121), JSON.stringify(chunks));
  assert.equal(chunks.join(' ').replace(/\s+/g, ' '), long, 'nothing lost');
  assert.deepEqual(speakableChunks('One balloon with no full stop\n\nAnd the next balloon.'), ['One balloon with no full stop', 'And the next balloon.'], 'a blank line ends a sentence');
  assert.deepEqual(speakableChunks('... --- !!!'), []);
  assert.deepEqual(speakableChunks(''), []);
});

test('lines the recognizer found are read in rows, left to right or right to left', () => {
  const line = (text, x0, y0, x1, y1) => ({ words: text.split(' ').map(word => ({ text: word })), box: { x0, y0, x1, y1 } });
  const lines = [line('right top', 300, 10, 400, 30), line('left top', 10, 12, 120, 32), line('bottom', 50, 200, 150, 220), line('middle', 20, 100, 110, 120)];
  assert.equal(orderLines(lines, false), 'left top right top\nmiddle\nbottom');
  assert.equal(orderLines(lines, true), 'right top left top\nmiddle\nbottom');
  assert.deepEqual(pagesInReadingOrder([4, 5], true), [5, 4]); assert.deepEqual(pagesInReadingOrder([4, 5], false), [4, 5]);
});

// A tar.gz made here: ustar headers (name, size in octal, type, checksum) and the data in 512-byte blocks.
function tarGz(entries) {
  const blocks = [];
  for (const [name, content, type = '0', link = ''] of entries) {
    const header = Buffer.alloc(512); header.write(name, 0, 'utf8'); header.write((content ? content.length : 0).toString(8).padStart(11, '0') + '\0', 124, 'ascii'); header.write('0000755\0', 100, 'ascii'); header.write(type, 156, 'ascii'); if (link) header.write(link, 157, 'utf8'); header.write('ustar\0', 257, 'ascii'); header.write('00', 263, 'ascii');
    header.fill(' ', 148, 156); let sum = 0; for (const byte of header) sum += byte; header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 'ascii');
    blocks.push(header); if (content) { blocks.push(content); const pad = 512 - content.length % 512; if (pad < 512) blocks.push(Buffer.alloc(pad)); }
  }
  blocks.push(Buffer.alloc(1024));
  return zlib.gzipSync(Buffer.concat(blocks));
}
// A stand-in engine: a shell script that runs a Node program reading JSON lines and writing a little WAV for each.
function fakePiper(dir) {
  const program = path.join(dir, 'fake-piper.js'), script = path.join(dir, 'piper');
  fs.writeFileSync(program, `const fs=require('fs'),readline=require('readline');const args=process.argv.slice(2);fs.writeFileSync(${JSON.stringify(path.join(dir, 'args.json'))},JSON.stringify(args));
const rl=readline.createInterface({input:process.stdin});rl.on('line',line=>{if(!line.trim())return;const {text,output_file}=JSON.parse(line);const wav=Buffer.concat([Buffer.from('RIFF'),Buffer.alloc(4),Buffer.from('WAVEdata'),Buffer.from(text)]);fs.writeFileSync(output_file,wav);process.stdout.write(output_file+'\\n');});rl.on('close',()=>{process.stderr.write('[piper] [info] Terminated piper\\n');process.exit(0);});`);
  fs.writeFileSync(script, '#!/bin/sh\nexec "' + process.execPath + '" "' + program + '" "$@"\n'); fs.chmodSync(script, 0o755);
  return script;
}
async function server(routes) {
  const requests = [];
  const srv = http.createServer((req, res) => { requests.push(req.url); const found = routes[req.url]; if (!found) { res.writeHead(404); return res.end(); } const body = typeof found === 'function' ? found() : found; const range = /bytes=(\d+)-/.exec(req.headers.range || ''), start = range ? Number(range[1]) : 0; res.writeHead(range ? 206 : 200, { 'content-length': body.length - start, ...(range ? { 'content-range': 'bytes ' + start + '-' + (body.length - 1) + '/' + body.length } : {}) }); res.end(body.subarray(start)); });
  await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
  return { srv, requests, base: 'http://127.0.0.1:' + srv.address().port };
}
const fetchVia = base => (url, options) => fetch(base + '/' + Buffer.from(url).toString('base64url'), options);

test('status: no engine and no voices means the computer’s own voices; the two voices and the speeds are told', async () => {
  const service = createVoiceService({ dir: tempDir(), platform: 'linux' });
  const status = service.status();
  assert.equal(status.engine, 'system'); assert.equal(status.ready, false); assert.deepEqual(status.voices.map(voice => [voice.id, voice.downloaded]), [['en_US-lessac-medium', false], ['en_US-ryan-medium', false]]);
  assert.deepEqual(status.rates, RATES); assert.deepEqual(status.settings, { voice: 'en_US-lessac-medium', rate: 1 });
  assert.ok(VOICES.every(voice => voice.files[0].startsWith('https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/') && voice.fallback.url.startsWith('https://github.com/rhasspy/piper/releases/download/')));
  await service.dispose();
});

test('Download Voices: the engine archive is unpacked, a voice comes from Hugging Face or, failing that, from the GitHub release; then Delete Voices removes it all', async () => {
  const dir = tempDir(), exe = fakePiper(dir);
  const runtimeTar = tarGz([['piper/', null, '5'], ['piper/piper', fs.readFileSync(exe)], ['piper/espeak-ng-data/', null, '5'], ['piper/espeak-ng-data/phondata', Buffer.from('data')], ['piper/libespeak-ng.so.1', null, '2', 'libespeak-ng.so.1.52']]);
  const lessacTar = tarGz([['en-us-lessac-medium.onnx', Buffer.from('old lessac model')], ['en-us-lessac-medium.onnx.json', Buffer.from('{"old":true}')]]);
  const encode = url => '/' + Buffer.from(url).toString('base64url');
  const routes = { [encode(require('../src/main/voice/piper.cjs').RUNTIMES.linux.url)]: runtimeTar, [encode(VOICES[1].files[0])]: Buffer.from('ryan model from hugging face'), [encode(VOICES[1].files[1])]: Buffer.from('{"ryan":true}'), [encode(VOICES[0].fallback.url)]: lessacTar };
  const { srv, requests, base } = await server(routes);
  try {
    const service = createVoiceService({ dir, platform: 'linux', fetchImpl: fetchVia(base) });
    await service.startDownload(); while (service.status().downloading) await wait(10);
    const status = service.status();
    assert.equal(status.downloadError, null); assert.equal(status.ready, true); assert.equal(status.engine, 'piper');
    assert.ok(status.runtime.downloaded && fs.existsSync(path.join(dir, 'runtime', 'piper', 'piper')) && fs.existsSync(path.join(dir, 'runtime', 'piper', 'espeak-ng-data', 'phondata')), 'the engine is unpacked');
    assert.equal(fs.readFileSync(path.join(dir, 'voices', 'en_US-ryan-medium.onnx'), 'utf8'), 'ryan model from hugging face');
    assert.equal(fs.readFileSync(path.join(dir, 'voices', 'en_US-lessac-medium.onnx'), 'utf8'), 'old lessac model', 'Lessac fell back to the GitHub release and was renamed');
    assert.ok(requests.some(url => url === encode(VOICES[0].files[1])) && requests.some(url => url === encode(VOICES[0].fallback.url)), 'Hugging Face was tried first');
    assert.deepEqual(status.voices.map(voice => voice.downloaded), [true, true]);
    await service.deleteVoices();
    assert.equal(service.status().ready, false); assert.equal(fs.existsSync(path.join(dir, 'voices')), false); assert.equal(fs.existsSync(path.join(dir, 'runtime')), false);
    await service.dispose();
  } finally { srv.close(); }
});

test('speaking: the engine is started once with the voice and the speed, each sentence comes back as a WAV in order, a new voice or speed restarts it, and it is let go on dispose', async () => {
  const dir = tempDir(), exe = fakePiper(dir);
  fs.mkdirSync(path.join(dir, 'voices'), { recursive: true });
  for (const voice of VOICES) { fs.writeFileSync(path.join(dir, 'voices', voice.id + '.onnx'), 'model'); fs.writeFileSync(path.join(dir, 'voices', voice.id + '.onnx.json'), '{}'); }
  let settings = { voice: 'en_US-lessac-medium', rate: 1 };
  const service = createVoiceService({ dir, platform: 'linux', exePath: exe, getSettings: () => settings, setSettings: next => { settings = next; } });
  assert.equal(service.status().ready, true, 'the engine file stands in for the runtime');
  const [a, b, c] = await Promise.all([service.say('First.'), service.say('Second.'), service.say('Third.')]);
  assert.equal(a.subarray(0, 4).toString(), 'RIFF'); assert.equal(a.subarray(16).toString(), 'First.'); assert.equal(b.subarray(16).toString(), 'Second.'); assert.equal(c.subarray(16).toString(), 'Third.');
  const args = JSON.parse(fs.readFileSync(path.join(dir, 'args.json'), 'utf8'));
  assert.ok(args.includes('--json-input') && args.includes(path.join(dir, 'voices', 'en_US-lessac-medium.onnx')) && args[args.indexOf('--length_scale') + 1] === '1.000' && args.includes('--espeak_data'), JSON.stringify(args));
  assert.equal(service.status().speaking, true);
  service.updateSettings({ voice: 'en_US-ryan-medium', rate: 1.25 });
  assert.deepEqual(settings, { voice: 'en_US-ryan-medium', rate: 1.25 }, 'saved through the callback');
  const d = await service.say('Another voice.'); assert.equal(d.subarray(16).toString(), 'Another voice.');
  const again = JSON.parse(fs.readFileSync(path.join(dir, 'args.json'), 'utf8'));
  assert.ok(again.includes(path.join(dir, 'voices', 'en_US-ryan-medium.onnx')) && again[again.indexOf('--length_scale') + 1] === '0.800', 'restarted with the other voice, faster');
  assert.deepEqual(service.updateSettings({ voice: 'nope', rate: 7 }).settings, { voice: 'en_US-lessac-medium', rate: 1 }, 'unknown values fall back to the defaults');
  await assert.rejects(service.say('   '), /nothing to say/);
  await service.dispose(); assert.equal(service.status().speaking, false);
  fs.rmSync(path.join(dir, 'voices'), { recursive: true, force: true });
  await assert.rejects(service.say('Hello'), error => error.code === 'NO_VOICES');
});

test('the tar unpacker: files, folders and version links, nothing outside the folder', async () => {
  const dir = tempDir(), archive = path.join(dir, 'a.tar.gz');
  fs.writeFileSync(archive, tarGz([['top/', null, '5'], ['top/file.txt', Buffer.from('hello')], ['top/link', null, '2', 'file.txt']]));
  await extractTarGz(archive, path.join(dir, 'out'));
  assert.equal(fs.readFileSync(path.join(dir, 'out', 'top', 'file.txt'), 'utf8'), 'hello'); assert.equal(fs.readFileSync(path.join(dir, 'out', 'top', 'link'), 'utf8'), 'hello');
  fs.writeFileSync(archive, tarGz([['../escape.txt', Buffer.from('no')]]));
  await assert.rejects(extractTarGz(archive, path.join(dir, 'out2')), /outside its folder/);
});

test('wired: the speaker button (a person with sound waves) at the bottom left of the reader, reading the page in reading order and going on by itself', () => {
  const footer = html.slice(html.indexOf('<footer class="reader-footer">'), html.indexOf('</footer>'));
  assert.match(footer, /^<footer class="reader-footer"><button class="reader-button reader-voice" id="reader-voice" type="button" title="Read This Page Aloud"/, 'the first thing in the footer');
  assert.match(footer, /<circle cx="9" cy="7.2" r="3.2"/, 'a head'); assert.match(footer, /M3 20.2c0-3.6 2.7-6 6-6s6 2.4 6 6/, 'shoulders'); assert.match(footer, /M16.6 8.4a3.2 3.2 0 0 1 0 4.2M19 6a6.6 6.6 0 0 1 0 9M21.3 3.8a9.8 9.8 0 0 1 0 13.4/, 'three sound waves');
  assert.match(css, /\.reader-voice\{position:absolute;left:16px;top:50%/, 'at the left edge of the footer');
  assert.ok(reader.includes("$('reader-voice').onclick=toggleVoice;$('reader-voice').addEventListener('pointerdown',holdVoiceStart);for(const type of ['pointerup','pointerleave','pointercancel'])$('reader-voice').addEventListener(type,holdVoiceEnd);"), 'a click, and a hold');
  assert.ok(reader.includes("voiceViewChanged(pageIndicatorText);\n}") && reader.includes("function voiceViewChanged(text){if(!voiceOn||/Analyzing/.test(text))return;"), 'a turn of the page, a panel on, a relocation: the voice starts over with what is on screen');
  assert.ok(reader.includes("function voiceAdvance(run){if(run!==voiceRun||!voiceOn)return;if($('reader-next').disabled){stopVoice();toast('The end of the book.');return;}const before=voiceViewKey();navigatePage(1);"), 'a page done: on to the next, or the end of the book');
  assert.ok(reader.includes("pagesInReadingOrder(pageList(first,last),rightToLeft)") && reader.includes("const format=currentBook.format,rightToLeft=isManga()"), 'both pages of a spread, the right-hand one first in a Manga layout');
  assert.ok(reader.includes("for(const panel of panelsInOrder(analysis)){const index=analysis.panels.indexOf(panel),text=balloonsSpeech(record.balloons.filter((balloon,at)=>assigned[at]===index),rightToLeft);if(text)parts.push(text);}") && reader.includes("function balloonsSpeech(balloons,rightToLeft){return orderBalloons(balloons.map(balloon=>({...balloon.box,balloon})),rightToLeft).map(item=>item.balloon).filter(balloonSure).map(balloon=>balloonText(balloon,rightToLeft)).filter(Boolean).join('\\n\\n');}"), 'panels in reading order, and the balloons inside a panel too');
  assert.ok(reader.includes("const panels=panelsInOrder(analysis),panel=panels[Math.min(comicPanelIndex,panels.length-1)],some=analysis.panels.length>1?panelBalloonSet(record,analysis,panel):record.balloons;") && reader.includes("return analysis.panels.length>1?balloonsSpeech(some,rightToLeft):pageBalloonText(record,null,rightToLeft);}"), 'in an Animation Mode, the panel on screen');
  assert.ok(reader.includes("parts.push(pdf?await voicePdfPageText(number,rightToLeft,run):await comicPageLettering(number-1,rightToLeft,()=>run===voiceRun));"), 'a comic page is read for its lettering only — balloons and captions, not the art');
  assert.ok(reader.includes("if(voiceStatus?.engine==='piper'){let blob;try{blob=await voiceClip(plan,index);}") && reader.includes("return speakWithSystem(text,run);}"), 'Piper when downloaded, the computer’s voices otherwise');
  assert.ok(reader.includes("  stopVoice(true);closeSummaryDialog(true);"), 'the voice stops with the book');
  assert.ok(reader.includes("if(index+1<plan.chunks.length)voiceClip(plan,index+1).catch(()=>{});return playClip(blob,run);"), 'the next sentence is asked for while one plays');
});

test('wired: a click pauses and resumes (from the start of the sentence that was cut off), a three-second hold stops; the pop-up’s speaker button reads the summary with the pages following', () => {
  assert.ok(reader.includes("function toggleVoice(){if(voiceHeld){voiceHeld=false;return;}if(!voiceOn)void startVoice();else if(voicePaused)resumeVoice();else pauseVoice();}"), 'start, pause, resume');
  assert.ok(reader.includes("function pauseVoice(){if(!voiceOn||voicePaused)return;voicePaused=true;voiceRun++;") && reader.includes("cancelVoiceWait();silence();"), 'paused: the sound stops at once');
  assert.ok(reader.includes("const said=await speakChunk(plan,run);if(run!==voiceRun||!said)return;plan.at++;}"), 'only a sentence said to its end counts as said, so a cut-off one is said again from its start');
  assert.ok(reader.includes("if(voicePlan)voicePlan.pausedAt=voiceViewKey();") && reader.includes("function resumeVoice(){if(!voiceOn||!voicePaused)return;voicePaused=false;syncVoiceButton();const plan=voicePlan;if(!plan||plan.pausedAt!==voiceViewKey()){voicePlan=null;void readCurrentView();}else void speakPlan(++voiceRun);}"), 'resumed where it was, or — a page turned meanwhile, a summary too — from the page now on screen');
  assert.ok(reader.includes("function stopVoice(quiet=false){const was=voiceOn;voiceOn=false;voicePaused=false;voicePlan=null;") && reader.includes("if(plan.kind==='page')voiceAdvance(run);else stopVoice();}"), 'a stop (the hold, a summary at its end) forgets the summary: the next click reads the page on screen');
  assert.ok(reader.includes("const VOICE_VIEW_SETTLE_MS=350,VOICE_END_WAIT_MS=2500,VOICE_HOLD_MS=3000,VOICE_TURN_PAUSE_MS=10000;") && reader.includes("voiceHoldTimer=setTimeout(()=>{voiceHoldTimer=0;voiceHeld=true;$('reader-voice').classList.remove('holding');stopVoice();toast('Reading aloud stopped.');},VOICE_HOLD_MS);"), 'a hold of three seconds stops and forgets the place');
  assert.ok(reader.includes("if(voicePaused||voicePlan?.kind==='summary')return;"), 'a page turned while paused, or by the summary itself, does not start the voice over');
  assert.ok(reader.includes("button.title=button.ariaLabel=!voiceOn?'Read This Page Aloud':voicePaused?'Resume Reading Aloud (hold for 3 seconds to stop)':'Pause Reading Aloud (hold for 3 seconds to stop)';"), 'the button says what a click does');
  assert.match(css, /\.reader-voice\.paused\{/); assert.match(css, /\.reader-voice\.holding\{animation:voice-hold 3s linear forwards\}/);
  // The summary pop-up's speaker button: the same icon, at the bottom left of the pop-up; the pop-up closes and the summary is read.
  const actions = html.slice(html.indexOf('<div class="summary-actions">'), html.indexOf('id="summary-done"'));
  assert.match(actions, /^<div class="summary-actions"><button type="button" class="reader-button reader-voice summary-voice" id="summary-voice" title="Read This Summary Aloud" aria-label="Read This Summary Aloud" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="7.2" r="3.2"/, 'first among the buttons, with the speaker icon');
  assert.match(actions, /M16.6 8.4a3.2 3.2 0 0 1 0 4.2M19 6a6.6 6.6 0 0 1 0 9M21.3 3.8a9.8 9.8 0 0 1 0 13.4/, 'the same three sound waves');
  assert.match(css, /\.summary-voice,\.summary-voice\.reader-voice\{position:relative;left:auto;top:auto;transform:none;margin-right:auto;/, 'at the left of Copy and Close');
  assert.ok(reader.includes("$('summary-voice').onclick=()=>{const summary=summaryCurrent;closeSummaryDialog(true);if(!summary?.text)return;stopVoice(true);void startVoice({summary});};"), 'the pop-up closes and the summary is read');
  assert.ok(reader.includes("if(summaryCurrent){summaryCurrent.text=job.text;$('summary-voice').hidden=!roughWordCount(job.text);}"), 'the button appears once the summary is made');
  assert.ok(reader.includes("synced=(summary.kind==='chapter'||summary.kind==='section')&&parts.length>0,pages=synced?summaryPages(chunks,parts):[]"), 'a chapter’s or section’s summary: each sentence with the page it tells of');
  assert.ok(reader.includes("const chunks=speakableChunks(String(summary.text||'').replace(/\\n+/g,'\\n\\n')),"), 'every line of the summary — a heading, a takeaway — is said on its own');
  assert.ok(reader.includes("if(page&&page!==plan.shown){if(plan.shown){button.classList.remove('speaking');if(!(await voiceWait(VOICE_TURN_PAUSE_MS,run)))return;}plan.shown=page;navigateToPage(page);"), 'ten seconds, then the page turns, then the voice goes on');
  assert.ok(reader.includes("button.classList.remove('speaking');if(plan.kind==='page')voiceAdvance(run);else stopVoice();}"), 'a page done: the next page; a summary done: the voice stops');
  assert.ok(reader.includes("return {kind,label:span.label,where,text:joinParts(parts),parts};") && reader.includes("return {kind,label:span.label,text,parts:splitAcrossPages(text,span.from,span.to)};"), 'the pages’ texts are kept apart for the matching: a PDF’s or comic’s page by page, an EPUB’s shared out over its pages');
});

test('wired: Settings > Application has Download Voices, Cancel and Delete Voices, the voice and the speed; the main process keeps the settings and speaks on this computer only', () => {
  const application = html.slice(html.indexOf('id="settings-panel-application"'), html.indexOf('id="settings-panel-metadata"'));
  assert.ok(application.indexOf('id="settings-model"') < application.indexOf('id="settings-voices"'), 'under the language model');
  assert.match(application, /<button type="button" class="btn small" id="voices-download">Download Voices<\/button>/);
  assert.match(application, /<button type="button" class="btn small secondary" id="voices-delete" hidden>Delete Voices<\/button>/);
  assert.ok(application.includes('id="voices-cancel" hidden>Cancel Download</button>') && application.includes('id="voice-select"') && application.includes('id="voice-rate"'));
  assert.ok(src.includes("$('voices-download').onclick=downloadVoices;$('voices-cancel').onclick=cancelVoicesDownload;$('voices-delete').onclick=deleteVoices;$('colorizer-choose').onclick=chooseColorizerModel;$('colorizer-delete').onclick=deleteColorizerModel;$('voice-select').onchange=$('voice-rate').onchange=saveVoiceSettings;"));
  assert.ok(src.includes("function openLibrarySettings(){resetLibraryDraft();refreshModelStatus();refreshVoicesStatus();"));
  assert.ok(src.includes("button.textContent='Click Again to Delete the Voices'"), 'deleting asks twice');
  for (const route of ["web.get('/api/voice/status'", "web.post('/api/voice/download'", "web.post('/api/voice/download/cancel'", "web.delete('/api/voice'", "web.put('/api/voice/settings'", "web.post('/api/voice/say'"]) { const at = main.indexOf(route); assert.ok(at > 0, route); assert.ok(/voiceOnly\(req, res\)/.test(main.slice(at, at + 200)), route + ' is for this computer only'); }
  assert.ok(main.includes("serverPort, voiceSettings, metadataSettings, startOnLogin, favoritesPerProfile: true, openedFiles") && main.includes("voiceSettings = normalizeVoiceSettings(saved.voiceSettings);"), 'the voice and speed are saved with the library and read back');
  assert.ok(main.includes("const voiceService = createVoiceService({ dir: path.join(app.getPath('userData'), 'voices')"));
  assert.ok(main.includes("voiceService.dispose().catch(() => {});"), 'the engine is let go when Leaf quits');
  assert.match(readme, /voice reader/i); assert.match(readme, /Download Voices/);
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
});
