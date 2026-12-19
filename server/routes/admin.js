// CapitalMatch – Admin-Route: PostgreSQL/Knex
const express = require('express');
const db = require('../db/database');
const { authenticate, requireRole } = require('../middleware/auth');
const wrap = require('../utils/asyncHandler');
const { setStage } = require('../middleware/gates');
const { canTransitionDeal, DEAL_TRANSITIONS } = require('../utils/dealStateMachine');
const router = express.Router();
// Sprint 5: Rollenmodell: super_admin (Plattform), tenant_owner (eigener
// Mandant, RLS-beschränkt), advisor (Berater), auditor (nur Lesezugriff auf
// Protokolle), seller, buyer.
const perms = require('../middleware/permissions');
const { requirePermission, can, PERMISSION_LABELS, ROLE_LABELS, permissionsFor } = perms;
// Zutritt zum Admin-Bereich haben alle internen Rollen; was sie dort dürfen,
// entscheidet die Rechte-Matrix (requirePermission), nicht die Rolle allein.
// Zutritt zum Admin-Bereich: alle als „intern" markierten Rollen (aus der
// roles-Tabelle, Fallback Code-Matrix). Was jemand dort darf, entscheidet die
// Rechte-Matrix: nicht die Rolle allein.
const isAdmin = [authenticate, (req, res, next) => {
  if (!req.user) return res.status(401).json({ success: false, error: 'Nicht authentifiziert' });
  if (!perms.isStaff(req.user)) return res.status(403).json({ success: false, error: 'Keine Berechtigung' });
  next();
}];
const canManageUsers = requirePermission('users.manage');

// ── Die Rechte-Matrix gilt jetzt auch beim Schreiben (v0.495) ──────────────
//
// Die Wache isAdmin prueft perms.isStaff und laesst damit Assistenz und
// Analyst durch. Fuer das Lesen ist das gewollt. Beim Schreiben war es ein
// Versehen mit Ansage: Die Rolle „Analyst (nur lesen)" konnte Mandate
// loeschen, Datenraeume freigeben und NDAs bewilligen, weil an 39 der 49
// schreibenden Routen hier ausser isAdmin nichts stand. Die Rechte dafuer
// gibt es laengst (middleware/permissions.js), sie wurden nur nicht verlangt.
//
// Was sich dadurch aendert, in Rollen gesprochen:
//   super_admin, tenant_owner   unveraendert, sie haben alle Rechte
//   advisor                     unveraendert, ausser Loeschen von Mandaten
//                               (projects.delete hat er nicht) und
//                               Nutzerverwaltung (hatte er auch bisher nicht)
//   assistant                   darf weiter pflegen, aber nicht mehr
//                               veroeffentlichen, loeschen, freigeben
//   analyst                     schreibt gar nicht mehr, wie beschriftet
const darfMandatePflegen   = requirePermission('projects.write');
const darfVeroeffentlichen = requirePermission('projects.publish');
const darfMandateLoeschen  = requirePermission('projects.delete');
const darfAufgaben         = requirePermission('tasks.write');
const darfBewerten         = requirePermission('valuation.review');
const darfCrmPflegen       = requirePermission('crm.write');

// ── Nur am eigenen Mandat (v0.495) ─────────────────────────────────────────
//
// Die Rechte-Matrix sagt, WAS jemand darf. Sie sagt nicht, AN WELCHEM MANDAT.
// Für super_admin und tenant_owner ist das richtig so, für die Beratung nicht:
// Sie betreut ihre Mandate, nicht alle. Diese Wache stellt die Frage, die
// bisher niemand stellte.
//
// `woher` sagt, wie das Mandat zu finden ist: aus einem Pfadteil oder, bei
// Vereinbarungen und Fragen, über den Datensatz.
const { VOLLZUGRIFF_ROLLEN, canManage } = require('../utils/projectAccess');

function amMandat(woher) {
  return async (req, res, next) => {
    try {
      if (!req.user) return res.status(401).json({ success: false, error: 'Nicht authentifiziert' });
      if (VOLLZUGRIFF_ROLLEN.includes(req.user.role)) return next();

      let projectId = null;
      if (typeof woher === 'function') projectId = await woher(req);
      else projectId = req.params[woher];
      if (!projectId) return res.status(404).json({ success: false, error: 'Mandat nicht gefunden' });

      if (await canManage((sql, p) => db.get(sql, p), req.user, Number(projectId))) return next();
      db.auditLog(req.user.id, 'ZUGRIFF_ABGEWIESEN', 'project', projectId,
        `Rolle ${req.user.role} ohne Zuordnung zu diesem Mandat`, req.ip);
      return res.status(403).json({
        success: false, code: 'NICHT_MEIN_MANDAT',
        error: 'Dieses Mandat ist Ihnen nicht zugeordnet. Die Verwaltung kann Sie als Mitglied eintragen.',
      });
    } catch (e) { return next(e); }
  };
}

const mandatAusNda = async (req) => {
  const r = await db.get('SELECT project_id FROM nda_requests WHERE id = ?', [req.params.id]);
  return r && r.project_id;
};
const mandatAusFrage = async (req) => {
  const r = await db.get('SELECT project_id FROM qa_threads WHERE id = ?', [req.params.id]);
  return r && r.project_id;
};

// ── Wirklich nur Verwaltende (v0.454) ──────────────────────────────────────
//
// Die Wache oben heisst isAdmin, prueft aber perms.isStaff und laesst damit
// Assistenz und Analyst durch. Fuer die meisten Routen hier ist das gewollt;
// fuer die Mandatskorrespondenz nicht. Dort stehen die Klarnamen der Mandate
// und die Namen aller Interessenten, und der Auftrag dazu lautet ausdruecklich
// „Admin, und sonst niemand".
//
// Der bestehende Name wird nicht geaendert: Er haengt an ueber hundert Routen,
// und eine Umbenennung in einem Zug waere genau die Art Aenderung, bei der
// eine Route uebersehen wird. Stattdessen eine zweite, enger gefasste Wache
// mit einem Namen, der sagt, was sie tut.
const NUR_VERWALTUNG = ['super_admin', 'advisor', 'tenant_owner'];
const nurVerwaltung = [authenticate, (req, res, next) => {
  if (!req.user) return res.status(401).json({ success: false, error: 'Nicht authentifiziert' });
  if (!NUR_VERWALTUNG.includes(req.user.role)) {
    db.auditLog(req.user.id, 'ZUGRIFF_ABGEWIESEN', 'korrespondenz', null,
      `Rolle ${req.user.role} ohne Berechtigung`, req.ip);
    return res.status(403).json({ success: false,
      error: 'Diese Ansicht ist der Verwaltung vorbehalten.' });
  }
  next();
}];

// Aktionen in Klartext: damit im Dashboard steht, WAS passiert ist, nicht nur ein Konstantenname.
const ACTIVITY_TEXT = {
  ACCESS_DOCLIST: 'hat die Dokumentenliste geöffnet',
  ACCESS_DOCLIST_DENIED: 'wollte die Dokumentenliste öffnen (abgewiesen)',
  ACCESS_DETAILS: 'hat die Mandatsdetails geöffnet',
  ACCESS_DETAILS_DENIED: 'wollte die Mandatsdetails öffnen (abgewiesen)',
  DOWNLOAD_LINK_CREATED: 'hat ein Dokument heruntergeladen',
  DOWNLOAD_DENIED: 'wollte ein Dokument herunterladen (abgewiesen)',
  SAFE_DOWNLOAD: 'hat eine Datei aus dem Safe geladen',
  EXPOSE_VIEW: 'hat das Exposé angesehen',
  EXPOSE_PDF: 'hat das Exposé als PDF geladen',
  QA_QUESTION_ASKED: 'hat eine Frage gestellt',
  QA_ANSWERED: 'hat eine Frage beantwortet',
  MESSAGE_SENT: 'hat eine Nachricht geschrieben',
  WATCHLIST_ADD: 'hat das Mandat auf die Merkliste gesetzt',
  CONNECTION_REQUEST: 'hat eine Kontaktanfrage gestellt',
  MAIL_SENT: 'Mail versendet',
  MAIL_FAILED: 'Mailversand fehlgeschlagen',
  LOGIN: 'hat sich angemeldet',
  LOGIN_FAILED: 'Anmeldung fehlgeschlagen',
  VALUATION_QUICK: 'hat eine Schnellbewertung gerechnet',
  DETAILED_VALUATION_CREATE: 'hat eine ausführliche Bewertung angelegt',
  DETAILED_VALUATION_REPORT: 'hat einen Bewertungsreport geladen',
  NOTIFICATION_PREFS_UPDATE: 'hat die Benachrichtigungen geändert',
  PROJECT_KILLSWITCH: 'hat ein Mandat vom Netz genommen',
};
// Bei welchen Aktionen ist resource_id = Projekt-ID?
// Ressourcen, deren resource_id direkt die Projekt-Id IST. safe_item gehört NICHT
// dazu: dort ist die resource_id eine Safe-Objekt-Id, das Mandat wird gesondert
// über die Safe-Tabelle aufgelöst (sonst zeigt der Log ein zufälliges Mandat).
const PROJECT_RESOURCES = ['details', 'documents', 'project', 'expose', 'qa', 'deal'];

const isSuperAdmin = [authenticate, requireRole('super_admin')];
const isAuditorOrAdmin = [authenticate, requireRole('super_admin', 'advisor', 'tenant_owner', 'auditor')];

// Sprint 10: Käufer mit passendem Suchprofil (Sofort-Frequenz) benachrichtigen.
// Sprint 18: gibt die Menge der benachrichtigten Nutzer zurück, Grundlage der
// Anti-Doppel-Mail-Kaskade (Suchprofil → Ähnlichkeit → Newsletter).
async function notifyMatchingBuyers(projectId) {
  const notified = new Set();
  const p = await db.get(`SELECT id, codename, industry, region, deal_type, mandate_type, short_description, buyer_groups, visibility FROM projects WHERE id = ?`, [projectId]);
  if (!p) return notified;
  // Vertrauliche Mandate laufen nicht über das Matching. Sie werden ausschließlich
  // gezielt eingeladen, sonst wäre die Vertraulichkeit dahin.
  if (p.visibility === 'invite_only') return notified;
  // Zielsteuerung: leere Käufergruppen = an alle, sonst nur passende Käufertypen.
  let groups = []; try { groups = JSON.parse(p.buyer_groups || '[]'); } catch { groups = []; }
  const profiles = await db.all(`
    SELECT sp.id, sp.name, sp.criteria_json, u.id AS user_id, u.email, u.first_name, u.buyer_type
    FROM search_profiles sp JOIN users u ON u.id = sp.user_id
    WHERE sp.notify_frequency = 'instant' AND u.is_active = 1`);
  const { matchesProfile } = require('../utils/profileMatch');
  const matches = (c) => matchesProfile(c, p);
  const { sendProcessUpdateEmail } = require('../utils/email');
  for (const prof of profiles) {
    let c = {}; try { c = JSON.parse(prof.criteria_json || '{}'); } catch {}
    if (!matches(c)) continue;
    // Käufergruppen-Zielsteuerung: wenn gesetzt, muss der Käufertyp passen.
    if (groups.length && !groups.includes(prof.buyer_type)) continue;
    sendProcessUpdateEmail({
      to: prof.email, firstName: prof.first_name,
      title: `Neues passendes Mandat: ${p.codename}`,
      message: `zu Ihrem Suchprofil <strong>„${prof.name}"</strong> ist ein neues Mandat verfügbar: <strong>${p.codename}</strong> (${[p.industry, p.region].filter(Boolean).join(', ')}). Sehen Sie sich das Kurzprofil an und fordern Sie bei Interesse die vertraulichen Unterlagen an.`,
      ctaLabel: 'Mandat ansehen', ctaPath: `/projekte/${p.id}`,
    }).catch(() => {});
    notified.add(prof.user_id);
    db.run(`UPDATE search_profiles SET last_notified_at = now() WHERE id = ?`, [prof.id]).catch(() => {});
  }
  return notified;
}

// ── Stats ─────────────────────────────────────────────────────────────────
// Registrierungen nach Herkunft (Tracking, z. B. wie viele von LinkedIn kommen)
router.get('/signup-sources', ...isAdmin, wrap(async (req, res) => {
  const rows = await db.all(`
    SELECT COALESCE(NULLIF(signup_source, ''), 'direct') AS source,
           COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE created_at >= now() - interval '30 days')::int AS last_30d
    FROM users
    WHERE role NOT IN ('super_admin', 'advisor')
    GROUP BY 1 ORDER BY total DESC`).catch(() => []);
  res.json({ success: true, data: rows });
}));

router.get('/stats', ...isAdmin, wrap(async (req, res) => {
  const p = await db.get(`
    SELECT COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE status='active')::int AS active,
           COUNT(*) FILTER (WHERE status='draft')::int  AS draft,
           COUNT(*) FILTER (WHERE status='in_review')::int AS in_review
    FROM projects
  `);
  const u = await db.get(`
    SELECT COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE is_approved = 0)::int AS pending,
           COUNT(*) FILTER (WHERE created_at >= now() - interval '7 days')::int AS this_week
    FROM users WHERE role NOT IN ('super_admin','advisor')
  `);
  const n = await db.get(`
    SELECT COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE status='requested')::int AS requested,
           COUNT(*) FILTER (WHERE status='signed')::int    AS signed,
           COUNT(*) FILTER (WHERE status='approved')::int  AS approved
    FROM nda_requests
  `);
  // Datenraum-Zugriffe (7 Tage): nur Aktionen, die tatsächlich protokolliert werden
  const dr = await db.get(`
    SELECT COUNT(*)::int AS c FROM activity_log
    WHERE action IN ('DOWNLOAD_LINK_CREATED','SAFE_DOWNLOAD','EXPOSE_PDF','EXPOSE_VIEW','ACCESS_DETAILS','ACCESS_DOCLIST')
      AND ts >= now() - interval '7 days'
  `).catch(() => ({ c: 0 }));

  // Wiedervorlagen aus dem CRM (die alte tasks-Tabelle aus Sprint 4 wird nicht mehr gepflegt)
  const t = await db.get(`
    SELECT COUNT(*) FILTER (WHERE status='open')::int AS open,
           COUNT(*) FILTER (WHERE status='open' AND due_on <= CURRENT_DATE)::int AS due
    FROM crm_tasks
  `).catch(() => ({ open: 0, due: 0 }));

  // Seit v0.460 gibt es Zwischenstände: offen heisst hier „nicht beantwortet".
  const qa = await db.get(`SELECT COUNT(*) FILTER (WHERE status <> 'answered')::int AS open FROM qa_threads`).catch(() => ({ open: 0 }));

  res.json({
    success: true,
    data: {
      projects: { total: p.total, active: p.active, draft: p.draft },
      users:    { total: u.total, pending: u.pending, this_week: u.this_week },
      ndas:     { requested: n.requested, signed: n.signed, approved: n.approved, total: n.total },
      dataroom: { accesses_7d: dr.c },
      tasks:    { open: t.open, due: t.due },
      qa:       { open: qa.open },
    },
  });
}));

// ── Sprint 16: Analytics-Overview (Funnel, Zeitreihen, Ranking, Badges) ─────
// Zeitfenster-parametrisiert (?range=7d|30d|90d|ytd). Nur Admin/Berater.
// Jeder Block ist defensiv gekapselt: ein fehlschlagendes Aggregat darf das
// Dashboard nicht als Ganzes killen.
router.get('/analytics', ...isAdmin, wrap(async (req, res) => {
  const RANGES = { '1d': 1, '3d': 3, '7d': 7, '30d': 30, '90d': 90 };
  const rangeKey = ['1d', '3d', '7d', '30d', '90d', 'ytd'].includes(req.query.range) ? req.query.range : '30d';
  const days = rangeKey === 'ytd' ? null : RANGES[rangeKey];
  // Fensterbedingung für Spalten unterschiedlicher Tabellen. „Heute" (1d) zählt ab
  // Tagesbeginn, damit es dem Kalendertag entspricht, nicht den letzten 24 Stunden.
  const since = (col) => {
    if (days === null) return `${col} >= date_trunc('year', now())`;
    if (rangeKey === '1d') return `${col} >= date_trunc('day', now())`;
    return `${col} >= now() - interval '${days} days'`;
  };
  const safe = async (fn, fallback) => { try { return await fn(); } catch (e) { console.warn('[analytics]', e.message); return fallback; } };

  // 1) Funnel: robuste Quellen (interests + nda_requests + projects.deal_status)
  const funnel = await safe(async () => {
    const i = await db.get(`SELECT
        COUNT(*) FILTER (WHERE stage <> 'rejected')::int AS interested,
        COUNT(*) FILTER (WHERE stage = 'loi')::int       AS loi
      FROM interests`);
    const n = await db.get(`SELECT
        COUNT(*)::int AS requested,
        COUNT(*) FILTER (WHERE status IN ('signed','approved'))::int AS signed,
        COUNT(*) FILTER (WHERE status = 'approved')::int             AS dataroom
      FROM nda_requests`);
    const c = await db.get(`SELECT COUNT(*) FILTER (WHERE deal_status = 'closed')::int AS closed FROM projects`);
    return [
      { key: 'interested', label: 'Interesse bekundet', value: i.interested },
      { key: 'nda_requested', label: 'NDA angefragt', value: n.requested },
      { key: 'nda_signed', label: 'NDA unterzeichnet', value: n.signed },
      { key: 'dataroom', label: 'Datenraum frei', value: n.dataroom },
      { key: 'loi', label: 'LOI', value: i.loi },
      { key: 'closed', label: 'Closing', value: c.closed },
    ];
  }, []);

  // 2) Zeitreihen (täglich, im Fenster): mit Lückenfüllung via generate_series
  const daySpan = days === null ? 365 : days;
  const seriesFor = (sql) => db.all(`
    WITH d AS (
      SELECT generate_series(date_trunc('day', now()) - interval '${daySpan - 1} days',
                             date_trunc('day', now()), interval '1 day')::date AS day
    )
    SELECT to_char(d.day,'YYYY-MM-DD') AS day, COALESCE(x.c,0)::int AS v
    FROM d LEFT JOIN (${sql}) x ON x.day = d.day
    ORDER BY d.day ASC`);
  const timeseries = await safe(async () => ({
    new_users:  await seriesFor(`SELECT created_at::date AS day, COUNT(*) c FROM users WHERE role NOT IN ('super_admin','advisor') GROUP BY 1`),
    ndas:       await seriesFor(`SELECT requested_at::date AS day, COUNT(*) c FROM nda_requests GROUP BY 1`),
    dataroom:   await seriesFor(`SELECT ts::date AS day, COUNT(*) c FROM activity_log WHERE action IN ('DOWNLOAD_DOCUMENT','DOWNLOAD_SIGNED_LINK','ACCESS_DETAILS','ACCESS_DOCLIST') GROUP BY 1`),
    messages:   await seriesFor(`SELECT created_at::date AS day, COUNT(*) c FROM messages WHERE type = 'user' GROUP BY 1`),
  }), { new_users: [], ndas: [], dataroom: [], messages: [] });

  // 3) Mandats-Ranking (aktive Mandate): Interessenten, NDAs, Alter, letzte Aktivität, Stagnation
  const mandates = await safe(() => db.all(`
    SELECT p.id, p.codename, p.industry, p.deal_status, p.mandate_type,
      EXTRACT(DAY FROM now() - p.created_at)::int AS age_days,
      (SELECT COUNT(*)::int FROM interests i WHERE i.project_id = p.id AND i.stage <> 'rejected') AS interested,
      (SELECT COUNT(*)::int FROM nda_requests nr WHERE nr.project_id = p.id) AS ndas,
      (SELECT COUNT(*)::int FROM nda_requests nr WHERE nr.project_id = p.id AND nr.status IN ('signed','approved')) AS signed,
      GREATEST(
        COALESCE((SELECT MAX(updated_at) FROM interests i WHERE i.project_id = p.id), p.created_at),
        COALESCE((SELECT MAX(created_at) FROM messages m WHERE m.project_id = p.id), p.created_at),
        COALESCE((SELECT MAX(requested_at) FROM nda_requests nr WHERE nr.project_id = p.id), p.created_at)
      ) AS last_activity
    FROM projects p
    WHERE p.status = 'active'
    ORDER BY interested DESC, ndas DESC, last_activity DESC
    LIMIT 20`), []);
  // Stagnations-Flag anreichern (kein Fortschritt seit > 14 Tagen)
  const now = Date.now();
  (mandates || []).forEach(m => {
    const la = m.last_activity ? new Date(m.last_activity).getTime() : now;
    m.idle_days = Math.max(0, Math.floor((now - la) / 86400000));
    m.stagnating = m.idle_days > 14 && !['closed', 'withdrawn'].includes(m.deal_status);
  });

  // 4) Letzte Aktivitäten (Feed)
  // Aktivitäten in Klartext, mit Mandat und Absprung-IDs (Kontakt, Unternehmen).
  // Bei den Zugriffs-Aktionen IST resource_id die Projekt-ID (siehe projects.js).
  const recentRows = await safe(() => db.all(`
    SELECT a.action, a.resource, a.resource_id, a.ts, a.actor_id,
           COALESCE(u.first_name || ' ' || u.last_name, 'System') AS actor,
           u.email AS actor_email,
           k.id AS contact_id,
           c.id AS company_id, c.name AS company_name,
           p.id AS project_id, p.codename
    FROM activity_log a
    LEFT JOIN users u ON u.id = a.actor_id
    LEFT JOIN crm_contacts k ON k.user_id = a.actor_id
    LEFT JOIN crm_company_contacts cc ON cc.contact_id = k.id AND cc.ended_on IS NULL
    LEFT JOIN crm_companies c ON c.id = cc.company_id
    LEFT JOIN projects p ON p.id = a.resource_id
                        AND a.resource IN ('details','documents','project','expose','safe_item','qa','deal')
    ORDER BY a.ts DESC LIMIT 20`), []);

  const recent = recentRows.map(r => ({
    action: r.action, resource: r.resource, resource_id: r.resource_id, ts: r.ts,
    actor: r.actor, actor_email: r.actor_email, actor_id: r.actor_id,
    text: ACTIVITY_TEXT[r.action] || r.action,
    project: r.project_id ? { id: r.project_id, codename: r.codename } : null,
    contact_id: r.contact_id || null,
    company: r.company_id ? { id: r.company_id, name: r.company_name } : null,
  }));

  // 5) Badges für die Schnellzugriff-Kacheln (Live-Kennzahlen statt statischer Links)
  // Kacheln: „snapshot" = aktueller Stand (zeitraumunabhängig), „im Zeitraum" =
  // neu entstanden im gewählten Fenster. So reagiert der Zeitraum-Umschalter auf
  // die zeitraumbezogenen Kacheln, während echte Momentaufnahmen stabil bleiben.
  const badges = await safe(async () => {
    const g = async (sql, fb = 0) => { try { const r = await db.get(sql); return r ? Number(Object.values(r)[0]) || 0 : fb; } catch { return fb; } };
    return {
      // Momentaufnahmen (aktueller Stand)
      pipeline: await g(`SELECT COUNT(*)::int c FROM projects WHERE deal_status IN ('in_diligence','loi')`),
      projects: await g(`SELECT COUNT(*)::int c FROM projects WHERE status='active'`),
      qa: await g(`SELECT COUNT(*)::int c FROM qa_threads WHERE status <> 'answered'`),
      users_pending: await g(`SELECT COUNT(*)::int c FROM users WHERE is_approved=0 AND role NOT IN ('super_admin','advisor')`),
      // Im gewählten Zeitraum neu
      ndas: await g(`SELECT COUNT(*)::int c FROM nda_requests WHERE ${since('requested_at')}`),
      users: await g(`SELECT COUNT(*)::int c FROM users WHERE role NOT IN ('super_admin','advisor') AND ${since('created_at')}`),
      feedback: await g(`SELECT COUNT(*)::int c FROM feedback WHERE ${since('created_at')}`),
      detvals: await g(`SELECT COUNT(*)::int c FROM detailed_valuations WHERE status='submitted' AND ${since('created_at')}`),
      // Die Tabelle heisst valuations. Bis v0.427 stand hier valuation_leads,
      // was es nie gab: Die Kennzahl auf der Uebersicht war also immer leer,
      // und niemandem fiel es auf, weil g() den Fehler abfaengt.
      leads: await g(`SELECT COUNT(*)::int c FROM valuations WHERE ${since('created_at')}`),
      // Alle Ereignisse im Zeitraum: fachliche Vorgänge (audit_logs, wie in der
      // Aktivitätsliste) plus technische Zugriffe (activity_log).
      activity_today: await g(`SELECT (
          (SELECT COUNT(*) FROM audit_logs WHERE ${since('created_at')})
        + (SELECT COUNT(*) FROM activity_log WHERE ${since('ts')})
        )::int c`),
    };
  }, {});

  // 6) Conversion-Kennzahlen (im Fenster: neue Interessen/NDAs)
  const conv = await safe(async () => {
    const r = await db.get(`SELECT
        (SELECT COUNT(*)::int FROM nda_requests WHERE ${since('requested_at')}) AS nda_new,
        (SELECT COUNT(*)::int FROM nda_requests WHERE status IN ('signed','approved') AND ${since('COALESCE(signed_at, requested_at)')}) AS signed_new,
        (SELECT COUNT(*)::int FROM users WHERE role NOT IN ('super_admin','advisor') AND ${since('created_at')}) AS users_new,
        (SELECT COUNT(*)::int FROM messages WHERE type='user' AND ${since('created_at')}) AS msgs_new`);
    return r || {};
  }, {});

  res.json({ success: true, data: { range: rangeKey, funnel, timeseries, mandates, recent, badges, conversions: conv } });
}));

// ── Birdview: wen kann ich ansehen? ────────────────────────────────────────
//
// Anlass: „Ich möchte sehen, was die wirklich sehen." Dafür gibt es die
// Birdview schon, sie brauchte nur eine Auswahl. Bewusst echte Personen statt
// einer gespielten Rolle: Was ein Käufer sieht, hängt nicht an seiner Rolle,
// sondern daran, ob er unterschrieben hat und freigegeben ist. Eine Ansicht
// „als Käufer" wäre deshalb erfunden und würde das Gegenteil dessen leisten,
// wozu sie da ist.
router.get('/birdview/nutzer', ...isAdmin, wrap(async (req, res) => {
  const rolle = String(req.query.rolle || '').trim();
  const erlaubt = ['buyer', 'seller', 'advisor', 'assistant', 'analyst', 'tenant_owner'];
  const wo = erlaubt.includes(rolle) ? 'AND u.role = ?' : '';
  const werte = erlaubt.includes(rolle) ? [rolle] : [];

  const rows = await db.all(
    `SELECT u.id, u.first_name, u.last_name, u.email, u.role, u.company, u.last_login,
            (SELECT COUNT(*)::int FROM interests i WHERE i.buyer_id = u.id) AS mandate,
            (SELECT COUNT(*)::int FROM interests i
              WHERE i.buyer_id = u.id AND i.stage IN ('dataroom_granted','loi')) AS datenraeume
       FROM users u
      WHERE u.is_active = 1 AND u.id <> ? ${wo}
      ORDER BY u.last_login DESC NULLS LAST, u.id DESC
      LIMIT 60`, [req.user.id, ...werte]).catch(() => []);
  res.json({ success: true, data: rows });
}));

// ── Birdview: Ansicht als anderer Nutzer öffnen ────────────────────────────
// Nur Super-Admin. Das ausgestellte Token trägt den Claim `imp` (eigene Id), 
// damit ist der Zugriff serverseitig schreibgeschützt (siehe middleware/auth.js).
router.post('/impersonate/:userId', ...isSuperAdmin, wrap(async (req, res) => {
  const targetId = Number(req.params.userId);
  if (targetId === req.user.id) return res.status(400).json({ success: false, error: 'Sie sind bereits Sie selbst.' });

  const target = await db.get(
    'SELECT id, email, role, first_name, last_name, is_active, token_version FROM users WHERE id = ?', [targetId]);
  if (!target) return res.status(404).json({ success: false, error: 'Nutzer nicht gefunden' });
  if (!target.is_active) return res.status(400).json({ success: false, error: 'Nutzer ist deaktiviert.' });
  if (target.role === 'super_admin') {
    return res.status(403).json({ success: false, error: 'Die Ansicht eines anderen Super-Admins ist nicht möglich.' });
  }

  // Revisionssicherer Nachweis: wer sieht wessen Ansicht
  const logId = await db.insert(
    `INSERT INTO impersonation_log (tenant_id, admin_id, target_user_id, reason, ip)
     VALUES (?, ?, ?, ?, ?)`,
    [req.tenantId || 1, req.user.id, targetId, req.body.reason || null, req.ip]).catch(() => null);
  db.auditLog(req.user.id, 'IMPERSONATE_START', 'user', targetId,
    `Birdview als ${target.email} (${target.role})`, req.ip);

  const jwt = require('jsonwebtoken');
  // tv (Token-Version) muss mit (v0.459). Ohne diesen Anspruch galt das
  // Birdview-Token als Version 0. Beim Zielnutzer steht die Version aber höher,
  // sobald er einmal das Passwort zurückgesetzt hat oder abgemeldet wurde, und
  // dann wies die Anmeldeprüfung das frische Token als „Sitzung abgelaufen" ab.
  // Die Oberfläche warf daraufhin das Token weg, und man landete auf der
  // Anmeldeseite, ohne eigene Sitzung. Die Birdview funktionierte also nur bei
  // Personen, die ihr Passwort nie geändert hatten.
  const token = jwt.sign(
    { userId: targetId, imp: req.user.id, log: logId, tv: target.token_version || 0 },
    require('../utils/jwtSecret').getJwtSecret(),
    { expiresIn: '2h' },     // bewusst kurzlebig
  );
  res.json({
    success: true,
    data: {
      token,
      user: { id: target.id, email: target.email, role: target.role, first_name: target.first_name, last_name: target.last_name },
    },
  });
}));

