// ─────────────────────────────────────────────────────────────────────────────
// Kam das Vertragsexemplar an? (v0.527)
//
// Anlass: Bei einer unterzeichneten Vereinbarung stand die Benachrichtigung im
// Mailprotokoll als nicht zugestellt. Die Frage danach war „bei wem noch?".
//
// Der Bericht muss drei Zustände auseinanderhalten, und der dritte ist der, den
// eine naive Abfrage verschluckt:
//
//   · zugestellt     es gibt einen erfolgreichen Versand
//   · fehlgeschlagen es gibt Versuche, der letzte ist gescheitert
//   · kein_versand   es gibt zu dieser Unterschrift keinen Versuch
//
// Geprüft wird ausserdem, was nicht hineingehört: Mails vor der Unterschrift,
// Mails an eine andere Adresse, Mails zu einem anderen Mandat und Vorgänge, die
// nie online unterzeichnet wurden. Und dass ein später Erfolg einen früheren
// Fehlschlag aufhebt, denn sonst steht die Zeile für immer auf Rot.
// ─────────────────────────────────────────────────────────────────────────────

const { hochfahren, zaehler } = require('./lauf');

const PORT = 5621;
const vorTagen = (n) => new Date(Date.now() - n * 86400000).toISOString();

(async () => {
  const { db, ruf, alsNutzer, mandat, kaeufer } = await hochfahren({ port: PORT });
  const { ok, schluss } = zaehler();

  const admin = await db.get("SELECT * FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1");
  const tAdmin = alsNutzer(admin);
  const pid = await mandat('PRUEFZUSTELL');
  // Der zweite Deckname darf den ersten nicht als Teilwort enthalten, sonst
  // prüft der Fall „Mail zu einem anderen Mandat" nichts: die Zuordnung über
  // den Betreff sucht den Decknamen im Betreff.
  const anderes = await mandat('PRUEFKOLLISION');
  const codename = (await db.get('SELECT codename FROM projects WHERE id = ?', [pid])).codename;
  const codename2 = (await db.get('SELECT codename FROM projects WHERE id = ?', [anderes])).codename;

  // Eine online unterzeichnete Vereinbarung.
  async function unterzeichnet(email, name, tage) {
    const u = await kaeufer(email, { vorname: name, nachname: 'Zustell' });
    await db.run('DELETE FROM nda_requests WHERE project_id = ? AND user_id = ?', [pid, u.id]).catch(() => {});
    await db.run(
      `INSERT INTO nda_requests (tenant_id, project_id, user_id, status, signed_at, online_consent_at, consent_name)
       VALUES (1, ?, ?, 'signed', ?, ?, ?)`,
      [pid, u.id, vorTagen(tage), vorTagen(tage), `${name} Zustell`]);
    return u;
  }

  const mail = async (an, betreff, status, tage, { uid = null, pjid = null, fehler = null } = {}) => db.run(
    `INSERT INTO email_log (tenant_id, to_email, subject, mail_type, user_id, project_id, status, error, created_at)
     VALUES (1, ?, ?, 'process', ?, ?, ?, ?, ?)`,
    [an, betreff, uid, pjid, status, fehler, vorTagen(tage)]);

  const betreff = `Vertraulichkeitsvereinbarung unterzeichnet: ${codename}`;

  // 1. Angekommen, über die Kennungen zugeordnet.
  const gut = await unterzeichnet('pruef.zu.gut@pruefstand.invalid', 'Gerda', 10);
  await mail(gut.email, betreff, 'sent', 10, { uid: gut.id, pjid: pid });

  // 2. Gescheitert, über die Kennungen zugeordnet.
  const schlecht = await unterzeichnet('pruef.zu.schlecht@pruefstand.invalid', 'Siegfried', 9);
  await mail(schlecht.email, betreff, 'failed', 9, { uid: schlecht.id, pjid: pid, fehler: 'Adresse unbekannt' });

  // 3. Kein Versuch verzeichnet.
  const leer = await unterzeichnet('pruef.zu.leer@pruefstand.invalid', 'Leopold', 8);

  // 4. Alter Bestand ohne Kennungen: nur der Betreff trägt die Zuordnung.
  const alt = await unterzeichnet('pruef.zu.alt@pruefstand.invalid', 'Alwine', 7);
  await mail(alt.email, betreff, 'sent', 7);

  // 5. Erst gescheitert, dann angekommen. Muss grün sein.
  const spaeter = await unterzeichnet('pruef.zu.spaeter@pruefstand.invalid', 'Sabine', 6);
  await mail(spaeter.email, betreff, 'failed', 6, { uid: spaeter.id, pjid: pid });
  await mail(spaeter.email, betreff, 'sent', 2, { uid: spaeter.id, pjid: pid });

  // 6. Mails, die nicht zählen dürfen.
  const falsch = await unterzeichnet('pruef.zu.falsch@pruefstand.invalid', 'Fiona', 5);
  await mail(falsch.email, betreff, 'sent', 30);                       // vor der Unterschrift
  await mail('jemand.anders@pruefstand.invalid', betreff, 'sent', 4);  // andere Adresse
  await mail(falsch.email, `Vertraulichkeitsvereinbarung unterzeichnet: ${codename2}`, 'sent', 4);
  await mail(falsch.email, `Datenraum freigeschaltet: ${codename}`, 'sent', 4); // anderer Anlass

  // 7. Nie online unterzeichnet: gehört nicht in den Bericht.
  const extern = await kaeufer('pruef.zu.extern@pruefstand.invalid', { vorname: 'Egon', nachname: 'Extern' });
  await db.run(
    "INSERT INTO nda_requests (tenant_id, project_id, user_id, status, signed_at) VALUES (1, ?, ?, 'signed', now())",
    [pid, extern.id]);

  let zeilen = [];
  const von = (u) => zeilen.find((z) => z.user_id === u.id) || {};

  console.log('\n══ Die drei Zustaende ══');
  {
    const r = await ruf(`/api/admin/berichte/zustellung/${pid}`, { token: tAdmin });
    ok('der Bericht laeuft', r.status === 200, `${r.status} ${(r.text || '').slice(0, 160)}`);
    zeilen = r.daten.zeilen || [];
    ok('angekommen ist angekommen', von(gut).zustellung === 'zugestellt', JSON.stringify(von(gut).zustellung));
    ok('gescheitert ist gescheitert', von(schlecht).zustellung === 'fehlgeschlagen', JSON.stringify(von(schlecht).zustellung));
    ok('der Grund steht dabei', /Adresse unbekannt/.test(von(schlecht).letzter_fehler || ''), String(von(schlecht).letzter_fehler));
    ok('ohne Versuch ist nicht gescheitert', von(leer).zustellung === 'kein_versand', JSON.stringify(von(leer).zustellung));
    ok('und hat keinen Versuch', von(leer).versuche === 0, String(von(leer).versuche));
  }

  console.log('\n══ Alter Bestand ohne Kennungen ══');
  {
    ok('wird ueber den Betreff gefunden', von(alt).zustellung === 'zugestellt', JSON.stringify(von(alt).zustellung));
    ok('und sagt, dass die Zuordnung schwaecher ist', von(alt).zuordnung === 'betreff', String(von(alt).zuordnung));
    ok('bei der Kennung steht das anders', von(gut).zuordnung === 'kennung', String(von(gut).zuordnung));
  }

  console.log('\n══ Ein spaeterer Erfolg hebt den Fehlschlag auf ══');
  {
    ok('zugestellt', von(spaeter).zustellung === 'zugestellt', JSON.stringify(von(spaeter).zustellung));
    ok('die Versuche bleiben gezaehlt', von(spaeter).versuche === 2, String(von(spaeter).versuche));
  }

  console.log('\n══ Was nicht zaehlen darf ══');
  {
    ok('nicht die Mail vor der Unterschrift, nicht die an andere, nicht die zum anderen Mandat, nicht der andere Anlass',
      von(falsch).zustellung === 'kein_versand', `${von(falsch).zustellung}, ${von(falsch).versuche} Versuche`);
    ok('wer nie online unterzeichnet hat, steht nicht drin',
      !zeilen.some((z) => z.user_id === extern.id), JSON.stringify(zeilen.map((z) => z.email)));
  }

  console.log('\n══ Die Zahlen und der Filter ══');
  {
    const r = await ruf(`/api/admin/berichte/zustellung/${pid}`, { token: tAdmin });
    const z = r.daten.zahlen;
    ok('gesamt stimmt', z.gesamt === 6, JSON.stringify(z));
    ok('drei sind angekommen', z.zugestellt === 3, JSON.stringify(z));
    ok('einer ist gescheitert', z.fehlgeschlagen === 1, JSON.stringify(z));
    ok('zwei ohne Versand', z.kein_versand === 2, JSON.stringify(z));
    ok('offen ist die Summe der beiden', z.offen === 3, JSON.stringify(z));

    const nur = await ruf(`/api/admin/berichte/zustellung/${pid}?offen=1`, { token: tAdmin });
    ok('der Filter zeigt nur die offenen', (nur.daten.zeilen || []).length === 3, String((nur.daten.zeilen || []).length));
    ok('und keine zugestellte darunter',
      !(nur.daten.zeilen || []).some((x) => x.zustellung === 'zugestellt'), JSON.stringify((nur.daten.zeilen || []).map((x) => x.zustellung)));
  }

  console.log('\n══ Ohne Mandat alle Mandate, und nur fuer die Verwaltung ══');
  {
    const alle = await ruf('/api/admin/berichte/zustellung', { token: tAdmin });
    ok('ueber alle Mandate laeuft es auch', alle.status === 200 && alle.daten.zahlen.gesamt >= 6,
      `${alle.status} ${JSON.stringify(alle.daten && alle.daten.zahlen)}`);
    const b = await ruf(`/api/admin/berichte/zustellung/${pid}`, { token: alsNutzer(gut) });
    ok('ein Interessent kommt nicht heran', b.status === 403, String(b.status));
  }

  console.log('\n══ Die Oberflaeche nennt den Unterschied und die Aktion ══');
  {
    const quelle = require('fs').readFileSync(`${__dirname}/../../../client/src/pages/Admin.jsx`, 'utf8');
    ok('die Karte ist da', /Haben alle ihr Vertragsexemplar/.test(quelle));
    ok('der Knopf ist da', /Erneut zustellen\s*</.test(quelle) || /Erneut zustellen'/.test(quelle) || /Erneut zustellen/.test(quelle));
    ok('der Unterschied steht daneben', /nicht dasselbe wie/.test(quelle));
    ok('und dass die Vereinbarung wirksam bleibt', /bleibt in beiden Faellen wirksam|bleibt in beiden Fällen wirksam/.test(quelle));
  }

  // Die Zuordnung des echten Versands: beim Unterzeichnen werden Kennungen
  // mitgeschrieben, damit der Bericht nicht auf den Betreff angewiesen ist.
  console.log('\n══ Der Versand beim Unterzeichnen traegt die Kennungen ══');
  {
    const quelle = require('fs').readFileSync(`${__dirname}/../../routes/ndas.js`, 'utf8');
    const stellen = (quelle.match(/meta: \{ type: 'nda'/g) || []).length;
    ok('mindestens drei Stellen schreiben sie mit', stellen >= 3, String(stellen));
  }

  schluss();
})().catch((e) => { console.error('ABBRUCH:', e.message, '\n', (e.stack || '').split('\n').slice(0, 5).join('\n')); process.exit(1); });
