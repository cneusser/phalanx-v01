// ─────────────────────────────────────────────────────────────────────────────
// Nachfassen aus dem Bericht heraus (v0.517)
//
// Anlass, wörtlich: „Wie bekomme ich jetzt eine Aktion dahinter? Die Kontakte
// sollten angeschrieben werden."
//
// Zwei Dinge sind hier wichtiger als die Frage, ob ein Entwurf herauskommt:
//
//   1. Wer der Ansprache widersprochen hat, bekommt gar keinen Entwurf. Nicht
//      „Entwurf schreiben und beim Senden merken": Wenn der Text erst einmal
//      dasteht, findet sich immer jemand, der ihn trotzdem abschickt.
//   2. Die Strecke zum Versand bleibt die bestehende im CRM. Ein zweiter Weg
//      wäre ein zweiter Ort, an dem Einwilligung oder Historie fehlen.
//
// Und der Ton: Jeder Entwurf lässt ein Nein leicht. Wer nach Monaten nicht
// geantwortet hat, soll absagen dürfen, ohne sich rechtfertigen zu müssen,
// sonst wird die Liste nie kürzer.
// ─────────────────────────────────────────────────────────────────────────────

const { hochfahren, zaehler } = require('./lauf');

const PORT = 5613;
const vorTagen = (n) => new Date(Date.now() - n * 86400000).toISOString();

