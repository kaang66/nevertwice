// Ticketsystem: Zustände, Zuständigkeit, Abhängigkeiten, Umfang.
// Ereignisse (Gast schreibt, Gast checkt aus, Reinigung fertig) ändern Tickets von selbst, jede Änderung steht im Verlauf.
import { beschreibe } from './erkennung.ts';
import { buchungVon, mensch, naechsteBuchung, stempel, tag, ticketVon, uhr, wohnungVon } from './hilfen.ts';
import { Regelverstoss } from './typen.ts';
import type { Dringlichkeit, Merkmale, Team, Ticket, TicketStatus, Umfang, Umgebung, Wohnung, Zustand } from './typen.ts';

export const TEAMS: Record<Team, string> = {
  gaesteservice: 'Gästeservice',
  technik: 'Technik',
  reinigung: 'Reinigung',
  vor_ort: 'Team vor Ort',
  notdienst: 'Notdienst',
};

// Erlaubte Zustandswechsel. Alles andere ist ein Fehler.
export const UEBERGAENGE: Record<TicketStatus, TicketStatus[]> = {
  offen: ['in_arbeit', 'blockiert', 'geloest', 'hinfaellig'],
  blockiert: ['offen', 'hinfaellig'],
  in_arbeit: ['offen', 'blockiert', 'geloest', 'hinfaellig'],
  geloest: ['offen', 'blockiert'],
  hinfaellig: [],
};

const STUFEN: Dringlichkeit[] = ['normal', 'hoch', 'dringend']; // 'kritisch' vergibt nur die feste Notfallregel
export const erledigt = (t: Ticket): boolean => t.status === 'geloest' || t.status === 'hinfaellig';
const offeneVorgaenger = (z: Zustand, t: Ticket): Ticket[] => t.haengtAbVon.map((id) => ticketVon(z, id)).filter((v) => !erledigt(v));

function notiere(u: Umgebung, t: Ticket, wer: string, text: string, intern = true): void {
  t.verlauf.push({ um: stempel(u), wer, text, intern });
}

function setze(z: Zustand, u: Umgebung, t: Ticket, status: TicketStatus, wer: string, text: string): void {
  if (t.status === status) return;
  if (!UEBERGAENGE[t.status].includes(status)) throw new Regelverstoss(`Ticket ${t.id}: von "${t.status}" nach "${status}" geht nicht`);
  if ((status === 'offen' || status === 'in_arbeit') && offeneVorgaenger(z, t).length) throw new Regelverstoss(`Ticket ${t.id} wartet noch auf ${offeneVorgaenger(z, t).map((v) => v.id).join(', ')}`);
  t.status = status;
  if (status === 'offen' || status === 'blockiert') t.bearbeiter = undefined; // liegt wieder beim Team, niemand hat es in der Hand
  if (status === 'geloest') t.geloestUm = stempel(u);
  if (status !== 'geloest') t.geloestUm = undefined;
  notiere(u, t, wer, text);
  if (erledigt(t)) gibAbhaengigeFrei(z, u, t);
  else sperreAbhaengige(z, u, t);
}

// Ein Vorgänger ist erledigt: alles, was nur noch auf ihn gewartet hat, wird frei.
function gibAbhaengigeFrei(z: Zustand, u: Umgebung, vorgaenger: Ticket): void {
  for (const t of z.tickets) {
    if (t.status !== 'blockiert' || !t.haengtAbVon.includes(vorgaenger.id)) continue;
    if (offeneVorgaenger(z, t).length === 0) setze(z, u, t, 'offen', 'System', `automatisch: ${vorgaenger.id} ist erledigt, Ticket ist frei`);
    else notiere(u, t, 'System', `automatisch: ${vorgaenger.id} ist erledigt, wartet noch auf ${offeneVorgaenger(z, t).map((v) => v.id).join(', ')}`);
  }
}

