import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import {
  BarChart3, Users, FileText, CheckCircle, Plus, Eye, X, Building2,
  Edit2, Activity, Send, Download, Upload, Trash2, Lock, Globe, Shield,
  ClipboardList, ChevronLeft, ChevronRight, Mail,
} from 'lucide-react';
import GroupedSelect from '../components/GroupedSelect';
import { NACE_INDUSTRIES, BUNDESLAENDER, DEAL_TYPES_MA, DEAL_TYPES_FUNDRAISING, FUNDRAISING_STAGES, REVENUE_CLASSES } from '../constants/projectOptions';
import DealCrmModal, { DEAL_STATUS_LABELS, DEAL_TRANSITIONS } from '../components/DealCrmModal';
import ContactDrawer from '../components/ContactDrawer';
import DocumentGrantsModal from '../components/DocumentGrantsModal';
import KontaktFreigabeModal from '../components/KontaktFreigabeModal';
import TemplateAdmin from '../components/TemplateAdmin';
import TaskBoard from '../components/TaskBoard';
import MailOutbox from '../components/MailOutbox';
import RoleMatrix from '../components/RoleMatrix';
import QaErfassen from '../components/QaErfassen';
import { fuerLeiste, versteckte, alleSchluessel, beschriftungen, titelZu, bereichZu, istVersteckt } from './admin/bereiche.mjs';

// Auswahllisten je Formularfeld (statt Freitext), abhängig vom Mandatstyp
const fieldOptions = (key, mandateType) => {
  if (key === 'industry') return NACE_INDUSTRIES;
  if (key === 'region') return BUNDESLAENDER;
  if (key === 'deal_type') return mandateType === 'fundraising' ? DEAL_TYPES_FUNDRAISING : DEAL_TYPES_MA;
  if (key === 'stage') return FUNDRAISING_STAGES;
  return null;
};

const C = {
  navy:   '#111820',
  accent: '#1D4E89',
  steel:  '#8AB4D4',
  bg:     '#F8FAFC',
  card:   '#FFFFFF',
  border: '#E2E8F0',
  text:   '#0F172A',
  muted:  '#64748B',
};

