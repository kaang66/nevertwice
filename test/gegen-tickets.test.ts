// Gegenprüfung des Ticketsystems: Angriffs-Tests und ein eigener Zufallslauf.
// Tests mit "// BEFUND:" davor zeigen einen echten Fehler und bleiben rot, bis er behoben ist. Alle anderen sichern ab.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as A from '../src/kern/ablauf.ts';
import { beschreibe } from '../src/kern/erkennung.ts';
import { aktuelleBuchung } from '../src/kern/hilfen.ts';
import { verstoesse } from '../src/kern/invarianten.ts';
import { alarme } from '../src/kern/notfall.ts';
import * as T from '../src/kern/tickets.ts';
import { Regelverstoss } from '../src/kern/typen.ts';
import type { Gelesen, NotfallArt, Schaltaktion, Team, Ticket, TicketStatus, Zustand } from '../src/kern/typen.ts';
import { neueWelt } from './hilfe.ts';
import type { Welt } from './hilfe.ts';

const neu = (w: Welt, titel: string, extra: Partial<Ticket> = {}) => T.neuesTicket(w.z, w.u, { titel, art: 'gast', team: 'technik', umfang: { art: 'wohnung', wohnungIds: ['a'] }, ...extra });
const sag = async (w: Welt, buchungId: string, text: string) => {
  await A.gastSchreibt(w.z, w.u, buchungId, text);
  w.weiter(1);
};
const offene = (w: Welt) => w.z.tickets.filter((t) => !T.erledigt(t));
const vonArt = (w: Welt, art: Ticket['art']) => w.z.tickets.find((t) => t.art === art)!;
const EINSATZ = { art: 'einsatz' as const, schritte: [], gastText: 'Unser Team kommt vorbei.' };
const STILL = { art: 'einsatz' as const, schritte: [], gastText: '' };
const ANLEITUNG = { art: 'anleitung' as const, schritte: ['Stecker zehn Sekunden ziehen.'], gastText: 'Zieh bitte kurz den Stecker.' };
const GAS_STROM: NotfallArt[] = ['gas', 'strom'];

// Zustand als Text. Ein leeres Gespräch, das nur durch Nachsehen entstanden ist, zählt nicht als Änderung.
const bild = (z: Zustand) => JSON.stringify({ ...z, gespraeche: Object.fromEntries(Object.entries(z.gespraeche).filter(([, g]) => g.nachrichten.length || g.uebernommenVon || g.aktiverFallId)) });

// ---------- Was der Gast sehen darf ----------

const STAND = /^(Lösung ist da\. Hat es geholfen\?|Unser Notdienst ist informiert und meldet sich\.|Der Notdienst hat übernommen und kümmert sich\.|(Gemeldet\. Unser Team hat es auf dem Tisch\.|In Arbeit\. Jemand kümmert sich gerade darum\.|In Arbeit\. Bei uns läuft noch ein Schritt davor\.|Erledigt\.)( Es betrifft mehrere Wohnungen im Haus\.)?( Als dringend markiert\.)?)$/;

// Fehler in der Gastsicht einer Buchung: fremde Tickets, mehr Felder als erlaubt, freie Texte, Stufe passt nicht zum Status.
function sichtFehler(z: Zustand, buchungId: string): string[] {
  const b = z.buchungen.find((x) => x.id === buchungId)!;
  const aus: string[] = [];
  for (const s of T.gastSicht(z, buchungId)) {
    const t = z.tickets.find((x) => x.id === s.id);
    if (!t) {
      aus.push(`${buchungId}: Ticket ${s.id} gibt es nicht`);
      continue;
    }
    if (!(t.umfang.buchungId === b.id || t.umfang.wohnungIds.includes(b.wohnungId))) aus.push(`${buchungId} sieht ${t.id}, Umfang ${JSON.stringify(t.umfang)}`);
    if (t.umfang.art === 'buchung' && t.umfang.buchungId !== b.id) aus.push(`${buchungId} sieht ${t.id} der Buchung ${t.umfang.buchungId}`);
    if (!t.fallIds.some((f) => z.faelle.find((x) => x.id === f)?.buchungId === b.id)) aus.push(`${buchungId} sieht ${t.id} ohne eigenen Fall`);
    if (Object.keys(s).sort().join() !== 'erledigt,id,stand,stufe,stufen,titel') aus.push(`${t.id}: Felder ${Object.keys(s)}`);
    const titel = t.art === 'notfall' ? 'Notfall gemeldet' : t.merkmale ? beschreibe({ ...t.merkmale, marke: undefined }) : 'Dein Anliegen';
    if (s.titel !== titel) aus.push(`${t.id}: Titel „${s.titel}“`);
    if (!STAND.test(s.stand)) aus.push(`${t.id}: Stand „${s.stand}“`);
    if (s.stufen.map((x) => x.name).join() !== 'Gemeldet,In Arbeit,Erledigt' || s.stufen.some((x) => Object.keys(x).some((k) => k !== 'name' && k !== 'um'))) aus.push(`${t.id}: Stufen ${JSON.stringify(s.stufen)}`);
    if (s.erledigt !== (s.stufe === 2)) aus.push(`${t.id}: erledigt ${s.erledigt}, Stufe ${s.stufe}`);
    if (s.erledigt && !T.erledigt(t)) aus.push(`${t.id}: für den Gast erledigt, Ticket ist ${t.status}`);
    if (!s.erledigt && (s.stufe === 0) !== (t.status === 'offen')) aus.push(`${t.id}: Stufe ${s.stufe} bei Status ${t.status}`);
    const text = JSON.stringify(s);
    for (const name of [...z.buchungen.flatMap((x) => x.gast.split(' ')), 'Mara', 'Deniz', 'Jo']) if (new RegExp(`(?<![\\wäöüß])${name}(?![\\wäöüß])`).test(text)) aus.push(`${t.id}: Name ${name} in der Gastsicht`);
    if (/\b[RFV]-\d+\b|vertrauen|Regel/i.test(text)) aus.push(`${t.id}: Internes in der Gastsicht: ${text}`);
  }
  return aus;
}

// Uhrzeiten der Stufen: eine Zeit steht genau an den Stufen, die erreicht sind, und sie laufen vorwärts.
function stufenFehler(z: Zustand, buchungId: string): string[] {
  const aus: string[] = [];
  for (const s of T.gastSicht(z, buchungId)) {
    s.stufen.forEach((x, i) => {
      if (i <= s.stufe && !x.um) aus.push(`${s.id}: Stufe ${s.stufe}, aber „${x.name}“ ohne Uhrzeit`);
      if (i > s.stufe && x.um) aus.push(`${s.id}: Stufe ${s.stufe}, aber „${x.name}“ trägt schon eine Uhrzeit`);
    });
    const zeiten = s.stufen.slice(0, s.stufe + 1).map((x) => x.um ?? '');
    if (zeiten.join() !== [...zeiten].sort().join()) aus.push(`${s.id}: Stufen-Uhrzeiten laufen rückwärts`);
  }
  return aus;
}

// Zusätzliche Regeln, die fachlich gelten sollten, die verstoesse() aber nicht kennt. Schlüssel = Name der fehlenden Invariante.
function fehlendeInvarianten(z: Zustand): [string, string][] {
  const aus: [string, string][] = [];
  const ticket = (id: string) => z.tickets.find((t) => t.id === id);
  const haengtAn = (t: Ticket, zielId: string, gesehen = new Set<string>()): boolean => t.id === zielId || (!gesehen.has(t.id) && !!gesehen.add(t.id) && t.haengtAbVon.some((id) => !!ticket(id) && haengtAn(ticket(id)!, zielId, gesehen)));
  for (const t of z.tickets) {
    if ((t.status === 'offen' || t.status === 'blockiert') && t.bearbeiter) aus.push(['offen-mit-bearbeiter', `${t.id}: ${t.status}, Bearbeiter ${t.bearbeiter}`]);
    if (!T.erledigt(t) && t.umfang.art === 'buchung' && z.buchungen.find((b) => b.id === t.umfang.buchungId)?.ausgecheckt) aus.push(['buchung-ausgecheckt', `${t.id}: ${t.status}, Umfang Buchung ${t.umfang.buchungId}, Gast ist weg`]);
    if ((t.status === 'geloest') !== !!t.geloestUm) aus.push(['geloest-um', `${t.id}: ${t.status}, geloestUm ${t.geloestUm}`]);
    if (t.loesung && t.status !== 'geloest') aus.push(['loesung-ohne-geloest', `${t.id}: ${t.status} mit Lösung`]);
    if (t.art === 'freigabe' && !T.erledigt(t)) {
      for (const m of z.tickets) {
        if (T.erledigt(m) || (m.art !== 'gast' && m.art !== 'notfall') || m.umfang.art === 'buchung' || !m.umfang.wohnungIds.includes(t.umfang.wohnungIds[0])) continue;
        if (!haengtAn(t, m.id) && !haengtAn(m, t.id)) aus.push(['freigabe-ohne-mangel', `${t.id} (${t.status}) wartet nicht auf ${m.id} (${m.art}, ${m.status})`]);
      }
    }
  }
  const al = alarme(z);
  for (const a of al) {
    if (al.some((b) => b !== a && b.wohnungId === a.wohnungId && b.art === a.art)) aus.push(['alarm-doppelt', `${a.wohnungId}: zwei Alarme ${a.art}`]);
    if (GAS_STROM.includes(a.art) && a.licht) aus.push(['lampe-bei-gas-strom', `${a.ticketId}: Alarm ${a.art} mit Lampe`]);
    if (a.licht && al.some((b) => b.wohnungId === a.wohnungId && GAS_STROM.includes(b.art))) aus.push(['lampe-in-gaswohnung', `${a.wohnungId}: Lampe blinkt wegen ${a.art}, obwohl dort auch Gas oder Strom offen ist`]);
  }
  // Dublette: zwei offene Gast-Tickets derselben Buchung zum selben Gerät.
  const gesehen = new Map<string, string>();
  for (const t of z.tickets) {
    if (T.erledigt(t) || t.art !== 'gast' || !t.merkmale?.geraet) continue;
    for (const bid of new Set(t.fallIds.map((f) => z.faelle.find((x) => x.id === f)?.buchungId))) {
      const k = `${bid}|${t.merkmale.klasse}|${t.merkmale.geraet}`;
      if (gesehen.has(k) && gesehen.get(k) !== t.id) aus.push(['dublette', `${gesehen.get(k)} und ${t.id}: beide offen für ${k}`]);
      gesehen.set(k, t.id);
    }
  }
  // Haus-Dublette: Heizung, Router, Therme gehören dem ganzen Haus, dafür gibt es ein offenes Ticket, nicht eins je Wohnung (wie HAUSWEIT in src/kern/tickets.ts).
  const haus = new Map<string, string>();
  for (const t of z.tickets) {
    if (T.erledigt(t) || t.art !== 'gast' || !['router', 'heizung', 'therme'].includes(t.merkmale?.geraet ?? '')) continue;
    const haeuser = new Set(t.umfang.wohnungIds.map((id) => z.wohnungen.find((w) => w.id === id)?.haus));
    for (const h of haeuser) {
      const k = `${h}|${t.merkmale!.klasse}|${t.merkmale!.geraet}`;
      if (haus.has(k)) aus.push(['dublette-haus', `${haus.get(k)} und ${t.id}: beide offen für ${k}`]);
      haus.set(k, t.id);
    }
  }
  for (const f of z.faelle) if ((f.status === 'wartet_auf_angabe' || f.status === 'wartet_auf_rueckmeldung') && z.buchungen.find((b) => b.id === f.buchungId)?.ausgecheckt) aus.push(['wartet-auf-abgereisten', `${f.id}: ${f.status}, Gast ist weg`]);
  return aus;
}