// Birdview-Protokoll (wer hat wann wessen Ansicht geöffnet)
router.get('/impersonations', ...isAdmin, wrap(async (req, res) => {
  const rows = await db.all(`
    SELECT il.id, il.started_at, il.ended_at, il.ip, il.reason,
           a.first_name || ' ' || a.last_name AS admin_name, a.email AS admin_email,
           t.first_name || ' ' || t.last_name AS target_name, t.email AS target_email
    FROM impersonation_log il
    JOIN users a ON a.id = il.admin_id
    JOIN users t ON t.id = il.target_user_id
    ORDER BY il.started_at DESC LIMIT 200`).catch(() => []);
  res.json({ success: true, data: rows });
}));

// ── Zugriff eines Kontakts prüfen (Birdview im CRM, v0.455) ───────────────
//
// Anlass: „Ich bekomme bei Herrn Eder den Hinweis, dass er die Dokumente nicht
// anklicken kann. Ich würde das gerne in seinem Blick nachvollziehen."
//
// Die vorhandene Birdview setzt ein Nutzerkonto voraus, denn sie meldet sich
// als diese Person an. Genau daran scheitert der Fall: Wer kein Konto hat,
// lässt sich auch nicht ansehen, und die Birdview schweigt statt zu antworten.
// Das ist die unbrauchbarste Form von richtig.
//
// Diese Route beantwortet deshalb die Frage dahinter: Was sieht diese Person,
// und wenn nichts, woran liegt es. Sie meldet sich nicht an, sie fragt die
// Anlage. Für jede Datei steht hier das Urteil, das auch ein Klick bekäme,
// gefällt von denselben Funktionen: datenraumSicht für den Baum,
// checkDownloadAccess für die klassischen Unterlagen.
//
// Nichts wird verändert. Die Prüfung ist ein Blick, kein Eingriff.
router.get('/contacts/:id/zugriff', ...isAdmin, wrap(async (req, res) => {
  const sicht = require('../utils/datenraumSicht');
  const { checkDownloadAccess, docCategory } = require('./documents');
  const { getStage, hasPermission } = require('../middleware/gates');
  const { stageAllows } = require('../utils/dealStateMachine');
  const alle = (sql, p) => db.all(sql, p);

  const k = await db.get(
    'SELECT id, first_name, last_name, email, user_id FROM crm_contacts WHERE id = ?',
    [req.params.id]);
  if (!k) return res.status(404).json({ success: false, error: 'Kontakt nicht gefunden' });

  const name = [k.first_name, k.last_name].filter(Boolean).join(' ') || k.email || `Kontakt ${k.id}`;

  // Das Konto wird genauso gesucht wie in der Kontaktakte: erst die
  // Verknüpfung, dann die Adresse. Eine abweichende Suche hier hiesse, dass
  // die Prüfung ein anderes Konto meint als die Freigabe.
  //
  // Die Fehler werden hier NICHT verschluckt (v0.457). Vorher stand an beiden
  // Abfragen ein .catch(() => null), und damit wurde aus „die Abfrage ist
  // gescheitert" die Aussage „diese Person hat kein Konto". Das ist der
  // schlimmste Fehler, den diese Stelle machen kann: Sie behauptet etwas über
  // die Wirklichkeit, obwohl sie nur ihre eigene Panne gesehen hat. Genau das
  // ist passiert, als die Erinnerung meldete, es gebe sehr wohl ein Konto.
  const FELDER = 'id, email, role, is_active, is_approved, email_verified, last_login, buyer_type';
  let konto = null; let kontoUeber = null; let suchfehler = null;
  try {
    if (k.user_id) {
      konto = await db.get(`SELECT ${FELDER} FROM users WHERE id = ?`, [k.user_id]);
      if (konto) kontoUeber = 'Verknüpfung am Kontakt';
    }
    if (!konto && k.email) {
      // trim, weil ein Leerzeichen am Ende der Adresse im CRM sonst dazu
      // führt, dass hier nichts gefunden wird und an anderer Stelle doch.
      konto = await db.get(
        `SELECT ${FELDER} FROM users WHERE lower(btrim(email)) = lower(btrim(?)) ORDER BY id LIMIT 1`,
        [k.email]);
      if (konto) kontoUeber = 'über die E-Mail gefunden, am Kontakt noch nicht verknüpft';
    }
  } catch (e) {
    suchfehler = e.message;
  }

  // Zweite Meinung: Wie viele Konten tragen diese Adresse überhaupt? Weicht
  // diese Zahl vom Befund oben ab, liegt der Fehler bei uns und nicht beim
  // Kontakt, und das gehört auf den Schirm und nicht ins Protokoll.
  let treffer = null;
  if (k.email) {
    treffer = await db.all(
      `SELECT id, email, is_active FROM users WHERE lower(btrim(email)) = lower(btrim(?)) ORDER BY id LIMIT 5`,
      [k.email]).catch(() => null);
  }
  const widerspruch = (!konto && Array.isArray(treffer) && treffer.length > 0)
    ? `Achtung: Unter dieser Adresse gibt es ${treffer.length} Konto/Konten (Nummer `
      + `${treffer.map((t) => t.id).join(', ')}), die Suche oben hat aber keines gefunden. `
      + 'Das ist ein Fehler in der Plattform, nicht beim Kontakt.'
    : null;

  const mandate = await db.all(
    `SELECT dp.project_id, p.codename, dp.party_role
       FROM crm_deal_parties dp JOIN projects p ON p.id = dp.project_id
      WHERE dp.contact_id = ? ORDER BY p.codename`, [req.params.id]).catch(() => []);

  // Ohne Konto ist die Antwort schon hier vollständig.
  //
  // Sie darf aber nicht bei „kein Konto" stehen bleiben, denn die nächste
  // Frage lautet immer: warum nicht. Ein Konto entsteht ausschliesslich
  // dadurch, dass die Person sich selbst anmeldet. Ein CRM-Kontakt ist kein
  // Konto, eine Einwilligung ist kein Konto, und eine verschickte Einladung
  // ist auch keines, solange niemand darauf geklickt hat. Deshalb steht hier
  // der Verlauf der Einladungen: Er sagt, an welcher Stelle es stehen blieb.
  if (!konto) {
    const einladungen = k.email ? await db.all(
      `SELECT id, status, invited_at, opened_at, consent_at, registered_at, expires_at
         FROM crm_invitations WHERE contact_id = ? ORDER BY id DESC LIMIT 10`,
      [k.id]).catch(() => []) : [];
    const letzte = einladungen[0] || null;

    let warum;
    if (suchfehler) {
      warum = 'Die Suche nach dem Nutzerkonto ist gescheitert, es ist deshalb unklar, ob eines '
        + `besteht. Meldung der Datenbank: ${suchfehler}`;
    } else if (widerspruch) {
      warum = widerspruch;
    } else if (!k.email) {
      warum = 'Am Kontakt ist keine E-Mail hinterlegt. Das Konto wird über die Adresse gesucht, '
        + 'deshalb findet sich keines. Adresse nachtragen oder das Konto von Hand verknüpfen.';
    } else if (!letzte) {
      warum = `Unter ${k.email} gibt es kein Nutzerkonto, und es wurde auch noch nie eine Einladung `
        + 'verschickt. Ein Konto entsteht nur dadurch, dass die Person sich selbst anmeldet. Ein '
        + 'CRM-Eintrag, eine Mandatszuordnung und selbst eine Einwilligung erzeugen keines.';
    } else if (letzte.registered_at) {
      warum = `Es gibt eine abgeschlossene Einladung, aber unter ${k.email} kein Konto. Das spricht `
        + 'dafür, dass die Anmeldung unter einer anderen Adresse erfolgt ist. Das Konto lässt sich '
        + 'unter Stammdaten von Hand verknüpfen.';
    } else {
      const stand = letzte.consent_at ? 'die Einwilligung erteilt, die Anmeldung aber nicht abgeschlossen'
        : letzte.opened_at ? 'die Einladung geöffnet, aber nicht zu Ende geklickt'
          : 'die Einladung nicht geöffnet';
      warum = `Es wurde eingeladen, aber nicht angemeldet: Die Person hat ${stand}. Solange der letzte `
        + 'Schritt fehlt, entsteht kein Konto und damit kein Zugang.';
    }

    db.auditLog(req.user.id, 'ZUGRIFF_GEPRUEFT', 'crm_contact', k.id, `${name}, kein Konto`, req.ip);
    return res.json({ success: true, data: {
      kontakt: { id: k.id, name, email: k.email || null },
      konto: null,
      einladungen,
      suchfehler,
      konten_mit_dieser_adresse: Array.isArray(treffer) ? treffer.length : null,
      befund: warum,
      // Die Kette wird auch ohne Konto gefüllt, und zwar mit dem Punkt, an dem
      // es scheitert. Ohne sie stünde bei jedem Mandat kein offener Punkt, und
      // die Ansicht meldete fälschlich, die Person komme vollständig hinein.
      mandate: mandate.map((m) => ({
        project_id: m.project_id, codename: m.codename, party_role: m.party_role,
        // Kurz, denn der ausführliche Befund steht einmal oben. Dreimal
        // derselbe Absatz untereinander liest sich wie drei Probleme.
        kette: [{ name: 'Nutzerkonto', erfuellt: false, hinweis: 'Es fehlt das Nutzerkonto, siehe oben.' }],
        datenraum: { offen: false, stage: null,
          grund: 'Ohne Konto gibt es keinen Datenraum-Zugang, auch wenn das Mandat freigegeben wäre.' },
        dateien: [], unterlagen: [],
      })),
    } });
  }

  const nutzer = { id: konto.id, role: konto.role, buyer_type: konto.buyer_type, email: konto.email };
  const ergebnis = [];

  for (const m of mandate) {
    const pid = m.project_id;
    const stage = await getStage(konto.id, pid);
    const nda = await db.get(
      'SELECT status FROM nda_requests WHERE project_id = ? AND user_id = ? ORDER BY id DESC LIMIT 1',
      [pid, konto.id]).catch(() => null);
    const darfLesen = await hasPermission(nutzer, pid, 'read').catch(() => false);
    const darfLaden = await hasPermission(nutzer, pid, 'download').catch(() => false);
    const darfQa = await hasPermission(nutzer, pid, 'qa').catch(() => false);

    const kette = [
      { name: 'Konto aktiv', erfuellt: Number(konto.is_active) === 1,
        hinweis: 'Das Konto ist deaktiviert. Eine Anmeldung ist nicht möglich.' },
      { name: 'Konto freigeschaltet', erfuellt: Number(konto.is_approved) === 1,
        hinweis: 'Das Konto wartet noch auf Freischaltung.' },
      { name: 'E-Mail bestätigt', erfuellt: Number(konto.email_verified) === 1,
        hinweis: 'Die E-Mail-Adresse ist noch nicht bestätigt.' },
      { name: 'Interesse am Mandat', erfuellt: !!stage,
        hinweis: 'Zu diesem Mandat gibt es keine Interessenten-Akte. Die Zuordnung im CRM allein '
          + 'öffnet nichts: Sie ist eine Notiz, der Zugang hängt an der Akte.' },
      { name: 'NDA unterschrieben', erfuellt: stageAllows(stage, 'im'),
        hinweis: nda ? `Der NDA steht auf „${nda.status}". Solange er nicht unterschrieben ist, bleibt das IM zu.`
          : 'Es liegt kein NDA vor. Ohne ihn bleibt alles ausser dem Teaser zu.' },
      { name: 'Datenraum freigegeben', erfuellt: stageAllows(stage, 'dataroom'),
        hinweis: 'Die Datenraum-Freigabe fehlt. Sie wird im Reiter Mandate gesetzt.' },
      { name: 'Leserecht Datenraum', erfuellt: darfLesen,
        hinweis: 'Die Freigabe steht, das Leserecht fehlt. Das passiert, wenn der Zugang entzogen wurde.' },
      { name: 'Download erlaubt', erfuellt: darfLaden,
        hinweis: 'Ansehen ja, Herunterladen nein. Das ist eine bewusste Einschränkung.' },
      { name: 'Q&A erlaubt', erfuellt: darfQa,
        hinweis: 'Diese Person kann keine Fragen stellen.' },
    ];

    // Der Baum, mit genau den Funktionen, die auch der Datenraum benutzt.
    const ktx = await sicht.kaeuferKontext(nutzer, pid, alle);
    const bew = await sicht.bewerteFuer(ktx, pid, alle).catch(() => null);
    let datenraum = null; const dateien = [];
    if (bew) {
      datenraum = { offen: true, stage, ...sicht.zusammenfassen(bew.items, bew.bewertung) };
      for (const i of bew.items) {
        if (Number(i.is_folder) === 1) continue;
        const b = bew.bewertung.get(Number(i.id));
        const urteil = !b ? 'unsichtbar' : b.gesperrt ? 'gesperrt' : b.download ? 'laden' : 'nur_ansicht';
        dateien.push({
          id: i.id, name: i.name, urteil, vertraulich: !b ? true : !!b.vertraulich,
          grund: {
            unsichtbar: 'Erscheint nicht in der Liste: liegt in einem vertraulichen Zweig ohne Freigabe.',
            gesperrt: 'Erscheint als gesperrter Eintrag, der Inhalt bleibt zu: vertraulich, keine Einzelfreigabe.',
            nur_ansicht: 'Ansehen ja, Herunterladen nein: vertraulich mit Lesefreigabe.',
            laden: 'Ansehen und Herunterladen.',
          }[urteil],
        });
      }
      dateien.sort((a, b2) => (a.urteil === b2.urteil ? String(a.name).localeCompare(String(b2.name), 'de') : a.urteil.localeCompare(b2.urteil)));
    } else {
      datenraum = { offen: false, stage,
        grund: stage ? 'Das Stage-Gate ist zu: Der Datenraum ist für diese Person nicht freigegeben.'
          : 'Keine Interessenten-Akte zu diesem Mandat, also auch kein Datenraum.' };
    }

    // Die klassischen Unterlagen (Teaser, IM, Datenraum-Dokumente). Urteil von
    // checkDownloadAccess, also derselben Funktion, die den Download zulässt.
    const docs = await db.all(
      'SELECT id, filename, description, category, access_level, restricted, file_type FROM documents WHERE project_id = ? ORDER BY id',
      [pid]).catch(() => []);
    const unterlagen = [];
    for (const d of docs.slice(0, 300)) {
      const u = await checkDownloadAccess(nutzer, d, pid).catch((e) => ({ ok: false, error: `Prüfung fehlgeschlagen: ${e.message}` }));
      unterlagen.push({
        id: d.id, name: d.description || d.filename, kategorie: docCategory(d),
        beschraenkt: Number(d.restricted || 0) === 1,
        erlaubt: !!u.ok, grund: u.ok ? 'Download erlaubt.' : u.error,
      });
    }

    ergebnis.push({ project_id: pid, codename: m.codename, party_role: m.party_role, stage, kette, datenraum, dateien, unterlagen });
  }

  db.auditLog(req.user.id, 'ZUGRIFF_GEPRUEFT', 'crm_contact', k.id,
    `${name} (Konto ${konto.id}), ${ergebnis.length} Mandat(e)`, req.ip);

  res.json({ success: true, data: {
    kontakt: { id: k.id, name, email: k.email || null },
    konto: { id: konto.id, email: konto.email, role: konto.role, is_active: konto.is_active,
      is_approved: konto.is_approved, email_verified: konto.email_verified,
      last_login: konto.last_login, gefunden_ueber: kontoUeber },
    befund: mandate.length ? null : 'Dieser Kontakt ist keinem Mandat zugeordnet. Es gibt also nichts, '
      + 'wozu er Zugang haben könnte.',
    mandate: ergebnis,
  } });
}));

// ── Projects ──────────────────────────────────────────────────────────────
router.get('/projects', ...isAdmin, wrap(async (req, res) => {
  const projects = (await db.all(`
    SELECT p.*, u.first_name || ' ' || u.last_name as created_by_name,
      (SELECT COUNT(*)::int FROM nda_requests nr WHERE nr.project_id = p.id) as nda_count,
      (SELECT COUNT(*)::int FROM nda_requests nr WHERE nr.project_id = p.id AND nr.status='approved') as approved_count
    FROM projects p LEFT JOIN users u ON u.id = p.created_by ORDER BY p.created_at DESC
  `)).map(p => ({ ...p, highlights: JSON.parse(p.highlights || '[]') }));

  // Wer darf dieses Mandat pflegen? Ersteller, Mitglieder mit Bearbeitungsrecht
  // und der zugeordnete Verkäufer (CRM-Kontakt mit Plattform-Konto).
  const ids = projects.map(p => p.id);
  if (ids.length) {
    const ph = ids.map(() => '?').join(',');
    const rows = await db.all(`
      SELECT p.id AS project_id, u.id AS user_id, u.first_name, u.last_name, u.email, 'Ersteller' AS via,
             (SELECT k.id FROM crm_contacts k WHERE k.user_id = u.id LIMIT 1) AS contact_id
        FROM projects p JOIN users u ON u.id = p.created_by
       WHERE p.id IN (${ph})
      UNION
      SELECT pm.project_id, u.id, u.first_name, u.last_name, u.email, 'Mitglied' AS via,
             (SELECT k.id FROM crm_contacts k WHERE k.user_id = u.id LIMIT 1) AS contact_id
        FROM project_members pm JOIN users u ON u.id = pm.user_id
       WHERE pm.project_id IN (${ph}) AND COALESCE(pm.member_role, 'editor') <> 'viewer'
      UNION
      SELECT dp.project_id, u.id, u.first_name, u.last_name, u.email, 'Verkäufer' AS via, k.id AS contact_id
        FROM crm_deal_parties dp
        JOIN crm_contacts k ON k.id = dp.contact_id
        JOIN users u ON u.id = k.user_id
       WHERE dp.project_id IN (${ph}) AND dp.party_role = 'seller'
    `, [...ids, ...ids, ...ids]).catch(() => []);
    const byProject = {};
    rows.forEach(r => {
      (byProject[r.project_id] = byProject[r.project_id] || []).push({
        user_id: r.user_id, contact_id: r.contact_id, via: r.via, email: r.email,
        name: [r.first_name, r.last_name].filter(Boolean).join(' ').trim() || r.email,
      });
    });
    projects.forEach(p => { p.managers = byProject[p.id] || []; });
  }
  res.json({ success: true, data: projects });
}));

