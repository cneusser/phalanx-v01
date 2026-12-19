// ─────────────────────────────────────────────────────────────────────────────
// Der Datenraum-Import darf drei Arten von Ordnern niemals hochladen:
// Klaerfaelle (0 ...), Werkstattordner (_Rausgenommen mit den Originalen vor
// der Schwaerzung) und das Clean Team, solange es nicht angefordert ist.
// Ein Fehler hier gibt Originale an Dritte, deshalb haelt eine Pruefung die
// drei Regeln fest.
// ─────────────────────────────────────────────────────────────────────────────
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const hier = path.dirname(fileURLToPath(import.meta.url));
const quelle = fs.readFileSync(path.join(hier, '..', 'scripts', 'datenraum-import.js'), 'utf8');

test('Klaerfaelle werden uebersprungen', () => {
  assert.ok(/startsWith\('0 '\)\) continue/.test(quelle));
});

test('Werkstattordner mit Unterstrich werden uebersprungen', () => {
  assert.ok(/startsWith\('_'\)\) continue/.test(quelle),
    'Ohne diese Regel landen die Originale aus _Rausgenommen im Datenraum');
});

test('das Clean Team bleibt aussen vor, solange es nicht angefordert ist', () => {
  assert.ok(/!CLEAN_TEAM && \/clean team\/i\.test/.test(quelle));
});

test('die Zugriffsstufe ist im Zweifel approved', () => {
  assert.ok(/arg\('stufe', 'approved'\)/.test(quelle));
});
