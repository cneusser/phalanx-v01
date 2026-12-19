/** Changelog v0.560 (Der Datenraum oeffnet wieder). */
const ENTRY = {
  version: 'v0.560', released_on: '2026-12-19',
  title: 'Ein fehlender Import faellt erst beim Klicken auf',
  items: [
    'Gemeldet: Der Knopf „Datenraum" fuehrte auf eine weisse Seite mit der Meldung „Can\'t find variable: FileText"',
    'Ursache: Die Seite des Datenraums benutzte das Symbol FileText fuer den Knopf „Verzeichnis", ohne es zu importieren. Das Bauen meldet so etwas nicht, die Datei wird anstandslos uebersetzt; erst der Aufruf im Browser bricht ab',
    'Zweite Fundstelle derselben Art: Die Kontaktansicht band die Korrespondenz aus Phalanx OS ein, ohne das Bauteil zu importieren',
    'Beides behoben. Damit es nicht wiederkommt, geht eine Pruefung jetzt alle Dateien der Oberflaeche durch und meldet jede im JSX benutzte Komponente, die in ihrer Datei nicht bekannt ist',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
