// ─────────────────────────────────────────────────────────────────────────────
// Einen Klarnamen unkenntlich machen (v0.516)
//
// Anlass, wörtlich: „Ich möchte z. B. bei Faraday unbedingt die Daten schwärzen
// bzw. unkenntlich machen." Der Bericht aus v0.427 findet die Namen seit über
// einem halben Jahr und konnte nie etwas dagegen tun. Bei FARADAY stehen
// 19 Fundstellen, bei Cavendish zwei, und jede einzelne ist ein Name, der den
// Datenraum verlassen kann.
//
// Drei Dinge machen das hier heikler als jede andere Änderung der Plattform:
//
//   1. Es wird fremder, gewachsener Text verändert, mitten im Satz. Ein Versatz
//      um ein Zeichen zerstört ihn.
//   2. Der Bericht und die Änderung liegen zeitlich auseinander. Wurde der Text
//      zwischendurch bearbeitet, zeigt die gemerkte Stelle ins Leere oder,
//      schlimmer, auf etwas anderes.
//   3. Der Name soll weg, aber der Satz soll lesbar bleiben. „[Name entfernt]"
//      in einem Exposé liest sich wie ein Fehler, und ein Exposé, das wie ein
//      Fehler aussieht, kostet Vertrauen.
//
// Darauf antwortet diese Datei mit:
//
//   · einer festen Liste erlaubter Ziele. Nichts ausserhalb dieser Liste lässt
//     sich über diesen Weg ändern, auch nicht mit erfundenen Angaben.
//   · einer Prüfung unmittelbar vor dem Schreiben: Steht an der gemerkten
//     Stelle noch genau dieser Name? Wenn nicht, und kommt er genau einmal
//     im Text vor, wird diese eine Stelle genommen. Sonst wird abgelehnt.
//   · dem Originaltext im Protokoll, damit jede Schwärzung zurücknehmbar ist.
//
// Was hier nicht passiert: von selbst schwärzen. Jede einzelne Stelle wird von
// einem Menschen bestätigt, und der Vorschlag ist ein Vorschlag.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Was sich schwärzen lässt, abschliessend.
 *
 * Die Liste ist die eigentliche Sicherung. Sie nennt je Tabelle die Spalte, in
 * der der Schlüssel steht, und die Felder, die verändert werden dürfen. Ein
 * Aufruf mit „users" und „password_hash" scheitert hier und nicht erst in der
 * Datenbank.
 */
const ZIELE = {
  projects: {
    schluessel: 'id',
    felder: ['short_description', 'short_description_en', 'highlights', 'highlights_en'],
  },
  project_details: {
    schluessel: 'project_id',
    felder: ['full_description', 'full_description_en', 'team_description', 'growth_strategy',
      'growth_strategy_en', 'key_risks', 'key_risks_en', 'problem_solution', 'use_of_funds',
      'milestones', 'traction_highlights'],
  },
  safe_items: { schluessel: 'id', felder: ['name'] },
  qa_threads: { schluessel: 'id', felder: ['question', 'answer'] },
  exposes: { schluessel: 'id', felder: ['keyfacts_json', 'sections_json'], json: true },
};

/** Ist dieses Ziel überhaupt erlaubt? Gibt den Grund zurück, nicht nur nein. */
function zielPruefen({ tabelle, spalte }) {
  const z = ZIELE[tabelle];
  if (!z) return { ok: false, grund: `Für „${tabelle}" ist das Schwärzen nicht vorgesehen.` };
  if (!z.felder.includes(spalte)) return { ok: false, grund: `Das Feld „${spalte}" lässt sich nicht schwärzen.` };
  return { ok: true, ziel: z };
}

// ── Der Vorschlag (v0.516) ──────────────────────────────────────────────────
//
// Er ersetzt den Namen durch die Rolle, nicht durch einen Balken. „Das
// Unternehmen wird vom Inhaber geführt" sagt dem Interessenten genauso viel
// wie vorher, nur eben nichts über die Person.
//
// Die Beugung bleibt Handarbeit. Deutsch verlangt je nach Satz „der Inhaber",
// „dem Inhaber" oder „des Inhabers", und das aus dem Satz zu erraten, geht
// zuverlässig schief. Deshalb ist der Vorschlag ein Textfeld und kein
// Automatismus, und die Oberfläche sagt das auch.
const VORSCHLAG = {
  de: {
    verkaeufer: 'der Inhaber',
    beratung: 'die Beratung',
    person: 'ein Mitglied der Geschäftsleitung',
    email: 'die hinterlegte Kontaktadresse',
    telefon: 'die hinterlegte Telefonnummer',
    // Die Identität des Unternehmens (v0.539). Ein Firmenname ersatzlos
    // gestrichen hinterlässt einen Satz ohne Subjekt; „das Unternehmen" ist
    // die Formulierung, die in einem anonymen Exposé ohnehin üblich ist.
    firmenname: 'das Unternehmen',
    standort: 'die Region',
    webadresse: 'die Internetseite des Unternehmens',
    projektname: 'das Mandat',
  },
  en: {
    verkaeufer: 'the owner',
    beratung: 'the adviser',
    person: 'a member of the management team',
    email: 'the contact address on file',
    telefon: 'the phone number on file',
    firmenname: 'the company',
    standort: 'the region',
    webadresse: 'the company website',
    projektname: 'the mandate',
  },
};

