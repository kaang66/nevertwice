// Funde der Backend-Prüfung vom 28.11.2026. Jeder Test ist vorher an einem echten Fehler gescheitert.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ladeStammdaten, ortszeit } from '../src/adapter/arbio.ts';
import { gastSchreibt, ticketLoesen } from '../src/kern/ablauf.ts';
import { findeOrt, terminal } from '../src/kern/anweisung.ts';
import { erkenneLexikon, norm } from '../src/kern/erkennung.ts';
import { neutralisiere } from '../src/kern/lernen.ts';
import { neuerZustand } from '../src/kern/zustand.ts';
import { E24, neueWelt } from './hilfe.ts';

const echt = () => {
  const jetzt = new Date('2026-11-28T13:40:00+01:00');
  return { z: neuerZustand(ladeStammdaten(new URL('../daten/arbio', import.meta.url).pathname), jetzt), u: { jetzt: () => jetzt, schalte: async () => true } };
};

test('findeOrt: der volle Hausname geht vor dem Kürzel aus der Id', () => {
  const { z } = echt();
  assert.equal(findeOrt(z, norm('Bei Heizung im Lindenhof Hinterhaus immer Technik schicken')).haus, 'Lindenhof Hinterhaus');
  assert.equal(findeOrt(z, norm('Bei WLAN-Problemen in Kanalblick Router neu starten')).haus, 'Kanalblick');
});

test('Terminal: Anweisung fürs Hinterhaus bekommt die Bedingung Hinterhaus', async () => {
  const { z, u } = echt();
  const e = await terminal(z, u as any, 'Deniz', 'Bei WLAN-Problemen im Lindenhof Hinterhaus immer zuerst Router neu starten');
  assert.deepEqual(z.vorschlaege.find((x) => x.id === e.vorschlagId)!.entwurf.bedingungen, [{ feld: 'haus', wert: 'Lindenhof Hinterhaus' }]);
});

test('Terminal: "Lindenhof" allein sind zwei Häuser, also Rückfrage statt Regel', async () => {
  const { z, u } = echt();
  assert.deepEqual(findeOrt(z, norm('in Lindenhof')).mehrdeutig, ['Lindenhof Vorderhaus', 'Lindenhof Hinterhaus']);
  const e = await terminal(z, u as any, 'Deniz', 'Bei WLAN-Problemen in Lindenhof immer zuerst Router neu starten');
  assert.equal(e.vorschlagId, undefined);
  assert.equal(z.vorschlaege.length, 0);
});

test('neutralisiere: Nachname wie ein Wort ("Lange") und zweiteiliger Nachname ("de Vries")', () => {
  assert.equal(neutralisiere('Die Taste nicht zu lange drücken, Lea.', 'Lea Lange'), 'Die Taste nicht zu lange drücken, {gast}.');
  assert.equal(neutralisiere('Hallo Fleur de Vries, das Sieb ist zu.', 'Fleur de Vries'), 'Hallo {gast}, das Sieb ist zu.');
});

test('Lernen Ende zu Ende: "lange" im Schritt überlebt die Gästin Lea Lange', async () => {
  const w = neueWelt();
  w.z.buchungen.find((b) => b.id === 'BA')!.gast = 'Lea Lange';
  await gastSchreibt(w.z, w.u, 'BA', 'Die Spülmaschine zeigt E24');
  const t = w.z.tickets.findLast((x) => x.status === 'offen')!;
  const v = (await ticketLoesen(w.z, w.u, t.id, 'Deniz', { ...E24, schritte: ['Taste nicht zu lange drücken.'] }))!;
  assert.equal((v.entwurf.schritte[0] as { text: string }).text, 'Taste nicht zu lange drücken.');
});

test('Erkennung: Umlaut in zerlegter Form (NFD) und Fehlercode direkt nach einer Zahl', () => {
  assert.equal(erkenneLexikon('Die Spülmaschine zeigt E24').merkmale.geraet, 'spuelmaschine');
  assert.equal(erkenneLexikon('Spülmaschine in Wohnung 3 E24').merkmale.fehlercode, 'E24');
  assert.equal(erkenneLexikon('Die Waschmaschine zeigt noch 1 h20').merkmale.fehlercode, undefined);
});

test('ortszeit: kurz vor der Zeitumstellung im Herbst und im Frühjahr', () => {
  assert.equal(ortszeit('2026-10-25', '01:30', 'Europe/Berlin'), '2026-10-24T23:30:00.000Z');
  assert.equal(ortszeit('2026-10-25', '03:30', 'Europe/Berlin'), '2026-10-25T02:30:00.000Z');
  assert.equal(ortszeit('2026-03-29', '01:30', 'Europe/Berlin'), '2026-03-29T00:30:00.000Z');
  assert.equal(ortszeit('2026-03-29', '03:30', 'Europe/Berlin'), '2026-03-29T01:30:00.000Z');
});

test('neutralisiere: mit Anrede oder Vorname davor auch klein geschrieben, der Nachname allein nur wie geschrieben', () => {
  assert.equal(neutralisiere('hallo lena, Frau brandt, LENA BRANDT: Sieb reinigen.', 'Lena Brandt'), 'hallo {gast}, {gast}, {gast}: Sieb reinigen.');
  assert.equal(neutralisiere('Frau Schmidt, Anna Schmidt und Schmidt.', 'Anna Maria Schmidt'), '{gast}, {gast} und {gast}.');
  assert.equal(neutralisiere('Nicht zu lange, Frau Lange.', 'Lea Lange'), 'Nicht zu lange, {gast}.');
});

test('Lernen Ende zu Ende: klein geschriebener Vorname landet nicht im Regeltext', async () => {
  const w = neueWelt();
  const vor = w.z.buchungen.find((b) => b.id === 'BB')!.gast.split(' ')[0].toLowerCase();
  await gastSchreibt(w.z, w.u, 'BB', 'Die Spülmaschine zeigt E24');
  const t = w.z.tickets.findLast((x) => x.status === 'offen')!;
  const v = (await ticketLoesen(w.z, w.u, t.id, 'Deniz', { ...E24, gastText: `hallo ${vor}, bitte das Sieb reinigen.` }))!;
  assert.equal(v.entwurf.gastText, 'hallo {gast}, bitte das Sieb reinigen.');
});

test('Terminal: Frage zu "Lindenhof" fragt nach dem Haus zurück', async () => {
  const { z, u } = echt();
  const e = await terminal(z, u as any, 'Mara', 'Was ist im Lindenhof passiert?');
  assert.equal(e.art, 'unklar');
  assert.match(e.zeilen[0], /Lindenhof Vorderhaus, Lindenhof Hinterhaus/);
});
