#!/usr/bin/env python3
# Schwaerzt PDFs wirklich, statt nur schwarze Rechtecke darueber zu legen.
#
# Zwei Wege, je nachdem, was in der Datei steht:
#   Textschicht vorhanden -> pymupdf entfernt den Text und malt den Balken.
#   Reiner Scan           -> die Seite wird zum Bild, der Balken in die Pixel
#                            gebrannt und die Seite als Bild neu gesetzt. Damit
#                            ist unter dem Balken nichts mehr, was man
#                            herauskopieren koennte.
# Die Rolle wird in den Balken geschrieben, damit der Vertrag lesbar bleibt.
import io, json, os, re, sys, hashlib

import pymupdf
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import register

DPI = 200
SCHRIFT = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'


def sauber(wort):
    return re.sub(r'[^0-9a-zäöüß&+.\-]', '', wort.lower())


def stamm(wort):
    """Erstes Glied eines zusammengesetzten Worts: aus
    "DATEV-Rahmenvertrag" wird "datev"."""
    return sauber(wort).split('-')[0]


def zeilen(worte):
    """Worte zu Zeilen gruppieren, damit Muster ueber mehrere Worte greifen."""
    rest = sorted(range(len(worte)), key=lambda i: (round(worte[i]['y0'] / 4), worte[i]['x0']))
    gruppen, aktuell, letzte = [], [], None
    for i in rest:
        y = worte[i]['y0']
        if letzte is None or abs(y - letzte) <= 4:
            aktuell.append(i)
        else:
            gruppen.append(aktuell)
            aktuell = [i]
        letzte = y
    if aktuell:
        gruppen.append(aktuell)
    return gruppen


def finde_folgen(worte, folgen, ausnahmen, mit_anhang=False):
    """Wortfolgen aus dem Register suchen. Gibt (Indizes, Ersatz, Kategorie)."""
    treffer = []
    klein = [sauber(w['t']) for w in worte]
    belegt = set()
    for folge, ersatz in folgen:
        n = len(folge)
        for i in range(len(klein) - n + 1):
            if any(j in belegt for j in range(i, i + n)):
                continue
            if klein[i:i + n - 1] != folge[:n - 1]:
                continue
            # Das letzte Wort darf eine Endung tragen: "E-PARTNERn",
            # "E-PARTNER-VERTRAG". Ein langer Anhang ist ein anderes Wort.
            letztes = klein[i + n - 1]
            passt = letztes.startswith(folge[-1]) and len(letztes) - len(folge[-1]) <= 12
            if not passt and len(folge) == 1:
                # Zusammensetzung mit Bindestrich: "NuernbergMesse-Sondereffekt"
                passt = stamm(klein[i + n - 1]) == folge[-1]
            if not passt:
                continue
            # Steht der Name hier als Teil der Firmierung? Dann bleibt er.
            ist_firma = False
            for aus in ausnahmen:
                m = len(aus)
                if klein[i:i + m] == aus:
                    ist_firma = True
                    break
                # auch wenn die Folge mitten in der Ausnahme beginnt
                for versatz in range(1, m):
                    if klein[max(0, i - versatz):max(0, i - versatz) + m] == aus:
                        ist_firma = True
                        break
                if ist_firma:
                    break
            if ist_firma:
                continue
            ende = i + n
            if mit_anhang:
                while (ende < len(klein) and klein[ende] in register.ANHANG
                       and abs(worte[ende]['y0'] - worte[ende - 1]['y0']) <= 4):
                    ende += 1
            treffer.append((list(range(i, ende)), ersatz, 'Name'))
            belegt.update(range(i, ende))
    return treffer


def finde_muster(worte):
    treffer = []
    for gruppe in zeilen(worte):
        text, karte = '', []
        for i in gruppe:
            if text:
                text += ' '
                karte.append(None)
            for _ in worte[i]['t']:
                karte.append(i)
            text += worte[i]['t']
        for name, muster, ersatz in register.MUSTER:
            for m in re.finditer(muster, text):
                stueck = m.group(0)
                if any(b.lower() in stueck.lower() for b in register.BLEIBT):
                    continue
                betroffen = sorted({karte[p] for p in range(m.start(), m.end()) if karte[p] is not None})
                if betroffen:
                    treffer.append((betroffen, ersatz, name))
    return treffer


def kaesten(worte, indizes):
    """Zusammenhaengende Worte zu einem Kasten zusammenfassen."""
    gruppen, aktuell = [], []
    for i in sorted(indizes):
        if aktuell and i == aktuell[-1] + 1 and abs(worte[i]['y0'] - worte[aktuell[-1]]['y0']) <= 4:
            aktuell.append(i)
        else:
            if aktuell:
                gruppen.append(aktuell)
            aktuell = [i]
    if aktuell:
        gruppen.append(aktuell)
    aus = []
    for g in gruppen:
        x0 = min(worte[i]['x0'] for i in g) - 1
        y0 = min(worte[i]['y0'] for i in g) - 1
        x1 = max(worte[i]['x1'] for i in g) + 1
        y1 = max(worte[i]['y1'] for i in g) + 1
        aus.append((g, pymupdf.Rect(x0, y0, x1, y1)))
    return aus


