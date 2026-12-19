// ─────────────────────────────────────────────────────────────────────────────
// Der Buchstabenfilter im CRM (v0.559)
//
// Gemeldet, woertlich: „Ich möchte etliche Namen mit N haben, aber es kommt
// keiner. Auch bei anderen Buchstaben."
//
// Der Grund war nicht der Filter, sondern das, worauf er angewandt wurde: Die
// Liste kam mit LIMIT 500, sortiert nach Nachnamen. Von 3192 Kontakten
// erreichten also die ersten 500 den Browser, und das reicht etwa bis D. Der
// Filter suchte danach in einer Liste, in der es N gar nicht geben konnte, und
// meldete wahrheitsgemaess null Treffer.
//
// Ein Filter ueber einem abgeschnittenen Bestand ist kein Filter, sondern eine
// Falle: Er antwortet ohne zu zoegern und liegt falsch. Geprueft wird deshalb
// genau dieser Fall, mit mehr Kontakten als die Grenze zulaesst.
// ─────────────────────────────────────────────────────────────────────────────

const { hochfahren, zaehler } = require('./lauf');

const PORT = 5632;

(async () => {
  const { db, ruf, alsNutzer } = await hochfahren({ port: PORT });
  const { ok, schluss } = zaehler();

  const admin = await db.get("SELECT * FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1");
  const tAdmin = alsNutzer(admin);

  // Genug Kontakte, damit die Grenze von 500 wirklich greift, und zwar mit
  // Nachnamen, die alphabetisch weit vor „N" liegen.
  const marke = Date.now();
  const werte = [];
  for (let i = 0; i < 520; i++) {
    werte.push(`(1, 'Anton', 'Aaberg${String(i).padStart(4, '0')}', 'a${i}.${marke}@pruefstand.invalid')`);
  }
  await db.run(
    `INSERT INTO crm_contacts (tenant_id, first_name, last_name, email) VALUES ${werte.join(',')}`);
  await db.run(
    `INSERT INTO crm_contacts (tenant_id, first_name, last_name, email)
     VALUES (1, 'Dirk', 'Nopens${marke}', 'n1.${marke}@pruefstand.invalid'),
            (1, 'Nora', 'Neumann${marke}', 'n2.${marke}@pruefstand.invalid'),
            (1, 'Olaf', 'Zachert${marke}', 'z1.${marke}@pruefstand.invalid')`);

  console.log('\n══ Der gemeldete Fall ══');
  {
    const ohne = await ruf('/api/crm/contacts', { token: tAdmin });
    const nOhne = (ohne.daten || []).filter((k) => /^n/i.test(k.last_name || '')).length;
    ok('ohne Buchstabe greift die Grenze, und N ist nicht dabei',
      (ohne.daten || []).length === 500 && nOhne === 0, `${(ohne.daten || []).length} Zeilen, ${nOhne} mit N`);

    const mit = await ruf('/api/crm/contacts?letter=N', { token: tAdmin });
    const namen = (mit.daten || []).map((k) => k.last_name);
    ok('mit Buchstabe kommen sie an', namen.some((n) => /^Nopens/.test(n || '')), JSON.stringify(namen.slice(0, 5)));
    ok('und zwar alle', namen.filter((n) => /^N/i.test(n || '')).length >= 2, String(namen.length));
    ok('nichts Fremdes ist dabei',
      namen.every((n) => /^n/i.test(n || '')), JSON.stringify(namen.filter((n) => !/^n/i.test(n || '')).slice(0, 3)));
  }

  console.log('\n══ Andere Buchstaben, und die Zaehlung ══');
  {
    let r = await ruf('/api/crm/contacts?letter=Z', { token: tAdmin });
    ok('Z findet den Zachert', (r.daten || []).some((k) => /^Zachert/.test(k.last_name || '')), '');

    r = await ruf('/api/crm/contacts?letter=A', { token: tAdmin });
    ok('A bleibt an der Grenze stehen', (r.daten || []).length === 500, String((r.daten || []).length));
    ok('und sagt, wie viele es wirklich sind',
      r.json && r.json.meta && r.json.meta.gesamt > 500, JSON.stringify(r.json && r.json.meta));

    // Q war als „liefert nichts" gedacht. Im Pruefstand gibt es Quentin und
    // andere, also prueft die Zeile das Richtigere: Was kommt, faengt mit Q an.
    r = await ruf('/api/crm/contacts?letter=Q', { token: tAdmin });
    ok('ein seltener Buchstabe liefert nur seine eigenen Namen',
      (r.daten || []).every((k) => /^q/i.test(k.last_name || k.first_name || '')),
      JSON.stringify((r.daten || []).map((k) => k.last_name).slice(0, 4)));
  }

  console.log('\n══ Was der Filter nicht tun darf ══');
  {
    let r = await ruf("/api/crm/contacts?letter=N' OR '1'='1", { token: tAdmin });
    ok('eine Einschleusung im Buchstaben laeuft ins Leere',
      r.status === 200 && (r.daten || []).every((k) => /^n/i.test(k.last_name || '')),
      `${r.status}, ${(r.daten || []).length} Zeilen`);

    r = await ruf('/api/crm/contacts?letter=%23', { token: tAdmin });
    ok('die Raute liefert eine Antwort, keine Fehlermeldung', r.status === 200, String(r.status));
  }

  await db.run(`DELETE FROM crm_contacts WHERE email LIKE ?`, [`%${marke}@pruefstand.invalid`]);
  await schluss();
})().catch((e) => { console.error(e); process.exit(1); });
