// ─────────────────────────────────────────────────────────────────────────────
// Mehrere auf einmal (v0.520)
//
// Anlass, wörtlich: „Weiterhin wäre es schön, wenn ich mehrere Dateien
// auswählen kann (Alle, einzelne) und dann eine Sammelentscheidung im
// Datenraum treffen kann."
//
// Bei 72 Unterlagen in einem Mandat ist eine Handlung je Zeile keine
// Handhabung. Eine Sammelhandlung ist aber auch der Knopf, mit dem sich in
// einem Zug viel kaputtmachen lässt. Geprüft wird deshalb vor allem, was sie
// nicht darf:
//
//   · Etwas tun, das nicht auf der Liste steht.
//   · In ein fremdes Mandat greifen.
//   · Einen Ordner in seinen eigenen Unterbaum schieben und damit einen Ast
//     vom Baum trennen.
//   · Einen Fehlschlag verschweigen.
//
// Und das Löschen geht in den Papierkorb, nicht weiter. Ein Griff daneben bei
// zwanzig Zeilen auf einmal muss sich zurückholen lassen.
// ─────────────────────────────────────────────────────────────────────────────

const { hochfahren, zaehler } = require('./lauf');

const PORT = 5617;

(async () => {
  const { db, ruf, alsNutzer, mandat, kaeufer } = await hochfahren({ port: PORT });
  const { ok, schluss } = zaehler();

  const admin = await db.get("SELECT * FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1");
  const tAdmin = alsNutzer(admin);
  const pid = await mandat('PRUEF_STAPEL');
  const fremd = await mandat('PRUEF_STAPEL_FREMD');

  const ordner = async (name, parent = null, projekt = pid) => db.insert(
    `INSERT INTO safe_items (tenant_id, project_id, parent_id, name, is_folder) VALUES (1, ?, ?, ?, 1) RETURNING id`,
    [projekt, parent, name]);
  const datei = async (name, parent = null, projekt = pid) => db.insert(
    `INSERT INTO safe_items (tenant_id, project_id, parent_id, name, is_folder, storage_key) VALUES (1, ?, ?, ?, 0, ?) RETURNING id`,
    [projekt, parent, name, `pruef/${name}`]);

  const finanzen = await ordner('Finanzen');
  const unter = await ordner('Abschluesse', finanzen);
  const tief = await datei('JA2025.pdf', unter);
  const a = await datei('A.pdf');
  const b = await datei('B.pdf');
  const c = await datei('C.pdf');
  const fremdeDatei = await datei('Fremd.pdf', null, fremd);

  const stapel = (koerper) => ruf(`/api/safe/${pid}/stapel`, { token: tAdmin, methode: 'POST', koerper });

  console.log('\n══ Vertraulich und wieder zurueck, in einem Zug ══');
  {
    const r = await stapel({ handlung: 'vertraulich', ids: [a, b, c] });
    ok('die Sammelhandlung laeuft', r.status === 200, `${r.status} ${(r.text || '').slice(0, 140)}`);
    ok('drei erledigt', r.daten.erledigt === 3, JSON.stringify(r.daten));
    const n = await db.get('SELECT count(*)::int AS n FROM safe_items WHERE id IN (?, ?, ?) AND confidential = 1', [a, b, c]);
    ok('alle drei stehen auf vertraulich', Number(n.n) === 3, String(n.n));

    await stapel({ handlung: 'oeffentlich', ids: [a, b, c] });
    const m = await db.get('SELECT count(*)::int AS n FROM safe_items WHERE id IN (?, ?, ?) AND confidential = 1', [a, b, c]);
    ok('und wieder zurueck', Number(m.n) === 0, String(m.n));
  }

  console.log('\n══ Verschieben trifft alle und meldet, was nicht ging ══');
  {
    const r = await stapel({ handlung: 'verschieben', ids: [a, b], parent_id: finanzen });
    ok('zwei verschoben', r.daten.erledigt === 2, JSON.stringify(r.daten));
    ok('mit dem Zielnamen in der Antwort', r.daten.ziel === 'Finanzen', String(r.daten.ziel));
    const n = await db.get('SELECT count(*)::int AS n FROM safe_items WHERE id IN (?, ?) AND parent_id = ?', [a, b, finanzen]);
    ok('und sie liegen dort', Number(n.n) === 2, String(n.n));

    // Der gefaehrliche Fall: ein Ordner in seinen eigenen Unterbaum.
    const schief = await stapel({ handlung: 'verschieben', ids: [finanzen, c], parent_id: unter });
    ok('der uebrige Fall wird trotzdem erledigt', schief.daten.erledigt === 1, JSON.stringify(schief.daten));
    ok('der unmoegliche wird gemeldet', (schief.daten.fehlschlaege || []).length === 1, JSON.stringify(schief.daten.fehlschlaege));
    ok('mit einer Begruendung, die man versteht', /eigenen Unterordner/.test(((schief.daten.fehlschlaege || [])[0] || {}).grund || ''),
      JSON.stringify(schief.daten.fehlschlaege));
    const fin = await db.get('SELECT parent_id FROM safe_items WHERE id = ?', [finanzen]);
    ok('und der Ordner steht unveraendert da', fin.parent_id === null, String(fin.parent_id));
  }

  console.log('\n══ Loeschen geht in den Papierkorb, mit allem darin ══');
  {
    const r = await stapel({ handlung: 'loeschen', ids: [finanzen] });
    ok('eine Auswahl erledigt', r.daten.erledigt === 1, JSON.stringify(r.daten));
    ok('und der ganze Teilbaum wandert mit', r.daten.objekte >= 4, JSON.stringify(r.daten));
    const weg = await db.get('SELECT deleted_at FROM safe_items WHERE id = ?', [tief]);
    ok('auch die tief liegende Datei', !!weg.deleted_at, String(weg.deleted_at));

    const papier = await ruf(`/api/safe/${pid}/trash`, { token: tAdmin });
    ok('im Papierkorb ist es zu sehen', (papier.daten || []).length > 0 || (papier.daten.items || []).length > 0,
      JSON.stringify(papier.daten).slice(0, 120));
    const zurueck = await ruf(`/api/safe/${pid}/item/${finanzen}/restore`, { token: tAdmin, methode: 'POST', koerper: {} });
    ok('und laesst sich zurueckholen', zurueck.status === 200, String(zurueck.status));
  }

  console.log('\n══ Was nicht vorgesehen ist, geht nicht ══');
  {
    const h = await stapel({ handlung: 'umbenennen', ids: [a] });
    ok('eine fremde Handlung wird abgewiesen', h.status === 400, String(h.status));
    const leer = await stapel({ handlung: 'vertraulich', ids: [] });
    ok('ohne Auswahl passiert nichts', leer.status === 400, String(leer.status));
    const viel = await stapel({ handlung: 'vertraulich', ids: Array.from({ length: 501 }, (_, i) => i + 1) });
    ok('ueber 500 auf einmal wird abgewiesen', viel.status === 400, String(viel.status));

    // Die wichtigste Grenze: keine Wirkung auf ein anderes Mandat.
    const quer = await stapel({ handlung: 'vertraulich', ids: [fremdeDatei] });
    ok('eine fremde Kennung wird gemeldet', (quer.daten.fehlschlaege || []).length === 1, JSON.stringify(quer.daten));
    ok('und nichts erledigt', quer.daten.erledigt === 0, JSON.stringify(quer.daten));
    const f = await db.get('SELECT confidential FROM safe_items WHERE id = ?', [fremdeDatei]);
    ok('die Datei im anderen Mandat bleibt unberuehrt', !f.confidential, String(f.confidential));
  }

  console.log('\n══ Ein Interessent kommt nicht heran ══');
  {
    const mia = await kaeufer('pruef.stapel.fremd@pruefstand.invalid', { vorname: 'Mia', nachname: 'Fremd' });
    const r = await ruf(`/api/safe/${pid}/stapel`,
      { token: alsNutzer(mia), methode: 'POST', koerper: { handlung: 'loeschen', ids: [a] } });
    ok('die Sammelhandlung ist gesperrt', r.status === 403, String(r.status));
  }

  console.log('\n══ Die Oberflaeche bietet es an ══');
  {
    const quelle = require('fs').readFileSync(`${__dirname}/../../../client/src/pages/ProjectSafe.jsx`, 'utf8');
    ok('je Zeile ein Kaestchen', /checked=\{gewaehlt\.includes\(it\.id\)\}/.test(quelle));
    ok('und eines fuer alle', /gewaehlt\.length === listItems\.length/.test(quelle));
    ok('die vier Handlungen stehen da', /Vertraulich</.test(quelle) && /Verschieben</.test(quelle) && /In den Papierkorb</.test(quelle));
    ok('das Loeschen fragt nach', /in den Papierkorb legen\?/.test(quelle));
    ok('die Auswahl endet beim Ordnerwechsel', /setGewaehlt\(\[\]\);/.test(quelle));
  }

  schluss();
})().catch((e) => { console.error('ABBRUCH:', e.message, '\n', (e.stack || '').split('\n').slice(0, 5).join('\n')); process.exit(1); });