// ---------- Zustände und Abhängigkeiten ----------

test('jede Aktion in jedem Status: erlaubter Wechsel oder Ablehnung ohne Spur', async () => {
  const baue: Record<TicketStatus, (w: Welt) => Ticket> = {
    offen: (w) => neu(w, 'x'),
    in_arbeit: (w) => T.uebernehmen(w.z, w.u, neu(w, 'x').id, 'Deniz'),
    blockiert: (w) => neu(w, 'x', { haengtAbVon: [neu(w, 'davor').id] }),
    geloest: (w) => T.schliesse(w.z, w.u, neu(w, 'x').id, 'Deniz', 'fertig'),
    hinfaellig: (w) => T.macheHinfaellig(w.z, w.u, neu(w, 'x').id, 'Deniz', 'doppelt'),
  };
  const aktionen: Record<string, (w: Welt, id: string) => unknown> = {
    uebernehmen: (w, id) => T.uebernehmen(w.z, w.u, id, 'Mara'),
    zurueckgeben: (w, id) => T.zurueckgeben(w.z, w.u, id, 'Mara'),
    schliesse: (w, id) => T.schliesse(w.z, w.u, id, 'Mara', 'x'),
    macheHinfaellig: (w, id) => T.macheHinfaellig(w.z, w.u, id, 'Mara', 'x'),
    oeffneWieder: (w, id) => T.oeffneWieder(w.z, w.u, id, 'Mara', 'x'),
    wechsleTeam: (w, id) => T.wechsleTeam(w.z, w.u, id, 'vor_ort', 'Mara'),
    ticketLoesen: (w, id) => A.ticketLoesen(w.z, w.u, id, 'Mara', STILL),
    ticketVerwerfen: (w, id) => A.ticketVerwerfen(w.z, w.u, id, 'Mara', 'x'),
    teamWechsel: (w, id) => A.teamWechsel(w.z, w.u, id, 'reinigung', 'Mara'),
    regelFreigeben: (w, id) => A.regelFreigeben(w.z, w.u, id, 'R-1', 'Mara'),
    haengeAbSelbst: (w, id) => T.haengeAb(w.z, w.u, id, id),
  };
  for (const status of Object.keys(baue) as TicketStatus[]) {
    for (const [name, tu] of Object.entries(aktionen)) {
      const w = neueWelt();
      const t = baue[status](w);
      assert.equal(t.status, status);
      const vorher = bild(w.z);
      try {
        await tu(w, t.id);
        assert.ok(t.status === status || T.UEBERGAENGE[status].includes(t.status), `${name}: ${status} -> ${t.status}`);
      } catch (e) {
        assert.ok(e instanceof Regelverstoss, `${name} bei ${status}: ${(e as Error).stack}`);
        assert.equal(bild(w.z), vorher, `${name} bei ${status}: abgelehnt, aber Zustand verändert`);
      }
      if (status === 'hinfaellig') assert.equal(t.status, 'hinfaellig', `${name} hat ein hinfälliges Ticket bewegt`);
      w.ok();
    }
  }
});

test('Kette aus drei Tickets: Wiederöffnen sperrt alle Nachfolger, Verwerfen gibt frei', () => {
  const w = neueWelt();
  const [a, b, c] = [neu(w, 'a'), neu(w, 'b'), neu(w, 'c')];
  T.haengeAb(w.z, w.u, b.id, a.id);
  T.haengeAb(w.z, w.u, c.id, b.id);
  assert.deepEqual([a.status, b.status, c.status], ['offen', 'blockiert', 'blockiert']);
  T.schliesse(w.z, w.u, a.id, 'Deniz', 'x');
  assert.deepEqual([b.status, c.status], ['offen', 'blockiert']);
  T.schliesse(w.z, w.u, b.id, 'Deniz', 'x');
  T.uebernehmen(w.z, w.u, c.id, 'Mara');
  T.oeffneWieder(w.z, w.u, a.id, 'System', 'doch nicht');
  assert.deepEqual([a.status, b.status, c.status], ['offen', 'geloest', 'in_arbeit']); // b ist erledigt und bleibt es, c hängt nur an b
  T.oeffneWieder(w.z, w.u, b.id, 'System', 'auch nicht');
  assert.deepEqual([b.status, c.status], ['blockiert', 'blockiert']);
  assert.throws(() => T.uebernehmen(w.z, w.u, c.id, 'Mara'), Regelverstoss);
  assert.throws(() => T.schliesse(w.z, w.u, b.id, 'Mara', 'x'), /wartet noch/);
  w.ok();
  T.macheHinfaellig(w.z, w.u, a.id, 'Deniz', 'doppelt');
  assert.deepEqual([b.status, c.status], ['offen', 'blockiert']);
  T.macheHinfaellig(w.z, w.u, b.id, 'Deniz', 'doppelt');
  assert.equal(c.status, 'offen');
  assert.throws(() => T.haengeAb(w.z, w.u, a.id, c.id), /erledigt/);
  w.ok();
});

// BEFUND: Nach dem Wiederöffnen steht das Ticket auf "offen", trägt aber weiter den Bearbeiter der ersten Lösung.
// Zurückgeben und Team-Wechsel räumen den Bearbeiter ab, oeffneWieder (tickets.ts:151) nicht.
test('wiedergeöffnetes Ticket ist offen und hat keinen Bearbeiter mehr', async () => {
  const w = neueWelt();
  await sag(w, 'BA', 'Der Fernseher zeigt kein Bild');
  const t = w.z.tickets[0];
  await A.ticketLoesen(w.z, w.u, t.id, 'Deniz', ANLEITUNG);
  await sag(w, 'BA', 'Nein, hat nicht geholfen');
  assert.equal(t.status, 'offen');
  assert.equal(t.loesung, undefined);
  w.ok();
  assert.equal(t.bearbeiter, undefined);
});

// BEFUND: Ein Ticket in Arbeit wird durch einen wieder offenen Vorgänger blockiert und später frei: Es ist dann "offen" mit Bearbeiter.
// setze() (tickets.ts:33) räumt den Bearbeiter beim Verlassen von in_arbeit nicht ab.
test('Ticket, das aus "in Arbeit" blockiert und wieder frei wird, hat keinen Bearbeiter mehr', () => {
  const w = neueWelt();
  const [a, b] = [neu(w, 'Reparatur'), neu(w, 'Freigabe')];
  T.haengeAb(w.z, w.u, b.id, a.id);
  T.schliesse(w.z, w.u, a.id, 'Deniz', 'fertig');
  T.uebernehmen(w.z, w.u, b.id, 'Mara');
  T.oeffneWieder(w.z, w.u, a.id, 'System', 'doch nicht');
  T.schliesse(w.z, w.u, a.id, 'Deniz', 'jetzt aber');
  assert.equal(b.status, 'offen');
  w.ok();
  assert.equal(b.bearbeiter, undefined);
});

// ---------- Zuständigkeit ----------

test('"Agent", "System" und leere Namen kommen bei keiner Team-Aktion durch, der Zustand bleibt gleich', async () => {
  const w = neueWelt();
  await sag(w, 'BA', 'Der Fernseher zeigt kein Bild');
  await sag(w, 'BB', 'Das WLAN geht nicht'); // R-1 angewendet: Fall lässt sich überstimmen
  const offen = w.z.tickets[0];
  const inArbeit = T.uebernehmen(w.z, w.u, neu(w, 'in Arbeit').id, 'Deniz');
  A.gespraechUebernehmen(w.z, w.u, 'BA', 'Mara');
  const fall = w.z.faelle.at(-1)!;
  const vorher = bild(w.z);
  for (const person of ['', '   ', 'System', 'system', 'Agent', ' AGENT ', undefined as never, null as never]) {
    const versuche: [string, () => unknown][] = [
      ['uebernehmen', () => T.uebernehmen(w.z, w.u, offen.id, person)],
      ['zurueckgeben', () => T.zurueckgeben(w.z, w.u, inArbeit.id, person)],
      ['loesen', () => A.ticketLoesen(w.z, w.u, offen.id, person, EINSATZ)],
      ['teamWechsel', () => A.teamWechsel(w.z, w.u, offen.id, 'vor_ort', person)],
      ['verwerfen', () => A.ticketVerwerfen(w.z, w.u, offen.id, person, 'x')],
      ['ueberstimmen', () => A.agentUeberstimmen(w.z, w.u, fall.id, person, 'ausnahme')],
      ['freigeben', () => A.regelFreigeben(w.z, w.u, offen.id, 'R-1', person)],
      ['gespraechUebernehmen', () => A.gespraechUebernehmen(w.z, w.u, 'BB', person)],
      ['gespraechZurueckgeben', () => A.gespraechZurueckgeben(w.z, w.u, 'BA', person)],
      ['teamSchreibt', () => A.teamSchreibt(w.z, w.u, 'BA', person, 'Hallo')],
    ];
    for (const [name, tu] of versuche) {
      await assert.rejects(async () => tu(), Regelverstoss, `${name} mit Person ${JSON.stringify(person)}`);
      assert.equal(bild(w.z), vorher, `${name} mit Person ${JSON.stringify(person)} hat etwas verändert`);
    }
  }
  w.ok();
});

