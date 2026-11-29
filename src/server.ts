// Dünne HTTP-Schicht über dem Kern. Start: npm start, dann http://localhost:4180
// Jede Änderung läuft einzeln (Warteschlange) und wird bei einem Fehler vollständig zurückgenommen.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join } from 'node:path';
import { parseEnv } from 'node:util';
import { ladeStammdaten } from './adapter/arbio.ts';
import { clickhouse } from './adapter/clickhouse.ts';
import { gemini } from './adapter/gemini.ts';
import { ATTRAPPE_GEHOERT, gradium } from './adapter/gradium.ts';
import { shelly } from './adapter/shelly.ts';
import { kennung, ladeZustand, speichereZustand } from './adapter/speicher.ts';
import { tavily } from './adapter/tavily.ts';
import { vonage } from './adapter/vonage.ts';
import { bremse } from './bremse.ts';
import { absender } from './jury.ts';
import { pruefe, token, vonAussen } from './zugang.ts';
import { kopf } from './schutz.ts';
import * as A from './kern/ablauf.ts';
import { markeImFall, passung } from './kern/abgleich.ts';
import { terminal } from './kern/anweisung.ts';
import { ereignisse, fallSignatur, schluessel, zaehle } from './kern/auswertung.ts';
import type { Ereignis, Haeufigkeit } from './kern/auswertung.ts';
import { beschreibe, nenne, VOKABULAR } from './kern/erkennung.ts';
import { aktuelleBuchung, belegung, naechsteBuchung, PERSONEN, ticketVon, wohnungVon } from './kern/hilfen.ts';
import { verstoesse } from './kern/invarianten.ts';
import { kennzahl } from './kern/kennzahl.ts';
import * as L from './kern/lernen.ts';
import { mithoere } from './kern/mithoeren.ts';
import { alarme, NOTFALL_ANSAGE, NOTFALL_NAME, NOTFALLREGELN } from './kern/notfall.ts';
import * as T from './kern/tickets.ts';
import * as W from './kern/wartung.ts';
import { Regelverstoss } from './kern/typen.ts';
import type { Entwurf, Gelesen, Muster, Regel, Umgebung, Wohnung, Zustand } from './kern/typen.ts';
import { neuerZustand } from './kern/zustand.ts';

const WURZEL = join(import.meta.dirname, '..');
// Was in der .env steht, gewinnt gegen die Shell: Ein alter Key aus ~/.zshrc soll den eingetragenen nicht verdrängen. Nur wenn mit --env-file gestartet wurde (npm start), die Tests laden nichts.
const envArg = process.execArgv.findIndex((a) => a.startsWith('--env-file'));
const envDatei = envArg < 0 ? undefined : process.execArgv[envArg].includes('=') ? process.execArgv[envArg].slice(process.execArgv[envArg].indexOf('=') + 1) : process.execArgv[envArg + 1];
if (envDatei && existsSync(envDatei)) for (const [k, v] of Object.entries(parseEnv(readFileSync(envDatei, 'utf8')))) if (v) process.env[k] = v;
const PORT = Number(process.env.PORT ?? 4180);
const HOST = process.env.HOST ?? '127.0.0.1'; // fürs Handy im selben WLAN: HOST=0.0.0.0 npm start
// npm run jury: Der Server hört im WLAN, aber fremde Geräte erreichen nur die Wohnungsseiten. Team, Playbook und Zurücksetzen bleiben am Rechner.
const JURY = process.env.JURY === '1';
const DATEI = process.env.ZUSTAND_DATEI ?? join(WURZEL, 'daten/zustand.json');
// Schlüssel für den Zugang von außen (src/zugang.ts). Ohne festes Geheimnis gelten die Links nur bis zum Neustart.
const GEHEIMNIS = process.env.ZUGANG_GEHEIMNIS || randomBytes(32).toString('base64url');
const DEMO_WOHNUNG = process.env.GAST_DEMO_WOHNUNG ?? 'lindenhof-loft-31';
// ---------- Außenwelt ----------

const ki = process.env.GEMINI_API_KEY ? gemini({ key: process.env.GEMINI_API_KEY }) : null;
const steckdosen = shelly({ adressen: { licht: process.env.SHELLY_LICHT, router: process.env.SHELLY_ROUTER }, wohnung: process.env.SHELLY_WOHNUNG ?? process.env.GAST_DEMO_WOHNUNG ?? 'lindenhof-loft-31' });
const attrappen = shelly({ nurAttrappe: true });
const handbuch = tavily({ key: process.env.TAVILY_API_KEY });
const handbuchDemo = tavily();
const stimme = gradium({ key: process.env.GRADIUM_API_KEY });
const lager = clickhouse({ url: process.env.CLICKHOUSE_URL, user: process.env.CLICKHOUSE_USER, passwort: process.env.CLICKHOUSE_PASSWORD });
const funk = vonage({ key: process.env.VONAGE_API_KEY, secret: process.env.VONAGE_API_SECRET, an: process.env.VONAGE_AN, von: process.env.VONAGE_VON });
// Im Demo-Modus liest niemand ein Bild: Das feste Beispielfoto zeigt die Therme mit F.28 (Arbio S01, Loft 31). Die Marke kommt aus der Wohnung.
const DEMO_FOTO: Gelesen = { merkmale: { klasse: 'geraet', geraet: 'therme', fehlercode: 'F28', symptome: [] } };

// ?demo=1: nichts geht nach draußen. Wortlisten statt Gemini, Attrappe statt Steckdose, feste Treffer statt Suche.
const umgebung = (demo: boolean): Umgebung => ({
  jetzt: () => new Date(),
  schalte: (demo ? attrappen : steckdosen).schalte,
  erkenne: demo ? undefined : ki?.erkenne,
  verallgemeinere: demo ? undefined : ki?.verallgemeinere,
  leseFoto: demo ? async () => DEMO_FOTO : ki?.leseFoto,
  uebersetze: demo ? undefined : ki?.uebersetze,
  leseAnweisung: demo ? undefined : ki?.leseAnweisung,
});

// ---------- Zustand ----------

const stamm = ladeStammdaten();
const passend = kennung(stamm);
let z: Zustand = ladeZustand(DATEI, passend) ?? neuerZustand(stamm, new Date());
// Infos zur Wohnung (WLAN, Haus, Tipps) sind Stammdaten: immer frisch aus Arbios Daten, auch wenn der Zustand gespeichert war.
for (const w of z.wohnungen) w.info = stamm.wohnungen.find((x) => x.id === w.id)?.info ?? w.info;
let version = 1;

