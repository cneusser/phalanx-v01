// ─────────────────────────────────────────────────────────────────────────────
// Alles entziehen, nicht nur den Datenraum (v0.526)
//
// Anlass, wörtlich: „Sie soll auch nicht auf das Exposé zugreifen können."
//
// Der Befund davor: „Zugang entziehen" setzt die Stufe auf „NDA
// unterschrieben" zurück, und genau dort hängt das Schloss für das Exposé und
// das Q&A. Wer den Datenraum entzieht, nimmt also weniger weg, als er glaubt.
// Das stand so in der Oberfläche nirgends.
//
// Geprüft wird beides nebeneinander, denn der Unterschied ist der Punkt:
//
//   · Nach „Datenraum entziehen" ist das Exposé weiterhin offen.
//   · Nach „Alles entziehen" ist es zu.
//   · Der öffentliche Teaser bleibt in beiden Fällen sichtbar.
//   · Ohne Begründung geht der vollständige Entzug nicht.
// ─────────────────────────────────────────────────────────────────────────────

const { hochfahren, zaehler } = require('./lauf');

const PORT = 5620;

(async () => {
  const { db, ruf, alsNutzer, mandat, kaeufer, stufe } = await hochfahren({ port: PORT });
  const { ok, schluss } = zaehler();
  const { stageAllows } = require(`${__dirname}/../../utils/dealStateMachine`);

  const admin = await db.get("SELECT * FROM users WHERE role = 'super_admin' ORDER BY id LIMIT 1");
  const tAdmin = alsNutzer(admin);
  const pid = await mandat('PRUEF_ENTZUG');

  async function mitZugang(email, name) {
    const u = await kaeufer(email, { vorname: name, nachname: 'Entzug' });
    await db.run('DELETE FROM interests WHERE project_id = ? AND buyer_id = ?', [pid, u.id]).catch(() => {});
    await db.run("INSERT INTO interests (tenant_id, project_id, buyer_id, stage) VALUES (1, ?, ?, 'dataroom_granted')", [pid, u.id]);
    await db.run('DELETE FROM nda_requests WHERE project_id = ? AND user_id = ?', [pid, u.id]).catch(() => {});
    await db.run(
      "INSERT INTO nda_requests (tenant_id, project_id, user_id, status, signed_at) VALUES (1, ?, ?, 'signed', now())",
      [pid, u.id]);
    return u;
  }

  console.log('\n══ Der Befund: Datenraum entziehen laesst das Exposé offen ══');
  {
    const u = await mitZugang('pruef.entzug.teil@pruefstand.invalid', 'Tina');
    const r = await ruf(`/api/admin/projects/${pid}/interests/${u.id}/revoke-dataroom`,
      { token: tAdmin, methode: 'POST', koerper: {} });
    ok('der Entzug laeuft', r.status === 200, `${r.status} ${(r.text || '').slice(0, 120)}`);
    const s = await stufe(pid, u.id);
    ok('die Stufe faellt auf nda_signed', s === 'nda_signed', String(s));
    ok('und damit bleibt das Exposé offen', stageAllows(s, 'im') === true, String(s));
    ok('das Q&A ebenfalls', stageAllows(s, 'qa') === true, String(s));
    ok('der Datenraum ist zu', stageAllows(s, 'dataroom') === false, String(s));
  }

  console.log('\n══ Alles entziehen schliesst auch das Exposé ══');
  {
    const u = await mitZugang('pruef.entzug.ganz@pruefstand.invalid', 'Gerd');
    const r = await ruf(`/api/admin/projects/${pid}/interests/${u.id}/revoke-all`,
      { token: tAdmin, methode: 'POST', koerper: { grund: 'Arbeitet beim Wettbewerb.' } });
    ok('der Entzug laeuft', r.status === 200, `${r.status} ${(r.text || '').slice(0, 140)}`);
    ok('die vorherige Stufe wird gemeldet', r.daten.vorher === 'dataroom_granted', String(r.daten.vorher));
    const s = await stufe(pid, u.id);
    ok('die Stufe steht auf rejected', s === 'rejected', String(s));
    ok('das Exposé ist zu', stageAllows(s, 'im') === false, String(s));
    ok('das Q&A ist zu', stageAllows(s, 'qa') === false, String(s));
    ok('die Detailangaben sind zu', stageAllows(s, 'details') === false, String(s));
    ok('der Datenraum ist zu', stageAllows(s, 'dataroom') === false, String(s));
    ok('der oeffentliche Teaser bleibt', stageAllows(s, 'teaser') === true, String(s));

    const rechte = await db.all('SELECT resource FROM permissions WHERE project_id = ? AND user_id = ?', [pid, u.id]);
    ok('und es bleibt kein Einzelrecht stehen', (rechte || []).length === 0, JSON.stringify(rechte));
  }

  console.log('\n══ Ohne Begruendung nicht ══');
  {
    const u = await mitZugang('pruef.entzug.ohne@pruefstand.invalid', 'Ohne');
    const r = await ruf(`/api/admin/projects/${pid}/interests/${u.id}/revoke-all`,
      { token: tAdmin, methode: 'POST', koerper: {} });
    ok('abgewiesen', r.status === 400, String(r.status));
    ok('mit eigenem Kennzeichen', r.json && r.json.code === 'GRUND_FEHLT', JSON.stringify(r.json && r.json.code));
    const s = await stufe(pid, u.id);
    ok('und nichts wurde geaendert', s === 'dataroom_granted', String(s));
  }

  console.log('\n══ Der Entzug steht im Pruefpfad, mit Begruendung ══');
  {
    const z = await db.get(
      "SELECT details FROM audit_logs WHERE action = 'ZUGANG_VOLLSTAENDIG_ENTZOGEN' ORDER BY id DESC LIMIT 1");
    ok('der Eintrag ist da', !!z, JSON.stringify(z));
    ok('mit der Begruendung', z && /Wettbewerb/.test(z.details || ''), String(z && z.details));
    ok('und mit der vorherigen Stufe', z && /dataroom_granted/.test(z.details || ''), String(z && z.details));
  }

  console.log('\n══ Ein unbekannter Vorgang und ein Interessent ══');
  {
    const fremd = await kaeufer('pruef.entzug.fremd@pruefstand.invalid', { vorname: 'Mia', nachname: 'Fremd' });
    const a = await ruf(`/api/admin/projects/${pid}/interests/${fremd.id}/revoke-all`,
      { token: tAdmin, methode: 'POST', koerper: { grund: 'Gibt es gar nicht.' } });
    ok('ohne Vorgang kommt nichts', a.status === 404, String(a.status));
    const b = await ruf(`/api/admin/projects/${pid}/interests/1/revoke-all`,
      { token: alsNutzer(fremd), methode: 'POST', koerper: { grund: 'Versuch.' } });
    ok('und ein Interessent kommt nicht heran', b.status === 403, String(b.status));
  }

  console.log('\n══ Die Oberflaeche sagt den Unterschied ══');
  {
    const quelle = require('fs').readFileSync(`${__dirname}/../../../client/src/components/ContactDrawer.jsx`, 'utf8');
    ok('beide Knoepfe sind da', /Datenraum entziehen\s*</.test(quelle) && /Alles entziehen\s*</.test(quelle));
    ok('der Unterschied steht daneben', /bleiben dann offen/.test(quelle));
    ok('und es wird nach dem Grund gefragt', /erklärt in einem halben Jahr/.test(quelle));
  }

  schluss();
})().catch((e) => { console.error('ABBRUCH:', e.message, '\n', (e.stack || '').split('\n').slice(0, 5).join('\n')); process.exit(1); });
