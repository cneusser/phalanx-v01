// ─────────────────────────────────────────────────────────────────────────────
// Phalanx-OS-Datenpool-Anbindung (Lesen: Sync, Schreiben: Rückmeldung).
//
// Trennung wie beim LinkedIn-Import: die reine Zuordnungs- und Abbildungslogik
// (testbar, ohne Datenbank und ohne Netz) steht hier als Funktionen; die DB- und
// HTTP-Anbindung wird als „deps" (client, store) hineingereicht. Der Produktions-
// pfad baut client und store aus ENV und Datenbank, die Tests aus Attrappen.
//
// Wichtige Regeln (UWG § 7, Vorgabe des Auftrags):
//   • Adressen ohne Werbeeinwilligung wandern in pool_email, NIE in email. Da alle
//     Massenversände `email IS NOT NULL` verlangen, sind sie damit automatisch aus
//     Newsletter und Kampagnen ausgeschlossen. Einzelkorrespondenz bleibt möglich.
//   • consent_status neu angelegter Kontakte bleibt 'unknown'.
//   • Der Sync legt KEINE Funnel-Einträge an Mandaten an (der store bietet dafür
//     bewusst keine Methode).
// ─────────────────────────────────────────────────────────────────────────────

const db = require('../db/database');
const li = require('../utils/linkedinImport');

// ── ENV / Konfiguration ──────────────────────────────────────────────────────
const DEFAULT_TAGS = ['LI:Investor/Kapital', 'LI:Unternehmer/GF', 'LI:StB/WP/RA/Insolvenz'];

// Adresse der Phalanx-OS-Instanz. Kein Geheimnis, daher als Standard hinterlegt.
// PHALANX_OS_BASE_URL sticht den Standard, sobald die Variable einen Wert hat.
const STANDARD_BASE_URL = 'https://phalanx-os-production.up.railway.app';

function config() {
  return {
    baseUrl: (process.env.PHALANX_OS_BASE_URL || STANDARD_BASE_URL).replace(/\/+$/, ''),
    clientId: process.env.PHALANX_OS_CLIENT_ID || '',
    clientSecret: process.env.PHALANX_OS_CLIENT_SECRET || '',
    tags: (process.env.PHALANX_SYNC_TAGS
      ? String(process.env.PHALANX_SYNC_TAGS).split(',').map((s) => s.trim()).filter(Boolean)
      : DEFAULT_TAGS),
    intervalMin: process.env.PHALANX_SYNC_INTERVALL_MIN != null
      ? Number(process.env.PHALANX_SYNC_INTERVALL_MIN) : 30,
  };
}
function isConfigured() {
  const c = config();
  return !!(c.baseUrl && c.clientId && c.clientSecret);
}

// ── Segment-Heuristik → plattform-gültiger buyer_type ────────────────────────
// Hinweis: Der Auftrag nannte 'investor_generisch' und 'bank'. Die Plattform
// kennt diese Werte nicht (gültig: strategic, financial, business_angel,
// venture_capital, family_office, successor, private, advisor_mandate). Daher
// generischer Investor → leer (wie investor_generisch → null beim Listen-Import),
// Bank/Finanzierer → financial. Das Rohsegment bleibt als Tag erhalten.
function segmentBuyerType(segmentTag) {
  const t = String(segmentTag || '');
  if (/Investor\/Kapital/i.test(t)) return null;
  if (/Bank\/Finanzierer/i.test(t)) return 'financial';
  if (/StB\/WP\/RA/i.test(t)) return 'advisor_mandate';
  return null; // Unternehmer/GF und Sonstige: leer
}
function segmentShort(segmentTag) {
  const t = String(segmentTag || '');
  if (/Investor\/Kapital/i.test(t)) return 'investor';
  if (/Bank\/Finanzierer/i.test(t)) return 'bank';
  if (/StB\/WP\/RA/i.test(t)) return 'berater';
  if (/Unternehmer\/GF/i.test(t)) return 'unternehmer';
  return '';
}
// Prio-Buchstabe aus den Pool-Tags (LI:Prio-A .. LI:Prio-C) lesen.
function prioFromTags(tags) {
  for (const raw of (tags || [])) {
    const m = String(raw).match(/Prio-([ABC])/i);
    if (m) return m[1].toUpperCase();
  }
  return '';
}

// ── E-Mail-/Feld-Extraktion aus einem Pool-Kontakt ───────────────────────────
function asEmail(x) {
  if (!x) return null;
  if (typeof x === 'string') return x.trim() || null;
  return String(x.email || x.address || x.value || '').trim() || null;
}
function pickEmails(pc) {
  const consented = (pc.emails || []).map(asEmail).filter(Boolean);
  const nonConsented = (pc.emails_ohne_werbeeinwilligung || []).map(asEmail).filter(Boolean);
  return { consented, nonConsented };
}
function firstPhone(pc) {
  const p = (pc.phones || [])[0];
  if (!p) return null;
  if (typeof p === 'string') return p.trim() || null;
  return String(p.number || p.value || '').trim() || null;
}
function firstPosition(pc) {
  const pos = (pc.positions || [])[0] || {};
  return { title: pos.title || null, company: pos.company || null, companyId: pos.company_id || null };
}
function linkedinUrl(pc) {
  const f = pc.fields || {};
  return li.normalizeLinkedin(f['LinkedIn-Profil'] || f['LinkedIn'] || '');
}

