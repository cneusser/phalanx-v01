// ─────────────────────────────────────────────────────────────────────────────
// Was hat diese Person getan? (v0.524)
//
// Anlass, wörtlich: „Weiterhin möchte ich eine Statistik haben, wo überall der
// User geklickt hat, welche Dokumente er angesehen oder heruntergeladen hat.
// Das möchte ich für alle haben."
//
// Aufgezeichnet wurde das längst, nur an fünf Stellen gleichzeitig: Seiten und
// Klicks im Aktivitätsprotokoll, Dokumente im Zugriffsprotokoll des
// Datenraums, versendete Mails im Ausgangsbuch, Antworten im Gesprächsverlauf,
// Unterschriften bei den NDA-Vorgängen. Jede dieser Listen für sich beantwortet
// die Frage nicht, und wer sie von Hand zusammensucht, tut es einmal.
//
// Diese Datei legt sie nebeneinander, nach Zeit sortiert, und zählt, was
// zählbar ist. Zwei Dinge sind dabei wichtiger, als es aussieht:
//
//   1. Dokumente werden beim Namen genannt, nicht als Zahl. „Hat 14 Dateien
//      geöffnet" ist eine andere Auskunft als „hat die Kundenliste und die
//      Lohnbuchhaltung heruntergeladen, sonst nichts".
//   2. Abgewiesene Versuche gehören dazu. Dass jemand an eine gesperrte
//      Unterlage wollte, ist in einem Verkaufsprozess die interessantere
//      Beobachtung als ein geglückter Abruf.
//
// Was hier nicht passiert: bewerten. Viele Zugriffe sind kein Verdacht, es ist
// die häufigste Form von Interesse.
// ─────────────────────────────────────────────────────────────────────────────

/** Was die Aktionen aus dem Protokoll auf Deutsch bedeuten. */
const WORTE = {
  ACCESS_DETAILS: 'Mandat angesehen',
  ACCESS_DETAILS_DENIED: 'Mandat angesehen, abgewiesen',
  ACCESS_DOCLIST: 'Dokumentenliste geöffnet',
  ACCESS_DOCLIST_DENIED: 'Dokumentenliste geöffnet, abgewiesen',
  EXPOSE_VIEW: 'Exposé angesehen',
  EXPOSE_PDF: 'Exposé als PDF geholt',
  SAFE_VIEW: 'Datenraum geöffnet',
  SAFE_DOWNLOAD_ZIP: 'Ordner als Archiv geladen',
  DOWNLOAD_DENIED: 'Download abgewiesen',
  DOWNLOAD_LINK_CREATED: 'Unterlagen-Link erstellt',
  DOWNLOAD_LINK_DENIED: 'Unterlagen-Link abgewiesen',
  SHARE_LINK_ACK: 'Vertraulichkeit über Link bestätigt',
  SHARE_LINK_DOWNLOAD: 'über Unterlagen-Link geladen',
  CONNECTION_REQUEST: 'Interesse bekundet',
  MESSAGE_SENT: 'Nachricht geschrieben',
  QA_QUESTION_ASKED: 'Frage gestellt',
  QA_DENIED: 'Frage abgewiesen',
  WATCHLIST_ADD: 'auf die Merkliste gesetzt',
  VALUATION_QUICK: 'Schnellbewertung benutzt',
  DETAILED_VALUATION_CREATE: 'ausführliche Bewertung angelegt',
  NOTIFICATION_PREFS_UPDATE: 'Benachrichtigungen geändert',
};

const wort = (a) => WORTE[a] || String(a || '').toLowerCase().replace(/_/g, ' ');

/** Ein abgewiesener Versuch? Die zählen eigens. */
const abgewiesen = (a) => /_DENIED$/.test(String(a || ''));

/**
 * Die Spur einer Person.
 *
 * @param db
 * @param userId   das Plattform-Konto
 * @param grenze   wie viele Ereignisse je Quelle höchstens
 */
