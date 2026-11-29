// Team-Terminal: Ein Mitarbeiter schreibt dem Agenten in normaler Sprache.
// Eine Anweisung ("Bei WLAN-Problemen in Haus KA12 immer zuerst Router neu starten") wird ein Regel-VORSCHLAG,
// nie direkt eine Regel: gleiche Prüfung, gleiche Bestätigung wie beim Lernen aus einem Ticket.
// Eine Frage ("Warum hast du in Wohnung 7 so entschieden?") wird aus dem Protokoll beantwortet, nicht aus dem Gedächtnis eines Sprachmodells.
import { TEAM_FUER } from './ablauf.ts';
import { beschreibe, ergaenze, erkenneLexikon, nenne, norm, saeubere } from './erkennung.ts';
import { mensch, stempel, tag, uhr } from './hilfen.ts';
import { kennzahl } from './kennzahl.ts';
import { leseEntwurf, rueckblick, schlageAnweisungVor } from './lernen.ts';
import { erledigt, TEAMS } from './tickets.ts';
import { Regelverstoss } from './typen.ts';
import type { Bedingung, Entwurf, Fall, Regel, Schritt, Team, TerminalEintrag, Umgebung, Wohnung, Zustand } from './typen.ts';

const maske = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wort = (n: string, x: string) => new RegExp(`(?<![a-z0-9-])${maske(x)}(?![a-z0-9-])`).test(n);
const satz = (t: string) => {
  const s = t.trim().replace(/\s+/g, ' ');
  return s ? s[0].toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? '' : '.') : '';
};
const prozent = (v: number) => `${Math.round(v * 100)} %`;

// Wohnung oder Haus im Satz: Id ("ka12-3"), Kürzel aus der Id ("ka12"), Name oder "Wohnung 7", wenn das eindeutig ist.
// Ein Kürzel, das mehrere Häuser trifft ("lindenhof": Vorder- und Hinterhaus), ist kein Ort; mehrdeutig nennt die Häuser.
export function findeOrt(z: Zustand, n: string): { wohnung?: Wohnung; haus?: string; mehrdeutig?: string[] } {
  for (const w of z.wohnungen) if ((w.id.length >= 3 && wort(n, w.id)) || wort(n, norm(w.name))) return { wohnung: w };
  const kurz = (w: Wohnung) => w.id.split('-')[0];
  // Der volle Hausname geht vor dem Kürzel, sonst trifft "Lindenhof Hinterhaus" über "lindenhof" das Vorderhaus.
  const kuerzel = [...new Set(z.wohnungen.filter((w) => kurz(w).length >= 3 && kurz(w) !== w.id && wort(n, kurz(w))).map((w) => w.haus))];
  const haus = z.wohnungen.find((w) => wort(n, norm(w.haus)))?.haus ?? (kuerzel.length === 1 ? kuerzel[0] : undefined);
  const nr = /\bwohnung (\d+)\b/.exec(n);
  if (!haus && kuerzel.length > 1) return { mehrdeutig: kuerzel };
  if (!nr) return haus ? { haus } : {};
  // "Wohnung 7 der Kastanienallee 12": die Wohnung in diesem Haus. Gibt es sie nicht oder nicht eindeutig, lieber kein Ort als das ganze Haus.
  const passend = z.wohnungen.filter((w) => (!haus || w.haus === haus) && new RegExp(`\\bwohnung ${nr[1]}\\b`).test(norm(w.name)));
  return passend.length === 1 ? { wohnung: passend[0] } : {};
}

