import React, { useState, useEffect } from 'react';
import { naceLabel } from '../constants/projectOptions';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { api } from '../api/client';
import { useT, useI18n } from '../i18n';
import { useAuth } from '../context/AuthContext';
import AnsichtPruefen from '../components/AnsichtPruefen';
import useIsMobile from '../hooks/useIsMobile';
import { kpiWert } from '../utils/kpi';
import {
  Search, Filter, Building2, MapPin, ChevronRight, Lock,
  CheckCircle, Clock, TrendingUp, Euro, Percent, BarChart3,
  Briefcase, ArrowUpRight,
} from 'lucide-react';

// Die Farben dieser Seite zeigen seit v0.536 auf die Marke (styles/marke.css).
// Oeffentliche Seiten folgen der Marke, nicht der Arbeitsflaeche.
const C = {
  navy:    'var(--pxl-ink)',
  accent:  'var(--pxl-primaer)',
  steel:   'var(--pxl-leise)',
  bg:      'var(--pxl-flaeche)',
  card:    '#fff',
  border:  'var(--pxl-linie)',
  text:    'var(--pxl-ink)',
  muted:   'var(--pxl-leise)',
  green:   'var(--pxl-gut)',
  amber:   'var(--pxl-warnung)',
  purple:  'var(--pxl-primaer)',
  blue:    'var(--pxl-primaer)',
};

const stageBadge = {
  'Seed':         { bg: 'var(--pxl-warnung-hell)', color: 'var(--pxl-warnung)' },
  'Angel Round':  { bg: 'var(--pxl-flaeche)', color: 'var(--pxl-primaer)' },
  'Series A':     { bg: 'var(--pxl-flaeche)', color: 'var(--pxl-primaer)' },
  'Series B':     { bg: 'var(--pxl-gut-hell)', color: 'var(--pxl-gut)' },
  'Pre-Seed':     { bg: 'var(--pxl-flaeche)', color: 'var(--pxl-fehler)' },
  'Nachfolge':    { bg: 'var(--pxl-flaeche)', color: C.navy },
  'MBO':          { bg: 'var(--pxl-flaeche)', color: 'var(--pxl-primaer)' },
  'MBI':          { bg: 'var(--pxl-flaeche)', color: 'var(--pxl-primaer)' },
  'Wachstumskapital': { bg: 'var(--pxl-gut-hell)', color: 'var(--pxl-gut)' },
  'Buy-and-Build':    { bg: 'var(--pxl-flaeche)', color: 'var(--pxl-fehler)' },
  'Strategische Partnerschaft': { bg: 'var(--pxl-flaeche)', color: 'var(--pxl-primaer)' },
  'default':      { bg: 'var(--pxl-flaeche)', color: 'var(--pxl-leise)' },
};

function StageBadge({ label }) {
  const s = stageBadge[label] || stageBadge.default;
  return (
    <span style={{
      background: s.bg, color: s.color,
      padding: '0.2rem 0.55rem', borderRadius: 6,
      fontSize: '0.68rem', fontWeight: 700, whiteSpace: 'nowrap',
    }}>{label}</span>
  );
}

// Zustand einer Anfrage. Statt fester Beschriftung ein Schluessel mit
// deutschem Rueckfall, uebersetzt wird erst beim Anzeigen.
const ndaStatusLabel = {
  requested: { key: 'nda.requested', label: 'Vertraulichkeitsvereinbarung angefordert', color: C.amber, bg: 'var(--pxl-warnung-hell)', icon: Clock },
  sent:      { key: 'nda.sent', label: 'Vertraulichkeitsvereinbarung versendet', color: C.blue, bg: 'var(--pxl-flaeche)', icon: Clock },
  signed:    { key: 'nda.signed', label: 'Vertraulichkeitsvereinbarung unterzeichnet', color: C.purple, bg: 'var(--pxl-flaeche)', icon: CheckCircle },
  approved:  { key: 'nda.approved', label: 'Zugang freigeschaltet', color: C.green, bg: 'var(--pxl-gut-hell)', icon: CheckCircle },
  rejected:  { key: 'nda.rejected', label: 'Abgelehnt', color: 'var(--pxl-fehler)', bg: 'var(--pxl-fehler-hell)', icon: null },
};

