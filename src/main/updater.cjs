'use strict';
// "Search for an update" (Settings > Application): asks GitHub which release of Leaf is the newest, offers it when it is newer than the one that runs, and, when the person says yes, downloads that release's installer and runs it (it replaces the
// installed Leaf and opens it again). Only github.com is spoken to, over https: the API for the release, then the release's own download address and the file servers GitHub sends it on to. The installer is checked against the size and the
// SHA-256 that GitHub lists for it before it is run. Only Node's built-in modules are used; the network and the starting of the installer are handed in, so the tests run with neither.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// The GitHub repository whose releases are Leaf's, as "owner/name": https://github.com/jeremybris/leaf (2.0.3: the source is public there, and its releases hold the installers; until then the installers were on a page of their own,
// jeremybris/leaf-releases, because the source was private). It must be public: Leaf reads the newest release without signing in.
// It is not a setting: Search for an update always asks this one.
const REPOSITORY = 'jeremybris/leaf';
const API = 'https://api.github.com';
const MAX_INSTALLER_BYTES = 800 * 1024 * 1024;
const REDIRECTS = 5;

// "owner/name" from what a person types: the name itself, or the address of the repository (with or without https://, with .git, or with a page of the repository after the name). An empty string when it is neither.
function parseRepository(input) {
  const match = /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/)?([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9._-]{1,100})(?:[/?#].*)?$/i.exec(String(input ?? '').trim());
  if (!match) return '';
  const name = match[2].replace(/\.git$/i, '');
  return !name || /^\.+$/.test(name) ? '' : match[1] + '/' + name;
}

const versionOf = text => { const match = /(\d{1,6})\.(\d{1,6})\.(\d{1,6})/.exec(String(text ?? '')); return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null; };
const compareVersions = (a, b) => { for (let at = 0; at < 3; at++) if (a[at] !== b[at]) return a[at] > b[at] ? 1 : -1; return 0; };

// Where a release of the repository keeps its files: the only address an installer is taken from.
const isReleaseUrl = (url, repository) => { try { const at = new URL(String(url)); return at.protocol === 'https:' && at.hostname === 'github.com' && !at.username && !at.password && at.pathname.toLowerCase().startsWith('/' + repository.toLowerCase() + '/releases/download/'); } catch { return false; } };
// GitHub sends a release file on to its own file servers; no other host is followed.
const isFileHost = host => host === 'github.com' || /(^|\.)githubusercontent\.com$/.test(host);

// The Windows installer among a release's files: Leaf Book Library Setup <version>.exe (GitHub writes the spaces of an uploaded name as dots), else the only .exe there is. null when there is none.
function pickInstaller(release, repository) {
  const files = (Array.isArray(release?.assets) ? release.assets : []).filter(file => file && typeof file.name === 'string' && /\.exe$/i.test(file.name) && typeof file.browser_download_url === 'string' && (file.state === undefined || file.state === 'uploaded') && isReleaseUrl(file.browser_download_url, repository));
  const setups = files.filter(file => /setup/i.test(file.name) && !/uninstall/i.test(file.name));
  const chosen = setups.find(file => /^leaf[ ._-]*book[ ._-]*library[ ._-]*setup/i.test(file.name)) || setups[0] || (files.length === 1 ? files[0] : null);
  if (!chosen) return null;
  const digest = /^sha256:([0-9a-f]{64})$/i.exec(String(chosen.digest || ''));
  return { name: chosen.name.slice(0, 200), url: chosen.browser_download_url, size: Number.isSafeInteger(chosen.size) && chosen.size > 0 ? chosen.size : 0, sha256: digest ? digest[1].toLowerCase() : '' };
}

// Asks GitHub for the newest release of the repository and says how it stands against `current`: { status: 'newer' | 'current' | 'ahead' | 'none' | 'error', message, current, latest, installer? }.
// A release that is older than the running version (this build is ahead of what is published) is not offered: it would be a step back.
async function checkLatest({ repository, current, fetch: fetchImpl = globalThis.fetch, timeout = 15000 }) {
  const mine = versionOf(current), where = 'github.com/' + repository;
  let response;
  try { response = await fetchImpl(API + '/repos/' + repository + '/releases/latest', { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'LeafBookLibrary/' + String(current), 'X-GitHub-Api-Version': '2022-11-28' }, signal: AbortSignal.timeout(timeout) }); }
  catch (error) { return { status: 'error', message: 'GitHub could not be reached' + (error?.message ? ' (' + error.message + ')' : '') + '. Check the internet connection and try again.' }; }
  if (response.status === 404) return { status: 'none', message: 'No release is published at ' + where + ' (or the address is not right).' };
  if (response.status === 403 || response.status === 429) return { status: 'error', message: 'GitHub asks not to be asked so often (HTTP ' + response.status + '). Try again in a few minutes.' };
  if (!response.ok) return { status: 'error', message: 'GitHub answered with an error (HTTP ' + response.status + ').' };
  let release;
  try { release = JSON.parse(await response.text()); } catch { return { status: 'error', message: 'GitHub\'s answer could not be read.' }; }
  const latest = versionOf(release?.tag_name) || versionOf(release?.name);
  if (!latest) return { status: 'error', message: 'The newest release at ' + where + ' has no version number in its name.' };
  const base = { current: mine ? mine.join('.') : String(current), latest: latest.join('.') }, order = mine ? compareVersions(latest, mine) : 1;
  if (order === 0) return { ...base, status: 'current', message: 'You have the latest version (' + base.current + ').' };
  if (order < 0) return { ...base, status: 'ahead', message: 'This version (' + base.current + ') is newer than the latest release at ' + where + ' (' + base.latest + '), so there is nothing to download.' };
  const installer = pickInstaller(release, repository);
  if (!installer) return { ...base, status: 'error', message: 'Version ' + base.latest + ' is published at ' + where + ', but it has no Windows installer (a Leaf Book Library Setup .exe) attached.' };
  return { ...base, status: 'newer', installer };
}

