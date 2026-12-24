# Sicherheit und Auslieferung

Stand 24.12.2026, Fassung v0.564. Diese Datei hält fest, was geprüft wurde,
was behoben ist, was bewusst offen bleibt und wie künftig geprüft wird.

## Regelmäßig prüfen

```
npm run sicherheitscheck                      # gegen die Produktion
npm run sicherheitscheck -- --basis https://capitalmatchteststufe-production.up.railway.app
```

Das Werkzeug misst gegen die laufende Instanz: Sicherheitskopfzeilen,
Komprimierung und Zwischenspeicherung der Auslieferung, Größe des Bundles,
bekannte Lücken in den Abhängigkeiten. Rückgabewert 1, wenn etwas Rotes dabei
ist. Einmal im Monat genügt, und immer nach einem Paketwechsel.

Dazu gehören die Prüfungen im Prüfstand, die Regeln festhalten statt
Zustände: `rechte.test.js`, `mandantentrennung.test.js`,
`beraterbindung.test.js`, `cleanteam.test.js`, `trennung.test.js`.

Ein Verfahren, das nicht automatisch läuft, läuft irgendwann nicht mehr.
Deshalb die Empfehlung, den Check in einen Monatstermin zu hängen und
Dependabot oder `npm audit` in den Ablauf bei GitHub aufzunehmen.

## Behoben in v0.564

| Was | Warum es zählte |
|---|---|
| Komprimierte Auslieferung | 1,48 MB gingen unkomprimiert hinaus, auch wenn der Browser brotli anbot. Mit gzip bleiben 374 kB. Für jemanden im Firmennetz ist das der Unterschied zwischen einer und vier Sekunden. |
| Startpasswort aus dem Quelltext entfernt | Im Repo stand ein festes Passwort für das Verwaltungskonto als Rückfallwert. Jede neu aufgesetzte Umgebung ohne gesetztes `ADMIN_PASSWORD` lief damit an. In Produktion bricht der Start jetzt ab, wenn die Variable fehlt. |
| Beratung an das Mandat gebunden | Auf dem schreibenden Weg galt das seit v0.495, auf dem lesenden nie. Ein Berater ohne Zuordnung las die Unterlagen jedes Mandats, Datenraumstufe eingeschlossen. Betroffen waren `middleware/gates.js`, `routes/documents.js` und `routes/ndas.js`. |
| Datenraumgruppen mandatsgebunden | Wer Mandat A pflegte, konnte Mitglieder in eine Gruppe von Mandat B eintragen. Die Freigabeauflösung fragt nur nach der Gruppenkennung, also wären das echte Freigaben in einem fremden Mandat gewesen. |
| Freigaben nur im eigenen Mandat löschbar | Kennung genügte, das Mandat wurde nicht mitgeprüft. |
| HSTS auf ein Jahr, mit preload | Vorher ein halbes Jahr. |
| Permissions-Policy | Kamera, Mikrofon, Standort und Bezahlschnittstelle sind abgeschaltet. Was man nicht braucht, schaltet man ab, bevor es jemand benutzt. |
| connect-src eingegrenzt | Die Richtlinie erlaubte Verbindungen zu jeder https-Adresse. Genau darüber würde ein eingeschleustes Skript Daten hinaustragen. |
| Migration auf leerer Datenbank | Ein `GRANT` auf eine noch nicht existierende Rolle brach die ganze Transaktion ab. Eine frisch aufgesetzte Umgebung kam nicht hoch. |

## Bewusst offen, mit Begründung

**unzipper über exceljs (hoch).** exceljs 4.4.0 ist die neueste Fassung und
bringt ein verwundbares unzipper mit. Der Weg, den `npm audit fix --force`
vorschlägt, ist ein Rückschritt auf exceljs 3.4.0, also kein Fix. Die Lücke
greift beim Entpacken mit Schreibzugriff auf das Dateisystem; exceljs liest
Tabellen in den Speicher und schreibt dabei nichts. Tabellen liest nur die
Verwaltung ein, nicht ein Interessent. Beobachten, bei einer neuen
exceljs-Fassung wechseln.

**archiver mit minimatch (mittel).** Dasselbe Muster: Der vorgeschlagene Fix
ist ein Rückschritt auf archiver 7. Die Lücke ist eine Überlastung durch
besonders gebaute Muster, und die Muster kommen bei uns nicht von außen.

**style-src 'unsafe-inline'.** Die Oberfläche setzt Stile über das
style-Attribut, wie bei React üblich. Ohne Umbau auf CSS-Klassen oder Nonces
lässt sich das nicht entfernen. Das Risiko ist begrenzt, solange script-src
eng bleibt, denn ein Stil allein führt keinen Code aus.

**Sitzungstoken im localStorage.** Über jede Skriptlücke auslesbar. Der
sichere Weg wäre ein httpOnly-Cookie, was eine Umstellung der Anmeldung
bedeutet. Solange die Inhaltsrichtlinie steht und keine fremden Skripte
geladen werden, ist das tragbar, bleibt aber die größte bauartbedingte
Schwäche.

**Bundlegröße 1,41 MB.** Komprimiert 374 kB, damit vertretbar. Der nächste
Schritt wäre, die Seiten mit `React.lazy` aufzuteilen, damit der Marktplatz
nicht den Verwaltungsbereich mitlädt. Lohnt sich, ist aber eine eigene
Fassung.

## Was gemessen wurde und sauber war

Ladezeit der Produktion: 96 ms bis zum ersten Byte, HTTP/2, TLS in 68 ms.

Darstellung auf schmalen Geräten: Die öffentlichen Seiten wurden bei 375,
414, 768, 1024 und 1440 Pixeln gemessen. Keine Seite läuft waagerecht über,
auf keiner Breite.

SQL: 198 Stellen mit Zeichenkettenaufbau geprüft. Jeder eingesetzte Wert ist
ein Platzhalter, ein Spaltenname aus einer festen Liste oder eine Zahl, die
vorher durch eine Prüfung ging.

Offene Routen: keine versehentlich offene. Öffentlich sind nur die, die es
sein sollen, dazu tokengebundene Strecken mit je 32 Byte Zufall.

Dateiupload und Download: Endung und Mimetype müssen übereinstimmen, der
ausgelieferte Typ kommt aus der Endung und nicht aus der Behauptung des
Absenders, `inline` gibt es nur für harmlose Typen.

Protokollierung: kein Passwort, kein Token, kein vollständiger Anfragekörper
in einer Protokollzeile.

## Kleinere Punkte für später

- `client/src/pages/Admin.jsx`: `href` aus selbst gepflegten Profilfeldern
  ohne Schemaprüfung. Die Inhaltsrichtlinie fängt es ab, sauberer wäre eine
  Prüfung wie in `Crm.jsx`.
- `server/routes/exposes.js`: Bildausgabe ohne `dateitypen.kopfzeilen`.
- `server/utils/inboundGeheimnis.js`: Das Webhook-Geheimnis darf noch in der
  Adresszeile stehen, also im Protokoll landen. Mit
  `INBOUND_SECRET_IN_ADRESSE=0` abschaltbar.
- `server/routes/auth.js`: Zurücksetz-Token liegen im Klartext, während die
  Pflege-Token gehasht gespeichert werden.
- Mandatsbezogene Berichte in `admin.js` tragen `isAdmin`, aber kein
  `amMandat`. Für internes Personal gedacht, beim zweiten Berater nachziehen.
