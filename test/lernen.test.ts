import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentUeberstimmen, gastCheckout, gastSchreibt, regelFreigeben, ticketLoesen } from '../src/kern/ablauf.ts';
import { bestaetige, aendereVorschlag, fuelle, gibFrei, legeStill, lehneAb, leseEntwurf, neutralisiere, pruefe } from '../src/kern/lernen.ts';
import { NOTFALLREGELN } from '../src/kern/notfall.ts';
import { Regelverstoss } from '../src/kern/typen.ts';
import type { Regel, Vorschlag } from '../src/kern/typen.ts';
import { E24, neueWelt } from './hilfe.ts';
import type { Welt } from './hilfe.ts';

// Gast meldet, Team löst: liefert den Vorschlag.
async function loese(w: Welt, buchung: string, text: string, loesung = E24, person = 'Deniz'): Promise<Vorschlag> {
  await gastSchreibt(w.z, w.u, buchung, text);
  const t = w.z.tickets.findLast((x) => x.status === 'offen')!;
  return (await ticketLoesen(w.z, w.u, t.id, person, loesung))!;
}
const lerne = async (w: Welt, buchung: string, text: string, loesung = E24): Promise<Regel> => bestaetige(w.z, w.u, (await loese(w, buchung, text, loesung)).id, 'Mara');

test('Namen raus, Platzhalter rein, beim Anwenden wieder gefüllt', () => {
  const t = neutralisiere('Hallo Lena, in der Kastanienallee 12, Wohnung 3 hilft das. Gruß an Lena Brandt.', 'Lena Brandt', 'Kastanienallee 12, Wohnung 3');
  assert.equal(t, 'Hallo {gast}, in der {wohnung} hilft das. Gruß an {gast}.');
  assert.equal(neutralisiere('Die Lenaustraße bleibt', 'Lena Brandt', 'x'), 'Die Lenaustraße bleibt');
  assert.equal(fuelle(t, 'Jonas Keller', 'Wohnung 7'), 'Hallo Jonas, in der Wohnung 7 hilft das. Gruß an Jonas.');
});

test('verallgemeinert: Wohnung und Gast fallen weg, Fehlercode bleibt, Marke kommt als Bedingung dazu', async () => {
  const w = neueWelt();
  const v = await loese(w, 'BA', 'Die Spülmaschine in Wohnung 3 blinkt und zeigt E24');
  assert.deepEqual(v.entwurf.ausloeser, { klasse: 'geraet', geraet: 'spuelmaschine', fehlercode: 'E24', symptome: [] });
  assert.deepEqual(v.entwurf.bedingungen, [{ feld: 'marke', wert: 'Bosch' }]);
  assert.deepEqual(v.weggelassen, ['Wohnung „Kastanienallee 12, Wohnung 3“', 'Gast Lena Brandt', 'Merkmal „blinkt“ (der Fehlercode reicht)']);
  assert.equal(v.entwurf.gastText, 'Hallo {gast}, E24 heißt bei Bosch: Das Wasser läuft nicht ab. Meist ist nur das Sieb zu.');
  assert.equal(v.entwurf.team, 'technik');
  assert.equal(v.entwurf.schritte.length, 3);
  assert.deepEqual(v.pruefung, { gesperrt: undefined, widersprueche: [], hinweise: [] });
  w.ok();
});