// ── Neuanlage-Felder aus einem Pool-Kontakt ──────────────────────────────────
function buildCreateFields(pc, segmentTag) {
  const { consented, nonConsented } = pickEmails(pc);
  const pos = firstPosition(pc);
  const tags = li.buildTags({
    prio: prioFromTags(pc.tags),
    buyerTypeRaw: segmentShort(segmentTag),
    existing: [],
  });
  return {
    salutation: pc.salutation || null,
    title: pc.title || null,
    first_name: pc.first_name || null,
    last_name: pc.last_name || '(unbekannt)',
    email: consented[0] || null,                 // NIE eine Nicht-Einwilligungs-Adresse
    pool_email: consented[0] ? null : (nonConsented[0] || null),
    phone: firstPhone(pc),
    linkedin_url: linkedinUrl(pc),
    location: null,
    responsibility: pos.title || null,
    relationship: 'LinkedIn-Kontakt',
    source: 'phalanx-pool',
    buyer_type: segmentBuyerType(segmentTag),
    consent_status: 'unknown',
    contact_status: 'active',
    tags_json: JSON.stringify(tags),
    pool_contact_id: String(pc.id),
    company_name: pos.company || null,
    notes: pos.company ? `Phalanx-Netzwerk: ${pos.company}${pos.title ? ' · ' + pos.title : ''}` : 'Phalanx-Netzwerk',
  };
}

// ── Anreicherungs-Patch für einen bestehenden Kontakt ────────────────────────
// Grundsatz: nichts überschreiben, was manuell gepflegt ist. Nur Leerstellen
// füllen, Tags ergänzen, pool_contact_id/pool_email setzen. consent bleibt.
function buildEnrichPatch(pc, existing, segmentTag) {
  const patch = {};
  const { consented, nonConsented } = pickEmails(pc);
  const pos = firstPosition(pc);
  const url = linkedinUrl(pc);

  if (url && !existing.linkedin_url) patch.linkedin_url = url;
  if (pos.title && !existing.responsibility) patch.responsibility = pos.title;
  if (!existing.buyer_type) { const bt = segmentBuyerType(segmentTag); if (bt) patch.buyer_type = bt; }
  if (!existing.pool_contact_id) patch.pool_contact_id = String(pc.id);
  // Nicht-Einwilligungs-Adresse nur ergänzen, wenn weder email noch pool_email da.
  if (!existing.email && !existing.pool_email && !consented[0] && nonConsented[0]) patch.pool_email = nonConsented[0];

  // Tags zusammenführen (bestehende behalten, Herkunfts- und Prio-Tags ergänzen).
  let existingTags = [];
  try { existingTags = JSON.parse(existing.tags_json || '[]'); } catch { existingTags = []; }
  const mergedTags = li.buildTags({ prio: prioFromTags(pc.tags), buyerTypeRaw: segmentShort(segmentTag), existing: existingTags });
  patch.tags_json = JSON.stringify(mergedTags);
  return patch;
}

function reviewEntry(pc) {
  const { consented, nonConsented } = pickEmails(pc);
  return {
    pool_contact_id: String(pc.id),
    display_name: `${pc.first_name || ''} ${pc.last_name || ''}`.trim(),
    email: consented[0] || nonConsented[0] || null,
    linkedin_url: linkedinUrl(pc),
    reason: 'ambiguous_name',
  };
}

// ── Kern: einen Pool-Kontakt zuordnen (Dubletten-Reihenfolge) ────────────────
// (0) pool_contact_id (Idempotenz eigener Herkunft), dann wie der LinkedIn-Import:
// (1) E-Mail, (2) normalisierte LinkedIn-URL, (3) Namensschlüssel (nur bei genau
// einem Treffer). Kein Treffer → Neuanlage. Mehrdeutig → Warteliste.
async function reconcileOne(pc, segmentTag, store, stats) {
  let contact = await store.findByPoolId(String(pc.id));
  if (!contact) {
    const { consented, nonConsented } = pickEmails(pc);
    for (const em of [...consented, ...nonConsented]) {
      contact = await store.findByEmail(em);
      if (contact) break;
    }
  }
  if (!contact) {
    const url = linkedinUrl(pc);
    if (url) contact = await store.findByLinkedin(url);
  }
  let ambiguous = false;
  if (!contact) {
    const key = li.nameKey(pc.first_name, pc.last_name);
    if (key) {
      const matches = await store.findByNameKey(key);
      if (matches.length === 1) contact = matches[0];
      else if (matches.length > 1) ambiguous = true;
    }
  }

  if (contact) {
    await store.enrich(contact.id, buildEnrichPatch(pc, contact, segmentTag));
    stats.enriched++;
  } else if (ambiguous) {
    await store.addReview(reviewEntry(pc));
    stats.ambiguous++;
  } else {
    await store.create(buildCreateFields(pc, segmentTag));
    stats.created++;
  }
}

// ── Orchestrierung eines Laufs (client + store injizierbar) ──────────────────
async function runSync({ client, store, tags, updatedSince }) {
  const stats = { read: 0, created: 0, enriched: 0, ambiguous: 0, errors: 0 };
  for (const tag of tags) {
    let offset = 0;
    const LIMIT = 200;
    // Schutzgrenze gegen Endlosschleifen
    for (let guard = 0; guard < 1000; guard++) {
      const page = await client.getContacts({ tag, updated_since: updatedSince, limit: LIMIT, offset });
      if (!page || !page.length) break;
      for (const pc of page) {
        stats.read++;
        try { await reconcileOne(pc, tag, store, stats); }
        catch (e) { stats.errors++; if (store.logError) await store.logError(pc, e); }
      }
      if (page.length < LIMIT) break;
      offset += page.length;
    }
  }
  return stats;
}

// ── Produktions-Client (HTTP gegen Phalanx OS) ───────────────────────────────
let _token = null; // { access_token, exp }
let _discovery = null;

