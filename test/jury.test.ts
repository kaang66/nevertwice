// Jury-Modus: Fremde Geräte im WLAN dürfen nur die Wohnungsseite. Geprüft wird die Weiche, nicht das Netz.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { absender, amRechner, fuerGaeste } from '../src/jury.ts';

test('Jury-Modus: Wohnungsseite und ihre Aufrufe sind offen, alles andere bleibt am Rechner', () => {
  for (const pfad of ['/w/ka12-3', '/api/gast/ka12-3', '/api/gast/ka12-3/nachricht', '/api/gast/ka12-3/schalten', '/api/gast/ka12-3/sprache', '/api/gast/ka12-3/panik', '/api/gast/ka12-3/entwarnen', '/api/gast/ka12-3/foto', '/api/gast/we41-2/vorlesen', '/api/gast/we41-2/gesprochen', '/api/gast/we41-2/hoeren', '/api/strom', '/gast.js', '/gast.css', '/gemeinsam.js', '/purify.js', '/grundriss-lindenhof-loft-31.svg', '/stil.css', '/beispiel-f28.svg']) {
    assert.ok(fuerGaeste(pfad), pfad);
  }
  for (const pfad of ['/', '/team', '/team.js', '/playbook', '/playbook.js', '/beide', '/buehne', '/api/stand', '/api/playbook', '/api/wohnungen', '/api/zuruecksetzen', '/api/terminal', '/api/regel/R-1/aendern', '/api/regel/R-1/pruefen', '/api/vorschlag/V-1/bestaetigen', '/api/ticket/T-41/loesen', '/api/gespraech/RES-1/uebernehmen', '/api/ereignis/checkout', '/api/handbuch', '/w/ka12-3/extra', '/grundriss-../team.svg', '/api/gast/ka12-3/zuruecksetzen', '/api/gast/a/b/schalten']) {
    assert.ok(!fuerGaeste(pfad), pfad);
  }
});

test('Jury-Modus: Nur der eigene Rechner gilt als Team', () => {
  for (const a of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) assert.ok(amRechner(a), a);
  for (const a of ['192.168.178.23', '::ffff:192.168.178.23', '10.0.0.5', '', undefined]) assert.ok(!amRechner(a), String(a));
});

test('Jury-Modus: Die Wohnungsseite lädt nur Dateien, die fremde Geräte auch bekommen', () => {
  const quelle = ['gast.html', 'gast.js', 'gast.css'].map((d) => readFileSync(new URL(`../web/${d}`, import.meta.url), 'utf8')).join('\n');
  const lokal = [...quelle.matchAll(/["'(]\/([a-z0-9-]+\.(?:js|css|svg|png|jpg))["')]/g)].map((m) => `/${m[1]}`);
  assert.ok(lokal.includes('/gemeinsam.js'));
  for (const pfad of new Set(lokal)) assert.ok(fuerGaeste(pfad), `${pfad} fehlt in der Liste für Gäste`);
});

test('Jury-Modus: Jede Gast-Aktion des Servers ist für fremde Geräte offen', () => {
  const server = readFileSync(new URL('../src/server.ts', import.meta.url), 'utf8');
  const aktionen = [...server.matchAll(/\^\\\/api\\\/gast\\\/\(\[\^\/\]\+\)\\\/([a-z]+)\$/g)].map((m) => m[1]);
  assert.ok(aktionen.includes('entwarnen') && aktionen.length >= 7, aktionen.join());
  for (const a of aktionen) assert.ok(fuerGaeste(`/api/gast/ka12-3/${a}`), `${a} fehlt in der Liste für Gäste`);
});

// Angriff: Ein Gerät im WLAN schreibt cf-connecting-ip selbst, um die Grenzen je Absender zu umgehen oder als Tunnel durchzugehen.
test('Absender: cf-connecting-ip gilt nur vom Tunnel auf diesem Rechner, sonst zählt die echte Adresse', () => {
  const anfrage = (adresse: string, cf?: string) => ({ headers: cf ? { 'cf-connecting-ip': cf } : {}, socket: { remoteAddress: adresse } });
  assert.equal(absender(anfrage('127.0.0.1', '203.0.113.7')), '203.0.113.7');
  assert.equal(absender(anfrage('::1')), undefined, 'am Mac ohne Cloudflare: das Team');
  assert.equal(absender(anfrage('192.168.178.23', '10.9.9.1')), '192.168.178.23');
  assert.equal(absender(anfrage('192.168.178.23')), '192.168.178.23');
});

test('Absender: x-nt-ip vom Worker zählt nur mit dem richtigen Schlüssel', () => {
  const mit = (h: Record<string, string>) => absender({ headers: { 'cf-connecting-ip': '2a06:98c0:3600::103', ...h }, socket: { remoteAddress: '127.0.0.1' } }, 'geheim-geheim');
  assert.equal(mit({ 'x-nt-ip': '203.0.113.9', 'x-nt-schluessel': 'geheim-geheim' }), '203.0.113.9');
  assert.equal(mit({ 'x-nt-ip': '203.0.113.9', 'x-nt-schluessel': 'falsch-falsch' }), '2a06:98c0:3600::103', 'gefälscht: zählt die Cloudflare-Adresse');
  assert.equal(mit({ 'x-nt-ip': '203.0.113.9' }), '2a06:98c0:3600::103');
  assert.equal(absender({ headers: { 'x-nt-ip': '203.0.113.9', 'x-nt-schluessel': 'geheim-geheim' }, socket: { remoteAddress: '192.168.1.5' } }, 'geheim-geheim'), '192.168.1.5', 'im WLAN zählt die echte Adresse');
});
