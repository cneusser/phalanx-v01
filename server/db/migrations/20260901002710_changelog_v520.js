/** Changelog v0.520 (Sammelhandlung im Datenraum). */
const ENTRY = {
  version: 'v0.520', released_on: '2026-12-03',
  title: 'Mehrere auf einmal',
  items: [
    'Anlass, wörtlich: „wäre es schön, wenn ich mehrere Dateien auswählen kann (Alle, einzelne) und dann eine Sammelentscheidung im Datenraum treffen kann." Bei 72 Unterlagen in einem Mandat ist eine Handlung je Zeile keine Handhabung, sondern eine Geduldsprobe, und eine Geduldsprobe führt dazu, dass eine Freigabe eben nicht gesetzt wird',
    'Je Zeile ein Kästchen, dazu eines für alle. Vier Handlungen auf die Auswahl: vertraulich setzen, vertraulich aufheben, verschieben, in den Papierkorb',
    'Was nicht geht, hält die übrigen nicht auf, wird aber einzeln mit Grund zurückgemeldet. „17 von 20" ohne die fehlenden drei ist die Art Erfolgsmeldung, die man erst Wochen später als falsch erkennt',
    'Jede Zeile läuft durch dieselbe Prüfung wie die Einzelhandlung. Ein Ordner lässt sich auch im Stapel nicht in seinen eigenen Unterbaum schieben, und eine Kennung aus einem anderen Mandat wird gemeldet statt ausgeführt',
    'Gelöscht wird in den Papierkorb, bei Ordnern mit allem darin. Ein Griff daneben bei zwanzig Zeilen auf einmal muss sich zurückholen lassen',
    'Die Auswahl gilt nur für den Ordner, in dem Sie gerade stehen, und endet beim Wechsel. Eine Auswahl, die über Ordner hinweg weiterlebt, ist die Art Zustand, bei der man irgendwann etwas löscht, das man drei Ordner früher angehakt hat',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