// Im Satz steht ein Ort (Haus, Wohnung, Straße mit Nummer), aber findeOrt kennt ihn nicht.
const ORTSWORT = /\b(haus|wohnung|apartment) \S*\d|\b[a-z-]+(strasse|str|allee|weg|platz|damm|gasse|ufer|ring|chaussee) \d/;
// "nicht ... neu starten" im selben Satzteil ist ein Verbot. "Wenn das WLAN nicht geht, Router neu starten" ist keins:
// Die Verneinung gehört dort zum Auslöser (Zustandsverb, Komma oder Trennwort dazwischen).
const VERBOT = /\b(nie|niemals|nicht|kein\w*|ohne)\b(?! (mehr )?(geht|gehen|funktioniert|funktionieren|läuft|verbunden|erreichbar|stabil|da|an|reagiert)\b)(?:(?!\b(immer|stets|zuerst|erst|dann|bitte|sofort)\b)[^,:;.])*\b(neu ?start\w*|neu (zu )?starten|restart|reboot|(an|ein|aus)(schalten|machen))/;

// Was das Terminal nicht als Regel annimmt, obwohl ein Gerät und eine Handlung erkennbar wären. Lieber nachfragen als falsch vorschlagen.
function lehntAb(z: Zustand, text: string): string[] | undefined {
  const n = norm(text);
  if (erkenneLexikon(text).notfall || /\bnot(dienst|fall|ruf)/.test(n)) {
    return ['Das ist ein Notfall-Thema. Notfallregeln stehen fest im Code und lassen sich weder per Anweisung noch von Hand ändern.', 'Sie haben immer Vorrang vor allem, was der Agent gelernt hat.'];
  }
  if (VERBOT.test(text.toLowerCase())) return ['Das lese ich als Verbot. Eine Regel sagt, was der Agent tun soll, nicht was er lassen soll.', 'Soll er etwas nicht mehr tun: die Regel im Playbook ändern oder stilllegen, oder schreib, was stattdessen passieren soll.'];
  const ort = findeOrt(z, n);
  if (ort.mehrdeutig) return [`Damit können mehrere Häuser gemeint sein: ${ort.mehrdeutig.join(', ')}.`, 'Schreib bitte, welches Haus oder welche Wohnung gemeint ist.'];
  if (!ort.wohnung && !ort.haus && ORTSWORT.test(n)) {
    return ['Den Ort in deiner Anweisung kenne ich nicht. Ohne ihn würde die Regel überall gelten, deshalb lege ich nichts an.', `Ich kenne: ${z.wohnungen.map((w) => w.name).join('; ')}.`];
  }
  return undefined;
}

// ---------- Anweisung -> Entwurf ----------

const TRENNER = /:\s+|\s+(?:immer|stets|grundsätzlich|künftig|ab jetzt|ab sofort|in zukunft)\s+|\s+(?:zuerst|erst|dann|bitte)\s+|,\s+/i;
const VORNEWEG = /^(?:immer|stets|zuerst|erst|bitte|dann|künftig|ab jetzt|ab sofort|der agent soll|du sollst|soll der agent)\s+/i;
const TEAMWORT: [RegExp, Team][] = [
  [/\btechnik|\btechniker|\bhaustechnik/, 'technik'],
  [/\breinigung|\bputz|\bhousekeeping/, 'reinigung'],
  [/\bgaesteservice|\bguest service|\bkundenservice|\bsupport\b/, 'gaesteservice'],
  [/\bvor ort\b|\bhausmeister|\bconcierge/, 'vor_ort'],
];
const UEBERGABE = /\b(ticket|einsatz|vorbeikommen|vorbeischicken|hinschicken|schick|schicken|geben|gib|weiterleiten|leite|zuweisen|uebergeben|informieren|bescheid|soll kommen|muss hin|geht an|direkt an|sofort an)\b/;
const ROUTER_NEU = /\b(router|wlan|wifi|fritzbox)\b.*\b(neu ?start\w*|neu (zu )?starten|restart|reboot)|\b(neu ?start\w*|restart|reboot)\b.*\b(router|wlan|wifi|fritzbox)\b/;
const UNKLAR = /\b(problem\w*|stoerung\w*|ausfall|ausfaell\w*|aerger|spinnt|streikt|zickt|haengt)\b/;
const GERAETEKLASSEN = new Set(['geraet', 'wlan', 'zugang']);

type Gelesenes = { entwurf: Entwurf; verstanden: string[] };

