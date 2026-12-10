import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useT } from '../i18n';
import { begruessung, naechsterSchritt } from '../utils/begruessung';
import { FileText, Clock, CheckCircle, AlertCircle, Building2, MapPin, ChevronRight, User, Lock, FileCheck, Database, MessageSquare, ArrowRight, Target, Users, ClipboardList } from 'lucide-react';

// Die Farben dieser Seite zeigen seit v0.534 auf das Gestaltungsregelwerk
// (arbeitsflaeche.css). Die Werte selbst stehen dort und nirgends sonst.
const C = { navy: 'var(--f-tinte)', steel: 'var(--f-leiser)', bg: 'var(--f-grund)', lightBg: 'var(--f-weich)', gray: 'var(--f-leise)' };

// Die vier Prozessstufen aus Käufersicht, in Reihenfolge
const DEAL_STEPS = [
  { key: 'interest', label: 'Interesse' },
  { key: 'nda', label: 'NDA' },
  { key: 'documents', label: 'Unterlagen' },
  { key: 'dataroom', label: 'Datenraum' },
];
// Interest-Stage → wie weit ist die Kette erfüllt (0..4)
function stepReached(stage) {
  if (stage === 'dataroom_granted' || stage === 'loi') return 4;
  if (stage === 'im_granted' || stage === 'nda_signed') return 3;
  if (stage === 'nda_pending' || stage === 'requested') return 1;
  return 1;
}

// Eine Prozesskarte je Deal des Käufers
function DealCard({ d }) {
  // Eigene Übersetzung: Eine Unterkomponente erbt nichts vom Elternteil. Ohne
  // diese Zeile stürzt jeder Nutzer ab, der überhaupt einen Deal hat, und nur
  // der. Wer keinen hat, sieht nie einen Fehler, und deshalb fiel es hier
  // niemandem auf.
  const t = useT();
  const reached = stepReached(d.stage);
  const isFund = d.mandate_type === 'fundraising';
  const resources = [
    { key: 'teaser', label: 'Kurzprofil', icon: FileText, on: d.unlocked.teaser },
    { key: 'expose', label: 'Exposé', icon: FileCheck, on: d.unlocked.expose },
    { key: 'documents', label: 'Unterlagen', icon: FileText, on: d.unlocked.documents },
    { key: 'dataroom', label: 'Datenraum', icon: Database, on: d.unlocked.dataroom },
    { key: 'qa', label: 'Q&A', icon: MessageSquare, on: d.unlocked.qa },
  ];
  return (
    <div style={{ background: 'var(--f-papier)', border: '1px solid var(--f-weich)', borderRadius: 12, padding: '1.1rem 1.2rem', display: 'flex', flexDirection: 'column' }}>
      {/* Kopf */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
        <div style={{ minWidth: 0 }}>
          <Link to={`/projekte/${d.id}`} style={{ fontWeight: 800, color: C.navy, fontSize: '1rem', textDecoration: 'none' }}>{d.codename}</Link>
          <div style={{ fontSize: '0.74rem', color: 'var(--f-leise)', display: 'flex', gap: '0.6rem', marginTop: 2, flexWrap: 'wrap' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 3 }}><Building2 size={11} />{d.industry}</span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 3 }}><MapPin size={11} />{d.region}</span>
          </div>
        </div>
        <span style={{ background: isFund ? 'var(--f-weich)' : 'var(--f-weich)', color: isFund ? 'var(--f-primaer)' : C.navy, padding: '0.15rem 0.55rem', borderRadius: 10, fontSize: '0.66rem', fontWeight: 700, whiteSpace: 'nowrap' }}>
          {isFund ? 'Startup' : 'M&A'}
        </span>
      </div>

      {/* Stufen-Timeline */}
      <div style={{ display: 'flex', alignItems: 'center', margin: '0.9rem 0 0.2rem' }}>
        {DEAL_STEPS.map((s, i) => {
          const done = reached > i;
          const current = reached === i + 1;
          return (
            <React.Fragment key={s.key}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: '0 0 auto' }}>
                <div style={{
                  width: 22, height: 22, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  background: done ? 'var(--f-gut)' : current ? C.navy : 'var(--f-linie)', color: done || current ? 'var(--f-papier)' : 'var(--f-leiser)',
                  fontSize: '0.62rem', fontWeight: 800,
                }}>{done ? <CheckCircle size={13} /> : i + 1}</div>
                <div style={{ fontSize: '0.58rem', color: current ? C.navy : 'var(--f-leiser)', fontWeight: current ? 800 : 600, marginTop: 3 }}>{s.label}</div>
              </div>
              {i < DEAL_STEPS.length - 1 && (
                <div style={{ flex: 1, height: 2, background: reached > i + 1 ? 'var(--f-gut)' : 'var(--f-linie)', margin: '0 4px', marginBottom: 14 }} />
              )}
            </React.Fragment>
          );
        })}
      </div>

      {/* Für Sie freigegeben */}
      <div style={{ background: C.bg, borderRadius: 8, padding: '0.6rem 0.7rem', margin: '0.7rem 0' }}>
        <div style={{ fontSize: '0.66rem', fontWeight: 700, color: 'var(--f-leise)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 5 }}>{t('db.freigegeben', 'Für Sie freigegeben')}</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
          {resources.map(r => (
            <span key={r.key} title={r.on ? 'freigegeben' : t('db.gesperrt', 'noch gesperrt')}
              style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: '0.7rem', fontWeight: 600,
                background: r.on ? 'var(--f-gut-hell)' : 'var(--f-weich)', color: r.on ? 'var(--f-gut)' : 'var(--f-leiser)',
                padding: '0.15rem 0.5rem', borderRadius: 20 }}>
              {r.on ? <r.icon size={11} /> : <Lock size={10} />} {r.label}
            </span>
          ))}
        </div>
      </div>

      {/* Nächster Schritt */}
      <div style={{ fontSize: '0.78rem', color: 'var(--f-leise)', lineHeight: 1.5, marginBottom: '0.7rem' }}>
        <span style={{ fontWeight: 700, color: C.navy }}>{d.phase}: </span>{d.next}
      </div>
      <div style={{ marginTop: 'auto', display: 'flex', gap: 6 }}>
        <Link to={d.next_action ? d.next_action.path : `/projekte/${d.id}`}
          style={{ flex: 1, textAlign: 'center', background: C.navy, color: 'var(--f-papier)', padding: '0.55rem 0.9rem', borderRadius: 8, textDecoration: 'none', fontWeight: 700, fontSize: '0.8rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
          {d.next_action ? d.next_action.label : 'Zum Deal'} <ArrowRight size={14} />
        </Link>
      </div>
    </div>
  );
}

