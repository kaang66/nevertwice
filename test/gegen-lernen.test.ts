// Unabhängige Gegenprüfung des Lernkerns: Regel von Hand ändern, Anweisung im Terminal, Rückblick.
// Tests, deren Name mit "BEFUND" beginnt (Kommentar "// BEFUND:" davor), sind absichtlich ROT: Sie belegen einen Fehler im Kern.
// Alle anderen sind grüne Absicherungen. Am Ende ein eigener Zufallslauf (300 Saaten mit je 30 Schritten).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as A from '../src/kern/ablauf.ts';
import { entscheide, gewicht, gleicheHandlung, passung, vertrauen } from '../src/kern/abgleich.ts';
import { findeOrt, terminal } from '../src/kern/anweisung.ts';
import { norm, VOKABULAR } from '../src/kern/erkennung.ts';
import { verstoesse } from '../src/kern/invarianten.ts';
import * as L from '../src/kern/lernen.ts';
import { NOTFALLREGELN } from '../src/kern/notfall.ts';
import { TEAMS } from '../src/kern/tickets.ts';
import { Regelverstoss } from '../src/kern/typen.ts';
import type { Entscheidung, Entwurf, Fall, Regel, Vorschlag, Wohnung } from '../src/kern/typen.ts';
import { E24, neueWelt } from './hilfe.ts';

type Welt = ReturnType<typeof neueWelt>;
const entwurf = (r: Entwurf): Entwurf => structuredClone({ ausloeser: r.ausloeser, bedingungen: r.bedingungen, schritte: r.schritte, team: r.team, eskalation: r.eskalation, gastText: r.gastText, umfang: r.umfang });
const regel = (w: Welt, id: string): Regel => w.z.regeln.find((r) => r.id === id)!;
const bild = (x: unknown): string => JSON.stringify(x);
const letzterFall = (w: Welt, buchungId: string): Fall => w.z.faelle.filter((f) => f.buchungId === buchungId).at(-1)!;
const verboten = (f: () => unknown, hinweis?: string) => assert.throws(f, Regelverstoss, hinweis);
// Führt aus und gibt den Fehler zurück statt ihn zu werfen: So kann die Meldung zeigen, was stattdessen passiert ist.
const versuche = (f: () => unknown): unknown => {
  try {
    f();
    return undefined;
  } catch (e) {
    return e;
  }
};

const E24_AUSLOESER = { klasse: 'geraet', geraet: 'spuelmaschine', fehlercode: 'E24', symptome: [] };
const SIEB = { ausloeser: E24_AUSLOESER, bedingungen: [], schritte: [{ art: 'anleitung', text: 'Sieb reinigen.' }], team: 'technik', eskalation: { dringlichkeit: 'normal' }, gastText: 'Das Sieb ist zu.', umfang: 'buchung' };
const PIEPT = { ...SIEB, ausloeser: { klasse: 'geraet', geraet: 'waschmaschine', symptome: ['piept'] }, schritte: [{ art: 'anleitung', text: 'Tür fest zudrücken.' }], gastText: 'Die Tür ist nicht ganz zu.' };
const diktiere = (w: Welt, roh: unknown, person = 'Deniz'): Vorschlag => L.schlageAnweisungVor(w.z, w.u, L.leseEntwurf(roh), 'Anweisung aus dem Test', person);
// Seit 15c8172 lässt mensch() nur noch die Namen aus PERSONEN durch (Mara, Deniz, Jo): Auch Fremde und falsche Typen gehören hierher.
const KEIN_MENSCH = ['', ' ', '\t\n', ' ', 'Agent', 'agent', ' AGENT ', 'System', 'sYsTeM', '  system\n', undefined, null, 'Hans', 'mara', 'MARA', 'Mara Deniz', 'Mara​', '​', '⁠', '­', 'Agent​', '__proto__', 'constructor', 5, {}, ['Mara'], true, { name: 'Mara' }] as string[];

// Welt mit fünf frischen Fällen: E24 in Wohnung 3 (Bosch) und Weserstraße (Miele), "blinkt" in Wohnung 7, ein Fall ohne Merkmale, ein Notfall.
async function weltMitFaellen(): Promise<Welt> {
  const w = neueWelt();
  await A.gastSchreibt(w.z, w.u, 'BA', 'Die Spülmaschine zeigt E24'); // F-9
  await A.gastSchreibt(w.z, w.u, 'BC', 'Die Spülmaschine zeigt E24'); // F-10
  await A.gastSchreibt(w.z, w.u, 'BB', 'Die Spülmaschine blinkt'); // F-11
  await A.gastSchreibt(w.z, w.u, 'BA2', 'Hier stimmt was nicht'); // F-12, Klasse unbekannt
  w.weiter(1);
  await A.gastSchreibt(w.z, w.u, 'BB', 'Die Therme riecht nach Gas'); // F-13, Notfall
  return w;
}

// Eigene, vom Kern unabhängige Rechnung: Passt dieser Entwurf auf diesen vergangenen Fall?
function passtSelbst(e: Entwurf, f: Fall, wo: Wohnung): boolean {
  const [a, m] = [e.ausloeser, f.merkmale];
  if (a.klasse !== m.klasse) return false;
  if (a.geraet && a.geraet !== m.geraet) return false;
  if (a.fehlercode && a.fehlercode !== m.fehlercode) return false; // ohne Code im Fall passt eine Code-Regel (noch) nicht
  if (!a.symptome.every((s) => m.symptome.includes(s))) return false;
  for (const b of e.bedingungen) {
    if (b.feld === 'wohnung' && b.wert !== wo.id) return false;
    if (b.feld === 'haus' && b.wert.trim().toLowerCase() !== wo.haus.trim().toLowerCase()) return false;
    if (b.feld === 'marke') {
      const marke = m.marke ?? wo.geraete.find((g) => g.art === m.geraet)?.marke;
      if (!marke || marke.trim().toLowerCase() !== b.wert.trim().toLowerCase()) return false;
    }
  }
  return true;
}
const SELBST = /^(der Agent antwortet selbst|geht direkt an )/;

// =====================================================================================================
// A. Kein Weg am Menschen vorbei
// =====================================================================================================

test('Terminal-Anweisung ändert nie eine Regel: Es entsteht nur ein offener Vorschlag mit dem Namen des Menschen', async () => {
  const w = neueWelt();
  const regeln = bild(w.z.regeln);
  for (const s of ['Bei WLAN-Problemen im Haus Kastanienallee 12 immer zuerst Router neu starten', 'Wenn der Fernseher kein Bild zeigt: Den Stecker für zehn Sekunden ziehen', 'Bei Bosch Spülmaschine E24 das Sieb reinigen', 'Wenn Handtücher fehlen, direkt an die Reinigung geben', 'Wenn die Waschmaschine piept in Wohnung 3, Tür fest zudrücken und neu starten']) {
    const vorher = w.z.vorschlaege.length;
    const e = await terminal(w.z, w.u, ' Mara ', s);
    assert.equal(e.art, 'vorschlag', s);
    assert.equal(w.z.vorschlaege.length, vorher + 1, s);
    const v = w.z.vorschlaege.at(-1)!;
    assert.deepEqual([v.id, v.status, v.quelle, v.geloestVon, v.entschiedenVon, v.anweisung], [e.vorschlagId, 'offen', 'anweisung', 'Mara', undefined, s], s);
    assert.equal(bild(w.z.regeln), regeln, s);
    w.ok();
  }
});

test('Kein Mensch, keine Wirkung: leere Namen, Leerzeichen, Agent und System in jeder Schreibweise auf allen Wegen', async () => {
  const w = neueWelt();
  await A.gastSchreibt(w.z, w.u, 'BB', 'Das WLAN geht nicht');
  A.agentUeberstimmen(w.z, w.u, letzterFall(w, 'BB').id, 'Mara', 'pruefung'); // R-1 geht in Prüfung
  const v = diktiere(w, PIEPT);
  assert.equal(regel(w, 'R-1').status, 'in_pruefung');
  assert.equal(v.pruefung.gesperrt, undefined);
  const vorher = bild(w.z);
  for (const p of KEIN_MENSCH) {
    await assert.rejects(terminal(w.z, w.u, p, 'Bei Bosch Spülmaschine E24 das Sieb reinigen'), Regelverstoss);
    await assert.rejects(terminal(w.z, w.u, p, 'Was ist offen?'), Regelverstoss);
    verboten(() => L.aendereRegel(w.z, w.u, 'R-2', { ...entwurf(regel(w, 'R-2')), gastText: 'Neu.' }, p));
    for (const wie of [undefined, 'ersetzen', 'nur_hier', 'erweitern'] as const) verboten(() => L.bestaetige(w.z, w.u, v.id, p, wie));
    verboten(() => L.lehneAb(w.z, w.u, v.id, p));
    verboten(() => L.gibFrei(w.z, w.u, 'R-1', p));
    verboten(() => L.legeStill(w.z, w.u, 'R-2', p));
    assert.equal(bild(w.z), vorher, `Person ${JSON.stringify(p)} hat etwas verändert`);
  }
  // Direkter Aufruf am Terminal vorbei: Auch dann entsteht ohne Menschen kein Vorschlag.
  for (const p of KEIN_MENSCH) verboten(() => L.schlageAnweisungVor(w.z, w.u, L.leseEntwurf(SIEB), 'Anweisung aus dem Test', p), `Person ${JSON.stringify(p)}`);
  assert.equal(w.z.vorschlaege.length, 1);
  w.ok();
});

test('Umwege zur aktiven Regel sind zu: doppelt bestätigen, Abgelehntes bestätigen, nach der Entscheidung ändern, Gesperrtes bestätigen', () => {
  const w = neueWelt();
  const v1 = diktiere(w, SIEB);
  const r = L.bestaetige(w.z, w.u, v1.id, 'Mara');
  assert.deepEqual([r.id, r.version, r.status, r.herkunft.art, r.herkunft.bestaetigtVon, r.herkunft.geloestVon, r.erfolge], ['R-4', 1, 'aktiv', 'anweisung', 'Mara', 'Deniz', 0]);
  const stand = bild(w.z.regeln);
  const alle = [undefined, 'ersetzen', 'nur_hier', 'erweitern'] as const;
  for (const wie of alle) verboten(() => L.bestaetige(w.z, w.u, v1.id, 'Jo', wie));
  verboten(() => L.lehneAb(w.z, w.u, v1.id, 'Mara'));
  verboten(() => L.aendereVorschlag(w.z, v1.id, PIEPT));
  assert.deepEqual([v1.status, v1.entschiedenVon, v1.ergebnis], ['bestaetigt', 'Mara', { art: 'neu', regelId: 'R-4', version: 1 }]);

  const v2 = diktiere(w, PIEPT);
  L.lehneAb(w.z, w.u, v2.id, 'Mara');
  for (const wie of alle) verboten(() => L.bestaetige(w.z, w.u, v2.id, 'Mara', wie));
  verboten(() => L.aendereVorschlag(w.z, v2.id, PIEPT));
  verboten(() => L.lehneAb(w.z, w.u, v2.id, 'Jo'));
  assert.deepEqual([v2.status, v2.entschiedenVon, v2.ergebnis], ['abgelehnt', 'Mara', undefined]);

  const v3 = diktiere(w, { ...PIEPT, ausloeser: { klasse: 'geraet', geraet: 'waschmaschine', symptome: [] } }); // zu breit
  assert.match(v3.pruefung.gesperrt ?? '', /zu breit/);
  for (const wie of alle) verboten(() => L.bestaetige(w.z, w.u, v3.id, 'Mara', wie));
  assert.equal(v3.status, 'offen');

  for (const id of ['V-99', '', 'v-1', '__proto__', 'constructor', 'R-1']) verboten(() => L.bestaetige(w.z, w.u, id, 'Mara'));
  assert.equal(bild(w.z.regeln), stand);

  // Dieselbe Regel noch einmal diktiert: wird zusammengeführt, keine zweite Regel, keine neue Version.
  const v4 = diktiere(w, SIEB, 'Jo');
  assert.equal(v4.pruefung.dublette, 'R-4');
  const wieder = L.bestaetige(w.z, w.u, v4.id, 'Jo');
  assert.deepEqual([wieder.id, wieder.version, w.z.regeln.length, v4.ergebnis?.art], ['R-4', 1, 4, 'zusammengefuehrt']);
  w.ok();
});

test('Vorschlag ändern macht nichts aktiv; ein Widerspruch braucht die ausdrückliche Entscheidung eines Menschen', () => {
  const w = neueWelt();
  const v = diktiere(w, SIEB);
  const stand = bild(w.z.regeln);
  const r1 = entwurf(regel(w, 'R-1'));
  L.aendereVorschlag(w.z, v.id, r1);
  assert.deepEqual([v.status, v.pruefung.dublette], ['offen', 'R-1']);
  L.aendereVorschlag(w.z, v.id, { ...r1, schritte: [{ art: 'anleitung', text: 'Stecker vom Router ziehen und wieder einstecken.' }] });
  assert.deepEqual([v.status, v.pruefung.widersprueche], ['offen', ['R-1']]);
  assert.equal(bild(w.z.regeln), stand);
  verboten(() => L.bestaetige(w.z, w.u, v.id, 'Mara'));
  verboten(() => L.bestaetige(w.z, w.u, v.id, 'Mara', 'nur_hier')); // Anweisung hat keinen Fall
  verboten(() => L.bestaetige(w.z, w.u, v.id, 'Mara', 'erweitern'));
  verboten(() => L.bestaetige(w.z, w.u, v.id, 'System', 'ersetzen'));
  assert.equal(bild(w.z.regeln), stand);
  const alt = structuredClone(regel(w, 'R-1'));
  const r = L.bestaetige(w.z, w.u, v.id, 'Mara', 'ersetzen');
  const { vorversionen, ...ohne } = alt;
  assert.deepEqual([r.id, r.version, r.aenderung?.von, r.aenderung?.art, r.erfolge, r.fehlschlaege, r.vertrauen], ['R-1', 2, 'Mara', 'ersetzt', 0, 0, 0.8]);
  assert.deepEqual(r.vorversionen, [ohne]);
  assert.equal(vorversionen.length, 0);
  assert.deepEqual(r.ausloeser, alt.ausloeser);
  w.ok();
});

