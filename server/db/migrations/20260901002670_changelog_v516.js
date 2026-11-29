/** Changelog v0.516 (Klarnamen unkenntlich machen). */
const ENTRY = {
  version: 'v0.516', released_on: '2026-11-29',
  title: 'Klarnamen lassen sich jetzt entfernen',
  items: [
    'Der Bericht „Klarnamen in Unterlagen" meldet seit v0.427 und konnte nie etwas dagegen tun. Bei FARADAY standen 19 Fundstellen, bei Cavendish zwei. Jede Zeile hat jetzt ein Feld mit einem Vorschlag und zwei Knöpfe: Schwärzen und Gewollt',
    'Der Vorschlag ersetzt den Namen durch die Rolle, nicht durch einen Balken: „der Inhaber", „die Beratung", „ein Mitglied der Geschäftsleitung". Bei englischen Feldern auf Englisch. Der Satz bleibt lesbar, und ein Exposé mit Balken darin sieht aus wie ein Fehler. Die Beugung im Satz bleibt Handarbeit, deshalb ist der Vorschlag ein Textfeld',
    'Geschwärzt wird nur, was Sie bestätigen, und immer nur eine Stelle. Unmittelbar vor dem Schreiben prüft die Plattform, ob dort noch genau dieser Name steht. Wurde der Text zwischenzeitlich bearbeitet und kommt der Name mehrfach vor, wird abgelehnt statt geraten',
    'Jede Schwärzung steht mit dem Originaltext im Protokoll und lässt sich zurücknehmen. Zurückgetauscht wird dabei nur der Ersatz gegen den Namen, nicht das ganze Feld, damit Arbeit an anderer Stelle nicht stillschweigend überschrieben wird',
    'Gefunden wird jetzt auch in den englischen Fassungen. Sie waren bisher gar nicht geprüft, und ein Name in der englischen Beschreibung ist für einen englischsprachigen Interessenten genauso sichtbar wie jeder andere',
    'Ein Name wird einmal gemeldet statt dreimal. Der Abgleich sucht den vollen Namen und zusätzlich jeden Bestandteil, und „Bernd Bergmann" ergab deshalb drei Meldungen an derselben Stelle. Behalten wird die längste',
    'Geschrieben werden darf nur in eine feste Liste von Feldern, und nur im Mandat, zu dem die Fundstelle gehört. Jeder Vorgang steht im Prüfpfad, ohne den Namen selbst',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
