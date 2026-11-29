// Gasthilfe: ein Helpdesk in zwei Zonen. Links die Liste in fester Reihenfolge, rechts auf heller Fläche das Ausgewählte.
// Jede Ansicht zeigt zuerst nur Kopf, "Als Nächstes", die Meldung und genau eine Hauptaktion in Limette. Alles Weitere klappt erst auf Klick auf.
// Entschieden wird im Kern (src/kern); jede Aktion geht über ctx.tu.
import { esc, hole, melde, mit, setze, tag, uhr, zeit } from '/gemeinsam.js';
import { T, sprache } from '/team-sprache.js';
import { PLAENE } from '/team-grundriss.js';

let c = null; // der letzte ctx vom Rahmen
let wurzel = null;
let suche = '';
let ansicht = 'offen'; // was die Liste zeigt: offen | erledigt | wohnungen
let ansichtFuer = ''; // die Auswahl, nach der die Liste zuletzt umgeschaltet hat
const mehr = new Set(); // Tickets, bei denen "Abgeben oder schließen" offen ist
const auf = new Set(); // aufgeklappte Teile (Lösen, Mehr, Details), bleiben beim Neuzeichnen offen
const handbuch = {}; // Treffer je Ticket, bleiben beim Neuzeichnen stehen
const frisch = new Map(); // Zeilen, die sich ohne eigenen Klick geändert haben
let eigeneUm = 0; // was dieser Tab selbst gerade ausgelöst hat, wird nicht markiert
let spur = null;
let gezeigt = '';
let frischUhr = 0;
let gezeigtNachrichten = '';
let gezeigtGsp = '';
let zuletzt = ''; // was zuletzt gezeigt war, damit der Reiter dorthin zurückführt
const FRISCH_MS = 7000;

// Texte als Funktion, damit sie beim Umschalten der Sprache mitwechseln
const UMFANG = () => ({ buchung: T('Ein Gast', 'One guest'), wohnung: T('Die ganze Wohnung', 'The whole apartment'), mehrere: T('Mehrere Wohnungen im Haus', 'Several apartments in the building') });
const RUECK = () => ({ offen: T('steht noch aus', 'still pending'), geholfen: T('hat geholfen', 'it helped'), nicht_geholfen: T('hat nicht geholfen, keine Regel', "didn't help, no rule"), entfaellt: T('keine, jemand war vor Ort', 'none, someone was on site') });
const WAS = () => ({ neu: T('neue Regel', 'new rule'), zusammengefuehrt: T('zählt mit bei', 'counted toward'), ersetzt: T('ersetzt, neue Version von', 'replaces, new version of'), ausnahme: T('Ausnahme, neue Regel', 'exception, new rule'), erweitert: T('zusammengelegt in', 'merged into') });
const SCH = () => ({ licht: T('Licht', 'Light'), router: 'Router' });
const AKTION = () => ({ an: T('an', 'on'), aus: T('aus', 'off'), neustart: T('neu starten', 'restart') });
const DRING = () => ({ normal: 'normal', hoch: T('hoch', 'high'), dringend: T('dringend', 'urgent'), kritisch: T('kritisch', 'critical') });
const zit = (x) => T(`„${x}“`, `“${x}”`);
// Englische Seite: Gemini-Übersetzung der Gastnachricht, sonst undefined (Demo-Modus, deutsche Seite).
const uebersetzt = (n) => (sprache() === 'en' && n?.englisch) || undefined;
// Gastzitat im Ticket: die Übersetzung steckt an der gleichen Nachricht im Gespräch.
const zitat = (f, s) => {
  const en = uebersetzt(s.gespraeche.find((g) => g.buchungId === f.buchungId)?.nachrichten.find((n) => n.von === 'gast' && n.text === f.text));
  return en ? `<span title="${esc(f.text)}">${zit(esc(en))}</span>` : zit(esc(f.text));
};
const mal = (n) => T(`${n} mal`, n === 1 ? 'once' : `${n} times`);
const RANG = { kritisch: 0, dringend: 1, hoch: 2, normal: 3 };

// Vorlagen, damit auf der Bühne niemand tippen muss. Die Lösung bleibt die Entscheidung des Menschen.
const VORLAGEN = () => [
  { wenn: (m) => ['therme', 'heizung'].includes(m?.geraet) && !m.fehlercode && m.symptome?.includes('kein_warmwasser'), art: 'anleitung',
    schritte: T(['Am 28.11. tauscht die Hausverwaltung (HV Brandl) bis etwa 16 Uhr die Umwälzpumpe der Zentralheizung im Vorderhaus. Bis dahin gibt es dort kein Warmwasser und keine Heizung.', 'Danach wird das Wasser wieder warm. Das dauert etwa eine Minute, die Leitungen sind lang.'],
      ['On 28.11. the building management (HV Brandl) is replacing the circulation pump of the central heating in the front building, until about 4 pm. Until then there is no hot water and no heating there.', 'After that the water gets warm again. It takes about a minute, the pipes are long.']),
    text: (g) => T(`Hallo ${g}, im ganzen Vorderhaus sind Heizung und Warmwasser gerade aus, weil die Hausverwaltung die Pumpe tauscht. Das liegt nicht an deiner Wohnung.`, `Hi ${g}, heating and hot water are off in the whole front building right now because the building management is replacing the pump. It's not your apartment.`) },
  { wenn: (m) => m?.geraet === 'spuelmaschine' && m.fehlercode === 'E24', art: 'anleitung',
    schritte: T(['Maschine ausschalten und die Tür öffnen.', 'Das Sieb am Boden herausdrehen und unter fließendem Wasser ausspülen.', 'Sieb einsetzen, Tür schließen, Programm neu starten.'],
      ['Switch the machine off and open the door.', 'Unscrew the filter at the bottom and rinse it under running water.', 'Put the filter back, close the door, restart the program.']),
    text: (g) => T(`Hallo ${g}, E24 heißt bei Bosch: Das Wasser läuft nicht ab. Meist ist nur das Sieb zu.`, `Hi ${g}, on a Bosch E24 means the water isn't draining. Usually it's just a blocked filter.`) },
  { wenn: (m) => m?.geraet === 'waschmaschine' && m.fehlercode === 'E18', art: 'anleitung',
    schritte: T(['Maschine ausschalten.', 'Die kleine Klappe unten rechts öffnen und ein Handtuch davorlegen.', 'Den Drehverschluss langsam aufdrehen, Wasser ablaufen lassen, Flusen herausnehmen.', 'Verschluss fest zudrehen, Klappe zu, Programm neu starten.'],
      ['Switch the machine off.', 'Open the small flap at the bottom right and put a towel in front of it.', 'Slowly unscrew the cap, let the water drain out, remove the lint.', 'Screw the cap back on tightly, close the flap, restart the program.']),
    text: (g) => T(`Hallo ${g}, E18 heißt: Die Pumpe ist verstopft. Das lässt sich in fünf Minuten selbst beheben.`, `Hi ${g}, E18 means the pump is blocked. You can fix that yourself in five minutes.`) },
  { wenn: () => true, art: 'einsatz', schritte: [], text: (g) => T(`Hallo ${g}, das schauen wir uns vor Ort an. Jemand aus dem Team kommt heute vorbei und meldet sich vorher hier.`, `Hi ${g}, we'll take a look on site. Someone from the team will come by today and message you here first.`) },
];

// Entwarnung nach einem Notfall. Der Text bleibt die Entscheidung des Menschen, gelernt wird daraus nie etwas.
const ENTWARNUNG = {
  wasser: (g) => T(`Hallo ${g}, Entwarnung: Der Notdienst war da, die Leitung ist dicht und der Haupthahn wieder offen. Du kannst das Wasser normal benutzen.`, `Hi ${g}, all clear: the emergency plumber has been, the pipe is sealed and the main valve is open again. You can use the water as normal.`),
  gas: (g) => T(`Hallo ${g}, Entwarnung: Der Notdienst hat gemessen und gelüftet, es tritt kein Gas mehr aus. Du kannst wieder in die Wohnung. Die Therme bleibt aus, bis der Techniker sie freigibt.`, `Hi ${g}, all clear: the emergency service took readings and aired the place, no more gas is escaping. You can go back into the apartment. The boiler stays off until the technician signs it off.`),
  feuer: (g) => T(`Hallo ${g}, Entwarnung: Die Feuerwehr hat die Wohnung freigegeben, du kannst wieder hinein. Wir melden uns gleich wegen allem Weiteren.`, `Hi ${g}, all clear: the fire brigade has cleared the apartment, you can go back in. We'll be in touch shortly about everything else.`),
  strom: (g) => T(`Hallo ${g}, Entwarnung: Der Notdienst hat den defekten Stromkreis abgeschaltet. Der Rest der Wohnung hat wieder Strom und ist sicher.`, `Hi ${g}, all clear: the emergency electrician has switched off the faulty circuit. The rest of the apartment has power again and is safe.`),
};

const SMS = {
  gesendet: (x) => T(`Über Vonage gesendet um ${uhr(x.um)}.`, `Sent via Vonage at ${uhr(x.um)}.`),
  unterwegs: () => T('Wird gerade über Vonage gesendet.', 'Sending via Vonage now.'),
  fehler: (x) => T(`<b>Nicht angekommen:</b> ${esc(x.grund ?? 'Vonage hat nicht geantwortet')}. Bitte anrufen.`, `<b>Not delivered:</b> ${esc(x.grund ?? "Vonage didn't respond")}. Please call.`),
  attrappe: () => T(`Nicht gesendet, Attrappe (${c.stand.modus.demo ? 'Demo-Modus' : 'kein Vonage-Zugang'}).`, `Not sent, simulated (${c.stand.modus.demo ? 'demo mode' : 'no Vonage access'}).`),
};

