import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ladeStammdaten } from '../src/adapter/arbio.ts';
import { clickhouse } from '../src/adapter/clickhouse.ts';
import { gemini } from '../src/adapter/gemini.ts';
import { ATTRAPPE_GEHOERT, gradium } from '../src/adapter/gradium.ts';
import { shelly } from '../src/adapter/shelly.ts';
import { tavily } from '../src/adapter/tavily.ts';
import { vonage } from '../src/adapter/vonage.ts';
import { ereignisse, zaehle } from '../src/kern/auswertung.ts';
import type { Wohnung } from '../src/kern/typen.ts';
import { neuerZustand } from '../src/kern/zustand.ts';

type Aufruf = { url: string; init: any };
const antwort = (body: unknown, ok = true, status = 200) => ({ ok, status, json: async () => body }) as unknown as Response;
function attrappe(r: (url: string) => Response | Promise<Response>) {
  const aufrufe: Aufruf[] = [];
  const f = (async (url: string, init: any) => {
    aufrufe.push({ url: String(url), init });
    return r(String(url));
  }) as unknown as typeof fetch;
  return { f, aufrufe };
}
const geminiAntwort = (obj: unknown) => antwort({ candidates: [{ content: { parts: [{ text: typeof obj === 'string' ? obj : JSON.stringify(obj) }] } }] });

// ---------- Gemini ----------

test('Gemini: richtige URL, Key nur im Header, Antwort wird zu Merkmalen', async () => {
  const { f, aufrufe } = attrappe(() => geminiAntwort({ klasse: 'geraet', geraet: 'spuelmaschine', fehlercode: 'E24', marke: '', symptome: ['blinkt'], notfall: 'kein' }));
  const g = gemini({ key: 'GEHEIM', modell: 'test-modell', fetch: f });
  const r = await g.erkenne('Der Abwasch-Automat blinkt, E24');
  assert.deepEqual(r, { merkmale: { klasse: 'geraet', geraet: 'spuelmaschine', fehlercode: 'E24', symptome: ['blinkt'] } });
  assert.equal(aufrufe[0].url, 'https://generativelanguage.googleapis.com/v1beta/models/test-modell:generateContent');
  assert.equal(aufrufe[0].init.headers['x-goog-api-key'], 'GEHEIM');
  assert.ok(!aufrufe[0].url.includes('GEHEIM'));
  const body = JSON.parse(aufrufe[0].init.body);
  assert.equal(body.generationConfig.temperature, 0);
  assert.equal(body.generationConfig.maxOutputTokens, 4096, 'Antwortlänge gedeckelt');
  assert.equal(body.generationConfig.responseMimeType, 'application/json');
  assert.ok(body.generationConfig.responseSchema.properties.geraet.enum.includes('spuelmaschine'));
});

test('Gemini: echter Notfall kommt durch, "kein" wird weggelassen', async () => {
  const gas = gemini({ key: 'k', fetch: attrappe(() => geminiAntwort({ symptome: ['riecht'], notfall: 'gas' })).f });
  assert.deepEqual(await gas.erkenne('Gasgeruch'), { merkmale: { symptome: ['riecht'] }, notfall: 'gas' });
  const kein = gemini({ key: 'k', fetch: attrappe(() => geminiAntwort({ notfall: 'kein' })).f });
  assert.equal(((await kein.erkenne('jetzt tropft es')) as any).notfall, undefined);
});

test('Gemini: HTTP 500, Timeout, kaputtes JSON, leere Antwort -> null', async () => {
  const fall = async (f: typeof fetch) => gemini({ key: 'k', fetch: f, timeoutMs: 50 });
  assert.equal(await (await fall(attrappe(() => antwort({}, false, 500)).f)).erkenne('x'), null);
  assert.equal(await (await fall(attrappe(() => { throw new Error('Netz weg'); }).f)).erkenne('x'), null);
  assert.equal(await (await fall(attrappe(() => geminiAntwort('{kaputt')).f)).erkenne('x'), null);
  assert.equal(await (await fall(attrappe(() => antwort({ candidates: [] })).f)).erkenne('x'), null);
  const haengt = ((_u: string, i: any) => new Promise((_, no) => i.signal.addEventListener('abort', () => no(new Error('Zeit'))))) as unknown as typeof fetch;
  assert.equal(await (await fall(haengt)).erkenne('x'), null);
});

