// Gedächtnis: was der Assistent weiß, kann und nicht kann. Aufgebaut wie Obsidian: jedes Wissen ist eine Notiz, alles ist verlinkt,
// links der Dateibaum (unten der Knopf zum Assistenten), rechts eine freie Fläche: zuerst der Graph, nach einem Klick die Notiz.
// Der Chat mit dem Assistenten liegt als Feld unten über der Fläche und ist nur offen, wenn man ihn holt.
// Zeigt nur an und schickt Klicks. Geprüft, versioniert und entschieden wird im Kern (src/kern/lernen.ts, anweisung.ts).
import { esc, melde, mit, PASSER, ruhe, ruhig, sende, setze, tag, uhr, zeit } from '/gemeinsam.js';
import { T, sprache } from '/team-sprache.js';

// Schwellen aus src/kern/abgleich.ts: ab 70 % wendet der Assistent allein an, unter 60&nbsp;% geht die Regel in die Prüfung.
const ALLEIN = 0.7;

let c = null; // letzter ctx vom Rahmen
let el = null;
let N = new Map(); // 'regel/R-1' -> { art, id, titel, links, such }
let R = new Map(); // Schlüssel -> Schlüssel der Notizen, die darauf verweisen
let verlauf = [], pos = -1; // Zurück und Vor wie in Obsidian
let bearbeite = null, probe = null; // Regel, deren Handänderung offen ist, und die letzte Vorab-Prüfung dazu
let vAendern = null; // Vorschlag, dessen Formular offen ist
let gezeigt = null; // zuletzt gezeigte Notiz: wechselt sie, springt die Mitte nach oben
let nachSpeichern = false;
let chatStand = '';
let chatAuf = false;
let zuletzt = ''; // zuletzt offene Notiz, im Graph markiert
let lage = { sig: '', p: new Map(), rahmen: null }; // Layout des Graphen, nur neu gerechnet, wenn sich Notizen oder Links ändern
let sicht = null; // Ausschnitt des Graphen (Zoom und Verschieben)
let sichtEigen = false; // true, sobald jemand gezoomt oder verschoben hat; "Alles zeigen" setzt zurück

const lies = (k, sonst) => { try { return JSON.parse(localStorage.getItem(k)) ?? sonst; } catch { return sonst; } };
const merke = (k, w) => { try { localStorage.setItem(k, JSON.stringify(w)); } catch { /* ohne Speicher geht es auch */ } };
// Neuer Schlüssel, damit der alte Standard (drei Ordner offen) nicht mehr greift: anfangs ist alles zu, nur bewusst Geöffnetes bleibt offen.
const auf = new Set(lies('gd-ordner', []));

