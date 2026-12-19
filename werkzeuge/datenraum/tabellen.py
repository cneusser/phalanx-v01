#!/usr/bin/env python3
# Tabellen fuer den allgemeinen Datenraum aufbereiten. Alte .xls-Dateien
# koennen nicht zurueckgeschrieben werden, sie werden als .xlsx neu gebaut.
import os, re, shutil

import openpyxl
import xlrd

import register


def ersetze_text(text):
    """Namen aus dem Register durch die Rolle ersetzen, Rest bleibt."""
    if not isinstance(text, str) or not text.strip():
        return text, 0
    neu, treffer = text, 0
    folgen = register.PERSONEN + register.KUNDEN + register.LIEFERANTEN
    for folge, ersatz in sorted(folgen, key=lambda f: -len(' '.join(f[0]))):
        muster = r'\b' + r'[\s\-]*'.join(re.escape(t) for t in folge) + r'\w*'
        neu, n = re.subn(muster, ersatz, neu, flags=re.IGNORECASE)
        treffer += n
    for _, m, ersatz in register.MUSTER:
        neu, n = re.subn(m, ersatz, neu)
        treffer += n
    return neu, treffer


def lies(pfad):
    """Blattname -> Liste von Zeilen."""
    if pfad.lower().endswith('.xlsx'):
        wb = openpyxl.load_workbook(pfad, data_only=True)
        return {ws.title: [list(r) for r in ws.iter_rows(values_only=True)] for ws in wb.worksheets}
    wb = xlrd.open_workbook(pfad)
    return {ws.name: [ws.row_values(i) for i in range(ws.nrows)] for ws in wb.sheets()}


def schreibe(blaetter, ziel):
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    for name, zeilen in blaetter.items():
        ws = wb.create_sheet(title=name[:31])
        for zeile in zeilen:
            ws.append([z if not isinstance(z, float) or z == z else None for z in zeile])
    wb.save(ziel)


def aufbereiten(quelle, ziel, leere_spalten=()):
    """Offene Fassung einer Tabelle. leere_spalten sind Spalten, die ganz
    verschwinden, etwa Anschriften in einer Lieferantenliste."""
    blaetter = lies(quelle)
    treffer = 0
    for name, zeilen in blaetter.items():
        for zeile in zeilen:
            for i, wert in enumerate(zeile):
                if i in leere_spalten and isinstance(wert, str) and wert.strip():
                    zeile[i] = '[geschwaerzt]'
                    treffer += 1
                    continue
                neu, n = ersetze_text(wert)
                zeile[i] = neu
                treffer += n
    if not ziel.lower().endswith('.xlsx'):
        ziel = os.path.splitext(ziel)[0] + '.xlsx'
    schreibe(blaetter, ziel)
    return ziel, treffer


def kopiere(quelle, ziel):
    shutil.copy2(quelle, ziel)
    return ziel, 0
