// ─────────────────────────────────────────────────────────────────────────────
// Sprint 19: CRM I: Unternehmen & Kontakte.
//
//   Unternehmen:  GET/POST /companies · GET/PUT/DELETE /companies/:id
//                 GET /companies/:id/detail  (Kontakte, Konzern, Verknüpfungen)
//   Kontakte:     GET/POST /contacts  · GET/PUT/DELETE /contacts/:id
//   Zuordnung:    POST /companies/:id/contacts · PUT/DELETE /links/:linkId
//   Dubletten:    GET /companies/duplicates?name=…  · GET /contacts/duplicates?email=…
//   Import/Export CSV: POST /import/:kind · GET /export/:kind
//
// Interner Bereich → nur Admin/Berater/Tenant-Owner. Mandantenfähig (RLS).
// ─────────────────────────────────────────────────────────────────────────────
const express = require('express');
const db = require('../db/database');
const wrap = require('../utils/asyncHandler');
const { suchBedingung } = require('../utils/freitextSuche');
const { authenticate, requireRole } = require('../middleware/auth');
const perms = require('../middleware/permissions');
const { requirePermission, can, projectScope, seesAllProjects } = perms;
const { mitFehlermeldung } = require('../utils/hochladen');
const router = express.Router();

const scoped = (req, fn) => (req.tenantId && req.tenantId !== 1) ? db.withTenant(req.tenantId, fn) : fn(db);
// Staff = alle internen Rollen. Was jemand darf, entscheidet danach die
// Rechte-Matrix (requirePermission): nicht mehr die Rolle allein.
const isStaff = [authenticate, (req, res, next) => {
  if (!req.user) return res.status(401).json({ success: false, error: 'Nicht authentifiziert' });
  if (!perms.isStaff(req.user)) return res.status(403).json({ success: false, error: 'Keine Berechtigung' });
  next();
}];
const canWrite = requirePermission('crm.write');
const canDelete = requirePermission('crm.delete');
const canSend = requirePermission('mail.send');
const canExport = requirePermission('crm.export');
const canTemplates = requirePermission('mail.templates');

const safeJson = (s, d) => { try { return JSON.parse(s || ''); } catch { return d; } };

// Normalisierter Name für die Dubletten-Erkennung.
// Reihenfolge ist wichtig: Umlaute falten (Müller = Mueller) → & = und →
// Punkte entfernen (G.m.b.H. = GmbH) → Sonderzeichen weg → ERST DANN die
// Rechtsform strippen (sonst matcht „gmbh" in „g.m.b.h." nicht).
const { normalizeName, LEGAL_FORMS } = require('../utils/firmenname');


// ─────────────────────────────────────────────────────────────────────────────
// Vorschläge (v0.509): zwei Arten, beide nur auf Klick wirksam
//
// Anlass waren zwei Sätze aus der Praxis. Zum einen die Fabri-Gruppe: Zwei
// Personen gehören offensichtlich zur selben Firma, und niemand sagt es.
// Zum anderen die Bitte um maschinell ergänzte Branche und Grösse.
//
// Beides endet hier als Vorschlag mit Begründung, nie als stille Änderung.
// „Nichts raten, nichts löschen, nichts zusammenführen" gilt auch dann, wenn
// die Maschine recht hätte.
// ─────────────────────────────────────────────────────────────────────────────

// Zu welcher Firma gehört dieser Kontakt vermutlich?
router.get('/contacts/:id/firmenvorschlag', ...isStaff, wrap(async (req, res) => {
  const { fuerKontakt } = require('../utils/firmenvorschlag');
  const vorschlaege = await fuerKontakt({
    get: (sql, p) => scoped(req, (t) => t.get(sql, p)),
    all: (sql, p) => scoped(req, (t) => t.all(sql, p)),
  }, Number(req.params.id));
  res.json({ success: true, data: { vorschlaege } });
}));

// ─────────────────────────────────────────────────────────────────────────────
// Personenprüfung (v0.522)
//
// Anlass, wörtlich: „Frau Rutka, scheint bei der Nürnberg Messe zu arbeiten.
// Das darf eigentlich nicht passieren. Ich hätte Sie nicht freischalten
// dürfen."
//
// Drei Dinge gelten hier, und alle drei stehen im Kopf von
// utils/personenpruefung.js ausführlicher:
//
//   1. Nur auf Klick. Es wird nie im Hintergrund über Menschen recherchiert.
//   2. Nur mit Beleg. Ohne Fundstelle kommt keine Angabe in die Akte.
//   3. Nie überschreiben. Jede Prüfung ist eine Momentaufnahme mit Datum.
// ─────────────────────────────────────────────────────────────────────────────

/** Die bisherigen Prüfungen zu einem Kontakt, jüngste zuerst. */
router.get('/contacts/:id/pruefungen', ...isStaff, wrap(async (req, res) => {
  const pp = require('../utils/personenpruefung');
  const zeilen = await scoped(req, (t) => t.all(
    `SELECT p.*, concat_ws(' ', u.first_name, u.last_name) AS wer_name, pr.codename
       FROM personenpruefungen p
       LEFT JOIN users u ON u.id = p.wer
       LEFT JOIN projects pr ON pr.id = p.project_id
      WHERE p.contact_id = ? ORDER BY p.id DESC LIMIT 20`,
    [Number(req.params.id)])).catch(() => []);
  res.json({ success: true, data: { pruefungen: zeilen, dienst_eingerichtet: pp.einsatzbereit() } });
}));

/** Eine Prüfung anstossen. Dauert, weil wirklich gesucht wird. */
router.post('/contacts/:id/pruefungen', ...isStaff, canWrite, wrap(async (req, res) => {
  const pp = require('../utils/personenpruefung');
  const id = Number(req.params.id);
  // Die Firma hängt nicht am Kontakt, sondern an einer Verknüpfung. Für die
  // Suche ist sie der wichtigste Anhaltspunkt und muss deshalb mit.
  const kontakt = await scoped(req, (t) => t.get(
    `SELECT k.*, (SELECT c.name FROM crm_company_contacts cc JOIN crm_companies c ON c.id = cc.company_id
                   WHERE cc.contact_id = k.id AND cc.ended_on IS NULL LIMIT 1) AS company
       FROM crm_contacts k WHERE k.id = ? AND k.anonymized_at IS NULL`, [id]));
  if (!kontakt) return res.status(404).json({ success: false, error: 'Kontakt nicht gefunden' });

  const projectId = req.body.project_id ? Number(req.body.project_id) : null;
  const mandat = projectId
    ? await scoped(req, (t) => t.get('SELECT id, codename, industry, region FROM projects WHERE id = ?', [projectId])).catch(() => null)
    : null;

  const lauf = await pp.pruefe({ kontakt, mandat: mandat || {} });

  // Auch der Fehlschlag wird festgehalten. Sonst sieht eine Akte ohne Prüfung
  // gleich aus, egal ob niemand geprüft hat oder ob die Suche nichts fand, und
  // das sind zwei sehr verschiedene Lagen.
  const name = [kontakt.first_name, kontakt.last_name].filter(Boolean).join(' ');
  const e = lauf.ok ? lauf.ergebnis : null;
  const neueId = await scoped(req, (t) => t.insert(
    `INSERT INTO personenpruefungen (tenant_id, contact_id, user_id, project_id, name, ergebnis_json,
                                     rolle, sicherheit, fundstellen, modell, fehler, wer)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    [req.tenantId || 1, id, kontakt.user_id || null, projectId, name,
      e ? JSON.stringify(e) : null,
      e ? e.rolle : null, e ? e.sicherheit : null, e ? e.fundstellen.length : 0,
      lauf.modell || null, lauf.ok ? null : (lauf.grund || 'unbekannt'), req.user.id]));

  db.auditLog(req.user.id, 'PERSONENPRUEFUNG', 'crm_contact', id,
    lauf.ok ? `${e.sicherheit}, ${e.fundstellen.length} Fundstelle(n)` : `gescheitert: ${lauf.grund}`, req.ip);

  if (!lauf.ok) return res.status(502).json({ success: false, error: lauf.grund, data: { id: neueId } });
  res.json({ success: true, data: {
    id: neueId, ergebnis: e, hinweise: pp.auffaelligkeit(e, kontakt), modell: lauf.modell,
  } });
}));

/** Die Entscheidung des Menschen zu einer Prüfung festhalten. */
router.put('/pruefungen/:id', ...isStaff, canWrite, wrap(async (req, res) => {
  const ERLAUBT = ['offen', 'unbedenklich', 'bedenken', 'abgelehnt'];
  const bewertung = String(req.body.bewertung || '').toLowerCase();
  if (!ERLAUBT.includes(bewertung)) {
    return res.status(400).json({ success: false, error: 'Unbekannte Bewertung.' });
  }
  const vermerk = String(req.body.vermerk || '').trim().slice(0, 2000) || null;
  const p = await scoped(req, (t) => t.get('SELECT id, contact_id FROM personenpruefungen WHERE id = ?', [Number(req.params.id)]));
  if (!p) return res.status(404).json({ success: false, error: 'Prüfung nicht gefunden' });

  await scoped(req, (t) => t.run(
    'UPDATE personenpruefungen SET bewertung = ?, vermerk = ?, wer = ? WHERE id = ?',
    [bewertung, vermerk, req.user.id, p.id]));
  db.auditLog(req.user.id, 'PERSONENPRUEFUNG_BEWERTET', 'crm_contact', p.contact_id, bewertung, req.ip);
  res.json({ success: true, data: { id: p.id, bewertung } });
}));

// Maschinelle Vorschläge zu einer Firma: lesen, holen, übernehmen, ablehnen.
router.get('/companies/:id/vorschlaege', ...isStaff, wrap(async (req, res) => {
  const anr = require('../utils/anreicherung');
  const zeilen = await scoped(req, (t) => t.all(
    `SELECT * FROM anreicherung_vorschlaege WHERE objekt = 'firma' AND objekt_id = ? ORDER BY id DESC`,
    [Number(req.params.id)])).catch(() => []);
  res.json({ success: true, data: { vorschlaege: zeilen, dienst_eingerichtet: anr.eingerichtet() } });
}));

router.post('/companies/:id/vorschlaege', ...isStaff, canWrite, wrap(async (req, res) => {
  const anr = require('../utils/anreicherung');
  if (!anr.eingerichtet()) {
    return res.status(503).json({
      success: false, code: 'KEIN_DIENST',
      error: 'Es ist kein Dienst für Vorschläge eingerichtet. Ohne ihn wird nichts geraten.',
    });
  }
  const r = await anr.fuerFirma({
    get: (sql, p) => scoped(req, (t) => t.get(sql, p)),
    all: (sql, p) => scoped(req, (t) => t.all(sql, p)),
    run: (sql, p) => scoped(req, (t) => t.run(sql, p)),
    insert: (sql, p) => scoped(req, (t) => t.insert(sql, p)),
  }, Number(req.params.id), { actorId: req.user.id });
  if (r.fehler) return res.status(502).json({ success: false, error: r.fehler });
  res.json({ success: true, data: r });
}));

router.post('/vorschlaege/:id/uebernehmen', ...isStaff, canWrite, wrap(async (req, res) => {
  const anr = require('../utils/anreicherung');
  const r = await anr.uebernehmen({
    get: (sql, p) => scoped(req, (t) => t.get(sql, p)),
    run: (sql, p) => scoped(req, (t) => t.run(sql, p)),
  }, Number(req.params.id), req.user.id);
  if (!r.ok) return res.status(400).json({ success: false, error: r.grund });
  res.json({ success: true, data: r });
}));

router.post('/vorschlaege/:id/ablehnen', ...isStaff, canWrite, wrap(async (req, res) => {
  const anr = require('../utils/anreicherung');
  const r = await anr.ablehnen({
    get: (sql, p) => scoped(req, (t) => t.get(sql, p)),
    run: (sql, p) => scoped(req, (t) => t.run(sql, p)),
  }, Number(req.params.id), req.user.id);
  if (!r.ok) return res.status(400).json({ success: false, error: r.grund });
  res.json({ success: true, data: r });
}));

// ── Unternehmen: Liste (Suche + Filter) ─────────────────────────────────────
router.get('/companies', ...isStaff, wrap(async (req, res) => {
  const { q, industry, region, company_type, tag, sektor, rolle } = req.query;
  const where = ['1=1']; const params = [];
  // Wortweise suchen: „Muster GmbH Berlin" soll treffen, auch wenn Name und
  // Ort in verschiedenen Spalten stehen (v0.445).
  if (q) {
    const b = suchBedingung(q, ['c.name', 'c.city', 'c.website', 'c.street', 'c.sektor', 'c.schwerpunkt']);
    if (b) { where.push(`(${b.bedingung})`); params.push(...b.werte); }
  }
  if (industry) { where.push('c.industry = ?'); params.push(industry); }
  if (region) { where.push('c.region = ?'); params.push(region); }
  if (company_type) { where.push('c.company_type = ?'); params.push(company_type); }
  if (tag) { where.push('c.tags_json ILIKE ?'); params.push(`%"${tag}"%`); }
  if (sektor) { where.push('c.sektor = ?'); params.push(sektor); }
  if (rolle) { where.push('c.rollen_json ILIKE ?'); params.push(`%"${rolle}"%`); }

  const rows = await scoped(req, (t) => t.all(`
    SELECT c.*,
           (SELECT COUNT(*)::int FROM crm_company_contacts cc WHERE cc.company_id = c.id AND cc.ended_on IS NULL) AS contact_count,
           p.name AS parent_name
    FROM crm_companies c
    LEFT JOIN crm_companies p ON p.id = c.parent_company_id
    WHERE ${where.join(' AND ')}
    ORDER BY c.name ASC LIMIT 500`, params));
  res.json({ success: true, data: rows.map(r => ({ ...r, tags: safeJson(r.tags_json, []), rollen: safeJson(r.rollen_json, []) })) });
}));

// ── Dubletten-Check (vor dem Anlegen) ───────────────────────────────────────
router.get('/companies/duplicates', ...isStaff, wrap(async (req, res) => {
  const norm = normalizeName(req.query.name);
  if (!norm) return res.json({ success: true, data: [] });
  const rows = await scoped(req, (t) => t.all(
    `SELECT id, name, city, website, industry FROM crm_companies
     WHERE name_normalized = ? OR name_normalized ILIKE ? LIMIT 10`,
    [norm, `%${norm}%`]));
  res.json({ success: true, data: rows });
}));

router.get('/contacts/duplicates', ...isStaff, wrap(async (req, res) => {
  const email = String(req.query.email || '').toLowerCase().trim();
  if (!email) return res.json({ success: true, data: [] });
  const rows = await scoped(req, (t) => t.all(
    `SELECT id, first_name, last_name, email FROM crm_contacts WHERE lower(email) = ? LIMIT 10`, [email]));
  res.json({ success: true, data: rows });
}));

// ── Unternehmen: anlegen ────────────────────────────────────────────────────
const COMPANY_FIELDS = ['name', 'street', 'postal_code', 'city', 'country', 'website', 'industry', 'region',
  'revenue_band', 'employees', 'company_type', 'buyer_category', 'investment_criteria', 'description', 'notes',
  'parent_company_id', 'relation_to_parent',
  // v0.405: Sektor, Schwerpunkt und Rollen. company_type bleibt als alte
  // Firmenart erhalten, bis die Umstellung geprüft ist.
  'sektor', 'schwerpunkt'];

const vollstaendigkeit = require('../utils/vollstaendigkeit');

/**
 * Sektor, Schwerpunkt und Rollen prüfen.
 * Ein Schwerpunkt, der nicht zum Sektor passt, wird abgelehnt statt stillschweigend
 * gespeichert. Sonst entstehen Angaben wie "Handel / Private Equity".
 * @returns {string|null} Fehlertext oder null
 */
function pruefeEinordnung(body, sektorVorher) {
  if (body.sektor !== undefined) {
    const s = String(body.sektor || '').trim();
    if (!s || !vokabular.istSektor(s)) return 'Bitte wählen Sie einen Sektor aus der Liste.';
  }
  const sektor = body.sektor !== undefined ? String(body.sektor || '').trim() : (sektorVorher || '');
  if (body.schwerpunkt !== undefined) {
    const sp = String(body.schwerpunkt || '').trim();
    if (sp && !vokabular.schwerpunktPasst(sektor, sp)) return 'Der gewählte Schwerpunkt passt nicht zum Sektor.';
  }
  return null;
}

router.post('/companies', ...isStaff, canWrite, wrap(async (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) return res.status(400).json({ success: false, error: 'Firmenname ist erforderlich' });
  // Seit v0.405 Pflichtangabe. Ohne Sektor laesst sich eine Firma spaeter nicht
  // sinnvoll zuordnen, und genau das wollen wir nicht mehr nachträglich pflegen.
  const sektor = String(req.body.sektor || '').trim();
  if (!sektor || !vokabular.istSektor(sektor)) {
    return res.status(400).json({ success: false, error: 'Bitte wählen Sie einen Sektor aus der Liste.' });
  }
  const einordnungFehler = pruefeEinordnung(req.body, sektor);
  if (einordnungFehler) return res.status(400).json({ success: false, error: einordnungFehler });
  const rollen = vokabular.rollenBereinigen(req.body.rollen || []);

  // Dubletten-Warnung (kann mit force=true übergangen werden)
  if (!req.body.force) {
    const norm = normalizeName(name);
    const dupes = await scoped(req, (t) => t.all(
      `SELECT id, name, city FROM crm_companies WHERE name_normalized = ? LIMIT 5`, [norm]));
    if (dupes.length) {
      return res.status(409).json({ success: false, error: 'Mögliche Dublette gefunden', data: { duplicates: dupes } });
    }
  }

  // Anschrift in getrennten Feldern (v0.463). Wird geprüft, bevor irgendetwas
  // angelegt wird: Eine Firma mit halb falscher Adresse anzulegen und den
  // Fehler erst danach zu melden, wäre die unangenehmere Reihenfolge.
  const adressfelder = require('../utils/adressfelder');
  const adresse = adressfelder.eingangPruefen(req.body);
  if (adresse.fehler && adresse.fehler.length) {
    return res.status(400).json({ success: false, error: adresse.fehler.join(' ') });
  }

  const id = await scoped(req, (t) => t.insert(`
    INSERT INTO crm_companies (tenant_id, name, name_normalized, street, postal_code, city, country, website,
      industry, region, revenue_band, employees, company_type, buyer_category, investment_criteria,
      description, notes, tags_json, parent_company_id, relation_to_parent, created_by,
      sektor, schwerpunkt, rollen_json,
      strasse, hausnummer, adresszusatz, plz, ort, land, adresse_quelle, adresse_am)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?, ?, now())`,
    [req.tenantId || 1, name, normalizeName(name),
     req.body.street || null, req.body.postal_code || null, req.body.city || null, req.body.country || null,
     req.body.website || null, req.body.industry || null, req.body.region || null, req.body.revenue_band || null,
     req.body.employees ? Number(req.body.employees) : null, req.body.company_type || null,
     req.body.buyer_category || null, req.body.investment_criteria || null, req.body.description || null,
     req.body.notes || null, JSON.stringify(req.body.tags || []),
     req.body.parent_company_id || null, req.body.relation_to_parent || null, req.user.id,
     sektor, String(req.body.schwerpunkt || '').trim() || null, JSON.stringify(rollen),
     adresse.felder.strasse || null, adresse.felder.hausnummer || null, adresse.felder.adresszusatz || null,
     adresse.felder.plz || null, adresse.felder.ort || null, adresse.felder.land || 'DE', 'manuell']));

  db.auditLog(req.user.id, 'CRM_COMPANY_CREATED', 'crm_company', id, name, req.ip);
  res.status(201).json({ success: true, data: { id } });
}));

// ── Verlauf einer Firma: alles, was mit ihren Menschen passiert ist ────────
//
// Anlass: Eine Firma hat mehrere Ansprechpartner, und wer mit ihr verhandelt,
// will nicht drei Kontakte nacheinander öffnen, um den Stand zu kennen. Eine
// Mail an den Geschäftsführer und eine Nachricht an die Assistenz gehören in
// dieselbe Akte.
//
// Zusammengeführt wird nur zum Lesen. Die Ereignisse bleiben an ihren
// Kontakten, und zu jedem Eintrag steht, von wem er stammt. Ohne diese Angabe
// entstünde der Eindruck, die Firma selbst habe geschrieben, und bei einer
// Rückfrage wüsste niemand mehr, wen er ansprechen muss.
router.get('/companies/:id/verlauf', ...isStaff, wrap(async (req, res) => {
  const firma = await scoped(req, (t) => t.get('SELECT id, name FROM crm_companies WHERE id = ?', [req.params.id]));
  if (!firma) return res.status(404).json({ success: false, error: 'Unternehmen nicht gefunden' });

  const kontakte = await scoped(req, (t) => t.all(
    `SELECT k.id, k.first_name, k.last_name, k.email, k.user_id, cc.ended_on
       FROM crm_company_contacts cc JOIN crm_contacts k ON k.id = cc.contact_id
      WHERE cc.company_id = ? AND k.anonymized_at IS NULL
      ORDER BY cc.is_primary DESC, k.last_name LIMIT 25`, [req.params.id])).catch(() => []);

  const alles = [];
  for (const k of kontakte) {
    const name = [k.first_name, k.last_name].filter(Boolean).join(' ') || k.email || `Kontakt #${k.id}`;
    const ev = await contactActivity(req, k.id, k).catch(() => []);
    for (const e of ev) {
      alles.push({ ...e, kontakt_id: k.id, kontakt: name, ehemalig: !!k.ended_on });
    }
  }
  alles.sort((a, b) => new Date(b.ts) - new Date(a.ts));
  res.json({ success: true, data: {
    firma: firma.name,
    kontakte: kontakte.map((k) => ({
      id: k.id, name: [k.first_name, k.last_name].filter(Boolean).join(' ') || k.email, ehemalig: !!k.ended_on,
    })),
    verlauf: alles.slice(0, 200),
  } });
}));

// ── Unternehmen: Detail (Kontakte, Konzern, Historie) ───────────────────────
router.get('/companies/:id/detail', ...isStaff, wrap(async (req, res) => {
  const company = await scoped(req, (t) => t.get(`
    SELECT c.*, p.name AS parent_name FROM crm_companies c
    LEFT JOIN crm_companies p ON p.id = c.parent_company_id WHERE c.id = ?`, [req.params.id]));
  if (!company) return res.status(404).json({ success: false, error: 'Unternehmen nicht gefunden' });

  const contacts = await scoped(req, (t) => t.all(`
    SELECT cc.id AS link_id, cc.position, cc.is_primary, cc.started_on, cc.ended_on,
           k.id, k.salutation, k.title, k.first_name, k.last_name, k.email, k.phone, k.mobile,
           k.linkedin_url, k.is_decision_maker, k.consent_status, k.contact_status, k.responsibility
    FROM crm_company_contacts cc JOIN crm_contacts k ON k.id = cc.contact_id
    WHERE cc.company_id = ?
    ORDER BY cc.ended_on NULLS FIRST, cc.is_primary DESC, k.last_name`, [req.params.id]));

  const subsidiaries = await scoped(req, (t) => t.all(
    `SELECT id, name, relation_to_parent, city FROM crm_companies WHERE parent_company_id = ? ORDER BY name`, [req.params.id]));

  res.json({
    success: true,
    data: {
      company: { ...company, tags: safeJson(company.tags_json, []), rollen: safeJson(company.rollen_json, []) },
      // Bewusst eine Liste der fehlenden Felder, keine Prozentzahl.
      vollstaendigkeit: vollstaendigkeit.pruefe(company,
        contacts.filter((c) => !c.ended_on).map((c) => ({ last_name: c.last_name, email: c.email, responsibility: c.position || c.responsibility }))),
      contacts: contacts.filter(c => !c.ended_on),
      history: contacts.filter(c => c.ended_on),
      subsidiaries,
    },
  });
}));

router.put('/companies/:id', ...isStaff, canWrite, wrap(async (req, res) => {
  const existing = await scoped(req, (t) => t.get('SELECT id, sektor FROM crm_companies WHERE id = ?', [req.params.id]));
  if (!existing) return res.status(404).json({ success: false, error: 'Unternehmen nicht gefunden' });
  const einordnungFehler = pruefeEinordnung(req.body, existing.sektor);
  if (einordnungFehler) return res.status(400).json({ success: false, error: einordnungFehler });

  const sets = []; const params = [];
  for (const f of COMPANY_FIELDS) {
    if (req.body[f] !== undefined) {
      sets.push(`${f} = ?`);
      params.push(f === 'employees' ? (req.body[f] ? Number(req.body[f]) : null) : (req.body[f] || null));
    }
  }

  // ── Anschrift in getrennten Feldern (v0.463) ────────────────────────────
  //
  // Die Prüfung liegt in utils/adressfelder, damit Oberfläche und
  // Schnittstelle dieselbe benutzen. Von Hand gepflegte Angaben werden als
  // solche gekennzeichnet: Eine maschinelle Zerlegung darf sie später nicht
  // überschreiben, denn ein Mensch hat hier hingesehen.
  const adressfelder = require('../utils/adressfelder');
  if (['strasse', 'hausnummer', 'adresszusatz', 'plz', 'ort', 'land'].some((f) => req.body[f] !== undefined)) {
    const geprueft = adressfelder.eingangPruefen(req.body);
    if (geprueft.fehler && geprueft.fehler.length) {
      return res.status(400).json({ success: false, error: geprueft.fehler.join(' ') });
    }
    for (const [name, wert] of Object.entries(geprueft.felder)) { sets.push(`${name} = ?`); params.push(wert); }
    // Geleerte Felder gehören auch gespeichert, sonst lässt sich eine falsche
    // Hausnummer nie wieder loswerden.
    for (const f of ['strasse', 'hausnummer', 'adresszusatz', 'plz', 'ort']) {
      if (req.body[f] !== undefined && !geprueft.felder[f]) { sets.push(`${f} = ?`); params.push(null); }
    }
    sets.push('adresse_quelle = ?'); params.push('manuell');
    sets.push('adresse_am = now()');
  }
  if (req.body.name !== undefined) { sets.push('name_normalized = ?'); params.push(normalizeName(req.body.name)); }
  if (req.body.tags !== undefined) { sets.push('tags_json = ?'); params.push(JSON.stringify(req.body.tags || [])); }
  if (req.body.rollen !== undefined) {
    sets.push('rollen_json = ?'); params.push(JSON.stringify(vokabular.rollenBereinigen(req.body.rollen || [])));
  }
  if (!sets.length) return res.json({ success: true, data: { message: 'Nichts zu ändern' } });

  sets.push('updated_at = now()');
  params.push(req.params.id);
  await scoped(req, (t) => t.run(`UPDATE crm_companies SET ${sets.join(', ')} WHERE id = ?`, params));
  db.auditLog(req.user.id, 'CRM_COMPANY_UPDATED', 'crm_company', req.params.id, null, req.ip);
  res.json({ success: true, data: { message: 'Gespeichert' } });
}));

// ── Unternehmen zusammenführen (Dubletten aufräumen) ───────────────────────
// Alles von `source` wandert zu `target`: Kontakte, Funnel-Einträge, Töchter.
// Leere Felder in `target` werden aus `source` aufgefüllt (nichts geht verloren).
router.post('/companies/:id/merge', ...isStaff, canWrite, wrap(async (req, res) => {
  const targetId = Number(req.params.id);
  const sourceId = Number(req.body.source_id);
  if (!sourceId || sourceId === targetId) {
    return res.status(400).json({ success: false, error: 'Bitte ein anderes Unternehmen zum Zusammenführen wählen.' });
  }
  const target = await scoped(req, (t) => t.get('SELECT * FROM crm_companies WHERE id = ?', [targetId]));
  const source = await scoped(req, (t) => t.get('SELECT * FROM crm_companies WHERE id = ?', [sourceId]));
  if (!target || !source) return res.status(404).json({ success: false, error: 'Unternehmen nicht gefunden' });

  // 1) Leere Felder im Ziel aus der Quelle auffüllen
  const FILLABLE = ['street', 'postal_code', 'city', 'country', 'website', 'industry', 'region',
    'revenue_band', 'employees', 'company_type', 'buyer_category', 'investment_criteria', 'description'];
  const sets = []; const params = [];
  for (const f of FILLABLE) {
    if ((target[f] === null || target[f] === '' || target[f] === undefined) && source[f]) {
      sets.push(`${f} = ?`); params.push(source[f]);
    }
  }
  // Notizen zusammenführen statt überschreiben
  if (source.notes) {
    const merged = [target.notes, `, aus „${source.name}": ${source.notes}`].filter(Boolean).join('\n');
    sets.push('notes = ?'); params.push(merged);
  }
  // Tags vereinigen
  const tTags = safeJson(target.tags_json, []); const sTags = safeJson(source.tags_json, []);
  const allTags = [...new Set([...tTags, ...sTags])];
  if (allTags.length !== tTags.length) { sets.push('tags_json = ?'); params.push(JSON.stringify(allTags)); }
  if (sets.length) {
    sets.push('updated_at = now()');
    params.push(targetId);
    await scoped(req, (t) => t.run(`UPDATE crm_companies SET ${sets.join(', ')} WHERE id = ?`, params));
  }

  // 2) Kontaktzuordnungen umhängen (Dubletten vermeiden)
  const srcLinks = await scoped(req, (t) => t.all('SELECT * FROM crm_company_contacts WHERE company_id = ?', [sourceId]));
  let movedContacts = 0;
  for (const l of srcLinks) {
    const dup = await scoped(req, (t) => t.get(
      'SELECT id FROM crm_company_contacts WHERE company_id = ? AND contact_id = ?', [targetId, l.contact_id]));
    if (dup) {
      await scoped(req, (t) => t.run('DELETE FROM crm_company_contacts WHERE id = ?', [l.id]));
    } else {
      await scoped(req, (t) => t.run('UPDATE crm_company_contacts SET company_id = ? WHERE id = ?', [targetId, l.id]));
      movedContacts++;
    }
  }

  // 3) Funnel-Einträge und Konzern-Verweise umhängen
  await scoped(req, (t) => t.run('UPDATE crm_deal_parties SET company_id = ? WHERE company_id = ?', [targetId, sourceId])).catch(() => {});
  await scoped(req, (t) => t.run('UPDATE crm_companies SET parent_company_id = ? WHERE parent_company_id = ?', [targetId, sourceId])).catch(() => {});

  // 4) Quelle löschen
  await scoped(req, (t) => t.run('DELETE FROM crm_companies WHERE id = ?', [sourceId]));

  db.auditLog(req.user.id, 'CRM_COMPANY_MERGED', 'crm_company', targetId,
    `„${source.name}" → „${target.name}" (${movedContacts} Kontakte übernommen)`, req.ip);
  res.json({ success: true, data: { merged_into: targetId, moved_contacts: movedContacts } });
}));

router.delete('/companies/:id', ...isStaff, canDelete, wrap(async (req, res) => {
  await scoped(req, (t) => t.run('DELETE FROM crm_companies WHERE id = ?', [req.params.id]));
  db.auditLog(req.user.id, 'CRM_COMPANY_DELETED', 'crm_company', req.params.id, null, req.ip);
  res.json({ success: true, data: { message: 'Unternehmen gelöscht' } });
}));

// ── Kontakte ────────────────────────────────────────────────────────────────
const CONTACT_FIELDS = ['salutation', 'title', 'first_name', 'last_name', 'email', 'phone', 'mobile',
  'linkedin_url', 'location', 'responsibility', 'relationship', 'notes', 'consent_status', 'contact_status',
  'investment_focus', 'lead_source', 'lead_ref',
  // v0.400: strukturierte Anschrift, damit sie in der Kontaktakte pflegbar ist
  'street', 'postal_code', 'city', 'country'];
// Käufertyp am Kontakt (v0.291). Die Liste steht seit v0.400 nur noch an einer
// Stelle, in utils/vokabular, und wird von dort auch an die Oberfläche geliefert.
const vokabular = require('../utils/vokabular');
const BUYER_TYPES = vokabular.KAEUFERTYP_WERTE;
const cleanBuyerType = (v) => (vokabular.istKaeufertyp(v) ? v : null);

// ── Gemeinsames Vokabular für die Oberfläche ────────────────────────────────
// Damit Auswahlfelder in der Kontaktakte und im Dialog „Anfrage einfügen"
// dieselben Werte anbieten und niemand zweimal dasselbe pflegt.
router.get('/vokabular', ...isStaff, (req, res) => {
  res.json({ success: true, data: {
    kaeufertypen: vokabular.KAEUFERTYPEN,
    firmentypen: vokabular.FIRMENTYPEN,
    laender: vokabular.LAENDER,
    // Seit v0.405 ist die alte Firmenart in drei Angaben aufgeteilt.
    sektoren: vokabular.SEKTOREN,
    schwerpunkte: vokabular.SCHWERPUNKTE,
    rollen: vokabular.TRANSAKTIONSROLLEN,
    // Q&A seit v0.460. Die Kategorien sind eine Vorschlagsliste, kein Zwang.
    qa_kategorien: vokabular.QA_KATEGORIEN,
    qa_staende: vokabular.QA_STAENDE,
  } });
});

