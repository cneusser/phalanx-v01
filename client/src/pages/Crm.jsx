import React, { useState, useEffect, useCallback } from 'react';
import { api, getToken } from '../api/client';
import {
  Building2, Users, Search, Plus, X, Upload, Download, Trash2, Star,
  Mail, Phone, Linkedin, AlertCircle, ChevronRight, KanbanSquare, Send,
} from 'lucide-react';
import DealFunnelBoard from '../components/DealFunnelBoard';
import ContactDrawer from '../components/ContactDrawer';
import ImportListModal from '../components/ImportListModal';
import InviteContactsModal from '../components/InviteContactsModal';
import SuccessionFunnel from '../components/SuccessionFunnel';

// Die Farben dieser Seite zeigen seit v0.534 auf das Gestaltungsregelwerk
// (arbeitsflaeche.css). Die Werte selbst stehen dort und nirgends sonst.
const C = { navy: 'var(--f-tinte)', accent: 'var(--f-primaer)', steel: 'var(--f-primaer)', bg: 'var(--f-weich)', card: 'var(--f-papier)', border: 'var(--f-linie)', text: 'var(--f-tinte)', muted: 'var(--f-leise)' };
const INPUT = { width: '100%', padding: '0.55rem 0.7rem', border: `1px solid ${C.border}`, borderRadius: 8, fontSize: '0.85rem', outline: 'none', boxSizing: 'border-box', background: 'var(--f-papier)' };
const LABEL = { display: 'block', fontSize: '0.72rem', fontWeight: 600, color: C.muted, marginBottom: 3, textTransform: 'uppercase', letterSpacing: '0.03em' };

// Alte Firmenart. Bleibt als Feld erhalten, bis die Umstellung auf Sektor,
// Schwerpunkt und Rolle geprüft ist (v0.405). Neue Einordnung: siehe Sektor.
const COMPANY_TYPES = ['Stratege', 'Private Equity', 'Family Office', 'MBI/MBO-Kandidat', 'Bank/Finanzierer', 'Berater', 'Zielunternehmen', 'Sonstige'];
const CONSENT = { unknown: { label: 'Unbekannt', bg: 'var(--f-weich)', color: 'var(--f-leise)' }, opt_in: { label: 'Einwilligung', bg: 'var(--f-gut-hell)', color: 'var(--f-gut)' }, opt_out: { label: 'Widerspruch', bg: 'var(--f-rot-hell)', color: 'var(--f-rot)' } };
const STATUS = { active: { label: 'Aktiv', bg: 'var(--f-weich)', color: 'var(--f-primaer)' }, do_not_contact: { label: 'Nicht kontaktieren', bg: 'var(--f-rot-hell)', color: 'var(--f-rot)' }, bounced: { label: 'Unzustellbar', bg: 'var(--f-warn-hell)', color: 'var(--f-warn)' } };
// Käufertyp (v0.291, DUB-Benchmark): Label, Kurzform und Farbe
const BUYER_TYPE = {
  strategic: { label: 'Strategischer Käufer', short: 'Strategisch', bg: 'var(--f-weich)', color: 'var(--f-primaer)' },
  financial: { label: 'Finanzinvestor', short: 'Finanzinvestor', bg: 'var(--f-weich)', color: 'var(--f-primaer)' },
  business_angel: { label: 'Business Angel', short: 'Business Angel', bg: 'var(--f-weich)', color: 'var(--f-primaer)' },
  venture_capital: { label: 'Venture Capital', short: 'Venture Capital', bg: 'var(--f-weich)', color: 'var(--f-primaer)' },
  family_office: { label: 'Family Office', short: 'Family Office', bg: 'var(--f-weich)', color: 'var(--f-leise)' },
  successor: { label: 'Nachfolger (MBO/MBI)', short: 'Nachfolger', bg: 'var(--f-rot-hell)', color: 'var(--f-rot)' },
  private: { label: 'Privatperson', short: 'Privat', bg: 'var(--f-gut-hell)', color: 'var(--f-gut)' },
  advisor_mandate: { label: 'M&A-Berater mit Suchmandat', short: 'M&A-Suchmandat', bg: 'var(--f-warn-hell)', color: 'var(--f-warn)' },
};

const Badge = ({ map, value }) => {
  const s = map[value] || map.unknown || { label: value, bg: 'var(--f-weich)', color: 'var(--f-leise)' };
  return <span style={{ background: s.bg, color: s.color, padding: '0.1rem 0.5rem', borderRadius: 20, fontSize: '0.68rem', fontWeight: 700, whiteSpace: 'nowrap' }}>{s.label}</span>;
};

