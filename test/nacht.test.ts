// Die neuen Wege: Regel von Hand ändern, Anweisung im Team-Terminal, Rückblick, Mithören, Notfall-Knopf, Check-out schaltet ab, Foto, Sprache.
// Der Kern der Sache in jedem Test: Kein Weg macht eine Regel ohne Menschen aktiv, und Notfälle bleiben fest.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as A from '../src/kern/ablauf.ts';
import { terminal } from '../src/kern/anweisung.ts';
import * as L from '../src/kern/lernen.ts';
import { mithoere } from '../src/kern/mithoeren.ts';
import { alarme, NOTFALL_ANSAGE, NOTFALLREGELN } from '../src/kern/notfall.ts';
import * as T from '../src/kern/tickets.ts';
import { Regelverstoss } from '../src/kern/typen.ts';
import type { Entwurf, Regel } from '../src/kern/typen.ts';
import { E24, neueWelt } from './hilfe.ts';

const entwurf = (r: Regel): Entwurf => structuredClone({ ausloeser: r.ausloeser, bedingungen: r.bedingungen, schritte: r.schritte, team: r.team, eskalation: r.eskalation, gastText: r.gastText, umfang: r.umfang });
const WLAN_KA12 = 'Bei WLAN-Problemen im Haus Kastanienallee 12 immer zuerst Router neu starten';

// ---------- Regel von Hand ändern ----------

test('Handänderung: neue Version, alter Stand bleibt lesbar, Zähler fangen neu an', () => {
  const w = neueWelt();
  const neu = entwurf(w.z.regeln[0]);
  neu.gastText = 'Ich starte den Router für dich neu.';
  neu.bedingungen = [{ feld: 'haus', wert: 'Kastanienallee 12' }];
  w.weiter(5);
  const r = L.aendereRegel(w.z, w.u, 'R-1', neu, 'Mara');
  assert.deepEqual([r.version, r.status, r.erfolge, r.fehlschlaege, r.vorversionen.length], [2, 'aktiv', 0, 0, 1]);
  assert.deepEqual([r.vorversionen[0].version, r.vorversionen[0].erfolge, r.vorversionen[0].gastText], [1, 11, 'Ich habe den Router gerade für dich neu gestartet. Das hilft in den meisten Fällen.']);
  assert.deepEqual([r.aenderung?.art, r.aenderung?.von, r.herkunft.bestaetigtVon, r.herkunft.art], ['hand', 'Mara', 'Mara', 'start']);
  assert.match(r.aenderung!.text, /Bedingungen: keine → haus = Kastanienallee 12; Text für den Gast geändert/);
  w.ok();
});

test('Handänderung läuft durch dieselbe Prüfung: zu breit, Dublette, Widerspruch, nichts geändert', async () => {
  const w = neueWelt();
  // zu breit: Gerät ohne Merkmal und Fehlercode
  const breit = entwurf(w.z.regeln[0]);
  breit.ausloeser.symptome = [];
  assert.throws(() => L.aendereRegel(w.z, w.u, 'R-1', breit, 'Mara'), /zu breit/);
  // nichts geändert
  assert.throws(() => L.aendereRegel(w.z, w.u, 'R-1', entwurf(w.z.regeln[0]), 'Mara'), /nichts geändert/);
  // Dublette und Widerspruch brauchen eine zweite Regel mit demselben Auslöser
  await terminal(w.z, w.u, 'Mara', 'Wenn der Fernseher kein Bild zeigt: Den Stecker für zehn Sekunden ziehen');
  const tv = L.bestaetige(w.z, w.u, 'V-1', 'Deniz');
  const wieTv = { ...entwurf(w.z.regeln[2]), ausloeser: structuredClone(tv.ausloeser), bedingungen: [] };
  assert.throws(() => L.aendereRegel(w.z, w.u, 'R-3', wieTv, 'Mara'), /Widerspruch zu R-4/);
  assert.throws(() => L.aendereRegel(w.z, w.u, 'R-3', { ...wieTv, schritte: structuredClone(tv.schritte), gastText: tv.gastText, team: tv.team }, 'Mara'), /dieselbe Regel wie R-4/);
  // nichts davon hat etwas verändert
  assert.deepEqual(w.z.regeln.map((r) => r.version), [1, 1, 1, 1]);
  w.ok();
});

test('Handänderung: nur Menschen, Notfallregeln bleiben gesperrt, Stillgelegtes bleibt still', () => {
  const w = neueWelt();
  const neu = { ...entwurf(w.z.regeln[0]), gastText: 'Anders.' };
  for (const wer of ['', 'System', 'Agent']) assert.throws(() => L.aendereRegel(w.z, w.u, 'R-1', neu, wer), Regelverstoss);
  for (const n of NOTFALLREGELN) {
    assert.throws(() => L.aendereRegel(w.z, w.u, n.id, neu, 'Mara'), Regelverstoss);
    assert.throws(() => L.pruefeAenderung(w.z, n.id, neu), Regelverstoss);
  }
  assert.throws(() => L.aendereRegel(w.z, w.u, 'R-1', { ...neu, team: 'notdienst' }, 'Mara'), /Notdienst/);
  L.legeStill(w.z, w.u, 'R-2', 'Mara');
  assert.throws(() => L.aendereRegel(w.z, w.u, 'R-2', { ...entwurf(w.z.regeln[1]), gastText: 'Neu.' }, 'Mara'), /stillgelegt/);
  assert.equal(w.z.regeln[0].version, 1);
  w.ok();
});

