// Die Suche in der Longlist blieb stumm, obwohl der Server Treffer lieferte (v0.541).
//
// Grund war eine Kleinigkeit mit grosser Wirkung: api.get reicht bereits
// data.data heraus. Zwei Routen heissen fast gleich und antworten verschieden:
//
//   GET /crm/contacts         liefert die Liste selbst
//   GET /crm/contacts/search  liefert { contacts: [...] }
//
// Wer die erste wie die zweite liest, bekommt undefined und zeigt eine leere
// Liste, ohne dass irgendwo ein Fehler erscheint. Genau diese Stille macht den
// Fehler teuer. Der Test hält die beiden Formen auseinander.
import { strict as assert } from 'node:assert';
import test from 'node:test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const CLIENT = path.join(import.meta.dirname, '..', '..', 'client', 'src');
const CRM = path.join(import.meta.dirname, '..', 'routes', 'crm.js');

function dateien(ordner) {
  const raus = [];
  for (const name of readdirSync(ordner)) {
    const p = path.join(ordner, name);
    if (statSync(p).isDirectory()) raus.push(...dateien(p));
    else if (name.endsWith('.jsx') || name.endsWith('.js')) raus.push(p);
  }
  return raus;
}

test('die beiden Kontaktrouten antworten weiterhin verschieden', () => {
  const text = readFileSync(CRM, 'utf8');
  assert.ok(/router\.get\('\/contacts\/search'/.test(text), 'Route /contacts/search fehlt');
  assert.ok(/res\.json\(\{ success: true, data: \{ contacts: rows \} \}\)/.test(text),
    '/contacts/search antwortet nicht mehr mit { contacts }, dann gehoert dieser Test angepasst');
});

test('wer die Listenroute liest, behandelt die Antwort als Liste', () => {
  const schlecht = [];
  for (const datei of dateien(CLIENT)) {
    const text = readFileSync(datei, 'utf8');
    const zeilen = text.split('\n');
    zeilen.forEach((zeile, i) => {
      // Die Listenroute, nicht /contacts/search
      if (!/api\.get\(`?\/crm\/contacts\?/.test(zeile)) return;
      const umfeld = zeilen.slice(i, i + 4).join(' ');
      if (/\.(contacts|rows|list|items)\b/.test(umfeld) && !/Array\.isArray/.test(umfeld)) {
        schlecht.push(`${path.relative(CLIENT, datei)}:${i + 1}`);
      }
    });
  }
  assert.deepEqual(schlecht, [],
    'GET /crm/contacts liefert die Liste selbst, hier wird noch einmal ein Feld daraus gelesen: ' + schlecht.join(', '));
});
