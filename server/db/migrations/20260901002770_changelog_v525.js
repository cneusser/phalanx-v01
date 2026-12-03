/** Changelog v0.525 (Hinweis vor der Datenraumfreigabe). */
const ENTRY = {
  version: 'v0.525', released_on: '2026-12-04',
  title: 'Die Freigabe erinnert an die Prüfung',
  items: [
    'Die Personenprüfung gibt es seit v0.522, aber sie war ein Knopf, an den man denken muss. Bei einer Freigabe denkt niemand daran: Da hat man es eilig. Genau daran lag der Fall, der sie ausgelöst hat',
    'Vor der Datenraumfreigabe steht jetzt, ob eine abgeschlossene Prüfung vorliegt. Fehlt sie, sagt es die Rückfrage, und der Hinweis steht auch neben dem Knopf. Ist sie mit Bedenken oder als abgelehnt vermerkt, wird der Vermerk mitgezeigt',
    'Gesperrt wird nicht. Wer den Interessenten persönlich kennt, soll nicht erst eine Websuche anstossen müssen. Festgehalten wird dafür im Prüfpfad, wenn ohne Prüfung freigegeben wurde',
    'Eine gescheiterte Prüfung zählt nicht als Prüfung. Sonst wäre ein Fehlversuch ein Freibrief, und das wäre der gefährlichste Ausgang',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