test('Zentralheizung: die Lösung gilt nur im selben Haus, nie in einer Wohnung mit eigener Therme', async () => {
  const w = neueWelt();
  for (const x of w.z.wohnungen) if (x.id !== 'c') x.geraete = [...x.geraete.filter((g) => g.art !== 'therme'), { art: 'heizung' }]; // a und b hängen an der Heizung des Hauses
  const regel = await lerne(w, 'BA', 'Die Dusche ist eiskalt und die Heizkörper auch', {
    art: 'anleitung',
    schritte: ['Die Hausverwaltung wartet die Zentralheizung, Montag geht es wieder.'],
    gastText: 'Im ganzen Haus ist gerade die Heizung aus. Das liegt nicht an deiner Wohnung.',
  });
  assert.deepEqual(regel.bedingungen, [{ feld: 'haus', wert: 'Kastanienallee 12' }]);
  assert.match(w.z.tickets[0].titel, /^Zentralheizung, /); // keine eigene Therme, also nicht "Therme" im Titel
  const tickets = w.z.tickets.length;
  const verlauf = (b: string) => (w.z.gespraeche[b]?.nachrichten ?? []).filter((n) => n.von !== 'gast').map((n) => n.text).join('\n');
  await gastSchreibt(w.z, w.u, 'BB', 'Die Dusche bleibt kalt');
  assert.match(verlauf('BB'), /ganzen Haus/);
  assert.equal(w.z.tickets.length, tickets, 'Nachbar im selben Haus: Regel statt Ticket');
  await gastSchreibt(w.z, w.u, 'BC', 'Die Dusche bleibt kalt');
  assert.doesNotMatch(verlauf('BC'), /ganzen Haus/);
  assert.equal(w.z.tickets.length, tickets + 1, 'anderes Haus mit eigener Therme: Ticket statt falscher Antwort');
  assert.match(w.z.tickets.at(-1)!.titel, /^Therme/);
  w.ok();
});

test('ohne Fehlercode bleiben die Merkmale im Auslöser', async () => {
  const w = neueWelt();
  const v = await loese(w, 'BA', 'Die Waschmaschine piept und rattert');
  assert.deepEqual(v.entwurf.ausloeser, { klasse: 'geraet', geraet: 'waschmaschine', symptome: ['laut', 'piept'] });
  assert.deepEqual(v.entwurf.bedingungen, []);
});

test('keine Regel wird ohne einen Menschen aktiv', async () => {
  const w = neueWelt();
  const v = await loese(w, 'BA', 'Die Spülmaschine zeigt E24');
  assert.equal(w.z.regeln.length, 3); // gelöst heißt noch nicht gelernt
  for (const niemand of ['', '  ', 'System', 'Agent']) assert.throws(() => bestaetige(w.z, w.u, v.id, niemand), Regelverstoss);
  assert.equal(w.z.regeln.length, 3);
  const r = bestaetige(w.z, w.u, v.id, 'Mara');
  assert.equal(r.status, 'aktiv');
  assert.equal(r.vertrauen, 0.8);
  assert.deepEqual(r.herkunft, { art: 'gelernt', fallId: 'F-9', ticketId: 'T-41', geloestVon: 'Deniz', bestaetigtVon: 'Mara', bestaetigtUm: w.u.jetzt().toISOString() });
  assert.deepEqual(v.ergebnis, { art: 'neu', regelId: 'R-4', version: 1 });
  assert.throws(() => bestaetige(w.z, w.u, v.id, 'Mara'), /schon entschieden/);
  assert.equal(w.z.regeln.length, 4);
  w.ok();
});

test('abgelehnter Vorschlag wird nie zur Regel', async () => {
  const w = neueWelt();
  const v = await loese(w, 'BA', 'Die Spülmaschine zeigt E24');
  lehneAb(w.z, w.u, v.id, 'Mara');
  assert.throws(() => bestaetige(w.z, w.u, v.id, 'Mara'), /schon entschieden/);
  assert.equal(w.z.regeln.length, 3);
});

