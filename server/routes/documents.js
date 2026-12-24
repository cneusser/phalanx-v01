// ============================================================
// CapitalMatch – Dokumente-Route (Upload, Download, Delete)
// PostgreSQL/Knex
// ============================================================

const express = require('express');
const multer  = require('multer');
const path    = require('path');
const fs      = require('fs');
const db      = require('../db/database');
const { authenticate, requireRole } = require('../middleware/auth');
const { sendDownloadNotification } = require('../utils/email');
const wrap = require('../utils/asyncHandler');
const { getStage, hasPermission } = require('../middleware/gates');
const { stageAllows } = require('../utils/dealStateMachine');
const { addWatermark } = require('../utils/watermark');
const { createDownloadToken, verifyDownloadToken, DEFAULT_TTL_MS } = require('../utils/signedLinks');
const { resolveLevel } = require('../utils/safeAccess');
const { buildUserCtx } = require('../utils/accessCtx');
const { SUBJECT_TYPES, BUYER_GROUP_KEYS, BUYER_GROUPS, BUYER_GROUP_LABEL } = require('../utils/grantSubjects');

// Feingranulare Freigabe eines beschränkten Dokuments für einen Nutzer auflösen.
// Rückgabe: null (kein Zugriff) | 'read' | 'download'.
async function grantLevelForDoc(user, projectId, docId) {
  const grants = await db.all('SELECT subject_type, subject_ref, level FROM document_grants WHERE document_id = ?', [docId]).catch(() => []);
  const ctx = await buildUserCtx(user, projectId);
  return resolveLevel(grants, ctx);
}

// Kategorie eines Dokuments (Fallback über access_level für Altbestände)
function docCategory(doc) {
  if (doc.category) return doc.category;
  return { public: 'teaser', nda: 'im', approved: 'dataroom' }[doc.access_level] || 'im';
}

// ── Zentrale Zugriffs-Prüfung für einen Dokument-Download ───────────────────
// Zustandsautomat (Stage-Gate) + granulare Datenraum-Rechte (Sprint 4)
async function checkDownloadAccess(user, doc, projectId) {
  // v0.564: Vorher genuegte die Rolle „advisor", ohne Zuordnung zum Mandat.
  // Ein Berater las damit die Unterlagen jedes Mandats, Datenraumstufe
  // eingeschlossen. Jetzt entscheidet dieselbe Stelle wie auf dem
  // schreibenden Weg: Wer die Plattform traegt, oder wer diesem Mandat
  // zugeordnet ist.
  const { istAmMandat } = require('../middleware/gates');
  if (await istAmMandat(user, projectId)) return { ok: true };
  const category = docCategory(doc);
  const stage = await getStage(user.id, projectId);
  if (!stageAllows(stage, category)) {
    return { ok: false, error: category === 'dataroom' ? 'Freigabe erforderlich' : 'NDA erforderlich' };
  }
  if (category === 'dataroom' && !(await hasPermission(user, projectId, 'download'))) {
    return { ok: false, error: 'Kein Download-Recht für den Datenraum, bitte an den Berater wenden' };
  }
  // Feingranular: ist das Dokument beschränkt, braucht der Empfänger eine
  // ausdrückliche Freigabe (Person, Käufergruppe, Beteiligte oder eigene Gruppe).
  // Nur „download" erlaubt den Download, „read" nur die Ansicht.
  if (doc.restricted) {
    const lvl = await grantLevelForDoc(user, projectId, doc.id);
    if (!lvl) return { ok: false, error: 'Dieses Dokument ist nicht für Sie freigegeben' };
    if (lvl !== 'download') return { ok: false, error: 'Für dieses Dokument ist nur die Ansicht freigegeben, kein Download' };
  }
  // v0.481: Die Vertraulichkeit des Datenraums gilt auch auf diesem Weg.
  //
  // Das war der gemeldete Fehler: Eine im Datenraum als vertraulich
  // gekennzeichnete Datei antwortete dort mit 403, wurde aber unter
  // „Unterlagen" ausgeliefert, weil dieser Weg nur `restricted` kannte. Zwei
  // Ablagen, zwei Begriffe, und die Sperre stand nur in einer.
  const vs = require('../utils/vertraulichkeitSperre');
  const sperre = await vs.fuerKaeufer(user, projectId, (sql, p) => db.all(sql, p)).catch(() => null);
  if (vs.istGesperrt(doc, sperre)) {
    return { ok: false, error: 'Dieses Dokument ist als vertraulich gekennzeichnet und für Sie nicht freigegeben.' };
  }
  if (vs.nurAnsicht(doc, sperre)) {
    return { ok: false, error: 'Für dieses Dokument ist nur die Ansicht freigegeben, kein Download.' };
  }
  return { ok: true };
}

