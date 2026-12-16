/** Changelog v0.546 (anlegen aus der Suche heraus). */
const ENTRY = {
  version: 'v0.546', released_on: '2026-12-16',
  title: 'Kein Treffer war bisher das Ende des Weges',
  items: [
    'Ein Mandant stand in Phalanx OS, aber nicht in CapitalMatch. Das ist kein Fehler: Der Pool zieht nur drei Schlagworte herueber, naemlich die Zielgruppen der Ansprache, und nicht den ganzen Bestand',
    'Im Deal-Funnel endete der Weg damit an einem Satz: „Kein Treffer." Wer dort steht, will aber weiterarbeiten und nicht das Werkzeug wechseln',
    'Dort steht jetzt ein Knopf. Er uebernimmt den getippten Namen, fragt nach E-Mail und Firma und setzt den Kontakt gleich mit der gewaehlten Rolle und Stufe ins Mandat',
    'Die Firma darf ein Name sein: Eine vorhandene wird wiedererkannt, eine neue angelegt. Wer hier steht, hat den Firmennamen im Kopf und keine Kennung',
    'Steht die E-Mail schon im Bestand, wird nichts angelegt, sondern darauf hingewiesen. Zwei Eintraege fuer dieselbe Person waeren der schlechtere Ausgang',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
