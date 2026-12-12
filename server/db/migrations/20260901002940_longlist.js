// ─────────────────────────────────────────────────────────────────────────────
// Die Longlist bekommt die zwei Felder, die ihr fehlten (v0.540)
//
// Die Stufen gibt es seit v0.302: 0 heisst „Longlist zur Freigabe", 1 heisst
// „Shortlist freigegeben". Geführt wurde die Liste trotzdem in Excel, und zwar
// aus einem einfachen Grund: Im Board liess sich eine Zeile verschieben, aber
// nicht bewerten und nicht mit einer Begründung aussortieren. Genau das ist die
// Arbeit an einer Longlist. Alles, was davor entschieden wurde, kam beim
// Import nicht mit.
//
// Zwei Spalten, mehr braucht es nicht:
//
//   passung           hoch | mittel | niedrig, die eigene Einschätzung
//   longlist_notiz    warum jemand draufsteht oder warum nicht mehr
//
// Keine neue Tabelle. Eine Longlist ist die frühe Form derselben Sache, die
// später der Funnel zeigt; eine zweite Tabelle wäre eine zweite Wahrheit, und
// spätestens beim ersten Abgleich wüsste niemand mehr, welche gilt.
// ─────────────────────────────────────────────────────────────────────────────

exports.up = async function (knex) {
  const add = async (name, bauen) => {
    const da = await knex.schema.hasColumn('crm_deal_parties', name).catch(() => false);
    if (!da) await knex.schema.alterTable('crm_deal_parties', bauen);
  };
  await add('passung', (t) => t.text('passung'));
  await add('longlist_notiz', (t) => t.text('longlist_notiz'));
};

exports.down = async function () {
  // Die Spalten bleiben stehen. Eine Einschätzung und eine Begründung sind
  // Arbeit, die jemand geleistet hat; sie wird nicht weggeworfen, nur weil
  // eine Fassung zurückgenommen wird.
};
