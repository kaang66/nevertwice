import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gastCheckout, gastSchreibt, teamWechsel, ticketLoesen } from '../src/kern/ablauf.ts';
import { kennzahl } from '../src/kern/kennzahl.ts';
import { bestaetige } from '../src/kern/lernen.ts';
import { gastSicht, uebernehmen } from '../src/kern/tickets.ts';
import { E24, neueWelt } from './hilfe.ts';

test('die Geschichte der Demo: unbekannter Fall, Ticket, Lösung, Regel, zweite Wohnung löst sich von selbst', async () => {
  const w = neueWelt();
  const vorher = kennzahl(w.z);
  assert.deepEqual([vorher.faelle, vorher.ohneMensch, vorher.anteil], [8, 2, 25]);

  // 1. Gast in Wohnung A meldet etwas, das der Agent nicht kennt. Er sagt es ehrlich und macht ein Ticket.
  await gastSchreibt(w.z, w.u, 'BA', 'Die Spülmaschine blinkt und zeigt E24');
  const fallA = w.z.faelle.at(-1)!;
  const ticket = w.z.tickets[0];
  assert.match(w.agent('BA'), /Das kenne ich noch nicht, und ich rate nicht.*Team Technik/);
  assert.equal(fallA.status, 'beim_team');
  assert.deepEqual([ticket.status, ticket.team, ticket.dringlichkeit, ticket.umfang.art], ['offen', 'technik', 'normal', 'buchung']);
  assert.equal(ticket.titel, 'Spülmaschine (Bosch), Fehler E24, blinkt: Kastanienallee 12, Wohnung 3');
  assert.equal(ticket.grund, 'Keine Regel passt.');
  assert.ok(fallA.protokoll[0].begruendung.at(-1)!.includes('rät nicht'));
  w.ok();

  // 2. Team löst das Ticket einmal. Daraus entsteht ein Vorschlag, noch keine Regel.
  w.um('13:55');
  uebernehmen(w.z, w.u, ticket.id, 'Deniz');
  const vorschlag = (await ticketLoesen(w.z, w.u, ticket.id, 'Deniz', E24))!;
  assert.equal(ticket.status, 'geloest');
  assert.equal(vorschlag.status, 'offen');
  assert.equal(w.z.regeln.length, 3);
  const anGast = w.z.gespraeche.BA.nachrichten.find((n) => n.von === 'team')!;
  assert.equal(anGast.name, 'Deniz');
  assert.deepEqual(anGast.schritte, E24.schritte);
  assert.deepEqual(gastSicht(w.z, 'BA').map((x) => [x.stand, x.erledigt]), [['Lösung ist da. Hat es geholfen?', false]]);
  await gastSchreibt(w.z, w.u, 'BA', 'Ja, läuft wieder. Danke!');
  assert.equal(fallA.ergebnis, 'mit_mensch');
  assert.deepEqual(gastSicht(w.z, 'BA').map((x) => [x.stand, x.erledigt]), [['Erledigt.', true]]);
  w.ok();

  // 3. Ein Mensch bestätigt den Vorschlag mit einem Klick. Erst jetzt ist die Regel aktiv.
  w.um('14:02');
  const regel = bestaetige(w.z, w.u, vorschlag.id, 'Mara');
  assert.equal(regel.status, 'aktiv');
  assert.equal(regel.erfolge, 1);
  w.ok();

  // 4. Gast in Wohnung B, gleicher Fall: sofort gelöst, mit Hinweis auf die Regel.
  w.um('14:20');
  await gastSchreibt(w.z, w.u, 'BB', 'Hi, unsere Spülmaschine zeigt E24 an');
  const [antwort, frage] = w.z.gespraeche.BB.nachrichten.slice(-2);
  assert.equal(antwort.regelHinweis, 'Angewendet: Regel von 14:02, gelernt aus Fall F-9, bestätigt von Mara');
  assert.equal(antwort.text, 'Hallo Jonas, E24 heißt bei Bosch: Das Wasser läuft nicht ab. Meist ist nur das Sieb zu.');
  assert.deepEqual(antwort.schritte, E24.schritte);
  assert.equal(frage.text, 'Hat das geholfen?');
  assert.equal(w.z.tickets.length, 1); // kein neues Ticket
  w.ok();

  // 5. Gast bestätigt. Der Fall zählt als "ohne Mensch", die Kennzahl steigt.
  await gastSchreibt(w.z, w.u, 'BB', 'ja super, geht wieder');
  const fallB = w.z.faelle.at(-1)!;
  assert.equal(fallB.ergebnis, 'ohne_mensch');
  assert.deepEqual([regel.erfolge, regel.fehlschlaege, regel.offen], [2, 0, 0]);
  const nachher = kennzahl(w.z);
  assert.deepEqual([nachher.faelle, nachher.ohneMensch, nachher.anteil, nachher.gelernt], [10, 3, 30, 1]);
  assert.deepEqual(nachher.verlauf.slice(-3).map((p) => p.anteil), [25, 22, 30]);
  w.ok();

  // 6. Andere Marke: Die Regel gilt dort nicht, der Agent rät nicht und sagt dem Team warum.
  await gastSchreibt(w.z, w.u, 'BC', 'Die Spülmaschine zeigt E24');
  const fallC = w.z.faelle.at(-1)!;
  assert.equal(fallC.anwendungen.length, 0);
  assert.ok(fallC.protokoll[0].begruendung.includes('R-4 passt nicht: Regel gilt für Bosch, hier Miele'));
  assert.deepEqual(w.z.tickets.at(-1)!.vorschlagRegelIds, ['R-4']);
  w.ok();
});

