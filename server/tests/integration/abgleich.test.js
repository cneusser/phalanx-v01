// ─────────────────────────────────────────────────────────────────────────────
// Erst der Plan, dann das Schreiben (v0.519)
//
// Anlass war der 3. Dezember: Per Drag-and-drop landeten die Unterlagen von
// Cavendish im Datenraum von BEACON. 33 fremde Einträge, bemerkt erst danach.
// Gesehen hat sie niemand, aber das war Glück und kein Verdienst der Plattform.
//
// Geprüft wird hier die Umkehrung: Der Upload sagt vorher, was er tun würde.
//
//   · Was es noch nicht gibt, ist neu.
//   · Was byteweise dasteht, ist unverändert und wird nicht noch einmal abgelegt.
//   · Was sich geändert hat, entscheidet ein Mensch.
//   · Passt nichts zum Bestand, kommt der Hinweis, der an diesem Tag gefehlt hat.
//
// Und der Fehler, der die flachen Dubletten erzeugt hat: zwei Quellen für
// dieselbe Ordnerwahrheit. Ab jetzt zählt die Ordnerliste nur für Ordner, unter
// denen keine Datei liegt.
// ─────────────────────────────────────────────────────────────────────────────

const { hochfahren, zaehler } = require('./lauf');
const crypto = require('crypto');

const PORT = 5616;

