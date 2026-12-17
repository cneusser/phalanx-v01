// ─────────────────────────────────────────────────────────────────────────────
// Das Verzeichnis des Datenraums (v0.551)
//
// Anlass: Der Mandant soll den Datenraum prüfen und freigeben. Dafür durch 96
// Ordner zu klicken ist der falsche Weg; er braucht ein Blatt, das er neben
// sich legen und mit Haken versehen kann. Dasselbe Blatt will später jeder
// Interessent, und im Prozessbrief steht es ohnehin als Anlage.
//
// Zwei Entscheidungen, die den Inhalt bestimmen:
//
//   Das Verzeichnis zeigt, was es gibt, nicht was darin steht. Also Ordner,
//   Dateinamen, Stand und Umfang. Es ist eine Landkarte, keine Unterlage.
//
//   Es wird für einen bestimmten Leser erzeugt. Wer den ganzen Datenraum sehen
//   darf, bekommt alles, Clean Team eingeschlossen und als solches
//   gekennzeichnet. Ein Interessent bekommt genau das, was er auch im Baum
//   sieht. Ein Verzeichnis, das Namen von Unterlagen nennt, die der Leser
//   nicht öffnen darf, verrät genau das, was der gesperrte Bereich schützt.
// ─────────────────────────────────────────────────────────────────────────────

