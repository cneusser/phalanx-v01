// ─────────────────────────────────────────────────────────────────────────────
// Stimmt die Nummerierung noch mit dem Baum überein? (v0.549)
//
// Anlass: Im Datenraum stand unter „Clean Team / 7.2 Preise, Konditionen und
// Kundenverträge" eine Reihe von Ordnern, die mit 7.1.1 bis 7.1.9 nummeriert
// waren. Eines von beiden ist falsch, und von aussen sieht man nicht, welches.
//
// Die Nummer ist in einem Datenraum keine Zierde. Sie ist die Sprache, in der
// über Unterlagen gesprochen wird: In der Q&A-Liste, im Kaufvertrag und im
// Protokoll steht „siehe 7.1.3", nicht „der dritte Ordner von oben". Wenn die
// Nummer etwas anderes sagt als der Baum, zeigen zwei Quellen auf dieselbe
// Sache und widersprechen sich.
//
// Diese Datei meldet nur. Umnummerieren hiesse, Verweise zu brechen, die
// ausserhalb der Plattform stehen, und das kann keine Maschine entscheiden.
// ─────────────────────────────────────────────────────────────────────────────

/** Das Nummernpräfix eines Namens, oder null. „7.1.3 Preise" → „7.1.3" */
function praefix(name) {
  const m = String(name == null ? '' : name).match(/^\s*(\d+(?:\.\d+)*)\s*[.)_-]?\s+/);
  return m ? m[1] : null;
}

/** Der Name ohne Präfix. */
function ohneNummer(name) {
  const p = praefix(name);
  return p ? String(name).slice(String(name).indexOf(p) + p.length).replace(/^\s*[.)_-]?\s*/, '').trim()
    : String(name || '').trim();
}

/**
 * Prüft die Ordner eines Baums.
 *
 * items: [{ id, parent_id, name, is_folder }]
 * @returns {{funde: Array, zahlen: object}}
 */
function pruefe(items = []) {
  const ordner = items.filter((i) => Number(i.is_folder) === 1);
  const proId = new Map(ordner.map((i) => [Number(i.id), i]));
  const kinder = new Map();
  for (const i of ordner) {
    const p = i.parent_id == null ? null : Number(i.parent_id);
    const k = proId.has(p) ? String(p) : '';
    if (!kinder.has(k)) kinder.set(k, []);
    kinder.get(k).push(i);
  }
  const pfadVon = (i) => {
    const teile = []; let p = i.parent_id == null ? null : Number(i.parent_id); let schutz = 0;
    while (p != null && proId.has(p) && schutz++ < 50) {
      const e = proId.get(p); teile.unshift(e.name); p = e.parent_id == null ? null : Number(e.parent_id);
    }
    return teile.join('/');
  };

  const funde = [];
  for (const [elternSchluessel, liste] of kinder) {
    const eltern = elternSchluessel === '' ? null : proId.get(Number(elternSchluessel));
    const elternPraefix = eltern ? praefix(eltern.name) : null;

    // (1) Das Präfix eines Kindes muss mit dem des Elternteils beginnen.
    //     „7.2" als Elternteil und „7.1.3" als Kind kann nicht beides stimmen.
    for (const i of liste) {
      const p = praefix(i.name);
      if (!p) continue;
      if (elternPraefix && !p.startsWith(`${elternPraefix}.`) && p !== elternPraefix) {
        funde.push({
          id: i.id, name: i.name, pfad: pfadVon(i), praefix: p,
          art: 'passt_nicht_zur_ebene',
          grund: `Die Nummer ${p} gehört nicht unter ${elternPraefix}`,
          erwartet: `${elternPraefix}.x`,
        });
      }
    }

    // (2) Zwei Geschwister mit derselben Nummer. Dann zeigt ein Verweis auf
    //     zwei Orte, und zwar ohne dass es jemandem auffällt.
    const gesehen = new Map();
    for (const i of liste) {
      const p = praefix(i.name);
      if (!p) continue;
      if (gesehen.has(p)) {
        funde.push({
          id: i.id, name: i.name, pfad: pfadVon(i), praefix: p,
          art: 'doppelt_auf_der_ebene',
          grund: `Die Nummer ${p} steht hier zweimal, auch an „${gesehen.get(p)}"`,
          erwartet: null,
        });
      } else gesehen.set(p, i.name);
    }

    // (3) Eine Ebene, auf der fast alle nummeriert sind und einer nicht.
    //     Allein ist das kein Fehler, aber es ist der Ordner, den später
    //     niemand in der Q&A-Liste wiederfindet.
    const mitNummer = liste.filter((i) => praefix(i.name));
    if (mitNummer.length >= 2 && mitNummer.length < liste.length) {
      for (const i of liste) {
        if (praefix(i.name)) continue;
        funde.push({
          id: i.id, name: i.name, pfad: pfadVon(i), praefix: null,
          art: 'ohne_nummer',
          grund: `${mitNummer.length} von ${liste.length} Ordnern auf dieser Ebene sind nummeriert, dieser nicht`,
          erwartet: null,
        });
      }
    }
  }

  funde.sort((a, b) => (a.pfad || '').localeCompare(b.pfad || '', 'de') || String(a.name).localeCompare(String(b.name), 'de'));
  const zaehle = (art) => funde.filter((f) => f.art === art).length;
  return {
    funde,
    zahlen: {
      ordner: ordner.length,
      gesamt: funde.length,
      passt_nicht_zur_ebene: zaehle('passt_nicht_zur_ebene'),
      doppelt_auf_der_ebene: zaehle('doppelt_auf_der_ebene'),
      ohne_nummer: zaehle('ohne_nummer'),
    },
  };
}

module.exports = { pruefe, praefix, ohneNummer };
