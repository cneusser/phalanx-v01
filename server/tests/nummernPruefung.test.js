// ─────────────────────────────────────────────────────────────────────────────
// Stimmt die Nummerierung noch mit dem Baum überein? (v0.549)
//
// Anlass: Unter „Clean Team / 7.2 Preise, Konditionen und Kundenverträge"
// standen Ordner, die mit 7.1.1 bis 7.1.9 nummeriert waren. Eines von beiden
// ist falsch, und von aussen sieht man nicht, welches.
//
// Die Nummer ist keine Zierde. In der Q&A-Liste und im Kaufvertrag steht
// „siehe 7.1.3". Sagt die Nummer etwas anderes als der Baum, zeigen zwei
// Quellen auf dieselbe Sache und widersprechen sich, und das faellt erst auf,
// wenn jemand die falsche Datei oeffnet.
//
// Geprueft wird hier vor allem, was NICHT gemeldet werden darf. Eine Pruefung,
// die bei jedem zweiten Ordner anschlaegt, wird nach dem ersten Mal ignoriert.
// ─────────────────────────────────────────────────────────────────────────────
const { pruefe, praefix, ohneNummer } = require('../utils/nummernPruefung');

let fail = 0;
const ok = (name, cond, zusatz) => {
  console.log((cond ? '✓' : '✗ FEHLER') + ' ' + name + (zusatz && !cond ? `  [${zusatz}]` : ''));
  if (!cond) fail++;
};

const O = (id, parent, name) => ({ id, parent_id: parent, name, is_folder: 1 });
const D = (id, parent, name) => ({ id, parent_id: parent, name, is_folder: 0 });

// ── Das Praefix selbst ──────────────────────────────────────────────────
ok('„7.1.3 Preise" hat das Praefix 7.1.3', praefix('7.1.3 Preise') === '7.1.3', praefix('7.1.3 Preise'));
ok('„7 Clean Team" hat 7', praefix('7 Clean Team') === '7', praefix('7 Clean Team'));
ok('„2. Unternehmen" hat 2', praefix('2. Unternehmen') === '2', praefix('2. Unternehmen'));
ok('„10_Bestand" hat keines, die Zahl klebt am Namen', praefix('10_Bestand') === null, praefix('10_Bestand'));
ok('„Personal" hat keines', praefix('Personal') === null, praefix('Personal'));
ok('der Name ohne Nummer bleibt lesbar', ohneNummer('7.1.3 Preise') === 'Preise', ohneNummer('7.1.3 Preise'));

// ── Der gemeldete Fall ──────────────────────────────────────────────────
{
  const baum = [
    O(1, null, '7 Clean Team'),
    O(2, 1, '7.2 Preise, Konditionen und Kundenverträge'),
    O(3, 2, '7.1.1 EWE AG'),
    O(4, 2, '7.1.2 REWE_Penny'),
    D(9, 3, 'Vertrag.pdf'),
  ];
  const r = pruefe(baum);
  ok('die beiden Ordner unter 7.2 werden gemeldet', r.zahlen.passt_nicht_zur_ebene === 2, JSON.stringify(r.zahlen));
  ok('mit dem erwarteten Praefix', r.funde[0].erwartet === '7.2.x', JSON.stringify(r.funde[0]));
  ok('und 7.2 selbst nicht, das passt unter 7', !r.funde.some((f) => f.id === 2), JSON.stringify(r.funde.map((f) => f.id)));
  ok('Dateien bleiben aussen vor', !r.funde.some((f) => f.id === 9), '');
}

// ── Ein stimmiger Baum meldet nichts ────────────────────────────────────
{
  const baum = [
    O(1, null, '7 Clean Team'),
    O(2, 1, '7.1 Personal'),
    O(3, 1, '7.2 Preise'),
    O(4, 3, '7.2.1 EWE AG'),
    O(5, 3, '7.2.2 REWE'),
  ];
  const r = pruefe(baum);
  ok('ein stimmiger Baum bleibt still', r.zahlen.gesamt === 0, JSON.stringify(r.funde));
}

// ── Ein Baum ganz ohne Nummern meldet ebenfalls nichts ──────────────────
{
  const baum = [O(1, null, 'Finanzen'), O(2, 1, 'Jahresabschluesse'), O(3, 1, 'Steuern')];
  const r = pruefe(baum);
  ok('ohne Nummern gibt es nichts zu melden', r.zahlen.gesamt === 0, JSON.stringify(r.funde));
}

// ── Dieselbe Nummer zweimal auf einer Ebene ─────────────────────────────
{
  const baum = [O(1, null, '3 Finanzen'), O(2, 1, '3.1 Bilanzen'), O(3, 1, '3.1 Auswertungen')];
  const r = pruefe(baum);
  ok('die Dublette wird gemeldet', r.zahlen.doppelt_auf_der_ebene === 1, JSON.stringify(r.funde));
}

// ── Einer ohne Nummer zwischen nummerierten ─────────────────────────────
{
  const baum = [O(1, null, '3 Finanzen'), O(2, 1, '3.1 Bilanzen'), O(3, 1, '3.2 Steuern'), O(4, 1, 'Sonstiges')];
  const r = pruefe(baum);
  ok('der eine ohne Nummer faellt auf', r.zahlen.ohne_nummer === 1, JSON.stringify(r.funde));

  // Aber nicht, wenn nur einer von dreien nummeriert ist: Dann ist die
  // Nummerierung keine Ordnung, sondern ein Einzelfall.
  const locker = [O(1, null, 'Finanzen'), O(2, 1, '3.1 Bilanzen'), O(3, 1, 'Steuern'), O(4, 1, 'Sonstiges')];
  ok('ein einzelner nummerierter Ordner macht noch keine Ordnung',
    pruefe(locker).zahlen.ohne_nummer === 0, JSON.stringify(pruefe(locker).funde));
}

// ── Die oberste Ebene hat keinen Elternteil, also keinen Widerspruch ────
{
  const baum = [O(1, null, '1 Transaktion'), O(2, null, '7 Clean Team'), O(3, null, '3 Finanzen')];
  const r = pruefe(baum);
  ok('oben wird keine Reihenfolge erzwungen', r.zahlen.gesamt === 0, JSON.stringify(r.funde));
}

console.log(fail ? `\n${fail} Fehler` : '\nAlles grün');
process.exit(fail ? 1 : 0);