// Ein Vorgänger ist wieder offen: wer von ihm abhängt und noch nicht erledigt ist, wartet wieder.
function sperreAbhaengige(z: Zustand, u: Umgebung, vorgaenger: Ticket): void {
  for (const t of z.tickets) {
    if (!t.haengtAbVon.includes(vorgaenger.id) || (t.status !== 'offen' && t.status !== 'in_arbeit')) continue;
    setze(z, u, t, 'blockiert', 'System', `automatisch: wartet wieder auf ${vorgaenger.id}`);
  }
}

function pruefeUmfang(umfang: Umfang): void {
  const n = umfang.wohnungIds.length;
  if (umfang.art === 'buchung' && (!umfang.buchungId || n !== 1)) throw new Regelverstoss('Umfang Buchung braucht eine Buchung und eine Wohnung');
  if (umfang.art === 'wohnung' && n !== 1) throw new Regelverstoss('Umfang Wohnung braucht genau eine Wohnung');
  if (umfang.art === 'mehrere' && n < 2) throw new Regelverstoss('Umfang Mehrere braucht mindestens zwei Wohnungen');
}

export function neuesTicket(
  z: Zustand,
  u: Umgebung,
  daten: Pick<Ticket, 'titel' | 'art' | 'team' | 'umfang'> & Partial<Pick<Ticket, 'dringlichkeit' | 'haengtAbVon' | 'fallIds' | 'merkmale' | 'faelligBis' | 'vorschlagRegelIds' | 'grund' | 'vonRegel'>>,
  wer = 'System',
): Ticket {
  if (!Object.hasOwn(TEAMS, daten.team)) throw new Regelverstoss(`Team ${daten.team} gibt es nicht`);
  pruefeUmfang(daten.umfang);
  const t: Ticket = {
    id: `T-${++z.zaehler.ticket}`,
    titel: daten.titel,
    art: daten.art,
    status: 'offen',
    team: daten.team,
    dringlichkeit: daten.dringlichkeit ?? 'normal',
    umfang: { ...daten.umfang, wohnungIds: [...daten.umfang.wohnungIds] },
    haengtAbVon: [],
    fallIds: [...(daten.fallIds ?? [])],
    merkmale: daten.merkmale,
    faelligBis: daten.faelligBis,
    vorschlagRegelIds: [...(daten.vorschlagRegelIds ?? [])],
    grund: daten.grund,
    vonRegel: daten.vonRegel,
    verlauf: [],
    erstelltUm: stempel(u),
  };
  z.tickets.push(t);
  notiere(u, t, wer, `angelegt für ${TEAMS[t.team]}${t.grund ? '. ' + t.grund : ''}`);
  for (const id of daten.haengtAbVon ?? []) haengeAb(z, u, t.id, id);
  haltFreigabeAuf(z, u, t);
  return t;
}

function haengtIndirektAb(z: Zustand, von: Ticket, zielId: string, gesehen = new Set<string>()): boolean {
  if (von.id === zielId) return true;
  if (gesehen.has(von.id)) return false;
  gesehen.add(von.id);
  return von.haengtAbVon.some((id) => haengtIndirektAb(z, ticketVon(z, id), zielId, gesehen));
}

// Ein offener Notfall oder Mangel der Wohnung hält deren Freigabe auf, egal ob er vor oder nach dem Check-out gemeldet wurde.
function haltFreigabeAuf(z: Zustand, u: Umgebung, t: Ticket): void {
  if (erledigt(t) || (t.art !== 'gast' && t.art !== 'notfall') || t.umfang.art === 'buchung') return;
  for (const f of z.tickets) {
    if (erledigt(f) || f.art !== 'freigabe' || !t.umfang.wohnungIds.includes(f.umfang.wohnungIds[0])) continue;
    if (!haengtIndirektAb(z, t, f.id)) haengeAb(z, u, f.id, t.id); // hängt der Mangel von Hand schon an der Freigabe, bleibt das so (kein Kreis)
  }
}

