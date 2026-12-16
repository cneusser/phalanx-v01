// ─────────────────────────────────────────────────────────────────────────────
// Personendaten im Datenraum: vom Fund zur Handlung (v0.547)
//
// Die Pruefung gibt es seit v0.479, aber es fuehrte kein Weg zu ihr. Eine
// Pruefung, die niemand aufrufen kann, ist keine. Dazu kam, dass die einzige
// Handlung das Kennzeichen „vertraulich" war: Die Datei blieb liegen, wo sie
// lag. Fuer eine Gehaltsliste in „Personal" ist das zu wenig, denn ein Bereich
// wird als Ganzes weitergereicht.
//
// Geprueft wird deshalb der ganze Weg: finden, einordnen, verschieben. Und
// besonders das, was dabei NICHT passieren darf.
// ─────────────────────────────────────────────────────────────────────────────

const { hochfahren, zaehler } = require('./lauf');

const PORT = 5628;

(async () => {
  const { db, ruf, alsNutzer, mandat } = await hochfahren({ port: PORT });
  const { ok, schluss } = zaehler();

  const admin = await db.get("SELECT * FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1");
  const tAdmin = alsNutzer(admin);
  const pid = await mandat('PRUEF_PERSONENDATEN');

  const ordner = async (name, parent = null) => (await ruf(`/api/safe/${pid}/folder`, {
    token: tAdmin, methode: 'POST', koerper: { name, parent_id: parent },
  })).daten?.id;

  // Dateien von Hand setzen, damit der Text feststeht und die Pruefung etwas
  // zu finden hat. Der Upload selbst ist anderswo geprueft.
  const datei = async (name, parent, text) => db.insert(
    `INSERT INTO safe_items (tenant_id, project_id, parent_id, name, is_folder, position, storage_key,
                             size, mime, version, uploaded_by, content_text)
     VALUES (1, ?, ?, ?, 0, 1, ?, 100, 'application/pdf', 1, ?, ?) RETURNING id`,
    [pid, parent, name, `pruef/${name}-${Date.now()}`, admin.id, text]);

  const personal = await ordner('5 Personal');
  const finanzen = await ordner('3 Finanzen und Steuern');

  const gehalt = await datei('Gehaltsliste 2026.pdf', personal,
    'Frau Petra Lindemann, Steuernummer 181/815/00815, Bruttogehalt 72.000 Euro jaehrlich.');
  const bwa = await datei('BWA November.pdf', finanzen, 'Umsatzerloese 4.210.000 Euro, Materialaufwand 1.980.000 Euro.');
  const scan = await datei('Vertrag eingescannt.pdf', personal, null);

  console.log('\n══ Die Pruefung findet und ordnet ein ══');
  let bericht;
  {
    const r = await ruf(`/api/safe/${pid}/klarnamen-pruefung`, { token: tAdmin });
    ok('die Pruefung laeuft', r.status === 200, `${r.status} ${(r.text || '').slice(0, 100)}`);
    bericht = r.daten;
    const zu = (id) => (bericht.zeilen || []).find((z) => z.id === id);
    ok('die Gehaltsliste ist ein Fund', zu(gehalt)?.stufe === 'treffer', JSON.stringify(zu(gehalt)));
    ok('die BWA nicht', zu(bwa)?.stufe === 'unauffaellig', JSON.stringify(zu(bwa)));
    ok('der Scan gilt als ungeprueft, nicht als sauber', zu(scan)?.stufe === 'ungeprueft', JSON.stringify(zu(scan)));
    ok('der Pfad steht dabei, sonst ist der Fund nicht auffindbar',
      (zu(gehalt)?.pfad || '').includes('Personal'), JSON.stringify(zu(gehalt)?.pfad));
    ok('und nichts wurde dabei geaendert',
      Number((await db.get('SELECT confidential FROM safe_items WHERE id = ?', [gehalt])).confidential) === 0, '');
  }

  console.log('\n══ Nach Clean Team verschieben ══');
  {
    let r = await ruf(`/api/safe/${pid}/klarnamen-pruefung/clean-team`, {
      token: tAdmin, methode: 'POST', koerper: { ids: [gehalt] },
    });
    ok('der Aufruf gelingt', r.status === 200 && r.daten.verschoben === 1, JSON.stringify(r.daten));

    const zeile = await db.get('SELECT parent_id, confidential FROM safe_items WHERE id = ?', [gehalt]);
    const ziel = await db.get('SELECT id, name, parent_id FROM safe_items WHERE id = ?', [zeile.parent_id]);
    ok('die Datei liegt jetzt im Clean-Team-Bereich', ziel && ziel.name === 'Clean Team', JSON.stringify(ziel));
    ok('der Bereich liegt oben', ziel && ziel.parent_id == null, JSON.stringify(ziel));
    ok('und das Kennzeichen steht', Number(zeile.confidential) === 1, JSON.stringify(zeile));

    const noch = await db.get('SELECT deleted_at FROM safe_items WHERE id = ?', [gehalt]);
    ok('geloescht wurde nichts', !noch.deleted_at, JSON.stringify(noch));

    // Zweiter Lauf: Der Bereich darf nicht noch einmal entstehen.
    r = await ruf(`/api/safe/${pid}/klarnamen-pruefung/clean-team`, {
      token: tAdmin, methode: 'POST', koerper: { ids: [scan] },
    });
    const bereiche = await db.all(
      `SELECT id FROM safe_items WHERE project_id = ? AND is_folder = 1 AND parent_id IS NULL
         AND lower(name) = 'clean team' AND deleted_at IS NULL`, [pid]);
    ok('der Bereich entsteht nur einmal', bereiche.length === 1, JSON.stringify(bereiche));
    ok('und der zweite Fall wandert mit', r.daten.verschoben === 1, JSON.stringify(r.daten));
  }

  console.log('\n══ Was nicht geht ══');
  {
    let r = await ruf(`/api/safe/${pid}/klarnamen-pruefung/clean-team`, {
      token: tAdmin, methode: 'POST', koerper: { ids: [] },
    });
    ok('ohne Auswahl wird abgelehnt', r.status === 400, String(r.status));

    r = await ruf(`/api/safe/${pid}/klarnamen-pruefung`, { token: null });
    ok('ohne Anmeldung kein Bericht', r.status === 401 || r.status === 403, String(r.status));
  }

  await schluss();
})().catch((e) => { console.error(e); process.exit(1); });