test('Gemini: verallgemeinere liefert Schritte und Text, bei Fehler null', async () => {
  const ein = { fallText: 'Spülmaschine in Wohnung 3', schritte: ['a', 'b'], gastText: 'Hallo Lena' };
  const gut = gemini({ key: 'k', fetch: attrappe(() => geminiAntwort({ schritte: ['A', 'B'], gastText: 'Das Sieb ist zu.' })).f });
  assert.deepEqual(await gut.verallgemeinere(ein), { schritte: ['A', 'B'], gastText: 'Das Sieb ist zu.' });
  const schief = gemini({ key: 'k', fetch: attrappe(() => geminiAntwort({ schritte: 'nein' })).f });
  assert.equal(await schief.verallgemeinere(ein), null);
  const kaputt = gemini({ key: 'k', fetch: attrappe(() => antwort({}, false, 503)).f });
  assert.equal(await kaputt.verallgemeinere(ein), null);
});

test('Gemini: Sprache und deutsche Fassung kommen nur bei fremder Sprache mit', async () => {
  const en = gemini({ key: 'k', fetch: attrappe(() => geminiAntwort({ geraet: 'spuelmaschine', notfall: 'kein', sprache: 'EN', deutsch: ' Die Spülmaschine blinkt ', englisch: 'Unsinn' })).f });
  assert.deepEqual(await en.erkenne('The dishwasher is flashing'), { merkmale: { geraet: 'spuelmaschine' }, sprache: 'en', deutsch: 'Die Spülmaschine blinkt' });
  const de = gemini({ key: 'k', fetch: attrappe(() => geminiAntwort({ sprache: 'de', deutsch: 'Unsinn', englisch: ' The heating is off ' })).f });
  assert.deepEqual(await de.erkenne('Die Heizung ist aus'), { merkmale: {}, sprache: 'de', englisch: 'The heating is off' });
  const pl = gemini({ key: 'k', fetch: attrappe(() => geminiAntwort({ sprache: 'pl', deutsch: 'Kein WLAN', englisch: 'No wifi' })).f });
  assert.deepEqual(await pl.erkenne('Nie ma wifi'), { merkmale: {}, sprache: 'pl', deutsch: 'Kein WLAN', englisch: 'No wifi' });
  const quatsch = gemini({ key: 'k', fetch: attrappe(() => geminiAntwort({ sprache: 'Deutsch (Hochdeutsch)', deutsch: 7 })).f });
  assert.deepEqual(await quatsch.erkenne('Hallo'), { merkmale: {} });
});

test('Gemini: Foto geht als Bild hinein, heraus kommt dasselbe Formular wie beim Text', async () => {
  const { f, aufrufe } = attrappe(() => geminiAntwort({ klasse: 'geraet', geraet: 'spuelmaschine', fehlercode: 'E24', marke: 'Bosch', symptome: ['blinkt'], notfall: 'kein' }));
  const g = gemini({ key: 'GEHEIM', modell: 'm', fetch: f });
  assert.deepEqual(await g.leseFoto({ daten: 'QUJD', typ: 'image/jpeg' }), { merkmale: { klasse: 'geraet', geraet: 'spuelmaschine', fehlercode: 'E24', marke: 'Bosch', symptome: ['blinkt'] } });
  const body = JSON.parse(aufrufe[0].init.body);
  assert.deepEqual(body.contents[0].parts[0], { inlineData: { mimeType: 'image/jpeg', data: 'QUJD' } });
  assert.equal(body.generationConfig.responseSchema.properties.deutsch, undefined, 'ein Foto hat keine Sprache');
  assert.equal(body.generationConfig.responseSchema.properties.englisch, undefined);
  assert.ok(!aufrufe[0].url.includes('GEHEIM'));
  assert.equal(await g.leseFoto({ daten: '', typ: 'image/jpeg' }), null);
  assert.equal(aufrufe.length, 1, 'ohne Bild keine Anfrage');
  assert.equal(await gemini({ key: 'k', fetch: attrappe(() => antwort({}, false, 500)).f }).leseFoto({ daten: 'QUJD', typ: 'image/png' }), null);
  // Der Code kommt aus der abgeschriebenen Anzeige, fest umgeformt: „E:24“ wird „E24“, auch wenn das Modell das Feld fehlercode leer lässt.
  const anzeige = (j: object) => gemini({ key: 'k', fetch: attrappe(() => geminiAntwort(j)).f }).leseFoto({ daten: 'QUJD', typ: 'image/png' });
  assert.deepEqual(await anzeige({ anzeige: 'E:24', geraet: 'spuelmaschine' }), { merkmale: { geraet: 'spuelmaschine', fehlercode: 'E24' } });
  assert.deepEqual(await anzeige({ anzeige: 'f 28', fehlercode: 'F:28', geraet: 'therme' }), { merkmale: { geraet: 'therme', fehlercode: 'F28' } });
  assert.deepEqual(await anzeige({ anzeige: '18:45', geraet: 'backofen' }), { merkmale: { geraet: 'backofen' } }, 'eine Uhrzeit ist kein Fehlercode');
});