router.get('/contacts', ...isStaff, wrap(async (req, res) => {
  const { q, decision_makers, company_id, buyer_type } = req.query;
  const where = ['1=1']; const params = [];
  // „Bauer Daniel" muss dasselbe finden wie „Daniel Bauer" (v0.445). Dafür
  // wird die Eingabe in Wörter zerlegt, jedes Wort muss irgendwo vorkommen.
  if (q) {
    const b = suchBedingung(q, ['k.last_name', 'k.first_name', 'k.email', 'k.phone', 'k.mobile', 'k.location', 'k.responsibility']);
    if (b) { where.push(`(${b.bedingung})`); params.push(...b.werte); }
  }
  if (decision_makers === '1') where.push('k.is_decision_maker = 1');
  if (BUYER_TYPES.includes(buyer_type)) { where.push('k.buyer_type = ?'); params.push(buyer_type); }

  // ── Der Buchstabe gehört in die Abfrage (v0.559) ─────────────────────────
  //
  // Gemeldet: „Ich möchte etliche Namen mit N haben, aber es kommt keiner.
  // Auch bei anderen Buchstaben."
  //
  // Der Grund stand hier unten: LIMIT 500, sortiert nach Nachnamen. Von 3192
  // Kontakten kamen also die ersten 500 an, und das reicht etwa bis D. Der
  // Buchstabenfilter im Browser suchte danach in einer Liste, in der es N gar
  // nicht geben konnte, und meldete wahrheitsgemäss null Treffer.
  //
  // Ein Filter, der über einem abgeschnittenen Bestand arbeitet, ist kein
  // Filter, sondern eine Falle: Er antwortet ohne zu zögern und liegt falsch.
  // Deshalb fragt der Buchstabe jetzt die Datenbank.
  const buchstabe = String(req.query.letter || '').trim().toUpperCase().slice(0, 1);
  if (buchstabe) {
    const feld = "lower(btrim(coalesce(nullif(k.last_name, ''), k.first_name, '')))";
    if (buchstabe === '#') where.push(`(${feld} = '' OR left(${feld}, 1) !~ '[a-z]')`);
    else { where.push(`left(${feld}, 1) = ?`); params.push(buchstabe.toLowerCase()); }
  }
  if (company_id) { where.push('EXISTS (SELECT 1 FROM crm_company_contacts cc WHERE cc.contact_id = k.id AND cc.company_id = ? AND cc.ended_on IS NULL)'); params.push(company_id); }

  const rows = await scoped(req, (t) => t.all(`
    SELECT k.*,
      (SELECT string_agg(c.name, ', ') FROM crm_company_contacts cc
        JOIN crm_companies c ON c.id = cc.company_id
        WHERE cc.contact_id = k.id AND cc.ended_on IS NULL) AS companies,
      (SELECT string_agg(c.id::text, ',') FROM crm_company_contacts cc
        JOIN crm_companies c ON c.id = cc.company_id
        WHERE cc.contact_id = k.id AND cc.ended_on IS NULL) AS company_ids
    FROM crm_contacts k
    WHERE ${where.join(' AND ')}
    ORDER BY k.last_name, k.first_name LIMIT 500`, params));

  // v0.559: Wie viele es wirklich sind. Ein stilles Abschneiden bei 500 ist
  // genau der Fehler von oben in einer anderen Gestalt: Die Liste sieht
  // vollständig aus, und niemand sieht, dass sie es nicht ist.
  const gesamt = await scoped(req, (t) => t.get(
    `SELECT COUNT(*)::int AS n FROM crm_contacts k WHERE ${where.join(' AND ')}`, params))
    .catch(() => ({ n: rows.length }));

  res.json({
    success: true,
    data: rows.map(r => ({ ...r, tags: safeJson(r.tags_json, []) })),
    meta: { gesamt: (gesamt && gesamt.n) || rows.length, geliefert: rows.length, grenze: 500 },
  });
}));

// ── Freie Nachricht an einen Kontakt (ohne Vorlage, ohne Mandat) ───────────
// Für Gegenüber, die nie ein Konto anlegen werden: Sie schreiben aus der
// Plattform, die Antwort geht direkt an Sie zurück (Reply-To), und der ganze
// Verlauf steht trotzdem in der Kontakt-Historie. So wird der Thread vollständig,
// ohne dass die Gegenseite etwas tun muss.
router.post('/contacts/:id/send-message', ...isStaff, canSend, wrap(async (req, res) => {
  const k = await scoped(req, (t) => t.get(`
    SELECT k.*, (SELECT c.name FROM crm_company_contacts cc JOIN crm_companies c ON c.id = cc.company_id
                  WHERE cc.contact_id = k.id AND cc.ended_on IS NULL LIMIT 1) AS company_name
    FROM crm_contacts k WHERE k.id = ?`, [req.params.id]));
  if (!k) return res.status(404).json({ success: false, error: 'Kontakt nicht gefunden' });
  if (!k.email) return res.status(400).json({ success: false, error: 'Für diesen Kontakt ist keine E-Mail hinterlegt' });
  if (k.contact_status === 'do_not_contact' || k.consent_status === 'opt_out') {
    return res.status(400).json({ success: false, error: 'Dieser Kontakt hat der Ansprache widersprochen' });
  }

  const subject = String(req.body.subject || '').trim();
  const body = String(req.body.body || '').trim();
  if (!subject || body.length < 3) {
    return res.status(400).json({ success: false, error: 'Betreff und Text sind erforderlich' });
  }

  const projectId = req.body.project_id ? Number(req.body.project_id) : null;
  const project = projectId
    ? await scoped(req, (t) => t.get('SELECT * FROM projects WHERE id = ?', [projectId])).catch(() => null)
    : null;

  const { sendCampaignEmail, greetingLine } = require('../utils/email');
  const bodyHtml = body.split(/\n\s*\n/)
    .map(p => `<p style="font-size:13.5px;line-height:1.65;color:#333;">${
      p.trim().replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br/>')}</p>`)
    .join('');

  const ok = await sendCampaignEmail({
    to: k.email,
    subject,
    title: subject,
    salutation: greetingLine(k),
    bodyHtml,
    // Ohne konfigurierte Inbound-Adresse gehen Antworten direkt an den Absender.
    // Ist INBOUND_REPLY_TO gesetzt, gehen sie an die Plattform und landen im Thread.
    replyTo: process.env.INBOUND_REPLY_TO
      ? { email: process.env.INBOUND_REPLY_TO, name: 'CapitalMatch' }
      : { email: req.user.email, name: [req.user.first_name, req.user.last_name].filter(Boolean).join(' ') },
    signatureHtml: null,
    meta: { type: 'message', contactId: k.id, projectId, actorId: req.user.id, tenantId: req.tenantId || 1 },
  });

  // Ausgehende Mail in den Konversations-Thread schreiben (Zwei-Wege-Ansicht).
  if (ok) {
    await scoped(req, (t) => t.run(
      `INSERT INTO crm_messages (tenant_id, contact_id, project_id, direction, from_email, to_email, subject, body, source, created_by, sent_at)
       VALUES (?, ?, ?, 'out', ?, ?, ?, ?, 'manual', ?, now())`,
      [req.tenantId || 1, k.id, projectId, req.user.email, k.email, subject.slice(0, 300), body.slice(0, 8000), req.user.id])).catch(() => {});
  }

  // Ausgang auch in der Mandats-Historie vermerken, falls einem Mandat zugeordnet
  if (projectId) {
    await scoped(req, (t) => t.run(
      `UPDATE crm_deal_parties
          SET mails_sent = COALESCE(mails_sent,0) + 1, last_contact = CURRENT_DATE,
              first_contact = COALESCE(first_contact, CURRENT_DATE)
        WHERE project_id = ? AND contact_id = ?`, [projectId, k.id])).catch(() => {});
  }

  db.auditLog(req.user.id, 'CRM_MESSAGE_SENT', 'crm_contact', k.id,
    `${subject}${project ? ` (${project.codename})` : ''}`, req.ip);
  res.json({ success: true, data: { sent: !!ok, to: k.email } });
}));

// ── Unterlagen-Link ohne Registrierung (v0.306) ────────────────────────────
// Für Gegenüber, die weder ein Konto anlegen noch ein NDA zeichnen. Der Link
// läuft ab, lässt sich widerrufen und trägt beim Öffnen den Namen des Empfängers
// als Wasserzeichen. Vor dem Öffnen bestätigt der Empfänger die Vertraulichkeit.
const SHARE_DEFAULT_DAYS = 14;

router.get('/contacts/:id/share-links', ...isStaff, wrap(async (req, res) => {
  const rows = await scoped(req, (t) => t.all(`
    SELECT s.*, p.codename, d.filename
      FROM share_links s
      JOIN projects p ON p.id = s.project_id
      LEFT JOIN documents d ON d.id = s.document_id
     WHERE s.contact_id = ? ORDER BY s.created_at DESC LIMIT 20`, [req.params.id])).catch(() => []);
  res.json({ success: true, data: rows });
}));

router.post('/contacts/:id/share-links', ...isStaff, canSend, wrap(async (req, res) => {
  const k = await scoped(req, (t) => t.get('SELECT id, email, first_name, last_name FROM crm_contacts WHERE id = ?', [req.params.id]));
  if (!k) return res.status(404).json({ success: false, error: 'Kontakt nicht gefunden' });

  const projectId = Number(req.body.project_id);
  if (!projectId) return res.status(400).json({ success: false, error: 'Bitte ein Mandat wählen' });
  const project = await scoped(req, (t) => t.get('SELECT id, codename FROM projects WHERE id = ?', [projectId]));
  if (!project) return res.status(404).json({ success: false, error: 'Mandat nicht gefunden' });

  const scope = req.body.scope === 'expose' ? 'expose' : 'document';
  const documentId = scope === 'document' ? Number(req.body.document_id) || null : null;
  if (scope === 'document' && !documentId) {
    return res.status(400).json({ success: false, error: 'Bitte eine Unterlage wählen' });
  }
  if (documentId) {
    const doc = await scoped(req, (t) => t.get('SELECT id FROM documents WHERE id = ? AND project_id = ?', [documentId, projectId]));
    if (!doc) return res.status(404).json({ success: false, error: 'Unterlage gehört nicht zu diesem Mandat' });
  }

  const days = Math.min(Math.max(Number(req.body.days) || SHARE_DEFAULT_DAYS, 1), 90);
  const maxViews = req.body.max_views ? Math.min(Math.max(Number(req.body.max_views), 1), 50) : null;
  const token = require('crypto').randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + days * 24 * 3600 * 1000);

  const id = await scoped(req, (t) => t.insert(`
    INSERT INTO share_links (tenant_id, project_id, contact_id, scope, document_id, token, label,
                             recipient_email, expires_at, max_views, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [req.tenantId || 1, projectId, k.id, scope, documentId, token,
     req.body.label || null, k.email || null, expires, maxViews, req.user.id]));

  db.auditLog(req.user.id, 'SHARE_LINK_CREATED', 'project', projectId,
    `Unterlagen-Link für ${k.email || k.last_name}, gültig ${days} Tage`, req.ip);

  const base = process.env.FRONTEND_URL || 'https://www.capitalmatch.de';
  res.status(201).json({ success: true, data: { id, url: `${base}/unterlagen?token=${token}`, expires_at: expires } });
}));

router.post('/share-links/:id/revoke', ...isStaff, canWrite, wrap(async (req, res) => {
  await scoped(req, (t) => t.run('UPDATE share_links SET revoked_at = now() WHERE id = ?', [req.params.id]));
  db.auditLog(req.user.id, 'SHARE_LINK_REVOKED', 'share_link', req.params.id, null, req.ip);
  res.json({ success: true, data: { revoked: true } });
}));

// Unterlagen eines Mandats zur Auswahl im Link-Dialog
router.get('/deals/:projectId/documents', ...isStaff, wrap(async (req, res) => {
  const rows = await scoped(req, (t) => t.all(
    `SELECT id, filename, category, description FROM documents
      WHERE project_id = ? AND file_path IS NOT NULL ORDER BY created_at DESC LIMIT 100`,
    [req.params.projectId])).catch(() => []);
  res.json({ success: true, data: rows });
}));

// ── Plattform-Konten für die manuelle Verknüpfung suchen ───────────────────
// Nötig, wenn der Kontakt im CRM eine andere E-Mail hat als sein Konto.
router.get('/account-candidates', ...isStaff, wrap(async (req, res) => {
  const q = String(req.query.q || '').trim();
  // Auch hier wortweise: Wer den Kontakt im CRM „Bauer, Daniel" nennt, soll
  // das Konto nicht deshalb nicht finden (v0.445).
  const b = suchBedingung(q, ['u.first_name', 'u.last_name', 'u.email', 'u.company']);
  const suchWo = b ? `(${b.bedingung})` : '1 = 1';
  const suchWerte = b ? b.werte : [];
  const rows = await db.all(
    `SELECT u.id, u.email, u.role, u.first_name, u.last_name, u.company,
            (SELECT k.id FROM crm_contacts k WHERE k.user_id = u.id LIMIT 1) AS linked_contact_id
       FROM users u
      WHERE ${suchWo}
      ORDER BY u.last_name, u.first_name LIMIT 25`,
    suchWerte).catch(() => []);
  res.json({ success: true, data: rows.map(r => ({ ...r, name: [r.first_name, r.last_name].filter(Boolean).join(' ').trim() || r.email })) });
}));

// ── Konten und Kontakte abgleichen (v0.403) ────────────────────────────────
// Findet Kontakte, die in einem Mandat stehen, aber kein verknüpftes Konto
// haben, und schlägt das wahrscheinliche Konto vor. Ohne diese Verknüpfung
// bleibt der Datenraum zu, auch wenn NDA und Funnel längst grün aussehen.
router.get('/konto-abgleich', ...isStaff, wrap(async (req, res) => {
  const ergebnis = await require('../utils/kontoAbgleich').pruefe(qFor(req));
  res.json({ success: true, data: ergebnis });
}));

// ── Konto mit einem Kontakt verknüpfen oder die Verknüpfung lösen ──────────
router.put('/contacts/:id/account', ...isStaff, canWrite, wrap(async (req, res) => {
  const contact = await scoped(req, (t) => t.get('SELECT id, first_name, last_name FROM crm_contacts WHERE id = ?', [req.params.id]));
  if (!contact) return res.status(404).json({ success: false, error: 'Kontakt nicht gefunden' });

  const userId = req.body.user_id ? Number(req.body.user_id) : null;
  if (userId) {
    const u = await db.get('SELECT id, email FROM users WHERE id = ?', [userId]).catch(() => null);
    if (!u) return res.status(404).json({ success: false, error: 'Konto nicht gefunden' });
    const other = await scoped(req, (t) => t.get(
      'SELECT id FROM crm_contacts WHERE user_id = ? AND id <> ?', [userId, contact.id]));
    if (other) return res.status(409).json({ success: false, error: 'Dieses Konto ist bereits einem anderen Kontakt zugeordnet' });
  }
  await scoped(req, (t) => t.run('UPDATE crm_contacts SET user_id = ? WHERE id = ?', [userId, contact.id]));
  db.auditLog(req.user.id, userId ? 'CRM_ACCOUNT_LINKED' : 'CRM_ACCOUNT_UNLINKED', 'crm_contact', contact.id,
    `${[contact.first_name, contact.last_name].filter(Boolean).join(' ')} ${userId ? `→ Konto #${userId}` : '(Verknüpfung gelöst)'}`, req.ip);
  if (userId) { try { await require('../sync/phalanxpool').enqueueWriteback(contact.id); } catch { /* Rückmeldung best-effort */ } }
  res.json({ success: true, data: { user_id: userId } });
}));

router.post('/contacts', ...isStaff, canWrite, wrap(async (req, res) => {
  const last = String(req.body.last_name || '').trim();
  if (!last) return res.status(400).json({ success: false, error: 'Nachname ist erforderlich' });

  const email = req.body.email ? String(req.body.email).toLowerCase().trim() : null;
  if (email && !req.body.force) {
    const dupes = await scoped(req, (t) => t.all(
      `SELECT id, first_name, last_name, email FROM crm_contacts WHERE lower(email) = ? LIMIT 5`, [email]));
    if (dupes.length) return res.status(409).json({ success: false, error: 'Kontakt mit dieser E-Mail existiert bereits', data: { duplicates: dupes } });
  }

  const consent = ['unknown', 'opt_in', 'opt_out'].includes(req.body.consent_status) ? req.body.consent_status : 'unknown';
  const id = await scoped(req, (t) => t.insert(`
    INSERT INTO crm_contacts (tenant_id, salutation, title, first_name, last_name, email, phone, mobile,
      linkedin_url, location, responsibility, relationship, notes, tags_json, is_decision_maker,
      buyer_type, lead_source, lead_ref, consent_status, consent_at, contact_status, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [req.tenantId || 1, req.body.salutation || null, req.body.title || null, req.body.first_name || null, last,
     email, req.body.phone || null, req.body.mobile || null, req.body.linkedin_url || null,
     req.body.location || null, req.body.responsibility || null, req.body.relationship || null,
     req.body.notes || null, JSON.stringify(req.body.tags || []),
     req.body.is_decision_maker ? 1 : 0, cleanBuyerType(req.body.buyer_type),
     req.body.lead_source || null, req.body.lead_ref || null,
     consent, consent === 'opt_in' ? new Date() : null,
     ['active', 'do_not_contact', 'bounced'].includes(req.body.contact_status) ? req.body.contact_status : 'active',
     req.user.id]));

  // ── Die Firma darf ein Name sein (v0.546) ────────────────────────────────
  //
  // Anlass: Ein Mandant stand in Phalanx OS, aber nicht hier, weil der Pool nur
  // drei Schlagworte zieht. Im Funnel hiess es „Kein Treffer", und damit war
  // der Weg zu Ende. Wer an dieser Stelle einen Kontakt anlegt, hat den
  // Firmennamen im Kopf und keine Firmenkennung. Ohne diesen Zweig muesste er
  // die Firma erst woanders suchen oder anlegen, und genau dort bricht man ab.
  if (!req.body.company_id && req.body.company_name) {
    const name = String(req.body.company_name).trim();
    if (name) {
      const da = await scoped(req, (t) => t.get(
        'SELECT id FROM crm_companies WHERE lower(btrim(name)) = lower(btrim(?)) LIMIT 1', [name]));
      req.body.company_id = da ? da.id : await scoped(req, (t) => t.insert(
        'INSERT INTO crm_companies (tenant_id, name, created_by) VALUES (?, ?, ?) RETURNING id',
        [req.tenantId || 1, name, req.user.id]));
    }
  }

  // Optional direkt einem Unternehmen zuordnen
  if (req.body.company_id) {
    await scoped(req, (t) => t.run(
      `INSERT INTO crm_company_contacts (tenant_id, company_id, contact_id, position, is_primary)
       VALUES (?, ?, ?, ?, ?)`,
      [req.tenantId || 1, req.body.company_id, id, req.body.position || null, req.body.is_primary ? 1 : 0]));
  }

  // v0.537: Der Weg nach oben ist jetzt auch ein Datenweg. Best-effort:
  // Eine Meldung darf das Anlegen nie aufhalten.
  try { await require('../sync/phalanxpool').enqueueWriteback(id); } catch { /* Meldung best-effort */ }
  db.auditLog(req.user.id, 'CRM_CONTACT_CREATED', 'crm_contact', id, `${req.body.first_name || ''} ${last}`.trim(), req.ip);
  res.status(201).json({ success: true, data: { id } });
}));

router.put('/contacts/:id', ...isStaff, canWrite, wrap(async (req, res) => {
  const existing = await scoped(req, (t) => t.get('SELECT id, consent_status FROM crm_contacts WHERE id = ?', [req.params.id]));
  if (!existing) return res.status(404).json({ success: false, error: 'Kontakt nicht gefunden' });

  const sets = []; const params = [];
  for (const f of CONTACT_FIELDS) {
    if (req.body[f] !== undefined) { sets.push(`${f} = ?`); params.push(req.body[f] || null); }
  }
  if (req.body.is_decision_maker !== undefined) { sets.push('is_decision_maker = ?'); params.push(req.body.is_decision_maker ? 1 : 0); }
  if (req.body.buyer_type !== undefined) { sets.push('buyer_type = ?'); params.push(cleanBuyerType(req.body.buyer_type)); }
  if (req.body.tags !== undefined) { sets.push('tags_json = ?'); params.push(JSON.stringify(req.body.tags || [])); }
  // Einwilligung frisch erteilt → Zeitstempel setzen (DSGVO-Nachweis)
  if (req.body.consent_status === 'opt_in' && existing.consent_status !== 'opt_in') {
    sets.push('consent_at = now()');
  }
  if (!sets.length) return res.json({ success: true, data: { message: 'Nichts zu ändern' } });

  sets.push('updated_at = now()');
  params.push(req.params.id);
  await scoped(req, (t) => t.run(`UPDATE crm_contacts SET ${sets.join(', ')} WHERE id = ?`, params));
  // Gemeldet wird nur, wenn sich eines der Felder geändert hat, die drüben
  // ankommen. Ein Vermerk oder eine Einwilligung gehen die Gegenstelle nichts
  // an und sollen dort auch keine Zeile bewegen (v0.537).
  const GEMELDETE_FELDER = ['salutation', 'first_name', 'last_name', 'email', 'phone', 'mobile', 'responsibility', 'position'];
  if (GEMELDETE_FELDER.some((f) => req.body[f] !== undefined)) {
    try { await require('../sync/phalanxpool').enqueueWriteback(req.params.id); } catch { /* Meldung best-effort */ }
  }
  db.auditLog(req.user.id, 'CRM_CONTACT_UPDATED', 'crm_contact', req.params.id, null, req.ip);
  res.json({ success: true, data: { message: 'Gespeichert' } });
}));

router.delete('/contacts/:id', ...isStaff, canDelete, wrap(async (req, res) => {
  await scoped(req, (t) => t.run('DELETE FROM crm_contacts WHERE id = ?', [req.params.id]));
  db.auditLog(req.user.id, 'CRM_CONTACT_DELETED', 'crm_contact', req.params.id, null, req.ip);
  res.json({ success: true, data: { message: 'Kontakt gelöscht' } });
}));

// Kontakt-Detail inkl. aller (auch früherer) Unternehmenszuordnungen
router.get('/contacts/:id/detail', ...isStaff, wrap(async (req, res) => {
  const contact = await scoped(req, (t) => t.get('SELECT * FROM crm_contacts WHERE id = ?', [req.params.id]));
  if (!contact) return res.status(404).json({ success: false, error: 'Kontakt nicht gefunden' });
  const links = await scoped(req, (t) => t.all(`
    SELECT cc.id AS link_id, cc.position, cc.is_primary, cc.started_on, cc.ended_on,
           c.id AS company_id, c.name AS company_name, c.city
    FROM crm_company_contacts cc JOIN crm_companies c ON c.id = cc.company_id
    WHERE cc.contact_id = ? ORDER BY cc.ended_on NULLS FIRST, cc.started_on DESC`, [req.params.id]));

  // Sprint 20: Mandats-Zuordnungen dieses Kontakts (Rolle + Funnel-Stufe)
  const deals = await scoped(req, (t) => t.all(`
    SELECT dp.id AS party_id, dp.project_id, dp.party_role, dp.funnel_stage, dp.party_status, dp.next_step,
           dp.nda_status, dp.access_granted, dp.identity_revealed,
           p.codename, p.status AS project_status,
           (SELECT CASE
                     WHEN nr.signed_at IS NOT NULL OR nr.status IN ('signed', 'approved') THEN 'signed'
                     WHEN nr.status IN ('requested', 'sent', 'nda_pending') THEN 'open'
                     ELSE nr.status END
              FROM nda_requests nr
             WHERE nr.project_id = dp.project_id AND nr.user_id = ?
             ORDER BY nr.id DESC LIMIT 1) AS nda_online,
           -- v0.402: Die echte Freigabe steht in der Interessenten-Akte, nicht im
           -- CRM-Kennzeichen. Ohne sie hier war nicht zu erkennen, ob jemand
           -- tatsaechlich in den Datenraum kommt.
           (SELECT i.stage FROM interests i
             WHERE i.project_id = dp.project_id AND i.buyer_id = ?
             LIMIT 1) AS interest_stage,
           -- v0.504: Anzahl hinterlegter NDA-Dateien zu diesem Mandat. Das
           -- Kennzeichen nda_status behauptet „liegt vor"; diese Spalte sagt,
           -- ob es dafür auch einen Nachweis gibt.
           -- ACHTUNG: In dieser Zeichenkette ist jedes Fragezeichen ein
           -- Platzhalter, auch eines in einem Kommentar. Genau daran ist die
           -- erste Fassung gescheitert: vier Platzhalter, drei Werte, und die
           -- ganze Mandatsliste kam leer zurück.
           (SELECT count(*) FROM nda_dokumente nd
             WHERE nd.project_id = dp.project_id AND nd.contact_id = dp.contact_id
               AND nd.ersetzt_am IS NULL) AS nda_dateien
    FROM crm_deal_parties dp JOIN projects p ON p.id = dp.project_id
    WHERE dp.contact_id = ? ORDER BY dp.funnel_stage DESC`, [contact.user_id || 0, contact.user_id || 0, req.params.id]))
    // Ein stummes `catch` hat diesen Fehler einen Tag lang als „dieser Kontakt
    // ist keinem Mandat zugeordnet" ausgegeben. Eine leere Liste, die nach
    // einer Antwort aussieht, ist schlimmer als eine Fehlermeldung.
    .catch((e) => { console.error('CRM-Detail: Mandatsliste fehlgeschlagen:', e.message); return []; });

  // Aktivitäten-Timeline: Einladungen, Mailings, Reminder, Pflege-Links, Selbstpflege
  const activity = await contactActivity(req, req.params.id, contact);

  // Plattform-Konto (falls der Kontakt registriert ist). Fehlt die Verknüpfung,
  // suchen wir über die E-Mail und heilen die Brücke gleich mit: so taucht das
  // Konto (und damit Birdview) auch bei älteren Kontakten auf.
  //
  // v0.457: Die Fehler dieser beiden Abfragen wurden verschluckt. Aus „die
  // Abfrage ist gescheitert" wurde damit die Anzeige „kein Plattform-Konto",
  // und das ist keine kleinere Ungenauigkeit, sondern eine falsche Auskunft
  // über eine Person. Jetzt wird der Fehler mitgegeben und angezeigt.
  const ACCOUNT_FIELDS = 'id, email, role, is_approved, is_active, email_verified, created_at, last_login';
  let account = null; let accountFehler = null;
  try {
    if (contact.user_id) account = await db.get(`SELECT ${ACCOUNT_FIELDS} FROM users WHERE id = ?`, [contact.user_id]);
  } catch (e) { accountFehler = e.message; }
  if (!account && contact.email && !accountFehler) {
    try {
      // btrim: Ein Leerzeichen am Ende der Adresse im CRM hat sonst zur Folge,
      // dass hier kein Konto gefunden wird und an anderer Stelle schon.
      account = await db.get(
        `SELECT ${ACCOUNT_FIELDS} FROM users WHERE lower(btrim(email)) = lower(btrim(?)) ORDER BY id LIMIT 1`,
        [contact.email]);
    } catch (e) { accountFehler = e.message; }
    if (account) {
      await scoped(req, (t) => t.run(
        'UPDATE crm_contacts SET user_id = ? WHERE id = ? AND user_id IS NULL',
        [account.id, contact.id])).catch(() => {});
      contact.user_id = account.id;
    }
  }

  // Die zweite Hälfte der Wahrheit: Was hat der Kontakt als Plattform-Nutzer
  // hinterlegt? Käuferprofil (Suchkriterien) und gespeicherte Suchen liegen am
  // Konto, nicht am CRM-Kontakt. Über die Verknüpfung holen wir sie hier dazu.
  let buyerProfile = null; let searchProfiles = [];
  if (account && account.id) {
    buyerProfile = await db.get('SELECT * FROM buyer_profiles WHERE user_id = ?', [account.id]).catch(() => null);
    if (buyerProfile) {
      buyerProfile = {
        ...buyerProfile,
        industries: safeJson(buyerProfile.industries, []),
        regions: safeJson(buyerProfile.regions, []),
        deal_types: safeJson(buyerProfile.deal_types, []),
      };
    }
    searchProfiles = (await db.all(
      'SELECT id, name, criteria_json, notify_frequency, last_notified_at, created_at FROM search_profiles WHERE user_id = ? ORDER BY created_at DESC',
      [account.id]).catch(() => []))
      .map(s => ({ ...s, criteria: safeJson(s.criteria_json, {}) }));
  }

  res.json({
    success: true,
    data: {
      contact: { ...contact, tags: safeJson(contact.tags_json, []) },
      buyer_profile: buyerProfile,
      search_profiles: searchProfiles,
      current: links.filter(l => !l.ended_on),
      history: links.filter(l => l.ended_on),   // frühere Positionen / Unternehmenswechsel
      deals,
      activity,
      account,
      account_fehler: accountFehler,
      tasks: await scoped(req, (t) => t.all(
        `SELECT * FROM crm_tasks WHERE contact_id = ? AND status = 'open' ORDER BY due_on NULLS LAST`,
        [req.params.id])).catch(() => []),
    },
  });
}));

// Aktivitäten eines Kontakts, chronologisch: was ist wann rausgegangen, was kam zurück?
const EMAIL_TYPE_LABEL = {
  campaign: 'Ansprache', process: 'Prozess-Mail', invite: 'Einladung',
  profile_link: 'Pflege-Link', system: 'System-Mail', message: 'Nachricht',
};

async function contactActivity(req, contactId, contact = null) {
  const ev = [];
  const push = (ts, type, label, detail) => { if (ts) ev.push({ ts, type, label, detail: detail || null }); };

  const email = contact && contact.email ? String(contact.email) : null;
  // Die Plattform-Nachrichten haengen am Konto, nicht am CRM-Kontakt. Fehlt die
  // Verknuepfung, wird sie ueber die Adresse hergestellt (v0.445). Ohne das
  // blieb der Verlauf leer, obwohl im Nachrichtenfenster ein ganzes Gespraech
  // stand, und es sah aus, als sei nie etwas geschrieben worden.
  let userId = contact && contact.user_id ? contact.user_id : null;
  if (!userId && email) {
    const konto = await scoped(req, (t) => t.get(
      'SELECT id FROM users WHERE lower(email) = lower(?) LIMIT 1', [email])).catch(() => null);
    if (konto) userId = konto.id;
  }

  // Vollständiges Mail-Ausgangsbuch für diesen Kontakt: JEDE Mail, die an ihn ging
  // (Ansprache, Prozess, Einladung, NDA, System). Ein Klick zeigt später das Original.
  const sentMails = await scoped(req, (t) => t.all(
    `SELECT id, subject, mail_type, template_key, status, created_at
       FROM email_log
      WHERE contact_id = ?
         OR (? IS NOT NULL AND user_id = ?)
         OR (? IS NOT NULL AND lower(to_email) = lower(?))
      ORDER BY created_at DESC LIMIT 60`,
    [contactId, userId, userId, email, email])).catch(() => []);
  for (const m of sentMails) {
    const label = m.status === 'failed' ? 'E-Mail fehlgeschlagen' : 'E-Mail versendet';
    const kind = EMAIL_TYPE_LABEL[m.mail_type] || m.mail_type || 'E-Mail';
    push(m.created_at, 'mail', label, [kind, m.subject].filter(Boolean).join(': '));
  }

  const invites = await scoped(req, (t) => t.all(
    `SELECT i.*, p.codename FROM crm_invitations i LEFT JOIN projects p ON p.id = i.project_id
      WHERE i.contact_id = ? ORDER BY i.invited_at DESC LIMIT 30`, [contactId])).catch(() => []);
  for (const i of invites) {
    push(i.invited_at, 'invite', 'Einladung versendet', i.codename ? `Mandat ${i.codename}` : 'Plattform-Einladung');
    push(i.opened_at, 'open', 'Einladung geöffnet', null);
    push(i.consent_at, 'consent', 'Einwilligung erteilt', `Nachweis: ${i.consent_text_version || 'k. A.'} · IP ${i.consent_ip || 'k. A.'}`);
    push(i.registered_at, 'register', 'Konto angelegt', i.email);
    if (i.status === 'declined') push(i.invited_at, 'decline', 'Widerspruch erklärt', 'Kontakt wird nicht mehr angeschrieben');
  }

  const mails = await scoped(req, (t) => t.all(`
    SELECT r.*, c.name AS campaign_name, c.purpose, p.codename
    FROM crm_campaign_recipients r
    JOIN crm_campaigns c ON c.id = r.campaign_id
    LEFT JOIN projects p ON p.id = c.project_id
    WHERE r.contact_id = ? ORDER BY r.sent_at DESC LIMIT 30`, [contactId])).catch(() => []);
  for (const m of mails) {
    // Der Erstversand steht bereits im Mail-Ausgangsbuch (email_log); hier nur die
    // kampagnenspezifischen Ereignisse, damit nichts doppelt erscheint.
    push(m.last_reminder_at, 'reminder', `Erinnerung ${m.reminder_count}/2 versendet`, m.codename ? `Mandat ${m.codename}` : null);
    push(m.responded_at, 'response', 'Reaktion erfasst', m.skip_reason || null);
  }

  // Chat-Nachrichten (Plattform-Chat) des zum Kontakt gehörenden Nutzers
  if (userId) {
    const chat = await scoped(req, (t) => t.all(
      `SELECT m.body, m.sender_id, m.created_at, p.codename
         FROM messages m LEFT JOIN projects p ON p.id = m.project_id
        WHERE m.sender_id = ? OR m.recipient_id = ?
        ORDER BY m.created_at DESC LIMIT 30`, [userId, userId])).catch(() => []);
    for (const c of chat) {
      const fromContact = c.sender_id === userId;
      push(c.created_at, fromContact ? 'chat_in' : 'chat_out',
        fromContact ? 'Nachricht vom Kontakt' : 'Nachricht an den Kontakt',
        [c.codename ? `Mandat ${c.codename}` : null, String(c.body || '').replace(/<[^>]+>/g, '').slice(0, 400)].filter(Boolean).join(' · ') || null);
    }
  }

  const plinks = await scoped(req, (t) => t.all(
    `SELECT * FROM crm_profile_links WHERE contact_id = ? ORDER BY id DESC LIMIT 10`, [contactId])).catch(() => []);
  for (const l of plinks) {
    push(l.created_at, 'link', 'Pflege-Link versendet', l.requires_approval ? 'Änderungen nur nach Freigabe' : 'Änderungen werden direkt übernommen');
    push(l.last_opened_at, 'open', 'Pflege-Link geöffnet', null);
    push(l.last_saved_at, 'selfcare', 'Kontakt hat Daten gespeichert', null);
  }

  const changes = await scoped(req, (t) => t.all(
    `SELECT * FROM crm_profile_changes WHERE contact_id = ? ORDER BY id DESC LIMIT 20`, [contactId])).catch(() => []);
  for (const c of changes) {
    const fields = Object.keys(safeJson(c.after_json, {})).join(', ');
    push(c.created_at, 'selfcare', c.status === 'pending' ? 'Selbstpflege, wartet auf Freigabe' : 'Selbstpflege übernommen', fields || null);
  }

  // Eingegangene Antworten (BCC-Ingest oder manuell erfasst). Ausgehende Mails
  // erscheinen bereits über das Ausgangsbuch (email_log), daher hier nur „in",
  // um Doppelungen in der Timeline zu vermeiden. Die vollständige Zwei-Wege-
  // Konversation zeigt der eigene Konversations-Tab.
  const msgs = await scoped(req, (t) => t.all(
    `SELECT m.*, p.codename FROM crm_messages m LEFT JOIN projects p ON p.id = m.project_id
      WHERE m.contact_id = ? AND m.direction = 'in' ORDER BY COALESCE(m.sent_at, m.created_at) DESC LIMIT 30`, [contactId])).catch(() => []);
  for (const m of msgs) {
    push(m.sent_at || m.created_at, 'reply_in', 'Antwort eingegangen',
      [m.codename ? `Mandat ${m.codename}` : null, m.subject].filter(Boolean).join(' · ') || null);
  }

  // Wiedervorlagen
  const tasks = await scoped(req, (t) => t.all(
    `SELECT * FROM crm_tasks WHERE contact_id = ? ORDER BY id DESC LIMIT 20`, [contactId])).catch(() => []);
  for (const t of tasks) {
    push(t.created_at, 'task', `Wiedervorlage: ${t.title}`, t.due_on ? `fällig ${new Date(t.due_on).toLocaleDateString('de-DE')}` : null);
    push(t.done_at, 'task_done', `Erledigt: ${t.title}`, null);
  }

  return ev.sort((a, b) => new Date(b.ts) - new Date(a.ts)).slice(0, 80);
}

