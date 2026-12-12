// ─────────────────────────────────────────────────────────────────────────────
// Das Exposé ist anonym, und zwar geprüft (v0.538)
//
// Anlass, wörtlich: „Expose darf in Zukunft nur noch anonym sein." Der Satz
// fiel, nachdem eine Unterzeichnerin das Exposé gelesen hatte, von der sich
// hinterher herausstellte, dass sie bei einem Marktteilnehmer arbeitet.
//
// Vorher stand vor der Veröffentlichung ein Häkchen. Geprüft wird jetzt, und
// zwar beides: Personen und die Identität des Unternehmens.
//
// Was dabei schiefgehen kann, und was hier deshalb festgehalten wird:
//
//   · Die Prüfung findet nichts, weil sie am falschen Feld sucht. Deshalb ein
//     Fund in den Eckdaten und einer in einem Abschnitt.
//   · Sie findet zu viel. „GmbH" oder „Holding" allein sind keine Identität.
//   · Sie lässt sich mit einem Klick übergehen. Ohne Begründung geht nichts.
//   · Die Begründung verschwindet. Sie steht im Prüfpfad, mit Wortlaut.
// ─────────────────────────────────────────────────────────────────────────────

const { hochfahren, zaehler } = require('./lauf');

const PORT = 5623;

