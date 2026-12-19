// ─────────────────────────────────────────────────────────────────────────────
// Kontakt-360°-Ansicht (CRM V): überall einsetzbar: aus dem Deal-Funnel, der
// Kontaktliste oder dem Admin-Dashboard. Zeigt Stammdaten (editierbar), die
// Mandats-Zuordnungen und eine chronologische Aktivitäten-Historie: was ist wann
// rausgegangen (Einladung, Mailing, Reminder, Pflege-Link) und was kam zurück
// (geöffnet, eingewilligt, registriert, selbst gepflegt, widersprochen).
// ─────────────────────────────────────────────────────────────────────────────
import React, { useState, useEffect, useCallback } from 'react';
import { ladeVokabular, KAEUFERTYPEN_FALLBACK, LAENDER_FALLBACK } from '../constants/vokabular';
import { api, getToken } from '../api/client';
import { X, Mail, Send, ShieldCheck, ShieldOff, Star, Save, ExternalLink, FileText, Inbox, Check, Plus, Eye } from 'lucide-react';
import TemplateSendModal from './TemplateSendModal';
import ZugriffPruefen from './ZugriffPruefen';
import NdaHochlegen from './NdaHochlegen';
import Korrespondenz from './Korrespondenz';
import { useAuth } from '../context/AuthContext';