test('Gemini: Übersetzung nur, wenn Zahl und Reihenfolge stimmen', async () => {
  const gut = gemini({ key: 'k', fetch: attrappe(() => geminiAntwort({ texte: ['One', 'Two'] })).f });
  assert.deepEqual(await gut.uebersetze({ sprache: 'en', texte: ['Eins', 'Zwei'] }), ['One', 'Two']);
  const { f, aufrufe } = attrappe(() => geminiAntwort({ texte: ['One'] }));
  assert.equal(await gemini({ key: 'k', fetch: f }).uebersetze({ sprache: 'en', texte: ['Eins', 'Zwei'] }), null);
  assert.deepEqual(JSON.parse(JSON.parse(aufrufe[0].init.body).contents[0].parts[0].text), { zielsprache: 'en', texte: ['Eins', 'Zwei'] });
  assert.equal(await gemini({ key: 'k', fetch: attrappe(() => geminiAntwort({ texte: ['One', ''] })).f }).uebersetze({ sprache: 'en', texte: ['a', 'b'] }), null);
  assert.deepEqual(await gut.uebersetze({ sprache: 'en', texte: [] }), []);
});

test('Gemini: Anweisung wird ein Formular, das Schema kennt keinen Notdienst', async () => {
  const { f, aufrufe } = attrappe(() => geminiAntwort({ klasse: 'geraet', geraet: 'kuehlschrank', symptome: ['bleibt_warm'], schritte: ['Regler auf 4 drehen.', '', 7], gastText: 'Stell den Regler höher.', team: 'technik' }));
  const r = await gemini({ key: 'k', fetch: f }).leseAnweisung('Wenn der Kühlschrank nicht kühlt, Regler hochdrehen');
  assert.deepEqual(r, { merkmale: { klasse: 'geraet', geraet: 'kuehlschrank', symptome: ['bleibt_warm'] }, schritte: ['Regler auf 4 drehen.'], gastText: 'Stell den Regler höher.', team: 'technik' });
  assert.deepEqual(JSON.parse(aufrufe[0].init.body).generationConfig.responseSchema.properties.team.enum, ['gaesteservice', 'technik', 'reinigung', 'vor_ort']);
  assert.equal(await gemini({ key: 'k', fetch: attrappe(() => { throw new Error('weg'); }).f }).leseAnweisung('x'), null);
});

// ---------- Gradium ----------

test('Gradium ohne Key: Attrappe, kein Aufruf nach draußen', async () => {
  const { f, aufrufe } = attrappe(() => antwort({}));
  const g = gradium({ fetch: f });
  assert.equal(g.echt, false);
  assert.equal(await g.sprich('Hallo', 'de'), null);
  assert.equal(await g.zugang('de'), null);
  assert.equal(await g.hoere(new Uint8Array([1, 2, 3]), 'audio/wav'), ATTRAPPE_GEHOERT);
  assert.equal(aufrufe.length, 0);
});