// ── Datei ausliefern: PDFs aus IM/Datenraum mit dynamischem Wasserzeichen ──
async function streamDocument(res, doc, user, projectId, via) {
  const category = docCategory(doc);
  db.activityLog(user.id, via === 'signed' ? 'DOWNLOAD_SIGNED_LINK' : 'DOWNLOAD_DOCUMENT', category, doc.id, null);

  const isPdf = (doc.file_type || '').includes('pdf') || String(doc.filename).toLowerCase().endsWith('.pdf');
  // Jede freigegebene PDF (Teaser, IM, Datenraum) wird beim Download personalisiert
  // gewasserzeichnet: Name, E-Mail und Datum. So trägt jedes Exemplar seinen Empfänger.
  const needsWatermark = isPdf;

  // v0.495: Typ aus der Endung, Anhang statt Anzeige, nosniff. Hier war die
  // Auslieferung schon richtig (immer attachment); die gemeinsame Funktion
  // haelt es so und ergaenzt die Kopfzeilen.
  dateitypen.kopfzeilen(res, doc.filename, doc.file_type, false);

  const ablage = require('../utils/dateiAblage');
  const inhalt = await ablage.holen(doc);

  if (needsWatermark) {
    try {
      const stamped = await addWatermark(inhalt, {
        name: `${user.first_name} ${user.last_name}`,
        email: user.email,
        date: new Date(),
      });
      return res.send(stamped);
    } catch (e) {
      console.warn('Wasserzeichen fehlgeschlagen, liefere Original:', e.message);
    }
  }
  res.send(inhalt);
}

const { mitFehlermeldung } = require('../utils/hochladen');
const router = express.Router();
const isAdmin = [authenticate, requireRole('super_admin', 'advisor')];

// ── Nur am eigenen Mandat (v0.495) ─────────────────────────────────────────
// Dieselbe Begrenzung wie in admin.js: Die Rolle sagt, was jemand kann, nicht
// an welchem Mandat. Fuer die Beratung entscheidet ab hier die Zuordnung.
const { VOLLZUGRIFF_ROLLEN, canManage } = require('../utils/projectAccess');
const amMandat = async (req, res, next) => {
  try {
    if (!req.user) return res.status(401).json({ success: false, error: 'Nicht authentifiziert' });
    if (VOLLZUGRIFF_ROLLEN.includes(req.user.role)) return next();
    const pid = Number(req.params.projectId);
    if (pid && await canManage((sql, p) => db.get(sql, p), req.user, pid)) return next();
    db.auditLog(req.user.id, 'ZUGRIFF_ABGEWIESEN', 'project', pid || null,
      `Rolle ${req.user.role} ohne Zuordnung zu diesem Mandat`, req.ip);
    return res.status(403).json({
      success: false, code: 'NICHT_MEIN_MANDAT',
      error: 'Dieses Mandat ist Ihnen nicht zugeordnet. Die Verwaltung kann Sie als Mitglied eintragen.',
    });
  } catch (e) { return next(e); }
};

// ── Upload-Verzeichnis (persistent: Railway-Volume bevorzugt) ──────────────
const dateitypen = require('../utils/dateitypen');

const UPLOAD_DIR = process.env.UPLOAD_DIR
  || (process.env.RAILWAY_VOLUME_MOUNT_PATH
        ? path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH, 'uploads')
        : path.join(__dirname, '../../uploads'));

if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// ── Erlaubte Dateitypen ─────────────────────────────────────
const ALLOWED_TYPES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation', // .pptx
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',         // .xlsx
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',   // .docx
  'application/msword',
  'image/jpeg', 'image/png', 'image/webp',
]);

const ALLOWED_EXT = new Set([
  '.pdf', '.pptx', '.ppt', '.xlsx', '.xls', '.docx', '.doc',
  '.jpg', '.jpeg', '.png', '.webp',
]);

// Seit v0.477 geht der Inhalt durch den Arbeitsspeicher und von dort an den
// Speicheranbieter. Vorher schrieb multer unmittelbar auf das Volume, an der
// Speicherwahl vorbei; deshalb lagen Teaser und IM bei Railway, waehrend der
// Datenraum laengst bei R2 war.
const storage = multer.memoryStorage();

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB
  // v0.495: Dieselbe Liste wie der Datenraum (utils/dateitypen.js). Die
  // Prueflogik ist unveraendert streng, sie steht nur nicht mehr zweimal da.
  fileFilter: dateitypen.multerFilter,
});

