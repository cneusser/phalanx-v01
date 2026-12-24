// ─────────────────────────────────────────────────────────────────────────────
// Sprint 8: Container-Safe (Ordner, Bilder, beliebige Dateien je Mandat).
// Zugriff: ausschließlich Admin + Projekt-Pfleger (can_manage). KEIN Investor.
// Speicher über StorageProvider (local | s3/R2), per ENV umschaltbar.
// ─────────────────────────────────────────────────────────────────────────────
const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const db = require('../db/database');
const wrap = require('../utils/asyncHandler');
const { authenticate } = require('../middleware/auth');
const { getStorage } = require('../providers/storage');
const { mitFehlermeldung } = require('../utils/hochladen');
const router = express.Router();

const scoped = (req, fn) => (req.tenantId && req.tenantId !== 1) ? db.withTenant(req.tenantId, fn) : fn(db);
const TRASH_DAYS = 30;

// Sprint 19: Rollentrennung: Pflegende dürfen alles, BETRACHTER nur lesen.
const access = require('../utils/projectAccess');
const getFn = (req) => (sql, p) => scoped(req, (t) => t.get(sql, p));

async function canManage(req, projectId) {
  return access.canManage(getFn(req), req.user, projectId);
}
// Schreib-/Löschzugriff (Upload, Ordner, Papierkorb, Publish), nur Pflegende.
async function guard(req, res) {
  if (!(await canManage(req, req.params.projectId))) {
    res.status(403).json({ success: false, error: 'Kein Schreibzugriff auf den Safe dieses Mandats' });
    return false;
  }
  return true;
}
// ── Datenraum-Zugang (v0.392) ───────────────────────────────────────────────
// Der Safe ist zugleich der Datenraum. Neben dem Mandatsteam lesen ihn auch
// Käufer, sobald ihr Zugang persönlich freigegeben wurde (Stufe dataroom).
// Für Käufer entscheidet zusätzlich die Sichtbarkeitslogik, was sie sehen.
const sichtbarkeit = require('../utils/safeVisibility');
// v0.455: Der Käufer-Zweig liegt jetzt in utils/datenraumSicht.js, damit die
// Zugriffsprüfung im CRM dieselbe Logik aufruft statt sie nachzubauen. Eine
// Nachbildung würde prüfen, was sie selbst annimmt, und nicht, was die Anlage
// tut.
const sicht = require('../utils/datenraumSicht');
const alleFn = (req) => (sql, p) => scoped(req, (t) => t.all(sql, p));

async function leseKontext(req, projectId) {
  if (await access.canView(getFn(req), req.user, projectId)) return { pfleger: true };
  const k = await sicht.kaeuferKontext(req.user, projectId, alleFn(req));
  if (!k.offen) return null;
  // v0.482: `stufe` muss mit. Hier stand vorher eine von Hand
  // zusammengesetzte Kopie des Kontexts, und die liess genau dieses Feld
  // liegen. `bewerteFuer` fiel deshalb auf seinen Standardwert zurueck, und
  // der war „dataroom", also die hoechste Stufe. Wirkung: Wer ein Mandat nur
  // angefragt hatte, lud Memorandum und Datenraum herunter.
  //
  // Gefunden hat das der Pruefstand, Drehbuch Punkt 2.5. Im Quelltext war es
  // nicht zu sehen: Beide Dateien waren fuer sich richtig.
  //
  // Deshalb wird der Kontext jetzt weitergegeben und nicht nachgebaut. Was
  // `kaeuferKontext` hinzufuegt, kommt damit automatisch mit.
  return { ...k, pfleger: false };
}

// Bewertung des gesamten Baums für einen Käufer. Für Pflegende: null (keine Grenzen).
async function bewertungFuer(req, projectId, ktx) {
  if (!ktx || ktx.pfleger) return null;
  const b = await sicht.bewerteFuer(ktx, projectId, alleFn(req));
  return b ? b.bewertung : null;
}

// Lesezugriff (Liste, Baum, Download, Speicherverbrauch): Team, Betrachter und
// freigegebene Käufer. Legt req.safeKtx und req.safeBew für die Route bereit.
async function guardRead(req, res) {
  const ktx = await leseKontext(req, req.params.projectId);
  if (!ktx) {
    res.status(403).json({ success: false, error: 'Kein Zugriff auf den Datenraum dieses Mandats' });
    return false;
  }
  req.safeKtx = ktx;
  req.safeBew = await bewertungFuer(req, req.params.projectId, ktx);
  return true;
}

// Darf dieses Objekt gesehen bzw. geladen werden? Für Pflegende immer ja.
function darfObjekt(req, itemId, aktion = 'view') {
  if (!req.safeBew) return true;
  const b = req.safeBew.get(Number(itemId));
  if (!b || b.gesperrt) return false;
  return aktion === 'download' ? b.download === true : true;
}

// ── Der besondere Schutz des Clean Teams (v0.562) ──────────────────────────
//
// Vertrauliches wird angesehen, nicht mitgenommen. Was ein Käufer im Clean
// Team sieht, bekommt er mit Wasserzeichen auf seinen Namen und mit einem
// Eintrag im Protokoll. Die Datei selbst verlässt die Plattform nicht.
//
// Das steht an vier Ausgängen, nicht an einem: Download, Vorschau, Archiv und
// die Freigabe. Ein Schutz, der nur im Freigabefenster sitzt, hängt daran,
// dass niemand das falsche von zwei Wahlfeldern anklickt.
//
// Für das Haus gilt es nicht: Wer das Mandat führt, muss die Unterlagen
// bearbeiten können. Jeder Zugriff steht im Protokoll.
async function istVertraulichesObjekt(req, projectId, itemId) {
  const alle = await scoped(req, (t) => t.all(
    'SELECT id, parent_id, confidential FROM safe_items WHERE project_id = ? AND deleted_at IS NULL',
    [projectId]));
  return sichtbarkeit.istVertraulich(alle, itemId);
}

function istKaeufer(req) {
  return !!req.safeBew;
}

// Revisionssichere Zugriffs-Dokumentation (Ansicht/Download) je Datei.
async function logSafeAccess(req, projectId, itemId, action) {
  await scoped(req, (t) => t.run(
    `INSERT INTO safe_access_log (tenant_id, project_id, item_id, user_id, action) VALUES (?, ?, ?, ?, ?)`,
    [req.tenantId || 1, projectId, itemId, req.user.id, action])).catch(() => {});
}

// ── Was hereindarf (v0.495) ────────────────────────────────────────────────
// Bis hierher stand hier kein `fileFilter`: Der Datenraum nahm jede Datei und
// jeden behaupteten Mimetype. routes/documents.js prueft seit v0.473 richtig,
// und beide Wege schreiben in denselben Baum. Jetzt pruefen beide gleich, aus
// derselben Liste (utils/dateitypen.js).
const dateitypen = require('../utils/dateitypen');
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024, files: 500 },
  fileFilter: dateitypen.multerFilter,
});

function rowOut(r) {
  return { id: r.id, name: r.name, is_folder: !!r.is_folder, parent_id: r.parent_id,
    position: Number(r.position || 0),
    size: Number(r.size || 0), mime: r.mime, version: r.version, checksum: r.checksum_sha256,
    uploaded_by: r.uploaded_by, created_at: r.created_at, deleted_at: r.deleted_at };
}

// Nächste freie Position (1..N) innerhalb eines Ordners.
async function nextPosition(req, projectId, parentId) {
  const r = await scoped(req, (t) => t.get(
    `SELECT COALESCE(MAX(position), 0) AS m FROM safe_items WHERE project_id = ? AND deleted_at IS NULL AND ${parentId == null ? 'parent_id IS NULL' : 'parent_id = ?'}`,
    parentId == null ? [projectId] : [projectId, parentId]));
  return (r ? Number(r.m) : 0) + 1;
}

// Ordner-Kette unter parent anlegen/auflösen (für Ordner-Uploads via relative Pfade)
async function ensureFolderPath(req, projectId, parentId, segments) {
  let pid = parentId || null;
  for (const seg of segments) {
    if (!seg) continue;
    // v0.519: Ohne Rücksicht auf Gross- und Kleinschreibung suchen. Sonst legt
    // ein Import „Finanzen" neben ein vorhandenes „finanzen", und beide sehen
    // in der Liste gleich aus.
    // v0.545: Ohne Ruecksicht auf ein fuehrendes Nummernpraefix suchen. Die
    // Oberflaeche blendet „1 ", „2. " und „3) " seit jeher aus, weil das eine
    // Sortierhilfe ist. Wurde hier mit Praefix verglichen, fand „1 Transaktion"
    // vom Laufwerk das vorhandene „Transaktion" nicht, und es entstand ein
    // zweiter Ordner, der in der Liste genauso hiess wie der erste.
    const { ordnerSchluessel } = require('../utils/abgleich');
    const geschwister = await scoped(req, (t) => t.all(
      `SELECT id, name FROM safe_items WHERE project_id = ? AND is_folder = 1 AND deleted_at IS NULL
        AND ${pid == null ? 'parent_id IS NULL' : 'parent_id = ?'}`,
      pid == null ? [projectId] : [projectId, pid]));
    const gesucht = ordnerSchluessel(seg);
    let f = (geschwister || []).find((g) => ordnerSchluessel(g.name) === gesucht) || null;
    if (!f) {
      const pos = await nextPosition(req, projectId, pid);
      const id = await scoped(req, (t) => t.insert(
        `INSERT INTO safe_items (tenant_id, project_id, parent_id, name, is_folder, position, uploaded_by) VALUES (?, ?, ?, ?, 1, ?, ?)`,
        [req.tenantId || 1, projectId, pid, seg, pos, req.user.id]));
      pid = id;
    } else pid = f.id;
  }
  return pid;
}

// ── Liste (ein Ordner) + Breadcrumb + Mandats-Info ──────────────────────────
router.get('/:projectId', authenticate, wrap(async (req, res) => {
  if (!(await guardRead(req, res))) return;
  const project = await scoped(req, (t) => t.get('SELECT id, codename, mandate_type, industry, status FROM projects WHERE id = ?', [req.params.projectId]));
  if (!project) return res.status(404).json({ success: false, error: 'Mandat nicht gefunden' });
  const pid = req.query.parent_id ? Number(req.query.parent_id) : null;
  // ── Ein gesperrter Ordner antwortet nicht (v0.563) ───────────────────────
  //
  // Gemessen, nicht vermutet: Wer die Kennung eines Ordners im Clean Team
  // einsetzte, bekam zwar keine Dateien, aber eine Antwort mit Brotkrumen,
  // und darin standen die Namen der Ordner auf dem Weg: „7 Clean Team /
  // 7.3 Verguetung". Kennungen sind fortlaufende Zahlen, also leicht
  // durchzuprobieren. Der Name eines Ordners ist schon eine Aussage.
  if (pid != null && req.safeBew) {
    const b = req.safeBew.get(Number(pid));
    if (!b || b.gesperrt) {
      return res.status(403).json({
        success: false,
        error: 'Für diesen Bereich liegt keine Freigabe vor. Bitte wenden Sie sich an Ihren Ansprechpartner.',
      });
    }
  }
  const items = await scoped(req, (t) => t.all(
    `SELECT * FROM safe_items WHERE project_id = ? AND deleted_at IS NULL AND ${pid == null ? 'parent_id IS NULL' : 'parent_id = ?'}
     ORDER BY position ASC, name ASC`,
    pid == null ? [req.params.projectId] : [req.params.projectId, pid]));
  // Breadcrumb mit Rang je Ebene (1..N), damit die Nummer strukturbasiert und
  // lückenrobust ist (Rang statt Rohposition).
  const crumbs = [];
  let cur = pid;
  while (cur) {
    const f = await scoped(req, (t) => t.get('SELECT id, name, parent_id, position FROM safe_items WHERE id = ?', [cur]));
    if (!f) break;
    const rk = await scoped(req, (t) => t.get(
      `SELECT COUNT(*)::int AS c FROM safe_items WHERE project_id = ? AND deleted_at IS NULL AND ${f.parent_id == null ? 'parent_id IS NULL' : 'parent_id = ?'} AND position < ?`,
      f.parent_id == null ? [req.params.projectId, f.position] : [req.params.projectId, f.parent_id, f.position]));
    crumbs.unshift({ id: f.id, name: f.name, number_index: (rk ? rk.c : 0) + 1 });
    cur = f.parent_id;
  }
  // Freigabestatus je Datei: liegt eine gleichnamige Datei im Datenraum (documents)?
  // Zugriffsebene: public (Teaser) < nda (IM) < approved (Datenraum).
  const docRows = await scoped(req, (t) => t.all('SELECT filename, access_level FROM documents WHERE project_id = ?', [req.params.projectId]));
  const pubMap = new Map();
  for (const d of docRows) if (!pubMap.has(d.filename)) pubMap.set(d.filename, d.access_level);
  // Strukturbasierte Nummer je Objekt: Präfix aus den Ebenen + laufender Rang.
  const prefix = crumbs.map(c => c.number_index).join('.');
  let idx = 0;
  const out = items.map(r => {
    idx += 1;
    const o = rowOut(r);
    o.number = prefix ? `${prefix}.${idx}` : String(idx);
    o.published_level = r.is_folder ? null : (pubMap.get(r.name) || null);
    o.confidential = Number(r.confidential || 0) === 1;
    return o;
  })
    // Käufer: nur sichtbare Objekte, mit Sperr- und Download-Kennzeichen.
    .filter((o) => !req.safeBew || req.safeBew.has(Number(o.id)))
    .map((o) => {
      if (!req.safeBew) return { ...o, gesperrt: false, darf_download: true };
      const b = req.safeBew.get(Number(o.id));
      return { ...o, gesperrt: b.gesperrt, darf_download: b.download };
    });
  // v0.401: Zwei Angaben, die der Datenraum oben anzeigt, damit sofort klar ist,
  // wie viel hier liegt und dass man alles in einem Zug holen kann. Dazu je
  // Ordner die Anzahl der Objekte darunter, wie im Dateimanager.
  const alleItems = await scoped(req, (t) => t.all(
    'SELECT id, parent_id, is_folder, storage_key, size FROM safe_items WHERE project_id = ? AND deleted_at IS NULL',
    [req.params.projectId]));
  const sichtbar = (i) => !req.safeBew || req.safeBew.has(Number(i.id));
  const ladbarF = (i) => (!req.safeBew ? true : (req.safeBew.get(Number(i.id)) || {}).download);
  const dateienAlle = alleItems.filter((i) => Number(i.is_folder) === 0 && i.storage_key && sichtbar(i) && ladbarF(i));
  const gesamtDateien = dateienAlle.length;
  const gesamtGroesse = dateienAlle.reduce((n, i) => n + Number(i.size || 0), 0);

  // Anzahl der Objekte je Ordner auf dieser Ebene (nur die sichtbaren).
  const kinderVon = new Map();
  for (const i of alleItems) {
    if (!sichtbar(i)) continue;
    const e = i.parent_id == null ? 0 : Number(i.parent_id);
    kinderVon.set(e, (kinderVon.get(e) || 0) + 1);
  }
  for (const o of out) if (o.is_folder) o.anzahl = kinderVon.get(Number(o.id)) || 0;

  res.json({ success: true, data: {
    items: out, breadcrumb: crumbs, parent_id: pid, project, nur_lesend: !!req.safeBew,
    gesamt_dateien: gesamtDateien, gesamt_groesse: gesamtGroesse,
  } });
}));

// ── Umsortieren (Position tauschen), Nummerierung ergibt sich neu ────────────
router.post('/:projectId/item/:id/move', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const dir = req.body.dir === 'down' ? 'down' : 'up';
  const item = await scoped(req, (t) => t.get(
    'SELECT id, parent_id, position FROM safe_items WHERE id = ? AND project_id = ? AND deleted_at IS NULL',
    [req.params.id, req.params.projectId]));
  if (!item) return res.status(404).json({ success: false, error: 'Objekt nicht gefunden' });
  const parentCond = item.parent_id == null ? 'parent_id IS NULL' : 'parent_id = ?';
  const base = item.parent_id == null ? [req.params.projectId] : [req.params.projectId, item.parent_id];
  const neighbor = await scoped(req, (t) => t.get(
    `SELECT id, position FROM safe_items WHERE project_id = ? AND deleted_at IS NULL AND ${parentCond}
       AND position ${dir === 'up' ? '<' : '>'} ? ORDER BY position ${dir === 'up' ? 'DESC' : 'ASC'} LIMIT 1`,
    [...base, item.position]));
  if (!neighbor) return res.json({ success: true, data: { moved: false } });
  await scoped(req, (t) => t.run('UPDATE safe_items SET position = ? WHERE id = ?', [neighbor.position, item.id]));
  await scoped(req, (t) => t.run('UPDATE safe_items SET position = ? WHERE id = ?', [item.position, neighbor.id]));
  res.json({ success: true, data: { moved: true } });
}));

// ── Ordnerbaum (alle Ordner, für Sidebar) ───────────────────────────────────
router.get('/:projectId/tree', authenticate, wrap(async (req, res) => {
  if (!(await guardRead(req, res))) return;
  const folders = await scoped(req, (t) => t.all(
    `SELECT id, name, parent_id FROM safe_items WHERE project_id = ? AND is_folder = 1 AND deleted_at IS NULL ORDER BY name`,
    [req.params.projectId]));
  const sichtbar = req.safeBew ? folders.filter((f) => req.safeBew.has(Number(f.id))) : folders;
  res.json({ success: true, data: sichtbar });
}));

