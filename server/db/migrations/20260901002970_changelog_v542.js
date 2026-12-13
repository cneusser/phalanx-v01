/** Changelog v0.542 (Ansprache aus der freigegebenen Shortlist). */
const ENTRY = {
  version: 'v0.542', released_on: '2026-12-13',
  title: 'Von der Shortlist zur ersten Mail, und keinen Schritt frueher',
  items: [
    'Die Longlist konnte seit v0.540 gefuehrt werden, aber der Schritt danach fehlte: die erste Ansprache. Sie geht jetzt direkt aus der Liste heraus, mit denselben Vorschau- und Einwilligungsregeln wie bisher im Funnel-Board',
    'Die Freigabe des Verkaeufers ist ab sofort eine Sperre und nicht nur eine Farbe. Wer in einem Mandat noch auf Stufe 0 steht, wird nicht angeschrieben, auch nicht versehentlich aus einer anderen Ansicht heraus. Die Vorschau nennt den Grund, das Protokoll haelt ihn fest',
    'Dasselbe gilt fuer die Prozess-Mail aus einer Vorlage. Eine Mail laesst sich nicht zurueckholen, und die Erklaerung gegenueber dem Mandanten auch nicht',
    'Wer angeschrieben wurde, steht ab dann im Funnel und nicht mehr auf der Longlist. Die Liste bleibt damit das, was sie sein soll: die Frage, wer in Frage kaeme, und nicht ein zweiter Funnel',
    'Das Ansprachefenster wohnt jetzt an einer Stelle statt an zweien. Zwei Kopien waeren zwei Wahrheiten, spaetestens beim ersten geaenderten Hinweistext',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
