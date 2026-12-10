import React, { useState, useEffect, useRef } from 'react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { X, FileText, CheckCircle, Download, Shield, AlertTriangle, Loader } from 'lucide-react';
import { useT } from '../i18n';
import RechtsHinweis from './RechtsHinweis';

const C = { navy: 'var(--f-tinte)', steel: 'var(--f-leiser)', bg: 'var(--f-grund)' };

// Die Angaben, mit denen die Vereinbarung die Vertragspartei benennt (v0.490).
// Beschriftung, Erklärung und Beispiel, damit niemand raten muss, was gemeint ist.
const FELDER = [
  ['company_seat', 'Sitz', 'Der Ort, an dem Ihre Gesellschaft ihren Sitz hat', 'Erlangen'],
  ['company_register', 'Register und Nummer', 'Registergericht und Nummer, bei ausländischen Gesellschaften das dortige Register', 'Amtsgericht Fürth, HRB 12345'],
  ['company_representative', 'Vertretungsberechtigte Person', 'Wer die Gesellschaft vertritt, meist die Geschäftsführung', 'Dr. Erika Mustermann'],
];

// ── Kein Vertragstext mehr im Quelltext der Oberfläche (v0.466) ────────────
//
// Hier stand eine von Hand gepflegte Fassung der Vereinbarung: zehn
// Paragraphen und eine Vertragspartei, die es gar nicht gibt (eine Advisory-
// Gesellschaft in München statt der Phalanx GmbH in Erlangen).
// die es nicht gibt. Das PDF entstand derweil aus der Vorlage in der
// Datenbank. Zwei Texte, zwei Pflegewege, und sie sind auseinandergelaufen,
// bis ein Interessent sie verglichen hat.
//
// Der Dialog holt die Fassung jetzt vom Server, dieselbe, aus der auch das
// PDF entsteht, samt Fingerabdruck. Wo nur eine Fassung existiert, kann
// keine zweite abweichen.

/**
 * NDASignModal
 * Shows the full NDA text and lets the buyer sign online per §10.
 *
 * Props:
 *  projectId   – numeric project ID
 *  projectName – codename for display
 *  onClose     – called on close/cancel
 *  onSigned    – called after successful online signature
 */
