/** Changelog v0.544 (der Knopf „Ordner hochladen" bietet wieder Ordner an). */
const ENTRY = {
  version: 'v0.544', released_on: '2026-12-14',
  title: 'Ordner hochladen bot keine Ordner an',
  items: [
    'Gemeldet beim ersten Versuch mit dem eigenen VDR: „Ich kann nur eine Datei auswaehlen und keinen Ordner." Nachgesehen im laufenden Betrieb, und der Befund war eindeutig: Am Eingabefeld fehlten die beiden Attribute, die einen Ordnerdialog erst moeglich machen',
    'Gesetzt wurden sie in einem Effekt, der genau einmal laeuft. Entsteht das Feld danach neu, und das tut es auf dieser Seite, steht es ohne sie da. Der Knopf oeffnete dann die gewoehnliche Dateiauswahl',
    'Jetzt haengen die Attribute am Feld selbst, und sie werden bei jedem Einhaengen noch einmal gesetzt. Zwei Wege zum selben Ziel sind hier richtig: Welcher davon in welchem Browser greift, soll nicht die Frage sein, an der ein Upload scheitert',
    'Ein stiller Fehler, und das ist die teure Sorte. Es gab keine Meldung, der Dialog ging auf, alles sah richtig aus. Ein Test haelt die Attribute jetzt fest',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
