// ─────────────────────────────────────────────────────────────────────────────
// Der Knopf „Ordner hochladen" muss Ordner anbieten (v0.544)
//
// Gemeldet, woertlich: „Zum einen kann ich nur eine Datei auswaehlen und keinen
// Ordner." Nachgesehen im laufenden Betrieb: Am Eingabefeld standen weder
// webkitdirectory noch directory. Gesetzt wurden sie in einem useEffect mit
// leerer Abhaengigkeitsliste, der genau einmal laeuft. Entsteht das Element
// danach neu, steht es ohne die Attribute da, und der Knopf oeffnet die
// gewoehnliche Dateiauswahl.
//
// Das ist die unangenehme Sorte Fehler: Es gibt keine Meldung, der Dialog
// oeffnet sich, alles sieht richtig aus, und erst beim Versuch, einen Ordner zu
// waehlen, merkt man es. Deshalb haengen die Attribute jetzt am Element, und
// dieser Test haelt sie dort fest.
import { strict as assert } from 'node:assert';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const DATEI = path.join(import.meta.dirname, '..', '..', 'client', 'src', 'pages', 'ProjectSafe.jsx');
const text = readFileSync(DATEI, 'utf8');

test('die Ordnerauswahl steht am Element selbst', () => {
  assert.match(text, /webkitdirectory=""/,
    'Am Eingabefeld fehlt webkitdirectory, dann laesst sich kein Ordner waehlen');
  assert.match(text, /directory=""/,
    'Am Eingabefeld fehlt directory (Firefox)');
});

test('und wird beim Einhaengen noch einmal gesetzt', () => {
  // Der Ref-Rueckruf laeuft bei jedem Einhaengen, anders als ein Effekt mit
  // leerer Abhaengigkeitsliste.
  assert.match(text, /dirInput\.current = el;/,
    'Der Ref-Rueckruf fuer die Ordnerauswahl fehlt');
  assert.match(text, /el\.setAttribute\('webkitdirectory', ''\)/,
    'Der Ref-Rueckruf setzt webkitdirectory nicht');
});

test('der alte Weg ueber einen einmaligen Effekt ist weg', () => {
  const effekt = /useEffect\(\(\) => \{ if \(dirInput\.current\)/;
  assert.ok(!effekt.test(text),
    'Der einmalige Effekt ist zurueck, und damit der Fehler aus v0.544');
});

test('beide Eingabefelder nehmen mehrere Dateien', () => {
  const felder = text.match(/<input[^>]*type="file"[^>]*>/gs) || [];
  const ohne = felder.filter((f) => !/multiple/.test(f));
  assert.deepEqual(ohne, [],
    'Ein Eingabefeld im Datenraum nimmt nur eine Datei: ' + ohne.join(' | '));
});
