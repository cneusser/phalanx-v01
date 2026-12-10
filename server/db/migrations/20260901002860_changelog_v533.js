/** Changelog v0.533 (Datenraum auf der Regel). */
const ENTRY = {
  version: 'v0.533', released_on: '2026-12-10',
  title: 'Der Datenraum sieht aus wie der Rest',
  items: [
    'Der Datenraum ist die Ansicht, die die meisten fremden Augen sieht: Interessenten verbringen dort ihre Zeit, nicht im Verwaltungsbereich. Entsprechend kostet das Aussehen dort am meisten',
    'Käufersicht und Pflegeseite folgen jetzt derselben Regel wie der Verwaltungsbereich: dieselbe Tabellenform, dieselben Knopfformen, dieselben Kennzeichen. In beiden Dateien steht kein Farbwert mehr',
    'Drei Knopffarben in der Käufersicht werden zwei Formen: Die eine Handlung, die eine Ansicht anbietet, ist hervorgehoben, alles andere ist still. Vorher war „Laden" grün, „Ansehen" grau und „Alles herunterladen" dunkel, ohne dass die Farben etwas bedeuteten',
    'Eine Zeile hatte drei Hintergrundfarben für drei Zustände: hervorgehoben, markiert, gesperrt. Markiert bleibt eine Fläche, hervorgehoben wird eine Kante in Gold, gesperrt sagt das Schloss und der Satz daneben',
    'Der Datenraum sitzt in einer Seite, die ihren Grund mitbringt. Die Regel kennt dafür eine Abwandlung, damit dort keine zweite Fläche entsteht',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
