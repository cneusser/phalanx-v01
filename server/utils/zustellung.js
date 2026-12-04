// ─────────────────────────────────────────────────────────────────────────────
// Kam das Vertragsexemplar an? (v0.527)
//
// Anlass: Bei einer unterzeichneten Vereinbarung stand die Benachrichtigung im
// Protokoll als nicht zugestellt. Eine Vereinbarung, von der der Unterzeichner
// kein Exemplar in der Hand hält, ist als Nachweis weniger wert, auch wenn sie
// wirksam ist. Die Frage „bei wem noch?" liess sich bisher nur Zeile für Zeile
// im Mailprotokoll beantworten.
//
// Diese Datei ist die eine Stelle, die den Zustellstand bestimmt. Drei Werte,
// und nur drei:
//
//   zugestellt     es gibt einen erfolgreichen Versand an die Adresse des
//                  Unterzeichners, nach der Unterschrift
//   fehlgeschlagen es gibt einen Versuch, und der letzte ist gescheitert
//   kein_versand   es gibt zu dieser Vereinbarung keinen Versuch
//
// „kein_versand" ist bewusst nicht dasselbe wie „fehlgeschlagen". Im ersten
// Fall wurde nichts versucht (etwa weil der Versand damals nicht eingerichtet
// war), im zweiten hat jemand es versucht und es ging nicht. Wer nachfasst,
// braucht diesen Unterschied.
//
// Zugeordnet wird über zwei Wege, weil der ältere Bestand den ersten nicht
// kennt: über user_id und project_id im Mailprotokoll (seit dieser Fassung
// mitgeschrieben) oder, wo die fehlen, über Empfängeradresse und Deckname im
// Betreff. Der zweite Weg ist der schwächere; er ist als solcher gekennzeichnet
// (`zuordnung`), damit niemand ein Ergebnis für härter nimmt, als es ist.
// ─────────────────────────────────────────────────────────────────────────────

// Der Betreff der Mail an den Unterzeichner trägt den Decknamen. Gesucht wird
// nach Deckname UND dem Wort, nicht nach einem von beiden: „FARADAY" allein
// träfe auch die Freigabemail des Datenraums.
const BETREFF_SQL = `(e.subject ILIKE '%Vertraulichkeitsvereinbarung%' AND e.subject ILIKE ('%' || p.codename || '%'))`;

// Ein Versand gehört zu dieser Unterschrift, wenn er danach liegt. Zwei Minuten
// Vorlauf, weil Unterschrift und Mail im selben Vorgang entstehen und die Uhren
// von Datenbank und Mailprotokoll nicht auf die Sekunde gleich laufen müssen.
const ZEIT_SQL = `e.created_at >= n.online_consent_at - interval '2 minutes'`;

const TREFFER_SQL = `
  lower(e.to_email) = lower(u.email)
  AND ${ZEIT_SQL}
  AND (
    (e.user_id = u.id AND e.project_id = p.id)
    OR (e.user_id IS NULL AND ${BETREFF_SQL})
  )`;

/**
 * Zustellstand aller online unterzeichneten Vereinbarungen.
 *
 * Extern hochgelegte Vereinbarungen bleiben ausserhalb: Dort hat niemand eine
 * Mail versprochen, das Exemplar liegt beim Unterzeichner ohnehin.
 *
 * @param {object} db
 * @param {object} [opt]
 * @param {number} [opt.projectId]  nur ein Mandat
 * @param {boolean} [opt.nurOffene] nur fehlgeschlagen und kein_versand
 */
async function stand(db, { projectId = null, nurOffene = false } = {}) {
  const zeilen = await db.all(`
    SELECT n.id                AS nda_id,
           n.project_id,
           n.user_id,
           n.online_consent_at,
           n.consent_name,
           n.countersigned_at,
           p.codename,
           u.email,
           u.first_name,
           u.last_name,
           u.company,
           letzte.status       AS letzter_status,
           letzte.created_at   AS letzter_versuch,
           letzte.error        AS letzter_fehler,
           letzte.user_id      AS letzte_user_id,
           versuche.anzahl     AS versuche,
           erfolg.wann         AS zugestellt_am
      FROM nda_requests n
      JOIN projects p ON p.id = n.project_id
      JOIN users    u ON u.id = n.user_id
      LEFT JOIN LATERAL (
        SELECT e.status, e.created_at, e.error, e.user_id
          FROM email_log e
         WHERE ${TREFFER_SQL}
         ORDER BY e.created_at DESC
         LIMIT 1
      ) letzte ON true
      LEFT JOIN LATERAL (
        SELECT count(*)::int AS anzahl
          FROM email_log e
         WHERE ${TREFFER_SQL}
      ) versuche ON true
      LEFT JOIN LATERAL (
        SELECT max(e.created_at) AS wann
          FROM email_log e
         WHERE ${TREFFER_SQL} AND e.status = 'sent'
      ) erfolg ON true
     WHERE n.online_consent_at IS NOT NULL
       AND u.email IS NOT NULL
       AND (CAST(? AS integer) IS NULL OR n.project_id = CAST(? AS integer))
     ORDER BY n.online_consent_at DESC`,
    [projectId, projectId]);

  const alle = (zeilen || []).map((z) => {
    const stufe = z.zugestellt_am ? 'zugestellt'
      : (z.versuche > 0 ? 'fehlgeschlagen' : 'kein_versand');
    return {
      nda_id: z.nda_id,
      project_id: z.project_id,
      user_id: z.user_id,
      codename: z.codename,
      name: [z.first_name, z.last_name].filter(Boolean).join(' ').trim() || z.consent_name || z.email,
      unterzeichnet_als: z.consent_name || null,
      email: z.email,
      firma: z.company || null,
      unterzeichnet_am: z.online_consent_at,
      gegengezeichnet_am: z.countersigned_at || null,
      zustellung: stufe,
      zugestellt_am: z.zugestellt_am || null,
      letzter_versuch: z.letzter_versuch || null,
      letzter_fehler: z.letzter_fehler || null,
      versuche: z.versuche || 0,
      // Wie sicher die Zuordnung ist: über die Kennungen oder nur über den
      // Betreff. Ohne jeden Versuch gibt es nichts zuzuordnen.
      zuordnung: z.versuche > 0 ? (z.letzte_user_id ? 'kennung' : 'betreff') : null,
    };
  });

  const offene = alle.filter((z) => z.zustellung !== 'zugestellt');
  return {
    zeilen: nurOffene ? offene : alle,
    zahlen: {
      gesamt: alle.length,
      zugestellt: alle.filter((z) => z.zustellung === 'zugestellt').length,
      fehlgeschlagen: alle.filter((z) => z.zustellung === 'fehlgeschlagen').length,
      kein_versand: alle.filter((z) => z.zustellung === 'kein_versand').length,
      offen: offene.length,
    },
  };
}

const WORTE = {
  zugestellt: 'zugestellt',
  fehlgeschlagen: 'Zustellung gescheitert',
  kein_versand: 'kein Versand verzeichnet',
};

module.exports = { stand, WORTE };
