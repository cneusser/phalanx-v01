// ─────────────────────────────────────────────────────────────────────────────
// Der Entwurf zum Nachfassen (v0.517)
//
// Anlass, wörtlich: „Wie bekomme ich jetzt eine Aktion dahinter? Die Kontakte
// sollten angeschrieben werden."
//
// Der Bericht „Was hängt" aus v0.514 nennt die Fälle und liess den Leser damit
// allein, genau wie die beiden Berichte vor ihm. Bei FARADAY sind das 201
// Personen, und 201 Mal den Kontakt suchen, das Mandat nachschlagen und von
// vorn formulieren macht niemand zweimal.
//
// Was dieser Baustein tut: einen Vorschlag schreiben, der zur Stufe und zum
// letzten Ereignis passt. Was er nicht tut: ihn versenden. Jeder Entwurf geht
// über die bestehende Strecke, bei der ein Mensch auf Senden drückt.
//
// Zum Ton. Ein Nachfassen nach 79 Tagen ist keine Erinnerung, sondern eine
// Frage. Wer so lange nicht geantwortet hat, hat meistens einen Grund, und der
// Satz, der am häufigsten eine Antwort bringt, ist der, der das Nein leicht
// macht. Deshalb steht in jedem Entwurf ein Ausweg: eine kurze Rückmeldung
// genügt, auch eine absagende. Das ist nicht nur höflich, es räumt auch die
// Liste auf, und eine Liste, die nicht kleiner wird, schaut sich niemand an.
//
// Und was bewusst fehlt: Druck. Keine Frist, kein „letzte Gelegenheit", keine
// erfundene Knappheit. Bei einem Unternehmensverkauf spricht man mit Leuten,
// die man in fünf Jahren wieder anruft.
// ─────────────────────────────────────────────────────────────────────────────

/** Die Stufen des Trichters, wie in der Rückmeldung an Phalanx OS. */
const STUFEN = [
  'Longlist zur Freigabe', 'Shortlist freigegeben', 'Ansprache', 'NDA',
  'Datenraum-Zugang', 'LOI', 'Verhandlung', 'Closing', 'Abschluss',
];

/**
 * Der Textvorschlag je Stufe.
 *
 * Je weiter der Vorgang, desto konkreter die Frage. Auf der Stufe Ansprache
 * weiss man nichts über das Interesse und fragt danach. Wer den Datenraum
 * offen hat und seit Wochen nichts sagt, bekommt eine Frage zur Sache.
 *
 * `du` gibt es hier nicht: Diese Mails gehen an Interessenten, und die Anrede
 * setzt die Plattform ohnehin selbst aus dem Kontakt.
 */
const TEXTE = {
  2: {   // Ansprache
    betreff: (c) => `Mandat ${c}: kurze Rückfrage`,
    text: (c) => `vor einiger Zeit habe ich Ihnen unser Mandat ${c} vorgestellt und seither nichts `
      + 'mehr von Ihnen gehört.\n\n'
      + 'Das ist kein Vorwurf, sondern eine Frage: Passt die Gelegenheit grundsätzlich in Ihr '
      + 'Suchprofil, oder soll ich Sie bei diesem Mandat aussen vor lassen?\n\n'
      + 'Eine Zeile genügt mir, auch eine absagende. Dann weiss ich, woran ich bin, und Sie haben '
      + 'Ruhe vor weiteren Nachrichten zu diesem Vorgang.',
  },
  3: {   // NDA angefordert, nicht unterschrieben
    betreff: (c) => `Mandat ${c}: Vertraulichkeitsvereinbarung steht noch offen`,
    text: (c) => `zu unserem Mandat ${c} liegt mir Ihre unterschriebene Vertraulichkeitsvereinbarung `
      + 'noch nicht vor. Ohne sie kann ich Ihnen die Unterlagen nicht zugänglich machen.\n\n'
      + 'Falls etwas an der Vereinbarung im Weg steht, sagen Sie es mir bitte. Über einzelne Punkte '
      + 'lässt sich sprechen, und manchmal ist es nur eine Formulierung.\n\n'
      + 'Hat sich Ihr Interesse erledigt, ist mir auch das eine hilfreiche Nachricht.',
  },
  4: {   // Datenraum offen
    betreff: (c) => `Mandat ${c}: wie ist Ihr Eindruck?`,
    text: (c) => `Sie haben seit einiger Zeit Zugang zum Datenraum von ${c}, und ich würde gern `
      + 'wissen, wie Ihr Eindruck ist.\n\n'
      + 'Fehlt Ihnen etwas, fragen Sie es bitte direkt. Offene Punkte lassen sich in der Regel '
      + 'schneller klären, als man annimmt, und unbeantwortete Fragen sind der häufigste Grund, '
      + 'warum ein Vorgang liegen bleibt.\n\n'
      + 'Passt es nicht, sagen Sie es mir bitte ebenfalls. Dann schliesse ich den Zugang und Sie '
      + 'haben die Sache vom Tisch.',
  },
  5: {   // LOI
    betreff: (c) => `Mandat ${c}: Stand Ihrer Absichtserklärung`,
    text: (c) => `zu ${c} steht Ihre Absichtserklärung seit einiger Zeit ohne weiteren Schritt.\n\n`
      + 'Wie ist der Stand bei Ihnen, und was brauchen Sie von unserer Seite, um weiterzukommen?\n\n'
      + 'Falls sich die Lage bei Ihnen geändert hat, ist mir eine offene Nachricht lieber als eine '
      + 'lange Pause.',
  },
};

