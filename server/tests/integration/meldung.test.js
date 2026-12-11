// ─────────────────────────────────────────────────────────────────────────────
// Kontakte nach oben melden (v0.537)
//
// Anlass, wörtlich: „Ein Kontakt, der in CapitalMatch entsteht, kommt in
// Phalanx OS nie an." Nachgeprüft an Maja Markovic: hier angelegt, oben null
// Treffer. Der Weg nach oben war als Statusmeldung gedacht und wurde nur
// betreten, wenn jemand ein Plattformkonto bekam.
//
// Geprüft wird das, was dabei schiefgehen kann, und das ist nicht das Senden:
//
//   · Die Schwelle. Wer ohne Anschrift nach oben geht, steht dort für immer
//     als Karteileiche, denn löschen kann ihn von hier niemand.
//   · Die Dopplung. Derselbe Kontakt darf nicht zweimal im Korb liegen.
//   · Der Inhalt. Die Meldung darf kein Feld tragen, das die Gegenstelle nicht
//     kennt, und nie den Käufertyp: der gehört in die Standmeldung.
//   · Die Wiederholbarkeit. Ein zweiter Nachlauf darf nichts Neues finden.
//   · Der Trockenlauf. Er verspricht, nichts zu schreiben.
// ─────────────────────────────────────────────────────────────────────────────

const { hochfahren, zaehler } = require('./lauf');

const PORT = 5622;