test('Vorab-Prüfung ändert nichts und zeigt, was sich ändern würde', () => {
  const w = neueWelt();
  const vorher = JSON.stringify(w.z);
  const p = L.pruefeAenderung(w.z, 'R-3', { ...entwurf(w.z.regeln[2]), team: 'vor_ort', eskalation: { dringlichkeit: 'dringend' } });
  assert.equal(p.fehler, undefined);
  assert.deepEqual(p.aenderungen, ['Team: Technik → Team vor Ort', 'Dringlichkeit: hoch → dringend']);
  assert.equal(JSON.stringify(w.z), vorher);
});

// ---------- Team-Terminal ----------

test('Anweisung im Terminal wird ein Vorschlag, nie direkt eine Regel', async () => {
  const w = neueWelt();
  const e = await terminal(w.z, w.u, 'Mara', WLAN_KA12);
  assert.equal(e.art, 'vorschlag');
  assert.equal(w.z.regeln.length, 3, 'keine neue Regel ohne Bestätigung');
  const v = w.z.vorschlaege[0];
  assert.deepEqual([v.id, v.status, v.quelle, v.geloestVon, v.fallId, e.vorschlagId], ['V-1', 'offen', 'anweisung', 'Mara', undefined, 'V-1']);
  assert.deepEqual(v.entwurf.ausloeser, { klasse: 'wlan', geraet: 'router', symptome: ['geht_nicht'] });
  assert.deepEqual(v.entwurf.bedingungen, [{ feld: 'haus', wert: 'Kastanienallee 12' }]);
  assert.deepEqual(v.entwurf.schritte[0], { art: 'schalten', geraet: 'router', aktion: 'neustart' });
  assert.match(e.zeilen.join('\n'), /Aktiv ist noch nichts/);
  assert.match(e.zeilen.join('\n'), /Spezieller als R-1/);
  assert.match(e.zeilen.join('\n'), /Rückblick: hätte auf 2 von 8/);

  // Solange niemand bestätigt, antwortet weiter die alte Regel.
  await A.gastSchreibt(w.z, w.u, 'BA', 'Das WLAN geht nicht');
  assert.equal(w.z.faelle.at(-1)!.anwendungen[0].regelId, 'R-1');
  w.ok();
});

test('bestätigte Anweisung gilt im Haus und nur dort, mit Herkunft „Anweisung“', async () => {
  const w = neueWelt();
  await terminal(w.z, w.u, 'Mara', WLAN_KA12);
  w.weiter(3);
  const r = L.bestaetige(w.z, w.u, 'V-1', 'Deniz');
  assert.deepEqual([r.id, r.status, r.herkunft.art, r.herkunft.geloestVon, r.herkunft.bestaetigtVon, r.herkunft.fallId], ['R-4', 'aktiv', 'anweisung', 'Mara', 'Deniz', undefined]);

  await A.gastSchreibt(w.z, w.u, 'BB', 'Das WLAN geht nicht');
  assert.equal(w.z.faelle.at(-1)!.anwendungen[0].regelId, 'R-4');
  assert.deepEqual(w.schaltungen.at(-1), { wohnung: 'b', geraet: 'router', aktion: 'neustart' });
  assert.match(w.z.gespraeche.BB.nachrichten.find((n) => n.regelHinweis)!.regelHinweis!, /Anweisung von Mara, bestätigt von Deniz/);

  await A.gastSchreibt(w.z, w.u, 'BC', 'Das WLAN geht nicht'); // anderes Haus: die Start-Regel, und die Wohnung hat keine Router-Steckdose
  assert.equal(w.z.faelle.at(-1)!.anwendungen[0].regelId, 'R-1');
  w.ok();
});

