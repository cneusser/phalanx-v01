/** Changelog v0.518 (Einsichtsbericht). */
const ENTRY = {
  version: 'v0.518', released_on: '2026-12-02',
  title: 'Wer hat wirklich hineingesehen',
  items: [
    'Der Datenraum protokolliert jeden Blick, 244 Zugriffe in sieben Tagen. Ausgewertet war davon bisher nur, wer etwas getan hat. Die teurere Hälfte der Wahrheit fehlte: wer Zugang bekam und ihn nie benutzt hat',
    'Der neue Bericht zählt deshalb nicht die Protokolleinträge, sondern die Personen mit Zugang. Wer nie hineingesehen hat, bekommt eine Zeile mit einer Null statt gar keine. Das ist die ehrlichste Zahl über die Qualität der Interessenten, die diese Plattform erzeugen kann',
    'Je Person: Dauer des Zugangs, Ansichten und Downloads getrennt, wie viele der Unterlagen berührt wurden, wie lange die letzte Einsicht her ist. Auf Klick die Bereiche des Datenraums, in denen sie war. „Hat die Verträge gelesen, die Finanzen nicht" sagt mehr über die Absicht als jede Zahl',
    'Eigens ausgewiesen wird, wer begonnen und liegengelassen hat: einmal da, seither über 30 Tage nichts. Für das Nachfassen der interessantere Fall als die Null, weil dort schon Arbeit investiert wurde',
    'Bewertet wird nichts. Dass jemand nicht hineingesehen hat, kann viele Gründe haben, von Urlaub bis zur Prüfung durch einen Berater. Gemeldet wird die Tatsache',
    'Der Zugriffsbericht im Datenraum selbst bleibt unverändert. Er beantwortet die Frage nach dem einzelnen Dokument, dieser hier die Frage nach der Person, über alle Mandate hinweg',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