test('Ticket ändert sich von selbst: "jetzt tropft es" macht es dringend', async () => {
  const w = neueWelt();
  await gastSchreibt(w.z, w.u, 'BA', 'Die Spülmaschine blinkt und zeigt E24');
  const t = w.z.tickets[0];
  w.weiter(5);
  await gastSchreibt(w.z, w.u, 'BA', 'jetzt tropft es');
  assert.equal(w.z.tickets.length, 1);
  assert.equal(t.dringlichkeit, 'dringend');
  assert.deepEqual(t.verlauf.slice(-2).map((v) => [v.wer, v.text]), [
    ['Gast', 'schreibt: „jetzt tropft es“'],
    ['System', 'Dringlichkeit jetzt dringend. automatisch: Gast meldet „jetzt tropft es“'],
  ]);
  assert.match(w.agent('BA'), /als dringend markiert/);
  assert.match(gastSicht(w.z, 'BA')[0].stand, /Als dringend markiert/);
  // Nachfragen hebt nur eine Stufe, ein Dank ändert nichts
  const w2 = neueWelt();
  await gastSchreibt(w2.z, w2.u, 'BA', 'Die Spülmaschine blinkt und zeigt E24');
  await gastSchreibt(w2.z, w2.u, 'BA', 'wann kommt denn jemand?');
  assert.equal(w2.z.tickets[0].dringlichkeit, 'hoch');
  await gastSchreibt(w2.z, w2.u, 'BA', 'Danke');
  assert.equal(w2.z.tickets[0].dringlichkeit, 'hoch');
  assert.equal(w2.z.tickets.length, 1);
  w.ok();
  w2.ok();
});

test('doppelt getippt ergibt ein Ticket, nicht zwei', async () => {
  const w = neueWelt();
  await gastSchreibt(w.z, w.u, 'BA', 'Die Spülmaschine blinkt und zeigt E24');
  await gastSchreibt(w.z, w.u, 'BA', 'Die Spülmaschine blinkt und zeigt E24');
  assert.equal(w.z.tickets.length, 1);
  assert.equal(w.z.gespraeche.BA.nachrichten.filter((n) => n.von === 'gast').length, 1);
  // später noch einmal dasselbe: Nachtrag zum selben Ticket, kein zweites
  w.weiter(10);
  await gastSchreibt(w.z, w.u, 'BA', 'Die Spülmaschine blinkt und zeigt E24');
  assert.equal(w.z.tickets.length, 1);
  assert.match(w.agent('BA'), /beim Team ergänzt/);
  w.ok();
});