router.post('/projects', ...isAdmin, darfMandatePflegen, wrap(async (req, res) => {
  const { codename, industry, region, revenue_band, ebitda_band, deal_type, short_description, highlights, status,
          mandate_type, stage, investment_needed, equity_stake, post_money_valuation, tam_band, sector_emoji, location_city } = req.body;
  if (!codename || !industry || !region || !short_description)
    return res.status(400).json({ success: false, error: 'Pflichtfelder fehlen (codename, industry, region, short_description)' });
  const existing = await db.get('SELECT id FROM projects WHERE codename = ?', [codename]);
  if (existing) return res.status(409).json({ success: false, error: 'Name/Codename bereits vergeben' });

  const projectId = await db.insert(`
    INSERT INTO projects (codename, industry, region, revenue_band, ebitda_band, deal_type, short_description, highlights, status,
      mandate_type, stage, investment_needed, equity_stake, post_money_valuation, tam_band, sector_emoji, location_city,
      created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    codename, industry, region, revenue_band || 'k. A.', ebitda_band || 'k. A.',
    deal_type || '', short_description, JSON.stringify(highlights || []), status || 'draft',
    mandate_type || 'ma', stage || null, investment_needed || null, equity_stake || null,
    post_money_valuation || null, tam_band || null, sector_emoji || null, location_city || null,
    req.user.id,
  ]);
  // Standard-Ordnerstruktur im Safe automatisch anlegen (leer).
  try {
    const { seedStandardStructure } = require('../utils/safeStructure');
    await seedStandardStructure(projectId, { tenantId: req.tenantId || 1, userId: req.user.id });
  } catch (e) { /* Struktur ist optional, darf die Anlage nie blockieren */ }
  db.auditLog(req.user.id, 'CREATE_PROJECT', 'project', projectId, codename, req.ip);
  res.status(201).json({ success: true, data: { id: projectId } });
}));

// ── Projektnummer aus Phalanx OS setzen (v0.446) ───────────────────────────
//
// Eigene Route statt eines weiteren Feldes im Mandatsformular, weil hier etwas
// anderes passiert: Die Nummer wird nicht gepflegt, sie wird uebernommen. Sie
// stammt aus Phalanx OS, und CapitalMatch vergibt keine. Zwei Systeme, die
// beide vergeben, vergeben irgendwann dieselbe.
router.put('/projects/:id/phalanx-nummer', ...isAdmin, darfMandatePflegen, amMandat('id'), wrap(async (req, res) => {
  const pp = require('../utils/phalanxProjekt');
  const gelesen = pp.nummerLesen(req.body.nummer);
  if (gelesen.fehler) return res.status(400).json({ success: false, error: gelesen.fehler });

  const mandat = await db.get('SELECT id, codename FROM projects WHERE id = ?', [req.params.id]);
  if (!mandat) return res.status(404).json({ success: false, error: 'Mandat nicht gefunden' });

  // Dieselbe Nummer darf nicht an zwei Mandaten haengen. Der Index in der
  // Datenbank verhindert es ohnehin; hier steht nur der verstaendliche Satz
  // davor, damit niemand eine Datenbankmeldung lesen muss.
  if (gelesen.nummer) {
    const belegt = await db.get(
      'SELECT id, codename FROM projects WHERE phalanx_projekt_nummer = ? AND id <> ? LIMIT 1',
      [gelesen.nummer, req.params.id]);
    if (belegt) {
      return res.status(409).json({ success: false,
        error: `Die Nummer ${gelesen.nummer} haengt bereits am Mandat "${belegt.codename}".` });
    }
  }

  await db.run(
    `UPDATE projects SET phalanx_projekt_nummer = ?, phalanx_projekt_name = NULL,
       phalanx_sync_am = NULL, phalanx_sync_fehler = NULL, updated_at = now() WHERE id = ?`,
    [gelesen.nummer, req.params.id]);
  db.auditLog(req.user.id, 'PHALANX_NUMMER_GESETZT', 'project', req.params.id,
    gelesen.nummer ? `${gelesen.nummer} (${gelesen.kategorie})` : 'entfernt', req.ip);

  res.json({ success: true, data: {
    nummer: gelesen.nummer,
    kategorie: gelesen.kategorie || null,
    // Schritt 1 des Auftrags: noch kein Abgleich. Der Hinweis sagt das, statt
    // eine Pruefung vorzutaeuschen, die es noch nicht gibt.
    hinweis: gelesen.nummer
      ? 'Gespeichert. Ob es dieses Projekt in Phalanx OS gibt, wird geprüft, sobald der Abgleich steht.'
      : 'Die Zuordnung wurde entfernt.',
  } });
}));

router.put('/projects/:id', ...isAdmin, darfMandatePflegen, amMandat('id'), wrap(async (req, res) => {
  const { codename, industry, region, revenue_band, revenue_class, ebitda_band, deal_type, short_description, highlights, status,
          mandate_type, stage, investment_needed, equity_stake, post_money_valuation, tam_band, sector_emoji, location_city } = req.body;
  // Sprint 18: alten Stand laden, um Änderungen zu erkennen (Follower-Mail / Publish-Kaskade)
  const project = await db.get(
    `SELECT id, codename, status, industry, region, revenue_band, ebitda_band, deal_type, short_description
     FROM projects WHERE id = ?`, [req.params.id]);
  if (!project) return res.status(404).json({ success: false, error: 'Projekt nicht gefunden' });
  await db.run(`
    UPDATE projects SET
      codename=COALESCE(?,codename), industry=COALESCE(?,industry), region=COALESCE(?,region),
      revenue_band=COALESCE(?,revenue_band), revenue_class=COALESCE(?,revenue_class), ebitda_band=COALESCE(?,ebitda_band),
      deal_type=COALESCE(?,deal_type), short_description=COALESCE(?,short_description),
      highlights=COALESCE(?,highlights), status=COALESCE(?,status),
      mandate_type=COALESCE(?,mandate_type), stage=COALESCE(?,stage),
      investment_needed=COALESCE(?,investment_needed), equity_stake=COALESCE(?,equity_stake),
      post_money_valuation=COALESCE(?,post_money_valuation), tam_band=COALESCE(?,tam_band),
      sector_emoji=COALESCE(?,sector_emoji), location_city=COALESCE(?,location_city),
      updated_at=now() WHERE id=?
  `, [
    codename||null, industry||null, region||null, revenue_band||null, revenue_class||null, ebitda_band||null,
    deal_type||null, short_description||null, highlights?JSON.stringify(highlights):null, status||null,
    mandate_type||null, stage||null, investment_needed||null, equity_stake||null,
    post_money_valuation||null, tam_band||null, sector_emoji||null, location_city||null,
    req.params.id,
  ]);
  db.auditLog(req.user.id, 'UPDATE_PROJECT', 'project', req.params.id, null, req.ip);

  // Sprint 18: Veröffentlichung auch über den generischen Update-Weg abfangen …
  const notify = require('../utils/notify');
  if (status === 'active' && project.status !== 'active') {
    (async () => {
      const notified = await notifyMatchingBuyers(req.params.id).catch(() => new Set());
      await notify.notifyProjectPublished(req.params.id, notified);
    })().catch(() => {});
  } else if (project.status === 'active') {
    // … und inhaltliche Änderungen an einem LIVE-Mandat den Followern melden.
    const changed = [];
    const cmp = (val, oldVal, label) => { if (val != null && String(val) !== String(oldVal ?? '')) changed.push(label); };
    cmp(industry, project.industry, 'Branche');
    cmp(region, project.region, 'Region');
    cmp(revenue_band, project.revenue_band, 'Umsatzband');
    cmp(ebitda_band, project.ebitda_band, 'Ergebnisband');
    cmp(deal_type, project.deal_type, 'Transaktionsart');
    cmp(short_description, project.short_description, 'Kurzbeschreibung');
    if (changed.length) {
      notify.notifyFollowers(req.params.id, {
        title: 'Mandat aktualisiert',
        message: `zu einem Mandat, dem Sie folgen, gibt es Neuigkeiten. Aktualisiert wurde: <strong>${changed.join(', ')}</strong>.`,
      }).catch(() => {});
    }
  }
  res.json({ success: true, data: { message: 'Aktualisiert' } });
}));

// ── Mitzählen, was benutzt wird (v0.503) ───────────────────────────────────
//
// Anlass: „Vereinfachung der Oberfläche", einundzwanzig Reiter, und mein
// Vorschlag, eine Woche mitzuzählen statt zu raten. Ohne Zahlen würde die
// Entscheidung, welche fünf bleiben, aus dem Bauch getroffen, und wer sich
// täglich mit der Plattform beschäftigt, hat ein anderes Bauchgefühl als
// jemand, der sie zweimal im Monat öffnet.
//
// Gezählt wird so wenig wie möglich: wer, welcher Reiter, welcher Tag, wie
// oft. Keine Suchbegriffe, keine Mandate, keine Inhalte. Eine Zeile je
// Person, Reiter und Tag.
const BEREICHE = new Set(['overview', 'pipeline', 'projects', 'ndas', 'users', 'succession',
  'roles', 'contacts', 'phalanx', 'tasks', 'qa', 'templates', 'mails', 'leads', 'detvals',
  'multiples', 'feedback', 'berichte', 'changelog', 'activity', 'audit']);

router.post('/nutzung', ...isAdmin, wrap(async (req, res) => {
  const bereich = String(req.body.bereich || '').trim();
  // Nur bekannte Reiter. Sonst wäre die Tabelle ein offenes Textfeld.
  if (!BEREICHE.has(bereich)) return res.status(400).json({ success: false, error: 'Unbekannter Bereich' });
  await db.run(
    `INSERT INTO nutzung_bereiche (user_id, bereich, tag, anzahl, zuletzt)
     VALUES (?, ?, CURRENT_DATE, 1, now())
     ON CONFLICT (tenant_id, user_id, bereich, tag)
     DO UPDATE SET anzahl = nutzung_bereiche.anzahl + 1, zuletzt = now()`,
    [req.user.id, bereich]).catch((e) => console.warn('[nutzung]', e.message));
  res.json({ success: true, data: { gezaehlt: true } });
}));

// Die Auswertung: je Reiter die Aufrufe, die Tage mit Nutzung und wann
// zuletzt. Sortiert nach Aufrufen, damit oben steht, was zählt.
router.get('/nutzung', ...isAdmin, requirePermission('analytics.read'), wrap(async (req, res) => {
  const tage = Math.min(Math.max(parseInt(req.query.tage, 10) || 30, 1), 365);
  const zeilen = await db.all(
    `SELECT bereich,
            SUM(anzahl)::int            AS aufrufe,
            COUNT(DISTINCT tag)::int    AS tage_mit_nutzung,
            COUNT(DISTINCT user_id)::int AS personen,
            MAX(zuletzt)                AS zuletzt
       FROM nutzung_bereiche
      WHERE tag >= CURRENT_DATE - ?::int
   GROUP BY bereich
   ORDER BY aufrufe DESC`, [tage]);
  const seit = await db.get('SELECT MIN(tag) AS seit FROM nutzung_bereiche');
  // Reiter, die im Zeitraum gar nicht vorkamen. Die sind die eigentliche
  // Nachricht: Was nie geöffnet wurde, braucht oben keinen Platz.
  const benutzt = new Set(zeilen.map((z) => z.bereich));
  const nie = [...BEREICHE].filter((b) => !benutzt.has(b));
  res.json({ success: true, data: { tage, seit: seit && seit.seit, zeilen, nie } });
}));

// Publish project (set active): synchronisiert deal_status
router.put('/projects/:id/publish', ...isAdmin, darfVeroeffentlichen, amMandat('id'), wrap(async (req, res) => {
  const project = await db.get('SELECT id, codename, deal_status FROM projects WHERE id = ?', [req.params.id]);
  if (!project) return res.status(404).json({ success: false, error: 'Projekt nicht gefunden' });
  await db.run(`UPDATE projects SET status = 'active', deal_status = CASE WHEN deal_status = 'draft' THEN 'teaser_live' ELSE deal_status END, updated_at = now() WHERE id = ?`, [req.params.id]);
  db.auditLog(req.user.id, 'PROJECT_PUBLISHED', 'project', req.params.id, project.codename, req.ip);
  db.activityLog(req.user.id, 'DEAL_STATUS_TEASER_LIVE', 'deal', req.params.id, req.ip);
  // Sprint 10 + 18: Benachrichtigungs-Kaskade: jeder Nutzer erhält höchstens EINE Mail:
  //   1) Suchprofil-Treffer  2) Ähnlichkeitsvorschlag  3) Newsletter
  (async () => {
    const notified = await notifyMatchingBuyers(req.params.id).catch(() => new Set());
    await require('../utils/notify').notifyProjectPublished(req.params.id, notified);
  })().catch(() => {});
  res.json({ success: true, data: { message: 'Projekt veröffentlicht' } });
}));

// Unpublish project (set draft): synchronisiert deal_status
router.put('/projects/:id/unpublish', ...isAdmin, darfVeroeffentlichen, amMandat('id'), wrap(async (req, res) => {
  const project = await db.get('SELECT id, codename FROM projects WHERE id = ?', [req.params.id]);
  if (!project) return res.status(404).json({ success: false, error: 'Projekt nicht gefunden' });
  await db.run(`UPDATE projects SET status = 'draft', deal_status = 'draft', updated_at = now() WHERE id = ?`, [req.params.id]);
  db.auditLog(req.user.id, 'PROJECT_UNPUBLISHED', 'project', req.params.id, project.codename, req.ip);
  db.activityLog(req.user.id, 'DEAL_STATUS_DRAFT', 'deal', req.params.id, req.ip);
  res.json({ success: true, data: { message: 'Projekt zurückgezogen (Entwurf)' } });
}));

// ── Prüf-Queue: vom Verkäufer eingereichte Inserate (Status „in_review") ────
router.get('/projects/review-queue', ...isAdmin, wrap(async (req, res) => {
  const rows = await db.all(`
    SELECT p.id, p.codename, p.industry, p.region, p.mandate_type, p.short_description,
           p.submitted_at, p.created_by,
           u.first_name, u.last_name, u.email
      FROM projects p
      LEFT JOIN users u ON u.id = p.created_by
     WHERE p.status = 'in_review'
     ORDER BY p.submitted_at ASC NULLS LAST, p.id`);
  res.json({ success: true, data: rows });
}));

// ── Moderation eines eingereichten Inserats: freigeben oder zurückweisen ────
router.post('/projects/:id/moderate', ...isAdmin, darfVeroeffentlichen, amMandat('id'), wrap(async (req, res) => {
  const action = String(req.body.action || '');
  const note = req.body.note ? String(req.body.note).slice(0, 1000) : null;
  const project = await db.get('SELECT id, codename, deal_status, status FROM projects WHERE id = ?', [req.params.id]);
  if (!project) return res.status(404).json({ success: false, error: 'Projekt nicht gefunden' });

  if (action === 'approve') {
    await db.run(`UPDATE projects SET status = 'active', reviewed_by = ?, reviewed_at = now(), review_note = NULL,
                   deal_status = CASE WHEN deal_status = 'draft' THEN 'teaser_live' ELSE deal_status END, updated_at = now()
                  WHERE id = ?`, [req.user.id, req.params.id]);
    db.auditLog(req.user.id, 'PROJECT_APPROVED', 'project', req.params.id, project.codename, req.ip);
    db.activityLog(req.user.id, 'DEAL_STATUS_TEASER_LIVE', 'deal', req.params.id, req.ip);
    (async () => {
      const notified = await notifyMatchingBuyers(req.params.id).catch(() => new Set());
      await require('../utils/notify').notifyProjectPublished(req.params.id, notified);
    })().catch(() => {});
    return res.json({ success: true, data: { status: 'active', message: 'Inserat freigegeben und veröffentlicht' } });
  }

  if (action === 'reject') {
    await db.run(`UPDATE projects SET status = 'draft', reviewed_by = ?, reviewed_at = now(), review_note = ?, updated_at = now() WHERE id = ?`,
      [req.user.id, note, req.params.id]);
    db.auditLog(req.user.id, 'PROJECT_REJECTED', 'project', req.params.id, `${project.codename}${note ? `: ${note}` : ''}`, req.ip);
    console.log(`\n↩️  Inserat zurückgewiesen: "${project.codename}" (#${project.id})${note ? ` – Grund: ${note}` : ''}`);
    return res.json({ success: true, data: { status: 'draft', message: 'Inserat zurückgewiesen (zurück in den Entwurf)' } });
  }

  return res.status(400).json({ success: false, error: 'Unbekannte Aktion (approve|reject)' });
}));

// ── Killswitch: Projekt ENDGÜLTIG löschen ──────────────────────────────────
// Entfernt das Mandat samt aller abhängigen Daten (Interessen, NDAs, Q&A,
// Aufgaben, Rechte, Zuordnungen: via FK-Kaskaden) und aller Dateien
// (Dokumente, Projektbild, signierte NDA-PDFs). Nicht umkehrbar.
router.delete('/projects/:id', ...isAdmin, darfMandateLoeschen, amMandat('id'), wrap(async (req, res) => {
  const project = await db.get('SELECT id, codename, image_path FROM projects WHERE id = ?', [req.params.id]);
  if (!project) return res.status(404).json({ success: false, error: 'Projekt nicht gefunden' });

  const fs = require('fs');
  const path = require('path');
  const { NDA_DIR } = require('../utils/ndaGenerator');

  // Physische Dateien einsammeln und löschen
  const docs = await db.all(`SELECT file_path FROM documents WHERE project_id = ? AND file_path IS NOT NULL`, [project.id]);
  const ndaPdfs = await db.all(`SELECT signed_pdf_path FROM nda_requests WHERE project_id = ? AND signed_pdf_path IS NOT NULL`, [project.id]);
  for (const d of docs) { try { fs.unlinkSync(d.file_path); } catch { /* schon weg */ } }
  for (const n of ndaPdfs) { try { fs.unlinkSync(path.join(NDA_DIR, n.signed_pdf_path)); } catch { /* schon weg */ } }
  if (project.image_path) { try { fs.unlinkSync(project.image_path); } catch { /* schon weg */ } }

  // Datensatz löschen: FK-Kaskaden räumen alle abhängigen Tabellen ab
  await db.run(`DELETE FROM projects WHERE id = ?`, [project.id]);

  db.auditLog(req.user.id, 'PROJECT_KILLSWITCH', 'project', req.params.id,
    `"${project.codename}" endgültig gelöscht (${docs.length} Dokumente, ${ndaPdfs.length} NDA-PDFs)`, req.ip);
  db.activityLog(req.user.id, 'PROJECT_KILLSWITCH', 'project', req.params.id, req.ip);
  console.log(`🗑️  Killswitch: Projekt "${project.codename}" (#${project.id}) endgültig gelöscht durch Admin #${req.user.id}`);
  res.json({ success: true, data: { message: `Mandat "${project.codename}" wurde endgültig gelöscht` } });
}));

// ── Deal-Zustandsautomat (Sprint 2) ───────────────────────────────────────
// Deal-Status setzen: nur erlaubte Übergänge (State Machine wird serverseitig
// erzwungen, kein freies Setzen möglich)
router.put('/projects/:id/deal-status', ...isAdmin, darfMandatePflegen, amMandat('id'), wrap(async (req, res) => {
  const { deal_status } = req.body;
  const project = await db.get('SELECT id, codename, deal_status FROM projects WHERE id = ?', [req.params.id]);
  if (!project) return res.status(404).json({ success: false, error: 'Projekt nicht gefunden' });
  if (!canTransitionDeal(project.deal_status, deal_status)) {
    return res.status(400).json({
      success: false,
      error: `Ungültiger Übergang: ${project.deal_status} → ${deal_status}`,
      allowed: DEAL_TRANSITIONS[project.deal_status] || [],
    });
  }
  await db.run(`UPDATE projects SET deal_status = ?, updated_at = now() WHERE id = ?`, [deal_status, req.params.id]);
  db.activityLog(req.user.id, `DEAL_STATUS_${deal_status.toUpperCase()}`, 'deal', req.params.id, req.ip);
  db.auditLog(req.user.id, 'DEAL_STATUS_CHANGED', 'project', req.params.id, `${project.deal_status} → ${deal_status}`, req.ip);

  // Sprint 15: käuferrelevante Statuswechsel als Systemnachricht in die Deal-Timeline
  const DEAL_EVENT_MSG = {
    in_diligence: `🔎 Das Mandat „${project.codename}" ist in die Due-Diligence-Phase eingetreten.`,
    loi: `📝 Für „${project.codename}" liegt eine Absichtserklärung (LOI) vor.`,
    closed: `✅ Die Transaktion zu „${project.codename}" wurde erfolgreich abgeschlossen.`,
  };
  if (DEAL_EVENT_MSG[deal_status]) {
    require('../utils/dealChat').broadcastDealEvent({ project, body: DEAL_EVENT_MSG[deal_status] }).catch(() => {});
    // Sprint 18: zusätzlich per E-Mail an alle Follower des Mandats
    const STATUS_LABEL = { in_diligence: 'Due-Diligence-Phase', loi: 'Absichtserklärung (LOI)', closed: 'erfolgreich abgeschlossen' };
    require('../utils/notify').notifyFollowers(req.params.id, {
      title: 'Neuer Status',
      message: `ein Mandat, dem Sie folgen, hat einen neuen Stand erreicht: <strong>${STATUS_LABEL[deal_status]}</strong>.`,
    }).catch(() => {});
  }
  // Sprint 17: XP-Boni bei Deal-Fortschritt/Abschluss an die beteiligten Käufer
  if (deal_status === 'loi' || deal_status === 'closed') {
    (async () => {
      try {
        const xp = require('../utils/xp');
        const buyers = await xp.activeBuyerIds(req.params.id);
        await xp.awardMany(buyers, deal_status === 'closed' ? 'DEAL_CLOSED' : 'DEAL_LOI', { refType: 'project', refId: Number(req.params.id) });
      } catch (e) { console.warn('[xp deal]', e.message); }
    })();
  }

  // Sprint 5: Billing-Hook: Setup-Gebühr je AKTIVIERTEM Deal-Prozess
  // (Feature-Flag: ENV BILLING_ENABLED=1 UND tenants.billing_enabled=1;
  //  doppelbuchungssicher über vorhandenes deal_setup-Event)
  try {
    const { getPaymentProvider, billingGloballyEnabled } = require('../providers/payment');
    if (deal_status === 'teaser_live' && billingGloballyEnabled()) {
      const tenant = await db.get(`SELECT * FROM tenants WHERE id = (SELECT tenant_id FROM projects WHERE id = ?)`, [req.params.id]);
      const already = await db.get(`SELECT id FROM billing_events WHERE project_id = ? AND event_type = 'deal_setup'`, [req.params.id]);
      if (tenant && tenant.billing_enabled === 1 && !already) {
        const provider = getPaymentProvider();
        const charge = await provider.chargeDealSetup(tenant, project);
        await db.run(
          `INSERT INTO billing_events (tenant_id, event_type, project_id, amount_cents, provider, provider_ref, status)
           VALUES (?, 'deal_setup', ?, ?, ?, ?, ?)`,
          [tenant.id, req.params.id, charge.amountCents, (process.env.PAYMENT_PROVIDER || 'stub'), charge.providerRef, charge.status === 'paid' ? 'paid' : 'recorded']
        );
        db.auditLog(req.user.id, 'BILLING_DEAL_SETUP', 'project', req.params.id, `${(charge.amountCents / 100).toFixed(2)} EUR (${charge.providerRef})`, req.ip);
      }
    }
  } catch (e) { console.warn('Billing-Hook:', e.message); }

  res.json({ success: true, data: { deal_status } });
}));

// ── Nutzer-Zuordnung zu Projekten (Pflegerechte) ──────────────────────────
router.get('/projects/:id/members', ...isAdmin, wrap(async (req, res) => {
  const members = await db.all(`
    SELECT pm.id, pm.user_id, pm.member_role, pm.created_at,
           u.first_name || ' ' || u.last_name AS name, u.email, u.company, u.role
    FROM project_members pm JOIN users u ON u.id = pm.user_id
    WHERE pm.project_id = ? ORDER BY pm.created_at
  `, [req.params.id]);
  res.json({ success: true, data: members });
}));

router.post('/projects/:id/members', ...isAdmin, darfMandatePflegen, amMandat('id'), wrap(async (req, res) => {
  const { user_id } = req.body;
  if (!user_id) return res.status(400).json({ success: false, error: 'user_id fehlt' });
  const project = await db.get('SELECT id, codename FROM projects WHERE id = ?', [req.params.id]);
  if (!project) return res.status(404).json({ success: false, error: 'Projekt nicht gefunden' });
  const user = await db.get('SELECT id, email, first_name FROM users WHERE id = ?', [user_id]);
  if (!user) return res.status(404).json({ success: false, error: 'Nutzer nicht gefunden' });
  await db.run(`
    INSERT INTO project_members (project_id, user_id) VALUES (?, ?)
    ON CONFLICT (project_id, user_id) DO NOTHING
  `, [req.params.id, user_id]);
  db.auditLog(req.user.id, 'PROJECT_MEMBER_ADDED', 'project', req.params.id, `${user.email} zugeordnet`, req.ip);
  // Zugeordneten Nutzer informieren
  const { sendProcessUpdateEmail } = require('../utils/email');
  sendProcessUpdateEmail({
    to: user.email, firstName: user.first_name,
    title: `Sie wurden dem Mandat ${project.codename} zugeordnet`,
    message: `Sie können das Mandat <strong>${project.codename}</strong> ab sofort über den Marktplatz einsehen und pflegen (Daten, Bild, Beschreibung).`,
    ctaLabel: 'Zum Mandat', ctaPath: `/projekte/${req.params.id}`,
  }).catch(() => {});
  res.status(201).json({ success: true, data: { message: 'Nutzer zugeordnet' } });
}));

router.delete('/projects/:id/members/:userId', ...isAdmin, darfMandatePflegen, amMandat('id'), wrap(async (req, res) => {
  await db.run('DELETE FROM project_members WHERE project_id = ? AND user_id = ?', [req.params.id, req.params.userId]);
  db.auditLog(req.user.id, 'PROJECT_MEMBER_REMOVED', 'project', req.params.id, `User #${req.params.userId} entfernt`, req.ip);
  res.json({ success: true, data: { message: 'Zuordnung entfernt' } });
}));

// Interessentenliste je Deal mit Funnel-Stage (Basis für Sprint-4-CRM)
router.get('/projects/:id/interests', ...isAdmin, wrap(async (req, res) => {
  const interests = await db.all(`
    SELECT i.*, u.first_name || ' ' || u.last_name AS buyer_name, u.email AS buyer_email, u.company AS buyer_company
    FROM interests i JOIN users u ON u.id = i.buyer_id
    WHERE i.project_id = ? ORDER BY i.updated_at DESC
  `, [req.params.id]);
  res.json({ success: true, data: interests });
}));

// ── Users ─────────────────────────────────────────────────────────────────
router.get('/users', ...isAdmin, wrap(async (req, res) => {
  // Die Firma am Nutzerkonto ist nur der bei der Registrierung getippte Text.
  // Die belastbare Zuordnung läuft über den CRM-Kontakt und dessen aktuelle,
  // historisierte Unternehmenszuordnung. Nur so bleibt sie bei Namensänderungen
  // und Arbeitgeberwechseln richtig.
  const users = await db.all(`
    SELECT u.id, u.email, u.first_name, u.last_name, u.company, u.role, u.buyer_type,
      u.is_active, u.is_approved, u.created_at,
      k.id AS crm_contact_id,
      c.id AS crm_company_id,
      c.name AS crm_company_name,
      (SELECT COUNT(*)::int FROM nda_requests nr WHERE nr.user_id = u.id) as nda_count,
      (SELECT COUNT(*)::int FROM nda_requests nr WHERE nr.user_id = u.id AND nr.status='approved') as approved_count,
      -- Offene Anfragen nach einer Vertraulichkeitsvereinbarung (v0.480).
      -- Wer sich beim Anfragen eines Mandats registriert, legt beides an:
      -- ein Konto zum Freischalten und eine Anfrage zum Versenden. Damit die
      -- Verwaltung das in einem Schritt tun kann, muss sie es hier sehen.
      (SELECT COUNT(*)::int FROM nda_requests nr WHERE nr.user_id = u.id AND nr.status='requested') as nda_offen,
      (SELECT string_agg(p2.codename, ', ' ORDER BY p2.codename)
         FROM nda_requests nr2 JOIN projects p2 ON p2.id = nr2.project_id
        WHERE nr2.user_id = u.id AND nr2.status='requested') as nda_offen_mandate
    FROM users u
    LEFT JOIN crm_contacts k ON k.user_id = u.id
    LEFT JOIN LATERAL (
      SELECT co.id, co.name
        FROM crm_company_contacts cc
        JOIN crm_companies co ON co.id = cc.company_id
       WHERE cc.contact_id = k.id AND cc.ended_on IS NULL
       ORDER BY cc.is_primary DESC, cc.started_on DESC NULLS LAST
       LIMIT 1
    ) c ON TRUE
    WHERE u.role NOT IN ('super_admin', 'advisor')
    ORDER BY u.is_approved ASC, u.created_at DESC
  `);
  res.json({ success: true, data: users });
}));

// Approve user
router.put('/users/:id/approve', ...isAdmin, canManageUsers, wrap(async (req, res) => {
  const user = await db.get('SELECT id, email, first_name FROM users WHERE id = ?', [req.params.id]);
  if (!user) return res.status(404).json({ success: false, error: 'Nutzer nicht gefunden' });
  await db.run('UPDATE users SET is_approved = 1, is_active = 1 WHERE id = ?', [req.params.id]);
  db.auditLog(req.user.id, 'USER_APPROVED', 'user', user.id, user.email, req.ip);
  console.log(`✅ User freigegeben: ${user.first_name} <${user.email}>`);

  // Auf Wunsch gleich die offenen Vertraulichkeitsvereinbarungen zur
  // Unterschrift freigeben (v0.480). Ohne das wartet jemand, der sich beim
  // Anfragen eines Mandats registriert hat, auf einen zweiten Knopf an einer
  // anderen Stelle.
  let ndas = null;
  if (req.body && req.body.nda_freigeben) {
    const { alleFreigeben } = require('../utils/ndaFreigabe');
    const { setStage } = require('../middleware/gates');
    ndas = await alleFreigeben({ userId: user.id, actorId: req.user.id, ip: req.ip, db, setStage });
  }

  // Die Mail zur Kontofreigabe entfaellt, wenn ohnehin eine zur
  // Vereinbarung hinausgeht: Zwei Mails in derselben Minute sind eine zu viel.
  const { sendAccountApprovedEmail } = require('../utils/email');
  if (!ndas || !ndas.freigegeben.length) {
    sendAccountApprovedEmail({ to: user.email, firstName: user.first_name }).catch(() => {});
  }

  const zusatz = ndas && ndas.freigegeben.length
    ? ` und die Vereinbarung für ${ndas.freigegeben.map((f) => f.codename).filter(Boolean).join(', ')} liegt zur Unterschrift bereit`
    : '';
  res.json({ success: true, data: { message: `${user.first_name} wurde freigegeben${zusatz}`, ndas } });
}));

// Deactivate/reject user
router.put('/users/:id/deactivate', ...isAdmin, canManageUsers, wrap(async (req, res) => {
  const user = await db.get('SELECT id, email FROM users WHERE id = ?', [req.params.id]);
  if (!user) return res.status(404).json({ success: false, error: 'Nutzer nicht gefunden' });
  await db.run('UPDATE users SET is_active = 0, is_approved = 0 WHERE id = ?', [req.params.id]);
  db.auditLog(req.user.id, 'USER_DEACTIVATED', 'user', user.id, user.email, req.ip);
  res.json({ success: true, data: { message: 'Nutzer deaktiviert' } });
}));

// Nutzer-Detail (Pitchbook-Ansicht): Kontaktdaten, Selbstdarstellung,
// Einwilligung, Interessen/NDAs, Suchprofil
router.get('/users/:id', ...isAdmin, wrap(async (req, res) => {
  const user = await db.get(`
    SELECT id, email, role, first_name, last_name, company, position, buyer_type, phone,
           about, website, linkedin_url, is_active, is_approved, privacy_consent_at, created_at
    FROM users WHERE id = ?`, [req.params.id]);
  if (!user) return res.status(404).json({ success: false, error: 'Nutzer nicht gefunden' });
  const profile = await db.get('SELECT * FROM buyer_profiles WHERE user_id = ?', [req.params.id]);
  const interests = await db.all(`
    SELECT i.stage, i.requested_at, i.updated_at, p.codename
    FROM interests i JOIN projects p ON p.id = i.project_id
    WHERE i.buyer_id = ? ORDER BY i.updated_at DESC`, [req.params.id]);
  const ndas = await db.all(`
    SELECT nr.status, nr.requested_at, nr.signed_at, nr.approved_at, p.codename
    FROM nda_requests nr JOIN projects p ON p.id = nr.project_id
    WHERE nr.user_id = ? ORDER BY nr.requested_at DESC`, [req.params.id]);
  res.json({
    success: true,
    data: {
      user,
      profile: profile ? { ...profile, industries: JSON.parse(profile.industries||'[]'), regions: JSON.parse(profile.regions||'[]'), deal_types: JSON.parse(profile.deal_types||'[]') } : null,
      interests, ndas,
    },
  });
}));

// Audit-Trail eines Nutzers als CSV (transparent herunterladbar)
router.get('/users/:id/audit-export', ...isAdmin, wrap(async (req, res) => {
  const user = await db.get('SELECT id, email FROM users WHERE id = ?', [req.params.id]);
  if (!user) return res.status(404).json({ success: false, error: 'Nutzer nicht gefunden' });
  const audit = await db.all(
    `SELECT created_at AS ts, action, resource_type AS resource, details, ip_address AS ip FROM audit_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 5000`,
    [req.params.id]);
  const activity = await db.all(
    `SELECT ts, action, resource, NULL AS details, ip FROM activity_log WHERE actor_id = ? ORDER BY ts DESC LIMIT 5000`,
    [req.params.id]);
  const rows = [...audit, ...activity].sort((a, b) => new Date(b.ts) - new Date(a.ts));
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = ['Zeitpunkt;Aktion;Ressource;Details;IP',
    ...rows.map(r => [new Date(r.ts).toLocaleString('de-DE', { timeZone: 'Europe/Berlin' }), r.action, r.resource, r.details, r.ip].map(esc).join(';'))
  ].join('\n');
  db.auditLog(req.user.id, 'ADMIN_AUDIT_EXPORT', 'user', user.id, user.email, req.ip);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="AuditTrail_User${user.id}.csv"`);
  res.send('﻿' + csv);
}));

// ── DSGVO-Löschung (dokumentierter Löschpfad) ─────────────────────────────
// Löscht den Nutzer samt Profil/Interessen/NDA-Anfragen (FK-Kaskaden) und
// signierten NDA-PDFs. Personenbezug in Logs wird entfernt (IP/Details);
// dafür wird der Append-only-Trigger des activity_log innerhalb der
// Transaktion kontrolliert ausgesetzt und die Löschung selbst protokolliert.
router.delete('/users/:id', ...isAdmin, canManageUsers, wrap(async (req, res) => {
  const user = await db.get('SELECT id, email, role FROM users WHERE id = ?', [req.params.id]);
  if (!user) return res.status(404).json({ success: false, error: 'Nutzer nicht gefunden' });
  if (['super_admin', 'advisor'].includes(user.role)) {
    return res.status(400).json({ success: false, error: 'Admin-Konten können nicht über diesen Weg gelöscht werden' });
  }

  // Signierte NDA-PDFs von der Platte entfernen
  const fs = require('fs');
  const path = require('path');
  const { NDA_DIR } = require('../utils/ndaGenerator');
  const pdfs = await db.all(`SELECT signed_pdf_path FROM nda_requests WHERE user_id = ? AND signed_pdf_path IS NOT NULL`, [user.id]);
  for (const p of pdfs) {
    try { fs.unlinkSync(path.join(NDA_DIR, p.signed_pdf_path)); } catch { /* Datei ggf. schon weg */ }
  }

  // Owner-Verbindung: ALTER TABLE (Trigger-Toggle) erfordert Tabellen-Owner, 
  // dokumentierter DSGVO-Löschpfad, jede Nutzung wird protokolliert
  await db.ownerKnex.transaction(async (trx) => {
    await trx.raw(`SELECT set_config('app.tenant_id', '1', true)`);
    // Personenbezug in Audit-Logs entfernen (Aktionen bleiben pseudonymisiert erhalten)
    await trx.raw(`UPDATE audit_logs SET details = '[DSGVO-gelöscht]', ip_address = NULL, user_id = NULL WHERE user_id = ?`, [user.id]);
    // activity_log ist append-only, Trigger für den dokumentierten Löschpfad kontrolliert aussetzen
    await trx.raw(`ALTER TABLE activity_log DISABLE TRIGGER trg_activity_log_append_only`);
    await trx.raw(`UPDATE activity_log SET ip = NULL, actor_id = NULL WHERE actor_id = ?`, [user.id]);
    await trx.raw(`ALTER TABLE activity_log ENABLE TRIGGER trg_activity_log_append_only`);
    // ndas-Referenzen kappen (SET NULL via FK), dann Nutzer löschen (Kaskaden)
    await trx.raw(`DELETE FROM users WHERE id = ?`, [user.id]);
  });

  db.auditLog(req.user.id, 'USER_GDPR_DELETED', 'user', req.params.id, `DSGVO-Löschung durchgeführt`, req.ip);
  db.activityLog(req.user.id, 'USER_GDPR_DELETED', 'user', req.params.id, req.ip);
  console.log(`🗑️  DSGVO-Löschung: User #${user.id} (${user.email}) durch Admin #${req.user.id}`);
  res.json({ success: true, data: { message: 'Nutzer DSGVO-konform gelöscht (Daten entfernt, Vorgänge pseudonymisiert)' } });
}));

// ── NDAs ──────────────────────────────────────────────────────────────────
router.get('/ndas', ...isAdmin, wrap(async (req, res) => {
  const ndas = await db.all(`
    SELECT nr.*, u.first_name || ' ' || u.last_name as user_name, u.email as user_email, u.company as user_company,
      p.codename as project_codename, p.industry as project_industry,
      p.mandate_type as project_mandate_type,
      (SELECT i.stage FROM interests i WHERE i.project_id = nr.project_id AND i.buyer_id = nr.user_id) AS interest_stage,
      COALESCE((SELECT i.notifications_muted FROM interests i WHERE i.project_id = nr.project_id AND i.buyer_id = nr.user_id), 0) AS notifications_muted,
      a.first_name || ' ' || a.last_name as approved_by_name
    FROM nda_requests nr
    JOIN users u ON u.id = nr.user_id JOIN projects p ON p.id = nr.project_id
    LEFT JOIN users a ON a.id = nr.approved_by ORDER BY nr.requested_at DESC
  `);
  res.json({ success: true, data: ndas });
}));

// ── Unterlagen-Freigabe ohne NDA (nur Startup-Finanzierungen) ──────────────
// Institutionelle Investoren zeichnen in der Regel kein NDA. Statt der
// Unterschrift entscheidet hier die Beratung ausdrücklich, wer die Unterlagen
// sehen darf. So bleiben Wettbewerber trotzdem draußen.
router.post('/projects/:projectId/interests/:userId/grant-documents', ...isAdmin, darfMandatePflegen, amMandat('projectId'), wrap(async (req, res) => {
  const project = await db.get('SELECT id, codename, mandate_type FROM projects WHERE id = ?', [req.params.projectId]);
  if (!project) return res.status(404).json({ success: false, error: 'Mandat nicht gefunden' });
  if (project.mandate_type !== 'fundraising') {
    return res.status(400).json({
      success: false,
      error: 'Die Freigabe ohne NDA ist nur bei Startup-Finanzierungen vorgesehen. Bei M&A bleibt es beim unterzeichneten NDA.',
    });
  }
  const buyer = await db.get('SELECT id, email, first_name, last_name, salutation, title FROM users WHERE id = ?', [req.params.userId]);
  if (!buyer) return res.status(404).json({ success: false, error: 'Investor nicht gefunden' });

  const { setStage } = require('../middleware/gates');
  await setStage(buyer.id, project.id, 'im_granted', req.user.id, req.ip);
  db.auditLog(req.user.id, 'FUNDRAISING_DOCUMENTS_GRANTED', 'project', project.id,
    `Unterlagen ohne NDA freigegeben für ${buyer.email}`, req.ip);

  require('../utils/email').sendProcessUpdateEmail({
    to: buyer.email, firstName: buyer.first_name, person: buyer,
    title: `Unterlagen freigegeben: ${project.codename}`,
    message: `wir haben Ihnen die Unterlagen zu <strong>${project.codename}</strong> freigegeben. `
      + `Sie können Pitch Deck und Kurzprofil ab sofort in der Plattform einsehen. `
      + `Für den Datenraum sprechen wir Sie gesondert an.`,
    ctaLabel: 'Unterlagen ansehen', ctaPath: `/projekte/${project.id}`,
    meta: { type: 'process', projectId: project.id, userId: buyer.id, actorId: req.user.id },
  }).catch(() => {});

  res.json({ success: true, data: { stage: 'im_granted' } });
}));

// Freigabe wieder entziehen (Interessent zurück auf „angefragt")
router.post('/projects/:projectId/interests/:userId/revoke-documents', ...isAdmin, darfMandatePflegen, amMandat('projectId'), wrap(async (req, res) => {
  const project = await db.get('SELECT id, codename FROM projects WHERE id = ?', [req.params.projectId]);
  if (!project) return res.status(404).json({ success: false, error: 'Mandat nicht gefunden' });
  await db.run(
    `UPDATE interests SET stage = 'requested', updated_at = now() WHERE project_id = ? AND buyer_id = ?`,
    [req.params.projectId, req.params.userId]);
  db.auditLog(req.user.id, 'FUNDRAISING_DOCUMENTS_REVOKED', 'project', project.id,
    `Unterlagen-Freigabe entzogen (Nutzer ${req.params.userId})`, req.ip);
  res.json({ success: true, data: { stage: 'requested' } });
}));

// ── Datenraum direkt freigeben (ohne den NDA-Umweg) ─────────────────────────
// Der Berater entscheidet ausdrücklich, dass ein Käufer den Datenraum sehen darf.
// Setzt die echte Stage 'dataroom_granted' und damit die Datenraum-Rechte
// (Lesen + Download + Q&A). Funktioniert für M&A und Finanzierung.
router.post('/projects/:projectId/interests/:userId/grant-dataroom', ...isAdmin, darfMandatePflegen, amMandat('projectId'), wrap(async (req, res) => {
  const project = await db.get('SELECT id, codename FROM projects WHERE id = ?', [req.params.projectId]);
  if (!project) return res.status(404).json({ success: false, error: 'Mandat nicht gefunden' });
  const buyer = await db.get('SELECT id, email, first_name FROM users WHERE id = ?', [req.params.userId]);
  if (!buyer) return res.status(404).json({ success: false, error: 'Käufer hat kein Nutzerkonto, Zugang ist nur für registrierte Nutzer möglich' });

  // ── Der Zugang haengt am Nachweis (v0.506) ─────────────────────────────────
  //
  // Diese Route hat bis hierher ohne jede Pruefung freigegeben. Sie ist der
  // Knopf „Datenraum freigeben" im Kontakt, also der bequemste Weg, und genau
  // daran haengt der Fall FARADAY: Zugang erteilt, Vereinbarung nie
  // unterschrieben, und die Ansicht des Interessenten meldete ihm daraufhin
  // „Zugang freigeschaltet".
  //
  // Abgewiesen wird nur das Neue. Bestehende Freigaben bleiben, wo sie sind;
  // welche davon bleibt, entscheidet der Bericht und ein Mensch.
  //
  // Die Ausnahme bleibt moeglich, aber sie muss ausgesprochen werden: mit
  // `ohne_nachweis` und einer Begruendung, die im Protokoll steht.
  const { darfGeoeffnetWerden } = require('../utils/ndaNachweis');
  const pruefung = await darfGeoeffnetWerden(db, { userId: buyer.id, projectId: project.id });
  const ausnahme = req.body.ohne_nachweis === true;
  const grund = String(req.body.grund || '').trim();
  if (!pruefung.erlaubt && !ausnahme) {
    return res.status(409).json({
      success: false, code: 'NACHWEIS_FEHLT', error: pruefung.grund,
      hinweis: 'Wenn Sie trotzdem freigeben wollen, geht das mit einer Begründung; sie steht dann im Protokoll.',
    });
  }
  if (!pruefung.erlaubt && ausnahme && grund.length < 10) {
    return res.status(400).json({
      success: false, code: 'GRUND_FEHLT',
      error: 'Eine Freigabe ohne unterschriebene Vereinbarung braucht eine Begründung in einem Satz.',
    });
  }

  // ── Der Hinweis auf die fehlende Personenprüfung (v0.525) ───────────────
  //
  // Anlass war der Fall Rutka, wörtlich: „Das darf eigentlich nicht passieren.
  // Ich hätte Sie nicht freischalten dürfen." Die Prüfung gibt es seit v0.522,
  // aber sie war ein Knopf, an den man denken muss, und bei einer Freigabe
  // denkt niemand daran: Da hat man es eilig.
  //
  // Gesperrt wird nicht. Wer den Interessenten persönlich kennt, soll nicht
  // erst eine Websuche anstossen müssen. Festgehalten wird dafür, ob eine
  // Prüfung vorlag, und wenn nicht, steht das im Prüfpfad und in der Antwort.
  const { standFuer } = require('../utils/personenpruefung');
  const stand = await standFuer(db, { userId: buyer.id }).catch(() => null);
  const warnung = stand && stand.warnung ? stand.warnung : null;

  const { setStage } = require('../middleware/gates');
  await setStage(buyer.id, project.id, 'dataroom_granted', req.user.id, req.ip);
  if (warnung) {
    db.auditLog(req.user.id, 'DATAROOM_GRANTED_OHNE_PRUEFUNG', 'project', project.id,
      `Datenraum freigegeben für ${buyer.email}. ${warnung}`, req.ip);
  }
  db.auditLog(req.user.id, pruefung.erlaubt ? 'DATAROOM_GRANTED_DIRECT' : 'DATAROOM_GRANTED_OHNE_NACHWEIS',
    'project', project.id,
    pruefung.erlaubt
      ? `Datenraum freigegeben für ${buyer.email} (${pruefung.ausnahme === 'finanzierung' ? 'Finanzierungsmandat' : pruefung.nachweis && pruefung.nachweis.hinweis})`
      : `Datenraum OHNE unterschriebene Vereinbarung freigegeben für ${buyer.email}. Begründung: ${grund}`,
    req.ip);
  require('../utils/xp').award(buyer.id, 'DATAROOM_GRANTED', { refType: 'project', refId: project.id }).catch(() => {});
  // v0.509: Ein offener Datenraum gehört in die Historie des anderen Hauses.
  require('../sync/phalanxpool').merkeStand({ userId: buyer.id }).catch(() => {});

  if (req.body.notify !== false) {
    require('../utils/email').sendProcessUpdateEmail({
      to: buyer.email, firstName: buyer.first_name,
      title: `Datenraum freigeschaltet: ${project.codename}`,
      message: `Ihr Zugang für das Mandat <strong>${project.codename}</strong> wurde freigegeben. Sie haben ab sofort Zugriff auf den Datenraum mit allen freigegebenen Unterlagen.`,
      ctaLabel: 'Zum Datenraum', ctaPath: `/projekte/${project.id}`,
      meta: { type: 'process', projectId: project.id, userId: buyer.id, actorId: req.user.id },
    }).catch(() => {});
  }
  res.json({ success: true, data: {
    stage: 'dataroom_granted', notified: req.body.notify !== false,
    // v0.525: Die Antwort trägt den Hinweis mit, damit die Oberfläche ihn
    // zeigen kann, auch wenn jemand die Freigabe von anderswo auslöst.
    pruefung: stand || null, warnung,
  } });
}));

// ── Die Demowelt der Teststufe aufsetzen (v0.486) ───────────────────────────
//
// Anlass: Das Zurücksetzen der Teststufe braucht man nicht einmal, sondern vor
// jedem Testdurchgang. Über die Railway-CLI oder ein vorübergehend verändertes
// Start-Kommando ist das jedes Mal eine kleine Bastelei.
//
// Drei Sicherungen, und jede davon ist nötig, weil diese Route Daten löscht:
//
//   1. Sie läuft nur, wenn CM_STUFE auf „teststufe" steht. Auf der Produktion
//      wirft `nurAufDerTeststufe` und es passiert nichts.
//   2. Nur für ein Verwaltungskonto.
//   3. Sie fasst ausschliesslich an, was sie selbst angelegt hat: Mandate mit
//      dem Vorsatz „DEMO_" und Konten auf der Domäne @demo.capitalmatch.invalid.
//      Alles andere bleibt unberührt, auch auf der Teststufe.
router.post('/teststufe/demowelt', ...isAdmin, darfMandateLoeschen, wrap(async (req, res) => {
  const stufen = require('../utils/stufe');
  if (!stufen.istTeststufe()) {
    return res.status(403).json({
      success: false,
      error: `Die Demowelt gibt es nur auf der Teststufe. Diese Stufe ist „${stufen.stufe()}".`,
    });
  }
  const demowelt = require('../scripts/demowelt');
  const bericht = await demowelt.aufsetzen({
    db,
    zuruecksetzen: req.body.zuruecksetzen !== false,   // Standard: frisch aufsetzen
    leise: false,
  });
  db.auditLog(req.user.id, 'TESTSTUFE_DEMOWELT', 'tenant', 1,
    `Demowelt aufgesetzt: ${bericht.mandate.length} Mandate`, req.ip);
  res.json({ success: true, data: bericht });
}));

// Was ist für diesen Nutzer offen? (v0.481)
//
// Der Chat fragt das, bevor er einen Knopf anbietet. Vorher hat der Chat das
// Mandat aus der Unterhaltung erraten, nämlich das zuletzt genannte, und damit
// das falsche freigegeben. Hier steht, was es wirklich gibt, Mandat für Mandat,
// mit Stand und Hindernis.
router.get('/users/:userId/datenraum-offen', ...isAdmin, wrap(async (req, res) => {
  const buyer = await db.get('SELECT id FROM users WHERE id = ?', [req.params.userId]);
  if (!buyer) return res.status(404).json({ success: false, error: 'Nutzer nicht gefunden' });
  const eintraege = await require('../utils/datenraumFreigabe').offenFuer(buyer.id, db);
  res.json({ success: true, data: eintraege });
}));

// Datenraum eines benannten Mandats für einen benannten Nutzer freigeben
// (z. B. aus dem Chat). Die Regel steht in utils/datenraumFreigabe.js und ist
// dieselbe wie bei der Mandatsroute: ohne Unterschrift keine Freigabe, einzige
// Ausnahme sind Startup-Finanzierungen.
router.post('/projects/:projectId/interests/:userId/approve-nda', ...isAdmin, darfMandatePflegen, amMandat('projectId'), wrap(async (req, res) => {
  const buyer = await db.get('SELECT id, email, first_name FROM users WHERE id = ?', [req.params.userId]);
  if (!buyer) return res.status(404).json({ success: false, error: 'Nutzer nicht gefunden' });

  const { setStage } = require('../middleware/gates');
  const r = await require('../utils/datenraumFreigabe').freigeben({
    userId: buyer.id, projectId: Number(req.params.projectId),
    actorId: req.user.id, ip: req.ip, db, setStage,
  });
  if (!r.ok) return res.status(400).json({ success: false, error: r.grund });

  require('../utils/xp').award(buyer.id, 'DATAROOM_GRANTED', { refType: 'project', refId: r.project_id }).catch(() => {});
  require('../utils/email').sendProcessUpdateEmail({
    to: buyer.email, firstName: buyer.first_name,
    title: `Datenraum freigeschaltet: ${r.codename}`,
    message: `Ihr Zugang für das Mandat <strong>${r.codename}</strong> wurde freigegeben. Sie haben ab sofort Zugriff auf den Datenraum.`,
    ctaLabel: 'Zum Datenraum', ctaPath: `/projekte/${r.project_id}`,
    meta: { type: 'process', projectId: r.project_id, userId: buyer.id, actorId: req.user.id },
  }).catch(() => {});
  res.json({ success: true, data: { stage: 'dataroom_granted', nda: !!r.nda, codename: r.codename } });
}));

// Datenraum-Zugang wieder entziehen (Rechte löschen, Stage zurücksetzen)
// ─────────────────────────────────────────────────────────────────────────────
// Alles entziehen, nicht nur den Datenraum (v0.526)
//
// Anlass, wörtlich: „Sie soll auch nicht auf das Exposé zugreifen können."
//
// Der Entzug des Datenraums setzt die Stufe auf „NDA unterschrieben" zurück,
// und genau dort hängt das Schloss für das Exposé und das Q&A. Wer den
// Datenraum entzieht, nimmt also weniger weg, als er glaubt: Die Unterlage,
// die das Unternehmen beim Namen nennt, bleibt offen.
//
// Das war keine Panne, sondern die Folge einer Stufenleiter, auf der man nur
// eine Sprosse hinuntersteigt. Für den Fall, dass jemand gar nichts mehr sehen
// soll, braucht es den Weg ganz nach unten, und der heisst „rejected": der
// einzige Zustand, bei dem jedes Schloss zufällt.
//
// Der öffentliche Teaser bleibt sichtbar. Er steht auch ohne Anmeldung auf dem
// Marktplatz, und ihn hier auszublenden wäre eine Sperre, die nichts schützt.
// ─────────────────────────────────────────────────────────────────────────────
router.post('/projects/:projectId/interests/:userId/revoke-all', ...isAdmin, darfMandatePflegen, amMandat('projectId'), wrap(async (req, res) => {
  const pid = req.params.projectId; const uid = req.params.userId;
  const grund = String(req.body.grund || '').trim();
  if (grund.length < 5) {
    return res.status(400).json({
      success: false, code: 'GRUND_FEHLT',
      error: 'Ein vollständiger Entzug braucht eine Begründung in wenigen Worten. '
        + 'Sie steht im Protokoll und erklärt in einem halben Jahr, warum hier jemand aussen vor ist.',
    });
  }

  const vorher = await db.get('SELECT stage FROM interests WHERE project_id = ? AND buyer_id = ? LIMIT 1',
    [pid, uid]).catch(() => null);
  if (!vorher) return res.status(404).json({ success: false, error: 'Zu dieser Person gibt es an diesem Mandat keinen Vorgang.' });

  await db.run(
    "DELETE FROM permissions WHERE project_id = ? AND user_id = ? AND resource IN ('dataroom','qa','im','details')",
    [pid, uid]).catch(() => {});
  const { setStage } = require('../middleware/gates');
  await setStage(uid, pid, 'rejected', req.user.id, req.ip);

  const nutzer = await db.get('SELECT email FROM users WHERE id = ?', [uid]).catch(() => null);
  db.auditLog(req.user.id, 'ZUGANG_VOLLSTAENDIG_ENTZOGEN', 'project', pid,
    `Alles entzogen für ${(nutzer && nutzer.email) || `Nutzer ${uid}`} (vorher „${vorher.stage}"). Begründung: ${grund}`,
    req.ip);
  require('../sync/phalanxpool').merkeStand({ userId: Number(uid) }).catch(() => {});

  res.json({ success: true, data: {
    stage: 'rejected', vorher: vorher.stage,
    hinweis: 'Exposé, Detailangaben, Datenraum und Q&A sind geschlossen. Der öffentliche Teaser '
      + 'bleibt sichtbar, er steht auch ohne Anmeldung auf dem Marktplatz. Benachrichtigt wurde niemand.',
  } });
}));

router.post('/projects/:projectId/interests/:userId/revoke-dataroom', ...isAdmin, darfMandatePflegen, amMandat('projectId'), wrap(async (req, res) => {
  const pid = req.params.projectId; const uid = req.params.userId;

  // Zuerst feststellen, ob es überhaupt etwas zu entziehen gibt. Ohne diese
  // Frage meldet die Route auch dann Erfolg, wenn sie nichts getan hat, und
  // der Nutzer sieht eine Bestätigung, die nichts bestätigt (v0.440).
  const rechte = await db.all(
    `SELECT resource FROM permissions WHERE project_id = ? AND user_id = ? AND resource IN ('dataroom','qa')`,
    [pid, uid]).catch(() => []);
  const akte = await db.get('SELECT stage FROM interests WHERE project_id = ? AND buyer_id = ? LIMIT 1', [pid, uid]).catch(() => null);
  const warOffen = rechte.length > 0 || (akte && ['dataroom_granted', 'loi'].includes(akte.stage));

  await db.run(`DELETE FROM permissions WHERE project_id = ? AND user_id = ? AND resource IN ('dataroom','qa')`, [pid, uid]);
  // Zurück auf NDA-unterschrieben, wenn eine NDA vorliegt, sonst auf angefragt.
  const nda = await db.get(`SELECT id FROM nda_requests WHERE project_id = ? AND user_id = ? AND (signed_at IS NOT NULL OR status IN ('signed','approved')) LIMIT 1`, [pid, uid]).catch(() => null);
  await db.run(`UPDATE interests SET stage = ?, updated_at = now() WHERE project_id = ? AND buyer_id = ?`, [nda ? 'nda_signed' : 'requested', pid, uid]);
  db.auditLog(req.user.id, 'DATAROOM_REVOKED_DIRECT', 'project', pid,
    warOffen ? `Datenraum-Zugang entzogen (Nutzer ${uid})` : `Entzug ohne Wirkung, es bestand kein Zugang (Nutzer ${uid})`, req.ip);
  res.json({ success: true, data: {
    stage: nda ? 'nda_signed' : 'requested',
    entzogen: warOffen,
    hinweis: warOffen ? null : 'Für diesen Nutzer bestand kein Datenraum-Zugang. Es wurde nichts verändert.',
  } });
}));

// ── Kontaktoffenlegung je Mandat (v0.468) ───────────────────────────────────
// Wer steht sich hier gegenüber, was ist freigegeben, und was fehlt noch?
// Die Liste nennt bewusst auch die Fälle, die NICHT freigegeben werden dürfen,
// mit dem Grund. Ein ausgegrauter Knopf ohne Begründung erzeugt nur Rückfragen.
router.get('/projects/:projectId/kontakt-freigaben', ...isAdmin, wrap(async (req, res) => {
  const kf = require('../utils/kontaktFreigabe');
  const pid = Number(req.params.projectId);
  const projekt = await db.get('SELECT id, codename, created_by, mandate_type, status FROM projects WHERE id = ?', [pid]);
  if (!projekt) return res.status(404).json({ success: false, error: 'Mandat nicht gefunden' });

  const interessenten = await db.all(`
    SELECT DISTINCT u.id, u.first_name, u.last_name, u.company, u.email
      FROM users u
     WHERE u.id IN (SELECT buyer_id FROM interests WHERE project_id = ?)
        OR u.id IN (SELECT user_id FROM nda_requests WHERE project_id = ?)`, [pid, pid]).catch(() => []);

  const gegenseite = projekt.created_by;
  const zeilen = [];
  for (const i of interessenten) {
    if (!gegenseite || i.id === gegenseite) continue;
    const v = await kf.voraussetzungen(pid, i.id);
    zeilen.push({
      interessent_id: i.id,
      name: [i.first_name, i.last_name].filter(Boolean).join(' '),
      company: i.company || null,
      nda_status: v.nda_status,
      freigegeben: await kf.istFrei(pid, i.id, gegenseite),
      darf_freigegeben_werden: v.erfuellt,
      fehlend: v.fehlend,
    });
  }
  res.json({ success: true, data: { codename: projekt.codename, gegenseite_user_id: gegenseite, zeilen } });
}));

router.post('/projects/:projectId/kontakt-freigaben', ...isAdmin, darfMandatePflegen, amMandat('projectId'), wrap(async (req, res) => {
  const kf = require('../utils/kontaktFreigabe');
  const pid = Number(req.params.projectId);
  const interessentId = Number(req.body.interessent_id);
  if (!interessentId) return res.status(400).json({ success: false, error: 'interessent_id fehlt' });
  const projekt = await db.get('SELECT id, created_by, codename FROM projects WHERE id = ?', [pid]);
  if (!projekt) return res.status(404).json({ success: false, error: 'Mandat nicht gefunden' });
  if (!projekt.created_by) {
    return res.status(400).json({ success: false, error: 'Das Mandat hat keine hinterlegte Gegenseite. Bitte zuerst den Verkäufer am Mandat eintragen.' });
  }
  const r = await kf.freigeben({
    projectId: pid, interessentId, gegenseiteId: projekt.created_by,
    actorId: req.user.id, grund: req.body.grund || null, ip: req.ip,
  });
  if (!r.ok) {
    return res.status(400).json({ success: false, error: `Die Kontaktdaten dürfen noch nicht offengelegt werden: ${r.fehlend.join(' ')}` });
  }
  res.json({ success: true, data: { freigegeben: true } });
}));

router.delete('/projects/:projectId/kontakt-freigaben/:interessentId', ...isAdmin, darfMandatePflegen, amMandat('projectId'), wrap(async (req, res) => {
  const kf = require('../utils/kontaktFreigabe');
  const pid = Number(req.params.projectId);
  const projekt = await db.get('SELECT id, created_by FROM projects WHERE id = ?', [pid]);
  if (!projekt) return res.status(404).json({ success: false, error: 'Mandat nicht gefunden' });
  const r = await kf.widerrufen({
    projectId: pid, aId: Number(req.params.interessentId), bId: projekt.created_by,
    actorId: req.user.id, ip: req.ip,
  });
  res.json({ success: true, data: { widerrufen: r.ok, hinweis: r.hinweis || null } });
}));

router.put('/ndas/:id/approve', ...isAdmin, darfMandatePflegen, amMandat(mandatAusNda), wrap(async (req, res) => {
  const nda = await db.get('SELECT * FROM nda_requests WHERE id = ?', [req.params.id]);
  if (!nda) return res.status(404).json({ success: false, error: 'NDA nicht gefunden' });
  // Datenraum-Freigabe setzt eine Unterschrift voraus. Ausnahme: Startup-
  // Finanzierungen, bei denen institutionelle Investoren regelmäßig kein NDA
  // zeichnen und eine ausdrückliche Freigabe die Unterschrift ersetzt.
  // v0.481: Die Regel steht in utils/datenraumFreigabe.js, damit der Weg über
  // den Chat nicht lockerer entscheidet als dieser hier. Vorher gab es sie
  // zweimal, und die zweite Fassung liess ohne Unterschrift frei.
  const frei = await require('../utils/datenraumFreigabe').freigeben({
    userId: nda.user_id, projectId: nda.project_id,
    actorId: req.user.id, ip: req.ip, db, setStage,
  });
  if (!frei.ok) return res.status(400).json({ success: false, error: frei.grund });
  // Sprint 17: XP für Datenraum-Freigabe
  require('../utils/xp').award(nda.user_id, 'DATAROOM_GRANTED', { refType: 'project', refId: nda.project_id }).catch(() => {});
  // Investor informieren: Vollzugriff freigeschaltet
  {
    const buyer = await db.get('SELECT email, first_name FROM users WHERE id = ?', [nda.user_id]);
    const proj = await db.get('SELECT codename FROM projects WHERE id = ?', [nda.project_id]);
    if (buyer) {
      const { sendProcessUpdateEmail } = require('../utils/email');
      sendProcessUpdateEmail({
        to: buyer.email, firstName: buyer.first_name,
        title: `Datenraum freigeschaltet: ${proj ? proj.codename : 'Mandat'}`,
        message: `Ihr Zugang für das Mandat <strong>${proj ? proj.codename : ''}</strong> wurde vollständig freigegeben. Sie haben ab sofort Zugriff auf alle Detailinformationen und den Datenraum.`,
        ctaLabel: 'Zum Mandat', ctaPath: `/projekte/${nda.project_id}`,
      }).catch(() => {});
    }
  }
  res.json({ success: true, data: { message: 'NDA freigegeben' } });
}));

router.put('/ndas/:id/reject', ...isAdmin, darfMandatePflegen, amMandat(mandatAusNda), wrap(async (req, res) => {
  const nda = await db.get('SELECT * FROM nda_requests WHERE id = ?', [req.params.id]);
  if (!nda) return res.status(404).json({ success: false, error: 'NDA nicht gefunden' });
  await db.run(`UPDATE nda_requests SET status='rejected', rejected_at=now() WHERE id=?`, [req.params.id]);
  // Zustandsautomat: Interesse ablehnen (terminal)
  await setStage(nda.user_id, nda.project_id, 'rejected', req.user.id, req.ip);
  db.auditLog(req.user.id, 'NDA_REJECTED', 'nda_request', nda.id, null, req.ip);
  // Investor informieren
  {
    const buyer = await db.get('SELECT email, first_name FROM users WHERE id = ?', [nda.user_id]);
    const proj = await db.get('SELECT codename FROM projects WHERE id = ?', [nda.project_id]);
    if (buyer) {
      const { sendProcessUpdateEmail } = require('../utils/email');
      sendProcessUpdateEmail({
        to: buyer.email, firstName: buyer.first_name,
        title: `Rückmeldung zu Ihrer Anfrage: ${proj ? proj.codename : 'Mandat'}`,
        message: `Ihre Interessensbekundung für das Mandat <strong>${proj ? proj.codename : ''}</strong> konnte leider nicht freigegeben werden. Bei Rückfragen wenden Sie sich gern an unser Team.`,
      }).catch(() => {});
    }
  }
  res.json({ success: true, data: { message: 'NDA abgelehnt' } });
}));

// Interessent für ein Mandat stummschalten: Zugang bleibt, Benachrichtigungen
// zu diesem Mandat gehen nicht mehr an ihn hinaus. Für Fälle, in denen jemand
// ausdrücklich darum bittet.
router.put('/interests/:projectId/:userId/stumm', ...isAdmin, darfMandatePflegen, amMandat('projectId'), wrap(async (req, res) => {
  const projectId = parseInt(req.params.projectId, 10);
  const userId = parseInt(req.params.userId, 10);
  const stumm = (req.body || {}).stumm !== false;
  const vorhanden = await db.get('SELECT id FROM interests WHERE project_id = ? AND buyer_id = ?', [projectId, userId]);
  if (!vorhanden) return res.status(404).json({ success: false, error: 'Interessent für dieses Mandat nicht gefunden.' });
  await db.run('UPDATE interests SET notifications_muted = ? WHERE project_id = ? AND buyer_id = ?',
    [stumm ? 1 : 0, projectId, userId]);
  // Offene, noch nicht versendete Sammelmeldungen gleich mit abräumen.
  if (stumm) {
    await db.run("UPDATE doc_notify_queue SET sent_at = now() WHERE user_id = ? AND project_id = ? AND sent_at IS NULL",
      [userId, projectId]).catch(() => {});
  }
  db.auditLog(req.user.id, stumm ? 'INTEREST_MUTED' : 'INTEREST_UNMUTED', 'project', projectId, `Nutzer ${userId}`, req.ip);
  res.json({ success: true, data: { stumm } });
}));

// Erinnerung an eine ausstehende NDA-Unterschrift von Hand auslösen.
router.put('/ndas/:id/erinnern', ...isAdmin, darfMandatePflegen, amMandat(mandatAusNda), wrap(async (req, res) => {
  const r = await require('../utils/ndaReminders').erinnereEinzeln(parseInt(req.params.id, 10), {
    actorId: req.user.id, ip: req.ip, force: (req.body || {}).force === true,
  });
  if (!r.ok) return res.status(400).json({ success: false, error: r.error });
  res.json({ success: true, data: { message: 'Erinnerung versendet' } });
}));

// Altfälle: Ein NDA wurde ohne Unterschrift direkt freigegeben. Diese Route
// fordert die Unterschrift nachträglich an: Status zurück auf 'sent', damit der
// Käufer online (§10) zeichnen kann. Der bereits gewährte Zugriff (Stage) bleibt
// unangetastet; das Nachsignieren stuft ihn nicht zurück (siehe ndas.js).
router.put('/ndas/:id/request-signature', ...isAdmin, darfMandatePflegen, amMandat(mandatAusNda), wrap(async (req, res) => {
  const nda = await db.get('SELECT * FROM nda_requests WHERE id = ?', [req.params.id]);
  if (!nda) return res.status(404).json({ success: false, error: 'NDA nicht gefunden' });
  if (nda.online_consent_at) {
    return res.status(400).json({ success: false, error: 'Dieser NDA ist bereits unterschrieben.' });
  }
  const proj = await db.get('SELECT id, codename, mandate_type FROM projects WHERE id = ?', [nda.project_id]);
  if (proj && proj.mandate_type === 'fundraising') {
    return res.status(400).json({ success: false, error: 'Bei Startup-Finanzierungen ist keine NDA-Unterschrift vorgesehen.' });
  }
  await db.run(`UPDATE nda_requests SET status='sent', sent_at=now() WHERE id=?`, [req.params.id]);
  db.auditLog(req.user.id, 'NDA_SIGNATURE_REQUESTED', 'nda_request', nda.id, 'Nachträgliche Unterschrift angefordert', req.ip);
  const buyer = await db.get('SELECT email, first_name, last_name FROM users WHERE id = ?', [nda.user_id]);
  if (buyer) {
    const { sendProcessUpdateEmail } = require('../utils/email');
    sendProcessUpdateEmail({
      to: buyer.email, firstName: buyer.first_name, person: buyer,
      title: `Unterschrift erforderlich: ${proj ? proj.codename : 'Mandat'}`,
      message: `Für das Mandat <strong>${proj ? proj.codename : ''}</strong> fehlt noch Ihre Unterschrift. Bitte zeichnen Sie die Vertraulichkeitsvereinbarung jetzt online. Ihr bestehender Zugang bleibt unverändert.`,
      ctaLabel: 'NDA jetzt unterzeichnen', ctaPath: `/projekte/${nda.project_id}`,
    }).catch(() => {});
  }
  res.json({ success: true, data: { message: 'Unterschrift angefordert' } });
}));

// ── Phalanx-OS-Anbindung (Datenpool) ──────────────────────────────────────
const phalanxPool = require('../sync/phalanxpool');

// ── Werbeeinträge in der Nutzerliste (v0.554) ──────────────────────────────
//
// Anlass: „zahlreiche neue Registrierungen, einige wenige echt, ganz viele
// leider ein Scammer." Von Hand sind das Dutzende Klicks, und beim dreissigsten
// klickt man den falschen.
//
// Gesucht wird nach denselben Mustern, die die Anmeldung seit v0.554 abweist.
// Entfernt wird nur, was nie etwas getan hat: kein Mandat, keine Unterschrift,
// keine Anfrage. Wer irgendwo im Prozess auftaucht, bleibt stehen und wird
// gemeldet, auch wenn der Name nach Werbung aussieht.
router.get('/werbekonten', ...isAdmin, wrap(async (req, res) => {
  const { pruefe } = require('../utils/spamkonten');
  const konten = await db.all(`
    SELECT u.id, u.first_name, u.last_name, u.email, u.company, u.position, u.role,
           u.is_active, u.created_at, u.signup_source,
           (SELECT COUNT(*)::int FROM nda_requests n WHERE n.user_id = u.id) AS ndas,
           (SELECT COUNT(*)::int FROM project_members m WHERE m.user_id = u.id) AS mandate,
           (SELECT COUNT(*)::int FROM crm_contacts k WHERE k.user_id = u.id) AS kontakte,
           (SELECT COUNT(*)::int FROM messages m WHERE m.sender_id = u.id) AS nachrichten
      FROM users u
     WHERE u.role NOT IN ('super_admin', 'tenant_owner', 'advisor', 'assistant', 'analyst')
     ORDER BY u.created_at DESC NULLS LAST
     LIMIT 1000`).catch(() => []);

  const funde = [];
  for (const k of konten || []) {
    const urteil = pruefe(k);
    if (!urteil.werbung) continue;
    const spuren = Number(k.ndas || 0) + Number(k.mandate || 0) + Number(k.kontakte || 0) + Number(k.nachrichten || 0);
    funde.push({
      id: k.id,
      name: `${k.first_name || ''} ${k.last_name || ''}`.trim(),
      email: k.email,
      company: k.company || null,
      angelegt: k.created_at,
      herkunft: k.signup_source || null,
      gruende: urteil.gruende,
      spuren,
      entfernbar: spuren === 0,
    });
  }
  res.json({ success: true, data: { funde, geprueft: (konten || []).length } });
}));

// Entfernen, und zwar nur, was der Bericht als entfernbar ausgewiesen hat.
// Die Prüfung läuft hier noch einmal: Eine Liste von Kennungen aus dem Browser
// ist kein Freibrief.
router.post('/werbekonten/entfernen', ...isAdmin, wrap(async (req, res) => {
  const { pruefe } = require('../utils/spamkonten');
  const ids = Array.isArray(req.body.ids) ? req.body.ids.map(Number).filter(Boolean).slice(0, 500) : [];
  if (!ids.length) return res.status(400).json({ success: false, error: 'Bitte mindestens ein Konto auswählen.' });

  const entfernt = []; const behalten = [];
  for (const id of ids) {
    // eslint-disable-next-line no-await-in-loop
    const k = await db.get(`
      SELECT u.*,
             (SELECT COUNT(*)::int FROM nda_requests n WHERE n.user_id = u.id) AS ndas,
             (SELECT COUNT(*)::int FROM project_members m WHERE m.user_id = u.id) AS mandate,
             (SELECT COUNT(*)::int FROM crm_contacts c WHERE c.user_id = u.id) AS kontakte,
             (SELECT COUNT(*)::int FROM messages m WHERE m.sender_id = u.id) AS nachrichten
        FROM users u WHERE u.id = ?`, [id]).catch(() => null);
    if (!k) { behalten.push({ id, grund: 'nicht gefunden' }); continue; }
    if (['super_admin', 'tenant_owner', 'advisor', 'assistant', 'analyst'].includes(k.role)) {
      behalten.push({ id, grund: 'Konto des Hauses' }); continue;
    }
    if (!pruefe(k).werbung) { behalten.push({ id, grund: 'sieht nicht nach Werbung aus' }); continue; }
    const spuren = Number(k.ndas || 0) + Number(k.mandate || 0) + Number(k.kontakte || 0) + Number(k.nachrichten || 0);
    if (spuren > 0) { behalten.push({ id, grund: 'hat Spuren im Prozess' }); continue; }

    // eslint-disable-next-line no-await-in-loop
    await db.run('DELETE FROM users WHERE id = ?', [id]);
    entfernt.push({ id, email: k.email });
    db.auditLog(req.user.id, 'WERBEKONTO_ENTFERNT', 'user', id,
      `${k.email}: ${pruefe(k).gruende.join('; ')}`, req.ip);
  }
  res.json({ success: true, data: { entfernt: entfernt.length, behalten, namen: entfernt.map((e) => e.email) } });
}));

router.get('/phalanx/status', ...isAdmin, wrap(async (req, res) => {
  res.json({ success: true, data: await phalanxPool.status() });
}));

router.get('/phalanx/ping', ...isAdmin, wrap(async (req, res) => {
  res.json({ success: true, data: await phalanxPool.ping() });
}));

// v0.548: Wo steckt diese Person? Liest nur und beantwortet die Frage, an
// welcher der beiden Seiten es liegt.
router.get('/phalanx/suche', ...isAdmin, wrap(async (req, res) => {
  const d = await phalanxPool.suchePerson(req.query.q || '');
  if (d.fehler) return res.status(400).json({ success: false, error: d.fehler });
  db.auditLog(req.user.id, 'PHALANX_SUCHE', 'system', null, String(req.query.q || '').slice(0, 80), req.ip);
  res.json({ success: true, data: d });
}));

router.post('/phalanx/sync', ...isAdmin, darfCrmPflegen, wrap(async (req, res) => {
  if (!phalanxPool.isConfigured()) return res.status(503).json({ success: false, error: 'Phalanx OS ist nicht konfiguriert.' });
  // voll=true liest den ganzen Pool, nicht nur das seit dem letzten Lauf Geänderte.
  const voll = req.body && (req.body.voll === true || req.body.voll === 'true');
  const stats = await phalanxPool.syncNow(voll ? 'manual-voll' : 'manual', { voll });
  db.auditLog(req.user.id, 'PHALANX_SYNC_MANUAL', 'system', null, JSON.stringify(stats), req.ip);
  res.json({ success: true, data: stats });
}));

/**
 * Der Nachlauf für den Bestand (v0.537).
 *
 * Zwei Wege, und der Trockenlauf ist der erste. Er schreibt nichts und nennt
 * die vier Zahlen, an denen sich entscheidet, ob die Schwelle richtig sitzt.
 * Erst danach meldet der Nachlauf, in Rationen, abbrechbar und wiederholbar.
 *
 * Gesendet wird auch hier nicht: Der Lauf legt in den Ausgangskorb, geleert
 * wird der wie immer. Ein Weg nach oben, nicht zwei.
 */
router.get('/phalanx/nachlauf', ...isAdmin, wrap(async (req, res) => {
  res.json({ success: true, data: {
    zahlen: await phalanxPool.nachlaufZahlen(),
    protokoll: await phalanxPool.nachlaufProtokoll(12),
  } });
}));

router.post('/phalanx/nachlauf', ...isAdmin, darfCrmPflegen, wrap(async (req, res) => {
  const trocken = !(req.body && (req.body.trocken === false || req.body.trocken === 'false'));
  const ration = Number(req.body && req.body.ration) || 200;
  // Auch ohne Zugangsdaten darf der Lauf vormerken. Genau dafür gibt es den
  // Ausgangskorb: Er überbrückt, dass die Gegenstelle gerade nicht da ist. Der
  // Hinweis darauf geht mit, damit niemand auf eine Zustellung wartet, die
  // noch nicht stattfinden kann.
  const r = await phalanxPool.nachlauf({ trocken, ration, wer: req.user.id });
  res.json({ success: true, data: {
    ...r,
    konfiguriert: phalanxPool.isConfigured(),
    hinweis: phalanxPool.isConfigured() ? null
      : 'Phalanx OS ist hier nicht konfiguriert. Die Meldungen liegen im Ausgangskorb und gehen hinaus, sobald die Verbindung steht.',
    protokoll: await phalanxPool.nachlaufProtokoll(12),
  } });
}));

router.get('/phalanx/reviews', ...isAdmin, wrap(async (req, res) => {
  const rows = await db.all(
    `SELECT id, pool_contact_id, display_name, email, linkedin_url, reason, created_at
       FROM phalanx_pool_review WHERE resolved_at IS NULL ORDER BY created_at DESC LIMIT 200`
  ).catch(() => []);
  res.json({ success: true, data: rows });
}));

router.post('/phalanx/reviews/:id/resolve', ...isAdmin, darfCrmPflegen, wrap(async (req, res) => {
  await db.run(`UPDATE phalanx_pool_review SET resolved_at = now(), resolved_by = ? WHERE id = ?`, [req.user.id, req.params.id]).catch(() => {});
  res.json({ success: true, data: { message: 'Erledigt' } });
}));

// ── Sprint 13: Rollen & Rechte ────────────────────────────────────────────
// Die Matrix liegt bewusst im Code (middleware/permissions.js) und nicht in der
// Datenbank: Sie ist Teil des Audits und soll nicht still per SQL änderbar sein.
router.get('/roles', ...isAdmin, wrap(async (req, res) => {
  const rows = await db.all('SELECT * FROM roles ORDER BY sort, label').catch(() => []);
  const counts = await db.all('SELECT role, COUNT(*)::int AS n FROM users GROUP BY role').catch(() => []);

  const source = rows.length ? rows : perms.STAFF_ROLES.map(k => ({
    key: k, label: ROLE_LABELS[k], is_system: 1, is_staff: 1, sort: 100,
    permissions_json: JSON.stringify(perms.permissionsFor(k)),
  }));

  const roles = source.map(r => {
    let p = [];
    try { p = JSON.parse(r.permissions_json || '[]'); } catch { p = []; }
    if (r.key === 'super_admin') p = perms.ALL_PERMISSIONS;   // Anker: immer alles
    return {
      id: r.id, key: r.key, label: r.label, description: r.description,
      is_system: r.is_system === 1, is_staff: r.is_staff === 1,
      permissions: p,
      users: (counts.find(c => c.role === r.key) || {}).n || 0,
    };
  });

  res.json({
    success: true,
    data: {
      roles,
      permissions: Object.entries(PERMISSION_LABELS).map(([key, label]) => ({ key, label })),
      my_role: req.user.role,
      my_permissions: perms.permissionsFor(req.user.role),
      can_edit: can(req.user, 'users.manage'),
    },
  });
}));

// Rechte einer Rolle setzen (Häkchen im Admin). Nur Rechte aus dem Katalog,
// super_admin bleibt unantastbar, jede Änderung landet im Audit-Trail.
router.put('/roles/:key', ...isAdmin, canManageUsers, wrap(async (req, res) => {
  const key = req.params.key;
  if (key === 'super_admin') {
    return res.status(403).json({ success: false, error: 'Der Administrator behält immer alle Rechte, das ist der Sicherheitsanker.' });
  }
  const role = await db.get('SELECT * FROM roles WHERE key = ?', [key]);
  if (!role) return res.status(404).json({ success: false, error: 'Rolle nicht gefunden' });

  const wanted = Array.isArray(req.body.permissions) ? req.body.permissions : null;
  if (wanted) {
    const unknown = wanted.filter(p => !perms.ALL_PERMISSIONS.includes(p));
    if (unknown.length) return res.status(400).json({ success: false, error: `Unbekannte Rechte: ${unknown.join(', ')}` });
  }
  const clean = wanted ? wanted.filter(p => perms.ALL_PERMISSIONS.includes(p)) : null;

  let before = [];
  try { before = JSON.parse(role.permissions_json || '[]'); } catch { /* leer */ }

  await db.run(`
    UPDATE roles SET
      label = COALESCE(?, label), description = COALESCE(?, description),
      permissions_json = COALESCE(?, permissions_json),
      is_staff = COALESCE(?, is_staff),
      updated_by = ?, updated_at = now()
    WHERE key = ?`,
    [req.body.label || null, req.body.description || null,
     clean ? JSON.stringify(clean) : null,
     req.body.is_staff === undefined ? null : (req.body.is_staff ? 1 : 0),
     req.user.id, key]);

  await perms.reloadRoles();

  if (clean) {
    const added = clean.filter(p => !before.includes(p));
    const removed = before.filter(p => !clean.includes(p));
    db.auditLog(req.user.id, 'ROLE_PERMISSIONS_CHANGED', 'role', role.id,
      `${key}: ${added.length ? '+' + added.join(', ') : ''}${added.length && removed.length ? ' · ' : ''}${removed.length ? '-' + removed.join(', ') : ''}`.trim() || `${key}: unverändert`,
      req.ip);
  }
  res.json({ success: true, data: { message: 'Rolle gespeichert' } });
}));

// Eigene Rolle anlegen: auf Basis der bekannten Rechte
router.post('/roles', ...isAdmin, canManageUsers, wrap(async (req, res) => {
  const label = String(req.body.label || '').trim();
  if (!label) return res.status(400).json({ success: false, error: 'Bitte einen Namen für die Rolle angeben.' });

  const key = 'custom_' + label.toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24);
  const exists = await db.get('SELECT id FROM roles WHERE key = ?', [key]);
  if (exists) return res.status(409).json({ success: false, error: 'Eine Rolle mit diesem Namen gibt es bereits.' });

  const wanted = Array.isArray(req.body.permissions) ? req.body.permissions : [];
  const clean = wanted.filter(p => perms.ALL_PERMISSIONS.includes(p));

  const id = await db.insert(`
    INSERT INTO roles (tenant_id, key, label, description, permissions_json, is_system, is_staff, sort, updated_by)
    VALUES (?, ?, ?, ?, ?, 0, ?, 200, ?)`,
    [req.tenantId || 1, key, label, req.body.description || null, JSON.stringify(clean),
     req.body.is_staff === false ? 0 : 1, req.user.id]);
  await perms.reloadRoles();
  db.auditLog(req.user.id, 'ROLE_CREATED', 'role', id, `${label} (${key}) mit ${clean.length} Recht(en)`, req.ip);
  res.status(201).json({ success: true, data: { id, key } });
}));