test('Dublette: gleiche Lösung für denselben Auslöser ergibt keine zweite Regel', async () => {
  const w = neueWelt();
  const r = await lerne(w, 'BA', 'Die Spülmaschine zeigt E24');
  legeStillUndZurueck(w, r); // nur damit die Regel in B nicht automatisch greift
  const v = await loese(w, 'BB', 'Spülmaschine Fehler E24', { ...E24, gastText: 'Hallo Jonas, das Sieb ist zu.' });
  assert.equal(v.pruefung.dublette, r.id);
  const wieder = bestaetige(w.z, w.u, v.id, 'Mara');
  assert.equal(wieder.id, r.id);
  assert.equal(v.ergebnis!.art, 'zusammengefuehrt');
  assert.equal(w.z.regeln.filter((x) => x.status !== 'stillgelegt').length, 4);
  w.ok();
});
// Hilfsgriff für den Test oben: Ausnahme für Wohnung b, damit der Fall dort beim Team landet.
function legeStillUndZurueck(w: Welt, r: Regel) {
  r.ausnahmen.push({ wohnungId: 'b', grund: 'Test', von: 'Mara', um: w.u.jetzt().toISOString() });
}

test('Widerspruch: gleicher Auslöser, andere Lösung verlangt eine Entscheidung', async () => {
  const w = neueWelt();
  const r = await lerne(w, 'BA', 'Die Spülmaschine zeigt E24');
  // In Wohnung b hilft die Regel nicht, das Team löst es anders.
  await gastSchreibt(w.z, w.u, 'BB', 'Spülmaschine Fehler E24');
  await gastSchreibt(w.z, w.u, 'BB', 'Nein, hat nicht geholfen');
  assert.equal(r.fehlschlaege, 1);
  const t = w.z.tickets.at(-1)!;
  assert.equal(t.status, 'offen');
  const v = (await ticketLoesen(w.z, w.u, t.id, 'Deniz', { art: 'anleitung', schritte: ['Den Abwasserschlauch unter der Spüle gerade ziehen.'], gastText: 'Hallo Jonas, hier ist der Schlauch geknickt.' }))!;
  assert.equal(v.bezugRegelId, r.id);
  assert.deepEqual(v.pruefung.widersprueche, [r.id]);
  assert.throws(() => bestaetige(w.z, w.u, v.id, 'Mara'), /Widerspruch zu R-4/);

  const eigen = bestaetige(w.z, w.u, v.id, 'Mara', 'nur_hier');
  assert.equal(eigen.id, 'R-5');
  assert.deepEqual(eigen.bedingungen, [{ feld: 'marke', wert: 'Bosch' }, { feld: 'wohnung', wert: 'b' }]);
  assert.deepEqual(r.ausnahmen.map((a) => a.wohnungId), ['b']);
  assert.equal(v.ergebnis!.art, 'ausnahme');
  w.ok();
});

test('Ersetzen: neue Version, alter Stand bleibt nachlesbar, Zähler fangen neu an', async () => {
  const w = neueWelt();
  const r = await lerne(w, 'BA', 'Die Spülmaschine zeigt E24');
  await gastSchreibt(w.z, w.u, 'BB', 'Spülmaschine Fehler E24');
  await gastSchreibt(w.z, w.u, 'BB', 'Nein');
  const v = (await ticketLoesen(w.z, w.u, w.z.tickets.at(-1)!.id, 'Deniz', { art: 'anleitung', schritte: ['Den Abwasserschlauch gerade ziehen.'], gastText: 'Der Schlauch ist meist geknickt.' }))!;
  const neu = bestaetige(w.z, w.u, v.id, 'Mara', 'ersetzen');
  assert.equal(neu.id, r.id);
  assert.equal(neu.version, 2);
  assert.equal(neu.vorversionen.length, 1);
  assert.equal(neu.vorversionen[0].fehlschlaege, 1);
  assert.equal((neu.vorversionen[0].schritte[0] as { text: string }).text, E24.schritte[0]);
  assert.deepEqual([neu.erfolge, neu.fehlschlaege, neu.vertrauen], [0, 0, 0.8]);
  assert.deepEqual(neu.ausloeser, { klasse: 'geraet', geraet: 'spuelmaschine', fehlercode: 'E24', symptome: [] });
  assert.equal((neu.schritte[0] as { text: string }).text, 'Den Abwasserschlauch gerade ziehen.');
  w.ok();
});

