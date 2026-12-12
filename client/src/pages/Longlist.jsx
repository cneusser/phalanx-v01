// ─────────────────────────────────────────────────────────────────────────────
// Die Longlist eines Mandats (v0.540)
//
// Anlass: Die Liste entsteht heute in Excel und kommt erst beim Import in die
// Plattform. Was vorher entschieden wurde, geht dabei verloren: warum jemand
// draufsteht, warum jemand wieder heruntergefallen ist, und wer das wann
// entschieden hat. Beim nächsten Mandat in derselben Branche fängt man von
// vorne an.
//
// Die Seite macht deshalb genau vier Dinge, und nichts darüber hinaus:
// aufnehmen, bewerten, mit Begründung aussortieren, freigeben. Alles Weitere
// ist der Funnel, und dorthin wandert ein Kandidat, sobald er angesprochen
// wird.
// ─────────────────────────────────────────────────────────────────────────────
import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ChevronLeft, Plus, Search } from 'lucide-react';
import { api } from '../api/client';

const PASSUNGEN = [['hoch', 'hoch'], ['mittel', 'mittel'], ['niedrig', 'niedrig']];

export default function Longlist() {
  const { id: pid } = useParams();
  const [daten, setDaten] = useState(null);
  const [projekt, setProjekt] = useState(null);
  const [msg, setMsg] = useState('');
  const [suche, setSuche] = useState('');
  const [treffer, setTreffer] = useState([]);
  const [auswahl, setAuswahl] = useState([]);

  const laden = useCallback(async () => {
    try { setDaten(await api.get(`/crm/deals/${pid}/longlist`)); }
    catch (e) { setMsg('Die Longlist liess sich nicht laden: ' + e.message); }
  }, [pid]);

  useEffect(() => {
    laden();
    api.get(`/projects/${pid}`).then((d) => setProjekt(d.project || d)).catch(() => {});
  }, [pid, laden]);

  useEffect(() => { document.title = 'Longlist, CapitalMatch'; return () => { document.title = 'CapitalMatch'; }; }, []);

  async function suchen(e) {
    e.preventDefault();
    if (!suche.trim()) { setTreffer([]); return; }
    try {
      // v0.541: api.get reicht bereits data.data heraus, also die Liste selbst.
      // Der frühere Griff nach d.contacts lief deshalb immer ins Leere, und die
      // Suche blieb stumm, obwohl der Server Treffer lieferte.
      const d = await api.get(`/crm/contacts?q=${encodeURIComponent(suche.trim())}&limit=20`);
      setTreffer(Array.isArray(d) ? d : (d?.contacts || []));
    } catch (err) { setMsg('Fehler bei der Suche: ' + err.message); }
  }

  async function aufnehmen(k) {
    try {
      await api.post(`/crm/deals/${pid}/longlist`, { contact_id: k.id });
      setTreffer((t) => t.filter((x) => x.id !== k.id));
      setMsg(`${[k.first_name, k.last_name].filter(Boolean).join(' ')} steht auf der Liste.`);
      await laden();
    } catch (e) { setMsg(e.message); }
  }

  async function passungSetzen(e, wert) {
    try { await api.put(`/crm/longlist/${e.id}`, { passung: wert }); await laden(); }
    catch (err) { setMsg('Fehler: ' + err.message); }
  }

  async function notizSetzen(e) {
    const n = window.prompt('Notiz zu diesem Kandidaten:', e.longlist_notiz || '');
    if (n == null) return;
    try { await api.put(`/crm/longlist/${e.id}`, { notiz: n }); await laden(); }
    catch (err) { setMsg('Fehler: ' + err.message); }
  }

  async function aussortieren(e) {
    const grund = window.prompt(
      'Warum wird dieser Kandidat nicht angesprochen? Der Grund erklärt in einem halben Jahr, warum er fehlt.');
    if (!grund || grund.trim().length < 5) return;
    try { await api.post(`/crm/longlist/${e.id}/aussortieren`, { grund: grund.trim() }); await laden(); }
    catch (err) { setMsg('Fehler: ' + err.message); }
  }

  async function zurueckholen(e) {
    try { await api.post(`/crm/longlist/${e.id}/zurueckholen`, {}); await laden(); }
    catch (err) { setMsg('Fehler: ' + err.message); }
  }

  async function freigeben() {
    if (!auswahl.length) return;
    if (!window.confirm(`${auswahl.length} Kandidaten auf die Shortlist heben. Angesprochen wird damit noch niemand.`)) return;
    try {
      const r = await api.post(`/crm/deals/${pid}/longlist/freigeben`, { ids: auswahl });
      setMsg(`${r.freigegeben} freigegeben.`);
      setAuswahl([]); await laden();
    } catch (e) { setMsg('Fehler: ' + e.message); }
  }

  const eintraege = (daten && daten.eintraege) || [];
  const zahlen = (daten && daten.zahlen) || {};
  const offen = eintraege.filter((e) => e.stand === 'vorgeschlagen');

  return (
    <div className="flaeche" style={{ minHeight: '100vh', padding: '1.5rem' }}>
      <div style={{ maxWidth: 1200, margin: '0 auto' }}>
        <Link to="/admin?tab=projects" className="knopf schlicht" style={{ textDecoration: 'none' }}>
          <ChevronLeft size={13} /> Zurück zu den Mandaten
        </Link>
        <div style={{ marginBottom: '1.25rem', marginTop: '0.4rem' }}>
          <div className="bereichsname">Mandat {projekt ? projekt.codename : ''}</div>
          <h1 className="seitentitel">Longlist</h1>
          <p className="seitenhinweis">
            Wer käme in Frage. Aufnehmen, bewerten, aussortieren. Freigegebene Kandidaten wandern auf die
            Shortlist; angesprochen wird damit noch niemand.
          </p>
        </div>

        {msg && <div className="meldung">{msg}</div>}

        <div className="zahlen" style={{ gridTemplateColumns: 'repeat(4, 1fr)', marginBottom: '1.25rem' }}>
          {[['auf der Liste', zahlen.gesamt, 'insgesamt'],
            ['vorgeschlagen', zahlen.vorgeschlagen, 'noch nicht freigegeben'],
            ['freigegeben', zahlen.freigegeben, 'auf der Shortlist'],
            ['aussortiert', zahlen.aussortiert, 'mit Begründung']].map(([l, n, u]) => (
            <div key={l}><div className="wert">{n ?? 0}</div><div className="was">{l}</div><div className="dazu">{u}</div></div>
          ))}
        </div>

        <div className="tafel" style={{ marginBottom: '1rem' }}>
          <div className="tafel-kopf"><h2>Kandidaten aufnehmen</h2></div>
          <div className="tafel-koerper">
            <form onSubmit={suchen} className="werkzeuge">
              <div className="wachsend" style={{ maxWidth: 420, position: 'relative' }}>
                <Search size={13} style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: 'var(--f-leise)' }} />
                <input value={suche} onChange={(e) => setSuche(e.target.value)} style={{ paddingLeft: 28 }}
                  placeholder="Im Kontaktbestand suchen, nach Name, Firma oder E-Mail" />
              </div>
              <button type="submit" className="knopf">Suchen</button>
            </form>
            {treffer.length > 0 && (
              <table className="liste">
                <tbody>
                  {treffer.map((k) => (
                    <tr key={k.id}>
                      <td>
                        <span className="haupt">{[k.title, k.first_name, k.last_name].filter(Boolean).join(' ')}</span>
                        <div className="leise">{k.companies || k.email || 'ohne Angabe'}</div>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button onClick={() => aufnehmen(k)} className="knopf klein"><Plus size={11} /> Aufnehmen</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        <div className="tafel">
          <div className="tafel-kopf">
            <h2>Die Liste</h2>
            <span className="beiwort">
              {auswahl.length > 0
                ? `${auswahl.length} markiert`
                : `${zahlen.ohne_passung || 0} ohne Einschätzung`}
            </span>
          </div>
          <div className="tafel-koerper">
            {auswahl.length > 0 && (
              <div className="werkzeuge">
                <button onClick={freigeben} className="knopf erste">Auf die Shortlist heben</button>
                <button onClick={() => setAuswahl([])} className="knopf">Auswahl aufheben</button>
              </div>
            )}
            {eintraege.length === 0 ? (
              <div className="nichts">Noch niemand auf der Liste. Oben suchen und aufnehmen.</div>
            ) : (
              <table className="liste">
                <thead>
                  <tr>
                    <th style={{ width: 30 }}>
                      <input type="checkbox"
                        checked={offen.length > 0 && auswahl.length === offen.length}
                        onChange={() => setAuswahl(auswahl.length === offen.length ? [] : offen.map((e) => e.id))} />
                    </th>
                    <th>Kandidat</th><th>Passung</th><th>Stand</th><th>Notiz</th><th></th>
                  </tr>
                </thead>
                <tbody>
                  {eintraege.map((e) => (
                    <tr key={e.id} style={e.stand === 'aussortiert' ? { opacity: 0.6 } : undefined}>
                      <td>
                        {e.stand === 'vorgeschlagen' && (
                          <input type="checkbox" checked={auswahl.includes(e.id)}
                            onChange={() => setAuswahl((a) => (a.includes(e.id) ? a.filter((x) => x !== e.id) : [...a, e.id]))} />
                        )}
                      </td>
                      <td>
                        <span className="haupt">{e.name || e.firma}</span>
                        <div className="leise">
                          {[e.name ? e.firma : null, e.firmenort, e.email].filter(Boolean).join(' · ') || 'ohne weitere Angaben'}
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 3 }}>
                          {PASSUNGEN.map(([w, l]) => (
                            <button key={w} onClick={() => passungSetzen(e, e.passung === w ? '' : w)}
                              className={e.passung === w ? 'knopf erste klein' : 'knopf klein'}>{l}</button>
                          ))}
                        </div>
                      </td>
                      <td>
                        {e.stand === 'freigegeben' && <span className="kennzeichen gut">freigegeben</span>}
                        {e.stand === 'vorgeschlagen' && <span className="kennzeichen ruhig">vorgeschlagen</span>}
                        {e.stand === 'aussortiert' && <span className="kennzeichen ernst">aussortiert</span>}
                        {e.freigegeben_von && <div className="leise">durch {e.freigegeben_von}</div>}
                      </td>
                      <td className="leise" style={{ maxWidth: 280 }}>{e.longlist_notiz || ''}</td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <button onClick={() => notizSetzen(e)} className="knopf klein">Notiz</button>{' '}
                        {e.stand === 'aussortiert'
                          ? <button onClick={() => zurueckholen(e)} className="knopf klein">Zurückholen</button>
                          : <button onClick={() => aussortieren(e)} className="knopf ernst klein">Aussortieren</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
