// Liest aus einer Gastnachricht heraus, worum es geht. Rein über Wortlisten, ohne Netz.
// Gemini darf das Ergebnis ergänzen (ergaenze), aber nie einen Notfall wegnehmen.
import type { Erkennung, Klasse, Merkmale, NotfallArt, Schaltaktion, Schaltgeraet } from './typen.ts';

export function norm(text: string): string {
  return text
    .normalize('NFC') // "u" + Trema (macOS, Diktat) wird ein "ü", sonst bleibt nur "u"
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/\p{M}/gu, '') // nach den Umlauten: übrige Akzente und kombinierende Zeichen fallen weg, statt das Wort zu zerreißen
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// [Schlüssel, Anzeige, Muster]. Kurze Wörter brauchen \b am Ende, lange dürfen Wortanfang sein (Komposita).
const GERAETE: [string, string, RegExp][] = [
  ['spuelmaschine', 'Spülmaschine', /\b(spuelmaschine|geschirrspueler|dishwasher)/],
  ['waschmaschine', 'Waschmaschine', /\b(waschmaschine|washing machine|washer\b)/],
  ['trockner', 'Trockner', /\b(trockner|waeschetrockner|dryer\b)/],
  ['therme', 'Therme', /\b(therme|gastherme|boiler|durchlauferhitzer|warmwasser|warmes wasser|hot water)/],
  ['heizung', 'Heizung', /\b(heizung|heizkoerper|heating|radiator)/],
  ['kuehlschrank', 'Kühlschrank', /\b(kuehlschrank|gefrierfach|gefrierschrank|fridge|freezer)/],
  ['herd', 'Herd', /\b(herd\b|kochfeld|ceranfeld|induktionsfeld|herdplatte|stove|hob\b)/],
  ['backofen', 'Backofen', /\b(backofen|ofen\b|oven\b)/],
  ['fernseher', 'Fernseher', /\b(fernseher|tv\b|television|smart-tv)/],
  ['router', 'Router', /\b(router|wlan|wifi|wi-fi|internet|fritzbox)/],
  ['rauchmelder', 'Rauchmelder', /\b(rauchmelder|rauchwarnmelder|smoke detector|smoke alarm)/],
  ['tuerschloss', 'Türschloss', /\b(tuerschloss|schluesselbox|schluesselkasten|keybox|lockbox|tuercode|schluessel|haustuer|wohnungstuer|key\b)/],
  ['licht', 'Licht', /\b(licht\b|lampe|gluehbirne|birne\b|deckenleuchte|light\b|lamp\b)/],
  ['klimaanlage', 'Klimaanlage', /\b(klimaanlage|klimageraet|air conditioning|aircon)/],
  ['dusche', 'Dusche', /\b(dusche|duschkopf|shower)/],
  ['toilette', 'Toilette', /\b(toilette(?!npapier)|wc\b|klo\b|spuelkasten|toilet\b(?! paper))/],
  ['waschbecken', 'Waschbecken', /\b(waschbecken|spuele\b|wasserhahn|armatur|sink\b|tap\b|faucet)/],
  ['kaffeemaschine', 'Kaffeemaschine', /\b(kaffeemaschine|kaffeeautomat|coffee machine|nespresso)/],
  ['mikrowelle', 'Mikrowelle', /\b(mikrowelle|microwave)/],
  ['fenster', 'Fenster', /\b(fenster|rollladen|rolladen|jalousie|window|blinds)/],
];