// Rein über Wortlisten. Das Ergebnis läuft danach durch leseEntwurf und pruefe wie jeder andere Entwurf.
export function leseAnweisung(z: Zustand, text: string, llm?: Awaited<ReturnType<NonNullable<Umgebung['leseAnweisung']>>>): Gelesenes | undefined {
  // Auslöser und Handlung trennen: "Bei X: Y", "Bei X immer Y", "Wenn X, Y" oder "Y bei X".
  let [wann, was] = [text, text];
  const t = TRENNER.exec(text);
  const hinten = /\s(?:bei|wenn|falls|sobald)\s/i.exec(text);
  if (/^(?:bei|wenn|falls|sobald|für|in)\b/i.test(text) || !hinten) {
    if (t && t.index > 3) [wann, was] = [text.slice(0, t.index), text.slice(t.index + t[0].length)];
  } else [was, wann] = [text.slice(0, hinten.index), text.slice(hinten.index + 1)];
  if (was === text) {
    // Kein Trennwort ("Bei Bosch Spülmaschine E24 das Sieb reinigen"): Der Auslöser endet dort, wo alles Erkannte genannt ist.
    const woerter = text.split(' ');
    const ziel = JSON.stringify(erkenneLexikon(text).merkmale);
    for (let i = 2; i <= woerter.length - 2; i++) {
      if (JSON.stringify(erkenneLexikon(woerter.slice(0, i).join(' ')).merkmale) !== ziel) continue;
      [wann, was] = [woerter.slice(0, i).join(' '), woerter.slice(i).join(' ')];
      break;
    }
  }
  while (VORNEWEG.test(was)) was = was.replace(VORNEWEG, '');

  const n = norm(text);
  const e = erkenneLexikon(wann);
  let m = e.merkmale;
  if (!m.symptome.length && !m.fehlercode && GERAETEKLASSEN.has(m.klasse) && UNKLAR.test(norm(wann))) m = saeubere({ ...m, symptome: ['geht_nicht'] });
  m = ergaenze(m, llm?.merkmale);
  if (m.klasse === 'unbekannt') return undefined;

  const verstanden: string[] = [];
  const bedingungen: Bedingung[] = [];
  if (m.marke && m.geraet) bedingungen.push({ feld: 'marke', wert: m.marke });
  const ort = findeOrt(z, n);
  if (ort.wohnung) bedingungen.push({ feld: 'wohnung', wert: ort.wohnung.id });
  else if (ort.haus) bedingungen.push({ feld: 'haus', wert: ort.haus });
  const ausloeser = saeubere({ klasse: m.klasse, geraet: m.geraet, fehlercode: m.fehlercode, symptome: m.symptome });

  const nw = norm(was);
  let team = TEAMWORT.find(([muster]) => muster.test(nw))?.[1];
  const schritte: Schritt[] = [];
  let gastText = '';
  if (team && UEBERGABE.test(nw)) {
    schritte.push({ art: 'ticket', titel: beschreibe(ausloeser) });
    gastText = `Ich habe unserem Team ${TEAMS[team]} Bescheid gegeben. Den Stand siehst du hier.`;
  } else if (was !== text || ROUTER_NEU.test(nw) || /\b(licht|lampe)\b/.test(nw)) {
    for (const teil of was.split(/\s*;\s*|\.\s+|,?\s+(?:und\s+)?(?:dann|danach|anschließend)\s+/i)) {
      const nt = norm(teil);
      if (!nt) continue;
      if (ROUTER_NEU.test(nt)) schritte.push({ art: 'schalten', geraet: 'router', aktion: 'neustart' });
      else if (/\b(licht|lampe)\b/.test(nt) && /\b(an|ein|aus)(schalten|machen)?\b/.test(nt)) schritte.push({ art: 'schalten', geraet: 'licht', aktion: /\baus(schalten|machen)?\b/.test(nt) ? 'aus' : 'an' });
      else schritte.push({ art: 'anleitung', text: satz(teil) });
    }
    const neustart = schritte.some((s) => s.art === 'schalten' && s.geraet === 'router');
    if (neustart && !schritte.some((s) => s.art === 'anleitung')) schritte.push({ art: 'anleitung', text: 'Warte etwa eine Minute und verbinde dich dann neu mit dem WLAN.' });
    gastText = neustart ? 'Ich habe den Router gerade für dich neu gestartet.' : 'Dafür haben wir eine Lösung, die meistens hilft:';
  }
  // Die Wortlisten haben keinen Schritt gefunden: Das Sprachmodell darf die Lücke füllen. Geprüft und bestätigt wird trotzdem.
  if (!schritte.length && Array.isArray(llm?.schritte)) {
    for (const s of llm.schritte) if (typeof s === 'string' && s.trim()) schritte.push({ art: 'anleitung', text: satz(s) });
    gastText = typeof llm.gastText === 'string' && llm.gastText.trim() ? llm.gastText.trim() : 'Dafür haben wir eine Lösung, die meistens hilft:';
  }
  if (!schritte.length) return undefined;
  team ??= typeof llm?.team === 'string' && Object.hasOwn(TEAMS, llm.team) && llm.team !== 'notdienst' ? (llm.team as Team) : TEAM_FUER[m.klasse];

  const entwurf = leseEntwurf({ ausloeser, bedingungen, schritte, team, eskalation: { dringlichkeit: /\b(dringend|eilig|eilt)\b/.test(n) ? 'dringend' : 'normal' }, gastText, umfang: 'buchung' });
  verstanden.push(`Auslöser: ${beschreibe(entwurf.ausloeser, m.geraet ? m.marke : undefined)}`);
  const nur = entwurf.bedingungen.filter((b) => b.feld !== 'marke').map((b) => (b.feld === 'wohnung' ? `nur ${z.wohnungen.find((w) => w.id === b.wert)?.name ?? b.wert}` : `nur Haus ${b.wert}`));
  verstanden.push(`Gilt: ${nur.length ? nur.join(', ') : 'überall'}`);
  entwurf.schritte.forEach((s, i) => verstanden.push(`Schritt ${i + 1}: ${s.art === 'anleitung' ? s.text : s.art === 'schalten' ? `Agent schaltet selbst: ${s.geraet === 'licht' ? 'Licht' : 'Router'} ${s.aktion === 'neustart' ? 'neu starten' : s.aktion}` : `Ticket an ${TEAMS[entwurf.team]}`}`));
  verstanden.push(`Zuständig, wenn ein Mensch gebraucht wird: ${TEAMS[entwurf.team]}${entwurf.eskalation.dringlichkeit === 'normal' ? '' : `, Dringlichkeit ${entwurf.eskalation.dringlichkeit}`}`);
  return { entwurf, verstanden };
}

