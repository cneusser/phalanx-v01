# Namensregister Projekt FARADAY.
#
# Zwei Dinge stehen hier zusammen, die oft verwechselt werden:
# Schwaerzen heisst, eine Angabe verschwindet. Pseudonymisieren heisst, sie
# wird durch eine Rolle ersetzt, die ueberall dieselbe bleibt. Das zweite ist
# im Datenraum fast immer das Bessere: Ein Vertrag, in dem "Herr [Name]" zu
# "[Geschaeftsfuehrer]" wird, bleibt lesbar; ein Vertrag voller schwarzer
# Balken ist wertlos.
#
# Die Firma selbst bleibt lesbar. Sie steht im Handelsregister, und wer im
# Datenraum ist, hat den NDA unterschrieben. Der Personenname in der Firmierung
# ist deshalb ausgenommen: "Harald Knaus - Der Elektroprofi GmbH" bleibt,
# "Herrn Harald Knaus, geb. ..." wird ersetzt.

FIRMA_AUSNAHME = [
    # Wortfolgen, in denen der Personenname Teil des Firmennamens ist.
    ['harald', 'knaus', '-', 'der'],
    ['harald', 'knaus', 'der'],
    ['knaus', '-', 'der', 'elektroprofi'],
    ['knaus', 'der', 'elektroprofi'],
]

# Personen: Wortfolge (klein geschrieben) -> Rolle. Laengere Folgen zuerst.
PERSONEN = [
    (['harald', 'knaus'], '[Geschaeftsfuehrer]'),
    (['knaus', 'harald'], '[Geschaeftsfuehrer]'),
    (['manuela', 'baierl'], '[Leitung Verwaltung]'),
    (['baierl', 'manuela'], '[Leitung Verwaltung]'),
    (['stefan', 'muschweck'], '[Elektromeister]'),
    (['muschweck', 'stefan'], '[Elektromeister]'),
    (['jonas', 'heep'], '[Mitarbeiter 1]'),
    (['walter', 'hofmeier'], '[Mitarbeiter 2]'),
    (['dennis', 'calgi'], '[Mitarbeiter 3]'),
    (['michael', 'morche'], '[Mitarbeiter 4]'),
    (['nils', 'freitag'], '[Mitarbeiter 5]'),
    (['steffen', 'franke'], '[Mitarbeiter 6]'),
    (['gerald', 'jusa'], '[Mitarbeiter 7]'),
    (['michaela', 'schorr'], '[Mitarbeiterin 8]'),
    (['silke', 'knauber'], '[Kundenberaterin Bank]'),
    (['edith', 'schmidt'], '[Sachbearbeiterin Gemeinde]'),
    (['oliver', 'di', 'bella'], '[Pruefer Rentenversicherung]'),
    # Kunden, die natuerliche Personen sind.
    (['gabi', 'und', 'benno', 'meier'], '[Privatkunde 1]'),
    (['brigitte', 'und', 'roland', 'herzog'], '[Privatkunde 2]'),
    (['jochen', 'wissinger'], '[Privatkunde 3]'),
    # Einzelnamen zuletzt, damit die Paare zuerst greifen.
    (['knaus'], '[Geschaeftsfuehrer]'),
    (['baierl'], '[Leitung Verwaltung]'),
    (['muschweck'], '[Elektromeister]'),
    (['knauber'], '[Kundenberaterin Bank]'),
    (['morche'], '[Mitarbeiter 4]'),
    (['schorr'], '[Mitarbeiterin 8]'),
    (['hofmeier'], '[Mitarbeiter 2]'),
    (['heep'], '[Mitarbeiter 1]'),
    (['jusa'], '[Mitarbeiter 7]'),
    (['calgi'], '[Mitarbeiter 3]'),
    (['herzog'], '[Privatkunde 2]'),
    (['wissinger'], '[Privatkunde 3]'),
]

# Kunden und Lieferanten: nur fuer die Fassung im allgemeinen Datenraum.
# Die Klarfassung liegt im Clean Team.
# Anhaengsel, die nach einem Firmennamen mitgeschwaerzt werden. Sonst bleibt
# "[Kunde 9] Immobilien GbR" stehen, und das ist zusammen mit der Anschrift
# in derselben Zeile schon wieder eine Spur.
ANHANG = {'gmbh', 'ag', 'kg', 'gbr', 'ohg', 'eg', 'e.g.', 'mbh', 'co', 'co.', '&',
          'stiftung', 'immobilien', 'bauunternehmen', 'bauunt', 'gruppe', 'holding',
          'sag', 'tgm', 'se', 'ug', 'kgaa', 'elektro', 'messe'}

