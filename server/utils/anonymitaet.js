// ─────────────────────────────────────────────────────────────────────────────
// Ist dieses Exposé anonym? (v0.538)
//
// Anlass, wörtlich: „Expose darf in Zukunft nur noch anonym sein." Der Satz
// fiel, nachdem eine Unterzeichnerin das Exposé von FARADAY gelesen hatte, bei
// der sich hinterher herausstellte, dass sie bei einem Marktteilnehmer
// angestellt ist. Sie hat nichts verletzt. Das Exposé hat ihr alles gesagt.
//
// Bis hierher gab es vor dem Veröffentlichen ein Häkchen: „Anonymisierung
// bestätigt". Ein Häkchen prüft nichts. Es verschiebt die Verantwortung auf
// den, der es setzt, und das ist bei fünfzig Abschnitten um elf Uhr abends
// keine Prüfung, sondern eine Unterschrift ins Blaue.
//
// Diese Datei prüft stattdessen, und zwar beides, worum es geht:
//
//   1. Personen. Namen aus dem Kontaktbestand dieses Mandats, dazu die
//      Muster, die fast immer eine Person bezeichnen. Das kann utils/klarnamen
//      schon; es wird hier benutzt und nicht nachgebaut.
//   2. Die Identität des Unternehmens. Firmenname samt Rechtsform und den
//      Namensbestandteilen, der Ort, die Web-Adresse, und der echte
//      Projektname aus Phalanx OS. Letzterer ist der unauffälligste und
//      zugleich verräterischste: Er steht in keiner Oberfläche, wandert aber
//      beim Abschreiben leicht in einen Abschnitt.
//
// Was hier bewusst NICHT passiert: raten. Kundennamen etwa lassen sich ohne
// Vergleichsliste nicht von anderen Eigennamen unterscheiden, und eine Prüfung
// mit Falschmeldungen wird nach einer Woche weggeklickt. Gefunden wird nur,
// was das System ohnehin weiss.
//
// Und ebenfalls nicht: automatisch ändern. Jeder Fund trägt seine Quelle und
// geht damit durch dieselbe Strecke zum Schwärzen wie der Klarnamenbericht.
// ─────────────────────────────────────────────────────────────────────────────

const { pruefeText, normal, escapeRegex } = require('./klarnamen');
const { vorschlagFuer } = require('./schwaerzen');

// Rechtsformen und Zusätze, die für sich genommen nichts verraten. „GmbH" in
// einem Exposé zu melden wäre Lärm.
const RECHTSFORMEN = new Set([
  'gmbh', 'co', 'kg', 'ag', 'se', 'ohg', 'gbr', 'ug', 'mbh', 'kgaa', 'ev',
  'holding', 'group', 'gruppe', 'company', 'limited', 'ltd', 'inc', 'und',
]);

/** Aus „Meier Elektrotechnik GmbH & Co. KG" die Teile machen, die etwas sagen. */
function firmenteile(name) {
  const ganz = String(name || '').trim();
  if (!ganz) return [];
  const teile = new Set();
  teile.add(ganz);
  // Ohne Rechtsform, das ist die Form, in der ein Unternehmen im Text steht.
  // Das „& Co." braucht einen eigenen Griff: Vor dem Et-Zeichen steht keine
  // Wortgrenze, deshalb lief es durch und „Meier Elektrotechnik & Co." blieb
  // als eigener Suchbegriff stehen (gefunden im Pruefstand).
  const ohne = ganz
    .replace(/&\s*Co\.?/gi, ' ')
    .replace(/\b(GmbH|AG|SE|KG|OHG|GbR|UG|mbH|KGaA|e\.?\s?V\.?|Ltd\.?|Inc\.?)\b/gi, ' ')
    .replace(/\s{2,}/g, ' ').trim().replace(/[,&.]+$/, '').trim();
  // Und wenn davon nur noch eine Rechtsform uebrig ist, wie bei der
  // „Holding GmbH", dann sagt dieser Rest nichts und darf nicht gesucht werden.
  if (ohne && ohne !== ganz && !RECHTSFORMEN.has(normal(ohne))) teile.add(ohne);
  for (const wort of ganz.split(/[\s,&.]+/)) {
    if (wort.length >= 5 && !RECHTSFORMEN.has(normal(wort))) teile.add(wort);
  }
  return [...teile];
}

/** Aus einer Web-Adresse den Teil, der im Text auftaucht. */
function webteile(web) {
  const roh = String(web || '').trim();
  if (!roh) return [];
  const ohne = roh.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/.*$/, '').trim();
  if (!ohne || ohne.length < 4) return [];
  const teile = new Set([ohne]);
  const kern = ohne.split('.')[0];
  if (kern && kern.length >= 5) teile.add(kern);
  return [...teile];
}