// ---------- Fragen ans Protokoll ----------

const ART: Record<string, string> = { anwenden: 'Regel angewendet', nachfragen: 'nachgefragt', unbekannt: 'keine Regel', unsicher: 'unsicher', konflikt: 'Konflikt', in_pruefung: 'Regel in Prüfung', notfall: 'Notfall', rueckmeldung: 'Rückmeldung', ueberstimmt: 'überstimmt', abgebrochen: 'abgebrochen' };
type Antwort = Pick<TerminalEintrag, 'art' | 'zeilen' | 'bezug'>;

function erklaereFall(z: Zustand, f: Fall): Antwort {
  const w = z.wohnungen.find((x) => x.id === f.wohnungId);
  const gast = z.buchungen.find((b) => b.id === f.buchungId)?.gast.split(' ')[0] ?? 'Gast';
  const zeilen = [`${f.id}, ${w?.name ?? f.wohnungId}, ${gast}, ${tag(f.eroeffnetUm)} ${uhr(f.eroeffnetUm)}: „${f.text}“`, `Erkannt: ${beschreibe(f.merkmale)}${f.quelle === 'foto' ? ' (vom Foto abgelesen)' : f.quelle === 'lexikon+gemini' ? ' (Wortlisten, Lücken von Gemini gefüllt)' : ' (Wortlisten)'}`];
  if (!f.protokoll.length) zeilen.push('Zu diesem Fall gibt es kein Protokoll: Er stammt aus der Vorgeschichte vor dem Start.');
  for (const p of f.protokoll) {
    zeilen.push(`${uhr(p.um)}  ${ART[p.art] ?? p.art}`);
    for (const b of p.begruendung) zeilen.push(`       ${b}`);
  }
  for (const a of f.anwendungen) zeilen.push(`Regel ${a.regelId} v${a.version}: Ausgang „${a.ausgang.replace('_', ' ')}“${a.freigabeVon ? `, freigegeben von ${a.freigabeVon}` : ''}`);
  const t = f.ticketId ? z.tickets.find((x) => x.id === f.ticketId) : undefined;
  if (t) zeilen.push(`Ticket ${t.id} bei ${TEAMS[t.team]}: ${t.status.replace('_', ' ')}${t.loesung ? `, gelöst von ${t.loesung.von}` : ''}${t.grund ? `. Grund: ${t.grund}` : ''}`);
  zeilen.push(f.ergebnis === 'ohne_mensch' ? 'Ergebnis: ohne Menschen gelöst.' : f.ergebnis === 'mit_mensch' ? 'Ergebnis: mit einem Menschen gelöst.' : f.ergebnis === 'notfall' ? 'Ergebnis: Notfall, feste Regel.' : f.status === 'geschlossen' ? 'Ergebnis: ohne Wertung beendet.' : `Stand: ${f.status.replaceAll('_', ' ')}.`);
  return { art: 'antwort', zeilen, bezug: [f.id, ...(t ? [t.id] : []), ...new Set(f.anwendungen.map((a) => a.regelId))] };
}