// Downloads the installer to `file` (through file + '.part'), following GitHub's redirects only to GitHub's own hosts, and checks its size and SHA-256 against what the release lists. Returns { file, bytes, verified }.
// `signal` stops it (the error is an AbortError); `onProgress(received, total)` is called as the pieces come.
async function downloadInstaller({ installer, repository, file, fetch: fetchImpl = globalThis.fetch, signal, onProgress = () => {} }) {
  if (!isReleaseUrl(installer?.url, repository)) throw new Error('The installer is not at a release address of github.com/' + repository + ', so it was not downloaded.');
  if (installer.size > MAX_INSTALLER_BYTES) throw new Error('The installer is larger than Leaf expects, so it was not downloaded.');
  let url = installer.url, response = null;
  for (let hop = 0; hop <= REDIRECTS; hop++) {
    response = await fetchImpl(url, { redirect: 'manual', signal, headers: { 'User-Agent': 'LeafBookLibrary', Accept: 'application/octet-stream' } });
    if (![301, 302, 303, 307, 308].includes(response.status)) break;
    const next = new URL(response.headers.get('location') || '', url);
    if (next.protocol !== 'https:' || next.username || next.password || !isFileHost(next.hostname)) throw new Error('GitHub sent the download to ' + next.hostname + ', which Leaf does not use, so it was not downloaded.');
    try { await response.body?.cancel(); } catch {}
    url = next.href; response = null;
  }
  if (!response) throw new Error('GitHub sent the download on too many times.');
  if (!response.ok || !response.body) throw new Error('GitHub did not send the installer (HTTP ' + response.status + ').');
  const total = installer.size || Number(response.headers.get('content-length')) || 0;
  if (total > MAX_INSTALLER_BYTES) throw new Error('The installer is larger than Leaf expects, so it was not downloaded.');
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  const part = file + '.part', hash = crypto.createHash('sha256'), out = fs.createWriteStream(part);
  let received = 0, failure = null;
  out.on('error', error => { failure = failure || error; });
  const closed = () => new Promise(resolve => { if (out.closed) resolve(); else out.once('close', resolve); });
  const drop = () => fs.promises.rm(part, { force: true, maxRetries: 10, retryDelay: 50 }).catch(() => {});
  const discard = async () => { out.destroy(); await closed(); await drop(); };
  try {
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      if (failure) throw failure;
      received += value.length; if (received > MAX_INSTALLER_BYTES) throw new Error('The installer is larger than Leaf expects, so it was stopped.');
      hash.update(value); if (!out.write(value)) await new Promise(resolve => { out.once('drain', resolve); out.once('error', resolve); });
      onProgress(received, total);
    }
    await new Promise(resolve => out.end(resolve)); await closed(); if (failure) throw failure;
  } catch (error) { await discard(); throw error; }
  const sha256 = hash.digest('hex');
  const refuse = async message => { await drop(); throw new Error(message); };
  if (installer.size && received !== installer.size) await refuse('The installer that arrived is ' + received + ' bytes, but GitHub lists it as ' + installer.size + ', so it was not run.');
  if (installer.sha256 && sha256 !== installer.sha256) await refuse('The installer that arrived does not match the SHA-256 that GitHub lists for it, so it was not run.');
  const handle = await fs.promises.open(part, 'r'); const head = Buffer.alloc(2); try { await handle.read(head, 0, 2, 0); } finally { await handle.close(); }
  if (head.toString('latin1') !== 'MZ') await refuse('What arrived is not a Windows program, so it was not run.');
  await fs.promises.rm(file, { force: true }); await fs.promises.rename(part, file);
  return { file, bytes: received, verified: Boolean(installer.sha256) };
}

