// Der Notfall-Knopf von Anfang bis Ende: Gast drückt, Notdienst übernimmt, Entwarnung. Der Gast sieht jeden Schritt, aber nie einen Namen.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as A from '../src/kern/ablauf.ts';
import { alarme } from '../src/kern/notfall.ts';
import * as T from '../src/kern/tickets.ts';
import { neueWelt } from './hilfe.ts';

test('Notfall-Knopf: gemeldet, übernommen, Entwarnung', async () => {
  const w = neueWelt();
  A.gastPanik(w.z, w.u, 'BA', 'wasser');
  const [a] = alarme(w.z);
  assert.equal(a.uebernommenUm, undefined);
  let sicht = T.gastSicht(w.z, 'BA').find((x) => x.id === a.ticketId)!;
  assert.deepEqual([sicht.stufe, sicht.stand], [0, 'Unser Notdienst ist informiert und meldet sich.']);

  w.weiter(2);
  T.uebernehmen(w.z, w.u, a.ticketId, 'Deniz');
  assert.equal(alarme(w.z)[0].uebernommenUm, w.u.jetzt().toISOString());
  sicht = T.gastSicht(w.z, 'BA').find((x) => x.id === a.ticketId)!;
  assert.deepEqual([sicht.stufe, sicht.stand], [1, 'Der Notdienst hat übernommen und kümmert sich.']);
  assert.ok(!JSON.stringify(sicht).includes('Deniz'));

  // Zurückgegeben: Für den Gast hat wieder niemand übernommen.
  T.zurueckgeben(w.z, w.u, a.ticketId, 'Deniz');
  assert.equal(alarme(w.z)[0].uebernommenUm, undefined);
  T.uebernehmen(w.z, w.u, a.ticketId, 'Mara');

  // Entwarnung ohne Text an den Gast geht nicht, mit Text schließt sie Alarm und Fall. Gelernt wird nichts.
  await assert.rejects(A.ticketLoesen(w.z, w.u, a.ticketId, 'Mara', { art: 'einsatz', schritte: [], gastText: '' }));
  const vorschlag = await A.ticketLoesen(w.z, w.u, a.ticketId, 'Mara', { art: 'einsatz', schritte: [], gastText: 'Entwarnung: Die Leitung ist dicht.' });
  assert.equal(vorschlag, undefined);
  assert.deepEqual(alarme(w.z), []);
  assert.equal(w.agent('BA'), 'Entwarnung: Die Leitung ist dicht.');
  assert.equal(T.gastSicht(w.z, 'BA').find((x) => x.id === a.ticketId)!.erledigt, true);
  assert.equal(w.z.vorschlaege.length, 0);
  w.ok();
});
