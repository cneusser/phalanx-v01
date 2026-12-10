/** Changelog v0.534 (der angemeldete Bereich vollstaendig auf der Regel). */
const ENTRY = {
  version: 'v0.534', released_on: '2026-12-10',
  title: 'Der angemeldete Bereich ist durch',
  items: [
    'Mandatsdetail, Startseite, CRM und Nachrichten folgen jetzt derselben Regel wie Verwaltung und Datenraum. Dazu alle 35 Bausteine, die in diesen Seiten stecken, von der Kontaktakte bis zum Unterschriftsdialog',
    'In sechs Seiten und 35 Bausteinen steht zusammen kein einziger Farbwert mehr. Vorher waren es über tausend, und keine zwei Stellen meinten dasselbe Grau',
    'Ausgenommen bleiben die Marke selbst und die Bauteile, die auch ohne Anmeldung erscheinen: Logo, Cookie-Hinweis, Kopfleiste. Dort gilt weiterhin das Regelwerk der öffentlichen Seiten',
    'Die Werte stehen jetzt an der Wurzel des Dokuments statt nur unter der Arbeitsfläche. Ein Dialog, der auf einer Seite ohne Fläche gezeichnet wird, etwa im Profil, wäre sonst farblos geblieben. Gezeichnet wird weiterhin nur unter der Fläche',
    'Der Prüfstand geht am Ende über alle Seiten und Bausteine und meldet jeden Farbwert, der zurückkehrt',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