# Begriffe, die in einer Namensliste stehen bleiben duerfen. Alles andere, was
# kein reiner Zahlenwert ist, verschwindet. Bei Kunden- und Lieferantenlisten
# ist das der einzige sichere Weg: Ein uebersehener Zusatz wie "Immobilien GbR"
# neben der Anschrift verraet die Firma genauso wie ihr Name.
LISTE_BLEIBT = {
    'kundenumsatzliste', 'kundenumssatzliste', 'nach', 'zeitraum', 'statistik', 'standard',
    'umsätze_nach_zeitraum', 'datum', 'von', 'bis', 'jahr', 'gesamt', 'gesamt-umsatz',
    'it.', 'lt.', 'eingrenzung', 'seite', 'uhr', 'bed.:', 'einbehalte', 'bürgschaften',
    'kunde', 'rch.nr.', 'rch.datum', 'betrag', 'fällig', 'bezahlt', 'bürgschaft',
}


def finde_liste(worte):
    """Positivliste: alles schwaerzen, was weder Zahl noch erlaubtes Wort ist."""
    treffer = []
    for i, w in enumerate(worte):
        text = w['t'].strip()
        klein = text.lower().strip('.,:;()')
        if not text:
            continue
        if klein in LISTE_BLEIBT:
            continue
        if re.fullmatch(r'\d{5}', text):
            continue_plz = True   # Postleitzahl: bleibt nicht stehen, sie zeigt auf den Ort
        else:
            continue_plz = False
        if not continue_plz and re.fullmatch(r'[\d.,:/%€\-]+', text):
            continue
        treffer.append(([i], '', 'Listeneintrag'))
    return treffer


def sammle(worte, fassung, modus='standard'):
    if modus == 'liste' and fassung == 'offen':
        return finde_muster(worte) + finde_liste(worte)
    folgen = list(register.PERSONEN)
    if fassung == 'offen':
        folgen = folgen + register.KUNDEN + register.LIEFERANTEN
    if fassung == 'clean':
        folgen = []          # im Clean Team bleiben die Namen stehen
    gefunden = finde_muster(worte)
    if folgen:
        gefunden += finde_folgen(worte, folgen, register.FIRMA_AUSNAHME, mit_anhang=(fassung == 'offen'))
    # je Wort nur ein Ersatz, der erste gewinnt
    je_wort, sauber_liste = {}, []
    for indizes, ersatz, kat in gefunden:
        if any(i in je_wort for i in indizes):
            continue
        for i in indizes:
            je_wort[i] = ersatz
        sauber_liste.append((indizes, ersatz, kat))
    return sauber_liste


def seite_text(doc, nr, funde, worte):
    seite = doc[nr]
    for indizes, ersatz, _ in funde:
        for g, kasten in kaesten(worte, indizes):
            seite.add_redact_annot(kasten, fill=(0, 0, 0))
    seite.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_PIXELS)
    for indizes, ersatz, _ in funde:
        for g, kasten in kaesten(worte, indizes):
            if not ersatz:
                continue
            hoehe = min(9.0, kasten.height * 0.8, kasten.width / (0.52 * len(ersatz)))
            if hoehe >= 4.0:
                seite.insert_textbox(kasten, ersatz, fontsize=hoehe, color=(1, 1, 1),
                                     fontname='helv', align=1)


def seite_bild(doc_neu, seite_alt, funde, worte):
    pix = seite_alt.get_pixmap(dpi=DPI)
    bild = Image.frombytes('RGB', (pix.width, pix.height), pix.samples)
    mal = ImageDraw.Draw(bild)
    faktor = DPI / 72.0
    for indizes, ersatz, _ in funde:
        for g, kasten in kaesten(worte, indizes):
            kiste = [kasten.x0 * faktor, kasten.y0 * faktor, kasten.x1 * faktor, kasten.y1 * faktor]
            mal.rectangle(kiste, fill=(0, 0, 0))
            if not ersatz:
                continue
            hoehe = int(min((kiste[3] - kiste[1]) * 0.8, (kiste[2] - kiste[0]) / (0.55 * len(ersatz))))
            if hoehe < 7:
                continue
            try:
                schrift = ImageFont.truetype(SCHRIFT, hoehe)
            except Exception:
                schrift = ImageFont.load_default()
            mal.text((kiste[0] + 2, kiste[1]), ersatz, fill=(255, 255, 255), font=schrift)
    puffer = io.BytesIO()
    bild.save(puffer, format='JPEG', quality=80)
    neu = doc_neu.new_page(width=seite_alt.rect.width, height=seite_alt.rect.height)
    neu.insert_image(neu.rect, stream=puffer.getvalue())


def bearbeite(quelle, ziel, ocr_datei, fassung, modus='standard'):
    with open(ocr_datei, encoding='utf-8') as f:
        erkannt = json.load(f)
    alt = pymupdf.open(quelle)
    hat_scan = any(s.get('gescannt') for s in erkannt['seiten'])
    zaehlung = {}
    if hat_scan:
        neu = pymupdf.open()
        for s in erkannt['seiten']:
            worte = s.get('worte', [])
            funde = sammle(worte, fassung, modus)
            for _, _, kat in funde:
                zaehlung[kat] = zaehlung.get(kat, 0) + 1
            if s.get('gescannt'):
                seite_bild(neu, alt[s['nr']], funde, worte)
            else:
                seite_text(alt, s['nr'], funde, worte)
                neu.insert_pdf(alt, from_page=s['nr'], to_page=s['nr'])
        neu.save(ziel, garbage=4, deflate=True)
        neu.close()
    else:
        for s in erkannt['seiten']:
            worte = s.get('worte', [])
            funde = sammle(worte, fassung, modus)
            for _, _, kat in funde:
                zaehlung[kat] = zaehlung.get(kat, 0) + 1
            seite_text(alt, s['nr'], funde, worte)
        alt.save(ziel, garbage=4, deflate=True)
    alt.close()
    return zaehlung, hat_scan


def ocr_pfad(quelle, ordner):
    return os.path.join(ordner, hashlib.sha1(quelle.encode()).hexdigest()[:16] + '.json')
