/** Changelog v0.551 (Verzeichnis des Datenraums). */
const ENTRY = {
  version: 'v0.551', released_on: '2026-12-17',
  title: 'Ein Blatt, das neben dem Datenraum liegt',
  items: [
    'Anlass: Der Mandant soll den Datenraum pruefen und freigeben. Dafuer durch 96 Ordner zu klicken ist der falsche Weg. Er braucht ein Verzeichnis, das er ausdrucken und mit Haken versehen kann, und dasselbe will spaeter jeder Interessent',
    'Neuer Knopf „Verzeichnis" im Datenraum und in der Kaeufersicht. Das Ergebnis ist ein PDF mit der ganzen Gliederung, Ordner und Dateinamen, Umfang je Datei, Stand und Gesamtzahlen',
    'Erzeugt wird es fuer den, der es anfordert. Das Mandatsteam bekommt alles, Clean Team eingeschlossen und als solches gekennzeichnet',
    'Ein Interessent bekommt genau das, was er auch im Baum sieht. Ein gesperrter Bereich wird genannt, sein Inhalt nicht: Ein Verzeichnis, das die Namen der Unterlagen darin auffuehrt, verriete genau das, was der Bereich schuetzt. Eine Gehaltsliste ist auch dem Namen nach eine Gehaltsliste',
    'Das Verzeichnis gibt es auch ohne Downloadrecht. Es nennt, was vorhanden ist, und enthaelt keine Unterlage',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
