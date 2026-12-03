/** Changelog v0.519 (Abgleich vor dem Hochladen). */
const ENTRY = {
  version: 'v0.519', released_on: '2026-12-03',
  title: 'Der Datenraum fragt, bevor er schreibt',
  items: [
    'Anlass war ein Fehlgriff: Per Drag-and-drop landeten die Unterlagen eines anderen Mandats im Datenraum, 33 Einträge, bemerkt erst danach von Hand. Gesehen hat sie niemand, aber das war Glück und kein Verdienst der Plattform',
    'Jeder Upload zeigt jetzt vorher, was er tun würde: wie viel neu ist, wie viel unverändert, wie viel sich geändert hat und welche Ordner entstehen. Die Prüfsumme bildet der Browser, der Plan steht also, bevor ein Byte Inhalt über die Leitung geht',
    'Passt kein einziger der obersten Ordner zum Datenraum, steht die Frage oben im Fenster: Gehört das hierher? Keine Sperre, denn ein neuer Themenblock ist normal, aber der Hinweis, der an diesem Tag gefehlt hat',
    'Unveränderte Dateien werden übersprungen statt als weitere Fassung abgelegt. Bisher stand nach drei Durchläufen jede Unterlage dreimal da, und welche die geltende war, sah man ihr nicht an',
    'Bei geänderten Dateien entscheiden Sie je Datei: die hochgeladene nehmen oder im Datenraum belassen. Mit „alle übernehmen" und „alle belassen" als Abkürzung, einzeln übersteuerbar. Abgelöste Fassungen bleiben erhalten',
    'Ordnernamen sind je Ebene eindeutig, beim Anlegen wie beim Umbenennen, ohne Rücksicht auf Gross- und Kleinschreibung. Zwei gleichnamige Ordner nebeneinander sind in einem Datenraum schlimmer als unordentlich: Eine Unterlage im falschen gilt als nicht geliefert',
    'Die Ursache der flachen Ordner ist behoben. Der Upload kannte zwei Quellen für dieselbe Wahrheit, die Dateipfade und daneben eine eigene Ordnerliste; kam dort ein blosser Name an, entstand derselbe Ordner zweimal. Die Ordnerliste zählt jetzt nur noch für wirklich leere Ordner',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