/** Bytes lesbar. 1.4 MB statt 1468006. */
function umfang(bytes) {
  const n = Number(bytes || 0);
  if (!n) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Den Baum in eine flache, geordnete Liste bringen.
 *
 * items: [{ id, parent_id, name, is_folder, size, confidential, position }]
 * nurIds: Set der sichtbaren Kennungen, oder null für alles
 * gesperrt: Set der Kennungen, die als gesperrt zu zeigen sind
 *
 * @returns {{zeilen: Array, zahlen: object}}
 */
function baue(items = [], { nurIds = null, gesperrt = null } = {}) {
  const sichtbar = (i) => !nurIds || nurIds.has(Number(i.id));
  const liste = (items || []).filter(sichtbar);
  const proId = new Map(liste.map((i) => [Number(i.id), i]));
  const kinder = new Map();
  for (const i of liste) {
    const p = i.parent_id == null ? null : Number(i.parent_id);
    const k = proId.has(p) ? String(p) : '';
    if (!kinder.has(k)) kinder.set(k, []);
    kinder.get(k).push(i);
  }
  const sortiere = (a, b) => (Number(a.is_folder) !== Number(b.is_folder)
    ? Number(b.is_folder) - Number(a.is_folder)                 // Ordner zuerst
    : (Number(a.position || 0) - Number(b.position || 0))
      || String(a.name || '').localeCompare(String(b.name || ''), 'de'));

  const zeilen = [];
  let dateien = 0; let ordner = 0; let bytes = 0; let vertraulich = 0;
  const lauf = (schluessel, tiefe) => {
    for (const i of (kinder.get(schluessel) || []).sort(sortiere)) {
      const istOrdner = Number(i.is_folder) === 1;
      const zu = gesperrt ? gesperrt.has(Number(i.id)) : false;
      zeilen.push({
        id: Number(i.id),
        tiefe,
        name: i.name,
        ordner: istOrdner,
        gesperrt: zu,
        vertraulich: Number(i.confidential || 0) === 1,
        umfang: istOrdner ? '' : umfang(i.size),
      });
      if (istOrdner) ordner++; else { dateien++; bytes += Number(i.size || 0); }
      if (Number(i.confidential || 0) === 1) vertraulich++;
      // Ein gesperrter Ordner wird genannt, sein Inhalt nicht. Sonst stuende
      // im Verzeichnis, was der Bereich gerade verbergen soll.
      if (istOrdner && !zu) lauf(String(i.id), tiefe + 1);
    }
  };
  lauf('', 0);

  return { zeilen, zahlen: { ordner, dateien, vertraulich, umfang: umfang(bytes), bytes } };
}

/**
 * Das Verzeichnis als PDF.
 *
 * @returns {Promise<Buffer>}
 */
function alsPdf({ zeilen = [], zahlen = {}, codename = '', fuer = null, stand = new Date() } = {}) {
  const PDFDocument = require('pdfkit');
  const NAVY = '#0D1B36';
  const GRAU = '#6B7280';

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4', bufferPages: true,
      margins: { top: 64, bottom: 72, left: 64, right: 64 },
      info: {
        Title: `Verzeichnis Datenraum, Projekt ${codename}`,
        Author: 'Phalanx GmbH',
        Subject: 'Inhaltsverzeichnis des Datenraums',
        Creator: 'CapitalMatch',
      },
    });
    const buffers = [];
    doc.on('data', (b) => buffers.push(b));
    doc.on('end', () => resolve(Buffer.concat(buffers)));
    doc.on('error', reject);

    const BREITE = doc.page.width - 128;
    const datum = stand.toLocaleDateString('de-DE', { day: '2-digit', month: 'long', year: 'numeric' });

    doc.font('Helvetica-Bold').fontSize(16).fillColor(NAVY)
      .text(`Projekt ${codename}`, 64, 64, { width: BREITE });
    doc.font('Helvetica').fontSize(11).fillColor(NAVY)
      .text('Verzeichnis des Datenraums', { width: BREITE });
    doc.moveDown(0.5);
    doc.fontSize(8.5).fillColor(GRAU).text(
      `Stand ${datum}. ${zahlen.ordner || 0} Ordner, ${zahlen.dateien || 0} Dateien`
      + `${zahlen.umfang ? `, ${zahlen.umfang}` : ''}.`
      + (fuer ? ` Erstellt für ${fuer}.` : ''),
      { width: BREITE });
    doc.moveDown(0.3);
    doc.fontSize(8.5).fillColor(GRAU).text(
      'Das Verzeichnis nennt, was im Datenraum liegt, nicht was darin steht. '
      + 'Als vertraulich gekennzeichnete Bereiche sind nur nach gesonderter Freigabe einsehbar.',
      { width: BREITE });
    doc.moveDown(0.8);
    doc.moveTo(64, doc.y).lineTo(64 + BREITE, doc.y).strokeColor('#E0DDD6').lineWidth(0.8).stroke();
    doc.moveDown(0.6);

    for (const z of zeilen) {
      if (doc.y > doc.page.height - 90) doc.addPage();
      const x = 64 + Math.min(z.tiefe, 6) * 14;
      const breite = BREITE - Math.min(z.tiefe, 6) * 14 - 70;
      const y = doc.y;
      doc.font(z.ordner ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(z.ordner ? 9.5 : 9)
        .fillColor(z.gesperrt ? GRAU : NAVY)
        .text(z.name + (z.gesperrt ? '  (gesperrt)' : ''), x, y, { width: breite });
      const rechts = z.gesperrt ? 'nur mit Freigabe' : (z.vertraulich ? 'vertraulich' : z.umfang);
      if (rechts) {
        doc.font('Helvetica').fontSize(8).fillColor(GRAU)
          .text(rechts, 64 + BREITE - 70, y, { width: 70, align: 'right' });
      }
      doc.x = 64;
      doc.moveDown(0.15);
    }

    const seiten = doc.bufferedPageRange();
    for (let i = 0; i < seiten.count; i++) {
      doc.switchToPage(seiten.start + i);
      // Ohne diesen Griff legt pdfkit beim Schreiben der Fusszeile eine weitere
      // Seite an, weil die Zeile unterhalb des unteren Randes beginnt. Das
      // Ergebnis war ein leeres zweites Blatt.
      doc.page.margins.bottom = 0;
      doc.font('Helvetica').fontSize(7.5).fillColor(GRAU).text(
        `Projekt ${codename} · Verzeichnis des Datenraums · Stand ${datum} · Seite ${i + 1} von ${seiten.count}`,
        64, doc.page.height - 52, { width: BREITE, align: 'center' });
    }

    doc.end();
  });
}

module.exports = { baue, alsPdf, umfang };
