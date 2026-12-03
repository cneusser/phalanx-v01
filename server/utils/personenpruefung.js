// ─────────────────────────────────────────────────────────────────────────────
// Wer ist das, und darf der das sehen? (v0.522)
//
// Anlass, wörtlich: „Frau Rutka, scheint bei der Nürnberg Messe zu arbeiten.
// Das darf eigentlich nicht passieren. Ich hätte Sie nicht freischalten
// dürfen."
//
// Das ist der teuerste Fehler, den diese Plattform zulassen kann. Ein Name aus
// dem Datenraum lässt sich zurückholen, ein Wettbewerber, der die Kundenliste
// gelesen hat, nicht. Und anders als beim NDA gibt es hier keine Urkunde, die
// hinterher beweist, dass man sorgfältig war.
//
// ── Warum mit Websuche und nicht ohne ────────────────────────────────────────
//
// Ein Sprachmodell ohne Zugang zum Netz kennt Frau Rutka nicht. Gefragt, wo sie
// arbeitet, schreibt es trotzdem etwas hin, und zwar etwas Plausibles. Bei
// einer Firma ist das meist harmlos. Bei einer namentlich genannten
// Privatperson ist es das Gegenteil: Eine erfundene Behauptung würde
// festgeschrieben und wäre der Grund, jemandem den Zugang zu verweigern.
//
// Deshalb läuft diese Prüfung ausschliesslich über die Websuche der
// Anthropic-Schnittstelle, und es gilt eine harte Regel: Was keine Fundstelle
// hat, kommt nicht ins Ergebnis. Lieber ein leeres Ergebnis mit dem Satz „dazu
// wurde nichts gefunden" als eine Angabe, der man nicht nachgehen kann.
//
// ── Was diese Prüfung nicht ist ──────────────────────────────────────────────
//
// Sie ist keine Auskunftei und keine Bewertung. Sie sammelt öffentlich
// auffindbare berufliche Angaben, die für eine einzige Frage zählen: Steht
// diese Person dem Mandat so nahe, dass sie die Unterlagen nicht sehen sollte.
// Alles andere, was die Suche nebenbei zutage fördert, gehört nicht in eine
// Kontaktakte und wird im Auftrag ausdrücklich ausgeschlossen.
//
// Entschieden wird am Ende von einem Menschen. Die Prüfung liefert Material,
// kein Urteil, und sie sperrt nichts.
// ─────────────────────────────────────────────────────────────────────────────

const SCHLUESSEL = () => process.env.ANREICHERUNG_SCHLUESSEL || '';

// ── Nicht dasselbe Modell wie für Feldvorschläge (v0.523) ────────────────────
//
// Die erste Fassung griff auf ANREICHERUNG_MODELL zurück, wenn PRUEFUNG_MODELL
// fehlte. In der Produktion stand dort `claude-haiku-5-5`, und damit lief der
// erste echte Lauf: nichts gefunden, keine einzige Fundstelle.
//
// Das war kein Zufall. Haiku ist für die Aufgabe gewählt worden, für die es
// gedacht ist: eine Branche zu einer bekannten Firma vorschlagen, kurz und
// billig. Eine Recherche über mehrere Suchläufe, bei der jede Angabe belegt
// und jede Namensgleichheit angezweifelt werden muss, ist eine andere Arbeit.
//
// Deshalb erbt diese Prüfung das Modell nicht mehr. Entweder steht
// PRUEFUNG_MODELL ausdrücklich da, oder es gilt der Standard hier.
const MODELL = () => process.env.PRUEFUNG_MODELL || 'claude-sonnet-5-5';

/**
 * Ist die Prüfung einsatzbereit?
 *
 * Sie verlangt einen Anthropic-Schlüssel, weil nur dort die Websuche an der
 * Schnittstelle hängt. Mit einem OpenAI-Schlüssel bleibt der Knopf aus, statt
 * auf ein Modell ohne Netz auszuweichen und zu raten.
 */
