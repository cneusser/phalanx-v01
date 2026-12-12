/** Changelog v0.539 (schwaerzen aus dem Expose heraus). */
const ENTRY = {
  version: 'v0.539', released_on: '2026-12-12',
  title: 'Gefunden und geschwärzt an derselben Stelle',
  items: [
    'Seit der letzten Fassung zeigt das Exposé, wo es sich selbst verrät. Geschwärzt wurde aber im Verwaltungsbereich unter Berichte. Wer neunzehn Fundstellen abarbeitet, wechselt damit neunzehn Mal die Seite und verliert jedes Mal den Zusammenhang, in dem der Name steht',
    'Jetzt steht hinter jeder Fundstelle ein Knopf. Der Vorschlag kommt mit und lässt sich ändern: „das Unternehmen" passt nicht in jeden Satz',
    'Gebaut wurde dafür keine zweite Strecke. Es ist dieselbe Logik wie im Klarnamenbericht, nur erreichbar, wo gearbeitet wird. Der Weg ist auf das Exposé dieses Mandats beschränkt: Wer ein Mandat pflegen darf, soll darüber nicht in Detailangaben oder in den Datenraum schreiben können',
    'Für die Identität des Unternehmens gibt es jetzt eigene Wendungen: aus dem Firmennamen wird „das Unternehmen", aus dem Ort „die Region", aus der Web-Adresse „die Internetseite des Unternehmens". Vorher hätte dort „ein Mitglied der Geschäftsleitung" gestanden',
    'Eine Nennung, die hineingehört, lässt sich als gewollt vermerken, mit Begründung. Sie wird dann nicht mehr gemeldet. Ohne das fragt die Prüfung bei jeder Veröffentlichung erneut danach, und eine Meldung, die immer dasselbe sagt, wird weggeklickt. Genau dann übersieht man die eine, die zählt',
    'Jede Ersetzung bleibt rücknehmbar: Der ursprüngliche Text wird aufbewahrt, der Name selbst steht in keinem Protokoll der Oberfläche',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
