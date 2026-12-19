/** Changelog v0.556 (Formatierung und schmale Geräte). */
const ENTRY = {
  version: 'v0.556', released_on: '2026-12-19',
  title: 'Nichts wird mehr abgeschnitten',
  items: [
    'Gemeldet an der Nutzerliste: Die Spalte „Vereinbarungen" lag halb unter dem Rand. Nachgemessen statt geschaetzt: Bei 820 Pixeln Fensterbreite war die Tafel 800 breit, ihr Platz 515. Alles darueber war weg, ohne Hinweis und ohne Weg dorthin',
    'Eine Tabelle, die breiter ist als ihr Platz, laesst sich jetzt schieben statt zu verschwinden. Das ist ehrlicher, als Spalten wegzulassen: Wer sie braucht, findet sie',
    'Ein langer Name sprengt die Zeile nicht mehr. Der Werbeeintrag in der Liste bestand aus einem ganzen Satz mit Adresse, und weil eine Zeichenkette ohne Leerzeichen nicht umbricht, wuchs die Zeile auf 190 Pixel. Namen haben nun eine Obergrenze und duerfen notfalls im Wort umbrechen',
    'Auf schmalen Geraeten legt sich die Seitenleiste des Verwaltungsbereichs ueber den Inhalt statt neben ihn. Sie war 212 Pixel breit; auf einem Telefon blieben damit 178 Pixel fuer alles Uebrige, und das ist keine Ansicht mehr',
    'Verkleinert wird nichts. Eine Tabelle, die man nur mit Lupe liest, ist keine Loesung, sondern eine Ausrede. Stattdessen ruecken Zellen und Koepfe enger, und Kennzahlen stehen zu zweit statt zu viert nebeneinander',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
