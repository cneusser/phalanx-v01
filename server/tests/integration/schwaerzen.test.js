// ─────────────────────────────────────────────────────────────────────────────
// Klarnamen unkenntlich machen (v0.516)
//
// Anlass, wörtlich: „Ich möchte z. B. bei Faraday unbedingt die Daten
// schwärzen bzw. unkenntlich machen."
//
// Das ist der riskanteste Schreibvorgang der Plattform: fremder, gewachsener
// Text wird mitten im Satz verändert, in Feldern, die ein Interessent sieht.
// Entsprechend prüft diese Datei vor allem das Danebengehen:
//
//   · Ein Satz, der nach dem Ersetzen nicht mehr stimmt.
//   · Eine Stelle, die seit dem Bericht verschoben wurde.
//   · Ein Name, der zweimal im Feld steht.
//   · Eine Tabelle oder Spalte, die nie gemeint war.
//   · Eine Fundstelle aus einem fremden Mandat.
//
// Und die Rücknahme, denn ohne sie wäre jeder Fehlgriff endgültig.
// ─────────────────────────────────────────────────────────────────────────────

const { hochfahren, zaehler } = require('./lauf');

const PORT = 5612;

(async () => {
  const { db, ruf, alsNutzer, mandat, kaeufer } = await hochfahren({ port: PORT });
  const { ok, schluss } = zaehler();

  const admin = await db.get("SELECT * FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1");
  const tAdmin = alsNutzer(admin);

  const pid = await mandat('PRUEF_SCHWAERZEN');
  const fremd = await mandat('PRUEF_SCHWAERZEN_FREMD');

  const SATZ = 'Das Unternehmen wird von Bernd Bergmann gefuehrt, einem Fachmann seit 1991.';
  await db.run('UPDATE projects SET short_description = ? WHERE id = ?', [SATZ, pid]);
  await db.run("UPDATE projects SET short_description_en = 'The company is led by Bernd Bergmann.' WHERE id = ?", [pid]);

  // Der Name muss dem System bekannt sein, sonst findet ihn der Bericht nicht.
  const u = await kaeufer('pruef.bergmann@pruefstand.invalid', { vorname: 'Bernd', nachname: 'Bergmann' });
  await db.run('DELETE FROM crm_contacts WHERE lower(email) = lower(?)', [u.email]).catch(() => {});
  const kid = await db.insert(
    `INSERT INTO crm_contacts (tenant_id, first_name, last_name, email, user_id)
     VALUES (1, 'Bernd', 'Bergmann', ?, ?) RETURNING id`, [u.email, u.id]);
  await db.run(
    `INSERT INTO crm_deal_parties (tenant_id, project_id, contact_id, party_role, funnel_stage, party_status)
     VALUES (1, ?, ?, 'seller', 2, 'open')`, [pid, kid]);

  console.log('\n══ Der Bericht sagt jetzt, wo der Name steht ══');
  let fund;
  {
    const r = await ruf(`/api/admin/berichte/klarnamen/${pid}`, { token: tAdmin });
    ok('der Bericht laeuft', r.status === 200, `${r.status} ${(r.text || '').slice(0, 120)}`);
    const m = (r.daten.mandate || [])[0] || {};
    fund = (m.funde || []).find((f) => /Bergmann/.test(f.treffer) && f.quelle
      && f.quelle.spalte === 'short_description');
    ok('der Name steht im Bericht', !!fund, JSON.stringify((m.funde || []).map((f) => f.treffer)));
    ok('mit Tabelle, Zeile und Spalte', fund && fund.quelle.tabelle === 'projects' && fund.quelle.id === pid, JSON.stringify(fund && fund.quelle));
    ok('mit der Stelle im Text', fund && SATZ.substr(fund.position, fund.treffer.length) === fund.treffer,
      `${fund && fund.position} ${fund && fund.treffer}`);
    ok('und einem Vorschlag, der die Rolle nennt', fund && /Inhaber/.test(fund.vorschlag), String(fund && fund.vorschlag));
    ok('der volle Name steht nur einmal da, nicht dreifach', fund && fund.treffer === 'Bernd Bergmann', String(fund && fund.treffer));

    const imFeld = (m.funde || []).filter((f) => f.quelle && f.quelle.spalte === 'short_description');
    ok('und die Namensteile sind nicht zusaetzlich gemeldet', imFeld.length === 1, JSON.stringify(imFeld.map((f) => f.treffer)));

    const en = (m.funde || []).find((f) => f.quelle && f.quelle.spalte === 'short_description_en');
    ok('die englische Spalte wird mitgeprueft', !!en, JSON.stringify((m.funde || []).map((f) => f.quelle && f.quelle.spalte)));
    ok('und bekommt einen englischen Vorschlag', en && /owner|management/.test(en.vorschlag), String(en && en.vorschlag));
  }

  console.log('\n══ Schwaerzen trifft genau eine Stelle ══');
  let eintrag;
  {
    const r = await ruf('/api/admin/berichte/klarnamen/schwaerzen', {
      token: tAdmin, methode: 'POST',
      koerper: { project_id: pid, tabelle: 'projects', quelle_id: pid, spalte: 'short_description',
        treffer: fund.treffer, position: fund.position, ersatz: 'dem Inhaber', art: fund.art },
    });
    ok('die Schwaerzung geht durch', r.status === 200, `${r.status} ${(r.text || '').slice(0, 160)}`);

    const p = await db.get('SELECT short_description FROM projects WHERE id = ?', [pid]);
    ok('der Name ist weg', !/Bergmann/.test(p.short_description), p.short_description);
    ok('der Ersatz steht da', /dem Inhaber/.test(p.short_description), p.short_description);
    ok('der Rest des Satzes ist unberuehrt',
      p.short_description === SATZ.replace('Bernd Bergmann', 'dem Inhaber'), p.short_description);

    eintrag = await db.get('SELECT * FROM schwaerzungen WHERE project_id = ? ORDER BY id DESC LIMIT 1', [pid]);
    ok('es steht im Protokoll', !!eintrag && eintrag.status === 'geschwaerzt', JSON.stringify(eintrag && eintrag.id));
    ok('mit dem Originaltext', eintrag && eintrag.original === SATZ, String(eintrag && eintrag.original));
  }

  console.log('\n══ Und laesst sich zurueckholen ══');
  {
    const r = await ruf(`/api/admin/berichte/klarnamen/zuruecknehmen/${eintrag.id}`, { token: tAdmin, methode: 'POST', koerper: {} });
    ok('die Ruecknahme geht durch', r.status === 200, `${r.status} ${(r.text || '').slice(0, 120)}`);
    const p = await db.get('SELECT short_description FROM projects WHERE id = ?', [pid]);
    ok('der Satz steht wieder wie vorher', p.short_description === SATZ, p.short_description);
    const zwei = await ruf(`/api/admin/berichte/klarnamen/zuruecknehmen/${eintrag.id}`, { token: tAdmin, methode: 'POST', koerper: {} });
    ok('ein zweites Mal wird abgewiesen', zwei.status === 400, String(zwei.status));
  }

  console.log('\n══ Eine verschobene Stelle wird nicht geraten ══');
  {
    // Der Text wird vorn laenger: Die gemerkte Position zeigt jetzt woanders hin.
    await db.run('UPDATE projects SET short_description = ? WHERE id = ?',
      [`Seit vielen Jahren gilt: ${SATZ}`, pid]);
    const r = await ruf('/api/admin/berichte/klarnamen/schwaerzen', {
      token: tAdmin, methode: 'POST',
      koerper: { project_id: pid, tabelle: 'projects', quelle_id: pid, spalte: 'short_description',
        treffer: 'Bernd Bergmann', position: fund.position, ersatz: 'dem Inhaber' },
    });
    ok('bei einem Vorkommen wird die richtige Stelle gefunden', r.status === 200, `${r.status} ${(r.text || '').slice(0, 160)}`);
    const p = await db.get('SELECT short_description FROM projects WHERE id = ?', [pid]);
    ok('und nur der Name ersetzt', /Seit vielen Jahren gilt: Das Unternehmen wird von dem Inhaber/.test(p.short_description), p.short_description);
  }

  console.log('\n══ Bei zwei gleichen Namen wird abgelehnt ══');
  {
    await db.run('UPDATE projects SET short_description = ? WHERE id = ?',
      ['Bernd Bergmann gruendete das Haus. Heute fuehrt Bernd Bergmann es noch immer.', pid]);
    const r = await ruf('/api/admin/berichte/klarnamen/schwaerzen', {
      token: tAdmin, methode: 'POST',
      koerper: { project_id: pid, tabelle: 'projects', quelle_id: pid, spalte: 'short_description',
        treffer: 'Bernd Bergmann', position: 9999, ersatz: 'der Inhaber' },
    });
    ok('die Aenderung wird verweigert', r.status === 409, String(r.status));
    ok('mit einer Begruendung, die man versteht', /mehrfach/.test((r.json || {}).error || ''), String((r.json || {}).error));
    const p = await db.get('SELECT short_description FROM projects WHERE id = ?', [pid]);
    ok('und nichts wurde angefasst', /Bernd Bergmann gruendete/.test(p.short_description), p.short_description);
  }

  console.log('\n══ Was nicht vorgesehen ist, geht nicht ══');
  {
    const tab = await ruf('/api/admin/berichte/klarnamen/schwaerzen', {
      token: tAdmin, methode: 'POST',
      koerper: { project_id: pid, tabelle: 'users', quelle_id: 1, spalte: 'email', treffer: 'a', ersatz: 'b' } });
    ok('eine fremde Tabelle wird abgewiesen', tab.status === 400, String(tab.status));

    const sp = await ruf('/api/admin/berichte/klarnamen/schwaerzen', {
      token: tAdmin, methode: 'POST',
      koerper: { project_id: pid, tabelle: 'projects', quelle_id: pid, spalte: 'codename', treffer: 'a', ersatz: 'b' } });
    ok('eine nicht vorgesehene Spalte wird abgewiesen', sp.status === 400, String(sp.status));

    const leer = await ruf('/api/admin/berichte/klarnamen/schwaerzen', {
      token: tAdmin, methode: 'POST',
      koerper: { project_id: pid, tabelle: 'projects', quelle_id: pid, spalte: 'short_description', treffer: 'Bernd', ersatz: '  ' } });
    ok('eine leere Ersetzung wird abgewiesen', leer.status === 400, String(leer.status));

    const quer = await ruf('/api/admin/berichte/klarnamen/schwaerzen', {
      token: tAdmin, methode: 'POST',
      koerper: { project_id: fremd, tabelle: 'projects', quelle_id: pid, spalte: 'short_description', treffer: 'Bernd Bergmann', ersatz: 'X' } });
    ok('eine Fundstelle aus einem anderen Mandat wird abgewiesen', quer.status === 400, String(quer.status));
    ok('mit dem richtigen Grund', /gehört nicht zu diesem Mandat/.test((quer.json || {}).error || ''), String((quer.json || {}).error));
  }

  console.log('\n══ Gewollte Nennungen verschwinden aus dem Bericht ══');
  {
    await db.run('UPDATE projects SET short_description = ? WHERE id = ?', [SATZ, pid]);
    const vorher = await ruf(`/api/admin/berichte/klarnamen/${pid}`, { token: tAdmin });
    const anzahlVorher = ((vorher.daten.mandate || [])[0] || {}).funde.filter(
      (f) => f.quelle && f.quelle.spalte === 'short_description').length;
    ok('vorher steht der Fund da', anzahlVorher > 0, String(anzahlVorher));

    const r = await ruf('/api/admin/berichte/klarnamen/gewollt', {
      token: tAdmin, methode: 'POST',
      koerper: { project_id: pid, tabelle: 'projects', quelle_id: pid, spalte: 'short_description',
        treffer: 'Bernd Bergmann', begruendung: 'Der Inhaber tritt nach aussen auf.' } });
    ok('die Kennzeichnung geht durch', r.status === 200, `${r.status} ${(r.text || '').slice(0, 120)}`);

    const nachher = await ruf(`/api/admin/berichte/klarnamen/${pid}`, { token: tAdmin });
    const namen = ((nachher.daten.mandate || [])[0] || {}).funde
      .filter((f) => f.quelle && f.quelle.spalte === 'short_description').map((f) => f.treffer);
    ok('danach nicht mehr', !namen.includes('Bernd Bergmann'), JSON.stringify(namen));
    ok('auch die Namensteile nicht', namen.length === 0, JSON.stringify(namen));
    const p = await db.get('SELECT short_description FROM projects WHERE id = ?', [pid]);
    ok('und der Text ist unveraendert', p.short_description === SATZ, p.short_description);
  }

  console.log('\n══ Ein Interessent kommt nicht heran ══');
  {
    const mia = await kaeufer('pruef.schwaerzen.fremd@pruefstand.invalid', { vorname: 'Mia', nachname: 'Fremd' });
    const t = alsNutzer(mia);
    const a = await ruf('/api/admin/berichte/klarnamen/schwaerzen', {
      token: t, methode: 'POST',
      koerper: { project_id: pid, tabelle: 'projects', quelle_id: pid, spalte: 'short_description', treffer: 'x', ersatz: 'y' } });
    ok('das Schwaerzen ist gesperrt', a.status === 403, String(a.status));
    const b = await ruf('/api/admin/berichte/klarnamen/protokoll', { token: t });
    ok('das Protokoll ist gesperrt', b.status === 403, String(b.status));
  }

  console.log('\n══ Die Oberflaeche bietet es an ══');
  {
    const quelle = require('fs').readFileSync(`${__dirname}/../../../client/src/pages/Admin.jsx`, 'utf8');
    ok('Feld und zwei Knoepfe je Fundstelle', /Schwärzen\s*</.test(quelle) && /Gewollt\s*</.test(quelle));
    ok('der Vorschlag steht im Feld', /f\.vorschlag/.test(quelle));
    ok('das Protokoll mit Ruecknahme ist da', /Protokoll der Schwärzungen/.test(quelle) && /schwaerzungZurueck/.test(quelle));
    ok('und der Hinweis auf die Beugung', /Beugung/.test(quelle));
  }

  schluss();
})().catch((e) => { console.error('ABBRUCH:', e.message, '\n', (e.stack || '').split('\n').slice(0, 5).join('\n')); process.exit(1); });