async function discovery() {
  if (_discovery) return _discovery;
  const c = config();
  try {
    const res = await fetch(`${c.baseUrl}/.well-known/openid-configuration`, { method: 'GET' });
    if (res.ok) _discovery = await res.json();
  } catch { /* Fallbacks unten */ }
  if (!_discovery) _discovery = {};
  // Vernünftige Fallbacks, falls Discovery Felder fehlen
  _discovery.token_endpoint = _discovery.token_endpoint || `${c.baseUrl}/oidc/token`;
  _discovery.authorization_endpoint = _discovery.authorization_endpoint || `${c.baseUrl}/oidc/auth`;
  _discovery.jwks_uri = _discovery.jwks_uri || `${c.baseUrl}/oidc/jwks`;
  _discovery.issuer = _discovery.issuer || c.baseUrl;
  return _discovery;
}

async function getPoolToken() {
  if (_token && _token.exp > Date.now() + 60 * 1000) return _token.access_token;
  const c = config();
  const disc = await discovery();
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: c.clientId,
    client_secret: c.clientSecret,
    scope: 'pool.read pool.write',
  });
  const res = await fetch(disc.token_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body,
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Token-Abruf fehlgeschlagen (${res.status}): ${txt.slice(0, 200)}`);
  }
  const j = await res.json();
  _token = { access_token: j.access_token, exp: Date.now() + (Number(j.expires_in || 3600) * 1000) };
  return _token.access_token;
}

/**
 * Die Kontaktliste aus der Antwort ziehen.
 *
 * Phalanx OS antwortet auf /api/pool/v1/contacts mit { total, limit, offset, items }.
 * Genau dieses Feld fehlte hier bis v0.406, weshalb jeder Lauf null Kontakte
 * gelesen hat, obwohl Verbindung und Rechte in Ordnung waren. Die anderen Namen
 * bleiben stehen, damit ein anderer Pool die Anbindung nicht bricht.
 */
function zeilenAus(j) {
  if (Array.isArray(j)) return j;
  if (!j || typeof j !== 'object') return [];
  for (const feld of ['items', 'data', 'contacts', 'rows', 'results']) {
    if (Array.isArray(j[feld])) return j[feld];
  }
  return [];
}

function httpClient() {
  const c = config();
  const authed = async (path, opts = {}) => {
    const token = await getPoolToken();
    const res = await fetch(`${c.baseUrl}${path}`, {
      ...opts,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(opts.headers || {}) },
    });
    return res;
  };
  return {
    async getContacts({ tag, updated_since, limit = 200, offset = 0 }) {
      const qs = new URLSearchParams();
      qs.set('limit', String(limit));
      qs.set('offset', String(offset));
      if (tag) qs.set('tag', tag);
      if (updated_since) qs.set('updated_since', updated_since);
      const res = await authed(`/api/pool/v1/contacts?${qs.toString()}`);
      if (!res.ok) throw new Error(`Pool-Lesen fehlgeschlagen (${res.status})`);
      const j = await res.json();
      return zeilenAus(j);
    },
    async putContact(bodyObj) {
      const res = await authed('/api/pool/v1/contacts', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyObj),
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        throw new Error(`Pool-Rückmeldung fehlgeschlagen (${res.status}): ${txt.slice(0, 200)}`);
      }
      return res.json().catch(() => ({}));
    },
    // Der Stand aus Sicht dieses Satelliten (v0.509): Rolle, Stufe, Mandate,
    // Notiz. Phalanx OS führt das je Client getrennt und überschreibt damit
    // nichts, was dort gepflegt wird.
    async putStand(poolContactId, bodyObj) {
      const res = await authed(`/api/pool/v1/contacts/${encodeURIComponent(poolContactId)}/stand`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyObj),
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        throw new Error(`Standmeldung fehlgeschlagen (${res.status}): ${txt.slice(0, 200)}`);
      }
      return res.json().catch(() => ({}));
    },
    // Welche Segmentnamen kennt der Pool? Seit Phalanx OS v6.47.0 verfügbar.
    // Ältere Stände antworten mit 404, dann bleibt die Liste eben leer.
    async tags() {
      const res = await authed('/api/pool/v1/tags');
      if (!res.ok) return null;
      const j = await res.json().catch(() => ({}));
      const arr = zeilenAus(j);
      return arr.map((t) => ({ name: t.name || t, anzahl: Number(t.anzahl) || 0 })).filter((t) => t.name);
    },
    async probe(tag) {
      const res = await authed(`/api/pool/v1/contacts?limit=1${tag ? `&tag=${encodeURIComponent(tag)}` : ''}`);
      if (!res.ok) throw new Error(`Ping fehlgeschlagen (${res.status})`);
      const kopf = res.headers.get('x-total-count');
      const j = await res.json().catch(() => ({}));
      const arr = zeilenAus(j);
      return { ok: true, total: kopf != null ? Number(kopf) : (j.total != null ? Number(j.total) : null), sample: arr[0] || null };
    },
  };
}

// ── Produktions-Store (Datenbank, Tenant 1) ──────────────────────────────────
function dbStore() {
  return {
    async findByPoolId(poolId) {
      return db.get('SELECT * FROM crm_contacts WHERE pool_contact_id = ? AND anonymized_at IS NULL', [poolId]).catch(() => null);
    },
    async findByEmail(email) {
      if (!email) return null;
      return db.get('SELECT * FROM crm_contacts WHERE lower(email) = lower(?) AND anonymized_at IS NULL', [email]).catch(() => null);
    },
    async findByLinkedin(url) {
      if (!url) return null;
      return db.get('SELECT * FROM crm_contacts WHERE lower(linkedin_url) = lower(?) AND anonymized_at IS NULL', [url]).catch(() => null);
    },
    async findByNameKey(key) {
      const rows = await db.all('SELECT * FROM crm_contacts WHERE anonymized_at IS NULL').catch(() => []);
      return rows.filter((r) => li.nameKey(r.first_name, r.last_name) === key);
    },
    async enrich(id, patch) {
      const sets = [];
      const params = [];
      for (const [k, v] of Object.entries(patch)) { sets.push(`${k} = ?`); params.push(v); }
      if (!sets.length) return;
      sets.push('updated_at = now()');
      params.push(id);
      await db.run(`UPDATE crm_contacts SET ${sets.join(', ')} WHERE id = ?`, params).catch(() => {});
    },
    async create(fields) {
      const company = fields.company_name;
      const cols = ['tenant_id', 'salutation', 'title', 'first_name', 'last_name', 'email', 'pool_email', 'phone',
        'linkedin_url', 'location', 'responsibility', 'relationship', 'source', 'buyer_type', 'consent_status',
        'contact_status', 'tags_json', 'pool_contact_id', 'notes', 'is_decision_maker'];
      const vals = [1, fields.salutation, fields.title, fields.first_name, fields.last_name, fields.email, fields.pool_email,
        fields.phone, fields.linkedin_url, fields.location, fields.responsibility, fields.relationship, fields.source,
        fields.buyer_type, fields.consent_status, fields.contact_status, fields.tags_json, fields.pool_contact_id,
        fields.notes, 0];
      const ph = cols.map(() => '?').join(', ');
      const id = await db.insert(`INSERT INTO crm_contacts (${cols.join(', ')}) VALUES (${ph})`, vals).catch(() => null);
      if (id && company) {
        // Firma anlegen/verknüpfen, ohne Funnel zu berühren.
        try {
          const norm = String(company).trim().toLowerCase();
          let comp = await db.get('SELECT id FROM crm_companies WHERE name_normalized = ?', [norm]).catch(() => null);
          if (!comp) {
            const cid = await db.insert('INSERT INTO crm_companies (tenant_id, name, name_normalized) VALUES (?, ?, ?)', [1, company, norm]).catch(() => null);
            if (cid) comp = { id: cid };
          }
          if (comp) await db.run('INSERT INTO crm_company_contacts (tenant_id, company_id, contact_id, position) VALUES (?, ?, ?, ?)', [1, comp.id, id, fields.responsibility || null]).catch(() => {});
        } catch { /* Firma optional */ }
      }
      return id;
    },
    async addReview(entry) {
      await db.run(
        `INSERT INTO phalanx_pool_review (tenant_id, pool_contact_id, display_name, email, linkedin_url, reason)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (tenant_id, pool_contact_id) DO NOTHING`,
        [1, entry.pool_contact_id, entry.display_name, entry.email, entry.linkedin_url, entry.reason]
      ).catch(() => {});
    },
  };
}

// ── Öffentliche Produktions-Funktionen ───────────────────────────────────────
async function lastSuccessfulSyncIso() {
  const row = await db.get(`SELECT finished_at FROM phalanx_sync_log WHERE status = 'ok' ORDER BY finished_at DESC LIMIT 1`).catch(() => null);
  return row && row.finished_at ? new Date(row.finished_at).toISOString() : null;
}

async function syncNow(trigger = 'manual', { voll = false } = {}) {
  if (!isConfigured()) throw new Error('Phalanx OS ist nicht konfiguriert (ENV fehlt).');
  const c = config();
  const logId = await db.insert(
    `INSERT INTO phalanx_sync_log (tenant_id, trigger, status) VALUES (?, ?, 'running')`, [1, trigger]
  ).catch(() => null);
  try {
    // Nur Geändertes holen, sonst wird bei jedem Lauf der ganze Pool gelesen.
    // Beim Vollabgleich bewusst ohne Schranke: Nach einem Lauf, der aus einem
    // anderen Grund nichts gelesen hat, wäre der Bestand sonst für immer außen
    // vor, weil der Zeitstempel trotzdem gesetzt wurde.
    const updatedSince = voll ? null : await lastSuccessfulSyncIso();
    const stats = await runSync({ client: httpClient(), store: dbStore(), tags: c.tags, updatedSince });
    if (logId) await db.run(
      `UPDATE phalanx_sync_log SET status='ok', read_count=?, new_count=?, enriched_count=?, ambiguous_count=?, error_count=?, finished_at=now() WHERE id=?`,
      [stats.read, stats.created, stats.enriched, stats.ambiguous, stats.errors, logId]
    ).catch(() => {});
    // Nach dem Lesen die Rückmeldungs-Warteschlange leeren.
    await drainOutbox().catch(() => {});
    return stats;
  } catch (e) {
    if (logId) await db.run(
      `UPDATE phalanx_sync_log SET status='error', error_text=?, finished_at=now() WHERE id=?`,
      [String(e.message).slice(0, 500), logId]
    ).catch(() => {});
    throw e;
  }
}

// ── A3: Rückmeldung an den Pool (Upsert, Warteschlange mit Wiederholung) ──────
//
// Seit v0.537 ist das nicht mehr nur eine Statusmeldung, sondern der Weg, auf
// dem ein hier entstandener Kontakt überhaupt nach oben gelangt. Deshalb steht
// davor die Prüfung, ob er genug Substanz hat: Was drüben einmal steht, kann
// von hier aus niemand mehr wegräumen.
//
// Die Prüfung gilt nur für die Kontaktmeldung. Eine Standmeldung hängt an
// einem Kontakt, den es drüben schon gibt; dort ist die Frage längst
// beantwortet.
async function enqueueWriteback(contactId, art = 'kontakt') {
  if (!contactId) return;
  if (art === 'kontakt') {
    const { pruefe } = require('./meldefaehig');
    const k = await db.get(
      `SELECT k.*, (SELECT co.name FROM crm_companies co
                      JOIN crm_company_contacts cc ON cc.company_id = co.id
                     WHERE cc.contact_id = k.id LIMIT 1) AS firma
         FROM crm_contacts k WHERE k.id = ?`, [contactId]).catch(() => null);
    if (!pruefe(k).ja) return;
  }
  await db.run(
    `INSERT INTO phalanx_pool_outbox (tenant_id, contact_id, source_id, art, status, updated_at)
     VALUES (?, ?, ?, ?, 'pending', now())
     ON CONFLICT (tenant_id, contact_id, art) DO UPDATE SET status='pending', attempts=0, updated_at=now()`,
    [1, contactId, `crm-${contactId}`, art]
  ).catch(() => {});
}

/**
 * Den Stand eines Kontakts zur Meldung vormerken (v0.509).
 *
 * Aufgerufen wird das dort, wo sich am Stand etwas ändert: Unterschrift,
 * hinterlegte Urkunde, Freigabe des Datenraums, Wechsel der Funnel-Stufe.
 * Gesendet wird nicht hier, sondern im Ausgangskorb; eine Unterschrift darf
 * nicht daran scheitern, dass das andere Haus gerade neu startet.
 *
 * Nimmt wahlweise eine Kontakt-Kennung oder ein Nutzerkonto entgegen, weil die
 * Auslöser mal das eine und mal das andere zur Hand haben.
 */
async function merkeStand({ contactId = null, userId = null } = {}) {
  try {
    let id = contactId;
    if (!id && userId) {
      const k = await db.get('SELECT id FROM crm_contacts WHERE user_id = ? AND anonymized_at IS NULL LIMIT 1', [userId])
        .catch(() => null);
      id = k ? k.id : null;
    }
    if (!id) return;
    // Kontakte ohne Gegenstück im Pool haben dort nichts, woran die Meldung
    // hängen könnte. Sie werden übersprungen, nicht gesammelt.
    const k = await db.get('SELECT pool_contact_id FROM crm_contacts WHERE id = ?', [id]).catch(() => null);
    if (!k || !k.pool_contact_id) return;
    await enqueueWriteback(id, 'stand');
  } catch { /* Eine Meldung darf den Vorgang nie aufhalten */ }
}

/**
 * Was genau hinausgeht (v0.537).
 *
 * Die Gegenstelle nimmt genau diese Felder an und verwirft alles andere. Drei
 * Dinge stehen deshalb mit Absicht nicht darin:
 *
 *   · Der Käufertyp. Er gehört in die Standmeldung, die Rolle und Stufe trägt.
 *     Wer ihn in `background` schriebe, baute eine Krücke.
 *   · Unsere Notizen. Sie tragen Mandatsnamen und Interna; `background` bleibt
 *     deshalb leer, bis es ein Feld gibt, das nachweislich nur Unverfängliches
 *     enthält.
 *   · Privatanschriften. Die Firma ja, die Wohnadresse nie.
 *
 * `pool_email` darf mitgehen, erklärt aber keine Einwilligung, und die
 * Gegenstelle leitet aus einer Meldung auch keine ab.
 */
function buildWritebackBody(contact, user, company) {
  const mail = contact.email || user?.email || null;
  const tel = contact.phone || contact.mobile || null;
  return {
    source_id: `crm-${contact.id}`,
    salutation: contact.salutation || user?.salutation || null,
    first_name: contact.first_name || user?.first_name || null,
    last_name: contact.last_name || user?.last_name || null,
    email: mail || contact.pool_email || null,
    email_label: mail ? 'geschäftlich' : (contact.pool_email ? 'aus dem Pool' : undefined),
    phone: tel,
    phone_label: tel ? (contact.phone ? 'geschäftlich' : 'mobil') : undefined,
    title: contact.responsibility || contact.position || user?.position || null,
    company: company ? { source_id: `crmco-${company.id}`, name: company.name } : undefined,
  };
}

/**
 * Die Kennung, die die Gegenstelle zurückgibt, am Kontakt festhalten.
 *
 * Ohne sie bleibt der Weg eine Einbahnstrasse: Die Standmeldung setzt eine
 * `pool_contact_id` voraus, und ein hier entstandener Kontakt hätte nie eine
 * bekommen. Überschrieben wird nie, nur eine leere Stelle gefüllt.
 *
 * Welche Form die Antwort hat, ist nicht in Stein: mal die Kennung selbst, mal
 * ein Umschlag darum. Deshalb drei Versuche und sonst nichts.
 */
async function merkePoolKennung(contactId, antwort) {
  const roh = antwort && (antwort.id ?? antwort.pool_contact_id
    ?? (antwort.contact && (antwort.contact.id ?? antwort.contact.pool_contact_id)));
  const id = roh == null ? null : String(roh).trim();
  if (!id) return;
  await db.run(
    `UPDATE crm_contacts SET pool_contact_id = ?, updated_at = now()
      WHERE id = ? AND (pool_contact_id IS NULL OR btrim(pool_contact_id) = '')`,
    [id, contactId]).catch(() => {});
}

async function drainOutbox(limit = 25) {
  if (!isConfigured()) return { sent: 0, failed: 0 };
  const rows = await db.all(`SELECT * FROM phalanx_pool_outbox WHERE status = 'pending' AND attempts < 8 ORDER BY id ASC LIMIT ?`, [limit]).catch(() => []);
  if (!rows.length) return { sent: 0, failed: 0 };
  const client = httpClient();
  let sent = 0, failed = 0;
  for (const row of rows) {
    try {
      const contact = await db.get('SELECT * FROM crm_contacts WHERE id = ?', [row.contact_id]).catch(() => null);
      if (!contact) { await db.run(`UPDATE phalanx_pool_outbox SET status='done', updated_at=now() WHERE id=?`, [row.id]).catch(() => {}); continue; }

      // ── Zweite Art von Meldung: der Stand (v0.509) ──────────────────────
      if (row.art === 'stand') {
        const { standFuer } = require('./standMeldung');
        const s = await standFuer(db, row.contact_id);
        if (!s || !s.pool_contact_id) {
          await db.run(`UPDATE phalanx_pool_outbox SET status='done', updated_at=now() WHERE id=?`, [row.id]).catch(() => {});
          continue;
        }
        await client.putStand(s.pool_contact_id, s.stand);
        await db.run(`UPDATE phalanx_pool_outbox SET status='done', updated_at=now() WHERE id=?`, [row.id]).catch(() => {});
        sent++;
        continue;
      }

      const user = contact.user_id ? await db.get('SELECT * FROM users WHERE id = ?', [contact.user_id]).catch(() => null) : null;
      const company = await db.get(
        `SELECT co.id, co.name FROM crm_companies co JOIN crm_company_contacts cc ON cc.company_id = co.id WHERE cc.contact_id = ? LIMIT 1`,
        [row.contact_id]
      ).catch(() => null);
      const antwort = await client.putContact(buildWritebackBody(contact, user, company));
      await merkePoolKennung(row.contact_id, antwort);
      await db.run(`UPDATE phalanx_pool_outbox SET status='done', updated_at=now() WHERE id=?`, [row.id]).catch(() => {});
      sent++;
    } catch (e) {
      failed++;
      await db.run(`UPDATE phalanx_pool_outbox SET attempts = attempts + 1, last_error = ?, updated_at = now() WHERE id = ?`, [String(e.message).slice(0, 300), row.id]).catch(() => {});
    }
  }
  return { sent, failed };
}

/**
 * A2: Nachlauf für den Bestand (v0.537).
 *
 * Die vorhandenen Kontakte sind nie gemeldet worden, weil es den Weg nicht
 * gab. Sie über den normalen Auslöser nachzuziehen hiesse, dreitausend Zeilen
 * anzufassen; deshalb ein eigener Lauf.
 *
 * Er legt nur in den Ausgangskorb und sendet nichts selbst. Das Senden macht
 * `drainOutbox`, wie bei jeder anderen Meldung auch: ein Weg nach oben, nicht
 * zwei. Wiederholbar ist er, weil der Korb über (Mandant, Kontakt, Art)
 * eindeutig ist und `source_id = crm-<id>` drüben dieselbe Person trifft.
 *
 * Der Trockenlauf schreibt nichts und zählt nur. Vier Zahlen, und die
 * Unterscheidung zwischen „ohne Anschrift" und „schon verknüpft" ist der Punkt:
 * Die erste Zahl ist eine Lücke, die zweite ist Arbeit, die schon getan ist.
 */
async function nachlaufZahlen() {
  const { SQL_MELDEFAEHIG } = require('./meldefaehig');
  const eine = async (bedingung) => {
    const r = await db.get(`SELECT COUNT(*)::int AS n FROM crm_contacts k WHERE ${bedingung}`).catch(() => ({ n: 0 }));
    return (r && r.n) || 0;
  };
  const verknuepft = `k.anonymized_at IS NULL AND k.pool_contact_id IS NOT NULL AND btrim(k.pool_contact_id) <> ''`;
  return {
    gesamt: await eine('1 = 1'),
    meldefaehig: await eine(`${SQL_MELDEFAEHIG} AND NOT (${verknuepft})`),
    ohne_anschrift: await eine(`k.anonymized_at IS NULL AND NOT (${SQL_MELDEFAEHIG})`),
    schon_verknuepft: await eine(verknuepft),
    anonymisiert: await eine('k.anonymized_at IS NOT NULL'),
    im_korb: (await db.get(`SELECT COUNT(*)::int AS n FROM phalanx_pool_outbox WHERE status='pending' AND art='kontakt'`).catch(() => ({ n: 0 })))?.n || 0,
  };
}

/**
 * Eine Ration des Bestands vormerken.
 *
 * @param {object} opt
 * @param {boolean} [opt.trocken]  nur zählen, nichts schreiben
 * @param {number}  [opt.ration]   wie viele Kontakte je Durchgang
 * @param {number}  [opt.wer]      Nutzerkennung für das Protokoll
 */
async function nachlauf({ trocken = true, ration = 200, wer = null } = {}) {
  const { SQL_MELDEFAEHIG } = require('./meldefaehig');
  const grenze = Math.max(1, Math.min(1000, Number(ration) || 200));
  const zahlen = await nachlaufZahlen();
  if (trocken) {
    await db.run(
      `INSERT INTO phalanx_nachlauf_log (tenant_id, art, ration, gemeldet, uebersprungen, fehler, zahlen_json, wer)
       VALUES (1, 'trocken', ?, 0, 0, 0, ?, ?)`,
      [grenze, JSON.stringify(zahlen), wer]).catch(() => {});
    return { trocken: true, zahlen, gemeldet: 0 };
  }

  // Noch nicht verknüpft und nicht schon im Korb: Eine Person soll nicht
  // zweimal in derselben Ration stehen.
  const zeilen = await db.all(
    `SELECT k.id FROM crm_contacts k
      WHERE ${SQL_MELDEFAEHIG}
        AND (k.pool_contact_id IS NULL OR btrim(k.pool_contact_id) = '')
        AND NOT EXISTS (
          SELECT 1 FROM phalanx_pool_outbox o
           WHERE o.contact_id = k.id AND o.art = 'kontakt' AND o.status = 'pending')
      ORDER BY k.id ASC
      LIMIT ?`, [grenze]).catch(() => []);

  let gemeldet = 0;
  for (const z of (zeilen || [])) {
    await enqueueWriteback(z.id, 'kontakt');
    gemeldet++;
  }
  const danach = await nachlaufZahlen();
  await db.run(
    `INSERT INTO phalanx_nachlauf_log (tenant_id, art, ration, gemeldet, uebersprungen, fehler, zahlen_json, wer)
     VALUES (1, 'nachlauf', ?, ?, ?, 0, ?, ?)`,
    [grenze, gemeldet, Math.max(0, zahlen.meldefaehig - gemeldet), JSON.stringify(danach), wer]).catch(() => {});
  db.auditLog(wer, 'PHALANX_NACHLAUF', 'phalanx', null,
    `${gemeldet} Kontakte vorgemerkt, Ration ${grenze}`, null);
  return { trocken: false, gemeldet, offen: Math.max(0, danach.meldefaehig), zahlen: danach };
}

/** Die letzten Läufe, für die Verwaltung. */
async function nachlaufProtokoll(limit = 12) {
  const zeilen = await db.all(
    `SELECT l.*, u.email AS wer_email FROM phalanx_nachlauf_log l
       LEFT JOIN users u ON u.id = l.wer
      ORDER BY l.id DESC LIMIT ?`, [limit]).catch(() => []);
  return (zeilen || []).map((z) => ({
    ...z,
    zahlen: (() => { try { return JSON.parse(z.zahlen_json || '{}'); } catch { return {}; } })(),
  }));
}

// ── Verwaltung: Status/Ping ──────────────────────────────────────────────────
async function status() {
  const c = config();
  const last = await db.get(`SELECT * FROM phalanx_sync_log ORDER BY id DESC LIMIT 1`).catch(() => null);
  const pending = await db.get(`SELECT COUNT(*)::int AS n FROM phalanx_pool_outbox WHERE status='pending'`).catch(() => ({ n: 0 }));
  const review = await db.get(`SELECT COUNT(*)::int AS n FROM phalanx_pool_review WHERE resolved_at IS NULL`).catch(() => ({ n: 0 }));
  return {
    configured: isConfigured(),
    // Welche der drei Pflichtvariablen fehlt? Nur ja/nein, nie der Wert selbst.
    env: {
      PHALANX_OS_BASE_URL: !!c.baseUrl,
      PHALANX_OS_CLIENT_ID: !!c.clientId,
      PHALANX_OS_CLIENT_SECRET: !!c.clientSecret,
    },
    fehlend: [
      !c.baseUrl && 'PHALANX_OS_BASE_URL',
      !c.clientId && 'PHALANX_OS_CLIENT_ID',
      !c.clientSecret && 'PHALANX_OS_CLIENT_SECRET',
    ].filter(Boolean),
    base_url: c.baseUrl || null,
    tags: c.tags,
    interval_min: c.intervalMin,
    last_sync: last || null,
    pending_writeback: pending?.n || 0,
    open_reviews: review?.n || 0,
  };
}

async function ping() {
  if (!isConfigured()) return { ok: false, error: 'Nicht konfiguriert (ENV fehlt).' };
  const c = config();
  const client = httpClient();
  const perSegment = [];
  try {
    await getPoolToken(); // erzwingt Token-Abruf
    // Erst ohne Filter messen. Steht hier eine Zahl und bei jedem Segment eine
    // Null, dann stimmen nicht die Rechte, sondern die Segmentnamen nicht.
    let gesamt = null;
    try { const r = await client.probe(null); gesamt = r.total; }
    catch { gesamt = null; }
    for (const tag of c.tags) {
      try { const r = await client.probe(tag); perSegment.push({ tag, total: r.total, reachable: true }); }
      catch (e) { perSegment.push({ tag, total: null, reachable: false, error: e.message }); }
    }
    const treffer = perSegment.reduce((n, s) => n + (Number(s.total) || 0), 0);

    // Die Namen, die der Pool tatsächlich führt. Damit muss niemand raten.
    let verfuegbar = null;
    try { verfuegbar = await client.tags(); } catch { verfuegbar = null; }

    let hinweis = null;
    let vorschlag = null;
    if (gesamt && !treffer) {
      hinweis = `Der Pool enthält ${gesamt} Kontakte, aber keiner trägt eines der konfigurierten Segmente.`;
      if (verfuegbar && verfuegbar.length) {
        // Die drei größten Segmente als fertige Zeile für PHALANX_SYNC_TAGS.
        vorschlag = verfuegbar.slice(0, 3).map((t) => t.name).join(',');
        hinweis += ` Der Pool kennt ${verfuegbar.length} Segmente. Setzen Sie PHALANX_SYNC_TAGS auf die gewünschten Namen aus der Liste unten.`;
      } else {
        hinweis += ' Erwartet werden Tag-Namen wie „LI:Investor/Kapital", keine Nummern.';
      }
    }
    return { ok: true, gesamt, segments: perSegment, hinweis, vorschlag, verfuegbar };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

// ── Scheduler (Muster wie utils/campaigns) ───────────────────────────────────
// Nennt beim Start, welche PHALANX-Variablen im Container ankommen. Es werden
// ausschliesslich Namen und der Zustand leer/gefuellt ausgegeben, niemals Werte.
function logEnvDiagnose() {
  const namen = Object.keys(process.env).filter((k) => k.startsWith('PHALANX')).sort();
  if (!namen.length) {
    console.log('🔎 PHALANX-ENV: keine einzige Variable mit diesem Praefix im Container angekommen.');
    return;
  }
  const liste = namen.map((k) => `${k}=${String(process.env[k] || '').length ? 'gefuellt' : 'LEER'}`).join(', ');
  console.log(`🔎 PHALANX-ENV: ${liste}`);
}

function startScheduler() {
  const c = config();
  logEnvDiagnose();
  if (!isConfigured()) { console.log('ℹ️  Phalanx-OS-Sync: nicht konfiguriert, Scheduler aus.'); return; }
  if (!c.intervalMin || c.intervalMin <= 0) { console.log('ℹ️  Phalanx-OS-Sync: Intervall 0, Scheduler aus.'); return; }
  const tick = () => syncNow('auto')
    .then((s) => console.log(`🔗 Phalanx-OS-Sync: gelesen ${s.read}, neu ${s.created}, angereichert ${s.enriched}, mehrdeutig ${s.ambiguous}, Fehler ${s.errors}`))
    .catch((e) => console.warn('Phalanx-OS-Sync fehlgeschlagen:', e.message));
  setTimeout(tick, 120 * 1000);
  setInterval(tick, c.intervalMin * 60 * 1000);
}

// ── Wo steckt diese Person? (v0.548) ────────────────────────────────────────
//
// Anlass: Ein Mandant stand in Phalanx OS, trug das richtige Schlagwort, der
// Vollabgleich lief, und hier kam er trotzdem nicht an. Ab diesem Punkt war
// Raten das einzige Werkzeug, und Raten ist bei einer Schnittstelle zwischen
// zwei Systemen besonders teuer: Jede Seite sieht nur die eigene Haelfte.
//
// Diese Funktion beantwortet eine einzige Frage, dafuer eindeutig: Liefert der
// Pool diese Person, und unter welchem Schlagwort? Daraus folgt die Diagnose
// von selbst:
//
//   im Pool unter einem unserer Schlagworte  → der Fehler liegt hier
//   im Pool, aber unter keinem davon         → das Schlagwort passt nicht
//   gar nicht im Pool                        → die Schnittstelle liefert ihn nicht
//
// Gelesen wird nur. Die Grenze von zehn Seiten je Schlagwort ist Absicht: Eine
// Diagnose darf nicht selbst zum Problem werden.
async function suchePerson(suchwort, { client = null, maxSeiten = 10 } = {}) {
  const q = String(suchwort || '').trim().toLowerCase();
  if (q.length < 3) return { fehler: 'Bitte mindestens drei Zeichen.' };
  if (!isConfigured()) return { fehler: 'Phalanx OS ist nicht konfiguriert.' };

  const c = config();
  const cl = client || httpClient();
  const passt = (pc) => {
    const { consented, nonConsented } = pickEmails(pc);
    const felder = [...consented, ...nonConsented,
      `${pc.first_name || ''} ${pc.last_name || ''}`.trim(), pc.last_name || '', pc.company || ''];
    return felder.some((f) => String(f || '').toLowerCase().includes(q));
  };

  // Ohne Filter beantwortet die Frage, ob es am Schlagwort liegt.
  const abschnitte = [{ tag: null, titel: 'ohne Schlagwort' },
    ...c.tags.map((t) => ({ tag: t, titel: t }))];
  const ergebnis = [];
  for (const a of abschnitte) {
    let gelesen = 0;
    const treffer = [];
    let fehler = null;
    try {
      for (let seite = 0; seite < maxSeiten; seite++) {
        // eslint-disable-next-line no-await-in-loop
        const zeilen = await cl.getContacts({ tag: a.tag || undefined, limit: 200, offset: seite * 200 });
        if (!zeilen || !zeilen.length) break;
        gelesen += zeilen.length;
        for (const pc of zeilen) {
          if (!passt(pc)) continue;
          const { consented, nonConsented } = pickEmails(pc);
          treffer.push({
            pool_contact_id: String(pc.id),
            name: `${pc.first_name || ''} ${pc.last_name || ''}`.trim(),
            emails: [...consented, ...nonConsented].slice(0, 3),
            firma: pc.company || null,
          });
        }
        if (zeilen.length < 200) break;
      }
    } catch (e) { fehler = e.message; }
    ergebnis.push({ ...a, gelesen, treffer, fehler });
  }

  // Und was steht hier? Ohne diese Haelfte faehrt man im Kreis.
  const hier = await db.all(
    `SELECT id, first_name, last_name, email, pool_contact_id FROM crm_contacts
      WHERE lower(coalesce(email,'')) LIKE ? OR lower(coalesce(last_name,'')) LIKE ? LIMIT 10`,
    [`%${q}%`, `%${q}%`]).catch(() => []);

  const imPool = ergebnis.some((e) => e.treffer.length);
  const unterSchlagwort = ergebnis.some((e) => e.tag && e.treffer.length);
  const befund = !imPool
    ? 'Der Pool liefert diese Person nicht. Dann liegt es an der Schnittstelle oder am Bestand drüben, nicht hier.'
    : (unterSchlagwort
      ? 'Der Pool liefert sie unter einem unserer Schlagworte. Dann liegt es an der Verarbeitung hier.'
      : 'Der Pool kennt sie, aber unter keinem unserer Schlagworte. Dann passt das Schlagwort nicht zur Abfrage.');

  return { suchwort: q, abschnitte: ergebnis, hier: hier || [], befund };
}

module.exports = {
  // Produktion
  startScheduler, syncNow, drainOutbox, enqueueWriteback, merkeStand, status, ping, discovery, getPoolToken, config, isConfigured,
  suchePerson,
  nachlauf, nachlaufZahlen, nachlaufProtokoll, buildWritebackBody,
  // Kern (für Tests und Wiederverwendung)
  runSync, reconcileOne, buildCreateFields, buildEnrichPatch, buildWritebackBody, zeilenAus,
  segmentBuyerType, segmentShort, prioFromTags, pickEmails, linkedinUrl, reviewEntry,
  DEFAULT_TAGS,
};
