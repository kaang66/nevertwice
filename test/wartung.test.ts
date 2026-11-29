import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gastSchreibt } from '../src/kern/ablauf.ts';
import { leiteWeiter, ohneGastdaten, uebergabe, waehleGewerk } from '../src/kern/wartung.ts';
import { neueWelt } from './hilfe.ts';

test('Gewerk: Wörter vor Klasse, Gerätetür ist kein Schlüsselproblem', () => {
  assert.equal(waehleGewerk('Die Therme zeigt F28, kein Warmwasser').gewerk, 'heizung');
  assert.equal(waehleGewerk('Das Klo ist verstopft').gewerk, 'sanitaer');
  assert.equal(waehleGewerk('Die Sicherung fliegt raus').gewerk, 'elektro');
  assert.equal(waehleGewerk('Ich komme nicht in die Wohnung, Schlüssel fehlt').gewerk, 'zugang');
  assert.equal(waehleGewerk('Spülmaschine: Tür geht nicht zu').gewerk, 'geraete');
  assert.equal(waehleGewerk('Handtücher fehlen').gewerk, 'reinigung');
  assert.equal(waehleGewerk('irgendwas', 'wlan').gewerk, 'netz');
});

test('Gastdaten bleiben draußen: Name, Telefon, E-Mail, langer Wortlaut', () => {
  const t = ohneGastdaten('Hallo, hier Lena Brandt, ruf mich an unter +49 170 1234567 oder lena@example.com. Lena', 'Lena Brandt');
  assert.ok(!/Lena|Brandt|1234567|example/.test(t), t);
  assert.ok(ohneGastdaten('x'.repeat(400), 'A B').length <= 140);
});

test('Weiterleiten: Eintrag im Verlauf, Team des Gewerks, kein Gastname in der Übergabe', async () => {
  const w = neueWelt();
  await gastSchreibt(w.z, w.u, 'BA', 'Hallo, Lena Brandt hier (0170 9876543): Das Klo im Bad ist verstopft, Pümpel hat nichts gebracht.');
  const t = w.z.tickets.find((x) => x.art === 'gast');
  assert.ok(t, 'Ticket angelegt');
  const ue = uebergabe(w.z, t);
  assert.equal(ue.gewerk, 'sanitaer');
  assert.equal(ue.raum, 'bad');
  assert.ok(ue.zurueckgehalten.includes('name'));
  assert.ok(!/Lena|Brandt|9876543/.test(JSON.stringify(ue)), JSON.stringify(ue));
  leiteWeiter(w.z, w.u, t.id, 'Deniz');
  assert.equal(t.team, 'technik');
  assert.equal(t.wartung?.von, 'Deniz');
  assert.match(t.verlauf.at(-1)!.text, /an Maintenance weitergeleitet, Gewerk Sanitär/);
  assert.ok(!/Lena|Brandt/.test(t.verlauf.at(-1)!.text));
  w.ok();
});