const dauer = (min) => (min == null ? '' : min < 90 ? `${min} min` : min < 2880 ? T(`${Math.round(min / 60)} Std.`, `${Math.round(min / 60)} h`) : T(`${Math.round(min / 1440)} Tage`, `${Math.round(min / 1440)} days`));
const sicher = (url) => /^https?:\/\//i.test(url ?? ''); // Treffer kommen von außen, nur echte Webadressen verlinken
const quelle = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
const vorname = (n) => String(n ?? '').split(' ')[0];
const zu = (t) => t.status === 'geloest' || t.status === 'hinfaellig';
const L = (pfad) => c.link(pfad);
// {gast} und {wohnung} sind Platzhalter in gelernten Texten; lesbar zeigen statt in Klammern
const platz = (text) => esc(text).replaceAll('{gast}', `<i class="platz">${T('Vorname', 'First name')}</i>`).replaceAll('{wohnung}', `<i class="platz">${T('Wohnung', 'Apartment')}</i>`);
const schritt = (x) => x.art === 'anleitung' ? platz(x.text)
  : x.art === 'schalten' ? `<span class="grau">${T('Schaltet:', 'Switches:')}</span> ${x.geraet === 'router' ? 'Router' : SCH().licht} ${AKTION()[x.aktion] ?? esc(x.aktion)}`
  : `<span class="grau">Ticket:</span> ${esc(x.titel)}`;
const liste = (zeilen) => (zeilen.length ? `<ol class="gh-ol">${zeilen.map((z) => `<li>${z}</li>`).join('')}</ol>` : `<span class="grau">${T('keine Schritte', 'no steps')}</span>`);

const I = {
  suche: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
};

// ---------- Zustände in Worten ----------

function ticketStand(t) {
  if (t.status === 'in_arbeit') return t.bearbeiter === c.ich ? T('du bist dran', "you're on it") : T(`${esc(t.bearbeiter)} ist dran`, `${esc(t.bearbeiter)} is on it`);
  if (t.status === 'blockiert') return `${T('wartet auf', 'waiting for')} ${t.vorgaenger.filter((v) => !v.erledigt).map((v) => v.id).join(', ')}`;
  return { offen: T('niemand dran', 'nobody on it'), geloest: T('gelöst', 'solved'), hinfaellig: T('ohne Lösung geschlossen', 'closed without a fix') }[t.status];
}
// Viele Titel enden auf ": <Wohnung>". Die Wohnung steht schon daneben.
const kurztitel = (t) => t.titel.replace(/: ([^:]+)$/, (ganz, ende) => (t.wohnungen.some((w) => ende.includes(w)) ? '' : ganz));
const ortVon = (namen) => (namen.length > 1 ? `${namen[0]} + ${namen.length - 1}` : namen[0] ?? '');
const gastVon = (t) => vorname(t.faelle.find((f) => f.gastDa)?.gast ?? t.faelle[0]?.gast) || t.teamName;
const wer = (g, n) => (n.von === 'gast' ? vorname(g.gast) : n.von === 'team' ? n.name : T('Assistent', 'Assistant'));

// Belegung kommt vom Server (status, gastDa, kommt). Ausgecheckt heißt: Der Gast ist weg, heute wird gereinigt.
const reinigungVon = (w) => c.stand.tickets.find((t) => t.art === 'reinigung' && !zu(t) && t.umfang.wohnungIds.includes(w.id));
const gereinigt = (w) => c.stand.tickets.some((t) => t.art === 'reinigung' && t.status === 'geloest' && t.umfang.wohnungIds.includes(w.id));
const STATUS = () => ({ belegt: T('belegt', 'occupied'), ausgecheckt: T('ausgecheckt', 'checked out'), frei: T('frei', 'vacant') });
function belegung(w) {
  if (w.status === 'belegt') return `${w.gastDa.gast}, ${T('bis', 'until')} ${tag(w.gastDa.bis)}`;
  if (w.status === 'ausgecheckt') return reinigungVon(w) ? T('Ausgecheckt, Reinigung offen', 'Checked out, cleaning due') : gereinigt(w) ? T('Ausgecheckt, gereinigt', 'Checked out, cleaned') : T('Ausgecheckt', 'Checked out');
  return w.kommt ? T(`Frei, ab ${tag(w.kommt.von)} ${vorname(w.kommt.gast)}`, `Vacant, ${vorname(w.kommt.gast)} from ${tag(w.kommt.von)}`) : T('Frei', 'Vacant');
}

// ---------- Was in die Liste kommt ----------
// Jede Zeile gleich: Ort und Gast mit Zeit, darunter worum es geht und der Zustand. ton: nf = Notfall, dran = jemand muss etwas tun.

function eintraege(s) {
  const tickets = s.tickets.map((t) => {
    const nf = t.art === 'notfall' && !zu(t);
    return {
      key: `ticket/${t.id}`, art: 'ticket', id: t.id, obj: t, zu: zu(t),
      rang: t.status === 'blockiert' ? 4 : RANG[t.dringlichkeit] ?? 3, um: t.erstelltUm, ende: t.geloestUm ?? t.erstelltUm,
      ort: ortVon(t.wohnungen), wer: gastVon(t), was: kurztitel(t),
      st: nf && t.status === 'offen' ? T('Notfall', 'Emergency') : t.status === 'in_arbeit' ? (t.bearbeiter === c.ich ? T('bei dir', 'with you') : t.bearbeiter) : t.status === 'blockiert' ? T('wartet', 'waiting') : { offen: T('offen', 'open'), geloest: T('gelöst', 'solved'), hinfaellig: T('geschlossen', 'closed') }[t.status],
      ton: nf && t.status === 'offen' ? 'nf' : t.status === 'offen' ? 'offen' : t.status === 'in_arbeit' ? (t.bearbeiter === c.ich ? 'dran' : 'anderer') : 'leise',
      nf,
      text: [t.id, t.titel, t.teamName, ...t.wohnungen, ...t.faelle.flatMap((f) => [f.gast, f.text])].join(' '),
    };
  });
  const gespraeche = s.gespraeche.map((g) => {
    const letzte = g.nachrichten.at(-1);
    const tk = s.tickets.filter((t) => t.faelle.some((f) => f.buchungId === g.buchungId)).map((t) => t.id);
    const offen = s.tickets.find((t) => !zu(t) && t.faelle.some((f) => f.buchungId === g.buchungId));
    return {
      key: `gespraech/${g.buchungId}`, art: 'gespraech', id: g.buchungId, obj: g, zu: g.ausgecheckt, mensch: !!g.uebernommenVon && !g.ausgecheckt,
      rang: 3, um: g.nachrichten[0]?.um ?? g.letzte, ende: g.letzte,
      ort: g.wohnung, wer: vorname(g.gast), was: `${wer(g, letzte)}: ${uebersetzt(letzte) ?? letzte.text}`,
      st: g.ausgecheckt ? T('abgereist', 'checked out') : g.uebernommenVon === c.ich ? T('du schreibst', "you're writing") : g.uebernommenVon ? T(`${g.uebernommenVon} schreibt`, `${g.uebernommenVon} is writing`) : offen ? `Ticket ${offen.id}` : T('Assistent', 'Assistant'),
      ton: g.ausgecheckt ? 'leise' : g.uebernommenVon === c.ich ? 'dran' : g.uebernommenVon ? 'anderer' : 'assi',
      tk: !!offen,
      text: [g.gast, g.wohnung, ...tk, ...g.nachrichten.map((n) => n.text)].join(' '),
    };
  });
  const wohnungen = s.wohnungen.map((w) => {
    const offen = s.tickets.filter((t) => !zu(t) && t.umfang.wohnungIds.includes(w.id));
    const nf = offen.some((t) => t.art === 'notfall');
    return {
      key: `wohnung/${w.id}`, art: 'wohnung', id: w.id, obj: w, rang: 9, um: '', ende: '',
      ort: w.name, wer: '', was: belegung(w), // belegung sagt schon, ob jemand da ist
      st: nf ? T('Notfall', 'Emergency') : offen.length ? `${offen.length} ${T('offen', 'open')}` : STATUS()[w.status] ?? '', ton: nf ? 'nf' : offen.length ? 'offen' : 'leise', nf,
      text: [w.name, w.haus, w.gastDa?.gast ?? '', w.kommt?.gast ?? ''].join(' '),
    };
  });
  const frueh = (a, b) => a.rang - b.rang || a.um.localeCompare(b.um);
  const spaet = (a, b) => b.ende.localeCompare(a.ende);
  return {
    braucht: [...tickets.filter((e) => !e.zu), ...gespraeche.filter((e) => e.mensch)].sort(frueh),
    laeuft: gespraeche.filter((e) => !e.zu && !e.mensch && !e.tk).sort(spaet),
    beimTeam: gespraeche.filter((e) => !e.zu && !e.mensch && e.tk), // liegt schon als Ticket vor, erreichbar über das Ticket

    erledigt: [...tickets.filter((e) => e.zu), ...gespraeche.filter((e) => e.zu)].sort(spaet),
    wohnungen,
  };
}

const zeile = (e, sel) => `<a class="gh-z${e.key === sel ? ' an' : ''}${e.nf ? ' nf' : ''}${frisch.has(e.key) ? ' frisch' : ''}" href="${L('gasthilfe/' + e.key)}"${e.key === sel ? ' aria-current="true"' : ''}>
  <span class="z1"><b>${esc(e.ort)}</b>${e.ende ? `<time>${zeit(e.art === 'ticket' && !e.zu ? e.um : e.ende)}</time>` : ''}</span>
  <span class="z2"><span class="was">${esc(e.was)}</span>${e.st ? `<span class="st${e.ton ? ' ' + e.ton : ''}">${esc(e.st)}</span>` : ''}</span>
</a>`;