test('Übernehmen: doppelt ändert nichts, von jemand anderem steht im Verlauf, auf Erledigtem und Blockiertem geht es nicht', () => {
  const w = neueWelt();
  const t = neu(w, 'Heizung');
  T.uebernehmen(w.z, w.u, t.id, 'Deniz');
  const n = t.verlauf.length;
  T.uebernehmen(w.z, w.u, t.id, ' Deniz ');
  assert.equal(t.verlauf.length, n);
  T.uebernehmen(w.z, w.u, t.id, 'Mara');
  assert.equal(t.bearbeiter, 'Mara');
  assert.match(t.verlauf.at(-1)!.text, /übernimmt von Deniz/);
  T.zurueckgeben(w.z, w.u, t.id, 'Mara');
  assert.throws(() => T.zurueckgeben(w.z, w.u, t.id, 'Mara'), /nicht in Arbeit/);
  const blockiert = neu(w, 'danach', { haengtAbVon: [t.id] });
  assert.throws(() => T.uebernehmen(w.z, w.u, blockiert.id, 'Mara'), Regelverstoss);
  T.schliesse(w.z, w.u, t.id, 'Mara', 'x');
  assert.throws(() => T.uebernehmen(w.z, w.u, t.id, 'Mara'), Regelverstoss);
  assert.throws(() => T.zurueckgeben(w.z, w.u, t.id, 'Mara'), Regelverstoss);
  w.ok();
});

// BEFUND: Jeder kann das Ticket eines anderen zurück ans Team geben. zurueckgeben (tickets.ts:130) prüft nicht, wer es gerade bearbeitet.
// Beim Gespräch ist es genauso (ablauf.ts:567). Ermessensfrage: Wenn das gewollt ist, gehört es in den Verlauf als "nimmt X das Ticket weg".
test('Zurückgeben darf nur, wer das Ticket gerade bearbeitet', () => {
  const w = neueWelt();
  const t = neu(w, 'Heizung');
  T.uebernehmen(w.z, w.u, t.id, 'Deniz');
  assert.throws(() => T.zurueckgeben(w.z, w.u, t.id, 'Jo'), Regelverstoss);
  assert.equal(t.bearbeiter, 'Deniz');
});

test('Team-Wechsel: Bearbeiter fällt weg, ungültige Teams und erledigte Tickets werden abgelehnt, gleiches Team ändert nichts', async () => {
  const w = neueWelt();
  await sag(w, 'BA', 'Der Fernseher zeigt kein Bild');
  const t = w.z.tickets[0];
  T.uebernehmen(w.z, w.u, t.id, 'Deniz');
  A.teamWechsel(w.z, w.u, t.id, 'vor_ort', 'Mara');
  assert.deepEqual([t.status, t.team, t.bearbeiter], ['offen', 'vor_ort', undefined]);
  const vorher = bild(w.z);
  A.teamWechsel(w.z, w.u, t.id, 'vor_ort', 'Mara');
  assert.equal(bild(w.z), vorher);
  for (const team of ['', 'hausmeister', '__proto__', 'constructor', 'toString', undefined, null, 7]) {
    assert.throws(() => A.teamWechsel(w.z, w.u, t.id, team as Team, 'Mara'), Regelverstoss, `Team ${String(team)}`);
    assert.equal(bild(w.z), vorher);
  }
  await A.ticketLoesen(w.z, w.u, t.id, 'Deniz', EINSATZ);
  assert.throws(() => A.teamWechsel(w.z, w.u, t.id, 'technik', 'Mara'), /erledigt/);
  w.ok();
});

test('offener Notfall bleibt kritisch und beim Notdienst, auf jedem Weg', async () => {
  const w = neueWelt();
  await sag(w, 'BA', 'Es riecht nach Gas');
  const t = vonArt(w, 'notfall');
  const fest = () => assert.deepEqual([t.team, t.dringlichkeit, t.umfang.art], ['notdienst', 'kritisch', 'wohnung']);
  for (const team of ['technik', 'gaesteservice', 'reinigung', 'vor_ort', 'notdienst'] as Team[]) assert.throws(() => A.teamWechsel(w.z, w.u, t.id, team, 'Mara'), /Notdienst/);
  for (const auf of ['normal', 'hoch', 'dringend', '+1'] as const) assert.equal(T.erhoehe(w.u, t, auf, 'System', 'x'), false);
  await sag(w, 'BA', 'jetzt tropft es');
  await sag(w, 'BA', 'wann kommt denn jemand?');
  await sag(w, 'BA', 'Es riecht immer noch nach Gas, bitte dringend');
  T.uebernehmen(w.z, w.u, t.id, 'Jo');
  fest();
  T.zurueckgeben(w.z, w.u, t.id, 'Jo');
  await A.gastCheckout(w.z, w.u, 'BA');
  fest();
  assert.equal(t.status, 'offen');
  assert.equal(alarme(w.z).length, 1);
  w.ok();
  // kein anderes Ticket ist dabei kritisch geworden
  assert.deepEqual(w.z.tickets.filter((x) => x.dringlichkeit === 'kritisch').map((x) => x.id), [t.id]);
  await A.ticketLoesen(w.z, w.u, t.id, 'Mara', STILL);
  assert.throws(() => A.teamWechsel(w.z, w.u, t.id, 'technik', 'Mara'), Regelverstoss);
  assert.equal(t.dringlichkeit, 'kritisch');
  assert.equal(alarme(w.z).length, 0);
  w.ok();
});

// ---------- Tickets ändern sich von selbst ----------

test('"geht wieder" schließt den Fall, "hat nicht geholfen" öffnet das Ticket wieder und stuft es hoch, nie bis kritisch', async () => {
  const w = neueWelt();
  await sag(w, 'BA', 'Der Fernseher zeigt kein Bild');
  const t = w.z.tickets[0];
  const fall = w.z.faelle.at(-1)!;
  await A.ticketLoesen(w.z, w.u, t.id, 'Deniz', ANLEITUNG);
  assert.equal(fall.status, 'wartet_auf_rueckmeldung');
  await sag(w, 'BA', 'Nein, hat nicht geholfen');
  assert.deepEqual([t.status, t.dringlichkeit, fall.status], ['offen', 'hoch', 'beim_team']);
  await sag(w, 'BA', 'Nein, geht immer noch nicht');
  assert.equal(t.dringlichkeit, 'dringend');
  await sag(w, 'BA', 'jetzt reicht es, ich warte schon lange, dringend');
  assert.equal(t.dringlichkeit, 'dringend');
  assert.equal(w.z.tickets.length, 1);
  w.ok();
  await A.ticketLoesen(w.z, w.u, t.id, 'Deniz', ANLEITUNG);
  await sag(w, 'BA', 'Ja, geht wieder');
  assert.deepEqual([t.status, fall.status, fall.ergebnis], ['geloest', 'geschlossen', 'mit_mensch']);
  // danach ist das Thema durch: Ein spätes Nein öffnet das erledigte Ticket nicht still wieder
  await sag(w, 'BA', 'nein');
  assert.equal(t.status, 'geloest');
  w.ok();
});

test('Hausticket: zweite Wohnung im Haus hängt sich an, Wiederholungen legen nichts an, anderes Haus bekommt ein eigenes', async () => {
  const w = neueWelt();
  await sag(w, 'BA', 'Die Heizung bleibt kalt');
  await sag(w, 'BB', 'Die Heizung bleibt kalt');
  const t = w.z.tickets[0];
  assert.equal(w.z.tickets.length, 1);
  assert.deepEqual(t.umfang, { art: 'mehrere', wohnungIds: ['a', 'b'] });
  assert.equal(t.dringlichkeit, 'hoch');
  assert.match(t.titel, /Kastanienallee 12, 2 Wohnungen$/);
  await sag(w, 'BB', 'Die Heizung bleibt kalt');
  await sag(w, 'BA', 'Die Heizung ist immer noch kalt');
  await sag(w, 'BB', 'Heizung kalt');
  assert.equal(w.z.tickets.length, 1);
  assert.deepEqual(t.umfang.wohnungIds, ['a', 'b']);
  await sag(w, 'BC', 'Die Heizung bleibt kalt');
  assert.equal(w.z.tickets.length, 2);
  assert.deepEqual(w.z.tickets[1].umfang, { art: 'buchung', buchungId: 'BC', wohnungIds: ['c'] });
  w.ok();
  // verwerfen: beide Fälle enden ohne Wertung, beide Gäste erfahren es
  A.ticketVerwerfen(w.z, w.u, t.id, 'Deniz', 'Heizung läuft, Fehlalarm');
  assert.deepEqual(t.fallIds.map((id) => w.z.faelle.find((f) => f.id === id)!).map((f) => [f.status, f.ergebnis]), [['geschlossen', undefined], ['geschlossen', undefined]]);
  for (const b of ['BA', 'BB']) assert.match(w.agent(b), /Anliegen geschlossen/);
  w.ok();
});