test('Notfall hat Vorrang vor allem Gelernten', async () => {
  const w = neueWelt();
  const v = (await (async () => {
    await gastSchreibt(w.z, w.u, 'BA', 'Die Spülmaschine zeigt E24');
    return ticketLoesen(w.z, w.u, w.z.tickets[0].id, 'Deniz', E24);
  })())!;
  bestaetige(w.z, w.u, v.id, 'Mara');
  await gastSchreibt(w.z, w.u, 'BB', 'Die Spülmaschine zeigt E24 und es riecht nach Gas');
  const n = w.z.gespraeche.BB.nachrichten.at(-1)!;
  assert.equal(n.regelHinweis, 'Feste Notfallregel');
  assert.match(n.text, /Fenster auf.*112/);
  const t = w.z.tickets.at(-1)!;
  assert.deepEqual([t.art, t.team, t.dringlichkeit, t.umfang.art], ['notfall', 'notdienst', 'kritisch', 'wohnung']);
  assert.equal(w.z.faelle.at(-1)!.anwendungen[0].regelId, 'N-gas');
  // zweite Meldung zum selben Notfall: kein zweites Ticket
  await gastSchreibt(w.z, w.u, 'BB', 'Es riecht immer noch nach Gas!');
  assert.equal(w.z.tickets.filter((x) => x.art === 'notfall').length, 1);
  w.ok();
});

test('Licht und Router: Schaltbefehl geht an die Steckdose der Wohnung', async () => {
  const w = neueWelt();
  await gastSchreibt(w.z, w.u, 'BA', 'Mach bitte das Licht an');
  assert.deepEqual(w.schaltungen, [{ wohnung: 'a', geraet: 'licht', aktion: 'an' }]);
  assert.equal(w.agent('BA'), 'Das Licht ist an.');
  await gastSchreibt(w.z, w.u, 'BA', 'Licht aus');
  assert.equal(w.schaltungen[1].aktion, 'aus');
  await gastSchreibt(w.z, w.u, 'BC', 'Starte den Router bitte neu');
  assert.match(w.agent('BC'), /kann ich den Router nicht schalten/);
  w.steckdoseGeht = false;
  await gastSchreibt(w.z, w.u, 'BA', 'Licht an');
  assert.match(w.agent('BA'), /antwortet gerade nicht/);
  assert.equal(w.schaltungen.length, 2);
  assert.equal(w.z.faelle.length, 8); // Schalten ist kein Fall
  w.ok();
});

test('Start-Regel WLAN: Router-Neustart über die Steckdose, ohne Mensch', async () => {
  const w = neueWelt();
  const r1 = w.z.regeln[0];
  await gastSchreibt(w.z, w.u, 'BA', 'Das WLAN geht nicht');
  assert.deepEqual(w.schaltungen, [{ wohnung: 'a', geraet: 'router', aktion: 'neustart' }]);
  const n = w.z.gespraeche.BA.nachrichten.at(-2)!;
  assert.equal(n.regelHinweis, 'Angewendet: Regel aus dem Start-Playbook, R-1'); // der Gast liest nur bis zum Komma
  assert.equal(n.schritte!.length, 2);
  await gastSchreibt(w.z, w.u, 'BA', 'ja');
  assert.equal(w.z.faelle.at(-1)!.ergebnis, 'ohne_mensch');
  assert.equal(r1.erfolge, 11); // BA hat im Bestand schon ein "ja" zu R-1: je Buchung zählt es nur einmal
  w.ok();

  // Wohnung ohne Router-Steckdose: Die Regel kann nicht greifen, das zählt nicht gegen sie.
  await gastSchreibt(w.z, w.u, 'BC', 'WLAN geht nicht');
  assert.equal(w.z.faelle.at(-1)!.anwendungen[0].ausgang, 'abgebrochen');
  assert.deepEqual([r1.erfolge, r1.fehlschlaege, r1.offen], [11, 1, 0]);
  assert.match(w.z.tickets.at(-1)!.grund!, /Steckdose für router nicht erreichbar/);
  w.ok();
});