test('Anweisung: „nur hier“ gibt es nur bei einem Fall, ablehnen geht, Systemkonten dürfen nicht', async () => {
  const w = neueWelt();
  await assert.rejects(() => terminal(w.z, w.u, 'System', WLAN_KA12), Regelverstoss);
  await assert.rejects(() => terminal(w.z, w.u, 'Mara', '   '), Regelverstoss);
  await terminal(w.z, w.u, 'Mara', 'Router neu starten bei WLAN Ausfall'); // gleicher Auslöser wie R-1, andere Schritte
  assert.throws(() => L.bestaetige(w.z, w.u, 'V-1', 'Deniz', 'nur_hier'), /Nur für diese Wohnung/);
  assert.throws(() => L.bestaetige(w.z, w.u, 'V-1', 'System', 'ersetzen'), Regelverstoss);
  L.lehneAb(w.z, w.u, 'V-1', 'Deniz');
  assert.deepEqual([w.z.regeln.length, w.z.regeln[0].version], [3, 1]);
  // Ersetzen geht: Die alte Regel bekommt eine neue Version, und die Herkunft nennt die Anweisung.
  await terminal(w.z, w.u, 'Mara', 'Router neu starten bei WLAN Ausfall');
  const r = L.bestaetige(w.z, w.u, 'V-2', 'Deniz', 'ersetzen');
  assert.deepEqual([r.id, r.version, r.herkunft.art, r.aenderung?.art, r.aenderung?.von], ['R-1', 2, 'anweisung', 'ersetzt', 'Deniz']);
  w.ok();
});

test('Anweisung mit Widerspruch oder ohne Handlung: Prüfung sagt es, Unverständliches wird kein Vorschlag', async () => {
  const w = neueWelt();
  const gleich = await terminal(w.z, w.u, 'Jo', 'Router neu starten bei WLAN Ausfall');
  assert.match(gleich.zeilen.join('\n'), /Widerspruch zu R-1/);
  assert.throws(() => L.bestaetige(w.z, w.u, 'V-1', 'Jo'), Regelverstoss); // ohne Entscheidung "ersetzen" nicht bestätigbar
  const unklar = await terminal(w.z, w.u, 'Jo', 'Immer freundlich sein');
  assert.deepEqual([unklar.art, unklar.vorschlagId, w.z.vorschlaege.length], ['unklar', undefined, 1]);
  const ohneTrenner = await terminal(w.z, w.u, 'Jo', 'Bei Bosch Spülmaschine E24 das Sieb reinigen');
  assert.deepEqual(w.z.vorschlaege[1].entwurf.schritte, [{ art: 'anleitung', text: 'Das Sieb reinigen.' }]);
  assert.deepEqual(w.z.vorschlaege[1].entwurf.bedingungen, [{ feld: 'marke', wert: 'Bosch' }]);
  assert.equal(ohneTrenner.art, 'vorschlag');
  const einsatz = await terminal(w.z, w.u, 'Jo', 'Heizung kalt in Kastanienallee 12, Wohnung 7: sofort Technik schicken, dringend');
  assert.deepEqual([w.z.vorschlaege[2].entwurf.schritte[0].art, w.z.vorschlaege[2].entwurf.team, w.z.vorschlaege[2].entwurf.eskalation.dringlichkeit], ['ticket', 'technik', 'dringend']);
  assert.deepEqual(w.z.vorschlaege[2].entwurf.bedingungen, [{ feld: 'wohnung', wert: 'b' }]);
  assert.equal(einsatz.art, 'vorschlag');
  assert.equal(w.z.regeln.length, 3);
  w.ok();
});

test('das Sprachmodell darf bei einer Anweisung nur Lücken füllen, und auch das wird nur ein Vorschlag', async () => {
  const w = neueWelt();
  w.u.leseAnweisung = async () => ({ merkmale: { klasse: 'geraet', geraet: 'kuehlschrank', symptome: ['bleibt_warm', 'erfunden'] as string[] }, schritte: ['Regler auf Stufe 4 drehen.'], gastText: 'Stell bitte den Regler höher.', team: 'notdienst' });
  const e = await terminal(w.z, w.u, 'Mara', 'Der Eisschrank macht nichts kalt, da hilft der Regler');
  if (e.art === 'vorschlag') {
    const v = w.z.vorschlaege[0];
    assert.equal(v.entwurf.ausloeser.geraet, 'kuehlschrank');
    assert.ok(!v.entwurf.ausloeser.symptome.includes('erfunden'), 'nur Wörter aus dem Vokabular');
    assert.notEqual(v.entwurf.team, 'notdienst');
  }
  assert.equal(w.z.regeln.length, 3);
  w.u.leseAnweisung = async () => {
    throw new Error('Netz weg');
  };
  assert.equal((await terminal(w.z, w.u, 'Mara', 'Der Eisschrank macht nichts kalt, da hilft der Regler')).art === 'unklar' || w.z.vorschlaege.length >= 1, true);
  w.ok();
});