// BEFUND: Derselbe Gast meldet dasselbe Gerät noch einmal, hat inzwischen aber ein anderes Ticket offen: Es entsteht ein zweites Ticket.
// ablauf.ts:234 sucht erst nach exakt gleicher Signatur (mit Fehlercode) und sonst nur im ZULETZT angelegten Ticket der Buchung.
test('zweite Meldung zum selben Gerät legt kein zweites Ticket an, auch wenn dazwischen ein anderes Ticket entstand', async () => {
  const w = neueWelt();
  await sag(w, 'BA', 'Die Spülmaschine blinkt und zeigt E24');
  await sag(w, 'BA', 'Der Fernseher zeigt kein Bild');
  await sag(w, 'BA', 'Die Spülmaschine blinkt immer noch');
  w.ok();
  assert.deepEqual(offene(w).filter((t) => t.merkmale?.geraet === 'spuelmaschine').map((t) => t.titel), ['Spülmaschine (Bosch), Fehler E24, blinkt: Kastanienallee 12, Wohnung 3']);
});

// BEFUND: Nach dem Gastwechsel meldet der neue Gast denselben Mangel, der schon als Wohnungs-Ticket offen ist: zweites Ticket fürs selbe Gerät in derselben Wohnung.
// findeHausTicket (tickets.ts:208) schließt Tickets aus, die die Wohnung schon enthalten, und findeTicketDerBuchung kennt nur die eigene Buchung.
test('Folgegast meldet den offenen Mangel der Wohnung: kein zweites Ticket, sein Fall hängt am bestehenden', async () => {
  const w = neueWelt();
  await sag(w, 'BA', 'Die Heizung bleibt kalt');
  await A.gastCheckout(w.z, w.u, 'BA');
  await sag(w, 'BA2', 'Die Heizung bleibt kalt');
  w.ok();
  assert.equal(offene(w).filter((t) => t.art === 'gast' && t.merkmale?.geraet === 'heizung').length, 1);
});

test('Check-out: Steckdosen aus, Tickets ordnen sich, Freigabe wartet auf Reinigung, Mangel und Hausticket, Gespräch ist frei', async () => {
  const w = neueWelt();
  await sag(w, 'BA', 'Die Spülmaschine blinkt und zeigt E24');
  await sag(w, 'BA', 'Die Nachbarn machen Krach');
  await sag(w, 'BA', 'Die Heizung bleibt kalt');
  await sag(w, 'BB', 'Die Heizung bleibt kalt');
  await sag(w, 'BA', 'Es fehlen Handtücher');
  const [mangel, laerm, haus, tuecher] = w.z.tickets;
  assert.equal(haus.umfang.art, 'mehrere');
  T.uebernehmen(w.z, w.u, laerm.id, 'Mara');
  A.gespraechUebernehmen(w.z, w.u, 'BA', 'Mara');
  w.schaltungen.length = 0;
  const r2 = w.z.regeln.find((r) => r.id === 'R-2')!;
  assert.equal(r2.offen, 1);

  await A.gastCheckout(w.z, w.u, 'BA');
  assert.deepEqual(w.schaltungen, [{ wohnung: 'a', geraet: 'licht', aktion: 'aus' }, { wohnung: 'a', geraet: 'router', aktion: 'aus' }]);
  assert.deepEqual([mangel.status, mangel.umfang.art, laerm.status, tuecher.status, haus.status, haus.umfang.art], ['offen', 'wohnung', 'hinfaellig', 'hinfaellig', 'offen', 'mehrere']);
  assert.equal(r2.offen, 0); // die Anwendung zählt nicht mehr als offen
  assert.equal(r2.fehlschlaege, 0);
  assert.equal(w.z.gespraeche.BA.uebernommenVon, undefined);
  const [reinigung, freigabe] = [vonArt(w, 'reinigung'), vonArt(w, 'freigabe')];
  assert.deepEqual([...freigabe.haengtAbVon].sort(), [reinigung.id, mangel.id, haus.id].sort());
  assert.equal(freigabe.status, 'blockiert');
  assert.throws(() => A.gespraechUebernehmen(w.z, w.u, 'BA', 'Mara'), /ausgecheckt/);
  assert.throws(() => A.teamSchreibt(w.z, w.u, 'BA', 'Mara', 'Hallo'), Regelverstoss);
  w.ok();

  // Reinigung fertig gibt die Freigabe erst frei, wenn auch die Mängel erledigt sind
  assert.equal(T.reinigungFertig(w.z, w.u, 'a')!.id, reinigung.id);
  assert.equal(freigabe.status, 'blockiert');
  await A.ticketLoesen(w.z, w.u, mangel.id, 'Deniz', STILL); // Gast ist weg: ohne Text für den Gast
  assert.equal(freigabe.status, 'blockiert');
  await assert.rejects(A.ticketLoesen(w.z, w.u, haus.id, 'Deniz', STILL), /Gast erfährt/); // Jonas ist noch da
  const anLena = w.z.gespraeche.BA.nachrichten.length;
  await A.ticketLoesen(w.z, w.u, haus.id, 'Deniz', EINSATZ);
  assert.equal(freigabe.status, 'offen');
  assert.deepEqual(haus.fallIds.map((id) => w.z.faelle.find((f) => f.id === id)!.status), ['geschlossen', 'geschlossen']);
  assert.equal(w.z.gespraeche.BA.nachrichten.length, anLena); // die Abgereiste bekommt nichts mehr
  assert.equal(w.z.gespraeche.BB.nachrichten.at(-1)!.von, 'team');
  w.schaltungen.length = 0;
  await A.ticketLoesen(w.z, w.u, freigabe.id, 'Mara', STILL);
  assert.deepEqual(w.schaltungen, [{ wohnung: 'a', geraet: 'router', aktion: 'an' }]);
  w.ok();
});

// BEFUND: Überstimmt jemand einen älteren Fall derselben Buchung, entsteht ein neues Ticket, auch wenn zum selben Gerät schon eins offen ist.
// agentUeberstimmen (ablauf.ts:501) sucht kein bestehendes Ticket der Buchung (findeTicketDerBuchung), anders als der Eingang.
test('Überstimmen eines älteren Falls legt kein zweites Ticket zum selben Gerät an', async () => {
  const w = neueWelt();
  await sag(w, 'BA', 'Das WLAN geht nicht'); // R-1 startet den Router neu
  await sag(w, 'BA', 'Ja, geht wieder');
  const alt = w.z.faelle.at(-1)!;
  await sag(w, 'BA', 'Das WLAN geht nicht');
  await sag(w, 'BA', 'Nein, geht immer noch nicht'); // jetzt gibt es ein Ticket
  assert.equal(offene(w).length, 1);
  A.agentUeberstimmen(w.z, w.u, alt.id, 'Mara', 'ausnahme');
  w.ok();
  assert.deepEqual(fehlendeInvarianten(w.z).filter(([k]) => k === 'dublette').map(([, text]) => text), []);
});

// BEFUND: Der Check-out prüft nicht, ob die Buchung überhaupt in der Wohnung ist. Ein Check-out der Folgebuchung (BA2 kommt erst am 30.11.)
// schaltet dem jetzigen Gast Licht und WLAN ab, legt Reinigung und Freigabe für die bewohnte Wohnung an und die Folgebuchung gilt als abgereist.
// Der Server reicht jede buchungId durch (server.ts:352). gastCheckout (ablauf.ts:532) sollte nur die aktuelle Buchung der Wohnung annehmen.
test('Check-out einer Buchung, die noch gar nicht eingezogen ist, wird abgelehnt', async () => {
  const w = neueWelt();
  assert.equal(aktuelleBuchung(w.z, 'a', w.u.jetzt())!.id, 'BA');
  await A.gastCheckout(w.z, w.u, 'BA2').catch((e) => assert.ok(e instanceof Regelverstoss));
  w.ok();
  assert.deepEqual({ geschaltet: w.schaltungen, tickets: w.z.tickets.map((t) => t.art), ba2Abgereist: !!w.z.buchungen.find((b) => b.id === 'BA2')!.ausgecheckt }, { geschaltet: [], tickets: [], ba2Abgereist: false });
});

// BEFUND (nur im Kern, der Server hat dafür keine Adresse): Ein Notfall-Ticket lässt sich an ein anderes Ticket hängen und ist dann blockiert.
// Niemand kann es übernehmen, bis der Vorgänger erledigt ist. haengeAb (tickets.ts:109) sollte Notfälle ablehnen. verstoesse() meldet nichts.
test('ein Notfall-Ticket lässt sich nicht blockieren', () => {
  const w = neueWelt();
  A.gastPanik(w.z, w.u, 'BA', 'gas');
  const notfall = vonArt(w, 'notfall');
  assert.throws(() => T.haengeAb(w.z, w.u, notfall.id, neu(w, 'Teil bestellen').id), Regelverstoss);
  assert.equal(notfall.status, 'offen');
});

// BEFUND: Als Bearbeiter geht jeder Name durch, auch der eines Gastes. Weder der Kern noch der Server (k.person, server.ts:335-351) gleichen mit den Team-Mitgliedern ab.
// Eine Zahl oder ein Objekt als Person wirft TypeError statt Regelverstoss (hilfen.ts, mensch): Der Server antwortet dann mit einem Serverfehler statt mit einer Ablehnung.
test('Team-Aktionen nimmt nur an, wer ein Name aus dem Team ist, alles andere wird sauber abgelehnt', () => {
  const w = neueWelt();
  const t = neu(w, 'Heizung');
  for (const person of [7, {}, ['Mara'], true, 'Lena Brandt', 'Irgendwer']) assert.throws(() => T.uebernehmen(w.z, w.u, t.id, person as never), Regelverstoss, `Person ${JSON.stringify(person)}`);
  assert.equal(t.status, 'offen');
});