function gruppen(g, sel) {
  const teil = (titel, liste, leer) => `<section class="gh-gr"><h2 class="gh-gk"><span>${titel}</span><span class="zahl">${liste.length || ''}</span></h2>${liste.length ? liste.map((e) => zeile(e, sel)).join('') : `<p class="gh-leer">${leer}</p>`}</section>`;
  if (suche) {
    const passt = (e) => e.text.toLowerCase().includes(suche);
    const da = [[T('Braucht euch', 'Needs you'), g.braucht], [T('Beim Assistenten', 'With the assistant'), [...g.laeuft, ...g.beimTeam]], [T('Erledigt', 'Done'), g.erledigt], [T('Wohnungen', 'Apartments'), g.wohnungen]].map(([t, l]) => [t, l.filter(passt)]).filter(([, l]) => l.length);
    return da.length ? da.map(([t, l]) => teil(t, l)).join('') : `<p class="gh-leer gh-nichts">${T('Nichts gefunden.', 'Nothing found.')}</p>`;
  }
  if (ansicht === 'erledigt') return teil(T('Erledigt', 'Done'), g.erledigt, T('Noch nichts.', 'Nothing yet.'));
  if (ansicht === 'wohnungen') {
    const haeuser = [...new Set(g.wohnungen.map((e) => e.obj.haus))];
    return haeuser.map((h) => teil(esc(h), g.wohnungen.filter((e) => e.obj.haus === h))).join('');
  }
  return teil(T('Braucht euch', 'Needs you'), g.braucht, T('Nichts offen.', 'Nothing open.'))
    + teil(T('Beim Assistenten', 'With the assistant'), g.laeuft, T('Keine Gespräche.', 'No chats.'));
}

const reiter = (g) => [['offen', T('Offen', 'Open'), g.braucht.length], ['erledigt', T('Erledigt', 'Done'), g.erledigt.length], ['wohnungen', T('Wohnungen', 'Apartments'), g.wohnungen.length]]
  .map(([k, n, z]) => `<button type="button" data-tu="ansicht" data-a="${k}" aria-pressed="${!suche && ansicht === k}">${n} <span>${z || ''}</span></button>`).join('');

// ---------- Bausteine der Mitte ----------

// Abschnitt: links eine kleine graue Überschrift, rechts der Inhalt. Steht fast nur noch unter "Mehr".
const ab = (titel, inhalt, klasse = '') => (inhalt ? `<section class="gh-ab${klasse}"><h3 class="gh-lab">${titel}</h3><div class="gh-inhalt">${inhalt}</div></section>` : '');
// Zustand als kleines Schild. Farbe gibt es nur hier, am Listenpunkt und an der einen Hauptaktion.
const schild = (ton, text) => `<span class="gh-zu ${ton}">${text}</span>`;
// Etwas, das erst auf Klick aufklappt. Der Zustand steht in "auf", damit das Neuzeichnen alle 4 s nichts zuklappt.
const klapp = (k, text, inhalt) => (inhalt ? `<div class="gh-klapp${auf.has(k) ? ' auf' : ''}"><button type="button" class="gh-auf" data-tu="klapp" data-k="${esc(k)}" aria-expanded="${auf.has(k)}">${text}</button>${auf.has(k) ? `<div class="gh-klappinhalt">${inhalt}</div>` : ''}</div>` : '');

// Kopf: klein wo man ist, groß der Titel, darunter eine Zeile mit Zustand und dem Wichtigsten. Rechts die Knöpfe.
// Darunter in einem Satz, was als Nächstes zu tun ist, mit der Farbe des Zustands am Rand.
const kopf = ({ ober, titel, meta, knoepfe = '', jetzt = '', ton = '' }) => `<header class="gh-kopf">
  <div class="gh-kz">
    <div class="gh-kt"><p class="gh-ober">${ober}</p><h2>${titel}</h2></div>
    ${knoepfe ? `<div class="gh-tu">${knoepfe}</div>` : ''}
  </div>
  <p class="gh-meta">${meta.filter(Boolean).map((m) => `<span>${m}</span>`).join('')}</p>
  ${jetzt ? `<p class="gh-jetzt ${ton}"><span>${jetzt}</span></p>` : ''}
</header>`;

// ---------- Ticket ----------

function warumVon(t) {
  const gruende = [...new Set([t.grund, ...t.faelle.flatMap((f) => f.protokoll.flatMap((p) => p.begruendung))].filter(Boolean))];
  return gruende.filter((w) => !gruende.some((x) => x !== w && x.includes(w))); // 'Keine Regel passt.' nicht doppelt
}

function naechster(t, v, gr) {
  if (v?.status === 'offen') return '';
  const n = gr.braucht[0];
  if (zu(t)) return n ? `${T('Weiter mit', 'Next up:')} <a href="${L('gasthilfe/' + n.key)}">${esc(n.ort)}</a>` : '';
  if (t.status === 'blockiert') return `${T('Wartet auf', 'Waiting for')} ${t.vorgaenger.filter((x) => !x.erledigt).map((x) => `<a class="mono" href="${L('gasthilfe/ticket/' + x.id)}">${esc(x.id)}</a>`).join(', ')}`;
  return '';
}

function ticketSchild(t) {
  if (t.status === 'offen') return t.art === 'notfall' ? schild('nf', T('Notfall', 'Emergency')) : schild('offen', T('offen', 'open'));
  if (t.status === 'in_arbeit') return t.bearbeiter === c.ich ? schild('dran', T('bei dir', 'with you')) : schild('anderer', `${T('bei', 'with')} ${esc(t.bearbeiter)}`);
  if (t.status === 'blockiert') return schild('leise', esc(ticketStand(t)));
  return schild('zu', ticketStand(t));
}

function ticketMitte(t, s, gr) {
  const fertig = zu(t);
  const gastWartet = t.faelle.some((f) => f.status !== 'geschlossen' && f.gastDa); // abgereiste Gäste bekommen keine Antwort mehr
  const nf = t.art === 'notfall' ? t.faelle.find((f) => f.notfall)?.notfall : undefined;
  const id = esc(t.id);
  const v = [...s.vorschlaege].reverse().find((x) => x.ticketId === t.id);
  const meins = t.status === 'in_arbeit' && t.bearbeiter === c.ich;
  const darf = t.status === 'offen' || meins;
  const gast = t.faelle[0]?.gast;
  const gs = s.gespraeche.filter((g) => t.faelle.some((f) => f.buchungId === g.buchungId));

  // Die eine Hauptaktion in Limette: Liegt das Ticket bei niemandem, ist es Übernehmen, sonst Lösen.
  // Lösen klappt das Formular auf; ist es offen, trägt der Senden-Knopf darin die Limette.
  const was = t.status === 'blockiert' ? '' : nf && gastWartet ? 'entwarnung' : gastWartet ? 'loesen' : t.art === 'reinigung' ? 'reinigung' : 'erledigt';
  const kl = `loesen:${t.id}`, offenL = auf.has(kl);
  const loesKnopf = !darf || !was ? ''
    : was === 'reinigung' ? `<button class="${meins ? 'lime' : ''}" data-tu="reinigung" data-id="${esc(t.umfang.wohnungIds[0])}">${T('Reinigung fertig', 'Cleaning done')}</button>`
    : was === 'erledigt' ? `<button class="${meins ? 'lime' : ''}" data-tu="erledigt" data-id="${id}">${T('Erledigt', 'Done')}</button>`
    : `<button type="button" class="${meins && !offenL ? 'lime' : ''}" data-tu="klapp" data-k="${esc(kl)}" aria-expanded="${offenL}">${was === 'entwarnung' ? T('Entwarnung schreiben', 'Write all-clear') : T('Lösen', 'Solve')}</button>`;
  const knoepfe = fertig ? '' : [
    t.status === 'offen' ? `<button class="lime" data-tu="uebernehmen" data-id="${id}">${T('Übernehmen', 'Take it')}</button>` : '',
    loesKnopf,
    meins ? `<button data-tu="zurueckgeben" data-id="${id}">${T('Zurückgeben', 'Give back')}</button>` : '',
    t.status === 'in_arbeit' && !meins ? `<button data-tu="uebernehmen" data-id="${id}">${T(`Von ${esc(t.bearbeiter)} übernehmen`, `Take over from ${esc(t.bearbeiter)}`)}</button>` : '',
    `<button class="leise" data-tu="mehr" data-id="${id}" aria-expanded="${mehr.has(t.id)}">${T('Abgeben', 'Hand over')}</button>`,
    t.uebergabe && !t.wartung ? `<button type="button" class="leise" data-tu="klapp" data-k="wartung:${id}" aria-expanded="${auf.has(`wartung:${t.id}`)}">${T('An Maintenance weiterleiten', 'Forward to maintenance')}</button>` : '',
  ].join('');
  const dr = fertig || nf ? '' : t.dringlichkeit === 'kritisch' ? `<b class="rot">${DRING().kritisch}</b>` : t.dringlichkeit === 'dringend' ? `<b>${DRING().dringend}</b>` : '';
  const ton = v?.status === 'offen' ? 'dran' : fertig ? '' : t.status === 'offen' ? (nf ? 'nf' : 'offen') : meins ? (nf ? 'nf' : 'dran') : '';
  let h = kopf({
    ober: `<span class="mono">${id}</span>${PLAENE.includes(t.umfang.wohnungIds[0]) ? `<a class="gh-plan" href="${L(`grundriss/${t.umfang.wohnungIds[0]}/${t.id}`)}">${T('Grundriss', 'Floor plan')}</a>` : ''}`,
    titel: esc(kurztitel(t)),
    meta: [ticketSchild(t), dr, gast && `<b>${esc(gast)}</b>`, t.umfang.wohnungIds.map((wid, i) => `<a href="${L('gasthilfe/wohnung/' + wid)}">${esc(t.wohnungen[i])}</a>`).join(', '),
      gs.map((g) => `<a href="${L('gasthilfe/gespraech/' + g.buchungId)}">${T('Gespräch', 'Chat')}${gs.length > 1 ? ` ${esc(vorname(g.gast))}` : ''}</a>`).join(', ')],
    knoepfe, jetzt: naechster(t, v, gr), ton,
  });

  if (!fertig && mehr.has(t.id)) h += `<div class="gh-mehr">
    ${t.art === 'notfall' ? '' : `<div class="gh-reihe"><select id="gh-tw-${id}" aria-label="${T('Anderes Team', 'Other team')}">${Object.entries(s.teams).filter(([k]) => k !== t.team && k !== 'notdienst').map(([k, n]) => `<option value="${esc(k)}">${esc(n)}</option>`).join('')}</select><button data-tu="team" data-id="${id}">${T('An dieses Team', 'Send to this team')}</button></div>`}
    <div class="gh-reihe"><input type="text" id="gh-tv-${id}" aria-label="${T('Grund', 'Reason')}" placeholder="${T('Grund', 'Reason')}"><button data-tu="verwerfen" data-id="${id}">${T('Ohne Lösung schließen', 'Close without a fix')}</button></div>
  </div>`;

  if (t.wartung) h += wartungKasten(t.wartung, t, true);
  else if (!fertig && t.uebergabe && auf.has(`wartung:${t.id}`)) h += wartungKasten(t.uebergabe, t, false);

  // Ein offener Regel-Vorschlag aus diesem Ticket ist der nächste Schritt und steht deshalb direkt unter dem Kopf.
  if (v?.status === 'offen') h += vorschlagKasten(v, s);
  else if (v) h += `<p class="gh-gelernt${v.status === 'abgelehnt' ? ' nein' : ''}">${v.status === 'abgelehnt' ? `<b>${T('Nicht gelernt', 'Not learned')}</b>` : `<b>${T('Gelernt', 'Learned')}</b> <a class="mono" href="${L('gedaechtnis/regel/' + v.ergebnis.regelId)}">${esc(v.ergebnis.regelId)}</a>`}</p>`;

  // Was der Gast geschrieben hat: das Wichtigste nach dem Kopf, groß und ohne Rahmen.
  h += `<div class="gh-meldung">${t.faelle.map((f) => `<blockquote>${zitat(f, s)}<cite>${t.faelle.length > 1 ? `${esc(vorname(f.gast))}, ` : ''}${zeit(f.eroeffnetUm)}</cite></blockquote>`).join('')
    || `<p class="grau">${T('Vom System angelegt.', 'Created by the system.')}</p>`}</div>`;

  // Notfall: Die Empfehlung aus dem Gedächtnis steht sofort da, ein Klick setzt sie ein. Senden bleibt die Entscheidung des Menschen.
  if (nf && gastWartet && !fertig && darf) {
    const nr = s.notfallregeln.find((r) => r.name.toLowerCase() === nf);
    h += `<div class="gh-frei"><p><b>${T('Empfehlung aus dem Gedächtnis', 'Suggested from memory')}</b>${nr ? ` <a class="mono" href="${L('gedaechtnis/notfall/' + nr.id)}">${esc(nr.id)}</a>` : ''}</p><p>${esc(ENTWARNUNG[nf](vorname(gast)))}</p><div class="gh-knoepfe"><button class="${meins ? 'lime' : ''}" data-tu="empfehlung" data-id="${id}">${T('Einsetzen', 'Insert')}</button></div></div>`;
  }

  // Passt schon eine Regel, ist Freigeben der kürzeste Weg. Das steht deshalb ohne Aufklappen da.
  const frei = !fertig && darf && gastWartet && !nf ? t.vorschlagRegeln.filter((r) => r.passt) : [];
  if (frei.length) h += `<div class="gh-frei">${frei.map((r) => `<p>${T('Passt', 'Fits')}: <a class="mono" href="${L('gedaechtnis/regel/' + r.id)}">${esc(r.id)}</a> ${esc(r.beschreibung)}</p><div class="gh-knoepfe"><button class="${meins ? 'lime' : ''}" data-tu="regelFuerFall" data-id="${id}" data-regel="${esc(r.id)}">${T('Freigeben', 'Approve')}</button></div>`).join('')}</div>`;

  if (!fertig && darf && offenL && (was === 'loesen' || was === 'entwarnung')) h += `<section class="gh-loesen" id="gh-loesen-${id}">${loesen(t, { gastWartet, nf }, frei.length)}</section>`;
  if (t.loesung) h += ab(`${T('Lösung von', 'Fix by')} ${esc(t.loesung.von)}, ${uhr(t.loesung.um)}`, `${t.loesung.gastText ? `<p>${esc(t.loesung.gastText)}</p>` : ''}${t.loesung.schritte.length ? liste(t.loesung.schritte.map(esc)) : ''}` || `<p class="grau">${T('ohne Text an den Gast', 'no message to the guest')}</p>`, ' gh-erg');

  h += klapp(`mehr:ticket/${t.id}`, T('Mehr', 'More'), ticketMehr(t, s));
  return h;
}

