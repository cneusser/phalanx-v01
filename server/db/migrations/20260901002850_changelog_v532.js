/** Changelog v0.532 (der ganze Verwaltungsbereich auf der Regel). */
const ENTRY = {
  version: 'v0.532', released_on: '2026-12-10',
  title: 'Der Verwaltungsbereich führt keine eigenen Farben mehr',
  items: [
    'Projekte, Q&A, Kontakte, Aktivität und Prüfpfad sind auf die Regel gezogen: dieselbe Tabellenform, dieselben Knopfformen, dieselben vier Kennzeichen wie bei Nutzer und NDA-Anfragen',
    'In Admin.jsx steht jetzt kein einziger Farbwert mehr. Was dort noch nicht Zeile für Zeile umgeschrieben ist, folgt der Regel trotzdem: Die Bausteine für Tafel, Knopf, Eingabefeld und Tabellenzelle zeigen auf das Regelwerk, und auch die Farbtabelle der Seite besteht nur noch aus Verweisen darauf',
    'Die sieben Farbpaare, die Einträge im Prüfpfad einfärbten, sind entfallen. Ein Prüfpfad wird gelesen und nicht überflogen; wer etwas Bestimmtes sucht, nimmt den Filter',
    'Der Deal-Trichter hatte sechs Farben für sechs Stufen. Ein Trichter liest sich an der Länge der Balken; die Farben haben Bedeutungen vorgetäuscht, die es nicht gibt. Jetzt ist er einfarbig',
    'Die acht Kacheln im Schnellzugriff hatten acht Akzentfarben. Sie stehen jetzt in einer Zeile, in einer Schrift, und was null ist, bleibt leise',
    'Der Prüfstand hält fest, dass im Verwaltungsbereich kein Farbwert zurückkehrt',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