test('Gradium mit Key: Sprechen und Hören rufen die dokumentierten Adressen, Key nur im Header', async () => {
  const wav = new Uint8Array(100).fill(7);
  const tts = attrappe(() => new Response(wav));
  const g = gradium({ key: 'GEHEIM', fetch: tts.f });
  const r = await g.sprich('Guten Tag', 'de');
  assert.equal(r?.typ, 'audio/pcm;rate=24000');
  assert.equal((await new Response(r!.strom).arrayBuffer()).byteLength, 100, 'der Ton kommt als Strom durch');
  assert.equal(tts.aufrufe[0].url, 'https://api.gradium.ai/api/speech/tts');
  assert.equal(tts.aufrufe[0].init.headers['x-api-key'], 'GEHEIM');
  assert.deepEqual(JSON.parse(tts.aufrufe[0].init.body), { text: 'Guten Tag', voice_id: 'ZOiGbnYdgKSBM_rH', output_format: 'pcm_24000', only_audio: true });

  // Live-Diktat: Der Browser bekommt nur einen Einmal-Schlüssel, nie den Key
  const tok = attrappe(() => antwort({ token: 'EINMAL', expires_at: 'x' }));
  assert.deepEqual(await gradium({ key: 'GEHEIM', fetch: tok.f }).zugang('de'), { token: 'EINMAL', sprache: 'de' });
  assert.deepEqual(await gradium({ key: 'GEHEIM', fetch: tok.f }).zugang('tr'), { token: 'EINMAL', sprache: 'any' });
  assert.equal(tok.aufrufe[0].url, 'https://api.gradium.ai/api/api-keys/token');
  assert.equal(tok.aufrufe[0].init.headers['x-api-key'], 'GEHEIM');
  assert.equal(await gradium({ key: 'k', fetch: attrappe(() => antwort({}, false, 401)).f }).zugang('de'), null);

  const zeilen = '{"type":"text","text":"Die Spülmaschine"}\n{"type":"text","text":"blinkt"}\n{"type":"end_text"}\n';
  const asr = attrappe(() => ({ ok: true, text: async () => zeilen }) as unknown as Response);
  assert.equal(await gradium({ key: 'GEHEIM', fetch: asr.f }).hoere(wav, 'audio/wav', 'de'), 'Die Spülmaschine blinkt');
  const url = new URL(asr.aufrufe[0].url);
  assert.deepEqual([url.origin + url.pathname, url.searchParams.get('json_config'), url.searchParams.get('input_format')], ['https://api.gradium.ai/api/speech/asr', '{"language":"de"}', 'wav']);
  assert.ok(!asr.aufrufe[0].url.includes('GEHEIM'));

  // Fehler aller Art: null, nie eine Ausnahme
  assert.equal(await gradium({ key: 'k', fetch: attrappe(() => antwort({}, false, 401)).f }).sprich('x'), null);
  assert.equal(await gradium({ key: 'k', fetch: attrappe(() => { throw new Error('weg'); }).f }).hoere(wav, 'audio/wav'), null);
  assert.equal(await gradium({ key: 'k', fetch: attrappe(() => ({ ok: true, text: async () => '{"type":"error","message":"x"}' }) as unknown as Response).f }).hoere(wav, 'audio/wav'), null);
  assert.equal(await gradium({ key: 'k', fetch: asr.f }).hoere(wav, 'audio/webm'), null, 'nur Formate, die Gradium annimmt');
});

// ---------- Shelly ----------

const wohnung = (steckdosen: Wohnung['steckdosen'], id = 'w1'): Wohnung => ({ id, name: 'W', haus: 'H', ort: 'O', geraete: [], steckdosen });

test('Shelly: Attrappe mit Anfangsstand, an/aus und Neustart mit Uhr', async () => {
  let uhr = 1000;
  const s = shelly({ jetzt: () => uhr });
  const w = wohnung([{ geraet: 'licht' }, { geraet: 'router' }]);
  assert.deepEqual(s.stand(w), { licht: { stand: 'aus', echt: false }, router: { stand: 'an', echt: false } });
  assert.equal(await s.schalte(w, 'licht', 'an'), true);
  assert.equal(s.stand(w).licht?.stand, 'an');
  assert.equal(await s.schalte(w, 'router', 'neustart'), true);
  assert.equal(s.stand(w).router?.stand, 'neustart');
  uhr += 7999;
  assert.equal(s.stand(w).router?.stand, 'neustart');
  uhr += 1;
  assert.equal(s.stand(w).router?.stand, 'an');
  s.zuruecksetzen();
  assert.equal(s.stand(w).licht?.stand, 'aus');
});

test('Shelly: Wohnung ohne Steckdose -> false und nicht im Stand', async () => {
  const s = shelly({ adressen: { licht: '10.0.0.5' }, fetch: attrappe(() => antwort({})).f });
  const w = wohnung([{ geraet: 'router' }]);
  assert.equal(await s.schalte(w, 'licht', 'an'), false);
  assert.deepEqual(Object.keys(s.stand(w)), ['router']);
});

// Pentest 29.11.: Die eine echte Steckdose aus der Umgebung gilt nur für ihre Wohnung, sonst schaltet jeder Gast jeder Wohnung die Lampe.
test('Shelly: globale Adresse nur für die eingetragene Wohnung, andere Wohnungen rufen nichts', async () => {
  const { f, aufrufe } = attrappe(() => antwort({ was_on: false }));
  const s = shelly({ adressen: { licht: '10.0.0.5' }, wohnung: 'w1', fetch: f });
  await s.schalte(wohnung([{ geraet: 'licht' }], 'w2'), 'licht', 'an');
  assert.equal(aufrufe.length, 0);
  await s.schalte(wohnung([{ geraet: 'licht' }], 'w1'), 'licht', 'an');
  assert.equal(aufrufe.length, 1);
});

