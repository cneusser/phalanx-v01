// ─────────────────────────────────────────────────────────────────────────────
// Die Nummer vor dem Ordnernamen (v0.545)
//
// Gemeldet nach dem ersten vollstaendigen Upload des eigenen VDR: Jeder der
// sieben Bereiche stand anschliessend zweimal da, mit demselben sichtbaren
// Namen. Woertlich: „Das geht natuerlich gar nicht."
//
// Die Ursache war eine Unstimmigkeit zwischen Anzeige und Vergleich: Die
// Oberflaeche blendet ein fuehrendes „1 ", „2. " oder „3) " seit jeher aus,
// weil es eine Sortierhilfe ist. Verglichen wurde beim Anlegen aber mit
// Praefix. „1 Transaktion" vom Laufwerk fand das vorhandene „Transaktion"
// deshalb nicht.
//
// Geprueft wird beides: dass keine neue Dublette mehr entsteht, und dass die
// bereits entstandenen sich zusammenfuehren lassen, ohne dass etwas verloren
// geht.
// ─────────────────────────────────────────────────────────────────────────────

const { hochfahren, zaehler } = require('./lauf');

const PORT = 5627;

(async () => {
  const { db, ruf, alsNutzer, mandat } = await hochfahren({ port: PORT });
  const { ok, schluss } = zaehler();

  const admin = await db.get("SELECT * FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1");
  const tAdmin = alsNutzer(admin);
  const pid = await mandat('PRUEF_DUBLETTE');

  const ordner = async (name, parent = null) => (await ruf(`/api/safe/${pid}/folder`, {
    token: tAdmin, methode: 'POST', koerper: { name, parent_id: parent },
  })).daten?.id;

  const baum = async () => db.all(
    `SELECT id, name, parent_id, is_folder FROM safe_items WHERE project_id = ? AND deleted_at IS NULL ORDER BY id`,
    [pid]);

  console.log('\n══ Der Plan erkennt den Ordner trotz Nummer wieder ══');
  let transaktion;
  {
    transaktion = await ordner('Transaktion');
    const r = await ruf(`/api/safe/${pid}/upload/plan`, {
      token: tAdmin, methode: 'POST',
      koerper: { manifest: [{ pfad: '1 Transaktion/LOI.pdf', pruefsumme: 'abc', groesse: 10 }] },
    });
    ok('„1 Transaktion" gilt als „Transaktion"',
      (r.daten.neue_ordner || []).length === 0, JSON.stringify(r.daten.neue_ordner));
    ok('die Datei darin ist neu', r.daten.zahlen.neu === 1, JSON.stringify(r.daten.zahlen));
  }

  console.log('\n══ Punkt, Klammer und Unterstrich ebenso ══');
  {
    for (const schreibweise of ['2. Transaktion', '3) Transaktion', '10 - Transaktion', 'TRANSAKTION']) {
      const r = await ruf(`/api/safe/${pid}/upload/plan`, {
        token: tAdmin, methode: 'POST',
        koerper: { manifest: [{ pfad: `${schreibweise}/Blatt.pdf`, pruefsumme: 'abc', groesse: 10 }] },
      });
      ok(`„${schreibweise}" legt keinen zweiten Ordner an`,
        (r.daten.neue_ordner || []).length === 0, JSON.stringify(r.daten.neue_ordner));
    }
  }

  console.log('\n══ Ein wirklich anderer Name bleibt ein anderer ══');
  {
    let r = await ruf(`/api/safe/${pid}/upload/plan`, {
      token: tAdmin, methode: 'POST',
      koerper: { manifest: [{ pfad: '1 Transaktionen/Blatt.pdf', pruefsumme: 'abc', groesse: 10 }] },
    });
    ok('„Transaktionen" ist nicht „Transaktion"',
      (r.daten.neue_ordner || []).includes('1 Transaktionen'), JSON.stringify(r.daten.neue_ordner));

    // Bewusst eng: Eine Zahl, die ohne Leerzeichen am Namen klebt, ist keine
    // Sortierhilfe, sondern Teil des Namens. „10_Bestand" ist ein Ordnername,
    // kein nummeriertes „Bestand". Lieber ein Ordner zu viel als zwei
    // verschiedene, die faelschlich zu einem werden.
    r = await ruf(`/api/safe/${pid}/upload/plan`, {
      token: tAdmin, methode: 'POST',
      koerper: { manifest: [{ pfad: '10_Transaktion/Blatt.pdf', pruefsumme: 'abc', groesse: 10 }] },
    });
    ok('eine Zahl ohne Leerzeichen gehoert zum Namen',
      (r.daten.neue_ordner || []).includes('10_Transaktion'), JSON.stringify(r.daten.neue_ordner));
  }

  console.log('\n══ Zusammenfuehren, ohne etwas zu verlieren ══');
  {
    // Den Zustand nachstellen, der gemeldet wurde: derselbe Bereich zweimal.
    const zweit = await ordner('1 Transaktion');
    const unterAlt = await ordner('Vertraege', transaktion);
    const unterNeu = await ordner('Vertraege', zweit);
    const extra = await ordner('Anhaenge', zweit);
    ok('der Zustand liess sich nachstellen', !!zweit && !!unterAlt && !!unterNeu && !!extra,
      JSON.stringify({ zweit, unterAlt, unterNeu, extra }));

    let r = await ruf(`/api/safe/${pid}/ordner-zusammenfuehren`, {
      token: tAdmin, methode: 'POST', koerper: { dry: true },
    });
    ok('der Trockenlauf nennt Schritte', r.daten.anzahl > 0, JSON.stringify(r.daten.aktionen));
    const vorher = await baum();
    ok('und schreibt dabei nichts', vorher.some((i) => i.id === zweit), 'der zweite Ordner ist weg');

    r = await ruf(`/api/safe/${pid}/ordner-zusammenfuehren`, {
      token: tAdmin, methode: 'POST', koerper: {},
    });
    ok('der echte Lauf gelingt', r.status === 200 && r.daten.anzahl > 0, JSON.stringify(r.daten));

    const nachher = await baum();
    const oben = nachher.filter((i) => i.parent_id == null && Number(i.is_folder) === 1);
    // Der Plan legt nichts an, deshalb steht hier nur der eine Bereich.
    ok('oben steht der Bereich nur noch einmal', oben.length === 1,
      JSON.stringify(oben.map((o) => o.name)));
    ok('und es ist der aeltere', oben.some((o) => o.id === transaktion),
      JSON.stringify(oben.map((o) => [o.id, o.name])));

    const unter = nachher.filter((i) => Number(i.parent_id) === Number(transaktion));
    const namen = unter.map((i) => i.name).sort();
    ok('die Unterordner stehen jetzt beide darunter, einmal je Name',
      JSON.stringify(namen) === JSON.stringify(['Anhaenge', 'Vertraege']), JSON.stringify(namen));

    const geleert = await db.get(`SELECT deleted_at FROM safe_items WHERE id = ?`, [zweit]);
    ok('die geleerte Huelle liegt im Papierkorb, nicht im Nichts', !!geleert && !!geleert.deleted_at,
      JSON.stringify(geleert));

    r = await ruf(`/api/safe/${pid}/ordner-zusammenfuehren`, {
      token: tAdmin, methode: 'POST', koerper: { dry: true },
    });
    ok('ein zweiter Lauf findet nichts mehr', r.daten.anzahl === 0, JSON.stringify(r.daten.aktionen));
  }

  await schluss();
})().catch((e) => { console.error(e); process.exit(1); });