/**
 * Was dieses Mandat identifizierbar macht, aus dem, was das System weiss.
 */
async function identifizierendeAngaben(db, projectId) {
  const lies = async (sql, p) => db.all(sql, p).catch(() => []);
  const projekt = await db.get('SELECT * FROM projects WHERE id = ?', [projectId]).catch(() => null);

  const personen = await lies(
    `SELECT DISTINCT c.first_name, c.last_name, dp.party_role
       FROM crm_deal_parties dp JOIN crm_contacts c ON c.id = dp.contact_id
      WHERE dp.project_id = ? AND c.anonymized_at IS NULL`, [projectId]);
  const mitglieder = await lies(
    `SELECT DISTINCT u.first_name, u.last_name
       FROM project_members m JOIN users u ON u.id = m.user_id
      WHERE m.project_id = ?`, [projectId]);

  // Die Zielgesellschaft: über die Partei, die am Mandat als Verkäufer oder
  // Zielunternehmen hängt. Mehrere sind möglich, etwa bei einer Gruppe.
  const firmen = await lies(
    `SELECT DISTINCT co.id, co.name, co.city, co.ort, co.website
       FROM crm_deal_parties dp JOIN crm_companies co ON co.id = dp.company_id
      WHERE dp.project_id = ?
        AND (dp.party_role IS NULL OR dp.party_role IN ('seller', 'target', 'verkaeufer', 'zielunternehmen'))`,
    [projectId]);

  return { projekt, personen, mitglieder, firmen };
}

/**
 * Ein Exposé prüfen.
 *
 * @returns {{funde: Array, zahlen: object, angaben: object}}
 */
