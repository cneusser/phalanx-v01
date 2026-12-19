import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../api/client';
import { Plus, Building2, Clock, CheckCircle, X, Users, MessageSquare, Bell } from 'lucide-react';
import CapitalMatchLogo from '../components/CapitalMatchLogo';
import { begruessung, naechsterSchritt } from '../utils/begruessung';
import GroupedSelect from '../components/GroupedSelect';
import SellerFunnel from '../components/SellerFunnel';
import ListingWizard from '../components/ListingWizard';
import { NACE_INDUSTRIES, BUNDESLAENDER, DEAL_TYPES_MA, DEAL_TYPES_FUNDRAISING } from '../constants/projectOptions';
import { useT } from '../i18n';

// Die Farben dieser Seite zeigen seit v0.535 auf das Gestaltungsregelwerk
// (arbeitsflaeche.css). Die Werte selbst stehen dort und nirgends sonst.
const C = {
  navy:    'var(--f-primaer)',
  steel:   'var(--f-primaer)',
  lightBg: 'var(--pxl-papier)',
  xLight:  'var(--f-grund)',
  gray:    'var(--f-leise)',
  border:  'var(--f-linie-stark)',
  bg:      'var(--f-weich)',
  card:    'var(--f-papier)',
};

const INPUT = {
  width: '100%',
  padding: '0.65rem 0.9rem',
  border: `1px solid ${C.border}`,
  borderRadius: 7,
  fontSize: '0.875rem',
  outline: 'none',
  background: C.xLight,
  boxSizing: 'border-box',
};