// ── Ordner anlegen ──────────────────────────────────────────────────────────
router.post('/:projectId/folder', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const { name, parent_id } = req.body;
  if (!name || !String(name).trim()) return res.status(400).json({ success: false, error: 'Ordnername fehlt' });

  // ── Ein Name je Ebene (v0.519) ──────────────────────────────────────────
  //
  // Anlass, wörtlich: „Weiterhin ist es auch nicht sinnvoll, dass Ordnernamen
  // mehrmals vergeben werden können." Zwei gleichnamige Ordner nebeneinander
  // sind in einem Datenraum schlimmer als unordentlich: Niemand weiss mehr,
  // welcher der richtige ist, und eine Unterlage, die im falschen liegt, gilt
  // als nicht geliefert.
  //
  // Verglichen wird ohne Rücksicht auf Gross- und Kleinschreibung und ohne
  // Leerstellen am Rand, denn „Finanzen" und „finanzen " sind für einen
  // Menschen derselbe Ordner.
  const sauber = String(name).trim();
  const schonDa = await scoped(req, (t) => t.get(
    `SELECT id, name FROM safe_items
      WHERE project_id = ? AND is_folder = 1 AND deleted_at IS NULL
        AND lower(btrim(name)) = lower(btrim(?))
        AND ${parent_id ? 'parent_id = ?' : 'parent_id IS NULL'}`,
    parent_id ? [req.params.projectId, sauber, parent_id] : [req.params.projectId, sauber]));
  if (schonDa) {
    return res.status(409).json({
      success: false, code: 'ORDNER_GIBT_ES_SCHON',
      error: `An dieser Stelle gibt es bereits einen Ordner „${schonDa.name}". `
        + 'Zwei gleichnamige Ordner nebeneinander führen dazu, dass Unterlagen im falschen landen.',
      data: { id: schonDa.id },
    });
  }

  const pos = await nextPosition(req, req.params.projectId, parent_id || null);
  const id = await scoped(req, (t) => t.insert(
    `INSERT INTO safe_items (tenant_id, project_id, parent_id, name, is_folder, position, uploaded_by) VALUES (?, ?, ?, ?, 1, ?, ?)`,
    [req.tenantId || 1, req.params.projectId, parent_id || null, String(name).trim(), pos, req.user.id]));
  db.auditLog(req.user.id, 'SAFE_FOLDER_CREATE', 'safe_item', id, name, req.ip);
  res.json({ success: true, data: { id } });
}));

// ── Upload (mehrere Dateien; optional Ordnerbaum via relative Pfade) ─────────
/**
 * Was würde dieser Upload anrichten? (v0.519)
 *
 * Wird vor dem Hochladen gefragt und schreibt nichts. Der Browser schickt nur
 * Pfad, Grösse und Prüfsumme, also keine Inhalte: Der Plan steht, bevor ein
 * einziges Byte über die Leitung geht.
 */
router.post('/:projectId/upload/plan', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const { plan } = require('../utils/abgleich');
  const manifest = Array.isArray(req.body.manifest) ? req.body.manifest : [];
  if (manifest.length > 2000) {
    return res.status(400).json({ success: false, error: 'Mehr als 2000 Dateien auf einmal sind nicht vorgesehen.' });
  }
  res.json({ success: true, data: await plan(db, {
    projectId: req.params.projectId,
    parentId: req.body.parent_id ? Number(req.body.parent_id) : null,
    manifest,
    // v0.521: Die Ordnerliste gehört in den Plan. Ohne sie blieben leere Ordner
    // unsichtbar, und in einer frischen Gliederung sind das die meisten.
    ordner: Array.isArray(req.body.ordner) ? req.body.ordner : [],
  }) });
}));

router.post('/:projectId/upload', authenticate, mitFehlermeldung(upload.array('files', 500), 104857600), wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const projectId = req.params.projectId;
  const baseParent = req.body.parent_id ? Number(req.body.parent_id) : null;
  let paths = [];
  try { paths = JSON.parse(req.body.paths || '[]'); } catch {}
  // Optional: leere Ordner (Drag-and-drop) mitanlegen, auch ohne enthaltene Datei.
  let folderPaths = [];
  try { folderPaths = JSON.parse(req.body.folder_paths || '[]'); } catch {}

  // ── Eine Quelle für die Ordner (v0.519) ─────────────────────────────────
  //
  // Hier entstanden am 3. Dezember die flachen Dubletten: Der Upload kannte
  // zwei Quellen für dieselbe Wahrheit, die Dateipfade und daneben eine eigene
  // Ordnerliste. Stand in der Ordnerliste ein blosser Name, wo in den Pfaden
  // der volle stand, wurde derselbe Ordner zweimal angelegt, einmal richtig
  // eingehängt und einmal auf der Wurzel. Zwei Quellen für eine Wahrheit gehen
  // irgendwann auseinander.
  //
  // Ab jetzt zählt die Ordnerliste nur für Ordner, unter denen keine Datei
  // liegt. Alles andere ergibt sich aus den Dateipfaden selbst.
  const { nurLeereOrdner } = require('../utils/abgleich');
  folderPaths = nurLeereOrdner(folderPaths, paths);

  // v0.519: Je Pfad die Entscheidung des Menschen, aus dem Plan. Was nicht
  // genannt ist, wird übernommen; das ist der Fall ohne Konflikt.
  let entscheidungen = {};
  try { entscheidungen = JSON.parse(req.body.entscheidungen || '{}') || {}; } catch {}
  const belassen = (pfad) => String(entscheidungen[pfad] || '').toLowerCase() === 'belassen';

  const hasFiles = req.files && req.files.length;
  if (!hasFiles && !folderPaths.length) return res.status(400).json({ success: false, error: 'Keine Datei hochgeladen' });
  const storage = getStorage();
  const created = [];
  const uebersprungen = [];

  // Zuerst die (auch leeren) Ordnerpfade anlegen.
  for (const fp of folderPaths) {
    const segs = String(fp).split('/').filter(Boolean);
    if (segs.length) await ensureFolderPath(req, projectId, baseParent, segs);
  }

  for (let i = 0; i < (req.files ? req.files.length : 0); i++) {
    const file = req.files[i];
    const rel = paths[i] || file.originalname;      // z. B. "Unterordner/Datei.pdf"
    if (belassen(String(rel))) { uebersprungen.push(String(rel)); continue; }
    const parts = String(rel).split('/').filter(Boolean);
    const fileName = parts.pop();
    const parentId = await ensureFolderPath(req, projectId, baseParent, parts);

    // Versionierung bei Namenskollision im Zielordner
    const existing = await scoped(req, (t) => t.get(
      `SELECT MAX(version) AS v FROM safe_items WHERE project_id = ? AND is_folder = 0 AND name = ? AND deleted_at IS NULL AND ${parentId == null ? 'parent_id IS NULL' : 'parent_id = ?'}`,
      parentId == null ? [projectId, fileName] : [projectId, fileName, parentId]));
    const version = existing && existing.v ? Number(existing.v) + 1 : 1;

    const checksum = crypto.createHash('sha256').update(file.buffer).digest('hex');

    // ── Unveränderte Dateien werden nicht noch einmal abgelegt (v0.519) ────
    //
    // Anlass, wörtlich: „Es sollte nur die jeweiligen veränderten Dateien
    // aktualisiert werden." Bisher legte jeder Upload eine weitere Fassung an,
    // auch wenn Byte für Byte dasselbe ankam. Nach drei Durchläufen stand jede
    // Unterlage dreimal da, und welche die geltende ist, sah man ihr nicht an.
    //
    // Die Prüfung läuft gegen die Prüfsumme der jüngsten Fassung im Zielordner,
    // nicht gegen den Namen. Gleicher Inhalt heisst: nichts zu tun.
    const juengste = await scoped(req, (t) => t.get(
      `SELECT checksum_sha256 FROM safe_items
        WHERE project_id = ? AND is_folder = 0 AND name = ? AND deleted_at IS NULL
          AND ${parentId == null ? 'parent_id IS NULL' : 'parent_id = ?'}
        ORDER BY version DESC, id DESC LIMIT 1`,
      parentId == null ? [projectId, fileName] : [projectId, fileName, parentId]));
    if (juengste && juengste.checksum_sha256
        && String(juengste.checksum_sha256).toLowerCase() === checksum.toLowerCase()) {
      uebersprungen.push(String(rel));
      continue;
    }
    const ext = path.extname(fileName).toLowerCase();
    const key = `project_${projectId}/${uuidv4()}${ext}`;
    // v0.495: Gespeichert wird der Typ, der sich aus der Endung ergibt, nicht
    // die Behauptung des Absenders. Der Filter laesst nur Paare durch, die
    // zueinander passen; hier wird daraus der eine geltende Wert.
    const mime = file.geprueftMime || (dateitypen.pruefen(fileName, file.mimetype).mime) || 'application/octet-stream';
    await storage.put(key, file.buffer, mime);
    // Volltext für die Suche extrahieren (nur PDF, Fehler stören den Upload nicht)
    const contentText = await require('../utils/pdfText').extractIfPdf(file.buffer, mime, fileName);

    const pos = await nextPosition(req, projectId, parentId);
    const id = await scoped(req, (t) => t.insert(
      `INSERT INTO safe_items (tenant_id, project_id, parent_id, name, is_folder, position, storage_key, size, mime, checksum_sha256, version, uploaded_by, content_text)
       VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.tenantId || 1, projectId, parentId, fileName, pos, key, file.size, mime, checksum, version, req.user.id, contentText || null]));
    created.push({ id, name: fileName, version });
  }
  // Mandat im Log mit Codenamen (nicht mit der Projekt-Id) benennen und als
  // Projekt-Ressource ablegen, damit der Aktivitätslog das Mandat sauber auflöst.
  const proj = await scoped(req, (t) => t.get('SELECT codename FROM projects WHERE id = ?', [projectId])).catch(() => null);
  const label = proj && proj.codename ? proj.codename : `Mandat #${projectId}`;
  db.auditLog(req.user.id, 'SAFE_UPLOAD', 'project', projectId,
    `${created.length} Datei(en) in ${label}${uebersprungen.length ? `, ${uebersprungen.length} übersprungen` : ''}`, req.ip);
  res.json({ success: true, data: { created, uebersprungen } });
}));

// ─────────────────────────────────────────────────────────────────────────────
// Mehrere auf einmal (v0.520)
//
// Anlass, wörtlich: „Weiterhin wäre es schön, wenn ich mehrere Dateien
// auswählen kann (Alle, einzelne) und dann eine Sammelentscheidung im
// Datenraum treffen kann."
//
// Bei 72 Unterlagen in einem Mandat ist eine Handlung je Zeile keine
// Handhabung, sondern eine Geduldsprobe, und eine Geduldsprobe führt dazu,
// dass eine Freigabe eben nicht gesetzt wird.
//
// Drei Dinge halten die Sammelhandlung beisammen:
//
//   1. Eine feste Liste erlaubter Handlungen. Was nicht daraufsteht, geht
//      nicht, auch nicht mit erfundenen Angaben.
//   2. Jede Zeile läuft durch dieselbe Prüfung wie die Einzelhandlung. Eine
//      Sammelhandlung, die weniger prüft als der Einzelfall, ist ein
//      Schlupfloch mit Knopf.
//   3. Was scheitert, hält die übrigen nicht auf, wird aber einzeln
//      zurückgemeldet. „17 von 20" ohne die fehlenden drei wäre die Art
//      Erfolgsmeldung, die man erst Wochen später als falsch erkennt.
// ─────────────────────────────────────────────────────────────────────────────
const STAPEL_HANDLUNGEN = new Set(['vertraulich', 'oeffentlich', 'verschieben', 'loeschen']);

router.post('/:projectId/stapel', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const projectId = req.params.projectId;
  const { handlung } = req.body || {};
  const ids = Array.isArray(req.body.ids) ? req.body.ids.map(Number).filter(Number.isFinite) : [];

  if (!STAPEL_HANDLUNGEN.has(handlung)) {
    return res.status(400).json({ success: false, error: `Die Handlung „${handlung}" ist nicht vorgesehen.` });
  }
  if (!ids.length) return res.status(400).json({ success: false, error: 'Es ist nichts ausgewählt.' });
  if (ids.length > 500) {
    return res.status(400).json({ success: false, error: 'Mehr als 500 Objekte auf einmal sind nicht vorgesehen.' });
  }

  // Nur was wirklich zu diesem Mandat gehört. Eine fremde Kennung in der Liste
  // darf nicht dazu führen, dass in einem anderen Datenraum etwas geschieht.
  const objekte = await scoped(req, (t) => t.all(
    `SELECT id, name, is_folder, parent_id FROM safe_items
      WHERE project_id = ? AND deleted_at IS NULL AND id IN (${ids.map(() => '?').join(',')})`,
    [projectId, ...ids]));
  const bekannt = new Set(objekte.map((o) => Number(o.id)));
  const fehlschlaege = ids.filter((i) => !bekannt.has(i))
    .map((i) => ({ id: i, grund: 'Gibt es in diesem Mandat nicht.' }));

  let erledigt = 0;
  let zusatz = {};

  if (handlung === 'vertraulich' || handlung === 'oeffentlich') {
    const an = handlung === 'vertraulich';
    for (const o of objekte) {
      await scoped(req, (t) => t.run('UPDATE safe_items SET confidential = ? WHERE id = ?', [an ? 1 : 0, o.id]));
      erledigt += 1;
    }
    db.auditLog(req.user.id, an ? 'SAFE_CONFIDENTIAL_ON' : 'SAFE_CONFIDENTIAL_OFF', 'project', projectId,
      `Sammelhandlung: ${erledigt} Objekt(e)`, req.ip);
  }

  if (handlung === 'verschieben') {
    const zielRoh = req.body.parent_id;
    const ziel = (zielRoh === null || zielRoh === '' || zielRoh === undefined) ? null : Number(zielRoh);
    if (ziel != null && !Number.isFinite(ziel)) {
      return res.status(400).json({ success: false, error: 'Unbekannter Zielordner.' });
    }
    let zielName = 'Start';
    if (ziel != null) {
      const ordner = await scoped(req, (t) => t.get(
        'SELECT id, name FROM safe_items WHERE id = ? AND project_id = ? AND is_folder = 1 AND deleted_at IS NULL',
        [ziel, projectId]));
      if (!ordner) return res.status(400).json({ success: false, error: 'Das Ziel ist kein Ordner dieses Mandats.' });
      zielName = ordner.name;
    }

    for (const o of objekte) {
      // Dieselbe Prüfung wie beim Einzelfall: kein Ordner in sich selbst und
      // keiner in den eigenen Unterbaum. Ein solcher Zug würde einen Ast vom
      // Baum abtrennen, und er wäre nur noch in der Datenbank zu finden.
      if (ziel != null && Number(ziel) === Number(o.id)) {
        fehlschlaege.push({ id: o.id, name: o.name, grund: 'Ein Ordner kann nicht in sich selbst verschoben werden.' });
        continue;
      }
      if (ziel != null && o.is_folder) {
        const nachfahren = await descendantIds(req, projectId, o.id);
        if (nachfahren.map(Number).includes(Number(ziel))) {
          fehlschlaege.push({ id: o.id, name: o.name, grund: 'Ein Ordner kann nicht in einen seiner eigenen Unterordner verschoben werden.' });
          continue;
        }
      }
      const pos = await nextPosition(req, projectId, ziel);
      await scoped(req, (t) => t.run('UPDATE safe_items SET parent_id = ?, position = ? WHERE id = ?', [ziel, pos, o.id]));
      erledigt += 1;
    }
    zusatz = { ziel: zielName, parent_id: ziel };
    db.auditLog(req.user.id, 'SAFE_MOVE', 'project', projectId,
      `Sammelhandlung: ${erledigt} Objekt(e) nach ${zielName}`, req.ip);
  }

  if (handlung === 'loeschen') {
    // In den Papierkorb, wie beim Einzelfall. Endgültig wird nichts: Ein
    // Griff daneben bei zwanzig Zeilen auf einmal muss sich zurückholen
    // lassen.
    let objekteGesamt = 0;
    for (const o of objekte) {
      const nachfahren = await descendantIds(req, projectId, o.id);
      await scoped(req, (t) => t.run(
        `UPDATE safe_items SET deleted_at = now() WHERE project_id = ? AND id IN (${nachfahren.map(() => '?').join(',')})`,
        [projectId, ...nachfahren]));
      objekteGesamt += nachfahren.length;
      erledigt += 1;
    }
    zusatz = { objekte: objekteGesamt };
    db.auditLog(req.user.id, 'SAFE_DELETE', 'project', projectId,
      `Sammelhandlung: ${erledigt} Auswahl, ${objekteGesamt} Objekt(e) in den Papierkorb`, req.ip);
  }

  res.json({ success: true, data: { erledigt, fehlschlaege, ...zusatz } });
}));