test('fehlt der Fehlercode, fragt der Agent nach und wendet dann die Regel an', async () => {
  const w = neueWelt();
  await gastSchreibt(w.z, w.u, 'BA', 'Die Spülmaschine zeigt E24');
  bestaetige(w.z, w.u, (await ticketLoesen(w.z, w.u, w.z.tickets[0].id, 'Deniz', E24))!.id, 'Mara');
  await gastSchreibt(w.z, w.u, 'BB', 'Die Spülmaschine blinkt nur noch');
  assert.match(w.agent('BB'), /Zeigt das Gerät einen Fehlercode an/);
  assert.equal(w.z.faelle.at(-1)!.status, 'wartet_auf_angabe');
  await gastSchreibt(w.z, w.u, 'BB', 'E24');
  assert.equal(w.z.faelle.at(-1)!.anwendungen[0].regelId, 'R-4');
  assert.deepEqual(w.z.faelle.at(-1)!.merkmale, { klasse: 'geraet', geraet: 'spuelmaschine', fehlercode: 'E24', symptome: ['blinkt'] });
  w.ok();
  // Gast kennt den Code nicht: kein Raten, Ticket
  const w2 = neueWelt();
  await gastSchreibt(w2.z, w2.u, 'BA', 'Kein warmes Wasser');
  assert.match(w2.agent('BA'), /Fehlercode/);
  await gastSchreibt(w2.z, w2.u, 'BA', 'keiner');
  assert.equal(w2.z.faelle.at(-1)!.status, 'beim_team');
  assert.equal(w2.z.faelle.at(-1)!.anwendungen.length, 0);
  assert.equal(w2.z.tickets.length, 1);
  w2.ok();
});

test('unklare Nachricht: einmal nachfragen, dann an den Gästeservice', async () => {
  const w = neueWelt();
  await gastSchreibt(w.z, w.u, 'BA', 'Hier stimmt was nicht');
  assert.match(w.agent('BA'), /Um welches Gerät oder Problem/);
  assert.equal(w.z.tickets.length, 0);
  await gastSchreibt(w.z, w.u, 'BA', 'keine Ahnung, es ist komisch');
  assert.equal(w.z.tickets[0].team, 'gaesteservice');
  assert.match(w.agent('BA'), /nicht sicher, was genau los ist/);
  w.ok();
  const w2 = neueWelt();
  await gastSchreibt(w2.z, w2.u, 'BA', 'Hallo');
  assert.match(w2.agent('BA'), /^Hallo Lena\./);
  assert.equal(w2.z.faelle.length, 8);
});

test('gleiche Meldung aus zwei Wohnungen im Haus wird ein Ticket für mehrere Wohnungen', async () => {
  const w = neueWelt();
  await gastSchreibt(w.z, w.u, 'BA', 'Das Internet ist total langsam');
  await gastSchreibt(w.z, w.u, 'BB', 'WLAN ist sehr langsam');
  assert.equal(w.z.tickets.length, 1);
  const t = w.z.tickets[0];
  assert.deepEqual(t.umfang, { art: 'mehrere', wohnungIds: ['a', 'b'] });
  assert.equal(t.dringlichkeit, 'hoch');
  assert.match(w.agent('BB'), /aus dem Haus schon gemeldet/);
  assert.match(gastSicht(w.z, 'BB')[0].stand, /mehrere Wohnungen/);
  assert.match(w.z.tickets.find((x) => x.umfang.art === 'mehrere')!.titel, /: Kastanienallee 12, 2 Wohnungen$/);
  // anderes Haus: eigenes Ticket
  await gastSchreibt(w.z, w.u, 'BC', 'WLAN ist langsam');
  assert.equal(w.z.tickets.length, 2);
  // eine Lösung erreicht beide Gäste
  await ticketLoesen(w.z, w.u, t.id, 'Deniz', { art: 'einsatz', schritte: [], gastText: 'Der Anbieter hatte eine Störung, sie ist behoben.' });
  assert.match(w.agent('BA'), /Störung/);
  assert.match(w.agent('BB'), /Störung/);
  assert.deepEqual(w.z.faelle.slice(-3, -1).map((f) => f.ergebnis), ['mit_mensch', 'mit_mensch']);
  w.ok();
});

