/** Changelog v0.547 (Personendaten im Datenraum). */
const ENTRY = {
  version: 'v0.547', released_on: '2026-12-16',
  title: 'Personendaten im Datenraum, vom Fund zur Handlung',
  items: [
    'Die Pruefung auf Namen, Adressen und Nummern gibt es seit v0.479, aber es fuehrte kein Weg zu ihr. Eine Pruefung, die niemand aufrufen kann, ist keine. Im Datenraum steht jetzt der Knopf „Personendaten"',
    'Der Bericht gruppiert nach Bereich, denn weitergereicht wird ein Bereich und nicht eine einzelne Datei. Je Datei stehen der Pfad, der Grund und die gefundenen Begriffe',
    'Neu als Handlung: Fundstellen lassen sich in den Bereich Clean Team verschieben, nicht nur als vertraulich kennzeichnen. Das Kennzeichen sperrt eine Datei, laesst sie aber liegen, wo sie liegt',
    'Geaendert wird nur auf Klick, verschoben statt kopiert, geloescht wird nichts',
    'Eine Datei ohne Textebene gilt ab jetzt als ungeprueft und nicht mehr als Verdacht. Der Unterschied ist wichtig: „Der Name deutet auf Personaldaten" ist eine Vermutung, „diese Datei wurde inhaltlich nicht angesehen" ist eine Luecke. Luecken gehoeren nach vorne',
    'Automatisch geschwaerzt wird weiterhin nichts. Eine Schwaerzung, die niemand gesehen hat, ist keine, und ein falsch geschwaerzter Jahresabschluss ist auch ein Schaden',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