// ── Umbenennen (Datei oder Ordner) ──────────────────────────────────────────
router.patch('/:projectId/item/:id', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const item = await scoped(req, (t) => t.get(
    'SELECT id, name, is_folder FROM safe_items WHERE id = ? AND project_id = ? AND deleted_at IS NULL',
    [req.params.id, req.params.projectId]));
  if (!item) return res.status(404).json({ success: false, error: 'Objekt nicht gefunden' });
  let clean = String(req.body.name || '')
    .replace(/[/\\]/g, '_')                      // keine Pfadangaben
    .replace(/[\u0000-\u001F\u007F]/g, '')       // keine Steuerzeichen
    .replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!clean) return res.status(400).json({ success: false, error: 'Der Name darf nicht leer sein.' });
  // Bei Dateien die Endung der Originaldatei erhalten (sonst öffnet der Browser falsch).
  if (!item.is_folder) {
    const ext = (item.name.match(/\.[A-Za-z0-9]{1,8}$/) || [''])[0];
    if (ext && !clean.toLowerCase().endsWith(ext.toLowerCase())) clean += ext;
  }
  // v0.519: Auch über das Umbenennen darf kein zweiter gleichnamiger Ordner auf
  // einer Ebene entstehen. Sonst wäre die Regel beim Anlegen nur eine Hürde,
  // um die man herumlaufen kann.
  if (item.is_folder) {
    const dieBesetzung = await scoped(req, (t) => t.get(
      `SELECT id FROM safe_items
        WHERE project_id = ? AND is_folder = 1 AND deleted_at IS NULL AND id <> ?
          AND lower(btrim(name)) = lower(btrim(?))
          AND ${item.parent_id ? 'parent_id = ?' : 'parent_id IS NULL'}`,
      item.parent_id
        ? [req.params.projectId, item.id, clean, item.parent_id]
        : [req.params.projectId, item.id, clean]));
    if (dieBesetzung) {
      return res.status(409).json({
        success: false, code: 'ORDNER_GIBT_ES_SCHON',
        error: `An dieser Stelle gibt es bereits einen Ordner „${clean}".`,
      });
    }
  }
  await scoped(req, (t) => t.run('UPDATE safe_items SET name = ? WHERE id = ?', [clean, item.id]));
  db.auditLog(req.user.id, 'SAFE_RENAME', 'safe_item', item.id, `${item.name} -> ${clean}`, req.ip);
  res.json({ success: true, data: { name: clean } });
}));

// ── Wo liegt dieses Dokument? ───────────────────────────────────────────────
//
// Anlass: Eine Q&A-Frage lautete sinngemäß „wo finde ich die Zahlen bis 2023".
// Die Antwort „im Informationsmemorandum" ist richtig und trotzdem unbrauchbar,
// wenn der Interessent danach durch 44 Ordner sucht. Ein Verweis soll zum
// Dokument führen, nicht zu seinem Namen.
//
// Diese Route liefert den Weg dorthin: die Kette der Ordner von oben bis zum
// Dokument. Sie unterliegt denselben Grenzen wie der Datenraum selbst. Wer das
// Dokument nicht sehen darf, bekommt es hier auch nicht genannt, denn schon der
// Name einer Datei kann eine Auskunft sein.
//
// Der Aufruf wird protokolliert wie eine Ansicht im Datenraum. Im
// Verkaufsprozess ist das die Grundlage dafür, sagen zu können, wer was wann
// gesehen hat.
router.get('/:projectId/item/:id/pfad', authenticate, wrap(async (req, res) => {
  if (!(await guardRead(req, res))) return;
  const projectId = req.params.projectId;
  const item = await scoped(req, (t) => t.get(
    'SELECT id, name, parent_id, is_folder FROM safe_items WHERE id = ? AND project_id = ? AND deleted_at IS NULL',
    [req.params.id, projectId]));
  if (!item) return res.status(404).json({ success: false, error: 'Das Dokument gibt es in diesem Mandat nicht mehr.' });
  if (!darfObjekt(req, item.id, 'view')) {
    return res.status(403).json({ success: false,
      error: 'Dieses Dokument ist für Sie derzeit nicht freigegeben. Bitte wenden Sie sich an Ihren Ansprechpartner.' });
  }

  // Von unten nach oben laufen und am Ende umdrehen. Die Zählung schützt vor
  // einer Kette, die sich im Kreis dreht.
  const kette = [];
  let lauf = item;
  const gesehen = new Set();
  while (lauf && lauf.parent_id != null && !gesehen.has(Number(lauf.id))) {
    gesehen.add(Number(lauf.id));
    const oben = await scoped(req, (t) => t.get(
      'SELECT id, name, parent_id FROM safe_items WHERE id = ? AND project_id = ? AND deleted_at IS NULL',
      [lauf.parent_id, projectId]));
    if (!oben) break;
    if (!darfObjekt(req, oben.id, 'view')) break;
    kette.unshift({ id: oben.id, name: oben.name });
    lauf = oben;
  }

  await logSafeAccess(req, projectId, item.id, 'view');
  res.json({ success: true, data: {
    id: item.id, name: item.name, is_folder: !!item.is_folder,
    parent_id: item.parent_id == null ? null : Number(item.parent_id),
    pfad: kette,
  } });
}));

// ── In einen anderen Ordner verschieben ─────────────────────────────────────
//
// Bisher gab es nur „eine Position hoch" und „eine Position runter". Wer eine
// Datei in einen anderen Ordner bringen wollte, musste sie erneut hochladen und
// die alte löschen. Das ist keine Ablage, das ist Abschreiben.
//
// Zwei Dinge werden geprüft, bevor etwas geschoben wird: Das Ziel muss ein
// Ordner desselben Mandats sein, und ein Ordner darf nicht in sich selbst
// wandern. Ohne die zweite Prüfung entsteht ein Ast, der sich selbst enthält,
// und der ist über den Baum nicht mehr erreichbar.
router.post('/:projectId/item/:id/verschieben', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const projectId = req.params.projectId;
  const item = await scoped(req, (t) => t.get(
    'SELECT id, name, parent_id, is_folder FROM safe_items WHERE id = ? AND project_id = ? AND deleted_at IS NULL',
    [req.params.id, projectId]));
  if (!item) return res.status(404).json({ success: false, error: 'Objekt nicht gefunden' });

  const zielRoh = req.body.parent_id;
  const ziel = (zielRoh === null || zielRoh === '' || zielRoh === undefined) ? null : Number(zielRoh);
  if (ziel != null && !Number.isFinite(ziel)) {
    return res.status(400).json({ success: false, error: 'Unbekannter Zielordner.' });
  }

  let zielName = 'Start';
  if (ziel != null) {
    const ordner = await scoped(req, (t) => t.get(
      'SELECT id, name FROM safe_items WHERE id = ? AND project_id = ? AND is_folder = 1 AND deleted_at IS NULL',
      [ziel, projectId]));
    if (!ordner) return res.status(400).json({ success: false, error: 'Das Ziel ist kein Ordner dieses Mandats.' });
    zielName = ordner.name;

    if (Number(ziel) === Number(item.id)) {
      return res.status(400).json({ success: false, error: 'Ein Ordner kann nicht in sich selbst verschoben werden.' });
    }
    // Kein Ordner in den eigenen Unterbaum: vom Ziel nach oben laufen.
    if (item.is_folder) {
      let lauf = ordner;
      const gesehen = new Set();
      while (lauf && lauf.parent_id != null && !gesehen.has(lauf.id)) {
        gesehen.add(lauf.id);
        if (Number(lauf.parent_id) === Number(item.id)) {
          return res.status(400).json({ success: false, error: 'Ein Ordner kann nicht in einen seiner eigenen Unterordner verschoben werden.' });
        }
        lauf = await scoped(req, (t) => t.get(
          'SELECT id, parent_id FROM safe_items WHERE id = ? AND project_id = ?', [lauf.parent_id, projectId]));
      }
    }
  }

  const pos = await nextPosition(req, projectId, ziel);
  await scoped(req, (t) => t.run('UPDATE safe_items SET parent_id = ?, position = ? WHERE id = ?', [ziel, pos, item.id]));
  db.auditLog(req.user.id, 'SAFE_MOVE', 'safe_item', item.id, `${item.name} → ${zielName}`, req.ip);
  res.json({ success: true, data: { moved: true, parent_id: ziel, ziel: zielName } });
}));

// ── Als vertraulich kennzeichnen (Clean Team) ───────────────────────────────
// Wirkt auf den ganzen Teilbaum: Was darunter liegt, ist ebenfalls vertraulich
// und damit für Käufer nur nach ausdrücklicher Einzelfreigabe sichtbar.
router.post('/:projectId/item/:id/vertraulich', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const item = await scoped(req, (t) => t.get(
    'SELECT id, name, is_folder FROM safe_items WHERE id = ? AND project_id = ? AND deleted_at IS NULL',
    [req.params.id, req.params.projectId]));
  if (!item) return res.status(404).json({ success: false, error: 'Objekt nicht gefunden' });
  const an = (req.body || {}).vertraulich !== false;
  await scoped(req, (t) => t.run('UPDATE safe_items SET confidential = ? WHERE id = ?', [an ? 1 : 0, item.id]));
  db.auditLog(req.user.id, an ? 'SAFE_CONFIDENTIAL_ON' : 'SAFE_CONFIDENTIAL_OFF', 'safe_item', item.id, item.name, req.ip);
  res.json({ success: true, data: { vertraulich: an } });
}));

// ── Download / Inline-Vorschau ──────────────────────────────────────────────
router.get('/:projectId/item/:id/download', authenticate, wrap(async (req, res) => {
  if (!(await guardRead(req, res))) return;
  const item = await scoped(req, (t) => t.get('SELECT * FROM safe_items WHERE id = ? AND project_id = ?', [req.params.id, req.params.projectId]));
  if (!item || item.is_folder || !item.storage_key) return res.status(404).json({ success: false, error: 'Datei nicht gefunden' });
  const inline = !!req.query.inline;
  // v0.562: Diese Route gibt die Datei unverändert heraus, auch mit `inline`.
  // Für Vertrauliches ist das der falsche Weg: Dort geht es nur über die
  // Vorschau, und die stempelt den Betrachter ins Papier.
  //
  // Die Prüfung steht vor der Freigabeprüfung, damit die Antwort den Grund
  // nennt. „Keine Freigabe" wäre hier irreführend: Es gibt eine, sie reicht
  // nur nicht zum Laden, und das soll der Käufer lesen können.
  if (istKaeufer(req) && await istVertraulichesObjekt(req, req.params.projectId, item.id)) {
    db.auditLog(req.user.id, 'SAFE_DOWNLOAD_ABGEWIESEN', 'safe_item', item.id,
      `${item.name}: vertraulich, nur Ansicht`, req.ip);
    return res.status(403).json({
      success: false,
      error: 'Dieses Dokument gehört zum Clean Team. Es lässt sich ansehen, aber nicht herunterladen.',
    });
  }
  if (!darfObjekt(req, item.id, inline ? 'view' : 'download')) {
    return res.status(403).json({ success: false, error: 'Für dieses Dokument liegt keine Freigabe vor.' });
  }
  const buf = await getStorage().get(item.storage_key);
  db.activityLog(req.user.id, inline ? 'SAFE_VIEW' : 'SAFE_DOWNLOAD', 'safe_item', item.id, req.ip);
  await logSafeAccess(req, Number(req.params.projectId), item.id, inline ? 'view' : 'download');
  // v0.495: Typ aus der Endung, `inline` nur fuer Typen, in denen ein Browser
  // nichts ausfuehren kann. Vorher ging der vom Hochladenden behauptete Typ
  // unveraendert zurueck, auf Wunsch sogar inline.
  dateitypen.kopfzeilen(res, item.name, item.mime, inline);
  res.send(buf);
}));

// Sichere Vorschau: PDFs werden mit Wasserzeichen auf den Betrachter gestempelt
// und nur zur Ansicht (inline) ausgeliefert. Andere Dateitypen unverändert inline.
// Zählt als Ansicht in der Zugriffs-Dokumentation.
// ── Der kurze Schlüssel für die Vorschau (v0.550) ──────────────────────────
//
// Ein Browser, der eine Adresse selbst öffnet, schickt keine
// Authorization-Kopfzeile mit. Deshalb bekam jeder, der auf „Ansehen" klickte,
// „Nicht authentifiziert" zu sehen, und zwar seit jeher.
//
// Diese Route stellt dafür einen Schlüssel aus, der zwei Minuten gilt und nur
// für dieses eine Objekt. Ausgestellt wird er auf dem gewöhnlichen Weg, also
// mit Kopfzeile und nach allen Prüfungen.
router.post('/:projectId/item/:id/vorschau-schluessel', authenticate, wrap(async (req, res) => {
  if (!(await guardRead(req, res))) return;
  const item = await scoped(req, (t) => t.get(
    'SELECT id, is_folder FROM safe_items WHERE id = ? AND project_id = ? AND deleted_at IS NULL',
    [req.params.id, req.params.projectId]));
  if (!item || item.is_folder) return res.status(404).json({ success: false, error: 'Datei nicht gefunden' });
  if (!darfObjekt(req, item.id, 'view')) {
    return res.status(403).json({ success: false, error: 'Für dieses Dokument liegt keine Freigabe vor.' });
  }
  const { erzeuge, GUELTIG_SEKUNDEN } = require('../utils/kurzschluessel');
  res.json({ success: true, data: {
    schluessel: erzeuge({ userId: req.user.id, projectId: req.params.projectId, itemId: item.id }),
    gueltig_sekunden: GUELTIG_SEKUNDEN,
  } });
}));

/**
 * Entweder die gewöhnliche Kopfzeile, oder der kurze Schlüssel aus der
 * Adresse. Der Schlüssel nennt nur, wer der Träger ist; alles Weitere prüft
 * die Route danach unverändert.
 */
async function authOderSchluessel(req, res, next) {
  if (req.headers.authorization) return authenticate(req, res, next);
  const { pruefe } = require('../utils/kurzschluessel');
  const d = pruefe(req.query.s, { projectId: req.params.projectId, itemId: req.params.id });
  if (!d) {
    return res.status(401).json({ success: false, error: 'Nicht authentifiziert' });
  }
  // Dieselbe Bedingung wie bei der gewöhnlichen Anmeldung: Ein gesperrtes
  // Konto kommt auch mit gültigem Schlüssel nicht hinein.
  const nutzer = await db.get('SELECT * FROM users WHERE id = ?', [d.userId]).catch(() => null);
  if (!nutzer || !nutzer.is_active) {
    return res.status(401).json({ success: false, error: 'Nicht authentifiziert' });
  }
  req.user = nutzer;
  req.tenantId = nutzer.tenant_id || 1;
  return next();
}

router.get('/:projectId/item/:id/preview', authOderSchluessel, wrap(async (req, res) => {
  if (!(await guardRead(req, res))) return;
  const item = await scoped(req, (t) => t.get('SELECT * FROM safe_items WHERE id = ? AND project_id = ?', [req.params.id, req.params.projectId]));
  if (!item || item.is_folder || !item.storage_key) return res.status(404).json({ success: false, error: 'Datei nicht gefunden' });
  if (!darfObjekt(req, item.id, 'view')) {
    return res.status(403).json({ success: false, error: 'Für dieses Dokument liegt keine Freigabe vor.' });
  }
  // v0.562: Bei Vertraulichem entscheidet sich hier, ob überhaupt etwas
  // herausgeht. Zwei Dinge sind anders als beim übrigen Bestand.
  const vertraulich = istKaeufer(req) && await istVertraulichesObjekt(req, req.params.projectId, item.id);
  const isPdf = (item.mime || '').includes('pdf') || /\.pdf$/i.test(item.name || '');
  if (vertraulich && !isPdf) {
    // Ein Wasserzeichen gibt es nur für PDF. Eine Tabelle ginge unverändert
    // heraus, und „inline" heisst beim Tabellenblatt ohnehin: gespeichert.
    return res.status(403).json({
      success: false,
      error: 'Dieses Dokument des Clean Teams lässt sich nur als PDF ansehen. Bitte wenden Sie sich an die Beratung.',
    });
  }
  let buf = await getStorage().get(item.storage_key);
  if (isPdf) {
    try {
      const { addWatermark } = require('../utils/watermark');
      buf = await addWatermark(buf, { name: `${req.user.first_name} ${req.user.last_name}`, email: req.user.email });
    } catch (e) {
      console.warn('Safe-Vorschau Wasserzeichen fehlgeschlagen:', e.message);
      // Bisher ging das Dokument dann ohne Stempel heraus. Bei Vertraulichem
      // ist das die falsche Richtung: Lieber keine Ansicht als eine ohne Spur.
      if (vertraulich) {
        return res.status(503).json({
          success: false,
          error: 'Die geschützte Ansicht liess sich gerade nicht erzeugen. Bitte später erneut versuchen.',
        });
      }
    }
  }
  db.activityLog(req.user.id, 'SAFE_VIEW', 'safe_item', item.id, req.ip);
  await logSafeAccess(req, Number(req.params.projectId), item.id, 'view');
  // v0.495: Dieselbe Regel wie beim Download. Was nicht inline darf, wird
  // heruntergeladen statt im Ursprung der Plattform geoeffnet.
  dateitypen.kopfzeilen(res, item.name, item.mime, true);
  res.send(buf);
}));

// ── Einheitliche Struktur (v0.404) ──────────────────────────────────────────
// Alle Mandate bekommen dieselbe Gliederung: sieben Bereiche, darunter je drei
// bis fünf Unterordner, nicht tiefer. Ohne `anwenden` kommt nur der Plan zurück,
// damit man vorher sieht, was passieren würde.
router.post('/:projectId/standard-struktur', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const projectId = Number(req.params.projectId);
  const umbau = require('../utils/datenraumUmbau');
  const q = {
    get: (sql, p) => scoped(req, (t) => t.get(sql, p)),
    all: (sql, p) => scoped(req, (t) => t.all(sql, p)),
    run: (sql, p) => scoped(req, (t) => t.run(sql, p)),
    insert: (sql, p) => scoped(req, (t) => t.insert(sql, p)),
  };

  if (!req.body || req.body.anwenden !== true) {
    const items = await q.all('SELECT id, parent_id, name, is_folder FROM safe_items WHERE project_id = ? AND deleted_at IS NULL', [projectId]);
    return res.json({ success: true, data: { vorschau: true, ...umbau.planen(items) } });
  }

  const ergebnis = await umbau.anwenden(q, { tenant: req.tenantId || 1, projectId, userId: req.user.id });
  db.auditLog(req.user.id, 'SAFE_STANDARD_STRUKTUR', 'project', projectId,
    `${ergebnis.angelegt} Ordner angelegt, ${ergebnis.verschoben} Dateien einsortiert, ${ergebnis.entfernt} leere Altordner entfernt`, req.ip);
  res.json({ success: true, data: { vorschau: false, ...ergebnis } });
}));

