// ─────────────────────────────────────────────────────────────────────────────
// Die Vertraulichkeitsvereinbarung in Fassung 3 (v0.528)
//
// Anlass: Eine Unterzeichnerin war bei einem Marktteilnehmer angestellt. Sie
// hat damit nichts verletzt, denn die Vorlage fragte nirgends danach. Genau
// das ist die Lücke, die Fassung 3 schliesst, zusammen mit fünf weiteren.
// Was sich ändert, steht in server/db/ndaVorlagePhalanx.js.
//
// Diese Migration tut nur eines: Sie legt die neue Fassung ab und setzt sie
// aktiv, die alte inaktiv. Sie rührt keine einzige unterzeichnete Vereinbarung
// an. Die liegen als PDF mit ihrem Fingerabdruck im Nachweis, und was jemand
// unterschrieben hat, wird nicht nachträglich umgeschrieben. Wer nach Fassung 2
// unterzeichnet hat, bleibt an Fassung 2 gebunden; wer neu unterzeichnet, an
// Fassung 3.
//
// Der Rückweg setzt wieder die vorige Fassung aktiv und löscht nichts.
// ─────────────────────────────────────────────────────────────────────────────

const VORLAGE = require('../ndaVorlagePhalanx');

exports.up = async function (knex) {
  const vorhanden = await knex('nda_templates')
    .where({ version: VORLAGE.version, name: VORLAGE.name }).first().catch(() => null);
  if (vorhanden) {
    // Schon da, etwa weil die Migration zweimal läuft. Dann nur sicherstellen,
    // dass sie die aktive ist.
    await knex('nda_templates').whereNot({ id: vorhanden.id }).update({ is_active: 0 });
    await knex('nda_templates').where({ id: vorhanden.id }).update({ is_active: 1 });
    return;
  }
  await knex('nda_templates').where({ is_active: 1 }).update({ is_active: 0 });
  await knex('nda_templates').insert({
    tenant_id: 1,
    name: VORLAGE.name,
    version: VORLAGE.version,
    court_venue: VORLAGE.court_venue,
    advisor_json: JSON.stringify(VORLAGE.advisor),
    preamble: VORLAGE.preamble,
    preamble_en: VORLAGE.preamble_en,
    titel: VORLAGE.titel,
    titel_en: VORLAGE.titel_en,
    sections_json: JSON.stringify(VORLAGE.sections),
    is_active: 1,
  });
};

exports.down = async function (knex) {
  await knex('nda_templates')
    .where({ version: VORLAGE.version, name: VORLAGE.name })
    .update({ is_active: 0 }).catch(() => {});
  const alt = await knex('nda_templates')
    .where('version', '<', VORLAGE.version).orderBy('version', 'desc').first().catch(() => null);
  if (alt) await knex('nda_templates').where({ id: alt.id }).update({ is_active: 1 });
};