// Initialen-Kreis aus den ersten 2 Buchstaben des Codenamens
function InitialsAvatar({ name }) {
  const words = name ? name.trim().split(/\s+/) : [];
  let initials = '';
  if (words.length >= 2) {
    initials = (words[0][0] + words[1][0]).toUpperCase();
  } else if (words.length === 1) {
    initials = words[0].substring(0, 2).toUpperCase();
  }

  // Deterministisch eine Farbe aus dem Namen ableiten
  const hue = name
    ? name.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0) % 360
    : 200;

  return (
    <div style={{
      width: 44, height: 44, borderRadius: 6,
      background: `hsl(${hue}, 45%, 88%)`,
      border: `1px solid hsl(${hue}, 35%, 78%)`,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      flexShrink: 0,
    }}>
      <span style={{ fontWeight: 700, fontSize: '0.82rem', color: `hsl(${hue}, 45%, 25%)` }}>
        {initials || <Briefcase size={16} />}
      </span>
    </div>
  );
}

function MetricBox({ label, value }) {
  return (
    <div style={{
      background: C.bg, borderRadius: 6, padding: '0.5rem 0.6rem', flex: 1,
      border: `1px solid ${C.border}`,
    }}>
      <div style={{ fontSize: '0.59rem', color: C.muted, fontWeight: 700, letterSpacing: '0.07em', marginBottom: '0.15rem' }}>{label}</div>
      <div style={{ fontWeight: 700, fontSize: '0.8rem', color: C.text, lineHeight: 1.2 }}>{value || 'k. A.'}</div>
    </div>
  );
}

function LoadingSpinner() {
  const t = useT();   // eigener Hook: die Komponente liegt außerhalb von <Projects>
  return (
    <div style={{ textAlign: 'center', padding: '4rem', color: C.muted }}>
      <div style={{
        width: 36, height: 36, margin: '0 auto 1rem',
        border: `3px solid ${C.border}`,
        borderTop: `3px solid ${C.navy}`,
        borderRadius: '50%',
        animation: 'spin 0.8s linear infinite',
      }} />
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      <div style={{ fontSize: '0.875rem' }}>{t('projects.loading', 'Mandate werden geladen…')}</div>
    </div>
  );
}