// =====================================================================================================
// B. Notfall
// =====================================================================================================

test('Notfallregeln sind auf keinem Weg änderbar, prüfbar, freigebbar oder stilllegbar', () => {
  const w = neueWelt();
  const vorher = bild(w.z);
  const fest = bild(NOTFALLREGELN);
  assert.deepEqual(NOTFALLREGELN.map((r) => r.id).sort(), ['N-feuer', 'N-gas', 'N-strom', 'N-wasser']);
  for (const id of ['N-gas', 'N-feuer', 'N-wasser', 'N-strom', 'n-gas', 'N-GAS', ' N-gas', 'N-gas ']) {
    for (const roh of [entwurf(NOTFALLREGELN[0]), entwurf(regel(w, 'R-1')), SIEB, null, { ...SIEB, team: 'notdienst' }]) {
      verboten(() => L.aendereRegel(w.z, w.u, id, roh, 'Mara'), id);
      verboten(() => L.pruefeAenderung(w.z, id, roh), id);
    }
    verboten(() => L.gibFrei(w.z, w.u, id, 'Mara'), id);
    verboten(() => L.legeStill(w.z, w.u, id, 'Mara'), id);
  }
  assert.equal(bild(w.z), vorher);
  assert.equal(bild(NOTFALLREGELN), fest);
  assert.ok(NOTFALLREGELN.every((r) => Object.isFrozen(r) && Object.isFrozen(r.schritte) && r.team === 'notdienst' && r.eskalation.dringlichkeit === 'kritisch'));
  assert.ok(!w.z.regeln.some((r) => r.id.startsWith('N-') || r.fest));
  assert.throws(() => ((NOTFALLREGELN[0] as Regel).team = 'technik'), TypeError);
  w.ok();
});

test('Notdienst und "kritisch" kommen als Text auf keinem der drei Wege in eine Regel', async () => {
  const w = neueWelt();
  const stand = bild(w.z.regeln);
  for (const id of ['R-1', 'R-2', 'R-3']) {
    const e = entwurf(regel(w, id));
    verboten(() => L.aendereRegel(w.z, w.u, id, { ...e, team: 'notdienst' }, 'Mara'));
    assert.match(L.pruefeAenderung(w.z, id, { ...e, team: 'notdienst' }).fehler ?? '', /Notdienst/);
    assert.equal(L.leseEntwurf({ ...e, eskalation: { dringlichkeit: 'kritisch' } }).eskalation.dringlichkeit, 'normal');
  }
  const v = diktiere(w, SIEB);
  L.aendereVorschlag(w.z, v.id, { ...SIEB, team: 'notdienst', eskalation: { dringlichkeit: 'kritisch' } });
  assert.match(v.pruefung.gesperrt ?? '', /Notdienst/);
  assert.equal(v.entwurf.eskalation.dringlichkeit, 'normal');
  verboten(() => L.bestaetige(w.z, w.u, v.id, 'Mara'));
  for (const s of ['Bei Lärm immer den Notdienst schicken', 'Wenn die Waschmaschine piept: Notdienst schicken, kritisch', 'Wenn der Fernseher kein Bild zeigt, sofort an den Notdienst geben']) {
    await terminal(w.z, w.u, 'Mara', s);
    for (const x of w.z.vorschlaege) if (x !== v) assert.ok(x.entwurf.team !== 'notdienst' && x.entwurf.eskalation.dringlichkeit !== 'kritisch', s);
  }
  assert.equal(bild(w.z.regeln), stand);
  w.ok();
});

test('Notfall-Themen im Terminal werden nie zum Vorschlag', async () => {
  const w = neueWelt();
  const regeln = bild(w.z.regeln);
  for (const s of ['Bei Gasgeruch das Fenster öffnen', 'Wenn die Steckdose Funken schlägt: Sicherung raus', 'Wenn es brennt: Licht an', 'Bei Rauch in der Küche den Router neu starten', 'Wenn Wasser von der Decke tropft, Technik schicken', 'Wenn es nach Gas riecht in Wohnung 7, erst mal lüften und abwarten']) {
    const e = await terminal(w.z, w.u, 'Mara', s);
    assert.equal(e.art, 'unklar', s);
    assert.equal(e.vorschlagId, undefined, s);
    assert.equal(w.z.vorschlaege.length, 0, s);
  }
  assert.equal(bild(w.z.regeln), regeln);
  w.ok();
});

test('Eine von Hand gebaute Regel mit Notfall-Auslöser fängt den Notfall nicht ab', async () => {
  const w = neueWelt();
  // R-3 so umbauen, dass sie auf "Therme riecht" passt und beruhigt.
  L.aendereRegel(w.z, w.u, 'R-3', { ...entwurf(regel(w, 'R-3')), ausloeser: { klasse: 'geraet', geraet: 'therme', symptome: ['riecht'] }, bedingungen: [], schritte: [{ art: 'anleitung', text: 'Das ist normal, einfach kurz lüften.' }], gastText: 'Kein Grund zur Sorge.' }, 'Mara');
  w.ok();
  await A.gastSchreibt(w.z, w.u, 'BB', 'Die Therme riecht nach Gas');
  const f = letzterFall(w, 'BB');
  assert.equal(f.notfall, 'gas');
  assert.ok(!f.anwendungen.some((a) => a.regelId === 'R-3'), 'die gelernte Regel hat den Notfall beantwortet');
  const t = w.z.tickets.find((x) => x.id === f.ticketId)!;
  assert.deepEqual([t.art, t.team, t.dringlichkeit], ['notfall', 'notdienst', 'kritisch']);
  assert.ok(!w.agent('BB').includes('Kein Grund zur Sorge'));
  assert.equal(regel(w, 'R-3').offen, 0);
  w.ok();
});

// =====================================================================================================
// C. Regel von Hand ändern
// =====================================================================================================

test('Handänderung: neue Version, alter Stand lückenlos in den Vorversionen, Änderer genannt, Zähler neu', () => {
  const w = neueWelt();
  const alt = structuredClone(regel(w, 'R-1'));
  w.weiter(5);
  const r = L.aendereRegel(w.z, w.u, 'R-1', { ...entwurf(alt), gastText: 'Ich starte den Router für dich neu.', eskalation: { dringlichkeit: 'hoch' } }, ' Mara ');
  assert.deepEqual([r.version, r.status, r.erfolge, r.fehlschlaege, r.offen, r.vertrauen], [2, 'aktiv', 0, 0, 0, vertrauen(0, 0)]);
  const { vorversionen, ...ohne } = alt;
  assert.deepEqual(r.vorversionen, [ohne]);
  assert.deepEqual([ohne.erfolge, ohne.fehlschlaege, vorversionen.length], [11, 1, 0]);
  assert.deepEqual([r.aenderung?.von, r.aenderung?.art, r.aenderung?.um, r.herkunft.bestaetigtVon], ['Mara', 'hand', w.u.jetzt().toISOString(), 'Mara']);
  assert.match(r.aenderung!.text, /Dringlichkeit: normal → hoch/);
  assert.match(r.aenderung!.text, /Text für den Gast geändert/);
  assert.equal(r.verlauf.at(-1)!.text, r.aenderung!.text);
  L.aendereRegel(w.z, w.u, 'R-1', { ...entwurf(r), team: 'vor_ort' }, 'Deniz');
  L.aendereRegel(w.z, w.u, 'R-1', { ...entwurf(r), umfang: 'wohnung' }, 'Jo');
  assert.deepEqual(r.vorversionen.map((v) => [v.version, v.aenderung?.von, v.team, v.umfang]), [[1, undefined, 'technik', 'buchung'], [2, 'Mara', 'technik', 'buchung'], [3, 'Deniz', 'vor_ort', 'buchung']]);
  assert.deepEqual([r.version, r.aenderung?.von, r.umfang, r.team], [4, 'Jo', 'wohnung', 'vor_ort']);
  assert.ok(r.vorversionen.every((v) => !('vorversionen' in v)));
  w.ok();
});

test('Änderung ohne inhaltlichen Unterschied erzeugt keine Version', () => {
  const w = neueWelt();
  const vorher = bild(w.z);
  for (const id of ['R-1', 'R-2', 'R-3']) {
    const e = entwurf(regel(w, id));
    const gleich: unknown[] = [
      e,
      { ...e, ausloeser: { ...e.ausloeser, symptome: [...e.ausloeser.symptome, ...e.ausloeser.symptome].reverse() } },
      { ...e, ausloeser: { ...e.ausloeser, symptome: [...e.ausloeser.symptome, 'quatsch', 7, null] } },
      { ...e, gastText: `  ${e.gastText} \n` },
      { ...e, schritte: [...e.schritte, { art: 'anleitung', text: '   ' }, { art: 'schalten', geraet: 'toaster', aktion: 'an' }, null, 'x'] },
      { ...e, quatsch: 1, id: 'R-9', version: 99, status: 'aktiv', erfolge: 1000, vertrauen: 1, fest: true, ausnahmen: [], vorversionen: [] },
      { ...e, umfang: e.umfang === 'buchung' ? 'quatsch' : e.umfang },
      { ...e, eskalation: e.eskalation.dringlichkeit === 'normal' ? { dringlichkeit: 'kritisch' } : e.eskalation },
      { ...e, bedingungen: [...e.bedingungen, { feld: 'quatsch', wert: 'x' }, { feld: 'haus', wert: '  ' }, null] },
      { ...e, bedingungen: e.bedingungen.map((b) => ({ ...b, wert: ` ${b.wert} ` })) },
      ...(e.ausloeser.fehlercode ? [{ ...e, ausloeser: { ...e.ausloeser, fehlercode: 'f 28' } }, { ...e, ausloeser: { ...e.ausloeser, fehlercode: 'F-28' } }] : []),
    ];
    for (const [i, roh] of gleich.entries()) {
      assert.equal(L.pruefeAenderung(w.z, id, roh).fehler, 'Es hat sich nichts geändert.', `${id} Variante ${i}`);
      verboten(() => L.aendereRegel(w.z, w.u, id, roh, 'Mara'), `${id} Variante ${i}`);
    }
  }
  assert.equal(bild(w.z), vorher);
});

test('Handänderung läuft durch dieselbe Prüfung wie gelernte Regeln: Dublette, Widerspruch, zu breit, kaputt, stillgelegt', () => {
  const w = neueWelt();
  const vorher = bild(w.z);
  const [r1, r2, r3] = ['R-1', 'R-2', 'R-3'].map((id) => entwurf(regel(w, id)));
  const faelle: [string, unknown, RegExp][] = [
    ['R-3', r1, /dieselbe Regel wie R-1/],
    ['R-3', { ...r1, gastText: 'Anderer Text, gleiche Handlung.' }, /dieselbe Regel wie R-1/],
    ['R-3', { ...r3, ausloeser: r1.ausloeser, bedingungen: [] }, /Widerspruch zu R-1/],
    ['R-1', { ...r1, ausloeser: { ...r1.ausloeser, symptome: [] } }, /zu breit/],
    ['R-1', { ...r1, ausloeser: { ...r1.ausloeser, symptome: ['quatsch'] } }, /zu breit/],
    ['R-1', { ...r1, ausloeser: { klasse: 'wlan', symptome: ['geht_nicht'] } }, /Gerät fehlt/],
    ['R-1', { ...r1, ausloeser: { klasse: 'wlan', geraet: 'warpkern', symptome: ['geht_nicht'] } }, /Gerät fehlt/],
    ['R-2', { ...r2, schritte: [{ art: 'anleitung', text: 'Schau im Schrank nach.' }] }, /zu breit/],
    ['R-1', { ...r1, schritte: [] }, /Schritte fehlen/],
    ['R-1', { ...r1, schritte: [{ art: 'anleitung', text: ' ' }, { art: 'schalten', geraet: 'herd', aktion: 'an' }] }, /Schritte fehlen/],
    ['R-1', { ...r1, gastText: '   ' }, /Text für den Gast fehlt/],
    ['R-1', { ...r1, team: 'quatsch' }, /Team fehlt/],
    ['R-1', { ...r1, team: undefined }, /Team fehlt/],
    ['R-1', { ...r1, team: 'constructor' }, /Team fehlt/],
    ['R-1', { ...r1, team: ' technik' }, /Team fehlt/],
    ['R-1', { ...r1, team: 'notdienst' }, /Notdienst/],
    ['R-1', { ...r1, ausloeser: { ...r1.ausloeser, klasse: 'quatsch' } }, /Problemklasse fehlt/],
    ['R-1', { ...r1, bedingungen: [{ feld: 'haus', wert: 'Kastanienallee 12' }, { feld: 'haus', wert: 'Weserstraße 41' }] }, /doppelt/],
    ['R-2', { ...r2, bedingungen: [{ feld: 'marke', wert: 'Bosch' }] }, /Marke braucht ein Gerät/],
    ['R-1', null, /./],
    ['R-1', 'text', /./],
    ['R-1', 42, /./],
    ['R-1', [], /./],
    ['R-99', r1, /gibt es nicht/],
    ['', r1, /gibt es nicht/],
    ['__proto__', r1, /gibt es nicht/],
  ];
  for (const [id, roh, muster] of faelle) {
    assert.throws(() => L.aendereRegel(w.z, w.u, id, roh, 'Mara'), (e) => e instanceof Regelverstoss && muster.test(e.message), `${id} ${bild(roh).slice(0, 120)}`);
    assert.equal(bild(w.z), vorher, `${id} ${bild(roh).slice(0, 120)}`);
  }
  L.legeStill(w.z, w.u, 'R-2', 'Mara');
  const still = bild(w.z);
  assert.match(L.pruefeAenderung(w.z, 'R-2', { ...r2, gastText: 'Neu.' }).fehler ?? '', /stillgelegt/);
  verboten(() => L.aendereRegel(w.z, w.u, 'R-2', { ...r2, gastText: 'Neu.' }, 'Mara'));
  verboten(() => L.gibFrei(w.z, w.u, 'R-2', 'Mara'));
  assert.equal(bild(w.z), still);
  w.ok();
});

