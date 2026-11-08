// Run with: node --test
// The pairing PIN is four digits (1.9.86): made at random, a longer PIN an earlier Leaf made still works for the computers paired with it, and wrong guesses are counted and refused (four digits are only ten thousand guesses).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pin = require('../src/main/pairing-pin.cjs');
const main = fs.readFileSync(new URL('../src/main/main.cjs', import.meta.url), 'utf8'), html = fs.readFileSync(new URL('../src/renderer/index.html', import.meta.url), 'utf8');

test('a new PIN is four digits, with its leading zeros, and different ones come', () => {
  const seen = new Set(); for (let i = 0; i < 400; i++) { const made = pin.newPin(); assert.match(made, /^[0-9]{4}$/); seen.add(made); }
  assert.ok(seen.size > 300, 'at random: ' + seen.size);
  assert.equal(pin.isShort('0042'), true); assert.equal(pin.isShort('42'), false); assert.equal(pin.isShort('A1B2C3D4'), false); assert.equal(pin.isShort(''), false); assert.equal(pin.isShort(null), false);
});

test('the right PIN matches however it is typed; the longer PIN of an earlier Leaf still matches; nothing else does', () => {
  assert.equal(pin.matches('0042', ['0042', '']), true); assert.equal(pin.matches(' 00-42 ', ['0042', '']), true); assert.equal(pin.matches('0043', ['0042', '']), false);
  assert.equal(pin.matches('a1b2-c3d4', ['0042', 'A1B2C3D4']), true, 'the PIN a computer was paired with before 1.9.86'); assert.equal(pin.matches('', ['0042', '']), false, 'an empty PIN is no PIN'); assert.equal(pin.matches(undefined, ['', '']), false);
});

test('wrong guesses: five from one address in ten minutes close that address for fifteen; forty in all close the host for fifteen; a right PIN clears the count; nothing is asked of a closed door', () => {
  let at = 1000000; const limiter = pin.createLimiter({ now: () => at });
  assert.equal(limiter.check('10.0.0.5').allowed, true);
  for (let i = 0; i < 4; i++) { limiter.fail('10.0.0.5'); at += 1000; } assert.equal(limiter.check('10.0.0.5').allowed, true, 'four wrong: still open');
  limiter.fail('10.0.0.5'); const closed = limiter.check('10.0.0.5'); assert.equal(closed.allowed, false); assert.equal(closed.why, 'address'); assert.ok(closed.retryAfterMs > 14 * 60 * 1000 && closed.retryAfterMs <= 15 * 60 * 1000);
  assert.equal(limiter.check('10.0.0.6').allowed, true, 'another address is not closed'); assert.equal(limiter.check('::ffff:10.0.0.5').allowed, false, 'the same address written the other way');
  at += 15 * 60 * 1000 + 1; assert.equal(limiter.check('10.0.0.5').allowed, true, 'open again after the fifteen minutes');
  for (let i = 0; i < 3; i++) limiter.fail('10.0.0.7'); limiter.succeed('10.0.0.7'); for (let i = 0; i < 4; i++) limiter.fail('10.0.0.7'); assert.equal(limiter.check('10.0.0.7').allowed, true, 'a right PIN cleared the count');
  at += 11 * 60 * 1000; const slow = pin.createLimiter({ now: () => at }); for (let i = 0; i < 8; i++) { slow.fail('10.0.0.8'); at += 3 * 60 * 1000; } assert.equal(slow.check('10.0.0.8').allowed, true, 'wrong guesses spread over a long time are not five in ten minutes');
  const host = pin.createLimiter({ now: () => at }); for (let i = 0; i < 40; i++) host.fail('10.1.' + Math.floor(i / 4) + '.' + (i % 4)); const all = host.check('10.9.9.9'); assert.equal(all.allowed, false); assert.equal(all.why, 'host', 'many addresses together close the host');
  assert.equal(pin.waitText(14 * 60 * 1000 + 5), '15 minutes'); assert.equal(pin.waitText(1000), 'a minute');
});

test('wired: the PIN is made four digits at the start (an older one is kept as the legacy PIN and saved at once), the login counts wrong guesses before it says anything, and the windows say 4-digit', () => {
  assert.ok(main.includes("if (!pairingPin.isShort(networkPin)) { if (networkPin && !networkLegacyPin) networkLegacyPin = networkPin; networkPin = pairingPin.newPin(); try { persist(); } catch {} }"));
  assert.ok(main.includes("networkLegacyPin = typeof saved.networkLegacyPin === 'string' ? saved.networkLegacyPin : '';") && main.includes('networkEnabled, networkPin, networkLegacyPin, serverPort, voiceSettings,'), 'the old PIN is loaded and saved');
  const login = main.slice(main.indexOf("web.post('/api/remote/login'"), main.indexOf("web.put('/api/settings/network'"));
  assert.ok(login.indexOf('pinLimiter.check(address)') < login.indexOf('pairingPin.matches(req.body?.pin, [networkPin, networkLegacyPin])'), 'a closed door is not asked the PIN');
  assert.ok(login.includes("res.status(429)") && login.includes("res.set('Retry-After'") && login.includes('pinLimiter.fail(address); return res.status(401)') && login.includes('pinLimiter.succeed(address);'));
  assert.ok(login.indexOf('pinLimiter.succeed(address);') < login.indexOf('noteClientAddress('));
  assert.ok(!main.includes("crypto.randomBytes(4).toString('hex').toUpperCase()") && !/8-character/.test(main + html));
  assert.ok(html.includes('Enter the current 4-digit PIN shown in Settings &gt; Sharing on the host computer.') && html.includes('placeholder="4-digit PIN"'));
});