// Ticket "id" kann erst weitergehen, wenn "vonId" erledigt ist.
export function haengeAb(z: Zustand, u: Umgebung, id: string, vonId: string): void {
  const t = ticketVon(z, id);
  const von = ticketVon(z, vonId);
  if (erledigt(t)) throw new Regelverstoss(`Ticket ${id} ist schon erledigt`);
  if (t.art === 'notfall') throw new Regelverstoss('Ein Notfall wartet auf nichts.');
  if (haengtIndirektAb(z, von, id)) throw new Regelverstoss(`Abhängigkeit im Kreis: ${id} und ${vonId}`);
  if (t.haengtAbVon.includes(vonId)) return;
  t.haengtAbVon.push(vonId);
  if (!erledigt(von) && t.status !== 'blockiert') setze(z, u, t, 'blockiert', 'System', `automatisch: wartet auf ${vonId} (${von.titel})`);
}

export function uebernehmen(z: Zustand, u: Umgebung, id: string, person: string): Ticket {
  const t = ticketVon(z, id);
  const name = mensch(person);
  if (t.status === 'in_arbeit' && t.bearbeiter === name) return t;
  if (t.status === 'in_arbeit') {
    notiere(u, t, name, `übernimmt von ${t.bearbeiter}`);
  } else setze(z, u, t, 'in_arbeit', name, 'übernimmt');
  t.bearbeiter = name;
  return t;
}

export function zurueckgeben(z: Zustand, u: Umgebung, id: string, person: string): Ticket {
  const t = ticketVon(z, id);
  const name = mensch(person);
  if (t.status !== 'in_arbeit') throw new Regelverstoss(`Ticket ${id} ist nicht in Arbeit`);
  // Wer es jemandem abnehmen will, übernimmt es erst. So steht im Verlauf, wer es wem weggenommen hat.
  if (t.bearbeiter !== name) throw new Regelverstoss(`Ticket ${id} bearbeitet gerade ${t.bearbeiter}. Erst übernehmen, dann zurückgeben.`);
  setze(z, u, t, 'offen', name, 'zurück ans Team gegeben');
  return t;
}

export function schliesse(z: Zustand, u: Umgebung, id: string, wer: string, text: string): Ticket {
  const t = ticketVon(z, id);
  if (t.status === 'blockiert') throw new Regelverstoss(`Ticket ${id} wartet noch auf ${offeneVorgaenger(z, t).map((v) => v.id).join(', ')}`);
  setze(z, u, t, 'geloest', wer, text);
  return t;
}

export function macheHinfaellig(z: Zustand, u: Umgebung, id: string, wer: string, grund: string): Ticket {
  const t = ticketVon(z, id);
  setze(z, u, t, 'hinfaellig', wer, grund);
  return t;
}

export function oeffneWieder(z: Zustand, u: Umgebung, id: string, wer: string, grund: string): Ticket {
  const t = ticketVon(z, id);
  if (t.status !== 'geloest') return t;
  if (t.art === 'notfall') throw new Regelverstoss('Ein erledigter Notfall bleibt erledigt. Ein neuer Notfall ist ein neues Ticket.');
  // Der Gast ist inzwischen weg: Das Ticket gehört jetzt zur Wohnung, wie nach jedem Check-out.
  if (t.umfang.art === 'buchung' && buchungVon(z, t.umfang.buchungId!).ausgecheckt) t.umfang = { art: 'wohnung', wohnungIds: [...t.umfang.wohnungIds] };
  const wartet = offeneVorgaenger(z, t);
  setze(z, u, t, wartet.length ? 'blockiert' : 'offen', wer, wartet.length ? `${grund}. Wartet auf ${wartet.map((v) => v.id).join(', ')}` : grund);
  t.loesung = undefined;
  // Eine wieder offene Freigabe wartet wie beim Check-out auf jeden offenen Mangel ihrer Wohnung.
  for (const m of t.art === 'freigabe' ? [...z.tickets] : [t]) haltFreigabeAuf(z, u, m);
  return t;
}

