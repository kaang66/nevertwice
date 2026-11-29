import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keyStand } from './server.ts';

test('keys: nur Name und da/fehlt, nie der Wert', () => {
  const stand = keyStand('# Kommentar\nA=geheim123\nB=\nC=""\nexport D= "x"\nkaputt\n');
  assert.deepEqual(stand, [
    { name: 'A', da: true }, { name: 'B', da: false }, { name: 'C', da: false }, { name: 'D', da: true },
  ]);
  assert.ok(!JSON.stringify(stand).includes('geheim'));
});