// Verzeichnisliste aus einem fremden Datenraum einlesen und zuordnen.
// Der Text kommt aus der Zwischenablage: eingerückte Liste, nummerierte Liste
// oder Pfade mit Schrägstrich. Zurück kommt, wohin jede Zeile gehören würde.
router.post('/:projectId/struktur-lesen', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const text = String((req.body || {}).text || '');
  if (text.trim().length < 3) return res.status(400).json({ success: false, error: 'Bitte fügen Sie die Verzeichnisliste ein.' });
  const { planAusListe, STRUKTUR } = require('../utils/datenraumStruktur');
  const plan = planAusListe(text);
  res.json({ success: true, data: { plan, struktur: STRUKTUR, offen: plan.filter((z) => !z.ziel).length } });
}));

// ── Struktur umbauen (v0.395) ───────────────────────────────────────────────
// Führt zwei nebeneinander gewachsene Gliederungen wieder zu einer zusammen und
// hält die Tiefe klein. Der Plan kommt als Text, je Zeile „Quelle => Ziel";
// verglichen wird ohne Nummernpräfix und ohne Groß- und Kleinschreibung.
// Anschließend wird aufgeräumt: nichts tiefer als zwei Ebenen, und Unterordner
// mit sehr wenigen Dateien lösen sich in ihren übergeordneten Ordner auf.
router.post('/:projectId/umstrukturieren', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const projectId = Number(req.params.projectId);
  const trocken = (req.body || {}).dry === true;
  const minDateien = Math.max(0, Number((req.body || {}).min_dateien ?? 3));
  const maxTiefe = Math.max(1, Number((req.body || {}).max_tiefe ?? 2));
  const aktionen = [];

  // v0.545: dieselbe Regel wie ueberall sonst, aus einer Datei.
  const { ordnerSchluessel: schluessel } = require('../utils/abgleich');

  const alle = await scoped(req, (t) => t.all(
    'SELECT id, parent_id, name, is_folder FROM safe_items WHERE project_id = ? AND deleted_at IS NULL', [projectId]));
  const oben = alle.filter((i) => i.parent_id == null && Number(i.is_folder) === 1);

  async function verschiebe(id, zielId) {
    const pos = await nextPosition(req, projectId, zielId);
    if (!trocken) await scoped(req, (t) => t.run('UPDATE safe_items SET parent_id = ?, position = ? WHERE id = ?', [zielId, pos, id]));
  }
  async function inPapierkorb(id) {
    if (!trocken) await scoped(req, (t) => t.run('UPDATE safe_items SET deleted_at = now() WHERE id = ?', [id]));
  }
  const kinderVon = (pid) => alle.filter((i) => Number(i.parent_id) === Number(pid));

  // 1. Plan anwenden: Inhalte der Quelle in das Ziel überführen, Quelle leeren.
  const zeilen = String((req.body || {}).plan || '').split('\n').map((z) => z.trim()).filter(Boolean);
  for (const z of zeilen) {
    const teile = z.split(/=>|->/);
    if (teile.length !== 2) { aktionen.push(`übersprungen (kein Pfeil): ${z}`); continue; }
    const q = schluessel(teile[0]); const zi = schluessel(teile[1]);
    const quelle = oben.find((f) => schluessel(f.name) === q);
    const ziel = oben.find((f) => schluessel(f.name) === zi);
    if (!quelle) { aktionen.push(`Quelle nicht gefunden: ${teile[0].trim()}`); continue; }
    if (!ziel) { aktionen.push(`Ziel nicht gefunden: ${teile[1].trim()}`); continue; }
    if (quelle.id === ziel.id) continue;
    for (const k of kinderVon(quelle.id)) {
      await verschiebe(k.id, ziel.id);
      k.parent_id = ziel.id;
    }
    await inPapierkorb(quelle.id);
    quelle.parent_id = -1;   // gilt ab jetzt als entfernt
    aktionen.push(`„${quelle.name}" aufgelöst nach „${ziel.name}"`);
  }

  // 2. Tiefe begrenzen: Was tiefer als maxTiefe liegt, wandert nach oben.
  const lebend = () => alle.filter((i) => Number(i.parent_id) !== -1);
  function tiefeVon(item) {
    let t = 1; let p = item.parent_id;
    const proId = new Map(alle.map((i) => [Number(i.id), i]));
    while (p != null && proId.has(Number(p)) && t < 20) { t += 1; p = proId.get(Number(p)).parent_id; }
    return t;
  }
  for (const it of lebend().slice().sort((a, b) => tiefeVon(b) - tiefeVon(a))) {
    if (tiefeVon(it) <= maxTiefe) continue;
    const proId = new Map(alle.map((i) => [Number(i.id), i]));
    // So weit hochziehen, bis die erlaubte Tiefe erreicht ist.
    let ziel = proId.get(Number(it.parent_id));
    while (ziel && tiefeVon(ziel) >= maxTiefe) ziel = proId.get(Number(ziel.parent_id));
    const zielId = ziel ? ziel.id : null;
    if (Number(it.is_folder) === 1) {
      // Ordner dieser Tiefe werden nicht behalten: Inhalte hoch, Hülle weg.
      for (const k of kinderVon(it.id)) { await verschiebe(k.id, zielId); k.parent_id = zielId; }
      await inPapierkorb(it.id);
      it.parent_id = -1;
      aktionen.push(`zu tiefer Ordner „${it.name}" aufgelöst`);
    } else {
      await verschiebe(it.id, zielId);
      it.parent_id = zielId;
    }
  }

  // 3. Sehr kleine Unterordner auflösen, damit die Darstellung ruhig bleibt.
  for (const f of lebend().filter((i) => Number(i.is_folder) === 1 && i.parent_id != null)) {
    const inhalt = kinderVon(f.id);
    if (inhalt.some((k) => Number(k.is_folder) === 1)) continue;      // enthält noch Ordner
    if (inhalt.length >= minDateien) continue;                        // groß genug
    for (const k of inhalt) { await verschiebe(k.id, f.parent_id); k.parent_id = f.parent_id; }
    await inPapierkorb(f.id);
    f.parent_id = -1;
    aktionen.push(`kleiner Ordner „${f.name}" (${inhalt.length}) aufgelöst`);
  }

  // 4. Positionen je Ebene neu vergeben, Ordner zuerst.
  if (!trocken) {
    const ebenen = new Set(lebend().map((i) => (i.parent_id == null ? 'null' : String(i.parent_id))));
    for (const e of ebenen) {
      const pid = e === 'null' ? null : Number(e);
      const rows = await scoped(req, (t) => t.all(
        `SELECT id FROM safe_items WHERE project_id = ? AND deleted_at IS NULL
          AND ${pid == null ? 'parent_id IS NULL' : 'parent_id = ?'}
          ORDER BY is_folder DESC, position ASC, id ASC`,
        pid == null ? [projectId] : [projectId, pid]));
      let p = 1;
      for (const r of rows) await scoped(req, (t) => t.run('UPDATE safe_items SET position = ? WHERE id = ?', [p++, r.id]));
    }
    db.auditLog(req.user.id, 'SAFE_UMSTRUKTURIERT', 'project', projectId, `${aktionen.length} Aktion(en)`, req.ip);
  }
  const verbleibendOben = lebend().filter((i) => i.parent_id == null && Number(i.is_folder) === 1).length;
  res.json({ success: true, data: { aktionen, anzahl: aktionen.length, ordner_oben: verbleibendOben, trocken } });
}));

// ── Doppelte Ordner zusammenfuehren (v0.545) ────────────────────────────────
//
// Anlass: Nach dem ersten vollstaendigen Upload des eigenen VDR stand jeder
// Bereich zweimal da. Die Ursache ist behoben, aber die entstandenen Paare
// bleiben stehen, und von Hand sind das sieben Ordner mit allem, was darunter
// haengt.
//
// Zusammengefuehrt wird in den aelteren Ordner, denn an dem haengen die
// Freigaben. Geloescht wird nichts: Eine Datei, die im Ziel schon Byte fuer
// Byte identisch liegt, wandert in den Papierkorb, alles andere wird
// verschoben. Geleerte Huellen gehen ebenfalls nur in den Papierkorb.
//
// Mit dry: true rechnet die Route nur und schreibt nichts.
router.post('/:projectId/ordner-zusammenfuehren', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const projectId = Number(req.params.projectId);
  const trocken = (req.body || {}).dry === true;
  const { ordnerSchluessel } = require('../utils/abgleich');

  const alle = await scoped(req, (t) => t.all(
    `SELECT id, parent_id, name, is_folder, checksum_sha256, version
       FROM safe_items WHERE project_id = ? AND deleted_at IS NULL ORDER BY id ASC`, [projectId]));
  const weg = new Set();                       // was in den Papierkorb geht
  const aktionen = [];
  const kinderVon = (pid) => alle.filter((i) => !weg.has(i.id)
    && (pid == null ? i.parent_id == null : Number(i.parent_id) === Number(pid)));

  async function verschiebe(id, zielId) {
    const eintrag = alle.find((i) => i.id === id);
    if (eintrag) eintrag.parent_id = zielId;
    if (trocken) return;
    const pos = await nextPosition(req, projectId, zielId);
    await scoped(req, (t) => t.run('UPDATE safe_items SET parent_id = ?, position = ? WHERE id = ?', [zielId, pos, id]));
  }
  async function inPapierkorb(id) {
    weg.add(id);
    if (!trocken) await scoped(req, (t) => t.run('UPDATE safe_items SET deleted_at = now() WHERE id = ?', [id]));
  }

  // Fuehrt quelle in ziel zusammen, rekursiv, damit nicht eine Ebene tiefer
  // dasselbe Paar wieder entsteht.
  async function fuehreZusammen(quelle, ziel, pfad) {
    for (const kind of kinderVon(quelle.id)) {
      const geschwister = kinderVon(ziel.id);
      if (Number(kind.is_folder) === 1) {
        const treffer = geschwister.find((g) => Number(g.is_folder) === 1
          && ordnerSchluessel(g.name) === ordnerSchluessel(kind.name));
        if (treffer) { await fuehreZusammen(kind, treffer, `${pfad}/${kind.name}`); continue; }
        await verschiebe(kind.id, ziel.id);
        aktionen.push(`Ordner verschoben: ${pfad}/${kind.name}`);
        continue;
      }
      const gleich = geschwister.find((g) => Number(g.is_folder) === 0
        && String(g.name).trim().toLowerCase() === String(kind.name).trim().toLowerCase()
        && g.checksum_sha256 && kind.checksum_sha256
        && String(g.checksum_sha256).toLowerCase() === String(kind.checksum_sha256).toLowerCase());
      if (gleich) {
        await inPapierkorb(kind.id);
        aktionen.push(`Dublette in den Papierkorb: ${pfad}/${kind.name}`);
        continue;
      }
      await verschiebe(kind.id, ziel.id);
      aktionen.push(`Datei verschoben: ${pfad}/${kind.name}`);
    }
    if (kinderVon(quelle.id).length === 0) {
      await inPapierkorb(quelle.id);
      aktionen.push(`Leere Hülle in den Papierkorb: ${pfad}`);
    }
  }

  // Ebene fuer Ebene, von oben nach unten.
  async function ebene(pid, pfad) {
    const ordner = kinderVon(pid).filter((i) => Number(i.is_folder) === 1);
    const gruppen = new Map();
    for (const o of ordner) {
      const k = ordnerSchluessel(o.name);
      if (!gruppen.has(k)) gruppen.set(k, []);
      gruppen.get(k).push(o);
    }
    for (const [, liste] of gruppen) {
      if (liste.length < 2) continue;
      const [ziel, ...quellen] = liste.sort((a, b) => a.id - b.id);
      for (const q of quellen) {
        aktionen.push(`„${q.name}" wird in „${ziel.name}" zusammengeführt`);
        await fuehreZusammen(q, ziel, `${pfad}/${q.name}`);
      }
    }
    for (const o of kinderVon(pid).filter((i) => Number(i.is_folder) === 1)) {
      await ebene(o.id, `${pfad}/${o.name}`);
    }
  }

  await ebene(null, '');

  if (!trocken && aktionen.length) {
    db.auditLog(req.user.id, 'SAFE_ORDNER_ZUSAMMENGEFUEHRT', 'project', projectId,
      `${aktionen.length} Aktion(en)`, req.ip);
  }
  res.json({ success: true, data: { aktionen, anzahl: aktionen.length, trocken } });
}));

// ── Speicher-Umzug auf Cloudflare R2 (v0.393) ───────────────────────────────
// Kopiert die Dateien des Mandats vom Volume in den S3-kompatiblen Speicher,
// in Stapeln, damit nichts in eine Zeitüberschreitung läuft. Nichts wird
// gelöscht: Die Ursprungsdatei bleibt liegen, bis Sie den Umzug abschließen.
router.post('/:projectId/speicher-umzug', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const projectId = Number(req.params.projectId);
  const grenze = Math.min(Math.max(Number((req.body || {}).limit) || 25, 1), 200);
  const trocken = (req.body || {}).dry === true;

  let paar;
  try { paar = require('../providers/storage').getProviderPaar(); }
  catch (e) { return res.status(400).json({ success: false, error: `Zielspeicher nicht konfiguriert: ${e.message}` }); }

  const items = await scoped(req, (t) => t.all(
    `SELECT id, name, storage_key, size FROM safe_items
      WHERE project_id = ? AND is_folder = 0 AND storage_key IS NOT NULL AND deleted_at IS NULL
      ORDER BY id`, [projectId]));

  let offen = 0, kopiert = 0, schonDa = 0, fehler = 0;
  const probleme = [];
  for (const it of items) {
    if (kopiert >= grenze) { offen++; continue; }
    try {
      if (await paar.s3.exists(it.storage_key).catch(() => false)) { schonDa++; continue; }
      if (trocken) { offen++; continue; }
      const buf = await paar.lokal.get(it.storage_key);
      if (!buf) { fehler++; probleme.push(`${it.name}: im Volume nicht gefunden`); continue; }
      await paar.s3.put(it.storage_key, buf, null);
      // Gegenprobe: Größe muss stimmen, sonst gilt die Datei als nicht umgezogen.
      const kontrolle = await paar.s3.get(it.storage_key).catch(() => null);
      if (!kontrolle || kontrolle.length !== buf.length) {
        fehler++; probleme.push(`${it.name}: Gegenprobe fehlgeschlagen`);
        continue;
      }
      kopiert++;
    } catch (e) {
      fehler++; probleme.push(`${it.name}: ${String(e.message).slice(0, 120)}`);
    }
  }
  if (!trocken && kopiert) {
    db.auditLog(req.user.id, 'SAFE_SPEICHER_UMZUG', 'project', projectId, `${kopiert} Datei(en) nach R2 kopiert`, req.ip);
  }
  res.json({ success: true, data: { gesamt: items.length, kopiert, schon_da: schonDa, offen, fehler, probleme: probleme.slice(0, 10), trocken } });
}));

