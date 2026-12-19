// ─────────────────────────────────────────────────────────────────────────────
// Der besondere Schutz des Clean Teams (v0.562)
//
// Gewuenscht, woertlich: „Cleanteam moechte ich gesondert freigeben und auf
// keinen Fall herunterladbar machen."
//
// Daraus wird eine Zusage an den Verkaeufer: Gehaltslisten, Kundenkonditionen
// und Personalunterlagen werden angesehen, nicht mitgenommen. Aus dem
// Datenraum fuehren vier Ausgaenge heraus, und an jedem muss dieselbe Regel
// stehen: Download, Vorschau, Archiv, Freigabe. Ein Schutz, der nur im
// Freigabefenster sitzt, haengt daran, dass niemand das falsche von zwei
// Wahlfeldern anklickt.
// ─────────────────────────────────────────────────────────────────────────────

const { hochfahren, zaehler } = require('./lauf');

const PORT = 5631;

(async () => {
  const { db, ruf, alsNutzer, mandat, kaeufer, datei: ablegen } = await hochfahren({ port: PORT });
  const { ok, schluss } = zaehler();

  const admin = await db.get("SELECT * FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1");
  const tAdmin = alsNutzer(admin);
  const pid = await mandat('PRUEF_CLEANTEAM');

  const kunde = await kaeufer('cleanteam@pruefstand.invalid');
  const tKunde = alsNutzer(kunde);
  await db.run('DELETE FROM interests WHERE project_id = ? AND buyer_id = ?', [pid, kunde.id]).catch(() => {});
  await db.run("INSERT INTO interests (tenant_id, project_id, buyer_id, stage) VALUES (1, ?, ?, 'dataroom_granted')",
    [pid, kunde.id]);

  const marke = Date.now();
  // sichtbar_ab und stand gehoeren dazu: Ohne sie faellt das Objekt schon vor
  // der Bewertung aus der Sicht des Kaeufers, und die Pruefung waere gruen,
  // ohne die Regel beruehrt zu haben.
  const ordner = async (name, parent = null, vertraulich = false) => db.insert(
    `INSERT INTO safe_items (tenant_id, project_id, parent_id, name, is_folder, position, confidential,
                             uploaded_by, sichtbar_ab, stand)
     VALUES (1, ?, ?, ?, 1, 1, ?, ?, 'dataroom', 'freigegeben') RETURNING id`,
    [pid, parent, name, vertraulich ? 1 : 0, admin.id]);
  // Ein echtes PDF, kein Textschnipsel mit PDF-Kopf: Die Vorschau stempelt
  // den Betrachter ins Papier, und das geht nur in einer Datei, die sich
  // wirklich oeffnen laesst.
  const pdfInhalt = () => {
    const PDFDocument = require(require('path').join(__dirname, '..', '..', 'node_modules', 'pdfkit'));
    return new Promise((fertig) => {
      const doc = new PDFDocument({ size: 'A4' });
      const teile = [];
      doc.on('data', (t) => teile.push(t));
      doc.on('end', () => fertig(Buffer.concat(teile)));
      doc.fontSize(12).text('Pruefstand Clean Team');
      doc.end();
    });
  };
  const datei = async (name, parent, mime = 'application/pdf') => {
    const schluessel = `cleanteam/${pid}/${marke}-${name}`;
    const groesse = await ablegen(schluessel, await pdfInhalt());
    return db.insert(
      `INSERT INTO safe_items (tenant_id, project_id, parent_id, name, is_folder, position, storage_key,
                               size, mime, version, uploaded_by, sichtbar_ab, stand)
       VALUES (1, ?, ?, ?, 0, 1, ?, ?, ?, 1, ?, 'dataroom', 'freigegeben') RETURNING id`,
      [pid, parent, name, schluessel, groesse, mime, admin.id]);
  };

  const offen = await ordner('3 Finanzen');
  const frei = await datei('BWA.pdf', offen);
  const clean = await ordner('7 Clean Team', null, true);
  const unterordner = await ordner('7.3 Verguetung', clean);
  const geheim = await datei('Gehaltsliste.pdf', unterordner);
  const tabelle = await datei('Gehaltsliste.xlsx', unterordner,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');

  console.log('\n══ Ohne Freigabe bleibt das Clean Team zu ══');
  {
    const d = await ruf(`/api/safe/${pid}/item/${geheim}/download`, { token: tKunde });
    ok('kein Download', d.status === 403, String(d.status));
    const v = await ruf(`/api/safe/${pid}/item/${geheim}/preview`, { token: tKunde });
    ok('keine Vorschau', v.status === 403, String(v.status));
    const o = await ruf(`/api/safe/${pid}/item/${frei}/download`, { token: tKunde });
    ok('der offene Bereich bleibt erreichbar', o.status === 200, String(o.status));
  }

  console.log('\n══ Ein gesperrter Ordner antwortet nicht, auch nicht mit Brotkrumen ══');
  {
    const r = await ruf(`/api/safe/${pid}?parent_id=${clean}`, { token: tKunde });
    ok('der Aufruf des vertraulichen Ordners wird abgewiesen', r.status === 403, String(r.status));
    ok('und nennt dabei keinen Ordnernamen',
      !/Clean Team/.test(r.text || ''), (r.text || '').slice(0, 90));
    const unter = await ruf(`/api/safe/${pid}?parent_id=${unterordner}`, { token: tKunde });
    ok('auch der Unterordner, dessen Kennung man durchprobieren kann', unter.status === 403, String(unter.status));
    ok('und auch er verraet seinen Namen nicht',
      !/Verguetung/.test(unter.text || ''), (unter.text || '').slice(0, 90));
    const suche = await ruf(`/api/safe/${pid}/search?q=Gehaltsliste`, { token: tKunde });
    ok('die Volltextsuche findet nichts aus dem Clean Team',
      !/Gehaltsliste/.test(suche.text || ''), (suche.text || '').slice(0, 90));
  }

  console.log('\n══ Eine Freigabe zum Laden wird auf Ansicht zurueckgesetzt ══');
  {
    const r = await ruf(`/api/safe/${pid}/item/${clean}/grants`, {
      token: tAdmin, methode: 'POST',
      koerper: { subject_type: 'user', subject_ref: String(kunde.id), level: 'download' },
    });
    ok('die Freigabe wird angenommen', r.status === 201, String(r.status));
    ok('aber als Ansicht gesetzt', r.daten && r.daten.level === 'read', JSON.stringify(r.daten));
    ok('und das wird auch gesagt', !!(r.daten && r.daten.herabgestuft));
    const gespeichert = await db.get(
      "SELECT level FROM safe_grants WHERE item_id = ? AND subject_type = 'user' AND subject_ref = ?",
      [clean, String(kunde.id)]);
    ok('in der Datenbank steht read', gespeichert && gespeichert.level === 'read',
      gespeichert ? gespeichert.level : 'keine Zeile');
  }

  console.log('\n══ Mit Freigabe: ansehen ja, laden nein ══');
  {
    const v = await ruf(`/api/safe/${pid}/item/${geheim}/preview`, { token: tKunde });
    ok('die Vorschau geht auf', v.status === 200, String(v.status));
    const d = await ruf(`/api/safe/${pid}/item/${geheim}/download`, { token: tKunde });
    ok('der Download bleibt zu', d.status === 403, String(d.status));
    ok('mit einer Begruendung, die man verstehen kann',
      /Clean Team/.test(d.text || ''), (d.text || '').slice(0, 80));
    const i = await ruf(`/api/safe/${pid}/item/${geheim}/download?inline=1`, { token: tKunde });
    ok('auch der Weg ueber inline bleibt zu', i.status === 403, String(i.status));
  }

  console.log('\n══ Was sich nicht stempeln laesst, gibt es nicht zu sehen ══');
  {
    const v = await ruf(`/api/safe/${pid}/item/${tabelle}/preview`, { token: tKunde });
    ok('die Vorschau einer vertraulichen Tabelle wird abgelehnt', v.status === 403, String(v.status));
  }

  console.log('\n══ Im Archiv des Kaeufers taucht nichts Vertrauliches auf ══');
  {
    const r = await ruf(`/api/safe/${pid}/zip`, { token: tKunde, methode: 'POST', koerper: {} });
    ok('das Archiv entsteht', r.status === 200, String(r.status));
    ok('die BWA liegt darin', /BWA/.test(r.text || ''));
    ok('die Gehaltsliste nicht', !/Gehaltsliste/.test(r.text || ''));
    const alles = await ruf(`/api/safe/${pid}/zip`, {
      token: tKunde, methode: 'POST', koerper: { vertraulich: 'alles' },
    });
    ok('auch „alles" aendert daran nichts', alles.status === 200 && !/Gehaltsliste/.test(alles.text || ''),
      String(alles.status));
    // „nur Vertrauliches" ist für den Käufer keine Wahl: Er bekommt dasselbe
    // Archiv wie sonst, und darin steht nichts aus dem Clean Team.
    const nur = await ruf(`/api/safe/${pid}/zip`, {
      token: tKunde, methode: 'POST', koerper: { vertraulich: 'nur' },
    });
    ok('und „nur Vertrauliches" bringt ihm nichts Vertrauliches',
      nur.status === 200 && !/Gehaltsliste/.test(nur.text || ''), String(nur.status));
    const ordnerZip = await ruf(`/api/safe/${pid}/folder/${clean}/zip`, { token: tKunde });
    ok('der vertrauliche Ordner selbst gibt kein Archiv her', ordnerZip.status === 404, String(ordnerZip.status));
  }

  console.log('\n══ Jede Freigabe steht in einer Liste und laesst sich entziehen ══');
  {
    const l = await ruf(`/api/safe/${pid}/freigaben`, { token: tAdmin });
    ok('die Liste antwortet', l.status === 200, String(l.status));
    const zeile = (l.daten || []).find((z) => Number(z.item_id) === Number(clean));
    ok('die Freigabe auf das Clean Team steht darin', !!zeile);
    ok('mit Empfaenger', !!(zeile && /Kaeufer|cleanteam@/.test(zeile.empfaenger || '')), zeile && zeile.empfaenger);
    ok('mit Pfad des Objekts', !!(zeile && /Clean Team/.test(zeile.pfad || '')), zeile && zeile.pfad);
    ok('mit dem Umfang ansehen', zeile && zeile.level === 'read');
    ok('mit dem Vermerk vertraulich', !!(zeile && zeile.confidential));
    ok('und mit der Zahl der Ansichten', zeile && typeof zeile.gesehen === 'number', String(zeile && zeile.gesehen));

    const kein = await ruf(`/api/safe/${pid}/freigaben`, { token: tKunde });
    ok('ein Kaeufer sieht die Liste nicht', kein.status === 403, String(kein.status));

    const weg = await ruf(`/api/safe/${pid}/freigaben/${zeile.id}`, { token: tAdmin, methode: 'DELETE' });
    ok('die Freigabe laesst sich entziehen', weg.status === 200, String(weg.status));
    const danach = await ruf(`/api/safe/${pid}/item/${geheim}/preview`, { token: tKunde });
    ok('danach ist die Ansicht sofort zu', danach.status === 403, String(danach.status));
  }

  console.log('\n══ Das Haus kommt weiterhin heran, protokolliert ══');
  {
    const d = await ruf(`/api/safe/${pid}/item/${geheim}/download`, { token: tAdmin });
    ok('die Beratung darf laden', d.status === 200, String(d.status));
  }

  await schluss();
})().catch((e) => { console.error(e); process.exit(1); });
