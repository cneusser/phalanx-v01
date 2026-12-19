/** Changelog v0.557 (man muss sehen, dass es weitergeht). */
const ENTRY = {
  version: 'v0.557', released_on: '2026-12-19',
  title: 'Ein halber Knopf am Rand sieht aus wie ein Fehler',
  items: [
    'Seit v0.556 wird nichts mehr abgeschnitten, die Tabelle laesst sich schieben. Gemeldet wurde trotzdem wieder „wird hinten abgeschnitten", und zu Recht: macOS blendet Rollbalken aus, solange niemand scrollt. Zu sehen war ein halber Knopf am Rand und nichts, was auf den Weg dorthin hinweist',
    'Ein Hinweis, den man erst findet, wenn man ihn nicht mehr braucht, ist keiner. Der Rollbalken bleibt deshalb stehen, schmal und ruhig',
    'Dazu ein Schatten am Rand, solange dort noch etwas liegt. Er verschwindet von selbst, sobald man am Ende angekommen ist, und ist damit der ehrlichere Hinweis als jeder Text',
    'Der Verwaltungsbereich nutzt jetzt bis zu 1680 Pixel statt 1340. Auf einem grossen Bildschirm blieb rechts Weissraum, waehrend die Tabelle innen schob. Mehr als das wird es nicht: Eine Zeile, die ueber zwei Meter Bildschirm laeuft, liest niemand',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