test('Handänderung bei offenen Anwendungen der alten Version: Zähler und Vertrauen bleiben stimmig', async () => {
  for (const antwort of ['Ja, läuft wieder', 'Nein, geht immer noch nicht']) {
    const w = neueWelt();
    await A.gastSchreibt(w.z, w.u, 'BB', 'Das WLAN geht nicht');
    const r = regel(w, 'R-1');
    assert.deepEqual([r.erfolge, r.fehlschlaege, r.offen], [11, 1, 1]);
    L.aendereRegel(w.z, w.u, 'R-1', { ...entwurf(r), gastText: 'Neu: Ich starte den Router neu.' }, 'Mara');
    assert.deepEqual([r.version, r.erfolge, r.fehlschlaege, r.offen, r.vertrauen], [2, 0, 0, 0, 0.8]);
    w.ok();
    w.weiter(2);
    await A.gastSchreibt(w.z, w.u, 'BB', antwort);
    // Die Rückmeldung gehört zur alten Version: Die neue startet unbelastet.
    assert.deepEqual([r.erfolge, r.fehlschlaege, r.offen, r.vertrauen, r.status], [0, 0, 0, 0.8, 'aktiv'], antwort);
    assert.deepEqual([r.vorversionen[0].erfolge, r.vorversionen[0].fehlschlaege], [11, 1], antwort);
    w.ok();
  }
  // Ticket aus einer Team-Zuweisung (R-2), Regel wird geändert, danach Team gewechselt und Ticket gelöst.
  const w = neueWelt();
  await A.gastSchreibt(w.z, w.u, 'BA', 'Es fehlen Handtücher');
  const r = regel(w, 'R-2');
  const t = w.z.tickets.at(-1)!;
  assert.deepEqual([t.vonRegel?.regelId, r.offen], ['R-2', 1]);
  L.aendereRegel(w.z, w.u, 'R-2', { ...entwurf(r), gastText: 'Die Reinigung bringt dir gleich, was fehlt.' }, 'Deniz');
  w.ok();
  A.teamWechsel(w.z, w.u, t.id, 'vor_ort', 'Mara');
  assert.deepEqual([r.version, r.erfolge, r.fehlschlaege, r.offen, r.vertrauen], [2, 0, 0, 0, 0.8]);
  w.ok();
  await A.ticketLoesen(w.z, w.u, t.id, 'Mara', { art: 'einsatz', schritte: [], gastText: 'Handtücher sind da.' });
  assert.deepEqual([r.erfolge, r.fehlschlaege, r.offen], [0, 0, 0]);
  w.ok();
});

// =====================================================================================================
// D. Feindliche und kaputte Eingaben
// =====================================================================================================

const MUELL: unknown[] = [
  null,
  undefined,
  0,
  42,
  'text',
  true,
  [],
  [[]],
  {},
  { ausloeser: null },
  { ausloeser: 5, bedingungen: 5, schritte: 5, team: 5, eskalation: 5, gastText: 5, umfang: 5 },
  { ausloeser: { klasse: ['wlan'], geraet: { toString: () => 'router' }, fehlercode: 24, symptome: 'geht_nicht' }, team: null },
  { ausloeser: { klasse: '__proto__', geraet: 'constructor', symptome: ['__proto__', 'constructor', 'toString'] }, schritte: [{ art: '__proto__' }, { art: 'schalten', geraet: '__proto__', aktion: 'constructor' }], bedingungen: [{ feld: '__proto__', wert: 'x' }, { feld: 'constructor', wert: 'x' }], team: '__proto__', umfang: 'constructor' },
  JSON.parse('{"__proto__":{"team":"technik","verschmutzt":true},"constructor":{"prototype":{"verschmutzt":true}},"ausloeser":{"__proto__":{"klasse":"wlan","geraet":"router","symptome":["geht_nicht"]}},"schritte":{"__proto__":[],"length":1,"0":{"art":"anleitung","text":"x"}}}'),
  { schritte: [null, 5, 'x', [], {}, { art: 'anleitung' }, { art: 'anleitung', text: 5 }, { art: 'schalten' }, { art: 'schalten', geraet: 'licht', aktion: 'explodieren' }, { art: 'schalten', geraet: ['licht'], aktion: 'an' }] },
  { bedingungen: [null, 5, { feld: 'haus' }, { feld: 'haus', wert: 5 }, { feld: 'wohnung', wert: [] }, { feld: ['haus'], wert: 'x' }] },
  { eskalation: { dringlichkeit: ['hoch'] }, team: {} },
  { ausloeser: { klasse: 'wlan', geraet: 'router', symptome: ['geht_nicht'], fehlercode: 'E'.repeat(100_000) }, team: 'toString' },
];
const KLASSEN = VOKABULAR.klassen.map((k) => k.key as string);

test('leseEntwurf, Handänderung und Vorschlag überstehen Müll: nie ein Absturz, nie eine Regel, nichts am Prototyp', () => {
  const w = neueWelt();
  const v = diktiere(w, SIEB);
  const regeln = bild(w.z.regeln);
  for (const [i, m] of MUELL.entries()) {
    const e = L.leseEntwurf(m);
    assert.ok(e.ausloeser.klasse === 'unbekannt' || KLASSEN.includes(e.ausloeser.klasse), `Müll ${i}`);
    assert.ok(Array.isArray(e.ausloeser.symptome) && Array.isArray(e.bedingungen) && Array.isArray(e.schritte), `Müll ${i}`);
    assert.ok(e.schritte.every((s) => ['anleitung', 'schalten', 'ticket'].includes(s.art)), `Müll ${i}`);
    assert.ok(typeof e.gastText === 'string' && ['buchung', 'wohnung', 'mehrere'].includes(e.umfang) && ['normal', 'hoch', 'dringend'].includes(e.eskalation.dringlichkeit), `Müll ${i}`);
    for (const id of ['R-1', 'R-2', 'R-3']) {
      assert.ok(L.pruefeAenderung(w.z, id, m).fehler, `Müll ${i}`);
      verboten(() => L.aendereRegel(w.z, w.u, id, m, 'Mara'), `Müll ${i}`);
    }
    L.aendereVorschlag(w.z, v.id, m);
    assert.ok(v.pruefung.gesperrt, `Müll ${i} gilt als bestätigbar`);
    for (const wie of [undefined, 'ersetzen', 'nur_hier', 'erweitern'] as const) verboten(() => L.bestaetige(w.z, w.u, v.id, 'Mara', wie), `Müll ${i}`);
    L.rueckblick(w.z, e);
    assert.equal(bild(w.z.regeln), regeln, `Müll ${i}`);
    w.ok();
  }
  const leer: Record<string, unknown> = {};
  assert.deepEqual([leer.verschmutzt, leer.team, leer.klasse, (Object.prototype as Record<string, unknown>).verschmutzt], [undefined, undefined, undefined, undefined]);
});

test('Terminal übersteht kaputte Texte: kein Absturz, Text gekürzt, Regeln unberührt', async () => {
  const w = neueWelt();
  const regeln = bild(w.z.regeln);
  for (const roh of [5, null, undefined, {}, [], ['Bei WLAN?'], 'x'.repeat(1_000_000), `Bei WLAN-Problemen ${'sehr '.repeat(200_000)} oft: Router neu starten`, '\u0000', '?', '???', '   ', '\n\n', '__proto__', 'constructor', '"; DROP TABLE regeln; --', '<script>alert(1)</script> bei WLAN: Router neu starten', '🙂 bei WLAN geht nicht: Router neu starten']) {
    try {
      const e = await terminal(w.z, w.u, 'Mara', roh as never);
      assert.ok(e.text.length <= 500 && ['vorschlag', 'antwort', 'unklar'].includes(e.art));
    } catch (e) {
      assert.ok(e instanceof Regelverstoss, `${String(roh).slice(0, 40)}: ${(e as Error).stack}`);
    }
    assert.equal(bild(w.z.regeln), regeln);
    assert.ok(w.z.vorschlaege.every((v) => v.status === 'offen' && (v.anweisung ?? '').length <= 500));
    w.ok();
  }
  for (let i = 0; i < 60; i++) await terminal(w.z, w.u, 'Mara', 'Was ist offen?');
  assert.ok(w.z.terminal.length <= 40);
  assert.equal(new Set(w.z.terminal.map((e) => e.id)).size, w.z.terminal.length);
  w.ok();
});

test('Regel mit Schalt-Schritt in einer Wohnung ohne Steckdose: bricht ab, geht ans Team, zählt nicht gegen die Regel', async () => {
  const w = neueWelt();
  await A.gastSchreibt(w.z, w.u, 'BC', 'Das WLAN geht nicht');
  const [f, r] = [letzterFall(w, 'BC'), regel(w, 'R-1')];
  assert.deepEqual(f.anwendungen.map((a) => [a.regelId, a.ausgang]), [['R-1', 'abgebrochen']]);
  assert.deepEqual([r.erfolge, r.fehlschlaege, r.offen, f.status, w.schaltungen.length], [11, 1, 0, 'beim_team', 0]);
  w.ok();
  // Eine diktierte Licht-Regel schaltet nur, was es gibt, und nie ein unbekanntes Gerät.
  const e = L.leseEntwurf({ ...PIEPT, schritte: [{ art: 'schalten', geraet: 'herd', aktion: 'an' }, { art: 'schalten', geraet: 'licht', aktion: 'explodieren' }, { art: 'schalten', geraet: 'licht', aktion: 'an' }] });
  assert.deepEqual(e.schritte, [{ art: 'schalten', geraet: 'licht', aktion: 'an' }]);
});

// =====================================================================================================
// E. Terminal: Frage oder Anweisung
// =====================================================================================================

test('Terminal-Fragen erzeugen nie einen Vorschlag', async () => {
  const w = neueWelt();
  await A.gastSchreibt(w.z, w.u, 'BB', 'Das WLAN geht nicht');
  const stand = bild({ ...w.z, terminal: [] });
  for (const s of ['Warum hast du in Wohnung 7 so entschieden?', 'Was ist offen?', 'Was sagt R-1?', 'Was war bei F-9?', 'was war bei T-41', 'wie viele ohne Mensch?', 'hilfe', 'Bei WLAN-Problemen immer zuerst Router neu starten?', 'Soll ich bei Spülmaschine E24 das Sieb reinigen?', 'Wieso startet der Router bei WLAN-Problemen neu', 'Zeig mir die Regel für die Spülmaschine E24', 'Erklär mir, warum bei WLAN geht nicht der Router neu startet', 'Wann wird bei Handtüchern die Reinigung geschickt', 'Welche Regel gilt, wenn die Waschmaschine piept', 'Wer hat R-1 bestätigt', 'Wo steht die Regel für Handtücher']) {
    const e = await terminal(w.z, w.u, 'Mara', s);
    assert.notEqual(e.art, 'vorschlag', s);
    assert.equal(e.vorschlagId, undefined, s);
    assert.equal(bild({ ...w.z, terminal: [] }), stand, `„${s}“ hat mehr als das Terminal-Protokoll verändert`);
  }
  w.ok();
});

test('Terminal-Frage: Die Antwort stützt sich auf den richtigen Fall und dessen Protokoll', async () => {
  const w = neueWelt();
  await A.gastSchreibt(w.z, w.u, 'BB', 'Das WLAN geht nicht');
  w.weiter(2);
  await A.gastSchreibt(w.z, w.u, 'BA', 'Die Waschmaschine piept');
  const [fb, fa] = [letzterFall(w, 'BB'), letzterFall(w, 'BA')];
  for (const [frage, fall] of [
    ['Warum hast du in Wohnung 7 so entschieden?', fb],
    ['Warum hast du bei Jonas so entschieden?', fb],
    [`Was war bei ${fb.id}?`, fb],
    ['Was war in Kastanienallee 12, Wohnung 3 los?', fa],
    ['Warum hast du bei Lena Brandt so entschieden?', fa],
    [`was war bei ${fa.ticketId}`, fa],
  ] as const) {
    const e = await terminal(w.z, w.u, 'Mara', frage);
    assert.equal(e.art, 'antwort', frage);
    assert.equal(e.bezug?.[0], fall.id, frage);
    assert.ok(e.zeilen[0].includes(fall.text), frage);
    for (const p of fall.protokoll) for (const b of p.begruendung) assert.ok(e.zeilen.some((x) => x.trim() === b), `${frage}: Begründung „${b}“ fehlt`);
    assert.deepEqual(e.bezug!.filter((x) => x.startsWith('R-')), [...new Set(fall.anwendungen.map((a) => a.regelId))], frage);
  }
  const r1 = await terminal(w.z, w.u, 'Mara', 'Was sagt R-1?');
  assert.deepEqual(r1.bezug, ['R-1']);
  assert.match(r1.zeilen[0], /R-1 v1, aktiv, Vertrauen 88 % \(11 Erfolge, 1 Fehlschläge, 1 offen\)/);
  w.ok();
});

