// ─────────────────────────────────────────────────────────────────────────────
// Was würde dieser Upload im Datenraum anrichten? (v0.519)
//
// Anlass war ein Fehlgriff am 3. Dezember: Per Drag-and-drop landeten die
// Unterlagen von Cavendish im Datenraum von BEACON. 33 fremde Einträge, und
// bemerkt wurde es erst danach, von Hand. Gesehen hat sie niemand, aber das
// war Glück und kein Verdienst der Plattform.
//
// Dazu kamen drei Beobachtungen aus derselben Sitzung, wörtlich: „dass die
// Ordner nicht in der Ordnerstruktur übertragen werden, sondern einfach
// nebeneinander", „nicht sinnvoll, dass Ordnernamen mehrmals vergeben werden
// können", und „Es sollte nur die jeweiligen veränderten Dateien aktualisiert
// werden".
//
// Alle vier haben dieselbe Wurzel: Der Upload schreibt sofort und zeigt erst
// danach, was er getan hat. Diese Datei dreht das um. Sie vergleicht, was
// kommen soll, mit dem, was dasteht, und liefert einen Plan:
//
//   neu            gibt es im Zielordner noch nicht
//   unveraendert   gleicher Name, gleiche Prüfsumme, es gibt nichts zu tun
//   geaendert      gleicher Name, andere Prüfsumme, hier entscheidet ein Mensch
//
// Und sie beantwortet die Frage, die an diesem Tag gefehlt hat: Passt das
// überhaupt zu diesem Mandat? Wenn von zwanzig Oberordnern keiner im
// Datenraum vorkommt, ist das kein Beweis für einen Irrtum, aber es ist der
// Hinweis, den man sehen will, bevor man schreibt.
//
// Geschrieben wird hier nichts. Der Plan ist eine Auskunft.
// ─────────────────────────────────────────────────────────────────────────────

/** Pfad in seine Bestandteile, ohne Leerstellen und ohne führenden Schrägstrich. */
function teile(pfad) {
  return String(pfad == null ? '' : pfad).split('/').filter(Boolean);
}

/** Vergleichsform für Namen: Ein Ordner „Finanzen" ist derselbe wie „finanzen ". */
function schluessel(name) {
  return String(name == null ? '' : name).trim().toLowerCase();
}

// ── Die Nummer vor dem Ordnernamen gehoert zur Sortierung (v0.545) ──────────
//
// Anlass: Beim ersten vollstaendigen Upload des eigenen VDR stand anschliessend
// jeder der sieben Bereiche zweimal da. In der Liste sahen beide gleich aus,
// „Transaktion" und „Transaktion", und wer sie ansieht, haelt das fuer einen
// Fehler der Anzeige.
//
// Dahinter steckte eine alte Unstimmigkeit: Die Oberflaeche blendet ein
// fuehrendes „1 ", „2. " oder „3) " seit jeher aus, weil es eine
// Sortierhilfe ist und kein Teil des Namens. Verglichen wurde beim Anlegen
// aber mit Praefix. „1 Transaktion" vom Laufwerk fand deshalb das vorhandene
// „Transaktion" nicht, und es entstand ein zweiter Ordner mit demselben
// sichtbaren Namen.
//
// Was die Oberflaeche nicht zeigt, darf ueber Gleichheit nicht entscheiden.
// Diese Funktion ist ab jetzt die eine Stelle, die sagt, wann zwei
// ORDNER derselbe sind. Fuer Dateien gilt sie nicht: Dort kann eine Nummer
// den Unterschied zwischen zwei Unterlagen ausmachen.
// Erlaubt sind „1 ", „2. ", „3) ", „4 - " und „1.2 ". Eine Zahl, die ohne
// Leerzeichen am Namen klebt, bleibt dagegen stehen: „10_Bestand" ist ein
// Ordnername und kein nummeriertes „Bestand". Lieber ein Ordner zu viel als
// zwei verschiedene, die faelschlich zu einem werden.
const NUMMER_VORN = /^\s*\d+(\.\d+)*\s*[.)_-]?\s+/;

