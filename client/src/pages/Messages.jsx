import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Send, UserPlus, Check, X, MessageSquare, ShieldCheck, ArrowUpRight, Pencil, Trash2, Clock, FileText } from 'lucide-react';
import { useT } from '../i18n';
import { ordnen, GRENZE } from '../utils/konversationen';

// Die Farben dieser Seite zeigen seit v0.534 auf das Gestaltungsregelwerk
// (arbeitsflaeche.css). Die Werte selbst stehen dort und nirgends sonst.
const C = { navy: 'var(--f-tinte)', accent: 'var(--f-primaer)', steel: 'var(--f-primaer)', bg: 'var(--f-grund)', card: 'var(--f-papier)', border: 'var(--f-linie)', text: 'var(--f-tinte)', muted: 'var(--f-leise)' };

export default function Messages() {
  const t = useT();
  const { user, isAdmin } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [threads, setThreads] = useState([]);
  const [connections, setConnections] = useState([]);
  const [active, setActive] = useState(null); // partner_id
  const [thread, setThread] = useState(null);
  const [body, setBody] = useState('');
  const [addEmail, setAddEmail] = useState('');
  // Liste der Konversationen (v0.420): Suche und eine Grenze, ab der der
  // gelesene Teil eingeklappt bleibt.
  const [suche, setSuche] = useState('');
  const [alleZeigen, setAlleZeigen] = useState(false);
  const [msg, setMsg] = useState('');
  // v0.399: Nachbessern im Zustellfenster
  const [bearbeitet, setBearbeitet] = useState(null);   // id der Nachricht in Bearbeitung
  const [entwurf, setEntwurf] = useState('');
  const [jetzt, setJetzt] = useState(Date.now());       // laesst die Restzeit herunterzaehlen
  // Q&A im Gespraech (v0.437)
  const [fragen, setFragen] = useState([]);          // offene Q&A-Fragen dieses Partners
  const [datenraeume, setDatenraeume] = useState([]); // Mandate dieses Kontakts mit Stand (v0.481)
  const [antwortAuf, setAntwortAuf] = useState(null); // Frage, die gerade beantwortet wird
  const [dokWahl, setDokWahl] = useState(null);       // { projectId } waehrend der Dokumentauswahl
  const [dokListe, setDokListe] = useState(null);     // { dateien, ordner }
  const [dokSuche, setDokSuche] = useState('');
  const [zitat, setZitat] = useState(null);          // Nachricht, auf die geantwortet wird
  const [vorgemerkt, setVorgemerkt] = useState([]);   // Nachrichten, die ins Q&A sollen
  const [qaEntwurf, setQaEntwurf] = useState(null);   // { id, frage, antwort, project_id, fuer_alle }
  const [qaFunde, setQaFunde] = useState(null);       // gefundene Namen vor dem Veroeffentlichen
  const [offenJeKontakt, setOffenJeKontakt] = useState({});  // wie viele Fragen warten je Gespraech
  const [mandate, setMandate] = useState(null);      // Mandate zur Auswahl, wenn das Gespraech keines nennt
  const endRef = useRef();
  const feldRef = useRef();

  // Einmal pro Sekunde neu rechnen, damit „noch 7:12" wirklich laeuft.
  useEffect(() => { const t = setInterval(() => setJetzt(Date.now()), 1000); return () => clearInterval(t); }, []);
  // Das Textfeld waechst mit dem Text, bis zu einer Obergrenze.
  useEffect(() => {
    const el = feldRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 200) + 'px';
  }, [body]);

  const loadThreads = useCallback(() => {
    api.get('/messages/threads').then(setThreads).catch(() => {});
    // Wo wartet eine Q&A-Frage? Scheitert das, bleibt die Liste ohne
    // Kennzeichen: eine nicht geladene Q&A darf die Nachrichten nicht stoeren.
    api.get('/messages/qa/offen').then((d) => setOffenJeKontakt(d || {})).catch(() => setOffenJeKontakt({}));
    api.get('/messages/qa/vorgemerkt').then((d) => setVorgemerkt(d || [])).catch(() => setVorgemerkt([]));
  }, []);
  const loadConnections = useCallback(() => { api.get('/messages/connections').then(setConnections).catch(() => {}); }, []);
  useEffect(() => { loadThreads(); loadConnections(); }, [loadThreads, loadConnections]);
  // Sprint 15: Thread automatisch öffnen, wenn aus einem Mandat heraus verlinkt
  useEffect(() => {
    const openPartner = location.state && location.state.openPartner;
    if (openPartner) openThread(openPartner);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state]);

  const openThread = useCallback((pid) => {
    setActive(pid);
    setAntwortAuf(null); setDokWahl(null);
    api.get(`/messages/thread/${pid}`).then(d => { setThread(d); setTimeout(() => endRef.current?.scrollIntoView(), 50); loadThreads(); }).catch(e => setMsg('Fehler: ' + e.message));
    // Offene Q&A-Fragen dieses Gespraechspartners. Scheitert das, bleibt es bei
    // einer leeren Liste: eine nicht geladene Q&A darf das Gespraech nicht
    // blockieren.
    api.get(`/messages/qa/offen/${pid}`).then((d) => setFragen(d || [])).catch(() => setFragen([]));
    ladeDatenraeume(pid);
  }, [loadThreads]);

  // Welche Datenräume dieses Kontakts sind offen? Nur für Pflegende. Scheitert
  // die Abfrage, bleibt die Leiste leer: Es wird nie ein Knopf gezeigt, dessen
  // Mandat nicht bestätigt ist.
  function ladeDatenraeume(pid) {
    if (!isAdmin || !pid) { setDatenraeume([]); return; }
    api.get(`/admin/users/${pid}/datenraum-offen`)
      .then((d) => setDatenraeume(Array.isArray(d) ? d : []))
      .catch(() => setDatenraeume([]));
  }

  // ── Eine einzelne Blase zitieren, kopieren, vormerken ─────────────────────
  //
  // Zitieren setzt die Nachricht über das Eingabefeld statt den Text hinein zu
  // kopieren. Der Unterschied ist wichtig: Ein eingefügter Zitatblock wandert
  // beim Tippen mit und lässt sich versehentlich zerschneiden; ein Verweis
  // darüber bleibt, was er ist, und der Empfänger sieht, worauf sich die
  // Antwort bezieht.
  function kopiere(text) {
    try {
      navigator.clipboard.writeText(String(text || ''));
      setMsg('In die Zwischenablage kopiert.');
    } catch { setMsg('Fehler: Die Zwischenablage ist in diesem Browser nicht verfügbar.'); }
  }
  async function vormerken(m, an) {
    try {
      await api.post(`/messages/${m.id}/qa-vormerken`, { an });
      setMsg(an ? 'Für das Q&A vorgemerkt.' : 'Vormerkung entfernt.');
      ladeVorgemerkt();
    } catch (e) { setMsg('Fehler: ' + e.message); }
  }
  const ladeVorgemerkt = useCallback(() => {
    api.get('/messages/qa/vorgemerkt').then((d) => setVorgemerkt(d || [])).catch(() => setVorgemerkt([]));
  }, []);

  // ── Aus einer Vormerkung einen Q&A-Eintrag machen ─────────────────────────
  function beginneQa(v) {
    setQaFunde(null);
    if (!mandate) api.get('/messages/qa/mandate').then((d) => setMandate(d || [])).catch(() => setMandate([]));
    setQaEntwurf({ id: v.id, frage: v.body, antwort: '', project_id: v.project_id || '', fuer_alle: true });
  }
  async function pruefeNamen() {
    if (!qaEntwurf) return;
    try {
      const d = await api.post('/messages/qa/pruefen', {
        frage: qaEntwurf.frage, antwort: qaEntwurf.antwort, project_id: qaEntwurf.project_id || null,
      });
      setQaFunde(d.funde || []);
      setMsg((d.funde || []).length ? 'Bitte sehen Sie sich die gefundenen Stellen an.' : 'Keine Namen gefunden.');
    } catch (e) { setMsg('Fehler: ' + e.message); }
  }
  async function veroeffentliche() {
    if (!qaEntwurf) return;
    try {
      await api.post(`/messages/${qaEntwurf.id}/qa-veroeffentlichen`, {
        frage: qaEntwurf.frage, antwort: qaEntwurf.antwort,
        project_id: qaEntwurf.project_id, fuer_alle: qaEntwurf.fuer_alle,
      });
      setMsg(qaEntwurf.fuer_alle ? 'Im Q&A des Mandats veröffentlicht, sichtbar für freigegebene Interessenten.' : 'Im Q&A hinterlegt, nicht veröffentlicht.');
      setQaEntwurf(null); setQaFunde(null); ladeVorgemerkt();
    } catch (e) { setMsg('Fehler: ' + e.message); }
  }

  // ── Eine Q&A-Frage beantworten ────────────────────────────────────────────
  // Der Text geht als Nachricht hinaus und wird zugleich im Q&A des Mandats
  // als Antwort gefuehrt.
  async function beantworte() {
    if (!antwortAuf || !body.trim()) return;
    try {
      await api.post(`/messages/qa/${antwortAuf.id}/antwort`, { body });
      setBody(''); setAntwortAuf(null);
      setMsg('Antwort gesendet und im Q&A des Mandats hinterlegt.');
      openThread(active);
    } catch (e) { setMsg('Fehler: ' + e.message); }
  }

  // ── Auf ein Dokument verweisen ────────────────────────────────────────────
  // Nennt das Gespraech noch kein Mandat, wird zuerst eines gewaehlt. Vorher
  // erschien der Knopf in solchen Gespraechen gar nicht, und ein Werkzeug, das
  // nur manchmal da ist, gilt als kaputt.
  async function starteVerweis() {
    const vorgabe = (antwortAuf && antwortAuf.project_id) || (mandateCtx && mandateCtx.project_id);
    if (vorgabe) return oeffneDokumente(vorgabe);
    setDokWahl({ projectId: null }); setDokListe(null); setDokSuche('');
    try { setMandate(await api.get('/messages/qa/mandate') || []); }
    catch (e) { setMsg('Fehler: ' + e.message); setDokWahl(null); }
  }
  async function oeffneDokumente(projectId) {
    setDokWahl({ projectId }); setDokListe(null); setDokSuche('');
    try { setDokListe(await api.get(`/messages/qa/dokumente/${projectId}`)); }
    catch (e) { setMsg('Fehler: ' + e.message); setDokWahl(null); }
  }
  /** Den Verweis an den Text anhaengen. Der Empfaenger landet damit genau dort. */
  function fuegeVerweisEin(datei) {
    const url = `${window.location.origin}/projekte/${dokWahl.projectId}?dok=${datei.id}`;
    setBody((b) => (b ? b.replace(/\s*$/, '') + '\n\n' : '') + `${datei.name}: ${url}`);
    setDokWahl(null);
  }
  /** Ordnerpfad einer Datei, damit gleichnamige Dateien unterscheidbar sind. */
  function dokPfad(datei) {
    if (!dokListe) return '';
    const nach = new Map((dokListe.ordner || []).map((o) => [Number(o.id), o]));
    const teile = [];
    let p = datei.parent_id == null ? null : nach.get(Number(datei.parent_id));
    let tiefe = 0;
    while (p && tiefe < 20) { teile.unshift(p.name); p = p.parent_id == null ? null : nach.get(Number(p.parent_id)); tiefe++; }
    return teile.join(' / ');
  }

  async function send() {
    if (!body.trim() || !active) return;
    // Das Zitat geht als eingerückter Block voran, damit der Empfänger sieht,
    // worauf sich die Antwort bezieht. Lange Zitate werden gekürzt: ein ganzer
    // Absatz vor jeder Antwort macht den Verlauf unlesbar.
    const text = zitat
      ? `> ${String(zitat.body || '').replace(/\s+/g, ' ').slice(0, 220)}${String(zitat.body || '').length > 220 ? '…' : ''}\n\n${body}`
      : body;
    try {
      await api.post('/messages/send', { recipient_id: active, body: text });
      setBody(''); setZitat(null); openThread(active);
    } catch (e) { setMsg('Fehler: ' + e.message); }
  }

  // Enter macht eine neue Zeile. Gesendet wird über den Knopf oder mit
  // Befehlstaste beziehungsweise Strg zusammen mit Enter.
  function tastendruck(e) {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (antwortAuf) beantworte(); else send(); }
  }

  // Restzeit einer eigenen, noch nicht zugestellten Nachricht in Sekunden.
  function rest(m) {
    if (!m.zustellung_ab || m.benachrichtigt_am) return 0;
    const s2 = Math.ceil((new Date(m.zustellung_ab).getTime() - jetzt) / 1000);
    return s2 > 0 ? s2 : 0;
  }
  const mmss = (s2) => `${Math.floor(s2 / 60)}:${String(s2 % 60).padStart(2, '0')}`;

  async function speichereAenderung(id) {
    if (!entwurf.trim()) return;
    setMsg('');
    try {
      await api.put(`/messages/${id}`, { body: entwurf });
      setBearbeitet(null); setEntwurf(''); openThread(active);
    } catch (e) { setMsg('Fehler: ' + e.message); }
  }

  async function nimmZurueck(id) {
    if (!window.confirm(t('msg.zuruecknehmen_frage', 'Diese Nachricht zurücknehmen? Sie wurde noch nicht zugestellt.'))) return;
    setMsg('');
    try { await api.delete(`/messages/${id}`); openThread(active); }
    catch (e) { setMsg('Fehler: ' + e.message); }
  }
  // Mandatsbezug der Konversation: jüngste Nachricht mit Mandat (für Berater-Aktionen).
  const mandateCtx = thread && [...thread.messages].reverse().find(m => m.project_id);
  async function approveNda(projectId, codename) {
    setMsg('');
    if (!window.confirm(`Datenraum für ${codename} freigeben?\n\n${thread.partner.name} erhält damit Zugriff auf den Datenraum dieses Mandats und wird per E-Mail informiert.`)) return;
    try {
      const d = await api.post(`/admin/projects/${projectId}/interests/${active}/approve-nda`, {});
      setMsg(`Datenraum ${d.codename || codename} freigegeben ✓`);
      ladeDatenraeume(active);
      openThread(active);
    } catch (e) { setMsg('Fehler: ' + e.message); }
  }

  async function addContact() {
    if (!addEmail.trim()) return;
    setMsg('');
    try { await api.post('/messages/connections', { email: addEmail }); setAddEmail(''); setMsg('Kontaktanfrage gesendet.'); loadConnections(); }
    catch (e) { setMsg('Fehler: ' + e.message); }
  }
  async function decide(id, action) {
    try { await api.put(`/messages/connections/${id}`, { action }); loadConnections(); loadThreads(); } catch (e) { setMsg('Fehler: ' + e.message); }
  }

  const incoming = connections.filter(c => c.status === 'pending' && c.direction === 'incoming');
  const accepted = connections.filter(c => c.status === 'accepted');
  // Konversationen + akzeptierte Kontakte ohne bisherige Nachricht zusammenführen
  const partners = {};
  accepted.forEach(c => { partners[c.other.id] = { partner_id: c.other.id, name: c.other.name, company: c.other.company, last: '', unread: 0 }; });
  threads.forEach(t => { partners[t.partner_id] = { ...partners[t.partner_id], ...t }; });
  const list = Object.values(partners);

  // Ungelesenes zuerst, darin das Neueste oben. Wer zwanzig Konversationen
  // hat, sucht nicht die alphabetisch erste, sondern die, die auf Antwort
  // wartet.
  const { gefiltert, ungelesen, gelesen, gelesenSichtbar, versteckt } =
    ordnen(list, { suche, alleZeigen });

  // Eine Zeile der Liste. Die Schleifenvariable heißt bewusst nicht t:
  // das ist in dieser Datei die Übersetzung.
  const zeile = (k) => (
    <div key={k.partner_id} onClick={() => openThread(k.partner_id)} style={{
      padding: '0.7rem 1rem', borderTop: `1px solid ${C.border}`, cursor: 'pointer',
      background: active === k.partner_id ? C.bg : 'var(--f-papier)',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
        <span style={{ fontWeight: k.unread > 0 ? 700 : 500, color: C.text, fontSize: '0.85rem' }}>{k.name}</span>
        <span style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
          {offenJeKontakt[k.partner_id] > 0 && (
            <span title="Offene Frage aus dem Q&A" style={{ background: 'var(--f-warn)', color: 'var(--f-papier)', borderRadius: 20, fontSize: '0.66rem', fontWeight: 700, padding: '0.05rem 0.4rem' }}>
              Q&A {offenJeKontakt[k.partner_id]}
            </span>
          )}
          {k.unread > 0 && <span style={{ background: C.accent, color: 'var(--f-papier)', borderRadius: 20, fontSize: '0.66rem', fontWeight: 700, padding: '0.05rem 0.4rem' }}>{k.unread}</span>}
        </span>
      </div>
      <div style={{ fontSize: '0.75rem', color: C.muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{k.last || k.company || 'k. A.'}</div>
    </div>
  );
  const ueberschrift = (text) => (
    <div style={{ fontSize: '0.68rem', fontWeight: 700, color: C.muted, letterSpacing: '0.06em', padding: '0.7rem 1rem 0.35rem', borderTop: `1px solid ${C.border}`, background: 'var(--f-weich)' }}>
      {text}
    </div>
  );

  return (
    <div className="flaeche" style={{ minHeight: '100vh' }}>
      <div style={{ background: C.navy, color: 'var(--f-papier)', padding: '1.5rem' }}>
        <div style={{ maxWidth: 1000, margin: '0 auto' }}>
          <h1 style={{ fontSize: '1.5rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.5rem' }}><MessageSquare size={20} /> Nachrichten</h1>
          <p style={{ color: 'rgba(255,255,255,0.72)', fontSize: '0.85rem', marginTop: 2 }}>{t('msg.intro', 'Diskreter Austausch mit Ihren bestätigten Kontakten.')}</p>
        </div>
      </div>

      <div style={{ maxWidth: 1000, margin: '0 auto', padding: '1.5rem', display: 'grid', gridTemplateColumns: '320px 1fr', gap: '1rem', alignItems: 'start' }}>
        {/* Linke Spalte: Kontakt hinzufügen + Anfragen + Konversationen */}
        <div>
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: '1rem', marginBottom: '1rem' }}>
            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: C.muted, marginBottom: '0.5rem' }}>{t('msg.kontakt_hinzufuegen', 'KONTAKT HINZUFÜGEN')}</div>
            <div style={{ display: 'flex', gap: '0.4rem' }}>
              <input value={addEmail} onChange={e => setAddEmail(e.target.value)} placeholder="E-Mail-Adresse" style={{ flex: 1, padding: '0.5rem 0.6rem', border: `1px solid ${C.border}`, borderRadius: 7, fontSize: '0.82rem', outline: 'none' }} />
              <button onClick={addContact} style={{ background: C.navy, color: 'var(--f-papier)', border: 'none', borderRadius: 7, padding: '0 0.7rem', cursor: 'pointer' }}><UserPlus size={15} /></button>
            </div>
            {msg && <div style={{ marginTop: '0.5rem', fontSize: '0.78rem', color: msg.startsWith('Fehler') ? 'var(--f-rot)' : 'var(--f-gut)' }}>{msg}</div>}
          </div>

          {incoming.length > 0 && (
            <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: '1rem', marginBottom: '1rem' }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: C.muted, marginBottom: '0.5rem' }}>OFFENE ANFRAGEN</div>
              {incoming.map(c => (
                <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                  <span style={{ fontSize: '0.82rem', color: C.text }}>{c.other.name}<div style={{ fontSize: '0.7rem', color: C.muted }}>{c.other.company}</div></span>
                  <span style={{ display: 'flex', gap: 4 }}>
                    <button onClick={() => decide(c.id, 'accept')} style={{ background: 'var(--f-gut)', color: 'var(--f-papier)', border: 'none', borderRadius: 6, padding: '0.3rem', cursor: 'pointer' }}><Check size={14} /></button>
                    <button onClick={() => decide(c.id, 'decline')} style={{ background: 'var(--f-papier)', color: 'var(--f-rot)', border: '1px solid var(--f-linie-stark)', borderRadius: 6, padding: '0.3rem', cursor: 'pointer' }}><X size={14} /></button>
                  </span>
                </div>
              ))}
            </div>
          )}

          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, overflow: 'hidden' }}>
            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: C.muted, padding: '0.8rem 1rem 0.4rem' }}>
              {t('msg.konversationen', 'KONVERSATIONEN')}
            </div>
            {list.length > 5 && (
              <div style={{ padding: '0 1rem 0.7rem' }}>
                <input
                  value={suche}
                  onChange={(e) => { setSuche(e.target.value); setAlleZeigen(false); }}
                  placeholder={t('msg.suche', 'Name oder Firma suchen')}
                  style={{ width: '100%', padding: '0.45rem 0.6rem', border: `1px solid ${C.border}`, borderRadius: 7, fontSize: '0.8rem', outline: 'none', boxSizing: 'border-box' }}
                />
              </div>
            )}

            {list.length === 0 && (
              <div style={{ padding: '1.5rem', textAlign: 'center', color: C.muted, fontSize: '0.82rem' }}>
                {t('msg.keine_kontakte', 'Noch keine Kontakte. Fügen Sie oben jemanden per E-Mail hinzu.')}
              </div>
            )}
            {list.length > 0 && gefiltert.length === 0 && (
              <div style={{ padding: '1.2rem', textAlign: 'center', color: C.muted, fontSize: '0.82rem' }}>
                {t('msg.kein_treffer', 'Kein Treffer für diese Suche.')}
              </div>
            )}

            {ungelesen.length > 0 && (
              <>
                {ueberschrift(`${t('msg.ungelesen', 'UNGELESEN')} (${ungelesen.length})`)}
                {ungelesen.map(zeile)}
              </>
            )}
            {gelesenSichtbar.length > 0 && (
              <>
                {ungelesen.length > 0 && ueberschrift(t('msg.gelesen', 'GELESEN'))}
                {gelesenSichtbar.map(zeile)}
              </>
            )}
            {versteckt > 0 && (
              <button onClick={() => setAlleZeigen(true)} style={{ width: '100%', border: 'none', borderTop: `1px solid ${C.border}`, background: 'var(--f-weich)', color: C.navy, padding: '0.6rem', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}>
                {t('msg.weitere', 'Weitere anzeigen')} ({versteckt})
              </button>
            )}
            {alleZeigen && gelesen.length > GRENZE && (
              <button onClick={() => setAlleZeigen(false)} style={{ width: '100%', border: 'none', borderTop: `1px solid ${C.border}`, background: 'var(--f-weich)', color: C.muted, padding: '0.6rem', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}>
                {t('msg.weniger', 'Weniger anzeigen')}
              </button>
            )}
          </div>
        </div>

        {/* Vorgemerkt für das Q&A: zweiter Schritt, bewusst getrennt vom Vormerken */}
        {isAdmin && vorgemerkt.length > 0 && (
          <div style={{ gridColumn: '1 / -1', background: 'var(--f-warn-hell)', border: '1px solid var(--f-linie-stark)', borderRadius: 10, padding: '0.9rem 1.1rem', marginBottom: '1rem' }}>
            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--f-warn)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.5rem' }}>
              {vorgemerkt.length === 1 ? 'Eine Nachricht für das Q&A vorgemerkt' : `${vorgemerkt.length} Nachrichten für das Q&A vorgemerkt`}
            </div>
            {vorgemerkt.map((v) => (
              <div key={v.id} style={{ borderTop: '1px solid rgba(146,64,14,0.15)', padding: '0.5rem 0' }}>
                <div style={{ display: 'flex', gap: '0.7rem', alignItems: 'flex-start' }}>
                  <div style={{ flex: 1, fontSize: '0.82rem', color: 'var(--f-tinte)', lineHeight: 1.5 }}>
                    <span style={{ fontWeight: 700, color: 'var(--f-warn)' }}>{v.codename || (v.project_id ? `Mandat #${v.project_id}` : 'ohne Mandat')}: </span>
                    {String(v.body || '').slice(0, 220)}{String(v.body || '').length > 220 ? '…' : ''}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                    <button onClick={() => beginneQa(v)} style={{ background: 'var(--f-warn)', color: 'var(--f-papier)', border: 'none', borderRadius: 7, padding: '0.3rem 0.7rem', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}>
                      Aufbereiten
                    </button>
                    <button onClick={() => vormerken(v, false)} style={{ background: 'none', border: '1px solid var(--f-warn)', color: 'var(--f-warn)', borderRadius: 7, padding: '0.3rem 0.7rem', fontSize: '0.74rem', cursor: 'pointer' }}>
                      Verwerfen
                    </button>
                  </div>
                </div>

                {qaEntwurf && qaEntwurf.id === v.id && (
                  <div style={{ marginTop: '0.7rem', background: 'var(--f-papier)', border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.8rem' }}>
                    <div style={{ fontSize: '0.74rem', color: C.muted, marginBottom: '0.5rem', lineHeight: 1.55 }}>
                      Schreiben Sie die Frage so um, dass niemand den Fragesteller erkennt, und entfernen Sie Namen,
                      Orte und Zahlen, die auf eine Person oder ein Unternehmen zeigen. Veröffentlicht sieht das jeder
                      freigegebene Interessent.
                    </div>
                    <textarea value={qaEntwurf.frage} onChange={(e) => setQaEntwurf({ ...qaEntwurf, frage: e.target.value })} rows={3}
                      placeholder="Frage, anonymisiert"
                      style={{ width: '100%', padding: '0.5rem 0.7rem', border: `1px solid ${C.border}`, borderRadius: 7, fontSize: '0.83rem', fontFamily: 'inherit', boxSizing: 'border-box', marginBottom: '0.5rem', resize: 'vertical' }} />
                    <textarea value={qaEntwurf.antwort} onChange={(e) => setQaEntwurf({ ...qaEntwurf, antwort: e.target.value })} rows={4}
                      placeholder="Antwort (leer lassen, wenn die Frage zunächst nur erfasst werden soll)"
                      style={{ width: '100%', padding: '0.5rem 0.7rem', border: `1px solid ${C.border}`, borderRadius: 7, fontSize: '0.83rem', fontFamily: 'inherit', boxSizing: 'border-box', marginBottom: '0.5rem', resize: 'vertical' }} />
                    <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
                      <select value={qaEntwurf.project_id || ''} onChange={(e) => setQaEntwurf({ ...qaEntwurf, project_id: e.target.value })}
                        style={{ padding: '0.4rem 0.6rem', border: `1px solid ${C.border}`, borderRadius: 7, fontSize: '0.8rem' }}>
                        <option value="">Mandat wählen…</option>
                        {(mandate || []).map((m) => <option key={m.id} value={m.id}>{m.codename || `Mandat #${m.id}`}</option>)}
                      </select>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.8rem', color: C.text, cursor: 'pointer' }}>
                        <input type="checkbox" checked={qaEntwurf.fuer_alle} onChange={(e) => setQaEntwurf({ ...qaEntwurf, fuer_alle: e.target.checked })} />
                        Für alle freigegebenen Interessenten sichtbar
                      </label>
                    </div>
                    {qaFunde && qaFunde.length > 0 && (
                      <div style={{ background: 'var(--f-rot-hell)', border: '1px solid var(--f-linie-stark)', borderRadius: 7, padding: '0.6rem 0.8rem', fontSize: '0.79rem', color: 'var(--f-rot)', marginBottom: '0.5rem', lineHeight: 1.5 }}>
                        <strong>Mögliche Namen im Text.</strong> Geändert wird nichts automatisch.
                        <ul style={{ margin: '0.3rem 0 0', paddingLeft: '1.1rem' }}>
                          {qaFunde.slice(0, 8).map((f, i) => <li key={i}>{f.feld}: „{f.treffer}" ({f.hinweis})</li>)}
                        </ul>
                      </div>
                    )}
                    {qaFunde && qaFunde.length === 0 && (
                      <div style={{ fontSize: '0.78rem', color: 'var(--f-gut)', marginBottom: '0.5rem' }}>
                        Keine Namen gefunden. Das ist ein Hinweis, keine Gewähr: Umschreibungen erkennt die Prüfung nicht.
                      </div>
                    )}
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      <button onClick={pruefeNamen} style={{ background: 'var(--f-papier)', border: `1px solid ${C.border}`, color: C.navy, borderRadius: 7, padding: '0.4rem 0.9rem', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer' }}>
                        Auf Namen prüfen
                      </button>
                      <button onClick={veroeffentliche} disabled={!qaEntwurf.project_id || qaEntwurf.frage.trim().length < 5}
                        style={{ background: 'var(--f-gut)', color: 'var(--f-papier)', border: 'none', borderRadius: 7, padding: '0.4rem 1rem', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer', opacity: (!qaEntwurf.project_id || qaEntwurf.frage.trim().length < 5) ? 0.5 : 1 }}>
                        {qaEntwurf.fuer_alle ? 'Veröffentlichen' : 'Im Q&A hinterlegen'}
                      </button>
                      <button onClick={() => { setQaEntwurf(null); setQaFunde(null); }} style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer', fontSize: '0.8rem' }}>Abbrechen</button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Rechte Spalte: Thread */}
        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, minHeight: 420, display: 'flex', flexDirection: 'column' }}>
          {!thread ? (
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.muted, fontSize: '0.88rem' }}>{t('msg.links_waehlen', 'Wählen Sie links eine Konversation.')}</div>
          ) : (
            <>
              <div style={{ padding: '0.9rem 1.1rem', borderBottom: `1px solid ${C.border}`, fontWeight: 700, color: C.navy }}>{thread.partner.name}{thread.partner.company ? ` · ${thread.partner.company}` : ''}</div>
              {/* v0.481: Der Knopf nennt das Mandat, das er freigibt.
                  Vorher gab er das Mandat frei, das in der Unterhaltung
                  zuletzt genannt worden war. Wer über zwei Mandate schreibt,
                  gab damit das falsche frei, und der angefragte Datenraum
                  blieb zu. Die Liste kommt jetzt vom Server, Mandat für
                  Mandat, mit Stand und Hindernis. */}
              {isAdmin && datenraeume.length > 0 && (
                <div style={{ padding: '0.55rem 1.1rem', borderBottom: `1px solid ${C.border}`, background: 'var(--f-weich)' }}>
                  <div style={{ fontSize: '0.72rem', color: C.muted, fontWeight: 600, marginBottom: '0.4rem' }}>
                    Datenraum für {thread.partner.name}:
                  </div>
                  <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
                    {datenraeume.map((d) => (
                      <button
                        key={d.project_id}
                        disabled={!d.moeglich}
                        onClick={() => approveNda(d.project_id, d.codename)}
                        title={d.moeglich
                          ? `Datenraum ${d.codename} für diesen Kontakt freigeben`
                          : `${d.codename}: ${d.hindernis}`}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 4,
                          background: d.moeglich ? 'var(--f-gut)' : 'var(--f-weich)',
                          color: d.moeglich ? 'var(--f-papier)' : C.muted,
                          border: d.moeglich ? 'none' : `1px solid ${C.border}`,
                          borderRadius: 7, padding: '0.35rem 0.75rem', fontSize: '0.76rem', fontWeight: 700,
                          cursor: d.moeglich ? 'pointer' : 'not-allowed' }}>
                        <ShieldCheck size={13} /> {d.codename}
                        {!d.moeglich && <span style={{ fontWeight: 500 }}> ({d.hindernis})</span>}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {isAdmin && mandateCtx && (
                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center', padding: '0.55rem 1.1rem', borderBottom: `1px solid ${C.border}`, background: 'var(--f-weich)' }}>
                  <span style={{ fontSize: '0.72rem', color: C.muted, fontWeight: 600 }}>Mandat {mandateCtx.project_codename || `#${mandateCtx.project_id}`}:</span>
                  <button onClick={() => navigate(`/projekte/${mandateCtx.project_id}`)} title="Zum Mandat" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'var(--f-papier)', color: C.navy, border: `1px solid ${C.border}`, borderRadius: 7, padding: '0.35rem 0.75rem', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer' }}>
                    <ArrowUpRight size={13} /> Zum Mandat
                  </button>
                  <button onClick={() => navigate('/funnel')} title="Zum Deal-Funnel" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'var(--f-papier)', color: C.navy, border: `1px solid ${C.border}`, borderRadius: 7, padding: '0.35rem 0.75rem', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer' }}>
                    <ArrowUpRight size={13} /> Deal-Funnel
                  </button>
                </div>
              )}
              {isAdmin && fragen.length > 0 && (
                <div style={{ padding: '0.7rem 1.1rem', borderBottom: `1px solid ${C.border}`, background: 'var(--f-warn-hell)' }}>
                  <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--f-warn)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.45rem' }}>
                    {fragen.length === 1 ? 'Eine offene Frage aus dem Q&A' : `${fragen.length} offene Fragen aus dem Q&A`}
                  </div>
                  {fragen.map((f) => (
                    <div key={f.id} style={{ display: 'flex', gap: '0.6rem', alignItems: 'flex-start', padding: '0.4rem 0', borderTop: antwortAuf && antwortAuf.id === f.id ? 'none' : `1px solid rgba(146,64,14,0.15)` }}>
                      <div style={{ flex: 1, fontSize: '0.82rem', color: 'var(--f-tinte)', lineHeight: 1.5 }}>
                        <span style={{ fontWeight: 700, color: 'var(--f-warn)' }}>{f.codename || `Mandat #${f.project_id}`}: </span>
                        {f.question}
                      </div>
                      <button onClick={() => { setAntwortAuf(antwortAuf && antwortAuf.id === f.id ? null : f); }}
                        style={{ flexShrink: 0, background: antwortAuf && antwortAuf.id === f.id ? 'var(--f-warn)' : 'var(--f-papier)', color: antwortAuf && antwortAuf.id === f.id ? 'var(--f-papier)' : 'var(--f-warn)', border: '1px solid var(--f-warn)', borderRadius: 7, padding: '0.3rem 0.7rem', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}>
                        {antwortAuf && antwortAuf.id === f.id ? 'Antwort abbrechen' : 'Hier beantworten'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {isAdmin && msg && <div style={{ padding: '0.4rem 1.1rem', fontSize: '0.78rem', color: msg.includes('Fehler') ? 'var(--f-rot)' : 'var(--f-gut)' }}>{msg}</div>}
              <div style={{ flex: 1, overflowY: 'auto', padding: '1rem', maxHeight: 440 }}>
                {thread.messages.length === 0 ? <div style={{ color: C.muted, fontSize: '0.83rem', textAlign: 'center', marginTop: '2rem' }}>{t('msg.keine_nachrichten', 'Noch keine Nachrichten. Schreiben Sie die erste.')}</div>
                  : thread.messages.map(m => {
                    // Sprint 15: Systemnachrichten (Prozess-Ereignisse) als zentrierte Timeline-Einträge
                    if (m.type === 'system') {
                      return (
                        <div key={m.id} style={{ display: 'flex', justifyContent: 'center', margin: '0.6rem 0' }}>
                          <div style={{ maxWidth: '85%', background: 'var(--f-weich)', color: C.accent, border: `1px solid ${C.border}`, padding: '0.4rem 0.8rem', borderRadius: 20, fontSize: '0.76rem', lineHeight: 1.4, textAlign: 'center' }}>
                            {m.body}
                            <span style={{ opacity: 0.6, marginLeft: 6 }}>· {new Date(m.created_at).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}</span>
                          </div>
                        </div>
                      );
                    }
                    const mine = m.sender_id === user.id;
                    const offen = mine ? rest(m) : 0;        // Restzeit bis zur Zustellung
                    const inArbeit = bearbeitet === m.id;
                    return (
                      <div key={m.id} style={{ display: 'flex', flexDirection: 'column', alignItems: mine ? 'flex-end' : 'flex-start', marginBottom: '0.5rem' }}>
                        <div style={{ maxWidth: '75%', background: mine ? C.navy : C.bg, color: mine ? 'var(--f-papier)' : C.text, padding: '0.5rem 0.8rem', borderRadius: 10, fontSize: '0.85rem', lineHeight: 1.45, opacity: offen ? 0.82 : 1, border: offen ? '1px dashed rgba(255,255,255,0.45)' : 'none' }}>
                          {m.project_codename && <div style={{ fontSize: '0.64rem', fontWeight: 700, opacity: 0.75, marginBottom: 2, textTransform: 'uppercase', letterSpacing: '0.03em' }}>{m.project_codename}</div>}
                          {inArbeit ? (
                            <>
                              <textarea value={entwurf} onChange={e => setEntwurf(e.target.value)} rows={Math.min(8, entwurf.split('\n').length + 1)}
                                style={{ width: 'min(420px, 60vw)', background: 'rgba(255,255,255,0.12)', color: 'var(--f-papier)', border: '1px solid rgba(255,255,255,0.35)', borderRadius: 7, padding: '0.45rem 0.6rem', fontSize: '0.85rem', lineHeight: 1.45, resize: 'vertical', fontFamily: 'inherit' }} />
                              <div style={{ display: 'flex', gap: 6, marginTop: 6, justifyContent: 'flex-end' }}>
                                <button onClick={() => { setBearbeitet(null); setEntwurf(''); }} style={{ background: 'transparent', color: 'var(--f-linie-stark)', border: '1px solid rgba(255,255,255,0.3)', borderRadius: 6, padding: '0.22rem 0.6rem', fontSize: '0.72rem', cursor: 'pointer' }}>Abbrechen</button>
                                <button onClick={() => speichereAenderung(m.id)} style={{ background: 'var(--f-papier)', color: C.navy, border: 'none', borderRadius: 6, padding: '0.22rem 0.7rem', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}>{t('msg.uebernehmen', 'Übernehmen')}</button>
                              </div>
                            </>
                          ) : (
                            <div style={{ whiteSpace: 'pre-wrap' }}>{m.body}</div>
                          )}
                          <div style={{ fontSize: '0.62rem', opacity: 0.7, marginTop: 2, textAlign: 'right' }}>
                            {m.bearbeitet_am && <span style={{ marginRight: 5 }}>bearbeitet</span>}
                            {new Date(m.created_at).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                          </div>
                        </div>
                        {!inArbeit && (
                          <div style={{ display: 'flex', gap: 10, marginTop: 3, fontSize: '0.66rem', color: C.muted }}>
                            <button onClick={() => { setZitat(m); feldRef.current?.focus(); }} title="Auf diese Nachricht antworten"
                              style={{ background: 'none', border: 'none', color: C.muted, fontSize: '0.66rem', fontWeight: 600, cursor: 'pointer', padding: 0 }}>
                              Zitieren
                            </button>
                            <button onClick={() => kopiere(m.body)} title="Text in die Zwischenablage"
                              style={{ background: 'none', border: 'none', color: C.muted, fontSize: '0.66rem', fontWeight: 600, cursor: 'pointer', padding: 0 }}>
                              Kopieren
                            </button>
                            {isAdmin && !m.qa_thread_id && (
                              <button onClick={() => vormerken(m, !vorgemerkt.some((v) => v.id === m.id))}
                                title="Diese Frage für das Q&A vormerken. Veröffentlicht wird erst im zweiten Schritt."
                                style={{ background: 'none', border: 'none', color: vorgemerkt.some((v) => v.id === m.id) ? 'var(--f-warn)' : C.muted, fontSize: '0.66rem', fontWeight: 700, cursor: 'pointer', padding: 0 }}>
                                {vorgemerkt.some((v) => v.id === m.id) ? 'Vorgemerkt' : 'Für Q&A vormerken'}
                              </button>
                            )}
                          </div>
                        )}
                        {offen > 0 && !inArbeit && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 3, fontSize: '0.68rem', color: C.muted }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}><Clock size={11} /> wird in {mmss(offen)} zugestellt</span>
                            <button onClick={() => { setBearbeitet(m.id); setEntwurf(m.body); }} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, background: 'none', border: 'none', color: C.accent, fontSize: '0.68rem', fontWeight: 600, cursor: 'pointer', padding: 0 }}><Pencil size={11} /> Bearbeiten</button>
                            <button onClick={() => nimmZurueck(m.id)} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, background: 'none', border: 'none', color: 'var(--f-rot)', fontSize: '0.68rem', fontWeight: 600, cursor: 'pointer', padding: 0 }}><Trash2 size={11} /> {t('msg.zuruecknehmen', 'Zurücknehmen')}</button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                <div ref={endRef} />
              </div>
              {thread.allowed ? (
                <div style={{ padding: '0.75rem', borderTop: `1px solid ${C.border}` }}>
                  {zitat && (
                    <div style={{ background: C.bg, borderLeft: `3px solid ${C.accent}`, borderRadius: 6, padding: '0.45rem 0.7rem', marginBottom: '0.5rem', fontSize: '0.78rem', color: C.text, display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                      <span style={{ flex: 1, opacity: 0.85 }}>
                        <span style={{ display: 'block', fontSize: '0.66rem', fontWeight: 700, color: C.muted, marginBottom: 2 }}>
                          Antwort auf {zitat.sender_id === user.id ? 'Ihre Nachricht' : thread.partner.name}
                        </span>
                        {String(zitat.body || '').replace(/\s+/g, ' ').slice(0, 160)}{String(zitat.body || '').length > 160 ? '…' : ''}
                      </span>
                      <button onClick={() => setZitat(null)} style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer', fontSize: '0.9rem', lineHeight: 1 }}>×</button>
                    </div>
                  )}
                  {antwortAuf && (
                    <div style={{ background: 'var(--f-warn-hell)', border: '1px solid var(--f-linie-stark)', borderRadius: 8, padding: '0.5rem 0.7rem', marginBottom: '0.5rem', fontSize: '0.78rem', color: 'var(--f-warn)' }}>
                      Antwort auf die Q&A-Frage zu <strong>{antwortAuf.codename || `Mandat #${antwortAuf.project_id}`}</strong>.
                      Sie geht als Nachricht hinaus und wird zugleich im Q&A des Mandats hinterlegt.
                    </div>
                  )}
                  {isAdmin && (
                    <div style={{ marginBottom: '0.5rem' }}>
                      <button onClick={starteVerweis}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 5, background: 'var(--f-papier)', color: C.navy, border: `1px solid ${C.border}`, borderRadius: 7, padding: '0.32rem 0.7rem', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}>
                        <FileText size={13} /> Auf ein Dokument verweisen
                      </button>
                    </div>
                  )}
                  {dokWahl && (
                    <div style={{ border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.6rem 0.7rem', marginBottom: '0.5rem', maxHeight: 260, overflowY: 'auto' }}>
                      {dokWahl.projectId && <input value={dokSuche} onChange={(e) => setDokSuche(e.target.value)} placeholder="Dokument suchen"
                        style={{ width: '100%', padding: '0.4rem 0.6rem', border: `1px solid ${C.border}`, borderRadius: 7, fontSize: '0.8rem', outline: 'none', marginBottom: '0.45rem', boxSizing: 'border-box' }} />}
                      {!dokWahl.projectId && (
                        <div>
                          <div style={{ fontSize: '0.76rem', color: C.muted, marginBottom: '0.4rem' }}>Zu welchem Mandat?</div>
                          {!mandate && <div style={{ fontSize: '0.8rem', color: C.muted }}>Wird geladen…</div>}
                          {mandate && mandate.length === 0 && <div style={{ fontSize: '0.8rem', color: C.muted }}>Sie pflegen derzeit kein Mandat.</div>}
                          {(mandate || []).map((m) => (
                            <button key={m.id} onClick={() => oeffneDokumente(m.id)}
                              style={{ display: 'block', width: '100%', textAlign: 'left', background: 'none', border: 'none', borderBottom: `1px solid ${C.border}`, padding: '0.4rem 0.2rem', cursor: 'pointer', fontSize: '0.82rem', color: C.navy, fontWeight: 600 }}>
                              {m.codename || `Mandat #${m.id}`}
                            </button>
                          ))}
                        </div>
                      )}
                      {dokWahl.projectId && !dokListe && <div style={{ fontSize: '0.8rem', color: C.muted }}>Wird geladen…</div>}
                      {dokListe && (dokListe.dateien || [])
                        .filter((d) => !dokSuche || String(d.name).toLowerCase().includes(dokSuche.toLowerCase()))
                        .slice(0, 60)
                        .map((d) => (
                          <button key={d.id} onClick={() => fuegeVerweisEin(d)}
                            style={{ display: 'block', width: '100%', textAlign: 'left', background: 'none', border: 'none', borderBottom: `1px solid ${C.border}`, padding: '0.4rem 0.2rem', cursor: 'pointer', fontSize: '0.8rem', color: C.navy }}>
                            {d.name}
                            <span style={{ display: 'block', fontSize: '0.7rem', color: C.muted }}>{dokPfad(d) || 'Start'}</span>
                          </button>
                        ))}
                      <div style={{ fontSize: '0.7rem', color: C.muted, marginTop: '0.5rem', lineHeight: 1.5 }}>
                        Der Verweis führt in den Datenraum an die Stelle des Dokuments. Sehen darf es nur, wer dafür freigegeben ist.
                        Ein Verweis ist keine Freigabe.
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <button onClick={() => setDokWahl(null)} style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer', fontSize: '0.78rem' }}>Schließen</button>
                      </div>
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-end' }}>
                    <textarea ref={feldRef} value={body} onChange={e => setBody(e.target.value)} onKeyDown={tastendruck} rows={1}
                      placeholder={t('msg.platzhalter', 'Nachricht…  Enter macht eine neue Zeile.')}
                      style={{ flex: 1, padding: '0.6rem 0.8rem', border: `1px solid ${C.border}`, borderRadius: 8, fontSize: '0.85rem', lineHeight: 1.45, outline: 'none', resize: 'none', overflowY: 'auto', maxHeight: 200, fontFamily: 'inherit' }} />
                    <button onClick={antwortAuf ? beantworte : send} disabled={!body.trim()} title={antwortAuf ? 'Antworten und im Q&A hinterlegen' : t('msg.senden_tastatur', 'Senden (Cmd oder Strg + Enter)')}
                      style={{ background: body.trim() ? (antwortAuf ? 'var(--f-warn)' : C.navy) : 'var(--f-leiser)', color: 'var(--f-papier)', border: 'none', borderRadius: 8, padding: '0.62rem 1rem', cursor: body.trim() ? 'pointer' : 'default' }}><Send size={16} /></button>
                  </div>
                  <div style={{ fontSize: '0.68rem', color: C.muted, marginTop: 5 }}>
                    Enter macht eine neue Zeile. Senden mit dem Knopf oder Cmd beziehungsweise Strg und Enter. Nach dem Senden bleiben einige Minuten, um den Text noch zu ändern.
                  </div>
                </div>
              ) : (
                <div style={{ padding: '0.9rem', borderTop: `1px solid ${C.border}`, fontSize: '0.8rem', color: C.muted, textAlign: 'center' }}>{t('msg.erst_nach_annahme', 'Nachrichten sind möglich, sobald die Kontaktanfrage angenommen wurde.')}</div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
