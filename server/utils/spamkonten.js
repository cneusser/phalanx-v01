// ─────────────────────────────────────────────────────────────────────────────
// Werberoboter an der Anmeldung (v0.554)
//
// Anlass: 228 Registrierungen in 30 Tagen, die wenigsten davon echt. In der
// Nutzerliste standen Namen wie „15k TL bonusu al, sahne simdi senin
// https://shorturl.ly/..." Das ist kein Interessent, das ist ein Werbeeintrag,
// der darauf setzt, dass irgendwer die Liste liest.
//
// Hereingekommen sind sie durch eine Tuer, die wir selbst offen gelassen
// haben: Der Bot-Test laesst ein Ersatzkennwort durch, wenn das Widget beim
// Nutzer nicht laden konnte. Das war fuer echte Menschen mit blockierendem
// Browser gedacht. Ein Roboter schickt dasselbe Kennwort einfach mit.
//
// Diese Datei prueft nicht, ob jemand ein Roboter ist, sondern ob der Eintrag
// Werbung ist. Das ist die leichtere und verlaesslichere Frage: Ein Mensch
// schreibt keine Kurz-URL in sein Namensfeld.
//
// Zwei Grundsaetze:
//
//   Nur eindeutige Muster. Lieber ein Werbeeintrag zu wenig gefunden als ein
//   echter Interessent abgewiesen. Wer sich anmeldet, waehrend wir ihn
//   ansprechen, darf nicht an einem Filter scheitern.
//
//   Die Pruefung sagt, woran sie es erkannt hat. Ein Urteil ohne Begruendung
//   laesst sich nicht nachsehen und nicht widerlegen.
// ─────────────────────────────────────────────────────────────────────────────

/** Eine Adresse im Text ist in einem Namensfeld nie richtig. */
const URL_MUSTER = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(ly|link|click|top|xyz|site|online|shop|icu|buzz|cfd|sbs|lol)\b)/i;

/** Zeichen, die in einem Namen nichts zu suchen haben. */
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/u;

/** Woerter aus der Glueckspiel- und Bonuswerbung, die diese Welle benutzt. */
const WERBEWOERTER = [
  'bonus', 'bonusu', 'casino', 'kasino', 'bahis', 'bet', 'slot', 'jackpot',
  'kredi', 'loan', 'crypto', 'bitcoin', 'forex', 'viagra', 'porn', 'escort',
  'followers', 'takipci', 'deneme',
];

/** Mehr als zwei Ziffern im Nachnamen deutet auf eine erzeugte Kennung. */
const VIELE_ZIFFERN = /\d{4,}/;

function text(...teile) {
  return teile.map((t) => String(t == null ? '' : t)).join(' ').trim();
}

/**
 * Ist dieser Eintrag Werbung?
 *
 * @param {{first_name?, last_name?, company?, email?, position?}} konto
 * @returns {{werbung: boolean, gruende: string[]}}
 */
function pruefe(konto = {}) {
  const name = text(konto.first_name, konto.last_name);
  const alles = text(konto.first_name, konto.last_name, konto.company, konto.position);
  const gruende = [];

  if (URL_MUSTER.test(alles)) gruende.push('Adresse im Namens- oder Firmenfeld');
  if (EMOJI.test(alles)) gruende.push('Bildzeichen im Namen');

  const klein = ` ${alles.toLowerCase()} `;
  const treffer = WERBEWOERTER.filter((w) => klein.includes(` ${w} `) || klein.includes(`${w},`));
  if (treffer.length) gruende.push(`Werbewort: ${treffer.slice(0, 3).join(', ')}`);

  // Ein sehr langer „Name" ist in Wahrheit ein Werbesatz.
  if (name.length > 60) gruende.push('Namensfeld ist ein ganzer Satz');
  if (VIELE_ZIFFERN.test(text(konto.last_name))) gruende.push('Ziffernfolge im Nachnamen');

  return { werbung: gruende.length > 0, gruende };
}

/** Kurzform für die Stellen, die nur ja oder nein brauchen. */
const istWerbung = (konto) => pruefe(konto).werbung;

module.exports = { pruefe, istWerbung, URL_MUSTER, WERBEWOERTER };