function ordnerSchluessel(name) {
  return schluessel(String(name == null ? '' : name).replace(NUMMER_VORN, ''));
}

/**
 * Nur die Ordner behalten, die wirklich leer sind (v0.519).
 *
 * Hier lag der Fehler, der die flachen Dubletten erzeugt hat. Der Upload kannte
 * zwei Quellen für dieselbe Wahrheit: die Pfade der Dateien und daneben eine
 * eigene Ordnerliste. Kam in der Ordnerliste ein blosser Name an, wo in den
 * Dateipfaden der volle Pfad stand, entstand derselbe Ordner zweimal, einmal
 * richtig eingehängt und einmal auf der Wurzel.
 *
 * Zwei Quellen für eine Wahrheit gehen irgendwann auseinander. Deshalb zählt ab
 * jetzt die Ordnerliste nur noch für Ordner, unter denen keine Datei liegt.
 * Alles andere ergibt sich aus den Dateipfaden selbst.
 */
function nurLeereOrdner(ordnerPfade = [], dateiPfade = []) {
  const ausDateien = new Set();                // vollständige Pfade
  const namenAusDateien = new Set();           // nur die letzten Namensteile
  for (const p of dateiPfade) {
    const t = teile(p);
    t.pop();                                   // der Dateiname selbst
    for (let i = 1; i <= t.length; i++) {
      ausDateien.add(t.slice(0, i).join('/').toLowerCase());
      namenAusDateien.add(String(t[i - 1]).trim().toLowerCase());
    }
  }
  const gesehen = new Set();
  const raus = [];
  for (const o of ordnerPfade) {
    const p = teile(o).join('/');
    if (!p) continue;
    const k = p.toLowerCase();
    if (ausDateien.has(k) || gesehen.has(k)) continue;

    // ── Der verlorene Pfad (v0.519) ───────────────────────────────────────
    //
    // Genau hier entstand am 3. Dezember die Dublette: In der Ordnerliste kam
    // „3.1 Abschlüsse" ohne seinen Oberordner an, während die Dateipfade
    // „3 Finanzen/3.1 Abschlüsse/…" meldeten. Der blosse Name ist kein
    // zweiter Ordner, sondern derselbe mit abgeschnittenem Pfad.
    //
    // Das ist eine Annahme, und sie kann danebenliegen: Jemand könnte
    // tatsächlich einen leeren Ordner „3.1 Abschlüsse" auf der Wurzel wollen,
    // während anderswo einer gleichen Namens gefüllt wird. Dann fehlt er und
    // muss mit zwei Klicks angelegt werden. Diesen Preis zahlt die Plattform
    // lieber als den anderen: 26 flache Ordner, die aussehen wie ein Bestand
    // und keiner sind.
    const letzter = teile(p).pop().trim().toLowerCase();
    if (!ausDateien.has(k) && namenAusDateien.has(letzter)) continue;

    gesehen.add(k);
    raus.push(p);
  }
  // Ein Ordner, der Oberordner eines anderen gemeldeten ist, entsteht beim
  // Anlegen des tieferen ohnehin mit.
  return raus.filter((p) => !raus.some((q) => q !== p && q.toLowerCase().startsWith(`${p.toLowerCase()}/`)));
}

/**
 * Den Plan für einen Upload erstellen.
 *
 * @param db          Datenbankzugriff
 * @param projectId   Mandat
 * @param parentId    Zielordner, null für die Wurzel
 * @param manifest    [{ pfad, groesse, pruefsumme }] aus dem Browser
 * @returns {Promise<{eintraege, neue_ordner, zahlen, fremd}>}
 */
