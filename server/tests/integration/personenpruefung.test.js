// ─────────────────────────────────────────────────────────────────────────────
// Wer ist das, und darf der das sehen? (v0.522)
//
// Anlass, wörtlich: „Frau Rutka, scheint bei der Nürnberg Messe zu arbeiten.
// Das darf eigentlich nicht passieren. Ich hätte Sie nicht freischalten
// dürfen."
//
// Diese Prüfung läuft ohne eingerichtete Websuche, und genau das ist der
// wichtigste Fall: Sie muss dann nichts liefern und es auch sagen. Ein
// Sprachmodell ohne Netz kennt Frau Rutka nicht und würde trotzdem etwas
// hinschreiben. Eine erfundene Angabe über eine namentlich genannte Person,
// festgeschrieben in einer Akte und Grundlage dafür, ihr den Zugang zu
// verweigern, ist der schlimmste Ausgang dieser Funktion.
//
// Geprüft wird deshalb vor allem das Filtern und das Nichtstun:
//
//   · Ohne Anthropic-Schlüssel kein Knopf und kein Ergebnis.
//   · Eine Angabe ohne Fundstelle fällt weg, auch wenn das Modell sie liefert.
//   · Private Angaben fallen weg.
//   · Auch der Fehlschlag wird festgehalten, sonst sieht „nicht geprüft" aus
//     wie „nichts gefunden".
//   · Die Bewertung ist die des Menschen und steht getrennt vom Material.
// ─────────────────────────────────────────────────────────────────────────────

const { hochfahren, zaehler } = require('./lauf');

const PORT = 5618;

