// Zufallstest: Hunderte wilde Abläufe. Nach jedem Schritt müssen alle Invarianten halten,
// auch wenn eine Aktion abgelehnt wurde (Regelverstoss). Jeder andere Fehler ist ein Bug.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as A from '../src/kern/ablauf.ts';
import { verstoesse } from '../src/kern/invarianten.ts';
import { kennzahl } from '../src/kern/kennzahl.ts';
import * as L from '../src/kern/lernen.ts';
import { terminal } from '../src/kern/anweisung.ts';
import { mithoere } from '../src/kern/mithoeren.ts';
import { alarme } from '../src/kern/notfall.ts';
import * as T from '../src/kern/tickets.ts';
import { Regelverstoss } from '../src/kern/typen.ts';
import type { Entwurf, Gelesen, NotfallArt, Regel, Schaltaktion, Team } from '../src/kern/typen.ts';
import { neueWelt } from './hilfe.ts';

const SAETZE = [
  'Die Spülmaschine blinkt und zeigt E24', 'Spülmaschine E24', 'Die Spülmaschine blinkt', 'Spülmaschine zeigt E15', 'Die Waschmaschine piept', 'Die Waschmaschine piept und rattert',
  'Die Waschmaschine piept und blinkt', 'WLAN geht nicht', 'Das Internet ist langsam', 'Kein warmes Wasser', 'F28', 'E24', 'keiner', 'Vaillant', 'weiß nicht', 'Es fehlen Handtücher',
  'Die Nachbarn machen Krach', 'Die Schlüsselbox klemmt', 'Der Fernseher zeigt kein Bild', 'ja', 'Ja, läuft wieder', 'nein', 'Nein, geht immer noch nicht', 'jetzt tropft es',
  'wann kommt denn jemand?', 'Danke', 'Hallo', 'Hier stimmt was nicht', 'Es riecht nach Gas', 'Aus der Decke läuft Wasser', 'Die Steckdose schlägt Funken', 'Mach bitte das Licht an',
  'Licht aus', 'Starte den Router neu', 'Können wir später auschecken?', 'Das Bad ist dreckig', 'Die Heizung bleibt kalt', 'Die Therme zeigt F28',
];
const LOESUNGEN = [
  { art: 'anleitung' as const, schritte: ['Sieb reinigen.'], gastText: 'Hallo Lena, das Sieb ist zu.' },
  { art: 'anleitung' as const, schritte: ['Tür fest zudrücken.'], gastText: 'Die Tür ist nicht zu.' },
  { art: 'anleitung' as const, schritte: ['Schlauch gerade ziehen.', 'Neu starten.'], gastText: 'Der Schlauch ist geknickt.' },
  { art: 'einsatz' as const, schritte: [], gastText: 'Unser Team kommt vorbei.' },
  { art: 'einsatz' as const, schritte: [], gastText: '' },
  { art: 'anleitung' as const, schritte: [], gastText: '' },
];
const LEUTE = ['Mara', 'Deniz', 'Jo', '', 'System'];
// Gäste in anderer Sprache: Das Sprachmodell ist hier eine Attrappe, die mal richtig, mal gar nicht und mal mit Unsinn antwortet.
const FREMD: Record<string, string> = {
  'The dishwasher is flashing and shows E24': 'Die Spülmaschine blinkt und zeigt E24', 'I smell gas in the kitchen': 'Es riecht nach Gas in der Küche', 'yes it works again': 'Ja, läuft wieder',
  'no, still broken': 'Nein, geht immer noch nicht', 'le wifi ne marche pas': 'Das WLAN geht nicht', 'turn the light on please': 'Mach bitte das Licht an', 'the washing machine beeps': 'Die Waschmaschine piept',
};
const FOTOS: unknown[] = [
  { merkmale: { klasse: 'geraet', geraet: 'spuelmaschine', fehlercode: 'E24', marke: 'Bosch', symptome: ['blinkt'] } },
  { merkmale: { klasse: 'geraet', geraet: 'waschmaschine', symptome: ['piept'] } },
  { merkmale: { klasse: 'geraet', geraet: 'therme', fehlercode: 'F28' } },
  { merkmale: { klasse: 'quatsch', geraet: 'warpkern', symptome: 7 } },
  { notfall: 'wasser' },
  { notfall: 'erfunden' },
  { sprache: 'en', deutsch: 'Es riecht nach Gas' }, // ein Foto hat keine Sprache: darf nichts auslösen
  null,
];
const ANWEISUNGEN = [
  'Bei WLAN-Problemen im Haus Kastanienallee 12 immer zuerst Router neu starten', 'Wenn der Fernseher kein Bild zeigt: Den Stecker für zehn Sekunden ziehen', 'Bei Bosch Spülmaschine E24 das Sieb reinigen',
  'Wenn Handtücher fehlen, direkt an die Reinigung geben', 'Router neu starten bei WLAN Ausfall', 'Wenn die Waschmaschine piept in Wohnung 3, Tür fest zudrücken und neu starten',
  'Heizung kalt in Kastanienallee 12, Wohnung 7: sofort Technik schicken, dringend', 'Wenn die Spülmaschine blinkt: Licht anschalten', 'Bei Lärm immer den Notdienst schicken', 'Immer freundlich sein',
  'Bei Gasgeruch das Fenster öffnen', 'Wenn die Steckdose Funken schlägt: Sicherung raus', 'Warum hast du in Wohnung 7 so entschieden?', 'Was ist offen?', 'Was sagt R-1?', 'Was war bei F-9?', 'was war bei T-41', 'wie viele ohne Mensch?', 'hilfe', '',
  // Aus der Gegenprüfung des Lernkerns: Verbot, unbekannter Ort, Notdienst, Frage ohne Fragezeichen, Wohnung vor dem Hausnamen.
  'Bei WLAN-Problemen in Kastanienallee 12 nie den Router neu starten', 'Wenn das WLAN langsam ist: auf keinen Fall den Router neu starten', 'Bei WLAN-Problemen in Haus Musterweg 99 immer zuerst Stecker ziehen',
  'Bei WLAN-Problemen in Kastanienallee 120 immer zuerst Router neu starten', 'Wenn Handtücher fehlen, direkt an den Notdienst geben', 'Die Spülmaschine in Wohnung 7 blinkt, warum hast du so entschieden',
  'Wenn die Waschmaschine piept in Wohnung 7 der Kastanienallee 12, Tür fest zudrücken',
];
const entwurf = (r: Regel): Entwurf => structuredClone({ ausloeser: r.ausloeser, bedingungen: r.bedingungen, schritte: r.schritte, team: r.team, eskalation: r.eskalation, gastText: r.gastText, umfang: r.umfang });
const TEAMS: Team[] = ['gaesteservice', 'technik', 'reinigung', 'vor_ort', 'notdienst'];