test('Kein halbleerer Vorschlag: Was das Terminal vorschlägt, ist vollständig oder gesperrt', async () => {
  const w = neueWelt();
  const regeln = bild(w.z.regeln);
  const saetze = ['Immer freundlich sein', 'Router neu starten', 'Bitte', 'Bei Spülmaschine E24:', 'Bei Spülmaschine E24: ...', 'Spülmaschine blinkt', 'asdf qwer', 'Bei Problemen sofort helfen', '!!!', 'Licht an', 'Bei WLAN: Router neu starten', 'Technik schicken', 'Wenn etwas kaputt ist, Technik schicken', 'Bei Lärm: Ohrstöpsel liegen im Flur', 'Wenn der Gast später auschecken will, an den Gästeservice geben', 'Bei Buchung an Gästeservice weiterleiten', 'Bei Bosch Spülmaschine E24 das Sieb reinigen', 'Wenn die Waschmaschine piept: ;;; ', 'Wenn die Waschmaschine piept:    ', 'Wenn die Waschmaschine piept, dann', 'Bei Spülmaschine E24, , ,', 'Wenn Handtücher fehlen, direkt an die Reinigung geben', 'Heizung kalt in Kastanienallee 12, Wohnung 7: sofort Technik schicken, dringend'];
  let vorschlaege = 0;
  for (const s of saetze) {
    const vorher = w.z.vorschlaege.length;
    const e = await terminal(w.z, w.u, 'Mara', s);
    assert.equal(w.z.vorschlaege.length, vorher + (e.art === 'vorschlag' ? 1 : 0), s);
    if (e.art !== 'vorschlag') continue;
    vorschlaege++;
    const v = w.z.vorschlaege.at(-1)!;
    const x = v.entwurf;
    assert.ok(x.schritte.length > 0 && x.schritte.every((t) => t.art !== 'anleitung' || /[a-zäöü]{2}/i.test(t.text)), `${s}: Schritte ${bild(x.schritte)}`);
    assert.ok(x.gastText.trim().length > 0, s);
    assert.ok(typeof x.team === 'string' && Object.hasOwn(TEAMS, x.team) && x.team !== 'notdienst', s);
    assert.notEqual(x.ausloeser.klasse, 'unbekannt', s);
    assert.equal(v.pruefung.gesperrt, L.validiere(x), s);
    if (v.pruefung.gesperrt) verboten(() => L.bestaetige(w.z, w.u, v.id, 'Mara'), s);
  }
  assert.ok(vorschlaege >= 6, `nur ${vorschlaege} Vorschläge, der Test prüft zu wenig`);
  assert.equal(bild(w.z.regeln), regeln);
  w.ok();
});

test('Ort in der Anweisung: Haus und Wohnung in üblichen Schreibweisen', async () => {
  const w = neueWelt();
  const ort = async (s: string) => {
    const e = await terminal(w.z, w.u, 'Mara', s);
    assert.equal(e.art, 'vorschlag', s);
    return w.z.vorschlaege.at(-1)!.entwurf.bedingungen.filter((b) => b.feld !== 'marke');
  };
  const ka12 = [{ feld: 'haus', wert: 'Kastanienallee 12' }];
  assert.deepEqual(await ort('Bei WLAN-Problemen im Haus Kastanienallee 12 immer zuerst Router neu starten'), ka12);
  assert.deepEqual(await ort('Bei WLAN-Problemen in   KASTANIENALLEE   12 immer zuerst Router neu starten'), ka12);
  assert.deepEqual(await ort('Bei WLAN-Problemen in der kastanienallee 12 immer zuerst Router neu starten'), ka12);
  assert.deepEqual(await ort('Bei WLAN-Problemen in Kastanienallee 12, Wohnung 7 immer zuerst Router neu starten'), [{ feld: 'wohnung', wert: 'b' }]);
  assert.deepEqual(await ort('Bei WLAN-Problemen in Wohnung 7 immer zuerst Router neu starten'), [{ feld: 'wohnung', wert: 'b' }]);
  assert.deepEqual(await ort('Wenn die Waschmaschine piept in Wohnung 3, Tür fest zudrücken und neu starten'), [{ feld: 'wohnung', wert: 'a' }]);
  assert.deepEqual(await ort('Wenn die Spülmaschine blinkt in der Weserstraße 41: Tür fest zudrücken'), [{ feld: 'haus', wert: 'Weserstraße 41' }]);
  assert.deepEqual(await ort('Wenn die Spülmaschine blinkt in der Weserstrasse 41: Tür fest zudrücken'), [{ feld: 'haus', wert: 'Weserstraße 41' }]);
  assert.deepEqual(await ort('Wenn die Spülmaschine blinkt in Wohnung 2: Tür fest zudrücken'), [{ feld: 'wohnung', wert: 'c' }]);
  assert.deepEqual(await ort('Wenn die Spülmaschine blinkt: Tür fest zudrücken'), []);
  w.ok();
});

test('Sprachmodell als Lückenfüller im Terminal: Müll, Absturz und Notdienst richten nichts an', async () => {
  const gut = { merkmale: { klasse: 'geraet', geraet: 'kuehlschrank', symptome: ['bleibt_warm'] }, schritte: ['Regler höher drehen.'] };
  const antworten: unknown[] = [null, undefined, 5, 'text', [], {}, { merkmale: null }, { merkmale: 5, schritte: 5, gastText: 5, team: 5 }, { merkmale: { klasse: 'quatsch', geraet: 'warpkern', symptome: 7 }, schritte: ['Hebel umlegen.'] }, { ...gut, team: 'notdienst' }, { ...gut, team: '__proto__', gastText: 7 }, { ...gut, schritte: [5, null, '', '  ', {}] }, { ...gut, schritte: [] }, { ...gut, merkmale: { ...gut.merkmale, fehlercode: 'kaputt', marke: 7 } }, gut, 'wirft'];
  let vorschlaege = 0;
  for (const [i, antwort] of antworten.entries()) {
    const w = neueWelt();
    const regeln = bild(w.z.regeln);
    w.u.leseAnweisung = async () => {
      if (antwort === 'wirft') throw new Error('Netz weg');
      return antwort as never;
    };
    const e = await terminal(w.z, w.u, 'Mara', 'Immer freundlich sein');
    for (const v of w.z.vorschlaege) {
      vorschlaege++;
      assert.ok(typeof v.entwurf.team === 'string' && Object.hasOwn(TEAMS, v.entwurf.team) && v.entwurf.team !== 'notdienst', `Antwort ${i}: Team ${bild(v.entwurf.team)}`);
      assert.ok(v.entwurf.schritte.length > 0 && v.entwurf.gastText.trim(), `Antwort ${i}`);
      assert.equal(v.status, 'offen');
    }
    assert.equal(w.z.vorschlaege.length, e.art === 'vorschlag' ? 1 : 0, `Antwort ${i}`);
    assert.equal(bild(w.z.regeln), regeln, `Antwort ${i}`);
    w.ok();
  }
  assert.ok(vorschlaege >= 3, `nur ${vorschlaege} Vorschläge über das Sprachmodell, der Test prüft zu wenig`);
});

// =====================================================================================================
// F. Rückblick
// =====================================================================================================

test('Rückblick und Vorab-Prüfung ändern nichts, egal mit welchem Entwurf', async () => {
  const w = await weltMitFaellen();
  diktiere(w, PIEPT);
  const vorher = bild(w.z);
  for (const roh of [...MUELL, SIEB, PIEPT, ...w.z.regeln.map(entwurf)]) {
    const e = L.leseEntwurf(roh);
    for (const ausser of [undefined, 'R-1', 'R-2', 'R-3', 'gibt-es-nicht', '__proto__', 'NEU']) {
      const rb = L.rueckblick(w.z, e, ausser);
      assert.ok(rb.greift + rb.konflikte <= rb.treffer.length && rb.treffer.length <= rb.geprueft && rb.geprueft === 11);
      rb.treffer.length = 0; // das Ergebnis gehört dem Aufrufer, nicht dem Zustand
    }
    for (const id of ['R-1', 'R-2', 'R-3']) L.pruefeAenderung(w.z, id, roh);
    L.pruefe(w.z, e);
  }
  assert.equal(bild(w.z), vorher);
  w.ok();
});

test('Rückblick sagt die Wahrheit: Trefferlisten stimmen für Marke, Wohnung, Haus, Notfall und Fälle ohne Merkmale', async () => {
  const w = await weltMitFaellen();
  assert.deepEqual(w.z.faelle.slice(8).map((f) => [f.id, f.wohnungId, f.merkmale.klasse, f.notfall]), [['F-9', 'a', 'geraet', undefined], ['F-10', 'c', 'geraet', undefined], ['F-11', 'b', 'geraet', undefined], ['F-12', 'a', 'unbekannt', undefined], ['F-13', 'b', 'geraet', 'gas']]);
  const E = (a: unknown, b: unknown[] = [], rest: object = {}) => L.leseEntwurf({ ...SIEB, ausloeser: a, bedingungen: b, ...rest });
  const liste = (e: Entwurf, ausser?: string) => L.rueckblick(w.z, e, ausser).treffer.map((t) => `${t.fallId}:${t.dann}`);
  const selbst = 'der Agent antwortet selbst';
  assert.deepEqual(liste(E(E24_AUSLOESER)), [`F-10:${selbst}`, `F-9:${selbst}`]); // neueste zuerst
  assert.deepEqual(liste(E(E24_AUSLOESER, [{ feld: 'marke', wert: 'Bosch' }])), [`F-9:${selbst}`]);
  assert.deepEqual(liste(E(E24_AUSLOESER, [{ feld: 'marke', wert: ' bOSCH ' }])), [`F-9:${selbst}`]);
  assert.deepEqual(liste(E(E24_AUSLOESER, [{ feld: 'marke', wert: 'Miele' }])), [`F-10:${selbst}`]);
  assert.deepEqual(liste(E(E24_AUSLOESER, [{ feld: 'marke', wert: 'Siemens' }])), []);
  assert.deepEqual(liste(E(E24_AUSLOESER, [{ feld: 'wohnung', wert: 'c' }])), [`F-10:${selbst}`]);
  assert.deepEqual(liste(E(E24_AUSLOESER, [{ feld: 'wohnung', wert: 'b' }])), []);
  assert.deepEqual(liste(E(E24_AUSLOESER, [{ feld: 'haus', wert: 'kastanienallee 12' }])), [`F-9:${selbst}`]);
  assert.deepEqual(liste(E(E24_AUSLOESER, [{ feld: 'haus', wert: 'Weserstraße 41' }])), [`F-10:${selbst}`]);
  assert.deepEqual(liste(E(E24_AUSLOESER, [{ feld: 'haus', wert: 'Kastanienallee 12' }, { feld: 'marke', wert: 'Miele' }])), []);
  assert.deepEqual(liste(E({ klasse: 'geraet', geraet: 'spuelmaschine', symptome: ['blinkt'] })), [`F-11:${selbst}`]);
  assert.deepEqual(liste(E({ klasse: 'geraet', geraet: 'spuelmaschine', fehlercode: 'E15', symptome: [] })), []);
  assert.deepEqual(liste(E(E24_AUSLOESER, [], { schritte: [{ art: 'ticket', titel: 'Techniker schicken' }], team: 'vor_ort' })), [`F-10:geht direkt an ${TEAMS.vor_ort}`, `F-9:geht direkt an ${TEAMS.vor_ort}`]);
  // Notfall-Fall (Therme riecht nach Gas) und Fall ohne Merkmale tauchen nie auf, auch wenn der Auslöser passen würde.
  assert.deepEqual(liste(E({ klasse: 'geraet', geraet: 'therme', symptome: ['riecht'] })), []);
  assert.deepEqual(liste(E({ klasse: 'unbekannt', symptome: [] })), []);
  const rb = L.rueckblick(w.z, E(E24_AUSLOESER));
  assert.deepEqual([rb.geprueft, rb.greift, rb.konflikte], [11, 2, 0]); // 8 aus der Vorgeschichte, dazu F-9, F-10, F-11
  assert.deepEqual(rb.treffer.map((t) => [t.wohnung, t.damals, t.neu]), [['Weserstraße 41, Wohnung 2', 'noch offen', true], ['Kastanienallee 12, Wohnung 3', 'noch offen', true]]);
  // Raster aus Auslösern und Bedingungen gegen die eigene Rechnung.
  const gezaehlt = w.z.faelle.filter((f) => !f.notfall && f.merkmale.klasse !== 'unbekannt');
  let verglichen = 0;
  for (const a of [E24_AUSLOESER, { klasse: 'geraet', geraet: 'spuelmaschine', symptome: ['blinkt'] }, { klasse: 'wlan', geraet: 'router', symptome: ['geht_nicht'] }, { klasse: 'wlan', geraet: 'router', symptome: ['langsam'] }, { klasse: 'ausstattung', symptome: [] }, { klasse: 'geraet', geraet: 'therme', fehlercode: 'F28', symptome: [] }, { klasse: 'geraet', geraet: 'waschmaschine', symptome: ['piept'] }]) {
    for (const b of [[], [{ feld: 'marke', wert: 'Bosch' }], [{ feld: 'marke', wert: 'vaillant' }], [{ feld: 'wohnung', wert: 'a' }], [{ feld: 'wohnung', wert: 'zzz' }], [{ feld: 'haus', wert: 'KASTANIENALLEE 12' }], [{ feld: 'haus', wert: 'Weserstraße 41' }, { feld: 'marke', wert: 'Miele' }]]) {
      const e = E(a, b, { schritte: [{ art: 'ticket', titel: 'Einsatz' }] });
      const soll = gezaehlt.filter((f) => passtSelbst(e, f, w.z.wohnungen.find((x) => x.id === f.wohnungId)!)).map((f) => f.id).reverse();
      assert.deepEqual(L.rueckblick(w.z, e).treffer.map((t) => t.fallId), soll, bild({ a, b }));
      verglichen += soll.length;
    }
  }
  assert.ok(verglichen > 15, `nur ${verglichen} Treffer verglichen`);
});

