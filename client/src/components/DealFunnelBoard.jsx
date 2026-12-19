import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../api/client';
import { Star, AlertTriangle, Mail, ShieldCheck, ShieldOff, Send, CheckSquare, Square, BellRing, Megaphone, FileText, Inbox, Trash2, FolderOpen } from 'lucide-react';
import ContactDrawer from './ContactDrawer';
import TemplateSendModal from './TemplateSendModal';
import AnspracheModal from './AnspracheModal';
import LeadIngestModal from './LeadIngestModal';

const C = { navy: 'var(--f-tinte)', accent: 'var(--f-primaer)', bg: 'var(--f-weich)', card: 'var(--f-papier)', border: 'var(--f-linie)', text: 'var(--f-tinte)', muted: 'var(--f-leise)' };
const SELECT = { width: '100%', padding: '0.5rem 0.6rem', border: `1px solid ${C.border}`, borderRadius: 8, fontSize: '0.82rem', outline: 'none', background: 'var(--f-papier)', boxSizing: 'border-box' };

const ROLE_LABEL = { buyer: 'Käufer', advisor: 'Berater', seller: 'Verkäufer', process: 'Prozessbeteiligter', bank: 'Bank', lawyer: 'Anwalt', target: 'Ziel', other: 'Sonstige' };
// v0.269: Herkunft eines Inbound-Leads (aus der Plattform) für die „Eingang"-Markierung
const INBOUND_LABEL = { nda: 'NDA', interest: 'Interesse', watchlist: 'beobachtet', mailing: 'Mailing', marketplace: 'Marktplatz', inbound: 'Eingang' };
// Käufertyp (v0.291): Kurzform + Farbe für die Kanban-Karte
const BUYER_TYPE = {
  strategic: { short: 'Strategisch', bg: 'var(--f-weich)', color: 'var(--f-primaer)' },
  financial: { short: 'Finanzinvestor', bg: 'var(--f-weich)', color: 'var(--f-primaer)' },
  business_angel: { short: 'Business Angel', bg: 'var(--f-weich)', color: 'var(--f-primaer)' },
  venture_capital: { short: 'Venture Capital', bg: 'var(--f-weich)', color: 'var(--f-primaer)' },
  family_office: { short: 'Family Office', bg: 'var(--f-weich)', color: 'var(--f-leise)' },
  successor: { short: 'Nachfolger', bg: 'var(--f-rot-hell)', color: 'var(--f-rot)' },
  private: { short: 'Privat', bg: 'var(--f-gut-hell)', color: 'var(--f-gut)' },
  advisor_mandate: { short: 'M&A-Suchmandat', bg: 'var(--f-warn-hell)', color: 'var(--f-warn)' },
};
// Kurzform der Herkunftsplattform: „Deutsche Unternehmerbörse (DUB.de)" → „DUB.de"
const sourceShort = (s) => { if (!s) return ''; const m = s.match(/\(([^)]+)\)/); return m ? m[1] : s; };
const STATUS_STYLE = {
  active: { label: 'aktiv', bg: 'var(--f-gut-hell)', color: 'var(--f-gut)' },
  open: { label: 'offen', bg: 'var(--f-weich)', color: 'var(--f-leise)' },
  dropped: { label: 'raus', bg: 'var(--f-rot-hell)', color: 'var(--f-rot)' },
  unclear: { label: 'unklar', bg: 'var(--f-warn-hell)', color: 'var(--f-warn)' },
};