const quote = text => "'" + String(text).replace(/'/g, "''") + "'";

// What the helper does once Leaf has handed over: it waits for Leaf (the process `pid`) to end, runs the installer quietly (--updated, /S: no windows) and waits until it has finished, then starts Leaf again from `exe`,
// whether or not the installer succeeded (Leaf has to come back). It is a PowerShell script that is handed over encoded, so that no path has to be quoted on a command line.
// With `doneFile` it writes that file as its last act (a second after starting Leaf): the progress window below closes when it sees it.
function restartScript({ installer, exe, pid, doneFile }) {
  return [
    '$ErrorActionPreference = "SilentlyContinue"',
    'Wait-Process -Id ' + Math.trunc(Number(pid)) + ' -Timeout 60',
    'Start-Process -FilePath ' + quote(installer) + ' -ArgumentList "--updated", "/S", "--force-run" -Wait',
    'Start-Sleep -Seconds 2',
    'Start-Process -FilePath ' + quote(exe),
    ...(doneFile ? ['Start-Sleep -Seconds 1', 'Set-Content -LiteralPath ' + quote(doneFile) + ' -Value "done"'] : []),
  ].join('\n');
}

// The small window that stays on the screen while the installer works (Leaf has closed by then, and the installer itself shows nothing): the version, a bar that moves, and the line that Leaf opens again by itself. The installer
// does not say how far it is, so the bar only moves; the pop-up inside Leaf, before this one, is the one with real numbers. It is a second PowerShell script, started apart from the helper: if it cannot be shown, the update goes on without it.
// It closes four seconds after `doneFile` appears (the helper has started Leaf), or after ten minutes whatever happens, or when the person closes it.
function progressWindowScript({ version, exe, doneFile }) {
  return `$ErrorActionPreference = 'Stop'
try {
  Add-Type -Namespace Leaf -Name Native -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr window, int command);'
  [void][Leaf.Native]::SetProcessDPIAware()
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
  [System.Windows.Forms.Application]::EnableVisualStyles()
  $version = ${quote(version)}
  $exe = ${quote(exe)}
  $done = ${quote(doneFile)}
  $mint = [System.Drawing.Color]::FromArgb(185, 229, 201)
  $grey = [System.Drawing.Color]::FromArgb(148, 161, 173)
  # (The sizes below are for a screen at 100%; this program is told to use the real pixels of the screen, so it multiplies them by the screen's scale itself: WinForms' own scaling does nothing in PowerShell.)
  $scale = 1.0
  try { $probe = [System.Drawing.Graphics]::FromHwnd([System.IntPtr]::Zero); $scale = [Math]::Max(1.0, $probe.DpiX / 96); $probe.Dispose() } catch { }
  function Px($value) { return [int][Math]::Round($value * $scale) }
  $form = New-Object System.Windows.Forms.Form
  $form.Text = 'Leaf Book Library'
  $form.ClientSize = New-Object System.Drawing.Size -ArgumentList (Px 440), (Px 144)
  $form.StartPosition = 'CenterScreen'
  $form.FormBorderStyle = 'FixedDialog'
  $form.MaximizeBox = $false
  $form.MinimizeBox = $false
  $form.TopMost = $true
  $form.BackColor = [System.Drawing.Color]::FromArgb(25, 33, 41)
  $form.ForeColor = [System.Drawing.Color]::FromArgb(241, 243, 241)
  try { $form.Icon = [System.Drawing.Icon]::ExtractAssociatedIcon($exe) } catch { }
  $rows = New-Object System.Windows.Forms.FlowLayoutPanel
  $rows.FlowDirection = 'TopDown'; $rows.WrapContents = $false; $rows.Dock = 'Fill'
  $rows.Padding = New-Object System.Windows.Forms.Padding -ArgumentList (Px 24), (Px 20), (Px 24), (Px 16)
  $form.Controls.Add($rows)
  function Add-Label($text, $font, $color, $below) {
    $label = New-Object System.Windows.Forms.Label
    $label.AutoSize = $true; $label.MaximumSize = New-Object System.Drawing.Size -ArgumentList (Px 392), 0
    $label.Text = $text; $label.Font = $font; $label.ForeColor = $color
    $label.Margin = New-Object System.Windows.Forms.Padding -ArgumentList 0, 0, 0, (Px $below)
    $rows.Controls.Add($label); return $label
  }
  [void](Add-Label 'UPDATING LEAF' (New-Object System.Drawing.Font('Segoe UI', 8, [System.Drawing.FontStyle]::Bold)) $mint 4)
  $title = Add-Label ('Installing version ' + $version) (New-Object System.Drawing.Font('Segoe UI Semibold', 14)) $form.ForeColor 8
  $note = Add-Label 'Leaf has closed. It opens again by itself in about a minute.' (New-Object System.Drawing.Font('Segoe UI', 9)) $grey 16
  $track = New-Object System.Windows.Forms.Panel
  $track.Size = New-Object System.Drawing.Size -ArgumentList (Px 392), (Px 6); $track.Margin = New-Object System.Windows.Forms.Padding -ArgumentList 0; $track.BackColor = [System.Drawing.Color]::FromArgb(43, 54, 64)
  $bar = New-Object System.Windows.Forms.Panel
  $bar.BackColor = $mint; $bar.Height = (Px 6); $bar.Top = 0
  $track.Controls.Add($bar); $rows.Controls.Add($track)
  $clock = [System.Diagnostics.Stopwatch]::StartNew()
  $at = @{ x = 0; step = 0; closeAt = 0 }
  $timer = New-Object System.Windows.Forms.Timer
  $timer.Interval = 25
  $timer.Add_Tick({
    try {
      $width = [int]($track.Width * 0.3)
      $bar.Width = $width
      $at.x += [int]([Math]::Max(3, $track.Width / 70))
      if ($at.x -gt $track.Width) { $at.x = -$width }
      $bar.Left = $at.x
      $at.step++
      if ($at.step % 8 -eq 0) {
        if ($at.closeAt -eq 0 -and (Test-Path -LiteralPath $done)) {
          $at.closeAt = $clock.ElapsedMilliseconds + 4000
          $title.Text = 'Installed version ' + $version
          $note.Text = 'Opening Leaf Book Library…'
        }
        if (($at.closeAt -gt 0 -and $clock.ElapsedMilliseconds -ge $at.closeAt) -or $clock.ElapsedMilliseconds -ge 600000) { $timer.Stop(); $form.Close() }
      }
    } catch { }
  })
  # (This script is started hidden, and Windows then hides the first window such a program opens: it is shown a second time here.)
  $form.Add_Shown({ [void][Leaf.Native]::ShowWindow($form.Handle, 5); $form.Activate(); $timer.Start() })
  [System.Windows.Forms.Application]::Run($form)
} catch { }`;
}

// Starts that helper apart from this program (through cmd /c start /b: run from a real Electron process, a PowerShell started directly, attached or detached, was lost when the program ended, this one is not). Resolves when it has started.
// The installer is also given --force-run, so that the installer starts Leaf itself when it can; the helper starting it as well does no harm (the second Leaf hands over to the first and ends).
// With `doneFile` and `version` the progress window is started as well, the same way, after the helper; whether it could be started does not matter to the update.
// (cmd.exe takes a command line of 8191 characters at most, and the window's script is longer than that once encoded: it is written to a file beside `doneFile`, and what is encoded is the line that reads and runs it.)
function launchInstaller({ installer, exe, pid = process.pid, version = '', doneFile = '' }, spawn) {
  const apart = script => spawn('cmd.exe', ['/d', '/c', 'start', '', '/b', 'powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, stdio: 'ignore' });
  const showProgressWindow = () => {
    try {
      const file = path.join(path.dirname(doneFile), 'progress-window.ps1');
      fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, progressWindowScript({ version, exe, doneFile }), 'utf8');
      const window = apart('& ([scriptblock]::Create([System.IO.File]::ReadAllText(' + quote(file) + ')))'); window?.once?.('error', () => {}); window?.unref?.();
    } catch {}
  };
  return new Promise((resolve, reject) => {
    let child; try { child = apart(restartScript({ installer, exe, pid, doneFile })); } catch (error) { reject(error); return; }
    child.once('error', reject);
    child.once('spawn', () => { try { child.unref(); } catch {} if (doneFile && version) showProgressWindow(); resolve(); });
  });
}

// What became of an update that was started. Just before Leaf hands over to the helper it writes a note: the version it was and the version it should become. The Leaf that opens afterwards reads the note and says how it went:
// 'done' when this version is the new one (or a newer one), 'failed' when it is still older (the installer did not replace it). null when there is no note, it cannot be read, or it is more than a day old (it is no longer about this start).
function updateOutcome(note, current, now = Date.now()) {
  const to = versionOf(note?.to), mine = versionOf(current), at = Date.parse(note?.at);
  if (!to || !mine || !Number.isFinite(at) || now - at > 24 * 3600 * 1000 || at - now > 3600 * 1000) return null;
  return { status: compareVersions(mine, to) >= 0 ? 'done' : 'failed', from: versionOf(note?.from)?.join('.') || '', to: to.join('.'), current: mine.join('.') };
}

module.exports = { REPOSITORY, parseRepository, restartScript, progressWindowScript, versionOf, compareVersions, isReleaseUrl, isFileHost, pickInstaller, checkLatest, downloadInstaller, launchInstaller, updateOutcome };
