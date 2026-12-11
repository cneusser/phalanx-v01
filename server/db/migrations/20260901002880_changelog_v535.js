/** Changelog v0.535 (alle geschuetzten Seiten auf der Regel). */
const ENTRY = {
  version: 'v0.535', released_on: '2026-12-11',
  title: 'Keine geschützte Seite führt mehr eigene Farben',
  items: [
    'Die letzten elf Seiten hinter der Anmeldung sind nachgezogen: ausführliche Bewertung, Exposé-Bearbeitung und -Ansicht, Feedback, Nachfolgeprofil, Suchprofile, Merkliste, Profil, Datenpflege, Funnel und Verkäufer-Startseite',
    'Damit führt keine der 17 geschützten Seiten und keiner der 35 Bausteine mehr einen eigenen Farbwert. Alles kommt aus einem Regelwerk',
    'Seiten, die ihren eigenen Grund zeichnen, tragen die Fläche; Seiten, die in einer bestehenden Seite sitzen, tragen die eingebettete Abwandlung. Sonst entstünde ein grauer Block mitten auf einer weissen Seite',
    'Der Prüfstand führt die geschützten Seiten als Liste und nicht als Muster. Eine neue Seite wird damit bewusst aufgenommen, statt stillschweigend durchzurutschen',
    'Offen bleiben die öffentlichen Seiten. Dort gilt die Marke und nicht die Arbeitsfläche, das ist der nächste und andere Schritt',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
