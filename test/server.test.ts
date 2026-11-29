// Der Server als Ganzes, über echte HTTP-Aufrufe im Demo-Modus: die Geschichte vom Ticket bis zur gelernten Regel,
// und dass ein abgelehnter Aufruf den Stand nicht anfasst. Eigener Port, eigene Zustandsdatei, kein Key, kein Netz.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { token } from '../src/zugang.ts';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const freierPort = () => new Promise<number>((ok) => {
  const s = createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address() as { port: number };
    s.close(() => ok(port));
  });
});

const ordner = mkdtempSync(join(tmpdir(), 'arbio-test-'));
const datei = join(ordner, 'zustand.json');
let basis = '';
let kind: ReturnType<typeof spawn>;

before(async () => {
  const port = await freierPort();
  basis = `http://127.0.0.1:${port}`;
  // Bewusst ohne die Umgebung des Rechners: kein Key, keine Steckdose, kein Jury-Modus.
  kind = spawn(process.execPath, ['src/server.ts'], { env: { PATH: process.env.PATH, PORT: String(port), ZUSTAND_DATEI: datei, ARBIO_DATEN: 'daten/arbio-mock', ZUGANG_GEHEIMNIS: GEHEIMNIS }, stdio: 'ignore' });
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

const hole = async (pfad: string) => (await fetch(`${basis}${pfad}?demo=1`)).json() as Promise<any>;
const schicke = async (pfad: string, koerper: unknown) => {
  const r = await fetch(`${basis}${pfad}?demo=1`, { method: 'POST', body: typeof koerper === 'string' ? koerper : JSON.stringify(koerper) });
  return { status: r.status, json: (await r.json().catch(() => ({}))) as any };
};
const gut = async (pfad: string, koerper: unknown) => {
  const r = await schicke(pfad, koerper);
  assert.equal(r.status, 200, `${pfad}: ${JSON.stringify(r.json)}`);
  return r.json;
};
// Ein abgelehnter Aufruf: 409 mit Begründung, und am Stand ändert sich nichts.
const abgelehnt = async (pfad: string, koerper: unknown) => {
  const vorher = await hole('/api/stand');
  const r = await schicke(pfad, koerper);
  assert.equal(r.status, 409, `${pfad} hätte abgelehnt werden müssen: ${JSON.stringify(r.json)}`);
  assert.ok(r.json.fehler, pfad);
  const nachher = await hole('/api/stand');
  assert.equal(nachher.version, vorher.version, `${pfad}: Version hat sich bewegt`);
  assert.deepEqual(nachher.tickets, vorher.tickets, pfad);
  assert.deepEqual(nachher.regeln, vorher.regeln, pfad);
  assert.deepEqual(nachher.vorschlaege, vorher.vorschlaege, pfad);
};

const E24 = {
  art: 'anleitung',
  schritte: ['Maschine ausschalten und die Tür öffnen.', 'Das Sieb am Boden herausdrehen und ausspülen.', 'Sieb einsetzen und neu starten.'],
  gastText: 'E24 heißt bei Bosch: Das Wasser läuft nicht ab. Meist ist nur das Sieb zu.',
};

test('Server: vom Ticket zur gelernten Regel, die den nächsten Gast ohne Menschen bedient', async () => {
  const start = await hole('/api/stand');
  await gut('/api/gast/ka12-3/nachricht', { text: 'Die Spülmaschine blinkt und zeigt E24' });
  let s = await hole('/api/stand');
  const t = s.tickets.find((x: any) => !start.tickets.some((y: any) => y.id === x.id));
  assert.ok(t, 'neues Ticket');
  assert.deepEqual([t.status, t.team, t.art], ['offen', 'technik', 'gast']);

  // Der Gast sieht sein Ticket, aber nichts Internes.
  let gast = await hole('/api/gast/ka12-3');
  assert.deepEqual(gast.anliegen.map((a: any) => [a.id, a.stufe, a.erledigt]), [[t.id, 0, false]]);
  assert.ok(!/verlauf|vertrauen|fallIds|vorschlagRegelIds|bearbeiter/.test(JSON.stringify(gast)), 'Internes in der Gastsicht');
  assert.deepEqual((await hole('/api/gast/ka12-7')).anliegen, [], 'der Nachbar sieht das Ticket nicht');

  await abgelehnt(`/api/ticket/${t.id}/loesen`, { person: 'Deniz', ...E24, gastText: '' });
  await abgelehnt(`/api/ticket/${t.id}/uebernehmen`, { person: 'Agent' });
  await abgelehnt('/api/ticket/T-9999/uebernehmen', { person: 'Deniz' });
  await gut(`/api/ticket/${t.id}/uebernehmen`, { person: 'Deniz' });
  assert.equal((await hole('/api/gast/ka12-3')).anliegen[0].stufe, 1);
  await gut(`/api/ticket/${t.id}/loesen`, { person: 'Deniz', ...E24 });
  await gut('/api/gast/ka12-3/nachricht', { text: 'Ja, läuft wieder' });

  s = await hole('/api/stand');
  assert.equal(s.tickets.find((x: any) => x.id === t.id).status, 'geloest');
  assert.equal((await hole('/api/gast/ka12-3')).anliegen[0].erledigt, true);
  const v = s.vorschlaege.find((x: any) => x.status === 'offen');
  assert.ok(v, 'Vorschlag aus der Lösung');
  assert.equal(s.regeln.length, start.regeln.length, 'vor der Bestätigung gibt es keine neue Regel');

  await abgelehnt(`/api/vorschlag/${v.id}/bestaetigen`, { person: 'Agent' });
  await abgelehnt(`/api/vorschlag/${v.id}/bestaetigen`, {});
  await gut(`/api/vorschlag/${v.id}/bestaetigen`, { person: 'Mara' });
  await abgelehnt(`/api/vorschlag/${v.id}/bestaetigen`, { person: 'Mara' }); // nicht zweimal
  s = await hole('/api/stand');
  assert.equal(s.regeln.length, start.regeln.length + 1);
  const regel = s.regeln.find((r: any) => !start.regeln.some((y: any) => y.id === r.id));
  assert.deepEqual([regel.status, regel.herkunft.bestaetigtVon, regel.ausloeser.fehlercode], ['aktiv', 'Mara', 'E24']);

  // Der Nachbar mit derselben Maschine: Antwort aus der Regel, kein Ticket.
  await gut('/api/gast/ka12-7/nachricht', { text: 'Spülmaschine zeigt E24 und blinkt' });
  gast = await hole('/api/gast/ka12-7');
  const antwort = gast.nachrichten.findLast((n: any) => n.schritte);
  assert.deepEqual([antwort.schritte.length, /^Angewendet: Regel/.test(antwort.regelHinweis)], [3, true]);
  assert.equal((await hole('/api/stand')).tickets.length, s.tickets.length, 'kein neues Ticket');
  await gut('/api/gast/ka12-7/nachricht', { text: 'Ja, läuft wieder' });
  const ende = await hole('/api/stand');
  assert.equal(ende.kennzahl.ohneMensch, start.kennzahl.ohneMensch + 1);
  assert.equal(ende.regeln.find((r: any) => r.id === regel.id).erfolge, regel.erfolge + 1);
});

test('Server: Terminal und Handänderung gehen durch die Prüfung, nie direkt ins Playbook', async () => {
  const start = await hole('/api/stand');
  await gut('/api/terminal', { person: 'Mara', text: 'Wenn der Fernseher kein Bild zeigt: Den Stecker für zehn Sekunden ziehen' });
  let s = await hole('/api/stand');
  assert.equal(s.regeln.length, start.regeln.length, 'eine Anweisung ist noch keine Regel');
  const v = s.vorschlaege.find((x: any) => x.status === 'offen' && x.quelle === 'anweisung');
  assert.ok(v, 'Vorschlag aus der Anweisung');
  assert.equal(s.terminal.at(-1).vorschlagId, v.id);
  await abgelehnt('/api/terminal', { person: 'System', text: 'Bei Lärm die Reinigung schicken' });
  await gut(`/api/vorschlag/${v.id}/bestaetigen`, { person: 'Deniz' });
  s = await hole('/api/stand');
  assert.equal(s.regeln.at(-1).herkunft.art, 'anweisung');

  // Eine Frage ändert nichts am Playbook.
  await gut('/api/terminal', { person: 'Mara', text: 'Was ist offen?' });
  assert.equal((await hole('/api/stand')).vorschlaege.length, s.vorschlaege.length);

  // Handänderung: neue Version mit Namen; Kopie einer anderen Regel, kaputter Entwurf und Notfallregel werden abgelehnt.
  const pb = await hole('/api/playbook');
  const [r1, r2] = pb.regeln;
  const pruefung = await gut(`/api/regel/${r1.id}/pruefen`, { entwurf: { ...r1.entwurf, gastText: 'Ich starte den Router für dich neu.' } });
  assert.equal(pruefung.fehler, undefined);
  assert.ok(pruefung.aenderungen.length);
  assert.equal((await hole('/api/playbook')).regeln[0].version, r1.version, 'Prüfen speichert nicht');
  await gut(`/api/regel/${r1.id}/aendern`, { person: 'Mara', entwurf: { ...r1.entwurf, gastText: 'Ich starte den Router für dich neu.' } });
  const neu = (await hole('/api/playbook')).regeln.find((r: any) => r.id === r1.id);
  assert.deepEqual([neu.version, neu.aenderung.von, neu.versionen.length], [r1.version + 1, 'Mara', r1.version + 1]);
  await abgelehnt(`/api/regel/${r1.id}/aendern`, { person: 'Mara', entwurf: neu.entwurf }); // nichts geändert
  await abgelehnt(`/api/regel/${r1.id}/aendern`, { person: 'Mara', entwurf: r2.entwurf }); // Dublette
  await abgelehnt(`/api/regel/${r1.id}/aendern`, { person: 'Agent', entwurf: { ...neu.entwurf, gastText: 'x' } });
  await abgelehnt(`/api/regel/${r1.id}/aendern`, { person: 'Mara', entwurf: { quatsch: true } });
  await abgelehnt(`/api/regel/${r1.id}/aendern`, { person: 'Mara', entwurf: { ...neu.entwurf, eskalation: { dringlichkeit: 'kritisch' } } });
  for (const n of pb.notfallregeln) {
    await abgelehnt(`/api/regel/${n.id}/aendern`, { person: 'Mara', entwurf: neu.entwurf });
    await abgelehnt(`/api/regel/${n.id}/stilllegen`, { person: 'Mara' });
  }
});

test('Server: Der Gast wählt seine Sprache auf der Begrüßung', async () => {
  await gut('/api/gast/we41-2/sprache', { sprache: 'en' });
  assert.equal((await hole('/api/gast/we41-2')).sprache, 'en');
  await abgelehnt('/api/gast/we41-2/sprache', { sprache: 'klingonisch' });
  await gut('/api/gast/we41-2/sprache', { sprache: 'de' });
  assert.equal((await hole('/api/gast/we41-2')).sprache, 'de');
});

test('Server: Notfall, Check-out und kaputte Eingaben', async () => {
  await gut('/api/gast/we41-2/panik', { art: 'wasser' });
  let s = await hole('/api/stand');
  const alarm = s.alarme.find((a: any) => a.wohnungId === 'we41-2');
  assert.ok(alarm?.licht);
  const t = s.tickets.find((x: any) => x.id === alarm.ticketId);
  assert.deepEqual([t.team, t.dringlichkeit, t.art], ['notdienst', 'kritisch', 'notfall']);
  // Ohne Vonage und ClickHouse: Die SMS ist eine Attrappe ohne Namen des Gastes, gezählt wird aus dem eigenen Stand.
  assert.equal(t.sms.stand, 'attrappe');
  assert.match(t.sms.text, /^NeverTwice T-\d+: NOTFALL, /);
  assert.deepEqual([s.modus.sms, s.modus.clickhouse, s.auswertung.quelle], [false, false, 'lokal']);
  assert.deepEqual([t.haeufigkeit.problem, t.haeufigkeit.faelle], ['Notfall Wasser', 1]);
  let gast = await hole('/api/gast/we41-2');
  assert.equal(gast.schalter.licht.stand, 'blinkt');
  assert.equal(gast.alarm.art, 'wasser');
  await gut('/api/gast/we41-2/panik', { art: 'wasser' }); // zweimal drücken: ein Alarm, ein Ticket
  assert.equal((await hole('/api/stand')).alarme.filter((a: any) => a.wohnungId === 'we41-2').length, 1);
  await abgelehnt(`/api/ticket/${t.id}/team`, { person: 'Mara', team: 'reinigung' });
  await abgelehnt('/api/gast/we41-2/panik', { art: 'langeweile' });
  await abgelehnt('/api/gast/gibt-es-nicht/nachricht', { text: 'Hallo' });
  await abgelehnt('/api/gast/we41-2/nachricht', '{kaputt');
  await abgelehnt('/api/gast/we41-2/nachricht', { text: 'x'.repeat(200_000) });
  assert.equal((await schicke('/api/gibt-es-nicht', {})).status, 404);
  assert.equal((await fetch(`${basis}/../package.json`)).status, 404);
  assert.equal((await fetch(`${basis}/%2e%2e%2fpackage.json`)).status, 404);
  assert.equal((await fetch(`${basis}/api/gast/%E0`)).status, 400);

  // Notfall lösen: Alarm weg, Lampe blinkt nicht mehr.
  await gut(`/api/ticket/${t.id}/uebernehmen`, { person: 'Deniz' });
  await gut(`/api/ticket/${t.id}/loesen`, { person: 'Deniz', art: 'einsatz', schritte: [], gastText: 'Der Haupthahn ist zu, ein Installateur kommt.' });
  s = await hole('/api/stand');
  assert.equal(s.alarme.filter((a: any) => a.wohnungId === 'we41-2').length, 0);
  assert.notEqual((await hole('/api/gast/we41-2')).schalter.licht.stand, 'blinkt');
  assert.equal(s.vorschlaege.filter((v: any) => v.ticketId === t.id).length, 0, 'aus einem Notfall wird nie eine Regel');

  // Check-out: alles aus, danach ist die Wohnung für diesen Gast zu.
  await gut('/api/gast/ka12-3/schalten', { aktion: 'an' });
  gast = await hole('/api/gast/ka12-3');
  assert.equal(gast.schalter.licht.stand, 'an');
  await gut('/api/ereignis/checkout', { buchungId: gast.buchung.id });
  const danach = await fetch(`${basis}/api/gast/ka12-3?demo=1`);
  const sicht = (await danach.json()) as any;
  assert.ok(danach.status === 409 || sicht.schalter?.licht.stand === 'aus', JSON.stringify(sicht).slice(0, 200));
  // Zweimal auschecken ändert nichts mehr: keine zweite Reinigung, keine neue Version.
  const einmal = await hole('/api/stand');
  await gut('/api/ereignis/checkout', { buchungId: gast.buchung.id });
  const zweimal = await hole('/api/stand');
  assert.deepEqual([zweimal.version, zweimal.tickets], [einmal.version, einmal.tickets]);
  assert.equal(einmal.tickets.filter((x: any) => x.art === 'reinigung' && x.status !== 'geloest').length, 1);

  // Was der Server gespeichert hat, lässt sich lesen.
  assert.ok(JSON.parse(readFileSync(datei, 'utf8')));
});

// Team-Ansicht: pro Wohnung, wer wirklich da ist (gastDa, status, kommt), und Fälle im Playbook mit ihrer Buchung.
// Die Uhr des Servers läuft echt, deshalb nur, was an jedem Tag gilt; den genauen Ablauf prüft test/belegung.test.ts.
test('Server: Belegung der Wohnungen und buchungId an den Fällen im Playbook', async () => {
  const wohnung = async () => (await hole('/api/stand')).wohnungen.find((w: any) => w.id === 'ka12-7');
  let w = await wohnung();
  assert.equal(w.status === 'belegt', !!w.gastDa, JSON.stringify(w));
  if (w.gastDa) {
    const weg = w.gastDa.buchungId;
    await gut('/api/ereignis/checkout', { buchungId: weg });
    w = await wohnung();
    assert.notEqual(w.status, 'belegt');
    assert.equal(w.gastDa, null);
    assert.ok(!w.kommt || w.kommt.buchungId !== weg);
  }
  const p = await hole('/api/playbook');
  const s = await hole('/api/stand');
  assert.ok(p.faelle.length);
  for (const f of p.faelle) assert.ok(s.wohnungen.some((x: any) => x.id === f.wohnungId) && typeof f.buchungId === 'string' && f.buchungId, JSON.stringify(f));
  for (const f of s.faelle) assert.ok(f.buchungId && f.wohnungId, 'teamStand.faelle tragen buchungId schon über ...f');
});

// Von außen braucht es den Schlüssel (test/zugang.test.ts prüft das Schloss); hier geht es nur um die Bremse, also mit Team-Keks.
const GEHEIMNIS = 'test-geheimnis';
const aussen = (ip: string) => ({ 'cf-connecting-ip': ip, cookie: `nt_team=${token(GEHEIMNIS, 'team')}` });
// Bremse gegen Skripte: Über den Tunnel trägt jede Anfrage cf-connecting-ip. Am Mac ohne diesen Header bremst nichts.
test('Server: die 4. Panik in 10 Minuten bekommt 429, andere Wohnungen und der Mac selbst nicht', async () => {
  const panik = (wohnung: string, ip?: string) => fetch(`${basis}/api/gast/${wohnung}/panik`, { method: 'POST', headers: ip ? aussen(ip) : {}, body: JSON.stringify({ art: 'wasser' }) });
  for (let i = 0; i < 3; i++) assert.notEqual((await panik('ka12-3', '203.0.113.7')).status, 429);
  const vierte = await panik('ka12-3', '203.0.113.7');
  assert.equal(vierte.status, 429);
  assert.match((await vierte.json()).fehler, /112/);
  assert.ok(Number(vierte.headers.get('retry-after')) > 500);
  assert.notEqual((await panik('we41-2', '203.0.113.7')).status, 429, 'andere Wohnung unberührt');
  assert.notEqual((await panik('ka12-3')).status, 429, 'am Mac ohne Cloudflare keine Bremse');
  const demo = await fetch(`${basis}/api/gast/ka12-3/panik?demo=1`, { method: 'POST', headers: aussen('203.0.113.7'), body: JSON.stringify({ art: 'wasser' }) });
  assert.equal(demo.status, 429, 'auch im Demo-Modus: Er schreibt in den Stand, den das Team sieht');

  // Dauerverbindungen: höchstens 20 je Absender.
  const halt = new AbortController();
  const strom = () => fetch(`${basis}/api/strom`, { headers: aussen('203.0.113.8'), signal: halt.signal });
  const offen = await Promise.all(Array.from({ length: 20 }, strom));
  assert.ok(offen.every((r) => r.status === 200));
  const zuViel = await strom();
  assert.equal(zuViel.status, 429);
  assert.equal((await fetch(`${basis}/api/strom`, { headers: aussen('203.0.113.9'), signal: halt.signal })).status, 200);
  halt.abort();
  await gut('/api/zuruecksetzen', {});
});

// Angriff: Drei kaputte Panik-Meldungen eines Fremden dürfen den Knopf für den echten Gast nicht sperren.
test('Server: kaputte Panik-Meldungen eines Absenders sperren den Notfall-Knopf nicht für andere', async () => {
  const panik = (ip: string, art: string) => fetch(`${basis}/api/gast/ka12-3/panik`, { method: 'POST', headers: aussen(ip), body: JSON.stringify({ art }) });
  for (let i = 0; i < 3; i++) assert.equal((await panik('203.0.113.70', 'quatsch')).status, 409);
  assert.equal((await panik('203.0.113.70', 'feuer')).status, 429, 'der Angreifer sperrt nur sich selbst');
  assert.equal((await panik('198.51.100.90', 'feuer')).status, 200, 'der echte Gast kommt durch');
  assert.ok((await hole('/api/stand')).tickets.some((t: any) => t.art === 'notfall'), 'und das Team sieht den Notfall');
  await gut('/api/zuruecksetzen', {});
});

// Angriff: Handbuch (Tavily) und Terminal (Gemini) kosten je Aufruf. Über den Tunnel höchstens 10 pro Minute je Absender.
test('Server: Handbuch und Terminal sind über den Tunnel je Absender gebremst', async () => {
  const handbuch = (ip: string) => fetch(`${basis}/api/handbuch?ticket=T-41`, { headers: aussen(ip) });
  for (let i = 0; i < 10; i++) assert.notEqual((await handbuch('203.0.113.71')).status, 429);
  assert.equal((await handbuch('203.0.113.71')).status, 429);
  assert.notEqual((await handbuch('203.0.113.72')).status, 429, 'ein anderer Absender nicht');
  const terminal = () => fetch(`${basis}/api/terminal?demo=1`, { method: 'POST', headers: aussen('203.0.113.73'), body: JSON.stringify({ person: 'Mara', text: 'hilfe' }) });
  for (let i = 0; i < 10; i++) assert.notEqual((await terminal()).status, 429);
  assert.equal((await terminal()).status, 429);
  await gut('/api/zuruecksetzen', {});
});

// Angriff: fremde HTTP-Methoden und die Meldestelle für Lücken.
test('Server: nur GET, HEAD und POST; security.txt ist von außen ohne Schlüssel lesbar', async () => {
  for (const method of ['PUT', 'DELETE', 'PATCH', 'OPTIONS']) {
    const r = await fetch(`${basis}/api/stand`, { method, headers: { 'cf-connecting-ip': '203.0.113.80' } });
    assert.equal(r.status, 405, method);
    assert.equal(r.headers.get('allow'), 'GET, HEAD, POST');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff', 'auch die Absage trägt die Sicherheits-Header');
  }
  const txt = await fetch(`${basis}/.well-known/security.txt`, { headers: { 'cf-connecting-ip': '203.0.113.81' } });
  assert.equal(txt.status, 200);
  const inhalt = await txt.text();
  assert.match(inhalt, /^Contact: https:\/\//m);
  assert.ok(new Date(/^Expires: (.+)$/m.exec(inhalt)![1]) > new Date(), 'Expires liegt in der Zukunft');
  assert.equal((await fetch(`${basis}/team`, { headers: { 'cf-connecting-ip': '203.0.113.81' } })).status, 403, 'das Schloss gilt weiter');
});

// Angriff auf den Mac selbst: Eine fremde Webseite im Browser des Teams (CSRF) oder ein umgebogener Name (DNS-Rebinding) bekommt keine Team-Rechte.
test('Server: am Mac nur mit lokalem Host und nicht von fremden Seiten', async () => {
  const stand = (headers: Record<string, string>) => fetch(`${basis}/api/stand?demo=1`, { headers });
  assert.equal((await stand({})).status, 200, 'am Mac wie bisher');
  // fetch setzt den Host selbst, deshalb hier node:http.
  const mitHost = (host: string) => new Promise<number>((ok, nein) => request(`${basis}/api/stand?demo=1`, { headers: { host } }, (r) => { r.resume(); ok(r.statusCode!); }).on('error', nein).end());
  assert.equal(await mitHost('localhost:4300'), 200);
  assert.equal(await mitHost('[::1]:4300'), 200);
  assert.equal(await mitHost('boese.example:4300'), 403, 'DNS-Rebinding');
  assert.equal(await mitHost('localhost.boese.example'), 403);
  const zurueck = await fetch(`${basis}/api/zuruecksetzen?demo=1`, { method: 'POST', headers: { 'sec-fetch-site': 'cross-site', 'content-type': 'text/plain' }, body: '{}' });
  assert.equal(zurueck.status, 403, 'CSRF von einer fremden Seite');
  assert.equal((await fetch(`${basis}/w/ka12-3`, { method: 'HEAD' })).status, 200, 'HEAD wie GET');
});