// Haus und Tipps stehen in Arbios Daten englisch. Für deutsche Gäste übersetzt Gemini sie einmal beim Start, bis dahin steht das Original da.
const aufDeutsch = new Map<string, string>();
if (ki) {
  const texte = [...new Set(z.wohnungen.flatMap((w) => [w.info?.haus, ...(w.info?.tipps ?? []).map((t) => t.text)]).filter((t): t is string => !!t))];
  if (texte.length) ki.uebersetze({ sprache: 'de', texte }).then((aus) => aus?.forEach((t, i) => { if (!A.bringtNeues([texte[i]], [t], [A.LINK, A.ZAHL])) aufDeutsch.set(texte[i], t); }), () => {}); // neue Zahl oder neuer Link: Original bleiben lassen
}
const deutsch = (t: string) => aufDeutsch.get(t) ?? t;
let kette: Promise<unknown> = Promise.resolve();
const zuhoerer = new Set<ServerResponse>();

const UNVERAENDERT = Symbol('unverändert');

// Die Lampe blinkt, solange in der Wohnung ein Notfall offen ist, bei dem Schalten sicher ist (nie bei Gas oder Strom). Der Stand kommt aus den Tickets, nicht aus einem Merker.
function gleicheBlinker(demo: boolean): void {
  const soll = new Set(alarme(z).filter((a) => a.licht).map((a) => a.wohnungId));
  for (const w of z.wohnungen) {
    if (soll.has(w.id)) {
      attrappen.blinke(w);
      if (!demo) steckdosen.blinke(w);
    } else {
      attrappen.stoppe(w);
      steckdosen.stoppe(w);
    }
  }
}

function melde(): void {
  version++;
  for (const r of zuhoerer) r.write(`data: ${version}\n\n`);
}

// ---------- ClickHouse: Spiegel für die Auswertung ----------
// Der Stand der Demo bleibt die Quelle. Nach jeder Änderung gehen nur die neuen Zeilen hinüber, dann kommt die Zählung zurück.
// Klappt etwas nicht, bleibt gezaehlt leer, und die Team-Ansicht zählt aus dem eigenen Stand.
let angelegt = false;
let geschickt = new Map<string, string>(); // je Fall, Ticket und Regel: der Stand, der zuletzt hinüberging
let gezaehlt: { fuer: string; zeilen: Haeufigkeit[] } | null = null; // die Zählung gilt nur für genau den Stand, für den sie geholt wurde
let spiegel: Promise<void> = Promise.resolve();
const abdruck = (alle: Ereignis[]): string => alle.map(schluessel).join('\n');

function spiegle(): void {
  if (!lager.echt) return;
  spiegel = spiegel.then(async () => {
    const alle = ereignisse(z);
    const fuer = abdruck(alle);
    if (gezaehlt?.fuer === fuer) return;
    const frisch = !angelegt;
    const neu = frisch ? alle : alle.filter((e) => geschickt.get(`${e.art} ${e.id}`) !== schluessel(e));
    const ok = frisch ? await lager.neu(alle) : await lager.schreibe(neu);
    if (ok && frisch) [angelegt, geschickt] = [true, new Map()];
    if (ok) for (const e of neu) geschickt.set(`${e.art} ${e.id}`, schluessel(e));
    const zeilen = ok ? await lager.haeufig() : null;
    gezaehlt = zeilen && { fuer, zeilen };
    if (!gezaehlt) spaeter();
    melde();
  }).catch(() => {
    gezaehlt = null;
    spaeter();
  });
}

// ClickHouse Cloud schläft nach einer Pause ein und braucht dann länger als die Wartezeit: später noch einmal, immer nur ein Versuch gleichzeitig.
let nochmal: NodeJS.Timeout | undefined;
function spaeter(): void {
  nochmal ??= setTimeout(() => {
    nochmal = undefined;
    spiegle();
  }, 15_000).unref();
}

// ---------- Vonage: SMS ans Team bei einem neuen Ticket ----------
// Der Stand der SMS gehört nicht zum Stand der Demo: Er steht nur hier und ist nach einem Neustart weg.
type Sms = { stand: 'unterwegs' | 'gesendet' | 'fehler' | 'attrappe'; um: string; text: string; grund?: string };
let sms: Record<string, Sms> = {};
let bekannt = new Set(z.tickets.map((t) => t.id));

function benachrichtige(demo: boolean): void {
  for (const t of z.tickets) {
    if (bekannt.has(t.id)) continue;
    bekannt.add(t.id);
    if (t.art !== 'gast' && t.art !== 'notfall') continue;
    // Kein Name des Gastes in der SMS: nur was, wo, wer zuständig ist.
    const orte = t.umfang.wohnungIds.map((id) => wohnungVon(z, id).name).filter((n) => !t.titel.includes(n)); // viele Titel nennen die Wohnung schon
    const text = `NeverTwice ${t.id}: ${t.art === 'notfall' ? 'NOTFALL, ' : ''}${[t.titel, ...orte].join(', ')}. Liegt bei ${T.TEAMS[t.team]}.`;
    const um = new Date().toISOString();
    if (demo || !funk.echt) {
      sms[t.id] = { stand: 'attrappe', um, text };
      continue;
    }
    sms[t.id] = { stand: 'unterwegs', um, text };
    void funk.sms(text, { notfall: t.art === 'notfall', wohnung: t.umfang.wohnungIds[0] }).then((r) => {
      if (!sms[t.id]) return; // inzwischen zurückgesetzt
      sms[t.id] = { stand: r.ok ? 'gesendet' : 'fehler', um, text, grund: r.grund };
      melde();
    });
  }
}

function aendere<X>(tu: () => X | Promise<X>, demo = true): Promise<X> {
  const lauf = kette.then(async () => {
    const vorher = structuredClone(z);
    try {
      const ergebnis = await tu();
      if (ergebnis === UNVERAENDERT) return ergebnis;
      const kaputt = verstoesse(z);
      if (kaputt.length) throw new Error(`Invariante verletzt: ${kaputt.join('; ')}`);
      gleicheBlinker(demo);
      speichereZustand(DATEI, passend, z);
      melde();
      benachrichtige(demo);
      if (!demo) spiegle();
      return ergebnis;
    } catch (e) {
      z = vorher; // nichts bleibt halb fertig liegen
      throw e;
    }
  });
  kette = lauf.catch(() => {});
  return lauf;
}

// ---------- Sichten ----------

const marke = (m: Muster) => m.bedingungen.find((b) => b.feld === 'marke')?.wert;
const regelSicht = (r: Regel) => ({
  ...r,
  beschreibung: beschreibe(r.ausloeser, marke(r)),
  nur: r.bedingungen.filter((b) => b.feld !== 'marke').map((b) => (b.feld === 'wohnung' ? `nur ${z.wohnungen.find((w) => w.id === b.wert)?.name ?? b.wert}` : `nur Haus ${b.wert}`)),
  ausnahmenNamen: r.ausnahmen.map((a) => z.wohnungen.find((w) => w.id === a.wohnungId)?.name ?? a.wohnungId),
  teamName: T.TEAMS[r.team],
});

