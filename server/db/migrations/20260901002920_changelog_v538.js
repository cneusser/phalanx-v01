/** Changelog v0.538 (das Exposé wird auf Anonymität geprueft). */
const ENTRY = {
  version: 'v0.538', released_on: '2026-12-12',
  title: 'Das Exposé wird geprüft, nicht nur bestätigt',
  items: [
    'Anlass, wörtlich: „Expose darf in Zukunft nur noch anonym sein." Der Satz fiel, nachdem eine Unterzeichnerin das Exposé gelesen hatte, von der sich hinterher herausstellte, dass sie bei einem Marktteilnehmer arbeitet. Sie hat nichts verletzt. Das Exposé hat ihr alles gesagt',
    'Vor der Veröffentlichung stand bisher ein Häkchen: „Anonymisierung bestätigt". Ein Häkchen prüft nichts. Es verschiebt die Verantwortung auf den, der es setzt, und das ist bei fünfzig Abschnitten um elf Uhr abends keine Prüfung',
    'Geprüft wird jetzt beides. Personen: Namen aus dem Kontaktbestand des Mandats und die Muster, die fast immer eine Person bezeichnen. Die Identität des Unternehmens: Firmenname samt seiner sprechenden Bestandteile, Standort, Web-Adresse und der echte Projektname aus Phalanx OS, der in keiner Oberfläche steht, beim Abschreiben aber leicht in einen Abschnitt wandert',
    'Rechtsformen allein sind kein Fund. „GmbH" oder „Holding" zu melden wäre Lärm, und eine Prüfung mit Falschmeldungen wird nach einer Woche weggeklickt',
    'Wer trotz Fundstellen veröffentlichen will, nennt den Grund. Es gibt kein Weiterklicken ohne Wort, und die Begründung steht mit Wortlaut und Zahl der Fundstellen im Prüfpfad. Manches gehört mit Absicht hinein, etwa der Name der Beratung',
    'Geraten wird nichts. Kundennamen lassen sich ohne Vergleichsliste nicht von anderen Eigennamen unterscheiden; gefunden wird nur, was das System ohnehin weiss. Das steht auch so in der Meldung, wenn nichts gefunden wurde',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
