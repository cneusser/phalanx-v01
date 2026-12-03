// ─────────────────────────────────────────────────────────────────────────────
// Warum die Ordnerstruktur flach ankam (v0.519)
//
// Anlass, wörtlich: „dass die Ordner nicht in der Ordnerstruktur übertragen
// werden, sondern einfach nebeneinander."
//
// Beobachtet am 3. Dezember im Datenraum von BEACON, nach einem Upload, der
// versehentlich die Unterlagen eines anderen Mandats enthielt: 26 Ordner lagen
// flach auf der Wurzel, darunter sowohl „2 Unternehmen und Recht" als auch
// „2.1 Gesellschaftsvertrag und Register", und „1.1 Teaser und
// Informationsmemorandum" gab es zweimal, einmal richtig eingehängt und einmal
// auf der Wurzel.
//
// Beides zugleich heisst: Ein Weg legt richtig an, ein zweiter legt dieselben
// Ordner noch einmal flach an. Diese Prüfung stellt den Upload genau so nach,
// wie der Browser ihn schickt, und hält fest, was dabei herauskommt. Sie ist
// zuerst eine Messung und erst danach eine Zusicherung.
// ─────────────────────────────────────────────────────────────────────────────

const { hochfahren, zaehler } = require('./lauf');

const PORT = 5615;

(async () => {
  const { db, ruf, alsNutzer, mandat } = await hochfahren({ port: PORT });
  const { ok, schluss } = zaehler();

  const admin = await db.get("SELECT * FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1");
  const tAdmin = alsNutzer(admin);
  const pid = await mandat('PRUEF_STRUKTUR');

  const basis = `http://127.0.0.1:${PORT}`;

  /** Einen Upload schicken, wie der Browser ihn baut. */
  async function hochladen({ pfade = [], ordner = [], parent = null }) {
    const fd = new FormData();
    for (const p of pfade) {
      fd.append('files', new Blob([`%PDF-1.4 ${p}`], { type: 'application/pdf' }), p.split('/').pop());
    }
    fd.append('paths', JSON.stringify(pfade));
    if (ordner.length) fd.append('folder_paths', JSON.stringify(ordner));
    if (parent) fd.append('parent_id', String(parent));
    const r = await fetch(`${basis}/api/safe/${pid}/upload`, {
      method: 'POST', headers: { Authorization: `Bearer ${tAdmin}` }, body: fd,
    });
    const text = await r.text();
    let json = null; try { json = JSON.parse(text); } catch { /* keine JSON-Antwort */ }
    return { status: r.status, json, text };
  }

  /** Den Baum als Pfadliste lesen, damit sich die Verschachtelung prüfen lässt. */
  async function baum() {
    const alle = await db.all(
      'SELECT id, name, parent_id, is_folder FROM safe_items WHERE project_id = ? AND deleted_at IS NULL', [pid]);
    const nach = new Map(alle.map((i) => [i.id, i]));
    const pfad = (i) => {
      const teile = [];
      let k = i;
      while (k) { teile.unshift(k.name); k = k.parent_id ? nach.get(k.parent_id) : null; }
      return teile.join('/');
    };
    return alle.map(pfad).sort();
  }

  console.log('\n══ Der Server allein legt richtig verschachtelt an ══');
  {
    const r = await hochladen({
      ordner: ['1 Transaktion', '1 Transaktion/1.1 Teaser'],
      pfade: ['1 Transaktion/1.1 Teaser/IM.pdf'],
    });
    ok('der Upload geht durch', r.status === 200, `${r.status} ${(r.text || '').slice(0, 160)}`);
    const b = await baum();
    ok('der Oberordner steht auf der Wurzel', b.includes('1 Transaktion'), JSON.stringify(b));
    ok('der Unterordner haengt darunter', b.includes('1 Transaktion/1.1 Teaser'), JSON.stringify(b));
    ok('die Datei liegt im Unterordner', b.includes('1 Transaktion/1.1 Teaser/IM.pdf'), JSON.stringify(b));
    ok('und der Unterordner liegt NICHT zusaetzlich auf der Wurzel', !b.includes('1.1 Teaser'), JSON.stringify(b));
  }

  console.log('\n══ Ein zweiter Lauf legt nichts doppelt an ══');
  {
    await hochladen({
      ordner: ['1 Transaktion', '1 Transaktion/1.1 Teaser'],
      pfade: ['1 Transaktion/1.1 Teaser/IM.pdf'],
    });
    const b = await baum();
    const ordner = b.filter((p) => p === '1 Transaktion' || p === '1 Transaktion/1.1 Teaser');
    ok('die Ordner bleiben einmalig', ordner.length === 2, JSON.stringify(b));
    // Geändert mit v0.519. Vorher entstand hier eine zweite Fassung mit
    // identischem Inhalt, und nach drei Durchläufen stand jede Unterlage
    // dreimal da. Seit dem Abgleich wird Unverändertes übersprungen, und
    // genau das hält diese Zeile jetzt fest.
    const dateien = b.filter((p) => p.endsWith('IM.pdf'));
    ok('die unveraenderte Datei wird nicht noch einmal abgelegt', dateien.length === 1, JSON.stringify(dateien));
  }

  console.log('\n══ Der blosse Name erzeugt keine Dublette mehr ══');
  {
    // Das war die Ursache: Kam neben dem vollen Pfad auch der blosse Name mit,
    // entstand derselbe Ordner zweimal, einmal eingehängt und einmal auf der
    // Wurzel. Seit v0.519 zählt die Ordnerliste nur noch für wirklich leere
    // Ordner.
    await hochladen({ ordner: ['1.1 Teaser'], pfade: ['1 Transaktion/1.1 Teaser/Zweite.pdf'] });
    const b = await baum();
    ok('auf der Wurzel steht er nicht', !b.includes('1.1 Teaser'), JSON.stringify(b));
    ok('und der richtige bleibt bestehen', b.includes('1 Transaktion/1.1 Teaser'), JSON.stringify(b));
  }

  schluss();
})().catch((e) => { console.error('ABBRUCH:', e.message, '\n', (e.stack || '').split('\n').slice(0, 5).join('\n')); process.exit(1); });