// Kompakte Kontaktliste fürs Admin-Dashboard (Suche über Name, E-Mail, Unternehmen)
router.get('/contacts/search', ...isStaff, wrap(async (req, res) => {
  const q = `%${String(req.query.q || '').toLowerCase()}%`;
  const rows = await scoped(req, (t) => t.all(`
    SELECT k.id, k.salutation, k.title, k.first_name, k.last_name, k.email, k.phone, k.mobile,
           k.consent_status, k.contact_status, k.is_decision_maker, k.user_id, k.profile_updated_at,
           k.linkedin_url, k.source, k.pool_contact_id,
           (SELECT string_agg(c.name, ', ') FROM crm_company_contacts cc JOIN crm_companies c ON c.id = cc.company_id
             WHERE cc.contact_id = k.id AND cc.ended_on IS NULL) AS companies,
           (SELECT COUNT(*)::int FROM crm_deal_parties dp WHERE dp.contact_id = k.id) AS deals,
           (SELECT MAX(r.sent_at) FROM crm_campaign_recipients r WHERE r.contact_id = k.id) AS last_mail
    FROM crm_contacts k
    WHERE (? = '%%' OR lower(coalesce(k.first_name,'') || ' ' || coalesce(k.last_name,'') || ' ' || coalesce(k.email,'')) LIKE ?
           OR EXISTS (SELECT 1 FROM crm_company_contacts cc JOIN crm_companies c ON c.id = cc.company_id
                       WHERE cc.contact_id = k.id AND lower(c.name) LIKE ?))
    ORDER BY k.last_name, k.first_name LIMIT 200`, [q, q, q]));
  res.json({ success: true, data: { contacts: rows } });
}));

// ── Zuordnung Kontakt ↔ Unternehmen ─────────────────────────────────────────
router.post('/companies/:id/contacts', ...isStaff, wrap(async (req, res) => {
  const contactId = Number(req.body.contact_id);
  if (!contactId) return res.status(400).json({ success: false, error: 'contact_id fehlt' });
  const dup = await scoped(req, (t) => t.get(
    `SELECT id FROM crm_company_contacts WHERE company_id = ? AND contact_id = ? AND ended_on IS NULL`,
    [req.params.id, contactId]));
  if (dup) return res.status(409).json({ success: false, error: 'Kontakt ist diesem Unternehmen bereits zugeordnet.' });

  const id = await scoped(req, (t) => t.insert(
    `INSERT INTO crm_company_contacts (tenant_id, company_id, contact_id, position, is_primary, started_on)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [req.tenantId || 1, req.params.id, contactId, req.body.position || null,
     req.body.is_primary ? 1 : 0, req.body.started_on || null]));
  // Die Firma ist eines der Felder, die nach oben gehen (v0.537).
    try { await require('../sync/phalanxpool').enqueueWriteback(contactId); } catch { /* Meldung best-effort */ }
  res.status(201).json({ success: true, data: { id } });
}));

// Position beenden (→ wandert in die Historie) oder Angaben ändern
router.put('/links/:linkId', ...isStaff, wrap(async (req, res) => {
  const sets = []; const params = [];
  for (const f of ['position', 'started_on', 'ended_on']) {
    if (req.body[f] !== undefined) { sets.push(`${f} = ?`); params.push(req.body[f] || null); }
  }
  if (req.body.is_primary !== undefined) { sets.push('is_primary = ?'); params.push(req.body.is_primary ? 1 : 0); }
  if (!sets.length) return res.json({ success: true, data: { message: 'Nichts zu ändern' } });
  params.push(req.params.linkId);
  await scoped(req, (t) => t.run(`UPDATE crm_company_contacts SET ${sets.join(', ')} WHERE id = ?`, params));
  res.json({ success: true, data: { message: 'Gespeichert' } });
}));

router.delete('/links/:linkId', ...isStaff, wrap(async (req, res) => {
  await scoped(req, (t) => t.run('DELETE FROM crm_company_contacts WHERE id = ?', [req.params.linkId]));
  res.json({ success: true, data: { message: 'Zuordnung entfernt' } });
}));

// ── CSV-Export ──────────────────────────────────────────────────────────────
const csvCell = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
const toCsv = (headers, rows) =>
  '﻿' + [headers.map(csvCell).join(';'), ...rows.map(r => r.map(csvCell).join(';'))].join('\n');

router.get('/export/companies', ...isStaff, canExport, wrap(async (req, res) => {
  const rows = await scoped(req, (t) => t.all('SELECT * FROM crm_companies ORDER BY name'));
  const headers = ['Name', 'Strasse', 'PLZ', 'Ort', 'Land', 'Website', 'Branche', 'Region', 'Umsatz',
    'Mitarbeiter', 'Unternehmensart', 'Kaeuferkategorie', 'Investitionskriterien', 'Beschreibung', 'Notizen', 'Tags'];
  const body = rows.map(c => [c.name, c.street, c.postal_code, c.city, c.country, c.website, c.industry, c.region,
    c.revenue_band, c.employees, c.company_type, c.buyer_category, c.investment_criteria, c.description, c.notes,
    safeJson(c.tags_json, []).join(', ')]);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="CRM_Unternehmen.csv"');
  res.send(toCsv(headers, body));
}));

router.get('/export/contacts', ...isStaff, canExport, wrap(async (req, res) => {
  const rows = await scoped(req, (t) => t.all(`
    SELECT k.*, (SELECT string_agg(c.name, ', ') FROM crm_company_contacts cc JOIN crm_companies c ON c.id = cc.company_id
                 WHERE cc.contact_id = k.id AND cc.ended_on IS NULL) AS companies
    FROM crm_contacts k ORDER BY k.last_name`));
  const headers = ['Anrede', 'Titel', 'Vorname', 'Nachname', 'Position/Unternehmen', 'Email', 'Telefon', 'Mobil',
    'LinkedIn', 'Standort', 'Verantwortung', 'Beziehung', 'Entscheider', 'Einwilligung', 'Kontaktstatus', 'Notizen'];
  const body = rows.map(k => [k.salutation, k.title, k.first_name, k.last_name, k.companies, k.email, k.phone,
    k.mobile, k.linkedin_url, k.location, k.responsibility, k.relationship,
    k.is_decision_maker ? 'ja' : 'nein', k.consent_status, k.contact_status, k.notes]);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="CRM_Kontakte.csv"');
  res.send(toCsv(headers, body));
}));

// ── CSV-Import (Text im Body; ; oder , als Trenner) ─────────────────────────
function parseCsv(text) {
  const clean = String(text || '').replace(/^﻿/, '').trim();
  if (!clean) return [];
  const lines = clean.split(/\r?\n/);
  const delim = (lines[0].match(/;/g) || []).length >= (lines[0].match(/,/g) || []).length ? ';' : ',';
  const splitLine = (line) => {
    const out = []; let cur = ''; let inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') { if (inQ && line[i + 1] === '"') { cur += '"'; i++; } else inQ = !inQ; }
      else if (ch === delim && !inQ) { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out.map(s => s.trim());
  };
  const headers = splitLine(lines[0]).map(h => h.toLowerCase().replace(/[^a-zäöüß]/g, ''));
  return lines.slice(1).filter(l => l.trim()).map(l => {
    const cells = splitLine(l);
    const row = {};
    headers.forEach((h, i) => { row[h] = cells[i] ?? ''; });
    return row;
  });
}
// Tolerante Spaltenzuordnung (deutsche und englische Kopfzeilen)
const pick = (row, ...keys) => { for (const k of keys) if (row[k]) return row[k]; return null; };

router.post('/import/companies', ...isStaff, canWrite, wrap(async (req, res) => {
  const rows = parseCsv(req.body.csv);
  if (!rows.length) return res.status(400).json({ success: false, error: 'Keine Datenzeilen gefunden.' });
  let created = 0, skipped = 0;
  for (const r of rows) {
    const name = pick(r, 'name', 'firmenname', 'unternehmen', 'company');
    if (!name) { skipped++; continue; }
    const norm = normalizeName(name);
    const dup = await scoped(req, (t) => t.get('SELECT id FROM crm_companies WHERE name_normalized = ?', [norm]));
    if (dup) { skipped++; continue; }  // Dubletten werden übersprungen
    await scoped(req, (t) => t.insert(`
      INSERT INTO crm_companies (tenant_id, name, name_normalized, street, postal_code, city, country, website,
        industry, region, revenue_band, employees, company_type, buyer_category, investment_criteria, notes, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.tenantId || 1, name, norm,
       pick(r, 'strasse', 'straße', 'street'), pick(r, 'plz', 'postleitzahl', 'postalcode', 'zip'),
       pick(r, 'ort', 'stadt', 'city'), pick(r, 'land', 'country'), pick(r, 'website', 'web', 'url'),
       pick(r, 'branche', 'industry'), pick(r, 'region'), pick(r, 'umsatz', 'revenue'),
       Number(pick(r, 'mitarbeiter', 'employees')) || null,
       pick(r, 'unternehmensart', 'typ', 'type'), pick(r, 'kaeuferkategorie', 'käuferkategorie'),
       pick(r, 'investitionskriterien', 'kriterien'), pick(r, 'notizen', 'notes'), req.user.id]));
    created++;
  }
  db.auditLog(req.user.id, 'CRM_IMPORT_COMPANIES', 'crm_company', null, `${created} angelegt, ${skipped} übersprungen`, req.ip);
  res.json({ success: true, data: { created, skipped, total: rows.length } });
}));

const li = require('../utils/linkedinImport');

// Kontakt-Import (CSV). Erkennt zusätzlich LinkedIn, Käufertyp, Mandat, Passung,
// Prio, Quelle, Notiz. Dublettenprüfung in der Reihenfolge E-Mail, LinkedIn-URL,
// eindeutiger Namensschlüssel; bei Treffer wird angereichert statt neu angelegt.
// Je Zeile mit Mandat entsteht ein Funnel-Eintrag (Stufe 2 Ansprache, Quelle
// linkedin_import), außer der Kontakt hat bereits ein Plattformkonto.
router.post('/import/contacts', ...isStaff, canWrite, wrap(async (req, res) => {
  const rows = parseCsv(req.body.csv);
  if (!rows.length) return res.status(400).json({ success: false, error: 'Keine Datenzeilen gefunden.' });
  const tenant = req.tenantId || 1;
  const results = [];
  let created = 0, enriched = 0, registered = 0, parties = 0, skipped = 0;

  // Namensschlüssel-Index einmal laden (nur bei genau einem Treffer verknüpfen)
  const allNames = await scoped(req, (t) => t.all('SELECT id, first_name, last_name FROM crm_contacts')).catch(() => []);

  for (const r of rows) {
    const first = pick(r, 'vorname', 'firstname');
    const last = pick(r, 'nachname', 'lastname', 'name');
    if (!last) { skipped++; results.push({ first, last, linkedin: null, result: 'übersprungen (kein Name)', account: '', mandat: pick(r, 'mandat', 'codename') || '', contact_id: '' }); continue; }
    const email = (pick(r, 'email', 'mail', 'emailadresse') || '').toLowerCase() || null;
    const linkedin = li.normalizeLinkedin(pick(r, 'linkedin', 'linkedinurl'));
    const buyerType = li.mapBuyerType(pick(r, 'käufertyp', 'kaeufertyp', 'buyertype'));
    const buyerTypeRaw = pick(r, 'käufertyp', 'kaeufertyp', 'buyertype');
    const source = pick(r, 'quelle', 'source') || 'linkedin_import';
    const note = pick(r, 'notiz', 'notizen', 'notes');
    const passung = pick(r, 'passung');
    const prio = pick(r, 'prio', 'priority');
    const codename = pick(r, 'mandat', 'codename', 'projekt');

    // ── Dublettenprüfung: (1) E-Mail (2) LinkedIn (3) eindeutiger Name ──
    let contact = null;
    if (email) contact = await scoped(req, (t) => t.get('SELECT * FROM crm_contacts WHERE lower(email) = ?', [email])).catch(() => null);
    if (!contact && linkedin) {
      contact = await scoped(req, (t) => t.get('SELECT * FROM crm_contacts WHERE linkedin_url = ? OR lower(linkedin_url) = ?', [linkedin, linkedin])).catch(() => null);
    }
    if (!contact && first && last) {
      const key = li.nameKey(first, last);
      const matches = allNames.filter((c) => li.nameKey(c.first_name, c.last_name) === key);
      if (matches.length === 1) contact = await scoped(req, (t) => t.get('SELECT * FROM crm_contacts WHERE id = ?', [matches[0].id])).catch(() => null);
    }

    let contactId, outcome;
    if (contact) {
      // Anreichern: nur leere Felder füllen, Tags zusammenführen, Notiz anhängen.
      contactId = contact.id;
      let tags = []; try { tags = JSON.parse(contact.tags_json || '[]'); } catch { tags = []; }
      tags = li.buildTags({ passung, prio, buyerTypeRaw, existing: tags });
      const mergedNote = note && !(contact.notes || '').includes(note)
        ? ((contact.notes ? contact.notes + '\n' : '') + note) : contact.notes;
      await scoped(req, (t) => t.run(`
        UPDATE crm_contacts SET
          linkedin_url = COALESCE(linkedin_url, ?),
          buyer_type = COALESCE(NULLIF(buyer_type, ''), ?),
          relationship = COALESCE(NULLIF(relationship, ''), ?),
          source = COALESCE(NULLIF(source, ''), ?),
          location = COALESCE(NULLIF(location, ''), ?),
          responsibility = COALESCE(NULLIF(responsibility, ''), ?),
          tags_json = ?, notes = ?, updated_at = now()
        WHERE id = ?`,
        [linkedin, buyerType, 'LinkedIn-Kontakt', source, pick(r, 'standort', 'location'),
         pick(r, 'position', 'funktion', 'verantwortung', 'responsibility'),
         JSON.stringify(tags), mergedNote, contactId])).catch(() => {});
    try { await require('../sync/phalanxpool').enqueueWriteback(contactId); } catch { /* Meldung best-effort */ }
      enriched++; outcome = 'angereichert';
    } else {
      const tags = li.buildTags({ passung, prio, buyerTypeRaw });
      contactId = await scoped(req, (t) => t.insert(`
        INSERT INTO crm_contacts (tenant_id, salutation, title, first_name, last_name, email, phone, mobile,
          linkedin_url, location, responsibility, notes, buyer_type, relationship, source, tags_json,
          consent_status, contact_status, is_decision_maker, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unknown', 'active', ?, ?)`,
        [tenant, pick(r, 'anrede', 'salutation'), pick(r, 'titel', 'title'), first, last, email,
         pick(r, 'telefon', 'phone', 'tel'), pick(r, 'mobil', 'mobile', 'handy'), linkedin,
         pick(r, 'standort', 'location'), pick(r, 'position', 'funktion', 'verantwortung', 'responsibility'),
         note, buyerType, 'LinkedIn-Kontakt', source, JSON.stringify(tags),
         /ja|yes|1|true/i.test(pick(r, 'entscheider', 'decisionmaker') || '') ? 1 : 0, req.user.id]));
    try { await require('../sync/phalanxpool').enqueueWriteback(contactId); } catch { /* Meldung best-effort */ }
      created++; outcome = 'neu angelegt';
      allNames.push({ id: contactId, first_name: first, last_name: last });
    }

    // Unternehmen zuordnen (falls angegeben und noch nicht verknüpft)
    const companyName = pick(r, 'unternehmen', 'firma', 'company', 'firmenname');
    if (companyName) {
      const norm = normalizeName(companyName);
      let comp = await scoped(req, (t) => t.get('SELECT id FROM crm_companies WHERE name_normalized = ?', [norm])).catch(() => null);
      if (!comp) {
        const newId = await scoped(req, (t) => t.insert(
          `INSERT INTO crm_companies (tenant_id, name, name_normalized, created_by) VALUES (?, ?, ?, ?)`,
          [tenant, companyName, norm, req.user.id]));
        comp = { id: newId };
      }
      const linkExists = await scoped(req, (t) => t.get('SELECT id FROM crm_company_contacts WHERE company_id = ? AND contact_id = ?', [comp.id, contactId])).catch(() => null);
      if (!linkExists) await scoped(req, (t) => t.run(
        `INSERT INTO crm_company_contacts (tenant_id, company_id, contact_id, position) VALUES (?, ?, ?, ?)`,
        [tenant, comp.id, contactId, pick(r, 'position', 'funktion')])).catch(() => {});
    }

    // Konto vorhanden? (verknüpft oder per E-Mail auffindbar)
    const acc = await db.get('SELECT id, created_at FROM users WHERE id = ? OR lower(email) = lower(?) ORDER BY id LIMIT 1',
      [contact && contact.user_id ? contact.user_id : 0, email || '___none___']).catch(() => null);
    const hasAccount = !!acc;
    if (hasAccount) { registered++; if (outcome === 'neu angelegt') outcome = 'neu angelegt (Konto vorhanden)'; }

    // Funnel-Eintrag am Mandat (nur wenn Mandat existiert und kein Konto vorhanden)
    let project = null;
    if (codename) project = await scoped(req, (t) => t.get('SELECT id FROM projects WHERE codename = ?', [codename])).catch(() => null);
    if (project && !hasAccount) {
      const existP = await scoped(req, (t) => t.get('SELECT id FROM crm_deal_parties WHERE project_id = ? AND contact_id = ?', [project.id, contactId])).catch(() => null);
      if (!existP) {
        await scoped(req, (t) => t.run(`
          INSERT INTO crm_deal_parties (tenant_id, project_id, contact_id, party_role, funnel_stage, party_status, source, next_step, stage_changed_at, created_by)
          VALUES (?, ?, ?, 'buyer', 2, 'open', 'linkedin_import', ?, now(), ?)`,
          [tenant, project.id, contactId, 'Über LinkedIn angesprochen, wartet auf Selbstregistrierung', req.user.id])).catch(() => {});
        parties++;
      }
    }

    results.push({
      first: first || '', last, linkedin: linkedin || '',
      result: outcome, account: hasAccount ? 'Konto vorhanden' : '',
      mandat: codename || '', contact_id: contactId,
    });
  }

  db.auditLog(req.user.id, 'CRM_IMPORT_CONTACTS', 'crm_contact', null,
    `${created} neu, ${enriched} angereichert, ${registered} mit Konto, ${parties} Funnel-Einträge`, req.ip);
  res.json({ success: true, data: { created, enriched, registered, parties, skipped, total: rows.length, results } });
}));

// ═══════════════════════════════════════════════════════════════════════════
// Sprint 20: CRM II: Beteiligtenrollen & Sell-Side-Funnel je Mandat
// ═══════════════════════════════════════════════════════════════════════════
// Neun Stufen (v0.302). Zwischenzustände wie Namensnennung, Zugang oder
// Due Diligence stehen als Merkmal an der Partei, nicht als eigene Spalte.
const FUNNEL_STAGES = [
  { key: 0, label: 'Longlist zur Freigabe' },
  { key: 1, label: 'Shortlist freigegeben' },
  { key: 2, label: 'Ansprache' },
  { key: 3, label: 'NDA' },
  { key: 4, label: 'Datenraum-Zugang' },
  { key: 5, label: 'LOI' },
  { key: 6, label: 'Verhandlung' },
  { key: 7, label: 'Closing / Signing' },
  { key: 8, label: 'Abschluss' },
];
const PARTY_ROLES = ['buyer', 'advisor', 'seller', 'process', 'bank', 'lawyer', 'target', 'other'];
const PARTY_STATUS = ['active', 'dropped', 'open', 'unclear'];
const STAGNANT_DAYS = 30;

// Mandate mit Funnel-Zahlen (Auswahl fürs Board)
router.get('/deals', ...isStaff, wrap(async (req, res) => {
  // Sichtbarkeit: Admin/Eigentümer sehen alle Mandate, Berater und Assistenz nur die,
  // die ihnen gehören oder in denen sie Mitglied sind.
  const sc = projectScope(req.user, 'p');
  const rows = await scoped(req, (t) => t.all(`
    SELECT p.id, p.codename, p.status, p.deal_status, p.industry, p.region,
           (SELECT COUNT(*)::int FROM crm_deal_parties dp WHERE dp.project_id = p.id) AS parties,
           (SELECT COUNT(*)::int FROM crm_deal_parties dp WHERE dp.project_id = p.id AND dp.party_status = 'active') AS active,
           (SELECT COUNT(*)::int FROM crm_deal_parties dp WHERE dp.project_id = p.id AND dp.party_status = 'open') AS open
    FROM projects p
    WHERE (EXISTS (SELECT 1 FROM crm_deal_parties dp WHERE dp.project_id = p.id) OR p.status = 'active')
      AND ${sc.sql}
    ORDER BY parties DESC, p.codename`, sc.params));
  res.json({ success: true, data: { deals: rows, stages: FUNNEL_STAGES } });
}));

// Board eines Mandats: alle Beteiligten je Funnel-Stufe (inkl. Verweildauer)
router.get('/deals/:projectId/parties', ...isStaff, wrap(async (req, res) => {
  const rows = await scoped(req, (t) => t.all(`
    SELECT dp.*,
           k.first_name, k.last_name, k.email, k.consent_status, k.contact_status, k.is_decision_maker,
           k.lead_source, k.lead_ref, k.buyer_type,
           c.name AS company_name,
           (SELECT platform_nda_signed_at FROM users u WHERE u.id = k.user_id) AS platform_nda,
           (SELECT status FROM crm_invitations i WHERE i.contact_id = dp.contact_id ORDER BY i.invited_at DESC LIMIT 1) AS invite_status,
           -- NDA-Stand des zum Kontakt gehörenden Nutzers für DIESES Mandat (online)
           (SELECT CASE
                     WHEN nr.signed_at IS NOT NULL OR nr.status IN ('signed', 'approved') THEN 'signed'
                     WHEN nr.status IN ('requested', 'sent', 'nda_pending') THEN 'open'
                     ELSE nr.status END
              FROM nda_requests nr
             WHERE nr.project_id = dp.project_id AND nr.user_id = k.user_id
             ORDER BY nr.id DESC LIMIT 1) AS nda_online
    FROM crm_deal_parties dp
    LEFT JOIN crm_contacts k ON k.id = dp.contact_id
    LEFT JOIN crm_companies c ON c.id = dp.company_id
    WHERE dp.project_id = ?
    ORDER BY dp.funnel_stage DESC, dp.last_contact DESC NULLS LAST`, [req.params.projectId]));

  const now = Date.now();
  const parties = rows.map(r => {
    const since = r.stage_changed_at ? new Date(r.stage_changed_at).getTime() : now;
    const days = Math.max(0, Math.floor((now - since) / 86400000));
    return {
      ...r,
      days_in_stage: days,
      // Stagnation nur bei noch laufenden Vorgängen melden
      stagnant: days > STAGNANT_DAYS && ['open', 'active', 'unclear'].includes(r.party_status) && r.funnel_stage > 0,
    };
  });

  // Funnel-Kennzahlen (Conversion je Stufe)
  const counts = {};
  FUNNEL_STAGES.forEach(s => { counts[s.key] = parties.filter(p => p.funnel_stage === s.key).length; });
  const reached = {};
  FUNNEL_STAGES.forEach(s => { reached[s.key] = parties.filter(p => p.funnel_stage >= s.key).length; });

  res.json({ success: true, data: { parties, stages: FUNNEL_STAGES, counts, reached } });
}));

// Rechte-/Sichten-Abgleich: gleicht die Funnel-Anzeige mit der echten Autorisierung
// (interests.stage + permissions) ab, spiegelt fehlende Stufen/Zugänge nach und
// meldet Diskrepanzen, die sich nicht automatisch beheben lassen (z. B. E-Mail-Abweichung).
router.post('/deals/:projectId/reconcile', ...isStaff, wrap(async (req, res) => {
  const projectId = Number(req.params.projectId);
  const { syncFromUser } = require('../utils/dealSync');
  const GRANTS = ['im_granted', 'dataroom_granted', 'loi'];
  const interests = await db.all(
    `SELECT i.buyer_id, i.stage, u.email, u.first_name, u.last_name
       FROM interests i JOIN users u ON u.id = i.buyer_id
      WHERE i.project_id = ?`, [projectId]).catch(() => []);

  let reconciled = 0;
  const issues = [];
  for (const it of interests) {
    await syncFromUser(it.buyer_id, projectId, { kind: 'interest', interestStage: it.stage, actorId: req.user.id });
    reconciled += 1;
    // Nach dem Spiegeln prüfen, ob eine Partei zum Nutzer existiert (E-Mail-Abgleich).
    const party = await db.get(
      `SELECT dp.funnel_stage, dp.access_granted FROM crm_deal_parties dp
         JOIN crm_contacts k ON k.id = dp.contact_id
        WHERE dp.project_id = ? AND lower(k.email) = lower(?) LIMIT 1`,
      [projectId, it.email]).catch(() => null);
    if (GRANTS.includes(it.stage)) {
      if (!party) issues.push({ email: it.email, name: `${it.first_name || ''} ${it.last_name || ''}`.trim(), kind: 'kein_kontakt', detail: 'Zugang erteilt, aber kein passender CRM-Kontakt (E-Mail weicht ab)' });
      else if (!party.access_granted) issues.push({ email: it.email, name: `${it.first_name || ''} ${it.last_name || ''}`.trim(), kind: 'kein_zugang_badge', detail: 'Zugang erteilt, Kennzeichen konnte nicht gesetzt werden' });
    }
  }

  // Gegenprobe: Parteien mit Zugang-Kennzeichen oder Datenraum-Stufe, aber ohne echte Freigabe.
  const flagged = await db.all(
    `SELECT k.email, k.first_name, k.last_name, dp.funnel_stage, dp.access_granted
       FROM crm_deal_parties dp JOIN crm_contacts k ON k.id = dp.contact_id
      WHERE dp.project_id = ? AND (dp.access_granted = 1 OR dp.funnel_stage >= 4)`, [projectId]).catch(() => []);
  for (const f of flagged) {
    if (!f.email) continue;
    const real = await db.get(
      `SELECT i.stage FROM interests i JOIN users u ON u.id = i.buyer_id
        WHERE i.project_id = ? AND lower(u.email) = lower(?) LIMIT 1`, [projectId, f.email]).catch(() => null);
    const hasReal = real && GRANTS.includes(real.stage);
    if (!hasReal) issues.push({ email: f.email, name: `${f.first_name || ''} ${f.last_name || ''}`.trim(), kind: 'anzeige_ohne_freigabe', detail: 'Im Funnel als Zugang/Datenraum markiert, aber keine echte Freigabe hinterlegt (manuell gesetzt)' });
  }

  db.auditLog(req.user.id, 'CRM_RECONCILE', 'project', projectId, `${reconciled} Interessenten abgeglichen, ${issues.length} Hinweise`, req.ip);
  res.json({ success: true, data: { reconciled, issues } });
}));

// ── Lead-Ingest: Kaufanfrage aus einem Marktplatz (DUB.de u. a.) einlesen ─────
// Zwei Schritte, damit der Admin vor dem Anlegen prüfen kann:
//   POST /leads/parse    zerlegt den eingefügten Text, ordnet ein Mandat zu (Vorschau)
//   POST /leads/ingest   legt Kontakt an/aktualisiert, hängt ihn in den Funnel
const { parseLead } = require('../utils/leadParser');
const { findProjectByHint, ingestLead } = require('../utils/leadIngest');

// DB-Handle, das an den Mandanten des Requests gebunden ist
const qFor = (req) => ({
  get: (s, p) => scoped(req, (t) => t.get(s, p)),
  all: (s, p) => scoped(req, (t) => t.all(s, p)),
  run: (s, p) => scoped(req, (t) => t.run(s, p)),
  insert: (s, p) => scoped(req, (t) => t.insert(s, p)),
});

// Übersicht: von welchen Plattformen kommen unsere Kontakte? (für die Admin-Ansicht)
router.get('/leads/sources', ...isStaff, wrap(async (req, res) => {
  const q = qFor(req);
  const sources = await q.all(
    `SELECT lead_source AS source, COUNT(*)::int AS count, MAX(created_at) AS last_at
       FROM crm_contacts WHERE lead_source IS NOT NULL AND lead_source <> ''
      GROUP BY lead_source ORDER BY count DESC`).catch(() => []);
  // Je Lead auch zeigen, WAS hereinkam (lead_ref, z. B. die Inserats-Nummer) und
  // AUF WELCHES Mandat er gelaufen ist. Sonst bleibt die Herkunft eine nackte Zahl.
  const recent = await q.all(
    `SELECT k.id, k.first_name, k.last_name, k.email, k.lead_source, k.lead_ref, k.created_at,
            d.project_id, d.codename, d.inbound_signal, d.inbound_at, d.funnel_stage
       FROM crm_contacts k
       LEFT JOIN LATERAL (
         SELECT dp.project_id, dp.inbound_signal, dp.inbound_at, dp.funnel_stage, p.codename
           FROM crm_deal_parties dp JOIN projects p ON p.id = dp.project_id
          WHERE dp.contact_id = k.id
          ORDER BY dp.inbound_at DESC NULLS LAST, dp.id DESC
          LIMIT 1
       ) d ON TRUE
      WHERE k.lead_source IS NOT NULL AND k.lead_source <> ''
      ORDER BY k.id DESC LIMIT 25`).catch(() => []);
  res.json({ success: true, data: { sources, recent } });
}));

// ─────────────────────────────────────────────────────────────────────────────
// Investoren-Anschreiben einlesen (v0.439)
//
// Anlass: Vorstellungsmails von Beteiligungsgesellschaften kommen regelmäßig
// herein und bringen ihr Akquisitionsprofil gleich mit. Bisher blieb das im
// Postfach, und beim nächsten Mandat wusste niemand mehr, wer wonach sucht.
//
// Zwei Schritte, bewusst getrennt: lesen und übernehmen. Der erste ändert
// nichts, er zeigt nur, was erkannt wurde, samt der Zeile, aus der es stammt,
// und meldet mögliche Dubletten. Erst der zweite schreibt, und zwar genau die
// Werte, die dann bestätigt wurden.
// ─────────────────────────────────────────────────────────────────────────────
const anschreiben = require('../utils/investorAnschreiben');