const C = { navy: 'var(--f-tinte)', accent: 'var(--f-primaer)', bg: 'var(--f-weich)', card: 'var(--f-papier)', border: 'var(--f-linie)', text: 'var(--f-tinte)', muted: 'var(--f-leise)' };
const IN = { width: '100%', padding: '0.45rem 0.6rem', border: `1px solid ${C.border}`, borderRadius: 7, fontSize: '0.82rem', outline: 'none', background: 'var(--f-papier)', boxSizing: 'border-box' };
const LBL = { fontSize: '0.68rem', fontWeight: 700, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.03em' };

const STAGE_LABEL = ['Longlist zur Freigabe', 'Shortlist freigegeben', 'Ansprache', 'NDA', 'Datenraum-Zugang', 'LOI', 'Verhandlung', 'Closing / Signing', 'Abschluss'];
// Käufertyp: Die Liste kommt seit v0.400 aus dem gemeinsamen Vokabular
// (server/utils/vokabular.js über GET /api/crm/vokabular), damit sie nur an
// einer Stelle gepflegt wird.
const EVENT_COLOR = {
  invite: 'var(--f-primaer)', mail: 'var(--f-primaer)', reminder: 'var(--f-warn)', open: 'var(--f-primaer)',
  consent: 'var(--f-gut)', register: 'var(--f-gut)', response: 'var(--f-gut)',
  selfcare: 'var(--f-primaer)', link: 'var(--f-primaer)', decline: 'var(--f-rot)',
  reply_in: 'var(--f-gut)', task: 'var(--f-primaer)', task_done: 'var(--f-leise)',
  chat_in: 'var(--f-primaer)', chat_out: 'var(--f-primaer)',
};
const FIELDS = [
  ['salutation', 'Anrede'], ['title', 'Titel'], ['first_name', 'Vorname'], ['last_name', 'Nachname'],
  ['email', 'E-Mail'], ['phone', 'Telefon'], ['mobile', 'Mobil'],
  ['street', 'Straße und Hausnummer'], ['postal_code', 'PLZ'], ['city', 'Ort'], ['country', 'Land'],
  ['responsibility', 'Verantwortung'], ['linkedin_url', 'LinkedIn'],
];

const fmt = (ts) => ts ? new Date(ts).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'k. A.';

export default function ContactDrawer({ contactId, onClose, onChanged, show: showAussen, initialTab }) {
  const [vok, setVok] = useState({ kaeufertypen: KAEUFERTYPEN_FALLBACK, laender: LAENDER_FALLBACK });
  useEffect(() => { ladeVokabular().then(setVok).catch(() => {}); }, []);
  const { startBirdview } = useAuth();
  const [data, setData] = useState(null);
  const k = data?.contact;

  // ── Eigene Meldungszeile (v0.440) ──────────────────────────────────────────
  //
  // Anlass: „Wenn ich darauf klicke passiert nichts." Es passierte etwas, nur
  // sah es niemand. Die Meldungen dieser Schublade wurden an die Seite darunter
  // gereicht und dort als Zeile im Inhalt gezeichnet. Die Schublade liegt aber
  // mit zIndex 1100 darüber und deckt die ganze Fläche ab. Jede Rückmeldung von
  // hier, auch jede Fehlermeldung, war damit unsichtbar.
  //
  // Deshalb eine eigene Zeile, die über der Schublade liegt. Die Seite darunter
  // bekommt die Meldung weiterhin, denn sie bleibt stehen, wenn die Schublade
  // zugeht.
  const [eigeneMeldung, setEigeneMeldung] = useState('');
  const show = useCallback((m) => {
    setEigeneMeldung(String(m || ''));
    if (typeof showAussen === 'function') showAussen(m);
    window.clearTimeout(show._uhr);
    show._uhr = window.setTimeout(() => setEigeneMeldung(''), 6000);
  }, [showAussen]);
  // Unterlagen-Link
  const [shareOpen, setShareOpen] = useState(false);
  const [shareProject, setShareProject] = useState('');
  const [shareScope, setShareScope] = useState('document');
  const [shareDocs, setShareDocs] = useState([]);
  const [shareDoc, setShareDoc] = useState('');
  const [shareDays, setShareDays] = useState(14);
  const [shareMaxViews, setShareMaxViews] = useState('');
  const [shareUrl, setShareUrl] = useState('');
  const [shareLinks, setShareLinks] = useState([]);
  const [shareBusy, setShareBusy] = useState(false);
  // Freie Nachricht
  // ── Passende Mandate zu diesem Interessenten (v0.441) ─────────────────────
  const [passend, setPassend] = useState(null);       // { treffer, gepruefte, hinweis }
  const [passendLaeuft, setPassendLaeuft] = useState(false);
  const [gewaehlt, setGewaehlt] = useState([]);        // ids der angehakten Mandate
  const [msgOpen, setMsgOpen] = useState(false);
  const [msgSubject, setMsgSubject] = useState('');
  const [msgBody, setMsgBody] = useState('');
  const [msgProject, setMsgProject] = useState('');
  const [msgBusy, setMsgBusy] = useState(false);
  // Konversation (Zwei-Wege-Mail)
  const [messages, setMessages] = useState([]);
  const [convReply, setConvReply] = useState('');
  const [convSubject, setConvSubject] = useState('');
  const [convBusy, setConvBusy] = useState(false);
  // Konto-Verknüpfung
  const [accOpen, setAccOpen] = useState(false);
  const [accQ, setAccQ] = useState('');
  const [accHits, setAccHits] = useState([]);
  // Unternehmens- und Mandatszuordnung
  const [companies, setCompanies] = useState([]);
  const [projects, setProjects] = useState([]);
  const [coPick, setCoPick] = useState('');
  const [coNew, setCoNew] = useState('');
  const [coPos, setCoPos] = useState('');
  const [mdPick, setMdPick] = useState('');
  const [mdRole, setMdRole] = useState('buyer');
  const [mdStage, setMdStage] = useState(0);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState(initialTab || 'stamm');
  const [tplFor, setTplFor] = useState(null);   // Prozess-Mail zu einem Mandat des Kontakts
  const [reply, setReply] = useState('');       // eingegangene Antwort manuell erfassen
  const [replySubject, setReplySubject] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDue, setTaskDue] = useState('');
  const [reaktion, setReaktion] = useState(null); // v0.514

  const load = useCallback(async () => {
    try {
      const d = await api.get(`/crm/contacts/${contactId}/detail`);
      setData(d);
      const f = {};
      FIELDS.forEach(([k]) => { f[k] = d.contact[k] || ''; });
      f.notes = d.contact.notes || '';
      f.is_decision_maker = d.contact.is_decision_maker === 1;
      f.buyer_type = d.contact.buyer_type || '';
      f.investment_focus = d.contact.investment_focus || '';
      f.lead_source = d.contact.lead_source || '';
      f.lead_ref = d.contact.lead_ref || '';
      setForm(f);
    } catch (e) { show('Fehler: ' + e.message); }
  }, [contactId, show]);
  useEffect(() => { load(); }, [load]);

  // ── Personenprüfung (v0.522) ─────────────────────────────────────────────
  //
  // Anlass, wörtlich: „Frau Rutka, scheint bei der Nürnberg Messe zu arbeiten.
  // Das darf eigentlich nicht passieren."
  //
  // Die Prüfung läuft nie von selbst. Über Menschen wird nur recherchiert,
  // wenn ein Mensch es anstösst, und das Ergebnis ist Material, kein Urteil.
  const [pruefungen, setPruefungen] = useState(null);
  const [pruefungLaeuft, setPruefungLaeuft] = useState(false);

  const ladePruefungen = useCallback(async () => {
    try { setPruefungen(await api.get(`/crm/contacts/${contactId}/pruefungen`)); }
    catch { /* Beiwerk, es darf die Akte nicht aufhalten */ }
  }, [contactId]);
  useEffect(() => { ladePruefungen(); }, [ladePruefungen]);

  async function pruefungStarten() {
    setPruefungLaeuft(true);
    show('Die Suche läuft. Das dauert etwas, weil wirklich gesucht wird.');
    try {
      const r = await api.post(`/crm/contacts/${contactId}/pruefungen`, {});
      show(r.hinweise && r.hinweise.length ? r.hinweise.join(' ') : 'Prüfung abgeschlossen.');
      await ladePruefungen();
    } catch (e) { show('Die Prüfung ist gescheitert: ' + e.message); }
    finally { setPruefungLaeuft(false); }
  }

  async function pruefungBewerten(p, bewertung) {
    const vermerk = window.prompt(
      `„${bewertung}" festhalten. Ihre Begründung (sie zählt mehr als das Suchergebnis):`, p.vermerk || '');
    if (vermerk === null) return;
    try {
      await api.put(`/crm/pruefungen/${p.id}`, { bewertung, vermerk });
      await ladePruefungen();
    } catch (e) { show('Fehler: ' + e.message); }
  }

  // v0.514: Die Reaktionsquote dieser Person, über alle Mandate. Eine Zahl,
  // keine Note. Wer selten antwortet, kann der richtige Käufer sein, und wer
  // schnell antwortet, der falsche.
  useEffect(() => {
    let gilt = true;
    api.get(`/admin/kontakte/${contactId}/reaktion`)
      .then((r) => { if (gilt) setReaktion(r); })
      .catch(() => {});
    return () => { gilt = false; };
  }, [contactId]);
  // Auswahllisten für Zuordnungen einmalig laden
  useEffect(() => {
    api.get('/crm/companies').then(r => setCompanies(r || [])).catch(() => {});
    api.get('/crm/deals').then(d => setProjects(d.deals || [])).catch(() => {});
  }, []);

  async function save() {
    setSaving(true);
    try {
      await api.put(`/crm/contacts/${contactId}`, { ...form, is_decision_maker: form.is_decision_maker ? 1 : 0 });
      show('Kontakt gespeichert ✓');
      await load(); onChanged && onChanged();
    } catch (e) { show('Fehler: ' + e.message); }
    finally { setSaving(false); }
  }

  // Pflege-Link: Der Kontakt bekommt einen persönlichen Link, über den er seine
  // eigenen Daten prüft und korrigiert. Doppelversand wird serverseitig gebremst;
  // hier fragen wir bewusst nach, bevor wir erneut senden.
  async function sendProfileLink(force = false) {
    try {
      await api.post(`/crm/contacts/${contactId}/profile-link`, force ? { force: true } : {});
      show('Pflege-Link versendet ✓'); await load();
    } catch (e) {
      if (e.code === 'PROFILE_LINK_RECENT') {
        if (window.confirm(`${e.message}\n\nTrotzdem erneut senden?`)) return sendProfileLink(true);
        return;
      }
      show('Fehler: ' + e.message);
    }
  }
  async function invite() {
    try { await api.post(`/crm/contacts/${contactId}/invite`, {}); show('Einladung (DSGVO) versendet ✓'); await load(); }
    catch (e) { show('Fehler: ' + e.message); }
  }
  const [succLink, setSuccLink] = useState('');
  async function inviteSuccession() {
    try {
      const d = await api.post(`/crm/contacts/${contactId}/invite-succession`, {});
      if (d.added) { setSuccLink(''); show('Zum Nachfolge-Netzwerk hinzugefügt (Konto vorhanden) ✓'); }
      else { setSuccLink(d.link || ''); show('Nachfolge-Einladung versendet ✓'); }
      await load(); onChanged && onChanged();
    } catch (e) { show('Fehler: ' + e.message); }
  }
  // Datenraum echt freigeben bzw. entziehen (setzt die serverseitige Stage + Rechte).
  //
  // Zwei Dinge waren hier falsch (v0.440):
  //
  // 1. Die Prüfung auf ein Nutzerkonto galt für beide Richtungen. Freigeben
  //    ohne Konto geht nicht, das stimmt. Entziehen aber sehr wohl, und es ist
  //    die Richtung, die im Zweifel sofort funktionieren muss. Wer einen Zugang
  //    beenden will, darf nicht daran scheitern, dass das Konto inzwischen
  //    gelöscht oder die Adresse geändert wurde.
  // 2. Gesucht wurde nur data.account, also das über die E-Mail gefundene
  //    Konto. Die Freigabe selbst hängt an crm_contacts.user_id. Weicht die
  //    Adresse ab, ist der Zugang da, das Konto aber scheinbar nicht.
  //
  // Deshalb: für das Entziehen zählt jede bekannte Nutzerkennung.
  // ── Alles entziehen (v0.526) ─────────────────────────────────────────────
  //
  // Anlass, wörtlich: „Sie soll auch nicht auf das Exposé zugreifen können."
  // Der Entzug des Datenraums setzt auf die Stufe nach der Unterschrift
  // zurück, und dort ist das Exposé offen. Wer gar nichts mehr sehen soll,
  // braucht den Weg ganz nach unten.
  async function alleRechteEntziehen(projectId, codename) {
    const uid = data.account?.id || k?.user_id || null;
    if (!uid) return show('Zu diesem Kontakt ist keine Nutzerkennung hinterlegt.');
    const wer = [k?.first_name, k?.last_name].filter(Boolean).join(' ') || 'diesem Kontakt';
    if (!window.confirm(
      `Für ${wer} alles zum Mandat ${codename || ''} schliessen?\n\n`
      + 'Exposé, Detailangaben, Datenraum und Q&A sind danach zu. Der öffentliche Teaser bleibt sichtbar, '
      + 'er steht auch ohne Anmeldung auf dem Marktplatz.\n\n'
      + 'Es wird niemand benachrichtigt.')) return;
    const grund = window.prompt(
      'Warum? Die Begründung steht im Protokoll und erklärt in einem halben Jahr, warum hier jemand aussen vor ist.', '');
    if (grund === null) return;
    try {
      const d = await api.post(`/admin/projects/${projectId}/interests/${uid}/revoke-all`, { grund });
      show(d && d.hinweis ? d.hinweis : 'Alles entzogen.');
      await load(); onChanged && onChanged();
    } catch (e) { show('Fehler: ' + e.message); }
  }

  async function grantDataroom(projectId, on) {
    const uid = data.account?.id || k?.user_id || null;
    if (!uid) {
      show(on
        ? 'Dieser Kontakt hat kein Nutzerkonto. Datenraum-Zugang ist nur für registrierte Nutzer möglich, bitte zuerst zur Plattform einladen.'
        : 'Zu diesem Kontakt ist keine Nutzerkennung hinterlegt, es gibt also keinen Zugang, der entzogen werden könnte.');
      return;
    }
    const wer = [k?.first_name, k?.last_name].filter(Boolean).join(' ') || 'diesem Kontakt';
    // ── Der Hinweis vor der Freigabe (v0.525) ─────────────────────────────
    //
    // Anlass war der Fall Rutka. Die Personenprüfung gibt es seit v0.522,
    // aber sie war ein Knopf, an den man denken muss, und bei einer Freigabe
    // denkt niemand daran: Da hat man es eilig. Der Hinweis steht deshalb in
    // der Rückfrage, nicht daneben, und er sperrt nichts.
    const p = pruefungen && (pruefungen.pruefungen || [])[0];
    const offen = !p || p.fehler || p.bewertung === 'offen';
    const bedenklich = p && ['bedenken', 'abgelehnt'].includes(p.bewertung);
    const zusatz = on && offen
      ? `\n\nAchtung: Für ${wer} liegt keine abgeschlossene Personenprüfung vor. `
        + 'Oben in der Akte können Sie sie mit einem Klick anstossen.'
      : on && bedenklich
        ? `\n\nAchtung: Die Personenprüfung ist als „${p.bewertung}" vermerkt.`
          + (p.vermerk ? ` Vermerk: ${p.vermerk}` : '')
        : '';
    if (on && !window.confirm('Datenraum für diesen Kontakt freigeben?\n\nEr erhält echten Zugriff auf den Datenraum mit allen freigegebenen Unterlagen und wird per E-Mail informiert.' + zusatz)) return;
    if (!on && !window.confirm(`Datenraum-Zugang für ${wer} entziehen?\n\nDer Zugriff auf den Datenraum und das Q&A endet sofort. Bereits heruntergeladene Unterlagen bleiben davon unberührt.`)) return;
    try {
      const d = await api.post(`/admin/projects/${projectId}/interests/${uid}/${on ? 'grant-dataroom' : 'revoke-dataroom'}`, {});
      if (on) show('Datenraum freigegeben ✓');
      else show(d && d.hinweis ? d.hinweis : 'Datenraum-Zugang entzogen ✓');
      await load(); onChanged && onChanged();
    } catch (e) {
      // v0.506: Ohne unterschriebene Vereinbarung geht der Datenraum nicht
      // mehr nebenbei auf. Die Ausnahme bleibt möglich, aber sie muss
      // ausgesprochen und begründet werden, und sie steht dann im Protokoll.
      if (e.code === 'NACHWEIS_FEHLT') {
        const grund = window.prompt(
          `${e.message}\n\nWenn Sie trotzdem freigeben wollen, nennen Sie bitte den Grund. `
          + 'Er wird im Protokoll festgehalten.', '');
        if (grund === null) return;
        if (String(grund).trim().length < 10) { show('Ohne Begründung wird nicht freigegeben.'); return; }
        try {
          await api.post(`/admin/projects/${projectId}/interests/${uid}/grant-dataroom`,
            { ohne_nachweis: true, grund: String(grund).trim() });
          show('Ohne Nachweis freigegeben, mit Vermerk im Protokoll ✓');
          await load(); onChanged && onChanged();
        } catch (e2) { show('Fehler: ' + e2.message); }
        return;
      }
      show('Fehler: ' + e.message);
    }
  }

  // Auf „nicht kontaktieren" setzen (Widerspruch) bzw. wieder freigeben. Ein
  // gesperrter Kontakt wird von jeder Ansprache und jedem Mailing ausgenommen.
  async function setDoNotContact(on) {
    if (on && !window.confirm(`${[k.first_name, k.last_name].filter(Boolean).join(' ') || 'Diesen Kontakt'} auf „nicht kontaktieren" setzen?\n\nDer Kontakt wird künftig von jeder Ansprache und jedem Mailing ausgenommen. Der Eintrag bleibt im CRM erhalten.`)) return;
    try {
      await api.put(`/crm/contacts/${contactId}`, on
        ? { consent_status: 'opt_out', contact_status: 'do_not_contact' }
        : { consent_status: 'unknown', contact_status: 'active' });
      show(on ? 'Auf „nicht kontaktieren" gesetzt' : 'Kontakt wieder freigegeben');
      await load(); onChanged && onChanged();
    } catch (e) { show('Fehler: ' + e.message); }
  }
  async function setStage(partyId, stage) {
    try { await api.put(`/crm/parties/${partyId}`, { funnel_stage: Number(stage) }); await load(); onChanged && onChanged(); }
    catch (e) { show('Fehler: ' + e.message); }
  }
  async function setPartyStatus(partyId, status) {
    try { await api.put(`/crm/parties/${partyId}`, { party_status: status }); await load(); onChanged && onChanged(); }
    catch (e) { show('Fehler: ' + e.message); }
  }
  async function setPartyField(partyId, patch) {
    try { await api.put(`/crm/parties/${partyId}`, patch); await load(); onChanged && onChanged(); }
    catch (e) { show('Fehler: ' + e.message); }
  }

  // ── Unterlagen-Link ohne Registrierung erzeugen ───────────────────────────
  async function loadShareDocs(projectId) {
    setShareProject(projectId); setShareDoc('');
    if (!projectId) return setShareDocs([]);
    try { setShareDocs(await api.get(`/crm/deals/${projectId}/documents`)); }
    catch { setShareDocs([]); }
  }
  async function createShareLink() {
    if (!shareProject) return show('Bitte ein Mandat wählen');
    if (shareScope === 'document' && !shareDoc) return show('Bitte eine Unterlage wählen');
    setShareBusy(true);
    try {
      const r = await api.post(`/crm/contacts/${contactId}/share-links`, {
        project_id: shareProject, scope: shareScope,
        document_id: shareScope === 'document' ? shareDoc : null,
        days: Number(shareDays) || 14,
        max_views: shareMaxViews ? Number(shareMaxViews) : null,
      });
      setShareUrl(r.url);
      show('Link erstellt ✓');
      await loadShareLinks();
    } catch (e) { show('Fehler: ' + e.message); }
    finally { setShareBusy(false); }
  }
  async function loadShareLinks() {
    try { setShareLinks(await api.get(`/crm/contacts/${contactId}/share-links`)); }
    catch { setShareLinks([]); }
  }
  async function revokeShareLink(id) {
    if (!window.confirm('Diesen Link zurückziehen? Er funktioniert danach nicht mehr.')) return;
    try { await api.post(`/crm/share-links/${id}/revoke`, {}); show('Link zurückgezogen'); await loadShareLinks(); }
    catch (e) { show('Fehler: ' + e.message); }
  }

  // ── Freie Nachricht aus der Plattform senden (Antwort geht an mich zurück) ──
  async function sendMessage() {
    if (!msgSubject.trim() || msgBody.trim().length < 3) return show('Betreff und Text sind erforderlich');
    setMsgBusy(true);
    try {
      await api.post(`/crm/contacts/${contactId}/send-message`, {
        subject: msgSubject.trim(), body: msgBody, project_id: msgProject || null,
      });
      show('Nachricht gesendet ✓');
      setMsgOpen(false); setMsgSubject(''); setMsgBody(''); setMsgProject('');
      await load(); onChanged && onChanged();
    } catch (e) { show('Fehler: ' + e.message); }
    finally { setMsgBusy(false); }
  }

  // ── Konversation laden (In/Out) und Inline-Antwort senden ──
  async function loadConversation() {
    try {
      const d = await api.get(`/crm/contacts/${contactId}/messages`);
      const list = (d.messages || []).slice().sort((a, b) =>
        new Date(a.sent_at || a.created_at) - new Date(b.sent_at || b.created_at));
      setMessages(list);
      const lastIn = [...list].reverse().find(m => m.direction === 'in');
      const base = lastIn ? lastIn.subject : (list.length ? list[list.length - 1].subject : '');
      if (base && !convSubject) setConvSubject(/^AW:/i.test(base) ? base : `AW: ${base}`);
    } catch { setMessages([]); }
  }
  useEffect(() => { if (tab === 'konversation' && contactId) loadConversation(); /* eslint-disable-next-line */ }, [tab, contactId]);

  async function sendConvReply() {
    const subject = (convSubject || 'Ihre Anfrage').trim();
    if (convReply.trim().length < 3) return show('Bitte einen Text eingeben');
    setConvBusy(true);
    try {
      await api.post(`/crm/contacts/${contactId}/send-message`, { subject, body: convReply, project_id: null });
      setConvReply('');
      show('Antwort gesendet ✓');
      await loadConversation(); await load(); onChanged && onChanged();
    } catch (e) { show('Fehler: ' + e.message); }
    finally { setConvBusy(false); }
  }

  // ── Plattform-Konto manuell verknüpfen (wenn die E-Mail im CRM abweicht) ──
  async function searchAccounts(q) {
    try { setAccHits(await api.get(`/crm/account-candidates?q=${encodeURIComponent(q || '')}`)); }
    catch (e) { show('Fehler: ' + e.message); }
  }
  async function linkAccount(userId) {
    try {
      await api.put(`/crm/contacts/${contactId}/account`, { user_id: userId });
      show(userId ? 'Konto verknüpft ✓' : 'Verknüpfung gelöst');
      setAccOpen(false); setAccHits([]); setAccQ('');
      await load(); onChanged && onChanged();
    } catch (e) { show('Fehler: ' + e.message); }
  }

  // ── Vorschlag, zu welcher Firma dieser Kontakt gehört (v0.509) ───────────
  //
  // Geholt wird er still im Hintergrund. Scheitert es, bleibt die Liste leer
  // und niemand erfährt davon, denn ein fehlender Vorschlag ist kein Fehler.
  const [firmenvorschlag, setFirmenvorschlag] = useState([]);
  useEffect(() => {
    if (!contactId) return;
    let abgebrochen = false;
    api.get(`/crm/contacts/${contactId}/firmenvorschlag`)
      .then(r => { if (!abgebrochen) setFirmenvorschlag((r && r.vorschlaege) || []); })
      .catch(() => {});
    return () => { abgebrochen = true; };
  }, [contactId, data]);

  async function uebernehmeFirma(v) {
    try {
      await api.post(`/crm/companies/${v.company_id}/contacts`, { contact_id: contactId, position: null });
      show(`${v.name} zugeordnet ✓`);
      setFirmenvorschlag([]);
      await load(); onChanged && onChanged();
    } catch (e) { show('Fehler: ' + e.message); }
  }

  // ── Unternehmen zuordnen: bestehendes wählen oder neu anlegen ─────────────
  async function assignCompany() {
    const name = coNew.trim();
    try {
      let companyId = coPick ? Number(coPick) : null;
      if (!companyId && name) {
        const created = await api.post('/crm/companies', { name });
        companyId = created.id;
      }
      if (!companyId) return show('Bitte ein Unternehmen wählen oder einen Namen eingeben');
      await api.post(`/crm/companies/${companyId}/contacts`, { contact_id: contactId, position: coPos || null });
      show('Unternehmen zugeordnet ✓');
      setCoPick(''); setCoNew(''); setCoPos('');
      await load(); onChanged && onChanged();
    } catch (e) { show('Fehler: ' + e.message); }
  }

  // ── Passende Mandate suchen und in eine Nachricht übernehmen ─────────────
  //
  // Vorgeschlagen wird, versendet wird nicht. Der Text landet im Entwurf, und
  // was davon hinausgeht, entscheidet ein Mensch. Verwendet werden ausserdem
  // nur die öffentlichen Kurzangaben: Ein Vorschlag ist keine Freigabe, und vor
  // dem NDA hat niemand mehr als den Teaser zu sehen.
  async function suchePassende() {
    setPassendLaeuft(true); setPassend(null); setGewaehlt([]);
    try {
      const d = await api.get(`/crm/contacts/${contactId}/passende-mandate`);
      setPassend(d);
      setGewaehlt((d.treffer || []).map((m) => m.id));
    } catch (e) { show('Fehler: ' + e.message); }
    setPassendLaeuft(false);
  }
  function inNachricht() {
    const liste = (passend?.treffer || []).filter((m) => gewaehlt.includes(m.id));
    if (!liste.length) { show('Bitte wählen Sie mindestens ein Mandat.'); return; }
    const anrede = k?.last_name ? `Sehr geehrter ${k.salutation === 'Frau' ? 'Frau' : 'Herr'} ${k.last_name},` : 'Guten Tag,';
    const zeilen = liste.map((m) => {
      const eck = [m.industry, m.region, m.revenue_band].filter(Boolean).join(', ');
      return `${m.codename}${eck ? ` (${eck})` : ''}\n${window.location.origin}/projekte/${m.id}`;
    });
    setMsgSubject(liste.length === 1 ? `Mandat ${liste[0].codename}` : `${liste.length} Mandate aus unserem aktuellen Bestand`);
    setMsgBody(`${anrede}\n\nauf Ihr Suchprofil passen derzeit folgende Mandate:\n\n`
      + zeilen.join('\n\n')
      + `\n\nDie Kurzprofile sind ohne Vertraulichkeitsvereinbarung einsehbar. Für die ausführlichen Unterlagen `
      + `senden wir Ihnen gern eine Vertraulichkeitsvereinbarung zu.\n\nMit freundlichen Grüßen`);
    setMsgProject(liste.length === 1 ? String(liste[0].id) : '');
    setMsgOpen(true);
    setTab('stamm');
    show('Entwurf vorbereitet. Bitte prüfen und dann senden.');
  }

  // ── Mandat zuordnen (Rolle + Startstufe) ─────────────────────────────────
  async function assignMandate() {
    if (!mdPick) return show('Bitte ein Mandat wählen');
    try {
      await api.post(`/crm/deals/${mdPick}/parties`, { contact_id: contactId, party_role: mdRole, funnel_stage: Number(mdStage) });
      show('Mandat zugeordnet ✓');
      setMdPick('');
      await load(); onChanged && onChanged();
    } catch (e) { show('Fehler: ' + e.message); }
  }

  async function logReply() {
    if (reply.trim().length < 3) return;
    try {
      const r = await api.post(`/crm/contacts/${contactId}/messages`, { body: reply, subject: replySubject });
      setReply(''); setReplySubject('');
      show(r.project ? `Antwort erfasst: Mandat ${r.project.codename}, Wiedervorlage angelegt ✓` : 'Antwort erfasst ✓');
      await load(); onChanged && onChanged();
    } catch (e) { show('Fehler: ' + e.message); }
  }
  async function addTask() {
    if (!taskTitle.trim()) return;
    try {
      await api.post('/crm/tasks', { title: taskTitle, due_on: taskDue || null, contact_id: contactId });
      setTaskTitle(''); setTaskDue(''); show('Wiedervorlage angelegt ✓'); await load();
    } catch (e) { show('Fehler: ' + e.message); }
  }
  // DSGVO: vollständige Datenauskunft (Art. 15) als JSON
  function exportContact() {
    fetch(`/api/crm/contacts/${contactId}/export`, { headers: { Authorization: `Bearer ${getToken()}` } })
      .then(r => r.ok ? r.blob() : Promise.reject(new Error('Export nicht erlaubt')))
      .then(b => {
        const u = URL.createObjectURL(b); const a = document.createElement('a');
        a.href = u; a.download = `Datenauskunft_Kontakt_${contactId}.json`; a.click(); URL.revokeObjectURL(u);
      })
      .catch(e => show('Fehler: ' + e.message));
  }

  // DSGVO: Recht auf Vergessenwerden (Art. 17): personenbezogene Daten löschen,
  // Prozesshistorie als Nachweis behalten.
  async function anonymize() {
    if (!window.confirm(
      'Kontakt endgültig anonymisieren?\n\n' +
      'Name, E-Mail, Telefon, Notizen und Profildaten werden gelöscht. Die Prozesshistorie ' +
      '(wann was versendet wurde) bleibt als Nachweis erhalten. Das lässt sich nicht rückgängig machen.')) return;
    try {
      await api.post(`/crm/contacts/${contactId}/anonymize`, {});
      show('Kontakt anonymisiert ✓');
      await load(); onChanged && onChanged();
    } catch (e) { show('Fehler: ' + e.message); }
  }

  async function doneTask(id) {
    try { await api.put(`/crm/tasks/${id}`, { status: 'done' }); await load(); }
    catch (e) { show('Fehler: ' + e.message); }
  }

  const blocked = k && (k.consent_status === 'opt_out' || k.contact_status === 'do_not_contact');

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(13,27,54,0.5)', zIndex: 1100, display: 'flex', justifyContent: 'flex-end' }}>
      {eigeneMeldung && (
        <div onClick={(e) => e.stopPropagation()} style={{
          position: 'fixed', top: 16, left: '50%', transform: 'translateX(-50%)', zIndex: 1200,
          background: eigeneMeldung.startsWith('Fehler') ? 'var(--f-rot-hell)' : 'var(--f-gut-hell)',
          color: eigeneMeldung.startsWith('Fehler') ? 'var(--f-rot)' : 'var(--f-gut)',
          border: `1px solid ${eigeneMeldung.startsWith('Fehler') ? 'var(--f-linie-stark)' : 'var(--f-linie-stark)'}`,
          borderRadius: 10, padding: '0.7rem 1.1rem', fontSize: '0.85rem', fontWeight: 600,
          maxWidth: 'min(680px, 92vw)', boxShadow: '0 6px 24px rgba(15,23,42,0.18)',
        }}>{eigeneMeldung}</div>
      )}
      <div onClick={e => e.stopPropagation()} style={{ background: 'var(--f-papier)', width: 'min(560px, 100%)', height: '100%', overflowY: 'auto', boxShadow: '-8px 0 30px rgba(0,0,0,0.15)' }}>
        {!data ? (
          <div style={{ padding: '2rem', color: C.muted }}>Laden…</div>
        ) : (
          <>
            {/* Kopf */}
            <div style={{ background: C.navy, color: 'var(--f-papier)', padding: '1.1rem 1.3rem', position: 'sticky', top: 0, zIndex: 2 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '1.05rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6 }}>
                    {k.is_decision_maker === 1 && <Star size={13} color="var(--f-warn)" fill="var(--f-warn)" />}
                    {[k.salutation, k.title, k.first_name, k.last_name].filter(Boolean).join(' ')}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.75)', marginTop: 2 }}>
                    {(data.current || []).map(c => c.company_name).join(' · ') || 'ohne Unternehmen'}
                  </div>
                  <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap', fontSize: '0.68rem' }}>
                    {k.consent_status === 'opt_in' && <Badge bg="var(--f-gut)" icon={<ShieldCheck size={10} />}>eingewilligt</Badge>}
                    {blocked && <Badge bg="var(--f-rot)" icon={<ShieldOff size={10} />}>Widerspruch</Badge>}
                    {!blocked && k.consent_status !== 'opt_in' && <Badge bg="var(--f-warn)">Einwilligung offen</Badge>}
                    {data.account && <Badge bg="var(--f-primaer)">Plattform-Konto</Badge>}
                    {/* Eine gescheiterte Suche darf nicht als „kein Konto"
                        durchgehen. Sie sagt nichts über die Person, nur über
                        uns, und das gehört sichtbar gemacht. */}
                    {!data.account && data.account_fehler && (
                      <Badge bg="var(--f-warn)" icon={<ShieldOff size={10} />}>Konto nicht feststellbar</Badge>
                    )}
                  </div>
                  {!data.account && data.account_fehler && (
                    <div style={{ marginTop: 6, fontSize: '0.7rem', color: 'var(--f-linie-stark)', lineHeight: 1.5 }}>
                      Die Suche nach dem Nutzerkonto ist gescheitert: {data.account_fehler}
                    </div>
                  )}
                </div>
                <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: 'var(--f-papier)', cursor: 'pointer', padding: 0 }}><X size={20} /></button>
              </div>
            </div>

            {/* Aktionen */}
            <div style={{ display: 'flex', gap: '0.4rem', padding: '0.8rem 1.3rem', borderBottom: `1px solid ${C.border}`, flexWrap: 'wrap' }}>
              <button
                onClick={() => sendProfileLink(false)}
                disabled={blocked || !k.email}
                title={'Persönlicher Link, über den der Kontakt seine eigenen Daten prüft und korrigiert (60 Tage gültig). Den Text ändern Sie unter Admin → Mailvorlagen → Pflege-Link.'}
                style={btn(blocked || !k.email)}>
                <Send size={13} /> Pflege-Link
              </button>
              {/* v0.455: Der Knopf war für opt_in gesperrt, also genau für die
                  Leute, die eingewilligt haben. Das ist die Gruppe, die man
                  einladen darf, und nicht die, die man aussperrt. Wer
                  eingewilligt, aber nie ein Konto angelegt hat, konnte so nicht
                  mehr eingeladen werden: Der einzige Weg zum Konto war zu. Der
                  Server hat das nie so gesehen, er lehnt nur Widerspruch und
                  laufende Einladungen ab. */}
              <button onClick={invite} disabled={blocked || !k.email}
                title={k.consent_status === 'opt_in'
                  ? 'Einladung zur Plattform. Der Kontakt hat bereits eingewilligt, ein Konto entsteht aber erst, wenn er sich selbst anmeldet.'
                  : 'Einladung zur Plattform mit Double-Opt-in. Unabhängig von einem Mandat, der Kontakt registriert sich selbst.'}
                style={btn(blocked || !k.email)}>
                <Mail size={13} /> Zur Plattform einladen
              </button>
              <button onClick={inviteSuccession} disabled={blocked || !k.email}
                title="Ins Nachfolge-Netzwerk einladen (DSGVO). Der Kontakt willigt ein, legt ein Konto an und füllt danach seinen Nachfolge-Fragebogen aus. Funktioniert auch bei bereits eingewilligten Kontakten."
                style={{ ...btn(blocked || !k.email), color: 'var(--f-primaer)', borderColor: 'var(--f-linie-stark)' }}>
                <Mail size={13} /> Ins Nachfolge-Netzwerk
              </button>
              {k.email && (
                <button onClick={() => setMsgOpen(v => !v)} disabled={blocked}
                  title="Nachricht aus der Plattform senden: die Antwort geht direkt an Sie, der Verlauf bleibt hier"
                  style={{ ...btn(blocked), color: 'var(--f-gut)', borderColor: 'var(--f-linie-stark)' }}>
                  <Send size={13} /> Nachricht schreiben
                </button>
              )}
              <button onClick={() => { setShareOpen(v => !v); if (!shareOpen) loadShareLinks(); }}
                title="Ablaufenden Link auf eine Unterlage erzeugen: ohne Konto, ohne NDA, mit Vertraulichkeits-Bestätigung"
                style={{ ...btn(false), color: 'var(--f-primaer)', borderColor: 'var(--f-linie-stark)' }}>
                <FileText size={13} /> Unterlagen-Link
              </button>
              {k.email && (
                <a href={`mailto:${k.email}`} title="Im eigenen Mailprogramm öffnen (wird hier nicht protokolliert)" style={{ ...btn(false), textDecoration: 'none' }}>
                  <ExternalLink size={13} /> Direkt mailen
                </a>
              )}
              {blocked ? (
                <button onClick={() => setDoNotContact(false)}
                  title="Sperre aufheben: der Kontakt darf wieder angeschrieben werden (Einwilligung dann separat einholen)"
                  style={{ ...btn(false), color: 'var(--f-gut)', borderColor: 'var(--f-linie-stark)' }}>
                  <ShieldCheck size={13} /> Wieder freigeben
                </button>
              ) : (
                <button onClick={() => setDoNotContact(true)}
                  title={'Kontakt auf „nicht kontaktieren" setzen: künftig von jeder Ansprache und jedem Mailing ausgenommen'}
                  style={{ ...btn(false), color: 'var(--f-rot)', borderColor: 'var(--f-linie-stark)' }}>
                  <ShieldOff size={13} /> Nicht kontaktieren
                </button>
              )}
              {/* Ohne Konto gibt es keine Birdview, aber sehr wohl eine
                  Antwort auf die Frage, warum die Person nichts sieht. Der
                  Weg dorthin gehört hierher, neben den Knopf, der fehlt. */}
              {!data.account?.id && (
                <button onClick={() => setTab('mandate')}
                  title="Prüfen, was dieser Kontakt sehen kann und woran es hakt"
                  style={{ ...btn(false), color: 'var(--f-warn)', borderColor: 'var(--f-linie-stark)' }}>
                  <Eye size={13} /> Zugriff prüfen
                </button>
              )}
              {data.account?.id && (
                <button
                  onClick={async () => {
                    if (!window.confirm(`Plattform als ${[k.first_name, k.last_name].filter(Boolean).join(' ')} ansehen (Birdview, schreibgeschützt)?`)) return;
                    try { await startBirdview(data.account.id); } catch (e) { show('Birdview nicht möglich: ' + e.message); }
                  }}
                  title="Die Plattform mit den Augen dieses Nutzers sehen (schreibgeschützt)"
                  style={{ ...btn(false), color: 'var(--f-warn)', borderColor: 'var(--f-linie-stark)' }}>
                  <Eye size={13} /> Birdview
                </button>
              )}
              <button onClick={exportContact} title="Vollständige Datenauskunft nach Art. 15 DSGVO (JSON)" style={btn(false)}>
                Auskunft (DSGVO)
              </button>
              {!k.anonymized_at && (
                <button onClick={anonymize} title="Recht auf Vergessenwerden (Art. 17 DSGVO)"
                  style={{ ...btn(false), color: 'var(--f-rot)', borderColor: 'var(--f-linie-stark)' }}>
                  Löschen (DSGVO)
                </button>
              )}
            </div>

            {succLink && (
              <div style={{ margin: '0 1.3rem 0.5rem', background: 'var(--f-weich)', border: '1px solid var(--f-linie-stark)', borderRadius: 8, padding: '0.6rem 0.8rem' }}>
                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--f-primaer)', marginBottom: 4 }}>Nachfolge-Einladung versendet. Direktlink zum Weitergeben:</div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <input readOnly value={succLink} onClick={e => e.target.select()} style={{ flex: 1, fontSize: '0.74rem', padding: '0.35rem 0.5rem', border: '1px solid var(--f-linie-stark)', borderRadius: 6, background: 'var(--f-papier)' }} />
                  <button onClick={() => { navigator.clipboard?.writeText(succLink); show('Link kopiert'); }} style={{ background: 'var(--f-primaer)', color: 'var(--f-papier)', border: 'none', borderRadius: 6, padding: '0.35rem 0.7rem', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}>Kopieren</button>
                </div>
              </div>
            )}

            {/* Unterlagen-Link: ablaufend, ohne Konto, mit Vertraulichkeits-Bestätigung */}
            {shareOpen && (
              <div style={{ background: 'var(--f-weich)', border: '1px solid var(--f-linie-stark)', borderRadius: 10, margin: '0 1.3rem 0.8rem', padding: '0.9rem 1rem' }}>
                <div style={{ ...LBL, color: 'var(--f-primaer)', marginBottom: 6 }}>Unterlagen-Link erstellen</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
                  <select value={shareProject} onChange={e => loadShareDocs(e.target.value)} style={IN}>
                    <option value="">Mandat wählen…</option>
                    {projects.map(p => <option key={p.id} value={p.id}>{p.codename}</option>)}
                  </select>
                  <select value={shareScope} onChange={e => setShareScope(e.target.value)} style={IN}>
                    <option value="document">Einzelne Unterlage</option>
                    <option value="expose">Hinterlegtes Exposé-PDF</option>
                  </select>
                  {shareScope === 'document' && (
                    <select value={shareDoc} onChange={e => setShareDoc(e.target.value)} style={{ ...IN, gridColumn: '1 / -1' }}>
                      <option value="">Unterlage wählen…</option>
                      {shareDocs.map(d => <option key={d.id} value={d.id}>{d.description || d.filename}</option>)}
                    </select>
                  )}
                  <input type="number" min="1" max="90" value={shareDays} onChange={e => setShareDays(e.target.value)}
                    placeholder="Gültig (Tage)" title="Gültigkeit in Tagen" style={IN} />
                  <input type="number" min="1" max="50" value={shareMaxViews} onChange={e => setShareMaxViews(e.target.value)}
                    placeholder="max. Abrufe (optional)" title="Höchstzahl an Abrufen, leer = unbegrenzt bis zum Ablauf" style={IN} />
                </div>
                <button onClick={createShareLink} disabled={shareBusy}
                  style={{ ...btn(shareBusy), background: 'var(--f-primaer)', color: 'var(--f-papier)', borderColor: 'var(--f-primaer)' }}>
                  <Plus size={13} /> {shareBusy ? 'Wird erstellt…' : 'Link erzeugen'}
                </button>
                {shareUrl && (
                  <div style={{ marginTop: 8, background: 'var(--f-papier)', border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.6rem 0.7rem' }}>
                    <div style={{ fontSize: '0.72rem', color: C.muted, marginBottom: 4 }}>Link kopieren und dem Empfänger senden:</div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input readOnly value={shareUrl} onFocus={e => e.target.select()} style={{ ...IN, fontSize: '0.75rem' }} />
                      <button onClick={() => { navigator.clipboard?.writeText(shareUrl); show('Link kopiert ✓'); }} style={btn(false)}>Kopieren</button>
                    </div>
                  </div>
                )}
                {shareLinks.length > 0 && (
                  <div style={{ marginTop: 10 }}>
                    <div style={{ ...LBL, marginBottom: 4 }}>Vergebene Links</div>
                    {shareLinks.map(s => {
                      const expired = new Date(s.expires_at) < new Date();
                      const dead = s.revoked_at || expired;
                      return (
                        <div key={s.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '0.3rem 0', borderTop: `1px solid ${C.border}`, fontSize: '0.76rem' }}>
                          <div style={{ minWidth: 0 }}>
                            <strong>{s.codename}</strong> <span style={{ color: C.muted }}>{s.filename || (s.scope === 'expose' ? 'Exposé' : '')}</span>
                            <div style={{ fontSize: '0.7rem', color: dead ? 'var(--f-rot)' : C.muted }}>
                              {s.revoked_at ? 'zurückgezogen' : expired ? 'abgelaufen' : `gültig bis ${new Date(s.expires_at).toLocaleDateString('de-DE')}`}
                              {' · '}{s.views} Abruf(e)
                              {s.acked_name ? ` · bestätigt von ${s.acked_name}` : ' · noch nicht geöffnet'}
                            </div>
                          </div>
                          {!dead && (
                            <button onClick={() => revokeShareLink(s.id)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--f-rot)', fontSize: '0.72rem', textDecoration: 'underline' }}>
                              zurückziehen
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Freie Nachricht: Versand über die Plattform, Antwort an mich */}
            {msgOpen && (
              <div style={{ background: 'var(--f-gut-hell)', border: '1px solid var(--f-linie-stark)', borderRadius: 10, margin: '0 1.3rem 0.8rem', padding: '0.9rem 1rem' }}>
                <div style={{ ...LBL, color: 'var(--f-gut)', marginBottom: 6 }}>Nachricht an {k.email}</div>
                <input value={msgSubject} onChange={e => setMsgSubject(e.target.value)} placeholder="Betreff" style={{ ...IN, marginBottom: 6 }} />
                <textarea value={msgBody} onChange={e => setMsgBody(e.target.value)} rows={7}
                  placeholder={'Ihr Text. Absätze durch eine Leerzeile trennen.\n\nDie Anrede setzt die Plattform automatisch, Unterschrift und Rechtshinweis ebenfalls.'}
                  style={{ ...IN, resize: 'vertical', lineHeight: 1.55, marginBottom: 6 }} />
                <div style={{ display: 'grid', gridTemplateColumns: '1fr auto auto', gap: 8, alignItems: 'center' }}>
                  <select value={msgProject} onChange={e => setMsgProject(e.target.value)} style={IN}>
                    <option value="">ohne Mandatsbezug</option>
                    {projects.map(p => <option key={p.id} value={p.id}>{p.codename}</option>)}
                  </select>
                  <button onClick={() => setMsgOpen(false)} style={btn(false)}>Abbrechen</button>
                  <button onClick={sendMessage} disabled={msgBusy}
                    style={{ ...btn(msgBusy), background: 'var(--f-gut)', color: 'var(--f-papier)', borderColor: 'var(--f-gut)' }}>
                    <Send size={13} /> {msgBusy ? 'Senden…' : 'Senden'}
                  </button>
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--f-gut)', marginTop: 6, lineHeight: 1.5 }}>
                  Antworten gehen direkt an Ihre Adresse. Die Nachricht erscheint sofort unter „Aktivitäten".
                </div>
              </div>
            )}

            {/* ── Personenprüfung (v0.522) ──────────────────────────────────
                Steht bewusst oben, vor den Mandaten: Die Frage „darf der das
                sehen" kommt vor der Frage „woran arbeitet der mit". */}
            {pruefungen && (
              <div style={{ margin: '0 1.3rem 0.7rem', border: `1px solid ${C.border}`, borderRadius: 10, padding: '0.7rem 0.9rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div style={{ ...LBL, margin: 0 }}>Wer ist das?</div>
                  {pruefungen.dienst_eingerichtet ? (
                    <button onClick={pruefungStarten} disabled={pruefungLaeuft} style={btn(pruefungLaeuft)}>
                      {pruefungLaeuft ? 'Sucht…' : 'Im Netz prüfen'}
                    </button>
                  ) : (
                    <span style={{ fontSize: '0.72rem', color: 'var(--f-warn)' }}>Websuche nicht eingerichtet</span>
                  )}
                </div>

                {(pruefungen.pruefungen || []).length === 0 ? (
                  <div style={{ fontSize: '0.75rem', color: C.muted, marginTop: 5, lineHeight: 1.55 }}>
                    Noch nicht geprüft. Die Suche sammelt öffentlich auffindbare berufliche Angaben und
                    nennt zu jeder eine Fundstelle. Was sich nicht belegen lässt, bleibt weg.
                  </div>
                ) : (() => {
                  const p = pruefungen.pruefungen[0];
                  let e = null;
                  try { e = p.ergebnis_json ? JSON.parse(p.ergebnis_json) : null; } catch { e = null; }
                  const FARBE = { unbedenklich: 'var(--f-gut)', bedenken: 'var(--f-warn)', abgelehnt: 'var(--f-rot)', offen: C.muted };
                  return (
                    <div style={{ marginTop: 6, fontSize: '0.76rem', color: 'var(--f-tinte)', lineHeight: 1.6 }}>
                      <div style={{ color: C.muted, fontSize: '0.72rem' }}>
                        Geprüft am {new Date(p.wann).toLocaleDateString('de-DE')}
                        {p.wer_name ? ` von ${p.wer_name}` : ''}
                        {p.codename ? ` · Mandat ${p.codename}` : ''}
                        {' · '}
                        <strong style={{ color: FARBE[p.bewertung] || C.muted }}>{p.bewertung}</strong>
                      </div>
                      {p.fehler && <div style={{ color: 'var(--f-rot)' }}>Die Suche scheiterte: {p.fehler}</div>}
                      {e && (
                        <>
                          <div>
                            {e.arbeitgeber ? <><strong>{e.arbeitgeber}</strong>{e.funktion ? `, ${e.funktion}` : ''}</> : 'Kein Arbeitgeber belegt.'}
                            {e.branche ? ` · ${e.branche}` : ''}
                            {e.rolle && e.rolle !== 'unternehmen' && e.rolle !== 'unbekannt'
                              ? <span style={{ color: 'var(--f-warn)' }}> · eingeordnet als {e.rolle}</span> : null}
                          </div>
                          <div style={{ color: C.muted, fontSize: '0.72rem' }}>
                            Sicherheit: {e.sicherheit} · {(e.fundstellen || []).length} Fundstelle(n)
                          </div>
                          {(e.beobachtungen || []).map((b, i) => (
                            <div key={i} style={{ color: 'var(--f-leise)' }}>· {b}</div>
                          ))}
                          {(e.fundstellen || []).map((f, i) => (
                            <div key={i}>
                              <a href={f.url} target="_blank" rel="noopener noreferrer"
                                style={{ fontSize: '0.72rem', color: 'var(--f-primaer)' }}>{f.titel || f.url}</a>
                            </div>
                          ))}
                        </>
                      )}
                      {p.vermerk && <div style={{ marginTop: 4, color: C.navy }}>Vermerk: {p.vermerk}</div>}
                      <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                        {['unbedenklich', 'bedenken', 'abgelehnt'].map((b) => (
                          <button key={b} onClick={() => pruefungBewerten(p, b)} style={btn(false)}>{b}</button>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}

            {/* Reaktionsquote (v0.514): schlicht als Satz, nicht als Bewertung.
                Ohne Ansprachen gibt es keine Quote, und dann steht hier auch
                keine, denn null Prozent wäre in diesem Fall falsch. */}
            {reaktion && reaktion.quote !== null && (
              <div style={{ margin: '0 1.3rem 0.6rem', fontSize: '0.74rem', color: C.muted }}>
                Reaktionsquote <strong style={{ color: C.navy }}>{reaktion.quote} Prozent</strong>
                {' '}· auf {reaktion.reaktionen} von {reaktion.ansprachen} Ansprachen kam binnen sieben Tagen etwas zurück
              </div>
            )}

            {/* Tabs */}
            <div style={{ display: 'flex', gap: '1.2rem', padding: '0 1.3rem', borderBottom: `1px solid ${C.border}` }}>
              {[['stamm', 'Stammdaten'], ['mandate', `Mandate (${(data.deals || []).length})`],
                ['konversation', 'Konversation'],
                ['aufgaben', `Wiedervorlagen (${(data.tasks || []).length})`],
                ['aktivitaet', `Aktivitäten (${(data.activity || []).length})`]].map(([key, label]) => (
                <button key={key} onClick={() => setTab(key)} style={{
                  background: 'none', border: 'none', borderBottom: `2px solid ${tab === key ? C.accent : 'transparent'}`,
                  color: tab === key ? C.navy : C.muted, fontWeight: 700, fontSize: '0.8rem', padding: '0.7rem 0', cursor: 'pointer',
                }}>{label}</button>
              ))}
            </div>

            <div style={{ padding: '1.1rem 1.3rem' }}>
              {tab === 'stamm' && (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.7rem' }}>
                    {FIELDS.map(([key, label]) => (
                      <div key={key}>
                        <div style={LBL}>{label}</div>
                        <input value={form[key] || ''} onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))} style={{ ...IN, marginTop: 3 }} />
                      </div>
                    ))}
                  </div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 7, margin: '0.9rem 0', fontSize: '0.82rem', color: C.text, cursor: 'pointer' }}>
                    <input type="checkbox" checked={!!form.is_decision_maker} onChange={e => setForm(f => ({ ...f, is_decision_maker: e.target.checked }))} />
                    Entscheider
                  </label>
                  <div style={{ margin: '0.4rem 0 0.2rem' }}>
                    <div style={LBL}>Käufertyp</div>
                    <select value={form.buyer_type || ''} onChange={e => setForm(f => ({ ...f, buyer_type: e.target.value }))} style={{ ...IN, marginTop: 3 }}>
                      <option value="">ohne Angabe</option>
                      {(vok.kaeufertypen || []).map(k => <option key={k.wert} value={k.wert}>{k.label}</option>)}
                    </select>
                  </div>

                  {/* Herkunft: manuell pflegbar, z. B. wenn ein Lead nicht automatisch eingelesen wurde */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', margin: '0.6rem 0 0.2rem' }}>
                    <div>
                      <div style={LBL}>Herkunft / Quelle</div>
                      <input list="lead-sources" value={form.lead_source || ''} onChange={e => setForm(f => ({ ...f, lead_source: e.target.value }))}
                        placeholder="z. B. Deutsche Unternehmerbörse (DUB.de)" style={{ ...IN, marginTop: 3 }} />
                      <datalist id="lead-sources">
                        <option value="Deutsche Unternehmerbörse (DUB.de)" />
                        <option value="Recherche" />
                        <option value="Empfehlung" />
                        <option value="Netzwerk" />
                      </datalist>
                    </div>
                    <div>
                      <div style={LBL}>Referenz (z. B. Inserat)</div>
                      <input value={form.lead_ref || ''} onChange={e => setForm(f => ({ ...f, lead_ref: e.target.value }))}
                        placeholder="z. B. Inserat 17392, Projekt Alpha" style={{ ...IN, marginTop: 3 }} />
                    </div>
                  </div>
                  {/* Unternehmen: bestehendes zuordnen oder neues anlegen.
                      Bewusst hier im Formularfluss, nicht unten hinter dem Speichern. */}
                  <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.7rem 0.8rem', margin: '0.2rem 0 0.9rem' }}>
                    <div style={{ ...LBL, marginBottom: 5 }}>Unternehmen</div>
                    {(data.current || []).length > 0 ? (
                      (data.current || []).map(l => (
                        <div key={l.link_id} style={{ fontSize: '0.83rem', color: C.text, marginBottom: 3 }}>
                          <a href={`/crm?company=${l.company_id}`} title="Unternehmen im CRM öffnen"
                            style={{ color: C.accent, fontWeight: 700, textDecoration: 'underline' }}>{l.company_name}</a>
                          {l.position ? `, ${l.position}` : ''}{l.city ? ` · ${l.city}` : ''}
                        </div>
                      ))
                    ) : (
                      <div style={{ fontSize: '0.82rem', color: C.muted, marginBottom: 6 }}>Noch keinem Unternehmen zugeordnet.</div>
                    )}
                    {/* v0.509: Der Hinweis, den es bisher nicht gab. Anlass war
                        die Fabri-Gruppe: Zwei Personen gehören offensichtlich
                        zusammen, und niemand sagt es. Zugeordnet wird nichts
                        von selbst, der Grund steht dabei. */}
                    {(firmenvorschlag || []).map(v => (
                      <div key={v.company_id} style={{ fontSize: '0.78rem', background: 'var(--f-warn-hell)', border: '1px solid var(--f-linie-stark)', borderRadius: 7, padding: '0.5rem 0.6rem', marginBottom: 5, lineHeight: 1.5 }}>
                        <strong style={{ color: 'var(--f-warn)' }}>{v.name}</strong>
                        <div style={{ color: 'var(--f-warn)' }}>{v.grund}</div>
                        <button onClick={() => uebernehmeFirma(v)}
                          style={{ marginTop: 5, background: 'var(--f-warn)', color: 'var(--f-papier)', border: 'none', borderRadius: 6, padding: '0.3rem 0.7rem', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}>
                          Dieser Firma zuordnen
                        </button>
                      </div>
                    ))}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.4rem', marginTop: 6 }}>
                      <select value={coPick} onChange={e => { setCoPick(e.target.value); if (e.target.value) setCoNew(''); }} style={IN}>
                        <option value="">Bestehendes Unternehmen wählen…</option>
                        {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                      <input value={coNew} onChange={e => { setCoNew(e.target.value); if (e.target.value) setCoPick(''); }}
                        placeholder="…oder neues Unternehmen anlegen" style={IN} />
                      <input value={coPos} onChange={e => setCoPos(e.target.value)} placeholder="Position (optional)" style={IN} />
                      <button onClick={assignCompany} style={{ ...btn(false), justifyContent: 'center' }}>
                        <Plus size={13} /> Zuordnen
                      </button>
                    </div>
                  </div>

                  <div style={LBL}>Interne Notizen</div>
                  <textarea rows={4} value={form.notes || ''} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                    style={{ ...IN, marginTop: 3, resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.5 }} />

                  <div style={{ marginTop: '0.9rem', fontSize: '0.72rem', color: C.muted, lineHeight: 1.6 }}>
                    Einwilligung: <strong>{k.consent_status || 'unbekannt'}</strong>
                    {k.consent_at && ` seit ${fmt(k.consent_at)}`}
                    {k.profile_updated_at && <> · zuletzt vom Kontakt selbst gepflegt: {fmt(k.profile_updated_at)}</>}
                    {data.account && <> · Konto seit {fmt(data.account.created_at)}{data.account.last_login ? `, zuletzt aktiv ${fmt(data.account.last_login)}` : ''}</>}
                  </div>

                  <button onClick={save} disabled={saving} style={{
                    marginTop: '1rem', display: 'inline-flex', alignItems: 'center', gap: 6, background: C.navy, color: 'var(--f-papier)',
                    border: 'none', borderRadius: 8, padding: '0.6rem 1.2rem', fontSize: '0.84rem', fontWeight: 700, cursor: 'pointer',
                  }}>
                    <Save size={14} /> {saving ? 'Speichern…' : 'Speichern'}
                  </button>

                  {/* Suchprofil: CRM-Angabe und, falls verknüpft, das Konto-Profil.
                      So stehen beide Pools an einer Stelle nebeneinander. */}
                  <div style={{ marginTop: '1.2rem', borderTop: `1px solid ${C.border}`, paddingTop: '0.9rem' }}>
                    <div style={{ ...LBL, marginBottom: 5 }}>Suchprofil</div>

                    <div style={{ fontSize: '0.72rem', color: C.muted, marginBottom: 3 }}>Aus dem CRM (auch vom Kontakt selbst pflegbar)</div>
                    <textarea rows={2} value={form.investment_focus || ''} onChange={e => setForm(f => ({ ...f, investment_focus: e.target.value }))}
                      placeholder="Investitionsschwerpunkt, Branchen, Ticketgröße …"
                      style={{ ...IN, resize: 'vertical', lineHeight: 1.5, marginBottom: '0.7rem' }} />

                    {data.buyer_profile || (data.search_profiles || []).length > 0 ? (
                      <>
                        <div style={{ fontSize: '0.72rem', color: C.muted, marginBottom: 4 }}>
                          Aus dem Plattform-Konto {data.account?.email ? `(${data.account.email})` : ''}
                        </div>
                        {data.buyer_profile && (
                          <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.6rem 0.7rem', fontSize: '0.79rem', color: C.text, marginBottom: 6, lineHeight: 1.6 }}>
                            {(data.buyer_profile.industries || []).length > 0 && <div><strong>Branchen:</strong> {data.buyer_profile.industries.join(', ')}</div>}
                            {(data.buyer_profile.regions || []).length > 0 && <div><strong>Regionen:</strong> {data.buyer_profile.regions.join(', ')}</div>}
                            {(data.buyer_profile.deal_types || []).length > 0 && <div><strong>Deal-Typen:</strong> {data.buyer_profile.deal_types.join(', ')}</div>}
                            <div><strong>Umsatz:</strong> {data.buyer_profile.revenue_min} bis {data.buyer_profile.revenue_max} Mio. €{' · '}
                              <strong>EBITDA:</strong> {data.buyer_profile.ebitda_min} bis {data.buyer_profile.ebitda_max} Mio. €</div>
                            {data.buyer_profile.notes && <div style={{ color: C.muted, marginTop: 3 }}>{data.buyer_profile.notes}</div>}
                          </div>
                        )}
                        {(data.search_profiles || []).map(s => (
                          <div key={s.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '0.3rem 0', borderTop: `1px solid ${C.border}`, fontSize: '0.78rem' }}>
                            <div style={{ minWidth: 0 }}>
                              <strong>{s.name}</strong>
                              <div style={{ fontSize: '0.7rem', color: C.muted }}>
                                {[s.criteria?.industry, s.criteria?.region, s.criteria?.deal_type, s.criteria?.search].filter(Boolean).join(' · ') || 'ohne Einschränkung'}
                              </div>
                            </div>
                            <span style={{ fontSize: '0.68rem', color: C.muted, whiteSpace: 'nowrap' }}>
                              {s.notify_frequency === 'instant' ? 'sofort' : s.notify_frequency === 'daily' ? 'täglich' : s.notify_frequency === 'weekly' ? 'wöchentlich' : 'aus'}
                            </span>
                          </div>
                        ))}
                      </>
                    ) : (
                      <div style={{ fontSize: '0.78rem', color: C.muted, lineHeight: 1.5 }}>
                        {data.account
                          ? 'Im verknüpften Konto ist noch kein Käuferprofil und keine gespeicherte Suche hinterlegt.'
                          : 'Kein Plattform-Konto verknüpft. Sobald Sie unten ein Konto verknüpfen, erscheinen hier Käuferprofil und gespeicherte Suchen.'}
                      </div>
                    )}
                  </div>

                  {/* Plattform-Konto verknüpfen (Voraussetzung für Birdview) */}
                  <div style={{ marginTop: '1.2rem', borderTop: `1px solid ${C.border}`, paddingTop: '0.9rem' }}>
                    <div style={{ ...LBL, marginBottom: 5 }}>Plattform-Konto</div>
                    {data.account ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: '0.83rem', color: C.text }}>
                        <span><strong>{data.account.email}</strong> · {data.account.role}</span>
                        <button onClick={() => { if (window.confirm('Verknüpfung zum Plattform-Konto lösen?')) linkAccount(null); }}
                          style={{ ...btn(false), color: 'var(--f-rot)', borderColor: 'var(--f-linie-stark)' }}>Verknüpfung lösen</button>
                      </div>
                    ) : (
                      <>
                        <div style={{ fontSize: '0.82rem', color: C.muted, marginBottom: 6 }}>
                          Kein Konto verknüpft. Ohne Verknüpfung gibt es keinen Birdview. Nötig, wenn das Konto eine andere E-Mail nutzt als der Kontakt.
                        </div>
                        {!accOpen ? (
                          <button onClick={() => { setAccOpen(true); searchAccounts(k.last_name || ''); setAccQ(k.last_name || ''); }} style={btn(false)}>
                            <Plus size={13} /> Konto verknüpfen
                          </button>
                        ) : (
                          <>
                            <div style={{ display: 'flex', gap: 6 }}>
                              <input value={accQ} onChange={e => setAccQ(e.target.value)} placeholder="Name oder E-Mail suchen" style={IN} />
                              <button onClick={() => searchAccounts(accQ)} style={btn(false)}>Suchen</button>
                            </div>
                            <div style={{ marginTop: 6, maxHeight: 190, overflow: 'auto' }}>
                              {accHits.length === 0 && <div style={{ fontSize: '0.8rem', color: C.muted, padding: '0.4rem 0' }}>Keine Treffer.</div>}
                              {accHits.map(u => (
                                <div key={u.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '0.35rem 0', borderTop: `1px solid ${C.border}` }}>
                                  <div style={{ fontSize: '0.82rem' }}>
                                    <strong>{u.name}</strong> <span style={{ color: C.muted }}>{u.email}</span>
                                    {u.linked_contact_id && <span style={{ color: 'var(--f-warn)', marginLeft: 5 }}>bereits zugeordnet</span>}
                                  </div>
                                  <button onClick={() => linkAccount(u.id)} disabled={!!u.linked_contact_id} style={btn(!!u.linked_contact_id)}>Verknüpfen</button>
                                </div>
                              ))}
                            </div>
                          </>
                        )}
                      </>
                    )}
                  </div>
                </>
              )}

              {tab === 'mandate' && (
                <>
                  {/* Was sieht diese Person wirklich? (v0.455) Die Birdview
                      setzt ein Konto voraus und schweigt, wenn keines da ist.
                      Diese Prüfung antwortet auch dann, und sie antwortet mit
                      dem Urteil des Servers, nicht mit einer Vermutung. */}
                  <ZugriffPruefen C={C} contactId={contactId}
                    onBirdview={async (uid) => {
                      if (!window.confirm(`Plattform als ${[k.first_name, k.last_name].filter(Boolean).join(' ')} ansehen (Birdview, schreibgeschützt)?`)) return;
                      try { await startBirdview(uid); } catch (e) { show('Birdview nicht möglich: ' + e.message); }
                    }} />

                  {/* Passende Mandate zum Suchprofil dieses Kontakts */}
                  <div style={{ border: `1px solid ${C.border}`, borderRadius: 10, padding: '0.8rem', marginBottom: '0.8rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <div style={{ ...LBL, margin: 0 }}>Passende Mandate</div>
                      <button onClick={suchePassende} disabled={passendLaeuft}
                        style={{ background: C.navy, color: 'var(--f-papier)', border: 'none', borderRadius: 7, padding: '0.35rem 0.8rem', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer' }}>
                        {passendLaeuft ? 'Wird geprüft…' : 'Suchprofil abgleichen'}
                      </button>
                    </div>
                    {passend && passend.hinweis && (
                      <div style={{ marginTop: '0.6rem', fontSize: '0.78rem', color: 'var(--f-warn)', background: 'var(--f-warn-hell)', border: '1px solid var(--f-linie-stark)', borderRadius: 8, padding: '0.55rem 0.7rem', lineHeight: 1.5 }}>
                        {passend.hinweis}
                      </div>
                    )}
                    {passend && !passend.hinweis && (
                      <div style={{ marginTop: '0.6rem' }}>
                        <div style={{ fontSize: '0.74rem', color: C.muted, marginBottom: '0.4rem' }}>
                          {passend.treffer.length} von {passend.gepruefte} laufenden Mandaten passen.
                        </div>
                        {passend.treffer.map((m) => (
                          <label key={m.id} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '0.4rem 0', borderTop: `1px solid ${C.border}`, cursor: 'pointer' }}>
                            <input type="checkbox" checked={gewaehlt.includes(m.id)} style={{ marginTop: 3 }}
                              onChange={(e) => setGewaehlt((g) => (e.target.checked ? [...g, m.id] : g.filter((x) => x !== m.id)))} />
                            <span style={{ fontSize: '0.8rem' }}>
                              <strong style={{ color: C.navy }}>{m.codename}</strong>
                              <span style={{ display: 'block', fontSize: '0.72rem', color: C.muted, marginTop: 2 }}>
                                {m.gruende.join(' · ')}
                              </span>
                            </span>
                          </label>
                        ))}
                        {passend.treffer.length > 0 && (
                          <button onClick={inNachricht}
                            style={{ marginTop: '0.6rem', background: 'var(--f-gut)', color: 'var(--f-papier)', border: 'none', borderRadius: 7, padding: '0.4rem 0.9rem', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}>
                            Entwurf mit diesen Mandaten vorbereiten
                          </button>
                        )}
                        <div style={{ fontSize: '0.7rem', color: C.muted, marginTop: '0.5rem', lineHeight: 1.5 }}>
                          Der Entwurf enthält nur die öffentlichen Kurzprofile. Versendet wird nichts, bevor Sie es
                          gelesen und abgeschickt haben.
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Neues Mandat zuordnen (Rolle und Startstufe wählbar) */}
                  <div style={{ border: `1px solid ${C.border}`, borderRadius: 10, padding: '0.8rem', marginBottom: '0.8rem', background: C.bg }}>
                    <div style={{ ...LBL, marginBottom: 5 }}>Mandat zuordnen</div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                      <select value={mdPick} onChange={e => setMdPick(e.target.value)} style={IN}>
                        <option value="">Mandat wählen…</option>
                        {projects.map(p => <option key={p.id} value={p.id}>{p.codename}</option>)}
                      </select>
                      <select value={mdRole} onChange={e => setMdRole(e.target.value)} style={IN}>
                        <option value="buyer">Käufer</option>
                        <option value="seller">Verkäufer (Mandant)</option>
                        <option value="advisor">Berater</option>
                        <option value="process">Prozessbeteiligter</option>
                        <option value="bank">Bank</option>
                        <option value="lawyer">Anwalt</option>
                        <option value="target">Zielunternehmen</option>
                        <option value="other">Sonstige</option>
                      </select>
                      <select value={mdStage} onChange={e => setMdStage(e.target.value)} style={IN}>
                        {STAGE_LABEL.map((l, i) => <option key={i} value={i}>{i}: {l}</option>)}
                      </select>
                      <button onClick={assignMandate} style={{ ...btn(false), justifyContent: 'center' }}>
                        <Plus size={13} /> Zuordnen
                      </button>
                    </div>
                  </div>
                  {!(data.deals || []).length && <div style={{ color: C.muted, fontSize: '0.85rem' }}>Dieser Kontakt ist noch keinem Mandat zugeordnet.</div>}
                  {(data.deals || []).map(d => (
                    <div key={d.party_id} style={{ border: `1px solid ${C.border}`, borderRadius: 10, padding: '0.8rem', marginBottom: '0.6rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <strong style={{ color: C.navy, fontSize: '0.9rem' }}>{d.codename}</strong>
                        <span style={{ fontSize: '0.72rem', color: C.muted }}>{d.party_role}</span>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', marginTop: '0.6rem' }}>
                        <div>
                          <div style={LBL}>Funnel-Stufe</div>
                          <select value={d.funnel_stage} onChange={e => setStage(d.party_id, e.target.value)} style={{ ...IN, marginTop: 3 }}>
                            {STAGE_LABEL.map((l, i) => <option key={i} value={i}>{i}: {l}</option>)}
                          </select>
                        </div>
                        <div>
                          <div style={LBL}>Status</div>
                          <select value={d.party_status} onChange={e => setPartyStatus(d.party_id, e.target.value)} style={{ ...IN, marginTop: 3 }}>
                            <option value="open">offen</option>
                            <option value="active">aktiv/dabei</option>
                            <option value="unclear">unklar</option>
                            <option value="dropped">ausgestiegen</option>
                          </select>
                        </div>
                      </div>
                      {/* NDA und Zugang zum Mandat */}
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', marginTop: '0.6rem' }}>
                        <div>
                          <div style={LBL}>NDA</div>
                          <select value={d.nda_status || ''} onChange={e => setPartyField(d.party_id, { nda_status: e.target.value })} style={{ ...IN, marginTop: 3 }}>
                            <option value="">kein NDA</option>
                            <option value="open">angefragt</option>
                            <option value="signed">liegt vor</option>
                          </select>
                          {d.nda_online && (
                            <div style={{ fontSize: '0.66rem', color: d.nda_online === 'signed' ? 'var(--f-gut)' : 'var(--f-warn)', marginTop: 2 }}>
                              online: {d.nda_online === 'signed' ? 'unterzeichnet' : 'angefragt'}
                            </div>
                          )}
                          {/* v0.504: Ob das Kennzeichen belegt ist, gehört
                              direkt daneben. „liegt vor" ohne Datei ist eine
                              Behauptung, und man soll sehen, dass sie eine ist. */}
                          {Number(d.nda_dateien || 0) > 0 ? (
                            <div style={{ fontSize: '0.66rem', color: 'var(--f-gut)', marginTop: 2 }}>
                              Datei hinterlegt
                            </div>
                          ) : d.nda_status === 'signed' && d.nda_online !== 'signed' ? (
                            <div style={{ fontSize: '0.66rem', color: 'var(--f-warn)', marginTop: 2 }}>
                              ohne Datei, nur vermerkt
                            </div>
                          ) : null}
                        </div>
                        <div>
                          <div style={LBL}>Eigener Vermerk (nur Notiz)</div>
                          <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6, fontSize: '0.8rem', color: C.text, cursor: 'pointer' }}
                            title="Reine Notiz für Ihre Übersicht. Dieses Häkchen öffnet keinen Datenraum.">
                            <input type="checkbox" checked={d.access_granted === 1} onChange={e => setPartyField(d.party_id, { access_granted: e.target.checked })} />
                            {d.access_granted === 1 ? 'als freigegeben notiert' : 'nicht notiert'}
                          </label>
                          <div style={{ fontSize: '0.66rem', color: C.muted, marginTop: 2 }}>Öffnet nichts, dient nur Ihrer Übersicht.</div>
                        </div>
                      </div>
                      {/* Echte Datenraum-Freigabe (Recht auf dem Server, nicht nur Anzeige) */}
                      <div style={{ marginTop: '0.6rem', padding: '0.6rem', background: C.bg, borderRadius: 8, border: `1px solid ${C.border}` }}>
                        <div style={{ ...LBL, marginBottom: 4 }}>Datenraum-Zugang (echte Freigabe)</div>
                        {/* v0.402: Drei Dinge müssen zusammenkommen, damit jemand wirklich
                            hineinkommt. Vorher stand an drei Stellen „freigegeben", ohne dass
                            erkennbar war, welche davon zählt. */}
                        {(() => {
                          const schritte = [
                            { name: 'NDA unterschrieben', erfuellt: d.nda_online === 'signed' || d.nda_status === 'signed',
                              fehlt: 'Der NDA liegt noch nicht unterschrieben vor.' },
                            { name: 'Nutzerkonto vorhanden', erfuellt: !!(data.account && data.account.id),
                              // Der Hinweis muss den Ausweg nennen (v0.449). Vorher stand hier
                              // nur, was fehlt, und die Loesung lag unerwaehnt einen Reiter
                              // weiter. Ein Hinweis ohne Ausweg ist eine Sackgasse.
                              fehlt: k?.email
                                ? `Unter ${k.email} gibt es kein Konto. Entweder zur Plattform einladen, `
                                  + 'oder das Konto nutzt eine andere Adresse und muss unter Stammdaten verknüpft werden.'
                                : 'Am Kontakt ist keine E-Mail hinterlegt. Das Konto wird über die Adresse gesucht, '
                                  + 'deshalb findet sich keines. Entweder die Adresse nachtragen oder das Konto '
                                  + 'unter Stammdaten von Hand verknüpfen.',
                              weg: 'stamm' },
                            { name: 'Datenraum freigegeben', erfuellt: d.interest_stage === 'dataroom_granted' || d.interest_stage === 'loi',
                              fehlt: 'Die Freigabe fehlt noch. Knopf unten.' },
                          ];
                          const offen = schritte.find((x) => !x.erfuellt);
                          return (
                            <div style={{ marginBottom: 7 }}>
                              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                                {schritte.map((x, i) => (
                                  <span key={x.name} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.7rem', fontWeight: 600,
                                    color: x.erfuellt ? 'var(--f-gut)' : 'var(--f-warn)', background: x.erfuellt ? 'var(--f-gut-hell)' : 'var(--f-warn-hell)',
                                    border: `1px solid ${x.erfuellt ? 'var(--f-linie-stark)' : 'var(--f-linie-stark)'}`, borderRadius: 20, padding: '2px 9px' }}>
                                    {x.erfuellt ? '✓' : '○'} {x.name}
                                    {i < schritte.length - 1 && <span style={{ color: C.muted, marginLeft: 4 }}>›</span>}
                                  </span>
                                ))}
                              </div>
                              <div style={{ fontSize: '0.7rem', color: offen ? 'var(--f-warn)' : 'var(--f-gut)', marginTop: 5, lineHeight: 1.55 }}>
                                {offen ? offen.fehlt : 'Alles erfüllt: Diese Person kommt in den Datenraum.'}
                                {offen && offen.weg === 'stamm' && (
                                  <button onClick={() => { setTab('stamm'); setAccOpen(true); searchAccounts(k?.last_name || ''); setAccQ(k?.last_name || ''); }}
                                    style={{ marginLeft: 6, background: 'none', border: 'none', color: 'var(--f-warn)', fontWeight: 700, fontSize: '0.7rem', textDecoration: 'underline', cursor: 'pointer', padding: 0 }}>
                                    Konto jetzt suchen und verknüpfen
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })()}
                        {/* v0.525: Der Stand der Personenprüfung, dort wo
                            entschieden wird. Ein Hinweis, keine Sperre: Wer
                            den Interessenten kennt, soll nicht erst eine
                            Websuche anstossen müssen. */}
                        {(() => {
                          const p = pruefungen && (pruefungen.pruefungen || [])[0];
                          const offen = !p || p.fehler || p.bewertung === 'offen';
                          const bedenklich = p && ['bedenken', 'abgelehnt'].includes(p.bewertung);
                          if (!offen && !bedenklich) return null;
                          return (
                            <div style={{ fontSize: '0.74rem', color: 'var(--f-warn)', marginBottom: 6, lineHeight: 1.5 }}>
                              {offen
                                ? 'Keine abgeschlossene Personenprüfung. Oben in der Akte anstossen.'
                                : `Personenprüfung: ${p.bewertung}${p.vermerk ? ` · ${p.vermerk}` : ''}`}
                            </div>
                          );
                        })()}
                        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                          <button onClick={() => grantDataroom(d.project_id, true)} title="Diesem Kontakt echten Datenraum-Zugang geben (Lesen, Download, Q&A) und ihn per E-Mail informieren"
                            style={{ ...btn(false), color: 'var(--f-gut)', borderColor: 'var(--f-linie-stark)' }}>
                            <ShieldCheck size={13} /> Datenraum freigeben
                          </button>
                          <button onClick={() => grantDataroom(d.project_id, false)} title="Nur den Datenraum entziehen. Exposé und Q&A bleiben offen, weil sie an der Unterschrift hängen."
                            style={{ ...btn(false), color: 'var(--f-rot)', borderColor: 'var(--f-linie-stark)' }}>
                            <ShieldOff size={13} /> Datenraum entziehen
                          </button>
                          {/* v0.526: Der Weg ganz nach unten. Anlass war die
                              Erkenntnis, dass der Entzug des Datenraums auf die
                              Stufe „NDA unterschrieben" zurücksetzt, und genau
                              dort hängt das Schloss für das Exposé. */}
                          <button onClick={() => alleRechteEntziehen(d.project_id, d.codename)}
                            title="Exposé, Detailangaben, Datenraum und Q&A schliessen. Der öffentliche Teaser bleibt."
                            style={{ ...btn(false), color: 'var(--f-papier)', background: 'var(--f-rot)', borderColor: 'var(--f-rot)' }}>
                            <ShieldOff size={13} /> Alles entziehen
                          </button>
                        </div>
                        <div style={{ fontSize: '0.7rem', color: C.muted, marginTop: 4, lineHeight: 1.5 }}>
                          „Datenraum entziehen" setzt auf die Stufe nach der Unterschrift zurück. Exposé und Q&amp;A
                          bleiben dann offen, weil sie daran hängen. „Alles entziehen" schliesst beides mit.
                        </div>

                      </div>
                      {/* v0.504: Der per Mail unterschriebene NDA bekommt einen Platz.
                          Er steht direkt unter der Ampel, weil er genau den ersten
                          Schritt erfüllt, an dem sie sonst stehen bleibt. */}
                      <NdaHochlegen
                        projectId={d.project_id}
                        partyId={d.party_id}
                        contactId={contactId}
                        kontakt={k}
                        firma={((data.current || [])[0] || {}).name || ''}
                        onFertig={load}
                        show={show} />

                      {/* Namensnennung (Demasking): Klarname bewusst freigeben */}
                      <div style={{ marginTop: '0.6rem' }}>
                        <div style={LBL}>Namensnennung</div>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6, fontSize: '0.8rem', color: C.text, cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={d.identity_revealed === 1}
                            onChange={e => {
                              if (e.target.checked && !window.confirm('Klarname für diesen Interessenten freigeben? Der Schritt wird protokolliert.')) return;
                              setPartyField(d.party_id, { identity_revealed: e.target.checked });
                            }} />
                          {d.identity_revealed === 1
                            ? <span style={{ color: 'var(--f-gut)', fontWeight: 700 }}>Klarname freigegeben</span>
                            : 'anonym (Klarname gesperrt)'}
                        </label>
                      </div>
                      {d.next_step && <div style={{ fontSize: '0.75rem', color: C.muted, marginTop: '0.5rem' }}>→ {d.next_step}</div>}
                      <button
                        onClick={() => setTplFor({ id: d.project_id, codename: d.codename })}
                        disabled={blocked || !k.email}
                        style={{ ...btn(blocked || !k.email), marginTop: '0.6rem' }}>
                        <FileText size={13} /> Prozess-Mail senden
                      </button>
                    </div>
                  ))}
                </>
              )}

              {tab === 'konversation' && (
                <div>
                  {/* Korrespondenz aus Phalanx OS (v0.454). Live geholt, nicht
                      gespeichert: Was nicht gespeichert wird, muss auch nicht
                      geloescht werden. */}
                  <div style={{ marginBottom: '1rem' }}>
                    <Korrespondenz C={C} pfad={`/admin/contacts/${contactId}/korrespondenz`} />
                  </div>

                  {/* Hierher verschoben (v0.452). Der Kasten stand unter
                      „Wiedervorlagen", und dort sucht ihn niemand: Wer eine
                      eingegangene Antwort festhalten will, geht in die
                      Konversation. Eine Funktion am falschen Ort gilt als
                      nicht vorhanden. */}
                  {/* Eingegangene Antwort erfassen (funktioniert auch ohne BCC-Ingest) */}
                  <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 10, padding: '0.8rem', marginBottom: '1rem' }}>
                    <div style={{ ...LBL, display: 'flex', alignItems: 'center', gap: 5, marginBottom: 6 }}>
                      <Inbox size={12} /> Antwort des Kontakts erfassen
                    </div>
                    <input value={replySubject} onChange={e => setReplySubject(e.target.value)}
                      placeholder="Betreff (enthält der Betreff den Mandats-Codenamen, wird das Mandat automatisch erkannt)"
                      style={{ ...IN, marginBottom: 5 }} />
                    <textarea value={reply} onChange={e => setReply(e.target.value)} rows={4}
                      placeholder="Text der Antwort einfügen…"
                      style={{ ...IN, resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.5 }} />
                    <button onClick={logReply} disabled={reply.trim().length < 3} style={{ ...btn(reply.trim().length < 3), marginTop: 6 }}>
                      <Check size={13} /> Antwort erfassen
                    </button>
                    <div style={{ fontSize: '0.7rem', color: C.muted, marginTop: 6, lineHeight: 1.5 }}>
                      Stoppt laufende Erinnerungen, zieht den Funnel auf „Rückmeldung" und legt eine Wiedervorlage in zwei Tagen an.
                    </div>
                  </div>
                  {messages.length === 0 ? (
                    <div style={{ color: C.muted, fontSize: '0.85rem', padding: '0.5rem 0' }}>
                      Noch keine E-Mail-Konversation. Ausgehende Nachrichten und eingegangene Antworten erscheinen hier als Verlauf.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '0.9rem' }}>
                      {messages.map(m => {
                        const out = m.direction === 'out';
                        return (
                          <div key={m.id} style={{ display: 'flex', justifyContent: out ? 'flex-end' : 'flex-start' }}>
                            <div style={{ maxWidth: '82%', background: out ? 'var(--f-tinte)' : 'var(--f-papier)', color: out ? 'var(--f-papier)' : C.text, border: `1px solid ${out ? 'var(--f-tinte)' : C.border}`, borderRadius: 10, padding: '0.55rem 0.7rem' }}>
                              <div style={{ fontSize: '0.66rem', opacity: 0.8, marginBottom: 2 }}>
                                {out ? 'Gesendet' : 'Eingegangen'}{m.codename ? ` · ${m.codename}` : ''} · {fmt(m.sent_at || m.created_at)}
                              </div>
                              {m.subject && <div style={{ fontWeight: 700, fontSize: '0.8rem', marginBottom: 2 }}>{m.subject}</div>}
                              <div style={{ fontSize: '0.8rem', lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{m.body || ''}</div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {/* Inline-Antwort senden */}
                  {blocked ? (
                    <div style={{ fontSize: '0.78rem', color: 'var(--f-rot)' }}>Für diesen Kontakt liegt ein Widerspruch vor, es wird nicht angeschrieben.</div>
                  ) : !k.email ? (
                    <div style={{ fontSize: '0.78rem', color: C.muted }}>Keine E-Mail-Adresse hinterlegt.</div>
                  ) : (
                    <div style={{ border: `1px solid ${C.border}`, borderRadius: 10, padding: '0.7rem', background: C.bg }}>
                      <input value={convSubject} onChange={e => setConvSubject(e.target.value)} placeholder="Betreff"
                        style={{ ...IN, marginBottom: 6 }} />
                      <textarea value={convReply} onChange={e => setConvReply(e.target.value)} rows={3} placeholder="Antwort schreiben…"
                        style={{ ...IN, resize: 'vertical' }} />
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6, gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.68rem', color: C.muted }}>
                          Antwort geht an {k.email}. Eingegangene Antworten erscheinen automatisch, sobald der Mailempfang eingerichtet ist.
                        </span>
                        <button onClick={sendConvReply} disabled={convBusy} style={{ ...btn(false), color: 'var(--f-gut)', borderColor: 'var(--f-linie-stark)' }}>
                          <Send size={13} /> {convBusy ? 'Sendet…' : 'Senden'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {tab === 'aufgaben' && (
                <>

                  {/* Wiedervorlagen */}
                  <div style={{ display: 'flex', gap: 5, marginBottom: '0.8rem' }}>
                    <input value={taskTitle} onChange={e => setTaskTitle(e.target.value)} placeholder="Neue Wiedervorlage…" style={{ ...IN, flex: 1 }} />
                    <input type="date" value={taskDue} onChange={e => setTaskDue(e.target.value)} style={{ ...IN, width: 140 }} />
                    <button onClick={addTask} disabled={!taskTitle.trim()} style={btn(!taskTitle.trim())}><Plus size={13} /></button>
                  </div>
                  {!(data.tasks || []).length && <div style={{ color: C.muted, fontSize: '0.85rem' }}>Keine offenen Wiedervorlagen.</div>}
                  {(data.tasks || []).map(t => (
                    <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 8, border: `1px solid ${C.border}`, borderRadius: 8, padding: '0.6rem 0.7rem', marginBottom: '0.4rem' }}>
                      <button onClick={() => doneTask(t.id)} title="Erledigt" style={{
                        width: 18, height: 18, borderRadius: 5, border: `1.5px solid ${C.border}`, background: 'var(--f-papier)', cursor: 'pointer', flexShrink: 0,
                      }} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: '0.82rem', fontWeight: 700, color: C.text }}>{t.title}</div>
                        <div style={{ fontSize: '0.7rem', color: C.muted }}>
                          {t.due_on ? `fällig ${new Date(t.due_on).toLocaleDateString('de-DE')}` : 'ohne Frist'}
                          {t.source === 'reply' && ' · aus eingegangener Antwort'}
                        </div>
                      </div>
                    </div>
                  ))}
                </>
              )}

              {tab === 'aktivitaet' && (
                <>
                  {!(data.activity || []).length && <div style={{ color: C.muted, fontSize: '0.85rem' }}>Noch keine Aktivitäten erfasst.</div>}
                  {(data.activity || []).map((e, i) => (
                    <div key={i} style={{ display: 'flex', gap: 10, paddingBottom: '0.85rem' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                        <div style={{ width: 9, height: 9, borderRadius: '50%', background: EVENT_COLOR[e.type] || C.muted, marginTop: 4, flexShrink: 0 }} />
                        {i < data.activity.length - 1 && <div style={{ width: 1, flex: 1, background: C.border, marginTop: 3 }} />}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '0.82rem', fontWeight: 700, color: C.text }}>{e.label}</div>
                        {e.detail && <div style={{ fontSize: '0.74rem', color: C.muted, marginTop: 1 }}>{e.detail}</div>}
                        <div style={{ fontSize: '0.68rem', color: 'var(--f-leiser)', marginTop: 1 }}>{fmt(e.ts)}</div>
                      </div>
                    </div>
                  ))}
                </>
              )}
            </div>
          </>
        )}
        {tplFor && (
          <TemplateSendModal
            project={tplFor}
            contactIds={[contactId]}
            onClose={() => setTplFor(null)}
            onSent={(r) => { setTplFor(null); load(); show(r.sent ? 'Prozess-Mail versendet ✓' : 'Nicht versendet (Widerspruch?)'); }}
            show={show}
          />
        )}
      </div>
    </div>
  );
}

function Badge({ children, bg, icon }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, background: bg, color: 'var(--f-papier)', padding: '0.12rem 0.45rem', borderRadius: 10, fontWeight: 700 }}>
      {icon}{children}
    </span>
  );
}

const btn = (disabled) => ({
  display: 'inline-flex', alignItems: 'center', gap: 5,
  background: 'var(--f-papier)', color: disabled ? 'var(--f-linie-stark)' : C.navy,
  border: `1.5px solid ${disabled ? C.border : C.border}`, borderRadius: 8,
  padding: '0.42rem 0.8rem', fontSize: '0.78rem', fontWeight: 700,
  cursor: disabled ? 'default' : 'pointer',
});