KUNDEN = [
    (['kirchliches'], '[Kunde 1]'),
    (['kirchliches', 'wohnungsunternehmen'], '[Kunde 1]'),
    (['nuernbergmesse'], '[Kunde 2]'),
    (['nürnbergmesse'], '[Kunde 2]'),
    (['datev'], '[Kunde 3]'),
    (['markt', 'allersberg'], '[Kunde 4]'),
    (['sparkasse', 'mittelfranken'], '[Kunde 5]'),
    (['hans', 'meier'], '[Kunde 6]'),
    (['elektro-wagner'], '[Kunde 7]'),
    (['sk+', 'tgm'], '[Kunde 8]'),
    (['geisler', '&', 'rehm'], '[Kunde 9]'),
    (['spie', 'sag'], '[Kunde 10]'),
    (['st.-joseph-stiftung'], '[Kunde 11]'),
    (['joseph-stiftung'], '[Kunde 11]'),
]

LIEFERANTEN = [
    (['bender'], '[Lieferant 1]'),
    (['fega', '&', 'schmitt'], '[Lieferant 2]'),
    (['fega'], '[Lieferant 2]'),
    (['kbr'], '[Lieferant 3]'),
    (['lichtzentrale'], '[Lieferant 4]'),
    (['mennekes'], '[Lieferant 5]'),
    (['m-t-n'], '[Lieferant 6]'),
    (['nux'], '[Lieferant 7]'),
    (['e-partner'], '[Lieferant 8]'),
    (['mewa'], '[Lieferant 9]'),
    (['unzer'], '[Lieferant 10]'),
    (['streit', 'software'], '[Lieferant 11]'),
    (['streit', 'v.1'], '[Lieferant 11]'),
    (['streit-artikel-'], '[Lieferant 11]'),
]

# Angaben, die immer verschwinden, egal in welcher Fassung.
# Als regulaerer Ausdruck ueber den Text einer Zeile.
MUSTER = [
    ('IBAN', r'\bDE\s?[0-9OIX]{2}(?:\s?[0-9A-ZOIX]{2,6}){3,6}\b', '[IBAN geschwaerzt]'),
    ('Geburtsdatum', r'geb\.?\s*(?:am\s*)?\d{1,2}\.\d{1,2}\.\d{4}', 'geb. [Datum geschwaerzt]'),
    ('Privatanschrift', r'Peter[-\s]?K[oö]feler[-\s]?Str\w*\.?\s*\d+[a-z]?', '[Privatanschrift geschwaerzt]'),
    ('Mailadresse einer Person', r'[a-zA-Z]+\.[a-zA-Z]+@[\w.-]+', '[E-Mail geschwaerzt]'),
    ('Verweis auf einen Lieferanten', r'\S*(?:unzer|mewa|datev|streit-software)\.(?:com|de|eu)\S*', '[Verweis geschwaerzt]'),
    # Die Kontonummern des Unternehmens stehen in den Auszuegen auch ohne
    # IBAN-Kopf. Sie werden namentlich gefuehrt, damit keine fremden
    # Zahlenkolonnen verschwinden.
    ('Kontonummer', r'\b0*(?:231216797|231435140|240101394)\b', '[Kontonummer geschwaerzt]'),
    ('Kontonummer in Vierergruppen', r'\b0?231\s?(?:2167\s?97|4351\s?40)\b', '[Kontonummer geschwaerzt]'),
    ('Sozialversicherungsnummer', r'\b\d{2}\s?\d{6}\s?[A-Z]\s?\d{3}\b', '[SV-Nummer geschwaerzt]'),
]

# Firmenanschrift und Firmenmail bleiben stehen: sie sind oeffentlich und der
# Kaeufer braucht sie. Diese Ausnahmen gelten gegen die Muster oben.
BLEIBT = [
    'info@der-elektroprofi.de',
    'www.der-elektroprofi.de',
    'neusser@phalanx.de',
]
