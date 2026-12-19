#!/usr/bin/env python3
# Ordnet jede Quelldatei einem Platz im Datenraum zu und schreibt den Plan als
# CSV. Erst lesen, dann schieben: Der Plan wird geprueft, bevor eine einzige
# Datei angefasst wird.
import csv, os, re, sys

# Zielbaum, am Aufbau des eMessage-Datenraums ausgerichtet.
BAUM = {
    '1.1': '1 Transaktion/1.1 Teaser und Informationsmemorandum',
    '2.1': '2 Unternehmen und Recht/2.1 Gesellschaftsvertrag und Register',
    '2.2': '2 Unternehmen und Recht/2.2 Gesellschafter und Beteiligungen',
    '2.3': '2 Unternehmen und Recht/2.3 Vertraege und Vollmachten',
    '3.2': '3 Finanzen und Steuern/3.2 Laufendes Jahr',
    '3.3': '3 Finanzen und Steuern/3.3 Planung',
    '3.4': '3 Finanzen und Steuern/3.4 Banken und Finanzierung',
    '3.5': '3 Finanzen und Steuern/3.5 Steuern',
    '4.2': '4 Markt und Geschaeft/4.2 Kunden und Umsatz',
    '4.3': '4 Markt und Geschaeft/4.3 Einkauf und Lieferanten',
    '5.1': '5 Personal/5.1 Belegschaft und Struktur',
    '6.1': '6 Betrieb und IT/6.1 Standorte und Immobilien',
    '6.2': '6 Betrieb und IT/6.2 Anlagen und Fuhrpark',
    '6.3': '6 Betrieb und IT/6.3 IT und Systeme',
    '6.4': '6 Betrieb und IT/6.4 Versicherungen',
    '7.1': '7 Clean Team/7.1 Kunden und Umsaetze je Kunde',
    '7.3': '7 Clean Team/7.3 Personal und Verguetung im Detail',
    '7.4': '7 Clean Team/7.4 Einkauf und Lieferantenkonditionen',
}

