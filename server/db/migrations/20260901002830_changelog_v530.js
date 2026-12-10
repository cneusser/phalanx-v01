/** Changelog v0.530 (Bereiche statt Reiterzeile). */
const ENTRY = {
  version: 'v0.530', released_on: '2026-12-10',
  title: 'Der Verwaltungsbereich bekommt eine Ordnung',
  items: [
    'Anlass, wörtlich: „Aktuell ist es zwischen Dashboards eine Zeile mit vielen Optionen versteckt. Ich finde das zu kompliziert und nicht zielführend."',
    'Einundzwanzig Reiter nebeneinander sind keine Navigation, sondern eine Liste, und weil sie nicht auf den Schirm passte, lag die Hälfte hinter einem Rollbalken. Jetzt steht links eine Leiste mit fünf Bereichen: Überblick, Mandate, Menschen, Ansprache, Haus. Dieselbe Ordnung wie in Phalanx OS, damit man beim Wechsel nicht umdenken muss',
    'Die Zuordnung steht in einer einzigen Datei. Eine neue Ansicht bekommt dort eine Zeile und erscheint damit in der Leiste, in der Kopfzeile und im Nutzungsbericht',
    'Was in der Zählung über eine Woche nie geöffnet wurde, steht nicht mehr in der Leiste: Pipeline, Nachfolge, Mailvorlagen, Mail-Ausgang, Bewertungs-Leads, ausführliche Bewertungen, Multiples, Feedback und Fassungen. Gelöscht ist nichts. Sie bleiben über „Weitere Ansichten" am Fuß der Leiste und über die Adresse erreichbar, etwa /admin?tab=multiples. Der Prüfpfad bleibt sichtbar, obwohl er in der Woche nicht vorkam: Wer ihn braucht, braucht ihn sofort',
    'Der gewählte Reiter steht jetzt in der Adresse. Eine Ansicht lässt sich damit verlinken und übersteht das Neuladen',
    'Die acht Kennzahlen standen bisher über jedem Reiter, farbig und mit Warnzeichen. Sie gehören zur Übersicht, nicht über die Nutzerliste. Jetzt stehen sie dort, in einer ruhigen Zeile, in einer Schriftfarbe',
    'Die Emojis sind aus dem Verwaltungsbereich verschwunden. Schloss, Blatt, Sprechblase, Auge, Sanduhr, Papierkorb und Haken waren das deutlichste Merkmal dessen, was von aussen als maschinell gemacht gelesen wird. An ihrer Stelle stehen Worte',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
