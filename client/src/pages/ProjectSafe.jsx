import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api, getToken } from '../api/client';
import { Folder, File, FileText, Image as ImageIcon, Upload, FolderPlus, Trash2, Download, Share2, ChevronLeft, RotateCcw, HardDrive, X, Eye, BarChart3, Edit2, ChevronUp, ChevronDown, Bell, Search, Eraser, Lock, Unlock, Package, KeyRound, FolderInput, ShieldCheck } from 'lucide-react';
import GrantsDialog from '../components/GrantsDialog';
import { ladeAlles } from '../utils/hochladen';

// Die Farben dieser Seite zeigen seit v0.533 auf das Gestaltungsregelwerk
// (arbeitsflaeche.css). Damit sieht der Datenraum aus wie der Rest des
// angemeldeten Bereichs, ohne dass jede Stelle angefasst werden muss.
const C = {
  navy: 'var(--f-tinte)', accent: 'var(--f-primaer)', steel: 'var(--f-primaer)',
  bg: 'var(--f-grund)', card: 'var(--f-papier)', border: 'var(--f-linie)',
  text: 'var(--f-tinte)', muted: 'var(--f-leise)',
};
const fmtBytes = (b) => { b = Number(b) || 0; if (b < 1024) return b + ' B'; if (b < 1048576) return (b / 1024).toFixed(1) + ' KB'; if (b < 1073741824) return (b / 1048576).toFixed(1) + ' MB'; return (b / 1073741824).toFixed(2) + ' GB'; };
const isImage = (m) => (m || '').startsWith('image/');
const authHeaders = () => ({ Authorization: `Bearer ${getToken()}` });

