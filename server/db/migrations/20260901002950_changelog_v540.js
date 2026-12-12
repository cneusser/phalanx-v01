/** Changelog v0.540 (die Longlist im Mandat). */
const ENTRY = {
  version: 'v0.540', released_on: '2026-12-12',
  title: 'Die Longlist zieht aus Excel in das Mandat',
  items: [
    'Die Stufen gab es seit v0.302: 0 heisst „Longlist zur Freigabe", 1 heisst „Shortlist freigegeben". Geführt wurde die Liste trotzdem in Excel, und zwar aus einem nachvollziehbaren Grund: Im Board liess sich eine Zeile verschieben, aber nicht bewerten und nicht mit einer Begründung aussortieren. Genau das ist die Arbeit an einer Longlist',
    'Jedes Mandat hat jetzt eine eigene Longlist. Vier Handlungen, mehr nicht: aufnehmen, Passung setzen, mit Begründung aussortieren, auf die Shortlist heben',
    'Aufnehmen geht mit einem Kontakt und mit einem Unternehmen ohne Ansprechpartner. „Erst den Kontakt suchen" wäre genau die Hürde, wegen der die Liste in Excel geblieben ist',
    'Wer aussortiert wird, verschwindet nicht, sondern bleibt mit Begründung stehen. Die Frage „warum haben wir die eigentlich nicht angesprochen?" kommt zuverlässig, und zwar Monate später. Zurückholen geht jederzeit',
    'Freigeben hebt auf Stufe 1 und hält fest, wer freigegeben hat. Angesprochen wird damit noch niemand; das bleibt der nächste und eigene Schritt',
    'Keine neue Tabelle. Eine Longlist ist die frühe Form derselben Sache, die später der Funnel zeigt; eine zweite Tabelle wäre eine zweite Wahrheit, und spätestens beim ersten Abgleich wüsste niemand mehr, welche gilt',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
