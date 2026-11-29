import { Regelverstoss } from './typen.ts';
import type { Buchung, Fall, Regel, Team, Ticket, Umgebung, Wohnung, Zustand } from './typen.ts';

export const stempel = (u: Umgebung): string => u.jetzt().toISOString();

export const uhr = (iso: string): string =>
  new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
export const tag = (iso: string): string =>
  new Date(iso).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'Europe/Berlin' });

function hole<T extends { id: string }>(liste: T[], id: string, was: string): T {
  const x = liste.find((e) => e.id === id);
  if (!x) throw new Regelverstoss(`${was} ${id} gibt es nicht`);
  return x;
}
export const wohnungVon = (z: Zustand, id: string): Wohnung => hole(z.wohnungen, id, 'Wohnung');
export const buchungVon = (z: Zustand, id: string): Buchung => hole(z.buchungen, id, 'Buchung');
export const ticketVon = (z: Zustand, id: string): Ticket => hole(z.tickets, id, 'Ticket');
export const fallVon = (z: Zustand, id: string): Fall => hole(z.faelle, id, 'Fall');
export const regelVon = (z: Zustand, id: string): Regel => hole(z.regeln, id, 'Regel');

// Wer im Team arbeitet. Nur diese Namen dürfen Tickets bewegen, Regeln bestätigen und Gästen schreiben.
export const PERSONEN: { name: string; team: Team }[] = [
  { name: 'Mara', team: 'gaesteservice' },
  { name: 'Deniz', team: 'technik' },
  { name: 'Jo', team: 'reinigung' },
];

export function mensch(person: string): string {
  const name = typeof person === 'string' ? person.trim() : '';
  if (!PERSONEN.some((p) => p.name === name)) throw new Regelverstoss('Das darf nur ein Mensch aus dem Team');
  return name;
}

// Gäste kommen nur über eine Buchung herein, die noch läuft. Wer ausgecheckt ist, meldet und schaltet nichts mehr.
export function gastBuchung(z: Zustand, id: string): Buchung {
  const b = buchungVon(z, id);
  if (b.ausgecheckt) throw new Regelverstoss(`${b.gast} ist schon ausgecheckt.`);
  return b;
}

// Die Buchung, die gerade in der Wohnung ist. Passt kein Datum, nimmt die Demo die letzte nicht ausgecheckte.
export function aktuelleBuchung(z: Zustand, wohnungId: string, jetzt: Date): Buchung | undefined {
  const offen = z.buchungen.filter((b) => b.wohnungId === wohnungId && !b.ausgecheckt).sort((a, b) => a.von.localeCompare(b.von));
  const t = jetzt.toISOString();
  return offen.find((b) => b.von <= t && t <= b.bis) ?? offen.filter((b) => b.von <= t).pop() ?? offen[0];
}

// Wer wirklich in der Wohnung ist, für die Team-Ansicht. aktuelleBuchung fällt nach dem Check-out auf die nächste Buchung zurück
// (Demo-Regel, der Gast-Link braucht sie), hier zählt nur, wer angereist und nicht ausgecheckt ist. Wer über die Abreise hinaus
// bleibt, gilt als da, bis jemand auscheckt oder der Nächste anreist: so passt gastDa immer zu dem, was gastCheckout annimmt.
// ausgecheckt bleibt die Wohnung bis zum Abreisetag der Buchung, danach frei (einen Zeitpunkt des Check-outs speichern wir nicht).
export function belegung(z: Zustand, wohnungId: string, jetzt: Date) {
  const t = jetzt.toISOString();
  const alle = z.buchungen.filter((b) => b.wohnungId === wohnungId).sort((a, b) => a.von.localeCompare(b.von));
  const zuletzt = alle.filter((b) => b.von <= t).pop();
  const kalendertag = (d: string | Date) => new Date(d).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  const kurz = (b?: Buchung) => (b ? { buchungId: b.id, gast: b.gast, von: b.von, bis: b.bis } : null);
  const status = !zuletzt ? 'frei' : !zuletzt.ausgecheckt ? 'belegt' : kalendertag(zuletzt.bis) >= kalendertag(jetzt) ? 'ausgecheckt' : 'frei';
  return { status, gastDa: kurz(status === 'belegt' ? zuletzt : undefined), kommt: kurz(alle.find((b) => b.von > t && !b.ausgecheckt)) };
}

export function naechsteBuchung(z: Zustand, buchung: Buchung): Buchung | undefined {
  return z.buchungen
    .filter((b) => b.wohnungId === buchung.wohnungId && b.id !== buchung.id && !b.ausgecheckt && b.von >= buchung.von)
    .sort((a, b) => a.von.localeCompare(b.von))[0];
}
