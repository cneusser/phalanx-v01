// ─────────────────────────────────────────────────────────────────────────────
// Wen melden wir nach oben? (v0.537)
//
// Anlass, wörtlich: „Ein Kontakt, der in CapitalMatch entsteht, kommt in
// Phalanx OS nie an." Nachgeprüft an Maja Markovic: hier angelegt, oben null
// Treffer. Der Weg nach oben war als Statusmeldung gedacht und nicht als
// Datenweg; gemeldet wurde nur, wer ein Plattformkonto bekam.
//
// Diese Datei beantwortet die eine Frage, die vor jeder Meldung steht, an
// einer Stelle: Hat dieser Kontakt genug Substanz, um drüben als eigener
// Datensatz zu stehen?
//
// Die Schwelle ist bewusst niedrig, aber nicht null:
//
//   · eine E-Mail-Adresse, oder
//   · Nachname und Firma, beide gefüllt.
//
// Nicht gemeldet werden anonymisierte Kontakte, Kontakte ohne Nachnamen und
// erkennbare Platzhalter. Der Grund steht im Auftrag und ist richtig: Lieber
// eine Lücke als eine Karteileiche, die drüben für immer steht. Löschen kann
// die Gegenstelle auf unser Zutun nämlich nicht, und das soll auch so bleiben.
//
// Jede Ablehnung nennt ihren Grund. Der Trockenlauf zeigt ihn, sonst stünde
// dort nur eine Zahl, und niemand wüsste, ob die Schwelle zu hoch sitzt.
// ─────────────────────────────────────────────────────────────────────────────

// Was in einem Nachnamensfeld steht, wenn niemand den Namen kannte. Verglichen
// wird ohne Punkte und Leerzeichen, damit „k.A." und „k. A." dasselbe sind.
const PLATZHALTER = new Set([
  'ka', 'kag', 'unbekannt', 'unknown', 'test', 'testkontakt', 'muster',
  'mustermann', 'musterfrau', 'nn', 'na', 'xxx', 'dummy', 'tbd', 'keineangabe',
]);

const blank = (x) => !x || !String(x).trim();
const nackt = (x) => String(x || '').toLowerCase().replace(/[^a-zäöüß]/g, '');

/** Ist das ein Platzhalter statt eines Namens? */
function istPlatzhalter(name) {
  const n = nackt(name);
  return n.length === 0 || PLATZHALTER.has(n);
}

/**
 * Darf dieser Kontakt nach oben gemeldet werden?
 *
 * @param {object} k            Zeile aus crm_contacts
 * @param {string} [k.firma]    Name der verknüpften Firma, falls bekannt
 * @returns {{ja: boolean, grund: string}}
 */
function pruefe(k) {
  if (!k) return { ja: false, grund: 'kein Kontakt' };
  if (k.anonymized_at) return { ja: false, grund: 'anonymisiert' };
  if (blank(k.last_name)) return { ja: false, grund: 'ohne Nachnamen' };
  if (istPlatzhalter(k.last_name)) return { ja: false, grund: 'Platzhaltername' };

  const mail = !blank(k.email) || !blank(k.pool_email);
  const mitFirma = !blank(k.firma) || !blank(k.company);
  if (mail) return { ja: true, grund: 'mit Adresse' };
  if (mitFirma) return { ja: true, grund: 'Nachname und Firma' };
  return { ja: false, grund: 'ohne Anschrift' };
}

/** Kurzform für die Aufrufer, die nur ja oder nein brauchen. */
function meldefaehig(k) {
  return pruefe(k).ja;
}

// Das Stück SQL, das denselben Satz in der Datenbank zieht. Es steht hier
// neben der Funktion, damit beide zusammen geändert werden: Der Nachlauf zählt
// mit SQL über dreitausend Zeilen, der Auslöser prüft eine einzelne in
// JavaScript, und beide müssen dasselbe meinen.
const SQL_MELDEFAEHIG = `
  k.anonymized_at IS NULL
  AND btrim(coalesce(k.last_name, '')) <> ''
  AND lower(regexp_replace(coalesce(k.last_name, ''), '[^a-zA-ZäöüÄÖÜß]', '', 'g'))
      NOT IN (${[...PLATZHALTER].map((p) => `'${p}'`).join(', ')})
  AND (
    btrim(coalesce(k.email, '')) <> ''
    OR btrim(coalesce(k.pool_email, '')) <> ''
    OR EXISTS (SELECT 1 FROM crm_company_contacts cc WHERE cc.contact_id = k.id)
  )`;

module.exports = { meldefaehig, pruefe, istPlatzhalter, PLATZHALTER, SQL_MELDEFAEHIG };
