import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { api } from '../api/client';
import { ShieldCheck, CheckCircle, AlertCircle, Save } from 'lucide-react';
import { useT, useI18n } from '../i18n';
import { BRANCHEN, REGIONEN as TAX_REGIONEN, auswahl } from '../constants/taxonomie';

// Die Farben dieser Seite zeigen seit v0.536 auf die Marke (styles/marke.css).
// Oeffentliche Seiten folgen der Marke, nicht der Arbeitsflaeche.
const C = { navy: 'var(--pxl-ink)', accent: 'var(--pxl-primaer)', steel: 'var(--pxl-primaer)', bg: 'var(--pxl-flaeche)', card: '#fff', border: 'var(--pxl-linie)', text: 'var(--pxl-ink)', muted: 'var(--pxl-leise)' };
const INPUT = { width: '100%', padding: '0.6rem 0.8rem', border: `1px solid ${C.border}`, borderRadius: 8, fontSize: '0.88rem', outline: 'none', boxSizing: 'border-box' };
const LABEL = { display: 'block', fontSize: '0.75rem', fontWeight: 600, color: 'var(--pxl-ink)', marginBottom: '0.3rem' };

// Branchen und Regionen kommen aus shared/taxonomie.json. Die beiden früheren
// Listen an dieser Stelle waren die dritte und vierte Schreibweise derselben
// Begriffe; ihre Werte leben als Synonyme in der Taxonomie weiter, damit
// Bestandsprofile ihren Filter behalten.
const SPECIALS = ['Seed / Start-up', 'Spin-off', 'Growth / Internationalisierung', 'Buy-out / Buy-in', 'Turnaround', 'IPO'];
const LAENDER = ['Deutschland', 'Österreich', 'Schweiz'];
const UMSATZ = [['<1', 'unter 1 Mio.'], ['1-3', '1 bis 3 Mio.'], ['3-10', '3 bis 10 Mio.'], ['10-30', '10 bis 30 Mio.'], ['>30', 'über 30 Mio.']];
const MBI = [['reine_beteiligung', 'Reine Beteiligung'], ['partnerschaft', 'Strategische Partnerschaft'], ['operative_fuehrung', 'Übernahme der operativen Führung'], ['andere', 'Andere']];
const SZENARIO = [['mit_beteiligung', 'Mit eigener Beteiligung'], ['ohne_beteiligung', 'Ohne eigene Beteiligung']];

// Mehrfachauswahl als Chips
function Chips({ label, options, value, onChange }) {
  const toggle = (o) => onChange(value.includes(o) ? value.filter(x => x !== o) : [...value, o]);
  // Eine Option ist entweder eine schlichte Zeichenkette oder ein Paar aus
  // Code und Beschriftung. Gespeichert wird immer der Code.
  const paare = (options || []).map(o => (typeof o === 'string' ? { wert: o, label: o } : o));
  return (
    <div style={{ marginBottom: '1rem' }}>
      <label style={LABEL}>{label}</label>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
        {paare.map(({ wert, label: beschriftung, bestand }) => {
          const on = value.includes(wert);
          return (
            <button key={wert} type="button" onClick={() => toggle(wert)} style={{
              border: `1.5px solid ${on ? C.navy : C.border}`, background: on ? C.navy : '#fff',
              color: on ? '#fff' : C.muted, borderRadius: 20, padding: '0.3rem 0.75rem',
              fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer',
              fontStyle: bestand ? 'italic' : 'normal',
            }}>{beschriftung}</button>
          );
        })}
      </div>
    </div>
  );
}

