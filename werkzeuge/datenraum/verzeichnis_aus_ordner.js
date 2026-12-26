#!/usr/bin/env node
/**
 * Das Verzeichnis des Datenraums aus einem Ordner auf der Platte erzeugen.
 *
 * Dieselbe Darstellung wie in der Plattform, nur ohne Anmeldung: Der Baum
 * kommt aus dem Dateisystem statt aus der Datenbank. Praktisch, solange der
 * Datenraum noch aufgebaut wird und der Mandant schon ein Blatt braucht, auf
 * dem er Haken setzen kann.
 *
 *   node verzeichnis_aus_ordner.js <VDR-Wurzel> <Ziel.pdf> [Codename]
 *
 * Ordner, die mit einem Unterstrich beginnen, bleiben draussen: Dort liegt die
 * Werkstatt, nicht der Datenraum.
 */
const fs = require('fs');
const path = require('path');

const verzeichnis = require(path.join(__dirname, '..', '..', 'server', 'utils', 'datenraumVerzeichnis'));

function lies(wurzel) {
  const items = [];
  let naechste = 1;
  const lauf = (abs, parentId) => {
    const eintraege = fs.readdirSync(abs, { withFileTypes: true })
      .filter((e) => !e.name.startsWith('.') && !e.name.startsWith('_'))
      .sort((a, b) => a.name.localeCompare(b.name, 'de'));
    let position = 0;
    for (const e of eintraege) {
      const p = path.join(abs, e.name);
      const id = naechste++;
      position += 1;
      if (e.isDirectory()) {
        items.push({ id, parent_id: parentId, name: e.name, is_folder: 1, size: 0, position,
          confidential: /clean team/i.test(e.name) ? 1 : 0 });
        lauf(p, id);
      } else {
        items.push({ id, parent_id: parentId, name: e.name, is_folder: 0,
          size: fs.statSync(p).size, position, confidential: 0 });
      }
    }
  };
  lauf(wurzel, null);
  return items;
}

(async () => {
  const [wurzel, ziel, codename = path.basename(path.dirname(wurzel))] = process.argv.slice(2);
  if (!wurzel || !ziel) {
    console.error('Aufruf: node verzeichnis_aus_ordner.js <VDR-Wurzel> <Ziel.pdf> [Codename]');
    process.exit(1);
  }
  const items = lies(wurzel);
  const { zeilen, zahlen } = verzeichnis.baue(items, {});
  const pdf = await verzeichnis.alsPdf({ zeilen, zahlen, codename });
  fs.writeFileSync(ziel, pdf);
  console.log(`${zahlen.dateien || 0} Dateien in ${zahlen.ordner || 0} Ordnern, ${ziel}`);
})();