async function pruefeExpose(db, projectId) {
  const angaben = await identifizierendeAngaben(db, projectId);
  const { projekt, personen, mitglieder, firmen } = angaben;

  const ex = await db.get('SELECT id, keyfacts_json, sections_json FROM exposes WHERE project_id = ?', [projectId])
    .catch(() => null);
  if (!ex) return { funde: [], zahlen: { gesamt: 0, personen: 0, unternehmen: 0 }, angaben, expose: null };

  // Die Felder des Exposés, jedes mit seiner Quelle, damit ein Fund später
  // ersetzt werden kann.
  const felder = [];
  try {
    for (const [schluessel, wert] of Object.entries(JSON.parse(ex.keyfacts_json || '{}'))) {
      if (wert && String(wert).trim()) {
        felder.push({ bereich: 'Eckdaten', feld: schluessel, text: String(wert),
          quelle: { tabelle: 'exposes', id: ex.id, spalte: 'keyfacts_json', pfad: schluessel } });
      }
    }
  } catch { /* ungültiges JSON meldet der Klarnamenbericht */ }
  try {
    JSON.parse(ex.sections_json || '[]').forEach((sec, i) => {
      if (sec && sec.body && String(sec.body).trim()) {
        felder.push({ bereich: 'Abschnitt', feld: sec.title || sec.key || `Abschnitt ${i + 1}`, text: String(sec.body),
          quelle: { tabelle: 'exposes', id: ex.id, spalte: 'sections_json', pfad: String(i) } });
      }
    });
  } catch { /* dito */ }

  const bekanntePersonen = [
    ...personen.map((r) => `${r.first_name || ''} ${r.last_name || ''}`.trim()),
    ...mitglieder.map((r) => `${r.first_name || ''} ${r.last_name || ''}`.trim()),
  ].filter(Boolean);

  // Was das Unternehmen verrät, mit der Art des Fundes. Die Art steht dabei,
  // weil sie den Vorschlag bestimmt: Ein Firmenname wird zu „das Unternehmen",
  // ein Ort zu „der Standort", eine Web-Adresse verschwindet ersatzlos.
  const unternehmen = [];
  const merke = (wert, art, hinweis) => {
    const s = String(wert || '').trim();
    if (s.length >= 4) unternehmen.push({ wert: s, art, hinweis });
  };
  for (const f of firmen) {
    for (const t of firmenteile(f.name)) merke(t, 'firmenname', 'Name des Zielunternehmens');
    merke(f.city || f.ort, 'standort', 'Sitz des Zielunternehmens');
    for (const t of webteile(f.website)) merke(t, 'webadresse', 'Web-Adresse des Zielunternehmens');
  }
  // Der echte Projektname aus Phalanx OS steht in keiner Oberfläche, wandert
  // aber beim Abschreiben leicht in einen Abschnitt.
  if (projekt && projekt.phalanx_projekt_name) {
    for (const t of firmenteile(projekt.phalanx_projekt_name)) merke(t, 'projektname', 'Echter Projektname aus Phalanx OS');
  }

  const funde = [];
  for (const f of felder) {
    // 1. Personen, mit der bestehenden Prüfung.
    for (const fund of pruefeText(f.text, bekanntePersonen)) {
      funde.push({ bereich: f.bereich, feld: f.feld, quelle: f.quelle, gruppe: 'person', ...fund });
    }
    // 2. Die Identität des Unternehmens.
    for (const u of unternehmen) {
      let re;
      try { re = new RegExp(`\\b${escapeRegex(u.wert).replace(/\\?\s+/g, '\\s+')}\\b`, 'gi'); }
      catch { continue; }
      let m;
      while ((m = re.exec(f.text)) !== null) {
        funde.push({
          bereich: f.bereich, feld: f.feld, quelle: f.quelle, gruppe: 'unternehmen',
          art: u.art, treffer: m[0], hinweis: u.hinweis, position: m.index,
          umgebung: `…${f.text.slice(Math.max(0, m.index - 45), m.index + m[0].length + 45).replace(/\s+/g, ' ')}…`,
        });
      }
    }
  }

  // ── Was mit Absicht dasteht, meldet sich nicht jedes Mal (v0.539) ────────
  //
  // Manche Nennungen gehören hinein, etwa der Name der Beratung. Ohne diesen
  // Filter fragt die Prüfung bei jeder Veröffentlichung erneut danach, und
  // eine Meldung, die immer dasselbe sagt, wird weggeklickt. Genau dann
  // übersieht man die eine, die wirklich zählt.
  const gewollt = new Set((await db.all(
    `SELECT spalte, COALESCE(pfad, '') AS pfad, lower(treffer) AS treffer
       FROM schwaerzungen
      WHERE project_id = ? AND status = 'gewollt' AND zurueckgenommen_am IS NULL
        AND quelle_tabelle = 'exposes'`, [projectId]).catch(() => []))
    .map((g) => `${g.spalte}:${g.pfad}:${g.treffer}`));

  // Dieselbe Stelle nur einmal, und bei Überschneidung der längere Treffer:
  // „Meier Elektrotechnik" und „Elektrotechnik" sind ein Fund, nicht zwei.
  const proStelle = new Map();
  for (const f of funde) {
    if (gewollt.has(`${f.quelle.spalte}:${f.quelle.pfad || ''}:${String(f.treffer).toLowerCase()}`)) continue;
    const schluessel = `${f.quelle.spalte}:${f.quelle.pfad || ''}:${f.position}`;
    const da = proStelle.get(schluessel);
    if (!da || String(f.treffer).length > String(da.treffer).length) proStelle.set(schluessel, f);
  }
  // Je Fund ein Vorschlag, in der Sprache des Feldes und in der Rolle der
  // Person. Beim Verkäufer heisst es „der Inhaber", bei uns „die Beratung"
  // (v0.539). Der Vorschlag ist ein Vorschlag und kein Automatismus; geändert
  // wird er im Dialog.
  const rollen = new Map();
  for (const r of personen) {
    for (const teil of [`${r.first_name || ''} ${r.last_name || ''}`.trim(), r.first_name, r.last_name]) {
      const s = normal(teil);
      if (s && !rollen.has(s)) rollen.set(s, r.party_role);
    }
  }
  for (const r of mitglieder) {
    for (const teil of [`${r.first_name || ''} ${r.last_name || ''}`.trim(), r.first_name, r.last_name]) {
      const s = normal(teil);
      if (s && !rollen.has(s)) rollen.set(s, 'beratung');
    }
  }
  const sauber = [...proStelle.values()]
    .map((f) => ({ ...f, vorschlag: vorschlagFuer({ art: f.art, rolle: rollen.get(normal(f.treffer)), spalte: f.quelle.spalte }) }))
    .sort((a, b) => a.position - b.position);

  return {
    funde: sauber,
    zahlen: {
      gesamt: sauber.length,
      personen: sauber.filter((f) => f.gruppe === 'person').length,
      unternehmen: sauber.filter((f) => f.gruppe === 'unternehmen').length,
    },
    angaben,
    expose: { id: ex.id },
  };
}

module.exports = { pruefeExpose, identifizierendeAngaben, firmenteile, webteile, RECHTSFORMEN };