test('Check-out bei toter Steckdose und in einer Wohnung ohne Router: nichts hängt, es steht im Verlauf', async () => {
  const w = neueWelt();
  w.steckdoseGeht = false;
  await A.gastCheckout(w.z, w.u, 'BA');
  assert.match(vonArt(w, 'reinigung').verlauf.at(-1)!.text, /Nicht erreichbar: Licht, Router/);
  w.steckdoseGeht = true;
  await A.gastCheckout(w.z, w.u, 'BC');
  assert.deepEqual(w.schaltungen, [{ wohnung: 'c', geraet: 'licht', aktion: 'aus' }]);
  assert.equal(w.z.tickets.filter((t) => t.art === 'freigabe').length, 2);
  w.ok();
});

test('Check-out während offenem Notfall: Alarm bleibt, Freigabe wartet, gelöst wird ohne Gasttext', async () => {
  const w = neueWelt();
  await sag(w, 'BA', 'Aus der Decke läuft Wasser');
  const notfall = vonArt(w, 'notfall');
  await A.gastCheckout(w.z, w.u, 'BA');
  const freigabe = vonArt(w, 'freigabe');
  assert.ok(freigabe.haengtAbVon.includes(notfall.id));
  assert.deepEqual(alarme(w.z).map((a) => [a.art, a.wohnungId, a.licht]), [['wasser', 'a', true]]);
  T.reinigungFertig(w.z, w.u, 'a');
  assert.equal(freigabe.status, 'blockiert');
  await A.ticketLoesen(w.z, w.u, notfall.id, 'Jo', STILL);
  assert.deepEqual(alarme(w.z), []);
  assert.equal(freigabe.status, 'offen');
  assert.deepEqual([w.z.faelle.at(-1)!.status, w.z.faelle.at(-1)!.ergebnis], ['geschlossen', 'notfall']);
  assert.equal(w.z.vorschlaege.length, 0); // aus einem Notfall wird nichts gelernt
  w.ok();
});

// BEFUND: Ein Notfall, der NACH dem Check-out gemeldet wird (der Folgegast steht schon auf der Wohnungsseite), hält die Freigabe nicht auf.
// Nur checkout() (tickets.ts:254) hängt Mängel an die Freigabe. notfall() (ablauf.ts:388) und neue Wohnungs-Tickets tun es nicht.
test('Notfall nach dem Check-out hält die Freigabe der Wohnung auf', async () => {
  const w = neueWelt();
  await A.gastCheckout(w.z, w.u, 'BA');
  const freigabe = vonArt(w, 'freigabe');
  A.gastPanik(w.z, w.u, 'BA2', 'wasser'); // über den Server: Die Wohnungsseite zeigt nach dem Check-out sofort die Folgebuchung
  const notfall = vonArt(w, 'notfall');
  T.reinigungFertig(w.z, w.u, 'a');
  w.ok();
  assert.ok(freigabe.haengtAbVon.includes(notfall.id), `Freigabe ist ${freigabe.status} und hängt nur ab von [${freigabe.haengtAbVon}], Notfall ${notfall.id} ist offen`);
});

// BEFUND: Überstimmt jemand den Agenten, nachdem der Gast abgereist ist, geht das alte Ticket wieder auf: Umfang Buchung eines abgereisten Gastes,
// nicht an der Freigabe, ohne Fälligkeit. Ein NEUES Ticket bekäme an derselben Stelle Umfang Wohnung (ablauf.ts:502), das wiedergeöffnete nicht (ablauf.ts:499).
// verstoesse() meldet nichts. Fehlende Invariante siehe Bericht.
test('nach dem Check-out bleibt kein offenes Ticket am abgereisten Gast hängen, auch nicht durch Überstimmen', async () => {
  const w = neueWelt();
  await sag(w, 'BA', 'Es fehlen Handtücher');
  await A.ticketLoesen(w.z, w.u, w.z.tickets[0].id, 'Jo', { art: 'einsatz', schritte: [], gastText: 'Handtücher liegen vor der Tür.' });
  await A.gastCheckout(w.z, w.u, 'BA');
  A.agentUeberstimmen(w.z, w.u, w.z.faelle.at(-1)!.id, 'Mara', 'ausnahme');
  w.ok();
  assert.deepEqual(fehlendeInvarianten(w.z).filter(([k]) => k === 'buchung-ausgecheckt').map(([, text]) => text), []);
});

// BEFUND (nur im Kern, der Server lässt Abgereiste über aktuelleBuchung nicht mehr herein): gastSchreibt prüft buchung.ausgecheckt nicht.
// Die Nachricht eines Abgereisten legt ein Ticket mit Umfang Buchung an, das kein Check-out mehr aufräumt (ablauf.ts:99).
test('Nachricht eines ausgecheckten Gastes legt kein Ticket an seiner Buchung an', async () => {
  const w = neueWelt();
  await A.gastCheckout(w.z, w.u, 'BA');
  await A.gastSchreibt(w.z, w.u, 'BA', 'Der Fernseher zeigt kein Bild').catch((e) => assert.ok(e instanceof Regelverstoss));
  w.ok();
  assert.deepEqual(fehlendeInvarianten(w.z).filter(([k]) => k === 'buchung-ausgecheckt').map(([, text]) => text), []);
});

// BEFUND (nur im Kern, siehe oben): Ein abgereister Gast schaltet weiter das Licht der Wohnung, in der schon der nächste wohnt (ablauf.ts:150).
test('ausgecheckter Gast schaltet nichts mehr in der Wohnung', async () => {
  const w = neueWelt();
  await A.gastCheckout(w.z, w.u, 'BA');
  w.schaltungen.length = 0;
  await A.gastSchaltet(w.z, w.u, 'BA', 'an').catch((e) => assert.ok(e instanceof Regelverstoss));
  await A.gastSchreibt(w.z, w.u, 'BA', 'Mach bitte das Licht aus').catch((e) => assert.ok(e instanceof Regelverstoss));
  assert.deepEqual(w.schaltungen, []);
});

test('Verwerfen: Fall endet ohne Wertung, abhängige Tickets werden frei, Zähler der Regel stimmen', async () => {
  const w = neueWelt();
  await sag(w, 'BA', 'Die Spülmaschine blinkt und zeigt E24');
  const mangel = w.z.tickets[0];
  await A.gastCheckout(w.z, w.u, 'BA');
  const freigabe = vonArt(w, 'freigabe');
  T.reinigungFertig(w.z, w.u, 'a');
  assert.equal(freigabe.status, 'blockiert');
  const n = w.z.gespraeche.BA.nachrichten.length;
  A.ticketVerwerfen(w.z, w.u, mangel.id, 'Deniz', 'doppelt');
  assert.deepEqual([mangel.status, freigabe.status], ['hinfaellig', 'offen']);
  assert.deepEqual([w.z.faelle.at(-1)!.status, w.z.faelle.at(-1)!.ergebnis], ['geschlossen', undefined]);
  assert.equal(w.z.gespraeche.BA.nachrichten.length, n); // Gast ist weg: keine Nachricht
  assert.throws(() => A.ticketVerwerfen(w.z, w.u, vonArt(w, 'reinigung').id, 'Deniz', 'x'), /geht nicht/); // gelöst bleibt gelöst
  w.ok();

  // Ticket nach "Regel hat nicht geholfen": verwerfen zählt die Regel nicht noch einmal
  const r1 = w.z.regeln.find((r) => r.id === 'R-1')!;
  await sag(w, 'BB', 'Das WLAN geht nicht');
  await sag(w, 'BB', 'Nein, geht immer noch nicht');
  const wlan = w.z.tickets.at(-1)!;
  const [erfolge, fehlschlaege] = [r1.erfolge, r1.fehlschlaege];
  A.ticketVerwerfen(w.z, w.u, wlan.id, 'Mara', '');
  assert.deepEqual([r1.erfolge, r1.fehlschlaege, r1.offen], [erfolge, fehlschlaege, 0]);
  assert.match(wlan.verlauf.at(-1)!.text, /verworfen von Mara: ohne Angabe/);
  assert.match(w.agent('BB'), /Anliegen geschlossen/);
  w.ok();
});

// ---------- Notfall ----------

test('Notfall per Text und per Knopf: ein Ticket und ein Alarm je Wohnung und Art, gelöst ist der Alarm weg', async () => {
  const w = neueWelt();
  await sag(w, 'BA', 'Es riecht nach Gas');
  A.gastPanik(w.z, w.u, 'BA', 'gas');
  A.gastPanik(w.z, w.u, 'BA', 'gas');
  await sag(w, 'BA', 'Ich rieche immer noch Gas');
  assert.equal(w.z.tickets.length, 1);
  assert.equal(alarme(w.z).length, 1);
  A.gastPanik(w.z, w.u, 'BB', 'gas'); // andere Wohnung: eigener Alarm
  A.gastPanik(w.z, w.u, 'BB', 'strom');
  A.gastPanik(w.z, w.u, 'BC', 'feuer');
  A.gastPanik(w.z, w.u, 'BC', 'wasser');
  assert.deepEqual(alarme(w.z).map((a) => [a.wohnungId, a.art, a.licht]), [['a', 'gas', false], ['b', 'gas', false], ['b', 'strom', false], ['c', 'feuer', true], ['c', 'wasser', true]]);
  for (const art of ['langeweile', '', '__proto__', undefined, 7]) assert.throws(() => A.gastPanik(w.z, w.u, 'BA', art as NotfallArt), Regelverstoss);
  assert.equal(w.z.tickets.length, 5);
  assert.ok(w.z.tickets.every((t) => t.art === 'notfall' && t.team === 'notdienst' && t.dringlichkeit === 'kritisch' && t.status === 'offen'));
  w.ok();
  // lösen und verwerfen nehmen den Alarm weg, danach kann derselbe Notfall neu entstehen
  await A.ticketLoesen(w.z, w.u, w.z.tickets[0].id, 'Mara', { art: 'einsatz', schritte: [], gastText: 'Entwarnung, das Gas ist abgestellt.' });
  A.ticketVerwerfen(w.z, w.u, w.z.tickets[1].id, 'Mara', 'Fehlalarm');
  assert.deepEqual(alarme(w.z).map((a) => `${a.wohnungId}:${a.art}`), ['b:strom', 'c:feuer', 'c:wasser']);
  A.gastPanik(w.z, w.u, 'BA', 'gas');
  assert.equal(alarme(w.z).filter((a) => a.wohnungId === 'a').length, 1);
  assert.equal(w.z.tickets.length, 6);
  w.ok();
});

