/** Changelog v0.543 (Abgleich in beide Richtungen). */
const ENTRY = {
  version: 'v0.543', released_on: '2026-12-14',
  title: 'Der Abgleich sieht jetzt auch die andere Richtung',
  items: [
    'Anlass: der eigene VDR auf dem Laufwerk soll die Vorlage sein, der Datenraum zieht nach. Der Plan vor dem Hochladen sah bisher nur, was ankommt: neu, unveraendert, geaendert. Was im Datenraum steht und im mitgebrachten Ordner fehlt, tauchte nirgends auf',
    'Der Plan nennt diese Unterlagen jetzt unter „nur im Datenraum", mit Pfad und Fassung. Man sieht damit zum ersten Mal, wo die beiden Staende auseinanderlaufen',
    'Es bleibt ein Hinweis. Es gibt dort keinen Knopf, der etwas entfernt, und es soll keiner entstehen. Wer eine Unterlage herausnehmen will, tut das einzeln und sieht dabei, was er tut',
    'Gemeldet werden nur Ordner, die beide Seiten kennen. Ein Upload eines einzelnen Hauptordners fuehrt sonst den gesamten uebrigen Datenraum als vermisst auf, und ein Hinweis, der zu viel meldet, wird nach dem zweiten Mal weggeklickt',
    'Unveraendert bleibt alles andere: Geaenderte Dateien werden zu einer neuen Fassung, die alte bleibt daneben stehen, unveraenderte werden uebersprungen, und der Upload kann grundsaetzlich nichts loeschen',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
