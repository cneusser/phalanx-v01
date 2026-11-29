/** Changelog v0.517 (Nachfassen aus dem Bericht heraus). */
const ENTRY = {
  version: 'v0.517', released_on: '2026-11-29',
  title: 'Aus „Was hängt" wird eine Nachricht',
  items: [
    'Der Bericht „Was hängt" nannte seit v0.514 die Fälle und liess den Leser damit allein. Bei FARADAY sind das 201 Personen, und 201 Mal den Kontakt suchen, das Mandat nachschlagen und von vorn formulieren macht niemand zweimal',
    'Je Zeile ein Knopf „Nachfassen". Er öffnet einen Entwurf, der zur Stufe passt: Auf der Ansprache eine Frage nach dem Interesse, beim offenen Datenraum eine Frage zur Sache, bei fehlender Vereinbarung eine Frage, was im Weg steht. Betreff und Text sind änderbar, versendet wird erst auf Klick',
    'Jeder Entwurf macht ein Nein leicht. Wer nach Monaten nicht geantwortet hat, soll absagen können, ohne sich zu rechtfertigen. Eine Liste, die nicht kürzer wird, schaut sich sonst niemand an. Keine Frist, keine letzte Gelegenheit, keine erfundene Knappheit',
    'Die Dauer steht neben dem Entwurf, nicht darin. „Seit 162 Tagen" liest sich wie ein Vorwurf und ist obendrein unsere Zahl: Der Empfänger erinnert sich an eine Mail, nicht an einen Zähler',
    'Wer der Ansprache widersprochen hat, bekommt gar keinen Entwurf, mit Begründung statt Textfeld. Erst zu schreiben und beim Senden abzulehnen wäre der Ablauf, bei dem irgendwann jemand den Widerspruch umgeht, weil der Text ja schon dasteht',
    'Versendet wird über dieselbe Strecke wie jede andere Nachricht im CRM. Einwilligung, Gesprächsverlauf und Mandatshistorie sind damit weiterhin nur an einer Stelle geregelt',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
