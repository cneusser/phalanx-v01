/** Changelog v0.529 (Datenraum: Alles und Auswahl herunterladen). */
const ENTRY = {
  version: 'v0.529', released_on: '2026-12-09',
  title: 'Alles herunterladen lädt wieder alles',
  items: [
    'Gemeldet mit Bild: Oben stand „74 Dokumente für Sie freigegeben", direkt darunter „Keine freigegebenen Dateien zum Herunterladen." Beides stimmte nicht zusammen, und beide Knöpfe, „Alles herunterladen" und „Auswahl herunterladen", lieferten nichts',
    'Die Ursache: Der Datenraum hat keinen Eintrag für die oberste Ebene. Sie ist die Menge aller Objekte ohne übergeordneten Ordner. Beim Packen wurde sie aber wie eine Kennung behandelt, und aus „keine Kennung" wurde dabei die Null. Zu der gibt es nichts, also kam nichts zurück',
    'Weil die Auswahl gegen dieselbe Liste geprüft wurde, traf es auch jede Auswahl. Ein einzelner Ordner ging weiterhin, deshalb fiel es lange nicht auf',
    'Betroffen war allein der Sammel-Download auf der obersten Ebene. Einzelne Abrufe, die Anzeige und die Zählung waren richtig, und die Zahl 74 stimmte',
    'An den Freigaben ändert sich nichts: Vertrauliche Bereiche ohne Einzelfreigabe bleiben auch im Archiv draussen. Der Prüfstand hält das jetzt für beide Knöpfe fest, zusätzlich zum Ordner',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
