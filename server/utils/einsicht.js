// ─────────────────────────────────────────────────────────────────────────────
// Wer hat wirklich hineingesehen? (v0.518)
//
// Der Datenraum protokolliert jeden Blick, seit v0.481 lückenlos, und in sieben
// Tagen waren es 244 Zugriffe. Ausgewertet wurde davon bisher nur, wer etwas
// getan hat. Die teurere Hälfte der Wahrheit fehlte: wer Zugang bekam und ihn
// nie benutzt hat.
//
// Das ist die ehrlichste Zahl, die diese Plattform über die Qualität ihrer
// Interessenten erzeugen kann. Bei FARADAY haben 39 Personen unterschrieben.
// Wie viele davon den Datenraum je geöffnet haben, wusste bis jetzt niemand,
// und jede Antwort darauf verändert, wie man den nächsten Prozess aufsetzt:
//
//   Viele öffnen und lesen weiter  → die Auswahl stimmt, es hakt am Abschluss
//   Viele unterschreiben und nichts → die Ansprache erzeugt Höflichkeit, nicht
//                                     Interesse, und davon hilft keine Menge
//
// Der bestehende Zugriffsbericht in safe.js bleibt, wo er ist: Er beantwortet
// die Frage nach dem einzelnen Dokument, im Datenraum selbst. Diese Datei
// beantwortet die Frage nach der Person, über alle Mandate, und zählt dabei
// auch die Null.
//
// Was hier nicht passiert: bewerten. Dass jemand nicht hineingesehen hat, kann
// zehn Gründe haben, von Urlaub bis Beauftragung eines Beraters. Gemeldet wird
// die Tatsache.
// ─────────────────────────────────────────────────────────────────────────────

/** Stufen, auf denen jemand den Datenraum sehen darf. */
const MIT_ZUGANG = ['dataroom_granted', 'loi'];

const tageSeit = (wert, jetzt = Date.now()) => {
  if (!wert) return null;
  const t = new Date(wert).getTime();
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.floor((jetzt - t) / 86400000));
};

/**
 * Der Einsichtsbericht für ein Mandat, oder für alle.
 *
 * Grundlage ist die Liste derer, die Zugang HABEN, nicht die Liste derer, die
 * etwas getan haben. Ein Linksaussenverbund auf das Protokoll, damit die Null
 * eine Zeile bekommt statt zu fehlen.
 */
