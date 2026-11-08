const crypto = require('node:crypto');
// The pairing PIN of a shared library (1.9.86): four digits, typed once on the computer that connects (it keeps the PIN and uses it again by itself when the host forgets its session).
// Four digits are only ten thousand guesses, so wrong guesses are counted: an address that gets the PIN wrong five times in ten minutes is refused for fifteen, and the host as a whole refuses everybody for fifteen minutes
// after forty wrong guesses in fifteen. A right PIN is never asked for while a refusal lasts (an answer that told a right guess from a wrong one would let the guessing go on).
const LENGTH = 4;
const newPin = () => String(crypto.randomInt(0, 10 ** LENGTH)).padStart(LENGTH, '0');
const isShort = pin => new RegExp('^[0-9]{' + LENGTH + '}$').test(String(pin || ''));
const normalize = value => String(value || '').normalize('NFKC').toUpperCase().replace(/[^A-Z0-9]/g, '');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
// Whether `given` is one of `pins` (the current PIN, and the longer one an earlier Leaf made when a computer was paired with it); every PIN is compared, whatever the answer, so that the time says nothing.
function matches(given, pins) {
  const wanted = normalize(given); let ok = false;
  for (const pin of pins) { const clean = normalize(pin); if (clean && same(wanted, clean)) ok = true; }
  return ok;
}
const addressOf = value => String(value || '').replace(/^::ffff:/i, '');
function createLimiter({ now = Date.now, perAddress = 5, addressWindowMs = 10 * 60 * 1000, total = 40, totalWindowMs = 15 * 60 * 1000, lockMs = 15 * 60 * 1000 } = {}) {
  const byAddress = new Map(); let all = [], hostLockedUntil = 0;
  const recent = (list, windowMs, at) => list.filter(time => at - time < windowMs);
  function check(address) {
    const at = now(), key = addressOf(address);
    if (at < hostLockedUntil) return { allowed: false, retryAfterMs: hostLockedUntil - at, why: 'host' };
    const entry = byAddress.get(key);
    if (entry && at < entry.lockedUntil) return { allowed: false, retryAfterMs: entry.lockedUntil - at, why: 'address' };
    return { allowed: true, retryAfterMs: 0 };
  }
  function fail(address) {
    const at = now(), key = addressOf(address), entry = byAddress.get(key) || { times: [], lockedUntil: 0 };
    entry.times = recent(entry.times, addressWindowMs, at); entry.times.push(at); if (entry.times.length >= perAddress) { entry.lockedUntil = at + lockMs; entry.times = []; }
    byAddress.set(key, entry);
    all = recent(all, totalWindowMs, at); all.push(at); if (all.length >= total) { hostLockedUntil = at + lockMs; all = []; }
    if (byAddress.size > 500) for (const [other, value] of byAddress) if (value.lockedUntil < at && !value.times.length) byAddress.delete(other);
  }
  function succeed(address) { byAddress.delete(addressOf(address)); }
  return { check, fail, succeed };
}
const waitText = ms => { const minutes = Math.max(1, Math.ceil(ms / 60000)); return minutes === 1 ? 'a minute' : minutes + ' minutes'; };
module.exports = { LENGTH, newPin, isShort, matches, createLimiter, waitText };