test('gelernte Team-Zuweisung: Regel legt das Ticket selbst an, falsche Zuweisung zählt gegen die Regel', async () => {
  const w = neueWelt();
  const r2 = w.z.regeln[1];
  await gastSchreibt(w.z, w.u, 'BA', 'Es fehlen Handtücher');
  const t = w.z.tickets[0];
  assert.deepEqual([t.team, t.vonRegel?.regelId, r2.offen], ['reinigung', 'R-2', 1]);
  assert.equal(w.z.gespraeche.BA.nachrichten.at(-1)!.regelHinweis, 'Angewendet: Regel aus dem Start-Playbook, R-2');
  const v = await ticketLoesen(w.z, w.u, t.id, 'Jo', { art: 'einsatz', schritte: [], gastText: 'Die Handtücher liegen vor deiner Tür.' });
  assert.equal(v, undefined); // nichts Neues zu lernen
  assert.deepEqual([r2.erfolge, r2.offen], [8, 0]);
  assert.equal(w.z.faelle.at(-1)!.ergebnis, 'mit_mensch');
  w.ok();

  await gastSchreibt(w.z, w.u, 'BB', 'Uns fehlt Bettwäsche');
  teamWechsel(w.z, w.u, w.z.tickets[1].id, 'vor_ort', 'Jo');
  assert.deepEqual([r2.fehlschlaege, r2.offen], [1, 0]);
  assert.match(r2.verlauf.at(-1)!.text, /Zuweisung war falsch/);
  w.ok();
});

test('neues Anliegen, während der Agent auf eine Antwort wartet', async () => {
  const w = neueWelt();
  const r1 = w.z.regeln[0];
  await gastSchreibt(w.z, w.u, 'BA', 'WLAN geht nicht');
  assert.equal(r1.offen, 1);
  await gastSchreibt(w.z, w.u, 'BA', 'ach und der Fernseher zeigt kein Bild');
  const [wlan, tv] = w.z.faelle.slice(-2);
  assert.equal(tv.merkmale.geraet, 'fernseher');
  assert.equal(tv.status, 'beim_team');
  assert.equal(wlan.status, 'wartet_auf_rueckmeldung'); // die Frage steht noch
  await gastSchreibt(w.z, w.u, 'BA', 'ja, WLAN geht wieder');
  assert.equal(wlan.ergebnis, 'ohne_mensch');
  w.ok();
  // statt Ja/Nein kommt "jetzt tropft es": gilt als nicht geholfen und ist dringend
  const w2 = neueWelt();
  await gastSchreibt(w2.z, w2.u, 'BA', 'Die Spülmaschine zeigt E24');
  bestaetige(w2.z, w2.u, (await ticketLoesen(w2.z, w2.u, w2.z.tickets[0].id, 'Deniz', E24))!.id, 'Mara');
  await gastSchreibt(w2.z, w2.u, 'BB', 'Spülmaschine E24');
  await gastSchreibt(w2.z, w2.u, 'BB', 'jetzt tropft es unten raus');
  const t = w2.z.tickets.at(-1)!;
  assert.deepEqual([t.status, t.dringlichkeit, w2.z.regeln[3].fehlschlaege], ['offen', 'dringend', 1]);
  w2.ok();
});

