// ─────────────────────────────────────────────────────────────────────────────
// Die Ordnung des Verwaltungsbereichs (v0.530)
//
// Anlass, wörtlich: „Aktuell ist es zwischen Dashboards eine Zeile mit vielen
// Optionen versteckt. Ich finde das zu kompliziert und nicht zielführend."
//
// Einundzwanzig Reiter nebeneinander sind keine Navigation, sondern eine
// Liste, und weil sie nicht auf den Schirm passt, war die Hälfte davon hinter
// einem waagerechten Rollbalken. PhalanxOS hatte dasselbe Problem mit
// dreiundzwanzig Einträgen und hat es mit fünf Bereichen in einer Seitenleiste
// gelöst. Diese Datei ist das Gegenstück dazu, bewusst im selben Zuschnitt,
// damit man beim Wechsel zwischen beiden Häusern nicht umdenken muss.
//
// Die Reihenfolge folgt der Arbeit, nicht der Entstehungsgeschichte: erst der
// Blick aufs Ganze, dann die Mandate, dann die Menschen daran, dann die
// Ansprache, zuletzt das Haus selbst.
//
// Was in der Zählung über eine Woche nie geöffnet wurde, trägt `versteckt`.
// Es ist nicht gelöscht und nicht abgeschaltet: Die Ansicht bleibt über die
// Adresse erreichbar (/admin?tab=multiples) und über „Weitere Ansichten" am
// Fuß der Leiste. Sie nimmt nur keinen Platz mehr weg. Wird eine davon wieder
// gebraucht, genügt es, hier das Wort zu streichen.
//
// Diese Datei ist die einzige Stelle, an der die Zuordnung steht. Ein neuer
// Reiter bekommt hier eine Zeile und erscheint damit überall: in der Leiste,
// in der Kopfzeile der Seite und im Nutzungsbericht.
// ─────────────────────────────────────────────────────────────────────────────

export const BEREICHE = [
  {
    key: 'ueberblick',
    titel: 'Überblick',
    eintraege: [
      { key: 'overview', titel: 'Übersicht' },
      { key: 'berichte', titel: 'Berichte' },
    ],
  },
  {
    key: 'mandate',
    titel: 'Mandate',
    eintraege: [
      { key: 'projects', titel: 'Projekte' },
      { key: 'ndas', titel: 'NDA-Anfragen' },
      { key: 'qa', titel: 'Q&A' },
      { key: 'tasks', titel: 'Wiedervorlagen' },
      { key: 'pipeline', titel: 'Pipeline (CRM)', versteckt: true },
    ],
  },
  {
    key: 'menschen',
    titel: 'Menschen',
    eintraege: [
      { key: 'users', titel: 'Nutzer' },
      { key: 'contacts', titel: 'Kontakte' },
      { key: 'roles', titel: 'Rollen und Rechte' },
      { key: 'succession', titel: 'Nachfolge', versteckt: true },
    ],
  },
  {
    key: 'ansprache',
    titel: 'Ansprache',
    eintraege: [
      { key: 'templates', titel: 'Mailvorlagen', versteckt: true },
      { key: 'mails', titel: 'Mail-Ausgang', versteckt: true },
      { key: 'leads', titel: 'Bewertungs-Leads', versteckt: true },
      { key: 'detvals', titel: 'Ausführliche Bewertungen', versteckt: true },
      { key: 'multiples', titel: 'Multiples', versteckt: true },
      { key: 'feedback', titel: 'Feedback', versteckt: true },
    ],
  },
  {
    key: 'haus',
    titel: 'Haus',
    eintraege: [
      { key: 'phalanx', titel: 'Phalanx OS' },
      // Der Prüfpfad bleibt sichtbar, obwohl er in der Woche nicht geöffnet
      // wurde. Er ist das Mittel, mit dem sich im Streitfall belegen lässt,
      // wer wann was getan hat; so etwas sucht man nicht erst, wenn man es
      // braucht.
      { key: 'audit', titel: 'Prüfpfad' },
      { key: 'activity', titel: 'Aktivität' },
      { key: 'changelog', titel: 'Fassungen', versteckt: true },
    ],
  },
];

/** Alle Reiterschlüssel in der Reihenfolge der Bereiche. */
export function alleSchluessel() {
  return BEREICHE.flatMap((b) => b.eintraege.map((e) => e.key));
}

/** Die Beschriftung eines Reiters, auch wenn er versteckt ist. */
export function titelZu(key) {
  for (const b of BEREICHE) for (const e of b.eintraege) if (e.key === key) return e.titel;
  return key;
}

/** In welchem Bereich liegt dieser Reiter? */
export function bereichZu(key) {
  for (const b of BEREICHE) for (const e of b.eintraege) if (e.key === key) return b;
  return null;
}

/** Ist dieser Reiter aus der Leiste genommen? */
export function istVersteckt(key) {
  for (const b of BEREICHE) for (const e of b.eintraege) if (e.key === key) return Boolean(e.versteckt);
  return false;
}

/** Die Bereiche für die Leiste: ohne die versteckten, ohne leere Bereiche. */
export function fuerLeiste() {
  return BEREICHE
    .map((b) => ({ ...b, eintraege: b.eintraege.filter((e) => !e.versteckt) }))
    .filter((b) => b.eintraege.length > 0);
}

/** Die versteckten Ansichten, in einer Liste, für „Weitere Ansichten". */
export function versteckte() {
  return BEREICHE.flatMap((b) => b.eintraege.filter((e) => e.versteckt).map((e) => ({ ...e, bereich: b.titel })));
}

/** Beschriftungen als Abbildung, für Berichte, die nur den Schlüssel kennen. */
export function beschriftungen() {
  const m = {};
  for (const b of BEREICHE) for (const e of b.eintraege) m[e.key] = e.titel;
  return m;
}