function erklaereRegel(z: Zustand, r: Regel): Antwort {
  const h = r.herkunft;
  const woher = h.art === 'gelernt' ? `gelernt aus Fall ${h.fallId}, gelöst von ${h.geloestVon}` : h.art === 'anweisung' ? `Anweisung von ${h.geloestVon}` : 'aus dem Start-Playbook';
  return {
    art: 'antwort',
    zeilen: [
      `${r.id} v${r.version}, ${r.status.replace('_', ' ')}, Vertrauen ${prozent(r.vertrauen)} (${r.erfolge} Erfolge, ${r.fehlschlaege} Fehlschläge, ${r.offen} offen)`,
      `Auslöser: ${beschreibe(r.ausloeser, r.bedingungen.find((b) => b.feld === 'marke')?.wert)}`,
      `Herkunft: ${woher}, bestätigt von ${h.bestaetigtVon} am ${tag(h.bestaetigtUm)} ${uhr(h.bestaetigtUm)}`,
      ...r.verlauf.slice(-4).map((v) => `${tag(v.um)} ${uhr(v.um)}  ${v.text}`),
    ],
    bezug: [r.id],
  };
}

function beantworte(z: Zustand, n: string): Antwort {
  if (/^(hilfe|help)\b/.test(n)) {
    return { art: 'antwort', zeilen: ['Anweisung: „Bei WLAN-Problemen in Kanalblick immer zuerst Router neu starten“', 'Anweisung: „Wenn Handtücher fehlen, direkt an die Reinigung geben“', 'Frage: „Warum hast du in Lindenhof Studio 11 so entschieden?“', 'Frage: „Was ist offen?“, „Was sagt R-3?“, „Was war bei F-9?“', 'Aus einer Anweisung wird immer nur ein Vorschlag. Aktiv wird er erst nach Bestätigung.'] };
  }
  const nr = (buchstabe: string) => new RegExp(`\\b${buchstabe}-?(\\d+)\\b`).exec(n)?.[1];
  const regel = nr('r') && z.regeln.find((r) => r.id === `R-${nr('r')}`);
  if (regel) return erklaereRegel(z, regel);
  const fall = nr('f') && z.faelle.find((f) => f.id === `F-${nr('f')}`);
  if (fall) return erklaereFall(z, fall);
  const ticket = nr('t') && z.tickets.find((t) => t.id === `T-${nr('t')}`);
  if (ticket) {
    const f = z.faelle.find((x) => x.id === ticket.fallIds[0]);
    if (f) return erklaereFall(z, f);
    return { art: 'antwort', zeilen: [`${ticket.id}: ${ticket.titel}`, ...ticket.verlauf.slice(-5).map((v) => `${uhr(v.um)}  ${v.wer}: ${v.text}`)], bezug: [ticket.id] };
  }

  // Wohnung oder Gast genannt: der jüngste Fall dort, bevorzugt einer mit Protokoll.
  const ort = findeOrt(z, n);
  if (ort.mehrdeutig) return { art: 'unklar', zeilen: [`Damit können mehrere Häuser gemeint sein: ${ort.mehrdeutig.join(', ')}.`, 'Welches Haus oder welche Wohnung meinst du?'] };
  const buchung = z.buchungen.find((b) => wort(n, norm(b.gast.split(' ')[0])) || n.includes(norm(b.gast)));
  const dort = z.faelle.filter((f) => (ort.wohnung ? f.wohnungId === ort.wohnung.id : ort.haus ? z.wohnungen.find((w) => w.id === f.wohnungId)?.haus === ort.haus : buchung ? f.buchungId === buchung.id : false));
  if (ort.wohnung || ort.haus || buchung) {
    const letzter = [...dort].reverse().find((f) => f.protokoll.length) ?? dort.at(-1);
    if (letzter) return erklaereFall(z, letzter);
    return { art: 'antwort', zeilen: [`Für ${ort.wohnung?.name ?? ort.haus ?? buchung?.gast} gibt es noch keinen Fall.`] };
  }

  if (/\b(offen|offene|offenen|ansteht|liegt an|zu tun)\b/.test(n)) {
    const offen = z.tickets.filter((t) => !erledigt(t));
    const vorschlaege = z.vorschlaege.filter((v) => v.status === 'offen');
    const pruefung = z.regeln.filter((r) => r.status === 'in_pruefung');
    return {
      art: 'antwort',
      zeilen: [
        `${offen.length === 1 ? '1 offenes Ticket' : `${offen.length} offene Tickets`}, ${vorschlaege.length === 1 ? '1 Vorschlag wartet' : `${vorschlaege.length} Vorschläge warten`} auf Bestätigung, ${pruefung.length === 1 ? '1 Regel' : `${pruefung.length} Regeln`} in Prüfung.`,
        ...offen.slice(-8).map((t) => `${t.id}  ${TEAMS[t.team]}, ${t.dringlichkeit}, ${t.status.replace('_', ' ')}: ${t.titel}`),
        ...vorschlaege.map((v) => `${v.id}  Vorschlag: ${beschreibe(v.entwurf.ausloeser)}`),
        ...pruefung.map((r) => `${r.id}  in Prüfung: ${beschreibe(r.ausloeser)}`),
      ],
      bezug: [...offen.map((t) => t.id), ...vorschlaege.map((v) => v.id)],
    };
  }
  if (/\b(kennzahl|anteil|quote|ohne mensch\w*|wie viele?)\b/.test(n)) {
    const k = kennzahl(z);
    return { art: 'antwort', zeilen: [`${k.ohneMensch} von ${k.faelle} abgeschlossenen Fällen kamen ohne Menschen aus: ${k.anteil} %.`, `${k.gelernt} aktive Regeln sind dazugelernt, ${z.regeln.length} stehen insgesamt im Playbook.`] };
  }
  return { art: 'unklar', zeilen: ['Dazu finde ich nichts im Protokoll.', 'Frag mit Wohnung, Gast, Fall (F-9), Ticket (T-41) oder Regel (R-3). „hilfe“ zeigt Beispiele.'] };
}