class Leer extends Error {} // noch kein Ticket oder Vorschlag da

function zufall(saat: number) {
  let a = saat >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('600 zufällige Abläufe verletzen keine Invariante', async () => {
  let aktionen = 0;
  let abgelehnt = 0;
  let gelernt = 0;
  const geglueckt = new Map<string, number>();
  for (let saat = 1; saat <= Number(process.env.SAAT ?? 600); saat++) {
    const r = zufall(saat);
    const aus = <X>(liste: readonly X[]): X => {
      if (!liste.length) throw new Leer();
      return liste[Math.floor(r() * liste.length)];
    };
    const w = neueWelt();
    const { z, u } = w;
    const bekannt = new Set(z.regeln.map((regel) => `${regel.id}v${regel.version}`));
    const spur: string[] = [];
    u.erkenne = async (text) => {
      if (r() < 0.08) throw new Error('Netz weg');
      if (FREMD[text]) return { sprache: r() < 0.9 ? 'en' : 'EN-us!', deutsch: FREMD[text], merkmale: r() < 0.3 ? ({ klasse: 'geraet', geraet: 'trockner', symptome: ['quatsch'] } as never) : undefined };
      return r() < 0.15 ? { sprache: 'de', merkmale: { symptome: ['blinkt'] } } : null;
    };
    u.leseFoto = async () => {
      if (r() < 0.1) throw new Error('Netz weg');
      return aus(FOTOS) as Gelesen | null;
    };
    u.uebersetze = async ({ texte }) => (r() < 0.2 ? null : r() < 0.1 ? ['zu kurz'] : texte.map((t) => `EN ${t}`));
    u.leseAnweisung = async () => (r() < 0.5 ? null : { merkmale: { klasse: 'geraet', geraet: 'kuehlschrank', symptome: ['bleibt_warm'] }, schritte: ['Regler höher drehen.'], team: (r() < 0.5 ? 'notdienst' : ['notdienst']) as never });
    // Eine Regel von Hand ändern: mal sinnvoll, mal zu breit, mal als Kopie einer anderen Regel, mal eine Notfallregel.
    const hand = () => {
      const ziel = r() < 0.1 ? aus(['N-gas', 'N-feuer', 'gibt-es-nicht']) : aus(z.regeln).id;
      const e = entwurf(aus(z.regeln));
      const wie = Math.floor(r() * 7);
      if (wie === 0) e.gastText = `Neuer Text ${i0}`;
      else if (wie === 1) e.team = r() < 0.2 ? ([aus(['notdienst', 'technik'])] as never) : aus(TEAMS);
      else if (wie === 2) e.bedingungen = r() < 0.4 ? [] : [aus([{ feld: 'haus', wert: 'Kastanienallee 12' }, { feld: 'haus', wert: 'Kastanienalle 12' }, { feld: 'wohnung', wert: 'zzz' }, { feld: 'wohnung', wert: 'b' }] as const)];
      else if (wie === 3) e.ausloeser.symptome = [];
      else if (wie === 4) e.schritte = r() < 0.5 ? [] : [{ art: 'anleitung', text: 'Stecker ziehen und zehn Sekunden warten.' }];
      else if (wie === 5) e.eskalation = { dringlichkeit: aus(['normal', 'hoch', 'dringend', 'kritisch']) as never };
      return L.aendereRegel(z, u, ziel, wie === 6 ? { quatsch: true } : e, aus(LEUTE));
    };
    let i0 = 0;
    const schritte: [number, string, () => unknown][] = [
      [10, 'gast', () => A.gastSchreibt(z, u, aus(z.buchungen).id, aus(SAETZE))],
      [3, 'übernehmen', () => T.uebernehmen(z, u, aus(z.tickets).id, aus(LEUTE))],
      // zurückgeben darf nur, wer es gerade hat: in der Hälfte der Versuche ist es der Richtige
      [1, 'zurückgeben', () => {
        const t = aus(z.tickets);
        return T.zurueckgeben(z, u, t.id, r() < 0.5 ? (t.bearbeiter ?? aus(LEUTE)) : aus(LEUTE));
      }],
      [6, 'lösen', () => A.ticketLoesen(z, u, aus(z.tickets).id, aus(LEUTE), aus(LOESUNGEN))],
      [3, 'freigeben', () => A.regelFreigeben(z, u, aus(z.tickets).id, aus(z.regeln).id, aus(LEUTE))],
      [5, 'bestätigen', () => L.bestaetige(z, u, aus(z.vorschlaege).id, aus(LEUTE), aus([undefined, undefined, 'ersetzen', 'nur_hier', 'erweitern'] as const))],
      [1, 'ablehnen', () => L.lehneAb(z, u, aus(z.vorschlaege).id, aus(LEUTE))],
      [1, 'ändern', () => L.aendereVorschlag(z, aus(z.vorschlaege).id, { ...aus(z.vorschlaege).entwurf, team: aus(TEAMS), bedingungen: r() < 0.5 ? [] : [{ feld: 'haus', wert: 'Kastanienallee 12' }] })],
      [2, 'team', () => A.teamWechsel(z, u, aus(z.tickets).id, aus(TEAMS), aus(LEUTE))],
      [2, 'überstimmen', () => A.agentUeberstimmen(z, u, aus(z.faelle).id, aus(LEUTE), aus(['ausnahme', 'pruefung'] as const))],
      [1, 'checkout', () => A.gastCheckout(z, u, aus(z.buchungen).id)],
      [2, 'reinigung', () => A.reinigungFertig(z, u, aus(z.wohnungen).id)],
      [1, 'freigabe', () => L.gibFrei(z, u, aus(z.regeln).id, aus(LEUTE))],
      [1, 'stilllegen', () => L.legeStill(z, u, aus(z.regeln).id, aus(LEUTE))],
      [1, 'abhängig', () => T.haengeAb(z, u, aus(z.tickets).id, aus(z.tickets).id)],
      [1, 'verwerfen', () => A.ticketVerwerfen(z, u, aus(z.tickets).id, aus(LEUTE), 'doppelt')],
      [1, 'wieder auf', () => T.oeffneWieder(z, u, aus(z.tickets).id, 'Mara', 'Test')],
      [1, 'notfallregel', () => L.gibFrei(z, u, 'N-gas', 'Mara')],
      [3, 'fremd', () => A.gastSchreibt(z, u, aus(z.buchungen).id, aus(Object.keys(FREMD)))],
      [3, 'foto', () => A.gastFoto(z, u, aus(z.buchungen).id, { daten: 'QUJD', vorschau: r() < 0.5 ? '/beispiel-f28.svg' : undefined })],
      [1, 'panik', () => A.gastPanik(z, u, aus(z.buchungen).id, aus(['gas', 'feuer', 'wasser', 'strom', 'langeweile']) as NotfallArt)],
      [1, 'schalter', () => A.gastSchaltet(z, u, aus(z.buchungen).id, aus(['an', 'aus', 'neustart']) as Schaltaktion)],
      [4, 'terminal', () => terminal(z, u, aus(LEUTE), aus(ANWEISUNGEN))],
      [3, 'hand', hand],
      [2, 'gespräch übernehmen', () => A.gespraechUebernehmen(z, u, aus(z.buchungen).id, aus(LEUTE))],
      [1, 'gespräch zurück', () => {
        const b = aus(z.buchungen).id;
        return A.gespraechZurueckgeben(z, u, b, r() < 0.5 ? (z.gespraeche[b]?.uebernommenVon ?? aus(LEUTE)) : aus(LEUTE));
      }],
      [2, 'team schreibt', () => A.teamSchreibt(z, u, aus(z.buchungen).id, aus(LEUTE), r() < 0.1 ? '' : 'Ich schaue es mir gleich an.')],
      [1, 'übersetzen', () => A.uebersetzeOffenes(z, u)],
    ];
    const summe = schritte.reduce((s, [g]) => s + g, 0);
    for (let i = 0; i < 70; i++) {
      i0 = i;
      let x = r() * summe;
      const [, name, tu] = schritte.find(([g]) => (x -= g) < 0)!;
      w.steckdoseGeht = r() > 0.15;
      w.weiter(1 + Math.floor(r() * 30));
      spur.push(name);
      try {
        await tu();
        geglueckt.set(name, (geglueckt.get(name) ?? 0) + 1);
      } catch (e) {
        // leere Listen und abgelehnte Aktionen sind in Ordnung, alles andere ist ein Bug
        if (!(e instanceof Regelverstoss) && !(e instanceof Leer)) throw new Error(`Saat ${saat}, Schritt ${i} (${spur.slice(-6).join(' > ')}): ${(e as Error).stack}`);
        abgelehnt++;
      }
      aktionen++;
      const v = verstoesse(z);
      if (v.length && process.env.SPUR) console.log(JSON.stringify({ faelle: z.faelle.slice(8).map((f) => ({ ...f, protokoll: f.protokoll.map((p) => p.art) })), tickets: z.tickets.map((t) => ({ id: t.id, status: t.status, art: t.art, umfang: t.umfang, fallIds: t.fallIds, verlauf: t.verlauf.map((x) => x.text) })) }, null, 1));
      assert.deepEqual(v, [], `Saat ${saat}, Schritt ${i} (${spur.slice(-8).join(' > ')})`);
      // Die Regeln ändern sich nur über lernen.ts, und dort nur mit einem Menschen: Jede neue oder geänderte Regel muss dort einen Namen tragen.
      for (const regel of z.regeln) {
        const stand = `${regel.id}v${regel.version}`;
        if (bekannt.has(stand)) continue;
        bekannt.add(stand);
        assert.ok(['Mara', 'Deniz', 'Jo', 'Arbio Betrieb'].includes(regel.herkunft.bestaetigtVon), `Saat ${saat}, Schritt ${i}: ${stand} ohne Menschen (${spur.slice(-4).join(' > ')})`);
        if (regel.version > 1) assert.ok(['Mara', 'Deniz', 'Jo'].includes(regel.aenderung?.von ?? ''), `Saat ${saat}, Schritt ${i}: ${stand} geändert ohne Menschen`);
      }
      // Aus der Gegenprüfung des Lernkerns: Team ist immer ein Text, jeder Ort einer Regel existiert, und das Terminal schlägt
      // weder aus einem Verbot einen Schalt-Schritt vor noch aus einem unbekannten Ort eine Regel für überall.
      for (const regel of z.regeln) {
        assert.equal(typeof regel.team, 'string', `Saat ${saat}, Schritt ${i}: ${regel.id} mit Team ${JSON.stringify(regel.team)}`);
        for (const b of regel.bedingungen) if (b.feld !== 'marke') assert.ok(z.wohnungen.some((x) => (b.feld === 'wohnung' ? x.id === b.wert : x.haus.toLowerCase() === b.wert.toLowerCase())), `Saat ${saat}, Schritt ${i}: ${regel.id} gilt für ${b.feld} „${b.wert}“, das es nicht gibt`);
      }
      for (const x of z.vorschlaege) {
        if (x.quelle !== 'anweisung') continue;
        assert.ok((typeof x.entwurf.team === 'string' && x.entwurf.team !== 'notdienst') || (x.status !== 'bestaetigt' && L.pruefe(z, x.entwurf).gesperrt), `Saat ${saat}, Schritt ${i}: ${x.id} mit Team ${JSON.stringify(x.entwurf.team)}`);
        assert.ok(!/\b(nie|keinen Fall)\b|Notdienst|Musterweg|allee 120|warum/.test(x.anweisung ?? ''), `Saat ${saat}, Schritt ${i}: aus „${x.anweisung}“ wurde Vorschlag ${x.id}`);
      }
      // Reine Sichten dürfen nichts verändern und nie abstürzen.
      if (i % 10 === 9) {
        const vorher = JSON.stringify(z);
        for (const b of z.buchungen) mithoere(z, b.id);
        for (const x of z.vorschlaege) L.rueckblick(z, x.entwurf);
        for (const regel of z.regeln) L.pruefeAenderung(z, regel.id, entwurf(regel));
        alarme(z);
        assert.equal(JSON.stringify(z), vorher, `Saat ${saat}, Schritt ${i}: eine Sicht hat den Zustand verändert`);
      }
    }
    const k = kennzahl(z);
    assert.ok(k.anteil >= 0 && k.anteil <= 100 && k.ohneMensch <= k.faelle);
    assert.doesNotThrow(() => JSON.parse(JSON.stringify(z))); // Zustand bleibt speicherbar
    gelernt += z.regeln.length - 3;
  }
  assert.ok(gelernt > 200, `zu wenig gelernt, der Test prüft nichts: ${gelernt}`);
  // Jede Aktion muss auch wirklich durchkommen, sonst prüft der Test sie nicht. Nur die Notfallregel darf nie freigegeben werden.
  assert.equal(geglueckt.get('notfallregel'), undefined);
  if (!process.env.SAAT || Number(process.env.SAAT) >= 600) for (const name of ['gast', 'fremd', 'foto', 'panik', 'schalter', 'terminal', 'hand', 'gespräch übernehmen', 'gespräch zurück', 'team schreibt', 'übersetzen', 'checkout', 'bestätigen']) assert.ok((geglueckt.get(name) ?? 0) > 20, `Aktion „${name}“ kommt kaum durch: ${geglueckt.get(name) ?? 0}`);
  if (process.env.SPUR) console.log(Object.fromEntries(geglueckt));
  console.log(`      ${aktionen} Aktionen, ${abgelehnt} abgelehnt, ${gelernt} gelernte Regeln`);
});
