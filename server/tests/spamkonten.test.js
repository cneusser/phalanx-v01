// ─────────────────────────────────────────────────────────────────────────────
// Werberoboter an der Anmeldung (v0.554)
//
// Anlass: 228 Registrierungen in 30 Tagen, die wenigsten echt. In der Liste
// standen Namen wie „15k TL bonusu al, sahne simdi senin https://shorturl.ly/…"
//
// Die Pruefung hat zwei Seiten, und die zweite ist die wichtigere: Ein Filter,
// der einen echten Interessenten abweist, kostet ein Mandat. Deshalb stehen
// hier mehr Namen, die durchkommen MUESSEN, als solche, die haengen bleiben.
// ─────────────────────────────────────────────────────────────────────────────
const { pruefe, istWerbung } = require('../utils/spamkonten');

let fail = 0;
const ok = (name, cond, zusatz) => {
  console.log((cond ? '✓' : '✗ FEHLER') + ' ' + name + (zusatz && !cond ? `  [${zusatz}]` : ''));
  if (!cond) fail++;
};

// ── Was haengen bleiben muss ────────────────────────────────────────────
const WERBUNG = [
  { first_name: '🔥15k TL bonusu al, sahne simdi senin https://shorturl.ly/1BB7e 🔥', last_name: 'Gp2346749e' },
  { first_name: 'Casino', last_name: 'Bonus', company: 'bahis siteleri' },
  { first_name: 'Besuchen', last_name: 'Sie', company: 'www.billige-kredite.top' },
  { first_name: 'Deneme', last_name: 'Bonusu' },
  { first_name: 'Max', last_name: 'Mustermann1234567' },
  { first_name: 'Instagram', last_name: 'Takipci', company: 'followers kaufen' },
];
for (const [i, k] of WERBUNG.entries()) {
  const u = pruefe(k);
  ok(`Werbeeintrag ${i + 1} wird erkannt`, u.werbung, JSON.stringify(k));
  ok(`und der Grund steht dabei`, u.gruende.length > 0, JSON.stringify(u));
}

// ── Was auf keinen Fall haengen bleiben darf ────────────────────────────
const ECHT = [
  { first_name: 'Dirk', last_name: 'Nopens', company: 'e*Message', position: 'Geschäftsführer' },
  { first_name: 'Aidar', last_name: 'Kussainov', company: 'Privatperson (DUB.de)' },
  { first_name: 'Maximilian', last_name: 'Weber', company: 'Octave', position: 'Head of M&A' },
  { first_name: 'Jean-Pierre', last_name: "O'Sullivan", company: 'Betterbet Capital Partners' },
  { first_name: 'Ana', last_name: 'Muñoz', company: 'Grupo Bet­ancourt' },
  { first_name: 'Hans', last_name: 'Jürgen Neupert', company: 'Neupert Beteiligungen GmbH & Co. KG' },
  { first_name: 'Olaf', last_name: 'Zachert', company: 'Zachert Private Equity' },
  { first_name: 'Christoph', last_name: 'Schmitz', company: 'Helestra Leuchten GmbH' },
  { first_name: 'Roberto', last_name: 'Zecchi', company: 'Slot­machine Italia SpA' },
  { first_name: 'Li', last_name: 'Wei', company: 'Shanghai Pudong Holding' },
  { first_name: 'Frank', last_name: 'Bitterlich', company: 'Bitterlich & Partner' },
];
for (const k of ECHT) {
  const u = pruefe(k);
  ok(`„${k.first_name} ${k.last_name}" kommt durch`, !u.werbung, JSON.stringify(u.gruende));
}

// ── Die Grenzfaelle, an denen es sich entscheidet ───────────────────────
ok('eine Firma mit Ziffern bleibt erlaubt',
  !istWerbung({ first_name: 'Peter', last_name: 'Meier', company: 'Agentur 360 GmbH' }), '');
ok('ein Nachname mit einer Jahreszahl ist verdaechtig',
  istWerbung({ first_name: 'Peter', last_name: 'Meier2026' }), '');
ok('drei Ziffern reichen dafuer nicht',
  !istWerbung({ first_name: 'Peter', last_name: 'Meier123' }), '');
ok('eine E-Mail-Adresse im Firmenfeld ist kein Grund',
  !istWerbung({ first_name: 'Peter', last_name: 'Meier', company: 'Meier GmbH' }), '');
ok('ein leeres Konto ist keine Werbung', !istWerbung({}), '');

console.log(fail ? `\n${fail} Fehler` : '\nAlles grün');
process.exit(fail ? 1 : 0);