// ---------- Einstieg ----------

const FRAGE = /^(warum|wieso|weshalb|was|wer|wie|welche\w*|wann|wo|zeig\w*|erklaer\w*|sag mir|hilfe|help)\b/;
const FRAGE_MITTEN = /[,:;] *(warum|wieso|weshalb)\b|[,:;] *(was|wie|wer|wann|wo) (hast|hat|habt|ist|war|waren|wurde|machst|macht|passiert)\b/;

export async function terminal(z: Zustand, u: Umgebung, person: string, roh: string): Promise<TerminalEintrag> {
  const von = mensch(person);
  const text = String(roh ?? '').trim().replace(/\s+/g, ' ').slice(0, 500);
  if (!text) throw new Regelverstoss('Schreib eine Anweisung oder eine Frage.');
  const n = norm(text);
  let antwort: Antwort & { vorschlagId?: string };

  const nein = lehntAb(z, text);
  if (text.includes('?') || FRAGE.test(n) || FRAGE_MITTEN.test(text.toLowerCase())) antwort = beantworte(z, n);
  else if (nein) antwort = { art: 'unklar', zeilen: nein };
  else {
    let gelesen = leseAnweisung(z, text);
    if (!gelesen && u.leseAnweisung) {
      let llm = null;
      try {
        llm = await u.leseAnweisung(text);
      } catch {
        llm = null; // ohne Sprachmodell bleibt es bei den Wortlisten
      }
      if (llm) gelesen = leseAnweisung(z, text, llm);
    }
    if (!gelesen) {
      antwort = { art: 'unklar', zeilen: ['Das habe ich nicht als Regel verstanden.', 'Nenn mir das Gerät oder Problem und was dann passieren soll, zum Beispiel:', '„Bei WLAN-Problemen in Kanalblick immer zuerst Router neu starten“'] };
    } else {
      const v = schlageAnweisungVor(z, u, gelesen.entwurf, text, von);
      const p = v.pruefung;
      const rb = rueckblick(z, v.entwurf);
      const namen = (ids: string[]) => ids.map((id) => `${id} (${nenne(z.regeln.find((r) => r.id === id)?.ausloeser.geraet ?? z.regeln.find((r) => r.id === id)?.ausloeser.klasse ?? '')})`).join(', ');
      antwort = {
        art: 'vorschlag',
        vorschlagId: v.id,
        bezug: [v.id],
        zeilen: [
          `Verstanden als Regel-Vorschlag ${v.id}. Aktiv ist noch nichts: Erst wenn ihn jemand bestätigt, gilt er.`,
          ...gelesen.verstanden,
          ...(p.gesperrt ? [`Prüfung: so noch nicht bestätigbar. ${p.gesperrt} Im Vorschlag ergänzen.`] : []),
          ...(p.dublette ? [`Prüfung: Das gibt es schon als ${namen([p.dublette])}.`] : []),
          ...(p.widersprueche.length ? [`Prüfung: Widerspruch zu ${namen(p.widersprueche)}: gleicher Auslöser, andere Lösung. Beim Bestätigen entscheidest du: ersetzen oder enger fassen.`] : []),
          ...p.hinweise.map((h) => `Prüfung: ${h}`),
          rb.treffer.length ? `Rückblick: hätte auf ${rb.treffer.length} von ${rb.geprueft} vergangenen Fällen gepasst (${rb.treffer.slice(0, 5).map((t) => t.fallId).join(', ')})${rb.konflikte ? `, ${rb.konflikte} davon mit Gleichstand` : ''}.` : `Rückblick: Auf keinen der ${rb.geprueft} vergangenen Fälle hätte das gepasst.`,
        ],
      };
    }
  }
  const eintrag: TerminalEintrag = { id: `A-${Number(z.terminal.at(-1)?.id.slice(2) ?? 0) + 1}`, um: stempel(u), von, text, ...antwort };
  z.terminal.push(eintrag);
  if (z.terminal.length > 40) z.terminal.splice(0, z.terminal.length - 40);
  return eintrag;
}
