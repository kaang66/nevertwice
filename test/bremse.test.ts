import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bremse, deckel } from '../src/bremse.ts';

test('Bremse: bis zur Grenze frei, dann Wartezeit in Sekunden, nach dem Fenster wieder frei', () => {
  let t = 0;
  const b = bremse(() => t);
  for (let i = 0; i < 3; i++) assert.equal(b('a:panik', 3, 600_000), 0);
  assert.equal(b('a:panik', 3, 600_000), 600);
  assert.equal(b('b:panik', 3, 600_000), 0, 'andere Schlüssel zählen für sich');
  t = 599_500;
  assert.equal(b('a:panik', 3, 600_000), 1, 'nie 0 Sekunden, solange gesperrt');
  t = 600_000;
  assert.equal(b('a:panik', 3, 600_000), 0);
});

test('Bremse: abgelaufene Einträge werden aufgeräumt, Zählung beginnt neu', () => {
  let t = 0;
  const b = bremse(() => t);
  for (let i = 0; i < 5; i++) b(`x${i}`, 1, 1000);
  assert.ok(b('x0', 1, 1000) > 0);
  t = 120_000; // nach dem Aufräumen
  for (let i = 0; i < 5; i++) assert.equal(b(`x${i}`, 1, 1000), 0);
});

test('Deckel: höchstens N pro Stunde, danach nein, nach einer Stunde wieder ja', () => {
  let t = 0;
  const frei = deckel(2, () => t);
  assert.deepEqual([frei(), frei(), frei()], [true, true, false]);
  t = 3_600_000;
  assert.equal(frei(), true);
});