// Zuständigkeit wechselt. Gibt das alte Team zurück, damit die Lernlogik merkt, wenn ein Mensch den Agenten korrigiert.
export function wechsleTeam(z: Zustand, u: Umgebung, id: string, team: Team, wer: string): Team {
  const t = ticketVon(z, id);
  if (t.art === 'notfall' && !erledigt(t)) throw new Regelverstoss('Ein offener Notfall bleibt beim Notdienst.');
  if (!Object.hasOwn(TEAMS, team)) throw new Regelverstoss(`Team ${team} gibt es nicht`);
  if (erledigt(t)) throw new Regelverstoss(`Ticket ${id} ist schon erledigt`);
  const vorher = t.team;
  if (vorher === team) return vorher;
  t.team = team;
  t.bearbeiter = undefined;
  if (t.status === 'in_arbeit') setze(z, u, t, 'offen', wer, `zuständig jetzt ${TEAMS[team]} statt ${TEAMS[vorher]}`);
  else notiere(u, t, wer, `zuständig jetzt ${TEAMS[team]} statt ${TEAMS[vorher]}`);
  return vorher;
}

export function erhoehe(u: Umgebung, t: Ticket, auf: Dringlichkeit | '+1', wer: string, grund: string): boolean {
  if (t.dringlichkeit === 'kritisch') return false; // höher geht es nicht, und herunterstufen darf hier nichts
  const jetzt = STUFEN.indexOf(t.dringlichkeit);
  const ziel = auf === '+1' ? Math.min(jetzt + 1, 2) : Math.max(jetzt, STUFEN.indexOf(auf));
  if (ziel === jetzt) return false;
  t.dringlichkeit = STUFEN[ziel];
  notiere(u, t, wer, `Dringlichkeit jetzt ${t.dringlichkeit}. ${grund}`);
  return true;
}

export const notiz = notiere;

export function gastNotiz(u: Umgebung, t: Ticket, text: string): void {
  notiere(u, t, 'Gast', `schreibt: „${text}“`, false);
}

// Betrifft das ganze Haus (WLAN, Heizung, Warmwasser)? Dann werden Meldungen aus mehreren Wohnungen ein Ticket.
const HAUSWEIT = new Set(['router', 'heizung', 'therme']);
export const signatur = (m: Merkmale): string => `${m.klasse}|${m.geraet ?? ''}|${m.fehlercode ?? ''}`;

// Das offene Ticket dieser Buchung, zu dem eine Meldung gehört: gleiches Gerät samt Fehlercode, sonst gleiche Klasse und gleiches Gerät.
// Ist die Meldung nicht einzuordnen, gilt sie dem zuletzt angelegten Ticket. Gesucht wird in allen offenen Tickets, nicht nur im letzten.
export function findeTicketDerBuchung(z: Zustand, buchungId: string, m: Merkmale): Ticket | undefined {
  const eigene = z.tickets.filter((t) => !erledigt(t) && t.art !== 'notfall' && t.fallIds.some((f) => z.faelle.find((x) => x.id === f)?.buchungId === buchungId));
  if (m.klasse === 'unbekannt') return eigene.at(-1);
  return eigene.find((t) => t.merkmale && signatur(t.merkmale) === signatur(m)) ?? eigene.findLast((t) => t.merkmale?.klasse === m.klasse && (!m.geraet || t.merkmale.geraet === m.geraet));
}

// Ist das Problem schon bekannt? Entweder als offener Mangel dieser Wohnung (der Vorgänger hat es gemeldet)
// oder, bei Geräten fürs ganze Haus, als Ticket einer anderen Wohnung im selben Haus.
export function findeBekanntesTicket(z: Zustand, wohnung: Wohnung, m: Merkmale): Ticket | undefined {
  if (!m.geraet) return undefined;
  return z.tickets.find(
    (t) =>
      !erledigt(t) &&
      t.art === 'gast' &&
      t.merkmale?.klasse === m.klasse &&
      t.merkmale?.geraet === m.geraet &&
      (t.umfang.wohnungIds.includes(wohnung.id) ? t.umfang.art !== 'buchung' : HAUSWEIT.has(m.geraet!) && t.umfang.wohnungIds.every((id) => wohnungVon(z, id).haus === wohnung.haus)),
  );
}

