// ─────────────────────────────────────────────────────────────────────────────
// Der Einsichtsbericht (v0.518)
//
// Der Datenraum protokolliert jeden Blick, 244 Zugriffe in sieben Tagen.
// Ausgewertet war davon nur, wer etwas getan hat. Die teurere Hälfte der
// Wahrheit fehlte: wer Zugang bekam und ihn nie benutzt hat.
//
// Deshalb prüft diese Datei vor allem die Null. Ein Bericht, der nur Zeilen
// erzeugt, wo Protokolleinträge liegen, sieht immer gut aus, und genau das war
// das Problem am bestehenden Zugriffsbericht.
//
//   · Wer Zugang hat und nichts getan hat, bekommt eine Zeile.
//   · Wer keinen Zugang hat, steht nicht drin, auch wenn er unterschrieben hat.
//   · Ansicht und Download werden getrennt gezählt.
//   · Der Anteil am Bestand rechnet gegen die Dateien, nicht gegen die Ordner.
// ─────────────────────────────────────────────────────────────────────────────

const { hochfahren, zaehler } = require('./lauf');

const PORT = 5614;
const vorTagen = (n) => new Date(Date.now() - n * 86400000).toISOString();

(async () => {
  const { db, ruf, alsNutzer, mandat, kaeufer } = await hochfahren({ port: PORT });
  const { ok, schluss } = zaehler();

  const admin = await db.get("SELECT * FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1");
  const tAdmin = alsNutzer(admin);
  const pid = await mandat('PRUEF_EINSICHT');

  // Ein kleiner Datenraum: zwei Bereiche, drei Dateien.
  const finanzen = await db.insert(
    "INSERT INTO safe_items (tenant_id, project_id, name, is_folder) VALUES (1, ?, 'Finanzen', 1) RETURNING id", [pid]);
  const vertraege = await db.insert(
    "INSERT INTO safe_items (tenant_id, project_id, name, is_folder) VALUES (1, ?, 'Vertraege', 1) RETURNING id", [pid]);
  const datei = async (name, parent) => db.insert(
    `INSERT INTO safe_items (tenant_id, project_id, parent_id, name, is_folder, storage_key)
     VALUES (1, ?, ?, ?, 0, ?) RETURNING id`, [pid, parent, name, `pruef/${name}`]);
  const bwa = await datei('BWA.pdf', finanzen);
  const ja = await datei('Jahresabschluss.pdf', finanzen);
  const miete = await datei('Mietvertrag.pdf', vertraege);

  async function mitZugang(email, { vorname, nachname }) {
    const u = await kaeufer(email, { vorname, nachname });
    await db.run('DELETE FROM interests WHERE project_id = ? AND buyer_id = ?', [pid, u.id]).catch(() => {});
    await db.run(
      "INSERT INTO interests (tenant_id, project_id, buyer_id, stage, updated_at) VALUES (1, ?, ?, 'dataroom_granted', ?)",
      [pid, u.id, vorTagen(40)]);
    return u;
  }

  const fleissig = await mitZugang('pruef.ei.fleissig@pruefstand.invalid', { vorname: 'Frida', nachname: 'Fleissig' });
  const still = await mitZugang('pruef.ei.still@pruefstand.invalid', { vorname: 'Stefan', nachname: 'Still' });
  const alt = await mitZugang('pruef.ei.alt@pruefstand.invalid', { vorname: 'Albert', nachname: 'Altlast' });

  // Ohne Zugang, aber mit Unterschrift: gehört nicht in diesen Bericht.
  const ohne = await kaeufer('pruef.ei.ohne@pruefstand.invalid', { vorname: 'Olga', nachname: 'Ohnezugang' });
  await db.run("INSERT INTO interests (tenant_id, project_id, buyer_id, stage) VALUES (1, ?, ?, 'nda_signed')",
    [pid, ohne.id]).catch(() => {});

  const zugriff = async (uid, item, action, tage) => db.run(
    'INSERT INTO safe_access_log (tenant_id, project_id, item_id, user_id, action, created_at) VALUES (1, ?, ?, ?, ?, ?)',
    [pid, item, uid, action, vorTagen(tage)]);

  await zugriff(fleissig.id, bwa, 'view', 5);
  await zugriff(fleissig.id, bwa, 'download', 5);
  await zugriff(fleissig.id, ja, 'view', 4);
  await zugriff(fleissig.id, miete, 'view', 3);
  await zugriff(alt.id, bwa, 'view', 38);   // einmal am Anfang, dann nie wieder

  console.log('\n══ Die Null bekommt eine Zeile ══');
  let m;
  {
    const r = await ruf(`/api/admin/berichte/einsicht/${pid}`, { token: tAdmin });
    ok('der Bericht laeuft', r.status === 200, `${r.status} ${(r.text || '').slice(0, 140)}`);
    m = (r.daten.mandate || [])[0] || {};
    const namen = (m.personen || []).map((p) => p.name);
    ok('alle drei mit Zugang stehen drin', namen.length === 3, JSON.stringify(namen));
    ok('wer nichts getan hat, ist dabei', namen.some((n) => /Still/.test(n)), JSON.stringify(namen));
    ok('wer keinen Zugang hat, nicht', !namen.some((n) => /Ohnezugang/.test(n)), JSON.stringify(namen));

    const s = m.personen.find((p) => /Still/.test(p.name));
    ok('und ist als nie geoeffnet gekennzeichnet', s && s.nie_geoeffnet === true, JSON.stringify(s && s.nie_geoeffnet));
    ok('mit null Ansichten', s && s.ansichten === 0 && s.downloads === 0, JSON.stringify(s));
    ok('aber mit der Dauer des Zugangs', s && s.tage_mit_zugang >= 38, String(s && s.tage_mit_zugang));
  }

  console.log('\n══ Ansicht und Download werden getrennt gezaehlt ══');
  {
    const f = m.personen.find((p) => /Fleissig/.test(p.name));
    ok('drei Ansichten', f && f.ansichten === 3, JSON.stringify(f && f.ansichten));
    ok('ein Download', f && f.downloads === 1, JSON.stringify(f && f.downloads));
    ok('drei verschiedene Unterlagen', f && f.dokumente === 3, JSON.stringify(f && f.dokumente));
    ok('der Bestand zaehlt nur Dateien, keine Ordner', f && f.bestand === 3, JSON.stringify(f && f.bestand));
    ok('also der ganze Bestand beruehrt', f && f.anteil_bestand === 100, String(f && f.anteil_bestand));
    ok('und die letzte Einsicht liegt drei Tage zurueck', f && f.tage_seit_einsicht === 3, String(f && f.tage_seit_einsicht));
  }

  console.log('\n══ Begonnen und liegengelassen ist ein eigener Fall ══');
  {
    const r = await ruf(`/api/admin/berichte/einsicht/${pid}`, { token: tAdmin });
    ok('die Zahl wird ausgewiesen', r.daten.eingeschlafen === 1, String(r.daten.eingeschlafen));
    const a = (r.daten.mandate[0].personen || []).find((p) => /Altlast/.test(p.name));
    ok('er gilt nicht als nie geoeffnet', a && a.nie_geoeffnet === false, JSON.stringify(a && a.nie_geoeffnet));
    ok('aber die letzte Einsicht ist lange her', a && a.tage_seit_einsicht > 30, String(a && a.tage_seit_einsicht));
  }

  console.log('\n══ Die Verdichtung je Mandat stimmt ══');
  {
    ok('drei mit Zugang', m.mit_zugang === 3, String(m.mit_zugang));
    ok('einer davon nie geoeffnet', m.nie_geoeffnet === 1, String(m.nie_geoeffnet));
    ok('also ein Drittel', m.anteil_nie === 33, String(m.anteil_nie));
  }

  console.log('\n══ Die Bereiche sagen, was gelesen wurde ══');
  {
    const r = await ruf(`/api/admin/berichte/einsicht/${pid}/${fleissig.id}/bereiche`, { token: tAdmin });
    ok('die Bereiche kommen', r.status === 200, `${r.status} ${(r.text || '').slice(0, 140)}`);
    const namen = (r.daten.bereiche || []).map((b) => b.bereich).sort();
    ok('beide Bereiche sind dabei', JSON.stringify(namen) === JSON.stringify(['Finanzen', 'Vertraege']), JSON.stringify(namen));
    const fin = r.daten.bereiche.find((b) => b.bereich === 'Finanzen');
    ok('die Finanzen zaehlen drei Zugriffe', fin && (fin.ansichten + fin.downloads) === 3, JSON.stringify(fin));

    const leer = await ruf(`/api/admin/berichte/einsicht/${pid}/${still.id}/bereiche`, { token: tAdmin });
    ok('wer nichts gelesen hat, hat keine Bereiche', (leer.daten.bereiche || []).length === 0, JSON.stringify(leer.daten.bereiche));
  }

  console.log('\n══ Ein Interessent kommt nicht heran ══');
  {
    const t = alsNutzer(await kaeufer('pruef.ei.fremd@pruefstand.invalid', { vorname: 'Mia', nachname: 'Fremd' }));
    const a = await ruf('/api/admin/berichte/einsicht', { token: t });
    ok('der Bericht ist gesperrt', a.status === 403, String(a.status));
    const b = await ruf(`/api/admin/berichte/einsicht/${pid}/${fleissig.id}/bereiche`, { token: t });
    ok('die Bereiche sind gesperrt', b.status === 403, String(b.status));
  }

  console.log('\n══ Oberflaeche und Kaeuferhinweis ══');
  {
    const fs = require('fs');
    const quelle = fs.readFileSync(`${__dirname}/../../../client/src/pages/Admin.jsx`, 'utf8');
    const safe = fs.readFileSync(`${__dirname}/../../../client/src/components/SafeDataRoom.jsx`, 'utf8');
    ok('die Karte ist da', /Wer hat hineingesehen/.test(quelle) && /berichte\/einsicht/.test(quelle));
    ok('die Null ist beschriftet', /nie geöffnet/.test(quelle));
    ok('die Bereiche lassen sich aufklappen', /ladeBereiche/.test(quelle));
    ok('der Kaeufer weiss, dass protokolliert wird', /protokolliert/.test(safe));
  }

  schluss();
})().catch((e) => { console.error('ABBRUCH:', e.message, '\n', (e.stack || '').split('\n').slice(0, 5).join('\n')); process.exit(1); });