function einsatzbereit() {
  const s = SCHLUESSEL();
  return !!s && s.startsWith('sk-ant-');
}

const AUFTRAG = `Du prüfst für ein M&A-Beratungshaus, ob eine Person Zugang zu vertraulichen
Verkaufsunterlagen eines Unternehmens erhalten darf. Du recherchierst ausschliesslich mit der
Websuche.

Gesucht sind nur beruflich öffentliche Angaben:
- aktueller Arbeitgeber und Funktion
- Branche dieses Arbeitgebers
- frühere Arbeitgeber, soweit sie für eine Nähe zur Branche sprechen
- ob die Person für Presse, Verband, Messe, Behörde oder Beratung tätig ist

Strenge Regeln:
1. Jede Angabe braucht eine Fundstelle mit vollständiger Adresse. Ohne Fundstelle gibst du die
   Angabe nicht aus, auch wenn du meinst, sie zu wissen.
2. Bist du nicht sicher, dass die gefundene Person dieselbe ist, sagst du das und gibst die
   Angabe nicht als gesichert aus. Namensgleichheit ist kein Beleg.
3. Findest du nichts, ist das ein gültiges Ergebnis. Schreibe dann nichts hin.
4. Keine privaten Angaben: nichts zu Gesundheit, Familie, Religion, politischer Haltung,
   Vermögen, Herkunft oder Strafsachen. Auch dann nicht, wenn du es findest.
5. Du bewertest nicht und empfiehlst nicht. Du sammelst.

Antworte ausschliesslich mit JSON in dieser Form:
{"arbeitgeber": "...", "funktion": "...", "branche": "...", "rolle": "unternehmen|presse|verband|messe|behoerde|beratung|unbekannt",
 "sicherheit": "sicher|unsicher|nichts gefunden",
 "beobachtungen": ["kurzer Satz mit Tatsache", "..."],
 "fundstellen": [{"titel": "...", "url": "https://..."}]}
Felder ohne belegte Angabe lässt du weg.`;

/** Was die Plattform selbst schon weiss, als Ausgangspunkt für die Suche. */
function beschreibung(kontakt = {}, mandat = {}) {
  const zeilen = [
    `Name: ${[kontakt.first_name, kontakt.last_name].filter(Boolean).join(' ')}`,
    kontakt.email ? `E-Mail: ${kontakt.email}` : null,
    kontakt.company ? `Angegebene Firma: ${kontakt.company}` : null,
    kontakt.position ? `Angegebene Position: ${kontakt.position}` : null,
    kontakt.city ? `Ort: ${kontakt.city}` : null,
    mandat.industry ? `Branche des Mandats: ${mandat.industry}` : null,
    mandat.region ? `Region des Mandats: ${mandat.region}` : null,
  ].filter(Boolean);
  return zeilen.join('\n');
}

/**
 * Den JSON-Block aus der Antwort holen (v0.523).
 *
 * Die erste Fassung nahm alles zwischen der ersten und der letzten
 * geschweiften Klammer. Beim ersten echten Lauf scheiterte sie: Nach einer
 * Websuche antwortet das Modell nicht mit nacktem JSON, sondern mit Fliesstext
 * darum herum, und darin stehen weitere Klammern.
 *
 * Jetzt wird von hinten gesucht und nach Klammern gezählt, bis ein Block
 * aufgeht. Von hinten, weil das Ergebnis am Ende steht und die Überlegungen
 * davor.
 */
function ohneZaun(text) {
  const t = String(text || '').trim();
  try { JSON.parse(t); return t; } catch { /* dann der harte Weg */ }

  for (let ende = t.lastIndexOf('}'); ende >= 0; ende = t.lastIndexOf('}', ende - 1)) {
    let tiefe = 0;
    for (let i = ende; i >= 0; i--) {
      if (t[i] === '}') tiefe += 1;
      else if (t[i] === '{') {
        tiefe -= 1;
        if (tiefe === 0) {
          const block = t.slice(i, ende + 1);
          try { JSON.parse(block); return block; } catch { break; }
        }
      }
    }
  }
  return t;
}

