/** Changelog v0.522 (Personenpruefung). */
const ENTRY = {
  version: 'v0.522', released_on: '2026-12-03',
  title: 'Wer ist das, und darf der das sehen?',
  items: [
    'Anlass, wörtlich: „Frau Rutka, scheint bei der Nürnberg Messe zu arbeiten. Das darf eigentlich nicht passieren. Ich hätte Sie nicht freischalten dürfen." Das ist der teuerste Fehler, den diese Plattform zulassen kann: Ein Name aus dem Datenraum lässt sich zurückholen, ein Wettbewerber, der die Kundenliste gelesen hat, nicht',
    'Neu an jedem Kontakt der Knopf „Im Netz prüfen". Die Suche sammelt öffentlich auffindbare berufliche Angaben: Arbeitgeber, Funktion, Branche, und ob jemand für Presse, Verband, Messe, Behörde oder Beratung tätig ist',
    'Jede Angabe braucht eine Fundstelle mit Adresse. Was sich nicht belegen lässt, kommt nicht in die Akte, auch wenn das Modell es liefert. Ohne Fundstelle steht die Sicherheit auf „nichts gefunden", denn eine Angabe ohne Beleg ist genau die, der man in einer Akte am schnellsten glaubt',
    'Die Prüfung läuft ausschliesslich mit Websuche über Anthropic. Ein Sprachmodell ohne Netz kennt eine namentlich genannte Privatperson nicht und schreibt trotzdem etwas Plausibles hin. Eine erfundene Angabe, festgeschrieben und zur Grundlage einer Ablehnung gemacht, wäre schlimmer als keine Prüfung. Ohne passenden Schlüssel bleibt der Knopf deshalb aus',
    'Privates bleibt draussen: nichts zu Gesundheit, Familie, Religion, politischer Haltung, Vermögen, Herkunft oder Strafsachen. Auch dann nicht, wenn die Suche es findet',
    'Bewertet wird nicht von der Maschine. Sie meldet, was auffällt, etwa dass die angegebene Firma von der gefundenen abweicht. Die Entscheidung und die Begründung tragen Sie ein, und sie stehen getrennt vom Suchergebnis',
    'Jede Prüfung ist eine Momentaufnahme mit Datum und wird nie überschrieben. Wechselt jemand den Arbeitgeber, wird eine alte Prüfung nicht falsch, sondern alt, und das muss ihr anzusehen sein. Auch ein Fehlschlag wird festgehalten, sonst sieht „nicht geprüft" aus wie „nichts gefunden"',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