export default function DealFunnelBoard({ show }) {
  const [deals, setDeals] = useState([]);
  const [stages, setStages] = useState([]);
  const [showArchive, setShowArchive] = useState(false);   // Mailings: Archiv statt aktueller Liste
  const [archivedCount, setArchivedCount] = useState(0);
  const [reconciling, setReconciling] = useState(false);
  const [reconcile, setReconcile] = useState(null);        // Ergebnis des Rechte-Abgleichs
  const [active, setActive] = useState(null);
  const [board, setBoard] = useState(null);
  const [drag, setDrag] = useState(null);
  const [overStage, setOverStage] = useState(null);
  const [hideDropped, setHideDropped] = useState(true);
  const [selected, setSelected] = useState([]);   // Kontakt-IDs für Sammel-Einladung
  const [inviting, setInviting] = useState(false);
  const [campaign, setCampaign] = useState(false);      // Massenmailing-Modal
  const [updateMail, setUpdateMail] = useState(false);  // Projekt-Update-Modal
  const [camps, setCamps] = useState([]);               // versendete Kampagnen
  const [openContact, setOpenContact] = useState(null); // Kontakt-360°-Ansicht
  const [tplSend, setTplSend] = useState(false);        // Prozess-Mailvorlage versenden
  const [leadIngest, setLeadIngest] = useState(false);  // Marktplatz-Anfrage einfügen
  const [campDetail, setCampDetail] = useState(null);   // { camp, recipients } für das Reaktions-Pop-up

  async function openCampaign(c) {
    try {
      const d = await api.get(`/crm/campaigns/${c.id}/recipients`);
      setCampDetail({ camp: c, recipients: d.recipients || [] });
    } catch (e) { show('Fehler: ' + e.message); }
  }
  // Kontakt direkt zum Mandat hinzufügen
  const [addContact, setAddContact] = useState('');
  const [addRole, setAddRole] = useState('buyer');
  const [addStage, setAddStage] = useState(0);

  // ── Kontakt suchen statt aus einer Liste wählen (v0.453) ────────────────
  //
  // Vorher ein Auswahlfeld über alle Kontakte. Zwei Probleme, und das zweite
  // ist das ernstere:
  //
  //   · Bei einigen hundert Einträgen findet man den richtigen nicht.
  //   · Die Liste war serverseitig auf 500 Kontakte begrenzt. Wer darüber
  //     hinaus suchte, sah den Kontakt schlicht nicht und musste annehmen,
  //     es gebe ihn nicht. Dieselbe stille Lücke wie bei der Freitextsuche,
  //     die in v0.445 behoben wurde.
  //
  // Deshalb wird jetzt auf dem Server gesucht, mit derselben wortweisen Suche:
  // „Bauer Daniel" findet dasselbe wie „Daniel Bauer".
  const [suche, setSuche] = useState('');
  const [treffer, setTreffer] = useState(null);
  const [sucheLaeuft, setSucheLaeuft] = useState(false);
  const [gewaehlt, setGewaehlt] = useState(null);

  useEffect(() => {
    const q = suche.trim();
    if (gewaehlt) return;
    if (q.length < 3) { setTreffer(null); return; }
    // Kurz warten, sonst eine Anfrage je Tastendruck.
    setSucheLaeuft(true);
    const uhr = setTimeout(() => {
      api.get(`/crm/contacts?q=${encodeURIComponent(q)}`)
        .then((d) => setTreffer(d || []))
        .catch(() => setTreffer([]))
        .finally(() => setSucheLaeuft(false));
    }, 250);
    return () => { clearTimeout(uhr); setSucheLaeuft(false); };
  }, [suche, gewaehlt]);


  // ── Kein Treffer, dann anlegen (v0.546) ───────────────────────────────────
  //
  // Anlass: Ein Mandant stand in Phalanx OS, aber nicht hier. Der Pool zieht
  // nur drei Schlagworte, und das ist richtig so, denn CapitalMatch braucht die
  // Zielgruppen der Ansprache und nicht den ganzen Bestand. Nur endete der Weg
  // damit an einem Satz: „Kein Treffer." Wer hier steht, will nicht in ein
  // anderes Werkzeug wechseln, sondern weiterarbeiten.
  //
  // Der Name aus dem Suchfeld wird uebernommen: Was man einmal getippt hat,
  // tippt man nicht noch einmal.
  const [neuOffen, setNeuOffen] = useState(false);
  const [neu, setNeu] = useState({ first_name: '', last_name: '', email: '', company_name: '' });
  const [neuBusy, setNeuBusy] = useState(false);

  function neuAnlegenOeffnen() {
    const teile = suche.trim().split(/\s+/).filter(Boolean);
    const nach = teile.length > 1 ? teile[teile.length - 1] : (teile[0] || '');
    const vor = teile.length > 1 ? teile.slice(0, -1).join(' ') : '';
    setNeu({ first_name: vor, last_name: nach, email: '', company_name: '' });
    setNeuOffen(true);
  }

  async function neuAnlegen() {
    if (!neu.last_name.trim()) { show('Ohne Nachnamen geht es nicht.'); return; }
    setNeuBusy(true);
    try {
      let id = null;
      try {
        const r = await api.post('/crm/contacts', {
          first_name: neu.first_name.trim() || null,
          last_name: neu.last_name.trim(),
          email: neu.email.trim() || null,
          company_name: neu.company_name.trim() || null,
        });
        id = r.id;
      } catch (e) {
        // Die E-Mail gibt es schon. Dann ist der Kontakt da und nur nicht
        // gefunden worden, etwa weil er anders geschrieben steht. Zwei
        // Eintraege fuer dieselbe Person waeren der schlechtere Ausgang.
        if (e.status === 409) {
          show('Diese E-Mail steht schon im Bestand. Bitte oben nach ihr suchen.');
          setNeuBusy(false); return;
        }
        throw e;
      }
      await api.post(`/crm/deals/${active}/parties`, {
        contact_id: Number(id), party_role: addRole, funnel_stage: Number(addStage),
      });
      setNeuOffen(false); setSuche(''); setTreffer(null); setGewaehlt(null); setAddContact('');
      await loadBoard();
      show('Kontakt angelegt und zum Mandat hinzugefügt.');
    } catch (e) { show('Fehler: ' + e.message); }
    setNeuBusy(false);
  }

  async function addParty() {
    if (!addContact || !active) return;
    try {
      await api.post(`/crm/deals/${active}/parties`, {
        contact_id: Number(addContact), party_role: addRole, funnel_stage: Number(addStage),
      });
      setAddContact(''); setGewaehlt(null); setSuche(''); setTreffer(null);
      await loadBoard();
      show('Kontakt zum Mandat hinzugefügt ✓');
    } catch (e) { show('Fehler: ' + e.message); }
  }

  // ── Passende Investoren vorschlagen (v0.463) ──────────────────────────
  //
  // Die Auswertung gab es seit v0.439 als Route, aber keinen Weg dorthin.
  // Verglichen werden die Suchkriterien der Kontakte mit dem Mandat; je
  // Treffer stehen die Gründe dabei, damit nachvollziehbar bleibt, warum
  // jemand vorgeschlagen wird. Ohne Gründe wäre es ein Orakel.
  const [passend, setPassend] = useState(null);
  const [passendLaeuft, setPassendLaeuft] = useState(false);

  async function suchePassende() {
    if (!active) return;
    setPassendLaeuft(true); setPassend(null);
    try { setPassend(await api.get(`/crm/investoren/passend/${active}`)); }
    catch (e) { setPassend({ fehler: e.message }); }
    setPassendLaeuft(false);
  }

  async function uebernehmen(kontaktId) {
    try {
      await api.post(`/crm/deals/${active}/parties`, {
        contact_id: Number(kontaktId), party_role: 'buyer', funnel_stage: 0,
      });
      await loadBoard();
      show('Zum Mandat hinzugefügt, Stufe 0 (Longlist zur Freigabe) ✓');
    } catch (e) { show('Fehler: ' + e.message); }
  }

  // Beim Wechsel des Mandats den alten Vorschlag verwerfen. Sonst stünden
  // dort Namen, die zu einem anderen Mandat ermittelt wurden.
  useEffect(() => { setPassend(null); }, [active]);

  useEffect(() => {
    api.get('/crm/deals').then(d => {
      setDeals(d.deals); setStages(d.stages);
      if (d.deals.length && !active) {
        const live = d.deals.find(x => !['closed', 'withdrawn'].includes(x.deal_status) && x.status !== 'draft');
        setActive((live || d.deals[0]).id);
      }
    }).catch(e => show('Fehler: ' + e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadBoard = useCallback(async () => {
    if (!active) return;
    try {
      setBoard(await api.get(`/crm/deals/${active}/parties`));
      const c = await api.get(`/crm/deals/${active}/campaigns${showArchive ? '?archived=1' : ''}`).catch(() => ({ campaigns: [] }));
      setCamps(c.campaigns || []);
      setArchivedCount(c.archived_count || 0);
    } catch (e) { show('Fehler: ' + e.message); }
  }, [active, show, showArchive]);
  useEffect(() => { loadBoard(); setSelected([]); }, [loadBoard]);

  async function toggleReminders(campId, on) {
    try { await api.put(`/crm/campaigns/${campId}`, { reminders_enabled: on }); await loadBoard(); }
    catch (e) { show('Fehler: ' + e.message); }
  }
  // Abgeschlossene Mailings ins Archiv legen oder zurückholen
  async function archiveCampaign(campId, archived) {
    try { await api.put(`/crm/campaigns/${campId}`, { archived }); await loadBoard(); }
    catch (e) { show('Fehler: ' + e.message); }
  }
  // Rechte-/Sichten-Abgleich: echte Freigaben mit der Funnel-Anzeige abgleichen
  async function runReconcile() {
    if (!active) return;
    setReconciling(true); setReconcile(null);
    try {
      const r = await api.post(`/crm/deals/${active}/reconcile`, {});
      setReconcile(r);
      show(`Abgeglichen: ${r.reconciled} Interessent(en)${r.issues.length ? `, ${r.issues.length} Hinweis(e)` : ', keine Auffälligkeiten'}`);
      await loadBoard();
    } catch (e) { show('Fehler: ' + e.message); }
    finally { setReconciling(false); }
  }

  // Ausgewählte Kontakte auf „nicht kontaktieren" setzen (Widerspruch). Sie werden
  // danach von jeder Ansprache und jedem Mailing ausgenommen, bleiben aber im CRM.
  async function bulkDoNotContact() {
    if (!selected.length) return;
    if (!window.confirm(`${selected.length} Kontakt(e) auf „nicht kontaktieren" setzen?\n\nSie werden künftig von jeder Ansprache und jedem Mailing ausgenommen. Die Kontakte bleiben im CRM erhalten.`)) return;
    let done = 0;
    for (const cid of selected) {
      try { await api.put(`/crm/contacts/${cid}`, { consent_status: 'opt_out', contact_status: 'do_not_contact' }); done += 1; }
      catch { /* einzelne Fehler überspringen */ }
    }
    setSelected([]);
    show(`${done} Kontakt(e) auf „nicht kontaktieren" gesetzt`);
    await loadBoard();
  }

  // Papierkorb: Beteiligung am Mandat entfernen (der Kontakt selbst bleibt im CRM)
  async function removeParty(p) {
    const name = [p.first_name, p.last_name].filter(Boolean).join(' ') || 'Diesen Eintrag';
    if (!window.confirm(`${name} aus diesem Mandat entfernen?\n\nDer Kontakt bleibt im CRM erhalten, nur die Zuordnung zum Mandat wird gelöscht.`)) return;
    try { await api.delete(`/crm/parties/${p.id}`); show('Aus dem Mandat entfernt'); await loadBoard(); }
    catch (e) { show('Fehler: ' + e.message); }
  }
  // Rolle eines Beteiligten direkt an der Karte ändern
  async function setPartyRole(partyId, role) {
    try { await api.put(`/crm/parties/${partyId}`, { party_role: role }); await loadBoard(); }
    catch (e) { show('Fehler: ' + e.message); }
  }

  const partyById = (id) => (board?.parties || []).find(p => p.id === id);
  const [moveAsk, setMoveAsk] = useState(null);   // Bestätigung beim Verschieben

  // Drop auf eine Käufer-Spalte: fragt zur Sicherheit nach (verschiebt NICHT sofort,
  // und schickt von sich aus keine Mail). Keine Änderung, wenn Stufe und Rolle gleich.
  function dropOnStage(stage) {
    const p = partyById(drag);
    if (!p) return;
    const isBuyer = (p.party_role || 'buyer') === 'buyer';
    if (isBuyer && p.funnel_stage === stage) return;   // nichts zu tun
    const label = (stages.find(s => s.key === stage) || {}).label || `Stufe ${stage}`;
    setMoveAsk({ party: p, toStage: stage, toLabel: label, wasParticipant: !isBuyer });
  }

  async function applyMove(sendMail) {
    if (!moveAsk) return;
    const { party, toStage } = moveAsk;
    const patch = { funnel_stage: toStage };
    if ((party.party_role || 'buyer') !== 'buyer') patch.party_role = 'buyer';
    try {
      await api.put(`/crm/parties/${party.id}`, patch);
      setMoveAsk(null);
      await loadBoard();
      if (sendMail) { setSelected([party.contact_id]); setTplSend(true); }
    } catch (e) { show('Fehler: ' + e.message); }
  }

  // Drop auf die Beteiligten-Zone: aus einem Käufer wird ein Prozessbeteiligter
  // (aus dem Käufer-Funnel heraus). Bereits Beteiligte bleiben, wie sie sind.
  async function dropOnInvolved() {
    const p = partyById(drag);
    if (!p) return;
    if ((p.party_role || 'buyer') === 'buyer') {
      try { await api.put(`/crm/parties/${p.id}`, { party_role: 'process' }); await loadBoard(); show('In „Beteiligte" verschoben (Prozessbeteiligter). Rolle im Kontakt änderbar.'); }
      catch (e) { show('Fehler: ' + e.message); }
    }
  }

  async function moveTo(partyId, stage) {
    try { await api.put(`/crm/parties/${partyId}`, { funnel_stage: stage }); await loadBoard(); }
    catch (e) { show('Fehler: ' + e.message); }
  }
  // ── Ein Ausstieg bekommt einen Grund (v0.553) ─────────────────────────────
  //
  // Die Frage „warum hat der eigentlich abgesagt?" kommt im Gespräch mit dem
  // Verkäufer, und sie kommt Monate später. Gefragt wird deshalb jetzt, wo man
  // es noch weiss, und nicht später, wo man raten müsste.
  async function setStatus(partyId, status) {
    let absage_grund;
    if (status === 'dropped') {
      const p = (board?.parties || []).find((x) => x.id === partyId);
      const name = p ? `${p.first_name || ''} ${p.last_name || ''}`.trim() : 'dieser Interessent';
      absage_grund = window.prompt(
        `Warum ist ${name} ausgestiegen?\n\n`
        + 'Ein Stichwort genügt: Preis, Branche passt nicht, Zeitpunkt, keine Rückmeldung, '
        + 'eigene Übernahme, Finanzierung.');
      if (absage_grund === null) return;                 // abgebrochen
      if (absage_grund.trim().length < 5) { show('Bitte einen Grund angeben, mindestens fünf Zeichen.'); return; }
    }
    try { await api.put(`/crm/parties/${partyId}`, { party_status: status, absage_grund }); await loadBoard(); }
    catch (e) { show('Fehler: ' + e.message); }
  }

  async function inviteSelected() {
    if (!selected.length) return;
    if (!window.confirm(
      `${selected.length} Kontakt(e) zu CapitalMatch einladen?\n\n` +
      `Es geht eine E-Mail mit Einwilligungs-Anfrage raus (Double-Opt-in). ` +
      `Ein Konto wird erst angelegt, wenn der Empfänger aktiv zustimmt. ` +
      `Kontakte mit Widerspruch werden automatisch übersprungen.`)) return;
    setInviting(true);
    try {
      const r = await api.post('/crm/invite/bulk', { contact_ids: selected });
      show(`Einladungen: ${r.sent} versendet · ${r.already} liefen bereits · ${r.blocked} übersprungen (Widerspruch/keine E-Mail)`);
      setSelected([]); await loadBoard();
    } catch (e) { show('Fehler: ' + e.message); }
    finally { setInviting(false); }
  }

  const toggle = (contactId) => setSelected(s => s.includes(contactId) ? s.filter(x => x !== contactId) : [...s, contactId]);

  async function inviteSeller(contactId) {
    try {
      const r = await api.post(`/crm/deals/${active}/invite-seller`, { contact_id: contactId });
      show(r.sent ? 'Einladung an den Verkäufer versendet.' : `Nicht versendet: ${r.reason || 'unbekannt'}`);
      await loadBoard();
    } catch (e) { show('Fehler: ' + e.message); }
  }

  const allParties = (board?.parties || []).filter(p => hideDropped ? p.party_status !== 'dropped' : true);

  // v0.553: Die Ausgestiegenen stehen unten quer, nicht in den Spalten. Ein
  // Ausstieg ist keine Stufe, sondern ein Ende, und als zehnte Spalte würde
  // er den Blick auf den laufenden Prozess verstellen.
  const ausgestiegene = (board?.parties || [])
    .filter((p) => p.party_status === 'dropped' && (p.party_role || 'buyer') === 'buyer')
    .sort((a, b) => new Date(b.absage_am || 0) - new Date(a.absage_am || 0));

  async function grundNachtragen(p) {
    const name = `${p.first_name || ''} ${p.last_name || ''}`.trim() || 'diesem Interessenten';
    const grund = window.prompt(`Warum ist ${name} damals ausgestiegen?`);
    if (grund === null) return;
    if (grund.trim().length < 5) { show('Bitte einen Grund angeben, mindestens fünf Zeichen.'); return; }
    try { await api.put(`/crm/parties/${p.id}`, { absage_grund: grund.trim() }); await loadBoard(); }
    catch (e) { show('Fehler: ' + e.message); }
  }
  const deal = deals.find(d => d.id === active);

  // v0.280: Nur Käufer gehören in den Kauf-Funnel. Verkäufer/Mandant und weitere
  // Beteiligte (Berater, Bank, Anwalt) werden getrennt darüber gezeigt.
  const parties = allParties.filter(p => (p.party_role || 'buyer') === 'buyer');
  const involved = (board?.parties || []).filter(p => (p.party_role || 'buyer') !== 'buyer');

  // v0.269: „Eingang" ganz vorne. Dorthin kommen frische Inbound-Leads (Beobachter,
  // Favoriten), die noch nicht aktiv bearbeitet wurden (Stufe 0). NDA-/Interesse-Leads
  // haben eine höhere Stufe und stehen in ihrer regulären Spalte.
  const inboxCards = parties.filter(p => p.source === 'inbound' && (p.funnel_stage || 0) === 0);
  const inboxIds = new Set(inboxCards.map(p => p.id));
  const lanes = inboxCards.length ? [{ key: 'inbox', label: 'Eingang', inbox: true }, ...stages] : stages;
  const cardsForLane = (lane) => lane.inbox
    ? inboxCards
    : parties.filter(p => p.funnel_stage === lane.key && !inboxIds.has(p.id));
  // Käufer-bezogene Kennzahlen (statt der serverseitigen Gesamtzahlen inkl. Verkäufer)
  const buyerReached = {};
  stages.forEach(s => { buyerReached[s.key] = parties.filter(p => p.funnel_stage >= s.key).length; });

  // „Alle auswählen": Kontakte mit Widerspruch werden gar nicht erst angehakt.
  const selectable = parties.filter(p => p.contact_id
    && p.consent_status !== 'opt_out' && p.contact_status !== 'do_not_contact').map(p => p.contact_id);
  const allSelected = selectable.length > 0 && selectable.every(id => selected.includes(id));
  const toggleAll = () => setSelected(allSelected ? [] : selectable);
  // Auswahl über eine konkrete Kontaktliste (funktioniert für Stufen und „Eingang")
  const toggleIds = (ids) => {
    if (!ids.length) return;
    const on = ids.every(id => selected.includes(id));
    setSelected(s => on ? s.filter(x => !ids.includes(x)) : [...new Set([...s, ...ids])]);
  };

  return (
    <div>
      {/* Mandats-Auswahl: laufende Mandate als Reiter, abgeschlossene und Entwürfe im Klappmenü */}
      {(() => {
        const isArchived = (d) => ['closed', 'withdrawn'].includes(d.deal_status) || d.status === 'archived';
        const live = deals.filter(d => !isArchived(d) && d.status !== 'draft');
        const rest = deals.filter(d => isArchived(d) || d.status === 'draft');
        const activeIsRest = rest.some(d => d.id === active);
        return (
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center', marginBottom: '1rem' }}>
            {live.map(d => (
              <button key={d.id} onClick={() => setActive(d.id)} style={{
                border: `1.5px solid ${active === d.id ? C.navy : C.border}`,
                background: active === d.id ? C.navy : 'var(--f-papier)', color: active === d.id ? 'var(--f-papier)' : C.text,
                borderRadius: 8, padding: '0.45rem 0.9rem', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer',
              }}>
                {d.codename}
                <span style={{ opacity: 0.7, fontWeight: 500, marginLeft: 6 }}>{d.parties}</span>
              </button>
            ))}
            {!!rest.length && (
              <select
                value={activeIsRest ? active : ''}
                onChange={e => e.target.value && setActive(Number(e.target.value))}
                title="Abgeschlossene Mandate und Entwürfe"
                style={{
                  ...SELECT, width: 'auto', minWidth: 230,
                  border: `1.5px solid ${activeIsRest ? C.navy : C.border}`,
                  background: activeIsRest ? C.navy : 'var(--f-papier)',
                  color: activeIsRest ? 'var(--f-papier)' : C.muted,
                  fontWeight: 700,
                }}>
                <option value="">Archiv & Entwürfe ({rest.length})</option>
                {rest.map(d => (
                  <option key={d.id} value={d.id} style={{ color: C.text, background: 'var(--f-papier)' }}>
                    {d.codename} · {d.parties}
                    {['closed', 'withdrawn'].includes(d.deal_status) ? ' (abgeschlossen)' : d.status === 'draft' ? ' (Entwurf)' : ''}
                  </option>
                ))}
              </select>
            )}
          </div>
        );
      })()}

      {/* Kontakt direkt zum Mandat hinzufügen */}
      {active && (
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1.2fr 1.2fr auto', gap: '0.4rem', background: C.bg, border: `1px solid ${C.border}`, borderRadius: 10, padding: '0.7rem', marginBottom: '0.8rem' }}>
          <div style={{ position: 'relative' }}>
            <input
              value={gewaehlt ? `${[gewaehlt.first_name, gewaehlt.last_name].filter(Boolean).join(' ')}${gewaehlt.companies ? `, ${gewaehlt.companies}` : ''}` : suche}
              onChange={(e) => { setGewaehlt(null); setAddContact(''); setSuche(e.target.value); }}
              placeholder="Kontakt suchen, ab drei Zeichen…"
              style={{ ...SELECT, width: '100%', boxSizing: 'border-box' }} />
            {gewaehlt && (
              <button onClick={() => { setGewaehlt(null); setAddContact(''); setSuche(''); }}
                title="Auswahl aufheben"
                style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: C.muted, cursor: 'pointer', fontSize: '1rem', lineHeight: 1 }}>×</button>
            )}
            {!gewaehlt && suche.trim().length > 0 && suche.trim().length < 3 && (
              <div style={{ position: 'absolute', zIndex: 20, left: 0, right: 0, background: 'var(--f-papier)', border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.5rem 0.7rem', fontSize: '0.78rem', color: C.muted, marginTop: 2 }}>
                Noch {3 - suche.trim().length} Zeichen.
              </div>
            )}
            {!gewaehlt && treffer && (
              <div style={{ position: 'absolute', zIndex: 20, left: 0, right: 0, background: 'var(--f-papier)', border: `1px solid ${C.border}`, borderRadius: 8, marginTop: 2, maxHeight: 280, overflowY: 'auto', boxShadow: '0 6px 20px rgba(15,23,42,0.12)' }}>
                {sucheLaeuft && <div style={{ padding: '0.5rem 0.7rem', fontSize: '0.78rem', color: C.muted }}>Wird gesucht…</div>}
                {!sucheLaeuft && treffer.length === 0 && (
                  <div style={{ padding: '0.5rem 0.7rem', fontSize: '0.78rem', color: C.muted }}>
                    Kein Treffer. Die Suche geht über Vorname, Nachname, E-Mail, Telefon und Ort, in beliebiger Reihenfolge.
                    <div style={{ marginTop: '0.5rem' }}>
                      <button onClick={neuAnlegenOeffnen}
                        style={{ background: C.navy, color: 'var(--f-papier)', border: 'none', borderRadius: 7, padding: '0.35rem 0.8rem', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}>
                        „{suche.trim()}" als Kontakt anlegen
                      </button>
                    </div>
                  </div>
                )}
                {treffer.slice(0, 25).map((k) => {
                  const schonDabei = (board?.parties || []).some((p) => p.contact_id === k.id);
                  return (
                    <button key={k.id} disabled={schonDabei}
                      onClick={() => { setGewaehlt(k); setAddContact(String(k.id)); setTreffer(null); }}
                      style={{ display: 'block', width: '100%', textAlign: 'left', background: 'none', border: 'none',
                        borderBottom: `1px solid ${C.border}`, padding: '0.45rem 0.7rem',
                        cursor: schonDabei ? 'default' : 'pointer', opacity: schonDabei ? 0.5 : 1 }}>
                      <span style={{ fontSize: '0.84rem', fontWeight: 600, color: C.navy }}>
                        {[k.first_name, k.last_name].filter(Boolean).join(' ') || k.email}
                        {schonDabei && <span style={{ fontWeight: 400, color: C.muted }}> · schon im Mandat</span>}
                      </span>
                      <span style={{ display: 'block', fontSize: '0.72rem', color: C.muted }}>
                        {[k.companies, k.email].filter(Boolean).join(' · ')}
                      </span>
                    </button>
                  );
                })}
                {treffer.length > 25 && (
                  <div style={{ padding: '0.45rem 0.7rem', fontSize: '0.74rem', color: C.muted }}>
                    {treffer.length - 25} weitere. Bitte genauer eingrenzen.
                  </div>
                )}
              </div>
            )}
          </div>
          <select value={addRole} onChange={e => setAddRole(e.target.value)} style={SELECT}>
            {Object.entries(ROLE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <select value={addStage} onChange={e => setAddStage(e.target.value)} style={SELECT}>
            {stages.map(s => <option key={s.key} value={s.key}>{s.key}: {s.label}</option>)}
          </select>
          <button onClick={addParty} disabled={!addContact} style={{
            background: addContact ? C.navy : 'var(--f-linie-stark)', color: 'var(--f-papier)', border: 'none', borderRadius: 8,
            padding: '0 1rem', fontWeight: 700, fontSize: '0.82rem', cursor: addContact ? 'pointer' : 'default', whiteSpace: 'nowrap',
          }}>+ Hinzufügen</button>
        </div>
      )}

      {/* Passende Investoren zum Mandat (v0.463) */}
      {active && (
        <div style={{ border: `1px solid ${C.border}`, borderRadius: 10, padding: '0.7rem', marginBottom: '0.8rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.68rem', fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.03em' }}>
              Passende Investoren
            </span>
            <button onClick={suchePassende} disabled={passendLaeuft}
              style={{ background: C.navy, color: 'var(--f-papier)', border: 'none', borderRadius: 7, padding: '0.35rem 0.8rem', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}>
              {passendLaeuft ? 'Wird geprüft…' : 'Suchkriterien abgleichen'}
            </button>
          </div>
          <div style={{ fontSize: '0.72rem', color: C.muted, marginTop: 4, lineHeight: 1.5 }}>
            Vergleicht die hinterlegten Suchkriterien der Kontakte mit diesem Mandat. Es wird nichts
            versendet; Übernommene landen auf Stufe 0 und warten auf Ihre Freigabe.
          </div>

          {passend && passend.fehler && (
            <div style={{ marginTop: '0.6rem', fontSize: '0.78rem', color: 'var(--f-rot)' }}>{passend.fehler}</div>
          )}
          {passend && !passend.fehler && (
            <div style={{ marginTop: '0.6rem' }}>
              <div style={{ fontSize: '0.74rem', color: C.muted, marginBottom: '0.3rem' }}>
                {passend.treffer.length} von {passend.gepruefte} Kontakten mit Suchkriterien passen.
                {passend.gepruefte === 0 && ' Es sind noch keine Suchkriterien gepflegt, deshalb gibt es nichts zu vergleichen.'}
              </div>
              <div style={{ maxHeight: 300, overflowY: 'auto' }}>
                {passend.treffer.map((k) => {
                  const schonDabei = (board?.parties || []).some((p) => p.contact_id === k.id);
                  return (
                    <div key={k.id} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', justifyContent: 'space-between', borderTop: `1px solid ${C.border}`, padding: '0.4rem 0' }}>
                      <span style={{ minWidth: 0 }}>
                        <span style={{ fontSize: '0.84rem', fontWeight: 600, color: C.navy }}>
                          {[k.first_name, k.last_name].filter(Boolean).join(' ') || k.email}
                        </span>
                        {/* Der Einwilligungsstand gehört hierher und nicht in
                            die Fussnote: Wer nicht angeschrieben werden darf,
                            soll nicht erst nach dem Übernehmen auffallen. */}
                        {k.consent_status !== 'opt_in' && (
                          <span style={{ marginLeft: 6, fontSize: '0.68rem', fontWeight: 700, color: 'var(--f-warn)', background: 'var(--f-warn-hell)', border: '1px solid var(--f-linie-stark)', borderRadius: 20, padding: '1px 7px' }}>
                            keine Einwilligung
                          </span>
                        )}
                        <span style={{ display: 'block', fontSize: '0.72rem', color: C.muted, marginTop: 2, overflowWrap: 'anywhere' }}>
                          {k.gruende.join(' · ')}
                        </span>
                      </span>
                      <button onClick={() => uebernehmen(k.id)} disabled={schonDabei}
                        style={{ flexShrink: 0, background: 'var(--f-papier)', color: schonDabei ? C.muted : C.navy, border: `1px solid ${C.border}`, borderRadius: 7, padding: '0.3rem 0.7rem', fontSize: '0.75rem', fontWeight: 700, cursor: schonDabei ? 'default' : 'pointer' }}>
                        {schonDabei ? 'schon dabei' : 'Auf die Longlist'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem', marginBottom: '0.8rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.9rem', flexWrap: 'wrap' }}>
          <button onClick={toggleAll} disabled={!selectable.length} style={{
            display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--f-papier)', color: C.navy,
            border: `1.5px solid ${C.border}`, borderRadius: 8, padding: '0.42rem 0.8rem',
            fontSize: '0.8rem', fontWeight: 700, cursor: selectable.length ? 'pointer' : 'default',
          }}>
            {allSelected ? <CheckSquare size={14} /> : <Square size={14} />}
            {allSelected ? 'Auswahl aufheben' : `Alle auswählen (${selectable.length})`}
          </button>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8rem', color: C.muted, cursor: 'pointer' }}>
            <input type="checkbox" checked={hideDropped} onChange={e => setHideDropped(e.target.checked)} />
            Ausgestiegene ausblenden
          </label>
        </div>

        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          {/* ── Der Datenraum ist einen Klick entfernt (v0.559) ──────────────
              Der Funnel und der Datenraum sind dieselbe Arbeit an derselben
              Transaktion: Wer sieht, dass jemand auf Stufe 4 steht, will als
              Nächstes wissen, was dort liegt. Bisher führte der Weg über das
              Mandat und zwei weitere Klicks. Der Knopf steht deshalb oben bei
              den anderen Handlungen, nicht unten bei den Kleinigkeiten. */}
          {active && (
            <a href={`/mandat/${active}/safe`} title="Datenraum dieses Mandats öffnen" style={{
              display: 'inline-flex', alignItems: 'center', gap: 6, background: C.navy, color: 'var(--f-papier)',
              border: 'none', borderRadius: 8, padding: '0.5rem 0.9rem',
              fontSize: '0.82rem', fontWeight: 700, textDecoration: 'none',
            }}>
              <FolderOpen size={14} /> Datenraum
            </a>
          )}
          <button onClick={() => setLeadIngest(true)} title="Kaufanfrage aus einem Marktplatz (DUB.de u. a.) einfügen" style={{
            display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--f-papier)', color: C.navy,
            border: `1.5px solid ${C.border}`, borderRadius: 8, padding: '0.5rem 0.9rem',
            fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer',
          }}>
            <Inbox size={14} /> Anfrage einfügen
          </button>
          {active && (
            <button onClick={() => setUpdateMail(true)} style={{
              display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--f-papier)', color: C.navy,
              border: `1.5px solid ${C.border}`, borderRadius: 8, padding: '0.5rem 0.9rem',
              fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer',
            }}>
              <BellRing size={14} /> Prozess-Update
            </button>
          )}
          {active && (
            <button onClick={runReconcile} disabled={reconciling} title="Alle Beteiligten mit ihrer echten Freigabe abgleichen (Datenraum-Zugang, Rechte, Sichten)" style={{
              display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--f-papier)', color: C.navy,
              border: `1.5px solid ${C.border}`, borderRadius: 8, padding: '0.5rem 0.9rem',
              fontSize: '0.82rem', fontWeight: 700, cursor: reconciling ? 'default' : 'pointer',
            }}>
              <ShieldCheck size={14} /> {reconciling ? 'Wird abgeglichen…' : 'Rechte abgleichen'}
            </button>
          )}
          {selected.length > 0 && (
            <>
              <button onClick={() => setTplSend(true)} style={{
                display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--f-papier)', color: C.navy,
                border: `1.5px solid ${C.border}`, borderRadius: 8, padding: '0.5rem 0.9rem',
                fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer',
              }}>
                <FileText size={14} /> Prozess-Mail ({selected.length})
              </button>
              <button onClick={inviteSelected} disabled={inviting} style={{
                display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--f-papier)', color: C.navy,
                border: `1.5px solid ${C.border}`, borderRadius: 8, padding: '0.5rem 0.9rem',
                fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer',
              }}>
                <Mail size={14} /> {inviting ? 'Wird versendet…' : 'Nur Einwilligung anfragen'}
              </button>
              <button onClick={() => setCampaign(true)} style={{
                display: 'inline-flex', alignItems: 'center', gap: 6, background: C.navy, color: 'var(--f-papier)', border: 'none',
                borderRadius: 8, padding: '0.5rem 1rem', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer',
              }}>
                <Megaphone size={14} /> {selected.length} anschreiben (Mandats-Mailing)
              </button>
              <button onClick={bulkDoNotContact} title={'Ausgewählte Kontakte auf „nicht kontaktieren" setzen (Widerspruch)'} style={{
                display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--f-papier)', color: 'var(--f-rot)',
                border: '1.5px solid var(--f-linie-stark)', borderRadius: 8, padding: '0.5rem 0.9rem', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer',
              }}>
                <ShieldOff size={14} /> Nicht kontaktieren
              </button>
            </>
          )}
        </div>
      </div>

      {/* Ergebnis Rechte-Abgleich */}
      {reconcile && (
        <div style={{ background: reconcile.issues.length ? 'var(--f-warn-hell)' : 'var(--f-gut-hell)', border: `1px solid ${reconcile.issues.length ? 'var(--f-linie-stark)' : 'var(--f-linie-stark)'}`, borderRadius: 10, padding: '0.7rem 0.9rem', marginBottom: '0.9rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ fontSize: '0.78rem', fontWeight: 800, color: reconcile.issues.length ? 'var(--f-warn)' : 'var(--f-gut)' }}>
              {reconcile.issues.length
                ? `Rechte-Abgleich: ${reconcile.issues.length} Hinweis(e) bei ${reconcile.reconciled} Beteiligten`
                : `Rechte-Abgleich: alle ${reconcile.reconciled} Beteiligten stimmig`}
            </div>
            <button onClick={() => setReconcile(null)} style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer', fontSize: '0.72rem' }}>schließen</button>
          </div>
          {reconcile.issues.length > 0 && (
            <ul style={{ margin: '0.5rem 0 0', paddingLeft: '1.1rem', fontSize: '0.75rem', color: 'var(--f-warn)' }}>
              {reconcile.issues.map((it, i) => (
                <li key={i} style={{ marginBottom: 2 }}><strong>{it.name || it.email}</strong>{it.email && it.name ? ` (${it.email})` : ''}: {it.detail}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Kampagnen des Mandats: Reaktionen und Reminder-Automatik */}
      {(!!camps.length || archivedCount > 0) && (
        <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: '0.7rem 0.9rem', marginBottom: '0.9rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: '0.5rem', flexWrap: 'wrap' }}>
            <div style={{ fontSize: '0.72rem', fontWeight: 800, color: C.navy }}>
              {showArchive ? 'Archivierte Mailings' : 'Versendete Mailings'}
              <span style={{ fontWeight: 400, color: C.muted }}> · die fünf aktuellsten</span>
            </div>
            <button onClick={() => setShowArchive(v => !v)}
              style={{ fontSize: '0.7rem', fontWeight: 700, color: C.accent, background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline' }}>
              {showArchive ? 'Zurück zu aktuellen Mailings' : `Archiv ansehen (${archivedCount})`}
            </button>
          </div>
          {!camps.length && (
            <div style={{ fontSize: '0.75rem', color: C.muted, padding: '0.3rem 0' }}>
              {showArchive ? 'Das Archiv ist leer.' : 'Keine aktuellen Mailings.'}
            </div>
          )}
          {camps.slice(0, 5).map(c => (
            <div key={c.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', padding: '0.35rem 0', borderTop: '1px solid var(--f-weich)' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: C.text }}>
                  {c.name} <span style={{ fontWeight: 500, color: C.muted }}>· {c.purpose === 'update' ? 'Prozess-Update' : 'Ansprache'}</span>
                </div>
                <div style={{ fontSize: '0.68rem', color: C.muted }}>
                  {new Date(c.sent_at || c.created_at).toLocaleDateString('de-DE')} · {c.recipients} Empfänger ·{' '}
                  <button onClick={() => openCampaign(c)} title="Wer hat reagiert? Empfänger anzeigen"
                    style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--f-gut)', fontWeight: 700, textDecoration: 'underline' }}>
                    {c.responded} Reaktion(en)
                  </button>
                  {c.reminded > 0 && <> · {c.reminded} erinnert</>}
                  {c.no_response > 0 && <> · {c.no_response} ohne Rückmeldung</>}
                  {c.skipped > 0 && <> · {c.skipped} gesperrt</>}
                  {' · '}<button onClick={() => openCampaign(c)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: C.accent, fontWeight: 600 }}>Empfänger</button>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                {c.purpose !== 'update' && !showArchive && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.7rem', color: C.muted, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                    <input type="checkbox" checked={!!c.reminders_enabled} onChange={e => toggleReminders(c.id, e.target.checked)} />
                    Reminder Tag 7 / 21
                  </label>
                )}
                <button onClick={() => archiveCampaign(c.id, !showArchive)}
                  title={showArchive ? 'Zurück in die aktive Liste holen' : 'Mailing abschließen und ins Archiv legen'}
                  style={{ fontSize: '0.68rem', fontWeight: 700, color: showArchive ? 'var(--f-gut)' : C.muted, background: 'none', border: `1px solid ${C.border}`, borderRadius: 6, padding: '0.2rem 0.5rem', cursor: 'pointer', whiteSpace: 'nowrap' }}>
                  {showArchive ? 'Zurückholen' : 'Abschließen'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {deal && board && (involved.length > 0 || drag) && (
        <div
          onDragOver={(e) => { e.preventDefault(); setOverStage('involved'); }}
          onDragLeave={() => setOverStage(null)}
          onDrop={() => { if (drag) dropOnInvolved(); setDrag(null); setOverStage(null); }}
          style={{ background: overStage === 'involved' ? 'var(--f-weich)' : 'var(--f-weich)', border: `1px ${overStage === 'involved' ? 'dashed' : 'solid'} ${overStage === 'involved' ? 'var(--f-primaer)' : 'var(--f-linie-stark)'}`, borderRadius: 10, padding: '0.6rem 0.9rem', marginBottom: '0.9rem' }}>
          <div style={{ fontSize: '0.72rem', fontWeight: 800, color: 'var(--f-primaer)', marginBottom: '0.4rem' }}>Mandant &amp; Beteiligte <span style={{ fontWeight: 400, color: C.muted }}>· nicht Teil des Käufer-Funnels · Karten hierher ziehen</span></div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            {!involved.length && <div style={{ fontSize: '0.72rem', color: 'var(--f-primaer)', padding: '0.3rem 0' }}>Karte hierher ziehen, um sie als Beteiligten zu führen.</div>}
            {involved.map(p => {
              const registered = p.invite_status === 'registered';
              const invited = ['invited', 'opened', 'consented'].includes(p.invite_status);
              return (
                <div key={p.id} draggable onDragStart={() => setDrag(p.id)} onDragEnd={() => { setDrag(null); setOverStage(null); }}
                  style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--f-papier)', border: '1px solid var(--f-linie-stark)', borderRadius: 8, padding: '0.4rem 0.6rem', cursor: 'grab' }}>
                  <select value={p.party_role} onChange={e => setPartyRole(p.id, e.target.value)} onClick={e => e.stopPropagation()}
                    title="Rolle im Mandat ändern"
                    style={{ fontSize: '0.6rem', fontWeight: 800, color: 'var(--f-primaer)', background: 'var(--f-weich)', border: 'none', borderRadius: 8, padding: '0.1rem 0.3rem', cursor: 'pointer' }}>
                    {Object.entries(ROLE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                  <button onClick={() => setOpenContact(p.contact_id)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontWeight: 700, fontSize: '0.8rem', color: C.accent }}>
                    {[p.first_name, p.last_name].filter(Boolean).join(' ')}
                  </button>
                  {p.company_name && <span style={{ fontSize: '0.72rem', color: C.muted }}>· {p.company_name}</span>}
                  {p.party_role === 'seller' && (
                    registered
                      ? <span style={{ fontSize: '0.66rem', color: 'var(--f-gut)', fontWeight: 700 }}>✓ registriert</span>
                      : <button onClick={() => inviteSeller(p.contact_id)} disabled={!p.email} title={p.email ? 'Verkäufer zur Plattform einladen (sieht den Prozessstand)' : 'Keine E-Mail hinterlegt'}
                          style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--f-papier)', background: p.email ? 'var(--f-primaer)' : 'var(--f-linie-stark)', border: 'none', borderRadius: 6, padding: '0.2rem 0.55rem', cursor: p.email ? 'pointer' : 'default' }}>
                          {invited ? 'Erneut einladen' : 'Einladen'}
                        </button>
                  )}
                  <button onClick={() => removeParty(p)} title="Aus dem Mandat entfernen"
                    style={{ background: 'none', border: 'none', padding: 0, marginLeft: 2, cursor: 'pointer', color: 'var(--f-rot)', fontWeight: 800, fontSize: '0.8rem', lineHeight: 1 }}>×</button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Papierkorb: Karten hierher ziehen, um sie aus dem Mandat zu nehmen */}
      {deal && board && drag && (
        <div
          onDragOver={(e) => { e.preventDefault(); setOverStage('trash'); }}
          onDragLeave={() => setOverStage(null)}
          onDrop={() => { const p = partyById(drag); setDrag(null); setOverStage(null); if (p) removeParty(p); }}
          style={{
            background: overStage === 'trash' ? 'var(--f-rot-hell)' : 'var(--f-rot-hell)',
            border: `1px ${overStage === 'trash' ? 'dashed' : 'solid'} ${overStage === 'trash' ? 'var(--f-rot)' : 'var(--f-linie-stark)'}`,
            borderRadius: 10, padding: '0.6rem 0.9rem', marginBottom: '0.9rem',
            display: 'flex', alignItems: 'center', gap: 8,
          }}>
          <Trash2 size={15} color="var(--f-rot)" />
          <span style={{ fontSize: '0.75rem', fontWeight: 800, color: 'var(--f-rot)' }}>Papierkorb</span>
          <span style={{ fontSize: '0.72rem', color: 'var(--f-rot)' }}>
            Karte hierher ziehen, um sie aus diesem Mandat zu nehmen. Der Kontakt bleibt im CRM erhalten.
          </span>
        </div>
      )}

      {deal && board && (
        <>
          {/* Funnel-Kennzahlen: die ganze Prozesskette in EINER Zeile, auf schmalen
              Bildschirmen waagerecht scrollbar statt umgebrochen. */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${stages.length || 1}, minmax(78px, 1fr))`,
            gap: '0.35rem', marginBottom: '1rem', overflowX: 'auto', paddingBottom: '0.2rem',
          }}>
            {stages.map(s => {
              const reached = buyerReached[s.key] || 0;
              const prev = s.key > 0 ? (buyerReached[s.key - 1] || 0) : null;
              const conv = prev ? Math.round((reached / Math.max(prev, 1)) * 100) : null;
              return (
                <div key={s.key} title={s.label}
                  style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.45rem 0.3rem', textAlign: 'center', minWidth: 0 }}>
                  <div style={{ fontSize: '1rem', fontWeight: 800, color: reached > 0 ? C.accent : C.muted, lineHeight: 1.2 }}>{reached}</div>
                  <div style={{ fontSize: '0.58rem', color: C.muted, fontWeight: 600, lineHeight: 1.25, hyphens: 'auto', overflowWrap: 'anywhere' }}>{s.label}</div>
                  {conv !== null && <div style={{ fontSize: '0.58rem', color: conv >= 50 ? 'var(--f-gut)' : conv >= 25 ? 'var(--f-warn)' : 'var(--f-rot)', fontWeight: 700 }}>{conv}%</div>}
                </div>
              );
            })}
          </div>

          {/* Kanban */}
          <div style={{ display: 'flex', gap: '0.6rem', overflowX: 'auto', paddingBottom: '0.5rem' }}>
            {lanes.map(s => {
              const cards = cardsForLane(s);
              const dropStage = s.inbox ? 0 : s.key;   // Drop in „Eingang" = Stufe 0
              return (
                <div
                  key={s.key}
                  onDragOver={(e) => { e.preventDefault(); setOverStage(s.key); }}
                  onDragLeave={() => setOverStage(null)}
                  onDrop={() => { if (drag) dropOnStage(dropStage); setDrag(null); setOverStage(null); }}
                  style={{
                    minWidth: 210, flex: '1 0 210px', background: overStage === s.key ? 'var(--f-weich)' : (s.inbox ? 'var(--f-warn-hell)' : C.bg),
                    border: `1px solid ${overStage === s.key ? C.accent : (s.inbox ? 'var(--f-linie-stark)' : C.border)}`, borderRadius: 10, padding: '0.6rem',
                  }}>
                  {(() => {
                    const colIds = cards.filter(p => selectable.includes(p.contact_id)).map(p => p.contact_id);
                    const colSel = colIds.filter(id => selected.includes(id)).length;
                    const colAll = colIds.length > 0 && colSel === colIds.length;
                    return (
                      <div style={{ marginBottom: '0.5rem' }}>
                        <div style={{ fontSize: '0.72rem', fontWeight: 800, color: C.navy, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                          <span>{s.label}</span>
                          <span style={{ color: C.muted }}>{cards.length}</span>
                        </div>
                        {colIds.length > 0 && (
                          <label
                            title={`Alle ${colIds.length} Kontakte der Stufe „${s.label}" auswählen`}
                            style={{
                              display: 'flex', alignItems: 'center', gap: 5, marginTop: 4, cursor: 'pointer',
                              fontSize: '0.65rem', fontWeight: 700, color: colSel ? C.accent : C.muted, userSelect: 'none',
                            }}>
                            <input
                              type="checkbox"
                              checked={colAll}
                              ref={el => { if (el) el.indeterminate = colSel > 0 && !colAll; }}
                              onChange={() => toggleIds(colIds)}
                              style={{ margin: 0 }}
                            />
                            {colSel ? `${colSel}/${colIds.length} ausgewählt` : `Stufe auswählen (${colIds.length})`}
                          </label>
                        )}
                      </div>
                    );
                  })()}

                  {cards.map(p => {
                    const st = STATUS_STYLE[p.party_status] || STATUS_STYLE.open;
                    const invited = ['invited', 'opened', 'consented', 'registered'].includes(p.invite_status);
                    return (
                      <div
                        key={p.id}
                        draggable
                        onDragStart={() => setDrag(p.id)}
                        onDragEnd={() => { setDrag(null); setOverStage(null); }}
                        onClick={() => p.contact_id && setOpenContact(p.contact_id)}
                        title={p.contact_id ? 'Kontakt öffnen' : 'Kein CRM-Kontakt verknüpft'}
                        style={{
                          background: C.card, border: `1px solid ${p.stagnant ? 'var(--f-linie-stark)' : C.border}`,
                          borderRadius: 8, padding: '0.55rem 0.6rem', marginBottom: '0.4rem', cursor: p.contact_id ? 'pointer' : 'grab',
                          opacity: p.party_status === 'dropped' ? 0.55 : 1,
                        }}>
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 5 }}>
                          <input
                            type="checkbox"
                            checked={selected.includes(p.contact_id)}
                            onChange={() => toggle(p.contact_id)}
                            onClick={e => e.stopPropagation()}
                            title="Für Plattform-Einladung auswählen"
                            style={{ marginTop: 2, flexShrink: 0 }}
                          />
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div
                              onClick={(e) => { e.stopPropagation(); setOpenContact(p.contact_id); }}
                              title="Kontakt öffnen, pflegen und Aktivitäten sehen"
                              style={{ fontWeight: 700, fontSize: '0.78rem', color: C.accent, display: 'flex', alignItems: 'center', gap: 3, cursor: 'pointer', textDecoration: 'underline', textDecorationColor: 'transparent' }}
                              onMouseEnter={e => { e.currentTarget.style.textDecorationColor = C.accent; }}
                              onMouseLeave={e => { e.currentTarget.style.textDecorationColor = 'transparent'; }}>
                              {p.is_decision_maker === 1 && <Star size={10} color="var(--f-warn)" fill="var(--f-warn)" />}
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {[p.first_name, p.last_name].filter(Boolean).join(' ')}
                              </span>
                            </div>
                            <div style={{ fontSize: '0.66rem', color: C.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {p.company_name || p.email}
                            </div>
                          </div>
                          <button onClick={(e) => { e.stopPropagation(); removeParty(p); }} title="Aus dem Mandat entfernen"
                            style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--f-linie-stark)', fontWeight: 800, fontSize: '0.85rem', lineHeight: 1, flexShrink: 0 }}
                            onMouseEnter={e => { e.currentTarget.style.color = 'var(--f-rot)'; }}
                            onMouseLeave={e => { e.currentTarget.style.color = 'var(--f-linie-stark)'; }}>×</button>
                        </div>

                        <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap', marginTop: 4, alignItems: 'center' }}>
                          <span style={{ background: st.bg, color: st.color, padding: '0.05rem 0.35rem', borderRadius: 10, fontSize: '0.6rem', fontWeight: 700 }}>{st.label}</span>
                          <span style={{ fontSize: '0.6rem', color: C.muted }}>{ROLE_LABEL[p.party_role] || p.party_role}</span>
                          {p.buyer_type && BUYER_TYPE[p.buyer_type] && (
                            <span title={`Käufertyp: ${BUYER_TYPE[p.buyer_type].short}`} style={{ background: BUYER_TYPE[p.buyer_type].bg, color: BUYER_TYPE[p.buyer_type].color, padding: '0.05rem 0.35rem', borderRadius: 10, fontSize: '0.58rem', fontWeight: 700 }}>{BUYER_TYPE[p.buyer_type].short}</span>
                          )}
                          {p.lead_source ? (
                            <span title={`Kam über ${p.lead_source}${p.lead_ref ? ` (${p.lead_ref})` : ''}`}
                              style={{ background: 'var(--f-weich)', color: 'var(--f-primaer)', padding: '0.05rem 0.35rem', borderRadius: 10, fontSize: '0.58rem', fontWeight: 700 }}>
                              ⬢ {sourceShort(p.lead_source)}
                            </span>
                          ) : p.source === 'inbound' && (
                            <span title={`Aus der Plattform: ${INBOUND_LABEL[p.inbound_signal] || 'Eingang'}`}
                              style={{ background: 'var(--f-warn-hell)', color: 'var(--f-warn)', padding: '0.05rem 0.35rem', borderRadius: 10, fontSize: '0.58rem', fontWeight: 700 }}>
                              Eingang{p.inbound_signal && INBOUND_LABEL[p.inbound_signal] ? ` · ${INBOUND_LABEL[p.inbound_signal]}` : ''}
                            </span>
                          )}
                          {p.source === 'linkedin_import' && (
                            <span title="Über LinkedIn angesprochen, wartet auf Selbstregistrierung"
                              style={{ background: 'var(--f-weich)', color: 'var(--f-primaer)', padding: '0.05rem 0.35rem', borderRadius: 10, fontSize: '0.58rem', fontWeight: 700 }}>
                              LinkedIn
                            </span>
                          )}
                          {(() => {
                            const eff = (p.nda_status === 'signed' || p.nda_online === 'signed') ? 'signed'
                              : (p.nda_status === 'open' || p.nda_online === 'open') ? 'open' : null;
                            if (eff === 'signed') return <span title="NDA liegt vor (online oder manuell)" style={{ background: 'var(--f-gut-hell)', color: 'var(--f-gut)', padding: '0.05rem 0.35rem', borderRadius: 10, fontSize: '0.58rem', fontWeight: 800 }}>NDA ✓</span>;
                            if (eff === 'open') return <span title="NDA angefragt, noch nicht unterzeichnet" style={{ background: 'var(--f-warn-hell)', color: 'var(--f-warn)', padding: '0.05rem 0.35rem', borderRadius: 10, fontSize: '0.58rem', fontWeight: 800 }}>NDA offen</span>;
                            return null;
                          })()}
                          {p.access_granted === 1 && (
                            <span title="Hat Zugang zum Mandat (Unterlagen/Datenraum)" style={{ background: 'var(--f-weich)', color: 'var(--f-primaer)', padding: '0.05rem 0.35rem', borderRadius: 10, fontSize: '0.58rem', fontWeight: 800 }}>Zugang</span>
                          )}
                          {p.seller_approved === 1 && (
                            <span title="Vom Verkäufer freigegeben" style={{ background: 'var(--f-gut-hell)', color: 'var(--f-gut)', padding: '0.05rem 0.35rem', borderRadius: 10, fontSize: '0.58rem', fontWeight: 800 }}>Freigabe ✓</span>
                          )}
                          {p.identity_revealed === 1 && (
                            <span title="Klarname für diesen Interessenten freigegeben" style={{ background: 'var(--f-gut-hell)', color: 'var(--f-gut)', padding: '0.05rem 0.35rem', borderRadius: 10, fontSize: '0.58rem', fontWeight: 800 }}>Klarname</span>
                          )}
                          {/* v0.490: Das Kennzeichen „Plattform-NDA" ist entfallen.
                              Mit v0.489 gibt es das Plattform-NDA nicht mehr, neue
                              Interessenten können es nicht erwerben. Stehen bliebe
                              ein Abzeichen, das Altbestand auszeichnet und Neue
                              schlechter aussehen lässt, ohne dass dahinter ein
                              Unterschied steht. */}
                          {p.consent_status === 'opt_in' && <ShieldCheck size={11} color="var(--f-gut)" title="Einwilligung erteilt" />}
                          {(p.consent_status === 'opt_out' || p.contact_status === 'do_not_contact') && <ShieldOff size={11} color="var(--f-rot)" title="Widerspruch, nicht kontaktieren" />}
                          {invited && <Mail size={11} color={C.accent} title={`Einladung: ${p.invite_status}`} />}
                          {p.stagnant && (
                            <span title={`Seit ${p.days_in_stage} Tagen ohne Fortschritt`} style={{ display: 'inline-flex', alignItems: 'center', gap: 2, color: 'var(--f-warn)', fontSize: '0.6rem', fontWeight: 700 }}>
                              <AlertTriangle size={10} /> {p.days_in_stage}T
                            </span>
                          )}
                        </div>

                        {p.next_step && (
                          <div style={{ fontSize: '0.62rem', color: C.muted, marginTop: 3, lineHeight: 1.35, maxHeight: 26, overflow: 'hidden' }}>
                            → {p.next_step}
                          </div>
                        )}

                        <select
                          value={p.party_status}
                          onChange={e => setStatus(p.id, e.target.value)}
                          onClick={e => e.stopPropagation()}
                          style={{ marginTop: 4, width: '100%', fontSize: '0.62rem', padding: '0.15rem', border: `1px solid ${C.border}`, borderRadius: 5, cursor: 'pointer' }}>
                          <option value="open">offen</option>
                          <option value="active">aktiv/dabei</option>
                          <option value="unclear">unklar</option>
                          <option value="dropped">ausgestiegen</option>
                        </select>
                      </div>
                    );
                  })}
                  {!cards.length && <div style={{ fontSize: '0.68rem', color: 'var(--f-linie-stark)', textAlign: 'center', padding: '0.8rem 0' }}>k. A.</div>}
                </div>
              );
            })}
          </div>

          {/* ── Wer ausgestiegen ist, bleibt sichtbar (v0.553) ──────────────
              Nicht als zehnte Spalte, denn ein Ausstieg ist keine Stufe,
              sondern ein Ende. Deshalb quer unter dem Brett, flacher und
              ruhiger, mit dem Grund im Klartext. Die Frage „warum hat der
              eigentlich abgesagt?" kommt im Gespräch mit dem Verkäufer, und
              sie kommt Monate später. */}
          {ausgestiegene.length > 0 && (
            <div style={{ marginTop: '1.1rem', border: `1px solid ${C.border}`, borderRadius: 10, background: 'var(--f-papier)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.5rem 0.8rem', borderBottom: `1px solid ${C.border}` }}>
                <strong style={{ fontSize: '0.8rem', color: C.navy }}>
                  Ausgestiegen <span style={{ color: C.muted, fontWeight: 400 }}>({ausgestiegene.length})</span>
                </strong>
                <span style={{ fontSize: '0.7rem', color: C.muted }}>
                  Mit Grund und Datum. Zurückholen geht jederzeit.
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '0.5rem', padding: '0.6rem 0.8rem' }}>
                {ausgestiegene.map((p) => (
                  <div key={p.id} style={{ border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.5rem 0.6rem', background: C.bg }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                      <button onClick={() => setOpenContact(p.contact_id)}
                        style={{ background: 'none', border: 'none', padding: 0, textAlign: 'left', cursor: 'pointer', fontSize: '0.78rem', fontWeight: 700, color: C.navy }}>
                        {[p.first_name, p.last_name].filter(Boolean).join(' ') || p.email || 'ohne Namen'}
                      </button>
                      <span style={{ fontSize: '0.62rem', color: C.muted, whiteSpace: 'nowrap' }}>
                        {stages.find((s) => s.key === p.funnel_stage)?.label || `Stufe ${p.funnel_stage}`}
                      </span>
                    </div>
                    {p.company_name && <div style={{ fontSize: '0.66rem', color: C.muted }}>{p.company_name}</div>}
                    <div style={{ fontSize: '0.7rem', color: C.text, marginTop: 4, lineHeight: 1.45 }}>
                      {p.absage_grund
                        ? p.absage_grund
                        : <span style={{ color: 'var(--f-warn)' }}>Grund nicht festgehalten</span>}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6, gap: 6 }}>
                      <span style={{ fontSize: '0.62rem', color: C.muted }}>
                        {p.absage_am ? new Date(p.absage_am).toLocaleDateString('de-DE') : ''}
                      </span>
                      <span style={{ display: 'flex', gap: 6 }}>
                        {!p.absage_grund && (
                          <button onClick={() => grundNachtragen(p)}
                            style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: '0.66rem', fontWeight: 700, color: 'var(--f-warn)' }}>
                            Grund nachtragen
                          </button>
                        )}
                        <button onClick={() => setStatus(p.id, 'active')}
                          style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: '0.66rem', fontWeight: 700, color: C.navy }}>
                          Zurückholen
                        </button>
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {!deals.length && <div style={{ padding: '2rem', textAlign: 'center', color: C.muted }}>Noch keine Mandate mit Beteiligten.</div>}

      {/* v0.546: Anlegen aus der Suche heraus, mit der Rolle und der Stufe,
          die oben schon gewählt sind. Ein Kontakt, der hier entsteht, wird
          beim nächsten Abgleich über die E-Mail mit dem Eintrag in Phalanx OS
          verbunden; eine Dublette entsteht also nicht. */}
      {neuOffen && (
        <div onClick={() => setNeuOffen(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(13,27,54,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--f-papier)', borderRadius: 12, padding: '1.4rem', width: 'min(460px, 100%)' }}>
            <h3 style={{ margin: '0 0 0.3rem', color: C.navy, fontSize: '1.02rem' }}>Kontakt anlegen</h3>
            <p style={{ margin: '0 0 1rem', fontSize: '0.78rem', color: C.muted, lineHeight: 1.55 }}>
              Er wird gleich als {ROLE_LABEL[addRole] || addRole} auf Stufe {addStage} zu diesem Mandat
              hinzugefügt. Im Kontaktbestand steht er danach wie jeder andere.
            </p>
            {[['first_name', 'Vorname'], ['last_name', 'Nachname'], ['email', 'E-Mail'], ['company_name', 'Firma']].map(([f, l]) => (
              <div key={f} style={{ marginBottom: '0.6rem' }}>
                <label style={{ fontSize: '0.76rem', fontWeight: 700, color: C.text }}>
                  {l}{f === 'last_name' ? '' : ' (optional)'}
                </label>
                <input value={neu[f]} onChange={(e) => setNeu((n) => ({ ...n, [f]: e.target.value }))}
                  style={{ ...SELECT, marginTop: '0.25rem' }} />
              </div>
            ))}
            <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', marginTop: '1rem' }}>
              <button onClick={() => setNeuOffen(false)}
                style={{ background: 'var(--f-papier)', color: C.muted, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.5rem 1rem', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer' }}>Abbrechen</button>
              <button onClick={neuAnlegen} disabled={neuBusy || !neu.last_name.trim()}
                style={{ background: neuBusy || !neu.last_name.trim() ? 'var(--f-linie-stark)' : C.navy, color: 'var(--f-papier)', border: 'none', borderRadius: 8, padding: '0.5rem 1.2rem', fontSize: '0.82rem', fontWeight: 700, cursor: neuBusy ? 'default' : 'pointer' }}>
                {neuBusy ? 'Wird angelegt…' : 'Anlegen und hinzufügen'}
              </button>
            </div>
          </div>
        </div>
      )}

      {campaign && deal && (
        <AnspracheModal
          project={deal}
          contactIds={selected}
          onClose={() => setCampaign(false)}
          onSent={(r) => {
            setCampaign(false); setSelected([]); loadBoard();
            show(`Mailing versendet: ${r.sent} Kontakt(e) · ${r.skipped} übersprungen`);
          }}
          show={show}
        />
      )}

      {tplSend && deal && (
        <TemplateSendModal
          project={deal}
          contactIds={selected}
          onClose={() => setTplSend(false)}
          onSent={(r) => {
            setTplSend(false); setSelected([]); loadBoard();
            show(`Prozess-Mail versendet: ${r.sent} Kontakt(e) · ${r.skipped} übersprungen`);
          }}
          show={show}
        />
      )}

      {openContact && (
        <ContactDrawer
          contactId={openContact}
          onClose={() => setOpenContact(null)}
          onChanged={loadBoard}
          show={show}
        />
      )}

      {leadIngest && (
        <LeadIngestModal
          deals={deals}
          activeProjectId={active || ''}
          onClose={() => setLeadIngest(false)}
          onDone={() => loadBoard()}
          show={show}
        />
      )}

      {moveAsk && (
        <div onClick={() => setMoveAsk(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
          <div onClick={e => e.stopPropagation()} style={{ background: 'var(--f-papier)', borderRadius: 14, width: 'min(460px, 96vw)', boxShadow: '0 20px 60px rgba(0,0,0,0.3)', padding: '1.2rem 1.3rem' }}>
            <div style={{ fontWeight: 800, color: C.navy, fontSize: '1rem', marginBottom: 6 }}>
              {[moveAsk.party.first_name, moveAsk.party.last_name].filter(Boolean).join(' ')} nach „{moveAsk.toLabel}" verschieben?
            </div>
            <div style={{ fontSize: '0.85rem', color: C.muted, lineHeight: 1.5, marginBottom: 14 }}>
              {moveAsk.wasParticipant && <>Der Kontakt wird dabei vom Beteiligten zum Käufer. </>}
              Das Verschieben allein sendet <strong>keine</strong> E-Mail. Sie können den Kontakt hier optional gleich mit der passenden Prozess-Mail anschreiben.
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button onClick={() => setMoveAsk(null)} style={{ background: 'var(--f-papier)', color: C.muted, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.5rem 0.9rem', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer' }}>Abbrechen</button>
              <button onClick={() => applyMove(false)} style={{ background: 'var(--f-papier)', color: C.navy, border: `1.5px solid ${C.border}`, borderRadius: 8, padding: '0.5rem 0.9rem', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer' }}>Nur verschieben</button>
              <button onClick={() => applyMove(true)} style={{ background: C.navy, color: 'var(--f-papier)', border: 'none', borderRadius: 8, padding: '0.5rem 1rem', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer' }}>Verschieben + Prozess-Mail</button>
            </div>
          </div>
        </div>
      )}

      {campDetail && (() => {
        const R = campDetail.recipients;
        const name = (r) => [r.salutation, r.title, r.first_name, r.last_name].filter(Boolean).join(' ').trim() || r.email || 'Unbekannt';
        const groups = [
          ['responded', 'Reagiert (Einwilligung, Registrierung oder Antwort)', 'var(--f-gut)', 'var(--f-gut-hell)'],
          ['reminded', 'Erinnert, noch offen', 'var(--f-warn)', 'var(--f-warn-hell)'],
          ['sent', 'Angeschrieben, wartet auf Reaktion', 'var(--f-leise)', 'var(--f-weich)'],
          ['suppressed', 'Wird im Funnel geführt (kein Reminder)', 'var(--f-primaer)', 'var(--f-weich)'],
          ['no_response', 'Ohne Rückmeldung (Serie beendet)', 'var(--f-leise)', 'var(--f-weich)'],
          ['skipped', 'Nicht angeschrieben (Widerspruch)', 'var(--f-rot)', 'var(--f-rot-hell)'],
        ];
        return (
          <div onClick={() => setCampDetail(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
            <div onClick={e => e.stopPropagation()} style={{ background: 'var(--f-papier)', borderRadius: 14, width: 'min(620px, 96vw)', maxHeight: '88vh', overflow: 'auto', boxShadow: '0 20px 60px rgba(0,0,0,0.3)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '1rem 1.2rem', borderBottom: `1px solid ${C.border}` }}>
                <div style={{ fontWeight: 800, color: C.navy, fontSize: '0.95rem', minWidth: 0 }}>
                  {campDetail.camp.name}
                  <div style={{ fontWeight: 400, color: C.muted, fontSize: '0.72rem' }}>{R.length} Empfänger · wer hat reagiert?</div>
                </div>
                <button onClick={() => setCampDetail(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.muted, fontSize: '1.2rem' }}>×</button>
              </div>
              <div style={{ padding: '0.9rem 1.2rem' }}>
                {groups.map(([key, label, color, bg]) => {
                  const list = R.filter(r => r.status === key);
                  if (!list.length) return null;
                  return (
                    <div key={key} style={{ marginBottom: '0.9rem' }}>
                      <div style={{ display: 'inline-block', background: bg, color, fontSize: '0.66rem', fontWeight: 800, padding: '0.1rem 0.5rem', borderRadius: 10, marginBottom: '0.4rem' }}>{label} ({list.length})</div>
                      {list.map((r, i) => (
                        <div key={i} onClick={() => r.contact_id && (setCampDetail(null), setOpenContact(r.contact_id))}
                          title={r.contact_id ? 'Kontakt öffnen' : ''}
                          style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '0.3rem 0', borderTop: '1px solid var(--f-weich)', cursor: r.contact_id ? 'pointer' : 'default' }}>
                          <span style={{ fontSize: '0.82rem', color: C.text, fontWeight: 600 }}>{name(r)}
                            {r.company_name && <span style={{ fontWeight: 400, color: C.muted }}> · {r.company_name}</span>}
                          </span>
                          <span style={{ fontSize: '0.68rem', color: C.muted, whiteSpace: 'nowrap' }}>
                            {r.responded_at ? new Date(r.responded_at).toLocaleDateString('de-DE') : (r.reminder_count > 0 ? `${r.reminder_count}× erinnert` : '')}
                          </span>
                        </div>
                      ))}
                    </div>
                  );
                })}
                {!R.length && <div style={{ color: C.muted, fontSize: '0.85rem' }}>Noch keine Empfänger erfasst.</div>}
              </div>
            </div>
          </div>
        );
      })()}

      {updateMail && deal && (
        <UpdateMailModal
          project={deal}
          onClose={() => setUpdateMail(false)}
          onSent={(r) => { setUpdateMail(false); loadBoard(); show(r.sent ? `Prozess-Update an ${r.sent} Beteiligte versendet` : `Nicht versendet: ${r.reason}`); }}
          show={show}
        />
      )}
    </div>
  );
}


// ── Prozess-Update an die aktiven, eingewilligten Beteiligten ────────────────
function UpdateMailModal({ project, onClose, onSent, show }) {
  const [note, setNote] = useState('');
  const [list, setList] = useState(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    api.get(`/crm/deals/${project.id}/active-participants`)
      .then(d => setList(d.participants || [])).catch(() => setList([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function send() {
    setSending(true);
    try { onSent(await api.post(`/crm/deals/${project.id}/update-mail`, { note })); }
    catch (e) { show('Fehler: ' + e.message); setSending(false); }
  }

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(13,27,54,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}>
      <div onClick={e => e.stopPropagation()} style={{ background: 'var(--f-papier)', borderRadius: 12, padding: '1.4rem', width: 'min(560px, 100%)', maxHeight: '90vh', overflowY: 'auto' }}>
        <h3 style={{ margin: '0 0 0.3rem', color: C.navy, fontSize: '1.05rem' }}>Prozess-Update: {project.codename}</h3>
        <p style={{ margin: '0 0 1rem', fontSize: '0.8rem', color: C.muted, lineHeight: 1.5 }}>
          Geht ausschließlich an Beteiligte, die eingewilligt haben und noch im Prozess sind
          ({list === null ? '…' : list.length} Empfänger). Ausgestiegene und Widersprüche bleiben außen vor.
        </p>
        <textarea
          value={note} onChange={e => setNote(e.target.value)} rows={5}
          placeholder={'z. B.: Der Zeitplan wurde angepasst, indikative Angebote werden bis zum 15.08. erbeten. Das Information Memorandum liegt in aktualisierter Fassung im Datenraum.'}
          style={{ ...SELECT, resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.5 }} />
        {list !== null && !!list.length && (
          <div style={{ marginTop: '0.7rem', fontSize: '0.74rem', color: C.muted, lineHeight: 1.6 }}>
            {list.map(p => p.name).join(' · ')}
          </div>
        )}
        <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', marginTop: '1.2rem' }}>
          <button onClick={onClose} style={{ background: 'var(--f-papier)', color: C.muted, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.55rem 1rem', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer' }}>Abbrechen</button>
          <button onClick={send} disabled={sending || note.trim().length < 10 || !(list || []).length} style={{
            display: 'inline-flex', alignItems: 'center', gap: 6,
            background: sending || note.trim().length < 10 || !(list || []).length ? 'var(--f-linie-stark)' : C.navy,
            color: 'var(--f-papier)', border: 'none', borderRadius: 8, padding: '0.55rem 1.2rem', fontSize: '0.82rem', fontWeight: 700,
            cursor: sending ? 'default' : 'pointer',
          }}>
            <Send size={14} /> {sending ? 'Wird versendet…' : 'Update versenden'}
          </button>
        </div>
      </div>
    </div>
  );
}