function teamStand(demo: boolean) {
  const jetzt = new Date();
  const schalter = demo ? attrappen : steckdosen;
  const fallSicht = (id?: string) => {
    const f = z.faelle.find((x) => x.id === id);
    if (!f) return undefined;
    const b = z.buchungen.find((x) => x.id === f.buchungId);
    return { ...f, gast: b?.gast ?? '', gastDa: !!b && !b.ausgecheckt, wohnung: wohnungVon(z, f.wohnungId).name, beschreibung: beschreibe(f.merkmale, markeImFall(f.merkmale, wohnungVon(z, f.wohnungId))) };
  };
  const vorname = (buchungId?: string) => z.buchungen.find((b) => b.id === buchungId)?.gast.split(' ')[0] ?? '';
  // Zählung aus ClickHouse nur, wenn dort schon alles angekommen ist. Sonst, und im Demo-Modus, aus dem eigenen Stand.
  const alle = ereignisse(z);
  const ausLager = !demo && gezaehlt?.fuer === abdruck(alle) ? gezaehlt.zeilen : null;
  const haeufig = ausLager ?? zaehle(alle);
  const sigVon = (fallId?: string) => {
    const f = z.faelle.find((x) => x.id === fallId);
    return f && fallSignatur(f);
  };
  return {
    version,
    modus: { demo, gemini: !demo && !!ki, steckdoseEcht: !demo && !!(process.env.SHELLY_LICHT || process.env.SHELLY_ROUTER), handbuch: !demo && !!process.env.TAVILY_API_KEY, stimme: !demo && stimme.echt, clickhouse: !demo && lager.echt, sms: !demo && funk.echt, jury: JURY },
    auswertung: { quelle: ausLager ? 'clickhouse' : 'lokal', zeilen: haeufig.slice(0, 6) },
    alarme: alarme(z).map((a) => ({ ...a, wohnung: wohnungVon(z, a.wohnungId).name })),
    terminal: z.terminal.slice(-25),
    // Gespräche für das Mithören: Übernimmt ein Mensch, rechnet der Agent daneben passende Regeln und Antwortvorschläge aus.
    gespraeche: z.buchungen.flatMap((b) => {
      const g = z.gespraeche[b.id];
      if (!g?.nachrichten.length) return [];
      return [{
        buchungId: b.id,
        gast: b.gast,
        wohnungId: b.wohnungId,
        wohnung: wohnungVon(z, b.wohnungId).name,
        ausgecheckt: !!b.ausgecheckt,
        sprache: g.sprache,
        uebernommenVon: g.uebernommenVon,
        letzte: g.nachrichten.at(-1)!.um,
        nachrichten: g.nachrichten.slice(-12).map((n) => ({ id: n.id, um: n.um, von: n.von, name: n.name, text: n.text, deutsch: n.deutsch, englisch: n.englisch, schritte: n.schritte, notfall: n.notfall, foto: n.foto })),
        mithoeren: g.uebernommenVon ? mithoere(z, b.id) : undefined,
      }];
    }),
    personen: PERSONEN,
    teams: T.TEAMS,
    vokabular: VOKABULAR,
    kennzahl: kennzahl(z),
    wohnungen: z.wohnungen.map((w) => {
      const b = aktuelleBuchung(z, w.id, jetzt);
      return { id: w.id, name: w.name, haus: w.haus, geraete: w.geraete.map((g) => ({ ...g, name: nenne(g.art) })), buchung: b, naechste: b && naechsteBuchung(z, b), schalter: schalter.stand(w), ...belegung(z, w.id, jetzt) };
    }),
    tickets: z.tickets.map((t) => ({
      ...t,
      teamName: T.TEAMS[t.team],
      uebergabe: T.erledigt(t) || t.art === 'notfall' ? undefined : W.uebergabe(z, t), // Vorschau fürs Weiterleiten an Maintenance
      wohnungen: t.umfang.wohnungIds.map((id) => wohnungVon(z, id).name),
      vorgaenger: t.haengtAbVon.map((id) => ({ id, titel: ticketVon(z, id).titel, erledigt: T.erledigt(ticketVon(z, id)) })),
      faelle: t.fallIds.flatMap((id) => fallSicht(id) ?? []),
      sms: sms[t.id],
      haeufigkeit: haeufig.find((h) => h.signatur === sigVon(t.fallIds[0])),
      // Dasselbe Ticket, wie es der Gast sieht: ein Satz und drei Stufen. Daneben steht, wie viel er nicht sieht.
      gastSichten: [...new Set(t.fallIds.map((id) => z.faelle.find((f) => f.id === id)?.buchungId))].flatMap((bid) => {
        const sicht = bid ? T.gastSicht(z, bid).find((x) => x.id === t.id) : undefined;
        return sicht && bid ? [{ ...sicht, buchungId: bid, gast: vorname(bid), wohnung: wohnungVon(z, z.buchungen.find((b) => b.id === bid)!.wohnungId).name }] : [];
      }),
      vorschlagRegeln: t.vorschlagRegelIds.flatMap((id) => {
        const r = z.regeln.find((x) => x.id === id);
        const f = z.faelle.find((x) => x.id === t.fallIds[0]);
        if (!r || !f) return [];
        const p = passung(r, f.merkmale, wohnungVon(z, f.wohnungId));
        return [{ ...regelSicht(r), passt: p.passt && r.status !== 'stillgelegt' && !r.schritte.some((s) => s.art === 'ticket'), abweichung: p.abweichung ?? (p.fehlt.length ? `Angabe fehlt: ${p.fehlt.join(', ')}` : undefined) }];
      }),
    })),
    vorschlaege: z.vorschlaege.map((v) => ({
      ...v,
      beschreibung: beschreibe(v.entwurf.ausloeser, marke(v.entwurf)),
      teamName: T.TEAMS[v.entwurf.team] ?? '',
      fall: fallSicht(v.fallId),
      // Rückblick: Auf welche vergangenen Fälle hätte der Entwurf gepasst? Nur solange noch entschieden werden kann.
      rueckblick: v.status === 'offen' ? L.rueckblick(z, v.entwurf) : undefined,
    })),
    regeln: z.regeln.map(regelSicht),
    notfallregeln: NOTFALLREGELN.map((r) => ({ id: r.id, name: NOTFALL_NAME[r.notfall!], gastText: r.gastText, teamName: T.TEAMS[r.team] })),
    faelle: z.faelle.slice(-14).map((f) => fallSicht(f.id)),
  };
}

