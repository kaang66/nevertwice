// Feste Notfallregeln. Sie stehen im Code, nicht im Zustand: Niemand kann sie lernen, ändern oder überschreiben.
// Der Notfall-Check läuft bei jeder Nachricht als Erstes, vor jeder gelernten Regel.
import { erledigt } from './tickets.ts';
import type { NotfallArt, Regel, Zustand } from './typen.ts';

function fest(notfall: NotfallArt, name: string, gastText: string): Regel {
  return {
    id: `N-${notfall}`,
    version: 1,
    status: 'aktiv',
    fest: true,
    notfall,
    ausloeser: { klasse: 'unbekannt', symptome: [] },
    bedingungen: [],
    ausnahmen: [],
    schritte: [{ art: 'ticket', titel: `Notfall ${name}` }],
    team: 'notdienst',
    eskalation: { dringlichkeit: 'kritisch' },
    gastText,
    umfang: 'wohnung',
    herkunft: { art: 'fest', bestaetigtVon: 'Arbio Betrieb', bestaetigtUm: '2026-01-01T00:00:00.000Z' },
    erfolge: 0,
    fehlschlaege: 0,
    offen: 0,
    vertrauen: 1,
    vorversionen: [],
    verlauf: [],
  };
}

function friere<T>(wert: T): T {
  if (wert && typeof wert === 'object') {
    Object.values(wert).forEach(friere);
    Object.freeze(wert);
  }
  return wert;
}

export const NOTFALL_NAME: Record<NotfallArt, string> = { wasser: 'Wasser', gas: 'Gas', feuer: 'Feuer', strom: 'Strom' };

export const NOTFALLREGELN: readonly Regel[] = friere([
  fest('gas', 'Gas', 'Bitte sofort: Fenster auf, kein Licht und keine Flamme anmachen, raus aus der Wohnung. Ruf draußen die 112 an. Unser Notdienst ist informiert und meldet sich gleich bei dir.'),
  fest('feuer', 'Feuer', 'Bitte verlasse sofort die Wohnung, schließ die Tür hinter dir und ruf die 112 an. Nimm die Treppe, nicht den Aufzug. Unser Notdienst ist informiert.'),
  fest('wasser', 'Wasser', 'Dreh bitte sofort den Haupthahn zu (meist im Bad oder unter der Spüle) und stell nichts Elektrisches ins Wasser. Unser Notdienst ist informiert und meldet sich gleich bei dir.'),
  fest('strom', 'Strom', 'Fass bitte nichts an, was schmort, heiß ist oder Funken schlägt. Wenn es brennt oder jemand verletzt ist: 112. Unser Notdienst ist informiert und meldet sich gleich bei dir.'),
]);

export const notfallregel = (art: NotfallArt): Regel => NOTFALLREGELN.find((r) => r.notfall === art)!;