export default function ContactSelfService() {
  const t = useT();
  const { lang } = useI18n();
  const [params] = useSearchParams();
  const token = params.get('token');
  const [data, setData] = useState(null);
  const [f, setF] = useState(null);
  const [sf, setSf] = useState(null);        // Nachfolge-Fragebogen
  const [succBusy, setSuccBusy] = useState(false);
  const [succDone, setSuccDone] = useState('');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!token) { setErr('Kein Token gefunden.'); setLoading(false); return; }
    try {
      const d = await api.get(`/crm/profile/${token}`);
      setData(d);
      setF({ ...d.profile, focus_industries: d.profile.focus_industries || [], focus_regions: d.profile.focus_regions || [] });
      const s = d.succession || {};
      setSf({
        plz_ort: s.plz_ort || '', branchenerfahrung: s.branchenerfahrung || '', funktionale_erfahrung: s.funktionale_erfahrung || '',
        fuehrungserfahrung: s.fuehrungserfahrung || '', budgetverantwortung: s.budgetverantwortung || '',
        umsatz_band: s.umsatz_band || '', mbi_szenario: s.mbi_szenario || '', eigenkapital: s.eigenkapital || '',
        verfuegbarkeit: s.verfuegbarkeit || '', bemerkungen: s.bemerkungen || '', succession_type: s.succession_type || '',
        special_situations: s.special_situations || [], ziel_laender: s.ziel_laender || [], ziel_regionen: s.ziel_regionen || [], branchenfokus: s.branchenfokus || [],
      });
    } catch (e) { setErr(e.message); }
    finally { setLoading(false); }
  }, [token]);
  useEffect(() => { load(); }, [load]);

  const set = (k) => (e) => setF(s => ({ ...s, [k]: e.target.value }));

  async function save(e) {
    e.preventDefault();
    setBusy(true); setErr(''); setDone('');
    try {
      const r = await api.put(`/crm/profile/${token}`, f);
      setDone(r.message);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }

  const setS = (k) => (e) => setSf(s => ({ ...s, [k]: e.target.value }));
  async function saveSuccession(e) {
    e.preventDefault();
    setSuccBusy(true); setErr(''); setSuccDone('');
    try {
      const r = await api.put(`/crm/profile/${token}/succession`, sf);
      setSuccDone(r.message);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) { setErr(e.message); }
    finally { setSuccBusy(false); }
  }

  async function unsubscribe(full) {
    const msg = full
      ? t('sb.widerspruch', 'Möchten Sie der Kontaktaufnahme vollständig widersprechen? Wir werden Sie dann nicht mehr kontaktieren.')
      : t('sb.keine_mails', 'Möchten Sie vorerst keine E-Mails mehr von uns erhalten?');
    if (!window.confirm(msg)) return;
    setBusy(true);
    try {
      const r = await api.post(`/crm/profile/${token}/unsubscribe`, { full });
      setDone(r.message);
      if (full) setData(null);
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }

  const card = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 12, padding: '2rem', boxShadow: '0 2px 12px rgba(13,27,54,0.06)' };

  if (loading) return <div style={{ padding: '4rem', textAlign: 'center', color: C.muted }}>{t('sb.laedt', 'Ihre Angaben werden geladen…')}</div>;

  if (!data || !f) {
    return (
      <div style={{ maxWidth: 680, margin: '0 auto', padding: '3rem 1.5rem' }}>
        <div style={card}>
          {done ? (
            <div style={{ display: 'flex', gap: '0.7rem', alignItems: 'center', color: 'var(--pxl-gut)' }}>
              <CheckCircle size={20} /> <strong>{done}</strong>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', gap: '0.7rem', alignItems: 'center', color: 'var(--pxl-fehler)' }}>
                <AlertCircle size={20} /> <strong>{t('sb.link_weg', 'Link nicht verfügbar')}</strong>
              </div>
              <p style={{ color: C.muted, fontSize: '0.88rem', marginTop: '0.75rem' }}>{err}</p>
            </>
          )}
          <Link to="/" style={{ color: C.accent, fontSize: '0.85rem', fontWeight: 600 }}>Zur Startseite</Link>
        </div>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 680, margin: '0 auto', padding: '3rem 1.5rem' }}>
      <div style={card}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.5rem' }}>
          <ShieldCheck size={22} color={C.accent} />
          <h1 style={{ fontSize: '1.35rem', fontWeight: 800, color: C.navy, margin: 0 }}>{t('sb.ihre_angaben', 'Ihre Angaben bei uns')}</h1>
        </div>
        <p style={{ fontSize: '0.88rem', color: C.text, lineHeight: 1.7 }}>
          Das ist alles, was die Phalanx GmbH zu Ihnen gespeichert hat. Bitte prüfen und korrigieren Sie es, 
          so sprechen wir Sie nur mit Transaktionen an, die wirklich zu Ihnen passen.
        </p>
        {data.companies?.length > 0 && (
          <div style={{ fontSize: '0.82rem', color: C.muted, marginBottom: '0.5rem' }}>
            Zugeordnet zu: <strong>{data.companies.map(c => c.name).join(', ')}</strong>
          </div>
        )}
        {data.requires_approval && (
          <div style={{ background: 'var(--pxl-warnung-hell)', border: '1px solid var(--pxl-linie)', color: 'var(--pxl-warnung)', borderRadius: 8, padding: '0.6rem 0.9rem', fontSize: '0.8rem', margin: '0.75rem 0' }}>
            Hinweis: Ihre Änderungen werden von uns kurz geprüft, bevor sie übernommen werden.
          </div>
        )}

        {done && (
          <div style={{ background: 'var(--pxl-gut-hell)', color: 'var(--pxl-gut)', borderRadius: 8, padding: '0.8rem 1rem', fontSize: '0.87rem', margin: '1rem 0', display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <CheckCircle size={16} /> {done}
          </div>
        )}
        {err && (
          <div style={{ background: 'var(--pxl-fehler-hell)', border: '1px solid var(--pxl-linie)', color: 'var(--pxl-fehler)', borderRadius: 8, padding: '0.7rem 0.9rem', fontSize: '0.83rem', margin: '1rem 0' }}>{err}</div>
        )}

        <form onSubmit={save} style={{ marginTop: '1.25rem' }}>
          <div style={{ fontSize: '0.72rem', fontWeight: 700, color: C.muted, letterSpacing: '0.05em', marginBottom: '0.6rem' }}>KONTAKTDATEN</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.7rem' }}>
            <div><label style={LABEL}>Anrede</label>
              <select value={f.salutation || ''} onChange={set('salutation')} style={INPUT}>
                <option value="">k. A.</option><option>Herr</option><option>Frau</option><option>Divers</option>
              </select>
            </div>
            <div><label style={LABEL}>Titel</label><input value={f.title || ''} onChange={set('title')} style={INPUT} /></div>
            <div><label style={LABEL}>Vorname</label><input value={f.first_name || ''} onChange={set('first_name')} style={INPUT} /></div>
            <div><label style={LABEL}>Nachname</label><input value={f.last_name || ''} onChange={set('last_name')} style={INPUT} /></div>
            <div><label style={LABEL}>E-Mail</label><input value={f.email || ''} onChange={set('email')} style={INPUT} /></div>
            <div><label style={LABEL}>Mobil</label><input value={f.mobile || ''} onChange={set('mobile')} style={INPUT} /></div>
            <div><label style={LABEL}>Telefon</label><input value={f.phone || ''} onChange={set('phone')} style={INPUT} /></div>
            <div><label style={LABEL}>LinkedIn</label><input value={f.linkedin_url || ''} onChange={set('linkedin_url')} style={INPUT} /></div>
            <div><label style={LABEL}>Position / Funktion</label><input value={f.responsibility || ''} onChange={set('responsibility')} style={INPUT} /></div>
            <div><label style={LABEL}>Standort</label><input value={f.location || ''} onChange={set('location')} style={INPUT} /></div>
          </div>

          <div style={{ fontSize: '0.72rem', fontWeight: 700, color: C.muted, letterSpacing: '0.05em', margin: '1.5rem 0 0.6rem' }}>WONACH SUCHEN SIE?</div>
          <Chips label={t('sb.brancheninteressen', 'Brancheninteressen')} options={auswahl(BRANCHEN, f.focus_industries, lang)} value={f.focus_industries} onChange={(v) => setF(s => ({ ...s, focus_industries: v }))} />
          <Chips label={t('sb.geo_fokus', 'Geografischer Fokus')} options={auswahl(TAX_REGIONEN, f.focus_regions, lang)} value={f.focus_regions} onChange={(v) => setF(s => ({ ...s, focus_regions: v }))} />

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.7rem' }}>
            <div><label style={LABEL}>{t('sb.ticket_von', 'Ticketgröße von (Mio. €)')}</label>
              <input type="number" min={0} value={f.ticket_min ?? ''} onChange={set('ticket_min')} style={INPUT} />
            </div>
            <div><label style={LABEL}>{t('sb.ticket_bis', 'Ticketgröße bis (Mio. €)')}</label>
              <input type="number" min={0} value={f.ticket_max ?? ''} onChange={set('ticket_max')} style={INPUT} />
            </div>
          </div>
          <div style={{ marginTop: '0.7rem' }}>
            <label style={LABEL}>Investitionsschwerpunkt (frei)</label>
            <textarea value={f.investment_focus || ''} onChange={set('investment_focus')} rows={3}
              placeholder="z. B. Nachfolgeregelungen im Mittelstand, EBITDA ab 0,5 Mio. €, Mehrheitsbeteiligungen …"
              style={{ ...INPUT, resize: 'vertical' }} />
          </div>

          <div style={{ fontSize: '0.72rem', fontWeight: 700, color: C.muted, letterSpacing: '0.05em', margin: '1.5rem 0 0.6rem' }}>{t('sb.kontaktweg', 'WIE DÜRFEN WIR SIE KONTAKTIEREN?')}</div>
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
            {[['email', 'Per E-Mail'], ['phone', 'Lieber telefonisch'], ['none', t('sb.vorerst_nicht', 'Vorerst gar nicht')]].map(([k, l]) => (
              <button key={k} type="button" onClick={() => setF(s => ({ ...s, comm_preference: k }))} style={{
                border: `1.5px solid ${f.comm_preference === k ? C.navy : C.border}`,
                background: f.comm_preference === k ? C.navy : '#fff',
                color: f.comm_preference === k ? '#fff' : C.muted,
                borderRadius: 8, padding: '0.5rem 1rem', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer',
              }}>{l}</button>
            ))}
          </div>

          <button type="submit" disabled={busy} style={{
            marginTop: '1.5rem', width: '100%', background: C.navy, color: '#fff', border: 'none',
            borderRadius: 8, padding: '0.85rem', fontWeight: 700, fontSize: '0.9rem', cursor: 'pointer',
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem',
          }}>
            <Save size={16} /> {busy ? 'Wird gespeichert…' : 'Angaben speichern'}
          </button>
        </form>

        {/* Nachfolge-Fragebogen (login-frei) */}
        {sf && (
          <form onSubmit={saveSuccession} style={{ borderTop: `1px solid ${C.border}`, marginTop: '1.75rem', paddingTop: '1.25rem' }}>
            <div style={{ fontSize: '0.95rem', fontWeight: 800, color: C.navy, marginBottom: '0.3rem' }}>Nachfolge-Fragebogen</div>
            <p style={{ fontSize: '0.82rem', color: C.muted, marginTop: 0, marginBottom: '1rem', lineHeight: 1.6 }}>
              Suchen Sie ein Unternehmen zur Nachfolge? Je klarer Ihr Profil, desto besser die Vorschläge. Alle Angaben sind freiwillig und werden vertraulich behandelt.
            </p>
            {succDone && (
              <div style={{ background: 'var(--pxl-gut-hell)', color: 'var(--pxl-gut)', borderRadius: 8, padding: '0.7rem 1rem', fontSize: '0.85rem', marginBottom: '1rem', display: 'flex', gap: 6, alignItems: 'center' }}><CheckCircle size={15} /> {succDone}</div>
            )}
            <div style={{ marginBottom: '0.8rem' }}><label style={LABEL}>{t('nf.plz_ort', 'PLZ und Wohnort')}</label><input value={sf.plz_ort} onChange={setS('plz_ort')} placeholder={t('sb.ph_plz', 'z. B. 80333 München')} style={INPUT} /></div>
            <div style={{ marginBottom: '0.8rem' }}><label style={LABEL}>Branchenerfahrung</label><textarea value={sf.branchenerfahrung} onChange={setS('branchenerfahrung')} rows={2} placeholder={t('nf.ph_branchen', 'In welchen Branchen waren Sie tätig?')} style={{ ...INPUT, resize: 'vertical' }} /></div>
            <div style={{ marginBottom: '0.8rem' }}><label style={LABEL}>Funktionale Erfahrung</label><textarea value={sf.funktionale_erfahrung} onChange={setS('funktionale_erfahrung')} rows={2} placeholder={t('nf.ph_funktionen', 'z. B. Vertrieb, Produktion, Finanzen, Geschäftsführung')} style={{ ...INPUT, resize: 'vertical' }} /></div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.7rem', marginBottom: '0.4rem' }}>
              <div><label style={LABEL}>{t('nf.fuehrung', 'Führungserfahrung (Mitarbeiterzahl)')}</label><input value={sf.fuehrungserfahrung} onChange={setS('fuehrungserfahrung')} placeholder="z. B. bis 50 Mitarbeitende" style={INPUT} /></div>
              <div><label style={LABEL}>Bisher max. Budgetverantwortung</label><input value={sf.budgetverantwortung} onChange={setS('budgetverantwortung')} placeholder="z. B. 10 Mio. Euro" style={INPUT} /></div>
            </div>
            <Chips label={t('sb.sondersituationen', 'Erfahrung in Sondersituationen')} options={SPECIALS} value={sf.special_situations} onChange={(v) => setSf(s => ({ ...s, special_situations: v }))} />
            <Chips label={t('nf.zielllaender', 'Zielländer')} options={LAENDER} value={sf.ziel_laender} onChange={(v) => setSf(s => ({ ...s, ziel_laender: v }))} />
            <Chips label={t('sb.zielregionen', 'Zielregionen')} options={auswahl(TAX_REGIONEN, sf.ziel_regionen, lang)} value={sf.ziel_regionen} onChange={(v) => setSf(s => ({ ...s, ziel_regionen: v }))} />
            <Chips label={t('nf.branchenfokus', 'Branchenfokus (mehrere möglich)')} options={auswahl(BRANCHEN, sf.branchenfokus, lang)} value={sf.branchenfokus} onChange={(v) => setSf(s => ({ ...s, branchenfokus: v }))} />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.7rem', marginBottom: '0.8rem' }}>
              <div><label style={LABEL}>{t('sb.umsatzgroesse', 'Gesuchte Umsatzgröße')}</label>
                <select value={sf.umsatz_band} onChange={setS('umsatz_band')} style={INPUT}><option value="">k. A.</option>{UMSATZ.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              </div>
              <div><label style={LABEL}>Rolle im Unternehmen</label>
                <select value={sf.mbi_szenario} onChange={setS('mbi_szenario')} style={INPUT}><option value="">k. A.</option>{MBI.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              </div>
              <div><label style={LABEL}>{t('sb.eigenkapital', 'Verfügbares Eigenkapital')}</label><input value={sf.eigenkapital} onChange={setS('eigenkapital')} placeholder="z. B. 0,5 bis 1 Mio. Euro" style={INPUT} /></div>
              <div><label style={LABEL}>{t('nf.verfuegbarkeit', 'Verfügbarkeit')}</label><input value={sf.verfuegbarkeit} onChange={setS('verfuegbarkeit')} placeholder="z. B. ab sofort, in 3 Monaten" style={INPUT} /></div>
            </div>
            <div style={{ marginBottom: '0.8rem' }}><label style={LABEL}>{t('sb.mit_beteiligung', 'Nachfolge mit oder ohne eigene Beteiligung?')}</label>
              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                {SZENARIO.map(([v, l]) => (
                  <button key={v} type="button" onClick={() => setSf(s => ({ ...s, succession_type: v }))} style={{ border: `1.5px solid ${sf.succession_type === v ? C.navy : C.border}`, background: sf.succession_type === v ? C.navy : '#fff', color: sf.succession_type === v ? '#fff' : C.muted, borderRadius: 8, padding: '0.45rem 0.9rem', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer' }}>{l}</button>
                ))}
              </div>
            </div>
            <div style={{ marginBottom: '0.4rem' }}><label style={LABEL}>Bemerkungen</label><textarea value={sf.bemerkungen} onChange={setS('bemerkungen')} rows={2} style={{ ...INPUT, resize: 'vertical' }} /></div>
            <button type="submit" disabled={succBusy} style={{ marginTop: '0.8rem', width: '100%', background: C.navy, color: '#fff', border: 'none', borderRadius: 8, padding: '0.85rem', fontWeight: 700, fontSize: '0.9rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem' }}>
              <Save size={16} /> {succBusy ? 'Wird gespeichert…' : 'Nachfolge-Angaben speichern'}
            </button>
          </form>
        )}

        {/* DSGVO: Abmeldung */}
        <div style={{ borderTop: `1px solid ${C.border}`, marginTop: '1.75rem', paddingTop: '1rem' }}>
          <div style={{ fontSize: '0.75rem', color: C.muted, lineHeight: 1.6 }}>
            Sie möchten nicht mehr von uns hören? Sie können die Kontaktaufnahme jederzeit einschränken oder
            vollständig widersprechen, ohne Angabe von Gründen.
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.7rem', flexWrap: 'wrap' }}>
            <button onClick={() => unsubscribe(false)} disabled={busy} style={{ background: '#fff', color: C.muted, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.5rem 1rem', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer' }}>
              Keine E-Mails mehr
            </button>
            <button onClick={() => unsubscribe(true)} disabled={busy} style={{ background: 'var(--pxl-fehler-hell)', color: 'var(--pxl-fehler)', border: '1px solid var(--pxl-linie)', borderRadius: 8, padding: '0.5rem 1rem', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer' }}>
              Kontaktaufnahme vollständig widersprechen
            </button>
          </div>
          <div style={{ fontSize: '0.72rem', color: C.muted, marginTop: '0.75rem' }}>
            Weitere Informationen in unserer <Link to="/datenschutz" target="_blank" style={{ color: C.accent }}>{t('allg.datenschutz', 'Datenschutzerklärung')}</Link>.
          </div>
        </div>
      </div>
    </div>
  );
}