// Das Playbook als verlinkte Seiten: Regel, Gerät, Fall, Wohnung, Team. Die Rückverweise rechnet die Oberfläche aus den Listen.
function playbook() {
  const entwurf = (r: Entwurf): Entwurf => ({ ausloeser: r.ausloeser, bedingungen: r.bedingungen, schritte: r.schritte, team: r.team, eskalation: r.eskalation, gastText: r.gastText, umfang: r.umfang });
  const gilt = (r: Regel, w: Wohnung) =>
    r.status !== 'stillgelegt' &&
    !r.ausnahmen.some((a) => a.wohnungId === w.id) &&
    r.bedingungen.every((b) => (b.feld === 'wohnung' ? b.wert === w.id : b.feld === 'haus' ? b.wert === w.haus : w.geraete.some((g) => g.art === r.ausloeser.geraet && g.marke?.toLowerCase() === b.wert.toLowerCase())));
  const faelleMit = (regelId: string) => z.faelle.filter((f) => f.anwendungen.some((a) => a.regelId === regelId)).map((f) => f.id);
  const benutzt = new Set<string>([...z.regeln.map((r) => r.ausloeser.geraet), ...z.faelle.map((f) => f.merkmale.geraet), ...z.wohnungen.flatMap((w) => w.geraete.map((g) => g.art))].filter((x): x is string => !!x));
  return {
    version,
    personen: PERSONEN,
    teamNamen: T.TEAMS,
    vokabular: VOKABULAR,
    regeln: z.regeln.map((r) => {
      const staende = [...r.vorversionen, r];
      return {
        ...regelSicht(r),
        vorversionen: undefined,
        entwurf: entwurf(r),
        wohnungen: z.wohnungen.filter((w) => gilt(r, w)).map((w) => w.id),
        faelle: faelleMit(r.id),
        // Versionsverlauf, neueste zuerst: wer, wann, wie, und was sich gegenüber dem Stand davor geändert hat.
        versionen: staende
          .map((v, i) => ({
            version: v.version,
            um: v.aenderung?.um ?? v.herkunft.bestaetigtUm,
            von: v.aenderung?.von ?? v.herkunft.bestaetigtVon,
            art: v.aenderung?.art ?? (v.herkunft.art === 'start' ? 'start' : v.herkunft.art === 'anweisung' ? 'anweisung' : 'gelernt'),
            text: v.aenderung?.text ?? r.verlauf[0]?.text ?? '',
            aenderungen: i ? L.unterschied(staende[i - 1], v) : [],
            erfolge: v.erfolge,
            fehlschlaege: v.fehlschlaege,
            vertrauen: v.vertrauen,
            beschreibung: beschreibe(v.ausloeser, marke(v)),
            entwurf: entwurf(v),
          }))
          .reverse(),
      };
    }),
    notfallregeln: NOTFALLREGELN.map((r) => ({ id: r.id, art: r.notfall!, name: NOTFALL_NAME[r.notfall!], gastText: r.gastText, teamName: T.TEAMS[r.team], ...NOTFALL_ANSAGE[r.notfall!], faelle: faelleMit(r.id) })),
    vorschlaege: z.vorschlaege.filter((v) => v.status === 'offen').map((v) => ({ id: v.id, beschreibung: beschreibe(v.entwurf.ausloeser, marke(v.entwurf)), quelle: v.quelle, von: v.geloestVon, fallId: v.fallId, geraet: v.entwurf.ausloeser.geraet })),
    geraete: VOKABULAR.geraete.filter((g) => benutzt.has(g.key)).map((g) => ({
      key: g.key,
      name: nenne(g.key),
      wohnungen: z.wohnungen.flatMap((w) => w.geraete.filter((x) => x.art === g.key).map((x) => ({ id: w.id, marke: x.marke, modell: x.modell }))),
    })),
    wohnungen: z.wohnungen.map((w) => ({ id: w.id, name: w.name, haus: w.haus, ort: w.ort, geraete: w.geraete.map((g) => ({ ...g, name: nenne(g.art) })), steckdosen: w.steckdosen.map((d) => d.geraet), gast: aktuelleBuchung(z, w.id, new Date())?.gast.split(' ')[0] })),
    teams: Object.entries(T.TEAMS).map(([key, name]) => ({ key, name, personen: PERSONEN.filter((p) => p.team === key).map((p) => p.name), tickets: z.tickets.filter((t) => t.team === key && !T.erledigt(t)).map((t) => ({ id: t.id, titel: t.titel, dringlichkeit: t.dringlichkeit, fallId: t.fallIds[0] })) })),
    faelle: z.faelle.map((f) => ({
      id: f.id,
      um: f.eroeffnetUm,
      text: f.text,
      wohnungId: f.wohnungId,
      buchungId: f.buchungId,
      gast: z.buchungen.find((b) => b.id === f.buchungId)?.gast.split(' ')[0] ?? '',
      geraet: f.merkmale.geraet,
      beschreibung: f.notfall ? `Notfall ${NOTFALL_NAME[f.notfall]}` : beschreibe(f.merkmale, markeImFall(f.merkmale, wohnungVon(z, f.wohnungId))),
      quelle: f.quelle,
      status: f.status,
      ergebnis: f.ergebnis,
      notfall: f.notfall,
      ticketId: f.ticketId,
      team: z.tickets.find((t) => t.id === f.ticketId)?.team,
      regeln: [...new Set(f.anwendungen.map((a) => a.regelId))],
      anwendungen: f.anwendungen,
      protokoll: f.protokoll,
    })),
  };
}

// Was der Gast sieht: sein Gespräch, seine Anliegen in einem Satz, seine Schalter. Keine Namen aus dem Team, keine Regel-Interna.
function gastStand(wohnungId: string, demo: boolean) {
  const w = wohnungVon(z, wohnungId);
  const b = aktuelleBuchung(z, w.id, new Date());
  const g = b ? A.gespraech(z, b.id) : undefined;
  const offen = alarme(z).filter((a) => a.wohnungId === w.id);
  const alarm = offen[0];
  return {
    version,
    demo,
    // foto: 'beispiel' = festes Demo-Bild, 'an' = Gemini liest, 'aus' = kein Key. stimme: Gradium oder die Stimme des Browsers.
    modus: { foto: demo ? 'beispiel' : ki ? 'an' : 'aus', stimme: !demo && stimme.echt ? 'gradium' : 'browser' },
    sprache: g?.sprache ?? 'de',
    uebernommen: !!g?.uebernommenVon,
    alarm: alarm && { art: alarm.art, arten: offen.map((a) => a.art), name: alarm.name, licht: alarm.licht, lichtGrund: alarm.lichtGrund, seit: alarm.seit, uebernommenUm: alarm.uebernommenUm },
    notfallArten: (['feuer', 'gas', 'wasser', 'strom'] as const).map((art) => ({ art, name: NOTFALL_NAME[art] })),
    // WLAN-Passwort nur, solange hier jemand wohnt.
    wohnung: { id: w.id, name: w.name, ort: w.ort, info: w.info && {
      ...w.info,
      wlan: b ? w.info.wlan : undefined,
      ...((g?.sprache ?? 'de') === 'de' && { haus: w.info.haus && deutsch(w.info.haus), tipps: w.info.tipps?.map((t) => ({ ...t, text: deutsch(t.text) })) }),
    } },
    buchung: b && { id: b.id, vorname: b.gast.split(' ')[0], bis: b.bis, ausgecheckt: !!b.ausgecheckt },
    schalter: (demo ? attrappen : steckdosen).stand(w),
    anliegen: b ? T.gastSicht(z, b.id) : [],
    wartetAufAntwort: !!b && z.faelle.some((f) => f.id === A.gespraech(z, b.id).aktiverFallId && f.status === 'wartet_auf_rueckmeldung'),
    nachrichten: (g?.nachrichten ?? []).slice(-50).map((n) => ({ id: n.id, um: n.um, von: n.von, text: n.text, schritte: n.schritte, regelHinweis: n.regelHinweis?.split(',')[0], ticketId: n.ticketId, foto: n.foto, notfall: n.notfall, fremd: n.fremd })),
  };
}