(async () => {
  const { db, ruf, alsNutzer, mandat, kaeufer } = await hochfahren({ port: PORT });
  const { ok, schluss } = zaehler();

  const admin = await db.get("SELECT * FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1");
  const tAdmin = alsNutzer(admin);
  const pid = await mandat('PRUEF_ABGLEICH');
  const basis = `http://127.0.0.1:${PORT}`;

  const inhalt = (p) => `%PDF-1.4 ${p}`;
  const summe = (p) => crypto.createHash('sha256').update(Buffer.from(inhalt(p))).digest('hex');

  async function hochladen({ pfade = [], ordner = [], entscheidungen = null }) {
    const fd = new FormData();
    for (const p of pfade) {
      fd.append('files', new Blob([inhalt(p)], { type: 'application/pdf' }), p.split('/').pop());
    }
    fd.append('paths', JSON.stringify(pfade));
    if (ordner.length) fd.append('folder_paths', JSON.stringify(ordner));
    if (entscheidungen) fd.append('entscheidungen', JSON.stringify(entscheidungen));
    const r = await fetch(`${basis}/api/safe/${pid}/upload`, {
      method: 'POST', headers: { Authorization: `Bearer ${tAdmin}` }, body: fd,
    });
    const text = await r.text();
    let json = null; try { json = JSON.parse(text); } catch { /* keine JSON-Antwort */ }
    return { status: r.status, daten: json && json.data, text };
  }

  const planFuer = (manifest, ordner = []) => ruf(`/api/safe/${pid}/upload/plan`,
    { token: tAdmin, methode: 'POST', koerper: { manifest, ordner } });

  console.log('\n══ Im leeren Datenraum ist alles neu ══');
  {
    const m = [{ pfad: '2 Recht/Vertrag.pdf', groesse: 20, pruefsumme: summe('2 Recht/Vertrag.pdf') }];
    const r = await planFuer(m);
    ok('der Plan kommt', r.status === 200, `${r.status} ${(r.text || '').slice(0, 140)}`);
    ok('eine Datei, und die ist neu', r.daten.zahlen.neu === 1, JSON.stringify(r.daten.zahlen));
    ok('mit einem neuen Ordner', r.daten.neue_ordner.includes('2 Recht'), JSON.stringify(r.daten.neue_ordner));
    ok('und ohne Hinweis auf ein fremdes Mandat', r.daten.fremd === null, String(r.daten.fremd));
  }

  console.log('\n══ Unveraendert heisst: es passiert nichts ══');
  {
    await hochladen({ pfade: ['2 Recht/Vertrag.pdf'] });
    const m = [{ pfad: '2 Recht/Vertrag.pdf', groesse: 20, pruefsumme: summe('2 Recht/Vertrag.pdf') }];
    const r = await planFuer(m);
    ok('der Plan nennt es unveraendert', r.daten.zahlen.unveraendert === 1, JSON.stringify(r.daten.zahlen));
    ok('und keinen neuen Ordner mehr', r.daten.zahlen.neue_ordner === 0, JSON.stringify(r.daten.neue_ordner));

    const zwei = await hochladen({ pfade: ['2 Recht/Vertrag.pdf'] });
    ok('ein zweiter Upload legt nichts an', (zwei.daten.created || []).length === 0, JSON.stringify(zwei.daten));
    ok('und meldet es als uebersprungen', (zwei.daten.uebersprungen || []).length === 1, JSON.stringify(zwei.daten.uebersprungen));
    const n = await db.get(
      "SELECT count(*)::int AS n FROM safe_items WHERE project_id = ? AND name = 'Vertrag.pdf' AND deleted_at IS NULL", [pid]);
    ok('die Datei steht weiterhin genau einmal da', Number(n.n) === 1, String(n.n));
  }

  console.log('\n══ Geaendert laesst die Wahl ══');
  {
    const neuerInhalt = '%PDF-1.4 geaendert';
    const neueSumme = crypto.createHash('sha256').update(Buffer.from(neuerInhalt)).digest('hex');
    const r = await planFuer([{ pfad: '2 Recht/Vertrag.pdf', groesse: 30, pruefsumme: neueSumme }]);
    ok('der Plan nennt es geaendert', r.daten.zahlen.geaendert === 1, JSON.stringify(r.daten.zahlen));
    ok('und nennt die bestehende Fassung', r.daten.eintraege[0].vorhanden_fassung === 1, JSON.stringify(r.daten.eintraege[0]));

    // Belassen: Es darf nichts geschrieben werden.
    const fd = new FormData();
    fd.append('files', new Blob([neuerInhalt], { type: 'application/pdf' }), 'Vertrag.pdf');
    fd.append('paths', JSON.stringify(['2 Recht/Vertrag.pdf']));
    fd.append('entscheidungen', JSON.stringify({ '2 Recht/Vertrag.pdf': 'belassen' }));
    const b = await fetch(`${basis}/api/safe/${pid}/upload`,
      { method: 'POST', headers: { Authorization: `Bearer ${tAdmin}` }, body: fd });
    const bd = (await b.json()).data;
    ok('belassen legt nichts an', (bd.created || []).length === 0, JSON.stringify(bd));
    const n1 = await db.get(
      "SELECT count(*)::int AS n FROM safe_items WHERE project_id = ? AND name = 'Vertrag.pdf' AND deleted_at IS NULL", [pid]);
    ok('es bleibt bei einer Fassung', Number(n1.n) === 1, String(n1.n));

    // Uebernehmen: zweite Fassung.
    const fd2 = new FormData();
    fd2.append('files', new Blob([neuerInhalt], { type: 'application/pdf' }), 'Vertrag.pdf');
    fd2.append('paths', JSON.stringify(['2 Recht/Vertrag.pdf']));
    const u = await fetch(`${basis}/api/safe/${pid}/upload`,
      { method: 'POST', headers: { Authorization: `Bearer ${tAdmin}` }, body: fd2 });
    const ud = (await u.json()).data;
    ok('uebernehmen legt an', (ud.created || []).length === 1, JSON.stringify(ud));
    ok('und zwar als zweite Fassung', ud.created[0].version === 2, String(ud.created[0].version));
  }

  console.log('\n══ Der Hinweis auf ein fremdes Mandat ══');
  {
    const m = ['A Eins', 'B Zwei', 'C Drei'].map((o) => ({
      pfad: `${o}/x.pdf`, groesse: 10, pruefsumme: 'abc',
    }));
    const r = await planFuer(m);
    ok('bei lauter fremden Oberordnern kommt der Hinweis', !!r.daten.fremd, String(r.daten.fremd));
    ok('und er sagt, was zu pruefen ist', /zu diesem Mandat gehören/.test(r.daten.fremd || ''), String(r.daten.fremd));

    const passt = await planFuer([{ pfad: '2 Recht/Neu.pdf', groesse: 10, pruefsumme: 'abc' }]);
    ok('passt es zum Bestand, kommt kein Hinweis', passt.daten.fremd === null, String(passt.daten.fremd));
  }

  console.log('\n══ Eine Quelle fuer die Ordner ══');
  {
    // Genau der Fall vom 3. Dezember: voller Pfad und blosser Name zugleich.
    await hochladen({
      ordner: ['3 Finanzen', '3 Finanzen/3.1 Abschluesse', '3.1 Abschluesse'],
      pfade: ['3 Finanzen/3.1 Abschluesse/JA.pdf'],
    });
    const flach = await db.get(
      "SELECT count(*)::int AS n FROM safe_items WHERE project_id = ? AND name = '3.1 Abschluesse' AND parent_id IS NULL AND deleted_at IS NULL", [pid]);
    ok('der blosse Name erzeugt keinen Ordner mehr auf der Wurzel', Number(flach.n) === 0, String(flach.n));
    const richtig = await db.get(
      `SELECT count(*)::int AS n FROM safe_items k
         JOIN safe_items o ON o.id = k.parent_id
        WHERE k.project_id = ? AND k.name = '3.1 Abschluesse' AND o.name = '3 Finanzen' AND k.deleted_at IS NULL`, [pid]);
    ok('und der richtige haengt an seiner Stelle', Number(richtig.n) === 1, String(richtig.n));

    // Die Kehrseite derselben Annahme, damit sie nicht unbemerkt bleibt: Ein
    // leerer Ordner mit einem Namen, den es sonst nirgends gibt, kommt durch.
    await hochladen({ ordner: ['9 Leerer Ordner'], pfade: [] });
    const leer = await db.get(
      "SELECT count(*)::int AS n FROM safe_items WHERE project_id = ? AND name = '9 Leerer Ordner' AND deleted_at IS NULL", [pid]);
    ok('ein wirklich leerer Ordner wird weiterhin angelegt', Number(leer.n) === 1, String(leer.n));
  }

  console.log('\n══ Leere Ordner stehen im Plan ══');
  {
    // Das fehlte bis v0.521 und ist genau das, woran der Import vom 3.12.
    // vorbeigelaufen ist: Der Plan kannte nur die Dateipfade. Eine frische
    // Gliederung besteht fast nur aus leeren Ordnern, und die tauchten nicht
    // auf. Der Abgleich meldete „keine neuen Ordner", während zwanzig
    // entstanden.
    const r = await planFuer(
      [{ pfad: '8 Neu/8.1 Mit Datei/x.pdf', groesse: 10, pruefsumme: 'aa' }],
      ['8 Neu', '8 Neu/8.1 Mit Datei', '8 Neu/8.2 Ohne Datei']);
    ok('der leere Ordner steht im Plan', r.daten.neue_ordner.includes('8 Neu/8.2 Ohne Datei'),
      JSON.stringify(r.daten.neue_ordner));
    ok('mit seinem vollen Pfad, nicht als blosser Name',
      !r.daten.neue_ordner.includes('8.2 Ohne Datei'), JSON.stringify(r.daten.neue_ordner));
    ok('und die Zahl stimmt mit der Liste ueberein',
      r.daten.zahlen.neue_ordner === r.daten.neue_ordner.length, JSON.stringify(r.daten.zahlen));
  }

  console.log('\n══ Ein Ordnername je Ebene ══');
  {
    const a = await ruf(`/api/safe/${pid}/folder`, { token: tAdmin, methode: 'POST', koerper: { name: 'Steuern' } });
    ok('der erste Ordner geht durch', a.status === 200, String(a.status));
    const b = await ruf(`/api/safe/${pid}/folder`, { token: tAdmin, methode: 'POST', koerper: { name: 'steuern ' } });
    ok('der zweite mit gleichem Namen wird abgewiesen', b.status === 409, String(b.status));
    ok('mit eigenem Kennzeichen', b.json && b.json.code === 'ORDNER_GIBT_ES_SCHON', JSON.stringify(b.json && b.json.code));

    const c = await ruf(`/api/safe/${pid}/folder`, { token: tAdmin, methode: 'POST', koerper: { name: 'Steuern', parent_id: a.daten.id } });
    ok('derselbe Name eine Ebene tiefer geht', c.status === 200, String(c.status));

    const um = await ruf(`/api/safe/${pid}/item/${a.daten.id}`, { token: tAdmin, methode: 'PATCH', koerper: { name: '3 Finanzen' } });
    ok('auch das Umbenennen auf einen belegten Namen wird abgewiesen', um.status === 409, String(um.status));
  }

  console.log('\n══ Ein Interessent kommt an den Plan nicht heran ══');
  {
    const mia = await kaeufer('pruef.abgleich.fremd@pruefstand.invalid', { vorname: 'Mia', nachname: 'Fremd' });
    const r = await ruf(`/api/safe/${pid}/upload/plan`,
      { token: alsNutzer(mia), methode: 'POST', koerper: { manifest: [] } });
    ok('der Plan ist gesperrt', r.status === 403, String(r.status));
  }

  console.log('\n══ Die Oberflaeche fragt vorher ══');
  {
    const quelle = require('fs').readFileSync(`${__dirname}/../../../client/src/pages/ProjectSafe.jsx`, 'utf8');
    ok('der Plan wird geholt', /upload\/plan/.test(quelle) && /planHolen/.test(quelle));
    ok('die Pruefsumme entsteht im Browser', /crypto\.subtle\.digest/.test(quelle));
    ok('es gibt Abbrechen und Hochladen', /Abgebrochen, es wurde nichts hochgeladen/.test(quelle));
    ok('alle uebernehmen und alle belassen', /Alle übernehmen/.test(quelle) && /Alle belassen/.test(quelle));
    ok('die Ordnerliste geht in den Plan', /ordner: folderPaths/.test(quelle));
    ok('und die Ordner stehen im Fenster', /Diese Ordner entstehen/.test(quelle) && /auf der obersten Ebene/.test(quelle));
    ok('auch die Dateiauswahl geht durch den Abgleich', /return uploadCollected\(eintraege, \[\]\)/.test(quelle));
  }

  schluss();
})().catch((e) => { console.error('ABBRUCH:', e.message, '\n', (e.stack || '').split('\n').slice(0, 5).join('\n')); process.exit(1); });
