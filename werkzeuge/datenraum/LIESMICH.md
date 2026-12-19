# Datenraum aufbereiten und schwärzen

Werkzeugkasten für die Aufbereitung eines Mandanten-Datenraums: Struktur
vereinheitlichen, Personendaten schwärzen, Clean Team trennen, Protokoll führen.
Zuerst eingesetzt bei Projekt FARADAY im Dezember 2026.

## Der Gedanke dahinter

Schwärzen heißt: die Angabe ist weg. Pseudonymisieren heißt: sie wird durch eine
Rolle ersetzt, die überall dieselbe bleibt. Im Datenraum ist das zweite fast
immer besser. Ein Vertrag, in dem aus „Herr Mustermann" ein „[Geschäftsführer]"
wird, bleibt lesbar und verhandelbar. Ein Vertrag voller schwarzer Balken ist
wertlos, und der Käufer fragt alles noch einmal nach.

Drei Fassungen entstehen je Dokument:

1. **Original** in `_Rausgenommen/Originale vor Schwaerzung`. Wird nie
   hochgeladen, dient als Rückweg und als Nachweis.
2. **Fassung für den allgemeinen Datenraum**: Personen als Rollen, Kunden und
   Lieferanten als Nummern, Bankdaten und Privatanschriften weg.
3. **Klarfassung im Clean Team**, nur für den Kreis, den der Verkäufer
   ausdrücklich freigibt. Dort bleiben die Namen, nur Privatanschriften,
   Geburtsdaten und Bankdaten verschwinden auch hier.

## Was die Werkzeuge tun

| Datei | Aufgabe |
|---|---|
| `ocr_lesen.py` | Liest jede PDF-Seite als Wortliste mit Koordinaten. Hat die Seite keine Textschicht, erkennt tesseract sie als Bild. Ergebnis als JSON im Zwischenspeicher. |
| `register_FARADAY.py` | Das Namensregister des Mandats: welcher Name wird zu welcher Rolle, welche Muster verschwinden immer. Für ein neues Mandat kopieren und anpassen. |
| `plan.py` | Ordnet jede Quelldatei einem Platz im Zielbaum zu und schreibt den Plan als CSV. Erst lesen, dann schieben. |
| `schwaerzen.py` | Schwärzt wirklich: Textschicht über `apply_redactions`, Scans durch Rastern. Unter dem Balken bleibt nichts, was man herauskopieren könnte. |
| `tabellen.py` | Pseudonymisiert Tabellen. Alte `.xls` werden als `.xlsx` neu geschrieben. |
| `lauf.py` | Führt den Plan aus und schreibt das Protokoll. |
| `zweiter_durchgang.py` | Liest die fertige Fassung noch einmal und schwärzt nach, was die Erkennung erst jetzt lesen kann. |

## Ablauf

Voraussetzungen: `pymupdf`, `pillow`, `openpyxl`, `xlrd`, `tesseract` mit
deutschem Sprachpaket.

```
python3 ocr_lesen.py <zwischenspeicher> <quellordner> [weitere Quellordner]
python3 plan.py plan.csv <quellordner> [weitere]
# plan.csv ansehen und von Hand nachziehen, was die Regeln nicht treffen
python3 lauf.py plan.csv <VDR-Wurzel> <zwischenspeicher> protokoll.csv
python3 ocr_lesen.py <nachkontrolle> <VDR-Wurzel>/1\ Transaktion ...
python3 zweiter_durchgang.py <bauplatz> <nachkontrolle>
```

`lauf.py` baut zuerst in einem Bauplatz und spiegelt erst am Ende in den
Projektordner. Grund: In angebundenen Ordnern darf nicht gelöscht werden, und
pymupdf will beim Speichern die alte Datei entfernen.

## Was sich bei FARADAY gezeigt hat

- Von 82 PDFs hatten 59 keine Textschicht. Ohne Bilderkennung hätte eine
  Prüfung auf Personendaten nichts gefunden und wäre trotzdem grün gewesen.
- Der Firmenname enthielt den Namen des Gesellschafters. Deshalb gibt es im
  Register die Ausnahmeliste: „Harald Knaus - Der Elektroprofi GmbH" bleibt,
  „Herrn Harald Knaus, geb. ..." wird ersetzt.
- Nach dem Rastern liest die Erkennung anders als vorher. Der zweite Durchgang
  fand zwei Bankverbindungen, die im ersten Lauf unlesbar gewesen waren.
- Bei Kunden- und Lieferantenlisten reicht Ersetzen nicht: Neben dem Namen steht
  die Anschrift, und „[Kunde 9] Immobilien GbR, Hagenbuch 2a" ist wieder
  eindeutig. Dort gilt die Positivliste: alles weg, was weder Zahlenwert noch
  erlaubtes Wort ist.
- Mitgeschwärzt wird auch, was knapp daneben liegt. Die Hausbank erschien in der
  Kundenliste und wurde deshalb überall zu „[Kunde 5]", auch im Briefkopf ihres
  eigenen Kontoauszugs. Das verdeckt mehr als nötig und ist das kleinere Übel.