async function spurFuer(db, userId, { grenze = 400 } = {}) {
  const uid = Number(userId);
  if (!uid) return null;

  const nutzer = await db.get(
    `SELECT id, email, first_name, last_name, company, role, created_at, last_login
       FROM users WHERE id = ?`, [uid]).catch(() => null);
  if (!nutzer) return null;

  const [klicks, dokumente, mails, antworten, ndas, zugaenge] = await Promise.all([
    db.all(
      `SELECT a.ts AS wann, a.action, a.resource, a.resource_id, a.ip, p.codename
         FROM activity_log a
         LEFT JOIN projects p ON p.id = a.resource_id AND a.resource = 'project'
        WHERE a.actor_id = ? ORDER BY a.ts DESC LIMIT ?`, [uid, grenze]).catch(() => []),
    db.all(
      `SELECT l.created_at, l.action, l.item_id, s.name AS datei, p.codename
         FROM safe_access_log l
         LEFT JOIN safe_items s ON s.id = l.item_id
         LEFT JOIN projects p ON p.id = l.project_id
        WHERE l.user_id = ? ORDER BY l.created_at DESC LIMIT ?`, [uid, grenze]).catch(() => []),
    db.all(
      `SELECT e.created_at, e.subject, e.mail_type, e.status, p.codename
         FROM email_log e LEFT JOIN projects p ON p.id = e.project_id
        WHERE e.user_id = ? OR lower(e.to_email) = lower(?)
        ORDER BY e.created_at DESC LIMIT ?`, [uid, nutzer.email, grenze]).catch(() => []),
    db.all(
      `SELECT COALESCE(m.sent_at, m.created_at) AS wann, m.direction, m.subject, p.codename
         FROM crm_messages m
         LEFT JOIN crm_contacts k ON k.id = m.contact_id
         LEFT JOIN projects p ON p.id = m.project_id
        WHERE k.user_id = ? ORDER BY COALESCE(m.sent_at, m.created_at) DESC LIMIT ?`, [uid, grenze]).catch(() => []),
    db.all(
      `SELECT n.sent_at, n.signed_at, n.online_consent_at, n.status, p.codename
         FROM nda_requests n LEFT JOIN projects p ON p.id = n.project_id
        WHERE n.user_id = ? ORDER BY n.id DESC LIMIT 50`, [uid]).catch(() => []),
    db.all(
      `SELECT i.stage, i.updated_at, p.codename
         FROM interests i JOIN projects p ON p.id = i.project_id
        WHERE i.buyer_id = ? ORDER BY i.updated_at DESC LIMIT 50`, [uid]).catch(() => []),
  ]);

  // ── Alles auf eine Zeitleiste ─────────────────────────────────────────────
  const zeitleiste = [];
  for (const k of klicks || []) {
    zeitleiste.push({ wann: k.wann, art: 'klick', was: wort(k.action),
      mandat: k.codename || null, abgewiesen: abgewiesen(k.action), roh: k.action });
  }
  for (const d of dokumente || []) {
    zeitleiste.push({ wann: d.created_at, art: d.action === 'download' ? 'download' : 'ansicht',
      was: `${d.action === 'download' ? 'heruntergeladen' : 'angesehen'}: ${d.datei || 'gelöschte Unterlage'}`,
      mandat: d.codename || null, datei: d.datei || null, abgewiesen: false });
  }
  for (const m of mails || []) {
    zeitleiste.push({ wann: m.created_at, art: 'mail',
      was: `Mail erhalten: ${m.subject || m.mail_type}${m.status === 'failed' ? ' (nicht zugestellt)' : ''}`,
      mandat: m.codename || null, abgewiesen: false });
  }
  for (const a of antworten || []) {
    zeitleiste.push({ wann: a.wann, art: 'nachricht',
      was: `${a.direction === 'in' ? 'geantwortet' : 'angeschrieben'}: ${a.subject || 'ohne Betreff'}`,
      mandat: a.codename || null, abgewiesen: false });
  }
  for (const n of ndas || []) {
    const unterschrift = n.signed_at || n.online_consent_at;
    if (unterschrift) {
      zeitleiste.push({ wann: unterschrift, art: 'nda', was: 'Vertraulichkeitsvereinbarung unterzeichnet',
        mandat: n.codename || null, abgewiesen: false });
    } else if (n.sent_at) {
      zeitleiste.push({ wann: n.sent_at, art: 'nda', was: `Vereinbarung angefordert (Stand „${n.status}")`,
        mandat: n.codename || null, abgewiesen: false });
    }
  }

  zeitleiste.sort((a, b) => new Date(b.wann) - new Date(a.wann));

  // ── Was zählbar ist ───────────────────────────────────────────────────────
  const ansichten = (dokumente || []).filter((d) => d.action === 'view');
  const ladungen = (dokumente || []).filter((d) => d.action === 'download');
  const jeDatei = new Map();
  for (const d of dokumente || []) {
    const k = `${d.codename || '-'}|${d.datei || 'gelöschte Unterlage'}`;
    if (!jeDatei.has(k)) jeDatei.set(k, { mandat: d.codename || null, datei: d.datei || 'gelöschte Unterlage', ansichten: 0, downloads: 0, zuletzt: d.created_at });
    const e = jeDatei.get(k);
    if (d.action === 'download') e.downloads += 1; else e.ansichten += 1;
    if (new Date(d.created_at) > new Date(e.zuletzt)) e.zuletzt = d.created_at;
  }

  const jeMandat = new Map();
  const merke = (codename, feld) => {
    if (!codename) return;
    if (!jeMandat.has(codename)) jeMandat.set(codename, { codename, klicks: 0, ansichten: 0, downloads: 0, abgewiesen: 0 });
    jeMandat.get(codename)[feld] += 1;
  };
  for (const k of klicks || []) merke(k.codename, abgewiesen(k.action) ? 'abgewiesen' : 'klicks');
  for (const d of dokumente || []) merke(d.codename, d.action === 'download' ? 'downloads' : 'ansichten');

  return {
    nutzer: {
      id: nutzer.id, email: nutzer.email,
      name: `${nutzer.first_name || ''} ${nutzer.last_name || ''}`.trim() || nutzer.email,
      firma: nutzer.company || null, rolle: nutzer.role,
      seit: nutzer.created_at || null, zuletzt_angemeldet: nutzer.last_login || null,
    },
    zahlen: {
      ereignisse: zeitleiste.length,
      klicks: (klicks || []).length,
      ansichten: ansichten.length,
      downloads: ladungen.length,
      dokumente: jeDatei.size,
      abgewiesen: (klicks || []).filter((k) => abgewiesen(k.action)).length,
      mandate: jeMandat.size,
    },
    mandate: [...jeMandat.values()].sort((a, b) =>
      (b.ansichten + b.downloads + b.klicks) - (a.ansichten + a.downloads + a.klicks)),
    dokumente: [...jeDatei.values()].sort((a, b) =>
      (b.downloads - a.downloads) || (b.ansichten - a.ansichten)),
    zugaenge: (zugaenge || []).map((z) => ({ codename: z.codename, stage: z.stage, seit: z.updated_at })),
    zeitleiste: zeitleiste.slice(0, 500),
  };
}