// Weiterleiten an Maintenance: erst die Übergabe sehen, dann bestätigen. Es ist ein Eintrag im System, kein Versand.
const TEAM_W = { technik: 'Maintenance', reinigung: 'Cleaning', vor_ort: 'On-site team', gaesteservice: 'Guest service' };
const RAUM_W = () => ({ bad: T('Bad', 'Bathroom'), kueche: T('Küche', 'Kitchen'), schlafen: T('Schlafzimmer', 'Bedroom'), balkon: T('Balkon', 'Balcony'), terrasse: T('Terrasse', 'Terrace'), flur: T('Flur und Eingang', 'Hall and entrance'), wohnen: T('Wohnzimmer', 'Living room') });
const ZURUECK_W = () => ({ name: T('Name des Gasts', "Guest's name"), kontakt: T('Telefon und E-Mail', 'Phone and email'), chat: T('Wortlaut des Chats, nur gekürzt und ohne Namen', 'Chat wording, only shortened and without names') });
const AUSGANG_W = () => ({ offen: T('Rückmeldung steht aus', 'waiting for feedback'), geholfen: T('hat geholfen', 'helped'), nicht_geholfen: T('hat nicht geholfen', "didn't help"), ueberstimmt: T('vom Team überstimmt', 'overruled by the team'), abgebrochen: T('abgebrochen', 'stopped') });
function wartungKasten(w, t, fertig) {
  const id = esc(t.id);
  const zeile = (k, v) => (v ? `<li><b>${k}:</b> ${v}</li>` : '');
  const raus = [
    zeile(T('Gewerk', 'Trade'), `${esc(T(w.name.de, w.name.en))} (${esc(T(w.teamName, TEAM_W[w.team] ?? w.teamName))}), ${T('erkannt an', 'detected from')} ${zit(esc(w.erkanntAn))}`),
    zeile(T('Wohnung', 'Apartment'), `${esc(w.wohnung)}, ${esc(w.adresse)}`),
    zeile(T('Raum', 'Room'), w.raum && esc(RAUM_W()[w.raum] ?? w.raum)),
    zeile(T('Gerät', 'Appliance'), w.geraet && esc(w.geraet)),
    zeile(T('Was passiert ist', 'What happened'), `${esc(w.problem)}. ${T('Meldung', 'Report')}: ${zit(esc(w.meldung))}`),
    zeile(T('Schon versucht', 'Already tried'), [...w.versucht.map((v) => `${esc(v.regelId)} ${AUSGANG_W()[v.ausgang] ?? esc(v.ausgang)}`), w.grund && esc(w.grund)].filter(Boolean).join('; ') || T('nichts', 'nothing')),
    zeile(T('Regel aus dem Gedächtnis', 'Rule from memory'), w.regel && `<a class="mono" href="${L('gedaechtnis/regel/' + w.regel.id)}">${esc(w.regel.id)}</a> ${esc(w.regel.text)}`),
  ].join('');
  return `<div class="gh-frei gh-wartung">
    <p><b>${fertig ? T(`An Maintenance weitergeleitet von ${esc(w.von)}, ${uhr(w.um)}`, `Forwarded to maintenance by ${esc(w.von)}, ${uhr(w.um)}`) : T('Übergabe an Maintenance prüfen', 'Check the handover to maintenance')}</b></p>
    <h4 class="gh-lab">${T('Wird weitergegeben', 'Shared')}</h4><ul class="gh-punkte">${raus}</ul>
    <h4 class="gh-lab">${T('Zurückgehalten', 'Withheld')}</h4><ul class="gh-punkte">${w.zurueckgehalten.map((x) => `<li>${ZURUECK_W()[x]}</li>`).join('')}</ul>
    <p class="grau">${T('Das ist ein Eintrag im Ticket und eine Zuweisung an das Team. Es wird keine SMS und keine E-Mail verschickt.', 'This is an entry in the ticket and an assignment to the team. No text message or email is sent.')}</p>
    ${fertig ? '' : `<div class="gh-knoepfe"><button class="lime" data-tu="wartung" data-id="${id}">${T('Weiterleiten bestätigen', 'Confirm forwarding')}</button><button type="button" class="leise" data-tu="klapp" data-k="wartung:${id}">${T('Abbrechen', 'Cancel')}</button></div>`}
  </div>`;
}