const SYMPTOME: [string, string, RegExp][] = [
  ['blinkt', 'blinkt', /\b(blinkt|blinken|flackert|blinking|flashing)/],
  ['piept', 'piept', /\b(piept|piepen|piepst|piepsen|beep)/],
  ['tropft', 'tropft', /\b(tropft|tropfen|leckt|undicht|leak|drip)/],
  ['feucht', 'feucht', /\b(feucht|nass\b|wet\b|pfuetze)/],
  ['laut', 'macht Geräusche', /\b(laut\b|geraeusch|brummt|rattert|klappert|quietscht|noise|loud)/],
  ['riecht', 'riecht', /\b(riecht|stinkt|geruch|smell)/],
  ['kalt', 'bleibt kalt', /\b(eiskalt|ice cold|freezing|kalt|nicht warm|wird nicht warm|cold)/],
  ['kein_warmwasser', 'kein warmes Wasser', /\b(kein warmes wasser|kein warmwasser|wasser (wird|ist) (nicht warm|kalt)|no hot water)/],
  ['geht_nicht_an', 'geht nicht an', /\b(geht (\w+ ){0,3}nicht (mehr )?an\b|startet nicht|springt nicht an|reagiert nicht|won t start|not turning on|won t turn on)/],
  ['geht_nicht', 'geht nicht', /\b(geht (\w+ ){0,4}nicht\b|funktioniert (\w+ ){0,4}nicht\b|kaputt|defekt|ausgefallen|kein internet|keine verbindung|not working|broken|doesn t work)/],
  ['verstopft', 'läuft nicht ab', /\b(verstopf|laeuft nicht ab|pumpt nicht ab|wasser steht|clogged|blocked)/],
  ['klemmt', 'klemmt', /\b(klemmt|geht nicht auf|laesst sich nicht oeffnen|stuck|jammed)/],
  ['kein_bild', 'kein Bild', /\b(kein bild|bleibt schwarz|kein signal|no picture|no signal)/],
  ['langsam', 'langsam', /\b(langsam|slow)/],
  // Themen ohne Gerät. Ohne sie wäre "später auschecken" und "Rechnung" derselbe Auslöser.
  ['handtuecher', 'Handtücher', /\b(handtuch|handtuecher|towels?\b)/],
  ['bettwaesche', 'Bettwäsche', /\b(bettwaesche|bettzeug|bed linen)/],
  ['toilettenpapier', 'Toilettenpapier', /\b(toilettenpapier|klopapier|toilet paper)/],
  ['spaeter_auschecken', 'später auschecken', /\b(late check-?out|spaeter (auschecken|abreisen)|laenger bleiben)/],
  ['frueher_einchecken', 'früher einchecken', /\b(early check-?in|frueher (einchecken|anreisen))/],
  ['rechnung', 'Rechnung', /\b(rechnung|quittung|invoice|receipt)/],
  ['verlaengern', 'verlängern', /\b(verlaenger|extend)/],
  ['stornieren', 'stornieren', /\b(stornier|cancel)/],
];

const KLASSEN: [Klasse, string, RegExp | null][] = [
  ['geraet', 'Gerät', null],
  ['wlan', 'WLAN', null],
  ['zugang', 'Zugang', null],
  ['sauberkeit', 'Sauberkeit', /\b(dreckig|schmutzig|nicht geputzt|nicht sauber|ungeputzt|haare im|staubig|dirty|not clean)/],
  ['ausstattung', 'Ausstattung fehlt', /\b(handtuch|handtuecher|bettwaesche|toilettenpapier|klopapier|kissen fehl|decke fehl|towels?\b|bed linen|bettzeug|toilet paper)/],
  ['laerm', 'Lärm', /\b(laerm|krach|party|nachbarn sind laut|zu laut|noise|noisy)/],
  ['buchung', 'Buchung', /\b(late check-?out|spaeter auschecken|frueher einchecken|early check-?in|laenger bleiben|verlaenger|rechnung|quittung|stornier|invoice|receipt|extend (my|our|the) (stay|booking)|cancel (my|our|the) (stay|booking))/],
  ['unbekannt', 'unbekannt', null],
];
const KLASSE_VON_GERAET: Record<string, Klasse> = { router: 'wlan', tuerschloss: 'zugang' };

const MARKEN: Record<string, string> = {
  bosch: 'Bosch', siemens: 'Siemens', miele: 'Miele', aeg: 'AEG', bauknecht: 'Bauknecht', samsung: 'Samsung',
  lg: 'LG', beko: 'Beko', neff: 'Neff', vaillant: 'Vaillant', viessmann: 'Viessmann', junkers: 'Junkers',
  buderus: 'Buderus', philips: 'Philips', delonghi: 'DeLonghi', grundig: 'Grundig', sony: 'Sony', avm: 'AVM',
};
const MARKEN_MUSTER = new RegExp(`\\b(${Object.keys(MARKEN).join('|')})\\b`);

