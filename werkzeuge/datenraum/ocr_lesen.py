#!/usr/bin/env python3
# Liest jede PDF-Seite als Wortliste mit Koordinaten ein: entweder aus der
# vorhandenen Textschicht oder, wenn keine da ist, aus der Bilderkennung.
# Das Ergebnis liegt als JSON je Datei im Zwischenspeicher, damit die
# folgenden Schritte nicht erneut erkennen muessen.
import json, os, subprocess, sys, tempfile, hashlib
import pymupdf

DPI = 200
SKALA = 72.0 / DPI


def worte_aus_textschicht(seite):
    worte = []
    for x0, y0, x1, y1, wort, *_ in seite.get_text('words'):
        if wort.strip():
            worte.append({'t': wort, 'x0': x0, 'y0': y0, 'x1': x1, 'y1': y1, 'quelle': 'text'})
    return worte


def worte_aus_bild(seite):
    pix = seite.get_pixmap(dpi=DPI)
    with tempfile.NamedTemporaryFile(suffix='.png', delete=False) as f:
        pfad = f.name
    pix.save(pfad)
    try:
        roh = subprocess.run(['tesseract', pfad, 'stdout', '-l', 'deu', 'tsv'],
                             capture_output=True, text=True).stdout
    finally:
        os.unlink(pfad)
    worte = []
    for zeile in roh.splitlines()[1:]:
        s = zeile.split('\t')
        if len(s) < 12:
            continue
        text = s[11].strip()
        if not text:
            continue
        try:
            links, oben, breit, hoch, zuversicht = int(s[6]), int(s[7]), int(s[8]), int(s[9]), float(s[10])
        except ValueError:
            continue
        if zuversicht < 0:
            continue
        worte.append({'t': text, 'x0': links * SKALA, 'y0': oben * SKALA,
                      'x1': (links + breit) * SKALA, 'y1': (oben + hoch) * SKALA,
                      'quelle': 'ocr', 'sicher': zuversicht})
    return worte


def lies(pfad):
    doc = pymupdf.open(pfad)
    seiten = []
    for nr, seite in enumerate(doc):
        worte = worte_aus_textschicht(seite)
        gescannt = len(' '.join(w['t'] for w in worte).strip()) < 40
        if gescannt:
            worte = worte_aus_bild(seite)
        seiten.append({'nr': nr, 'breite': seite.rect.width, 'hoehe': seite.rect.height,
                       'gescannt': gescannt, 'worte': worte})
    doc.close()
    return seiten


def main(wurzeln, ziel):
    os.makedirs(ziel, exist_ok=True)
    for wurzel in wurzeln:
        for ordner, _, dateien in os.walk(wurzel):
            for name in sorted(dateien):
                if not name.lower().endswith('.pdf'):
                    continue
                pfad = os.path.join(ordner, name)
                schluessel = hashlib.sha1(pfad.encode()).hexdigest()[:16]
                aus = os.path.join(ziel, schluessel + '.json')
                if os.path.exists(aus):
                    continue
                try:
                    seiten = lies(pfad)
                except Exception as fehler:
                    seiten = [{'fehler': str(fehler)}]
                with open(aus, 'w', encoding='utf-8') as f:
                    json.dump({'pfad': pfad, 'seiten': seiten}, f, ensure_ascii=False)
                gescannt = sum(1 for s in seiten if s.get('gescannt'))
                print(f'{len(seiten):3d} Seiten, davon {gescannt:3d} erkannt  {pfad}', flush=True)


if __name__ == '__main__':
    main(sys.argv[2:], sys.argv[1])