// ---------- HTTP ----------

const TYPEN: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg' };
const WEB = join(WURZEL, 'web');
const dateien = () => new Set(readdirSync(WEB)); // nur was wirklich im Ordner liegt, kein Pfad von außen

function sende(res: ServerResponse, status: number, inhalt: unknown, typ = 'application/json; charset=utf-8'): void {
  res.writeHead(status, kopf(typ, inhalt));
  res.end(typeof inhalt === 'string' || Buffer.isBuffer(inhalt) ? inhalt : JSON.stringify(inhalt));
}

async function liesRoh(req: IncomingMessage, max: number): Promise<Buffer> {
  const stuecke: Buffer[] = [];
  let laenge = 0;
  // Zu Langes wird weggeworfen, aber zu Ende gelesen: Sonst reißt die Verbindung ab, und der Gast sieht einen Netzfehler statt der Absage.
  for await (const stueck of req) {
    laenge += stueck.length;
    if (laenge <= max) stuecke.push(stueck);
    else if (laenge > max * 2) throw new Regelverstoss('Die Eingabe ist zu lang.'); // ab dem Doppelten wird aufgelegt, damit niemand den Server mit Megabytes beschäftigt
  }
  if (laenge > max) throw new Regelverstoss('Die Eingabe ist zu lang.');
  return Buffer.concat(stuecke);
}

async function lies(req: IncomingMessage, max = 100_000): Promise<any> {
  const roh = (await liesRoh(req, max)).toString('utf8');
  if (!roh) return {};
  try {
    return JSON.parse(roh) ?? {};
  } catch {
    throw new Regelverstoss('Die Eingabe ist kein gültiges JSON.');
  }
}

const buchungIn = (wohnungId: string, u: Umgebung) => {
  const b = aktuelleBuchung(z, wohnungVon(z, wohnungId).id, u.jetzt());
  if (!b) throw new Regelverstoss('Für diese Wohnung gibt es gerade keine Buchung.');
  return b;
};

// Nur Text oder Zahl wird Text. Ein Objekt mit kaputtem toString darf keinen 500er auslösen.
const txt = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

type Anfrage = { p: string[]; k: any; demo: boolean; u: Umgebung };
const POST: [RegExp, (a: Anfrage) => unknown, number?][] = [
  [/^\/api\/gast\/([^/]+)\/nachricht$/, ({ p, k, u }) => A.gastSchreibt(z, u, buchungIn(p[0], u).id, txt(k.text))],
  [/^\/api\/gast\/([^/]+)\/foto$/, ({ p, k, u }) => A.gastFoto(z, u, buchungIn(p[0], u).id, k), 6_000_000],
  [/^\/api\/gast\/([^/]+)\/panik$/, ({ p, k, u }) => A.gastPanik(z, u, buchungIn(p[0], u).id, k.art)],
  [/^\/api\/gast\/([^/]+)\/entwarnen$/, ({ p, u }) => A.gastEntwarnt(z, u, buchungIn(p[0], u).id)],
  [/^\/api\/gast\/([^/]+)\/sprache$/, ({ p, k, u }) => A.gastSprache(z, buchungIn(p[0], u).id, k.sprache)],
  [/^\/api\/gast\/([^/]+)\/schalten$/, ({ p, k, u }) => A.gastSchaltet(z, u, buchungIn(p[0], u).id, k.aktion)],
  [/^\/api\/gespraech\/([^/]+)\/uebernehmen$/, ({ p, k, u }) => A.gespraechUebernehmen(z, u, p[0], k.person)],
  [/^\/api\/gespraech\/([^/]+)\/zurueckgeben$/, ({ p, k, u }) => A.gespraechZurueckgeben(z, u, p[0], k.person)],
  [/^\/api\/gespraech\/([^/]+)\/schreiben$/, ({ p, k, u }) => A.teamSchreibt(z, u, p[0], k.person, txt(k.text))],
  [/^\/api\/terminal$/, ({ k, u }) => terminal(z, u, k.person, txt(k.text))],
  [/^\/api\/regel\/([^/]+)\/aendern$/, ({ p, k, u }) => L.aendereRegel(z, u, p[0], k.entwurf, k.person)],
  [/^\/api\/ticket\/([^/]+)\/uebernehmen$/, ({ p, k, u }) => T.uebernehmen(z, u, p[0], k.person)],
  [/^\/api\/ticket\/([^/]+)\/zurueckgeben$/, ({ p, k, u }) => T.zurueckgeben(z, u, p[0], k.person)],
  [/^\/api\/ticket\/([^/]+)\/loesen$/, ({ p, k, u }) => A.ticketLoesen(z, u, p[0], k.person, k)],
  [/^\/api\/ticket\/([^/]+)\/freigeben$/, ({ p, k, u }) => A.regelFreigeben(z, u, p[0], txt(k.regelId), k.person)],
  [/^\/api\/ticket\/([^/]+)\/team$/, ({ p, k, u }) => A.teamWechsel(z, u, p[0], k.team, k.person)],
  [/^\/api\/ticket\/([^/]+)\/wartung$/, ({ p, k, u }) => W.leiteWeiter(z, u, p[0], k.person)],
  [/^\/api\/ticket\/([^/]+)\/verwerfen$/, ({ p, k, u }) => A.ticketVerwerfen(z, u, p[0], k.person, k.grund)],
  [/^\/api\/fall\/([^/]+)\/ueberstimmen$/, ({ p, k, u }) => A.agentUeberstimmen(z, u, p[0], k.person, k.art === 'pruefung' ? 'pruefung' : 'ausnahme')],
  [/^\/api\/vorschlag\/([^/]+)\/bestaetigen$/, ({ p, k, u }) => L.bestaetige(z, u, p[0], k.person, ['ersetzen', 'nur_hier', 'erweitern'].includes(k.entscheidung) ? k.entscheidung : undefined)],
  [/^\/api\/vorschlag\/([^/]+)\/aendern$/, ({ p, k }) => L.aendereVorschlag(z, p[0], k.entwurf)],
  [/^\/api\/vorschlag\/([^/]+)\/ablehnen$/, ({ p, k, u }) => L.lehneAb(z, u, p[0], k.person)],
  [/^\/api\/regel\/([^/]+)\/freigeben$/, ({ p, k, u }) => L.gibFrei(z, u, p[0], k.person)],
  [/^\/api\/regel\/([^/]+)\/stilllegen$/, ({ p, k, u }) => L.legeStill(z, u, p[0], k.person)],
  [/^\/api\/ereignis\/checkout$/, async ({ k, u }) => ((await A.gastCheckout(z, u, txt(k.buchungId))).length ? undefined : UNVERAENDERT)], // war schon ausgecheckt: nichts passiert
  [/^\/api\/ereignis\/reinigung$/, ({ k, u }) => {
    if (!A.reinigungFertig(z, u, wohnungVon(z, txt(k.wohnungId)).id)) throw new Regelverstoss('In dieser Wohnung läuft gerade keine Reinigung.');
  }],
  [/^\/api\/zuruecksetzen$/, () => {
    z = neuerZustand(stamm, new Date());
    steckdosen.zuruecksetzen();
    attrappen.zuruecksetzen();
    sms = {};
    bekannt = new Set(z.tickets.map((t) => t.id));
    spiegel = spiegel.then(() => { angelegt = false; }); // die Tabelle in ClickHouse wird mit dem Anfangsstand neu gefüllt. Hinter einem laufenden Spiegel eingereiht, sonst setzt der es wieder zurück
  }],
];