(async () => {
  const { db, ruf, alsNutzer } = await hochfahren({ port: PORT });
  const { ok, schluss } = zaehler();
  const pool = require(`${__dirname}/../../sync/phalanxpool`);
  const { pruefe, meldefaehig } = require(`${__dirname}/../../sync/meldefaehig`);

  const admin = await db.get("SELECT * FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1");
  const tAdmin = alsNutzer(admin);

  console.log('\n══ Die Schwelle ══');
  {
    ok('mit Adresse ja', meldefaehig({ last_name: 'Markovic', email: 'maja@example.invalid' }));
    ok('mit Nachname und Firma ja', meldefaehig({ last_name: 'Markovic', firma: 'Markovic Capital' }));
    ok('mit Pool-Adresse ja', meldefaehig({ last_name: 'Markovic', pool_email: 'maja@pool.invalid' }));
    ok('ohne beides nein', !meldefaehig({ last_name: 'Markovic' }));
    ok('und der Grund steht dabei', pruefe({ last_name: 'Markovic' }).grund === 'ohne Anschrift',
      pruefe({ last_name: 'Markovic' }).grund);
    ok('ohne Nachnamen nie', !meldefaehig({ first_name: 'Maja', email: 'maja@example.invalid' }));
    ok('anonymisiert nie', !meldefaehig({ last_name: 'Markovic', email: 'a@b.invalid', anonymized_at: new Date() }));
    for (const p of ['k. A.', 'K.A.', 'unbekannt', 'Test', 'Mustermann', 'XXX'])
      ok(`Platzhalter „${p}" nie`, !meldefaehig({ last_name: p, email: 'a@b.invalid' }), p);
    ok('ein echter Name, der wie ein Platzhalter aussieht, geht durch',
      meldefaehig({ last_name: 'Natzke', email: 'a@b.invalid' }));
  }

  // Eine Person wie die aus dem Befund: angelegt über die Oberfläche, ohne
  // Plattformkonto, ohne Registrierung.
  async function anlegen(koerper) {
    const r = await ruf('/api/crm/contacts', { token: tAdmin, methode: 'POST', koerper });
    return r.daten && r.daten.id;
  }
  const imKorb = async (id, art = 'kontakt') => db.all(
    'SELECT * FROM phalanx_pool_outbox WHERE contact_id = ? AND art = ?', [id, art]).catch(() => []);

  console.log('\n══ Anlegen meldet, ohne Plattformkonto ══');
  let maja;
  {
    maja = await anlegen({ first_name: 'Maja', last_name: 'Markovic', email: `maja.${Date.now()}@pruefstand.invalid`, buyer_type: 'financial' });
    ok('der Kontakt entsteht', !!maja, String(maja));
    const korb = await imKorb(maja);
    ok('und liegt im Ausgangskorb', korb.length === 1, JSON.stringify(korb.map((k) => k.art)));
    ok('als Kontaktmeldung, nicht als Stand', korb[0] && korb[0].art === 'kontakt');
    ok('mit der Herkunftskennung', korb[0] && korb[0].source_id === `crm-${maja}`, korb[0] && korb[0].source_id);
  }

  console.log('\n══ Zweimal dasselbe ergibt einen Eintrag ══');
  {
    await pool.enqueueWriteback(maja, 'kontakt');
    await pool.enqueueWriteback(maja, 'kontakt');
    const korb = await imKorb(maja);
    ok('immer noch eine Zeile', korb.length === 1, String(korb.length));
  }

  console.log('\n══ Ohne Anschrift wird nicht gemeldet ══');
  {
    const leer = await anlegen({ first_name: 'Ohne', last_name: 'Anschrift' });
    ok('der Kontakt entsteht trotzdem', !!leer, String(leer));
    ok('aber nichts im Korb', (await imKorb(leer)).length === 0);

    // Sobald eine Firma dazukommt, ist die Schwelle genommen.
    const firma = await db.insert(
      "INSERT INTO crm_companies (tenant_id, name) VALUES (1, ?) RETURNING id", [`Pruef Firma ${Date.now()}`]);
    const zu = await ruf(`/api/crm/companies/${firma}/contacts`, {
      token: tAdmin, methode: 'POST', koerper: { contact_id: leer },
    });
    ok('die Zuordnung laeuft', [200, 201].includes(zu.status), String(zu.status));
    ok('und jetzt liegt er im Korb', (await imKorb(leer)).length === 1);
  }

  console.log('\n══ Ein Platzhalter bleibt hier ══');
  {
    const p = await anlegen({ first_name: 'Herr', last_name: 'k. A.', email: `ka.${Date.now()}@pruefstand.invalid` });
    ok('nichts im Korb', (await imKorb(p)).length === 0);
  }

  console.log('\n══ Geaendert wird nur gemeldet, was drueben ankommt ══');
  {
    const u = await anlegen({ first_name: 'Udo', last_name: 'Umbau', email: `udo.${Date.now()}@pruefstand.invalid` });
    await db.run("UPDATE phalanx_pool_outbox SET status = 'done' WHERE contact_id = ?", [u]);

    await ruf(`/api/crm/contacts/${u}`, { token: tAdmin, methode: 'PUT', koerper: { notes: 'Eine interne Notiz' } });
    let korb = await imKorb(u);
    ok('eine Notiz bewegt nichts', korb[0] && korb[0].status === 'done', korb[0] && korb[0].status);

    await ruf(`/api/crm/contacts/${u}`, { token: tAdmin, methode: 'PUT', koerper: { last_name: 'Umbau-Neu' } });
    korb = await imKorb(u);
    ok('ein neuer Nachname schon', korb[0] && korb[0].status === 'pending', korb[0] && korb[0].status);
  }

  console.log('\n══ Was hinausgeht ══');
  {
    const k = await db.get('SELECT * FROM crm_contacts WHERE id = ?', [maja]);
    const koerper = pool.buildWritebackBody(k, null, { id: 7, name: 'Markovic Capital' });
    const ERLAUBT = new Set(['source_id', 'salutation', 'first_name', 'last_name', 'email', 'email_label',
      'phone', 'phone_label', 'title', 'background', 'company']);
    const fremd = Object.keys(koerper).filter((s) => !ERLAUBT.has(s));
    ok('kein Feld, das die Gegenstelle nicht kennt', fremd.length === 0, fremd.join(', '));
    ok('die Herkunftskennung ist Pflicht und gesetzt', koerper.source_id === `crm-${maja}`);
    ok('die Firma traegt ihre eigene Kennung', koerper.company && koerper.company.source_id === 'crmco-7');
    const alles = JSON.stringify(koerper);
    ok('nie der Kaeufertyp', !/financial|buyer_type/i.test(alles), alles.slice(0, 160));
    ok('und keine Notiz', !/background/.test(Object.keys(koerper).join(',')) || !koerper.background);
  }

  console.log('\n══ Trockenlauf und Nachlauf ══');
  {
    // Der Korb ist in dieser Wegwerf-Datenbank nach dem vorigen Lauf noch
    // gefuellt. Fuer eine ehrliche Zaehlung wird er hier geleert; in der
    // Produktion raeumt ihn niemand, dort leert ihn der Versand.
    await db.run("DELETE FROM phalanx_pool_outbox WHERE art = 'kontakt'").catch(() => {});
    const vorher = await db.get("SELECT COUNT(*)::int AS n FROM phalanx_pool_outbox WHERE status='pending'");
    const t = await ruf('/api/admin/phalanx/nachlauf', { token: tAdmin, methode: 'POST', koerper: { trocken: true } });
    ok('der Trockenlauf laeuft', t.status === 200, String(t.status));
    ok('und nennt die vier Zahlen',
      t.daten.zahlen && ['meldefaehig', 'ohne_anschrift', 'schon_verknuepft', 'anonymisiert'].every((s) => typeof t.daten.zahlen[s] === 'number'),
      JSON.stringify(t.daten.zahlen));
    const nachher = await db.get("SELECT COUNT(*)::int AS n FROM phalanx_pool_outbox WHERE status='pending'");
    ok('er schreibt nichts in den Korb', nachher.n === vorher.n, `${vorher.n} zu ${nachher.n}`);
    ok('aber er steht im Protokoll',
      (t.daten.protokoll || []).some((l) => l.art === 'trocken'), JSON.stringify((t.daten.protokoll || []).map((l) => l.art)));

    // Der Lauf arbeitet in Rationen. „Wiederholbar" heisst deshalb nicht, dass
    // der zweite Lauf nichts findet, solange ein Rest offen ist, sondern dass
    // er niemanden zweimal nimmt. Also so lange laufen, bis nichts mehr kommt.
    const n1 = await ruf('/api/admin/phalanx/nachlauf', { token: tAdmin, methode: 'POST', koerper: { trocken: false, ration: 200 } });
    ok('der Nachlauf laeuft', n1.status === 200, `${n1.status} ${(n1.text || '').slice(0, 120)}`);
    ok('und meldet die erste Ration', n1.daten.gemeldet > 0, String(n1.daten.gemeldet));
    let summe = n1.daten.gemeldet;
    let letzter = n1;
    for (let i = 0; i < 25 && letzter.daten.gemeldet > 0; i++) {
      letzter = await ruf('/api/admin/phalanx/nachlauf', { token: tAdmin, methode: 'POST', koerper: { trocken: false, ration: 200 } });
      summe += letzter.daten.gemeldet;
    }
    ok('irgendwann ist der Bestand durch', letzter.daten.gemeldet === 0, String(letzter.daten.gemeldet));
    const doppelt = await db.get(
      `SELECT COUNT(*)::int AS n FROM (
         SELECT contact_id FROM phalanx_pool_outbox WHERE art = 'kontakt'
          GROUP BY contact_id HAVING COUNT(*) > 1) x`);
    ok('und niemand liegt zweimal im Korb', doppelt.n === 0, String(doppelt.n));
    const korbJetzt = await db.get("SELECT COUNT(*)::int AS n FROM phalanx_pool_outbox WHERE art='kontakt' AND status='pending'");
    ok('die Summe der Laeufe steht im Korb', korbJetzt.n >= summe, `${summe} gemeldet, ${korbJetzt.n} im Korb`);
  }

  console.log('\n══ Was nicht gebaut wurde ══');
  {
    const quelle = require('fs').readFileSync(`${__dirname}/../../sync/phalanxpool.js`, 'utf8');
    ok('es gibt keinen Weg, drueben zu loeschen', !/method:\s*'DELETE'/.test(quelle));
    // Zusammengeführt wird drüben von Hand. Hier darf nichts stehen, das zwei
    // Kontakte zu einem macht; Tags zusammenzuführen ist etwas anderes und
    // betrifft nur die eigene Seite.
    ok('und keinen, der zwei Kontakte zu einem macht',
      !/merge(Contacts|Kontakte)|zusammenfuehren\(|DELETE FROM crm_contacts/i.test(quelle));
    const client = require('fs').readFileSync(`${__dirname}/../../sync/phalanxpool.js`, 'utf8');
    ok('nach oben gehen nur zwei Arten von Meldung',
      (client.match(/method: 'PUT'/g) || []).length === 2, String((client.match(/method: 'PUT'/g) || []).length));
  }

  console.log('\n══ Faellt die Gegenstelle aus, bleibt der Vorgang unberuehrt ══');
  {
    // Ohne Zugangsdaten sendet der Korb nicht; die Zeile bleibt liegen.
    const r = await pool.drainOutbox(5);
    ok('das Leeren bricht nicht ab', r && typeof r.sent === 'number', JSON.stringify(r));
    const korb = await imKorb(maja);
    // Der Nachlauf hat sie wieder vorgemerkt, der Versand kam nicht durch:
    // genau das soll passieren, wenn das andere Haus nicht da ist.
    ok('und die Meldung liegt weiter im Korb', korb.length === 1 && korb[0].status === 'pending',
      JSON.stringify(korb.map((k) => k.status)));
  }

  schluss();
})().catch((e) => { console.error('ABBRUCH:', e.message, '\n', (e.stack || '').split('\n').slice(0, 5).join('\n')); process.exit(1); });