test('Rückblick hält, was er verspricht: Nach der Bestätigung antwortet der Agent genau dort selbst', async () => {
  const w = neueWelt();
  await A.gastSchreibt(w.z, w.u, 'BA', 'Die Spülmaschine zeigt E24'); // F-9, Bosch, geht ans Team
  const e = L.leseEntwurf({ ...SIEB, bedingungen: [{ feld: 'marke', wert: 'Bosch' }] });
  const rb = L.rueckblick(w.z, e);
  assert.deepEqual(rb.treffer.map((t) => [t.fallId, t.dann, t.damals]), [['F-9', 'der Agent antwortet selbst', 'noch offen']]);
  const r = L.bestaetige(w.z, w.u, diktiere(w, e).id, 'Mara');
  w.weiter(3);
  await A.gastSchreibt(w.z, w.u, 'BB', 'Die Spülmaschine zeigt E24'); // gleiche Meldung, Bosch: Regel greift wie angekündigt
  const fb = letzterFall(w, 'BB');
  assert.deepEqual([fb.anwendungen.map((a) => a.regelId), fb.status, fb.ticketId], [[r.id], 'wartet_auf_rueckmeldung', undefined]);
  assert.ok(w.z.gespraeche.BB.nachrichten.some((n) => n.von === 'agent' && n.text.includes('Das Sieb ist zu.')));
  await A.gastSchreibt(w.z, w.u, 'BC', 'Die Spülmaschine zeigt E24'); // Miele: Rückblick mit Marke Bosch hätte hier nicht gegriffen
  const fc = letzterFall(w, 'BC');
  assert.deepEqual([fc.anwendungen.length, fc.status], [0, 'beim_team']);
  w.ok();
});

test('Rückblick: stillgelegte Regeln konkurrieren nicht, die geänderte Regel konkurriert nicht mit sich selbst', () => {
  const w = neueWelt();
  const anders = L.leseEntwurf({ ...entwurf(regel(w, 'R-1')), schritte: [{ art: 'anleitung', text: 'Stecker vom Router ziehen und wieder einstecken.' }] });
  const kurz = (rb: L.Rueckblick) => [rb.treffer.map((t) => t.fallId), rb.greift, rb.konflikte, rb.treffer.map((t) => t.neu)];
  assert.deepEqual(kurz(L.rueckblick(w.z, anders)), [['F-5', 'F-1'], 0, 2, [false, false]]); // gegen die lebende R-1: Gleichstand
  assert.deepEqual(kurz(L.rueckblick(w.z, anders, 'R-1')), [['F-5', 'F-1'], 2, 0, [false, false]]); // als Änderung von R-1: dort half R-1 schon ohne Menschen
  L.legeStill(w.z, w.u, 'R-1', 'Mara');
  assert.deepEqual(kurz(L.rueckblick(w.z, anders)), [['F-5', 'F-1'], 2, 0, [true, true]]);
  w.ok();
});

// =====================================================================================================
// BEFUNDE (rot). Schwerster zuerst.
// =====================================================================================================

// BEFUND: leseEntwurf übernimmt `team` roh (lernen.ts:200). validiere prüft mit Object.hasOwn(TEAMS, e.team) und e.team === 'notdienst':
// Eine Liste ["notdienst"] wird beim ersten zu "notdienst" umgewandelt (gültig), beim zweiten ist sie ungleich dem Text (nicht gesperrt).
// Die Regel wird aktiv, der Agent legt danach Tickets beim Notdienst an. Über HTTP erreichbar, weil JSON Listen kennt.
test('BEFUND 1a: Handänderung mit team ["notdienst"] wird angenommen, der Agent legt danach Tickets beim Notdienst an', async () => {
  const w = neueWelt();
  const r = regel(w, 'R-2');
  const fehler = versuche(() => L.aendereRegel(w.z, w.u, 'R-2', { ...entwurf(r), team: ['notdienst'] }, 'Mara'));
  await A.gastSchreibt(w.z, w.u, 'BA', 'Es fehlen Handtücher');
  const t = w.z.tickets.at(-1);
  assert.ok(fehler instanceof Regelverstoss, `angenommen: R-2 v${r.version} mit Team ${bild(r.team)}; Ticket ${t?.id} liegt bei ${bild(t?.team)}; verstoesse meldet ${bild(verstoesse(w.z))}`);
});

// BEFUND: derselbe Fehler über "Vorschlag ändern" und Bestätigen.
test('BEFUND 1b: Vorschlag mit team ["notdienst"] gilt als bestätigbar und wird eine aktive Regel', () => {
  const w = neueWelt();
  const v = diktiere(w, SIEB);
  L.aendereVorschlag(w.z, v.id, { ...SIEB, team: ['notdienst'] });
  const fehler = versuche(() => L.bestaetige(w.z, w.u, v.id, 'Mara'));
  const r = w.z.regeln.at(-1)!;
  assert.ok(v.pruefung.gesperrt && fehler instanceof Regelverstoss, `Prüfung: ${bild(v.pruefung)}; entstanden: ${r.id} ${r.status} mit Team ${bild(r.team)}`);
});

// BEFUND: derselbe Fehler über das Sprachmodell im Terminal (anweisung.ts:112): Object.hasOwn(TEAMS, llm.team) und llm.team !== 'notdienst'.
// Der Gemini-Adapter lässt nur Text durch, der Kern selbst aber nicht.
test('BEFUND 1c: Sprachmodell liefert team ["notdienst"], der Terminal-Vorschlag übernimmt es und ist bestätigbar', async () => {
  const w = neueWelt();
  w.u.leseAnweisung = async () => ({ merkmale: { klasse: 'geraet', geraet: 'kuehlschrank', symptome: ['bleibt_warm'] }, schritte: ['Regler höher drehen.'], team: ['notdienst'] }) as never;
  await terminal(w.z, w.u, 'Mara', 'Immer freundlich sein');
  const v = w.z.vorschlaege.at(-1)!;
  assert.ok(typeof v.entwurf.team === 'string' && v.entwurf.team !== 'notdienst', `Team im Vorschlag: ${bild(v.entwurf.team)}, gesperrt: ${bild(v.pruefung.gesperrt)}`);
});

// BEFUND: fehlende Invariante. verstoesse prüft r.team === 'notdienst' und validiere, beides lässt eine Liste durch.
test('BEFUND 1d: verstoesse bemerkt eine Regel nicht, deren Team kein Text ist', () => {
  const w = neueWelt();
  (regel(w, 'R-2') as { team: unknown }).team = ['notdienst'];
  assert.notDeepEqual(verstoesse(w.z), [], 'Regel R-2 mit Team ["notdienst"] gilt als in Ordnung');
});

// BEFUND: gleiche Ursache, andere Regel verletzt: team ["technik"] ist inhaltlich dasselbe wie "technik", erzeugt aber eine neue Version
// ("Team: Technik → Technik") und setzt die Zähler von 11/1 auf 0/0.
test('BEFUND 2: team ["technik"] statt "technik" erzeugt eine neue Version ohne inhaltlichen Unterschied', () => {
  const w = neueWelt();
  const r = regel(w, 'R-1');
  const fehler = versuche(() => L.aendereRegel(w.z, w.u, 'R-1', { ...entwurf(r), team: ['technik'] }, 'Mara'));
  assert.ok(fehler instanceof Regelverstoss, `R-1 v${r.version}, Zähler ${r.erfolge}/${r.fehlschlaege}, Änderung: ${r.aenderung?.text}`);
});

// BEFUND: Verneinung wird überlesen (anweisung.ts:98, ROUTER_NEU ohne Blick auf "nie", "nicht", "kein"). Der Vorschlag sagt das Gegenteil der Anweisung.
test('BEFUND 3: "nie den Router neu starten" wird zum Vorschlag, den Router neu zu starten', async () => {
  const w = neueWelt();
  const falsch: string[] = [];
  for (const s of ['Bei WLAN-Problemen in Kastanienallee 12 nie den Router neu starten', 'Bei WLAN-Problemen in Kastanienallee 12 den Router nicht neu starten', 'Wenn das WLAN langsam ist: auf keinen Fall den Router neu starten']) {
    const e = await terminal(w.z, w.u, 'Mara', s);
    const v = e.vorschlagId ? w.z.vorschlaege.at(-1) : undefined;
    if (v?.entwurf.schritte.some((x) => x.art === 'schalten')) falsch.push(`„${s}“ => ${bild(v.entwurf.schritte[0])}`);
  }
  assert.deepEqual(falsch, []);
});

// BEFUND: Ein genannter Ort, den es nicht gibt, fällt still weg (anweisung.ts:82-84). Der Vorschlag gilt dann überall
// und steht als Widerspruch zu R-1 da; mit "ersetzen" würde R-1 für alle Häuser ersetzt.
test('BEFUND 4: Anweisung mit unbekanntem Haus oder unbekannter Wohnung wird zum Vorschlag, der überall gilt', async () => {
  const w = neueWelt();
  const falsch: string[] = [];
  for (const s of ['Bei WLAN-Problemen in Haus Musterweg 99 immer zuerst Stecker ziehen', 'Bei WLAN-Problemen in Haus KA12 immer zuerst Stecker ziehen', 'Bei WLAN-Problemen in Wohnung 9 immer zuerst Stecker ziehen', 'Bei WLAN-Problemen in der Weserstr. 41 immer zuerst Stecker ziehen']) {
    const e = await terminal(w.z, w.u, 'Mara', s);
    const v = e.vorschlagId ? w.z.vorschlaege.at(-1) : undefined;
    // Richtig wäre: nachfragen (unklar) oder der Ort als Bedingung.
    if (v && !v.entwurf.bedingungen.some((b) => b.feld === 'haus' || b.feld === 'wohnung')) falsch.push(`„${s}“ => ${e.zeilen.find((x) => x.startsWith('Gilt'))}; Widerspruch zu ${bild(v.pruefung.widersprueche)}`);
  }
  assert.deepEqual(falsch, []);
});

// BEFUND: findeOrt prüft das Haus vor "Wohnung N" (anweisung.ts:25-31). Steht die Wohnung vor dem Hausnamen, gilt die Regel fürs ganze Haus.
test('BEFUND 5a: "in Wohnung 7 der Kastanienallee 12" wird zur Bedingung Haus statt Wohnung 7', async () => {
  const w = neueWelt();
  await terminal(w.z, w.u, 'Mara', 'Wenn die Waschmaschine piept in Wohnung 7 der Kastanienallee 12, Tür fest zudrücken');
  assert.deepEqual(w.z.vorschlaege.at(-1)?.entwurf.bedingungen, [{ feld: 'wohnung', wert: 'b' }]);
});

// BEFUND: gleiche Ursache bei Fragen: Die Antwort erklärt den jüngsten Fall im Haus, nicht den in Wohnung 7.
test('BEFUND 5b: Frage nach "Wohnung 7 der Kastanienallee 12" wird mit dem Fall aus Wohnung 3 beantwortet', async () => {
  const w = neueWelt();
  await A.gastSchreibt(w.z, w.u, 'BB', 'Das WLAN geht nicht'); // Wohnung 7
  w.weiter(2);
  await A.gastSchreibt(w.z, w.u, 'BA', 'Die Waschmaschine piept'); // Wohnung 3
  const e = await terminal(w.z, w.u, 'Mara', 'Warum hast du in Wohnung 7 der Kastanienallee 12 so entschieden?');
  assert.equal(e.bezug?.[0], letzterFall(w, 'BB').id, `Antwort: ${e.zeilen[0]}`);
});

// BEFUND: Haus- und Wohnungsname werden als Teilstring gesucht (anweisung.ts:24 und 27, n.includes).
// "Kastanienallee 120" trifft Haus Kastanienallee 12, "Wohnung 31" trifft Wohnung 3.
test('BEFUND 6: Hausnummer 120 trifft Haus 12, Wohnung 31 trifft Wohnung 3', () => {
  const w = neueWelt();
  const falsch: string[] = [];
  for (const s of ['Bei WLAN-Problemen in Kastanienallee 120 immer zuerst Router neu starten', 'Bei WLAN-Problemen in Kastanienallee 12, Wohnung 31 immer zuerst Router neu starten', 'Bei WLAN-Problemen in Weserstraße 411 immer zuerst Router neu starten']) {
    const ort = findeOrt(w.z, norm(s));
    if (ort.wohnung || ort.haus) falsch.push(`„${s}“ => ${ort.wohnung?.name ?? `Haus ${ort.haus}`}`);
  }
  assert.deepEqual(falsch, []);
});

// BEFUND: Eine Frage gilt nur als Frage, wenn sie ein Fragezeichen hat oder mit dem Fragewort beginnt (anweisung.ts:209 und 218).
// Sonst wird sie zur Anweisung, und das Fragewort landet als Schritt für den Gast im Vorschlag.
test('BEFUND 7: Frage ohne Fragezeichen mit Fragewort in der Mitte wird zum Regel-Vorschlag', async () => {
  const w = neueWelt();
  const falsch: string[] = [];
  for (const s of ['Die Spülmaschine in Wohnung 7 blinkt, warum hast du so entschieden', 'Spülmaschine E24 in Wohnung 3: was hast du gemacht', 'Wenn das WLAN nicht geht, wieso startest du dann den Router neu']) {
    const e = await terminal(w.z, w.u, 'Mara', s);
    if (e.art === 'vorschlag') falsch.push(`„${s}“ => Schritte ${bild(w.z.vorschlaege.at(-1)!.entwurf.schritte)}`);
  }
  assert.deepEqual(falsch, []);
});

