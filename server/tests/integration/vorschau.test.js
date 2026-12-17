// ─────────────────────────────────────────────────────────────────────────────
// Die Vorschau im Datenraum (v0.550)
//
// Gemeldet von einem Interessenten, woertlich: „wie besprochen funktioniert
// mein Zugang zum Datenraum leider nicht", dazu ein Bild mit
// {"success":false,"error":"Nicht authentifiziert"}.
//
// Nachgestellt: Der Knopf „Ansehen" oeffnete die Adresse der Vorschau in einem
// neuen Fenster. Der Browser laedt sie dann selbst und schickt dabei keine
// Authorization-Kopfzeile mit. Das Sitzungstoken liegt aber genau dort. Die
// Vorschau konnte also niemandem funktionieren, und es lag nie an einem Konto.
//
// Der Ausweg ist ein kurzer Schluessel, und bei einem zweiten Weg hinein ist
// die wichtigste Frage nicht, ob er funktioniert, sondern was er alles NICHT
// oeffnet. Genau daran haengen die meisten Pruefungen hier.
// ─────────────────────────────────────────────────────────────────────────────

const { hochfahren, zaehler } = require('./lauf');

const PORT = 5629;

(async () => {
  const { db, ruf, alsNutzer, mandat } = await hochfahren({ port: PORT });
  const { ok, schluss } = zaehler();

  const admin = await db.get("SELECT * FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1");
  const tAdmin = alsNutzer(admin);
  const pid = await mandat('PRUEF_VORSCHAU');
  const pidFremd = await mandat('PRUEF_VORSCHAU_FREMD');

  const datei = async (projekt, name) => db.insert(
    `INSERT INTO safe_items (tenant_id, project_id, parent_id, name, is_folder, position, storage_key,
                             size, mime, version, uploaded_by, content_text)
     VALUES (1, ?, NULL, ?, 0, 1, ?, 10, 'text/plain', 1, ?, 'Pruefstand') RETURNING id`,
    [projekt, name, `pruef/vorschau-${name}-${Date.now()}`, admin.id]);

  const eins = await datei(pid, 'Blatt.txt');
  const zwei = await datei(pid, 'Zweites.txt');
  const fremd = await datei(pidFremd, 'Fremd.txt');

  const schluesselFuer = async (projekt, item, token = tAdmin) => {
    const r = await ruf(`/api/safe/${projekt}/item/${item}/vorschau-schluessel`, { token, methode: 'POST' });
    return { status: r.status, wert: r.daten && r.daten.schluessel };
  };

  console.log('\n══ Der gemeldete Fehler ══');
  {
    const r = await ruf(`/api/safe/${pid}/item/${eins}/preview`, { token: null });
    ok('ohne alles bleibt es bei „Nicht authentifiziert"',
      r.status === 401 && /authentifiziert/.test(r.text || ''), `${r.status} ${(r.text || '').slice(0, 60)}`);
  }

  console.log('\n══ Mit dem kurzen Schluessel geht es ══');
  let s1;
  {
    const s = await schluesselFuer(pid, eins);
    ok('der Schluessel wird ausgestellt', s.status === 200 && !!s.wert, JSON.stringify(s).slice(0, 120));
    s1 = s.wert;

    // Die Pruefdatei hat keinen Inhalt im Speicher, deshalb endet der Abruf
    // dahinter. Geprueft wird hier die Tuer, nicht die Datei: Alles ausser 401
    // heisst, der Schluessel wurde angenommen.
    const r = await ruf(`/api/safe/${pid}/item/${eins}/preview?s=${encodeURIComponent(s1)}`, { token: null });
    ok('und der Schluessel wird angenommen', r.status !== 401, `${r.status} ${(r.text || '').slice(0, 60)}`);
  }

  console.log('\n══ Was er nicht oeffnet ══');
  {
    let r = await ruf(`/api/safe/${pid}/item/${zwei}/preview?s=${encodeURIComponent(s1)}`, { token: null });
    ok('nicht die Nachbardatei', r.status === 401, String(r.status));

    r = await ruf(`/api/safe/${pidFremd}/item/${fremd}/preview?s=${encodeURIComponent(s1)}`, { token: null });
    ok('nicht ein anderes Mandat', r.status === 401, String(r.status));

    r = await ruf(`/api/safe/${pid}/item/${eins}/download?s=${encodeURIComponent(s1)}`, { token: null });
    ok('nicht den Download', r.status === 401, String(r.status));

    r = await ruf(`/api/safe/${pid}?s=${encodeURIComponent(s1)}`, { token: null });
    ok('nicht den Ordnerbaum', r.status === 401, String(r.status));

    r = await ruf(`/api/safe/${pid}/item/${eins}`, { token: null, methode: 'DELETE' });
    ok('und schon gar nichts Schreibendes', r.status === 401 || r.status === 403, String(r.status));

    r = await ruf(`/api/safe/${pid}/item/${eins}/preview?s=${encodeURIComponent(s1)}x`, { token: null });
    ok('ein veraenderter Schluessel taugt nicht', r.status === 401, String(r.status));

    r = await ruf(`/api/safe/${pid}/item/${eins}/preview?s=${encodeURIComponent(tAdmin)}`, { token: null });
    ok('und das Sitzungstoken ist kein Vorschauschluessel', r.status === 401, String(r.status));
  }

  console.log('\n══ Ausgestellt wird nur nach Pruefung ══');
  {
    const r = await ruf(`/api/safe/${pid}/item/${eins}/vorschau-schluessel`, { token: null, methode: 'POST' });
    ok('ohne Anmeldung gibt es keinen Schluessel', r.status === 401, String(r.status));

    const kaeuferKonto = await db.get(
      "SELECT * FROM users WHERE role = 'buyer' AND status = 'active' ORDER BY id LIMIT 1").catch(() => null);
    if (kaeuferKonto) {
      const s = await schluesselFuer(pid, eins, alsNutzer(kaeuferKonto));
      ok('ein Kaeufer ohne Freigabe bekommt keinen', s.status === 401 || s.status === 403, String(s.status));
    } else {
      ok('kein Kaeuferkonto im Pruefstand, Pruefung entfaellt', true, '');
    }
  }

  console.log('\n══ Der gewoehnliche Weg bleibt wie er war ══');
  {
    const r = await ruf(`/api/safe/${pid}/item/${eins}/preview`, { token: tAdmin });
    ok('mit Kopfzeile geht es weiterhin ohne Schluessel', r.status !== 401, String(r.status));
  }

  await schluss();
})().catch((e) => { console.error(e); process.exit(1); });
