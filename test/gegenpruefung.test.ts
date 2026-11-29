// Funde der unabhängigen Gegenprüfung. Jeder Test hier ist einmal an einem echten Fehler im Kern gescheitert und hält ihn jetzt fest.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gastCheckout, gastSchreibt, teamWechsel, ticketLoesen } from '../src/kern/ablauf.ts';
import { erkenneLexikon } from '../src/kern/erkennung.ts';
import { aendereVorschlag, bestaetige } from '../src/kern/lernen.ts';
import { Regelverstoss } from '../src/kern/typen.ts';
import { E24, neueWelt } from './hilfe.ts';

const letzterFall = (w: ReturnType<typeof neueWelt>, buchungId: string) => w.z.faelle.filter((f) => f.buchungId === buchungId).at(-1)!;

// Lernt die E24-Regel aus Wohnung A (Bosch). gastText frei wählbar.
async function lerneE24(w: ReturnType<typeof neueWelt>, gastText = E24.gastText) {
  await gastSchreibt(w.z, w.u, 'BA', 'Die Spülmaschine blinkt und zeigt E24');
  const t = w.z.tickets.at(-1)!;
  const v = (await ticketLoesen(w.z, w.u, t.id, 'Deniz', { ...E24, gastText }))!;
  w.weiter(1);
  await gastSchreibt(w.z, w.u, 'BA', 'Ja, läuft wieder');
  w.weiter(1);
  return bestaetige(w.z, w.u, v.id, 'Mara');
}

// ---------- Notfall ----------

test('Notfall übersehen: Gasgeruch in Alltagssprache', () => {
  for (const s of ['Ich rieche Gas', 'Es stinkt nach Gas', 'I smell gas', 'Geruch nach Gas in der Küche']) {
    assert.equal(erkenneLexikon(s).notfall, 'gas', s);
  }
});

test('Notfall übersehen: Rauch und Wasser von der Decke in Alltagssprache', () => {
  for (const s of ['Überall ist Rauch', 'There is smoke in the kitchen']) assert.equal(erkenneLexikon(s).notfall, 'feuer', s);
  for (const s of ['Von der Decke tropft es', 'The ceiling is leaking', 'Water is coming through the ceiling', 'Das Rohr ist geplatzt']) assert.equal(erkenneLexikon(s).notfall, 'wasser', s);
});

test('Fehlalarm: harmlose Sätze werden zum Notfall', () => {
  for (const s of ['Der Fire TV Stick geht nicht', 'Gibt es eine zweite Decke? Und ist das Wasser aus dem Hahn trinkbar?', 'There is no power adapter for my laptop', 'Es gibt kein Stromkabel für die Lampe']) {
    assert.equal(erkenneLexikon(s).notfall, undefined, s);
  }
});

test('Notfall von Gemini wird verschluckt, solange eine Rückmeldung aussteht', async () => {
  const w = neueWelt();
  w.u.erkenne = async (text) => (/gas/i.test(text) ? { notfall: 'gas' } : null);
  await gastSchreibt(w.z, w.u, 'BB', 'Das WLAN geht nicht'); // R-1, wartet auf Rückmeldung
  assert.equal(letzterFall(w, 'BB').status, 'wartet_auf_rueckmeldung');
  w.weiter(1);
  await gastSchreibt(w.z, w.u, 'BB', 'Ich rieche Gas');
  assert.ok(w.z.tickets.some((t) => t.art === 'notfall'), `Agent antwortet: ${w.agent('BB')}`);
});

test('Freigabe für den nächsten Gast wartet nicht auf einen offenen Notfall in der Wohnung', async () => {
  const w = neueWelt();
  await gastSchreibt(w.z, w.u, 'BA', 'Aus der Decke läuft Wasser');
  const notfall = w.z.tickets.find((t) => t.art === 'notfall')!;
  await gastCheckout(w.z, w.u, 'BA');
  const freigabe = w.z.tickets.find((t) => t.art === 'freigabe')!;
  assert.ok(freigabe.haengtAbVon.includes(notfall.id), `Freigabe hängt nur ab von ${freigabe.haengtAbVon}`);
});

// ---------- Erkennung ----------