test('Erweitern: zwei ähnliche Auslöser mit derselben Lösung werden eine Regel', async () => {
  const w = neueWelt();
  const tuer = { art: 'anleitung' as const, schritte: ['Die Tür einmal fest zudrücken, bis sie hörbar einrastet.'], gastText: 'Die Tür ist nicht ganz zu.' };
  const r = await lerne(w, 'BA', 'Die Waschmaschine piept und blinkt', tuer);
  assert.deepEqual(r.ausloeser.symptome, ['blinkt', 'piept']);
  const v = await loese(w, 'BB', 'Die Waschmaschine piept und rattert', tuer);
  assert.equal(v.pruefung.erweiterbar, r.id);
  const weit = bestaetige(w.z, w.u, v.id, 'Mara', 'erweitern');
  assert.equal(weit.id, r.id);
  assert.equal(weit.version, 2);
  assert.deepEqual(weit.ausloeser.symptome, ['piept']);
  assert.equal(v.ergebnis!.art, 'erweitert');
  assert.equal(w.z.regeln.length, 4);
  w.ok();
});

test('Rückmeldung des Gasts zur Team-Lösung zählt für die Regel', async () => {
  // vor der Bestätigung "hat nicht geholfen": daraus wird keine Regel
  let w = neueWelt();
  let v = await loese(w, 'BA', 'Die Spülmaschine zeigt E24');
  await gastSchreibt(w.z, w.u, 'BA', 'nein, geht immer noch nicht');
  assert.equal(v.gastRueckmeldung, 'nicht_geholfen');
  assert.throws(() => bestaetige(w.z, w.u, v.id, 'Mara'), /nicht geholfen/);
  assert.equal(w.z.tickets[0].status, 'offen');
  assert.equal(w.z.tickets[0].dringlichkeit, 'hoch');
  // die zweite Lösung löst den alten Vorschlag ab
  const v2 = (await ticketLoesen(w.z, w.u, 'T-41', 'Deniz', { art: 'einsatz', schritte: [], gastText: 'Unsere Technik kommt heute vorbei.' }))!;
  assert.equal(v.status, 'abgelehnt');
  assert.equal(v2.gastRueckmeldung, 'entfaellt');
  assert.deepEqual(v2.entwurf.schritte, [{ art: 'ticket', titel: 'Spülmaschine, Fehler E24' }]);
  w.ok();

  // vor der Bestätigung "hat geholfen": die Regel startet mit einem Erfolg
  w = neueWelt();
  v = await loese(w, 'BA', 'Die Spülmaschine zeigt E24');
  await gastSchreibt(w.z, w.u, 'BA', 'Ja, läuft wieder');
  assert.equal(w.z.faelle.at(-1)!.ergebnis, 'mit_mensch');
  let r = bestaetige(w.z, w.u, v.id, 'Mara');
  assert.deepEqual([r.erfolge, r.fehlschlaege], [1, 0]);
  w.ok();

  // nach der Bestätigung: zählt direkt auf die Regel
  w = neueWelt();
  v = await loese(w, 'BA', 'Die Spülmaschine zeigt E24');
  r = bestaetige(w.z, w.u, v.id, 'Mara');
  await gastSchreibt(w.z, w.u, 'BA', 'nein');
  assert.deepEqual([r.erfolge, r.fehlschlaege], [0, 1]);
  assert.ok(r.vertrauen < 0.7);
  w.ok();
});

