import React, { useState, useEffect } from 'react';
import { naceLabel } from '../constants/projectOptions';
import { useParams, Link, useNavigate } from 'react-router-dom';
import ProjectEditModal from '../components/ProjectEditModal';
import SuccessionCandidates from '../components/SuccessionCandidates';
import TeamModal from '../components/TeamModal';
import { api, getToken } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useT, useI18n } from '../i18n';
import NDASignModal from '../components/NDASignModal';
import DataRoomBrowser from '../components/DataRoomBrowser';
import SafeDataRoom from '../components/SafeDataRoom';
import Korrespondenz from '../components/Korrespondenz';
import { kpiWert } from '../utils/kpi';
import {
  Lock, CheckCircle, Clock, FileText, MapPin, Building2,
  ChevronRight, AlertCircle, Download, PenLine, TrendingUp,
  Users, Calendar, Shield, Euro, Percent, BarChart3,
  Target, Briefcase, Globe, Lightbulb, PieChart, Phone, Mail, MessageSquare,
} from 'lucide-react';

// Die Farben dieser Seite zeigen seit v0.534 auf das Gestaltungsregelwerk
// (arbeitsflaeche.css). Die Werte selbst stehen dort und nirgends sonst.
const C = {
  navy:   'var(--f-tinte)',
  accent: 'var(--f-primaer)',
  steel:  'var(--f-leiser)',
  bg:     'var(--f-weich)',
  card:   'var(--f-papier)',
  border: 'var(--f-linie)',
  text:   'var(--f-tinte)',
  muted:  'var(--f-leise)',
};

// Der Schlüssel steht neben dem deutschen Text. Übersetzt wird erst beim
// Zeichnen: am Modulrand gibt es weder eine gewählte Sprache noch t().
const statusMap = {
  // v0.489: „Pruefung ausstehend" stimmte nicht. Es wird nichts geprueft,
  // die Vereinbarung liegt sofort bereit.
  requested: { schluessel: 'pd.nda_bereit', label: 'Vertraulichkeitsvereinbarung liegt bereit', icon: PenLine, color: 'var(--f-warn)', bg: 'var(--f-warn-hell)' },
  sent:      { schluessel: 'pd.nda_versendet',   label: 'NDA versendet - bitte unterschreiben', icon: PenLine,     color: 'var(--f-primaer)', bg: 'var(--f-weich)' },
  // Seit v0.489 geht der Datenraum mit der Unterschrift auf, es ist also
  // keine Freigabe mehr ausstehend. Vertrauliches bleibt einzeln freizugeben.
  signed:    { schluessel: 'pd.nda_unterschrieben', label: 'Unterzeichnet, Unterlagen freigeschaltet', icon: CheckCircle, color: 'var(--f-gut)', bg: 'var(--f-gut-hell)' },
  approved:  { schluessel: 'pd.zugang_frei',     label: 'Zugang freigeschaltet',                icon: CheckCircle, color: 'var(--f-gut)', bg: 'var(--f-gut-hell)' },
  rejected:  { schluessel: 'pd.zugang_abgelehnt', label: 'Zugang abgelehnt',                    icon: AlertCircle, color: 'var(--f-rot)', bg: 'var(--f-rot-hell)' },
};

// Die Sprache kommt als Parameter herein, damit die Funktion am Modulrand
// stehen bleiben kann.
const fmt = (v, lang) => v != null ? `${v.toLocaleString(lang === 'en' ? 'en-GB' : 'de-DE')} Mio. €` : 'k. A.';

