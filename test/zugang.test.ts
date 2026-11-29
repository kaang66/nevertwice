// Zugang von außen, echt über HTTP: Mit Cloudflare-Header gilt eine Anfrage als Internet. Ohne Schlüssel kommt dort niemand ins Team oder in fremde Wohnungen.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { token } from '../src/zugang.ts';

const GEHEIM = 'nur-fuer-den-test';
const ordner = mkdtempSync(join(tmpdir(), 'arbio-zugang-'));
let basis = '';
let kind: ReturnType<typeof spawn>;

before(async () => {
  const port = await new Promise<number>((ok) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => ok(port));
    });
  });
  basis = `http://127.0.0.1:${port}`;
  kind = spawn(process.execPath, ['src/server.ts'], { env: { PATH: process.env.PATH, PORT: String(port), ZUSTAND_DATEI: join(ordner, 'zustand.json'), ARBIO_DATEN: 'daten/arbio-mock', ZUGANG_GEHEIMNIS: GEHEIM, GAST_DEMO_WOHNUNG: 'ka12-3' }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${basis}/api/stand?demo=1`).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('Server startet nicht');
});
after(() => {
  kind?.kill();
  rmSync(ordner, { recursive: true, force: true });
});

const aussen = (pfad: string, { post = false, keks = '' } = {}) =>
  fetch(`${basis}${pfad}${pfad.includes('?') ? '&' : '?'}demo=1`, { method: post ? 'POST' : 'GET', redirect: 'manual', headers: { 'cf-connecting-ip': '203.0.113.7', ...(keks && { cookie: keks }) }, body: post ? '{"art":"feuer"}' : undefined });
const keksAus = (r: Response) => r.headers.getSetCookie()[0]?.split(';')[0] ?? '';

test('Von außen ohne Schlüssel: Team, Zurücksetzen, Wohnung und Panik sind zu', async () => {
  for (const [pfad, post] of [['/team', false], ['/playbook', false], ['/api/stand', false], ['/api/zuruecksetzen', true], ['/w/ka12-7', false], ['/api/gast/ka12-3', false], ['/api/gast/ka12-3/panik', true], ['/api/strom', false]] as const) {
    const r = await aussen(pfad, { post });
    assert.equal(r.status, 403, pfad);
    const text = await r.text();
    assert.ok(!text.includes(token(GEHEIM, 'team')) && r.headers.getSetCookie().length === 0, pfad);
  }
  assert.equal((await aussen('/team?k=falsch')).status, 403);
  assert.equal((await aussen('/w/ka12-7?k=falsch')).status, 403);
  assert.equal((await aussen('/team', { keks: 'nt_team=falsch' })).status, 403);
  // Statisches der Gastseite bleibt frei.
  assert.equal((await aussen('/gast.js')).status, 200);
});

test('Von außen: Der Schlüssel einer Wohnung öffnet nur diese Wohnung', async () => {
  const k = token(GEHEIM, 'wohnung:ka12-3');
  const r = await aussen(`/w/ka12-3?k=${k}`);
  assert.equal(r.status, 200);
  const roh = r.headers.getSetCookie()[0];
  assert.match(roh, /HttpOnly/);
  assert.match(roh, /SameSite=Strict/);
  assert.match(roh, /Secure/);
  const keks = keksAus(r);
  assert.equal((await aussen('/api/gast/ka12-3', { keks })).status, 200);
  const strom = await aussen('/api/strom', { keks });
  await strom.body?.cancel(); // Dauerverbindung gleich wieder schließen
  assert.equal(strom.status, 200);
  assert.equal((await aussen('/api/gast/ka12-3/sprache', { keks, post: true })).status !== 403, true);
  // Fremde Wohnung: weder mit dem Cookie noch mit dem Schlüssel einer anderen Wohnung.
  assert.equal((await aussen(`/w/ka12-7?k=${k}`)).status, 403);
  assert.equal((await aussen('/api/gast/ka12-7/panik', { keks, post: true })).status, 403);
  assert.equal((await aussen('/api/gast/ka12-7', { keks: keks.replace('ka12-3', 'ka12-7') })).status, 403);
  // Das Team bleibt zu.
  assert.equal((await aussen('/team', { keks })).status, 403);
  assert.equal((await aussen('/api/zuruecksetzen', { keks, post: true })).status, 403);
});

test('Von außen: Der Team-Schlüssel öffnet einmal, danach reicht das Cookie', async () => {
  const r = await aussen(`/team?k=${token(GEHEIM, 'team')}`);
  assert.equal(r.status, 200);
  const keks = keksAus(r);
  assert.ok(keks.startsWith('__Host-nt_team='));
  assert.equal((await aussen('/api/stand', { keks })).status, 200);
  assert.equal((await aussen('/playbook', { keks })).status, 200);
  assert.equal((await aussen('/api/gast/ka12-7', { keks })).status, 200);
  assert.equal((await aussen('/', { keks })).status, 200);
});

test('Von außen: / und /gast leiten zur Demo-Wohnung weiter, mit ihrem Schlüssel', async () => {
  for (const pfad of ['/', '/gast', '/?cf=1']) {
    const r = await aussen(pfad);
    assert.equal(r.status, 302, pfad);
    assert.equal(r.headers.get('location'), `/w/ka12-3?k=${token(GEHEIM, 'wohnung:ka12-3')}&demo=1`);
  }
  // So kommt der Sticker über den Worker an: /w/<Demo> ohne k. Der Server reicht den Schlüssel nach, danach 200 mit Cookie.
  const ohne = await aussen('/w/ka12-3');
  assert.equal(ohne.status, 302);
  const ziel = ohne.headers.get('location') ?? '';
  assert.equal(ziel, `/w/ka12-3?k=${token(GEHEIM, 'wohnung:ka12-3')}&demo=1`);
  const an = await fetch(`${basis}${ziel}`, { redirect: 'manual', headers: { 'cf-connecting-ip': '203.0.113.7' } });
  assert.equal(an.status, 200);
  assert.ok(keksAus(an).startsWith('__Host-nt_w_ka12-3='));
  // Falscher Schlüssel an der Demo-Wohnung: auch nur weiter zum richtigen, fremde Wohnungen bleiben zu.
  assert.equal((await aussen('/w/ka12-3?k=falsch')).status, 302);
  assert.equal((await aussen('/w/ka12-7')).status, 403);
  // Auch cf-ray allein zählt als außen.
  const r = await fetch(`${basis}/team`, { headers: { 'cf-ray': '8f00-TXL' } });
  assert.equal(r.status, 403);
});

test('Am Rechner, ohne Cloudflare-Header, bleibt alles offen', async () => {
  for (const pfad of ['/', '/team', '/api/stand', '/w/ka12-3', '/api/gast/ka12-3']) assert.equal((await fetch(`${basis}${pfad}?demo=1`)).status, 200, pfad);
});

// Nachprüfung 29.11.: Ein HEAD auf den Sticker-Link muss dasselbe sagen wie GET, sonst sieht `curl -I` ein 403.
test('Von außen: HEAD auf / leitet wie GET weiter', async () => {
  const r = await fetch(`${basis}/?demo=1`, { method: 'HEAD', redirect: 'manual', headers: { 'cf-connecting-ip': '203.0.113.7' } });
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), `/w/ka12-3?k=${token(GEHEIM, 'wohnung:ka12-3')}&demo=1`);
});

// Eine Seite auf einem anderen Port desselben Rechners gilt für den Browser als same-site. Origin muss trotzdem passen.
test('Am Rechner: POST mit fremdem Origin ist zu, mit eigenem Origin offen', async () => {
  const post = (origin: string) => fetch(`${basis}/api/gast/ka12-3/nachricht?demo=1`, { method: 'POST', headers: { origin, 'sec-fetch-site': 'same-site' }, body: '{"text":"Hallo"}' });
  assert.equal((await post('http://127.0.0.1:1')).status, 403);
  assert.equal((await post('http://evil.example')).status, 403);
  assert.equal((await post(basis)).status, 200);
});

// Ein Objekt statt Text darf keinen 500er auslösen.
test('Am Rechner: Objekt mit kaputtem toString als Text gibt eine saubere Absage', async () => {
  const r = await fetch(`${basis}/api/gast/ka12-3/nachricht?demo=1`, { method: 'POST', body: '{"text":{"toString":1}}' });
  assert.notEqual(r.status, 500);
});

// Grundrisse nur mit dem Schlüssel genau dieser Wohnung.
test('Von außen: Grundriss nur mit dem Cookie dieser Wohnung', async () => {
  assert.equal((await aussen('/grundriss-lindenhof-loft-31.svg')).status, 403);
});