test('Korrektur: ein Fehlschlag macht unsicher, der zweite schickt die Regel in die Prüfung', async () => {
  const w = neueWelt();
  const r = await lerne(w, 'BA', 'Die Spülmaschine zeigt E24');
  await gastSchreibt(w.z, w.u, 'BB', 'Spülmaschine Fehler E24');
  assert.equal(r.offen, 1);
  await gastSchreibt(w.z, w.u, 'BB', 'Nein, hilft nicht');
  assert.deepEqual([r.offen, r.fehlschlaege, r.status], [0, 1, 'aktiv']);
  await ticketLoesen(w.z, w.u, w.z.tickets.at(-1)!.id, 'Deniz', { art: 'einsatz', schritte: [], gastText: 'Die Technik kommt.' });

  // Ein zweites „nein“ aus derselben Buchung zählt nicht, darum der nächste Gast. Jetzt ist die Regel unsicher: Der Agent wendet sie nicht mehr allein an, ein Mensch gibt frei.
  w.um('16:00', '2026-11-30');
  await gastSchreibt(w.z, w.u, 'BA2', 'Die Spülmaschine zeigt wieder E24');
  const t = w.z.tickets.at(-1)!;
  assert.deepEqual(t.vorschlagRegelIds, [r.id]);
  assert.match(t.grund!, /Vertrauen reicht nicht/);
  assert.match(w.agent('BA2'), /nicht sicher genug/);
  await regelFreigeben(w.z, w.u, t.id, r.id, 'Deniz');
  assert.equal(t.status, 'geloest');
  const n = w.z.gespraeche.BA2.nachrichten.findLast((x) => x.regelHinweis)!;
  assert.match(n.regelHinweis!, /freigegeben von Deniz$/);
  await gastSchreibt(w.z, w.u, 'BA2', 'nein, immer noch');
  assert.equal(r.fehlschlaege, 2);
  assert.equal(r.status, 'in_pruefung');
  assert.match(r.verlauf.at(-1)!.text, /automatisch zurück in die Prüfung/);
  assert.equal(t.status, 'offen');
  w.ok();

  // in Prüfung: nie automatisch. Erst ein Mensch gibt sie wieder frei, als neue Version.
  assert.throws(() => gibFrei(w.z, w.u, r.id, 'System'), Regelverstoss);
  assert.equal(r.status, 'in_pruefung');
  gibFrei(w.z, w.u, r.id, 'Mara');
  assert.deepEqual([r.status, r.version, r.erfolge, r.fehlschlaege, r.vertrauen], ['aktiv', 2, 0, 0, 0.8]);
  assert.throws(() => gibFrei(w.z, w.u, r.id, 'Mara'), /nicht in Prüfung/);
  w.ok();
});

test('Korrektur: zwei „nein“ aus derselben Buchung zählen als ein Fehlschlag', async () => {
  const w = neueWelt();
  const r = await lerne(w, 'BA', 'Die Spülmaschine zeigt E24');
  await gastSchreibt(w.z, w.u, 'BB', 'Spülmaschine Fehler E24');
  await gastSchreibt(w.z, w.u, 'BB', 'Nein, hilft nicht');
  await ticketLoesen(w.z, w.u, w.z.tickets.at(-1)!.id, 'Deniz', { art: 'einsatz', schritte: [], gastText: 'Die Technik kommt.' });
  w.weiter(30);
  await gastSchreibt(w.z, w.u, 'BB', 'Die Spülmaschine zeigt wieder E24');
  await regelFreigeben(w.z, w.u, w.z.tickets.at(-1)!.id, r.id, 'Deniz');
  await gastSchreibt(w.z, w.u, 'BB', 'nein, immer noch');
  assert.equal(w.z.faelle.filter((f) => f.buchungId === 'BB' && f.anwendungen.some((a) => a.regelId === r.id && a.ausgang === 'nicht_geholfen')).length, 2);
  assert.deepEqual([r.fehlschlaege, r.status], [1, 'aktiv']);
  w.ok();
});