async function plan(db, { projectId, parentId = null, manifest = [], ordner = [] } = {}) {
  // Den vorhandenen Baum einmal lesen und im Speicher auflösen. Je Datei eine
  // Abfrage wären bei 72 Unterlagen 72 Abfragen, und der Plan soll schnell
  // genug sein, dass man ihn vor jedem Upload abwartet.
  const alle = await db.all(
    `SELECT id, name, parent_id, is_folder, checksum_sha256, size, version
       FROM safe_items WHERE project_id = ? AND deleted_at IS NULL`, [projectId]).catch(() => []);

  const kinder = new Map();                    // parent_id|'' -> [item]
  for (const i of alle || []) {
    const k = i.parent_id == null ? '' : String(i.parent_id);
    if (!kinder.has(k)) kinder.set(k, []);
    kinder.get(k).push(i);
  }
  const finde = (pid, name, ordner) => (kinder.get(pid == null ? '' : String(pid)) || [])
    // v0.545: Ordner ohne Nummernpraefix vergleichen, Dateien mit.
    .find((i) => !!i.is_folder === ordner
      && (ordner ? ordnerSchluessel(i.name) === ordnerSchluessel(name)
        : schluessel(i.name) === schluessel(name)));

  const eintraege = [];
  const neueOrdner = new Set();
  const obersteGetroffen = new Set();
  const obersteGesamt = new Set();

  for (const e of manifest || []) {
    const t = teile(e && e.pfad);
    if (!t.length) continue;
    const name = t.pop();

    if (t.length) obersteGesamt.add(schluessel(t[0]));

    // Den Pfad entlanggehen, so weit es ihn schon gibt.
    let pid = parentId;
    let vorhanden = true;
    for (let i = 0; i < t.length; i++) {
      const treffer = vorhanden ? finde(pid, t[i], true) : null;
      if (treffer) {
        pid = treffer.id;
        if (i === 0) obersteGetroffen.add(schluessel(t[0]));
      } else {
        vorhanden = false;
        neueOrdner.add(t.slice(0, i + 1).join('/'));
      }
    }

    const da = vorhanden ? finde(pid, name, false) : null;
    const gleich = da && e.pruefsumme && da.checksum_sha256
      && String(da.checksum_sha256).toLowerCase() === String(e.pruefsumme).toLowerCase();

    eintraege.push({
      pfad: t.concat(name).join('/'),
      name,
      ordner: t.join('/') || null,
      groesse: Number(e.groesse || 0),
      art: !da ? 'neu' : (gleich ? 'unveraendert' : 'geaendert'),
      // Bei „geaendert" braucht die Entscheidung einen Anhaltspunkt: Wie alt ist
      // das, was dasteht, und wie gross war es.
      vorhanden_id: da ? da.id : null,
      vorhanden_groesse: da ? Number(da.size || 0) : null,
      vorhanden_fassung: da ? Number(da.version || 1) : null,
    });
  }

  // ── Auch die leeren Ordner gehören in den Plan (v0.521) ──────────────────
  //
  // Hier fehlte etwas, und es ist genau das, was am 3. Dezember durchgerutscht
  // ist. Der Plan kannte nur die Dateipfade. Ordner ohne Datei darin, und das
  // sind in einer frischen Gliederung die meisten, tauchten überhaupt nicht
  // auf. Der Abgleich meldete „keine neuen Ordner", während zwanzig entstanden.
  //
  // Ein Plan, der einen Teil des Vorgangs verschweigt, ist schlimmer als
  // keiner: Man liest ihn und hält das Ergebnis für geprüft.
  for (const o of nurLeereOrdner(ordner, (manifest || []).map((e) => e && e.pfad)) || []) {
    const t = teile(o);
    let pid = parentId;
    let vorhanden = true;
    for (let i = 0; i < t.length; i++) {
      const treffer = vorhanden ? finde(pid, t[i], true) : null;
      if (treffer) pid = treffer.id;
      else { vorhanden = false; neueOrdner.add(t.slice(0, i + 1).join('/')); }
    }
    if (t.length) obersteGesamt.add(schluessel(t[0]));
  }

  // ── Die andere Richtung: was steht hier, das Sie nicht mitbringen? (v0.543)
  //
  // Bis hierher sah der Plan nur, was ankommt. Wer seinen Ordner auf dem
  // Laufwerk fuehrt und den Datenraum nachziehen laesst, will aber die zweite
  // Haelfte wissen: Wo laufen die beiden Staende auseinander? Eine Unterlage,
  // die online steht und lokal nicht mehr existiert, ist entweder dort
  // geloescht worden oder sie ist hier nie angekommen. Beides will man sehen,
  // und beides sieht man heute nicht.
  //
  // Zwei Einschraenkungen, beide mit Absicht:
  //
  //   · Gemeldet werden nur Ordner, die beide Seiten kennen. Sonst wuerde ein
  //     Upload eines einzelnen Hauptordners den gesamten uebrigen Datenraum
  //     als „fehlt lokal" auffuehren, und der Hinweis waere wertlos.
  //   · Es bleibt ein Hinweis. Es gibt hier keinen Weg, der etwas entfernt,
  //     und es soll keiner entstehen. Wer etwas aus dem Datenraum nehmen will,
  //     tut das einzeln und bewusst.
  const mitgebracht = new Map();               // Ordner-Id -> Set der Dateinamen
  const pfadZu = new Map();                    // Ordner-Id -> Pfad in Worten
  for (const e of manifest || []) {
    const t = teile(e && e.pfad);
    if (!t.length) continue;
    t.pop();
    let pid = parentId;
    let gefunden = true;
    for (const stueck of t) {
      const treffer = gefunden ? finde(pid, stueck, true) : null;
      if (!treffer) { gefunden = false; break; }
      pid = treffer.id;
    }
    if (!gefunden) continue;                   // der Ordner ist neu, dort steht nichts
    const k = pid == null ? '' : String(pid);
    if (!mitgebracht.has(k)) mitgebracht.set(k, new Set());
    mitgebracht.get(k).add(schluessel(teile(e.pfad).pop()));
    pfadZu.set(k, t.join('/'));
  }

  const nurOnline = [];
  for (const [k, namen] of mitgebracht) {
    for (const i of kinder.get(k) || []) {
      if (i.is_folder) continue;
      if (namen.has(schluessel(i.name))) continue;
      nurOnline.push({
        id: i.id,
        name: i.name,
        ordner: pfadZu.get(k) || null,
        pfad: [pfadZu.get(k), i.name].filter(Boolean).join('/'),
        groesse: Number(i.size || 0),
        fassung: Number(i.version || 1),
      });
    }
  }
  nurOnline.sort((a, b) => a.pfad.localeCompare(b.pfad, 'de'));

  const zahlen = {
    gesamt: eintraege.length,
    neu: eintraege.filter((e) => e.art === 'neu').length,
    unveraendert: eintraege.filter((e) => e.art === 'unveraendert').length,
    geaendert: eintraege.filter((e) => e.art === 'geaendert').length,
    neue_ordner: neueOrdner.size,
    nur_online: nurOnline.length,
  };

  // ── Der Hinweis auf ein fremdes Mandat (v0.519) ───────────────────────────
  //
  // Keine Sperre, sondern ein Satz. Ein erster Datenraum ist immer leer, und
  // ein neuer Themenblock in einem bestehenden ist völlig normal. Gemeldet
  // wird deshalb nur der Fall, der an diesem 3. Dezember vorlag: Es steht
  // schon etwas da, es kommt einiges, und nichts davon passt zusammen.
  const hatBestand = (alle || []).some((i) => i.is_folder);
  const fremd = hatBestand && obersteGesamt.size >= 3 && obersteGetroffen.size === 0
    ? 'Keiner der obersten Ordner kommt in diesem Datenraum vor. Bitte prüfen Sie, ob die '
      + 'Unterlagen zu diesem Mandat gehören.'
    : null;

  return { eintraege, neue_ordner: [...neueOrdner].sort(), nur_online: nurOnline, zahlen, fremd };
}

module.exports = { plan, nurLeereOrdner, teile, schluessel, ordnerSchluessel };