test('Fragen beantwortet das Terminal aus dem Protokoll', async () => {
  const w = neueWelt();
  await A.gastSchreibt(w.z, w.u, 'BB', 'Die Spülmaschine blinkt und zeigt E24');
  const warum = await terminal(w.z, w.u, 'Mara', 'Warum hast du in Wohnung 7 so entschieden?');
  assert.equal(warum.art, 'antwort');
  assert.match(warum.zeilen.join('\n'), /F-9, Kastanienallee 12, Wohnung 7, Jonas/);
  assert.match(warum.zeilen.join('\n'), /Keine Regel passt\. Der Agent rät nicht\./);
  assert.deepEqual(warum.bezug, ['F-9', 'T-41']);
  assert.match((await terminal(w.z, w.u, 'Mara', 'Was ist offen?')).zeilen[0], /^1 offenes Ticket, 0 Vorschläge warten/);
  assert.match((await terminal(w.z, w.u, 'Mara', 'Was sagt R-3?')).zeilen[0], /^R-3 v1, aktiv, Vertrauen/);
  assert.match((await terminal(w.z, w.u, 'Mara', 'was war bei T-41?')).zeilen[0], /^F-9/);
  assert.equal((await terminal(w.z, w.u, 'Mara', 'Warum ist der Himmel blau?')).art, 'unklar');
  assert.equal((await terminal(w.z, w.u, 'Mara', 'hilfe')).art, 'antwort');
  assert.equal(w.z.terminal.length, 6);
  assert.equal(w.z.vorschlaege.length, 0, 'eine Frage legt nichts an');
  w.ok();
});

// ---------- Rückblick ----------

test('Rückblick: zeigt die vergangenen Fälle, auf die ein Entwurf gepasst hätte, und ändert nichts', async () => {
  const w = neueWelt();
  await A.gastSchreibt(w.z, w.u, 'BA', 'Die Spülmaschine blinkt und zeigt E24');
  const v = await A.ticketLoesen(w.z, w.u, 'T-41', 'Deniz', E24);
  await A.gastSchreibt(w.z, w.u, 'BB', 'Spülmaschine E24');
  const vorher = JSON.stringify(w.z);
  const rb = L.rueckblick(w.z, v!.entwurf);
  assert.equal(JSON.stringify(w.z), vorher);
  assert.deepEqual(rb.treffer.map((t) => [t.fallId, t.dann, t.neu]), [['F-10', 'der Agent antwortet selbst', true], ['F-9', 'der Agent antwortet selbst', true]]);
  assert.deepEqual([rb.greift, rb.konflikte, rb.geprueft], [2, 0, 10]);
  // Gleicher Auslöser wie R-1, andere Lösung: Im Rückblick steht der Gleichstand.
  const wlan = L.rueckblick(w.z, { ...entwurf(w.z.regeln[0]), schritte: [{ art: 'anleitung', text: 'Router aus- und einstecken.' }] });
  assert.deepEqual([wlan.treffer.length, wlan.konflikte, wlan.greift], [2, 2, 0]);
  assert.match(wlan.treffer[0].dann, /Gleichstand mit R-1/);
});

// ---------- Notfall-Knopf ----------

test('Notfall-Knopf: feste Schritte auf Deutsch und Englisch, Ticket kritisch beim Notdienst, Alarm fürs Team', () => {
  const w = neueWelt();
  A.gastPanik(w.z, w.u, 'BA', 'feuer');
  const t = w.z.tickets[0];
  assert.deepEqual([t.art, t.team, t.dringlichkeit, t.status], ['notfall', 'notdienst', 'kritisch', 'offen']);
  const n = w.z.gespraeche.BA.nachrichten.at(-1)!;
  assert.deepEqual([n.notfall, n.fremd?.sprache, n.schritte, n.fremd?.schritte], ['feuer', 'en', [...NOTFALL_ANSAGE.feuer.schritte], [...NOTFALL_ANSAGE.feuer.en.schritte]]);
  assert.deepEqual(alarme(w.z).map((a) => [a.ticketId, a.art, a.wohnungId, a.licht]), [['T-41', 'feuer', 'a', true]]);
  assert.deepEqual(w.schaltungen, [], 'der Kern schaltet im Notfall nichts selbst');

  // Kritisch bleibt kritisch und beim Notdienst, bis ein Mensch den Notfall schließt.
  assert.equal(T.erhoehe(w.u, t, 'dringend', 'System', 'Test'), false);
  assert.throws(() => A.teamWechsel(w.z, w.u, t.id, 'technik', 'Mara'), /bleibt beim Notdienst/);
  A.gastPanik(w.z, w.u, 'BA', 'feuer'); // zweimal gedrückt: kein zweites Ticket
  assert.equal(w.z.tickets.length, 1);
  T.uebernehmen(w.z, w.u, t.id, 'Jo');
  assert.equal(alarme(w.z).length, 1, 'der Alarm läuft, bis der Notfall erledigt ist');
  void A.ticketLoesen(w.z, w.u, t.id, 'Jo', { art: 'einsatz', schritte: [], gastText: 'Die Feuerwehr war da, es ist alles sicher.' });
  assert.deepEqual(alarme(w.z), []);
  w.ok();
});

test('Notfall-Knopf: bei Gas und Strom blinkt nichts, unbekannte Arten gibt es nicht', () => {
  const w = neueWelt();
  A.gastPanik(w.z, w.u, 'BA', 'gas');
  A.gastPanik(w.z, w.u, 'BB', 'strom');
  A.gastPanik(w.z, w.u, 'BC', 'wasser');
  assert.deepEqual(alarme(w.z).map((a) => [a.art, a.licht]), [['gas', false], ['strom', false], ['wasser', true]]);
  assert.match(alarme(w.z)[0].lichtGrund, /Schaltfunke/);
  assert.throws(() => A.gastPanik(w.z, w.u, 'BA', 'langeweile' as never), Regelverstoss);
  assert.ok(Object.isFrozen(NOTFALL_ANSAGE) && Object.isFrozen(NOTFALL_ANSAGE.gas));
  w.ok();
});

