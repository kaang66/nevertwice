// Der Ablauf: was passiert, wenn der Gast schreibt, das Team löst oder ein Ereignis eintrifft.
// Reihenfolge bei jeder Gastnachricht: Notfall, Schaltbefehl, Rückmeldung, Nachtrag zum offenen Ticket, neuer Fall.
import { entscheide, markeImFall, passung, zentralBeheizt } from './abgleich.ts';
import { beschreibe, ergaenze, erkenneLexikon, saeubere } from './erkennung.ts';
import { belegung, buchungVon, fallVon, gastBuchung, mensch, regelVon, stempel, tag, ticketVon, uhr, wohnungVon } from './hilfen.ts';
import { fuelle, meldeAusgang, merkeAnwendung, neutralisiere, rueckmeldungZurLoesung, schlageVor, ueberstimme } from './lernen.ts';
import type { Loesung } from './lernen.ts';
import { alarme, NOTFALL_ANSAGE, NOTFALL_NAME, notfallregel, schaltsperre } from './notfall.ts';
import * as tickets from './tickets.ts';
import { Regelverstoss } from './typen.ts';
import type { Buchung, Dringlichkeit, Erkennung, Fall, Gelesen, Gespraech, Merkmale, Nachricht, NotfallArt, Regel, Schaltaktion, Schaltgeraet, Team, Ticket, Umgebung, Vorschlag, Wohnung, Zustand } from './typen.ts';

// Ticket-Titel: Ohne eigene Therme kommt das Warmwasser vom Haus, dann steht dort "Zentralheizung" statt "Therme".
const benenne = (m: Merkmale, w: Wohnung): string => {
  const s = beschreibe({ ...m, marke: undefined }, markeImFall(m, w));
  return m.geraet === 'therme' && zentralBeheizt(w) ? s.replace(/^Therme/, 'Zentralheizung') : s;
};

export const TEAM_FUER: Record<Merkmale['klasse'], Team> = {
  geraet: 'technik',
  wlan: 'technik',
  zugang: 'vor_ort',
  sauberkeit: 'reinigung',
  ausstattung: 'reinigung',
  laerm: 'gaesteservice',
  buchung: 'gaesteservice',
  unbekannt: 'gaesteservice',
};

export function gespraech(z: Zustand, buchungId: string): Gespraech {
  return (z.gespraeche[buchungId] ??= { buchungId, nachrichten: [] });
}

function sage(z: Zustand, u: Umgebung, buchungId: string, n: Omit<Nachricht, 'id' | 'um'>): void {
  schreibe(z, u, buchungId, n);
}
function schreibe(z: Zustand, u: Umgebung, buchungId: string, n: Omit<Nachricht, 'id' | 'um'>): Nachricht {
  const nachricht: Nachricht = { id: `M-${++z.zaehler.nachricht}`, um: stempel(u), ...n };
  const liste = gespraech(z, buchungId).nachrichten;
  liste.push(nachricht);
  if (liste.length > 300) liste.splice(0, liste.length - 300); // Obergrenze je Gespräch, sonst wächst der Stand mit jedem Skript-Foto ohne Ende
  return nachricht;
}

function neuerFall(z: Zustand, u: Umgebung, buchung: Buchung, text: string, merkmale: Merkmale, quelle: Fall['quelle'], notfall?: NotfallArt): Fall {
  const fall: Fall = {
    id: `F-${++z.zaehler.fall}`,
    buchungId: buchung.id,
    wohnungId: buchung.wohnungId,
    text,
    merkmale,
    quelle,
    notfall,
    status: 'beim_team',
    gefragt: [],
    anwendungen: [],
    eroeffnetUm: stempel(u),
    protokoll: [],
  };
  z.faelle.push(fall);
  return fall;
}

// Es gibt pro Gespräch einen Fall, auf dessen Antwort der Agent wartet. Kommt ein neuer, endet der alte ohne Wertung.
function macheAktiv(z: Zustand, u: Umgebung, fall: Fall): void {
  const g = gespraech(z, fall.buchungId);
  const alt = g.aktiverFallId && g.aktiverFallId !== fall.id ? fallVon(z, g.aktiverFallId) : undefined;
  if (alt && (alt.status === 'wartet_auf_angabe' || alt.status === 'wartet_auf_rueckmeldung')) {
    for (const a of alt.anwendungen) meldeAusgang(z, u, a, 'abgebrochen');
    alt.protokoll.push({ um: stempel(u), art: 'abgebrochen', begruendung: ['Gast hat ein neues Anliegen gemeldet, ohne zu antworten. Der Fall zählt nicht.'] });
    schliesseFall(z, u, alt, alt.ticketId ? 'mit_mensch' : undefined);
  }
  g.aktiverFallId = fall.id;
}

function schliesseFall(z: Zustand, u: Umgebung, fall: Fall, ergebnis?: Fall['ergebnis']): void {
  fall.status = 'geschlossen';
  fall.ergebnis = ergebnis;
  fall.geschlossenUm = stempel(u);
  const g = gespraech(z, fall.buchungId);
  if (g.aktiverFallId === fall.id) g.aktiverFallId = undefined;
}

function regelHinweis(regel: Regel, u: Umgebung, freigabeVon?: string): string {
  const h = regel.herkunft;
  const heute = tag(h.bestaetigtUm) === tag(stempel(u));
  const teile =
    h.art === 'gelernt'
      ? [`Angewendet: Regel ${heute ? 'von ' + uhr(h.bestaetigtUm) : 'vom ' + tag(h.bestaetigtUm)}`, `gelernt aus Fall ${h.fallId}`, `bestätigt von ${h.bestaetigtVon}`]
      : h.art === 'anweisung'
        ? [`Angewendet: Regel ${heute ? 'von ' + uhr(h.bestaetigtUm) : 'vom ' + tag(h.bestaetigtUm)}`, `Anweisung von ${h.geloestVon}`, `bestätigt von ${h.bestaetigtVon}`]
        : ['Angewendet: Regel aus dem Start-Playbook', regel.id]; // der Gast liest nur bis zum ersten Komma: keine Regel-Nummer
  if (freigabeVon) teile.push(`freigegeben von ${freigabeVon}`);
  return teile.join(', ');
}

// Die einzige Stelle, an der der Kern schaltet. Bei offenem Gas- oder Strom-Notfall bleibt in der Wohnung alles, wie es ist.
async function schalte(z: Zustand, u: Umgebung, wohnung: Wohnung, geraet: Schaltgeraet, aktion: Schaltaktion): Promise<boolean> {
  return !schaltsperre(z, wohnung.id) && (await u.schalte(wohnung, geraet, aktion));
}