export default function NDASignModal({ projectId, projectName, onClose, onSigned }) {
  const t = useT();
  const { user } = useAuth();
  const [step, setStep] = useState('read'); // 'read' | 'sign' | 'done'
  const [scrolled, setScrolled] = useState(false);
  const [consentName, setConsentName] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');
  const [signing, setSigning] = useState(false);
  const [pdfFilename, setPdfFilename] = useState(null);
  const [fassung, setFassung] = useState(null);
  const [fassungFehler, setFassungFehler] = useState('');
  // v0.490: Die drei Angaben, mit denen der Vertrag die Vertragspartei
  // benennt. Sie stehen im Profil, werden aber hier erhoben, weil sie erst
  // hier gebraucht werden und hier erklärbar sind.
  const [vertrag, setVertrag] = useState({ company_seat: '', company_register: '', company_representative: '' });
  const scrollRef = useRef(null);

  // Pre-fill name from user profile
  useEffect(() => {
    if (user) setConsentName(`${user.first_name} ${user.last_name}`);
  }, [user]);

  // Die geltende Fassung holen. Scheitert das, wird nichts angezeigt und
  // nichts unterschrieben: Ein Dialog, der im Zweifel irgendeinen Text zeigt,
  // ist schlimmer als einer, der sagt, dass er gerade nichts zeigen kann.
  useEffect(() => {
    let abgebrochen = false;
    api.get(`/ndas/${projectId}/fassung`)
      .then((f) => {
        if (abgebrochen) return;
        setFassung(f);
        if (f.vertragsangaben) setVertrag((v) => ({ ...v, ...f.vertragsangaben }));
      })
      .catch((e) => { if (!abgebrochen) setFassungFehler(e.message || 'Die Vereinbarung konnte nicht geladen werden.'); });
    return () => { abgebrochen = true; };
  }, [projectId]);

  // Track scroll to bottom
  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    if (atBottom) setScrolled(true);
  };

  const today = new Date().toLocaleDateString('de-DE', { day: '2-digit', month: 'long', year: 'numeric' });

  async function handleSign(e) {
    e.preventDefault();
    if (!confirmed) { setError(t('nda.bitte_bestaetigen', 'Bitte bestätigen Sie, dass Sie die NDA gelesen und verstanden haben.')); return; }
    if (!consentName || consentName.trim().length < 3) { setError(t('nda.name_fehlt', 'Bitte geben Sie Ihren vollständigen Namen ein.')); return; }
    const offen = FELDER.filter(([k]) => !vertrag[k] || !vertrag[k].trim());
    if (offen.length) {
      setError(t('nda.vertragsangaben_fehlen', 'Bitte ergänzen Sie noch: ') + offen.map(([, n]) => n).join(', '));
      return;
    }
    setSigning(true);
    setError('');
    try {
      // v0.490: Erst die Fassung mit den eben eingetragenen Angaben holen,
      // dann unterschreiben. So trägt der Fingerabdruck genau den Text, der
      // hier steht, samt Vertragspartei.
      const frisch = await api.get(`/ndas/${projectId}/fassung?${new URLSearchParams(
        Object.fromEntries(FELDER.map(([k]) => [k, vertrag[k].trim()]))).toString()}`);
      setFassung(frisch);
      const result = await api.post(`/ndas/${projectId}/sign-online`, {
        consent_name: consentName.trim(),
        consent_confirmed: true,
        vertragsdaten: Object.fromEntries(FELDER.map(([k]) => [k, vertrag[k].trim()])),
        // Der Fingerabdruck der Fassung, die hier angezeigt wurde. Der Server
        // weist ab, wenn sich die Vorlage inzwischen geändert hat.
        fassung_hash: frisch.hash,
      });
      setPdfFilename(result.pdf_filename);
      setStep('done');
      if (onSigned) onSigned();
    } catch (e) {
      setError(e.message || 'Fehler beim Unterzeichnen.');
    } finally {
      setSigning(false);
    }
  }

  const downloadNDA = async () => {
    try {
      const token = localStorage.getItem('phalanx_token');
      const res = await fetch(`/api/ndas/${projectId}/download`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Download fehlgeschlagen');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `NDA_${projectName}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError('PDF-Download fehlgeschlagen: ' + e.message);
    }
  };

  const previewNDA = async () => {
    const token = localStorage.getItem('phalanx_token');
    window.open(`/api/ndas/${projectId}/document?token=${token}`, '_blank');
  };

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(15,25,45,0.75)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      zIndex: 2000, padding: '1rem',
    }}>
      <div style={{
        // Zweisprachig braucht zwei Spalten, und zwei Spalten brauchen Platz.
        background: 'var(--f-papier)', borderRadius: 16, width: '100%', maxWidth: fassung?.zweisprachig ? 920 : 680,
        maxHeight: '92vh', display: 'flex', flexDirection: 'column',
        boxShadow: '0 24px 60px rgba(0,0,0,0.35)',
      }}>
        {/* Header */}
        <div style={{ background: C.navy, borderRadius: '16px 16px 0 0', padding: '1.25rem 1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{ background: C.steel, borderRadius: 8, padding: '0.4rem' }}>
              <FileText size={16} color={C.navy} />
            </div>
            <div>
              <div style={{ color: 'var(--f-papier)', fontWeight: 700, fontSize: '0.95rem' }}>Vertraulichkeitsvereinbarung</div>
              <div style={{ color: 'rgba(255,255,255,0.65)', fontSize: '0.75rem' }}>Projekt: {projectName}</div>
            </div>
          </div>
          <button onClick={onClose} style={{ background: 'rgba(255,255,255,0.1)', border: 'none', borderRadius: 6, padding: '0.4rem', cursor: 'pointer', color: 'var(--f-papier)' }}>
            <X size={18} />
          </button>
        </div>

        {/* Step: READ */}
        {step === 'read' && (
          <>
            {/* Progress indicator */}
            <div style={{ padding: '0.75rem 1.5rem', background: 'var(--f-weich)', borderBottom: '1px solid var(--f-weich)', display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem' }}>
                <div style={{ width: 22, height: 22, borderRadius: '50%', background: C.navy, color: 'var(--f-papier)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.7rem', fontWeight: 700 }}>1</div>
                <span style={{ fontWeight: 600, color: C.navy }}>NDA lesen</span>
              </div>
              <div style={{ flex: 1, height: 2, background: 'var(--f-linie-stark)', borderRadius: 1 }} />
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem' }}>
                <div style={{ width: 22, height: 22, borderRadius: '50%', background: 'var(--f-linie-stark)', color: 'var(--f-leiser)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.7rem', fontWeight: 700 }}>2</div>
                <span style={{ color: 'var(--f-leiser)' }}>Unterzeichnen</span>
              </div>
            </div>

            {/* NDA text scroll area */}
            <div
              ref={scrollRef}
              onScroll={handleScroll}
              style={{ flex: 1, overflowY: 'auto', padding: '1.5rem' }}
            >
              {/* Laedt die Fassung nicht, wird nichts angezeigt und nichts
                  unterschrieben. Ein Dialog, der im Zweifel irgendeinen Text
                  zeigt, ist schlimmer als einer, der sagt, dass er gerade
                  nichts zeigen kann (v0.466). */}
              {fassungFehler && (
                <div style={{ background: 'var(--f-rot-hell)', border: '1px solid var(--f-linie-stark)', borderRadius: 10, padding: '1rem', marginBottom: '1.25rem', fontSize: '0.84rem', color: 'var(--f-rot)', lineHeight: 1.6 }}>
                  <strong>{t('nda.fassung_fehlt', 'Die Vereinbarung lässt sich gerade nicht laden.')}</strong>
                  <span style={{ display: 'block', marginTop: 4 }}>{fassungFehler}</span>
                  <span style={{ display: 'block', marginTop: 4 }}>
                    {t('nda.fassung_fehlt_hinweis', 'Bitte versuchen Sie es später erneut. Unterzeichnet wird nur, was Ihnen hier vollständig angezeigt wurde.')}
                  </span>
                </div>
              )}
              {!fassung && !fassungFehler && (
                <div style={{ color: 'var(--f-leise)', fontSize: '0.85rem', padding: '1rem 0' }}>
                  {t('nda.fassung_laedt', 'Die Vereinbarung wird geladen …')}
                </div>
              )}

              {/* Parties */}
              <div style={{ background: C.bg, borderRadius: 10, padding: '1.1rem', marginBottom: '1.5rem', border: '1px solid var(--f-linie-stark)' }}>
                <div style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--f-leiser)', letterSpacing: '0.08em', marginBottom: '0.6rem' }}>VERTRAGSPARTEIEN</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem' }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.85rem', color: C.navy }}>{user?.first_name} {user?.last_name}</div>
                    {user?.company && <div style={{ fontSize: '0.8rem', color: 'var(--f-leise)' }}>{user.company}</div>}
                    <div style={{ fontSize: '0.75rem', color: 'var(--f-leise)' }}>{user?.email}</div>
                    {/* v0.490: So, wie die Vereinbarung die Vertragspartei nennt.
                        Was noch fehlt, steht als Lücke da und wird im nächsten
                        Schritt abgefragt. */}
                    {FELDER.map(([k, name]) => (
                      <div key={k} style={{ fontSize: '0.75rem', color: vertrag[k] ? 'var(--f-leise)' : 'var(--f-warn)' }}>
                        {name}: {vertrag[k] || t('nda.wird_erfragt', 'wird im nächsten Schritt erfragt')}
                      </div>
                    ))}
                    <div style={{ fontSize: '0.72rem', color: C.steel, fontWeight: 600, marginTop: '0.2rem' }}>(Interessent)</div>
                  </div>
                  <div>
                    {/* Aus der Vorlage, nicht aus dem Quelltext (v0.466). */}
                    <div style={{ fontWeight: 700, fontSize: '0.85rem', color: C.navy }}>{fassung?.parteien.berater.name || '…'}</div>
                    {fassung?.parteien.berater.ansprechpartner && (
                      <div style={{ fontSize: '0.8rem', color: 'var(--f-leise)' }}>{fassung.parteien.berater.ansprechpartner}</div>
                    )}
                    <div style={{ fontSize: '0.75rem', color: 'var(--f-leise)' }}>
                      {[fassung?.parteien.berater.strasse, fassung?.parteien.berater.ort, fassung?.parteien.berater.land]
                        .filter(Boolean).join(', ')}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: C.steel, fontWeight: 600, marginTop: '0.2rem' }}>(Transaktionsberater)</div>
                  </div>
                </div>
              </div>

              {/* v0.490: Die Vereinbarung ist selbst zweisprachig, deutsch und
                  englisch nebeneinander wie im Hausdokument. Die frühere
                  Zusammenfassung in englischer Sprache ist damit entfallen;
                  sie war ein Behelf, solange der Vertrag nur deutsch vorlag.
                  Einsprachige Vorlagen zeigen weiter diesen Behelf. */}
              {fassung && !fassung.zweisprachig && (
                <RechtsHinweis punkte={[
                  'You undertake to keep all information about this mandate confidential and to use it only to assess the transaction.',
                  'The duty of confidentiality does not cover information that is already public or that you demonstrably knew beforehand.',
                  'You must report any loss of documents immediately.',
                  'German law applies, with the place of jurisdiction named in the German text.',
                ]} />
              )}
              {fassung?.zweisprachig && (
                <div style={{ fontSize: '0.75rem', color: 'var(--f-leise)', marginBottom: '1rem', lineHeight: 1.6 }}>
                  {t('nda.zweisprachig_hinweis', 'Links die deutsche, rechts die englische Fassung. Bei Abweichungen ist nach § 10 Absatz 4 die deutsche Fassung maßgeblich.')}
                </div>
              )}

              <div style={{ marginBottom: '1.25rem' }}>
                <div style={{ display: 'grid', gridTemplateColumns: fassung?.zweisprachig ? '1fr 1fr' : '1fr', gap: '1.25rem' }}>
                  <div>
                    <div style={{ fontWeight: 700, color: C.navy, fontSize: '0.88rem', marginBottom: '0.4rem' }}>Präambel</div>
                    <p style={{ fontSize: '0.83rem', color: 'var(--f-tinte)', lineHeight: 1.7, whiteSpace: 'pre-wrap' }}>
                      {fassung?.praeambel || ''}
                    </p>
                  </div>
                  {fassung?.zweisprachig && (
                    <div>
                      <div style={{ fontWeight: 700, color: 'var(--f-leise)', fontSize: '0.88rem', marginBottom: '0.4rem' }}>Preamble</div>
                      <p style={{ fontSize: '0.83rem', color: 'var(--f-leise)', lineHeight: 1.7, whiteSpace: 'pre-wrap' }}>
                        {fassung?.praeambel_en || ''}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Sections */}
              {(fassung?.paragraphen || []).map((p) => {
                const online = /online/i.test(p.titel);
                return (
                  <div key={p.nummer} style={{ marginBottom: '1rem', paddingLeft: '0.75rem', borderLeft: `3px solid ${online ? C.steel : 'var(--f-linie-stark)'}` }}>
                    <div style={{ fontWeight: 700, color: online ? C.steel : C.navy, fontSize: '0.82rem', marginBottom: '0.3rem' }}>
                      {p.nummer} – {p.titel}
                      {online && <span style={{ fontSize: '0.7rem', background: 'var(--f-warn-hell)', color: 'var(--f-warn)', padding: '0.1rem 0.4rem', borderRadius: 10, marginLeft: '0.5rem' }}>{t('nda.online', 'Gilt für Online-Abschluss')}</span>}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: fassung?.zweisprachig ? '1fr 1fr' : '1fr', gap: '1.25rem' }}>
                      <div>
                        {p.absaetze.map((a, i) => (
                          <p key={i} style={{ fontSize: '0.8rem', color: 'var(--f-leise)', lineHeight: 1.65, marginBottom: '0.35rem' }}>{a}</p>
                        ))}
                        {p.punkte.length > 0 && (
                          <ul style={{ margin: '0.2rem 0 0 1rem', padding: 0 }}>
                            {p.punkte.map((b, i) => (
                              <li key={i} style={{ fontSize: '0.8rem', color: 'var(--f-leise)', lineHeight: 1.6 }}>{b}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                      {fassung?.zweisprachig && (
                        <div>
                          {p.titel_en && (
                            <div style={{ fontWeight: 700, color: 'var(--f-leise)', fontSize: '0.8rem', marginBottom: '0.3rem' }}>
                              {p.nummer} – {p.titel_en}
                            </div>
                          )}
                          {(p.absaetze_en || []).map((a, i) => (
                            <p key={i} style={{ fontSize: '0.8rem', color: 'var(--f-leise)', lineHeight: 1.65, marginBottom: '0.35rem' }}>{a}</p>
                          ))}
                          {(p.punkte_en || []).length > 0 && (
                            <ul style={{ margin: '0.2rem 0 0 1rem', padding: 0 }}>
                              {(p.punkte_en || []).map((b, i) => (
                                <li key={i} style={{ fontSize: '0.8rem', color: 'var(--f-leise)', lineHeight: 1.6 }}>{b}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Woran man diese Fassung wiedererkennt. Steht auch im
                  Nachweis und im Prüfprotokoll (v0.466). */}
              {fassung && (
                <div style={{ marginTop: '1rem', paddingTop: '0.7rem', borderTop: '1px solid var(--f-weich)', fontSize: '0.72rem', color: 'var(--f-leiser)', lineHeight: 1.6 }}>
                  {t('nda.fassung_kennung', 'Fassung')}
                  {fassung.version ? ` ${fassung.version}` : ''} · {fassung.hash.slice(0, 16)}
                  <br />
                  {t('nda.fassung_hinweis', 'Genau dieser Text wird unterzeichnet und als PDF ausgestellt. Die Kennung finden Sie im Nachweis wieder.')}
                </div>
              )}

              {/* Scroll hint */}
              {!scrolled && (
                <div style={{ textAlign: 'center', padding: '0.75rem', color: 'var(--f-leiser)', fontSize: '0.78rem', borderTop: '1px solid var(--f-weich)' }}>
                  ↓ Bitte scrollen Sie bis zum Ende, um fortzufahren
                </div>
              )}
            </div>

            {/* Footer */}
            <div style={{ padding: '1rem 1.5rem', borderTop: '1px solid var(--f-weich)', background: 'var(--f-weich)', borderRadius: '0 0 16px 16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <button onClick={onClose} style={{ padding: '0.6rem 1.25rem', border: '1px solid var(--f-linie-stark)', borderRadius: 8, background: 'var(--f-papier)', cursor: 'pointer', fontSize: '0.875rem', fontWeight: 500, color: 'var(--f-leise)' }}>
                  Abbrechen
                </button>
                <button
                  onClick={() => setStep('sign')}
                  disabled={!scrolled || !fassung}
                  style={{
                    padding: '0.65rem 1.5rem', background: (scrolled && fassung) ? C.navy : 'var(--f-leiser)',
                    color: 'var(--f-papier)', border: 'none', borderRadius: 8,
                    cursor: (scrolled && fassung) ? 'pointer' : 'not-allowed',
                    fontWeight: 700, fontSize: '0.875rem',
                    display: 'flex', alignItems: 'center', gap: '0.4rem',
                    transition: 'background 0.2s',
                  }}
                >
                  NDA gelesen – weiter zur Unterzeichnung →
                </button>
              </div>
            </div>
          </>
        )}

        {/* Step: SIGN */}
        {step === 'sign' && (
          <>
            {/* Progress indicator */}
            <div style={{ padding: '0.75rem 1.5rem', background: 'var(--f-weich)', borderBottom: '1px solid var(--f-weich)', display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem' }}>
                <div style={{ width: 22, height: 22, borderRadius: '50%', background: 'var(--f-gut)', color: 'var(--f-papier)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.7rem' }}>✓</div>
                <span style={{ color: 'var(--f-gut)', fontWeight: 600 }}>NDA gelesen</span>
              </div>
              <div style={{ flex: 1, height: 2, background: C.navy, borderRadius: 1 }} />
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem' }}>
                <div style={{ width: 22, height: 22, borderRadius: '50%', background: C.navy, color: 'var(--f-papier)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.7rem', fontWeight: 700 }}>2</div>
                <span style={{ fontWeight: 600, color: C.navy }}>Unterzeichnen</span>
              </div>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', padding: '1.5rem' }}>
              {/* Legal info box */}
              <div style={{ background: 'var(--f-weich)', borderRadius: 10, padding: '1rem 1.1rem', marginBottom: '1.5rem', border: '1px solid var(--f-linie-stark)' }}>
                <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'flex-start' }}>
                  <Shield size={16} color="var(--f-primaer)" style={{ flexShrink: 0, marginTop: 2 }} />
                  <div style={{ fontSize: '0.8rem', color: 'var(--f-primaer)', lineHeight: 1.65 }}>
                    <strong>{t('nda.online_par10', 'Online-Unterzeichnung gemäß §10 dieser Vereinbarung')}</strong><br />
                    Durch Eingabe Ihres Namens und Bestätigung erkennen Sie die Verbindlichkeit dieser NDA an. Gemäß §10 hat Ihre Online-Zustimmung die gleiche rechtliche Wirkung wie eine handschriftliche Unterschrift. Ihre IP-Adresse, der Zeitstempel und Ihr Name werden im Audit Trail aufgezeichnet. Sie erhalten das unterzeichnete PDF als Nachweis.
                  </div>
                </div>
              </div>

              {/* Summary card */}
              <div style={{ background: C.bg, borderRadius: 10, padding: '1.1rem', marginBottom: '1.5rem', border: '1px solid var(--f-linie-stark)' }}>
                <div style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--f-leiser)', letterSpacing: '0.08em', marginBottom: '0.75rem' }}>ZUSAMMENFASSUNG DER VEREINBARUNG</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem', fontSize: '0.8rem' }}>
                  {[
                    ['Projekt', projectName],
                    ['Gerichtsstand', fassung?.gerichtsstand || 'wird geladen'],
                    ['Datum', today],
                    ['Interessent', `${user?.first_name} ${user?.last_name}`],
                    ['Berater', fassung?.parteien.berater.name || 'wird geladen'],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <span style={{ color: 'var(--f-leiser)', fontSize: '0.72rem' }}>{k}:</span>
                      <span style={{ color: C.navy, fontWeight: 600, marginLeft: '0.4rem' }}>{v}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Sign form */}
              <form onSubmit={handleSign}>
                {/* ── Die Vertragspartei, wie sie im Vertrag steht (v0.490) ──
                    Drei Angaben, die der Vertrag nennt und die wir bisher
                    nirgends hatten. Sie stehen hier und nicht im Profil, weil
                    sie hier gebraucht werden und hier erklärbar sind. Beim
                    nächsten Mandat sind sie schon ausgefüllt. */}
                <div style={{ marginBottom: '1.25rem', padding: '1rem 1.1rem', background: 'var(--f-papier)', border: '1px solid var(--f-linie-stark)', borderRadius: 10 }}>
                  <div style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--f-leiser)', letterSpacing: '0.08em', marginBottom: '0.3rem' }}>
                    {t('nda.vertragspartei', 'IHRE ANGABEN ALS VERTRAGSPARTEI')}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--f-leise)', marginBottom: '0.8rem', lineHeight: 1.6 }}>
                    {t('nda.vertragspartei_warum', 'Diese drei Angaben erscheinen im Kopf der Vereinbarung. Wir merken sie uns für Ihr Profil, beim nächsten Mandat müssen Sie sie nicht erneut eintragen.')}
                  </div>
                  {FELDER.map(([k, name, erklaerung, beispiel]) => (
                    <div key={k} style={{ marginBottom: '0.7rem' }}>
                      <label style={{ display: 'block', fontWeight: 600, color: 'var(--f-tinte)', fontSize: '0.82rem', marginBottom: '0.2rem' }}>
                        {name} *
                      </label>
                      <div style={{ fontSize: '0.72rem', color: 'var(--f-leiser)', marginBottom: '0.25rem' }}>{erklaerung}</div>
                      <input
                        type="text"
                        value={vertrag[k]}
                        onChange={(e) => setVertrag({ ...vertrag, [k]: e.target.value })}
                        placeholder={beispiel}
                        style={{ width: '100%', padding: '0.55rem 0.8rem', border: '1px solid var(--f-linie-stark)', borderRadius: 8, fontSize: '0.875rem', boxSizing: 'border-box' }}
                      />
                    </div>
                  ))}
                </div>

                <div style={{ marginBottom: '1rem' }}>
                  <label style={{ display: 'block', fontWeight: 600, color: 'var(--f-tinte)', fontSize: '0.85rem', marginBottom: '0.4rem' }}>
                    Vollständiger Name *
                    <span style={{ fontWeight: 400, color: 'var(--f-leise)', marginLeft: '0.4rem', fontSize: '0.75rem' }}>{t('nda.wie_ausweis', 'Bitte genau wie in Ihren Ausweisdokumenten')}</span>
                  </label>
                  <input
                    type="text"
                    value={consentName}
                    onChange={e => setConsentName(e.target.value)}
                    required
                    minLength={3}
                    placeholder="Max Mustermann"
                    style={{ width: '100%', padding: '0.7rem 0.9rem', border: '2px solid var(--f-linie-stark)', borderRadius: 8, fontSize: '0.925rem', outline: 'none', fontFamily: 'Georgia, serif', boxSizing: 'border-box', letterSpacing: '0.03em' }}
                    onFocus={e => e.target.style.borderColor = C.navy}
                    onBlur={e => e.target.style.borderColor = 'var(--f-linie-stark)'}
                  />
                  {user?.company && (
                    <div style={{ fontSize: '0.75rem', color: 'var(--f-leise)', marginTop: '0.35rem' }}>
                      Unterzeichnet für: <strong>{user.company}</strong>
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start', padding: '1rem', background: 'var(--f-warn-hell)', borderRadius: 8, border: '1px solid var(--f-linie-stark)', marginBottom: '1rem', cursor: 'pointer' }}
                  onClick={() => setConfirmed(!confirmed)}>
                  <div style={{
                    width: 20, height: 20, border: `2px solid ${confirmed ? C.navy : 'var(--f-linie-stark)'}`,
                    borderRadius: 4, background: confirmed ? C.navy : 'var(--f-papier)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, marginTop: 1,
                    transition: 'all 0.15s',
                  }}>
                    {confirmed && <span style={{ color: 'var(--f-papier)', fontSize: '0.7rem', fontWeight: 700 }}>✓</span>}
                  </div>
                  <p style={{ fontSize: '0.83rem', color: 'var(--f-tinte)', lineHeight: 1.6, margin: 0, userSelect: 'none' }}>
                    Ich, <strong>{consentName || t('nda.ihr_name', '[Ihr Name]')}</strong>, habe die vorstehende Vertraulichkeitsvereinbarung vollständig gelesen und verstanden. Ich erkenne gemäß <strong>§10</strong> die rechtliche Verbindlichkeit dieser Vereinbarung ohne eigenhändige Unterschrift an und verpflichte mich zur Einhaltung aller darin enthaltenen Bestimmungen.
                  </p>
                </div>

                {error && (
                  <div style={{ background: 'var(--f-rot-hell)', border: '1px solid var(--f-linie-stark)', borderRadius: 8, padding: '0.65rem 1rem', marginBottom: '1rem', fontSize: '0.825rem', color: 'var(--f-rot)', display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                    <AlertTriangle size={14} /> {error}
                  </div>
                )}

                <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'space-between' }}>
                  <button type="button" onClick={() => setStep('read')} style={{ padding: '0.6rem 1.1rem', border: '1px solid var(--f-linie-stark)', borderRadius: 8, background: 'var(--f-papier)', cursor: 'pointer', fontSize: '0.875rem', color: 'var(--f-leise)' }}>
                    ← Zurück
                  </button>
                  <button
                    type="submit"
                    disabled={signing || !confirmed}
                    style={{
                      flex: 1, padding: '0.75rem', background: confirmed ? C.navy : 'var(--f-leiser)',
                      color: 'var(--f-papier)', border: 'none', borderRadius: 8, cursor: (signing || !confirmed) ? 'not-allowed' : 'pointer',
                      fontWeight: 700, fontSize: '0.9rem',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem',
                    }}
                  >
                    {signing ? <><Loader size={16} style={{ animation: 'spin 1s linear infinite' }} /> {t('nda.pdf_laeuft', 'PDF wird generiert...')}</> : t('nda.jetzt_zeichnen', '✍ NDA jetzt verbindlich unterzeichnen')}
                  </button>
                </div>
              </form>
            </div>
          </>
        )}

        {/* Step: DONE */}
        {step === 'done' && (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '2.5rem', textAlign: 'center' }}>
            <div style={{ width: 72, height: 72, background: 'var(--f-gut-hell)', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '1.25rem' }}>
              <CheckCircle size={36} color="var(--f-gut)" />
            </div>
            <h2 style={{ fontWeight: 700, color: C.navy, fontSize: '1.3rem', marginBottom: '0.5rem' }}>NDA erfolgreich unterzeichnet</h2>
            <p style={{ color: 'var(--f-leise)', fontSize: '0.875rem', lineHeight: 1.7, maxWidth: 420, marginBottom: '1.5rem' }}>
              Sie haben die Vertraulichkeitsvereinbarung für Projekt <strong>{projectName}</strong> online gemäß §10 verbindlich unterzeichnet. Ihre Anfrage wird nun vom Berater geprüft und freigegeben.
            </p>

            <div style={{ background: C.bg, borderRadius: 10, padding: '1rem 1.25rem', width: '100%', maxWidth: 380, marginBottom: '1.5rem', border: '1px solid var(--f-linie-stark)' }}>
              <div style={{ fontSize: '0.72rem', color: 'var(--f-leiser)', marginBottom: '0.5rem' }}>AUDIT TRAIL</div>
              <div style={{ fontSize: '0.8rem', color: 'var(--f-tinte)', lineHeight: 1.8 }}>
                <div>{t('nda.unterzeichnet_von', 'Unterzeichnet von:')} <strong>{consentName}</strong></div>
                <div>Datum: <strong>{today}</strong></div>
                {user?.company && <div>Unternehmen: <strong>{user.company}</strong></div>}
              </div>
            </div>

            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', justifyContent: 'center' }}>
              <button
                onClick={downloadNDA}
                style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: C.navy, color: 'var(--f-papier)', border: 'none', padding: '0.65rem 1.4rem', borderRadius: 8, cursor: 'pointer', fontWeight: 600, fontSize: '0.875rem' }}
              >
                <Download size={15} /> NDA-PDF herunterladen
              </button>
              <button
                onClick={onClose}
                style={{ padding: '0.65rem 1.25rem', border: `1px solid ${C.navy}`, color: C.navy, background: 'var(--f-papier)', borderRadius: 8, cursor: 'pointer', fontWeight: 600, fontSize: '0.875rem' }}
              >
                Schließen
              </button>
            </div>
          </div>
        )}
      </div>

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}