// Feste Ansage zum Notfall: Schritte auf Deutsch und Englisch, Wort für Wort festgelegt. Sie werden nie maschinell übersetzt.
// licht: Blinkt die Lampe der Wohnung als Warnsignal? Bei Gas und Stromgefahr wird nichts geschaltet, ein Schaltfunke kann zünden.
type Ansage = { schritte: string[]; en: { text: string; schritte: string[] }; licht: boolean; lichtGrund: string };
export const NOTFALL_ANSAGE: Readonly<Record<NotfallArt, Ansage>> = friere({
  gas: {
    schritte: ['Fenster weit öffnen.', 'Kein Licht, keine Flamme, keinen Schalter anfassen.', 'Wohnung verlassen, die Tür offen lassen.', 'Draußen die 112 anrufen.'],
    en: { text: 'Gas emergency. Our emergency team has been alerted.', schritte: ['Open the windows wide.', 'No light, no flame, do not touch any switch.', 'Leave the apartment and leave the door open.', 'Call 112 from outside.'] },
    licht: false,
    lichtGrund: 'Bei Gas wird nichts geschaltet: Ein Schaltfunke kann zünden.',
  },
  feuer: {
    schritte: ['Wohnung sofort verlassen.', 'Tür hinter dir schließen.', 'Treppe nehmen, nicht den Aufzug.', 'Draußen die 112 anrufen.'],
    en: { text: 'Fire emergency. Our emergency team has been alerted.', schritte: ['Leave the apartment now.', 'Close the door behind you.', 'Take the stairs, not the lift.', 'Call 112 from outside.'] },
    licht: true,
    lichtGrund: 'Die Lampe blinkt als Warnsignal.',
  },
  wasser: {
    schritte: ['Haupthahn zudrehen (meist im Bad oder unter der Spüle).', 'Nichts Elektrisches ins Wasser stellen oder dort anfassen.', 'Läuft Wasser an Steckdosen: Sicherung ausschalten.'],
    en: { text: 'Water emergency. Our emergency team has been alerted and will contact you.', schritte: ['Close the main water valve (usually in the bathroom or under the sink).', 'Keep anything electrical out of the water.', 'If water reaches a socket: switch off the fuse.'] },
    licht: true,
    lichtGrund: 'Die Lampe blinkt als Warnsignal.',
  },
  strom: {
    schritte: ['Nichts anfassen, was schmort, heiß ist oder Funken schlägt.', 'Wenn es gefahrlos geht: Sicherung im Sicherungskasten ausschalten.', 'Brennt es oder ist jemand verletzt: 112 anrufen.'],
    en: { text: 'Electrical emergency. Our emergency team has been alerted and will contact you.', schritte: ['Do not touch anything that is smouldering, hot or sparking.', 'If it is safe: switch off the fuse in the fuse box.', 'If there is a fire or someone is hurt: call 112.'] },
    licht: false,
    lichtGrund: 'Bei Stromgefahr wird nichts geschaltet.',
  },
});

// Offene Notfälle, abgeleitet aus dem Zustand: daraus entstehen der Alarm im Team und das Blinken der Lampe.
// uebernommenUm: Seit wann jemand vom Team den Notfall in der Hand hat. Der Gast sieht nur die Uhrzeit, nie den Namen.
export type Alarm = { ticketId: string; art: NotfallArt; name: string; wohnungId: string; seit: string; uebernommenUm?: string; licht: boolean; lichtGrund: string };
export function alarme(z: Zustand): Alarm[] {
  const aus: Alarm[] = [];
  for (const t of z.tickets) {
    if (t.art !== 'notfall' || erledigt(t)) continue;
    const art = z.faelle.find((f) => t.fallIds.includes(f.id) && f.notfall)?.notfall;
    if (!art) continue;
    const uebernommenUm = t.status === 'in_arbeit' ? t.verlauf.findLast((e) => e.text.startsWith('übernimmt'))?.um : undefined;
    aus.push({ ticketId: t.id, art, name: NOTFALL_NAME[art], wohnungId: t.umfang.wohnungIds[0], seit: t.erstelltUm, uebernommenUm, licht: NOTFALL_ANSAGE[art].licht, lichtGrund: NOTFALL_ANSAGE[art].lichtGrund });
  }
  // Gas oder Strom in der Wohnung sperrt die Lampe für jeden Alarm dort, auch wenn zusätzlich Feuer oder Wasser gemeldet ist.
  for (const a of aus) {
    const sperre = aus.find((b) => b.wohnungId === a.wohnungId && !NOTFALL_ANSAGE[b.art].licht);
    if (sperre && a.licht) [a.licht, a.lichtGrund] = [false, sperre.lichtGrund];
  }
  return aus;
}

// Solange in der Wohnung Gas oder Stromgefahr offen ist, wird dort nichts geschaltet, auf keinem Weg. Gibt den Grund zurück.
export function schaltsperre(z: Zustand, wohnungId: string): string | undefined {
  return alarme(z).find((a) => a.wohnungId === wohnungId && !NOTFALL_ANSAGE[a.art].licht)?.lichtGrund;
}