// Notfälle. Lieber einmal zu oft als einmal zu wenig, aber "Licht brennt nicht" ist keiner.
const NOTFAELLE: [NotfallArt, RegExp][] = [
  ['gas', /\b(gasgeruch|gasleck|gas tritt aus|gas stroemt|gas riecht|gas leak|smells? (of |like )?gas|rieche (\w+ ){0,2}gas|geruch nach gas)\b|\b(riecht|stinkt)\s+(\w+\s+){0,3}nach gas\b/],
  [
    'feuer',
    /\b(feuer\b|flammen|qualm|es raucht|raucht es|verraucht|(?<!kalte[mnr]? )rauch\b|fire\b(?! (tv|stick|tablet|hd|cube))|(there is|there s|i see|i smell|we smell|lots of|full of|so much) smoke\b|smoke (is )?(coming|everywhere))|rauchmelder.*\b(alarm|heult|schrillt|geht los|loest aus)|\b(alarm|heult|schrillt)\b.*rauchmelder/,
  ],
  [
    'wasser',
    // Decke oder Wand zählen nur mit "aus der", "von der", "durch die": "eine zweite Decke" und "Wasser" im selben Satz ist kein Notfall.
    /\b((aus|von) der|durch die) (decke|wand)\b.{0,40}\bwasser\b|\bwasser\b.{0,40}\b((aus|von) der|durch die) (decke|wand)\b|\b(tropft|laeuft|rinnt|kommt) (\w+ ){0,2}((aus|von) der|durch die) decke\b|\b((aus|von) der|an der|durch die) (decke|wand) (\w+ ){0,2}(tropft|laeuft|rinnt)\b|\b(wasserschaden|rohrbruch|rohr (ist |war )?(geplatzt|gebrochen|gerissen)|geplatzte\w* rohr|ueberschwemm|ueberflut|unter wasser|wasser laeuft (ueberall |staendig )?(aus|raus|ueber)\b|laeuft (das |viel |ueberall )?wasser (aus|raus|heraus)\b|wasser spritzt|flood|burst pipe|pipe (has |is )?burst|ceiling (is )?(leaking|dripping)|water (is )?(pouring|gushing|(coming|leaking|dripping|running) (\w+ ){0,2}(through|from) the (ceiling|wall)))/,
  ],
  [
    'strom',
    /\b(stromschlag|funken|schmort|verschmort|schmorgeruch|kokelt|riecht verbrannt|steckdose (ist |wird )?(heiss|schwarz)|kabel (brennt|schmilzt)|stromausfall|kein strom\b|ganze wohnung (hat keinen|ohne) strom|electric shock|sparks|power outage|no power\b(?! (adapter|cable|cord|strip|outlet|bank|plug|socket|supply)))/,
  ],
];
const BRENNT = /\bbrenn(t|en)\b/;
const BRENNT_HARMLOS = /\b(licht|lampe|birne|gluehbirne|leuchte|kerze)\w*\s+(\w+\s+){0,2}brenn|\bbrenn(t|en)\s+(\w+\s+){0,3}(licht|lampe|birne|gluehbirne|leuchte|kerze)|\bbrenn(t|en) (nicht|durch)\b/;

function notfall(n: string): NotfallArt | undefined {
  for (const [art, muster] of NOTFAELLE) if (muster.test(n)) return art;
  if (BRENNT.test(n) && !BRENNT_HARMLOS.test(n)) return 'feuer';
  return undefined;
}

function fehlercode(n: string): string | undefined {
  // "E24", "E 24", "F-28", auch nach einer Zahl ("Wohnung 3 E24"). Andere Buchstaben nur direkt an der Zahl und nicht nach einer Zahl, sonst wird aus "noch 1 h20" ein Code.
  const m = /\b(?:([ef])[ -]?|(?<!\d )([hlupc]))(\d{1,3})\b/.exec(n);
  if (m) return ((m[1] ?? m[2]) + m[3]).toUpperCase();
  // Eine nackte Zahl nur nach "Fehler". "Code 482" ist meist der Türcode.
  const z = /\b(?:fehlercode|fehler|error code|error|stoerung)\s*(?:nr|nummer|code)?\s*(\d{1,3})\b/.exec(n);
  return z ? z[1] : undefined;
}

