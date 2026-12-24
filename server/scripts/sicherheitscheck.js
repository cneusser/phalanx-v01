#!/usr/bin/env node
/**
 * Sicherheits- und Auslieferungscheck gegen eine laufende Instanz.
 *
 * Gedacht für den regelmäßigen Blick, nicht für einmal im Jahr: Was hier
 * geprüft wird, sind die Dinge, die still kaputtgehen. Eine fehlende
 * Kompression merkt niemand, eine abgelaufene Sicherheitskopfzeile auch nicht,
 * und ein neues Paket mit bekannter Lücke meldet sich nicht von selbst.
 *
 *   node scripts/sicherheitscheck.js                      (Produktion)
 *   node scripts/sicherheitscheck.js --basis https://...  (andere Stufe)
 *   node scripts/sicherheitscheck.js --json               (für die Maschine)
 *
 * Rückgabewert 1, wenn etwas Rotes dabei ist. Damit lässt sich der Lauf in
 * eine Pipeline hängen, ohne das Ergebnis zu lesen.
 */
const { execFile } = require('child_process');
const path = require('path');

const arg = (name, fallback = null) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : fallback;
};
const BASIS = (arg('basis', 'https://www.capitalmatch.de')).replace(/\/+$/, '');
const ALS_JSON = process.argv.includes('--json');

const befunde = [];
const melde = (stufe, bereich, text, rat = '') => befunde.push({ stufe, bereich, text, rat });

// ── 1. Sicherheitskopfzeilen ───────────────────────────────────────────────
// Jede dieser Zeilen schliesst eine Angriffsart aus. Fehlt eine, ist die
// Angriffsart wieder offen, ohne dass sich sonst etwas ändert.
const PFLICHT = {
  'strict-transport-security': {
    pruefe: (w) => /max-age=(\d+)/.test(w) && Number(w.match(/max-age=(\d+)/)[1]) >= 31536000,
    rat: 'max-age auf mindestens ein Jahr (31536000) setzen',
  },
  'content-security-policy': {
    pruefe: (w) => w.includes("default-src 'self'") && !/script-src[^;]*'unsafe-eval'/.test(w),
    rat: "default-src 'self' und kein unsafe-eval im script-src",
  },
  'x-content-type-options': { pruefe: (w) => w === 'nosniff', rat: 'auf nosniff setzen' },
  'x-frame-options': { pruefe: (w) => /sameorigin|deny/i.test(w), rat: 'SAMEORIGIN oder DENY' },
  'referrer-policy': { pruefe: (w) => w.length > 0, rat: 'no-referrer oder strict-origin-when-cross-origin' },
  'permissions-policy': { pruefe: (w) => w.length > 0, rat: 'ungenutzte Browserfunktionen abschalten' },
  'cross-origin-opener-policy': { pruefe: (w) => /same-origin/.test(w), rat: 'same-origin' },
};

async function kopfzeilen() {
  const res = await fetch(BASIS + '/', { redirect: 'follow' });
  for (const [name, regel] of Object.entries(PFLICHT)) {
    const wert = res.headers.get(name) || '';
    if (!wert) melde('rot', 'Kopfzeilen', `${name} fehlt`, regel.rat);
    else if (!regel.pruefe(wert)) melde('gelb', 'Kopfzeilen', `${name} zu schwach: ${wert.slice(0, 90)}`, regel.rat);
  }
  // Eine Richtlinie, die alles erlaubt, verhindert nichts.
  const csp = res.headers.get('content-security-policy') || '';
  for (const weit of ["connect-src 'self' https:", "img-src 'self' data: blob: https:"]) {
    if (csp.includes(weit)) {
      melde('gelb', 'Kopfzeilen', `die Richtlinie erlaubt ${weit.split(' ')[0]} auf jede Adresse`,
        'auf die Dienste eingrenzen, die wirklich angesprochen werden');
    }
  }
  if (!(res.headers.get('cache-control') || '').includes('no-store')) {
    melde('gelb', 'Auslieferung', 'die Einstiegsseite darf zwischengespeichert werden',
      'no-store, damit nach einer Fassung keine alte Seite liegen bleibt');
  }
}

