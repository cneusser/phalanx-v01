#!/usr/bin/env python3
# Zweiter Durchgang auf der bereits geschwaerzten Fassung.
#
# Warum das noetig ist: Beim Schwaerzen eines Scans wird die Seite neu
# gerastert. Die Bilderkennung liest danach nicht genau dasselbe wie vorher,
# mal weniger, mal mehr. Was im ersten Lauf unleserlich war, kann im zweiten
# erkennbar sein. Deshalb wird die fertige Datei noch einmal gelesen und, wenn
# dabei etwas aus dem Register auftaucht, ein zweites Mal geschwaerzt.
import json, os, shutil, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import schwaerzen


def main(bau, nachkontrolle, bereiche):
    nachgebessert = []
    for datei in sorted(os.listdir(nachkontrolle)):
        with open(os.path.join(nachkontrolle, datei), encoding='utf-8') as f:
            erkannt = json.load(f)
        pfad = erkannt['pfad']
        if not pfad.startswith(bau) or not any(b in pfad for b in bereiche):
            continue
        funde = 0
        for seite in erkannt['seiten']:
            funde += len(schwaerzen.sammle(seite.get('worte', []), 'offen'))
        if not funde:
            continue
        zwischen = pfad + '.neu'
        zaehlung, _ = schwaerzen.bearbeite(pfad, zwischen,
                                           os.path.join(nachkontrolle, datei), 'offen')
        with open(zwischen, 'rb') as a, open(pfad, 'wb') as b:
            shutil.copyfileobj(a, b)
        os.unlink(zwischen)
        nachgebessert.append((pfad[len(bau):].lstrip('/'), zaehlung))
    for name, z in nachgebessert:
        print(f'  nachgebessert: {name}  {z}')
    print(f'{len(nachgebessert)} Dateien im zweiten Durchgang nachgebessert')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3:] or ['/'])