test('Gast checkt aus, während eine Rückmeldung offen ist: zählt weder für noch gegen die Regel', async () => {
  const w = neueWelt();
  const r1 = w.z.regeln[0];
  await gastSchreibt(w.z, w.u, 'BA', 'WLAN geht nicht');
  await gastCheckout(w.z, w.u, 'BA');
  assert.deepEqual([r1.erfolge, r1.fehlschlaege, r1.offen], [11, 1, 0]);
  const f = w.z.faelle.at(-1)!;
  assert.deepEqual([f.status, f.ergebnis, f.anwendungen[0].ausgang], ['geschlossen', undefined, 'abgebrochen']);
  assert.equal(kennzahl(w.z).faelle, 8);
  w.ok();
});

test('Gast ist abgereist, Team hakt das Ticket nur ab: kein Vorschlag, denn es gibt keine Antwort zum Lernen', async () => {
  const w = neueWelt();
  await gastSchreibt(w.z, w.u, 'BA', 'Die Spülmaschine blinkt und zeigt E24');
  await gastCheckout(w.z, w.u, 'BA');
  const t = w.z.tickets.find((x) => x.art === 'gast')!;
  assert.equal(t.status, 'offen'); // bleibt als Mangel der Wohnung
  assert.equal(await ticketLoesen(w.z, w.u, t.id, 'Deniz', { art: 'einsatz', schritte: [], gastText: '' }), undefined);
  assert.deepEqual([t.status, w.z.vorschlaege.length, w.z.faelle.at(-1)!.status], ['geloest', 0, 'geschlossen']);
  w.ok();
});

test('Gemini ergänzt die Wortlisten, fällt es aus, läuft alles weiter', async () => {
  const w = neueWelt();
  await gastSchreibt(w.z, w.u, 'BA', 'Die Spülmaschine zeigt E24');
  bestaetige(w.z, w.u, (await ticketLoesen(w.z, w.u, w.z.tickets[0].id, 'Deniz', E24))!.id, 'Mara');
  w.u.erkenne = async () => ({ merkmale: { geraet: 'spuelmaschine', klasse: 'geraet' } });
  await gastSchreibt(w.z, w.u, 'BB', 'Der Abwasch-Automat in der Küche zeigt E24');
  const f = w.z.faelle.at(-1)!;
  assert.equal(f.quelle, 'lexikon+gemini');
  assert.equal(f.anwendungen[0]?.regelId, 'R-4'); // die Entscheidung trifft trotzdem der feste Abgleich
  await gastSchreibt(w.z, w.u, 'BB', 'ja');

  w.u.erkenne = async () => { throw new Error('Netz weg'); };
  await gastSchreibt(w.z, w.u, 'BB', 'Der Fernseher zeigt kein Bild');
  assert.equal(w.z.faelle.at(-1)!.quelle, 'lexikon');
  assert.equal(w.z.faelle.at(-1)!.status, 'beim_team');

  w.u.erkenne = async () => ({ notfall: 'wasser' as const });
  await gastSchreibt(w.z, w.u, 'BC', 'Im Flur schwimmt alles');
  assert.equal(w.z.tickets.at(-1)!.art, 'notfall');
  w.u.erkenne = async () => ({ notfall: 'erfunden' as never });
  await gastSchreibt(w.z, w.u, 'BC', 'Die Kaffeemaschine piept');
  assert.equal(w.z.tickets.at(-1)!.art, 'gast');
  w.ok();
});

