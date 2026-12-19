/** Changelog v0.562 (Clean Team: ansehen, nicht mitnehmen). */
const ENTRY = {
  version: 'v0.562', released_on: '2026-12-19',
  title: 'Vertrauliches wird angesehen, nicht mitgenommen',
  items: [
    'Gewuenscht, woertlich: „Cleanteam moechte ich gesondert freigeben und auf keinen Fall herunterladbar machen."',
    'Vertrauliche Unterlagen sind fuer Interessenten ab sofort grundsaetzlich nicht ladbar. Bisher konnte eine Freigabe der Stufe „laden" den ganzen Zweig oeffnen; damit hing der Schutz der Gehaltsliste daran, dass im Freigabefenster niemand das falsche von zwei Wahlfeldern anklickt. Die Regel sitzt jetzt am Objekt',
    'Die Regel steht an vier Ausgaengen, nicht an einem: Download, Vorschau, Archiv und Freigabe. Auch der Weg ueber „inline" ist zu, der bisher die Datei ungestempelt ausgeliefert hat',
    'Gesehen wird nur mit Wasserzeichen auf den Betrachter, und jeder Blick steht im Protokoll. Scheitert das Wasserzeichen, gibt es keine Ansicht: lieber nichts zeigen als etwas ohne Spur',
    'Eine vertrauliche Tabelle laesst sich nicht stempeln und wird Interessenten deshalb gar nicht angezeigt. Wer sie braucht, bekommt sie von der Beratung',
    'Im Freigabefenster gibt es bei vertraulichen Objekten nur noch „ansehen". Waehlt jemand ueber die Schnittstelle trotzdem „laden", wird die Freigabe als Ansicht gesetzt und das gesagt',
    'Neu: eine Liste aller Freigaben eines Mandats, im Datenraum unter „Freigaben". Sie nennt Empfaenger, Objekt mit Pfad, Umfang, wer sie wann erteilt hat und wie oft seither angesehen wurde. Entzogen wird aus derselben Liste, der Zugang endet sofort',
    'Bisher stand jede Freigabe nur im Fenster ihres Objekts. Wer wissen wollte, wer gerade ins Clean Team sehen darf, musste jeden Ordner einzeln oeffnen. Eine Zusage an den Verkaeufer, die man nicht nachsehen kann, ist keine',
    'Das Haus kommt unveraendert heran: Wer das Mandat fuehrt, muss die Unterlagen bearbeiten koennen. Jeder Zugriff steht im Protokoll',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
