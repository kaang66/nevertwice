// Weiterleiten an Maintenance: Der Agent wählt das Gewerk und schreibt eine Übergabe mit dem, was das Gewerk braucht.
// Gastdaten (Name, Telefon, E-Mail, Chat-Wortlaut) bleiben im Ticket, die Übergabe nennt nur, was zurückgehalten wurde.
// Weiterleiten ist ein Eintrag im Ticket und eine Zuweisung an das Team des Gewerks, kein Versand nach außen.
import { beschreibe } from './erkennung.ts';
import { mensch, stempel, ticketVon, wohnungVon } from './hilfen.ts';
import { neutralisiere } from './lernen.ts';
import { erledigt, TEAMS, wechsleTeam } from './tickets.ts';
import { Regelverstoss } from './typen.ts';
import type { Team, Ticket, Umgebung, Zustand } from './typen.ts';

// Wartungs-Gewerke. Jedes gehört zu einem der vorhandenen Teams. Reihenfolge = Vorrang beim Erkennen.
export const GEWERKE = {
  heizung: { de: 'Heizung', en: 'Heating', team: 'technik', woerter: /(heizung|heizkörper|therme|warmwasser|kein warmes|eiskalt|boiler|radiator|heating|hot water)/ },
  sanitaer: { de: 'Sanitär', en: 'Plumbing', team: 'technik', woerter: /(abfluss|verstopf|toilette|\bwc\b|klo|dusche|wasserhahn|undicht|tropft|leck|rohr|spülkasten|drain|clog|toilet|shower|faucet|\btap\b|leak|pipe)/ },
  elektro: { de: 'Elektro', en: 'Electrical', team: 'technik', woerter: /(sicherung|steckdose|kein strom|stromausfall|lampe|licht|kurzschluss|fuse|socket|outlet|no power|power cut|light|lamp)/ },
  geraete: { de: 'Geräte', en: 'Appliances', team: 'technik', woerter: /(spülmaschine|waschmaschine|trockner|kaffeemaschine|herd|ofen|kühlschrank|dishwasher|washer|dryer|fridge|oven|stove)/ },
  netz: { de: 'WLAN und Netz', en: 'Wi-Fi and network', team: 'technik', woerter: /(wlan|wifi|wi-fi|internet|router)/ },
  zugang: { de: 'Schlüssel und Zugang', en: 'Keys and access', team: 'vor_ort', woerter: /(schlüssel|schloss|tür|keybox|schlüsselbox|türcode|zugangscode|\bkey\b|keys|lock|door|access code)/ },
  reinigung: { de: 'Reinigung', en: 'Cleaning', team: 'reinigung', woerter: /(schmutz|dreckig|sauber|putz|handtuch|handtücher|bettwäsche|müll|flecken|dirty|clean|towel|sheets|trash|stain)/ },
} as const satisfies Record<string, { de: string; en: string; team: Team; woerter: RegExp }>;
export type Gewerk = keyof typeof GEWERKE;

// Fällt kein Wort, entscheidet die erkannte Klasse.
const NACH_KLASSE: Record<string, Gewerk> = { geraet: 'geraete', wlan: 'netz', zugang: 'zugang', sauberkeit: 'reinigung', ausstattung: 'reinigung' };

export function waehleGewerk(text: string, klasse = '', geraet = ''): { gewerk: Gewerk; erkanntAn: string } {
  const n = `${text} ${geraet}`.toLowerCase();
  for (const [k, g] of Object.entries(GEWERKE) as [Gewerk, (typeof GEWERKE)[Gewerk]][]) {
    const m = g.woerter.exec(n);
    if (m) return { gewerk: k, erkanntAn: m[0].trim() };
  }
  return { gewerk: NACH_KLASSE[klasse] ?? 'geraete', erkanntAn: klasse || 'unbekannt' };
}

