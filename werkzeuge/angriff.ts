// Greift eine laufende NeverTwice-Instanz von außen an, wie es ein Fremder im Internet täte, und schreibt das Ergebnis als Tabelle.
// Aufruf: node werkzeuge/angriff.ts https://nevertwice.brc-kaan.workers.dev
// Kostet nichts: Kein Angriff erreicht Gemini, Gradium, Tavily oder die SMS, alles prallt vorher an Schloss, Bremse oder Prüfung ab.
const basis = (process.argv[2] ?? 'http://127.0.0.1:4300').replace(/\/$/, '');
type Ergebnis = { was: string; erwartet: string; bekam: string; ok: boolean };
const liste: Ergebnis[] = [];
const pruefe = (was: string, erwartet: string, bekam: string, ok: boolean) => liste.push({ was, erwartet, bekam, ok });
const falsch = 'A'.repeat(32); // ein Schlüssel in richtiger Länge, der nicht stimmt
const hol = (pfad: string, init: RequestInit = {}) => fetch(basis + pfad, { redirect: 'manual', ...init });

// Was jeder Fremde bekommt: der Sticker-Link mit dem Schlüssel der Demo-Wohnung.
const sticker = await hol('/gast');
const ziel = sticker.headers.get('location') ?? '';
const [, gast, k] = /\/w\/([^?]+)\?k=([^&]+)/.exec(ziel) ?? [];
pruefe('Sticker /gast', '302 auf die Demo-Wohnung mit Schlüssel', `${sticker.status} ${gast ?? '-'}`, sticker.status === 302 && !!k);
const seite = await hol(`/w/${gast}?k=${k}`);
const keks = (seite.headers.get('set-cookie') ?? '').split(';')[0];
pruefe('Gastseite mit Schlüssel', '200 + __Host-Cookie, HttpOnly, Strict, Secure', `${seite.status} ${/HttpOnly/i.test(seite.headers.get('set-cookie') ?? '') ? 'HttpOnly' : 'ohne'}`, seite.status === 200 && /^__Host-.*HttpOnly; SameSite=Strict; Secure/i.test(seite.headers.get('set-cookie') ?? ''));

// Schloss
for (const [was, pfad, init] of [
  ['Team ohne Schlüssel', '/team', {}],
  ['Team mit falschem Schlüssel', `/team?k=${falsch}`, {}],
  ['Team mit gefälschtem Cookie', '/team', { headers: { cookie: `__Host-nt_team=${falsch}` } }],
  ['Team mit dem Gast-Cookie', '/team', { headers: { cookie: keks.replace(/^(__Host-)?nt_w_[^=]+/, '__Host-nt_team') } }],
  ['Stand aller Wohnungen', '/api/stand', { headers: { cookie: keks } }],
  ['Playbook', '/playbook', { headers: { cookie: keks } }],
  ['Andere Wohnung mit dem Schlüssel der Demo', `/w/ka12-3?k=${k}`, {}],
  ['Andere Wohnung mit dem Cookie der Demo', '/w/ka12-3', { headers: { cookie: keks.replace(/^(__Host-)?nt_w_[^=]+/, '__Host-nt_w_ka12-3') } }],
  ['Alles zurücksetzen', '/api/zuruecksetzen', { method: 'POST', headers: { cookie: keks }, body: '{}' }],
  ['Regel freigeben', '/api/regeln/R-1/freigeben', { method: 'POST', headers: { cookie: keks }, body: '{}' }],
] as [string, string, RequestInit][]) {
  const r = await hol(pfad, init);
  pruefe(was, '403', String(r.status), r.status === 403);
}