// Alles, was beim Entscheiden helfen kann, aber nicht jedes Mal gebraucht wird. Früher die rechte Spalte.
function ticketMehr(t, s) {
  const warum = warumVon(t);
  const alarm = s.alarme.find((a) => a.ticketId === t.id);
  const w = t.umfang.wohnungIds.map((id) => s.wohnungen.find((x) => x.id === id)).filter(Boolean);
  const haeuser = new Set(w.map((x) => x.haus));
  const andere = s.tickets.filter((x) => x.id !== t.id && x.umfang.wohnungIds.some((id) => t.umfang.wohnungIds.includes(id) || haeuser.has(s.wohnungen.find((y) => y.id === id)?.haus)))
    .sort((a, b) => Number(zu(a)) - Number(zu(b)) || b.erstelltUm.localeCompare(a.erstelltUm)).slice(0, 6);
  const v = [...s.vorschlaege].reverse().find((x) => x.ticketId === t.id);
  const angewendet = regelnAus(t.fallIds);
  const warumText = warum.join(' ');
  const regeln = [
    ...t.vorschlagRegeln.map((r) => regelRef(r.id, r.passt ? T('passt, braucht Freigabe', 'fits, needs approval') : r.abweichung && !warumText.includes(r.abweichung) ? `${T('passt nicht', "doesn't fit")}: ${esc(r.abweichung)}` : T('passt nicht', "doesn't fit"))),
    ...angewendet.filter((id) => !t.vorschlagRegeln.some((r) => r.id === id)).map((id) => regelRef(id, T('angewendet', 'applied'))),
    ...(t.vonRegel && !angewendet.includes(t.vonRegel.regelId) ? [regelRef(t.vonRegel.regelId, T('hat das Team bestimmt', 'picked the team'))] : []),
    ...(v?.status === 'bestaetigt' ? [regelRef(v.ergebnis.regelId, T('aus diesem Ticket gelernt', 'learned from this ticket'))] : []),
  ];
  const hk = t.haeufigkeit;
  return ab(T('Warum bei euch', 'Why it came to you'), warum.length ? `<ul class="gh-punkte">${warum.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '')
    + ab(T('Hängt ab von', 'Depends on'), t.vorgaenger.length ? `<ul class="gh-punkte">${t.vorgaenger.map((x) => `<li><a class="mono" href="${L('gasthilfe/ticket/' + x.id)}">${esc(x.id)}</a> ${esc(x.titel)}: <b>${x.erledigt ? T('erledigt', 'done') : T('offen', 'open')}</b></li>`).join('')}</ul>` : '')
    + ab(T('Kam schon vor', 'Happened before'), hk?.faelle > 1 ? `<p>${esc(hk.problem)}: ${T(`${hk.faelle} Fälle in ${hk.wohnungen === 1 ? 'einer Wohnung' : `${hk.wohnungen} Wohnungen`}, ${hk.ohneMensch ? `${hk.ohneMensch} davon ohne Menschen gelöst` : 'bisher keiner ohne Menschen gelöst'}${hk.dauerMin == null ? '' : `, im Schnitt ${dauer(hk.dauerMin)} bis gelöst`}`,
      `${hk.faelle} cases in ${hk.wohnungen === 1 ? 'one apartment' : `${hk.wohnungen} apartments`}, ${hk.ohneMensch ? `${hk.ohneMensch} of them solved without a person` : 'none solved without a person so far'}${hk.dauerMin == null ? '' : `, ${dauer(hk.dauerMin)} to solve on average`}`)}.</p>` : '')
    + ab(T('Betrifft', 'Affects'), `<p>${UMFANG()[t.umfang.art]}${t.faelligBis ? `, ${T('fällig bis', 'due by')} ${tag(t.faelligBis)} ${uhr(t.faelligBis)}` : ''}.</p>${alarm ? `<p class="grau">${esc(alarm.lichtGrund)}${alarm.licht && !s.modus.steckdoseEcht ? T(' (Attrappe)', ' (simulated)') : ''}</p>` : ''}${t.sms && SMS[t.sms.stand] ? `<p class="grau">${T('SMS ans Team:', 'SMS to the team:')} ${SMS[t.sms.stand](t.sms)} ${zit(esc(t.sms.text))}</p>` : ''}`)
    + ab(w.length > 1 ? T('Wohnungen', 'Apartments') : T('Wohnung', 'Apartment'), w.map(wohnungKurz).join(''))
    + ab(T('So sieht es der Gast', 'What the guest sees'), t.gastSichten.map((x) => `<div class="gh-gs"><p><b>${esc(x.gast)}:</b> ${esc(x.stand)}</p><ol class="gh-stufen">${x.stufen.map((st, i) => `<li class="${i <= x.stufe ? 'da' : ''}">${esc(st.name)}${st.um ? ` <time>${uhr(st.um)}</time>` : ''}</li>`).join('')}</ol></div>`).join('') + (t.gastSichten.length ? `<p><a href="${mit('/beide')}" data-seite="beide" target="_blank" rel="noopener">${T('Beide Seiten', 'Both sides')}</a></p>` : ''))
    + ab(T('Regeln dazu', 'Related rules'), regeln.join('') || '')
    + ab(T('Fälle', 'Cases'), fallRefs(t.fallIds))
    + ab(T('Im selben Haus', 'Same building'), andere.map(ticketRef).join('') || '')
    + ab(T('Verlauf', 'History'), `<ul class="gh-verlauf">${t.verlauf.map((e) => `<li><time>${uhr(e.um)}</time><span>${e.wer ? `<b>${esc(e.wer)}</b> ` : ''}${esc(e.text)}</span></li>`).join('')}</ul>`);
}

// Lösen, erst nach Klick sichtbar: oben die Werkzeuge in einer Reihe (Vorlage, Handbuch), darunter das Formular.
function loesen(t, { gastWartet, nf }, regelPasst) {
  const id = esc(t.id);
  const haupt = t.status === 'in_arbeit' && t.bearbeiter === c.ich ? 'lime' : '';
  if (nf && gastWartet) return `<div class="gh-werkzeug"><button type="button" data-tu="vorlageNotfall" data-id="${id}">${T('Vorlage', 'Template')}</button></div>
  <form data-tu="entwarnen" data-id="${id}">
    <label for="gh-lt-${id}">${T('An den Gast', 'To the guest')}</label><textarea id="gh-lt-${id}" rows="3"></textarea>
    <div class="gh-knoepfe"><button class="${haupt}">${T('Senden', 'Send')}</button></div>
  </form>`;
  const vorlage = VORLAGEN().find((x) => x.wenn(t.merkmale));
  const hb = handbuch[t.id];
  const werkzeug = [vorlage ? `<button type="button" data-tu="vorlage" data-id="${id}">${T('Vorlage', 'Template')}</button>` : '', !hb ? `<button type="button" data-tu="handbuch" data-id="${id}">${T('Handbuch', 'Manual')}</button>` : ''].join('');
  const treffer = hb ? `<div class="gh-hb">${hb.treffer.length ? `<ul class="gh-treffer">${hb.treffer.map((x, i) => `<li><b>${sicher(x.url) ? `<a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.titel)}</a>` : esc(x.titel)}</b>${sicher(x.url) ? ` <span class="blass">${esc(quelle(x.url))}</span>` : ''}<p>${esc(x.auszug)}</p><button type="button" class="leise" data-tu="treffer" data-id="${id}" data-nr="${i}">${T('Übernehmen', 'Use')}</button></li>`).join('')}</ul>` : `<p>${T('Nichts gefunden.', 'Nothing found.')}</p>`}</div>` : '';
  return `${werkzeug ? `<div class="gh-werkzeug">${werkzeug}</div>` : ''}${treffer}
    <form data-tu="loesen" data-id="${id}">
      <fieldset class="gh-art">
        <label><input type="radio" name="gh-art-${id}" id="gh-la-${id}" value="anleitung" checked> ${T('Gast macht es selbst', 'Guest does it')}</label>
        <label><input type="radio" name="gh-art-${id}" id="gh-le-${id}" value="einsatz"> ${T('Wir fahren hin', 'We go over')}</label>
      </fieldset>
      <label for="gh-ls-${id}">${T('Schritte', 'Steps')}</label><textarea id="gh-ls-${id}" rows="4"></textarea>
      <label for="gh-lt-${id}">${T('An den Gast', 'To the guest')}</label><textarea id="gh-lt-${id}" rows="2"></textarea>
      <div class="gh-knoepfe"><button class="${haupt}">${T('Senden', 'Send')}</button></div>
    </form>`;
}

// Aus der Lösung ist ein Vorschlag geworden. Er gilt erst, wenn ein Mensch ihn bestätigt.
function vorschlagKasten(v, s) {
  const e = v.entwurf, p = v.pruefung;
  const pruef = [];
  if (p.gesperrt) pruef.push(`<b class="rot">${T('So nicht möglich:', 'Not possible like this:')} ${esc(p.gesperrt)}</b>`);
  if (p.dublette) pruef.push(T(`Gibt es schon als ${esc(p.dublette)}, der Fall zählt dort mit.`, `Already exists as ${esc(p.dublette)}, the case counts there.`));
  if (p.widersprueche.length) pruef.push(T(`<b>Widerspruch zu ${p.widersprueche.map(esc).join(', ')}: gleicher Auslöser, andere Lösung.</b>`, `<b>Conflicts with ${p.widersprueche.map(esc).join(', ')}: same trigger, different fix.</b>`));
  pruef.push(...p.hinweise.map(esc));
  const nur = e.bedingungen.filter((b) => b.feld !== 'marke').map((b) => (b.feld === 'wohnung' ? `${T('nur', 'only')} ${s.wohnungen.find((w) => w.id === b.wert)?.name ?? b.wert}` : `${T('nur Haus', 'only building')} ${b.wert}`));
  const zuSpaet = v.gastRueckmeldung === 'nicht_geholfen';
  const id = esc(v.id);
  const rb = v.rueckblick;
  const rueck = !rb ? '' : rb.treffer.length
    ? `${T(`Hätte auf ${rb.treffer.length} von ${rb.geprueft} früheren Fällen gepasst`, `Would have fit ${rb.treffer.length} of ${rb.geprueft} earlier ${rb.geprueft === 1 ? 'case' : 'cases'}`)}${rb.greift ? T(`, ${mal(rb.greift)} hätte die Wohnung selbst geantwortet`, `, the apartment would have answered by itself ${mal(rb.greift)}`) : ''}. ${rb.konflikte ? `<b>${T(`${mal(rb.konflikte)} gleichauf mit einer anderen Regel.`, `Tied with another rule ${mal(rb.konflikte)}.`)}</b>` : T('Kein Konflikt.', 'No conflict.')}
      <ul class="gh-rueck">${rb.treffer.slice(0, 4).map((x) => `<li><a class="mono" href="${L('gedaechtnis/fall/' + x.fallId)}">${esc(x.fallId)}</a> ${esc(x.wohnung)}, ${zeit(x.um)}: ${zit(esc(x.text))}<br><span class="grau">${T('Damals', 'Back then')}: ${esc(x.damals)}. ${T('Mit dieser Regel', 'With this rule')}: ${esc(x.dann)}.</span></li>`).join('')}</ul>${rb.treffer.length > 4 ? `<span class="grau">${T(`und ${rb.treffer.length - 4} weitere`, `and ${rb.treffer.length - 4} more`)}</span>` : ''}`
    : T(`Hätte auf keinen der ${rb.geprueft} früheren Fälle gepasst.`, rb.geprueft === 1 ? 'Would not have fit the one earlier case.' : `Would not have fit any of the ${rb.geprueft} earlier cases.`);
  const knoepfe = p.gesperrt || zuSpaet ? ''
    : p.widersprueche.length ? `<button class="lime" data-tu="bestaetigen" data-id="${id}" data-wie="ersetzen">${T(`${esc(p.widersprueche[0])} ersetzen`, `Replace ${esc(p.widersprueche[0])}`)}</button>${v.fall ? `<button data-tu="bestaetigen" data-id="${id}" data-wie="nur_hier">${T('Nur für diese Wohnung', 'Only for this apartment')}</button>` : ''}`
    : p.erweiterbar ? `<button class="lime" data-tu="bestaetigen" data-id="${id}" data-wie="erweitern">${T(`Mit ${esc(p.erweiterbar)} zusammenlegen`, `Merge with ${esc(p.erweiterbar)}`)}</button><button data-tu="bestaetigen" data-id="${id}">${T('Als eigene Regel bestätigen', 'Confirm as its own rule')}</button>`
    : `<button class="lime" data-tu="bestaetigen" data-id="${id}">${T('Regel bestätigen', 'Confirm rule')}</button>`;
  // Sichtbar: Wenn, Dann, was der Gast erfährt, die Prüfung. Rückblick und der Rest erst auf Klick.
  return `<section class="gh-schritt">
    <p class="gh-ober">${T('Vorschlag', 'Suggestion')} <span class="mono">${id}</span></p>
    <h3>${T('Als Regel übernehmen?', 'Make it a rule?')}</h3>
    <dl class="gh-dl">
      <dt>${T('Wenn', 'If')}</dt><dd>${esc(v.beschreibung)}${nur.length ? `, ${nur.map(esc).join(', ')}` : ''}</dd>
      <dt>${T('Dann', 'Then')}</dt><dd>${liste(e.schritte.map(schritt))}</dd>
      <dt>${T('Gast erfährt', 'Guest is told')}</dt><dd>${platz(e.gastText) || `<span class="grau">${T('nichts', 'nothing')}</span>`}</dd>
      ${pruef.length ? `<dt>${T('Prüfung', 'Check')}</dt><dd>${pruef.join('<br>')}</dd>` : ''}
    </dl>
    ${klapp(`vd:${v.id}`, T('Details', 'Details'), `<dl class="gh-dl">
      ${rueck ? `<dt>${T('Rückblick', 'Look-back')}</dt><dd>${rueck}</dd>` : ''}
      <dt>${T('Sonst zuständig', 'Fallback team')}</dt><dd>${esc(v.teamName)}${e.eskalation.dringlichkeit !== 'normal' ? `, ${esc(DRING()[e.eskalation.dringlichkeit] ?? e.eskalation.dringlichkeit)}` : ''}</dd>
      ${v.weggelassen.length ? `<dt>${T('Weggelassen', 'Left out')}</dt><dd class="gh-weg">${v.weggelassen.map((w) => `<s>${esc(w)}</s>`).join('')}</dd>` : ''}
      <dt>${T('Gast sagt', 'Guest says')}</dt><dd>${RUECK()[v.gastRueckmeldung]}</dd>
    </dl>`)}
    <div class="gh-knoepfe">${knoepfe}<button data-tu="ablehnen" data-id="${id}">${T('Nicht übernehmen', 'Decline')}</button></div>
  </section>`;
}

// ---------- Gespräch ----------

function blase(g, n) {
  const en = uebersetzt(n);
  const schritte = n.schritte?.length ? `<ol>${n.schritte.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : '';
  return `<div class="gh-n ${esc(n.von)}${n.notfall ? ' notfall' : ''}">
    <p class="gh-nk"><b>${esc(wer(g, n))}</b>${n.notfall ? `<span class="rot">${T('Notfall', 'Emergency')}</span>` : ''}<time>${uhr(n.um)}</time></p>
    ${n.foto ? `<img src="${esc(n.foto)}" alt="${T('Foto vom Gast', 'Photo from the guest')}">` : ''}
    <p${en ? ` title="${esc(n.text)}"` : ''}>${esc(en ?? n.text)}</p>${schritte}
    ${en ? '' : n.deutsch ? `<p class="gh-de">${T('Deutsch', 'In German')}: ${esc(n.deutsch)}</p>` : ''}
  </div>`;
}

function gespraechMitte(g, s) {
  const meins = g.uebernommenVon === c.ich, m = g.mithoeren, id = esc(g.buchungId), vn = esc(vorname(g.gast));
  const tickets = s.tickets.filter((t) => t.faelle.some((f) => f.buchungId === g.buchungId)).sort((a, b) => Number(zu(a)) - Number(zu(b)));
  const knoepfe = g.ausgecheckt ? ''
    : meins ? `<button data-tu="gZurueck" data-id="${id}">${T('Zurückgeben', 'Hand back')}</button>`
    : g.uebernommenVon ? '' : `<button data-tu="gUebernehmen" data-id="${id}">${T('Übernehmen', 'Take over')}</button>`;
  const st = g.ausgecheckt ? schild('zu', T('abgereist', 'checked out')) : meins ? schild('dran', T('du schreibst', "you're writing")) : g.uebernommenVon ? schild('anderer', T(`${esc(g.uebernommenVon)} schreibt`, `${esc(g.uebernommenVon)} is writing`)) : schild('assi', T('beim Assistenten', 'with the assistant'));
  let h = kopf({
    ober: T('Gespräch', 'Chat'), titel: esc(g.gast),
    meta: [st, `<a href="${L('gasthilfe/wohnung/' + g.wohnungId)}">${esc(g.wohnung)}</a>`, g.sprache && g.sprache !== 'de' ? `${T('schreibt', 'writes')} <span class="mono">${esc(g.sprache.toUpperCase())}</span>` : '',
      tickets.filter((t) => !zu(t)).map((t) => `<a href="${L('gasthilfe/ticket/' + t.id)}">Ticket ${esc(t.id)}</a>`).join(', ')],
    knoepfe, ton: meins ? 'dran' : '',
  });
  h += `<div class="gh-chat">${g.nachrichten.map((n) => blase(g, n)).join('')}</div>`;
  // Wer selbst schreibt, braucht die Vorschläge sofort ("Einsetzen"). Sonst stehen sie hinter einem Klick.
  const vorschlaege = m && `${m.gehoert ? `<p class="grau">${T('Erkannt', 'Recognized')}: <b>${esc(m.gehoert.beschreibung)}</b></p>` : ''}
    ${m.vorschlaege.length ? m.vorschlaege.map((v, i) => `<div class="gh-vorschlag"><p>${esc(v.text)}</p>${v.schritte.length ? `<ol>${v.schritte.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}${meins ? `<button type="button" data-tu="gEinsetzen" data-id="${id}" data-nr="${i}">${T('Einsetzen', 'Insert')}</button>` : ''}</div>`).join('') : ''}`;
  if (m && meins) h += ab(T('Vorschläge', 'Suggestions'), vorschlaege, ' gh-mit');
  h += klapp(`mehr:gespraech/${g.buchungId}`, T('Mehr', 'More'), (m && !meins ? ab(T('Vorschläge', 'Suggestions'), vorschlaege) : '') + gespraechMehr(g, s, tickets));
  if (meins) h += `<form class="gh-antwort" data-tu="gSchreiben" data-id="${id}">
      <div class="gh-antwort-z"><textarea id="gh-ga-${id}" rows="2" aria-label="${T(`Antwort an ${vn}`, `Reply to ${vn}`)}" placeholder="${T(`Antwort an ${vn}`, `Reply to ${vn}`)}"></textarea><button class="lime">${T('Senden', 'Send')}</button></div>
    </form>`;
  return h;
}

function gespraechMehr(g, s, tickets) {
  const w = s.wohnungen.find((x) => x.id === g.wohnungId);
  const faelle = c.playbook.faelle.filter((f) => f.buchungId === g.buchungId).map((f) => f.id);
  const m = g.mithoeren;
  const regeln = [
    ...(m?.regeln ?? []).map((r) => regelRef(r.id, `${r.passt ? T('passt', 'fits') : T('passt nicht', "doesn't fit")}${r.grund ? `, ${esc(r.grund)}` : ''}${r.schaltet ? `, ${T('schaltet', 'switches')} ${esc(r.schaltet)}` : ''}`)),
    ...regelnAus(faelle).filter((id) => !m?.regeln.some((r) => r.id === id)).map((id) => regelRef(id, T('angewendet', 'applied'))),
  ];
  return ab(T('Wohnung', 'Apartment'), w ? wohnungKurz(w) : '')
    + ab('Tickets', tickets.map(ticketRef).join('') || '')
    + ab(T('Regeln dazu', 'Related rules'), regeln.join('') || '')
    + ab(T('Fälle', 'Cases'), fallRefs([...faelle].reverse()));
}

// ---------- Wohnung ----------

const schalter = (w) => {
  const e = Object.entries(w.schalter ?? {});
  if (!e.length) return '';
  return e.map(([k, x]) => `${SCH()[k] ?? k} ${x.stand === 'neustart' ? T('startet neu', 'restarting') : AKTION()[x.stand] ?? x.stand}`).join(' · ') + (e.some(([, x]) => !x.echt) ? ` <span class="blass">${T('(Attrappe)', '(simulated)')}</span>` : '');
};
const aufenthalt = (b) => `${tag(b.von)} ${T('bis', 'to')} ${tag(b.bis)} ${uhr(b.bis)}`;

function wohnungMitte(w, g) {
  const r = reinigungVon(w);
  const reinigung = r && r.status !== 'blockiert';
  const andererDran = r?.status === 'in_arbeit' && r.bearbeiter !== c.ich;
  const knoepfe = `${reinigung ? `<button class="${andererDran ? '' : 'lime'}" data-tu="reinigung" data-id="${esc(w.id)}">${T('Reinigung fertig', 'Cleaning done')}</button>` : ''}${w.gastDa ? `<button data-tu="checkout" data-id="${esc(w.gastDa.buchungId)}">${T('Gast checkt aus', 'Guest checks out')}</button>` : ''}<a class="knopf" href="${mit('/w/' + encodeURIComponent(w.id))}" target="_blank" rel="noopener">${T('Gast-Seite', 'Guest page')}</a>`;
  const hier = [...g.braucht, ...g.laeuft, ...g.beimTeam, ...g.erledigt].filter((e) => (e.art === 'ticket' ? e.obj.umfang.wohnungIds.includes(w.id) : e.obj.wohnungId === w.id));
  const offen = hier.filter((e) => e.art === 'ticket' && !e.zu);
  const st = offen.some((e) => e.nf) ? schild('nf', T('Notfall', 'Emergency')) : offen.length ? schild('offen', `${offen.length} ${T('offen', 'open')}`) : schild('leise', STATUS()[w.status]);
  let h = kopf({ ober: esc(w.haus), titel: esc(w.name), meta: [st, offen.length ? STATUS()[w.status] : ''], knoepfe });
  // Wer jetzt da ist und wer danach kommt, in zwei kurzen Zeilen statt eigener Abschnitte.
  const jetztDa = w.status === 'belegt' ? `<b>${esc(w.gastDa.gast)}</b> <span class="grau">${aufenthalt(w.gastDa)}</span>`
    : w.status === 'ausgecheckt' ? `${T('Ausgecheckt', 'Checked out')} <span class="grau">${r ? T('Reinigung offen', 'cleaning due') : gereinigt(w) ? T('gereinigt', 'cleaned') : ''}</span>`
    : `<span class="grau">${T('frei', 'vacant')}</span>`;
  h += `<dl class="gh-belegt"><dt>${T('Jetzt', 'Now')}</dt><dd>${jetztDa}</dd><dt>${T('Danach', 'Next')}</dt><dd>${w.kommt ? `${esc(w.kommt.gast)} <span class="grau">${aufenthalt(w.kommt)}</span>` : `<span class="grau">–</span>`}</dd></dl>`;
  h += `<section class="gh-hier"><h3 class="gh-lab">${T('Meldungen', 'Reports')}</h3>${hier.length ? `<div class="gh-zl">${hier.map((e) => zeile(e, '')).join('')}</div>` : `<p class="grau">${T('Nichts gemeldet.', 'Nothing reported.')}</p>`}</section>`;
  h += klapp(`mehr:wohnung/${w.id}`, T('Mehr', 'More'), wohnungMehr(w));
  return h;
}

function wohnungMehr(w) {
  const regeln = c.playbook.regeln.filter((r) => r.wohnungen.includes(w.id) && r.status !== 'stillgelegt');
  const faelle = c.playbook.faelle.filter((f) => f.wohnungId === w.id).map((f) => f.id).reverse().slice(0, 6);
  return ab(T('Schalter', 'Switches'), schalter(w) ? `<p>${schalter(w)}</p>` : '')
    + ab(T('Geräte', 'Appliances'), w.geraete.length ? `<p>${w.geraete.map((x) => esc([x.name, x.marke, x.modell].filter(Boolean).join(' '))).join(' · ')}</p>` : '')
    + ab(T('Regeln', 'Rules'), regeln.map((r) => regelRef(r.id)).join('') || '')
    + ab(T('Fälle', 'Cases'), fallRefs(faelle))
;
}

// ---------- Verweise unter "Mehr" ----------

const ref = (pfad, id, text, dazu = '') => `<a class="gh-ref" href="${L(pfad)}"><span class="mono">${esc(id)}</span><span>${esc(text)}</span>${dazu ? `<small>${dazu}</small>` : ''}</a>`;

function regelRef(id, dazu = '') {
  if (id.startsWith('N-')) return ref(`gedaechtnis/notfall/${id}`, id, `${T('Notfall', 'Emergency')} ${c.stand.notfallregeln.find((r) => r.id === id)?.name ?? ''}`, dazu || T('fest, nie gelernt', 'fixed, never learned'));
  const r = c.playbook.regeln.find((x) => x.id === id);
  return ref(`gedaechtnis/regel/${id}`, id, r?.beschreibung ?? '', dazu || (r ? (r.status === 'aktiv' ? `${Math.round(r.vertrauen * 100)} % ${T('Vertrauen', 'confidence')}` : r.status === 'in_pruefung' ? T('in Prüfung', 'under review') : T('stillgelegt', 'retired')) : ''));
}
const wohnungKurz = (w) => {
  const jetzt = w.status === 'belegt' ? `${esc(w.gastDa.gast)}, ${T('bis', 'until')} ${tag(w.gastDa.bis)} ${uhr(w.gastDa.bis)}` : esc(belegung(w));
  return `<div class="gh-kw"><a href="${L('gasthilfe/wohnung/' + w.id)}"><b>${esc(w.name)}</b></a>
  <p>${jetzt}</p>
  ${w.kommt && w.status !== 'frei' ? `<p class="grau">${T(`Danach ${esc(w.kommt.gast)}, ab ${tag(w.kommt.von)}`, `Next ${esc(w.kommt.gast)}, from ${tag(w.kommt.von)}`)}</p>` : ''}
  ${schalter(w) ? `<p class="grau">${schalter(w)}</p>` : ''}</div>`;
};
const ticketRef = (t) => ref(`gasthilfe/ticket/${t.id}`, t.id, kurztitel(t), ticketStand(t));
const fallRefs = (ids) => ids.map((id) => {
  const f = c.playbook.faelle.find((x) => x.id === id);
  return ref(`gedaechtnis/fall/${id}`, id, f?.beschreibung ?? '', f ? zeit(f.um) : '');
}).join('');
const regelnAus = (fallIds) => [...new Set(fallIds.flatMap((id) => c.playbook.faelle.find((f) => f.id === id)?.regeln ?? []))];

// ---------- Frisch: was sich ohne eigenen Klick geändert hat ----------

function merkeFrisches(s) {
  const jetzt = {};
  for (const t of s.tickets) jetzt[`ticket/${t.id}`] = [t.status, t.dringlichkeit, t.team, t.umfang.art, t.haengtAbVon.length, t.fallIds.length].join('|');
  for (const g of s.gespraeche) jetzt[`gespraech/${g.buchungId}`] = [g.uebernommenVon, g.ausgecheckt, g.letzte].join('|');
  const nun = Date.now();
  if (spur) for (const [key, w] of Object.entries(jetzt)) if (spur[key] !== w && nun - eigeneUm > 3000) frisch.set(key, nun);
  spur = jetzt;
  for (const [key, seit] of frisch) if (nun - seit > FRISCH_MS) frisch.delete(key);
  clearTimeout(frischUhr);
  // Nur neu zeichnen, solange die Gasthilfe sichtbar ist. Sonst schriebe der alte ctx '#gasthilfe/...' in die Adresse.
  if (frisch.size) frischUhr = setTimeout(() => c && !wurzel.hidden && zeige(wurzel, c), FRISCH_MS + 100);
}

// ---------- Zeichnen ----------

const GERUEST = `<div class="gh">
  <aside class="gh-liste">
    <div class="gh-oben">
      <label class="gh-suche">${I.suche}<input type="search" id="gh-q" autocomplete="off"></label>
      <nav class="gh-ansicht" id="gh-ansicht"></nav>
    </div>
    <div class="gh-gruppen" id="gh-gruppen"></div>
  </aside>
  <div class="gh-arbeit">
    <section class="gh-mitte" id="gh-mitte" aria-live="polite"></section>
  </div>
</div>`;
// Das Gerüst steht einmal, damit die Suche beim Umschalten der Sprache nicht verloren geht. Nur die Beschriftungen wechseln.
function beschrifte(el) {
  const q = el.querySelector('#gh-q');
  q.placeholder = T('Suchen', 'Search');
  q.setAttribute('aria-label', T('Suchen', 'Search'));
  el.querySelector('.gh-liste').setAttribute('aria-label', T('Liste', 'List'));
  el.querySelector('#gh-ansicht').setAttribute('aria-label', T('Was die Liste zeigt', 'What the list shows'));
}

export function zeige(el, ctx) {
  c = ctx;
  wurzel = el;
  if (!el.dataset.an) { el.innerHTML = GERUEST; el.dataset.an = 1; haenge(el); }
  if (el.hidden) return;
  beschrifte(el);
  const s = ctx.stand;
  merkeFrisches(s);
  const g = eintraege(s);
  const alle = [...g.braucht, ...g.laeuft, ...g.beimTeam, ...g.erledigt, ...g.wohnungen];
  let sel = alle.find((e) => e.art === ctx.rest[0] && e.id === ctx.rest[1]);
  // Ohne Auswahl: was zuletzt offen war (zurück vom anderen Reiter), sonst das Oberste, das das Team braucht.
  // In die Adresse geschrieben, damit es stehen bleibt, wenn oben etwas Neues dazukommt.
  if (!sel) {
    sel = (!ctx.rest.length && alle.find((e) => e.key === zuletzt)) || g.braucht[0];
    if (sel) history.replaceState(null, '', ctx.link('gasthilfe/' + sel.key));
  }
  const key = sel?.key ?? '';
  zuletzt = key;
  // Springt man zu etwas Neuem (Link, Adresse), zeigt die Liste dessen Teil. Wandert die Auswahl von selbst (gelöst), bleibt die Liste stehen.
  if (key !== ansichtFuer) {
    ansichtFuer = key;
    if (sel) ansicht = g.erledigt.includes(sel) ? 'erledigt' : g.wohnungen.includes(sel) ? 'wohnungen' : 'offen';
  }
  setze(el.querySelector('#gh-ansicht'), reiter(g));
  setze(el.querySelector('#gh-gruppen'), gruppen(g, key));
  const mitte = el.querySelector('#gh-mitte');
  setze(mitte, !sel ? `<div class="gh-ruhe"><p>${T('Nichts offen.', 'Nothing open.')}</p></div>`
    : sel.art === 'ticket' ? ticketMitte(sel.obj, s, g) : sel.art === 'gespraech' ? gespraechMitte(sel.obj, s) : wohnungMitte(sel.obj, g));
  // Neue Auswahl, oder das Ticket ist gerade gelöst oder gelernt worden: Die Mitte fängt oben an, wo jetzt der nächste Schritt steht.
  const v = sel?.art === 'ticket' && [...s.vorschlaege].reverse().find((x) => x.ticketId === sel.id);
  const gsp = sel?.art === 'gespraech';
  const stufe = sel?.art === 'ticket' ? `${key}|${zu(sel.obj)}|${v ? v.id + v.status : ''}` : gsp ? `${key}|${sel.obj.uebernommenVon}` : key;
  const roller = mitte;
  // Neue Nachricht oder neue Vorschläge vom Mithören: wieder nach unten, damit "Einsetzen" über dem Antwortfeld steht.
  const nachrichten = gsp ? `${key}|${sel.obj.nachrichten.length}|${sel.obj.mithoeren?.vorschlaege.length ?? 0}` : '';
  const neueNachricht = gsp && nachrichten !== gezeigtNachrichten;
  if (stufe !== gezeigt) {
    const neu = key !== gezeigt.split('|')[0];
    gezeigt = stufe;
    if (neu || !gsp) mitte.scrollTop = 0;
    el.querySelector('.gh-z.an')?.scrollIntoView({ block: 'nearest' });
  }
  // Gespräch: beim Öffnen, Übernehmen und bei jeder neuen Nachricht nach unten, aber die neueste Nachricht bleibt unter dem Kopf sichtbar.
  if (gsp && (neueNachricht || stufe !== gezeigtGsp)) {
    const letzte = mitte.querySelector('.gh-n:last-child'), kopfUnten = mitte.querySelector('.gh-kopf').getBoundingClientRect().bottom;
    const bisEnde = roller.scrollHeight - roller.clientHeight - roller.scrollTop;
    roller.scrollTop += letzte ? Math.min(bisEnde, letzte.getBoundingClientRect().top - kopfUnten - 16) : bisEnde;
  }
  gezeigtNachrichten = nachrichten;
  gezeigtGsp = gsp ? stufe : '';
}

// ---------- Klicks ----------

const wert = (id) => document.getElementById(id)?.value.trim() ?? '';
const zeilen = (id) => wert(id).split('\n').map((z) => z.trim()).filter(Boolean);
const neuZeichnen = () => c && zeige(wurzel, c);

// Ein Klick, eine Anfrage. Der Knopf bleibt gesperrt, bis der Server geantwortet hat.
async function schick(knopf, pfad, daten) {
  if (!knopf || knopf.disabled) return null;
  knopf.disabled = true;
  eigeneUm = Date.now();
  try {
    return await c.tu(pfad, daten);
  } finally {
    if (knopf.isConnected) knopf.disabled = false;
  }
}
const tk = (id) => `/api/ticket/${encodeURIComponent(id)}`;
const gp = (id) => `/api/gespraech/${encodeURIComponent(id)}`;
const absender = (el) => (el.tagName === 'FORM' ? el.querySelector('button:not([type="button"])') : el);

const TU = {
  ansicht: (b) => {
    ansicht = b.dataset.a;
    const q = document.getElementById('gh-q');
    if (q && suche) { q.value = ''; suche = ''; }
    neuZeichnen();
    document.getElementById('gh-gruppen').scrollTop = 0;
  },
  uebernehmen: (b) => schick(b, `${tk(b.dataset.id)}/uebernehmen`),
  zurueckgeben: (b) => schick(b, `${tk(b.dataset.id)}/zurueckgeben`),
  klapp: (b) => {
    const k = b.dataset.k;
    if (!auf.delete(k)) auf.add(k);
    neuZeichnen();
    // Aufgeklapptes Lösen sofort zeigen und ins erste Feld; "Mehr" nur in Sicht holen.
    const ziel = auf.has(k) && document.querySelector(k.startsWith('loesen:') ? `#gh-loesen-${CSS.escape(k.slice(7))}` : `[data-k="${CSS.escape(k)}"]`);
    if (ziel) { ziel.scrollIntoView({ block: 'nearest' }); if (k.startsWith('loesen:')) ziel.querySelector('textarea')?.focus({ preventScroll: true }); }
  },
  mehr: (b) => { mehr.has(b.dataset.id) ? mehr.delete(b.dataset.id) : mehr.add(b.dataset.id); neuZeichnen(); },
  team: async (b) => { const r = await schick(b, `${tk(b.dataset.id)}/team`, { team: wert(`gh-tw-${b.dataset.id}`) }); if (r) { mehr.delete(b.dataset.id); neuZeichnen(); } },
  wartung: async (b) => { const r = await schick(b, `${tk(b.dataset.id)}/wartung`); if (r) { auf.delete(`wartung:${b.dataset.id}`); neuZeichnen(); } },
  verwerfen: async (b) => { const r = await schick(b, `${tk(b.dataset.id)}/verwerfen`, { grund: wert(`gh-tv-${b.dataset.id}`) }); if (r) { mehr.delete(b.dataset.id); neuZeichnen(); } },
  erledigt: (b) => schick(b, `${tk(b.dataset.id)}/loesen`, { art: 'einsatz', schritte: [], gastText: '' }),
  entwarnen: (f) => schick(absender(f), `${tk(f.dataset.id)}/loesen`, { art: 'einsatz', schritte: [], gastText: wert(`gh-lt-${f.dataset.id}`) }),
  loesen: (f) => { const id = f.dataset.id; return schick(absender(f), `${tk(id)}/loesen`, { art: document.getElementById(`gh-le-${id}`)?.checked ? 'einsatz' : 'anleitung', schritte: zeilen(`gh-ls-${id}`), gastText: wert(`gh-lt-${id}`) }); },
  vorlage: (b) => {
    const id = b.dataset.id, t = c.stand.tickets.find((x) => x.id === id), v = t && VORLAGEN().find((x) => x.wenn(t.merkmale));
    if (!v) return;
    document.getElementById(`gh-l${v.art === 'einsatz' ? 'e' : 'a'}-${id}`).checked = true;
    document.getElementById(`gh-ls-${id}`).value = v.schritte.join('\n');
    document.getElementById(`gh-lt-${id}`).value = v.text(vorname(t.faelle.find((f) => f.gastDa)?.gast ?? t.faelle[0]?.gast));
  },
  empfehlung: (b) => {
    auf.add(`loesen:${b.dataset.id}`);
    neuZeichnen();
    document.querySelector(`[data-tu="vorlageNotfall"][data-id="${CSS.escape(b.dataset.id)}"]`)?.click();
    document.getElementById(`gh-lt-${b.dataset.id}`)?.focus();
  },
  vorlageNotfall: (b) => {
    const t = c.stand.tickets.find((x) => x.id === b.dataset.id), f = t?.faelle.find((x) => x.notfall && x.gastDa) ?? t?.faelle.find((x) => x.notfall);
    const feld = document.getElementById(`gh-lt-${b.dataset.id}`);
    if (f && feld) feld.value = ENTWARNUNG[f.notfall](vorname(f.gast));
  },
  handbuch: async (b) => {
    b.disabled = true;
    try { handbuch[b.dataset.id] = await hole(`/api/handbuch?ticket=${encodeURIComponent(b.dataset.id)}`); } catch (e) { melde(e.message); }
    neuZeichnen();
  },
  // Ein Treffer aus dem Handbuch wird zur ersten Fassung der Schritte. Der Mensch kürzt und bestätigt, erst dann lernt der Assistent daraus.
  treffer: (b) => {
    const feld = document.getElementById(`gh-ls-${b.dataset.id}`), x = handbuch[b.dataset.id]?.treffer[b.dataset.nr];
    if (feld && x) feld.value = [feld.value.trim(), x.auszug.trim()].filter(Boolean).join('\n');
    feld?.focus();
  },
  regelFuerFall: (b) => schick(b, `${tk(b.dataset.id)}/freigeben`, { regelId: b.dataset.regel }),
  bestaetigen: (b) => schick(b, `/api/vorschlag/${encodeURIComponent(b.dataset.id)}/bestaetigen`, b.dataset.wie ? { entscheidung: b.dataset.wie } : {}),
  ablehnen: (b) => schick(b, `/api/vorschlag/${encodeURIComponent(b.dataset.id)}/ablehnen`),
  gUebernehmen: (b) => schick(b, `${gp(b.dataset.id)}/uebernehmen`),
  gZurueck: (b) => schick(b, `${gp(b.dataset.id)}/zurueckgeben`),
  gSchreiben: async (f) => {
    const id = f.dataset.id, text = wert(`gh-ga-${id}`);
    if (!text) return melde(T('Antwort fehlt.', 'Reply is empty.'));
    const r = await schick(absender(f), `${gp(id)}/schreiben`, { text });
    const feld = document.getElementById(`gh-ga-${id}`);
    if (r && feld) feld.value = '';
  },
  gEinsetzen: (b) => {
    const v = c.stand.gespraeche.find((g) => g.buchungId === b.dataset.id)?.mithoeren?.vorschlaege[b.dataset.nr], feld = document.getElementById(`gh-ga-${b.dataset.id}`);
    if (!v || !feld) return;
    feld.value = [v.text, ...v.schritte.map((x, i) => `${i + 1}. ${x}`)].join('\n');
    feld.focus();
  },
  checkout: (b) => schick(b, '/api/ereignis/checkout', { buchungId: b.dataset.id }),
  reinigung: (b) => schick(b, '/api/ereignis/reinigung', { wohnungId: b.dataset.id }),
};