// Eigene Rolle löschen: Systemrollen bleiben, und niemand darf in der Luft hängen
router.delete('/roles/:key', ...isAdmin, canManageUsers, wrap(async (req, res) => {
  const role = await db.get('SELECT * FROM roles WHERE key = ?', [req.params.key]);
  if (!role) return res.status(404).json({ success: false, error: 'Rolle nicht gefunden' });
  if (role.is_system === 1) {
    return res.status(403).json({ success: false, error: 'Systemrollen können geändert, aber nicht gelöscht werden.' });
  }
  const inUse = await db.get('SELECT COUNT(*)::int AS n FROM users WHERE role = ?', [req.params.key]);
  if (inUse && inUse.n > 0) {
    return res.status(409).json({ success: false, error: `Die Rolle ist noch ${inUse.n} Nutzer(n) zugewiesen. Bitte zuerst umhängen.` });
  }
  await db.run('DELETE FROM roles WHERE key = ?', [req.params.key]);
  await perms.reloadRoles();
  db.auditLog(req.user.id, 'ROLE_DELETED', 'role', role.id, role.label, req.ip);
  res.json({ success: true, data: { message: 'Rolle gelöscht' } });
}));

// Rolle eines Nutzers ändern: gegen die Rollen-Tabelle validiert, niemals die eigene.
router.put('/users/:id/role', ...isAdmin, canManageUsers, wrap(async (req, res) => {
  const role = String(req.body.role || '');
  const known = await db.get('SELECT key FROM roles WHERE key = ?', [role]).catch(() => null);
  const fallback = [...perms.STAFF_ROLES, 'buyer', 'seller'];
  if (!known && !fallback.includes(role)) return res.status(400).json({ success: false, error: 'Unbekannte Rolle' });
  if (Number(req.params.id) === req.user.id) {
    return res.status(403).json({ success: false, error: 'Die eigene Rolle kann nicht geändert werden.' });
  }
  const target = await db.get('SELECT id, email, role FROM users WHERE id = ?', [req.params.id]);
  if (!target) return res.status(404).json({ success: false, error: 'Nutzer nicht gefunden' });
  if (target.role === 'super_admin' && req.user.role !== 'super_admin') {
    return res.status(403).json({ success: false, error: 'Ein Administrator kann nur von einem Administrator geändert werden.' });
  }
  if (role === 'super_admin' && req.user.role !== 'super_admin') {
    return res.status(403).json({ success: false, error: 'Nur ein Administrator kann Administratorrechte vergeben.' });
  }
  await db.run('UPDATE users SET role = ? WHERE id = ?', [role, req.params.id]);

  // ── Was vom alten Leben übrig bleibt (v0.464) ───────────────────────────
  //
  // Anlass: Ein Verkäufer war versehentlich als Käufer angelegt. Die Rolle
  // umzustellen genügt nicht, denn am Konto hängen Dinge, die nur für Käufer
  // einen Sinn haben: Käufertyp, Suchprofil, Interessentenakten.
  //
  // Gelöscht wird davon nur, was ohne Rolle sinnlos UND inhaltsleer ist. Der
  // Käufertyp fällt weg, weil ein Verkäufer keinen hat und er sonst in jeder
  // Liste falsch mitläuft. Das Suchprofil und die Interessentenakten bleiben
  // stehen und werden gemeldet: Dahinter stecken Angaben und Vorgänge, und
  // was ein Mensch eingetragen hat, löscht keine Rollenumstellung nebenbei.
  const reste = [];
  if (role === 'seller' && target.role === 'buyer') {
    await db.run('UPDATE users SET buyer_type = NULL, succession_type = NULL WHERE id = ?', [req.params.id]);
    reste.push('Käufertyp und Nachfolge-Kennzeichen wurden entfernt, sie gelten nur für Käufer.');

    const profil = await db.get('SELECT industries, regions, deal_types FROM buyer_profiles WHERE user_id = ?',
      [req.params.id]).catch(() => null);
    const leer = (v) => !v || v === '[]' || v === '';
    if (profil && !(leer(profil.industries) && leer(profil.regions) && leer(profil.deal_types))) {
      reste.push('Es besteht ein ausgefülltes Suchprofil. Es bleibt erhalten und wird nicht mehr angezeigt; '
        + 'bitte prüfen, ob es gelöscht werden soll.');
    }
    const akten = await db.all(
      `SELECT p.codename, i.stage FROM interests i JOIN projects p ON p.id = i.project_id WHERE i.buyer_id = ?`,
      [req.params.id]).catch(() => []);
    if (akten.length) {
      reste.push(`Diese Person ist bei ${akten.length} Mandat(en) als Interessent geführt `
        + `(${akten.map((a) => `${a.codename}: ${a.stage}`).join(', ')}). Das bleibt bestehen und gibt weiterhin `
        + 'Zugang. Bitte einzeln prüfen und gegebenenfalls den Zugang entziehen.');
    }
  }

  db.auditLog(req.user.id, 'USER_ROLE_CHANGED', 'user', req.params.id,
    `${target.email}: ${target.role} → ${role}${reste.length ? ` · ${reste.length} Hinweis(e)` : ''}`, req.ip);
  res.json({ success: true, data: {
    message: `Rolle geändert: ${target.role} → ${role}`,
    hinweise: reste,
  } });
}));

