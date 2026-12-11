import React, { useState, useRef, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useT } from '../i18n';
import { api } from '../api/client';
import CapitalMatchLogo from '../components/CapitalMatchLogo';
import Turnstile from '../components/Turnstile';

// Die Farben dieser Seite zeigen seit v0.536 auf die Marke (styles/marke.css).
// Oeffentliche Seiten folgen der Marke, nicht der Arbeitsflaeche.
const C = {
  navy:    'var(--pxl-primaer)',
  steel:   'var(--pxl-primaer)',
  lightBg: 'var(--pxl-papier)',
  xLight:  'var(--pxl-flaeche)',
  gray:    'var(--pxl-leise)',
  border:  'var(--pxl-linie)',
};

// ── Die Gründe im Klartext (v0.465) ────────────────────────────────────────
//
// Vorher stand dort das Schlüsselwort des Servers in Klammern, etwa
// „(kein_staff_konto)". Das sagt dem, der es gebaut hat, alles, und dem, der
// sich anmelden will, nichts. Jeder Grund nennt jetzt auch, was zu tun ist.
const SSO_GRUND = {
  kein_konto: 'Zu Ihrer Phalanx-OS-Kennung gibt es hier kein Mitarbeiterkonto. '
    + 'Ein Konto wird nicht automatisch angelegt; bitte wenden Sie sich an die Verwaltung.',
  kein_staff_konto: 'Ihr Konto ist hier nicht als Mitarbeiterkonto geführt. '
    + 'Dieser Weg steht nur Mitarbeitenden der Phalanx GmbH offen.',
  konto_inaktiv: 'Ihr Konto ist deaktiviert.',
  sitzung_abgelaufen: 'Der Anmeldevorgang hat zu lange gedauert oder wurde in einem anderen '
    + 'Fenster begonnen. Bitte noch einmal von hier aus starten.',
  state_ungueltig: 'Der Anmeldevorgang passt nicht zu diesem Fenster. Bitte noch einmal von hier aus starten.',
  token_tausch_fehlgeschlagen: 'Phalanx OS hat den Anmeldecode nicht anerkannt. '
    + 'Das deutet auf eine abweichende Rücksprungadresse hin.',
  id_token_ungueltig: 'Der Nachweis von Phalanx OS liess sich nicht prüfen.',
  nicht_konfiguriert: 'Die Anbindung an Phalanx OS ist hier nicht eingerichtet.',
  fehlende_parameter: 'Phalanx OS hat den Vorgang unvollständig zurückgegeben.',
  unerwarteter_fehler: 'Unterwegs ist etwas schiefgegangen. Der Grund steht im Prüfpfad der Verwaltung.',
};