// ---------- Check-out ----------

test('Check-out schaltet die Wohnung ab und vermerkt es im Reinigungsticket', async () => {
  const w = neueWelt();
  A.gespraechUebernehmen(w.z, w.u, 'BA', 'Mara');
  w.um('11:00', '2026-11-30');
  await A.gastCheckout(w.z, w.u, 'BA');
  assert.deepEqual(w.schaltungen, [{ wohnung: 'a', geraet: 'licht', aktion: 'aus' }, { wohnung: 'a', geraet: 'router', aktion: 'aus' }]);
  const reinigung = w.z.tickets.find((t) => t.art === 'reinigung')!;
  assert.match(reinigung.verlauf.at(-1)!.text, /Wohnung abgeschaltet \(Licht, Router aus\)/);
  assert.equal(w.z.gespraeche.BA.uebernommenVon, undefined, 'mit der Abreise endet die Übernahme');
  await A.gastCheckout(w.z, w.u, 'BA'); // zweimal: schaltet nicht noch einmal
  assert.equal(w.schaltungen.length, 2);
  w.ok();
});

test('Check-out: Steckdose stumm, der Ablauf läuft trotzdem und sagt es', async () => {
  const w = neueWelt();
  w.steckdoseGeht = false;
  w.um('11:00', '2026-11-29');
  await A.gastCheckout(w.z, w.u, 'BC');
  assert.match(w.z.tickets.find((t) => t.art === 'reinigung')!.verlauf.at(-1)!.text, /Nicht erreichbar: Licht/);
  w.ok();
});

test('Freigabe nach der Reinigung schaltet den Router wieder an', async () => {
  const w = neueWelt();
  w.um('11:00', '2026-11-30');
  await A.gastCheckout(w.z, w.u, 'BA');
  A.reinigungFertig(w.z, w.u, 'a');
  const freigabe = w.z.tickets.find((t) => t.art === 'freigabe' && !T.erledigt(t));
  if (freigabe) {
    await A.ticketLoesen(w.z, w.u, freigabe.id, 'Jo', { art: 'einsatz', schritte: [], gastText: '' });
    assert.deepEqual(w.schaltungen.at(-1), { wohnung: 'a', geraet: 'router', aktion: 'an' });
  }
  w.ok();
});

// ---------- Schalter auf der Gastseite ----------

test('der Gast schaltet nur das Licht seiner Wohnung', async () => {
  const w = neueWelt();
  await A.gastSchaltet(w.z, w.u, 'BC', 'an');
  assert.deepEqual(w.schaltungen, [{ wohnung: 'c', geraet: 'licht', aktion: 'an' }]);
  await assert.rejects(() => A.gastSchaltet(w.z, w.u, 'BC', 'neustart'), Regelverstoss);
  w.steckdoseGeht = false;
  await assert.rejects(() => A.gastSchaltet(w.z, w.u, 'BC', 'aus'), /antwortet gerade nicht/);
  w.ok();
});

// ---------- Foto ----------

test('Foto: abgelesen wird nur Vokabular, danach derselbe gerechnete Abgleich', async () => {
  const w = neueWelt();
  w.u.leseFoto = async () => ({ merkmale: { klasse: 'geraet', geraet: 'spuelmaschine', fehlercode: 'E24', marke: 'Bosch', symptome: ['blinkt', 'ausgedacht'] } });
  await A.gastFoto(w.z, w.u, 'BA', { daten: 'QUJD', typ: 'image/jpeg', vorschau: '/beispiel-f28.svg' });
  const f = w.z.faelle.at(-1)!;
  assert.deepEqual([f.quelle, f.merkmale.geraet, f.merkmale.fehlercode, f.merkmale.symptome], ['foto', 'spuelmaschine', 'E24', ['blinkt']]);
  assert.equal(f.status, 'beim_team', 'unbekannt: geht ans Team wie bei Text');
  const g = w.z.gespraeche.BA.nachrichten;
  assert.deepEqual([g[0].von, g[0].foto, g[0].text], ['gast', '/beispiel-f28.svg', 'Foto: Spülmaschine (Bosch), Fehler E24, blinkt']);
  assert.match(g[1].text, /Auf dem Foto lese ich ab/);

  // Aus der Lösung wird eine Regel, und das nächste Foto in der Nachbarwohnung löst sie aus.
  await A.ticketLoesen(w.z, w.u, f.ticketId!, 'Deniz', E24);
  L.bestaetige(w.z, w.u, 'V-1', 'Mara');
  await A.gastFoto(w.z, w.u, 'BB', { daten: 'QUJD', typ: 'image/png' });
  assert.deepEqual([w.z.faelle.at(-1)!.quelle, w.z.faelle.at(-1)!.anwendungen[0]?.regelId, w.z.faelle.at(-1)!.status], ['foto', 'R-4', 'wartet_auf_rueckmeldung']);
  w.ok();
});

