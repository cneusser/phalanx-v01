// ─────────────────────────────────────────────────────────────────────────────
// Die Longlist eines Mandats (v0.540)
//
// Anlass: Die Liste der Kandidaten entsteht heute in Excel und kommt erst beim
// Import in die Plattform. Damit geht verloren, was vorher entschieden wurde:
// warum jemand draufsteht, warum jemand wieder heruntergefallen ist, und wer
// das wann entschieden hat. Beim nächsten Mandat in derselben Branche fängt
// man von vorne an.
//
// Diese Datei ist die eine Stelle, die sagt, was zur Longlist gehört. Zwei
// Stufen, und der Unterschied zwischen ihnen ist der ganze Vorgang:
//
//   Stufe 0  „Longlist zur Freigabe"    unser Vorschlag
//   Stufe 1  „Shortlist freigegeben"    der Verkäufer hat zugestimmt
//
// Wer aussortiert wird, verschwindet nicht. Er bleibt mit Begründung stehen,
// denn die Frage „warum haben wir die eigentlich nicht angesprochen?" kommt
// zuverlässig, und zwar Monate später.
// ─────────────────────────────────────────────────────────────────────────────

const PASSUNG = ['hoch', 'mittel', 'niedrig'];

/** Zahl für die Sortierung: hoch zuerst, ohne Angabe zuletzt. */
const RANG = { hoch: 0, mittel: 1, niedrig: 2 };

/**
 * Die Longlist eines Mandats.
 *
 * @returns {{eintraege: Array, zahlen: object}}
 */
async function longlist(db, projectId) {
  const zeilen = await db.all(`
    SELECT dp.id, dp.funnel_stage, dp.party_status, dp.party_role, dp.passung, dp.longlist_notiz,
           dp.seller_approved, dp.seller_approved_at, dp.created_at, dp.source,
           dp.contact_id, dp.company_id,
           k.first_name, k.last_name, k.email, k.buyer_type,
           c.name AS firma, c.city AS firmenort, c.website AS firmenweb,
           u.email AS freigegeben_von
      FROM crm_deal_parties dp
      LEFT JOIN crm_contacts k ON k.id = dp.contact_id
      LEFT JOIN crm_companies c ON c.id = dp.company_id
      LEFT JOIN users u ON u.id = dp.seller_approved_by
     WHERE dp.project_id = ?
       AND dp.funnel_stage <= 1
       AND (dp.party_role IS NULL OR dp.party_role NOT IN ('seller', 'advisor'))
     ORDER BY dp.id ASC`, [projectId]).catch(() => []);

  const eintraege = (zeilen || []).map((z) => ({
    ...z,
    name: [z.first_name, z.last_name].filter(Boolean).join(' ').trim() || null,
    // Eine Longlist kennt drei Zustände, und nur drei. Alles Feinere gehört
    // in die Notiz, nicht in ein weiteres Feld.
    stand: z.party_status === 'dropped' ? 'aussortiert'
      : (Number(z.funnel_stage) === 1 ? 'freigegeben' : 'vorgeschlagen'),
  })).sort((a, b) => {
    const ra = (RANG[a.passung] ?? 3) - (RANG[b.passung] ?? 3);
    if (ra) return ra;
    return (a.name || a.firma || '').localeCompare(b.name || b.firma || '', 'de');
  });

  const zaehle = (stand) => eintraege.filter((e) => e.stand === stand).length;
  return {
    eintraege,
    zahlen: {
      gesamt: eintraege.length,
      vorgeschlagen: zaehle('vorgeschlagen'),
      freigegeben: zaehle('freigegeben'),
      aussortiert: zaehle('aussortiert'),
      ohne_passung: eintraege.filter((e) => e.stand !== 'aussortiert' && !e.passung).length,
    },
  };
}

/** Ist das eine Passung, die wir kennen? */
function passungGueltig(wert) {
  return wert == null || wert === '' || PASSUNG.includes(String(wert));
}

// ── Die Freigabe ist eine Sperre, nicht nur eine Anzeige (v0.542) ────────────
//
// Stufe 0 heisst: wir schlagen jemanden vor, der Verkaeufer hat noch nicht
// zugestimmt. Wer in diesem Zustand eine Mail bekommt, ist am Mandanten vorbei
// angeschrieben worden, und das laesst sich nicht zurueckholen. Deshalb hindert
// die Stufe den Versand, statt nur eine Farbe zu setzen.
//
// Bewusst eng: Nur wer in DIESEM Mandat auf Stufe 0 steht, wird gesperrt. Wer
// dort gar nicht gefuehrt wird, hat mit der Longlist nichts zu tun und wird wie
// bisher behandelt.
const GRUND_NICHT_FREIGEGEBEN = 'noch nicht freigegeben';

/**
 * Welche dieser Kontakte stehen in diesem Mandat noch auf Stufe 0?
 *
 * @param {object} t    Abfragehelfer mit all(), bereits auf den Mandanten begrenzt
 * @param {number} projectId
 * @param {number[]} contactIds
 * @returns {Promise<Set<number>>}
 */
async function nichtFreigegebene(t, projectId, contactIds) {
  const ids = (contactIds || []).map(Number).filter(Boolean);
  if (!ids.length) return new Set();
  const platzhalter = ids.map(() => '?').join(', ');
  const zeilen = await t.all(`
    SELECT contact_id FROM crm_deal_parties
     WHERE project_id = ? AND funnel_stage = 0 AND contact_id IN (${platzhalter})`,
  [projectId, ...ids]).catch(() => []);
  return new Set((zeilen || []).map((z) => Number(z.contact_id)));
}

module.exports = { longlist, PASSUNG, passungGueltig, nichtFreigegebene, GRUND_NICHT_FREIGEGEBEN };
