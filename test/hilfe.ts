// Gemeinsame Testwelt: drei Wohnungen (zwei im selben Haus mit Bosch, eine mit Miele und ohne Router-Steckdose), feste Uhr.
import assert from 'node:assert/strict';
import { verstoesse } from '../src/kern/invarianten.ts';
import { neuerZustand } from '../src/kern/zustand.ts';
import type { Buchung, Schaltaktion, Schaltgeraet, Umgebung, Wohnung, Zustand } from '../src/kern/typen.ts';

const WOHNUNGEN: Wohnung[] = [
  { id: 'a', name: 'Kastanienallee 12, Wohnung 3', haus: 'Kastanienallee 12', ort: 'Berlin', geraete: [{ art: 'spuelmaschine', marke: 'Bosch' }, { art: 'waschmaschine', marke: 'Siemens' }, { art: 'therme', marke: 'Vaillant' }], steckdosen: [{ geraet: 'licht' }, { geraet: 'router' }] },
  { id: 'b', name: 'Kastanienallee 12, Wohnung 7', haus: 'Kastanienallee 12', ort: 'Berlin', geraete: [{ art: 'spuelmaschine', marke: 'Bosch' }, { art: 'therme', marke: 'Vaillant' }], steckdosen: [{ geraet: 'licht' }, { geraet: 'router' }] },
  { id: 'c', name: 'Weserstraße 41, Wohnung 2', haus: 'Weserstraße 41', ort: 'Berlin', geraete: [{ art: 'spuelmaschine', marke: 'Miele' }, { art: 'therme', marke: 'Junkers' }], steckdosen: [{ geraet: 'licht' }] },
];
const b = (id: string, wohnungId: string, gast: string, von: string, bis: string): Buchung => ({ id, wohnungId, gast, von: new Date(von).toISOString(), bis: new Date(bis).toISOString() });
const BUCHUNGEN: Buchung[] = [
  b('BA', 'a', 'Lena Brandt', '2026-11-26T15:00+01:00', '2026-11-30T11:00+01:00'),
  b('BA2', 'a', 'Mikael Lindqvist', '2026-11-30T15:00+01:00', '2026-12-04T11:00+01:00'),
  b('BB', 'b', 'Jonas Keller', '2026-11-27T15:00+01:00', '2026-12-01T11:00+01:00'),
  b('BC', 'c', 'Sofia Marino', '2026-11-25T15:00+01:00', '2026-11-29T11:00+01:00'),
];

export type Welt = {
  z: Zustand;
  u: Umgebung;
  um: (hhmm: string, tag?: string) => void;
  weiter: (minuten: number) => void;
  schaltungen: { wohnung: string; geraet: Schaltgeraet; aktion: Schaltaktion }[];
  steckdoseGeht: boolean;
  agent: (buchungId: string) => string; // letzte Antwort des Agenten oder Teams
  ok: () => void; // alle Invarianten halten
};

export function neueWelt(): Welt {
  let jetzt = new Date('2026-11-28T13:40:00+01:00');
  const w: Welt = {
    z: neuerZustand({ wohnungen: WOHNUNGEN, buchungen: BUCHUNGEN }, jetzt),
    u: {
      jetzt: () => new Date(jetzt),
      schalte: async (wohnung, geraet, aktion) => {
        if (!w.steckdoseGeht) return false;
        w.schaltungen.push({ wohnung: wohnung.id, geraet, aktion });
        return true;
      },
    },
    um: (hhmm, tag = '2026-11-28') => void (jetzt = new Date(`${tag}T${hhmm}:00+01:00`)),
    weiter: (minuten) => void (jetzt = new Date(jetzt.getTime() + minuten * 60_000)),
    schaltungen: [],
    steckdoseGeht: true,
    agent: (buchungId) => [...(w.z.gespraeche[buchungId]?.nachrichten ?? [])].reverse().find((n) => n.von !== 'gast')?.text ?? '',
    ok: () => assert.deepEqual(verstoesse(w.z), []),
  };
  return w;
}

export const E24 = {
  art: 'anleitung' as const,
  schritte: ['Maschine ausschalten und die Tür öffnen.', 'Das Sieb am Boden herausdrehen und unter fließendem Wasser ausspülen.', 'Sieb einsetzen, Tür schließen, Programm neu starten.'],
  gastText: 'Hallo Lena, E24 heißt bei Bosch: Das Wasser läuft nicht ab. Meist ist nur das Sieb zu.',
};