const KPICard = ({ label, value, sub, icon: Icon, color = C.navy, onClick }) => (
  <div onClick={onClick} style={{ background: C.card, borderRadius: 6, padding: '1.4rem', border: `1px solid ${C.border}`, cursor: onClick ? 'pointer' : 'default', transition: 'box-shadow 0.15s' }}
    onMouseEnter={onClick ? (e) => { e.currentTarget.style.boxShadow = '0 4px 14px rgba(13,27,54,0.10)'; } : undefined}
    onMouseLeave={onClick ? (e) => { e.currentTarget.style.boxShadow = 'none'; } : undefined}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
      <div>
        <div style={{ fontSize: '2rem', fontWeight: 700, color }}>{value}</div>
        <div style={{ fontSize: '0.82rem', color: C.muted, marginTop: '0.15rem' }}>{label}</div>
        {sub && <div style={{ fontSize: '0.72rem', color: '#aaa', marginTop: '0.1rem' }}>{sub}</div>}
      </div>
      <div style={{ width: 40, height: 40, background: `${color}12`, borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Icon size={18} color={color} />
      </div>
    </div>
  </div>
);

// Sprint 16: leichtgewichtige Inline-SVG-Sparkline (keine Chart-Abhängigkeit)
const Sparkline = ({ data = [], color = C.accent, w = 240, h = 40 }) => {
  const vals = data.map(d => d.v);
  const max = Math.max(1, ...vals);
  const n = vals.length;
  if (!n) return <svg width={w} height={h} />;
  const step = n > 1 ? w / (n - 1) : w;
  const pts = vals.map((v, i) => `${(i * step).toFixed(1)},${(h - (v / max) * (h - 4) - 2).toFixed(1)}`);
  const area = `0,${h} ${pts.join(' ')} ${w},${h}`;
  return (
    <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={{ display: 'block' }}>
      <polygon points={area} fill={`${color}18`} />
      <polyline points={pts.join(' ')} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
};

const sum = (arr = []) => arr.reduce((a, b) => a + (b.v || 0), 0);

const statusMap = {
  requested: { label: 'Angefordert', color: '#f59e0b', bg: '#fef3c7' },
  sent:      { label: 'Versendet',   color: '#3b82f6', bg: '#dbeafe' },
  signed:    { label: 'Unterschrieben', color: '#8b5cf6', bg: '#ede9fe' },
  approved:  { label: 'Freigegeben', color: '#10b981', bg: '#d1fae5' },
  rejected:  { label: 'Abgelehnt',   color: '#ef4444', bg: '#fee2e2' },
};

// Audit-Trail Action Badge
const auditActionStyle = (action) => {
  if (!action) return { bg: '#f1f5f9', color: '#334155' };
  const a = action.toUpperCase();
  if (a.includes('UPLOAD') || a.includes('CREATE')) return { bg: '#dbeafe', color: '#1e40af' };
  if (a.includes('DOWNLOAD')) return { bg: '#dcfce7', color: '#166534' };
  if (a.includes('DELETE')) return { bg: '#fee2e2', color: '#991b1b' };
  if (a.includes('APPROVED') || a.includes('APPROVE')) return { bg: '#d1fae5', color: '#065f46' };
  if (a.includes('REJECTED') || a.includes('REJECT')) return { bg: '#fee2e2', color: '#991b1b' };
  if (a.includes('SIGNED') || a.includes('SIGN')) return { bg: '#ede9fe', color: '#5b21b6' };
  if (a.includes('UPDATE')) return { bg: '#fef3c7', color: '#92400e' };
  return { bg: '#f1f5f9', color: '#334155' };
};

const INPUT_STYLE = {
  width: '100%', padding: '0.6rem 0.8rem',
  border: `1px solid ${C.border}`, borderRadius: 6,
  fontSize: '0.875rem', outline: 'none', boxSizing: 'border-box',
  background: '#fff',
};

// Für den Reiter „Berichte" (v0.418).
const CARD = {
  background: '#fff', border: `1px solid ${C.border}`, borderRadius: 10,
  padding: '1.25rem',
};
const BTN = {
  background: C.navy, color: '#fff', border: 'none', borderRadius: 8,
  padding: '0.55rem 1.1rem', fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer',
};
const TH = { padding: '0.4rem 0.5rem', fontWeight: 700 };
const TD = { padding: '0.4rem 0.5rem', verticalAlign: 'top' };

// ── Konten und Kontakte abgleichen (v0.403) ─────────────────────────────────
// Findet Interessenten, die in einem Mandat stehen, aber kein verknüpftes
// Plattform-Konto haben. Ohne diese Verknüpfung bleibt der Datenraum zu, auch
// wenn NDA und Funnel längst grün aussehen. Das war beim ersten Fall nicht zu
// erkennen, deshalb steht die Prüfung jetzt direkt über den NDA-Anfragen.
function KontoAbgleich({ C, show }) {
  const [daten, setDaten] = useState(null);
  const [laden, setLaden] = useState(false);
  const [offen, setOffen] = useState(false);

  async function pruefen() {
    setLaden(true);
    try { setDaten(await api.get('/crm/konto-abgleich')); setOffen(true); }
    catch (e) { show('Prüfung fehlgeschlagen: ' + e.message, 'error'); }
    setLaden(false);
  }

  async function verknuepfen(kontaktId, kontoId, name) {
    if (!window.confirm(`Konto „${name}" mit diesem Kontakt verknüpfen?\n\nDanach lässt sich der Datenraum für diese Person freigeben. Die Verknüpfung können Sie in der Kontaktakte wieder lösen.`)) return;
    try {
      await api.put(`/crm/contacts/${kontaktId}/account`, { user_id: kontoId });
      show('Konto verknüpft');
      await pruefen();
    } catch (e) { show('Fehler: ' + e.message, 'error'); }
  }

  const faelle = (daten && daten.faelle) || [];

  return (
    <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: '0.9rem 1.1rem', marginBottom: '1rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.8rem', flexWrap: 'wrap' }}>
        <div>
          <strong style={{ color: C.navy, fontSize: '0.92rem' }}>Kommt jeder hinein, der hinein soll?</strong>
          <div style={{ fontSize: '0.78rem', color: C.muted, marginTop: 2, maxWidth: 640 }}>
            Ein unterschriebener NDA öffnet noch keinen Datenraum. Dafür muss der CRM-Kontakt mit einem Plattform-Konto
            verknüpft sein. Das geschieht über die E-Mail-Adresse und bleibt aus, wenn sich jemand mit einer anderen
            Adresse anmeldet, als im CRM steht.
          </div>
        </div>
        <button onClick={pruefen} disabled={laden}
          style={{ background: C.navy, color: '#fff', border: 'none', borderRadius: 7, padding: '0.5rem 1rem', fontSize: '0.82rem', fontWeight: 700, cursor: laden ? 'default' : 'pointer' }}>
          {laden ? 'Wird geprüft…' : 'Bestand prüfen'}
        </button>
      </div>

      {offen && daten && (
        <div style={{ marginTop: '0.8rem' }}>
          {faelle.length === 0 ? (
            <div style={{ background: '#ECFDF5', border: '1px solid #a7f3d0', color: '#065f46', borderRadius: 7, padding: '0.6rem 0.8rem', fontSize: '0.82rem' }}>
              Keine offenen Fälle. {daten.geprueft} Kontakte ohne Konto geprüft, zu keinem davon gibt es ein passendes Konto.
              Wer kein Konto hat, muss zur Plattform eingeladen werden.
            </div>
          ) : (
            <>
              <div style={{ fontSize: '0.8rem', color: '#92400e', marginBottom: 6 }}>
                {faelle.length} {faelle.length === 1 ? 'Kontakt' : 'Kontakte'} ohne Verknüpfung, zu denen es ein passendes Konto gibt.
                Prüfen Sie jeden Vorschlag, bevor Sie ihn übernehmen.
              </div>
              {faelle.map((f) => (
                <div key={f.kontakt_id} style={{ border: `1px solid ${C.border}`, borderRadius: 7, padding: '0.6rem 0.8rem', marginBottom: '0.5rem' }}>
                  <div style={{ fontSize: '0.85rem', fontWeight: 700, color: C.navy }}>
                    {f.name} <span style={{ fontWeight: 400, color: C.muted }}>· {f.mandat} · Stufe {f.funnel_stage}</span>
                  </div>
                  <div style={{ fontSize: '0.74rem', color: C.muted, marginBottom: 6 }}>
                    {f.email || 'keine E-Mail am Kontakt'}{f.company ? ` · ${f.company}` : ''}
                  </div>
                  {f.kandidaten.map((k) => (
                    <div key={k.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem', flexWrap: 'wrap', background: '#F8FAFC', borderRadius: 6, padding: '0.45rem 0.6rem', marginTop: 4 }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '0.8rem', color: C.navy }}>
                          <strong>{k.name || k.email}</strong> · {k.email}
                          <span style={{ marginLeft: 8, background: k.punkte >= 85 ? '#dcfce7' : '#fef3c7', color: k.punkte >= 85 ? '#166534' : '#92400e', borderRadius: 20, padding: '1px 8px', fontSize: '0.68rem', fontWeight: 700 }}>
                            {k.punkte >= 85 ? 'sehr wahrscheinlich' : 'zu prüfen'}
                          </span>
                        </div>
                        <div style={{ fontSize: '0.72rem', color: C.muted }}>{k.gruende.join(' · ')}</div>
                      </div>
                      <button onClick={() => verknuepfen(f.kontakt_id, k.id, k.name || k.email)}
                        style={{ background: '#065f46', color: '#fff', border: 'none', borderRadius: 6, padding: '0.35rem 0.8rem', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                        Verknüpfen
                      </button>
                    </div>
                  ))}
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}

export default function Admin() {
  const { startBirdview, user } = useAuth();
  const navigate = useNavigate();
  const [stats, setStats] = useState(null);
  const [signupSources, setSignupSources] = useState([]);
  const [projects, setProjects] = useState([]);
  const [reviewQueue, setReviewQueue] = useState([]);
  const [ndas, setNdas] = useState([]);
  const [users, setUsers] = useState([]);
  const [activity, setActivity] = useState([]);
  // CRM-Kontakte im Dashboard (360°-Ansicht: Stammdaten, Mandate, Aktivitäten)
  const [crmContacts, setCrmContacts] = useState([]);
  const [editDoc, setEditDoc] = useState(null);   // Dokument, dessen Bezeichnung gerade bearbeitet wird
  const [roleList, setRoleList] = useState([]);   // Rollen aus der Rollen-Tabelle (für das Dropdown)
  const [questions, setQuestions] = useState([]);
  const [qaErfassenOffen, setQaErfassenOffen] = useState(false);
  const [answers, setAnswers] = useState({});
  const [qaOpts, setQaOpts] = useState({});   // je Frage: { notify, is_public }
  const [contactSearch, setContactSearch] = useState('');
  const [drawerContact, setDrawerContact] = useState(null);
  // v0.530: Der Reiter steht in der Adresse. Damit lässt sich eine Ansicht
  // verlinken, sie überlebt das Neuladen, und die versteckten Ansichten
  // bleiben erreichbar, auch wenn sie nicht in der Leiste stehen.
  const [activeTab, setActiveTab] = useState(() => {
    const ausAdresse = new URLSearchParams(window.location.search).get('tab');
    return ausAdresse && alleSchluessel().includes(ausAdresse) ? ausAdresse : 'overview';
  });
  const [weitereOffen, setWeitereOffen] = useState(false);
  // v0.503: Auswertung, welche Reiter benutzt werden.
  const [nutzung, setNutzung] = useState(null);
  // v0.506: Wer hat Zugang, ohne dass ein Nachweis vorliegt?
  const [ohneNachweis, setOhneNachweis] = useState(null);
  const ladeOhneNachweis = async () => {
    try { setOhneNachweis(await api.get('/admin/berichte/zugang-ohne-nachweis')); }
    catch (e) { setBerichtMsg('Der Bericht konnte nicht erstellt werden: ' + e.message); }
  };
  // v0.513: Sammelbearbeitung im Lueckenbericht. Gesetzt wird nur, was leer ist;
  // das sichert der Server, nicht die Oberflaeche.
  const [stapel, setStapel] = useState({ kontakt: [], firma: [] });
  const [stapelFeld, setStapelFeld] = useState({ kontakt: 'buyer_type', firma: 'region' });
  const [stapelWert, setStapelWert] = useState({ kontakt: '', firma: '' });
  const STAPEL_FELDER = {
    kontakt: { buyer_type: 'Art des Interessenten', city: 'Ort', country: 'Land', responsibility: 'Funktion im Unternehmen' },
    firma: { sektor: 'Sektor', region: 'Region', revenue_band: 'Umsatzgrößenordnung', city: 'Ort', country: 'Land' },
  };
  const stapelUm = (art, id) => setStapel((s) => ({
    ...s, [art]: s[art].includes(id) ? s[art].filter((x) => x !== id) : [...s[art], id],
  }));
  const stapelSetzen = async (art) => {
    const ids = stapel[art];
    if (!ids.length) return setBerichtMsg('Es ist keine Zeile ausgewählt.');
    try {
      const r = await api.post('/admin/berichte/datenluecken/stapel',
        { art, feld: stapelFeld[art], wert: stapelWert[art], ids });
      setBerichtMsg(`${r.gesetzt} Zeile(n) gesetzt.${r.hinweis ? ' ' + r.hinweis : ''}`);
      setStapel((s) => ({ ...s, [art]: [] }));
      setStapelWert((w) => ({ ...w, [art]: '' }));
      await ladeLuecken(lueckenSuche);
    } catch (e) { setBerichtMsg('Fehler: ' + e.message); }
  };

  const stapelLeiste = (art) => (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginTop: 8, paddingTop: 8, borderTop: '1px solid #e2e8f0' }}>
      <span style={{ fontSize: '0.74rem', color: '#777' }}>{stapel[art].length} ausgewählt</span>
      <select value={stapelFeld[art]} onChange={(e) => setStapelFeld((f) => ({ ...f, [art]: e.target.value }))}
        style={{ border: '1px solid #ddd', borderRadius: 6, padding: '0.25rem 0.4rem', fontSize: '0.74rem' }}>
        {Object.entries(STAPEL_FELDER[art]).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
      <input value={stapelWert[art]} onChange={(e) => setStapelWert((w) => ({ ...w, [art]: e.target.value }))}
        placeholder="Wert" style={{ border: '1px solid #ddd', borderRadius: 6, padding: '0.25rem 0.4rem', fontSize: '0.74rem', width: 130 }} />
      <button onClick={() => stapelSetzen(art)} disabled={!stapel[art].length || !stapelWert[art].trim()}
        style={{ background: stapel[art].length && stapelWert[art].trim() ? '#065f46' : '#cbd5e1', color: '#fff', border: 'none', borderRadius: 6, padding: '0.25rem 0.7rem', fontSize: '0.74rem', fontWeight: 700, cursor: stapel[art].length ? 'pointer' : 'default' }}>
        Setzen
      </button>
      <span style={{ fontSize: '0.7rem', color: '#999' }}>Nur leere Felder</span>
    </div>
  );

  // v0.513: Die beiden Handlungen, die sich aus dem Bericht heraus erledigen lassen.
  // Das Hochlegen der Urkunde braucht die Kontaktakte und führt deshalb dorthin.
  const nachweisHandeln = async (p, was) => {
    const wer = p.name || p.email;
    if (was === 'entziehen' && !window.confirm(
      `Datenraum-Zugang für ${wer} entziehen?\n\nDer Zugriff endet sofort. Bereits `
      + 'heruntergeladene Unterlagen bleiben davon unberührt.')) return;
    try {
      if (was === 'anfordern') {
        const r = await api.post('/admin/berichte/zugang-ohne-nachweis/anfordern',
          { project_id: p.project_id, user_id: p.user_id });
        setBerichtMsg(`Aufforderung an ${wer} versendet${r && r.neu ? ', Vorgang neu angelegt' : ''}.`);
      } else {
        await api.post(`/admin/projects/${p.project_id}/interests/${p.user_id}/revoke-dataroom`, {});
        setBerichtMsg(`Zugang für ${wer} entzogen.`);
      }
      await ladeOhneNachweis();
    } catch (e) { setBerichtMsg('Fehler: ' + e.message); }
  };
  // v0.514: Was hängt, über alle Mandate, nach Dauer sortiert. Die Schwelle ist
  // einstellbar, weil 21 Tage für ein Erstgespräch viel und für eine Due
  // Diligence wenig sind.
  const [haengt, setHaengt] = useState(null);
  const [haengtTage, setHaengtTage] = useState(21);
  const ladeHaengt = async (tage = haengtTage) => {
    try { setHaengt(await api.get(`/admin/berichte/was-haengt?tage=${tage}`)); }
    catch (e) { setBerichtMsg('Der Bericht konnte nicht erstellt werden: ' + e.message); }
  };

  // ── Was jemand getan hat (v0.524) ─────────────────────────────────────────
  //
  // Anlass, wörtlich: „wo überall der User geklickt hat, welche Dokumente er
  // angesehen oder heruntergeladen hat. Das möchte ich für alle haben."
  const [spurListe, setSpurListe] = useState(null);
  const [spur, setSpur] = useState(null);

  const ladeSpurListe = async () => {
    try { setSpurListe((await api.get('/admin/spur')).nutzer || []); }
    catch (e) { setBerichtMsg('Die Liste liess sich nicht laden: ' + e.message); }
  };
  const ladeSpur = async (id) => {
    try { setSpur(await api.get(`/admin/spur/${id}`)); }
    catch (e) { setBerichtMsg('Die Spur liess sich nicht laden: ' + e.message); }
  };

  // ── Einsichtsbericht (v0.518) ─────────────────────────────────────────────
  //
  // Die Frage, die der Datenraum bisher nicht beantwortet hat: Wer hat Zugang
  // bekommen und nie hineingesehen. Bei FARADAY sind das von 39 Unterzeichnern
  // eine Zahl, die bis jetzt niemand kannte.
  const [einsicht, setEinsicht] = useState(null);
  const [bereiche, setBereiche] = useState({});

  const ladeEinsicht = async () => {
    try { setEinsicht(await api.get('/admin/berichte/einsicht')); }
    catch (e) { setBerichtMsg('Der Einsichtsbericht liess sich nicht erstellen: ' + e.message); }
  };

  const ladeBereiche = async (p) => {
    const k = `${p.project_id}:${p.user_id}`;
    if (bereiche[k]) return setBereiche((s) => ({ ...s, [k]: null }));
    try {
      const r = await api.get(`/admin/berichte/einsicht/${p.project_id}/${p.user_id}/bereiche`);
      setBereiche((s) => ({ ...s, [k]: r.bereiche || [] }));
    } catch (e) { setBerichtMsg('Fehler: ' + e.message); }
  };

  // ── Zustellung der Vertragsexemplare (v0.527) ─────────────────────────────
  //
  // Anlass: Bei einer unterzeichneten Vereinbarung stand die Benachrichtigung
  // im Mailprotokoll als nicht zugestellt. Wirksam ist die Vereinbarung auch
  // ohne die Mail, aber ein Exemplar in der Hand des Unterzeichners ist mehr
  // wert als eines, das nur in der Plattform liegt.
  const [zustellung, setZustellung] = useState(null);
  const [zustelltLaeuft, setZustelltLaeuft] = useState(null);

  const ladeZustellung = async () => {
    try { setZustellung(await api.get('/admin/berichte/zustellung')); }
    catch (e) { setBerichtMsg('Der Zustellbericht liess sich nicht erstellen: ' + e.message); }
  };

  // Keine eigene Strecke: zugestellt wird über dieselbe Route wie beim
  // einzelnen Nachsenden aus dem Kontakt heraus (v0.492).
  const erneutZustellen = async (z) => {
    setZustelltLaeuft(z.nda_id);
    try {
      await api.post(`/ndas/${z.project_id}/erneut-senden`, { user_id: z.user_id, ziel: 'beide' });
      setBerichtMsg(`Das Exemplar ist erneut an ${z.email} unterwegs.`);
      await ladeZustellung();
    } catch (e) { setBerichtMsg('Die Zustellung ist gescheitert: ' + e.message); }
    finally { setZustelltLaeuft(null); }
  };

  // ── Nachfassen (v0.517) ───────────────────────────────────────────────────
  //
  // Anlass, wörtlich: „Die Kontakte sollten angeschrieben werden." Der Entwurf
  // kommt vom Server und passt zur Stufe; versendet wird über dieselbe Strecke
  // wie jede andere Nachricht im CRM, damit Einwilligung, Thread und Historie
  // nur an einer Stelle geregelt sind.
  const [entwurf, setEntwurf] = useState(null);
  const [entwurfBusy, setEntwurfBusy] = useState(false);

  const entwurfHolen = async (p) => {
    setBerichtMsg('');
    if (!p.contact_id) return setBerichtMsg('Zu diesem Vorgang gibt es keinen Kontakt im Bestand.');
    try {
      setEntwurf(await api.get(`/admin/berichte/was-haengt/entwurf?project_id=${p.project_id}&contact_id=${p.contact_id}`));
    } catch (e) { setBerichtMsg('Der Entwurf liess sich nicht erstellen: ' + e.message); }
  };

  const entwurfSenden = async () => {
    if (!entwurf || !entwurf.erlaubt) return;
    setEntwurfBusy(true);
    try {
      await api.post(`/crm/contacts/${entwurf.contact_id}/send-message`, {
        subject: entwurf.betreff, body: entwurf.text, project_id: entwurf.project_id,
      });
      setBerichtMsg(`Nachricht an ${entwurf.name || entwurf.email} versendet.`);
      setEntwurf(null);
      await ladeHaengt();
    } catch (e) { setBerichtMsg('Fehler: ' + e.message); }
    finally { setEntwurfBusy(false); }
  };

  // v0.516: Je Fundstelle im Namensbericht die Ersetzung und, sobald erledigt,
  // was damit geschehen ist. Beides nur für diese Sitzung: Nach dem nächsten
  // Lauf des Berichts steht die Wahrheit wieder in den Daten.
  const [ersatz, setErsatz] = useState({});
  const [erledigt, setErledigt] = useState({});
  const [schwaerzungen, setSchwaerzungen] = useState(null);

  // v0.509: Wo fehlen Angaben, und wen kann man danach fragen?
  const [luecken, setLuecken] = useState(null);
  const [lueckenSuche, setLueckenSuche] = useState('');
  const ladeLuecken = async (suche = '') => {
    // Der Pfad steht als Zeichenkette da, damit die Routenprüfung ihn liest.
    const frage = suche ? `?suche=${encodeURIComponent(suche)}` : '';
    try { setLuecken(await api.get('/admin/berichte/datenluecken' + frage)); }
    catch (e) { setBerichtMsg('Der Bericht konnte nicht erstellt werden: ' + e.message); }
  };
  const [loading, setLoading] = useState(true);
  // Sprint 16: Analytics-Cockpit
  const [analytics, setAnalytics] = useState(null);
  const [range, setRange] = useState('30d');

  // Audit-Trail state
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditPage, setAuditPage] = useState(1);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditPages, setAuditPages] = useState(1);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditActionFilter, setAuditActionFilter] = useState('');

  // New project modal
  const [showNewProject, setShowNewProject] = useState(false);
  const emptyProject = {
    codename: '', industry: '', region: '', revenue_band: '', ebitda_band: '',
    deal_type: '', short_description: '', status: 'draft', mandate_type: 'ma',
    stage: '', investment_needed: '', equity_stake: '', post_money_valuation: '',
    tam_band: '', sector_emoji: '', location_city: '',
  };
  const [newProject, setNewProject] = useState(emptyProject);
  const [saving, setSaving] = useState(false);

  // Edit project modal
  const [editProject, setEditProject] = useState(null);
  const [kontaktProjekt, setKontaktProjekt] = useState(null);
  const [editSaving, setEditSaving] = useState(false);
  // Pflegerechte (project_members) im Bearbeiten-Dialog
  const [editMembers, setEditMembers] = useState([]);
  const [newMemberId, setNewMemberId] = useState('');
  const [memberMsg, setMemberMsg] = useState('');
  // Nachfolge-Interessierte (Admin-Reiter)
  const [succList, setSuccList] = useState([]);
  const [succFilter, setSuccFilter] = useState({ umsatz: '', szenario: '', q: '' });

  // Nutzerverwaltung: Suche + Detail-Modal (Pitchbook-Ansicht)
  const [userSearch, setUserSearch] = useState('');
  const [userDetail, setUserDetail] = useState(null);

  // Sprint 4: Deal-CRM (Kanban-Pipeline)
  const [dealCrm, setDealCrm] = useState(null);
  // Sprint 6: Bewertungs-Leads
  const [valLeads, setValLeads] = useState([]);
  // Sprint 6.1: Multiples-Pflege (Branche × Größenklasse)
  const [valMultiples, setValMultiples] = useState([]);
  const [multEdits, setMultEdits] = useState({});   // { id: { feld: wert } }
  const [multSaving, setMultSaving] = useState(null); // id, das gerade speichert
  const [multMsg, setMultMsg] = useState('');
  // Changelog + Feedback (Community)
  const [changelog, setChangelog] = useState([]);
  const [clForm, setClForm] = useState({ version: '', title: '', items: '' });
  const [clMsg, setClMsg] = useState('');
  const [feedbackList, setFeedbackList] = useState([]);
  // Sprint 7: Ausführliche Bewertungen (Review)
  const [detVals, setDetVals] = useState([]);
  const [detOpen, setDetOpen] = useState(null);       // aufgeklappte Bewertung (Detail)
  const [detReview, setDetReview] = useState({});     // { comment, project_id }
  const [detMsg, setDetMsg] = useState('');
  // Berichte (v0.418): früher nur als Kommandozeilenskript erreichbar.
  const [suchbericht, setSuchbericht] = useState(null);
  const [drMandat, setDrMandat] = useState('');
  const [drPlan, setDrPlan] = useState(null);
  const [berichtMsg, setBerichtMsg] = useState('');
  const [berichtLaeuft, setBerichtLaeuft] = useState(false);
  const [fehlerliste, setFehlerliste] = useState(null);
  const [namen, setNamen] = useState(null);
  // Drag & Drop der Pipeline-Karten
  const [dragDeal, setDragDeal] = useState(null);       // { id, deal_status }
  const [dragOverCol, setDragOverCol] = useState(null); // Ziel-Spalte (Hover)

  async function moveDeal(project, toStatus) {
    const from = project.deal_status || 'teaser_live';
    if (from === toStatus) return;
    if (!(DEAL_TRANSITIONS[from] || []).includes(toStatus)) {
      showMsg(`Übergang ${DEAL_STATUS_LABELS[from]} → ${DEAL_STATUS_LABELS[toStatus]} ist nicht erlaubt`, 'error');
      return;
    }
    try {
      await api.put(`/admin/projects/${project.id}/deal-status`, { deal_status: toStatus });
      showMsg(`${project.codename}: ${DEAL_STATUS_LABELS[toStatus]}`);
      loadAll();
    } catch (e) { showMsg(e.message, 'error'); }
  }

  const [msg, setMsg] = useState({ text: '', type: 'success' });

  // ── Demowelt der Teststufe (v0.486) ──────────────────────────────────────
  const [istTeststufe, setIstTeststufe] = useState(false);
  const [demoLaeuft, setDemoLaeuft] = useState(false);
  useEffect(() => {
    fetch('/api/stufe').then((r) => (r.ok ? r.json() : null))
      .then((d) => setIstTeststufe(!!(d && d.data && d.data.ist_teststufe)))
      .catch(() => setIstTeststufe(false));
  }, []);
  async function demoweltAufsetzen() {
    if (!window.confirm('Demowelt zurücksetzen?\n\nAlle Mandate mit dem Vorsatz DEMO_ und alle Konten auf '
      + '@demo.capitalmatch.invalid werden gelöscht und neu angelegt. Alles andere bleibt unberührt.')) return;
    setDemoLaeuft(true);
    try {
      const d = await api.post('/admin/teststufe/demowelt', { zuruecksetzen: true });
      showMsg(`Demowelt steht: ${(d.mandate || []).map((m) => m.codename).join(', ')}. `
        + `Kennwort der Demokonten: ${d.kennwort}`);
      loadAll();
    } catch (e) { showMsg(e.message, 'error'); }
    finally { setDemoLaeuft(false); }
  }

  async function openUserDetail(id) {
    try {
      const d = await api.get(`/admin/users/${id}`);
      setUserDetail(d);
    } catch (e) { showMsg(e.message, 'error'); }
  }

  // Birdview: Plattform aus Sicht eines Nutzers ansehen (schreibgeschützt, protokolliert)
  async function birdview(u) {
    const name = `${u.first_name} ${u.last_name}`.trim();
    if (!window.confirm(
      `Plattform als „${name}" (${u.email}) ansehen?\n\n` +
      `• Die Ansicht ist SCHREIBGESCHÜTZT, Sie können nichts verändern.\n` +
      `• Admin- und CRM-Bereich sind währenddessen gesperrt.\n` +
      `• Der Vorgang wird revisionssicher protokolliert.\n\n` +
      `Sie können jederzeit über das Banner oben zurückkehren.`)) return;
    try { await startBirdview(u.id); }
    catch (e) { showMsg(e.message, 'error'); }
  }

  function exportUserAudit(id) {
    const token = localStorage.getItem('phalanx_token');
    fetch(`/api/admin/users/${id}/audit-export`, { headers: { Authorization: `Bearer ${token}` } })
      .then(res => res.ok ? res.blob() : Promise.reject(new Error('Export fehlgeschlagen')))
      .then(blob => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = `AuditTrail_User${id}.csv`; a.click();
        URL.revokeObjectURL(url);
      })
      .catch(e => showMsg(e.message, 'error'));
  }

  // Killswitch: Projekt endgültig löschen (doppelte Bestätigung)
  async function killProject(p) {
    if (!confirm(`Mandat "${p.codename}" ENDGÜLTIG löschen?\n\nAlle Interessenten-Zuordnungen, NDAs (inkl. signierter PDFs), Dokumente, Q&A und Aufgaben dieses Mandats werden unwiderruflich entfernt.`)) return;
    const typed = prompt(`Zur Bestätigung bitte den Codenamen eintippen:\n${p.codename}`);
    if (typed !== p.codename) { showMsg('Abgebrochen, Codename stimmte nicht überein.', 'error'); return; }
    try {
      const r = await api.delete(`/admin/projects/${p.id}`);
      showMsg(r.message || 'Mandat endgültig gelöscht');
      loadAll();
    } catch (e) { showMsg(e.message, 'error'); }
  }

  async function gdprDeleteUser(id, email) {
    if (!confirm(`DSGVO-Löschung für ${email}?\n\nAlle personenbezogenen Daten, Interessen, NDA-Anfragen und signierten NDA-PDFs werden endgültig gelöscht. Vorgänge in den Protokollen werden pseudonymisiert.\n\nDies kann NICHT rückgängig gemacht werden.`)) return;
    try {
      await api.delete(`/admin/users/${id}`);
      showMsg('Nutzer DSGVO-konform gelöscht');
      setUserDetail(null);
      loadAll();
    } catch (e) { showMsg(e.message, 'error'); }
  }

  useEffect(() => { loadAll(); }, []);
  // Herkunft der Kontakte (Plattform-Leads) für die Übersicht
  const [leadSources, setLeadSources] = useState([]);
  const [leadRecent, setLeadRecent] = useState([]);
  useEffect(() => {
    api.get('/crm/leads/sources')
      .then(d => { setLeadSources(d.sources || []); setLeadRecent(d.recent || []); })
      .catch(() => {});
  }, []);
  // Sprint 16: Analytics beim Wechsel des Zeitraums nachladen
  const loadAnalytics = React.useCallback(async (r) => {
    try { setAnalytics(await api.get(`/admin/analytics?range=${r || range}`)); } catch (e) { console.error(e); }
  }, [range]);
  useEffect(() => { loadAnalytics(range); }, [range, loadAnalytics]);

  async function loadAll() {
    try {
      const [s, p, n, u, rq] = await Promise.all([
        api.get('/admin/stats'),
        api.get('/admin/projects'),
        api.get('/admin/ndas'),
        api.get('/admin/users'),
        api.get('/admin/projects/review-queue').catch(() => []),
      ]);
      setStats(s); setProjects(p); setNdas(n); setUsers(u); setReviewQueue(rq || []);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  }

  // Stufe B: eingereichtes Inserat freigeben oder mit Notiz zurückweisen
  async function moderateListing(id, action) {
    let note = null;
    if (action === 'reject') {
      note = window.prompt('Grund der Zurückweisung (wird dem Verkäufer angezeigt):', '');
      if (note === null) return;
    }
    try {
      await api.post(`/admin/projects/${id}/moderate`, { action, note });
      showMsg(action === 'approve' ? 'Inserat freigegeben' : 'Inserat zurückgewiesen');
      loadAll();
    } catch (e) { showMsg('Fehler: ' + e.message, 'error'); }
  }

  // Sprint 16: Kennzahlen als CSV exportieren (Funnel + Mandats-Ranking)
  function exportAnalyticsCSV() {
    if (!analytics) return;
    const rows = [['Bereich', 'Kennzahl', 'Wert']];
    (analytics.funnel || []).forEach(f => rows.push(['Funnel', f.label, f.value]));
    rows.push(['', '', '']);
    rows.push(['Mandat', 'Interessenten / NDAs / signiert / Alter(Tage) / idle(Tage) / Status', '']);
    (analytics.mandates || []).forEach(m => rows.push([m.codename, `${m.interested} / ${m.ndas} / ${m.signed} / ${m.age_days} / ${m.idle_days} / ${m.deal_status}`, '']));
    const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n');
    const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url; a.download = `CapitalMatch_Analytics_${range}_${new Date().toISOString().slice(0, 10)}.csv`; a.click();
    URL.revokeObjectURL(url);
  }

  async function loadActivity() {
    try {
      const data = await api.get('/admin/activity');
      setActivity(data || []);
    } catch (e) { console.error(e); }
  }

  async function loadValLeads() {
    try { setValLeads(await api.get('/admin/valuation-leads') || []); } catch (e) { console.error(e); }
  }

  async function loadValMultiples() {
    try { setValMultiples(await api.get('/admin/valuation-multiples') || []); setMultEdits({}); } catch (e) { console.error(e); }
  }

  async function loadDetVals() {
    try { setDetVals(await api.get('/detailed-valuations') || []); } catch (e) { console.error(e); }
  }
  async function loadChangelog() {
    try { setChangelog(await api.get('/community/changelog') || []); } catch (e) { console.error(e); }
  }
  async function addChangelog() {
    if (!clForm.version || !clForm.title) { setClMsg('Version und Titel erforderlich.'); return; }
    setClMsg('');
    try {
      await api.post('/community/changelog', { version: clForm.version, title: clForm.title, items: clForm.items });
      setClForm({ version: '', title: '', items: '' }); setClMsg('Eintrag hinzugefügt.'); loadChangelog();
    } catch (e) { setClMsg('Fehler: ' + e.message); }
  }
  async function loadFeedback() {
    try { setFeedbackList(await api.get('/community/feedback') || []); } catch (e) { console.error(e); }
  }
  async function setFeedbackStatus(id, status) {
    try { await api.put(`/community/feedback/${id}/status`, { status }); setFeedbackList(l => l.map(f => f.id === id ? { ...f, status } : f)); } catch (e) { console.error(e); }
  }
  async function openDetVal(row) {
    if (detOpen === row.id) { setDetOpen(null); return; }
    setDetMsg('');
    try {
      const d = await api.get(`/detailed-valuations/${row.id}`);
      setDetOpen(row.id);
      setDetReview({ comment: d.reviewer_comment || '', project_id: d.project_id || '', full: d });
    } catch (e) { setDetMsg('Fehler: ' + e.message); }
  }
  async function saveDetReview(rowId, markReviewed) {
    setDetMsg('');
    try {
      await api.put(`/detailed-valuations/${rowId}/review`, {
        reviewer_comment: detReview.comment || null,
        project_id: detReview.project_id === '' ? null : Number(detReview.project_id),
        status: markReviewed ? 'reviewed' : undefined,
      });
      setDetMsg('Review gespeichert.');
      loadDetVals();
      if (markReviewed) setDetOpen(null);
    } catch (e) { setDetMsg('Fehler: ' + e.message); }
  }
  async function downloadDetPdf(rowId) {
    try {
      const res = await fetch(`/api/detailed-valuations/${rowId}/report`, { headers: { Authorization: `Bearer ${localStorage.getItem('phalanx_token')}` } });
      if (!res.ok) throw new Error('Fehler');
      const blob = await res.blob(); const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = `Bewertung_${rowId}.pdf`; a.click(); URL.revokeObjectURL(url);
    } catch (e) { setDetMsg('PDF-Fehler: ' + e.message); }
  }

  const MULT_FIELDS = ['micro_ebit_min', 'micro_ebit_max', 'small_ebit_min', 'small_ebit_max', 'mid_ebit_min', 'mid_ebit_max', 'revenue_multiple_min', 'revenue_multiple_max'];

  function editMult(id, field, value) {
    setMultEdits(s => ({ ...s, [id]: { ...(s[id] || {}), [field]: value } }));
  }

  async function saveMult(row) {
    const changes = multEdits[row.id];
    if (!changes || !Object.keys(changes).length) return;
    setMultSaving(row.id); setMultMsg('');
    try {
      const body = {};
      for (const f of MULT_FIELDS) if (changes[f] !== undefined) body[f] = parseFloat(String(changes[f]).replace(',', '.'));
      await api.put(`/admin/valuation-multiples/${row.id}`, body);
      setMultMsg(`„${row.label}" gespeichert.`);
      await loadValMultiples();
    } catch (e) { setMultMsg('Fehler: ' + e.message); }
    finally { setMultSaving(null); }
  }

  async function loadAuditLogs(page = 1) {
    setAuditLoading(true);
    try {
      const params = new URLSearchParams({ page });
      if (auditActionFilter) params.set('action', auditActionFilter);
      const data = await api.get(`/admin/audit-logs?${params.toString()}`);
      setAuditLogs(data.logs || []);
      setAuditTotal(data.total || 0);
      setAuditPage(data.page || 1);
      setAuditPages(data.pages || 1);
    } catch (e) { console.error(e); }
    finally { setAuditLoading(false); }
  }

  // Nutzer → CRM-Kontakt: 360°-Ansicht öffnen (Kontakt wird bei Bedarf angelegt)
  async function changeRole(u, role) {
    if (role === u.role) return;
    if (!confirm(`Rolle von ${u.first_name} ${u.last_name} ändern?\n\nDie Rechte je Rolle sehen Sie im Tab „Rollen & Rechte".`)) return;
    try { await api.put(`/admin/users/${u.id}/role`, { role }); showMsg('Rolle geändert'); loadAll(); }
    catch (e) { showMsg('Fehler: ' + e.message, 'error'); }
  }

  // ── Ein Klick auf den Namen oeffnet den Kontakt (v0.499) ─────────────────
  //
  // Anlass, woertlich: „Ich kann nicht auf Wiedemeyer tippen und wenn ich ihm
  // im CRM Suche finde ich ihn nicht?"
  //
  // Der Klick lief ins Leere, und zwar an einem Buchstaben: Die Route gibt
  // { id, created } zurueck, gelesen wurde r.contact_id. Das ist undefined,
  // die Schublade bekam nichts zu zeigen, und es sah aus, als sei der Name
  // gar nicht anklickbar. Sichtbar war nichts davon, auch keine Fehlermeldung.
  async function openContactForUser(u) {
    try {
      const r = await api.post(`/crm/contacts/from-user/${u.id}`, {});
      const id = r && (r.id || r.contact_id);
      if (!id) { showMsg('Kontakt konnte nicht geoeffnet werden.', 'error'); return; }
      setDrawerContact(id);
      if (r.created) showMsg('Kontakt aus dem Nutzerkonto angelegt.');
    } catch (e) { showMsg('Fehler: ' + e.message, 'error'); }
  }

  async function deleteFeedback(id) {
    if (!confirm('Feedback-Eintrag löschen?')) return;
    try { await api.delete(`/community/feedback/${id}`); showMsg('Feedback gelöscht'); loadFeedback(); loadAll(); }
    catch (e) { showMsg('Fehler: ' + e.message, 'error'); }
  }

  async function loadQuestions() {
    try { const d = await api.get('/admin/questions'); setQuestions(d.questions || []); }
    catch (e) { showMsg('Fehler: ' + e.message, 'error'); }
  }
  const qaOpt = (id) => qaOpts[id] || { notify: true, is_public: false };
  const setQaOpt = (id, patch) => setQaOpts(o => ({ ...o, [id]: { ...qaOpt(id), ...patch } }));

  async function answerQuestion(id) {
    const answer = (answers[id] || '').trim();
    if (!answer) return;
    const o = qaOpt(id);
    try {
      await api.put(`/admin/questions/${id}/answer`, { answer, notify: o.notify, is_public: o.is_public });
      setAnswers(a => ({ ...a, [id]: '' }));
      showMsg(o.notify ? 'Antwort gespeichert und per E-Mail versendet' : 'Antwort gespeichert');
      loadQuestions(); loadAll();
    } catch (e) { showMsg('Fehler: ' + e.message, 'error'); }
  }

  async function toggleQaPublic(id, isPublic) {
    try {
      await api.put(`/admin/questions/${id}/visibility`, { is_public: isPublic });
      showMsg(isPublic ? 'Frage ist jetzt im Mandat für alle Interessenten sichtbar' : 'Frage wieder privat');
      loadQuestions();
    } catch (e) { showMsg('Fehler: ' + e.message, 'error'); }
  }

  // Kategorie, Verantwortlicher, Stand und interne Notiz pflegen (v0.460).
  async function pflegeQuestion(id, patch) {
    try { await api.put(`/admin/questions/${id}`, patch); loadQuestions(); }
    catch (e) { showMsg('Fehler: ' + e.message, 'error'); }
  }

  async function deleteQuestion(id) {
    if (!confirm('Frage endgültig löschen? Die Antwort wird ebenfalls entfernt.')) return;
    try { await api.delete(`/admin/questions/${id}`); showMsg('Frage gelöscht'); loadQuestions(); loadAll(); }
    catch (e) { showMsg('Fehler: ' + e.message, 'error'); }
  }

  async function loadCrmContacts() {
    try {
      const d = await api.get(`/crm/contacts/search?q=${encodeURIComponent(contactSearch)}`);
      setCrmContacts(d.contacts || []);
    } catch { /* CRM ggf. leer */ }
  }

  // ── Mitzählen, welcher Reiter geöffnet wird (v0.503) ──────────────────────
  //
  // Vorbereitung der Vereinfachung: Einundzwanzig Reiter, und welche fünf
  // täglich gebraucht werden, weiss niemand. Eine Woche zählen ist ehrlicher
  // als raten. Gezählt wird nur der Name des Reiters, nichts vom Inhalt, und
  // ein Fehlschlag stört die Arbeit nicht.
  useEffect(() => {
    if (!activeTab) return;
    api.post('/admin/nutzung', { bereich: activeTab }).catch(() => {});
    // v0.530: Der Reiter wandert in die Adresse, ohne einen Eintrag in der
    // Verlaufsliste zu hinterlassen. Sonst führte der Zurück-Knopf durch alle
    // besuchten Reiter statt aus dem Verwaltungsbereich heraus.
    const u = new URL(window.location.href);
    if (activeTab === 'overview') u.searchParams.delete('tab');
    else u.searchParams.set('tab', activeTab);
    window.history.replaceState({}, '', u);
  }, [activeTab]);

  useEffect(() => {
    if (activeTab === 'activity') loadActivity();
    if (activeTab === 'audit') loadAuditLogs(1);
    if (activeTab === 'leads') loadValLeads();
    if (activeTab === 'multiples') loadValMultiples();
    if (activeTab === 'detvals') loadDetVals();
    if (activeTab === 'berichte' && !suchbericht) ladeSuchbericht();
    if (activeTab === 'berichte' && !nutzung) api.get('/admin/nutzung?tage=30').then(setNutzung).catch(() => {});
    if (activeTab === 'berichte' && !fehlerliste) ladeFehler();
    if (activeTab === 'changelog') loadChangelog();
    if (activeTab === 'feedback') loadFeedback();
    if (activeTab === 'contacts') loadCrmContacts();
    if (activeTab === 'qa') loadQuestions();
    if (activeTab === 'users') {
      api.get('/admin/roles').then(d => setRoleList(d.roles || [])).catch(() => {});
      api.get('/admin/signup-sources').then(d => setSignupSources(d || [])).catch(() => {});
    }
    if (activeTab === 'succession') {
      const p = new URLSearchParams();
      if (succFilter.umsatz) p.set('umsatz', succFilter.umsatz);
      if (succFilter.szenario) p.set('szenario', succFilter.szenario);
      if (succFilter.q) p.set('q', succFilter.q);
      const qs = p.toString();
      api.get('/succession/interested' + (qs ? '?' + qs : '')).then(d => setSuccList(d.list || [])).catch(() => setSuccList([]));
    }
  }, [activeTab]);

  // Suche im Kontakte-Tab (entprellt)
  useEffect(() => {
    if (activeTab !== 'contacts') return;
    const t = setTimeout(loadCrmContacts, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contactSearch]);

  // Nachfolge-Liste neu laden, wenn Filter sich ändern (entprellt)
  useEffect(() => {
    if (activeTab !== 'succession') return;
    const t = setTimeout(() => {
      const p = new URLSearchParams();
      if (succFilter.umsatz) p.set('umsatz', succFilter.umsatz);
      if (succFilter.szenario) p.set('szenario', succFilter.szenario);
      if (succFilter.q) p.set('q', succFilter.q);
      const qs = p.toString();
      api.get('/succession/interested' + (qs ? '?' + qs : '')).then(d => setSuccList(d.list || [])).catch(() => setSuccList([]));
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [succFilter]);

  useEffect(() => {
    if (activeTab === 'audit') loadAuditLogs(auditPage);
  }, [auditPage, auditActionFilter]);

  // Stabil halten (v0.507): Kinder haben show in ihren Effekt-Abhängigkeiten.
  // Eine neue Funktion je Render lud Board, Aufgaben und Kontaktakte bei jedem
  // Tastendruck neu und überschrieb ungespeicherte Eingaben im Drawer.
  const showMsg = useCallback((text, type = 'success') => {
    setMsg({ text, type });
    setTimeout(() => setMsg({ text: '', type: 'success' }), 3500);
  }, []);

  // Freigeben, auf Wunsch gleich mit der offenen Vertraulichkeits-
  // vereinbarung (v0.480). Wer ein Mandat anfragt und sich dabei
  // registriert, brauchte bisher zwei Knoepfe an zwei Stellen.
  async function approveUser(id, mitNda = false) {
    try {
      const r = await api.put(`/admin/users/${id}/approve`, mitNda ? { nda_freigeben: true } : {});
      showMsg((r && r.message) ? `${r.message}` : 'Nutzer freigegeben');
      loadAll();
    } catch (e) { showMsg('Fehler: ' + e.message, 'error'); }
  }

  async function deactivateUser(id) {
    if (!confirm('Nutzer wirklich deaktivieren?')) return;
    try {
      await api.put(`/admin/users/${id}/deactivate`, {});
      showMsg('Nutzer deaktiviert');
      loadAll();
    } catch (e) { showMsg('Fehler: ' + e.message, 'error'); }
  }

  // Veröffentlichen ist der Schritt mit der größten Außenwirkung: das Mandat wird
  // öffentlich sichtbar UND es gehen automatisch Match- und Newsletter-Mails raus.
  // Deshalb eine ausdrückliche Freigabe mit Nennung der Folgen, statt eines Klicks.
  async function publishProject(id) {
    const p = projects.find(x => String(x.id) === String(id)) || {};
    const confidential = p.visibility === 'invite_only';
    const missing = [
      !p.industry && 'Branche',
      !p.region && 'Region',
      !p.short_description && 'Kurzbeschreibung',
    ].filter(Boolean);

    const lines = [
      `Mandat „${p.codename || id}" veröffentlichen?`,
      '',
      confidential
        ? 'Dieses Mandat ist als VERTRAULICH markiert. Es bleibt auch nach der Veröffentlichung nur für eingeladene Personen sichtbar, und es geht kein Matching und kein Newsletter raus.'
        : 'Nach der Freigabe ist das Mandat im Marktplatz sichtbar. Zusätzlich gehen automatisch Benachrichtigungen an Käufer mit passendem Suchprofil sowie an Newsletter-Empfänger raus. Das lässt sich nicht zurücknehmen.',
      '',
      missing.length
        ? `Achtung, es fehlen noch: ${missing.join(', ')}.`
        : 'Pflichtangaben sind vollständig.',
      '',
      'Haben Sie den Teaser auf Anonymität geprüft?',
    ];
    if (!window.confirm(lines.join('\n'))) return;

    // Zweite, bewusste Bestätigung nur dort, wo Mails nach außen gehen
    if (!confidential && !window.confirm(
      'Letzte Kontrolle: Mit „OK" geht das Mandat live und die Benachrichtigungen werden versendet.')) return;

    try {
      await api.put(`/admin/projects/${id}/publish`, {});
      showMsg('Projekt veröffentlicht');
      loadAll();
    } catch (e) { showMsg('Fehler: ' + e.message, 'error'); }
  }

  async function unpublishProject(id) {
    if (!confirm('Projekt zurückziehen (Entwurf)?')) return;
    try {
      await api.put(`/admin/projects/${id}/unpublish`, {});
      showMsg('Projekt zurückgezogen');
      loadAll();
    } catch (e) { showMsg('Fehler: ' + e.message, 'error'); }
  }

  // Startup-Finanzierung: Unterlagen ohne NDA freigeben (Freigabe ersetzt Unterschrift)
  async function grantFundraisingDocs(n) {
    if (!window.confirm(
      `Unterlagen zu „${n.project_codename}" für ${n.user_name} freigeben?\n\n` +
      `Der Investor sieht danach Pitch Deck und Kurzprofil, ohne ein NDA zu unterzeichnen. ` +
      `Der Datenraum bleibt gesperrt und wird separat freigegeben.\n\n` +
      `Bitte nur freigeben, wenn Sie den Investor geprüft haben.`)) return;
    try {
      await api.post(`/admin/projects/${n.project_id}/interests/${n.user_id}/grant-documents`, {});
      showMsg('Unterlagen freigegeben');
      loadAll();
    } catch (e) { showMsg('Fehler: ' + e.message, 'error'); }
  }
  async function revokeFundraisingDocs(n) {
    if (!window.confirm(`Freigabe für ${n.user_name} wieder entziehen?`)) return;
    try {
      await api.post(`/admin/projects/${n.project_id}/interests/${n.user_id}/revoke-documents`, {});
      showMsg('Freigabe entzogen');
      loadAll();
    } catch (e) { showMsg('Fehler: ' + e.message, 'error'); }
  }

  async function approveNDA(id) {
    try {
      await api.put(`/admin/ndas/${id}/approve`, {});
      showMsg('NDA freigegeben');
      loadAll();
    } catch (e) { showMsg('Fehler: ' + e.message, 'error'); }
  }

  async function rejectNDA(id) {
    if (!confirm('NDA wirklich ablehnen?')) return;
    try {
      await api.put(`/admin/ndas/${id}/reject`, {});
      showMsg('NDA abgelehnt');
      loadAll();
    } catch (e) { showMsg('Fehler: ' + e.message, 'error'); }
  }

  async function sendNDA(nda) {
    if (!confirm(`NDA an ${nda.user_name} (${nda.project_codename}) zur Unterschrift senden?\n\nDer Käufer erhält eine E-Mail und kann online (§10) unterzeichnen.`)) return;
    try {
      await api.put(`/ndas/${nda.project_id}/send`, { user_id: nda.user_id });
      showMsg('NDA zur Unterschrift versendet');
      loadAll();
    } catch (e) { showMsg('Fehler: ' + e.message, 'error'); }
  }

  const [korrStand, setKorrStand] = useState(null);
  const [probeMandat, setProbeMandat] = useState('');
  const [probeKontakt, setProbeKontakt] = useState('');
  const [probe, setProbe] = useState(null);
  const [probeLaeuft, setProbeLaeuft] = useState(false);

  async function pruefeKorrespondenz() {
    setProbeLaeuft(true); setProbe(null);
    const p = new URLSearchParams();
    if (probeMandat) p.set('mandat', probeMandat);
    if (probeKontakt) p.set('kontakt', probeKontakt);
    try { setProbe(await api.get(`/admin/phalanx/korrespondenz-probe?${p}`)); }
    catch (e) { setProbe({ fehler: e.message }); }
    setProbeLaeuft(false);
  }

  // ── Phalanx-OS-Anbindung ──────────────────────────────────────────────
  const [phalanx, setPhalanx] = useState(null);
  const [phalanxPing, setPhalanxPing] = useState(null);
  const [phalanxReviews, setPhalanxReviews] = useState([]);
  const [phalanxBusy, setPhalanxBusy] = useState(false);

  async function loadPhalanx() {
    try {
      const [st, rev] = await Promise.all([api.get('/admin/phalanx/status'), api.get('/admin/phalanx/reviews')]);
      // Stand der Korrespondenzanbindung (v0.454). Loest keinen Abruf aus,
      // liest nur, was zuletzt passiert ist.
      api.get('/admin/phalanx/korrespondenz-stand').then(setKorrStand).catch(() => setKorrStand(null));
      setPhalanx(st); setPhalanxReviews(rev || []);
    } catch (e) { showMsg('Fehler: ' + e.message, 'error'); }
  }
  // voll=true ignoriert den Zeitstempel des letzten Laufs und liest den ganzen Pool.
  async function runPhalanxSync(voll = false) {
    setPhalanxBusy(true);
    try { const s = await api.post('/admin/phalanx/sync', { voll }); showMsg(`Sync: gelesen ${s.read}, neu ${s.created}, angereichert ${s.enriched}, mehrdeutig ${s.ambiguous}, Fehler ${s.errors}`); await loadPhalanx(); }
    catch (e) { showMsg('Fehler: ' + e.message, 'error'); }
    finally { setPhalanxBusy(false); }
  }
  async function pingPhalanx() {
    setPhalanxBusy(true);
    try { setPhalanxPing(await api.get('/admin/phalanx/ping')); }
    catch (e) { showMsg('Fehler: ' + e.message, 'error'); }
    finally { setPhalanxBusy(false); }
  }
  async function resolveReview(id) {
    try { await api.post(`/admin/phalanx/reviews/${id}/resolve`, {}); setPhalanxReviews(rs => rs.filter(r => r.id !== id)); }
    catch (e) { showMsg('Fehler: ' + e.message, 'error'); }
  }
  useEffect(() => { if (activeTab === 'phalanx') loadPhalanx(); }, [activeTab]);

  // Interessent für ein Mandat stummschalten (Zugang bleibt, keine Mails mehr).
  async function stummNDA(nda) {
    const an = !nda.notifications_muted;
    const frage = an
      ? `Benachrichtigungen für ${nda.user_name} zum Mandat ${nda.project_codename} abschalten?\n\nDer Zugang bleibt bestehen, es gehen nur keine Hinweise mehr an ihn raus.`
      : `Benachrichtigungen für ${nda.user_name} zum Mandat ${nda.project_codename} wieder einschalten?`;
    if (!confirm(frage)) return;
    try {
      await api.put(`/admin/interests/${nda.project_id}/${nda.user_id}/stumm`, { stumm: an });
      showMsg(an ? 'Benachrichtigungen abgeschaltet' : 'Benachrichtigungen wieder aktiv');
      loadAll();
    } catch (e) { showMsg('Fehler: ' + e.message, 'error'); }
  }

  async function erinnereNDA(nda) {
    if (!confirm(`Erinnerung an ${nda.user_name} (${nda.project_codename}) senden?\n\nDer Käufer bekommt eine E-Mail mit dem Hinweis, dass der NDA noch zur Unterschrift bereitliegt.`)) return;
    try {
      await api.put(`/admin/ndas/${nda.id}/erinnern`, {});
      showMsg('Erinnerung versendet');
      loadAll();
    } catch (e) {
      if (/Heute wurde bereits erinnert/.test(e.message) && confirm(`${e.message}\n\nTrotzdem jetzt senden?`)) {
        try { await api.put(`/admin/ndas/${nda.id}/erinnern`, { force: true }); showMsg('Erinnerung versendet'); loadAll(); }
        catch (e2) { showMsg('Fehler: ' + e2.message, 'error'); }
      } else showMsg('Fehler: ' + e.message, 'error');
    }
  }

  async function requestSignatureNDA(nda) {
    if (!confirm(`Unterschrift für ${nda.user_name} (${nda.project_codename}) nachträglich anfordern?\n\nDer Käufer bekommt eine E-Mail und kann online unterzeichnen. Sein bestehender Zugang bleibt erhalten.`)) return;
    try {
      await api.put(`/admin/ndas/${nda.id}/request-signature`, {});
      showMsg('Unterschrift angefordert');
      loadAll();
    } catch (e) { showMsg('Fehler: ' + e.message, 'error'); }
  }

  async function createProject(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/admin/projects', { ...newProject, highlights: [] });
      showMsg('Projekt erstellt');
      setShowNewProject(false);
      setNewProject(emptyProject);
      loadAll();
    } catch (e) { showMsg('Fehler: ' + e.message, 'error'); }
    finally { setSaving(false); }
  }

  async function saveEditProject(e) {
    e.preventDefault();
    setEditSaving(true);
    try {
      await api.put(`/admin/projects/${editProject.id}`, editProject);
      showMsg('Projekt aktualisiert');
      setEditProject(null);
      loadAll();
    } catch (e) { showMsg('Fehler: ' + e.message, 'error'); }
    finally { setEditSaving(false); }
  }

  // Pflegerechte laden, sobald der Bearbeiten-Dialog ein Projekt öffnet
  useEffect(() => {
    if (!editProject?.id) { setEditMembers([]); setNewMemberId(''); setMemberMsg(''); return; }
    api.get(`/admin/projects/${editProject.id}/members`).then(setEditMembers).catch(() => setEditMembers([]));
  }, [editProject?.id]);

  async function addMember() {
    if (!newMemberId) return;
    setMemberMsg('');
    try {
      await api.post(`/admin/projects/${editProject.id}/members`, { user_id: parseInt(newMemberId) });
      setEditMembers(await api.get(`/admin/projects/${editProject.id}/members`));
      setNewMemberId('');
      setMemberMsg('Zugeordnet, der Nutzer darf dieses Mandat jetzt pflegen.');
    } catch (e) { setMemberMsg('Fehler: ' + e.message); }
  }
  async function removeMember(userId) {
    setMemberMsg('');
    try {
      await api.delete(`/admin/projects/${editProject.id}/members/${userId}`);
      setEditMembers(m => m.filter(x => x.user_id !== userId));
    } catch (e) { setMemberMsg('Fehler: ' + e.message); }
  }

  const setNew = k => e => setNewProject(p => ({ ...p, [k]: e.target.value }));
  const setEdit = k => e => setEditProject(p => ({ ...p, [k]: e.target.value }));

  // Dokument-Upload
  const [uploadProject, setUploadProject] = useState(null);
  const [grantsDoc, setGrantsDoc] = useState(null);
  async function reloadUploadDocs() {
    if (!uploadProject) return;
    try { const docs = await api.get(`/documents/${uploadProject.id}`); setUploadState(s => ({ ...s, existingDocs: docs })); } catch { /* ignore */ }
  }
  const [uploadState, setUploadState] = useState({
    file: null, description: '', access_level: 'nda',
    uploading: false, done: [], error: '',
  });
  const fileInputRef = useRef(null);

  function openUpload(project) {
    setUploadProject(project);
    setUploadState({ file: null, description: '', access_level: 'nda', uploading: false, done: [], error: '' });
  }

  async function doUpload(e) {
    e.preventDefault();
    if (!uploadState.file) return;
    setUploadState(s => ({ ...s, uploading: true, error: '' }));
    try {
      const fd = new FormData();
      fd.append('file', uploadState.file);
      fd.append('description', uploadState.description);
      fd.append('access_level', uploadState.access_level);
      const result = await api.upload(`/documents/${uploadProject.id}`, fd);
      setUploadState(s => ({
        ...s, uploading: false, file: null, description: '',
        done: [...s.done, result.filename],
      }));
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      setUploadState(s => ({ ...s, uploading: false, error: err.message }));
    }
  }

  async function deleteDocument(projectId, docId, filename) {
    if (!confirm(`Dokument "${filename}" wirklich löschen?`)) return;
    try {
      await api.delete(`/documents/${projectId}/${docId}`);
      showMsg('Dokument gelöscht');
      if (uploadProject?.id === projectId) {
        const docs = await api.get(`/documents/${projectId}`);
        setUploadState(s => ({ ...s, existingDocs: docs }));
      }
    } catch (err) {
      showMsg('Fehler: ' + err.message, 'error');
    }
  }

  async function loadProjectDocs(projectId) {
    try {
      const docs = await api.get(`/documents/${projectId}`);
      setUploadState(s => ({ ...s, existingDocs: docs }));
    } catch { /* ignore */ }
  }

  // Bezeichnung und Beschreibung eines Dokuments nachträglich ändern.
  // Der Anzeigename ist unabhängig vom hochgeladenen Dateinamen, die Endung
  // ergänzt der Server, damit die Datei beim Empfänger korrekt öffnet.
  async function saveDocMeta(projectId, docId, patch) {
    try {
      await api.patch(`/documents/${projectId}/${docId}`, patch);
      showMsg('Dokument aktualisiert');
      const docs = await api.get(`/documents/${projectId}`);
      setUploadState(s => ({ ...s, existingDocs: docs }));
      setEditDoc(null);
    } catch (err) {
      showMsg('Fehler: ' + err.message, 'error');
    }
  }

  // Zugangslevel (Einordnung) eines vorhandenen Dokuments ändern
  async function changeDocLevel(projectId, docId, access_level) {
    try {
      await api.patch(`/documents/${projectId}/${docId}`, { access_level });
      showMsg('Einordnung geändert');
      const docs = await api.get(`/documents/${projectId}`);
      setUploadState(s => ({ ...s, existingDocs: docs }));
    } catch (err) {
      showMsg('Fehler: ' + err.message, 'error');
    }
  }

  // Datei an ein BESTEHENDES Dokument hängen (z. B. vorbereitete Teaser-/IM-Einträge)
  async function attachDocFile(projectId, docId, file) {
    if (!file) return;
    try {
      const fd = new FormData();
      fd.append('file', file);
      await api.upload(`/documents/${projectId}/${docId}/file`, fd);
      showMsg('Datei hinterlegt');
      const docs = await api.get(`/documents/${projectId}`);
      setUploadState(s => ({ ...s, existingDocs: docs }));
    } catch (err) {
      showMsg('Fehler: ' + err.message, 'error');
    }
  }

  if (loading) return (
    <div style={{ padding: '3rem', textAlign: 'center', color: C.muted }}>
      <div style={{ width: 32, height: 32, margin: '0 auto 1rem', border: `3px solid ${C.border}`, borderTop: `3px solid ${C.navy}`, borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      Wird geladen...
    </div>
  );

  // ── Die Ordnung kommt aus einer Datei (v0.530) ───────────────────────────
  //
  // Vorher standen hier einundzwanzig Schlüssel und einundzwanzig
  // Beschriftungen nebeneinander, und daraus wurde eine Reiterzeile, die nicht
  // auf den Schirm passte. Jetzt steht beides in pages/admin/bereiche.js, nach
  // dem Vorbild von PhalanxOS, und diese Seite liest es nur noch.
  const tabs = alleSchluessel();
  const tabLabels = beschriftungen();

  async function ladeSuchbericht() {
    setBerichtLaeuft(true); setBerichtMsg('');
    try { setSuchbericht(await api.get('/admin/berichte/suchprofile')); }
    catch (e) { setBerichtMsg('Bericht fehlgeschlagen: ' + e.message); }
    finally { setBerichtLaeuft(false); }
  }

  async function ladeNamen(mandatId) {
    setBerichtLaeuft(true); setBerichtMsg('');
    // v0.516: Ein neuer Lauf räumt die Vermerke der Sitzung weg. Sonst stünde
    // „Ersetzt durch …" an einer Stelle, die inzwischen wieder etwas anderes
    // zeigt.
    setErsatz({}); setErledigt({});
    try { setNamen(await api.get(`/admin/berichte/klarnamen${mandatId ? '/' + mandatId : ''}`)); }
    catch (e) { setBerichtMsg('Namensprüfung fehlgeschlagen: ' + e.message); }
    finally { setBerichtLaeuft(false); }
    ladeSchwaerzungen();
  }

  async function ladeSchwaerzungen() {
    try { setSchwaerzungen(await api.get('/admin/berichte/klarnamen/protokoll')); }
    catch { /* das Protokoll ist Beiwerk, es darf den Bericht nicht aufhalten */ }
  }

  async function schwaerzungZurueck(e) {
    if (!window.confirm('Diese Schwärzung zurücknehmen? Der ursprüngliche Name steht danach wieder im Text.')) return;
    try {
      await api.post(`/admin/berichte/klarnamen/zuruecknehmen/${e.id}`, {});
      setBerichtMsg('Zurückgenommen.');
      await ladeSchwaerzungen();
    } catch (err) { setBerichtMsg('Fehler: ' + err.message); }
  }

  // ── Aus dem Namensbericht heraus handeln (v0.516) ─────────────────────────
  //
  // Der Bericht meldet seit v0.427 und konnte nie etwas dagegen tun. Jede
  // Fundstelle bekommt jetzt ein Feld mit einem Vorschlag und zwei Knöpfe.
  //
  // Der Schlüssel muss die Stelle eindeutig treffen, sonst gilt eine erledigte
  // Fundstelle plötzlich für eine andere. Er besteht deshalb aus Mandat,
  // Tabelle, Zeile, Spalte, Pfad und Position.
  function fundSchluessel(pid, f) {
    const q = f.quelle || {};
    return [pid, q.tabelle, q.id, q.spalte, q.pfad || '', f.position, f.treffer].join('|');
  }

  async function schwaerzen(pid, f, k) {
    const neu = (ersatz[k] === undefined ? (f.vorschlag || '') : ersatz[k]).trim();
    if (!neu) return setBerichtMsg('Bitte eine Ersetzung eintragen.');
    if (!window.confirm(`„${f.treffer}" durch „${neu}" ersetzen?\n\n`
      + `Geändert wird ${f.bereich} / ${f.feld}. Die Änderung ist sofort für Interessenten sichtbar `
      + 'und lässt sich im Protokoll zurücknehmen.')) return;
    const q = f.quelle || {};
    try {
      await api.post('/admin/berichte/klarnamen/schwaerzen', {
        project_id: pid, tabelle: q.tabelle, quelle_id: q.id, spalte: q.spalte, pfad: q.pfad || null,
        treffer: f.treffer, position: f.position, ersatz: neu, art: f.art,
      });
      setErledigt((s) => ({ ...s, [k]: `Ersetzt durch „${neu}".` }));
    } catch (e) { setBerichtMsg('Fehler: ' + e.message); }
  }

  async function alsGewollt(pid, f, k) {
    const grund = window.prompt(`„${f.treffer}" darf dastehen. Warum? (freiwillig)`, '');
    if (grund === null) return;
    const q = f.quelle || {};
    try {
      await api.post('/admin/berichte/klarnamen/gewollt', {
        project_id: pid, tabelle: q.tabelle, quelle_id: q.id, spalte: q.spalte, pfad: q.pfad || null,
        treffer: f.treffer, art: f.art, begruendung: grund,
      });
      setErledigt((s) => ({ ...s, [k]: 'Als gewollt gekennzeichnet, erscheint nicht mehr im Bericht.' }));
    } catch (e) { setBerichtMsg('Fehler: ' + e.message); }
  }

  async function ladeFehler() {
    try { setFehlerliste(await api.get('/admin/berichte/fehler') || []); }
    catch (e) { setBerichtMsg('Fehlerliste nicht ladbar: ' + e.message); }
  }

  async function fehlerErledigt(id) {
    try { await api.post(`/admin/berichte/fehler/${id}/erledigt`, {}); await ladeFehler(); }
    catch (e) { setBerichtMsg('Fehlgeschlagen: ' + e.message); }
  }

  async function ladeDatenraumPlan(id) {
    if (!id) { setDrPlan(null); return; }
    setBerichtLaeuft(true); setBerichtMsg('');
    try { setDrPlan(await api.get(`/admin/berichte/datenraum/${id}`)); }
    catch (e) { setBerichtMsg('Plan fehlgeschlagen: ' + e.message); setDrPlan(null); }
    finally { setBerichtLaeuft(false); }
  }

  async function planAnwenden(was) {
    // Zweimal nachfragen ist hier nicht zu viel: die Stufen entscheiden, wer
    // welches Dokument sieht.
    const frage = was === 'stufen'
      ? `${drPlan.stufen.length} Vertraulichkeitsstufen setzen? Das entscheidet, wer welches Dokument sieht.`
      : `${drPlan.verschieben.length} Dateien in die vorgeschlagenen Ordner verschieben?`;
    if (!window.confirm(frage)) return;
    setBerichtLaeuft(true); setBerichtMsg('');
    try {
      const r = await api.post(`/admin/berichte/datenraum/${drMandat}/anwenden`, { was });
      setBerichtMsg(`${r.anzahl} Einträge geändert.`);
      await ladeDatenraumPlan(drMandat);
    } catch (e) { setBerichtMsg('Fehlgeschlagen: ' + e.message); }
    finally { setBerichtLaeuft(false); }
  }

  const projectFields = [
    ['Codename', 'codename', 'Projekt Saturn', true],
    ['Branche', 'industry', 'Maschinenbau', true],
    ['Region', 'region', 'Bayern', true],
    ['Umsatzband', 'revenue_band', '5–10 Mio. €', true],
    ['EBITDA-Band', 'ebitda_band', '1–2 Mio. €', true],
    ['Deal-Typ', 'deal_type', 'Nachfolge', true],
  ];

  const AUDIT_ACTIONS = [
    '', 'CREATE_PROJECT', 'UPDATE_PROJECT', 'UPLOAD_DOCUMENT', 'DOWNLOAD_DOCUMENT',
    'DELETE_DOCUMENT', 'NDA_APPROVED', 'NDA_REJECTED', 'NDA_SIGNED',
  ];

  // ── Seitenleiste statt Reiterzeile (v0.530) ──────────────────────────────
  //
  // Links die Bereiche, rechts die Arbeit. Die Leiste bleibt stehen, während
  // der Inhalt scrollt, und sie nennt immer den Bereich, in dem man gerade
  // ist. Das ist derselbe Zuschnitt wie in PhalanxOS, mit Absicht.
  const leiste = fuerLeiste();
  const aktuellerBereich = bereichZu(activeTab);
  const LEISTE_BREIT = 212;

  const Leiste = () => (
    <aside style={{
      width: LEISTE_BREIT, flexShrink: 0, position: 'sticky', top: '1.5rem',
      alignSelf: 'flex-start', maxHeight: 'calc(100vh - 3rem)', overflowY: 'auto',
    }}>
      {leiste.map((b) => (
        <div key={b.key} style={{ marginBottom: '1.1rem' }}>
          <div style={{
            fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.09em', textTransform: 'uppercase',
            color: C.muted, padding: '0 0.6rem', marginBottom: '0.35rem',
          }}>{b.titel}</div>
          {b.eintraege.map((e) => {
            const aktiv = activeTab === e.key;
            return (
              <button key={e.key} onClick={() => setActiveTab(e.key)} style={{
                display: 'block', width: '100%', textAlign: 'left', cursor: 'pointer',
                border: 'none', borderLeft: `2px solid ${aktiv ? C.navy : 'transparent'}`,
                background: aktiv ? '#eef2f7' : 'transparent',
                color: aktiv ? C.navy : C.text, fontWeight: aktiv ? 700 : 400,
                fontSize: '0.84rem', padding: '0.42rem 0.6rem', borderRadius: '0 5px 5px 0',
              }}>{e.titel}</button>
            );
          })}
        </div>
      ))}

      {/* Was in einer Woche nie geöffnet wurde, steht nicht in der Leiste.
          Verschwunden ist es deshalb nicht: hier und über die Adresse
          /admin?tab=… bleibt es erreichbar. */}
      <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: '0.6rem', marginTop: '0.4rem' }}>
        <button onClick={() => setWeitereOffen((v) => !v)} style={{
          display: 'block', width: '100%', textAlign: 'left', cursor: 'pointer', border: 'none',
          background: 'transparent', color: C.muted, fontSize: '0.78rem', padding: '0.35rem 0.6rem',
        }}>
          {weitereOffen ? 'Weitere Ansichten ausblenden' : 'Weitere Ansichten'}
        </button>
        {weitereOffen && versteckte().map((e) => (
          <button key={e.key} onClick={() => setActiveTab(e.key)} style={{
            display: 'block', width: '100%', textAlign: 'left', cursor: 'pointer', border: 'none',
            background: activeTab === e.key ? '#eef2f7' : 'transparent',
            color: activeTab === e.key ? C.navy : C.muted,
            fontWeight: activeTab === e.key ? 700 : 400,
            fontSize: '0.8rem', padding: '0.35rem 0.6rem 0.35rem 1rem', borderRadius: 5,
          }}>{e.titel}</button>
        ))}
      </div>
    </aside>
  );

  return (
    <div style={{ background: C.bg, minHeight: '100vh', padding: '1.5rem' }}>
    <div style={{ maxWidth: 1340, margin: '0 auto', display: 'flex', gap: '1.75rem', alignItems: 'flex-start' }}>
      <Leiste />
      <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1.5rem', gap: '1rem' }}>
        <div>
          {aktuellerBereich && (
            <div style={{ fontSize: '0.7rem', fontWeight: 700, letterSpacing: '0.09em', textTransform: 'uppercase', color: C.muted, marginBottom: '0.25rem' }}>
              {aktuellerBereich.titel}
            </div>
          )}
          <h1 style={{ fontSize: '1.45rem', fontWeight: 700, color: C.text, letterSpacing: '-0.01em' }}>{titelZu(activeTab)}</h1>
          {istVersteckt(activeTab) && (
            <p style={{ color: C.muted, fontSize: '0.78rem', marginTop: '0.2rem' }}>
              Diese Ansicht steht nicht in der Leiste, weil sie zuletzt nicht gebraucht wurde. Erreichbar bleibt sie über „Weitere Ansichten".
            </p>
          )}
          {/* v0.486: Nur auf der Teststufe. Der Knopf setzt die erfundene
              Demowelt neu auf, damit ein Testdurchgang immer vom selben
              Zustand startet. Auf der Produktion fragt der Server gar nicht
              erst, dort gibt es die Route nicht. */}
          {istTeststufe && (
            <button
              onClick={demoweltAufsetzen}
              disabled={demoLaeuft}
              title="Alle DEMO_-Mandate und Demokonten löschen und neu anlegen"
              style={{
                marginTop: '0.6rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
                background: demoLaeuft ? '#f1f5f9' : '#7c2d12', color: demoLaeuft ? C.muted : '#fff',
                border: 'none', borderRadius: 7, padding: '0.4rem 0.85rem',
                fontSize: '0.78rem', fontWeight: 700, cursor: demoLaeuft ? 'wait' : 'pointer',
              }}>
              {demoLaeuft ? 'Demowelt wird aufgesetzt …' : 'Demowelt zurücksetzen'}
            </button>
          )}
        </div>
        <button onClick={() => setShowNewProject(true)} style={{
          display: 'flex', alignItems: 'center', gap: '0.5rem',
          background: C.navy, color: '#fff', border: 'none',
          padding: '0.65rem 1.25rem', borderRadius: 6, cursor: 'pointer',
          fontWeight: 600, fontSize: '0.875rem',
        }}>
          <Plus size={16} /> Neues Projekt
        </button>
      </div>

      {msg.text && (
        <div style={{
          background: msg.type === 'error' ? '#fee2e2' : '#d1fae5',
          border: `1px solid ${msg.type === 'error' ? '#fca5a5' : '#6ee7b7'}`,
          borderRadius: 6, padding: '0.75rem 1rem', marginBottom: '1.25rem', fontSize: '0.875rem',
          color: msg.type === 'error' ? '#991b1b' : '#065f46',
        }}>
          {msg.text}
        </div>
      )}

      {/* ── Die Zahlen oben (v0.530) ──────────────────────────────────────
          Vorher acht farbige Kacheln auf jedem Reiter, mit Warnzeichen und
          fünf Akzentfarben. Das sah nach Dashboard aus und war keines: Die
          Zahlen gehören zur Übersicht, nicht über jede andere Ansicht.
          Jetzt eine ruhige Zeile, eine Schriftfarbe, und nur dort, wo sie
          hingehört. Was wirklich wartet, steht als Satz darunter, nicht als
          Warnzeichen in einer Kachel. */}
      {activeTab === 'overview' && stats && (
        <div style={{
          display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)',
          border: `1px solid ${C.border}`, borderRadius: 8, background: C.card,
          marginBottom: '1.25rem', overflow: 'hidden',
        }}>
          {[
            ['Aktive Mandate', stats.projects.active, `${stats.projects.total} gesamt, ${stats.projects.draft} Entwurf`, 'projects'],
            ['Registrierte Nutzer', stats.users.total, `${stats.users.this_week} neu in dieser Woche`, 'users'],
            ['Vereinbarungen', stats.ndas.signed, `${stats.ndas.requested} offen, ${stats.ndas.total} angefragt`, 'ndas'],
            ['Datenraum, 7 Tage', stats.dataroom ? stats.dataroom.accesses_7d : 0, 'Ansichten und Downloads', 'activity'],
            ['Offene Wiedervorlagen', stats.tasks.open, stats.tasks.due > 0 ? `${stats.tasks.due} überfällig` : 'nichts überfällig', 'tasks'],
            ['Offene Fragen', stats.qa.open, 'warten auf Antwort', 'qa'],
            ['Nutzer in Prüfung', stats.users.pending, stats.users.pending > 0 ? 'warten auf Freigabe' : 'nichts offen', 'users'],
            ['Mandate im Entwurf', stats.projects.draft, 'noch nicht veröffentlicht', 'projects'],
          ].map(([label, wert, unten, ziel], i) => (
            <button key={label} onClick={() => setActiveTab(ziel)} style={{
              textAlign: 'left', cursor: 'pointer', background: 'transparent',
              border: 'none', borderTop: i > 3 ? `1px solid ${C.border}` : 'none',
              borderLeft: i % 4 === 0 ? 'none' : `1px solid ${C.border}`,
              padding: '0.9rem 1rem',
            }}>
              <div style={{ fontSize: '1.5rem', fontWeight: 700, color: C.text, letterSpacing: '-0.02em', lineHeight: 1.1 }}>{wert}</div>
              <div style={{ fontSize: '0.78rem', color: C.text, fontWeight: 600, marginTop: '0.25rem' }}>{label}</div>
              <div style={{ fontSize: '0.72rem', color: C.muted }}>{unten}</div>
            </button>
          ))}
        </div>
      )}

      {/* Overview */}
      {activeTab === 'overview' && (
        <>
        {/* Sprint 16: Cockpit-Toolbar: Zeitraum + Export */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
          <div style={{ display: 'flex', gap: '0.3rem', background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.25rem' }}>
            {[['1d', 'Heute'], ['3d', '3 Tage'], ['7d', '7 Tage'], ['30d', '30 Tage'], ['90d', '90 Tage'], ['ytd', 'YTD']].map(([k, lbl]) => (
              <button key={k} onClick={() => setRange(k)} style={{
                border: 'none', cursor: 'pointer', borderRadius: 6, padding: '0.35rem 0.8rem', fontSize: '0.8rem', fontWeight: 600,
                background: range === k ? C.navy : 'transparent', color: range === k ? '#fff' : C.muted,
              }}>{lbl}</button>
            ))}
          </div>
          <button onClick={exportAnalyticsCSV} disabled={!analytics} style={{
            display: 'inline-flex', alignItems: 'center', gap: '0.4rem', background: C.card, color: C.navy,
            border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.4rem 0.9rem', fontSize: '0.8rem', fontWeight: 600,
            cursor: analytics ? 'pointer' : 'default',
          }}><Download size={14} /> Kennzahlen exportieren (CSV)</button>
        </div>

        {/* Datengetragene Schnellzugriff-Kacheln (Live-Kennzahl statt statischer Links) */}
        {(() => {
          const B = (analytics && analytics.badges) || {};
          // „im Zeitraum" reagiert auf den Umschalter oben, „aktuell" ist eine Momentaufnahme.
          const tiles = [
            ['pipeline', 'Pipeline (CRM)', B.pipeline, 'in Prozess (aktuell)', C.accent],
            ['ndas', 'NDA-Anfragen', B.ndas, 'im Zeitraum', '#f59e0b'],
            ['users', 'Nutzer', B.users, 'neu im Zeitraum', '#8b5cf6'],
            ['feedback', 'Feedback', B.feedback, 'im Zeitraum', '#0ea5e9'],
            ['detvals', 'Ausf. Bewertungen', B.detvals, 'im Zeitraum', '#10b981'],
            ['leads', 'Bewertungs-Leads', B.leads, 'im Zeitraum', C.accent],
            ['projects', 'Projekte', B.projects, 'aktiv (aktuell)', C.navy],
            ['activity', 'Aktivität', B.activity_today, 'Ereignisse im Zeitraum', C.muted],
          ];
          return (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.8rem', marginBottom: '1.5rem' }}>
              {tiles.map(([key, label, val, suffix, color]) => (
                <button key={key} onClick={() => setActiveTab(key)} style={{
                  textAlign: 'left', background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.85rem 1rem',
                  cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: '0.15rem',
                }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.4rem' }}>
                    <span style={{ fontSize: '1.5rem', fontWeight: 800, color: (val > 0 ? color : C.muted) }}>{val ?? '–'}</span>
                    <span style={{ fontSize: '0.7rem', color: C.muted }}>{suffix}</span>
                  </div>
                  <span style={{ fontSize: '0.82rem', fontWeight: 600, color: C.navy }}>{label}</span>
                </button>
              ))}
            </div>
          );
        })()}

        {/* Herkunft der Kontakte: von welcher Plattform kamen die Leads? */}
        {leadSources.length > 0 && (
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: '1.25rem', marginBottom: '1.5rem' }}>
            <h3 style={{ fontWeight: 700, color: C.text, marginBottom: '0.9rem', fontSize: '0.95rem' }}>
              Herkunft der Kontakte <span style={{ fontWeight: 400, color: C.muted, fontSize: '0.8rem' }}>· woher unsere Leads kamen</span>
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.7rem' }}>
              {leadSources.map(s => (
                <div key={s.source} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem', background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.7rem 0.9rem' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '0.85rem', fontWeight: 700, color: C.navy, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.source}</div>
                    <div style={{ fontSize: '0.7rem', color: C.muted }}>zuletzt {s.last_at ? new Date(s.last_at).toLocaleDateString('de-DE') : '–'}</div>
                  </div>
                  <span style={{ fontSize: '1.3rem', fontWeight: 800, color: C.accent }}>{s.count}</span>
                </div>
              ))}
            </div>

            {/* Was kam konkret herein und auf welches Mandat lief es? */}
            {leadRecent.length > 0 && (
              <div style={{ marginTop: '1rem' }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: C.text, marginBottom: '0.4rem' }}>
                  Zuletzt eingegangen <span style={{ fontWeight: 400, color: C.muted }}>· was kam herein und wohin lief es</span>
                </div>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
                    <thead>
                      <tr style={{ color: C.muted, textAlign: 'left' }}>
                        {['Kontakt', 'Quelle', 'Eingang (Input)', 'Mandat', 'Art', 'Datum'].map(h => (
                          <th key={h} style={{ padding: '0.35rem 0.5rem', fontWeight: 600 }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {leadRecent.map(r => (
                        <tr key={r.id} style={{ borderTop: `1px solid ${C.border}` }}>
                          <td style={{ padding: '0.4rem 0.5rem' }}>
                            <button onClick={() => navigate(`/crm?contact=${r.id}`)}
                              title="Kontakt im CRM öffnen"
                              style={{ background: 'none', border: 'none', padding: 0, color: '#1D4E89', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline', fontSize: '0.78rem' }}>
                              {[r.first_name, r.last_name].filter(Boolean).join(' ') || r.email}
                            </button>
                          </td>
                          <td style={{ padding: '0.4rem 0.5rem', color: '#555' }}>{r.lead_source}</td>
                          <td style={{ padding: '0.4rem 0.5rem', color: C.text }}>
                            {r.lead_ref || <span style={{ color: C.muted }}>ohne Referenz</span>}
                          </td>
                          <td style={{ padding: '0.4rem 0.5rem' }}>
                            {r.project_id ? (
                              <button onClick={() => setActiveTab('projects')}
                                style={{ background: 'none', border: 'none', padding: 0, color: '#1D4E89', fontWeight: 700, cursor: 'pointer', fontSize: '0.78rem' }}>
                                {r.codename}
                              </button>
                            ) : <span style={{ color: C.muted }}>keinem Mandat zugeordnet</span>}
                          </td>
                          <td style={{ padding: '0.4rem 0.5rem', color: C.muted }}>
                            {{ marketplace: 'Marktplatz-Anfrage', nda: 'NDA', interest: 'Interesse', watchlist: 'beobachtet', mailing: 'Mailing' }[r.inbound_signal] || r.inbound_signal || '–'}
                          </td>
                          <td style={{ padding: '0.4rem 0.5rem', color: C.muted, whiteSpace: 'nowrap' }}>
                            {new Date(r.inbound_at || r.created_at).toLocaleDateString('de-DE')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Deal-Funnel + Conversion */}
        {analytics && analytics.funnel && analytics.funnel.length > 0 && (
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: '1.25rem', marginBottom: '1.5rem' }}>
            <h3 style={{ fontWeight: 700, color: C.text, marginBottom: '1rem', fontSize: '0.95rem' }}>Deal-Funnel <span style={{ fontWeight: 400, color: C.muted, fontSize: '0.8rem' }}>· gesamter Bestand</span></h3>
            {(() => {
              const f = analytics.funnel;
              const max = Math.max(1, ...f.map(x => x.value));
              return f.map((s, i) => {
                const prev = i > 0 ? f[i - 1].value : null;
                const conv = prev ? Math.round((s.value / Math.max(prev, 1)) * 100) : null;
                const colors = ['#1D4E89', '#2563eb', '#8b5cf6', '#0ea5e9', '#f59e0b', '#10b981'];
                return (
                  <div key={s.key} style={{ marginBottom: '0.6rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: 3 }}>
                      <span style={{ color: C.text, fontWeight: 600 }}>{s.label}</span>
                      <span style={{ color: C.muted }}>{s.value}{conv !== null && <span style={{ marginLeft: 8, color: conv >= 50 ? '#059669' : conv >= 25 ? '#d97706' : '#dc2626' }}>({conv}%)</span>}</span>
                    </div>
                    <div style={{ background: C.bg, borderRadius: 5, height: 12, overflow: 'hidden' }}>
                      <div style={{ width: `${Math.max(2, (s.value / max) * 100)}%`, height: '100%', background: colors[i % colors.length], borderRadius: 5 }} />
                    </div>
                  </div>
                );
              });
            })()}
          </div>
        )}

        {/* Zeitreihen (Sparklines) im gewählten Zeitraum */}
        {analytics && analytics.timeseries && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
            {[
              ['new_users', 'Neue Nutzer', '#8b5cf6'],
              ['ndas', 'NDA-Anfragen', '#f59e0b'],
              ['dataroom', 'Datenraum-Zugriffe', '#0ea5e9'],
              ['messages', 'Nachrichten', '#10b981'],
            ].map(([key, label, color]) => {
              const series = (analytics.timeseries[key] || []).slice(range === 'ytd' ? -90 : 0);
              return (
                <div key={key} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.9rem 1rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '0.4rem' }}>
                    <span style={{ fontSize: '0.8rem', color: C.muted, fontWeight: 600 }}>{label}</span>
                    <span style={{ fontSize: '1.1rem', fontWeight: 800, color }}>{sum(series)}</span>
                  </div>
                  <Sparkline data={series} color={color} />
                </div>
              );
            })}
          </div>
        )}

        {/* Mandats-Ranking */}
        {analytics && analytics.mandates && analytics.mandates.length > 0 && (
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: '1.25rem', marginBottom: '1.5rem', overflowX: 'auto' }}>
            <h3 style={{ fontWeight: 700, color: C.text, marginBottom: '0.9rem', fontSize: '0.95rem' }}>Mandats-Ranking <span style={{ fontWeight: 400, color: C.muted, fontSize: '0.8rem' }}>· nach Interessenten</span></h3>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
              <thead>
                <tr style={{ color: C.muted, textAlign: 'left' }}>
                  <th style={{ padding: '0.3rem 0.5rem' }}>Mandat</th>
                  <th style={{ padding: '0.3rem 0.5rem', textAlign: 'right' }}>Interess.</th>
                  <th style={{ padding: '0.3rem 0.5rem', textAlign: 'right' }}>NDAs</th>
                  <th style={{ padding: '0.3rem 0.5rem', textAlign: 'right' }}>signiert</th>
                  <th style={{ padding: '0.3rem 0.5rem' }}>Status</th>
                  <th style={{ padding: '0.3rem 0.5rem', textAlign: 'right' }}>Alter</th>
                  <th style={{ padding: '0.3rem 0.5rem' }}>Aktivität</th>
                </tr>
              </thead>
              <tbody>
                {analytics.mandates.map(m => (
                  <tr key={m.id} onClick={() => setActiveTab('pipeline')} style={{ borderTop: `1px solid ${C.border}`, cursor: 'pointer' }}>
                    <td style={{ padding: '0.45rem 0.5rem' }}><span style={{ fontWeight: 700, color: C.navy }}>{m.codename}</span><div style={{ fontSize: '0.68rem', color: C.muted }}>{m.industry}</div></td>
                    <td style={{ padding: '0.45rem 0.5rem', textAlign: 'right', fontWeight: 700 }}>{m.interested}</td>
                    <td style={{ padding: '0.45rem 0.5rem', textAlign: 'right' }}>{m.ndas}</td>
                    <td style={{ padding: '0.45rem 0.5rem', textAlign: 'right' }}>{m.signed}</td>
                    <td style={{ padding: '0.45rem 0.5rem' }}><span style={{ fontSize: '0.7rem', fontWeight: 600, color: C.accent }}>{DEAL_STATUS_LABELS[m.deal_status] || m.deal_status}</span></td>
                    <td style={{ padding: '0.45rem 0.5rem', textAlign: 'right', color: C.muted }}>{m.age_days} T</td>
                    <td style={{ padding: '0.45rem 0.5rem' }}>
                      {m.stagnating
                        ? <span style={{ background: '#fef3c7', color: '#92400e', padding: '0.1rem 0.5rem', borderRadius: 20, fontSize: '0.68rem', fontWeight: 700 }}>Stagniert · {m.idle_days} T</span>
                        : <span style={{ color: '#059669', fontSize: '0.72rem' }}>aktiv · vor {m.idle_days} T</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Aktivitäts-Feed */}
        {analytics && analytics.recent && analytics.recent.length > 0 && (
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: '1.25rem', marginBottom: '1.5rem' }}>
            <h3 style={{ fontWeight: 700, color: C.text, marginBottom: '0.8rem', fontSize: '0.95rem' }}>Letzte Aktivitäten</h3>
            {analytics.recent.map((a, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.45rem 0', borderTop: i ? `1px solid ${C.border}` : 'none', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.8rem', color: C.text, flex: 1, minWidth: 260 }}>
                  {/* Wer: Klick öffnet den Kontakt (wird bei Bedarf aus dem Konto angelegt) */}
                  {a.actor_id ? (
                    <span
                      onClick={() => openContactForUser({ id: a.actor_id })}
                      title="Kontakt öffnen"
                      style={{ color: C.accent, fontWeight: 700, cursor: 'pointer' }}>
                      {a.actor}
                    </span>
                  ) : <strong>{a.actor}</strong>}
                  {' '}
                  <span style={{ color: '#475569' }}>{a.text || a.action}</span>
                  {/* Wo: Klick öffnet das Mandat */}
                  {a.project && (
                    <>
                      {' · '}
                      <Link to={`/projekte/${a.project.id}`} style={{ color: C.navy, fontWeight: 700, textDecoration: 'none' }}>
                        {a.project.codename}
                      </Link>
                    </>
                  )}
                  {/* Firma des Kontakts */}
                  {a.company && (
                    <span style={{ color: C.muted, fontSize: '0.75rem' }}> · {a.company.name}</span>
                  )}
                </span>
                <span style={{ fontSize: '0.7rem', color: C.muted, whiteSpace: 'nowrap' }}>
                  {new Date(a.ts).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
            ))}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem' }}>
          <div style={{ background: C.card, borderRadius: 6, padding: '1.5rem', border: `1px solid ${C.border}` }}>
            <h3 style={{ fontWeight: 600, color: C.text, marginBottom: '1rem', fontSize: '0.95rem' }}>Projekt-Pipeline</h3>
            {projects.slice(0, 5).map(p => (
              <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.6rem 0', borderBottom: `1px solid ${C.border}` }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: '0.85rem', color: C.text }}>{p.codename}</div>
                  <div style={{ fontSize: '0.72rem', color: C.muted }}>{p.industry} · {p.nda_count} NDAs</div>
                </div>
                <span style={{ background: p.status === 'active' ? '#d1fae5' : '#f0f0f0', color: p.status === 'active' ? '#065f46' : '#666', padding: '0.2rem 0.55rem', borderRadius: 6, fontSize: '0.7rem', fontWeight: 600 }}>
                  {p.status === 'active' ? 'Aktiv' : p.status === 'draft' ? 'Entwurf' : 'Geschlossen'}
                </span>
              </div>
            ))}
          </div>
          <div style={{ background: C.card, borderRadius: 6, padding: '1.5rem', border: `1px solid ${C.border}` }}>
            <h3 style={{ fontWeight: 600, color: C.text, marginBottom: '1rem', fontSize: '0.95rem' }}>Offene NDA-Anfragen</h3>
            {ndas.filter(n => ['requested', 'signed'].includes(n.status)).slice(0, 6).map(n => (
              <div key={n.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.6rem 0', borderBottom: `1px solid ${C.border}` }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: '0.82rem', color: C.text }}>{n.user_name}</div>
                  <div style={{ fontSize: '0.72rem', color: C.muted }}>{n.project_codename}</div>
                </div>
                <div style={{ display: 'flex', gap: '0.4rem' }}>
                  {n.status === 'requested' && (
                    <button onClick={() => sendNDA(n)} style={{ background: '#dbeafe', color: '#1d4ed8', border: 'none', padding: '0.25rem 0.6rem', borderRadius: 5, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 600 }}>
                      Versenden
                    </button>
                  )}
                  <button onClick={() => approveNDA(n.id)} style={{ background: '#d1fae5', color: '#065f46', border: 'none', padding: '0.25rem 0.6rem', borderRadius: 5, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 600 }}>
                    Freigeben
                  </button>
                  <button onClick={() => rejectNDA(n.id)} style={{ background: '#fee2e2', color: '#991b1b', border: 'none', padding: '0.25rem 0.6rem', borderRadius: 5, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 600 }}>
                    Ablehnen
                  </button>
                </div>
              </div>
            ))}
            {ndas.filter(n => ['requested', 'signed'].includes(n.status)).length === 0 && (
              <p style={{ color: '#999', fontSize: '0.875rem', textAlign: 'center', padding: '1.5rem 0' }}>Keine offenen Anfragen</p>
            )}
          </div>
        </div>

        {/* Pending User Approvals */}
        {users.filter(u => !u.is_approved).length > 0 && (
          <div style={{ background: C.card, borderRadius: 6, padding: '1.5rem', border: `1px solid #fcd34d`, marginTop: '1.5rem' }}>
            <h3 style={{ fontWeight: 600, color: '#92400e', marginBottom: '1rem', fontSize: '0.95rem' }}>
              Ausstehende Registrierungen ({users.filter(u => !u.is_approved).length})
            </h3>
            {users.filter(u => !u.is_approved).map(u => (
              <div key={u.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.6rem 0', borderBottom: `1px solid ${C.border}` }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: '0.85rem', color: C.text }}>{u.first_name} {u.last_name}</div>
                  <div style={{ fontSize: '0.72rem', color: C.muted }}>{u.email} · {u.role === 'seller' ? 'Verkäufer' : 'Käufer'} · {new Date(u.created_at).toLocaleDateString('de-DE')}</div>
                </div>
                <div style={{ display: 'flex', gap: '0.4rem' }}>
                  <button onClick={() => approveUser(u.id)} style={{ background: '#d1fae5', color: '#065f46', border: 'none', padding: '0.3rem 0.65rem', borderRadius: 5, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700 }}>
                    Freigeben
                  </button>
                  {u.nda_offen > 0 && (
                    <button onClick={() => approveUser(u.id, true)}
                      title={`Zugang freigeben und die Vereinbarung für ${u.nda_offen_mandate || 'das Mandat'} zur Unterschrift freigeben`}
                      style={{ background: '#e0e7ff', color: '#3730a3', border: '1px solid #c7d2fe', padding: '0.3rem 0.65rem', borderRadius: 5, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700 }}>
                      Freigeben und NDA ({u.nda_offen_mandate || u.nda_offen})
                    </button>
                  )}
                  <button onClick={() => deactivateUser(u.id)} style={{ background: '#fee2e2', color: '#991b1b', border: 'none', padding: '0.3rem 0.65rem', borderRadius: 5, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 600 }}>
                    Ablehnen
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        </>
      )}

      {/* Projects Tab */}
      {activeTab === 'projects' && (
        <>
        {/* Prüf-Queue: vom Verkäufer eingereichte Inserate (Stufe B) */}
        {reviewQueue.length > 0 && (
          <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, padding: '1rem 1.25rem', marginBottom: '1.25rem' }}>
            <div style={{ fontWeight: 700, color: '#92400e', fontSize: '0.9rem', marginBottom: '0.75rem' }}>
              Zur Prüfung eingereicht ({reviewQueue.length})
            </div>
            {reviewQueue.map(r => (
              <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', padding: '0.6rem 0', borderTop: '1px solid #fde68a' }}>
                <div>
                  <div style={{ fontWeight: 700, color: C.text, fontSize: '0.85rem' }}>{r.codename} <span style={{ fontWeight: 500, color: C.muted, fontSize: '0.75rem' }}>· {r.mandate_type === 'fundraising' ? 'Startup' : 'M&A'} · {[r.industry, r.region].filter(Boolean).join(' · ')}</span></div>
                  <div style={{ fontSize: '0.74rem', color: C.muted }}>
                    von {[r.first_name, r.last_name].filter(Boolean).join(' ') || r.email || 'unbekannt'}{r.submitted_at ? ` · eingereicht ${new Date(r.submitted_at).toLocaleDateString('de-DE')}` : ''}
                  </div>
                  {r.short_description && <div style={{ fontSize: '0.78rem', color: '#555', marginTop: 3, maxWidth: 620 }}>{r.short_description}</div>}
                </div>
                <div style={{ display: 'flex', gap: '0.4rem' }}>
                  <button onClick={() => moderateListing(r.id, 'approve')} style={{ background: '#d1fae5', color: '#065f46', border: 'none', padding: '0.4rem 0.9rem', borderRadius: 6, cursor: 'pointer', fontSize: '0.78rem', fontWeight: 700 }}>Freigeben</button>
                  <button onClick={() => moderateListing(r.id, 'reject')} style={{ background: '#fee2e2', color: '#991b1b', border: 'none', padding: '0.4rem 0.9rem', borderRadius: 6, cursor: 'pointer', fontSize: '0.78rem', fontWeight: 700 }}>Zurückweisen</button>
                </div>
              </div>
            ))}
          </div>
        )}
        <div style={{ background: C.card, borderRadius: 6, overflow: 'hidden', border: `1px solid ${C.border}` }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
            <thead>
              <tr style={{ background: C.bg }}>
                {['Typ', 'Name / Codename', 'Branche', 'Deal-Typ', 'Pflege', 'Status', 'NDAs', 'Aktionen'].map(h => (
                  <th key={h} style={{ padding: '0.75rem 1rem', textAlign: 'left', fontWeight: 600, color: C.navy, fontSize: '0.75rem', letterSpacing: '0.04em' }}>{h.toUpperCase()}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {projects.map(p => (
                <tr key={p.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                  <td style={{ padding: '0.75rem 1rem' }}>
                    <span style={{ background: p.mandate_type === 'fundraising' ? '#ede9fe' : C.bg, color: p.mandate_type === 'fundraising' ? '#5b21b6' : C.navy, padding: '0.2rem 0.5rem', borderRadius: 6, fontSize: '0.68rem', fontWeight: 700 }}>
                      {p.mandate_type === 'fundraising' ? 'Startup' : 'M&A'}
                    </span>
                  </td>
                  <td style={{ padding: '0.75rem 1rem' }}>
                    <div style={{ fontWeight: 600, color: C.text, fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      {p.codename}
                      {p.visibility === 'invite_only' && (
                        <span title="Vertraulich: nur für eingeladene Personen sichtbar, kein Marktplatz, kein Matching"
                          style={{ background: '#fef3c7', color: '#92400e', padding: '0.05rem 0.4rem', borderRadius: 10, fontSize: '0.62rem', fontWeight: 800 }}>
                          Vertraulich
                        </span>
                      )}
                    </div>
                    {p.mandate_type === 'fundraising' && p.stage && (
                      <div style={{ fontSize: '0.7rem', color: C.muted }}>{p.stage} · {p.investment_needed || 'k. A.'}</div>
                    )}
                  </td>
                  <td style={{ padding: '0.75rem 1rem', color: '#555', fontSize: '0.82rem' }}>{p.industry}</td>
                  <td style={{ padding: '0.75rem 1rem', color: '#555', fontSize: '0.82rem' }}>{p.deal_type}</td>
                  {/* Wer darf pflegen? Klick öffnet den Kontakt im CRM (dort Bearbeiten und Birdview) */}
                  <td style={{ padding: '0.75rem 1rem', fontSize: '0.78rem' }}>
                    {(p.managers || []).length === 0 && <span style={{ color: C.muted }}>k. A.</span>}
                    {(p.managers || []).map(m => (
                      <div key={`${m.user_id}-${m.via}`} style={{ marginBottom: 2 }}>
                        {m.contact_id ? (
                          <button
                            onClick={() => navigate(`/crm?contact=${m.contact_id}`)}
                            title="Im CRM öffnen (bearbeiten, Birdview)"
                            style={{ background: 'none', border: 'none', padding: 0, color: '#1D4E89', fontWeight: 700, cursor: 'pointer', fontSize: '0.78rem', textDecoration: 'underline' }}>
                            {m.name}
                          </button>
                        ) : (
                          <span style={{ fontWeight: 600, color: C.text }}>{m.name}</span>
                        )}
                        <span style={{ color: C.muted, marginLeft: 4 }}>· {m.via}</span>
                      </div>
                    ))}
                  </td>
                  <td style={{ padding: '0.75rem 1rem' }}>
                    {(() => {
                      const M = { active: ['#d1fae5', '#065f46', 'Aktiv'], in_review: ['#fef3c7', '#92400e', 'In Prüfung'], draft: ['#f1f5f9', '#64748b', 'Entwurf'], paused: ['#e0f2fe', '#0369a1', 'Pausiert'], closed: ['#f0f0f0', '#555', 'Geschlossen'] };
                      const [bg, color, label] = M[p.status] || M.closed;
                      return <span style={{ background: bg, color, padding: '0.2rem 0.55rem', borderRadius: 6, fontSize: '0.7rem', fontWeight: 600 }}>{label}</span>;
                    })()}
                  </td>
                  <td style={{ padding: '0.75rem 1rem', color: '#555', textAlign: 'center', fontSize: '0.82rem' }}>{p.nda_count}</td>
                  <td style={{ padding: '0.75rem 1rem' }}>
                    <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                      {p.status !== 'active' ? (
                        <button onClick={() => publishProject(p.id)} style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', background: '#d1fae5', color: '#065f46', border: 'none', padding: '0.3rem 0.6rem', borderRadius: 5, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 600 }}>
                          Veröffentlichen
                        </button>
                      ) : (
                        <button onClick={() => unpublishProject(p.id)} style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', background: '#fef3c7', color: '#92400e', border: 'none', padding: '0.3rem 0.6rem', borderRadius: 5, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 600 }}>
                          Zurück in den Entwurf
                        </button>
                      )}
                      <Link to={`/projekte/${p.id}`} style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', background: C.bg, color: C.navy, padding: '0.3rem 0.6rem', borderRadius: 5, fontSize: '0.72rem', fontWeight: 600, textDecoration: 'none', border: `1px solid ${C.border}` }}>
                        <Eye size={11} /> Ansehen
                      </Link>
                      <button onClick={() => setEditProject({ ...p })} style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', background: '#e0e7ff', color: '#3730a3', border: 'none', padding: '0.3rem 0.6rem', borderRadius: 5, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 600 }}>
                        <Edit2 size={11} /> Bearbeiten
                      </button>
                      <button onClick={() => { openUpload(p); loadProjectDocs(p.id); }} style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', background: '#dcfce7', color: '#166534', border: 'none', padding: '0.3rem 0.6rem', borderRadius: 5, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 600 }}>
                        <Upload size={11} /> Dokumente
                      </button>
                      <button onClick={() => setKontaktProjekt(p.id)} title="Kontaktdaten zwischen Verkäufer und Interessent offenlegen" style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', background: '#ede9fe', color: '#5b21b6', border: 'none', padding: '0.3rem 0.6rem', borderRadius: 5, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 600 }}>
                        Kontakt
                      </button>
                      <Link to={`/mandat/${p.id}/safe`} style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', background: '#111820', color: '#fff', padding: '0.3rem 0.6rem', borderRadius: 5, fontSize: '0.72rem', fontWeight: 600, textDecoration: 'none' }}>
                        Datenraum
                      </Link>
                      <Link to={`/mandat/${p.id}/expose`} style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', background: '#1D4E89', color: '#fff', padding: '0.3rem 0.6rem', borderRadius: 5, fontSize: '0.72rem', fontWeight: 600, textDecoration: 'none' }}>
                        Exposé
                      </Link>
                      <button onClick={() => killProject(p)} title="Endgültig löschen (Killswitch)" style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', background: '#fee2e2', color: '#991b1b', border: '1px solid #fca5a5', padding: '0.3rem 0.6rem', borderRadius: 5, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700 }}>
                        <Trash2 size={11} /> Löschen
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}

      {/* NDAs Tab */}
      {activeTab === 'ndas' && <KontoAbgleich C={C} show={showMsg} />}
      {activeTab === 'ndas' && (
        <div style={{ background: C.card, borderRadius: 6, overflow: 'hidden', border: `1px solid ${C.border}` }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
            <thead>
              <tr style={{ background: C.bg }}>
                {['Käufer', 'Unternehmen', 'Projekt', 'Status', 'Datum', 'Online §10', 'Aktion'].map(h => (
                  <th key={h} style={{ padding: '0.75rem 1rem', textAlign: 'left', fontWeight: 600, color: C.navy, fontSize: '0.75rem' }}>{h.toUpperCase()}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ndas.map(n => {
                const s = statusMap[n.status] || statusMap.requested;
                return (
                  <tr key={n.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                    <td style={{ padding: '0.75rem 1rem' }}>
                      <div style={{ fontWeight: 600, color: C.text, fontSize: '0.82rem' }}>{n.user_name}</div>
                      <div style={{ color: C.muted, fontSize: '0.72rem' }}>{n.user_email}</div>
                    </td>
                    <td style={{ padding: '0.75rem 1rem', color: '#555', fontSize: '0.82rem' }}>{n.user_company || '–'}</td>
                    <td style={{ padding: '0.75rem 1rem', fontWeight: 600, color: C.text, fontSize: '0.82rem' }}>
                      {n.project_codename}
                      {n.project_mandate_type === 'fundraising' && (
                        <span style={{ display: 'block', fontWeight: 500, color: '#5b21b6', fontSize: '0.68rem' }}>Startup-Finanzierung</span>
                      )}
                    </td>
                    <td style={{ padding: '0.75rem 1rem' }}>
                      <span style={{ background: s.bg, color: s.color, padding: '0.2rem 0.55rem', borderRadius: 6, fontSize: '0.7rem', fontWeight: 600 }}>{s.label}</span>
                      {/* Startup-Finanzierung: Freigabe ersetzt die Unterschrift */}
                      {n.project_mandate_type === 'fundraising' && (
                        <div style={{ marginTop: 4 }}>
                          {n.interest_stage === 'requested' || n.interest_stage === 'nda_pending' ? (
                            <button onClick={() => grantFundraisingDocs(n)}
                              title="Pitch Deck und Kurzprofil ohne NDA freigeben. Datenraum bleibt gesperrt."
                              style={{ background: '#ede9fe', color: '#5b21b6', border: 'none', padding: '0.25rem 0.6rem', borderRadius: 5, cursor: 'pointer', fontSize: '0.7rem', fontWeight: 700 }}>
                              Unterlagen freigeben
                            </button>
                          ) : ['im_granted', 'dataroom_granted', 'loi'].includes(n.interest_stage) ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                              <span style={{ fontSize: '0.68rem', color: '#065f46', fontWeight: 700 }}>Unterlagen frei</span>
                              <button onClick={() => revokeFundraisingDocs(n)}
                                style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: '0.66rem', color: '#b91c1c', textDecoration: 'underline' }}>
                                entziehen
                              </button>
                            </div>
                          ) : null}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: '0.75rem 1rem', color: C.muted, fontSize: '0.78rem' }}>{new Date(n.requested_at).toLocaleDateString('de-DE')}</td>
                    <td style={{ padding: '0.75rem 1rem' }}>
                      {n.online_consent_at ? (
                        <div>
                          <div style={{ fontSize: '0.72rem', color: '#10b981', fontWeight: 600 }}>Online §10</div>
                          <div style={{ fontSize: '0.68rem', color: C.muted }}>{n.consent_name}</div>
                          <div style={{ fontSize: '0.68rem', color: '#aaa' }}>{new Date(n.online_consent_at).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</div>
                          {n.online_consent_at && (
                            <button onClick={async () => {
                              try {
                                const token = localStorage.getItem('phalanx_token');
                                const res = await fetch(`/api/ndas/${n.project_id}/download?user_id=${n.user_id}`, { headers: { Authorization: `Bearer ${token}` } });
                                if (res.ok) {
                                  const blob = await res.blob();
                                  const url = URL.createObjectURL(blob);
                                  const a = document.createElement('a');
                                  a.href = url; a.download = n.signed_pdf_path || `NDA_${n.project_codename || n.project_id}.pdf`; a.click();
                                  URL.revokeObjectURL(url);
                                } else {
                                  let msg = 'Download nicht möglich.';
                                  try { const d = await res.json(); if (d.error) msg = d.error; } catch { /* ignore */ }
                                  showMsg(msg, 'error');
                                }
                              } catch (e) { showMsg('Download fehlgeschlagen: ' + e.message, 'error'); }
                            }} style={{ display: 'flex', alignItems: 'center', gap: '0.2rem', background: '#e0f2fe', color: '#0369a1', border: 'none', padding: '0.2rem 0.5rem', borderRadius: 4, cursor: 'pointer', fontSize: '0.68rem', fontWeight: 600, marginTop: '0.2rem' }}>
                              <Download size={9} /> PDF
                            </button>
                          )}
                          {/* v0.492: Dieselbe Urkunde noch einmal zustellen.
                              Standard ist nur die Beratung; an den
                              Unterzeichner geht sie nur nach Rückfrage. */}
                          <button onClick={async () => {
                            const anBeide = window.confirm(
                              'Die unterzeichnete Urkunde noch einmal zustellen.\n\n'
                              + 'OK: an die Beratung und an den Unterzeichner\n'
                              + 'Abbrechen: nur an die Beratung');
                            try {
                              const r = await api.post(`/ndas/${n.project_id}/erneut-senden`, {
                                user_id: n.user_id, ziel: anBeide ? 'beide' : 'archiv',
                              });
                              showMsg(`Zugestellt an ${(r.empfaenger || []).join(', ')}`);
                            } catch (e) { showMsg('Zustellung fehlgeschlagen: ' + e.message, 'error'); }
                          }} style={{ display: 'flex', alignItems: 'center', gap: '0.2rem', background: '#f1f5f9', color: '#334155', border: 'none', padding: '0.2rem 0.5rem', borderRadius: 4, cursor: 'pointer', fontSize: '0.68rem', fontWeight: 600, marginTop: '0.2rem' }}>
                            <Mail size={9} /> Erneut senden
                          </button>
                        </div>
                      ) : <span style={{ fontSize: '0.72rem', color: '#ccc' }}>–</span>}
                    </td>
                    <td style={{ padding: '0.75rem 1rem' }}>
                      {(() => {
                        const isFundraising = n.project_mandate_type === 'fundraising';
                        const isSigned = n.status === 'signed' || !!n.online_consent_at;
                        const canApprove = !['approved', 'rejected'].includes(n.status) && (isSigned || isFundraising);
                        // Altfall: direkt freigegeben, aber ohne Unterschrift
                        const needsSignature = n.status === 'approved' && !n.online_consent_at && !isFundraising;
                        return (
                          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
                            {n.status === 'requested' && (
                              <button onClick={() => sendNDA(n)} title="NDA an den Käufer zur Online-Unterschrift senden" style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', background: '#dbeafe', color: '#1d4ed8', border: 'none', padding: '0.25rem 0.6rem', borderRadius: 5, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 600 }}>
                                <Send size={10} /> Versenden
                              </button>
                            )}
                            {n.status === 'sent' && !isSigned && (
                              <>
                                <span style={{ fontSize: '0.7rem', color: '#b45309', fontWeight: 600 }}>
                                  Wartet auf Unterschrift
                                  {n.sent_at && <> · seit {Math.max(0, Math.floor((Date.now() - new Date(n.sent_at).getTime()) / 86400000))} Tg.</>}
                                </span>
                                <button onClick={() => erinnereNDA(n)}
                                  title={n.last_reminder_at
                                    ? `Zuletzt erinnert am ${new Date(n.last_reminder_at).toLocaleDateString('de-DE')} (${n.reminder_count || 0}x)`
                                    : 'Erinnerung an die Unterschrift senden'}
                                  style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', background: '#fef3c7', color: '#92400e', border: 'none', padding: '0.25rem 0.6rem', borderRadius: 5, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 600 }}>
                                  <Send size={10} /> Erinnern{n.reminder_count ? ` (${n.reminder_count}x)` : ''}
                                </button>
                              </>
                            )}
                            {canApprove && (
                              <button onClick={() => approveNDA(n.id)} title="Datenraum vollständig freigeben" style={{ background: '#d1fae5', color: '#065f46', border: 'none', padding: '0.25rem 0.6rem', borderRadius: 5, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 600 }}>Freigeben</button>
                            )}
                            {needsSignature && (
                              <button onClick={() => requestSignatureNDA(n)} title="Unterschrift nachträglich anfordern (Zugang bleibt erhalten)" style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', background: '#fef3c7', color: '#92400e', border: 'none', padding: '0.25rem 0.6rem', borderRadius: 5, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 600 }}>
                                <Send size={10} /> Unterschrift anfordern
                              </button>
                            )}
                            <button onClick={() => stummNDA(n)}
                              title={n.notifications_muted
                                ? 'Bekommt derzeit keine Hinweise zu diesem Mandat. Klicken, um sie wieder einzuschalten.'
                                : 'Keine Hinweise mehr zu diesem Mandat an diese Person senden (Zugang bleibt bestehen)'}
                              style={{ background: n.notifications_muted ? '#e5e7eb' : 'transparent', color: n.notifications_muted ? '#374151' : '#6b7280', border: `1px solid ${C.border}`, padding: '0.25rem 0.6rem', borderRadius: 5, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 600 }}>
                              {n.notifications_muted ? 'Stumm' : 'Stummschalten'}
                            </button>
                            {!['approved', 'rejected'].includes(n.status) && (
                              <button onClick={() => rejectNDA(n.id)} style={{ background: '#fee2e2', color: '#991b1b', border: 'none', padding: '0.25rem 0.6rem', borderRadius: 5, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 600 }}>Ablehnen</button>
                            )}
                          </div>
                        );
                      })()}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === 'phalanx' && (
        <div style={{ maxWidth: 900 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div>
              <h3 style={{ margin: 0, color: C.navy }}>Phalanx-OS-Anbindung</h3>
              <div style={{ fontSize: '0.8rem', color: C.muted }}>Datenpool-Sync und SSO. Kontakte aus dem Pool ohne Werbeeinwilligung bleiben von Kampagnen ausgenommen.</div>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button onClick={pingPhalanx} disabled={phalanxBusy} style={{ background: C.card, color: C.navy, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.5rem 0.9rem', fontSize: '0.82rem', fontWeight: 700, cursor: phalanxBusy ? 'default' : 'pointer' }}>Verbindung prüfen</button>
              <button onClick={() => runPhalanxSync(false)} disabled={phalanxBusy || !phalanx?.configured} style={{ background: (phalanxBusy || !phalanx?.configured) ? '#9ca3af' : '#166534', color: '#fff', border: 'none', borderRadius: 8, padding: '0.5rem 0.9rem', fontSize: '0.82rem', fontWeight: 700, cursor: (phalanxBusy || !phalanx?.configured) ? 'default' : 'pointer' }}>{phalanxBusy ? 'Bitte warten…' : 'Jetzt synchronisieren'}</button>
              <button onClick={() => runPhalanxSync(true)} disabled={phalanxBusy || !phalanx?.configured} title="Liest den ganzen Pool, nicht nur das seit dem letzten Lauf Geänderte" style={{ background: '#fff', color: C.navy, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.5rem 0.9rem', fontSize: '0.82rem', fontWeight: 700, cursor: (phalanxBusy || !phalanx?.configured) ? 'default' : 'pointer' }}>Vollabgleich</button>
            </div>
          </div>

          {korrStand && (
            <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: '0.8rem 1rem', marginBottom: '1rem' }}>
              <div style={{ fontSize: '0.72rem', color: C.muted, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 6 }}>
                Korrespondenz aus Phalanx OS
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '0.7rem', fontSize: '0.8rem' }}>
                <div>
                  <span style={{ color: C.muted }}>Scope</span><br />
                  <strong style={{ color: korrStand.konfiguriert ? '#166534' : '#b45309' }}>
                    {korrStand.scope}{korrStand.konfiguriert ? '' : ' (Zugangsdaten fehlen)'}
                  </strong>
                </div>
                <div>
                  <span style={{ color: C.muted }}>Ansichten</span><br />
                  <strong style={{ color: korrStand.aktiv ? '#166534' : '#b45309' }}>
                    {korrStand.aktiv ? 'eingeschaltet' : 'abgeschaltet'}
                  </strong>
                </div>
                <div>
                  <span style={{ color: C.muted }}>Letzter Abruf</span><br />
                  <strong>{korrStand.letzter_erfolg ? new Date(korrStand.letzter_erfolg).toLocaleString('de-DE') : 'noch keiner'}</strong>
                </div>
                <div>
                  <span style={{ color: C.muted }}>Letzter Fehler</span><br />
                  <strong style={{ color: korrStand.letzter_fehler ? '#991b1b' : C.muted }}>
                    {korrStand.letzter_fehler || 'keiner'}
                  </strong>
                </div>
              </div>
              <div style={{ fontSize: '0.72rem', color: C.muted, marginTop: 8, lineHeight: 1.55 }}>
                Die Korrespondenz wird bei jedem Aufruf aus Phalanx OS geholt und in CapitalMatch
                nicht gespeichert. Zwischengespeichert wird sie {korrStand.zwischenspeicher_minuten} Minuten
                im Arbeitsspeicher, derzeit {korrStand.zwischenspeicher_eintraege} Eintrag bzw. Einträge.
                Abschalten ohne Veröffentlichung über die Variable PHALANX_MAILS_AUS = true.
              </div>

              {/* Anbindung prüfen (v0.461). Ein Abruf je Endpunkt mit limit=1.
                  Gemeldet werden Statuscode und Feldnamen, keine Inhalte: Eine
                  Prüfmeldung landet in Protokollen und Bildschirmfotos. */}
              <div style={{ borderTop: `1px solid ${C.border}`, marginTop: 10, paddingTop: 10 }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: C.navy, marginBottom: 5 }}>Anbindung prüfen</div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <input value={probeMandat} onChange={e => setProbeMandat(e.target.value)} placeholder="Projektnummer, z. B. 30343"
                    style={{ padding: '0.35rem 0.55rem', border: `1px solid ${C.border}`, borderRadius: 6, fontSize: '0.8rem', width: 190 }} />
                  <input value={probeKontakt} onChange={e => setProbeKontakt(e.target.value)} placeholder="Pool-Kontaktnummer (optional)"
                    style={{ padding: '0.35rem 0.55rem', border: `1px solid ${C.border}`, borderRadius: 6, fontSize: '0.8rem', width: 220 }} />
                  <button onClick={pruefeKorrespondenz} disabled={probeLaeuft || (!probeMandat && !probeKontakt)}
                    style={{ background: (!probeMandat && !probeKontakt) ? '#cbd5e1' : C.navy, color: '#fff', border: 'none', borderRadius: 6, padding: '0.38rem 0.9rem', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer' }}>
                    {probeLaeuft ? 'Läuft…' : 'Je ein Abruf mit limit=1'}
                  </button>
                </div>
                <div style={{ fontSize: '0.7rem', color: C.muted, marginTop: 4 }}>
                  Es werden Statuscode und Feldnamen gemeldet, keine Betreffzeilen und keine Texte.
                </div>
                {probe && probe.fehler && (
                  <div style={{ marginTop: 7, fontSize: '0.78rem', color: '#991b1b' }}>{probe.fehler}</div>
                )}
                {probe && probe.proben && probe.proben.map((p, i) => (
                  <div key={i} style={{ marginTop: 7, background: p.ok ? '#ECFDF5' : '#FEF2F2', border: `1px solid ${p.ok ? '#a7f3d0' : '#fca5a5'}`, borderRadius: 7, padding: '0.5rem 0.7rem', fontSize: '0.76rem', lineHeight: 1.6, color: p.ok ? '#065f46' : '#991b1b' }}>
                    <div style={{ fontFamily: 'ui-monospace, monospace', fontSize: '0.72rem' }}>{p.pfad}</div>
                    <div><strong>HTTP {p.status === null ? 'keine Antwort' : p.status}</strong>{p.dauer_ms != null ? ` · ${p.dauer_ms} ms` : ''}{p.ok ? ` · ${p.total} Einträge insgesamt` : ''}</div>
                    {p.fehler && <div>{p.fehler}</div>}
                    {p.hinweis && <div>{p.hinweis}</div>}
                    {p.felder_aussen && <div>Antwort: {p.felder_aussen.join(', ')}</div>}
                    {p.felder_eintrag && <div>Eintrag: {p.felder_eintrag.join(', ')}</div>}
                    {p.fehlende_felder && p.fehlende_felder.length > 0 && (
                      <div style={{ color: '#92400e' }}>Erwartet, aber nicht geliefert: {p.fehlende_felder.join(', ')}</div>
                    )}
                    {p.unbekannte_felder && p.unbekannte_felder.length > 0 && (
                      <div style={{ color: C.muted }}>Zusätzlich geliefert, wird nicht angezeigt: {p.unbekannte_felder.join(', ')}</div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {!phalanx ? <div style={{ color: C.muted }}>Laden…</div> : (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem', marginBottom: '1rem' }}>
                <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: '0.9rem' }}>
                  <div style={{ fontSize: '0.72rem', color: C.muted, textTransform: 'uppercase' }}>Status</div>
                  <div style={{ fontSize: '0.95rem', fontWeight: 700, color: phalanx.configured ? '#166534' : '#b45309' }}>{phalanx.configured ? 'Konfiguriert' : 'Nicht konfiguriert'}</div>
                  {phalanx.configured ? (
                    <div style={{ fontSize: '0.72rem', color: C.muted, marginTop: 4, wordBreak: 'break-all' }}>{phalanx.base_url}</div>
                  ) : (
                    <div style={{ fontSize: '0.72rem', color: C.muted, marginTop: 4 }}>
                      Es fehlt in Railway:
                      <ul style={{ margin: '4px 0 0', paddingLeft: '1.1rem' }}>
                        {(phalanx.fehlend || []).map(v => <li key={v} style={{ fontFamily: 'ui-monospace, monospace', color: '#b45309' }}>{v}</li>)}
                      </ul>
                      {(phalanx.fehlend || []).length === 0 && <span>Alle Variablen gesetzt, aber noch nicht neu gestartet?</span>}
                    </div>
                  )}
                </div>
                <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: '0.9rem' }}>
                  <div style={{ fontSize: '0.72rem', color: C.muted, textTransform: 'uppercase' }}>Letzter Sync</div>
                  {phalanx.last_sync ? (
                    <>
                      <div style={{ fontSize: '0.95rem', fontWeight: 700, color: phalanx.last_sync.status === 'ok' ? '#166534' : (phalanx.last_sync.status === 'error' ? '#b91c1c' : '#b45309') }}>{phalanx.last_sync.status}</div>
                      <div style={{ fontSize: '0.72rem', color: C.muted, marginTop: 4 }}>gelesen {phalanx.last_sync.read_count} · neu {phalanx.last_sync.new_count} · angereichert {phalanx.last_sync.enriched_count} · mehrdeutig {phalanx.last_sync.ambiguous_count} · Fehler {phalanx.last_sync.error_count}</div>
                      {phalanx.last_sync.finished_at && <div style={{ fontSize: '0.7rem', color: '#aaa', marginTop: 2 }}>{new Date(phalanx.last_sync.finished_at).toLocaleString('de-DE')}</div>}
                    </>
                  ) : <div style={{ fontSize: '0.85rem', color: C.muted }}>noch kein Lauf</div>}
                </div>
                <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: '0.9rem' }}>
                  <div style={{ fontSize: '0.72rem', color: C.muted, textTransform: 'uppercase' }}>Warteschlange / Prüfung</div>
                  <div style={{ fontSize: '0.95rem', fontWeight: 700, color: C.navy }}>{phalanx.pending_writeback} Rückmeldungen offen</div>
                  <div style={{ fontSize: '0.72rem', color: C.muted, marginTop: 4 }}>{phalanx.open_reviews} Zuordnungen zu prüfen · Intervall {phalanx.interval_min} min</div>
                </div>
              </div>

              <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: '0.9rem', marginBottom: '1rem' }}>
                <div style={{ fontSize: '0.72rem', color: C.muted, textTransform: 'uppercase', marginBottom: 6 }}>Konfigurierte Segmente</div>
                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                  {(phalanx.tags || []).map(tg => <span key={tg} style={{ background: '#eef2ff', color: '#3730a3', borderRadius: 6, padding: '0.2rem 0.55rem', fontSize: '0.72rem', fontWeight: 600 }}>{tg}</span>)}
                </div>
              </div>

              {phalanxPing && (
                <div style={{ background: phalanxPing.ok ? '#f0fdf4' : '#fef2f2', border: `1px solid ${phalanxPing.ok ? '#bbf7d0' : '#fecaca'}`, borderRadius: 10, padding: '0.9rem', marginBottom: '1rem' }}>
                  <div style={{ fontSize: '0.82rem', fontWeight: 700, color: phalanxPing.ok ? '#166534' : '#b91c1c', marginBottom: 6 }}>{phalanxPing.ok ? 'Verbindung ok' : `Verbindung fehlgeschlagen: ${phalanxPing.error || ''}`}</div>
                  {phalanxPing.gesamt != null && (
                    <div style={{ fontSize: '0.78rem', color: C.text, fontWeight: 700 }}>Im Pool insgesamt: {phalanxPing.gesamt} Kontakte</div>
                  )}
                  {(phalanxPing.segments || []).map(s => (
                    <div key={s.tag} style={{ fontSize: '0.78rem', color: C.text }}>{s.tag}: {s.reachable ? (s.total != null ? `${s.total} Kontakte` : 'erreichbar') : `nicht erreichbar (${s.error || ''})`}</div>
                  ))}
                  {phalanxPing.hinweis && (
                    <div style={{ fontSize: '0.78rem', color: '#92400e', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, padding: '0.5rem 0.7rem', marginTop: 6 }}>
                      {phalanxPing.hinweis}
                      {phalanxPing.vorschlag && (
                        <div style={{ marginTop: 6 }}>
                          Vorschlag für <code>PHALANX_SYNC_TAGS</code>:
                          <div style={{ fontFamily: 'ui-monospace, monospace', background: '#fff', border: '1px solid #fde68a', borderRadius: 6, padding: '0.35rem 0.5rem', marginTop: 4, wordBreak: 'break-all' }}>{phalanxPing.vorschlag}</div>
                        </div>
                      )}
                    </div>
                  )}
                  {/* Die Namen, die der Pool wirklich führt. Ende der Raterei. */}
                  {(phalanxPing.verfuegbar || []).length > 0 && (
                    <div style={{ marginTop: 8 }}>
                      <div style={{ fontSize: '0.72rem', color: C.muted, textTransform: 'uppercase', marginBottom: 4 }}>Segmente im Pool</div>
                      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', maxHeight: 130, overflowY: 'auto' }}>
                        {phalanxPing.verfuegbar.map(t => (
                          <span key={t.name} style={{ background: '#fff', border: `1px solid ${C.border}`, borderRadius: 6, padding: '0.15rem 0.5rem', fontSize: '0.72rem', color: C.text }}>
                            {t.name} <span style={{ color: C.muted }}>{t.anzahl}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div style={{ marginTop: '0.5rem' }}>
                <h4 style={{ margin: '0 0 0.5rem', color: C.navy, fontSize: '0.9rem' }}>Zuordnung prüfen ({phalanxReviews.length})</h4>
                {phalanxReviews.length === 0 ? <div style={{ fontSize: '0.82rem', color: C.muted }}>Keine offenen Fälle.</div> : (
                  <div style={{ border: `1px solid ${C.border}`, borderRadius: 8, overflow: 'hidden' }}>
                    {phalanxReviews.map(r => (
                      <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', padding: '0.6rem 0.8rem', borderBottom: `1px solid ${C.border}` }}>
                        <div>
                          <div style={{ fontSize: '0.85rem', fontWeight: 600, color: C.text }}>{r.display_name || '(ohne Namen)'}</div>
                          <div style={{ fontSize: '0.72rem', color: C.muted }}>{r.email || 'keine E-Mail'}{r.linkedin_url ? ' · ' + r.linkedin_url : ''} · mehrdeutiger Name</div>
                        </div>
                        <button onClick={() => resolveReview(r.id)} style={{ background: '#e0f2fe', color: '#0369a1', border: 'none', padding: '0.3rem 0.7rem', borderRadius: 6, fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer' }}>Erledigt</button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* Sprint 4: Pipeline (Kanban-CRM): Status aus dem Zustandsautomaten, per Drag & Drop verschiebbar */}
      {activeTab === 'pipeline' && (
        <>
          <div style={{ fontSize: '0.78rem', color: C.muted, marginBottom: '0.75rem' }}>
            Karten per Drag & Drop zwischen den Spalten ziehen, um den Deal-Status zu ändern (nur erlaubte Übergänge). Klick öffnet das Deal-CRM.
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '0.75rem', alignItems: 'start' }}>
            {['draft', 'teaser_live', 'outreach', 'in_diligence', 'loi', 'closed', 'withdrawn'].map(status => {
              const deals = projects.filter(p => (p.deal_status || 'teaser_live') === status);
              const isValidTarget = dragDeal && (DEAL_TRANSITIONS[dragDeal.deal_status] || []).includes(status);
              const isOver = dragOverCol === status;
              return (
                <div
                  key={status}
                  onDragOver={(e) => { if (isValidTarget) { e.preventDefault(); setDragOverCol(status); } }}
                  onDragLeave={() => setDragOverCol(prev => prev === status ? null : prev)}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragDeal && isValidTarget) {
                      const proj = projects.find(p => p.id === dragDeal.id);
                      if (proj) moveDeal(proj, status);
                    }
                    setDragDeal(null); setDragOverCol(null);
                  }}
                  style={{
                    background: isOver ? '#eef6ff' : C.bg,
                    border: `1px ${dragDeal ? (isValidTarget ? 'dashed' : 'solid') : 'solid'} ${isOver ? C.accent : isValidTarget ? '#93c5fd' : C.border}`,
                    borderRadius: 6, padding: '0.6rem', minHeight: 80, transition: 'background 0.12s, border-color 0.12s',
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: '0.7rem', color: C.navy, letterSpacing: '0.05em', marginBottom: '0.5rem', display: 'flex', justifyContent: 'space-between' }}>
                    <span>{DEAL_STATUS_LABELS[status].toUpperCase()}</span>
                    <span style={{ color: C.muted }}>{deals.length}</span>
                  </div>
                  {deals.map(p => (
                    <div
                      key={p.id}
                      draggable
                      onDragStart={() => setDragDeal({ id: p.id, deal_status: p.deal_status || 'teaser_live' })}
                      onDragEnd={() => { setDragDeal(null); setDragOverCol(null); }}
                      onClick={() => setDealCrm(p)}
                      style={{
                        background: '#fff', border: `1px solid ${C.border}`, borderRadius: 6,
                        padding: '0.6rem', marginBottom: '0.5rem', cursor: 'grab',
                        boxShadow: '0 1px 2px rgba(13,27,54,0.05)',
                        opacity: dragDeal && dragDeal.id === p.id ? 0.5 : 1,
                      }}
                    >
                      <div style={{ fontWeight: 700, fontSize: '0.8rem', color: C.text, marginBottom: '0.2rem' }}>{p.codename}</div>
                      <div style={{ fontSize: '0.68rem', color: C.muted }}>
                        {p.mandate_type === 'fundraising' ? 'Fundraising' : 'M&A'} · {p.nda_count} Interessent{p.nda_count !== 1 ? 'en' : ''} · {p.approved_count} freigegeben
                      </div>
                    </div>
                  ))}
                  {deals.length === 0 && <div style={{ fontSize: '0.7rem', color: '#bbb', textAlign: 'center', padding: '0.5rem 0' }}>k. A.</div>}
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Nachfolge-Interessierte */}
      {activeTab === 'succession' && (
        <div>
          <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center', marginBottom: '1rem' }}>
            <input value={succFilter.q} onChange={e => setSuccFilter(s => ({ ...s, q: e.target.value }))} placeholder="Suche: Name, Firma, Branche, Region..."
              style={{ flex: 1, minWidth: 220, padding: '0.5rem 0.8rem', border: `1px solid ${C.border}`, borderRadius: 6, fontSize: '0.85rem' }} />
            <select value={succFilter.umsatz} onChange={e => setSuccFilter(s => ({ ...s, umsatz: e.target.value }))} style={{ padding: '0.5rem', border: `1px solid ${C.border}`, borderRadius: 6, fontSize: '0.82rem', background: '#fff' }}>
              <option value="">Umsatz: alle</option>
              <option value="<1">unter 1 Mio.</option><option value="1-3">1 bis 3 Mio.</option><option value="3-10">3 bis 10 Mio.</option><option value="10-30">10 bis 30 Mio.</option><option value=">30">über 30 Mio.</option>
            </select>
            <select value={succFilter.szenario} onChange={e => setSuccFilter(s => ({ ...s, szenario: e.target.value }))} style={{ padding: '0.5rem', border: `1px solid ${C.border}`, borderRadius: 6, fontSize: '0.82rem', background: '#fff' }}>
              <option value="">Szenario: alle</option>
              <option value="reine_beteiligung">Reine Beteiligung</option><option value="partnerschaft">Strategische Partnerschaft</option><option value="operative_fuehrung">Operative Führung</option><option value="andere">Andere</option>
            </select>
          </div>
          <div style={{ background: C.card, borderRadius: 6, overflow: 'hidden', border: `1px solid ${C.border}` }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.83rem' }}>
              <thead><tr style={{ background: C.bg }}>
                {['Name', 'Interesse', 'Branchenfokus', 'Region', 'Umsatz', 'Profil', ''].map(h => <th key={h} style={{ padding: '0.7rem 1rem', textAlign: 'left', fontWeight: 600, color: C.navy, fontSize: '0.72rem' }}>{h.toUpperCase()}</th>)}
              </tr></thead>
              <tbody>
                {succList.length === 0 && <tr><td colSpan={7} style={{ padding: '2.5rem', textAlign: 'center', color: C.muted }}>Keine Nachfolge-Interessierten gefunden.</td></tr>}
                {succList.map(u => (
                  <tr key={u.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                    <td style={{ padding: '0.7rem 1rem', fontWeight: 600, color: C.text }}>{[u.first_name, u.last_name].filter(Boolean).join(' ')}<div style={{ fontSize: '0.72rem', color: C.muted, fontWeight: 400 }}>{u.email}{u.company ? ' · ' + u.company : ''}</div></td>
                    <td style={{ padding: '0.7rem 1rem', color: '#555' }}>{u.succession_type === 'mit_beteiligung' ? 'Mit Beteiligung' : u.succession_type === 'ohne_beteiligung' ? 'Ohne Beteiligung' : 'k. A.'}</td>
                    <td style={{ padding: '0.7rem 1rem', color: '#555' }}>{(u.branchenfokus || []).slice(0, 3).join(', ') || 'k. A.'}</td>
                    <td style={{ padding: '0.7rem 1rem', color: '#555' }}>{[...(u.ziel_laender || []), ...(u.ziel_regionen || [])].slice(0, 3).join(', ') || 'k. A.'}</td>
                    <td style={{ padding: '0.7rem 1rem', color: '#555' }}>{u.umsatz_band || 'k. A.'}</td>
                    <td style={{ padding: '0.7rem 1rem' }}>{u.has_profile ? <span style={{ color: '#166534', fontWeight: 600, fontSize: '0.75rem' }}>gepflegt</span> : <span style={{ color: '#92400e', fontWeight: 600, fontSize: '0.75rem' }}>offen</span>}</td>
                    <td style={{ padding: '0.7rem 1rem', textAlign: 'right' }}><button onClick={() => openUserDetail(u.id)} style={{ background: '#fff', color: C.navy, border: `1px solid ${C.navy}`, borderRadius: 6, padding: '0.35rem 0.7rem', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer' }}>Details</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ fontSize: '0.78rem', color: C.muted, marginTop: '0.7rem' }}>{succList.length} Nachfolge-Interessierte. Das Nachfolge-Profil pflegen die Personen selbst; „gepflegt" heißt, es liegen Angaben vor.</div>
        </div>
      )}

      {/* Users Tab */}
      {activeTab === 'roles' && <RoleMatrix show={showMsg} />}

      {activeTab === 'tasks' && <TaskBoard show={showMsg} />}

      {activeTab === 'qa' && (
        <div>
          {/* Fragen, die per E-Mail oder Telefon kamen (v0.460). Ohne diesen
              Weg entstanden Q&A-Einträge nur, wenn jemand selbst auf der
              Plattform fragt, und das ist der seltenere Fall. */}
          {qaErfassenOffen
            ? <QaErfassen C={C} onFertig={() => { loadQuestions(); loadAll(); }} onAbbrechen={() => setQaErfassenOffen(false)} />
            : (
              <button onClick={() => setQaErfassenOffen(true)}
                style={{ background: C.navy, color: '#fff', border: 'none', borderRadius: 6, padding: '0.5rem 1.1rem', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer', marginBottom: '1rem' }}>
                Fragen erfassen
              </button>
            )}
          {!questions.length && (
            <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: '2.5rem', textAlign: 'center', color: C.muted }}>
              Keine Fragen von Interessenten.
            </div>
          )}
          {questions.map(q => (
            <div key={q.id} style={{
              background: C.card, border: `1px solid ${q.status !== 'answered' ? '#fcd34d' : C.border}`,
              borderRadius: 8, padding: '1rem', marginBottom: '0.8rem',
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.5rem' }}>
                <div style={{ fontSize: '0.8rem', color: C.muted }}>
                  <strong style={{ color: C.navy }}>{q.codename || 'Mandat'}</strong>
                  {' · '}{[q.first_name, q.last_name].filter(Boolean).join(' ')}
                  {q.company ? ` (${q.company})` : ''}
                  {' · '}{q.asked_at ? new Date(q.asked_at).toLocaleDateString('de-DE') : ''}
                  {q.herkunft ? ` · ${q.herkunft}` : ''}
                  {q.kategorie ? ` · ${q.kategorie}` : ''}
                  {q.verantwortlich_name ? ` · ${q.verantwortlich_name}` : ''}
                </div>
                {/* Vier Stände seit v0.460. Die Farbe sagt nur noch, ob etwas
                    offen ist; welcher Zwischenstand, sagt das Wort. */}
                <select value={q.status} onChange={e => pflegeQuestion(q.id, { status: e.target.value })}
                  style={{
                    background: q.status !== 'answered' ? '#fef3c7' : '#d1fae5',
                    color: q.status !== 'answered' ? '#92400e' : '#065f46',
                    border: 'none', padding: '0.15rem 0.5rem', borderRadius: 20, fontSize: '0.68rem', fontWeight: 700, cursor: 'pointer',
                  }}>
                  <option value="open">offen</option>
                  <option value="in_bearbeitung">in Bearbeitung</option>
                  <option value="zurueckgestellt">zurückgestellt</option>
                  <option value="answered" disabled={!q.answer}>beantwortet</option>
                </select>
              </div>
              <div style={{ fontSize: '0.9rem', color: C.navy, fontWeight: 600, marginBottom: '0.6rem' }}>{q.question}</div>
              {q.interne_notiz && (
                <div style={{ background: '#FFFBEB', border: '1px solid #fcd34d', borderRadius: 6, padding: '0.4rem 0.6rem', fontSize: '0.78rem', color: '#78350f', marginBottom: '0.6rem', lineHeight: 1.5 }}>
                  Intern, nie für den Interessenten sichtbar: {q.interne_notiz}
                </div>
              )}
              {q.status !== 'answered' ? (
                <>
                  <textarea
                    value={answers[q.id] || ''}
                    onChange={e => setAnswers(a => ({ ...a, [q.id]: e.target.value }))}
                    rows={3}
                    placeholder="Antwort an den Interessenten…"
                    style={{ width: '100%', padding: '0.6rem', border: `1px solid ${C.border}`, borderRadius: 6, fontSize: '0.85rem', fontFamily: 'inherit', boxSizing: 'border-box', resize: 'vertical' }}
                  />
                  <div style={{ display: 'flex', gap: '1.2rem', flexWrap: 'wrap', margin: '0.6rem 0 0.2rem' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8rem', color: C.text, cursor: 'pointer' }}>
                      <input type="checkbox" checked={qaOpt(q.id).notify} onChange={e => setQaOpt(q.id, { notify: e.target.checked })} />
                      Antwort per E-Mail zustellen
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8rem', color: C.text, cursor: 'pointer' }}>
                      <input type="checkbox" checked={qaOpt(q.id).is_public} onChange={e => setQaOpt(q.id, { is_public: e.target.checked })} />
                      Im Mandat für alle Interessenten anzeigen (FAQ, Fragesteller bleibt anonym)
                    </label>
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem' }}>
                    <button onClick={() => answerQuestion(q.id)} disabled={!(answers[q.id] || '').trim()} style={{
                      background: (answers[q.id] || '').trim() ? C.navy : '#cbd5e1', color: '#fff',
                      border: 'none', borderRadius: 6, padding: '0.5rem 1.1rem', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer',
                    }}>{qaOpt(q.id).notify ? 'Antwort senden' : 'Antwort speichern'}</button>
                    <button onClick={() => deleteQuestion(q.id)} style={{
                      background: '#fff', color: '#dc2626', border: '1px solid #fecaca', borderRadius: 6,
                      padding: '0.5rem 0.9rem', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer',
                    }}>Löschen</button>
                  </div>
                </>
              ) : (
                <>
                  <div style={{ background: C.bg, borderRadius: 6, padding: '0.7rem 0.9rem', fontSize: '0.85rem', color: C.text }}>
                    {q.answer}
                  </div>
                  <div style={{ display: 'flex', gap: '0.9rem', alignItems: 'center', flexWrap: 'wrap', marginTop: '0.6rem' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8rem', color: C.text, cursor: 'pointer' }}>
                      <input type="checkbox" checked={q.is_public === 1} onChange={e => toggleQaPublic(q.id, e.target.checked)} />
                      Im Mandat für alle Interessenten sichtbar
                    </label>
                    {q.is_public === 1 && (
                      <span style={{ background: '#dbeafe', color: '#1e40af', padding: '0.1rem 0.5rem', borderRadius: 20, fontSize: '0.68rem', fontWeight: 700 }}>FAQ</span>
                    )}
                    <button onClick={() => deleteQuestion(q.id)} style={{
                      background: 'none', border: 'none', color: '#dc2626', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer', padding: 0,
                    }}>Löschen</button>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      )}

      {activeTab === 'templates' && <TemplateAdmin show={showMsg} />}

      {activeTab === 'mails' && <MailOutbox show={showMsg} />}

      {activeTab === 'contacts' && (
        <div style={{ background: C.card, borderRadius: 6, overflow: 'hidden', border: `1px solid ${C.border}` }}>
          <div style={{ padding: '0.9rem 1rem', borderBottom: `1px solid ${C.border}`, background: C.bg, display: 'flex', gap: '0.8rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              value={contactSearch}
              onChange={e => setContactSearch(e.target.value)}
              placeholder="Kontakt suchen (Name, E-Mail, Unternehmen)…"
              style={{ flex: 1, minWidth: 240, maxWidth: 420, padding: '0.5rem 0.75rem', border: `1px solid ${C.border}`, borderRadius: 6, fontSize: '0.83rem', outline: 'none', boxSizing: 'border-box' }}
            />
            <span style={{ fontSize: '0.78rem', color: C.muted }}>{crmContacts.length} Kontakt(e) · Klick öffnet die 360°-Ansicht</span>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.83rem' }}>
              <thead>
                <tr style={{ background: C.bg, textAlign: 'left', color: C.muted, fontSize: '0.7rem', textTransform: 'uppercase' }}>
                  <th style={{ padding: '0.6rem 1rem' }}>Name</th>
                  <th style={{ padding: '0.6rem' }}>Unternehmen</th>
                  <th style={{ padding: '0.6rem' }}>Einwilligung</th>
                  <th style={{ padding: '0.6rem' }}>Mandate</th>
                  <th style={{ padding: '0.6rem' }}>Letzte Ansprache</th>
                  <th style={{ padding: '0.6rem' }}>Konto</th>
                </tr>
              </thead>
              <tbody>
                {crmContacts.map(k => {
                  const blocked = k.consent_status === 'opt_out' || k.contact_status === 'do_not_contact';
                  return (
                    <tr key={k.id} onClick={() => setDrawerContact(k.id)}
                        style={{ borderTop: `1px solid ${C.border}`, cursor: 'pointer' }}>
                      <td style={{ padding: '0.6rem 1rem' }}>
                        <div style={{ fontWeight: 700, color: C.navy }}>
                          {k.is_decision_maker === 1 ? 'Entscheider · ' : ''}{[k.title, k.first_name, k.last_name].filter(Boolean).join(' ')}
                        </div>
                        <div style={{ color: C.muted, fontSize: '0.75rem' }}>{k.email || 'k. A.'}</div>
                      </td>
                      <td style={{ padding: '0.6rem', color: C.muted }}>{k.companies || 'k. A.'}</td>
                      <td style={{ padding: '0.6rem' }}>
                        {blocked
                          ? <span style={{ background: '#fee2e2', color: '#991b1b', padding: '0.1rem 0.45rem', borderRadius: 10, fontSize: '0.7rem', fontWeight: 700 }}>Widerspruch</span>
                          : k.consent_status === 'opt_in'
                            ? <span style={{ background: '#d1fae5', color: '#065f46', padding: '0.1rem 0.45rem', borderRadius: 10, fontSize: '0.7rem', fontWeight: 700 }}>erteilt</span>
                            : <span style={{ background: '#fef3c7', color: '#92400e', padding: '0.1rem 0.45rem', borderRadius: 10, fontSize: '0.7rem', fontWeight: 700 }}>offen</span>}
                      </td>
                      <td style={{ padding: '0.6rem', color: C.muted }}>{k.deals || 0}</td>
                      <td style={{ padding: '0.6rem', color: C.muted }}>{k.last_mail ? new Date(k.last_mail).toLocaleDateString('de-DE') : 'k. A.'}</td>
                      <td style={{ padding: '0.6rem', color: k.user_id ? '#059669' : C.muted, fontWeight: k.user_id ? 700 : 400 }}>{k.user_id ? 'aktiv' : 'k. A.'}</td>
                    </tr>
                  );
                })}
                {!crmContacts.length && (
                  <tr><td colSpan={6} style={{ padding: '2rem', textAlign: 'center', color: C.muted }}>Keine Kontakte gefunden.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {drawerContact && (
        <ContactDrawer
          contactId={drawerContact}
          onClose={() => setDrawerContact(null)}
          onChanged={loadCrmContacts}
          show={showMsg}
        />
      )}

      {activeTab === 'users' && signupSources.length > 0 && (
        <div style={{ background: C.card, borderRadius: 6, border: `1px solid ${C.border}`, padding: '0.9rem 1rem', marginBottom: '1rem' }}>
          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '0.6rem' }}>Registrierungen nach Herkunft</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
            {signupSources.map(s => {
              const isLi = s.source === 'linkedin';
              return (
                <div key={s.source} style={{ border: `1px solid ${isLi ? '#174a6a' : C.border}`, background: isLi ? '#EDF4FA' : '#fff', borderRadius: 8, padding: '0.5rem 0.8rem', minWidth: 110 }}>
                  <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 700, textTransform: 'capitalize' }}>{s.source}</div>
                  <div style={{ fontSize: '1.3rem', fontWeight: 800, color: '#14314F' }}>{s.total}</div>
                  <div style={{ fontSize: '0.68rem', color: '#94a3b8' }}>{s.last_30d} in 30 Tagen</div>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {activeTab === 'users' && (
        <div style={{ background: C.card, borderRadius: 6, overflow: 'hidden', border: `1px solid ${C.border}` }}>
          {/* Nutzer-Suche */}
          <div style={{ padding: '0.9rem 1rem', borderBottom: `1px solid ${C.border}`, background: C.bg }}>
            <input
              value={userSearch}
              onChange={e => setUserSearch(e.target.value)}
              placeholder="Suchen nach Name, E-Mail, Firma oder Rolle…"
              style={{ width: '100%', maxWidth: 380, padding: '0.5rem 0.75rem', border: `1px solid ${C.border}`, borderRadius: 6, fontSize: '0.83rem', outline: 'none', boxSizing: 'border-box' }}
            />
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
            <thead>
              <tr style={{ background: C.bg }}>
                {['Name', 'Rolle', 'Status', 'NDAs', 'Registriert', 'Aktionen'].map(h => (
                  <th key={h} style={{ padding: '0.75rem 1rem', textAlign: 'left', fontWeight: 600, color: C.navy, fontSize: '0.75rem' }}>{h.toUpperCase()}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {users.filter(u => {
                if (!userSearch.trim()) return true;
                const q = userSearch.toLowerCase();
                return [u.first_name, u.last_name, u.email, u.company, u.role].filter(Boolean).some(v => String(v).toLowerCase().includes(q));
              }).map(u => (
                <tr key={u.id} style={{ borderBottom: `1px solid ${C.border}`, background: u.is_approved ? 'transparent' : '#fffbeb' }}>
                  <td style={{ padding: '0.75rem 1rem' }}>
                    <div
                      onClick={() => openContactForUser(u)}
                      title="Kontakt öffnen (Stammdaten, Mandate, Aktivitäten)"
                      style={{ fontWeight: 700, color: C.accent, fontSize: '0.85rem', cursor: 'pointer' }}>
                      {u.first_name} {u.last_name}
                    </div>
                    <div style={{ color: C.muted, fontSize: '0.72rem' }}>{u.email}</div>
                    {/* Firma: bevorzugt über die CRM-Verknüpfung (stabile ID),
                        sonst als Suche über den bei der Registrierung getippten Text */}
                    {(u.crm_company_id || u.company) && (
                      <div style={{ color: C.muted, fontSize: '0.7rem' }}>
                        {u.crm_company_id ? (
                          <>
                            <button onClick={() => navigate(`/crm?company=${u.crm_company_id}`)}
                              title="Verknüpftes Unternehmen im CRM öffnen"
                              style={{ background: 'none', border: 'none', padding: 0, color: '#1D4E89', cursor: 'pointer', fontSize: '0.7rem', fontWeight: 700, textDecoration: 'underline' }}>
                              {u.crm_company_name}
                            </button>
                            {u.company && u.company.trim() && u.company.trim() !== (u.crm_company_name || '').trim() && (
                              <span title={`Bei der Registrierung angegeben: ${u.company}`} style={{ color: '#b45309', marginLeft: 4 }}>
                                (angegeben: {u.company})
                              </span>
                            )}
                          </>
                        ) : (
                          <button onClick={() => navigate(`/crm?q=${encodeURIComponent(u.company)}`)}
                            title="Noch nicht mit einem CRM-Unternehmen verknüpft. Klick sucht nach dem Namen."
                            style={{ background: 'none', border: 'none', padding: 0, color: C.muted, cursor: 'pointer', fontSize: '0.7rem', textDecoration: 'underline dotted' }}>
                            {u.company}
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                  <td style={{ padding: '0.75rem 1rem' }}>
                    <select
                      value={u.role}
                      onChange={e => changeRole(u, e.target.value)}
                      disabled={u.id === user?.id}
                      title={u.id === user?.id ? 'Die eigene Rolle kann nicht geändert werden.' : 'Rolle ändern'}
                      style={{
                        background: '#fff', color: C.navy, border: `1px solid ${C.border}`, borderRadius: 6,
                        padding: '0.25rem 0.4rem', fontSize: '0.75rem', fontWeight: 700,
                        cursor: u.id === user?.id ? 'default' : 'pointer',
                      }}>
                      {(roleList.length
                        ? roleList.map(r => [r.key, r.label])
                        : [['super_admin', 'Administrator'], ['tenant_owner', 'Mandanten-Eigentümer'], ['advisor', 'Berater'],
                           ['assistant', 'Assistenz'], ['analyst', 'Analyst (nur lesen)'], ['buyer', 'Käufer'], ['seller', 'Verkäufer']]
                      ).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </td>
                  <td style={{ padding: '0.75rem 1rem' }}>
                    {u.is_approved ? (
                      <span style={{ background: '#d1fae5', color: '#065f46', padding: '0.2rem 0.55rem', borderRadius: 6, fontSize: '0.7rem', fontWeight: 600 }}>Freigegeben</span>
                    ) : (
                      <span style={{ background: '#fef3c7', color: '#92400e', padding: '0.2rem 0.55rem', borderRadius: 6, fontSize: '0.7rem', fontWeight: 600 }}>Ausstehend</span>
                    )}
                  </td>
                  <td style={{ padding: '0.75rem 1rem', color: '#555', textAlign: 'center' }}>{u.nda_count}</td>
                  <td style={{ padding: '0.75rem 1rem', color: C.muted, fontSize: '0.78rem' }}>{new Date(u.created_at).toLocaleDateString('de-DE')}</td>
                  <td style={{ padding: '0.75rem 1rem' }}>
                    <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                      <button onClick={() => openUserDetail(u.id)} style={{ background: C.bg, color: C.navy, border: `1px solid ${C.border}`, padding: '0.3rem 0.65rem', borderRadius: 5, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 600 }}>
                        Details
                      </button>
                      <a href={`mailto:${u.email}`} title="E-Mail schreiben"
                        style={{ background: '#fff', color: C.navy, border: `1px solid ${C.border}`, padding: '0.3rem 0.65rem', borderRadius: 5, fontSize: '0.72rem', fontWeight: 600, textDecoration: 'none' }}>
                        Mail
                      </a>
                      <button
                        onClick={() => navigate('/nachrichten', { state: { openPartner: u.id } })}
                        title="Chat auf der Plattform öffnen"
                        style={{ background: '#e0f2fe', color: '#0369a1', border: '1px solid #bae6fd', padding: '0.3rem 0.65rem', borderRadius: 5, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700 }}>
                        Chat
                      </button>
                      {/* Birdview: Plattform mit den Augen dieses Nutzers sehen (schreibgeschützt) */}
                      {u.is_active === 1 && u.role !== 'super_admin' && (
                        <button
                          onClick={() => birdview(u)}
                          title="Ansicht als dieser Nutzer (schreibgeschützt, wird protokolliert)"
                          style={{ background: '#fef3c7', color: '#92400e', border: '1px solid #fcd34d', padding: '0.3rem 0.65rem', borderRadius: 5, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700 }}>
                          Birdview
                        </button>
                      )}
                      {!u.is_approved && (
                        <button onClick={() => approveUser(u.id)} style={{ background: '#d1fae5', color: '#065f46', border: 'none', padding: '0.3rem 0.65rem', borderRadius: 5, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700 }}>
                          Freigeben
                        </button>
                      )}
                      {u.nda_offen > 0 && (
                        <button onClick={() => approveUser(u.id, true)}
                          title={`Zugang freigeben und die Vereinbarung für ${u.nda_offen_mandate || 'das Mandat'} zur Unterschrift freigeben`}
                          style={{ background: '#e0e7ff', color: '#3730a3', border: '1px solid #c7d2fe', padding: '0.3rem 0.65rem', borderRadius: 5, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700 }}>
                          Freigeben und NDA ({u.nda_offen_mandate || u.nda_offen})
                        </button>
                      )}
                      {u.is_active ? (
                        <button onClick={() => deactivateUser(u.id)} style={{ background: '#fef3c7', color: '#92400e', border: 'none', padding: '0.3rem 0.65rem', borderRadius: 5, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 600 }}>
                          Deaktivieren
                        </button>
                      ) : (
                        <button onClick={() => approveUser(u.id)} style={{ background: '#dbeafe', color: '#1d4ed8', border: 'none', padding: '0.3rem 0.65rem', borderRadius: 5, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 600 }}>
                          Aktivieren
                        </button>
                      )}
                      <button onClick={() => gdprDeleteUser(u.id, u.email)} title="DSGVO-Löschung (endgültig)" style={{ background: '#fee2e2', color: '#991b1b', border: '1px solid #fca5a5', padding: '0.3rem 0.65rem', borderRadius: 5, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700 }}>
                        Löschen
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Sprint 6: Bewertungs-Leads Tab */}
      {activeTab === 'leads' && (
        <div style={{ background: C.card, borderRadius: 6, overflow: 'hidden', border: `1px solid ${C.border}` }}>
          {valLeads.length === 0 ? (
            <div style={{ padding: '3rem', textAlign: 'center', color: C.muted }}>Noch keine Bewertungs-Leads. Sie entstehen, wenn Besucher über den öffentlichen Rechner (<code>/unternehmenswert</code>) einen PDF-Report anfordern.</div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
              <thead>
                <tr style={{ background: C.bg }}>
                  {['Name', 'E-Mail', 'Branche', 'Wert (Basis)', 'Datum'].map(h => (
                    <th key={h} style={{ padding: '0.75rem 1rem', textAlign: 'left', fontWeight: 600, color: C.navy, fontSize: '0.75rem' }}>{h.toUpperCase()}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {valLeads.map(l => (
                  <tr key={l.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                    <td style={{ padding: '0.75rem 1rem', fontWeight: 600, color: C.text }}>{l.lead_name || 'k. A.'}</td>
                    <td style={{ padding: '0.75rem 1rem' }}><a href={`mailto:${l.lead_email}`} style={{ color: C.navy }}>{l.lead_email}</a></td>
                    <td style={{ padding: '0.75rem 1rem', color: '#555', fontSize: '0.82rem' }}>{l.industry || l.nace_section}</td>
                    <td style={{ padding: '0.75rem 1rem', fontWeight: 600, color: C.text }}>{l.positive && l.corridor_base != null ? Math.round(l.corridor_base).toLocaleString('de-DE') + ' €' : 'n. b.'}</td>
                    <td style={{ padding: '0.75rem 1rem', color: C.muted, fontSize: '0.78rem' }}>{new Date(l.created_at).toLocaleString('de-DE')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Sprint 7: Ausführliche Bewertungen: Review */}
      {activeTab === 'detvals' && (
        <div>
          {detMsg && <div style={{ background: detMsg.includes('Fehler') ? '#fee2e2' : '#d1fae5', borderRadius: 6, padding: '0.55rem 0.9rem', marginBottom: '0.85rem', fontSize: '0.82rem', color: detMsg.includes('Fehler') ? '#991b1b' : '#065f46' }}>{detMsg}</div>}
          {detVals.length === 0 ? (
            <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: '3rem', textAlign: 'center', color: C.muted }}>Noch keine ausführlichen Bewertungen. Sie entstehen, wenn registrierte Nutzer unter <code>/bewertung</code> eine Bewertung berechnen.</div>
          ) : (
            <div style={{ background: C.card, borderRadius: 6, overflow: 'hidden', border: `1px solid ${C.border}` }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem' }}>
                <thead><tr style={{ background: C.bg }}>
                  {['Titel', 'Eigentümer', 'Status', 'Wert (Basis)', 'Mandat', ''].map(h => <th key={h} style={{ padding: '0.7rem 1rem', textAlign: 'left', fontWeight: 600, color: C.navy, fontSize: '0.72rem' }}>{h.toUpperCase()}</th>)}
                </tr></thead>
                <tbody>
                  {detVals.map(r => (
                    <React.Fragment key={r.id}>
                      <tr style={{ borderBottom: `1px solid ${C.border}` }}>
                        <td style={{ padding: '0.7rem 1rem', fontWeight: 600, color: C.text }}>{r.title || '(ohne Titel)'}</td>
                        <td style={{ padding: '0.7rem 1rem', color: '#555' }}>{r.owner}<div style={{ fontSize: '0.72rem', color: C.muted }}>{r.owner_email}</div></td>
                        <td style={{ padding: '0.7rem 1rem' }}><span style={{ background: (r.status === 'reviewed' ? '#166534' : r.status === 'submitted' ? '#1D4E89' : '#64748B') + '18', color: r.status === 'reviewed' ? '#166534' : r.status === 'submitted' ? '#1D4E89' : '#64748B', fontWeight: 600, fontSize: '0.72rem', padding: '0.15rem 0.55rem', borderRadius: 20 }}>{r.status === 'reviewed' ? 'Geprüft' : r.status === 'submitted' ? 'Berechnet' : 'Entwurf'}</span></td>
                        <td style={{ padding: '0.7rem 1rem', fontWeight: 600 }}>{r.positive && r.corridor_base != null ? Math.round(r.corridor_base).toLocaleString('de-DE') + ' €' : (r.status === 'draft' ? 'k. A.' : 'n. b.')}</td>
                        <td style={{ padding: '0.7rem 1rem', color: '#555' }}>{r.codename || 'k. A.'}</td>
                        <td style={{ padding: '0.7rem 1rem', textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {r.status !== 'draft' && <button onClick={() => downloadDetPdf(r.id)} style={{ background: C.bg, color: C.navy, border: `1px solid ${C.border}`, borderRadius: 6, padding: '0.35rem 0.7rem', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer', marginRight: 6 }}>PDF</button>}
                          <button onClick={() => openDetVal(r)} style={{ background: detOpen === r.id ? C.navy : '#fff', color: detOpen === r.id ? '#fff' : C.navy, border: `1px solid ${C.navy}`, borderRadius: 6, padding: '0.35rem 0.7rem', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer' }}>{detOpen === r.id ? 'Schließen' : 'Prüfen'}</button>
                        </td>
                      </tr>
                      {detOpen === r.id && detReview.full && (
                        <tr><td colSpan={6} style={{ padding: '1rem 1.25rem', background: C.bg, borderBottom: `1px solid ${C.border}` }}>
                          {detReview.full.results && detReview.full.results.corridor ? (
                            <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap', fontSize: '0.8rem', color: '#334155', marginBottom: '0.9rem' }}>
                              <span><strong>Korridor:</strong> {['conservative','base','optimistic'].map(k => Math.round(detReview.full.results.corridor[k]).toLocaleString('de-DE')).join(' / ')} €</span>
                              <span><strong>Multiple:</strong> {String(detReview.full.results.methods.multiple.chosenMultiple).replace('.', ',')}×</span>
                              <span><strong>Kapitaldienst:</strong> {detReview.full.results.affordability.verdict}</span>
                              <span><strong>bereinigtes EBIT:</strong> {Math.round(detReview.full.results.inputsSummary.adjustedEbit).toLocaleString('de-DE')} €</span>
                            </div>
                          ) : <div style={{ fontSize: '0.8rem', color: C.muted, marginBottom: '0.9rem' }}>Noch nicht berechnet (Entwurf).</div>}
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', alignItems: 'end' }}>
                            <div>
                              <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#334155', display: 'block', marginBottom: 4 }}>Mandat zuordnen (optional)</label>
                              <select value={detReview.project_id} onChange={e => setDetReview(s => ({ ...s, project_id: e.target.value }))} style={{ width: '100%', padding: '0.5rem', border: `1px solid ${C.border}`, borderRadius: 6, fontSize: '0.82rem' }}>
                                <option value="">, kein Mandat, </option>
                                {projects.map(p => <option key={p.id} value={p.id}>{p.codename}</option>)}
                              </select>
                            </div>
                            <div>
                              <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#334155', display: 'block', marginBottom: 4 }}>Kommentar (Review)</label>
                              <input value={detReview.comment} onChange={e => setDetReview(s => ({ ...s, comment: e.target.value }))} placeholder="Anmerkung zur Bewertung" style={{ width: '100%', padding: '0.5rem', border: `1px solid ${C.border}`, borderRadius: 6, fontSize: '0.82rem', boxSizing: 'border-box' }} />
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.9rem' }}>
                            <button onClick={() => saveDetReview(r.id, false)} style={{ padding: '0.5rem 1rem', border: `1px solid ${C.navy}`, background: '#fff', color: C.navy, borderRadius: 6, fontWeight: 600, fontSize: '0.8rem', cursor: 'pointer' }}>Speichern</button>
                            {r.status !== 'reviewed' && <button onClick={() => saveDetReview(r.id, true)} style={{ padding: '0.5rem 1rem', border: 'none', background: '#166534', color: '#fff', borderRadius: 6, fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer' }}>Als geprüft markieren</button>}
                          </div>
                        </td></tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Sprint 6.1: Multiples-Pflege (Branche × Größenklasse) */}
      {activeTab === 'multiples' && (
        <div>
          <div style={{ background: '#EDF4FA', border: `1px solid ${C.border}`, borderRadius: 6, padding: '0.9rem 1.1rem', marginBottom: '1rem', fontSize: '0.82rem', color: '#334155', lineHeight: 1.5 }}>
            EBIT-Multiples je Branche und Größenklasse (Micro &lt; 5 Mio. €, Small 5–50 Mio. €, Mid &gt; 50 Mio. € Umsatz). Der Rechner wählt die Größenklasse automatisch anhand des Ø-Umsatzes. Werte als „von–bis". Quelle: <strong>DUB KMU-Multiples (Q2/2026)</strong>. Änderungen wirken sofort auf neue Bewertungen.
          </div>
          {multMsg && <div style={{ background: multMsg.startsWith('Fehler') ? '#fee2e2' : '#d1fae5', borderRadius: 6, padding: '0.55rem 0.9rem', marginBottom: '0.85rem', fontSize: '0.82rem', color: multMsg.startsWith('Fehler') ? '#991b1b' : '#065f46' }}>{multMsg}</div>}
          <div style={{ background: C.card, borderRadius: 6, overflowX: 'auto', border: `1px solid ${C.border}` }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem', minWidth: 820 }}>
              <thead>
                <tr style={{ background: C.bg }}>
                  <th style={{ padding: '0.6rem 0.8rem', textAlign: 'left', fontWeight: 600, color: C.navy, fontSize: '0.72rem' }}>BRANCHE</th>
                  {['MICRO', 'SMALL', 'MID'].map(h => (
                    <th key={h} colSpan={2} style={{ padding: '0.6rem 0.4rem', textAlign: 'center', fontWeight: 600, color: C.navy, fontSize: '0.72rem', borderLeft: `1px solid ${C.border}` }}>{h}</th>
                  ))}
                  <th colSpan={2} style={{ padding: '0.6rem 0.4rem', textAlign: 'center', fontWeight: 600, color: C.navy, fontSize: '0.72rem', borderLeft: `1px solid ${C.border}` }}>UMSATZ-×</th>
                  <th style={{ padding: '0.6rem 0.4rem' }}></th>
                </tr>
                <tr style={{ background: C.bg }}>
                  <th style={{ padding: '0 0.8rem 0.5rem', textAlign: 'left', fontWeight: 400, color: C.muted, fontSize: '0.66rem' }}>EBIT-Multiple (von–bis)</th>
                  {['von', 'bis', 'von', 'bis', 'von', 'bis', 'von', 'bis'].map((h, i) => (
                    <th key={i} style={{ padding: '0 0.3rem 0.5rem', textAlign: 'center', fontWeight: 400, color: C.muted, fontSize: '0.66rem', borderLeft: i % 2 === 0 ? `1px solid ${C.border}` : 'none' }}>{h}</th>
                  ))}
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {valMultiples.map(row => {
                  const ed = multEdits[row.id] || {};
                  const val = (f) => ed[f] !== undefined ? ed[f] : row[f];
                  const dirty = Object.keys(ed).length > 0;
                  const cell = (f, i) => (
                    <td style={{ padding: '0.3rem', textAlign: 'center', borderLeft: i % 2 === 0 ? `1px solid ${C.border}` : 'none' }}>
                      <input value={val(f)} onChange={e => editMult(row.id, f, e.target.value)} inputMode="decimal"
                        style={{ width: 46, padding: '0.3rem 0.2rem', textAlign: 'center', border: `1px solid ${ed[f] !== undefined ? C.steel : C.border}`, borderRadius: 5, fontSize: '0.78rem', outline: 'none' }} />
                    </td>
                  );
                  return (
                    <tr key={row.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                      <td style={{ padding: '0.4rem 0.8rem', fontWeight: 600, color: C.text, fontSize: '0.78rem' }}>{row.label}</td>
                      {cell('micro_ebit_min', 0)}{cell('micro_ebit_max', 1)}
                      {cell('small_ebit_min', 2)}{cell('small_ebit_max', 3)}
                      {cell('mid_ebit_min', 4)}{cell('mid_ebit_max', 5)}
                      {cell('revenue_multiple_min', 6)}{cell('revenue_multiple_max', 7)}
                      <td style={{ padding: '0.3rem 0.6rem', textAlign: 'right' }}>
                        <button onClick={() => saveMult(row)} disabled={!dirty || multSaving === row.id}
                          style={{ padding: '0.35rem 0.8rem', background: dirty ? C.navy : C.border, color: dirty ? '#fff' : C.muted, border: 'none', borderRadius: 5, fontSize: '0.72rem', fontWeight: 600, cursor: dirty ? 'pointer' : 'default' }}>
                          {multSaving === row.id ? '…' : 'Speichern'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Feedback-Tab */}
      {activeTab === 'feedback' && (
        <div style={{ background: C.card, borderRadius: 6, overflow: 'hidden', border: `1px solid ${C.border}` }}>
          {feedbackList.length === 0 ? (
            <div style={{ padding: '3rem', textAlign: 'center', color: C.muted }}>Noch kein Feedback. Käufer/Verkäufer können über die Seite <code>/feedback</code> Wünsche senden.</div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.86rem' }}>
              <thead><tr style={{ background: C.bg }}>
                {['Von', 'Kategorie', 'Nachricht', 'Status', 'Datum', ''].map(h => <th key={h} style={{ padding: '0.7rem 1rem', textAlign: 'left', fontWeight: 600, color: C.navy, fontSize: '0.72rem' }}>{h.toUpperCase()}</th>)}
              </tr></thead>
              <tbody>
                {feedbackList.map(f => (
                  <tr key={f.id} style={{ borderBottom: `1px solid ${C.border}`, verticalAlign: 'top' }}>
                    <td style={{ padding: '0.7rem 1rem' }}>{f.user_name || 'k. A.'}<div style={{ fontSize: '0.72rem', color: C.muted }}>{f.user_email} · {f.role === 'seller' ? 'Verkäufer' : f.role === 'buyer' ? 'Käufer' : f.role}</div></td>
                    <td style={{ padding: '0.7rem 1rem', color: '#555' }}>{{ idea: 'Idee', change: 'Änderung', bug: 'Fehler', other: 'Sonstiges' }[f.category] || f.category}</td>
                    <td style={{ padding: '0.7rem 1rem', color: C.text, maxWidth: 380 }}>{f.message}</td>
                    <td style={{ padding: '0.7rem 1rem' }}>
                      <select value={f.status} onChange={e => setFeedbackStatus(f.id, e.target.value)} style={{ padding: '0.3rem', border: `1px solid ${C.border}`, borderRadius: 6, fontSize: '0.76rem' }}>
                        {[['open', 'Offen'], ['planned', 'Geplant'], ['done', 'Umgesetzt'], ['declined', 'Abgelehnt']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select>
                    </td>
                    <td style={{ padding: '0.7rem 1rem', color: C.muted, fontSize: '0.76rem', whiteSpace: 'nowrap' }}>{new Date(f.created_at).toLocaleDateString('de-DE')}</td>
                    <td style={{ padding: '0.7rem 1rem' }}>
                      <button onClick={() => deleteFeedback(f.id)} title="Feedback löschen" style={{
                        background: 'none', border: 'none', color: '#dc2626', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer', padding: 0,
                      }}>Löschen</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Changelog-Tab */}
      {activeTab === 'berichte' && (
        <div style={{ display: 'grid', gap: '1.5rem' }}>
          {berichtMsg && (
            <div style={{ background: '#f4f6f7', borderLeft: '3px solid #c9a96e', padding: '0.7rem 1rem', fontSize: '0.85rem' }}>
              {berichtMsg}
            </div>
          )}

          {/* ── Was jemand getan hat (v0.524) ──────────────────────────────
              Der Einsichtsbericht zeigt den Datenraum je Mandat. Hier geht es
              um die einzelne Person über alles hinweg: Seiten, Dokumente,
              Mails, Antworten, Unterschriften, nach Zeit sortiert. */}
          <div style={CARD}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: '0.3rem' }}>
              <div style={{ fontWeight: 700, color: C.navy, fontSize: '0.95rem' }}>Was jemand getan hat</div>
              <button onClick={ladeSpurListe}
                style={{ background: '#fff', border: '1px solid #ddd', borderRadius: 7, padding: '0.35rem 0.8rem', fontSize: '0.78rem', fontWeight: 700, color: C.navy, cursor: 'pointer' }}>
                Laden
              </button>
            </div>
            <p style={{ fontSize: '0.8rem', color: '#777', marginBottom: '0.9rem', lineHeight: 1.6 }}>
              Je Person alle Spuren an einer Stelle. Dokumente stehen mit Namen da, nicht als Zahl:
              „14 Dateien geöffnet" ist eine andere Auskunft als „hat die Kundenliste heruntergeladen,
              sonst nichts". Abgewiesene Versuche zählen eigens. Viele Zugriffe sind kein Verdacht,
              sondern die häufigste Form von Interesse. Jeder Blick in eine Spur steht im Prüfpfad.
            </p>

            {!spurListe && <div style={{ fontSize: '0.82rem', color: '#999' }}>Noch nicht geladen.</div>}

            {spurListe && !spur && (
              <div style={{ maxHeight: 360, overflow: 'auto' }}>
                {spurListe.map((n) => (
                  <div key={n.id} style={{ display: 'flex', gap: 10, alignItems: 'baseline', fontSize: '0.76rem', color: '#444', padding: '0.35rem 0', borderBottom: '1px solid #f1f1f1' }}>
                    <span style={{ minWidth: 130, color: '#777' }}>
                      {n.ansichten} angesehen · {n.downloads} geladen
                    </span>
                    <span style={{ flex: 1 }}>
                      <strong>{n.name}</strong>{n.firma ? ` · ${n.firma}` : ''}
                      <span style={{ color: '#777' }}> · {n.klicks} Seitenaufrufe</span>
                    </span>
                    <button onClick={() => ladeSpur(n.id)}
                      style={{ background: 'none', border: 'none', color: '#1e3a5f', fontSize: '0.74rem', textDecoration: 'underline', cursor: 'pointer' }}>
                      Spur ansehen
                    </button>
                  </div>
                ))}
              </div>
            )}

            {spur && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, marginBottom: '0.6rem' }}>
                  <div style={{ fontWeight: 700, color: C.navy }}>
                    {spur.nutzer.name}
                    <span style={{ fontWeight: 400, color: '#777', fontSize: '0.8rem' }}>
                      {spur.nutzer.firma ? ` · ${spur.nutzer.firma}` : ''} · {spur.nutzer.email}
                    </span>
                  </div>
                  <button onClick={() => setSpur(null)}
                    style={{ background: 'none', border: 'none', color: '#1e3a5f', fontSize: '0.76rem', textDecoration: 'underline', cursor: 'pointer' }}>
                    zurück zur Liste
                  </button>
                </div>

                <div style={{ display: 'flex', gap: '1.4rem', flexWrap: 'wrap', marginBottom: '0.9rem' }}>
                  {[['Seitenaufrufe', spur.zahlen.klicks], ['angesehen', spur.zahlen.ansichten],
                    ['heruntergeladen', spur.zahlen.downloads], ['verschiedene Unterlagen', spur.zahlen.dokumente],
                    ['abgewiesen', spur.zahlen.abgewiesen], ['Mandate berührt', spur.zahlen.mandate]].map(([l, n]) => (
                    <div key={l}>
                      <div style={{ fontSize: '1.3rem', fontWeight: 700, color: l === 'abgewiesen' && n > 0 ? '#991b1b' : C.navy }}>{n}</div>
                      <div style={{ fontSize: '0.72rem', color: '#777' }}>{l}</div>
                    </div>
                  ))}
                </div>

                {spur.dokumente.length > 0 && (
                  <div style={{ marginBottom: '0.9rem' }}>
                    <div style={{ fontSize: '0.8rem', fontWeight: 700, color: C.navy, marginBottom: 4 }}>Welche Unterlagen</div>
                    <div style={{ maxHeight: 180, overflow: 'auto', border: '1px solid #eee', borderRadius: 7 }}>
                      {spur.dokumente.map((d, i) => (
                        <div key={i} style={{ display: 'flex', gap: 10, fontSize: '0.75rem', color: '#444', padding: '0.25rem 0.6rem', borderBottom: '1px solid #f6f6f6' }}>
                          <span style={{ minWidth: 86, color: d.downloads ? '#92400e' : '#777' }}>
                            {d.ansichten} gesehen{d.downloads ? `, ${d.downloads} geladen` : ''}
                          </span>
                          <span style={{ flex: 1 }}>
                            {d.mandat ? <span style={{ color: '#777' }}>{d.mandat} · </span> : null}{d.datei}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: C.navy, marginBottom: 4 }}>Der Verlauf</div>
                <div style={{ maxHeight: 320, overflow: 'auto', border: '1px solid #eee', borderRadius: 7 }}>
                  {spur.zeitleiste.map((z, i) => (
                    <div key={i} style={{ display: 'flex', gap: 10, fontSize: '0.74rem', color: z.abgewiesen ? '#991b1b' : '#444', padding: '0.25rem 0.6rem', borderBottom: '1px solid #f6f6f6' }}>
                      <span style={{ minWidth: 112, color: '#999' }}>
                        {new Date(z.wann).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                      </span>
                      <span style={{ flex: 1 }}>
                        {z.mandat ? <span style={{ color: '#777' }}>{z.mandat} · </span> : null}{z.was}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* ── Zustellung der Vertragsexemplare (v0.527) ──────────────────
              Steht vor dem Einsichtsbericht, weil es die Frage davor ist: Hat
              der Unterzeichner überhaupt sein Exemplar. */}
          <div style={CARD}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: '0.3rem' }}>
              <div style={{ fontWeight: 700, color: C.navy, fontSize: '0.95rem' }}>Haben alle ihr Vertragsexemplar</div>
              <button onClick={ladeZustellung}
                style={{ background: '#fff', border: '1px solid #ddd', borderRadius: 7, padding: '0.35rem 0.8rem', fontSize: '0.78rem', fontWeight: 700, color: C.navy, cursor: 'pointer' }}>
                Prüfen
              </button>
            </div>
            <p style={{ fontSize: '0.8rem', color: '#777', marginBottom: '0.9rem', lineHeight: 1.6 }}>
              Geprüft wird je online unterzeichneter Vereinbarung, ob die Mail mit dem Exemplar beim
              Unterzeichner angekommen ist. „Kein Versand verzeichnet" ist nicht dasselbe wie
              „gescheitert": im ersten Fall wurde nichts versucht, im zweiten hat es jemand versucht
              und es ging nicht. Die Vereinbarung selbst bleibt in beiden Fällen wirksam.
            </p>
            {!zustellung && <div style={{ fontSize: '0.82rem', color: '#999' }}>Noch nicht geprüft.</div>}
            {zustellung && (
              <>
                <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap', marginBottom: '0.9rem' }}>
                  {[['unterzeichnet', zustellung.zahlen.gesamt], ['zugestellt', zustellung.zahlen.zugestellt],
                    ['gescheitert', zustellung.zahlen.fehlgeschlagen],
                    ['kein Versand', zustellung.zahlen.kein_versand]].map(([l, n]) => (
                    <div key={l}>
                      <div style={{ fontSize: '1.4rem', fontWeight: 700, color: C.navy }}>{n}</div>
                      <div style={{ fontSize: '0.72rem', color: '#777' }}>{l}</div>
                    </div>
                  ))}
                </div>
                {zustellung.zahlen.offen === 0 && (
                  <div style={{ fontSize: '0.82rem', color: '#065f46' }}>
                    Jedes Exemplar ist angekommen.
                  </div>
                )}
                {(zustellung.zeilen || []).filter((z) => z.zustellung !== 'zugestellt').map((z) => (
                  <div key={z.nda_id} style={{ fontSize: '0.76rem', color: '#444', padding: '0.45rem 0', borderBottom: '1px solid #f1f1f1', lineHeight: 1.5, display: 'flex', gap: 10, alignItems: 'baseline' }}>
                    <span style={{ minWidth: 150, fontWeight: 700, color: z.zustellung === 'fehlgeschlagen' ? '#991b1b' : '#92400e' }}>
                      {z.zustellung === 'fehlgeschlagen' ? 'Zustellung gescheitert' : 'kein Versand verzeichnet'}
                    </span>
                    <span style={{ flex: 1 }}>
                      <strong>{z.name}</strong>{z.firma ? ` · ${z.firma}` : ''} · {z.codename}
                      <br />
                      <span style={{ color: '#777' }}>
                        {z.email} · unterzeichnet am {new Date(z.unterzeichnet_am).toLocaleDateString('de-DE')}
                        {z.versuche > 0 ? ` · ${z.versuche} Versuch${z.versuche === 1 ? '' : 'e'}` : ''}
                        {z.letzter_fehler ? ` · ${z.letzter_fehler}` : ''}
                        {z.zuordnung === 'betreff' ? ' · zugeordnet über den Betreff, nicht über die Kennung' : ''}
                      </span>
                    </span>
                    <button onClick={() => erneutZustellen(z)} disabled={zustelltLaeuft === z.nda_id}
                      style={{ background: C.navy, border: 'none', borderRadius: 7, padding: '0.3rem 0.7rem', fontSize: '0.72rem', fontWeight: 700, color: '#fff', cursor: 'pointer', whiteSpace: 'nowrap' }}>
                      {zustelltLaeuft === z.nda_id ? 'läuft' : 'Erneut zustellen'}
                    </button>
                  </div>
                ))}
              </>
            )}
          </div>

          {/* ── Einsichtsbericht (v0.518) ──────────────────────────────────
              Der Bericht steht noch vor „Was hängt", weil er die Frage davor
              beantwortet: Lohnt das Nachfassen überhaupt, oder hat die Person
              nie hineingesehen. */}
          <div style={CARD}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: '0.3rem' }}>
              <div style={{ fontWeight: 700, color: C.navy, fontSize: '0.95rem' }}>Wer hat hineingesehen</div>
              <button onClick={ladeEinsicht}
                style={{ background: '#fff', border: '1px solid #ddd', borderRadius: 7, padding: '0.35rem 0.8rem', fontSize: '0.78rem', fontWeight: 700, color: C.navy, cursor: 'pointer' }}>
                Prüfen
              </button>
            </div>
            <p style={{ fontSize: '0.8rem', color: '#777', marginBottom: '0.9rem', lineHeight: 1.6 }}>
              Gezählt wird nicht, wer etwas getan hat, sondern wer Zugang hat. Wer nie hineingesehen hat,
              bekommt deshalb eine Zeile mit einer Null statt gar keine. Dass jemand nicht hineingesehen
              hat, kann viele Gründe haben, von Urlaub bis zur Prüfung durch einen Berater.
            </p>
            {!einsicht && <div style={{ fontSize: '0.82rem', color: '#999' }}>Noch nicht geprüft.</div>}
            {einsicht && (
              <>
                <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap', marginBottom: '0.9rem' }}>
                  {[['haben Zugang', einsicht.mit_zugang], ['nie geöffnet', einsicht.nie_geoeffnet],
                    ['Anteil in Prozent', einsicht.anteil_nie],
                    ['begonnen und liegengelassen', einsicht.eingeschlafen]].map(([l, n]) => (
                    <div key={l}>
                      <div style={{ fontSize: '1.4rem', fontWeight: 700, color: C.navy }}>{n}</div>
                      <div style={{ fontSize: '0.72rem', color: '#777' }}>{l}</div>
                    </div>
                  ))}
                </div>
                {(einsicht.mandate || []).map((m) => (
                  <div key={m.project_id} style={{ marginBottom: '1rem' }}>
                    <div style={{ fontSize: '0.82rem', fontWeight: 700, color: C.navy, marginBottom: 5 }}>
                      {m.codename} · {m.mit_zugang} mit Zugang, davon {m.nie_geoeffnet} nie geöffnet
                      <span style={{ fontWeight: 400, color: '#777' }}> · {m.bestand} Unterlagen im Datenraum</span>
                    </div>
                    {m.personen.map((p) => {
                      const k = `${p.project_id}:${p.user_id}`;
                      return (
                        <div key={k} style={{ fontSize: '0.76rem', color: '#444', padding: '0.35rem 0', borderBottom: '1px solid #f1f1f1', lineHeight: 1.5 }}>
                          <div style={{ display: 'flex', gap: 10, alignItems: 'baseline' }}>
                            <span style={{ minWidth: 92, fontWeight: 700, color: p.nie_geoeffnet ? '#991b1b' : '#065f46' }}>
                              {p.nie_geoeffnet ? 'nie geöffnet' : `${p.dokumente} Unterlagen`}
                            </span>
                            <span style={{ flex: 1 }}>
                              <strong>{p.name}</strong>{p.firma ? ` · ${p.firma}` : ''}
                              {!p.nie_geoeffnet && (
                                <button onClick={() => ladeBereiche(p)}
                                  style={{ background: 'none', border: 'none', color: '#1e3a5f', fontSize: '0.72rem', textDecoration: 'underline', cursor: 'pointer', padding: '0 0 0 6px' }}>
                                  Bereiche
                                </button>
                              )}
                              <br />
                              <span style={{ color: '#777' }}>
                                Zugang seit {p.tage_mit_zugang} Tagen
                                {p.nie_geoeffnet
                                  ? ', seither kein Zugriff'
                                  : `, zuletzt vor ${p.tage_seit_einsicht} Tagen · ${p.ansichten} Ansichten, ${p.downloads} Downloads`}
                                {p.anteil_bestand !== null && !p.nie_geoeffnet ? ` · ${p.anteil_bestand} Prozent des Bestands berührt` : ''}
                              </span>
                            </span>
                          </div>
                          {bereiche[k] && bereiche[k].length > 0 && (
                            <div style={{ paddingLeft: 102, paddingTop: 4 }}>
                              {bereiche[k].map((b) => (
                                <span key={b.bereich} style={{ fontSize: '0.72rem', background: '#f4f6f7', border: '1px solid #e2e8f0', borderRadius: 20, padding: '2px 9px', marginRight: 5, display: 'inline-block', marginBottom: 3 }}>
                                  {b.bereich} · {b.ansichten + b.downloads}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </>
            )}
          </div>

          {/* ── Was hängt (v0.514) ────────────────────────────────────────
              Der Bericht steht bewusst oben. Bei FARADAY warten 201 Kontakte
              auf der Stufe Ansprache, der älteste seit 162 Tagen. Das ist die
              Zahl, die zuerst gesehen werden muss, und nicht die letzte. */}
          <div style={CARD}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: '0.3rem' }}>
              <div style={{ fontWeight: 700, color: C.navy, fontSize: '0.95rem' }}>Was hängt</div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <span style={{ fontSize: '0.74rem', color: '#777' }}>ohne Bewegung seit</span>
                <select value={haengtTage} onChange={(e) => { setHaengtTage(Number(e.target.value)); ladeHaengt(Number(e.target.value)); }}
                  style={{ border: '1px solid #ddd', borderRadius: 7, padding: '0.3rem 0.5rem', fontSize: '0.78rem' }}>
                  {[7, 14, 21, 30, 60, 90].map((t) => <option key={t} value={t}>{t} Tagen</option>)}
                </select>
                <button onClick={() => ladeHaengt()}
                  style={{ background: '#fff', border: '1px solid #ddd', borderRadius: 7, padding: '0.35rem 0.8rem', fontSize: '0.78rem', fontWeight: 700, color: C.navy, cursor: 'pointer' }}>
                  Prüfen
                </button>
              </div>
            </div>
            <p style={{ fontSize: '0.8rem', color: '#777', marginBottom: '0.9rem', lineHeight: 1.6 }}>
              Als Bewegung zählt alles, was an einem Vorgang geschehen ist: ein Stufenwechsel, eine Ansprache,
              eine Antwort, eine Unterschrift, ein Blick in den Datenraum. Wer abgesagt hat und wer noch auf die
              Freigabe des Inhabers wartet, steht nicht in der Liste.
            </p>
            {/* Der Entwurf (v0.517). Er steht offen da, nicht in einem Fenster
                über der Liste: Wer nachfasst, will beim Schreiben sehen, worauf
                er sich bezieht. */}
            {entwurf && (
              <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 10, padding: '0.9rem 1rem', marginBottom: '0.9rem' }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#92400e', marginBottom: 4 }}>
                  Nachfassen bei {entwurf.name || entwurf.email}
                </div>
                <div style={{ fontSize: '0.74rem', color: '#92400e', marginBottom: 8 }}>
                  Stufe {entwurf.stufe_name}. {entwurf.hinweis}
                </div>
                {!entwurf.erlaubt ? (
                  <div style={{ fontSize: '0.8rem', color: '#991b1b' }}>
                    {entwurf.grund} Es wird nichts versendet.
                  </div>
                ) : (
                  <>
                    <input value={entwurf.betreff} onChange={(e) => setEntwurf((s) => ({ ...s, betreff: e.target.value }))}
                      style={{ width: '100%', border: '1px solid #ddd', borderRadius: 7, padding: '0.35rem 0.6rem', fontSize: '0.8rem', marginBottom: 6 }} />
                    <textarea value={entwurf.text} onChange={(e) => setEntwurf((s) => ({ ...s, text: e.target.value }))}
                      rows={9}
                      style={{ width: '100%', border: '1px solid #ddd', borderRadius: 7, padding: '0.45rem 0.6rem', fontSize: '0.8rem', lineHeight: 1.6, resize: 'vertical', marginBottom: 6 }} />
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <button onClick={entwurfSenden} disabled={entwurfBusy}
                        style={{ background: entwurfBusy ? '#cbd5e1' : '#065f46', color: '#fff', border: 'none', borderRadius: 7, padding: '0.35rem 0.9rem', fontSize: '0.78rem', fontWeight: 700, cursor: entwurfBusy ? 'default' : 'pointer' }}>
                        {entwurfBusy ? 'Senden…' : 'Senden'}
                      </button>
                      <button onClick={() => setEntwurf(null)}
                        style={{ background: '#fff', border: '1px solid #ddd', borderRadius: 7, padding: '0.35rem 0.9rem', fontSize: '0.78rem', fontWeight: 700, color: C.navy, cursor: 'pointer' }}>
                        Verwerfen
                      </button>
                      <span style={{ fontSize: '0.72rem', color: '#92400e' }}>
                        Anrede und Unterschrift setzt die Plattform. Geht an {entwurf.email}.
                      </span>
                    </div>
                  </>
                )}
              </div>
            )}

            {!haengt && <div style={{ fontSize: '0.82rem', color: '#999' }}>Noch nicht geprüft.</div>}
            {haengt && (
              <>
                <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap', marginBottom: '0.9rem' }}>
                  {[['hängen', haengt.gesamt], ['von Vorgängen', haengt.beobachtet],
                    ['Anteil in Prozent', haengt.anteil], ['davon ohne jede Antwort', haengt.nie_geantwortet]].map(([l, n]) => (
                    <div key={l}>
                      <div style={{ fontSize: '1.4rem', fontWeight: 700, color: C.navy }}>{n}</div>
                      <div style={{ fontSize: '0.72rem', color: '#777' }}>{l}</div>
                    </div>
                  ))}
                </div>
                {(haengt.mandate || []).length === 0 && (
                  <div style={{ fontSize: '0.82rem', color: '#065f46' }}>Nichts hängt länger als {haengt.schwelle} Tage.</div>
                )}
                {(haengt.mandate || []).map((m) => (
                  <div key={m.project_id} style={{ marginBottom: '1rem' }}>
                    <div style={{ fontSize: '0.82rem', fontWeight: 700, color: C.navy, marginBottom: 5 }}>
                      {m.codename} · {m.personen.length}
                    </div>
                    {m.personen.slice(0, 40).map((p) => (
                      <div key={p.party_id} style={{ display: 'flex', gap: 10, alignItems: 'baseline', fontSize: '0.76rem', color: '#444', padding: '0.35rem 0', borderBottom: '1px solid #f1f1f1', lineHeight: 1.5 }}>
                        <span style={{ fontWeight: 700, color: '#92400e', minWidth: 62 }}>{p.tage_ohne_bewegung} Tage</span>
                        <span>
                          <strong>{p.name}</strong>
                          {p.contact_id ? (
                            <>
                              <button onClick={() => entwurfHolen(p)}
                                style={{ background: 'none', border: 'none', color: '#991b1b', fontSize: '0.72rem', fontWeight: 700, textDecoration: 'underline', cursor: 'pointer', padding: '0 0 0 6px' }}>
                                Nachfassen
                              </button>
                              <button onClick={() => { setActiveTab('crm'); setDrawerContact(p.contact_id); }}
                                style={{ background: 'none', border: 'none', color: '#1e3a5f', fontSize: '0.72rem', textDecoration: 'underline', cursor: 'pointer', padding: '0 0 0 6px' }}>
                                Akte
                              </button>
                            </>
                          ) : null}
                          <br />
                          <span style={{ color: '#777' }}>zuletzt: {p.letztes_ereignis}</span>
                        </span>
                      </div>
                    ))}
                    {m.personen.length > 40 && (
                      <div style={{ fontSize: '0.72rem', color: '#999', paddingTop: 5 }}>
                        und {m.personen.length - 40} weitere
                      </div>
                    )}
                  </div>
                ))}
              </>
            )}
          </div>

          {/* ── Wo fehlen Angaben (v0.509) ────────────────────────────────
              Eine Liste mit Namen statt einer Prozentzahl. Und daneben die
              Zahl derer, die man überhaupt fragen kann: eingewilligt,
              Adresse bekannt, und es fehlt etwas, das sie selbst wissen. */}
          <div style={CARD}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: '0.3rem' }}>
              <div style={{ fontWeight: 700, color: C.navy, fontSize: '0.95rem' }}>Wo Angaben fehlen</div>
              <div style={{ display: 'flex', gap: 6 }}>
                <input value={lueckenSuche} onChange={(e) => setLueckenSuche(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') ladeLuecken(lueckenSuche); }}
                  placeholder="Name oder Adresse"
                  style={{ border: '1px solid #ddd', borderRadius: 7, padding: '0.3rem 0.6rem', fontSize: '0.78rem', width: 160 }} />
                <button onClick={() => ladeLuecken(lueckenSuche)}
                  style={{ background: '#fff', border: '1px solid #ddd', borderRadius: 7, padding: '0.35rem 0.8rem', fontSize: '0.78rem', fontWeight: 700, color: C.navy, cursor: 'pointer' }}>
                  Prüfen
                </button>
              </div>
            </div>
            <p style={{ fontSize: '0.8rem', color: '#777', marginBottom: '0.9rem', lineHeight: 1.6 }}>
              Keine Prozentzahl, sondern die fehlenden Felder beim Namen. „Fragbar" heißt: Die Person hat
              eingewilligt, eine Adresse ist bekannt, und es fehlt etwas, das sie selbst weiß. Alles andere
              ist unsere Arbeit.
            </p>
            {!luecken && <div style={{ fontSize: '0.82rem', color: '#999' }}>Noch nicht geprüft.</div>}
            {luecken && (
              <>
                <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap', marginBottom: '0.9rem' }}>
                  {[['Kontakte mit Lücken', luecken.kontakte_gesamt], ['Firmen mit Lücken', luecken.firmen_gesamt], ['davon fragbar', luecken.fragbar]].map(([l, n]) => (
                    <div key={l}>
                      <div style={{ fontSize: '1.4rem', fontWeight: 700, color: C.navy }}>{n}</div>
                      <div style={{ fontSize: '0.72rem', color: '#777' }}>{l}</div>
                    </div>
                  ))}
                </div>
                {(luecken.haeufig || []).length > 0 && (
                  <div style={{ marginBottom: '0.9rem' }}>
                    <div style={{ fontSize: '0.76rem', color: '#777', marginBottom: 4 }}>Am häufigsten fehlt</div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {luecken.haeufig.slice(0, 8).map((h) => (
                        <span key={h.label} style={{ fontSize: '0.74rem', background: '#f4f6f7', border: '1px solid #e2e8f0', borderRadius: 20, padding: '2px 9px' }}>
                          {h.label} · <strong>{h.anzahl}</strong>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div>
                    <div style={{ fontSize: '0.8rem', fontWeight: 700, color: C.navy, marginBottom: 5 }}>Kontakte</div>
                    {(luecken.kontakte || []).slice(0, 25).map((k) => (
                      <label key={k.id} style={{ display: 'flex', gap: 7, alignItems: 'flex-start', fontSize: '0.76rem', color: '#444', padding: '0.35rem 0', borderBottom: '1px solid #f1f1f1', lineHeight: 1.5, cursor: 'pointer' }}>
                        <input type="checkbox" checked={stapel.kontakt.includes(k.id)} onChange={() => stapelUm('kontakt', k.id)} style={{ marginTop: 3 }} />
                        <span>
                          <strong>{k.name}</strong>{k.mandate ? ` · ${k.mandate} Mandat(e)` : ''}<br />
                          <span style={{ color: '#92400e' }}>{k.fehlt.join(', ')}</span>
                        </span>
                      </label>
                    ))}
                    {(luecken.kontakte || []).length > 0 && stapelLeiste('kontakt')}
                  </div>
                  <div>
                    <div style={{ fontSize: '0.8rem', fontWeight: 700, color: C.navy, marginBottom: 5 }}>Firmen</div>
                    {(luecken.firmen || []).slice(0, 25).map((f) => (
                      <label key={f.id} style={{ display: 'flex', gap: 7, alignItems: 'flex-start', fontSize: '0.76rem', color: '#444', padding: '0.35rem 0', borderBottom: '1px solid #f1f1f1', lineHeight: 1.5, cursor: 'pointer' }}>
                        <input type="checkbox" checked={stapel.firma.includes(f.id)} onChange={() => stapelUm('firma', f.id)} style={{ marginTop: 3 }} />
                        <span>
                          <strong>{f.name}</strong>{f.kontakte ? ` · ${f.kontakte} Kontakt(e)` : ''}<br />
                          <span style={{ color: '#92400e' }}>{f.fehlt.join(', ')}</span>
                        </span>
                      </label>
                    ))}
                    {(luecken.firmen || []).length > 0 && stapelLeiste('firma')}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* ── Zugang ohne Nachweis (v0.506) ─────────────────────────────
              Anlass war ein Interessent, dessen Ansicht „Zugang
              freigeschaltet" meldete und der daraufhin fragte, ob noch etwas
              fehle. Es fehlte die Unterschrift. Hier steht, bei wem noch. */}
          <div style={CARD}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: '0.3rem' }}>
              <div style={{ fontWeight: 700, color: C.navy, fontSize: '0.95rem' }}>Zugang ohne Nachweis</div>
              <button onClick={ladeOhneNachweis}
                style={{ background: '#fff', border: '1px solid #ddd', borderRadius: 7, padding: '0.35rem 0.8rem', fontSize: '0.78rem', fontWeight: 700, color: C.navy, cursor: 'pointer' }}>
                Prüfen
              </button>
            </div>
            <p style={{ fontSize: '0.8rem', color: '#777', marginBottom: '0.9rem', lineHeight: 1.6 }}>
              Wer hat Datenraum-Zugang, ohne dass eine unterschriebene Vertraulichkeitsvereinbarung vorliegt,
              weder online unterzeichnet noch als hinterlegtes Dokument? Es wird nur gemeldet. Was mit einer
              Freigabe geschieht, entscheiden Sie je Fall.
            </p>
            {!ohneNachweis && <div style={{ fontSize: '0.82rem', color: '#999' }}>Noch nicht geprüft.</div>}
            {ohneNachweis && ohneNachweis.gesamt === 0 && (
              <div style={{ fontSize: '0.82rem', color: '#065f46' }}>
                Zu jedem offenen Datenraum liegt eine unterschriebene Vereinbarung vor.
              </div>
            )}
            {ohneNachweis && ohneNachweis.gesamt > 0 && (
              <>
                <div style={{ fontSize: '0.82rem', color: '#92400e', fontWeight: 700, marginBottom: '0.6rem' }}>
                  {ohneNachweis.gesamt} Person(en) in {(ohneNachweis.mandate || []).length} Mandat(en).
                </div>
                {(ohneNachweis.mandate || []).map((m) => (
                  <div key={m.project_id} style={{ marginBottom: '0.9rem' }}>
                    <div style={{ fontWeight: 700, color: C.navy, fontSize: '0.85rem', marginBottom: 4 }}>
                      {m.codename} · {m.personen.length}
                    </div>
                    {m.personen.map((p) => (
                      <div key={`${m.project_id}-${p.user_id}`}
                        style={{ fontSize: '0.8rem', color: '#444', padding: '0.4rem 0.6rem', background: '#FFFBEB', border: '1px solid #fcd34d', borderRadius: 6, marginBottom: 4, lineHeight: 1.5 }}>
                        <strong>{p.name || p.email}</strong> · {p.email}<br />
                        <span style={{ color: '#92400e' }}>{p.hinweis}</span>
                        {/* v0.513: Aus dem Bericht heraus handeln. Vorher war jede
                            Zeile eine Sackgasse: Sie nannte den Fall und liess den
                            Leser damit allein. */}
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                          <button onClick={() => nachweisHandeln(p, 'anfordern')}
                            style={{ background: '#b45309', color: '#fff', border: 'none', borderRadius: 6, padding: '0.25rem 0.7rem', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}>
                            Vereinbarung anfordern
                          </button>
                          {p.contact_id && (
                            <a href={`/crm?contact=${p.contact_id}&tab=mandate`} target="_blank" rel="noreferrer"
                              style={{ background: '#fff', color: C.navy, border: '1px solid #ddd', borderRadius: 6, padding: '0.25rem 0.7rem', fontSize: '0.74rem', fontWeight: 700, textDecoration: 'none' }}>
                              Dokument hochlegen
                            </a>
                          )}
                          <button onClick={() => nachweisHandeln(p, 'entziehen')}
                            style={{ background: '#fff', color: '#991b1b', border: '1px solid #fca5a5', borderRadius: 6, padding: '0.25rem 0.7rem', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}>
                            Zugang entziehen
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
              </>
            )}
          </div>

          {/* ── Was hier tatsächlich benutzt wird (v0.503) ────────────────
              Vorbereitung der Vereinfachung: einundzwanzig Reiter, und welche
              fünf täglich gebraucht werden, wusste bisher niemand. Hier steht
              es, sobald eine Woche gezählt wurde. */}
          <div style={CARD}>
            <div style={{ fontWeight: 700, color: C.navy, fontSize: '0.95rem', marginBottom: '0.3rem' }}>Benutzte Bereiche</div>
            <p style={{ fontSize: '0.8rem', color: '#777', marginBottom: '0.9rem', lineHeight: 1.6 }}>
              Gezählt wird, welcher Reiter geöffnet wird, von wem und an welchem Tag. Keine Inhalte, keine Suchbegriffe.
              Grundlage für die Entscheidung, welche Bereiche oben bleiben.
            </p>
            {!nutzung && <div style={{ fontSize: '0.82rem', color: '#999' }}>Wird geladen …</div>}
            {nutzung && !(nutzung.zeilen || []).length && (
              <div style={{ fontSize: '0.82rem', color: '#999' }}>Noch nichts gezählt. Die Zählung beginnt mit dieser Fassung.</div>
            )}
            {nutzung && (nutzung.zeilen || []).length > 0 && (
              <>
                <div style={{ fontSize: '0.76rem', color: '#999', marginBottom: '0.5rem' }}>
                  Letzte {nutzung.tage} Tage{nutzung.seit ? `, gezählt seit ${new Date(nutzung.seit).toLocaleDateString('de-DE')}` : ''}
                </div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                  <thead>
                    <tr style={{ textAlign: 'left', color: '#888', fontSize: '0.72rem' }}>
                      <th style={{ padding: '0.3rem 0.4rem' }}>BEREICH</th>
                      <th style={{ padding: '0.3rem 0.4rem' }}>AUFRUFE</th>
                      <th style={{ padding: '0.3rem 0.4rem' }}>TAGE</th>
                      <th style={{ padding: '0.3rem 0.4rem' }}>PERSONEN</th>
                      <th style={{ padding: '0.3rem 0.4rem' }}>ZULETZT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {nutzung.zeilen.map(z => (
                      <tr key={z.bereich} style={{ borderTop: '1px solid #eef2f7' }}>
                        <td style={{ padding: '0.35rem 0.4rem', fontWeight: 600, color: C.navy }}>{tabLabels[z.bereich] || z.bereich}</td>
                        <td style={{ padding: '0.35rem 0.4rem' }}>{z.aufrufe}</td>
                        <td style={{ padding: '0.35rem 0.4rem' }}>{z.tage_mit_nutzung}</td>
                        <td style={{ padding: '0.35rem 0.4rem' }}>{z.personen}</td>
                        <td style={{ padding: '0.35rem 0.4rem', color: '#888' }}>{z.zuletzt ? new Date(z.zuletzt).toLocaleDateString('de-DE') : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {(nutzung.nie || []).length > 0 && (
                  <div style={{ marginTop: '0.8rem', fontSize: '0.78rem', color: '#92400e', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, padding: '0.5rem 0.75rem', lineHeight: 1.6 }}>
                    In diesem Zeitraum nie geöffnet: {nutzung.nie.map(b => tabLabels[b] || b).join(', ')}
                  </div>
                )}
              </>
            )}
          </div>

          {/* ── Klarnamen in Unterlagen ─────────────────────────────────── */}
          <div style={CARD}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.5rem' }}>
              <div>
                <div style={{ fontWeight: 700, color: C.navy }}>Klarnamen in Unterlagen</div>
                <div style={{ fontSize: '0.8rem', color: C.muted }}>
                  Sucht Personennamen in allem, was ein Interessent sieht: Exposé, Mandatsangaben, Dateinamen im Datenraum, Q&amp;A.
                </div>
              </div>
              <button onClick={() => ladeNamen(null)} disabled={berichtLaeuft} style={BTN}>
                {berichtLaeuft ? 'Wird geprüft…' : 'Alle Mandate prüfen'}
              </button>
            </div>
            <div style={{ fontSize: '0.75rem', color: C.muted, marginBottom: '0.9rem' }}>
              Geprüft werden auch die englischen Fassungen. Geändert wird nur, was Sie bestätigen.
              Der Vorschlag ersetzt den Namen durch die Rolle; die Beugung im Satz prüfen Sie bitte selbst,
              etwa „dem Inhaber" statt „der Inhaber". Jede Schwärzung lässt sich zurücknehmen.
              „Gewollt" nimmt eine Nennung dauerhaft aus dem Bericht, etwa den Namen des Beraters.
            </div>

            {!namen && <div style={{ fontSize: '0.85rem', color: C.muted }}>Noch nicht geprüft.</div>}
            {namen && (namen.probleme || []).length > 0 && (
              <div style={{ background: '#fdecec', borderLeft: '3px solid #b3261e', padding: '0.7rem 0.9rem', fontSize: '0.82rem', marginBottom: '0.9rem' }}>
                <strong>Teile konnten nicht gelesen werden, das Ergebnis ist unvollständig:</strong>
                <ul style={{ margin: '0.4rem 0 0', paddingLeft: '1.1rem' }}>
                  {namen.probleme.map((p, i) => <li key={i}>{p}</li>)}
                </ul>
              </div>
            )}
            {namen && (namen.mandate || []).map(m => (
              <div key={m.project_id} style={{ borderTop: `1px solid ${C.border}`, padding: '0.7rem 0' }}>
                <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'baseline', flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 700, color: C.navy }}>{m.codename}</span>
                  <span style={{
                    background: m.funde.length ? '#fee2e2' : '#dcfce7',
                    color: m.funde.length ? '#991b1b' : '#166534',
                    borderRadius: 20, padding: '0 0.5rem', fontSize: '0.72rem', fontWeight: 700,
                  }}>{m.funde.length ? `${m.funde.length} Fundstellen` : 'unauffällig'}</span>
                  <span style={{ fontSize: '0.74rem', color: C.muted }}>
                    {m.geprueft} Felder geprüft, {m.bekannte_namen} bekannte Namen im Abgleich
                  </span>
                </div>
                {m.funde.map((f, i) => {
                  const k = fundSchluessel(m.project_id, f);
                  return (
                    <div key={k} style={{ fontSize: '0.79rem', marginTop: '0.45rem', paddingLeft: '0.7rem', borderLeft: '2px solid #fca5a5' }}>
                      <div><strong>{f.treffer}</strong> <span style={{ color: C.muted }}>· {f.bereich} / {f.feld} · {f.hinweis}</span></div>
                      <div style={{ color: '#555', fontStyle: 'italic' }}>{f.umgebung}</div>
                      {erledigt[k]
                        ? <div style={{ color: '#065f46', fontSize: '0.74rem', marginTop: 4 }}>{erledigt[k]}</div>
                        : f.quelle && (
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginTop: 5 }}>
                            <input
                              value={ersatz[k] === undefined ? (f.vorschlag || '') : ersatz[k]}
                              onChange={(e) => setErsatz((s) => ({ ...s, [k]: e.target.value }))}
                              placeholder="Ersetzen durch"
                              style={{ border: '1px solid #ddd', borderRadius: 6, padding: '0.25rem 0.5rem', fontSize: '0.75rem', width: 240 }} />
                            <button onClick={() => schwaerzen(m.project_id, f, k)}
                              style={{ background: '#991b1b', color: '#fff', border: 'none', borderRadius: 6, padding: '0.25rem 0.7rem', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}>
                              Schwärzen
                            </button>
                            <button onClick={() => alsGewollt(m.project_id, f, k)}
                              style={{ background: '#fff', border: '1px solid #ddd', borderRadius: 6, padding: '0.25rem 0.7rem', fontSize: '0.74rem', fontWeight: 700, color: C.navy, cursor: 'pointer' }}>
                              Gewollt
                            </button>
                          </div>
                        )}
                    </div>
                  );
                })}
              </div>
            ))}

            {/* Das Protokoll (v0.516). Ohne Rücknahme wäre das Schwärzen ein
                Einbahnweg, und ein Einbahnweg mitten in fremdem Text ist nichts,
                das man einem Menschen unter Zeitdruck anbieten sollte. */}
            {schwaerzungen && (schwaerzungen.eintraege || []).length > 0 && (
              <div style={{ borderTop: `1px solid ${C.border}`, marginTop: '0.9rem', paddingTop: '0.7rem' }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: C.navy, marginBottom: 5 }}>
                  Protokoll der Schwärzungen
                </div>
                {schwaerzungen.eintraege.slice(0, 25).map((e) => (
                  <div key={e.id} style={{ display: 'flex', gap: 10, alignItems: 'baseline', fontSize: '0.75rem', color: '#444', padding: '0.3rem 0', borderBottom: '1px solid #f1f1f1' }}>
                    <span style={{ color: C.muted, minWidth: 92 }}>{new Date(e.wann).toLocaleDateString('de-DE')}</span>
                    <span style={{ flex: 1 }}>
                      <strong>{e.codename}</strong> · {e.spalte}
                      {e.status === 'gewollt'
                        ? <> · als gewollt gekennzeichnet{e.begruendung ? `: ${e.begruendung}` : ''}</>
                        : <> · ersetzt durch „{e.ersetzt_durch}"</>}
                      {e.zurueckgenommen_am && <span style={{ color: '#065f46' }}> · zurückgenommen</span>}
                    </span>
                    {!e.zurueckgenommen_am && (
                      <button onClick={() => schwaerzungZurueck(e)}
                        style={{ background: 'none', border: 'none', color: '#1e3a5f', fontSize: '0.73rem', textDecoration: 'underline', cursor: 'pointer' }}>
                        Zurücknehmen
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* ── Abstürze der Oberfläche ─────────────────────────────────── */}
          <div style={CARD}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.75rem' }}>
              <div>
                <div style={{ fontWeight: 700, color: C.navy }}>Abstürze der Oberfläche</div>
                <div style={{ fontSize: '0.8rem', color: C.muted }}>
                  Was Nutzern als Fehlerseite begegnet ist. Gleiche Meldung auf gleicher Seite wird gezählt, nicht wiederholt.
                </div>
              </div>
              <button onClick={ladeFehler} style={BTN}>Neu laden</button>
            </div>
            {!fehlerliste && <div style={{ fontSize: '0.85rem', color: C.muted }}>Wird geladen…</div>}
            {fehlerliste && fehlerliste.length === 0 && (
              <div style={{ fontSize: '0.85rem', color: '#166534' }}>Kein Absturz gemeldet.</div>
            )}
            {fehlerliste && fehlerliste.map(f => (
              <div key={f.id} style={{
                borderTop: `1px solid ${C.border}`, padding: '0.6rem 0',
                opacity: f.erledigt_am ? 0.5 : 1,
              }}>
                <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'baseline', flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 700, color: '#991b1b', fontSize: '0.85rem' }}>{f.meldung}</span>
                  {f.anzahl > 1 && <span style={{ background: '#fee2e2', color: '#991b1b', borderRadius: 20, padding: '0 0.45rem', fontSize: '0.7rem', fontWeight: 700 }}>{f.anzahl}x</span>}
                  <button onClick={() => fehlerErledigt(f.id)} style={{ marginLeft: 'auto', background: 'none', border: 'none', color: C.muted, fontSize: '0.75rem', cursor: 'pointer', textDecoration: 'underline' }}>
                    {f.erledigt_am ? 'wieder öffnen' : 'erledigt'}
                  </button>
                </div>
                <div style={{ fontSize: '0.76rem', color: C.muted, marginTop: 2 }}>
                  {f.adresse || 'unbekannte Seite'} · Fassung {f.fassung || 'unbekannt'}
                  {f.email ? ` · ${f.first_name || ''} ${f.last_name || ''} (${f.email})` : ' · nicht angemeldet'}
                  {' · '}{new Date(f.zuletzt_am).toLocaleString('de-DE')}
                </div>
                {f.komponenten && (
                  <pre style={{ margin: '0.35rem 0 0', fontSize: '0.7rem', color: '#7f1d1d', whiteSpace: 'pre-wrap', lineHeight: 1.45 }}>{f.komponenten}</pre>
                )}
              </div>
            ))}
          </div>

          {/* ── Suchprofile ─────────────────────────────────────────────── */}
          <div style={CARD}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.75rem' }}>
              <div>
                <div style={{ fontWeight: 700, color: C.navy }}>Nachfolge-Suchprofile</div>
                <div style={{ fontSize: '0.8rem', color: C.muted }}>
                  Wer bekam bisher keine Hinweise, obwohl passende Mandate da waren?
                </div>
              </div>
              <button onClick={ladeSuchbericht} disabled={berichtLaeuft} style={BTN}>
                {berichtLaeuft ? 'Wird gerechnet…' : 'Neu berechnen'}
              </button>
            </div>

            {!suchbericht && <div style={{ fontSize: '0.85rem', color: C.muted }}>Noch nicht berechnet.</div>}
            {suchbericht && (
              <>
                <div style={{ fontSize: '0.85rem', marginBottom: '0.9rem' }}>
                  {suchbericht.profile} Profile, {suchbericht.nachfolge} Nachfolge-Mandate von {suchbericht.mandate} aktiven.
                  {' '}<strong>{suchbericht.betroffen.length}</strong> Profile treffen jetzt anders,
                  {' '}davon <strong>{suchbericht.stumm.length}</strong>, die vorher auf kein einziges Mandat trafen.
                </div>
                {suchbericht.betroffen.length > 0 && (
                  <table className="cm-keep-table" style={{ width: '100%', fontSize: '0.8rem', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr style={{ textAlign: 'left', color: C.muted }}>
                        <th style={TH}>Profil</th><th style={TH}>vorher</th><th style={TH}>jetzt</th>
                        <th style={TH}>Branchen</th><th style={TH}>Regionen</th>
                      </tr>
                    </thead>
                    <tbody>
                      {suchbericht.betroffen.map(b => (
                        <tr key={b.id} style={{ borderTop: `1px solid ${C.border}` }}>
                          <td style={TD}>{b.email || `#${b.id}`}</td>
                          <td style={{ ...TD, color: b.alt === 0 ? '#b3261e' : C.text, fontWeight: b.alt === 0 ? 700 : 400 }}>{b.alt}</td>
                          <td style={TD}>{b.neu}</td>
                          <td style={TD}>{b.branchen}</td>
                          <td style={TD}>{b.regionen}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {suchbericht.unbekannt.length > 0 && (
                  <div style={{ marginTop: '0.9rem', fontSize: '0.8rem', color: C.muted }}>
                    Werte ohne bekannten Code (werden nicht geraten, bleiben stehen):{' '}
                    {suchbericht.unbekannt.map(u => `${u.wert} (${u.anzahl}x)`).join(', ')}
                  </div>
                )}
              </>
            )}
          </div>

          {/* ── Datenraum ──────────────────────────────────────────────── */}
          <div style={CARD}>
            <div style={{ fontWeight: 700, color: C.navy, marginBottom: '0.3rem' }}>Datenraum aufräumen</div>
            <div style={{ fontSize: '0.8rem', color: C.muted, marginBottom: '0.9rem' }}>
              Vorschlag für Ordner und Vertraulichkeit. Es wird nichts geändert, solange Sie nicht ausdrücklich anwenden.
            </div>
            <select
              value={drMandat}
              onChange={e => { setDrMandat(e.target.value); ladeDatenraumPlan(e.target.value); }}
              style={{ ...INPUT_STYLE, width: 'auto', minWidth: 240, fontSize: '0.85rem' }}
            >
              <option value="">Mandat wählen …</option>
              {projects.map(p => <option key={p.id} value={p.id}>{p.codename}</option>)}
            </select>

            {drPlan && (
              <div style={{ marginTop: '1rem', display: 'grid', gap: '1rem' }}>
                <div style={{ fontSize: '0.85rem' }}>
                  {drPlan.dateien} Dateien in {drPlan.ordner} Ordnern.
                </div>

                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: '0.4rem' }}>
                    Umsortieren: {drPlan.verschieben.length}
                  </div>
                  {drPlan.verschieben.map(v => (
                    <div key={v.id} style={{ fontSize: '0.8rem', padding: '0.35rem 0', borderTop: `1px solid ${C.border}` }}>
                      {v.name}<br />
                      <span style={{ color: C.muted }}>{v.von} → {v.nach} · {v.grund}</span>
                    </div>
                  ))}
                  {drPlan.verschieben.length > 0 && (
                    <button onClick={() => planAnwenden('verschieben')} disabled={berichtLaeuft} style={{ ...BTN, marginTop: '0.6rem' }}>
                      Umsortieren anwenden
                    </button>
                  )}
                </div>

                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: '0.4rem' }}>
                    Vertraulichkeit ändern: {drPlan.stufen.length}
                  </div>
                  {drPlan.stufen.map(st => (
                    <div key={st.id} style={{ fontSize: '0.8rem', padding: '0.35rem 0', borderTop: `1px solid ${C.border}` }}>
                      {st.nach === 'vertraulich' && <span style={{ color: '#b3261e', fontWeight: 700 }}>Neu vertraulich: </span>}
                      {st.name}<br />
                      <span style={{ color: C.muted }}>{st.von} → {st.nach} · {st.grund}</span>
                    </div>
                  ))}
                  {drPlan.stufen.length > 0 && (
                    <button onClick={() => planAnwenden('stufen')} disabled={berichtLaeuft} style={{ ...BTN, marginTop: '0.6rem' }}>
                      Vertraulichkeit anwenden
                    </button>
                  )}
                  <div style={{ fontSize: '0.75rem', color: C.muted, marginTop: '0.5rem' }}>
                    Die Stufe „offen" wird nie automatisch gesetzt. Ob etwas ohne Vereinbarung sichtbar ist,
                    entscheidet die Freigabe im Datenraum.
                  </div>
                </div>

                {drPlan.unklar.length > 0 && (
                  <div style={{ fontSize: '0.8rem', color: C.muted }}>
                    <strong>Unklar, bleibt liegen: {drPlan.unklar.length}</strong><br />
                    {drPlan.unklar.map(u => u.name).join(', ')}
                  </div>
                )}

                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: '0.4rem' }}>
                    Prüfliste: {drPlan.pruefliste.filter(e => e.vorhanden).length} von {drPlan.pruefliste.length}
                  </div>
                  {drPlan.pruefliste.filter(e => !e.vorhanden).map(e => (
                    <div key={e.was} style={{ fontSize: '0.8rem', color: C.muted }}>· {e.was}</div>
                  ))}
                  <div style={{ fontSize: '0.75rem', color: C.muted, marginTop: '0.4rem' }}>
                    Das ist eine Suche über Dateinamen. Was anders heißt, findet sie nicht.
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'changelog' && (
        <div>
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: '1.1rem 1.25rem', marginBottom: '1.25rem' }}>
            <div style={{ fontWeight: 700, color: C.navy, marginBottom: '0.75rem' }}>Neuen Changelog-Eintrag hinzufügen</div>
            {clMsg && <div style={{ background: clMsg.startsWith('Fehler') ? '#fee2e2' : '#d1fae5', borderRadius: 6, padding: '0.5rem 0.8rem', marginBottom: '0.75rem', fontSize: '0.8rem', color: clMsg.startsWith('Fehler') ? '#991b1b' : '#065f46' }}>{clMsg}</div>}
            <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: '0.6rem', marginBottom: '0.6rem' }}>
              <input value={clForm.version} onChange={e => setClForm(s => ({ ...s, version: e.target.value }))} placeholder="v0.235" style={{ padding: '0.5rem 0.7rem', border: `1px solid ${C.border}`, borderRadius: 6, fontSize: '0.84rem' }} />
              <input value={clForm.title} onChange={e => setClForm(s => ({ ...s, title: e.target.value }))} placeholder="Titel des Releases" style={{ padding: '0.5rem 0.7rem', border: `1px solid ${C.border}`, borderRadius: 6, fontSize: '0.84rem' }} />
            </div>
            <textarea value={clForm.items} onChange={e => setClForm(s => ({ ...s, items: e.target.value }))} rows={3} placeholder="Ein Punkt pro Zeile…" style={{ width: '100%', padding: '0.5rem 0.7rem', border: `1px solid ${C.border}`, borderRadius: 6, fontSize: '0.84rem', boxSizing: 'border-box', resize: 'vertical', fontFamily: 'inherit' }} />
            <button onClick={addChangelog} style={{ marginTop: '0.6rem', padding: '0.5rem 1.1rem', background: C.navy, color: '#fff', border: 'none', borderRadius: 7, fontWeight: 600, fontSize: '0.82rem', cursor: 'pointer' }}>Eintrag hinzufügen</button>
          </div>
          {changelog.map(c => (
            <div key={c.id} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: '1rem 1.25rem', marginBottom: '0.75rem' }}>
              <div style={{ fontWeight: 700, color: C.navy }}>{c.title} <span style={{ color: C.muted, fontWeight: 400, fontSize: '0.8rem' }}>· {c.version}{c.released_on ? ' · ' + new Date(c.released_on).toLocaleDateString('de-DE') : ''}</span></div>
              <ul style={{ margin: '0.4rem 0 0', paddingLeft: '1.2rem', color: '#555', fontSize: '0.83rem', lineHeight: 1.6 }}>
                {(c.items || []).map((it, j) => <li key={j}>{it}</li>)}
              </ul>
            </div>
          ))}
        </div>
      )}

      {/* Activity Log Tab */}
      {activeTab === 'activity' && (
        <div style={{ background: C.card, borderRadius: 6, overflow: 'hidden', border: `1px solid ${C.border}` }}>
          {activity.length === 0 ? (
            <div style={{ padding: '3rem', textAlign: 'center', color: C.muted }}>Keine Aktivitäten gefunden.</div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
              <thead>
                <tr style={{ background: C.bg }}>
                  {['Zeitpunkt', 'Wer', 'Was', 'Mandat', 'Unternehmen', 'Details'].map(h => (
                    <th key={h} style={{ padding: '0.75rem 1rem', textAlign: 'left', fontWeight: 600, color: C.navy, fontSize: '0.75rem' }}>{h.toUpperCase()}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {activity.map((a, i) => {
                  const badge = auditActionStyle(a.action);
                  return (
                    <tr key={i} style={{ borderBottom: `1px solid ${C.border}` }}>
                      <td style={{ padding: '0.65rem 1rem', color: C.muted, fontSize: '0.75rem', whiteSpace: 'nowrap' }}>
                        {new Date(a.created_at).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })}
                      </td>
                      <td style={{ padding: '0.65rem 1rem', fontSize: '0.8rem' }}>
                        {a.user_id ? (
                          <span onClick={() => openContactForUser({ id: a.user_id })} title="Kontakt öffnen"
                            style={{ color: C.accent, fontWeight: 700, cursor: 'pointer' }}>
                            {a.user_name || a.user_email}
                          </span>
                        ) : <span style={{ color: C.muted }}>System</span>}
                        <div style={{ fontSize: '0.7rem', color: C.muted }}>{a.user_email}</div>
                      </td>
                      <td style={{ padding: '0.65rem 1rem', fontSize: '0.8rem', color: C.text }}>
                        {a.text || a.action}
                        <div>
                          <span style={{ background: badge.bg, color: badge.color, padding: '0.05rem 0.4rem', borderRadius: 5, fontSize: '0.62rem', fontWeight: 700 }}>
                            {a.action}
                          </span>
                        </div>
                      </td>
                      <td style={{ padding: '0.65rem 1rem', fontSize: '0.8rem' }}>
                        {a.project
                          ? <Link to={`/projekte/${a.project.id}`} style={{ color: C.navy, fontWeight: 700, textDecoration: 'none' }}>{a.project.codename}</Link>
                          : <span style={{ color: C.muted }}>k. A.</span>}
                      </td>
                      <td style={{ padding: '0.65rem 1rem', fontSize: '0.78rem', color: '#555' }}>
                        {a.company ? a.company.name : 'k. A.'}
                      </td>
                      <td style={{ padding: '0.65rem 1rem', color: '#777', fontSize: '0.78rem' }}>{a.details || '–'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Audit-Trail Tab */}
      {activeTab === 'audit' && (
        <div>
          {/* Filter-Leiste */}
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap' }}>
            <div style={{ fontSize: '0.82rem', color: C.muted, fontWeight: 600 }}>Filter:</div>
            <select
              value={auditActionFilter}
              onChange={e => { setAuditActionFilter(e.target.value); setAuditPage(1); }}
              style={{ ...INPUT_STYLE, width: 'auto', minWidth: 200, fontSize: '0.82rem' }}
            >
              <option value="">Alle Aktionen</option>
              {AUDIT_ACTIONS.filter(a => a).map(a => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
            <div style={{ fontSize: '0.78rem', color: C.muted, marginLeft: 'auto' }}>
              {auditTotal} Einträge gesamt
            </div>
          </div>

          <div style={{ background: C.card, borderRadius: 6, overflow: 'hidden', border: `1px solid ${C.border}` }}>
            {auditLoading ? (
              <div style={{ padding: '3rem', textAlign: 'center', color: C.muted }}>
                <div style={{ width: 28, height: 28, margin: '0 auto 0.75rem', border: `2px solid ${C.border}`, borderTop: `2px solid ${C.navy}`, borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
                Lade Audit-Log...
              </div>
            ) : auditLogs.length === 0 ? (
              <div style={{ padding: '3rem', textAlign: 'center', color: C.muted }}>Keine Einträge gefunden.</div>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                <thead>
                  <tr style={{ background: C.bg }}>
                    {['Datum / Uhrzeit', 'Benutzer', 'Aktion', 'Ressource', 'Details', 'IP'].map(h => (
                      <th key={h} style={{ padding: '0.75rem 1rem', textAlign: 'left', fontWeight: 600, color: C.navy, fontSize: '0.73rem', letterSpacing: '0.04em', borderBottom: `1px solid ${C.border}` }}>
                        {h.toUpperCase()}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.map((log, i) => {
                    const badge = auditActionStyle(log.action);
                    return (
                      <tr key={i} style={{ borderBottom: `1px solid ${C.border}` }}>
                        <td style={{ padding: '0.7rem 1rem', color: C.muted, fontSize: '0.75rem', whiteSpace: 'nowrap' }}>
                          {new Date(log.created_at).toLocaleString('de-DE', {
                            day: '2-digit', month: '2-digit', year: '2-digit',
                            hour: '2-digit', minute: '2-digit', second: '2-digit',
                          })}
                        </td>
                        <td style={{ padding: '0.7rem 1rem' }}>
                          <div style={{ fontWeight: 600, fontSize: '0.8rem', color: C.text }}>
                            {log.first_name && log.last_name ? `${log.first_name} ${log.last_name}` : log.email || `User #${log.user_id}`}
                          </div>
                          {log.email && (
                            <div style={{ fontSize: '0.7rem', color: C.muted }}>{log.email}</div>
                          )}
                        </td>
                        <td style={{ padding: '0.7rem 1rem' }}>
                          <span style={{ background: badge.bg, color: badge.color, padding: '0.22rem 0.55rem', borderRadius: 6, fontSize: '0.68rem', fontWeight: 700, whiteSpace: 'nowrap' }}>
                            {log.action}
                          </span>
                        </td>
                        <td style={{ padding: '0.7rem 1rem', color: '#555', fontSize: '0.78rem' }}>
                          {log.entity_type ? `${log.entity_type}${log.entity_id ? ` #${log.entity_id}` : ''}` : '–'}
                        </td>
                        <td style={{ padding: '0.7rem 1rem', color: '#666', fontSize: '0.78rem', maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {log.details || '–'}
                        </td>
                        <td style={{ padding: '0.7rem 1rem', color: C.muted, fontSize: '0.73rem', fontFamily: 'monospace' }}>
                          {log.ip_address || '–'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {/* Pagination */}
          {auditPages > 1 && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.75rem', marginTop: '1.25rem' }}>
              <button
                onClick={() => setAuditPage(p => Math.max(1, p - 1))}
                disabled={auditPage <= 1}
                style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', padding: '0.45rem 0.85rem', border: `1px solid ${C.border}`, borderRadius: 6, background: C.card, cursor: auditPage <= 1 ? 'not-allowed' : 'pointer', opacity: auditPage <= 1 ? 0.4 : 1, fontSize: '0.82rem', fontWeight: 600, color: C.text }}
              >
                <ChevronLeft size={14} /> Zurück
              </button>
              <span style={{ fontSize: '0.82rem', color: C.muted }}>
                Seite {auditPage} von {auditPages}
              </span>
              <button
                onClick={() => setAuditPage(p => Math.min(auditPages, p + 1))}
                disabled={auditPage >= auditPages}
                style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', padding: '0.45rem 0.85rem', border: `1px solid ${C.border}`, borderRadius: 6, background: C.card, cursor: auditPage >= auditPages ? 'not-allowed' : 'pointer', opacity: auditPage >= auditPages ? 0.4 : 1, fontSize: '0.82rem', fontWeight: 600, color: C.text }}
              >
                Weiter <ChevronRight size={14} />
              </button>
            </div>
          )}
        </div>
      )}

      {/* New Project Modal */}
      {showNewProject && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
          <div style={{ background: '#fff', borderRadius: 8, padding: '2rem', width: '100%', maxWidth: 560, maxHeight: '90vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
              <h2 style={{ fontWeight: 700, color: C.text }}>Neues Projekt anlegen</h2>
              <button onClick={() => setShowNewProject(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#999' }}><X size={20} /></button>
            </div>
            <form onSubmit={createProject}>
              <div style={{ marginBottom: '1rem', background: C.bg, borderRadius: 6, padding: '0.75rem', border: `1px solid ${C.border}` }}>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: C.text, marginBottom: '0.5rem' }}>Mandat-Typ *</label>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  {[['ma', 'M&A-Transaktion'], ['fundraising', 'Startup-Finanzierung']].map(([v, l]) => (
                    <button key={v} type="button" onClick={() => setNewProject(p => ({ ...p, mandate_type: v }))} style={{
                      flex: 1, padding: '0.5rem', borderRadius: 6, cursor: 'pointer', fontWeight: 600, fontSize: '0.82rem',
                      background: newProject.mandate_type === v ? C.navy : '#fff',
                      color: newProject.mandate_type === v ? '#fff' : '#555',
                      border: `1.5px solid ${newProject.mandate_type === v ? C.navy : '#ddd'}`,
                    }}>{l}</button>
                  ))}
                </div>
              </div>

              {[['Name / Codename', 'codename', 'z. B. Projekt Alpha', true], ['Branche (NACE)', 'industry', '', true], ['Region', 'region', '', true]].map(([label, key, ph, req]) => (
                <div key={key} style={{ marginBottom: '0.9rem' }}>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 500, color: '#333', marginBottom: '0.3rem' }}>{label}{req ? ' *' : ''}</label>
                  {fieldOptions(key, newProject.mandate_type)
                    ? <GroupedSelect value={newProject[key]} onChange={setNew(key)} groups={fieldOptions(key, newProject.mandate_type)} required={req} style={INPUT_STYLE} />
                    : <input value={newProject[key]} onChange={setNew(key)} placeholder={ph} required={req} style={INPUT_STYLE} />}
                </div>
              ))}

              {newProject.mandate_type === 'fundraising' && (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem', marginBottom: '0.9rem' }}>
                    {[['Stage', 'stage', 'Seed'], ['Deal-Typ', 'deal_type', 'Seed-Finanzierung'], ['Runden-Volumen', 'investment_needed', '€ 1,1 Mio.'], ['Investor-Stake', 'equity_stake', '~26 %'], ['Post-Money', 'post_money_valuation', '€ 3,5 Mio.'], ['TAM', 'tam_band', '€ 9,3 Mrd.']].map(([label, key, ph]) => (
                      <div key={key}>
                        <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 500, color: '#555', marginBottom: '0.25rem' }}>{label}</label>
                        {fieldOptions(key, 'fundraising')
                          ? <GroupedSelect value={newProject[key]} onChange={setNew(key)} groups={fieldOptions(key, 'fundraising')} style={{ ...INPUT_STYLE, fontSize: '0.82rem' }} />
                          : <input value={newProject[key] || ''} onChange={setNew(key)} placeholder={ph} style={{ ...INPUT_STYLE, fontSize: '0.82rem' }} />}
                      </div>
                    ))}
                  </div>
                  <div style={{ marginBottom: '0.9rem' }}>
                    <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 500, color: '#555', marginBottom: '0.25rem' }}>Stadt</label>
                    <input value={newProject.location_city || ''} onChange={setNew('location_city')} placeholder="München" style={INPUT_STYLE} />
                  </div>
                </>
              )}

              {newProject.mandate_type === 'ma' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem', marginBottom: '0.9rem' }}>
                  {[['Umsatzband', 'revenue_band', '5–10 Mio. €'], ['EBITDA-Band', 'ebitda_band', '1–2 Mio. €'], ['Deal-Typ', 'deal_type', 'Nachfolge']].map(([label, key, ph]) => (
                    <div key={key}>
                      <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 500, color: '#555', marginBottom: '0.25rem' }}>{label}</label>
                      {fieldOptions(key, 'ma')
                        ? <GroupedSelect value={newProject[key]} onChange={setNew(key)} groups={fieldOptions(key, 'ma')} style={INPUT_STYLE} />
                        : <input value={newProject[key] || ''} onChange={setNew(key)} placeholder={ph} style={INPUT_STYLE} />}
                    </div>
                  ))}
                </div>
              )}

              <div style={{ marginBottom: '0.9rem' }}>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 500, color: '#333', marginBottom: '0.3rem' }}>Kurzbeschreibung *</label>
                <textarea value={newProject.short_description} onChange={setNew('short_description')} required rows={3} style={{ ...INPUT_STYLE, resize: 'vertical' }} />
              </div>
              <div style={{ marginBottom: '1.5rem' }}>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 500, color: '#333', marginBottom: '0.3rem' }}>Status</label>
                <select value={newProject.status} onChange={setNew('status')} style={{ ...INPUT_STYLE, background: '#fff' }}>
                  <option value="draft">Entwurf</option>
                  <option value="active">Aktiv (veröffentlichen)</option>
                </select>
              </div>
              <div style={{ display: 'flex', gap: '0.75rem' }}>
                <button type="button" onClick={() => setShowNewProject(false)} style={{ flex: 1, padding: '0.7rem', border: `1px solid ${C.border}`, borderRadius: 6, background: '#fff', cursor: 'pointer', fontWeight: 600 }}>Abbrechen</button>
                <button type="submit" disabled={saving} style={{ flex: 2, padding: '0.7rem', background: C.navy, color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontWeight: 700, opacity: saving ? 0.7 : 1 }}>
                  {saving ? 'Wird gespeichert...' : 'Projekt erstellen'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Project Modal */}
      {editProject && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
          <div style={{ background: '#fff', borderRadius: 8, padding: '2rem', width: '100%', maxWidth: 560, maxHeight: '90vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
              <h2 style={{ fontWeight: 700, color: C.text }}>Projekt bearbeiten: {editProject.codename}</h2>
              <button onClick={() => setEditProject(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#999' }}><X size={20} /></button>
            </div>
            <form onSubmit={saveEditProject}>
              {projectFields.map(([label, key, ph, req]) => (
                <div key={key} style={{ marginBottom: '0.9rem' }}>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 500, color: '#333', marginBottom: '0.3rem' }}>{label}{req ? ' *' : ''}</label>
                  {fieldOptions(key, editProject.mandate_type)
                    ? <GroupedSelect value={editProject[key]} onChange={setEdit(key)} groups={fieldOptions(key, editProject.mandate_type)} required={req} style={INPUT_STYLE} />
                    : <input value={editProject[key] || ''} onChange={setEdit(key)} placeholder={ph} required={req} style={INPUT_STYLE} />}
                </div>
              ))}
              <div style={{ marginBottom: '0.9rem' }}>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 500, color: '#333', marginBottom: '0.3rem' }}>Kurzbeschreibung *</label>
                <textarea value={editProject.short_description || ''} onChange={setEdit('short_description')} required rows={3} style={{ ...INPUT_STYLE, resize: 'vertical' }} />
              </div>
              <div style={{ marginBottom: '0.9rem' }}>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 500, color: '#333', marginBottom: '0.3rem' }}>Umsatzklasse (für Matching)</label>
                <select value={editProject.revenue_class || ''} onChange={setEdit('revenue_class')} style={{ ...INPUT_STYLE, background: '#fff' }}>
                  <option value="">Bitte wählen (optional)</option>
                  {REVENUE_CLASSES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                </select>
              </div>
              <div style={{ marginBottom: '1.5rem' }}>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 500, color: '#333', marginBottom: '0.3rem' }}>Status</label>
                <select value={editProject.status || 'draft'} onChange={setEdit('status')} style={{ ...INPUT_STYLE, background: '#fff' }}>
                  <option value="draft">Entwurf</option>
                  <option value="active">Aktiv</option>
                  <option value="closed">Geschlossen</option>
                </select>
              </div>

              {/* Pflegerechte: wer darf dieses Mandat pflegen (Daten, Bild, Beschreibung) */}
              <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, padding: '0.9rem 1rem', marginBottom: '1.5rem' }}>
                <div style={{ fontWeight: 700, color: C.navy, fontSize: '0.76rem', letterSpacing: '0.04em', marginBottom: '0.5rem' }}>ZUGEORDNETE NUTZER (dürfen dieses Mandat pflegen)</div>
                {memberMsg && <div style={{ fontSize: '0.76rem', color: memberMsg.startsWith('Fehler') ? '#991b1b' : '#065f46', marginBottom: '0.5rem' }}>{memberMsg}</div>}
                {editMembers.length === 0 && <div style={{ fontSize: '0.8rem', color: C.muted, marginBottom: '0.5rem' }}>Noch keine Nutzer zugeordnet. Der Ersteller und das Team dürfen ohnehin pflegen.</div>}
                {editMembers.map(m => (
                  <div key={m.user_id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.35rem 0', fontSize: '0.82rem', borderBottom: `1px solid ${C.border}` }}>
                    <span>{m.name} <span style={{ color: C.muted }}>({m.email})</span></span>
                    <button type="button" onClick={() => removeMember(m.user_id)} style={{ background: 'none', border: 'none', color: '#991b1b', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 600 }}>Entfernen</button>
                  </div>
                ))}
                <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.6rem' }}>
                  <select value={newMemberId} onChange={e => setNewMemberId(e.target.value)} style={{ ...INPUT_STYLE, flex: 1, background: '#fff' }}>
                    <option value="">Nutzer auswählen...</option>
                    {users.filter(u => !editMembers.some(m => m.user_id === u.id)).map(u => (
                      <option key={u.id} value={u.id}>{u.first_name} {u.last_name} ({u.email}): {u.role === 'seller' ? 'Verkäufer' : u.role === 'buyer' ? 'Investor' : u.role}</option>
                    ))}
                  </select>
                  <button type="button" onClick={addMember} disabled={!newMemberId} style={{ padding: '0.5rem 1rem', background: C.navy, color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600, opacity: newMemberId ? 1 : 0.5 }}>Zuordnen</button>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '0.75rem' }}>
                <button type="button" onClick={() => setEditProject(null)} style={{ flex: 1, padding: '0.7rem', border: `1px solid ${C.border}`, borderRadius: 6, background: '#fff', cursor: 'pointer', fontWeight: 600 }}>Abbrechen</button>
                <button type="submit" disabled={editSaving} style={{ flex: 2, padding: '0.7rem', background: C.navy, color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontWeight: 700, opacity: editSaving ? 0.7 : 1 }}>
                  {editSaving ? 'Wird gespeichert...' : 'Änderungen speichern'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Dokument-Upload Modal */}
      {uploadProject && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
          <div style={{ background: '#fff', borderRadius: 8, padding: '2rem', width: '100%', maxWidth: 580, maxHeight: '90vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
              <div>
                <h2 style={{ fontWeight: 700, color: C.text, fontSize: '1.1rem', margin: 0 }}>Dokumente hochladen</h2>
                <div style={{ fontSize: '0.8rem', color: C.muted, marginTop: '0.2rem' }}>{uploadProject.codename}</div>
              </div>
              <button onClick={() => setUploadProject(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#999' }}><X size={20} /></button>
            </div>

            <form onSubmit={doUpload} style={{ marginBottom: '1.5rem' }}>
              <div
                style={{ border: `2px dashed ${C.border}`, borderRadius: 8, padding: '1.5rem', textAlign: 'center', marginBottom: '1rem', background: C.bg, cursor: 'pointer' }}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={e => e.preventDefault()}
                onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) setUploadState(s => ({ ...s, file: f })); }}
              >
                <Upload size={24} color={C.steel} style={{ marginBottom: '0.5rem' }} />
                {uploadState.file ? (
                  <div>
                    <div style={{ fontWeight: 600, color: C.text, fontSize: '0.9rem' }}>{uploadState.file.name}</div>
                    <div style={{ fontSize: '0.75rem', color: C.muted, marginTop: '0.2rem' }}>{(uploadState.file.size / 1024 / 1024).toFixed(2)} MB</div>
                  </div>
                ) : (
                  <div>
                    <div style={{ color: '#555', fontSize: '0.85rem', marginBottom: '0.2rem' }}>Datei hierher ziehen oder klicken</div>
                    <div style={{ fontSize: '0.72rem', color: '#aaa' }}>PDF, PPTX, DOCX, XLSX · max. 50 MB</div>
                  </div>
                )}
                <input ref={fileInputRef} type="file" accept=".pdf,.pptx,.ppt,.docx,.doc,.xlsx,.xls,.jpg,.jpeg,.png,.webp" style={{ display: 'none' }} onChange={e => { const f = e.target.files[0]; if (f) setUploadState(s => ({ ...s, file: f })); }} />
              </div>

              <div style={{ marginBottom: '0.75rem' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 500, color: '#444', marginBottom: '0.3rem' }}>Bezeichnung (optional)</label>
                <input value={uploadState.description} onChange={e => setUploadState(s => ({ ...s, description: e.target.value }))} placeholder="z.B. Investment Teaser · Mai 2026" style={INPUT_STYLE} />
              </div>

              <div style={{ marginBottom: '1rem' }}>
                <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 500, color: '#444', marginBottom: '0.4rem' }}>Zugangslevel</label>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  {[
                    ['public',   'Öffentlich',   'Ohne Login sichtbar'],
                    ['nda',      'NDA',           'Nach NDA-Unterzeichnung'],
                    ['approved', 'Freigegeben',   'Nur nach Freigabe'],
                  ].map(([v, label, hint]) => (
                    <button key={v} type="button" onClick={() => setUploadState(s => ({ ...s, access_level: v }))} style={{
                      flex: 1, padding: '0.45rem 0.3rem', borderRadius: 6, cursor: 'pointer',
                      textAlign: 'center', fontSize: '0.73rem', fontWeight: 600,
                      background: uploadState.access_level === v ? C.navy : '#f5f5f5',
                      color:      uploadState.access_level === v ? '#fff'  : '#555',
                      border:     uploadState.access_level === v ? `1.5px solid ${C.navy}` : `1.5px solid ${C.border}`,
                    }}>
                      <div>{label}</div>
                      <div style={{ fontSize: '0.62rem', opacity: 0.75, marginTop: '0.1rem' }}>{hint}</div>
                    </button>
                  ))}
                </div>
              </div>

              {uploadState.error && (
                <div style={{ background: '#fee2e2', color: '#991b1b', padding: '0.6rem 0.85rem', borderRadius: 6, fontSize: '0.8rem', marginBottom: '0.75rem' }}>
                  {uploadState.error}
                </div>
              )}

              <button type="submit" disabled={!uploadState.file || uploadState.uploading} style={{ width: '100%', padding: '0.75rem', background: C.navy, color: '#fff', border: 'none', borderRadius: 6, fontWeight: 700, cursor: 'pointer', fontSize: '0.875rem', opacity: (!uploadState.file || uploadState.uploading) ? 0.5 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem' }}>
                <Upload size={15} />
                {uploadState.uploading ? 'Wird hochgeladen...' : 'Hochladen'}
              </button>
            </form>

            {uploadState.done.length > 0 && (
              <div style={{ marginBottom: '1rem' }}>
                {uploadState.done.map((f, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: '#dcfce7', borderRadius: 6, padding: '0.5rem 0.75rem', marginBottom: '0.35rem', fontSize: '0.8rem', color: '#166534' }}>
                    <CheckCircle size={13} /> {f} hochgeladen
                  </div>
                ))}
              </div>
            )}

            {uploadState.existingDocs?.length > 0 && (
              <div>
                <div style={{ fontSize: '0.73rem', color: C.muted, fontWeight: 700, letterSpacing: '0.07em', marginBottom: '0.5rem' }}>VORHANDENE DOKUMENTE</div>
                {uploadState.existingDocs.map(doc => (
                  <div key={doc.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.6rem 0.75rem', background: C.bg, borderRadius: 6, marginBottom: '0.35rem', border: `1px solid ${C.border}`, gap: '0.5rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0, flex: 1 }}>
                      <FileText size={13} color={C.navy} />
                      {editDoc?.id === doc.id ? (
                        /* Bearbeiten: Bezeichnung + Beschreibung */
                        <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <input
                            autoFocus
                            value={editDoc.filename}
                            onChange={(e) => setEditDoc(d => ({ ...d, filename: e.target.value }))}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') saveDocMeta(uploadProject.id, doc.id, { filename: editDoc.filename, description: editDoc.description });
                              if (e.key === 'Escape') setEditDoc(null);
                            }}
                            placeholder="Bezeichnung (wird Interessenten angezeigt)"
                            style={{ width: '100%', padding: '0.3rem 0.45rem', border: `1px solid ${C.navy}`, borderRadius: 5, fontSize: '0.8rem', fontWeight: 600, outline: 'none', boxSizing: 'border-box' }}
                          />
                          <input
                            value={editDoc.description}
                            onChange={(e) => setEditDoc(d => ({ ...d, description: e.target.value }))}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') saveDocMeta(uploadProject.id, doc.id, { filename: editDoc.filename, description: editDoc.description });
                              if (e.key === 'Escape') setEditDoc(null);
                            }}
                            placeholder="Kurzbeschreibung (optional)"
                            style={{ width: '100%', padding: '0.25rem 0.45rem', border: `1px solid ${C.border}`, borderRadius: 5, fontSize: '0.7rem', outline: 'none', boxSizing: 'border-box' }}
                          />
                          <div style={{ display: 'flex', gap: 5 }}>
                            <button
                              onClick={() => saveDocMeta(uploadProject.id, doc.id, { filename: editDoc.filename, description: editDoc.description })}
                              disabled={!editDoc.filename.trim()}
                              style={{ background: editDoc.filename.trim() ? C.navy : '#cbd5e1', color: '#fff', border: 'none', borderRadius: 5, padding: '0.25rem 0.7rem', fontSize: '0.7rem', fontWeight: 700, cursor: 'pointer' }}>
                              Speichern
                            </button>
                            <button onClick={() => setEditDoc(null)} style={{ background: 'none', border: 'none', color: C.muted, fontSize: '0.7rem', cursor: 'pointer' }}>
                              Abbrechen
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div style={{ minWidth: 0 }}>
                          <div
                            onClick={() => setEditDoc({ id: doc.id, filename: doc.filename, description: doc.description || '' })}
                            title="Bezeichnung und Beschreibung ändern"
                            style={{ fontWeight: 600, fontSize: '0.8rem', color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', cursor: 'pointer' }}>
                            {doc.filename}
                          </div>
                          <div style={{ fontSize: '0.68rem', color: C.muted }}>
                            {doc.description ? `${doc.description} · ` : ''}
                            {doc.file_size ? `${(doc.file_size / 1024 / 1024).toFixed(1)} MB` : ''}
                            {doc.has_file === 0 && (
                              <span style={{ marginLeft: 6, background: '#fef3c7', color: '#92400e', padding: '0.05rem 0.4rem', borderRadius: 20, fontWeight: 700, fontSize: '0.64rem' }}>
                                keine Datei
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                    {/* Datei hinterlegen / ersetzen (füllt vorbereitete Einträge) */}
                    <label
                      title={doc.has_file === 0 ? 'Datei hinterlegen' : 'Datei ersetzen'}
                      style={{
                        display: 'inline-flex', alignItems: 'center', gap: '0.3rem', flexShrink: 0, cursor: 'pointer',
                        background: doc.has_file === 0 ? '#dbeafe' : '#f1f5f9',
                        color: doc.has_file === 0 ? '#1e40af' : C.muted,
                        border: 'none', padding: '0.3rem 0.55rem', borderRadius: 5, fontSize: '0.7rem', fontWeight: 600,
                      }}
                    >
                      <Upload size={12} /> {doc.has_file === 0 ? 'Datei' : 'Ersetzen'}
                      <input
                        type="file"
                        accept=".pdf,.pptx,.ppt,.docx,.doc,.xlsx,.xls,.jpg,.jpeg,.png,.webp"
                        style={{ display: 'none' }}
                        onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; attachDocFile(uploadProject.id, doc.id, f); }}
                      />
                    </label>
                    {/* Bezeichnung ändern */}
                    {editDoc?.id !== doc.id && (
                      <button
                        onClick={() => setEditDoc({ id: doc.id, filename: doc.filename, description: doc.description || '' })}
                        title="Bezeichnung und Beschreibung ändern"
                        style={{
                          display: 'inline-flex', alignItems: 'center', gap: '0.3rem', flexShrink: 0, cursor: 'pointer',
                          background: '#f1f5f9', color: C.muted, border: 'none',
                          padding: '0.3rem 0.55rem', borderRadius: 5, fontSize: '0.7rem', fontWeight: 600,
                        }}>
                        <Edit2 size={12} /> Umbenennen
                      </button>
                    )}
                    {/* Zugangslevel nachträglich änderbar */}
                    <select
                      value={doc.access_level}
                      onChange={(e) => changeDocLevel(uploadProject.id, doc.id, e.target.value)}
                      title="Einordnung ändern"
                      style={{ fontSize: '0.7rem', padding: '0.25rem 0.4rem', border: `1px solid ${C.border}`, borderRadius: 5, background: '#fff', cursor: 'pointer', flexShrink: 0 }}
                    >
                      <option value="public">Öffentlich</option>
                      <option value="nda">NDA</option>
                      <option value="approved">Freigegeben</option>
                    </select>
                    <button onClick={() => setGrantsDoc(doc)} title="Zugriff je Empfänger" style={{ display: 'inline-flex', alignItems: 'center', gap: 3, background: doc.restricted ? '#fef3c7' : '#f1f5f9', color: doc.restricted ? '#92400e' : C.muted, border: 'none', padding: '0.3rem 0.5rem', borderRadius: 5, cursor: 'pointer', flexShrink: 0, fontSize: '0.68rem', fontWeight: 700 }}>
                      <Lock size={12} />{doc.restricted ? 'Beschränkt' : ''}
                    </button>
                    <button onClick={() => deleteDocument(uploadProject.id, doc.id, doc.filename)} style={{ background: '#fee2e2', color: '#991b1b', border: 'none', padding: '0.3rem 0.5rem', borderRadius: 5, cursor: 'pointer', flexShrink: 0 }}>
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {uploadState.existingDocs?.length === 0 && (
              <div style={{ fontSize: '0.8rem', color: '#aaa', textAlign: 'center', padding: '0.75rem 0' }}>
                Noch keine Dokumente für dieses Mandat.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Feingranulare Dokument-Freigaben */}
      {grantsDoc && uploadProject && (
        <DocumentGrantsModal projectId={uploadProject.id} doc={grantsDoc} onClose={() => setGrantsDoc(null)} onChanged={reloadUploadDocs} />
      )}

      {/* Kontaktoffenlegung je Mandat (v0.468) */}
      {kontaktProjekt && (
        <KontaktFreigabeModal projectId={kontaktProjekt} onClose={() => setKontaktProjekt(null)} />
      )}

      {/* Sprint 4: Deal-CRM-Modal */}
      {dealCrm && (
        <DealCrmModal
          project={dealCrm}
          onClose={() => setDealCrm(null)}
          onChanged={() => loadAll()}
        />
      )}

      {/* Nutzer-Detail-Modal (Pitchbook-Ansicht) */}
      {userDetail && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
          <div style={{ background: '#fff', borderRadius: 8, padding: '2rem', width: '100%', maxWidth: 640, maxHeight: '90vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1rem' }}>
              <div>
                <h2 style={{ fontWeight: 700, color: C.text, margin: 0 }}>{userDetail.user.first_name} {userDetail.user.last_name}</h2>
                <div style={{ color: C.muted, fontSize: '0.82rem' }}>
                  {userDetail.user.role === 'seller' ? 'Verkäufer' : 'Investor'} · {userDetail.user.company || 'Ohne Firma'}{userDetail.user.position ? ` · ${userDetail.user.position}` : ''}
                </div>
              </div>
              <button onClick={() => setUserDetail(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#999' }}><X size={20} /></button>
            </div>

            {/* Kontaktdaten */}
            <div style={{ background: C.bg, borderRadius: 6, padding: '1rem', border: `1px solid ${C.border}`, marginBottom: '1rem', fontSize: '0.83rem' }}>
              <div style={{ fontWeight: 700, color: C.navy, fontSize: '0.75rem', letterSpacing: '0.06em', marginBottom: '0.5rem' }}>KONTAKTDATEN</div>
              <div>E-Mail: <strong>{userDetail.user.email}</strong></div>
              <div>Telefon: <strong>{userDetail.user.phone || 'k. A.'}</strong></div>
              {userDetail.user.website && <div>Website: <a href={userDetail.user.website} target="_blank" rel="noreferrer" style={{ color: C.navy }}>{userDetail.user.website}</a></div>}
              {userDetail.user.linkedin_url && <div>LinkedIn: <a href={userDetail.user.linkedin_url} target="_blank" rel="noreferrer" style={{ color: C.navy }}>{userDetail.user.linkedin_url}</a></div>}
              <div style={{ marginTop: '0.4rem', color: C.muted, fontSize: '0.75rem' }}>
                DSGVO-Einwilligung: {userDetail.user.privacy_consent_at ? new Date(userDetail.user.privacy_consent_at).toLocaleString('de-DE') : 'k. A.'} · Registriert: {new Date(userDetail.user.created_at).toLocaleDateString('de-DE')}
              </div>
            </div>

            {/* Pitchbook-Selbstdarstellung */}
            {userDetail.user.about && (
              <div style={{ background: C.bg, borderRadius: 6, padding: '1rem', border: `1px solid ${C.border}`, marginBottom: '1rem', fontSize: '0.83rem' }}>
                <div style={{ fontWeight: 700, color: C.navy, fontSize: '0.75rem', letterSpacing: '0.06em', marginBottom: '0.5rem' }}>PROFIL / SELBSTDARSTELLUNG</div>
                <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>{userDetail.user.about}</div>
              </div>
            )}

            {/* Suchprofil (Investor) */}
            {userDetail.profile && (
              <div style={{ background: C.bg, borderRadius: 6, padding: '1rem', border: `1px solid ${C.border}`, marginBottom: '1rem', fontSize: '0.83rem' }}>
                <div style={{ fontWeight: 700, color: C.navy, fontSize: '0.75rem', letterSpacing: '0.06em', marginBottom: '0.5rem' }}>INVESTMENT-SUCHPROFIL</div>
                <div>Branchen: {userDetail.profile.industries.length ? userDetail.profile.industries.join(', ') : 'k. A.'}</div>
                <div>Regionen: {userDetail.profile.regions.length ? userDetail.profile.regions.join(', ') : 'k. A.'}</div>
                <div>Deal-Typen: {userDetail.profile.deal_types.length ? userDetail.profile.deal_types.join(', ') : 'k. A.'}</div>
                {userDetail.profile.notes && <div style={{ marginTop: '0.3rem' }}>Notizen: {userDetail.profile.notes}</div>}
              </div>
            )}

            {/* Prozess-Stand */}
            <div style={{ background: C.bg, borderRadius: 6, padding: '1rem', border: `1px solid ${C.border}`, marginBottom: '1.25rem', fontSize: '0.83rem' }}>
              <div style={{ fontWeight: 700, color: C.navy, fontSize: '0.75rem', letterSpacing: '0.06em', marginBottom: '0.5rem' }}>PROZESS-STAND</div>
              {userDetail.interests.length === 0 ? (
                <div style={{ color: C.muted }}>Noch keine Interessensbekundungen.</div>
              ) : userDetail.interests.map((i, idx) => (
                <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.3rem 0', borderBottom: idx < userDetail.interests.length - 1 ? `1px solid ${C.border}` : 'none' }}>
                  <span>{i.codename}</span>
                  <span style={{ fontWeight: 600, color: C.navy }}>{i.stage}</span>
                </div>
              ))}
            </div>

            {/* Aktionen */}
            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
              <button onClick={() => exportUserAudit(userDetail.user.id)} style={{ flex: 1, minWidth: 180, padding: '0.65rem', border: `1px solid ${C.border}`, borderRadius: 6, background: '#fff', cursor: 'pointer', fontWeight: 600, fontSize: '0.82rem', color: C.navy }}>
                Prüfpfad als CSV
              </button>
              <button onClick={() => gdprDeleteUser(userDetail.user.id, userDetail.user.email)} style={{ flex: 1, minWidth: 180, padding: '0.65rem', border: '1px solid #fca5a5', borderRadius: 6, background: '#fee2e2', color: '#991b1b', cursor: 'pointer', fontWeight: 700, fontSize: '0.82rem' }}>
                DSGVO-Löschung
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
    </div>
  );
}