function MandateCard({ p, ndaStatus, onNdaRequest, ndaLoading, isAdmin, watched, onToggleWatch, lang }) {
  const t = useT();
  const isStartup = p.mandate_type === 'fundraising';
  const statusInfo = ndaStatus ? ndaStatusLabel[ndaStatus] : null;
  // Liegt der Text nicht in der Lesesprache vor, wird das gesagt, statt ihn
  // stillschweigend gemischt zu zeigen. Genau das war der Eindruck vorher:
  // ein englischer Teaser zwischen fuenf deutschen, ohne jede Erklaerung.
  const andereSprache = (p.text_sprache || p.sprache || 'de') !== lang;

  return (
    <div style={{
      background: C.card, borderRadius: 6, padding: '1.4rem',
      border: `1px solid ${C.border}`,
      display: 'flex', flexDirection: 'column',
      transition: 'box-shadow 0.18s, transform 0.15s',
    }}
      onMouseEnter={e => { e.currentTarget.style.boxShadow = '0 6px 20px rgba(13,27,54,0.1)'; e.currentTarget.style.transform = 'translateY(-2px)'; }}
      onMouseLeave={e => { e.currentTarget.style.boxShadow = 'none'; e.currentTarget.style.transform = 'translateY(0)'; }}
    >
      {/* Obere Leiste: Typ-Tag links, Status rechts */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem' }}>
        <span style={{
          background: isStartup ? 'var(--pxl-flaeche)' : 'var(--pxl-flaeche)',
          color: isStartup ? 'var(--pxl-primaer)' : C.navy,
          padding: '0.18rem 0.5rem', borderRadius: 6,
          fontSize: '0.65rem', fontWeight: 700, letterSpacing: '0.04em',
        }}>
          {isStartup ? t('projects.fundraising', 'Fundraising') : 'M&A'}
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          {onToggleWatch && (
            <button title={watched ? t('projects.unwatch', 'Aus Merkliste entfernen') : t('projects.watch', 'Merken')} onClick={(e) => { e.preventDefault(); e.stopPropagation(); onToggleWatch(p.id); }}
              style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '1rem', lineHeight: 1, color: watched ? 'var(--pxl-warnung)' : 'var(--pxl-linie)', padding: 0 }}>{watched ? '★' : '☆'}</button>
          )}
          <StageBadge label={p.stage || p.deal_type} />
        </span>
      </div>

      {/* Codename + Bild/Avatar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem', marginBottom: '0.6rem' }}>
        {p.has_image === 1
          ? <img src={`/api/projects/${p.id}/image`} alt="" style={{ width: 44, height: 44, objectFit: 'cover', borderRadius: 6, border: `1px solid ${C.border}`, flexShrink: 0 }} />
          : <InitialsAvatar name={p.codename} />}
        <div style={{ minWidth: 0 }}>
          <h3 style={{
            fontWeight: 700, color: C.text, fontSize: '0.97rem',
            margin: 0, lineHeight: 1.3,
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
          }}>{p.codename}</h3>
          <div style={{ display: 'flex', gap: '0.6rem', marginTop: '0.2rem', flexWrap: 'wrap' }}>
            {p.industry && (
              <span style={{ display: 'flex', alignItems: 'center', gap: '0.2rem', fontSize: '0.71rem', color: C.muted }}>
                <Building2 size={10} /> {naceLabel(p.industry, lang)}
              </span>
            )}
            {(p.location_city || p.region) && (
              <span style={{ display: 'flex', alignItems: 'center', gap: '0.2rem', fontSize: '0.71rem', color: C.muted }}>
                <MapPin size={10} /> {p.location_city || p.region}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Sprachhinweis, falls der Text nicht in der Lesesprache vorliegt */}
      {andereSprache && (
        <div style={{
          fontSize: '0.68rem', color: 'var(--pxl-leise)', background: 'var(--pxl-flaeche)',
          border: '1px solid var(--pxl-linie)', borderRadius: 5, padding: '0.22rem 0.45rem',
          marginBottom: '0.55rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem',
          alignSelf: 'flex-start',
        }}>
          {lang === 'en'
            ? 'This mandate is described in German'
            : 'Dieses Mandat liegt auf Englisch vor'}
        </div>
      )}

      {/* Kurzbeschreibung */}
      <p style={{
        fontSize: '0.81rem', color: 'var(--pxl-ink)', lineHeight: 1.55,
        marginBottom: '0.9rem', flex: 1,
        display: '-webkit-box', WebkitLineClamp: 3,
        WebkitBoxOrient: 'vertical', overflow: 'hidden',
      }}>
        {p.short_description}
      </p>

      {/* Metriken */}
      {isStartup ? (
        <div style={{ display: 'flex', gap: '0.4rem', marginBottom: '0.85rem' }}>
          <MetricBox label="RUNDE" value={kpiWert(p.investment_needed, 'geld')} />
          <MetricBox label="STAKE" value={kpiWert(p.equity_stake, 'prozent')} />
          <MetricBox label="POST-MONEY" value={kpiWert(p.post_money_valuation, 'geld')} />
        </div>
      ) : (
        <div style={{ display: 'flex', gap: '0.4rem', marginBottom: '0.85rem' }}>
          <MetricBox label="UMSATZ" value={p.revenue_band} />
          <MetricBox label="EBITDA" value={p.ebitda_band} />
        </div>
      )}

      {/* NDA-Status Badge */}
      {statusInfo && (
        <div style={{
          background: statusInfo.bg, color: statusInfo.color,
          padding: '0.3rem 0.75rem', borderRadius: 6,
          fontSize: '0.72rem', fontWeight: 600, marginBottom: '0.75rem', textAlign: 'center',
        }}>
          {t(statusInfo.key, statusInfo.label)}
        </div>
      )}

      {/* Aktion */}
      <Link to={`/projekte/${p.id}`} style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.35rem',
        background: C.navy, color: '#fff',
        padding: '0.6rem', borderRadius: 6,
        textDecoration: 'none', fontSize: '0.81rem', fontWeight: 600,
        marginTop: 'auto',
      }}>
        {ndaStatus === 'approved' ? t('projects.open', 'Mandat öffnen') : t('projects.details', 'Details ansehen')} <ChevronRight size={13} />
      </Link>
    </div>
  );
}

