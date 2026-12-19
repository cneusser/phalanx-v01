// Käufer-Datenraum, bedienbar wie ein Dateimanager (v0.401).
//
// Rückmeldung eines Käufers: „Ist es möglich, die Dokumente herunterzuladen?
// Das Arbeiten in Ihrer Webapp erscheint etwas umständlich." Beides stimmte.
// Auf der obersten Ebene gab es gar keinen Weg, alles zu holen, und jede Datei
// war ein eigener Klick.
//
// Deshalb jetzt: eine Tabelle statt Kacheln, Mehrfachauswahl mit Umschalttaste,
// Doppelklick öffnet einen Ordner, Rücktaste geht zurück, und ganz oben steht
// gut sichtbar, wie viele Dateien es gibt und wie man sie in einem Zug bekommt.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Folder, FileText, Lock, Download, Eye, Search, ChevronRight, ChevronUp, ChevronDown, Package, CornerLeftUp } from 'lucide-react';
import { api } from '../api/client';
import { useT } from '../i18n';
import { trefferAusschnitt } from '../utils/trefferAusschnitt';

const kb = (n) => {
  if (!n) return '';
  if (n >= 1073741824) return `${(n / 1073741824).toFixed(1)} GB`;
  if (n >= 1048576) return `${(n / 1048576).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
};
const datum = (d) => (d ? new Date(d).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '');
const endung = (name) => {
  const m = String(name || '').match(/\.([A-Za-z0-9]{1,5})$/);
  return m ? m[1].toUpperCase() : '';
};

function authHeaders() {
  const t = localStorage.getItem('phalanx_token');
  return t ? { Authorization: `Bearer ${t}` } : {};
}

// Datei oder Archiv holen und als Download anstoßen (Bearer-Token nötig).
// Der Fehlertext kommt von aussen herein: diese Funktion steht am Modulrand
// und kennt die gewählte Sprache nicht.
async function hole(pfad, dateiname, setFehler, body = null, fehlertext = 'Download nicht möglich.') {
  try {
    const res = await fetch(pfad, {
      method: body ? 'POST' : 'GET',
      headers: { ...authHeaders(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      let m = fehlertext;
      try { const d = await res.json(); if (d.error) m = d.error; } catch { /* Binärantwort */ }
      setFehler(m); return false;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = dateiname; a.click();
    URL.revokeObjectURL(url);
    return true;
  } catch (e) { setFehler('Download fehlgeschlagen: ' + e.message); return false; }
}

// ── Die Vorschau öffnen (v0.550) ────────────────────────────────────────────
//
// Hier stand ein window.open auf die Adresse der Vorschau. Der Browser lädt
// sie dann selbst, und dabei schickt er keine Authorization-Kopfzeile mit. Das
// Sitzungstoken liegt aber genau dort, also bekam jeder, der auf „Ansehen"
// klickte, „Nicht authentifiziert" zu sehen. Gemeldet hat es ein Interessent,
// der dachte, es liege an seinem Zugang.
//
// Jetzt wird zuerst ein kurzer Schlüssel geholt, der zwei Minuten gilt und nur
// für diese eine Datei.
//
// Das Fenster geht vor dem Warten auf, und zwar leer. Wer es nach einem await
// öffnet, wird vom Browser als Pop-up abgewiesen, weil der Klick dann nicht
// mehr als Ursache gilt. Erst danach bekommt das offene Fenster die Adresse.
async function vorschauOeffnen(projectId, itemId, setFehler) {
  const fenster = window.open('', '_blank');
  try {
    const res = await fetch(`/api/safe/${projectId}/item/${itemId}/vorschau-schluessel`,
      { method: 'POST', headers: authHeaders() });
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !d.data || !d.data.schluessel) {
      if (fenster) fenster.close();
      setFehler((d && d.error) || 'Die Vorschau liess sich nicht öffnen.');
      return;
    }
    const ziel = `/api/safe/${projectId}/item/${itemId}/preview?s=${encodeURIComponent(d.data.schluessel)}`;
    if (fenster) fenster.location = ziel;
    else window.open(ziel, '_blank');   // Pop-up geblockt: der zweite Versuch darf fragen
  } catch (e) {
    if (fenster) fenster.close();
    setFehler('Die Vorschau liess sich nicht öffnen: ' + e.message);
  }
}

// Die Farben kommen seit v0.533 aus arbeitsflaeche.css, nicht mehr als
// Eigenschaft von aussen. Das Farbobjekt der aufrufenden Seite wird hier
// deshalb nicht mehr entgegengenommen.
export default function SafeDataRoom({ projectId, dokId }) {
  const uebersetze = useT();
  const fehlertext = uebersetze('dr.download_fehler', 'Download nicht möglich.');
  const [daten, setDaten] = useState({ items: [], breadcrumb: [] });
  const [parent, setParent] = useState(null);
  const [laden, setLaden] = useState(true);
  const [fehler, setFehler] = useState(null);
  const [suche, setSuche] = useState('');
  const [treffer, setTreffer] = useState(null);
  const [busy, setBusy] = useState('');
  const [auswahl, setAuswahl] = useState([]);          // ids der markierten Zeilen
  const [zuletzt, setZuletzt] = useState(null);        // für die Umschalttaste
  const [sortierung, setSortierung] = useState({ feld: 'name', auf: true });
  const listeRef = useRef(null);

  const lade = useCallback(async (pid = null) => {
    setLaden(true); setFehler(null); setAuswahl([]); setZuletzt(null);
    try {
      const d = await api.get(`/safe/${projectId}${pid ? `?parent_id=${pid}` : ''}`);
      setDaten(d); setParent(pid);
    } catch (e) { setFehler(e.message); }
    setLaden(false);
  }, [projectId]);

  // ── Verweis auf ein einzelnes Dokument (v0.437) ───────────────────────────
  //
  // Anlass: Auf eine Q&A-Frage lautete die Antwort „steht im Informationsmemo-
  // randum". Richtig, und trotzdem unbrauchbar, wenn danach 44 Ordner zu
  // durchsuchen sind. Ein Verweis soll zum Dokument führen.
  //
  // Der Server nennt den Weg dorthin, aber nur, wenn das Dokument für diesen
  // Nutzer freigegeben ist. Ist es das nicht, steht hier der Grund, nicht eine
  // leere Liste: Wer einen Verweis bekommt und nichts sieht, hält es für einen
  // Fehler der Anwendung und fragt nicht nach.
  const [hervor, setHervor] = useState(null);     // Id des verwiesenen Dokuments
  const [verweisFehler, setVerweisFehler] = useState(null);

  useEffect(() => {
    if (!dokId) { lade(null); return; }
    let abgebrochen = false;
    (async () => {
      try {
        const d = await api.get(`/safe/${projectId}/item/${dokId}/pfad`);
        if (abgebrochen) return;
        setVerweisFehler(null);
        setHervor(Number(d.id));
        await lade(d.parent_id || null);
        // Nach dem Zeichnen zur Zeile rollen.
        setTimeout(() => {
          const el = document.getElementById(`safe-zeile-${d.id}`);
          if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }, 200);
      } catch (e) {
        if (abgebrochen) return;
        setVerweisFehler(e.message || 'Das verwiesene Dokument ist nicht abrufbar.');
        lade(null);
      }
    })();
    return () => { abgebrochen = true; };
  }, [dokId, projectId, lade]);

  async function suchen(e) {
    e.preventDefault();
    if (suche.trim().length < 2) { setTreffer(null); return; }
    try { const r = await api.get(`/safe/${projectId}/search?q=${encodeURIComponent(suche.trim())}`); setTreffer(r.results || []); }
    catch (e2) { setFehler(e2.message); }
  }

  // Ordner zuerst, dann Dateien, innerhalb der Gruppe nach der gewählten Spalte.
  const zeilen = useMemo(() => {
    const kopie = [...(daten.items || [])];
    const richtung = sortierung.auf ? 1 : -1;
    kopie.sort((a, b) => {
      if (Number(a.is_folder) !== Number(b.is_folder)) return Number(b.is_folder) - Number(a.is_folder);
      if (sortierung.feld === 'size') return ((a.size || 0) - (b.size || 0)) * richtung;
      if (sortierung.feld === 'datum') return (new Date(a.updated_at || a.created_at || 0) - new Date(b.updated_at || b.created_at || 0)) * richtung;
      return String(`${a.number || ''} ${a.name}`).localeCompare(String(`${b.number || ''} ${b.name}`), 'de') * richtung;
    });
    return kopie;
  }, [daten.items, sortierung]);

  const waehlbar = zeilen.filter((i) => !i.gesperrt && (Number(i.is_folder) === 1 || i.darf_download));
  const alleGewaehlt = waehlbar.length > 0 && waehlbar.every((i) => auswahl.includes(i.id));
  const gewaehlteDateien = zeilen.filter((i) => auswahl.includes(i.id) && Number(i.is_folder) === 0).length;
  const gewaehlteOrdner = zeilen.filter((i) => auswahl.includes(i.id) && Number(i.is_folder) === 1).length;

  function markiere(item, ev) {
    if (item.gesperrt) return;
    const idx = zeilen.findIndex((z) => z.id === item.id);
    if (ev && ev.shiftKey && zuletzt != null) {
      // Bereich wie im Dateimanager: von der zuletzt angeklickten Zeile bis hier.
      const von = Math.min(zuletzt, idx), bis = Math.max(zuletzt, idx);
      const bereich = zeilen.slice(von, bis + 1).filter((z) => !z.gesperrt).map((z) => z.id);
      setAuswahl((a) => [...new Set([...a, ...bereich])]);
      return;
    }
    setZuletzt(idx);
    setAuswahl((a) => (a.includes(item.id) ? a.filter((x) => x !== item.id) : [...a, item.id]));
  }

  async function ladeAuswahl() {
    if (!auswahl.length) return;
    setBusy('auswahl');
    await hole(`/api/safe/${projectId}/zip`, 'Auswahl.zip', setFehler, { ids: auswahl }, fehlertext);
    setBusy('');
  }

  // ── Vertrauliches ist nicht Teil von „alles" (v0.552) ───────────────────
  //
  // Fuer einen Interessenten aendert das nichts: Seine Bewertung hat
  // Vertrauliches ohnehin nie freigegeben. Fuer das eigene Haus schon, und
  // genau dort lag die Luecke: Ein Klick, und die Gehaltslisten lagen im
  // Download-Ordner eines Rechners, von dem die Plattform nichts mehr weiss.
  async function ladeAlles() {
    setBusy('alles');
    await hole(`/api/safe/${projectId}/zip`, 'Datenraum.zip', setFehler, { vertraulich: 'ohne' }, fehlertext);
    setBusy('');
  }

  // Wer den vertraulichen Teil braucht, holt ihn gesondert und bestaetigt das.
  // Der Dateiname sagt, was darin liegt, und das Protokoll haelt es fest.
  async function ladeVertrauliches() {
    if (!window.confirm(
      'Den vertraulichen Teil des Datenraums als eigenes Archiv laden?\n\n'
      + 'Darin liegen Unterlagen, die für Interessenten gesperrt sind, etwa Gehaltslisten '
      + 'und Verträge auf Personenebene.\n\n'
      + 'Der Vorgang wird protokolliert. Bitte legen Sie die Datei nicht im Download-Ordner ab.')) return;
    setBusy('vertraulich');
    await hole(`/api/safe/${projectId}/zip`, 'Datenraum VERTRAULICH.zip', setFehler,
      { vertraulich: 'nur' }, fehlertext);
    setBusy('');
  }

  async function ladeOrdner(f) {
    setBusy('o' + f.id);
    await hole(`/api/safe/${projectId}/folder/${f.id}/zip`, `${f.name}.zip`, setFehler, null, fehlertext);
    setBusy('');
  }

  // Tastatur wie im Dateimanager: Rücktaste geht eine Ebene hoch.
  useEffect(() => {
    const auf = (e) => {
      if (e.key !== 'Backspace') return;
      const z = e.target && e.target.tagName;
      if (z === 'INPUT' || z === 'TEXTAREA') return;
      if (!parent) return;
      e.preventDefault();
      const bc = daten.breadcrumb || [];
      lade(bc.length > 1 ? bc[bc.length - 2].id : null);
    };
    window.addEventListener('keydown', auf);
    return () => window.removeEventListener('keydown', auf);
  }, [parent, daten.breadcrumb, lade]);

  const Kopf = ({ feld, children, breite }) => (
    <th onClick={() => setSortierung((s) => ({ feld, auf: s.feld === feld ? !s.auf : true }))}
      style={{ cursor: 'pointer', userSelect: 'none', width: breite }}>
      {children}
      {sortierung.feld === feld && (sortierung.auf ? <ChevronUp size={11} style={{ marginLeft: 3, verticalAlign: -1 }} /> : <ChevronDown size={11} style={{ marginLeft: 3, verticalAlign: -1 }} />)}
    </th>
  );

  // Drei Knopfformen statt dreier Farbpaare (v0.533): die Regel aus
  // arbeitsflaeche.css. „stark" ist die eine Handlung, die eine Ansicht
  // anbietet, alles andere ist still.
  const Knopf = ({ onClick, disabled, ton = 'still', children, titel }) => (
    <button onClick={onClick} disabled={disabled} title={titel}
      className={`knopf klein${ton === 'stark' ? ' erste' : ''}`}>
      {children}
    </button>
  );

  return (
    <div className="flaeche eingebettet">
      {/* Kopfzeile: Was liegt hier, und wie bekomme ich es? */}
      <div className="tafel" style={{ marginBottom: '0.8rem' }}>
        <div className="tafel-koerper" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.8rem', flexWrap: 'wrap' }}>
          <div>
            {daten.gesamt_dateien ? (
              <>
                <span className="haupt">{daten.gesamt_dateien} {daten.gesamt_dateien === 1 ? 'Dokument' : 'Dokumente'} für Sie freigegeben</span>
                {daten.gesamt_groesse ? <span className="leise"> · {kb(daten.gesamt_groesse)}</span> : null}
                <div className="leise">Sie können alles in einem Zug laden oder einzelne Zeilen markieren.</div>
              </>
            ) : (
              <>
                <span className="haupt">Datenraum</span>
                <div className="leise">{uebersetze('dr.hinweis', 'Ordner öffnen Sie mit einem Klick, ansehen können Sie jedes Dokument.')}</div>
              </>
            )}
          </div>
          {daten.gesamt_dateien === 0 ? (
            // Ehrlich statt ein Knopf, der nichts tut: Wenn fuer diesen Zugang nur
            // das Ansehen freigegeben ist, soll das dastehen und nicht erst beim
            // Klick als Fehlermeldung erscheinen.
            <span className="kennzeichen warnt" style={{ maxWidth: 420, whiteSpace: 'normal', padding: '5px 9px' }}>
              Für Ihren Zugang ist bisher das Ansehen freigegeben, nicht das Herunterladen. Sprechen Sie uns an, wenn Sie die Unterlagen als Datei benötigen.
            </span>
          ) : (
            <Knopf onClick={ladeAlles} disabled={busy === 'alles'} ton="stark" titel="Den gesamten freigegebenen Datenraum als Archiv laden">
              <Package size={13} /> {busy === 'alles' ? uebersetze('dr.archiv_packt', 'Archiv wird gepackt…') : 'Alles herunterladen'}
            </Knopf>
          )}
          {/* v0.552: Der vertrauliche Teil nur auf ausdrückliche Wahl, und nur
              für das Haus. Ein Interessent sieht diesen Knopf nicht, weil für
              ihn nichts darin wäre. */}
          {daten && daten.nur_lesend === false && (
            <Knopf onClick={ladeVertrauliches} disabled={busy === 'vertraulich'}
              titel="Nur die vertraulichen Unterlagen, als eigenes Archiv. Wird protokolliert.">
              <Lock size={13} /> {busy === 'vertraulich' ? 'Wird gepackt…' : 'Vertrauliches gesondert'}
            </Knopf>
          )}
          {/* v0.551: Das Verzeichnis gibt es auch ohne Downloadrecht. Es nennt,
              was vorhanden ist, und enthält keine Unterlage. Wer nur ansehen
              darf, soll trotzdem wissen, was ihn erwartet. */}
          <Knopf onClick={() => hole(`/api/safe/${projectId}/verzeichnis`, 'Verzeichnis Datenraum.pdf', setFehler, null, fehlertext)}
            titel="Inhaltsverzeichnis des Datenraums als PDF">
            <FileText size={13} /> Verzeichnis
          </Knopf>
        </div>
      </div>

      {/* Suche */}
      <form onSubmit={suchen} className="werkzeuge">
        <div className="wachsend" style={{ position: 'relative' }}>
          <Search size={13} style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: 'var(--f-leise)' }} />
          <input value={suche} onChange={(e) => { setSuche(e.target.value); if (!e.target.value) setTreffer(null); }}
            placeholder={uebersetze('dr.suche', 'Im Datenraum suchen, auch im Text der Dokumente')}
            style={{ paddingLeft: 28 }} />
        </div>
        <button type="submit" className="knopf">Suchen</button>
      </form>

      {fehler && <div className="meldung ernst">{fehler}</div>}
      {verweisFehler && <div className="meldung">{verweisFehler}</div>}
      {hervor && !verweisFehler && <div className="meldung">Das verwiesene Dokument ist unten hervorgehoben.</div>}

      {treffer ? (
        <div className="tafel">
          <div className="tafel-kopf">
            <h2>{treffer.length} Treffer</h2>
            <button onClick={() => { setTreffer(null); setSuche(''); }} className="knopf schlicht">
              {uebersetze('dr.zurueck', 'Zurück zum Ordner')}
            </button>
          </div>
          <div className="tafel-koerper">
          {treffer.length === 0 && <div className="nichts">Nichts gefunden.</div>}
          <table className="liste">
            <tbody>
              {treffer.map((t) => (
                <tr key={t.id}>
                  <td>
                    <div className="haupt">{t.name}</div>
                    <div className="leise">{t.folder || 'Hauptordner'}</div>
                    {t.snippet && <div className="leise">{trefferAusschnitt(t.snippet, 'var(--f-tinte)')}</div>}
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    {t.darf_download && (
                      <Knopf onClick={() => hole(`/api/safe/${projectId}/item/${t.id}/download`, t.name, setFehler, null, fehlertext)}>
                        <Download size={12} /> Laden
                      </Knopf>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      ) : (
        <>
          {/* Pfadleiste */}
          <div className="werkzeuge">
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
              {parent && (
                <button onClick={() => { const bc = daten.breadcrumb || []; lade(bc.length > 1 ? bc[bc.length - 2].id : null); }}
                  title={uebersetze('dr.hoeher', 'Eine Ebene höher (Rücktaste)')} className="knopf klein">
                  <CornerLeftUp size={12} />
                </button>
              )}
              <button onClick={() => lade(null)} className="knopf schlicht" style={{ fontWeight: 700 }}>Datenraum</button>
              {(daten.breadcrumb || []).map((c) => (
                <span key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                  <ChevronRight size={11} color="var(--f-leiser)" />
                  <button onClick={() => lade(c.id)} className="knopf schlicht">{c.name}</button>
                </span>
              ))}
            </div>
            <span className="wachsend" />
            {parent && (
              <Knopf onClick={() => ladeOrdner({ id: parent, name: (daten.breadcrumb || []).slice(-1)[0]?.name || 'Ordner' })}
                disabled={busy === 'o' + parent} titel="Diesen Ordner mit allen Unterordnern laden">
                <Package size={12} /> {busy === 'o' + parent ? uebersetze('dr.archiv_packt', 'Archiv wird gepackt…') : 'Diesen Ordner laden'}
              </Knopf>
            )}
          </div>

          {/* Auswahlleiste, erscheint nur wenn etwas markiert ist */}
          {auswahl.length > 0 && (
            <div className="meldung" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.7rem', flexWrap: 'wrap' }}>
              <span className="haupt">
                {gewaehlteDateien > 0 && `${gewaehlteDateien} ${gewaehlteDateien === 1 ? 'Dokument' : 'Dokumente'}`}
                {gewaehlteDateien > 0 && gewaehlteOrdner > 0 && uebersetze('dr.und', ' und ')}
                {gewaehlteOrdner > 0 && `${gewaehlteOrdner} Ordner`}
                {' '}markiert
              </span>
              <span style={{ display: 'flex', gap: '0.4rem' }}>
                <Knopf onClick={() => setAuswahl([])}>Auswahl aufheben</Knopf>
                <Knopf onClick={ladeAuswahl} disabled={busy === 'auswahl'} ton="stark">
                  <Download size={12} /> {busy === 'auswahl' ? uebersetze('dr.archiv_packt', 'Archiv wird gepackt…') : 'Auswahl herunterladen'}
                </Knopf>
              </span>
            </div>
          )}

          {laden ? <div className="nichts">Wird geladen.</div> : (
            <div ref={listeRef} className="tafel">
              {zeilen.length === 0 ? (
                <div className="nichts">{uebersetze('dr.leer', 'Dieser Ordner ist leer.')}</div>
              ) : (
                <table className="liste">
                  <thead>
                    <tr>
                      <th style={{ width: 30 }}>
                        <input type="checkbox" checked={alleGewaehlt} title={uebersetze('dr.alles_markieren', 'Alles auf dieser Ebene markieren')}
                          onChange={() => setAuswahl(alleGewaehlt ? [] : waehlbar.map((i) => i.id))} />
                      </th>
                      <Kopf feld="name">Name</Kopf>
                      <Kopf feld="size" breite={90}>{uebersetze('dr.groesse', 'Größe')}</Kopf>
                      <Kopf feld="datum" breite={110}>{uebersetze('dr.geaendert', 'Geändert')}</Kopf>
                      <th style={{ width: 168 }} />
                    </tr>
                  </thead>
                  <tbody>
                    {zeilen.map((f) => {
                      const ordner = Number(f.is_folder) === 1;
                      const markiert = auswahl.includes(f.id);
                      // Hervorgehoben wird mit einer Kante, markiert mit der
                      // Auswahlflaeche der Regel. Drei Hintergruende fuer drei
                      // Zustaende waren einer zu viel.
                      return (
                        <tr key={f.id} id={`safe-zeile-${f.id}`}
                          onDoubleClick={() => ordner && !f.gesperrt && lade(f.id)}
                          className={ordner && !f.gesperrt ? 'waehlbar' : undefined}
                          style={{
                            background: markiert ? 'var(--f-gewaehlt)' : undefined,
                            boxShadow: Number(hervor) === Number(f.id) ? 'inset 2px 0 0 var(--pxl-gold)' : 'none',
                          }}>
                          <td>
                            {!f.gesperrt && (ordner || f.darf_download) && (
                              <input type="checkbox" checked={markiert} onChange={() => {}} onClick={(e) => { e.stopPropagation(); markiere(f, e); }} />
                            )}
                          </td>
                          <td onClick={(e) => { if (ordner && !f.gesperrt && !e.shiftKey) lade(f.id); }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: 0 }}>
                              {f.gesperrt ? <Lock size={14} color="var(--f-warn)" style={{ flex: 'none' }} />
                                : ordner ? <Folder size={14} color="var(--f-tinte)" style={{ flex: 'none' }} />
                                  : <FileText size={14} color="var(--f-leiser)" style={{ flex: 'none' }} />}
                              <div style={{ minWidth: 0 }}>
                                <div className={ordner ? 'haupt' : undefined} style={{ overflowWrap: 'break-word' }}>
                                  {f.number && <span className="leise" style={{ marginRight: 6 }}>{f.number}</span>}
                                  {f.name}
                                  {f.vertraulich && !f.gesperrt && <span className="kennzeichen warnt" style={{ marginLeft: 6 }}>Clean Team, nur Ansicht</span>}
                                </div>
                                {f.gesperrt && <div className="leise">{uebersetze('dr.vertraulich', 'Vertraulich, Freigabe erforderlich. Sprechen Sie uns an.')}</div>}
                              </div>
                            </div>
                          </td>
                          <td className="zahl leise">
                            {ordner ? (f.anzahl != null ? `${f.anzahl} Objekte` : '') : kb(f.size)}
                          </td>
                          <td className="leise" style={{ whiteSpace: 'nowrap' }}>
                            {datum(f.updated_at || f.created_at)}
                            {!ordner && endung(f.name) && <span style={{ marginLeft: 6 }}>{endung(f.name)}</span>}
                          </td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                            {/* v0.562: Aus einem vertraulichen Ordner kommt kein
                                Archiv. Der Knopf stünde da und lieferte eine
                                Fehlermeldung, und das liest sich wie eine
                                Panne statt wie eine Regel. */}
                            {!f.gesperrt && ordner && !f.vertraulich && (
                              <Knopf onClick={() => ladeOrdner(f)} disabled={busy === 'o' + f.id} titel="Ordner mit allen Unterordnern laden">
                                <Package size={12} /> {busy === 'o' + f.id ? 'Packt' : 'Laden'}
                              </Knopf>
                            )}
                            {!f.gesperrt && ordner && f.vertraulich && (
                              <span className="leise">nur Ansicht</span>
                            )}
                            {!f.gesperrt && !ordner && (
                              <span style={{ display: 'inline-flex', gap: '0.3rem' }}>
                                <Knopf onClick={() => vorschauOeffnen(projectId, f.id, setFehler)} titel="Ansehen, mit persönlichem Wasserzeichen">
                                  <Eye size={12} /> Ansehen
                                </Knopf>
                                {f.darf_download && (
                                  <Knopf onClick={() => hole(`/api/safe/${projectId}/item/${f.id}/download`, f.name, setFehler, null, fehlertext)}>
                                    <Download size={12} /> Laden
                                  </Knopf>
                                )}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}
          <p className="leise" style={{ marginTop: '0.6rem' }}>
            Doppelklick öffnet einen Ordner, die Rücktaste geht eine Ebene zurück. Mit gedrückter Umschalttaste markieren Sie mehrere Zeilen auf einmal.
            Jeder Abruf wird zur Nachvollziehbarkeit protokolliert, Vorschauen tragen ein persönliches Wasserzeichen.
          </p>
        </>
      )}
    </div>
  );
}