test('Notfall läuft auch, wenn ein Mensch das Gespräch führt, und nimmt dem Gast kein offenes Ticket weg', async () => {
  const w = neueWelt();
  await sag(w, 'BA', 'Der Fernseher zeigt kein Bild');
  A.gespraechUebernehmen(w.z, w.u, 'BA', 'Mara');
  await sag(w, 'BA', 'Die Steckdose schlägt Funken');
  assert.deepEqual(alarme(w.z).map((a) => [a.art, a.licht]), [['strom', false]]);
  assert.deepEqual(w.z.tickets.map((t) => [t.art, t.status]), [['gast', 'offen'], ['notfall', 'offen']]);
  assert.deepEqual(T.gastSicht(w.z, 'BA').map((s) => s.titel), ['Fernseher, kein Bild', 'Notfall gemeldet']);
  w.ok();
});

// BEFUND: Gas und Feuer in derselben Wohnung: alarme() liefert für die Wohnung einen Alarm mit licht:true, der Server (gleicheBlinker, server.ts:77)
// lässt die Lampe dann blinken, obwohl dort Gas gemeldet ist. Die Regel "bei Gas wird nichts geschaltet" gilt nur je Alarm, nicht je Wohnung (notfall.ts:88).
test('solange in der Wohnung Gas oder Strom offen ist, blinkt dort keine Lampe, auch nicht wegen eines zweiten Notfalls', () => {
  const w = neueWelt();
  A.gastPanik(w.z, w.u, 'BA', 'gas');
  A.gastPanik(w.z, w.u, 'BA', 'feuer');
  w.ok();
  assert.deepEqual(alarme(w.z).filter((a) => a.wohnungId === 'a' && a.licht).map((a) => `Lampe blinkt wegen ${a.art}`), []);
});

// BEFUND: "Bei Gas wird nichts geschaltet: Ein Schaltfunke kann zünden" gilt nur fürs Blinken. Bei offenem Gas-Notfall schalten weiter:
// der Schalter der Gastseite (ablauf.ts:150), der Textbefehl (ablauf.ts:166/393), die WLAN-Regel mit Router-Neustart (ablauf.ts:286) und der Check-out (ablauf.ts:548).
test('bei offenem Gas-Notfall schaltet in der Wohnung nichts mehr', async () => {
  const w = neueWelt();
  A.gastPanik(w.z, w.u, 'BA', 'gas');
  const geschaltet: string[] = [];
  const pruefe = async (name: string, tu: () => unknown) => {
    w.schaltungen.length = 0;
    await Promise.resolve().then(tu).catch((e) => assert.ok(e instanceof Regelverstoss, String(e)));
    w.weiter(1);
    if (w.schaltungen.length) geschaltet.push(`${name}: ${w.schaltungen.map((s) => `${s.geraet} ${s.aktion}`).join(', ')}`);
  };
  await pruefe('Schalter der Gastseite', () => A.gastSchaltet(w.z, w.u, 'BA', 'an'));
  await pruefe('Textbefehl', () => A.gastSchreibt(w.z, w.u, 'BA', 'Mach bitte das Licht an'));
  await pruefe('WLAN-Regel', () => A.gastSchreibt(w.z, w.u, 'BA', 'Das WLAN geht nicht'));
  await pruefe('Check-out', () => A.gastCheckout(w.z, w.u, 'BA'));
  w.ok();
  assert.deepEqual(geschaltet, []);
});

// BEFUND: Der Notfall der Wohnung ist noch offen, der Gast hat gewechselt, der neue Gast drückt denselben Knopf: Er bekommt keinen Fall.
// In seiner Gastsicht steht kein Notfall, und die Entwarnung des Notdienstes erreicht ihn nie (der alte Gast ist weg, ein Gasttext wird nicht einmal verlangt).
// notfall() (ablauf.ts:381) hängt bei "schon" nur eine Notiz an, statt für eine andere Buchung einen eigenen Fall ans Ticket zu hängen.
test('zweiter Gast meldet den offenen Notfall der Wohnung: Er sieht ihn und bekommt die Entwarnung', async () => {
  const w = neueWelt();
  await sag(w, 'BA', 'Es riecht nach Gas');
  await A.gastCheckout(w.z, w.u, 'BA');
  A.gastPanik(w.z, w.u, 'BA2', 'gas');
  assert.equal(w.z.tickets.filter((t) => t.art === 'notfall').length, 1); // nicht stapelbar: stimmt
  const sieht = T.gastSicht(w.z, 'BA2').some((s) => s.titel === 'Notfall gemeldet');
  await A.ticketLoesen(w.z, w.u, vonArt(w, 'notfall').id, 'Mara', { art: 'einsatz', schritte: [], gastText: 'Entwarnung: Das Gas ist abgestellt.' });
  const entwarnung = w.z.gespraeche.BA2.nachrichten.some((n) => n.von === 'team' && /Entwarnung/.test(n.text));
  w.ok();
  assert.deepEqual({ sieht, entwarnung }, { sieht: true, entwarnung: true });
});

// ---------- Gastsicht ----------

test('Gastsicht: nur die eigene Buchung, auch beim Hausticket und nach dem Gastwechsel, und nichts Internes', async () => {
  const w = neueWelt();
  await sag(w, 'BA', 'Die Heizung bleibt kalt');
  await sag(w, 'BB', 'Die Heizung bleibt kalt');
  await sag(w, 'BA', 'Die Spülmaschine blinkt und zeigt E24');
  await sag(w, 'BA', 'Die Nachbarn machen Krach');
  const [haus, mangel, laerm] = w.z.tickets;
  T.uebernehmen(w.z, w.u, haus.id, 'Deniz');
  T.notiz(w.u, haus, 'Deniz', 'Lena Brandt nervt, Jonas Keller auch. Regel R-3 passt nicht.');
  A.teamWechsel(w.z, w.u, mangel.id, 'vor_ort', 'Mara');
  await A.gastCheckout(w.z, w.u, 'BA');
  await sag(w, 'BA2', 'Der Fernseher zeigt kein Bild');
  const tv = w.z.tickets.at(-1)!;
  const ids = (b: string) => T.gastSicht(w.z, b).map((s) => s.id);
  assert.deepEqual(ids('BA'), [haus.id, mangel.id, laerm.id]);
  assert.deepEqual(ids('BB'), [haus.id]);
  assert.deepEqual(ids('BA2'), [tv.id]); // weder der Mangel der Wohnung noch Reinigung oder Freigabe
  assert.deepEqual(ids('BC'), []);
  assert.deepEqual(ids('gibt-es-nicht'), []);
  for (const b of w.z.buchungen) assert.deepEqual(sichtFehler(w.z, b.id), []);
  assert.deepEqual(T.gastSicht(w.z, 'BB')[0], { ...T.gastSicht(w.z, 'BA')[0] }); // beide Gäste lesen zum Hausticket dasselbe
  assert.match(T.gastSicht(w.z, 'BB')[0].stand, /^In Arbeit\. Jemand kümmert sich gerade darum\. Es betrifft mehrere Wohnungen im Haus\.$/);
  w.ok();
});

test('Lösung eines Haustickets: Jeder Gast liest seinen eigenen Namen, nie den des anderen', async () => {
  const w = neueWelt();
  await sag(w, 'BA', 'Die Heizung bleibt kalt');
  await sag(w, 'BB', 'Die Heizung bleibt kalt');
  await A.ticketLoesen(w.z, w.u, w.z.tickets[0].id, 'Deniz', { art: 'anleitung', schritte: ['Liebe Frau Brandt, drehen Sie das Ventil ganz auf.'], gastText: 'Hallo Lena, die Heizung im Haus läuft wieder.' });
  const letzte = (b: string) => JSON.stringify(w.z.gespraeche[b].nachrichten.filter((n) => n.von === 'team'));
  assert.match(letzte('BB'), /Hallo Jonas/);
  assert.doesNotMatch(letzte('BB'), /Lena|Brandt/);
  assert.match(letzte('BA'), /Hallo Lena/);
  assert.doesNotMatch(letzte('BA'), /Jonas|Keller/);
  w.ok();
});

test('Gastsicht: Stufe und Satz passen in jedem Status', async () => {
  const w = neueWelt();
  await sag(w, 'BA', 'Der Fernseher zeigt kein Bild');
  const t = w.z.tickets[0];
  const sicht = () => T.gastSicht(w.z, 'BA')[0];
  const zeiten = () => sicht().stufen.map((s) => Boolean(s.um));
  assert.deepEqual([sicht().stufe, sicht().erledigt, zeiten()], [0, false, [true, false, false]]);
  const davor = neu(w, 'Teil bestellen');
  T.haengeAb(w.z, w.u, t.id, davor.id);
  assert.deepEqual([sicht().stufe, sicht().stand, zeiten()], [1, 'In Arbeit. Bei uns läuft noch ein Schritt davor.', [true, true, false]]);
  T.schliesse(w.z, w.u, davor.id, 'Deniz', 'da');
  w.weiter(3);
  T.uebernehmen(w.z, w.u, t.id, 'Deniz');
  assert.deepEqual([sicht().stufe, sicht().stand, zeiten()], [1, 'In Arbeit. Jemand kümmert sich gerade darum.', [true, true, false]]);
  w.weiter(3);
  await A.ticketLoesen(w.z, w.u, t.id, 'Deniz', ANLEITUNG);
  assert.deepEqual([sicht().stufe, sicht().erledigt, sicht().stand, zeiten()], [1, false, 'Lösung ist da. Hat es geholfen?', [true, true, false]]);
  w.weiter(3);
  await sag(w, 'BA', 'Ja, geht wieder');
  assert.deepEqual([sicht().stufe, sicht().erledigt, sicht().stand, zeiten()], [2, true, 'Erledigt.', [true, true, true]]);
  assert.equal(sicht().stufen[2].um, t.geloestUm);
  // hinfällig: für den Gast ebenfalls erledigt, mit Uhrzeit
  await sag(w, 'BA', 'Die Nachbarn machen Krach');
  w.weiter(3);
  await A.gastCheckout(w.z, w.u, 'BA');
  const laerm = T.gastSicht(w.z, 'BA')[1];
  assert.deepEqual([laerm.stufe, laerm.erledigt, laerm.stand, laerm.stufen.map((s) => Boolean(s.um))], [2, true, 'Erledigt.', [true, true, true]]);
  for (const b of w.z.buchungen) assert.deepEqual([...sichtFehler(w.z, b.id), ...stufenFehler(w.z, b.id)], []);
  w.ok();
});

