// ─────────────────────────────────────────────────────────────────────────────
// Der Absagegrund (v0.553)
//
// Gemeldet, woertlich: „Ich habe ja im Dealfunnel auch Interessenten die
// aussteigen. Die verschwinden aktuell einfach."
//
// Sie verschwinden nicht wirklich, sie werden ausgeblendet. Fuer die Frage,
// die im Gespraech mit dem Verkaeufer kommt, ist das dasselbe: „Warum hat der
// eigentlich abgesagt?" Wer darauf nichts hat, wirkt, als habe er den Prozess
// nicht im Griff.
//
// Geprueft wird die Pflicht und ihre Grenze. Eine Pflicht, die sich mit einem
// Leerzeichen erfuellen laesst, ist keine; eine, die das Zuruecksetzen eines
// Status blockiert, waere im Weg.
// ─────────────────────────────────────────────────────────────────────────────

const { hochfahren, zaehler } = require('./lauf');

const PORT = 5631;

(async () => {
  const { db, ruf, alsNutzer, mandat } = await hochfahren({ port: PORT });
  const { ok, schluss } = zaehler();

  const admin = await db.get("SELECT * FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1");
  const tAdmin = alsNutzer(admin);
  const pid = await mandat('PRUEF_ABSAGE');

  const marke = Date.now();
  const kontakt = await db.insert(
    `INSERT INTO crm_contacts (tenant_id, first_name, last_name, email)
     VALUES (1, 'Rigeto', 'Pruefstand', ?) RETURNING id`, [`rigeto.${marke}@pruefstand.invalid`]);
  const partei = await db.insert(
    `INSERT INTO crm_deal_parties (tenant_id, project_id, contact_id, party_role, funnel_stage, party_status, source)
     VALUES (1, ?, ?, 'buyer', 3, 'active', 'pruefstand') RETURNING id`, [pid, kontakt]);

  const setzen = (koerper) => ruf(`/api/crm/parties/${partei}`, { token: tAdmin, methode: 'PUT', koerper });
  const zeile = () => db.get('SELECT * FROM crm_deal_parties WHERE id = ?', [partei]);

  console.log('\n══ Ohne Grund kein Ausstieg ══');
  {
    let r = await setzen({ party_status: 'dropped' });
    ok('ein Ausstieg ohne Grund wird abgewiesen', r.status === 400, String(r.status));
    ok('und sagt auch, warum', /GRUND_FEHLT/.test(r.text || ''), (r.text || '').slice(0, 90));

    r = await setzen({ party_status: 'dropped', absage_grund: '  ' });
    ok('Leerzeichen sind kein Grund', r.status === 400, String(r.status));

    r = await setzen({ party_status: 'dropped', absage_grund: 'nee' });
    ok('drei Zeichen auch nicht', r.status === 400, String(r.status));

    const z = await zeile();
    ok('der Beteiligte steht unveraendert da', z.party_status === 'active', JSON.stringify(z.party_status));
  }

  console.log('\n══ Mit Grund schon, und er bleibt stehen ══');
  {
    const r = await setzen({ party_status: 'dropped', absage_grund: 'Preisvorstellung zu hoch, Branche passt' });
    ok('der Ausstieg gelingt', r.status === 200, `${r.status} ${(r.text || '').slice(0, 80)}`);
    const z = await zeile();
    ok('der Status steht', z.party_status === 'dropped', z.party_status);
    ok('der Grund steht', /Preisvorstellung/.test(z.absage_grund || ''), z.absage_grund);
    ok('und das Datum auch', !!z.absage_am, String(z.absage_am));
  }

  console.log('\n══ Zurueckholen geht ohne neue Huerde ══');
  {
    const r = await setzen({ party_status: 'active' });
    ok('zurueckholen braucht keinen Grund', r.status === 200, String(r.status));
    const z = await zeile();
    ok('der Grund von damals bleibt stehen', /Preisvorstellung/.test(z.absage_grund || ''), z.absage_grund);
    ok('und das Datum ebenso', !!z.absage_am, String(z.absage_am));
  }

  console.log('\n══ Ein zweiter Ausstieg braucht einen neuen Grund ══');
  {
    let r = await setzen({ party_status: 'dropped' });
    ok('auch beim zweiten Mal wird gefragt', r.status === 400, String(r.status));
    r = await setzen({ party_status: 'dropped', absage_grund: 'Finanzierung nicht darstellbar' });
    ok('und mit neuem Grund geht es', r.status === 200, String(r.status));
    const z = await zeile();
    ok('der neue Grund steht jetzt da', /Finanzierung/.test(z.absage_grund || ''), z.absage_grund);
  }

  console.log('\n══ Nachtragen beim Altbestand ══');
  {
    await db.run(`UPDATE crm_deal_parties SET absage_grund = NULL, absage_am = NULL WHERE id = ?`, [partei]);
    const r = await setzen({ absage_grund: 'Kam aus dem Altbestand, Grund nachgetragen' });
    ok('ein Grund laesst sich ohne Statuswechsel nachtragen', r.status === 200, String(r.status));
    const z = await zeile();
    ok('er steht in der Zeile', /Altbestand/.test(z.absage_grund || ''), z.absage_grund);
    ok('und bekommt ein Datum', !!z.absage_am, String(z.absage_am));
    ok('der Status bleibt dabei unberuehrt', z.party_status === 'dropped', z.party_status);
  }

  console.log('\n══ Die Zeile kommt im Board mit ══');
  {
    const r = await ruf(`/api/crm/deals/${pid}/parties`, { token: tAdmin });
    const gefunden = (r.daten.parties || []).find((p) => p.id === partei);
    ok('der Ausgestiegene steht im Board', !!gefunden, JSON.stringify((r.daten.parties || []).length));
    ok('mit Grund', /Altbestand/.test((gefunden || {}).absage_grund || ''), JSON.stringify(gefunden && gefunden.absage_grund));
    ok('und mit Datum', !!(gefunden || {}).absage_am, JSON.stringify(gefunden && gefunden.absage_am));
  }

  await schluss();
})().catch((e) => { console.error(e); process.exit(1); });
