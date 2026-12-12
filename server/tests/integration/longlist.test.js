// ─────────────────────────────────────────────────────────────────────────────
// Die Longlist im Mandat (v0.540)
//
// Anlass: Die Liste der Kandidaten entsteht in Excel und kommt erst beim
// Import in die Plattform. Was vorher entschieden wurde, geht dabei verloren:
// warum jemand draufsteht, warum jemand wieder heruntergefallen ist, und wer
// das wann entschieden hat.
//
// Die Stufen gab es längst, 0 heisst „Longlist zur Freigabe", 1 heisst
// „Shortlist freigegeben". Was fehlte, war die Arbeit daran. Geprüft wird
// deshalb nicht die Anzeige, sondern das, was die Liste führbar macht:
//
//   · Aufnehmen geht mit Kontakt und mit Firma ohne Ansprechpartner.
//   · Niemand steht zweimal drauf.
//   · Aussortiert wird nur mit Begründung, und der Eintrag bleibt stehen.
//   · Wer schon im Prozess ist, wird nicht auf der Longlist aussortiert.
//   · Freigeben hebt auf Stufe 1 und hält fest, wer es war.
//   · Die Longlist zeigt nur Stufe 0 und 1, nicht den halben Funnel.
// ─────────────────────────────────────────────────────────────────────────────

const { hochfahren, zaehler } = require('./lauf');

const PORT = 5624;