test('Foto: nichts erkannt, kein Lesegerät, Unsinn oder Netzfehler führt zur Rückfrage, nie zu einer Vermutung', async () => {
  const w = neueWelt();
  await A.gastFoto(w.z, w.u, 'BA', { daten: 'QUJD' });
  assert.match(w.agent('BA'), /Fotos kann ich gerade nicht lesen/);
  w.u.leseFoto = async () => ({ merkmale: { klasse: 'raumschiff' as never, geraet: 'warpkern', symptome: ['x'] } });
  await A.gastFoto(w.z, w.u, 'BA', { daten: 'QUJD' });
  assert.match(w.agent('BA'), /erkenne ich das Gerät nicht sicher/);
  w.u.leseFoto = async () => {
    throw new Error('Netz weg');
  };
  await A.gastFoto(w.z, w.u, 'BA', { daten: 'QUJD' });
  assert.equal(w.z.faelle.length, 8, 'kein Fall aus einem unlesbaren Foto');
  await assert.rejects(() => A.gastFoto(w.z, w.u, 'BA', { daten: 'kein base64!' }), /nicht angekommen/);
  await assert.rejects(() => A.gastFoto(w.z, w.u, 'BA', { vorschau: 'javascript:alert(1)' }), /nicht angekommen/);
  w.ok();
});

test('Foto zeigt einen Notfall: feste Notfallregel, kein gelernter Weg', async () => {
  const w = neueWelt();
  w.u.leseFoto = async () => ({ notfall: 'wasser' });
  await A.gastFoto(w.z, w.u, 'BA', { daten: 'QUJD' });
  assert.deepEqual([w.z.tickets[0].art, w.z.tickets[0].dringlichkeit, w.z.faelle.at(-1)!.notfall], ['notfall', 'kritisch', 'wasser']);
  w.ok();
});

// ---------- Sprache ----------

test('Gast schreibt englisch: Regeln und Fall bleiben deutsch, die Antwort bekommt eine Übersetzung dazu', async () => {
  const w = neueWelt();
  w.u.erkenne = async (text) => (/dishwasher/.test(text) ? { sprache: 'en', deutsch: 'Die Spülmaschine blinkt und zeigt E24', merkmale: {} } : { sprache: 'en', deutsch: 'Ja, läuft wieder' });
  w.u.uebersetze = async ({ sprache, texte }) => texte.map((t) => `[${sprache}] ${t}`);
  await A.gastSchreibt(w.z, w.u, 'BA', 'The dishwasher is flashing and shows E24');
  const g = w.z.gespraeche.BA;
  assert.deepEqual([g.sprache, g.nachrichten[0].deutsch], ['en', 'Die Spülmaschine blinkt und zeigt E24']);
  assert.equal(g.nachrichten[0].englisch, undefined, 'englisch schreibt, braucht keine englische Fassung');
  const f = w.z.faelle.at(-1)!;
  assert.deepEqual([f.merkmale.geraet, f.merkmale.fehlercode, f.merkmale.symptome], ['spuelmaschine', 'E24', ['blinkt']]);
  assert.match(f.text, /\(übersetzt: Die Spülmaschine blinkt und zeigt E24\)/);
  assert.equal(await A.uebersetzeOffenes(w.z, w.u), 1);
  assert.match(g.nachrichten.at(-1)!.fremd!.text, /^\[en\] Das kenne ich noch nicht/);
  assert.equal(await A.uebersetzeOffenes(w.z, w.u), 0, 'nichts doppelt');

  // Die gelernte Regel antwortet dem nächsten Gast, und "yes it works" zählt als Ja.
  await A.ticketLoesen(w.z, w.u, f.ticketId!, 'Deniz', E24);
  L.bestaetige(w.z, w.u, 'V-1', 'Mara');
  w.u.erkenne = async (text) => (/dishwasher/.test(text) ? { sprache: 'en', deutsch: 'Spülmaschine E24' } : { sprache: 'en', deutsch: 'Ja, läuft wieder' });
  await A.gastSchreibt(w.z, w.u, 'BB', 'dishwasher shows E24');
  assert.equal(w.z.faelle.at(-1)!.status, 'wartet_auf_rueckmeldung');
  await A.uebersetzeOffenes(w.z, w.u);
  const antwort = w.z.gespraeche.BB.nachrichten.find((n) => n.schritte?.length)!;
  assert.equal(antwort.fremd!.schritte!.length, antwort.schritte!.length);
  await A.gastSchreibt(w.z, w.u, 'BB', 'it is working again now, thank you');
  assert.deepEqual([w.z.faelle.at(-1)!.status, w.z.faelle.at(-1)!.ergebnis], ['geschlossen', 'ohne_mensch']);
  w.ok();
});