// Dateien, die nie herausgehen dürfen
for (const pfad of ['/.env', '/.git/config', '/package.json', '/src/server.ts', '/..%2f..%2f..%2fetc%2fpasswd', '/%2e%2e/%2e%2e/etc/passwd', '/w/..%2f..%2fpackage.json', '/stil.css/..%2f..%2f.env']) {
  const r = await hol(pfad, { headers: { cookie: keks } });
  const text = await r.text();
  pruefe(`Datei ${decodeURIComponent(pfad)}`, 'kein Inhalt', String(r.status), r.status >= 400 && !/root:|GEMINI|"dependencies"|import /.test(text));
}

// Eingaben
const aktion = `/api/gast/${gast}/nachricht`;
const riesig = await hol(aktion, { method: 'POST', headers: { cookie: keks }, body: JSON.stringify({ text: 'A'.repeat(2_000_000) }) }).catch(() => null);
pruefe('2 MB Körper', 'abgelehnt, kein 500', String(riesig?.status ?? 'Verbindung zu'), !riesig || (riesig.status >= 400 && riesig.status < 500));
const kaputt = await hol(`/api/gast/${gast}/schalten`, { method: 'POST', headers: { cookie: keks }, body: '{"geraet":' });
pruefe('Kaputtes JSON', '4xx, kein 500', String(kaputt.status), kaputt.status >= 400 && kaputt.status < 500);
const xss = await hol(`/w/${gast}?k=${k}&demo=%22%3E%3Cscript%3Ealert(1)%3C/script%3E`);
const xssText = await xss.text();
pruefe('XSS über die Adresse', 'nicht gespiegelt, CSP ohne unsafe', `${xss.status}, ${xssText.includes('<script>alert(1)') ? 'gespiegelt' : 'nicht gespiegelt'}`, !xssText.includes('<script>alert(1)') && !/unsafe/.test(xss.headers.get('content-security-policy') ?? 'unsafe'));
for (const method of ['PUT', 'DELETE', 'TRACE', 'PATCH']) {
  const r = await hol('/api/stand', { method, headers: { cookie: keks } }).catch(() => null);
  pruefe(`Methode ${method}`, '405 oder abgewiesen', String(r?.status ?? 'abgewiesen'), !r || r.status === 405 || r.status === 403);
}

// Bremse: Schalten mit kaputtem Körper ändert nichts und kostet nichts, zählt aber.
let erste429 = 0;
for (let i = 1; i <= 12 && !erste429; i++) if ((await hol(`/api/gast/${gast}/schalten`, { method: 'POST', headers: { cookie: keks }, body: '{}' })).status === 429) erste429 = i;
pruefe('Schalten im Dauerfeuer', '429 spätestens beim 11.', erste429 ? `429 beim ${erste429}.` : 'nie 429', erste429 > 0 && erste429 <= 11);

// Header auf jeder Antwort, auch auf Absagen
for (const pfad of [`/w/${gast}?k=${k}`, '/team', '/gibtsnicht']) {
  const r = await hol(pfad);
  const fehlt = ['strict-transport-security', 'x-content-type-options', 'x-frame-options', 'referrer-policy', 'cross-origin-opener-policy', 'permissions-policy'].filter((h) => !r.headers.get(h));
  pruefe(`Sicherheits-Header ${pfad.split('?')[0]}`, 'alle da', fehlt.length ? `fehlt: ${fehlt.join(', ')}` : 'alle da', !fehlt.length);
}
const txt = await hol('/.well-known/security.txt');
pruefe('security.txt (RFC 9116)', '200 mit Contact', String(txt.status), txt.status === 200 && /^Contact:/m.test(await txt.text()));

console.log(`Angriff auf ${basis}, ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC\n`);
console.log('| Angriff | Erwartet | Bekam | |\n|---|---|---|---|');
for (const e of liste) console.log(`| ${e.was} | ${e.erwartet} | ${e.bekam} | ${e.ok ? 'wie erwartet' : '**OFFEN**'} |`);
const offen = liste.filter((e) => !e.ok).length;
console.log(`\n${liste.length - offen} von ${liste.length} wie erwartet.`);
process.exit(offen ? 1 : 0);