(async () => {
  const { db, ruf, alsNutzer, mandat, kaeufer } = await hochfahren({ port: PORT });
  const { ok, schluss } = zaehler();

  const admin = await db.get("SELECT * FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1");
  const tAdmin = alsNutzer(admin);
  const pid = await mandat('PRUEF_LONGLIST');

  const kontakt = async (nach) => db.insert(
    `INSERT INTO crm_contacts (tenant_id, first_name, last_name, email) VALUES (1, 'Kandidat', ?, ?) RETURNING id`,
    [nach, `${nach.toLowerCase()}.${Date.now()}@pruefstand.invalid`]);
  const firma = await db.insert(
    `INSERT INTO crm_companies (tenant_id, name, city) VALUES (1, ?, 'Nürnberg') RETURNING id`,
    [`Pruef Beteiligungen ${Date.now()}`]);

  const liste = async () => (await ruf(`/api/crm/deals/${pid}/longlist`, { token: tAdmin })).daten;

  console.log('\n══ Aufnehmen, mit Kontakt und ohne ══');
  let mitKontakt, nurFirma;
  {
    const k = await kontakt('Mitkontakt');
    let r = await ruf(`/api/crm/deals/${pid}/longlist`, {
      token: tAdmin, methode: 'POST', koerper: { contact_id: k, passung: 'hoch', notiz: 'Kauft seit Jahren in der Branche zu.' },
    });
    ok('ein Kontakt laesst sich aufnehmen', r.status === 201, `${r.status} ${(r.text || '').slice(0, 120)}`);
    mitKontakt = r.daten.id;

    r = await ruf(`/api/crm/deals/${pid}/longlist`, {
      token: tAdmin, methode: 'POST', koerper: { company_id: firma, passung: 'mittel' },
    });
    ok('eine Firma ohne Ansprechpartner auch', r.status === 201, `${r.status} ${(r.text || '').slice(0, 120)}`);
    nurFirma = r.daten.id;

    r = await ruf(`/api/crm/deals/${pid}/longlist`, { token: tAdmin, methode: 'POST', koerper: {} });
    ok('ohne beides nicht', r.status === 400, String(r.status));

    r = await ruf(`/api/crm/deals/${pid}/longlist`, {
      token: tAdmin, methode: 'POST', koerper: { contact_id: k, passung: 'hoch' },
    });
    ok('und niemand steht zweimal drauf', r.status === 409 && r.json.code === 'SCHON_DRAUF', String(r.status));

    r = await ruf(`/api/crm/deals/${pid}/longlist`, {
      token: tAdmin, methode: 'POST', koerper: { contact_id: await kontakt('Quatsch'), passung: 'vielleicht' },
    });
    ok('eine erfundene Passung wird abgewiesen', r.status === 400, String(r.status));
  }

  console.log('\n══ Die Liste sagt, wo sie steht ══');
  {
    const l = await liste();
    ok('zwei Eintraege', l.zahlen.gesamt === 2, JSON.stringify(l.zahlen));
    ok('beide vorgeschlagen', l.zahlen.vorgeschlagen === 2, JSON.stringify(l.zahlen));
    ok('die hohe Passung steht oben', l.eintraege[0].passung === 'hoch', JSON.stringify(l.eintraege.map((e) => e.passung)));
    ok('die Firma ohne Kontakt traegt ihren Namen', l.eintraege.some((e) => e.firma && !e.name),
      JSON.stringify(l.eintraege.map((e) => [e.name, e.firma])));
    ok('und die Notiz ist da', l.eintraege.some((e) => /Branche zu/.test(e.longlist_notiz || '')));
  }

  console.log('\n══ Aussortieren nur mit Begruendung ══');
  {
    let r = await ruf(`/api/crm/longlist/${nurFirma}/aussortieren`, { token: tAdmin, methode: 'POST', koerper: {} });
    ok('ohne Grund abgewiesen', r.status === 400 && r.json.code === 'GRUND_FEHLT', String(r.status));

    r = await ruf(`/api/crm/longlist/${nurFirma}/aussortieren`, {
      token: tAdmin, methode: 'POST', koerper: { grund: 'Wettbewerber des Mandanten, kein Zugang gewuenscht.' },
    });
    ok('mit Grund geht es', r.status === 200, String(r.status));

    const l = await liste();
    const e = l.eintraege.find((x) => x.id === nurFirma);
    ok('der Eintrag bleibt stehen', !!e, 'verschwunden');
    ok('aber als aussortiert', e && e.stand === 'aussortiert', e && e.stand);
    ok('mit der Begruendung', e && /Wettbewerber/.test(e.longlist_notiz || ''), e && e.longlist_notiz);
    ok('die Zaehlung trennt das', l.zahlen.aussortiert === 1 && l.zahlen.vorgeschlagen === 1, JSON.stringify(l.zahlen));

    r = await ruf(`/api/crm/longlist/${nurFirma}/zurueckholen`, { token: tAdmin, methode: 'POST', koerper: {} });
    ok('zurueckholen geht', r.status === 200, String(r.status));
    ok('und der Eintrag steht wieder auf der Liste',
      (await liste()).eintraege.find((x) => x.id === nurFirma).stand === 'vorgeschlagen');
  }

  console.log('\n══ Freigeben hebt auf die Shortlist ══');
  {
    const r = await ruf(`/api/crm/deals/${pid}/longlist/freigeben`, {
      token: tAdmin, methode: 'POST', koerper: { ids: [mitKontakt] },
    });
    ok('die Freigabe laeuft', r.status === 200, String(r.status));
    ok('einer wurde freigegeben', r.daten.freigegeben === 1, JSON.stringify(r.daten));

    const l = await liste();
    const e = l.eintraege.find((x) => x.id === mitKontakt);
    ok('er steht auf Stufe 1', Number(e.funnel_stage) === 1, String(e.funnel_stage));
    ok('und gilt als freigegeben', e.stand === 'freigegeben', e.stand);
    ok('festgehalten ist, wer es war', !!e.freigegeben_von, String(e.freigegeben_von));

    // Zweimal freigeben aendert nichts mehr: Die Abfrage greift nur auf Stufe 0.
    const nochmal = await ruf(`/api/crm/deals/${pid}/longlist/freigeben`, {
      token: tAdmin, methode: 'POST', koerper: { ids: [mitKontakt] },
    });
    ok('ein zweites Mal bewegt nichts', nochmal.daten.freigegeben === 0, JSON.stringify(nochmal.daten));
  }

  console.log('\n══ Wer im Prozess ist, gehoert nicht mehr hierher ══');
  {
    await db.run('UPDATE crm_deal_parties SET funnel_stage = 3 WHERE id = ?', [mitKontakt]);
    const l = await liste();
    ok('der Eintrag ist aus der Longlist verschwunden', !l.eintraege.some((x) => x.id === mitKontakt),
      JSON.stringify(l.eintraege.map((e) => [e.id, e.funnel_stage])));

    const r = await ruf(`/api/crm/longlist/${mitKontakt}/aussortieren`, {
      token: tAdmin, methode: 'POST', koerper: { grund: 'Passt doch nicht.' },
    });
    ok('und laesst sich hier nicht aussortieren', r.status === 409 && r.json.code === 'SCHON_IM_PROZESS', String(r.status));
  }

  console.log('\n══ Verkaeufer und Beratung stehen nicht auf der Longlist ══');
  {
    const v = await kontakt('Verkaeufer');
    await db.run(
      `INSERT INTO crm_deal_parties (tenant_id, project_id, contact_id, party_role, funnel_stage, party_status)
       VALUES (1, ?, ?, 'seller', 0, 'open')`, [pid, v]);
    const l = await liste();
    ok('der Verkaeufer taucht nicht auf', !l.eintraege.some((e) => e.party_role === 'seller'),
      JSON.stringify(l.eintraege.map((e) => e.party_role)));
  }

  console.log('\n══ Ein Interessent kommt nicht heran ══');
  {
    const fremd = await kaeufer('pruef.longlist.fremd@pruefstand.invalid', { vorname: 'Fritz', nachname: 'Fremd' });
    const r = await ruf(`/api/crm/deals/${pid}/longlist`, { token: alsNutzer(fremd) });
    ok('abgewiesen', r.status === 403, String(r.status));
  }

  schluss();
})().catch((e) => { console.error('ABBRUCH:', e.message, '\n', (e.stack || '').split('\n').slice(0, 5).join('\n')); process.exit(1); });