test('Shelly: echte Adresse ruft die RPC-URL, Fehler lässt den Zustand', async () => {
  const { f, aufrufe } = attrappe(() => antwort({ was_on: false }));
  const s = shelly({ fetch: f });
  const w = wohnung([{ geraet: 'router', adresse: '192.168.1.50' }, { geraet: 'licht', adresse: 'plug.local:8080' }]);
  assert.equal(await s.schalte(w, 'router', 'neustart'), true);
  assert.equal(aufrufe[0].url, 'http://192.168.1.50/rpc/Switch.Set?id=0&on=false&toggle_after=8');
  assert.deepEqual(s.stand(w).router, { stand: 'neustart', echt: true });
  assert.equal(await s.schalte(w, 'licht', 'an'), true);
  assert.equal(aufrufe[1].url, 'http://plug.local:8080/rpc/Switch.Set?id=0&on=true');

  const kaputt = shelly({ fetch: attrappe(() => antwort({}, false, 500)).f });
  assert.equal(await kaputt.schalte(w, 'licht', 'an'), false);
  assert.equal(kaputt.stand(w).licht?.stand, 'aus');
  const wirft = shelly({ fetch: attrappe(() => { throw new Error('weg'); }).f });
  assert.equal(await wirft.schalte(w, 'licht', 'an'), false);
});

test('Shelly: böse Adresse wird nicht aufgerufen, nurAttrappe auch nicht', async () => {
  const { f, aufrufe } = attrappe(() => antwort({}));
  const s = shelly({ fetch: f });
  const boese = wohnung([{ geraet: 'licht', adresse: 'evil.com/x?y=1' }, { geraet: 'router', adresse: 'a@b.de' }]);
  assert.equal(await s.schalte(boese, 'licht', 'an'), true);
  assert.equal(await s.schalte(boese, 'router', 'aus'), true);
  assert.equal(aufrufe.length, 0);
  assert.equal(s.stand(boese).licht?.echt, false);
  const nur = shelly({ nurAttrappe: true, fetch: f });
  assert.equal(await nur.schalte(wohnung([{ geraet: 'licht', adresse: '10.0.0.1' }]), 'licht', 'an'), true);
  assert.equal(aufrufe.length, 0);
});

test('Shelly: Blinken als Warnsignal, danach bleibt das Licht an', async () => {
  const s = shelly();
  const w = wohnung([{ geraet: 'licht' }, { geraet: 'router' }]);
  s.blinke(w);
  s.blinke(w); // zweimal schadet nicht
  assert.deepEqual([s.stand(w).licht?.stand, s.stand(w).router?.stand], ['blinkt', 'an']);
  s.stoppe(w);
  assert.equal(s.stand(w).licht?.stand, 'an');
  s.blinke(wohnung([{ geraet: 'router' }], 'ohne')); // keine Lampe: nichts zu blinken
  assert.equal(s.stand(wohnung([{ geraet: 'router' }], 'ohne')).licht, undefined);

  // Echte Steckdose: an und aus im Takt, beim Stoppen ein letztes "an".
  const { f, aufrufe } = attrappe(() => antwort({}));
  const echt = shelly({ fetch: f });
  const e = wohnung([{ geraet: 'licht', adresse: '10.0.0.9' }], 'echt');
  echt.blinke(e);
  await new Promise((r) => setTimeout(r, 2150));
  echt.stoppe(e);
  assert.deepEqual(aufrufe.map((a) => a.url.split('on=')[1]), ['true', 'false', 'true']);
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal(aufrufe.length, 3, 'nach dem Stoppen ist Ruhe');
  echt.blinke(e);
  echt.zuruecksetzen();
  assert.equal(echt.stand(e).licht?.stand, 'aus');
});

// ---------- Tavily ----------

test('Tavily: mit Key Header, Body und Kürzung auf 280 Zeichen', async () => {
  const { f, aufrufe } = attrappe(() => antwort({ results: [{ title: 'T', url: 'https://x.de', content: 'a'.repeat(500) }] }));
  const r = await tavily({ key: 'KEY', fetch: f }).suche('Bosch E24');
  assert.equal(r.quelle, 'tavily');
  assert.equal(r.treffer[0].auszug.length, 280);
  assert.equal(aufrufe[0].url, 'https://api.tavily.com/search');
  assert.equal(aufrufe[0].init.headers.authorization, 'Bearer KEY');
  assert.deepEqual(JSON.parse(aufrufe[0].init.body), { query: 'Bosch E24', max_results: 3, search_depth: 'basic' });
});