function Thumb({ pid, item }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let u; let alive = true;
    fetch(`/api/safe/${pid}/item/${item.id}/download?inline=1`, { headers: authHeaders() })
      .then(r => r.blob()).then(b => { if (!alive) return; u = URL.createObjectURL(b); setUrl(u); }).catch(() => {});
    return () => { alive = false; if (u) URL.revokeObjectURL(u); };
  }, [pid, item.id]);
  return url ? <img src={url} alt={item.name} style={{ width: '100%', height: 90, objectFit: 'cover', borderRadius: 6 }} />
    : <div style={{ width: '100%', height: 90, background: C.bg, borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><ImageIcon size={20} color={C.muted} /></div>;
}

/** Die ersten bestätigten Namen nennen. Ein Beleg schlägt eine Zahl. */
function belegt(namen) {
  if (!namen || !namen.length) return '';
  const drei = namen.slice(0, 3).join(', ');
  return ` Angelegt: ${drei}${namen.length > 3 ? ` und ${namen.length - 3} weitere` : ''}.`;
}

export default function ProjectSafe() {
  const { id: pid } = useParams();
  const [items, setItems] = useState([]);
  // v0.488: Der Server schickt `nur_lesend` seit v0.392 mit, benutzt wurde es
  // nie. Ergebnis: Ein Interessent sah im Datenraum die vollstaendige
  // Verwaltungsleiste, vierzehn Schaltflaechen samt Papierkorb, auf den
  // Unterlagen des Verkaeufers. Der Server hat jede dieser Handlungen
  // abgewiesen, die Oberflaeche hat sie trotzdem angeboten.
  //
  // Standard ist true, also die vorsichtige Annahme: Bis die Antwort da ist,
  // wird nichts zum Verwalten gezeigt. Ein kurz fehlender Knopf ist harmlos,
  // ein kurz gezeigter Papierkorb nicht.
  const [nurLesend, setNurLesend] = useState(true);
  const [crumbs, setCrumbs] = useState([]);
  const [parent, setParent] = useState(null);
  const [usage, setUsage] = useState(null);
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  // v0.404: einheitliche Struktur und Übernahme aus fremden Datenräumen
  const [stdOffen, setStdOffen] = useState(false);
  const [stdPlan, setStdPlan] = useState(null);
  const [stdBusy, setStdBusy] = useState(false);
  const [listeText, setListeText] = useState('');
  const [listePlan, setListePlan] = useState(null);
  const [showTrash, setShowTrash] = useState(false);
  const [trash, setTrash] = useState([]);
  const [publishItem, setPublishItem] = useState(null);
  const [grantItem, setGrantItem] = useState(null);   // Objekt, dessen Freigaben bearbeitet werden
  const [uploading, setUploading] = useState(false);
  const [stand, setStand] = useState(null);   // { paket, pakete, prozent }
  // v0.519: Der Plan vor dem Schreiben, mit den Entscheidungen je Pfad.
  const [plan, setPlan] = useState(null);
  // v0.520: Die Auswahl für eine Sammelhandlung, immer nur im aktuellen Ordner.
  const [gewaehlt, setGewaehlt] = useState([]);
  const [drag, setDrag] = useState(false);
  const [denied, setDenied] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [report, setReport] = useState(null);
  const [zeigeFreigaben, setZeigeFreigaben] = useState(false);
  const [freigaben, setFreigaben] = useState([]);
  const [structOpen, setStructOpen] = useState(false);
  const [structVal, setStructVal] = useState('');
  const [safeQ, setSafeQ] = useState('');
  const [safeHits, setSafeHits] = useState(null);
  const [reindexing, setReindexing] = useState(false);
  const [redactItem, setRedactItem] = useState(null);
  const [redactTerms, setRedactTerms] = useState('');
  const [redactPreview, setRedactPreview] = useState(null);
  const [redactBusy, setRedactBusy] = useState(false);

  const redactTermList = () => redactTerms.split(/[\n,;]+/).map(t => t.trim()).filter(t => t.length >= 2);
  function openRedact(item) { setRedactItem(item); setRedactTerms(''); setRedactPreview(null); }
  async function runRedactPreview() {
    const terms = redactTermList();
    if (!terms.length) { setRedactPreview({ total: 0, per_term: {} }); return; }
    setRedactBusy(true);
    try { setRedactPreview(await api.post(`/safe/${pid}/item/${redactItem.id}/redact-preview`, { terms })); }
    catch (e) { setMsg('Fehler: ' + e.message); }
    finally { setRedactBusy(false); }
  }
  async function runRedact() {
    const terms = redactTermList();
    if (!terms.length) { setMsg('Bitte mindestens einen Begriff angeben.'); return; }
    setRedactBusy(true);
    try {
      const d = await api.post(`/safe/${pid}/item/${redactItem.id}/redact`, { terms });
      setRedactItem(null);
      setMsg(`Geschwärzte Kopie erstellt: „${d.name}" (${d.hits} Fundstelle(n)). Prüfen Sie sie und übernehmen Sie sie dann in den Datenraum.`);
      load(parent);
    } catch (e) { setMsg('Fehler: ' + e.message); }
    finally { setRedactBusy(false); }
  }

  // Volltextsuche im Safe (Name + Dateiinhalt), 250ms entprellt.
  useEffect(() => {
    const q = safeQ.trim();
    if (q.length < 2) { setSafeHits(null); return; }
    let alive = true;
    const t = setTimeout(async () => {
      try { const r = await api.get(`/safe/${pid}/search?q=${encodeURIComponent(q)}`); if (alive) setSafeHits(r.results || []); }
      catch { if (alive) setSafeHits([]); }
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [safeQ, pid]);

  async function reindex() {
    setReindexing(true); setMsg('');
    try {
      const d = await api.post(`/safe/${pid}/reindex`, {});
      setMsg(`Volltext-Index aktualisiert: ${d.indexed} Safe-Datei(en), ${d.docsIndexed} Datenraum-Dokument(e).`);
    } catch (e) { setMsg('Fehler: ' + e.message); }
    finally { setReindexing(false); }
  }

  // Ordnerstruktur aus Freitext bauen (leere Ordner inklusive). Zwei Formate,
  // frei mischbar: vollständige Pfade mit „/" oder eine eingerückte Baumliste.
  function parseStructure(text) {
    const lines = text.split('\n').map(l => l.replace(/\r$/, '')).filter(l => l.trim());
    const paths = [];
    const stack = [];
    for (const raw of lines) {
      const clean = raw.trim();
      if (clean.includes('/')) { paths.push(clean.replace(/^\/+|\/+$/g, '')); continue; }
      const indent = (raw.match(/^[\s]*/)[0] || '').replace(/\t/g, '  ').length;
      const depth = Math.floor(indent / 2);
      const name = clean.replace(/\//g, '').trim();
      if (!name) continue;
      while (stack.length && stack[stack.length - 1].depth >= depth) stack.pop();
      stack.push({ depth, name });
      paths.push(stack.map(s => s.name).join('/'));
    }
    return Array.from(new Set(paths)).filter(Boolean);
  }
  async function dedupeStructure() {
    if (!window.confirm('Doppelte Ordner zusammenführen?\n\nJe Ordnername auf oberster Ebene bleibt der erste erhalten. Inhalte gleichnamiger Dubletten werden dorthin verschoben, die geleerten Dubletten wandern in den Papierkorb. Es geht nichts verloren.')) return;
    try {
      const d = await api.post(`/safe/${pid}/dedupe-structure`, {});
      setMsg(d.removed ? `${d.removed} Dublette(n) zusammengeführt${d.moved ? `, ${d.moved} Objekt(e) verschoben` : ''}.` : 'Keine doppelten Ordner gefunden.');
      load(parent);
    } catch (e) { setMsg('Fehler: ' + e.message); }
  }

  async function createStructure() {
    const paths = parseStructure(structVal);
    if (!paths.length) { setStructOpen(false); return; }
    setStructOpen(false); setStructVal('');
    await uploadCollected([], paths);
  }

  // ── Alle Freigaben an einer Stelle (v0.562) ───────────────────────────────
  // Jede Freigabe stand bisher nur im Fenster ihres Objekts. Wer wissen
  // wollte, wer gerade ins Clean Team sehen darf, musste jeden Ordner
  // einzeln oeffnen. Eine Zusage, die man nicht nachsehen kann, ist keine.
  async function ladeFreigaben() {
    try {
      setFreigaben(await api.get(`/safe/${pid}/freigaben`));
      setZeigeFreigaben(true); setShowReport(false); setShowTrash(false);
    } catch (e) { setMsg('Fehler: ' + e.message); }
  }

  async function freigabeEntziehen(f) {
    if (!window.confirm(`Freigabe entziehen?\n\n${f.empfaenger}\n${f.pfad}\n\nDer Zugang endet sofort.`)) return;
    try {
      await api.del(`/safe/${pid}/freigaben/${f.id}`);
      await ladeFreigaben();
    } catch (e) { setMsg('Fehler: ' + e.message); }
  }

  async function loadReport() {
    try { setReport(await api.get(`/safe/${pid}/access-report`)); setShowReport(true); setShowTrash(false); setZeigeFreigaben(false); }
    catch (e) { setMsg('Fehler: ' + e.message); }
  }
  const [renameId, setRenameId] = useState(null);
  const [zielDialog, setZielDialog] = useState(null);
  const [baum, setBaum] = useState([]);
  const [renameVal, setRenameVal] = useState('');
  async function saveRename(item) {
    const name = renameVal.trim();
    if (!name || name === item.name) { setRenameId(null); return; }
    try { await api.patch(`/safe/${pid}/item/${item.id}`, { name }); setRenameId(null); load(parent); }
    catch (e) { setMsg('Fehler: ' + e.message); }
  }
  async function moveItem(item, dir) {
    try { await api.post(`/safe/${pid}/item/${item.id}/move`, { dir }); load(parent); }
    catch (e) { setMsg('Fehler: ' + e.message); }
  }
  // Clean Team: Ordner oder Datei als vertraulich kennzeichnen. Wirkt auf alles
  // darunter; Käufer sehen solche Bereiche nur mit ausdrücklicher Einzelfreigabe.
  async function setzeVertraulich(item) {
    const an = !item.confidential;
    if (an && !window.confirm(`„${displayName(item.name)}" als vertraulich kennzeichnen?\n\nKäufer sehen diesen Bereich dann nur noch gesperrt. Erst eine Einzelfreigabe je Person öffnet ihn.`)) return;
    try {
      await api.post(`/safe/${pid}/item/${item.id}/vertraulich`, { vertraulich: an });
      setMsg(an ? 'Als vertraulich gekennzeichnet (Clean Team).' : 'Vertraulichkeit aufgehoben.');
      load(parent);
    } catch (e) { setMsg('Fehler: ' + e.message); }
  }
  // ── Das Verzeichnis als PDF (v0.551) ──────────────────────────────────────
  //
  // Der Weg über fetch und nicht über die blosse Adresse: Die Kopfzeile mit
  // dem Token muss mit, sonst steht man wieder vor „Nicht authentifiziert"
  // wie bei der Vorschau in v0.550.
  async function verzeichnisHolen() {
    setMsg('');
    try {
      const res = await fetch(`/api/safe/${pid}/verzeichnis`, {
        headers: { Authorization: `Bearer ${localStorage.getItem('phalanx_token')}` },
      });
      if (!res.ok) {
        let m = 'Das Verzeichnis liess sich nicht erzeugen.';
        try { const d = await res.json(); if (d.error) m = d.error; } catch { /* Binärantwort */ }
        setMsg(m); return;
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url; a.download = `Verzeichnis ${project ? project.codename : pid}.pdf`; a.click();
      URL.revokeObjectURL(url);
    } catch (e) { setMsg('Fehler: ' + e.message); }
  }

  // ── Stimmt die Nummerierung noch? (v0.549) ────────────────────────────────
  //
  // „7.2" als Ordner, „7.1.3" als Inhalt: Eines von beiden ist falsch, und von
  // aussen sieht man nicht, welches. Die Prüfung meldet solche Stellen, ändert
  // aber nichts, denn Verweise auf eine Nummer stehen auch ausserhalb der
  // Plattform, in der Q&A-Liste und im Vertrag.
  const [nummern, setNummern] = useState(null);
  const [nummernBusy, setNummernBusy] = useState(false);

  async function nummernPruefen() {
    setNummernBusy(true); setMsg('');
    try {
      const d = await api.get(`/safe/${pid}/nummern-pruefung`);
      setNummern(d);
      if (!d.zahlen.gesamt) setMsg(`Nummerierung geprüft: ${d.zahlen.ordner} Ordner, nichts Auffälliges.`);
    } catch (e) { setMsg('Fehler: ' + e.message); }
    setNummernBusy(false);
  }

  // ── Personendaten im Datenraum (v0.547) ───────────────────────────────────
  //
  // Die Prüfung gibt es seit v0.479, aber es führte kein Weg zu ihr. Eine
  // Prüfung, die niemand aufrufen kann, ist keine.
  //
  // Drei Stufen, und die dritte ist die wichtige: „kein Text gewonnen" heisst
  // nicht sauber, sondern ungeprüft. Ein eingescanntes Blatt ohne Textebene
  // sieht sonst aus wie eine unauffällige Datei, und das ist bei einer
  // Personendatenprüfung die gefährlichste Antwort.
  const [pdPruefung, setPdPruefung] = useState(null);
  const [pdBusy, setPdBusy] = useState(false);
  const [pdWahl, setPdWahl] = useState([]);
  const [pdNurFunde, setPdNurFunde] = useState(true);

  async function personendatenPruefen() {
    setPdBusy(true); setMsg('');
    try { setPdPruefung(await api.get(`/safe/${pid}/klarnamen-pruefung`)); setPdWahl([]); }
    catch (e) { setMsg('Fehler: ' + e.message); }
    setPdBusy(false);
  }

  async function pdHandeln(weg) {
    if (!pdWahl.length) return;
    const was = weg === 'clean-team'
      ? `${pdWahl.length} Datei(en) in den Bereich Clean Team verschieben und als vertraulich kennzeichnen?`
      : `${pdWahl.length} Datei(en) als vertraulich kennzeichnen? Sie bleiben, wo sie sind, und werden nur gesperrt.`;
    if (!window.confirm(was + '\n\nGelöscht wird nichts.')) return;
    setPdBusy(true);
    try {
      const d = await api.post(`/safe/${pid}/klarnamen-pruefung/${weg === 'clean-team' ? 'clean-team' : 'vertraulich'}`,
        { ids: pdWahl });
      setMsg(weg === 'clean-team'
        ? `${d.verschoben} Datei(en) in den Clean-Team-Bereich verschoben.`
        : `${d.gesetzt} Datei(en) als vertraulich gekennzeichnet.`);
      setPdWahl([]); await personendatenPruefen(); load(parent);
    } catch (e) { setMsg('Fehler: ' + e.message); }
    setPdBusy(false);
  }

  // ── Doppelte Ordner zusammenführen (v0.545) ───────────────────────────────
  //
  // Erst rechnen, dann fragen, dann schreiben. Die Liste der Aktionen steht in
  // der Rückfrage, und sie ist der ganze Punkt: Wer sieben Bereiche
  // zusammenführt, will vorher lesen, was mit den Dateien darunter geschieht.
  async function dublettenZusammenfuehren() {
    setMsg('');
    try {
      const probe = await api.post(`/safe/${pid}/ordner-zusammenfuehren`, { dry: true });
      if (!probe.anzahl) { setMsg('Keine doppelten Ordner gefunden.'); return; }
      const vorschau = probe.aktionen.slice(0, 12).join('\n')
        + (probe.anzahl > 12 ? `\n… und ${probe.anzahl - 12} weitere` : '');
      if (!window.confirm(
        `${probe.anzahl} Schritt(e). Zusammengeführt wird jeweils in den älteren Ordner, `
        + 'weil daran die Freigaben hängen.\n\n'
        + 'Gelöscht wird nichts: Inhaltsgleiche Dateien und geleerte Ordner wandern in den Papierkorb.\n\n'
        + vorschau)) return;
      const d = await api.post(`/safe/${pid}/ordner-zusammenfuehren`, {});
      setMsg(`Zusammengeführt: ${d.anzahl} Schritt(e).`);
      load(parent);
    } catch (e) { setMsg('Fehler: ' + e.message); }
  }

  // Struktur zusammenführen: Vorschlag, den man vor dem Anwenden anpassen kann.
  async function stdVorschau() {
    setStdBusy(true); setMsg('');
    try { setStdPlan(await api.post(`/safe/${pid}/standard-struktur`, {})); }
    catch (e) { setMsg('Fehler: ' + e.message); }
    setStdBusy(false);
  }
  async function stdAnwenden() {
    if (!window.confirm('Datenraum auf die einheitliche Struktur umbauen?\n\nDie Bereiche werden angelegt, Dateien nach ihrem Namen einsortiert und leere Altordner in den Papierkorb gelegt. Nicht zuzuordnende Dateien bleiben liegen.')) return;
    setStdBusy(true); setMsg('');
    try {
      const d = await api.post(`/safe/${pid}/standard-struktur`, { anwenden: true });
      setMsg(`Umbau fertig: ${d.angelegt} Ordner angelegt, ${d.verschoben} Dateien einsortiert, ${d.entfernt} leere Altordner entfernt${d.offen ? `, ${d.offen} offen` : ''}.`);
      setStdPlan(null); setStdOffen(false); load();
    } catch (e) { setMsg('Fehler: ' + e.message); }
    setStdBusy(false);
  }
  async function listeLesen() {
    setStdBusy(true); setMsg('');
    try { setListePlan(await api.post(`/safe/${pid}/struktur-lesen`, { text: listeText })); }
    catch (e) { setMsg('Fehler: ' + e.message); }
    setStdBusy(false);
  }

  const PLAN_VORSCHLAG = [
    'Gesellschaftsrechtliche Unterlagen => Rechtliche Situation im Unternehmen',
    'Recht und Compliance => Rechtliche Situation im Unternehmen',
    'Versicherungen => Rechtliche Situation im Unternehmen',
    'Personal und HR => Mitarbeiter und Management',
    'Finanzen => Wirtschaftliche Entwicklung (GuV, Bilanz, Cash Flow)',
    'Steuern => Finanz- und Rechnungswesen, IT',
    'IT und Datenschutz => Finanz- und Rechnungswesen, IT',
    'Vertrieb und Kunden => Leistungswirtschaftliche Entwicklung (Produkte, Kunden, Markt, Wettbewerb, Fertigung)',
    'Einkauf und Lieferanten => Leistungswirtschaftliche Entwicklung (Produkte, Kunden, Markt, Wettbewerb, Fertigung)',
    'Immobilien und Anlagen => Entwicklung und Übersicht des Unternehmens',
  ].join('\n');
  const [planOffen, setPlanOffen] = useState(false);
  const [planText, setPlanText] = useState(PLAN_VORSCHLAG);
  const [planVorschau, setPlanVorschau] = useState(null);
  const [planBusy, setPlanBusy] = useState(false);

  async function planPruefen() {
    setPlanBusy(true);
    try { setPlanVorschau(await api.post(`/safe/${pid}/umstrukturieren`, { plan: planText, dry: true })); }
    catch (e) { setMsg('Fehler: ' + e.message); }
    setPlanBusy(false);
  }
  async function planAnwenden() {
    if (!window.confirm('Struktur jetzt umbauen?\n\nOrdner werden zusammengeführt, zu tiefe Ebenen hochgezogen und sehr kleine Unterordner aufgelöst. Dateien gehen nicht verloren, geleerte Ordner wandern in den Papierkorb.')) return;
    setPlanBusy(true);
    try {
      const d = await api.post(`/safe/${pid}/umstrukturieren`, { plan: planText });
      setMsg(`Struktur umgebaut: ${d.anzahl} Aktion(en), jetzt ${d.ordner_oben} Ordner auf oberster Ebene.`);
      setPlanOffen(false); setPlanVorschau(null); load(null);
    } catch (e) { setMsg('Fehler: ' + e.message); }
    setPlanBusy(false);
  }

  // Speicher-Umzug nach Cloudflare R2, in Stapeln bis alles drüben ist.
  const [umzug, setUmzug] = useState(null);
  async function speicherUmzug() {
    try {
      const probe = await api.post(`/safe/${pid}/speicher-umzug`, { dry: true, limit: 200 });
      if (!probe.offen) { setMsg(`Alle ${probe.gesamt} Datei(en) liegen bereits im Zielspeicher.`); return; }
      if (!window.confirm(`${probe.offen} von ${probe.gesamt} Datei(en) sind noch nicht umgezogen.\n\nJetzt kopieren? Es wird nichts gelöscht, die Dateien im Volume bleiben vorerst liegen.`)) return;
      let gesamtKopiert = 0; let runden = 0;
      for (;;) {
        const d = await api.post(`/safe/${pid}/speicher-umzug`, { limit: 25 });
        gesamtKopiert += d.kopiert;
        runden += 1;
        setUmzug(`${gesamtKopiert} von ${d.gesamt} kopiert…`);
        if (d.fehler && d.probleme.length) { setMsg(`Umzug gestoppt: ${d.probleme[0]}`); setUmzug(null); return; }
        if (!d.kopiert || runden > 200) break;
      }
      setUmzug(null);
      setMsg(`Speicher-Umzug fertig: ${gesamtKopiert} Datei(en) kopiert.`);
    } catch (e) { setUmzug(null); setMsg('Fehler: ' + e.message); }
  }
  // Einmalige Überführung der alten Datenraum-Dokumente in den Safe-Baum.
  async function uebernehmeDokumente() {
    try {
      const probe = await api.post(`/safe/${pid}/uebernehme-dokumente`, { dry: true });
      if (!probe.uebernommen && !probe.uebersprungen) { setMsg('Keine Datenraum-Dokumente zum Übernehmen gefunden.'); return; }
      if (!window.confirm(`${probe.uebernommen} Dokument(e) würden in den Safe übernommen, ${probe.uebersprungen} sind schon da.\n\nJetzt übernehmen?`)) return;
      const d = await api.post(`/safe/${pid}/uebernehme-dokumente`, {});
      setMsg(`${d.uebernommen} übernommen, ${d.uebersprungen} übersprungen${d.fehler ? `, ${d.fehler} Fehler` : ''}.`);
      load(parent);
    } catch (e) { setMsg('Fehler: ' + e.message); }
  }
  const fmtDate = (d) => d ? new Date(d).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'k. A.';
  const fileInput = useRef(); const dirInput = useRef();

  const load = useCallback(async (parentId = null) => {
    setLoading(true); setMsg('');
    // v0.520: Die Auswahl gilt nur für den Ordner, in dem man steht. Eine
    // Auswahl, die über den Ordnerwechsel hinweg weiterlebt, ist die Art
    // Zustand, bei der man irgendwann etwas löscht, das man drei Ordner
    // früher angehakt hat.
    setGewaehlt([]);
    try {
      const q = parentId ? `?parent_id=${parentId}` : '';
      const d = await api.get(`/safe/${pid}${q}`);
      setItems(d.items); setCrumbs(d.breadcrumb); setParent(d.parent_id); if (d.project) setProject(d.project);
      setNurLesend(!!d.nur_lesend);
      api.get(`/safe/${pid}/usage`).then(setUsage).catch(() => {});
    } catch (e) { if ((e.message || '').includes('Zugriff')) setDenied(true); else setMsg('Fehler: ' + e.message); }
    finally { setLoading(false); }
  }, [pid]);

  useEffect(() => { load(null); }, [load]);
  useEffect(() => { if (project) document.title = `Safe · ${project.codename}, CapitalMatch`; return () => { document.title = 'CapitalMatch'; }; }, [project]);
  // v0.544: Der frühere Effekt, der die Ordnerauswahl hier einmalig gesetzt
  // hat, ist entfallen. Die Attribute stehen jetzt am Element selbst, siehe
  // weiter unten bei der Dateiauswahl.

  async function createFolder() {
    const name = window.prompt('Name des neuen Ordners:');
    if (!name) return;
    try { await api.post(`/safe/${pid}/folder`, { name, parent_id: parent }); load(parent); }
    catch (e) { setMsg('Fehler: ' + e.message); }
  }

  async function doUpload(files, withPaths) {
    if (!files || !files.length) return;
    const eintraege = Array.from(files).map(f => ({
      file: f, path: withPaths ? (f.webkitRelativePath || f.name) : f.name,
    }));
    // v0.519: Auch der Weg über die Dateiauswahl geht durch den Abgleich. Zwei
    // Wege, von denen nur einer prüft, wären keine Prüfung.
    return uploadCollected(eintraege, []);
  }

  // ── Sammelhandlung (v0.520) ──────────────────────────────────────────────
  //
  // Anlass, wörtlich: „wäre es schön, wenn ich mehrere Dateien auswählen kann
  // (Alle, einzelne) und dann eine Sammelentscheidung im Datenraum treffen
  // kann."
  //
  // Die Auswahl gilt immer nur für den Ordner, in dem man gerade steht, und
  // wird beim Wechsel geleert. Eine Auswahl, die über Ordner hinweg
  // weiterlebt, ist die Art Zustand, bei der man irgendwann etwas löscht, das
  // man drei Ordner früher angehakt hat.
  const stapelBtn = {
    border: `1px solid ${C.border}`, borderRadius: 7, padding: '0.25rem 0.7rem',
    background: 'var(--f-papier)', fontSize: '0.76rem', fontWeight: 700, color: C.navy, cursor: 'pointer',
  };

  const waehleUm = (id) => setGewaehlt((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  async function stapel(handlung, extra = {}) {
    if (!gewaehlt.length) return;
    if (handlung === 'loeschen' && !window.confirm(
      `${gewaehlt.length} Objekt(e) in den Papierkorb legen?\n\n`
      + 'Bei Ordnern wandert der ganze Inhalt mit. Aus dem Papierkorb lässt sich alles zurückholen.')) return;
    try {
      const d = await api.post(`/safe/${pid}/stapel`, { handlung, ids: gewaehlt, ...extra });
      const fehlt = (d.fehlschlaege || []).length;
      setMsg(`${d.erledigt} erledigt.`
        + (d.objekte ? ` ${d.objekte} Objekt(e) insgesamt.` : '')
        + (d.ziel ? ` Ziel: ${d.ziel}.` : '')
        // Was nicht ging, gehört dazu. Sonst sieht ein halber Lauf aus wie ein ganzer.
        + (fehlt ? ` ${fehlt} nicht: ${(d.fehlschlaege || []).map((f) => `${f.name || f.id} (${f.grund})`).join(', ')}` : ''));
      setGewaehlt([]);
      load(parent);
    } catch (e) { setMsg('Fehler: ' + e.message); }
  }

  async function stapelVerschieben() {
    const ordner = items.filter((i) => i.is_folder && !gewaehlt.includes(i.id));
    const liste = ordner.map((o, n) => `${n + 1} = ${displayName(o.name)}`).join('\n');
    const wahl = window.prompt(
      `${gewaehlt.length} Objekt(e) verschieben. Wohin?\n\n0 = eine Ebene höher\n${liste}`, '0');
    if (wahl === null) return;
    const n = Number(wahl);
    if (!Number.isFinite(n) || n < 0 || n > ordner.length) return setMsg('Keine gültige Auswahl.');
    return stapel('verschieben', { parent_id: n === 0 ? (crumbs.length > 1 ? crumbs[crumbs.length - 2].id : null) : ordner[n - 1].id });
  }

  // Drag-and-drop: Verzeichnisse rekursiv durchlaufen (Dateien + auch leere Ordner).
  async function collectFromEntry(entry, prefix, files, folders) {
    if (!entry) return;
    if (entry.isFile) {
      await new Promise((resolve) => entry.file(f => { files.push({ file: f, path: prefix + entry.name }); resolve(); }, resolve));
    } else if (entry.isDirectory) {
      const dirPath = prefix + entry.name;
      folders.push(dirPath);
      const reader = entry.createReader();
      const all = [];
      await new Promise((resolve) => {
        const readBatch = () => reader.readEntries((batch) => {
          if (!batch.length) return resolve();
          all.push(...batch); readBatch();
        }, resolve);
        readBatch();
      });
      for (const child of all) await collectFromEntry(child, dirPath + '/', files, folders);
    }
  }
  // ── Erst der Plan, dann das Schreiben (v0.519) ───────────────────────────
  //
  // Anlass war der 3. Dezember: Per Drag-and-drop landeten die Unterlagen eines
  // anderen Mandats im Datenraum, 33 Einträge, bemerkt erst danach. Gesehen hat
  // sie niemand, aber das war Glück.
  //
  // Die Prüfsumme wird im Browser gebildet, bevor etwas gesendet wird. Dadurch
  // steht der Plan, ohne dass ein einziges Byte Inhalt über die Leitung geht,
  // und die Frage „gehört das hierher" kommt vor der Antwort „ist oben".
  async function pruefsumme(file) {
    try {
      const puffer = await file.arrayBuffer();
      const hash = await crypto.subtle.digest('SHA-256', puffer);
      return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch { return null; }   // ohne Prüfsumme gilt eine Datei als geändert
  }

  async function planHolen(fileEntries, folderPaths) {
    const manifest = [];
    for (const { file, path } of fileEntries) {
      manifest.push({ pfad: path || (file && file.name), groesse: (file && file.size) || 0,
        pruefsumme: await pruefsumme(file) });
    }
    const p = await api.post(`/safe/${pid}/upload/plan`,
      { parent_id: parent || null, manifest, ordner: folderPaths });
    return { ...p, fileEntries, folderPaths };
  }

  async function uploadCollected(fileEntries, folderPaths) {
    if (!fileEntries.length && !folderPaths.length) return;
    // Ohne Dateien gibt es nichts zu vergleichen: nur leere Ordner.
    if (fileEntries.length) {
      setMsg('Abgleich mit dem Datenraum läuft…');
      try {
        const p = await planHolen(fileEntries, folderPaths);
        setMsg('');
        setPlan({ ...p, entscheidungen: {} });
        return;
      } catch (e) { setMsg('Der Abgleich ist gescheitert: ' + e.message); return; }
    }
    return schreiben(fileEntries, folderPaths, {});
  }

  async function schreiben(fileEntries, folderPaths, entscheidungen) {
    setPlan(null);
    setUploading(true); setMsg(''); setStand(null);
    const e = await ladeAlles({
      url: `/api/safe/${pid}/upload`, token: getToken(),
      felder: {
        parent_id: parent || undefined,
        folder_paths: JSON.stringify(folderPaths),
        entscheidungen: JSON.stringify(entscheidungen || {}),
      },
      dateien: fileEntries, aufStand: setStand, aufHinweis: setMsg,
    });
    setStand(null); setUploading(false);
    const uebergangen = e.uebergangen || 0;
    if (e.abgebrochen) {
      setMsg(`Abgebrochen bei Paket ${e.paket} von ${e.pakete}. `
        + `${e.angekommen} von ${e.gesamt} Datei(en) sind oben und bleiben es. ${e.grund}`);
    } else if (e.angekommen === 0 && fileEntries.length && !uebergangen) {
      setMsg('Der Server hat die Anfrage angenommen, aber keine Datei abgelegt. '
        + (e.unklar && e.unklar.length ? `Antwort: ${e.unklar.join(' · ')}` : 'Er meldet null angelegte Dateien.')
        + ' Bitte schicken Sie diese Meldung weiter.');
    } else {
      // v0.519: Übersprungene gehören in die Meldung. „3 von 40" ohne den
      // Zusatz „37 waren unverändert" sieht aus wie ein halb geglückter Upload.
      setMsg(`${e.angekommen} von ${fileEntries.length} Datei(en) und ${folderPaths.length} Ordner hochgeladen.`
        + (uebergangen ? ` ${uebergangen} unverändert oder belassen, deshalb übersprungen.` : '')
        + belegt(e.namen) + (e.unklar && e.unklar.length ? ` Unklar: ${e.unklar.join(' · ')}` : ''));
    }
    load(parent);
  }

  async function download(item) {
    try {
      const res = await fetch(`/api/safe/${pid}/item/${item.id}/download`, { headers: authHeaders() });
      if (!res.ok) throw new Error('Fehler');
      const blob = await res.blob(); const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = item.name; a.click(); URL.revokeObjectURL(url);
    } catch (e) { setMsg('Download-Fehler: ' + e.message); }
  }

  // Sichere Vorschau (PDFs mit Wasserzeichen) in neuem Tab. Das Tab wird SYNCHRON
  // beim Klick geöffnet, sonst blockiert der Browser das Popup nach dem await.
  async function preview(item) {
    const win = window.open('', '_blank');
    if (win) win.document.write('<p style="font-family:sans-serif;color:var(--f-leise);padding:1rem">Vorschau wird geladen…</p>');
    try {
      const res = await fetch(`/api/safe/${pid}/item/${item.id}/preview`, { headers: authHeaders() });
      if (!res.ok) throw new Error('Fehler beim Laden');
      const blob = await res.blob(); const url = URL.createObjectURL(blob);
      if (win) win.location = url; else window.location.assign(url);
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      if (win) win.close();
      setMsg('Vorschau-Fehler: ' + e.message);
    }
  }

  async function del(item) {
    if (!window.confirm(`„${item.name}" in den Papierkorb verschieben?`)) return;
    try { await api.delete(`/safe/${pid}/item/${item.id}`); load(parent); } catch (e) { setMsg('Fehler: ' + e.message); }
  }
  // ── In einen anderen Ordner verschieben ───────────────────────────────────
  // Der Ordnerbaum wird erst geholt, wenn er gebraucht wird. Ihn bei jedem
  // Seitenaufruf mitzuladen, kostet bei 44 Ordnern mehr, als er nützt.
  async function oeffneVerschieben(item) {
    setZielDialog(item);
    try { setBaum(await api.get(`/safe/${pid}/tree`) || []); }
    catch (e) { setMsg('Der Ordnerbaum konnte nicht geladen werden: ' + e.message); }
  }
  async function verschiebe(zielId) {
    const item = zielDialog;
    if (!item) return;
    try {
      const d = await api.post(`/safe/${pid}/item/${item.id}/verschieben`, { parent_id: zielId });
      setZielDialog(null);
      setMsg(`„${displayName(item.name)}" liegt jetzt in „${(d && d.ziel) || 'Start'}".`);
      load(parent);
    } catch (e) { setMsg('Verschieben nicht möglich: ' + e.message); }
  }
  /** Ordner mit vollem Pfad, damit gleichnamige Ordner unterscheidbar sind. */
  function baumPfade(ordner) {
    const nach = new Map(ordner.map((o) => [Number(o.id), o]));
    const pfad = (o, tiefe = 0) => {
      const eltern = o.parent_id == null ? null : nach.get(Number(o.parent_id));
      if (!eltern || tiefe > 20) return o.name;
      return pfad(eltern, tiefe + 1) + ' / ' + o.name;
    };
    return ordner.map((o) => ({ id: Number(o.id), pfad: pfad(o) })).sort((a, b) => a.pfad.localeCompare(b.pfad, 'de'));
  }

  async function loadTrash() { try { setTrash(await api.get(`/safe/${pid}/trash`)); setShowTrash(true); } catch (e) { setMsg('Fehler: ' + e.message); } }
  async function restore(item) { try { await api.post(`/safe/${pid}/item/${item.id}/restore`); loadTrash(); load(parent); } catch (e) { setMsg('Fehler: ' + e.message); } }
  async function purge(item) { if (!window.confirm(`„${item.name}" endgültig löschen?`)) return; try { await api.delete(`/safe/${pid}/item/${item.id}/purge`); loadTrash(); } catch (e) { setMsg('Fehler: ' + e.message); } }

  async function doPublish(access_level) {
    const t = publishItem;
    try {
      if (t.all) {
        const d = await api.post(`/safe/${pid}/publish-bulk`, { all: true, access_level });
        setMsg(`${d.published} Datei(en) in den Datenraum übernommen${d.skipped ? `, ${d.skipped} übersprungen (bereits vorhanden)` : ''}.`);
      } else if (t.is_folder) {
        const d = await api.post(`/safe/${pid}/publish-bulk`, { item_id: t.id, access_level });
        setMsg(`Ordner „${t.name}": ${d.published} Datei(en) übernommen${d.skipped ? `, ${d.skipped} übersprungen (bereits vorhanden)` : ''}.`);
      } else {
        const d = await api.post(`/safe/${pid}/item/${t.id}/publish`, { access_level });
        setMsg(d.skipped ? `„${t.name}" war bereits im Datenraum.` : `„${t.name}" in den Datenraum übernommen (Dokument #${d.document_id}).`);
      }
      setPublishItem(null);
    } catch (e) { setMsg('Fehler: ' + e.message); }
  }

  async function notifyDataroom() {
    const note = window.prompt('Käufer mit Datenraum-Zugang über neue Unterlagen informieren.\n\nOptionaler eigener Text (leer lassen für Standardtext):', '');
    if (note === null) return;
    setUploading(true); setMsg('');
    try {
      const d = await api.post(`/safe/${pid}/notify-dataroom`, note.trim() ? { message: note.trim() } : {});
      setMsg(d.notified ? `${d.notified} Käufer über neue Unterlagen benachrichtigt.` : 'Keine Käufer mit Datenraum-Zugang gefunden.');
    } catch (e) { setMsg('Fehler: ' + e.message); }
    finally { setUploading(false); }
  }

  async function buildTeaserIm() {
    if (!window.confirm('Teaser und Investment Memorandum als PDF bereitstellen?\n\nEin bereits hochgeladenes Master-PDF im Ordner „Teaser und Investment Memorandum" wird bevorzugt, sonst wird eines aus den Mandatsdaten erzeugt. Beides wird in den Datenraum übernommen (Teaser öffentlich, IM nach NDA). Jeder Empfänger erhält beim Download sein persönlich gewasserzeichntes Exemplar.')) return;
    setUploading(true); setMsg('');
    try {
      const d = await api.post(`/safe/${pid}/teaser-im/build`, {});
      const t = d.teaser, im = d.im;
      setMsg(`Teaser (${t.source}${t.skipped ? ', bereits im Datenraum' : ''}) und IM (${im.source}${im.skipped ? ', bereits im Datenraum' : ''}) bereitgestellt.`);
      load(parent);
    } catch (e) { setMsg('Fehler: ' + e.message); }
    finally { setUploading(false); }
  }

  const onDrop = async (e) => {
    e.preventDefault(); setDrag(false);
    const dt = e.dataTransfer;
    // Ordner-Drag-and-drop über die Entry-API (falls unterstützt), sonst flache Dateien.
    const items = dt.items ? Array.from(dt.items) : [];
    const entries = items.map(it => (it.webkitGetAsEntry ? it.webkitGetAsEntry() : null)).filter(Boolean);
    if (entries.length) {
      const files = [], folders = [];
      for (const entry of entries) await collectFromEntry(entry, '', files, folders);
      if (files.length || folders.length) return uploadCollected(files, folders);
    }
    if (dt.files?.length) doUpload(Array.from(dt.files), false);
  };

  if (denied) return <div style={{ maxWidth: 700, margin: '4rem auto', padding: '2rem', textAlign: 'center', color: C.muted }}>Kein Zugriff auf den Safe dieses Mandats. Der Container-Safe ist ausschließlich für Administratoren und Mandats-Pfleger zugänglich.</div>;

  // In Server-Reihenfolge (Position), damit die strukturbasierte Nummer stimmt.
  const listItems = items.filter(i => i.is_folder || !isImage(i.mime));
  const images = items.filter(i => !i.is_folder && isImage(i.mime));
  // Führende manuelle Nummer (z. B. „5.1.8 ") wird angezeigt über die Auto-Nummer ersetzt.
  const displayName = (name) => String(name || '').replace(/^\s*\d+(\.\d+)*[.)]?\s+/, '');
  // Freigabe-Ampel: grün = im Datenraum (mit Stufe), rot = noch nicht übernommen.
  const PUB_LABEL = { public: 'Teaser', nda: 'IM (nach NDA)', approved: 'Datenraum' };
  const pubDot = (level) => {
    const on = !!level;
    return (
      <span title={on ? `Im Datenraum · ${PUB_LABEL[level] || level}` : 'Noch nicht in den Datenraum übernommen'}
        style={{ display: 'inline-flex', alignItems: 'center', gap: 4, minWidth: 96, fontSize: '0.7rem', color: on ? 'var(--f-gut)' : 'var(--f-rot)', fontWeight: 600 }}>
        <span style={{ width: 8, height: 8, borderRadius: '50%', background: on ? 'var(--f-gut)' : 'var(--f-rot)', flexShrink: 0 }} />
        {on ? (PUB_LABEL[level] || level) : 'nicht freigegeben'}
      </span>
    );
  };

  return (
    <div className="flaeche" style={{ minHeight: '100vh' }}>
      <div style={{ background: C.navy, color: 'var(--f-papier)', padding: '1.75rem 1.5rem' }}>
        <div style={{ maxWidth: 1000, margin: '0 auto' }}>
          <Link to={`/projekte/${pid}`} style={{ color: 'rgba(255,255,255,0.7)', fontSize: '0.82rem', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4, marginBottom: '0.6rem' }}><ChevronLeft size={14} /> Zurück zum Mandat{project ? ` „${project.codename}"` : ''}</Link>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '1rem' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', color: 'rgba(255,255,255,0.65)', fontSize: '0.78rem', fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                <HardDrive size={15} /> {nurLesend ? 'Datenraum' : 'Container-Safe'}
              </div>
              <h1 style={{ fontSize: '1.6rem', fontWeight: 800, marginTop: 4, display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                {project ? project.codename : `Mandat #${pid}`}
                {project && <span style={{ fontSize: '0.66rem', fontWeight: 700, background: project.mandate_type === 'fundraising' ? 'rgba(139,92,246,0.25)' : 'rgba(41,171,226,0.22)', color: 'var(--f-papier)', border: '1px solid rgba(255,255,255,0.25)', padding: '0.15rem 0.55rem', borderRadius: 20, letterSpacing: '0.03em' }}>{project.mandate_type === 'fundraising' ? 'STARTUP' : 'M&A'}</span>}
              </h1>
              {/* v0.488: Fuer einen Interessenten ist „Container-Safe" und der
                  Satz darueber, was Kaeufer sehen, interne Sprache. Er sieht
                  nur, worum es geht. */}
              <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: '0.82rem', marginTop: 4 }}>
                {nurLesend
                  ? `${project && project.industry ? `${project.industry} · ` : ''}Alle Unterlagen, die für Sie freigegeben sind.`
                  : `Mandat #${pid}${project && project.industry ? ` · ${project.industry}` : ''} · zugleich der Datenraum: freigegebene Käufer sehen diesen Ordnerbaum, als vertraulich gekennzeichnete Bereiche nur mit Einzelfreigabe.`}
              </p>
            </div>
            {usage && <div style={{ textAlign: 'right', fontSize: '0.8rem', color: 'rgba(255,255,255,0.85)' }}><div style={{ fontWeight: 700, fontSize: '1.1rem' }}>{fmtBytes(usage.bytes)}</div><div>{usage.files} Dateien · {usage.folders} Ordner</div></div>}
          </div>
        </div>
      </div>

      <div style={{ maxWidth: 1000, margin: '0 auto', padding: '1.5rem' }}>
        {/* Toolbar: nur fuer Pflegende. Ein Kaeufer liest, sucht, oeffnet und
            laedt; alles andere waere ein Angebot, das der Server ablehnt. */}
        {!nurLesend && (
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '1rem', alignItems: 'center' }}>
          <button onClick={createFolder} style={btn(C.navy, 'var(--f-papier)')}><FolderPlus size={15} /> Neuer Ordner</button>
          <button onClick={() => fileInput.current?.click()} style={btn('var(--f-papier)', C.navy, true)}><Upload size={15} /> Dateien</button>
          <button onClick={() => dirInput.current?.click()} style={btn('var(--f-papier)', C.navy, true)}><Folder size={15} /> Ordner hochladen</button>
          <button onClick={() => { setStructVal(''); setStructOpen(true); }} title="Leere Ordnerstruktur anlegen (auch verschachtelt)" style={btn('var(--f-papier)', C.navy, true)}><FolderPlus size={15} /> Ordnerstruktur</button>
          <button onClick={dedupeStructure} title="Doppelte Ordner zusammenführen (Inhalte werden in den ersten verschoben)" style={btn('var(--f-papier)', C.navy, true)}><RotateCcw size={15} /> Bereinigen</button>
          <div style={{ flex: 1 }} />
          <button onClick={buildTeaserIm} title="Teaser und IM als PDF bereitstellen (Master bevorzugt, sonst generiert)" style={btn('var(--f-papier)', C.navy, true)}><File size={15} /> Teaser & IM</button>
          <button onClick={notifyDataroom} title="Käufer mit Datenraum-Zugang über neue Unterlagen per E-Mail informieren" style={btn('var(--f-papier)', C.navy, true)}><Bell size={15} /> Käufer benachrichtigen</button>
          <button onClick={() => setPublishItem({ all: true, name: 'Alle Dateien' })} title="Alle Dateien dieses Mandats in den Datenraum übernehmen" style={btn('var(--f-papier)', C.navy, true)}><Share2 size={15} /> Alles in Datenraum</button>
          <button onClick={uebernehmeDokumente} title="Einmalig: Dokumente aus der alten, flachen Datenraum-Liste mit ihrem Ordnerpfad in den Safe holen" style={btn('var(--f-papier)', C.navy, true)}><Package size={15} /> Alte Dokumente übernehmen</button>
          <button onClick={speicherUmzug} disabled={!!umzug} title="Dateien dieses Mandats in den Cloudflare-Speicher kopieren (nichts wird gelöscht)" style={btn('var(--f-papier)', C.navy, true)}><HardDrive size={15} /> {umzug || 'Speicher-Umzug'}</button>
          <button onClick={() => { setStdOffen(true); setStdPlan(null); stdVorschau(); }} title="Diesen Datenraum auf die einheitliche Struktur umbauen: sieben Bereiche, zwei Ebenen" style={btn('var(--f-papier)', C.navy, true)}><Folder size={15} /> Einheitliche Struktur</button>
          <button onClick={() => { setPlanOffen(true); setPlanVorschau(null); }} title="Zwei Gliederungen zu einer zusammenführen und die Tiefe begrenzen" style={btn('var(--f-papier)', C.navy, true)}><Folder size={15} /> Struktur aufräumen</button>
          <button onClick={dublettenZusammenfuehren} title="Ordner, die auf derselben Ebene denselben Namen tragen, in den älteren zusammenführen. Es wird nichts gelöscht." style={btn('var(--f-papier)', C.navy, true)}><Folder size={15} /> Doppelte Ordner</button>
          <button onClick={personendatenPruefen} disabled={pdBusy} title="Alle Dateien auf Namen, Adressen und Nummern durchsuchen. Es wird nichts geändert." style={btn('var(--f-papier)', C.navy, true)}><ShieldCheck size={15} /> {pdBusy ? 'Wird geprüft…' : 'Personendaten'}</button>
          <button onClick={nummernPruefen} disabled={nummernBusy} title="Stimmt die Nummerierung der Ordner noch mit dem Baum überein? Es wird nichts geändert." style={btn('var(--f-papier)', C.navy, true)}><Folder size={15} /> {nummernBusy ? 'Wird geprüft…' : 'Nummerierung'}</button>
          <button onClick={verzeichnisHolen} title="Inhaltsverzeichnis des Datenraums als PDF, zum Mitgeben an Mandant und Interessenten" style={btn('var(--f-papier)', C.navy, true)}><FileText size={15} /> Verzeichnis</button>
          <button onClick={() => zeigeFreigaben ? setZeigeFreigaben(false) : ladeFreigaben()} title="Wer darf was sehen, seit wann, und wie oft war er da. Hier wird auch entzogen." style={btn('var(--f-papier)', zeigeFreigaben ? C.accent : C.navy, true)}><KeyRound size={15} /> Freigaben</button>
          <button onClick={() => showReport ? setShowReport(false) : loadReport()} style={btn('var(--f-papier)', showReport ? C.accent : C.muted, true)}><BarChart3 size={15} /> Zugriffe</button>
          <button onClick={() => showTrash ? setShowTrash(false) : loadTrash()} style={btn('var(--f-papier)', showTrash ? 'var(--f-rot)' : C.muted, true)}><Trash2 size={15} /> Papierkorb</button>
          <input ref={fileInput} type="file" multiple hidden onChange={e => doUpload(Array.from(e.target.files), false)} />
          {/* ── Die Ordnerauswahl haengt am Element, nicht an einem Effekt (v0.544)
              Vorher wurden webkitdirectory und directory in einem useEffect mit
              leerer Abhaengigkeitsliste gesetzt. Der laeuft einmal. Entsteht das
              Element danach neu, und das tut es hier, steht es ohne die beiden
              Attribute da: Der Knopf oeffnet dann die gewoehnliche
              Dateiauswahl, und ein Ordner laesst sich gar nicht waehlen.
              Jetzt stehen sie im Element selbst, und der Ref-Rueckruf setzt sie
              bei jedem Einhaengen noch einmal. Zwei Wege zum selben Ziel sind
              hier richtig: Welcher der beiden in welchem Browser greift, soll
              nicht die Frage sein, die ueber einen Upload entscheidet. */}
          <input
            ref={(el) => {
              dirInput.current = el;
              if (el) { el.setAttribute('webkitdirectory', ''); el.setAttribute('directory', ''); }
            }}
            type="file" hidden multiple webkitdirectory="" directory=""
            onChange={e => doUpload(Array.from(e.target.files), true)} />
        </div>
        )}

        {nurLesend && (
          <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'flex-start', background: 'var(--f-weich)', border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.7rem 0.9rem', marginBottom: '1rem', fontSize: '0.82rem', color: C.muted }}>
            <Lock size={15} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              Sie sehen den Datenraum als Interessent. Unterlagen lassen sich öffnen, laden und durchsuchen.
              Als vertraulich gekennzeichnete Bereiche bleiben gesperrt, bis sie Ihnen einzeln freigegeben werden.
            </div>
          </div>
        )}

        {/* Volltextsuche im Safe (Name + Dateiinhalt) */}
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: 1, minWidth: 240 }}>
            <Search size={14} color={C.muted} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)' }} />
            <input value={safeQ} onChange={e => setSafeQ(e.target.value)} placeholder="Im Safe suchen (Name und Dateiinhalt)…"
              style={{ width: '100%', boxSizing: 'border-box', padding: '0.5rem 0.7rem 0.5rem 1.9rem', fontSize: '0.85rem', border: `1px solid ${C.border}`, borderRadius: 8, outline: 'none' }} />
          </div>
          {safeQ && <button onClick={() => setSafeQ('')} style={btn('var(--f-papier)', C.muted, true)}>Zurück zur Ordneransicht</button>}
          {!nurLesend && <button onClick={reindex} disabled={reindexing} title="Text aus vorhandenen PDFs für die Suche nachziehen" style={btn('var(--f-papier)', C.muted, true)}>{reindexing ? 'Indexiere…' : 'Index aktualisieren'}</button>}
        </div>

        {msg &&<div style={{ background: msg.includes('Fehler') ? 'var(--f-rot-hell)' : 'var(--f-gut-hell)', borderRadius: 8, padding: '0.6rem 0.9rem', marginBottom: '1rem', fontSize: '0.82rem', color: msg.includes('Fehler') ? 'var(--f-rot)' : 'var(--f-gut)' }}>{msg}</div>}
        {uploading && (
          <div style={{ background: 'var(--f-weich)', border: '1px solid var(--f-linie-stark)', borderRadius: 8, padding: '0.6rem 0.9rem', marginBottom: '1rem', fontSize: '0.82rem', color: C.accent }}>
            {stand
              ? `Wird hochgeladen… ${stand.prozent} Prozent, Paket ${stand.paket} von ${stand.pakete}`
              : 'Wird hochgeladen…'}
            <div style={{ height: 4, background: 'var(--f-weich)', borderRadius: 2, marginTop: 6, overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${stand ? stand.prozent : 0}%`, background: C.accent, transition: 'width 0.2s' }} />
            </div>
          </div>
        )}

        {safeHits !== null ? (
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: '1rem' }}>
            <div style={{ fontSize: '0.8rem', color: C.muted, marginBottom: '0.7rem' }}>{safeHits.length} Treffer für „{safeQ.trim()}"</div>
            {safeHits.length === 0 ? (
              <div style={{ color: C.muted, padding: '1rem', textAlign: 'center' }}>Keine Treffer. Tipp: „Index aktualisieren" zieht Text aus älteren PDFs nach.</div>
            ) : safeHits.map(h => (
              <div key={h.id} style={{ padding: '0.6rem 0.4rem', borderBottom: `1px solid ${C.border}` }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between' }}>
                  <span onClick={() => { setSafeQ(''); load(h.parent_id || null); }} title="Im Ordner öffnen" style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', minWidth: 0 }}>
                    <File size={15} color={C.muted} />
                    <span style={{ fontWeight: 600, fontSize: '0.86rem', color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{displayName(h.name)}</span>
                  </span>
                  <span style={{ display: 'flex', gap: 2 }}>
                    <button title="Vorschau" onClick={() => preview(h)} style={iconBtn}><Eye size={15} /></button>
                    <button title="Herunterladen" onClick={() => download(h)} style={iconBtn}><Download size={15} /></button>
                  </span>
                </div>
                {h.folder && <div style={{ fontSize: '0.7rem', color: C.muted, marginLeft: 21 }}>{h.folder}</div>}
                {h.snippet && <div style={{ fontSize: '0.74rem', color: C.text, marginLeft: 21, marginTop: 2, lineHeight: 1.4 }}>{renderSafeSnippet(h.snippet)}</div>}
              </div>
            ))}
          </div>
        ) : zeigeFreigaben ? (
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: '1.25rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <button onClick={() => setZeigeFreigaben(false)} style={{ ...miniBtn }}><ChevronLeft size={13} /> Zurück zum Safe</button>
                <strong style={{ color: C.navy }}>Freigaben</strong>
              </div>
              <span style={{ fontSize: '0.75rem', color: C.muted }}>Wer darf was sehen, seit wann, und war er schon da.</span>
            </div>
            {freigaben.length === 0 ? (
              <div style={{ color: C.muted, padding: '1.5rem', textAlign: 'center' }}>
                Keine Einzelfreigaben erteilt. Vertrauliche Bereiche bleiben damit für alle Interessenten gesperrt.
              </div>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                <thead><tr style={{ background: C.bg }}>
                  {['Empfänger', 'Worauf', 'Umfang', 'Erteilt', 'Angesehen', ''].map((h, i) => <th key={i} style={thS}>{h.toUpperCase()}</th>)}
                </tr></thead>
                <tbody>
                  {freigaben.map((f) => (
                    <tr key={f.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                      <td style={tdS}>
                        {f.empfaenger}
                        {f.person_mail && <div style={{ fontSize: '0.7rem', color: C.muted }}>{f.person_mail}</div>}
                      </td>
                      <td style={tdS}>
                        {f.pfad}
                        {f.confidential ? <span className="kennzeichen warnt" style={{ marginLeft: 6 }}>Clean Team</span> : null}
                      </td>
                      <td style={tdS}>{f.level === 'download' ? 'ansehen und laden' : 'nur ansehen'}</td>
                      <td style={tdS}>
                        {fmtDate(f.created_at)}
                        {f.erteilt_von && <div style={{ fontSize: '0.7rem', color: C.muted }}>von {f.erteilt_von}</div>}
                      </td>
                      <td style={tdS}>
                        {f.gesehen ? `${f.gesehen} mal` : 'noch nicht'}
                        {f.zuletzt && <div style={{ fontSize: '0.7rem', color: C.muted }}>{fmtDate(f.zuletzt)}</div>}
                      </td>
                      <td style={{ ...tdS, textAlign: 'right' }}>
                        <button onClick={() => freigabeEntziehen(f)} style={miniBtn} title="Zugang sofort beenden">
                          <Lock size={13} /> Entziehen
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : showReport ? (
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: '1.25rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <button onClick={() => setShowReport(false)} style={{ ...miniBtn }}><ChevronLeft size={13} /> Zurück zum Safe</button>
                <strong style={{ color: C.navy }}>Zugriffsbericht</strong>
              </div>
              <span style={{ fontSize: '0.75rem', color: C.muted }}>Wer hat welche Datei angesehen oder heruntergeladen.</span>
            </div>
            {(!report || (report.per_user.length === 0)) ? (
              <div style={{ color: C.muted, padding: '1.5rem', textAlign: 'center' }}>Noch keine Zugriffe protokolliert.</div>
            ) : (
              <div style={{ display: 'grid', gap: '1.25rem' }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.8rem', color: C.navy, marginBottom: '0.5rem' }}>Nach Person</div>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                    <thead><tr style={{ background: C.bg }}>{['Person', 'Ansichten', 'Downloads', 'Dokumente', 'Zuletzt'].map(h => <th key={h} style={thS}>{h.toUpperCase()}</th>)}</tr></thead>
                    <tbody>
                      {report.per_user.map((u, i) => (
                        <tr key={i} style={{ borderBottom: `1px solid ${C.border}` }}>
                          <td style={tdS}>{u.name || 'k. A.'}<div style={{ fontSize: '0.7rem', color: C.muted }}>{u.email}{u.role ? ' · ' + u.role : ''}</div></td>
                          <td style={tdS}>{u.views}</td><td style={{ ...tdS, fontWeight: 700, color: u.downloads > 0 ? 'var(--f-gut)' : C.muted }}>{u.downloads}</td>
                          <td style={tdS}>{u.documents}</td><td style={tdS}>{fmtDate(u.last_access)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.8rem', color: C.navy, marginBottom: '0.5rem' }}>Nach Dokument</div>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                    <thead><tr style={{ background: C.bg }}>{['Dokument', 'Ansichten', 'Downloads', 'Personen', 'Zuletzt'].map(h => <th key={h} style={thS}>{h.toUpperCase()}</th>)}</tr></thead>
                    <tbody>
                      {report.per_item.map((it, i) => (
                        <tr key={i} style={{ borderBottom: `1px solid ${C.border}` }}>
                          <td style={tdS}>{it.name || '(gelöscht)'}</td>
                          <td style={tdS}>{it.views}</td><td style={{ ...tdS, fontWeight: 700, color: it.downloads > 0 ? 'var(--f-gut)' : C.muted }}>{it.downloads}</td>
                          <td style={tdS}>{it.users}</td><td style={tdS}>{fmtDate(it.last_access)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        ) : showTrash ? (
          <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: '1.25rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}><div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}><button onClick={() => setShowTrash(false)} style={{ ...miniBtn }}><ChevronLeft size={13} /> Zurück zum Safe</button><strong style={{ color: C.navy }}>Papierkorb</strong></div><span style={{ fontSize: '0.75rem', color: C.muted }}>Objekte werden nach 30 Tagen automatisch entfernt.</span></div>
            {trash.length === 0 ? <div style={{ color: C.muted, padding: '1.5rem', textAlign: 'center' }}>Papierkorb ist leer.</div> : trash.map(t => (
              <div key={t.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.5rem 0', borderBottom: `1px solid ${C.border}` }}>
                <span style={{ fontSize: '0.86rem' }}>{t.is_folder ? <Folder size={14} style={{ verticalAlign: -2 }} /> : <File size={14} style={{ verticalAlign: -2 }} />} {t.name}</span>
                <span style={{ display: 'flex', gap: 6 }}>
                  <button onClick={() => restore(t)} style={miniBtn}><RotateCcw size={13} /> Wiederherstellen</button>
                  <button onClick={() => purge(t)} style={{ ...miniBtn, color: 'var(--f-rot)', borderColor: 'var(--f-linie-stark)' }}><X size={13} /> Endgültig</button>
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop}
            style={{ border: `2px dashed ${drag ? C.steel : C.border}`, borderRadius: 10, background: drag ? 'var(--f-weich)' : 'transparent', padding: '0.5rem', transition: 'all 0.15s' }}>
            {/* Breadcrumb */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: '0.82rem', padding: '0.5rem 0.75rem', flexWrap: 'wrap' }}>
              <button onClick={() => load(null)} style={crumbBtn}>Start</button>
              {crumbs.map(cr => <React.Fragment key={cr.id}><span style={{ color: C.muted }}>/</span><button onClick={() => load(cr.id)} style={crumbBtn}>{cr.name}</button></React.Fragment>)}
            </div>

            {loading ? <div style={{ padding: '3rem', textAlign: 'center', color: C.muted }}>Wird geladen…</div>
              : items.length === 0 ? <div style={{ padding: '3rem', textAlign: 'center', color: C.muted }}>Leer. Dateien hierher ziehen oder oben hochladen.</div>
              : (
                <div style={{ padding: '0.5rem' }}>
                  {/* ── Sammelhandlung (v0.520) ───────────────────────────
                      Bei 72 Unterlagen ist eine Handlung je Zeile keine
                      Handhabung. Die Leiste erscheint erst, wenn etwas
                      ausgewählt ist, damit sie im Alltag nicht im Weg steht. */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0.4rem 0.75rem', flexWrap: 'wrap' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.78rem', color: C.muted, cursor: 'pointer' }}>
                      <input type="checkbox"
                        checked={listItems.length > 0 && gewaehlt.length === listItems.length}
                        onChange={() => setGewaehlt(gewaehlt.length === listItems.length ? [] : listItems.map((x) => x.id))} />
                      Alle
                    </label>
                    {gewaehlt.length > 0 && (
                      <>
                        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: C.navy }}>{gewaehlt.length} ausgewählt</span>
                        <button onClick={() => stapel('vertraulich')} style={stapelBtn}>Vertraulich</button>
                        <button onClick={() => stapel('oeffentlich')} style={stapelBtn}>Nicht vertraulich</button>
                        <button onClick={stapelVerschieben} style={stapelBtn}>Verschieben</button>
                        <button onClick={() => stapel('loeschen')} style={{ ...stapelBtn, color: 'var(--f-rot)', borderColor: 'var(--f-linie-stark)' }}>In den Papierkorb</button>
                        <button onClick={() => setGewaehlt([])} style={{ ...stapelBtn, color: C.muted }}>Auswahl aufheben</button>
                      </>
                    )}
                  </div>
                  {/* Ordner + Nicht-Bild-Dateien in strukturierter Reihenfolge */}
                  {listItems.map((it, i) => (
                    <div key={it.id} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '0.6rem 0.75rem', borderBottom: `1px solid ${C.border}`, background: gewaehlt.includes(it.id) ? 'var(--f-gut-hell)' : 'transparent' }}>
                      <input type="checkbox" checked={gewaehlt.includes(it.id)} onChange={() => waehleUm(it.id)}
                        title="Für eine Sammelhandlung auswählen" style={{ cursor: 'pointer' }} />
                      <span style={{ minWidth: 46, fontSize: '0.78rem', fontWeight: 700, color: C.navy, fontVariantNumeric: 'tabular-nums' }}>{it.number}</span>
                      {it.is_folder ? <Folder size={18} color={C.accent} /> : <File size={18} color={C.muted} />}
                      {renameId === it.id ? (
                        <input autoFocus value={renameVal} onChange={e => setRenameVal(e.target.value)}
                          onKeyDown={e => { if (e.key === 'Enter') saveRename(it); if (e.key === 'Escape') setRenameId(null); }}
                          onBlur={() => saveRename(it)}
                          style={{ flex: 1, fontSize: '0.88rem', padding: '0.3rem 0.5rem', border: `1px solid ${C.navy}`, borderRadius: 5, outline: 'none' }} />
                      ) : (
                        <span onClick={() => it.is_folder ? load(it.id) : preview(it)} title={it.is_folder ? 'Ordner öffnen' : 'Vorschau öffnen'} style={{ flex: 1, fontSize: '0.88rem', fontWeight: it.is_folder ? 600 : 400, color: C.text, cursor: 'pointer' }}>
                          {displayName(it.name)}{!it.is_folder && it.version > 1 && <span style={{ marginLeft: 6, fontSize: '0.68rem', background: C.bg, color: C.muted, padding: '0.05rem 0.4rem', borderRadius: 10 }}>v{it.version}</span>}
                        </span>
                      )}
                      {it.confidential && (
                        <span title="Vertraulich: für Käufer nur mit Einzelfreigabe sichtbar"
                          style={{ background: 'var(--f-warn-hell)', color: 'var(--f-warn)', borderRadius: 20, padding: '1px 8px', fontSize: '0.66rem', fontWeight: 700, whiteSpace: 'nowrap' }}>
                          Clean Team
                        </span>
                      )}
                      {!it.is_folder && <span style={{ fontSize: '0.74rem', color: C.muted, minWidth: 60, textAlign: 'right' }}>{fmtBytes(it.size)}</span>}
                      {!it.is_folder && pubDot(it.published_level)}
                      {/* v0.488: Fuer einen Interessenten bleiben Vorschau und
                          Download. Sortieren, Vertraulichkeit, Einzelfreigaben,
                          Umbenennen, Verschieben, Schwaerzen, Uebernehmen und
                          Loeschen sind Werkzeuge der Pflege und gehoeren nicht
                          auf die Unterlagen eines fremden Verkaeufers. */}
                      <span style={{ display: 'flex', gap: 2, alignItems: 'center' }}>
                        {!nurLesend && <>
                        <button title="Nach oben" disabled={i === 0} onClick={() => moveItem(it, 'up')} style={{ ...iconBtn, color: i === 0 ? 'var(--f-linie-stark)' : C.muted }}><ChevronUp size={15} /></button>
                        <button title="Nach unten" disabled={i === listItems.length - 1} onClick={() => moveItem(it, 'down')} style={{ ...iconBtn, color: i === listItems.length - 1 ? 'var(--f-linie-stark)' : C.muted }}><ChevronDown size={15} /></button>
                        <button title={it.confidential ? 'Vertraulichkeit aufheben' : 'Als vertraulich kennzeichnen (Clean Team, nur mit Einzelfreigabe sichtbar)'}
                          onClick={() => setzeVertraulich(it)}
                          style={{ ...iconBtn, color: it.confidential ? 'var(--f-warn)' : C.muted }}>
                          {it.confidential ? <Lock size={15} /> : <Unlock size={15} />}
                        </button>
                        <button title="Einzelfreigaben verwalten (wer darf dieses Objekt sehen oder laden)"
                          onClick={() => setGrantItem(it)} style={{ ...iconBtn, color: C.muted }}>
                          <KeyRound size={15} />
                        </button>
                        <button title="Umbenennen" onClick={() => { setRenameId(it.id); setRenameVal(displayName(it.name)); }} style={iconBtn}><Edit2 size={15} /></button>
                        <button title="In einen anderen Ordner verschieben" onClick={() => oeffneVerschieben(it)} style={iconBtn}><FolderInput size={15} /></button>
                        {it.is_folder && <button title="Ganzen Ordner in Datenraum übernehmen" onClick={() => setPublishItem(it)} style={iconBtn}><Share2 size={15} /></button>}
                        </>}
                        {!it.is_folder && !it.gesperrt && <><button title="Vorschau (mit Wasserzeichen)" onClick={() => preview(it)} style={iconBtn}><Eye size={15} /></button>
                          {(it.darf_download !== false) && <button title="Herunterladen" onClick={() => download(it)} style={iconBtn}><Download size={15} /></button>}
                          {!nurLesend && (String(it.mime || '').includes('pdf') || /\.pdf$/i.test(it.name || '')) && <button title="Schwärzen (Begriffe unkenntlich machen)" onClick={() => openRedact(it)} style={iconBtn}><Eraser size={15} /></button>}
                          {!nurLesend && <button title="In Datenraum übernehmen" onClick={() => setPublishItem(it)} style={iconBtn}><Share2 size={15} /></button>}</>}
                        {it.gesperrt && <span title="Als vertraulich gekennzeichnet, für Sie nicht freigegeben" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.74rem', color: 'var(--f-warn)' }}><Lock size={14} /> gesperrt</span>}
                        {!nurLesend && <button title="Löschen" onClick={() => del(it)} style={{ ...iconBtn, color: 'var(--f-rot)' }}><Trash2 size={15} /></button>}
                      </span>
                    </div>
                  ))}
                  {zielDialog && (
        <div onClick={() => setZielDialog(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 60, padding: '1rem' }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--f-papier)', borderRadius: 12, padding: '1.4rem 1.5rem', width: 'min(560px, 100%)', maxHeight: '80vh', overflow: 'auto' }}>
            <h3 style={{ margin: '0 0 0.3rem', fontSize: '1.05rem', color: C.navy }}>Verschieben</h3>
            <p style={{ margin: '0 0 1rem', fontSize: '0.85rem', color: C.muted }}>
              „{displayName(zielDialog.name)}" in welchen Ordner?
            </p>
            <div style={{ display: 'grid', gap: 4 }}>
              <button onClick={() => verschiebe(null)} style={{ textAlign: 'left', padding: '0.5rem 0.7rem', border: `1px solid ${C.border}`, borderRadius: 7, background: 'var(--f-papier)', cursor: 'pointer', fontSize: '0.85rem' }}>
                Start (oberste Ebene)
              </button>
              {baumPfade(baum).filter((o) => o.id !== Number(zielDialog.id)).map((o) => (
                <button key={o.id} onClick={() => verschiebe(o.id)} style={{ textAlign: 'left', padding: '0.5rem 0.7rem', border: `1px solid ${C.border}`, borderRadius: 7, background: 'var(--f-papier)', cursor: 'pointer', fontSize: '0.85rem' }}>
                  {o.pfad}
                </button>
              ))}
              {baum.length === 0 && <div style={{ fontSize: '0.85rem', color: C.muted }}>Keine Ordner vorhanden.</div>}
            </div>
            <div style={{ marginTop: '1rem', textAlign: 'right' }}>
              <button onClick={() => setZielDialog(null)} style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer', fontSize: '0.85rem' }}>Abbrechen</button>
            </div>
          </div>
        </div>
      )}
      {/* Bildergalerie */}
                  {images.length > 0 && (
                    <div style={{ marginTop: '1rem' }}>
                      <div style={{ fontSize: '0.75rem', fontWeight: 700, color: C.navy, margin: '0.5rem 0.75rem' }}>BILDER</div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '0.75rem', padding: '0 0.75rem' }}>
                        {images.map(im => (
                          <div key={im.id} style={{ border: `1px solid ${C.border}`, borderRadius: 8, padding: 6, background: 'var(--f-papier)' }}>
                            <Thumb pid={pid} item={im} />
                            <div style={{ fontSize: '0.72rem', color: C.text, marginTop: 4, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{im.name}</div>
                            <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
                              <button onClick={() => download(im)} style={{ ...miniBtn, flex: 1, justifyContent: 'center' }}><Download size={12} /></button>
                              <button onClick={() => setPublishItem(im)} style={{ ...miniBtn, flex: 1, justifyContent: 'center' }}><Share2 size={12} /></button>
                              <button onClick={() => del(im)} style={{ ...miniBtn, color: 'var(--f-rot)', borderColor: 'var(--f-linie-stark)' }}><Trash2 size={12} /></button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
          </div>
        )}
      </div>

      {/* Ordnerstruktur-Dialog */}
      {structOpen && (
        <div onClick={() => setStructOpen(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 300 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: 'var(--f-papier)', borderRadius: 12, padding: '1.5rem', maxWidth: 520, width: '92%' }}>
            <div style={{ fontWeight: 700, color: C.navy, marginBottom: '0.4rem' }}>Ordnerstruktur anlegen</div>
            <div style={{ fontSize: '0.82rem', color: C.muted, marginBottom: '0.8rem' }}>Eine Zeile je Ordner. Verschachtelung entweder mit Schrägstrich („01 Recht/Vertraege") oder mit Einrückung (zwei Leerzeichen je Ebene). Leere Ordner werden angelegt, unter dem aktuellen Ordner.</div>
            <textarea autoFocus value={structVal} onChange={e => setStructVal(e.target.value)} rows={9}
              placeholder={'01 Financials\n02 Recht\n  Vertraege\n  Gesellschaftsvertrag\n03 Steuern/Bescheide\n04 HR'}
              style={{ width: '100%', boxSizing: 'border-box', fontFamily: 'ui-monospace, monospace', fontSize: '0.82rem', padding: '0.6rem', border: `1px solid ${C.border}`, borderRadius: 8, outline: 'none', resize: 'vertical' }} />
            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.9rem', justifyContent: 'flex-end' }}>
              <button onClick={() => setStructOpen(false)} style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer', fontSize: '0.85rem' }}>Abbrechen</button>
              <button onClick={createStructure} style={btn(C.navy, 'var(--f-papier)')}><FolderPlus size={15} /> Struktur anlegen</button>
            </div>
          </div>
        </div>
      )}

      {/* Schwärzen-Dialog */}
      {redactItem && (
        <div onClick={() => setRedactItem(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 300 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: 'var(--f-papier)', borderRadius: 12, padding: '1.5rem', maxWidth: 520, width: '92%' }}>
            <div style={{ fontWeight: 700, color: C.navy, marginBottom: '0.3rem' }}>Schwärzen: {displayName(redactItem.name)}</div>
            <div style={{ fontSize: '0.82rem', color: C.muted, marginBottom: '0.9rem' }}>
              Begriffe eingeben (einer je Zeile oder mit Komma getrennt). Alle Fundstellen werden geschwärzt und der Text an diesen Stellen wirklich entfernt. Es entsteht eine neue Kopie „(geschwärzt)", das Original bleibt unverändert.
            </div>
            <textarea autoFocus value={redactTerms} onChange={e => { setRedactTerms(e.target.value); setRedactPreview(null); }} rows={5}
              placeholder={'z. B.\nMüller GmbH\nHerr Schmidt\n3,2 Mio'}
              style={{ width: '100%', boxSizing: 'border-box', fontSize: '0.86rem', padding: '0.6rem', border: `1px solid ${C.border}`, borderRadius: 8, outline: 'none', resize: 'vertical' }} />
            {redactPreview && (
              <div style={{ fontSize: '0.8rem', color: redactPreview.total ? 'var(--f-gut)' : 'var(--f-rot)', marginTop: '0.6rem' }}>
                {redactPreview.total ? `${redactPreview.total} Fundstelle(n) gefunden: ` : 'Keine Fundstellen (bei gescannten Bild-PDFs ohne Textebene findet die Suche nichts).'}
                {redactPreview.total ? Object.entries(redactPreview.per_term).map(([t, c]) => `„${t}" (${c})`).join(', ') : ''}
              </div>
            )}
            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button onClick={() => setRedactItem(null)} style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer', fontSize: '0.85rem' }}>Abbrechen</button>
              <button onClick={runRedactPreview} disabled={redactBusy || !redactTermList().length} style={btn('var(--f-papier)', C.navy, true)}>{redactBusy ? 'Prüfe…' : 'Vorschau: Fundstellen zählen'}</button>
              <button onClick={runRedact} disabled={redactBusy || !redactTermList().length} style={btn(C.navy, 'var(--f-papier)')}><Eraser size={15} /> Geschwärzte Kopie erstellen</button>
            </div>
          </div>
        </div>
      )}

      {/* Einheitliche Struktur und Übernahme aus fremden Datenräumen (v0.404) */}
      {stdOffen && (
        <div onClick={() => setStdOffen(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--f-papier)', borderRadius: 12, width: 'min(820px, 96vw)', maxHeight: '90vh', overflow: 'auto', padding: '1.2rem 1.4rem' }}>
            <h3 style={{ margin: '0 0 4px', color: C.navy }}>Einheitliche Struktur</h3>
            <p style={{ fontSize: '0.83rem', color: C.muted, margin: '0 0 12px', lineHeight: 1.55 }}>
              Sieben Bereiche, darunter je drei bis fünf Unterordner, nicht tiefer. Dateien werden nach ihrem Namen
              einsortiert. Was sich nicht sicher zuordnen lässt, bleibt liegen und wird unten aufgeführt.
            </p>

            {stdPlan && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginBottom: 12 }}>
                {[['Ordner anlegen', stdPlan.anzulegen.length], ['Dateien einsortieren', stdPlan.verschiebungen.length],
                  ['Bleiben liegen', stdPlan.offen.length], ['Leere Altordner', stdPlan.leer.length]].map(([l, n]) => (
                  <div key={l} style={{ background: C.bg, borderRadius: 8, padding: '0.5rem 0.7rem' }}>
                    <div style={{ fontSize: '1.2rem', fontWeight: 800, color: C.navy }}>{n}</div>
                    <div style={{ fontSize: '0.7rem', color: C.muted }}>{l}</div>
                  </div>
                ))}
              </div>
            )}

            {stdPlan && stdPlan.verschiebungen.length > 0 && (
              <details style={{ marginBottom: 10 }}>
                <summary style={{ cursor: 'pointer', fontSize: '0.83rem', fontWeight: 700, color: C.navy }}>Was wohin wandert ({stdPlan.verschiebungen.length})</summary>
                <div style={{ maxHeight: 220, overflow: 'auto', marginTop: 6, fontSize: '0.76rem' }}>
                  {stdPlan.verschiebungen.map((v) => (
                    <div key={v.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '2px 0', borderBottom: `1px solid ${C.border}` }}>
                      <span style={{ color: C.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v.von}</span>
                      <span style={{ color: C.navy, whiteSpace: 'nowrap' }}>→ {v.nach}</span>
                    </div>
                  ))}
                </div>
              </details>
            )}
            {stdPlan && stdPlan.offen.length > 0 && (
              <details style={{ marginBottom: 10 }}>
                <summary style={{ cursor: 'pointer', fontSize: '0.83rem', fontWeight: 700, color: 'var(--f-warn)' }}>Bleiben liegen, bitte selbst einsortieren ({stdPlan.offen.length})</summary>
                <div style={{ maxHeight: 160, overflow: 'auto', marginTop: 6, fontSize: '0.76rem', color: C.muted }}>
                  {stdPlan.offen.map((o) => <div key={o.id}>{o.jetzt}</div>)}
                </div>
              </details>
            )}

            <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
              <button onClick={stdVorschau} disabled={stdBusy} style={btn('var(--f-papier)', C.navy, true)}>Vorschau neu berechnen</button>
              <button onClick={stdAnwenden} disabled={stdBusy || !stdPlan} style={btn(C.navy, 'var(--f-papier)')}>{stdBusy ? 'Läuft…' : 'Umbau ausführen'}</button>
              <div style={{ flex: 1 }} />
              <button onClick={() => setStdOffen(false)} style={btn('var(--f-papier)', C.muted, true)}>Schließen</button>
            </div>

            <h4 style={{ margin: '0 0 4px', color: C.navy, fontSize: '0.9rem' }}>Struktur aus einem anderen Datenraum übernehmen</h4>
            <p style={{ fontSize: '0.8rem', color: C.muted, margin: '0 0 8px', lineHeight: 1.5 }}>
              Fügen Sie die Verzeichnisliste ein, so wie sie ist: eingerückt, nummeriert oder als Pfade mit Schrägstrich.
              Sie sehen dann, wohin jede Zeile in unserer Struktur gehört.
            </p>
            <textarea value={listeText} onChange={(e) => setListeText(e.target.value)} rows={6}
              placeholder={'1. Finanzen\n  1.1 Jahresabschluss 2023\n  1.2 BWA\n2. Personal\n  2.1 Gehaltsliste'}
              style={{ width: '100%', boxSizing: 'border-box', padding: '0.6rem 0.8rem', border: `1px solid ${C.border}`, borderRadius: 8, fontSize: '0.8rem', fontFamily: 'monospace', resize: 'vertical' }} />
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <button onClick={listeLesen} disabled={stdBusy || listeText.trim().length < 3} style={btn(C.navy, 'var(--f-papier)')}>Liste zuordnen</button>
            </div>
            {listePlan && (
              <div style={{ marginTop: 10, maxHeight: 240, overflow: 'auto', fontSize: '0.78rem', border: `1px solid ${C.border}`, borderRadius: 8 }}>
                {listePlan.plan.map((z, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '4px 8px', borderBottom: `1px solid ${C.border}`, background: z.ziel ? 'var(--f-papier)' : 'var(--f-warn-hell)' }}>
                    <span style={{ paddingLeft: z.ebene * 14, color: C.text }}>{z.name}</span>
                    <span style={{ color: z.ziel ? C.navy : 'var(--f-warn)', whiteSpace: 'nowrap' }}>{z.ziel || 'nicht zuzuordnen'}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Struktur aufräumen */}
      {planOffen && (
        <div onClick={() => setPlanOffen(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 320, padding: '1rem' }}>
          <div onClick={e => e.stopPropagation()} style={{ background: 'var(--f-papier)', borderRadius: 12, padding: '1.3rem', width: '100%', maxWidth: 760, maxHeight: '88vh', overflowY: 'auto' }}>
            <div style={{ fontWeight: 700, color: C.navy, fontSize: '1.02rem', marginBottom: '0.3rem' }}>Struktur aufräumen</div>
            <p style={{ fontSize: '0.82rem', color: C.muted, marginTop: 0 }}>
              Je Zeile „Quelle =&gt; Ziel". Der Inhalt der Quelle wandert in das Ziel, der leere Quellordner geht in den Papierkorb.
              Nummernpräfixe und Groß- und Kleinschreibung spielen keine Rolle. Danach wird automatisch aufgeräumt:
              nichts tiefer als zwei Ebenen, und Unterordner mit weniger als drei Dateien lösen sich in ihren Ordner auf.
            </p>
            <textarea value={planText} onChange={e => setPlanText(e.target.value)} rows={12}
              style={{ width: '100%', boxSizing: 'border-box', fontFamily: 'ui-monospace, monospace', fontSize: '0.79rem', padding: '0.6rem', border: `1px solid ${C.border}`, borderRadius: 8 }} />
            <div style={{ display: 'flex', gap: '0.6rem', marginTop: '0.7rem', flexWrap: 'wrap' }}>
              <button onClick={planPruefen} disabled={planBusy} style={btn('var(--f-papier)', C.navy, true)}>{planBusy ? 'Prüfe…' : 'Vorschau'}</button>
              <button onClick={planAnwenden} disabled={planBusy || !planVorschau} style={btn(planVorschau ? 'var(--f-gut)' : 'var(--f-leiser)', 'var(--f-papier)')}>Umbauen</button>
              <span style={{ flex: 1 }} />
              <button onClick={() => setPlanOffen(false)} style={btn('var(--f-papier)', C.muted, true)}>Abbrechen</button>
            </div>
            {planVorschau && (
              <div style={{ marginTop: '0.9rem', border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.7rem', background: C.bg }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: C.navy, marginBottom: '0.4rem' }}>
                  {planVorschau.anzahl} Aktion(en), danach {planVorschau.ordner_oben} Ordner auf oberster Ebene
                </div>
                {planVorschau.aktionen.length === 0
                  ? <div style={{ fontSize: '0.8rem', color: C.muted }}>Nichts zu tun.</div>
                  : planVorschau.aktionen.map((a, i) => (
                    <div key={i} style={{ fontSize: '0.78rem', color: /nicht gefunden|übersprungen/.test(a) ? 'var(--f-rot)' : C.text }}>{a}</div>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Einzelfreigaben (Clean Team) */}
      {grantItem && (
        <GrantsDialog projectId={pid} item={grantItem} C={C}
          onClose={() => setGrantItem(null)}
          onChanged={() => load(parent)} />
      )}

      {/* ── Nummerierung (v0.549) ───────────────────────────────────────── */}
      {nummern && nummern.zahlen.gesamt > 0 && (
        <div onClick={() => setNummern(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(13,27,54,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 330, padding: '1rem' }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--f-papier)', borderRadius: 12, padding: '1.4rem 1.5rem', width: 'min(840px, 100%)', maxHeight: '84vh', overflow: 'auto' }}>
            <div style={{ fontWeight: 700, color: C.navy, marginBottom: '0.3rem' }}>Nummerierung</div>
            <p style={{ fontSize: '0.78rem', color: C.muted, lineHeight: 1.6, margin: '0 0 0.9rem' }}>
              In der Q&amp;A-Liste und im Vertrag steht „siehe 7.1.3", nicht „der dritte Ordner von oben".
              Sagt die Nummer etwas anderes als der Baum, zeigen zwei Quellen auf dieselbe Sache und
              widersprechen sich. Geändert wird hier nichts: Umnummerieren bricht Verweise, die
              ausserhalb der Plattform stehen.
            </p>
            <div style={{ display: 'flex', gap: '1.4rem', flexWrap: 'wrap', marginBottom: '0.9rem' }}>
              {[['Ordner', nummern.zahlen.ordner], ['passt nicht zur Ebene', nummern.zahlen.passt_nicht_zur_ebene],
                ['doppelt', nummern.zahlen.doppelt_auf_der_ebene], ['ohne Nummer', nummern.zahlen.ohne_nummer]].map(([l, n]) => (
                <div key={l}>
                  <div style={{ fontSize: '1.3rem', fontWeight: 700, color: C.navy }}>{n}</div>
                  <div style={{ fontSize: '0.72rem', color: C.muted }}>{l}</div>
                </div>
              ))}
            </div>
            <table style={{ width: '100%', fontSize: '0.78rem', borderCollapse: 'collapse' }}>
              <tbody>
                {nummern.funde.map((f) => (
                  <tr key={`${f.id}-${f.art}`} style={{ borderTop: '1px solid var(--f-weich)' }}>
                    <td style={{ padding: '0.4rem 0.3rem' }}>
                      <div style={{ color: C.text }}>{f.name}</div>
                      <div style={{ color: C.muted, fontSize: '0.72rem' }}>{f.pfad || 'auf der obersten Ebene'}</div>
                    </td>
                    <td style={{ padding: '0.4rem 0.3rem', color: C.muted }}>
                      {f.grund}{f.erwartet ? `, erwartet wäre ${f.erwartet}` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1rem' }}>
              <button onClick={() => setNummern(null)}
                style={{ border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.5rem 1rem', background: 'var(--f-papier)', fontSize: '0.82rem', fontWeight: 700, color: C.muted, cursor: 'pointer' }}>Schliessen</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Personendaten im Datenraum (v0.547) ─────────────────────────────
          Gruppiert nach Bereich, weil ein Bereich weitergereicht wird und
          nicht eine einzelne Datei. „Ungeprüft" steht bewusst gleichberechtigt
          neben den Funden: Eine Datei ohne Textebene ist nicht sauber. */}
      {pdPruefung && (
        <div onClick={() => setPdPruefung(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(13,27,54,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 330, padding: '1rem' }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--f-papier)', borderRadius: 12, padding: '1.4rem 1.5rem', width: 'min(900px, 100%)', maxHeight: '86vh', overflow: 'auto' }}>
            <div style={{ fontWeight: 700, color: C.navy, marginBottom: '0.3rem' }}>Personendaten im Datenraum</div>
            <p style={{ fontSize: '0.78rem', color: C.muted, lineHeight: 1.6, margin: '0 0 0.9rem' }}>
              Durchsucht wurde der Text, den die Plattform aus den Dateien gewonnen hat, dazu jeder Dateiname.
              Geändert wurde nichts. „Kein Text" heisst nicht sauber, sondern ungeprüft, etwa bei einem Scan.
            </p>

            <div style={{ display: 'flex', gap: '1.4rem', flexWrap: 'wrap', marginBottom: '0.9rem' }}>
              {[['Dateien', pdPruefung.stand.dateien], ['mit Fund', pdPruefung.stand.treffer],
                ['Verdacht', pdPruefung.stand.verdacht], ['ungeprüft', pdPruefung.stand.ungeprueft],
                ['schon vertraulich', pdPruefung.stand.bereits_vertraulich]].map(([l, n]) => (
                <div key={l}>
                  <div style={{ fontSize: '1.3rem', fontWeight: 700, color: C.navy }}>{n}</div>
                  <div style={{ fontSize: '0.72rem', color: C.muted }}>{l}</div>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: '0.7rem' }}>
              <label style={{ fontSize: '0.78rem', color: C.text, display: 'flex', alignItems: 'center', gap: 6 }}>
                <input type="checkbox" checked={pdNurFunde} onChange={(e) => setPdNurFunde(e.target.checked)} />
                nur Fund, Verdacht und ungeprüft zeigen
              </label>
              <span style={{ flex: 1 }} />
              <span style={{ fontSize: '0.78rem', color: C.muted }}>{pdWahl.length} ausgewählt</span>
              <button onClick={() => pdHandeln('vertraulich')} disabled={!pdWahl.length || pdBusy}
                style={{ border: `1px solid ${C.border}`, borderRadius: 7, padding: '0.35rem 0.8rem', background: 'var(--f-papier)', fontSize: '0.78rem', fontWeight: 700, color: C.navy, cursor: pdWahl.length ? 'pointer' : 'default' }}>
                Als vertraulich kennzeichnen
              </button>
              <button onClick={() => pdHandeln('clean-team')} disabled={!pdWahl.length || pdBusy}
                style={{ border: 'none', borderRadius: 7, padding: '0.35rem 0.8rem', background: pdWahl.length ? C.navy : 'var(--f-linie-stark)', fontSize: '0.78rem', fontWeight: 700, color: 'var(--f-papier)', cursor: pdWahl.length ? 'pointer' : 'default' }}>
                Nach Clean Team verschieben
              </button>
            </div>

            {Object.entries((pdPruefung.zeilen || [])
              .filter((z) => !pdNurFunde || z.stufe !== 'unauffaellig')
              .reduce((acc, z) => {
                const bereich = (z.pfad || '').split('/')[0] || 'Wurzel';
                (acc[bereich] = acc[bereich] || []).push(z);
                return acc;
              }, {})).map(([bereich, zeilen]) => (
              <div key={bereich} style={{ marginBottom: '0.9rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.35rem 0.6rem', background: C.bg, borderRadius: 7 }}>
                  <strong style={{ fontSize: '0.82rem', color: C.navy }}>{bereich}</strong>
                  <button onClick={() => setPdWahl((w) => {
                    const ids = zeilen.map((z) => z.id);
                    const alleDrin = ids.every((i) => w.includes(i));
                    return alleDrin ? w.filter((i) => !ids.includes(i)) : [...new Set([...w, ...ids])];
                  })} style={{ background: 'none', border: 'none', color: C.navy, fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}>
                    {zeilen.length} Datei(en) wählen
                  </button>
                </div>
                {zeilen.map((z) => (
                  <div key={z.id} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '0.35rem 0.6rem', borderBottom: '1px solid var(--f-weich)' }}>
                    <input type="checkbox" checked={pdWahl.includes(z.id)} style={{ marginTop: 3 }}
                      onChange={() => setPdWahl((w) => (w.includes(z.id) ? w.filter((i) => i !== z.id) : [...w, z.id]))} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: '0.8rem', color: C.text }}>
                        {z.name}
                        {z.vertraulich && <span style={{ color: 'var(--f-gut)', fontSize: '0.72rem', fontWeight: 700 }}>  bereits vertraulich</span>}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: C.muted }}>
                        {z.pfad || 'auf der obersten Ebene'} · {z.grund}
                        {z.begriffe && z.begriffe.length > 0 && <>: {z.begriffe.slice(0, 6).join(', ')}</>}
                      </div>
                    </div>
                    <span style={{ fontSize: '0.7rem', fontWeight: 700, whiteSpace: 'nowrap',
                      color: z.stufe === 'treffer' ? 'var(--f-rot)' : z.stufe === 'verdacht' ? 'var(--f-warn)' : z.stufe === 'ungeprueft' ? C.muted : 'var(--f-gut)' }}>
                      {z.stufe === 'treffer' ? 'Fund' : z.stufe === 'verdacht' ? 'Verdacht' : z.stufe === 'ungeprueft' ? 'ungeprüft' : 'unauffällig'}
                    </span>
                  </div>
                ))}
              </div>
            ))}

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1rem' }}>
              <button onClick={() => setPdPruefung(null)}
                style={{ border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.5rem 1rem', background: 'var(--f-papier)', fontSize: '0.82rem', fontWeight: 700, color: C.muted, cursor: 'pointer' }}>Schliessen</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Der Plan vor dem Schreiben (v0.519) ─────────────────────────────
          Was ankommt, bevor es ankommt. Der Hinweis auf ein fremdes Mandat
          steht ganz oben, weil er der einzige ist, bei dem man abbrechen
          sollte statt zu entscheiden. */}
      {plan && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 320 }}>
          <div style={{ background: 'var(--f-papier)', borderRadius: 12, padding: '1.4rem 1.5rem', maxWidth: 760, width: '92%', maxHeight: '82vh', overflow: 'auto' }}>
            <div style={{ fontWeight: 700, color: C.navy, marginBottom: '0.3rem' }}>Abgleich mit dem Datenraum</div>

            {plan.fremd && (
              <div style={{ background: 'var(--f-rot-hell)', border: '1px solid var(--f-linie-stark)', color: 'var(--f-rot)', borderRadius: 8, padding: '0.7rem 0.9rem', fontSize: '0.84rem', lineHeight: 1.55, margin: '0.6rem 0 0.9rem' }}>
                <strong>Gehört das hierher?</strong><br />{plan.fremd}
              </div>
            )}

            <div style={{ display: 'flex', gap: '1.4rem', flexWrap: 'wrap', margin: '0.7rem 0 1rem' }}>
              {[['neu', plan.zahlen.neu], ['unverändert', plan.zahlen.unveraendert],
                ['geändert', plan.zahlen.geaendert], ['neue Ordner', plan.zahlen.neue_ordner],
                ['nur im Datenraum', plan.zahlen.nur_online || 0]].map(([l, n]) => (
                <div key={l}>
                  <div style={{ fontSize: '1.3rem', fontWeight: 700, color: C.navy }}>{n}</div>
                  <div style={{ fontSize: '0.72rem', color: C.muted }}>{l}</div>
                </div>
              ))}
            </div>

            <div style={{ fontSize: '0.78rem', color: C.muted, marginBottom: '0.7rem', lineHeight: 1.6 }}>
              Unveränderte Dateien werden übersprungen, da ist nichts zu tun. Bei geänderten entscheiden Sie,
              ob die hochgeladene Fassung die bestehende ablöst oder ob im Datenraum alles bleibt, wie es ist.
              Abgelöste Fassungen bleiben als ältere Fassung erhalten.
            </div>

            {/* v0.521: Die Ordner, die entstehen, im Klartext. Eine Zahl sagt
                nicht, ob die Gliederung verschachtelt ankommt oder flach, und
                genau daran ist am 3. Dezember ein Import vorbeigelaufen. */}
            {(plan.neue_ordner || []).length > 0 && (
              <div style={{ marginBottom: '0.8rem' }}>
                <div style={{ fontSize: '0.76rem', color: C.muted, marginBottom: 4 }}>
                  Diese Ordner entstehen. Ein Schrägstrich heisst: eine Ebene tiefer.
                </div>
                <div style={{ maxHeight: 120, overflow: 'auto', border: `1px solid ${C.border}`, borderRadius: 7, padding: '0.4rem 0.6rem' }}>
                  {plan.neue_ordner.map((o) => (
                    <div key={o} style={{ fontSize: '0.74rem', color: o.includes('/') ? 'var(--f-tinte)' : 'var(--f-warn)' }}>
                      {o}{o.includes('/') ? '' : '  (auf der obersten Ebene)'}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ── Die andere Richtung (v0.543) ──────────────────────────────
                Was im Datenraum steht und im mitgebrachten Ordner fehlt. Ein
                Hinweis, mehr nicht: Hier gibt es bewusst keinen Knopf, der
                etwas entfernt. Wer eine Unterlage herausnehmen will, tut das
                einzeln und sieht dabei, was er tut. */}
            {(plan.nur_online || []).length > 0 && (
              <div style={{ marginBottom: '0.8rem' }}>
                <div style={{ fontSize: '0.76rem', color: C.muted, marginBottom: 4 }}>
                  Diese Unterlagen stehen im Datenraum, im mitgebrachten Ordner fehlen sie.
                  Sie bleiben, wo sie sind. Gelöscht wird hier nichts.
                </div>
                <div style={{ maxHeight: 120, overflow: 'auto', border: `1px solid ${C.border}`, borderRadius: 7, padding: '0.4rem 0.6rem' }}>
                  {plan.nur_online.map((d) => (
                    <div key={d.id} style={{ fontSize: '0.74rem', color: 'var(--f-tinte)' }}>
                      {d.pfad}{d.fassung > 1 ? `  (Fassung ${d.fassung})` : ''}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {plan.zahlen.geaendert > 0 && (
              <div style={{ display: 'flex', gap: 8, marginBottom: '0.6rem' }}>
                <button onClick={() => setPlan((p) => ({ ...p, entscheidungen: {} }))}
                  style={{ border: `1px solid ${C.border}`, borderRadius: 7, padding: '0.3rem 0.7rem', background: 'var(--f-papier)', fontSize: '0.76rem', fontWeight: 700, color: C.navy, cursor: 'pointer' }}>
                  Alle übernehmen
                </button>
                <button onClick={() => setPlan((p) => ({ ...p, entscheidungen: Object.fromEntries(
                  p.eintraege.filter((e) => e.art === 'geaendert').map((e) => [e.pfad, 'belassen'])) }))}
                  style={{ border: `1px solid ${C.border}`, borderRadius: 7, padding: '0.3rem 0.7rem', background: 'var(--f-papier)', fontSize: '0.76rem', fontWeight: 700, color: C.navy, cursor: 'pointer' }}>
                  Alle belassen
                </button>
              </div>
            )}

            <div style={{ border: `1px solid ${C.border}`, borderRadius: 8, maxHeight: 280, overflow: 'auto' }}>
              {plan.eintraege.map((e) => (
                <div key={e.pfad} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '0.35rem 0.6rem', borderBottom: '1px solid var(--f-linie)', fontSize: '0.76rem' }}>
                  <span style={{ minWidth: 92, fontWeight: 700, color: e.art === 'neu' ? 'var(--f-gut)' : e.art === 'geaendert' ? 'var(--f-warn)' : C.muted }}>
                    {e.art === 'neu' ? 'neu' : e.art === 'geaendert' ? 'geändert' : 'unverändert'}
                  </span>
                  <span style={{ flex: 1, color: 'var(--f-tinte)' }}>
                    {e.ordner ? <span style={{ color: C.muted }}>{e.ordner}/</span> : null}{e.name}
                  </span>
                  {e.art === 'geaendert' && (
                    <select value={plan.entscheidungen[e.pfad] || 'uebernehmen'}
                      onChange={(ev) => setPlan((p) => ({ ...p, entscheidungen: { ...p.entscheidungen, [e.pfad]: ev.target.value } }))}
                      style={{ border: `1px solid ${C.border}`, borderRadius: 6, padding: '0.15rem 0.3rem', fontSize: '0.74rem' }}>
                      <option value="uebernehmen">hochgeladene nehmen</option>
                      <option value="belassen">im Datenraum belassen</option>
                    </select>
                  )}
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 8, marginTop: '1rem', justifyContent: 'flex-end' }}>
              <button onClick={() => { setPlan(null); setMsg('Abgebrochen, es wurde nichts hochgeladen.'); }}
                style={{ border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.5rem 1rem', background: 'var(--f-papier)', fontWeight: 700, color: C.navy, cursor: 'pointer', fontSize: '0.82rem' }}>
                Abbrechen
              </button>
              <button onClick={() => schreiben(plan.fileEntries, plan.folderPaths, plan.entscheidungen)}
                style={{ border: 'none', borderRadius: 8, padding: '0.5rem 1.1rem', background: 'var(--f-gut)', color: 'var(--f-papier)', fontWeight: 700, cursor: 'pointer', fontSize: '0.82rem' }}>
                Hochladen
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Publish-Dialog */}
      {publishItem && (
        <div onClick={() => setPublishItem(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 300 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: 'var(--f-papier)', borderRadius: 12, padding: '1.5rem', maxWidth: 420, width: '90%' }}>
            <div style={{ fontWeight: 700, color: C.navy, marginBottom: '0.4rem' }}>In Datenraum übernehmen</div>
            <div style={{ fontSize: '0.83rem', color: C.muted, marginBottom: '1rem' }}>{publishItem.all ? 'Alle Dateien dieses Mandats werden als freigebbare Dokumente kopiert (bereits vorhandene werden übersprungen). ' : publishItem.is_folder ? `Alle Dateien im Ordner „${publishItem.name}" (inkl. Unterordner) werden kopiert. ` : `„${publishItem.name}" wird als freigebbares Dokument kopiert. `}Zugriffsebene wählen:</div>
            {[['public', 'Teaser (öffentlich)'], ['nda', 'IM (nach NDA)'], ['approved', 'Datenraum (nach Freigabe)']].map(([lvl, lbl]) => (
              <button key={lvl} onClick={() => doPublish(lvl)} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '0.7rem 0.9rem', marginBottom: '0.5rem', border: `1px solid ${C.border}`, borderRadius: 8, background: 'var(--f-papier)', cursor: 'pointer', fontSize: '0.86rem', fontWeight: 600, color: C.navy }}>{lbl}</button>
            ))}
            <button onClick={() => setPublishItem(null)} style={{ marginTop: '0.5rem', background: 'none', border: 'none', color: C.muted, cursor: 'pointer', fontSize: '0.82rem' }}>Abbrechen</button>
          </div>
        </div>
      )}
    </div>
  );
}

const btn = (bg, color, border) => ({ display: 'inline-flex', alignItems: 'center', gap: 6, background: bg, color, border: border ? `1px solid ${C.border}` : 'none', borderRadius: 8, padding: '0.55rem 1rem', fontWeight: 600, fontSize: '0.82rem', cursor: 'pointer' });
const iconBtn = { background: 'none', border: 'none', cursor: 'pointer', color: C.accent, padding: 4, display: 'inline-flex' };
// Trefferausschnitt: Server markiert Fundstellen mit « … », hier hervorgehoben.
function renderSafeSnippet(s) {
  return String(s).split(/[«»]/).map((p, i) => (i % 2 === 1
    ? <mark key={i} style={{ background: 'var(--f-linie-stark)', padding: '0 1px', borderRadius: 2 }}>{p}</mark>
    : <span key={i}>{p}</span>));
}
const thS = { padding: '0.5rem 0.7rem', textAlign: 'left', fontWeight: 600, color: C.navy, fontSize: '0.68rem' };
const tdS = { padding: '0.5rem 0.7rem', color: 'var(--f-leise)' };
const miniBtn = { display: 'inline-flex', alignItems: 'center', gap: 4, background: 'var(--f-papier)', border: `1px solid ${C.border}`, borderRadius: 6, padding: '0.3rem 0.55rem', fontSize: '0.72rem', cursor: 'pointer', color: C.navy };
const crumbBtn = { background: 'none', border: 'none', color: C.accent, cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600, padding: 0 };