test('Gemini formuliert die Lösung neutral, der Mensch bestätigt trotzdem', async () => {
  const w = neueWelt();
  w.u.verallgemeinere = async ({ schritte }) => ({ schritte: schritte.map((s) => s.replace('Maschine', 'Spülmaschine')), gastText: 'E24 heißt bei Bosch: Das Wasser läuft nicht ab.' });
  await gastSchreibt(w.z, w.u, 'BA', 'Die Spülmaschine zeigt E24');
  const v = (await ticketLoesen(w.z, w.u, w.z.tickets[0].id, 'Deniz', E24))!;
  assert.equal(v.entwurf.gastText, 'E24 heißt bei Bosch: Das Wasser läuft nicht ab.');
  assert.equal((v.entwurf.schritte[0] as { text: string }).text, 'Spülmaschine ausschalten und die Tür öffnen.');
  assert.equal(w.z.gespraeche.BA.nachrichten.find((n) => n.von === 'team')!.text, E24.gastText); // der Gast bekommt den Text des Menschen
  assert.equal(w.z.regeln.length, 3);
  w.u.verallgemeinere = async () => { throw new Error('Netz weg'); };
  await gastSchreibt(w.z, w.u, 'BB', 'Die Waschmaschine piept');
  const v2 = (await ticketLoesen(w.z, w.u, w.z.tickets[1].id, 'Deniz', { art: 'anleitung', schritte: ['Tür fest zudrücken.'], gastText: 'Hallo Jonas, die Tür ist nicht zu.' }))!;
  assert.equal(v2.entwurf.gastText, 'Hallo {gast}, die Tür ist nicht zu.');
  w.ok();
});

test('Team muss dem Gast etwas sagen, sonst wird das Ticket nicht geschlossen', async () => {
  const w = neueWelt();
  await gastSchreibt(w.z, w.u, 'BA', 'Die Spülmaschine zeigt E24');
  const id = w.z.tickets[0].id;
  await assert.rejects(ticketLoesen(w.z, w.u, id, 'Deniz', { art: 'anleitung', schritte: ['x'], gastText: '' }), /was der Gast erfährt/);
  await assert.rejects(ticketLoesen(w.z, w.u, id, 'Deniz', { art: 'anleitung', schritte: [], gastText: 'So:' }), /Schritte/);
  await assert.rejects(ticketLoesen(w.z, w.u, id, 'System', E24), /nur ein Mensch/);
  assert.equal(w.z.tickets[0].status, 'offen');
  await ticketLoesen(w.z, w.u, id, 'Deniz', E24);
  await assert.rejects(ticketLoesen(w.z, w.u, id, 'Deniz', E24), /schon erledigt/);
  w.ok();
});

test('gelernte Ticket-Regel fürs ganze Haus: zweite Wohnung kommt ins selbe Ticket, kein zweiter Einsatz', async () => {
  const w = neueWelt();
  await gastSchreibt(w.z, w.u, 'BC', 'Die Heizung bleibt kalt');
  const v = await ticketLoesen(w.z, w.u, w.z.tickets[0].id, 'Deniz', { art: 'einsatz', schritte: [], gastText: 'Der Techniker kommt um 16 Uhr.' });
  const r = bestaetige(w.z, w.u, v!.id, 'Mara');
  await gastSchreibt(w.z, w.u, 'BA', 'Die Heizung bleibt kalt');
  await gastSchreibt(w.z, w.u, 'BB', 'Die Heizung bleibt kalt');
  const offen = w.z.tickets.filter((t) => t.status === 'offen');
  assert.equal(offen.length, 1);
  assert.deepEqual(offen[0].umfang, { art: 'mehrere', wohnungIds: ['a', 'b'] });
  assert.match(w.agent('BB'), /aus dem Haus schon gemeldet/);
  assert.equal(r.offen, 1); // nur die erste Anwendung wartet auf ihr Ergebnis
  await ticketLoesen(w.z, w.u, offen[0].id, 'Deniz', { art: 'einsatz', schritte: [], gastText: 'Die Heizung läuft wieder.' });
  assert.deepEqual([r.offen, r.erfolge], [0, 1]);
  assert.match(w.agent('BB'), /läuft wieder/);
  w.ok();
});
