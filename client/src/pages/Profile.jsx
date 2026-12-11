import React, { useState, useEffect } from 'react';
import { api } from '../api/client';
import TwoFactorCard from '../components/TwoFactorCard';
import { useAuth } from '../context/AuthContext';
import { Save, User, Download, AlertTriangle } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useT, useI18n } from '../i18n';
import { BRANCHEN, REGIONEN, auswahl } from '../constants/taxonomie';

// Die Farben dieser Seite zeigen seit v0.535 auf das Gestaltungsregelwerk
// (arbeitsflaeche.css). Die Werte selbst stehen dort und nirgends sonst.
const C = { navy: 'var(--f-tinte)', steel: 'var(--f-leiser)', bg: 'var(--f-grund)' };

const DEAL_TYPES = ['Nachfolge', 'MBO', 'MBI', 'Wachstumskapital', 'Buy-and-Build', 'Strategische Partnerschaft'];

const INPUT = { width: '100%', padding: '0.6rem 0.8rem', border: '1px solid var(--f-linie-stark)', borderRadius: 6, fontSize: '0.875rem', outline: 'none', boxSizing: 'border-box' };

const MultiSelect = ({ label, options, value = [], onChange }) => (
  <div style={{ marginBottom: '1.25rem' }}>
    <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 500, color: 'var(--f-tinte)', marginBottom: '0.5rem' }}>{label}</label>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
      {options.map(({ wert, label: beschriftung, bestand }) => {
        const selected = value.includes(wert);
        return (
          <button key={wert} type="button" onClick={() => onChange(selected ? value.filter(v => v !== wert) : [...value, wert])} style={{
            padding: '0.3rem 0.75rem', borderRadius: 20, border: selected ? `1.5px solid ${C.navy}` : '1.5px solid var(--f-linie-stark)',
            background: selected ? `${C.navy}12` : 'var(--f-papier)', color: selected ? C.navy : 'var(--f-leise)',
            cursor: 'pointer', fontSize: '0.78rem', fontWeight: selected ? 600 : 400, transition: 'all 0.15s',
            // Bestandswert ohne Code: bleibt wählbar, ist aber erkennbar.
            fontStyle: bestand ? 'italic' : 'normal',
          }}>
            {beschriftung}
          </button>
        );
      })}
    </div>
  </div>
);

// v0.488: Mit welchem Auftrag kommt jemand hierher?
//
// Vorher landete ein Interessent, dem Angaben fehlten, mit einer Fehlermeldung
// irgendwo und musste selbst herausfinden, welches Feld gemeint war. Jetzt
// nennt die Adresse den Grund (`grund`), die fehlenden Felder (`fehlt`) und
// die Stelle, zu der es danach zurueckgeht (`weiter`).
const BESCHRIFTUNG = {
  salutation: 'Anrede', first_name: 'Vorname', last_name: 'Nachname',
  company: 'Unternehmen', position: 'Position', mobile: 'Mobilnummer',
  street: 'Straße', postal_code: 'PLZ', city: 'Ort',
  // v0.493
  company_seat: 'Sitz', company_register: 'Register und Nummer',
  company_representative: 'Vertretungsberechtigte Person',
};
const GRUND_TEXT = {
  nda: 'Für die Vertraulichkeitsvereinbarung werden Sie Vertragspartei. Dafür brauchen wir Ihre vollständigen Kontaktdaten.',
  mandat: 'Damit wir wissen, wer das Mandat ansieht, brauchen wir diese Angaben.',
  anlegen: 'Für ein eigenes Mandat treten Sie selbst als Partei auf. Dafür brauchen wir Ihre vollständigen Kontaktdaten.',
  // v0.493
  frueh: 'Damit wir wissen, wer das Mandat ansieht, brauchen wir diese Angaben.',
  vertrag: 'Diese Angaben benennen Ihre Gesellschaft im Kopf der Vertraulichkeitsvereinbarung. Ohne sie lässt sich nicht unterzeichnen.',
};