/**
 * Ein Vorschlag für diese Fundstelle.
 *
 * @param art     bekannt | anrede | titel | email | telefon | unterschrift |
 *                firmenname | standort | webadresse | projektname
 * @param rolle   verkaeufer | beratung | null, soweit bekannt
 * @param spalte  entscheidet über die Sprache: Spalten auf _en sind englisch
 */
function vorschlagFuer({ art, rolle, spalte } = {}) {
  const w = VORSCHLAG[String(spalte || '').endsWith('_en') ? 'en' : 'de'];
  if (art === 'email') return w.email;
  if (art === 'telefon') return w.telefon;
  // Was das Unternehmen verrät, hat eigene Wendungen (v0.539).
  if (w[art]) return w[art];
  if (rolle === 'seller' || rolle === 'verkaeufer') return w.verkaeufer;
  if (rolle === 'beratung' || rolle === 'advisor') return w.beratung;
  return w.person;
}

/**
 * Die Stelle im Text finden, an der ersetzt wird.
 *
 * Zuerst wird die gemerkte Position geprüft. Stimmt sie nicht mehr, wird der
 * Name im ganzen Text gesucht: Genau ein Vorkommen ist eindeutig und wird
 * genommen, alles andere wird abgelehnt. Bei mehreren Vorkommen zu raten wäre
 * die Art Fehler, die man erst Wochen später im Exposé entdeckt.
 *
 * @returns {{ok: true, position: number} | {ok: false, grund: string}}
 */
function stelleFinden(text, treffer, position) {
  const inhalt = String(text == null ? '' : text);
  const name = String(treffer == null ? '' : treffer);
  if (!name) return { ok: false, grund: 'Es ist nicht angegeben, was ersetzt werden soll.' };

  const p = Number.isInteger(position) ? position : -1;
  if (p >= 0 && inhalt.substr(p, name.length) === name) return { ok: true, position: p };

  const erstes = inhalt.indexOf(name);
  if (erstes < 0) {
    return { ok: false, grund: `„${name}" steht nicht mehr in diesem Feld. `
      + 'Vermutlich wurde der Text inzwischen bearbeitet. Bitte den Bericht neu erstellen.' };
  }
  if (inhalt.indexOf(name, erstes + 1) >= 0) {
    return { ok: false, grund: `„${name}" kommt in diesem Feld mehrfach vor und die gemerkte Stelle `
      + 'passt nicht mehr. Welche gemeint ist, lässt sich nicht sicher sagen. Bitte den Bericht neu erstellen.' };
  }
  return { ok: true, position: erstes };
}

/** Ersetzen an genau einer Stelle, ohne den Rest anzufassen. */
function ersetzen(text, position, laenge, neu) {
  const inhalt = String(text == null ? '' : text);
  return inhalt.slice(0, position) + String(neu) + inhalt.slice(position + laenge);
}

// ── JSON-Felder (v0.516) ────────────────────────────────────────────────────
//
// Das Exposé hält seine Eckdaten und Abschnitte als JSON in einer Spalte. Der
// Pfad sagt, welcher Teil gemeint ist: ein Schlüssel bei den Eckdaten, ein
// Index bei den Abschnitten. Beides wird gelesen, geändert und wieder
// zusammengesetzt, damit der Rest des JSON unberührt bleibt.

function jsonLesen(roh, spalte, pfad) {
  const daten = JSON.parse(roh || (spalte === 'sections_json' ? '[]' : '{}'));
  if (spalte === 'keyfacts_json') {
    if (!(pfad in daten)) return { fehler: `Die Eckdaten kennen „${pfad}" nicht mehr.` };
    return { daten, text: String(daten[pfad] == null ? '' : daten[pfad]) };
  }
  const i = Number(pfad);
  if (!Array.isArray(daten) || !Number.isInteger(i) || !daten[i]) {
    return { fehler: `Der Abschnitt ${pfad} steht nicht mehr im Exposé.` };
  }
  return { daten, text: String(daten[i].body == null ? '' : daten[i].body) };
}

function jsonSchreiben(daten, spalte, pfad, text) {
  if (spalte === 'keyfacts_json') { daten[pfad] = text; return JSON.stringify(daten); }
  daten[Number(pfad)].body = text;
  return JSON.stringify(daten);
}

module.exports = { ZIELE, zielPruefen, vorschlagFuer, stelleFinden, ersetzen, jsonLesen, jsonSchreiben, VORSCHLAG };