test('Mensch überstimmt den Agenten: Ausnahme für die Wohnung oder zurück in die Prüfung', async () => {
  const w = neueWelt();
  const r = await lerne(w, 'BA', 'Die Spülmaschine zeigt E24');
  await gastSchreibt(w.z, w.u, 'BB', 'Spülmaschine Fehler E24');
  const fall = w.z.faelle.at(-1)!;
  assert.throws(() => agentUeberstimmen(w.z, w.u, fall.id, 'Agent', 'ausnahme'), Regelverstoss);
  const t = agentUeberstimmen(w.z, w.u, fall.id, 'Deniz', 'ausnahme');
  assert.deepEqual([r.offen, r.fehlschlaege], [0, 1]);
  assert.deepEqual(r.ausnahmen.map((a) => a.wohnungId), ['b']);
  assert.equal(fall.status, 'beim_team');
  assert.equal(t.umfang.buchungId, 'BB');
  assert.match(w.agent('BB'), /Kurze Korrektur/);
  assert.throws(() => agentUeberstimmen(w.z, w.u, fall.id, 'Deniz', 'ausnahme'), /keine Regel-Anwendung/);
  w.ok();
  // in Wohnung b greift die Regel jetzt nicht mehr
  await ticketLoesen(w.z, w.u, t.id, 'Deniz', { art: 'einsatz', schritte: [], gastText: 'Die Technik kommt vorbei.' });
  w.weiter(60);
  await gastSchreibt(w.z, w.u, 'BB', 'Spülmaschine schon wieder E24');
  assert.match(w.z.faelle.at(-1)!.protokoll[0].begruendung.join(' '), /Ausnahme für diese Wohnung/);
  assert.equal(w.z.faelle.at(-1)!.anwendungen.length, 0);
  w.ok();

  // Variante: zurück in die Prüfung, auch nachdem der Gast schon "geholfen" gesagt hat
  const w2 = neueWelt();
  const r2 = await lerne(w2, 'BA', 'Die Spülmaschine zeigt E24');
  await gastSchreibt(w2.z, w2.u, 'BB', 'Spülmaschine Fehler E24');
  await gastSchreibt(w2.z, w2.u, 'BB', 'ja danke');
  assert.equal(r2.erfolge, 1);
  assert.equal(w2.z.faelle.at(-1)!.ergebnis, 'ohne_mensch');
  agentUeberstimmen(w2.z, w2.u, w2.z.faelle.at(-1)!.id, 'Mara', 'pruefung');
  assert.deepEqual([r2.erfolge, r2.fehlschlaege, r2.status], [0, 1, 'in_pruefung']);
  assert.equal(w2.z.faelle.at(-1)!.ergebnis, undefined);
  w2.ok();
});

test('Notfälle werden nie gelernt, feste Regeln nie geändert', async () => {
  const w = neueWelt();
  await gastSchreibt(w.z, w.u, 'BA', 'Es riecht nach Gas in der Küche');
  const t = w.z.tickets[0];
  assert.equal(t.team, 'notdienst');
  const v = await ticketLoesen(w.z, w.u, t.id, 'Deniz', { art: 'anleitung', schritte: ['Fenster auf'], gastText: 'Der Notdienst war da, alles dicht.' });
  assert.equal(v, undefined);
  assert.equal(w.z.vorschlaege.length, 0);
  assert.equal(w.z.faelle.at(-1)!.ergebnis, 'notfall');
  assert.throws(() => agentUeberstimmen(w.z, w.u, w.z.faelle.at(-1)!.id, 'Deniz', 'pruefung'), /Notfallregeln/);
  assert.throws(() => gibFrei(w.z, w.u, 'N-gas', 'Mara'), /Notfallregeln/);
  assert.throws(() => legeStill(w.z, w.u, 'N-gas', 'Mara'), /Notfallregeln/);
  assert.throws(() => void ((NOTFALLREGELN[0] as Regel).gastText = 'x'), TypeError);
  assert.throws(() => void (NOTFALLREGELN[0].schritte as unknown[]).push({}), TypeError);
  assert.equal(w.z.regeln.some((r) => r.fest || r.notfall), false);
  w.ok();
});