// ── Mail-Ausgangsbuch: was ging wann an wen raus? ─────────────────────────
router.get('/emails', ...isAdmin, requirePermission('mail.log'), wrap(async (req, res) => {
  // WHERE dynamisch bauen: ein Platzhalter in „? IS NULL" lässt Postgres den Typ
  // nicht ableiten und die Abfrage scheitert (Liste blieb dadurch leer).
  const where = [];
  const params = [];
  if (req.query.type && req.query.type !== 'all') {
    where.push('e.mail_type = ?');
    params.push(String(req.query.type));
  }
  if (req.query.q) {
    const like = `%${String(req.query.q).toLowerCase()}%`;
    where.push('(lower(e.to_email) LIKE ? OR lower(coalesce(e.subject, \'\')) LIKE ?)');
    params.push(like, like);
  }
  const sql = `
    SELECT e.id, e.to_email, e.subject, e.mail_type, e.template_key, e.status, e.error, e.created_at,
           e.contact_id, e.project_id,
           p.codename,
           u.first_name || ' ' || u.last_name AS sender
    FROM email_log e
    LEFT JOIN projects p ON p.id = e.project_id
    LEFT JOIN users u ON u.id = e.created_by
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY e.created_at DESC
    LIMIT 300`;

  const rows = await db.all(sql, params);
  const types = await db.all(`SELECT mail_type, COUNT(*)::int AS n FROM email_log GROUP BY mail_type ORDER BY n DESC`);
  res.json({ success: true, data: { emails: rows, types } });
}));

// Eine Mail im Original ansehen (genau das HTML, das versendet wurde)
// Zugangsmails tragen den Schluessel im Text (v0.473). Wer das Postfach
// nicht hat, soll den Link nicht lesen koennen, auch nicht im Ausgangsbuch:
// Sonst loest ein Konto mit `mail.log` ueber die oeffentliche Vergessen-
// Funktion ein Zuruecksetzen fuer ein fremdes Konto aus und liest den Link
// hier mit. Dass die Mail hinausging, bleibt sichtbar; ihr Inhalt nicht.
const MAIL_OHNE_VOLLTEXT = ['password_reset', 'verify_email', 'invite', 'invite_reminder',
  'invitation', 'consent', 'profile_link', 'magic_link'];
// Zweiter Riegel, unabhaengig von der Art: Wo ein Schluessel im Link steht,
// wird er unkenntlich gemacht. Die Art wird beim Versand gesetzt und kann
// vergessen werden; ein `token=` im Text kann man nicht vergessen.
const SCHLUESSEL_IM_LINK = /([?&](?:token|t|code|key|schluessel)=)[A-Za-z0-9._-]{8,}/gi;
const ohneSchluessel = (html) => (html ? String(html).replace(SCHLUESSEL_IM_LINK, '$1entfernt') : html);
router.get('/emails/:id', ...isAdmin, requirePermission('mail.log'), wrap(async (req, res) => {
  const mail = await db.get('SELECT * FROM email_log WHERE id = ?', [req.params.id]);
  if (!mail) return res.status(404).json({ success: false, error: 'Mail nicht gefunden' });
  if (MAIL_OHNE_VOLLTEXT.includes(String(mail.mail_type || ''))) {
    res.json({ success: true, data: {
      ...mail, body_html: null, body_text: null,
      inhalt_zurueckgehalten: 'Diese Mail enthält einen persönlichen Zugangslink. '
        + 'Der Inhalt wird hier nicht angezeigt.',
    } });
    return;
  }
  res.json({ success: true, data: { ...mail, body_html: ohneSchluessel(mail.body_html) } });
}));

// ── Q&A: offene und beantwortete Fragen (Admin-Tab) ───────────────────────
router.get('/questions', ...isAdmin, wrap(async (req, res) => {
  const rows = await db.all(`
    SELECT q.*, p.codename, p.id AS project_id,
           u.first_name, u.last_name, u.email, u.company,
           v.first_name || ' ' || v.last_name AS verantwortlich_name
    FROM qa_threads q
    LEFT JOIN projects p ON p.id = q.project_id
    LEFT JOIN users u ON u.id = q.buyer_id
    LEFT JOIN users v ON v.id = q.verantwortlich_id
    ORDER BY (q.status <> 'answered') DESC, q.asked_at DESC
    LIMIT 200`).catch(() => []);
  res.json({
    success: true,
    data: {
      questions: rows,
      // Seit v0.460 gibt es Zwischenstände. „Offen" heisst hier deshalb
      // „noch nicht beantwortet"; sonst fiele eine Frage in Bearbeitung aus
      // jeder Zählung heraus, obwohl sie offener ist als je zuvor.
      open: rows.filter(q => q.status !== 'answered').length,
    },
  });
}));

// ── Q&A: eine Frage für einen Interessenten erfassen (v0.460) ─────────────
//
// Anlass: Elf Fragen von Foscari zu FARADAY, per E-Mail gekommen. Q&A-Einträge
// entstanden bisher nur, wenn der Interessent selbst auf der Plattform fragt,
// oder aus einer Plattform-Nachricht heraus. Für den Weg, auf dem Fragen
// tatsächlich meistens eintreffen, gab es keine Eingabe.
//
// Es wird nichts versendet und niemand benachrichtigt. Das ist kein Vergessen,
// sondern der Zweck: Erfasst wird eine Frage, die der Absender bereits kennt,
// er hat sie ja gestellt.
router.post('/questions', ...isAdmin, darfMandatePflegen, wrap(async (req, res) => {
  const { istQaStand, QA_STAND_WERTE } = require('../utils/vokabular');
  const fragen = Array.isArray(req.body.fragen) ? req.body.fragen : [req.body];
  if (!fragen.length) return res.status(400).json({ success: false, error: 'Keine Frage übergeben.' });
  if (fragen.length > 50) return res.status(400).json({ success: false, error: 'Höchstens 50 Fragen auf einmal.' });

  const projectId = Number(req.body.project_id || 0);
  const buyerId = Number(req.body.buyer_id || 0);
  if (!projectId || !buyerId) {
    return res.status(400).json({ success: false, error: 'Mandat und Fragesteller sind erforderlich.' });
  }
  const projekt = await db.get('SELECT id, codename FROM projects WHERE id = ?', [projectId]);
  if (!projekt) return res.status(404).json({ success: false, error: 'Mandat nicht gefunden.' });
  const frager = await db.get('SELECT id, email, first_name, last_name FROM users WHERE id = ?', [buyerId]);
  if (!frager) {
    return res.status(404).json({ success: false,
      error: 'Zu diesem Fragesteller gibt es kein Nutzerkonto. Eine Frage hängt am Konto, nicht am CRM-Kontakt.' });
  }
  // Ein Interessent, der nicht am Mandat hängt, ist fast immer ein Vertipper
  // bei der Auswahl. Geraten wird nichts, gemeldet schon.
  const akte = await db.get('SELECT stage FROM interests WHERE buyer_id = ? AND project_id = ?', [buyerId, projectId]);
  if (!akte) {
    return res.status(409).json({ success: false,
      error: `${frager.first_name} ${frager.last_name} ist für ${projekt.codename} nicht als Interessent geführt. `
        + 'Bitte zuerst das Mandat zuordnen.' });
  }

  const eingang = req.body.eingegangen_am ? new Date(req.body.eingegangen_am) : new Date();
  if (Number.isNaN(eingang.getTime())) {
    return res.status(400).json({ success: false, error: 'Das Eingangsdatum ist nicht lesbar.' });
  }
  const herkunft = String(req.body.herkunft || 'E-Mail').trim().slice(0, 80);

  const angelegt = []; const abgelehnt = [];
  for (const f of fragen) {
    const frage = String(f.question || f.frage || '').trim();
    if (frage.length < 5) { abgelehnt.push({ frage, grund: 'zu kurz' }); continue; }
    const stand = istQaStand(f.status) ? f.status : 'open';
    const antwort = String(f.answer || f.antwort || '').trim();
    // Ein Stand „beantwortet" ohne Antworttext wäre eine Behauptung ohne
    // Inhalt: In der Liste stünde erledigt, und der Interessent bekäme nichts
    // zu lesen.
    if (stand === 'answered' && !antwort) {
      abgelehnt.push({ frage: frage.slice(0, 60), grund: 'als beantwortet gekennzeichnet, aber ohne Antworttext' });
      continue;
    }
    const verantwortlich = Number(f.verantwortlich_id || 0) || null;
    const id = await db.insert(
      `INSERT INTO qa_threads
         (tenant_id, project_id, buyer_id, question, answer, status, kategorie, verantwortlich_id,
          interne_notiz, herkunft, asked_at, answered_at, answered_by, is_public)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${antwort ? 'now()' : 'NULL'}, ?, 0)`,
      [req.tenantId || 1, projectId, buyerId, frage, antwort || null, stand,
       f.kategorie ? String(f.kategorie).trim().slice(0, 80) : null, verantwortlich,
       f.interne_notiz ? String(f.interne_notiz).trim().slice(0, 2000) : null,
       herkunft, eingang, antwort ? req.user.id : null]);
    angelegt.push({ id, frage: frage.slice(0, 80), status: stand, kategorie: f.kategorie || null });
  }

  db.auditLog(req.user.id, 'QA_ERFASST', 'qa', projectId,
    `${angelegt.length} Frage(n) für ${frager.email} zu ${projekt.codename}, Herkunft ${herkunft}, ohne Mailversand`, req.ip);
  res.status(201).json({ success: true, data: {
    angelegt, abgelehnt, erlaubte_staende: QA_STAND_WERTE,
    hinweis: 'Es wurde nichts versendet und niemand benachrichtigt. Alle Einträge stehen auf "nur für diesen Interessenten".',
  } });
}));