const statusMap = {
  requested: { label: 'Angefordert', color: 'var(--f-warn)', bg: 'var(--f-warn-hell)' },
  sent: { label: 'Versendet', color: 'var(--f-primaer)', bg: 'var(--f-weich)' },
  signed: { label: 'Unterschrieben', color: 'var(--f-primaer)', bg: 'var(--f-weich)' },
  approved: { label: 'Freigegeben', color: 'var(--f-gut)', bg: 'var(--f-gut-hell)' },
  rejected: { label: 'Abgelehnt', color: 'var(--f-rot)', bg: 'var(--f-rot-hell)' },
};

export default function Dashboard() {
  const t = useT();
  const { user, isSeller, isSuccessor } = useAuth();
  const navigate = useNavigate();
  const [ndas, setNdas] = useState([]);
  const [projects, setProjects] = useState([]);
  // v0.493: Statt eines Punktestands die Liste dessen, was noch fehlt.
  const [startklar, setStartklar] = useState(null);
  const [myDeals, setMyDeals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [succProfile, setSuccProfile] = useState(null);
  const [succMatches, setSuccMatches] = useState([]);
  const [prepared, setPrepared] = useState([]);
  const [guideOpen, setGuideOpen] = useState(() => { try { return localStorage.getItem('cm_guide_collapsed') !== '1'; } catch { return true; } });
  const toggleGuide = () => setGuideOpen(v => { const nv = !v; try { localStorage.setItem('cm_guide_collapsed', nv ? '0' : '1'); } catch { /* egal */ } return nv; });

  // Verkäufer haben einen eigenen, fokussierten Bereich (nur eigene Mandate + Funnel).
  useEffect(() => {
    if (isSeller) navigate('/verkaeuferdashboard', { replace: true });
  }, [isSeller, navigate]);

  useEffect(() => {
    if (isSeller) return;
    Promise.all([
      api.get('/ndas'),
      api.get('/projects'),
    ]).then(([ndasData, projectsData]) => {
      setNdas(ndasData);
      setProjects(projectsData.projects.slice(0, 3));
    }).catch(console.error).finally(() => setLoading(false));
    api.get('/profile/startklar').then(setStartklar).catch(() => {});
    api.get('/projects/my-deals').then(d => setMyDeals(d || [])).catch(() => {});
    api.get('/crm/my-prepared-mandates').then(d => setPrepared(d || [])).catch(() => {});
    // Nachfolge-Kontext (harmlos auch für Käufer): eigenes Profil + passende Mandate
    api.get('/succession/profile').then(setSuccProfile).catch(() => {});
    api.get('/succession/matches').then(d => setSuccMatches((d && d.matches) || [])).catch(() => {});
  }, []);


  const approved = ndas.filter(n => n.status === 'approved').length;
  const pending = ndas.filter(n => ['requested', 'sent', 'signed'].includes(n.status)).length;

  if (loading) return <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--f-leiser)' }}>Wird geladen...</div>;

  // ── Nachfolge-Interessent: eigener, fokussierter Bereich ──
  if (isSuccessor) {
    const SUCC_FIELDS = ['plz_ort', 'branchenerfahrung', 'fuehrungserfahrung', 'umsatz_band', 'mbi_szenario', 'eigenkapital', 'verfuegbarkeit'];
    const SUCC_ARRAYS = ['branchenfokus', 'ziel_regionen', 'ziel_laender'];
    const total = SUCC_FIELDS.length + SUCC_ARRAYS.length;
    let filled = 0;
    if (succProfile) {
      for (const f of SUCC_FIELDS) if (succProfile[f] && String(succProfile[f]).trim()) filled += 1;
      for (const a of SUCC_ARRAYS) if (Array.isArray(succProfile[a]) && succProfile[a].length) filled += 1;
    }
    const pct = Math.round((filled / total) * 100);
    const topMatches = succMatches.slice(0, 4);
    const card = { background: 'var(--f-papier)', borderRadius: 12, padding: '1.25rem', boxShadow: '0 2px 8px rgba(0,0,0,0.06)', border: '1px solid var(--f-weich)' };
    return (
      <div className="flaeche eingebettet" style={{ maxWidth: 1100, margin: '0 auto', padding: '2.5rem 1.5rem' }}>
        <div style={{ marginBottom: '1.5rem' }}>
          <h1 style={{ fontSize: '1.7rem', fontWeight: 700, color: C.navy }}>{begruessung(user)}</h1>
          <p style={{ color: 'var(--f-leise)', fontSize: '0.9rem', marginTop: '0.25rem' }}>{t('db.bereich_nachfolge', 'Ihr persönlicher Nachfolge-Bereich')}</p>
        </div>

        {/* Fragebogen / Profil */}
        <div style={{ ...card, marginBottom: '1.5rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.9rem' }}>
              <div style={{ width: 46, height: 46, background: `${C.navy}12`, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <ClipboardList size={22} color={C.navy} />
              </div>
              <div>
                <div style={{ fontWeight: 800, color: C.navy, fontSize: '0.98rem' }}>{t('db.profil_nachfolge', 'Ihr Nachfolge-Profil')}</div>
                <div style={{ fontSize: '0.82rem', color: 'var(--f-leise)' }}>
                  {succProfile && succProfile.id ? `Zu ${pct}% ausgefüllt. Je vollständiger, desto besser das Matching.` : t('db.fragebogen_offen', 'Noch nicht ausgefüllt. Der Fragebogen ist die Grundlage für passende Mandate.')}
                </div>
              </div>
            </div>
            <Link to="/nachfolge-profil" style={{ background: C.navy, color: 'var(--f-papier)', padding: '0.6rem 1.3rem', borderRadius: 8, textDecoration: 'none', fontWeight: 700, fontSize: '0.85rem', whiteSpace: 'nowrap' }}>
              {succProfile && succProfile.id ? 'Fragebogen bearbeiten' : t('db.fragebogen_ausfuellen', 'Fragebogen ausfüllen')}
            </Link>
          </div>
          <div style={{ height: 8, background: 'var(--f-gewaehlt)', borderRadius: 5, overflow: 'hidden', marginTop: '1rem' }}>
            <div style={{ width: `${pct}%`, height: '100%', background: 'var(--f-primaer)', borderRadius: 5 }} />
          </div>
        </div>

        {/* KPIs */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '1rem', marginBottom: '1.75rem' }}>
          {[
            { label: t('db.profil_fertig', 'Profil ausgefüllt'), value: `${pct}%`, icon: ClipboardList, color: C.navy },
            { label: 'Passende Mandate', value: succMatches.length, icon: Target, color: 'var(--f-gut)' },
            { label: 'Meine Anfragen', value: myDeals.length, icon: MessageSquare, color: 'var(--f-primaer)' },
          ].map(({ label, value, icon: Icon, color }) => (
            <div key={label} style={{ ...card, display: 'flex', alignItems: 'center', gap: '1rem' }}>
              <div style={{ width: 44, height: 44, background: `${color}15`, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Icon size={20} color={color} />
              </div>
              <div>
                <div style={{ fontSize: '1.6rem', fontWeight: 700, color: C.navy }}>{value}</div>
                <div style={{ fontSize: '0.78rem', color: 'var(--f-leise)' }}>{label}</div>
              </div>
            </div>
          ))}
        </div>

        {/* Passende Nachfolge-Mandate */}
        <div style={{ marginBottom: '1.75rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.9rem' }}>
            <h2 style={{ fontWeight: 700, color: C.navy, fontSize: '1.05rem' }}>Passende Nachfolge-Mandate</h2>
            <Link to="/nachfolge-profil" style={{ fontSize: '0.82rem', color: C.navy, fontWeight: 600, textDecoration: 'none' }}>Alle Treffer ansehen →</Link>
          </div>
          {topMatches.length === 0 ? (
            <div style={{ ...card, textAlign: 'center', padding: '2.2rem' }}>
              <Target size={32} color="var(--f-linie-stark)" style={{ marginBottom: '0.7rem' }} />
              <div style={{ fontWeight: 700, color: C.navy, marginBottom: '0.3rem' }}>{t('db.keine_treffer', 'Noch keine Treffer')}</div>
              <p style={{ color: 'var(--f-leise)', fontSize: '0.85rem', lineHeight: 1.6, marginBottom: '1rem' }}>
                Füllen Sie zuerst Ihr Nachfolge-Profil aus. Danach schlagen wir Ihnen passende Unternehmen zur Nachfolge vor.
              </p>
              <Link to="/nachfolge-profil" style={{ background: C.navy, color: 'var(--f-papier)', padding: '0.6rem 1.3rem', borderRadius: 8, textDecoration: 'none', fontWeight: 700, fontSize: '0.85rem' }}>{t('db.profil_ausfuellen', 'Profil ausfüllen')}</Link>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '1rem' }}>
              {topMatches.map(m => (
                <Link key={m.id} to={`/projekte/${m.id}`} style={{ ...card, textDecoration: 'none', display: 'block' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <div style={{ fontWeight: 700, color: C.navy, fontSize: '0.95rem' }}>{m.sector_emoji ? `${m.sector_emoji} ` : ''}{m.codename}</div>
                    {typeof m.score === 'number' && <span style={{ background: 'var(--f-gut-hell)', color: 'var(--f-gut)', fontSize: '0.68rem', fontWeight: 800, padding: '0.1rem 0.5rem', borderRadius: 20 }}>{Math.round(m.score)}% Match</span>}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--f-leise)', marginTop: 6 }}>
                    {[m.industry, m.region].filter(Boolean).join(' · ')}
                  </div>
                  {m.revenue_band && <div style={{ fontSize: '0.74rem', color: 'var(--f-leiser)', marginTop: 3 }}>Umsatz {m.revenue_band}</div>}
                </Link>
              ))}
            </div>
          )}
        </div>

        {/* So läuft Ihre Nachfolge */}
        <div style={{ ...card }}>
          <div style={{ fontWeight: 700, color: C.navy, fontSize: '1rem', marginBottom: '0.9rem' }}>{t('db.so_finden_sie', 'So finden Sie Ihr Unternehmen')}</div>
          {[
            [t('db.nachfolgeprofil_ausfuellen', 'Nachfolge-Profil ausfüllen'), t('db.schritt1', 'Erfahrung, Zielbranchen, Region, Budget und Szenario (MBI/MBO).')],
            ['Passende Mandate ansehen', 'Wir schlagen Ihnen anonymisierte Nachfolge-Mandate vor.'],
            ['Interesse bekunden', t('db.schritt2', 'Bei einem passenden Mandat NDA zeichnen und Unterlagen anfragen.')],
            [t('db.schritt3_titel', 'In den Prozess gehen'), t('db.schritt3', 'Datenraum, Gespräche mit dem Übergeber, bis zur Übernahme.')],
          ].map(([t, d], i) => (
            <div key={i} style={{ display: 'flex', gap: '0.8rem', padding: '0.5rem 0', borderTop: i ? '1px solid var(--f-gewaehlt)' : 'none' }}>
              <div style={{ width: 26, height: 26, borderRadius: '50%', background: `${C.navy}12`, color: C.navy, fontWeight: 800, fontSize: '0.8rem', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{i + 1}</div>
              <div>
                <div style={{ fontWeight: 700, color: C.navy, fontSize: '0.86rem' }}>{t}</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--f-leise)' }}>{d}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 1100, margin: '0 auto', padding: '2.5rem 1.5rem' }}>
      {/* Begrüßung (v0.464): Anrede und Nachname statt Vorname, dazu genau
          ein nächster Schritt. Wer drei gleichwertige Vorschläge sieht, macht
          keinen davon. */}
      <div style={{ marginBottom: '1.25rem' }}>
        <h1 style={{ fontSize: '1.7rem', fontWeight: 700, color: C.navy }}>{begruessung(user)}</h1>
        <p style={{ color: 'var(--f-leise)', fontSize: '0.9rem', marginTop: '0.25rem' }}>
          {naechsterSchritt({
            rolle: 'buyer',
            deals: (myDeals || []).length,
            ndaGezeichnet: true,
            profilGepflegt: !!(succProfile && succProfile.id),
          })}
        </p>
      </div>

      {/* So funktioniert's: jederzeit sichtbare Schritt-für-Schritt-Anleitung */}
      <div style={{ background: 'var(--f-papier)', border: `1px solid ${C.navy}22`, borderRadius: 12, marginBottom: '1.5rem', overflow: 'hidden' }}>
        <button onClick={toggleGuide} style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, background: C.lightBg, border: 'none', padding: '0.8rem 1.2rem', cursor: 'pointer' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, color: C.navy, fontSize: '0.95rem' }}>
            <Target size={17} /> So funktioniert's in 4 Schritten
          </span>
          <span style={{ fontSize: '0.8rem', color: C.navy, fontWeight: 700 }}>{guideOpen ? 'ausblenden' : 'anzeigen'}</span>
        </button>
        {guideOpen && (
          <div style={{ padding: '1.1rem 1.2rem' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.9rem' }}>
              {[
                ['1', t('db.ma_schritt1_titel', 'Mandat auswählen'), t('db.ma_schritt1', 'Öffnen Sie im Marktplatz ein anonymes Kurzprofil, das zu Ihnen passt.'), FileText],
                ['2', 'NDA digital zeichnen', t('db.ma_schritt2', 'Fordern Sie den Zugang an und zeichnen Sie die Vertraulichkeitsvereinbarung direkt online. Das dauert zwei Minuten.'), FileCheck],
                ['3', 'Unterlagen & Datenraum', t('db.ma_schritt3', 'Nach der Unterschrift schalten wir Exposé, Information Memorandum und den Datenraum für Sie frei.'), Database],
                ['4', t('db.ma_schritt4_titel', 'Gespräch & Angebot'), t('db.ma_schritt4', 'Stellen Sie Fragen über Q&A, dann folgen Management-Gespräch und indikatives Angebot.'), MessageSquare],
              ].map(([n, title, desc, Icon]) => (
                <div key={n} style={{ background: C.bg, borderRadius: 10, padding: '0.85rem 0.9rem', position: 'relative' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 5 }}>
                    <span style={{ width: 22, height: 22, borderRadius: '50%', background: C.navy, color: 'var(--f-papier)', fontSize: '0.72rem', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{n}</span>
                    <Icon size={15} color={C.navy} />
                    <span style={{ fontWeight: 700, color: C.navy, fontSize: '0.86rem' }}>{title}</span>
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--f-leise)', lineHeight: 1.5 }}>{desc}</div>
                </div>
              ))}
            </div>
            <div style={{ marginTop: '1rem', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <Link to="/projekte" style={{ background: C.navy, color: 'var(--f-papier)', padding: '0.6rem 1.3rem', borderRadius: 8, textDecoration: 'none', fontWeight: 700, fontSize: '0.85rem', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                Mandate ansehen <ArrowRight size={15} />
              </Link>
              <span style={{ fontSize: '0.78rem', color: 'var(--f-leise)' }}>{t('db.stand_unten', 'Ihren aktuellen Stand je Mandat sehen Sie unten unter „Meine Deals".')}</span>
            </div>
          </div>
        )}
      </div>

      {/* Für Sie vorbereitete Mandate (aus dem Import/CRM-Funnel) */}
      {prepared.length > 0 && (
        <div style={{ background: 'var(--f-papier)', border: `2px solid ${C.navy}`, borderRadius: 12, padding: '1.1rem 1.25rem', marginBottom: '1.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: '0.7rem' }}>
            <Target size={18} color={C.navy} />
            <span style={{ fontWeight: 800, color: C.navy, fontSize: '1.02rem' }}>{t('db.vorbereitete', 'Für Sie vorbereitete Mandate')}</span>
          </div>
          <p style={{ fontSize: '0.82rem', color: 'var(--f-leise)', margin: '0 0 0.9rem' }}>{t('db.vorbereitete_text', 'Diese Mandate haben wir für Sie vorbereitet. Zeichnen Sie die Vertraulichkeitserklärung, dann schalten wir die Unterlagen frei.')}</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '0.8rem' }}>
            {prepared.map(m => {
              const signed = m.nda_status === 'approved' || m.nda_status === 'signed';
              const isFund = m.mandate_type === 'fundraising';
              return (
                <div key={m.id} style={{ border: `1px solid ${C.steel}`, borderRadius: 10, padding: '0.85rem 0.9rem', background: C.lightBg, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontWeight: 800, color: C.navy, fontSize: '0.95rem' }}>{m.sector_emoji ? m.sector_emoji + ' ' : ''}{m.codename}</span>
                    <span style={{ background: isFund ? 'var(--f-weich)' : 'var(--f-papier)', color: isFund ? 'var(--f-primaer)' : C.navy, border: `1px solid ${C.steel}`, padding: '0.1rem 0.5rem', borderRadius: 10, fontSize: '0.64rem', fontWeight: 700 }}>{isFund ? 'Startup' : 'M&A'}</span>
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--f-leise)' }}>{[m.industry, m.region].filter(Boolean).join(' · ')}</div>
                  <Link to={`/projekte/${m.id}`} style={{ marginTop: 4, textAlign: 'center', background: signed ? 'var(--f-gut)' : C.navy, color: 'var(--f-papier)', padding: '0.5rem 0.8rem', borderRadius: 8, textDecoration: 'none', fontWeight: 700, fontSize: '0.8rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                    {signed ? 'Unterlagen ansehen' : isFund ? t('db.ansehen_zugang', 'Ansehen und Zugang anfragen') : t('db.ansehen_nda', 'Ansehen und NDA zeichnen')} <ArrowRight size={14} />
                  </Link>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* v0.489: Das Guetesiegel „Plattform-NDA" ist entfallen.
          Dahinter stand kein Dokument, nur ein Zeitstempel: ein Klick setzte
          eine Spalte auf „jetzt". Kein Text, keine Fassung, kein Nachweis,
          keine Mail. Als Zusage gegenueber einem Verkaeufer trug das nichts,
          und es stand als zusaetzlicher Schritt im Weg. Verbindlich wird es
          dort, wo es hingehoert: bei der Vereinbarung zum konkreten Mandat. */}

      {/* Nachfolge-Einstieg: prominent oben, auch für (noch) nicht als Nachfolger markierte Nutzer */}
      <div style={{ background: `${C.navy}0a`, border: `1px solid ${C.navy}22`, borderRadius: 12, padding: '1rem 1.25rem', marginBottom: '1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <ClipboardList size={19} color={C.navy} />
          <div>
            <div style={{ fontWeight: 700, color: C.navy, fontSize: '0.92rem' }}>{t('db.suchen_nachfolge', 'Suchen Sie ein Unternehmen zur Nachfolge?')}</div>
            <div style={{ fontSize: '0.8rem', color: 'var(--f-leise)' }}>{t('db.suchen_nachfolge_text', 'Füllen Sie das Nachfolge-Profil aus und erhalten Sie passende Mandate.')}</div>
          </div>
        </div>
        <Link to="/nachfolge-profil" style={{ background: C.navy, color: 'var(--f-papier)', padding: '0.55rem 1.2rem', borderRadius: 7, textDecoration: 'none', fontWeight: 700, fontSize: '0.82rem', whiteSpace: 'nowrap' }}>
          Zum Nachfolge-Profil
        </Link>
      </div>

      {/* ── Startklar statt Punktestand (v0.493) ───────────────────────────
          Hier stand ein Punktestand mit Stufe und Fortschrittsbalken. Punkte
          gab es fuer Schritte, die ohnehin jeder geht, einlösen liess sich
          nichts, und die Zahl sagte niemandem, was als Naechstes zu tun ist.
          Christians Frage dazu war genau die richtige: „Was kann ich mit den
          Punkten machen?"

          Jetzt steht hier, was noch fehlt, damit die Plattform fuer den
          Nutzer arbeitet, mit Grund und mit einem Verweis, der direkt an die
          Stelle fuehrt. Ist alles gepflegt, schrumpft der Baustein auf eine
          Zeile und nimmt keinen Platz mehr weg. */}
      {startklar && !startklar.fertig && (
        <div style={{ background: 'var(--f-papier)', border: '1px solid var(--f-weich)', borderLeft: `4px solid ${C.navy}`, borderRadius: 12, padding: '1.25rem 1.5rem', marginBottom: '1.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.9rem', flexWrap: 'wrap' }}>
            <Target size={19} color={C.navy} />
            <div style={{ fontWeight: 700, color: C.navy, fontSize: '0.98rem' }}>
              {t('db.startklar', 'Startklar werden')}
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--f-leise)' }}>
              {startklar.erledigt} {t('db.von', 'von')} {startklar.gesamt} {t('db.erledigt', 'erledigt')}
            </div>
            <div style={{ flex: 1, minWidth: 120, height: 6, background: 'var(--f-gewaehlt)', borderRadius: 4, overflow: 'hidden' }}>
              <div style={{ width: `${Math.round((startklar.erledigt / startklar.gesamt) * 100)}%`, height: '100%', background: C.navy }} />
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            {startklar.schritte.map((s) => (
              <div key={s.kennung} style={{ display: 'flex', alignItems: 'flex-start', gap: '0.7rem', opacity: s.erledigt ? 0.55 : 1 }}>
                <div style={{
                  width: 18, height: 18, borderRadius: '50%', flexShrink: 0, marginTop: 2,
                  background: s.erledigt ? 'var(--f-gut)' : 'var(--f-papier)',
                  border: s.erledigt ? 'none' : '2px solid var(--f-linie-stark)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  color: 'var(--f-papier)', fontSize: '0.62rem', fontWeight: 800,
                }}>{s.erledigt ? '✓' : ''}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, color: C.navy, fontSize: '0.86rem' }}>
                    {s.titel}
                    {s.freiwillig && <span style={{ fontSize: '0.68rem', color: 'var(--f-leiser)', fontWeight: 500, marginLeft: '0.4rem' }}>{t('db.freiwillig', 'freiwillig')}</span>}
                  </div>
                  {!s.erledigt && (
                    <>
                      <div style={{ fontSize: '0.78rem', color: 'var(--f-leise)', lineHeight: 1.55, marginTop: 2 }}>{s.wozu}</div>
                      {s.fehlt_namen.length > 0 && (
                        <div style={{ fontSize: '0.76rem', color: 'var(--f-warn)', marginTop: 2 }}>
                          {t('db.fehlt_noch', 'Fehlt noch:')} {s.fehlt_namen.join(', ')}
                        </div>
                      )}
                    </>
                  )}
                </div>
                {!s.erledigt && (
                  <Link to={s.weiter} style={{ flexShrink: 0, background: 'var(--f-weich)', color: C.navy, padding: '0.35rem 0.8rem', borderRadius: 7, textDecoration: 'none', fontWeight: 600, fontSize: '0.78rem', whiteSpace: 'nowrap' }}>
                    {s.weiter_text} →
                  </Link>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {startklar && startklar.fertig && (
        <div style={{ background: 'var(--f-gut-hell)', border: '1px solid var(--f-linie-stark)', borderRadius: 10, padding: '0.7rem 1rem', marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: '0.84rem', color: 'var(--f-gut)' }}>
          <CheckCircle size={15} />
          {t('db.alles_gepflegt', 'Ihr Profil ist vollständig. Sie können Mandate ansehen, Vereinbarungen unterzeichnen und werden bei passenden Mandaten vorgeschlagen.')}
          <Link to="/suchprofile" style={{ marginLeft: 'auto', color: 'var(--f-gut)', fontWeight: 700, textDecoration: 'none', fontSize: '0.8rem' }}>
            {t('db.zu_suchauftraegen', 'Suchaufträge')} →
          </Link>
        </div>
      )}

      {/* KPIs: prozessorientiert, aus den eigenen Deals abgeleitet */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '1rem', marginBottom: '2rem' }}>
        {[
          { label: 'Aktive Deals', value: myDeals.length, icon: FileText, color: C.navy },
          { label: 'Unterlagen freigegeben', value: myDeals.filter(d => d.unlocked.expose || d.unlocked.documents).length, icon: CheckCircle, color: 'var(--f-gut)' },
          { label: 'Datenraum offen', value: myDeals.filter(d => d.unlocked.dataroom).length, icon: Lock, color: 'var(--f-primaer)' },
        ].map(({ label, value, icon: Icon, color }) => (
          <div key={label} style={{ background: 'var(--f-papier)', borderRadius: 12, padding: '1.25rem', boxShadow: '0 2px 8px rgba(0,0,0,0.06)', border: '1px solid var(--f-weich)', display: 'flex', alignItems: 'center', gap: '1rem' }}>
            <div style={{ width: 44, height: 44, background: `${color}15`, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Icon size={20} color={color} />
            </div>
            <div>
              <div style={{ fontSize: '1.6rem', fontWeight: 700, color: C.navy }}>{value}</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--f-leise)' }}>{label}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Meine Deals: je Deal eine Prozesskarte mit Stufe, Freigaben und nächstem Schritt */}
      <div style={{ marginBottom: '1.75rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.9rem' }}>
          <h2 style={{ fontWeight: 700, color: C.navy, fontSize: '1.05rem' }}>Meine Deals</h2>
          <Link to="/projekte" style={{ fontSize: '0.82rem', color: C.navy, fontWeight: 600, textDecoration: 'none' }}>Weitere Unternehmen entdecken →</Link>
        </div>

        {myDeals.length === 0 ? (
          <div style={{ background: 'var(--f-papier)', border: '1px solid var(--f-weich)', borderRadius: 12, padding: '2.5rem', textAlign: 'center' }}>
            <FileText size={34} color="var(--f-linie-stark)" style={{ marginBottom: '0.8rem' }} />
            <div style={{ fontWeight: 700, color: C.navy, marginBottom: '0.3rem' }}>{t('db.kein_deal', 'Noch kein Deal begonnen')}</div>
            <p style={{ color: 'var(--f-leise)', fontSize: '0.86rem', marginBottom: '1.1rem', lineHeight: 1.6 }}>
              Sobald Sie bei einem Unternehmen Interesse bekunden, erscheint es hier mit Ihrem Prozessstand und den für Sie freigegebenen Unterlagen.
            </p>
            <Link to="/projekte" style={{ background: C.navy, color: 'var(--f-papier)', padding: '0.6rem 1.4rem', borderRadius: 8, textDecoration: 'none', fontWeight: 700, fontSize: '0.85rem' }}>
              Marktplatz ansehen
            </Link>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: '1rem' }}>
            {myDeals.map(d => <DealCard key={d.id} d={d} />)}
          </div>
        )}
      </div>

      {/* Profile hint */}
      <div style={{ background: `${C.navy}08`, border: `1px solid ${C.navy}20`, borderRadius: 12, padding: '1.25rem 1.5rem', marginTop: '1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <User size={18} color={C.navy} />
          <div>
            <div style={{ fontWeight: 600, color: C.navy, fontSize: '0.9rem' }}>{t('db.kaeuferprofil', 'Käuferprofil vervollständigen')}</div>
            <div style={{ fontSize: '0.8rem', color: 'var(--f-leise)' }}>{t('db.kaeuferprofil_text', 'Definieren Sie Ihre Suchkriterien für automatisches Matching')}</div>
          </div>
        </div>
        <Link to="/profil" style={{ background: C.navy, color: 'var(--f-papier)', padding: '0.55rem 1.25rem', borderRadius: 7, textDecoration: 'none', fontWeight: 600, fontSize: '0.825rem' }}>
          Profil bearbeiten
        </Link>
      </div>
    </div>
  );
}
