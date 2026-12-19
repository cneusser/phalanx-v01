/** Changelog v0.563 (Ein gesperrter Ordner antwortet nicht). */
const ENTRY = {
  version: 'v0.563', released_on: '2026-12-19',
  title: 'Auch der Name eines Ordners ist schon eine Aussage',
  items: [
    'Nachgemessen, was ein Interessent ohne Freigabe vom Clean Team sieht. Ergebnis: Inhalt, Dateinamen, Groessen und Volltext bleiben verborgen, die Suche findet nichts, Download und Vorschau werden abgewiesen, Archive nehmen nichts mit',
    'Eine Luecke gab es doch: Wer die Kennung eines Ordners im vertraulichen Zweig einsetzte, bekam zwar keine Dateien, aber eine Antwort mit Brotkrumen, und darin standen die Namen der Ordner auf dem Weg. Kennungen sind fortlaufende Zahlen, also leicht durchzuprobieren',
    'Der Aufruf eines gesperrten Ordners wird jetzt abgewiesen, ohne einen Namen zu nennen',
    'Was ein Interessent weiterhin sieht, ist der Eintrag „7 Clean Team" auf der obersten Ebene, als gesperrt und ohne Inhalt. Das ist Absicht: Er soll wissen, dass es einen solchen Bereich gibt, und danach fragen koennen',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