test('Tavily: ohne Key oder bei Fehler Demo ohne erfundene Links', async () => {
  const ohne = await tavily().suche('Was bedeutet F.28 bei Vaillant?');
  assert.equal(ohne.quelle, 'demo');
  assert.equal(ohne.treffer[0].url, '');
  assert.match(ohne.treffer[0].auszug, /Entstörtaste/);
  assert.deepEqual((await tavily().suche('Wlan Passwort')).treffer, []);
  assert.match((await tavily().suche('Therme bleibt kalt kein warmes Wasser beheben Anleitung')).treffer[0].titel, /Zentralheizung/);
  const roh = await tavily({ key: 'k', fetch: attrappe(() => antwort({ results: [{ title: 'T', url: 'https://x.de/a', content: '### Schnell-Check\n\n1. **Heizkörper** warm?' }] })).f }).suche('x');
  assert.equal(roh.treffer[0].auszug, 'Schnell-Check 1. Heizkörper warm?');
  const kaputt = await tavily({ key: 'k', fetch: attrappe(() => antwort({}, false, 401)).f }).suche('f28');
  assert.equal(kaputt.quelle, 'demo');
  const wirft = await tavily({ key: 'k', fetch: attrappe(() => { throw new Error('x'); }).f }).suche('f28');
  assert.equal(wirft.quelle, 'demo');
});

// ---------- ClickHouse und Vonage: vierter Partner, beide mit Rückfall ----------

test('ClickHouse: ohne Zugang geht nichts raus, und der Server zählt selbst', async () => {
  const netz = attrappe(() => new Response('', { status: 200 }));
  const c = clickhouse({ fetch: netz.f });
  assert.equal(c.echt, false);
  assert.equal(clickhouse({ url: 'https://<dienst>.clickhouse.cloud', passwort: 'x' }).echt, false); // ein stehen gebliebener Platzhalter hält den Start nicht auf
  assert.equal(await c.neu([]), false);
  assert.equal(await c.schreibe([]), false);
  assert.equal(await c.haeufig(), null);
  assert.equal(netz.aufrufe.length, 0);
});

test('ClickHouse: legt neu an, schreibt Zeilen und liest die Zählung; der Zugang steht nur im Header', async () => {
  const z = neuerZustand(ladeStammdaten(), new Date('2026-11-28T10:00:00Z'));
  const zeilen = ereignisse(z);
  const erwartet = zaehle(zeilen);
  assert.ok(erwartet.length > 0 && erwartet[0].faelle >= erwartet.at(-1)!.faelle);
  const netz = attrappe((url) => {
    const sql = new URL(url).searchParams.get('query')!;
    if (!sql.startsWith('SELECT')) return new Response('');
    // ClickHouse schreibt 64-Bit-Zahlen als Text
    return Response.json({ data: erwartet.map((h) => ({ signatur: h.signatur, problem: h.problem, faelle: String(h.faelle), wohnungen: String(h.wohnungen), ohne_mensch: String(h.ohneMensch), dauer_ms: h.dauerMin == null ? null : h.dauerMin * 60000, zuletzt: String(Date.parse(h.zuletzt)) })) });
  });
  const c = clickhouse({ url: 'beispiel.eu-central-1.aws.clickhouse.cloud', user: 'default', passwort: 'geheim-xyz', fetch: netz.f });
  assert.equal(await c.neu(zeilen), true);
  assert.deepEqual(await c.haeufig(), erwartet);
  const sql = netz.aufrufe.map((a) => new URL(a.url).searchParams.get('query')!.split(' ').slice(0, 2).join(' '));
  assert.deepEqual(sql, ['DROP TABLE', 'CREATE TABLE', 'INSERT INTO', 'SELECT signatur,']);
  for (const a of netz.aufrufe) {
    assert.ok(a.url.startsWith('https://beispiel.eu-central-1.aws.clickhouse.cloud:8443/?'));
    assert.ok(!a.url.includes('geheim-xyz'));
    assert.equal(new Headers(a.init.headers).get('x-clickhouse-key'), 'geheim-xyz');
  }
  const geschrieben = String(netz.aufrufe[2].init.body).split('\n').map((x) => JSON.parse(x));
  assert.equal(geschrieben.length, zeilen.length);
  assert.deepEqual(geschrieben.map((x) => x.nr), zeilen.map((_, i) => i + 1));
});

