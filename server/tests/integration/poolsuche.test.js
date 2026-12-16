// ─────────────────────────────────────────────────────────────────────────────
// Wo steckt diese Person? (v0.548)
//
// Anlass: Ein Mandant stand in Phalanx OS, trug das richtige Schlagwort, der
// Vollabgleich lief, und hier kam er trotzdem nicht an. Ab diesem Punkt war
// Raten das einzige Werkzeug. Zwischen zwei Systemen ist das besonders teuer,
// weil jede Seite nur die eigene Haelfte sieht.
//
// Geprueft wird deshalb nicht die Anzeige, sondern der Schluss, den die Suche
// zieht. Drei Lagen, drei verschiedene Befunde, und jeder zeigt auf eine
// andere Seite.
const { suchePerson } = require('../../sync/phalanxpool');

let fail = 0;
const ok = (name, cond, zusatz) => {
  console.log((cond ? '✓' : '✗ FEHLER') + ' ' + name + (zusatz && !cond ? `  [${zusatz}]` : ''));
  if (!cond) fail++;
};

// Die Konfiguration muss stehen, sonst bricht die Suche vorher ab.
process.env.PHALANX_OS_CLIENT_ID = process.env.PHALANX_OS_CLIENT_ID || 'pruefstand';
process.env.PHALANX_OS_CLIENT_SECRET = process.env.PHALANX_OS_CLIENT_SECRET || 'pruefstand';

const NOPENS = { id: 4711, first_name: 'Dirk', last_name: 'Nopens', company: 'e*Message',
  emails: ['d.nopens@emessage.de'] };
const ANDERE = { id: 4712, first_name: 'Maja', last_name: 'Markovic', emails: ['maja@example.invalid'] };

/** Ein Pool, der die Person nur unter bestimmten Abfragen herausgibt. */
const poolMit = (zuordnung) => ({
  async getContacts({ tag, offset = 0 }) {
    if (offset > 0) return [];
    const schluessel = tag || '__ohne__';
    return zuordnung[schluessel] || [];
  },
});

(async () => {
  // ── Der Pool liefert sie unter einem unserer Schlagworte ────────────────
  {
    const r = await suchePerson('d.nopens@emessage.de', {
      client: poolMit({ __ohne__: [NOPENS, ANDERE], 'LI:Unternehmer/GF': [NOPENS] }),
    });
    ok('der Treffer steht beim Schlagwort',
      r.abschnitte.find((a) => a.tag === 'LI:Unternehmer/GF')?.treffer.length === 1,
      JSON.stringify(r.abschnitte.map((a) => [a.titel, a.treffer.length])));
    ok('und der Befund zeigt auf diese Seite', /Verarbeitung hier/.test(r.befund), r.befund);
    ok('die fremde Person ist nicht dabei',
      !JSON.stringify(r.abschnitte).includes('Markovic'), '');
  }

  // ── Der Pool kennt sie, aber unter keinem unserer Schlagworte ───────────
  {
    const r = await suchePerson('nopens', {
      client: poolMit({ __ohne__: [NOPENS], 'LI:Unternehmer/GF': [] }),
    });
    ok('ohne Schlagwort ist sie da',
      r.abschnitte.find((a) => a.tag === null)?.treffer.length === 1, JSON.stringify(r.abschnitte[0]));
    ok('der Befund zeigt auf das Schlagwort', /Schlagwort/.test(r.befund) && !/Verarbeitung hier/.test(r.befund), r.befund);
  }

  // ── Der Pool kennt sie gar nicht ────────────────────────────────────────
  {
    const r = await suchePerson('nopens', { client: poolMit({}) });
    ok('kein Treffer, nirgends', r.abschnitte.every((a) => a.treffer.length === 0), '');
    ok('der Befund zeigt auf die andere Seite', /liefert diese Person nicht/.test(r.befund), r.befund);
  }

  // ── Ein Fehler je Abfrage macht die Suche nicht wertlos ─────────────────
  {
    const kaputt = {
      async getContacts({ tag }) {
        if (tag === 'LI:Investor/Kapital') throw new Error('Pool-Lesen fehlgeschlagen (503)');
        return tag ? [] : [NOPENS];
      },
    };
    const r = await suchePerson('nopens', { client: kaputt });
    const mitFehler = r.abschnitte.find((a) => a.fehler);
    ok('der Fehler steht an seiner Abfrage', !!mitFehler && /503/.test(mitFehler.fehler), JSON.stringify(mitFehler));
    ok('die uebrigen Abfragen laufen trotzdem',
      r.abschnitte.find((a) => a.tag === null)?.treffer.length === 1, '');
  }

  // ── Zu kurz wird abgewiesen ─────────────────────────────────────────────
  {
    const r = await suchePerson('no', { client: poolMit({}) });
    ok('unter drei Zeichen wird nicht gesucht', !!r.fehler, JSON.stringify(r));
  }

  console.log(fail ? `\n${fail} Fehler` : '\nAlles grün');
  process.exit(fail ? 1 : 0);
})();
