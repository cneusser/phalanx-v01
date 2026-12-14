/** Changelog v0.545 (die Nummer vor dem Ordnernamen). */
const ENTRY = {
  version: 'v0.545', released_on: '2026-12-14',
  title: 'Jeder Bereich stand plötzlich zweimal da',
  items: [
    'Nach dem ersten vollstaendigen Upload eines eigenen Datenraums stand jeder der sieben Bereiche zweimal in der Liste, mit demselben sichtbaren Namen',
    'Dahinter stand eine alte Unstimmigkeit zwischen Anzeige und Vergleich. Die Oberflaeche blendet ein fuehrendes „1 ", „2. " oder „3) " seit jeher aus, weil es eine Sortierhilfe ist und kein Teil des Namens. Verglichen wurde beim Anlegen aber mit Praefix, und so fand „1 Transaktion" vom Laufwerk das vorhandene „Transaktion" nicht',
    'Was die Oberflaeche nicht zeigt, darf ueber Gleichheit nicht entscheiden. Es gibt jetzt eine Stelle, die sagt, wann zwei Ordner derselbe sind, und Anlegen, Abgleich und Aufraeumen benutzen alle dieselbe',
    'Eng gefasst: Eine Zahl ohne Leerzeichen dahinter bleibt Teil des Namens. „10_Bestand" ist ein Ordnername, kein nummeriertes „Bestand". Lieber ein Ordner zu viel als zwei verschiedene, die faelschlich zu einem werden. Fuer Dateien gilt die Regel gar nicht, dort kann eine Nummer den Unterschied ausmachen',
    'Neuer Knopf „Doppelte Ordner": fuehrt bestehende Paare in den aelteren Ordner zusammen, weil daran die Freigaben haengen. Vorher sieht man, was geschieht. Geloescht wird nichts, inhaltsgleiche Dateien und geleerte Huellen wandern in den Papierkorb',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
