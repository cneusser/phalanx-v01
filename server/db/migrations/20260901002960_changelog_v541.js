/** Changelog v0.541 (die Suche in der Longlist antwortet wieder). */
const ENTRY = {
  version: 'v0.541', released_on: '2026-12-12',
  title: 'Die Suche in der Longlist blieb stumm',
  items: [
    'Beim Durchspielen auf der Teststufe fiel auf: Wer in der Longlist nach einem Namen suchte, bekam keine Treffer und auch keine Meldung. Der Server lieferte sie, die Oberflaeche las sie nur an der falschen Stelle',
    'Dahinter stehen zwei Routen, die fast gleich heissen und verschieden antworten: die Liste der Kontakte gibt die Liste selbst, die Suche gibt ein Feld darin. Ein Test haelt die beiden jetzt auseinander, damit die naechste Seite nicht in dieselbe Falle laeuft',
    'Stumme Fehler sind die teuren. Eine leere Liste sieht aus wie ein leerer Bestand, und niemand sucht weiter',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