// ── Datenraum-Dokumente in den Safe-Baum übernehmen (v0.392) ────────────────
// Einmalige Überführung: Dokumente aus der flachen Datenraum-Tabelle wandern mit
// ihrem Ordnerpfad in den Safe. Idempotent: Was im Zielordner schon gleich heißt,
// wird übersprungen. Die Ursprungsdokumente bleiben unangetastet.
router.post('/:projectId/uebernehme-dokumente', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const projectId = Number(req.params.projectId);
  const trocken = (req.body || {}).dry === true;

  const docs = await scoped(req, (t) => t.all(
    `SELECT id, filename, folder, file_path, file_type, file_size, description, access_level
       FROM documents WHERE project_id = ? AND file_path IS NOT NULL ORDER BY folder NULLS FIRST, filename`,
    [projectId]));
  if (!docs.length) return res.json({ success: true, data: { uebernommen: 0, uebersprungen: 0, fehler: 0, hinweis: 'Keine Dokumente mit Datei vorhanden.' } });

  // Ordner im Safe anlegen oder finden (Pfad "1.3 Finanzen/1.3.2 BWA").
  const ordnerCache = new Map();
  async function ordnerFuer(pfad) {
    const rein = String(pfad || '').replace(/\\/g, '/').split('/').map((s) => s.trim()).filter(Boolean);
    let parent = null;
    let bisher = '';
    for (const teil of rein) {
      bisher = bisher ? `${bisher}/${teil}` : teil;
      if (ordnerCache.has(bisher)) { parent = ordnerCache.get(bisher); continue; }
      let vorhanden = await scoped(req, (t) => t.get(
        `SELECT id FROM safe_items WHERE project_id = ? AND is_folder = 1 AND deleted_at IS NULL AND name = ?
           AND ${parent == null ? 'parent_id IS NULL' : 'parent_id = ?'}`,
        parent == null ? [projectId, teil] : [projectId, teil, parent]));
      if (!vorhanden && !trocken) {
        const pos = await nextPosition(req, projectId, parent);
        // Ein Clean-Team-Ordner ist von Anfang an vertraulich, damit er nie
        // versehentlich offen steht.
        const vertraulich = /clean.?team/i.test(teil) ? 1 : 0;
        const id = await scoped(req, (t) => t.insert(
          `INSERT INTO safe_items (tenant_id, project_id, parent_id, name, is_folder, position, uploaded_by, confidential)
           VALUES (?, ?, ?, ?, 1, ?, ?, ?)`,
          [req.tenantId || 1, projectId, parent, teil, pos, req.user.id, vertraulich]));
        vorhanden = { id };
      }
      parent = vorhanden ? vorhanden.id : null;
      ordnerCache.set(bisher, parent);
    }
    return parent;
  }

  let uebernommen = 0, uebersprungen = 0, fehler = 0;
  for (const d of docs) {
    try {
      const zielOrdner = await ordnerFuer(d.folder);
      const schonDa = await scoped(req, (t) => t.get(
        `SELECT id FROM safe_items WHERE project_id = ? AND is_folder = 0 AND deleted_at IS NULL AND name = ?
           AND ${zielOrdner == null ? 'parent_id IS NULL' : 'parent_id = ?'}`,
        zielOrdner == null ? [projectId, d.filename] : [projectId, d.filename, zielOrdner]));
      if (schonDa) { uebersprungen++; continue; }
      if (trocken) { uebernommen++; continue; }

      const buf = fs.readFileSync(d.file_path);
      const key = `project_${projectId}/${uuidv4()}${path.extname(d.filename).toLowerCase()}`;
      await getStorage().put(key, buf, d.file_type || 'application/octet-stream');
      const pruef = crypto.createHash('sha256').update(buf).digest('hex');
      const text = (await require('../utils/pdfText').extractIfPdf(buf, d.file_type, d.filename).catch(() => null)) || null;
      const pos = await nextPosition(req, projectId, zielOrdner);
      await scoped(req, (t) => t.insert(
        `INSERT INTO safe_items (tenant_id, project_id, parent_id, name, is_folder, storage_key, size, mime, checksum_sha256, position, uploaded_by, content_text)
         VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`,
        [req.tenantId || 1, projectId, zielOrdner, d.filename, key, buf.length, d.file_type, pruef, pos, req.user.id, text]));
      uebernommen++;
    } catch (e) {
      console.warn(`Übernahme fehlgeschlagen (Dokument ${d.id}):`, e.message);
      fehler++;
    }
  }
  if (!trocken) {
    db.auditLog(req.user.id, 'SAFE_UEBERNAHME_DOKUMENTE', 'project', projectId,
      `${uebernommen} übernommen, ${uebersprungen} übersprungen, ${fehler} Fehler`, req.ip);
  }
  res.json({ success: true, data: { uebernommen, uebersprungen, fehler, trocken } });
}));

// ── Ordner als ZIP herunterladen (v0.392) ───────────────────────────────────
// Niemand soll fünfzig Dateien einzeln ziehen müssen. Für die Nachvollziehbarkeit
// wird trotzdem JEDE enthaltene Datei einzeln protokolliert, nicht nur das Archiv.
// Gesperrte und nicht freigegebene Objekte bleiben draußen.
// ── Archiv ausliefern ───────────────────────────────────────────────────────
// Gemeinsame Mechanik fuer drei Faelle: ein Ordner, eine Auswahl aus der Liste
// und der ganze Datenraum. Zusammengefasst, weil Protokollierung und
// Rechtepruefung in allen drei Faellen dieselben sein muessen.
//
// `wurzelId` = null bedeutet: ab der Wurzel, also der gesamte sichtbare Bestand.
// `nurIds` (optional) schraenkt auf ausgewaehlte Objekte ein; ein ausgewaehlter
// Ordner nimmt alles Freigegebene darunter mit.
async function archivAusgeben(req, res, { wurzelId = null, nurIds = null, titel = 'Datenraum', vertraulich = 'ohne' }) {
  const projectId = Number(req.params.projectId);
  const alle = await scoped(req, (t) => t.all(
    'SELECT id, parent_id, name, is_folder, storage_key, mime, confidential FROM safe_items WHERE project_id = ? AND deleted_at IS NULL',
    [projectId]));

  // ── Vertrauliches ist auch für das eigene Haus nicht der Standard (v0.552)
  //
  // Anlass, sinngemäss: „wenn ich alle Dokumente runterlade, kann das
  // Clean-Team-Verzeichnis ungesichert heruntergeladen werden."
  //
  // Nach aussen war die Grenze dicht, der Prüfstand misst das in drei Wegen.
  // Nach innen nicht: Wer zum Team gehört, zog mit einem Klick alles auf
  // seinen Rechner, Gehaltslisten eingeschlossen. Ab da weiss die Plattform
  // nichts mehr davon, und der Ordner „Downloads" ist kein Datenraum.
  //
  // Drei Zustände, und der mittlere ist der neue Standard:
  //
  //   'ohne'  vertrauliche Zweige bleiben draussen (Standard)
  //   'nur'   ausschliesslich die vertraulichen Zweige, eigenes Paket
  //   'alles' wie früher, nur noch auf ausdrückliche Wahl
  //
  // Für Käufer ändert sich nichts: Ihre Bewertung hat Vertrauliches ohnehin
  // nie freigegeben, und sie kommt hier unverändert zum Zug.
  const vertraulicheIds = new Set();
  {
    const proId = new Map(alle.map((i) => [Number(i.id), i]));
    const istVertraulich = (i) => {
      let k = i; let schutz = 0;
      while (k && schutz++ < 50) {
        if (Number(k.confidential || 0) === 1) return true;
        k = k.parent_id == null ? null : proId.get(Number(k.parent_id));
      }
      return false;
    };
    for (const i of alle) if (istVertraulich(i)) vertraulicheIds.add(Number(i.id));
  }

  // Welche Dateien duerfen mit? Fuer Pflegende alles, fuer Kaeufer entscheidet
  // die Sichtbarkeitsbewertung.
  const ladbar = (ordnerId) => {
    if (req.safeBew) return sichtbarkeit.ladbareDateienUnter(alle, req.safeBew, ordnerId);
    // Pflegende duerfen alles unterhalb des Startpunkts.
    const drin = new Set();
    const unter = (pid) => {
      const ziel = pid == null ? null : Number(pid);
      for (const i of alle) {
        const eltern = i.parent_id == null ? null : Number(i.parent_id);
        if (eltern !== ziel) continue;
        if (Number(i.is_folder) === 1) unter(Number(i.id));
        else if (i.storage_key) drin.add(Number(i.id));
      }
    };
    unter(ordnerId);
    return alle.filter((i) => drin.has(Number(i.id)));
  };

  let dateien;
  if (Array.isArray(nurIds) && nurIds.length) {
    const gewaehlt = new Set(nurIds.map(Number));
    const gesammelt = new Map();
    for (const i of alle) {
      if (!gewaehlt.has(Number(i.id))) continue;
      if (Number(i.is_folder) === 1) for (const f of ladbar(Number(i.id))) gesammelt.set(Number(f.id), f);
      else if (i.storage_key) gesammelt.set(Number(i.id), i);
    }
    // Einzeln gewaehlte Dateien noch gegen die Freigabe pruefen.
    const erlaubt = new Set(ladbar(wurzelId).map((f) => Number(f.id)));
    dateien = [...gesammelt.values()].filter((f) => erlaubt.has(Number(f.id)) || !req.safeBew);
  } else {
    dateien = ladbar(wurzelId);
  }

  // v0.552: Jetzt erst die Trennung. Sie greift nach der Rechteprüfung, nicht
  // statt ihrer: Was ein Käufer ohnehin nicht bekommt, wird hier nicht wieder
  // hereingeholt.
  //
  // v0.562: Für Käufer gibt es die Wahl gar nicht. Was sie schicken, ändert
  // nichts: Vertrauliches bleibt draussen. Die Bewertung sieht das genauso,
  // aber ein Schutz, der an einer Stelle hängt, ist keiner.
  const wunsch = istKaeufer(req) ? 'ohne' : vertraulich;
  if (wunsch === 'ohne') dateien = dateien.filter((f) => !vertraulicheIds.has(Number(f.id)));
  else if (wunsch === 'nur') dateien = dateien.filter((f) => vertraulicheIds.has(Number(f.id)));

  if (!dateien.length) {
    return res.status(404).json({
      success: false,
      error: wunsch === 'nur'
        ? 'Keine vertraulichen Dateien in diesem Bereich.'
        : 'Keine freigegebenen Dateien zum Herunterladen.',
    });
  }

  // Pfad im Archiv: Ordnerstruktur ab der Wurzel des Archivs erhalten.
  const proId = new Map(alle.map((i) => [Number(i.id), i]));
  const grenze = wurzelId == null ? null : Number(wurzelId);
  const pfadVon = (item) => {
    const teile = [item.name];
    let p = item.parent_id == null ? null : Number(item.parent_id);
    while (p && p !== grenze) {
      const el = proId.get(p);
      if (!el) break;
      teile.unshift(el.name);
      p = el.parent_id == null ? null : Number(el.parent_id);
    }
    return teile.join('/');
  };

  // v0.482: ueber utils/archiv.js, weil `archiver` in Fassung 8 keine
  // aufrufbare Funktion mehr ist. Der Pruefstand fand das als 500.
  const archiv = require('../utils/archiv').zipStrom({ zlib: { level: 6 } });
  const dateiname = `${String(titel).replace(/[^\p{L}\p{N}._ -]/gu, '_')}.zip`;
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(dateiname)}"`);
  archiv.on('error', (e) => { console.error('ZIP fehlgeschlagen:', e.message); try { res.destroy(); } catch { /* egal */ } });
  archiv.pipe(res);

  for (const f of dateien) {
    try {
      const buf = await getStorage().get(f.storage_key);
      archiv.append(buf, { name: pfadVon(f) });
      await scoped(req, (t) => t.run(
        `INSERT INTO safe_access_log (tenant_id, project_id, item_id, user_id, action, detail) VALUES (?, ?, ?, ?, 'download', ?)`,
        [req.tenantId || 1, projectId, f.id, req.user.id, `im Archiv "${titel}"`])).catch(() => {});
    } catch (e) {
      console.warn(`ZIP: Datei ${f.id} uebersprungen:`, e.message);
    }
  }
  db.activityLog(req.user.id, 'SAFE_DOWNLOAD_ZIP', 'safe_item', wurzelId || 0, req.ip);
  // v0.552: Welcher der drei Zustände galt, gehört ins Protokoll. Ein Archiv
  // mit Gehaltslisten darf sich später nicht von einem ohne unterscheiden
  // lassen, nur weil beide „SAFE_DOWNLOAD_ZIP" heissen.
  db.auditLog(req.user.id, wunsch === 'nur' ? 'SAFE_DOWNLOAD_ZIP_VERTRAULICH' : 'SAFE_DOWNLOAD_ZIP',
    'safe_item', wurzelId || 0,
    `${dateien.length} Datei(en) aus "${titel}", Vertrauliches: ${wunsch}`, req.ip);
  await archiv.finalize();
  return null;
}

// Auswahl oder ganzer Datenraum als Archiv (v0.401).
// Ohne `ids` wird alles gepackt, was die Person sehen und laden darf. Genau das
// hat bisher gefehlt: Auf der obersten Ebene gab es keinen Weg, alles zu holen.
router.post('/:projectId/zip', authenticate, wrap(async (req, res) => {
  if (!(await guardRead(req, res))) return;
  const ids = Array.isArray(req.body && req.body.ids) ? req.body.ids.map(Number).filter(Boolean) : null;
  const projekt = await scoped(req, (t) => t.get('SELECT codename FROM projects WHERE id = ?', [Number(req.params.projectId)])).catch(() => null);
  // v0.552: ohne (Standard), nur, alles. Ein unbekannter Wert ist der
  // strengste, nicht der bequemste.
  const gewuenscht = String((req.body && req.body.vertraulich) || 'ohne');
  const vertraulich = ['ohne', 'nur', 'alles'].includes(gewuenscht) ? gewuenscht : 'ohne';
  const titel = (ids && ids.length
    ? `Auswahl ${projekt ? projekt.codename : 'Datenraum'}`
    : `Datenraum ${projekt ? projekt.codename : ''}`.trim())
    + (vertraulich === 'nur' ? ', VERTRAULICH' : '');
  await archivAusgeben(req, res, { wurzelId: null, nurIds: ids, titel, vertraulich });
}));

router.get('/:projectId/folder/:id/zip', authenticate, wrap(async (req, res) => {
  if (!(await guardRead(req, res))) return;
  const projectId = Number(req.params.projectId);
  const ordner = await scoped(req, (t) => t.get(
    'SELECT * FROM safe_items WHERE id = ? AND project_id = ? AND deleted_at IS NULL', [req.params.id, projectId]));
  if (!ordner || !ordner.is_folder) return res.status(404).json({ success: false, error: 'Ordner nicht gefunden' });
  if (!darfObjekt(req, ordner.id, 'view')) {
    return res.status(403).json({ success: false, error: 'Für diesen Ordner liegt keine Freigabe vor.' });
  }

  const alle = await scoped(req, (t) => t.all(
    'SELECT id, parent_id, name, is_folder, storage_key, mime, confidential FROM safe_items WHERE project_id = ? AND deleted_at IS NULL',
    [projectId]));

  // Welche Dateien dürfen mit? Für Pflegende alles unterhalb, für Käufer die
  // Bewertung entscheiden lassen.
  let dateien;
  if (req.safeBew) {
    dateien = sichtbarkeit.ladbareDateienUnter(alle, req.safeBew, ordner.id);
  } else {
    const ids = new Set(await descendantIds(req, projectId, ordner.id));
    dateien = alle.filter((i) => Number(i.is_folder) === 0 && i.storage_key && ids.has(Number(i.id)));
  }

  // ── Auch hier gilt die Trennung (v0.552) ──────────────────────────────
  //
  // Wer den vertraulichen Bereich selbst als Archiv zieht, meint ihn auch:
  // Dann ist der Ordner die Wahl, und das Archiv traegt das im Namen. Liegt
  // dagegen irgendwo tiefer ein vertraulicher Zweig in einem sonst offenen
  // Ordner, bleibt er draussen, solange niemand ausdruecklich danach fragt.
  const proIdV = new Map(alle.map((i) => [Number(i.id), i]));
  const istVertraulich = (i) => {
    let k = i; let schutz = 0;
    while (k && schutz++ < 50) {
      if (Number(k.confidential || 0) === 1) return true;
      k = k.parent_id == null ? null : proIdV.get(Number(k.parent_id));
    }
    return false;
  };
  const ordnerVertraulich = istVertraulich(ordner);
  if (!ordnerVertraulich && String(req.query.vertraulich || 'ohne') !== 'alles') {
    dateien = dateien.filter((f) => !istVertraulich(f));
  }
  if (!dateien.length) return res.status(404).json({ success: false, error: 'Keine freigegebenen Dateien in diesem Ordner.' });

  // Pfad innerhalb des Archivs aufbauen (Ordnerstruktur bleibt erhalten).
  const proId = new Map(alle.map((i) => [Number(i.id), i]));
  const pfadVon = (item) => {
    const teile = [item.name];
    let p = item.parent_id == null ? null : Number(item.parent_id);
    while (p && p !== Number(ordner.id)) {
      const el = proId.get(p);
      if (!el) break;
      teile.unshift(el.name);
      p = el.parent_id == null ? null : Number(el.parent_id);
    }
    return teile.join('/');
  };

  // v0.482: ueber utils/archiv.js, weil `archiver` in Fassung 8 keine
  // aufrufbare Funktion mehr ist. Der Pruefstand fand das als 500.
  const archiv = require('../utils/archiv').zipStrom({ zlib: { level: 6 } });
  const dateiname = `${String(ordner.name).replace(/[^\p{L}\p{N}._ -]/gu, '_')}.zip`;
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(dateiname)}"`);
  archiv.on('error', (e) => { console.error('ZIP fehlgeschlagen:', e.message); try { res.destroy(); } catch { /* egal */ } });
  archiv.pipe(res);

  for (const f of dateien) {
    try {
      const buf = await getStorage().get(f.storage_key);
      archiv.append(buf, { name: pfadVon(f) });
      // Jede Datei einzeln ins Zugriffsprotokoll, mit Hinweis auf das Archiv.
      await scoped(req, (t) => t.run(
        `INSERT INTO safe_access_log (tenant_id, project_id, item_id, user_id, action, detail) VALUES (?, ?, ?, ?, 'download', ?)`,
        [req.tenantId || 1, projectId, f.id, req.user.id, `im Archiv "${ordner.name}"`])).catch(() => {});
    } catch (e) {
      console.warn(`ZIP: Datei ${f.id} übersprungen:`, e.message);
    }
  }
  db.activityLog(req.user.id, 'SAFE_DOWNLOAD_ZIP', 'safe_item', ordner.id, req.ip);
  db.auditLog(req.user.id, 'SAFE_DOWNLOAD_ZIP', 'safe_item', ordner.id, `${dateien.length} Datei(en) aus "${ordner.name}"`, req.ip);
  await archiv.finalize();
}));