// ── POST /api/documents/:projectId  (Admin only) ───────────
router.post('/:projectId', ...isAdmin, amMandat, mitFehlermeldung(upload.single('file'), 52428800), wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ success: false, error: 'Keine Datei hochgeladen' });

  const { projectId } = req.params;
  const project = await db.get('SELECT id FROM projects WHERE id = ?', [projectId]);
  if (!project) {
    // Nichts aufzuraeumen: Der Inhalt liegt nur im Arbeitsspeicher.
    return res.status(404).json({ success: false, error: 'Projekt nicht gefunden' });
  }

  const { description = '', access_level = 'nda' } = req.body;
  const displayName = req.body.display_name || req.file.originalname;
  // Ordnerpfad im Datenraum (z. B. "1.3 Finanzen/1.3.2 BWA"). Der Käufer-Datenraum
  // baut seinen Baum aus diesem Feld. Führende und doppelte Schrägstriche raus.
  const folder = String(req.body.folder || '').trim()
    .replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/^\/+|\/+$/g, '').slice(0, 500) || null;

  // Volltext für die Suche extrahieren (nur PDF, Fehler stören den Upload nicht)
  let contentText = null;
  try {
    const { extractIfPdf } = require('../utils/pdfText');
    contentText = (await extractIfPdf(req.file.buffer, req.file.mimetype, displayName)) || null;
  } catch { /* ignore */ }

  const level = ['public', 'nda', 'approved'].includes(access_level) ? access_level : 'nda';
  const kategorie = { public: 'teaser', nda: 'im', approved: 'dataroom' }[level];
  const ablage = require('../utils/dateiAblage');
  const abgelegt = await ablage.ablegen(req.file.buffer, {
    projectId, bereich: 'dokumente', dateiname: displayName, mime: req.file.mimetype,
  });
  const docId = await db.insert(`
    INSERT INTO documents (project_id, filename, file_type, file_size, access_level, category, folder, description, uploaded_by, storage_key, content_text)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    projectId,
    displayName,
    req.file.mimetype,
    abgelegt.size,
    level,
    kategorie,
    folder,
    description,
    req.user.id,
    abgelegt.storage_key,
    contentText,
  ]);

  // Und derselbe Inhalt bekommt einen Platz im Datenraum-Baum (v0.477).
  // Kein zweiter Schluessel, keine zweite Datei: nur ein Eintrag, der auf
  // dieselbe Ablage zeigt. Damit steht der Teaser dort, wo der Kaeufer
  // ihn sucht, und nicht nur in einem Reiter daneben.
  let safeItemId = null;
  try {
    const safeAblage = require('../utils/safeAblage');
    const r = await safeAblage.alsSafeObjekt(
      (sql, pr) => db.get(sql, pr),
      (sql, pr) => db.insert(sql, pr),
      {
        projectId, name: displayName, storageKey: abgelegt.storage_key,
        mime: req.file.mimetype, size: abgelegt.size, pruefsumme: abgelegt.pruefsumme,
        stufe: level, ordner: folder, userId: req.user.id, contentText,
      });
    safeItemId = r.safe_item_id;
    await db.run('UPDATE documents SET safe_item_id = ? WHERE id = ?', [safeItemId, docId]);
  } catch (e) {
    // Der Eintrag im Baum ist wichtig, aber er darf den Upload nicht
    // scheitern lassen: Die Datei liegt bereits, und die Dokumentzeile
    // steht. Der Fehler wird genannt, damit er nicht untergeht.
    console.error('Eintrag im Datenraum-Baum fehlgeschlagen:', e.message);
  }

  db.auditLog(req.user.id, 'UPLOAD_DOCUMENT', 'document', docId,
    `${displayName} → Projekt ${projectId}`, req.ip);

  // Berechtigte Interessenten über neue Unterlagen informieren. Seit v0.396
  // gebündelt: Der Hinweis wandert in eine Warteschlange und wird nach dem
  // Wunsch des Empfängers versendet (sofort, täglich, wöchentlich oder gar
  // nicht). Der Dateiname taucht dabei bewusst nicht auf.
  {
    const levelToCategory = { public: 'teaser', nda: 'im', approved: 'dataroom' };
    const category = levelToCategory[level] || 'im';
    const interested = await db.all(`
      SELECT u.id, i.stage FROM interests i
      JOIN users u ON u.id = i.buyer_id
      WHERE i.project_id = ? AND i.stage != 'rejected' AND u.is_active = 1
        AND COALESCE(i.notifications_muted, 0) = 0
    `, [projectId]);
    // Als vertraulich eingestufte Unterlagen lösen gar keinen Hinweis aus:
    // Wer sie sehen soll, bekommt eine Einzelfreigabe und wird dabei informiert.
    const vertraulich = req.body.restricted === '1' || req.body.restricted === true;
    if (!vertraulich) {
      const docNotify = require('../utils/docNotify');
      for (const b of interested.filter(x => stageAllows(x.stage, category))) {
        docNotify.einreihen({ tenantId: req.tenantId || 1, userId: b.id, projectId: Number(projectId) }).catch(() => {});
      }
    }
  }

  res.status(201).json({
    success: true,
    data: {
      id:           docId,
      filename:     displayName,
      file_type:    req.file.mimetype,
      file_size:    req.file.size,
      access_level,
      description,
    },
  });
}));

// ── GET /api/documents/signed/:token: Download via signiertem Link ────────
// Keine Bearer-Auth nötig: die HMAC-Signatur MIT Ablaufzeit ist die
// Autorisierung. Zugriffsrechte werden trotzdem erneut serverseitig geprüft.
router.get('/signed/:token', wrap(async (req, res) => {
  const parsed = verifyDownloadToken(req.params.token);
  if (!parsed) return res.status(403).json({ success: false, error: 'Link ungültig oder abgelaufen, bitte neuen Download-Link anfordern' });

  const user = await db.get('SELECT id, email, first_name, last_name, role, is_active FROM users WHERE id = ?', [parsed.userId]);
  const doc = await db.get('SELECT * FROM documents WHERE id = ?', [parsed.docId]);
  // Eine Datei liegt vor, wenn sie beim Speicheranbieter liegt ODER noch als
  // Datei auf dem Volume. Die Pruefung auf das Dateisystem allein hat nach dem
  // Umzug jede Zeile fuer verschwunden erklaert (v0.477).
  if (!user || !user.is_active || !doc || !(doc.storage_key || doc.file_path)) {
    return res.status(404).json({ success: false, error: 'Dokument nicht gefunden' });
  }
  const access = await checkDownloadAccess(user, doc, doc.project_id);
  if (!access.ok) return res.status(403).json({ success: false, error: access.error });

  await streamDocument(res, doc, user, doc.project_id, 'signed');
}));

// ── POST /api/documents/:projectId/:docId/link, signierten Link erzeugen ──
// Ablaufender Download-Link (Standard 15 Min.), z. B. zum Öffnen im Browser
router.post('/:projectId/:docId/link', authenticate, wrap(async (req, res) => {
  const doc = await db.get('SELECT * FROM documents WHERE id = ? AND project_id = ?', [req.params.docId, req.params.projectId]);
  if (!doc || !(doc.storage_key || doc.file_path)) return res.status(404).json({ success: false, error: 'Dokument nicht gefunden' });
  const access = await checkDownloadAccess(req.user, doc, req.params.projectId);
  if (!access.ok) {
    db.activityLog(req.user.id, 'DOWNLOAD_LINK_DENIED', docCategory(doc), doc.id, req.ip);
    return res.status(403).json({ success: false, error: access.error });
  }
  const token = createDownloadToken({ docId: doc.id, userId: req.user.id });
  db.activityLog(req.user.id, 'DOWNLOAD_LINK_CREATED', docCategory(doc), doc.id, req.ip);
  res.json({ success: true, data: { url: `/api/documents/signed/${token}`, expires_in_seconds: DEFAULT_TTL_MS / 1000 } });
}));

// ── GET /api/documents/:projectId  (gate-gefiltert je Kategorie) ─
router.get('/:projectId', authenticate, wrap(async (req, res) => {
  const { projectId } = req.params;
  const isAdminUser = ['super_admin', 'advisor'].includes(req.user.role);

  // has_file: Seed-Einträge ohne physische Datei → Download-Button deaktivieren
  const docs = await db.all(`
    SELECT id, filename, file_type, file_size, access_level, category, folder, version, description, created_at,
           COALESCE(restricted, 0) AS restricted,
           ((storage_key IS NOT NULL) OR (file_path IS NOT NULL))::int AS has_file
    FROM documents WHERE project_id = ? ORDER BY created_at DESC
  `, [projectId]);

  // Das Exposé liegt bewusst in einer eigenen, NDA-gesicherten Ablage. Damit es
  // in der Unterlagen-Liste nicht fehlt, blenden wir es als virtuellen Eintrag
  // ein: gleiche Sperre wie das IM, aber ohne Doppelspeicherung. Der Client
  // verlinkt darüber auf das Web-Exposé und den PDF-Export.
  const exposeRow = await db.get(
    `SELECT status, published_at, updated_at FROM exposes WHERE project_id = ?`, [projectId]).catch(() => null);
  const exposeEntry = exposeRow ? {
    id: 'expose',
    virtual: 'expose',
    filename: 'Exposé (Web-Ansicht und PDF)',
    file_type: 'application/pdf',
    file_size: null,
    access_level: 'im',
    category: 'im',
    folder: null,
    version: null,
    description: 'Vollständiges Exposé des Mandats. Öffnet sich nach unterzeichneter NDA.',
    created_at: exposeRow.published_at || exposeRow.updated_at,
    has_file: 1,
    expose_status: exposeRow.status,
    view_path: `/projekte/${projectId}/expose`,
    download_path: `/api/exposes/${projectId}/pdf`,
  } : null;

  if (isAdminUser) {
    return res.json({ success: true, data: exposeEntry ? [exposeEntry, ...docs] : docs });
  }

  // Zustandsautomat: Nutzer sieht nur Dokumente, deren Kategorie-Gate seine
  // Interest-Stage bereits passiert hat (serverseitig, nicht umgehbar).
  // Datenraum zusätzlich nur mit granularem Lese-Recht (Sprint 4).
  const stage = await getStage(req.user.id, projectId);
  const dataroomRead = await hasPermission(req.user, projectId, 'read');
  // Beschränkte Dokumente: nur zeigen, wenn eine Freigabe zutrifft (Person,
  // Käufergruppe, Beteiligte oder eigene Gruppe). Auflösung über den Nutzer-Kontext.
  const restrictedIds = docs.filter(d => d.restricted).map(d => d.id);
  let grantedSet = new Set();
  if (restrictedIds.length) {
    const ctx = await buildUserCtx(req.user, projectId);
    const gr = await db.all(
      `SELECT document_id, subject_type, subject_ref, level FROM document_grants WHERE document_id IN (${restrictedIds.map(() => '?').join(',')})`,
      restrictedIds);
    const byDoc = new Map();
    for (const g of gr) { if (!byDoc.has(g.document_id)) byDoc.set(g.document_id, []); byDoc.get(g.document_id).push(g); }
    for (const id of restrictedIds) if (resolveLevel(byDoc.get(id) || [], ctx)) grantedSet.add(id);
  }
  // v0.481: Was der Datenraum als vertraulich sperrt, bleibt auch hier gesperrt.
  // Vorher kannte diese Liste nur ihr eigenes Kennzeichen `restricted` und
  // zeigte deshalb Dateien, die im Datenraum hinter einer Sperre lagen.
  const sperre = await require('../utils/vertraulichkeitSperre')
    .fuerKaeufer(req.user, projectId, (sql, p) => db.all(sql, p)).catch(() => null);
  const { istGesperrt, nurAnsicht } = require('../utils/vertraulichkeitSperre');
  const visible = docs.filter(d => {
    const cat = docCategory(d);
    if (!stageAllows(stage, cat)) return false;
    if (cat === 'dataroom' && !dataroomRead) return false;
    if (d.restricted && !grantedSet.has(d.id)) return false;
    if (istGesperrt(d, sperre)) return false;
    return true;
  }).map((d) => (nurAnsicht(d, sperre) ? { ...d, nur_ansicht: true } : d));
  // Exposé nur zeigen, wenn es veröffentlicht ist UND das IM-Gate offen steht
  const exposeVisible = exposeEntry && exposeEntry.expose_status === 'published' && stageAllows(stage, 'im');
  const out = exposeVisible ? [exposeEntry, ...visible] : visible;

  if (out.length === 0 && docs.length > 0) {
    db.activityLog(req.user.id, 'ACCESS_DOCLIST_DENIED', 'documents', projectId, req.ip);
    return res.status(403).json({ success: false, error: 'NDA-Freigabe erforderlich' });
  }

  // Neu-Markierung: was kam seit dem letzten Besuch dieses Käufers dazu? Beim
  // ersten Besuch gilt nichts als neu (kein Nachhol-Rauschen), danach jeweils
  // relativ zum vorherigen Besuch. Der Besuch wird anschließend fortgeschrieben.
  let lastSeen = null;
  try {
    const v = await db.get('SELECT last_seen_at FROM dataroom_visits WHERE user_id = ? AND project_id = ?', [req.user.id, projectId]);
    lastSeen = v && v.last_seen_at ? new Date(v.last_seen_at).getTime() : null;
  } catch { /* Tabelle evtl. noch nicht migriert */ }
  const withNew = out.map(d => ({
    ...d,
    is_new: lastSeen != null && d.created_at && !d.virtual && new Date(d.created_at).getTime() > lastSeen,
  }));
  db.run(
    `INSERT INTO dataroom_visits (tenant_id, user_id, project_id, last_seen_at) VALUES (?, ?, ?, now())
     ON CONFLICT (user_id, project_id) DO UPDATE SET last_seen_at = now()`,
    [req.tenantId || 1, req.user.id, projectId]).catch(() => {});

  db.activityLog(req.user.id, 'ACCESS_DOCLIST', 'documents', projectId, req.ip);
  res.json({ success: true, data: withNew });
}));

// ── Volltextsuche im Datenraum (Dateiname + Inhalt), mit Rechte-Filter ───────
router.get('/:projectId/search', authenticate, wrap(async (req, res) => {
  const { projectId } = req.params;
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json({ success: true, data: { results: [] } });
  const isAdminUser = ['super_admin', 'advisor'].includes(req.user.role);
  const like = `%${q.replace(/[%_]/g, '')}%`;

  const rows = await db.all(
    `SELECT id, filename, folder, access_level, category, file_size, safe_item_id,
            COALESCE(restricted, 0) AS restricted, ((storage_key IS NOT NULL) OR (file_path IS NOT NULL))::int AS has_file,
            ts_rank(content_tsv, plainto_tsquery('german', ?)) AS rank,
            ts_headline('german', coalesce(content_text, ''), plainto_tsquery('german', ?),
              'MaxFragments=1, MaxWords=20, MinWords=6, ShortWord=2, StartSel=«, StopSel=»') AS snippet
       FROM documents
      WHERE project_id = ?
        AND (content_tsv @@ plainto_tsquery('german', ?) OR filename ILIKE ?)
      ORDER BY rank DESC NULLS LAST, created_at DESC
      LIMIT 60`, [q, q, projectId, q, like]).catch(() => []);

  let visible = rows;
  if (!isAdminUser) {
    const stage = await getStage(req.user.id, projectId);
    const dataroomRead = await hasPermission(req.user, projectId, 'read');
    const sperre = await require('../utils/vertraulichkeitSperre')
      .fuerKaeufer(req.user, projectId, (sql, p) => db.all(sql, p)).catch(() => null);
    const restrictedIds = rows.filter(d => d.restricted).map(d => d.id);
    let grantedSet = new Set();
    if (restrictedIds.length) {
      const ctx = await buildUserCtx(req.user, projectId);
      const gr = await db.all(
        `SELECT document_id, subject_type, subject_ref, level FROM document_grants WHERE document_id IN (${restrictedIds.map(() => '?').join(',')})`,
        restrictedIds);
      const byDoc = new Map();
      for (const g of gr) { if (!byDoc.has(g.document_id)) byDoc.set(g.document_id, []); byDoc.get(g.document_id).push(g); }
      for (const id of restrictedIds) if (resolveLevel(byDoc.get(id) || [], ctx)) grantedSet.add(id);
    }
    visible = rows.filter(d => {
      const cat = docCategory(d);
      if (!stageAllows(stage, cat)) return false;
      if (cat === 'dataroom' && !dataroomRead) return false;
      if (d.restricted && !grantedSet.has(d.id)) return false;
      // v0.481: Vertrauliches erscheint auch in der Suche nicht. Hier wog es
      // schwerer als in der Liste: Die Suche liefert einen Ausschnitt aus dem
      // Text mit, bei einer Gehaltsliste also genau das, was geschützt gehört.
      if (require('../utils/vertraulichkeitSperre').istGesperrt(d, sperre)) return false;
      return true;
    });
  }
  const results = visible.map(d => ({
    id: d.id, filename: d.filename, folder: d.folder || '', access_level: d.access_level,
    file_size: d.file_size, has_file: d.has_file, snippet: d.snippet || '',
  }));
  res.json({ success: true, data: { results } });
}));

// ── GET /api/documents/:projectId/:docId/download ──────────
router.get('/:projectId/:docId/download', authenticate, wrap(async (req, res) => {
  const { projectId, docId } = req.params;
  const isAdminUser = ['super_admin', 'advisor'].includes(req.user.role);

  const doc = await db.get('SELECT * FROM documents WHERE id = ? AND project_id = ?', [docId, projectId]);
  if (!doc || !(doc.storage_key || doc.file_path)) return res.status(404).json({ success: false, error: 'Dokument nicht gefunden' });

  // Zugangskontrolle: Stage-Gate + granulare Datenraum-Rechte (Sprint 4)
  const access = await checkDownloadAccess(req.user, doc, projectId);
  if (!access.ok) {
    db.activityLog(req.user.id, 'DOWNLOAD_DENIED', docCategory(doc), docId, req.ip);
    return res.status(403).json({ success: false, error: access.error });
  }

  db.auditLog(req.user.id, 'DOWNLOAD_DOCUMENT', 'document', docId,
    `${doc.filename} von Projekt ${projectId}`, req.ip);

  // ── Admin-Benachrichtigung per E-Mail ──────────────────────
  // Projektnamen nachladen (für leserliche E-Mail)
  const project = await db.get('SELECT codename FROM projects WHERE id = ?', [projectId]);
  sendDownloadNotification({
    documentName: doc.filename,
    projectName:  project ? project.codename : `Projekt ${projectId}`,
    accessLevel:  doc.access_level,
    user: {
      first_name: req.user.first_name,
      last_name:  req.user.last_name,
      email:      req.user.email,
      company:    req.user.company,
    },
    ip: req.ip,
    timestamp: new Date(),
  }).catch(err => console.error('Notification error:', err));

  // Auslieferung mit dynamischem Wasserzeichen (PDF, IM/Datenraum)
  await streamDocument(res, doc, req.user, projectId, 'bearer');
}));

// ── DELETE /api/documents/:projectId/:docId  (Admin only) ──
router.delete('/:projectId/:docId', ...isAdmin, amMandat, wrap(async (req, res) => {
  const { projectId, docId } = req.params;
  const doc = await db.get('SELECT * FROM documents WHERE id = ? AND project_id = ?', [docId, projectId]);
  if (!doc) return res.status(404).json({ success: false, error: 'Dokument nicht gefunden' });

  // Datei löschen, egal wo sie liegt.
  await require('../utils/dateiAblage').entfernen(doc);

  await db.run('DELETE FROM documents WHERE id = ?', [docId]);
  db.auditLog(req.user.id, 'DELETE_DOCUMENT', 'document', docId, doc.filename, req.ip);

  res.json({ success: true, data: { message: 'Dokument gelöscht' } });
}));

// ── PATCH /api/documents/:projectId/:docId  (Admin: Einordnung ändern) ─────
// Zugangslevel (public/nda/approved) und/oder Bezeichnung nachträglich anpassen.
// Kategorie (teaser/im/dataroom) wird passend zum access_level mitgeführt.
router.patch('/:projectId/:docId', ...isAdmin, amMandat, wrap(async (req, res) => {
  const { projectId, docId } = req.params;
  const { access_level, description } = req.body;
  const doc = await db.get('SELECT * FROM documents WHERE id = ? AND project_id = ?', [docId, projectId]);
  if (!doc) return res.status(404).json({ success: false, error: 'Dokument nicht gefunden' });

  const levelToCategory = { public: 'teaser', nda: 'im', approved: 'dataroom' };
  const newLevel = ['public', 'nda', 'approved'].includes(access_level) ? access_level : doc.access_level;
  const newCategory = levelToCategory[newLevel] || doc.category;

  // Bezeichnung ändern: Das ist der Name, den Interessenten sehen, er muss
  // unabhängig vom hochgeladenen Dateinamen korrigierbar sein. Pfadangaben und
  // Steuerzeichen fliegen raus, die Endung der echten Datei bleibt erhalten
  // (sonst öffnet der Browser die Datei falsch).
  let newName = null;
  if (typeof req.body.filename === 'string') {
    const clean = String(req.body.filename)
      .replace(/[/\\]/g, '_')                 // keine Pfadangaben
      .replace(/[\u0000-\u001F\u007F]/g, '')   // keine Steuerzeichen
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 160);
    if (!clean) return res.status(400).json({ success: false, error: 'Die Bezeichnung darf nicht leer sein.' });

    const ext = (doc.filename.match(/\.[A-Za-z0-9]{1,8}$/) || [''])[0];
    newName = (ext && !clean.toLowerCase().endsWith(ext.toLowerCase())) ? clean + ext : clean;
  }

  // Beschränkung (feingranular) optional mitsetzen.
  const newRestricted = req.body.restricted === undefined ? null : (req.body.restricted ? 1 : 0);

  await db.run(
    `UPDATE documents SET
       filename = COALESCE(?, filename),
       access_level = ?, category = ?,
       description = COALESCE(?, description),
       restricted = COALESCE(?, restricted)
     WHERE id = ?`,
    [newName, newLevel, newCategory, description ?? null, newRestricted, docId]
  );

  const changes = [];
  if (newName && newName !== doc.filename) changes.push(`Name: „${doc.filename}" → „${newName}"`);
  if (newLevel !== doc.access_level) changes.push(`Zugang: ${doc.access_level} → ${newLevel}`);
  if (description != null && description !== doc.description) changes.push('Beschreibung geändert');

  db.auditLog(req.user.id, 'UPDATE_DOCUMENT', 'document', docId,
    changes.length ? changes.join(' · ') : `${doc.filename}: unverändert`, req.ip);
  res.json({
    success: true,
    data: {
      message: 'Dokument aktualisiert',
      filename: newName || doc.filename,
      access_level: newLevel, category: newCategory,
    },
  });
}));

// ── Feingranulare Freigaben je Dokument (Admin) ────────────────────────────
// Wer darf ein beschränktes Dokument sehen (read) oder herunterladen (download).
router.get('/:projectId/:docId/grants', ...isAdmin, wrap(async (req, res) => {
  const { projectId, docId } = req.params;
  const doc = await db.get('SELECT id, filename, COALESCE(restricted,0) AS restricted FROM documents WHERE id = ? AND project_id = ?', [docId, projectId]);
  if (!doc) return res.status(404).json({ success: false, error: 'Dokument nicht gefunden' });
  const rows = await db.all('SELECT id, subject_type, subject_ref, level FROM document_grants WHERE document_id = ?', [docId]);
  // Anzeigenamen je Subjekt auflösen.
  const userIds = rows.filter(g => g.subject_type === 'user').map(g => Number(g.subject_ref)).filter(Boolean);
  const groupIds = rows.filter(g => g.subject_type === 'group').map(g => Number(g.subject_ref)).filter(Boolean);
  const users = userIds.length ? await db.all(`SELECT id, first_name || ' ' || last_name AS name, email FROM users WHERE id IN (${userIds.map(() => '?').join(',')})`, userIds) : [];
  const groups = groupIds.length ? await db.all(`SELECT id, name FROM safe_groups WHERE id IN (${groupIds.map(() => '?').join(',')})`, groupIds) : [];
  const uMap = Object.fromEntries(users.map(u => [String(u.id), u]));
  const gMap = Object.fromEntries(groups.map(g => [String(g.id), g.name]));
  const grants = rows.map(g => ({
    id: g.id, subject_type: g.subject_type, subject_ref: g.subject_ref, level: g.level,
    label: g.subject_type === 'user' ? (uMap[g.subject_ref] ? `${uMap[g.subject_ref].name} (${uMap[g.subject_ref].email})` : `Nutzer ${g.subject_ref}`)
      : g.subject_type === 'buyer_group' ? (BUYER_GROUP_LABEL[g.subject_ref] || g.subject_ref)
      : g.subject_type === 'party_all' ? 'Alle Beteiligten des Mandats'
      : (gMap[g.subject_ref] ? `Gruppe: ${gMap[g.subject_ref]}` : `Gruppe ${g.subject_ref}`),
  }));
  // Auswahllisten für die Freigabe.
  const recipients = await db.all(`
    SELECT u.id, u.first_name || ' ' || u.last_name AS name, u.email, i.stage
    FROM interests i JOIN users u ON u.id = i.buyer_id
    WHERE i.project_id = ? AND i.stage <> 'rejected' ORDER BY name`, [projectId]);
  const ownGroups = await db.all('SELECT id, name FROM safe_groups WHERE project_id = ? ORDER BY name', [projectId]).catch(() => []);
  res.json({ success: true, data: { restricted: doc.restricted === 1, grants, recipients, buyer_groups: BUYER_GROUPS.map(([k, l]) => ({ key: k, label: l })), groups: ownGroups } });
}));

router.post('/:projectId/:docId/grants', ...isAdmin, amMandat, wrap(async (req, res) => {
  const { projectId, docId } = req.params;
  const subjectType = SUBJECT_TYPES.includes(req.body.subject_type) ? req.body.subject_type : 'user';
  const level = ['read', 'download'].includes(req.body.level) ? req.body.level : 'read';
  const doc = await db.get('SELECT id FROM documents WHERE id = ? AND project_id = ?', [docId, projectId]);
  if (!doc) return res.status(404).json({ success: false, error: 'Dokument nicht gefunden' });

  // Subjekt-Referenz je Typ prüfen und normalisieren.
  let subjectRef = String(req.body.subject_ref == null ? '' : req.body.subject_ref);
  let userId = null;
  if (subjectType === 'user') {
    userId = Number(subjectRef);
    if (!userId) return res.status(400).json({ success: false, error: 'Person fehlt' });
    subjectRef = String(userId);
  } else if (subjectType === 'buyer_group') {
    if (!BUYER_GROUP_KEYS.includes(subjectRef)) return res.status(400).json({ success: false, error: 'Käufergruppe unbekannt' });
  } else if (subjectType === 'party_all') {
    subjectRef = '*';
  } else if (subjectType === 'group') {
    const g = await db.get('SELECT id FROM safe_groups WHERE id = ? AND project_id = ?', [Number(subjectRef), projectId]);
    if (!g) return res.status(400).json({ success: false, error: 'Gruppe nicht gefunden' });
    subjectRef = String(g.id);
  }

  await db.run(`
    INSERT INTO document_grants (tenant_id, document_id, subject_type, subject_ref, user_id, level, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (document_id, subject_type, subject_ref) DO UPDATE SET level = EXCLUDED.level`,
    [req.tenantId || 1, docId, subjectType, subjectRef, userId, level, req.user.id]);
  await db.run('UPDATE documents SET restricted = 1 WHERE id = ?', [docId]);
  db.auditLog(req.user.id, 'DOC_GRANT_SET', 'document', docId, `${subjectType}:${subjectRef} (${level})`, req.ip);
  res.status(201).json({ success: true, data: { subject_type: subjectType, subject_ref: subjectRef, level } });
}));

router.delete('/:projectId/:docId/grants/:grantId', ...isAdmin, amMandat, wrap(async (req, res) => {
  // v0.564: Das Dokument muss zu dem Mandat gehoeren, das in der Adresse
  // steht. Die Wache davor prueft das Mandat, nicht das Dokument.
  await db.run(
    `DELETE FROM document_grants WHERE id = ? AND document_id = ?
       AND document_id IN (SELECT id FROM documents WHERE project_id = ?)`,
    [req.params.grantId, req.params.docId, req.params.projectId]);
  db.auditLog(req.user.id, 'DOC_GRANT_REMOVED', 'document', req.params.docId, `grant ${req.params.grantId}`, req.ip);
  res.json({ success: true, data: { message: 'Freigabe entfernt' } });
}));

// ── POST /api/documents/:projectId/:docId/file  (Admin: Datei nachreichen/ersetzen) ──
// Hängt eine echte Datei an eine BESTEHENDE Dokumentzeile (z. B. vorbereitete
// Teaser-/IM-Einträge ohne Datei). Bezeichnung, Beschreibung und Zugangslevel
// bleiben erhalten; Dateityp/-größe werden aktualisiert, alte Datei entfernt.
router.post('/:projectId/:docId/file', ...isAdmin, amMandat, mitFehlermeldung(upload.single('file'), 52428800), wrap(async (req, res) => {
  const { projectId, docId } = req.params;
  if (!req.file) return res.status(400).json({ success: false, error: 'Keine Datei hochgeladen' });

  const doc = await db.get('SELECT * FROM documents WHERE id = ? AND project_id = ?', [docId, projectId]);
  if (!doc) return res.status(404).json({ success: false, error: 'Dokument nicht gefunden' });

  const ablage = require('../utils/dateiAblage');
  const vorher = { storage_key: doc.storage_key, file_path: doc.file_path };
  const abgelegt = await ablage.ablegen(req.file.buffer, {
    projectId, bereich: 'dokumente', dateiname: doc.filename, mime: req.file.mimetype,
  });
  await db.run(
    `UPDATE documents
     SET storage_key = ?, file_path = NULL, file_type = ?, file_size = ?, storage_ref = ?, version = COALESCE(version, 1) + 1
     WHERE id = ?`,
    [abgelegt.storage_key, req.file.mimetype, abgelegt.size, abgelegt.storage_key, docId]
  );
  // Die alte Fassung aufraeumen, erst nachdem die neue sicher liegt.
  await ablage.entfernen(vorher);

  db.auditLog(req.user.id, 'UPLOAD_DOCUMENT_FILE', 'document', docId,
    `${doc.filename}: Datei hinterlegt (${req.file.originalname}, ${(req.file.size / 1024 / 1024).toFixed(2)} MB)`, req.ip);
  res.status(201).json({
    success: true,
    data: { id: Number(docId), filename: doc.filename, file_size: req.file.size, file_type: req.file.mimetype, has_file: 1 },
  });
}));

module.exports = router;
// v0.455: Die Zugriffsprüfung im CRM soll dieselbe Entscheidung sehen, die ein
// Download träfe. Deshalb wird die Prüfung hier mit herausgegeben, statt sie
// dort ein zweites Mal zu schreiben.
module.exports.checkDownloadAccess = checkDownloadAccess;
module.exports.docCategory = docCategory;