(async () => {
  const { db, ruf, alsNutzer, mandat, kaeufer } = await hochfahren({ port: PORT });
  const { ok, schluss } = zaehler();

  const admin = await db.get("SELECT * FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1");
  const tAdmin = alsNutzer(admin);
  const pid = await mandat('PRUEF_NACHFASSEN');

  async function partei(email, { vorname, nachname, stufe, consent = 'opt_in', status = 'active' }) {
    const u = await kaeufer(email, { vorname, nachname });
    await db.run('DELETE FROM crm_contacts WHERE lower(email) = lower(?)', [email]).catch(() => {});
    const kid = await db.insert(
      `INSERT INTO crm_contacts (tenant_id, first_name, last_name, email, user_id, consent_status, contact_status)
       VALUES (1, ?, ?, ?, ?, ?, ?) RETURNING id`, [vorname, nachname, email, u.id, consent, status]);
    await db.run(
      `INSERT INTO crm_deal_parties (tenant_id, project_id, contact_id, party_role, funnel_stage,
                                     party_status, stage_changed_at, created_at)
       VALUES (1, ?, ?, 'buyer', ?, 'open', ?, ?)`, [pid, kid, stufe, vorTagen(100), vorTagen(110)]);
    return { kid, uid: u.id };
  }

  const ansprache = await partei('pruef.nf.ansprache@pruefstand.invalid', { vorname: 'Anna', nachname: 'Ansprache', stufe: 2 });
  const datenraum = await partei('pruef.nf.datenraum@pruefstand.invalid', { vorname: 'Dirk', nachname: 'Datenraum', stufe: 4 });
  const weg = await partei('pruef.nf.weg@pruefstand.invalid', { vorname: 'Wanda', nachname: 'Widerspruch', stufe: 2, consent: 'opt_out' });

  const hol = (kid) => ruf(`/api/admin/berichte/was-haengt/entwurf?project_id=${pid}&contact_id=${kid}`, { token: tAdmin });

  console.log('\n══ Der Entwurf passt zur Stufe ══');
  {
    const r = await hol(ansprache.kid);
    ok('der Entwurf kommt', r.status === 200, `${r.status} ${(r.text || '').slice(0, 140)}`);
    ok('mit dem Mandat im Betreff', /PRUEF_NACHFASSEN/.test(r.daten.betreff), r.daten.betreff);
    ok('die Stufe steht dabei', r.daten.stufe_name === 'Ansprache', String(r.daten.stufe_name));
    ok('und der Text fragt nach dem Interesse', /Suchprofil/.test(r.daten.text), r.daten.text.slice(0, 80));
    ok('ein Nein wird leicht gemacht', /absagende|erledigt|aussen vor/.test(r.daten.text));

    const d = await hol(datenraum.kid);
    ok('auf der Datenraum-Stufe ein anderer Text', /Eindruck/.test(d.daten.betreff), d.daten.betreff);
    ok('und die Stufe stimmt', d.daten.stufe_name === 'Datenraum-Zugang', String(d.daten.stufe_name));
    ok('die beiden Texte sind nicht derselbe', d.daten.text !== r.daten.text);
  }

  console.log('\n══ Die Dauer steht nicht im Text, aber daneben ══');
  {
    const r = await hol(ansprache.kid);
    ok('der Hinweis nennt die Tage', /Ohne Bewegung seit \d+ Tagen/.test(r.daten.hinweis), r.daten.hinweis);
    ok('der Text selbst nennt keine Zahl', !/\d+ Tagen/.test(r.daten.text), r.daten.text.slice(0, 100));
  }

  console.log('\n══ Wer widersprochen hat, bekommt keinen Entwurf ══');
  {
    const r = await hol(weg.kid);
    ok('die Antwort kommt trotzdem', r.status === 200, String(r.status));
    ok('aber als nicht erlaubt', r.daten.erlaubt === false, JSON.stringify(r.daten.erlaubt));
    ok('mit einer Begruendung', /widersprochen/.test(r.daten.grund || ''), String(r.daten.grund));

    // Und der Versand selbst bleibt gesperrt, auch wenn jemand den Entwurf umgeht.
    const s = await ruf(`/api/crm/contacts/${weg.kid}/send-message`, {
      token: tAdmin, methode: 'POST', koerper: { subject: 'Test', body: 'Ein Versuch.', project_id: pid } });
    ok('der Versand wird abgewiesen', s.status === 400, String(s.status));
    ok('mit demselben Grund', /widersprochen/.test((s.json || {}).error || ''), String((s.json || {}).error));
  }

  console.log('\n══ Ein unbekannter Vorgang liefert nichts ══');
  {
    const r = await ruf(`/api/admin/berichte/was-haengt/entwurf?project_id=${pid}&contact_id=999999`, { token: tAdmin });
    ok('abgewiesen', r.status === 404, String(r.status));
    const ohne = await ruf('/api/admin/berichte/was-haengt/entwurf', { token: tAdmin });
    ok('ohne Angaben ebenfalls', ohne.status === 400, String(ohne.status));
  }

  console.log('\n══ Der Bericht selbst wird nicht vom Entwurf verdeckt ══');
  {
    const r = await ruf('/api/admin/berichte/was-haengt?tage=21', { token: tAdmin });
    ok('der Bericht laeuft weiter', r.status === 200, String(r.status));
    ok('und ist kein Entwurf', Array.isArray((r.daten || {}).mandate), JSON.stringify(Object.keys(r.daten || {})));
  }

  console.log('\n══ Ein Interessent kommt nicht heran ══');
  {
    const mia = await kaeufer('pruef.nf.fremd@pruefstand.invalid', { vorname: 'Mia', nachname: 'Fremd' });
    const t = alsNutzer(mia);
    const r = await ruf(`/api/admin/berichte/was-haengt/entwurf?project_id=${pid}&contact_id=${ansprache.kid}`, { token: t });
    ok('der Entwurf ist gesperrt', r.status === 403, String(r.status));
  }

  console.log('\n══ Die Oberflaeche bietet es an ══');
  {
    const quelle = require('fs').readFileSync(`${__dirname}/../../../client/src/pages/Admin.jsx`, 'utf8');
    ok('je Zeile ein Knopf', /Nachfassen\s*</.test(quelle));
    ok('der Entwurf ist aenderbar', /setEntwurf\(\(s\) => \(\{ \.\.\.s, betreff/.test(quelle));
    ok('versendet wird ueber die bestehende Strecke', /crm\/contacts\/\$\{entwurf\.contact_id\}\/send-message/.test(quelle));
    ok('ohne Einwilligung kein Sendeknopf', /entwurf\.erlaubt \?/.test(quelle) || /!entwurf\.erlaubt \?/.test(quelle));
  }

  schluss();
})().catch((e) => { console.error('ABBRUCH:', e.message, '\n', (e.stack || '').split('\n').slice(0, 5).join('\n')); process.exit(1); });