export default function Projects() {
  const t = useT();
  // Die Sprache geht an den Server mit: Er entscheidet, ob eine freigegebene
  // englische Fassung vorliegt. Ohne sie bekaeme ein englischer Leser immer
  // den deutschen Text, egal was hinterlegt ist.
  const { lang } = useI18n();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const isMobile = useIsMobile();
  const [projects, setProjects] = useState([]);
  const [filters, setFilters] = useState({ industries: [], regions: [], deal_types: [], stages: [] });
  // Initiale Filter aus der URL übernehmen (Live-Filter über klickbare Tags,
  // z. B. /projekte?industry=Food%20%26%20Nutrition)
  const urlParams = new URLSearchParams(location.search);
  const [sel, setSel] = useState({
    industry:     urlParams.get('industry')     || '',
    region:       urlParams.get('region')       || '',
    deal_type:    urlParams.get('deal_type')    || '',
    search:       urlParams.get('search')       || '',
    mandate_type: urlParams.get('mandate_type') || '',
    revenue_band: urlParams.get('revenue_band') || '',
    ebitda_band:  urlParams.get('ebitda_band')  || '',
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [ndaStatus, setNdaStatus] = useState({});
  const [ndaLoading, setNdaLoading] = useState({});
  // Gesamtzahlen kommen vom Server (/projects/stats), unabhängig vom aktiven
  // Tab und von Filtern. null = lädt noch; 0 wird korrekt als 0 angezeigt.
  const [totalCounts, setTotalCounts] = useState({ all: null, ma: null, fundraising: null });
  const [viewMode, setViewMode] = useState('cards'); // cards | table (Dealum-Stil)
  const [saveMsg, setSaveMsg] = useState('');
  const [watched, setWatched] = useState([]); // gemerkte project_ids

  useEffect(() => {
    if (!user || ['super_admin', 'advisor'].includes(user.role)) return;
    api.get('/community/watchlist/ids').then(ids => setWatched(ids || [])).catch(() => {});
  }, [user]);

  async function toggleWatch(pid) {
    const isW = watched.includes(pid);
    setWatched(w => isW ? w.filter(x => x !== pid) : [...w, pid]);
    try { if (isW) await api.delete(`/community/watchlist/${pid}`); else await api.post('/community/watchlist', { project_id: pid }); }
    catch { setWatched(w => isW ? [...w, pid] : w.filter(x => x !== pid)); }
  }

  async function saveSearch() {
    const name = window.prompt(t('projects.profile_prompt', 'Name für dieses Suchprofil (Sie werden bei passenden neuen Mandaten benachrichtigt):'));
    if (!name) return;
    try {
      await api.post('/community/search-profiles', { name, criteria: { ...sel }, notify_frequency: 'instant' });
      setSaveMsg(t('projects.profile_saved', 'Suchprofil gespeichert: Sie werden bei passenden Mandaten benachrichtigt.'));
      setTimeout(() => setSaveMsg(''), 4000);
    } catch (e) { setSaveMsg('Fehler: ' + e.message); }
  }

  // Sprachwechsel laedt neu, sonst blieben die alten Texte stehen.
  useEffect(() => { loadProjects(); }, [sel, lang]);

  useEffect(() => {
    api.get('/projects/stats')
      .then(s => setTotalCounts({
        all: s.total_active ?? 0,
        ma: s.ma?.active ?? 0,
        fundraising: s.fundraising?.active ?? 0,
      }))
      .catch(() => {});
  }, []);

  async function loadProjects() {
    try {
      const params = new URLSearchParams();
      if (sel.industry)      params.set('industry', sel.industry);
      if (sel.region)        params.set('region', sel.region);
      if (sel.deal_type)     params.set('deal_type', sel.deal_type);
      if (sel.search)        params.set('search', sel.search);
      if (sel.mandate_type)  params.set('mandate_type', sel.mandate_type);
      if (sel.revenue_band)  params.set('revenue_band', sel.revenue_band);
      if (sel.ebitda_band)   params.set('ebitda_band', sel.ebitda_band);
      params.set('sprache', lang);
      const data = await api.get(`/projects?${params.toString()}`);
      setProjects(data.projects);
      if (!sel.industry && !sel.region && !sel.deal_type && !sel.revenue_band && !sel.ebitda_band) setFilters(data.filters);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!user || ['super_admin', 'advisor'].includes(user.role)) return;
    api.get('/ndas').then(data => {
      const map = {};
      (data || []).forEach(n => { map[n.project_id] = n.status; });
      setNdaStatus(map);
    }).catch(() => {});
  }, [user, projects]);

  async function handleNdaRequest(projectId) {
    if (!user) { navigate('/registrieren'); return; }
    setNdaLoading(prev => ({ ...prev, [projectId]: true }));
    try {
      await api.post('/ndas', { project_id: projectId });
      setNdaStatus(prev => ({ ...prev, [projectId]: 'requested' }));
    } catch (e) {
      if (e.message?.includes('bereits')) {
        const s = await api.get(`/ndas/${projectId}/status`);
        setNdaStatus(prev => ({ ...prev, [projectId]: s.status }));
      }
    } finally {
      setNdaLoading(prev => ({ ...prev, [projectId]: false }));
    }
  }

  const select = (k, v) => setSel(prev => ({ ...prev, [k]: prev[k] === v ? '' : v }));
  const isAdmin = user && ['super_admin', 'advisor'].includes(user.role);

  return (
    <div style={{ background: C.bg, minHeight: '100vh' }}>
      {/* Hero Banner: solides Navy */}
      <div style={{ background: C.navy, padding: '3rem 1.5rem 2.5rem', color: '#fff' }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <div style={{ fontSize: '0.72rem', color: C.steel, letterSpacing: '0.1em', fontWeight: 600, marginBottom: '0.65rem' }}>
            {t('projects.hero_kicker', 'PHALANX MARKTPLATZ')}
          </div>
          <h1 style={{ fontSize: '1.9rem', fontWeight: 700, marginBottom: '0.6rem', lineHeight: 1.2 }}>
            {t('projects.hero_title', 'Transaktionsmandate')}
          </h1>
          <p style={{ color: 'rgba(255,255,255,0.68)', fontSize: '0.9rem', marginBottom: '1.5rem', maxWidth: 520 }}>
            {t('projects.hero_sub', 'Anonymisierte M&A-Transaktionen und Startup-Finanzierungen. Wer dahintersteht, erfahren Sie nach der NDA.')}
          </p>

          {/* Filter-Buttons: always show global counts, not just filtered counts */}
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {[
              { key: '', label: totalCounts.all === null ? `${t('projects.all', 'Alle')} (…)` : `${t('projects.all', 'Alle')} (${totalCounts.all})` },
              { key: 'ma', label: totalCounts.ma === null ? 'M&A (…)' : `M&A (${totalCounts.ma})` },
              { key: 'fundraising', label: totalCounts.fundraising === null ? `${t('projects.fundraising', 'Fundraising')} (…)` : `${t('projects.fundraising', 'Fundraising')} (${totalCounts.fundraising})` },
            ].map(({ key, label }) => (
              <button key={key} onClick={() => setSel(prev => ({ ...prev, mandate_type: key }))} style={{
                padding: '0.4rem 1rem', borderRadius: 6, fontSize: '0.78rem', fontWeight: 600,
                cursor: 'pointer',
                background: sel.mandate_type === key ? C.steel : 'transparent',
                color:      sel.mandate_type === key ? C.navy  : 'rgba(255,255,255,0.8)',
                border:     sel.mandate_type === key ? 'none'  : '1px solid rgba(255,255,255,0.3)',
              }}>
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main layout */}
      <div style={{ maxWidth: 1200, margin: '0 auto', padding: '2rem 1.5rem' }}>
        <AnsichtPruefen C={C} />
        <div style={{ display: 'grid', gridTemplateColumns: '220px minmax(0, 1fr)', gap: '2rem', alignItems: 'start' }}>

          {/* Sidebar */}
          <aside style={{
            background: C.card, borderRadius: 6, padding: '1.25rem',
            border: `1px solid ${C.border}`,
            position: isMobile ? 'static' : 'sticky', top: 80,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '1rem', color: C.text, fontWeight: 600, fontSize: '0.85rem' }}>
              <Filter size={14} /> {t('projects.filter', 'Filter')}
            </div>

            {/* Suche */}
            <div style={{ position: 'relative', marginBottom: '1.25rem' }}>
              <Search size={13} style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: 'var(--pxl-leise)' }} />
              <input
                placeholder={t('projects.search_ph', 'Suche…')}
                value={sel.search}
                onChange={e => setSel(prev => ({ ...prev, search: e.target.value }))}
                style={{
                  width: '100%', padding: '0.45rem 0.5rem 0.45rem 1.9rem',
                  border: `1px solid ${C.border}`, borderRadius: 6, fontSize: '0.8rem',
                  outline: 'none', boxSizing: 'border-box', background: C.bg,
                }}
              />
            </div>

            {[
              { label: t('projects.industry', 'Branche'), key: 'industry',  items: filters.industries },
              { label: t('projects.region', 'Region'), key: 'region',    items: filters.regions },
              { label: t('projects.filter.deal', 'Deal-Typ'), key: 'deal_type', items: filters.deal_types },
              { label: t('projects.filter.revenue_band', 'Umsatzband'), key: 'revenue_band', items: filters.revenue_bands || [] },
              { label: t('projects.filter.ebitda_band', 'EBITDA-Band'), key: 'ebitda_band', items: filters.ebitda_bands || [] },
            ].map(({ label, key, items }) => items.length > 0 && (
              <div key={key} style={{ marginBottom: '1.1rem' }}>
                <div style={{ fontSize: '0.66rem', fontWeight: 700, color: C.muted, letterSpacing: '0.09em', marginBottom: '0.4rem' }}>
                  {label.toUpperCase()}
                </div>
                {items.map(item => (
                  <button key={item} onClick={() => select(key, item)} style={{
                    display: 'block', width: '100%', textAlign: 'left',
                    padding: '0.35rem 0.55rem', border: 'none', borderRadius: 5,
                    cursor: 'pointer', marginBottom: '0.15rem', fontSize: '0.77rem',
                    background: sel[key] === item ? `${C.navy}12` : 'transparent',
                    color:      sel[key] === item ? C.navy         : 'var(--pxl-leise)',
                    fontWeight: sel[key] === item ? 600            : 400,
                  }}>
                    {item}
                  </button>
                ))}
              </div>
            ))}

            {(sel.industry || sel.region || sel.deal_type || sel.search || sel.revenue_band || sel.ebitda_band) && (
              <button
                onClick={() => setSel({ industry: '', region: '', deal_type: '', search: '', mandate_type: sel.mandate_type, revenue_band: '', ebitda_band: '' })}
                style={{
                  width: '100%', padding: '0.45rem', border: `1px solid ${C.border}`,
                  borderRadius: 6, cursor: 'pointer', fontSize: '0.77rem',
                  color: C.navy, background: 'transparent', marginTop: '0.25rem',
                }}
              >
                {t('projects.filter_reset', 'Filter zurücksetzen')}
              </button>
            )}
          </aside>

          {/* Projektraster */}
          <div>
            {loading ? (
              <LoadingSpinner />
            ) : error ? (
              <div style={{ padding: '2rem', background: 'var(--pxl-fehler-hell)', borderRadius: 6, color: 'var(--pxl-fehler)', fontSize: '0.85rem', border: '1px solid var(--pxl-linie)' }}>{error}</div>
            ) : projects.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '3rem', color: C.muted }}>
                <Briefcase size={32} style={{ marginBottom: '0.75rem', opacity: 0.3 }} />
                <p style={{ fontSize: '0.9rem' }}>{t('projects.none', 'Keine Mandate für diese Filterauswahl.')}</p>
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', gap: '0.75rem', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.82rem', color: C.muted }}>
                    {projects.length} Mandat{projects.length !== 1 ? 'e' : ''} gefunden
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    {user && !isAdmin && (
                      <>
                        <button onClick={saveSearch} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: '#fff', color: C.navy, border: `1px solid ${C.navy}`, borderRadius: 7, padding: '0.4rem 0.8rem', fontSize: '0.76rem', fontWeight: 600, cursor: 'pointer' }}>{t('projects.save_search', '★ Suche speichern')}</button>
                        <Link to="/suchprofile" style={{ fontSize: '0.76rem', color: C.navy, fontWeight: 600, textDecoration: 'none' }}>{t('nav.search_profiles', 'Suchprofile')}</Link>
                        <Link to="/merkliste" style={{ fontSize: '0.76rem', color: C.navy, fontWeight: 600, textDecoration: 'none' }}>{t('projects.watchlist', '★ Merkliste')}</Link>
                      </>
                    )}
                    {/* Ansicht: Karten ⇄ Tabelle */}
                    <div style={{ display: 'inline-flex', border: `1px solid ${C.border}`, borderRadius: 7, overflow: 'hidden' }}>
                      {['cards', 'table'].map(m => (
                        <button key={m} onClick={() => setViewMode(m)} style={{ padding: '0.35rem 0.7rem', fontSize: '0.74rem', fontWeight: 600, border: 'none', cursor: 'pointer', background: viewMode === m ? C.navy : '#fff', color: viewMode === m ? '#fff' : C.muted }}>{m === 'cards' ? t('projects.view_cards', 'Karten') : t('projects.view_table', 'Tabelle')}</button>
                      ))}
                    </div>
                    {!user && (
                      <Link to="/registrieren" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.8rem', color: C.navy, fontWeight: 600, textDecoration: 'none' }}>
                        <ArrowUpRight size={13} /> {t('projects.register_cta', 'Jetzt registrieren & NDA anfordern')}
                      </Link>
                    )}
                  </div>
                </div>
                {saveMsg && <div style={{ background: saveMsg.startsWith('Fehler') ? 'var(--pxl-fehler-hell)' : 'var(--pxl-gut-hell)', borderRadius: 8, padding: '0.55rem 0.9rem', marginBottom: '1rem', fontSize: '0.82rem', color: saveMsg.startsWith('Fehler') ? 'var(--pxl-fehler)' : 'var(--pxl-gut)' }}>{saveMsg}</div>}

                {viewMode === 'table' ? (
                  <div style={{ background: '#fff', border: `1px solid ${C.border}`, borderRadius: 10, overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem', minWidth: 720 }}>
                      <thead><tr style={{ background: C.bg }}>
                        {[t('projects.col.mandate', 'Mandat'), t('projects.col.type', 'Typ'), t('projects.industry', 'Branche'), t('projects.region', 'Region'), t('projects.revenue', 'Umsatz'), t('projects.ebitda', 'EBITDA'), t('projects.filter.deal', 'Deal-Typ'), t('projects.col.new_since', 'Neu seit'), ''].map(h => (
                          <th key={h} style={{ padding: '0.6rem 0.8rem', textAlign: 'left', fontWeight: 600, color: C.navy, fontSize: '0.7rem', whiteSpace: 'nowrap' }}>{h.toUpperCase()}</th>
                        ))}
                      </tr></thead>
                      <tbody>
                        {projects.map(p => (
                          <tr key={p.id} style={{ borderTop: `1px solid ${C.border}`, cursor: 'pointer' }} onClick={() => navigate(`/projekte/${p.id}`)}>
                            <td style={{ padding: '0.6rem 0.8rem', fontWeight: 700, color: C.navy, whiteSpace: 'nowrap' }}>
                              {user && !isAdmin && <button title={watched.includes(p.id) ? 'Aus Merkliste entfernen' : 'Merken'} onClick={(e) => { e.stopPropagation(); toggleWatch(p.id); }} style={{ background: 'none', border: 'none', cursor: 'pointer', color: watched.includes(p.id) ? 'var(--pxl-warnung)' : 'var(--pxl-linie)', marginRight: 6, fontSize: '0.95rem' }}>{watched.includes(p.id) ? '★' : '☆'}</button>}
                              {p.codename}
                            </td>
                            <td style={{ padding: '0.6rem 0.8rem' }}><span style={{ background: p.mandate_type === 'fundraising' ? 'var(--pxl-flaeche)' : C.bg, color: p.mandate_type === 'fundraising' ? 'var(--pxl-primaer)' : C.navy, padding: '0.1rem 0.45rem', borderRadius: 6, fontSize: '0.66rem', fontWeight: 700 }}>{p.mandate_type === 'fundraising' ? 'Startup' : 'M&A'}</span></td>
                            <td style={{ padding: '0.6rem 0.8rem', color: 'var(--pxl-leise)' }}>{naceLabel(p.industry, lang) || 'k. A.'}</td>
                            <td style={{ padding: '0.6rem 0.8rem', color: 'var(--pxl-leise)' }}>{p.region || 'k. A.'}</td>
                            <td style={{ padding: '0.6rem 0.8rem', color: 'var(--pxl-leise)', whiteSpace: 'nowrap' }}>{p.revenue_band || (p.mandate_type === 'fundraising' ? p.investment_needed : 'k. A.') || 'k. A.'}</td>
                            <td style={{ padding: '0.6rem 0.8rem', color: 'var(--pxl-leise)', whiteSpace: 'nowrap' }}>{p.ebitda_band || 'k. A.'}</td>
                            <td style={{ padding: '0.6rem 0.8rem', color: 'var(--pxl-leise)' }}>{p.deal_type || 'k. A.'}</td>
                            <td style={{ padding: '0.6rem 0.8rem', color: C.muted, whiteSpace: 'nowrap' }}>{p.created_at ? new Date(p.created_at).toLocaleDateString('de-DE') : 'k. A.'}</td>
                            <td style={{ padding: '0.6rem 0.8rem', textAlign: 'right' }}><span style={{ color: C.accent, fontWeight: 600, fontSize: '0.74rem', whiteSpace: 'nowrap' }}>{t('projects.view', 'Ansehen →')}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '1.25rem' }}>
                  {projects.map(p => (
                    <MandateCard lang={lang}
                      key={p.id}
                      p={p}
                      ndaStatus={ndaStatus[p.id]}
                      onNdaRequest={handleNdaRequest}
                      ndaLoading={!!ndaLoading[p.id]}
                      isAdmin={isAdmin}
                      watched={watched.includes(p.id)}
                      onToggleWatch={user && !isAdmin ? toggleWatch : null}
                    />
                  ))}
                </div>
                )}

                {/* CTA für nicht-registrierte */}
                {!user && (
                  <div style={{
                    marginTop: '2.5rem', background: C.navy,
                    borderRadius: 6, padding: '2rem', color: '#fff', textAlign: 'center',
                    border: `1px solid ${C.accent}`,
                  }}>
                    <Lock size={24} color={C.steel} style={{ marginBottom: '0.75rem' }} />
                    <h3 style={{ fontWeight: 700, marginBottom: '0.4rem', fontSize: '1.05rem' }}>
                      {t('projects.locked_title', 'Detailinformationen und Unterlagen nach Registrierung')}
                    </h3>
                    <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: '0.85rem', marginBottom: '1.25rem' }}>
                      {t('projects.locked_text', 'Kostenlos registrieren, Vertraulichkeitsvereinbarung anfordern und vollständige Unterlagen erhalten.')}
                    </p>
                    <Link to="/registrieren" style={{
                      background: 'var(--pxl-gold)', color: 'var(--pxl-ink)',
                      padding: '0.65rem 1.75rem', borderRadius: 6,
                      fontWeight: 700, textDecoration: 'none', fontSize: '0.875rem',
                      display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
                    }}>
                      {t('projects.register_free', 'Kostenlos registrieren')} <ArrowUpRight size={14} />
                    </Link>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
