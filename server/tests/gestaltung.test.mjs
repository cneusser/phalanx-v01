// ─────────────────────────────────────────────────────────────────────────────
// Die Regel für den angemeldeten Bereich (v0.531)
//
// Anlass, wörtlich: „Weiterhin wird sich darüber beschwert, dass CapitalMatch
// ein wenig nach AI Slop / Vibe Coding aussieht."
//
// Der Eindruck entsteht nicht an einer Stelle, sondern dadurch, dass dieselbe
// Tabelle an acht Stellen acht Mal leicht anders aussieht. Dagegen hilft keine
// Schönheitskorrektur, sondern eine Regel, die an einer Stelle steht.
//
// Was dieser Prüfstand festhält, ist deshalb nicht Geschmack, sondern
// Buchhaltung:
//
//   · Jede Klasse, die die Oberfläche benutzt, gibt es auch im Regelwerk.
//     Ein Tippfehler in className fällt sonst niemandem auf: Die Seite sieht
//     dann einfach wieder nach nichts aus.
//   · Die umgestellten Reiter setzen keine eigenen Farben mehr.
//   · Die Regel bleibt unter .flaeche und läuft nicht in die öffentlichen
//     Seiten aus.
// ─────────────────────────────────────────────────────────────────────────────

import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const hier = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(hier, '../../client/src/styles/arbeitsflaeche.css'), 'utf8');
const jsx = readFileSync(join(hier, '../../client/src/pages/Admin.jsx'), 'utf8');

let fehler = 0;
const ok = (name, bedingung, zusatz) => {
  console.log((bedingung ? '✓' : '✗ FEHLER') + ' ' + name + (zusatz && !bedingung ? `  [${zusatz}]` : ''));
  if (!bedingung) fehler++;
};

