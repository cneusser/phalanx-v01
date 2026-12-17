/** Changelog v0.550 (die Vorschau im Datenraum). */
const ENTRY = {
  version: 'v0.550', released_on: '2026-12-17',
  title: 'Die Vorschau sagte jedem „Nicht authentifiziert"',
  items: [
    'Gemeldet von einem Interessenten, der dachte, es liege an seinem Zugang: Ein Klick auf „Ansehen" endete bei {"success":false,"error":"Nicht authentifiziert"}',
    'Nachgestellt und bestaetigt: Der Knopf oeffnete die Adresse der Vorschau in einem neuen Fenster. Dabei laedt der Browser sie selbst und schickt keine Authorization-Kopfzeile mit, und genau dort liegt das Sitzungstoken. Die Vorschau konnte also niemandem funktionieren, nicht nur diesem Konto',
    'Neu ist ein kurzer Schluessel, der zwei Minuten gilt und nur fuer diese eine Datei in diesem einen Mandat. Er wird auf dem gewoehnlichen Weg ausgestellt, also mit Kopfzeile und nach allen Pruefungen',
    'Er oeffnet keine Tuer, er nennt nur den Namen des Traegers. Freigaben, Stufen, Wasserzeichen und Protokoll laufen unveraendert weiter. Fuer den Download, den Ordnerbaum oder irgendetwas Schreibendes taugt er nicht',
    'Der Download war nie betroffen: Er laedt die Datei mit Kopfzeile und reicht sie dann an den Browser weiter',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
