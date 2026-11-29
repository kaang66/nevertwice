// Gegenprüfung Ablauf, Tickets, Notfall (28.11.2026). Jeder Test ist vorher an einem echten Fehler gescheitert.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as A from '../src/kern/ablauf.ts';
import { aktuelleBuchung, belegung, naechsteBuchung } from '../src/kern/hilfen.ts';
import { verstoesse } from '../src/kern/invarianten.ts';
import { alarme } from '../src/kern/notfall.ts';
import { E24, neueWelt } from './hilfe.ts';
import * as L from '../src/kern/lernen.ts';
import * as T from '../src/kern/tickets.ts';
import { kennzahl } from '../src/kern/kennzahl.ts';
import { ereignisse, zaehle } from '../src/kern/auswertung.ts';
import { mithoere } from '../src/kern/mithoeren.ts';
import { passung, markeImFall } from '../src/kern/abgleich.ts';
import { beschreibe } from '../src/kern/erkennung.ts';

// Wie server.ts/aendere: Zustand sichern, bei Ausnahme oder Invariantenbruch zurück.
async function aendere(w: ReturnType<typeof neueWelt>, tu: () => unknown) {
  const vorher = structuredClone(w.z);
  try {
    await tu();
    const kaputt = verstoesse(w.z);
    if (kaputt.length) throw new Error(`Invariante verletzt: ${kaputt.join('; ')}`);
  } catch (e) {
    w.z = vorher;
    throw e;
  }
}

test('KI liefert Marke "constructor": im Zustand landet keine Funktion, structuredClone (Server-Sicherung) geht weiter', async () => {
  const w = neueWelt();
  w.u.erkenne = async () => ({ merkmale: { geraet: 'therme', marke: 'constructor' } });
  await A.gastSchreibt(w.z, w.u, 'BA', 'Da ist was kaputt');
  const f = w.z.faelle.at(-1)!;
  assert.ok(f.merkmale.marke === undefined || typeof f.merkmale.marke === 'string', `marke ist ${typeof f.merkmale.marke}`);
  assert.doesNotThrow(() => structuredClone(w.z));
});

test('KI liefert Marke "constructor" auf dem Foto: dasselbe', async () => {
  const w = neueWelt();
  w.u.leseFoto = async () => ({ merkmale: { geraet: 'spuelmaschine', marke: 'constructor', fehlercode: 'E24' } });
  await A.gastFoto(w.z, w.u, 'BC', { daten: 'AAAA', typ: 'image/png' });
  assert.doesNotThrow(() => structuredClone(w.z));
});

test('KI liefert notfall "constructor": kein TypeError, die Nachricht geht normal weiter', async () => {
  const w = neueWelt();
  w.u.erkenne = async () => ({ notfall: 'constructor' as any });
  await assert.doesNotReject(A.gastSchreibt(w.z, w.u, 'BA', 'Die Spülmaschine zeigt E24'));
  w.ok();
});

test('Foto-KI liefert notfall "toString": kein TypeError', async () => {
  const w = neueWelt();
  w.u.leseFoto = async () => ({ notfall: 'toString' as any, merkmale: { geraet: 'therme' } });
  await assert.doesNotReject(A.gastFoto(w.z, w.u, 'BA', { daten: 'AAAA', typ: 'image/png' }));
  w.ok();
});

test('Regel freigeben an einem Notfall-Ticket wird abgelehnt (feste Notfallregel hat Vorrang)', async () => {
  const w = neueWelt();
  await A.gastSchreibt(w.z, w.u, 'BA', 'Wasser läuft aus der Decke, Therme zeigt F28');
  const t = w.z.tickets.find((x) => x.art === 'notfall')!;
  assert.ok(t, 'Notfall-Ticket angelegt');
  await assert.rejects(A.regelFreigeben(w.z, w.u, t.id, 'R-3', 'Deniz'));
  assert.equal(alarme(w.z).length, 1, 'Alarm bleibt offen');
  w.ok();
});

test('Folge davon: nach der Freigabe am Notfall bleibt der Gast mit "ja" hängen (jede Antwort wird zurückgerollt)', async () => {
  const w = neueWelt();
  await A.gastSchreibt(w.z, w.u, 'BA', 'Wasser läuft aus der Decke, Therme zeigt F28');
  const t = w.z.tickets.find((x) => x.art === 'notfall')!;
  try { await aendere(w, () => A.regelFreigeben(w.z, w.u, t.id, 'R-3', 'Deniz')); } catch { return; } // abgelehnt = richtig
  w.weiter(1);
  await assert.doesNotReject(aendere(w, () => A.gastSchreibt(w.z, w.u, 'BA', 'ja')));
});

test('Check-out der Folgebuchung vor deren Anreise wird abgelehnt, belegung() sagt "niemand da"', async () => {
  const w = neueWelt();
  await A.gastCheckout(w.z, w.u, 'BA'); // Lena reist früh ab, 28.11.
  assert.equal(belegung(w.z, 'a', w.u.jetzt()).gastDa, null);
  await assert.rejects(A.gastCheckout(w.z, w.u, 'BA2'), 'Mikael kommt erst am 30.11. 15:00');
  assert.equal(w.z.buchungen.find((b) => b.id === 'BA2')!.ausgecheckt, undefined);
});