// Telefon, E-Mail und Namen raus, dann gekürzt: Das Gewerk braucht das Problem, nicht den Chat.
export function ohneGastdaten(text: string, gast: string): string {
  // E-Mail und Telefon zuerst, sonst macht der Name aus lena@example.com "[Gast]@example.com"
  const t = neutralisiere(text.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[E-Mail]').replace(/\+?\d[\d\s/()-]{6,}\d/g, '[Telefon]'), gast)
    .replaceAll('{gast}', '[Gast]')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > 140 ? t.slice(0, 138).trimEnd() + '…' : t;
}

// Raum aus Gerät oder Falltext, gleiche Raumschlüssel wie im Grundriss. shortcut: feste Wortliste wie in web/team-grundriss.js.
const RAEUME: [string, RegExp][] = [
  ['bad', /(bad|dusche|wc|toilett|klo|handt|bath|shower|towel|therme|boiler)/i], ['kueche', /(küche|kueche|spüle|herd|ofen|spülmaschine|kühlschrank|kitchen|sink|stove|oven|dishwasher|fridge)/i],
  ['schlafen', /(schlafzimmer|bett|bedroom|\bbed\b)/i], ['balkon', /(balkon|balcony)/i], ['terrasse', /(terrasse|terrace)/i],
  ['flur', /(flur|eingang|wohnungstür|tür|schlüssel|hallway|entrance|door|key)/i], ['wohnen', /(wohnzimmer|sofa|couch|fernseh|router|wlan|living|\btv\b|wifi)/i],
];

const ZURUECK = { name: 'Name des Gasts', kontakt: 'Telefon und E-Mail', chat: 'Wortlaut des Chats' };

export type Uebergabe = {
  gewerk: Gewerk; name: { de: string; en: string }; team: Team; teamName: string; erkanntAn: string;
  wohnung: string; adresse: string; raum?: string; geraet?: string;
  problem: string; meldung: string; versucht: { regelId: string; ausgang: string }[]; grund?: string; regel?: { id: string; text: string };
  zurueckgehalten: ('name' | 'kontakt' | 'chat')[];
};

export function uebergabe(z: Zustand, t: Ticket): Uebergabe {
  const f = z.faelle.find((x) => x.id === t.fallIds[0]);
  const w = wohnungVon(z, t.umfang.wohnungIds[0]);
  const gast = f ? (z.buchungen.find((b) => b.id === f.buchungId)?.gast ?? '') : '';
  const m = f?.merkmale ?? t.merkmale;
  const roh = f?.text ?? t.titel;
  const { gewerk, erkanntAn } = waehleGewerk(`${t.titel} ${roh}`, m?.klasse, m?.geraet);
  const g = GEWERKE[gewerk];
  const geraet = m?.geraet ? w.geraete.find((x) => x.art === m.geraet) : undefined;
  const raum = RAEUME.find(([, re]) => re.test(`${m?.geraet ?? ''} ${roh}`))?.[0];
  // Was schon versucht wurde: angewendete Regeln mit Ausgang, dazu der Grund, warum es beim Menschen liegt.
  const versucht = (f?.anwendungen ?? []).map((a) => ({ regelId: a.regelId, ausgang: a.ausgang }));
  const rid = f?.anwendungen.at(-1)?.regelId ?? t.vonRegel?.regelId ?? t.vorschlagRegelIds[0];
  const r = rid ? z.regeln.find((x) => x.id === rid) : undefined;
  return {
    gewerk, name: { de: g.de, en: g.en }, team: g.team, teamName: TEAMS[g.team], erkanntAn,
    wohnung: w.name, adresse: [w.haus, w.ort].filter(Boolean).join(', '), raum,
    geraet: m?.geraet ? [m.geraet, geraet?.marke, geraet?.modell].filter(Boolean).join(' ') : undefined,
    problem: m ? beschreibe(m) : t.titel,
    meldung: ohneGastdaten(roh, gast),
    versucht, grund: t.grund,
    regel: r && { id: r.id, text: r.schritte.map((s) => (s.art === 'anleitung' ? s.text : s.art === 'ticket' ? s.titel : `${s.geraet} ${s.aktion}`)).join(' ') || r.gastText },
    zurueckgehalten: [...(gast ? ['name' as const] : []), 'kontakt', ...(f ? ['chat' as const] : [])],
  };
}

// Ein Mensch hat die Übergabe gesehen und bestätigt: Eintrag im Verlauf, Ticket geht an das Team des Gewerks.
export function leiteWeiter(z: Zustand, u: Umgebung, id: string, person: string): Ticket {
  const t = ticketVon(z, id);
  const wer = mensch(person);
  if (erledigt(t)) throw new Regelverstoss(`Ticket ${id} ist schon erledigt`);
  if (t.art === 'notfall') throw new Regelverstoss('Ein offener Notfall bleibt beim Notdienst.');
  const ue = uebergabe(z, t);
  if (t.team !== ue.team) wechsleTeam(z, u, id, ue.team, wer);
  t.wartung = { ...ue, von: wer, um: stempel(u) };
  t.verlauf.push({ um: stempel(u), wer, intern: true, text: `an Maintenance weitergeleitet, Gewerk ${ue.name.de} (${ue.teamName}). Übergabe: ${ue.wohnung}${ue.raum ? `, ${ue.raum}` : ''}: ${ue.problem}. Zurückgehalten: ${ue.zurueckgehalten.map((x) => ZURUECK[x]).join(', ')}` });
  return t;
}
