/** Changelog v0.553 (Ausgestiegene bleiben sichtbar). */
const ENTRY = {
  version: 'v0.553', released_on: '2026-12-19',
  title: 'Wer aussteigt, verschwindet nicht mehr',
  items: [
    'Gemeldet, woertlich: „Ich habe ja im Dealfunnel auch Interessenten die aussteigen. Die verschwinden aktuell einfach." Sie verschwanden nicht wirklich, sie wurden ausgeblendet. Fuer die Frage, die spaeter im Gespraech mit dem Verkaeufer kommt, ist das dasselbe',
    'Unter dem Brett steht jetzt eine eigene Reihe „Ausgestiegen", quer ueber die Breite statt als zehnte Spalte. Ein Ausstieg ist keine Stufe, sondern ein Ende, und als Spalte haette er den Blick auf den laufenden Prozess verstellt',
    'Je Karte: Name, Firma, die Stufe, auf der es endete, der Grund im Klartext und das Datum. Von dort aus geht es in den Kontakt und zurueck in den Prozess',
    'Der Grund ist ab jetzt Pflicht, und zwar in dem Moment, in dem man ihn noch weiss. Fuenf Zeichen sind keine Qualitaetspruefung, sondern eine Schwelle gegen das blosse Wegklicken',
    'Zurueckholen braucht keinen Grund und loescht den alten nicht: Die Frage nach dem Warum kommt Monate spaeter, und dann zaehlt, was damals galt',
    'Wo bisher keiner steht, laesst er sich nachtragen. Der Altbestand bekommt kein erfundenes Datum und keinen erfundenen Grund; dort steht „Grund nicht festgehalten", bis jemand ihn kennt',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
