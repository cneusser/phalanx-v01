/** Changelog v0.537 (Kontakte nach Phalanx OS melden). */
const ENTRY = {
  version: 'v0.537', released_on: '2026-12-11',
  title: 'Ein Kontakt, der hier entsteht, kommt jetzt oben an',
  items: [
    'Nachgeprüft an einem Beispiel: hier angelegt, in Phalanx OS null Treffer. Der Grund stand im Entwurf, nicht im Code. Der Weg nach oben war als Statusmeldung gedacht und wurde nur betreten, wenn jemand ein Plattformkonto bekam, sich registrierte oder eine Einladung annahm. Ein Kontakt, den jemand im CRM anlegt, blieb hier',
    'Jetzt meldet jeder Weg: Oberfläche, Excel- und CSV-Import, LinkedIn-Kandidaten, eingelesene Anschreiben, Leads. Dazu die Änderung eines Feldes, das drüben ankommt, und die Zuordnung zu einer Firma. Eine Notiz oder eine Einwilligung bewegt nichts: Das geht die Gegenstelle nichts an',
    'Gemeldet wird nur, wer eine Anschrift hat: eine E-Mail-Adresse, oder Nachname und Firma. Anonymisierte, Namenlose und Platzhalter wie „k. A." bleiben hier. Der Grund ist nüchtern: Was drüben einmal steht, kann von hier aus niemand mehr wegräumen, und das soll auch so bleiben',
    'Für den Bestand gibt es einen eigenen Lauf in der Verwaltung, mit Trockenlauf davor. Der Trockenlauf schreibt nichts und nennt vier Zahlen; der Nachlauf arbeitet in Rationen, ist abbrechbar und nimmt niemanden zweimal. Beides steht mit Zeitpunkt und Person im Protokoll',
    'Phalanx OS bleibt der Master. Von hier aus gibt es keinen Weg, dort etwas zu ändern, zu löschen oder zusammenzuführen, und es soll keiner entstehen. Der Käufertyp gehört in die Standmeldung und nicht in die Kontaktmeldung; unsere Notizen gehen gar nicht hinaus, weil sie Mandatsnamen tragen',
    'Die Kennung, die die Gegenstelle zurückgibt, wird jetzt am Kontakt festgehalten. Ohne sie blieb der Weg eine Einbahnstrasse: Die Standmeldung setzt sie voraus, und ein hier entstandener Kontakt hätte nie eine bekommen',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
