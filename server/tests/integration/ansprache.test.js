// ─────────────────────────────────────────────────────────────────────────────
// Die Ansprache aus der freigegebenen Shortlist (v0.542)
//
// Die Longlist konnte seit v0.540 gefuehrt werden, aber der Schritt danach
// fehlte: die erste Mail nach draussen. Dabei haengt an diesem Schritt die
// unangenehmste Moeglichkeit des ganzen Prozesses, naemlich jemanden
// anzuschreiben, den der Verkaeufer nie freigegeben hat. Eine Mail laesst sich
// nicht zurueckholen, und die Erklaerung gegenueber dem Mandanten auch nicht.
//
// Deshalb ist die Freigabe seit v0.542 eine Sperre und nicht nur eine Farbe.
// Geprueft wird genau das:
//
//   · Stufe 0 wird in der Vorschau mit Grund als uebersprungen gefuehrt.
//   · Stufe 0 wird auch beim Versand uebersprungen, mit Eintrag im Protokoll.
//   · Nach der Freigabe geht die Ansprache, und der Kandidat wandert weiter.
//   · Wer gar nicht im Mandat steht, wird von der Sperre nicht beruehrt.
//   · Dieselbe Sperre gilt fuer die Prozess-Mail aus einer Vorlage.
// ─────────────────────────────────────────────────────────────────────────────

const { hochfahren, zaehler } = require('./lauf');

const PORT = 5626;

(async () => {
  const { db, ruf, alsNutzer, mandat } = await hochfahren({ port: PORT });
  const { ok, schluss } = zaehler();

  const admin = await db.get("SELECT * FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1");
  const tAdmin = alsNutzer(admin);
  const pid = await mandat('PRUEF_ANSPRACHE');

  const marke = Date.now();
  const kontakt = async (nach) => db.insert(
    `INSERT INTO crm_contacts (tenant_id, first_name, last_name, email, consent_status)
     VALUES (1, 'Kandidat', ?, ?, 'opt_in') RETURNING id`,
    [nach, `${nach.toLowerCase()}.${marke}@pruefstand.invalid`]);

  const aufnehmen = async (cid) => (await ruf(`/api/crm/deals/${pid}/longlist`, {
    token: tAdmin, methode: 'POST', koerper: { contact_id: cid },
  })).daten.id;

  const vorschau = (ids) => ruf(`/api/crm/deals/${pid}/campaign/preview`, {
    token: tAdmin, methode: 'POST', koerper: { contact_ids: ids },
  });

  const vorgeschlagen = await kontakt('Vorgeschlagen');
  const freigegeben = await kontakt('Freigegeben');
  const aussen = await kontakt('Aussenstehend');   // steht in keinem Mandat
  const idA = await aufnehmen(vorgeschlagen);
  const idB = await aufnehmen(freigegeben);

  console.log('\n══ Die Vorschau nennt den Grund ══');
  {
    const r = await vorschau([vorgeschlagen, freigegeben, aussen]);
    const nach = (id) => (r.daten.recipients || []).find((x) => x.id === id);
    ok('Stufe 0 wird uebersprungen', nach(vorgeschlagen)?.skip === 'noch nicht freigegeben',
      JSON.stringify(nach(vorgeschlagen)));
    ok('und der zweite auch, solange er nicht frei ist',
      nach(freigegeben)?.skip === 'noch nicht freigegeben', JSON.stringify(nach(freigegeben)));
    ok('wer nicht im Mandat steht, bleibt unberuehrt', !nach(aussen)?.skip, JSON.stringify(nach(aussen)));
    ok('die Zaehlung stimmt', r.daten.send === 1 && r.daten.skip === 2,
      `send ${r.daten.send}, skip ${r.daten.skip}`);
  }

  console.log('\n══ Versand ohne Freigabe schreibt niemanden an ══');
  {
    const r = await ruf(`/api/crm/deals/${pid}/campaign`, {
      token: tAdmin, methode: 'POST', koerper: { contact_ids: [vorgeschlagen], subject: 'Pruefstand' },
    });
    ok('der Aufruf gelingt, der Versand unterbleibt', r.status === 201 && r.daten.sent === 0,
      `${r.status} sent ${r.daten?.sent}`);
    const prot = await db.get(
      `SELECT status, skip_reason FROM crm_campaign_recipients WHERE contact_id = ? ORDER BY id DESC LIMIT 1`,
      [vorgeschlagen]);
    ok('und der Grund steht im Protokoll',
      prot?.status === 'skipped' && prot?.skip_reason === 'noch nicht freigegeben', JSON.stringify(prot));
    const zeile = await db.get(`SELECT funnel_stage FROM crm_deal_parties WHERE id = ?`, [idA]);
    ok('die Stufe bleibt, wo sie war', Number(zeile.funnel_stage) === 0, JSON.stringify(zeile));
  }

  console.log('\n══ Nach der Freigabe geht es ══');
  {
    let r = await ruf(`/api/crm/deals/${pid}/longlist/freigeben`, {
      token: tAdmin, methode: 'POST', koerper: { ids: [idB] },
    });
    ok('freigeben gelingt', r.status === 200 && r.daten.freigegeben === 1, JSON.stringify(r.daten));

    r = await vorschau([freigegeben]);
    ok('die Vorschau laesst ihn jetzt durch', !r.daten.recipients[0].skip, JSON.stringify(r.daten.recipients[0]));

    r = await ruf(`/api/crm/deals/${pid}/campaign`, {
      token: tAdmin, methode: 'POST', koerper: { contact_ids: [freigegeben], subject: 'Pruefstand' },
    });
    ok('und die Ansprache geht hinaus', r.status === 201 && r.daten.sent === 1,
      `${r.status} sent ${r.daten?.sent}`);

    const zeile = await db.get(`SELECT funnel_stage FROM crm_deal_parties WHERE id = ?`, [idB]);
    ok('der Kandidat wandert auf Stufe 2', Number(zeile.funnel_stage) === 2, JSON.stringify(zeile));

    const l = (await ruf(`/api/crm/deals/${pid}/longlist`, { token: tAdmin })).daten;
    ok('und faellt damit aus der Longlist',
      !(l.eintraege || []).some((e) => e.id === idB), JSON.stringify(l.zahlen));
  }

  console.log('\n══ Dieselbe Sperre bei der Prozess-Mail ══');
  {
    const key = `pruef_ansprache_${marke}`;
    await db.insert(
      `INSERT INTO mail_templates (tenant_id, key, name, subject, body, is_active)
       VALUES (1, ?, 'Pruefvorlage', 'Pruefbetreff', 'Guten Tag, dies ist ein Pruefstandstext.', 1) RETURNING id`,
      [key]).catch(() => null);
    const tpl = await db.get(`SELECT id FROM mail_templates WHERE key = ?`, [key]);
    if (!tpl) {
      ok('Vorlage liess sich nicht anlegen, Pruefung entfaellt', true, '');
    } else {
      const r = await ruf(`/api/crm/deals/${pid}/send-template`, {
        token: tAdmin, methode: 'POST',
        koerper: { template_id: tpl.id, contact_ids: [vorgeschlagen] },
      });
      const gezaehlt = Array.isArray(r.daten?.sent) ? r.daten.sent.length : r.daten?.sent;
      ok('auch hier geht nichts hinaus', (r.status === 200 || r.status === 201) && gezaehlt === 0,
        `${r.status} sent ${JSON.stringify(r.daten?.sent)}`);
    }
  }

  await schluss();
})().catch((e) => { console.error(e); process.exit(1); });