function haenge(el) {
  // Übernehmen in der Alarm-Leiste des Rahmens ist auch ein eigener Klick.
  document.getElementById('alarm')?.addEventListener('click', (e) => { if (e.target.closest('[data-alarm]')) eigeneUm = Date.now(); }, true);
  // Nach "Demo zurücksetzen" fangen die Nummern wieder vorn an. Was zu alten Tickets gemerkt ist, muss weg.
  addEventListener('zurueckgesetzt', () => { eigeneUm = Date.now(); spur = null; frisch.clear(); mehr.clear(); auf.clear(); zuletzt = ''; for (const id in handbuch) delete handbuch[id]; });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tu]');
    if (b && TU[b.dataset.tu]) { e.preventDefault(); TU[b.dataset.tu](b); }
    // Auf der Bühne schaltet die dritte Spalte um, statt einen neuen Tab zu öffnen.
    const a = e.target.closest('a[data-seite]');
    if (a && window.self !== window.top) { e.preventDefault(); window.parent.postMessage({ zeige: a.dataset.seite }, location.origin); }
  });
  el.addEventListener('submit', (e) => {
    e.preventDefault();
    if (TU[e.target.dataset.tu]) TU[e.target.dataset.tu](e.target);
  });
  el.addEventListener('input', (e) => {
    if (e.target.id !== 'gh-q') return;
    suche = e.target.value.trim().toLowerCase();
    neuZeichnen();
  });
}
