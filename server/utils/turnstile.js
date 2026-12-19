// ─────────────────────────────────────────────────────────────────────────────
// Cloudflare Turnstile: Bot-/Roboter-Test bei Anmeldung und Registrierung.
//
// Kostenlos (Cloudflare-Konto genügt). Zwei Schlüssel im Turnstile-Dashboard:
//   · Site Key   → TURNSTILE_SITE_KEY   (öffentlich, im Browser)
//   · Secret Key → TURNSTILE_SECRET     (geheim, nur Server)
//
// Ist TURNSTILE_SECRET NICHT gesetzt, ist die Prüfung deaktiviert (fail-open),
// damit die Plattform ohne Konfiguration weiterläuft. Sobald der Schlüssel
// gesetzt ist, wird jeder Login/Registrierungs-Versuch serverseitig verifiziert.
// ─────────────────────────────────────────────────────────────────────────────

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

// Ersatz-Token des Clients, wenn das Widget nicht geladen/abgeschlossen werden
// konnte (blockiertes Netzwerk, Cloudflare-Störung, Browser-Erweiterung).
const UNAVAILABLE = '__unavailable__';

function isEnabled() {
  return !!process.env.TURNSTILE_SECRET;
}

// Gibt true zurück, wenn der Token gültig ist ODER die Prüfung deaktiviert ist.
/**
 * @param {string} token
 * @param {string} ip
 * @param {{zweck?: 'login'|'registrierung'}} optionen
 */
async function verifyTurnstile(token, ip, { zweck = 'login' } = {}) {
  if (!isEnabled()) return true;                 // nicht konfiguriert → nicht blockieren

  // ── Der Ersatzweg war die offene Tür (v0.555) ───────────────────────────
  //
  // Hier stand: Konnte das Widget beim Nutzer nicht laden, schickt der Browser
  // ein Ersatzkennwort, und wir lassen durch. Gedacht war das für Menschen mit
  // blockierendem Browser. Benutzt hat es ein Roboter, der dasselbe
  // Ersatzkennwort einfach mitschickt. Ergebnis: 228 Registrierungen in
  // dreissig Tagen, die wenigsten echt, obwohl der Schlüssel gesetzt war.
  //
  // Der Ausweg trennt nach Zweck, weil der Schaden verschieden gross ist:
  //
  //   Anmeldung      Hier bleibt der Ersatzweg offen. Wer sich anmeldet,
  //                  braucht ohnehin gültige Zugangsdaten, und einen echten
  //                  Nutzer auszusperren wäre der grössere Schaden.
  //
  //   Registrierung  Hier ist er zu. Ein Roboter kostet nichts und kommt
  //                  tausendfach; ein Mensch, dessen Browser das Widget
  //                  blockiert, bekommt eine Meldung mit unserer Adresse und
  //                  schreibt uns. Das ist eine Mail, kein verlorenes Mandat.
  if (token === UNAVAILABLE) {
    if (zweck === 'registrierung') {
      console.warn(`[turnstile] Registrierung ohne Bot-Test abgewiesen (IP ${ip || 'unbekannt'})`);
      return false;
    }
    console.warn(`[turnstile] Widget nicht verfügbar, Anmeldung ohne Bot-Test durchgelassen (IP ${ip || 'unbekannt'})`);
    return true;
  }
  // v0.497: Kein Token heisst fast immer „der Test war noch nicht fertig",
  // nicht „Roboter". Abgewiesen wird weiterhin, aber der Fall wird sichtbar,
  // damit man ihn zaehlen kann statt ihn zu erraten.
  if (!token) {
    console.warn(`[turnstile] Anfrage ohne Token abgewiesen (IP ${ip || 'unbekannt'})`);
    return false;
  }
  try {
    const body = new URLSearchParams();
    body.append('secret', process.env.TURNSTILE_SECRET);
    body.append('response', String(token));
    if (ip) body.append('remoteip', String(ip));
    const res = await fetch(VERIFY_URL, { method: 'POST', body });
    const data = await res.json().catch(() => ({}));
    if (!data || data.success !== true) {
      // Cloudflare nennt den Grund. Ohne ihn raet man zwischen abgelaufenem
      // Token, falscher Domain und verbrauchtem Token.
      console.warn(`[turnstile] abgelehnt (IP ${ip || 'unbekannt'}): ${JSON.stringify((data && data['error-codes']) || [])}`);
      return false;
    }
    return true;
  } catch (e) {
    // ── Auch die Störung trennt nach Zweck (v0.555) ───────────────────────
    //
    // Hier stand ein blankes `return true`. Ist Cloudflare nicht erreichbar,
    // liess diese Zeile jede Anfrage durch, und ein Roboter kann eine Störung
    // nicht herbeiführen, aber er kann sie abwarten. Bei der Anmeldung bleibt
    // es dabei, bei der Registrierung nicht: Ein paar Stunden ohne neue
    // Registrierungen sind zu verkraften, tausend Werbeeinträge nicht.
    console.warn(`[turnstile] Prüfung gestört (IP ${ip || 'unbekannt'}): ${e.message}`);
    return zweck !== 'registrierung';
  }
}

module.exports = { verifyTurnstile, isEnabled };