// ── Q&A: Kategorie, Verantwortlicher, Stand und interne Notiz pflegen ─────
router.put('/questions/:id', ...isAdmin, darfMandatePflegen, amMandat(mandatAusFrage), wrap(async (req, res) => {
  const { istQaStand } = require('../utils/vokabular');
  const q = await db.get('SELECT * FROM qa_threads WHERE id = ?', [req.params.id]);
  if (!q) return res.status(404).json({ success: false, error: 'Frage nicht gefunden' });
  if (req.body.status !== undefined && !istQaStand(req.body.status)) {
    return res.status(400).json({ success: false, error: 'Unbekannter Stand.' });
  }
  // Auf „beantwortet" setzt man über die Antwort, nicht über das Statusfeld.
  // Sonst steht in der Liste erledigt, und beim Interessenten steht nichts.
  if (req.body.status === 'answered' && !q.answer) {
    return res.status(400).json({ success: false,
      error: 'Ohne Antworttext lässt sich eine Frage nicht auf beantwortet setzen. Bitte die Antwort erfassen.' });
  }
  await db.run(
    `UPDATE qa_threads SET
       kategorie = COALESCE(?, kategorie),
       verantwortlich_id = COALESCE(?, verantwortlich_id),
       interne_notiz = COALESCE(?, interne_notiz),
       status = COALESCE(?, status)
     WHERE id = ?`,
    [req.body.kategorie !== undefined ? String(req.body.kategorie).trim().slice(0, 80) || null : null,
     req.body.verantwortlich_id !== undefined ? (Number(req.body.verantwortlich_id) || null) : null,
     req.body.interne_notiz !== undefined ? String(req.body.interne_notiz).trim().slice(0, 2000) || null : null,
     req.body.status !== undefined ? req.body.status : null,
     req.params.id]);
  db.auditLog(req.user.id, 'QA_GEPFLEGT', 'qa', q.id, Object.keys(req.body).join(', '), req.ip);
  res.json({ success: true, data: { id: q.id } });
}));

// ── Sprint 4: Q&A beantworten ─────────────────────────────────────────────
router.put('/questions/:id/answer', ...isAdmin, darfMandatePflegen, amMandat(mandatAusFrage), wrap(async (req, res) => {
  const { answer } = req.body;
  // Standard: Antwort geht per Mail an den Fragesteller und bleibt privat.
  const notify = req.body.notify !== false;
  const isPublic = req.body.is_public === true;
  if (!answer || !answer.trim()) return res.status(400).json({ success: false, error: 'Antwort fehlt' });
  const q = await db.get('SELECT * FROM qa_threads WHERE id = ?', [req.params.id]);
  if (!q) return res.status(404).json({ success: false, error: 'Frage nicht gefunden' });
  await db.run(`
    UPDATE qa_threads
       SET answer = ?, status = 'answered', answered_at = now(), answered_by = ?,
           is_public = ?, published_at = CASE WHEN ? = 1 THEN now() ELSE NULL END
     WHERE id = ?`,
    [answer.trim(), req.user.id, isPublic ? 1 : 0, isPublic ? 1 : 0, req.params.id]);
  db.activityLog(req.user.id, 'QA_ANSWERED', 'qa', q.id, req.ip);
  db.auditLog(req.user.id, 'QA_ANSWERED', 'qa', q.id,
    `${isPublic ? 'im Mandat sichtbar' : 'privat'} · ${notify ? 'per E-Mail zugestellt' : 'ohne Mailversand'}`, req.ip);

  // Fragesteller informieren (optional)
  const buyer = notify ? await db.get('SELECT email, first_name FROM users WHERE id = ?', [q.buyer_id]) : null;
  const proj = await db.get('SELECT codename FROM projects WHERE id = ?', [q.project_id]);
  if (buyer) {
    const { sendProcessUpdateEmail } = require('../utils/email');
    sendProcessUpdateEmail({
      to: buyer.email, firstName: buyer.first_name,
      title: `Ihre Frage wurde beantwortet: ${proj ? proj.codename : 'Mandat'}`,
      message: `zu Ihrer Frage im Mandat <strong>${proj ? proj.codename : ''}</strong> liegt nun eine Antwort unseres Transaktionsberaters vor:<br/><br/>`
        + `<span style="display:block;background:#F4F8FC;border-left:3px solid #5B8FC9;padding:10px 14px;color:#555;margin-bottom:10px;"><em>Ihre Frage:</em><br/>${q.question}</span>`
        + `<span style="display:block;background:#f0fdf4;border-left:3px solid #16a34a;padding:10px 14px;color:#166534;"><em>Antwort:</em><br/>${answer.trim()}</span>`,
      ctaLabel: 'Im Mandat ansehen', ctaPath: `/projekte/${q.project_id}?tab=qa`,
    }).catch(() => {});
  }
  res.json({ success: true, data: { message: notify ? 'Antwort gespeichert und versendet' : 'Antwort gespeichert' } });
}));

// Sichtbarkeit einer beantworteten Frage umschalten (FAQ im Mandat)
router.put('/questions/:id/visibility', ...isAdmin, darfMandatePflegen, amMandat(mandatAusFrage), wrap(async (req, res) => {
  const q = await db.get('SELECT * FROM qa_threads WHERE id = ?', [req.params.id]);
  if (!q) return res.status(404).json({ success: false, error: 'Frage nicht gefunden' });
  if (q.status !== 'answered' && req.body.is_public === true) {
    return res.status(400).json({ success: false, error: 'Nur beantwortete Fragen können veröffentlicht werden.' });
  }
  const isPublic = req.body.is_public === true;
  await db.run(`UPDATE qa_threads SET is_public = ?, published_at = CASE WHEN ? = 1 THEN now() ELSE NULL END WHERE id = ?`,
    [isPublic ? 1 : 0, isPublic ? 1 : 0, req.params.id]);
  db.auditLog(req.user.id, 'QA_VISIBILITY', 'qa', q.id, isPublic ? 'im Mandat sichtbar' : 'wieder privat', req.ip);
  res.json({ success: true, data: { is_public: isPublic } });
}));

// Frage löschen (z. B. Test- oder Dublettenfrage)
router.delete('/questions/:id', ...isAdmin, darfMandatePflegen, amMandat(mandatAusFrage), wrap(async (req, res) => {
  const q = await db.get('SELECT * FROM qa_threads WHERE id = ?', [req.params.id]);
  if (!q) return res.status(404).json({ success: false, error: 'Frage nicht gefunden' });
  await db.run('DELETE FROM qa_threads WHERE id = ?', [req.params.id]);
  db.auditLog(req.user.id, 'QA_DELETED', 'qa', q.id, String(q.question || '').slice(0, 120), req.ip);
  res.json({ success: true, data: { message: 'Frage gelöscht' } });
}));

// ── Sprint 4: Granulare Datenraum-Rechte je Interessent ───────────────────
router.get('/projects/:id/permissions/:userId', ...isAdmin, wrap(async (req, res) => {
  const rows = await db.all(`SELECT resource, level FROM permissions WHERE project_id = ? AND user_id = ?`, [req.params.id, req.params.userId]);
  const dataroom = rows.find(r => r.resource === 'dataroom');
  res.json({ success: true, data: { dataroom: dataroom ? dataroom.level : 'none', qa: rows.some(r => r.resource === 'qa') } });
}));

router.put('/projects/:id/permissions/:userId', ...isAdmin, darfMandatePflegen, amMandat('id'), wrap(async (req, res) => {
  const { dataroom, qa } = req.body; // dataroom: 'download' | 'read' | 'none'; qa: bool
  if (dataroom === 'none') {
    await db.run(`DELETE FROM permissions WHERE project_id = ? AND user_id = ? AND resource = 'dataroom'`, [req.params.id, req.params.userId]);
  } else if (['read', 'download'].includes(dataroom)) {
    await db.run(`INSERT INTO permissions (project_id, user_id, resource, level) VALUES (?, ?, 'dataroom', ?)
      ON CONFLICT (project_id, user_id, resource) DO UPDATE SET level = EXCLUDED.level`, [req.params.id, req.params.userId, dataroom]);
  }
  if (qa === false) {
    await db.run(`DELETE FROM permissions WHERE project_id = ? AND user_id = ? AND resource = 'qa'`, [req.params.id, req.params.userId]);
  } else if (qa === true) {
    await db.run(`INSERT INTO permissions (project_id, user_id, resource, level) VALUES (?, ?, 'qa', 'qa')
      ON CONFLICT (project_id, user_id, resource) DO NOTHING`, [req.params.id, req.params.userId]);
  }
  db.auditLog(req.user.id, 'PERMISSIONS_CHANGED', 'project', req.params.id, `User #${req.params.userId}: dataroom=${dataroom}, qa=${qa}`, req.ip);
  res.json({ success: true, data: { message: 'Rechte aktualisiert' } });
}));

// ── Sprint 4: Aufgaben (CRM) ──────────────────────────────────────────────
router.get('/tasks', ...isAdmin, wrap(async (req, res) => {
  let sql = `SELECT t.*, p.codename, u.first_name || ' ' || u.last_name AS owner_name
             FROM tasks t LEFT JOIN projects p ON p.id = t.project_id LEFT JOIN users u ON u.id = t.owner_id`;
  const params = [];
  if (req.query.project_id) { sql += ` WHERE t.project_id = ?`; params.push(req.query.project_id); }
  sql += ` ORDER BY t.status ASC, t.due_date ASC NULLS LAST, t.created_at DESC`;
  res.json({ success: true, data: await db.all(sql, params) });
}));

router.post('/tasks', ...isAdmin, darfAufgaben, wrap(async (req, res) => {
  const { title, due_date, project_id, owner_id } = req.body;
  if (!title || !title.trim()) return res.status(400).json({ success: false, error: 'Titel fehlt' });
  const id = await db.insert(`INSERT INTO tasks (title, due_date, project_id, owner_id) VALUES (?, ?, ?, ?)`,
    [title.trim(), due_date || null, project_id || null, owner_id || req.user.id]);
  res.status(201).json({ success: true, data: { id } });
}));

router.put('/tasks/:id', ...isAdmin, darfAufgaben, wrap(async (req, res) => {
  const { status, title, due_date } = req.body;
  await db.run(`UPDATE tasks SET
      status = COALESCE(?, status),
      title = COALESCE(?, title),
      due_date = COALESCE(?, due_date),
      done_at = CASE WHEN ? = 'done' THEN now() WHEN ? = 'open' THEN NULL ELSE done_at END
    WHERE id = ?`,
    [status || null, title || null, due_date || null, status || '', status || '', req.params.id]);
  res.json({ success: true, data: { message: 'Aufgabe aktualisiert' } });
}));

router.delete('/tasks/:id', ...isAdmin, darfAufgaben, wrap(async (req, res) => {
  await db.run(`DELETE FROM tasks WHERE id = ?`, [req.params.id]);
  res.json({ success: true, data: { message: 'Aufgabe gelöscht' } });
}));

// ── Sprint 4: Aktivitätslog je Deal ───────────────────────────────────────
router.get('/projects/:id/activity', ...isAdmin, wrap(async (req, res) => {
  const rows = await db.all(`
    SELECT al.ts, al.action, al.resource, u.first_name || ' ' || u.last_name AS actor_name
    FROM activity_log al LEFT JOIN users u ON u.id = al.actor_id
    WHERE al.resource_id = ? OR (al.resource IN ('details','documents','teaser','im','dataroom','qa','interest','deal') AND al.resource_id = ?)
    ORDER BY al.ts DESC LIMIT 100
  `, [req.params.id, req.params.id]);
  res.json({ success: true, data: rows });
}));

// ── Sprint 5: Tenant-Verwaltung (nur Plattform-Admin) ─────────────────────
router.get('/tenants', ...isSuperAdmin, wrap(async (req, res) => {
  const tenants = await db.all(`SELECT id, slug, name, display_name, subdomain, primary_color, accent_color, billing_enabled, plan, created_at FROM tenants ORDER BY id`);
  res.json({ success: true, data: tenants });
}));

router.post('/tenants', ...isSuperAdmin, wrap(async (req, res) => {
  const { slug, name, subdomain, primary_color, accent_color, owner_email, owner_password, owner_first_name, owner_last_name } = req.body;
  if (!slug || !name || !owner_email || !owner_password) {
    return res.status(400).json({ success: false, error: 'Pflichtfelder: slug, name, owner_email, owner_password' });
  }
  const existing = await db.get(`SELECT id FROM tenants WHERE slug = ? OR subdomain = ?`, [slug, subdomain || slug]);
  if (existing) return res.status(409).json({ success: false, error: 'Slug/Subdomain bereits vergeben' });

  const tenantId = await db.insert(
    `INSERT INTO tenants (slug, name, display_name, subdomain, primary_color, accent_color)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [slug, name, name, subdomain || slug, primary_color || '#0D1B36', accent_color || '#29ABE2']
  );

  // Tenant-Owner im Kontext des NEUEN Mandanten anlegen (RLS: withTenant)
  const bcrypt = require('bcryptjs');
  await db.withTenant(tenantId, async (t) => {
    await t.insert(
      `INSERT INTO users (tenant_id, email, password_hash, role, first_name, last_name, company, is_approved, is_active, privacy_consent_at)
       VALUES (?, ?, ?, 'tenant_owner', ?, ?, ?, 1, 1, now())`,
      [tenantId, owner_email.toLowerCase(), bcrypt.hashSync(owner_password, 10),
       owner_first_name || 'Tenant', owner_last_name || 'Owner', name]
    );
  });

  db.auditLog(req.user.id, 'TENANT_CREATED', 'tenant', tenantId, `${slug} (${subdomain || slug})`, req.ip);
  res.status(201).json({ success: true, data: { id: tenantId, message: `Mandant "${name}" angelegt, erreichbar über Subdomain "${subdomain || slug}"` } });
}));

router.put('/tenants/:id', ...isSuperAdmin, wrap(async (req, res) => {
  const { display_name, subdomain, primary_color, accent_color, logo_url, billing_enabled, plan } = req.body;
  await db.run(`
    UPDATE tenants SET
      display_name = COALESCE(?, display_name), subdomain = COALESCE(?, subdomain),
      primary_color = COALESCE(?, primary_color), accent_color = COALESCE(?, accent_color),
      logo_url = COALESCE(?, logo_url), billing_enabled = COALESCE(?, billing_enabled),
      plan = COALESCE(?, plan)
    WHERE id = ?`,
    [display_name ?? null, subdomain ?? null, primary_color ?? null, accent_color ?? null,
     logo_url ?? null, billing_enabled ?? null, plan ?? null, req.params.id]);
  db.auditLog(req.user.id, 'TENANT_UPDATED', 'tenant', req.params.id, null, req.ip);
  res.json({ success: true, data: { message: 'Mandant aktualisiert' } });
}));

// ── Sprint 5: Billing-Events (Feature-Flag billing_enabled) ───────────────
router.get('/billing/events', ...isAdmin, wrap(async (req, res) => {
  const events = await db.all(`
    SELECT b.*, p.codename FROM billing_events b
    LEFT JOIN projects p ON p.id = b.project_id
    ORDER BY b.created_at DESC LIMIT 200
  `);
  res.json({ success: true, data: events });
}));

// ── Sprint 6: Bewertungs-Leads + Multiples-Pflege ─────────────────────────

// ─────────────────────────────────────────────────────────────────────────────
// Berichte (v0.418).
//
// Beide Auswertungen gab es zuerst nur als Kommandozeilenskript. Das setzt
// voraus, dass man die Datenbank zur Hand hat, und die läuft bei Railway, nicht
// auf dem eigenen Rechner. Deshalb hier dieselbe Rechnung als Route: ein Klick
// im Verwaltungsbereich statt einer Werkzeugkette, die man sich erst einrichten
// muss. Die Skripte bleiben, sie sind für den Notfall nützlich.
// ── Adressen: Trockenlauf, Übernahme, Rückmeldungen (v0.447) ───────────────
//
// Bewusst im Verwaltungsbereich und nicht als Skript. Ein Bericht, den nur
// jemand mit einer Konsole aufrufen kann, wird nie aufgerufen; das hatten wir
// beim Suchprofil-Bericht schon einmal.
//
// Der Trockenlauf ändert nichts. Er sagt, was aus jeder Adresse würde, und
// trennt zwei Mengen: die sicheren und die, bei denen Zerlegen Raten wäre.
router.get('/berichte/adressen', ...isAdmin, wrap(async (req, res) => {
  const adr = require('../utils/adressfelder');
  const firmen = await db.all(
    `SELECT id, name, street, postal_code, city, country,
            strasse, hausnummer, plz, ort, land, adresse_quelle, adresse_am
       FROM crm_companies
      ORDER BY name LIMIT 5000`).catch(() => []);

  const sicher = [];
  const melden = [];
  const fertig = [];
  for (const f of firmen) {
    // Schon zerlegt und bestätigt: nicht noch einmal anfassen.
    if (f.strasse && f.adresse_quelle) { fertig.push({ id: f.id, name: f.name, quelle: f.adresse_quelle }); continue; }
    if (!f.street && !f.postal_code && !f.city) continue;   // gar keine Anschrift
    const v = adr.vorschlagFuer(f);
    (v.sicher ? sicher : melden).push(v);
  }

  res.json({ success: true, data: {
    gesamt: firmen.length,
    bereits_zerlegt: fertig.length,
    sicher: sicher.length,
    zu_pruefen: melden.length,
    vorschlaege: sicher.slice(0, 500),
    faelle: melden.slice(0, 500),
  } });
}));

// Übernahme, ausschließlich der sicheren Fälle und nur auf ausdrückliche
// Anforderung. Die einzeilige Adresse bleibt stehen: Sie ist der Rückweg,
// falls eine Zerlegung doch danebenging.
router.post('/berichte/adressen/anwenden', ...isAdmin, darfCrmPflegen, wrap(async (req, res) => {
  const adr = require('../utils/adressfelder');
  const nurIds = Array.isArray(req.body.ids) && req.body.ids.length
    ? req.body.ids.map(Number).filter(Number.isFinite) : null;

  const firmen = await db.all(
    `SELECT id, name, street, postal_code, city, country, strasse, adresse_quelle
       FROM crm_companies ${nurIds ? `WHERE id IN (${nurIds.map(() => '?').join(',')})` : ''}`,
    nurIds || []).catch(() => []);

  let uebernommen = 0;
  const uebersprungen = [];
  for (const f of firmen) {
    if (f.strasse && f.adresse_quelle) { uebersprungen.push({ id: f.id, grund: 'bereits zerlegt' }); continue; }
    const v = adr.vorschlagFuer(f);
    if (!v.sicher) { uebersprungen.push({ id: f.id, grund: v.hinweise.join('; ') || 'nicht sicher' }); continue; }
    await db.run(
      `UPDATE crm_companies SET strasse = ?, hausnummer = ?, plz = ?, ort = ?, land = ?,
         adresse_quelle = 'zerlegt', adresse_am = now(), updated_at = now() WHERE id = ?`,
      [v.vorschlag.strasse, v.vorschlag.hausnummer, v.vorschlag.plz, v.vorschlag.ort, v.vorschlag.land, f.id]);
    uebernommen++;
  }
  db.auditLog(req.user.id, 'ADRESSEN_ZERLEGT', 'crm_company', null,
    `${uebernommen} übernommen, ${uebersprungen.length} übersprungen`, req.ip);
  res.json({ success: true, data: { uebernommen, uebersprungen: uebersprungen.slice(0, 200) } });
}));

// Hier geänderte Adressen: gemeldet, nicht zurückgeschrieben.
//
// Phalanx OS führt den Bestand. Wer hier etwas korrigiert, korrigiert eine
// Kopie. Diese Liste ist der Weg zurück ins führende System, und zwar über
// einen Menschen: Ein automatischer Rückschreiber würde aus einer Kopie
// unbemerkt die Quelle machen.
router.get('/berichte/adressen/rueckmeldungen', ...isAdmin, wrap(async (req, res) => {
  const rows = await db.all(
    `SELECT id, name, strasse, hausnummer, adresszusatz, plz, ort, land, adresse_am
       FROM crm_companies
      WHERE adresse_quelle = 'lokal'
      ORDER BY adresse_am DESC NULLS LAST LIMIT 500`).catch(() => []);
  res.json({ success: true, data: {
    anzahl: rows.length,
    hinweis: 'Diese Adressen wurden hier geändert. Phalanx OS führt den Bestand; '
      + 'bitte dort nachtragen. Zurückgeschrieben wird nichts.',
    firmen: rows,
  } });
}));

// ── Multiples im Zeitverlauf (v0.448) ──────────────────────────────────────
//
// Anlass: Die neuen Werte sollen rechnen, die alten sollen lesbar bleiben.
// Beides zugleich geht nur, wenn ein Stand nicht mehr den Bestand bedeutet.
//
// Dieser Bericht ist die Lesestelle: alle Stände nebeneinander, je Branche und
// Größenklasse, mit der Veränderung zum vorigen Stand. Gerechnet wird nach wie
// vor ausschließlich mit dem aktiven Stand.
router.get('/berichte/multiples', ...isAdmin, wrap(async (req, res) => {
  const rows = await db.all(
    `SELECT industry_key, label, stand, kennzahl, aktiv, source, sort_order,
            micro_ebit_min, micro_ebit_max, small_ebit_min, small_ebit_max,
            mid_ebit_min, mid_ebit_max, revenue_multiple_min, revenue_multiple_max,
            valid_from
       FROM valuation_multiples
      ORDER BY sort_order, label, stand`).catch(() => []);

  const staende = [...new Set(rows.map((r) => r.stand).filter(Boolean))].sort();
  const aktiv = rows.find((r) => r.aktiv);

  // Je Branche die Stände nebeneinander, dazu die Veränderung in der Mitte der
  // Spanne. Ein Mittelwert ist für sich genommen nichts wert, als Vergleich
  // zweier Stände aber die einzige Zahl, die man im Kopf behalten kann.
  const mitte = (a, b) => (Number(a) + Number(b)) / 2;
  const branchen = {};
  for (const r of rows) {
    const b = branchen[r.industry_key] || (branchen[r.industry_key] = { key: r.industry_key, label: r.label, staende: {} });
    b.staende[r.stand || 'ohne Angabe'] = {
      micro: [r.micro_ebit_min, r.micro_ebit_max],
      small: [r.small_ebit_min, r.small_ebit_max],
      mid: [r.mid_ebit_min, r.mid_ebit_max],
      umsatz: [r.revenue_multiple_min, r.revenue_multiple_max],
      kennzahl: r.kennzahl, aktiv: !!r.aktiv, quelle: r.source,
    };
  }
  const liste = Object.values(branchen).map((b) => {
    const sortiert = staende.filter((s) => b.staende[s]);
    const neu = sortiert[sortiert.length - 1];
    const vor = sortiert[sortiert.length - 2];
    const veraenderung = {};
    if (neu && vor) {
      for (const klasse of ['micro', 'small', 'mid']) {
        const n = mitte(...b.staende[neu][klasse]);
        const v = mitte(...b.staende[vor][klasse]);
        veraenderung[klasse] = v ? Math.round(((n - v) / v) * 1000) / 10 : null;
      }
    }
    return { ...b, veraenderung, vergleich: vor && neu ? `${vor} → ${neu}` : null };
  });

  res.json({ success: true, data: {
    staende,
    aktiver_stand: aktiv ? aktiv.stand : null,
    kennzahl_aktiv: aktiv ? aktiv.kennzahl : null,
    hinweis: aktiv && aktiv.kennzahl === 'ebitda'
      ? 'Der aktive Stand führt EBITDA-Multiples. Die Bewertung multipliziert den EBIT. '
        + 'Beides zusammen ergibt einen zu niedrigen Wert, umso deutlicher, je anlagenintensiver '
        + 'das Unternehmen ist. Bitte entscheiden, welche Kennzahl gelten soll.'
      : null,
    branchen: liste,
  } });
}));

// Einen Stand aktiv schalten. Bewusst eine eigene Handlung: Welche Multiples
// gelten, ist eine fachliche Entscheidung und kein Nebeneffekt einer Pflege.
router.post('/berichte/multiples/aktivieren', ...isAdmin, darfBewerten, wrap(async (req, res) => {
  const stand = String(req.body.stand || '').trim();
  if (!stand) return res.status(400).json({ success: false, error: 'Bitte den Stand angeben.' });
  const da = await db.get('SELECT COUNT(*)::int AS n FROM valuation_multiples WHERE stand = ?', [stand]);
  if (!da || !da.n) return res.status(404).json({ success: false, error: `Den Stand "${stand}" gibt es nicht.` });

  await db.run('UPDATE valuation_multiples SET aktiv = false WHERE aktiv = true');
  await db.run('UPDATE valuation_multiples SET aktiv = true WHERE stand = ?', [stand]);
  db.auditLog(req.user.id, 'MULTIPLES_STAND_AKTIV', 'valuation_multiples', null, stand, req.ip);
  res.json({ success: true, data: { stand, branchen: da.n,
    hinweis: 'Bestehende Bewertungen bleiben, wie sie sind. Der neue Stand gilt ab der nächsten Berechnung.' } });
}));

// ── Korrespondenz aus Phalanx OS (v0.454) ──────────────────────────────────
//
// Zwei Ansichten, beide lesen live aus Phalanx OS und speichern nichts.
//
// Die Berechtigung wird hier geprüft, nicht in der Oberfläche. Eine Prüfung
// im Browser schützt gegen Verwechslung, nicht gegen Absicht: Wer die Adresse
// kennt, ruft sie ohne Oberfläche auf. Das ist keine theoretische Sorge, denn
// in der Korrespondenz stehen die Klarnamen der Mandate und die Namen der
// übrigen Interessenten. Ein Käufer, der den Schriftwechsel mit einem anderen
// Käufer sähe, erführe, wer sonst noch bietet, und damit wäre die
// Anonymisierung aufgehoben, die dieses Produkt ausmacht.
const mails = require('../sync/phalanxmail');

/** Protokolliert wird der Abruf, nie sein Inhalt. Kein Betreff, kein Text. */
function abrufProtokollieren(req, was, treffer) {
  db.auditLog(req.user.id, 'KORRESPONDENZ_GELESEN', 'phalanx_os', null,
    `${was} · ${treffer} Eintraege`, req.ip);
}

// Mandat: ausschliesslich Admin.
router.get('/projects/:id/korrespondenz', ...nurVerwaltung, wrap(async (req, res) => {
  const p = await db.get(
    'SELECT id, codename, phalanx_projekt_nummer FROM projects WHERE id = ?', [req.params.id]);
  if (!p) return res.status(404).json({ success: false, error: 'Mandat nicht gefunden' });

  // Ohne Projektnummer gibt es in Phalanx OS nichts zu suchen. Das wird
  // gesagt, statt eine leere Liste zu zeigen: Eine leere Liste sähe aus wie
  // „keine Korrespondenz" und führte zu genau der falschen Aussage.
  if (!p.phalanx_projekt_nummer) {
    return res.json({ success: true, data: {
      verfuegbar: false,
      grund: 'Diesem Mandat ist keine Projektnummer aus Phalanx OS zugeordnet. '
        + 'Die Korrespondenz wird dort über die Nummer geführt; bitte zuerst zuordnen.',
      items: [], total: 0,
    } });
  }

  try {
    const limit = Math.min(Number(req.query.limit) || 100, 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const d = await mails.zumMandat(p.phalanx_projekt_nummer, { limit, offset });
    abrufProtokollieren(req, `Mandat ${p.codename}`, d.items.length);
    res.json({ success: true, data: { verfuegbar: true, nummer: p.phalanx_projekt_nummer, ...d,
      hinweis: 'Enthält Klarnamen. Nicht für Käufer oder Verkäufer sichtbar.' } });
  } catch (e) {
    // Ein Fehler bleibt ein Fehler. Keine leere Liste, kein alter Stand.
    res.status(502).json({ success: false, error: e.message,
      hinweis: 'Die Korrespondenz liegt in Phalanx OS und wird nicht zwischengespeichert. '
        + 'Sobald Phalanx OS wieder erreichbar ist, steht sie hier erneut zur Verfügung.' });
  }
}));

// Kontakt: Admin und Staff. Bewusst weiter gefasst als beim Mandat, denn hier
// steht nur der Schriftwechsel mit dieser einen Person, nicht der mit allen
// Interessenten eines Mandats.
router.get('/contacts/:id/korrespondenz', ...isAdmin, wrap(async (req, res) => {
  const k = await db.get(
    'SELECT id, first_name, last_name, pool_contact_id FROM crm_contacts WHERE id = ?', [req.params.id]);
  if (!k) return res.status(404).json({ success: false, error: 'Kontakt nicht gefunden' });

  if (!k.pool_contact_id) {
    return res.json({ success: true, data: {
      verfuegbar: false,
      grund: 'Mit dem Phalanx-Netzwerk nicht verknüpft. Ohne diese Verknüpfung '
        + 'lässt sich die Korrespondenz nicht zuordnen.',
      items: [], total: 0,
    } });
  }

  try {
    const limit = Math.min(Number(req.query.limit) || 100, 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const d = await mails.zumKontakt(k.pool_contact_id, { limit, offset });
    abrufProtokollieren(req, `Kontakt #${k.id}`, d.items.length);
    res.json({ success: true, data: { verfuegbar: true, ...d } });
  } catch (e) {
    res.status(502).json({ success: false, error: e.message,
      hinweis: 'Die Korrespondenz liegt in Phalanx OS und wird nicht zwischengespeichert.' });
  }
}));