/**
 * Die Fundstellen aus der Suche selbst, nicht aus der Behauptung des Modells.
 *
 * Die Schnittstelle liefert die tatsächlich aufgerufenen Seiten in eigenen
 * Blöcken. Das ist die bessere Quelle: Was das Modell als Fundstelle angibt,
 * ist eine Angabe, was hier steht, ist ein Protokoll.
 */
function fundstellenAusSuche(content = []) {
  const raus = [];
  for (const block of content || []) {
    if (!block || block.type !== 'web_search_tool_result') continue;
    for (const t of (Array.isArray(block.content) ? block.content : [])) {
      if (t && t.url) raus.push({ titel: t.title || t.url, url: t.url });
    }
  }
  return raus;
}

/**
 * Eine Person prüfen.
 *
 * @returns {Promise<{ok: boolean, grund?: string, ergebnis?: object, roh?: string}>}
 */
async function pruefe({ kontakt, mandat, zeitgrenze = 90000 } = {}) {
  if (!einsatzbereit()) {
    return { ok: false, grund: 'Für die Personenprüfung ist kein Anthropic-Schlüssel eingerichtet. '
      + 'Ohne Websuche würde das Modell raten, und das wäre bei einer namentlich genannten Person '
      + 'schlimmer als keine Prüfung.' };
  }
  const name = [kontakt && kontakt.first_name, kontakt && kontakt.last_name].filter(Boolean).join(' ').trim();
  if (!name) return { ok: false, grund: 'Ohne Namen lässt sich nichts suchen.' };

  const steuerung = new AbortController();
  const uhr = setTimeout(() => steuerung.abort(), zeitgrenze);
  let antwort;
  try {
    antwort = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: steuerung.signal,
      headers: {
        'x-api-key': SCHLUESSEL(),
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: MODELL(),
        max_tokens: 3000,
        system: AUFTRAG,
        // Die Websuche der Schnittstelle. Ohne sie gäbe es diese Funktion
        // nicht, siehe Kopf dieser Datei.
        tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 6 }],
        messages: [{ role: 'user', content: beschreibung(kontakt, mandat) }],
      }),
    });
  } catch (e) {
    clearTimeout(uhr);
    return { ok: false, grund: e.name === 'AbortError'
      ? 'Die Suche hat zu lange gedauert und wurde abgebrochen.'
      : `Die Suche war nicht erreichbar: ${e.message}` };
  }
  clearTimeout(uhr);

  const roh = await antwort.text();
  if (!antwort.ok) {
    return { ok: false, grund: `Die Suche wurde abgewiesen (HTTP ${antwort.status}): ${roh.slice(0, 300)}` };
  }

  let daten;
  try { daten = JSON.parse(roh); } catch { return { ok: false, grund: 'Die Antwort war kein JSON.' }; }

  // Der Text steht in den Blöcken vom Typ `text`; die Suchblöcke dazwischen
  // werden übersprungen.
  const text = (daten.content || []).filter((b) => b && b.type === 'text').map((b) => b.text).join('\n');
  const gesucht = fundstellenAusSuche(daten.content);

  let ergebnis;
  try { ergebnis = JSON.parse(ohneZaun(text)); }
  catch {
    // v0.523: Ein unlesbares Ergebnis ist kein Totalausfall mehr. Die Seiten,
    // die die Suche aufgerufen hat, stehen im Protokoll der Schnittstelle und
    // sind auch ohne JSON brauchbar: Sie können sie selbst ansehen.
    if (gesucht.length) {
      return { ok: true, modell: MODELL(), stop: daten.stop_reason || null,
        ergebnis: saubern({ sicherheit: 'unsicher', fundstellen: gesucht,
          beobachtungen: ['Die Suche hat Seiten gefunden, das Ergebnis liess sich aber nicht auswerten. '
            + 'Bitte die Fundstellen selbst ansehen.'] }) };
    }
    return { ok: false, grund: 'Das Ergebnis liess sich nicht lesen.', roh: text.slice(0, 500) };
  }

  // Was das Modell nennt und was die Suche wirklich aufgerufen hat, wird
  // zusammengeführt. Doppelte Adressen fallen dabei weg.
  const alle = [...(Array.isArray(ergebnis.fundstellen) ? ergebnis.fundstellen : []), ...gesucht];
  const gesehen = new Set();
  ergebnis.fundstellen = alle.filter((f) => {
    const u = String((f && f.url) || '').toLowerCase();
    if (!u || gesehen.has(u)) return false;
    gesehen.add(u);
    return true;
  });

  return { ok: true, ergebnis: saubern(ergebnis), modell: MODELL(), stop: daten.stop_reason || null };
}