// Zugriffsbericht (nur Pflegende/Admin): wer hat welche Datei wie oft angesehen
// oder heruntergeladen, und wann zuletzt.
router.get('/:projectId/access-report', authenticate, wrap(async (req, res) => {
  if (!(await canManage(req, req.params.projectId))) {
    return res.status(403).json({ success: false, error: 'Nur Pflegende sehen den Zugriffsbericht.' });
  }
  const projectId = req.params.projectId;
  const perUser = await scoped(req, (t) => t.all(`
    SELECT l.user_id, u.first_name || ' ' || u.last_name AS name, u.email, u.role,
           COUNT(*) FILTER (WHERE l.action = 'view')::int     AS views,
           COUNT(*) FILTER (WHERE l.action = 'download')::int AS downloads,
           COUNT(DISTINCT l.item_id)::int                     AS documents,
           MAX(l.created_at) AS last_access
    FROM safe_access_log l LEFT JOIN users u ON u.id = l.user_id
    WHERE l.project_id = ? GROUP BY l.user_id, u.first_name, u.last_name, u.email, u.role
    ORDER BY last_access DESC NULLS LAST`, [projectId]));
  const perItem = await scoped(req, (t) => t.all(`
    SELECT l.item_id, s.name,
           COUNT(*) FILTER (WHERE l.action = 'view')::int     AS views,
           COUNT(*) FILTER (WHERE l.action = 'download')::int AS downloads,
           COUNT(DISTINCT l.user_id)::int                     AS users,
           MAX(l.created_at) AS last_access
    FROM safe_access_log l LEFT JOIN safe_items s ON s.id = l.item_id
    WHERE l.project_id = ? GROUP BY l.item_id, s.name
    ORDER BY (COUNT(*) FILTER (WHERE l.action = 'download')) DESC, views DESC`, [projectId]));
  const recent = await scoped(req, (t) => t.all(`
    SELECT l.created_at, l.action, s.name AS item_name,
           u.first_name || ' ' || u.last_name AS user_name, u.email
    FROM safe_access_log l LEFT JOIN safe_items s ON s.id = l.item_id LEFT JOIN users u ON u.id = l.user_id
    WHERE l.project_id = ? ORDER BY l.created_at DESC LIMIT 100`, [projectId]));
  res.json({ success: true, data: { per_user: perUser, per_item: perItem, recent } });
}));

// ── Rekursiv alle Nachfahren-IDs sammeln ────────────────────────────────────
async function descendantIds(req, projectId, id) {
  const out = [Number(id)];
  let frontier = [Number(id)];
  while (frontier.length) {
    const kids = await scoped(req, (t) => t.all(
      `SELECT id FROM safe_items WHERE project_id = ? AND parent_id IN (${frontier.map(() => '?').join(',')})`,
      [projectId, ...frontier]));
    frontier = kids.map(k => k.id);
    out.push(...frontier);
  }
  return out;
}

// ── Soft-Delete → Papierkorb (Ordner rekursiv) ──────────────────────────────
router.delete('/:projectId/item/:id', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const ids = await descendantIds(req, req.params.projectId, req.params.id);
  await scoped(req, (t) => t.run(
    `UPDATE safe_items SET deleted_at = now() WHERE project_id = ? AND id IN (${ids.map(() => '?').join(',')})`,
    [req.params.projectId, ...ids]));
  db.auditLog(req.user.id, 'SAFE_DELETE', 'safe_item', req.params.id, `${ids.length} Objekt(e)`, req.ip);
  res.json({ success: true, data: { deleted: ids.length } });
}));

// ── Papierkorb-Liste ────────────────────────────────────────────────────────
router.get('/:projectId/trash', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const items = await scoped(req, (t) => t.all(
    `SELECT * FROM safe_items WHERE project_id = ? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT 500`,
    [req.params.projectId]));
  res.json({ success: true, data: items.map(rowOut) });
}));

// ── Wiederherstellen (aus Papierkorb) ───────────────────────────────────────
router.post('/:projectId/item/:id/restore', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const item = await scoped(req, (t) => t.get('SELECT * FROM safe_items WHERE id = ? AND project_id = ?', [req.params.id, req.params.projectId]));
  if (!item) return res.status(404).json({ success: false, error: 'Nicht gefunden' });
  // Falls Elternordner gelöscht ist → in die Wurzel zurückholen
  let newParent = item.parent_id;
  if (newParent) {
    const par = await scoped(req, (t) => t.get('SELECT deleted_at FROM safe_items WHERE id = ?', [newParent]));
    if (!par || par.deleted_at) newParent = null;
  }
  await scoped(req, (t) => t.run('UPDATE safe_items SET deleted_at = NULL, parent_id = ? WHERE id = ?', [newParent, item.id]));
  db.auditLog(req.user.id, 'SAFE_RESTORE', 'safe_item', item.id, null, req.ip);
  res.json({ success: true, data: { message: 'Wiederhergestellt' } });
}));

// ── Endgültig löschen (Storage + DB) ────────────────────────────────────────
router.delete('/:projectId/item/:id/purge', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const ids = await descendantIds(req, req.params.projectId, req.params.id);
  const files = await scoped(req, (t) => t.all(
    `SELECT storage_key FROM safe_items WHERE id IN (${ids.map(() => '?').join(',')}) AND storage_key IS NOT NULL`, ids));
  const storage = getStorage();
  for (const f of files) { try { await storage.delete(f.storage_key); } catch {} }
  await scoped(req, (t) => t.run(`DELETE FROM safe_items WHERE project_id = ? AND id IN (${ids.map(() => '?').join(',')})`, [req.params.projectId, ...ids]));
  db.auditLog(req.user.id, 'SAFE_PURGE', 'safe_item', req.params.id, `${ids.length} Objekt(e)`, req.ip);
  res.json({ success: true, data: { purged: ids.length } });
}));

// ── In Datenraum übernehmen, ohne zweite Kopie (v0.477) ────────────────────
//
// Bis v0.476 legte diese Stelle eine zweite physische Kopie auf dem Railway-
// Volume an: dieselbe Unterlage zweimal, einmal beim Speicheranbieter im
// Safe und einmal als Datei daneben. Zwei Kopien bedeuten zwei Schicksale.
// Wird im Safe geschwärzt, bleibt die Kopie ungeschwärzt; wird im Safe
// gelöscht, bleibt die Kopie liegen.
//
// Jetzt zeigt die Zeile in `documents` auf denselben Schlüssel wie das
// Safe-Objekt und merkt sich, woher sie stammt. Kopiert wird nichts mehr.

// Ordnerpfad eines Safe-Objekts aus der Elternkette (Namen, mit „/" verbunden).
async function folderPathOf(req, projectId, parentId) {
  const parts = [];
  let cur = parentId; let guard = 0;
  while (cur && guard++ < 50) {
    const f = await scoped(req, (t) => t.get('SELECT name, parent_id FROM safe_items WHERE id = ? AND project_id = ?', [cur, projectId]));
    if (!f) break;
    parts.unshift(f.name);
    cur = f.parent_id;
  }
  return parts.join('/');
}

// Eine Safe-Datei im Datenraum sichtbar machen. Dublettenschutz über den
// Dateinamen je Mandat, damit Sammel-Übernahmen nichts doppeln. Der
// Ordnerpfad wird aus der Safe-Struktur übernommen, damit der Käufer sich
// genauso durch Ordner klicken kann wie im Safe.
async function materializeToDocument(req, projectId, item, accessLevel, desc) {
  if (!item || item.is_folder || !item.storage_key) return { skipped: 'keine Datei' };
  const dup = await scoped(req, (t) => t.get('SELECT id FROM documents WHERE project_id = ? AND filename = ?', [projectId, item.name]));
  if (dup) return { skipped: 'bereits im Datenraum', document_id: dup.id };
  const folder = await folderPathOf(req, projectId, item.parent_id);
  // Den Volltext nur dann neu gewinnen, wenn der Safe ihn nicht schon hat.
  let contentText = item.content_text || null;
  if (!contentText) {
    try {
      const buf = await getStorage().get(item.storage_key);
      contentText = (await require('../utils/pdfText').extractIfPdf(buf, item.mime, item.name)) || null;
    } catch { /* ohne Volltext laesst sich die Datei trotzdem freigeben */ }
  }
  const docId = await scoped(req, (t) => t.insert(
    `INSERT INTO documents (project_id, filename, file_type, file_size, access_level, description, uploaded_by, storage_key, safe_item_id, folder, content_text)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [projectId, item.name, item.mime || 'application/octet-stream', item.size, accessLevel, desc || '', req.user.id,
     item.storage_key, item.id, folder || null, contentText]));
  // Das Safe-Objekt selbst traegt ab v0.478 die Stufe: Wer hier freigibt,
  // gibt den Eintrag im Baum frei und nicht nur eine zweite Zeile daneben.
  const { ausZugangsart } = require('../utils/safeStufe');
  await scoped(req, (t) => t.run(
    "UPDATE safe_items SET sichtbar_ab = ?, stand = 'freigegeben' WHERE id = ? AND project_id = ?",
    [ausZugangsart(accessLevel), item.id, projectId])).catch(() => {});
  return { document_id: docId };
}

router.post('/:projectId/item/:id/publish', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const item = await scoped(req, (t) => t.get('SELECT * FROM safe_items WHERE id = ? AND project_id = ? AND deleted_at IS NULL', [req.params.id, req.params.projectId]));
  if (!item || item.is_folder || !item.storage_key) return res.status(404).json({ success: false, error: 'Datei nicht gefunden' });
  const access_level = ['public', 'nda', 'approved'].includes(req.body.access_level) ? req.body.access_level : 'nda';
  const r = await materializeToDocument(req, req.params.projectId, item, access_level, req.body.description);
  if (r.skipped && !r.document_id) return res.status(400).json({ success: false, error: r.skipped });
  db.auditLog(req.user.id, 'SAFE_PUBLISH', 'document', r.document_id, `${item.name} (${access_level}) aus Safe`, req.ip);
  res.json({ success: true, data: { document_id: r.document_id, access_level, skipped: r.skipped || null } });
}));

// Sammel-Übernahme in den Datenraum: ein ganzer Ordner (rekursiv) oder alles.
router.post('/:projectId/publish-bulk', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const projectId = req.params.projectId;
  const access_level = ['public', 'nda', 'approved'].includes(req.body.access_level) ? req.body.access_level : 'nda';
  let files;
  if (req.body.all) {
    files = await scoped(req, (t) => t.all(
      'SELECT * FROM safe_items WHERE project_id = ? AND is_folder = 0 AND deleted_at IS NULL AND storage_key IS NOT NULL', [projectId]));
  } else if (req.body.item_id) {
    const folder = await scoped(req, (t) => t.get('SELECT id, is_folder FROM safe_items WHERE id = ? AND project_id = ? AND deleted_at IS NULL', [req.body.item_id, projectId]));
    if (!folder || !folder.is_folder) return res.status(400).json({ success: false, error: 'Kein Ordner angegeben' });
    const ids = await descendantIds(req, projectId, folder.id);
    if (!ids.length) return res.json({ success: true, data: { published: 0, skipped: 0 } });
    files = await scoped(req, (t) => t.all(
      `SELECT * FROM safe_items WHERE project_id = ? AND is_folder = 0 AND deleted_at IS NULL AND storage_key IS NOT NULL AND id IN (${ids.map(() => '?').join(',')})`,
      [projectId, ...ids]));
  } else {
    return res.status(400).json({ success: false, error: 'Weder Ordner noch „alles" angegeben' });
  }
  let published = 0, skipped = 0;
  for (const f of files) {
    const r = await materializeToDocument(req, projectId, f, access_level, '');
    if (r.document_id && !r.skipped) published += 1; else skipped += 1;
  }
  db.auditLog(req.user.id, 'SAFE_PUBLISH_BULK', 'project', projectId, `${published} übernommen, ${skipped} übersprungen (${access_level})`, req.ip);
  res.json({ success: true, data: { published, skipped } });
}));

// Eine erzeugte Datei als Safe-Objekt ablegen (unter parentId), gibt das Item zurück.
async function putSafeFile(req, projectId, parentId, name, buf, mime) {
  const key = `project_${projectId}/${uuidv4()}${path.extname(name).toLowerCase()}`;
  await getStorage().put(key, buf, mime);
  const contentText = (await require('../utils/pdfText').extractIfPdf(buf, mime, name)) || null;
  const pos = await nextPosition(req, projectId, parentId);
  const id = await scoped(req, (t) => t.insert(
    `INSERT INTO safe_items (tenant_id, project_id, parent_id, name, is_folder, storage_key, size, mime, position, uploaded_by, content_text)
     VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
    [req.tenantId || 1, projectId, parentId, name, key, buf.length, mime, pos, req.user.id, contentText]));
  return { id, name, is_folder: 0, storage_key: key, size: buf.length, mime, content_text: contentText };
}

// ── Teaser & Investment Memorandum als PDF bereitstellen ────────────────────
// Master-PDF im Ordner „Teaser und Investment Memorandum" bevorzugt, sonst wird
// aus den Mandatsdaten ein PDF generiert. Beides landet im Safe-Ordner und im
// Datenraum (Teaser: öffentlich, IM: nach NDA). Personalisierung beim Download.
router.post('/:projectId/teaser-im/build', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const projectId = req.params.projectId;
  const { TEASER_PFAD } = require('../utils/safeStructure');
  const project = await scoped(req, (t) => t.get('SELECT * FROM projects WHERE id = ?', [projectId]));
  if (!project) return res.status(404).json({ success: false, error: 'Mandat nicht gefunden' });

  // Zielordner sicherstellen
  const folderId = await ensureFolderPath(req, projectId, null, TEASER_PFAD);
  const inFolder = await scoped(req, (t) => t.all(
    'SELECT * FROM safe_items WHERE project_id = ? AND parent_id = ? AND is_folder = 0 AND deleted_at IS NULL', [projectId, folderId]));

  const findMaster = (re) => inFolder.find((f) => re.test(String(f.name).toLowerCase()) && String(f.name).toLowerCase().endsWith('.pdf'));
  const result = { teaser: null, im: null };

  // Teaser (öffentlich)
  let teaserItem = findMaster(/teaser/);
  let teaserSource = teaserItem ? 'master' : 'generiert';
  if (!teaserItem) {
    const { generateTeaser } = require('../utils/teaserPdf');
    const buf = await generateTeaser(project);
    teaserItem = await putSafeFile(req, projectId, folderId, `Teaser ${project.codename}.pdf`, buf, 'application/pdf');
  }
  const tRes = await materializeToDocument(req, projectId, teaserItem, 'public', 'Teaser');
  result.teaser = { source: teaserSource, document_id: tRes.document_id || null, skipped: tRes.skipped || null };

  // Investment Memorandum (nach NDA)
  let imItem = findMaster(/(investment|memorandum|\bim\b)/);
  if (imItem && imItem.id === teaserItem.id) imItem = null;   // nicht denselben Master doppelt nehmen
  let imSource = imItem ? 'master' : 'generiert';
  if (!imItem) {
    const { generateIM } = require('../utils/teaserPdf');
    const buf = await generateIM(project);
    imItem = await putSafeFile(req, projectId, folderId, `Investment Memorandum ${project.codename}.pdf`, buf, 'application/pdf');
  }
  const iRes = await materializeToDocument(req, projectId, imItem, 'nda', 'Investment Memorandum');
  result.im = { source: imSource, document_id: iRes.document_id || null, skipped: iRes.skipped || null };

  db.auditLog(req.user.id, 'SAFE_TEASER_IM_BUILD', 'project', projectId, `Teaser (${result.teaser.source}), IM (${result.im.source})`, req.ip);
  res.json({ success: true, data: result });
}));

// ── Käufer über neue Unterlagen im Datenraum informieren ────────────────────
router.post('/:projectId/notify-dataroom', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const projectId = req.params.projectId;
  const { stageAllows } = require('../utils/dealStateMachine');
  const { sendProcessUpdateEmail } = require('../utils/email');
  const { escapeHtml } = require('../utils/escapeHtml');
  const proj = await scoped(req, (t) => t.get('SELECT codename FROM projects WHERE id = ?', [projectId]));
  const interested = await db.all(
    `SELECT u.email, u.first_name, u.last_name, i.stage FROM interests i
       JOIN users u ON u.id = i.buyer_id
      WHERE i.project_id = ? AND i.stage != 'rejected' AND u.is_active = 1`, [projectId]).catch(() => []);
  const recips = interested.filter((b) => stageAllows(b.stage, 'dataroom'));
  const custom = (req.body && typeof req.body.message === 'string' && req.body.message.trim()) ? req.body.message.trim() : '';
  const codename = proj ? proj.codename : 'Mandat';
  for (const b of recips) {
    sendProcessUpdateEmail({
      to: b.email, firstName: b.first_name, person: b,
      title: `Neue Unterlagen im Datenraum: ${codename}`,
      message: custom
        ? escapeHtml(custom)
        : `Im Datenraum des Mandats <strong>${escapeHtml(codename)}</strong> stehen neue Unterlagen für Sie bereit.`,
      ctaLabel: 'Datenraum öffnen', ctaPath: `/projekte/${projectId}`,
    }).catch(() => {});
  }
  db.auditLog(req.user.id, 'SAFE_NOTIFY_DATAROOM', 'project', projectId, `${recips.length} Käufer benachrichtigt`, req.ip);
  res.json({ success: true, data: { notified: recips.length } });
}));