// Für die Verwaltung: Stand der Anbindung, ohne einen Abruf auszulösen.
router.get('/phalanx/korrespondenz-stand', ...nurVerwaltung, wrap(async (req, res) => {
  res.json({ success: true, data: mails.stand() });
}));

// ── Anbindung prüfen: ein Abruf je Endpunkt mit limit=1 (v0.461) ──────────
//
// Nach der Freischaltung des Scopes gehört geprüft, ob die Endpunkte wirklich
// stehen und ob die Feldnamen die erwarteten sind. Gemeldet werden Statuscode
// und Feldnamen, keine Inhalte: Eine Prüfmeldung landet in Protokollen und
// Bildschirmfotos, und Korrespondenz aus einem laufenden Verkaufsprozess hat
// dort nichts zu suchen.
router.get('/phalanx/korrespondenz-probe', ...nurVerwaltung, wrap(async (req, res) => {
  const nummer = String(req.query.mandat || '').trim();
  const kontakt = String(req.query.kontakt || '').trim();
  if (!nummer && !kontakt) {
    return res.status(400).json({ success: false,
      error: 'Bitte eine Projektnummer (mandat) oder eine Pool-Kontaktnummer (kontakt) angeben.' });
  }
  const proben = [];
  if (nummer) proben.push(await mails.probe(`/api/pool/v1/mandate/${encodeURIComponent(nummer)}/korrespondenz`));
  if (kontakt) proben.push(await mails.probe(`/api/pool/v1/contacts/${encodeURIComponent(kontakt)}/korrespondenz`));

  db.auditLog(req.user.id, 'PHALANX_PROBE', 'korrespondenz', null,
    proben.map((p) => `${p.pfad} → ${p.status || 'kein Status'}`).join(' · '), req.ip);
  res.json({ success: true, data: { scope: mails.SCOPE, proben } });
}));

// ── Kontakte ohne Konto, obwohl sie in Mandaten mitarbeiten (v0.449) ───────
//
// Anlass: „Warum hat Herr Eder kein Nutzerkonto? Ich habe mit ihm in drei
// Projekten Kontakt." Beides stimmte. Der Kontakt hängt über
// crm_deal_parties an den Mandaten, und dafür braucht es keine E-Mail. Das
// Konto wird aber über die E-Mail gesucht. Fehlt sie, findet die Suche nichts,
// und die Oberfläche sagt wahrheitsgemäß „kein Konto", was wie ein Befund
// klingt und in Wahrheit eine Lücke in den Stammdaten ist.
//
// Dieser Bericht zeigt alle solchen Fälle auf einmal, statt sie einzeln beim
// Öffnen eines Kontakts zu entdecken. Für jeden wird gesagt, woran es liegt,
// und wo ein Konto unter demselben Namen existiert, steht es als Vorschlag
// daneben. Verknüpft wird nichts automatisch: Zwei Menschen können denselben
// Namen tragen, und eine falsche Verknüpfung gibt jemandem fremde Unterlagen.
router.get('/berichte/konten-luecken', ...isAdmin, wrap(async (req, res) => {
  const kontakte = await db.all(`
    SELECT k.id, k.first_name, k.last_name, k.email, k.user_id, k.contact_status,
           (SELECT COUNT(*)::int FROM crm_deal_parties dp WHERE dp.contact_id = k.id) AS mandate,
           (SELECT COUNT(*)::int FROM crm_deal_parties dp
             WHERE dp.contact_id = k.id AND dp.funnel_stage >= 4) AS mit_datenraum
      FROM crm_contacts k
     WHERE k.anonymized_at IS NULL
       AND k.user_id IS NULL
       AND (SELECT COUNT(*) FROM crm_deal_parties dp WHERE dp.contact_id = k.id) > 0
     ORDER BY mandate DESC, k.last_name LIMIT 500`).catch(() => []);

  const faelle = [];
  for (const k of kontakte) {
    const name = [k.first_name, k.last_name].filter(Boolean).join(' ').trim();
    const grund = !k.email
      ? 'Keine E-Mail am Kontakt, deshalb findet die Suche kein Konto.'
      : 'E-Mail vorhanden, aber kein Konto darunter. Entweder noch nicht eingeladen, '
        + 'oder das Konto nutzt eine andere Adresse.';

    // Vorschlag: ein Konto mit demselben Nachnamen. Bewusst nur als Vorschlag.
    const kandidaten = k.last_name
      ? await db.all(
        `SELECT id, email, first_name, last_name, company, last_login
           FROM users WHERE is_active = 1 AND lower(last_name) = lower(?) LIMIT 5`,
        [k.last_name]).catch(() => [])
      : [];

    faelle.push({
      contact_id: k.id, name: name || `Kontakt #${k.id}`, email: k.email || null,
      mandate: k.mandate, mit_datenraum: k.mit_datenraum, grund,
      kandidaten: kandidaten.map((u) => ({
        user_id: u.id, email: u.email,
        name: [u.first_name, u.last_name].filter(Boolean).join(' '),
        firma: u.company || null, zuletzt: u.last_login,
        // Ein Treffer über den Nachnamen allein ist schwach. Stimmt auch der
        // Vorname, ist er deutlich belastbarer, und das soll man sehen.
        vorname_passt: !!(u.first_name && k.first_name
          && u.first_name.toLowerCase() === k.first_name.toLowerCase()),
      })),
    });
  }

  res.json({ success: true, data: {
    anzahl: faelle.length,
    ohne_email: faelle.filter((f) => !f.email).length,
    mit_vorschlag: faelle.filter((f) => f.kandidaten.length).length,
    hinweis: 'Verknüpft wird nichts automatisch. Zwei Menschen können denselben Namen tragen, '
      + 'und eine falsche Verknüpfung gibt jemandem fremde Unterlagen.',
    faelle,
  } });
}));

// ─────────────────────────────────────────────────────────────────────────────

router.get('/berichte/suchprofile', ...isAdmin, wrap(async (req, res) => {
  const { auswerten } = require('../scripts/suchprofil-bericht');
  const { isSuccessionDeal } = require('../utils/successionMatch');

  const mandate = await db.all(
    `SELECT id, codename, industry, region, deal_type, revenue_band, revenue_class
       FROM projects WHERE status = 'active' AND visibility = 'public'`).catch(() => []);
  const nachfolge = mandate.filter((m) => isSuccessionDeal(m.deal_type));

  const profile = await db.all(
    `SELECT sp.id, sp.user_id, sp.branchenfokus, sp.ziel_regionen, sp.ziel_laender,
            sp.umsatz_band, u.email
       FROM succession_profiles sp
       LEFT JOIN users u ON u.id = sp.user_id`).catch(() => []);

  const { betroffen, unbekannt } = auswerten(profile, nachfolge);
  res.json({
    success: true,
    data: {
      mandate: mandate.length,
      nachfolge: nachfolge.length,
      profile: profile.length,
      betroffen,
      stumm: betroffen.filter((b) => b.alt === 0 && b.neu > 0),
      unbekannt: [...unbekannt.entries()].map(([wert, anzahl]) => ({ wert, anzahl }))
        .sort((a, b) => b.anzahl - a.anzahl),
    },
  });
}));

// Der Plan für einen Datenraum. Ändert nichts.
router.get('/berichte/datenraum/:projectId', ...isAdmin, wrap(async (req, res) => {
  const { planen } = require('../utils/datenraumPlan');
  const pid = parseInt(req.params.projectId, 10);
  const projekt = await db.get('SELECT id, codename FROM projects WHERE id = ?', [pid]);
  if (!projekt) return res.status(404).json({ success: false, error: 'Mandat nicht gefunden.' });

  const alle = await db.all(
    `SELECT i.id, i.name, i.is_folder, i.parent_id, i.confidential, e.name AS parent_name
       FROM safe_items i
       LEFT JOIN safe_items e ON e.id = i.parent_id
      WHERE i.project_id = ? AND i.deleted_at IS NULL
      ORDER BY i.is_folder DESC, i.name`, [pid]);
  const dateien = alle.filter((i) => !Number(i.is_folder));
  res.json({
    success: true,
    data: {
      codename: projekt.codename,
      dateien: dateien.length,
      ordner: alle.length - dateien.length,
      ...planen(dateien),
    },
  });
}));

/**
 * Den Plan anwenden. Zwei getrennte Schritte, weil sie unterschiedlich heikel
 * sind: Eine Datei im falschen Ordner ist Unordnung, eine Gehaltsliste auf der
 * falschen Stufe ist ein Datenschutzvorfall. Die Stufe „offen" setzt die Route
 * grundsätzlich nicht, darüber entscheidet die Freigabe im Datenraum.
 */
router.post('/berichte/datenraum/:projectId/anwenden', ...isAdmin, darfMandatePflegen, amMandat('projectId'), wrap(async (req, res) => {
  const { planen, ORDNER } = require('../utils/datenraumPlan');
  const pid = parseInt(req.params.projectId, 10);
  const was = String((req.body || {}).was || '');
  if (!['verschieben', 'stufen'].includes(was)) {
    return res.status(400).json({ success: false, error: 'Bitte „verschieben" oder „stufen" angeben.' });
  }
  const projekt = await db.get('SELECT id, codename, tenant_id FROM projects WHERE id = ?', [pid]);
  if (!projekt) return res.status(404).json({ success: false, error: 'Mandat nicht gefunden.' });

  const alle = await db.all(
    `SELECT i.id, i.name, i.is_folder, i.parent_id, i.confidential, e.name AS parent_name
       FROM safe_items i
       LEFT JOIN safe_items e ON e.id = i.parent_id
      WHERE i.project_id = ? AND i.deleted_at IS NULL`, [pid]);
  const plan = planen(alle.filter((i) => !Number(i.is_folder)));

  let anzahl = 0;
  if (was === 'verschieben') {
    const nachId = new Map(alle.filter((o) => Number(o.is_folder) && !o.parent_id).map((o) => [o.name, o.id]));
    for (const name of ORDNER) {
      if (nachId.has(name) || !plan.verschieben.some((v) => v.nach === name)) continue;
      const pos = await db.get(
        `SELECT COALESCE(MAX(position), 0) + 1 AS p FROM safe_items
          WHERE project_id = ? AND parent_id IS NULL AND deleted_at IS NULL`, [pid]);
      // db.insert hängt das RETURNING id selbst an, das ist hier der Hausbrauch.
      const neueId = await db.insert(
        `INSERT INTO safe_items (tenant_id, project_id, parent_id, name, is_folder, position)
         VALUES (?, ?, NULL, ?, 1, ?)`,
        [projekt.tenant_id || 1, pid, name, (pos && pos.p) || 1]);
      nachId.set(name, neueId);
    }
    for (const v of plan.verschieben) {
      const ziel = nachId.get(v.nach);
      if (!ziel) continue;
      await db.run('UPDATE safe_items SET parent_id = ? WHERE id = ?', [ziel, v.id]);
      anzahl++;
    }
  } else {
    for (const st of plan.stufen) {
      if (st.nach === 'offen') continue;
      await db.run('UPDATE safe_items SET confidential = ? WHERE id = ?',
        [st.nach === 'vertraulich' ? 1 : 0, st.id]);
      anzahl++;
    }
  }
  db.auditLog(req.user.id, `datenraum.${was}`, 'project', pid,
    `${anzahl} Einträge im Datenraum ${projekt.codename}`, req.ip);
  res.json({ success: true, data: { anzahl } });
}));


// Abstürze der Oberfläche (v0.424). Ohne diese Liste erfährt man von einem
// Absturz erst, wenn sich jemand die Mühe macht, ihn zu melden.
router.get('/berichte/fehler', ...isAdmin, wrap(async (req, res) => {
  const rows = await db.all(
    `SELECT f.id, f.meldung, f.komponenten, f.adresse, f.fassung, f.browser,
            f.anzahl, f.zuerst_am, f.zuletzt_am, f.erledigt_am,
            u.email, u.first_name, u.last_name
       FROM fehlermeldungen f
       LEFT JOIN users u ON u.id = f.user_id
      ORDER BY f.erledigt_am NULLS FIRST, f.zuletzt_am DESC
      LIMIT 200`).catch(() => []);
  res.json({ success: true, data: rows });
}));

router.post('/berichte/fehler/:id/erledigt', ...isAdmin, darfMandatePflegen, wrap(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  // Umschalten statt nur setzen: Ein zu früh abgehakter Fehler lässt sich so
  // wieder öffnen, ohne dass man in die Datenbank muss.
  await db.run(
    `UPDATE fehlermeldungen SET erledigt_am = CASE WHEN erledigt_am IS NULL THEN now() ELSE NULL END
      WHERE id = ?`, [id]);
  res.json({ success: true });
}));


/**
 * Klarnamen-Prüfung (v0.427).
 *
 * Sucht in allem, was ein Interessent zu sehen bekommt, nach Personennamen:
 * Exposé, Mandatsangaben, Dateinamen im Datenraum, Q&A. Abgeglichen wird gegen
 * die Namen, die das System zu diesem Mandat ohnehin kennt, dazu kommen Muster
 * wie Anrede, Titel, E-Mail und Telefonnummer.
 *
 * Meldet nur. Was mit einem Fund geschieht, entscheidet ein Mensch: Manches ist
 * gewollt, etwa der Name des Beraters, und automatisch zu schwärzen hiesse,
 * Unterlagen zu verändern, ohne dass jemand hinsieht.
 *
 * Ohne :projectId werden alle Mandate geprüft.
 */
/**
 * Lücken im Stapel schliessen (v0.513)
 *
 * Der Lückenbericht nennt 996 Kontakte und 656 Firmen. Jede einzeln zu öffnen ist
 * keine Arbeit, die jemand zweimal macht. Häufig ist der Wert für viele Zeilen
 * derselbe: dieselbe Region, dieselbe Art des Interessenten, dasselbe Land.
 *
 * Gesetzt wird nur, was leer ist. Was jemand gepflegt hat, bleibt stehen, auch wenn
 * es im Stapel anders lautet. Wer überschreiben will, tut das weiterhin einzeln und
 * mit Blick auf den alten Wert.
 */
const STAPEL_FELDER = {
  kontakt: {
    tabelle: 'crm_contacts',
    felder: { buyer_type: 'Art des Interessenten', city: 'Ort', country: 'Land', responsibility: 'Funktion im Unternehmen' },
  },
  firma: {
    tabelle: 'crm_companies',
    felder: { sektor: 'Sektor', region: 'Region', revenue_band: 'Umsatzgrößenordnung', city: 'Ort', country: 'Land' },
  },
};

router.post('/berichte/datenluecken/stapel', ...isAdmin, darfCrmPflegen, wrap(async (req, res) => {
  const art = String((req.body && req.body.art) || '');
  const feld = String((req.body && req.body.feld) || '');
  const wert = String((req.body && req.body.wert) || '').trim();
  const ids = Array.isArray(req.body && req.body.ids) ? req.body.ids.map(Number).filter(Boolean) : [];

  const regel = STAPEL_FELDER[art];
  if (!regel) return res.status(400).json({ success: false, error: 'Unbekannte Art. Zulässig sind kontakt und firma.' });
  if (!regel.felder[feld]) {
    return res.status(400).json({ success: false, error: `Dieses Feld lässt sich nicht im Stapel setzen: ${feld}` });
  }
  if (!wert) return res.status(400).json({ success: false, error: 'Ohne Wert wird nichts gesetzt. Leeren geht nur einzeln.' });
  if (!ids.length) return res.status(400).json({ success: false, error: 'Es ist keine Zeile ausgewählt.' });
  if (ids.length > 500) return res.status(400).json({ success: false, error: 'Höchstens 500 Zeilen auf einmal.' });

  // Nur Leerstellen. Das ist die ganze Sicherung, und sie steht im SQL, nicht in
  // einer Schleife, damit sie nicht versehentlich umgangen wird.
  const platzhalter = ids.map(() => '?').join(', ');
  const r = await db.run(
    `UPDATE ${regel.tabelle} SET ${feld} = ?
      WHERE id IN (${platzhalter}) AND (${feld} IS NULL OR trim(${feld}) = '')`,
    [wert, ...ids]);
  const gesetzt = (r && r.rowCount) || 0;

  db.auditLog(req.user.id, 'DATENLUECKEN_STAPEL', art === 'firma' ? 'crm_company' : 'crm_contact', null,
    `${feld} = ${wert.slice(0, 60)} für ${gesetzt} von ${ids.length} ausgewählten Zeilen`, req.ip);

  res.json({
    success: true,
    data: {
      gesetzt,
      uebersprungen: ids.length - gesetzt,
      hinweis: ids.length - gesetzt > 0
        ? `${ids.length - gesetzt} Zeile(n) hatten bereits einen Wert und wurden nicht angefasst.`
        : null,
    },
  });
}));

/**
 * Aus dem Bericht heraus handeln: Vereinbarung anfordern (v0.513)
 *
 * Der Bericht „Zugang ohne Nachweis" war eine Sackgasse. Er nannte vier Fälle und
 * liess den Leser allein damit; wer etwas tun wollte, musste den Kontakt suchen, das
 * Mandat finden und dort weitersehen. Ein Bericht, aus dem man nicht handeln kann,
 * wird nach dem zweiten Mal nicht mehr geöffnet.
 *
 * Die bestehende Route `PUT /ndas/:id/request-signature` half hier nicht: Drei der
 * vier Fälle haben überhaupt keinen Vorgang, und sie setzt einen voraus. Diese Route
 * legt ihn an, wenn er fehlt, und verschickt dieselbe Aufforderung.
 */
router.post('/berichte/zugang-ohne-nachweis/anfordern', ...isAdmin, darfMandatePflegen, wrap(async (req, res) => {
  const projectId = Number(req.body && req.body.project_id);
  const userId = Number(req.body && req.body.user_id);
  if (!projectId || !userId) return res.status(400).json({ success: false, error: 'Mandat und Person sind nötig.' });

  const projekt = await db.get('SELECT id, codename, mandate_type FROM projects WHERE id = ?', [projectId]);
  if (!projekt) return res.status(404).json({ success: false, error: 'Mandat nicht gefunden' });
  if (projekt.mandate_type === 'fundraising') {
    return res.status(400).json({ success: false, error: 'Bei Finanzierungsmandaten ist keine Unterschrift vorgesehen.' });
  }
  const kaeufer = await db.get('SELECT id, email, first_name FROM users WHERE id = ?', [userId]);
  if (!kaeufer) return res.status(404).json({ success: false, error: 'Person nicht gefunden' });

  const vorhanden = await db.get(
    'SELECT * FROM nda_requests WHERE project_id = ? AND user_id = ? ORDER BY id DESC LIMIT 1',
    [projectId, userId]).catch(() => null);
  if (vorhanden && (vorhanden.online_consent_at || vorhanden.signed_at)) {
    return res.status(400).json({ success: false, error: 'Diese Vereinbarung ist bereits unterschrieben.' });
  }

  let ndaId = vorhanden ? vorhanden.id : null;
  if (ndaId) {
    await db.run("UPDATE nda_requests SET status = 'sent', sent_at = now() WHERE id = ?", [ndaId]);
  } else {
    ndaId = await db.insert(
      `INSERT INTO nda_requests (tenant_id, project_id, user_id, status, requested_at, sent_at)
       VALUES (?, ?, ?, 'sent', now(), now()) RETURNING id`,
      [req.tenantId || 1, projectId, userId]);
  }

  db.auditLog(req.user.id, 'NDA_SIGNATURE_REQUESTED', 'nda_request', ndaId,
    `Aus dem Bericht angefordert für ${kaeufer.email}, Mandat ${projekt.codename}${vorhanden ? '' : ' (Vorgang neu angelegt)'}`,
    req.ip);

  require('../utils/email').sendProcessUpdateEmail({
    to: kaeufer.email, firstName: kaeufer.first_name, person: kaeufer,
    title: `Unterschrift erforderlich: ${projekt.codename}`,
    message: `Für das Mandat <strong>${projekt.codename}</strong> liegt uns Ihre unterschriebene `
      + 'Vertraulichkeitsvereinbarung noch nicht vor. Bitte zeichnen Sie sie online, das dauert '
      + 'etwa zwei Minuten. Ihr bestehender Zugang bleibt davon unberührt.',
    ctaLabel: 'Jetzt unterzeichnen', ctaPath: `/projekte/${projectId}`,
    meta: { type: 'process', projectId, userId },
  }).catch(() => {});

  res.json({ success: true, data: { nda_id: ndaId, neu: !vorhanden } });
}));

/**
 * Bericht: Was hängt? (v0.514)
 *
 * Die unbequemste Zahl der Plattform steht bei FARADAY: 201 von 240 Kontakten
 * auf der Stufe Ansprache, der älteste seit 162 Tagen, und null LOI. Bisher war
 * das nur je Mandat und nur als graue Nebenbemerkung auf einer Karte zu sehen.
 *
 * Dieser Bericht dreht die Blickrichtung. Nicht „wie viele habe ich erreicht",
 * sondern „wo wartet gerade jemand auf mich, und seit wann". Sortiert nach
 * Dauer, denn die längste Wartezeit ist der teuerste Posten im Prozess.
 *
 * Gemeldet wird, nicht gehandelt. Was mit einem Fall geschieht, entscheidet
 * ein Mensch, und zwar derselbe, der ihn angeschrieben hat.
 */
/**
 * Was hat diese Person getan? (v0.524)
 *
 * Anlass, wörtlich: „Weiterhin möchte ich eine Statistik haben, wo überall der
 * User geklickt hat, welche Dokumente er angesehen oder heruntergeladen hat.
 * Das möchte ich für alle haben."
 *
 * Aufgezeichnet war das längst, nur an fünf Stellen gleichzeitig. Hier liegt
 * es nebeneinander.
 */
router.get('/spur', ...isAdmin, wrap(async (req, res) => {
  const { alle } = require('../utils/spur');
  res.json({ success: true, data: { nutzer: await alle(db) } });
}));

router.get('/spur/:userId', ...isAdmin, wrap(async (req, res) => {
  const { spurFuer } = require('../utils/spur');
  const d = await spurFuer(db, parseInt(req.params.userId, 10));
  if (!d) return res.status(404).json({ error: 'Dieses Konto gibt es nicht.' });
  // Wer eine Spur liest, hinterlässt eine. Alles andere wäre bei einem
  // Werkzeug, das so genau zeigt, was einzelne Menschen getan haben, nicht
  // vertretbar.
  db.auditLog(req.user.id, 'SPUR_GELESEN', 'user', d.nutzer.id, d.nutzer.email, req.ip);
  res.json({ success: true, data: d });
}));

/**
 * Der Einsichtsbericht (v0.518).
 *
 * Der Datenraum protokolliert jeden Blick, und in sieben Tagen waren es 244
 * Zugriffe. Ausgewertet war davon bisher nur, wer etwas getan hat. Die teurere
 * Hälfte der Wahrheit fehlte: wer Zugang bekam und ihn nie benutzt hat.
 *
 * Bei FARADAY haben 39 Personen unterschrieben. Wie viele davon je hineingesehen
 * haben, wusste niemand, und die Antwort darauf ändert, wie der nächste Prozess
 * aufgesetzt wird.
 */
router.get('/berichte/einsicht{/:projectId}', ...isAdmin, wrap(async (req, res) => {
  const { einsicht } = require('../utils/einsicht');
  const nur = req.params.projectId ? parseInt(req.params.projectId, 10) : null;
  res.json({ success: true, data: await einsicht(db, { projectId: nur }) });
}));

/** Welche Bereiche des Datenraums eine Person angesehen hat (v0.518). */
router.get('/berichte/einsicht/:projectId/:userId/bereiche', ...isAdmin, wrap(async (req, res) => {
  const { bereicheFuer } = require('../utils/einsicht');
  const pid = parseInt(req.params.projectId, 10);
  const uid = parseInt(req.params.userId, 10);
  if (!pid || !uid) return res.status(400).json({ error: 'Mandat oder Person fehlt.' });
  res.json({ success: true, data: { bereiche: await bereicheFuer(db, pid, uid) } });
}));

/**
 * Kam das Vertragsexemplar an? (v0.527)
 *
 * Anlass: Bei einer unterzeichneten Vereinbarung stand die Benachrichtigung im
 * Mailprotokoll als nicht zugestellt. Die Frage danach war „bei wem noch?", und
 * die liess sich nur Zeile für Zeile beantworten.
 *
 * Der Bericht beantwortet sie für alle und sagt, wie sicher er das weiss. Die
 * Aktion dahinter gibt es schon: die Urkunde erneut zustellen (v0.492).
 */
router.get('/berichte/zustellung{/:projectId}', ...isAdmin, wrap(async (req, res) => {
  const { stand } = require('../utils/zustellung');
  const nur = req.params.projectId ? parseInt(req.params.projectId, 10) : null;
  const nurOffene = String(req.query.offen || '') === '1';
  res.json({ success: true, data: await stand(db, { projectId: nur, nurOffene }) });
}));

/**
 * Ein Entwurf zum Nachfassen (v0.517).
 *
 * Anlass, wörtlich: „Wie bekomme ich jetzt eine Aktion dahinter? Die Kontakte
 * sollten angeschrieben werden."
 *
 * Geliefert wird ein Vorschlag, nicht eine Nachricht. Versendet wird über die
 * bestehende Strecke im CRM, bei der ein Mensch auf Senden drückt und bei der
 * Einwilligung, Thread und Historie bereits geregelt sind. Zwei Wege zum
 * Versand wären zwei Orte, an denen eines davon vergessen wird.
 */
router.get('/berichte/was-haengt/entwurf', ...isAdmin, wrap(async (req, res) => {
  const { entwurf, darfAngeschriebenWerden } = require('../utils/nachfassen');
  const { wasHaengt } = require('../utils/bewegung');
  const pid = parseInt(req.query.project_id, 10);
  const kid = parseInt(req.query.contact_id, 10);
  if (!pid || !kid) return res.status(400).json({ error: 'Mandat oder Kontakt fehlt.' });

  const kontakt = await db.get(
    `SELECT id, first_name, last_name, email, contact_status, consent_status
       FROM crm_contacts WHERE id = ? AND anonymized_at IS NULL`, [kid]);
  const erlaubt = darfAngeschriebenWerden(kontakt);

  const partei = await db.get(
    `SELECT dp.funnel_stage, p.codename FROM crm_deal_parties dp
       JOIN projects p ON p.id = dp.project_id
      WHERE dp.project_id = ? AND dp.contact_id = ?`, [pid, kid]);
  if (!partei) return res.status(404).json({ error: 'Diesen Vorgang gibt es nicht.' });

  // Dauer und letztes Ereignis kommen aus derselben Quelle wie der Bericht,
  // damit im Entwurf nicht etwas anderes steht als in der Zeile daneben.
  const bericht = await wasHaengt(db, { tage: 0, projectId: pid });
  const zeile = ((bericht.mandate[0] || {}).personen || []).find((x) => Number(x.contact_id) === kid) || {};

  res.json({ success: true, data: {
    ...entwurf({ codename: partei.codename, stufe: partei.funnel_stage,
      tage: zeile.tage_ohne_bewegung, ereignis: zeile.letztes_ereignis }),
    contact_id: kid, project_id: pid,
    name: kontakt ? `${kontakt.first_name || ''} ${kontakt.last_name || ''}`.trim() : null,
    email: kontakt ? kontakt.email : null,
    erlaubt: erlaubt.erlaubt, grund: erlaubt.grund || null,
  } });
}));

// Diese Zeile steht bewusst NACH dem Entwurf: Der wahlfreie Platzhalter fängt
// sonst „/entwurf" ab und sucht ein Mandat mit dieser Nummer.
router.get('/berichte/was-haengt{/:projectId}', ...isAdmin, wrap(async (req, res) => {
  const { wasHaengt } = require('../utils/bewegung');
  const nur = req.params.projectId ? parseInt(req.params.projectId, 10) : null;
  const tage = Math.min(365, Math.max(1, Number(req.query.tage) || 21));
  res.json({ success: true, data: await wasHaengt(db, { tage, projectId: nur }) });
}));

/**
 * Die Reaktionsquote einer Person, über alle Mandate (v0.514).
 *
 * Eine schlichte Zahl: Auf wie viele der letzten zwanzig Ansprachen kam binnen
 * sieben Tagen etwas zurück. Keine Note, keine Ampel, keine Empfehlung. Wer
 * selten antwortet, kann der richtige Käufer sein, und wer schnell antwortet,
 * der falsche.
 */