export default function SellerDashboard() {
  const t = useT();
  const { user, isAdmin } = useAuth();
  const navigate = useNavigate();
  const [myProjects, setMyProjects] = useState([]);
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [wizardEditId, setWizardEditId] = useState(undefined); // undefined = zu, null = neu, id = bearbeiten
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState({
    codename: '',
    industry: '',
    region: '',
    revenue_band: '',
    ebitda_band: '',
    deal_type: 'Nachfolge',
    short_description: '',
    mandate_type: 'ma',
  });

  const set = k => e => setForm(p => ({ ...p, [k]: e.target.value }));

  // Prozessstand (reduzierter Funnel) für ein eigenes Mandat
  const [preview, setPreview] = useState(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  async function openPreview(pid) {
    setPreviewBusy(true);
    try { setPreview(await api.get(`/projects/${pid}/funnel-preview`)); }
    catch (e) { setMsg(t('vk.stand_fehlt', 'Prozessstand nicht verfügbar: ') + e.message); }
    finally { setPreviewBusy(false); }
  }

  useEffect(() => {
    if (user && !['seller', 'super_admin', 'advisor'].includes(user.role)) {
      navigate('/dashboard');
    }
    loadMyProjects();
  }, [user]);

  async function loadMyProjects() {
    try {
      const data = await api.get('/projects/my-projects');
      setMyProjects(data || []);
      api.get('/projects/my-overview').then(setOverview).catch(() => {});
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }
  const stageLabelOf = (k) => ((overview?.stages || []).find(s => s.key === k) || {}).label || `Stufe ${k}`;

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/projects/my-project', { ...form, highlights: [] });
      showMsg(t('vk.eingereicht', 'Projekt eingereicht! Es wird nach Prüfung durch den Admin sichtbar.'));
      setShowForm(false);
      setForm({ codename: '', industry: '', region: '', revenue_band: '', ebitda_band: '', deal_type: 'Nachfolge', short_description: '', mandate_type: 'ma' });
      loadMyProjects();
    } catch (err) {
      showMsg('Fehler: ' + err.message);
    } finally {
      setSaving(false);
    }
  }

  function showMsg(text) {
    if (!text) return;
    setMsg(text);
    setTimeout(() => setMsg(''), 4000);
  }

  // Lebenszyklus eines eigenen Inserats steuern (pausieren, reaktivieren, schließen)
  async function lifecycle(pid, status, confirmText) {
    if (confirmText && !window.confirm(confirmText)) return;
    try {
      await api.post(`/projects/${pid}/lifecycle`, { status });
      showMsg(status === 'paused' ? 'Inserat pausiert.' : status === 'active' ? 'Inserat wieder aktiv.' : status === 'closed' ? 'Inserat geschlossen.' : t('vk.status_geaendert', 'Status geändert.'));
      loadMyProjects();
    } catch (e) { showMsg('Fehler: ' + e.message); }
  }
  // ── Entwurf weiterbringen (v0.494) ──────────────────────────────────────
  // Zwei Wege, je nach Rolle: Der Verkaeufer reicht ein, die Verwaltung
  // veroeffentlicht unmittelbar. Beide Routen gab es schon, nur keinen Knopf.
  async function einreichen(p) {
    try {
      const r = await api.post(`/projects/${p.id}/submit`, {});
      showMsg((r && r.message) || t('vk.eingereicht_kurz', 'Zur Prüfung eingereicht.'));
      loadMyProjects();
    } catch (e) { showMsg('Fehler: ' + e.message); }
  }
  async function veroeffentlichen(p) {
    if (!window.confirm(t('vk.publish_frage', 'Mandat jetzt veröffentlichen? Der Teaser geht auf den Marktplatz, und passende Interessenten werden benachrichtigt.'))) return;
    try {
      await api.put(`/admin/projects/${p.id}/publish`, {});
      showMsg(t('vk.veroeffentlicht', 'Veröffentlicht. Der Teaser ist auf dem Marktplatz.'));
      loadMyProjects();
    } catch (e) { showMsg('Fehler: ' + e.message); }
  }

  function closeWizard(text) { setWizardEditId(undefined); showMsg(text); loadMyProjects(); }

  // Freigabe recherchierter Kandidaten (eigener Funnelschritt)
  async function decideCandidate(p, approve) {
    if (!approve && !window.confirm(`${p.name} ablehnen? Der Kandidat wird dann nicht angesprochen.`)) return;
    try {
      await api.post(`/projects/${p.project_id}/candidates/${p.party_id}/decision`, { approve });
      showMsg(approve ? `${p.name} freigegeben ✓` : `${p.name} abgelehnt`);
      loadMyProjects();
    } catch (e) { showMsg('Fehler: ' + e.message); }
  }

  const STATUS_META = {
    draft: { label: 'Entwurf', bg: 'var(--f-weich)', color: 'var(--f-leise)' },
    in_review: { label: t('vk.in_pruefung', 'In Prüfung'), bg: 'var(--f-warn-hell)', color: 'var(--f-warn)' },
    active: { label: 'Aktiv', bg: 'var(--f-gut-hell)', color: 'var(--f-gut)' },
    paused: { label: 'Pausiert', bg: 'var(--f-weich)', color: 'var(--f-primaer)' },
    closed: { label: 'Geschlossen', bg: 'var(--f-weich)', color: 'var(--f-leise)' },
  };
  const statusLabel = (s) => (STATUS_META[s] || STATUS_META.closed).label;
  const statusStyle = (s) => {
    const m = STATUS_META[s] || STATUS_META.closed;
    return { background: m.bg, color: m.color, padding: '0.2rem 0.6rem', borderRadius: 6, fontSize: '0.72rem', fontWeight: 700 };
  };
  const smallBtn = { fontSize: '0.75rem', fontWeight: 700, borderRadius: 6, padding: '0.35rem 0.7rem', cursor: 'pointer', border: `1px solid ${C.border}`, background: 'var(--f-papier)', color: C.navy };

  return (
    <div className="flaeche eingebettet" style={{ maxWidth: 900, margin: '0 auto', padding: '2.5rem 1.5rem' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '2rem', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          {/* Begrüßung wie im Käuferbereich (v0.464). „Verkäufer-Dashboard"
              war eine Überschrift für den Bauplan, nicht für den Menschen,
              der sein Unternehmen verkauft. */}
          <h1 style={{ fontSize: '1.7rem', fontWeight: 700, color: C.navy, marginBottom: '0.3rem' }}>
            {begruessung(user)}
          </h1>
          <p style={{ color: C.gray, fontSize: '0.875rem' }}>
            {naechsterSchritt({
              rolle: 'seller',
              deals: (myProjects || []).length,
              // v0.494: Entwuerfe sind nicht eingereicht, und das soll hier stehen.
              entwuerfe: (myProjects || []).filter((x) => x.status === 'draft').length,
            })}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            onClick={() => navigate('/projekte')}
            style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: 'var(--f-papier)', color: C.navy, border: `1px solid ${C.navy}`, padding: '0.7rem 1.1rem', borderRadius: 8, cursor: 'pointer', fontWeight: 700, fontSize: '0.875rem' }}
          >
            <Building2 size={16} /> Marktplatz & Kaufmandate
          </button>
          <button
            onClick={() => setWizardEditId(null)}
            style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: C.navy, color: 'var(--f-papier)', border: 'none', padding: '0.7rem 1.25rem', borderRadius: 8, cursor: 'pointer', fontWeight: 700, fontSize: '0.875rem' }}
          >
            <Plus size={16} /> Inserat erstellen
          </button>
        </div>
      </div>

      {msg && (
        <div style={{ background: 'var(--f-gut-hell)', border: '1px solid var(--f-linie-stark)', borderRadius: 8, padding: '0.75rem 1rem', marginBottom: '1.25rem', fontSize: '0.875rem', color: 'var(--f-gut)' }}>
          {msg}
        </div>
      )}

      {/* Info-Box */}
      <div style={{ background: C.lightBg, border: `1px solid ${C.border}`, borderRadius: 10, padding: '1rem 1.25rem', marginBottom: '2rem', fontSize: '0.85rem', color: C.gray, lineHeight: 1.7 }}>
        <strong style={{ color: C.navy }}>So funktioniert's:</strong> Reichen Sie Ihr Unternehmen zur Präsentation ein → Unser Team prüft und gibt es frei → Es wird für qualifizierte Investoren sichtbar → Sie erhalten Anfragen über CapitalMatch.
      </div>

      {/* Freigabe recherchierter Kandidaten durch den Verkäufer */}
      {overview && (overview.pending || []).length > 0 && (
        <div style={{ background: 'var(--f-warn-hell)', border: '1px solid var(--f-linie-stark)', borderRadius: 12, padding: '1.1rem 1.25rem', marginBottom: '1.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: '0.3rem' }}>
            <CheckCircle size={16} color="var(--f-warn)" />
            <h3 style={{ fontWeight: 800, color: 'var(--f-warn)', fontSize: '0.95rem' }}>Kandidaten zur Freigabe ({overview.pending.length})</h3>
          </div>
          <p style={{ fontSize: '0.78rem', color: 'var(--f-warn)', lineHeight: 1.5, marginBottom: '0.7rem' }}>
            Diese Interessenten haben wir für Sie recherchiert. Erst nach Ihrer Freigabe sprechen wir sie an.
          </p>
          {overview.pending.map(p => (
            <div key={p.party_id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0.5rem 0', borderTop: '1px solid var(--f-linie-stark)', flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 200 }}>
                <div style={{ fontWeight: 700, color: C.navy, fontSize: '0.87rem' }}>{p.name}</div>
                <div style={{ fontSize: '0.74rem', color: C.gray }}>{[p.company, p.codename].filter(Boolean).join(' · ')}</div>
              </div>
              <div style={{ display: 'flex', gap: '0.4rem' }}>
                <button onClick={() => decideCandidate(p, true)} style={{ background: 'var(--f-gut-hell)', color: 'var(--f-gut)', border: 'none', borderRadius: 6, padding: '0.4rem 0.9rem', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}>Freigeben</button>
                <button onClick={() => decideCandidate(p, false)} style={{ background: 'var(--f-rot-hell)', color: 'var(--f-rot)', border: 'none', borderRadius: 6, padding: '0.4rem 0.9rem', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}>Ablehnen</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Verkäufer-Cockpit: Statistik + Inbox + Aktuelles (nicht für Admin, der sieht es im Adminbereich) */}
      {overview && !isAdmin && (myProjects.length > 0) && (
        <>
          {/* KPI-Kacheln */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.75rem', marginBottom: '1.5rem' }}>
            {[
              ['Aktiv', overview.byStatus?.active || 0, 'var(--f-gut)', 'var(--f-gut-hell)'],
              [t('vk.in_pruefung', 'In Prüfung'), overview.byStatus?.in_review || 0, 'var(--f-warn)', 'var(--f-warn-hell)'],
              ['Entwurf', overview.byStatus?.draft || 0, 'var(--f-leise)', 'var(--f-weich)'],
              ['Pausiert', overview.byStatus?.paused || 0, 'var(--f-primaer)', 'var(--f-weich)'],
              ['Interessenten', overview.totalInterested || 0, C.navy, C.lightBg],
            ].map(([label, val, color, bg]) => (
              <div key={label} style={{ background: bg, border: `1px solid ${C.border}`, borderRadius: 10, padding: '0.9rem 1rem' }}>
                <div style={{ fontSize: '1.5rem', fontWeight: 800, color }}>{val}</div>
                <div style={{ fontSize: '0.74rem', color: C.gray, fontWeight: 600 }}>{label}</div>
              </div>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.6fr) minmax(0, 1fr)', gap: '1rem', marginBottom: '2rem', alignItems: 'start' }}>
            {/* Konsolidierte Interessenten-Inbox */}
            <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 12, padding: '1.1rem 1.25rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: '0.8rem' }}>
                <Users size={16} color={C.navy} />
                <h3 style={{ fontWeight: 800, color: C.navy, fontSize: '0.95rem' }}>Interessenten</h3>
              </div>
              {overview.mandates.filter(m => m.parties.length).length === 0 && (
                <div style={{ color: C.gray, fontSize: '0.85rem' }}>{t('vk.keine_interessenten', 'Noch keine Interessenten in Ihren Mandaten.')}</div>
              )}
              {overview.mandates.filter(m => m.parties.length).map(m => (
                <div key={m.id} style={{ marginBottom: '1rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                    <span style={{ fontWeight: 700, color: C.navy, fontSize: '0.85rem' }}>{m.codename}</span>
                    <button onClick={() => navigate('/nachrichten')} style={{ display: 'flex', alignItems: 'center', gap: 5, ...smallBtn }}>
                      <MessageSquare size={12} /> Über die Plattform antworten
                    </button>
                  </div>
                  {m.parties.slice(0, 8).map((p, i) => (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0.28rem 0', borderTop: '1px solid var(--f-weich)', fontSize: '0.83rem', color: 'var(--f-leise)' }}>
                      <span style={{ width: 7, height: 7, borderRadius: '50%', background: p.active ? 'var(--f-gut)' : 'var(--f-linie-stark)', flexShrink: 0 }} />
                      <span style={{ fontWeight: 600 }}>{p.name}</span>
                      {p.company && <span style={{ color: C.gray }}>· {p.company}</span>}
                      <span style={{ marginLeft: 'auto', fontSize: '0.7rem', color: C.gray, background: C.lightBg, borderRadius: 10, padding: '0 0.5rem', fontWeight: 700 }}>{stageLabelOf(p.funnel_stage)}</span>
                    </div>
                  ))}
                </div>
              ))}
              <p style={{ fontSize: '0.72rem', color: C.gray, lineHeight: 1.5, marginTop: '0.4rem' }}>
                Aus Vertraulichkeitsgründen zeigen wir keine Kontaktdaten. Klarnamen erscheinen erst nach der Namensnennung. Die Kommunikation läuft über die Plattform.
              </p>
            </div>

            {/* Aktuelles (Mitteilungen) */}
            <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 12, padding: '1.1rem 1.25rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: '0.8rem' }}>
                <Bell size={16} color={C.navy} />
                <h3 style={{ fontWeight: 800, color: C.navy, fontSize: '0.95rem' }}>Aktuelles</h3>
              </div>
              {(!overview.recent || overview.recent.length === 0) && (
                <div style={{ color: C.gray, fontSize: '0.85rem' }}>{t('vk.keine_bewegung', 'Keine Bewegungen in den letzten 14 Tagen.')}</div>
              )}
              {(overview.recent || []).map((r, i) => (
                <div key={i} style={{ padding: '0.4rem 0', borderTop: i ? '1px solid var(--f-weich)' : 'none', fontSize: '0.8rem', color: 'var(--f-leise)' }}>
                  <span style={{ fontWeight: 700 }}>{r.name}</span> → {stageLabelOf(r.stage)}
                  <div style={{ fontSize: '0.7rem', color: C.gray }}>{r.codename} · {new Date(r.at).toLocaleDateString('de-DE')}</div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {/* Projects list */}
      {loading ? (
        <div style={{ textAlign: 'center', padding: '3rem', color: C.gray }}>Wird geladen…</div>
      ) : myProjects.length === 0 ? (
        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 12, padding: '3rem', textAlign: 'center' }}>
          <Building2 size={40} color={C.border} style={{ marginBottom: '1rem' }} />
          <h3 style={{ color: C.navy, marginBottom: '0.5rem' }}>{t('vk.kein_unternehmen', 'Noch kein Unternehmen eingereicht')}</h3>
          <p style={{ color: C.gray, fontSize: '0.875rem', marginBottom: '1.5rem' }}>{t('vk.kein_unternehmen_text', 'Klicken Sie auf „Unternehmen einreichen", um anzufangen.')}</p>
          <button
            onClick={() => setWizardEditId(null)}
            style={{ background: C.navy, color: 'var(--f-papier)', border: 'none', padding: '0.75rem 1.5rem', borderRadius: 8, cursor: 'pointer', fontWeight: 700 }}
          >
            Inserat erstellen
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {myProjects.map(p => (
            <div key={p.id} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: '1.25rem 1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.35rem' }}>
                  <span style={{ fontWeight: 700, color: C.navy, fontSize: '1rem' }}>{p.codename}</span>
                  <span style={statusStyle(p.status)}>{statusLabel(p.status)}</span>
                  {p.visibility === 'invite_only' && (
                    <span title={t('vk.vertraulich', 'Vertraulich: nur für eingeladene Personen sichtbar')}
                      style={{ background: 'var(--f-warn-hell)', color: 'var(--f-warn)', padding: '0.2rem 0.6rem', borderRadius: 6, fontSize: '0.72rem', fontWeight: 700 }}>
                      Vertraulich
                    </span>
                  )}
                </div>
                <div style={{ fontSize: '0.8rem', color: C.gray }}>{p.industry} · {p.region}</div>
                {p.short_description && (
                  <div style={{ fontSize: '0.8rem', color: 'var(--f-leise)', marginTop: '0.35rem', maxWidth: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {p.short_description}
                  </div>
                )}
                {/* ── Ein Entwurf sagt, dass er einer ist (v0.494) ──────────
                    Anlass: „Ich hab ein neues Projekt LUMEN angelegt. Leider
                    ist es nicht zu sehen. Was mach ich falsch?" Nichts. Ein
                    neues Mandat steht auf Entwurf, der Marktplatz zeigt nur
                    aktive, und das stand an keiner Stelle. Die Karte trug nur
                    das Woertchen „Entwurf" und einen Knopf „Bearbeiten". */}
                {p.status === 'draft' && (
                  <div style={{ fontSize: '0.78rem', color: 'var(--f-warn)', background: 'var(--f-warn-hell)', border: '1px solid var(--f-linie-stark)', borderRadius: 6, padding: '0.45rem 0.7rem', marginTop: '0.5rem', maxWidth: 560, lineHeight: 1.55 }}>
                    {t('vk.entwurf_hinweis', 'Noch nicht auf dem Marktplatz. Entwürfe sind nur für Sie sichtbar.')}
                    {' '}
                    {isAdmin
                      ? t('vk.entwurf_admin', 'Mit „Veröffentlichen" geht der Teaser live und passende Interessenten werden benachrichtigt.')
                      : t('vk.entwurf_verkaeufer', 'Mit „Zur Prüfung einreichen" sehen wir es uns an und schalten es frei.')}
                  </div>
                )}
                {p.status === 'draft' && p.review_note && (
                  <div style={{ fontSize: '0.78rem', color: 'var(--f-rot)', background: 'var(--f-rot-hell)', border: '1px solid var(--f-linie-stark)', borderRadius: 6, padding: '0.4rem 0.6rem', marginTop: '0.5rem', maxWidth: 500 }}>
                    Zurückgewiesen: {p.review_note}
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                {p.status === 'in_review' && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.78rem', color: 'var(--f-warn)', background: 'var(--f-warn-hell)', padding: '0.4rem 0.75rem', borderRadius: 6 }}>
                    <Clock size={13} /> Wartet auf Freigabe
                  </div>
                )}
                {p.status === 'active' && (
                  <>
                    {/* ── Der Datenraum gehört dem Mandanten (v0.559) ───────
                        Er soll ihn prüfen und freigeben, und dafür muss er ihn
                        zuerst finden. Bisher führte der Weg über das Mandat
                        und zwei weitere Klicks; hier steht er neben dem
                        Prozessstand, wo man ohnehin hinsieht. */}
                    <a href={`/mandat/${p.id}/safe`} style={{ ...smallBtn, textDecoration: 'none', display: 'inline-block' }}>
                      Datenraum
                    </a>
                    <button onClick={() => openPreview(p.id)} disabled={previewBusy} style={smallBtn}>Prozessstand</button>
                  </>
                )}
                {p.status !== 'closed' && (
                  <button onClick={() => setWizardEditId(p.id)} style={smallBtn}>Bearbeiten</button>
                )}
                {/* Der Knopf, der bisher fehlte. Der Server kann beides seit
                    Langem, die Oberflaeche hat es nie angeboten (v0.494). */}
                {p.status === 'draft' && (
                  isAdmin ? (
                    <button onClick={() => veroeffentlichen(p)} style={{ ...smallBtn, background: 'var(--f-gut)', color: 'var(--f-papier)', borderColor: 'var(--f-gut)' }}>
                      {t('vk.veroeffentlichen', 'Veröffentlichen')}
                    </button>
                  ) : (
                    <button onClick={() => einreichen(p)} style={{ ...smallBtn, background: C.navy, color: 'var(--f-papier)', borderColor: C.navy }}>
                      {t('vk.einreichen', 'Zur Prüfung einreichen')}
                    </button>
                  )
                )}
                {p.status === 'active' && (
                  <button onClick={() => lifecycle(p.id, 'paused')} style={smallBtn}>Pausieren</button>
                )}
                {p.status === 'paused' && (
                  <button onClick={() => lifecycle(p.id, 'active')} style={{ ...smallBtn, borderColor: 'var(--f-gut)', color: 'var(--f-gut)' }}>Reaktivieren</button>
                )}
                {['active', 'paused'].includes(p.status) && (
                  <button onClick={() => lifecycle(p.id, 'closed', t('vk.schliessen_frage', 'Inserat wirklich schließen? Es ist danach nicht mehr sichtbar.'))} style={{ ...smallBtn, borderColor: 'var(--f-linie-stark)', color: 'var(--f-rot)' }}>{t('vk.schliessen', 'Schließen')}</button>
                )}
                {p.status === 'closed' && (
                  <button onClick={() => lifecycle(p.id, 'active')} style={{ ...smallBtn, borderColor: 'var(--f-gut)', color: 'var(--f-gut)' }}>Reaktivieren</button>
                )}
                <div style={{ fontSize: '0.72rem', color: 'var(--f-leiser)', width: '100%', textAlign: 'right' }}>
                  {new Date(p.created_at).toLocaleDateString('de-DE')}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Mehr-Projekt-Funnel (nur lesen, ohne Kontaktdaten) */}
      <SellerFunnel projects={myProjects} show={showMsg} />

      {/* Prozessstand (reduzierter Funnel für den Mandanten) */}
      {preview && (() => {
        const d = preview;
        const active = d.stages.filter(s => (d.counts[s.key] || 0) > 0);
        const total = d.parties.length;
        return (
          <div onClick={() => setPreview(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
            <div onClick={e => e.stopPropagation()} style={{ background: 'var(--f-papier)', borderRadius: 12, width: 'min(640px, 96vw)', maxHeight: '88vh', overflow: 'auto' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '1.1rem 1.4rem', borderBottom: `1px solid ${C.border}` }}>
                <div>
                  <h2 style={{ fontWeight: 800, color: C.navy, fontSize: '1.05rem' }}>Prozessstand · {d.project.codename}</h2>
                  <div style={{ fontSize: '0.75rem', color: C.gray }}>{total} Interessent(en) im Prozess</div>
                </div>
                <button onClick={() => setPreview(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--f-leiser)' }}><X size={20} /></button>
              </div>
              <div style={{ padding: '1.1rem 1.4rem' }}>
                <p style={{ fontSize: '0.78rem', color: C.gray, marginBottom: '1rem', lineHeight: 1.5 }}>
                  Sie sehen die interessierten Parteien und wie weit sie im Prozess sind. Aus Vertraulichkeitsgründen zeigen wir keine Kontaktdaten.
                </p>
                {!active.length && <div style={{ color: C.gray, fontSize: '0.85rem' }}>{t('vk.keine_im_prozess', 'Noch keine Interessenten im Prozess.')}</div>}
                {active.map(s => (
                  <div key={s.key} style={{ marginBottom: '1rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: '0.4rem' }}>
                      <span style={{ fontWeight: 800, color: C.navy, fontSize: '0.9rem' }}>{s.label}</span>
                      <span style={{ background: C.lightBg, color: C.navy, borderRadius: 10, padding: '0 0.5rem', fontSize: '0.72rem', fontWeight: 700 }}>{d.counts[s.key]}</span>
                    </div>
                    {d.parties.filter(p => p.funnel_stage === s.key).map((p, i) => (
                      <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0.28rem 0', borderTop: '1px solid var(--f-weich)', fontSize: '0.85rem', color: 'var(--f-leise)' }}>
                        <span style={{ width: 7, height: 7, borderRadius: '50%', background: p.active ? 'var(--f-gut)' : 'var(--f-linie-stark)', flexShrink: 0 }} />
                        <span style={{ fontWeight: 600 }}>{p.name}</span>
                        {p.company && <span style={{ color: C.gray }}>· {p.company}</span>}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Inserat-Wizard (neu anlegen oder Entwurf bearbeiten) */}
      {wizardEditId !== undefined && (
        <ListingWizard
          existingId={wizardEditId}
          onClose={() => setWizardEditId(undefined)}
          onDone={closeWizard}
        />
      )}
    </div>
  );
}