// Fragen, die nichts ändern: Vorab-Prüfung einer Handänderung, Vorlesen, Diktat.
async function frage(pfad: string, req: IncomingMessage, res: ServerResponse, demo: boolean): Promise<boolean> {
  const pruefen = /^\/api\/regel\/([^/]+)\/pruefen$/.exec(pfad);
  if (pruefen) {
    const p = L.pruefeAenderung(z, pruefen[1], (await lies(req)).entwurf);
    sende(res, 200, { ...p, rueckblick: L.rueckblick(z, p.entwurf, pruefen[1]) });
    return true;
  }
  const vorlesen = /^\/api\/gast\/([^/]+)\/vorlesen$/.exec(pfad);
  if (vorlesen) {
    const g = A.gespraech(z, buchungIn(vorlesen[1], umgebung(demo)).id);
    const id = String((await lies(req)).id ?? '');
    const n = g.nachrichten.find((x) => x.id === id && x.von !== 'gast');
    if (!n) throw new Regelverstoss('Diese Nachricht gibt es nicht.');
    const fremd = n.fremd && (n.notfall ? g.sprache && g.sprache !== 'de' : n.fremd.sprache === g.sprache) ? n.fremd : undefined;
    const text = [fremd?.text ?? n.text, ...(fremd?.schritte ?? n.schritte ?? [])].join(' ');
    const sprache = fremd?.sprache ?? 'de';
    const ton = demo ? null : await stimme.sprich(text, sprache);
    // Ohne Gradium spricht der Browser selbst: Die Seite bekommt nur Text und Sprache zurück.
    if (!ton) return (sende(res, 200, { attrappe: true, text, sprache }), true);
    res.writeHead(200, kopf(ton.typ));
    try {
      for await (const stueck of ton.strom) res.write(stueck); // gleich weiter, nicht erst alles sammeln
    } catch {} // reißt Gradium mitten ab, endet der Ton eben früher
    res.end();
    return true;
  }
  const hoeren = /^\/api\/gast\/([^/]+)\/hoeren$/.exec(pfad);
  if (hoeren) {
    const g = A.gespraech(z, buchungIn(hoeren[1], umgebung(demo)).id);
    const zugang = demo || vonAussen(req) ? null : await stimme.zugang(g.sprache); // ein Gradium-Schlüssel verlässt nie den Mac; die Seite nimmt dann den Weg über /gesprochen
    console.log(`Diktat live: ${zugang ? 'Schlüssel geholt' : 'kein Schlüssel, Browser schickt die Aufnahme danach'}`);
    if (!zugang) throw new Regelverstoss('Live-Diktat geht gerade nicht.');
    sende(res, 200, zugang);
    return true;
  }
  const gesprochen = /^\/api\/gast\/([^/]+)\/gesprochen$/.exec(pfad);
  if (gesprochen) {
    const g = A.gespraech(z, buchungIn(gesprochen[1], umgebung(demo)).id);
    const ton = await liesRoh(req, 4_000_000);
    const typ = String(req.headers['content-type'] ?? '').split(';')[0];
    const text = demo ? ATTRAPPE_GEHOERT : await stimme.hoere(ton, typ, g.sprache);
    console.log(`Diktat: ${fuersLog(typ)}, ${ton.length} Bytes, ${text ? `${text.length} Zeichen erkannt` : 'nichts erkannt'}`); // fürs Testen am Handy, ohne den Text selbst
    if (!text) throw new Regelverstoss('Das habe ich nicht verstanden. Schreib es mir bitte.');
    sende(res, 200, { text, attrappe: demo || !stimme.echt });
    return true;
  }
  return false;
}

// ---------- Bremse gegen Skripte ----------
// Wer der Absender ist, steht in src/jury.ts. Direkt am Mac ohne Cloudflare: keine Bremse, die Demo läuft frei.
// Je Wohnung und Aktion, egal von wem: [Anzahl, Fenster in ms]. Gemessen an Gästen, die normal tippen.
const GRENZEN: Record<string, [number, number]> = {
  panik: [3, 600_000],
  entwarnen: [3, 600_000],
  schalten: [10, 60_000],
  nachricht: [20, 60_000],
  foto: [5, 60_000],
  vorlesen: [20, 60_000],
  hoeren: [20, 60_000],
  gesprochen: [20, 60_000],
};
const PRO_ABSENDER = 60; // alle POSTs und Handbuch-Suchen eines Absenders zusammen pro Minute
const TEUER = new Set(['/api/handbuch', '/api/terminal']); // je Aufruf eine bezahlte Suche oder Gemini, ohne Grenze je Wohnung
const STROEME_PRO_ABSENDER = 20;
const WORKER = token(GEHEIMNIS, 'worker'); // derselbe Wert steht als Secret im Cloudflare-Worker
const zaehler = bremse();
const stroeme = new Map<string, number>();