console.log('\n══ Das Regelwerk ══');
{
  // Die Gestalt haengt unter .flaeche und laeuft nicht in die oeffentlichen
  // Seiten aus. Einzige Ausnahme ist der Block an der Wurzel, der nur Werte
  // setzt und nichts zeichnet (v0.534).
  const regeln = css.split('\n').filter((z) => /^[.:@a-z]/.test(z.trim()) && z.includes('{')).map((z) => z.trim());
  const fremd = regeln.filter((z) => !z.startsWith('.flaeche') && !z.startsWith('@media') && !z.startsWith(':root'));
  ok('es zeichnet nur unter .flaeche', fremd.length === 0, fremd.slice(0, 3).join(' | '));
  const wurzel = css.slice(css.indexOf(':root {') + 7, css.indexOf('}', css.indexOf(':root {')));
  const eigenschaften = (wurzel.replace(/\/\*[\s\S]*?\*\//g, '').match(/^\s*([a-z-]+)\s*:/gm) || [])
    .map((z) => z.trim()).filter((z) => !z.startsWith('--'));
  ok('und die Wurzel setzt nur Werte, zeichnet aber nichts',
    eigenschaften.length === 0, eigenschaften.join(' '));

  for (const name of ['tafel', 'liste', 'knopf', 'kennzeichen', 'zahlen', 'meldung', 'feld', 'nichts', 'werkzeuge', 'seitentitel', 'bereichsname'])
    ok(`die Regel kennt .${name}`, css.includes(`.${name}`), name);

  // Zwei Farben und ein paar Zustände, nicht acht Akzente.
  const farben = new Set((css.match(/#[0-9a-f]{3,6}/gi) || []).map((f) => f.toLowerCase()));
  ok('das Regelwerk kommt mit wenigen Farbwerten aus', farben.size <= 24, `${farben.size}: ${[...farben].join(' ')}`);
  ok('keine Schlagschatten', !/box-shadow/.test(css));
  ok('und keine grossen Rundungen', !/border-radius:\s*(?:[89]|1\d)px/.test(css));
}

console.log('\n══ Die Oberfläche benutzt nur Klassen, die es gibt ══');
{
  // Alle Klassennamen aus className="…" und aus den Vorlagen mit Backticks.
  const roh = [...jsx.matchAll(/className=(?:"([^"]+)"|\{`([^`]+)`\}|\{'([^']+)'\})/g)]
    .map((m) => m[1] || m[2] || m[3]);
  const namen = new Set();
  for (const eintrag of roh) {
    for (const stueck of eintrag.replace(/\$\{[^}]*\}/g, ' ').split(/\s+/)) {
      const n = stueck.trim();
      if (n && /^[a-zA-Zä-ü][a-zA-Z0-9ä-ü-]*$/.test(n)) namen.add(n);
    }
  }
  // Aus den Bedingungen in Vorlagen kommen auch Namen, die in beiden Zweigen
  // stehen; die sind oben mitgezählt, weil sie ausserhalb der Klammern stehen.
  const unbekannt = [...namen].filter((n) => !css.includes(`.${n}`) && !/^(cm-|marke)/.test(n));
  ok('jede benutzte Klasse steht im Regelwerk', unbekannt.length === 0, unbekannt.join(', '));
  ok('und es sind nicht nur zwei', namen.size >= 10, String(namen.size));
}

console.log('\n══ Die umgestellten Reiter ══');
{
  const stueck = (von, bis) => {
    const a = jsx.indexOf(von);
    const b = jsx.indexOf(bis, a);
    return a < 0 || b < 0 ? '' : jsx.slice(a, b);
  };
  const nutzer = stueck("{activeTab === 'users' && (", "{/* Sprint 6: Bewertungs-Leads Tab */}");
  const ndas = stueck("{activeTab === 'ndas' && (\n", "{activeTab === 'phalanx' && (");
  const projekte = stueck("{activeTab === 'projects' && (\n", "{/* NDAs Tab */}");
  const kontakte = stueck("{activeTab === 'contacts' && (\n", "{drawerContact && (");
  const pruefpfad = stueck("{activeTab === 'audit' && (\n", "{/* New Project Modal */}");

  ok('der Reiter Nutzer wurde gefunden', nutzer.length > 500, String(nutzer.length));
  ok('der Reiter NDA-Anfragen wurde gefunden', ndas.length > 500, String(ndas.length));
  ok('der Reiter Projekte wurde gefunden', projekte.length > 500, String(projekte.length));
  ok('der Reiter Kontakte wurde gefunden', kontakte.length > 500, String(kontakte.length));
  ok('der Pruefpfad wurde gefunden', pruefpfad.length > 500, String(pruefpfad.length));

  for (const [name, text] of [['Nutzer', nutzer], ['NDA-Anfragen', ndas], ['Projekte', projekte], ['Kontakte', kontakte], ['Pruefpfad', pruefpfad]]) {
    const hexe = (text.match(/#[0-9a-f]{6}\b/gi) || []);
    ok(`${name} setzt keine eigenen Farben mehr`, hexe.length === 0, hexe.join(' '));
    ok(`${name} benutzt die eine Tabellenform`, /className="liste"/.test(text));
    // Kontakte hat keine Knoepfe in der Zeile: Dort oeffnet der Klick auf die
    // Zeile die ganze Sicht. Das ist Absicht und keine Luecke.
    if (name === 'Kontakte') ok('Kontakte macht die Zeile selbst waehlbar', /className="waehlbar"/.test(text));
    else ok(`${name} benutzt die Knopfformen`, /className="knopf/.test(text));
    ok(`${name} sagt, wenn nichts da ist`, /className="nichts"/.test(text));
  }
  ok('Nutzer zeigt den Stand als Kennzeichen', /kennzeichen gut|kennzeichen warnt/.test(nutzer));
  ok('NDA-Anfragen leitet die Art des Kennzeichens aus dem Stand ab', /const art =/.test(ndas));
}

console.log('\n══ Keine eigenen Farben mehr im Verwaltungsbereich (v0.532) ══');
{
  // Nicht nur die umgestellten Reiter: Im ganzen Verwaltungsbereich steht
  // kein Farbwert mehr im Code. Die Farben kommen aus dem Regelwerk, auch an
  // den Stellen, die noch nicht Zeile fuer Zeile umgeschrieben sind, weil die
  // Bausteine CARD, BTN, TH, TD und das Objekt C darauf zeigen.
  const hexe = (jsx.match(/#[0-9a-fA-F]{3,6}\b/g) || []);
  ok('Admin.jsx fuehrt keinen eigenen Farbwert mehr', hexe.length === 0, hexe.join(' '));
  ok('und holt sie aus dem Regelwerk', /var\(--f-tinte\)/.test(jsx) && /var\(--f-linie\)/.test(jsx));
}

console.log('\n══ Der Datenraum (v0.533) ══');
{
  const kaeufer = readFileSync(join(hier, '../../client/src/components/SafeDataRoom.jsx'), 'utf8');
  const pflege = readFileSync(join(hier, '../../client/src/pages/ProjectSafe.jsx'), 'utf8');
  for (const [name, text] of [['die Kaeufersicht', kaeufer], ['die Pflegeseite', pflege]]) {
    const hexe = (text.match(/#[0-9a-fA-F]{3,6}\b/g) || []);
    ok(`${name} fuehrt keinen eigenen Farbwert mehr`, hexe.length === 0, hexe.join(' '));
  }
  ok('die Kaeufersicht benutzt die eine Tabellenform', /className="liste"/.test(kaeufer));
  ok('und die Knopfformen', /className=\{`knopf/.test(kaeufer) || /className="knopf/.test(kaeufer));
  // Eingebettet: Der Datenraum sitzt in einer Seite, die ihren Grund schon
  // mitbringt. Ohne diese Abwandlung entstuende dort eine zweite Flaeche.
  ok('die Kaeufersicht haengt unter der Regel, ohne zweiten Grund', /className="flaeche eingebettet"/.test(kaeufer));
  ok('und das Regelwerk kennt diese Abwandlung', /\.flaeche\.eingebettet/.test(css));
  ok('die Pflegeseite haengt unter der Regel', /className="flaeche"/.test(pflege));
  ok('die Kaeufersicht nimmt keine Farben mehr von aussen entgegen',
    !/SafeDataRoom\(\{[^}]*\bC\b/.test(kaeufer));
}

console.log('\n══ Der ganze angemeldete Bereich (v0.534) ══');
{
  // Zum Schluss die Gegenprobe ueber alle Seiten und Bausteine, die hinter der
  // Anmeldung liegen. Ausgenommen sind die Marke selbst und die Bauteile, die
  // auch ohne Anmeldung erscheinen: Dort gilt marke.css, nicht diese Regel.
  const ausgenommen = new Set([
    'PhalanxLogo.jsx', 'CapitalMatchLogo.jsx', 'CookieNotice.jsx', 'Turnstile.jsx',
    'ErrorBoundary.jsx', 'RechtsHinweis.jsx', 'Navbar.jsx',
  ]);
  // Jede Seite, die nur angemeldet erreichbar ist (App.jsx, ProtectedRoute),
  // dazu das Mandatsdetail, das auch oeffentlich erreichbar ist, aber zur
  // Arbeit gehoert. Die Liste steht hier und nicht als Muster, damit eine neue
  // geschuetzte Seite bewusst aufgenommen wird (v0.535).
  const seiten = [
    'Admin.jsx', 'ProjectSafe.jsx', 'ProjectDetail.jsx', 'Dashboard.jsx', 'Crm.jsx', 'Messages.jsx',
    'DetailedValuation.jsx', 'ExposeEditor.jsx', 'ExposeView.jsx', 'Feedback.jsx',
    'SuccessionProfile.jsx', 'SearchProfiles.jsx', 'Watchlist.jsx', 'Profile.jsx',
    'Datenpflege.jsx', 'Funnel.jsx', 'SellerDashboard.jsx',
  ];
  const schuldig = [];
  for (const name of seiten) {
    const text = readFileSync(join(hier, '../../client/src/pages/', name), 'utf8');
    const hexe = (text.match(/#[0-9a-fA-F]{3,6}\b/g) || []);
    if (hexe.length) schuldig.push(`${name}: ${hexe.slice(0, 4).join(' ')}`);
  }
  ok(`keine der ${seiten.length} geschuetzten Seiten fuehrt eigene Farben`, schuldig.length === 0, schuldig.join(' | '));

  const bausteine = readdirSync(join(hier, '../../client/src/components/')).filter((n) => n.endsWith('.jsx') && !ausgenommen.has(n));
  const schuldigeBausteine = [];
  for (const name of bausteine) {
    const text = readFileSync(join(hier, '../../client/src/components/', name), 'utf8');
    const hexe = (text.match(/#[0-9a-fA-F]{3,6}\b/g) || []);
    if (hexe.length) schuldigeBausteine.push(`${name}: ${hexe.slice(0, 3).join(' ')}`);
  }
  ok(`auch keiner der ${bausteine.length} Bausteine`, schuldigeBausteine.length === 0, schuldigeBausteine.join(' | '));

  // Die Werte stehen an der Wurzel, sonst waere ein Dialog auf einer Seite
  // ohne Flaeche farblos.
  // Jede geschuetzte Seite haengt unter der Regel, sonst gelten dort zwar die
  // Werte, aber nicht die Gestalt.
  const ohneKlasse = seiten.filter((name) => {
    const text = readFileSync(join(hier, '../../client/src/pages/', name), 'utf8');
    return !/className="flaeche/.test(text);
  });
  ok('jede geschuetzte Seite traegt die Klasse', ohneKlasse.length === 0, ohneKlasse.join(', '));

  ok('die Werte stehen an der Wurzel', /^:root \{/m.test(css));
  ok('die Gestalt bleibt an der Flaeche', /^\.flaeche \{/m.test(css));
}

console.log('\n══ Der Rahmen ══');
{
  ok('die Seite trägt die Klasse', /className="flaeche"/.test(jsx));
  ok('die Leiste ist aus dem Regelwerk gestaltet', /className="admin-leiste"/.test(jsx));
  ok('die Zahlenzeile auch', /className="zahlen"/.test(jsx));
  ok('die Meldung auch', /className=\{`meldung/.test(jsx));
  const haupt = readFileSync(join(hier, '../../client/src/main.jsx'), 'utf8');
  ok('das Regelwerk wird geladen', /arbeitsflaeche\.css/.test(haupt));
}

console.log(fehler ? `\n${fehler} Fehler` : '\nAlles grün');
process.exit(fehler ? 1 : 0);