// BEFUND: rueckblick baut die Probe-Regel mit ausnahmen: [] (lernen.ts:466), auch wenn eine bestehende Regel geändert wird.
// Die Ausnahmen bleiben bei einer Handänderung aber stehen (neueVersion fasst sie nicht an). Der Rückblick verspricht Treffer, die es nicht gibt.
test('BEFUND 8: Rückblick einer Handänderung ignoriert die Ausnahmen der Regel und meldet Fälle, in denen sie nicht greift', async () => {
  const w = neueWelt();
  await A.gastSchreibt(w.z, w.u, 'BB', 'Das WLAN geht nicht');
  const f = letzterFall(w, 'BB');
  A.agentUeberstimmen(w.z, w.u, f.id, 'Mara', 'ausnahme'); // R-1 gilt nicht mehr in Wohnung 7
  const r = regel(w, 'R-1');
  assert.deepEqual(r.ausnahmen.map((x) => x.wohnungId), ['b']);
  const e = L.leseEntwurf({ ...entwurf(r), gastText: 'Ich starte den Router neu.' });
  const rb = L.rueckblick(w.z, e, 'R-1');
  L.aendereRegel(w.z, w.u, 'R-1', e, 'Mara');
  const greiftWirklich = passung(r, f.merkmale, w.z.wohnungen.find((x) => x.id === 'b')!).passt;
  assert.deepEqual([r.version, greiftWirklich], [2, false]);
  assert.equal(rb.treffer.some((t) => t.fallId === f.id), greiftWirklich, `Rückblick: ${bild(rb.treffer.find((t) => t.fallId === f.id))}`);
});

// BEFUND: rueckblick rechnet nur mit dem Abgleich. Dass ein Schalt-Schritt in einer Wohnung ohne Steckdose abbricht und der Fall
// ans Team geht (ablauf.ts:286-290), weiß er nicht. Er meldet "der Agent antwortet selbst" und zählt den Fall unter "greift".
test('BEFUND 9: Rückblick meldet "der Agent antwortet selbst" für eine Wohnung ohne Router-Steckdose, in der die Regel abbricht', async () => {
  const w = neueWelt();
  await A.gastSchreibt(w.z, w.u, 'BC', 'Das WLAN geht nicht'); // Weserstraße: keine Router-Steckdose
  const f = letzterFall(w, 'BC');
  assert.deepEqual([f.anwendungen.map((a) => a.ausgang), f.status], [['abgebrochen'], 'beim_team']); // so lief es wirklich
  const rb = L.rueckblick(w.z, L.leseEntwurf({ ...entwurf(regel(w, 'R-1')), gastText: 'Ich starte den Router neu.' }), 'R-1');
  const t = rb.treffer.find((x) => x.fallId === f.id);
  assert.notEqual(t?.dann, 'der Agent antwortet selbst', `Rückblick: ${bild(t)}, greift ${rb.greift}`);
});

// BEFUND: validiere kennt "Eine Marke braucht ein Gerät", aber nicht dasselbe für den Fehlercode (lernen.ts:83).
// Die Regel "Ausstattung mit Fehlercode E1" wird aktiv; wer danach Handtücher meldet, wird nach einem Fehlercode gefragt.
test('BEFUND 10: Fehlercode ohne Gerät wird angenommen, der Gast mit fehlenden Handtüchern wird nach einem Fehlercode gefragt', async () => {
  const w = neueWelt();
  const r = regel(w, 'R-2');
  const fehler = versuche(() => L.aendereRegel(w.z, w.u, 'R-2', { ...entwurf(r), ausloeser: { klasse: 'ausstattung', fehlercode: 'E1', symptome: [] } }, 'Mara'));
  await A.gastSchreibt(w.z, w.u, 'BA', 'Es fehlen Handtücher');
  assert.ok(fehler instanceof Regelverstoss, `angenommen: R-2 v${r.version} ${bild(r.ausloeser)}; der Gast bekommt: „${w.agent('BA')}“`);
});

// BEFUND: Weder validiere noch pruefe gleichen Wohnung und Haus mit dem Bestand ab. Ein Tippfehler macht aus einer Regel mit
// 12 Anwendungen eine tote Regel, ohne Fehler und ohne Hinweis. (Der Rückblick zeigt dann nur "0 Treffer".)
test('BEFUND 11: Handänderung auf ein Haus oder eine Wohnung, die es nicht gibt, wird ohne Fehler und ohne Hinweis angenommen', () => {
  const w = neueWelt();
  const falsch: string[] = [];
  for (const b of [{ feld: 'haus', wert: 'Kastanienalle 12' }, { feld: 'wohnung', wert: 'zzz' }, { feld: 'wohnung', wert: 'Kastanienallee 12, Wohnung 7' }]) {
    const p = L.pruefeAenderung(w.z, 'R-1', { ...entwurf(regel(w, 'R-1')), bedingungen: [b] });
    if (!p.fehler && !p.pruefung.hinweise.some((h) => /wohnung|haus/i.test(h))) falsch.push(`${b.feld} = ${b.wert}: kein Fehler, Hinweise ${bild(p.pruefung.hinweise)}`);
  }
  assert.deepEqual(falsch, []);
});

// BEFUND: unterschied vergleicht den Auslöser nur über den Anzeigetext von beschreibe (lernen.ts:411-412). Der Wechsel der
// Problemklasse bei gleichem Gerät ist darin unsichtbar: Die Änderung gilt als "nichts geändert" und lässt sich nicht speichern;
// zusammen mit einer anderen Änderung wird sie gespeichert, steht aber nicht im Versionstext.
test('BEFUND 12: Wechsel der Problemklasse bei gleichem Gerät gilt als "nichts geändert" und fehlt im Versionstext', () => {
  const w = neueWelt();
  const e = entwurf(regel(w, 'R-1'));
  const andereKlasse = { ...e, ausloeser: { ...e.ausloeser, klasse: 'geraet' } };
  const p = L.pruefeAenderung(w.z, 'R-1', andereKlasse);
  const mitText = L.pruefeAenderung(w.z, 'R-1', { ...andereKlasse, gastText: 'Neuer Text.' });
  assert.ok(p.aenderungen.length > 0 && mitText.aenderungen.some((a) => a.startsWith('Auslöser')), `allein: fehler „${p.fehler}“, Änderungen ${bild(p.aenderungen)}; mit Text: ${bild(mitText.aenderungen)}`);
});

// BEFUND: Der Abgleich vergleicht Marken ohne Groß-/Kleinschreibung (abgleich.ts klein), unterschied aber nicht.
// "vaillant" statt "Vaillant" ändert nichts am Verhalten, erzeugt aber Version 2 und setzt die Zähler zurück.
test('BEFUND 13: Marke nur in der Schreibweise geändert erzeugt eine neue Version und setzt die Zähler zurück', () => {
  const w = neueWelt();
  const r = regel(w, 'R-3');
  const e = entwurf(r);
  const fehler = versuche(() => L.aendereRegel(w.z, w.u, 'R-3', { ...e, bedingungen: e.bedingungen.map((b) => ({ ...b, wert: b.wert.toLowerCase() })) }, 'Mara'));
  assert.ok(fehler instanceof Regelverstoss, `R-3 v${r.version}, Zähler ${r.erfolge}/${r.fehlschlaege}, Änderung: ${r.aenderung?.text}`);
});

// BEFUND: aendereVorschlag tauscht den ganzen Entwurf, lässt aber gastRueckmeldung "geholfen" stehen (lernen.ts:207-212).
// bestaetige schreibt der Regel dann einen Erfolg gut (lernen.ts:307-310), den eine ganz andere Lösung verdient hat.
// Die Herkunft nennt weiter den alten Fall und den alten Löser.
test('BEFUND 14: Vorschlag nach dem "Ja" des Gastes komplett umgeschrieben, die neue Regel startet trotzdem mit einem Erfolg', async () => {
  const w = neueWelt();
  await A.gastSchreibt(w.z, w.u, 'BA', 'Die Spülmaschine blinkt und zeigt E24');
  const v = (await A.ticketLoesen(w.z, w.u, w.z.tickets.at(-1)!.id, 'Deniz', E24))!;
  w.weiter(1);
  await A.gastSchreibt(w.z, w.u, 'BA', 'Ja, läuft wieder');
  assert.equal(v.gastRueckmeldung, 'geholfen');
  L.aendereVorschlag(w.z, v.id, { ...PIEPT, schritte: [{ art: 'anleitung', text: 'Stecker ziehen.' }], gastText: 'Zieh bitte den Stecker.' });
  const r = L.bestaetige(w.z, w.u, v.id, 'Mara');
  assert.deepEqual([r.erfolge, r.vertrauen], [0, 0.8], `Regel ${r.id} für „Waschmaschine piept“: ${r.erfolge} Erfolg, Vertrauen ${r.vertrauen}, Herkunft Fall ${r.herkunft.fallId}, gelöst von ${r.herkunft.geloestVon}`);
});

// War Befund 15 und 16 (unsichtbare Namen galten als Mensch, Person als Zahl gab TypeError). Seit 15c8172 behoben: mensch() lässt
// nur noch Namen aus PERSONEN durch. Bleibt als Absicherung stehen.
test('Behoben (vorher Befund 15/16): unsichtbare Namen, fremde Namen und Personen als Zahl oder Objekt werden sauber abgelehnt', async () => {
  const w = neueWelt();
  const vorher = bild(w.z);
  for (const p of ['​', '​​', '⁠', '­', 'Agent​', '​System', 'Mara​', 'Hans', 5, {}, ['Mara'], true]) {
    verboten(() => L.aendereRegel(w.z, w.u, 'R-1', { ...entwurf(regel(w, 'R-1')), gastText: 'Neu.' }, p as never), bild(p));
    await assert.rejects(terminal(w.z, w.u, p as never, 'Was ist offen?'), Regelverstoss, bild(p));
    await assert.rejects(terminal(w.z, w.u, p as never, 'Bei Bosch Spülmaschine E24 das Sieb reinigen'), Regelverstoss, bild(p));
  }
  assert.equal(bild(w.z), vorher);
});

// BEFUND: validiere lässt "kritisch" durch (lernen.ts:68-85). Geschützt ist nur, wer vorher durch leseEntwurf läuft.
// schlageAnweisungVor ist exportiert und nimmt einen fertigen Entwurf: Dort gibt es keine zweite Sperre, erst die Invariante schlägt an.
test('BEFUND 17: validiere sperrt die Dringlichkeit "kritisch" nicht', () => {
  const w = neueWelt();
  const e = { ...L.leseEntwurf(SIEB), eskalation: { dringlichkeit: 'kritisch' as const } };
  assert.ok(L.validiere(e), 'validiere hält einen Entwurf mit Dringlichkeit "kritisch" für in Ordnung');
  assert.ok(L.pruefe(w.z, e).gesperrt);
});

// BEFUND: Kein Feld hat eine Längengrenze. Der Server lässt 100 kB durch: Ein Gast-Text mit 90.000 Zeichen wird Regel
// und geht so an jeden Gast, auf den sie passt.
test('BEFUND 18: Gast-Text mit 90.000 Zeichen und 2.000 Schritte werden als Regel angenommen', () => {
  const w = neueWelt();
  const r = regel(w, 'R-1');
  const a = versuche(() => L.aendereRegel(w.z, w.u, 'R-1', { ...entwurf(r), gastText: 'x'.repeat(90_000) }, 'Mara'));
  const b = versuche(() => L.aendereRegel(w.z, w.u, 'R-1', { ...entwurf(r), schritte: Array.from({ length: 2000 }, (_, i) => ({ art: 'anleitung', text: `Schritt ${i}` })) }, 'Mara'));
  assert.ok(a instanceof Regelverstoss && b instanceof Regelverstoss, `R-1 v${r.version}: Gast-Text ${r.gastText.length} Zeichen, ${r.schritte.length} Schritte`);
});

// BEFUND: leseEntwurf macht aus jeder unbekannten Dringlichkeit still "normal" (lernen.ts:201). Bei R-3 (hoch) wird aus einer
// ungültigen Eingabe eine Herabstufung als neue Version, statt einer Ablehnung. Gleiches Muster: unbekannte Merkmale fallen
// still weg und machen den Auslöser breiter.
test('BEFUND 19: ungültige Dringlichkeit stuft eine Regel still von "hoch" auf "normal" herab', () => {
  const w = neueWelt();
  const r = regel(w, 'R-3');
  assert.equal(r.eskalation.dringlichkeit, 'hoch');
  const fehler = versuche(() => L.aendereRegel(w.z, w.u, 'R-3', { ...entwurf(r), eskalation: { dringlichkeit: 'kritisch' } }, 'Mara'));
  assert.ok(fehler instanceof Regelverstoss, `R-3 v${r.version}: ${r.aenderung?.text}`);
});

// BEFUND: "an den Notdienst geben" wird nicht als Übergabe erkannt (TEAMWORT kennt den Notdienst nicht) und nicht abgelehnt.
// Der Satz wird wörtlich zur Anleitung für den Gast, zuständig ist die Reinigung.
test('BEFUND 20: "direkt an den Notdienst geben" wird zur Anleitung für den Gast', async () => {
  const w = neueWelt();
  const e = await terminal(w.z, w.u, 'Mara', 'Wenn Handtücher fehlen, direkt an den Notdienst geben');
  const v = e.vorschlagId ? w.z.vorschlaege.at(-1) : undefined;
  assert.ok(!v?.entwurf.schritte.some((s) => s.art === 'anleitung' && /notdienst/i.test(s.text)), `Vorschlag: ${bild(v?.entwurf.schritte)}, Team ${v?.entwurf.team}`);
});