// BEFUND: Wird ein Ticket übernommen und zurückgegeben (oder nach einer Übernahme wiedergeöffnet), zeigt die Gastseite Stufe "Gemeldet",
// aber an "In Arbeit" steht weiter eine Uhrzeit. gastSicht (tickets.ts:284) nimmt die erste Übernahme aus dem Verlauf, egal in welchem Status das Ticket jetzt ist.
test('Gastsicht: eine Stufe, die nicht erreicht ist, trägt keine Uhrzeit', async () => {
  const w = neueWelt();
  await sag(w, 'BA', 'Der Fernseher zeigt kein Bild');
  const t = w.z.tickets[0];
  w.weiter(5);
  T.uebernehmen(w.z, w.u, t.id, 'Deniz');
  w.weiter(5);
  T.zurueckgeben(w.z, w.u, t.id, 'Deniz');
  assert.equal(T.gastSicht(w.z, 'BA')[0].stufe, 0);
  assert.deepEqual(stufenFehler(w.z, 'BA'), []);
});

// BEFUND (Server, hier nachgestellt): gastStand (server.ts:285) gibt regelHinweis bis zum ersten Komma an den Gast. Bei gelernten Regeln fällt so
// Fall-Nummer und Name weg, bei Regeln aus dem Start-Playbook steht die Regel-Id aber vor dem ersten Komma (ablauf.ts:84): "Angewendet: Regel R-1 aus dem Start-Playbook".
test('was der Server dem Gast als Regelhinweis gibt, enthält keine Regel-Id', async () => {
  const w = neueWelt();
  await sag(w, 'BB', 'Das WLAN geht nicht');
  const anGast = w.z.gespraeche.BB.nachrichten.map((n) => n.regelHinweis?.split(',')[0]).filter(Boolean); // dieselbe Kürzung wie in gastStand
  assert.equal(anGast.length, 1);
  assert.deepEqual(anGast.filter((h) => /\bR-\d+\b/.test(h!)), []);
});

// ---------- Zufallslauf ----------

const SAETZE = [
  'Die Heizung bleibt kalt', 'Die Heizung bleibt kalt', 'Das WLAN geht nicht', 'Kein warmes Wasser', 'Die Therme zeigt F28', 'Die Spülmaschine blinkt und zeigt E24', 'Die Spülmaschine blinkt',
  'Der Fernseher zeigt kein Bild', 'Es fehlen Handtücher', 'Die Nachbarn machen Krach', 'Das Bad ist dreckig', 'Die Schlüsselbox klemmt', 'Können wir später auschecken?', 'Hier stimmt was nicht',
  'ja', 'Ja, geht wieder', 'nein', 'Nein, hat nicht geholfen', 'Nein, geht immer noch nicht', 'jetzt tropft es', 'wann kommt denn jemand?', 'keiner', 'E24', 'Danke',
  'Es riecht nach Gas', 'Aus der Decke läuft Wasser', 'Die Steckdose schlägt Funken', 'Es brennt in der Küche', 'Mach bitte das Licht an', 'Starte den Router neu',
];
const LOESUNGEN = [ANLEITUNG, { art: 'anleitung' as const, schritte: ['Ventil ganz aufdrehen.'], gastText: 'Hallo Lena, dreh bitte das Ventil auf.' }, EINSATZ, STILL, { art: 'anleitung' as const, schritte: [], gastText: '' }];
const LEUTE = ['Mara', 'Deniz', 'Jo', 'Mara', 'Deniz', 'Jo', '', 'System', ' agent '];
const TEAMS: Team[] = ['gaesteservice', 'technik', 'reinigung', 'vor_ort', 'notdienst'];
const ARTEN = ['gas', 'feuer', 'wasser', 'strom', 'langeweile'] as NotfallArt[];
const FOTOS: (Gelesen | null)[] = [{ merkmale: { klasse: 'geraet', geraet: 'spuelmaschine', fehlercode: 'E24', symptome: ['blinkt'] } }, { merkmale: { klasse: 'geraet', geraet: 'heizung', symptome: ['kalt'] } }, { notfall: 'wasser' }, null];

class Leer extends Error {}

// xorshift32, damit der Lauf nicht dieselben Folgen zieht wie test/zufall.test.ts
function wuerfel(saat: number) {
  let x = (Math.imul(saat, 2654435761) >>> 0) || 1;
  return () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x / 4294967296;
  };
}

type Lauf = { befunde: Map<string, { n: number; beispiele: string[] }>; aktionen: number; abgelehnt: number; geglueckt: Map<string, number> };

// wieServer: Gäste kommen wie im Server über die Wohnung herein (aktuelleBuchung), Abgereiste also nicht mehr,
// und es gibt nur Aktionen, für die der Server eine Adresse hat. Sonst: der Kern direkt, mit jeder Buchung.
async function zufallslauf(wieServer: boolean, laeufe = 300, schritte = 40): Promise<Lauf> {
  const lauf: Lauf = { befunde: new Map(), aktionen: 0, abgelehnt: 0, geglueckt: new Map() };
  const melde = (art: string, text: string) => {
    const e = lauf.befunde.get(art) ?? { n: 0, beispiele: [] };
    e.n++;
    if (e.beispiele.length < 3) e.beispiele.push(text);
    lauf.befunde.set(art, e);
  };
  for (let saat = 1; saat <= laeufe; saat++) {
    const r = wuerfel(saat);
    const aus = <X>(liste: readonly X[]): X => {
      if (!liste.length) throw new Leer();
      return liste[Math.floor(r() * liste.length)];
    };
    const w = neueWelt();
    const { z, u } = w;
    u.leseFoto = async () => aus(FOTOS);
    const gast = (): string => {
      if (!wieServer) return aus(z.buchungen).id;
      const b = aktuelleBuchung(z, aus(z.wohnungen).id, u.jetzt());
      if (!b) throw new Leer();
      return b.id;
    };
    const liste: [number, string, () => unknown][] = [
      [12, 'gast', () => A.gastSchreibt(z, u, gast(), aus(SAETZE))],
      [1, 'foto', () => A.gastFoto(z, u, gast(), { daten: 'QUJD' })],
      [3, 'panik', () => A.gastPanik(z, u, gast(), aus(ARTEN))],
      [1, 'schalter', () => A.gastSchaltet(z, u, gast(), aus(['an', 'aus', 'neustart']) as Schaltaktion)],
      [4, 'übernehmen', () => T.uebernehmen(z, u, aus(z.tickets).id, aus(LEUTE))],
      // Seit nur noch zurückgeben darf, wer das Ticket bearbeitet: in der Hälfte der Versuche ist es der Bearbeiter selbst, sonst irgendwer (wird abgelehnt).
      [2, 'zurückgeben', () => {
        const t = aus(z.tickets);
        return T.zurueckgeben(z, u, t.id, r() < 0.5 ? (t.bearbeiter ?? aus(LEUTE)) : aus(LEUTE));
      }],
      [8, 'lösen', () => A.ticketLoesen(z, u, aus(z.tickets).id, aus(LEUTE), aus(LOESUNGEN))],
      [1, 'freigeben', () => A.regelFreigeben(z, u, aus(z.tickets).id, aus(z.regeln).id, aus(LEUTE))],
      [3, 'team', () => A.teamWechsel(z, u, aus(z.tickets).id, aus(TEAMS), aus(LEUTE))],
      [2, 'verwerfen', () => A.ticketVerwerfen(z, u, aus(z.tickets).id, aus(LEUTE), 'doppelt')],
      [2, 'überstimmen', () => A.agentUeberstimmen(z, u, aus(z.faelle).id, aus(LEUTE), aus(['ausnahme', 'pruefung'] as const))],
      [2, 'checkout', async () => {
        if (!(await A.gastCheckout(z, u, aus(z.buchungen).id)).length) throw new Leer();
      }],
      [3, 'reinigung', () => {
        if (!A.reinigungFertig(z, u, aus(z.wohnungen).id)) throw new Leer();
      }],
      [1, 'gespräch übernehmen', () => A.gespraechUebernehmen(z, u, aus(z.buchungen).id, aus(LEUTE))],
      [1, 'gespräch zurück', () => A.gespraechZurueckgeben(z, u, aus(z.buchungen).id, aus(LEUTE))],
      [1, 'team schreibt', () => A.teamSchreibt(z, u, aus(z.buchungen).id, aus(LEUTE), 'Ich schaue es mir an.')],
      // schliesse, macheHinfaellig und oeffneWieder direkt aus tickets.ts fehlen mit Absicht: Sie lassen den Fall liegen, der Weg führt über ablauf.ts
      ...(wieServer ? [] : ([[2, 'abhängig', () => T.haengeAb(z, u, aus(z.tickets.filter((t) => t.art !== 'notfall')).id, aus(z.tickets).id)]] as [number, string, () => unknown][])),
    ];
    const summe = liste.reduce((s, [g]) => s + g, 0);
    const spur: string[] = [];
    for (let i = 0; i < schritte; i++) {
      let x = r() * summe;
      const [, name, tu] = liste.find(([g]) => (x -= g) < 0)!;
      w.steckdoseGeht = r() > 0.1;
      w.weiter(1 + Math.floor(r() * 20));
      spur.push(name);
      const wo = `Saat ${saat}, Schritt ${i} (${spur.slice(-5).join(' > ')})`;
      const vorher = bild(z);
      const status = new Map(z.tickets.map((t) => [t.id, t.status]));
      const fertige = new Map(z.tickets.filter(T.erledigt).map((t) => [t.id, JSON.stringify(t)]));
      const gasWohnungen = new Set(alarme(z).filter((a) => GAS_STROM.includes(a.art)).map((a) => a.wohnungId));
      const geschaltet = w.schaltungen.length;
      try {
        await tu();
        lauf.geglueckt.set(name, (lauf.geglueckt.get(name) ?? 0) + 1);
      } catch (e) {
        if (e instanceof Regelverstoss) {
          if (bild(z) !== vorher) melde(`halb:${name}`, `${wo}: abgelehnt („${e.message}“), aber der Zustand ist verändert`);
        } else if (!(e instanceof Leer)) melde('absturz', `${wo}: ${(e as Error).stack}`);
        lauf.abgelehnt++;
      }
      lauf.aktionen++;

      // Pflicht: Invarianten, erlaubte Wechsel, Gastsicht
      for (const v of verstoesse(z)) melde('verstoesse', `${wo}: ${v}`);
      for (const t of z.tickets) {
        const alt = status.get(t.id);
        if (alt && alt !== t.status && !T.UEBERGAENGE[alt].includes(t.status)) melde('uebergang', `${wo}: ${t.id} von ${alt} nach ${t.status}`);
        if (!alt && t.status !== 'offen' && t.status !== 'blockiert') melde('uebergang', `${wo}: ${t.id} entsteht als ${t.status}`);
        const fertig = fertige.get(t.id);
        if (fertig && T.erledigt(t) && alt === t.status && fertig !== JSON.stringify(t)) melde('erledigt-angefasst', `${wo}: ${t.id} (${t.status}) wurde verändert: ${fertig} -> ${JSON.stringify(t)}`);
      }
      if (z.tickets.length < status.size) melde('uebergang', `${wo}: Ticket verschwunden`);
      for (const b of z.buchungen) {
        for (const f of sichtFehler(z, b.id)) melde('gastsicht', `${wo}: ${f}`);
        for (const f of stufenFehler(z, b.id)) melde('stufen-zeiten', `${wo}: ${f}`);
      }
      // Zusatz: was fachlich gelten sollte, verstoesse() aber nicht prüft
      for (const [art, text] of fehlendeInvarianten(z)) melde(art, `${wo}: ${text}`);
      const neuGeschaltet = w.schaltungen.slice(geschaltet).filter((s) => gasWohnungen.has(s.wohnung));
      if (neuGeschaltet.length) melde('schalten-bei-gas-strom', `${wo}: ${name} schaltet ${neuGeschaltet.map((s) => `${s.geraet} ${s.aktion} in ${s.wohnung}`).join(', ')}`);
    }
  }
  return lauf;
}