export default function Crm() {
  const [tab, setTab] = useState('companies');
  // Anschreiben einlesen (v0.439): zwei Schritte, lesen und uebernehmen. Der
  // erste aendert nichts.
  const [invOffen, setInvOffen] = useState(false);
  const [invText, setInvText] = useState('');
  const [invGelesen, setInvGelesen] = useState(null);
  const [invMeldung, setInvMeldung] = useState('');
  const [invVerteiler, setInvVerteiler] = useState(true);
  const [invLaeuft, setInvLaeuft] = useState(false);
  const [stats, setStats] = useState(null);
  const [companies, setCompanies] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState('');
  const [detail, setDetail] = useState(null);        // Unternehmens-Detail
  const [editCompany, setEditCompany] = useState(null);
  const [editContact, setEditContact] = useState(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importListOpen, setImportListOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [drawerContact, setDrawerContact] = useState(null); // Kontakt-360°-Ansicht
  const [assign, setAssign] = useState(null);        // Kontakt, der einem Mandat zugeordnet wird
  const [projects, setProjects] = useState([]);      // Mandate für die Zuordnung
  const [stages, setStages] = useState([]);
  const [changes, setChanges] = useState([]);        // offene Selbstpflege-Änderungen
  // Listen (Kontakte UND Unternehmen): A-Z-Filter + Seiten (Standard 10)
  const [letter, setLetter] = useState('');
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  const [buyerType, setBuyerType] = useState('');   // Käufertyp-Filter (Kontakte)
  const [special, setSpecial] = useState('');       // Kachel-Filter: decision|opt_in|blocked
  const [liContact, setLiContact] = useState(null);  // LinkedIn-Popup: Kontakt
  const [liUrl, setLiUrl] = useState('');            // LinkedIn-Popup: URL-Eingabe
  const [liBusy, setLiBusy] = useState(false);
  const [reconOpen, setReconOpen] = useState(false);
  const [recon, setRecon] = useState(null);
  const [reconBusy, setReconBusy] = useState(false);

  async function openRecon() {
    setReconOpen(true); setRecon(null);
    try { setRecon(await api.get('/crm/reconcile-accounts')); } catch (e) { setMsg('Fehler: ' + e.message); }
  }
  async function linkAll() {
    setReconBusy(true);
    try { const r = await api.post('/crm/reconcile-accounts/link', {}); setMsg(`${r.linked} Kontakt(e) mit Konto verknüpft.`); await openRecon(); await load(); }
    catch (e) { setMsg('Fehler: ' + e.message); } finally { setReconBusy(false); }
  }
  async function createFromUser(uid) {
    try { const r = await api.post(`/crm/contacts/from-user/${uid}`, {}); setMsg(r.created ? 'Kontakt aus Nutzer angelegt.' : 'Kontakt bestand bereits.'); await openRecon(); await load(); }
    catch (e) { setMsg('Fehler: ' + e.message); }
  }
  async function linkOne(cid) {
    try { await api.post(`/crm/reconcile-accounts/link/${cid}`, {}); setMsg('Kontakt mit Konto verknüpft.'); await openRecon(); await load(); }
    catch (e) { setMsg('Fehler: ' + e.message); }
  }
  const [invOpen, setInvOpen] = useState(false);
  const [inv, setInv] = useState(null);
  async function openInvitations() {
    setInvOpen(true); setInv(null);
    try { setInv(await api.get('/crm/invitations')); } catch (e) { setMsg('Fehler: ' + e.message); }
  }
  const [nlOpen, setNlOpen] = useState(false);
  const [nlAudience, setNlAudience] = useState('consented');
  const [nlSince, setNlSince] = useState(0);        // 0 = alle, 42 = letzte 6 Wochen
  const [nlFocus, setNlFocus] = useState(false);    // Cavendish im Fokus, FARADAY und CUDD anteasern
  const [nlPreview, setNlPreview] = useState(null);
  const [nlBusy, setNlBusy] = useState(false);
  const nlFocusArgs = (on) => on ? { featured: 'Cavendish', tease: 'FARADAY,Cudd' } : {};
  async function openNewsletter() { setNlOpen(true); setNlPreview(null); setNlAudience('consented'); setNlSince(0); setNlFocus(false); await loadNlPreview('consented', 0, false); }
  async function loadNlPreview(aud, since, focus) {
    setNlBusy(true);
    try { setNlPreview(await api.post('/crm/newsletter/preview', { audience: aud, since_days: since, ...nlFocusArgs(focus) })); }
    catch (e) { setMsg('Fehler: ' + e.message); }
    finally { setNlBusy(false); }
  }
  async function sendNewsletter() {
    if (!window.confirm(`Newsletter jetzt an ${nlPreview ? nlPreview.send : '?'} Kontakt(e) senden?`)) return;
    setNlBusy(true);
    try {
      const r = await api.post('/crm/newsletter/send', { audience: nlAudience, since_days: nlSince, ...nlFocusArgs(nlFocus) });
      setMsg(`Newsletter versendet: ${r.sent} gesendet, ${r.skipped} übersprungen.`);
      setNlOpen(false);
    } catch (e) { setMsg('Fehler: ' + e.message); }
    finally { setNlBusy(false); }
  }

  const [inboxOpen, setInboxOpen] = useState(false);
  const [inbox, setInbox] = useState(null);
  const [inboxFilter, setInboxFilter] = useState('all');
  const [drawerTab, setDrawerTab] = useState(undefined);
  async function openInbox(filter = 'all') {
    setInboxOpen(true); setInboxFilter(filter); setInbox(null);
    try { setInbox(await api.get(`/crm/inbox?filter=${filter}`)); } catch (e) { setMsg('Fehler: ' + e.message); }
  }
  function openConversation(cid) { setInboxOpen(false); setDrawerTab('konversation'); setDrawerContact(cid); }

  const liName = (k) => [k.first_name, k.last_name].filter(Boolean).join(' ') || k.companies || '';
  const normLi = (u) => { const s = String(u || '').trim(); if (!s) return ''; return /^https?:\/\//i.test(s) ? s : `https://${s}`; };
  const liSearchUrl = (k) => `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent([liName(k), k.companies].filter(Boolean).join(' '))}`;
  const googleUrl = (k) => `https://www.google.com/search?q=${encodeURIComponent([liName(k), k.companies, 'LinkedIn'].filter(Boolean).join(' '))}`;
  function openLinkedin(k) { setLiContact(k); setLiUrl(k.linkedin_url || ''); }
  async function saveLinkedin() {
    if (!liContact) return;
    setLiBusy(true);
    try {
      await api.put(`/crm/contacts/${liContact.id}`, { linkedin_url: normLi(liUrl) || null });
      setMsg('LinkedIn-Profil gespeichert.');
      setLiContact({ ...liContact, linkedin_url: normLi(liUrl) });
      await load();
    } catch (e) { setMsg('Fehler: ' + e.message); }
    finally { setLiBusy(false); }
  }
  // Deeplinks: /crm?contact=123 öffnet den Kontakt, /crm?company=7 das Unternehmen,
  // /crm?q=Name springt in die Unternehmensliste mit gesetzter Suche.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const contactId = p.get('contact');
    const companyId = p.get('company');
    const query = p.get('q');
    if (contactId) { setTab('contacts'); setDrawerContact(Number(contactId)); }
    if (companyId) {
      setTab('companies');
      api.get(`/crm/companies/${companyId}/detail`).then(setDetail).catch(() => {});
    }
    if (query && !contactId && !companyId) { setTab('companies'); setQ(query); }
  }, []);
  useEffect(() => { setPage(1); setLetter(''); }, [tab]);
  useEffect(() => { setPage(1); }, [letter, q, pageSize, buyerType, special]);
  const initialLetter = (s) => (String(s || '').trim()[0] || '#').toUpperCase();
  const byLetter = (arr, keyFn) => letter
    ? arr.filter(x => (letter === '#' ? !/[A-Z]/.test(initialLetter(keyFn(x))) : initialLetter(keyFn(x)) === letter))
    : arr;
  const paginate = (arr) => pageSize === 'all' ? arr : arr.slice((page - 1) * pageSize, page * pageSize);
  const pageCount = (arr) => pageSize === 'all' ? 1 : Math.max(1, Math.ceil(arr.length / pageSize));

  // Suchbegriff: Stichworte wirken als Filter (z. B. „Einwilligung" zeigt nur Opt-in),
  // sonst freie Textsuche über Name, E-Mail und Unternehmen.
  const qLower = q.trim().toLowerCase();
  const qSpecial = /einwillig|eingewillig|opt.?in/.test(qLower) ? 'opt_in'
    : /nicht.?kontakt|widerspruch|opt.?out|gesperrt/.test(qLower) ? 'blocked'
    : /entscheider|decision/.test(qLower) ? 'decision' : null;
  const activeSpecial = special || qSpecial;
  const specialMatch = (k) => {
    if (activeSpecial === 'decision') return !!k.is_decision_maker;
    if (activeSpecial === 'opt_in') return k.consent_status === 'opt_in';
    if (activeSpecial === 'blocked') return k.contact_status === 'do_not_contact' || k.consent_status === 'opt_out';
    return true;
  };
  const textMatch = (k) => {
    if (!qLower || qSpecial) return true;  // Stichwort-Suche filtert bereits
    const hay = [k.first_name, k.last_name, k.email, k.companies, k.responsibility].filter(Boolean).join(' ').toLowerCase();
    return hay.includes(qLower);
  };
  const contactsFiltered = contacts
    .filter(k => (buyerType ? k.buyer_type === buyerType : true))
    .filter(specialMatch)
    .filter(textMatch);
  const SPECIAL_LABEL = { decision: 'Entscheider', opt_in: 'Einwilligung', blocked: 'Nicht kontaktieren' };
  // v0.559: Der Buchstabe filtert jetzt schon in der Abfrage. Hier bleibt er
  // nur als Netz, falls eine ältere Antwort noch im Speicher liegt; doppelt
  // gefiltert schadet nicht, zu früh gefiltert hat geschadet.
  const contactsByLetter = byLetter(contactsFiltered, k => k.last_name || k.first_name || k.companies);
  const pageContacts = paginate(contactsByLetter);
  const totalPages = pageCount(contactsByLetter);

  const companiesByLetter = byLetter(companies, c => c.name);
  const pageCompanies = paginate(companiesByLetter);
  const totalPagesCompanies = pageCount(companiesByLetter);

  const azBtn = (a) => ({ fontSize: '0.72rem', fontWeight: 700, padding: '0.2rem 0.45rem', borderRadius: 6, cursor: 'pointer', border: `1px solid ${a ? C.navy : C.border}`, background: a ? C.navy : 'var(--f-papier)', color: a ? 'var(--f-papier)' : C.muted });
  const AZBar = () => (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3, marginBottom: '0.6rem', alignItems: 'center' }}>
      <button onClick={() => setLetter('')} style={azBtn(!letter)}>Alle</button>
      {'ABCDEFGHIJKLMNOPQRSTUVWXYZ#'.split('').map(L => (
        <button key={L} onClick={() => setLetter(L)} style={azBtn(letter === L)}>{L}</button>
      ))}
    </div>
  );
  const Pager = ({ total, count, word }) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem', marginTop: '0.7rem', fontSize: '0.8rem', color: C.muted }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span>Pro Seite:</span>
        {[10, 25, 50, 'all'].map(n => (
          <button key={n} onClick={() => setPageSize(n)} style={{ fontWeight: 700, padding: '0.2rem 0.55rem', borderRadius: 6, cursor: 'pointer', border: `1px solid ${pageSize === n ? C.navy : C.border}`, background: pageSize === n ? C.navy : 'var(--f-papier)', color: pageSize === n ? 'var(--f-papier)' : C.muted }}>{n === 'all' ? 'Alle' : n}</button>
        ))}
        <span style={{ marginLeft: 8 }}>{count} {word}{letter ? ` mit „${letter}"` : ''}</span>
      </div>
      {pageSize !== 'all' && total > 1 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page <= 1} style={{ padding: '0.25rem 0.7rem', borderRadius: 6, border: `1px solid ${C.border}`, background: 'var(--f-papier)', cursor: page <= 1 ? 'default' : 'pointer', color: page <= 1 ? 'var(--f-linie-stark)' : C.navy, fontWeight: 700 }}>Zurück</button>
          <span>Seite {page} / {total}</span>
          <button onClick={() => setPage(p => Math.min(total, p + 1))} disabled={page >= total} style={{ padding: '0.25rem 0.7rem', borderRadius: 6, border: `1px solid ${C.border}`, background: 'var(--f-papier)', cursor: page >= total ? 'default' : 'pointer', color: page >= total ? 'var(--f-linie-stark)' : C.navy, fontWeight: 700 }}>Weiter</button>
        </div>
      )}
    </div>
  );

  // v0.499: Nutzerkonten ohne CRM-Kontakt, und die Uebernahme auf Klick.
  const [kontenOhneKontakt, setKontenOhneKontakt] = useState([]);

  const load = useCallback(async () => {
    try {
      // v0.559: Der Buchstabe geht an den Server. Vorher filterte der Browser
      // in einer Liste, die bei 500 abgeschnitten war, und meldete bei „N"
      // wahrheitsgemäss null Treffer, weil in den ersten 500 Nachnamen kein N
      // vorkam. Ein Filter über einem abgeschnittenen Bestand ist eine Falle.
      const brief = letter ? `letter=${encodeURIComponent(letter)}` : '';
      const suche = q ? `q=${encodeURIComponent(q)}` : '';
      const kFrage = [suche, brief].filter(Boolean).join('&');
      const [s, c, k, ko] = await Promise.all([
        api.get('/crm/stats'),
        api.get(`/crm/companies${q ? `?q=${encodeURIComponent(q)}` : ''}`),
        api.get(`/crm/contacts${kFrage ? `?${kFrage}` : ''}`),
        // v0.499: Konten, zu denen es noch keinen Kontakt gibt. Sonst sucht
        // man jemanden, der sich selbst registriert hat, und findet nichts.
        api.get(`/crm/konten-ohne-kontakt${q ? `?q=${encodeURIComponent(q)}` : ''}`).catch(() => []),
      ]);
      setStats(s); setCompanies(c); setContacts(k); setKontenOhneKontakt(ko || []);
    } catch (e) { setMsg('Fehler: ' + e.message); }
  }, [q, letter]);
  useEffect(() => { load(); }, [load]);

  async function uebernehmen(u) {
    try {
      const r = await api.post(`/crm/contacts/from-user/${u.id}`, {});
      setMsg(r && r.created ? 'Kontakt aus dem Nutzerkonto angelegt.' : 'Kontakt bestand bereits.');
      await load();
    } catch (e) { setMsg('Fehler: ' + e.message); }
  }

  // Für Zuordnungen brauchen wir ALLE Kontakte und Unternehmen, nicht die
  // gefilterte Trefferliste. Sonst steht im Zuordnen-Feld nichts zur Auswahl,
  // sobald oben eine Suche aktiv ist.
  const [allContacts, setAllContacts] = useState([]);
  const [allCompanies, setAllCompanies] = useState([]);
  const loadPickers = useCallback(() => {
    api.get('/crm/contacts').then(d => setAllContacts(d || [])).catch(() => {});
    api.get('/crm/companies').then(d => setAllCompanies(d || [])).catch(() => {});
  }, []);
  useEffect(() => { loadPickers(); }, [loadPickers]);

  // Mandate + Funnel-Stufen einmalig laden (für die Zuordnung)
  useEffect(() => {
    api.get('/crm/deals').then(d => { setProjects(d.deals || []); setStages(d.stages || []); }).catch(() => {});
  }, []);

  // CRM IV: offene Selbstpflege-Änderungen (Freigabe-Workflow)
  const loadChanges = useCallback(() => {
    api.get('/crm/profile-changes').then(setChanges).catch(() => {});
  }, []);
  useEffect(() => { loadChanges(); }, [loadChanges]);

  // Unternehmen aus einer Kontaktzeile heraus öffnen
  async function openCompanyById(companyId) {
    if (!companyId) return;
    setTab('companies');
    try { setDetail(await api.get(`/crm/companies/${companyId}/detail`)); }
    catch (e) { setMsg('Unternehmen nicht gefunden: ' + e.message); }
  }

  // Selbstpflege-Link an einen Kontakt senden
  async function sendProfileLink(k) {
    if (!window.confirm(
      `Selbstpflege-Link an ${[k.first_name, k.last_name].filter(Boolean).join(' ')} (${k.email}) senden?\n\n` +
      `Der Kontakt sieht dann, welche Daten wir gespeichert haben, und kann sie selbst korrigieren, ` +
      `inklusive Branchen-/Regionenfokus, Ticketgröße und Kommunikationswunsch.`)) return;
    try {
      await api.post(`/crm/contacts/${k.id}/profile-link`, { requires_approval: false });
      show('Selbstpflege-Link versendet ✓');
    } catch (e) {
      if (e.code === 'PROFILE_LINK_RECENT' && window.confirm(`${e.message}\n\nTrotzdem erneut senden?`)) {
        try { await api.post(`/crm/contacts/${k.id}/profile-link`, { requires_approval: false, force: true }); show('Pflege-Link erneut versendet ✓'); }
        catch (e2) { show('Fehler: ' + e2.message); }
        return;
      }
      show('Fehler: ' + e.message);
    }
  }

  async function decideChange(id, action) {
    try {
      await api.post(`/crm/profile-changes/${id}/${action}`, {});
      show(action === 'approve' ? 'Änderung übernommen ✓' : 'Änderung abgelehnt');
      loadChanges(); load();
    } catch (e) { show('Fehler: ' + e.message); }
  }

  // Stabil halten (v0.507): Kinder haben show in ihren Effekt-Abhängigkeiten.
  // Eine neue Funktion je Render lud Board, Aufgaben und Kontaktakte bei jedem
  // Tastendruck neu und überschrieb ungespeicherte Eingaben im Drawer.
  const show = useCallback((m) => { setMsg(m); setTimeout(() => setMsg(''), 3500); }, []);

  async function openCompany(id) {
    try { setDetail(await api.get(`/crm/companies/${id}/detail`)); }
    catch (e) { show('Fehler: ' + e.message); }
  }

  function exportCsv(kind) {
    fetch(`/api/crm/export/${kind}`, { headers: { Authorization: `Bearer ${getToken()}` } })
      .then(r => r.ok ? r.blob() : Promise.reject(new Error('Export fehlgeschlagen')))
      .then(b => {
        const u = URL.createObjectURL(b); const a = document.createElement('a');
        a.href = u; a.download = kind === 'companies' ? 'CRM_Unternehmen.csv' : 'CRM_Kontakte.csv'; a.click();
        URL.revokeObjectURL(u);
      })
      .catch(e => show('Fehler: ' + e.message));
  }

  // ── Anschreiben einlesen ──────────────────────────────────────────────────
  async function invLesen() {
    setInvLaeuft(true); setInvMeldung('');
    try { setInvGelesen(await api.post('/crm/investoren/lesen', { text: invText })); }
    catch (e) { setInvMeldung('Fehler: ' + e.message); }
    setInvLaeuft(false);
  }
  async function invUebernehmen() {
    if (!invGelesen) return;
    setInvLaeuft(true);
    try {
      const d = await api.post('/crm/investoren/uebernehmen', {
        felder: invGelesen.felder,
        verteiler_uebernehmen: invVerteiler && !!(invGelesen.felder.verteiler && invGelesen.felder.verteiler.adresse),
      });
      setInvMeldung(`Angelegt: Unternehmen #${d.company_id}, Kontakt #${d.contact_id}`
        + (d.verteiler ? `, Verteiler-Einwilligung für ${d.verteiler.email} belegt.` : '.'));
      setInvGelesen(null); setInvText('');
      load();
    } catch (e) { setInvMeldung('Fehler: ' + e.message); }
    setInvLaeuft(false);
  }

  return (
    <div className="flaeche" style={{ padding: '2.5rem 1.5rem', minHeight: '100vh' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.5rem' }}>
        <div>
          <h1 style={{ fontSize: '1.7rem', fontWeight: 700, color: C.text, margin: 0 }}>CRM</h1>
          <p style={{ color: C.muted, fontSize: '0.875rem', margin: 0 }}>Unternehmen, Kontakte & Beziehungen</p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button onClick={() => setInviteOpen(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, background: 'var(--f-gut)', color: 'var(--f-papier)', border: 'none', borderRadius: 8, padding: '0.55rem 0.9rem', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer' }}>
            <Mail size={14} /> Kontakte einladen
          </button>
          <button onClick={openRecon} title="CRM-Kontakte mit den registrierten Nutzern abgleichen" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, background: C.card, color: C.navy, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.55rem 0.9rem', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer' }}>
            <Users size={14} /> Nutzer abgleichen
          </button>
          <button onClick={openInvitations} title="Status aller versendeten Einladungen sehen" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, background: C.card, color: C.navy, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.55rem 0.9rem', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer' }}>
            <Mail size={14} /> Einladungen
          </button>
          <button onClick={() => openInbox('all')} title="Geteilter Posteingang: alle Konversationen über alle Kontakte" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, background: C.card, color: C.navy, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.55rem 0.9rem', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer' }}>
            <Mail size={14} /> Posteingang
          </button>
          <button onClick={openNewsletter} title="Rundmail über alle aktuellen Mandate an eingewilligte oder alle Kontakte" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, background: C.card, color: C.navy, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.55rem 0.9rem', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer' }}>
            <Mail size={14} /> Newsletter
          </button>
          <button onClick={() => setImportListOpen(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, background: C.navy, color: 'var(--f-papier)', border: 'none', borderRadius: 8, padding: '0.55rem 0.9rem', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer' }}>
            <Upload size={14} /> Liste importieren (Excel)
          </button>
          <button onClick={() => setImportOpen(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, background: C.card, color: C.navy, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.55rem 0.9rem', fontSize: '0.82rem', fontWeight: 600, cursor: 'pointer' }}>
            <Upload size={14} /> Import (CSV)
          </button>
          <button onClick={() => { setInvOffen(true); setInvText(''); setInvGelesen(null); setInvMeldung(''); }}
            title="Vorstellungsmail einer Beteiligungsgesellschaft einlesen"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 5, background: C.card, color: C.navy, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.55rem 0.9rem', fontSize: '0.82rem', fontWeight: 600, cursor: 'pointer' }}>
            <Plus size={14} /> Anschreiben einlesen
          </button>
          <button onClick={() => exportCsv(tab === 'contacts' ? 'contacts' : 'companies')} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, background: C.card, color: C.navy, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.55rem 0.9rem', fontSize: '0.82rem', fontWeight: 600, cursor: 'pointer' }}>
            <Download size={14} /> Export
          </button>
          {tab !== 'funnel' && tab !== 'nachfolge' && (
            <button onClick={() => (tab === 'companies' ? setEditCompany({}) : setEditContact({}))} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, background: C.navy, color: 'var(--f-papier)', border: 'none', borderRadius: 8, padding: '0.55rem 1rem', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer' }}>
              <Plus size={14} /> {tab === 'companies' ? 'Unternehmen' : 'Kontakt'}
            </button>
          )}
        </div>
      </div>

      {msg && (
        <div style={{ background: msg.startsWith('Fehler') ? 'var(--f-rot-hell)' : 'var(--f-gut-hell)', color: msg.startsWith('Fehler') ? 'var(--f-rot)' : 'var(--f-gut)', borderRadius: 8, padding: '0.7rem 1rem', fontSize: '0.85rem', marginBottom: '1rem' }}>{msg}</div>
      )}

      {/* Kennzahlen */}
      {stats && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.8rem', marginBottom: '1.5rem' }}>
          {[
            ['Unternehmen', stats.companies, C.navy, () => { setTab('companies'); setDetail(null); }, tab === 'companies'],
            ['Kontakte', stats.contacts, C.accent, () => { setTab('contacts'); setSpecial(''); setBuyerType(''); setLetter(''); }, tab === 'contacts' && !special],
            ['Entscheider', stats.decision_makers, 'var(--f-primaer)', () => { setTab('contacts'); setSpecial('decision'); setBuyerType(''); setLetter(''); }, tab === 'contacts' && special === 'decision'],
            ['Einwilligung', stats.opt_in, 'var(--f-gut)', () => { setTab('contacts'); setSpecial('opt_in'); setBuyerType(''); setLetter(''); }, tab === 'contacts' && special === 'opt_in'],
            ['Nicht kontaktieren', stats.blocked, 'var(--f-rot)', () => { setTab('contacts'); setSpecial('blocked'); setBuyerType(''); setLetter(''); }, tab === 'contacts' && special === 'blocked'],
          ].map(([label, val, color, onClick, active]) => (
            <button key={label} onClick={onClick} title={`${label} anzeigen`} style={{
              textAlign: 'left', background: active ? `${color}0F` : C.card,
              border: `1.5px solid ${active ? color : C.border}`, borderRadius: 8, padding: '0.9rem 1rem', cursor: 'pointer',
              boxShadow: active ? `0 0 0 1px ${color}` : 'none', transition: 'all 0.12s',
            }}>
              <div style={{ fontSize: '1.5rem', fontWeight: 800, color }}>{val}</div>
              <div style={{ fontSize: '0.75rem', color: C.muted, fontWeight: 600 }}>{label}</div>
            </button>
          ))}
        </div>
      )}

      {/* Tabs + Suche */}
      <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap', marginBottom: '1rem' }}>
        <div style={{ display: 'flex', gap: '0.15rem', borderBottom: `1px solid ${C.border}`, flex: 1, minWidth: 240 }}>
          {[['companies', 'Unternehmen', Building2], ['contacts', 'Kontakte', Users], ['funnel', 'Deal-Funnel', KanbanSquare], ['nachfolge', 'Nachfolge', Users]].map(([key, label, Icon]) => (
            <button key={key} onClick={() => { setTab(key); setDetail(null); }} style={{
              display: 'inline-flex', alignItems: 'center', gap: 5, padding: '0.6rem 1.1rem', border: 'none', background: 'transparent',
              cursor: 'pointer', fontSize: '0.875rem', fontWeight: tab === key ? 700 : 400,
              color: tab === key ? C.navy : C.muted, borderBottom: tab === key ? `2px solid ${C.navy}` : '2px solid transparent',
            }}>
              <Icon size={14} /> {label}
            </button>
          ))}
        </div>
        <div style={{ position: 'relative', minWidth: 240 }}>
          <Search size={14} color={C.muted} style={{ position: 'absolute', left: 10, top: 11 }} />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Suchen…" style={{ ...INPUT, paddingLeft: 30 }} />
        </div>
      </div>

      {/* Unternehmen */}
      {tab === 'companies' && (
        <>
        {AZBar()}
        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.83rem' }}>
            <thead>
              <tr style={{ color: C.muted, textAlign: 'left' }}>
                <th style={{ padding: '0.7rem 1rem' }}>Unternehmen</th>
                <th style={{ padding: '0.7rem 0.5rem' }}>Art</th>
                <th style={{ padding: '0.7rem 0.5rem' }}>Branche / Region</th>
                <th style={{ padding: '0.7rem 0.5rem', textAlign: 'right' }}>Kontakte</th>
                <th style={{ padding: '0.7rem 1rem' }}></th>
              </tr>
            </thead>
            <tbody>
              {pageCompanies.map(c => (
                <tr key={c.id} onClick={() => openCompany(c.id)} style={{ borderTop: `1px solid ${C.border}`, cursor: 'pointer' }}>
                  <td style={{ padding: '0.7rem 1rem' }}>
                    <div style={{ fontWeight: 700, color: C.navy }}>{c.name}</div>
                    <div style={{ fontSize: '0.72rem', color: C.muted }}>
                      {[c.city, c.website].filter(Boolean).join(' · ')}
                      {c.parent_name && <> · Teil von <strong>{c.parent_name}</strong></>}
                    </div>
                  </td>
                  <td style={{ padding: '0.7rem 0.5rem', color: C.text }}>{c.sektor || c.company_type || 'k. A.'}</td>
                  <td style={{ padding: '0.7rem 0.5rem', color: C.muted }}>{[c.industry, c.region].filter(Boolean).join(' · ') || 'k. A.'}</td>
                  <td style={{ padding: '0.7rem 0.5rem', textAlign: 'right', fontWeight: 700 }}>{c.contact_count}</td>
                  <td style={{ padding: '0.7rem 1rem', textAlign: 'right' }}><ChevronRight size={14} color={C.muted} /></td>
                </tr>
              ))}
              {!pageCompanies.length && <tr><td colSpan={5} style={{ padding: '2rem', textAlign: 'center', color: C.muted }}>{companies.length ? 'Keine Unternehmen für diesen Filter.' : 'Noch keine Unternehmen. Legen Sie eines an oder importieren Sie eine CSV-Datei.'}</td></tr>}
            </tbody>
          </table>
        </div>
        {Pager({ total: totalPagesCompanies, count: companiesByLetter.length, word: 'Unternehmen' })}
        </>
      )}

      {/* CRM IV: Offene Selbstpflege-Änderungen zur Freigabe */}
      {tab === 'contacts' && changes.length > 0 && (
        <div style={{ background: 'var(--f-warn-hell)', border: '1px solid var(--f-linie-stark)', borderRadius: 10, padding: '1rem', marginBottom: '1rem' }}>
          <div style={{ fontSize: '0.75rem', fontWeight: 800, color: 'var(--f-warn)', letterSpacing: '0.05em', marginBottom: '0.6rem' }}>
            {changes.length} SELBSTPFLEGE-ÄNDERUNG(EN) WARTEN AUF FREIGABE
          </div>
          {changes.map(ch => {
            const diffs = Object.keys(ch.after || {}).filter(k => JSON.stringify(ch.after[k]) !== JSON.stringify((ch.before || {})[k]));
            return (
              <div key={ch.id} style={{ background: 'var(--f-papier)', border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.7rem 0.85rem', marginBottom: '0.4rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.85rem', color: C.navy }}>
                      {[ch.first_name, ch.last_name].filter(Boolean).join(' ')} <span style={{ fontWeight: 400, color: C.muted }}>{ch.email}</span>
                    </div>
                    {diffs.map(k => (
                      <div key={k} style={{ fontSize: '0.74rem', color: C.text, marginTop: 2 }}>
                        <strong>{k}:</strong>{' '}
                        <span style={{ color: 'var(--f-rot)', textDecoration: 'line-through' }}>{JSON.stringify((ch.before || {})[k]) || 'k. A.'}</span>{' → '}
                        <span style={{ color: 'var(--f-gut)', fontWeight: 700 }}>{JSON.stringify(ch.after[k])}</span>
                      </div>
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: '0.35rem' }}>
                    <button onClick={() => decideChange(ch.id, 'approve')} style={{ background: 'var(--f-gut-hell)', color: 'var(--f-gut)', border: 'none', borderRadius: 6, padding: '0.35rem 0.7rem', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}>Übernehmen</button>
                    <button onClick={() => decideChange(ch.id, 'reject')} style={{ background: 'var(--f-rot-hell)', color: 'var(--f-rot)', border: 'none', borderRadius: 6, padding: '0.35rem 0.7rem', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}>Ablehnen</button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Kontakte */}
      {tab === 'contacts' && (
        <>
        {activeSpecial && (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginBottom: '0.6rem', background: 'var(--f-weich)', border: '1px solid var(--f-linie-stark)', borderRadius: 20, padding: '0.3rem 0.7rem', fontSize: '0.78rem', color: 'var(--f-primaer)', fontWeight: 600 }}>
            Filter: {SPECIAL_LABEL[activeSpecial]} ({contactsFiltered.length})
            <button onClick={() => { setSpecial(''); if (qSpecial) setQ(''); }} title="Filter entfernen" style={{ background: 'none', border: 'none', color: 'var(--f-primaer)', cursor: 'pointer', fontWeight: 800, fontSize: '0.9rem', lineHeight: 1 }}>×</button>
          </div>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: '0.5rem', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.72rem', fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.03em' }}>Käufertyp</span>
          <button onClick={() => setBuyerType('')} style={azBtn(!buyerType)}>Alle</button>
          {Object.entries(BUYER_TYPE).map(([v, m]) => (
            <button key={v} onClick={() => setBuyerType(v)} style={azBtn(buyerType === v)}>{m.short}</button>
          ))}
        </div>
        {AZBar()}
        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.83rem' }}>
            <thead>
              <tr style={{ color: C.muted, textAlign: 'left' }}>
                <th style={{ padding: '0.7rem 1rem' }}>Name</th>
                <th style={{ padding: '0.7rem 0.5rem' }}>Unternehmen</th>
                <th style={{ padding: '0.7rem 0.5rem' }}>Kontakt</th>
                <th style={{ padding: '0.7rem 0.5rem' }}>DSGVO</th>
                <th style={{ padding: '0.7rem 0.5rem' }}>Mandat</th>
                <th style={{ padding: '0.7rem 1rem' }}></th>
              </tr>
            </thead>
            <tbody>
              {pageContacts.map(k => (
                <tr key={k.id} onClick={() => setDrawerContact(k.id)} style={{ borderTop: `1px solid ${C.border}`, cursor: 'pointer' }}>
                  <td style={{ padding: '0.7rem 1rem' }}>
                    <div style={{ fontWeight: 700, color: C.navy, display: 'flex', alignItems: 'center', gap: 5 }}>
                      {k.is_decision_maker === 1 && <Star size={12} color="var(--f-warn)" fill="var(--f-warn)" />}
                      {[k.title, k.first_name, k.last_name].filter(Boolean).join(' ')}
                    </div>
                    {k.responsibility && <div style={{ fontSize: '0.72rem', color: C.muted }}>{k.responsibility}</div>}
                    {k.buyer_type && BUYER_TYPE[k.buyer_type] && (
                      <span style={{ display: 'inline-block', marginTop: 3, background: BUYER_TYPE[k.buyer_type].bg, color: BUYER_TYPE[k.buyer_type].color, padding: '0.05rem 0.45rem', borderRadius: 20, fontSize: '0.66rem', fontWeight: 700 }}>{BUYER_TYPE[k.buyer_type].short}</span>
                    )}
                    {(k.source === 'phalanx-pool' || k.pool_contact_id) && (
                      k.linkedin_url ? (
                        <a href={/^https?:\/\//.test(k.linkedin_url) ? k.linkedin_url : `https://${k.linkedin_url}`} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()}
                          title="Aus dem Phalanx-Netzwerk · LinkedIn-Profil öffnen"
                          style={{ display: 'inline-block', marginTop: 3, marginLeft: 4, background: 'var(--f-weich)', color: 'var(--f-primaer)', padding: '0.05rem 0.45rem', borderRadius: 20, fontSize: '0.66rem', fontWeight: 700, textDecoration: 'none' }}>Phalanx-Netzwerk</a>
                      ) : (
                        <span title="Aus dem Phalanx-Netzwerk" style={{ display: 'inline-block', marginTop: 3, marginLeft: 4, background: 'var(--f-weich)', color: 'var(--f-primaer)', padding: '0.05rem 0.45rem', borderRadius: 20, fontSize: '0.66rem', fontWeight: 700 }}>Phalanx-Netzwerk</span>
                      )
                    )}
                  </td>
                  {/* Klick auf die Firma springt direkt in das Unternehmen */}
                  <td style={{ padding: '0.7rem 0.5rem', color: C.text }} onClick={e => e.stopPropagation()}>
                    {k.company_ids && k.companies ? (
                      <button
                        onClick={() => openCompanyById(String(k.company_ids).split(',')[0])}
                        title="Unternehmen öffnen"
                        style={{ background: 'none', border: 'none', padding: 0, color: C.accent, fontWeight: 600, cursor: 'pointer', textAlign: 'left', textDecoration: 'underline' }}>
                        {k.companies}
                      </button>
                    ) : (k.companies || 'k. A.')}
                  </td>
                  <td style={{ padding: '0.7rem 0.5rem', color: C.muted, fontSize: '0.76rem' }}>
                    {k.email && <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}><Mail size={11} /> {k.email}</div>}
                    {(k.mobile || k.phone) && <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}><Phone size={11} /> {k.mobile || k.phone}</div>}
                  </td>
                  <td style={{ padding: '0.7rem 0.5rem' }}>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      <Badge map={CONSENT} value={k.consent_status} />
                      {k.contact_status !== 'active' && <Badge map={STATUS} value={k.contact_status} />}
                    </div>
                  </td>
                  {/* Sprint 20: Kontakt einem Mandat mit Rolle & Funnel-Stufe zuordnen */}
                  <td style={{ padding: '0.7rem 0.5rem' }}>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      <button
                        onClick={(e) => { e.stopPropagation(); setAssign(k); }}
                        title="Diesem Kontakt ein Mandat zuordnen (Rolle & Funnel-Stufe)"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'var(--f-weich)', color: C.accent, border: `1px solid ${C.border}`, borderRadius: 6, padding: '0.28rem 0.55rem', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                        <KanbanSquare size={12} /> Zuordnen
                      </button>
                      {/* CRM IV: Kontakt seine Daten selbst pflegen lassen */}
                      <button
                        onClick={(e) => { e.stopPropagation(); sendProfileLink(k); }}
                        title="Selbstpflege-Link senden: der Kontakt prüft und aktualisiert seine Daten selbst"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'var(--f-gut-hell)', color: 'var(--f-gut)', border: '1px solid var(--f-linie-stark)', borderRadius: 6, padding: '0.28rem 0.55rem', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                        <Send size={12} /> Pflege-Link
                      </button>
                      <button
                        onClick={(e) => { e.stopPropagation(); openLinkedin(k); }}
                        title={k.linkedin_url ? 'LinkedIn-Profil ansehen' : 'Auf LinkedIn suchen und Profil hinterlegen'}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: k.linkedin_url ? 'var(--f-weich)' : 'var(--f-weich)', color: 'var(--f-primaer)', border: `1px solid ${k.linkedin_url ? 'var(--f-linie-stark)' : C.border}`, borderRadius: 6, padding: '0.28rem 0.55rem', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                        <Linkedin size={12} /> {k.linkedin_url ? 'LinkedIn' : 'Suchen'}
                      </button>
                    </div>
                  </td>
                  <td style={{ padding: '0.7rem 1rem', textAlign: 'right' }}><ChevronRight size={14} color={C.muted} /></td>
                </tr>
              ))}
              {!pageContacts.length && <tr><td colSpan={6} style={{ padding: '2rem', textAlign: 'center', color: C.muted }}>{contacts.length ? 'Keine Kontakte für diesen Filter.' : 'Noch keine Kontakte.'}</td></tr>}
            </tbody>
          </table>
        </div>

        {/* ── Konten ohne Kontakt (v0.499) ────────────────────────────────────
            Wer sich selbst registriert, wird ein Nutzerkonto, kein
            CRM-Kontakt. Das ist richtig so, war aber unsichtbar: Man suchte
            jemanden und fand nichts. Jetzt steht er hier, mit einem Knopf.
            Angelegt wird nur auf Klick, niemand landet ungefragt im CRM. */}
        {kontenOhneKontakt.length > 0 && (
          <div style={{ marginTop: '1rem', background: 'var(--f-warn-hell)', border: '1px solid var(--f-linie-stark)', borderRadius: 10, padding: '0.9rem 1.1rem' }}>
            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--f-warn)', marginBottom: '0.2rem' }}>
              {kontenOhneKontakt.length === 1
                ? 'Ein Nutzerkonto ohne Kontakt im CRM'
                : `${kontenOhneKontakt.length} Nutzerkonten ohne Kontakt im CRM`}
            </div>
            <div style={{ fontSize: '0.76rem', color: 'var(--f-warn)', marginBottom: '0.7rem', lineHeight: 1.55 }}>
              Diese Personen haben sich selbst auf der Plattform registriert. Sie erscheinen erst im CRM, wenn Sie sie übernehmen.
            </div>
            {kontenOhneKontakt.slice(0, 10).map(u => (
              <div key={u.id} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '0.4rem 0', borderTop: '1px solid var(--f-linie-stark)', flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 200 }}>
                  <div style={{ fontWeight: 700, color: C.navy, fontSize: '0.85rem' }}>{[u.first_name, u.last_name].filter(Boolean).join(' ') || u.email}</div>
                  <div style={{ fontSize: '0.74rem', color: C.muted }}>{[u.email, u.company].filter(Boolean).join(' · ')}</div>
                </div>
                <button onClick={() => uebernehmen(u)} style={{ background: C.navy, color: 'var(--f-papier)', border: 'none', borderRadius: 7, padding: '0.4rem 0.9rem', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}>
                  Als Kontakt übernehmen
                </button>
              </div>
            ))}
            {kontenOhneKontakt.length > 10 && (
              <div style={{ fontSize: '0.74rem', color: 'var(--f-warn)', marginTop: '0.5rem' }}>
                … und {kontenOhneKontakt.length - 10} weitere. Suchen Sie nach Name oder Adresse, um sie einzeln zu finden.
              </div>
            )}
          </div>
        )}
        {Pager({ total: totalPages, count: contactsByLetter.length, word: 'Kontakt(e)' })}
        </>
      )}

      {/* Sprint 20: Sell-Side-Funnel je Mandat (Longlist → Closing) */}
      {tab === 'funnel' && <DealFunnelBoard show={show} />}
      {tab === 'nachfolge' && <SuccessionFunnel />}
      {invOffen && (
        <div onClick={() => setInvOffen(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', zIndex: 70, padding: '2rem 1rem', overflowY: 'auto' }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--f-papier)', borderRadius: 12, padding: '1.5rem', width: 'min(820px, 100%)' }}>
            <h3 style={{ margin: '0 0 0.3rem', color: C.navy }}>Anschreiben einlesen</h3>
            <p style={{ margin: '0 0 1rem', fontSize: '0.84rem', color: C.muted, lineHeight: 1.55 }}>
              Fügen Sie die Vorstellungsmail ein. Es wird zuerst nur gelesen und angezeigt, was erkannt wurde,
              mit der Zeile, aus der es stammt. Übernommen wird nichts, bevor Sie es bestätigt haben.
            </p>
            <textarea value={invText} onChange={(e) => setInvText(e.target.value)} rows={10}
              placeholder="Text der E-Mail einfügen"
              style={{ width: '100%', padding: '0.6rem 0.8rem', border: `1px solid ${C.border}`, borderRadius: 8, fontSize: '0.82rem', fontFamily: 'inherit', boxSizing: 'border-box', resize: 'vertical' }} />
            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.7rem' }}>
              <button onClick={invLesen} disabled={invLaeuft || invText.trim().length < 40}
                style={{ background: C.navy, color: 'var(--f-papier)', border: 'none', borderRadius: 8, padding: '0.5rem 1rem', fontSize: '0.83rem', fontWeight: 700, cursor: 'pointer' }}>
                {invLaeuft ? 'Einen Moment…' : 'Lesen'}
              </button>
              <button onClick={() => setInvOffen(false)} style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer', fontSize: '0.83rem' }}>Schließen</button>
            </div>

            {invMeldung && <div style={{ marginTop: '0.8rem', fontSize: '0.83rem', color: invMeldung.startsWith('Fehler') ? 'var(--f-rot)' : 'var(--f-gut)' }}>{invMeldung}</div>}

            {invGelesen && (
              <div style={{ marginTop: '1.2rem', borderTop: `1px solid ${C.border}`, paddingTop: '1rem' }}>
                {invGelesen.offen.length > 0 && (
                  <div style={{ background: 'var(--f-warn-hell)', border: '1px solid var(--f-linie-stark)', borderRadius: 8, padding: '0.6rem 0.8rem', fontSize: '0.8rem', color: 'var(--f-warn)', marginBottom: '0.8rem' }}>
                    <strong>Nicht erkannt, bitte selbst ergänzen:</strong>
                    <ul style={{ margin: '0.3rem 0 0', paddingLeft: '1.1rem' }}>
                      {invGelesen.offen.map((o, i) => <li key={i}>{o}</li>)}
                    </ul>
                  </div>
                )}
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                  <tbody>
                    {[
                      ['Firma', invGelesen.felder.firma],
                      ['Person', invGelesen.felder.person],
                      ['E-Mail', invGelesen.felder.email],
                      ['Telefon', invGelesen.felder.telefon],
                      ['Webseite', invGelesen.felder.website],
                      ['Anschrift', invGelesen.felder.anschrift && { wert: `${invGelesen.felder.anschrift.strasse}, ${invGelesen.felder.anschrift.plz} ${invGelesen.felder.anschrift.ort}`, beleg: invGelesen.felder.anschrift.beleg }],
                      ['Geschäftsführung', invGelesen.felder.geschaeftsfuehrer],
                      ['Sektor', invGelesen.felder.sektor && { wert: invGelesen.felder.sektor.text + (invGelesen.felder.sektor.wert ? ` → ${invGelesen.felder.sektor.wert}` : ' (nicht im Vokabular)'), beleg: invGelesen.felder.sektor.beleg }],
                      ['Region', invGelesen.felder.regionen && { wert: invGelesen.felder.regionen.text + (invGelesen.felder.regionen.werte.length ? ` → ${invGelesen.felder.regionen.werte.join(', ')}` : ' (nicht im Vokabular)'), beleg: invGelesen.felder.regionen.beleg }],
                      ['Umsatz', invGelesen.felder.umsatz && { wert: `${invGelesen.felder.umsatz.von} bis ${invGelesen.felder.umsatz.bis ?? '?'} Mio. EUR`, beleg: invGelesen.felder.umsatz.beleg }],
                      ['EBITDA', invGelesen.felder.ebitda && { wert: `${invGelesen.felder.ebitda.von} bis ${invGelesen.felder.ebitda.bis ?? '?'} Mio. EUR`, beleg: invGelesen.felder.ebitda.beleg }],
                    ].filter(([, v]) => v).map(([k, v]) => (
                      <tr key={k} style={{ borderBottom: `1px solid ${C.border}` }}>
                        <td style={{ padding: '0.4rem 0.6rem 0.4rem 0', color: C.muted, whiteSpace: 'nowrap', verticalAlign: 'top', width: 140 }}>{k}</td>
                        <td style={{ padding: '0.4rem 0' }}>
                          <div style={{ fontWeight: 600, color: C.navy }}>{v.wert}</div>
                          {v.beleg && <div style={{ fontSize: '0.72rem', color: C.muted, marginTop: 2 }}>aus: {v.beleg.slice(0, 160)}</div>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {invGelesen.felder.verteiler && invGelesen.felder.verteiler.adresse && (
                  <div style={{ marginTop: '0.9rem', background: 'var(--f-gut-hell)', border: '1px solid var(--f-linie-stark)', borderRadius: 8, padding: '0.7rem 0.85rem', fontSize: '0.82rem', color: 'var(--f-gut)', lineHeight: 1.55 }}>
                    <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer' }}>
                      <input type="checkbox" checked={invVerteiler} onChange={(e) => setInvVerteiler(e.target.checked)} style={{ marginTop: 3 }} />
                      <span>
                        In den Verteiler aufnehmen: <strong>{invGelesen.felder.verteiler.adresse}</strong>.
                        Der Wortlaut der Bitte wird als Beleg gespeichert. Nur die hier genannte Adresse wird
                        aufgenommen, nicht die des Absenders.
                        <span style={{ display: 'block', fontSize: '0.74rem', marginTop: 4, opacity: 0.85 }}>„{invGelesen.felder.verteiler.beleg}"</span>
                      </span>
                    </label>
                  </div>
                )}

                {(invGelesen.dubletten.firmen.length > 0 || invGelesen.dubletten.kontakte.length > 0) && (
                  <div style={{ marginTop: '0.9rem', background: 'var(--f-rot-hell)', border: '1px solid var(--f-linie-stark)', borderRadius: 8, padding: '0.7rem 0.85rem', fontSize: '0.82rem', color: 'var(--f-rot)', lineHeight: 1.55 }}>
                    <strong>Mögliche Dubletten.</strong> Zusammengeführt wird nichts, das entscheiden Sie.
                    <ul style={{ margin: '0.3rem 0 0', paddingLeft: '1.1rem' }}>
                      {invGelesen.dubletten.firmen.map((d) => <li key={'f' + d.id}>Unternehmen #{d.id}: {d.name}{d.city ? `, ${d.city}` : ''}</li>)}
                      {invGelesen.dubletten.kontakte.map((d) => <li key={'k' + d.id}>Kontakt #{d.id}: {d.first_name} {d.last_name} ({d.email})</li>)}
                    </ul>
                  </div>
                )}

                <button onClick={invUebernehmen} disabled={invLaeuft}
                  style={{ marginTop: '1rem', background: 'var(--f-gut)', color: 'var(--f-papier)', border: 'none', borderRadius: 8, padding: '0.55rem 1.1rem', fontSize: '0.85rem', fontWeight: 700, cursor: 'pointer' }}>
                  {invLaeuft ? 'Einen Moment…' : 'So übernehmen'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {detail && (
        <CompanyDetail
          data={detail}
          companies={companies}
          onClose={() => setDetail(null)}
          onChanged={() => { openCompany(detail.company.id); load(); }}
          onMerged={() => { setDetail(null); load(); }}
          onEdit={() => setEditCompany(detail.company)}
          onEditContact={(k) => setEditContact(k)}
          contactsAll={allContacts.length ? allContacts : contacts}
          show={show}
        />
      )}
      {drawerContact && (
        <ContactDrawer contactId={drawerContact} initialTab={drawerTab} onClose={() => { setDrawerContact(null); setDrawerTab(undefined); }} onChanged={load} show={show} />
      )}
      {editCompany && <CompanyForm company={editCompany} companies={companies} onClose={() => setEditCompany(null)} onSaved={() => { setEditCompany(null); load(); show('Gespeichert ✓'); }} />}
      {editContact && <ContactForm contact={editContact} companies={companies} projects={projects} onClose={() => setEditContact(null)} onSaved={() => { setEditContact(null); load(); show('Gespeichert ✓'); }} />}
      {importOpen && <ImportModal onClose={() => setImportOpen(false)} onDone={(r) => { setImportOpen(false); load(); show(`Import: ${r.created} angelegt, ${r.skipped} übersprungen (Dubletten)`); }} />}
      {importListOpen && <ImportListModal onClose={() => setImportListOpen(false)} onDone={() => load()} show={show} />}
      {inviteOpen && <InviteContactsModal onClose={() => setInviteOpen(false)} onDone={() => load()} />}
      {assign && <AssignDealModal contact={assign} projects={projects} stages={stages} onClose={() => setAssign(null)} show={show} />}

      {/* Geteilter Posteingang: Konversationen über alle Kontakte */}
      {nlOpen && (
        <div onClick={() => setNlOpen(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 400, padding: '1rem' }}>
          <div onClick={e => e.stopPropagation()} style={{ background: 'var(--f-papier)', borderRadius: 12, padding: '1.5rem', maxWidth: 640, width: '100%', maxHeight: '88vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
              <strong style={{ color: C.navy, fontSize: '1.05rem' }}>Newsletter über aktuelle Mandate</strong>
              <button onClick={() => setNlOpen(false)} style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <p style={{ color: C.muted, fontSize: '0.82rem', margin: '0 0 0.9rem' }}>Widersprüche (Opt-out) werden immer ausgeschlossen. Text und Betreff sind im Admin unter Mailvorlagen editierbar.</p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '0.9rem' }}>
              {[
                ['consented', 'Eingewilligte Kontakte', 'Hinweis auf die aktuellen Mandate, Button führt in den Marktplatz.'],
                ['reconsent', 'Alle Kontakte: Zugang bestätigen', 'Bitte um (erneute) Einwilligung mit persönlichem Registrierungslink (DSGVO-Double-Opt-in).'],
              ].map(([val, title, desc]) => (
                <label key={val} onClick={() => { setNlAudience(val); loadNlPreview(val, nlSince, nlFocus); }} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '0.7rem 0.9rem', border: `1px solid ${nlAudience === val ? C.accent : C.border}`, background: nlAudience === val ? 'var(--f-weich)' : 'var(--f-papier)', borderRadius: 10, cursor: 'pointer' }}>
                  <input type="radio" checked={nlAudience === val} readOnly style={{ marginTop: 3 }} />
                  <div>
                    <div style={{ fontWeight: 700, color: C.navy, fontSize: '0.88rem' }}>{title}</div>
                    <div style={{ fontSize: '0.78rem', color: C.muted }}>{desc}</div>
                  </div>
                </label>
              ))}
            </div>

            <label onClick={() => { const nv = nlSince ? 0 : 42; setNlSince(nv); loadNlPreview(nlAudience, nv, nlFocus); }} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '0.6rem 0.9rem', marginBottom: '0.6rem', border: `1px solid ${nlSince ? C.accent : C.border}`, background: nlSince ? 'var(--f-weich)' : 'var(--f-papier)', borderRadius: 10, cursor: 'pointer' }}>
              <input type="checkbox" checked={!!nlSince} readOnly />
              <span style={{ fontSize: '0.82rem', color: C.navy, fontWeight: 700 }}>Nur neue Kontakte der letzten 6 Wochen</span>
              <span style={{ fontSize: '0.76rem', color: C.muted }}>(für ein Re-Invite frischer Leads)</span>
            </label>

            <label onClick={() => { const nv = !nlFocus; setNlFocus(nv); loadNlPreview(nlAudience, nlSince, nv); }} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '0.6rem 0.9rem', marginBottom: '0.9rem', border: `1px solid ${nlFocus ? C.accent : C.border}`, background: nlFocus ? 'var(--f-weich)' : 'var(--f-papier)', borderRadius: 10, cursor: 'pointer' }}>
              <input type="checkbox" checked={nlFocus} readOnly />
              <span style={{ fontSize: '0.82rem', color: C.navy, fontWeight: 700 }}>Cavendish im Fokus</span>
              <span style={{ fontSize: '0.76rem', color: C.muted }}>(Cavendish als Aufmacher, FARADAY und CUDD anteasern)</span>
            </label>

            {nlBusy && !nlPreview ? <div style={{ color: C.muted, padding: '1rem', textAlign: 'center' }}>Vorschau wird geladen…</div> : nlPreview && (
              <div>
                <div style={{ display: 'flex', gap: '0.8rem', flexWrap: 'wrap', marginBottom: '0.6rem' }}>
                  <span style={{ fontSize: '0.82rem', color: C.text }}><strong>{nlPreview.send}</strong> Empfänger</span>
                  <span style={{ fontSize: '0.82rem', color: C.muted }}>{nlPreview.skip} ohne Ansprache</span>
                  <span style={{ fontSize: '0.82rem', color: C.muted }}>{nlPreview.mandates} Mandate</span>
                </div>
                <div style={{ fontSize: '0.82rem', color: C.navy, marginBottom: '0.4rem' }}><strong>Betreff:</strong> {nlPreview.subject}</div>
                <div style={{ border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.9rem', maxHeight: '34vh', overflowY: 'auto', background: 'var(--f-papier)' }} dangerouslySetInnerHTML={{ __html: nlPreview.previewHtml }} />
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '1rem' }}>
              <button onClick={() => setNlOpen(false)} style={{ background: 'var(--f-papier)', color: C.navy, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.55rem 1rem', fontSize: '0.85rem', fontWeight: 700, cursor: 'pointer' }}>Abbrechen</button>
              <button onClick={sendNewsletter} disabled={nlBusy || !nlPreview || !nlPreview.send} style={{ background: (nlBusy || !nlPreview || !nlPreview.send) ? 'var(--f-leiser)' : 'var(--f-gut)', color: 'var(--f-papier)', border: 'none', borderRadius: 8, padding: '0.55rem 1.1rem', fontSize: '0.85rem', fontWeight: 700, cursor: (nlBusy || !nlPreview || !nlPreview.send) ? 'default' : 'pointer' }}>{nlBusy ? 'Bitte warten…' : `An ${nlPreview ? nlPreview.send : 0} senden`}</button>
            </div>
          </div>
        </div>
      )}

      {inboxOpen && (
        <div onClick={() => setInboxOpen(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 400, padding: '1rem' }}>
          <div onClick={e => e.stopPropagation()} style={{ background: 'var(--f-papier)', borderRadius: 12, padding: '1.5rem', maxWidth: 700, width: '100%', maxHeight: '85vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem' }}>
              <strong style={{ color: C.navy, fontSize: '1.05rem' }}>Posteingang</strong>
              <button onClick={() => setInboxOpen(false)} style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div style={{ display: 'flex', gap: '0.4rem', marginBottom: '0.9rem' }}>
              <button onClick={() => openInbox('all')} style={{ background: inboxFilter === 'all' ? C.navy : 'var(--f-papier)', color: inboxFilter === 'all' ? 'var(--f-papier)' : C.navy, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.35rem 0.8rem', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer' }}>Alle{inbox ? ` (${inbox.total})` : ''}</button>
              <button onClick={() => openInbox('open')} style={{ background: inboxFilter === 'open' ? C.navy : 'var(--f-papier)', color: inboxFilter === 'open' ? 'var(--f-papier)' : C.navy, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.35rem 0.8rem', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer' }}>Antwort offen{inbox ? ` (${inbox.open})` : ''}</button>
            </div>
            {!inbox ? <div style={{ color: C.muted, padding: '1.5rem', textAlign: 'center' }}>Wird geladen…</div> : (
              inbox.conversations.length === 0 ? <div style={{ color: C.muted, padding: '1.5rem', textAlign: 'center' }}>Keine Konversationen.</div> : (
                <div>
                  {inbox.conversations.map(c => (
                    <div key={c.contact_id} onClick={() => openConversation(c.contact_id)} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '0.6rem 0.5rem', borderBottom: `1px solid ${C.border}`, cursor: 'pointer' }}>
                      <div style={{ width: 8, height: 8, borderRadius: '50%', marginTop: 6, flexShrink: 0, background: c.needs_reply ? 'var(--f-rot)' : 'var(--f-linie-stark)' }} title={c.needs_reply ? 'Antwort offen' : 'Beantwortet'} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                          <span style={{ fontWeight: 700, color: C.text, fontSize: '0.86rem' }}>{c.name}</span>
                          <span style={{ fontSize: '0.7rem', color: C.muted, whiteSpace: 'nowrap' }}>{c.last_ts ? new Date(c.last_ts).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''}</span>
                        </div>
                        <div style={{ fontSize: '0.75rem', color: C.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          <span style={{ fontWeight: 700, color: c.last_direction === 'in' ? 'var(--f-gut)' : C.accent }}>{c.last_direction === 'in' ? 'Eingang' : 'Ausgang'}</span>
                          {c.codename ? ` · ${c.codename}` : ''}{c.last_subject ? ` · ${c.last_subject}` : ''}{c.last_snippet ? ` · ${c.last_snippet}` : ''}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )
            )}
          </div>
        </div>
      )}

      {/* Einladungs-Übersicht (Status je Einladung) */}
      {invOpen && (
        <div onClick={() => setInvOpen(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 400, padding: '1rem' }}>
          <div onClick={e => e.stopPropagation()} style={{ background: 'var(--f-papier)', borderRadius: 12, padding: '1.5rem', maxWidth: 680, width: '100%', maxHeight: '85vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem' }}>
              <strong style={{ color: C.navy, fontSize: '1.05rem' }}>Einladungen und Status</strong>
              <button onClick={() => setInvOpen(false)} style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer' }}><X size={18} /></button>
            </div>
            {!inv ? <div style={{ color: C.muted, padding: '1.5rem', textAlign: 'center' }}>Wird geladen…</div> : (
              <>
                <div style={{ fontSize: '0.8rem', color: C.muted, marginBottom: '0.8rem' }}>
                  Eine Einladung erscheint erst im Netzwerk und Funnel, wenn die Person eingewilligt UND ein Konto angelegt hat (Status „Registriert"). Solange steht sie hier unter „Eingeladen" oder „Geöffnet".
                </div>
                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
                  {[['invited', 'Eingeladen', 'var(--f-leise)'], ['opened', 'Geöffnet', 'var(--f-primaer)'], ['consented', 'Eingewilligt', 'var(--f-primaer)'], ['registered', 'Registriert', 'var(--f-gut)'], ['declined', 'Abgelehnt', 'var(--f-rot)'], ['expired', 'Abgelaufen', 'var(--f-warn)']].map(([k, l, col]) => (
                    <div key={k} style={{ border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.4rem 0.7rem', minWidth: 84 }}>
                      <div style={{ fontSize: '1.2rem', fontWeight: 800, color: col }}>{inv.funnel?.[k] || 0}</div>
                      <div style={{ fontSize: '0.68rem', color: C.muted, fontWeight: 600 }}>{l}</div>
                    </div>
                  ))}
                </div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                  <thead><tr style={{ textAlign: 'left', color: C.muted }}>
                    <th style={{ padding: '0.4rem 0.5rem' }}>Name</th><th style={{ padding: '0.4rem 0.5rem' }}>E-Mail</th><th style={{ padding: '0.4rem 0.5rem' }}>Zweck</th><th style={{ padding: '0.4rem 0.5rem' }}>Status</th>
                  </tr></thead>
                  <tbody>
                    {(inv.invitations || []).map(i => {
                      const map = { invited: ['Eingeladen', 'var(--f-leise)'], opened: ['Geöffnet', 'var(--f-primaer)'], consented: ['Eingewilligt', 'var(--f-primaer)'], registered: ['Registriert', 'var(--f-gut)'], declined: ['Abgelehnt', 'var(--f-rot)'], expired: ['Abgelaufen', 'var(--f-warn)'], revoked: ['Zurückgezogen', 'var(--f-rot)'] };
                      const [lbl, col] = map[i.status] || [i.status, C.muted];
                      return (
                        <tr key={i.id} style={{ borderTop: `1px solid ${C.border}` }}>
                          <td style={{ padding: '0.45rem 0.5rem', fontWeight: 600, color: C.text }}>{[i.first_name, i.last_name].filter(Boolean).join(' ') || 'k. A.'}</td>
                          <td style={{ padding: '0.45rem 0.5rem', color: C.muted }}>{i.email}</td>
                          <td style={{ padding: '0.45rem 0.5rem', color: C.muted }}>{i.purpose === 'successor' ? 'Nachfolge' : 'Plattform'}</td>
                          <td style={{ padding: '0.45rem 0.5rem' }}><span style={{ background: `${col}18`, color: col, fontSize: '0.72rem', fontWeight: 700, padding: '0.1rem 0.5rem', borderRadius: 20 }}>{lbl}</span></td>
                        </tr>
                      );
                    })}
                    {(inv.invitations || []).length === 0 && <tr><td colSpan={4} style={{ padding: '1.5rem', textAlign: 'center', color: C.muted }}>Noch keine Einladungen versendet.</td></tr>}
                  </tbody>
                </table>
              </>
            )}
          </div>
        </div>
      )}

      {/* Abgleich CRM-Kontakte ↔ registrierte Nutzer */}
      {reconOpen && (
        <div onClick={() => setReconOpen(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 400, padding: '1rem' }}>
          <div onClick={e => e.stopPropagation()} style={{ background: 'var(--f-papier)', borderRadius: 12, padding: '1.5rem', maxWidth: 620, width: '100%', maxHeight: '85vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
              <strong style={{ color: C.navy, fontSize: '1.05rem' }}>Kontakte und Nutzer abgleichen</strong>
              <button onClick={() => setReconOpen(false)} style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer' }}><X size={18} /></button>
            </div>
            {!recon ? <div style={{ color: C.muted, padding: '1.5rem', textAlign: 'center' }}>Wird geladen…</div> : (
              <>
                <div style={{ fontSize: '0.82rem', color: C.muted, marginBottom: '1rem' }}>
                  „Einwilligung" zählt CRM-Kontakte mit Opt-in ({recon.opt_in_total}), „Registrierte Nutzer" zählt Konten ({recon.users_total}). Das sind zwei getrennte Bestände. Hier sehen Sie die Abweichler und können sie angleichen.
                </div>

                {/* Nutzer ohne Kontakt */}
                <div style={{ marginBottom: '1.1rem' }}>
                  <div style={{ fontWeight: 700, color: C.navy, fontSize: '0.88rem', marginBottom: '0.4rem' }}>Registrierte Nutzer ohne CRM-Kontakt ({recon.users_without_contact.length})</div>
                  {recon.users_without_contact.length === 0 ? <div style={{ fontSize: '0.8rem', color: C.muted }}>Keine. Alle Nutzer haben einen Kontakt.</div> : recon.users_without_contact.map(u => (
                    <div key={u.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '0.45rem 0', borderBottom: `1px solid ${C.border}` }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '0.83rem', fontWeight: 600, color: C.text }}>{[u.first_name, u.last_name].filter(Boolean).join(' ') || u.email}</div>
                        <div style={{ fontSize: '0.72rem', color: C.muted }}>{u.email}{u.company ? ` · ${u.company}` : ''} · {u.role}</div>
                      </div>
                      <button onClick={() => createFromUser(u.id)} style={{ background: C.navy, color: 'var(--f-papier)', border: 'none', borderRadius: 7, padding: '0.35rem 0.7rem', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>Als Kontakt anlegen</button>
                    </div>
                  ))}
                </div>

                {/* Kontakte, die nur verknüpft werden müssen: einzeln einsehbar */}
                {recon.unlinked_matchable.length > 0 && (
                  <div style={{ marginBottom: '1.1rem', background: 'var(--f-weich)', border: '1px solid var(--f-linie-stark)', borderRadius: 8, padding: '0.7rem 0.9rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: '0.5rem' }}>
                      <div style={{ fontSize: '0.82rem', color: 'var(--f-primaer)' }}><strong>{recon.unlinked_matchable.length}</strong> Kontakt(e) haben ein Konto, sind aber noch nicht damit verknüpft.</div>
                      <button onClick={linkAll} disabled={reconBusy} style={{ background: 'var(--f-primaer)', color: 'var(--f-papier)', border: 'none', borderRadius: 7, padding: '0.35rem 0.8rem', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer' }}>{reconBusy ? 'Verknüpfe…' : 'Alle verknüpfen'}</button>
                    </div>
                    {recon.unlinked_matchable.map(k => (
                      <div key={k.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '0.4rem 0', borderTop: '1px solid var(--f-weich)' }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: '0.82rem', fontWeight: 600, color: C.text }}>{[k.first_name, k.last_name].filter(Boolean).join(' ') || k.email}</div>
                          <div style={{ fontSize: '0.71rem', color: C.muted }}>
                            {k.email} · Konto: {k.account_name || 'k. A.'}{k.account_role ? ` (${k.account_role})` : ''}{k.account_count > 1 ? ` · ${k.account_count} Konten, bitte manuell` : ''}
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                          <button onClick={() => { setReconOpen(false); setDrawerContact(k.id); }} style={{ background: 'var(--f-papier)', color: C.navy, border: `1px solid ${C.border}`, borderRadius: 7, padding: '0.32rem 0.6rem', fontSize: '0.73rem', fontWeight: 700, cursor: 'pointer' }}>Öffnen</button>
                          <button onClick={() => linkOne(k.id)} disabled={k.account_count > 1} title={k.account_count > 1 ? 'Mehrere Konten, bitte im Kontakt manuell zuordnen' : 'Diesen Kontakt mit dem Konto verknüpfen'} style={{ background: k.account_count > 1 ? 'var(--f-linie-stark)' : 'var(--f-primaer)', color: 'var(--f-papier)', border: 'none', borderRadius: 7, padding: '0.32rem 0.7rem', fontSize: '0.73rem', fontWeight: 700, cursor: k.account_count > 1 ? 'default' : 'pointer' }}>Verknüpfen</button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Kontakte mit Einwilligung ohne Konto */}
                <div>
                  <div style={{ fontWeight: 700, color: C.navy, fontSize: '0.88rem', marginBottom: '0.4rem' }}>Kontakte mit Einwilligung ohne Nutzerkonto ({recon.contacts_without_account.length})</div>
                  <div style={{ fontSize: '0.74rem', color: C.muted, marginBottom: '0.4rem' }}>Diese haben zugestimmt, aber noch kein Konto angelegt. Das ist normal und erklärt, warum es mehr Einwilligungen als Nutzer geben kann.</div>
                  {recon.contacts_without_account.length === 0 ? <div style={{ fontSize: '0.8rem', color: C.muted }}>Keine.</div> : recon.contacts_without_account.map(k => (
                    <div key={k.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '0.4rem 0', borderBottom: `1px solid ${C.border}` }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '0.83rem', fontWeight: 600, color: C.text }}>{[k.first_name, k.last_name].filter(Boolean).join(' ') || k.email}</div>
                        <div style={{ fontSize: '0.72rem', color: C.muted }}>{k.email}{k.company ? ` · ${k.company}` : ''}</div>
                      </div>
                      <button onClick={() => { setReconOpen(false); setDrawerContact(k.id); }} style={{ background: 'var(--f-papier)', color: C.navy, border: `1px solid ${C.border}`, borderRadius: 7, padding: '0.35rem 0.7rem', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>Öffnen</button>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* LinkedIn-Profil ansehen / recherchieren */}
      {liContact && (
        <div onClick={() => setLiContact(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 400 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: 'var(--f-papier)', borderRadius: 12, padding: '1.5rem', maxWidth: 480, width: '92%' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: '0.3rem' }}>
              <Linkedin size={20} color="var(--f-primaer)" />
              <strong style={{ color: C.navy, fontSize: '1rem' }}>{liName(liContact)}</strong>
            </div>
            <div style={{ fontSize: '0.8rem', color: C.muted, marginBottom: '1rem' }}>{liContact.companies || 'Unternehmen k. A.'}{liContact.email ? ` · ${liContact.email}` : ''}</div>

            {liContact.linkedin_url ? (
              <div style={{ border: `1px solid ${C.border}`, borderRadius: 10, padding: '0.9rem', marginBottom: '1rem', background: C.bg }}>
                <div style={{ fontSize: '0.75rem', color: C.muted, marginBottom: 4 }}>Hinterlegtes Profil</div>
                <div style={{ fontSize: '0.82rem', color: C.accent, wordBreak: 'break-all', marginBottom: '0.7rem' }}>{liContact.linkedin_url}</div>
                <a href={normLi(liContact.linkedin_url)} target="_blank" rel="noopener noreferrer"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--f-primaer)', color: 'var(--f-papier)', borderRadius: 8, padding: '0.5rem 0.9rem', fontSize: '0.83rem', fontWeight: 700, textDecoration: 'none' }}>
                  <Linkedin size={14} /> Profil in neuem Tab öffnen
                </a>
                <div style={{ fontSize: '0.68rem', color: C.muted, marginTop: '0.6rem' }}>Hinweis: LinkedIn erlaubt keine Einbettung im Fenster, das Profil öffnet daher in einem neuen Tab.</div>
              </div>
            ) : (
              <div style={{ fontSize: '0.82rem', color: C.text, marginBottom: '0.8rem' }}>
                Für diesen Kontakt ist noch kein LinkedIn-Profil hinterlegt. Suchen, das Profil öffnen und die URL unten einfügen.
              </div>
            )}

            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
              <a href={liSearchUrl(liContact)} target="_blank" rel="noopener noreferrer"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--f-weich)', color: 'var(--f-primaer)', border: '1px solid var(--f-linie-stark)', borderRadius: 8, padding: '0.45rem 0.8rem', fontSize: '0.8rem', fontWeight: 700, textDecoration: 'none' }}>
                <Search size={13} /> Auf LinkedIn suchen
              </a>
              <a href={googleUrl(liContact)} target="_blank" rel="noopener noreferrer"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--f-weich)', color: C.navy, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.45rem 0.8rem', fontSize: '0.8rem', fontWeight: 700, textDecoration: 'none' }}>
                <Search size={13} /> Google-Suche
              </a>
            </div>

            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: C.muted, marginBottom: 4 }}>Profil-URL hinterlegen</div>
            <input value={liUrl} onChange={e => setLiUrl(e.target.value)} placeholder="https://www.linkedin.com/in/…"
              style={{ ...INPUT, marginBottom: '0.8rem' }} />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
              <button onClick={() => setLiContact(null)} style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer', fontSize: '0.83rem' }}>Schließen</button>
              <button onClick={saveLinkedin} disabled={liBusy} style={{ background: C.navy, color: 'var(--f-papier)', border: 'none', borderRadius: 8, padding: '0.5rem 1rem', fontSize: '0.83rem', fontWeight: 700, cursor: 'pointer' }}>{liBusy ? 'Speichere…' : 'Speichern'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Kontakt einem Mandat zuordnen (Rolle + Funnel-Stufe) ─────────────────────
const PARTY_ROLES = [
  ['buyer', 'Käufer / Investor'],
  ['advisor', 'Berater / Intermediär'],
  ['seller', 'Verkäufer / Mandant'],
  ['process', 'Prozessbeteiligter (Steuerberater, WP, Consultant …)'],
  ['bank', 'Bank / Finanzierer'],
  ['lawyer', 'Rechtsanwalt'],
  ['target', 'Zielunternehmen'],
  ['other', 'Sonstige'],
];
const PARTY_STATUS_LABEL = { open: 'offen', active: 'aktiv', unclear: 'unklar', dropped: 'ausgestiegen' };

function AssignDealModal({ contact, projects, stages, onClose, show }) {
  const [detail, setDetail] = useState(null);
  const [projectId, setProjectId] = useState('');
  const [role, setRole] = useState('buyer');
  const [stage, setStage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    try { setDetail(await api.get(`/crm/contacts/${contact.id}/detail`)); }
    catch (e) { setErr(e.message); }
  }, [contact.id]);
  useEffect(() => { load(); }, [load]);

  async function add() {
    if (!projectId) { setErr('Bitte ein Mandat wählen.'); return; }
    setBusy(true); setErr('');
    try {
      await api.post(`/crm/deals/${projectId}/parties`, {
        contact_id: contact.id,
        company_id: detail?.current?.[0]?.company_id || null,
        party_role: role,
        funnel_stage: Number(stage),
      });
      setProjectId('');
      await load();
      show('Kontakt dem Mandat zugeordnet ✓');
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }

  async function remove(partyId) {
    if (!window.confirm('Zuordnung zu diesem Mandat entfernen?')) return;
    try { await api.delete(`/crm/parties/${partyId}`); await load(); show('Zuordnung entfernt ✓'); }
    catch (e) { setErr(e.message); }
  }

  const name = [contact.title, contact.first_name, contact.last_name].filter(Boolean).join(' ');
  const stageLabel = (k) => (stages.find(s => s.key === k) || {}).label || k;

  return (
    <Modal title={`Mandats-Zuordnung: ${name}`} onClose={onClose}>
      {err && <div style={{ background: 'var(--f-rot-hell)', color: 'var(--f-rot)', borderRadius: 8, padding: '0.7rem 0.9rem', fontSize: '0.83rem', marginBottom: '0.75rem' }}>{err}</div>}

      {/* Bestehende Zuordnungen */}
      <div style={{ fontSize: '0.72rem', fontWeight: 700, color: C.muted, letterSpacing: '0.06em', marginBottom: '0.5rem' }}>AKTUELLE MANDATE</div>
      {detail?.deals?.length ? detail.deals.map(d => (
        <div key={d.party_id} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '0.6rem 0.75rem', border: `1px solid ${C.border}`, borderRadius: 8, marginBottom: '0.35rem' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: '0.85rem', color: C.navy }}>
              {d.codename}
              {d.project_status === 'draft' && <span style={{ fontSize: '0.65rem', color: C.muted, marginLeft: 5 }}>(Entwurf)</span>}
            </div>
            <div style={{ fontSize: '0.72rem', color: C.muted }}>
              {(PARTY_ROLES.find(r => r[0] === d.party_role) || [, d.party_role])[1]} · {stageLabel(d.funnel_stage)} · {PARTY_STATUS_LABEL[d.party_status] || d.party_status}
            </div>
          </div>
          <button onClick={() => remove(d.party_id)} style={{ background: 'var(--f-rot-hell)', color: 'var(--f-rot)', border: 'none', borderRadius: 6, padding: '0.3rem 0.45rem', cursor: 'pointer' }}>
            <Trash2 size={13} />
          </button>
        </div>
      )) : <div style={{ fontSize: '0.82rem', color: C.muted, marginBottom: '0.5rem' }}>Dieser Kontakt ist noch keinem Mandat zugeordnet.</div>}

      {/* Neue Zuordnung */}
      <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 10, padding: '1rem', marginTop: '1rem' }}>
        <div style={{ fontSize: '0.72rem', fontWeight: 700, color: C.muted, letterSpacing: '0.06em', marginBottom: '0.6rem' }}>MANDAT ZUORDNEN</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
          <div style={{ gridColumn: '1 / -1' }}>
            <label style={LABEL}>Mandat *</label>
            <select value={projectId} onChange={e => setProjectId(e.target.value)} style={INPUT}>
              <option value="">Bitte wählen…</option>
              {projects.map(p => (
                <option key={p.id} value={p.id}>{p.codename}{p.status === 'draft' ? ' (Entwurf)' : ''}</option>
              ))}
            </select>
          </div>
          <div>
            <label style={LABEL}>Rolle im Mandat</label>
            <select value={role} onChange={e => setRole(e.target.value)} style={INPUT}>
              {PARTY_ROLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </div>
          <div>
            <label style={LABEL}>Funnel-Stufe</label>
            <select value={stage} onChange={e => setStage(e.target.value)} style={INPUT}>
              {stages.map(s => <option key={s.key} value={s.key}>{s.key}: {s.label}</option>)}
            </select>
          </div>
        </div>
        <button onClick={add} disabled={busy || !projectId} style={{ marginTop: '0.75rem', width: '100%', background: C.navy, color: 'var(--f-papier)', border: 'none', borderRadius: 8, padding: '0.65rem', fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer' }}>
          {busy ? 'Wird zugeordnet…' : 'Zum Mandat hinzufügen'}
        </button>
      </div>
    </Modal>
  );
}

// ── Unternehmens-Detail: Kontakte, Konzern, Historie ─────────────────────────
function CompanyDetail({ data, companies, onClose, onChanged, onMerged, onEdit, onEditContact, contactsAll, show }) {
  const { company, contacts, history, subsidiaries, vollstaendigkeit } = data;
  const [addId, setAddId] = useState('');
  const [addQ, setAddQ] = useState('');
  const [pos, setPos] = useState('');
  const [mergeId, setMergeId] = useState('');

  // Auswahlliste für „Kontakt zuordnen": alle Kontakte, per Suchfeld eingegrenzt
  const addOptions = React.useMemo(() => {
    const s = addQ.trim().toLowerCase();
    if (!s) return contactsAll;
    return contactsAll.filter(k =>
      [k.first_name, k.last_name, k.email, k.companies].filter(Boolean).join(' ').toLowerCase().includes(s));
  }, [contactsAll, addQ]);
  const [merging, setMerging] = useState(false);

  // ── Gemeinsamer Verlauf aller Ansprechpartner (v0.445) ───────────────────
  // Wird erst auf Anforderung geholt: Bei einer Firma mit zehn Kontakten sind
  // das zehn Abfragen, und beim blossen Oeffnen der Firma braucht sie niemand.
  const [verlauf, setVerlauf] = useState(null);
  const [verlaufLaeuft, setVerlaufLaeuft] = useState(false);
  const [nurKontakt, setNurKontakt] = useState('');
  async function ladeVerlauf() {
    setVerlaufLaeuft(true);
    try { setVerlauf(await api.get(`/crm/companies/${company.id}/verlauf`)); }
    catch (e) { show && show('Fehler: ' + e.message); }
    setVerlaufLaeuft(false);
  }

  // ── Maschinelle Vorschläge (v0.509) ───────────────────────────────────────
  // Geholt wird erst auf Anforderung: Jede Anfrage kostet, und beim blossen
  // Öffnen einer Firma braucht sie niemand.
  const [vorschlaege, setVorschlaege] = useState(null);
  const [vorschlagLaeuft, setVorschlagLaeuft] = useState(false);
  useEffect(() => {
    let weg = false;
    api.get(`/crm/companies/${company.id}/vorschlaege`)
      .then((r) => { if (!weg) setVorschlaege(r); })
      .catch(() => {});
    return () => { weg = true; };
  }, [company.id]);

  // v0.512: Was zurückkam, wird gemerkt. Eine leere Liste kann zweierlei
  // heissen, und der Unterschied ist für die Beurteilung alles: Das Modell
  // wusste nichts, oder seine Antwort war unbrauchbar.
  const [vorschlagLage, setVorschlagLage] = useState(null);
  async function ladeVorschlaege() {
    setVorschlagLaeuft(true);
    try {
      const lage = await api.post(`/crm/companies/${company.id}/vorschlaege`, {});
      setVorschlagLage(lage);
      setVorschlaege(await api.get(`/crm/companies/${company.id}/vorschlaege`));
    } catch (e) { setVorschlagLage(null); show && show('Fehler: ' + e.message); }
    setVorschlagLaeuft(false);
  }

  async function entscheide(id, was) {
    try {
      await api.post(`/crm/vorschlaege/${id}/${was}`, {});
      setVorschlaege(await api.get(`/crm/companies/${company.id}/vorschlaege`));
      if (was === 'uebernehmen') { show && show('Übernommen ✓'); onChanged(); }
    } catch (e) { show && show('Fehler: ' + e.message); }
  }

  async function link() {
    if (!addId) return;
    try {
      await api.post(`/crm/companies/${company.id}/contacts`, { contact_id: Number(addId), position: pos });
      setAddId(''); setPos(''); onChanged();
    } catch (e) { show('Fehler: ' + e.message); }
  }

  // Dublette in dieses Unternehmen zusammenführen
  async function merge() {
    if (!mergeId) return;
    const src = companies.find(c => String(c.id) === String(mergeId));
    if (!window.confirm(
      `„${src?.name}" in „${company.name}" zusammenführen?\n\n` +
      `• Alle Kontakte und Funnel-Einträge wandern zu „${company.name}".\n` +
      `• Leere Felder werden aus der Dublette aufgefüllt, Notizen zusammengeführt.\n` +
      `• „${src?.name}" wird danach gelöscht.\n\nDas lässt sich nicht rückgängig machen.`)) return;
    setMerging(true);
    try {
      const r = await api.post(`/crm/companies/${company.id}/merge`, { source_id: Number(mergeId) });
      show(`Zusammengeführt ✓ (${r.moved_contacts} Kontakt(e) übernommen)`);
      onMerged();
    } catch (e) { show('Fehler: ' + e.message); }
    finally { setMerging(false); }
  }
  async function endPosition(linkId) {
    if (!window.confirm('Position beenden? Der Eintrag wandert in die Historie (Unternehmenswechsel).')) return;
    try { await api.put(`/crm/links/${linkId}`, { ended_on: new Date().toISOString().slice(0, 10) }); onChanged(); }
    catch (e) { show('Fehler: ' + e.message); }
  }

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(13,27,54,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 300, padding: '1rem' }}>
      <div onClick={e => e.stopPropagation()} style={{ background: C.card, borderRadius: 12, width: '100%', maxWidth: 760, maxHeight: '88vh', overflowY: 'auto', padding: '1.5rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1rem' }}>
          <div>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 800, color: C.navy, margin: 0 }}>{company.name}</h2>
            <div style={{ fontSize: '0.8rem', color: C.muted }}>
              {[company.sektor, company.schwerpunkt, company.region, company.city].filter(Boolean).join(' · ')
                || [company.company_type, company.industry, company.city].filter(Boolean).join(' · ')}
            </div>
            {!!(company.rollen || []).length && (
              <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap', marginTop: '0.35rem' }}>
                {company.rollen.map(r => (
                  <span key={r} style={{ fontSize: '0.7rem', fontWeight: 700, color: C.navy, background: C.bg, border: `1px solid ${C.border}`, borderRadius: 20, padding: '0.15rem 0.55rem' }}>{r}</span>
                ))}
              </div>
            )}
          </div>
          <div style={{ display: 'flex', gap: '0.4rem' }}>
            <button onClick={onEdit} style={{ background: C.bg, color: C.navy, border: `1px solid ${C.border}`, borderRadius: 7, padding: '0.4rem 0.8rem', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer' }}>Bearbeiten</button>
            <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.muted }}><X size={20} /></button>
          </div>
        </div>

        {/* Vollständigkeit. Bewusst als Liste der fehlenden Felder, nicht als Prozentzahl:
            eine Zahl sagt nicht, was zu tun ist. */}
        {vollstaendigkeit && (
          vollstaendigkeit.vollstaendig ? (
            <div style={{ fontSize: '0.8rem', color: 'var(--f-gut)', background: 'var(--f-gut-hell)', border: '1px solid var(--f-linie-stark)', borderRadius: 8, padding: '0.55rem 0.8rem', margin: '0.75rem 0' }}>
              Stammdaten vollständig.
            </div>
          ) : (
            <div style={{ fontSize: '0.8rem', color: 'var(--f-warn)', background: 'var(--f-warn-hell)', border: '1px solid var(--f-linie-stark)', borderRadius: 8, padding: '0.55rem 0.8rem', margin: '0.75rem 0' }}>
              <strong>Es fehlt noch:</strong> {vollstaendigkeit.labels.join(', ')}
            </div>
          )
        )}

        {/* ── Maschinelle Vorschläge (v0.509) ──────────────────────────────
            Vorschlag mit Quelle, Übernahme auf Klick, und nie in ein Feld,
            in dem schon etwas steht. Eine erfundene Umsatzgrösse sieht im
            Datensatz genauso aus wie eine recherchierte, und zwei Jahre
            später weiss niemand mehr, welche von beiden es war. */}
        <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.7rem 0.9rem', margin: '0.75rem 0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <strong style={{ fontSize: '0.82rem', color: C.navy }}>Vorschläge für fehlende Angaben</strong>
            <button onClick={ladeVorschlaege} disabled={vorschlagLaeuft}
              style={{ background: 'var(--f-papier)', border: `1px solid ${C.border}`, borderRadius: 7, padding: '0.3rem 0.7rem', fontSize: '0.75rem', fontWeight: 700, color: C.navy, cursor: vorschlagLaeuft ? 'default' : 'pointer' }}>
              {vorschlagLaeuft ? 'Wird gefragt…' : 'Vorschläge holen'}
            </button>
          </div>
          {!vorschlaege && (
            <div style={{ fontSize: '0.76rem', color: C.muted, marginTop: 5, lineHeight: 1.5 }}>
              Ein Dienst schlägt Branche, Größenordnung und Region vor. Übernommen wird nichts von selbst,
              und was bereits gepflegt ist, wird nicht angefasst.
            </div>
          )}
          {vorschlaege && !vorschlaege.dienst_eingerichtet && (
            <div style={{ fontSize: '0.76rem', color: 'var(--f-warn)', marginTop: 5, lineHeight: 1.5 }}>
              Es ist kein Dienst eingerichtet. Ohne ihn wird nichts geraten.
            </div>
          )}
          {vorschlaege && (vorschlaege.vorschlaege || []).filter(v => v.stand === 'offen').length === 0 && vorschlaege.dienst_eingerichtet && (
            <div style={{ fontSize: '0.76rem', color: C.muted, marginTop: 5 }}>Kein offener Vorschlag.</div>
          )}
          {vorschlagLage && vorschlagLage.schweigen && (
            <div style={{ fontSize: '0.76rem', color: C.muted, marginTop: 5, lineHeight: 1.5 }}>
              Das Modell kennt diese Firma nicht und hat zu keinem der gesuchten Felder etwas gesagt.
              Das ist die richtige Antwort, wenn es nichts weiß.
            </div>
          )}
          {vorschlagLage && (vorschlagLage.verworfen || []).length > 0 && (
            <div style={{ fontSize: '0.74rem', color: 'var(--f-warn)', marginTop: 5, lineHeight: 1.5 }}>
              Verworfen: {vorschlagLage.verworfen.map(v => `${v.feld} „${v.wert}" (${v.grund})`).join('; ')}
            </div>
          )}
          {vorschlaege && (vorschlaege.vorschlaege || []).filter(v => v.stand === 'offen').map(v => (
            <div key={v.id} style={{ fontSize: '0.78rem', background: 'var(--f-papier)', border: `1px solid ${C.border}`, borderRadius: 7, padding: '0.5rem 0.6rem', marginTop: 6, lineHeight: 1.5 }}>
              <strong style={{ color: C.navy }}>{v.feld}</strong>: {v.wert}
              {v.sicherheit != null && <span style={{ color: C.muted }}> · Sicherheit {v.sicherheit}</span>}
              {v.begruendung && <div style={{ color: C.muted, fontSize: '0.74rem' }}>{v.begruendung}</div>}
              <div style={{ color: C.muted, fontSize: '0.72rem' }}>Quelle: {v.quelle}</div>
              <div style={{ display: 'flex', gap: 6, marginTop: 5 }}>
                <button onClick={() => entscheide(v.id, 'uebernehmen')}
                  style={{ background: 'var(--f-gut)', color: 'var(--f-papier)', border: 'none', borderRadius: 6, padding: '0.25rem 0.7rem', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}>
                  Übernehmen
                </button>
                <button onClick={() => entscheide(v.id, 'ablehnen')}
                  style={{ background: 'var(--f-papier)', color: 'var(--f-rot)', border: '1px solid var(--f-linie-stark)', borderRadius: 6, padding: '0.25rem 0.7rem', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}>
                  Verwerfen
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Kontaktdaten des Unternehmens */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.5rem', background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.8rem 1rem', margin: '0.75rem 0' }}>
          {[
            // v0.463: Zuerst die getrennten Felder, erst danach der
            // Altbestand. Gerechnet, nicht gespeichert.
            ['Anschrift',
              [[company.strasse, company.hausnummer].filter(Boolean).join(' '), company.adresszusatz,
                [company.plz, company.ort].filter(Boolean).join(' '),
                (company.land && company.land !== 'DE') ? company.land : null].filter(Boolean).join(', ')
              || [company.street, [company.postal_code, company.city].filter(Boolean).join(' '), company.country].filter(Boolean).join(', ')],
            ['Website', company.website],
            ['Umsatz', company.revenue_band],
            ['Mitarbeiter', company.employees],
            ['Käuferkategorie', company.buyer_category],
          ].map(([label, value]) => (
            <div key={label}>
              <div style={{ fontSize: '0.64rem', fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.04em' }}>{label}</div>
              {label === 'Website' && value ? (
                <a href={String(value).startsWith('http') ? value : `https://${value}`} target="_blank" rel="noreferrer" style={{ fontSize: '0.8rem', color: C.accent, wordBreak: 'break-all' }}>{value}</a>
              ) : (
                <div style={{ fontSize: '0.8rem', color: value ? C.text : 'var(--f-linie-stark)' }}>{value || 'k. A.'}</div>
              )}
            </div>
          ))}
          <div style={{ gridColumn: '1 / -1' }}>
            <button onClick={onEdit} style={{ background: 'none', border: 'none', color: C.accent, fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer', padding: 0 }}>
              ✎ Unternehmensdaten ergänzen
            </button>
          </div>
        </div>
        {company.investment_criteria && (
          <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.75rem 1rem', margin: '0.75rem 0', fontSize: '0.83rem' }}>
            <strong style={{ color: C.navy }}>Investitionskriterien: </strong>{company.investment_criteria}
          </div>
        )}
        {company.notes && <p style={{ fontSize: '0.83rem', color: C.text, lineHeight: 1.6 }}>{company.notes}</p>}

        {/* Konzernstruktur */}
        {(company.parent_name || subsidiaries.length > 0) && (
          <div style={{ marginTop: '1rem' }}>
            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: C.muted, letterSpacing: '0.06em', marginBottom: '0.4rem' }}>KONZERNSTRUKTUR</div>
            {company.parent_name && <div style={{ fontSize: '0.83rem' }}>Mutter: <strong>{company.parent_name}</strong>{company.relation_to_parent ? ` (${company.relation_to_parent})` : ''}</div>}
            {subsidiaries.map(s => <div key={s.id} style={{ fontSize: '0.83rem', color: C.text }}>↳ {s.name}{s.relation_to_parent ? ` (${s.relation_to_parent})` : ''}</div>)}
          </div>
        )}

        {/* Kontakte */}
        <div style={{ fontSize: '0.72rem', fontWeight: 700, color: C.muted, letterSpacing: '0.06em', margin: '1.25rem 0 0.5rem' }}>ANSPRECHPARTNER</div>
        {contacts.map(k => (
          <div key={k.link_id} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '0.6rem 0.75rem', border: `1px solid ${C.border}`, borderRadius: 8, marginBottom: '0.35rem' }}>
            {k.is_decision_maker === 1 && <Star size={13} color="var(--f-warn)" fill="var(--f-warn)" />}
            {/* Klick → Kontakt direkt aus der Unternehmensansicht pflegen */}
            <div
              onClick={() => onEditContact({ ...k, id: k.id })}
              title="Kontakt bearbeiten"
              style={{ flex: 1, minWidth: 0, cursor: 'pointer' }}>
              <div style={{ fontWeight: 700, fontSize: '0.85rem', color: C.navy }}>{[k.title, k.first_name, k.last_name].filter(Boolean).join(' ')}</div>
              <div style={{ fontSize: '0.72rem', color: C.muted }}>
                {[k.position, k.email, k.mobile || k.phone].filter(Boolean).join(' · ') || 'Keine Kontaktdaten, klicken zum Ergänzen'}
              </div>
            </div>
            <Badge map={CONSENT} value={k.consent_status} />
            <button onClick={() => onEditContact({ ...k, id: k.id })} title="Kontakt bearbeiten" style={{ background: 'var(--f-weich)', border: `1px solid ${C.border}`, borderRadius: 6, padding: '0.25rem 0.5rem', fontSize: '0.7rem', cursor: 'pointer', color: C.accent, fontWeight: 700 }}>✎</button>
            <button onClick={() => endPosition(k.link_id)} title="Position beenden (Historie)" style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, padding: '0.25rem 0.5rem', fontSize: '0.7rem', cursor: 'pointer', color: C.muted }}>beenden</button>
          </div>
        ))}
        {!contacts.length && <div style={{ fontSize: '0.82rem', color: C.muted }}>Noch keine Ansprechpartner zugeordnet.</div>}

        {/* Kontakt zuordnen: Suchfeld davor, damit die Liste bei vielen Kontakten bedienbar bleibt */}
        <div style={{ marginTop: '0.6rem' }}>
          <input value={addQ} onChange={e => setAddQ(e.target.value)} placeholder="Kontakt suchen (Name oder E-Mail)…"
            style={{ ...INPUT, marginBottom: '0.4rem' }} />
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1.5fr auto', gap: '0.4rem' }}>
            <select value={addId} onChange={e => setAddId(e.target.value)} style={INPUT}>
              <option value="">{addOptions.length ? 'Kontakt zuordnen…' : 'Kein Kontakt gefunden'}</option>
              {addOptions.slice(0, 200).map(k => (
                <option key={k.id} value={k.id}>
                  {[k.first_name, k.last_name].filter(Boolean).join(' ')}{k.companies ? ` · ${k.companies}` : ''}
                </option>
              ))}
            </select>
            <input value={pos} onChange={e => setPos(e.target.value)} placeholder="Position" style={INPUT} />
            <button onClick={link} style={{ background: C.navy, color: 'var(--f-papier)', border: 'none', borderRadius: 8, padding: '0 0.9rem', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer' }}>+</button>
          </div>
          <div style={{ fontSize: '0.7rem', color: C.muted, marginTop: 3 }}>
            {addOptions.length} von {contactsAll.length} Kontakten{addQ ? ' passend zur Suche' : ''}
            {addOptions.length > 200 ? ' · die ersten 200 zur Auswahl, bitte weiter eingrenzen' : ''}
          </div>
        </div>

        {/* Dublette zusammenführen */}
        <div style={{ background: 'var(--f-warn-hell)', border: '1px solid var(--f-linie-stark)', borderRadius: 10, padding: '0.9rem 1rem', marginTop: '1.25rem' }}>
          <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--f-warn)', letterSpacing: '0.06em', marginBottom: '0.5rem' }}>DUBLETTE ZUSAMMENFÜHREN</div>
          <p style={{ fontSize: '0.75rem', color: 'var(--f-warn)', margin: '0 0 0.6rem', lineHeight: 1.5 }}>
            Wählen Sie das doppelte Unternehmen: dessen Kontakte, Funnel-Einträge und Angaben wandern
            in <strong>{company.name}</strong>, danach wird es gelöscht.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '0.4rem' }}>
            <select value={mergeId} onChange={e => setMergeId(e.target.value)} style={INPUT}>
              <option value="">Doppeltes Unternehmen wählen…</option>
              {companies.filter(c => c.id !== company.id).map(c => (
                <option key={c.id} value={c.id}>{c.name}{c.city ? ` · ${c.city}` : ''} ({c.contact_count} Kontakte)</option>
              ))}
            </select>
            <button onClick={merge} disabled={!mergeId || merging} style={{
              background: mergeId ? 'var(--f-warn)' : 'var(--f-linie-stark)', color: 'var(--f-papier)', border: 'none', borderRadius: 8,
              padding: '0 1rem', fontWeight: 700, fontSize: '0.8rem', cursor: mergeId ? 'pointer' : 'default', whiteSpace: 'nowrap',
            }}>
              {merging ? 'Führe zusammen…' : 'Zusammenführen'}
            </button>
          </div>
        </div>

        {/* Gemeinsamer Verlauf über alle Ansprechpartner */}
        <div style={{ marginTop: '1.25rem', border: `1px solid ${C.border}`, borderRadius: 10, padding: '0.85rem 1rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: C.muted, letterSpacing: '0.06em' }}>VERLAUF ÜBER ALLE ANSPRECHPARTNER</div>
            <button onClick={ladeVerlauf} disabled={verlaufLaeuft}
              style={{ background: C.navy, color: 'var(--f-papier)', border: 'none', borderRadius: 7, padding: '0.3rem 0.8rem', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}>
              {verlaufLaeuft ? 'Wird geladen…' : (verlauf ? 'Neu laden' : 'Verlauf anzeigen')}
            </button>
          </div>
          {verlauf && (
            <div style={{ marginTop: '0.7rem' }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: '0.6rem' }}>
                <button onClick={() => setNurKontakt('')}
                  style={{ background: nurKontakt === '' ? C.navy : 'var(--f-papier)', color: nurKontakt === '' ? 'var(--f-papier)' : C.navy, border: `1px solid ${C.border}`, borderRadius: 20, padding: '0.2rem 0.7rem', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}>
                  Alle ({verlauf.verlauf.length})
                </button>
                {verlauf.kontakte.map((k) => (
                  <button key={k.id} onClick={() => setNurKontakt(String(k.id))}
                    style={{ background: nurKontakt === String(k.id) ? C.navy : 'var(--f-papier)', color: nurKontakt === String(k.id) ? 'var(--f-papier)' : C.navy, border: `1px solid ${C.border}`, borderRadius: 20, padding: '0.2rem 0.7rem', fontSize: '0.72rem', fontWeight: 600, cursor: 'pointer' }}>
                    {k.name}{k.ehemalig ? ' (ehemalig)' : ''}
                  </button>
                ))}
              </div>
              {verlauf.verlauf.length === 0 && <div style={{ fontSize: '0.8rem', color: C.muted }}>Noch kein Verlauf.</div>}
              <div style={{ maxHeight: 420, overflowY: 'auto' }}>
                {verlauf.verlauf
                  .filter((e) => !nurKontakt || String(e.kontakt_id) === nurKontakt)
                  .map((e, i) => (
                    <div key={i} style={{ borderTop: `1px solid ${C.border}`, padding: '0.45rem 0', fontSize: '0.8rem' }}>
                      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'baseline' }}>
                        <span style={{ color: C.muted, fontSize: '0.72rem', whiteSpace: 'nowrap' }}>
                          {new Date(e.ts).toLocaleDateString('de-DE')}
                        </span>
                        <span style={{ fontWeight: 700, color: C.navy }}>{e.label}</span>
                        <span style={{ fontSize: '0.72rem', color: C.accent, fontWeight: 600 }}>{e.kontakt}</span>
                      </div>
                      {e.detail && <div style={{ color: C.muted, marginTop: 2, lineHeight: 1.5 }}>{e.detail}</div>}
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>

        {/* Historie */}
        {history.length > 0 && (
          <>
            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: C.muted, letterSpacing: '0.06em', margin: '1.25rem 0 0.5rem' }}>FRÜHERE ANSPRECHPARTNER (HISTORIE)</div>
            {history.map(k => (
              <div key={k.link_id} style={{ fontSize: '0.8rem', color: C.muted, padding: '0.35rem 0.75rem', borderLeft: `2px solid ${C.border}` }}>
                {[k.first_name, k.last_name].filter(Boolean).join(' ')}, {k.position || 'Position unbekannt'} (bis {new Date(k.ended_on).toLocaleDateString('de-DE')})
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

// ── Unternehmens-Formular ────────────────────────────────────────────────────
function CompanyForm({ company, companies, onClose, onSaved }) {
  const isNew = !company.id;
  const [f, setF] = useState({
    name: '', street: '', postal_code: '', city: '', country: '', website: '', industry: '', region: '',
    // Anschrift in getrennten Feldern (v0.463). Die vier alten Felder bleiben
    // im Formularzustand, damit der Altbestand sichtbar ist, werden aber nicht
    // mehr bearbeitet.
    strasse: '', hausnummer: '', adresszusatz: '', plz: '', ort: '', land: 'DE',
    revenue_band: '', employees: '', company_type: '', buyer_category: '', investment_criteria: '',
    description: '', notes: '', parent_company_id: '', relation_to_parent: '',
    sektor: '', schwerpunkt: '', ...company,
  });
  const [rollen, setRollen] = useState(company.rollen || []);
  const [dupes, setDupes] = useState([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  // Sektoren, Schwerpunkte und Rollen kommen aus dem Vokabular des Servers,
  // damit die Liste nur an einer Stelle gepflegt wird.
  const [vok, setVok] = useState({ sektoren: [], schwerpunkte: {}, rollen: [], laender: [] });
  useEffect(() => { api.get('/crm/vokabular').then(setVok).catch(() => {}); }, []);

  const set = (k) => (e) => setF(s => {
    const neuStand = { ...s, [k]: e.target.value };
    // Wechselt der Sektor, passt der bisherige Schwerpunkt meist nicht mehr.
    if (k === 'sektor') neuStand.schwerpunkt = '';
    return neuStand;
  });
  const rolleUmschalten = (r) => setRollen(l => (l.includes(r) ? l.filter(x => x !== r) : [...l, r]));
  const schwerpunkte = (vok.schwerpunkte || {})[f.sektor] || [];

  async function save(force = false) {
    setBusy(true); setErr(''); setDupes([]);
    try {
      const body = { ...f, rollen, employees: f.employees || null, parent_company_id: f.parent_company_id || null, force };
      if (isNew) await api.post('/crm/companies', body);
      else await api.put(`/crm/companies/${company.id}`, body);
      onSaved();
    } catch (e) {
      // Dubletten-Warnung des Servers auswerten
      if (e.message?.includes('Dublette')) {
        try { const d = await api.get(`/crm/companies/duplicates?name=${encodeURIComponent(f.name)}`); setDupes(d); } catch { /* egal */ }
        setErr('Mögliche Dublette gefunden: bitte prüfen.');
      } else setErr(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal title={isNew ? 'Unternehmen anlegen' : 'Unternehmen bearbeiten'} onClose={onClose}>
      {err && <div style={{ background: 'var(--f-warn-hell)', border: '1px solid var(--f-linie-stark)', color: 'var(--f-warn)', borderRadius: 8, padding: '0.7rem 0.9rem', fontSize: '0.83rem', marginBottom: '0.75rem' }}>
        <AlertCircle size={14} style={{ verticalAlign: -2 }} /> {err}
      </div>}
      {dupes.length > 0 && (
        <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.75rem', marginBottom: '0.75rem' }}>
          {dupes.map(d => <div key={d.id} style={{ fontSize: '0.82rem', color: C.text }}>• <strong>{d.name}</strong>{d.city ? ` · ${d.city}` : ''}</div>)}
          <button onClick={() => save(true)} style={{ marginTop: '0.5rem', background: 'var(--f-warn)', color: 'var(--f-papier)', border: 'none', borderRadius: 7, padding: '0.4rem 0.8rem', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}>
            Trotzdem als neues Unternehmen anlegen
          </button>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
        <div style={{ gridColumn: '1 / -1' }}><label style={LABEL}>Firmenname *</label><input value={f.name} onChange={set('name')} style={INPUT} /></div>
        <div><label style={LABEL}>Sektor *</label>
          <select value={f.sektor || ''} onChange={set('sektor')} style={INPUT}>
            <option value="">Bitte wählen</option>
            {(vok.sektoren || []).map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <div><label style={LABEL}>Schwerpunkt</label>
          <select value={f.schwerpunkt || ''} onChange={set('schwerpunkt')} style={INPUT} disabled={!schwerpunkte.length}>
            <option value="">{schwerpunkte.length ? 'k. A.' : 'für diesen Sektor nicht vorgesehen'}</option>
            {schwerpunkte.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label style={LABEL}>Rolle in der Transaktion</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem' }}>
            {(vok.rollen || []).map(r => {
              const an = rollen.includes(r);
              return (
                <button key={r} type="button" onClick={() => rolleUmschalten(r)} style={{
                  border: `1.5px solid ${an ? C.navy : C.border}`, background: an ? C.navy : 'var(--f-papier)',
                  color: an ? 'var(--f-papier)' : C.muted, borderRadius: 20, padding: '0.28rem 0.7rem',
                  fontSize: '0.76rem', fontWeight: 600, cursor: 'pointer',
                }}>{r}</button>
              );
            })}
          </div>
        </div>
        <div><label style={LABEL}>Unternehmensart <span style={{ fontWeight: 400, color: C.muted }}>(alt)</span></label>
          <select value={f.company_type || ''} onChange={set('company_type')} style={INPUT}>
            <option value="">k. A.</option>{COMPANY_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <div><label style={LABEL}>Käuferkategorie</label><input value={f.buyer_category || ''} onChange={set('buyer_category')} style={INPUT} /></div>
        <div><label style={LABEL}>Branche</label><input value={f.industry || ''} onChange={set('industry')} style={INPUT} /></div>
        <div><label style={LABEL}>Region</label><input value={f.region || ''} onChange={set('region')} style={INPUT} /></div>
        <div><label style={LABEL}>Umsatz</label><input value={f.revenue_band || ''} onChange={set('revenue_band')} placeholder="z. B. € 10–20 Mio." style={INPUT} /></div>
        <div><label style={LABEL}>Mitarbeiter</label><input type="number" value={f.employees || ''} onChange={set('employees')} style={INPUT} /></div>
        <div><label style={LABEL}>Website</label><input value={f.website || ''} onChange={set('website')} style={INPUT} /></div>
        {/* ── Anschrift nach deutschem Standard (v0.463) ──────────────────
            Straße und Hausnummer getrennt, weil man sonst weder nach Straßen
            sortieren noch eine Hausnummer berichtigen noch eine Anschrift mit
            einem anderen System vergleichen kann.

            Das Land ist zweistellig nach ISO 3166-1. „Deutschland",
            „Germany" und „GER" meinen dasselbe und lassen sich nicht
            vergleichen, „DE" schon.

            Die alten Felder street, postal_code, city und country bleiben im
            Bestand und werden hier nicht mehr gepflegt. Sie sind die Quelle
            der Zerlegung und der Rückweg, falls eine Zerlegung schiefgeht. */}
        <div style={{ gridColumn: '1 / -1', borderTop: `1px solid ${C.border}`, paddingTop: '0.6rem', marginTop: '0.2rem' }}>
          <div style={{ ...LABEL, marginBottom: 0 }}>Anschrift</div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '3fr 1fr', gap: '0.5rem', gridColumn: '1 / -1' }}>
          <div><label style={LABEL}>Straße</label><input value={f.strasse || ''} onChange={set('strasse')} style={INPUT} /></div>
          <div><label style={LABEL}>Hausnummer</label>
            <input value={f.hausnummer || ''} onChange={set('hausnummer')} placeholder="28a" title="Auch 28a, 12 bis 14 oder 5/7" style={INPUT} />
          </div>
        </div>
        <div style={{ gridColumn: '1 / -1' }}><label style={LABEL}>Adresszusatz</label>
          <input value={f.adresszusatz || ''} onChange={set('adresszusatz')} placeholder="Gebäude, Stockwerk, Postfach" style={INPUT} />
        </div>
        <div><label style={LABEL}>PLZ</label><input value={f.plz || ''} onChange={set('plz')} style={INPUT} /></div>
        <div><label style={LABEL}>Ort</label><input value={f.ort || ''} onChange={set('ort')} style={INPUT} /></div>
        <div><label style={LABEL}>Land</label>
          <select value={f.land || 'DE'} onChange={set('land')} style={INPUT}>
            {(vok.laender || ['DE', 'AT', 'CH']).map(l => <option key={l} value={l}>{l}</option>)}
            {f.land && !(vok.laender || []).includes(f.land) && <option value={f.land}>{f.land}</option>}
          </select>
        </div>
        {/* Die Anzeigezeile wird gerechnet, nie gespeichert. Eine gespeicherte
            Anzeigezeile ist eine zweite Wahrheit: Sie veraltet, sobald jemand
            ein Feld ändert, und niemand bemerkt es. */}
        <div style={{ gridColumn: '1 / -1', fontSize: '0.76rem', color: C.muted, lineHeight: 1.5 }}>
          {[[f.strasse, f.hausnummer].filter(Boolean).join(' '), f.adresszusatz,
            [f.plz, f.ort].filter(Boolean).join(' '), (f.land && f.land !== 'DE') ? f.land : null]
            .filter(Boolean).join(', ') || 'Noch keine Anschrift erfasst.'}
          {!f.strasse && f.street && (
            <span style={{ display: 'block', color: 'var(--f-warn)', marginTop: 3 }}>
              Im Altbestand steht „{f.street}{f.postal_code ? `, ${f.postal_code}` : ''}{f.city ? ` ${f.city}` : ''}".
              Bitte oben in die getrennten Felder übernehmen; das alte Feld bleibt als Nachweis erhalten.
            </span>
          )}
        </div>
        <div><label style={LABEL}>Muttergesellschaft</label>
          <select value={f.parent_company_id || ''} onChange={set('parent_company_id')} style={INPUT}>
            <option value="">k. A.</option>
            {companies.filter(c => c.id !== company.id).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div style={{ gridColumn: '1 / -1' }}><label style={LABEL}>Investitionskriterien</label><textarea value={f.investment_criteria || ''} onChange={set('investment_criteria')} rows={2} style={{ ...INPUT, resize: 'vertical' }} /></div>
        <div style={{ gridColumn: '1 / -1' }}><label style={LABEL}>Notizen</label><textarea value={f.notes || ''} onChange={set('notes')} rows={3} style={{ ...INPUT, resize: 'vertical' }} /></div>
      </div>

      <button onClick={() => save(false)} disabled={busy || !f.name || !f.sektor} style={{ marginTop: '1rem', width: '100%', background: C.navy, color: 'var(--f-papier)', border: 'none', borderRadius: 8, padding: '0.7rem', fontWeight: 700, fontSize: '0.88rem', cursor: (busy || !f.name || !f.sektor) ? 'default' : 'pointer', opacity: (busy || !f.name || !f.sektor) ? 0.55 : 1 }}>
        {busy ? 'Speichert…' : 'Speichern'}
      </button>
    </Modal>
  );
}

// ── Kontakt-Formular ─────────────────────────────────────────────────────────
function ContactForm({ contact, companies, projects, onClose, onSaved }) {
  const isNew = !contact.id;
  const [f, setF] = useState({
    salutation: '', title: '', first_name: '', last_name: '', email: '', phone: '', mobile: '',
    linkedin_url: '', location: '', responsibility: '', relationship: '', notes: '',
    is_decision_maker: 0, consent_status: 'unknown', contact_status: 'active', buyer_type: '',
    lead_source: '', lead_ref: '', company_id: '', position: '', ...contact,
  });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF(s => ({ ...s, [k]: e.target.type === 'checkbox' ? (e.target.checked ? 1 : 0) : e.target.value }));

  async function save(force = false) {
    setBusy(true); setErr('');
    try {
      if (isNew) {
        const created = await api.post('/crm/contacts', { ...f, force });
        const newId = created.id;
        // Neues Unternehmen direkt anlegen und verknüpfen
        if (!f.company_id && (f.company_new || '').trim()) {
          const co = await api.post('/crm/companies', { name: f.company_new.trim() });
          await api.post(`/crm/companies/${co.id}/contacts`, { contact_id: newId, position: f.position || null });
        }
        // Direkt einem Mandat mit Rolle zuordnen
        if (f.project_id) {
          await api.post(`/crm/deals/${f.project_id}/parties`, {
            contact_id: newId, party_role: f.party_role || 'buyer', funnel_stage: 0,
          });
        }
      } else await api.put(`/crm/contacts/${contact.id}`, f);
      onSaved();
    } catch (e) { setErr(e.message); setBusy(false); }
  }
  async function remove() {
    if (!window.confirm('Kontakt endgültig löschen?')) return;
    try { await api.delete(`/crm/contacts/${contact.id}`); onSaved(); } catch (e) { setErr(e.message); }
  }

  return (
    <Modal title={isNew ? 'Kontakt anlegen' : 'Kontakt bearbeiten'} onClose={onClose}>
      {err && <div style={{ background: 'var(--f-rot-hell)', color: 'var(--f-rot)', borderRadius: 8, padding: '0.7rem 0.9rem', fontSize: '0.83rem', marginBottom: '0.75rem' }}>
        {err}
        {err.includes('existiert bereits') && (
          <button onClick={() => save(true)} style={{ marginLeft: 8, background: 'var(--f-rot)', color: 'var(--f-papier)', border: 'none', borderRadius: 6, padding: '0.25rem 0.6rem', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}>Trotzdem anlegen</button>
        )}
      </div>}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
        <div><label style={LABEL}>Anrede</label>
          <select value={f.salutation || ''} onChange={set('salutation')} style={INPUT}>
            <option value="">k. A.</option><option>Herr</option><option>Frau</option><option>Divers</option>
          </select>
        </div>
        <div><label style={LABEL}>Titel</label><input value={f.title || ''} onChange={set('title')} style={INPUT} /></div>
        <div><label style={LABEL}>Vorname</label><input value={f.first_name || ''} onChange={set('first_name')} style={INPUT} /></div>
        <div><label style={LABEL}>Nachname *</label><input value={f.last_name || ''} onChange={set('last_name')} style={INPUT} /></div>
        <div><label style={LABEL}>E-Mail</label><input value={f.email || ''} onChange={set('email')} style={INPUT} /></div>
        <div><label style={LABEL}>Mobil</label><input value={f.mobile || ''} onChange={set('mobile')} style={INPUT} /></div>
        <div><label style={LABEL}>Telefon</label><input value={f.phone || ''} onChange={set('phone')} style={INPUT} /></div>
        <div><label style={LABEL}>LinkedIn</label><input value={f.linkedin_url || ''} onChange={set('linkedin_url')} style={INPUT} /></div>
        <div><label style={LABEL}>Standort</label><input value={f.location || ''} onChange={set('location')} style={INPUT} /></div>
        <div><label style={LABEL}>Verantwortungsbereich</label><input value={f.responsibility || ''} onChange={set('responsibility')} style={INPUT} /></div>
        <div><label style={LABEL}>Beziehung</label><input value={f.relationship || ''} onChange={set('relationship')} placeholder="persönlich bekannt / kalt …" style={INPUT} /></div>
        <div><label style={LABEL}>Käufertyp</label>
          <select value={f.buyer_type || ''} onChange={set('buyer_type')} style={INPUT}>
            <option value="">ohne Angabe</option>
            {Object.entries(BUYER_TYPE).map(([v, m]) => <option key={v} value={v}>{m.label}</option>)}
          </select>
        </div>
        <div><label style={LABEL}>Herkunft / Quelle</label>
          <input list="lead-sources-new" value={f.lead_source || ''} onChange={set('lead_source')} placeholder="z. B. Deutsche Unternehmerbörse (DUB.de)" style={INPUT} />
          <datalist id="lead-sources-new">
            <option value="Deutsche Unternehmerbörse (DUB.de)" />
            <option value="Recherche" /><option value="Empfehlung" /><option value="Netzwerk" />
          </datalist>
        </div>
        <div><label style={LABEL}>Referenz (z. B. Inserat)</label>
          <input value={f.lead_ref || ''} onChange={set('lead_ref')} placeholder="z. B. Inserat 17392" style={INPUT} />
        </div>

        {isNew && (
          <>
            <div><label style={LABEL}>Unternehmen</label>
              <select value={f.company_id || ''} onChange={e => { set('company_id')(e); if (e.target.value) setF(s => ({ ...s, company_new: '' })); }} style={INPUT}>
                <option value="">k. A.</option>{companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div><label style={LABEL}>…oder neues Unternehmen</label>
              <input value={f.company_new || ''} onChange={e => { set('company_new')(e); if (e.target.value) setF(s => ({ ...s, company_id: '' })); }}
                placeholder="Firmenname" style={INPUT} />
            </div>
            <div><label style={LABEL}>Position</label><input value={f.position || ''} onChange={set('position')} style={INPUT} /></div>
            <div><label style={LABEL}>Mandat zuordnen (optional)</label>
              <select value={f.project_id || ''} onChange={set('project_id')} style={INPUT}>
                <option value="">keins</option>{(projects || []).map(p => <option key={p.id} value={p.id}>{p.codename}</option>)}
              </select>
            </div>
            {f.project_id && (
              <div><label style={LABEL}>Rolle im Mandat</label>
                <select value={f.party_role || 'buyer'} onChange={set('party_role')} style={INPUT}>
                  <option value="buyer">Käufer</option>
                  <option value="seller">Verkäufer (Mandant)</option>
                  <option value="advisor">Berater</option>
                  <option value="process">Prozessbeteiligter</option>
                  <option value="bank">Bank</option>
                  <option value="lawyer">Anwalt</option>
                  <option value="target">Zielunternehmen</option>
                  <option value="other">Sonstige</option>
                </select>
              </div>
            )}
          </>
        )}

        {/* DSGVO */}
        <div><label style={LABEL}>Einwilligung (DSGVO)</label>
          <select value={f.consent_status} onChange={set('consent_status')} style={INPUT}>
            <option value="unknown">Unbekannt</option>
            <option value="opt_in">Einwilligung erteilt</option>
            <option value="opt_out">Widerspruch</option>
          </select>
        </div>
        <div><label style={LABEL}>Kontaktstatus</label>
          <select value={f.contact_status} onChange={set('contact_status')} style={INPUT}>
            <option value="active">Aktiv</option>
            <option value="do_not_contact">Nicht kontaktieren</option>
            <option value="bounced">Unzustellbar</option>
          </select>
        </div>

        <label style={{ gridColumn: '1 / -1', display: 'flex', gap: '0.5rem', alignItems: 'center', fontSize: '0.85rem', color: C.text, cursor: 'pointer' }}>
          <input type="checkbox" checked={!!f.is_decision_maker} onChange={set('is_decision_maker')} />
          <Star size={13} color="var(--f-warn)" fill={f.is_decision_maker ? 'var(--f-warn)' : 'none'} /> Entscheider
        </label>
        <div style={{ gridColumn: '1 / -1' }}><label style={LABEL}>Notizen</label><textarea value={f.notes || ''} onChange={set('notes')} rows={3} style={{ ...INPUT, resize: 'vertical' }} /></div>
      </div>

      <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem' }}>
        <button onClick={() => save(false)} disabled={busy || !f.last_name} style={{ flex: 1, background: C.navy, color: 'var(--f-papier)', border: 'none', borderRadius: 8, padding: '0.7rem', fontWeight: 700, fontSize: '0.88rem', cursor: 'pointer' }}>
          {busy ? 'Speichert…' : 'Speichern'}
        </button>
        {!isNew && (
          <button onClick={remove} style={{ background: 'var(--f-rot-hell)', color: 'var(--f-rot)', border: 'none', borderRadius: 8, padding: '0.7rem 1rem', fontWeight: 700, cursor: 'pointer' }}><Trash2 size={15} /></button>
        )}
      </div>
    </Modal>
  );
}

// ── CSV-Import ───────────────────────────────────────────────────────────────
function ImportModal({ onClose, onDone }) {
  const [kind, setKind] = useState('companies');
  const [csv, setCsv] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  function onFile(e) {
    const file = e.target.files[0];
    if (!file) return;
    const r = new FileReader();
    r.onload = () => setCsv(String(r.result || ''));
    r.readAsText(file, 'utf-8');
  }
  async function run() {
    setBusy(true); setErr('');
    try { onDone(await api.post(`/crm/import/${kind}`, { csv })); }
    catch (e) { setErr(e.message); setBusy(false); }
  }

  return (
    <Modal title="CSV-Import" onClose={onClose}>
      <div style={{ display: 'flex', gap: '0.4rem', marginBottom: '0.75rem' }}>
        {[['companies', 'Unternehmen'], ['contacts', 'Kontakte']].map(([k, l]) => (
          <button key={k} onClick={() => setKind(k)} style={{
            flex: 1, padding: '0.5rem', borderRadius: 8, cursor: 'pointer', fontWeight: 700, fontSize: '0.82rem',
            border: `1.5px solid ${kind === k ? C.navy : C.border}`, background: kind === k ? C.navy : 'var(--f-papier)', color: kind === k ? 'var(--f-papier)' : C.muted,
          }}>{l}</button>
        ))}
      </div>
      <p style={{ fontSize: '0.78rem', color: C.muted, lineHeight: 1.6, marginBottom: '0.75rem' }}>
        Erste Zeile = Spaltenüberschriften (Semikolon oder Komma). Erkannt werden u. a.:{' '}
        {kind === 'companies'
          ? <code>Name, Strasse, PLZ, Ort, Land, Website, Branche, Region, Umsatz, Mitarbeiter, Unternehmensart, Notizen</code>
          : <code>Anrede, Titel, Vorname, Nachname, Email, Telefon, Mobil, LinkedIn, Unternehmen, Position, Entscheider, Notizen</code>}
        . <strong>Dubletten werden automatisch übersprungen.</strong>
        {kind === 'contacts' && ' Genannte Unternehmen werden bei Bedarf angelegt und verknüpft.'}
      </p>
      <input type="file" accept=".csv,text/csv" onChange={onFile} style={{ marginBottom: '0.5rem', fontSize: '0.8rem' }} />
      <textarea value={csv} onChange={e => setCsv(e.target.value)} rows={8} placeholder="…oder CSV-Inhalt hier einfügen" style={{ ...INPUT, fontFamily: 'monospace', fontSize: '0.75rem', resize: 'vertical' }} />
      {err && <div style={{ background: 'var(--f-rot-hell)', color: 'var(--f-rot)', borderRadius: 8, padding: '0.6rem 0.8rem', fontSize: '0.8rem', marginTop: '0.5rem' }}>{err}</div>}
      <button onClick={run} disabled={busy || !csv.trim()} style={{ marginTop: '0.75rem', width: '100%', background: C.navy, color: 'var(--f-papier)', border: 'none', borderRadius: 8, padding: '0.7rem', fontWeight: 700, cursor: 'pointer' }}>
        {busy ? 'Importiert…' : 'Import starten'}
      </button>
    </Modal>
  );
}

function Modal({ title, children, onClose }) {
  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(13,27,54,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 300, padding: '1rem' }}>
      <div onClick={e => e.stopPropagation()} style={{ background: C.card, borderRadius: 12, width: '100%', maxWidth: 640, maxHeight: '88vh', overflowY: 'auto', padding: '1.5rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <h2 style={{ fontSize: '1.1rem', fontWeight: 800, color: C.navy, margin: 0 }}>{title}</h2>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.muted }}><X size={20} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
