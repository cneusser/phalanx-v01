/**
 * Protokoll der Schwärzungen (v0.516).
 *
 * Anlass, wörtlich: „Ich möchte z. B. bei Faraday unbedingt die Daten
 * schwärzen bzw. unkenntlich machen."
 *
 * Diese Tabelle ist der Grund, warum das Schwärzen überhaupt verantwortbar
 * ist. Verändert wird gewachsener Text mitten im Satz, und zwar in Feldern,
 * die ein Interessent zu sehen bekommt. Ohne Protokoll wäre jeder Fehlgriff
 * endgültig, und niemand könnte später sagen, was dort einmal stand.
 *
 * Deshalb steht hier der Originaltext des ganzen Feldes, nicht nur der
 * ersetzte Name. Nur so lässt sich eine Rücknahme auch dann noch sauber
 * durchführen, wenn danach an anderer Stelle im selben Feld gearbeitet wurde:
 * Die Rücknahme prüft, ob der Ersatz noch dort steht, und tauscht ihn zurück.
 *
 * Ein Nebeneffekt, der bedacht sein will: Der Name verschwindet aus dem Text,
 * bleibt aber in dieser Tabelle. Das ist gewollt, denn sonst gäbe es keine
 * Rücknahme. Zugriff hat nur die Verwaltung, und wer eine Schwärzung
 * endgültig machen will, nimmt den Eintrag über die Löschfunktion der
 * Datenauskunft mit.
 *
 * Die Kennzeichnung „gewollt" nutzt dieselbe Tabelle. Manche Namen sollen
 * dastehen, etwa der des Beraters, und ein Bericht, der sie jede Woche erneut
 * meldet, wird irgendwann weggeklickt statt gelesen.
 */
exports.up = async function (knex) {
  const da = await knex.schema.hasTable('schwaerzungen').catch(() => false);
  if (!da) {
    await knex.schema.createTable('schwaerzungen', (t) => {
      t.increments('id').primary();
      t.integer('tenant_id').notNullable().defaultTo(1).references('id').inTable('tenants');
      t.integer('project_id').notNullable().references('id').inTable('projects').onDelete('CASCADE');

      // Wo genau. Die Tabelle wird bewusst als Text geführt und nicht als
      // Fremdschlüssel: Die Ziele liegen in fünf verschiedenen Tabellen, und
      // eine Liste erlaubter Werte steht ohnehin im Programm (schwaerzen.js).
      t.text('quelle_tabelle').notNullable();
      t.integer('quelle_id').notNullable();
      t.text('spalte').notNullable();
      t.text('pfad');                       // nur bei JSON-Feldern des Exposés
      t.integer('position');

      t.text('treffer').notNullable();      // was dort stand
      t.text('ersetzt_durch');              // was jetzt dort steht
      t.text('original');                   // der vollständige Text vorher
      t.text('art');                        // bekannt | anrede | titel | email | telefon
      // geschwaerzt | gewollt
      t.text('status').notNullable().defaultTo('geschwaerzt');
      t.text('begruendung');                // bei „gewollt": warum es dastehen darf

      t.integer('wer').references('id').inTable('users').onDelete('SET NULL');
      t.timestamp('wann', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.timestamp('zurueckgenommen_am', { useTz: true });
      t.integer('zurueckgenommen_von').references('id').inTable('users').onDelete('SET NULL');

      t.index('tenant_id'); t.index('project_id'); t.index(['quelle_tabelle', 'quelle_id']);
    });

    await knex.raw('ALTER TABLE schwaerzungen ENABLE ROW LEVEL SECURITY');
    await knex.raw('ALTER TABLE schwaerzungen FORCE ROW LEVEL SECURITY');
    await knex.raw(`
      CREATE POLICY tenant_isolation_schwaerzungen ON schwaerzungen
      FOR ALL
      USING (tenant_id = current_setting('app.tenant_id', true)::int)
      WITH CHECK (tenant_id = current_setting('app.tenant_id', true)::int)`);
  }
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('schwaerzungen');
};