// ── Doppelte, leere Ordner bereinigen (z. B. nach mehrfachem Struktur-Anlegen) ─
// Behält je Ordnername auf oberster Ebene den ersten Eintrag und verschiebt leere
// Dubletten (keine Unterordner, keine Dateien) in den Papierkorb. Nichts mit Inhalt
// wird angetastet.
router.post('/:projectId/dedupe-structure', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const projectId = req.params.projectId;
  let removed = 0; let moved = 0;

  // Gleichnamige Ordner auf EINER Ebene verschmelzen und danach in die
  // behaltenen Ordner absteigen. Rekursiv, weil eine Struktur aus mehreren
  // Importen auf jeder Ebene Dubletten haben kann, nicht nur ganz oben.
  async function ebeneZusammenfuehren(parentId, tiefe = 0) {
    if (tiefe > 12) return;                       // Schutz vor entarteten Bäumen
    const ordner = await scoped(req, (t) => t.all(
      `SELECT id, name FROM safe_items
        WHERE project_id = ? AND is_folder = 1 AND deleted_at IS NULL
          AND ${parentId == null ? 'parent_id IS NULL' : 'parent_id = ?'}
        ORDER BY position ASC, id ASC`,
      parentId == null ? [projectId] : [projectId, parentId]));

    const behalten = new Map();                   // Name (normalisiert) -> id
    for (const f of ordner) {
      const key = String(f.name).trim().toLowerCase();
      if (!behalten.has(key)) { behalten.set(key, f.id); continue; }
      const zielId = behalten.get(key);
      // Inhalte der Dublette in den behaltenen Ordner umhängen, dann die leere
      // Dublette in den Papierkorb. Es geht nichts verloren.
      const kinder = await scoped(req, (t) => t.all(
        `SELECT id FROM safe_items WHERE project_id = ? AND parent_id = ? AND deleted_at IS NULL`, [projectId, f.id]));
      for (const c of kinder) {
        const pos = await nextPosition(req, projectId, zielId);
        await scoped(req, (t) => t.run(`UPDATE safe_items SET parent_id = ?, position = ? WHERE id = ?`, [zielId, pos, c.id]));
        moved += 1;
      }
      await scoped(req, (t) => t.run(`UPDATE safe_items SET deleted_at = now() WHERE id = ?`, [f.id]));
      removed += 1;
    }

    // Positionen dieser Ebene neu vergeben (1..N), damit die Nummern stimmen.
    const rest = await scoped(req, (t) => t.all(
      `SELECT id FROM safe_items WHERE project_id = ? AND deleted_at IS NULL
        AND ${parentId == null ? 'parent_id IS NULL' : 'parent_id = ?'}
        ORDER BY is_folder DESC, position ASC, id ASC`,
      parentId == null ? [projectId] : [projectId, parentId]));
    let pos = 1;
    for (const r of rest) await scoped(req, (t) => t.run(`UPDATE safe_items SET position = ? WHERE id = ?`, [pos++, r.id]));

    // Erst jetzt absteigen: Durch das Umhängen können in den behaltenen Ordnern
    // frische Dubletten entstanden sein.
    for (const zielId of behalten.values()) await ebeneZusammenfuehren(zielId, tiefe + 1);
  }

  await ebeneZusammenfuehren(null);
  db.auditLog(req.user.id, 'SAFE_DEDUPE_STRUCTURE', 'project', projectId, `${removed} Dubletten zusammengeführt, ${moved} Objekte verschoben`, req.ip);
  res.json({ success: true, data: { removed, moved } });
}));

// ── Volltextsuche im Safe (Name + Dateiinhalt), nur Pfleger ─────────────────
router.get('/:projectId/search', authenticate, wrap(async (req, res) => {
  if (!(await guardRead(req, res))) return;
  const projectId = req.params.projectId;
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json({ success: true, data: { results: [] } });
  const like = `%${q.replace(/[%_]/g, '')}%`;
  const rows = await scoped(req, (t) => t.all(
    `SELECT id, name, parent_id, mime,
            ts_rank(content_tsv, plainto_tsquery('german', ?)) AS rank,
            ts_headline('german', coalesce(content_text, ''), plainto_tsquery('german', ?),
              'MaxFragments=1, MaxWords=20, MinWords=6, ShortWord=2, StartSel=«, StopSel=»') AS snippet
       FROM safe_items
      WHERE project_id = ? AND deleted_at IS NULL AND is_folder = 0
        AND (content_tsv @@ plainto_tsquery('german', ?) OR name ILIKE ?)
      ORDER BY rank DESC NULLS LAST, name ASC
      LIMIT 40`, [q, q, projectId, q, like]));
  const results = [];
  for (const r of rows) {
    // Käufer bekommen nur, was sie auch sehen dürfen. Sonst würden Namen und
    // Textausschnitte aus gesperrten Clean-Team-Bereichen durchscheinen.
    if (!darfObjekt(req, r.id, 'view')) continue;
    const folder = await folderPathOf(req, projectId, r.parent_id);
    results.push({
      id: r.id, name: r.name, parent_id: r.parent_id, folder, mime: r.mime, snippet: r.snippet || '',
      darf_download: req.safeBew ? !!(req.safeBew.get(Number(r.id)) || {}).download : true,
    });
  }
  res.json({ success: true, data: { results } });
}));

// ── Bestand neu indexieren (Text aus vorhandenen PDFs nachziehen) ────────────
router.post('/:projectId/reindex', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const projectId = req.params.projectId;
  const { extractPdfText, isPdf } = require('../utils/pdfText');
  const files = await scoped(req, (t) => t.all(
    `SELECT id, name, mime, storage_key FROM safe_items
      WHERE project_id = ? AND is_folder = 0 AND deleted_at IS NULL AND storage_key IS NOT NULL
        AND (content_text IS NULL OR content_text = '')
      LIMIT 300`, [projectId]));
  let indexed = 0;
  for (const f of files) {
    if (!isPdf(f.mime, f.name)) continue;
    try {
      const buf = await getStorage().get(f.storage_key);
      const text = await extractPdfText(buf);
      if (text) { await scoped(req, (t) => t.run('UPDATE safe_items SET content_text = ? WHERE id = ?', [text, f.id])); indexed += 1; }
    } catch { /* einzelne Datei überspringen */ }
  }
  // Auch die zugehörigen Datenraum-Dokumente (nach Dateiname) nachziehen.
  const docs = await db.all(
    `SELECT id, filename, file_type, file_path FROM documents
      WHERE project_id = ? AND (content_text IS NULL OR content_text = '') AND file_path IS NOT NULL LIMIT 300`, [projectId]).catch(() => []);
  let docsIndexed = 0;
  for (const d of docs) {
    if (!isPdf(d.file_type, d.filename)) continue;
    try {
      const text = await extractPdfText(fs.readFileSync(d.file_path));
      if (text) { await db.run('UPDATE documents SET content_text = ? WHERE id = ?', [text, d.id]); docsIndexed += 1; }
    } catch { /* überspringen */ }
  }
  db.auditLog(req.user.id, 'SAFE_REINDEX', 'project', projectId, `${indexed} Safe-Dateien, ${docsIndexed} Datenraum-Dokumente indexiert`, req.ip);
  res.json({ success: true, data: { indexed, docsIndexed } });
}));

// ── Schwärzen (Redaction): Begriffe finden, schwärzen und Text entfernen ─────
async function redactableItem(req, res) {
  const item = await scoped(req, (t) => t.get(
    'SELECT * FROM safe_items WHERE id = ? AND project_id = ? AND deleted_at IS NULL AND is_folder = 0',
    [req.params.id, req.params.projectId]));
  if (!item || !item.storage_key) { res.status(404).json({ success: false, error: 'Datei nicht gefunden' }); return null; }
  const isPdf = (item.mime || '').includes('pdf') || /\.pdf$/i.test(item.name || '');
  if (!isPdf) { res.status(400).json({ success: false, error: 'Schwärzen ist nur für PDF-Dateien möglich.' }); return null; }
  return item;
}

// Vorschau: zählt, wie oft die Begriffe vorkommen (ohne zu speichern).
router.post('/:projectId/item/:id/redact-preview', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const item = await redactableItem(req, res); if (!item) return;
  const buf = await getStorage().get(item.storage_key);
  const r = await require('../utils/redact').countTerms(buf, Array.isArray(req.body.terms) ? req.body.terms : []);
  res.json({ success: true, data: r });
}));

// Geschwärzte Kopie erstellen (neue Safe-Datei „(geschwärzt)", Original bleibt).
router.post('/:projectId/item/:id/redact', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const item = await redactableItem(req, res); if (!item) return;
  const { redactPdf, normTerms } = require('../utils/redact');
  const terms = Array.isArray(req.body.terms) ? req.body.terms : [];
  if (!normTerms(terms).length) return res.status(400).json({ success: false, error: 'Bitte mindestens einen Begriff angeben (mindestens zwei Zeichen).' });
  const buf = await getStorage().get(item.storage_key);
  const { buffer, hits } = await redactPdf(buf, terms);
  const base = String(item.name).replace(/\.pdf$/i, '');
  const name = `${base} (geschwärzt).pdf`;
  const created = await putSafeFile(req, req.params.projectId, item.parent_id, name, buffer, 'application/pdf');
  // v0.481: Das Original wird mit demselben Griff vertraulich gesetzt.
  //
  // Anlass, wörtlich: „Kunden können Daten abrufen, die eigentlich geschwärzt
  // sein müssten." Bisher legte dieser Weg die geschwärzte Kopie neben das
  // Original, und das Original blieb offen im selben Ordner stehen. Wer
  // schwärzt, will das Ungeschwärzte nicht ausliefern. Gelöscht wird es nicht,
  // es bleibt für das Mandatsteam sichtbar.
  await scoped(req, (t) => t.run('UPDATE safe_items SET confidential = 1 WHERE id = ?', [item.id]));
  db.auditLog(req.user.id, 'SAFE_CONFIDENTIAL_ON', 'safe_item', item.id, `Original nach Schwärzung gesperrt: ${item.name}`, req.ip);
  db.auditLog(req.user.id, 'SAFE_REDACT', 'safe_item', created.id, `${hits} Fundstelle(n) geschwärzt aus ${item.name}`, req.ip);
  res.json({ success: true, data: { id: created.id, name, hits, original_gesperrt: true } });
}));

// ── Klarnamen im Datenraum prüfen (v0.479) ─────────────────────────────────
//
// Was ein Interessent sieht, soll keinen Mitarbeiter beim Namen nennen. Die
// Prüfung dafür gab es seit v0.427, aber sie sah nur Mandatstexte und
// Dateinamen an. Hier läuft sie über den Inhalt.
//
// Sie meldet und ändert nichts. Drei Stufen, und die dritte ist die, auf die
// es ankommt:
//
//   treffer       im Text steht ein Name, eine Adresse oder eine Nummer
//   verdacht      Name oder Ordner deutet auf Personaldaten
//   ungeprueft    es gab keinen Text, etwa bei einem Scan
//
// „ungeprueft" heisst nicht sauber. Eine Prüfung, die Nichtgeprüftes als
// unauffällig ausweist, ist schlimmer als keine.
router.get('/:projectId/klarnamen-pruefung', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const projectId = req.params.projectId;
  const pruefung = require('../utils/klarnamenImDatenraum');

  // Namen, die das System zu diesem Mandat ohnehin kennt.
  const beteiligte = await scoped(req, (t) => t.all(
    `SELECT DISTINCT c.first_name, c.last_name
       FROM crm_deal_parties dp JOIN crm_contacts c ON c.id = dp.contact_id
      WHERE dp.project_id = ? AND c.anonymized_at IS NULL`, [projectId])).catch(() => []);
  const mitglieder = await scoped(req, (t) => t.all(
    `SELECT DISTINCT u.first_name, u.last_name
       FROM project_members m JOIN users u ON u.id = m.user_id
      WHERE m.project_id = ?`, [projectId])).catch(() => []);
  const bekannt = [...(beteiligte || []), ...(mitglieder || [])]
    .map((r) => `${r.first_name || ''} ${r.last_name || ''}`.trim()).filter(Boolean);

  // Zusätzliche Begriffe darf der Aufrufer mitgeben, etwa den Klarnamen der
  // Firma und den Ort. Das ist die Sperrliste aus der Roadmap, solange sie
  // noch nicht am Mandat steht.
  const sperre = String(req.query.sperrliste || '').split(',').map((t) => t.trim()).filter((t) => t.length >= 3).slice(0, 50);

  const alle = await scoped(req, (t) => t.all(
    `SELECT id, parent_id, name, is_folder, mime, size, confidential, content_text
       FROM safe_items WHERE project_id = ? AND deleted_at IS NULL`, [projectId]));
  const proId = new Map(alle.map((i) => [Number(i.id), i]));
  const pfadVon = (i) => {
    const teile = []; let p = i.parent_id == null ? null : Number(i.parent_id); let schutz = 0;
    while (p != null && proId.has(p) && schutz++ < 50) {
      const e = proId.get(p); teile.unshift(e.name); p = e.parent_id == null ? null : Number(e.parent_id);
    }
    return teile.join('/');
  };
  const dateien = alle.filter((i) => Number(i.is_folder) === 0)
    .map((i) => ({ ...i, pfad: pfadVon(i) }));

  const r = pruefung.bewerteAlle(dateien, bekannt, sperre);
  db.auditLog(req.user.id, 'SAFE_KLARNAMEN_PRUEFUNG', 'project', projectId,
    `${r.stand.dateien} Dateien, ${r.stand.treffer} mit Fund`, req.ip);
  res.json({ success: true, data: { ...r, bekannte_namen: bekannt.length, sperrliste: sperre } });
}));

// ── Das Verzeichnis des Datenraums (v0.551) ────────────────────────────────
//
// Der Mandant soll den Datenraum pruefen und freigeben. Dafuer durch 96 Ordner
// zu klicken ist der falsche Weg: Er braucht ein Blatt, das er neben sich
// legen kann. Dasselbe Blatt will spaeter jeder Interessent.
//
// Erzeugt wird es fuer den, der es anfordert. Das Mandatsteam bekommt alles,
// Clean Team eingeschlossen und als solches gekennzeichnet. Ein Kaeufer
// bekommt genau das, was er auch im Baum sieht: Ein Verzeichnis, das Namen
// von Unterlagen nennt, die er nicht oeffnen darf, verriete genau das, was
// der gesperrte Bereich schuetzt.
router.get('/:projectId/verzeichnis', authenticate, wrap(async (req, res) => {
  if (!(await guardRead(req, res))) return;
  const projectId = Number(req.params.projectId);
  const verzeichnis = require('../utils/datenraumVerzeichnis');

  const alle = await scoped(req, (t) => t.all(
    `SELECT id, parent_id, name, is_folder, size, confidential, position
       FROM safe_items WHERE project_id = ? AND deleted_at IS NULL`, [projectId]));

  // Fuer das Team keine Grenzen, fuer alle anderen die Bewertung des Baums.
  let nurIds = null; let gesperrt = null;
  if (req.safeBew) {
    nurIds = new Set();
    gesperrt = new Set();
    for (const [id, b] of req.safeBew) {
      if (b.sichtbar) nurIds.add(Number(id));
      if (b.gesperrt) gesperrt.add(Number(id));
    }
  }

  const projekt = await scoped(req, (t) => t.get('SELECT codename FROM projects WHERE id = ?', [projectId]));
  const { zeilen, zahlen } = verzeichnis.baue(alle || [], { nurIds, gesperrt });

  if (String(req.query.format || 'pdf') === 'json') {
    return res.json({ success: true, data: { zeilen, zahlen, codename: projekt && projekt.codename } });
  }

  const pdf = await verzeichnis.alsPdf({
    zeilen, zahlen,
    codename: (projekt && projekt.codename) || `Mandat ${projectId}`,
    fuer: `${req.user.first_name || ''} ${req.user.last_name || ''}`.trim() || req.user.email,
  });
  db.activityLog(req.user.id, 'SAFE_VERZEICHNIS', 'project', projectId, req.ip);
  dateitypen.kopfzeilen(res, `Verzeichnis ${(projekt && projekt.codename) || projectId}.pdf`, 'application/pdf', false);
  res.send(pdf);
}));

// ── Stimmt die Nummerierung noch? (v0.549) ─────────────────────────────────
//
// Die Nummer ist die Sprache, in der ueber Unterlagen gesprochen wird: In der
// Q&A-Liste und im Kaufvertrag steht „siehe 7.1.3". Sagt die Nummer etwas
// anderes als der Baum, widersprechen sich zwei Quellen, und das faellt
// niemandem auf, bis jemand die falsche Datei oeffnet.
//
// Gemeldet wird, geaendert nichts: Umnummerieren braeche Verweise, die
// ausserhalb der Plattform stehen.
router.get('/:projectId/nummern-pruefung', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const alle = await scoped(req, (t) => t.all(
    `SELECT id, parent_id, name, is_folder FROM safe_items
      WHERE project_id = ? AND deleted_at IS NULL`, [req.params.projectId]));
  res.json({ success: true, data: require('../utils/nummernPruefung').pruefe(alle || []) });
}));

