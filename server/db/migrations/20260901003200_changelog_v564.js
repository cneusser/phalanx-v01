/** Changelog v0.564 (Sicherheits- und Auslieferungscheck). */
const ENTRY = {
  version: 'v0.564', released_on: '2026-12-24',
  title: 'Schneller ausliefern, enger absichern, kuenftig selbst nachsehen',
  items: [
    'Die Plattform liefert jetzt komprimiert aus. Gemessen gingen 1,48 MB unkomprimiert hinaus, auch wenn der Browser ausdruecklich brotli anbot; mit gzip bleiben davon 374 kB. Fuer jemanden im Firmennetz ist das der Unterschied zwischen einer und vier Sekunden',
    'Das Startpasswort des Verwaltungskontos steht nicht mehr im Quelltext. Wer das Repo lesen konnte, kannte damit die Zugangsdaten jeder neu aufgesetzten Umgebung. In Produktion bricht der Start jetzt ab, wenn ADMIN_PASSWORD fehlt: Ein Dienst, der mit einem bekannten Passwort hochfaehrt, ist schlimmer als einer, der nicht hochfaehrt',
    'Die Beratung ist auch beim Lesen an ihr Mandat gebunden. Schreibend galt das seit v0.495, lesend nie: Ein Berater ohne Zuordnung las die Unterlagen jedes Mandats, Datenraumstufe eingeschlossen. Betroffen waren die Gates, die Unterlagen und die Vereinbarungen',
    'Datenraumgruppen und Freigaben gehoeren zu ihrem Mandat. Vorher genuegte die Kennung: Wer Mandat A pflegte, konnte Mitglieder in eine Gruppe von Mandat B eintragen oder dort eine Freigabe entziehen',
    'Strengere Kopfzeilen: HSTS auf ein Jahr mit Vorablisten-Anmeldung, eine Permissions-Policy, die Kamera, Mikrofon, Standort und Bezahlschnittstelle abschaltet, und eine Inhaltsrichtlinie, die Verbindungen nicht mehr zu jeder beliebigen Adresse erlaubt',
    'Eine frisch angelegte Datenbank kommt wieder hoch. Ein GRANT auf eine noch nicht existierende Rolle brach die ganze Transaktion ab, und damit den Start jeder neuen Umgebung',
    'Neu: npm run sicherheitscheck misst gegen die laufende Instanz, was still kaputtgeht: Kopfzeilen, Komprimierung, Zwischenspeicher, Bundlegroesse, bekannte Luecken in den Paketen. Was offen bleibt und warum, steht in SICHERHEIT.md',
    'Gemessen und sauber: 96 Millisekunden bis zum ersten Byte, kein waagerechter Ueberlauf auf fuenf Bildschirmbreiten von 375 bis 1440 Pixeln, keine versehentlich offene Route, keine Einschleusung ueber SQL, keine Geheimnisse in den Protokollen',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
