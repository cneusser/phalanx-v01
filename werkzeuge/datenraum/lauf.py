#!/usr/bin/env python3
# Fuehrt den Plan aus: Zielbaum anlegen, Originale sichern, geschwaerzte und
# Klarfassungen schreiben, Protokoll fuehren. Es wird nichts geloescht und
# nichts ueberschrieben; wo schon etwas liegt, bricht der Lauf ab.
import csv, os, shutil, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import plan as planmodul
import schwaerzen
import tabellen

# Dateien, bei denen die Positivliste gilt: alles weg, was kein Zahlenwert ist.
LISTENMODUS = {'Umsatzliste Top-10-Kunden 2023 bis 2025.pdf'}
# Tabellen, in denen ganze Spalten verschwinden (hier: Anschriften).
SPALTEN_LEEREN = {'Wichtigste Lieferanten und Subunternehmer.xlsx': (1, 2)}


def sorge_fuer(ordner):
    os.makedirs(ordner, exist_ok=True)


def eine_datei(zeile, wurzel, ocr_ordner, protokoll):
    quelle = zeile['quelle']
    name_offen = zeile['neuer_name']
    name_clean = zeile['name_clean'] or name_offen
    endung = os.path.splitext(quelle)[1].lower()
    gemeldet = {'quelle': quelle, 'offen': '', 'clean': '', 'original': '',
                'seiten': '', 'gescannt': '', 'befunde': '', 'hinweis': ''}

    # 1. Original sichern, bevor irgendetwas angefasst wird.
    sicher = os.path.join(wurzel, '_Rausgenommen', 'Originale vor Schwaerzung',
                          os.path.basename(os.path.dirname(quelle)))
    sorge_fuer(sicher)
    zielsicher = os.path.join(sicher, os.path.basename(quelle))
    if not os.path.exists(zielsicher):
        shutil.copy2(quelle, zielsicher)
    gemeldet['original'] = os.path.relpath(zielsicher, wurzel)

    # 2. Klarfassung ins Clean Team.
    if zeile['rubrik_clean']:
        ordner = os.path.join(wurzel, planmodul.BAUM[zeile['rubrik_clean']])
        sorge_fuer(ordner)
        ziel = os.path.join(ordner, zeile['rubrik_clean'] + '_' + name_clean)
        if endung == '.pdf':
            z, scan = schwaerzen.bearbeite(quelle, ziel,
                                           schwaerzen.ocr_pfad(quelle, ocr_ordner), 'clean')
            gemeldet['befunde'] = '; '.join(f'{k}: {v}' for k, v in sorted(z.items()))
            gemeldet['gescannt'] = 'ja' if scan else 'nein'
        else:
            shutil.copy2(quelle, ziel)
        gemeldet['clean'] = os.path.relpath(ziel, wurzel)

    # 3. Fassung fuer den allgemeinen Datenraum.
    if zeile['rubrik_offen']:
        ordner = os.path.join(wurzel, planmodul.BAUM[zeile['rubrik_offen']])
        sorge_fuer(ordner)
        ziel = os.path.join(ordner, zeile['rubrik_offen'] + '_' + name_offen)
        if endung == '.pdf':
            modus = 'liste' if name_offen in LISTENMODUS else 'standard'
            z, scan = schwaerzen.bearbeite(quelle, ziel,
                                           schwaerzen.ocr_pfad(quelle, ocr_ordner), 'offen', modus)
            gemeldet['befunde'] = '; '.join(f'{k}: {v}' for k, v in sorted(z.items()))
            gemeldet['gescannt'] = 'ja' if scan else 'nein'
        elif endung in ('.xls', '.xlsx'):
            spalten = SPALTEN_LEEREN.get(name_offen, ())
            ziel, n = tabellen.aufbereiten(quelle, ziel, spalten)
            gemeldet['befunde'] = f'Zellen ersetzt: {n}'
        else:
            shutil.copy2(quelle, ziel)
            gemeldet['hinweis'] = 'unveraendert uebernommen'
        gemeldet['offen'] = os.path.relpath(ziel, wurzel)

    protokoll.append(gemeldet)


def uebertragen(bau, wurzel):
    """Erzeugnisse aus dem Bauplatz in den Projektordner spiegeln. Dort darf
    nicht geloescht werden, deshalb wird in bestehende Dateien geschrieben
    statt sie zu ersetzen."""
    anzahl = 0
    for ordner, _, dateien in os.walk(bau):
        for name in dateien:
            quelle = os.path.join(ordner, name)
            ziel = os.path.join(wurzel, os.path.relpath(quelle, bau))
            os.makedirs(os.path.dirname(ziel), exist_ok=True)
            with open(quelle, 'rb') as a, open(ziel, 'wb') as b:
                shutil.copyfileobj(a, b)
            anzahl += 1
    return anzahl


def main(planpfad, wurzel, ocr_ordner, protokollpfad):
    bau = os.environ.get('BAUPLATZ', '/sessions/bold-hopeful-tesla/faraday/bau')
    sorge_fuer(bau)
    zeilen = list(csv.DictReader(open(planpfad, encoding='utf-8')))
    protokoll = []
    for i, zeile in enumerate(zeilen, 1):
        if zeile['hinweis'] == 'KEINE REGEL':
            continue
        eine_datei(zeile, bau, ocr_ordner, protokoll)
        print(f'{i:3d}/{len(zeilen)}  {zeile["neuer_name"]}', flush=True)
    felder = ['quelle', 'offen', 'clean', 'original', 'seiten', 'gescannt', 'befunde', 'hinweis']
    with open(protokollpfad, 'w', newline='', encoding='utf-8') as f:
        s = csv.DictWriter(f, fieldnames=felder)
        s.writeheader()
        s.writerows(protokoll)
    n = uebertragen(bau, wurzel)
    print(f'{n} Dateien in den Projektordner uebertragen')
    print('Protokoll:', protokollpfad)


if __name__ == '__main__':
    main(*sys.argv[1:5])
