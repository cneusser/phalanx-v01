/** Changelog v0.527 (Zustellung der Vertragsexemplare). */
const ENTRY = {
  version: 'v0.527', released_on: '2026-12-04',
  title: 'Haben alle ihr Vertragsexemplar',
  items: [
    'Bei einer unterzeichneten Vereinbarung stand die Benachrichtigung im Mailprotokoll als nicht zugestellt. Die Vereinbarung ist dadurch nicht unwirksam, denn sie kommt mit der Bestätigung auf der Plattform zustande, nicht mit der Mail. Ein Exemplar in der Hand des Unterzeichners ist als Nachweis aber mehr wert als eines, das nur hier liegt',
    'Die Frage danach war: bei wem noch. Sie liess sich bisher nur Zeile für Zeile im Mailprotokoll beantworten. Jetzt gibt es dafür einen Bericht über alle Mandate',
    'Unterschieden wird zwischen „Zustellung gescheitert" und „kein Versand verzeichnet". Im ersten Fall hat es jemand versucht und es ging nicht, im zweiten wurde nichts versucht. Wer nachfasst, braucht diesen Unterschied',
    'Hinter jeder offenen Zeile steht ein Knopf, der das Exemplar erneut zustellt. Unterzeichnet wird dabei nichts Neues, die Urkunde und ihr Fingerabdruck bleiben unverändert',
    'Beim Unterzeichnen schreibt die Plattform jetzt Person und Mandat zur Mail mit. Beim älteren Bestand fehlen diese Angaben; dort ordnet der Bericht über den Betreff zu und sagt in der Zeile, dass die Zuordnung die schwächere ist',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
