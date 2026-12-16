/** Changelog v0.549 (Nummerierung gegen den Baum prüfen). */
const ENTRY = {
  version: 'v0.549', released_on: '2026-12-16',
  title: 'Sagt die Nummer dasselbe wie der Baum?',
  items: [
    'Aufgefallen im Datenraum von BEACON: Unter „7.2 Preise, Konditionen und Kundenverträge" standen Ordner, die mit 7.1.1 bis 7.1.9 nummeriert waren. Eines von beiden ist falsch, und von aussen sieht man nicht, welches',
    'Die Nummer ist keine Zierde. In der Q&A-Liste, im Protokoll und im Kaufvertrag steht „siehe 7.1.3", nicht „der dritte Ordner von oben". Sagt die Nummer etwas anderes als der Baum, zeigen zwei Quellen auf dieselbe Sache und widersprechen sich',
    'Neuer Knopf „Nummerierung". Gemeldet werden drei Lagen: ein Praefix, das nicht unter seinen Oberordner passt, dieselbe Nummer zweimal auf einer Ebene, und ein Ordner ohne Nummer zwischen lauter nummerierten',
    'Bewusst zurueckhaltend: Ein Baum ganz ohne Nummern meldet nichts, und ein einzelner nummerierter Ordner macht noch keine Ordnung. Eine Pruefung, die bei jedem zweiten Ordner anschlaegt, wird nach dem ersten Mal ignoriert',
    'Geaendert wird nichts. Umnummerieren braeche Verweise, die ausserhalb der Plattform stehen, und welche Seite recht hat, kann keine Maschine entscheiden',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
