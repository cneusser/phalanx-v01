import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { CheckCircle, XCircle, MailWarning } from 'lucide-react';

// Die Farben dieser Seite zeigen seit v0.536 auf die Marke (styles/marke.css).
// Oeffentliche Seiten folgen der Marke, nicht der Arbeitsflaeche.
const C = { navy: 'var(--pxl-ink)', accent: 'var(--pxl-primaer)', bg: 'var(--pxl-flaeche)', card: '#fff', border: 'var(--pxl-linie)', muted: 'var(--pxl-leise)' };

export default function VerifyEmail() {
  const [state, setState] = useState('loading'); // loading | ok | expired | error
  const [msg, setMsg] = useState('');

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('token');
    if (!token) { setState('error'); setMsg('Kein Bestätigungslink gefunden.'); return; }
    api.post('/auth/verify-email', { token })
      .then(d => { setState('ok'); setMsg(d.message); })
      .catch(e => { setState(e.message && e.message.includes('abgelaufen') ? 'expired' : 'error'); setMsg(e.message); });
  }, []);

  const icon = state === 'ok' ? <CheckCircle size={34} color="var(--pxl-gut)" /> : state === 'expired' ? <MailWarning size={34} color="var(--pxl-warnung)" /> : state === 'error' ? <XCircle size={34} color="var(--pxl-fehler)" /> : null;

  return (
    <div style={{ background: C.bg, minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '2rem 1.5rem' }}>
      <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, padding: '2.5rem', maxWidth: 460, width: '100%', textAlign: 'center' }}>
        {state === 'loading' ? <div style={{ color: C.muted }}>E-Mail wird bestätigt…</div> : (
          <>
            <div style={{ marginBottom: '0.9rem' }}>{icon}</div>
            <h1 style={{ fontSize: '1.25rem', fontWeight: 800, color: C.navy, marginBottom: '0.5rem' }}>
              {state === 'ok' ? 'E-Mail bestätigt' : state === 'expired' ? 'Link abgelaufen' : 'Bestätigung fehlgeschlagen'}
            </h1>
            <p style={{ color: C.muted, fontSize: '0.9rem', marginBottom: '1.5rem', lineHeight: 1.6 }}>{msg}</p>
            {state === 'ok'
              ? <Link to="/login" style={{ background: C.navy, color: '#fff', padding: '0.7rem 1.5rem', borderRadius: 8, textDecoration: 'none', fontWeight: 700, fontSize: '0.88rem' }}>Zur Anmeldung</Link>
              : <Link to="/login" style={{ color: C.accent, fontWeight: 600, textDecoration: 'none', fontSize: '0.88rem' }}>Zur Anmeldung (neue Bestätigung anfordern)</Link>}
          </>
        )}
      </div>
    </div>
  );
}