// Ein weiterer Gast meldet, was im Ticket schon steht: Sein Fall kommt dazu, sonst ändert sich nichts.
export function haengeFallAn(u: Umgebung, t: Ticket, fallId: string, text: string): void {
  if (!t.fallIds.includes(fallId)) t.fallIds.push(fallId);
  notiere(u, t, 'System', text);
}

// Zweite Meldung aus demselben Haus: aus dem Ticket einer Buchung wird ein Ticket für mehrere Wohnungen.
export function weiteAus(z: Zustand, u: Umgebung, t: Ticket, wohnung: Wohnung, fallId: string): void {
  t.umfang = { art: 'mehrere', wohnungIds: [...t.umfang.wohnungIds, wohnung.id] };
  t.fallIds.push(fallId);
  const doppelpunkt = t.titel.lastIndexOf(': '); // Titel endet auf die erste Wohnung, jetzt geht es ums Haus
  t.titel = `${doppelpunkt < 0 ? t.titel : t.titel.slice(0, doppelpunkt)}: ${wohnung.haus}, ${t.umfang.wohnungIds.length} Wohnungen`;
  notiere(u, t, 'System', `automatisch: gleiche Meldung aus ${wohnung.name}. Umfang jetzt ${t.umfang.wohnungIds.length} Wohnungen im Haus ${wohnung.haus}`);
  erhoehe(u, t, 'hoch', 'System', 'Mehrere Wohnungen betroffen.');
  haltFreigabeAuf(z, u, t);
}

// Diese Probleme bleiben an der Wohnung hängen, auch wenn der Gast weg ist.
const BLEIBT_AN_WOHNUNG = new Set(['geraet', 'wlan', 'zugang', 'unbekannt']);

export function checkout(z: Zustand, u: Umgebung, buchungId: string): Ticket[] {
  const buchung = buchungVon(z, buchungId);
  if (buchung.ausgecheckt) return [];
  buchung.ausgecheckt = true;
  const wohnung = wohnungVon(z, buchung.wohnungId);
  const naechste = naechsteBuchung(z, buchung);
  const bald = naechste && new Date(naechste.von).getTime() - u.jetzt().getTime() < 24 * 3600 * 1000;
  const geaendert: Ticket[] = [];

  for (const t of z.tickets) {
    if (erledigt(t) || t.umfang.art !== 'buchung' || t.umfang.buchungId !== buchungId) continue;
    if (BLEIBT_AN_WOHNUNG.has(t.merkmale?.klasse ?? 'unbekannt')) {
      t.umfang = { art: 'wohnung', wohnungIds: [wohnung.id] };
      t.faelligBis = naechste?.von;
      notiere(u, t, 'System', `automatisch: ${buchung.gast} ist ausgecheckt. Ticket gehört jetzt zur Wohnung${naechste ? `, fällig vor dem nächsten Check-in am ${tag(naechste.von)} ${uhr(naechste.von)}` : ''}`);
      if (bald) erhoehe(u, t, 'hoch', 'System', 'Nächster Gast kommt in weniger als 24 Stunden.');
    } else {
      setze(z, u, t, 'hinfaellig', 'System', `automatisch: ${buchung.gast} ist ausgecheckt, das Anliegen hat sich erledigt`);
    }
    geaendert.push(t);
  }

  // Wechsel vorbereiten: Reinigung, danach Freigabe. Die Freigabe wartet auf Reinigung und alle offenen Mängel.
  const umfang: Umfang = { art: 'wohnung', wohnungIds: [wohnung.id] };
  const offenIn = (art: Ticket['art']) => z.tickets.find((t) => !erledigt(t) && t.art === art && t.umfang.art === 'wohnung' && t.umfang.wohnungIds[0] === wohnung.id);
  const reinigung = offenIn('reinigung') ?? neuesTicket(z, u, { titel: `Endreinigung ${wohnung.name}`, art: 'reinigung', team: 'reinigung', umfang, faelligBis: naechste?.von, grund: `${buchung.gast} ist ausgecheckt.` });
  const freigabe = offenIn('freigabe') ?? neuesTicket(z, u, { titel: `Freigabe für den nächsten Gast: ${wohnung.name}`, art: 'freigabe', team: 'vor_ort', umfang, faelligBis: naechste?.von, grund: 'Erst nach Reinigung und offenen Mängeln.' });
  if (!haengtIndirektAb(z, reinigung, freigabe.id)) haengeAb(z, u, freigabe.id, reinigung.id);
  // Auch ein offener Notfall und ein Haus-Ticket, das diese Wohnung betrifft, halten die Freigabe auf.
  for (const t of [...z.tickets]) haltFreigabeAuf(z, u, t);
  return [...geaendert, reinigung, freigabe];
}