test('Regel freigeben an einem Ticket aus einer Team-Zuweisung: die alte Anwendung bleibt nicht für immer "offen"', async () => {
  const w = neueWelt();
  await A.gastSchreibt(w.z, w.u, 'BA', 'Es fehlen Handtücher im Bad'); // R-2 legt T an (vonRegel)
  const f = w.z.faelle.at(-1)!;
  const t = w.z.tickets.at(-1)!;
  const v = L.schlageAnweisungVor(w.z, w.u, { ausloeser: { klasse: 'ausstattung', symptome: ['handtuecher'] }, bedingungen: [], schritte: [{ art: 'anleitung', text: 'Ersatzhandtücher liegen im Flurschrank, oberstes Fach.' }], team: 'reinigung', eskalation: { dringlichkeit: 'normal' }, gastText: 'Schau bitte im Flurschrank nach.', umfang: 'buchung' }, 'Bei fehlenden Handtüchern: Flurschrank', 'Jo');
  const r = L.bestaetige(w.z, w.u, v.id, 'Mara');
  await A.regelFreigeben(w.z, w.u, t.id, r.id, 'Jo');
  await A.gastSchreibt(w.z, w.u, 'BA', 'ja');
  assert.equal(f.status, 'geschlossen');
  assert.deepEqual(f.anwendungen.filter((a) => a.ausgang === 'offen').map((a) => a.regelId), [], 'geschlossener Fall mit offener Anwendung');
  assert.equal(w.z.regeln.find((x) => x.id === 'R-2')!.offen, 0);
});

// Halbfertig-Frage: was die Lese-Sichten im Server aus dem Kern rufen, mitten in jedem await eines ändernden Aufrufs.
function lies(w: ReturnType<typeof neueWelt>) {
  const z = w.z;
  kennzahl(z); zaehle(ereignisse(z)); alarme(z);
  for (const b of z.buchungen) { T.gastSicht(z, b.id); mithoere(z, b.id); belegung(z, b.wohnungId, new Date()); const a = aktuelleBuchung(z, b.wohnungId, new Date()); if (a) naechsteBuchung(z, a); }
  for (const t of z.tickets) { t.haengtAbVon.forEach((id) => T.ticketVon?.(z, id)); t.umfang.wohnungIds.forEach((id) => z.wohnungen.find((x) => x.id === id)!.name); for (const id of t.vorschlagRegelIds) { const r = z.regeln.find((x) => x.id === id)!; const fa = z.faelle.find((x) => x.id === t.fallIds[0]); if (fa) passung(r, fa.merkmale, z.wohnungen.find((x) => x.id === fa.wohnungId)!); } }
  for (const f of z.faelle) beschreibe(f.merkmale, markeImFall(f.merkmale, z.wohnungen.find((x) => x.id === f.wohnungId)!));
  for (const v of z.vorschlaege) if (v.status === 'offen') L.rueckblick(z, v.entwurf);
}
test('Lese-Sichten mitten im Warten auf Steckdose/KI stürzen nicht ab', async () => {
  const w = neueWelt();
  const schalteAlt = w.u.schalte;
  let gelesen = 0;
  const warte = async () => { lies(w); gelesen++; };
  w.u.schalte = async (...a) => { await warte(); return schalteAlt(...a); };
  w.u.erkenne = async () => { await warte(); return null; };
  w.u.leseFoto = async () => { await warte(); return { merkmale: { geraet: 'therme', fehlercode: 'F28' } }; };
  w.u.verallgemeinere = async (e) => { await warte(); return { schritte: e.schritte, gastText: e.gastText }; };
  await A.gastSchreibt(w.z, w.u, 'BA', 'Das WLAN geht nicht'); // R-1 schaltet
  await A.gastSchreibt(w.z, w.u, 'BB', 'Spülmaschine zeigt E24');
  await A.gastFoto(w.z, w.u, 'BC', { daten: 'AAAA', typ: 'image/png' });
  const t = w.z.tickets.find((x) => x.art === 'gast' && x.fallIds.some((id) => w.z.faelle.find((f) => f.id === id)!.buchungId === 'BB'))!;
  await A.ticketLoesen(w.z, w.u, t.id, 'Deniz', { art: 'anleitung', schritte: ['Sieb reinigen.'], gastText: 'Bitte das Sieb reinigen.' });
  await A.gastCheckout(w.z, w.u, 'BA');
  const fr = w.z.tickets.find((x) => x.art === 'freigabe')!;
  T.reinigungFertig(w.z, w.u, 'a');
  await A.ticketLoesen(w.z, w.u, fr.id, 'Mara', { art: 'einsatz', schritte: [], gastText: '' });
  assert.ok(gelesen >= 6, `gelesen ${gelesen}`);
});

test('verallgemeinere liefert Müll in den Schritten (null, Objekt): im Vorschlag steht kein "null"/"[object Object]"', async () => {
  const w = neueWelt();
  w.u.verallgemeinere = async () => ({ schritte: [null, {}] as any, gastText: 'Bitte das Sieb reinigen.' });
  await A.gastSchreibt(w.z, w.u, 'BB', 'Spülmaschine zeigt E24');
  const t = w.z.tickets.at(-1)!;
  const v = await A.ticketLoesen(w.z, w.u, t.id, 'Deniz', E24);
  const texte = v!.entwurf.schritte.map((s) => (s.art === 'anleitung' ? s.text : ''));
  assert.ok(!texte.some((s) => s === 'null' || s === '[object Object]'), JSON.stringify(texte));
});
