// ─────────────────────────────────────────────────────────────────────────────
// Der kurze Schlüssel für die Vorschau (v0.550)
//
// Anlass, aus einer Mail eines Interessenten: „wie besprochen funktioniert mein
// Zugang zum Datenraum leider nicht", dazu ein Bild mit
// {"success":false,"error":"Nicht authentifiziert"}.
//
// Nachgestellt und bestätigt: Der Knopf „Ansehen" öffnet die Adresse der
// Vorschau in einem neuen Fenster. Dabei lädt der Browser sie selbst, und ein
// Browser schickt bei so einem Aufruf keine Authorization-Kopfzeile mit. Das
// Sitzungstoken liegt aber genau dort. Die Vorschau konnte also niemandem
// funktionieren, und zwar seit jeher: Es war kein Problem dieses Kontos.
//
// Der Ausweg ist nicht, die Vorschau zu öffnen. Er ist ein zweiter Schlüssel,
// der genau einen Zweck hat und gleich wieder verfällt:
//
//   · nur für ein Objekt in einem Mandat, nie für den ganzen Datenraum
//   · nur zum Ansehen, nie zum Schreiben
//   · zwei Minuten gültig, so lange wie ein Klick dauert
//   · er sagt, wer er ist; die Rechteprüfung läuft unverändert weiter
//
// Der letzte Punkt ist der wichtigste. Dieser Schlüssel öffnet keine Tür, er
// nennt nur den Namen des Trägers. Ob die Tür aufgeht, entscheidet danach
// dieselbe Prüfung wie bisher, mit Freigaben, Stufen und Protokoll.
// ─────────────────────────────────────────────────────────────────────────────
const jwt = require('jsonwebtoken');
const { getJwtSecret } = require('./jwtSecret');

/** So lange gilt ein Schlüssel. Ein Klick dauert Sekunden, nicht Stunden. */
const GUELTIG_SEKUNDEN = 120;

/** Der eine Zweck, für den es ihn gibt. */
const ZWECK = 'safe-vorschau';

/**
 * Einen Schlüssel für genau dieses Objekt ausstellen.
 * @returns {string}
 */
function erzeuge({ userId, projectId, itemId }) {
  return jwt.sign(
    { zweck: ZWECK, uid: Number(userId), pid: Number(projectId), iid: Number(itemId) },
    getJwtSecret(), { expiresIn: GUELTIG_SEKUNDEN });
}

/**
 * Einen Schlüssel prüfen. Gibt null zurück, wenn er nicht taugt: abgelaufen,
 * gefälscht, für einen anderen Zweck oder für ein anderes Objekt.
 */
function pruefe(wert, { projectId, itemId } = {}) {
  if (!wert) return null;
  let d;
  try { d = jwt.verify(String(wert), getJwtSecret()); } catch { return null; }
  if (!d || d.zweck !== ZWECK) return null;
  if (projectId != null && Number(d.pid) !== Number(projectId)) return null;
  if (itemId != null && Number(d.iid) !== Number(itemId)) return null;
  return { userId: Number(d.uid), projectId: Number(d.pid), itemId: Number(d.iid) };
}

module.exports = { erzeuge, pruefe, GUELTIG_SEKUNDEN, ZWECK };