// Modelltext an Gäste bringt keine Links, Mail-Adressen oder (mit ZAHL) Zahlen mit, die im Eingang nicht standen.
// So kommt weder aus einem Gasttext noch aus einer manipulierten Antwort eine Telefonnummer, ein Code oder ein Link in eine Regel.
// Der Lookbehind lässt jeden Treffer nur am Wortanfang beginnen: sonst backtrackt das Muster bei langem Text ohne Leerzeichen quadratisch.
export const LINK = /(?<![\p{L}\p{N}_.+-])(?:(?:https?:\/\/)?(?:[\p{L}\p{N}_-]+\.)+\p{L}{2,24}(?:\/[^\s"<>]*)?|[\p{L}\p{N}_.+-]+@[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)+)/giu;
export const ZAHL = /\p{Nd}+/gu;
export function bringtNeues(ein: string[], aus: string[], muster: RegExp[]): boolean {
  // Vollbreite zu ASCII, „。“ und „[.]“ zu einem Punkt: sonst schlüpft „pay-help．example“ an LINK vorbei.
  const teile = (t: string[]) => muster.flatMap((m) => t.join('\n').normalize('NFKC').replace(/。|\[\.\]|\(\.\)/g, '.').toLowerCase().match(m) ?? []);
  const da = new Set(teile(ein));
  return teile(aus).some((x) => !da.has(x));
}

async function frageGemini(u: Umgebung, text: string) {
  try {
    return (await u.erkenne?.(text)) ?? null;
  } catch {
    return null; // Sprachmodell weg: Die Wortlisten reichen, die Demo läuft weiter.
  }
}

// ---------- Gast schreibt ----------

export async function gastSchreibt(z: Zustand, u: Umgebung, buchungId: string, roh: string): Promise<void> {
  // Unsichtbare Zeichen (Zero-Width, Richtungswechsel, CGJ, Variation Selector, Hangul Filler, Braille Blank) raus, Vollbreite zu normalen Buchstaben: sonst versteckt „G\u200Bas“ den Notfall vor den Wortlisten.
  const text = String(roh ?? '').normalize('NFKC').replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/gu, '').trim().slice(0, 1000);
  if (!text) return;
  const buchung = gastBuchung(z, buchungId);
  const g = gespraech(z, buchungId);
  const letzte = [...g.nachrichten].reverse().find((n) => n.von === 'gast');
  if (letzte && letzte.text === text && u.jetzt().getTime() - new Date(letzte.um).getTime() < 10_000) return; // doppelt getippt
  const n = schreibe(z, u, buchungId, { von: 'gast', text });
  return eingang(z, u, buchung, n, text, erkenneLexikon(text), () => frageGemini(u, text));
}

const BILDTYPEN = ['image/jpeg', 'image/png', 'image/webp'];
const VORSCHAU = /^(data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+|\/[a-z0-9-]+\.(svg|png|jpg))$/;

// Der Gast schickt ein Foto vom Gerät. Das Sprachmodell liest nur ab (Gerät, Fehlercode, Marke, Merkmale),
// und nur Wörter aus unserem Vokabular kommen durch. Danach läuft derselbe gerechnete Abgleich wie bei Text.
export async function gastFoto(z: Zustand, u: Umgebung, buchungId: string, roh: { daten?: unknown; typ?: unknown; vorschau?: unknown }): Promise<void> {
  const buchung = gastBuchung(z, buchungId);
  const daten = typeof roh?.daten === 'string' && /^[A-Za-z0-9+/=]*$/.test(roh.daten) ? roh.daten : '';
  const typ = BILDTYPEN.includes(roh?.typ as string) ? (roh.typ as string) : 'image/jpeg';
  const vorschau = typeof roh?.vorschau === 'string' && roh.vorschau.length < 60_000 && VORSCHAU.test(roh.vorschau) ? roh.vorschau : undefined;
  if (!daten && !vorschau) throw new Regelverstoss('Das Foto ist nicht angekommen.');
  const n = schreibe(z, u, buchungId, { von: 'gast', text: 'Foto gesendet', foto: vorschau });
  let gelesen: Gelesen | null = null;
  try {
    gelesen = (await u.leseFoto?.({ daten, typ })) ?? null;
  } catch {
    gelesen = null;
  }
  const leer: Merkmale = { klasse: 'unbekannt', symptome: [] };
  const m = ergaenze(leer, gelesen?.merkmale);
  const notfallArt = gelesen?.notfall && Object.hasOwn(NOTFALL_NAME, gelesen.notfall) ? gelesen.notfall : undefined;
  if (!notfallArt && m.klasse === 'unbekannt') {
    return sage(z, u, buchungId, { von: 'agent', text: `${u.leseFoto ? 'Auf dem Foto erkenne ich das Gerät nicht sicher.' : 'Fotos kann ich gerade nicht lesen.'} Schreib mir bitte kurz, welches Gerät es ist und was es anzeigt.` });
  }
  const gesehen = notfallArt ? `Notfall ${NOTFALL_NAME[notfallArt]}` : beschreibe({ ...m, marke: undefined }, m.marke);
  n.text = `Foto: ${gesehen}`;
  if (!notfallArt && !gespraech(z, buchungId).uebernommenVon) sage(z, u, buchungId, { von: 'agent', text: `Auf dem Foto lese ich ab: ${gesehen}.` });
  return eingang(z, u, buchung, n, n.text, { merkmale: leer }, async () => gelesen, true);
}

// Der Notfall-Knopf auf der Gastseite. Geht denselben Weg wie ein geschriebener Notfall: feste Regel, festes Ticket.
export function gastPanik(z: Zustand, u: Umgebung, buchungId: string, art: NotfallArt): void {
  if (!Object.hasOwn(NOTFALL_NAME, art)) throw new Regelverstoss('Diese Notfall-Art gibt es nicht.');
  const buchung = gastBuchung(z, buchungId);
  const text = `Notfall-Knopf gedrückt: ${NOTFALL_NAME[art]}`;
  sage(z, u, buchungId, { von: 'gast', text });
  notfall(z, u, buchung, wohnungVon(z, buchung.wohnungId), text, art);
}

// Fehlalarm: Der Gast nimmt den Notfall in seiner Wohnung selbst zurück. Das Ticket schließt ohne Lösung,
// im Verlauf steht, dass es der Gast war. Die Lampe hört auf zu blinken, weil kein Alarm mehr offen ist.
export function gastEntwarnt(z: Zustand, u: Umgebung, buchungId: string): void {
  const buchung = gastBuchung(z, buchungId);
  const alle = alarme(z).filter((a) => a.wohnungId === buchung.wohnungId);
  const offen = alle.filter((a) => !a.uebernommenUm); // was der Notdienst schon übernommen hat, nimmt nur das Team zurück
  if (alle.length && !offen.length) throw new Regelverstoss('Der Notdienst ist schon unterwegs. Bei Fragen bitte anrufen.');
  if (!offen.length) throw new Regelverstoss('Hier ist gerade kein Notfall offen.');
  sage(z, u, buchungId, { von: 'gast', text: 'Fehlalarm, alles in Ordnung.' });
  for (const a of offen) beendeFaelle(z, u, tickets.macheHinfaellig(z, u, a.ticketId, 'Gast', 'vom Gast als Fehlalarm zurückgenommen'));
  sage(z, u, buchungId, { von: 'agent', text: 'Gut, dass alles in Ordnung ist. Der Alarm ist aufgehoben, unser Notdienst sieht, dass du ihn zurückgenommen hast.', fremd: { sprache: 'en', text: 'Glad everything is fine. The alert is cancelled, and our emergency team can see that you withdrew it.', schritte: [] } });
}

// Der Schalter auf der Gastseite. Der Gast schaltet nur das Licht seiner eigenen Wohnung.
// Der Gast stellt seine Sprache auf der Begrüßung selbst ein. Schreibt er danach in einer anderen, folgt die Seite seiner Nachricht.
export function gastSprache(z: Zustand, buchungId: string, sprache: unknown): Gespraech {
  if (sprache !== 'de' && sprache !== 'en') throw new Regelverstoss('Diese Sprache gibt es hier nicht.');
  const g = gespraech(z, buchungId);
  g.sprache = sprache;
  return g;
}

export async function gastSchaltet(z: Zustand, u: Umgebung, buchungId: string, aktion: Schaltaktion): Promise<void> {
  const wohnung = wohnungVon(z, gastBuchung(z, buchungId).wohnungId);
  if (aktion !== 'an' && aktion !== 'aus') throw new Regelverstoss('Das Licht geht nur an oder aus.');
  if (!wohnung.steckdosen.some((d) => d.geraet === 'licht')) throw new Regelverstoss('In dieser Wohnung lässt sich das Licht nicht schalten.');
  const sperre = schaltsperre(z, wohnung.id);
  if (sperre) throw new Regelverstoss(`Solange der Notfall offen ist, schalte ich hier nichts. ${sperre}`);
  if (!(await schalte(z, u, wohnung, 'licht', aktion))) throw new Regelverstoss('Die Steckdose antwortet gerade nicht. Probier es bitte gleich noch einmal.');
}

// Alles, was vom Gast hereinkommt (Text oder Foto), läuft hier durch.
// e = was die Wortlisten gelesen haben, lies = das Sprachmodell (nur wenn nötig gefragt).
async function eingang(z: Zustand, u: Umgebung, buchung: Buchung, n: Nachricht, text: string, e: Erkennung, lies: () => Promise<Gelesen | null>, foto = false): Promise<void> {
  const buchungId = buchung.id;
  const wohnung = wohnungVon(z, buchung.wohnungId);
  const g = gespraech(z, buchungId);
  const mithoeren = !!g.uebernommenVon; // ein Mensch führt das Gespräch: Der Agent antwortet nicht, Notfälle laufen trotzdem

  if (e.notfall) return notfall(z, u, buchung, wohnung, text, e.notfall);
  if (e.befehl && !mithoeren) return schaltbefehl(z, u, buchung, wohnung, e.befehl.geraet, e.befehl.aktion);

  const aktiv = g.aktiverFallId ? fallVon(z, g.aktiverFallId) : undefined;
  const thema = (m: Merkmale) => !!aktiv && m.klasse !== 'unbekannt' && (m.klasse !== aktiv.merkmale.klasse || (!!m.geraet && m.geraet !== aktiv.merkmale.geraet));
  // Das Sprachmodell liest mit, bevor der Agent "Hat es geholfen?" zurückfragt: Ein umschriebener Notfall geht sonst unter.
  // Nur ein knappes Ja oder Nein braucht es nicht.
  const knapp = aktiv?.status === 'wartet_auf_rueckmeldung' && !thema(e.merkmale) && e.rueckmeldung && text.split(/\s+/).length <= 3;
  const gemini = knapp ? null : await lies();
  if (gemini?.notfall && Object.hasOwn(NOTFALL_NAME, gemini.notfall)) return notfall(z, u, buchung, wohnung, text, gemini.notfall);

  // Andere Sprache: Das Modell liefert die deutsche Fassung mit, und auf der laufen die Wortlisten noch einmal.
  // So gelten Notfall-Check, Schaltbefehl und Ja/Nein in jeder Sprache, und die Regeln bleiben einheitlich deutsch.
  const sprache = typeof gemini?.sprache === 'string' && /^[a-z]{2,3}$/.test(gemini.sprache) ? gemini.sprache : undefined;
  if (sprache && !foto && (!g.sprache || text.split(/\s+/).length >= 2)) g.sprache = sprache;
  const deutsch = sprache && sprache !== 'de' && typeof gemini?.deutsch === 'string' ? gemini.deutsch.trim().slice(0, 1000) : '';
  const englisch = sprache && sprache !== 'en' && typeof gemini?.englisch === 'string' ? gemini.englisch.trim().slice(0, 1000) : '';
  if (englisch && !foto) n.englisch = englisch;
  if (deutsch && !foto) {
    n.deutsch = deutsch;
    const d = erkenneLexikon(deutsch);
    if (d.notfall) return notfall(z, u, buchung, wohnung, text, d.notfall);
    if (d.befehl && !mithoeren) return schaltbefehl(z, u, buchung, wohnung, d.befehl.geraet, d.befehl.aktion);
    e = { merkmale: ergaenze(e.merkmale, d.merkmale), rueckmeldung: e.rueckmeldung ?? d.rueckmeldung, verschlimmerung: e.verschlimmerung ?? d.verschlimmerung, gruss: e.gruss || d.gruss };
  }
  const merkmale = ergaenze(e.merkmale, gemini?.merkmale);

  if (mithoeren) {
    g.gehoert = { um: stempel(u), text: n.deutsch ?? text, merkmale };
    return;
  }

  const neuesThema = thema(foto ? merkmale : e.merkmale); // beim Foto gibt es keine Wortlisten, da zählt das Abgelesene
  const wartet = aktiv?.status === 'wartet_auf_rueckmeldung' && !neuesThema;
  if (aktiv && wartet) {
    if (e.rueckmeldung) return rueckmeldung(z, u, aktiv, e.rueckmeldung === 'ja');
    if (e.verschlimmerung === 'stark') {
      // "jetzt tropft es" statt Ja/Nein: Die Lösung hat nicht geholfen, und es eilt.
      rueckmeldung(z, u, aktiv, false);
      const t = aktiv.ticketId ? ticketVon(z, aktiv.ticketId) : undefined;
      if (t && !tickets.erledigt(t)) tickets.erhoehe(u, t, 'dringend', 'System', `automatisch: Gast meldet „${text}“`);
      return;
    }
    return sage(z, u, buchungId, { von: 'agent', text: 'Hat es geholfen? Ein Ja oder Nein reicht mir.' });
  }

  const quelle: Fall['quelle'] = foto ? 'foto' : gemini ? 'lexikon+gemini' : 'lexikon';

  // Der Agent wartet auf den Fehlercode, der Gast meldet aber etwas ganz anderes: Das alte Anliegen geht ohne die Angabe weiter, das neue wird ein eigener Fall.
  if (aktiv?.status === 'wartet_auf_angabe' && neuesThema && aktiv.merkmale.klasse !== 'unbekannt') {
    aktiv.gefragt = [...new Set([...aktiv.gefragt, 'fehlercode' as const, 'marke' as const])]; // nicht noch einmal fragen
    await bearbeite(z, u, aktiv);
  }
  else if (aktiv?.status === 'wartet_auf_angabe') {
    const a = aktiv.merkmale;
    aktiv.merkmale = saeubere({
      klasse: a.klasse === 'unbekannt' ? merkmale.klasse : a.klasse,
      geraet: a.geraet ?? merkmale.geraet,
      fehlercode: a.fehlercode ?? merkmale.fehlercode,
      marke: a.marke ?? merkmale.marke,
      symptome: [...a.symptome, ...merkmale.symptome],
    });
    if (quelle !== 'lexikon') aktiv.quelle = quelle;
    return bearbeite(z, u, aktiv);
  }

  if (e.gruss && merkmale.klasse === 'unbekannt') {
    return sage(z, u, buchungId, { von: 'agent', text: `Hallo ${buchung.gast.split(' ')[0]}. Wenn in der Wohnung etwas nicht geht oder fehlt, schreib es mir einfach.` });
  }

  // Nachtrag zu einem offenen Ticket dieser Buchung? Dann kein neues Ticket, sondern das alte ändert sich.
  const offen = tickets.findeTicketDerBuchung(z, buchungId, merkmale);
  if (offen) {
    tickets.gastNotiz(u, offen, n.deutsch ?? text);
    let antwort = 'Ich habe das beim Team ergänzt.';
    if (e.verschlimmerung === 'stark' && tickets.erhoehe(u, offen, 'dringend', 'System', `automatisch: Gast meldet „${n.deutsch ?? text}“`)) antwort = 'Danke, dass du Bescheid sagst. Ich habe es als dringend markiert, das Team sieht das sofort.';
    else if (e.verschlimmerung === 'schwach' && tickets.erhoehe(u, offen, '+1', 'System', 'automatisch: Gast wartet und fragt nach')) antwort = 'Verstanden. Ich habe beim Team nachgehakt und die Dringlichkeit erhöht.';
    return sage(z, u, buchungId, { von: 'agent', text: antwort, ticketId: offen.id });
  }

  return bearbeite(z, u, neuerFall(z, u, buchung, n.deutsch ? `${text} (übersetzt: ${n.deutsch})` : text, merkmale, quelle));
}

async function bearbeite(z: Zustand, u: Umgebung, fall: Fall): Promise<void> {
  const g = gespraech(z, fall.buchungId);
  const wohnung = wohnungVon(z, fall.wohnungId);
  const frage = (feld: Fall['gefragt'][number], text: string) => {
    fall.gefragt.push(feld);
    fall.status = 'wartet_auf_angabe';
    macheAktiv(z, u, fall);
    sage(z, u, fall.buchungId, { von: 'agent', text, fallId: fall.id });
  };

  if (fall.merkmale.klasse === 'unbekannt') {
    if (!fall.gefragt.includes('problem')) return frage('problem', 'Damit ich nichts Falsches rate: Um welches Gerät oder Problem geht es genau, und was siehst du (eine Anzeige, einen Fehlercode)?');
    fall.protokoll.push({ um: stempel(u), art: 'unbekannt', begruendung: ['Anliegen auch nach Rückfrage nicht eingeordnet.'] });
    return eskaliere(z, u, fall, { grund: 'Der Agent konnte das Anliegen nicht einordnen.' }, 'Ich bin nicht sicher, was genau los ist. Damit nichts liegen bleibt, habe ich es an unseren Gästeservice gegeben. Die Antwort kommt hier.');
  }

  const e = entscheide(z.regeln, fall.merkmale, wohnung, fall.gefragt);
  fall.protokoll.push({ um: stempel(u), art: e.art === 'mensch' ? e.grund : e.art, begruendung: e.begruendung });
  if (e.art === 'nachfragen') {
    return frage(e.feld, e.feld === 'fehlercode' ? 'Zeigt das Gerät einen Fehlercode an? Wenn ja, welchen? Wenn nichts da steht, schreib einfach „keiner“.' : 'Welche Marke steht auf dem Gerät? Wenn du sie nicht findest, schreib „weiß nicht“.');
  }
  if (e.art === 'anwenden') return wendeAn(z, u, fall, e.regel);
  if (e.art === 'unbekannt') {
    const team = TEAM_FUER[fall.merkmale.klasse];
    return eskaliere(z, u, fall, { grund: 'Keine Regel passt.', regeln: e.regeln }, `Das kenne ich noch nicht, und ich rate nicht. Ich habe es an unser Team ${tickets.TEAMS[team]} gegeben. Sobald jemand eine Lösung hat, steht sie hier.`);
  }
  const grund = { unsicher: 'Regel passt, aber das Vertrauen reicht nicht für eine Antwort ohne Menschen.', in_pruefung: 'Regel passt, ist aber in Prüfung.', konflikt: 'Zwei Regeln passen gleich gut und widersprechen sich.' }[e.grund];
  return eskaliere(z, u, fall, { grund, regeln: e.regeln, team: e.regeln[0]?.team }, 'Dafür gibt es eine Lösung, aber ich bin mir nicht sicher genug, um sie dir einfach zu schicken. Jemand aus dem Team schaut kurz drauf und meldet sich hier.');
}

async function wendeAn(z: Zustand, u: Umgebung, fall: Fall, regel: Regel, freigabeVon?: string): Promise<void> {
  const buchung = buchungVon(z, fall.buchungId);
  const wohnung = wohnungVon(z, fall.wohnungId);
  const einsatz = regel.schritte.find((s) => s.art === 'ticket');
  // Gerät schon gemeldet (Buchung, Wohnung oder Haus): sonst zwei Tickets für dieselbe Therme, und die Anwendung am zweiten würde nie abgerechnet.
  const m = fall.merkmale;
  if (einsatz && !freigabeVon && m.geraet && (tickets.findeTicketDerBuchung(z, buchung.id, m) ?? tickets.findeBekanntesTicket(z, wohnung, m))) {
    return eskaliere(z, u, fall, { grund: `Regel ${regel.id} würde ein Ticket anlegen, das Gerät ist aber schon gemeldet.`, regeln: [regel], team: regel.team }, 'Das ist beim Team schon bekannt, ich habe deine Meldung dazugelegt. Die Antwort kommt hier.');
  }
  const a = merkeAnwendung(z, u, fall, regel, freigabeVon);
  const hinweis = regelHinweis(regel, u, freigabeVon);
  const text = fuelle(regel.gastText, buchung.gast, wohnung.name);

  for (const s of regel.schritte) {
    if (s.art !== 'schalten') continue;
    const sperre = schaltsperre(z, wohnung.id);
    const ok = wohnung.steckdosen.some((d) => d.geraet === s.geraet) && (await schalte(z, u, wohnung, s.geraet, s.aktion));
    if (ok) continue;
    meldeAusgang(z, u, a, 'abgebrochen'); // die Regel war nicht falsch, das Gerät war nicht erreichbar oder gesperrt: zählt nicht
    if (freigabeVon) fall.anwendungen.splice(fall.anwendungen.indexOf(a), 1); // abgelehnt heißt: keine Spur im Fall
    if (freigabeVon) throw new Regelverstoss(sperre ? `In der Wohnung ist ein Notfall offen. ${sperre}` : `Die Steckdose für ${s.geraet} ist nicht erreichbar.`);
    if (sperre) return eskaliere(z, u, fall, { grund: `Regel ${regel.id} schaltet, in der Wohnung ist aber ein Notfall offen. ${sperre}`, regeln: [regel], team: regel.team }, 'Solange der Notfall bei dir offen ist, schalte ich in der Wohnung nichts. Ich habe es an unser Team gegeben, die Antwort kommt hier.');
    return eskaliere(z, u, fall, { grund: `Regel ${regel.id}: Steckdose für ${s.geraet} nicht erreichbar.`, regeln: [regel], team: regel.team }, 'Ich erreiche das Gerät gerade nicht. Ich habe es an unser Team gegeben, die Antwort kommt hier.');
  }

  if (einsatz && !freigabeVon) {
    const umfang = regel.umfang === 'buchung' ? { art: 'buchung' as const, buchungId: buchung.id, wohnungIds: [wohnung.id] } : { art: 'wohnung' as const, wohnungIds: [wohnung.id] };
    const t = tickets.neuesTicket(z, u, { titel: `${einsatz.titel}: ${wohnung.name}`, art: 'gast', team: regel.team, dringlichkeit: regel.eskalation.dringlichkeit, umfang, fallIds: [fall.id], merkmale: fall.merkmale, grund: `Angelegt durch Regel ${regel.id}.`, vonRegel: { regelId: regel.id, version: regel.version, fallId: fall.id } });
    fall.ticketId = t.id;
    fall.status = 'beim_team';
    return sage(z, u, fall.buchungId, { von: 'agent', text, regelHinweis: hinweis, ticketId: t.id, fallId: fall.id });
  }

  const schritte = regel.schritte.flatMap((s) => (s.art === 'anleitung' ? [fuelle(s.text, buchung.gast, wohnung.name)] : []));
  sage(z, u, fall.buchungId, { von: 'agent', text, schritte, regelHinweis: hinweis, fallId: fall.id });
  sage(z, u, fall.buchungId, { von: 'agent', text: 'Hat das geholfen?', fallId: fall.id });
  fall.status = 'wartet_auf_rueckmeldung';
  macheAktiv(z, u, fall);
  if (freigabeVon && fall.ticketId) {
    const t = tickets.schliesse(z, u, fall.ticketId, freigabeVon, `${freigabeVon} gibt Regel ${regel.id} für diesen Fall frei`);
    t.bearbeiter = freigabeVon;
    t.loesung = { art: 'anleitung', schritte, gastText: text, von: freigabeVon, um: stempel(u) };
  }
}

function eskaliere(z: Zustand, u: Umgebung, fall: Fall, warum: { grund: string; regeln?: Regel[]; team?: Team; dringlichkeit?: Dringlichkeit }, gastText: string): void {
  const buchung = buchungVon(z, fall.buchungId);
  const wohnung = wohnungVon(z, fall.wohnungId);
  const g = gespraech(z, fall.buchungId);
  if (g.aktiverFallId === fall.id) g.aktiverFallId = undefined;
  fall.status = 'beim_team';

  const m = fall.merkmale;
  // Kein zweites Ticket fürs selbe Gerät: weder für dieselbe Buchung noch für die Wohnung noch (Heizung, WLAN, Therme) fürs Haus.
  const eigenes = m.geraet ? tickets.findeTicketDerBuchung(z, buchung.id, m) : undefined;
  if (eigenes) {
    tickets.haengeFallAn(u, eigenes, fall.id, `automatisch: ${warum.grund} Der Fall ${fall.id} gehört zum selben Gerät und kommt dazu`);
    fall.ticketId = eigenes.id;
    return sage(z, u, fall.buchungId, { von: 'agent', text: gastText, ticketId: eigenes.id, fallId: fall.id });
  }
  const bekannt = tickets.findeBekanntesTicket(z, wohnung, m);
  if (bekannt) {
    const dabei = bekannt.umfang.wohnungIds.includes(wohnung.id);
    if (dabei) tickets.haengeFallAn(u, bekannt, fall.id, `automatisch: ${buchung.gast} meldet denselben Mangel. Kein zweites Ticket`);
    else tickets.weiteAus(z, u, bekannt, wohnung, fall.id);
    fall.ticketId = bekannt.id;
    const text = dabei ? `Das ist uns in dieser Wohnung schon bekannt. Unser Team ${tickets.TEAMS[bekannt.team]} ist dran. Ich melde mich hier, sobald es etwas Neues gibt.` : `Das ist uns aus dem Haus schon gemeldet worden. Unser Team ${tickets.TEAMS[bekannt.team]} ist dran, deine Wohnung ist jetzt mit erfasst. Ich melde mich hier, sobald es etwas Neues gibt.`;
    return sage(z, u, fall.buchungId, { von: 'agent', text, ticketId: bekannt.id, fallId: fall.id });
  }
  const t = tickets.neuesTicket(z, u, {
    titel: `${m.klasse === 'unbekannt' ? `Anliegen von ${buchung.gast}` : benenne(m, wohnung)}: ${wohnung.name}`,
    art: 'gast',
    team: warum.team ?? TEAM_FUER[m.klasse],
    dringlichkeit: warum.dringlichkeit,
    umfang: { art: 'buchung', buchungId: buchung.id, wohnungIds: [wohnung.id] },
    fallIds: [fall.id],
    merkmale: m,
    vorschlagRegelIds: (warum.regeln ?? []).map((r) => r.id),
    grund: warum.grund,
  });
  fall.ticketId = t.id;
  sage(z, u, fall.buchungId, { von: 'agent', text: gastText, ticketId: t.id, fallId: fall.id });
}

function rueckmeldung(z: Zustand, u: Umgebung, fall: Fall, geholfen: boolean): void {
  const a = [...fall.anwendungen].reverse().find((x) => x.ausgang === 'offen');
  const danke = 'Freut mich. Wenn noch etwas ist, schreib mir einfach.';
  const nochmal = 'Danke für die Rückmeldung. Das Team schaut noch einmal drauf, dein Anliegen ist wieder offen und höher eingestuft.';
  const wiederAuf = (grund: string) => {
    const t = tickets.oeffneWieder(z, u, fall.ticketId!, 'System', grund);
    tickets.erhoehe(u, t, '+1', 'System', 'Erste Lösung hat nicht geholfen.');
    fall.status = 'beim_team';
    gespraech(z, fall.buchungId).aktiverFallId = undefined;
    sage(z, u, fall.buchungId, { von: 'agent', text: nochmal, ticketId: t.id, fallId: fall.id });
  };

  if (a) {
    meldeAusgang(z, u, a, geholfen ? 'geholfen' : 'nicht_geholfen', fall.buchungId);
    fall.protokoll.push({ um: stempel(u), art: 'rueckmeldung', begruendung: [`Gast: Regel ${a.regelId} hat ${geholfen ? '' : 'nicht '}geholfen.`] });
    if (geholfen) {
      schliesseFall(z, u, fall, fall.ticketId || a.freigabeVon ? 'mit_mensch' : 'ohne_mensch');
      return sage(z, u, fall.buchungId, { von: 'agent', text: danke, fallId: fall.id });
    }
    if (fall.ticketId) return wiederAuf(`automatisch: Gast meldet, Regel ${a.regelId} hat nicht geholfen`);
    const regel = z.regeln.find((r) => r.id === a.regelId);
    return eskaliere(z, u, fall, { grund: `Regel ${a.regelId} hat nicht geholfen.`, team: regel?.team, dringlichkeit: regel?.eskalation.dringlichkeit }, `Schade. Dann übernimmt jetzt unser Team ${tickets.TEAMS[regel?.team ?? TEAM_FUER[fall.merkmale.klasse]]}. Du musst nichts weiter tun, die Antwort kommt hier.`);
  }

  if (!fall.ticketId) return schliesseFall(z, u, fall);
  rueckmeldungZurLoesung(z, u, fall.ticketId, geholfen);
  if (!geholfen) return wiederAuf('automatisch: Gast meldet, die Lösung hat nicht geholfen');
  schliesseFall(z, u, fall, 'mit_mensch');
  sage(z, u, fall.buchungId, { von: 'agent', text: danke, fallId: fall.id });
}

function notfall(z: Zustand, u: Umgebung, buchung: Buchung, wohnung: Wohnung, text: string, art: NotfallArt): void {
  const regel = notfallregel(art);
  const titel = `Notfall ${NOTFALL_NAME[art]}: ${wohnung.name}`;
  const schon = z.tickets.find((t) => !tickets.erledigt(t) && t.art === 'notfall' && t.titel === titel);
  const ansage = NOTFALL_ANSAGE[art];
  // Fest, auf Deutsch und Englisch. Notfalltexte werden nie maschinell übersetzt.
  const antwort = { von: 'agent' as const, text: regel.gastText, schritte: [...ansage.schritte], notfall: art, fremd: { sprache: 'en', text: ansage.en.text, schritte: [...ansage.en.schritte] }, regelHinweis: 'Feste Notfallregel' };
  const eigener = schon?.fallIds.map((id) => fallVon(z, id)).find((f) => f.buchungId === buchung.id);
  if (schon && eigener) {
    tickets.gastNotiz(u, schon, text);
    return sage(z, u, buchung.id, { ...antwort, ticketId: schon.id });
  }
  const fall = neuerFall(z, u, buchung, text, erkenneLexikon(text).merkmale, 'lexikon', art);
  fall.protokoll.push({ um: stempel(u), art: 'notfall', begruendung: [`Notfall erkannt: ${NOTFALL_NAME[art]}.`, 'Feste Regel. Sie hat Vorrang vor allem Gelernten.', ansage.lichtGrund] });
  merkeAnwendung(z, u, fall, regel);
  if (schon) {
    // Der Notfall der Wohnung ist schon offen, gemeldet hat ihn der Vorgänger: kein zweites Ticket, aber dieser Gast sieht ihn und bekommt die Entwarnung.
    tickets.haengeFallAn(u, schon, fall.id, `automatisch: ${buchung.gast} meldet denselben Notfall`);
    fall.ticketId = schon.id;
    return sage(z, u, buchung.id, { ...antwort, ticketId: schon.id, fallId: fall.id });
  }
  const t = tickets.neuesTicket(z, u, { titel, art: 'notfall', team: 'notdienst', dringlichkeit: 'kritisch', umfang: { art: 'wohnung', wohnungIds: [wohnung.id] }, fallIds: [fall.id], grund: `Feste Notfallregel ${regel.id}. Gast schreibt: „${text}“. ${ansage.lichtGrund}` });
  fall.ticketId = t.id;
  sage(z, u, buchung.id, { ...antwort, ticketId: t.id, fallId: fall.id });
}

async function schaltbefehl(z: Zustand, u: Umgebung, buchung: Buchung, wohnung: Wohnung, geraet: Schaltgeraet, aktion: Schaltaktion): Promise<void> {
  const name = geraet === 'licht' ? 'das Licht' : 'den Router';
  if (!wohnung.steckdosen.some((d) => d.geraet === geraet)) return sage(z, u, buchung.id, { von: 'agent', text: `In dieser Wohnung kann ich ${name} nicht schalten.` });
  const sperre = schaltsperre(z, wohnung.id);
  if (sperre) return sage(z, u, buchung.id, { von: 'agent', text: `Solange der Notfall bei dir offen ist, schalte ich in der Wohnung nichts. ${sperre}` });
  const ok = await schalte(z, u, wohnung, geraet, aktion);
  const fertig = aktion === 'neustart' ? 'Der Router startet neu. In etwa einer Minute ist das WLAN wieder da.' : `Das Licht ist ${aktion}.`;
  sage(z, u, buchung.id, { von: 'agent', text: ok ? fertig : 'Die Steckdose antwortet gerade nicht. Probier es bitte gleich noch einmal.' });
}

// ---------- Team handelt ----------

export async function ticketLoesen(z: Zustand, u: Umgebung, ticketId: string, person: string, roh: Loesung): Promise<Vorschlag | undefined> {
  const name = mensch(person);
  const t = ticketVon(z, ticketId);
  if (tickets.erledigt(t)) throw new Regelverstoss(`Ticket ${ticketId} ist schon erledigt`);
  const loesung: Loesung = { art: roh?.art === 'einsatz' ? 'einsatz' : 'anleitung', schritte: (Array.isArray(roh?.schritte) ? roh.schritte : []).map((s) => String(s).trim().slice(0, 1000)).filter(Boolean), gastText: String(roh?.gastText ?? '').trim().slice(0, 1000) };
  const offeneFaelle = t.fallIds.map((id) => fallVon(z, id)).filter((f) => f.status !== 'geschlossen');
  const gastDa = offeneFaelle.some((f) => !buchungVon(z, f.buchungId).ausgecheckt);
  if (gastDa && !loesung.gastText) throw new Regelverstoss('Bitte schreib dazu, was der Gast erfährt.');
  if (gastDa && loesung.art === 'anleitung' && !loesung.schritte.length) throw new Regelverstoss('Bitte schreib die Schritte auf, die der Gast machen soll.');

  tickets.schliesse(z, u, t.id, name, 'löst das Ticket');
  t.bearbeiter = name;
  t.loesung = { ...loesung, von: name, um: stempel(u) };
  // Die Wohnung ist frei für den nächsten Gast: Der Router, den der Check-out abgeschaltet hat, geht wieder an.
  if (t.art === 'freigabe') {
    const wohnung = wohnungVon(z, t.umfang.wohnungIds[0]);
    if (wohnung.steckdosen.some((d) => d.geraet === 'router')) tickets.notiz(u, t, 'System', (await schalte(z, u, wohnung, 'router', 'an')) ? 'automatisch: Router wieder an' : 'automatisch: Router ließ sich nicht einschalten');
  }

  zuweisungLagRichtig(z, u, t);
  // Geht die Antwort an mehrere Gäste, bekommt jeder seinen eigenen Namen statt den des ersten.
  const namen = offeneFaelle.map((f) => buchungVon(z, f.buchungId).gast);
  const fuer = (text: string, fall: Fall) => (offeneFaelle.length < 2 ? text : fuelle(namen.reduce((t, n) => neutralisiere(t, n), text), buchungVon(z, fall.buchungId).gast, wohnungVon(z, fall.wohnungId).name));
  for (const fall of offeneFaelle) {
    if (buchungVon(z, fall.buchungId).ausgecheckt) {
      schliesseFall(z, u, fall, fall.notfall ? 'notfall' : 'mit_mensch');
      continue;
    }
    sage(z, u, fall.buchungId, { von: 'team', name, text: fuer(loesung.gastText, fall), schritte: loesung.art === 'anleitung' ? loesung.schritte.map((s) => fuer(s, fall)) : undefined, ticketId: t.id, fallId: fall.id });
    if (loesung.art === 'anleitung' && !fall.notfall) {
      fall.status = 'wartet_auf_rueckmeldung';
      macheAktiv(z, u, fall);
      sage(z, u, fall.buchungId, { von: 'agent', text: 'Sag mir kurz, ob es geholfen hat.', fallId: fall.id });
    } else schliesseFall(z, u, fall, fall.notfall ? 'notfall' : 'mit_mensch');
  }

  // Lernen: nur aus Gast-Tickets, nie aus Notfällen, und nicht, wenn eine Regel das Ticket schon richtig zugewiesen hat.
  const fall = t.fallIds[0] ? fallVon(z, t.fallIds[0]) : undefined;
  // ... und nicht ohne Text für den Gast (Gast schon abgereist, nur abgehakt): daraus lässt sich keine Antwort lernen.
  if (!fall || fall.notfall || t.art !== 'gast' || t.vonRegel || !loesung.gastText) return undefined;
  let fuerRegel = loesung;
  try {
    const sauber = await u.verallgemeinere?.({ fallText: fall.text, schritte: loesung.schritte, gastText: loesung.gastText });
    const schritte = Array.isArray(sauber?.schritte) ? sauber.schritte.filter((x) => typeof x === 'string' && x.trim()) : [];
    // Der Fall kommt vom Gast und zählt nicht als Quelle: Was nur dort steht, darf nicht in die Regel für alle Gäste.
    const treu = (t: string) => schritte.length === loesung.schritte.length && !bringtNeues([...loesung.schritte, loesung.gastText], [...schritte, t], [LINK, ZAHL]);
    if (typeof sauber?.gastText === 'string' && sauber.gastText.trim() && schritte.length && treu(sauber.gastText)) fuerRegel = { ...loesung, schritte, gastText: sauber.gastText };
  } catch {
    // ohne Sprachmodell bleibt der Text des Mitarbeiters, nur ohne Namen
  }
  return schlageVor(z, u, t, fall, fuerRegel, name);
}

// Das Ticket kam aus einer gelernten Team-Zuweisung und wurde dort gelöst: Die Regel lag richtig.
function zuweisungLagRichtig(z: Zustand, u: Umgebung, t: Ticket): void {
  if (!t.vonRegel) return;
  const a = fallVon(z, t.vonRegel.fallId).anwendungen.find((x) => x.regelId === t.vonRegel!.regelId && x.ausgang === 'offen');
  if (a) meldeAusgang(z, u, a, 'geholfen');
}

// Der Mensch gibt eine Regel frei, bei der der Agent unsicher war. Das Ergebnis zählt für das Vertrauen der Regel.
export async function regelFreigeben(z: Zustand, u: Umgebung, ticketId: string, regelId: string, person: string): Promise<void> {
  const name = mensch(person);
  const t = ticketVon(z, ticketId);
  if (tickets.erledigt(t) || t.status === 'blockiert') throw new Regelverstoss(`Ticket ${ticketId} lässt sich gerade nicht lösen`);
  // Ein Notfall endet nur durch einen Menschen, nie durch eine gelernte Regel.
  if (t.art !== 'gast') throw new Regelverstoss(`Ticket ${ticketId} ist kein Gast-Anliegen. Bitte von Hand lösen.`);
  const offen = t.fallIds.map((id) => fallVon(z, id)).filter((f) => f.status !== 'geschlossen');
  const fall = offen[0];
  if (offen.length !== 1 || fall.status !== 'beim_team') throw new Regelverstoss(offen.length > 1 ? `Ticket ${ticketId} betrifft mehrere Gäste. Bitte von Hand lösen.` : `Ticket ${ticketId} hat keinen offenen Fall`);
  if (fall.notfall) throw new Regelverstoss(`Ticket ${ticketId} gehört zu einem Notfall. Bitte von Hand lösen.`);
  // Abgereist: Niemand kann mehr „Hat es geholfen?“ beantworten, der Fall bliebe für immer offen.
  if (buchungVon(z, fall.buchungId).ausgecheckt) throw new Regelverstoss('Der Gast ist schon abgereist. Bitte das Ticket von Hand lösen.');
  const regel = regelVon(z, regelId);
  if (regel.status === 'stillgelegt') throw new Regelverstoss(`Regel ${regelId} ist stillgelegt`);
  if (!passung(regel, fall.merkmale, wohnungVon(z, fall.wohnungId)).passt) throw new Regelverstoss(`Regel ${regelId} passt nicht auf diesen Fall`);
  if (regel.schritte.some((s) => s.art === 'ticket')) throw new Regelverstoss(`Regel ${regelId} weist nur ein Team zu. Bitte das Ticket dort lösen.`);
  await wendeAn(z, u, fall, regel, name);
  zuweisungLagRichtig(z, u, t);
}

// Ein Mensch gibt das Ticket an ein anderes Team. Kam die Zuweisung aus einer Regel, war die Regel falsch.
export function teamWechsel(z: Zustand, u: Umgebung, ticketId: string, team: Team, person: string): Ticket {
  const name = mensch(person);
  const t = ticketVon(z, ticketId);
  const vorher = tickets.wechsleTeam(z, u, ticketId, team, name);
  if (t.vonRegel && vorher !== team) {
    const a = fallVon(z, t.vonRegel.fallId).anwendungen.find((x) => x.regelId === t.vonRegel!.regelId && x.ausgang === 'offen');
    if (a) meldeAusgang(z, u, a, 'nicht_geholfen');
    z.regeln.find((r) => r.id === t.vonRegel!.regelId)?.verlauf.push({ um: stempel(u), text: `${name} hat Ticket ${t.id} von ${tickets.TEAMS[vorher]} an ${tickets.TEAMS[team]} gegeben: Zuweisung war falsch` });
    t.vonRegel = undefined;
  }
  return t;
}

export function agentUeberstimmen(z: Zustand, u: Umgebung, fallId: string, person: string, art: 'ausnahme' | 'pruefung'): Ticket {
  const name = mensch(person);
  const fall = fallVon(z, fallId);
  const regel = ueberstimme(z, u, fall, name, art);
  const buchung = buchungVon(z, fall.buchungId);
  const wohnung = wohnungVon(z, fall.wohnungId);
  fall.protokoll.push({ um: stempel(u), art: 'ueberstimmt', begruendung: [`${name} überstimmt den Agenten: ${art === 'ausnahme' ? 'Ausnahme für diese Wohnung' : 'Regel zurück in die Prüfung'}.`] });
  const g = gespraech(z, fall.buchungId);
  if (g.aktiverFallId === fall.id) g.aktiverFallId = undefined;
  fall.status = 'beim_team';
  fall.ergebnis = undefined;
  fall.geschlossenUm = undefined;
  let t = fall.ticketId ? ticketVon(z, fall.ticketId) : undefined;
  if (t) t.vonRegel = undefined; // die Zuweisung war falsch: Aus der Lösung des Menschen darf wieder gelernt werden
  // Ist zum selben Gerät schon ein Ticket dieser Buchung offen, kommt der Fall dorthin: kein zweites Ticket, kein altes wieder auf.
  const offen = !t || tickets.erledigt(t) ? tickets.findeTicketDerBuchung(z, buchung.id, fall.merkmale) : undefined;
  if (offen && fall.merkmale.geraet) {
    tickets.haengeFallAn(u, offen, fall.id, `${name} überstimmt den Agenten im Fall ${fall.id}. Der Fall gehört zum selben Gerät und kommt dazu`);
    fall.ticketId = (t = offen).id;
  } else if (t?.status === 'geloest') {
    tickets.oeffneWieder(z, u, t.id, name, `${name} überstimmt den Agenten`);
  }
  if (!t || t.status === 'hinfaellig') {
    t = tickets.neuesTicket(z, u, { titel: `${benenne(fall.merkmale, wohnung)}: ${wohnung.name}`, art: 'gast', team: regel.team, umfang: buchung.ausgecheckt ? { art: 'wohnung', wohnungIds: [wohnung.id] } : { art: 'buchung', buchungId: buchung.id, wohnungIds: [wohnung.id] }, fallIds: [fall.id], merkmale: fall.merkmale, grund: `${name} hat den Agenten überstimmt (Regel ${regel.id}).` }, name);
    fall.ticketId = t.id;
  }
  if (!buchung.ausgecheckt) sage(z, u, fall.buchungId, { von: 'agent', text: 'Kurze Korrektur: Bitte warte mit den Schritten von eben. Jemand aus dem Team meldet sich gleich hier bei dir.', ticketId: t.id, fallId: fall.id });
  return t;
}

// Ein hinfälliges Ticket hat keine Lösung. Seine offenen Fälle enden ohne Wertung, offene Regel-Anwendungen zählen nicht.
function beendeFaelle(z: Zustand, u: Umgebung, t: Ticket): void {
  for (const id of t.fallIds) {
    const fall = fallVon(z, id);
    if (fall.status === 'geschlossen') continue;
    for (const a of fall.anwendungen) meldeAusgang(z, u, a, 'abgebrochen');
    schliesseFall(z, u, fall, fall.notfall ? 'notfall' : undefined);
  }
}

// Ein Mensch schließt ein Ticket ohne Lösung (doppelt gemeldet, Fehlalarm).
export function ticketVerwerfen(z: Zustand, u: Umgebung, ticketId: string, person: string, grund: string): Ticket {
  const name = mensch(person);
  const vorher = ticketVon(z, ticketId);
  // Sonst wäre die Wohnung ohne Reinigung frei. Wer den Wechsel abbrechen will, verwirft zuerst die Freigabe.
  if (vorher.art === 'reinigung' && !tickets.erledigt(vorher) && z.tickets.some((f) => f.art === 'freigabe' && !tickets.erledigt(f) && f.haengtAbVon.includes(vorher.id))) throw new Regelverstoss('Auf die Endreinigung wartet die Freigabe der Wohnung. Verwirf zuerst die Freigabe.');
  const offen = vorher.fallIds.map((id) => fallVon(z, id)).filter((f) => f.status !== 'geschlossen');
  const t = tickets.macheHinfaellig(z, u, ticketId, name, `verworfen von ${name}: ${String(grund ?? '').trim() || 'ohne Angabe'}`);
  beendeFaelle(z, u, t);
  for (const fall of offen) if (!buchungVon(z, fall.buchungId).ausgecheckt) sage(z, u, fall.buchungId, { von: 'agent', text: 'Kurze Info: Unser Team hat dein Anliegen geschlossen. Wenn es doch noch besteht, schreib mir einfach.', ticketId: t.id, fallId: fall.id });
  return t;
}

// ---------- Ereignisse ----------

// Check-out: Tickets ordnen sich neu (Reinigung, Freigabe, Mängel), und die Wohnung geht aus: alle Steckdosen ab.
export async function gastCheckout(z: Zustand, u: Umgebung, buchungId: string): Promise<Ticket[]> {
  const buchung = buchungVon(z, buchungId);
  if (buchung.ausgecheckt) return []; // war schon ausgecheckt
  // Wer auscheckt, muss wirklich da sein (dieselbe Sicht wie die Team-Ansicht), sonst ginge auch der Folgegast vor seiner Anreise.
  const da = belegung(z, buchung.wohnungId, u.jetzt()).gastDa;
  if (da?.buchungId !== buchungId) throw new Regelverstoss(`${buchung.gast} ist noch nicht eingezogen${da ? `, in der Wohnung ist ${da.gast}` : ''}.`);
  const geaendert = tickets.checkout(z, u, buchungId);
  for (const fall of z.faelle) {
    if (fall.buchungId !== buchungId || (fall.status !== 'wartet_auf_angabe' && fall.status !== 'wartet_auf_rueckmeldung')) continue;
    for (const a of fall.anwendungen) meldeAusgang(z, u, a, 'abgebrochen'); // Gast ist weg, Ausgang unbekannt: zählt weder als Erfolg noch als Fehlschlag
    schliesseFall(z, u, fall, fall.ticketId ? 'mit_mensch' : undefined);
  }
  for (const t of geaendert) if (t.status === 'hinfaellig') beendeFaelle(z, u, t); // mit der Abreise erledigt
  const g = gespraech(z, buchungId);
  g.uebernommenVon = undefined;

  const wohnung = wohnungVon(z, buchung.wohnungId);
  const aus: string[] = [];
  const stumm: string[] = [];
  const sperre = schaltsperre(z, wohnung.id);
  const reinigung = geaendert.find((t) => t.art === 'reinigung');
  if (sperre && reinigung) tickets.notiz(u, reinigung, 'System', `automatisch: Wohnung nicht abgeschaltet, dort ist ein Notfall offen. ${sperre}`);
  if (sperre) return geaendert;
  for (const d of wohnung.steckdosen) ((await schalte(z, u, wohnung, d.geraet, 'aus')) ? aus : stumm).push(d.geraet === 'licht' ? 'Licht' : 'Router');
  if (reinigung && wohnung.steckdosen.length) tickets.notiz(u, reinigung, 'System', `automatisch: Wohnung abgeschaltet${aus.length ? ` (${aus.join(', ')} aus)` : ''}${stumm.length ? `. Nicht erreichbar: ${stumm.join(', ')}` : ''}`);
  return geaendert;
}

// ---------- Mithören: ein Mensch übernimmt das Gespräch ----------

export function gespraechUebernehmen(z: Zustand, u: Umgebung, buchungId: string, person: string): Gespraech {
  const name = mensch(person);
  const buchung = buchungVon(z, buchungId);
  if (buchung.ausgecheckt) throw new Regelverstoss(`${buchung.gast} ist schon ausgecheckt.`);
  const g = gespraech(z, buchungId);
  if (g.uebernommenVon === name) return g;
  g.uebernommenVon = name;
  sage(z, u, buchungId, { von: 'agent', text: 'Jemand aus unserem Team ist jetzt direkt im Gespräch und antwortet dir hier.' });
  return g;
}

export function gespraechZurueckgeben(z: Zustand, u: Umgebung, buchungId: string, person: string): Gespraech {
  const name = mensch(person);
  const g = z.gespraeche[buchungVon(z, buchungId).id];
  if (!g?.uebernommenVon) throw new Regelverstoss('Dieses Gespräch führt gerade der Agent.');
  if (g.uebernommenVon !== name) throw new Regelverstoss(`Das Gespräch führt gerade ${g.uebernommenVon}. Erst übernehmen, dann zurückgeben.`);
  g.uebernommenVon = undefined;
  g.gehoert = undefined;
  sage(z, u, buchungId, { von: 'agent', text: 'Ich bin wieder für dich da. Wenn noch etwas ist, schreib mir einfach.' });
  return g;
}

// Der Mensch antwortet dem Gast direkt. Nur wer übernommen hat, schreibt.
export function teamSchreibt(z: Zustand, u: Umgebung, buchungId: string, person: string, roh: string): void {
  const name = mensch(person);
  const text = String(roh ?? '').trim().slice(0, 1000);
  if (!text) throw new Regelverstoss('Die Nachricht ist leer.');
  const g = z.gespraeche[buchungVon(z, buchungId).id];
  if (g?.uebernommenVon !== name) throw new Regelverstoss(g?.uebernommenVon ? `Das Gespräch führt gerade ${g.uebernommenVon}.` : 'Erst das Gespräch übernehmen, dann schreiben.');
  sage(z, u, buchungId, { von: 'team', name, text });
}

// ---------- Sprache ----------

// Antworten an Gäste, die nicht deutsch schreiben, bekommen eine Übersetzung dazu. Das Original bleibt, die Regeln bleiben deutsch.
// Feste Notfalltexte werden nie maschinell übersetzt. Schlägt die Übersetzung fehl, sieht der Gast das Deutsche.
export async function uebersetzeOffenes(z: Zustand, u: Umgebung): Promise<number> {
  if (!u.uebersetze) return 0;
  let fertig = 0;
  for (const g of Object.values(z.gespraeche)) {
    if (!g.sprache || g.sprache === 'de') continue;
    const offen = g.nachrichten.slice(-8).filter((n) => n.von !== 'gast' && !n.notfall && n.fremd?.sprache !== g.sprache && n.fremdVerworfen !== g.sprache);
    if (!offen.length) continue;
    const texte = offen.flatMap((n) => [n.text, ...(n.schritte ?? [])]);
    let aus: string[] | null = null;
    try {
      aus = await u.uebersetze({ sprache: g.sprache, texte });
    } catch {
      aus = null;
    }
    if (!Array.isArray(aus) || aus.length !== texte.length || !aus.every((t) => typeof t === 'string' && t.trim())) continue;
    let i = 0;
    for (const n of offen) {
      const ein = [n.text, ...(n.schritte ?? [])];
      const teil = aus.slice(i, (i += ein.length)).map((t) => t.trim());
      // Neuer Link oder neue Zahl (Telefonnummer, Code): Diese Nachricht bleibt deutsch und wird nicht bei jedem POST neu angefragt.
      if (bringtNeues(ein, teil, [LINK, ZAHL])) {
        n.fremdVerworfen = g.sprache;
        continue;
      }
      n.fremd = { sprache: g.sprache, text: teil[0].slice(0, 2000), ...(n.schritte ? { schritte: teil.slice(1).map((t) => t.slice(0, 1000)) } : {}) };
      fertig++;
    }
  }
  return fertig;
}

export const reinigungFertig = tickets.reinigungFertig;