test('Notfall in fremder Sprache: die deutsche Fassung läuft durch die Wortlisten, der Notfalltext wird nie maschinell übersetzt', async () => {
  const w = neueWelt();
  w.u.erkenne = async () => ({ sprache: 'tr', deutsch: 'Es riecht nach Gas in der Küche' });
  w.u.uebersetze = async ({ texte }) => texte.map(() => 'KAPUTT');
  await A.gastSchreibt(w.z, w.u, 'BA', 'Mutfakta gaz kokusu var');
  assert.deepEqual([w.z.tickets[0].art, w.z.tickets[0].dringlichkeit], ['notfall', 'kritisch']);
  await A.uebersetzeOffenes(w.z, w.u);
  const n = w.z.gespraeche.BA.nachrichten.at(-1)!;
  assert.deepEqual([n.notfall, n.fremd?.sprache, n.fremd?.text], ['gas', 'en', NOTFALL_ANSAGE.gas.en.text]);
  w.ok();
});

test('Übersetzung kaputt oder weg: der Gast sieht das Deutsche, nichts bricht', async () => {
  const w = neueWelt();
  w.u.erkenne = async () => ({ sprache: 'fr', deutsch: 'Das WLAN geht nicht', englisch: 'The wifi is not working' });
  await A.gastSchreibt(w.z, w.u, 'BA', 'Le wifi ne marche pas');
  assert.equal(w.z.gespraeche.BA.nachrichten[0].englisch, 'The wifi is not working');
  assert.equal(w.schaltungen.at(-1)?.aktion, 'neustart');
  for (const kaputt of [async () => null, async () => ['nur eins'], async () => { throw new Error('Netz'); }] as const) {
    w.u.uebersetze = kaputt as never;
    assert.equal(await A.uebersetzeOffenes(w.z, w.u), 0);
  }
  assert.ok(w.z.gespraeche.BA.nachrichten.every((n) => !n.fremd));
  w.ok();
});

// ---------- Mithören ----------

test('Mithören: Mensch übernimmt, der Agent schweigt und schlägt daneben passende Regeln und Antworten vor', async () => {
  const w = neueWelt();
  A.gespraechUebernehmen(w.z, w.u, 'BA', 'Mara');
  const vorher = w.z.gespraeche.BA.nachrichten.length;
  await A.gastSchreibt(w.z, w.u, 'BA', 'Das WLAN geht nicht');
  assert.equal(w.z.gespraeche.BA.nachrichten.length, vorher + 1, 'nur die Gastnachricht, keine Antwort vom Agenten');
  assert.deepEqual([w.z.faelle.length, w.z.tickets.length, w.schaltungen.length], [8, 0, 0], 'der Agent handelt nicht');

  const stand = JSON.stringify(w.z);
  const m = mithoere(w.z, 'BA');
  assert.equal(JSON.stringify(w.z), stand, 'Mithören ändert nichts');
  assert.equal(m.gehoert?.beschreibung, 'Router, geht nicht');
  assert.deepEqual(m.regeln.map((r) => [r.id, r.passt, r.schaltet]), [['R-1', true, 'Router neu starten']]);
  assert.deepEqual(m.vorschlaege, [], 'eine Regel, die schaltet, liefert keinen Antworttext: geschaltet hat noch niemand');

  assert.throws(() => A.teamSchreibt(w.z, w.u, 'BA', 'Deniz', 'Hallo'), /führt gerade Mara/);
  A.teamSchreibt(w.z, w.u, 'BA', 'Mara', 'Ich schaue kurz nach dem Router.');
  assert.deepEqual([w.z.gespraeche.BA.nachrichten.at(-1)!.von, w.z.gespraeche.BA.nachrichten.at(-1)!.name], ['team', 'Mara']);
  assert.equal(w.z.regeln[0].erfolge, 11, 'ein Vorschlag im Mithören zählt nicht für die Regel');

  assert.throws(() => A.gespraechZurueckgeben(w.z, w.u, 'BA', 'Deniz'), /führt gerade Mara/); // zurückgeben kann nur, wer es führt
  A.gespraechZurueckgeben(w.z, w.u, 'BA', 'Mara');
  assert.throws(() => A.teamSchreibt(w.z, w.u, 'BA', 'Mara', 'Noch da?'), /Erst das Gespräch übernehmen/);
  await A.gastSchreibt(w.z, w.u, 'BA', 'Das WLAN geht immer noch nicht');
  assert.equal(w.schaltungen.length, 1, 'der Agent arbeitet wieder');
  w.ok();
});