test('Ja/Nein falsch gelesen: Verneinungen gelten als Ja, "need" gilt als Nein', () => {
  for (const s of ['Hat nicht funktioniert', 'Problem ist nicht gelöst', 'Not fixed', 'Nichts funktioniert']) assert.notEqual(erkenneLexikon(s).rueckmeldung, 'ja', s);
  assert.equal(erkenneLexikon('It works now, thanks. We need nothing else').rueckmeldung, 'ja');
});

test('"Router-Neustart hat nicht geholfen" startet den Router neu statt Nein zu zählen', async () => {
  const w = neueWelt();
  await gastSchreibt(w.z, w.u, 'BB', 'Das WLAN geht nicht');
  const fall = letzterFall(w, 'BB');
  w.weiter(1);
  await gastSchreibt(w.z, w.u, 'BB', 'Der Router-Neustart hat nicht geholfen');
  assert.equal(fall.anwendungen[0].ausgang, 'nicht_geholfen', `Agent: ${w.agent('BB')}, Schaltungen: ${w.schaltungen.length}`);
  w.ok();
});

test('"geht ... nicht" mit Wörtern dazwischen fehlt als Merkmal, die WLAN-Regel greift nicht', () => {
  for (const s of ['Das WLAN geht immer noch nicht', 'Das Internet geht seit gestern nicht']) assert.deepEqual(erkenneLexikon(s).merkmale.symptome, ['geht_nicht'], s);
});

test('Toilettenpapier wird als Gerät Toilette gelesen statt als fehlende Ausstattung', () => {
  for (const s of ['Es fehlt Toilettenpapier', 'We need more toilet paper']) assert.equal(erkenneLexikon(s).merkmale.klasse, 'ausstattung', s);
});

test('Zahlen im Satz werden Fehlercode: Türcode und Restzeit', () => {
  assert.equal(erkenneLexikon('Der Code 482 für die Schlüsselbox geht nicht').merkmale.fehlercode, undefined);
  assert.equal(erkenneLexikon('Die Waschmaschine zeigt noch 1 h 20 und blinkt').merkmale.fehlercode, undefined);
});

test('neues Problem während der Rückfrage nach dem Fehlercode wird in den alten Fall gemischt', async () => {
  const w = neueWelt();
  await lerneE24(w);
  w.weiter(5);
  await gastSchreibt(w.z, w.u, 'BB', 'Die Spülmaschine blinkt');
  assert.equal(letzterFall(w, 'BB').status, 'wartet_auf_angabe');
  w.weiter(1);
  await gastSchreibt(w.z, w.u, 'BB', 'Das WLAN geht nicht');
  assert.equal(w.schaltungen.length, 1, `Router nicht neu gestartet. Fall-Merkmale: ${JSON.stringify(letzterFall(w, 'BB').merkmale)}`);
});

// ---------- Lernen ----------

test('gelernte Antwort zu "später auschecken" beantwortet jede Buchungsfrage ohne Menschen', async () => {
  const w = neueWelt();
  await gastSchreibt(w.z, w.u, 'BA', 'Können wir später auschecken?');
  const t = w.z.tickets.at(-1)!;
  const v = (await ticketLoesen(w.z, w.u, t.id, 'Deniz', { art: 'anleitung', schritte: ['Late Check-out bis 13 Uhr ist frei, einfach den Schlüssel in die Box legen.'], gastText: 'Gern, ihr könnt bis 13 Uhr bleiben.' }))!;
  await gastSchreibt(w.z, w.u, 'BA', 'ja super');
  const regel = bestaetige(w.z, w.u, v.id, 'Mara');
  w.weiter(10);
  await gastSchreibt(w.z, w.u, 'BB', 'Ich brauche eine Rechnung für meine Firma');
  assert.ok(!letzterFall(w, 'BB').anwendungen.some((a) => a.regelId === regel.id), `Antwort an BB: ${w.agent('BB')}`);
});

