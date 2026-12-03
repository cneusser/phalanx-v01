/** Changelog v0.523 (Personenpruefung nachgebessert). */
const ENTRY = {
  version: 'v0.523', released_on: '2026-12-03',
  title: 'Die Personenprüfung findet jetzt etwas',
  items: [
    'Der erste echte Lauf scheiterte zweimal, und beide Gründe standen im Protokoll. Das ist der Zweck des Protokolls, aber es waren zwei Fehler von mir',
    'Erstens lief die Prüfung mit dem Modell der Feldvorschläge, weil sie es übernahm, wenn kein eigenes gesetzt war. Dort stand ein kleines, schnelles Modell, gewählt für die Aufgabe „schlage eine Branche zu einer bekannten Firma vor". Eine Recherche über mehrere Suchläufe, bei der jede Angabe belegt und jede Namensgleichheit angezweifelt werden muss, ist eine andere Arbeit. Das Modell wird nicht mehr geerbt',
    'Zweitens liess sich die Antwort nicht lesen. Nach einer Websuche kommt kein nacktes JSON, sondern Fliesstext mit dem Ergebnis darin, und die erste Fassung nahm alles zwischen der ersten und der letzten geschweiften Klammer. Jetzt wird von hinten gesucht und nach Klammern gezählt',
    'Die Fundstellen kommen zusätzlich aus dem Protokoll der Suche selbst, nicht nur aus der Angabe des Modells. Was das Modell als Fundstelle nennt, ist eine Behauptung; welche Seiten die Suche aufgerufen hat, ist eine Tatsache',
    'Lässt sich das Ergebnis trotzdem nicht auswerten, gilt das nicht mehr als Totalausfall: Die aufgerufenen Seiten werden angezeigt, damit Sie selbst hineinsehen können',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
