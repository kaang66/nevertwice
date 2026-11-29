// Was gezählt wird: jede Meldung eines Gastes, jedes Ticket und jede gelernte Regel als eine Zeile.
// Dieselben Zeilen gehen nach ClickHouse. Ohne ClickHouse zählt zaehle() hier, mit ClickHouse zählt dessen SQL (src/adapter/clickhouse.ts). Beide müssen dasselbe ergeben.
import { beschreibe } from './erkennung.ts';
import { wohnungVon } from './hilfen.ts';
import { NOTFALL_NAME } from './notfall.ts';
import { signatur } from './tickets.ts';
import type { Fall, Zustand } from './typen.ts';

export type Ereignis = {
  um: string;
  geschlossen: string; // leer, solange der Fall offen ist
  art: 'fall' | 'ticket' | 'regel';
  id: string;
  signatur: string; // welches Problem: Klasse, Gerät, Fehlercode. Bei Notfällen die Art.
  problem: string; // dasselbe lesbar
  wohnung: string;
  haus: string;
  status: string;
  ergebnis: string;
  regel: string;
  team: string;
};
export type Haeufigkeit = { signatur: string; problem: string; faelle: number; wohnungen: number; ohneMensch: number; dauerMin: number | null; zuletzt: string }; // dauerMin: im Schnitt von der Meldung bis zum Abschluss, null ohne abgeschlossenen Fall

export const fallSignatur = (f: Pick<Fall, 'merkmale' | 'notfall'>): string => (f.notfall ? `notfall|${f.notfall}` : signatur(f.merkmale));
// Eine Zeile wird nur einmal geschickt. Ändert sich Status, Ergebnis oder Team, ist es eine neue Zeile.
export const schluessel = (e: Ereignis): string => [e.art, e.id, e.signatur, e.status, e.ergebnis, e.regel, e.team, e.geschlossen].join('|');

export function ereignisse(z: Zustand): Ereignis[] {
  const leer = { geschlossen: '', signatur: '', problem: '', wohnung: '', haus: '', status: '', ergebnis: '', regel: '', team: '' };
  const aus: Ereignis[] = [];
  for (const f of z.faelle) {
    const w = wohnungVon(z, f.wohnungId);
    aus.push({
      ...leer,
      um: f.eroeffnetUm,
      geschlossen: f.geschlossenUm ?? '',
      art: 'fall',
      id: f.id,
      signatur: fallSignatur(f),
      problem: f.notfall ? `Notfall ${NOTFALL_NAME[f.notfall]}` : beschreibe({ ...f.merkmale, marke: undefined, symptome: [] }),
      wohnung: w.name,
      haus: w.haus,
      status: f.status,
      ergebnis: f.ergebnis ?? '',
      regel: f.anwendungen[0]?.regelId ?? '',
    });
  }
  for (const t of z.tickets) {
    const f = z.faelle.find((x) => x.id === t.fallIds[0]);
    aus.push({ ...leer, um: t.verlauf.at(-1)?.um ?? t.erstelltUm, art: 'ticket', id: t.id, signatur: f ? fallSignatur(f) : '', problem: t.titel, status: t.status, team: t.team });
  }
  for (const r of z.regeln) {
    aus.push({ ...leer, um: r.aenderung?.um ?? r.herkunft.bestaetigtUm, art: 'regel', id: r.id, signatur: signatur(r.ausloeser), problem: beschreibe({ ...r.ausloeser, symptome: [] }), status: r.status, regel: `${r.id} v${r.version}`, team: r.team });
  }
  return aus;
}

export const minuten = (ms: number | null): number | null => (ms == null || !Number.isFinite(ms) ? null : Math.round(ms / 60000));

// "Wie oft kam dieses Problem schon?" Hier steht jeder Fall einmal, mit seinem letzten Stand. In ClickHouse steht er mit jedem Wechsel einmal mehr, dort zählt die jüngste Zeile.
export function zaehle(alle: Ereignis[]): Haeufigkeit[] {
  const gruppen = new Map<string, { faelle: Set<string>; wohnungen: Set<string>; ohne: Set<string>; dauern: number[]; zuletzt: string; problem: string }>();
  for (const e of alle) {
    if (e.art !== 'fall' || !e.signatur || e.signatur.startsWith('unbekannt|')) continue;
    const g = gruppen.get(e.signatur) ?? { faelle: new Set(), wohnungen: new Set(), ohne: new Set(), dauern: [], zuletzt: '', problem: '' };
    g.faelle.add(e.id);
    g.wohnungen.add(e.wohnung);
    if (e.ergebnis === 'ohne_mensch') g.ohne.add(e.id);
    if (e.geschlossen) g.dauern.push(Date.parse(e.geschlossen) - Date.parse(e.um));
    if (e.um >= g.zuletzt) [g.zuletzt, g.problem] = [e.um, e.problem];
    gruppen.set(e.signatur, g);
  }
  return [...gruppen]
    .map(([sig, g]) => ({ signatur: sig, problem: g.problem, faelle: g.faelle.size, wohnungen: g.wohnungen.size, ohneMensch: g.ohne.size, dauerMin: minuten(g.dauern.length ? g.dauern.reduce((a, b) => a + b, 0) / g.dauern.length : null), zuletzt: g.zuletzt }))
    .sort((a, b) => b.faelle - a.faelle || b.zuletzt.localeCompare(a.zuletzt) || a.signatur.localeCompare(b.signatur));
}