function KpiCard({ label, value, icon: Icon }) {
  return (
    <div style={{ background: C.bg, borderRadius: 6, padding: '0.9rem 1rem', border: `1px solid ${C.border}` }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', marginBottom: '0.3rem' }}>
        {Icon && <Icon size={12} color={C.muted} />}
        <span style={{ fontSize: '0.64rem', color: C.muted, letterSpacing: '0.08em', fontWeight: 600 }}>{label}</span>
      </div>
      <div style={{ fontWeight: 700, color: C.text, fontSize: '1rem', lineHeight: 1.2 }}>{value || 'k. A.'}</div>
    </div>
  );
}

// Alle Tabs: immer gleich für beide Mandate-Typen
// Der Schlüssel steht neben dem deutschen Text: übersetzt wird erst beim
// Zeichnen, denn am Modulrand gibt es noch keine gewählte Sprache.
const ALL_TABS = [
  ['overview',   'pd.tab_overview',   'Überblick'],
  ['company',    'pd.tab_company',    'Unternehmen'],
  ['market',     'pd.tab_market',     'Markt & Potenzial'],
  ['financials', 'pd.tab_financials', 'Finanzen'],
  ['documents',  'pd.tab_documents',  'Dokumente'],
  ['qa',         'qa.titel',          'Q&A'],
  ['contact',    'pd.tab_contact',    'Kontakt'],
];

// Nur fuer die Verwaltung (v0.454). Bewusst nicht in ALL_TABS: Ein Reiter,
// den ein Kaeufer auch nur sieht, verraet schon, dass es ihn gibt. Die
// Berechtigung entscheidet ohnehin der Server; das hier ist die zweite,
// sichtbare Haelfte.
const VERWALTUNGS_ROLLEN = ['super_admin', 'advisor', 'tenant_owner'];
const KORRESPONDENZ_TAB = ['korrespondenz', 'pd.tab_korrespondenz', 'Korrespondenz'];

// Tabs die immer zugänglich sind (ohne NDA)
const PUBLIC_TABS = ['overview', 'contact'];

function LockedTabPlaceholder({ onRequestNDA, onSign, user, ndaStatus, navigate }) {
  // Siehe DealCard: eigene Übersetzung, sonst stürzt genau der Fall ab, der
  // hier gezeigt werden soll, nämlich ein Interessent ohne Freigabe.
  const t = useT();
  // Nach dem Anfordern muss der Käufer die NDA selbst digital zeichnen. Deshalb
  // hier NICHT nur „wird geprüft" zeigen, sondern aktiv zum Unterzeichnen führen.
  const needsSign = ndaStatus === 'requested' || ndaStatus === 'sent';
  const message = !user
    ? t('pd.hinweis_registrieren', 'Registrieren Sie sich, um Zugang zu vertraulichen Informationen anzufordern.')
    : ndaStatus === 'signed'
      ? t('pd.hinweis_unterzeichnet', 'Ihre Vertraulichkeitsvereinbarung ist unterzeichnet und wird kurz geprüft. Danach schalten wir Datenraum und Q&A frei.')
      : needsSign
        ? t('pd.hinweis_ein_schritt', 'Nur noch ein Schritt: Zeichnen Sie die Vertraulichkeitsvereinbarung digital, das dauert zwei Minuten. Danach sind Kurzprofil, Unterlagen und Datenraum sofort für Sie frei.')
        : t('pd.hinweis_zugang_anfordern', 'Fordern Sie Zugang an, dann können Sie die Vertraulichkeitsvereinbarung direkt digital zeichnen und erhalten die Unterlagen.');
  return (
    <div style={{
      background: C.bg,
      border: `1px solid ${C.border}`,
      borderRadius: 6,
      padding: '2.5rem 2rem',
      textAlign: 'center',
    }}>
      <div style={{
        width: 48, height: 48, background: `${C.navy}0d`,
        borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center',
        margin: '0 auto 1rem',
      }}>
        <Lock size={22} color={C.navy} />
      </div>
      <h3 style={{ fontWeight: 700, color: C.text, marginBottom: '0.5rem', fontSize: '1rem' }}>
        NDA erforderlich
      </h3>
      <p style={{ color: C.muted, fontSize: '0.83rem', lineHeight: 1.6, marginBottom: '1.25rem', maxWidth: 320, margin: '0 auto 1.25rem' }}>
        {message}
      </p>
      {!user ? (
        <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center' }}>
          <Link to="/registrieren" style={{ background: C.navy, color: 'var(--f-papier)', padding: '0.6rem 1.25rem', borderRadius: 6, textDecoration: 'none', fontWeight: 600, fontSize: '0.85rem' }}>
            Registrieren
          </Link>
          <Link to="/login" style={{ background: 'transparent', border: `1px solid ${C.navy}`, color: C.navy, padding: '0.6rem 1.25rem', borderRadius: 6, textDecoration: 'none', fontWeight: 600, fontSize: '0.85rem' }}>
            Anmelden
          </Link>
        </div>
      ) : needsSign ? (
        <button onClick={onSign} style={{ background: 'var(--f-primaer)', color: 'var(--f-papier)', border: 'none', padding: '0.7rem 1.6rem', borderRadius: 6, cursor: 'pointer', fontWeight: 700, fontSize: '0.9rem' }}>
          NDA jetzt digital zeichnen
        </button>
      ) : !ndaStatus ? (
        <button onClick={onRequestNDA} style={{ background: C.navy, color: 'var(--f-papier)', border: 'none', padding: '0.65rem 1.5rem', borderRadius: 6, cursor: 'pointer', fontWeight: 600, fontSize: '0.85rem' }}>
          Zugang anfordern
        </button>
      ) : null}
    </div>
  );
}

export default function ProjectDetail() {
  const t = useT();
  const { lang } = useI18n();
  const { id } = useParams();
  const { user, loading: authLaeuft } = useAuth();
  const navigate = useNavigate();
  const [teaser, setTeaser] = useState(null);
  const [fullData, setFullData] = useState(null);
  const [ndaStatus, setNdaStatus] = useState(null);
  const [ndaId, setNdaId] = useState(null);
  // v0.504: Ein NDA, der ausserhalb der Plattform unterschrieben und von der
  // Beratung hinterlegt wurde. Er taucht im Online-Status nicht auf, und ohne
  // diese Abfrage sähe der Unterzeichner seinen eigenen Vertrag nirgends.
  const [externerNda, setExternerNda] = useState(null);
  // v0.506: Der Nachweis, getrennt vom Zugang. Siehe utils/ndaNachweis.js.
  const [nachweis, setNachweis] = useState(null);
  const [loading, setLoading] = useState(true);
  const [requesting, setRequesting] = useState(false);
  const [contacting, setContacting] = useState(false);
  // Sprint 18: Folgen (Stern) + ähnliche Mandate
  const [watched, setWatched] = useState(false);
  const [similar, setSimilar] = useState([]);
  // Sprint 19: Team & Einladungen
  const [showTeam, setShowTeam] = useState(false);
  const [showNDAModal, setShowNDAModal] = useState(false);
  const [error, setError] = useState('');
  // Ein Verweis aus einer Nachricht sieht so aus: /projekte/7?dok=123. Er soll
  // unmittelbar bei den Dokumenten landen, nicht im Ueberblick, sonst sucht der
  // Empfaenger wieder selbst.
  // Ein Verweis aus einer E-Mail trifft oft jemanden, der nicht angemeldet
  // ist. Ohne diesen Umweg landet er auf der Mandatsseite, sieht den Teaser,
  // findet das Dokument nicht und haelt den Link fuer kaputt. Mit ?redirect
  // kommt er nach der Anmeldung genau dort an, wo der Link hinzeigt (v0.451).
  useEffect(() => {
    if (user || authLaeuft) return;
    try {
      const p = new URLSearchParams(window.location.search);
      if (!p.get('dok')) return;
      const ziel = window.location.pathname + window.location.search;
      window.location.replace(`/login?redirect=${encodeURIComponent(ziel)}`);
    } catch { /* ohne URL-Parser kein Umweg */ }
  }, [user, authLaeuft]);

  const dokVerweis = (() => {
    try { const v = new URLSearchParams(window.location.search).get('dok'); return v ? Number(v) : null; }
    catch { return null; }
  })();
  const [activeTab, setActiveTab] = useState(() => {
    try {
      const p = new URLSearchParams(window.location.search);
      return p.get('tab') || (p.get('dok') ? 'documents' : 'overview');
    } catch { return 'overview'; }
  });
  const [publicDocs, setPublicDocs] = useState([]);
  const [gatedDocs, setGatedDocs] = useState([]); // IM/Datenraum-Dokumente (serverseitig gate-gefiltert)
  const [showEdit, setShowEdit] = useState(false); // Mandats-Pflege über Marktplatz
  // Sprint 4: Q&A-Modul
  const [questions, setQuestions] = useState([]);
  const [newQuestion, setNewQuestion] = useState('');
  const [qaMsg, setQaMsg] = useState('');
  const [qaDrafts, setQaDrafts] = useState({}); // Admin-Antwortentwürfe je Frage-ID

  const isAdmin = user && ['super_admin', 'advisor'].includes(user.role);
  const isStartup = teaser?.mandate_type === 'fundraising';

  useEffect(() => { loadProject(); }, [id, user]);

  async function loadProject() {
    setLoading(true);
    try {
      const teaserData = await api.get(`/projects/${id}/teaser`);
      setTeaser(teaserData);
      // Dokumente laden: der Server filtert bereits nach Gate-Status:
      // Teaser immer, IM ab NDA-Signatur, Datenraum ab Admin-Freigabe (Sprint 3)
      try {
        const docs = await api.get(`/documents/${id}`);
        setPublicDocs((docs || []).filter(d => d.access_level === 'public'));
        setGatedDocs((docs || []).filter(d => d.access_level !== 'public'));
      } catch { /* ignore */ }

      if (user) {
        if (isAdmin) {
          try {
            const full = await api.get(`/projects/${id}`);
            setFullData(full); setNdaStatus('admin');
          } catch { /* ignore */ }
          // Die Fragen fehlten hier (v0.442). Geladen wurden sie nur im Zweig
          // für Interessenten, und zwar erst ab freigegebenem Datenraum. Als
          // Verwaltender stand deshalb „Noch keine Fragen gestellt", während im
          // Verwaltungsbereich dieselben Fragen zu sehen waren.
          try { setQuestions(await api.get(`/projects/${id}/questions`)); } catch { /* ignore */ }
        } else {
          const ndaData = await api.get(`/ndas/${id}/status`);
          setNdaStatus(ndaData.status);
          setNachweis(ndaData.nachweis || null);
          if (ndaData.id) setNdaId(ndaData.id);
          if (ndaData.status === 'approved') {
            try { const full = await api.get(`/projects/${id}`); setFullData(full); } catch { /* ignore */ }
          }
          // Q&A ab unterschriebenem NDA, nicht erst ab Datenraum-Freigabe. Der
          // Server entscheidet, hier wird nur gefragt; scheitert es, bleibt die
          // Liste leer und der Hinweis im Reiter erklärt den Grund.
          if (['signed', 'approved'].includes(ndaData.status)) {
            try { setQuestions(await api.get(`/projects/${id}/questions`)); } catch { /* ignore */ }
          }
          // v0.504: Wurde der NDA per Mail unterschrieben und von der Beratung
          // hinterlegt, steht er in keiner dieser Abfragen. Er gehört dem
          // Unterzeichner trotzdem.
          try {
            const meine = await api.get('/nda-dokumente/meine/uebersicht');
            setExternerNda((meine || []).find((m) => String(m.project_id) === String(id)) || null);
          } catch { /* ignore */ }
        }
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function requestNDA() {
    if (!user) return navigate('/registrieren');
    setRequesting(true);
    try {
      const result = await api.post('/ndas', { project_id: parseInt(id) });
      setNdaStatus('requested');
      if (result.id) setNdaId(result.id);
      // v0.489: Ein Klick statt zwei.
      //
      // Bisher legte „NDA anfordern" nur einen Satz in der Datenbank an, und
      // der Nutzer musste danach ein zweites Mal klicken, um die Vereinbarung
      // ueberhaupt zu sehen. Dafuer gab es keinen fachlichen Grund: Der Text
      // steht sofort bereit, die Unterschrift ist derselbe Vorgang. Also
      // oeffnet sich das Dokument jetzt direkt.
      //
      // Bei Startup-Finanzierungen bleibt es beim Anfragen: Dort gibt es
      // keine Vereinbarung zu unterschreiben, die Beratung gibt die
      // Unterlagen ohne NDA frei.
      if (!isStartup) setShowNDAModal(true);
    } catch (e) {
      if (e.message?.includes('bereits')) setNdaStatus('requested');
      // v0.488: Fehlt etwas im Profil, ist eine Fehlermeldung die falsche
      // Antwort. Der Nutzer weiss dann, dass etwas fehlt, aber nicht was und
      // nicht wo. Also fuehren wir ihn hin, merken uns die Stelle und bringen
      // ihn nach dem Speichern zurueck.
      else if (e.code === 'PROFILE_INCOMPLETE') {
        const zurueck = encodeURIComponent(`/projekte/${id}`);
        const fehlt = encodeURIComponent((e.missing || []).join(','));
        navigate(`/profil?weiter=${zurueck}&fehlt=${fehlt}&grund=nda`);
      } else setError(e.message);
    } finally {
      setRequesting(false);
    }
  }

  // Sprint 18: ähnliche Mandate + Folgen-Status laden
  useEffect(() => {
    api.get(`/community/similar/${id}`).then(setSimilar).catch(() => {});
    if (user) api.get('/community/watchlist/ids').then(ids => setWatched((ids || []).includes(Number(id)))).catch(() => {});
  }, [id, user]);

  // Sprint 18: Mandat folgen / entfolgen (Stern)
  async function toggleFollow() {
    if (!user) return navigate('/registrieren');
    try {
      if (watched) { await api.delete(`/community/watchlist/${id}`); setWatched(false); }
      else { await api.post('/community/watchlist', { project_id: Number(id) }); setWatched(true); }
    } catch (e) { setError(e.message); }
  }

  // Sprint 15: „Interesse → Chat": Berater kontaktieren und Chat-Thread öffnen
  async function contactAdvisor() {
    if (!user) return navigate('/registrieren');
    setContacting(true);
    try {
      const r = await api.post('/messages/contact-advisor', { project_id: parseInt(id) });
      navigate('/nachrichten', { state: { openPartner: r.partner_id } });
    } catch (e) {
      setError(e.message);
    } finally {
      setContacting(false);
    }
  }

  if (loading) return (
    <div style={{ padding: '4rem', textAlign: 'center', color: C.muted }}>
      <div style={{ width: 36, height: 36, margin: '0 auto 1rem', border: `3px solid ${C.border}`, borderTop: `3px solid ${C.navy}`, borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      <div style={{ fontSize: '0.875rem' }}>{t('pd.laedt', 'Mandat wird geladen...')}</div>
    </div>
  );
  if (error) return (
    <div style={{ padding: '3rem', textAlign: 'center' }}>
      <div style={{ color: 'var(--f-rot)', fontSize: '0.9rem', background: 'var(--f-rot-hell)', padding: '1rem', borderRadius: 6, display: 'inline-block', border: '1px solid var(--f-linie-stark)' }}>{error}</div>
    </div>
  );
  if (!teaser) return null;

  const approved = ndaStatus === 'approved' || ndaStatus === 'admin';
  // Sprint 3: Nach NDA-Signatur ist das IM automatisch freigeschaltet
  const imUnlocked = approved || ndaStatus === 'signed';

  // Aktiver Tab prüfen ob zugänglich (Dokumente bereits ab NDA-Signatur)
  const canViewTab = (key) => PUBLIC_TABS.includes(key) || approved || (key === 'documents' && imUnlocked);

  const handleTabClick = (key) => {
    setActiveTab(key);
  };

  // ── Tab-Inhalte ──────────────────────────────────────────────────────────

  async function downloadTeaserPdf() {
    try {
      const res = await fetch(`/api/projects/${teaser.id}/teaser.pdf`, { headers: { Authorization: `Bearer ${getToken()}` } });
      if (!res.ok) throw new Error('Fehler');
      const b = await res.blob(); const u = URL.createObjectURL(b);
      const a = document.createElement('a'); a.href = u; a.download = `Kurzprofil_${teaser.codename}.pdf`; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(u);
    } catch (e) { /* still */ }
  }

  const renderTabContent = () => {
    // Überblick: öffentlich
    if (activeTab === 'overview') {
      return (
        <div>
          <p style={{ color: 'var(--f-tinte)', lineHeight: 1.8, marginBottom: '1.5rem', fontSize: '0.9rem' }}>
            {teaser.short_description}
          </p>

          {/* Highlights */}
          {teaser.highlights?.length > 0 && (
            <div style={{ marginBottom: '1.5rem' }}>
              <h4 style={{ fontWeight: 700, color: C.text, marginBottom: '0.75rem', fontSize: '0.88rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <CheckCircle size={14} color={C.steel} /> Investment Highlights
              </h4>
              {teaser.highlights.map((h, i) => (
                <div key={i} style={{ display: 'flex', gap: '0.6rem', marginBottom: '0.5rem', alignItems: 'flex-start' }}>
                  <div style={{ width: 5, height: 5, borderRadius: '50%', background: C.steel, marginTop: 8, flexShrink: 0 }} />
                  <span style={{ fontSize: '0.875rem', color: 'var(--f-tinte)', lineHeight: 1.6 }}>{h}</span>
                </div>
              ))}
            </div>
          )}

          {/* Kurzprofil als PDF (eingeloggte Nutzer), mit Audit-Trail */}
          {user && (
            <button onClick={downloadTeaserPdf} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', background: C.bg, color: C.navy, border: `1px solid ${C.border}`, borderRadius: 6, padding: '0.5rem 0.9rem', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer', marginBottom: '1.25rem' }}>
              ⬇ Kurzprofil als PDF
            </button>
          )}

          {/* Übergeber-Sicht: passende Nachfolge-Kandidaten (nur Pfleger, nur Nachfolge-Mandate) */}
          {teaser.can_manage && ['Nachfolge', 'MBO', 'MBI'].includes(teaser.deal_type) && (
            <SuccessionCandidates projectId={teaser.id} isAdmin={isAdmin} />
          )}

          {/* Exposé: nach NDA (IM-Gate) bzw. für Pfleger */}
          {(imUnlocked || teaser.can_manage) && (
            <Link to={`/projekte/${teaser.id}/expose`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', background: C.navy, color: 'var(--f-papier)', borderRadius: 8, padding: '0.9rem 1.1rem', textDecoration: 'none', marginBottom: '1.25rem' }}>
              <span style={{ display: 'flex', flexDirection: 'column' }}>
                <span style={{ fontWeight: 700, fontSize: '0.9rem' }}>{t('pd.expose_ansehen', 'Vollständiges Exposé ansehen')}</span>
                <span style={{ fontSize: '0.76rem', color: 'rgba(255,255,255,0.7)' }}>{teaser.can_manage ? 'Editor / Vorschau des Verkaufs-Exposés' : 'Eckdaten, Unternehmensprofil & Kaufpreisvorstellung'}</span>
              </span>
              <span style={{ background: 'var(--pxl-gold)', color: 'var(--f-tinte)', borderRadius: 6, padding: '0.35rem 0.8rem', fontSize: '0.78rem', fontWeight: 700 }}>{t('pd.oeffnen', 'Öffnen')} →</span>
            </Link>
          )}

          {/* Hinweis für zugeordnete Betrachter ohne Pflegerecht */}
          {user && !teaser.can_manage && teaser.project_role === 'viewer' && (
            <div style={{ background: 'var(--f-warn-hell)', border: '1px solid var(--f-linie-stark)', borderRadius: 6, padding: '0.9rem 1.1rem', marginTop: '1rem', display: 'flex', alignItems: 'flex-start', gap: '0.6rem' }}>
              <Lock size={15} color="var(--f-warn)" style={{ marginTop: 2, flexShrink: 0 }} />
              <div style={{ fontSize: '0.82rem', color: 'var(--f-warn)', lineHeight: 1.55 }}>
                Sie sind für dieses Mandat als Betrachter freigeschaltet, aber noch nicht als Pfleger. Zum Bearbeiten der Daten bitten wir Sie, sich an Ihren Ansprechpartner bei Phalanx zu wenden.
              </div>
            </div>
          )}

          {/* NDA-Aufforderung wenn nicht freigegeben */}
          {!approved && (
            <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, padding: '1.25rem', marginTop: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
                <Lock size={14} color={C.navy} />
                <span style={{ fontWeight: 600, color: C.text, fontSize: '0.88rem' }}>
                  {isStartup ? t('pd.unterlagen_nach_freigabe', 'Unterlagen nach Freigabe') : t('pd.infos_nach_nda', 'Vollständige Informationen nach NDA-Freigabe')}
                </span>
              </div>
              <p style={{ color: C.muted, fontSize: '0.82rem', lineHeight: 1.6, marginBottom: '1rem' }}>
                {isStartup
                  ? t('pd.hinweis_pitchdeck', 'Pitch Deck und Kurzprofil geben wir nach kurzer Prüfung frei, ein NDA ist dafür nicht nötig. Für den Datenraum sprechen wir Sie gesondert an.')
                  : t('pd.hinweis_nach_nda', 'Vollständige Unternehmensbeschreibung, Finanzdaten, Teamdetails und vertrauliche Dokumente werden nach NDA-Freigabe zugänglich.')}
              </p>
              {!user ? (
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <Link to="/registrieren" style={{ background: C.navy, color: 'var(--f-papier)', padding: '0.55rem 1rem', borderRadius: 6, textDecoration: 'none', fontWeight: 600, fontSize: '0.82rem' }}>Registrieren</Link>
                  <Link to="/login" style={{ border: `1px solid ${C.navy}`, color: C.navy, padding: '0.55rem 1rem', borderRadius: 6, textDecoration: 'none', fontWeight: 600, fontSize: '0.82rem' }}>Anmelden</Link>
                </div>
              ) : !ndaStatus ? (
                <button onClick={requestNDA} disabled={requesting} style={{ background: C.navy, color: 'var(--f-papier)', border: 'none', padding: '0.55rem 1.25rem', borderRadius: 6, cursor: 'pointer', fontWeight: 600, fontSize: '0.82rem', opacity: requesting ? 0.7 : 1 }}>
                  {requesting ? 'Wird angefragt…' : (isStartup ? 'Unterlagen anfragen' : 'NDA anfordern')}
                </button>
              ) : (
                <div style={{ fontSize: '0.82rem', color: 'var(--f-leise)' }}>
                  {isStartup && ndaStatus === 'requested'
                    ? t('pd.hinweis_angefragt', 'Angefragt. Wir prüfen kurz und geben die Unterlagen dann frei.')
                    : (statusMap[ndaStatus] ? t(statusMap[ndaStatus].schluessel, statusMap[ndaStatus].label) : 'NDA-Status: ' + ndaStatus)}
                </div>
              )}
            </div>
          )}

          {/* Nach NDA-Freigabe: vollständige Beschreibung + Problem/Lösung */}
          {approved && fullData && (
            <>
              {fullData.details?.full_description && fullData.details.full_description !== teaser.short_description && (
                <div style={{ marginTop: '1.25rem' }}>
                  <h4 style={{ fontWeight: 700, color: C.text, marginBottom: '0.6rem', fontSize: '0.88rem' }}>{t('pd.beschreibung_voll', 'Vollständige Beschreibung')}</h4>
                  <p style={{ color: 'var(--f-tinte)', lineHeight: 1.8, fontSize: '0.9rem' }}>{fullData.details.full_description}</p>
                </div>
              )}

              {isStartup && fullData.details?.problem_solution && (
                <div style={{ background: `${C.navy}06`, borderRadius: 6, padding: '1.1rem', marginTop: '1.25rem', border: `1px solid ${C.border}` }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.5rem' }}>
                    <Lightbulb size={14} color={C.navy} />
                    <span style={{ fontWeight: 700, color: C.text, fontSize: '0.85rem' }}>{t('pd.problem_loesung', 'Problem & Lösung')}</span>
                  </div>
                  <p style={{ color: 'var(--f-leise)', fontSize: '0.83rem', lineHeight: 1.65 }}>{fullData.details.problem_solution}</p>
                </div>
              )}

              {fullData.details?.key_risks && (
                <div style={{ marginTop: '1rem', background: 'var(--f-papier)8e1', borderRadius: 6, padding: '0.9rem', border: '1px solid var(--f-linie-stark)' }}>
                  <h4 style={{ fontWeight: 600, color: 'var(--f-warn)', marginBottom: '0.35rem', fontSize: '0.8rem' }}>Wesentliche Risiken</h4>
                  <p style={{ color: 'var(--f-warn)', fontSize: '0.82rem', lineHeight: 1.5 }}>{fullData.details.key_risks}</p>
                </div>
              )}
            </>
          )}

          {/* Sprint 18: Ähnliche Mandate: Cross-Discovery, auch ohne NDA sichtbar */}
          {similar.length > 0 && (
            <div style={{ marginTop: '2rem', paddingTop: '1.5rem', borderTop: `1px solid ${C.border}` }}>
              <h4 style={{ fontWeight: 700, color: C.text, marginBottom: '0.9rem', fontSize: '0.88rem' }}>{t('pd.aehnliche', 'Ähnliche Mandate')}</h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '0.75rem' }}>
                {similar.map(s => (
                  <Link key={s.id} to={`/projekte/${s.id}`} style={{ textDecoration: 'none', background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.85rem 1rem', display: 'block' }}>
                    <div style={{ fontWeight: 700, color: C.navy, fontSize: '0.88rem', marginBottom: 2 }}>
                      {s.sector_emoji ? `${s.sector_emoji} ` : ''}{s.codename}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: C.muted, marginBottom: 4 }}>
                      {[naceLabel(s.industry, lang), s.region].filter(Boolean).join(' · ')}
                    </div>
                    {s.revenue_band && s.revenue_band !== 'k. A.' && (
                      <div style={{ fontSize: '0.72rem', color: C.text, fontWeight: 600 }}>Umsatz {s.revenue_band}</div>
                    )}
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      );
    }

    // Unternehmen: NDA-geschützt
    if (activeTab === 'company') {
      if (!canViewTab('company')) return <LockedTabPlaceholder onRequestNDA={requestNDA} onSign={() => setShowNDAModal(true)} user={user} ndaStatus={ndaStatus} navigate={navigate} />;
      return (
        <div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0.75rem', marginBottom: '1.5rem' }}>
            {isStartup ? (
              <>
                <KpiCard label={t('pd.gruendungsjahr', 'GRÜNDUNGSJAHR')} value={fullData?.details?.founding_year || 'k. A.'} icon={Calendar} />
                <KpiCard label="MITARBEITER" value={fullData?.details?.employees ? `${fullData.details.employees} Personen` : 'k. A.'} icon={Users} />
              </>
            ) : (
              <>
                <KpiCard label="MITARBEITER" value={fullData?.details?.employees || 'k. A.'} icon={Users} />
                <KpiCard label={t('pd.gruendungsjahr', 'GRÜNDUNGSJAHR')} value={fullData?.details?.founding_year || 'k. A.'} icon={Calendar} />
                <KpiCard label="STANDORT" value={teaser.location_city || teaser.region || 'k. A.'} icon={MapPin} />
                <KpiCard label="BRANCHE" value={naceLabel(teaser.industry, lang) || 'k. A.'} icon={Building2} />
              </>
            )}
          </div>

          {fullData?.details?.team_description && (
            <div style={{ marginBottom: '1.25rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.6rem' }}>
                <Users size={14} color={C.navy} />
                <h4 style={{ fontWeight: 700, color: C.text, fontSize: '0.9rem', margin: 0 }}>
                  {isStartup ? t('pd.gruenderteam', 'Gründerteam') : t('pd.management', 'Management')}
                </h4>
              </div>
              <p style={{ color: 'var(--f-tinte)', fontSize: '0.85rem', lineHeight: 1.75, whiteSpace: 'pre-line' }}>
                {fullData.details.team_description}
              </p>
            </div>
          )}

          {!isStartup && fullData?.details?.growth_strategy && (
            <div>
              <h4 style={{ fontWeight: 600, color: C.text, marginBottom: '0.5rem', fontSize: '0.875rem' }}>Wachstumsstrategie</h4>
              <p style={{ color: 'var(--f-leise)', fontSize: '0.85rem', lineHeight: 1.6 }}>{fullData.details.growth_strategy}</p>
            </div>
          )}

          {isStartup && fullData?.details?.traction_highlights && (() => {
            try {
              const t = JSON.parse(fullData.details.traction_highlights);
              if (t.length > 0) return (
                <div style={{ marginTop: '1rem' }}>
                  <h4 style={{ fontWeight: 700, color: C.text, marginBottom: '0.6rem', fontSize: '0.85rem' }}>Traktion</h4>
                  {t.map((item, i) => (
                    <div key={i} style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.4rem', alignItems: 'flex-start' }}>
                      <CheckCircle size={13} color={C.steel} style={{ marginTop: 3, flexShrink: 0 }} />
                      <span style={{ fontSize: '0.83rem', color: 'var(--f-tinte)', lineHeight: 1.5 }}>{item}</span>
                    </div>
                  ))}
                </div>
              );
            } catch { return null; }
          })()}

          {!fullData?.details && (
            <p style={{ color: C.muted, fontSize: '0.875rem' }}>{t('pd.details_im_cim', 'Unternehmensdetails werden im CIM bereitgestellt.')}</p>
          )}
        </div>
      );
    }

    // Markt & Potenzial: NDA-geschützt
    if (activeTab === 'market') {
      if (!canViewTab('market')) return <LockedTabPlaceholder onRequestNDA={requestNDA} onSign={() => setShowNDAModal(true)} user={user} ndaStatus={ndaStatus} navigate={navigate} />;
      return (
        <div>
          {teaser.tam_band && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.75rem', marginBottom: '1.5rem' }}>
              {[
                { key: 'TAM', label: 'Total Addressable Market', value: teaser.tam_band, accent: false },
                { key: 'SAM', label: 'Serviceable Addressable Market', value: 'k. A.', accent: false },
                { key: 'SOM', label: 'Serviceable Obtainable Market', value: 'k. A.', accent: true },
              ].map(({ key, label, value, accent }) => (
                <div key={key} style={{ background: accent ? 'var(--f-gut-hell)' : C.bg, borderRadius: 6, padding: '1rem', textAlign: 'center', border: `1px solid ${accent ? 'var(--f-linie-stark)' : C.border}` }}>
                  <div style={{ fontSize: '0.62rem', color: C.muted, letterSpacing: '0.09em', fontWeight: 700, marginBottom: '0.35rem' }}>{key}</div>
                  <div style={{ fontWeight: 800, color: accent ? 'var(--f-gut)' : C.text, fontSize: '1.1rem' }}>{value}</div>
                  <div style={{ fontSize: '0.68rem', color: C.muted, marginTop: '0.2rem' }}>{label}</div>
                </div>
              ))}
            </div>
          )}
          <p style={{ color: 'var(--f-leise)', fontSize: '0.83rem', lineHeight: 1.7 }}>
            Vollständige Marktanalyse und Wettbewerbslandschaft im Confidential Information Memorandum (CIM).
          </p>
        </div>
      );
    }

    // Finanzen: NDA-geschützt
    if (activeTab === 'financials') {
      if (!canViewTab('financials')) return <LockedTabPlaceholder onRequestNDA={requestNDA} onSign={() => setShowNDAModal(true)} user={user} ndaStatus={ndaStatus} navigate={navigate} />;

      if (isStartup) {
        // Startup: Mittelverwendung + Meilensteine
        return (
          <div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0.75rem', marginBottom: '1.5rem' }}>
              <KpiCard label="RUNDEN-VOLUMEN" value={kpiWert(teaser.investment_needed, 'geld')} icon={Euro} />
              <KpiCard label="INVESTOR-STAKE" value={kpiWert(teaser.equity_stake, 'prozent')} icon={Percent} />
              <KpiCard label="POST-MONEY" value={kpiWert(teaser.post_money_valuation, 'geld')} icon={TrendingUp} />
              <KpiCard label="TAM" value={teaser.tam_band} icon={BarChart3} />
            </div>

            {fullData?.details?.use_of_funds && (
              <div style={{ background: `${C.navy}06`, borderRadius: 6, padding: '1.1rem', marginBottom: '1.25rem', border: `1px solid ${C.border}` }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.5rem' }}>
                  <PieChart size={13} color={C.navy} />
                  <span style={{ fontWeight: 700, color: C.text, fontSize: '0.85rem' }}>Mittelverwendung</span>
                </div>
                <p style={{ color: 'var(--f-leise)', fontSize: '0.83rem', lineHeight: 1.7 }}>{fullData.details.use_of_funds}</p>
              </div>
            )}

            {fullData?.details?.milestones && (
              <div style={{ background: 'var(--f-gut-hell)', borderRadius: 6, padding: '1.1rem', border: '1px solid var(--f-linie-stark)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.5rem' }}>
                  <Target size={13} color="var(--f-gut)" />
                  <span style={{ fontWeight: 700, color: 'var(--f-gut)', fontSize: '0.85rem' }}>Meilensteine (12 Monate)</span>
                </div>
                <p style={{ color: 'var(--f-gut)', fontSize: '0.83rem', lineHeight: 1.65 }}>{fullData.details.milestones}</p>
              </div>
            )}

            {!fullData?.details?.use_of_funds && !fullData?.details?.milestones && (
              <p style={{ color: C.muted, fontSize: '0.875rem' }}>{t('pd.finanzplan_im_cim', 'Detaillierter Finanzplan im CIM verfügbar.')}</p>
            )}
          </div>
        );
      }

      // M&A: Finanzdaten
      return (
        <div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '1rem', marginBottom: '1.5rem' }}>
            {[
              { label: 'Umsatz (IST)',        value: fmt(fullData?.details?.revenue_actual, lang) },
              { label: 'EBITDA (IST)',        value: fmt(fullData?.details?.ebitda_actual, lang) },
              { label: 'Umsatz-Trend',        value: fullData?.details?.revenue_trend || 'k. A.' },
              { label: 'Kaufpreisindikation', value: fullData?.details?.asking_price_band || 'k. A.' },
            ].map(({ label, value }) => (
              <div key={label} style={{ background: C.bg, borderRadius: 6, padding: '1rem', border: `1px solid ${C.border}` }}>
                <div style={{ fontSize: '0.7rem', color: C.muted, letterSpacing: '0.07em', marginBottom: '0.3rem' }}>{label.toUpperCase()}</div>
                <div style={{ fontWeight: 700, color: C.text, fontSize: '1rem' }}>{value}</div>
              </div>
            ))}
          </div>
          <div style={{ background: 'var(--f-weich)', borderRadius: 6, padding: '0.9rem', fontSize: '0.8rem', color: 'var(--f-leise)', border: '1px solid var(--f-linie-stark)' }}>
            Detaillierte Jahresabschlüsse stehen im Bereich <strong>Dokumente</strong> zur Verfügung.
          </div>
        </div>
      );
    }

    // Dokumente: zwei Sektionen: öffentlich + NDA-geschützt
    if (activeTab === 'documents') {
      // Ab NDA-Signatur liefert der Server IM-Dokumente (gatedDocs);
      // nach Admin-Freigabe zusätzlich Datenraum-Dokumente
      const ndaDocs = approved && fullData?.documents
        ? fullData.documents.filter(d => ['nda', 'approved'].includes(d.access_level))
        : gatedDocs;

      // Sprint 4: Download über signierten, ablaufenden Link (15 Min.)
      // · PDFs aus IM/Datenraum kommen serverseitig mit dynamischem Wasserzeichen
      const downloadDoc = async (doc) => {
        try {
          const link = await api.post(`/documents/${id}/${doc.id}/link`, {});
          const a = document.createElement('a');
          a.href = link.url; a.download = doc.filename; a.click();
        } catch (e) {
          // Die Servermeldung ist deutsch, der Vergleich muss es also auch sein.
          alert(e.message?.includes('nicht gefunden')
            ? `${e.message}: ${t('pd.datei_nicht_hochgeladen', 'Die Datei wurde noch nicht hochgeladen.')}`
            : (e.message || t('pd.download_fehler', 'Download fehlgeschlagen: bitte später erneut versuchen.')));
        }
      };

      // Das Exposé ist ein virtueller Eintrag: es liegt in einer eigenen Ablage.
      // Statt eines Datei-Downloads führen wir zur Web-Ansicht und zum PDF.
      const exposePdf = async () => {
        try {
          const res = await fetch(`/api/exposes/${id}/pdf`, { headers: { Authorization: `Bearer ${getToken()}` } });
          if (!res.ok) throw new Error(t('pd.expose_fehlt', 'Exposé-PDF nicht verfügbar'));
          const b = await res.blob();
          const u = URL.createObjectURL(b);
          const a = document.createElement('a');
          a.href = u; a.download = `Expose_${fullData?.project?.codename || id}.pdf`; a.click();
          URL.revokeObjectURL(u);
        } catch (e) { alert(e.message || t('pd.expose_fehlt', 'Exposé-PDF nicht verfügbar')); }
      };

      // Download-Button: deaktiviert, wenn (noch) keine physische Datei hinterlegt ist
      const DownloadButton = ({ doc }) => {
        if (doc.virtual === 'expose') {
          return (
            <div style={{ display: 'flex', gap: '0.4rem' }}>
              <Link to={`/projekte/${id}/expose`}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '0.4rem 0.8rem', background: C.navy, color: 'var(--f-papier)', borderRadius: 6, fontSize: '0.76rem', fontWeight: 700, textDecoration: 'none' }}>
                Ansehen
              </Link>
              <button onClick={exposePdf}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '0.4rem 0.8rem', background: 'var(--f-papier)', color: C.navy, border: `1px solid ${C.navy}`, borderRadius: 6, fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer' }}>
                PDF
              </button>
            </div>
          );
        }
        const fileMissing = doc.has_file === 0;
        return (
          <button
            onClick={() => !fileMissing && downloadDoc(doc)}
            disabled={fileMissing}
            title={fileMissing ? t('pd.datei_folgt', 'Die Datei wird vom Berater in Kürze bereitgestellt') : 'Herunterladen'}
            style={{
              display: 'flex', alignItems: 'center', gap: '0.35rem',
              background: fileMissing ? 'var(--f-linie)' : C.navy,
              color: fileMissing ? 'var(--f-leiser)' : 'var(--f-papier)',
              border: 'none', padding: '0.4rem 0.85rem', borderRadius: 6,
              cursor: fileMissing ? 'not-allowed' : 'pointer', fontSize: '0.75rem', fontWeight: 600,
            }}
          >
            <Download size={12} /> {fileMissing ? t('pd.folgt_in_kuerze', 'Folgt in Kürze') : 'Download'}
          </button>
        );
      };

      return (
        <div>
          {/* Öffentliche Dokumente */}
          <div style={{ marginBottom: '2rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem' }}>
              <Globe size={15} color={C.navy} />
              <h4 style={{ fontWeight: 700, color: C.text, fontSize: '0.9rem', margin: 0 }}>{t('pd.dok_oeffentlich', 'Öffentliche Dokumente')}</h4>
              <span style={{ background: 'var(--f-gut-hell)', color: 'var(--f-gut)', padding: '0.1rem 0.4rem', borderRadius: 4, fontSize: '0.65rem', fontWeight: 700 }}>{t('pd.ohne_nda', 'Ohne NDA verfügbar')}</span>
            </div>

            {publicDocs.length === 0 ? (
              <p style={{ color: C.muted, fontSize: '0.83rem' }}>{t('pd.kein_teaser', 'Kein öffentlicher Teaser verfügbar.')}</p>
            ) : (
              publicDocs.map(doc => (
                <div key={doc.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.75rem 1rem', background: C.bg, borderRadius: 6, marginBottom: '0.5rem', border: `1px solid ${C.border}` }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <div style={{ width: 32, height: 32, background: `${C.navy}12`, borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <FileText size={14} color={C.navy} />
                    </div>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '0.83rem', color: C.text }}>{doc.description || doc.filename}</div>
                      <div style={{ fontSize: '0.72rem', color: C.muted }}>{doc.filename}{doc.file_size ? ` · ${(doc.file_size / 1024 / 1024).toFixed(1)} MB` : ''}</div>
                    </div>
                  </div>
                  <DownloadButton doc={doc} />
                </div>
              ))
            )}
          </div>

          {/* Vertrauliche Dokumente */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem' }}>
              <Lock size={15} color={C.navy} />
              <h4 style={{ fontWeight: 700, color: C.text, fontSize: '0.9rem', margin: 0 }}>Vertrauliche Dokumente</h4>
              <span style={{ background: imUnlocked ? 'var(--f-gut-hell)' : 'var(--f-warn-hell)', color: imUnlocked ? 'var(--f-gut)' : 'var(--f-warn)', padding: '0.1rem 0.4rem', borderRadius: 4, fontSize: '0.65rem', fontWeight: 700 }}>
                {approved ? 'NDA freigegeben' : imUnlocked ? 'IM freigeschaltet (NDA signiert)' : 'NDA erforderlich'}
              </span>
            </div>

            {!imUnlocked ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', padding: '1rem 1.25rem', background: C.bg, borderRadius: 6, border: `1px solid ${C.border}` }}>
                <div style={{ width: 36, height: 36, background: 'var(--f-warn-hell)', borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <Lock size={16} color='var(--f-warn)' />
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600, fontSize: '0.83rem', color: C.text }}>Informationsmemorandum (IM/CIM)</div>
                  <div style={{ fontSize: '0.72rem', color: C.muted }}>{t('pd.unterlagen_nach_nda', 'Vollständige Unterlagen nach NDA-Freigabe')}</div>
                </div>
                <span style={{ fontSize: '0.75rem', color: 'var(--f-warn)', fontWeight: 600 }}>NDA erforderlich</span>
              </div>
            ) : approved ? (
              /* Nach persönlicher Freigabe: der echte Datenraum (Safe) mit Ordnerbaum,
                 Suche, Archiv-Download und gesperrten Clean-Team-Bereichen. */
              <SafeDataRoom projectId={id} dokId={dokVerweis} />
            ) : ndaDocs.length === 0 ? (
              <p style={{ color: C.muted, fontSize: '0.83rem' }}>{t('pd.keine_vertraulichen', 'Noch keine vertraulichen Dokumente hochgeladen.')}</p>
            ) : (
              <DataRoomBrowser docs={ndaDocs} C={C} renderDownload={(d) => <DownloadButton doc={d} />}
                onSearch={async (query) => { const r = await api.get(`/documents/${id}/search?q=${encodeURIComponent(query)}`); return r.results || []; }} />
            )}
          </div>
        </div>
      );
    }

    // Sprint 4: Q&A: nach Datenraum-Freigabe
    if (activeTab === 'korrespondenz') {
      // Doppelt gesichert: Der Reiter erscheint nur fuer die Verwaltung, und
      // falls doch jemand die Adresse errät, antwortet der Server mit 403.
      if (!user || !VERWALTUNGS_ROLLEN.includes(user.role)) {
        return <div style={{ color: C.muted, fontSize: '0.875rem' }}>Diese Ansicht ist der Verwaltung vorbehalten.</div>;
      }
      return <Korrespondenz C={C} pfad={`/admin/projects/${id}/korrespondenz`} mitWarnung />;
    }

    if (activeTab === 'qa') {
      if (!approved) return <LockedTabPlaceholder onRequestNDA={requestNDA} onSign={() => setShowNDAModal(true)} user={user} ndaStatus={ndaStatus} navigate={navigate} />;

      const askQuestion = async () => {
        if (!newQuestion.trim()) return;
        setQaMsg('');
        try {
          await api.post(`/projects/${id}/questions`, { question: newQuestion });
          setNewQuestion('');
          setQuestions(await api.get(`/projects/${id}/questions`));
          setQaMsg(t('pd.frage_uebermittelt', 'Frage übermittelt: Sie werden per E-Mail informiert, sobald eine Antwort vorliegt.'));
        } catch (e) { setQaMsg('Fehler: ' + e.message); }
      };

      const answerQuestion = async (qId) => {
        const text = (qaDrafts[qId] || '').trim();
        if (!text) return;
        setQaMsg('');
        try {
          await api.put(`/admin/questions/${qId}/answer`, { answer: text });
          setQaDrafts(s => ({ ...s, [qId]: '' }));
          setQuestions(await api.get(`/projects/${id}/questions`));
          setQaMsg(t('pd.antwort_gespeichert', 'Antwort gespeichert und dem Fragenden per E-Mail zugestellt.'));
        } catch (e) { setQaMsg('Fehler: ' + e.message); }
      };

      // Das Q&A steht ab unterschriebenem NDA offen. Ein Eingabefeld zu zeigen,
      // das jede Eingabe abweist, ist schlechter als keines: Der Nutzer hält
      // die Absage für einen Fehler und nicht für eine Regel (v0.442).
      const darfFragen = isAdmin || ['signed', 'approved'].includes(ndaStatus);
      if (!darfFragen) {
        return (
          <div style={{ color: 'var(--f-leise)', fontSize: '0.875rem', lineHeight: 1.7 }}>
            Das Q&A steht Ihnen zur Verfügung, sobald die Vertraulichkeitsvereinbarung unterschrieben ist.
            Danach beantwortet der Transaktionsberater Ihre Fragen hier direkt.
          </div>
        );
      }

      return (
        <div>
          <p style={{ color: 'var(--f-leise)', fontSize: '0.875rem', lineHeight: 1.7, marginBottom: '1rem' }}>
            Stellen Sie hier Ihre Fragen zum Mandat: der Transaktionsberater antwortet direkt in diesem Bereich.
            Häufige Fragen beantworten wir für alle Interessenten sichtbar; der Fragesteller bleibt dabei anonym.
          </p>
          <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.25rem' }}>
            <input
              value={newQuestion}
              onChange={e => setNewQuestion(e.target.value)}
              placeholder={t('pd.frage_platzhalter', 'Ihre Frage zum Mandat…')}
              style={{ flex: 1, padding: '0.6rem 0.8rem', border: `1px solid ${C.border}`, borderRadius: 6, fontSize: '0.85rem', outline: 'none' }}
            />
            <button onClick={askQuestion} style={{ padding: '0.6rem 1.25rem', background: C.navy, color: 'var(--f-papier)', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600 }}>
              Frage stellen
            </button>
          </div>
          {qaMsg && <div style={{ background: qaMsg.startsWith('Fehler') ? 'var(--f-rot-hell)' : 'var(--f-gut-hell)', borderRadius: 6, padding: '0.6rem 0.9rem', marginBottom: '1rem', fontSize: '0.82rem', color: qaMsg.startsWith('Fehler') ? 'var(--f-rot)' : 'var(--f-gut)' }}>{qaMsg}</div>}

          {questions.length === 0 ? (
            <p style={{ color: C.muted, fontSize: '0.83rem' }}>{t('pd.keine_fragen', 'Noch keine Fragen gestellt.')}</p>
          ) : questions.map(q => (
            <div key={q.id} style={{
              background: q.is_public === 1 && !q.is_mine ? 'var(--f-grund)' : C.bg,
              border: `1px solid ${q.is_public === 1 && !q.is_mine ? 'var(--f-linie-stark)' : C.border}`,
              borderRadius: 6, padding: '0.9rem 1rem', marginBottom: '0.75rem',
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
                <div style={{ fontSize: '0.85rem', fontWeight: 600, color: C.text, marginBottom: '0.3rem' }}>{q.question}</div>
                {q.is_public === 1 && (
                  <span style={{ background: 'var(--f-weich)', color: 'var(--f-primaer)', padding: '0.1rem 0.45rem', borderRadius: 20, fontSize: '0.64rem', fontWeight: 700, whiteSpace: 'nowrap' }}>
                    {q.is_mine === false || q.is_mine === 0 ? t('pd.haeufige_frage', 'Häufige Frage') : t('pd.fuer_alle_sichtbar', 'Für alle sichtbar')}
                  </span>
                )}
              </div>
              <div style={{ fontSize: '0.7rem', color: C.muted, marginBottom: q.answer ? '0.5rem' : 0 }}>
                {q.is_mine === false || q.is_mine === 0
                  ? t('pd.frage_von_anderem', 'Von einem anderen Interessenten gestellt')
                  : `${t('pd.gestellt_am', 'Gestellt am')} ${new Date(q.asked_at).toLocaleString(lang === 'en' ? 'en-GB' : 'de-DE')} · ${q.status === 'answered' ? t('pd.beantwortet', 'Beantwortet') : t('pd.wartet_auf_antwort', 'Wartet auf Antwort')}`}
              </div>
              {q.buyer_name && isAdmin && (
                <div style={{ fontSize: '0.68rem', color: C.muted, marginBottom: '0.4rem' }}>Von: {q.buyer_name}</div>
              )}
              {q.answer && (
                <div style={{ background: 'var(--f-gut-hell)', border: '1px solid var(--f-linie-stark)', borderRadius: 6, padding: '0.6rem 0.8rem', fontSize: '0.83rem', color: 'var(--f-gut)' }}>
                  {q.answer}
                </div>
              )}
              {isAdmin && !q.answer && (
                <div style={{ marginTop: '0.5rem' }}>
                  <textarea value={qaDrafts[q.id] || ''} onChange={e => setQaDrafts(s => ({ ...s, [q.id]: e.target.value }))} rows={2} placeholder="Antwort verfassen…" style={{ width: '100%', padding: '0.5rem 0.7rem', border: `1px solid ${C.border}`, borderRadius: 6, fontSize: '0.83rem', outline: 'none', boxSizing: 'border-box', resize: 'vertical', fontFamily: 'inherit' }} />
                  <button onClick={() => answerQuestion(q.id)} style={{ marginTop: '0.4rem', padding: '0.45rem 1rem', background: 'var(--f-gut)', color: 'var(--f-papier)', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: '0.78rem', fontWeight: 700 }}>Antworten & zusenden</button>
                </div>
              )}
            </div>
          ))}
        </div>
      );
    }

    // Kontakt: immer sichtbar
    if (activeTab === 'contact') {
      return (
        <div>
          <p style={{ color: 'var(--f-leise)', fontSize: '0.875rem', lineHeight: 1.7, marginBottom: '1.25rem' }}>
            Sie haben Fragen zu diesem Mandat? Nehmen Sie direkt und diskret über die Plattform Kontakt mit Ihrem Berater auf.
          </p>
          <button onClick={contactAdvisor} disabled={contacting} style={{
            display: 'inline-flex', alignItems: 'center', gap: '0.5rem', background: C.navy, color: 'var(--f-papier)',
            border: 'none', borderRadius: 8, padding: '0.7rem 1.2rem', fontSize: '0.9rem', fontWeight: 700,
            cursor: contacting ? 'default' : 'pointer', marginBottom: '1.25rem',
          }}>
            <MessageSquare size={16} /> {contacting ? t('pd.wird_geoeffnet', 'Wird geöffnet…') : t('pd.chat_starten', 'Chat mit Ihrem Berater starten')}
          </button>
          <div style={{ background: C.bg, borderRadius: 6, padding: '1.25rem', border: `1px solid ${C.border}` }}>
            <div style={{ fontWeight: 700, color: C.text, marginBottom: '0.15rem', fontSize: '0.95rem' }}>Christian Neusser</div>
            <div style={{ fontSize: '0.82rem', color: C.muted, marginBottom: '1rem' }}>Phalanx GmbH · Fundraising Advisory</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <a href="mailto:neusser@phalanx.de" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', color: C.navy, textDecoration: 'none', fontSize: '0.85rem', fontWeight: 600 }}>
                <Mail size={14} /> neusser@phalanx.de
              </a>
              <a href="tel:+4991319206075" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', color: C.navy, textDecoration: 'none', fontSize: '0.85rem', fontWeight: 600 }}>
                <Phone size={14} /> +49 9131 9 20 60 75
              </a>
            </div>
          </div>
        </div>
      );
    }

    return null;
  };

  return (
    <div className="flaeche" style={{ minHeight: '100vh' }}>
      <div style={{ maxWidth: 1060, margin: '0 auto', padding: '2.5rem 1.5rem' }}>
        {/* Breadcrumb */}
        <div style={{ fontSize: '0.8rem', color: C.muted, marginBottom: '1.5rem', display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
          <Link to="/projekte" style={{ color: C.navy, textDecoration: 'none', fontWeight: 600 }}>Marktplatz</Link>
          <ChevronRight size={12} />
          <span>{teaser.codename}</span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 300px', gap: '2rem', alignItems: 'start' }}>
          {/* Hauptinhalt */}
          <div>
            {/* Header-Karte */}
            <div style={{ background: C.card, borderRadius: 6, padding: '2rem', border: `1px solid ${C.border}`, marginBottom: '1.5rem' }}>
              {/* Sprint 18: Folgen (Stern): bei Interesse ohnehin automatisch */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '0.5rem' }}>
                <button
                  onClick={toggleFollow}
                  title={watched ? t('pd.nicht_mehr_folgen', 'Diesem Mandat nicht mehr folgen') : t('pd.folgen', 'Diesem Mandat folgen, Sie werden über Änderungen informiert')}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer',
                    background: watched ? 'var(--f-warn-hell)' : C.bg, color: watched ? 'var(--f-warn)' : C.muted,
                    border: `1px solid ${watched ? 'var(--f-linie-stark)' : C.border}`, borderRadius: 20,
                    padding: '0.3rem 0.75rem', fontSize: '0.75rem', fontWeight: 700,
                  }}>
                  {watched ? t('pd.sie_folgen', '★ Sie folgen') : t('pd.folgen_kurz', '☆ Folgen')}
                </button>
              </div>
              {/* Badges: Typ + Branche + Region + Status, klickbar als Live-Filter im Marktplatz */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1rem' }}>
                <span
                  onClick={() => navigate(`/projekte?mandate_type=${encodeURIComponent(teaser.mandate_type || 'ma')}`)}
                  title={t('pd.aehnliche_anzeigen', 'Ähnliche Mandate anzeigen')}
                  style={{
                    background: teaser.mandate_type === 'fundraising' ? 'var(--f-weich)' : 'var(--f-weich)',
                    color: teaser.mandate_type === 'fundraising' ? 'var(--f-primaer)' : C.navy,
                    padding: '0.22rem 0.6rem', borderRadius: 6, fontSize: '0.68rem', fontWeight: 700,
                    cursor: 'pointer',
                  }}>
                  {teaser.mandate_type === 'fundraising' ? 'Fundraising' : 'M&A'}
                </span>
                {(teaser.stage || teaser.deal_type) && (
                  <span
                    onClick={() => teaser.deal_type && navigate(`/projekte?deal_type=${encodeURIComponent(teaser.deal_type)}`)}
                    title={t('pd.dealtyp_anzeigen', 'Mandate mit diesem Deal-Typ anzeigen')}
                    style={{ background: 'var(--f-warn-hell)', color: 'var(--f-warn)', padding: '0.22rem 0.6rem', borderRadius: 6, fontSize: '0.68rem', fontWeight: 700, cursor: 'pointer' }}>
                    {teaser.stage || teaser.deal_type}
                  </span>
                )}
                {teaser.industry && (
                  <span
                    onClick={() => navigate(`/projekte?industry=${encodeURIComponent(teaser.industry)}`)}
                    title="Mandate dieser Branche anzeigen"
                    style={{ background: C.bg, color: C.muted, padding: '0.22rem 0.6rem', borderRadius: 6, fontSize: '0.68rem', fontWeight: 600, border: `1px solid ${C.border}`, cursor: 'pointer' }}>
                    <Building2 size={10} style={{ verticalAlign: 'middle', marginRight: 3 }} />{naceLabel(teaser.industry, lang)}
                  </span>
                )}
                {(teaser.location_city || teaser.region) && (
                  <span
                    onClick={() => teaser.region && navigate(`/projekte?region=${encodeURIComponent(teaser.region)}`)}
                    title="Mandate dieser Region anzeigen"
                    style={{ background: C.bg, color: C.muted, padding: '0.22rem 0.6rem', borderRadius: 6, fontSize: '0.68rem', fontWeight: 600, border: `1px solid ${C.border}`, cursor: 'pointer' }}>
                    <MapPin size={10} style={{ verticalAlign: 'middle', marginRight: 3 }} />{teaser.location_city || teaser.region}
                  </span>
                )}
                {teaser.status === 'active' && (
                  <span style={{ background: 'var(--f-gut-hell)', color: 'var(--f-gut)', padding: '0.22rem 0.6rem', borderRadius: 6, fontSize: '0.68rem', fontWeight: 700 }}>
                    Aktiv
                  </span>
                )}
              </div>

              {/* Titel + Bild + Pflege-Button */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '1.25rem' }}>
                {teaser.has_image === 1 && (
                  <img src={`/api/projects/${teaser.id}/image`} alt="" style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 8, border: `1px solid ${C.border}`, flexShrink: 0 }} />
                )}
                <h1 style={{ fontSize: '1.6rem', fontWeight: 700, color: C.text, lineHeight: 1.2, margin: 0, flex: 1 }}>
                  {teaser.codename}
                </h1>
                {teaser.can_manage && (
                  <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <button onClick={() => setShowTeam(true)} style={{ padding: '0.5rem 0.9rem', borderRadius: 6, border: `1px solid ${C.border}`, background: C.bg, color: C.navy, cursor: 'pointer', fontSize: '0.78rem', fontWeight: 600, whiteSpace: 'nowrap' }}>👥 Team</button>
                    <button onClick={() => setShowEdit(true)} style={{ padding: '0.5rem 0.9rem', borderRadius: 6, border: `1px solid ${C.border}`, background: C.bg, color: C.navy, cursor: 'pointer', fontSize: '0.78rem', fontWeight: 600, whiteSpace: 'nowrap' }}>✎ Pflegen</button>
                    <Link to={`/mandat/${teaser.id}/expose`} style={{ padding: '0.5rem 0.9rem', borderRadius: 6, border: 'none', background: C.accent, color: 'var(--f-papier)', cursor: 'pointer', fontSize: '0.78rem', fontWeight: 600, whiteSpace: 'nowrap', textDecoration: 'none' }}>📄 Exposé</Link>
                    <Link to={`/mandat/${teaser.id}/safe`} style={{ padding: '0.5rem 0.9rem', borderRadius: 6, border: 'none', background: C.navy, color: 'var(--f-papier)', cursor: 'pointer', fontSize: '0.78rem', fontWeight: 600, whiteSpace: 'nowrap', textDecoration: 'none' }}>🔒 Safe</Link>
                  </div>
                )}
              </div>

              {/* KPI-Reihe */}
              {isStartup ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.75rem', marginBottom: '1.5rem' }}>
                  {[
                    { label: 'RUNDE', value: kpiWert(teaser.investment_needed, 'geld'), icon: Euro },
                    { label: 'STAKE',  value: kpiWert(teaser.equity_stake, 'prozent'), icon: Percent },
                    { label: 'POST-MONEY', value: kpiWert(teaser.post_money_valuation, 'geld'), icon: TrendingUp },
                  ].map(({ label, value, icon: Icon }) => (
                    <div key={label} style={{ background: C.bg, borderRadius: 6, padding: '0.85rem', border: `1px solid ${C.border}` }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', marginBottom: '0.2rem' }}>
                        <Icon size={10} color={C.muted} />
                        <span style={{ fontSize: '0.63rem', color: C.muted, letterSpacing: '0.08em', fontWeight: 600 }}>{label}</span>
                      </div>
                      <div style={{ fontWeight: 700, color: C.text, fontSize: '1rem' }}>{value || 'k. A.'}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0.75rem', marginBottom: '1.5rem' }}>
                  {[['Umsatz', teaser.revenue_band], ['EBITDA', teaser.ebitda_band]].map(([label, value]) => (
                    <div key={label} style={{ background: C.bg, borderRadius: 6, padding: '1rem', border: `1px solid ${C.border}` }}>
                      <div style={{ fontSize: '0.7rem', color: C.muted, letterSpacing: '0.07em', marginBottom: '0.3rem' }}>{label.toUpperCase()}</div>
                      <div style={{ fontWeight: 700, color: C.text, fontSize: '1.1rem' }}>{value || 'k. A.'}</div>
                    </div>
                  ))}
                </div>
              )}

              {/* Kurzbeschreibung */}
              <p style={{ color: 'var(--f-leise)', lineHeight: 1.75, marginBottom: teaser.highlights?.length ? '1.5rem' : 0, fontSize: '0.9rem' }}>
                {teaser.short_description}
              </p>

              {/* Investment Highlights */}
              {teaser.highlights?.length > 0 && (
                <div>
                  <h3 style={{ fontWeight: 700, color: C.text, marginBottom: '0.75rem', fontSize: '0.88rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <CheckCircle size={14} color={C.steel} /> Investment Highlights
                  </h3>
                  {teaser.highlights.map((h, i) => (
                    <div key={i} style={{ display: 'flex', gap: '0.6rem', marginBottom: '0.5rem', alignItems: 'flex-start' }}>
                      <div style={{ width: 5, height: 5, borderRadius: '50%', background: C.steel, marginTop: 8, flexShrink: 0 }} />
                      <span style={{ fontSize: '0.875rem', color: 'var(--f-tinte)', lineHeight: 1.6 }}>{h}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Detail-Tabs */}
            <div style={{ background: C.card, borderRadius: 6, border: `1px solid ${C.border}` }}>
              {/* Tab-Leiste: Scrollbalken ausgeblendet (legte sich auf macOS über die Tabs) */}
              <style>{`.cm-tabbar { scrollbar-width: none; -ms-overflow-style: none; } .cm-tabbar::-webkit-scrollbar { display: none; }`}</style>
              <div className="cm-tabbar" style={{
                display: 'flex', gap: 0, borderBottom: `1px solid ${C.border}`,
                overflowX: 'auto',
              }}>
                {[...ALL_TABS, ...(user && VERWALTUNGS_ROLLEN.includes(user.role) ? [KORRESPONDENZ_TAB] : [])]
                  .map(([key, schluessel, label]) => {
                  const isPublic = PUBLIC_TABS.includes(key);
                  const accessible = isPublic || approved;
                  const isActive = activeTab === key;
                  return (
                    <button
                      key={key}
                      onClick={() => handleTabClick(key)}
                      style={{
                        padding: '0.75rem 1.1rem', border: 'none', background: 'transparent',
                        cursor: 'pointer',
                        fontWeight: isActive ? 700 : 400,
                        fontSize: '0.83rem',
                        color: isActive ? C.navy : C.muted,
                        borderBottom: isActive ? `2px solid ${C.navy}` : '2px solid transparent',
                        marginBottom: -1,
                        whiteSpace: 'nowrap',
                        display: 'flex', alignItems: 'center', gap: '0.3rem',
                        transition: 'color 0.15s',
                      }}
                    >
                      {!accessible && <Lock size={9} style={{ opacity: 0.5 }} />}
                      {t(schluessel, label)}
                    </button>
                  );
                })}
              </div>

              {/* Tab-Inhalt */}
              <div style={{ padding: '1.75rem' }}>
                {renderTabContent()}
              </div>
            </div>
          </div>

          {/* Sidebar */}
          <div style={{ position: 'sticky', top: 80 }}>
            {/* Zugang-Box */}
            <div style={{ background: C.card, borderRadius: 6, padding: '1.5rem', border: `1px solid ${C.border}`, marginBottom: '1rem' }}>
              <h3 style={{ fontWeight: 700, color: C.text, marginBottom: '1rem', fontSize: '0.95rem' }}>{t('pd.ihr_zugang', 'Ihr Zugang')}</h3>

              {!user ? (
                <>
                  <p style={{ color: C.muted, fontSize: '0.83rem', lineHeight: 1.6, marginBottom: '1.25rem' }}>
                    Registrieren Sie sich kostenlos, um eine NDA anzufordern und Detailinformationen zu erhalten.
                  </p>
                  <Link to="/registrieren" style={{ display: 'block', background: C.navy, color: 'var(--f-papier)', padding: '0.75rem', borderRadius: 6, textDecoration: 'none', fontWeight: 600, fontSize: '0.875rem', textAlign: 'center', marginBottom: '0.65rem' }}>
                    Jetzt registrieren
                  </Link>
                  <Link to="/login" style={{ display: 'block', border: `1px solid ${C.navy}`, color: C.navy, padding: '0.65rem', borderRadius: 6, textDecoration: 'none', fontWeight: 600, fontSize: '0.875rem', textAlign: 'center' }}>
                    Anmelden
                  </Link>
                </>
              ) : ndaStatus === 'admin' ? (
                <div style={{ background: 'var(--f-gut-hell)', borderRadius: 6, padding: '0.9rem', display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                  <Shield size={15} color="var(--f-gut)" />
                  <span style={{ fontSize: '0.82rem', color: 'var(--f-gut)', fontWeight: 600 }}>Admin-Vollzugriff</span>
                </div>
              ) : ndaStatus ? (
                <>
                  {(() => {
                    const s = statusMap[ndaStatus] || statusMap.requested;
                    const Icon = s.icon;
                    return (
                      <div style={{ background: s.bg, borderRadius: 6, padding: '0.9rem', display: 'flex', alignItems: 'flex-start', gap: '0.6rem', marginBottom: '1rem' }}>
                        <Icon size={15} color={s.color} style={{ flexShrink: 0, marginTop: 2 }} />
                        <span style={{ fontSize: '0.82rem', color: 'var(--f-tinte)', fontWeight: 500, lineHeight: 1.5 }}>{s.label}</span>
                      </div>
                    );
                  })()}
                  {/* v0.489: Bei einer Startup-Finanzierung gibt es nichts zu
                      unterschreiben. Bisher stand hier trotzdem „NDA vorab
                      ansehen und unterzeichnen", waehrend zwei Handbreit
                      darunter „ein NDA ist dafuer nicht noetig" stand. Beides
                      auf derselben Seite. */}
                  {/* v0.506: Zugang und Unterschrift stehen getrennt.
                      Vorher verschwand der Knopf zum Unterzeichnen, sobald der
                      Datenraum offen war, und die Seite meldete nur noch
                      „Zugang freigeschaltet". Ein Interessent hat daraus
                      geschlossen, er habe unterzeichnet, und per Mail
                      nachgefragt, ob noch etwas fehle. Es fehlte die
                      Unterschrift. */}
                  {!isStartup && nachweis && !nachweis.belegt && (
                    <div style={{ background: 'var(--f-warn-hell)', border: '1px solid var(--f-linie-stark)', borderRadius: 6, padding: '0.8rem', marginBottom: '0.75rem' }}>
                      <div style={{ fontSize: '0.8rem', color: 'var(--f-warn)', fontWeight: 700, marginBottom: 4 }}>
                        Die Vertraulichkeitsvereinbarung fehlt noch
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--f-warn)', lineHeight: 1.55 }}>
                        Uns liegt von Ihnen keine unterschriebene Vereinbarung vor, weder online
                        unterzeichnet noch zurückgeschickt. Sie können sie hier in zwei Minuten
                        unterzeichnen.
                      </div>
                      <button onClick={() => setShowNDAModal(true)} style={{
                        marginTop: 9, width: '100%', background: 'var(--f-warn)', color: 'var(--f-papier)', border: 'none',
                        padding: '0.6rem', borderRadius: 6, fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem',
                      }}>
                        <PenLine size={14} /> Jetzt unterzeichnen
                      </button>
                    </div>
                  )}
                  {!isStartup && nachweis && nachweis.belegt && nachweis.art === 'datei' && (
                    <div style={{ fontSize: '0.75rem', color: 'var(--f-gut)', marginBottom: '0.75rem', lineHeight: 1.5 }}>
                      Ihre unterschriebene Vereinbarung liegt uns vor
                      {nachweis.zeitpunkt ? ` (vom ${new Date(nachweis.zeitpunkt).toLocaleDateString('de-DE')})` : ''}.
                    </div>
                  )}
                  {!isStartup && (ndaStatus === 'sent' || ndaStatus === 'requested') && !(nachweis && !nachweis.belegt) && (
                    <button onClick={() => setShowNDAModal(true)} style={{
                      width: '100%', background: ndaStatus === 'sent' ? 'var(--f-primaer)' : 'var(--f-warn)',
                      color: 'var(--f-papier)', border: 'none', padding: '0.75rem', borderRadius: 6,
                      fontWeight: 600, fontSize: '0.875rem', cursor: 'pointer', marginBottom: '0.75rem',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem',
                    }}>
                      <PenLine size={14} />
                      {ndaStatus === 'sent' ? t('pd.nda_unterzeichnen', 'NDA jetzt unterzeichnen') : 'NDA vorab ansehen & unterzeichnen'}
                    </button>
                  )}
                  {ndaStatus === 'signed' && (
                    <button onClick={async () => {
                      try {
                        const token = localStorage.getItem('phalanx_token');
                        const res = await fetch(`/api/ndas/${id}/download`, { headers: { Authorization: `Bearer ${token}` } });
                        if (res.ok) {
                          const blob = await res.blob();
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a'); a.href = url; a.download = `NDA_${teaser.codename}.pdf`; a.click();
                          URL.revokeObjectURL(url);
                        }
                      } catch { /* ignore */ }
                    }} style={{ width: '100%', background: 'transparent', border: `1px solid ${C.navy}`, color: C.navy, padding: '0.6rem', borderRadius: 6, cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', marginBottom: '0.5rem' }}>
                      <Download size={13} /> Unterzeichnetes NDA herunterladen
                    </button>
                  )}
                  {externerNda && (
                    <button onClick={async () => {
                      try {
                        const token = localStorage.getItem('phalanx_token');
                        const res = await fetch(`/api/nda-dokumente/datei/${externerNda.id}`, { headers: { Authorization: `Bearer ${token}` } });
                        if (res.ok) {
                          const blob = await res.blob();
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a'); a.href = url; a.download = externerNda.dateiname; a.click();
                          URL.revokeObjectURL(url);
                        }
                      } catch { /* ignore */ }
                    }} style={{ width: '100%', background: 'transparent', border: `1px solid ${C.navy}`, color: C.navy, padding: '0.6rem', borderRadius: 6, cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', marginBottom: '0.5rem' }}>
                      <Download size={13} /> Ihre Vertraulichkeitsvereinbarung herunterladen
                    </button>
                  )}
                </>
              ) : (
                <>
                  <p style={{ color: C.muted, fontSize: '0.83rem', lineHeight: 1.6, marginBottom: '1.25rem' }}>
                    {isStartup
                      ? t('pd.unterlagen_anfragen', 'Fragen Sie die Unterlagen an. Pitch Deck, Kurzprofil und Finanzplan geben wir nach kurzer Prüfung frei, eine Vertraulichkeitsvereinbarung ist dafür nicht nötig.')
                      : t('pd.nda_anfordern_zugang', 'Fordern Sie eine Vertraulichkeitsvereinbarung (NDA) an, um Zugang zu erhalten.')}
                  </p>
                  <button onClick={requestNDA} disabled={requesting} style={{
                    width: '100%', background: C.navy, color: 'var(--f-papier)', border: 'none',
                    padding: '0.75rem', borderRadius: 6, fontWeight: 600, fontSize: '0.875rem',
                    cursor: requesting ? 'not-allowed' : 'pointer', opacity: requesting ? 0.7 : 1,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem',
                  }}>
                    <FileText size={14} /> {requesting ? 'Wird angefordert...' : 'NDA anfordern'}
                  </button>
                </>
              )}

              <div style={{ marginTop: '1.25rem', padding: '0.9rem', background: C.bg, borderRadius: 6, border: `1px solid ${C.border}` }}>
                <div style={{ fontSize: '0.75rem', color: 'var(--f-leise)', lineHeight: 1.7 }}>
                  <strong style={{ color: C.text, display: 'block', marginBottom: '0.35rem', fontSize: '0.8rem' }}>Ansprechpartner</strong>
                  <div style={{ fontWeight: 600, color: C.text, marginBottom: '0.2rem', fontSize: '0.82rem' }}>Christian Neusser</div>
                  <a href="mailto:neusser@phalanx.de" style={{ color: C.navy, textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '0.3rem', marginBottom: '0.2rem' }}>
                    <Mail size={11} /> neusser@phalanx.de
                  </a>
                  <a href="tel:+4991319206075" style={{ color: C.navy, textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                    <Phone size={11} /> +49 9131 9 20 60 75
                  </a>
                </div>
              </div>
            </div>

            <Link to="/projekte" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', justifyContent: 'center', color: C.muted, textDecoration: 'none', fontSize: '0.82rem', padding: '0.5rem' }}>
              Zuruck zum Marktplatz
            </Link>
          </div>
        </div>
      </div>

      {showNDAModal && (
        <NDASignModal
          projectId={id}
          projectName={teaser.codename}
          onClose={() => setShowNDAModal(false)}
          onSigned={() => { setNdaStatus('signed'); setNachweis({ belegt: true, art: 'online', zeitpunkt: new Date().toISOString() }); setShowNDAModal(false); }}
        />
      )}

      {/* Sprint 19: Team & Einladungen (Betrachter / Pflegende) */}
      {showTeam && (
        <TeamModal projectId={teaser.id} codename={teaser.codename} onClose={() => setShowTeam(false)} />
      )}

      {/* Mandats-Pflege über den Marktplatz (Admin/Ersteller/zugeordnete Nutzer) */}
      {showEdit && (
        <ProjectEditModal
          project={teaser}
          onClose={() => setShowEdit(false)}
          onSaved={() => loadProject()}
        />
      )}
    </div>
  );
}
