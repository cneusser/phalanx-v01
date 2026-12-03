/**
 * Personenprüfungen (v0.522).
 *
 * Anlass, wörtlich: „Frau Rutka, scheint bei der Nürnberg Messe zu arbeiten.
 * Das darf eigentlich nicht passieren. Ich hätte Sie nicht freischalten
 * dürfen."
 *
 * Beim NDA gibt es hinterher eine Urkunde. Bei der Frage, ob jemand die
 * Unterlagen überhaupt sehen durfte, gab es bisher nichts: keine Spur davon,
 * ob jemand hingeschaut hat, und keine davon, was er gesehen hat. Diese
 * Tabelle hält beides fest, und zwar als Momentaufnahme.
 *
 * Momentaufnahme ist hier das tragende Wort. Eine Prüfung vom 3. Dezember sagt
 * etwas über den 3. Dezember. Wechselt jemand den Arbeitgeber, wird die Prüfung
 * nicht falsch, sie wird alt, und das muss ihr anzusehen sein. Deshalb wird
 * nie überschrieben: Jede Prüfung ist eine neue Zeile, und die Oberfläche zeigt
 * die jüngste mit ihrem Datum.
 *
 * ── Was hier bewusst steht und was nicht ───────────────────────────────────
 *
 * Gespeichert wird, was die Suche belegt hat, mit den Fundstellen. Ohne
 * Fundstelle kommt nichts in `ergebnis_json`; dafür sorgt utils/
 * personenpruefung.js, bevor etwas hier ankommt.
 *
 * Das sind personenbezogene Daten, die wir über jemanden sammeln, nicht von
 * ihm. Sie gehören deshalb in die Auskunft nach Art. 15 DSGVO und werden von
 * der Löschung nach Art. 17 miterfasst, genau wie die übrigen Felder des
 * Kontakts. Der Zweck ist eng: zu beurteilen, ob diese Person Zugang zu den
 * Unterlagen eines bestimmten Mandats erhalten soll.
 *
 * `vermerk` ist das Feld für den Menschen. Was Sie dort schreiben, ist die
 * eigentliche Entscheidung; das Übrige ist nur das Material dafür.
 */
exports.up = async function (knex) {
  const da = await knex.schema.hasTable('personenpruefungen').catch(() => false);
  if (!da) {
    await knex.schema.createTable('personenpruefungen', (t) => {
      t.increments('id').primary();
      t.integer('tenant_id').notNullable().defaultTo(1).references('id').inTable('tenants');
      t.integer('contact_id').references('id').inTable('crm_contacts').onDelete('CASCADE');
      t.integer('user_id').references('id').inTable('users').onDelete('SET NULL');
      // Das Mandat, um dessen Unterlagen es ging. Ohne Mandat ist die Frage
      // „darf der das sehen" nicht zu beantworten.
      t.integer('project_id').references('id').inTable('projects').onDelete('SET NULL');

      t.text('name');                       // wie gesucht wurde
      t.text('ergebnis_json');              // das belegte Ergebnis
      t.text('rolle');                      // unternehmen | presse | verband | messe | behoerde | beratung | unbekannt
      t.text('sicherheit');                 // sicher | unsicher | nichts gefunden
      t.integer('fundstellen').defaultTo(0);
      t.text('modell');
      t.text('fehler');                     // wenn die Suche scheiterte, steht hier warum

      // Die Entscheidung des Menschen, getrennt vom Material.
      // offen | unbedenklich | bedenken | abgelehnt
      t.text('bewertung').notNullable().defaultTo('offen');
      t.text('vermerk');

      t.integer('wer').references('id').inTable('users').onDelete('SET NULL');
      t.timestamp('wann', { useTz: true }).notNullable().defaultTo(knex.fn.now());

      t.index('tenant_id'); t.index('contact_id'); t.index('user_id'); t.index('project_id');
    });

    await knex.raw('ALTER TABLE personenpruefungen ENABLE ROW LEVEL SECURITY');
    await knex.raw('ALTER TABLE personenpruefungen FORCE ROW LEVEL SECURITY');
    await knex.raw(`
      CREATE POLICY tenant_isolation_personenpruefungen ON personenpruefungen
      FOR ALL
      USING (tenant_id = current_setting('app.tenant_id', true)::int)
      WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::int)`);
  }
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('personenpruefungen');
};