function befehl(n: string): { geraet: Schaltgeraet; aktion: Schaltaktion } | undefined {
  // "Der Router-Neustart hat nicht geholfen" ist ein Bericht, kein Auftrag.
  const bericht = /\b(nicht|nichts|kein|keine|schon|bereits|hab|habe|hat|hatte|geholfen|not|didn t|already)\b/.test(n);
  if (!bericht && /\b(router|wlan|wifi)\b.*\b(neu ?start|neustarten|restart|reboot)|\b(starte|restart)\b.*\b(router|wlan)\b.*\bneu\b/.test(n))
    return { geraet: 'router', aktion: 'neustart' };
  if (!/\b(licht|lampe|light|lamp|lights)\b/.test(n)) return undefined;
  if (/\b(nicht|kein|keine|kaputt|defekt|flackert|not|broken)\b/.test(n)) return undefined; // das ist ein Problem, kein Befehl
  const aus = /\b(aus|ausmachen|ausschalten|off)\b/.test(n);
  const an = /\b(an|ein|anmachen|einschalten|anschalten|on)\b/.test(n);
  if (aus === an) return undefined;
  const bittet = /\b(mach|mache|schalt|schalte|bitte|kannst|koenntest|turn|switch|ausmachen|ausschalten|anmachen|einschalten|anschalten)\b/.test(n);
  if (!bittet && n.split(' ').length > 3) return undefined;
  return { geraet: 'licht', aktion: aus ? 'aus' : 'an' };
}

const NEIN = /\b(nein\b|noe\b|nee\b|leider nicht|immer noch|bringt nichts|nichts gebracht|nichts (geht|laeuft|klappt|funktioniert)|no\b|still not|didn t|doesn t)/;
// Ein "nicht" direkt am Ja-Wort dreht es um: "hat nicht funktioniert", "not fixed", "geht immer noch nicht".
const VERNEINT = /\b(nicht|nichts|not)\s+(\w+\s+){0,2}(funktioniert|geholfen|geklappt|geloest|behoben|besser|works?|working|fixed|solved|better)\b|\b(funktioniert|klappt|geht|laeuft|works?|working)\s+(\w+\s+){0,3}(nicht|not)\b/;
const JA = /\b(ja|jap|jo|jawohl|yes|yep|geht wieder|laeuft wieder|funktioniert|hat geholfen|geholfen|klappt|geloest|hat geklappt|works|fixed|perfekt|super)\b/;
const STARK = /\b(tropft|laeuft aus|nass\b|ueberall|schlimmer|dringend|sofort|staerker|pfuetze|spritzt|urgent|worse)/;
const SCHWACH = /\b(immer noch|wann kommt|warte|dauert|noch niemand|keiner da|schon lange|still waiting)/;
const GRUSS = /^(hallo|hi|hey|guten (tag|morgen|abend)|moin|danke|dankeschoen|vielen dank|thanks|thank you|ok|okay|alles klar|super|top)\b/;

export function erkenneLexikon(text: string): Erkennung {
  const n = norm(text);
  let geraet: string | undefined;
  let stelle = Infinity;
  for (const [key, , muster] of GERAETE) {
    const m = muster.exec(n);
    if (m && m.index < stelle) [geraet, stelle] = [key, m.index]; // das zuerst genannte Gerät zählt
  }
  let symptome = SYMPTOME.filter(([, , muster]) => muster.test(n)).map(([key]) => key);
  if (symptome.includes('geht_nicht_an')) symptome = symptome.filter((s) => s !== 'geht_nicht');
  // "Dusche eiskalt" und "kein warmes Wasser" sind derselbe Fall: das Warmwasser fehlt. Eine Form, damit eine Regel beide trifft.
  if ((geraet === 'dusche' || geraet === 'waschbecken') && symptome.includes('kalt')) [geraet, symptome] = ['therme', [...symptome, 'kein_warmwasser']];
  if (symptome.includes('kein_warmwasser')) symptome = symptome.filter((s) => s !== 'kalt');
  let klasse: Klasse = 'unbekannt';
  if (geraet) klasse = KLASSE_VON_GERAET[geraet] ?? 'geraet';
  else for (const [k, , muster] of KLASSEN) if (muster?.test(n)) { klasse = k; break; }
  const marke = MARKEN_MUSTER.exec(n)?.[1];
  const nein = NEIN.test(n) || VERNEINT.test(n);
  return {
    merkmale: saeubere({ klasse, geraet, fehlercode: fehlercode(n), marke: marke && MARKEN[marke], symptome }),
    notfall: notfall(n),
    befehl: befehl(n),
    rueckmeldung: nein ? 'nein' : JA.test(n) ? 'ja' : undefined,
    verschlimmerung: STARK.test(n) ? 'stark' : SCHWACH.test(n) ? 'schwach' : undefined,
    gruss: GRUSS.test(n) && n.split(' ').length <= 4,
  };
}

