'use strict';
// "Search for an Update" on Android. The Windows updater (src/main/updater.cjs) looks for the Setup .exe of the newest release, checks that it is
// a Windows program and hands it to a PowerShell helper: none of that fits a phone. Here the same release is asked for its .apk, the file is
// checked against the size and the SHA-256 GitHub lists for it (and that it is an .apk), and Android is asked to install it: the phone shows its own
// "Do you want to update this app?" and the person says yes there. Everything else (versions, addresses, what the window is told) is the Windows
// updater's own code.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');

function forAndroid(real, { askPage, updatesDir }) {
  function pickInstaller(release, repository) {
    const files = (Array.isArray(release?.assets) ? release.assets : []).filter(file => file && typeof file.name === 'string' && /\.apk$/i.test(file.name) && typeof file.browser_download_url === 'string' && (file.state === undefined || file.state === 'uploaded') && real.isReleaseUrl(file.browser_download_url, repository));
    const chosen = files.find(file => /^leaf/i.test(file.name)) || files[0]; if (!chosen) return null;
    const digest = /^sha256:([0-9a-f]{64})$/i.exec(String(chosen.digest || ''));
    return { name: chosen.name.slice(0, 200), url: chosen.browser_download_url, size: Number.isSafeInteger(chosen.size) && chosen.size > 0 ? chosen.size : 0, sha256: digest ? digest[1].toLowerCase() : '' };
  }
  async function checkLatest({ repository, current, fetch: fetchImpl = globalThis.fetch, timeout = 15000 }) {
    const mine = real.versionOf(current), where = 'github.com/' + repository;
    let response;
    try { response = await fetchImpl('https://api.github.com/repos/' + repository + '/releases/latest', { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'LeafBookLibrary/' + String(current), 'X-GitHub-Api-Version': '2022-11-28' }, signal: AbortSignal.timeout(timeout) }); }
    catch (error) { return { status: 'error', message: 'GitHub could not be reached' + (error?.message ? ' (' + error.message + ')' : '') + '. Check the internet connection and try again.' }; }
    if (response.status === 404) return { status: 'none', message: 'No release is published at ' + where + '.' };
    if (response.status === 403 || response.status === 429) return { status: 'error', message: 'GitHub asks not to be asked so often (HTTP ' + response.status + '). Try again in a few minutes.' };
    if (!response.ok) return { status: 'error', message: 'GitHub answered with an error (HTTP ' + response.status + ').' };
    let release; try { release = JSON.parse(await response.text()); } catch { return { status: 'error', message: 'GitHub\'s answer could not be read.' }; }
    const latest = real.versionOf(release?.tag_name) || real.versionOf(release?.name);
    if (!latest) return { status: 'error', message: 'The newest release at ' + where + ' has no version number in its name.' };
    const base = { current: mine ? mine.join('.') : String(current), latest: latest.join('.') }, order = mine ? real.compareVersions(latest, mine) : 1;
    if (order === 0) return { ...base, status: 'current', message: 'You have the latest version (' + base.current + ').' };
    if (order < 0) return { ...base, status: 'ahead', message: 'This version (' + base.current + ') is newer than the latest release at ' + where + ' (' + base.latest + '), so there is nothing to download.' };
    const installer = pickInstaller(release, repository);
    if (!installer) return { ...base, status: 'error', message: 'Version ' + base.latest + ' is published at ' + where + ', but it has no Android app (an .apk) attached.' };
    return { ...base, status: 'newer', installer };
  }
  async function downloadInstaller({ installer, repository, file, fetch: fetchImpl = globalThis.fetch, signal, onProgress = () => {} }) {
    if (!real.isReleaseUrl(installer?.url, repository)) throw new Error('The app is not at a release address of github.com/' + repository + ', so it was not downloaded.');
    const response = await fetchImpl(installer.url, { redirect: 'follow', signal, headers: { 'User-Agent': 'LeafBookLibrary' } });
    if (!response.ok || !response.body) throw new Error('The download failed (HTTP ' + response.status + ').');
    if (!real.isFileHost(new URL(response.url).hostname)) throw new Error('The download was sent to an address that is not GitHub\'s, so it was stopped.');
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    const part = file + '.part', out = fs.createWriteStream(part), hash = crypto.createHash('sha256'), total = installer.size || Number(response.headers.get('content-length')) || 0; let received = 0, head = null;
    try {
      for await (const chunk of response.body) { const bytes = Buffer.from(chunk); if (!head) head = bytes.subarray(0, 2); received += bytes.length; if (received > 600 * 1024 * 1024) throw new Error('The app is larger than Leaf expects, so the download was stopped.'); hash.update(bytes); if (!out.write(bytes)) await new Promise(resolve => out.once('drain', resolve)); onProgress(received, total); }
      await new Promise((resolve, reject) => out.end(error => (error ? reject(error) : resolve())));
      if (installer.size && received !== installer.size) throw new Error('The download is not whole (' + received + ' of ' + installer.size + ' bytes).');
      if (installer.sha256 && hash.digest('hex') !== installer.sha256) throw new Error('The download does not match what GitHub lists for it, so it was not installed.');
      if (!head || head.toString('latin1') !== 'PK') throw new Error('What arrived is not an Android app, so it was not installed.');
      await fs.promises.rename(part, file);
    } catch (error) { out.destroy(); await fs.promises.rm(part, { force: true }).catch(() => {}); throw error; }
    return { file, bytes: received, verified: Boolean(installer.sha256) };
  }
  // The file goes where the app may hand it to Android from, and the page asks the app to start the installation.
  async function launchInstaller({ installer, version = '' }) {
    await fs.promises.mkdir(updatesDir, { recursive: true });
    for (const old of await fs.promises.readdir(updatesDir).catch(() => [])) await fs.promises.rm(path.join(updatesDir, old), { force: true }).catch(() => {});
    const target = path.join(updatesDir, 'Leaf-Book-Library-' + String(version).replace(/[^0-9.]/g, '') + '.apk');
    try { await fs.promises.rename(installer, target); } catch { await fs.promises.copyFile(installer, target); await fs.promises.rm(installer, { force: true }).catch(() => {}); }
    const started = await askPage('install', target, 20000);
    if (started !== true) throw new Error('Android could not be asked to install the update. The app is saved as ' + target + '.');
    return { started: true };
  }
  return { ...real, pickInstaller, checkLatest, downloadInstaller, launchInstaller };
}

module.exports = { forAndroid };