/** Eine Übersicht über alle, als Einstieg in die Einzelspur. */
async function alle(db, { grenze = 300 } = {}) {
  const zeilen = await db.all(
    `SELECT u.id, u.email, u.first_name, u.last_name, u.company, u.role, u.last_login,
            (SELECT count(*) FROM activity_log a WHERE a.actor_id = u.id)::int AS klicks,
            (SELECT count(*) FROM safe_access_log l WHERE l.user_id = u.id AND l.action = 'view')::int AS ansichten,
            (SELECT count(*) FROM safe_access_log l WHERE l.user_id = u.id AND l.action = 'download')::int AS downloads,
            (SELECT max(a.ts) FROM activity_log a WHERE a.actor_id = u.id) AS zuletzt
       FROM users u
      WHERE u.role = 'buyer'
      ORDER BY (SELECT count(*) FROM safe_access_log l WHERE l.user_id = u.id) DESC,
               u.id DESC
      LIMIT ?`, [grenze]).catch(() => []);
  return (zeilen || []).map((z) => ({
    id: z.id, email: z.email,
    name: `${z.first_name || ''} ${z.last_name || ''}`.trim() || z.email,
    firma: z.company || null,
    klicks: Number(z.klicks || 0), ansichten: Number(z.ansichten || 0), downloads: Number(z.downloads || 0),
    zuletzt: z.zuletzt || null, zuletzt_angemeldet: z.last_login || null,
  }));
}

module.exports = { spurFuer, alle, WORTE, wort, abgewiesen };