# (Muster auf den Quellpfad, Rubrik offen, Rubrik Clean Team, neuer Name)
# Rubrik offen leer bedeutet: kommt nur ins Clean Team.
REGELN = [
    (r'Teaser und Investment Memorandum.*IM_',            '1.1', '',    'Informationsmemorandum'),
    (r'Teaser und Investment Memorandum.*Teaser',         '1.1', '',    'Teaser'),
    (r'1\.2\.2\.1 ',                                      '2.1', '',    'Gesellschaftsvertrag und Satzung 2010'),
    (r'1\.2\.3\.1 ',                                      '2.2', '',    'Gesellschafterliste 2010'),
    (r'1\.2\.4\.(\d) Gesellschafterbeschluss Ausschuettung (\d{4})',
                                                          '2.2', '',    'Gesellschafterbeschluss Ausschuettung {2}'),
    (r'1\.2\.7\.\d Generalvollmacht (\w+) (\w+)',         '2.3', '7.3', 'Generalvollmacht {rolle}'),
    (r'1\.11\.2\.1 Mietvertrag',                          '6.1', '',    'Mietvertrag Verwaltungsgebaeude'),
    (r'1\.11\.3\.1 ',                                     '6.2', '',    'Anlagenverzeichnis GmbH 31-12-2025'),
    (r'1\.11\.3\.2 ',                                     '6.2', '',    'Anlagenverzeichnis Verwaltungsgesellschaft 31-12-2024'),
    (r'1\.11\.4\.1 ',                                     '6.2', '',    'Fahrzeugpacht 2026'),
    (r'1\.12\.2\.1 ',                                     '6.3', '',    'Softwarelizenz Lexware Financial Office Pro'),
    (r'1\.12\.2\.2 ',                                     '6.3', '',    'Softwarelizenzen ESET Protect Entry'),
    (r'1\.12\.3\.1 ',                                     '6.3', '7.4', 'Mietvertrag IT-Software Vertrag 1'),
    (r'1\.12\.3\.2 ',                                     '6.3', '7.4', 'Mietvertrag IT-Software Vertrag 2'),
    (r'1\.13\.4\.1 ',                                     '6.4', '',    'KFZ-Versicherungsbeitraege 2026'),
    (r'1\.13\.8 ',                                        '6.4', '',    'Betriebsunterbrechungsversicherung'),
    (r'1\.13\.9 ',                                        '6.4', '',    'Gewerbliche Haftpflicht'),
    (r'1\.13\.10 ',                                       '6.4', '',    'Gewerbliche Inhaltsversicherung'),
    (r'1\.10\.6\.1 ',                                     '3.4', '7.1', 'Einbehalte und Buergschaften je Kunde'),
    (r'1\.3\.10\.1 ',                                     '3.4', '',    'Kontoauszug Cashkonto 05-2026'),
    (r'1\.3\.10\.2 ',                                     '3.4', '',    'Kontoauszug Girokonto 05-2026'),
    (r'1\.3\.2\.\d+ BWA (\d{2}-\d{4})',                   '3.2', '',    'BWA {1}'),
    (r'BWA (\d{2}-\d{4})\.pdf',                           '3.2', '',    'BWA {1}'),
    (r'1\.3\.3\.1 ',                                      '3.2', '',    'Summen- und Saldenliste mit Debitoren und Kreditoren 04-2026'),
    (r'Summen- und Saldenliste (\d{2}-\d{4})',            '3.2', '',    'Summen- und Saldenliste {1}'),
    (r'1\.3\.7\.3\.1 ',                                   '3.4', '',    'Leasingbestaetigung Fahrzeug 1'),
    (r'1\.3\.7\.3\.2 ',                                   '3.4', '',    'Leasingbestaetigung Fahrzeug 2'),
    (r'1\.3\.8\.\d Finanzuebersicht Liquiditaetsstatus ([\d-]+)', '3.3', '', 'Liquiditaetsstatus {1}'),
    (r'1\.4\.5\.1 ',                                      '3.5', '',    'Sozialversicherungspruefung 2020 bis 2023'),
    (r'1\.4\.\d+ (.+)\.pdf',                              '3.5', '',    '{1}'),
    (r'1\.7\.1\.1\.1 ',                                   '4.2', '7.1', 'Umsatzliste Top-10-Kunden 2023 bis 2025'),
    (r'1\.8\.1\.1 ',                                      '4.3', '7.4', 'Wichtigste Lieferanten und Subunternehmer'),
    (r'1\.8\.2\.1 ',                                      '4.3', '7.4', 'Rahmenvertrag Lieferant 8'),
    (r'1\.8\.2\.2 ',                                      '4.3', '7.4', 'Rahmenvertrag Lieferant 9 Berufskleidung'),
    (r'1\.8\.2\.3 ',                                      '4.3', '7.4', 'Servicevereinbarung Lieferant 10'),
    (r'1\.9\.1\.1 Organigramm',                           '5.1', '7.3', 'Organigramm'),
    (r'1\.9\.10\.1 ',                                     '5.1', '',    'Kranken- und Unfallstatistik 2022 bis 2026 aggregiert'),
    # Clean Team: Verguetung und Personenbezug, keine zweite Fassung.
    (r'Clean Team/Anstellungsvertrag',                    '',    '7.3', 'Anstellungsvertrag Geschaeftsfuehrer'),
    (r'Clean Team/Gehaltserhoehung Geschaeftsfuehrer ([\d-]+)', '',  '7.3', 'Gehaltserhoehung Geschaeftsfuehrer {1}'),
    (r'Clean Team/Tantiemevereinbarung (\d{4})',          '',    '7.3', 'Tantiemevereinbarung {1}'),
    (r'Clean Team/KFZ-Vollmacht (\w+) (\w+)',             '',    '7.3', 'KFZ-Vollmacht {rolle}'),
    (r'Clean Team/Mitarbeiterliste',                      '',    '7.3', 'Mitarbeiterliste 31-05-2026 pseudonymisiert mit Bruttogehaeltern'),
    (r'Clean Team/Vereinbarung Pauschale Ladung',         '',    '7.3', 'Vereinbarung Pauschale Ladung E-PKW Privatnutzung'),
    (r'Clean Team/Vereinbarung Zweites KFZ',              '',    '7.3', 'Vereinbarung Zweites KFZ Privatnutzung'),
]

