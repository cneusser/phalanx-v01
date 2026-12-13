// ─────────────────────────────────────────────────────────────────────────────
// Das Ansprachefenster (v0.542)
//
// Bis hierher wohnte dieses Fenster im Funnel-Board. Seit die Longlist im
// Mandat gefuehrt wird, gibt es zwei Orte, an denen angesprochen wird: aus dem
// Board heraus und aus der freigegebenen Shortlist heraus. Zwei Kopien waeren
// zwei Wahrheiten, und spaetestens beim ersten geaenderten Hinweistext wuesste
// niemand mehr, welche gilt.
//
// Das Fenster entscheidet nichts. Es zeigt, wer die Mail bekommt und wer nicht,
// und der Grund dafuer kommt vom Server. Auch „noch nicht freigegeben" steht
// dort, und das ist die wichtigere der beiden Sperren: Wer vom Verkaeufer nicht
// freigegeben ist, wird nicht angeschrieben.
// ─────────────────────────────────────────────────────────────────────────────
import React, { useEffect, useState } from 'react';
import { Send } from 'lucide-react';
import { api } from '../api/client';

const C = { navy: 'var(--f-tinte)', bg: 'var(--f-weich)', border: 'var(--f-linie)', text: 'var(--f-tinte)', muted: 'var(--f-leise)' };
const SELECT = { width: '100%', padding: '0.5rem 0.6rem', border: `1px solid ${C.border}`, borderRadius: 8, fontSize: '0.82rem', outline: 'none', background: 'var(--f-papier)', boxSizing: 'border-box' };


export default function AnspracheModal({ project, contactIds, onClose, onSent, show }) {
  const [subject, setSubject] = useState(`[Vertraulich] ${project.codename}, vertrauliche Vorabinformation`);
  const [intro, setIntro] = useState('');
  const [reminders, setReminders] = useState(true);
  const [preview, setPreview] = useState(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    api.post(`/crm/deals/${project.id}/campaign/preview`, { contact_ids: contactIds })
      .then(setPreview).catch(e => show('Fehler: ' + e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function send() {
    if (!window.confirm(
      `${preview?.send || 0} Kontakt(e) zum Mandat „${project.codename}" anschreiben?\n\n` +
      `Kontakte ohne Einwilligung erhalten eine Double-Opt-in-Anfrage, Unterlagen gibt es erst nach Zustimmung. ` +
      `Widersprüche werden übersprungen.${reminders ? '\n\nReminder laufen automatisch an Tag 7 und Tag 21.' : ''}`)) return;
    setSending(true);
    try {
      const r = await api.post(`/crm/deals/${project.id}/campaign`, {
        contact_ids: contactIds, subject, intro, reminders_enabled: reminders,
      });
      onSent(r);
    } catch (e) { show('Fehler: ' + e.message); setSending(false); }
  }

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(13,27,54,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
      <div onClick={e => e.stopPropagation()} style={{ background: 'var(--f-papier)', borderRadius: 12, padding: '1.4rem', width: 'min(640px, 100%)', maxHeight: '90vh', overflowY: 'auto' }}>
        <h3 style={{ margin: '0 0 0.3rem', color: C.navy, fontSize: '1.05rem' }}>Mandats-Mailing: {project.codename}</h3>
        <p style={{ margin: '0 0 1rem', fontSize: '0.8rem', color: C.muted, lineHeight: 1.5 }}>
          Eine Mail, drei Zwecke: anonymes Kurzprofil des Mandats, Einwilligung nach DSGVO (Double-Opt-in)
          und ein persönlicher Link zur Pflege der Kontaktdaten.
        </p>

        <label style={{ fontSize: '0.78rem', fontWeight: 700, color: C.text }}>Betreff</label>
        <input value={subject} onChange={e => setSubject(e.target.value)} style={{ ...SELECT, margin: '0.3rem 0 0.9rem' }} />

        <label style={{ fontSize: '0.78rem', fontWeight: 700, color: C.text }}>Persönliche Einleitung (optional)</label>
        <textarea
          value={intro} onChange={e => setIntro(e.target.value)} rows={5}
          placeholder="Leer lassen für den Standardtext: sachliche Vorstellung des Mandats, Hinweis auf Anonymität bis zum NDA."
          style={{ ...SELECT, margin: '0.3rem 0 0.5rem', resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.5 }} />
        <div style={{ fontSize: '0.7rem', color: C.muted, marginBottom: '0.9rem' }}>
          Eckdaten (Branche, Region, Umsatz-/EBITDA-Band), Prozessablauf, Unterschrift und Rechtshinweis werden automatisch ergänzt.
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.82rem', color: C.text, cursor: 'pointer', background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.6rem 0.7rem' }}>
          <input type="checkbox" checked={reminders} onChange={e => setReminders(e.target.checked)} />
          <span>
            <strong>Automatisch nachfassen</strong>: höfliche Erinnerung an <strong>Tag 7</strong>, abschließende Nachfrage an <strong>Tag 21</strong>.
            <span style={{ display: 'block', fontSize: '0.72rem', color: C.muted, marginTop: 2 }}>
              Jede Reaktion (Zustimmung, Absage, Statuswechsel im Funnel) stoppt die Serie sofort. Danach keine weitere Ansprache.
            </span>
          </span>
        </label>

        {preview && (
          <div style={{ marginTop: '1rem', border: `1px solid ${C.border}`, borderRadius: 8, maxHeight: 180, overflowY: 'auto' }}>
            <div style={{ padding: '0.5rem 0.7rem', background: C.bg, fontSize: '0.75rem', fontWeight: 700, color: C.navy, position: 'sticky', top: 0 }}>
              {preview.send} Empfänger · {preview.skip} übersprungen
            </div>
            {preview.recipients.map(r => (
              <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '0.35rem 0.7rem', fontSize: '0.74rem', borderTop: '1px solid var(--f-weich)', opacity: r.skip ? 0.55 : 1 }}>
                <span style={{ color: C.text }}>{r.name} <span style={{ color: C.muted }}>{r.email}</span></span>
                <span style={{ whiteSpace: 'nowrap', color: r.skip ? 'var(--f-rot)' : (r.needs_consent ? 'var(--f-warn)' : 'var(--f-gut)'), fontWeight: 700 }}>
                  {r.skip || (r.needs_consent ? 'Einwilligung nötig' : 'eingewilligt')}
                </span>
              </div>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', marginTop: '1.2rem' }}>
          <button onClick={onClose} style={{ background: 'var(--f-papier)', color: C.muted, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.55rem 1rem', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer' }}>Abbrechen</button>
          <button onClick={send} disabled={sending || !preview?.send} style={{
            display: 'inline-flex', alignItems: 'center', gap: 6,
            background: sending || !preview?.send ? 'var(--f-linie-stark)' : C.navy, color: 'var(--f-papier)', border: 'none', borderRadius: 8,
            padding: '0.55rem 1.2rem', fontSize: '0.82rem', fontWeight: 700, cursor: sending || !preview?.send ? 'default' : 'pointer',
          }}>
            <Send size={14} /> {sending ? 'Wird versendet…' : `An ${preview?.send || 0} versenden`}
          </button>
        </div>
      </div>
    </div>
  );
}