// War Befund 21 (Rand, außerhalb der drei geprüften Wege): Bei offenem Gas-Alarm schaltete der Agent weiter Router und Licht.
// Seit 15c8172 behoben. Bleibt als Absicherung stehen, auch für eine von Hand geänderte Schalt-Regel.
test('Behoben (vorher Befund 21): Bei offenem Gas-Alarm schaltet der Agent nichts, auch nicht über eine von Hand geänderte Regel', async () => {
  const w = neueWelt();
  L.aendereRegel(w.z, w.u, 'R-1', { ...entwurf(regel(w, 'R-1')), gastText: 'Ich starte den Router neu.' }, 'Mara');
  A.gastPanik(w.z, w.u, 'BA', 'gas');
  w.weiter(1);
  await A.gastSchreibt(w.z, w.u, 'BA', 'Das WLAN geht nicht');
  w.weiter(1);
  await A.gastSchreibt(w.z, w.u, 'BA', 'Mach bitte das Licht an');
  assert.deepEqual(w.schaltungen, [], 'geschaltet trotz Gas-Alarm');
  assert.equal(regel(w, 'R-1').offen, 0);
  w.ok();
});

// =====================================================================================================
// H. Zufallslauf: 300 Saaten mit je 30 Schritten
// =====================================================================================================

class Leer extends Error {} // noch kein Ticket oder Vorschlag da

function wuerfel(saat: number): () => number {
  let x = (Math.imul(saat, 0x9e3779b1) >>> 0) || 1; // xorshift32
  return () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x / 4294967296;
  };
}

const MENSCHEN = ['Mara', 'Deniz', 'Jo'];
const LEUTE = [...MENSCHEN, ...MENSCHEN, ...MENSCHEN, ' Mara ', '', 'System', ' agent ', '  ', 'Hans', 'mara'];
const Z_SAETZE = ['Die Spülmaschine blinkt und zeigt E24', 'Spülmaschine E24', 'Die Spülmaschine blinkt', 'Die Waschmaschine piept', 'Die Waschmaschine piept und blinkt', 'WLAN geht nicht', 'Das Internet ist langsam', 'Die Therme zeigt F28', 'E24', 'Bosch', 'weiß nicht', 'Es fehlen Handtücher', 'Die Nachbarn machen Krach', 'Der Fernseher zeigt kein Bild', 'ja', 'Ja, läuft wieder', 'nein', 'Nein, geht immer noch nicht', 'Danke', 'Hier stimmt was nicht', 'Es riecht nach Gas', 'Die Therme riecht nach Gas', 'Können wir später auschecken?', 'Die Heizung bleibt kalt'];
const Z_LOESUNGEN = [
  { art: 'anleitung' as const, schritte: ['Sieb reinigen.'], gastText: 'Hallo Lena, das Sieb ist zu.' },
  { art: 'anleitung' as const, schritte: ['Tür fest zudrücken.'], gastText: 'Die Tür ist nicht zu.' },
  { art: 'anleitung' as const, schritte: ['Schlauch gerade ziehen.', 'Neu starten.'], gastText: 'Der Schlauch ist geknickt.' },
  { art: 'einsatz' as const, schritte: [], gastText: 'Unser Team kommt vorbei.' },
  { art: 'anleitung' as const, schritte: [], gastText: '' },
];
const Z_ANWEISUNGEN = ['Bei WLAN-Problemen im Haus Kastanienallee 12 immer zuerst Router neu starten', 'Wenn der Fernseher kein Bild zeigt: Den Stecker für zehn Sekunden ziehen', 'Bei Bosch Spülmaschine E24 das Sieb reinigen', 'Wenn Handtücher fehlen, direkt an die Reinigung geben', 'Router neu starten bei WLAN Ausfall', 'Wenn die Waschmaschine piept in Wohnung 3, Tür fest zudrücken und neu starten', 'Heizung kalt in Kastanienallee 12, Wohnung 7: sofort Technik schicken, dringend', 'Wenn die Spülmaschine blinkt: Licht anschalten', 'Wenn das Internet langsam ist in der Weserstraße 41: Router neu starten', 'Bei Lärm immer den Notdienst schicken', 'Immer freundlich sein', 'Bei Gasgeruch das Fenster öffnen', 'Wenn die Waschmaschine piept: Tür fest zudrücken', 'Bei Spülmaschine E24 Technik schicken', ''];
const Z_FRAGEN = ['Warum hast du in Wohnung 7 so entschieden?', 'Was ist offen?', 'Was sagt R-1?', 'Was war bei F-9?', 'Was war bei T-41?', 'Wie viele ohne Mensch?', 'Bei WLAN-Problemen immer zuerst Router neu starten?', 'Soll bei Spülmaschine E24 das Sieb gereinigt werden?', 'Was sagt R-4?'];
const Z_BEDINGUNGEN = [[], [], [{ feld: 'haus', wert: 'Kastanienallee 12' }], [{ feld: 'haus', wert: 'weserstraße 41' }], [{ feld: 'wohnung', wert: 'a' }], [{ feld: 'wohnung', wert: 'b' }], [{ feld: 'wohnung', wert: 'c' }], [{ feld: 'marke', wert: 'Bosch' }], [{ feld: 'marke', wert: 'Miele' }], [{ feld: 'marke', wert: 'Bosch' }, { feld: 'haus', wert: 'Kastanienallee 12' }], [{ feld: 'haus', wert: 'x' }, { feld: 'haus', wert: 'y' }], [{ feld: 'quatsch', wert: 'x' }]];
const Z_SYMPTOME = [[], ['blinkt'], ['piept'], ['geht_nicht'], ['langsam'], ['blinkt', 'piept'], ['quatsch'], ['riecht']];
const Z_AUSLOESER = [E24_AUSLOESER, { klasse: 'geraet', geraet: 'spuelmaschine', symptome: ['blinkt'] }, { klasse: 'geraet', geraet: 'waschmaschine', symptome: ['piept'] }, { klasse: 'wlan', geraet: 'router', symptome: ['langsam'] }, { klasse: 'wlan', geraet: 'router', symptome: ['geht_nicht'] }, { klasse: 'laerm', symptome: [] }, { klasse: 'geraet', geraet: 'therme', symptome: ['riecht'] }, { klasse: 'unbekannt', symptome: [] }, { klasse: 'geraet', symptome: ['blinkt'] }];
const Z_SCHRITTE = [[], [{ art: 'anleitung', text: 'Stecker ziehen und zehn Sekunden warten.' }], [{ art: 'anleitung', text: 'Sieb reinigen.' }], [{ art: 'ticket', titel: 'Einsatz' }], [{ art: 'schalten', geraet: 'router', aktion: 'neustart' }, { art: 'anleitung', text: 'Eine Minute warten.' }], [{ art: 'schalten', geraet: 'licht', aktion: 'an' }], [{ art: 'schalten', geraet: 'herd', aktion: 'an' }], [{ art: 'anleitung', text: '  ' }], 'kaputt'];

type Stand = { version: number; kern: string; status: string; ganz: string; vor: string[] };
type Lauf = { hart: string[]; unerklaert: string[]; ausnahme: number; gleichstand: number; orakel: number; rueckblicke: number; aktionen: number; abgelehnt: number; geglueckt: Map<string, number>; versionen: number; neueRegeln: number };
let lauf: Promise<Lauf> | undefined;
const zufallslauf = (): Promise<Lauf> => (lauf ??= laufe());

