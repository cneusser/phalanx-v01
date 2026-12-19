/** Changelog v0.557 (Spaltenbreiten). */
const ENTRY = {
  version: 'v0.557', released_on: '2026-12-19',
  title: 'FARADAY steht wieder in einer Zeile',
  items: [
    'Gemeldet an den NDA-Anfragen: Der Codename FARADAY stand als FARADA / Y in zwei Zeilen, obwohl die Spalte daneben Platz hatte',
    'Die Ursache war die Regel aus v0.556. Sie erlaubte den Umbruch an jeder Stelle, und damit darf der Browser eine Spalte so schmal rechnen, wie ein einzelner Buchstabe breit ist. Das war einen Schritt zu weit',
    'Jetzt bricht ein Wort nur, wenn es allein nicht in die Spalte passt. Fuer die Breite zaehlt das laengste Wort, also wird keine Spalte mehr schmaler als ihr Inhalt es verlangt',
    'Ein Mandatsname bleibt damit ganz, eine lange Postanschrift bricht weiterhin. Genau in dieser Reihenfolge',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
