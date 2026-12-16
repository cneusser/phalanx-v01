/** Changelog v0.548 (Wo steckt diese Person?). */
const ENTRY = {
  version: 'v0.548', released_on: '2026-12-16',
  title: 'Wo steckt diese Person? Eine Frage, eine Antwort',
  items: [
    'Anlass: Ein Mandant stand in Phalanx OS, trug das richtige Schlagwort, der Vollabgleich lief, und in CapitalMatch kam er trotzdem nicht an. Ab diesem Punkt war Raten das einzige Werkzeug',
    'Zwischen zwei Systemen ist Raten besonders teuer, weil jede Seite nur die eigene Haelfte sieht. Die neue Suche in der Verwaltung liest den Pool mit und ohne Schlagwort und sagt, an welcher Seite es liegt',
    'Drei Befunde, und jeder zeigt woanders hin: unter einem unserer Schlagworte gefunden heisst, der Fehler liegt hier. Nur ohne Schlagwort gefunden heisst, das Schlagwort passt nicht zur Abfrage. Gar nicht gefunden heisst, die Schnittstelle liefert ihn nicht',
    'Daneben steht, was CapitalMatch selbst zu dieser Person hat und ob der Eintrag mit dem Pool verknuepft ist',
    'Gelesen wird nur. Hoechstens zehn Seiten je Abfrage: Eine Diagnose darf nicht selbst zum Problem werden',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