router.post('/investoren/lesen', ...isStaff, wrap(async (req, res) => {
  const text = String(req.body.text || '');
  if (text.trim().length < 40) {
    return res.status(400).json({ success: false, error: 'Bitte fügen Sie das vollständige Anschreiben ein.' });
  }
  const gelesen = anschreiben.lese(text);
  const f = gelesen.felder;

  // Dubletten melden, nicht zusammenführen. Ob zwei Einträge dieselbe
  // Gesellschaft sind, entscheidet ein Mensch.
  const dubletten = { firmen: [], kontakte: [] };
  if (f.firma) {
    dubletten.firmen = await scoped(req, (t) => t.all(
      `SELECT id, name, city, website FROM crm_companies
        WHERE name_normalized = ? OR lower(name) LIKE ? LIMIT 5`,
      [normalizeName(f.firma.wert), `%${f.firma.wert.toLowerCase().slice(0, 18)}%`])).catch(() => []);
  }
  const mails = [f.email && f.email.wert, f.verteiler && f.verteiler.adresse].filter(Boolean);
  if (mails.length) {
    dubletten.kontakte = await scoped(req, (t) => t.all(
      `SELECT id, first_name, last_name, email FROM crm_contacts WHERE lower(email) IN (${mails.map(() => '?').join(',')})`,
      mails)).catch(() => []);
  }
  res.json({ success: true, data: { ...gelesen, dubletten } });
}));

// Diese Route schreibt in mehrere Tabellen mit gepflegtem Vokabular. Geht dabei
// etwas schief, half die allgemeine Antwort „Interner Serverfehler" niemandem
// weiter: Sie sagt nicht, welches Feld der Datenbank nicht gefallen hat, und
// ohne diese Auskunft beginnt das Raten. Die Route ist ohnehin nur für
// Verwaltende erreichbar, deshalb nennt sie den Grund im Klartext und schreibt
// ihn zusätzlich ins Laufzeitprotokoll.
function mitGrund(handler) {
  return async (req, res, next) => {
    try { await handler(req, res, next); } catch (e) {
      console.error('[investoren/uebernehmen]', e && e.message, e && e.detail ? `· ${e.detail}` : '', e && e.stack ? `\n${e.stack}` : '');
      if (res.headersSent) return;
      res.status(500).json({ success: false,
        error: `Das Übernehmen ist gescheitert: ${(e && (e.detail || e.message)) || 'unbekannter Fehler'}` });
    }
  };
}