router.get('/kontakte/:id/reaktion', ...isAdmin, wrap(async (req, res) => {
  const { quoteFuer } = require('../utils/bewegung');
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ error: 'Kontakt fehlt.' });
  return res.json({ success: true, data: await quoteFuer(db, id) });
}));

/**
 * Bericht: Wo fehlen Angaben? (v0.509)
 *
 * Anlass, wörtlich: „Gut wäre natürlich dann auch eine Funktion zu haben, wo
 * ich jederzeit sehe, wo Daten eventuell noch nachgepflegt werden müssen."
 *
 * Gemeldet wird, nicht geändert. Die Liste sagt zusätzlich, wen man überhaupt
 * fragen kann: eingewilligt, Adresse bekannt, und es fehlt etwas, das die
 * Person selbst weiss. Alles andere ist unsere Arbeit und gehört in keine
 * Erinnerungsmail.
 */
router.get('/berichte/datenluecken', ...isAdmin, wrap(async (req, res) => {
  const { uebersicht } = require('../utils/datenluecken');
  const grenze = Math.min(500, Math.max(10, Number(req.query.grenze) || 200));
  res.json({ success: true, data: await uebersicht(db, grenze, req.query.suche || '') });
}));

/**
 * Bericht: Wer hat Datenraum-Zugang, ohne dass eine unterschriebene
 * Vertraulichkeitsvereinbarung vorliegt? (v0.506)
 *
 * Anlass war der Interessent Alexander Schmidler bei FARADAY, der nachfragte,
 * ob noch etwas fehle, weil seine Ansicht „Zugang freigeschaltet" meldete. Es
 * fehlte die Unterschrift. Die Frage danach war: Bei wie vielen noch?
 *
 * Dieser Bericht beantwortet sie und sonst nichts. Er entzieht keine Freigabe
 * und ändert keine Stufe. Welche Freigabe bleibt und welche nicht, entscheidet
 * ein Mensch je Fall, und bei einem Zugang, der seit Wochen besteht, ist das
 * auch die einzige vertretbare Reihenfolge.
 */
router.get('/berichte/zugang-ohne-nachweis{/:projectId}', ...isAdmin, wrap(async (req, res) => {
  const { zugangOhneNachweis } = require('../utils/ndaNachweis');
  const nur = req.params.projectId ? parseInt(req.params.projectId, 10) : null;
  const zeilen = await zugangOhneNachweis(db, nur);

  // Je Mandat gebündelt, damit die Zahl neben dem Namen steht und nicht erst
  // gezählt werden muss.
  const mandate = [];
  for (const z of zeilen) {
    let m = mandate.find((x) => x.project_id === z.project_id);
    if (!m) { m = { project_id: z.project_id, codename: z.codename, personen: [] }; mandate.push(m); }
    m.personen.push(z);
  }
  res.json({ success: true, data: { mandate, gesamt: zeilen.length } });
}));

// ─────────────────────────────────────────────────────────────────────────────
// Einen Klarnamen unkenntlich machen (v0.516)
//
// Anlass, wörtlich: „Ich möchte z. B. bei Faraday unbedingt die Daten
// schwärzen bzw. unkenntlich machen."
//
// Der riskanteste Schreibvorgang der Plattform: fremder, gewachsener Text wird
// mitten im Satz verändert, in Feldern, die ein Interessent zu sehen bekommt.
// Drei Sicherungen, in dieser Reihenfolge:
//
//   1. Nur Ziele aus der festen Liste in schwaerzen.js. Erfundene Tabellen
//      oder Spalten scheitern hier und nicht erst in der Datenbank.
//   2. Unmittelbar vor dem Schreiben wird geprüft, ob an der gemerkten Stelle
//      noch genau dieser Name steht. Wenn nicht, muss er genau einmal im Feld
//      vorkommen, sonst wird abgelehnt.
//   3. Der vollständige Originaltext geht ins Protokoll. Jede Schwärzung lässt
//      sich zurücknehmen.
// ─────────────────────────────────────────────────────────────────────────────
router.post('/berichte/klarnamen/schwaerzen', ...isAdmin, darfMandatePflegen, wrap(async (req, res) => {
  const sch = require('../utils/schwaerzen');
  const { project_id, tabelle, quelle_id, spalte, pfad, treffer, position, ersatz, art } = req.body || {};

  const pid = parseInt(project_id, 10);
  const zid = parseInt(quelle_id, 10);
  if (!pid || !zid) return res.status(400).json({ error: 'Mandat oder Fundstelle fehlt.' });
  if (!treffer || !String(treffer).trim()) return res.status(400).json({ error: 'Es fehlt die Angabe, was ersetzt werden soll.' });

  const neu = String(ersatz == null ? '' : ersatz).trim();
  if (!neu) {
    return res.status(400).json({
      error: 'Die Ersetzung darf nicht leer sein. Ein Name ersatzlos aus einem Satz entfernt '
        + 'hinterlässt eine Lücke, die beim Lesen auffälliger ist als der Name.',
    });
  }
  if (neu.length > 200) return res.status(400).json({ error: 'Die Ersetzung ist zu lang.' });

  const geprueft = sch.zielPruefen({ tabelle, spalte });
  if (!geprueft.ok) return res.status(400).json({ error: geprueft.grund });
  const ziel = geprueft.ziel;

  const zeile = await db.get(`SELECT * FROM ${tabelle} WHERE ${ziel.schluessel} = ?`, [zid]);
  if (!zeile) return res.status(404).json({ error: 'Die Fundstelle gibt es nicht mehr.' });

  // Mandantentrennung und Mandatsbezug: Eine Fundstelle darf nur über das
  // Mandat geändert werden, zu dem sie gehört. Sonst liesse sich über eine
  // fremde Kennung in ein anderes Mandat schreiben.
  const gehoert = tabelle === 'projects' ? zeile.id === pid : Number(zeile.project_id) === pid;
  if (!gehoert) return res.status(400).json({ error: 'Die Fundstelle gehört nicht zu diesem Mandat.' });

  // Text holen, bei JSON den passenden Teil.
  let daten = null;
  let text;
  if (ziel.json) {
    let gelesen;
    try { gelesen = sch.jsonLesen(zeile[spalte], spalte, pfad); }
    catch (e) { return res.status(400).json({ error: `Das Feld lässt sich nicht lesen: ${e.message}` }); }
    if (gelesen.fehler) return res.status(409).json({ error: gelesen.fehler });
    daten = gelesen.daten; text = gelesen.text;
  } else {
    text = String(zeile[spalte] == null ? '' : zeile[spalte]);
  }

  const stelle = sch.stelleFinden(text, treffer, Number.isInteger(position) ? position : parseInt(position, 10));
  if (!stelle.ok) return res.status(409).json({ code: 'STELLE_UNKLAR', error: stelle.grund });

  const ersetzt = sch.ersetzen(text, stelle.position, String(treffer).length, neu);
  const zuSchreiben = ziel.json ? sch.jsonSchreiben(daten, spalte, pfad, ersetzt) : ersetzt;

  await db.run(`UPDATE ${tabelle} SET ${spalte} = ? WHERE ${ziel.schluessel} = ?`, [zuSchreiben, zid]);
  const id = await db.insert(
    `INSERT INTO schwaerzungen (tenant_id, project_id, quelle_tabelle, quelle_id, spalte, pfad,
                                position, treffer, ersetzt_durch, original, art, status, wer)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'geschwaerzt', ?) RETURNING id`,
    [pid, tabelle, zid, spalte, pfad || null, stelle.position, String(treffer), neu, text, art || null, req.user.id]);

  // Der Name selbst gehört nicht ins Protokoll der Oberfläche: Er wäre sonst
  // genau dort wieder lesbar, wo er gerade entfernt wurde. Festgehalten wird,
  // welche Stelle verändert wurde.
  db.auditLog(req.user.id, 'KLARNAME_GESCHWAERZT', 'project', pid,
    `Fundstelle ${tabelle}.${spalte}${pfad ? `[${pfad}]` : ''} (Zeile ${zid}) unkenntlich gemacht, Art ${art || 'unbekannt'}`,
    req.ip);

  res.json({ success: true, data: { id, position: stelle.position, ersetzt_durch: neu } });
}));

/**
 * Diese Nennung ist gewollt (v0.516).
 *
 * Manche Namen gehören in die Unterlagen, etwa der des Beraters. Ohne diesen
 * Knopf meldet der Bericht sie jede Woche erneut, und ein Bericht, der immer
 * dasselbe sagt, wird weggeklickt statt gelesen. Genau dann übersieht man den
 * einen Namen, der wirklich nicht dastehen darf.
 */
router.post('/berichte/klarnamen/gewollt', ...isAdmin, darfMandatePflegen, wrap(async (req, res) => {
  const { project_id, tabelle, quelle_id, spalte, pfad, treffer, art, begruendung } = req.body || {};
  const pid = parseInt(project_id, 10);
  const zid = parseInt(quelle_id, 10);
  if (!pid || !zid || !treffer) return res.status(400).json({ error: 'Angaben zur Fundstelle fehlen.' });

  const geprueft = require('../utils/schwaerzen').zielPruefen({ tabelle, spalte });
  if (!geprueft.ok) return res.status(400).json({ error: geprueft.grund });

  const id = await db.insert(
    `INSERT INTO schwaerzungen (tenant_id, project_id, quelle_tabelle, quelle_id, spalte, pfad,
                                treffer, art, status, begruendung, wer)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?, 'gewollt', ?, ?) RETURNING id`,
    [pid, tabelle, zid, spalte, pfad || null, String(treffer), art || null,
      (begruendung || '').trim() || null, req.user.id]);

  db.auditLog(req.user.id, 'KLARNAME_GEWOLLT', 'project', pid,
    `Nennung in ${tabelle}.${spalte} (Zeile ${zid}) als gewollt gekennzeichnet`, req.ip);
  res.json({ success: true, data: { id } });
}));

/**
 * Eine Schwärzung zurücknehmen (v0.516).
 *
 * Nicht über den gespeicherten Originaltext des ganzen Feldes: Wurde seither
 * an anderer Stelle gearbeitet, würde das diese Arbeit stillschweigend
 * überschreiben. Zurückgetauscht wird nur der Ersatz gegen den Namen, an
 * genau der Stelle, an der er steht.
 */
router.post('/berichte/klarnamen/zuruecknehmen/:id', ...isAdmin, darfMandatePflegen, wrap(async (req, res) => {
  const sch = require('../utils/schwaerzen');
  const e = await db.get('SELECT * FROM schwaerzungen WHERE id = ?', [parseInt(req.params.id, 10)]);
  if (!e) return res.status(404).json({ error: 'Diesen Eintrag gibt es nicht.' });
  if (e.zurueckgenommen_am) return res.status(400).json({ error: 'Das ist bereits zurückgenommen.' });

  if (e.status === 'gewollt') {
    await db.run('UPDATE schwaerzungen SET zurueckgenommen_am = now(), zurueckgenommen_von = ? WHERE id = ?',
      [req.user.id, e.id]);
    return res.json({ success: true, data: { id: e.id, art: 'gewollt' } });
  }

  const geprueft = sch.zielPruefen({ tabelle: e.quelle_tabelle, spalte: e.spalte });
  if (!geprueft.ok) return res.status(400).json({ error: geprueft.grund });
  const ziel = geprueft.ziel;

  const zeile = await db.get(`SELECT * FROM ${e.quelle_tabelle} WHERE ${ziel.schluessel} = ?`, [e.quelle_id]);
  if (!zeile) return res.status(404).json({ error: 'Die Fundstelle gibt es nicht mehr.' });

  let daten = null;
  let text;
  if (ziel.json) {
    const gelesen = sch.jsonLesen(zeile[e.spalte], e.spalte, e.pfad);
    if (gelesen.fehler) return res.status(409).json({ error: gelesen.fehler });
    daten = gelesen.daten; text = gelesen.text;
  } else {
    text = String(zeile[e.spalte] == null ? '' : zeile[e.spalte]);
  }

  const stelle = sch.stelleFinden(text, e.ersetzt_durch, e.position);
  if (!stelle.ok) {
    return res.status(409).json({
      code: 'STELLE_UNKLAR',
      error: `Die Rücknahme ist nicht sicher möglich: ${stelle.grund} Der ursprüngliche Text steht `
        + 'im Protokoll und lässt sich von Hand einsetzen.',
    });
  }

  const zurueck = sch.ersetzen(text, stelle.position, String(e.ersetzt_durch).length, e.treffer);
  const zuSchreiben = ziel.json ? sch.jsonSchreiben(daten, e.spalte, e.pfad, zurueck) : zurueck;
  await db.run(`UPDATE ${e.quelle_tabelle} SET ${e.spalte} = ? WHERE ${ziel.schluessel} = ?`,
    [zuSchreiben, e.quelle_id]);
  await db.run('UPDATE schwaerzungen SET zurueckgenommen_am = now(), zurueckgenommen_von = ? WHERE id = ?',
    [req.user.id, e.id]);

  db.auditLog(req.user.id, 'KLARNAME_ZURUECKGENOMMEN', 'project', e.project_id,
    `Schwärzung in ${e.quelle_tabelle}.${e.spalte} (Zeile ${e.quelle_id}) zurückgenommen`, req.ip);
  res.json({ success: true, data: { id: e.id } });
}));

/** Das Protokoll je Mandat: was geschwärzt wurde und was als gewollt gilt. */
router.get('/berichte/klarnamen/protokoll{/:projectId}', ...isAdmin, wrap(async (req, res) => {
  const nur = req.params.projectId ? parseInt(req.params.projectId, 10) : null;
  const zeilen = await db.all(
    `SELECT s.*, p.codename, concat_ws(' ', u.first_name, u.last_name) AS wer_name
       FROM schwaerzungen s
       JOIN projects p ON p.id = s.project_id
       LEFT JOIN users u ON u.id = s.wer
      ${nur ? 'WHERE s.project_id = ?' : ''}
      ORDER BY s.wann DESC LIMIT 500`, nur ? [nur] : []).catch(() => []);
  res.json({ success: true, data: { eintraege: zeilen || [] } });
}));

// Express 5: Ein wahlfreier Parameter heisst jetzt '{/:projectId}' und nicht
// mehr ':projectId?'. Gemeint ist dasselbe: mit und ohne Mandat.
router.get('/berichte/klarnamen{/:projectId}', ...isAdmin, wrap(async (req, res) => {
  const { pruefeMandat } = require('../utils/klarnamen');
  const nur = req.params.projectId ? parseInt(req.params.projectId, 10) : null;

  // Kein stilles Verschlucken von Datenbankfehlern. Bei einer Prüfung auf
  // Personendaten wäre ein leeres Ergebnis die gefährlichste Antwort: Es sieht
  // aus wie „alles sauber". Was nicht gelesen werden konnte, wird gemeldet.
  const probleme = [];
  const lies = async (sql, params, was) => {
    try { return await db.all(sql, params); }
    catch (e) { probleme.push(`${was}: ${e.message}`); return null; }
  };

  // v0.516: Der Bericht muss sagen, WO ein Fund steht, sonst lässt er sich
  // nicht schwärzen. „Detailangaben / full_description" reicht zum Lesen, aber
  // nicht zum Ersetzen: dafür braucht es Tabelle, Zeile, Spalte und bei den
  // JSON-Feldern des Exposés den Pfad.
  const { vorschlagFuer } = require('../utils/schwaerzen');
  const { normal } = require('../utils/klarnamen');

  const projekte = await lies(
    `SELECT * FROM projects ${nur ? 'WHERE id = ?' : ''} ORDER BY codename`,
    nur ? [nur] : [], 'Mandate') || [];

  const raus = [];
  for (const p of projekte) {
    // Namen, die das System zu diesem Mandat ohnehin kennt, mit ihrer Rolle.
    // Die Rolle entscheidet über den Vorschlag: Beim Verkäufer heisst es „der
    // Inhaber", bei uns „die Beratung", sonst „ein Mitglied der
    // Geschäftsleitung".
    const beteiligte = await lies(
      `SELECT DISTINCT c.first_name, c.last_name, dp.party_role
         FROM crm_deal_parties dp
         JOIN crm_contacts c ON c.id = dp.contact_id
        WHERE dp.project_id = ? AND c.anonymized_at IS NULL`, [p.id], 'Beteiligte');
    const mitglieder = await lies(
      `SELECT DISTINCT u.first_name, u.last_name
         FROM project_members m JOIN users u ON u.id = m.user_id
        WHERE m.project_id = ?`, [p.id], 'Projektmitglieder');

    const rollen = new Map();
    const merke = (vor, nach, rolle) => {
      const ganz = `${vor || ''} ${nach || ''}`.trim();
      if (!ganz) return ganz;
      for (const teil of [ganz, vor, nach]) {
        const s = normal(teil);
        if (s && !rollen.has(s)) rollen.set(s, rolle);
      }
      return ganz;
    };
    const bekannt = [
      ...(beteiligte || []).map((r) => merke(r.first_name, r.last_name, r.party_role)),
      ...(mitglieder || []).map((r) => merke(r.first_name, r.last_name, 'beratung')),
    ].filter(Boolean);

    // Jedes Feld trägt jetzt seine Herkunft mit. Die englischen Spalten sind
    // neu dabei: Sie waren bisher gar nicht geprüft, und ein Name in
    // „full_description_en" ist für einen englischsprachigen Interessenten
    // genauso sichtbar wie jeder andere.
    const felder = [];
    const nimm = (bereich, feld, text, quelle) => {
      if (text && String(text).trim()) felder.push({ bereich, feld, text: String(text), quelle });
    };
    for (const [spalte, beschriftung] of [
      ['short_description', 'Kurzbeschreibung'], ['short_description_en', 'Kurzbeschreibung (englisch)'],
      ['highlights', 'Highlights'], ['highlights_en', 'Highlights (englisch)']]) {
      nimm('Mandat', beschriftung, p[spalte], { tabelle: 'projects', id: p.id, spalte });
    }

    const d = await db.get('SELECT * FROM project_details WHERE project_id = ?', [p.id])
      .catch((e) => { probleme.push(`Detailangaben: ${e.message}`); return null; });
    for (const f of ['full_description', 'full_description_en', 'team_description',
      'growth_strategy', 'growth_strategy_en', 'key_risks', 'key_risks_en',
      'problem_solution', 'use_of_funds', 'milestones', 'traction_highlights']) {
      if (d) nimm('Detailangaben', f, d[f], { tabelle: 'project_details', id: p.id, spalte: f });
    }

    const ex = await db.get('SELECT id, keyfacts_json, sections_json FROM exposes WHERE project_id = ?', [p.id])
      .catch((e) => { probleme.push(`Exposé: ${e.message}`); return null; });
    if (ex) {
      try {
        for (const [schluessel, wert] of Object.entries(JSON.parse(ex.keyfacts_json || '{}'))) {
          nimm('Exposé', `Eckdaten: ${schluessel}`, wert,
            { tabelle: 'exposes', id: ex.id, spalte: 'keyfacts_json', pfad: schluessel });
        }
      } catch { probleme.push(`Exposé ${p.codename}: Eckdaten sind kein gültiges JSON`); }
      try {
        const abschnitte = JSON.parse(ex.sections_json || '[]');
        abschnitte.forEach((sec, i) => {
          if (sec && sec.body) {
            nimm('Exposé', sec.title || sec.key || `Abschnitt ${i + 1}`, sec.body,
              { tabelle: 'exposes', id: ex.id, spalte: 'sections_json', pfad: String(i) });
          }
        });
      } catch { probleme.push(`Exposé ${p.codename}: Abschnitte sind kein gültiges JSON`); }
    }

    // Dateinamen im Datenraum. „Arbeitsvertrag Bergmann.pdf" verrät einen
    // Namen, bevor jemand die Datei überhaupt geöffnet hat.
    for (const i of await lies(
      'SELECT id, name FROM safe_items WHERE project_id = ? AND deleted_at IS NULL', [p.id], 'Datenraum') || []) {
      nimm('Datenraum', 'Dateiname', i.name, { tabelle: 'safe_items', id: i.id, spalte: 'name' });
    }

    for (const q of await lies(
      'SELECT id, question, answer FROM qa_threads WHERE project_id = ?', [p.id], 'Q&A') || []) {
      nimm('Q&A', 'Frage', q.question, { tabelle: 'qa_threads', id: q.id, spalte: 'question' });
      nimm('Q&A', 'Antwort', q.answer, { tabelle: 'qa_threads', id: q.id, spalte: 'answer' });
    }

    // v0.503: Auch die Pruefung selbst kann scheitern. Vorher riss sie dann
    // den ganzen Bericht mit, mit einem Serverfehler und ohne Hinweis, an
    // welchem Mandat es lag. Jetzt steht es unter „Probleme" und die
    // uebrigen Mandate werden fertig geprueft.
    let funde = [];
    try {
      funde = pruefeMandat(felder, bekannt);
    } catch (e) {
      probleme.push(`Pruefung ${p.codename}: ${e.message}`);
    }

    // Was einmal als gewollt gekennzeichnet wurde, verschwindet aus dem
    // Bericht. Der Name des Beraters gehört in das Exposé, und eine Meldung,
    // die jede Woche dasselbe sagt, wird irgendwann weggeklickt statt gelesen.
    const gewollt = await lies(
      `SELECT quelle_tabelle, quelle_id, spalte, COALESCE(pfad, '') AS pfad, lower(treffer) AS treffer
         FROM schwaerzungen
        WHERE project_id = ? AND status = 'gewollt' AND zurueckgenommen_am IS NULL`,
      [p.id], 'Gewollte Nennungen') || [];
    // ── Ein Name, eine Fundstelle (v0.516) ───────────────────────────────
    //
    // Der Abgleich sucht den vollen Namen und zusätzlich jeden Bestandteil ab
    // fünf Zeichen. „Bernd Bergmann" ergab deshalb drei Meldungen an derselben
    // Stelle. Für die Zählung heisst das, dass die 19 Fundstellen bei FARADAY
    // in Wahrheit weniger Namen sind, und für die Arbeit, dass man dieselbe
    // Stelle dreimal anfassen müsste.
    //
    // Behalten wird die längste Meldung. Wer „Bernd Bergmann" ersetzt, hat
    // „Bergmann" mit erledigt, nie umgekehrt.
    const ueberdeckt = (a, b) => a.quelle && b.quelle
      && a.quelle.tabelle === b.quelle.tabelle && Number(a.quelle.id) === Number(b.quelle.id)
      && a.quelle.spalte === b.quelle.spalte && String(a.quelle.pfad || '') === String(b.quelle.pfad || '')
      && b.position <= a.position
      && (b.position + String(b.treffer).length) >= (a.position + String(a.treffer).length)
      && String(b.treffer).length > String(a.treffer).length;
    funde = funde.filter((f) => !funde.some((g) => ueberdeckt(f, g)));

    const passt = (wert, treffer) => {
      const a = String(wert).toLowerCase();
      const b = String(treffer).toLowerCase();
      if (a === b) return true;
      // Ist „Bernd Bergmann" als gewollt gekennzeichnet, gilt das im selben
      // Feld auch für „Bergmann" allein. Nur Wortgrenzen, damit „Bernd" nicht
      // „Bernhard" mitnimmt.
      const teile = (s) => s.split(/\s+/);
      return teile(a).includes(b) || teile(b).includes(a);
    };
    const istGewollt = (q, treffer) => gewollt.some((g) => g.quelle_tabelle === q.tabelle
      && Number(g.quelle_id) === Number(q.id) && g.spalte === q.spalte
      && g.pfad === String(q.pfad || '') && passt(g.treffer, treffer));

    funde = funde
      .filter((f) => !istGewollt(f.quelle || {}, f.treffer))
      .map((f) => ({ ...f, vorschlag: vorschlagFuer({
        art: f.art, spalte: (f.quelle || {}).spalte, rolle: rollen.get(normal(f.treffer)) || null,
      }) }));

    raus.push({
      project_id: p.id, codename: p.codename,
      geprueft: felder.length, bekannte_namen: bekannt.length,
      funde,
    });
  }

  res.json({ success: true, data: { mandate: raus, probleme: [...new Set(probleme)] } });
}));

router.get('/valuation-leads', ...isAdmin, wrap(async (req, res) => {
  const rows = await db.all(`
    SELECT id, lead_email, lead_name, nace_section, results_json, created_at
    FROM valuations ORDER BY created_at DESC LIMIT 200
  `);
  const data = rows.map(r => {
    let base = null, industry = null, positive = true;
    try { const res = JSON.parse(r.results_json || '{}'); base = res.corridor ? res.corridor.base : null; industry = res.industryLabel || null; positive = res.positive; } catch {}
    return { id: r.id, lead_email: r.lead_email, lead_name: r.lead_name, nace_section: r.nace_section, industry, corridor_base: base, positive, created_at: r.created_at };
  });
  res.json({ success: true, data });
}));

router.get('/valuation-multiples', ...isAdmin, wrap(async (req, res) => {
  // Die Pflegemaske zeigt den aktiven Stand. Die alten Staende stehen im
  // Bericht, siehe /berichte/multiples.
  const rows = await db.all(`SELECT * FROM valuation_multiples WHERE aktiv = true ORDER BY sort_order, label`);
  res.json({ success: true, data: rows });
}));

// Pflegbare Multiples-Zeile aktualisieren (Branche × Größenklasse, DUB-Struktur).
router.put('/valuation-multiples/:id', ...isAdmin, darfBewerten, wrap(async (req, res) => {
  const FIELDS = [
    'label', 'source',
    'micro_ebit_min', 'micro_ebit_max',
    'small_ebit_min', 'small_ebit_max',
    'mid_ebit_min', 'mid_ebit_max',
    'revenue_multiple_min', 'revenue_multiple_max',
  ];
  const sets = [], vals = [];
  for (const f of FIELDS) {
    if (req.body[f] !== undefined && req.body[f] !== null && req.body[f] !== '') {
      sets.push(`${f} = ?`); vals.push(req.body[f]);
    }
  }
  if (!sets.length) return res.status(400).json({ success: false, error: 'Keine Änderungen übergeben' });
  vals.push(req.params.id);
  await db.run(`UPDATE valuation_multiples SET ${sets.join(', ')}, valid_from = now() WHERE id = ?`, vals);
  db.auditLog(req.user.id, 'VALUATION_MULTIPLE_UPDATED', 'valuation_multiple', req.params.id, null, req.ip);
  res.json({ success: true, data: { message: 'Multiple aktualisiert' } });
}));

// ── Activity + Audit (auditor: nur Lesezugriff hier) ──────────────────────
// Aktivitäten in Klartext: WER hat WAS in WELCHEM Mandat getan, plus die IDs,
// die einen Absprung in Kontakt, Unternehmen und Mandat erlauben.
// Die Ressource-ID der Zugriffs-Aktionen IST die Projekt-ID (siehe projects.js),
// deshalb lässt sich das Mandat sauber auflösen.

router.get('/activity', ...isAuditorOrAdmin, wrap(async (req, res) => {
  const rows = await db.all(`
    SELECT al.*,
           u.first_name || ' ' || u.last_name AS user_name, u.email AS user_email, u.role AS user_role,
           k.id AS contact_id,
           c.id AS company_id, c.name AS company_name,
           p.id AS project_id, p.codename
    FROM audit_logs al
    LEFT JOIN users u ON u.id = al.user_id
    LEFT JOIN crm_contacts k ON k.user_id = al.user_id
    LEFT JOIN crm_company_contacts cc ON cc.contact_id = k.id AND cc.ended_on IS NULL
    LEFT JOIN crm_companies c ON c.id = cc.company_id
    LEFT JOIN safe_items si ON si.id = al.resource_id AND al.resource_type = 'safe_item'
    LEFT JOIN projects p ON (
         (al.resource_type IN (${PROJECT_RESOURCES.map(() => '?').join(',')}) AND p.id = al.resource_id)
      OR (al.resource_type = 'safe_item' AND p.id = si.project_id)
    )
    ORDER BY al.created_at DESC LIMIT 60
  `, PROJECT_RESOURCES).catch(() => []);

  const logs = rows.map(r => ({
    ...r,
    text: ACTIVITY_TEXT[r.action] || r.action,
    // Das Mandat steht entweder im Join (Zugriffs-Aktionen) oder in den Details
    project: r.project_id ? { id: r.project_id, codename: r.codename } : null,
    contact: r.contact_id ? { id: r.contact_id } : null,
    company: r.company_id ? { id: r.company_id, name: r.company_name } : null,
  }));
  res.json({ success: true, data: logs });
}));

router.get('/audit-logs', ...isAuditorOrAdmin, wrap(async (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const limit = 50;
  const offset = (page - 1) * limit;
  const action = req.query.action || null;

  let query = `SELECT al.*, u.email, u.first_name, u.last_name FROM audit_logs al LEFT JOIN users u ON al.user_id = u.id`;
  let countQuery = `SELECT COUNT(*)::int as count FROM audit_logs al`;
  const params = [];

  if (action) {
    query += ` WHERE al.action = ?`;
    countQuery += ` WHERE al.action = ?`;
    params.push(action);
  }

  query += ` ORDER BY al.created_at DESC LIMIT ? OFFSET ?`;
  const logs = await db.all(query, [...params, limit, offset]);
  const totalRow = await db.get(countQuery, params);
  const total = totalRow ? totalRow.count : 0;

  res.json({ success: true, data: { logs, total, page, pages: Math.ceil(total / limit) } });
}));

module.exports = router;
