// ─────────────────────────────────────────────────────────────────────────────
// Das Verzeichnis des Datenraums (v0.551)
//
// Anlass: Der Mandant soll den Datenraum pruefen und freigeben. Dafuer durch
// 96 Ordner zu klicken ist der falsche Weg; er braucht ein Blatt, das er
// neben sich legen kann.
//
// Die eigentliche Pruefung ist nicht, ob die Liste vollstaendig ist, sondern
// wo sie aufhoert. Ein Verzeichnis, das die Namen der Unterlagen in einem
// gesperrten Bereich nennt, verraet genau das, was dieser Bereich schuetzt.
// Eine Gehaltsliste ist auch dem Namen nach eine Gehaltsliste.
// ─────────────────────────────────────────────────────────────────────────────
const { baue, umfang } = require('../utils/datenraumVerzeichnis');

let fail = 0;
const ok = (name, cond, zusatz) => {
  console.log((cond ? '✓' : '✗ FEHLER') + ' ' + name + (zusatz && !cond ? `  [${zusatz}]` : ''));
  if (!cond) fail++;
};

const O = (id, parent, name, extra = {}) => ({ id, parent_id: parent, name, is_folder: 1, position: id, ...extra });
const D = (id, parent, name, size = 1024, extra = {}) => ({ id, parent_id: parent, name, is_folder: 0, size, position: id, ...extra });

// Datenraum:
//  1 Finanzen
//    2 BWA.pdf
//  3 Clean Team (vertraulich)
//    4 Gehaltsliste.xlsx
//    5 Unterordner
//      6 Tantieme.pdf
//  7 Teaser.pdf
const BAUM = [
  O(1, null, '3 Finanzen'),
  D(2, 1, 'BWA.pdf', 2048),
  O(3, null, '7 Clean Team', { confidential: 1 }),
  D(4, 3, 'Gehaltsliste.xlsx', 4096),
  O(5, 3, '7.1 Vertraege'),
  D(6, 5, 'Tantieme.pdf', 1024),
  D(7, null, 'Teaser.pdf', 512),
];

// ── Umfang lesbar ───────────────────────────────────────────────────────
ok('512 Bytes bleiben Bytes', umfang(512) === '512 B', umfang(512));
ok('2048 werden 2 KB', umfang(2048) === '2 KB', umfang(2048));
ok('anderthalb Millionen werden 1.4 MB', umfang(1468006) === '1.4 MB', umfang(1468006));
ok('nichts bleibt leer', umfang(0) === '' && umfang(null) === '', '');

// ── Das Team sieht alles ────────────────────────────────────────────────
{
  const r = baue(BAUM);
  const namen = r.zeilen.map((z) => z.name);
  ok('alle sieben Eintraege stehen drin', r.zeilen.length === 7, JSON.stringify(namen));
  ok('die Gehaltsliste auch', namen.includes('Gehaltsliste.xlsx'), JSON.stringify(namen));
  ok('Clean Team ist als vertraulich gekennzeichnet',
    r.zeilen.find((z) => z.name === '7 Clean Team')?.vertraulich === true, '');
  ok('die Zahlen stimmen', r.zahlen.ordner === 3 && r.zahlen.dateien === 4, JSON.stringify(r.zahlen));
  ok('und der Umfang auch', r.zahlen.umfang === '8 KB', r.zahlen.umfang);
  ok('Ordner stehen vor Dateien',
    r.zeilen[0].name === '3 Finanzen', JSON.stringify(namen.slice(0, 3)));
  ok('die Tiefe wird mitgegeben',
    r.zeilen.find((z) => z.name === 'Tantieme.pdf')?.tiefe === 2,
    JSON.stringify(r.zeilen.map((z) => [z.name, z.tiefe])));
}

// ── Ein Kaeufer ohne Freigabe sieht den Bereich, nicht den Inhalt ───────
{
  const sichtbar = new Set([1, 2, 3, 7]);          // Clean Team ja, Inhalt nein
  const zu = new Set([3]);
  const r = baue(BAUM, { nurIds: sichtbar, gesperrt: zu });
  const namen = r.zeilen.map((z) => z.name);
  ok('der gesperrte Bereich wird genannt', namen.includes('7 Clean Team'), JSON.stringify(namen));
  ok('und als gesperrt gekennzeichnet',
    r.zeilen.find((z) => z.name === '7 Clean Team')?.gesperrt === true, '');
  ok('die Gehaltsliste steht nicht im Verzeichnis',
    !namen.includes('Gehaltsliste.xlsx'), JSON.stringify(namen));
  ok('auch nicht der Unterordner darin', !namen.includes('7.1 Vertraege'), JSON.stringify(namen));
  ok('und nichts, was tiefer liegt', !namen.includes('Tantieme.pdf'), JSON.stringify(namen));
  ok('die Zahlen zaehlen nur das Genannte',
    r.zahlen.dateien === 2 && r.zahlen.ordner === 2, JSON.stringify(r.zahlen));
}

// ── Was gar nicht sichtbar ist, taucht nirgends auf ─────────────────────
{
  const r = baue(BAUM, { nurIds: new Set([1, 2]), gesperrt: new Set() });
  const namen = r.zeilen.map((z) => z.name);
  ok('nur die freigegebene Ecke steht im Verzeichnis',
    namen.length === 2 && namen.includes('BWA.pdf'), JSON.stringify(namen));
  ok('Clean Team wird nicht einmal erwaehnt', !namen.some((n) => /Clean/.test(n)), JSON.stringify(namen));
}

// ── Ein leerer Datenraum ist kein Fehler ────────────────────────────────
{
  const r = baue([]);
  ok('ein leerer Datenraum ergibt ein leeres Verzeichnis',
    r.zeilen.length === 0 && r.zahlen.dateien === 0, JSON.stringify(r.zahlen));
}

console.log(fail ? `\n${fail} Fehler` : '\nAlles grün');
process.exit(fail ? 1 : 0);
