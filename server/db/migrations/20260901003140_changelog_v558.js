/** Changelog v0.558 (drei Zeichen statt dreier Woerter). */
const ENTRY = {
  version: 'v0.558', released_on: '2026-12-19',
  title: 'Sechs Knöpfe je Zeile waren einer zu viel',
  items: [
    'In der Nutzerliste standen sechs beschriftete Knoepfe nebeneinander, rund 560 Pixel breit. Damit lief die Tabelle ueber den Rand, und „Loeschen" lag halb darunter',
    'Mail, Chat und Birdview stehen jetzt als Zeichen da, mit Beschriftung beim Darueberfahren. Das sind die drei, die man selten braucht und sofort erkennt',
    'Was eine Entscheidung ist, behaelt sein Wort: Details, Freigeben, Deaktivieren, Loeschen. Ein Zeichen fuer „loeschen" waere genau die Sorte Sparsamkeit, die man einmal zu oft trifft',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
