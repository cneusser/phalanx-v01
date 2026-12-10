// ─────────────────────────────────────────────────────────────────────────────
// Die Ordnung des Verwaltungsbereichs (v0.530)
//
// Anlass, wörtlich: „Aktuell ist es zwischen Dashboards eine Zeile mit vielen
// Optionen versteckt. Ich finde das zu kompliziert und nicht zielführend."
//
// Die Ordnung steht jetzt in einer Datei. Was dabei schiefgehen kann, ist
// nicht das Aussehen, sondern die Buchhaltung: ein Reiter, den es in der
// Oberfläche gibt, aber nicht in der Ordnung, verschwindet spurlos. Einer, der
// zweimal in der Ordnung steht, erscheint zweimal in der Leiste. Und wenn
// „versteckt" alles verschluckt, ist die Ansicht weg statt nur unauffällig.
//
// Geprüft wird deshalb gegen die Oberfläche selbst: Jeder Schlüssel, auf den
// Admin.jsx mit activeTab === '…' reagiert, muss in der Ordnung stehen, und
// umgekehrt.
// ─────────────────────────────────────────────────────────────────────────────

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  BEREICHE, alleSchluessel, titelZu, bereichZu, istVersteckt,
  fuerLeiste, versteckte, beschriftungen,
} from '../../client/src/pages/admin/bereiche.mjs';

const hier = dirname(fileURLToPath(import.meta.url));
let fehler = 0;
const ok = (name, bedingung, zusatz) => {
  console.log((bedingung ? '✓' : '✗ FEHLER') + ' ' + name + (zusatz && !bedingung ? `  [${zusatz}]` : ''));
  if (!bedingung) fehler++;
};

const schluessel = alleSchluessel();

console.log('\n══ Die Ordnung selbst ══');
{
  ok('es sind fünf Bereiche', BEREICHE.length === 5, String(BEREICHE.length));
  ok('jeder Bereich hat einen Titel', BEREICHE.every((b) => b.titel && b.key));
  ok('kein Reiter steht zweimal drin',
    new Set(schluessel).size === schluessel.length,
    schluessel.filter((k, i) => schluessel.indexOf(k) !== i).join(', '));
  ok('jeder Reiter trägt eine Beschriftung', schluessel.every((k) => titelZu(k) !== k));
  ok('jeder Reiter liegt in einem Bereich', schluessel.every((k) => bereichZu(k) !== null));
}

console.log('\n══ Die Leiste und das Versteckte ══');
{
  const inLeiste = fuerLeiste().flatMap((b) => b.eintraege.map((e) => e.key));
  const verborgen = versteckte().map((e) => e.key);
  ok('Leiste und Verstecktes ergeben zusammen alles',
    inLeiste.length + verborgen.length === schluessel.length,
    `${inLeiste.length} + ${verborgen.length} von ${schluessel.length}`);
  ok('nichts ist in beidem', inLeiste.every((k) => !verborgen.includes(k)));
  ok('die Leiste bleibt überschaubar', inLeiste.length <= 14, String(inLeiste.length));
  ok('kein leerer Bereich steht in der Leiste', fuerLeiste().every((b) => b.eintraege.length > 0));
  ok('die Übersicht steht vorn', inLeiste[0] === 'overview', String(inLeiste[0]));

  // Verstecktes ist nicht abgeschaltet: Es bleibt adressierbar und steht in
  // der Beschriftungstabelle, die auch der Nutzungsbericht liest.
  ok('Verstecktes bleibt in der Beschriftungstabelle',
    verborgen.every((k) => beschriftungen()[k]), verborgen.join(', '));
  ok('Verstecktes gibt sich als versteckt zu erkennen', verborgen.every((k) => istVersteckt(k)));
  ok('Sichtbares nicht', inLeiste.every((k) => !istVersteckt(k)));
  // Der Prüfpfad bleibt mit Absicht sichtbar, obwohl er in der Zählung nicht
  // vorkam. Wer ihn braucht, braucht ihn sofort.
  ok('der Prüfpfad steht in der Leiste', inLeiste.includes('audit'));
}

console.log('\n══ Gegen die Oberfläche gerechnet ══');
{
  const quelle = readFileSync(join(hier, '../../client/src/pages/Admin.jsx'), 'utf8');
  const ausOberflaeche = new Set(
    [...quelle.matchAll(/activeTab === '([a-z]+)'/g)].map((m) => m[1]));
  const fehlend = [...ausOberflaeche].filter((k) => !schluessel.includes(k));
  ok('jeder Reiter der Oberfläche steht in der Ordnung', fehlend.length === 0, fehlend.join(', '));
  const verwaist = schluessel.filter((k) => !ausOberflaeche.has(k));
  ok('und kein Eintrag der Ordnung zeigt ins Leere', verwaist.length === 0, verwaist.join(', '));

  ok('die alte Reiterzeile ist raus', !/overflowX: 'auto'[\s\S]{0,200}tabs\.map/.test(quelle));
  ok('die Leiste ist da', /const Leiste = \(\)/.test(quelle));
  ok('der Reiter steht in der Adresse', /searchParams\.set\('tab'/.test(quelle));
  ok('und wird beim Laden von dort gelesen', /URLSearchParams\(window\.location\.search\)\.get\('tab'\)/.test(quelle));
  ok('die Zahlen stehen nur noch auf der Übersicht',
    /activeTab === 'overview' && stats &&/.test(quelle));
  // Keine Emojis mehr in der Oberflaeche: Sie waren das deutlichste
  // Merkmal dessen, was von aussen als maschinell gemacht gelesen wird.
  // Der Pfeil zwischen zwei Zustaenden bleibt: Er sagt etwas, das Worte an
  // dieser Stelle nur laenger sagen wuerden.
  ok('keine Emojis in der Oberflaeche',
    !/[\u{1F300}-\u{1FAFF}\u{2190}-\u{21FF}\u{2460}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/u.test(quelle.replace(/[─→]/g, '')),
    (quelle.replace(/[─→]/g, '').match(/[\u{1F300}-\u{1FAFF}\u{2190}-\u{21FF}\u{2460}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/gu) || []).join(' '));
}

console.log(fehler ? `\n${fehler} Fehler` : '\nAlles grün');
process.exit(fehler ? 1 : 0);