const IC = {
  rechts: '<path d="m9 18 6-6-6-6"/>',
  links: '<path d="m15 18-6-6 6-6"/>',
  runter: '<path d="m6 9 6 6 6-6"/>',
  schloss: '<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  graph: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
  notiz: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/>',
};
const ic = (n) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${IC[n]}</svg>`;

// Texte als Funktionen, damit sie beim Umschalten der Sprache mitwechseln.
const ORDNER = () => [['vorschlag', T('Zu bestätigen', 'To confirm')], ['regel', T('Regeln', 'Rules')], ['notfall', T('Notfall', 'Emergency')], ['geraet', T('Geräte', 'Devices')], ['haus', T('Häuser', 'Buildings')], ['fall', T('Fälle', 'Cases')], ['team', 'Team']];
const ORDNER_VON = { wohnung: 'haus' };
const ART_NAME = () => ({ regel: T('Regeln', 'Rules'), notfall: T('Notfallregeln', 'Emergency rules'), vorschlag: T('Vorschläge', 'Suggestions'), geraet: T('Geräte', 'Devices'), haus: T('Häuser', 'Buildings'), wohnung: T('Wohnungen', 'Apartments'), team: 'Teams', fall: T('Fälle', 'Cases') });
const RANG = ['vorschlag', 'regel', 'notfall', 'geraet', 'haus', 'wohnung', 'team', 'fall'];
const VERSION_ART = () => ({
  start: T('Start-Playbook', 'starter playbook'), gelernt: T('aus Ticket gelernt', 'learned from ticket'), anweisung: T('Anweisung im Chat', 'chat instruction'), hand: T('von Hand', 'by hand'),
  erweitert: T('zusammengelegt', 'merged'), ersetzt: T('ersetzt', 'replaced'), bestaetigt: T('bestätigt', 'confirmed'), freigabe: T('freigegeben', 'released'),
});
const QUELLE = () => ({ lexikon: T('Wortlisten', 'word lists'), 'lexikon+gemini': T('Wortlisten, Gemini', 'word lists, Gemini'), gemini: 'Gemini', foto: T('Foto', 'photo') });
const FALL_STAND = () => ({ wartet_auf_angabe: T('fragt nach', 'asking'), wartet_auf_rueckmeldung: T('wartet auf Gast', 'waiting for guest'), beim_team: T('beim Team', 'with the team') });
const RUECK = () => ({ offen: T('offen', 'pending'), geholfen: T('geholfen', 'helped'), nicht_geholfen: T('nicht geholfen, keine Regel', 'did not help, no rule'), entfaellt: T('vor Ort gelöst', 'solved on site') });
const ERGEBNIS = () => ({ neu: T('neue Regel', 'new rule'), zusammengefuehrt: T('zählt bei', 'counts toward'), ersetzt: T('ersetzt', 'replaced'), ausnahme: T('Ausnahme', 'exception'), erweitert: T('zusammengelegt in', 'merged into') });
// Feste Schlüssel vom Server, die auf Englisch ein eigenes Wort brauchen. Deutsch zeigt weiter den Schlüssel selbst.
const AUSGANG_EN = { offen: 'open', geholfen: 'helped', nicht_geholfen: 'did not help', ueberstimmt: 'overruled', abgebrochen: 'cancelled' };
const DRING_EN = { normal: 'normal', hoch: 'high', dringend: 'urgent', kritisch: 'critical' };
const NOTFALL_EN = { gas: 'Gas', wasser: 'Water', strom: 'Power', feuer: 'Fire' };
const dring = (d) => T(d, DRING_EN[d] ?? d);
const notfallName = (n) => T(n.name, NOTFALL_EN[n.art] ?? n.name);

const pz = (x) => `${Math.round(x * 100)}${T('\u00a0%', '%')}`;
const erledigt = (t) => t.status === 'geloest' || t.status === 'hinfaellig';
const name = (liste, key) => liste.find((x) => x.key === key)?.name ?? key;
const platz = (text) => esc(text).replaceAll('{gast}', `<i class="platz">${T('Vorname', 'first name')}</i>`).replaceAll('{wohnung}', `<i class="platz">${T('Wohnung', 'apartment')}</i>`);
const regelStand = (r) => (r.status === 'stillgelegt' ? T('stillgelegt', 'retired') : r.status === 'in_pruefung' ? T('in Prüfung', 'under review') : r.vertrauen >= ALLEIN ? T('löst allein', 'solves on its own') : T('braucht Freigabe', 'needs approval'));
const regelKurz = (r) => (r.status === 'stillgelegt' ? T('still', 'off') : r.status === 'in_pruefung' ? T('Prüfung', 'review') : r.vertrauen >= ALLEIN ? pz(r.vertrauen) : T('Freigabe', 'approval'));
const fallStand = (f) => (f.status !== 'geschlossen' ? FALL_STAND()[f.status] ?? f.status : f.ergebnis === 'ohne_mensch' ? T('ohne Mensch', 'without a human') : f.ergebnis === 'mit_mensch' ? T('mit Mensch', 'with a human') : f.ergebnis === 'notfall' ? T('Notfall', 'emergency') : T('beendet', 'closed'));
const ausgang = (a) => T(a.replace('_', ' '), AUSGANG_EN[a] ?? a.replace('_', ' '));
const regelArt = (id) => (id.startsWith('N-') ? 'notfall' : 'regel');
// Wer wirklich da ist, aus stand.wohnungen (belegung im Kern). playbook.wohnungen[].gast springt nach dem Check-out schon auf die nächste Buchung.
const belegt = (id) => c.stand.wohnungen.find((x) => x.id === id);
const da = (id) => belegt(id)?.gastDa?.gast.split(' ')[0];
// Kennung vor dem Titel nur, wo sie etwas sagt (R-3, F-5). Bei Wohnungen, Häusern, Geräten und Teams ist sie nur ein technischer Schlüssel.
const MIT_ID = new Set(['regel', 'notfall', 'vorschlag', 'fall']);

// ---------- Verweise ----------

const href = (k) => c.link(`gedaechtnis/${k}`);
const gibt = (k) => N.has(k) || (k.startsWith('vorschlag/') && c.stand.vorschlaege.some((v) => `vorschlag/${v.id}` === k));
// Wiki-Link wie in Obsidian. Zeigt er auf nichts, bleibt er grau.
const L = (k, text) => `<a class="wl${gibt(k) ? '' : ' los'}" href="${href(k)}">${esc(text ?? N.get(k)?.titel ?? k.split('/').slice(1).join('/'))}</a>`;
// Mit Kennung davor, für Listen.
const IL = (k) => { const n = N.get(k), id = k.split('/')[1]; return `<a class="wl${gibt(k) ? '' : ' los'}" href="${href(k)}">${n && MIT_ID.has(n.art) && n.titel !== id ? `<span class="kenn">${esc(id)}</span>` : ''}${esc(n?.titel ?? id)}</a>`; };
const TL = (id) => `<a class="wl" href="${c.link(`gasthilfe/ticket/${id}`)}" title="${T('In der Gasthilfe öffnen', 'Open in guest help')}">${esc(id)}</a>`;
// Kennungen in Antworten des Assistenten werden zu Links: Regel, Fall, Vorschlag ins Gedächtnis, Ticket in die Gasthilfe.
// Notfallregeln heißen N-gas, N-wasser usw. und werden nur verlinkt, wenn es sie gibt.
const verlinke = (text) => esc(text).replace(/\b([RFVT])-\d+\b|\bN-[a-z]+\b/g, (m, b) => (b === 'T' ? `<a class="wl" href="${c.link(`gasthilfe/ticket/${m}`)}">${m}</a>`
  : !b && !N.has(`notfall/${m}`) ? m : `<a class="wl" href="${href(`${{ R: 'regel', F: 'fall', V: 'vorschlag' }[b] ?? 'notfall'}/${m}`)}">${m}</a>`));

const nurText = (e) => e.bedingungen.map((b) => (b.feld === 'marke' ? `${T('nur Marke', 'only brand')} ${esc(b.wert)}` : b.feld === 'haus' ? `${T('nur Haus', 'only building')} ${L(`haus/${b.wert}`)}` : `${T('nur', 'only')} ${L(`wohnung/${b.wert}`)}`));
const ortLinks = (e) => e.bedingungen.filter((b) => b.feld !== 'marke').map((b) => (b.feld === 'haus' ? `haus/${b.wert}` : `wohnung/${b.wert}`));

// ---------- Notizen und Verweise ausrechnen ----------

// Ein Verweis steht dort, wo die Angabe gespeichert ist (Regel nennt Gerät, Team, Wohnungen; Fall nennt Wohnung, Gerät, Regeln, Team; Wohnung nennt Haus und Geräte).
// Die Gegenrichtung sind die Rückverweise ("Verlinkte Erwähnungen") und wird nur gerechnet.
function baue() {
  const d = c.playbook, s = c.stand;
  N = new Map();
  R = new Map();
  const lege = (art, id, titel, links, such = '') => N.set(`${art}/${id}`, { art, id, titel, links, such: `${id} ${titel} ${such}`.toLowerCase() });
  const texte = (e) => [...e.schritte.map((x) => x.text ?? x.titel ?? ''), e.gastText].join(' ');
  for (const r of d.regeln) {
    const e = r.entwurf;
    lege('regel', r.id, r.beschreibung + (r.nur.length ? `, ${r.nur.join(', ')}` : ''), [e.ausloeser.geraet && `geraet/${e.ausloeser.geraet}`, `team/${e.team}`, ...ortLinks(e), ...r.wohnungen.map((w) => `wohnung/${w}`), ...r.ausnahmen.map((a) => `wohnung/${a.wohnungId}`), r.herkunft.fallId && `fall/${r.herkunft.fallId}`], `${texte(e)} ${regelStand(r)}`);
  }
  for (const n of d.notfallregeln) lege('notfall', n.id, `${T('Notfall', 'Emergency')} ${notfallName(n)}`, ['team/notdienst'], `${n.gastText} ${n.schritte.join(' ')}`);
  for (const v of s.vorschlaege.filter((x) => x.status === 'offen')) {
    const e = v.entwurf, p = v.pruefung;
    lege('vorschlag', v.id, v.beschreibung + nurPlain(e), [e.ausloeser.geraet && `geraet/${e.ausloeser.geraet}`, `team/${e.team}`, ...ortLinks(e), v.fallId && `fall/${v.fallId}`, p.dublette && `regel/${p.dublette}`, p.erweiterbar && `regel/${p.erweiterbar}`, ...p.widersprueche.map((x) => `regel/${x}`)], `${texte(e)} ${v.anweisung ?? ''} ${v.geloestVon}`);
  }
  for (const g of d.geraete) lege('geraet', g.key, g.name, []);
  for (const h of new Set(d.wohnungen.map((w) => w.haus))) lege('haus', h, h, [], d.wohnungen.filter((w) => w.haus === h).map((w) => w.ort).join(' '));
  for (const w of d.wohnungen) lege('wohnung', w.id, w.name, [`haus/${w.haus}`, ...w.geraete.map((g) => `geraet/${g.art}`)], `${w.ort} ${da(w.id) ?? ''} ${w.geraete.map((g) => `${g.name} ${g.marke ?? ''} ${g.modell ?? ''}`).join(' ')}`);
  for (const t of d.teams) lege('team', t.key, t.name, [], t.personen.join(' '));
  for (const f of d.faelle) lege('fall', f.id, f.beschreibung, [`wohnung/${f.wohnungId}`, f.geraet && `geraet/${f.geraet}`, ...f.regeln.map((id) => `${regelArt(id)}/${id}`), f.team && `team/${f.team}`], `${f.text} ${f.gast}`);
  for (const [k, n] of N) {
    n.links = [...new Set(n.links.filter((z) => z && z !== k && N.has(z)))];
    for (const z of n.links) R.set(z, [...(R.get(z) ?? []), k]);
  }
}
function nurPlain(e) {
  const w = (id) => c.playbook.wohnungen.find((x) => x.id === id)?.name ?? id;
  const nur = e.bedingungen.filter((b) => b.feld !== 'marke').map((b) => (b.feld === 'wohnung' ? `${T('nur', 'only')} ${w(b.wert)}` : `${T('nur Haus', 'only building')} ${b.wert}`));
  return nur.length ? `, ${nur.join(', ')}` : '';
}
const nachbarn = (k) => [...new Set([...(N.get(k)?.links ?? []), ...(R.get(k) ?? [])])];

// ---------- Bausteine einer Notiz ----------

const props = (zeilen) => `<dl class="gd-props">${zeilen.filter((z) => z && z[1]).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
const abschnitt = (titel, inhalt, extra = '') => (inhalt ? `<section class="gd-abschnitt"${extra}><h2>${titel}</h2>${inhalt}</section>` : '');
const schaltText = (x) => `${x.geraet === 'router' ? 'Router' : T('Licht', 'Light')} ${x.aktion === 'neustart' ? T('neu starten', 'restart') : T(x.aktion, { an: 'on', aus: 'off' }[x.aktion] ?? x.aktion)}`;
const schritt = (x) => x.art === 'anleitung' ? platz(x.text)
  : x.art === 'schalten' ? `${PASSER} <span class="grau">${T('Schaltet:', 'Switches:')}</span> ${schaltText(x)}`
  : `<span class="grau">Ticket:</span> ${esc(x.titel)}`;
const schritte = (liste) => (liste.length ? `<ol class="gd-schritte">${liste.map((x) => `<li>${schritt(x)}</li>`).join('')}</ol>` : `<p class="gd-leer">${T('Keine Schritte.', 'No steps.')}</p>`);
const zeilen = (liste, breit = false) => `<ul class="gd-zeilen${breit ? ' breit' : ''}">${liste.map(([links, rechts]) => `<li><span>${links}</span><span class="meta">${rechts ?? ''}</span></li>`).join('')}</ul>`;
const leer = (satz) => `<p class="gd-leer">${satz}</p>`;
const knopf = (tu, text, art = '', daten = {}) => `<button type="button" class="${art}" data-gd="${tu}"${Object.entries(daten).map(([k, v]) => (k === 'titel' ? ` title="${esc(v)}"` : ` data-${k}="${esc(v)}"`)).join('')}>${text}</button>`;

// Rückverweise, nach Art gruppiert, jeder mit einer Zeile dazu, warum er hierher zeigt.
function bezug(q, k) {
  const [qa, qid] = q.split('/'), [ka, kid] = k.split('/');
  const d = c.playbook;
  if (qa === 'regel') { const r = d.regeln.find((x) => x.id === qid); return `${ka === 'fall' ? T('gelernt · ', 'learned · ') : ka === 'team' ? 'Team · ' : ka === 'wohnung' ? (r.ausnahmen.some((a) => a.wohnungId === kid) ? T('gilt hier nicht · ', 'not here · ') : T('gilt hier · ', 'applies here · ')) : ka === 'haus' ? T('nur hier · ', 'only here · ') : ''}${regelStand(r)}`; }
  if (qa === 'fall') {
    const f = d.faelle.find((x) => x.id === qid), a = ka === 'regel' || ka === 'notfall' ? f.anwendungen.findLast((x) => x.regelId === kid) : null;
    return `${zeit(f.um)} · ${a ? esc(ausgang(a.ausgang)) : fallStand(f)}`;
  }
  if (qa === 'wohnung') {
    const w = d.wohnungen.find((x) => x.id === qid);
    if (ka === 'haus') return da(w.id) ? `${esc(da(w.id))} ${T('ist da', 'is here')}` : belegt(w.id)?.status === 'ausgecheckt' ? T('ausgecheckt', 'checked out') : T('niemand da', 'nobody there');
    const g = w.geraete.find((x) => x.art === kid);
    return esc([g?.marke, g?.modell].filter(Boolean).join(' '));
  }
  if (qa === 'vorschlag') return ka === 'regel' ? T('in der Prüfung', 'in the check') : T('zu bestätigen', 'to confirm');
  return qa === 'notfall' ? T('fest', 'fixed') : '';
}
function erwaehnungen(k) {
  const ein = [...(R.get(k) ?? [])].reverse(); // neueste Fälle zuerst
  if (!ein.length) return `<section class="gd-rueck"><h2>${T('Erwähnungen', 'Mentions')}</h2>${leer(T('Keine.', 'None.'))}</section>`;
  return `<section class="gd-rueck"><h2>${T('Erwähnungen', 'Mentions')} <span class="zahl">${ein.length}</span></h2>
    ${RANG.map((art) => {
      const von = ein.filter((q) => q.startsWith(`${art}/`));
      return von.length ? `<h3 class="eyebrow">${ART_NAME()[art]} <span class="zahl">${von.length}</span></h3>${zeilen(von.map((q) => [IL(q), bezug(q, k)]))}` : '';
    }).join('')}</section>`;
}

// ---------- Die Notizen ----------

function regelNotiz(id) {
  const d = c.playbook, r = d.regeln.find((x) => x.id === id);
  if (!r) return null;
  const e = r.entwurf, h = r.herkunft;
  const nur = nurText(e);
  // Dazugelernt (aus einem Ticket oder einer Anweisung) ist Limette, Start-Wissen bleibt grau, wie die Markierung im alten Playbook.
  const woher = h.art === 'gelernt' ? `<span class="stand an">${T('dazugelernt', 'learned')}</span> ${[h.fallId && L(`fall/${h.fallId}`, h.fallId), h.ticketId && TL(h.ticketId), h.geloestVon && esc(h.geloestVon)].filter(Boolean).join(' · ')}`
    : h.art === 'anweisung' ? `<span class="stand an">${T('dazugelernt', 'learned')}</span> ${T('Chat', 'Chat')}${h.geloestVon ? ` · ${esc(h.geloestVon)}` : ''}` : T('Start-Playbook', 'Starter playbook');
  const aktionen = r.status === 'stillgelegt' ? '' : bearbeite === id ? '' : [
    r.status === 'in_pruefung' ? knopf('frei', T('Freigeben', 'Release'), 'lime', { id }) : '',
    knopf('bearbeiten', T('Ändern', 'Edit'), r.status === 'in_pruefung' ? '' : 'voll', { id }),
    knopf('still', T('Stilllegen', 'Retire'), 'leise', { id, sicher: T('Sicher?', 'Sure?') }),
    knopf('fragen', T('Fragen', 'Ask'), 'leise', { id }),
  ].join('');
  const wohnungen = r.wohnungen.map((w) => L(`wohnung/${w}`));
  return {
    titel: N.get(`regel/${id}`).titel,
    kennung: r.id,
    aktionen,
    inhalt: `${props([
      ['Status', `<span class="stand ${r.status === 'aktiv' && r.vertrauen >= ALLEIN ? 'an' : ''}">${regelStand(r)}</span>`],
      [T('Gerät', 'Device'), e.ausloeser.geraet ? L(`geraet/${e.ausloeser.geraet}`) : `<span class="grau">${T('egal', 'any')}</span>`],
      [T('Wenn', 'When'), merkmale(e)],
      [T('Gilt für', 'Applies to'), nur.length ? nur.join(', ') : T('alle', 'all')],
      ['Team', `${L(`team/${e.team}`)}${e.eskalation.dringlichkeit !== 'normal' ? `, ${esc(dring(e.eskalation.dringlichkeit))}` : ''}`],
      [T('Vertrauen', 'Confidence'), `<span class="zahl">${pz(r.vertrauen)}</span> <span class="grau">· ${T(`${r.erfolge} geholfen, ${r.fehlschlaege} nicht${r.offen ? `, ${r.offen} offen` : ''}`, `${r.erfolge} helped, ${r.fehlschlaege} failed${r.offen ? `, ${r.offen} open` : ''}`)}</span>`],
      ['Version', `<a class="wl" href="#gd-versionen" data-gd-sprung="gd-versionen">${r.version}</a>`],
      [T('Herkunft', 'Origin'), woher],
      [T('Bestätigt', 'Confirmed'), `${esc(h.bestaetigtVon)} <span class="grau">· ${tag(h.bestaetigtUm)} ${uhr(h.bestaetigtUm)}</span>`],
    ])}
    ${bearbeite === id ? formular(r) : ''}
    ${abschnitt(T('Schritte', 'Steps'), schritte(e.schritte))}
    ${abschnitt(T('Text an den Gast', 'Message to the guest'), e.gastText ? `<p class="gd-gasttext">${platz(e.gastText)}</p>` : leer(T('Keiner.', 'None.')))}
    ${abschnitt(`${T('Wohnungen', 'Apartments')} <span class="zahl">${wohnungen.length}</span>`, wohnungen.length ? `<p class="gd-linkliste">${wohnungen.join('')}</p>` : leer(T('Keine.', 'None.')))}
    ${r.ausnahmen.length ? abschnitt(T('Gilt nicht in', 'Does not apply in'), zeilen(r.ausnahmen.map((a) => [L(`wohnung/${a.wohnungId}`), `${esc(a.grund)}, ${esc(a.von)}`]))) : ''}
    ${abschnitt(`${T('Versionen', 'Versions')} <span class="zahl">${r.versionen.length}</span>`, versionen(r), ' id="gd-versionen"')}`,
  };
}

// Auslöser in einer Zeile: Gerät, Fehlercode, Merkmale. Ohne Gerät, wo das Gerät schon eine eigene Zeile hat.
const merkmale = (e) => [e.ausloeser.fehlercode && `${T('Fehler', 'Error')} ${esc(e.ausloeser.fehlercode)}`, ...e.ausloeser.symptome.map((x) => esc(name(c.playbook.vokabular.symptome, x)))].filter(Boolean).join(' · ') || `<span class="grau">${T('jede Meldung', 'any report')}</span>`;
const wenn = (e) => [esc(name(c.playbook.vokabular.geraete, e.ausloeser.geraet ?? '') || T('egal', 'any')), e.ausloeser.fehlercode && `${T('Fehler', 'Error')} ${esc(e.ausloeser.fehlercode)}`, ...e.ausloeser.symptome.map((x) => esc(name(c.playbook.vokabular.symptome, x)))].filter(Boolean).join(' · ');
function versionen(r) {
  return `<ol class="gd-versionen">${r.versionen.map((v, i) => `<li class="${i ? 'alt' : ''}">
    <span class="v zahl">V${v.version}</span>
    <div>
      <p><b>${VERSION_ART()[v.art] ?? esc(v.art)}</b>${i ? '' : ` <span class="gilt">${T('gilt', 'current')}</span>`}<br><span class="grau">${esc(v.von)}, ${tag(v.um)} ${T('um', 'at')} ${uhr(v.um)}</span></p>
      ${v.aenderungen.length ? `<ul class="gd-punkte">${v.aenderungen.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : v.art !== 'hand' && v.art !== 'start' && v.text ? `<p>${esc(v.text)}</p>` : ''}
      <p class="grau klein">${T(`${v.erfolge} geholfen, ${v.fehlschlaege} nicht`, `${v.erfolge} helped, ${v.fehlschlaege} failed`)}</p>
      ${i ? `<details class="gd-damals"><summary>${T('Ansehen', 'View')}</summary>${props([[T('Wenn', 'When'), wenn(v.entwurf)], [T('Dann', 'Then'), schritte(v.entwurf.schritte)], [T('Gast erfährt', 'Guest is told'), platz(v.entwurf.gastText)], [T('Sonst', 'Otherwise'), esc(c.playbook.teamNamen[v.entwurf.team] ?? v.entwurf.team)]])}</details>` : ''}
    </div>
  </li>`).join('')}</ol>`;
}

// ---------- Von Hand ändern, mit Vorab-Prüfung beim Tippen ----------

const wahl = (liste, jetzt) => liste.map(([k, n]) => `<option value="${esc(k)}"${k === jetzt ? ' selected' : ''}>${esc(n)}</option>`).join('');
function formular(r) {
  const d = c.playbook, e = r.entwurf, id = r.id;
  const marke = e.bedingungen.find((b) => b.feld === 'marke')?.wert ?? '';
  const bleibt = e.schritte.filter((x) => x.art !== 'anleitung');
  const p = probe?.id === id ? probe : null;
  return `<form class="gd-form gd-aendern" data-gd="speichern" data-id="${esc(id)}">
    <h2>${T('Ändern', 'Edit')} <span class="grau">V${r.version + 1}</span></h2>
    <div class="zwei">
      <div><label for="gd-g-${id}">${T('Gerät', 'Device')}</label><select id="gd-g-${id}"><option value="">${T('egal', 'any')}</option>${wahl(d.vokabular.geraete.map((g) => [g.key, g.name]), e.ausloeser.geraet)}</select></div>
      <div><label for="gd-c-${id}">${T('Fehlercode', 'Error code')}</label><input type="text" id="gd-c-${id}" value="${esc(e.ausloeser.fehlercode ?? '')}" autocomplete="off"></div>
      <div><label for="gd-m-${id}">${T('Marke', 'Brand')}</label><input type="text" id="gd-m-${id}" list="gd-marken" value="${esc(marke)}" autocomplete="off"><datalist id="gd-marken">${d.vokabular.marken.map((m) => `<option value="${esc(m)}">`).join('')}</datalist></div>
      <div><label for="gd-t-${id}">Team</label><select id="gd-t-${id}">${wahl(Object.entries(d.teamNamen).filter(([k]) => k !== 'notdienst'), e.team)}</select></div>
      <div><label for="gd-d-${id}">${T('Dringlichkeit', 'Urgency')}</label><select id="gd-d-${id}">${wahl(['normal', 'hoch', 'dringend'].map((x) => [x, dring(x)]), e.eskalation.dringlichkeit)}</select></div>
    </div>
    <fieldset><legend>${T('Merkmale', 'Signs')}</legend>
      <div class="haken">${d.vokabular.symptome.map((x) => `<label><input type="checkbox" id="gd-s-${id}-${x.key}"${e.ausloeser.symptome.includes(x.key) ? ' checked' : ''}> ${esc(x.name)}</label>`).join('')}</div>
    </fieldset>
    ${bleibt.length ? `<fieldset><legend>${T('Fest', 'Fixed')}</legend><ul class="gd-punkte">${bleibt.map((x) => `<li>${schritt(x)}</li>`).join('')}</ul></fieldset>` : ''}
    <label for="gd-sch-${id}">${T('Schritte, einer pro Zeile', 'Steps, one per line')}</label><textarea id="gd-sch-${id}" rows="4">${esc(e.schritte.filter((x) => x.art === 'anleitung').map((x) => x.text).join('\n'))}</textarea>
    <label for="gd-tx-${id}">${T('Text an den Gast', 'Message to the guest')}</label><textarea id="gd-tx-${id}" rows="2">${esc(e.gastText)}</textarea>
    ${vorab(p)}
    <div class="gd-knoepfe">
      <button class="lime"${p?.antwort && !p.antwort.fehler && !(p.code && !p.antwort.entwurf.ausloeser.fehlercode) ? '' : ' disabled'}>${T(`V${r.version + 1} speichern`, `Save V${r.version + 1}`)}</button>
      ${knopf('abbrechen', T('Abbrechen', 'Cancel'))}
    </div>
  </form>`;
}

// Was der Server zur Fassung im Formular sagt: was sich ändert, ob sie durch die Prüfung kommt, und wie sie auf frühere Fälle gewirkt hätte.
function vorab(p) {
  const kopf = `<p class="eyebrow">${T('Vorab-Prüfung', 'Pre-check')}</p>`;
  if (!p) return `<div class="gd-probe">${kopf}<p class="grau">…</p></div>`;
  if (p.fehler) return `<div class="gd-probe">${kopf}<p class="alarm">${esc(p.fehler)}</p></div>`;
  const a = p.antwort, pr = a.pruefung;
  const pruef = [];
  if (pr.gesperrt) pruef.push(`<b class="alarm">${T('Nicht möglich:', 'Not possible:')} ${esc(pr.gesperrt)}</b>`);
  if (pr.dublette) pruef.push(`<b class="alarm">${T('Doppelt:', 'Duplicate:')} ${L(`regel/${pr.dublette}`, pr.dublette)}</b>`);
  if (pr.widersprueche.length) pruef.push(`<b class="alarm">${T('Widerspruch:', 'Conflict:')} ${pr.widersprueche.map((x) => L(`regel/${x}`, x)).join(', ')}</b>`);
  const codeWeg = p.code && !a.entwurf.ausloeser.fehlercode;
  if (codeWeg) pruef.push(T(`Fehlercode „${esc(p.code)}“ ungültig, z. B. E24`, `Error code “${esc(p.code)}” invalid, e.g. E24`));
  pruef.push(...pr.hinweise.map(verlinke));
  if (!pruef.length) pruef.push(T('Keine Konflikte.', 'No conflicts.'));
  const urteil = codeWeg ? `<span class="alarm">${T('Fehlercode ungültig', 'Invalid error code')}</span>` : !a.fehler ? T('Bereit', 'Ready') : a.aenderungen.length ? `<span class="alarm">${esc(a.fehler)}</span>` : `<span class="grau">${T('Unverändert', 'Unchanged')}</span>`;
  return `<div class="gd-probe">${kopf}
    <h3>${T('Änderungen', 'Changes')}</h3>
    ${a.aenderungen.length ? `<ul class="gd-punkte">${a.aenderungen.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="grau">–</p>'}
    <h3>${T('Prüfung', 'Check')}</h3>
    <p>${pruef.join('<br>')}</p>
    <h3>${T('Rückblick', 'Look back')}</h3>
    ${rueckblick(a.rueckblick)}
    <p class="urteil">${urteil}</p>
  </div>`;
}

// Rückblick gegen frühere Fälle, gleich für Handänderung und Vorschlag: Zahlen, dann bis zu sechs Treffer.
function rueckblick(rb) {
  const zeigen = rb.treffer.slice(0, 6);
  return `<p>${T(`${rb.treffer.length} von ${rb.geprueft} Fällen passend`, `${rb.treffer.length} of ${rb.geprueft} cases matched`)}${rb.greift ? `, ${rb.greift} ${T('allein', 'on its own')}` : ''}${rb.konflikte ? `, <b>${rb.konflikte} ${T('Gleichstand', 'tied')}</b>` : ''}</p>
    ${zeigen.length ? zeilen(zeigen.map((t) => [`${IL(`fall/${t.fallId}`)}${t.neu ? ` <b>${T('neu', 'new')}</b>` : ''}${t.text ? ` <span class="grau">${T(`„${esc(t.text)}“`, `“${esc(t.text)}”`)}</span>` : ''}`, `${esc(t.wohnung)}, ${zeit(t.um)} · ${esc(t.damals)} → ${esc(t.dann)}`]), true) : ''}
    ${rb.treffer.length > zeigen.length ? `<p class="grau">+${rb.treffer.length - zeigen.length}</p>` : ''}`;
}

const wert = (id) => document.getElementById(id)?.value.trim() ?? '';
const zeilenAus = (id) => wert(id).split('\n').map((z) => z.trim()).filter(Boolean);

// Baut aus dem Formular den vollständigen Entwurf. Schalt- und Ticket-Schritte bleiben an ihrer Stelle, die Schritte für den Gast stehen dort, wo sie vorher standen.
function entwurfAusFormular(r) {
  const e = r.entwurf, id = r.id, marke = wert(`gd-m-${id}`);
  const fest = e.schritte.filter((x) => x.art !== 'anleitung');
  let ab = e.schritte.findIndex((x) => x.art === 'anleitung');
  if (ab < 0) ab = e.schritte.findIndex((x) => x.art === 'ticket');
  const davor = ab < 0 ? fest.length : e.schritte.slice(0, ab).filter((x) => x.art !== 'anleitung').length;
  const anleitung = zeilenAus(`gd-sch-${id}`).map((text) => ({ art: 'anleitung', text }));
  return {
    ...e,
    ausloeser: { klasse: e.ausloeser.klasse, geraet: wert(`gd-g-${id}`) || undefined, fehlercode: wert(`gd-c-${id}`) || undefined, symptome: c.playbook.vokabular.symptome.map((x) => x.key).filter((k) => document.getElementById(`gd-s-${id}-${k}`)?.checked) },
    bedingungen: [...e.bedingungen.filter((b) => b.feld !== 'marke'), ...(marke ? [{ feld: 'marke', wert: marke }] : [])],
    schritte: [...fest.slice(0, davor), ...anleitung, ...fest.slice(davor)],
    team: wert(`gd-t-${id}`),
    eskalation: { dringlichkeit: wert(`gd-d-${id}`) },
    gastText: wert(`gd-tx-${id}`),
  };
}

let lauf = 0, takt;
async function pruefeJetzt() {
  const id = bearbeite, r = id && c.playbook.regeln.find((x) => x.id === id);
  if (!r || !document.getElementById(`gd-tx-${id}`)) return;
  const nr = ++lauf, code = wert(`gd-c-${id}`);
  let neu;
  try {
    neu = { id, code, antwort: await sende(`/api/regel/${encodeURIComponent(id)}/pruefen`, { entwurf: entwurfAusFormular(r) }) };
  } catch (e) {
    neu = { id, fehler: e.message };
  }
  if (nr !== lauf || bearbeite !== id) return; // inzwischen wurde weitergetippt oder abgebrochen
  probe = neu;
  male();
}

// ---------- Notfall, Vorschlag, Fall, Gerät, Haus, Wohnung, Team ----------

function notfallNotiz(id) {
  const n = c.playbook.notfallregeln.find((x) => x.id === id);
  if (!n) return null;
  // Der Gasttext liegt fest auf Deutsch und Englisch vor: oben steht die Sprache der Seite, unten die andere.
  const de = { text: n.gastText, schritte: n.schritte }, [oben, unten] = sprache() === 'en' ? [n.en, de] : [de, n.en];
  return {
    titel: `${T('Notfall', 'Emergency')} ${notfallName(n)}`,
    kennung: n.id,
    aktionen: `<span class="gd-gesperrt">${ic('schloss')} ${T('Gesperrt', 'Locked')}</span>`,
    inhalt: `${props([
      ['Status', T('fest', 'fixed')],
      ['Team', `${L('team/notdienst')}, ${dring('kritisch')}`],
      [T('Lampe', 'Lamp'), `${PASSER} ${n.licht ? T('blinkt', 'flashes') : T('unverändert', 'unchanged')} <span class="grau">· ${esc(n.lichtGrund)}</span>`],
    ])}
    <p class="gd-callout alarm-rand"><b class="eyebrow">${ic('schloss')} ${T('Gesperrt', 'Locked')}</b>${T('Nie gelernt, läuft immer zuerst.', 'Never learned, always runs first.')}</p>
    ${abschnitt(T('Text an den Gast', 'Message to the guest'), `<p class="gd-gasttext">${esc(oben.text)}</p>`)}
    ${abschnitt(T('Schritte', 'Steps'), `<ol class="gd-schritte">${oben.schritte.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>`)}
    ${abschnitt(T('Englisch', 'German'), `<p class="gd-gasttext">${esc(unten.text)}</p><ol class="gd-schritte">${unten.schritte.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>`)}`,
  };
}

function vorschlagNotiz(id) {
  const s = c.stand, v = s.vorschlaege.find((x) => x.id === id);
  if (!v) return null;
  const e = v.entwurf, p = v.pruefung, offen = v.status === 'offen';
  const diktiert = v.quelle === 'anweisung', zuSpaet = v.gastRueckmeldung === 'nicht_geholfen';
  const nur = nurText(e);
  const woher = diktiert ? `${T('Anweisung', 'Instruction')} · ${esc(v.geloestVon)} · ${uhr(v.erstelltUm)}: ${T(`„${esc(v.anweisung)}“`, `“${esc(v.anweisung)}”`)}`
    : `${[TL(v.ticketId), v.fallId && L(`fall/${v.fallId}`, v.fallId), esc(v.geloestVon), uhr(v.erstelltUm)].filter(Boolean).join(' · ')}${v.fall?.text ? `<br>${T(`„${esc(v.fall.text)}“`, `“${esc(v.fall.text)}”`)}` : ''}`;
  const pruef = [];
  if (p.gesperrt) pruef.push(`<b class="alarm">${T('Nicht möglich:', 'Not possible:')} ${esc(p.gesperrt)}</b>`);
  if (p.dublette) pruef.push(`${T('Gibt es schon:', 'Already exists:')} ${L(`regel/${p.dublette}`, p.dublette)}`);
  if (p.widersprueche.length) pruef.push(`<b>${T('Widerspruch:', 'Conflict:')} ${p.widersprueche.map((x) => L(`regel/${x}`, x)).join(', ')}</b>`);
  if (p.erweiterbar) pruef.push(`${T('Gleiche Lösung:', 'Same solution:')} ${L(`regel/${p.erweiterbar}`, p.erweiterbar)}`);
  pruef.push(...p.hinweise.map(verlinke));
  if (!pruef.length) pruef.push(T('Keine Konflikte.', 'No conflicts.'));
  const rb = v.rueckblick;
  const bestaetigen = !offen || p.gesperrt || zuSpaet ? ''
    : p.widersprueche.length ? `${knopf('bestaetigen', T(`${esc(p.widersprueche[0])} ersetzen`, `Replace ${esc(p.widersprueche[0])}`), 'lime', { id, wie: 'ersetzen' })}${v.fall ? knopf('bestaetigen', T('Nur hier', 'Only here'), '', { id, wie: 'nur_hier' }) : ''}`
    : p.erweiterbar ? `${knopf('bestaetigen', T(`Mit ${esc(p.erweiterbar)} zusammenlegen`, `Merge with ${esc(p.erweiterbar)}`), 'lime', { id, wie: 'erweitern' })}${knopf('bestaetigen', T('Eigene Regel', 'Separate rule'), '', { id })}`
    : knopf('bestaetigen', T('Bestätigen', 'Confirm'), 'lime', { id });
  const aktionen = offen ? `${bestaetigen}${knopf('vAendern', vAendern === id ? T('Schließen', 'Close') : T('Ändern', 'Edit'), '', { id })}${knopf('ablehnen', T('Ablehnen', 'Reject'), 'leise', { id })}` : '';
  const entschieden = offen ? '' : v.status === 'abgelehnt' ? `${T('abgelehnt', 'rejected')} · ${esc(v.entschiedenVon)}, ${zeit(v.entschiedenUm)}`
    : `${T('bestätigt', 'confirmed')} · ${esc(v.entschiedenVon)}, ${zeit(v.entschiedenUm)} · ${ERGEBNIS()[v.ergebnis.art] ?? ''} ${L(`regel/${v.ergebnis.regelId}`, v.ergebnis.regelId)}`;
  return {
    titel: v.beschreibung + nurPlain(e),
    kennung: v.id,
    aktionen,
    inhalt: `${props([
      ['Status', offen ? `<span class="stand an">${T('zu bestätigen', 'to confirm')}</span>` : entschieden],
      [T('Gerät', 'Device'), e.ausloeser.geraet ? L(`geraet/${e.ausloeser.geraet}`) : `<span class="grau">${T('egal', 'any')}</span>`],
      [T('Wenn', 'When'), merkmale(e)],
      [T('Gilt für', 'Applies to'), nur.length ? nur.join(', ') : T('alle', 'all')],
      ['Team', `${L(`team/${e.team}`)}${e.eskalation.dringlichkeit !== 'normal' ? `, ${esc(dring(e.eskalation.dringlichkeit))}` : ''}`],
      diktiert ? null : [T('Gast', 'Guest'), RUECK()[v.gastRueckmeldung]],
      [T('Herkunft', 'Origin'), woher],
    ])}
    ${vAendern === id && offen ? vorschlagFormular(v) : ''}
    ${abschnitt(T('Schritte', 'Steps'), schritte(e.schritte))}
    ${abschnitt(T('Text an den Gast', 'Message to the guest'), e.gastText ? `<p class="gd-gasttext">${platz(e.gastText)}</p>` : leer(T('Keiner.', 'None.')))}
    ${v.weggelassen.length ? abschnitt(T('Weggelassen', 'Left out'), `<p class="gd-gestrichen">${v.weggelassen.map((w) => `<span>${esc(w)}</span>`).join('')}</p>`) : ''}
    ${offen ? abschnitt(T('Prüfung', 'Check'), `<p>${pruef.join('<br>')}</p>`) : ''}
    ${rb ? abschnitt(T('Rückblick', 'Look back'), rueckblick(rb)) : ''}`,
  };
}

function vorschlagFormular(v) {
  const s = c.stand, e = v.entwurf, id = v.id;
  const marke = e.bedingungen.find((b) => b.feld === 'marke')?.wert ?? '';
  return `<form class="gd-form" data-gd="vSpeichern" data-id="${esc(id)}">
    <h2>${T('Ändern', 'Edit')}</h2>
    <div class="zwei">
      <div><label for="gd-vg-${id}">${T('Gerät', 'Device')}</label><select id="gd-vg-${id}"><option value="">${T('egal', 'any')}</option>${wahl(s.vokabular.geraete.map((g) => [g.key, g.name]), e.ausloeser.geraet)}</select></div>
      <div><label for="gd-vt-${id}">Team</label><select id="gd-vt-${id}">${wahl(Object.entries(c.playbook.teamNamen).filter(([k]) => k !== 'notdienst'), e.team)}</select></div>
      <div><label for="gd-vc-${id}">${T('Fehlercode', 'Error code')}</label><input type="text" id="gd-vc-${id}" value="${esc(e.ausloeser.fehlercode ?? '')}" autocomplete="off"></div>
      <div><label for="gd-vm-${id}">${T('Marke', 'Brand')}</label><input type="text" id="gd-vm-${id}" value="${esc(marke)}" autocomplete="off"></div>
    </div>
    <fieldset><legend>${T('Merkmale', 'Signs')}</legend>
      <div class="haken">${s.vokabular.symptome.map((x) => `<label><input type="checkbox" id="gd-vs-${id}-${x.key}"${e.ausloeser.symptome.includes(x.key) ? ' checked' : ''}> ${esc(x.name)}</label>`).join('')}</div>
    </fieldset>
    <label for="gd-vsch-${id}">${T('Schritte, einer pro Zeile', 'Steps, one per line')}</label><textarea id="gd-vsch-${id}" rows="4">${esc(e.schritte.filter((x) => x.art === 'anleitung').map((x) => x.text).join('\n'))}</textarea>
    <label for="gd-vtx-${id}">${T('Text an den Gast', 'Message to the guest')}</label><textarea id="gd-vtx-${id}" rows="2">${esc(e.gastText)}</textarea>
    <div class="gd-knoepfe"><button class="voll">${T('Übernehmen', 'Apply')}</button>${knopf('vAendern', T('Abbrechen', 'Cancel'), '', { id })}</div>
  </form>`;
}

function fallNotiz(id) {
  const d = c.playbook, f = d.faelle.find((x) => x.id === id);
  if (!f) return null;
  // Überstimmen geht nur, solange eine gelernte Regel hier offen ist oder geholfen hat (wie im Kern, lernen.ts ueberstimme). Danach steht oben, was entschieden wurde.
  const fremd = f.anwendungen.some((a) => !a.regelId.startsWith('N-') && (a.ausgang === 'offen' || a.ausgang === 'geholfen')) && !f.notfall;
  const ueber = f.anwendungen.filter((a) => a.ausgang === 'ueberstimmt');
  const ueberText = f.protokoll.findLast((p) => p.art === 'ueberstimmt')?.begruendung[0];
  return {
    titel: f.beschreibung,
    kennung: f.id,
    aktionen: [
      fremd && f.protokoll.length ? `${knopf('ueberstimmen', T('Ausnahme hier', 'Exception here'), '', { id, wie: 'ausnahme', titel: T('Regel gilt hier nicht mehr', 'Rule no longer applies here') })}${knopf('ueberstimmen', T('Prüfen lassen', 'Send to review'), '', { id, wie: 'pruefung' })}` : '',
      c.stand.gespraeche.some((g) => g.buchungId === f.buchungId) ? `<a class="knopf" href="${c.link(`gasthilfe/gespraech/${f.buchungId}`)}">${T('Gespräch', 'Conversation')}</a>` : '',
    ].join(''),
    inhalt: `${f.text ? `<blockquote class="gd-zitat">${T(`„${esc(f.text)}“`, `“${esc(f.text)}”`)}<cite>${esc(f.gast)}, ${zeit(f.um)}</cite></blockquote>` : ''}
    ${props([
      [T('Stand', 'State'), fallStand(f)],
      [T('Gemeldet', 'Reported'), f.text ? '' : zeit(f.um)],
      [T('Wohnung', 'Apartment'), L(`wohnung/${f.wohnungId}`)],
      [T('Gerät', 'Device'), f.geraet ? L(`geraet/${f.geraet}`) : ''],
      [T('Erkannt', 'Recognised'), esc(QUELLE()[f.quelle] ?? f.quelle)],
      [T('Überstimmt', 'Overruled'), ueber.length ? `${ueber.map((a) => L(`regel/${a.regelId}`, a.regelId)).join(', ')}${ueberText ? ` <span class="grau">· ${esc(ueberText)}</span>` : ''}` : ''],
      ['Ticket', f.ticketId ? `${TL(f.ticketId)}${f.team ? ` ${T('bei', 'with')} ${L(`team/${f.team}`)}` : ''}` : ''],
    ])}
    ${abschnitt(T('Protokoll', 'Log'), f.protokoll.length ? `<ul class="gd-protokoll">${f.protokoll.map((p) => `<li><span class="zahl grau">${uhr(p.um)}</span><span>${p.begruendung.map(verlinke).join('<br>')}</span></li>`).join('')}</ul>` : leer(T('Keins.', 'None.')))}
    ${f.anwendungen.length ? abschnitt(T('Angewendet', 'Applied'), zeilen(f.anwendungen.map((a) => [`${L(`${regelArt(a.regelId)}/${a.regelId}`, a.regelId)} <span class="grau">V${a.version}</span>`, `${uhr(a.um)} · ${esc(ausgang(a.ausgang))}${a.freigabeVon ? `, ${T('Freigabe', 'approved')} ${esc(a.freigabeVon)}` : ''}`]))) : ''}`,
  };
}

// Was der Assistent mit einem Gerät kann, aus den Regeln dazu gerechnet.
function kann(key) {
  const rs = c.playbook.regeln.filter((r) => r.entwurf.ausloeser.geraet === key && r.status !== 'stillgelegt');
  const allein = rs.filter((r) => r.status === 'aktiv' && r.vertrauen >= ALLEIN);
  if (allein.length) return `${T('löst allein', 'solves on its own')}: ${allein.map((r) => L(`regel/${r.id}`, r.id)).join(', ')}`;
  if (rs.length) return `${T('nicht allein', 'not on its own')}: ${rs.map((r) => L(`regel/${r.id}`, r.id)).join(', ')}`;
  return T('nichts', 'nothing');
}

function geraetNotiz(key) {
  const g = c.playbook.geraete.find((x) => x.key === key);
  if (!g) return null;
  const offen = c.stand.tickets.filter((t) => !erledigt(t) && t.merkmale?.geraet === key);
  return {
    titel: g.name,
    kennung: '',
    aktionen: '',
    inhalt: `${props([
      [T('Kann', 'Can'), kann(key)],
      [T('Wohnungen', 'Apartments'), `<span class="zahl">${g.wohnungen.length}</span>`],
      [T('Offene Tickets', 'Open tickets'), offen.length ? offen.map((t) => TL(t.id)).join(' ') : ''],
    ])}`,
  };
}

function hausNotiz(h) {
  const ws = c.playbook.wohnungen.filter((w) => w.haus === h);
  if (!ws.length) return null;
  const nurHier = c.playbook.regeln.filter((r) => r.entwurf.bedingungen.some((b) => b.feld === 'haus' && b.wert === h) && r.status !== 'stillgelegt');
  return {
    titel: h,
    kennung: '',
    aktionen: '',
    inhalt: `${props([
      [T('Ort', 'Location'), esc([...new Set(ws.map((w) => w.ort))].join(', '))],
      [T('Wohnungen', 'Apartments'), `<span class="zahl">${ws.length}</span>`],
      [T('Gerade da', 'Here now'), ((n) => (n ? `${n} ${n === 1 ? T('Gast', 'guest') : T('Gäste', 'guests')}` : T('niemand', 'nobody')))(ws.filter((w) => da(w.id)).length)],
      [T('Eigene Regeln', 'Own rules'), nurHier.length ? nurHier.map((r) => L(`regel/${r.id}`, r.id)).join(', ') : `<span class="grau">${T('keine', 'none')}</span>`],
    ])}`,
  };
}

function wohnungNotiz(id) {
  const w = c.playbook.wohnungen.find((x) => x.id === id);
  if (!w) return null;
  const SCH = { licht: T('Licht', 'Light'), router: 'Router' };
  const b = belegt(id);
  return {
    titel: w.name,
    kennung: w.haus,
    aktionen: `<a class="knopf" href="${c.link(`gasthilfe/wohnung/${w.id}`)}">${T('Gasthilfe', 'Guest help')}</a><a class="knopf" href="${mit(`/w/${encodeURIComponent(w.id)}`)}" target="_blank" rel="noopener">${T('Gast-Seite', 'Guest page')}</a>`,
    inhalt: `${props([
      [T('Haus', 'Building'), L(`haus/${w.haus}`)],
      [T('Ort', 'Location'), esc(w.ort)],
      [T('Gerade da', 'Here now'), da(w.id) ? esc(da(w.id)) : `<span class="grau">${T('niemand', 'nobody')}${b?.status === 'ausgecheckt' ? T(', ausgecheckt', ', checked out') : ''}</span>`],
      [T('Kommt', 'Arriving'), b?.kommt ? `${esc(b.kommt.gast.split(' ')[0])} ${T('am', 'on')} ${tag(b.kommt.von)}` : ''],
      [T('Schaltbar', 'Switchable'), w.steckdosen.length ? `${PASSER} ${w.steckdosen.map((x) => SCH[x] ?? esc(x)).join(', ')}` : ''],
    ])}
    ${abschnitt(T('Ausstattung', 'Equipment'), w.geraete.length ? zeilen(w.geraete.map((g) => [L(`geraet/${g.art}`, g.name), esc([g.marke, g.modell].filter(Boolean).join(' '))])) : leer(T('Keine.', 'None.')))}`,
  };
}

function teamNotiz(key) {
  const t = c.playbook.teams.find((x) => x.key === key);
  if (!t) return null;
  return {
    titel: t.name,
    kennung: '',
    aktionen: '',
    inhalt: `${props([
      [T('Personen', 'People'), t.personen.length ? esc(t.personen.join(', ')) : `<span class="grau">${T('niemand', 'nobody')}</span>`],
    ])}
    ${abschnitt(`${T('Offene Tickets', 'Open tickets')} <span class="zahl">${t.tickets.length}</span>`, t.tickets.length ? zeilen(t.tickets.map((x) => [`${TL(x.id)} ${esc(x.titel)}`, `${x.fallId ? L(`fall/${x.fallId}`, x.fallId) : ''}${x.dringlichkeit !== 'normal' ? ` · <b class="${x.dringlichkeit === 'kritisch' || x.dringlichkeit === 'dringend' ? 'alarm' : ''}">${esc(dring(x.dringlichkeit))}</b>` : ''}`])) : leer(T('Keine.', 'None.')))}`,
  };
}

// ---------- Startnotiz: was der Assistent kann ----------

function uebersicht() {
  const d = c.playbook, s = c.stand;
  const regel = (r) => [IL(`regel/${r.id}`), `${pz(r.vertrauen)} · ${T(`${r.erfolge} geholfen`, `${r.erfolge} helped`)}`];
  const aktiv = d.regeln.filter((r) => r.status === 'aktiv');
  const allein = aktiv.filter((r) => r.vertrauen >= ALLEIN), frei = aktiv.filter((r) => r.vertrauen < ALLEIN);
  const pruef = d.regeln.filter((r) => r.status === 'in_pruefung'), still = d.regeln.filter((r) => r.status === 'stillgelegt');
  const vs = s.vorschlaege.filter((v) => v.status === 'offen');
  const beimTeam = s.tickets.filter((t) => !erledigt(t) && t.art === 'gast');
  const ohneRegel = d.geraete.filter((g) => !d.regeln.some((r) => r.status !== 'stillgelegt' && r.entwurf.ausloeser.geraet === g.key));
  // Warum eine Gastmeldung beim Team liegt, obwohl es zum Gerät Regeln gibt: Freigabe nötig, hat nicht geholfen, passt hier nicht.
  const ids = (liste) => liste.map((id) => L(`regel/${id}`, id)).join(', ');
  const warumTeam = (t) => {
    const frei = t.vorschlagRegeln.filter((x) => x.passt).map((x) => x.id);
    const schief = [...new Set(d.faelle.filter((f) => t.fallIds.includes(f.id)).flatMap((f) => f.anwendungen.filter((a) => !a.regelId.startsWith('N-') && (a.ausgang === 'nicht_geholfen' || a.ausgang === 'ueberstimmt')).map((a) => a.regelId)))];
    const zumGeraet = d.regeln.filter((x) => x.status !== 'stillgelegt' && t.merkmale?.geraet && x.entwurf.ausloeser.geraet === t.merkmale.geraet).map((x) => x.id);
    return frei.length ? `${ids(frei)} ${T('braucht Freigabe', 'needs approval')}` : schief.length ? `${ids(schief)} ${T('hat nicht geholfen', 'did not help')}` : t.vorschlagRegeln.length ? `${ids(t.vorschlagRegeln.map((x) => x.id))} ${T('passt hier nicht', 'does not fit here')}` : zumGeraet.length ? `${ids(zumGeraet)} ${T('greift hier nicht', 'does not apply here')}` : T('keine Regel dazu', 'no rule for it');
  };
  // Zuletzt entschieden: bestätigte und abgelehnte Vorschläge, dazu Handänderungen und Freigaben. Was aus einem Vorschlag kam, steht nur einmal da.
  const zuletzt = [
    ...s.vorschlaege.filter((v) => v.status !== 'offen' && v.entschiedenUm).map((v) => ({ um: v.entschiedenUm, zeile: [`<a class="wl" href="${href(`vorschlag/${v.id}`)}"><span class="kenn">${esc(v.id)}</span>${esc(v.beschreibung)}</a>`, `${esc(v.entschiedenVon)}, ${zeit(v.entschiedenUm)} · ${v.status === 'abgelehnt' ? T('abgelehnt', 'rejected') : `${T('bestätigt', 'confirmed')}, ${ERGEBNIS()[v.ergebnis.art] ?? ''} ${L(`regel/${v.ergebnis.regelId}`, v.ergebnis.regelId)}`}`] })),
    ...d.regeln.flatMap((x) => x.versionen.filter((v) => v.art === 'hand' || v.art === 'freigabe').map((v) => ({ um: v.um, zeile: [IL(`regel/${x.id}`), `${esc(v.von)}, ${zeit(v.um)} · V${v.version} ${VERSION_ART()[v.art]}`] }))),
  ].sort((a, b) => b.um.localeCompare(a.um)).slice(0, 6);
  const gruppe = (titel, inhalt) => `<section class="gd-abschnitt"><h2>${titel}</h2>${inhalt}</section>`;
  const keine = leer(T('Keine.', 'None.'));
  return {
    titel: T('Was der Assistent kann', 'What the assistant can do'),
    kennung: '',
    aktionen: '',
    inhalt: `${props([
      [T('Regeln', 'Rules'), T(`<span class="zahl">${aktiv.length}</span> aktiv, <span class="zahl">${allein.length}</span> allein`, `<span class="zahl">${aktiv.length}</span> active, <span class="zahl">${allein.length}</span> on their own`)],
      [T('Zu bestätigen', 'To confirm'), `<span class="zahl">${vs.length}</span>`],
      [T('Notfallregeln', 'Emergency rules'), `<span class="zahl">${d.notfallregeln.length}</span> ${T('fest', 'fixed')}`],
      [T('Ohne Menschen', 'Without humans'), `<span class="zahl">${s.kennzahl.anteil}${T('&nbsp;%', '%')}</span> <span class="grau">· <a class="wl" href="${c.link('zahlen')}">${T('Zahlen', 'Numbers')}</a></span>`],
    ])}
    ${vs.length ? gruppe(`${T('Zu bestätigen', 'To confirm')} <span class="zahl">${vs.length}</span>`, zeilen(vs.map((v) => [IL(`vorschlag/${v.id}`), `${v.quelle === 'anweisung' ? T('Anweisung', 'Instruction') : 'Ticket'} · ${esc(v.geloestVon)}`]))) : ''}
    ${gruppe(`${T('Löst allein', 'Solves on its own')} <span class="zahl">${allein.length}</span>`, allein.length ? zeilen(allein.map(regel)) : keine)}
    ${gruppe(`${T('Mit Freigabe', 'With approval')} <span class="zahl">${frei.length}</span> <span class="grau">${T('unter 70&nbsp;%', 'below 70%')}</span>`, frei.length ? zeilen(frei.map(regel)) : keine)}
    ${gruppe(`${T('In Prüfung', 'Under review')} <span class="zahl">${pruef.length}</span> <span class="grau">${T('unter 60&nbsp;%', 'below 60%')}</span>`, pruef.length ? zeilen(pruef.map(regel)) : keine)}
    ${gruppe(T('Immer ein Mensch', 'Always a human'), `
      <h3 class="eyebrow">${ic('schloss')} ${T('Notfälle', 'Emergencies')}</h3>${zeilen(d.notfallregeln.map((n) => [IL(`notfall/${n.id}`), T('fest · Notdienst', 'fixed · emergency service')]))}
      <h3 class="eyebrow">${T('Beim Team', 'With the team')} <span class="zahl">${beimTeam.length}</span></h3>${beimTeam.length ? zeilen(beimTeam.map((t) => [`${TL(t.id)} ${esc(t.titel)}`, `${t.merkmale?.geraet && N.has(`geraet/${t.merkmale.geraet}`) ? `${L(`geraet/${t.merkmale.geraet}`)} · ` : ''}${warumTeam(t)}`])) : keine}
      <h3 class="eyebrow">${T('Geräte ohne Regel', 'Devices without a rule')} <span class="zahl">${ohneRegel.length}</span></h3>${ohneRegel.length ? `<p class="gd-linkliste">${ohneRegel.map((g) => L(`geraet/${g.key}`)).join('')}</p>` : keine}`)}
    ${still.length ? gruppe(`${T('Stillgelegt', 'Retired')} <span class="zahl">${still.length}</span>`, zeilen(still.map((r) => [IL(`regel/${r.id}`), '']))) : ''}
    ${zuletzt.length ? gruppe(T('Zuletzt entschieden', 'Recently decided'), zeilen(zuletzt.map((x) => x.zeile))) : ''}`,
  };
}

const NOTIZ = { regel: regelNotiz, notfall: notfallNotiz, vorschlag: vorschlagNotiz, fall: fallNotiz, geraet: geraetNotiz, haus: hausNotiz, wohnung: wohnungNotiz, team: teamNotiz };

// ---------- Dateibaum ----------

function baum(k) {
  const q = (document.getElementById('gd-suche')?.value ?? '').trim().toLowerCase();
  const passt = (key) => !q || N.get(key).such.includes(q);
  const eintrag = (key, rechts = '', klasse = '', text = N.get(key).titel) => {
    const n = N.get(key);
    return `<li><a class="gd-datei${klasse}" href="${href(key)}"${key === k ? ' aria-current="page"' : ''} title="${esc(n.titel)}"><span class="t">${esc(text)}</span>${rechts ? `<span class="r">${rechts}</span>` : ''}</a></li>`;
  };
  const art = (a) => [...N.keys()].filter((key) => key.startsWith(`${a}/`) && passt(key));
  const d = c.playbook;
  const inhalt = {
    vorschlag: () => art('vorschlag').map((key) => eintrag(key, esc(N.get(key).id))).join(''),
    regel: () => {
      const keys = art('regel');
      const gruppen = new Map();
      for (const key of keys) {
        const r = d.regeln.find((x) => x.id === N.get(key).id), g = r.entwurf.ausloeser.geraet ?? '';
        gruppen.set(g, [...(gruppen.get(g) ?? []), r]);
      }
      return [...gruppen].sort(([a], [b]) => (a ? name(d.geraete, a) : 'zzz').localeCompare(b ? name(d.geraete, b) : 'zzz'))
        .map(([g, rs]) => {
          const gn = g ? name(d.vokabular.geraete, g) : T('Ohne Gerät', 'No device');
          // Unter der Gerät-Überschrift steht das Gerät nicht noch einmal vorn, damit der Unterschied (Haus, Fehler) sichtbar bleibt.
          const ohne = (t) => (t.startsWith(`${gn}, `) ? t.slice(gn.length + 2) : t);
          return `<li class="gd-unter">${esc(gn)}</li>${rs.map((r) => eintrag(`regel/${r.id}`, esc(regelKurz(r)), r.status === 'stillgelegt' ? ' still' : r.status === 'aktiv' && r.vertrauen >= ALLEIN ? ' an' : '', ohne(N.get(`regel/${r.id}`).titel))).join('')}`;
        }).join('');
    },
    notfall: () => art('notfall').map((key) => eintrag(key, ic('schloss'))).join(''),
    geraet: () => art('geraet').sort((a, b) => N.get(a).titel.localeCompare(N.get(b).titel)).map((key) => eintrag(key)).join(''),
    haus: () => [...new Set(d.wohnungen.map((w) => w.haus))].sort().map((h) => {
      const ws = d.wohnungen.filter((w) => w.haus === h && passt(`wohnung/${w.id}`));
      if (!passt(`haus/${h}`) && !ws.length) return '';
      return `${eintrag(`haus/${h}`, '', ' haus')}${ws.map((w) => eintrag(`wohnung/${w.id}`, '', ' tief')).join('')}`;
    }).join(''),
    fall: () => art('fall').reverse().map((key) => eintrag(key, esc(N.get(key).id))).join(''),
    team: () => art('team').map((key) => eintrag(key)).join(''),
  };
  const aktivOrdner = k && (ORDNER_VON[k.split('/')[0]] ?? k.split('/')[0]);
  const ordner = ORDNER().map(([a, titel]) => {
    const html = inhalt[a]();
    if (q && !html) return '';
    const zahl = a === 'vorschlag' ? art('vorschlag').length : a === 'haus' ? '' : art(a).length;
    const offen = !!q || auf.has(a) || (a === aktivOrdner && !auf.has(`zu-${a}`));
    return `<div class="gd-ordner${a === 'vorschlag' && zahl ? ' dran' : ''}"><button type="button" class="gd-ordnerkopf" data-gd="ordner" data-o="${a}" aria-expanded="${offen}">${ic(offen ? 'runter' : 'rechts')}<span>${titel}</span><span class="zahl">${zahl || ''}</span></button>
      ${offen ? (html ? `<ul>${html}</ul>` : `<p class="gd-baum-leer">${a === 'vorschlag' ? T('Nichts offen.', 'Nothing open.') : T('Leer.', 'Empty.')}</p>`) : ''}</div>`;
  }).join('');
  return `<a class="gd-datei start" href="${href('uebersicht')}"${k === 'uebersicht' ? ' aria-current="page"' : ''}>${ic('notiz')}<span class="t">${T('Übersicht', 'Overview')}</span></a>${ordner || `<p class="gd-baum-leer">${T('Nichts gefunden.', 'Nothing found.')}</p>`}`;
}

// ---------- Graph ----------

const hash = (s) => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };

// Kräfte wie in Obsidian: Notizen stoßen sich ab, Links ziehen zusammen, die Mitte hält alles beisammen.
// Startpunkte kommen aus der Kennung, darum sieht derselbe Stand immer gleich aus.
// Kommen Notizen dazu, bleiben die alten, wo sie sind (fest), und nur die neuen suchen sich ihren Platz neben ihren Nachbarn.
function rechne(keys, kanten, fest = new Map()) {
  const n = keys.length, idx = new Map(keys.map((k, i) => [k, i])), E = kanten.map(([a, b]) => [idx.get(a), idx.get(b)]);
  const start = (k) => { const h = hash(k), a = (h % 3600) / 3600 * Math.PI * 2, r = 30 + ((h >>> 12) % 220); return [Math.cos(a) * r, Math.sin(a) * r]; };
  const P = keys.map((k) => {
    if (fest.has(k)) return [...fest.get(k)];
    const nb = kanten.flatMap(([a, b]) => (a === k ? [b] : b === k ? [a] : [])).filter((x) => fest.has(x)).map((x) => fest.get(x));
    if (!nb.length) return start(k);
    const h = hash(k), w = (h % 360) / 360 * Math.PI * 2; // neben die Mitte der bekannten Nachbarn, Richtung aus der Kennung
    return [nb.reduce((s, p) => s + p[0], 0) / nb.length + Math.cos(w) * 30, nb.reduce((s, p) => s + p[1], 0) / nb.length + Math.sin(w) * 30];
  });
  const beweglich = keys.map((k) => !fest.has(k));
  const K = 44, RUNDEN = fest.size ? 200 : 450;
  for (let it = 0; it < RUNDEN; it++) {
    const D = P.map(() => [0, 0]);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const dx = P[i][0] - P[j][0], dy = P[i][1] - P[j][1], dd = Math.hypot(dx, dy) + 0.01, f = (K * K) / dd;
      D[i][0] += (dx / dd) * f; D[i][1] += (dy / dd) * f; D[j][0] -= (dx / dd) * f; D[j][1] -= (dy / dd) * f;
    }
    for (const [a, b] of E) {
      const dx = P[a][0] - P[b][0], dy = P[a][1] - P[b][1], dd = Math.hypot(dx, dy) + 0.01, f = (dd * dd) / K;
      D[a][0] -= (dx / dd) * f; D[a][1] -= (dy / dd) * f; D[b][0] += (dx / dd) * f; D[b][1] += (dy / dd) * f;
    }
    const temp = 24 * (1 - it / RUNDEN) + 0.4;
    for (let i = 0; i < n; i++) {
      if (!beweglich[i]) continue;
      D[i][0] -= P[i][0] * 0.55; D[i][1] -= P[i][1] * 0.55; // Schwerkraft zur Mitte
      const l = Math.hypot(D[i][0], D[i][1]) || 1, s = Math.min(l, temp) / l;
      P[i][0] += D[i][0] * s; P[i][1] += D[i][1] * s;
    }
  }
  const xs = P.map((p) => p[0]), ys = P.map((p) => p[1]), RAND = 50;
  const rahmen = { x: Math.min(...xs) - RAND, y: Math.min(...ys) - RAND, w: Math.max(...xs) - Math.min(...xs) + 2 * RAND, h: Math.max(...ys) - Math.min(...ys) + 2 * RAND };
  return { p: new Map(keys.map((k, i) => [k, P[i]])), rahmen };
}

function knotenArt(key) {
  const [a, id] = key.split('/');
  if (a === 'regel') { const r = c.playbook.regeln.find((x) => x.id === id); return r.status === 'aktiv' ? 'an' : r.status === 'stillgelegt' ? 'still' : 'pruef'; }
  return { notfall: 'alarm', vorschlag: 'ring', fall: 'blass' }[a] ?? 'grau';
}
const kurz = (t, n) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
// Legende in der Reihenfolge, in der man sie liest. Nur was gerade im Graph vorkommt, steht da.
const LEGENDE = () => [['an', T('Regel aktiv', 'Active rule')], ['ring', T('Zu bestätigen', 'To confirm')], ['pruef', T('In Prüfung', 'Under review')], ['still', T('Stillgelegt', 'Retired')], ['alarm', T('Notfall', 'Emergency')], ['blass', T('Fall', 'Case')], ['grau', T('Gerät, Wohnung, Team', 'Device, apartment, team')]];
const legende = () => { const da = new Set([...N.keys()].map(knotenArt)); return `<p class="gd-legende">${LEGENDE().filter(([a]) => da.has(a)).map(([a, t]) => `<span><i class="${a}"></i>${t}</span>`).join('')}</p>`; };

// zuletzt: die Notiz, von der man kommt. Sie bleibt im Graph markiert und beschriftet, damit man sich wiederfindet.
function graph(zuletzt = '') {
  const keys = [...N.keys()].sort();
  const kanten = keys.flatMap((k) => N.get(k).links.map((z) => [k, z]));
  const sig = keys.join('|') + '#' + kanten.map((e) => e.join('>')).join('|');
  if (lage.sig !== sig) {
    const fest = new Map([...lage.p].filter(([k2]) => N.has(k2)));
    lage = { sig, ...rechne(keys, kanten, fest), fs: fest.size ? lage.fs : 0 };
    if (!sichtEigen) sicht = { ...lage.rahmen }; // wer gezoomt oder verschoben hat, behält seinen Ausschnitt
  }
  const q = (document.getElementById('gd-suche')?.value ?? '').trim().toLowerCase();
  const grad = (k) => nachbarn(k).length;
  const P = lage.p, rb = lage.rahmen;
  const BESCHRIFTET = new Set(['regel', 'notfall', 'vorschlag', 'haus', 'team']);
  // Schrift wächst mit dem Graph, sonst wird sie bei großem Graph winzig. Einmal festgelegt, damit nichts springt, wenn eine Notiz dazukommt.
  const fs = lage.fs || (lage.fs = Math.max(9, rb.w / 105));
  return `<svg class="gd-graph${q ? ' suche' : ''}${sicht && sicht.w < rb.w * 0.55 ? ' nah' : ''}" style="font-size:${fs.toFixed(1)}px" viewBox="${rb.x} ${rb.y} ${rb.w} ${rb.h}" role="img" aria-label="${T(`Graph aller ${keys.length} Notizen und ${kanten.length} Links`, `Graph of all ${keys.length} notes and ${kanten.length} links`)}">
    <g class="kanten">${kanten.map(([a, b]) => `<line data-a="${esc(a)}" data-b="${esc(b)}" x1="${P.get(a)[0].toFixed(1)}" y1="${P.get(a)[1].toFixed(1)}" x2="${P.get(b)[0].toFixed(1)}" y2="${P.get(b)[1].toFixed(1)}"/>`).join('')}</g>
    <g class="knoten">${keys.map((k) => {
      const [x, y] = P.get(k), r = (3 + Math.sqrt(grad(k)) * 1.5) * fs / 9, n = N.get(k);
      return `<g class="kn ${knotenArt(k)}${BESCHRIFTET.has(n.art) ? ' immer' : ''}${q && n.such.includes(q) ? ' treffer' : ''}${k === zuletzt ? ' jetzt' : ''}" data-k="${esc(k)}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><circle r="${r.toFixed(1)}"/><text y="${(r + fs).toFixed(1)}" text-anchor="middle">${esc(kurz(n.titel, 26))}</text><title>${esc(n.titel)}</title></g>`;
    }).join('')}</g>
  </svg>`;
}

// ---------- Chat mit dem Assistenten (Terminal) ----------

function chat() {
  const s = c.stand, e = s.terminal;
  return e.map((x) => {
    const v = x.vorschlagId && s.vorschlaege.find((y) => y.id === x.vorschlagId);
    const zuV = v ? `<a class="gd-zum" href="${href(`vorschlag/${v.id}`)}">${v.status === 'offen' ? T(`${esc(v.id)} bestätigen`, `Confirm ${esc(v.id)}`) : v.status === 'abgelehnt' ? T(`${esc(v.id)} abgelehnt`, `${esc(v.id)} rejected`) : `${esc(v.id)} → ${esc(v.ergebnis.regelId)}`}</a>` : '';
    return `<div class="gd-frage"><p>${esc(x.text)}</p><span class="zahl">${esc(x.von)} · ${uhr(x.um)}</span></div>
      <div class="gd-antwort ${x.art}">${x.zeilen.map((z) => `<p${/^\s{3,}/.test(z) ? ' class="ein"' : ''}>${verlinke(z.trim())}</p>`).join('')}${zuV}</div>`;
  }).join('');
}

// ---------- Zeichnen ----------

const GERUEST = `<div class="gd">
  <nav class="gd-baum">
    <div class="gd-baum-kopf">
      <input type="search" id="gd-suche" autocomplete="off">
      <button type="button" class="gd-graphknopf" data-gd="graph" aria-pressed="false">${ic('graph')}Graph</button>
    </div>
    <div class="gd-baum-liste" id="gd-baum"></div>
    <div class="gd-baum-fuss">
      <button type="button" class="gd-chatknopf" data-gd="chatAuf" aria-expanded="false" aria-controls="gd-chat"></button>
    </div>
  </nav>
  <article class="gd-mitte">
    <header class="gd-kopf" id="gd-kopf"></header>
    <div class="gd-inhalt" id="gd-inhalt"></div>
    <section class="gd-chat" id="gd-chat" hidden>
      <div class="gd-chat-kopf"><p class="eyebrow"></p><button type="button" class="leise" data-gd="chatZu"></button></div>
      <div class="gd-log" id="gd-log" tabindex="0" aria-live="polite"></div>
      <form class="gd-eingabe" data-gd="chat"><input type="text" id="gd-chat-text" maxlength="500" autocomplete="off"><button class="voll"></button></form>
    </section>
  </article>