export default function Profile() {
  const t = useT();
  const navigate = useNavigate();
  const [suche] = useSearchParams();
  const auftragFelder = (suche.get('fehlt') || '').split(',').filter(Boolean);
  const auftragGrund = suche.get('grund');
  const auftragWeiter = suche.get('weiter');
  const { lang } = useI18n();
  const { user } = useAuth();
  const [profile, setProfile] = useState(null);
  const [industries, setIndustries] = useState([]);
  const [regions, setRegions] = useState([]);
  const [dealTypes, setDealTypes] = useState([]);
  const [revenueMin, setRevenueMin] = useState(0);
  const [revenueMax, setRevenueMax] = useState(100);
  // Kontaktdaten + Pitchbook-Selbstdarstellung
  const [contact, setContact] = useState({ salutation: '', title: '', first_name: '', last_name: '', company: '', position: '', mobile: '', phone: '', street: '', postal_code: '', city: '', about: '', website: '', linkedin_url: '',
    // v0.493: Die Angaben, mit denen die Vereinbarung die Vertragspartei nennt.
    company_seat: '', company_register: '', company_representative: '' });
  const [missingFields, setMissingFields] = useState(auftragFelder);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  // Sprint 18: Benachrichtigungs-Einstellungen (eigener Endpoint, echtes Opt-out möglich)
  const [notif, setNotif] = useState({ newsletter: true, newsletter_freq: 'instant', follow_updates: true, similar_suggestions: true });
  // Rhythmus für Hinweise auf neue Unterlagen (v0.396)
  const [notifyRhythmus, setNotifyRhythmus] = useState('taeglich');
  const [notifyMsg, setNotifyMsg] = useState('');

  const isBuyer = user?.role === 'buyer';

  useEffect(() => { api.get('/community/notifications').then(setNotif).catch(() => {}); }, []);
  useEffect(() => { if (user && user.doc_notify_frequency) setNotifyRhythmus(user.doc_notify_frequency); }, [user]);

  useEffect(() => {
    api.get('/profile').then(d => {
      setProfile(d.profile);
      setIndustries(d.profile?.industries || []);
      setRegions(d.profile?.regions || []);
      setDealTypes(d.profile?.deal_types || []);
      setRevenueMin(d.profile?.revenue_min ?? 0);
      setRevenueMax(d.profile?.revenue_max ?? 100);
      setContact({
        salutation: d.user?.salutation || '', title: d.user?.title || '',
        first_name: d.user?.first_name || '', last_name: d.user?.last_name || '',
        company: d.user?.company || '', position: d.user?.position || '', mobile: d.user?.mobile || '', phone: d.user?.phone || '',
        street: d.user?.street || '', postal_code: d.user?.postal_code || '', city: d.user?.city || '',
        about: d.user?.about || '', website: d.user?.website || '', linkedin_url: d.user?.linkedin_url || '',
        company_seat: d.user?.company_seat || '', company_register: d.user?.company_register || '', company_representative: d.user?.company_representative || '',
      });
      setMissingFields(d.missing_fields || []);
    }).finally(() => setLoading(false));
  }, []);

  const setC = (key) => (e) => setContact(prev => ({ ...prev, [key]: e.target.value }));

  // Zum ersten fehlenden Feld rollen und hineinspringen, sobald die Seite steht.
  useEffect(() => {
    if (loading) return;
    // v0.493: „Startklar" verweist teils auf einen ganzen Bereich statt auf
    // ein einzelnes Feld, etwa auf die Suchkriterien.
    const bereich = suche.get('bereich');
    if (bereich && !auftragFelder.length) {
      const b = document.querySelector(`[data-bereich="${bereich}"]`);
      if (b) b.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (!auftragFelder.length) return;
    const el = document.querySelector(`[data-feld="${auftragFelder[0]}"]`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => { try { el.focus({ preventScroll: true }); } catch { /* egal */ } }, 400);
  }, [loading]);

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.put('/profile', {
        ...contact,
        industries, regions, deal_types: dealTypes, revenue_min: revenueMin, revenue_max: revenueMax,
      });
      // Benachrichtigungs-Einstellungen separat speichern (booleans dürfen 0 sein)
      await api.put('/community/notifications', notif).catch(() => {});
      const d = await api.get('/profile');
      const offen = d.missing_fields || [];
      setMissingFields(offen);
      // Kam der Nutzer mit einem Auftrag hierher und ist dieser erfuellt,
      // bringen wir ihn zurueck, statt ihn den Weg selbst suchen zu lassen.
      const auftragOffen = auftragFelder.filter((f) => offen.includes(f));
      if (auftragWeiter && auftragFelder.length && auftragOffen.length === 0) {
        setMsg('Gespeichert. Zurück zum Mandat …');
        setTimeout(() => navigate(auftragWeiter), 900);
        return;
      }
      setMsg('Profil gespeichert ✓');
      setTimeout(() => setMsg(''), 3000);
    } catch (err) { setMsg('Fehler: ' + err.message); }
    finally { setSaving(false); }
  };

  // Eigenen Audit-Trail als CSV herunterladen (DSGVO-Transparenz)
  const downloadActivity = () => {
    const token = localStorage.getItem('phalanx_token');
    fetch('/api/profile/activity/export', { headers: { Authorization: `Bearer ${token}` } })
      .then(res => res.ok ? res.blob() : Promise.reject(new Error('Export fehlgeschlagen')))
      .then(blob => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = 'CapitalMatch_Aktivitaeten.csv'; a.click();
        URL.revokeObjectURL(url);
      })
      .catch(err => setMsg('Fehler: ' + err.message));
  };

  if (loading) return <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--f-leiser)' }}>Wird geladen...</div>;

  const card = { background: 'var(--f-papier)', borderRadius: 12, padding: '2rem', boxShadow: '0 2px 8px rgba(0,0,0,0.06)', border: '1px solid var(--f-weich)', marginBottom: '1.5rem' };

  return (
    <div className="flaeche eingebettet" style={{ maxWidth: 700, margin: '0 auto', padding: '2.5rem 1.5rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '1.5rem' }}>
        <div style={{ width: 52, height: 52, background: C.navy, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <User size={24} color="var(--f-papier)" />
        </div>
        <div>
          <h1 style={{ fontSize: '1.5rem', fontWeight: 700, color: C.navy }}>{user?.first_name} {user?.last_name}</h1>
          <div style={{ color: 'var(--f-leise)', fontSize: '0.85rem' }}>{user?.company} · {user?.email}</div>
        </div>
      </div>


      {/* v0.488: Kam der Nutzer mit einem Auftrag, steht er hier zuoberst, mit
          dem Grund und den Feldern beim Namen. */}
      {auftragFelder.length > 0 && (
        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start', background: 'var(--f-papier)7ed', border: '1px solid var(--f-warn)', borderRadius: 8, padding: '1rem 1.1rem', marginBottom: '1.25rem', fontSize: '0.9rem', color: 'var(--f-rot)' }}>
          <AlertTriangle size={20} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <div style={{ fontWeight: 700, marginBottom: '0.35rem' }}>
              {auftragFelder.length === 1 ? 'Es fehlt noch eine Angabe' : `Es fehlen noch ${auftragFelder.length} Angaben`}: {auftragFelder.map((f) => BESCHRIFTUNG[f] || f).join(', ')}
            </div>
            <div style={{ lineHeight: 1.55 }}>
              {GRUND_TEXT[auftragGrund] || 'Diese Angaben sind Voraussetzung für den nächsten Schritt.'}
              {auftragWeiter ? ' Nach dem Speichern geht es automatisch dorthin zurück, wo Sie waren.' : ''}
            </div>
            <div style={{ marginTop: '0.5rem', fontSize: '0.82rem', opacity: 0.85 }}>
              Die fehlenden Felder sind unten orange umrandet. Wir sind bereits hingesprungen.
            </div>
          </div>
        </div>
      )}

      {/* Sprint 13: Sicherheit: Zwei-Faktor-Authentifizierung */}
      <div style={{ marginBottom: '1.5rem' }}>
        <TwoFactorCard />
      </div>


      {/* Vollständigkeits-Hinweis: Kontaktdaten sind Voraussetzung für den Prozess */}
      {auftragFelder.length === 0 && missingFields.length > 0 && (
        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start', background: 'var(--f-warn-hell)', border: '1px solid var(--f-linie-stark)', borderRadius: 8, padding: '0.9rem 1rem', marginBottom: '1.5rem', fontSize: '0.85rem', color: 'var(--f-warn)' }}>
          <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>{t('prof.unvollstaendig', 'Profil unvollständig.')}</strong> Bitte vervollständigen Sie Ihre Kontaktdaten, sie sind Voraussetzung,
            um Mandate im Detail einzusehen, Interesse zu bekunden{user?.role === 'seller' ? ' bzw. Mandate anzulegen' : ''}.
          </div>
        </div>
      )}

      {msg && <div style={{ background: 'var(--f-gut-hell)', border: '1px solid var(--f-linie-stark)', borderRadius: 8, padding: '0.75rem 1rem', marginBottom: '1.5rem', fontSize: '0.875rem', color: 'var(--f-gut)' }}>{msg}</div>}

      <form onSubmit={save}>
        {/* Kontaktdaten (Pflicht) */}
        <div style={card}>
          <h2 style={{ fontWeight: 600, color: C.navy, marginBottom: '1.5rem', fontSize: '1rem' }}>Kontaktdaten <span style={{ color: 'var(--f-rot)', fontWeight: 400, fontSize: '0.8rem' }}>{t('prof.pflicht', '(Pflicht für die Prozessteilnahme)')}</span></h2>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 500, color: 'var(--f-tinte)', marginBottom: '0.35rem' }}>Anrede *</label>
              <select data-feld="salutation" value={contact.salutation} onChange={setC('salutation')} style={{ ...INPUT, background: 'var(--f-papier)', borderColor: missingFields.includes('salutation') ? 'var(--f-warn)' : 'var(--f-linie-stark)' }}>
                <option value="">{t('prof.bitte_waehlen', 'Bitte wählen…')}</option>
                <option value="Herr">Herr</option>
                <option value="Frau">Frau</option>
                <option value="Divers">Divers</option>
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 500, color: 'var(--f-tinte)', marginBottom: '0.35rem' }}>Titel (optional)</label>
              <input value={contact.title} onChange={setC('title')} placeholder="z. B. Dr., Prof." style={INPUT} />
            </div>
            {[['Vorname *', 'first_name'], ['Nachname *', 'last_name'], ['Unternehmen *', 'company'], ['Position *', 'position'], ['Mobilnummer *', 'mobile'], ['Telefon (optional)', 'phone'], [t('prof.strasse', 'Straße + Hausnummer *'), 'street']].map(([label, key]) => (
              <div key={key}>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 500, color: 'var(--f-tinte)', marginBottom: '0.35rem' }}>{label}</label>
                <input data-feld={key} value={contact[key]} onChange={setC(key)} style={{ ...INPUT, borderColor: missingFields.includes(key) ? 'var(--f-warn)' : 'var(--f-linie-stark)' }} />
              </div>
            ))}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: '0.75rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 500, color: 'var(--f-tinte)', marginBottom: '0.35rem' }}>PLZ *</label>
                <input data-feld="postal_code" value={contact.postal_code} onChange={setC('postal_code')} style={{ ...INPUT, borderColor: missingFields.includes('postal_code') ? 'var(--f-warn)' : 'var(--f-linie-stark)' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 500, color: 'var(--f-tinte)', marginBottom: '0.35rem' }}>Ort *</label>
                <input data-feld="city" value={contact.city} onChange={setC('city')} style={{ ...INPUT, borderColor: missingFields.includes('city') ? 'var(--f-warn)' : 'var(--f-linie-stark)' }} />
              </div>
            </div>
          </div>
        </div>

        {/* ── Ihre Gesellschaft im Vertrag (v0.493) ────────────────────────
            Bisher wurden diese drei Angaben nur im Unterschriftsdialog
            erhoben. Wer sie danach aendern wollte, fand keine Stelle dafuer.
            Jetzt stehen sie hier, und „Startklar" verweist hierher. */}
        <div style={card} data-bereich="vertragspartei">
          <h2 style={{ fontWeight: 600, color: C.navy, marginBottom: '0.5rem', fontSize: '1rem' }}>{t('prof.vertragspartei', 'Ihre Gesellschaft im Vertrag')}</h2>
          <p style={{ color: 'var(--f-leise)', fontSize: '0.8rem', marginBottom: '1.25rem' }}>
            {t('prof.vertragspartei_text', 'Diese Angaben erscheinen im Kopf jeder Vertraulichkeitsvereinbarung, die Sie unterzeichnen.')}
          </p>
          <div style={{ display: 'grid', gap: '1rem' }}>
            {[['company_seat', t('prof.sitz', 'Sitz'), 'Erlangen'],
              ['company_register', t('prof.register', 'Register und Nummer'), 'Amtsgericht Fürth, HRB 12345'],
              ['company_representative', t('prof.vertreter', 'Vertretungsberechtigte Person'), 'Dr. Erika Mustermann']].map(([key, label, beispiel]) => (
              <div key={key}>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 500, color: 'var(--f-tinte)', marginBottom: '0.35rem' }}>{label}</label>
                <input data-feld={key} value={contact[key]} onChange={setC(key)} placeholder={beispiel}
                  style={{ ...INPUT, borderColor: missingFields.includes(key) ? 'var(--f-warn)' : 'var(--f-linie-stark)' }} />
              </div>
            ))}
          </div>
        </div>

        {/* Pitchbook-Selbstdarstellung */}
        <div style={card}>
          <h2 style={{ fontWeight: 600, color: C.navy, marginBottom: '0.5rem', fontSize: '1rem' }}>{t('prof.pitchbook', 'Ihr Profil (Pitchbook)')}</h2>
          <p style={{ color: 'var(--f-leise)', fontSize: '0.8rem', marginBottom: '1.25rem' }}>
            Stellen Sie sich {isBuyer ? 'als Investor' : 'als Unternehmen'} vor, diese Angaben helfen bei der Einordnung Ihrer Anfragen im Prozess.
          </p>
          <div style={{ marginBottom: '1rem' }}>
            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 500, color: 'var(--f-tinte)', marginBottom: '0.35rem' }}>
              {isBuyer ? t('prof.ueber_uns', 'Über uns / Investment-Ansatz') : t('prof.ueber_unternehmen', 'Über das Unternehmen')}
            </label>
            <textarea value={contact.about} onChange={setC('about')} rows={5} placeholder={isBuyer ? t('prof.ph_ansatz', 'z. B. Fokus, Ticketgrößen, bisherige Beteiligungen, Wertbeitrag…') : t('prof.ph_unternehmen', 'z. B. Geschäftsmodell, Historie, Anlass der Transaktion…')} style={{ ...INPUT, resize: 'vertical' }} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 500, color: 'var(--f-tinte)', marginBottom: '0.35rem' }}>Website</label>
              <input value={contact.website} onChange={setC('website')} placeholder="https://…" style={INPUT} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 500, color: 'var(--f-tinte)', marginBottom: '0.35rem' }}>LinkedIn</label>
              <input value={contact.linkedin_url} onChange={setC('linkedin_url')} placeholder="https://linkedin.com/…" style={INPUT} />
            </div>
          </div>
        </div>

        {/* Suchkriterien (nur Investoren) */}
        {isBuyer && (
          <div style={card} data-bereich="suchkriterien">
            <h2 style={{ fontWeight: 600, color: C.navy, marginBottom: '1.5rem', fontSize: '1rem' }}>{t('prof.suchkriterien', 'Suchkriterien & Investment-Präferenzen')}</h2>

            <MultiSelect label={t('prof.branchen', 'Branchen')} options={auswahl(BRANCHEN, industries, lang)} value={industries} onChange={setIndustries} />
            <MultiSelect label={t('prof.regionen', 'Regionen')} options={auswahl(REGIONEN, regions, lang)} value={regions} onChange={setRegions} />
            <MultiSelect label="Deal-Typen" options={DEAL_TYPES} value={dealTypes} onChange={setDealTypes} />

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginTop: '0.5rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 500, color: 'var(--f-tinte)', marginBottom: '0.35rem' }}>{t('prof.umsatz_von', 'Umsatz von (Mio. €)')}</label>
                <input type="number" value={revenueMin} onChange={e => setRevenueMin(Number(e.target.value))} min={0} style={INPUT} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 500, color: 'var(--f-tinte)', marginBottom: '0.35rem' }}>Umsatz bis (Mio. €)</label>
                <input type="number" value={revenueMax} onChange={e => setRevenueMax(Number(e.target.value))} min={0} style={INPUT} />
              </div>
            </div>
          </div>
        )}

        {/* Sprint 18: Benachrichtigungen: granulares Opt-in/Opt-out (DSGVO) */}
        <div style={card}>
          <h2 style={{ fontWeight: 600, color: C.navy, marginBottom: '0.5rem', fontSize: '1rem' }}>Benachrichtigungen</h2>
          <p style={{ color: 'var(--f-leise)', fontSize: '0.8rem', marginBottom: '1.25rem' }}>
            Sie entscheiden, worüber wir Sie per E-Mail informieren. Alle Optionen sind jederzeit abwählbar.
          </p>

          {/* Rhythmus für Hinweise auf neue Unterlagen (v0.396) */}
          <div style={{ borderTop: '1px solid var(--f-weich)', paddingTop: '0.9rem', marginBottom: '0.5rem' }}>
            <label style={{ display: 'block', fontSize: '0.87rem', fontWeight: 600, color: 'var(--f-tinte)', marginBottom: 3 }}>
              Hinweise auf neue Unterlagen im Datenraum
            </label>
            <p style={{ fontSize: '0.76rem', color: 'var(--f-leise)', lineHeight: 1.5, margin: '0 0 0.5rem' }}>
              Werden mehrere Unterlagen eingestellt, fassen wir die Hinweise zusammen, statt jede Datei einzeln zu melden.
            </p>
            <select value={notifyRhythmus}
              onChange={async (e) => {
                const wert = e.target.value;
                setNotifyRhythmus(wert);
                try { await api.put('/profile/benachrichtigungen', { doc_notify_frequency: wert }); setNotifyMsg('Gespeichert.'); }
                catch (err) { setNotifyMsg('Fehler: ' + err.message); }
              }}
              style={{ padding: '0.5rem 0.6rem', border: '1px solid var(--f-linie-stark)', borderRadius: 7, fontSize: '0.85rem', minWidth: 260 }}>
              <option value="sofort">{t('prof.sofort', 'Sofort, sobald etwas eingestellt wird')}</option>
              <option value="taeglich">Einmal am Tag, gesammelt</option>
              <option value="woechentlich">{t('prof.woechentlich', 'Einmal in der Woche, gesammelt')}</option>
              <option value="aus">{t('prof.gar_nicht', 'Gar nicht')}</option>
            </select>
            {notifyMsg && <span style={{ marginLeft: 10, fontSize: '0.78rem', color: notifyMsg.startsWith('Fehler') ? 'var(--f-rot)' : 'var(--f-gut)' }}>{notifyMsg}</span>}
          </div>
          {[
            ['newsletter', 'Newsletter: neue Mandate', t('prof.hinweis_neu', 'Ein Hinweis, sobald ein neues Mandat im Marktplatz veröffentlicht wird.')],
            ['follow_updates', 'Updates zu Mandaten, denen ich folge', t('prof.hinweis_folgen', 'Änderungen, neue Unterlagen, Exposé und Statuswechsel (Due Diligence, LOI, Abschluss). Sie folgen einem Mandat automatisch, sobald Sie Interesse bekunden, oder manuell über den Stern.')],
            ['similar_suggestions', t('prof.hinweis_aehnlich_titel', 'Hinweise auf ähnliche Mandate'), t('prof.hinweis_aehnlich', 'Passende neue Mandate auf Basis der Mandate, für die Sie sich bisher interessiert haben.')],
          ].map(([key, label, hint]) => (
            <label key={key} style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start', padding: '0.75rem 0', borderTop: '1px solid var(--f-weich)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={!!notif[key]}
                onChange={(e) => setNotif(n => ({ ...n, [key]: e.target.checked }))}
                style={{ marginTop: 3, width: 16, height: 16, cursor: 'pointer', flexShrink: 0 }}
              />
              <span>
                <span style={{ display: 'block', fontSize: '0.87rem', fontWeight: 600, color: 'var(--f-tinte)' }}>{label}</span>
                <span style={{ display: 'block', fontSize: '0.76rem', color: 'var(--f-leise)', lineHeight: 1.5, marginTop: 2 }}>{hint}</span>
              </span>
            </label>
          ))}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
          {/* DSGVO-Transparenz: eigener Audit-Trail */}
          <button type="button" onClick={downloadActivity} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: 'var(--f-papier)', color: C.navy, border: '1px solid var(--f-weich)', padding: '0.7rem 1.25rem', borderRadius: 8, cursor: 'pointer', fontWeight: 600, fontSize: '0.85rem' }}>
            <Download size={15} /> Meine Aktivitäten (CSV)
          </button>
          <button type="submit" disabled={saving} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: C.navy, color: 'var(--f-papier)', border: 'none', padding: '0.7rem 1.5rem', borderRadius: 8, cursor: 'pointer', fontWeight: 600, opacity: saving ? 0.7 : 1 }}>
            <Save size={15} /> {saving ? 'Speichert...' : 'Profil speichern'}
          </button>
        </div>
      </form>
    </div>
  );
}