// ── Gefundene Dateien in den Clean-Team-Bereich legen (v0.547) ─────────────
//
// Das Kennzeichen „vertraulich" sperrt die Datei, laesst sie aber stehen, wo
// sie ist. Fuer eine Gehaltsliste in „5 Personal" ist das zu wenig: Der
// Bereich wird als Ganzes weitergereicht, und was dort liegt, wird
// frueher oder spaeter mitgenommen. Deshalb hier der zweite Weg, der die
// Datei dorthin bringt, wo sie hingehoert.
//
// Verschoben wird, nicht kopiert, und das Kennzeichen wird gleich mitgesetzt.
// Geloescht wird nichts.
router.post('/:projectId/klarnamen-pruefung/clean-team', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const projectId = Number(req.params.projectId);
  const ids = Array.isArray(req.body.ids) ? req.body.ids.map(Number).filter(Boolean) : [];
  if (!ids.length) return res.status(400).json({ success: false, error: 'Bitte mindestens eine Datei auswählen.' });

  // Den Bereich suchen, ohne Ruecksicht auf ein Nummernpraefix (v0.545), und
  // nur anlegen, wenn es ihn wirklich nicht gibt.
  const ziel = await ensureFolderPath(req, projectId, null, ['Clean Team']);

  const treffer = await scoped(req, (t) => t.all(
    `SELECT id, name, parent_id FROM safe_items WHERE project_id = ? AND deleted_at IS NULL AND is_folder = 0
       AND id IN (${ids.map(() => '?').join(',')})`, [projectId, ...ids]));
  const bewegt = [];
  for (const i of treffer) {
    if (Number(i.parent_id) === Number(ziel)) continue;     // liegt schon dort
    // eslint-disable-next-line no-await-in-loop
    const pos = await nextPosition(req, projectId, ziel);
    // eslint-disable-next-line no-await-in-loop
    await scoped(req, (t) => t.run(
      'UPDATE safe_items SET parent_id = ?, position = ?, confidential = 1 WHERE id = ?', [ziel, pos, i.id]));
    bewegt.push(i.name);
  }
  db.auditLog(req.user.id, 'SAFE_KLARNAMEN_CLEAN_TEAM', 'project', projectId,
    `${bewegt.length} Datei(en) in den Clean-Team-Bereich`, req.ip);
  res.json({ success: true, data: { verschoben: bewegt.length, namen: bewegt, ordner_id: ziel } });
}));

// Gefundene Dateien als vertraulich kennzeichnen (Clean Team). Das ist die
// Stufe, die es heute gibt: Der Eintrag erscheint für Unberechtigte nur als
// gesperrt. Ein eigener Bereich mit eigenem Schlüssel kommt in Sprint 2.
router.post('/:projectId/klarnamen-pruefung/vertraulich', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const ids = Array.isArray(req.body.ids) ? req.body.ids.map(Number).filter(Boolean) : [];
  if (!ids.length) return res.status(400).json({ success: false, error: 'Bitte mindestens eine Datei auswählen.' });
  const treffer = await scoped(req, (t) => t.all(
    `SELECT id, name FROM safe_items WHERE project_id = ? AND deleted_at IS NULL AND is_folder = 0
       AND id IN (${ids.map(() => '?').join(',')})`, [req.params.projectId, ...ids]));
  for (const i of treffer) {
    // eslint-disable-next-line no-await-in-loop
    await scoped(req, (t) => t.run('UPDATE safe_items SET confidential = 1 WHERE id = ?', [i.id]));
  }
  db.auditLog(req.user.id, 'SAFE_KLARNAMEN_VERTRAULICH', 'project', req.params.projectId,
    `${treffer.length} Datei(en) als vertraulich gekennzeichnet`, req.ip);
  res.json({ success: true, data: { gesetzt: treffer.length, namen: treffer.map((i) => i.name) } });
}));

// ── Speicherverbrauch (Mandat) ──────────────────────────────────────────────
router.get('/:projectId/usage', authenticate, wrap(async (req, res) => {
  if (!(await guardRead(req, res))) return;
  const r = await scoped(req, (t) => t.get(
    `SELECT COUNT(*) FILTER (WHERE is_folder = 0)::int AS files,
            COUNT(*) FILTER (WHERE is_folder = 1)::int AS folders,
            COALESCE(SUM(size) FILTER (WHERE is_folder = 0), 0)::bigint AS bytes
     FROM safe_items WHERE project_id = ? AND deleted_at IS NULL`, [req.params.projectId]));
  res.json({ success: true, data: { files: r.files, folders: r.folders, bytes: Number(r.bytes) } });
}));

// ── Datenraum-Freigaben (Drooms-Modell): je Datei/Ordner an Person oder Gruppe ─
const SUBJECT_TYPES = ['user', 'buyer_group', 'party_all', 'group'];
const BUYER_GROUPS = [
  ['strategic', 'Strategen'], ['financial', 'Finanzinvestoren / PE'], ['business_angel', 'Business Angels'],
  ['venture_capital', 'Venture Capital'], ['family_office', 'Family Offices'], ['successor', 'Nachfolger'],
  ['private', 'Privat'], ['advisor_mandate', 'Berater mit Mandat'],
];

// Freigaben eines Items lesen + Auswahllisten (Beteiligte, Käufergruppen, eigene Gruppen)
router.get('/:projectId/item/:id/grants', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const projectId = req.params.projectId;
  const item = await scoped(req, (t) => t.get('SELECT id, name, is_folder FROM safe_items WHERE id = ? AND project_id = ?', [req.params.id, projectId]));
  if (!item) return res.status(404).json({ success: false, error: 'Objekt nicht gefunden' });
  const grants = await scoped(req, (t) => t.all(`
    SELECT sg.id, sg.subject_type, sg.subject_ref, sg.level,
           u.first_name || ' ' || u.last_name AS user_name, u.email AS user_email,
           g.name AS group_name
    FROM safe_grants sg
    LEFT JOIN users u ON sg.subject_type = 'user' AND u.id = sg.subject_ref::int
    LEFT JOIN safe_groups g ON sg.subject_type = 'group' AND g.id = sg.subject_ref::int
    WHERE sg.item_id = ? ORDER BY sg.created_at`, [item.id]));
  const parties = await scoped(req, (t) => t.all(`
    SELECT u.id, u.first_name || ' ' || u.last_name AS name, u.email
    FROM interests i JOIN users u ON u.id = i.buyer_id
    WHERE i.project_id = ? AND i.stage <> 'rejected' ORDER BY name`, [projectId]));
  const groups = await scoped(req, (t) => t.all(`
    SELECT g.id, g.name, (SELECT COUNT(*)::int FROM safe_group_members m WHERE m.group_id = g.id) AS members
    FROM safe_groups g WHERE g.project_id = ? ORDER BY g.name`, [projectId]));
  res.json({ success: true, data: { item: { id: item.id, name: item.name, is_folder: item.is_folder === 1 }, grants, parties, groups, buyer_groups: BUYER_GROUPS } });
}));

router.post('/:projectId/item/:id/grants', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const { subject_type } = req.body;
  let level = ['read', 'download'].includes(req.body.level) ? req.body.level : 'read';
  if (!SUBJECT_TYPES.includes(subject_type)) return res.status(400).json({ success: false, error: 'Ungültiger Empfängertyp' });
  const item = await scoped(req, (t) => t.get('SELECT id, name FROM safe_items WHERE id = ? AND project_id = ?', [req.params.id, req.params.projectId]));
  if (!item) return res.status(404).json({ success: false, error: 'Objekt nicht gefunden' });
  // v0.562: Im Clean Team gibt es nur „ansehen". Die Stufe wird nicht
  // abgelehnt, sondern zurückgesetzt, damit eine Freigabe nicht daran
  // scheitert, dass jemand das falsche Wahlfeld erwischt hat. Was gesetzt
  // wurde, steht in der Antwort und im Protokoll.
  let herabgestuft = false;
  if (level === 'download' && await istVertraulichesObjekt(req, req.params.projectId, item.id)) {
    level = 'read';
    herabgestuft = true;
  }
  // Bei „alle Beteiligten" bewusst der Leerstring statt NULL: In Postgres greift
  // ein Unique-Index bei NULL nicht, die Freigabe würde sich sonst bei jedem
  // Speichern erneut anlegen statt aktualisiert zu werden.
  const ref = subject_type === 'party_all' ? '' : String(req.body.subject_ref || '');
  if (subject_type !== 'party_all' && !ref) return res.status(400).json({ success: false, error: 'Empfänger fehlt' });
  await scoped(req, (t) => t.run(`
    INSERT INTO safe_grants (tenant_id, project_id, item_id, subject_type, subject_ref, level, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (item_id, subject_type, subject_ref) DO UPDATE SET level = EXCLUDED.level`,
    [req.tenantId || 1, req.params.projectId, item.id, subject_type, ref, level, req.user.id]));
  db.auditLog(req.user.id, 'SAFE_GRANT_SET', 'safe_item', item.id,
    `${subject_type}:${ref || 'alle'} (${level})${herabgestuft ? ', vertraulich: auf Ansicht begrenzt' : ''}`, req.ip);
  res.status(201).json({ success: true, data: {
    message: herabgestuft
      ? 'Freigabe gesetzt, als Ansicht. Vertrauliche Unterlagen lassen sich nicht zum Herunterladen freigeben.'
      : 'Freigabe gesetzt',
    level,
    herabgestuft,
  } });
}));

router.delete('/:projectId/item/:id/grants/:grantId', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  // v0.564: auch hier das Mandat mitpruefen, sonst laesst sich eine Freigabe
  // eines fremden Mandats entziehen, wenn man deren Kennung kennt.
  await scoped(req, (t) => t.run(
    'DELETE FROM safe_grants WHERE id = ? AND item_id = ? AND project_id = ?',
    [req.params.grantId, req.params.id, req.params.projectId]));
  db.auditLog(req.user.id, 'SAFE_GRANT_REMOVED', 'safe_item', req.params.id, `Freigabe #${req.params.grantId}`, req.ip);
  res.json({ success: true, data: { message: 'Freigabe entfernt' } });
}));

// Eigene Gruppen je Mandat
router.get('/:projectId/groups', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const groups = await scoped(req, (t) => t.all(`
    SELECT g.id, g.name FROM safe_groups g WHERE g.project_id = ? ORDER BY g.name`, [req.params.projectId]));
  for (const g of groups) {
    g.members = await scoped(req, (t) => t.all(`
      SELECT u.id, u.first_name || ' ' || u.last_name AS name, u.email
      FROM safe_group_members m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? ORDER BY name`, [g.id]));
  }
  res.json({ success: true, data: groups });
}));

router.post('/:projectId/groups', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  const name = String(req.body.name || '').trim().slice(0, 120);
  if (!name) return res.status(400).json({ success: false, error: 'Name fehlt' });
  const id = await scoped(req, (t) => t.insert(
    `INSERT INTO safe_groups (tenant_id, project_id, name, created_by) VALUES (?, ?, ?, ?)`,
    [req.tenantId || 1, req.params.projectId, name, req.user.id]));
  res.status(201).json({ success: true, data: { id, name } });
}));

router.delete('/:projectId/groups/:groupId', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  await scoped(req, (t) => t.run('DELETE FROM safe_groups WHERE id = ? AND project_id = ?', [req.params.groupId, req.params.projectId]));
  res.json({ success: true, data: { message: 'Gruppe entfernt' } });
}));

// v0.564: Die Gruppe muss zu diesem Mandat gehoeren. Geprueft wurde bisher
// nur das Mandat aus der Adresse, nicht die Gruppe. Wer Mandat A pflegt,
// konnte damit Mitglieder in eine Datenraumgruppe von Mandat B eintragen, und
// die Freigabeaufloesung fragt nur nach der Gruppenkennung.
async function gruppeImMandat(req) {
  const g = await scoped(req, (t) => t.get(
    'SELECT id FROM safe_groups WHERE id = ? AND project_id = ?',
    [req.params.groupId, req.params.projectId]));
  return !!g;
}

router.post('/:projectId/groups/:groupId/members', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  if (!(await gruppeImMandat(req))) return res.status(404).json({ success: false, error: 'Gruppe nicht gefunden' });
  const userId = Number(req.body.user_id);
  if (!userId) return res.status(400).json({ success: false, error: 'user_id fehlt' });
  await scoped(req, (t) => t.run(
    `INSERT INTO safe_group_members (tenant_id, group_id, user_id) VALUES (?, ?, ?) ON CONFLICT (group_id, user_id) DO NOTHING`,
    [req.tenantId || 1, req.params.groupId, userId]));
  res.status(201).json({ success: true, data: { message: 'Mitglied hinzugefügt' } });
}));

router.delete('/:projectId/groups/:groupId/members/:userId', authenticate, wrap(async (req, res) => {
  if (!(await guard(req, res))) return;
  if (!(await gruppeImMandat(req))) return res.status(404).json({ success: false, error: 'Gruppe nicht gefunden' });
  await scoped(req, (t) => t.run('DELETE FROM safe_group_members WHERE group_id = ? AND user_id = ?', [req.params.groupId, req.params.userId]));
  res.json({ success: true, data: { message: 'Mitglied entfernt' } });
}));

// ── Alle Freigaben eines Mandats an einer Stelle (v0.562) ──────────────────
//
// Bisher stand jede Freigabe nur in dem Fenster des Objekts, zu dem sie
// gehört. Wer wissen wollte, wer gerade ins Clean Team sehen darf, musste
// jeden Ordner einzeln öffnen. Eine Zusage an den Verkäufer, die man nicht
// nachsehen kann, ist keine.
//
// Die Liste nennt zu jeder Freigabe das Objekt mit Pfad, den Empfänger, die
// Stufe, wer sie erteilt hat und wann, und was seither geschehen ist: wie oft
// angesehen und wann zuletzt. Entzogen wird aus derselben Liste heraus.
router.get('/:projectId/freigaben', authenticate, wrap(async (req, res) => {
  if (!(await canManage(req, req.params.projectId))) {
    return res.status(403).json({ success: false, error: 'Nur Pflegende sehen die Freigaben.' });
  }
  const projectId = Number(req.params.projectId);
  const zeilen = await scoped(req, (t) => t.all(`
    SELECT g.id, g.item_id, g.subject_type, g.subject_ref, g.level, g.created_at,
           i.name AS objekt, i.is_folder, i.parent_id, i.confidential,
           e.first_name || ' ' || e.last_name AS erteilt_von,
           u.first_name || ' ' || u.last_name AS person, u.email AS person_mail,
           gr.name AS gruppe
      FROM safe_grants g
      JOIN safe_items i ON i.id = g.item_id AND i.deleted_at IS NULL
      LEFT JOIN users e  ON e.id = g.created_by
      LEFT JOIN users u  ON g.subject_type = 'user' AND u.id::text = g.subject_ref
      LEFT JOIN safe_groups gr ON g.subject_type = 'group' AND gr.id::text = g.subject_ref
     WHERE g.project_id = ?
     ORDER BY i.confidential DESC, g.created_at DESC`, [projectId]));

  // Pfad je Objekt, damit in der Liste steht, worauf sich die Freigabe bezieht.
  const alle = await scoped(req, (t) => t.all(
    'SELECT id, parent_id, name FROM safe_items WHERE project_id = ? AND deleted_at IS NULL', [projectId]));
  const proId = new Map(alle.map((i) => [Number(i.id), i]));
  const pfad = (id) => {
    const teile = []; let k = proId.get(Number(id)); let schutz = 0;
    while (k && schutz++ < 50) { teile.unshift(k.name); k = k.parent_id == null ? null : proId.get(Number(k.parent_id)); }
    return teile.join(' / ');
  };

  // Was ist seit der Freigabe geschehen? Ohne diese Spalte sagt die Liste nur,
  // wer dürfte, nicht, wer war.
  const nutzung = await scoped(req, (t) => t.all(`
    SELECT user_id, COUNT(*) FILTER (WHERE action = 'view')::int AS gesehen,
           MAX(created_at) AS zuletzt
      FROM safe_access_log WHERE project_id = ? GROUP BY user_id`, [projectId])).catch(() => []);
  const jeNutzer = new Map((nutzung || []).map((n) => [Number(n.user_id), n]));

  res.json({ success: true, data: (zeilen || []).map((z) => {
    const n = z.subject_type === 'user' ? jeNutzer.get(Number(z.subject_ref)) : null;
    return {
      ...z,
      pfad: pfad(z.item_id),
      empfaenger: z.subject_type === 'user' ? (z.person || z.person_mail || `Konto ${z.subject_ref}`)
        : z.subject_type === 'group' ? `Gruppe ${z.gruppe || z.subject_ref}`
          : z.subject_type === 'buyer_group' ? `Kaeufertyp ${z.subject_ref}`
            : 'Alle Beteiligten',
      gesehen: n ? n.gesehen : 0,
      zuletzt: n ? n.zuletzt : null,
    };
  }) });
}));

// Freigabe entziehen, aus der Gesamtliste heraus. Dass es das auch im Fenster
// des Objekts gibt, hilft nur dem, der das Objekt schon gefunden hat.
router.delete('/:projectId/freigaben/:id', authenticate, wrap(async (req, res) => {
  if (!(await canManage(req, req.params.projectId))) {
    return res.status(403).json({ success: false, error: 'Nur Pflegende ändern Freigaben.' });
  }
  const zeile = await scoped(req, (t) => t.get(
    `SELECT g.id, g.subject_type, g.subject_ref, g.level, i.name AS objekt
       FROM safe_grants g JOIN safe_items i ON i.id = g.item_id
      WHERE g.id = ? AND g.project_id = ?`, [req.params.id, req.params.projectId]));
  if (!zeile) return res.status(404).json({ success: false, error: 'Freigabe nicht gefunden' });
  await scoped(req, (t) => t.run('DELETE FROM safe_grants WHERE id = ? AND project_id = ?',
    [req.params.id, req.params.projectId]));
  db.auditLog(req.user.id, 'SAFE_GRANT_REMOVED', 'safe_item', req.params.id,
    `${zeile.objekt}: ${zeile.subject_type}:${zeile.subject_ref || 'alle'} (${zeile.level})`, req.ip);
  res.json({ success: true, data: { message: 'Freigabe entzogen' } });
}));

module.exports = router;
