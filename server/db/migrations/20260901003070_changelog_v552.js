/** Changelog v0.552 (Vertrauliches ist auch im Haus nicht der Standard). */
const ENTRY = {
  version: 'v0.552', released_on: '2026-12-19',
  title: 'Clean Team faellt nicht mehr beilaeufig aus dem Datenraum',
  items: [
    'Gemeldet, sinngemaess: „wenn ich alle Dokumente runterlade, kann das Clean-Team-Verzeichnis ungesichert heruntergeladen werden." Nach aussen war die Grenze dicht, der Pruefstand misst das in drei Wegen. Nach innen nicht',
    'Wer zum Team gehoert, zog mit einem Klick alles auf seinen Rechner, Gehaltslisten eingeschlossen. Ab diesem Moment weiss die Plattform nichts mehr davon, und ein Download-Ordner ist kein Datenraum',
    'Das Sammelarchiv laesst vertrauliche Zweige ab jetzt draussen, auch fuer das eigene Haus. Ein ausgewaehlter vertraulicher Ordner liefert in dieser Betriebsart nichts',
    'Wer den vertraulichen Teil braucht, holt ihn gesondert: eigener Knopf, Rueckfrage, eigenes Archiv, eigener Name und ein eigener Eintrag im Pruefprotokoll. Ein Archiv mit Gehaltslisten darf sich spaeter nicht von einem ohne unterscheiden lassen, nur weil beide gleich heissen',
    'Wer den vertraulichen Ordner selbst waehlt, bekommt ihn weiterhin: Dann ist er die Wahl und nicht ein Beifang',
    'Ein unbekannter Wunsch faellt auf die strengste Betriebsart zurueck, nicht auf die bequemste',
    'Fuer Interessenten aendert sich nichts. Ihre Bewertung hat Vertrauliches nie freigegeben, und sie entscheidet weiterhin zuerst',
  ],
};
exports.up = async function (knex) {
  const exists = await knex('changelog').where({ version: ENTRY.version }).first().catch(() => null);
  if (!exists) await knex('changelog').insert({ tenant_id: 1, version: ENTRY.version, released_on: ENTRY.released_on, title: ENTRY.title, items_json: JSON.stringify(ENTRY.items) });
};
exports.down = async function (knex) { await knex('changelog').where({ version: ENTRY.version }).del().catch(() => {}); };
