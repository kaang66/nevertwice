// Zustand als eine JSON-Datei. Überlebt einen Neustart mitten in der Demo; passt er nicht mehr zu den Stammdaten, wird er verworfen.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { Zustand } from '../kern/typen.ts';

export const kennung = (stamm: { wohnungen: { id: string }[]; buchungen: { id: string }[] }): string =>
  ['v2', ...stamm.wohnungen.map((w) => w.id), ...stamm.buchungen.map((b) => b.id)].join('|'); // v2: Zustand mit Terminal und Versionseinträgen

export function ladeZustand(datei: string, passend: string): Zustand | null {
  try {
    if (!existsSync(datei)) return null;
    const { kennung: k, zustand } = JSON.parse(readFileSync(datei, 'utf8'));
    return k === passend && Array.isArray(zustand?.regeln) && Array.isArray(zustand?.tickets) ? zustand : null;
  } catch {
    return null; // kaputte Datei: lieber frisch starten als gar nicht
  }
}

export function speichereZustand(datei: string, passend: string, zustand: Zustand): void {
  try {
    writeFileSync(datei + '.tmp', JSON.stringify({ kennung: passend, zustand }));
    renameSync(datei + '.tmp', datei);
  } catch (e) {
    console.error('Zustand nicht gespeichert:', (e as Error).message); // die Demo läuft im Speicher weiter
  }
}