test('ClickHouse: Fehler und kaputte Antworten werden zu false und null', async () => {
  const zeile = ereignisse(neuerZustand(ladeStammdaten(), new Date('2026-11-28T10:00:00Z')))[0];
  const kaputt = clickhouse({ url: 'http://localhost:8123', passwort: 'x', fetch: attrappe(() => new Response('Code: 516', { status: 403 })).f });
  assert.equal(await kaputt.neu([zeile]), false);
  assert.equal(await kaputt.schreibe([zeile]), false);
  assert.equal(await kaputt.haeufig(), null);
  const weg = clickhouse({ url: 'http://localhost:8123', passwort: 'x', fetch: (async () => { throw new Error('kein Netz'); }) as typeof fetch });
  assert.equal(await weg.schreibe([zeile]), false);
  const unsinn = clickhouse({ url: 'http://localhost:8123', passwort: 'x', fetch: attrappe(() => new Response('<html>')).f });
  assert.equal(await unsinn.haeufig(), null);
});

test('Zählung: jeder Fall einmal, Notfälle nach Art, Unklares gar nicht', () => {
  const basis = { um: '2026-11-28T10:00:00.000Z', geschlossen: '', art: 'fall' as const, problem: 'Therme, Fehler F28', haus: 'A', status: 'geschlossen', ergebnis: '', regel: '', team: '' };
  const h = zaehle([
    { ...basis, id: 'F-1', signatur: 'geraet|therme|F28', wohnung: 'Loft 31', ergebnis: 'ohne_mensch', geschlossen: '2026-11-28T10:10:00.000Z' },
    { ...basis, id: 'F-2', signatur: 'geraet|therme|F28', wohnung: 'Loft 31', um: '2026-11-28T11:00:00.000Z' },
    { ...basis, id: 'F-3', signatur: 'geraet|therme|F28', wohnung: 'Hof 2', geschlossen: '2026-11-28T10:50:00.000Z' },
    { ...basis, id: 'F-4', signatur: 'notfall|wasser', wohnung: 'Hof 2', problem: 'Notfall Wasser' },
    { ...basis, id: 'F-5', signatur: 'unbekannt||', wohnung: 'Hof 2' },
    { ...basis, id: 'T-1', art: 'ticket', signatur: 'geraet|therme|F28', wohnung: '' },
  ]);
  assert.deepEqual(h, [
    { signatur: 'geraet|therme|F28', problem: 'Therme, Fehler F28', faelle: 3, wohnungen: 2, ohneMensch: 1, dauerMin: 30, zuletzt: '2026-11-28T11:00:00.000Z' },
    { signatur: 'notfall|wasser', problem: 'Notfall Wasser', faelle: 1, wohnungen: 1, ohneMensch: 0, dauerMin: null, zuletzt: '2026-11-28T10:00:00.000Z' },
  ]);
});

test('Vonage: ohne Zugang oder ohne Zielnummer wird nichts gesendet', async () => {
  const netz = attrappe(() => Response.json({ messages: [{ status: '0' }] }));
  for (const o of [{}, { key: 'k', secret: 's' }, { key: 'k', secret: 's', an: '+' }]) {
    const v = vonage({ ...o, fetch: netz.f });
    assert.equal(v.echt, false);
    assert.equal((await v.sms('Test')).ok, false);
  }
  assert.equal(netz.aufrufe.length, 0);
});

test('Vonage: sendet an die Nummer ohne Plus und liest Annahme und Absage', async () => {
  const netz = attrappe(() => Response.json({ messages: [{ status: '0' }] }));
  const v = vonage({ key: 'k', secret: 's', an: '+49 151 0000000', fetch: netz.f });
  assert.deepEqual(await v.sms('NeverTwice T-41: NOTFALL'), { ok: true });
  assert.equal(netz.aufrufe[0].url, 'https://rest.nexmo.com/sms/json');
  assert.deepEqual(JSON.parse(String(netz.aufrufe[0].init.body)), { api_key: 'k', api_secret: 's', to: '491510000000', from: 'NeverTwice', text: 'NeverTwice T-41: NOTFALL' });
  const nein = vonage({ key: 'k', secret: 's', an: '49151', fetch: attrappe(() => Response.json({ messages: [{ status: '29', 'error-text': 'Non-Whitelisted Destination' }] })).f });
  assert.deepEqual(await nein.sms('x'), { ok: false, grund: 'Non-Whitelisted Destination' });
  const weg = vonage({ key: 'k', secret: 's', an: '49151', fetch: (async () => { throw new Error('kein Netz'); }) as typeof fetch });
  assert.deepEqual(await weg.sms('x'), { ok: false, grund: 'Vonage ist nicht erreichbar' });
});

// ---------- Kostendeckel ----------