(async () => {
  const { db, ruf, alsNutzer, mandat, kaeufer } = await hochfahren({ port: PORT });
  const { ok, schluss } = zaehler();

  const admin = await db.get("SELECT * FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1");
  const tAdmin = alsNutzer(admin);
  const pid = await mandat('PRUEF_PERSON');

  const u = await kaeufer('pruef.person@pruefstand.invalid', { vorname: 'Jana', nachname: 'Jemand' });
  await db.run('DELETE FROM crm_contacts WHERE lower(email) = lower(?)', [u.email]).catch(() => {});
  const kid = await db.insert(
    `INSERT INTO crm_contacts (tenant_id, first_name, last_name, email, user_id)
     VALUES (1, 'Jana', 'Jemand', ?, ?) RETURNING id`, [u.email, u.id]);
  // Die Firma haengt an einer Verknuepfung, nicht am Kontakt.
  const firma = await db.insert(
    "INSERT INTO crm_companies (tenant_id, name) VALUES (1, 'Jemand Beteiligungen') RETURNING id");
  await db.run('INSERT INTO crm_company_contacts (tenant_id, company_id, contact_id) VALUES (1, ?, ?)',
    [firma, kid]).catch(() => {});

  const pp = require(`${__dirname}/../../utils/personenpruefung`);

  console.log('\n══ Ohne Websuche passiert nichts, und das wird gesagt ══');
  {
    const vorher = process.env.ANREICHERUNG_SCHLUESSEL;
    delete process.env.ANREICHERUNG_SCHLUESSEL;
    ok('der Dienst meldet sich als nicht bereit', pp.einsatzbereit() === false);
    const r = await pp.pruefe({ kontakt: { first_name: 'Jana', last_name: 'Jemand' } });
    ok('und liefert kein Ergebnis', r.ok === false, JSON.stringify(r).slice(0, 120));
    ok('mit einer Begruendung, die den Grund nennt', /raten|Websuche/.test(r.grund || ''), String(r.grund));

    // Ein OpenAI-Schluessel genuegt nicht: Dort haengt keine Suche an der
    // Schnittstelle, und ein Modell ohne Netz soll hier nicht einspringen.
    process.env.ANREICHERUNG_SCHLUESSEL = 'sk-proj-beispiel';
    ok('ein OpenAI-Schluessel reicht nicht', pp.einsatzbereit() === false);
    process.env.ANREICHERUNG_SCHLUESSEL = 'sk-ant-beispiel';
    ok('ein Anthropic-Schluessel schon', pp.einsatzbereit() === true);
    if (vorher) process.env.ANREICHERUNG_SCHLUESSEL = vorher; else delete process.env.ANREICHERUNG_SCHLUESSEL;
  }

  console.log('\n══ Ohne Fundstelle keine Angabe ══');
  {
    const roh = {
      arbeitgeber: 'NürnbergMesse GmbH', funktion: 'Projektleitung', branche: 'Messe',
      rolle: 'messe', sicherheit: 'sicher',
      beobachtungen: ['Leitet den Bereich Industriemessen.'],
      fundstellen: [],
    };
    const s = pp.saubern(roh);
    ok('der Arbeitgeber faellt weg', s.arbeitgeber === null, String(s.arbeitgeber));
    ok('die Funktion ebenfalls', s.funktion === null, String(s.funktion));
    ok('und die Sicherheit wird herabgestuft', s.sicherheit === 'nichts gefunden', String(s.sicherheit));

    const mit = pp.saubern({ ...roh, fundstellen: [{ titel: 'Impressum', url: 'https://example.invalid/impressum' }] });
    ok('mit Fundstelle bleibt der Arbeitgeber stehen', mit.arbeitgeber === 'NürnbergMesse GmbH', String(mit.arbeitgeber));
    ok('und die Rolle wird uebernommen', mit.rolle === 'messe', String(mit.rolle));
  }

  console.log('\n══ Was nicht in eine Akte gehoert, kommt nicht hinein ══');
  {
    const s = pp.saubern({
      arbeitgeber: 'Beispiel AG', rolle: 'erfunden', sicherheit: 'absolut',
      fundstellen: [
        { titel: 'gut', url: 'https://example.invalid/a' },
        { titel: 'kein Link', url: 'ftp://example.invalid/b' },
        { titel: 'leer', url: '' },
      ],
    });
    ok('eine unbekannte Rolle wird zu unbekannt', s.rolle === 'unbekannt', String(s.rolle));
    ok('eine erfundene Sicherheitsstufe wird ersetzt', ['sicher', 'unsicher', 'nichts gefunden'].includes(s.sicherheit), String(s.sicherheit));
    ok('nur Fundstellen mit Webadresse bleiben', s.fundstellen.length === 1, JSON.stringify(s.fundstellen));
  }

  console.log('\n══ Der Auftrag schliesst Privates aus ══');
  {
    ok('Gesundheit, Familie, Religion und Strafsachen sind ausgeschlossen',
      /Gesundheit, Familie, Religion/.test(pp.AUFTRAG) && /Strafsachen/.test(pp.AUFTRAG));
    ok('und es wird ausdruecklich nicht bewertet', /bewertest nicht/.test(pp.AUFTRAG));
    ok('Namensgleichheit gilt nicht als Beleg', /Namensgleichheit ist kein Beleg/.test(pp.AUFTRAG));
  }

  console.log('\n══ Die Auffaelligkeit beschreibt, sie urteilt nicht ══');
  {
    const h = pp.auffaelligkeit(
      { rolle: 'messe', arbeitgeber: 'NürnbergMesse GmbH', sicherheit: 'sicher' },
      { company: 'Jemand Beteiligungen' });
    ok('die abweichende Firma faellt auf', h.some((x) => /Angegeben ist/.test(x)), JSON.stringify(h));
    ok('die Rolle wird genannt', h.some((x) => /Messegesellschaft/.test(x)), JSON.stringify(h));
    ok('aber nichts davon ist eine Empfehlung',
      !h.some((x) => /sollte|empfehl|nicht freigeben/i.test(x)), JSON.stringify(h));
  }

  console.log('\n══ Das Modell wird nicht geerbt ══');
  {
    // Beim ersten echten Lauf griff die Pruefung auf ANREICHERUNG_MODELL
    // zurueck. Dort stand claude-haiku-5-5, gewaehlt fuer kurze
    // Feldvorschlaege, und die Recherche fand nichts.
    const vorher = process.env.ANREICHERUNG_MODELL;
    process.env.ANREICHERUNG_MODELL = 'claude-haiku-5-5';
    delete process.env.PRUEFUNG_MODELL;
    ok('das Modell der Feldvorschlaege wird nicht uebernommen', pp.MODELL() !== 'claude-haiku-5-5', pp.MODELL());
    process.env.PRUEFUNG_MODELL = 'eigenes-modell';
    ok('eine eigene Angabe gilt', pp.MODELL() === 'eigenes-modell', pp.MODELL());
    delete process.env.PRUEFUNG_MODELL;
    if (vorher) process.env.ANREICHERUNG_MODELL = vorher; else delete process.env.ANREICHERUNG_MODELL;
  }

  console.log('\n══ Fliesstext um das Ergebnis herum wird gelesen ══');
  {
    // Nach einer Websuche kommt kein nacktes JSON. Die erste Fassung nahm
    // alles zwischen der ersten und der letzten Klammer und scheiterte daran.
    const antwort = 'Ich habe drei Seiten geprüft (eine davon {unvollständig}).\n'
      + 'Ergebnis:\n```json\n{"arbeitgeber": "Beispiel AG", "sicherheit": "sicher"}\n```\nSoweit.';
    const b = pp.ohneZaun(antwort);
    let gelesen = null;
    try { gelesen = JSON.parse(b); } catch { /* bleibt null */ }
    ok('der Block laesst sich lesen', !!gelesen, String(b).slice(0, 80));
    ok('und enthaelt das Ergebnis', gelesen && gelesen.arbeitgeber === 'Beispiel AG', JSON.stringify(gelesen));
  }

  console.log('\n══ Die Fundstellen kommen aus der Suche selbst ══');
  {
    const f = pp.fundstellenAusSuche([
      { type: 'text', text: 'egal' },
      { type: 'web_search_tool_result', content: [
        { url: 'https://example.invalid/a', title: 'Seite A' },
        { url: 'https://example.invalid/b' },
      ] },
    ]);
    ok('beide Seiten kommen mit', f.length === 2, JSON.stringify(f));
    ok('ohne Titel steht die Adresse', f[1].titel === 'https://example.invalid/b', JSON.stringify(f[1]));
  }

  console.log('\n══ Auch der Fehlschlag wird festgehalten ══');
  {
    const vorher = process.env.ANREICHERUNG_SCHLUESSEL;
    delete process.env.ANREICHERUNG_SCHLUESSEL;
    const r = await ruf(`/api/crm/contacts/${kid}/pruefungen`,
      { token: tAdmin, methode: 'POST', koerper: { project_id: pid } });
    ok('die Route meldet den Fehlschlag', r.status === 502, String(r.status));
    const z = await db.get('SELECT * FROM personenpruefungen WHERE contact_id = ? ORDER BY id DESC LIMIT 1', [kid]);
    ok('und er steht trotzdem in der Akte', !!z, JSON.stringify(z && z.id));
    ok('mit dem Grund', !!(z && z.fehler), String(z && z.fehler));
    ok('und ohne Ergebnis', !(z && z.ergebnis_json), String(z && z.ergebnis_json));
    if (vorher) process.env.ANREICHERUNG_SCHLUESSEL = vorher;
  }

  console.log('\n══ Die Bewertung ist die des Menschen ══');
  {
    const z = await db.get('SELECT id FROM personenpruefungen WHERE contact_id = ? ORDER BY id DESC LIMIT 1', [kid]);
    const r = await ruf(`/api/crm/pruefungen/${z.id}`,
      { token: tAdmin, methode: 'PUT', koerper: { bewertung: 'bedenken', vermerk: 'Arbeitgeber passt nicht zur Angabe.' } });
    ok('sie laesst sich festhalten', r.status === 200, `${r.status} ${(r.text || '').slice(0, 120)}`);
    const n = await db.get('SELECT bewertung, vermerk FROM personenpruefungen WHERE id = ?', [z.id]);
    ok('und steht in der Akte', n.bewertung === 'bedenken' && /Arbeitgeber/.test(n.vermerk), JSON.stringify(n));

    const quatsch = await ruf(`/api/crm/pruefungen/${z.id}`,
      { token: tAdmin, methode: 'PUT', koerper: { bewertung: 'super' } });
    ok('eine unbekannte Bewertung wird abgewiesen', quatsch.status === 400, String(quatsch.status));
  }

  console.log('\n══ Der Stand sagt, ob eine Pruefung vorliegt ══');
  {
    // Zuerst der Kontakt aus dem Fehlschlag oben: Eine gescheiterte Pruefung
    // darf nicht als Pruefung zaehlen, sonst waere ein Fehlversuch ein
    // Freibrief.
    const gescheitert = await pp.standFuer(db, { contactId: kid });
    ok('eine gescheiterte Pruefung zaehlt nicht', gescheitert.geprueft === false, JSON.stringify(gescheitert));

    // Jetzt eine, die durchlief und bewertet wurde.
    const u2 = await kaeufer('pruef.stand@pruefstand.invalid', { vorname: 'Stefan', nachname: 'Stand' });
    await db.run(
      `INSERT INTO personenpruefungen (tenant_id, contact_id, user_id, name, ergebnis_json,
                                       rolle, sicherheit, fundstellen, bewertung, vermerk)
       VALUES (1, NULL, ?, 'Stefan Stand', ?, 'unternehmen', 'sicher', 2, 'unbedenklich', 'Kenne ihn persoenlich.')`,
      [u2.id, JSON.stringify({ arbeitgeber: 'Stand AG', rolle: 'unternehmen' })]);
    const gut = await pp.standFuer(db, { userId: u2.id });
    ok('eine bewertete Pruefung zaehlt', gut.geprueft === true, JSON.stringify(gut));
    ok('und loest keine Warnung aus', gut.warnung === null, String(gut.warnung));
    ok('der Vermerk kommt mit', /persoenlich/.test(gut.vermerk || ''), String(gut.vermerk));

    await db.run("UPDATE personenpruefungen SET bewertung = 'bedenken' WHERE user_id = ?", [u2.id]);
    const schlecht = await pp.standFuer(db, { userId: u2.id });
    ok('bei Bedenken kommt eine Warnung', /Bedenken/.test(schlecht.warnung || ''), String(schlecht.warnung));

    const nichts = await pp.standFuer(db, { userId: 999999 });
    ok('ohne jede Pruefung kommt die Warnung ebenfalls', /keine Personenprüfung/.test(nichts.warnung || ''), String(nichts.warnung));
    ok('und ohne Angaben wird nichts behauptet', (await pp.standFuer(db, {})).geprueft === false);
  }

  console.log('\n══ Die Freigabe weist hin, sperrt aber nicht ══');
  {
    const quelle = require('fs').readFileSync(`${__dirname}/../../../client/src/components/ContactDrawer.jsx`, 'utf8');
    ok('die Rueckfrage nennt die fehlende Pruefung', /keine abgeschlossene Personenprüfung vor/.test(quelle));
    ok('und bei Bedenken den Vermerk', /Die Personenprüfung ist als/.test(quelle));
    const server = require('fs').readFileSync(`${__dirname}/../../routes/admin.js`, 'utf8');
    ok('der Server haelt es im Pruefpfad fest', /DATAROOM_GRANTED_OHNE_PRUEFUNG/.test(server));
    ok('aber er sperrt nicht', !/PRUEFUNG_FEHLT.*return res\.status\(409\)/s.test(server));
  }

  console.log('\n══ Ein Interessent kommt nicht heran ══');
  {
    const mia = await kaeufer('pruef.person.fremd@pruefstand.invalid', { vorname: 'Mia', nachname: 'Fremd' });
    const t = alsNutzer(mia);
    const a = await ruf(`/api/crm/contacts/${kid}/pruefungen`, { token: t });
    ok('das Lesen ist gesperrt', a.status === 403, String(a.status));
    const b = await ruf(`/api/crm/contacts/${kid}/pruefungen`, { token: t, methode: 'POST', koerper: {} });
    ok('das Anstossen ebenfalls', b.status === 403, String(b.status));
  }

  console.log('\n══ Die Oberflaeche stellt es dar ══');
  {
    const quelle = require('fs').readFileSync(`${__dirname}/../../../client/src/components/ContactDrawer.jsx`, 'utf8');
    ok('der Knopf ist da', /Im Netz prüfen/.test(quelle));
    ok('ohne Dienst steht der Hinweis statt des Knopfes', /Websuche nicht eingerichtet/.test(quelle));
    ok('die Fundstellen werden verlinkt', /target="_blank"/.test(quelle) && /fundstellen/.test(quelle));
    ok('und der Vermerk zaehlt mehr als das Suchergebnis', /zählt mehr als das Suchergebnis/.test(quelle));
  }

  schluss();
})().catch((e) => { console.error('ABBRUCH:', e.message, '\n', (e.stack || '').split('\n').slice(0, 5).join('\n')); process.exit(1); });