// Gibt die Wartezeit in Sekunden zurück, 0 = darf. Auch im Demo-Modus: Er schreibt in denselben Stand, den das Team sieht.
function gebremst(wer: string, pfad: string): number {
  const proAbsender = zaehler(`absender:${wer}`, PRO_ABSENDER, 60_000);
  if (proAbsender) return proAbsender;
  if (TEUER.has(pfad)) return zaehler(`teuer:${wer}`, 10, 60_000);
  const [, wohnungId, aktion] = /^\/api\/gast\/([^/]+)\/([a-z]+)$/.exec(pfad) ?? [];
  if (!aktion || !GRENZEN[aktion]) return 0;
  const wohnung = z.wohnungen.find((w) => w.id === wohnungId)?.id ?? '?'; // erfundene IDs teilen sich einen Eintrag, statt die Tabelle zu füllen
  // Panik nur je Absender: Sonst sperren drei kaputte Anfragen den Knopf für den echten Gast. Die Kosten deckelt der Notfall-Topf der SMS.
  // Nachricht und Foto rufen Gemini: je Wohnung höchstens 150 pro Stunde, damit eine Wohnung den gemeinsamen Gemini-Deckel nie allein leert.
  if ((aktion === 'nachricht' || aktion === 'foto') && zaehler(`stunde:${wohnung}`, 150, 3_600_000)) return zaehler(`stunde:${wohnung}`, 150, 3_600_000);
  // Stimme (Gradium) je Wohnung höchstens 60 pro Stunde, damit eine Wohnung den gemeinsamen Gradium-Deckel nie allein leert.
  if (['vorlesen', 'hoeren', 'gesprochen'].includes(aktion) && zaehler(`stimme:${wohnung}`, 60, 3_600_000)) return zaehler(`stimme:${wohnung}`, 60, 3_600_000);
  return zaehler(`${wohnung}:${aktion}${aktion === 'panik' || aktion === 'entwarnen' ? `:${wer}` : ''}`, ...GRENZEN[aktion]);
}

// Abgewiesenes ins Log, damit ein Angriff während der Demo sichtbar ist. Ohne Query und Cookie: Dort stehen Schlüssel.
const fuersLog = (s: string) => s.replace(/\n|\r/g, '?').replace(/[\x00-\x1f\x7f]/g, '?').slice(0, 120); // kein Zeilenumbruch von außen, sonst fälscht er Log-Zeilen

function abweisen(req: IncomingMessage, res: ServerResponse, status: number, pfad: string, text: string): void {
  console.warn(`abgewiesen ${status} ${fuersLog(req.method ?? '')} ${fuersLog(pfad)} von ${fuersLog(absender(req, WORKER) ?? 'lokal')}`);
  req.resume();
  sende(res, status, text, 'text/plain; charset=utf-8');
}

function zuViel(res: ServerResponse, sekunden: number, fehler: string): void {
  console.warn(`gebremst 429 für ${sekunden} s: ${fehler.slice(0, 60)}`);
  res.setHeader('retry-after', String(sekunden));
  sende(res, 429, { fehler });
}

async function bediene(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://x');
  let pfad: string;
  try {
    pfad = decodeURIComponent(url.pathname);
  } catch {
    return sende(res, 400, 'Diese Adresse ist kaputt.', 'text/plain; charset=utf-8'); // %E0 und Co.: Fehler des Aufrufers, kein Serverfehler
  }
  // Nur GET, HEAD und POST: PUT, DELETE, TRACE und Co. gibt es hier nicht, also gar nicht erst durchlassen.
  if (!['GET', 'HEAD', 'POST'].includes(req.method ?? '')) {
    req.resume();
    res.setHeader('allow', 'GET, HEAD, POST');
    return sende(res, 405, 'Diese Methode gibt es hier nicht.', 'text/plain; charset=utf-8');
  }
  // RFC 9116: wo man eine Lücke meldet. Öffentlich, auch ohne Schlüssel.
  if (pfad === '/.well-known/security.txt') return sende(res, 200, SICHERHEIT_TXT, 'text/plain; charset=utf-8');
  const demo = url.searchParams.get('demo') === '1';
  const aussen = vonAussen(req);
  // Am Mac ohne Schlüssel ist man Team. Damit keine fremde Webseite im Browser des Teams das ausnutzt:
  // Host nur localhost oder eine IP (gegen DNS-Rebinding), und keine Anfrage, die der Browser als seitenfremd markiert (gegen CSRF).
  if (!aussen) {
    const host = /^(?:\[[0-9a-f:.]+\]|[^:]+)/i.exec(req.headers.host ?? '')?.[0] ?? '';
    if (!/^(localhost|\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:.]+\])$/i.test(host)) return abweisen(req, res, 403, pfad, 'Unbekannter Host.');
    if (req.headers['sec-fetch-site'] === 'cross-site') return abweisen(req, res, 403, pfad, 'Anfragen von fremden Seiten gehen hier nicht.');
    // Auch eine Seite auf einem anderen Port desselben Rechners ist fremd: Origin muss genau dieser Host sein.
    const origin = req.headers.origin;
    if (origin && origin !== `http://${req.headers.host}` && origin !== `https://${req.headers.host}`) return abweisen(req, res, 403, pfad, 'Anfragen von fremden Seiten gehen hier nicht.');
  }
  if (aussen) {
    const zugang = pruefe(GEHEIMNIS, req, pfad, url.searchParams.get('k'));
    // Der NFC-Sticker der Demo zeigt auf /: weiter zur Demo-Wohnung, mit ihrem Schlüssel.
    // Der Worker leitet / und /gast schon selbst auf /w/<Demo> ohne k: dort den Schlüssel nachreichen. Verrät nichts, / gibt ihn ohnehin jedem.
    if ((req.method === 'GET' || req.method === 'HEAD') && !zugang.team && (pfad === '/' || pfad === '/gast' || (pfad === `/w/${DEMO_WOHNUNG}` && !zugang.ok))) {
      res.writeHead(302, { ...kopf('text/plain; charset=utf-8'), location: `/w/${DEMO_WOHNUNG}?k=${token(GEHEIMNIS, `wohnung:${DEMO_WOHNUNG}`)}${demo ? '&demo=1' : ''}` });
      return void res.end();
    }
    if (!zugang.ok) return abweisen(req, res, 403, pfad, 'Kein Zugang. Bitte den Link vom Sticker oder vom Team benutzen.');
    if (zugang.setze) res.setHeader('set-cookie', zugang.setze);
  }

  const wer = absender(req, WORKER);
  const warte = wer && (req.method === 'POST' || pfad === '/api/handbuch') ? gebremst(wer, pfad) : 0;
  if (warte) {
    req.resume(); // Körper verwerfen, damit die Absage ankommt statt eines Verbindungsabbruchs
    return zuViel(res, warte, pfad.endsWith('/panik') ? 'Der Notfall-Knopf wurde hier gerade mehrmals gedrückt. Bei Gefahr bitte sofort 112 anrufen.' : `Das war gerade zu oft. Bitte in ${warte} Sekunden noch einmal.`);
  }

  if (req.method === 'POST') {
    if (await frage(pfad, req, res, demo)) return;
    for (const [muster, tu, max] of POST) {
      const m = muster.exec(pfad);
      if (!m) continue;
      const k = await lies(req, max);
      await aendere(() => tu({ p: m.slice(1), k, demo, u: umgebung(demo) }), demo);
      sende(res, 200, { ok: true, version });
      // Schreibt ein Gast in einer anderen Sprache, kommt die Übersetzung der Antwort nach: erst das Deutsche sofort, dann die Übersetzung dazu.
      if (!demo && ki && Object.values(z.gespraeche).some((g) => g.sprache && g.sprache !== 'de')) {
        void aendere(async () => ((await A.uebersetzeOffenes(z, umgebung(false))) ? undefined : UNVERAENDERT), false).catch(() => {});
      }
      return;
    }
    return sende(res, 404, { fehler: 'Das gibt es nicht.' });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return sende(res, 405, { fehler: 'Nur GET, HEAD und POST.' });

  if (pfad === '/api/stand') return sende(res, 200, teamStand(demo));
  if (pfad === '/api/playbook') return sende(res, 200, playbook());
  const gast = /^\/api\/gast\/([^/]+)$/.exec(pfad);
  if (gast) return sende(res, 200, gastStand(gast[1], demo));
  if (pfad === '/api/wohnungen') return sende(res, 200, z.wohnungen.map((w) => ({ id: w.id, name: w.name, haus: w.haus, ort: w.ort, gast: aktuelleBuchung(z, w.id, new Date())?.gast.split(' ')[0] })));
  if (pfad === '/api/handbuch') {
    const t = ticketVon(z, url.searchParams.get('ticket') ?? '');
    const f = z.faelle.find((x) => x.id === t.fallIds[0]);
    const g = f && wohnungVon(z, f.wohnungId).geraete.find((x) => x.art === f.merkmale.geraet);
    const m = t.merkmale;
    const frage = [g?.marke, m?.geraet && nenne(m.geraet), g?.modell, m?.fehlercode && `Fehler ${m.fehlercode}`, m?.symptome.map(nenne).join(' '), 'beheben Anleitung'].filter(Boolean).join(' ');
    return sende(res, 200, { frage, ...(await (demo ? handbuchDemo : handbuch).suche(frage)) });
  }
  if (pfad === '/api/strom') {
    const offen = wer ? (stroeme.get(wer) ?? 0) : 0;
    if (wer && offen >= STROEME_PRO_ABSENDER) return zuViel(res, 30, 'Zu viele offene Verbindungen von diesem Gerät.');
    if (wer) {
      stroeme.set(wer, offen + 1);
      req.on('close', () => {
        const rest = (stroeme.get(wer) ?? 1) - 1;
        if (rest > 0) stroeme.set(wer, rest);
        else stroeme.delete(wer);
      });
    }
    res.writeHead(200, { ...kopf('text/event-stream'), connection: 'keep-alive' });
    res.write(`data: ${version}\n\n`);
    zuhoerer.add(res);
    req.on('close', () => zuhoerer.delete(res));
    return;
  }
  if (pfad.startsWith('/api/')) return sende(res, 404, { fehler: 'Das gibt es nicht.' });

  const da = dateien();
  const name = pfad === '/' ? 'index.html' : /^\/w\/[^/]+$/.test(pfad) ? 'gast.html' : da.has(`${pfad.slice(1)}.html`) ? `${pfad.slice(1)}.html` : pfad.slice(1);
  if (!da.has(name)) return sende(res, 404, 'Diese Seite gibt es nicht.', 'text/plain; charset=utf-8');
  sende(res, 200, readFileSync(join(WEB, name)), TYPEN[extname(name)] ?? 'application/octet-stream');
}