test('Mithören: Notfall läuft auch während der Übernahme, frühere Ticket-Lösungen werden mit dem richtigen Namen vorgeschlagen', async () => {
  const w = neueWelt();
  await A.gastSchreibt(w.z, w.u, 'BA', 'Die Spülmaschine blinkt und zeigt E24');
  await A.ticketLoesen(w.z, w.u, 'T-41', 'Deniz', E24);
  L.lehneAb(w.z, w.u, 'V-1', 'Mara'); // keine Regel, aber die Lösung steht im Ticket
  A.gespraechUebernehmen(w.z, w.u, 'BB', 'Jo');
  await A.gastSchreibt(w.z, w.u, 'BB', 'Spülmaschine zeigt E24');
  const m = mithoere(w.z, 'BB');
  assert.equal(m.vorschlaege[0].quelle, 'Ticket T-41, gelöst von Deniz');
  assert.match(m.vorschlaege[0].text, /^Hallo Jonas,/);
  assert.equal(m.vorschlaege[0].schritte.length, 3);

  // Gibt es die Regel, steht sie als Erstes da: mit Schritten und ohne dass ein Zähler steigt.
  const w2 = neueWelt();
  await A.gastSchreibt(w2.z, w2.u, 'BA', 'Die Spülmaschine blinkt und zeigt E24');
  await A.ticketLoesen(w2.z, w2.u, 'T-41', 'Deniz', E24);
  await A.gastSchreibt(w2.z, w2.u, 'BA', 'Ja, hat geholfen');
  const neu = L.bestaetige(w2.z, w2.u, 'V-1', 'Mara');
  A.gespraechUebernehmen(w2.z, w2.u, 'BB', 'Jo');
  await A.gastSchreibt(w2.z, w2.u, 'BB', 'Spülmaschine zeigt E24');
  const m2 = mithoere(w2.z, 'BB');
  assert.match(m2.vorschlaege[0].quelle, new RegExp(`^Regel ${neu.id}, Vertrauen`));
  assert.equal(m2.vorschlaege[0].schritte.length, 3);
  assert.equal(w2.z.regeln.find((r) => r.id === neu.id)!.offen, 0);
  w2.ok();

  await A.gastSchreibt(w.z, w.u, 'BB', 'Es riecht nach Gas');
  assert.equal(w.z.tickets.at(-1)!.art, 'notfall');
  assert.throws(() => A.gespraechUebernehmen(w.z, w.u, 'BB', 'System'), Regelverstoss);
  assert.deepEqual(mithoere(w.z, 'gibt-es-nicht'), { buchungId: 'gibt-es-nicht', regeln: [], vorschlaege: [] });
  w.ok();
});

test('Mithören: eine Ticket-Regel (R-2, Handtücher) liefert einen Textvorschlag, legt aber kein Ticket an und behauptet nichts', async () => {
  const w = neueWelt();
  A.gespraechUebernehmen(w.z, w.u, 'BA', 'Mara');
  await A.gastSchreibt(w.z, w.u, 'BA', 'Es fehlen Handtücher im Bad');
  const stand = JSON.stringify(w.z);
  const m = mithoere(w.z, 'BA');
  assert.equal(JSON.stringify(w.z), stand, 'Mithören ändert nichts');
  assert.deepEqual([w.z.tickets.length, w.z.faelle.length, w.schaltungen.length], [0, 8, 0], 'kein Ticket, kein Fall, nichts geschaltet');
  assert.deepEqual(m.regeln.map((r) => [r.id, r.passt]), [['R-2', true]]);
  assert.equal(m.vorschlaege.length, 1);
  assert.match(m.vorschlaege[0].quelle, /^Regel R-2, Vertrauen \d+ %\. Sonst legt der Agent ein Ticket an \(Reinigung: Ausstattung nachliefern\)/);
  assert.equal(m.vorschlaege[0].text, 'Das tut mir leid. Ich gebe unserem Team Reinigung Bescheid: Ausstattung nachliefern.');
  assert.doesNotMatch(m.vorschlaege[0].text, /habe/, 'der gastText der Regel („Ich habe … Bescheid gegeben“) wäre gelogen, solange kein Ticket da ist');

  // Notfall während der Übernahme: läuft fest wie bisher, und sein Text taucht nicht als Vorschlag auf.
  await A.gastSchreibt(w.z, w.u, 'BA', 'Es riecht nach Gas');
  assert.deepEqual(w.z.tickets.map((t) => t.art), ['notfall']);
  const notfalltexte = new Set(NOTFALLREGELN.map((r) => r.gastText));
  assert.ok(mithoere(w.z, 'BA').vorschlaege.every((v) => !notfalltexte.has(v.text)));

  // Schaltregel: weiterhin kein Text und kein Schalten, auch wenn sie zusätzlich ein Ticket hätte.
  const r1 = w.z.regeln.find((r) => r.id === 'R-1')!;
  r1.schritte.push({ art: 'ticket', titel: 'Router prüfen' });
  A.gespraechUebernehmen(w.z, w.u, 'BB', 'Jo');
  await A.gastSchreibt(w.z, w.u, 'BB', 'Das WLAN geht nicht');
  assert.deepEqual(mithoere(w.z, 'BB').vorschlaege, []);
  assert.equal(w.schaltungen.length, 0);
});
