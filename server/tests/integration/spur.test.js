// ─────────────────────────────────────────────────────────────────────────────
// Was hat diese Person getan? (v0.524)
//
// Anlass, wörtlich: „Weiterhin möchte ich eine Statistik haben, wo überall der
// User geklickt hat, welche Dokumente er angesehen oder heruntergeladen hat.
// Das möchte ich für alle haben."
//
// Geprüft wird, dass die fünf Quellen wirklich zusammenkommen und dass die
// Auskunft die Form hat, in der sie etwas nützt:
//
//   · Dokumente mit Namen, nicht als Zahl.
//   · Ansicht und Download getrennt.
//   · Abgewiesene Versuche eigens gezählt, denn der Versuch an einer
//     gesperrten Unterlage ist die interessantere Beobachtung.
//   · Nach Zeit sortiert, neueste zuerst.
//   · Und: Wer eine Spur liest, hinterlässt eine.
// ─────────────────────────────────────────────────────────────────────────────

const { hochfahren, zaehler } = require('./lauf');

const PORT = 5619;
const vorStunden = (n) => new Date(Date.now() - n * 3600000).toISOString();

(async () => {
  const { db, ruf, alsNutzer, mandat, kaeufer } = await hochfahren({ port: PORT });
  const { ok, schluss } = zaehler();

  const admin = await db.get("SELECT * FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1");
  const tAdmin = alsNutzer(admin);
  const pid = await mandat('PRUEF_SPUR');

  // Je Lauf eine eigene Person. Beim zweiten Lauf mit derselben Adresse wuchsen
  // die Zahlen, weil die Spur alles zaehlt, was sie findet, und das Protokoll
  // der Klicks nach Entwurf nicht geleert werden kann: Es ist append-only, mit
  // Absicht. Der Fehler lag also im Pruefstand, nicht in der Auswertung
  // (gefunden in v0.527).
  const u = await kaeufer(`pruef.spur.${Date.now()}@pruefstand.invalid`, { vorname: 'Sieglinde', nachname: 'Spur' });

  const ordner = await db.insert(
    "INSERT INTO safe_items (tenant_id, project_id, name, is_folder) VALUES (1, ?, 'Finanzen', 1) RETURNING id", [pid]);
  const bwa = await db.insert(
    `INSERT INTO safe_items (tenant_id, project_id, parent_id, name, is_folder, storage_key)
     VALUES (1, ?, ?, 'BWA.pdf', 0, 'pruef/bwa') RETURNING id`, [pid, ordner]);
  const kunden = await db.insert(
    `INSERT INTO safe_items (tenant_id, project_id, parent_id, name, is_folder, storage_key)
     VALUES (1, ?, ?, 'Kundenliste.xlsx', 0, 'pruef/kunden') RETURNING id`, [pid, ordner]);

  // Die fünf Quellen bestuecken.
  await db.run('INSERT INTO activity_log (actor_id, action, resource, resource_id, ts) VALUES (?, ?, ?, ?, ?)',
    [u.id, 'ACCESS_DOCLIST', 'project', pid, vorStunden(5)]);
  await db.run('INSERT INTO activity_log (actor_id, action, resource, resource_id, ts) VALUES (?, ?, ?, ?, ?)',
    [u.id, 'DOWNLOAD_DENIED', 'project', pid, vorStunden(4)]);
  await db.run('INSERT INTO safe_access_log (tenant_id, project_id, item_id, user_id, action, created_at) VALUES (1, ?, ?, ?, ?, ?)',
    [pid, bwa, u.id, 'view', vorStunden(3)]);
  await db.run('INSERT INTO safe_access_log (tenant_id, project_id, item_id, user_id, action, created_at) VALUES (1, ?, ?, ?, ?, ?)',
    [pid, kunden, u.id, 'download', vorStunden(2)]);
  await db.run(
    `INSERT INTO email_log (tenant_id, to_email, subject, mail_type, user_id, project_id, status, created_at)
     VALUES (1, ?, 'Unterlagen zu PRUEF_SPUR', 'process', ?, ?, 'sent', ?)`, [u.email, u.id, pid, vorStunden(6)]);
  await db.run('DELETE FROM crm_contacts WHERE lower(email) = lower(?)', [u.email]).catch(() => {});
  const kid = await db.insert(
    `INSERT INTO crm_contacts (tenant_id, first_name, last_name, email, user_id)
     VALUES (1, 'Sieglinde', 'Spur', ?, ?) RETURNING id`, [u.email, u.id]);
  await db.run(
    `INSERT INTO crm_messages (tenant_id, contact_id, project_id, direction, subject, body, sent_at)
     VALUES (1, ?, ?, 'in', 'Rueckfrage zur BWA', 'Kurze Frage.', ?)`, [kid, pid, vorStunden(1)]);
  await db.run(
    `INSERT INTO nda_requests (tenant_id, project_id, user_id, status, sent_at, online_consent_at)
     VALUES (1, ?, ?, 'signed', ?, ?)`, [pid, u.id, vorStunden(8), vorStunden(7)]);

  console.log('\n══ Alle fuenf Quellen kommen zusammen ══');
  let d;
  {
    const r = await ruf(`/api/admin/spur/${u.id}`, { token: tAdmin });
    ok('die Spur kommt', r.status === 200, `${r.status} ${(r.text || '').slice(0, 140)}`);
    d = r.daten;
    const arten = new Set(d.zeitleiste.map((z) => z.art));
    for (const art of ['klick', 'ansicht', 'download', 'mail', 'nachricht', 'nda']) {
      ok(`${art} ist dabei`, arten.has(art), JSON.stringify([...arten]));
    }
  }

  console.log('\n══ Nach Zeit sortiert, neueste zuerst ══');
  {
    const zeiten = d.zeitleiste.map((z) => new Date(z.wann).getTime());
    ok('absteigend', zeiten.every((t, i) => i === 0 || zeiten[i - 1] >= t), JSON.stringify(zeiten.slice(0, 4)));
  }

  console.log('\n══ Dokumente mit Namen, nicht als Zahl ══');
  {
    const namen = d.dokumente.map((x) => x.datei).sort();
    ok('beide Unterlagen stehen da', JSON.stringify(namen) === JSON.stringify(['BWA.pdf', 'Kundenliste.xlsx']), JSON.stringify(namen));
    const k = d.dokumente.find((x) => x.datei === 'Kundenliste.xlsx');
    ok('und der Download ist als solcher erkennbar', k && k.downloads === 1 && k.ansichten === 0, JSON.stringify(k));
    const b = d.dokumente.find((x) => x.datei === 'BWA.pdf');
    ok('die blosse Ansicht ebenfalls', b && b.ansichten === 1 && b.downloads === 0, JSON.stringify(b));
    ok('mit Mandat daneben', k && k.mandat === 'PRUEF_SPUR', String(k && k.mandat));
  }

  console.log('\n══ Abgewiesenes zaehlt eigens ══');
  {
    ok('die Zahl stimmt', d.zahlen.abgewiesen === 1, JSON.stringify(d.zahlen));
    const z = d.zeitleiste.find((x) => x.abgewiesen);
    ok('und der Eintrag ist gekennzeichnet', !!z, JSON.stringify(z));
    ok('mit Klartext statt Kuerzel', z && /abgewiesen/.test(z.was) && !/DENIED/.test(z.was), String(z && z.was));
  }

  console.log('\n══ Die Zahlen stimmen mit den Listen ueberein ══');
  {
    ok('eine Ansicht', d.zahlen.ansichten === 1, String(d.zahlen.ansichten));
    ok('ein Download', d.zahlen.downloads === 1, String(d.zahlen.downloads));
    ok('zwei verschiedene Unterlagen', d.zahlen.dokumente === 2, String(d.zahlen.dokumente));
    ok('ein Mandat beruehrt', d.zahlen.mandate === 1, String(d.zahlen.mandate));
    ok('und das Mandat ist benannt', d.mandate[0] && d.mandate[0].codename === 'PRUEF_SPUR', JSON.stringify(d.mandate[0]));
  }

  console.log('\n══ Die Uebersicht fuehrt zur Einzelspur ══');
  {
    const r = await ruf('/api/admin/spur', { token: tAdmin });
    ok('die Liste kommt', r.status === 200, String(r.status));
    const e = (r.daten.nutzer || []).find((x) => x.id === u.id);
    ok('die Person steht drin', !!e, JSON.stringify((r.daten.nutzer || []).length));
    ok('mit ihren Zahlen', e && e.downloads === 1 && e.ansichten === 1, JSON.stringify(e));
  }

  console.log('\n══ Wer eine Spur liest, hinterlaesst eine ══');
  {
    const n = await db.get(
      "SELECT count(*)::int AS n FROM audit_logs WHERE action = 'SPUR_GELESEN' AND resource_id = ?", [u.id]);
    ok('der Zugriff steht im Pruefpfad', Number(n.n) >= 1, String(n.n));
  }

  console.log('\n══ Ein Interessent kommt nicht heran ══');
  {
    const mia = await kaeufer('pruef.spur.fremd@pruefstand.invalid', { vorname: 'Mia', nachname: 'Fremd' });
    const t = alsNutzer(mia);
    const a = await ruf('/api/admin/spur', { token: t });
    ok('die Liste ist gesperrt', a.status === 403, String(a.status));
    const b = await ruf(`/api/admin/spur/${u.id}`, { token: t });
    ok('die Einzelspur ebenfalls', b.status === 403, String(b.status));
  }

  console.log('\n══ Ein unbekanntes Konto liefert nichts ══');
  {
    const r = await ruf('/api/admin/spur/999999', { token: tAdmin });
    ok('abgewiesen', r.status === 404, String(r.status));
  }

  console.log('\n══ Die Oberflaeche zeigt es ══');
  {
    const quelle = require('fs').readFileSync(`${__dirname}/../../../client/src/pages/Admin.jsx`, 'utf8');
    ok('die Karte ist da', /Was jemand getan hat/.test(quelle) && /admin\/spur/.test(quelle));
    ok('Unterlagen stehen mit Namen', /Welche Unterlagen/.test(quelle));
    ok('der Verlauf ist da', /Der Verlauf/.test(quelle));
    ok('und der Hinweis auf den Pruefpfad', /steht im Prüfpfad/.test(quelle));
  }

  schluss();
})().catch((e) => { console.error('ABBRUCH:', e.message, '\n', (e.stack || '').split('\n').slice(0, 5).join('\n')); process.exit(1); });