test('gelernte Regeln dürfen den Notdienst nicht belegen und brauchen einen klaren Auslöser', async () => {
  const w = neueWelt();
  const v = await loese(w, 'BA', 'Die Spülmaschine zeigt E24');
  const e = structuredClone(v.entwurf);
  assert.match(pruefe(w.z, { ...e, team: 'notdienst' }).gesperrt!, /Notdienst/);
  assert.match(pruefe(w.z, { ...e, ausloeser: { klasse: 'geraet', geraet: 'spuelmaschine', symptome: [] } }).gesperrt!, /zu breit/);
  assert.match(pruefe(w.z, { ...e, ausloeser: { klasse: 'unbekannt', symptome: [] } }).gesperrt!, /Problemklasse/);
  assert.match(pruefe(w.z, { ...e, schritte: [] }).gesperrt!, /Schritte/);
  assert.match(pruefe(w.z, { ...e, gastText: ' ' }).gesperrt!, /Gast/);
  aendereVorschlag(w.z, v.id, { ...e, team: 'notdienst' });
  assert.throws(() => bestaetige(w.z, w.u, v.id, 'Mara'), /Notdienst/);
  assert.equal(w.z.regeln.length, 3);
});

test('Mensch bearbeitet den Vorschlag vor dem Bestätigen, Eingaben werden bereinigt', async () => {
  const w = neueWelt();
  const v = await loese(w, 'BA', 'Die Spülmaschine zeigt E24');
  const roh = { ...structuredClone(v.entwurf), bedingungen: [{ feld: 'marke', wert: ' Bosch ' }, { feld: 'quatsch', wert: 'x' }], schritte: [{ art: 'anleitung', text: ' Sieb reinigen. ' }, { art: 'anleitung', text: '' }, { art: 'schalten', geraet: 'herd', aktion: 'an' }], boese: '<script>' };
  aendereVorschlag(w.z, v.id, roh);
  assert.deepEqual(v.entwurf.bedingungen, [{ feld: 'marke', wert: 'Bosch' }]);
  assert.deepEqual(v.entwurf.schritte, [{ art: 'anleitung', text: 'Sieb reinigen.' }]);
  assert.equal('boese' in v.entwurf, false);
  const e = leseEntwurf({ ausloeser: { klasse: 'geraet', geraet: 'ufo', fehlercode: 'DROP TABLE', symptome: ['blinkt', 'x'] } });
  assert.deepEqual(e.ausloeser, { klasse: 'geraet', symptome: ['blinkt'] });
  const r = bestaetige(w.z, w.u, v.id, 'Mara');
  assert.equal(r.schritte.length, 1);
  w.ok();
});

test('stillgelegte Regel greift nicht mehr', async () => {
  const w = neueWelt();
  const r = await lerne(w, 'BA', 'Die Spülmaschine zeigt E24');
  assert.throws(() => legeStill(w.z, w.u, r.id, ''), Regelverstoss);
  assert.equal(r.status, 'aktiv');
  legeStill(w.z, w.u, r.id, 'Mara');
  await gastSchreibt(w.z, w.u, 'BB', 'Spülmaschine Fehler E24');
  assert.equal(w.z.faelle.at(-1)!.anwendungen.length, 0);
  assert.equal(w.z.faelle.at(-1)!.status, 'beim_team');
  w.ok();
});

test('Regel freigeben für einen abgereisten Gast: abgelehnt, sonst wartet der Fall für immer auf seine Antwort', async () => {
  const w = neueWelt();
  const r3 = w.z.regeln[2];
  r3.status = 'in_pruefung';
  await gastSchreibt(w.z, w.u, 'BA', 'Die Therme zeigt F28');
  const t = w.z.tickets[0];
  await gastCheckout(w.z, w.u, 'BA');
  await assert.rejects(regelFreigeben(w.z, w.u, t.id, 'R-3', 'Mara'), Regelverstoss);
  assert.deepEqual([t.status, r3.offen, w.z.faelle.at(-1)!.status], ['offen', 0, 'beim_team']);
  w.ok();
});
