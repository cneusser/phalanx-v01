/** Changelog v0.528 (Vertraulichkeitsvereinbarung Fassung 3). */
const ENTRY = {
  version: 'v0.528', released_on: '2026-12-04',
  title: 'Die Vertraulichkeitsvereinbarung fragt jetzt, wer unterschreibt',
  items: [
    'Anlass war der Befund, dass eine Unterzeichnerin bei einem Marktteilnehmer angestellt ist. Beim Nachlesen der Vereinbarung zeigte sich: Sie hat nichts verletzt, denn die Vorlage fragte nirgends nach dem Arbeitgeber oder nach Verflechtungen. Die Lücke lag im Text, nicht im Verhalten',
    'Neuer § 2 „Angaben zur Person des Interessenten": Richtigkeit der eigenen Angaben, Offenlegung von Arbeitgeber und Verflechtungen zu Wettbewerbern, Kunden, Lieferanten und Finanzierungspartnern, Anzeige von Änderungen. Dazu das Recht, den Zugang jederzeit ohne Begründung zu beenden, und bei falschen Angaben die sofortige Rückgabe',
    'Vier weitere Stellen nachgezogen: Empfänger werden auf Verlangen benannt. Vertrauliche Informationen dürfen nicht in KI-Systeme eingegeben werden, wenn der Anbieter nicht zur Vertraulichkeit verpflichtet ist. Die Haftung ist nicht mehr nur bei Vorsatz offen, sondern auch bei grober Fahrlässigkeit, denn ihr Ausschluss wäre in vorformulierten Bedingungen regelmässig unwirksam. Die Vernichtung wird unaufgefordert bestätigt',
    'Neu ist eine Vertragsstrafe. Ihre Höhe bestimmt Phalanx nach billigem Ermessen und bleibt gerichtlich überprüfbar; eine feste Summe wäre in einer Vorlage, die alle unverändert unterzeichnen, das grössere Risiko',
    'Die 39 bereits unterzeichneten Vereinbarungen bleiben unberührt. Sie liegen als Urkunde mit ihrem Fingerabdruck; wer nach Fassung 2 unterzeichnet hat, bleibt an Fassung 2 gebunden. Die alte Fassung wird nicht gelöscht, nur inaktiv gesetzt',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
