// ─────────────────────────────────────────────────────────────────────────────
// Jede im JSX benutzte Komponente muss in derselben Datei auch bekannt sein.
// Ein fehlender Import faellt beim Bauen nicht auf: Vite uebersetzt die Datei
// anstandslos, und erst der Klick im Browser bringt "Can't find variable".
// Genau so ist v0.559 im Datenraum stehen geblieben (FileText ohne Import).
// ─────────────────────────────────────────────────────────────────────────────
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const hier = path.dirname(fileURLToPath(import.meta.url));
const quelle = path.join(hier, '..', '..', 'client', 'src');

function alleDateien(ordner) {
  return fs.readdirSync(ordner, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(ordner, e.name);
    return e.isDirectory() ? alleDateien(p) : (/\.jsx?$/.test(e.name) ? [p] : []);
  });
}

// Ein Name gilt als bekannt, wenn er irgendwo ausserhalb des JSX-Tags steht:
// als Import, als Funktion, als Konstante oder als zerlegter Parameter
// (etwa `const { icon: Icon } = eintrag`). Das reicht, um echte Luecken zu
// finden, ohne bei jeder Schleifenvariablen falschen Alarm zu schlagen.
function istBekannt(text, name) {
  const ohneTags = text.replace(new RegExp(`</?${name}\\b`, 'g'), '');
  return new RegExp(`\\b${name}\\b`).test(ohneTags);
}

test('jede benutzte Komponente ist in ihrer Datei bekannt', () => {
  const fehlend = [];
  for (const datei of alleDateien(quelle)) {
    const text = fs.readFileSync(datei, 'utf8');
    const benutzt = new Set([...text.matchAll(/<([A-Z][A-Za-z0-9_]*)/g)].map((m) => m[1]));
    for (const name of benutzt) {
      if (!istBekannt(text, name)) fehlend.push(`${path.relative(quelle, datei)} -> ${name}`);
    }
  }
  assert.deepStrictEqual(fehlend, [], `nicht bekannt:\n${fehlend.join('\n')}`);
});
