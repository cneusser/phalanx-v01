// ─────────────────────────────────────────────────────────────────────────────
// Vertrauliches ist auch im eigenen Haus nicht der Standard (v0.552)
//
// Gemeldet, sinngemaess: „wenn ich alle Dokumente runterlade, kann das
// Clean-Team-Verzeichnis ungesichert heruntergeladen werden."
//
// Nach aussen war die Grenze dicht; das Drehbuch misst es in drei Wegen. Nach
// innen nicht: Wer zum Team gehoert, zog mit einem Klick alles auf seinen
// Rechner, Gehaltslisten eingeschlossen. Ab diesem Moment weiss die Plattform
// nichts mehr davon, und ein Download-Ordner ist kein Datenraum.
//
// Seit v0.552 gibt es drei Zustaende: ohne (Standard), nur, alles. Geprueft
// wird vor allem der Standard, denn der entscheidet, was beim unbedachten
// Klick geschieht, und der unbedachte Klick ist der Normalfall.
// ─────────────────────────────────────────────────────────────────────────────

const { hochfahren, zaehler } = require('./lauf');

const PORT = 5630;

(async () => {
  const { db, ruf, alsNutzer, mandat, datei: ablegen } = await hochfahren({ port: PORT });
  const { ok, schluss } = zaehler();

  const admin = await db.get("SELECT * FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1");
  const tAdmin = alsNutzer(admin);
  const pid = await mandat('PRUEF_TRENNUNG');

  const ordner = async (name, parent = null, vertraulich = false) => {
    const id = await db.insert(
      `INSERT INTO safe_items (tenant_id, project_id, parent_id, name, is_folder, position, confidential, uploaded_by)
       VALUES (1, ?, ?, ?, 1, 1, ?, ?) RETURNING id`,
      [pid, parent, name, vertraulich ? 1 : 0, admin.id]);
    return id;
  };
  // Die Datei muss wirklich im Speicher liegen, sonst packt das Archiv sie
  // nicht ein und jede Pruefung auf „liegt darin" waere wertlos.
  const marke = Date.now();
  const datei = async (name, parent) => {
    const schluessel = `trennung/${pid}/${marke}-${name}`;
    const groesse = await ablegen(schluessel, `%PDF-1.4 ${name}`);
    return db.insert(
      `INSERT INTO safe_items (tenant_id, project_id, parent_id, name, is_folder, position, storage_key,
                               size, mime, version, uploaded_by)
       VALUES (1, ?, ?, ?, 0, 1, ?, ?, 'application/pdf', 1, ?) RETURNING id`,
      [pid, parent, name, schluessel, groesse, admin.id]);
  };

  const finanzen = await ordner('3 Finanzen');
  await datei('BWA.pdf', finanzen);
  const clean = await ordner('7 Clean Team', null, true);
  await datei('Gehaltsliste.xlsx', clean);
  const tief = await ordner('7.1 Vertraege', clean);
  await datei('Vorstandsvertrag.pdf', tief);

  const zip = (koerper) => ruf(`/api/safe/${pid}/zip`, { token: tAdmin, methode: 'POST', koerper });

  console.log('\n══ Der Standard laesst Vertrauliches draussen ══');
  {
    const r = await zip({});
    ok('das Archiv entsteht', r.status === 200, `${r.status} ${(r.text || '').slice(0, 80)}`);
    ok('die BWA liegt darin', /BWA/.test(r.text || ''), '');
    ok('die Gehaltsliste nicht', !/Gehaltsliste/.test(r.text || ''), 'Dateiname im Archiv gefunden');
    ok('und auch nichts aus dem Zweig darunter',
      !/Vorstandsvertrag/.test(r.text || ''), 'Dateiname im Archiv gefunden');
  }

  console.log('\n══ Auch eine Auswahl holt es nicht herein ══');
  {
    const r = await zip({ ids: [clean] });
    ok('ein ausgewaehlter vertraulicher Ordner liefert nichts',
      r.status === 404, `${r.status} ${(r.text || '').slice(0, 80)}`);
  }

  console.log('\n══ Auf ausdrueckliche Wahl schon, und dann allein ══');
  {
    const r = await zip({ vertraulich: 'nur' });
    ok('das vertrauliche Archiv entsteht', r.status === 200, String(r.status));
    ok('die Gehaltsliste liegt darin', /Gehaltsliste/.test(r.text || ''), '');
    ok('der Vertrag aus dem Unterordner auch', /Vorstandsvertrag/.test(r.text || ''), '');
    ok('die BWA nicht, die gehoert in das andere Paket',
      !/BWA/.test(r.text || ''), 'offene Datei im vertraulichen Archiv');

    // Die Protokolle laufen nebenher, deshalb kurz warten.
    await new Promise((r) => setTimeout(r, 400));
    const spur = await db.get(
      `SELECT action FROM activity_log WHERE actor_id = ? AND action = 'SAFE_DOWNLOAD_ZIP'
         ORDER BY id DESC LIMIT 1`, [admin.id]).catch((e) => ({ fehler: e.message }));
    ok('der Vorgang steht im Protokoll', !!spur && !spur.fehler, JSON.stringify(spur));
    const pruef = await db.get(
      `SELECT action, details FROM audit_logs WHERE action = 'SAFE_DOWNLOAD_ZIP_VERTRAULICH'
         ORDER BY id DESC LIMIT 1`).catch((e) => ({ fehler: e.message }));
    ok('und zwar unter eigenem Namen, nicht als gewoehnlicher Download',
      !!pruef && !pruef.fehler && /nur/.test(pruef.details || ''), JSON.stringify(pruef));
  }

  console.log('\n══ Ein unbekannter Wunsch ist der strengste ══');
  {
    const r = await zip({ vertraulich: 'bitte-alles' });
    ok('ein unbekannter Wert faellt auf „ohne" zurueck',
      r.status === 200 && !/Gehaltsliste/.test(r.text || ''), String(r.status));
  }

  console.log('\n══ Der vertrauliche Ordner selbst bleibt zugaenglich ══');
  {
    const r = await ruf(`/api/safe/${pid}/folder/${clean}/zip`, { token: tAdmin });
    ok('wer den Ordner selbst waehlt, meint ihn auch',
      r.status === 200 && /Gehaltsliste/.test(r.text || ''), String(r.status));

    const offen = await ruf(`/api/safe/${pid}/folder/${finanzen}/zip`, { token: tAdmin });
    ok('ein offener Ordner bleibt frei von Vertraulichem',
      offen.status === 200 && !/Gehaltsliste/.test(offen.text || ''), String(offen.status));
  }

  await schluss();
})().catch((e) => { console.error(e); process.exit(1); });
