/** Changelog v0.561 (Werkstattordner bleiben draussen). */
const ENTRY = {
  version: 'v0.561', released_on: '2026-12-19',
  title: 'Was neben dem Datenraum liegt, gehoert nicht hinein',
  items: [
    'Der Datenraum-Import ueberspringt jetzt jeden Ordner, dessen Name mit einem Unterstrich beginnt. Dort liegt die Werkstatt: _Rausgenommen enthaelt die Originale vor der Schwaerzung, Dubletten und das Protokoll',
    'Ohne diese Regel waeren bei FARADAY 90 ungeschwaerzte Originale mit hochgegangen, weil sie im selben Baum liegen wie die fertigen Fassungen. Eine Zeile Unterschied zwischen sauber und offen',
    'Eine Pruefung haelt die drei Ausnahmen fest: Klaerfaelle mit 0 am Anfang, Werkstattordner mit Unterstrich, und das Clean Team, solange es nicht ausdruecklich angefordert ist',
    'Neu im Repo: werkzeuge/datenraum mit den Skripten fuer Erkennung, Schwaerzung und Protokoll, dazu eine Anleitung',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
