// Was sieht und kann ein Interessent, der Datenraum-Zugang hat, aber keine
// Freigabe fuer das Clean Team? Gemessen, nicht vermutet: Jeder Endpunkt,
// den die Oberflaeche benutzt, wird einmal mit seinem Token aufgerufen und
// die Antwort protokolliert.
const { hochfahren } = require('../../server/tests/integration/lauf');

const PORT = 5644;

(async () => {
  const { db, ruf, alsNutzer, mandat, kaeufer, datei: ablegen } = await hochfahren({ port: PORT });
  const admin = await db.get("SELECT * FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1");
  const tAdmin = alsNutzer(admin);
  const pid = await mandat('MESSUNG_CLEANTEAM4');

  const kunde = await kaeufer('messung@pruefstand.invalid');
  const tK = alsNutzer(kunde);
  await db.run('DELETE FROM interests WHERE project_id = ? AND buyer_id = ?', [pid, kunde.id]).catch(() => {});
  await db.run("INSERT INTO interests (tenant_id, project_id, buyer_id, stage) VALUES (1, ?, ?, 'dataroom_granted')",
    [pid, kunde.id]);

  const marke = Date.now();
  const ordner = async (name, parent = null, vertraulich = false) => db.insert(
    `INSERT INTO safe_items (tenant_id, project_id, parent_id, name, is_folder, position, confidential,
                             uploaded_by, sichtbar_ab, stand)
     VALUES (1, ?, ?, ?, 1, 1, ?, ?, 'dataroom', 'freigegeben') RETURNING id`,
    [pid, parent, name, vertraulich ? 1 : 0, admin.id]);
  const datei = async (name, parent, text) => {
    const schluessel = `messung/${pid}/${marke}-${name}`;
    const groesse = await ablegen(schluessel, `%PDF-1.4 ${name}`);
    return db.insert(
      `INSERT INTO safe_items (tenant_id, project_id, parent_id, name, is_folder, position, storage_key,
                               size, mime, version, uploaded_by, sichtbar_ab, stand, content_text)
       VALUES (1, ?, ?, ?, 0, 1, ?, ?, 'application/pdf', 1, ?, 'dataroom', 'freigegeben', ?) RETURNING id`,
      [pid, parent, name, schluessel, groesse, admin.id, text]);
  };

  const offen = await ordner('3 Finanzen');
  await datei('BWA.pdf', offen, 'Betriebswirtschaftliche Auswertung Umsatz Rohertrag');
  const clean = await ordner('7 Clean Team', null, true);
  const unterordner = await ordner('7.3 Verguetung', clean);
  const geheim = await datei('Gehaltsliste.pdf', unterordner, 'Geschaeftsfuehrergehalt 8800 Euro Tantieme Dienstwagen');

  const zeige = (titel, r) => {
    const kurz = (r.text || '').replace(/\s+/g, ' ').slice(0, 150);
    console.log(`  ${String(r.status).padEnd(4)} ${titel}`);
    if (kurz) console.log(`       ${kurz}`);
  };

  console.log('\n────────── Was der Interessent OHNE Freigabe sieht ──────────');

  console.log('\n1. Die Liste der obersten Ebene');
  {
    const r = await ruf(`/api/safe/${pid}`, { token: tK });
    const items = (r.daten && r.daten.items) || [];
    for (const i of items) {
      console.log(`  ${i.name}  gesperrt=${i.gesperrt} vertraulich=${i.vertraulich} `
        + `darf_download=${i.darf_download} anzahl=${i.anzahl}`);
    }
  }

  console.log('\n2. Versuch, den vertraulichen Ordner zu oeffnen');
  zeige(`GET /safe/${pid}?parent_id=${clean}`, await ruf(`/api/safe/${pid}?parent_id=${clean}`, { token: tK }));

  console.log('\n3. Versuch, den Unterordner direkt zu oeffnen');
  zeige(`GET /safe/${pid}?parent_id=${unterordner}`, await ruf(`/api/safe/${pid}?parent_id=${unterordner}`, { token: tK }));

  console.log('\n4. Der Baum, den die Oberflaeche zum Verschieben und Blaettern holt');
  {
    const r = await ruf(`/api/safe/${pid}/tree`, { token: tK });
    console.log(`  ${r.status}  ${JSON.stringify(r.daten)}`);
  }

  console.log('\n5. Volltextsuche nach einem Wort, das nur im Clean Team steht');
  zeige(`GET /safe/${pid}/search?q=Tantieme`, await ruf(`/api/safe/${pid}/search?q=Tantieme`, { token: tK }));

  console.log('\n5b. Suche nach dem Dateinamen selbst');
  zeige(`GET /safe/${pid}/search?q=Gehaltsliste`, await ruf(`/api/safe/${pid}/search?q=Gehaltsliste`, { token: tK }));

  console.log('\n6. Das Inhaltsverzeichnis als PDF');
  {
    const r = await ruf(`/api/safe/${pid}/verzeichnis?format=json`, { token: tK });
    for (const z of ((r.daten && r.daten.zeilen) || [])) {
      console.log(`  ${'  '.repeat(z.tiefe)}${z.name}  ${z.gesperrt ? '(gesperrt)' : ''} ${z.umfang}`);
    }
  }

  console.log('\n7. Direkter Griff auf die Datei, wenn er die Kennung kennt');
  zeige(`GET item/${geheim}/download`, await ruf(`/api/safe/${pid}/item/${geheim}/download`, { token: tK }));
  zeige(`GET item/${geheim}/download?inline=1`, await ruf(`/api/safe/${pid}/item/${geheim}/download?inline=1`, { token: tK }));
  zeige(`GET item/${geheim}/preview`, await ruf(`/api/safe/${pid}/item/${geheim}/preview`, { token: tK }));
  zeige(`POST item/${geheim}/vorschau-schluessel`, await ruf(`/api/safe/${pid}/item/${geheim}/vorschau-schluessel`, { token: tK, methode: 'POST' }));
  zeige(`GET item/${geheim}/pfad`, await ruf(`/api/safe/${pid}/item/${geheim}/pfad`, { token: tK }));

  console.log('\n8. Archive');
  {
    const alles = await ruf(`/api/safe/${pid}/zip`, { token: tK, methode: 'POST', koerper: {} });
    console.log(`  ${alles.status}  alles: Gehaltsliste darin = ${/Gehaltsliste/.test(alles.text || '')}`);
    const auswahl = await ruf(`/api/safe/${pid}/zip`, { token: tK, methode: 'POST', koerper: { ids: [clean, geheim] } });
    console.log(`  ${auswahl.status}  Auswahl genau dieser Objekte: ${(auswahl.text || '').replace(/\s+/g, ' ').slice(0, 120)}`);
    const ordnerZip = await ruf(`/api/safe/${pid}/folder/${clean}/zip`, { token: tK });
    console.log(`  ${ordnerZip.status}  Ordnerarchiv: ${(ordnerZip.text || '').replace(/\s+/g, ' ').slice(0, 120)}`);
  }

  console.log('\n9. Was er veraendern koennte');
  zeige('POST folder (eigener Ordner)', await ruf(`/api/safe/${pid}/folder`, { token: tK, methode: 'POST', koerper: { name: 'Test' } }));
  zeige(`POST item/${geheim}/vertraulich (Kennzeichen entfernen)`,
    await ruf(`/api/safe/${pid}/item/${geheim}/vertraulich`, { token: tK, methode: 'POST', koerper: { confidential: false } }));
  zeige(`DELETE item/${geheim}`, await ruf(`/api/safe/${pid}/item/${geheim}`, { token: tK, methode: 'DELETE' }));
  zeige('GET freigaben', await ruf(`/api/safe/${pid}/freigaben`, { token: tK }));
  zeige('GET access-report', await ruf(`/api/safe/${pid}/access-report`, { token: tK }));

  console.log('\n10. Was im Protokoll steht, nachdem er das alles versucht hat');
  {
    const z = await db.all(
      "SELECT action, COUNT(*)::int AS n FROM safe_access_log WHERE project_id = ? AND user_id = ? GROUP BY action",
      [pid, kunde.id]).catch(() => []);
    console.log(`  safe_access_log: ${JSON.stringify(z)}`);
  }

  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