// Einheitliche Form: Symptome sortiert und ohne Dopplungen, leere Felder weg.
export function saeubere(m: Merkmale): Merkmale {
  const sauber: Merkmale = { klasse: m.klasse, symptome: [...new Set(m.symptome)].sort() };
  if (m.geraet) sauber.geraet = m.geraet;
  if (m.fehlercode) sauber.fehlercode = m.fehlercode.toUpperCase().replace(/[\s-]/g, '');
  if (m.marke) sauber.marke = m.marke;
  return sauber;
}

// Lexikon hat Vorrang (Regex für Fehlercodes ist verlässlicher als ein Sprachmodell).
// Gemini füllt nur Lücken, und nur mit Wörtern aus unserem Vokabular.
export function ergaenze(basis: Merkmale, llm?: Partial<Merkmale> | null): Merkmale {
  if (!llm) return basis;
  const geraet = basis.geraet ?? (GERAETE.some(([k]) => k === llm.geraet) ? llm.geraet : undefined);
  const genannt = (Array.isArray(llm.symptome) ? llm.symptome : []).filter((s) => SYMPTOME.some(([k]) => k === s));
  // Zählt das Modell die halbe Liste auf (in echt gesehen: alle 22), ist das keine Lesung, sondern Rauschen. Dann zählt nur das Lexikon.
  const bekannt = genannt.length > 4 ? [] : genannt;
  let klasse = basis.klasse;
  if (klasse === 'unbekannt') {
    if (geraet) klasse = KLASSE_VON_GERAET[geraet] ?? 'geraet';
    else if (llm.klasse && KLASSEN.some(([k]) => k === llm.klasse)) klasse = llm.klasse;
  }
  return saeubere({
    klasse,
    geraet,
    fehlercode: basis.fehlercode ?? (typeof llm.fehlercode === 'string' && /^[A-Za-z]{0,2}[ -]?\d{1,3}$/.test(llm.fehlercode) ? llm.fehlercode : undefined),
    marke: basis.marke ?? (typeof llm.marke === 'string' && Object.hasOwn(MARKEN, norm(llm.marke)) ? MARKEN[norm(llm.marke)] : undefined), // hasOwn: "constructor" ist keine Marke
    symptome: [...basis.symptome, ...bekannt],
  });
}

export const VOKABULAR = {
  geraete: GERAETE.map(([key, name]) => ({ key, name })),
  symptome: SYMPTOME.map(([key, name]) => ({ key, name })),
  klassen: KLASSEN.map(([key, name]) => ({ key, name })),
  marken: Object.values(MARKEN),
};
const NAMEN = new Map<string, string>([
  ...GERAETE.map(([k, n]) => [k, n] as [string, string]),
  ...SYMPTOME.map(([k, n]) => [k, n] as [string, string]),
  ...KLASSEN.map(([k, n]) => [k as string, n] as [string, string]),
]);
export const nenne = (key: string): string => NAMEN.get(key) ?? key;

// "Spülmaschine (Bosch), Fehler E24" – so steht ein Auslöser überall in der Oberfläche.
export function beschreibe(m: Merkmale, marke?: string): string {
  const teile = [m.geraet ? nenne(m.geraet) + (marke ? ` (${marke})` : '') : nenne(m.klasse)];
  if (m.fehlercode) teile.push(`Fehler ${m.fehlercode}`);
  if (m.symptome.length) teile.push(m.symptome.map(nenne).join(' und '));
  return teile.join(', ');
}
