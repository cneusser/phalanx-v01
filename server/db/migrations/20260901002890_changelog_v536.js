/** Changelog v0.536 (die oeffentlichen Seiten auf die Marke). */
const ENTRY = {
  version: 'v0.536', released_on: '2026-12-11',
  title: 'Auch die öffentlichen Seiten holen ihre Farben aus einer Datei',
  items: [
    'Marktplatz, Unternehmenswert, Nachfolge, Anmeldung, Registrierung, die Einladungsstrecken und die Rechtstexte führen keine eigenen Farbwerte mehr. Sie holen alles aus marke.css, dem Regelwerk der öffentlichen Seiten',
    'Die Geradlinigkeit des angemeldeten Bereichs wurde dabei nicht nach aussen kopiert. Öffentlich gilt weiter die Marke: grosse Typografie, Weissraum, Georgia. Was sich ändert, ist nur, dass nicht mehr jede Seite ihr eigenes Grau mitbringt',
    'Zustandsfarben stehen jetzt einmal in der Marke und nicht zweimal: Gut, Warnung und Fehler, jeweils mit einer hellen Fläche dazu. Die Arbeitsfläche verweist darauf, statt eigene Werte zu führen. Sie sind gedeckt gewählt, weil ein Hinweis in einer Beratung gelesen und nicht angeschrien werden soll',
    'marke.css wird jetzt an einer Stelle geladen und nicht beiläufig in einer einzelnen Seite',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