// Angriff: Ein Skript schreibt Gast-Nachrichten in viele Wohnungen, bis keine SMS mehr rausgeht, auch nicht die für einen Notfall.
test('Kostendeckel: Notfall-SMS haben einen eigenen Topf, Gast-SMS zusätzlich eine Grenze je Wohnung', async () => {
  const sms = attrappe(() => antwort({ messages: [{ status: '0' }] }));
  const v = vonage({ key: 'k', secret: 's', an: '+49 170 1', fetch: sms.f, notfallProStunde: 1 });
  for (let i = 0; i < 5; i++) assert.equal((await v.sms('WLAN', { wohnung: 'ka12-3' })).ok, true);
  assert.deepEqual(await v.sms('WLAN', { wohnung: 'ka12-3' }), { ok: false, grund: 'Stundengrenze für SMS dieser Wohnung erreicht' });
  assert.equal((await v.sms('WLAN', { wohnung: 'we41-2' })).ok, true, 'andere Wohnung unberührt');
  for (let i = 0; i < 30; i++) await v.sms('WLAN', { wohnung: `w${i}` });
  assert.equal((await v.sms('NOTFALL, Gas', { notfall: true, wohnung: 'ka12-3' })).ok, true, 'voller Gast-Topf, der Notfall geht trotzdem raus');
  assert.deepEqual(await v.sms('NOTFALL, Gas', { notfall: true }), { ok: false, grund: 'Stundengrenze für Notfall-SMS erreicht' });
  assert.equal(sms.aufrufe.length, 31);

  const suche = attrappe(() => antwort({ results: [{ title: 'T', url: 'https://x', content: 'c' }] }));
  const h = tavily({ key: 'k', fetch: suche.f, proStunde: 1 });
  assert.equal((await h.suche('Vaillant F.28')).quelle, 'tavily');
  assert.equal((await h.suche('Vaillant F.28')).quelle, 'demo', 'über dem Deckel die Demo-Treffer wie ohne Key');
  assert.equal(suche.aufrufe.length, 1);
});

// Angriff mit nur einem Wohnungs-Schlüssel: Panik, Entwarnung, Panik … darf den gemeinsamen Notfall-Topf der anderen Wohnungen nicht leeren.
test('Kostendeckel: Notfall-SMS je Wohnung höchstens drei pro Stunde, andere Wohnungen unberührt', async () => {
  const sms = attrappe(() => antwort({ messages: [{ status: '0' }] }));
  const v = vonage({ key: 'k', secret: 's', an: '+49 170 1', fetch: sms.f, notfallProStunde: 20 });
  for (let i = 0; i < 3; i++) assert.equal((await v.sms('NOTFALL', { notfall: true, wohnung: 'lindenhof-loft-31' })).ok, true);
  assert.deepEqual(await v.sms('NOTFALL', { notfall: true, wohnung: 'lindenhof-loft-31' }), { ok: false, grund: 'Stundengrenze für Notfall-SMS dieser Wohnung erreicht' });
  assert.equal((await v.sms('NOTFALL', { notfall: true, wohnung: 'ka12-7' })).ok, true, 'echter Notfall woanders geht raus');
});

test('Kostendeckel: über der Stundengrenze ruft kein Adapter mehr den bezahlten Dienst, sondern verhält sich wie ohne Key', async () => {
  const sms = attrappe(() => antwort({ messages: [{ status: '0' }] }));
  const v = vonage({ key: 'k', secret: 's', an: '+49 170 1', fetch: sms.f, proStunde: 2 });
  assert.deepEqual([(await v.sms('a')).ok, (await v.sms('b')).ok], [true, true]);
  assert.deepEqual(await v.sms('c'), { ok: false, grund: 'Stundengrenze für SMS erreicht' });
  assert.equal(sms.aufrufe.length, 2);
  assert.equal((await v.sms('NOTFALL, Gas', { notfall: true })).ok, true, 'Gast-Tickets leeren den Notfall-Topf nicht');
  assert.equal(sms.aufrufe.length, 3);

  const ki = attrappe(() => geminiAntwort({ geraet: 'spuelmaschine', notfall: 'kein' }));
  const g = gemini({ key: 'k', fetch: ki.f, proStunde: 1 });
  assert.ok(await g.erkenne('Spülmaschine'));
  assert.equal(await g.erkenne('Spülmaschine'), null, 'null: Die Wortlisten übernehmen');
  assert.equal(ki.aufrufe.length, 1);

  const ton = attrappe(() => ({ ok: true, body: new ReadableStream() }) as unknown as Response);
  const s = gradium({ key: 'k', fetch: ton.f, proStunde: 1 });
  assert.ok(await s.sprich('Hallo'));
  assert.equal(await s.sprich('Hallo'), null, 'null: Die Seite spricht mit der Browser-Stimme');
  assert.equal(await s.zugang('de'), null);
  assert.equal(ton.aufrufe.length, 1);
});