export default function Login() {
  const [challenge, setChallenge] = useState(null);   // 2FA: Zwischenschritt nach dem Passwort
  const [code, setCode] = useState('');
  const t = useT();
  const { login, loginTwoFactor } = useAuth();
  const navigate = useNavigate();
  // Sprint 19: Rücksprung nach dem Login (z. B. aus einer Mandats-Einladung)
  const [params] = useSearchParams();
  const redirect = params.get('redirect');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [unverified, setUnverified] = useState(false);
  const [resendMsg, setResendMsg] = useState('');
  const [tsToken, setTsToken] = useState('');
  const [tsReset, setTsReset] = useState(0);   // erzwingt ein frisches Turnstile-Token nach Fehlversuch
  const [tsStatus, setTsStatus] = useState('loading');
  // ── Auf den Roboter-Test warten, statt leer abzuschicken (v0.497) ────────
  //
  // Bisher ging das Formular sofort los. War der Test noch nicht fertig, ging
  // ein leeres Token hinaus, und der Server antwortete „Bitte bestaetigen Sie
  // den Sicherheitscheck". Auf der Seite war dann nichts zu bestaetigen, und
  // es sah aus, als funktioniere die Pruefung nicht.
  const tsRef = useRef({ token: '', status: 'loading' });
  tsRef.current = { token: tsToken, status: tsStatus };
  const warteAufTest = async () => {
    // v0.498: Ist gar kein Test eingerichtet, gibt es nichts, worauf zu warten
    // waere. Ohne diesen Fall wartete das Formular zehn Sekunden ins Leere.
    if (tsRef.current.status === 'aus') return '';
    if (tsRef.current.token) return tsRef.current.token;
    if (tsRef.current.status === 'unavailable') return '__unavailable__';
    for (let i = 0; i < 40; i += 1) {            // bis zu zehn Sekunden
      await new Promise((r) => setTimeout(r, 250));
      if (tsRef.current.status === 'aus') return '';
      if (tsRef.current.token) return tsRef.current.token;
      if (tsRef.current.status === 'unavailable') return '__unavailable__';
    }
    return '';
  };

  const [ssoEnabled, setSsoEnabled] = useState(false);
  const ssoError = params.get('sso_error');
  // v0.515: Wer hier landet, weil die Sitzung endete, soll das lesen können.
  // Ohne diesen Satz sieht eine abgelaufene Sitzung aus wie ein Rauswurf.
  const grund = params.get('grund');

  useEffect(() => {
    api.get('/auth/config').then((c) => setSsoEnabled(!!c.phalanx_sso_enabled)).catch(() => {});
  }, []);

  // Wohin nach erfolgreichem Login? (Rücksprung nur auf interne Pfade, kein Open Redirect)
  const goAfterLogin = (user) => {
    if (redirect && redirect.startsWith('/')) navigate(redirect);
    else if (['super_admin', 'tenant_owner', 'advisor', 'assistant', 'analyst'].includes(user.role)) navigate('/admin');
    else if (user.role === 'seller') navigate('/verkaeuferdashboard');
    else navigate('/dashboard');
  };

  const submitCode = async (e) => {
    e.preventDefault();
    setLoading(true); setError('');
    try {
      const user = await loginTwoFactor(challenge, code.trim());
      goAfterLogin(user);
    } catch (err) {
      setError(err.message);
      if (err.code === 'CHALLENGE_EXPIRED') { setChallenge(null); setCode(''); }
    } finally { setLoading(false); }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(''); setUnverified(false); setResendMsg('');
    try {
      const user = await login(email, password, await warteAufTest());
      // Sprint 13: Zweiter Faktor verlangt → Code-Eingabe statt Weiterleitung
      if (user && user.twofa_required) { setChallenge(user.challenge); setLoading(false); return; }
      goAfterLogin(user);
    } catch (err) {
      setError(err.message);
      if ((err.message || '').includes('bestätigen Sie zuerst Ihre E-Mail')) setUnverified(true);
      // Frisches Token holen: das verbrauchte/abgelaufene würde sonst beim nächsten
      // Versuch erneut abgelehnt, obwohl das Kästchen „Erfolg" zeigt.
      setTsToken(''); setTsReset(k => k + 1);
    } finally {
      setLoading(false);
    }
  };

  const resend = async () => {
    setResendMsg('');
    try { const d = await api.post('/auth/resend-verification', { email }); setResendMsg(d.message); }
    catch (e) { setResendMsg('Fehler: ' + e.message); }
  };

  return (
    <div style={{
      minHeight: '100vh',
      background: `linear-gradient(135deg, var(--pxl-papier) 0%, var(--pxl-flaeche) 100%)`,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '2rem 1rem',
    }}>
      <div style={{
        background: '#fff',
        borderRadius: 16,
        padding: '2.5rem',
        boxShadow: '0 4px 32px rgba(26,77,138,0.10)',
        width: '100%',
        maxWidth: 420,
        border: `1px solid ${C.border}`,
      }}>
        {/* Logo */}
        <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '1rem' }}>
            <CapitalMatchLogo textSize={36} white={false} showClaim={false} />
          </div>
          <p style={{ color: C.gray, fontSize: '0.82rem', marginTop: '0.5rem', letterSpacing: '0.02em' }}>
            {t('auth.claim', 'Exklusive Mandatsplattform · eine Marke der Phalanx GmbH')}
          </p>
        </div>

        {/* Error */}
        {/* Der SSO-Grund steht ausserhalb des SSO-Blocks (v0.465). Vorher
            hing er daran, dass die Anbindung als eingeschaltet gemeldet wird.
            Fiel diese Abfrage aus, verschwand mit dem Knopf auch die
            Begründung, und der Benutzer sah eine blanke Anmeldeseite. */}
        {ssoError && (
          <div style={{ background: 'var(--pxl-fehler-hell)', color: 'var(--pxl-fehler)', borderRadius: 8, padding: '0.6rem 0.85rem', fontSize: '0.8rem', marginBottom: '0.9rem', lineHeight: 1.55 }}>
            <strong>{t('auth.sso_failed', 'Anmeldung über Phalanx OS nicht möglich')}</strong>
            <span style={{ display: 'block', marginTop: 3 }}>{SSO_GRUND[ssoError] || ssoError}</span>
            <span style={{ display: 'block', marginTop: 3 }}>
              {t('auth.sso_fallback', 'Bitte melden Sie sich mit E-Mail und Passwort an.')}
            </span>
          </div>
        )}

        {grund && !ssoError && (
          <div style={{ background: 'var(--pxl-warnung-hell)', color: 'var(--pxl-warnung)', borderRadius: 8, padding: '0.6rem 0.85rem', fontSize: '0.8rem', marginBottom: '0.9rem', lineHeight: 1.55 }}>
            {grund === 'abgelaufen'
              ? 'Ihre Sitzung ist abgelaufen. Aus Sicherheitsgründen endet eine Anmeldung nach sieben Tagen. Bitte melden Sie sich erneut an, danach geht es dort weiter, wo Sie waren.'
              : 'Ihre Anmeldung liess sich nicht prüfen. Bitte melden Sie sich erneut an.'}
          </div>
        )}

        {error && (
          <div style={{
            background: 'var(--pxl-fehler-hell)',
            borderRadius: 8,
            padding: '0.75rem 1rem',
            marginBottom: '1.25rem',
            fontSize: '0.85rem',
            color: 'var(--pxl-fehler)',
            border: '1px solid var(--pxl-linie)',
          }}>
            {error}
            {unverified && (
              <div style={{ marginTop: '0.6rem' }}>
                <button type="button" onClick={resend} style={{ background: 'none', border: 'none', color: 'var(--pxl-primaer)', fontWeight: 700, cursor: 'pointer', padding: 0, textDecoration: 'underline', fontSize: '0.83rem' }}>{t('auth.resend_verification', 'Bestätigungs-E-Mail erneut senden')}</button>
                {resendMsg && <div style={{ marginTop: '0.4rem', color: 'var(--pxl-gut)', fontSize: '0.8rem' }}>{resendMsg}</div>}
              </div>
            )}
          </div>
        )}

        {/* Form */}
        {/* Sprint 13: Zweiter Faktor */}
        {challenge ? (
          <form onSubmit={submitCode}>
            <div style={{ background: 'var(--pxl-flaeche)', border: '1px solid var(--pxl-linie)', borderRadius: 8, padding: '0.8rem 1rem', marginBottom: '1rem', fontSize: '0.83rem', color: 'var(--pxl-leise)', lineHeight: 1.55 }}>
              {t('auth.twofactor_hint', 'Ihr Konto ist mit Zwei-Faktor-Authentifizierung geschützt. Bitte geben Sie den 6-stelligen Code aus Ihrer Authenticator-App ein, oder einen Ihrer Backup-Codes.')}
            </div>
            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: 'var(--pxl-ink)', marginBottom: 4 }}>
              {t('auth.code', 'Code')}
            </label>
            <input
              value={code}
              onChange={e => setCode(e.target.value)}
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="123456"
              style={{ width: '100%', padding: '0.75rem 0.9rem', border: '1px solid var(--pxl-linie)', borderRadius: 8, fontSize: '1.1rem', letterSpacing: '0.25em', textAlign: 'center', outline: 'none', boxSizing: 'border-box', fontFamily: 'monospace' }}
            />
            <button type="submit" disabled={loading || code.trim().length < 6} style={{
              width: '100%', marginTop: '1rem', padding: '0.8rem', background: loading || code.trim().length < 6 ? 'var(--pxl-linie)' : 'var(--pxl-primaer)',
              color: '#fff', border: 'none', borderRadius: 8, fontWeight: 700, fontSize: '0.95rem', cursor: 'pointer',
            }}>
              {loading ? t('auth.checking', 'Prüfe…') : t('auth.confirm', 'Bestätigen')}
            </button>
            <button type="button" onClick={() => { setChallenge(null); setCode(''); setError(''); }} style={{
              width: '100%', marginTop: '0.6rem', padding: '0.6rem', background: 'none', border: 'none',
              color: 'var(--pxl-leise)', fontSize: '0.82rem', cursor: 'pointer',
            }}>
              {t('common.cancel', 'Abbrechen')}
            </button>
          </form>
        ) : (
        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: '1rem' }}>
            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: C.navy, marginBottom: '0.35rem' }}>
              {t('auth.email', 'E-Mail')} *
            </label>
            <input
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
              autoComplete="email"
              style={{
                width: '100%',
                padding: '0.65rem 0.9rem',
                border: `1px solid ${C.border}`,
                borderRadius: 7,
                fontSize: '0.9rem',
                outline: 'none',
                background: C.xLight,
                boxSizing: 'border-box',
              }}
            />
          </div>

          <div style={{ marginBottom: '0.5rem' }}>
            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: C.navy, marginBottom: '0.35rem' }}>
              {t('auth.password', 'Passwort')} *
            </label>
            <input
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
              autoComplete="current-password"
              style={{
                width: '100%',
                padding: '0.65rem 0.9rem',
                border: `1px solid ${C.border}`,
                borderRadius: 7,
                fontSize: '0.9rem',
                outline: 'none',
                background: C.xLight,
                boxSizing: 'border-box',
              }}
            />
          </div>

          {/* Passwort vergessen */}
          <div style={{ textAlign: 'right', marginBottom: '0.75rem' }}>
            <Link to="/passwort-vergessen" style={{ fontSize: '0.8rem', color: C.steel, textDecoration: 'none', fontWeight: 500 }}>
              {t('auth.forgot', 'Passwort vergessen?')}
            </Link>
          </div>

          {/* Roboter-Test (nur sichtbar, wenn Cloudflare Turnstile konfiguriert ist) */}
          <Turnstile onToken={setTsToken} resetKey={tsReset} onStatus={setTsStatus} />

          <button
            type="submit"
            disabled={loading}
            style={{
              width: '100%',
              background: C.navy,
              color: '#fff',
              border: 'none',
              padding: '0.85rem',
              borderRadius: 8,
              fontWeight: 700,
              fontSize: '0.95rem',
              cursor: loading ? 'not-allowed' : 'pointer',
              opacity: loading ? 0.7 : 1,
            }}
          >
            {loading ? t('auth.submitting', 'Anmelden…') : t('nav.login', 'Anmelden')}
          </button>
        </form>
        )}

        {ssoEnabled && !challenge && (
          <div style={{ marginTop: '1.1rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', margin: '0.5rem 0 0.9rem', color: C.gray, fontSize: '0.78rem' }}>
              <span style={{ flex: 1, height: 1, background: C.border }} /> oder <span style={{ flex: 1, height: 1, background: C.border }} />
            </div>
            <a href="/api/auth/phalanx/start" style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem',
              width: '100%', boxSizing: 'border-box', background: '#fff', color: C.navy,
              border: `1.5px solid ${C.navy}`, padding: '0.8rem', borderRadius: 8, fontWeight: 700,
              fontSize: '0.9rem', textDecoration: 'none',
            }}>
              {t('auth.sso_button', 'Mit Phalanx OS anmelden')}
            </a>
            <div style={{ textAlign: 'center', marginTop: '0.5rem', fontSize: '0.72rem', color: C.gray }}>
              {t('auth.sso_note', 'Für Mitarbeitende der Phalanx GmbH')}
            </div>
          </div>
        )}

        <div style={{ textAlign: 'center', marginTop: '1.5rem', fontSize: '0.85rem', color: C.gray }}>
          {t('auth.no_account', 'Noch kein Konto?')}{' '}
          <Link to="/registrieren" style={{ color: C.navy, fontWeight: 700 }}>{t('auth.register_now', 'Jetzt registrieren')}</Link>
        </div>
      </div>
    </div>
  );
}