(async () => {
  const { db, ruf, alsNutzer, mandat } = await hochfahren({ port: PORT });
  const { ok, schluss } = zaehler();
  const { firmenteile, webteile, pruefeExpose } = require(`${__dirname}/../../utils/anonymitaet`);

  const admin = await db.get("SELECT * FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1");
  const tAdmin = alsNutzer(admin);
  const pid = await mandat('PRUEF_ANONYM');

  console.log('\n══ Was einen Firmennamen ausmacht ══');
  {
    const t = firmenteile('Meier Elektrotechnik GmbH & Co. KG').map((x) => x.toLowerCase());
    ok('der ganze Name ist dabei', t.some((x) => x.includes('meier elektrotechnik gmbh')), JSON.stringify(t));
    ok('die Form ohne Rechtsform auch', t.includes('meier elektrotechnik'), JSON.stringify(t));
    ok('und der sprechende Bestandteil', t.includes('elektrotechnik'), JSON.stringify(t));
    ok('die Rechtsform allein nicht', !t.includes('gmbh') && !t.includes('kg'), JSON.stringify(t));
    ok('Holding allein auch nicht', !firmenteile('Holding GmbH').map((x) => x.toLowerCase()).includes('holding'),
      JSON.stringify(firmenteile('Holding GmbH')));

    const w = webteile('https://www.meier-elektro.de/ueber-uns');
    ok('die Web-Adresse wird auf das Wesentliche gekuerzt', w.includes('meier-elektro.de'), JSON.stringify(w));
    ok('eine leere Adresse ergibt nichts', webteile('').length === 0);
  }

  // Ein Mandat mit allem, was identifiziert: Firma, Ort, Web, Beteiligter,
  // echter Projektname.
  const firma = await db.insert(
    `INSERT INTO crm_companies (tenant_id, name, city, website) VALUES (1, ?, ?, ?) RETURNING id`,
    ['Meier Elektrotechnik GmbH', 'Pegnitzstadt', 'https://www.meier-elektro.invalid']);
  const person = await db.insert(
    `INSERT INTO crm_contacts (tenant_id, first_name, last_name) VALUES (1, 'Bernd', 'Bergmann') RETURNING id`);
  await db.run(
    `INSERT INTO crm_deal_parties (tenant_id, project_id, company_id, contact_id, party_role)
     VALUES (1, ?, ?, ?, 'seller')`, [pid, firma, person]);
  await db.run(`UPDATE projects SET phalanx_projekt_name = ? WHERE id = ?`, ['Projekt Pegnitz', pid]);

  const schreibe = async (eckdaten, abschnitte) => {
    await db.run('DELETE FROM exposes WHERE project_id = ?', [pid]).catch(() => {});
    return db.insert(
      `INSERT INTO exposes (tenant_id, project_id, status, keyfacts_json, sections_json, anonymized_ack)
       VALUES (1, ?, 'draft', ?, ?, 1) RETURNING id`,
      [pid, JSON.stringify(eckdaten), JSON.stringify(abschnitte)]);
  };

  console.log('\n══ Die Pruefung findet beides ══');
  {
    await schreibe(
      { Sitz: 'Pegnitzstadt', Mitarbeiter: '42' },
      [{ key: 'unternehmen', title: 'Das Unternehmen', body:
        'Die Meier Elektrotechnik GmbH ist seit 1974 am Markt. Ansprechpartner ist Herr Bergmann. '
        + 'Mehr unter www.meier-elektro.invalid. Intern läuft das als Projekt Pegnitz.' }]);
    const r = await pruefeExpose(db, pid);
    const arten = r.funde.map((f) => f.art);
    ok('es wird etwas gefunden', r.zahlen.gesamt >= 4, JSON.stringify(r.zahlen));
    ok('der Firmenname', arten.includes('firmenname'), JSON.stringify(arten));
    ok('der Standort, auch in den Eckdaten',
      r.funde.some((f) => f.art === 'standort' && f.bereich === 'Eckdaten'), JSON.stringify(r.funde.map((f) => [f.bereich, f.art])));
    ok('die Web-Adresse', arten.includes('webadresse'), JSON.stringify(arten));
    ok('der echte Projektname', arten.includes('projektname'), JSON.stringify(arten));
    ok('und die Person', r.zahlen.personen >= 1, JSON.stringify(r.zahlen));
    ok('jeder Fund weiss, wo er steht',
      r.funde.every((f) => f.quelle && f.quelle.tabelle === 'exposes' && f.quelle.spalte),
      JSON.stringify(r.funde.map((f) => f.quelle && f.quelle.spalte)));
    ok('und bringt seine Umgebung mit', r.funde.every((f) => f.umgebung && f.umgebung.length > 10));
    ok('dieselbe Stelle steht nur einmal drin',
      new Set(r.funde.map((f) => `${f.quelle.spalte}:${f.quelle.pfad}:${f.position}`)).size === r.funde.length);
  }

  console.log('\n══ Ein anonymes Exposé bleibt still ══');
  {
    await schreibe(
      { Sitz: 'Nordbayern', Mitarbeiter: '42' },
      [{ key: 'unternehmen', title: 'Das Unternehmen', body:
        'Das Unternehmen ist seit 1974 als Elektro-Dienstleister am Markt und beschäftigt 42 Menschen. '
        + 'Der Inhaber sucht eine Nachfolge.' }]);
    const r = await pruefeExpose(db, pid);
    ok('kein Fund', r.zahlen.gesamt === 0, JSON.stringify(r.funde.map((f) => f.treffer)));
  }

  console.log('\n══ Veroeffentlichen ohne Begruendung geht nicht ══');
  {
    await schreibe(
      { Sitz: 'Pegnitzstadt' },
      [{ key: 'unternehmen', title: 'Das Unternehmen', body: 'Die Meier Elektrotechnik GmbH sucht eine Nachfolge.' }]);
    const r = await ruf(`/api/exposes/${pid}/publish`, { token: tAdmin, methode: 'POST', koerper: { anonymized_ack: true } });
    ok('abgewiesen', r.status === 409, String(r.status));
    ok('mit eigenem Kennzeichen', r.json && r.json.code === 'NICHT_ANONYM', JSON.stringify(r.json && r.json.code));
    ok('die Meldung nennt die Zahl', /identifizierende Stellen/.test((r.json && r.json.error) || ''), (r.json && r.json.error) || '');
    ok('und die Fundstellen liegen bei', (r.json && r.json.funde || []).length > 0);
    const stand = await db.get('SELECT status FROM exposes WHERE project_id = ?', [pid]);
    ok('nichts wurde veroeffentlicht', stand.status === 'draft', stand.status);
  }

  console.log('\n══ Mit Begruendung schon, und sie steht im Pruefpfad ══');
  {
    const r = await ruf(`/api/exposes/${pid}/publish`, {
      token: tAdmin, methode: 'POST',
      koerper: { anonymized_ack: true, begruendung: 'Der Inhaber wuenscht die Nennung ausdruecklich.' },
    });
    ok('veroeffentlicht', r.status === 200, `${r.status} ${(r.text || '').slice(0, 120)}`);
    const stand = await db.get('SELECT status FROM exposes WHERE project_id = ?', [pid]);
    ok('der Stand steht auf veroeffentlicht', stand.status === 'published', stand.status);
    const z = await db.get(
      "SELECT details FROM audit_logs WHERE action = 'EXPOSE_TROTZ_FUNDEN_VEROEFFENTLICHT' ORDER BY id DESC LIMIT 1");
    ok('der Pruefpfad hat einen Eintrag', !!z);
    ok('mit der Begruendung im Wortlaut', z && /wuenscht die Nennung/.test(z.details || ''), String(z && z.details));
    ok('und mit der Zahl der Fundstellen', z && /Fundstellen/.test(z.details || ''), String(z && z.details));
  }

  console.log('\n══ Ein anonymes Expose geht ohne Rueckfrage hinaus ══');
  {
    await schreibe({ Sitz: 'Nordbayern' },
      [{ key: 'u', title: 'Das Unternehmen', body: 'Ein Elektro-Dienstleister sucht eine Nachfolge.' }]);
    const r = await ruf(`/api/exposes/${pid}/publish`, { token: tAdmin, methode: 'POST', koerper: { anonymized_ack: true } });
    ok('veroeffentlicht', r.status === 200, `${r.status} ${(r.text || '').slice(0, 120)}`);
  }

  console.log('\n══ Die Oberflaeche zeigt die Funde, statt sie zu verschlucken ══');
  {
    const quelle = require('fs').readFileSync(`${__dirname}/../../../client/src/pages/ExposeEditor.jsx`, 'utf8');
    ok('es gibt einen Knopf zum Pruefen', /Auf Anonymität prüfen/.test(quelle));
    ok('die Funde werden aufgelistet', /pruefung\.funde\.map/.test(quelle));
    ok('und nach dem Grund wird gefragt', /window\.prompt/.test(quelle) && /Prüfpfad/.test(quelle));
  }

  schluss();
})().catch((e) => { console.error('ABBRUCH:', e.message, '\n', (e.stack || '').split('\n').slice(0, 5).join('\n')); process.exit(1); });
