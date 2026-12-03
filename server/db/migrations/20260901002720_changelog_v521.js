/** Changelog v0.521 (leere Ordner im Abgleich). */
const ENTRY = {
  version: 'v0.521', released_on: '2026-12-03',
  title: 'Der Abgleich zeigt jetzt auch die Ordner',
  items: [
    'Beim ersten Einsatz des Abgleichs fiel auf, dass er einen Teil des Vorgangs verschwieg: Er kannte nur die Dateipfade. Ordner ohne Datei darin tauchten überhaupt nicht auf, und in einer frischen Gliederung sind das die meisten. Der Abgleich meldete „keine neuen Ordner", während zwanzig entstanden',
    'Ein Plan, der einen Teil der Änderung nicht nennt, ist schlimmer als keiner: Man liest ihn und hält das Ergebnis für geprüft',
    'Das Fenster listet jetzt die Ordner im Klartext, die entstehen würden. Ein Schrägstrich heisst: eine Ebene tiefer. Ordner, die auf der obersten Ebene landen würden, sind eigens gekennzeichnet. Damit sieht man vor dem Schreiben, ob eine Gliederung verschachtelt ankommt oder flach',
    'Das erklärt auch den Rest des Befunds vom 3. Dezember: Unterordner mit Dateien darin wurden richtig eingehängt, leere landeten auf der obersten Ebene. Sichtbar war das vorher erst hinterher',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
