// ─────────────────────────────────────────────────────────────────────────────
// Die Beratung sieht nur ihre eigenen Mandate (v0.564)
//
// Befund der Sicherheitsdurchsicht vom 24.12.2026: Auf dem schreibenden Weg
// ist die Rolle „advisor" seit v0.495 an die Mandatszuordnung gebunden. Auf
// dem lesenden Weg war sie es nie. Drei Stellen liessen jeden Berater in
// jedes Mandat sehen:
//
//   middleware/gates.js      ADMIN_ROLES enthielt advisor, damit war jedes
//                            Gate offen
//   routes/documents.js      checkDownloadAccess gab bei advisor sofort frei
//   routes/ndas.js           ?user_id= holte fremde Vereinbarungen
//
// Solange eine einzige Person beraet, faellt das nicht auf. Beim zweiten
// Berater ist jede Vertraulichkeitszusage gegenueber einem Mandanten nur noch
// organisatorisch gedeckt. Diese Pruefung haelt die Bindung fest.
// ─────────────────────────────────────────────────────────────────────────────

const { hochfahren, zaehler } = require('./lauf');

const PORT = 5645;

(async () => {
  const { db, ruf, alsNutzer, mandat, datei: ablegen } = await hochfahren({ port: PORT });
  const { ok, schluss } = zaehler();

  const admin = await db.get("SELECT * FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1");
  const eigenes = await mandat('PRUEF_BERATER_EIGEN');
  const fremdes = await mandat('PRUEF_BERATER_FREMD');

  // Ein Berater, der nur dem einen Mandat zugeordnet ist.
  const bcrypt = require('bcryptjs');
  const hash = await bcrypt.hash('Pruefstand!2026', 10);
  await db.run(
    `INSERT INTO users (tenant_id, email, password_hash, first_name, last_name, role, is_active, is_approved, email_verified)
     VALUES (1, 'berater.bindung@pruefstand.invalid', ?, 'Bea', 'Berater', 'advisor', 1, 1, 1)
     ON CONFLICT (email) DO UPDATE SET role = 'advisor', is_active = 1, is_approved = 1`, [hash]);
  const berater = await db.get("SELECT * FROM users WHERE email = 'berater.bindung@pruefstand.invalid'");
  const tBerater = alsNutzer(berater);
  await db.run('DELETE FROM project_members WHERE user_id = ?', [berater.id]).catch(() => {});
  await db.run(
    `INSERT INTO project_members (tenant_id, project_id, user_id, member_role) VALUES (1, ?, ?, 'editor')
     ON CONFLICT DO NOTHING`, [eigenes, berater.id]).catch(() => {});

  // In beiden Mandaten je eine Datei im Datenraum.
  const marke = Date.now();
  const datei = async (pid, name) => {
    const schluessel = `bindung/${pid}/${marke}-${name}`;
    const groesse = await ablegen(schluessel, `%PDF-1.4 ${name}`);
    return db.insert(
      `INSERT INTO safe_items (tenant_id, project_id, name, is_folder, position, storage_key, size, mime,
                               version, uploaded_by, sichtbar_ab, stand)
       VALUES (1, ?, ?, 0, 1, ?, ?, 'application/pdf', 1, ?, 'dataroom', 'freigegeben') RETURNING id`,
      [pid, name, schluessel, groesse, admin.id]);
  };
  const eigeneDatei = await datei(eigenes, 'Eigenes Mandat.pdf');
  const fremdeDatei = await datei(fremdes, 'Fremdes Mandat.pdf');

  console.log('\n══ Das eigene Mandat bleibt offen ══');
  {
    const liste = await ruf(`/api/safe/${eigenes}`, { token: tBerater });
    ok('die Liste des eigenen Datenraums', liste.status === 200, String(liste.status));
    const d = await ruf(`/api/safe/${eigenes}/item/${eigeneDatei}/download`, { token: tBerater });
    ok('die eigene Datei laedt', d.status === 200, String(d.status));
  }

  console.log('\n══ Das fremde Mandat bleibt zu ══');
  {
    // Die Liste antwortet, aber auf der oeffentlichen Stufe: Ein Berater ohne
    // Zuordnung ist dort nicht mehr als jeder angemeldete Nutzer, und
    // Datenraumobjekte stehen auf der Stufe dataroom.
    const liste = await ruf(`/api/safe/${fremdes}`, { token: tBerater });
    const drin = ((liste.daten && liste.daten.items) || []).length;
    ok('im fremden Datenraum ist nichts zu sehen', drin === 0, `${liste.status} / ${drin} Objekte`);
    const d = await ruf(`/api/safe/${fremdes}/item/${fremdeDatei}/download`, { token: tBerater });
    ok('kein Download aus dem fremden Datenraum', d.status === 403, String(d.status));
    const bericht = await ruf(`/api/safe/${fremdes}/access-report`, { token: tBerater });
    ok('kein fremder Zugriffsbericht', bericht.status === 403, String(bericht.status));
    const freigaben = await ruf(`/api/safe/${fremdes}/freigaben`, { token: tBerater });
    ok('keine fremden Freigaben', freigaben.status === 403, String(freigaben.status));
  }

  console.log('\n══ Die Unterlagen des fremden Mandats ebenfalls ══');
  {
    const docs = await ruf(`/api/documents/${fremdes}`, { token: tBerater });
    const anzahl = Array.isArray(docs.daten) ? docs.daten.length : (docs.daten && docs.daten.documents || []).length;
    ok('die Dokumentenliste des fremden Mandats bleibt verschlossen oder leer',
      docs.status === 403 || anzahl === 0, `${docs.status} / ${anzahl}`);
  }

  console.log('\n══ Wer die Plattform traegt, kommt weiterhin ueberall hin ══');
  {
    const tAdmin = alsNutzer(admin);
    const liste = await ruf(`/api/safe/${fremdes}`, { token: tAdmin });
    ok('die Verwaltung sieht beide Mandate', liste.status === 200, String(liste.status));
  }

  await schluss();
})().catch((e) => { console.error(e); process.exit(1); });