</div>`;

// Feste Texte im Gerüst. Das Gerüst wird nur einmal gebaut, darum hier bei jedem Zeichnen in der gewählten Sprache setzen.
function beschrifte() {
  const q = (s) => el.querySelector(s);
  const setz = (s, a, w) => { const e = q(s); if (a) e.setAttribute(a, w); else e.textContent = w; };
  setz('.gd-baum', 'aria-label', T('Notizen', 'Notes'));
  setz('#gd-suche', 'placeholder', T('Suchen', 'Search'));
  setz('#gd-suche', 'aria-label', T('Notizen durchsuchen', 'Search notes'));
  setz('.gd-chatknopf', '', T('Assistent', 'Assistant'));
  setz('#gd-chat', 'aria-label', T('Mit dem Assistenten sprechen', 'Talk to the assistant'));
  setz('.gd-chat-kopf .eyebrow', '', T('Assistent', 'Assistant'));
  setz('[data-gd="chatZu"]', '', T('Schließen', 'Close'));
  setz('#gd-log', 'aria-label', T('Verlauf mit dem Assistenten', 'Conversation with the assistant'));
  setz('#gd-chat-text', 'placeholder', T('Frage oder Anweisung', 'Question or instruction'));
  setz('#gd-chat-text', 'aria-label', T('Nachricht an den Assistenten', 'Message to the assistant'));
  setz('.gd-eingabe button', '', T('Senden', 'Send'));
}

// '' und 'graph' zeigen den Graph (Startansicht), 'uebersicht' die Notiz "Was der Assistent kann", sonst art/id.
function adresse() {
  const [art, ...rest] = c.rest;
  if (!art || art === 'graph') return 'graph';
  if (art === 'uebersicht') return art;
  return rest.length ? `${art}/${rest.join('/')}` : 'graph';
}

function male() {
  if (!c) return;
  const k = adresse(), istGraph = k === 'graph';
  if (verlauf[pos] !== k) { verlauf = [...verlauf.slice(0, pos + 1), k]; pos = verlauf.length - 1; }
  if (bearbeite && !k.endsWith(`regel/${bearbeite}`)) bearbeite = probe = null;
  if (vAendern && !k.endsWith(`vorschlag/${vAendern}`)) vAendern = null;

  const [art, ...rest] = k.split('/'), id = rest.join('/');
  if (N.has(k)) zuletzt = k;
  const notiz = istGraph ? null : k === 'uebersicht' ? uebersicht() : NOTIZ[art]?.(id) ?? null;
  const ordner = ORDNER().find(([a]) => a === (ORDNER_VON[art] ?? art))?.[1] ?? '';
  const nav = `<span class="gd-nav">${knopf('zurueck', ic('links'), '', { titel: T('Zurück', 'Back') }).replace('<button', `<button aria-label="${T('Zurück', 'Back')}"${pos > 0 ? '' : ' disabled'}`)}${knopf('vor', ic('rechts')).replace('<button', `<button aria-label="${T('Vor', 'Forward')}"${pos < verlauf.length - 1 ? '' : ' disabled'}`)}</span>`;

  beschrifte();
  setze(document.getElementById('gd-baum'), baum(k));
  el.querySelector('.gd-graphknopf').setAttribute('aria-pressed', String(istGraph));

  if (istGraph) {
    setze(document.getElementById('gd-kopf'), `${nav}<span class="gd-pfad"><b>Graph</b> <span class="grau">${N.size} ${T('Notizen', N.size === 1 ? 'note' : 'notes')}</span></span>
      <span class="gd-tun">${knopf('ganz', T('Alles zeigen', 'Show all'))}</span>`);
    setze(document.getElementById('gd-inhalt'), `<div class="gd-graphfeld">${graph(zuletzt)}<div class="gd-graphfuss">${legende()}</div></div>`);
    const svg = el.querySelector('svg.gd-graph');
    if (svg && sicht) svg.setAttribute('viewBox', `${sicht.x} ${sicht.y} ${sicht.w} ${sicht.h}`);
    el.querySelector('.gd-inhalt').classList.add('voll');
  } else {
    el.querySelector('.gd-inhalt').classList.remove('voll');
    // Kopf: nur der Ort im Baum und die Kennung. Der Titel steht einmal groß in der Notiz.
    const pfad = [ordner || T('Übersicht', 'Overview'), notiz?.kennung].filter(Boolean);
    setze(document.getElementById('gd-kopf'), `${nav}<span class="gd-pfad">${pfad.map((x, i) => (i < pfad.length - 1 ? `<span class="grau">${esc(x)} /</span> ` : `<b>${esc(x)}</b>`)).join('')}</span><span class="gd-tun">${notiz?.aktionen ?? ''}</span>`);
    setze(document.getElementById('gd-inhalt'), notiz
      ? `<div class="gd-notiz"><h1>${esc(notiz.titel)}</h1>${notiz.inhalt}${k !== 'uebersicht' ? erwaehnungen(k) : ''}</div>`
      : `<div class="gd-notiz"><h1>${T('Nicht gefunden', 'Not found')}</h1><p><a class="wl" href="${href('uebersicht')}">${T('Übersicht', 'Overview')}</a></p></div>`);
  }
  if (gezeigt !== k) { gezeigt = k; el.querySelector('.gd-inhalt').scrollTop = 0; }
  if (nachSpeichern) { nachSpeichern = false; document.getElementById('gd-versionen')?.scrollIntoView({ block: 'start' }); }

  const log = document.getElementById('gd-log');
  setze(log, chat());
  log.hidden = !c.stand.terminal.length; // ohne Verlauf ist das Feld nur Kopf und Eingabe
  const neu = c.stand.terminal.at(-1)?.id ?? '';
  // Erst als gelesen merken, wenn der Verlauf sichtbar ist; ein verborgener Bereich hat keine Höhe und scrollt nicht.
  if (neu !== chatStand && log.clientHeight) { chatStand = neu; log.scrollTop = log.scrollHeight; }
}

// Chat als Feld unten über der Fläche. Bleibt im Gerüst stehen, darum gehen Eingaben beim Neuzeichnen nicht verloren.
function chatOeffnen(text) {
  chatAuf = true;
  document.getElementById('gd-chat').hidden = false;
  el.querySelector('.gd-chatknopf').setAttribute('aria-expanded', 'true');
  const log = document.getElementById('gd-log'), f = document.getElementById('gd-chat-text');
  chatStand = c.stand.terminal.at(-1)?.id ?? '';
  log.scrollTop = log.scrollHeight;
  if (text) f.value = text;
  f.focus();
}
function chatSchliessen() {
  if (!chatAuf) return;
  chatAuf = false;
  const feld = document.getElementById('gd-chat'), knopfEl = el.querySelector('.gd-chatknopf');
  const drin = feld.contains(document.activeElement);
  feld.hidden = true;
  knopfEl.setAttribute('aria-expanded', 'false');
  if (drin) knopfEl.focus(); // Fokus nicht im Nichts lassen
}

// ---------- Klicks ----------

const ziel = (k) => c.gehe(`gedaechtnis${k ? `/${k}` : ''}`);
const TU = {
  ordner: (b) => { const o = b.dataset.o; if (b.getAttribute('aria-expanded') === 'true') { auf.delete(o); auf.add(`zu-${o}`); } else { auf.add(o); auf.delete(`zu-${o}`); } merke('gd-ordner', [...auf]); male(); },
  graph: () => ziel(''),
  zurueck: () => { if (pos > 0) { pos--; ziel(verlauf[pos]); } },
  vor: () => { if (pos < verlauf.length - 1) { pos++; ziel(verlauf[pos]); } },
  ganz: () => { sicht = { ...lage.rahmen }; sichtEigen = false; male(); el.querySelector('svg.gd-graph')?.setAttribute('viewBox', `${sicht.x} ${sicht.y} ${sicht.w} ${sicht.h}`); },
  bearbeiten: (b) => { bearbeite = b.dataset.id; probe = null; vAendern = null; male(); document.getElementById(`gd-tx-${bearbeite}`)?.focus(); pruefeJetzt(); },
  abbrechen: () => { bearbeite = probe = null; male(); },
  frei: (b) => c.tu(`/api/regel/${encodeURIComponent(b.dataset.id)}/freigeben`),
  still: (b) => c.tu(`/api/regel/${encodeURIComponent(b.dataset.id)}/stilllegen`),
  bestaetigen: async (b) => {
    const id = b.dataset.id;
    if (!(await c.tu(`/api/vorschlag/${encodeURIComponent(id)}/bestaetigen`, { entscheidung: b.dataset.wie }))) return;
    const v = c.stand.vorschlaege.find((x) => x.id === id);
    if (v?.ergebnis) ziel(`regel/${v.ergebnis.regelId}`); // die Regel, die jetzt gilt
  },
  ablehnen: (b) => c.tu(`/api/vorschlag/${encodeURIComponent(b.dataset.id)}/ablehnen`),
  vAendern: (b) => { vAendern = vAendern === b.dataset.id ? null : b.dataset.id; bearbeite = probe = null; male(); },
  ueberstimmen: (b) => c.tu(`/api/fall/${encodeURIComponent(b.dataset.id)}/ueberstimmen`, { art: b.dataset.wie }),
  chatAuf: () => (chatAuf ? chatSchliessen() : chatOeffnen()),
  chatZu: () => chatSchliessen(),
  // Aus einer Regel heraus: Chat mit der Frage nach genau dieser Regel, abgeschickt wird erst auf Enter.
  fragen: (b) => chatOeffnen(T(`Was sagt ${b.dataset.id}?`, `What does ${b.dataset.id} say?`)),
};
const FORM = {
  speichern: async (f) => {
    const id = f.dataset.id, r = c.playbook.regeln.find((x) => x.id === id);
    if (!(await c.tu(`/api/regel/${encodeURIComponent(id)}/aendern`, { entwurf: entwurfAusFormular(r) }))) return;
    bearbeite = probe = null;
    nachSpeichern = true; // die neue Version steht oben im Verlauf
    male();
  },
  vSpeichern: async (f) => {
    const id = f.dataset.id, e = c.stand.vorschlaege.find((v) => v.id === id).entwurf, marke = wert(`gd-vm-${id}`);
    const entwurf = {
      ...e,
      ausloeser: { klasse: e.ausloeser.klasse, geraet: wert(`gd-vg-${id}`) || undefined, fehlercode: wert(`gd-vc-${id}`) || undefined, symptome: c.stand.vokabular.symptome.map((x) => x.key).filter((k) => document.getElementById(`gd-vs-${id}-${k}`)?.checked) },
      bedingungen: [...e.bedingungen.filter((b) => b.feld !== 'marke'), ...(marke ? [{ feld: 'marke', wert: marke }] : [])],
      schritte: [...e.schritte.filter((x) => x.art === 'schalten'), ...zeilenAus(`gd-vsch-${id}`).map((text) => ({ art: 'anleitung', text })), ...e.schritte.filter((x) => x.art === 'ticket')],
      team: wert(`gd-vt-${id}`),
      gastText: wert(`gd-vtx-${id}`),
    };
    if (await c.tu(`/api/vorschlag/${encodeURIComponent(id)}/aendern`, { entwurf })) { vAendern = null; male(); }
  },
  chat: async () => {
    const f = document.getElementById('gd-chat-text'), text = f.value.trim();
    if (!text) return;
    if (await c.tu('/api/terminal', { text })) f.value = '';
  },
};

async function los(fn, knopfEl, arg) {
  if (knopfEl?.disabled) return;
  if (knopfEl) knopfEl.disabled = true;
  try { await fn(arg); } catch (e) { melde(e.message); } finally { if (knopfEl?.isConnected) knopfEl.disabled = false; }
}

function einmal() {
  el.innerHTML = GERUEST;
  // Esc schließt den Chat, solange das Gedächtnis zu sehen ist.
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && chatAuf && !el.hidden) chatSchliessen(); });
  el.addEventListener('click', (e) => {
    // Ein Link im Verlauf (V-3 ansehen, R-1, T-7) öffnet die Notiz: dann den Chat zumachen, damit sie frei liegt.
    if (e.target.closest('#gd-log a[href]')) chatSchliessen();
    const sprung = e.target.closest('[data-gd-sprung]');
    if (sprung) { e.preventDefault(); document.getElementById(sprung.dataset.gdSprung)?.scrollIntoView({ block: 'start' }); return; }
    const b = e.target.closest('button[data-gd]');
    if (!b || !TU[b.dataset.gd]) return;
    // Stilllegen ist endgültig: erst nachfragen. Ein Doppelklick zählt nicht als Bestätigung.
    if (b.dataset.sicher && b.textContent !== b.dataset.sicher) {
      if (ruhig()) return;
      ruhe();
      const vorher = b.textContent;
      b.textContent = b.dataset.sicher;
      setTimeout(() => { if (b.isConnected) b.textContent = vorher; }, 4000);
      return;
    }
    los(TU[b.dataset.gd], b, b);
  });
  el.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target, fn = FORM[f.dataset.gd];
    if (fn) los(fn, f.querySelector('button:not([type="button"])'), f);
  });
  const bald = (e) => {
    if (e.target.id === 'gd-suche') return male();
    if (!e.target.closest?.('form.gd-aendern')) return;
    clearTimeout(takt);
    takt = setTimeout(pruefeJetzt, 300);
  };
  el.addEventListener('input', bald);
  el.addEventListener('change', (e) => { if (e.target.id !== 'gd-suche') bald(e); });
  ziehenUndZoomen();
}

// Graph: Mausrad zoomt um den Zeiger, Ziehen verschiebt, Antippen öffnet. Fährt man über eine Notiz, bleiben nur sie und ihre Nachbarn hell.
function ziehenUndZoomen() {
  const svgVon = (e) => e.target.closest?.('svg.gd-graph');
  const setze = (svg) => svg.setAttribute('viewBox', `${sicht.x} ${sicht.y} ${sicht.w} ${sicht.h}`);
  const punkt = (svg, e) => { const r = svg.getBoundingClientRect(), s = Math.max(sicht.w / r.width, sicht.h / r.height); return { r, s }; };
  el.addEventListener('wheel', (e) => {
    const svg = svgVon(e);
    if (!svg || !sicht) return;
    e.preventDefault();
    const { r } = punkt(svg, e);
    const m = svg.getScreenCTM().inverse(), p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    const f = Math.min(Math.max(Math.exp(e.deltaY * 0.0015), 0.5), 2), w = Math.min(Math.max(sicht.w * f, lage.rahmen.w * 0.12), lage.rahmen.w * 3);
    const g = w / sicht.w;
    sicht = { x: p.x - (p.x - sicht.x) * g, y: p.y - (p.y - sicht.y) * g, w, h: sicht.h * g };
    sichtEigen = true;
    setze(svg);
    svg.classList.toggle('nah', sicht.w < lage.rahmen.w * 0.55);
    void r;
  }, { passive: false });
  let zug = null;
  el.addEventListener('pointerdown', (e) => {
    const svg = svgVon(e);
    if (!svg || e.button !== 0) return;
    zug = { svg, x: e.clientX, y: e.clientY, start: { ...sicht }, weit: false, k: e.target.closest('.kn')?.dataset.k };
    svg.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (zug) {
      const { s } = punkt(zug.svg, e), dx = e.clientX - zug.x, dy = e.clientY - zug.y;
      if (Math.hypot(dx, dy) > 4) zug.weit = true;
      if (zug.weit) { sicht = { ...zug.start, x: zug.start.x - dx * s, y: zug.start.y - dy * s }; sichtEigen = true; setze(zug.svg); }
      return;
    }
    const svg = svgVon(e);
    if (!svg) return;
    const k = e.target.closest('.kn')?.dataset.k;
    if (svg.dataset.fokus === (k ?? '')) return;
    svg.dataset.fokus = k ?? '';
    svg.classList.toggle('fokus', !!k);
    const nah = new Set(k ? [k, ...nachbarn(k)] : []);
    for (const n of svg.querySelectorAll('.kn')) n.classList.toggle('hell', nah.has(n.dataset.k));
    for (const l of svg.querySelectorAll('line')) l.classList.toggle('hell', !!k && (l.dataset.a === k || l.dataset.b === k));
  });
  el.addEventListener('pointerup', () => {
    if (!zug) return;
    const z = zug;
    zug = null;
    if (!z.weit && z.k) ziel(z.k);
  });
}

export function zeige(ziel_el, ctx) {
  c = ctx;
  if (el !== ziel_el || !ziel_el.querySelector('.gd')) { el = ziel_el; einmal(); }
  baue();
  male();
}