async function einsicht(db, { projectId = null, grenze = 300 } = {}) {
  const wo = projectId ? 'AND i.project_id = ?' : '';
  const werte = projectId ? [projectId] : [];

  const zeilen = await db.all(
    `SELECT i.project_id, i.buyer_id, i.stage, i.updated_at AS zugang_seit,
            p.codename, p.mandate_type,
            u.email, u.first_name, u.last_name, u.company,
            COALESCE(z.ansichten, 0)::int   AS ansichten,
            COALESCE(z.downloads, 0)::int   AS downloads,
            COALESCE(z.dokumente, 0)::int   AS dokumente,
            z.zuletzt,
            z.erstmals,
            (SELECT max(COALESCE(nr.signed_at, nr.online_consent_at)) FROM nda_requests nr
              WHERE nr.project_id = i.project_id AND nr.user_id = i.buyer_id) AS nda_am,
            (SELECT count(*) FROM safe_items s
              WHERE s.project_id = i.project_id AND s.is_folder = 0 AND s.deleted_at IS NULL)::int AS bestand
       FROM interests i
       JOIN projects p ON p.id = i.project_id
       JOIN users u ON u.id = i.buyer_id
       LEFT JOIN (
         SELECT project_id, user_id,
                count(*) FILTER (WHERE action = 'view')     AS ansichten,
                count(*) FILTER (WHERE action = 'download') AS downloads,
                count(DISTINCT item_id)                     AS dokumente,
                max(created_at)                             AS zuletzt,
                min(created_at)                             AS erstmals
           FROM safe_access_log GROUP BY project_id, user_id
       ) z ON z.project_id = i.project_id AND z.user_id = i.buyer_id
      WHERE i.stage IN (${MIT_ZUGANG.map(() => '?').join(', ')}) ${wo}
      ORDER BY p.codename, COALESCE(z.zuletzt, '1970-01-01'::timestamptz) DESC`,
    [...MIT_ZUGANG, ...werte]).catch(() => []);

  const jetzt = Date.now();
  const alle = (zeilen || []).map((z) => {
    const ansichten = Number(z.ansichten || 0);
    const downloads = Number(z.downloads || 0);
    return {
      project_id: z.project_id,
      codename: z.codename,
      user_id: z.buyer_id,
      email: z.email,
      name: `${z.first_name || ''} ${z.last_name || ''}`.trim() || z.email,
      firma: z.company || null,
      stage: z.stage,
      zugang_seit: z.zugang_seit || null,
      tage_mit_zugang: tageSeit(z.zugang_seit, jetzt),
      nda_am: z.nda_am || null,
      ansichten,
      downloads,
      dokumente: Number(z.dokumente || 0),
      bestand: Number(z.bestand || 0),
      erstmals: z.erstmals || null,
      zuletzt: z.zuletzt || null,
      tage_seit_einsicht: tageSeit(z.zuletzt, jetzt),
      nie_geoeffnet: ansichten + downloads === 0,
      // Wie viel des Bestands die Person berührt hat. Kein Urteil, nur ein
      // Verhältnis: Wer drei von 72 Unterlagen geöffnet hat, hat etwas
      // anderes getan als jemand, der sechzig geöffnet hat.
      anteil_bestand: Number(z.bestand || 0)
        ? Math.round((Number(z.dokumente || 0) / Number(z.bestand)) * 100) : null,
    };
  });

  const mandate = [];
  for (const z of alle) {
    let m = mandate.find((x) => x.project_id === z.project_id);
    if (!m) {
      m = { project_id: z.project_id, codename: z.codename, personen: [], bestand: z.bestand };
      mandate.push(m);
    }
    if (m.personen.length < grenze) m.personen.push(z);
  }
  for (const m of mandate) {
    m.mit_zugang = m.personen.length;
    m.nie_geoeffnet = m.personen.filter((p) => p.nie_geoeffnet).length;
    m.anteil_nie = m.mit_zugang ? Math.round((m.nie_geoeffnet / m.mit_zugang) * 100) : 0;
  }
  mandate.sort((a, b) => b.mit_zugang - a.mit_zugang);

  return {
    mandate,
    mit_zugang: alle.length,
    nie_geoeffnet: alle.filter((p) => p.nie_geoeffnet).length,
    anteil_nie: alle.length ? Math.round((alle.filter((p) => p.nie_geoeffnet).length / alle.length) * 100) : 0,
    // Wer einmal da war und seit über 30 Tagen nicht mehr: angefangen und
    // liegengelassen. Für das Nachfassen der interessantere Fall als die Null,
    // weil dort schon Arbeit investiert wurde.
    eingeschlafen: alle.filter((p) => !p.nie_geoeffnet && (p.tage_seit_einsicht || 0) > 30).length,
  };
}

/**
 * Welche Bereiche des Datenraums hat eine Person angesehen?
 *
 * Bereich heisst hier: der oberste Ordner über dem Dokument. „Hat die Verträge
 * gelesen, die Finanzen nicht" ist die Auskunft, die ein Mandant verstehen
 * kann, und sie sagt mehr über die Absicht als jede Zahl.
 */
async function bereicheFuer(db, projectId, userId) {
  const zeilen = await db.all(
    `WITH RECURSIVE baum AS (
       SELECT id, parent_id, name, id AS wurzel, name AS bereich
         FROM safe_items WHERE project_id = ? AND parent_id IS NULL
       UNION ALL
       SELECT s.id, s.parent_id, s.name, b.wurzel, b.bereich
         FROM safe_items s JOIN baum b ON s.parent_id = b.id
        WHERE s.project_id = ?
     )
     SELECT b.bereich,
            count(*) FILTER (WHERE l.action = 'view')::int     AS ansichten,
            count(*) FILTER (WHERE l.action = 'download')::int AS downloads,
            max(l.created_at) AS zuletzt
       FROM safe_access_log l
       JOIN baum b ON b.id = l.item_id
      WHERE l.project_id = ? AND l.user_id = ?
      GROUP BY b.bereich
      ORDER BY max(l.created_at) DESC`,
    [projectId, projectId, projectId, userId]).catch(() => []);
  return zeilen || [];
}

module.exports = { einsicht, bereicheFuer, MIT_ZUGANG, tageSeit };