# Im Clean Team darf der Klarname stehen, dort ist er ja der Zweck. Nur im
# allgemeinen Datenraum traegt die Datei den Rollennamen.
KLARNAME = {
    'Generalvollmacht Elektromeister.pdf': 'Generalvollmacht Muschweck Stefan.pdf',
    'Generalvollmacht Leitung Verwaltung.pdf': 'Generalvollmacht Baierl Manuela.pdf',
    'KFZ-Vollmacht Elektromeister.pdf': 'KFZ-Vollmacht Muschweck Stefan.pdf',
    'KFZ-Vollmacht Leitung Verwaltung.pdf': 'KFZ-Vollmacht Baierl Manuela.pdf',
    'Organigramm.pdf': 'Organigramm mit Klarnamen.pdf',
    'Rahmenvertrag Lieferant 8.pdf': 'Rahmenvertrag E-Partner.pdf',
    'Rahmenvertrag Lieferant 9 Berufskleidung.pdf': 'Rahmenvertrag Mewa Berufskleidung.pdf',
    'Servicevereinbarung Lieferant 10.pdf': 'Servicevereinbarung Unzer.pdf',
    'Mietvertrag IT-Software Vertrag 1.pdf': 'Mietvertrag Streit Software Vertrag 1.pdf',
    'Mietvertrag IT-Software Vertrag 2.pdf': 'Mietvertrag Streit Software Vertrag 2.pdf',
}

ROLLE_JE_NAME = {
    'muschweck': 'Elektromeister', 'stefan': 'Elektromeister',
    'baierl': 'Leitung Verwaltung', 'manuela': 'Leitung Verwaltung',
    'knaus': 'Geschaeftsfuehrer', 'harald': 'Geschaeftsfuehrer',
}


def rolle_aus(treffer):
    for teil in treffer.groups():
        if teil and teil.lower() in ROLLE_JE_NAME:
            return ROLLE_JE_NAME[teil.lower()]
    return 'Unbekannt'


def plane(wurzeln):
    zeilen = []
    for wurzel in wurzeln:
        for ordner, _, dateien in os.walk(wurzel):
            for name in sorted(dateien):
                if name.startswith('.'):
                    continue
                pfad = os.path.join(ordner, name)
                rest = pfad[len(wurzel):].lstrip('/')
                treffer = None
                for muster, offen, clean, neu in REGELN:
                    treffer = re.search(muster, rest)
                    if treffer:
                        break
                if not treffer:
                    zeilen.append({'quelle': pfad, 'rubrik_offen': '', 'rubrik_clean': '',
                                   'neuer_name': '', 'name_clean': '', 'hinweis': 'KEINE REGEL'})
                    continue
                endung = os.path.splitext(name)[1].lower()
                titel = neu
                for i, g in enumerate(treffer.groups(), start=1):
                    titel = titel.replace('{%d}' % i, (g or '').strip())
                titel = titel.replace('{rolle}', rolle_aus(treffer))
                name_offen = titel + endung
                zeilen.append({'quelle': pfad, 'rubrik_offen': offen, 'rubrik_clean': clean,
                               'neuer_name': name_offen,
                               'name_clean': KLARNAME.get(name_offen, name_offen), 'hinweis': ''})
    return zeilen


if __name__ == '__main__':
    ziel = sys.argv[1]
    zeilen = plane(sys.argv[2:])
    with open(ziel, 'w', newline='', encoding='utf-8') as f:
        s = csv.DictWriter(f, fieldnames=['quelle', 'rubrik_offen', 'rubrik_clean', 'neuer_name', 'name_clean', 'hinweis'])
        s.writeheader()
        s.writerows(zeilen)
    ohne = [z for z in zeilen if z['hinweis']]
    print(f'{len(zeilen)} Dateien geplant, {len(ohne)} ohne Regel')
    for z in ohne:
        print('   ohne Regel:', z['quelle'])
