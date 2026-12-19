/** Changelog v0.554 (Werberoboter an der Anmeldung). */
const ENTRY = {
  version: 'v0.554', released_on: '2026-12-19',
  title: 'Die Nutzerliste ist kein Werbeblock',
  items: [
    'Gemeldet: zahlreiche neue Registrierungen, einige wenige echt, die meisten Werbung. In der Liste standen Namen, die aus einer Kurz-URL und einem Bonusversprechen bestanden',
    'Hereingekommen sind sie durch eine Tuer, die wir selbst offen gelassen haben: Der Bot-Test laesst ein Ersatzkennwort durch, wenn das Widget beim Nutzer nicht laden konnte. Das war fuer Menschen mit blockierendem Browser gedacht; ein Roboter schickt dasselbe Kennwort einfach mit',
    'Die Anmeldung prueft jetzt nicht, ob jemand ein Roboter ist, sondern ob der Eintrag Werbung ist. Das ist die leichtere und verlaesslichere Frage: Ein Mensch schreibt keine Adresse in sein Namensfeld',
    'Die Absage nennt den Grund bewusst nicht. Wer eine Liste abzuarbeiten versucht, soll nicht lernen, welches Wort er weglassen muss. Im Protokoll steht er',
    'In der Uebersicht steht ein Bericht ueber die Werbeeintraege, die schon da sind, mit Begruendung je Zeile. Entfernt wird nur, was keine Spuren hat: keine Vereinbarung, kein Mandat, keine Nachricht. Alles andere bleibt stehen und wird genannt',
    'Der Filter ist bewusst zurueckhaltend. Ein echter Interessent, den eine Regel abweist, kostet ein Mandat; ein Werbeeintrag zu viel in der Liste kostet einen Klick. Der Pruefstand haelt elf echte Namen dagegen, darunter Firmen mit Ziffern und Namen aus mehreren Sprachraeumen',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