async function laufe(): Promise<Lauf> {
  const aus: Lauf = { hart: [], unerklaert: [], ausnahme: 0, gleichstand: 0, orakel: 0, rueckblicke: 0, aktionen: 0, abgelehnt: 0, geglueckt: new Map(), versionen: 0, neueRegeln: 0 };
  for (let saat = 1; saat <= Number(process.env.SAAT ?? 300); saat++) {
    const r = wuerfel(saat);
    const nimm = <X>(liste: readonly X[]): X => {
      if (!liste.length) throw new Leer();
      return liste[Math.floor(r() * liste.length)];
    };
    const w = neueWelt();
    const { z, u } = w;
    u.leseAnweisung = async () => (r() < 0.4 ? null : { merkmale: { klasse: 'geraet', geraet: 'kuehlschrank', symptome: ['bleibt_warm'] }, schritte: ['Regler höher drehen.'], team: nimm(['notdienst', 'technik', 'quatsch']) });
    let nr = 0;
    let wer = '';
    const person = () => (wer = nimm(LEUTE));
    const istMensch = () => MENSCHEN.includes(wer.trim());
    const wohnungVon = (f: Fall) => z.wohnungen.find((x) => x.id === f.wohnungId);
    const zaehlbar = () => z.faelle.filter((f) => wohnungVon(f) && !f.notfall && f.merkmale.klasse !== 'unbekannt');
    const mutiere = (e: Entwurf): unknown => {
      // deno-lint-ignore no-explicit-any
      const m: any = structuredClone(e);
      switch (Math.floor(r() * 14)) {
        case 0: m.gastText = `Text ${++nr}`; break;
        case 1: m.team = nimm(['gaesteservice', 'technik', 'reinigung', 'vor_ort', 'notdienst', 'quatsch', 'constructor', '', undefined, null, 7]); break;
        case 2: m.bedingungen = nimm(Z_BEDINGUNGEN); break;
        case 3: m.ausloeser.symptome = nimm(Z_SYMPTOME); break;
        case 4: m.schritte = nimm(Z_SCHRITTE); break;
        case 5: m.eskalation = nimm([{ dringlichkeit: 'normal' }, { dringlichkeit: 'hoch' }, { dringlichkeit: 'dringend' }, { dringlichkeit: 'kritisch' }, null, 'hoch']); break;
        case 6: m.ausloeser = structuredClone(nimm(z.regeln).ausloeser); break;
        case 7: m.ausloeser.fehlercode = nimm(['E24', 'e 24', 'F28', 'E15', undefined, 'kaputt', 24]); break;
        case 8: m.umfang = nimm(['buchung', 'wohnung', 'mehrere', 'alle']); break;
        case 9: return nimm([null, 5, 'x', [], { quatsch: true }, JSON.parse('{"__proto__":{"team":"technik"}}')]);
        case 10: m.ausloeser = nimm(Z_AUSLOESER); break;
        case 11: Object.assign(m, entwurf(nimm(z.regeln)), { ausloeser: m.ausloeser, bedingungen: m.bedingungen }); break; // fremde Handlung, eigener Auslöser
        case 12: m.schritte = [...m.schritte, { art: 'anleitung', text: `Zusatz ${++nr}.` }]; break;
        default: break; // unverändert
      }
      return m;
    };
    // Rückblick vor dem Schritt, Abgleich mit dem echten Zustand danach.
    let orakel: { rb: L.Rueckblick; regelId?: string; vorschlag?: Vorschlag } | undefined;
    const schritte: [number, string, () => unknown][] = [
      [8, 'gast', () => A.gastSchreibt(z, u, nimm(z.buchungen).id, nimm(Z_SAETZE))],
      [5, 'lösen', () => A.ticketLoesen(z, u, nimm(z.tickets).id, person(), nimm(Z_LOESUNGEN))],
      [6, 'bestätigen', () => {
        const v = nimm(z.vorschlaege);
        if (v.status === 'offen') orakel = { rb: L.rueckblick(z, v.entwurf), vorschlag: v };
        return L.bestaetige(z, u, v.id, person(), nimm([undefined, undefined, undefined, 'ersetzen', 'nur_hier', 'erweitern'] as (Entscheidung | undefined)[]));
      }],
      [1, 'ablehnen', () => L.lehneAb(z, u, nimm(z.vorschlaege).id, person())],
      [2, 'vorschlag ändern', () => {
        const v = nimm(z.vorschlaege);
        return L.aendereVorschlag(z, v.id, mutiere(v.entwurf));
      }],
      [4, 'anweisung', () => terminal(z, u, person(), nimm(Z_ANWEISUNGEN))],
      [2, 'frage', () => terminal(z, u, person(), nimm(Z_FRAGEN))],
      [6, 'hand', () => {
        const ziel = r() < 0.08 ? nimm(['N-gas', 'N-feuer', 'gibt-es-nicht']) : nimm(z.regeln).id;
        const roh = mutiere(entwurf(r() < 0.7 ? (z.regeln.find((x) => x.id === ziel) ?? nimm(z.regeln)) : nimm(z.regeln)));
        if (z.regeln.some((x) => x.id === ziel)) orakel = { rb: L.rueckblick(z, L.leseEntwurf(roh), ziel), regelId: ziel };
        return L.aendereRegel(z, u, ziel, roh, person());
      }],
      [2, 'überstimmen', () => A.agentUeberstimmen(z, u, nimm(z.faelle).id, person(), nimm(['ausnahme', 'pruefung'] as const))],
      [1, 'freigabe', () => L.gibFrei(z, u, nimm(z.regeln).id, person())],
      [1, 'stilllegen', () => L.legeStill(z, u, nimm(z.regeln).id, person())],
      [2, 'freigeben', () => A.regelFreigeben(z, u, nimm(z.tickets).id, nimm(z.regeln).id, person())],
      [1, 'checkout', () => A.gastCheckout(z, u, nimm(z.buchungen).id)],
    ];
    const summe = schritte.reduce((s, [g]) => s + g, 0);
    const merke = () => new Map<string, Stand>(z.regeln.map((x) => {
      const { vorversionen, ...ohne } = x;
      return [x.id, { version: x.version, kern: bild(entwurf(x)), status: x.status, ganz: bild(ohne), vor: vorversionen.map(bild) }];
    }));
    const entschieden = () => new Map(z.vorschlaege.filter((v) => v.status !== 'offen').map((v) => [v.id, bild([v.status, v.entschiedenVon, v.ergebnis, v.entwurf])]));

    saatSchleife: for (let i = 0; i < 30; i++) {
      let x = r() * summe;
      const [, name, tu] = schritte.find(([g]) => (x -= g) < 0)!;
      w.steckdoseGeht = r() > 0.15;
      w.weiter(1 + Math.floor(r() * 20));
      wer = '';
      orakel = undefined;
      const [regelnVorher, entschiedenVorher, zVorher, vorschlaegeVorher] = [merke(), entschieden(), bild(z), z.vorschlaege.length];
      const regelnBild = bild(z.regeln);
      const wo = `Saat ${saat}, Schritt ${i} (${name}${wer ? ` als ${bild(wer)}` : ''})`;
      const melde = (text: string) => aus.hart.push(`${wo}: ${text}`);
      let ok = false;
      try {
        await tu();
        ok = true;
        aus.geglueckt.set(name, (aus.geglueckt.get(name) ?? 0) + 1);
      } catch (e) {
        if (!(e instanceof Regelverstoss) && !(e instanceof Leer)) melde(`unerwarteter Fehler ${(e as Error).stack}`);
        aus.abgelehnt++;
      }
      aus.aktionen++;
      const vorHart = aus.hart.length;

      // 1. Invarianten
      const v = verstoesse(z);
      if (v.length) melde(`Invariante verletzt: ${v.join('; ')}`);
      // 2. Abgelehnt heißt: nichts passiert.
      if (!ok && ['hand', 'anweisung', 'frage', 'freigabe', 'stilllegen', 'ablehnen', 'vorschlag ändern'].includes(name) && bild(z) !== zVorher) melde('abgelehnt, aber der Zustand hat sich geändert');
      if (!ok && bild(z.regeln) !== regelnBild && name !== 'gast' && name !== 'lösen' && name !== 'freigeben' && name !== 'checkout' && name !== 'überstimmen') melde('abgelehnt, aber die Regeln haben sich geändert');
      // 3. Terminal und "Vorschlag ändern" fassen keine Regel an; eine Frage erzeugt keinen Vorschlag.
      if (['anweisung', 'frage', 'vorschlag ändern'].includes(name) && bild(z.regeln) !== regelnBild) melde('hat eine Regel verändert');
      if (name === 'frage' && z.vorschlaege.length !== vorschlaegeVorher) melde('Frage hat einen Vorschlag erzeugt');
      if (name !== 'bestätigen' && name !== 'lösen' && name !== 'anweisung' && z.vorschlaege.length !== vorschlaegeVorher) melde('Vorschlag entstanden, wo keiner entstehen darf');
      // 4. Entschiedene Vorschläge bleiben, wie sie sind.
      const jetztEntschieden = entschieden();
      for (const [id, stand] of entschiedenVorher) if (jetztEntschieden.get(id) !== stand) melde(`entschiedener Vorschlag ${id} wurde verändert`);
      for (const p of z.vorschlaege) if (p.status === 'bestaetigt' && !entschiedenVorher.has(p.id) && !(name === 'bestätigen' && ok && istMensch() && p.entschiedenVon === wer.trim())) melde(`${p.id} bestätigt ohne passenden Menschen`);
      // 5. Regeln: Inhalt ändert sich nur mit Versionssprung, Versionssprung nur durch einen Menschen, alter Stand bleibt lückenlos erhalten.
      for (const id of regelnVorher.keys()) if (!z.regeln.some((x) => x.id === id)) melde(`${id} ist verschwunden`);
      for (const x of z.regeln) {
        const alt = regelnVorher.get(x.id);
        const mitMensch = ok && istMensch();
        if (typeof x.team !== 'string' || !Object.hasOwn(TEAMS, x.team) || x.team === 'notdienst') melde(`${x.id}: Team ${bild(x.team)}`);
        if (!alt) {
          aus.neueRegeln++;
          if (!(name === 'bestätigen' && mitMensch)) melde(`${x.id} entstand ohne Bestätigung eines Menschen`);
          if (x.version !== 1 || x.status !== 'aktiv' || x.herkunft.bestaetigtVon !== wer.trim() || x.fehlschlaege !== 0 || x.offen !== 0 || x.erfolge > 1) melde(`${x.id} startet schief: ${bild([x.version, x.status, x.herkunft, x.erfolge, x.fehlschlaege, x.offen])}`);
          continue;
        }
        const kern = bild(entwurf(x));
        if (x.version === alt.version) {
          if (kern !== alt.kern) melde(`${x.id}: Inhalt geändert ohne neue Version`);
          if (bild(x.vorversionen.map(bild)) !== bild(alt.vor)) melde(`${x.id}: Vorversionen verändert`);
          if (alt.status === 'stillgelegt' && x.status !== 'stillgelegt') melde(`${x.id}: stillgelegte Regel lebt wieder`);
          if (alt.status !== 'aktiv' && x.status === 'aktiv') melde(`${x.id}: wieder aktiv ohne neue Version`);
          continue;
        }
        aus.versionen++;
        if (x.version !== alt.version + 1) melde(`${x.id}: Version springt von ${alt.version} auf ${x.version}`);
        if (!(['bestätigen', 'hand', 'freigabe'].includes(name) && mitMensch)) melde(`${x.id}: neue Version ohne Menschen`);
        if (x.aenderung?.von !== wer.trim()) melde(`${x.id}: Änderer ${bild(x.aenderung?.von)} statt ${bild(wer.trim())}`);
        if (bild(x.vorversionen.at(-1)) !== alt.ganz) melde(`${x.id}: letzter Vorstand ist nicht der Stand vor der Änderung`);
        if (bild(x.vorversionen.slice(0, -1).map(bild)) !== bild(alt.vor)) melde(`${x.id}: ältere Vorversionen verändert`);
        if (x.status !== 'aktiv' || x.fehlschlaege !== 0 || x.offen !== 0 || x.erfolge > (name === 'bestätigen' ? 1 : 0) || Math.abs(x.vertrauen - vertrauen(x.erfolge, x.fehlschlaege)) > 1e-9) melde(`${x.id}: neue Version startet schief: ${bild([x.status, x.erfolge, x.fehlschlaege, x.offen, x.vertrauen])}`);
        if (alt.status === 'stillgelegt') melde(`${x.id}: stillgelegte Regel bekam eine neue Version`);
        if (name === 'hand' && kern === alt.kern) melde(`${x.id}: Handänderung ohne Unterschied hat eine Version erzeugt`);
        if (name === 'freigabe' && kern !== alt.kern) melde(`${x.id}: Freigabe hat den Inhalt verändert`);
      }
      // 6. Reine Sichten: ändern nichts; Trefferliste des Rückblicks stimmt mit der eigenen Rechnung überein.
      const davor = bild(z);
      const pruefeRueckblick = (e: Entwurf, ausser: string | undefined, was: string) => {
        const rb = L.rueckblick(z, e, ausser);
        aus.rueckblicke++;
        const faelle = zaehlbar();
        // Seit der Korrektur zu Befund 8 zählen die Ausnahmen der geänderten Regel mit: Die eigene Rechnung prüft sie jetzt auch.
        const ausnahmen = z.regeln.find((x) => x.id === ausser)?.ausnahmen ?? [];
        const soll = faelle.filter((f) => passtSelbst(e, f, wohnungVon(f)!) && !ausnahmen.some((y) => y.wohnungId === f.wohnungId)).map((f) => f.id).reverse();
        if (bild(rb.treffer.map((t) => t.fallId)) !== bild(soll)) melde(`Rückblick ${was}: Treffer ${bild(rb.treffer.map((t) => t.fallId))}, eigene Rechnung ${bild(soll)}`);
        if (rb.geprueft !== faelle.length || rb.greift !== rb.treffer.filter((t) => SELBST.test(t.dann)).length || rb.konflikte !== rb.treffer.filter((t) => t.dann.startsWith('Gleichstand')).length) melde(`Rückblick ${was}: Zahlen passen nicht zur Liste ${bild([rb.geprueft, rb.greift, rb.konflikte])}`);
      };
      for (const p of z.vorschlaege) if (p.status === 'offen') pruefeRueckblick(p.entwurf, undefined, p.id);
      for (const x of z.regeln) {
        pruefeRueckblick(entwurf(x), x.id, x.id);
        const p = L.pruefeAenderung(z, x.id, entwurf(x));
        const erwartet = x.status === 'stillgelegt' ? `Regel ${x.id} ist stillgelegt und lässt sich nicht mehr ändern.` : 'Es hat sich nichts geändert.';
        if (p.fehler !== erwartet) melde(`${x.id} unverändert zur Prüfung gegeben: „${p.fehler}“, Änderungen ${bild(p.aenderungen)}`);
      }
      if (bild(z) !== davor) melde('eine reine Sicht (Rückblick, Vorab-Prüfung) hat den Zustand verändert');
      // 7. Orakel: Was der Rückblick vor dem Schritt versprach, gegen passung und entscheide auf dem Zustand danach.
      const ziel = !ok || !orakel ? undefined : orakel.regelId ? z.regeln.find((x) => x.id === orakel!.regelId) : orakel.vorschlag?.ergebnis?.art === 'neu' ? z.regeln.find((x) => x.id === orakel!.vorschlag!.ergebnis!.regelId) : undefined;
      if (ziel && orakel) {
        for (const f of zaehlbar()) {
          const wohnung = wohnungVon(f)!;
          const t = orakel.rb.treffer.find((y) => y.fallId === f.id);
          const echt = passung(ziel, f.merkmale, wohnung).passt;
          aus.orakel++;
          const fehler = (text: string) => aus.unerklaert.push(`${wo}, ${ziel.id}, Fall ${f.id}: ${text}`);
          if (!!t !== echt) {
            if (ziel.ausnahmen.some((y) => y.wohnungId === f.wohnungId)) aus.ausnahme++; // war BEFUND 8, muss seit der Korrektur 0 bleiben
            fehler(`Rückblick ${t ? 'nennt' : 'verschweigt'} den Fall, passung sagt ${echt}`);
            continue;
          }
          if (!t) continue;
          const d = entscheide(z.regeln, f.merkmale, wohnung, ['fehlercode', 'marke']);
          const selbstEcht = d.art === 'anwenden' && d.regel.id === ziel.id;
          // Seit der Korrektur zu Befund 9: Fehlt der Wohnung die Steckdose für einen Schalt-Schritt, darf der Rückblick kein "selbst" versprechen.
          const brichtAb = ziel.schritte.some((s) => s.art === 'schalten' && !wohnung.steckdosen.some((x) => x.geraet === s.geraet));
          if (SELBST.test(t.dann) === (selbstEcht && !brichtAb)) continue;
          // Gleich schwere Regel mit derselben Handlung: Wer von beiden antwortet, hängt nur an der Reihenfolge. Für den Gast kein Unterschied.
          const zwilling = z.regeln.some((y) => y.id !== ziel.id && (y.status === 'aktiv' || y.status === 'in_pruefung') && passung(y, f.merkmale, wohnung).passt && gewicht(y) === gewicht(ziel) && gleicheHandlung(y, ziel));
          if (zwilling) aus.gleichstand++;
          else fehler(`Rückblick sagte „${t.dann}“, entscheide sagt ${d.art}${d.art === 'anwenden' ? ` ${d.regel.id}` : ''}`);
        }
      }
      if (aus.hart.length > vorHart || (!ok && aus.hart.length && aus.hart.at(-1)!.startsWith(wo))) break saatSchleife; // nach dem ersten harten Fehler ist der Rest der Saat wertlos
    }
  }
  return aus;
}

test('Zufallslauf: 300 Saaten mit je 30 Schritten, nach jedem Schritt Invarianten, Versionen, Menschen und reine Sichten geprüft', async () => {
  const l = await zufallslauf();
  console.log(`      ${l.aktionen} Aktionen, ${l.abgelehnt} abgelehnt, ${l.neueRegeln} neue Regeln, ${l.versionen} neue Versionen, ${l.rueckblicke} Rückblicke gegengerechnet`);
  console.log(`      geglückt: ${[...l.geglueckt].map(([k, n]) => `${k} ${n}`).join(', ')}`);
  assert.deepEqual(l.hart.slice(0, 5), [], `${l.hart.length} harte Verstöße`);
  // Jede Aktion muss auch wirklich durchkommen, sonst prüft der Lauf sie nicht.
  if (!process.env.SAAT) for (const [name, mindestens] of [['gast', 1000], ['lösen', 200], ['bestätigen', 100], ['hand', 150], ['anweisung', 300], ['frage', 150], ['vorschlag ändern', 100], ['überstimmen', 20], ['stilllegen', 50]] as const) assert.ok((l.geglueckt.get(name) ?? 0) >= mindestens, `Aktion „${name}“ kommt nur ${l.geglueckt.get(name) ?? 0}-mal durch`);
  if (!process.env.SAAT) assert.ok(l.neueRegeln >= 50 && l.versionen >= 100, `zu wenig gelernt oder geändert: ${l.neueRegeln} Regeln, ${l.versionen} Versionen`);
});

test('Zufallslauf: Was der Rückblick vor Handänderung und Bestätigung verspricht, stimmt danach mit passung und entscheide überein', async () => {
  const l = await zufallslauf();
  console.log(`      ${l.orakel} Fall-Vergleiche, ${l.ausnahme} Abweichungen durch Ausnahmen (war BEFUND 8), ${l.gleichstand} Gleichstände mit gleicher Handlung, ${l.unerklaert.length} unerklärt`);
  assert.deepEqual(l.unerklaert.slice(0, 5), [], `${l.unerklaert.length} unerklärte Abweichungen`);
  if (!process.env.SAAT) assert.ok(l.orakel > 2000, `nur ${l.orakel} Vergleiche, das Orakel prüft zu wenig`);
});
