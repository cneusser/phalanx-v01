/** Changelog v0.555 (der Ersatzweg des Bot-Tests). */
const ENTRY = {
  version: 'v0.555', released_on: '2026-12-19',
  title: 'Der Bot-Test hatte eine Hintertuer, und wir haben sie selbst gebaut',
  items: [
    'Der Schluessel war gesetzt, und trotzdem kamen 228 Registrierungen in dreissig Tagen herein, die wenigsten echt. Die Tuer war ein Ersatzweg: Konnte das Widget beim Nutzer nicht laden, schickt der Browser ein Ersatzkennwort, und die Pruefung liess durch',
    'Gedacht war das fuer Menschen, deren Browser oder Firmennetz das Widget blockiert. Benutzt hat es ein Roboter, der dasselbe Ersatzkennwort einfach mitschickt. Eine Ausnahme, die jeder nennen kann, ist keine Ausnahme mehr',
    'Die Pruefung trennt jetzt nach Zweck. Bei der Anmeldung bleibt der Ersatzweg offen, denn dort braucht es ohnehin gueltige Zugangsdaten, und einen echten Nutzer auszusperren waere der groessere Schaden',
    'Bei der Registrierung ist er zu. Ein Roboter kostet nichts und kommt tausendfach; ein Mensch mit blockierendem Browser bekommt eine Meldung mit unserer Adresse und schreibt uns. Das ist eine Mail, kein verlorenes Mandat',
    'Dasselbe gilt bei einer Stoerung auf Seiten des Pruefdienstes: Dort stand ein blankes Durchlassen. Ein Roboter kann eine Stoerung nicht herbeifuehren, aber er kann sie abwarten',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
