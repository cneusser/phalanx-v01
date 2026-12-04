/** Changelog v0.526 (vollstaendiger Entzug). */
const ENTRY = {
  version: 'v0.526', released_on: '2026-12-04',
  title: 'Alles entziehen, nicht nur den Datenraum',
  items: [
    'Anlass, wörtlich: „Sie soll auch nicht auf das Exposé zugreifen können." Beim Nachsehen stellte sich heraus, dass der Entzug des Datenraums weniger wegnimmt, als man annimmt: Er setzt auf die Stufe nach der Unterschrift zurück, und genau dort hängt das Schloss für Exposé und Q&A. Die Unterlage, die das Unternehmen beim Namen nennt, blieb also offen',
    'Das war kein Fehler, sondern die Folge einer Stufenleiter, auf der man nur eine Sprosse hinuntersteigt. Gesagt hat es die Oberfläche aber nirgends, und das war der Fehler',
    'Neben dem Knopf steht jetzt, was er tut und was er nicht tut. Daneben ein zweiter: „Alles entziehen" schliesst Exposé, Detailangaben, Datenraum und Q&A in einem Zug',
    'Der öffentliche Teaser bleibt sichtbar. Er steht auch ohne Anmeldung auf dem Marktplatz, ihn hier auszublenden wäre eine Sperre, die nichts schützt',
    'Ein vollständiger Entzug verlangt eine Begründung. Sie steht im Protokoll und erklärt in einem halben Jahr, warum jemand aussen vor ist. Benachrichtigt wird niemand',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
