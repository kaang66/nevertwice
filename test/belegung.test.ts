// Wer gerade in der Wohnung ist (Team-Ansicht), unabhängig von aktuelleBuchung, die nach dem Check-out schon den Nächsten meldet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as A from '../src/kern/ablauf.ts';
import { aktuelleBuchung, belegung } from '../src/kern/hilfen.ts';
import { neueWelt } from './hilfe.ts';

const kurz = (b: { buchungId: string; gast: string } | null) => b && `${b.buchungId} ${b.gast}`;

test('Belegung: vor dem Check-out Lena, danach niemand, ab Mikaels Anreise Mikael', async () => {
  const w = neueWelt();
  let b = belegung(w.z, 'a', w.u.jetzt());
  assert.deepEqual([b.status, kurz(b.gastDa), kurz(b.kommt)], ['belegt', 'BA Lena Brandt', 'BA2 Mikael Lindqvist']);

  await A.gastCheckout(w.z, w.u, 'BA');
  w.ok();
  b = belegung(w.z, 'a', w.u.jetzt());
  assert.deepEqual([b.status, b.gastDa, kurz(b.kommt)], ['ausgecheckt', null, 'BA2 Mikael Lindqvist']);
  assert.equal(aktuelleBuchung(w.z, 'a', w.u.jetzt())!.id, 'BA2', 'die Ursache: aktuelleBuchung fällt auf die nächste Buchung zurück');

  w.um('14:59', '2026-11-30');
  assert.equal(belegung(w.z, 'a', w.u.jetzt()).status, 'ausgecheckt');
  w.um('15:00', '2026-11-30');
  b = belegung(w.z, 'a', w.u.jetzt());
  assert.deepEqual([b.status, kurz(b.gastDa), b.kommt], ['belegt', 'BA2 Mikael Lindqvist', null]);
});

test('Belegung: wer über die Abreise hinaus nicht ausgecheckt ist, bleibt da; nach dem Abreisetag ist die Wohnung frei', async () => {
  const w = neueWelt();
  w.um('12:00', '2026-11-29'); // Sofia sollte um 11 Uhr raus sein
  assert.equal(belegung(w.z, 'c', w.u.jetzt()).gastDa?.buchungId, 'BC');
  assert.equal(aktuelleBuchung(w.z, 'c', w.u.jetzt())!.id, 'BC', 'gastDa ist die Buchung, die gastCheckout annimmt');

  await A.gastCheckout(w.z, w.u, 'BB');
  w.um('10:00', '2026-12-02');
  assert.deepEqual(belegung(w.z, 'b', w.u.jetzt()), { status: 'frei', gastDa: null, kommt: null });
});