export function reinigungFertig(z: Zustand, u: Umgebung, wohnungId: string): Ticket | undefined {
  const t = z.tickets.find((x) => !erledigt(x) && x.art === 'reinigung' && x.umfang.wohnungIds.includes(wohnungId));
  if (!t || t.status === 'blockiert') return undefined;
  setze(z, u, t, 'geloest', 'System', 'automatisch: Reinigung meldet fertig');
  return t;
}

// Was der Gast sieht: nur seine eigenen Anliegen, ein Satz zum Stand. Keine Namen, keine internen Notizen, keine anderen Wohnungen.
type GastSicht = { id: string; titel: string; stand: string; erledigt: boolean; stufe: 0 | 1 | 2; stufen: { name: string; um?: string }[] };
export function gastSicht(z: Zustand, buchungId: string): GastSicht[] {
  const STAND: Record<TicketStatus, string> = {
    offen: 'Gemeldet. Unser Team hat es auf dem Tisch.',
    in_arbeit: 'In Arbeit. Jemand kümmert sich gerade darum.',
    blockiert: 'In Arbeit. Bei uns läuft noch ein Schritt davor.',
    geloest: 'Erledigt.',
    hinfaellig: 'Erledigt.',
  };
  return z.tickets
    .filter((t) => t.fallIds.some((f) => z.faelle.find((x) => x.id === f)?.buchungId === buchungId))
    .map((t) => {
      // Ticket gelöst, aber der Gast hat noch nicht gesagt, ob es geholfen hat: für ihn ist es noch nicht erledigt
      const fragtNach = t.fallIds.some((f) => z.faelle.some((x) => x.id === f && x.buchungId === buchungId && x.status === 'wartet_auf_rueckmeldung'));
      const fertig = erledigt(t) && !fragtNach;
      // Drei Stufen, mehr sieht der Gast nicht: gemeldet, in Arbeit, erledigt. Die Zeiten kommen aus dem Verlauf, ohne dessen Text.
      const stufe = fertig ? 2 : t.status === 'offen' ? 0 : 1;
      // Eine Stufe, die (wieder) nicht erreicht ist, trägt keine Uhrzeit.
      const begonnen = stufe === 0 ? undefined : (t.verlauf.find((e) => e.text === 'übernimmt')?.um ?? t.verlauf[1]?.um ?? t.erstelltUm);
      return {
        stufe,
        stufen: [{ name: 'Gemeldet', um: t.erstelltUm }, { name: 'In Arbeit', um: begonnen }, { name: 'Erledigt', um: fertig ? (t.geloestUm ?? t.verlauf.at(-1)?.um) : undefined }],
        id: t.id,
        titel: t.art === 'notfall' ? 'Notfall gemeldet' : t.merkmale ? beschreibe({ ...t.merkmale, marke: undefined }) : 'Dein Anliegen',
        stand: fragtNach ? 'Lösung ist da. Hat es geholfen?' : t.art === 'notfall' && !erledigt(t) ? (t.status === 'in_arbeit' ? 'Der Notdienst hat übernommen und kümmert sich.' : 'Unser Notdienst ist informiert und meldet sich.') : STAND[t.status] + (t.umfang.art === 'mehrere' && !erledigt(t) ? ' Es betrifft mehrere Wohnungen im Haus.' : '') + (t.dringlichkeit === 'dringend' && !erledigt(t) ? ' Als dringend markiert.' : ''),
        erledigt: fertig,
      };
    });
}
