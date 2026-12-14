// ─────────────────────────────────────────────────────────────────────────────
// Der Abgleich in beide Richtungen (v0.543)
//
// Anlass, sinngemaess: „Ich moechte meinen VDR vom Laufwerk nachziehen, aber
// niemals versehentlich etwas loeschen oder verdrehen."
//
// Die eine Richtung gab es seit v0.519: Was kommt an, was ist unveraendert,
// was wuerde eine neue Fassung. Die andere fehlte: Was steht im Datenraum und
// nicht mehr im Ordner auf dem Laufwerk? Ohne diese Haelfte sieht man, was
// dazukommt, aber nicht, wo die beiden Staende auseinanderlaufen.
//
// Geprueft wird vor allem, was NICHT gemeldet wird. Ein Hinweis, der bei jedem
// Teil-Upload den halben Datenraum auffuehrt, wird nach dem zweiten Mal
// weggeklickt, und dann nuetzt er nichts mehr.
// ─────────────────────────────────────────────────────────────────────────────
const { plan } = require('../utils/abgleich');

let fail = 0;
const ok = (name, cond, zusatz) => {
  console.log((cond ? '✓' : '✗ FEHLER') + ' ' + name + (zusatz && !cond ? `  [${zusatz}]` : ''));
  if (!cond) fail++;
};

// Datenraum:
//  1 Finanzen
//    2 BWA.pdf        (Pruefsumme aaa)
//    3 Jahresabschluss.pdf
//  4 Personal
//    5 Vertraege.pdf
//  6 Teaser.pdf       (auf der Wurzel)
const ITEMS = [
  { id: 1, parent_id: null, is_folder: 1, name: 'Finanzen' },
  { id: 2, parent_id: 1, is_folder: 0, name: 'BWA.pdf', checksum_sha256: 'aaa', size: 10, version: 1 },
  { id: 3, parent_id: 1, is_folder: 0, name: 'Jahresabschluss.pdf', checksum_sha256: 'bbb', size: 20, version: 2 },
  { id: 4, parent_id: null, is_folder: 1, name: 'Personal' },
  { id: 5, parent_id: 4, is_folder: 0, name: 'Vertraege.pdf', checksum_sha256: 'ccc', size: 30, version: 1 },
  { id: 6, parent_id: null, is_folder: 0, name: 'Teaser.pdf', checksum_sha256: 'ddd', size: 5, version: 1 },
];
const db = { all: async () => ITEMS };

(async () => {
  // ── Was lokal fehlt, wird genannt ──────────────────────────────────────
  {
    const p = await plan(db, {
      projectId: 1,
      manifest: [{ pfad: 'Finanzen/BWA.pdf', pruefsumme: 'aaa', groesse: 10 }],
    });
    const pfade = p.nur_online.map((d) => d.pfad);
    ok('die Datei im selben Ordner, die lokal fehlt, wird gemeldet',
      pfade.includes('Finanzen/Jahresabschluss.pdf'), JSON.stringify(pfade));
    ok('und die Zaehlung nennt sie', p.zahlen.nur_online === 1, JSON.stringify(p.zahlen));
    ok('die Fassung steht dabei',
      p.nur_online.find((d) => d.pfad === 'Finanzen/Jahresabschluss.pdf')?.fassung === 2,
      JSON.stringify(p.nur_online));
  }

  // ── Was in einem gar nicht angefassten Ordner liegt, bleibt still ──────
  {
    const p = await plan(db, {
      projectId: 1,
      manifest: [{ pfad: 'Finanzen/BWA.pdf', pruefsumme: 'aaa', groesse: 10 }],
    });
    const pfade = p.nur_online.map((d) => d.pfad);
    ok('ein Ordner, den der Upload nicht betrifft, wird nicht aufgefuehrt',
      !pfade.some((x) => x.startsWith('Personal')), JSON.stringify(pfade));
    ok('und die Wurzel auch nicht, solange von dort nichts kommt',
      !pfade.includes('Teaser.pdf'), JSON.stringify(pfade));
  }

  // ── Die Wurzel zaehlt mit, sobald von dort etwas kommt ─────────────────
  {
    const p = await plan(db, {
      projectId: 1,
      manifest: [{ pfad: 'Organigramm.pdf', pruefsumme: 'eee', groesse: 7 }],
    });
    ok('dann faellt auf, dass der Teaser lokal fehlt',
      p.nur_online.map((d) => d.pfad).includes('Teaser.pdf'), JSON.stringify(p.nur_online));
  }

  // ── Ein neuer Ordner meldet nichts, dort steht noch nichts ─────────────
  {
    const p = await plan(db, {
      projectId: 1,
      manifest: [{ pfad: 'Markt/Studie.pdf', pruefsumme: 'fff', groesse: 9 }],
    });
    ok('ein Ordner, den es online noch nicht gibt, meldet nichts',
      p.nur_online.length === 0, JSON.stringify(p.nur_online));
    ok('die erste Richtung arbeitet weiter wie bisher',
      p.zahlen.neu === 1 && p.neue_ordner.includes('Markt'), JSON.stringify(p.zahlen));
  }

  // ── Vollstaendiger Abgleich: nichts laeuft auseinander ─────────────────
  {
    const p = await plan(db, {
      projectId: 1,
      manifest: [
        { pfad: 'Finanzen/BWA.pdf', pruefsumme: 'aaa', groesse: 10 },
        { pfad: 'Finanzen/Jahresabschluss.pdf', pruefsumme: 'bbb', groesse: 20 },
      ],
    });
    ok('bei deckungsgleichem Ordner bleibt die Liste leer', p.nur_online.length === 0,
      JSON.stringify(p.nur_online));
    ok('und nichts ist zu tun', p.zahlen.unveraendert === 2 && p.zahlen.geaendert === 0,
      JSON.stringify(p.zahlen));
  }

  // ── Gross- und Kleinschreibung trennt nicht ────────────────────────────
  {
    const p = await plan(db, {
      projectId: 1,
      manifest: [{ pfad: 'finanzen/bwa.PDF', pruefsumme: 'aaa', groesse: 10 }],
    });
    ok('derselbe Name in anderer Schreibweise gilt als derselbe',
      !p.nur_online.map((d) => d.pfad).includes('Finanzen/BWA.pdf'), JSON.stringify(p.nur_online));
  }

  console.log(fail ? `\n${fail} Fehler` : '\nAlles grün');
  process.exit(fail ? 1 : 0);
})();
