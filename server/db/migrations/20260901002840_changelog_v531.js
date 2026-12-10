/** Changelog v0.531 (Gestaltungsregelwerk fuer den angemeldeten Bereich). */
const ENTRY = {
  version: 'v0.531', released_on: '2026-12-10',
  title: 'Eine Regel für den angemeldeten Bereich',
  items: [
    'Anlass, wörtlich: „Weiterhin wird sich darüber beschwert, dass CapitalMatch ein wenig nach AI Slop aussieht." Der Eindruck entsteht nicht an einer Stelle. Er entsteht dadurch, dass dieselbe Tabelle an acht Stellen acht Mal leicht anders aussieht, weil jede Stelle ihre eigenen Farben und Abstände mitbrachte',
    'Die öffentlichen Seiten hatten seit v0.409 ein Regelwerk, der angemeldete Bereich keines. Jetzt gibt es arbeitsflaeche.css: zwei Farben statt acht, Linien statt Schatten und Rundungen, eine Tabellenform, drei Knopfformen, vier Kennzeichen für Zustände, die wirklich etwas bedeuten',
    'Die Regel liegt bewusst neben der Marke und nicht darin. Eine Seite, die überzeugen soll, braucht grosse Typografie und Weissraum. Eine Seite, an der acht Stunden gearbeitet wird, braucht Dichte und Ruhe',
    'Umgestellt sind der Rahmen, die Leiste, die Zahlenzeile, die Meldungen und die beiden meistbenutzten Reiter: Nutzer und NDA-Anfragen. Dort stehen jetzt keine eigenen Farbwerte mehr, sondern Klassen',
    'Aus Status-Kacheln in fünf Farbpaaren sind vier Kennzeichen geworden: ruhig, wartend, gut, ernst. Mehr Abstufungen hat ein Vorgang nicht, und mehr Farben sagen nichts dazu',
    'Der Prüfstand rechnet die Oberfläche gegen das Regelwerk: Jede benutzte Klasse muss es geben, die umgestellten Reiter dürfen keine eigenen Farben setzen, und die Regel darf nicht in die öffentlichen Seiten auslaufen',
    'Die übrigen Reiter, der Datenraum und das CRM folgen in den nächsten Fassungen, Reiter für Reiter',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