// ── 2. Auslieferung: Kompression und Zwischenspeicher ──────────────────────
async function auslieferung() {
  const html = await (await fetch(BASIS + '/')).text();
  const treffer = html.match(/\/assets\/[^"']+\.js/);
  if (!treffer) { melde('gelb', 'Auslieferung', 'kein Bundle in der Seite gefunden'); return; }
  const url = BASIS + treffer[0];

  const roh = await fetch(url, { headers: { 'Accept-Encoding': 'identity' } });
  const gepackt = await fetch(url, { headers: { 'Accept-Encoding': 'br, gzip' } });
  const art = gepackt.headers.get('content-encoding');
  const groesse = Number(roh.headers.get('content-length') || 0);
  if (!art) {
    melde('rot', 'Auslieferung',
      `das Bundle geht unkomprimiert hinaus (${(groesse / 1024).toFixed(0)} kB)`,
      'compression in den Server haengen, das spart rund drei Viertel');
  }
  if (groesse > 1024 * 1024) {
    melde('gelb', 'Auslieferung', `das Bundle ist ${(groesse / 1048576).toFixed(2)} MB gross`,
      'Seiten mit React.lazy aufteilen, damit nicht jeder alles laedt');
  }
  const cc = gepackt.headers.get('cache-control') || '';
  if (!cc.includes('immutable') && !/max-age=\d{6,}/.test(cc)) {
    melde('gelb', 'Auslieferung', 'die Bundles werden nicht dauerhaft zwischengespeichert',
      'max-age=31536000, immutable fuer alles unter /assets');
  }
}

// ── 3. Bekannte Luecken in den Abhaengigkeiten ─────────────────────────────
function audit(ordner) {
  return new Promise((fertig) => {
    execFile('npm', ['audit', '--omit=dev', '--json'], { cwd: ordner, maxBuffer: 20 * 1024 * 1024 },
      (fehler, aus) => {
        try {
          const d = JSON.parse(aus || '{}');
          const z = (d.metadata && d.metadata.vulnerabilities) || {};
          fertig({ ordner: path.basename(ordner), ...z, namen: Object.keys(d.vulnerabilities || {}) });
        } catch { fertig(null); }
      });
  });
}

async function abhaengigkeiten() {
  for (const ordner of [path.join(__dirname, '..'), path.join(__dirname, '..', '..', 'client')]) {
    const r = await audit(ordner);
    if (!r) continue;
    if (r.critical) melde('rot', 'Pakete', `${r.ordner}: ${r.critical} kritisch (${r.namen.join(', ')})`, 'npm audit ansehen');
    if (r.high) melde('rot', 'Pakete', `${r.ordner}: ${r.high} hoch (${r.namen.join(', ')})`, 'npm audit ansehen');
    if (r.moderate) melde('gelb', 'Pakete', `${r.ordner}: ${r.moderate} mittel`, 'bei Gelegenheit beheben');
  }
}

(async () => {
  await kopfzeilen().catch((e) => melde('rot', 'Kopfzeilen', `nicht erreichbar: ${e.message}`));
  await auslieferung().catch((e) => melde('gelb', 'Auslieferung', `nicht messbar: ${e.message}`));
  await abhaengigkeiten().catch(() => {});

  if (ALS_JSON) { console.log(JSON.stringify({ basis: BASIS, befunde }, null, 2)); }
  else {
    console.log(`\nSicherheitscheck ${BASIS}\n${'─'.repeat(60)}`);
    if (!befunde.length) console.log('Nichts zu beanstanden.');
    for (const b of befunde) {
      console.log(`${b.stufe === 'rot' ? '🔴' : '🟡'} [${b.bereich}] ${b.text}`);
      if (b.rat) console.log(`     → ${b.rat}`);
    }
    console.log('');
  }
  process.exit(befunde.some((b) => b.stufe === 'rot') ? 1 : 0);
})();
