/**
 * Der Absagegrund gehört an den Beteiligten (v0.553)
 *
 * Anlass, sinngemäss: „Ich habe im Deal-Funnel auch Interessenten, die
 * aussteigen. Die verschwinden aktuell einfach."
 *
 * Sie verschwinden nicht wirklich, sie werden nur ausgeblendet. Das ist fast
 * dasselbe, und für die Frage, die im Gespräch mit dem Verkäufer kommt, ist es
 * genau dasselbe: „Warum hat Rigeto eigentlich abgesagt?" Wer darauf keine
 * Antwort hat, wirkt, als habe er den Prozess nicht im Griff.
 *
 * Zwei Felder, mehr braucht es nicht. Beide bleiben stehen, auch wenn jemand
 * später zurückgeholt wird: Die Frage nach dem Warum kommt Monate später, und
 * dann zählt, was damals galt.
 */
exports.up = async function (knex) {
  const hat = async (spalte) => knex.schema.hasColumn('crm_deal_parties', spalte);
  if (!(await hat('absage_grund'))) {
    await knex.schema.alterTable('crm_deal_parties', (t) => {
      t.text('absage_grund');
    });
  }
  if (!(await hat('absage_am'))) {
    await knex.schema.alterTable('crm_deal_parties', (t) => {
      t.timestamp('absage_am', { useTz: true });
    });
  }
  // Wer schon ausgestiegen ist, bekommt kein erfundenes Datum und keinen
  // erfundenen Grund. „Unbekannt" ist hier die ehrliche Antwort, und sie
  // steht in der Oberfläche als solche.
};

/** Zurück nimmt die Spalten nicht weg: Ein Grund, der einmal da war, geht nicht verloren. */
exports.down = async function () {};
