// ─────────────────────────────────────────────────────────────────────────────
// Der Ersatzweg des Bot-Tests (v0.555)
//
// Der Schlüssel war gesetzt, und trotzdem kamen 228 Registrierungen in
// dreissig Tagen herein, die wenigsten echt. Die Tür war der Ersatzweg: Konnte
// das Widget beim Nutzer nicht laden, schickt der Browser ein Ersatzkennwort,
// und die Prüfung liess durch. Ein Roboter schickt dasselbe Kennwort mit.
//
// Seit v0.555 trennt die Prüfung nach Zweck. Geprüft wird genau diese
// Trennung, denn beide Hälften sind wichtig: Die Registrierung muss zu sein,
// und die Anmeldung muss offen bleiben. Wer sich nicht mehr anmelden kann,
// ruft an, und dann war die Abwehr teurer als der Angriff.
// ─────────────────────────────────────────────────────────────────────────────
const { strict: assert } = require('node:assert');
const test = require('node:test');

const UNAVAILABLE = '__unavailable__';

test('ohne Schlüssel bleibt alles offen, sonst steht die Plattform', async () => {
  delete process.env.TURNSTILE_SECRET;
  delete require.cache[require.resolve('../utils/turnstile')];
  const { verifyTurnstile } = require('../utils/turnstile');
  assert.equal(await verifyTurnstile(UNAVAILABLE, '1.2.3.4', { zweck: 'registrierung' }), true);
  assert.equal(await verifyTurnstile(null, '1.2.3.4', { zweck: 'registrierung' }), true);
});

test('mit Schlüssel ist der Ersatzweg bei der Registrierung zu', async () => {
  process.env.TURNSTILE_SECRET = 'pruefstand-geheim';
  delete require.cache[require.resolve('../utils/turnstile')];
  const { verifyTurnstile } = require('../utils/turnstile');
  assert.equal(await verifyTurnstile(UNAVAILABLE, '1.2.3.4', { zweck: 'registrierung' }), false,
    'Der Ersatzweg der Registrierung ist wieder offen, und damit die Tür für Werberoboter');
});

test('bei der Anmeldung bleibt er offen', async () => {
  process.env.TURNSTILE_SECRET = 'pruefstand-geheim';
  delete require.cache[require.resolve('../utils/turnstile')];
  const { verifyTurnstile } = require('../utils/turnstile');
  assert.equal(await verifyTurnstile(UNAVAILABLE, '1.2.3.4', { zweck: 'login' }), true,
    'Ein echter Nutzer mit blockierendem Browser käme nicht mehr hinein');
  assert.equal(await verifyTurnstile(UNAVAILABLE, '1.2.3.4'), true,
    'Ohne Angabe des Zwecks gilt die Anmeldung, nicht die Registrierung');
});

test('ganz ohne Kennwort wird immer abgewiesen', async () => {
  process.env.TURNSTILE_SECRET = 'pruefstand-geheim';
  delete require.cache[require.resolve('../utils/turnstile')];
  const { verifyTurnstile } = require('../utils/turnstile');
  assert.equal(await verifyTurnstile('', '1.2.3.4', { zweck: 'login' }), false);
  assert.equal(await verifyTurnstile(null, '1.2.3.4', { zweck: 'registrierung' }), false);
});

test('die Registrierung übergibt ihren Zweck auch wirklich', () => {
  const quelle = require('fs').readFileSync(`${__dirname}/../routes/auth.js`, 'utf8');
  const stellen = quelle.match(/verifyTurnstile\([^)]*\)/g) || [];
  assert.ok(stellen.length >= 2, 'Es sollte mindestens Anmeldung und Registrierung geben');
  assert.ok(stellen.some((s) => /zweck: 'registrierung'/.test(s)),
    'Die Registrierung ruft die Prüfung ohne ihren Zweck auf, damit gilt dort der offene Weg');
});
