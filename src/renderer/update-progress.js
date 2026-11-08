// What the pop-up of an update shows at each stage, as plain data made from what /api/update/status says (src.js draws it): the download with its real percentage, the install (the installer does not say how far it is: the bar only moves),
// and, in the Leaf that opens after the install, how it went. null when nothing is to be shown.
const STEPS = ['Download', 'Install', 'Restart'];
const steps = states => STEPS.map((label, at) => ({ label, state: states[at] }));
const sizeOf = bytes => Math.round(bytes / 1048576) + ' MB';

export function describeUpdate(status, formatSize = sizeOf) {
  if (!status) return null;
  const version = status.latest || '';
  if (status.phase === 'downloading') {
    const received = Math.max(0, Number(status.received) || 0), total = Math.max(0, Number(status.total) || 0), percent = total ? Math.min(100, Math.floor(received / total * 100)) : 0;
    return {
      mode: 'downloading', eyebrow: 'UPDATE', heading: 'Updating to version ' + version, text: 'Downloading the new version. When it is here, Leaf closes, installs it and opens again by itself.',
      bar: total ? 'percent' : 'busy', percent, detail: total ? percent + '%  ·  ' + formatSize(received) + ' of ' + formatSize(total) : formatSize(received) + ' downloaded',
      steps: steps(['active', 'todo', 'todo']), action: 'cancel', okLabel: '',
    };
  }
  if (status.phase === 'installing') {
    return {
      mode: 'installing', eyebrow: 'UPDATE', heading: 'Updating to version ' + version, text: 'Installing version ' + version + '. Leaf closes in a moment and opens again by itself in about a minute.',
      bar: 'busy', percent: 100, detail: 'Download finished' + (status.total ? ' (' + formatSize(status.total) + ')' : '') + '.', steps: steps(['done', 'active', 'todo']), action: null, okLabel: '',
    };
  }
  if (status.phase === 'failed') {
    return { mode: 'failed', eyebrow: 'UPDATE', heading: 'The update did not finish', text: status.message || 'The update could not be made.', bar: 'none', percent: 0, detail: '', steps: [], action: 'close', okLabel: 'Close' };
  }
  const outcome = status.phase === 'idle' ? status.outcome : null;
  if (outcome?.status === 'done') {
    return {
      mode: 'done', eyebrow: 'UPDATE', heading: 'Leaf is now version ' + outcome.current, text: outcome.from ? 'The update from version ' + outcome.from + ' is finished.' : 'The update is finished.',
      bar: 'percent', percent: 100, detail: '', steps: steps(['done', 'done', 'done']), action: 'close', okLabel: 'OK',
    };
  }
  if (outcome?.status === 'failed') {
    return {
      mode: 'unfinished', eyebrow: 'UPDATE', heading: 'The update to version ' + outcome.to + ' did not finish', text: 'Leaf is still version ' + outcome.current + '. To try again, search for an update in Settings, under Application.',
      bar: 'none', percent: 0, detail: '', steps: [], action: 'close', okLabel: 'Close',
    };
  }
  return null;
}