/**
 * Das Ergebnis auf das beschränken, was hineingehört.
 *
 * Die Regeln stehen im Auftrag, aber ein Auftrag ist eine Bitte. Was hier nicht
 * durchkommt, steht auch dann nicht in der Akte, wenn das Modell es geliefert
 * hat. Besonders gilt das für die Fundstellen: Eine Angabe ohne Beleg ist genau
 * das, was diese Prüfung vermeiden soll.
 */
function saubern(r = {}) {
  const text = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
  const fundstellen = (Array.isArray(r.fundstellen) ? r.fundstellen : [])
    .map((f) => ({ titel: text(f && f.titel, 200), url: text(f && f.url, 500) }))
    .filter((f) => f.url && /^https?:\/\//i.test(f.url))
    .slice(0, 12);

  const ROLLEN = ['unternehmen', 'presse', 'verband', 'messe', 'behoerde', 'beratung', 'unbekannt'];
  const SICHER = ['sicher', 'unsicher', 'nichts gefunden'];

  return {
    arbeitgeber: fundstellen.length ? text(r.arbeitgeber, 160) : null,
    funktion: fundstellen.length ? text(r.funktion, 160) : null,
    branche: fundstellen.length ? text(r.branche, 120) : null,
    rolle: ROLLEN.includes(String(r.rolle || '').toLowerCase()) ? String(r.rolle).toLowerCase() : 'unbekannt',
    // Ohne Beleg gibt es keine Sicherheit. Das Modell schreibt auch dann
    // „sicher", wenn es keine einzige Fundstelle geliefert hat, und das ist
    // die Angabe, der man in einer Akte am schnellsten glaubt.
    sicherheit: !fundstellen.length ? 'nichts gefunden'
      : (SICHER.includes(String(r.sicherheit || '').toLowerCase())
        ? String(r.sicherheit).toLowerCase() : 'unsicher'),
    beobachtungen: (Array.isArray(r.beobachtungen) ? r.beobachtungen : [])
      .map((b) => text(b, 300)).filter(Boolean).slice(0, 8),
    fundstellen,
  };
}

/**
 * Was an diesem Ergebnis auffällt, in einem Satz.
 *
 * Bewusst nur beschreibend. Ob eine Messegesellschaft bei diesem Mandat ein
 * Problem ist, weiss die Plattform nicht: Bei einem Messebauer wäre sie der
 * natürliche Käufer. Der Satz sagt, was dasteht, und überlässt den Schluss dem
 * Menschen, der das Mandat kennt.
 */
function auffaelligkeit(ergebnis = {}, kontakt = {}) {
  const hinweise = [];
  if (ergebnis.rolle && !['unternehmen', 'unbekannt'].includes(ergebnis.rolle)) {
    const WORT = { presse: 'Presse', verband: 'einem Verband', messe: 'einer Messegesellschaft',
      behoerde: 'einer Behörde', beratung: 'einer Beratung' };
    hinweise.push(`Die Suche ordnet die Person ${WORT[ergebnis.rolle] || ergebnis.rolle} zu.`);
  }
  const angegeben = String(kontakt.company || '').trim().toLowerCase();
  const gefunden = String(ergebnis.arbeitgeber || '').trim().toLowerCase();
  if (angegeben && gefunden && !gefunden.includes(angegeben) && !angegeben.includes(gefunden)) {
    hinweise.push(`Angegeben ist „${kontakt.company}", gefunden wurde „${ergebnis.arbeitgeber}".`);
  }
  if (!angegeben && gefunden) {
    hinweise.push(`Im Kontakt steht keine Firma, gefunden wurde „${ergebnis.arbeitgeber}".`);
  }
  if (ergebnis.sicherheit === 'unsicher') {
    hinweise.push('Die Suche ist sich nicht sicher, dass es dieselbe Person ist.');
  }
  return hinweise;
}

/**
 * Liegt für diese Person eine Prüfung vor, und wie ist sie ausgegangen? (v0.525)
 *
 * Anlass war die Erkenntnis nach dem Fall Rutka: Eine Prüfung, die man
 * anstossen kann, aber nicht muss, wird genau dann nicht angestossen, wenn man
 * es eilig hat. Und eilig hat man es bei einer Freigabe immer.
 *
 * Diese Funktion beantwortet die Frage an einer Stelle, damit die Freigabe und
 * die Kontaktakte dasselbe sagen. Sie entscheidet nichts: Sie sagt, was
 * vorliegt, und überlässt den Schluss dem Aufrufer.
 */
async function standFuer(db, { contactId = null, userId = null } = {}) {
  const leer = { geprueft: false, bewertung: null, wann: null, warnung:
    'Für diese Person liegt keine Personenprüfung vor.' };
  if (!contactId && !userId) return leer;

  const bedingung = [];
  const werte = [];
  if (contactId) { bedingung.push('p.contact_id = ?'); werte.push(contactId); }
  if (userId) { bedingung.push('p.user_id = ?'); werte.push(userId); }

  const z = await db.get(
    `SELECT p.* FROM personenpruefungen p
      WHERE ${bedingung.join(' OR ')} ORDER BY p.id DESC LIMIT 1`, werte).catch(() => null);
  if (!z) return leer;

  let ergebnis = null;
  try { ergebnis = z.ergebnis_json ? JSON.parse(z.ergebnis_json) : null; } catch { ergebnis = null; }

  // Eine Prüfung, die gescheitert ist, zählt nicht als Prüfung. Sonst wäre ein
  // Fehlversuch ein Freibrief, und das wäre der gefährlichste Ausgang.
  if (z.fehler) {
    return { geprueft: false, bewertung: null, wann: z.wann, fehler: z.fehler,
      warnung: `Die letzte Prüfung vom ${new Date(z.wann).toLocaleDateString('de-DE')} ist gescheitert: ${z.fehler}` };
  }

  const WARNUNG = {
    offen: 'Es liegt eine Personenprüfung vor, sie ist aber noch nicht bewertet.',
    bedenken: 'Die Personenprüfung ist mit Bedenken vermerkt.',
    abgelehnt: 'Die Personenprüfung wurde abgelehnt.',
  };

  return {
    geprueft: true,
    bewertung: z.bewertung,
    wann: z.wann,
    rolle: ergebnis ? ergebnis.rolle : null,
    arbeitgeber: ergebnis ? ergebnis.arbeitgeber : null,
    vermerk: z.vermerk || null,
    warnung: WARNUNG[z.bewertung] || null,
  };
}

module.exports = { pruefe, einsatzbereit, auffaelligkeit, saubern, beschreibung, AUFTRAG,
  ohneZaun, fundstellenAusSuche, MODELL, standFuer };