const SICHERHEIT_TXT = `Contact: https://github.com/kaang66/nevertwice/security/advisories/new
Expires: 2027-11-29T00:00:00.000Z
Policy: https://github.com/kaang66/nevertwice/blob/main/SECURITY.md
Preferred-Languages: de, en
`;

const server = createServer((req, res) => {
  bediene(req, res).catch((e) => {
    const bekannt = e instanceof Regelverstoss;
    if (!bekannt) console.error(e);
    if (!res.headersSent) sende(res, bekannt ? 409 : 500, { fehler: bekannt ? e.message : 'Das hat nicht geklappt. Der Stand ist unverändert, bitte noch einmal versuchen.' });
    else res.end();
  });
});
// Gegen Slowloris: Wer Kopf oder Körper tröpfeln lässt, fliegt raus. Der Live-Strom ist eine Antwort, für ihn gilt das nicht.
server.headersTimeout = 10_000;
server.requestTimeout = 30_000;
server.maxHeadersCount = 100;
setInterval(() => zuhoerer.forEach((r) => r.write(': da\n\n')), 25_000).unref();

spiegle();
gleicheBlinker(true); // nach einem Neustart mit offenem Notfall: Die Attrappe zeigt ihn wieder, die echte Lampe erst bei der nächsten Aktion

server.listen(PORT, HOST, () => {
  const lan = Object.values(networkInterfaces()).flat().find((n) => n && n.family === 'IPv4' && !n.internal)?.address;
  console.log(`NeverTwice
  Start:     http://localhost:${PORT}/
  Team:      http://localhost:${PORT}/team
  Demo:      http://localhost:${PORT}/?demo=1   (ohne Netz, ohne Key)
  Gemini:    ${ki ? 'an' : 'aus (kein GEMINI_API_KEY), Wortlisten übernehmen'}
  Steckdose: ${process.env.SHELLY_LICHT || process.env.SHELLY_ROUTER ? 'echt' : 'Attrappe (SHELLY_LICHT=<ip> für die echte)'}
  Foto:      ${ki ? 'Gemini liest' : 'nur das Beispielbild im Demo-Modus'}
  Stimme:    ${stimme.echt ? 'Gradium' : 'Attrappe (Stimme des Browsers, kein GRADIUM_API_KEY)'}
  Zählung:   ${lager.echt ? 'ClickHouse' : 'aus dem eigenen Stand (kein CLICKHOUSE_URL und CLICKHOUSE_PASSWORD)'}
  SMS:       ${funk.echt ? 'Vonage, bei jedem neuen Ticket' : 'Attrappe (VONAGE_API_KEY, VONAGE_API_SECRET und VONAGE_AN fehlen)'}
  Handy:     ${HOST === '0.0.0.0' && lan ? `http://${lan}:${PORT}/` : 'HOST=0.0.0.0 npm start, dann die Adresse des Macs im WLAN'}${
    JURY ? `\n  Jury:      Fremde Geräte erreichen nur die Wohnungsseiten, mit Schlüssel. Team und Playbook ohne Schlüssel nur an diesem Rechner.` : ''
  }
  Von außen (Cloudflare oder Jury-WLAN), Pfade hinter die öffentliche Adresse hängen${JURY ? ` an http://${lan ?? 'ADRESSE-DES-MACS'}:${PORT}` : ''}:${process.env.ZUGANG_GEHEIMNIS ? '' : '\n  WARNUNG:   kein ZUGANG_GEHEIMNIS gesetzt, zufälliges erzeugt. Diese Links gelten nur bis zum Neustart.'}
  Team:      /team?k=${token(GEHEIMNIS, 'team')}
  Sticker:   / leitet weiter zu ${DEMO_WOHNUNG}${z.wohnungen.map((w) => `\n  ${w.name}: /w/${w.id}?k=${token(GEHEIMNIS, `wohnung:${w.id}`)}`).join('')}`);
});