router.post('/investoren/uebernehmen', ...isStaff, canWrite, mitGrund(async (req, res) => {
  const f = req.body.felder;
  if (!f || !f.firma || !f.firma.wert) {
    return res.status(400).json({ success: false, error: 'Ohne Firmenname wird nichts angelegt.' });
  }
  const jetzt = new Date().toISOString();
  const name = String(f.firma.wert).trim();

  // Der Käufertyp ist ein Wert aus dem Vokabular des Hauses, keine freie
  // Angabe. In der ersten Fassung stand hier "finanzinvestor", ein Wort, das es
  // nirgends gibt: die Liste kennt "financial". Ein erfundener Wert fällt beim
  // Schreiben auf oder, schlimmer, erst beim Filtern.
  const SCHWERPUNKT_ZU_TYP = {
    'Venture Capital': 'venture_capital',
    'Family Office': 'family_office',
    'Business Angel': 'business_angel',
    'Private Equity': 'financial',
    'Bank und Finanzierung': 'financial',
    'Vermögensverwaltung': 'financial',
  };
  const artVor = f.firmenart || {};
  const kaeuferTypRoh = SCHWERPUNKT_ZU_TYP[artVor.schwerpunkt] || null;
  const kaeuferTyp = vokabular.istKaeufertyp(kaeuferTypRoh) ? kaeuferTypRoh : null;

  // Die Gesellschaft. Ist sie schon da, wird sie benutzt und nicht verdoppelt;
  // bestehende Angaben bleiben, wie sie sind.
  let firmaId = f.firma_id ? Number(f.firma_id) : null;
  if (!firmaId) {
    const vorhanden = await scoped(req, (t) => t.get(
      'SELECT id FROM crm_companies WHERE name_normalized = ? LIMIT 1', [normalizeName(name)])).catch(() => null);
    firmaId = vorhanden ? vorhanden.id : null;
  }
  const kriterien = [
    f.sektor && f.sektor.text ? `Sektor: ${f.sektor.text}` : null,
    f.regionen && f.regionen.text ? `Region: ${f.regionen.text}` : null,
    f.umsatz ? `Umsatz ${f.umsatz.von}${f.umsatz.bis ? ' bis ' + f.umsatz.bis : '+'} Mio. EUR` : null,
    f.ebitda ? `EBITDA ${f.ebitda.von}${f.ebitda.bis ? ' bis ' + f.ebitda.bis : '+'} Mio. EUR` : null,
  ].filter(Boolean).join(' · ');

  const notizen = [
    f.geschaeftsfuehrer ? `Geschäftsführung: ${f.geschaeftsfuehrer.wert}` : null,
    f.registereintrag ? f.registereintrag.wert : null,
    f.terminlink ? `Terminbuchung: ${f.terminlink.wert}` : null,
    `Aus einem Anschreiben übernommen am ${jetzt.slice(0, 10)}.`,
  ].filter(Boolean).join('\n');

  if (!firmaId) {
    // Der Sektor einer Firma ist das, was sie selbst ist, nicht das, worin sie
    // investiert. In der ersten Fassung stand hier der gesuchte Sektor aus dem
    // Anschreiben ("dienstleistung"), also ein Wert aus der Branchen-Taxonomie
    // in einem Feld mit ganz anderem Vokabular. Damit stuenden alle Investoren
    // als Dienstleister im Bestand, und jede Auswertung waere wertlos.
    const art = f.firmenart || { sektor: 'Sonstige', schwerpunkt: null };
    const sektorWert = vokabular.istSektor(art.sektor) ? art.sektor : 'Sonstige';
    const schwerpunktWert = (art.schwerpunkt && vokabular.schwerpunktPasst(sektorWert, art.schwerpunkt))
      ? art.schwerpunkt : null;

    firmaId = await scoped(req, (t) => t.insert(
      `INSERT INTO crm_companies (tenant_id, name, name_normalized, street, postal_code, city, country,
         website, sektor, schwerpunkt, investment_criteria, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.tenantId || 1, name, normalizeName(name),
       (f.anschrift && f.anschrift.strasse) || null, (f.anschrift && f.anschrift.plz) || null,
       (f.anschrift && f.anschrift.ort) || null, (f.anschrift && f.anschrift.land) || null,
       (f.website && f.website.wert) || null, sektorWert, schwerpunktWert,
       kriterien || null, notizen, req.user.id]));
    db.auditLog(req.user.id, 'CRM_COMPANY_CREATED', 'crm_company', firmaId, `${name} (Anschreiben)`, req.ip);
  }

  // Die Person. Vorname und Nachname trennen wir am letzten Leerzeichen; mehr
  // Zerlegung wäre Raten.
  const ganz = String((f.person && f.person.wert) || '').trim();
  const teile = ganz.split(/\s+/);
  const nachname = teile.length > 1 ? teile.pop() : (teile[0] || name);
  const vorname = teile.join(' ') || null;

  const suchprofil = {
    focus_industries: JSON.stringify(f.sektor && f.sektor.wert ? [f.sektor.wert] : []),
    focus_regions: JSON.stringify((f.regionen && f.regionen.werte) || []),
    ticket_min: f.ebitda && f.ebitda.von != null ? f.ebitda.von : null,
    ticket_max: f.ebitda && f.ebitda.bis != null ? f.ebitda.bis : null,
    investment_focus: kriterien || null,
  };

  const email = (f.email && f.email.wert) || null;
  let kontaktId = null;
  if (email) {
    const da = await scoped(req, (t) => t.get('SELECT id FROM crm_contacts WHERE lower(email) = ? LIMIT 1', [email.toLowerCase()])).catch(() => null);
    kontaktId = da ? da.id : null;
  }
  if (!kontaktId) {
    kontaktId = await scoped(req, (t) => t.insert(
      `INSERT INTO crm_contacts (tenant_id, first_name, last_name, email, phone, responsibility,
         buyer_type, lead_source, notes, consent_status, contact_status, is_decision_maker,
         focus_industries, focus_regions, ticket_min, ticket_max, investment_focus, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'Anschreiben', ?, 'unknown', 'active', 1, ?, ?, ?, ?, ?, ?)`,
      [req.tenantId || 1, vorname, nachname, email, (f.telefon && f.telefon.wert) || null,
       (f.person && f.person.rolle) || null, kaeuferTyp, notizen,
       suchprofil.focus_industries, suchprofil.focus_regions,
       suchprofil.ticket_min, suchprofil.ticket_max, suchprofil.investment_focus, req.user.id]));
    db.auditLog(req.user.id, 'CRM_CONTACT_CREATED', 'crm_contact', kontaktId, `${ganz || name} (Anschreiben)`, req.ip);
  } else {
    // Vorhandenen Kontakt nur um das Suchprofil ergänzen, nichts überschreiben,
    // was jemand von Hand gepflegt hat.
    await scoped(req, (t) => t.run(
      `UPDATE crm_contacts SET
         focus_industries = CASE WHEN COALESCE(focus_industries, '[]') IN ('', '[]') THEN ? ELSE focus_industries END,
         focus_regions    = CASE WHEN COALESCE(focus_regions, '[]') IN ('', '[]') THEN ? ELSE focus_regions END,
         ticket_min       = COALESCE(ticket_min, ?),
         ticket_max       = COALESCE(ticket_max, ?),
         investment_focus = COALESCE(investment_focus, ?)
       WHERE id = ?`,
      [suchprofil.focus_industries, suchprofil.focus_regions,
       suchprofil.ticket_min, suchprofil.ticket_max, suchprofil.investment_focus, kontaktId]));
    db.auditLog(req.user.id, 'CRM_CONTACT_UPDATED', 'crm_contact', kontaktId, 'Suchprofil aus Anschreiben ergänzt', req.ip);
  }

  // Firma und Person verbinden, wenn beides neu zusammenkommt.
  await scoped(req, (t) => t.run(
    `INSERT INTO crm_company_contacts (tenant_id, company_id, contact_id, is_primary)
     SELECT ?, ?, ?, 1 WHERE NOT EXISTS (
       SELECT 1 FROM crm_company_contacts WHERE company_id = ? AND contact_id = ?)`,
    [req.tenantId || 1, firmaId, kontaktId, firmaId, kontaktId])).catch(() => {});

  // Die Bitte um Aufnahme in den Verteiler: im Wortlaut festhalten, und nur die
  // Adresse aufnehmen, die in dieser Bitte genannt ist. Wer um Aufnahme einer
  // bestimmten Adresse bittet, hat nicht in jede eingewilligt.
  let verteiler = null;
  if (f.verteiler && f.verteiler.adresse && req.body.verteiler_uebernehmen) {
    const adr = String(f.verteiler.adresse).toLowerCase();
    const beleg = `Im Anschreiben vom ${jetzt.slice(0, 10)}: "${f.verteiler.beleg}"`;
    let vId = await scoped(req, (t) => t.get('SELECT id FROM crm_contacts WHERE lower(email) = ? LIMIT 1', [adr])).catch(() => null);
    if (!vId) {
      const neu = await scoped(req, (t) => t.insert(
        `INSERT INTO crm_contacts (tenant_id, first_name, last_name, email, buyer_type, lead_source, notes,
           consent_status, consent_at, consent_text_version, contact_status, created_by)
         VALUES (?, NULL, ?, ?, ?, 'Anschreiben', ?, 'opt_in', now(), 'Anschreiben', 'active', ?)`,
        [req.tenantId || 1, name, adr, kaeuferTyp, beleg, req.user.id]));
      vId = { id: neu };
    } else {
      await scoped(req, (t) => t.run(
        `UPDATE crm_contacts SET consent_status = 'opt_in', consent_at = now(),
           consent_text_version = 'Anschreiben', notes = COALESCE(notes, '') || ? WHERE id = ?`,
        ['\n' + beleg, vId.id]));
    }
    verteiler = { contact_id: vId.id, email: adr };
    db.auditLog(req.user.id, 'CRM_CONSENT_RECORDED', 'crm_contact', vId.id, beleg, req.ip);
  }

  res.status(201).json({ success: true, data: { company_id: firmaId, contact_id: kontaktId, verteiler } });
}));

// ── Welche Mandate passen zu diesem Interessenten? ──────────────────────────
//
// Die Gegenrichtung zum Vorschlag je Mandat. Anlass: Ein Investor stellt sich
// mit seinem Suchprofil vor, und die naheliegende nächste Handlung ist, ihm
// alles zu zeigen, was gerade passt. Von Hand hiesse das, jedes laufende Mandat
// gegen sein Profil zu halten.
//
// Geliefert wird ein Vorschlag mit Begründung, nicht mehr. Geschrieben wird
// nichts, versendet wird nichts.
router.get('/contacts/:id/passende-mandate', ...isStaff, wrap(async (req, res) => {
  const k = await scoped(req, (t) => t.get(
    `SELECT id, first_name, last_name, email, focus_industries, focus_regions,
            ticket_min, ticket_max, investment_focus
       FROM crm_contacts WHERE id = ?`, [req.params.id]));
  if (!k) return res.status(404).json({ success: false, error: 'Kontakt nicht gefunden' });

  const hatKriterien = (String(k.focus_industries || '[]') !== '[]' && k.focus_industries)
    || (String(k.focus_regions || '[]') !== '[]' && k.focus_regions)
    || k.ticket_min != null || k.ticket_max != null;
  if (!hatKriterien) {
    return res.json({ success: true, data: { treffer: [], gepruefte: 0,
      hinweis: 'An diesem Kontakt ist kein Suchprofil hinterlegt. Ohne Sektor, Region oder Größenband lässt sich nicht sagen, was passt.' } });
  }

  // Nur veröffentlichte Mandate. Was nicht am Markt ist, wird auch niemandem
  // vorgeschlagen.
  const mandate = await scoped(req, (t) => t.all(
    `SELECT id, codename, industry, region, revenue_band, ebitda_band, deal_type, mandate_type
       FROM projects WHERE status = 'active' ORDER BY id DESC LIMIT 300`)).catch(() => []);

  const { bewerte } = require('../utils/investorMatch');
  const treffer = [];
  for (const m of mandate) {
    const b = bewerte(k, m);
    if (b.treffer && b.gruende.length) treffer.push({ ...m, gruende: b.gruende });
  }
  treffer.sort((a, b) => b.gruende.length - a.gruende.length);
  res.json({ success: true, data: { treffer, gepruefte: mandate.length, hinweis: null } });
}));

// ── Passende Investoren zu einem Mandat ─────────────────────────────────────
//
// Kein automatischer Versand. Diese Route liefert einen Vorschlag mit
// Begründung je Treffer; angeschrieben wird auf ausdrückliche Auslösung, wie
// bei jeder Ration im Haus.
router.get('/investoren/passend/:projectId', ...isStaff, wrap(async (req, res) => {
  const p = await scoped(req, (t) => t.get(
    'SELECT id, codename, industry, region, revenue_band, ebitda_band FROM projects WHERE id = ?',
    [req.params.projectId]));
  if (!p) return res.status(404).json({ success: false, error: 'Mandat nicht gefunden' });

  const kontakte = await scoped(req, (t) => t.all(
    `SELECT id, first_name, last_name, email, focus_industries, focus_regions,
            ticket_min, ticket_max, investment_focus, consent_status, contact_status
       FROM crm_contacts
      WHERE contact_status = 'active' AND anonymized_at IS NULL
        AND (COALESCE(focus_industries, '[]') NOT IN ('', '[]')
             OR COALESCE(focus_regions, '[]') NOT IN ('', '[]')
             OR ticket_min IS NOT NULL OR ticket_max IS NOT NULL)
      LIMIT 2000`)).catch(() => []);

  const { vorschlagen } = require('../utils/investorMatch');
  const treffer = vorschlagen(kontakte, p);
  res.json({ success: true, data: { mandat: p, gepruefte: kontakte.length, treffer } });
}));

// ── Suchkriterien aus dem Schwerpunkt ableiten (v0.469) ─────────────────────
// Recherchierte Kontakte tragen einen Fliesstext und keine Kriterien. Der
// Abgleich im Deal-Funnel sieht den Fliesstext nicht an, und damit greift er
// bei genau diesen Kontakten nicht. Diese Route übersetzt den Text in Codes.
//
// Standard ist der Trockenlauf. Geschrieben wird erst, wenn ausdrücklich
// `uebernehmen` gesetzt ist. Bestehende Kriterien bleiben unangetastet, und
// was sich nicht zuordnen liess, steht im Bericht.
router.post('/kriterien-ableiten', ...isStaff, wrap(async (req, res) => {
  const { planen } = require('../utils/kriterienAusText');
  const uebernehmen = req.body.uebernehmen === true;
  const nurIds = Array.isArray(req.body.ids) ? req.body.ids.map(Number).filter(Boolean) : null;

  const kontakte = await scoped(req, (t) => t.all(
    `SELECT id, first_name, last_name, company, focus_industries, focus_regions, investment_focus
       FROM crm_contacts
      WHERE contact_status = 'active' AND anonymized_at IS NULL
        AND COALESCE(investment_focus, '') <> ''
      LIMIT 5000`)).catch(() => []);

  const zeilen = kontakte
    .filter((k) => !nurIds || nurIds.includes(k.id))
    .map(planen);

  let geschrieben = 0;
  if (uebernehmen) {
    for (const z of zeilen.filter((x) => x.aenderung)) {
      await scoped(req, (t) => t.run(
        `UPDATE crm_contacts
            SET focus_industries = CASE WHEN ? = '[]' THEN focus_industries ELSE ? END,
                focus_regions    = CASE WHEN ? = '[]' THEN focus_regions    ELSE ? END,
                updated_at = now()
          WHERE id = ?`,
        [JSON.stringify(z.branchen), JSON.stringify(z.branchen),
          JSON.stringify(z.regionen), JSON.stringify(z.regionen), z.id]));
      geschrieben++;
    }
    db.auditLog(req.user.id, 'KRITERIEN_ABGELEITET', 'crm_contact', null,
      `${geschrieben} Kontakte aus dem Schwerpunkt ergänzt`, req.ip);
  }

  res.json({
    success: true,
    data: {
      trockenlauf: !uebernehmen,
      geprueft: zeilen.length,
      vorgesehen: zeilen.filter((z) => z.aenderung).length,
      geschrieben,
      ohne_zuordnung: zeilen.filter((z) => !z.aenderung && z.unklar.length).length,
      zeilen,
    },
  });
}));

router.post('/leads/parse', ...isStaff, wrap(async (req, res) => {
  const text = String(req.body.text || '');
  if (text.trim().length < 20) return res.status(400).json({ success: false, error: 'Bitte fügen Sie die vollständige Anfrage-E-Mail ein.' });
  const lead = parseLead(text);
  const project = await findProjectByHint(qFor(req), lead.projectHint);
  res.json({ success: true, data: { lead, matchedProject: project || null } });
}));

router.post('/leads/ingest', ...isStaff, canWrite, wrap(async (req, res) => {
  // Der Admin darf die geparsten Felder vor dem Speichern korrigiert haben.
  const lead = req.body.lead && req.body.lead.contact ? req.body.lead : parseLead(String(req.body.text || ''));
  try {
    const q = qFor(req);
    const result = await ingestLead(q, {
      tenant: req.tenantId || 1, lead,
      projectId: Number(req.body.project_id) || null,
      actorId: req.user.id, auditLog: db.auditLog,
    });
    // Direkt ansprechen (optional): nur wenn der Nutzer das Recht zum Mailversand
    // hat und ein Mandat zugeordnet ist.
    let approach = null;
    if (req.body.auto_approach && result.project_id && can(req.user, 'mail.send')) {
      approach = await require('../utils/outreach').sendFirstApproach(q, {
        tenant: req.tenantId || 1, contactId: result.contact_id, projectId: result.project_id,
        actorId: req.user.id, inviter: req.user,
      });
    }
    res.status(201).json({ success: true, data: { ...result, approach } });
  } catch (e) {
    res.status(400).json({ success: false, error: e.message });
  }
}));

// ── Recherche-Liste (Excel/CSV) importieren ─────────────────────────────────
// Zwei Schritte: analysieren (Vorschau + Dubletten-Abgleich) und anwenden
// (Kontakte anlegen, dem Mandat zuordnen, optional einladen). Das „Match" gegen
// den bestehenden CRM-Bestand zeigt, welche Kontakte neu und welche vorhanden sind.
const multer = require('multer');
const importUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 6 * 1024 * 1024 } });
const { detectHeaderRow, guessMapping, buildContacts } = require('../utils/contactImport');

// Seit v0.475 ueber exceljs statt xlsx. Liest jetzt asynchron, deshalb
// warten die beiden Aufrufstellen darauf.
const tabelle = require('../utils/tabelleLesen');
const parseSheet = (file) => tabelle.zeilen(file);

router.post('/import/analyze', ...isStaff, canWrite, mitFehlermeldung(importUpload.single('file'), 6291456), wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ success: false, error: 'Keine Datei empfangen.' });
  let rows;
  try { rows = await parseSheet(req.file); } catch (e) { return res.status(400).json({ success: false, error: 'Datei nicht lesbar: ' + e.message }); }
  if (!rows || rows.length < 2) return res.status(400).json({ success: false, error: 'Zu wenige Zeilen in der Datei.' });

  const headerIdx = detectHeaderRow(rows);
  const headers = (rows[headerIdx] || []).map(x => String(x == null ? '' : x));
  const mapping = guessMapping(headers);
  const contacts = buildContacts(rows, headerIdx, mapping).slice(0, 1000);

  const q = qFor(req);
  const emails = [...new Set(contacts.map(c => c.email).filter(Boolean))];
  const byEmail = {};
  if (emails.length) {
    const rowsE = await q.all(`SELECT id, lower(email) AS email FROM crm_contacts WHERE lower(email) IN (${emails.map(() => '?').join(',')})`, emails).catch(() => []);
    for (const r of rowsE) byEmail[r.email] = r;
  }
  const names = [...new Set(contacts.filter(c => !c.email && c.last_name).map(c => c.last_name.toLowerCase()))];
  const byName = {};
  if (names.length) {
    const rowsN = await q.all(`SELECT id, lower(last_name) AS ln FROM crm_contacts WHERE lower(last_name) IN (${names.map(() => '?').join(',')})`, names).catch(() => []);
    for (const r of rowsN) byName[r.ln] = r;
  }
  let neu = 0, vorhanden = 0, ohne_email = 0;
  const enriched = contacts.map(c => {
    const ex = (c.email && byEmail[c.email]) || (!c.email && c.last_name && byName[c.last_name.toLowerCase()]) || null;
    if (!c.email) ohne_email++;
    if (ex) vorhanden++; else neu++;
    return { ...c, status: ex ? 'exists' : 'new', existingId: ex ? ex.id : null };
  });
  res.json({ success: true, data: { headers, mapping, headerRow: headerIdx, contacts: enriched, summary: { total: enriched.length, neu, vorhanden, ohne_email } } });
}));

router.post('/import/apply', ...isStaff, canWrite, wrap(async (req, res) => {
  const q = qFor(req);
  const tenant = req.tenantId || 1;
  const list = (req.body.contacts || []).slice(0, 1000);
  const projectId = Number(req.body.project_id) || null;
  const sendInvite = req.body.send_invite === true;
  if (!list.length) return res.status(400).json({ success: false, error: 'Keine Kontakte übergeben.' });
  if (sendInvite && !can(req.user, 'mail.send')) return res.status(403).json({ success: false, error: 'Keine Berechtigung zum Mailversand.' });
  if (sendInvite && !projectId) return res.status(400).json({ success: false, error: 'Zum Einladen bitte zuerst ein Mandat wählen.' });

  const project = projectId ? await q.get('SELECT * FROM projects WHERE id = ?', [projectId]) : null;
  const outreach = require('../utils/outreach');
  let created = 0, reused = 0, attached = 0, invited = 0, blocked = 0;

  for (const c of list) {
    const email = String(c.email || '').toLowerCase();
    let contact = email
      ? await q.get('SELECT * FROM crm_contacts WHERE lower(email) = ? LIMIT 1', [email])
      : (c.last_name ? await q.get('SELECT * FROM crm_contacts WHERE lower(last_name) = ? LIMIT 1', [String(c.last_name).toLowerCase()]) : null);
    let contactId;
    if (contact) { contactId = contact.id; reused++; }
    else {
      contactId = await q.insert(
        `INSERT INTO crm_contacts (tenant_id, salutation, title, first_name, last_name, email, phone, location, notes,
                                   source, lead_source, lead_ref, consent_status, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'inbound', 'Recherche', ?, 'unknown', ?)`,
        [tenant, c.salutation || null, c.title || null, c.first_name || '', c.last_name || (email ? email.split('@')[0] : 'Kontakt'),
         email || null, c.phone || null, c.location || null, c.notes || null, c.source || null, req.user.id]);
      created++;
      if (c.company) {
        const comp = await q.get('SELECT id FROM crm_companies WHERE lower(name) = ? LIMIT 1', [String(c.company).toLowerCase()])
          || { id: await q.insert('INSERT INTO crm_companies (tenant_id, name, created_by) VALUES (?, ?, ?)', [tenant, c.company, req.user.id]) };
        const linked = await q.get('SELECT id FROM crm_company_contacts WHERE company_id = ? AND contact_id = ? LIMIT 1', [comp.id, contactId]).catch(() => null);
        if (!linked) await q.run('INSERT INTO crm_company_contacts (tenant_id, company_id, contact_id) VALUES (?, ?, ?)', [tenant, comp.id, contactId]).catch(() => {});
    try { await require('../sync/phalanxpool').enqueueWriteback(contactId); } catch { /* Meldung best-effort */ }
      }
    }
    if (projectId) {
      const ex = await q.get('SELECT id FROM crm_deal_parties WHERE project_id = ? AND contact_id = ?', [projectId, contactId]);
      if (!ex) {
        await q.insert(
          `INSERT INTO crm_deal_parties (tenant_id, project_id, contact_id, party_role, funnel_stage, party_status, source, created_by)
           VALUES (?, ?, ?, 'buyer', 0, 'open', 'import', ?)`, [tenant, projectId, contactId, req.user.id]);
        attached++;
      }
    }
    if (sendInvite && project) {
      const fresh = await q.get('SELECT consent_status, contact_status FROM crm_contacts WHERE id = ?', [contactId]);
      if (fresh && (fresh.consent_status === 'opt_out' || fresh.contact_status === 'do_not_contact')) { blocked++; }
      else {
        const r = await outreach.sendFirstApproach(q, { tenant, contactId, projectId, actorId: req.user.id, inviter: req.user });
        if (r && r.sent) invited++;
      }
    }
  }
  db.auditLog(req.user.id, 'CRM_LIST_IMPORT', 'crm_contact', null,
    `${created} neu, ${reused} vorhanden${projectId ? ` · Mandat #${projectId}` : ''}${sendInvite ? ` · ${invited} eingeladen` : ''}`, req.ip);
  res.json({ success: true, data: { created, reused, attached, invited, blocked } });
}));

// Verkäufer/Mandant zur Plattform einladen (sieht danach den Prozessstand)
router.post('/deals/:projectId/invite-seller', ...isStaff, canSend, wrap(async (req, res) => {
  const contactId = Number(req.body.contact_id);
  const projectId = Number(req.params.projectId);
  if (!contactId) return res.status(400).json({ success: false, error: 'contact_id fehlt' });
  const r = await require('../utils/outreach').sendSellerInvite(qFor(req), {
    tenant: req.tenantId || 1, contactId, projectId, actorId: req.user.id, inviter: req.user,
  });
  if (r.sent) db.auditLog(req.user.id, 'CRM_SELLER_INVITE', 'crm_contact', contactId, `Mandat #${projectId}`, req.ip);
  res.json({ success: true, data: r });
}));

// Verkäufer-Partei mit verknüpftem Konto automatisch als Pfleger des Mandats
// eintragen. So darf der Mandant sein eigenes Mandat bearbeiten, ohne dass ein
// Admin die Pflegerechte von Hand vergibt. Nur bei party_role='seller'.
async function autoGrantSellerEditor(req, projectId, contactId) {
  if (!projectId || !contactId) return;
  const c = await db.get('SELECT user_id FROM crm_contacts WHERE id = ?', [contactId]).catch(() => null);
  if (!c || !c.user_id) return;
  await db.run(`INSERT INTO project_members (tenant_id, project_id, user_id, member_role)
                VALUES (?, ?, ?, 'editor') ON CONFLICT (project_id, user_id) DO NOTHING`,
    [req.tenantId || 1, projectId, c.user_id]).catch(() => {});
  db.auditLog(req.user.id, 'PROJECT_MEMBER_AUTO', 'project', projectId, `Verkäufer-Kontakt #${contactId} automatisch als Pfleger`, req.ip);
}

// ── Die Longlist im Mandat (v0.540) ─────────────────────────────────────────
//
// Geführt wurde sie bisher in Excel. Die Stufen gab es längst, was fehlte, war
// die Arbeit daran: bewerten, mit Begründung aussortieren, vorlegen,
// freigeben. Gearbeitet wird auf crm_deal_parties, nicht auf einer zweiten
// Tabelle; eine Longlist ist die frühe Form derselben Sache, die später der
// Funnel zeigt.
router.get('/deals/:projectId/longlist', ...isStaff, wrap(async (req, res) => {
  const { longlist } = require('../utils/longlist');
  res.json({ success: true, data: await longlist(db, Number(req.params.projectId)) });
}));

// Aufnehmen: entweder ein Kontakt, oder eine Firma ohne Ansprechpartner.
// Beides kommt vor, und „erst den Kontakt suchen" wäre genau die Hürde, wegen
// der die Liste in Excel geblieben ist.
router.post('/deals/:projectId/longlist', ...isStaff, canWrite, wrap(async (req, res) => {
  const { passungGueltig } = require('../utils/longlist');
  const projectId = Number(req.params.projectId);
  const contactId = Number(req.body.contact_id) || null;
  const companyId = Number(req.body.company_id) || null;
  if (!contactId && !companyId) {
    return res.status(400).json({ success: false, error: 'Bitte einen Kontakt oder ein Unternehmen angeben.' });
  }
  if (!passungGueltig(req.body.passung)) return res.status(400).json({ success: false, error: 'Diese Passung kennen wir nicht.' });

  // Die Platzhalter tragen ihren Typ mit: Ein blankes Fragezeichen in
  // „? IS NOT NULL" kann Postgres nicht einordnen und bricht die Abfrage ab.
  // Im Pruefstand sah das aus wie ein Serverfehler beim zweiten Aufnehmen.
  const dup = await scoped(req, (t) => t.get(
    `SELECT id FROM crm_deal_parties WHERE project_id = ?
      AND ((CAST(? AS integer) IS NOT NULL AND contact_id = CAST(? AS integer))
        OR (CAST(? AS integer) IS NOT NULL AND contact_id IS NULL AND company_id = CAST(? AS integer)))`,
    [projectId, contactId, contactId, companyId, companyId])).catch(() => null);
  if (dup) return res.status(409).json({ success: false, code: 'SCHON_DRAUF', error: 'Steht schon auf der Liste dieses Mandats.' });

  const id = await scoped(req, (t) => t.insert(`
    INSERT INTO crm_deal_parties (tenant_id, project_id, company_id, contact_id, party_role,
                                  funnel_stage, party_status, passung, longlist_notiz, source, created_by)
    VALUES (?, ?, ?, ?, 'buyer', 0, 'open', ?, ?, 'longlist', ?) RETURNING id`,
    [req.tenantId || 1, projectId, companyId, contactId,
     req.body.passung || null, (req.body.notiz || '').trim() || null, req.user.id]));
  db.auditLog(req.user.id, 'LONGLIST_AUFGENOMMEN', 'project', projectId,
    contactId ? `Kontakt ${contactId}` : `Unternehmen ${companyId}`, req.ip);
  res.status(201).json({ success: true, data: { id } });
}));

// Passung und Notiz. Beides darf jederzeit geändert werden; eine Einschätzung
// ist kein Beschluss.
router.put('/longlist/:id', ...isStaff, canWrite, wrap(async (req, res) => {
  const { passungGueltig } = require('../utils/longlist');
  if (!passungGueltig(req.body.passung)) return res.status(400).json({ success: false, error: 'Diese Passung kennen wir nicht.' });
  const sets = []; const params = [];
  if (req.body.passung !== undefined) { sets.push('passung = ?'); params.push(req.body.passung || null); }
  if (req.body.notiz !== undefined) { sets.push('longlist_notiz = ?'); params.push(String(req.body.notiz || '').trim() || null); }
  if (!sets.length) return res.json({ success: true, data: { message: 'Nichts zu ändern' } });
  params.push(req.params.id);
  await scoped(req, (t) => t.run(`UPDATE crm_deal_parties SET ${sets.join(', ')} WHERE id = ?`, params));
  res.json({ success: true, data: { message: 'Gespeichert' } });
}));

// Aussortieren, und zwar mit Begründung. Die Frage „warum haben wir die
// eigentlich nicht angesprochen?" kommt zuverlässig, und zwar Monate später.
router.post('/longlist/:id/aussortieren', ...isStaff, canWrite, wrap(async (req, res) => {
  const grund = String((req.body && req.body.grund) || '').trim();
  if (grund.length < 5) {
    return res.status(400).json({ success: false, code: 'GRUND_FEHLT',
      error: 'Bitte nennen Sie den Grund. Er erklärt in einem halben Jahr, warum dieser Kandidat nicht angesprochen wurde.' });
  }
  const zeile = await scoped(req, (t) => t.get('SELECT * FROM crm_deal_parties WHERE id = ?', [req.params.id]));
  if (!zeile) return res.status(404).json({ success: false, error: 'Eintrag nicht gefunden' });
  if (Number(zeile.funnel_stage) > 1) {
    return res.status(409).json({ success: false, code: 'SCHON_IM_PROZESS',
      error: 'Dieser Kandidat ist schon im Prozess. Aussortiert wird im Funnel, nicht auf der Longlist.' });
  }
  await scoped(req, (t) => t.run(
    `UPDATE crm_deal_parties SET party_status = 'dropped', longlist_notiz = ?, stage_changed_at = now() WHERE id = ?`,
    [grund, req.params.id]));
  db.auditLog(req.user.id, 'LONGLIST_AUSSORTIERT', 'project', zeile.project_id,
    `Eintrag ${req.params.id}. Begründung: ${grund}`, req.ip);
  res.json({ success: true, data: { message: 'Aussortiert' } });
}));

// Wieder aufnehmen: Ein Aussortieren ist keine Einbahnstrasse.
router.post('/longlist/:id/zurueckholen', ...isStaff, canWrite, wrap(async (req, res) => {
  const zeile = await scoped(req, (t) => t.get('SELECT * FROM crm_deal_parties WHERE id = ?', [req.params.id]));
  if (!zeile) return res.status(404).json({ success: false, error: 'Eintrag nicht gefunden' });
  await scoped(req, (t) => t.run(
    `UPDATE crm_deal_parties SET party_status = 'open', stage_changed_at = now() WHERE id = ?`, [req.params.id]));
  db.auditLog(req.user.id, 'LONGLIST_ZURUECKGEHOLT', 'project', zeile.project_id, `Eintrag ${req.params.id}`, req.ip);
  res.json({ success: true, data: { message: 'Wieder auf der Liste' } });
}));

// Freigeben: Stufe 0 wird Stufe 1. Die Stufen heissen „Longlist zur Freigabe"
// und „Shortlist freigegeben"; genau dieser Schritt fehlte als Handlung.
// Festgehalten wird, wer freigegeben hat, denn die Freigabe ist die des
// Verkäufers und nicht unsere.
router.post('/deals/:projectId/longlist/freigeben', ...isStaff, canWrite, wrap(async (req, res) => {
  const projectId = Number(req.params.projectId);
  const ids = Array.isArray(req.body && req.body.ids) ? req.body.ids.map(Number).filter(Boolean) : [];
  if (!ids.length) return res.status(400).json({ success: false, error: 'Keine Auswahl.' });
  const platz = ids.map(() => '?').join(', ');
  const betroffen = await scoped(req, (t) => t.all(
    `SELECT id FROM crm_deal_parties
      WHERE project_id = ? AND id IN (${platz}) AND funnel_stage = 0 AND party_status <> 'dropped'`,
    [projectId, ...ids])).catch(() => []);
  for (const z of betroffen) {
    await scoped(req, (t) => t.run(
      `UPDATE crm_deal_parties SET funnel_stage = 1, seller_approved = 1, seller_approved_at = now(),
                                   seller_approved_by = ?, stage_changed_at = now() WHERE id = ?`,
      [req.user.id, z.id]));
  }
  db.auditLog(req.user.id, 'LONGLIST_FREIGEGEBEN', 'project', projectId,
    `${betroffen.length} von ${ids.length} Einträgen freigegeben`, req.ip);
  res.json({ success: true, data: { freigegeben: betroffen.length, angefragt: ids.length } });
}));

router.post('/deals/:projectId/parties', ...isStaff, canWrite, wrap(async (req, res) => {
  const contactId = Number(req.body.contact_id);
  if (!contactId) return res.status(400).json({ success: false, error: 'contact_id fehlt' });
  const dup = await scoped(req, (t) => t.get(
    'SELECT id FROM crm_deal_parties WHERE project_id = ? AND contact_id = ?', [req.params.projectId, contactId]));
  if (dup) return res.status(409).json({ success: false, error: 'Kontakt ist diesem Mandat bereits zugeordnet.' });

  const role = PARTY_ROLES.includes(req.body.party_role) ? req.body.party_role : 'buyer';
  const stage = Number.isInteger(Number(req.body.funnel_stage)) ? Number(req.body.funnel_stage) : 0;
  const id = await scoped(req, (t) => t.insert(`
    INSERT INTO crm_deal_parties (tenant_id, project_id, company_id, contact_id, party_role, funnel_stage, party_status, created_by)
    VALUES (?, ?, ?, ?, ?, ?, 'open', ?)`,
    [req.tenantId || 1, req.params.projectId, req.body.company_id || null, contactId, role, stage, req.user.id]));
  db.auditLog(req.user.id, 'CRM_PARTY_ADDED', 'project', req.params.projectId, `Kontakt #${contactId} (${role})`, req.ip);
  if (role === 'seller') await autoGrantSellerEditor(req, Number(req.params.projectId), contactId);
  res.status(201).json({ success: true, data: { id } });
}));

// Stufe/Status ändern (Drag & Drop): Verweildauer wird bei Stufenwechsel neu gestartet
router.put('/parties/:id', ...isStaff, canWrite, wrap(async (req, res) => {
  const party = await scoped(req, (t) => t.get('SELECT * FROM crm_deal_parties WHERE id = ?', [req.params.id]));
  if (!party) return res.status(404).json({ success: false, error: 'Eintrag nicht gefunden' });

  const sets = []; const params = [];
  if (req.body.funnel_stage !== undefined) {
    const stage = Number(req.body.funnel_stage);
    if (!FUNNEL_STAGES.some(s => s.key === stage)) return res.status(400).json({ success: false, error: 'Ungültige Funnel-Stufe' });
    sets.push('funnel_stage = ?'); params.push(stage);
    if (stage !== party.funnel_stage) { sets.push('stage_changed_at = now()'); }
  }
  if (req.body.party_status !== undefined) {
    if (!PARTY_STATUS.includes(req.body.party_status)) return res.status(400).json({ success: false, error: 'Ungültiger Status' });

    // ── Ein Ausstieg ohne Grund ist eine verlorene Information (v0.553) ────
    //
    // Die Frage „warum hat der eigentlich abgesagt?" kommt im Gespräch mit dem
    // Verkäufer, und sie kommt Monate später. Wer dann nichts hat, wirkt, als
    // habe er den Prozess nicht im Griff. Deshalb ist der Grund Pflicht, und
    // zwar in dem Moment, in dem man ihn noch weiss.
    //
    // Fünf Zeichen sind keine Qualitätsprüfung, sondern eine Schwelle gegen
    // das blosse Wegklicken. „Preis" ist knapp, aber eine Antwort; ein
    // leerer Eintrag ist keine.
    if (req.body.party_status === 'dropped' && party.party_status !== 'dropped') {
      const grund = String(req.body.absage_grund || '').trim();
      if (grund.length < 5) {
        return res.status(400).json({
          success: false, code: 'GRUND_FEHLT',
          error: 'Bitte halten Sie fest, warum dieser Interessent ausgestiegen ist. '
            + 'Die Frage kommt später im Gespräch mit dem Verkäufer.',
        });
      }
      sets.push('absage_grund = ?'); params.push(grund);
      sets.push('absage_am = ?'); params.push(new Date());
    }
    sets.push('party_status = ?'); params.push(req.body.party_status);
  }
  // Der Grund lässt sich nachtragen, auch ohne den Status zu ändern: Beim
  // Altbestand steht keiner, und „unbekannt" soll nicht unbekannt bleiben.
  if (req.body.absage_grund !== undefined && req.body.party_status === undefined) {
    const grund = String(req.body.absage_grund || '').trim();
    sets.push('absage_grund = ?'); params.push(grund || null);
    if (grund && !party.absage_am) { sets.push('absage_am = ?'); params.push(new Date()); }
  }
  let becameSeller = false;
  if (req.body.party_role !== undefined && PARTY_ROLES.includes(req.body.party_role)) {
    sets.push('party_role = ?'); params.push(req.body.party_role);
    if (req.body.party_role === 'seller' && party.party_role !== 'seller') becameSeller = true;
  }
  for (const f of ['next_step', 'notes']) {
    if (req.body[f] !== undefined) { sets.push(`${f} = ?`); params.push(req.body[f] || null); }
  }
  // Manuelle NDA-Angabe (kein / angefragt / liegt vor)
  if (req.body.nda_status !== undefined) {
    const v = req.body.nda_status;
    if (![null, '', 'open', 'signed'].includes(v)) return res.status(400).json({ success: false, error: 'Ungültiger NDA-Status' });
    sets.push('nda_status = ?'); params.push(v || null);
    sets.push('nda_signed_at = ?'); params.push(v === 'signed' ? new Date() : null);
  }
  // Zugang zum Mandat (Unterlagen/Datenraum) manuell setzen
  if (req.body.access_granted !== undefined) {
    sets.push('access_granted = ?'); params.push(req.body.access_granted ? 1 : 0);
  }
  // Namensnennung (Demasking): Klarname für diesen Käufer bewusst freigeben.
  let identityChange = null;
  if (req.body.identity_revealed !== undefined) {
    const on = !!req.body.identity_revealed;
    sets.push('identity_revealed = ?'); params.push(on ? 1 : 0);
    sets.push('identity_revealed_at = ?'); params.push(on ? new Date() : null);
    sets.push('identity_revealed_by = ?'); params.push(on ? req.user.id : null);
    identityChange = on ? 'freigegeben' : 'zurückgenommen';
  }
  if (!sets.length) return res.json({ success: true, data: { message: 'Nichts zu ändern' } });

  params.push(req.params.id);
  await scoped(req, (t) => t.run(`UPDATE crm_deal_parties SET ${sets.join(', ')} WHERE id = ?`, params));
  db.auditLog(req.user.id, 'CRM_PARTY_UPDATED', 'project', party.project_id, `Eintrag #${req.params.id}`, req.ip);
  // v0.509: Stufe, Status oder NDA haben sich geändert, also hat sich der
  // Stand geändert, den Phalanx OS zu dieser Person führt.
  if (party.contact_id) {
    require('../sync/phalanxpool').merkeStand({ contactId: party.contact_id }).catch(() => {});
  }
  if (identityChange) {
    db.auditLog(req.user.id, 'CRM_IDENTITY_REVEALED', 'project', party.project_id, `Namensnennung ${identityChange} (Eintrag #${req.params.id})`, req.ip);
  }

  // ── Brücke CRM-NDA → Plattform-Gate ────────────────────────────────────────
  // Ein „NDA liegt vor" im Funnel bezog sich bisher nur auf das CRM-Feld und
  // ließ die Plattform-Stufe des verknüpften Kontos unberührt. Ergebnis: Das IM
  // blieb gesperrt, obwohl der NDA vorlag, und der Interessent tauchte mangels
  // interests-Datensatz nicht in den Plattform-Ansichten auf. Hier spiegeln wir
  // die manuelle NDA-Angabe auf das Gate, ohne je eine weiter fortgeschrittene
  // Stufe (Datenraum, LOI) zurückzustufen.
  if (req.body.nda_status !== undefined) {
    let linkedUserId = party.user_id || null;
    if (!linkedUserId && party.contact_id) {
      const c = await db.get('SELECT user_id FROM crm_contacts WHERE id = ?', [party.contact_id]).catch(() => null);
      linkedUserId = c ? c.user_id : null;
    }
    if (linkedUserId) {
      const { setStage } = require('../middleware/gates');
      const { stageRank } = require('../utils/dealStateMachine');
      const cur = await db.get('SELECT stage FROM interests WHERE project_id = ? AND buyer_id = ?', [party.project_id, linkedUserId]).catch(() => null);
      const curStage = cur ? cur.stage : null;
      const v = req.body.nda_status;
      if (v === 'signed') {
        // NDA liegt vor → IM freischalten, sofern noch nicht weiter (und nicht abgelehnt).
        if (curStage !== 'rejected' && stageRank(curStage) < stageRank('im_granted')) {
          await setStage(linkedUserId, party.project_id, 'nda_signed', req.user.id, req.ip);
          await setStage(linkedUserId, party.project_id, 'im_granted', req.user.id, req.ip);
        }
      } else if (curStage === 'nda_signed' || curStage === 'im_granted') {
        // NDA zurückgenommen: nur zurückstufen, wenn der Zugang allein aus dieser
        // Brücke stammte. Datenraum-/LOI-Zugang bleibt bewusst unangetastet.
        await setStage(linkedUserId, party.project_id, 'requested', req.user.id, req.ip);
      }
    }
  }

  // Wird die Partei zum Verkäufer und hat ein verknüpftes Konto, automatisch als
  // Pfleger des Mandats eintragen.
  if (becameSeller) await autoGrantSellerEditor(req, party.project_id, party.contact_id);

  res.json({ success: true, data: { message: 'Gespeichert' } });
}));

router.delete('/parties/:id', ...isStaff, canDelete, wrap(async (req, res) => {
  await scoped(req, (t) => t.run('DELETE FROM crm_deal_parties WHERE id = ?', [req.params.id]));
  res.json({ success: true, data: { message: 'Entfernt' } });
}));

// ═══════════════════════════════════════════════════════════════════════════
// DSGVO-konforme Plattform-Einladung von CRM-Kontakten (DOUBLE-OPT-IN)
//
// Bestandskontakte aus dem Mailverkehr haben KEINE Einwilligung für die
// Plattform-Ansprache. Deshalb: Einladung → Empfänger bestätigt die Einwilligung
// aktiv (Nachweis: Zeitpunkt, IP, Text-Version) → erst DANN Kontoanlage.
// Wer widerspricht oder auf „nicht kontaktieren" steht, wird nie angeschrieben.
// ═══════════════════════════════════════════════════════════════════════════
const CONSENT_TEXT_VERSION = '2026-07-v1';
const INVITE_DAYS = 21;

const INVITE_TEMPLATES = ['crm_invite', 'nachfolge_invite'];

async function createInvite(req, contact, templateKey, purposeArg) {
  const key = INVITE_TEMPLATES.includes(templateKey) ? templateKey : 'crm_invite';
  // Zweck ableiten: die Nachfolge-Vorlage lädt ins Nachfolge-Netzwerk ein.
  const purpose = purposeArg || (key === 'nachfolge_invite' ? 'successor' : 'default');
  const crypto = require('crypto');
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + INVITE_DAYS * 24 * 3600 * 1000);
  const id = await scoped(req, (t) => t.insert(`
    INSERT INTO crm_invitations (tenant_id, contact_id, email, token, message, invited_by, expires_at, purpose)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [req.tenantId || 1, contact.id, contact.email, token, req.body.message || null, req.user.id, expires, purpose]));

  // Text kommt aus der gewählten Vorlage (im Admin änderbar). Fällt die Nachfolge-
  // Vorlage aus, greift die Standard-Einladung.
  let tpl = await scoped(req, (t) => t.get(`SELECT * FROM mail_templates WHERE key = ? AND is_active = 1`, [key])).catch(() => null);
  if (!tpl && key !== 'crm_invite') {
    tpl = await scoped(req, (t) => t.get(`SELECT * FROM mail_templates WHERE key = 'crm_invite' AND is_active = 1`)).catch(() => null);
  }
  const meta = { type: 'invite', templateKey: key, contactId: contact.id, actorId: req.user.id, tenantId: req.tenantId || 1 };

  if (tpl) {
    const mtl = require('../utils/mailTemplates');
    const { sendCampaignEmail } = require('../utils/email');
    const mail = mtl.buildFromTemplate({
      template: tpl, contact, project: {}, inviter: req.user,
      inviteToken: token, withFacts: false,
    });
    // Persönliche Ergänzung des Beraters (optional) direkt unter den Text stellen
    if (req.body.message) {
      mail.bodyHtml += `<p style="background:#F4F8FC;border-left:3px solid #5B8FC9;padding:10px 14px;font-size:13.5px;color:#333;">${String(req.body.message).replace(/</g, '&lt;')}</p>`;
    }
    mail.ctaPath = `/einwilligung?token=${token}`;
    sendCampaignEmail({ ...mail, meta }).catch(() => {});
  } else {
    const { sendProcessUpdateEmail } = require('../utils/email');
    const inviter = [req.user.title, req.user.first_name, req.user.last_name].filter(Boolean).join(' ');
    sendProcessUpdateEmail({
      to: contact.email, firstName: contact.first_name || '', person: contact,
      title: 'Einladung zu CapitalMatch: Ihre Bestätigung erforderlich',
      message:
        `<strong>${inviter}</strong> (Phalanx GmbH) lädt Sie zu <strong>CapitalMatch</strong> ein. ` +
        `<br/><br/><strong>Wichtig (DSGVO):</strong> Wir legen kein Konto für Sie an, solange Sie nicht ausdrücklich zustimmen.`,
      ctaLabel: 'Einwilligung bestätigen', ctaPath: `/einwilligung?token=${token}`,
      meta,
    }).catch(() => {});
  }

  db.auditLog(req.user.id, 'CRM_INVITE_SENT', 'crm_contact', contact.id, contact.email, req.ip);
  return { id, token };
}

// Nachfolge-Netzwerk: Einladung mit Fragebogen-Weg. Funktioniert auch für bereits
// eingewilligte Kontakte. Markiert den Kontakt als Nachfolge-Interessent und gibt
// den Einwilligungs-/Registrierungslink zum Kopieren zurück.
router.post('/contacts/:id/invite-succession', ...isStaff, canSend, wrap(async (req, res) => {
  const contact = await scoped(req, (t) => t.get('SELECT * FROM crm_contacts WHERE id = ?', [req.params.id]));
  if (!contact) return res.status(404).json({ success: false, error: 'Kontakt nicht gefunden' });
  if (!contact.email) return res.status(400).json({ success: false, error: 'Kontakt hat keine E-Mail-Adresse.' });
  if (contact.contact_status === 'do_not_contact' || contact.consent_status === 'opt_out') {
    return res.status(403).json({ success: false, error: 'Dieser Kontakt hat der Kontaktaufnahme widersprochen.' });
  }
  // Als Nachfolge-Interessent markieren (überschreibt keinen bestehenden Käufertyp,
  // außer er ist leer oder „privat").
  await scoped(req, (t) => t.run(
    `UPDATE crm_contacts SET buyer_type = 'successor', updated_at = now() WHERE id = ? AND (buyer_type IS NULL OR buyer_type = '' OR buyer_type = 'private')`,
    [contact.id])).catch(() => {});

  // Gibt es bereits ein Nutzerkonto (verknüpft oder per E-Mail)? Dann ist keine
  // Einladung nötig: das Konto direkt als Nachfolge-Interessent markieren, damit
  // die Person sofort im Nachfolge-Netzwerk und -Funnel erscheint.
  const acc = await db.get(
    `SELECT id, buyer_type FROM users WHERE id = ? OR lower(email) = lower(?) ORDER BY id LIMIT 1`,
    [contact.user_id || 0, contact.email || '']).catch(() => null);
  if (acc) {
    await db.run(
      `UPDATE users SET buyer_type = 'successor' WHERE id = ? AND (buyer_type IS NULL OR buyer_type = '' OR buyer_type = 'private')`,
      [acc.id]).catch(() => {});
    db.auditLog(req.user.id, 'SUCCESSION_MARKED', 'user', acc.id, contact.email, req.ip);
    return res.json({ success: true, data: { added: true, registered: true } });
  }

  const { token } = await createInvite(req, contact, 'nachfolge_invite', 'successor');
  const base = process.env.FRONTEND_URL || 'https://www.capitalmatch.de';
  res.status(201).json({ success: true, data: { link: `${base}/einwilligung?token=${token}` } });
}));

// ── Offene Einladung erinnern (v0.456) ─────────────────────────────────────
//
// Anlass: Ein Kontakt hat eingewilligt, aber die Anmeldung nicht zu Ende
// gebracht. Danach steckte er fest. Eine neue Einladung lehnt der Server ab,
// weil eine offene vorliegt, und einen Weg, die offene noch einmal zu
// schicken, gab es nicht.
//
// Wichtig ist, was hier NICHT passiert: Es wird keine neue Einwilligung
// eingeholt. Die liegt vor, mit Datum, IP und Textfassung. Sie erneut
// abzufragen wäre nicht gründlicher, sondern verwirrend, und im schlechtesten
// Fall sagt die Person beim zweiten Mal nein zu etwas, dem sie schon
// zugestimmt hat.
//
// Derselbe Token wird weiterbenutzt und seine Frist verlängert. Ein neuer
// Token hiesse ein zweiter offener Vorgang zur selben Person, und der alte
// Link in ihrem Postfach führte plötzlich ins Leere.
router.post('/contacts/:id/invite/erinnern', ...isStaff, canSend, wrap(async (req, res) => {
  const contact = await scoped(req, (t) => t.get('SELECT * FROM crm_contacts WHERE id = ?', [req.params.id]));
  if (!contact) return res.status(404).json({ success: false, error: 'Kontakt nicht gefunden' });
  if (!contact.email) return res.status(400).json({ success: false, error: 'Kontakt hat keine E-Mail-Adresse.' });
  if (contact.contact_status === 'do_not_contact' || contact.consent_status === 'opt_out') {
    return res.status(403).json({ success: false, error: 'Dieser Kontakt hat der Kontaktaufnahme widersprochen.' });
  }
  // Die Meldung nennt die Kontonummer. Sagt eine andere Stelle „kein Konto"
  // und diese „es gibt eines", muss sich der Widerspruch auflösen lassen,
  // ohne in der Datenbank nachzusehen.
  const konto = await db.get(
    'SELECT id, email FROM users WHERE lower(btrim(email)) = lower(btrim(?)) ORDER BY id LIMIT 1',
    [contact.email]).catch(() => null);
  if (konto) {
    return res.status(409).json({ success: false,
      error: `Für ${konto.email} besteht bereits ein Konto (Nummer ${konto.id}). Eine Erinnerung `
        + 'wäre gegenstandslos. Steht an anderer Stelle „kein Nutzerkonto", ist das Konto am '
        + 'Kontakt nicht verknüpft; das lässt sich unter Stammdaten nachholen.' });
  }

  const inv = await scoped(req, (t) => t.get(
    `SELECT * FROM crm_invitations WHERE contact_id = ? AND status IN ('invited','opened','consented')
      ORDER BY id DESC LIMIT 1`, [contact.id]));
  if (!inv) {
    return res.status(404).json({ success: false,
      error: 'Es gibt keine offene Einladung. Bitte regulär einladen.' });
  }

  const expires = new Date(Date.now() + INVITE_DAYS * 24 * 3600 * 1000);
  await scoped(req, (t) => t.run('UPDATE crm_invitations SET expires_at = ? WHERE id = ?', [expires, inv.id]));

  const base = process.env.FRONTEND_URL || 'https://www.capitalmatch.de';
  const link = `${base}/einwilligung?token=${inv.token}`;
  const fehlt = inv.status === 'consented';

  const senden = req.body.senden !== false;
  let versendet = false;
  if (senden) {
    const { sendProcessUpdateEmail } = require('../utils/email');
    const absender = [req.user.title, req.user.first_name, req.user.last_name].filter(Boolean).join(' ');
    try {
      await sendProcessUpdateEmail({
        to: contact.email, firstName: contact.first_name || '', person: contact,
        title: fehlt ? 'Ihr Zugang zu CapitalMatch: ein Schritt fehlt noch'
          : 'Erinnerung: Ihre Einladung zu CapitalMatch',
        message: fehlt
          ? `Sie haben Ihre Einwilligung bereits erteilt, die Anmeldung aber noch nicht abgeschlossen. `
            + 'Über den Knopf unten vergeben Sie Ihr Passwort, danach steht Ihnen der Zugang offen.'
            + `<br/><br/>Bei Fragen erreichen Sie <strong>${absender}</strong> direkt per Antwort auf diese Nachricht.`
          : `<strong>${absender}</strong> (Phalanx GmbH) hatte Sie zu <strong>CapitalMatch</strong> eingeladen. `
            + 'Die Einladung liegt noch offen.'
            + '<br/><br/><strong>Wichtig (DSGVO):</strong> Wir legen kein Konto für Sie an, solange Sie nicht ausdrücklich zustimmen.',
        ctaLabel: fehlt ? 'Anmeldung abschliessen' : 'Einladung ansehen',
        ctaPath: `/einwilligung?token=${inv.token}`,
        meta: { type: 'invite_reminder', contactId: contact.id, actorId: req.user.id, tenantId: req.tenantId || 1 },
      });
      versendet = true;
    } catch (e) {
      // Der Link wird trotzdem zurückgegeben: Er ist das eigentliche Ergebnis
      // und lässt sich von Hand verschicken, wenn der Versand klemmt.
      versendet = false;
    }
  }

  db.auditLog(req.user.id, 'CRM_INVITE_REMINDED', 'crm_contact', contact.id,
    `${contact.email} · Stand ${inv.status} · ${versendet ? 'versendet' : 'nur Link'}`, req.ip);
  res.json({ success: true, data: { link, status: inv.status, versendet, gueltig_bis: expires } });
}));

// Einzelne Einladung
router.post('/contacts/:id/invite', ...isStaff, canSend, wrap(async (req, res) => {
  const contact = await scoped(req, (t) => t.get('SELECT * FROM crm_contacts WHERE id = ?', [req.params.id]));
  if (!contact) return res.status(404).json({ success: false, error: 'Kontakt nicht gefunden' });
  if (!contact.email) return res.status(400).json({ success: false, error: 'Kontakt hat keine E-Mail-Adresse.' });
  if (contact.contact_status === 'do_not_contact' || contact.consent_status === 'opt_out') {
    return res.status(403).json({ success: false, error: 'Dieser Kontakt hat der Kontaktaufnahme widersprochen.' });
  }
  const open = await scoped(req, (t) => t.get(
    `SELECT id FROM crm_invitations WHERE contact_id = ? AND status IN ('invited','opened','consented')`, [contact.id]));
  if (open) return res.status(409).json({ success: false, error: 'Für diesen Kontakt läuft bereits eine Einladung.' });

  const { id } = await createInvite(req, contact);
  res.status(201).json({ success: true, data: { id } });
}));

// Sammel-Einladung (bewusst limitiert: kein Massenversand aus Versehen)
router.post('/invite/bulk', ...isStaff, canSend, wrap(async (req, res) => {
  const ids = (req.body.contact_ids || []).slice(0, 50).map(Number).filter(Boolean);
  if (!ids.length) return res.status(400).json({ success: false, error: 'Keine Kontakte ausgewählt' });

  const sent = [], blocked = [], already = [];
  for (const cid of ids) {
    const contact = await scoped(req, (t) => t.get('SELECT * FROM crm_contacts WHERE id = ?', [cid]));
    if (!contact || !contact.email) { blocked.push({ id: cid, reason: 'keine E-Mail' }); continue; }
    if (contact.contact_status === 'do_not_contact' || contact.consent_status === 'opt_out') {
      blocked.push({ id: cid, email: contact.email, reason: 'Widerspruch' }); continue;
    }
    const open = await scoped(req, (t) => t.get(
      `SELECT id FROM crm_invitations WHERE contact_id = ? AND status IN ('invited','opened','consented','registered')`, [cid]));
    if (open) { already.push({ id: cid, email: contact.email }); continue; }
    await createInvite(req, contact);
    sent.push({ id: cid, email: contact.email });
  }
  res.json({ success: true, data: { sent: sent.length, blocked: blocked.length, already: already.length, details: { sent, blocked, already } } });
}));

// ── Schnelle Einladungs-Strecke: Kontakt anlegen (falls neu) und einladen ────
// Für den Admin: einfach E-Mails einfügen oder eine Excel/CSV hochladen. Es wird
// je Adresse ein CRM-Kontakt angelegt (falls noch keiner existiert) und eine
// DSGVO-konforme Double-Opt-in-Einladung verschickt. Die Person füllt beim
// Onboarding selbst Stammdaten und Interesse (Käufer/Verkäufer) aus.
const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;

async function inviteByEmail(req, { email, first_name, last_name }, templateKey) {
  const mail = String(email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(mail)) return { email, status: 'skipped', reason: 'ungültige E-Mail' };

  let contact = await scoped(req, (t) => t.get('SELECT * FROM crm_contacts WHERE lower(email) = ?', [mail]));
  if (contact) {
    if (contact.contact_status === 'do_not_contact' || contact.consent_status === 'opt_out') {
      return { email: mail, status: 'skipped', reason: 'Widerspruch hinterlegt' };
    }
    const open = await scoped(req, (t) => t.get(
      `SELECT id FROM crm_invitations WHERE contact_id = ? AND status IN ('invited','opened','consented','registered')`, [contact.id]));
    if (open) return { email: mail, status: 'skipped', reason: 'Einladung läuft bereits' };
  } else {
    // Name nehmen, wenn mitgegeben. Sonst versuchen wir, aus dem Teil vor dem @
    // einen echten Namen zu bilden (z. B. michael.philipp wird zu Michael Philipp),
    // damit die Anrede persönlich wirkt statt „Guten Tag michael.philipp".
    let fn = (first_name && String(first_name).trim()) || null;
    let ln = (last_name && String(last_name).trim()) || null;
    if (!fn && !ln) {
      const local = mail.split('@')[0];
      const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
      const parts = local.split(/[._-]+/).filter(p => /^[a-zäöüß]{2,}$/i.test(p));
      if (parts.length >= 2) { fn = cap(parts[0]); ln = cap(parts[parts.length - 1]); }
      else if (parts.length === 1) { ln = cap(parts[0]); }
      else { ln = local; } // last_name ist Pflicht
    }
    if (!ln) ln = mail.split('@')[0];
    const id = await scoped(req, (t) => t.insert(`
      INSERT INTO crm_contacts (tenant_id, first_name, last_name, email, lead_source, consent_status, contact_status, created_by)
      VALUES (?, ?, ?, ?, 'einladung', 'unknown', 'active', ?)`,
      [req.tenantId || 1, fn, ln, mail, req.user.id]));
    contact = await scoped(req, (t) => t.get('SELECT * FROM crm_contacts WHERE id = ?', [id]));
    db.auditLog(req.user.id, 'CRM_CONTACT_CREATED', 'crm_contact', id, `${fn || ''} ${ln}`.trim() + ' (Einladung)', req.ip);
  }
  await createInvite(req, contact, templateKey);
  return { email: mail, status: 'invited' };
}

async function runInvites(req, entries, templateKey) {
  // Dubletten in der Eingabe selbst zusammenführen
  const seen = new Set();
  const list = [];
  for (const e of entries) {
    const mail = String(e.email || '').trim().toLowerCase();
    if (!mail || seen.has(mail)) continue;
    seen.add(mail);
    list.push(e);
  }
  const capped = list.slice(0, 200); // Sicherheitsgrenze gegen versehentlichen Massenversand
  const invited = [], skipped = [];
  for (const e of capped) {
    const r = await inviteByEmail(req, e, templateKey);
    (r.status === 'invited' ? invited : skipped).push(r);
  }
  return { invited: invited.length, skipped: skipped.length, total: capped.length, details: { invited, skipped } };
}

// E-Mails als Text (eingefügt) oder als Array [{email, first_name, last_name}]
router.post('/invite/emails', ...isStaff, canSend, wrap(async (req, res) => {
  let entries = [];
  if (Array.isArray(req.body.contacts)) {
    entries = req.body.contacts;
  } else if (typeof req.body.text === 'string') {
    // Zerlegt an Komma, Semikolon, Zeilenumbruch, Leerzeichen und Winkelklammern
    const matches = req.body.text.match(new RegExp(EMAIL_RE, 'gi')) || [];
    entries = matches.map(email => ({ email }));
  }
  if (!entries.length) return res.status(400).json({ success: false, error: 'Keine gültige E-Mail-Adresse gefunden.' });
  const result = await runInvites(req, entries, req.body.template_key);
  res.json({ success: true, data: result });
}));

// Excel/CSV hochladen: Spalten E-Mail, Vorname, Nachname (Header werden erkannt)
router.post('/invite/import-file', ...isStaff, canSend, mitFehlermeldung(importUpload.single('file'), 6291456), wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ success: false, error: 'Keine Datei hochgeladen.' });
  let rows;
  try {
    rows = await tabelle.objekte(req.file);
  } catch { return res.status(400).json({ success: false, error: 'Datei konnte nicht gelesen werden.' }); }
  if (!rows || !rows.length) return res.status(400).json({ success: false, error: 'Die Datei enthält keine Zeilen.' });

  const keyOf = (row, needles) => {
    const k = Object.keys(row).find(h => needles.some(n => h.toLowerCase().replace(/[^a-z]/g, '').includes(n)));
    return k ? row[k] : '';
  };
  const entries = rows.map(row => ({
    email: keyOf(row, ['email', 'mail']),
    first_name: keyOf(row, ['vorname', 'firstname']),
    last_name: keyOf(row, ['nachname', 'lastname', 'name']),
  })).filter(e => e.email);
  if (!entries.length) return res.status(400).json({ success: false, error: 'Keine E-Mail-Spalte gefunden (Spalte „E-Mail").' });
  const result = await runInvites(req, entries, req.body.template_key);
  res.json({ success: true, data: result });
}));

// Einladungs-Übersicht (Funnel)
router.get('/invitations', ...isStaff, wrap(async (req, res) => {
  const rows = await scoped(req, (t) => t.all(`
    SELECT i.*, k.first_name, k.last_name
    FROM crm_invitations i LEFT JOIN crm_contacts k ON k.id = i.contact_id
    ORDER BY i.invited_at DESC LIMIT 300`));
  const now = Date.now();
  const list = rows.map(i => ({
    ...i,
    status: (i.expires_at && new Date(i.expires_at).getTime() < now && ['invited', 'opened'].includes(i.status)) ? 'expired' : i.status,
  }));
  const funnel = {};
  for (const s of ['invited', 'opened', 'consented', 'registered', 'declined', 'expired', 'revoked']) {
    funnel[s] = list.filter(i => i.status === s).length;
  }
  res.json({ success: true, data: { invitations: list, funnel } });
}));

// ── Geteilter Team-Posteingang: Konversationen über alle Kontakte ───────────
router.get('/inbox', ...isStaff, wrap(async (req, res) => {
  const filter = req.query.filter === 'open' ? 'open' : 'all';
  // Kennzahlen je Kontakt (ein-/ausgehend, letzter Zeitpunkt).
  const agg = await scoped(req, (t) => t.all(`
    SELECT m.contact_id,
           k.first_name, k.last_name, k.email, k.buyer_type,
           COUNT(*) FILTER (WHERE m.direction = 'in')::int  AS in_count,
           COUNT(*) FILTER (WHERE m.direction = 'out')::int AS out_count,
           MAX(COALESCE(m.sent_at, m.created_at)) AS last_ts
    FROM crm_messages m JOIN crm_contacts k ON k.id = m.contact_id
    GROUP BY m.contact_id, k.first_name, k.last_name, k.email, k.buyer_type
    ORDER BY last_ts DESC LIMIT 300`)).catch(() => []);
  // Letzte Nachricht je Kontakt (für Vorschau + „Antwort offen").
  const last = await scoped(req, (t) => t.all(`
    SELECT DISTINCT ON (m.contact_id) m.contact_id, m.direction, m.subject, m.body,
           COALESCE(m.sent_at, m.created_at) AS ts, p.codename
    FROM crm_messages m LEFT JOIN projects p ON p.id = m.project_id
    ORDER BY m.contact_id, COALESCE(m.sent_at, m.created_at) DESC`)).catch(() => []);
  const lastBy = new Map(last.map((l) => [l.contact_id, l]));
  let conversations = agg.map((c) => {
    const l = lastBy.get(c.contact_id) || {};
    const body = String(l.body || '').replace(/\s+/g, ' ').trim();
    return {
      contact_id: c.contact_id,
      name: [c.first_name, c.last_name].filter(Boolean).join(' ') || c.email,
      email: c.email, buyer_type: c.buyer_type,
      in_count: c.in_count, out_count: c.out_count, last_ts: c.last_ts,
      last_direction: l.direction || null, last_subject: l.subject || '',
      last_snippet: body.slice(0, 140), codename: l.codename || null,
      needs_reply: l.direction === 'in',
    };
  });
  if (filter === 'open') conversations = conversations.filter((c) => c.needs_reply);
  const openCount = agg.reduce((n, c) => n + ((lastBy.get(c.contact_id) || {}).direction === 'in' ? 1 : 0), 0);
  res.json({ success: true, data: { conversations, total: agg.length, open: openCount } });
}));

// ── Öffentlich: Einwilligungsseite (Double-Opt-in) ──────────────────────────
router.get('/invite/:token', wrap(async (req, res) => {
  const inv = await db.get('SELECT * FROM crm_invitations WHERE token = ?', [req.params.token]);
  if (!inv) return res.status(404).json({ success: false, error: 'Einladung nicht gefunden' });
  const expired = inv.expires_at && new Date(inv.expires_at).getTime() < Date.now();
  if (inv.status === 'invited' && !expired) {
    await db.run(`UPDATE crm_invitations SET status = 'opened', opened_at = now() WHERE id = ?`, [inv.id]).catch(() => {});
  }
  const contact = inv.contact_id ? await db.get('SELECT first_name, last_name FROM crm_contacts WHERE id = ?', [inv.contact_id]) : null;
  const inviter = await db.get('SELECT first_name, last_name, company FROM users WHERE id = ?', [inv.invited_by]);
  const account = await db.get('SELECT id FROM users WHERE lower(email) = ?', [String(inv.email).toLowerCase()]);
  // Steht die Rolle schon fest (Verkäufer eines konkreten Mandats)? Dann kann das
  // Onboarding das Interesse vorbelegen.
  let suggestedRole = null;
  if (inv.project_id && inv.contact_id) {
    const party = await db.get(`SELECT party_role FROM crm_deal_parties WHERE project_id = ? AND contact_id = ?`, [inv.project_id, inv.contact_id]).catch(() => null);
    if (party && party.party_role === 'seller') suggestedRole = 'seller';
  }
  res.json({
    success: true,
    data: {
      status: expired && ['invited', 'opened'].includes(inv.status) ? 'expired' : (inv.status === 'invited' ? 'opened' : inv.status),
      email: inv.email,
      name: contact ? [contact.first_name, contact.last_name].filter(Boolean).join(' ') : null,
      message: inv.message,
      inviter: inviter ? `${inviter.first_name} ${inviter.last_name}${inviter.company ? ' · ' + inviter.company : ''}` : 'Phalanx GmbH',
      consent_version: CONSENT_TEXT_VERSION,
      has_account: !!account,
      suggested_role: suggestedRole,
      purpose: inv.purpose || 'default',
      buyer_type: inv.purpose === 'successor' ? 'successor' : null,
      expires_at: inv.expires_at,
    },
  });
}));

// Einwilligung erteilen (Double-Opt-in): mit Nachweis
router.post('/invite/:token/consent', wrap(async (req, res) => {
  const inv = await db.get('SELECT * FROM crm_invitations WHERE token = ?', [req.params.token]);
  if (!inv) return res.status(404).json({ success: false, error: 'Einladung nicht gefunden' });
  if (['declined', 'revoked'].includes(inv.status)) return res.status(400).json({ success: false, error: 'Diese Einladung ist nicht mehr gültig.' });
  if (inv.expires_at && new Date(inv.expires_at).getTime() < Date.now()) {
    return res.status(400).json({ success: false, error: 'Diese Einladung ist abgelaufen.' });
  }
  if (req.body.accepted !== true) return res.status(400).json({ success: false, error: 'Bitte bestätigen Sie die Einwilligung.' });

  const ip = req.ip;
  await db.run(
    `UPDATE crm_invitations SET status = 'consented', consent_at = now(), consent_ip = ?, consent_text_version = ? WHERE id = ?`,
    [ip, CONSENT_TEXT_VERSION, inv.id]);
  if (inv.contact_id) {
    await db.run(
      `UPDATE crm_contacts SET consent_status = 'opt_in', consent_at = now(), updated_at = now() WHERE id = ?`,
      [inv.contact_id]).catch(() => {});
  }
  db.auditLog(null, 'CRM_CONSENT_GIVEN', 'crm_contact', inv.contact_id, `${inv.email} · ${CONSENT_TEXT_VERSION} · IP ${ip}`, ip);
  res.json({ success: true, data: { status: 'consented' } });
}));

// Widerspruch: Kontakt wird dauerhaft auf „nicht kontaktieren" gesetzt
router.post('/invite/:token/decline', wrap(async (req, res) => {
  const inv = await db.get('SELECT * FROM crm_invitations WHERE token = ?', [req.params.token]);
  if (!inv) return res.status(404).json({ success: false, error: 'Einladung nicht gefunden' });
  await db.run(`UPDATE crm_invitations SET status = 'declined' WHERE id = ?`, [inv.id]);
  if (inv.contact_id) {
    await db.run(
      `UPDATE crm_contacts SET consent_status = 'opt_out', contact_status = 'do_not_contact', updated_at = now() WHERE id = ?`,
      [inv.contact_id]).catch(() => {});
  }
  db.auditLog(null, 'CRM_CONSENT_DECLINED', 'crm_contact', inv.contact_id, inv.email, req.ip);
  res.json({ success: true, data: { message: 'Ihr Widerspruch wurde vermerkt. Wir kontaktieren Sie nicht erneut.' } });
}));

// Kein Interesse mehr: der Kontakt wird auf Wunsch vollständig gelöscht (DSGVO).
router.post('/invite/:token/erase', wrap(async (req, res) => {
  const inv = await db.get('SELECT * FROM crm_invitations WHERE token = ?', [req.params.token]);
  if (!inv) return res.status(404).json({ success: false, error: 'Einladung nicht gefunden' });
  // Ablauf und Stand pruefen (v0.473). Ohne das loescht ein alter Link aus
  // einem weitergeleiteten Postfach unwiderruflich eine Akte, und zwar
  // Jahre nach der Einladung. Die Einwilligungsroute prueft beides seit
  // jeher; hier fehlte es.
  if (inv.expires_at && new Date(inv.expires_at) < new Date()) {
    return res.status(410).json({
      success: false,
      error: 'Dieser Link ist abgelaufen. Bitte schreiben Sie uns, dann löschen wir Ihre Daten von Hand.',
    });
  }
  if (inv.status === 'declined') {
    return res.json({ success: true, data: { erased: true, message: 'Ihre Daten wurden bereits gelöscht.' } });
  }
  // Zur Nachweisführung vor dem Löschen protokollieren (ohne personenbezogene Restdaten).
  db.auditLog(null, 'CRM_CONTACT_ERASED', 'crm_contact', inv.contact_id, `Löschung auf eigenen Wunsch über Einladung (${inv.email})`, req.ip);
  if (inv.contact_id) {
    // Abhängige Datensätze zuerst entfernen, dann den Kontakt selbst.
    await db.run('DELETE FROM crm_deal_parties WHERE contact_id = ?', [inv.contact_id]).catch(() => {});
    await db.run('DELETE FROM crm_campaign_recipients WHERE contact_id = ?', [inv.contact_id]).catch(() => {});
    await db.run('DELETE FROM crm_company_contacts WHERE contact_id = ?', [inv.contact_id]).catch(() => {});
    await db.run('DELETE FROM crm_messages WHERE contact_id = ?', [inv.contact_id]).catch(() => {});
    await db.run('DELETE FROM crm_contacts WHERE id = ?', [inv.contact_id]).catch(() => {});
  }
  await db.run(`UPDATE crm_invitations SET status = 'declined', contact_id = NULL WHERE id = ?`, [inv.id]).catch(() => {});
  res.json({ success: true, data: { erased: true, message: 'Ihre Daten wurden gelöscht. Sie erhalten keine weiteren Nachrichten von uns.' } });
}));

// Konto anlegen: NUR nach erteilter Einwilligung (Double-Opt-in erfüllt)
router.post('/invite/:token/register', wrap(async (req, res) => {
  const inv = await db.get('SELECT * FROM crm_invitations WHERE token = ?', [req.params.token]);
  if (!inv) return res.status(404).json({ success: false, error: 'Einladung nicht gefunden' });
  if (inv.status !== 'consented') {
    return res.status(403).json({ success: false, error: 'Bitte bestätigen Sie zuerst Ihre Einwilligung.' });
  }
  const existing = await db.get('SELECT id FROM users WHERE lower(email) = ?', [String(inv.email).toLowerCase()]);
  if (existing) return res.status(409).json({ success: false, error: 'Für diese E-Mail besteht bereits ein Konto. Bitte melden Sie sich an.' });

  const { password, first_name, last_name, salutation, title, company, position, mobile, linkedin_url } = req.body;
  if (!password || String(password).length < 8) return res.status(400).json({ success: false, error: 'Passwort muss mindestens 8 Zeichen haben' });
  if (!first_name || !last_name) return res.status(400).json({ success: false, error: 'Bitte Vor- und Nachnamen angeben' });
  if (!['Herr', 'Frau', 'Divers'].includes(salutation)) return res.status(400).json({ success: false, error: 'Bitte wählen Sie eine Anrede' });
  if (!mobile || String(mobile).trim().length < 6) return res.status(400).json({ success: false, error: 'Bitte geben Sie eine Mobilnummer an' });

  // Interesse (Käufer/Verkäufer) steuert die Rolle. Eine Verkäufer-Rolle aus der
  // Deal-Partei hat Vorrang (der Mandant seines eigenen Mandats bleibt Verkäufer).
  let role = ['buyer', 'seller'].includes(req.body.interest) ? req.body.interest : 'buyer';
  if (inv.project_id && inv.contact_id) {
    const party = await db.get(`SELECT party_role FROM crm_deal_parties WHERE project_id = ? AND contact_id = ?`, [inv.project_id, inv.contact_id]).catch(() => null);
    if (party && party.party_role === 'seller') role = 'seller';
  }

  const asArr = (v) => Array.isArray(v) ? v.filter(x => x != null && String(x).trim() !== '').map(String) : [];
  const industries = asArr(req.body.industries);
  const regions = asArr(req.body.regions);
  const deal_types = asArr(req.body.deal_types);
  const buyerType = cleanBuyerType(req.body.buyer_type);
  const succType = (role === 'buyer' && buyerType === 'successor'
    && ['mit_beteiligung', 'ohne_beteiligung'].includes(req.body.succession_type)) ? req.body.succession_type : null;
  const focus = req.body.investment_focus ? String(req.body.investment_focus).trim().slice(0, 2000) : null;

  const bcrypt = require('bcryptjs');
  const jwt = require('jsonwebtoken');
  const password_hash = bcrypt.hashSync(String(password), 10);
  // Einwilligung + Token belegen die E-Mail-Adresse → direkt freigeschaltet & verifiziert
  const userId = await db.insert(`
    INSERT INTO users (tenant_id, email, password_hash, role, salutation, title, first_name, last_name, company, position, buyer_type, succession_type, mobile,
                       is_approved, is_active, email_verified, privacy_consent_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 1, now())`,
    [inv.tenant_id || 1, String(inv.email).toLowerCase(), password_hash, role, salutation, title || null,
     first_name, last_name, company || null, position || null, role === 'buyer' ? buyerType : null, succType, mobile]);
  if (role === 'buyer') {
    await db.run(`INSERT INTO buyer_profiles (tenant_id, user_id, industries, regions, deal_types) VALUES (?, ?, ?, ?, ?)
                  ON CONFLICT (user_id) DO UPDATE SET industries = EXCLUDED.industries, regions = EXCLUDED.regions, deal_types = EXCLUDED.deal_types`,
      [inv.tenant_id || 1, userId, JSON.stringify(industries), JSON.stringify(regions), JSON.stringify(deal_types)]).catch(() => {});
  }

  // Vom Berater vorbereitetes Suchprofil (am Kontakt hinterlegt) in ein echtes
  // Suchprofil des neuen Kontos überführen. Es matcht danach automatisch gegen
  // neue Mandate (Sofort-Benachrichtigung bei Publish, Digest bei daily/weekly).
  if (role === 'buyer' && inv.contact_id) {
    const cRow = await db.get('SELECT pending_search_profile_json FROM crm_contacts WHERE id = ?', [inv.contact_id]).catch(() => null);
    if (cRow && cRow.pending_search_profile_json) {
      try {
        const pend = JSON.parse(cRow.pending_search_profile_json);
        const name = String(pend.name || 'Mein Suchprofil').slice(0, 200);
        const criteria = pend.criteria && typeof pend.criteria === 'object' ? pend.criteria : {};
        const freq = ['instant', 'daily', 'weekly', 'off'].includes(pend.notify_frequency) ? pend.notify_frequency : 'instant';
        const already = await db.get('SELECT id FROM search_profiles WHERE user_id = ? AND name = ?', [userId, name]).catch(() => null);
        if (!already) {
          await db.run(
            `INSERT INTO search_profiles (tenant_id, user_id, name, criteria_json, notify_frequency) VALUES (?, ?, ?, ?, ?)`,
            [inv.tenant_id || 1, userId, name, JSON.stringify(criteria), freq]).catch(() => {});
        }
        await db.run('UPDATE crm_contacts SET pending_search_profile_json = NULL WHERE id = ?', [inv.contact_id]).catch(() => {});
      } catch { /* ungültiges JSON ignorieren */ }
    }
  }

  await db.run(`UPDATE crm_invitations SET status = 'registered', registered_at = now(), user_id = ? WHERE id = ?`, [userId, inv.id]);
  // Die vom Onboarding erfassten Angaben ins CRM zurückschreiben, damit die Daten
  // dort vollständig vorliegen (Stammdaten, Käufertyp, Fokus, Interesse).
  if (inv.contact_id) {
    const noteAdd = role === 'seller'
      ? ([focus, industries.length ? 'Branche: ' + industries.join(', ') : null, deal_types.length ? 'Umsatzband: ' + deal_types.join(', ') : null].filter(Boolean).join(' | ') || null)
      : null;
    await db.run(`UPDATE crm_contacts SET user_id = ?, salutation = ?, title = COALESCE(?, title), first_name = ?, last_name = ?,
                    mobile = COALESCE(?, mobile), linkedin_url = COALESCE(?, linkedin_url),
                    buyer_type = COALESCE(?, buyer_type), succession_type = COALESCE(?, succession_type), investment_focus = COALESCE(?, investment_focus),
                    notes = CASE WHEN ? IS NOT NULL THEN COALESCE(notes || E'\n', '') || ? ELSE notes END,
                    updated_at = now() WHERE id = ?`,
      [userId, salutation, title || null, first_name, last_name, mobile, linkedin_url || null,
       buyerType, succType, role === 'buyer' ? focus : null, noteAdd, noteAdd, inv.contact_id]).catch(() => {});
    try { await require('../sync/phalanxpool').enqueueWriteback(inv.contact_id); } catch { /* Rückmeldung best-effort */ }
  }
  // Login-frei ausgefüllten Nachfolge-Fragebogen ins Nachfolge-Profil übernehmen.
  if (role === 'buyer' && inv.contact_id) {
    const intake = await db.get('SELECT * FROM succession_intake WHERE contact_id = ?', [inv.contact_id]).catch(() => null);
    if (intake) {
      const SP_TEXTS = ['plz_ort', 'branchenerfahrung', 'funktionale_erfahrung', 'fuehrungserfahrung', 'budgetverantwortung', 'umsatz_band', 'mbi_szenario', 'eigenkapital', 'verfuegbarkeit', 'bemerkungen'];
      const SP_ARRAYS = ['special_situations', 'ziel_laender', 'ziel_regionen', 'branchenfokus'];
      const cols = ['user_id']; const vals = [userId]; const ph = ['?'];
      for (const f of SP_TEXTS) if (intake[f] != null) { cols.push(f); vals.push(intake[f]); ph.push('?'); }
      for (const f of SP_ARRAYS) { cols.push(f); vals.push(intake[f] || '[]'); ph.push('?'); }
      await db.run(`INSERT INTO succession_profiles (${cols.join(', ')}) VALUES (${ph.join(', ')})`, vals).catch(() => {});
      await db.run(`UPDATE users SET buyer_type = 'successor' WHERE id = ? AND (buyer_type IS NULL OR buyer_type = '' OR buyer_type = 'private')`, [userId]).catch(() => {});
      if (['mit_beteiligung', 'ohne_beteiligung'].includes(intake.succession_type)) {
        await db.run('UPDATE users SET succession_type = ? WHERE id = ? AND succession_type IS NULL', [intake.succession_type, userId]).catch(() => {});
      }
    }
  }
  db.auditLog(userId, 'REGISTER_VIA_CRM_INVITE', 'user', userId, `${inv.email} · Einwilligung ${inv.consent_text_version}`, req.ip);

  // Automatik nur für Käufer: War die Einladung zu einem Mandat, geht direkt die
  // NDA-Einladung raus. Verkäufer bekommen keine NDA, sondern Zugang zum Prozessstand.
  if (inv.project_id && role === 'buyer') {
    require('../utils/outreach').sendNdaInviteAfterRegister(db, { userId, projectId: inv.project_id }).catch(() => {});
  }
  // Verkäufer eines Mandats werden automatisch als Pfleger eingetragen, damit sie
  // ihr eigenes Mandat sofort bearbeiten können (kein manuelles Zuordnen nötig).
  if (inv.project_id && role === 'seller') {
    await db.run(`INSERT INTO project_members (tenant_id, project_id, user_id, member_role)
                  VALUES (?, ?, ?, 'editor') ON CONFLICT (project_id, user_id) DO NOTHING`,
      [inv.tenant_id || 1, inv.project_id, userId]).catch(() => {});
    db.auditLog(userId, 'PROJECT_MEMBER_AUTO', 'project', inv.project_id, `Verkäufer ${inv.email} automatisch als Pfleger`, req.ip);
  }

  const token = jwt.sign({ userId }, require('../utils/jwtSecret').getJwtSecret(), { expiresIn: '7d' });
  const user = await db.get('SELECT id, email, role, salutation, title, first_name, last_name, company FROM users WHERE id = ?', [userId]);
  // Willkommensmail mit den vier Schritten, damit direkt klar ist, wie es weitergeht.
  require('../utils/email').sendWelcomeSteps({ to: String(inv.email).toLowerCase(), firstName: first_name, person: user }).catch(() => {});
  res.status(201).json({ success: true, data: { token, user } });
}));

// ── Für den angemeldeten Nutzer vorbereitete Mandate (aus dem CRM-Funnel) ────
// Zeigt die Mandate, für die der verknüpfte CRM-Kontakt eine Deal-Partei hat,
// also die im Import oder per Hand vorbereiteten Mandate. Nur veröffentlichte
// Mandate (status 'active'); Entwürfe bleiben unsichtbar. Mit NDA-Status.
router.get('/my-prepared-mandates', authenticate, wrap(async (req, res) => {
  const rows = await scoped(req, (t) => t.all(`
    SELECT DISTINCT p.id, p.codename, p.industry, p.region, p.deal_type, p.revenue_band,
           p.sector_emoji, p.mandate_type,
           (SELECT status FROM nda_requests nr WHERE nr.project_id = p.id AND nr.user_id = ? ORDER BY nr.id DESC LIMIT 1) AS nda_status,
           (SELECT stage FROM interests i WHERE i.project_id = p.id AND i.buyer_id = ?) AS interest_stage
    FROM crm_deal_parties dp
    JOIN crm_contacts k ON k.id = dp.contact_id
    JOIN projects p ON p.id = dp.project_id
    WHERE k.user_id = ? AND p.status = 'active'
    ORDER BY p.codename`, [req.user.id, req.user.id, req.user.id])).catch(() => []);
  res.json({ success: true, data: rows });
}));

// ═══════════════════════════════════════════════════════════════════════════
// CRM IV: Kontakt-Selbstpflege-Portal
//
// Der Kontakt bekommt einen persönlichen, befristeten Link und pflegt seine
// Daten selbst. Jede Änderung wird protokolliert (Vorher/Nachher). Je nach Link
// wird sie direkt übernommen oder muss intern freigegeben werden. Abmeldung und
// Einschränkung der Kontaktaufnahme sind jederzeit möglich (DSGVO).
// ═══════════════════════════════════════════════════════════════════════════
const PROFILE_DAYS = 60;
// Nur diese Felder darf der Kontakt selbst ändern, nichts anderes.
const SELF_FIELDS = ['salutation', 'title', 'first_name', 'last_name', 'email', 'phone', 'mobile',
  'linkedin_url', 'location', 'responsibility', 'investment_focus', 'comm_preference'];
const SELF_JSON_FIELDS = ['focus_industries', 'focus_regions'];
const SELF_NUM_FIELDS = ['ticket_min', 'ticket_max'];

function pickSelf(contact) {
  const out = {};
  SELF_FIELDS.forEach(f => { out[f] = contact[f] ?? null; });
  SELF_JSON_FIELDS.forEach(f => { out[f] = safeJson(contact[f], []); });
  SELF_NUM_FIELDS.forEach(f => { out[f] = contact[f] ?? null; });
  return out;
}

// Link erzeugen und per Mail versenden.
// Doppelversand-Sperre: Läuft bereits ein aktiver Link, der in den letzten
// PROFILE_RESEND_DAYS Tagen versendet wurde, wird abgelehnt, außer force = true.
const PROFILE_RESEND_DAYS = 14;

async function loadTemplate(req, key) {
  return scoped(req, (t) => t.get(`SELECT * FROM mail_templates WHERE key = ? AND is_active = 1`, [key])).catch(() => null);
}

router.post('/contacts/:id/profile-link', ...isStaff, canSend, wrap(async (req, res) => {
  const contact = await scoped(req, (t) => t.get('SELECT * FROM crm_contacts WHERE id = ?', [req.params.id]));
  if (!contact) return res.status(404).json({ success: false, error: 'Kontakt nicht gefunden' });
  if (!contact.email) return res.status(400).json({ success: false, error: 'Kontakt hat keine E-Mail-Adresse.' });
  if (contact.contact_status === 'do_not_contact' || contact.consent_status === 'opt_out') {
    return res.status(403).json({ success: false, error: 'Dieser Kontakt hat der Kontaktaufnahme widersprochen.' });
  }

  // Schutz vor Mehrfachversand
  const recent = await scoped(req, (t) => t.get(`
    SELECT id, created_at FROM crm_profile_links
     WHERE contact_id = ? AND status = 'active'
       AND created_at > now() - interval '${PROFILE_RESEND_DAYS} days'
     ORDER BY id DESC LIMIT 1`, [contact.id]));
  if (recent && req.body.force !== true) {
    return res.status(409).json({
      success: false,
      code: 'PROFILE_LINK_RECENT',
      error: `Es läuft bereits ein Pflege-Link (versendet am ${new Date(recent.created_at).toLocaleDateString('de-DE')}). ` +
             `Erneut senden ist erst nach ${PROFILE_RESEND_DAYS} Tagen sinnvoll, oder bewusst erzwingen.`,
      data: { last_sent_at: recent.created_at },
    });
  }

  const crypto = require('crypto');
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + PROFILE_DAYS * 24 * 3600 * 1000);
  // Bestehende aktive Links entwerten (nur ein gültiger Link je Kontakt)
  await scoped(req, (t) => t.run(`UPDATE crm_profile_links SET status = 'revoked' WHERE contact_id = ? AND status = 'active'`, [contact.id])).catch(() => {});
  const id = await scoped(req, (t) => t.insert(`
    INSERT INTO crm_profile_links (tenant_id, contact_id, token, requires_approval, created_by, expires_at)
    VALUES (?, ?, ?, ?, ?, ?)`,
    [req.tenantId || 1, contact.id, token, req.body.requires_approval ? 1 : 0, req.user.id, expires]));

  // Text kommt aus der Vorlage „profile_link" (im Admin änderbar)
  const tpl = await loadTemplate(req, 'profile_link');
  const { sendCampaignEmail, sendProcessUpdateEmail } = require('../utils/email');
  if (tpl) {
    const mtl = require('../utils/mailTemplates');
    sendCampaignEmail({
      ...mtl.buildFromTemplate({
        template: tpl, contact, project: {}, inviter: req.user,
        profileToken: token, withFacts: false,
      }),
      meta: { type: 'profile_link', templateKey: 'profile_link', contactId: contact.id, actorId: req.user.id, tenantId: req.tenantId || 1 },
    }).catch(() => {});
  } else {
    sendProcessUpdateEmail({
      to: contact.email, firstName: contact.first_name || '', person: contact,
      title: 'Ihre Angaben bei der Phalanx GmbH: bitte kurz prüfen',
      message: `damit wir Sie nur mit passenden Transaktionen ansprechen, bitten wir Sie um eine kurze Prüfung Ihrer gespeicherten Angaben. Der Link ist persönlich und ${PROFILE_DAYS} Tage gültig.`,
      ctaLabel: 'Angaben prüfen', ctaPath: `/profil-pflege?token=${token}`,
      meta: { type: 'profile_link', contactId: contact.id, actorId: req.user.id },
    }).catch(() => {});
  }

  db.auditLog(req.user.id, 'CRM_PROFILE_LINK_SENT', 'crm_contact', contact.id,
    `${contact.email}${recent ? ' · erneut (erzwungen)' : ''}`, req.ip);
  res.status(201).json({ success: true, data: { id, expires_at: expires } });
}));

// Sammel-Versand (max. 50)
router.post('/profile-links/bulk', ...isStaff, canSend, wrap(async (req, res) => {
  const ids = (req.body.contact_ids || []).slice(0, 50).map(Number).filter(Boolean);
  let sent = 0, blocked = 0;
  for (const cid of ids) {
    const contact = await scoped(req, (t) => t.get('SELECT * FROM crm_contacts WHERE id = ?', [cid]));
    if (!contact || !contact.email || contact.contact_status === 'do_not_contact' || contact.consent_status === 'opt_out') { blocked++; continue; }
    req.params = { id: String(cid) };   // createProfileLink wiederverwenden wäre unsauber → direkt anlegen
    const crypto = require('crypto');
    const token = crypto.randomBytes(32).toString('hex');
    const expires = new Date(Date.now() + PROFILE_DAYS * 24 * 3600 * 1000);
    await scoped(req, (t) => t.run(`UPDATE crm_profile_links SET status = 'revoked' WHERE contact_id = ? AND status = 'active'`, [cid])).catch(() => {});
    await scoped(req, (t) => t.insert(`
      INSERT INTO crm_profile_links (tenant_id, contact_id, token, requires_approval, created_by, expires_at)
      VALUES (?, ?, ?, ?, ?, ?)`,
      [req.tenantId || 1, cid, token, req.body.requires_approval ? 1 : 0, req.user.id, expires]));
    const { sendProcessUpdateEmail } = require('../utils/email');
    sendProcessUpdateEmail({
      to: contact.email, firstName: contact.first_name || '', person: contact,
      title: 'Ihre Angaben bei der Phalanx GmbH: bitte kurz prüfen',
      message: `damit wir Sie nur mit passenden Transaktionen ansprechen, bitten wir Sie um eine kurze Prüfung Ihrer gespeicherten Angaben. Der Link ist persönlich und ${PROFILE_DAYS} Tage gültig.`,
      ctaLabel: 'Angaben prüfen', ctaPath: `/profil-pflege?token=${token}`,
      meta: { type: 'profile_link', contactId: contact.id, actorId: req.user.id },
    }).catch(() => {});
    sent++;
  }
  db.auditLog(req.user.id, 'CRM_PROFILE_LINK_BULK', 'crm_contact', null, `${sent} versendet, ${blocked} übersprungen`, req.ip);
  res.json({ success: true, data: { sent, blocked } });
}));

// ── Öffentlich: Selbstpflege ────────────────────────────────────────────────
async function loadLink(token) {
  const link = await db.get('SELECT * FROM crm_profile_links WHERE token = ?', [token]);
  if (!link) return { error: 'Link nicht gefunden' };
  if (link.status !== 'active') return { error: 'Dieser Link ist nicht mehr gültig.' };
  if (link.expires_at && new Date(link.expires_at).getTime() < Date.now()) {
    await db.run(`UPDATE crm_profile_links SET status = 'expired' WHERE id = ?`, [link.id]).catch(() => {});
    return { error: 'Dieser Link ist abgelaufen. Bitte fordern Sie einen neuen an.' };
  }
  return { link };
}

router.get('/profile/:token', wrap(async (req, res) => {
  const { link, error } = await loadLink(req.params.token);
  if (error) return res.status(404).json({ success: false, error });
  const contact = await db.get('SELECT * FROM crm_contacts WHERE id = ?', [link.contact_id]);
  if (!contact) return res.status(404).json({ success: false, error: 'Kontakt nicht gefunden' });
  await db.run(`UPDATE crm_profile_links SET last_opened_at = now() WHERE id = ?`, [link.id]).catch(() => {});

  const companies = await db.all(`
    SELECT c.name, cc.position FROM crm_company_contacts cc JOIN crm_companies c ON c.id = cc.company_id
    WHERE cc.contact_id = ? AND cc.ended_on IS NULL`, [link.contact_id]).catch(() => []);

  const intake = await db.get('SELECT * FROM succession_intake WHERE contact_id = ?', [link.contact_id]).catch(() => null);
  res.json({
    success: true,
    data: {
      profile: pickSelf(contact),
      companies,
      contact_status: contact.contact_status,
      consent_status: contact.consent_status,
      requires_approval: !!link.requires_approval,
      expires_at: link.expires_at,
      succession: intake ? parseIntake(intake) : null,
      is_successor: contact.buyer_type === 'successor',
    },
  });
}));

// Nachfolge-Fragebogen (login-frei) über den Pflege-Link speichern.
const INTAKE_TEXTS = ['plz_ort', 'branchenerfahrung', 'funktionale_erfahrung', 'fuehrungserfahrung',
  'budgetverantwortung', 'umsatz_band', 'mbi_szenario', 'eigenkapital', 'verfuegbarkeit', 'bemerkungen', 'succession_type'];
const INTAKE_ARRAYS = ['special_situations', 'ziel_laender', 'ziel_regionen', 'branchenfokus'];
function parseIntake(row) {
  if (!row) return null;
  const out = { ...row };
  for (const a of INTAKE_ARRAYS) out[a] = safeJson(row[a], []);
  return out;
}
router.put('/profile/:token/succession', wrap(async (req, res) => {
  const { link, error } = await loadLink(req.params.token);
  if (error) return res.status(404).json({ success: false, error });
  const b = req.body || {};
  const cols = ['contact_id']; const vals = [link.contact_id]; const ph = ['?'];
  const setParts = [];
  for (const f of INTAKE_TEXTS) if (b[f] !== undefined) { cols.push(f); vals.push(b[f] == null ? null : String(b[f]).slice(0, 4000)); ph.push('?'); setParts.push(`${f} = EXCLUDED.${f}`); }
  for (const f of INTAKE_ARRAYS) if (b[f] !== undefined) { cols.push(f); vals.push(JSON.stringify(Array.isArray(b[f]) ? b[f].map(String) : [])); ph.push('?'); setParts.push(`${f} = EXCLUDED.${f}`); }
  if (cols.length === 1) return res.status(400).json({ success: false, error: 'Keine Angaben übermittelt.' });
  cols.push('tenant_id'); vals.push(link.tenant_id || 1); ph.push('?');
  await db.run(
    `INSERT INTO succession_intake (${cols.join(', ')}) VALUES (${ph.join(', ')})
     ON CONFLICT (contact_id) DO UPDATE SET ${setParts.join(', ')}, updated_at = now()`, vals);
  // Kontakt als Nachfolge-Interessent markieren (überschreibt keinen echten Käufertyp).
  await db.run(`UPDATE crm_contacts SET buyer_type = 'successor', updated_at = now() WHERE id = ? AND (buyer_type IS NULL OR buyer_type = '' OR buyer_type = 'private')`, [link.contact_id]).catch(() => {});
  db.auditLog(null, 'SUCCESSION_INTAKE_SAVED', 'crm_contact', link.contact_id, 'Selbstpflege Nachfolge-Fragebogen', req.ip);
  res.json({ success: true, data: { message: 'Vielen Dank! Ihre Angaben zum Nachfolge-Profil wurden gespeichert.' } });
}));

router.put('/profile/:token', wrap(async (req, res) => {
  const { link, error } = await loadLink(req.params.token);
  if (error) return res.status(404).json({ success: false, error });
  const contact = await db.get('SELECT * FROM crm_contacts WHERE id = ?', [link.contact_id]);
  if (!contact) return res.status(404).json({ success: false, error: 'Kontakt nicht gefunden' });

  // Nur erlaubte Felder übernehmen: alles andere wird ignoriert
  const after = {};
  for (const f of SELF_FIELDS) if (req.body[f] !== undefined) after[f] = req.body[f] || null;
  for (const f of SELF_JSON_FIELDS) if (req.body[f] !== undefined) after[f] = Array.isArray(req.body[f]) ? req.body[f] : [];
  for (const f of SELF_NUM_FIELDS) if (req.body[f] !== undefined) after[f] = req.body[f] === '' || req.body[f] === null ? null : Number(req.body[f]);
  if (after.comm_preference && !['email', 'phone', 'none'].includes(after.comm_preference)) delete after.comm_preference;
  if (!Object.keys(after).length) return res.status(400).json({ success: false, error: 'Keine Änderungen übermittelt.' });

  const before = {};
  for (const f of Object.keys(after)) {
    before[f] = SELF_JSON_FIELDS.includes(f) ? safeJson(contact[f], []) : (contact[f] ?? null);
  }

  const pending = !!link.requires_approval;
  await db.insert(`
    INSERT INTO crm_profile_changes (tenant_id, contact_id, link_id, before_json, after_json, status, ip)
    VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [link.tenant_id || 1, contact.id, link.id, JSON.stringify(before), JSON.stringify(after),
     pending ? 'pending' : 'applied', req.ip]);

  if (!pending) {
    const sets = []; const params = [];
    for (const [f, v] of Object.entries(after)) {
      sets.push(`${f} = ?`);
      params.push(SELF_JSON_FIELDS.includes(f) ? JSON.stringify(v) : v);
    }
    sets.push('profile_updated_at = now()', 'updated_at = now()');
    params.push(contact.id);
    await db.run(`UPDATE crm_contacts SET ${sets.join(', ')} WHERE id = ?`, params);
  }
  await db.run(`UPDATE crm_profile_links SET last_saved_at = now() WHERE id = ?`, [link.id]).catch(() => {});
  db.auditLog(null, pending ? 'CRM_PROFILE_SELF_PENDING' : 'CRM_PROFILE_SELF_UPDATED', 'crm_contact', contact.id,
    `Selbstpflege: ${Object.keys(after).join(', ')}`, req.ip);

  res.json({
    success: true,
    data: {
      status: pending ? 'pending' : 'applied',
      message: pending
        ? 'Vielen Dank! Ihre Änderungen werden von uns geprüft und dann übernommen.'
        : 'Vielen Dank! Ihre Angaben wurden übernommen.',
    },
  });
}));

// Kommunikation einschränken / vollständig abmelden (DSGVO)
router.post('/profile/:token/unsubscribe', wrap(async (req, res) => {
  const { link, error } = await loadLink(req.params.token);
  if (error) return res.status(404).json({ success: false, error });
  const full = req.body.full === true;
  if (full) {
    await db.run(
      `UPDATE crm_contacts SET consent_status = 'opt_out', contact_status = 'do_not_contact', comm_preference = 'none', updated_at = now() WHERE id = ?`,
      [link.contact_id]);
    await db.run(`UPDATE crm_profile_links SET status = 'revoked' WHERE contact_id = ?`, [link.contact_id]).catch(() => {});
  } else {
    await db.run(`UPDATE crm_contacts SET comm_preference = 'none', updated_at = now() WHERE id = ?`, [link.contact_id]);
  }
  db.auditLog(null, full ? 'CRM_PROFILE_OPT_OUT' : 'CRM_PROFILE_COMM_LIMITED', 'crm_contact', link.contact_id, null, req.ip);
  res.json({
    success: true,
    data: {
      message: full
        ? 'Ihr Widerspruch wurde vermerkt. Wir werden Sie nicht mehr kontaktieren.'
        : 'Vermerkt: wir kontaktieren Sie vorerst nicht mehr per E-Mail.',
    },
  });
}));

// ── Intern: Freigabe-Workflow für Selbstpflege-Änderungen ───────────────────
router.get('/profile-changes', ...isStaff, wrap(async (req, res) => {
  const rows = await scoped(req, (t) => t.all(`
    SELECT pc.*, k.first_name, k.last_name, k.email
    FROM crm_profile_changes pc JOIN crm_contacts k ON k.id = pc.contact_id
    WHERE pc.status = 'pending' ORDER BY pc.created_at DESC LIMIT 100`)).catch(() => []);
  res.json({
    success: true,
    data: rows.map(r => ({ ...r, before: safeJson(r.before_json, {}), after: safeJson(r.after_json, {}) })),
  });
}));

router.post('/profile-changes/:id/:action', ...isStaff, wrap(async (req, res) => {
  const action = req.params.action === 'approve' ? 'applied' : req.params.action === 'reject' ? 'rejected' : null;
  if (!action) return res.status(400).json({ success: false, error: 'Ungültige Aktion' });
  const change = await scoped(req, (t) => t.get('SELECT * FROM crm_profile_changes WHERE id = ? AND status = ?', [req.params.id, 'pending']));
  if (!change) return res.status(404).json({ success: false, error: 'Änderung nicht gefunden' });

  if (action === 'applied') {
    const after = safeJson(change.after_json, {});
    const sets = []; const params = [];
    for (const [f, v] of Object.entries(after)) {
      if (![...SELF_FIELDS, ...SELF_JSON_FIELDS, ...SELF_NUM_FIELDS].includes(f)) continue;
      sets.push(`${f} = ?`);
      params.push(SELF_JSON_FIELDS.includes(f) ? JSON.stringify(v) : v);
    }
    if (sets.length) {
      sets.push('profile_updated_at = now()', 'updated_at = now()');
      params.push(change.contact_id);
      await scoped(req, (t) => t.run(`UPDATE crm_contacts SET ${sets.join(', ')} WHERE id = ?`, params));
    }
  }
  await scoped(req, (t) => t.run(
    `UPDATE crm_profile_changes SET status = ?, reviewed_by = ?, reviewed_at = now() WHERE id = ?`,
    [action, req.user.id, req.params.id]));
  db.auditLog(req.user.id, action === 'applied' ? 'CRM_PROFILE_CHANGE_APPROVED' : 'CRM_PROFILE_CHANGE_REJECTED',
    'crm_contact', change.contact_id, null, req.ip);
  res.json({ success: true, data: { status: action } });
}));

// ═══════════════════════════════════════════════════════════════════════════
// CRM III: Mandats-Kampagnen (Massenmailing) + Reminder
//
// Eine Kampagne ist eine Ansprache-Welle zu EINEM Mandat. Je Empfänger wird, 
// falls nötig: ein Einwilligungs-Token (Double-Opt-in) und ein Pflege-Link
// erzeugt; beides steckt in derselben, professionell aufgebauten Mail.
// Wer widersprochen hat, wird niemals angeschrieben.
// ═══════════════════════════════════════════════════════════════════════════
const campaigns = require('../utils/campaigns');

// Empfänger-Vorschau: wer bekommt die Mail: und wer nicht (mit Begründung)
router.post('/deals/:projectId/campaign/preview', ...isStaff, wrap(async (req, res) => {
  const ids = (req.body.contact_ids || []).slice(0, 200).map(Number).filter(Boolean);
  const { nichtFreigegebene, GRUND_NICHT_FREIGEGEBEN } = require('../utils/longlist');
  const gesperrt = await scoped(req, (t) => nichtFreigegebene(t, Number(req.params.projectId), ids));
  const rows = [];
  for (const cid of ids) {
    const k = await scoped(req, (t) => t.get('SELECT * FROM crm_contacts WHERE id = ?', [cid]));
    if (!k) continue;
    const name = [k.first_name, k.last_name].filter(Boolean).join(' ');
    let skip = null;
    if (gesperrt.has(cid)) skip = GRUND_NICHT_FREIGEGEBEN;
    else if (!k.email) skip = 'keine E-Mail-Adresse';
    else if (k.contact_status === 'do_not_contact' || k.consent_status === 'opt_out') skip = 'Widerspruch, wird nie angeschrieben';
    rows.push({
      id: cid, name, email: k.email, skip,
      needs_consent: k.consent_status !== 'opt_in',
    });
  }
  res.json({ success: true, data: { recipients: rows, send: rows.filter(r => !r.skip).length, skip: rows.filter(r => r.skip).length } });
}));

// Kampagne versenden
router.post('/deals/:projectId/campaign', ...isStaff, canSend, wrap(async (req, res) => {
  const projectId = Number(req.params.projectId);
  const project = await scoped(req, (t) => t.get('SELECT * FROM projects WHERE id = ?', [projectId]));
  if (!project) return res.status(404).json({ success: false, error: 'Mandat nicht gefunden' });

  const ids = (req.body.contact_ids || []).slice(0, 200).map(Number).filter(Boolean);
  if (!ids.length) return res.status(400).json({ success: false, error: 'Keine Empfänger ausgewählt' });

  const crypto = require('crypto');
  const { sendCampaignEmail } = require('../utils/email');
  const remind = req.body.reminders_enabled === false ? 0 : 1;
  const tenant = req.tenantId || 1;

  const campaignId = await scoped(req, (t) => t.insert(`
    INSERT INTO crm_campaigns (tenant_id, project_id, name, purpose, subject, intro, reminders_enabled, status, created_by, sent_at)
    VALUES (?, ?, ?, 'invite', ?, ?, ?, 'sent', ?, now())`,
    [tenant, projectId, req.body.name || `Ansprache ${project.codename}`,
     req.body.subject || null, req.body.intro || null, remind, req.user.id]));

  // v0.542: Wer in diesem Mandat noch auf Stufe 0 steht, ist vom Verkaeufer
  // nicht freigegeben. Eine Mail an ihn waere am Mandanten vorbei, und die
  // laesst sich nicht zurueckholen.
  const { nichtFreigegebene, GRUND_NICHT_FREIGEGEBEN } = require('../utils/longlist');
  const gesperrt = await scoped(req, (t) => nichtFreigegebene(t, projectId, ids));

  const sent = [], skipped = [];
  for (const cid of ids) {
    const k = await scoped(req, (t) => t.get('SELECT * FROM crm_contacts WHERE id = ?', [cid]));
    if (!k || !k.email) { skipped.push({ id: cid, reason: 'keine E-Mail' }); continue; }
    if (gesperrt.has(cid)) {
      skipped.push({ id: cid, email: k.email, reason: GRUND_NICHT_FREIGEGEBEN });
      await scoped(req, (t) => t.run(`
        INSERT INTO crm_campaign_recipients (tenant_id, campaign_id, contact_id, email, status, skip_reason)
        VALUES (?, ?, ?, ?, 'skipped', ?) ON CONFLICT (campaign_id, contact_id) DO NOTHING`,
        [tenant, campaignId, cid, k.email, GRUND_NICHT_FREIGEGEBEN])).catch(() => {});
      continue;
    }
    if (k.contact_status === 'do_not_contact' || k.consent_status === 'opt_out') {
      skipped.push({ id: cid, email: k.email, reason: 'Widerspruch' });
      await scoped(req, (t) => t.run(`
        INSERT INTO crm_campaign_recipients (tenant_id, campaign_id, contact_id, email, status, skip_reason)
        VALUES (?, ?, ?, ?, 'skipped', 'Widerspruch') ON CONFLICT (campaign_id, contact_id) DO NOTHING`,
        [tenant, campaignId, cid, k.email])).catch(() => {});
      continue;
    }

    const needsConsent = k.consent_status !== 'opt_in';

    // Einwilligungs-Token: bestehenden offenen Vorgang wiederverwenden, sonst neu
    let inviteId = null, inviteToken = null;
    if (needsConsent) {
      const open = await scoped(req, (t) => t.get(
        `SELECT id, token FROM crm_invitations WHERE contact_id = ? AND status IN ('invited','opened')
          AND (expires_at IS NULL OR expires_at > now()) ORDER BY id DESC LIMIT 1`, [cid]));
      if (open) { inviteId = open.id; inviteToken = open.token; }
      else {
        inviteToken = crypto.randomBytes(32).toString('hex');
        const expires = new Date(Date.now() + INVITE_DAYS * 24 * 3600 * 1000);
        inviteId = await scoped(req, (t) => t.insert(`
          INSERT INTO crm_invitations (tenant_id, contact_id, project_id, email, token, message, invited_by, expires_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [tenant, cid, projectId, k.email, inviteToken, req.body.intro || null, req.user.id, expires]));
      }
    }

    // Pflege-Link (Selbstpflege / Abmeldung): immer beilegen
    let profileId = null, profileToken = null;
    const activeLink = await scoped(req, (t) => t.get(
      `SELECT id, token FROM crm_profile_links WHERE contact_id = ? AND status = 'active'
        AND (expires_at IS NULL OR expires_at > now()) ORDER BY id DESC LIMIT 1`, [cid]));
    if (activeLink) { profileId = activeLink.id; profileToken = activeLink.token; }
    else {
      profileToken = crypto.randomBytes(32).toString('hex');
      const pExp = new Date(Date.now() + PROFILE_DAYS * 24 * 3600 * 1000);
      profileId = await scoped(req, (t) => t.insert(`
        INSERT INTO crm_profile_links (tenant_id, contact_id, token, requires_approval, created_by, expires_at)
        VALUES (?, ?, ?, 0, ?, ?)`, [tenant, cid, profileToken, req.user.id, pExp]));
    }

    sendCampaignEmail({ ...campaigns.buildInviteMail({
      contact: k, project, inviter: req.user,
      intro: req.body.intro, subject: req.body.subject,
      inviteToken, profileToken, needsConsent,
    }), meta: { type: 'campaign', templateKey: 'invite', contactId: cid, projectId, actorId: req.user.id, tenantId: tenant } }).catch(() => {});

    await scoped(req, (t) => t.run(`
      INSERT INTO crm_campaign_recipients (tenant_id, campaign_id, contact_id, email, invitation_id, profile_link_id, status, sent_at)
      VALUES (?, ?, ?, ?, ?, ?, 'sent', now())
      ON CONFLICT (campaign_id, contact_id) DO NOTHING`,
      [tenant, campaignId, cid, k.email, inviteId, profileId])).catch(() => {});

    // Funnel mitziehen: „angesprochen" ist mindestens Stufe 1
    await scoped(req, (t) => t.run(`
      UPDATE crm_deal_parties
         SET mails_sent = COALESCE(mails_sent,0) + 1,
             last_contact = CURRENT_DATE,
             first_contact = COALESCE(first_contact, CURRENT_DATE),
             funnel_stage = GREATEST(funnel_stage, 2),
             stage_changed_at = CASE WHEN funnel_stage < 2 THEN now() ELSE stage_changed_at END
       WHERE project_id = ? AND contact_id = ?`, [projectId, cid])).catch(() => {});

    sent.push({ id: cid, email: k.email });
  }

  db.auditLog(req.user.id, 'CRM_CAMPAIGN_SENT', 'project', projectId,
    `Kampagne #${campaignId} · ${sent.length} versendet · ${skipped.length} übersprungen · Reminder ${remind ? 'an' : 'aus'}`, req.ip);
  res.status(201).json({
    success: true,
    data: { campaign_id: campaignId, sent: sent.length, skipped: skipped.length, details: { sent, skipped } },
  });
}));

// ═══════════════════════════════════════════════════════════════════════════
// Newsletter / Rundmail über ALLE aktuellen Mandate (mandatsübergreifend).
//   audience 'consented' : nur eingewilligte Kontakte, CTA in den Marktplatz.
//   audience 'reconsent' : alle ohne Widerspruch, Bitte um Bestätigung des
//                          Zugangs (Double-Opt-in-Token je Kontakt).
// Widerspruch (opt_out / do_not_contact) wird immer ausgeschlossen.
// ═══════════════════════════════════════════════════════════════════════════
const newsletter = require('../utils/newsletter');

// Text + Betreff aus der (im Admin editierbaren) Vorlage, sonst Standardtext.
// Ist ein Fokus-Mandat gesetzt, wird die Fokus-Vorlage bevorzugt.
async function newsletterCopy(req, audience, featured) {
  const key = featured ? 'newsletter_cavendish' : (audience === 'reconsent' ? 'newsletter_reregister' : 'newsletter_mandate');
  const tpl = await scoped(req, (t) => t.get(`SELECT subject, body FROM mail_templates WHERE key = ? AND is_active = 1`, [key])).catch(() => null);
  let def = newsletter.DEFAULTS[audience] || newsletter.DEFAULTS.consented;
  if (featured) def = {
    subject: '[CapitalMatch] Neu: Seed-Beteiligung an einem Green-Hydrogen-Deep-Tech',
    intro: 'auf CapitalMatch ist ein neues Mandat live, das wir Ihnen besonders ans Herz legen: eine Seed-Beteiligung an einem '
      + 'deutschen Deep-Tech-Unternehmen für Grün-Wasserstoff. Die Technologie liefert bei gleichem Platz- und Gewichtsbedarf bis zu '
      + '260 Prozent mehr Leistung als der Marktführer, es liegen elf Absichtserklärungen von Systemintegratoren vor und ein '
      + 'Förderbescheid ist bewilligt. Seed I: 0,75 Mio. Euro bei 7,5 Mio. Euro Post-Money.\n\n'
      + 'Ebenfalls offen und einen Blick wert: zwei Nachfolge-Mandate im Mittelstand. Die anonymen Kurzprofile finden Sie unten.',
  };
  return { subject: (tpl && tpl.subject) || def.subject, intro: (tpl && tpl.body) || def.intro };
}

// Vorschau: Empfängerzahl (Senden vs. übersprungen) + gerenderte Beispielmail.
router.post('/newsletter/preview', ...isStaff, wrap(async (req, res) => {
  const audience = newsletter.AUDIENCES.includes(req.body.audience) ? req.body.audience : 'consented';
  const sinceDays = Number(req.body.since_days) > 0 ? Math.floor(Number(req.body.since_days)) : 0;
  const where = newsletter.recipientWhere(audience, sinceDays);
  const featured = req.body.featured ? String(req.body.featured) : '';
  const tease = (req.body.tease ? String(req.body.tease).split(',') : []).map((s) => s.trim()).filter(Boolean);
  const eligible = await scoped(req, (t) => t.get(`SELECT COUNT(*)::int AS n FROM crm_contacts WHERE ${where}`)).catch(() => ({ n: 0 }));
  const total = await scoped(req, (t) => t.get(`SELECT COUNT(*)::int AS n FROM crm_contacts`)).catch(() => ({ n: 0 }));
  const allM = await newsletter.activeMandates();
  const mandates = featured ? newsletter.orderMandates(allM, featured, tease) : allM;
  const { subject, intro } = await newsletterCopy(req, audience, featured);
  const sample = await scoped(req, (t) => t.get(`SELECT * FROM crm_contacts WHERE ${where} ORDER BY id LIMIT 1`)).catch(() => null);
  const mail = newsletter.buildNewsletterMail({
    contact: sample || { salutation: 'Herr', last_name: 'Mustermann', email: 'name@beispiel.de' },
    mandates, inviter: req.user, audience, subject, introText: intro,
    consentToken: 'VORSCHAU', profileToken: 'VORSCHAU',
  });
  const previewHtml = `<p style="margin:0 0 12px;">${mail.salutation}</p>${mail.bodyHtml}`;
  res.json({ success: true, data: {
    audience, subject: mail.subject, send: eligible.n, total: total.n, skip: Math.max(0, total.n - eligible.n),
    mandates: mandates.length, previewHtml,
  } });
}));

// Versand
router.post('/newsletter/send', ...isStaff, canSend, wrap(async (req, res) => {
  const audience = newsletter.AUDIENCES.includes(req.body.audience) ? req.body.audience : 'consented';
  const sinceDays = Number(req.body.since_days) > 0 ? Math.floor(Number(req.body.since_days)) : 0;
  const where = newsletter.recipientWhere(audience, sinceDays);
  const featured = req.body.featured ? String(req.body.featured) : '';
  const tease = (req.body.tease ? String(req.body.tease).split(',') : []).map((s) => s.trim()).filter(Boolean);
  const allM = await newsletter.activeMandates();
  const mandates = featured ? newsletter.orderMandates(allM, featured, tease) : allM;
  const { subject, intro } = await newsletterCopy(req, audience, featured);
  const tenant = req.tenantId || 1;

  const recips = await scoped(req, (t) => t.all(`SELECT * FROM crm_contacts WHERE ${where} ORDER BY id LIMIT 2000`)).catch(() => []);
  if (!recips.length) return res.status(400).json({ success: false, error: 'Keine passenden Empfänger.' });

  const crypto = require('crypto');
  const { sendCampaignEmail } = require('../utils/email');
  const campaignId = await scoped(req, (t) => t.insert(`
    INSERT INTO crm_campaigns (tenant_id, project_id, name, purpose, subject, reminders_enabled, status, created_by, sent_at)
    VALUES (?, NULL, ?, 'newsletter', ?, 0, 'sent', ?, now())`,
    [tenant, audience === 'reconsent' ? 'Newsletter Re-Registrierung' : 'Newsletter aktuelle Mandate', subject, req.user.id]));

  let sent = 0, skipped = 0;
  for (const k of recips) {
    if (!k.email || k.consent_status === 'opt_out' || k.contact_status === 'do_not_contact') { skipped++; continue; }

    // Re-Registrierung: Einwilligungs-Token je Kontakt (offenen wiederverwenden).
    let inviteId = null, consentToken = null;
    if (audience === 'reconsent' && k.consent_status !== 'opt_in') {
      const open = await scoped(req, (t) => t.get(
        `SELECT id, token FROM crm_invitations WHERE contact_id = ? AND status IN ('invited','opened')
          AND (expires_at IS NULL OR expires_at > now()) ORDER BY id DESC LIMIT 1`, [k.id])).catch(() => null);
      if (open) { inviteId = open.id; consentToken = open.token; }
      else {
        consentToken = crypto.randomBytes(32).toString('hex');
        const expires = new Date(Date.now() + INVITE_DAYS * 24 * 3600 * 1000);
        inviteId = await scoped(req, (t) => t.insert(`
          INSERT INTO crm_invitations (tenant_id, contact_id, email, token, invited_by, expires_at, purpose)
          VALUES (?, ?, ?, ?, ?, ?, 'default')`, [tenant, k.id, k.email, consentToken, req.user.id, expires])).catch(() => null);
      }
    }

    // Pflege-/Abmeldelink immer beilegen (aktiven wiederverwenden).
    let profileId = null, profileToken = null;
    const active = await scoped(req, (t) => t.get(
      `SELECT id, token FROM crm_profile_links WHERE contact_id = ? AND status = 'active'
        AND (expires_at IS NULL OR expires_at > now()) ORDER BY id DESC LIMIT 1`, [k.id])).catch(() => null);
    if (active) { profileId = active.id; profileToken = active.token; }
    else {
      profileToken = crypto.randomBytes(32).toString('hex');
      const pExp = new Date(Date.now() + PROFILE_DAYS * 24 * 3600 * 1000);
      profileId = await scoped(req, (t) => t.insert(`
        INSERT INTO crm_profile_links (tenant_id, contact_id, token, requires_approval, created_by, expires_at)
        VALUES (?, ?, ?, 0, ?, ?)`, [tenant, k.id, profileToken, req.user.id, pExp])).catch(() => null);
    }

    sendCampaignEmail({ ...newsletter.buildNewsletterMail({
      contact: k, mandates, inviter: req.user, audience, subject, introText: intro, consentToken, profileToken,
    }), meta: { type: 'campaign', templateKey: 'newsletter', contactId: k.id, actorId: req.user.id, tenantId: tenant } }).catch(() => {});

    await scoped(req, (t) => t.run(`
      INSERT INTO crm_campaign_recipients (tenant_id, campaign_id, contact_id, email, invitation_id, profile_link_id, status, sent_at)
      VALUES (?, ?, ?, ?, ?, ?, 'sent', now()) ON CONFLICT (campaign_id, contact_id) DO NOTHING`,
      [tenant, campaignId, k.id, k.email, inviteId, profileId])).catch(() => {});
    sent++;
  }

  db.auditLog(req.user.id, 'CRM_NEWSLETTER_SENT', 'campaign', campaignId,
    `Newsletter (${audience}) · ${sent} versendet · ${skipped} übersprungen`, req.ip);
  res.status(201).json({ success: true, data: { campaign_id: campaignId, sent, skipped } });
}));

// Kampagnen eines Mandats (mit Reaktionsquote)
router.get('/deals/:projectId/campaigns', ...isStaff, wrap(async (req, res) => {
  const rows = await scoped(req, (t) => t.all(`
    SELECT c.*,
           (SELECT COUNT(*)::int FROM crm_campaign_recipients r WHERE r.campaign_id = c.id) AS recipients,
           (SELECT COUNT(*)::int FROM crm_campaign_recipients r WHERE r.campaign_id = c.id AND r.status = 'responded') AS responded,
           (SELECT COUNT(*)::int FROM crm_campaign_recipients r WHERE r.campaign_id = c.id AND r.reminder_count > 0) AS reminded,
           (SELECT COUNT(*)::int FROM crm_campaign_recipients r WHERE r.campaign_id = c.id AND r.status = 'no_response') AS no_response,
           (SELECT COUNT(*)::int FROM crm_campaign_recipients r WHERE r.campaign_id = c.id AND r.status = 'skipped') AS skipped
    FROM crm_campaigns c
     WHERE c.project_id = ? ${req.query.archived === '1' ? 'AND c.archived_at IS NOT NULL' : 'AND c.archived_at IS NULL'}
     ORDER BY c.created_at DESC LIMIT 50`, [req.params.projectId]));
  const archived = await scoped(req, (t) => t.get(
    `SELECT COUNT(*)::int AS c FROM crm_campaigns WHERE project_id = ? AND archived_at IS NOT NULL`,
    [req.params.projectId])).catch(() => ({ c: 0 }));
  res.json({ success: true, data: { campaigns: rows, archived_count: archived?.c || 0, reminder_days: campaigns.REMINDER_DAYS } });
}));

// Wer hat auf ein Mailing reagiert? Empfängerliste mit Namen und Status.
router.get('/campaigns/:id/recipients', ...isStaff, wrap(async (req, res) => {
  const rows = await scoped(req, (t) => t.all(`
    SELECT r.status, r.reminder_count, r.responded_at, r.sent_at, r.skip_reason, r.email,
           k.id AS contact_id, k.salutation, k.title, k.first_name, k.last_name,
           (SELECT c.name FROM crm_company_contacts cc JOIN crm_companies c ON c.id = cc.company_id
             WHERE cc.contact_id = k.id AND cc.ended_on IS NULL LIMIT 1) AS company_name
    FROM crm_campaign_recipients r
    LEFT JOIN crm_contacts k ON k.id = r.contact_id
    WHERE r.campaign_id = ?
    ORDER BY (r.status = 'responded') DESC, r.reminder_count DESC, k.last_name NULLS LAST`, [req.params.id]));
  res.json({ success: true, data: { recipients: rows } });
}));

// Reminder-Automatik einer Kampagne an-/abschalten
router.put('/campaigns/:id', ...isStaff, wrap(async (req, res) => {
  // Abgeschlossene Mailings wandern ins Archiv und verlassen die aktive Liste
  if (req.body.archived !== undefined) {
    await scoped(req, (t) => t.run(
      `UPDATE crm_campaigns SET archived_at = ${req.body.archived ? 'now()' : 'NULL'} WHERE id = ?`,
      [req.params.id]));
    db.auditLog(req.user.id, 'CRM_CAMPAIGN_ARCHIVED', 'crm_campaign', req.params.id,
      req.body.archived ? 'archiviert' : 'aus dem Archiv geholt', req.ip);
    return res.json({ success: true, data: { archived: !!req.body.archived } });
  }
  await scoped(req, (t) => t.run(`UPDATE crm_campaigns SET reminders_enabled = ? WHERE id = ?`,
    [req.body.reminders_enabled ? 1 : 0, req.params.id]));
  db.auditLog(req.user.id, 'CRM_CAMPAIGN_UPDATED', 'crm_campaign', req.params.id,
    `Reminder ${req.body.reminders_enabled ? 'aktiviert' : 'deaktiviert'}`, req.ip);
  res.json({ success: true, data: { message: 'Kampagne aktualisiert' } });
}));

// Fällige Reminder sofort laufen lassen (sonst stündlich automatisch)
router.post('/campaigns/run-reminders', ...isStaff, wrap(async (req, res) => {
  const n = await campaigns.runReminders();
  res.json({ success: true, data: { sent: n } });
}));

// Projekt-Update manuell an die aktiven, eingewilligten Beteiligten senden
router.post('/deals/:projectId/update-mail', ...isStaff, canSend, wrap(async (req, res) => {
  const note = String(req.body.note || '').trim();
  if (note.length < 10) return res.status(400).json({ success: false, error: 'Bitte formulieren Sie die Aktualisierung (mind. 10 Zeichen).' });
  const r = await campaigns.notifyProjectChange(req.params.projectId, [], { actorId: req.user.id, note, force: true });
  res.json({ success: true, data: r });
}));

// Wer würde ein Projekt-Update erhalten?
router.get('/deals/:projectId/active-participants', ...isStaff, wrap(async (req, res) => {
  const rows = await campaigns.activeParticipants(req.params.projectId);
  res.json({ success: true, data: { participants: rows.map(r => ({ contact_id: r.contact_id, name: [r.first_name, r.last_name].filter(Boolean).join(' '), email: r.email })) } });
}));

// ═══════════════════════════════════════════════════════════════════════════
// Sprint 22: Prozess-Mailvorlagen
//
// Je Prozessschritt eine Vorlage (Wiederaufnahme, Erstansprache, NDA, IM,
// Gespräch, LOI, DD, Absage). Versand an einen einzelnen Kontakt oder an eine
// Auswahl. Vorlagen sind im Admin einsehbar und änderbar; der Text lässt sich
// zusätzlich pro Versand einmalig anpassen, ohne die Vorlage zu überschreiben.
// ═══════════════════════════════════════════════════════════════════════════
const mt = require('../utils/mailTemplates');

router.get('/templates', ...isStaff, wrap(async (req, res) => {
  const rows = await scoped(req, (t) => t.all(
    `SELECT * FROM mail_templates ORDER BY sort, name`));
  res.json({ success: true, data: { templates: rows, placeholders: mt.PLACEHOLDERS, stages: FUNNEL_STAGES } });
}));

router.post('/templates', ...isStaff, canTemplates, wrap(async (req, res) => {
  const { name, subject, body } = req.body;
  if (!name || !subject || !body) return res.status(400).json({ success: false, error: 'Name, Betreff und Text sind Pflicht.' });
  const key = 'custom_' + Date.now();
  const id = await scoped(req, (t) => t.insert(`
    INSERT INTO mail_templates (tenant_id, key, name, stage, subject, body, cta_label, cta_target, is_system, sort, updated_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 500, ?)`,
    [req.tenantId || 1, key, name, req.body.stage ?? null, subject, body,
     req.body.cta_label || null, mt.CTA_TARGETS.includes(req.body.cta_target) ? req.body.cta_target : 'project', req.user.id]));
  db.auditLog(req.user.id, 'TEMPLATE_CREATED', 'mail_template', id, name, req.ip);
  res.status(201).json({ success: true, data: { id, key } });
}));

router.put('/templates/:id', ...isStaff, canTemplates, wrap(async (req, res) => {
  const tpl = await scoped(req, (t) => t.get('SELECT * FROM mail_templates WHERE id = ?', [req.params.id]));
  if (!tpl) return res.status(404).json({ success: false, error: 'Vorlage nicht gefunden' });
  const target = mt.CTA_TARGETS.includes(req.body.cta_target) ? req.body.cta_target : tpl.cta_target;
  await scoped(req, (t) => t.run(`
    UPDATE mail_templates SET
      name = COALESCE(?, name), subject = COALESCE(?, subject), body = COALESCE(?, body),
      cta_label = ?, cta_target = ?, stage = ?, is_active = ?, updated_by = ?, updated_at = now()
    WHERE id = ?`,
    [req.body.name || null, req.body.subject || null, req.body.body || null,
     req.body.cta_label ?? tpl.cta_label, target,
     req.body.stage === undefined ? tpl.stage : req.body.stage,
     req.body.is_active === false ? 0 : 1, req.user.id, req.params.id]));
  db.auditLog(req.user.id, 'TEMPLATE_UPDATED', 'mail_template', req.params.id, tpl.name, req.ip);
  res.json({ success: true, data: { message: 'Vorlage gespeichert' } });
}));

router.delete('/templates/:id', ...isStaff, canTemplates, wrap(async (req, res) => {
  const tpl = await scoped(req, (t) => t.get('SELECT * FROM mail_templates WHERE id = ?', [req.params.id]));
  if (!tpl) return res.status(404).json({ success: false, error: 'Vorlage nicht gefunden' });
  if (tpl.is_system === 1) {
    return res.status(403).json({ success: false, error: 'Systemvorlagen können deaktiviert, aber nicht gelöscht werden.' });
  }
  await scoped(req, (t) => t.run('DELETE FROM mail_templates WHERE id = ?', [req.params.id]));
  db.auditLog(req.user.id, 'TEMPLATE_DELETED', 'mail_template', req.params.id, tpl.name, req.ip);
  res.json({ success: true, data: { message: 'Vorlage gelöscht' } });
}));

// Vorschau: exakt die Mail, die rausginge: mit echten Daten des ersten Empfängers
router.post('/templates/:id/preview', ...isStaff, wrap(async (req, res) => {
  const tpl = await scoped(req, (t) => t.get('SELECT * FROM mail_templates WHERE id = ?', [req.params.id]));
  if (!tpl) return res.status(404).json({ success: false, error: 'Vorlage nicht gefunden' });

  const contact = req.body.contact_id
    ? await scoped(req, (t) => t.get(`
        SELECT k.*, (SELECT c.name FROM crm_company_contacts cc JOIN crm_companies c ON c.id = cc.company_id
                      WHERE cc.contact_id = k.id AND cc.ended_on IS NULL LIMIT 1) AS company_name
        FROM crm_contacts k WHERE k.id = ?`, [req.body.contact_id]))
    : { salutation: 'Herr', last_name: 'Mustermann', first_name: 'Max', email: 'max@beispiel.de', company_name: 'Beispiel GmbH' };
  const project = req.body.project_id
    ? await scoped(req, (t) => t.get('SELECT * FROM projects WHERE id = ?', [req.body.project_id]))
    : { id: 0, codename: 'MANDAT', industry: 'Branche', region: 'Region', revenue_band: 'k. A.', ebitda_band: 'k. A.', deal_type: 'Nachfolge' };

  const mail = mt.buildFromTemplate({
    template: tpl, contact: contact || {}, project: project || {}, inviter: req.user,
    inviteToken: 'VORSCHAU', profileToken: 'VORSCHAU', frist: req.body.frist,
    warum: req.body.warum,
    overrideSubject: req.body.subject, overrideBody: req.body.body,
  });
  res.json({ success: true, data: { subject: mail.subject, body: mail.previewText, salutation: mail.salutation, cta: mail.ctaLabel, to: mail.to } });
}));

// Versand einer Vorlage an einen oder mehrere Kontakte eines Mandats
router.post('/deals/:projectId/send-template', ...isStaff, canSend, wrap(async (req, res) => {
  const projectId = Number(req.params.projectId);
  const project = await scoped(req, (t) => t.get('SELECT * FROM projects WHERE id = ?', [projectId]));
  if (!project) return res.status(404).json({ success: false, error: 'Mandat nicht gefunden' });

  const tpl = await scoped(req, (t) => t.get('SELECT * FROM mail_templates WHERE id = ?', [req.body.template_id]));
  if (!tpl) return res.status(404).json({ success: false, error: 'Vorlage nicht gefunden' });

  const ids = (req.body.contact_ids || []).slice(0, 200).map(Number).filter(Boolean);
  if (!ids.length) return res.status(400).json({ success: false, error: 'Keine Empfänger ausgewählt' });

  const crypto = require('crypto');
  const { sendCampaignEmail } = require('../utils/email');
  const tenant = req.tenantId || 1;
  const remind = req.body.reminders_enabled === true ? 1 : 0;   // bei Vorlagen standardmäßig AUS
  const advance = req.body.advance_stage === true;

  const campaignId = await scoped(req, (t) => t.insert(`
    INSERT INTO crm_campaigns (tenant_id, project_id, name, purpose, subject, intro, reminders_enabled, status, created_by, sent_at, template_key)
    VALUES (?, ?, ?, 'invite', ?, ?, ?, 'sent', ?, now(), ?)`,
    [tenant, projectId, `${tpl.name}: ${project.codename}`,
     req.body.subject || tpl.subject, req.body.body || null, remind, req.user.id, tpl.key]));

  // v0.542: dieselbe Sperre wie beim Mandats-Mailing. Eine Prozess-Mail an
  // jemanden, den der Verkaeufer nie freigegeben hat, waere derselbe Fehler.
  const { nichtFreigegebene, GRUND_NICHT_FREIGEGEBEN } = require('../utils/longlist');
  const gesperrt = await scoped(req, (t) => nichtFreigegebene(t, projectId, ids));

  const sent = [], skipped = [];
  for (const cid of ids) {
    const k = await scoped(req, (t) => t.get(`
      SELECT k.*, (SELECT c.name FROM crm_company_contacts cc JOIN crm_companies c ON c.id = cc.company_id
                    WHERE cc.contact_id = k.id AND cc.ended_on IS NULL LIMIT 1) AS company_name
      FROM crm_contacts k WHERE k.id = ?`, [cid]));
    if (!k || !k.email) { skipped.push({ id: cid, reason: 'keine E-Mail' }); continue; }
    if (gesperrt.has(cid)) {
      skipped.push({ id: cid, email: k.email, reason: GRUND_NICHT_FREIGEGEBEN });
      await scoped(req, (t) => t.run(`
        INSERT INTO crm_campaign_recipients (tenant_id, campaign_id, contact_id, email, status, skip_reason)
        VALUES (?, ?, ?, ?, 'skipped', ?) ON CONFLICT (campaign_id, contact_id) DO NOTHING`,
        [tenant, campaignId, cid, k.email, GRUND_NICHT_FREIGEGEBEN])).catch(() => {});
      continue;
    }
    if (k.contact_status === 'do_not_contact' || k.consent_status === 'opt_out') {
      skipped.push({ id: cid, email: k.email, reason: 'Widerspruch' });
      await scoped(req, (t) => t.run(`
        INSERT INTO crm_campaign_recipients (tenant_id, campaign_id, contact_id, email, status, skip_reason)
        VALUES (?, ?, ?, ?, 'skipped', 'Widerspruch') ON CONFLICT (campaign_id, contact_id) DO NOTHING`,
        [tenant, campaignId, cid, k.email])).catch(() => {});
      continue;
    }

    // Tokens nur erzeugen, wenn die Vorlage sie braucht
    let inviteId = null, inviteToken = null;
    if (tpl.cta_target === 'consent' && k.consent_status !== 'opt_in') {
      const open = await scoped(req, (t) => t.get(
        `SELECT id, token FROM crm_invitations WHERE contact_id = ? AND status IN ('invited','opened')
          AND (expires_at IS NULL OR expires_at > now()) ORDER BY id DESC LIMIT 1`, [cid]));
      if (open) { inviteId = open.id; inviteToken = open.token; }
      else {
        inviteToken = crypto.randomBytes(32).toString('hex');
        const expires = new Date(Date.now() + INVITE_DAYS * 24 * 3600 * 1000);
        inviteId = await scoped(req, (t) => t.insert(`
          INSERT INTO crm_invitations (tenant_id, contact_id, project_id, email, token, invited_by, expires_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`, [tenant, cid, projectId, k.email, inviteToken, req.user.id, expires]));
      }
    }
    let profileId = null, profileToken = null;
    if (tpl.cta_target === 'profile') {
      const active = await scoped(req, (t) => t.get(
        `SELECT id, token FROM crm_profile_links WHERE contact_id = ? AND status = 'active'
          AND (expires_at IS NULL OR expires_at > now()) ORDER BY id DESC LIMIT 1`, [cid]));
      if (active) { profileId = active.id; profileToken = active.token; }
      else {
        profileToken = crypto.randomBytes(32).toString('hex');
        const pExp = new Date(Date.now() + PROFILE_DAYS * 24 * 3600 * 1000);
        profileId = await scoped(req, (t) => t.insert(`
          INSERT INTO crm_profile_links (tenant_id, contact_id, token, requires_approval, created_by, expires_at)
          VALUES (?, ?, ?, 0, ?, ?)`, [tenant, cid, profileToken, req.user.id, pExp]));
      }
    }

    // Mailmerge: individuelle Begründung je Empfänger für {{warum}}
    const warum = (req.body.reasons && (req.body.reasons[cid] || req.body.reasons[String(cid)])) || '';

    const mail = mt.buildFromTemplate({
      template: tpl, contact: k, project, inviter: req.user,
      inviteToken, profileToken, frist: req.body.frist, warum,
      overrideSubject: req.body.subject, overrideBody: req.body.body,
      withFacts: req.body.with_facts !== false,
    });
    sendCampaignEmail({ ...mail, meta: { type: 'campaign', templateKey: tpl.key, contactId: cid, projectId, actorId: req.user.id, tenantId: tenant } }).catch(() => {});

    // Prozess-Mail in den Konversations-Thread schreiben (Zwei-Wege-Ansicht).
    {
      const plain = (req.body.body ? String(req.body.body) : String(mail.bodyHtml || '').replace(/<[^>]+>/g, ' '))
        .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
      await scoped(req, (t) => t.run(`
        INSERT INTO crm_messages (tenant_id, contact_id, project_id, direction, from_email, to_email, subject, body, source, created_by, sent_at)
        VALUES (?, ?, ?, 'out', ?, ?, ?, ?, 'campaign', ?, now())`,
        [tenant, cid, projectId, req.user.email, k.email, String(mail.subject || tpl.subject || '').slice(0, 300), plain.slice(0, 8000), req.user.id])).catch(() => {});
    }

    await scoped(req, (t) => t.run(`
      INSERT INTO crm_campaign_recipients (tenant_id, campaign_id, contact_id, email, invitation_id, profile_link_id, status, sent_at)
      VALUES (?, ?, ?, ?, ?, ?, 'sent', now())
      ON CONFLICT (campaign_id, contact_id) DO NOTHING`,
      [tenant, campaignId, cid, k.email, inviteId, profileId])).catch(() => {});

    // Funnel nachziehen: mindestens „Angesprochen" (Stufe 2 seit v0.296);
    // auf Wunsch auf die in der Vorlage hinterlegte Stufe.
    const STAGE_APPROACHED = 2;
    const target = advance && Number.isInteger(tpl.stage) ? Math.max(STAGE_APPROACHED, tpl.stage) : STAGE_APPROACHED;
    await scoped(req, (t) => t.run(`
      UPDATE crm_deal_parties
         SET mails_sent = COALESCE(mails_sent,0) + 1,
             last_contact = CURRENT_DATE,
             first_contact = COALESCE(first_contact, CURRENT_DATE),
             funnel_stage = GREATEST(funnel_stage, ?),
             stage_changed_at = CASE WHEN funnel_stage < ? THEN now() ELSE stage_changed_at END
       WHERE project_id = ? AND contact_id = ?`, [target, target, projectId, cid])).catch(() => {});

    sent.push({ id: cid, email: k.email });
  }

  db.auditLog(req.user.id, 'CRM_TEMPLATE_SENT', 'project', projectId,
    `Vorlage „${tpl.name}" · ${sent.length} versendet · ${skipped.length} übersprungen`, req.ip);
  res.status(201).json({ success: true, data: { campaign_id: campaignId, sent: sent.length, skipped: skipped.length, details: { sent, skipped } } });
}));

// ═══════════════════════════════════════════════════════════════════════════
// Sprint 23: Posteingang (eingehende Antworten) & Wiedervorlagen
// ═══════════════════════════════════════════════════════════════════════════
const inbound = require('../utils/inbound');

// Eingegangene Antwort manuell erfassen (funktioniert ohne Provider-Konfiguration)
router.post('/contacts/:id/messages', ...isStaff, wrap(async (req, res) => {
  const contact = await scoped(req, (t) => t.get('SELECT * FROM crm_contacts WHERE id = ?', [req.params.id]));
  if (!contact) return res.status(404).json({ success: false, error: 'Kontakt nicht gefunden' });
  const body = String(req.body.body || '').trim();
  if (!body) return res.status(400).json({ success: false, error: 'Bitte den Text der Antwort einfügen.' });

  const r = await inbound.ingestReply({
    from: contact.email, to: req.user.email, subject: req.body.subject || '', body,
    source: 'manual', contactId: contact.id, projectId: req.body.project_id || null, actorId: req.user.id,
  });
  res.status(201).json({ success: true, data: r });
}));

// Nachrichten eines Kontakts
router.get('/contacts/:id/messages', ...isStaff, wrap(async (req, res) => {
  const rows = await scoped(req, (t) => t.all(`
    SELECT m.*, p.codename FROM crm_messages m LEFT JOIN projects p ON p.id = m.project_id
    WHERE m.contact_id = ? ORDER BY COALESCE(m.sent_at, m.created_at) DESC LIMIT 50`, [req.params.id]));
  res.json({ success: true, data: { messages: rows } });
}));

// ── Wiedervorlagen ──────────────────────────────────────────────────────────
router.get('/tasks', ...isStaff, wrap(async (req, res) => {
  const status = req.query.status === 'done' ? 'done' : 'open';
  const rows = await scoped(req, (t) => t.all(`
    SELECT t.*, p.codename,
           k.first_name, k.last_name, k.email,
           u.first_name AS assignee_first, u.last_name AS assignee_last
    FROM crm_tasks t
    LEFT JOIN projects p ON p.id = t.project_id
    LEFT JOIN crm_contacts k ON k.id = t.contact_id
    LEFT JOIN users u ON u.id = t.assignee_id
    WHERE t.status = ?
    ORDER BY t.due_on NULLS LAST, t.id DESC LIMIT 300`, [status]));
  const today = new Date().toISOString().slice(0, 10);
  const list = rows.map(t => ({
    ...t,
    overdue: t.status === 'open' && t.due_on && String(t.due_on).slice(0, 10) < today,
    due_today: t.status === 'open' && t.due_on && String(t.due_on).slice(0, 10) === today,
  }));
  res.json({
    success: true,
    data: {
      tasks: list,
      counts: {
        open: list.filter(t => t.status === 'open').length,
        overdue: list.filter(t => t.overdue).length,
        today: list.filter(t => t.due_today).length,
      },
    },
  });
}));

router.post('/tasks', ...isStaff, wrap(async (req, res) => {
  const title = String(req.body.title || '').trim();
  if (!title) return res.status(400).json({ success: false, error: 'Titel fehlt' });
  const id = await scoped(req, (t) => t.insert(`
    INSERT INTO crm_tasks (tenant_id, title, notes, due_on, contact_id, project_id, assignee_id, source, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [req.tenantId || 1, title, req.body.notes || null, req.body.due_on || null,
     req.body.contact_id || null, req.body.project_id || null,
     req.body.assignee_id || req.user.id, req.body.source || 'manual', req.user.id]));
  db.auditLog(req.user.id, 'TASK_CREATED', 'crm_task', id, title, req.ip);
  res.status(201).json({ success: true, data: { id } });
}));

router.put('/tasks/:id', ...isStaff, wrap(async (req, res) => {
  const t0 = await scoped(req, (t) => t.get('SELECT * FROM crm_tasks WHERE id = ?', [req.params.id]));
  if (!t0) return res.status(404).json({ success: false, error: 'Aufgabe nicht gefunden' });
  const done = req.body.status === 'done';
  await scoped(req, (t) => t.run(`
    UPDATE crm_tasks SET
      title = COALESCE(?, title), notes = COALESCE(?, notes), due_on = COALESCE(?, due_on),
      status = COALESCE(?, status), done_at = ?
    WHERE id = ?`,
    [req.body.title || null, req.body.notes || null, req.body.due_on || null,
     req.body.status || null, done ? new Date() : null, req.params.id]));
  res.json({ success: true, data: { message: done ? 'Erledigt' : 'Aufgabe aktualisiert' } });
}));

router.delete('/tasks/:id', ...isStaff, wrap(async (req, res) => {
  await scoped(req, (t) => t.run('DELETE FROM crm_tasks WHERE id = ?', [req.params.id]));
  res.json({ success: true, data: { message: 'Aufgabe gelöscht' } });
}));

// Plattform-Nutzer → CRM-Kontakt: vorhandenen finden oder anlegen (und verknüpfen).
// Damit lässt sich aus der Nutzerliste heraus direkt die 360°-Ansicht öffnen.
// Die zweite, abgesicherte Fassung dieser Route steht weiter unten. Hier
// stand bis v0.473 eine erste, die nur `isStaff` verlangte. Express nimmt
// die erste Registrierung, also galt die ungeschuetzte, und die geprueefte
// war toter Code.

// ═══════════════════════════════════════════════════════════════════════════
// Sprint 13: DSGVO: Auskunft (Art. 15) und Vergessenwerden (Art. 17)
// ═══════════════════════════════════════════════════════════════════════════

// Vollständige Datenauskunft zu einem Kontakt, alles, was wir über ihn haben.
router.get('/contacts/:id/export', ...isStaff, requirePermission('crm.export'), wrap(async (req, res) => {
  const id = req.params.id;
  const contact = await scoped(req, (t) => t.get('SELECT * FROM crm_contacts WHERE id = ?', [id]));
  if (!contact) return res.status(404).json({ success: false, error: 'Kontakt nicht gefunden' });

  const q = (sql) => scoped(req, (t) => t.all(sql, [id])).catch(() => []);
  const data = {
    exported_at: new Date().toISOString(),
    exported_by: req.user.email,
    hinweis: 'Datenauskunft nach Art. 15 DSGVO: alle zu dieser Person gespeicherten Daten.',
    stammdaten: contact,
    unternehmen: await q('SELECT * FROM crm_company_contacts WHERE contact_id = ?'),
    mandate: await q('SELECT * FROM crm_deal_parties WHERE contact_id = ?'),
    einladungen: await q('SELECT * FROM crm_invitations WHERE contact_id = ?'),
    mailings: await q('SELECT * FROM crm_campaign_recipients WHERE contact_id = ?'),
    versendete_mails: await q('SELECT id, to_email, subject, mail_type, created_at FROM email_log WHERE contact_id = ?'),
    nachrichten: await q('SELECT * FROM crm_messages WHERE contact_id = ?'),
    pflege_links: await q('SELECT id, status, created_at, last_opened_at, last_saved_at FROM crm_profile_links WHERE contact_id = ?'),
    selbstpflege_aenderungen: await q('SELECT * FROM crm_profile_changes WHERE contact_id = ?'),
    wiedervorlagen: await q('SELECT * FROM crm_tasks WHERE contact_id = ?'),
  };
  db.auditLog(req.user.id, 'CRM_CONTACT_EXPORT', 'crm_contact', id, contact.email, req.ip);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="Datenauskunft_Kontakt_${id}.json"`);
  res.send(JSON.stringify(data, null, 2));
}));

// Recht auf Vergessenwerden: personenbezogene Daten löschen, Nachweis behalten.
// Bewusst KEIN harter DELETE: die Tatsache der Löschung und der Prozessverlauf
// bleiben belegbar (berechtigtes Interesse, Rechenschaftspflicht Art. 5 Abs. 2).
router.post('/contacts/:id/anonymize', ...isStaff, requirePermission('crm.delete'), wrap(async (req, res) => {
  const id = req.params.id;
  const contact = await scoped(req, (t) => t.get('SELECT * FROM crm_contacts WHERE id = ?', [id]));
  if (!contact) return res.status(404).json({ success: false, error: 'Kontakt nicht gefunden' });
  if (contact.anonymized_at) return res.status(409).json({ success: false, error: 'Dieser Kontakt ist bereits anonymisiert.' });

  await scoped(req, (t) => t.run(`
    UPDATE crm_contacts SET
      salutation = NULL, title = NULL, first_name = NULL, last_name = 'Gelöschter Kontakt',
      email = NULL, phone = NULL, mobile = NULL, linkedin_url = NULL, location = NULL,
      responsibility = NULL, notes = NULL, tags_json = '[]',
      focus_industries = '[]', focus_regions = '[]', investment_focus = NULL,
      consent_status = 'opt_out', contact_status = 'do_not_contact',
      anonymized_at = now(), anonymized_by = ?, updated_at = now()
    WHERE id = ?`, [req.user.id, id]));

  // Offene Zugänge entwerten, Inhalte der Nachrichten löschen (Metadaten bleiben)
  await scoped(req, (t) => t.run(`UPDATE crm_profile_links SET status = 'revoked' WHERE contact_id = ?`, [id])).catch(() => {});
  await scoped(req, (t) => t.run(`UPDATE crm_invitations SET status = 'revoked' WHERE contact_id = ? AND status IN ('invited','opened')`, [id])).catch(() => {});
  await scoped(req, (t) => t.run(`UPDATE crm_messages SET body = '[gelöscht]', from_email = NULL, to_email = NULL WHERE contact_id = ?`, [id])).catch(() => {});
  await scoped(req, (t) => t.run(`UPDATE email_log SET body_html = NULL, to_email = '[gelöscht]' WHERE contact_id = ?`, [id])).catch(() => {});

  db.auditLog(req.user.id, 'CRM_CONTACT_ANONYMIZED', 'crm_contact', id,
    `${contact.email || 'ohne E-Mail'} · auf Wunsch gelöscht (Art. 17 DSGVO)`, req.ip);
  res.json({ success: true, data: { message: 'Kontakt anonymisiert. Die Prozesshistorie bleibt als Nachweis erhalten.' } });
}));

// Kennzahlen fürs Dashboard ─────────────────────────────────────────────────
router.get('/stats', ...isStaff, wrap(async (req, res) => {
  const c = await scoped(req, (t) => t.get('SELECT COUNT(*)::int AS n FROM crm_companies'));
  const k = await scoped(req, (t) => t.get(`
    SELECT COUNT(*)::int AS n,
           COUNT(*) FILTER (WHERE is_decision_maker = 1)::int AS decision_makers,
           COUNT(*) FILTER (WHERE consent_status = 'opt_in')::int AS opt_in,
           COUNT(*) FILTER (WHERE contact_status = 'do_not_contact')::int AS blocked
    FROM crm_contacts`));
  res.json({ success: true, data: { companies: c.n, contacts: k.n, decision_makers: k.decision_makers, opt_in: k.opt_in, blocked: k.blocked } });
}));

// ── Abgleich CRM-Kontakte ↔ registrierte Nutzer ─────────────────────────────
// Zeigt die Abweichler beider Seiten: registrierte Nutzer ohne CRM-Kontakt und
// Kontakte mit Einwilligung ohne (verknüpftes) Nutzerkonto. So wird sichtbar,
// warum die Zahlen „Einwilligung" (Kontakte) und „Registrierte Nutzer" abweichen.
const NON_STAFF = `role NOT IN ('super_admin','advisor')`;
router.get('/reconcile-accounts', ...isStaff, wrap(async (req, res) => {
  const usersTotal = await db.get(`SELECT COUNT(*)::int n FROM users WHERE ${NON_STAFF}`).catch(() => ({ n: 0 }));
  const optInTotal = await db.get(`SELECT COUNT(*)::int n FROM crm_contacts WHERE consent_status = 'opt_in'`).catch(() => ({ n: 0 }));

  // Nutzer ohne CRM-Kontakt (weder verknüpft noch per E-Mail auffindbar).
  const usersWithoutContact = await db.all(`
    SELECT u.id, u.email, u.first_name, u.last_name, u.company, u.role, u.created_at
    FROM users u
    WHERE ${NON_STAFF}
      AND NOT EXISTS (SELECT 1 FROM crm_contacts k WHERE k.user_id = u.id OR lower(k.email) = lower(u.email))
    ORDER BY u.last_name, u.first_name`).catch(() => []);

  // Einwilligungs-Kontakte ohne passendes Nutzerkonto (haben zugestimmt, aber nie registriert).
  const contactsWithoutAccount = await db.all(`
    SELECT k.id, k.email, k.first_name, k.last_name, k.company, k.buyer_type
    FROM crm_contacts k
    WHERE k.consent_status = 'opt_in' AND k.user_id IS NULL AND k.email IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM users u WHERE lower(u.email) = lower(k.email))
    ORDER BY k.last_name, k.first_name`).catch(() => []);

  // Kontakte, zu denen ein Konto existiert, die aber noch nicht verknüpft sind (heilbar).
  // Zur Ansicht das passende Konto mitgeben (Name, E-Mail, Rolle) plus Eindeutigkeit.
  const unlinkedMatchable = await db.all(`
    SELECT k.id, k.email, k.first_name, k.last_name,
           (SELECT u.id FROM users u WHERE lower(u.email) = lower(k.email) ORDER BY u.id LIMIT 1) AS account_id,
           (SELECT trim(coalesce(u.first_name,'') || ' ' || coalesce(u.last_name,'')) FROM users u WHERE lower(u.email) = lower(k.email) ORDER BY u.id LIMIT 1) AS account_name,
           (SELECT u.role FROM users u WHERE lower(u.email) = lower(k.email) ORDER BY u.id LIMIT 1) AS account_role,
           (SELECT COUNT(*)::int FROM users u WHERE lower(u.email) = lower(k.email)) AS account_count
    FROM crm_contacts k
    WHERE k.user_id IS NULL AND k.email IS NOT NULL
      AND EXISTS (SELECT 1 FROM users u WHERE lower(u.email) = lower(k.email))
    ORDER BY k.last_name, k.first_name`).catch(() => []);

  res.json({ success: true, data: {
    users_total: usersTotal.n, opt_in_total: optInTotal.n,
    users_without_contact: usersWithoutContact,
    contacts_without_account: contactsWithoutAccount,
    unlinked_matchable: unlinkedMatchable,
  } });
}));

// Vorhandene Konten per eindeutiger E-Mail mit ihren Kontakten verknüpfen.
router.post('/reconcile-accounts/link', ...isStaff, canWrite, wrap(async (req, res) => {
  const before = await db.get(`
    SELECT COUNT(*)::int n FROM crm_contacts k
    WHERE k.user_id IS NULL AND k.email IS NOT NULL
      AND (SELECT COUNT(*) FROM users u WHERE lower(u.email) = lower(k.email)) = 1`).catch(() => ({ n: 0 }));
  await db.run(`
    UPDATE crm_contacts k SET user_id = u.id, updated_at = now()
    FROM users u
    WHERE k.user_id IS NULL AND lower(k.email) = lower(u.email)
      AND (SELECT COUNT(*) FROM users u2 WHERE lower(u2.email) = lower(k.email)) = 1`).catch(() => {});
  db.auditLog(req.user.id, 'CRM_ACCOUNTS_LINKED', 'crm_contact', null, `${before.n} Kontakte mit Konto verknüpft`, req.ip);
  res.json({ success: true, data: { linked: before.n } });
}));

// Einen einzelnen Kontakt mit seinem (eindeutigen) Konto verknüpfen.
router.post('/reconcile-accounts/link/:contactId', ...isStaff, canWrite, wrap(async (req, res) => {
  const k = await db.get('SELECT id, email, user_id FROM crm_contacts WHERE id = ?', [req.params.contactId]);
  if (!k) return res.status(404).json({ success: false, error: 'Kontakt nicht gefunden' });
  if (k.user_id) return res.json({ success: true, data: { linked: false, reason: 'bereits verknüpft' } });
  const accs = await db.all('SELECT id FROM users WHERE lower(email) = lower(?)', [k.email || '']);
  if (accs.length !== 1) return res.status(409).json({ success: false, error: accs.length === 0 ? 'Kein passendes Konto' : 'Mehrere Konten mit dieser E-Mail, bitte im Kontakt manuell zuordnen' });
  await db.run('UPDATE crm_contacts SET user_id = ?, updated_at = now() WHERE id = ?', [accs[0].id, k.id]);
  db.auditLog(req.user.id, 'CRM_ACCOUNT_LINKED', 'crm_contact', k.id, k.email, req.ip);
  res.json({ success: true, data: { linked: true } });
}));

// Aus einem registrierten Nutzer einen CRM-Kontakt anlegen (idempotent, verknüpft).
// ── Nutzerkonten, zu denen es keinen Kontakt gibt (v0.499) ─────────────────
//
// Anlass, woertlich: „wenn ich ihm im CRM Suche finde ich ihn nicht? Wie kann
// das sein?"
//
// So: Wer sich selbst registriert, wird ein Nutzerkonto, kein CRM-Kontakt.
// Beides sind getrennte Welten, und das ist richtig so, denn ein Kontakt im
// CRM traegt Einwilligung, Herkunft und Ansprachehistorie. Nur merkte man es
// erst, wenn man jemanden suchte und nicht fand.
//
// Diese Route nennt die Konten, die noch keinen Kontakt haben. Sie legt nichts
// an: Uebernommen wird einzeln und auf Klick, ueber /contacts/from-user/:id.
// Das bleibt so, weil niemand ungefragt in einem Verteiler landen soll.
router.get('/konten-ohne-kontakt', ...isStaff, wrap(async (req, res) => {
  const { q } = req.query;
  const where = [NON_STAFF, 'u.id NOT IN (SELECT user_id FROM crm_contacts WHERE user_id IS NOT NULL)',
    'lower(u.email) NOT IN (SELECT lower(email) FROM crm_contacts WHERE email IS NOT NULL)'];
  const params = [];
  if (q) {
    const b = suchBedingung(q, ['u.last_name', 'u.first_name', 'u.email', 'u.company']);
    if (b) { where.push(`(${b.bedingung})`); params.push(...b.werte); }
  }
  const rows = await scoped(req, (t) => t.all(`
    SELECT u.id, u.first_name, u.last_name, u.email, u.company, u.role, u.buyer_type, u.created_at
      FROM users u
     WHERE ${where.join(' AND ')}
     ORDER BY u.created_at DESC
     LIMIT 50`, params));
  res.json({ success: true, data: rows });
}));

router.post('/contacts/from-user/:userId', ...isStaff, canWrite, wrap(async (req, res) => {
  const u = await db.get(`SELECT * FROM users WHERE id = ? AND ${NON_STAFF}`, [req.params.userId]);
  if (!u) return res.status(404).json({ success: false, error: 'Nutzer nicht gefunden' });
  const dup = await db.get(`SELECT id FROM crm_contacts WHERE user_id = ? OR lower(email) = lower(?) LIMIT 1`, [u.id, u.email || '']);
  if (dup) return res.json({ success: true, data: { id: dup.id, created: false } });
  // v0.499: Hier stand eine Spalte „company", die es in crm_contacts nicht
  // gibt. Die Uebernahme scheiterte damit immer mit einem Fehler 500, und in
  // der Nutzerliste sah es aus, als sei der Name schlicht nicht anklickbar.
  // Das Unternehmen gehoert nicht an den Kontakt, sondern als Verknuepfung an
  // ein Unternehmen; genau so wird es jetzt gemacht.
  const id = await db.insert(`
    INSERT INTO crm_contacts (tenant_id, first_name, last_name, email, buyer_type,
                              consent_status, consent_at, contact_status, user_id, lead_source, created_by)
    VALUES (?, ?, ?, ?, ?, 'opt_in', now(), 'active', ?, 'account', ?)`,
    [u.tenant_id || 1, u.first_name || '', (u.last_name && u.last_name.trim()) || u.email || 'Kontakt',
     (u.email || '').toLowerCase(), u.buyer_type || null, u.id, req.user.id]);

  // Unternehmen aus dem Konto uebernehmen: vorhandenes suchen, sonst anlegen,
  // dann verknuepfen. Scheitert das, bleibt der Kontakt trotzdem bestehen.
  const firma = (u.company || '').trim();
  if (firma) {
    try {
      let c = await db.get('SELECT id FROM crm_companies WHERE lower(name) = lower(?) LIMIT 1', [firma]);
      if (!c) {
        const neu = await db.insert(
          'INSERT INTO crm_companies (tenant_id, name, created_by) VALUES (?, ?, ?)',
          [u.tenant_id || 1, firma, req.user.id]);
        c = { id: neu };
      }
      await db.run(
        `INSERT INTO crm_company_contacts (tenant_id, company_id, contact_id, position, is_primary)
         VALUES (?, ?, ?, ?, 1)`,
        [u.tenant_id || 1, c.id, id, u.position || null]);
    } catch (e) { console.warn('[crm] Unternehmen zum Konto nicht verknuepft:', e.message); }
  }

  db.auditLog(req.user.id, 'CRM_CONTACT_FROM_USER', 'crm_contact', id, u.email, req.ip);
  res.json({ success: true, data: { id, created: true } });
}));

module.exports = router;