/** Für alles ausserhalb der Liste: eine Frage ohne Annahme über den Grund. */
const ALLGEMEIN = {
  betreff: (c) => `Mandat ${c}: kurzer Zwischenstand`,
  text: (c) => `unser Mandat ${c} ruht seit einiger Zeit, und ich wollte fragen, wie der Stand bei `
    + 'Ihnen ist.\n\n'
    + 'Braucht es etwas von unserer Seite, sagen Sie es mir bitte. Ist die Sache für Sie erledigt, '
    + 'genügt mir eine Zeile.',
};

/**
 * Ein Entwurf für einen hängenden Vorgang.
 *
 * @param codename  das Mandat
 * @param stufe     funnel_stage
 * @param tage      Tage ohne Bewegung
 * @param ereignis  was zuletzt geschah, im Klartext
 * @returns {{betreff: string, text: string, stufe_name: string}}
 */
function entwurf({ codename, stufe, tage, ereignis } = {}) {
  const c = codename || 'unser Mandat';
  const vorlage = TEXTE[Number(stufe)] || ALLGEMEIN;

  // Die Dauer steht nicht im Text. „Seit 162 Tagen" liest sich wie ein Vorwurf
  // und ist obendrein unsere Zahl, nicht seine: Der Empfänger erinnert sich an
  // eine Mail, nicht an einen Zähler.
  return {
    betreff: vorlage.betreff(c),
    text: vorlage.text(c),
    stufe_name: STUFEN[Number(stufe)] || 'unbekannt',
    hinweis: `Ohne Bewegung seit ${tage} Tagen, zuletzt: ${ereignis || 'nichts vermerkt'}.`,
  };
}

/**
 * Darf dieser Kontakt überhaupt angeschrieben werden?
 *
 * Die Prüfung steht hier, damit sie VOR dem Entwurf greift. Einen Text zu
 * schreiben und erst beim Senden zu erfahren, dass der Empfänger widersprochen
 * hat, ist die Art Ablauf, bei der irgendwann jemand den Widerspruch umgeht,
 * weil der Text ja schon dasteht.
 */
function darfAngeschriebenWerden(kontakt) {
  if (!kontakt) return { erlaubt: false, grund: 'Zu diesem Vorgang gibt es keinen Kontakt im Bestand.' };
  if (!kontakt.email) return { erlaubt: false, grund: 'Für diesen Kontakt ist keine Adresse hinterlegt.' };
  if (kontakt.contact_status === 'do_not_contact' || kontakt.consent_status === 'opt_out') {
    return { erlaubt: false, grund: 'Dieser Kontakt hat der Ansprache widersprochen.' };
  }
  return { erlaubt: true };
}

module.exports = { entwurf, darfAngeschriebenWerden, STUFEN, TEXTE, ALLGEMEIN };