const kern = zufallslauf(false);
const server = zufallslauf(true);
const zeige = (l: Lauf, art: string | RegExp) => [...l.befunde].filter(([k]) => (typeof art === 'string' ? k === art : art.test(k))).flatMap(([k, e]) => [`${k}: ${e.n} mal`, ...e.beispiele]);
const beide = async (art: string | RegExp) => [...zeige(await kern, art).map((x) => `Kern direkt, ${x}`), ...zeige(await server, art).map((x) => `wie Server, ${x}`)];

test('Zufallslauf, 2 x 300 Läufe mit je 40 Schritten: verstoesse() bleibt nach jedem Schritt leer, nichts stürzt ab', async () => {
  assert.deepEqual(await beide('verstoesse'), []);
  assert.deepEqual(await beide('absturz'), []);
  // der Lauf prüft nur etwas, wenn die Aktionen auch durchkommen
  for (const [l, namen] of [[await kern, ['abhängig']], [await server, []]] as [Lauf, string[]][]) {
    for (const name of ['gast', 'panik', 'übernehmen', 'zurückgeben', 'lösen', 'team', 'verwerfen', 'überstimmen', 'checkout', 'reinigung', 'gespräch übernehmen', ...namen]) assert.ok((l.geglueckt.get(name) ?? 0) >= 20, `Aktion „${name}“ kommt kaum durch: ${l.geglueckt.get(name) ?? 0}`);
    console.log(`      ${l.aktionen} Aktionen, ${l.abgelehnt} abgelehnt oder leer`);
  }
});

test('Zufallslauf: jeder Statuswechsel steht in UEBERGAENGE, kein Ticket verschwindet oder entsteht fertig', async () => {
  assert.deepEqual(await beide('uebergang'), []);
});

test('Zufallslauf: Gastsicht jeder Buchung zeigt nur eigene Tickets, nur die sechs Felder, nur feste Sätze, Stufe passt zum Status', async () => {
  assert.deepEqual(await beide('gastsicht'), []);
});

test('Zufallslauf: erledigte Tickets werden nicht still weiterbearbeitet', async () => {
  assert.deepEqual(await beide('erledigt-angefasst'), []);
});

test('Zufallslauf: eine abgelehnte Aktion lässt den Zustand, wie er war', async () => {
  assert.deepEqual(await beide(/^halb:/), []);
});

test('Zufallslauf: ein Alarm je Wohnung und Art, kein Alarm für Gas oder Strom lässt die Lampe blinken, Lösung nur an gelösten Tickets', async () => {
  assert.deepEqual(await beide(/^(alarm-doppelt|lampe-bei-gas-strom|geloest-um|loesung-ohne-geloest)$/), []);
});

// Ab hier: Zustände, die fachlich falsch sind, die verstoesse() aber durchlässt. Gezählt wird nur der Lauf "wie Server", also was über die Oberfläche erreichbar ist.
const nurServer = async (art: string) => zeige(await server, art);

// BEFUND: siehe "wiedergeöffnetes Ticket ..." oben. Fehlende Invariante: offen oder blockiert heißt kein Bearbeiter.
test('Zufallslauf: kein offenes oder blockiertes Ticket trägt einen Bearbeiter', async () => {
  assert.deepEqual(await nurServer('offen-mit-bearbeiter'), []);
});

// BEFUND: siehe "nach dem Check-out bleibt kein offenes Ticket am abgereisten Gast hängen" und "Nachricht eines ausgecheckten Gastes" oben.
// Gezählt werden hier beide Läufe: Über die Oberfläche braucht es Überstimmen nach dem Check-out, im Kern reicht eine Nachricht des Abgereisten.
test('Zufallslauf: kein unerledigtes Ticket hat den Umfang einer ausgecheckten Buchung', async () => {
  assert.deepEqual(await beide('buchung-ausgecheckt'), []);
});

// BEFUND: siehe "Notfall nach dem Check-out hält die Freigabe der Wohnung auf" oben.
test('Zufallslauf: eine offene Freigabe wartet auf jeden offenen Notfall und Mangel ihrer Wohnung', async () => {
  assert.deepEqual(await nurServer('freigabe-ohne-mangel'), []);
});

// BEFUND: siehe "solange in der Wohnung Gas oder Strom offen ist, blinkt dort keine Lampe" oben.
test('Zufallslauf: keine blinkende Lampe in einer Wohnung mit offenem Gas- oder Strom-Notfall', async () => {
  assert.deepEqual(await nurServer('lampe-in-gaswohnung'), []);
});

// BEFUND: siehe "bei offenem Gas-Notfall schaltet in der Wohnung nichts mehr" oben.
test('Zufallslauf: bei offenem Gas- oder Strom-Notfall wird in der Wohnung nichts geschaltet', async () => {
  assert.deepEqual(await nurServer('schalten-bei-gas-strom'), []);
});

// BEFUND: siehe "zweite Meldung zum selben Gerät ..." oben.
test('Zufallslauf: keine zwei offenen Gast-Tickets derselben Buchung zum selben Gerät', async () => {
  assert.deepEqual(await nurServer('dublette'), []);
});

// Nur wie Server: Im Kern darf auch ein Gast schreiben, der noch gar nicht angereist ist, dann hat dieselbe Wohnung zwei Buchungs-Tickets.
test('Zufallslauf: keine zwei offenen Gast-Tickets im selben Haus zu Heizung, Router oder Therme', async () => {
  assert.deepEqual(await nurServer('dublette-haus'), []);
});

// BEFUND: siehe "Gastsicht: eine Stufe, die nicht erreicht ist, trägt keine Uhrzeit" oben.
test('Zufallslauf: Stufen-Uhrzeiten der Gastsicht passen zur Stufe', async () => {
  assert.deepEqual(await nurServer('stufen-zeiten'), []);
});

test('Zufallslauf: kein Fall wartet auf die Antwort eines abgereisten Gastes', async () => {
  assert.deepEqual(await nurServer('wartet-auf-abgereisten'), []);
});

test('Fehlalarm: Der Gast hebt seinen Notfall selbst auf, das Ticket schließt ohne Lösung', () => {
  const w = neueWelt();
  assert.throws(() => A.gastEntwarnt(w.z, w.u, 'BA'), Regelverstoss); // kein Notfall offen
  A.gastPanik(w.z, w.u, 'BA', 'wasser');
  assert.equal(alarme(w.z).length, 1);
  A.gastEntwarnt(w.z, w.u, 'BA');
  const t = vonArt(w, 'notfall');
  assert.deepEqual({ alarme: alarme(w.z).length, status: t.status, verstoesse: verstoesse(w.z) }, { alarme: 0, status: 'hinfaellig', verstoesse: [] });
  assert.match(t.verlauf.at(-1)!.text, /Fehlalarm/);
});
