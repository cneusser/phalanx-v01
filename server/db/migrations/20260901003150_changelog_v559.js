/** Changelog v0.559 (Buchstabenfilter und der Weg in den Datenraum). */
const ENTRY = {
  version: 'v0.559', released_on: '2026-12-19',
  title: 'Ein Filter über einem abgeschnittenen Bestand ist eine Falle',
  items: [
    'Gemeldet, woertlich: „Ich moechte etliche Namen mit N haben, aber es kommt keiner. Auch bei anderen Buchstaben."',
    'Der Fehler lag nicht im Filter, sondern in dem, worauf er angewandt wurde: Die Kontaktliste kam mit einer Grenze von 500, sortiert nach Nachnamen. Von 3192 Kontakten erreichten also die ersten 500 den Browser, und das reicht etwa bis D. Der Filter suchte danach in einer Liste, in der es N gar nicht geben konnte, und meldete wahrheitsgemaess null Treffer',
    'Der Buchstabe fragt jetzt die Datenbank. Dazu nennt die Antwort, wie viele es insgesamt sind: Ein stilles Abschneiden ist derselbe Fehler in anderer Gestalt, denn die Liste sieht vollstaendig aus',
    'Neu im Deal-Funnel: ein Knopf „Datenraum" oben bei den Handlungen. Funnel und Datenraum sind dieselbe Arbeit an derselben Transaktion; wer sieht, dass jemand auf Stufe 4 steht, will als Naechstes wissen, was dort liegt',
    'Dasselbe im Dashboard des Verkaeufers, neben dem Prozessstand. Er soll den Datenraum pruefen und freigeben, und dafuer muss er ihn zuerst finden',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