test('Haus-Ticket: Ja vom einen Gast, Nein vom anderen – Vorschlag wird Regel mit einem Erfolg und null Fehlschlägen', async () => {
  const w = neueWelt();
  await gastSchreibt(w.z, w.u, 'BA', 'Die Heizung bleibt kalt');
  await gastSchreibt(w.z, w.u, 'BB', 'Die Heizung bleibt kalt');
  const t = w.z.tickets.at(-1)!;
  assert.equal(t.umfang.art, 'mehrere');
  const v = (await ticketLoesen(w.z, w.u, t.id, 'Deniz', { art: 'anleitung', schritte: ['Thermostat auf 5 drehen.'], gastText: 'Dreh bitte das Thermostat auf 5.' }))!;
  w.weiter(1);
  await gastSchreibt(w.z, w.u, 'BA', 'ja');
  await gastSchreibt(w.z, w.u, 'BB', 'nein');
  let regel;
  try {
    regel = bestaetige(w.z, w.u, v.id, 'Mara');
  } catch (e) {
    if (e instanceof Regelverstoss) return; // abgelehnt: so wäre es richtig
    throw e;
  }
  assert.ok(regel.fehlschlaege > 0, `Regel ${regel.id}: ${regel.erfolge} Erfolge, ${regel.fehlschlaege} Fehlschläge, obwohl ein Gast "nein" sagte`);
});

// ---------- Was der Gast sieht ----------

test('Nachname des ersten Gasts steht in der gelernten Regel und geht an den nächsten Gast', async () => {
  const w = neueWelt();
  await lerneE24(w, 'Guten Tag Frau Brandt, E24 heißt bei Bosch: Das Sieb ist zu.');
  w.weiter(5);
  await gastSchreibt(w.z, w.u, 'BB', 'Unsere Spülmaschine zeigt E24');
  const an = w.z.gespraeche.BB.nachrichten.find((n) => n.regelHinweis)!;
  assert.doesNotMatch(an.text, /Brandt/);
});

test('Lösung eines Haus-Tickets geht mit dem Namen des ersten Gasts an alle Gäste', async () => {
  const w = neueWelt();
  await gastSchreibt(w.z, w.u, 'BA', 'Die Heizung bleibt kalt');
  await gastSchreibt(w.z, w.u, 'BB', 'Die Heizung bleibt kalt');
  const t = w.z.tickets.at(-1)!;
  await ticketLoesen(w.z, w.u, t.id, 'Deniz', { art: 'anleitung', schritte: ['Thermostat auf 5 drehen.'], gastText: 'Hallo Lena, dreh bitte das Thermostat auf 5.' });
  const anJonas = w.z.gespraeche.BB.nachrichten.filter((n) => n.von === 'team').map((n) => n.text).join(' ');
  assert.doesNotMatch(anJonas, /Lena/);
});

// ---------- Eingaben von außen ----------

test('Team-Namen aus dem Objekt-Prototyp ("constructor", "toString") gelten als gültiges Team', async () => {
  const w = neueWelt();
  await gastSchreibt(w.z, w.u, 'BA', 'Die Spülmaschine blinkt und zeigt E24');
  const t = w.z.tickets.at(-1)!;
  assert.throws(() => teamWechsel(w.z, w.u, t.id, 'toString' as any, 'Mara'), Regelverstoss);
  const v = (await ticketLoesen(w.z, w.u, t.id, 'Deniz', E24))!;
  aendereVorschlag(w.z, v.id, { ...v.entwurf, team: 'constructor' });
  assert.throws(() => bestaetige(w.z, w.u, v.id, 'Mara'), Regelverstoss);
});

test('Absturz mit TypeError bei kaputten Eingaben (Text als Zahl, Schritte als Text, Gemini-Symptome als Text)', async () => {
  const w = neueWelt();
  const keinTypeError = async (was: string, f: () => Promise<unknown>) => {
    try {
      await f();
    } catch (e) {
      assert.ok(!(e instanceof TypeError), `${was}: ${e}`);
    }
  };
  await keinTypeError('gastSchreibt(123)', () => gastSchreibt(w.z, w.u, 'BA', 123 as any));
  await gastSchreibt(w.z, w.u, 'BA', 'Die Spülmaschine blinkt und zeigt E24');
  const t = w.z.tickets.at(-1)!;
  await keinTypeError('ticketLoesen mit schritte als Text', () => ticketLoesen(w.z, w.u, t.id, 'Deniz', { art: 'anleitung', schritte: 'Sieb reinigen' as any, gastText: 'Das Sieb ist zu.' }));
  w.u.erkenne = async () => ({ merkmale: { symptome: 'blinkt' as any } });
  await keinTypeError('Gemini liefert symptome als Text', () => gastSchreibt(w.z, w.u, 'BC', 'Hier stimmt was nicht'));
});
