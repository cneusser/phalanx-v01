// ─────────────────────────────────────────────────────────────────────────────
// Protokoll der Nachläufe nach Phalanx OS (v0.537)
//
// Der Nachlauf meldet den Bestand nach oben, in Rationen. Wer ihn zweimal
// startet, soll sehen können, was der erste Lauf getan hat, und wer ihn in
// einem halben Jahr liest, soll erkennen, warum drüben 2.800 und nicht 3.032
// Kontakte ankamen.
//
// Geschrieben wird je Lauf eine Zeile, auch für den Trockenlauf. Der
// Trockenlauf ist die Zusage „ich schreibe nichts"; dass er stattgefunden hat,
// ist trotzdem eine Tatsache, die ins Protokoll gehört.
// ─────────────────────────────────────────────────────────────────────────────

exports.up = async function (knex) {
  const da = await knex.schema.hasTable('phalanx_nachlauf_log');
  if (!da) {
    await knex.schema.createTable('phalanx_nachlauf_log', (t) => {
      t.increments('id').primary();
      t.integer('tenant_id').notNullable().defaultTo(1).references('id').inTable('tenants');
      t.text('art').notNullable();            // trocken | nachlauf
      t.integer('ration');
      t.integer('gemeldet').notNullable().defaultTo(0);
      t.integer('uebersprungen').notNullable().defaultTo(0);
      t.integer('fehler').notNullable().defaultTo(0);
      t.text('zahlen_json');
      t.integer('wer').references('id').inTable('users').onDelete('SET NULL');
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.index('tenant_id');
    });
    await knex.raw('ALTER TABLE phalanx_nachlauf_log ENABLE ROW LEVEL SECURITY');
    await knex.raw('ALTER TABLE phalanx_nachlauf_log FORCE ROW LEVEL SECURITY');
    await knex.raw(`
      CREATE POLICY tenant_isolation_phalanx_nachlauf_log ON phalanx_nachlauf_log
      USING (tenant_id = current_setting('app.tenant_id', true)::int)
      WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::int)`);
    // v0.564: Die Rechte nur vergeben, wenn es die Rolle schon gibt. Auf einer
    // frisch angelegten Datenbank entsteht sie erst nach den Migrationen, und
    // ein fehlgeschlagenes GRANT bricht in Postgres die ganze Transaktion ab.
    // Das `catch` hier half nicht: Der Fehler war da schon passiert, und jede
    // weitere Anweisung lief auf „current transaction is aborted". Gemessen am
    // 24.12.2026 beim Aufbau einer leeren Datenbank, der Start brach ab.
    await knex.raw(`
      DO $$ BEGIN
        IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'postgres_app') THEN
          GRANT SELECT, INSERT, UPDATE, DELETE ON phalanx_nachlauf_log TO postgres_app;
          GRANT USAGE, SELECT ON SEQUENCE phalanx_nachlauf_log_id_seq TO postgres_app;
        END IF;
      END $$;`);
  }
};

exports.down = async function (knex) {
  await knex.raw('DROP POLICY IF EXISTS tenant_isolation_phalanx_nachlauf_log ON phalanx_nachlauf_log');
  await knex.schema.dropTableIfExists('phalanx_nachlauf_log');
};
