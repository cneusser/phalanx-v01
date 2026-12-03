/** Changelog v0.524 (Spur je Person). */
const ENTRY = {
  version: 'v0.524', released_on: '2026-12-04',
  title: 'Was jemand getan hat, an einer Stelle',
  items: [
    'Anlass, wörtlich: „wo überall der User geklickt hat, welche Dokumente er angesehen oder heruntergeladen hat. Das möchte ich für alle haben."',
    'Aufgezeichnet war das längst, nur an fünf Stellen gleichzeitig: Seiten im Aktivitätsprotokoll, Dokumente im Zugriffsprotokoll des Datenraums, versendete Mails im Ausgangsbuch, Antworten im Gesprächsverlauf, Unterschriften bei den NDA-Vorgängen. Jede Liste für sich beantwortet die Frage nicht, und wer sie von Hand zusammensucht, tut es einmal',
    'Unter Berichte steht jetzt „Was jemand getan hat": erst alle Interessenten mit ihren Zahlen, dann je Person der vollständige Verlauf nach Zeit sortiert',
    'Dokumente stehen mit Namen da, nicht als Zahl. „14 Dateien geöffnet" ist eine andere Auskunft als „hat die Kundenliste heruntergeladen, sonst nichts". Ansicht und Download bleiben getrennt',
    'Abgewiesene Versuche werden eigens gezählt und rot gezeigt. Dass jemand an eine gesperrte Unterlage wollte, ist in einem Verkaufsprozess die interessantere Beobachtung als ein geglückter Abruf',
    'Bewertet wird nicht. Viele Zugriffe sind kein Verdacht, sondern die häufigste Form von Interesse',
    'Jeder Blick in eine Spur steht selbst im Prüfpfad. Bei einem Werkzeug, das so genau zeigt, was einzelne Menschen getan haben, wäre alles andere nicht vertretbar',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
