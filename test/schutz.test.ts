// Sicherheits-Header: jede eingebettete Skript-Zeile steht per Hash in der CSP, nichts sonst darf laufen.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { csp, kopf } from '../src/schutz.ts';

test('CSP erlaubt genau die eingebetteten Skripte jeder Seite', () => {
  for (const name of readdirSync('web').filter((n) => n.endsWith('.html'))) {
    const html = readFileSync(`web/${name}`, 'utf8');
    const regel = csp(html);
    for (const [, inhalt] of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
      assert.ok(regel.includes(`'sha256-${createHash('sha256').update(inhalt).digest('base64')}'`), name);
    }
    assert.ok(!regel.includes("'unsafe-inline' ;") && !/script-src[^;]*unsafe/.test(regel), name);
  }
  assert.ok(!csp('<script>alert(1)</script>').includes(csp('<script>alert(2)</script>').split('script-src ')[1].split(';')[0]));
});

test('Header: jede Antwort hat den Grundschutz, nur HTML bekommt die CSP', () => {
  assert.equal(kopf('application/json; charset=utf-8', '{}')['x-content-type-options'], 'nosniff');
  assert.equal(kopf('application/json; charset=utf-8', '{}')['content-security-policy'], undefined);
  assert.match(kopf('text/html; charset=utf-8', '<p>')['content-security-policy'], /frame-ancestors 'self'/);
});
