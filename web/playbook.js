// Das Playbook als verlinkte Seiten: Regel, Gerät, Fall, Wohnung, Team. Jede Seite kennt ihre Nachbarn und wer auf sie verweist.
// Zeigt an und schickt Änderungen an den Server. Geprüft und versioniert wird im Kern (src/kern/lernen.ts).
import { beiAenderung, esc, hole, melde, mit, PASSER, ruhe, ruhig, sende, setze, tag, uhr, zeit } from '/gemeinsam.js';

const $ = (id) => document.getElementById(id);
let d = null; // Antwort von /api/playbook
let seiten = new Map(); // 'regel/R-1' → { art, id, kurz, titel, links, gelernt }
let rueck = new Map(); // Schlüssel → Schlüssel der Seiten, die darauf verweisen
let ich = localStorage.getItem('ich') ?? 'Mara';
let bearbeite = null; // Id der Regel, deren Formular offen ist
let probe = null; // letzte Vorab-Prüfung zum offenen Formular
const klappen = new Map(); // auf- und zugeklappte Abschnitte überleben das Neuzeichnen

const ARTEN = ['regel', 'notfall', 'geraet', 'wohnung', 'team', 'fall'];
const GRUPPE = { regel: 'Regeln', notfall: 'Fest', geraet: 'Geräte', wohnung: 'Wohnungen', team: 'Teams', fall: 'Fälle' };
const GRUPPE_LANG = { ...GRUPPE, notfall: 'Feste Notfallregeln' };
const GELERNT = new Set(['gelernt', 'anweisung']);
const VERSION_ART = {
  start: 'aus dem Start-Playbook', gelernt: 'gelernt aus einem gelösten Ticket', anweisung: 'als Anweisung im Terminal diktiert', hand: 'von Hand geändert',
  erweitert: 'mit einem Vorschlag zusammengelegt', ersetzt: 'durch einen Vorschlag ersetzt', bestaetigt: 'neu bestätigt', freigabe: 'wieder freigegeben',
};
const QUELLE = { lexikon: 'Wortlisten', gemini: 'von Gemini gelesen, fest abgeglichen', foto: 'vom Foto abgelesen' };
const FALL_STAND = { wartet_auf_angabe: 'Agent fragt nach', wartet_auf_rueckmeldung: 'wartet auf den Gast', beim_team: 'beim Team' };

const pz = (x) => `${Math.round(x * 100)} %`;
const mono = (t, gelernt) => `<span class="mono${gelernt ? ' marker' : ''}">${esc(t)}</span>`;
const name = (liste, key) => liste.find((x) => x.key === key)?.name ?? key;
const regel = (id) => d.regeln.find((r) => r.id === id);
const fall = (id) => d.faelle.find((f) => f.id === id);
const platz = (text) => esc(text).replaceAll('{gast}', '<i class="platz">Vorname</i>').replaceAll('{wohnung}', '<i class="platz">Wohnung</i>');
const feld = (was, wert) => (wert ? `<div><dt>${was}</dt><dd>${wert}</dd></div>` : '');
const klapp = (k, offen = false) => `data-auf="${esc(k)}"${klappen.get(k) ?? offen ? ' open' : ''}`;
const regelStand = (r) => (r.status === 'aktiv' ? `aktiv, ${pz(r.vertrauen)}` : r.status === 'in_pruefung' ? 'in Prüfung' : 'stillgelegt');
const fallStand = (f) => (f.status !== 'geschlossen' ? FALL_STAND[f.status] ?? f.status : f.ergebnis === 'ohne_mensch' ? 'ohne Menschen gelöst' : f.ergebnis === 'mit_mensch' ? 'mit Mensch gelöst' : f.ergebnis === 'notfall' ? 'Notfall' : 'beendet');
const schritt = (x) => x.art === 'anleitung' ? platz(x.text)
  : x.art === 'schalten' ? `${PASSER} <span class="grau">Agent schaltet selbst:</span> ${x.geraet === 'router' ? 'Router' : 'Licht'} ${x.aktion === 'neustart' ? 'neu starten' : x.aktion}`
  : `<span class="grau">Agent legt ein Ticket an:</span> ${esc(x.titel)}`;
const schritte = (liste) => (liste.length ? `<ol>${liste.map((x) => `<li>${schritt(x)}</li>`).join('')}</ol>` : '<span class="grau">keine Schritte</span>');

// ---------- Seiten und Verweise ausrechnen ----------

// Ein Verweis steht dort, wo die Angabe wirklich gespeichert ist (Regel nennt Gerät, Team, Wohnungen; Fall nennt Wohnung, Gerät, Regeln, Team; Wohnung nennt ihre Geräte).
// Die Gegenrichtung ist der Rückverweis und wird nur gerechnet.
function baue() {
  seiten = new Map();
  rueck = new Map();
  const lege = (art, id, kurz, titel, links, gelernt = false) => seiten.set(`${art}/${id}`, { art, id, kurz, titel, links: [...new Set(links.filter(Boolean))], gelernt });
  for (const r of d.regeln) lege('regel', r.id, r.id, r.beschreibung + (r.nur.length ? `, ${r.nur.join(', ')}` : ''), [r.ausloeser.geraet && `geraet/${r.ausloeser.geraet}`, `team/${r.team}`, ...r.wohnungen.map((w) => `wohnung/${w}`), r.herkunft.fallId && `fall/${r.herkunft.fallId}`], GELERNT.has(r.herkunft.art));
  for (const n of d.notfallregeln) lege('notfall', n.id, n.id, `Notfall ${n.name}`, ['team/notdienst']);
  for (const g of d.geraete) lege('geraet', g.key, g.name, g.name, []);
  for (const w of d.wohnungen) lege('wohnung', w.id, w.id, w.name, w.geraete.map((g) => `geraet/${g.art}`));
  for (const t of d.teams) lege('team', t.key, t.name, t.name, []);
  for (const f of d.faelle) lege('fall', f.id, f.id, f.beschreibung, [`wohnung/${f.wohnungId}`, f.geraet && `geraet/${f.geraet}`, ...f.regeln.map((id) => `${id.startsWith('N-') ? 'notfall' : 'regel'}/${id}`), f.team && `team/${f.team}`]);
  for (const [k, s] of seiten) {
    s.links = s.links.filter((ziel) => seiten.has(ziel));
    for (const ziel of s.links) rueck.set(ziel, [...(rueck.get(ziel) ?? []), k]);
  }
}

const wo = () => {
  const [art, id] = decodeURIComponent(location.hash.replace(/^#\/?/, '')).split('/');
  return art && id ? `${art}/${id}` : '';
};
const kurzLink = (k) => { const s = seiten.get(k); return s ? `<a href="#/${k}">${s.kurz === s.titel ? esc(s.titel) : mono(s.kurz, s.gelernt)}</a>` : esc(k.split('/')[1]); };
const langLink = (k) => { const s = seiten.get(k); return s ? `<a href="#/${k}">${s.kurz === s.titel ? '' : `${mono(s.kurz, s.gelernt)} `}${esc(s.titel)}</a>` : esc(k.split('/')[1]); };

// ---------- Die einzelnen Seiten ----------

function wenn(e) {
  const a = e.ausloeser;
  const teile = [esc(name(d.vokabular.klassen, a.klasse)), a.geraet && kurzLink(`geraet/${a.geraet}`), a.fehlercode && `Fehler ${mono(a.fehlercode)}`, ...a.symptome.map((s) => esc(name(d.vokabular.symptome, s)))].filter(Boolean);
  const nur = e.bedingungen.map((b) => (b.feld === 'marke' ? `nur Marke ${esc(b.wert)}` : b.feld === 'haus' ? `nur Haus ${esc(b.wert)}` : `nur ${langLink(`wohnung/${b.wert}`)}`));
  return teile.join(' · ') + (nur.length ? `<br><span class="grau">${nur.join(', ')}</span>` : '');
}
const sonst = (e) => `${kurzLink(`team/${e.team}`)}${e.eskalation.dringlichkeit !== 'normal' ? `, ${e.eskalation.dringlichkeit}` : ''}`;

function regelSeite(id) {
  const r = regel(id), e = r.entwurf, h = r.herkunft;
  const woher = h.art === 'gelernt' ? `<span class="marker">gelernt</span> aus ${h.fallId ? langLink(`fall/${h.fallId}`) : 'einem Fall'}${h.ticketId ? `, Ticket ${mono(h.ticketId)}` : ''}${h.geloestVon ? `, gelöst von ${esc(h.geloestVon)}` : ''}`
    : h.art === 'anweisung' ? `<span class="marker">Anweisung im Terminal</span>${h.geloestVon ? ` von ${esc(h.geloestVon)}` : ''}`
    : 'aus dem Start-Playbook';
  return `<p class="ueber"><span>Regel ${esc(r.id)} · Version ${r.version}</span><span class="grau">${regelStand(r)}</span></p>
    <h1>${esc(seiten.get(`regel/${id}`).titel)}</h1>
    <dl class="platte">
      ${feld('Wenn', wenn(e))}
      ${feld('Dann', schritte(e.schritte))}
      ${feld('Gast erfährt', platz(e.gastText) || '<span class="grau">nichts</span>')}
      ${feld('Sonst zuständig', sonst(e))}
      ${feld('Gilt in', r.wohnungen.length ? r.wohnungen.map((w) => langLink(`wohnung/${w}`)).join('<br>') : '<span class="grau">keiner Wohnung</span>')}
      ${feld('Gilt nicht in', r.ausnahmen.map((a) => `${langLink(`wohnung/${a.wohnungId}`)} <span class="grau">${esc(a.grund)}, ${esc(a.von)}</span>`).join('<br>'))}
      ${feld('Herkunft', `${woher}. Bestätigt von ${esc(h.bestaetigtVon)} am ${tag(h.bestaetigtUm)} um ${uhr(h.bestaetigtUm)}.`)}
      ${feld('Bilanz', `<span class="zahl">${r.erfolge} mal geholfen, ${r.fehlschlaege} mal nicht${r.offen ? `, ${r.offen} offen` : ''}. Vertrauen ${pz(r.vertrauen)}.</span><br><span class="grau">Unter 70 % gibt ein Mensch frei, unter 60 % geht die Regel in die Prüfung.</span>`)}
    </dl>
    ${bearbeite === id ? formular(r) : `<div class="knoepfe">
      ${r.status !== 'stillgelegt' ? `<button class="voll" data-tu="bearbeiten" data-id="${r.id}">Von Hand ändern</button>` : ''}
      ${r.status === 'in_pruefung' ? `<button data-tu="regelFrei" data-id="${r.id}">Wieder freigeben</button>` : ''}
      ${r.status !== 'stillgelegt' ? `<button class="leise" data-tu="regelStill" data-id="${r.id}" data-sicher="Wirklich stilllegen?">Stilllegen</button>` : '<span class="grau">Stillgelegt. Der Agent wendet sie nicht mehr an, ändern geht nicht mehr.</span>'}
    </div>`}
    <h2 id="versionen">Versionsverlauf <small>${r.versionen.length === 1 ? 'eine Version' : `${r.versionen.length} Versionen`}, jede Änderung nennt einen Menschen</small></h2>
    <ol class="versionen">${r.versionen.map((v, i) => `<li class="${i ? 'alt' : ''}">
      <span class="mono v">V${v.version}</span>
      <div>
        <p><b>${VERSION_ART[v.art] ?? esc(v.art)}</b>${i ? '' : '<span class="gilt">gilt</span>'}<br>${esc(v.von)}, ${tag(v.um)} um ${uhr(v.um)}</p>
        ${v.aenderungen.length ? `<ul class="punkte">${v.aenderungen.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : v.art !== 'hand' && v.art !== 'start' && v.text ? `<p>${esc(v.text)}</p>` : ''}
        <p class="zahl">In dieser Version: ${v.erfolge} mal geholfen, ${v.fehlschlaege} mal nicht.</p>
        ${i ? `<details class="mehr" ${klapp(`v-${id}-${v.version}`)}><summary>Stand von damals ansehen</summary><dl class="platte klein">${feld('Wenn', wenn(v.entwurf))}${feld('Dann', schritte(v.entwurf.schritte))}${feld('Gast erfährt', platz(v.entwurf.gastText))}${feld('Sonst zuständig', sonst(v.entwurf))}</dl></details>` : ''}
      </div>
    </li>`).join('')}</ol>`;
}

function formular(r) {
  const e = r.entwurf, id = r.id;
  const marke = e.bedingungen.find((b) => b.feld === 'marke')?.wert ?? '';
  const bleibt = e.schritte.filter((x) => x.art !== 'anleitung');
  const wahl = (liste, jetzt) => liste.map(([k, n]) => `<option value="${esc(k)}"${k === jetzt ? ' selected' : ''}>${esc(n)}</option>`).join('');
  const p = probe?.id === id ? probe : null;
  return `<form class="aendern" id="form-${id}" data-tu="speichern">
    <h2>Von Hand ändern <small>wird Version ${r.version + 1}, der Stand von jetzt bleibt lesbar</small></h2>
    <div class="zwei">
      <div><label for="g-${id}">Gerät</label><select id="g-${id}"><option value="">egal</option>${wahl(d.vokabular.geraete.map((g) => [g.key, g.name]), e.ausloeser.geraet)}</select></div>
      <div><label for="c-${id}">Fehlercode</label><input type="text" id="c-${id}" value="${esc(e.ausloeser.fehlercode ?? '')}" autocomplete="off"></div>
      <div><label for="m-${id}">Nur bei Marke</label><input type="text" id="m-${id}" list="marken" value="${esc(marke)}" autocomplete="off"><datalist id="marken">${d.vokabular.marken.map((m) => `<option value="${esc(m)}">`).join('')}</datalist></div>
      <div><label for="t-${id}">Sonst zuständig</label><select id="t-${id}">${wahl(Object.entries(d.teamNamen).filter(([k]) => k !== 'notdienst'), e.team)}</select></div>
      <div><label for="d-${id}">Dringlichkeit</label><select id="d-${id}">${wahl([['normal', 'normal'], ['hoch', 'hoch'], ['dringend', 'dringend']], e.eskalation.dringlichkeit)}</select></div>
    </div>
    <fieldset><legend>Merkmale, die alle zutreffen müssen</legend>
      <div class="haken">${d.vokabular.symptome.map((x) => `<label><input type="checkbox" id="s-${id}-${x.key}"${e.ausloeser.symptome.includes(x.key) ? ' checked' : ''}> ${esc(x.name)}</label>`).join('')}</div>
    </fieldset>
    ${bleibt.length ? `<fieldset><legend>Bleibt, wie es ist</legend><ul class="punkte bleibt">${bleibt.map((x) => `<li>${schritt(x)}</li>`).join('')}</ul></fieldset>` : ''}
    <label for="sch-${id}">Schritte für den Gast, einer pro Zeile</label><textarea id="sch-${id}" rows="4">${esc(e.schritte.filter((x) => x.art === 'anleitung').map((x) => x.text).join('\n'))}</textarea>
    <label for="tx-${id}">Was der Gast dazu erfährt</label><textarea id="tx-${id}" rows="2">${esc(e.gastText)}</textarea>
    ${vorab(p)}
    <div class="knoepfe">
      <button class="voll"${p?.antwort && !p.antwort.fehler ? '' : ' disabled'}>Als Version ${r.version + 1} speichern</button>
      <button type="button" data-tu="abbrechen">Abbrechen</button>
      <span class="grau">Gespeichert wird als ${esc(ich)}.</span>
    </div>
  </form>`;
}

// Was der Server zur Fassung im Formular sagt: was sich ändert, ob sie durch die Prüfung kommt, und wie sie auf frühere Fälle gewirkt hätte.
function vorab(p) {
  const kopf = '<p class="kopfzeile"><span>Vorab-Prüfung</span><span class="grau">noch nichts gespeichert</span></p>';
  if (!p) return `<div class="probe">${kopf}<p class="grau">Wird gerechnet.</p></div>`;
  if (p.fehler) return `<div class="probe">${kopf}<p class="alarm">${esc(p.fehler)}</p></div>`;
  const a = p.antwort, pr = a.pruefung, rb = a.rueckblick;
  const pruef = [];
  if (pr.gesperrt) pruef.push(`<b class="alarm">So nicht möglich: ${esc(pr.gesperrt)}</b>`);
  if (pr.dublette) pruef.push(`<b class="alarm">Das wäre dieselbe Regel wie ${kurzLink(`regel/${pr.dublette}`)}.</b>`);
  if (pr.widersprueche.length) pruef.push(`<b class="alarm">Widerspruch zu ${pr.widersprueche.map((x) => kurzLink(`regel/${x}`)).join(', ')}: gleicher Auslöser, andere Lösung.</b>`);
  if (p.code && !a.entwurf.ausloeser.fehlercode) pruef.push(`Den Fehlercode „${esc(p.code)}“ erkenne ich nicht. Erwartet wird die Form E24 oder F28.`);
  pruef.push(...pr.hinweise.map(esc));
  if (!pruef.length) pruef.push('Keine gleiche Regel, kein Widerspruch, nicht zu breit.');
  const zeigen = rb.treffer.slice(0, 6);
  const urteil = !a.fehler ? 'Kann gespeichert werden.' : a.aenderungen.length ? `<span class="alarm">${esc(a.fehler)}</span>` : '<span class="grau">Noch nichts geändert.</span>';
  return `<div class="probe">${kopf}
    <h3>Was sich ändert</h3>
    ${a.aenderungen.length ? `<ul class="punkte">${a.aenderungen.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="grau">Bisher nichts.</p>'}
    <h3>Prüfung wie bei gelernten Regeln</h3>
    <p>${pruef.join('<br>')}</p>
    <h3>Rückblick</h3>
    <p>Gegen ${rb.geprueft} frühere Fälle gerechnet. ${rb.treffer.length ? `Diese Fassung hätte auf ${rb.treffer.length} gepasst und ${rb.greift} mal selbst geantwortet, ${rb.konflikte ? `<b class="alarm">${rb.konflikte} mal Gleichstand mit einer anderen Regel</b>` : 'ohne Konflikt'}.` : 'Auf keinen hätte diese Fassung gepasst.'}</p>
    ${zeigen.length ? `<ul class="reihen">${zeigen.map((t) => `<li class="breit"><span>${langLink(`fall/${t.fallId}`)}${t.neu ? ' <b>neu</b>' : ''}</span><span class="grau">${esc(t.wohnung)}, ${zeit(t.um)}. Damals: ${esc(t.damals)}. Mit dieser Fassung: ${esc(t.dann)}.</span></li>`).join('')}</ul>${rb.treffer.length > zeigen.length ? `<p class="grau">und ${rb.treffer.length - zeigen.length} weitere</p>` : ''}` : ''}
    <p class="urteil">${urteil}</p>
  </div>`;
}

function notfallSeite(id) {
  const n = d.notfallregeln.find((x) => x.id === id);
  return `<p class="ueber"><span>Feste Regel ${esc(n.id)}</span><span class="grau">gesperrt</span></p>
    <h1>Notfall ${esc(n.name)}</h1>
    <p class="gesperrt"><b>Gesperrt</b>Diese Regel steht fest im Code. Sie lässt sich weder hier noch im Terminal ändern und wird nie gelernt. Bei Gefahr gibt es keine gelernte Antwort.</p>
    <dl class="platte">
      ${feld('Gast erfährt', esc(n.gastText))}
      ${feld('Schritte', `<ol>${n.schritte.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>`)}
      ${feld('Englisch', `${esc(n.en.text)}<ol>${n.en.schritte.map((x) => `<li>${esc(x)}</li>`).join('')}</ol><p class="en">Fester Text, nie maschinell übersetzt.</p>`)}
      ${feld('Lampe', `${PASSER} <b>${n.licht ? 'blinkt' : 'bleibt, wie sie ist'}</b><br>${esc(n.lichtGrund)}`)}
      ${feld('Zuständig', `${kurzLink('team/notdienst')}, kritisch`)}
    </dl>`;
}

const geraetSeite = (key) => `<p class="ueber"><span>Gerät ${esc(key)}</span><span class="grau">festes Vokabular</span></p>
  <h1>${esc(name(d.geraete, key))}</h1>
  <p class="lead">Ein Wort aus dem festen Vokabular. Der Agent erkennt es in der Nachricht des Gastes, Regeln und Fälle hängen daran.</p>`;

function wohnungSeite(id) {
  const w = d.wohnungen.find((x) => x.id === id);
  const SCH = { licht: 'Licht', router: 'Router' };
  return `<p class="ueber"><span>Wohnung ${esc(w.id)}</span><span class="grau">${esc(w.ort)}</span></p>
    <h1>${esc(w.name)}</h1>
    <dl class="platte">
      ${feld('Haus', esc(w.haus))}
      ${feld('Gerade da', w.gast ? esc(w.gast) : '<span class="grau">niemand</span>')}
      ${feld('Ausstattung', w.geraete.map((g) => `${kurzLink(`geraet/${g.art}`)} <span class="grau">${esc([g.marke, g.modell].filter(Boolean).join(' '))}</span>`).join('<br>'))}
      ${feld('Schaltbar', w.steckdosen.length ? `${PASSER} ${w.steckdosen.map((s) => SCH[s] ?? esc(s)).join(', ')}` : '')}
      ${feld('Sticker', `<a href="${mit(`/w/${encodeURIComponent(w.id)}`)}" target="_blank" rel="noopener">Seite hinter dem Sticker öffnen</a>`)}
    </dl>`;
}

function teamSeite(key) {
  const t = d.teams.find((x) => x.key === key);
  return `<p class="ueber"><span>Team ${esc(t.key)}</span><span class="grau">${t.tickets.length} offen</span></p>
    <h1>${esc(t.name)}</h1>
    <dl class="platte">
      ${feld('Im Team', t.personen.length ? t.personen.map(esc).join(', ') : '<span class="grau">in der Demo niemand angemeldet</span>')}
      ${feld('Offene Tickets', t.tickets.length ? t.tickets.map((x) => `${mono(x.id)} ${esc(x.titel)}${x.fallId ? `, ${kurzLink(`fall/${x.fallId}`)}` : ''}${x.dringlichkeit !== 'normal' ? ` <b class="${x.dringlichkeit === 'kritisch' || x.dringlichkeit === 'dringend' ? 'alarm' : ''}">${x.dringlichkeit}</b>` : ''}`).join('<br>') : '<span class="grau">keine</span>')}
    </dl>`;
}

function fallSeite(id) {
  const f = fall(id);
  return `<p class="ueber"><span>Fall ${esc(f.id)}</span><span class="grau">${fallStand(f)}</span></p>
    <h1>${esc(f.beschreibung)}</h1>
    ${f.text ? `<blockquote>„${esc(f.text)}“<cite>${esc(f.gast)}, ${zeit(f.um)}</cite></blockquote>` : ''}
    <dl class="platte">
      ${feld('Wohnung', langLink(`wohnung/${f.wohnungId}`))}
      ${feld('Erkannt', `${esc(f.beschreibung)} <span class="grau">(${QUELLE[f.quelle] ?? esc(f.quelle)})</span>`)}
      ${feld('Gerät', f.geraet ? kurzLink(`geraet/${f.geraet}`) : '')}
      ${feld('Angewendet', f.anwendungen.map((a) => `${kurzLink(`${a.regelId.startsWith('N-') ? 'notfall' : 'regel'}/${a.regelId}`)} Version ${a.version}, ${uhr(a.um)}: ${esc(a.ausgang.replace('_', ' '))}${a.freigabeVon ? `, freigegeben von ${esc(a.freigabeVon)}` : ''}`).join('<br>'))}
      ${feld('Ticket', f.ticketId ? `${mono(f.ticketId)}${f.team ? `, ${kurzLink(`team/${f.team}`)}` : ''}` : '')}
      ${feld('Protokoll', f.protokoll.length ? `<ul class="punkte">${f.protokoll.flatMap((p) => p.begruendung.map((b) => `<li><span class="zahl grau">${uhr(p.um)}</span> ${esc(b)}</li>`)).join('')}</ul>` : '<span class="grau">Aus der Vorgeschichte vor dem Start, ohne Protokoll.</span>')}
    </dl>`;
}

function uebersicht() {
  const zuletzt = d.regeln.flatMap((r) => r.versionen.filter((v) => v.version > 1 || GELERNT.has(r.herkunft.art)).map((v) => ({ r, v }))).sort((a, b) => b.v.um.localeCompare(a.v.um)).slice(0, 6);
  return `<p class="ueber"><span>Playbook</span><span class="grau">${d.regeln.filter((r) => r.status === 'aktiv').length} Regeln aktiv</span></p>
    <h1>Was die Wohnungen wissen</h1>
    <p class="lead">Jede Regel ist eine Seite. Sie verweist auf ihr Gerät, ihr Team und ihre Wohnungen, und jeder Fall verweist auf die Regel, die er benutzt hat.</p>
    <h2>Regeln <small>${d.regeln.length}</small></h2>
    <ul class="reihen">${[...d.regeln].reverse().map((r) => `<li><span>${langLink(`regel/${r.id}`)}</span><span class="grau">Version ${r.version} · ${regelStand(r)}</span></li>`).join('')}</ul>
    ${d.vorschlaege.length ? `<h2>Wartet auf Bestätigung <small>noch keine Regel</small></h2>
      <ul class="reihen">${d.vorschlaege.map((v) => `<li><span>${mono(v.id)} ${esc(v.beschreibung)}</span><span class="grau">${v.quelle === 'anweisung' ? `Anweisung von ${esc(v.von)}` : `aus der Lösung von ${esc(v.von)}`}</span></li>`).join('')}</ul>
      <p class="leer">Bestätigt wird in der <a href="${mit('/team')}">Team-Ansicht</a>. Vorher wendet der Agent davon nichts an.</p>` : ''}
    <h2>Fest, nie gelernt <small>gesperrt</small></h2>
    <ul class="reihen">${d.notfallregeln.map((n) => `<li><span>${langLink(`notfall/${n.id}`)}</span><span class="grau">${n.licht ? 'Lampe blinkt' : 'nichts wird geschaltet'}</span></li>`).join('')}</ul>
    ${zuletzt.length ? `<h2>Zuletzt geändert</h2>
      <ul class="reihen">${zuletzt.map(({ r, v }) => `<li><span>${langLink(`regel/${r.id}`)}</span><span class="grau">V${v.version} ${VERSION_ART[v.art] ?? esc(v.art)}, ${esc(v.von)}, ${zeit(v.um)}</span></li>`).join('')}</ul>` : ''}`;
}

const SEITE = { regel: regelSeite, notfall: notfallSeite, geraet: geraetSeite, wohnung: wohnungSeite, team: teamSeite, fall: fallSeite };

// ---------- Rückverweise und Verbindungskarte ----------

// Ein Wort dazu, warum die Seite q auf die Seite k verweist.
function bezug(q, k) {
  const [qa, qid] = q.split('/'), [ka, kid] = k.split('/');
  if (qa === 'regel') return `${ka === 'fall' ? 'daraus gelernt · ' : ka === 'team' ? 'sonst zuständig · ' : ka === 'wohnung' ? 'gilt hier · ' : ''}${regelStand(regel(qid))}`;
  if (qa === 'fall') {
    const f = fall(qid), a = ka === 'regel' || ka === 'notfall' ? f.anwendungen.findLast((x) => x.regelId === kid) : null;
    return `${zeit(f.um)} · ${a ? esc(a.ausgang.replace('_', ' ')) : fallStand(f)}`;
  }
  if (qa === 'wohnung') { const g = d.wohnungen.find((w) => w.id === qid).geraete.find((x) => x.art === kid); return esc([g?.marke, g?.modell].filter(Boolean).join(' ')); }
  return qa === 'notfall' ? 'fest, steht im Code' : '';
}

function verweise(k) {
  const ein = [...(rueck.get(k) ?? [])].reverse(); // neueste Fälle zuerst
  if (!ein.length) return '<h2>Verweist hierher</h2><p class="leer">Noch verweist keine Seite hierher.</p>';
  return `<h2>Verweist hierher <small>${ein.length === 1 ? 'eine Seite' : `${ein.length} Seiten`}</small></h2>
    ${ARTEN.map((art) => {
      const von = ein.filter((q) => q.startsWith(`${art}/`));
      return von.length ? `<h3>${GRUPPE_LANG[art]}</h3><ul class="reihen">${von.map((q) => `<li><span>${langLink(q)}</span><span class="grau">${bezug(q, k)}</span></li>`).join('')}</ul>` : '';
    }).join('')}`;
}

// Die direkten Nachbarn als Zeichnung: links, wer hierher verweist, rechts, worauf die Seite verweist.
function karte(k) {
  const s = seiten.get(k);
  const rang = (q) => ARTEN.indexOf(q.split('/')[0]);
  const MAX = 9, Z = 21, B = 300;
  const kuerze = (l) => (l.length > MAX ? [...l.slice(0, MAX - 1), `+ ${l.length - MAX + 1} weitere`] : l);
  const L = kuerze([...(rueck.get(k) ?? [])].sort((a, b) => rang(a) - rang(b))), R = kuerze([...s.links].sort((a, b) => rang(a) - rang(b)));
  if (!L.length && !R.length) return '<h2>Verbindungen</h2><p class="legende">Diese Seite hat noch keine Nachbarn.</p>';
  const H = Math.max(L.length, R.length, 1) * Z + 12, cy = H / 2;
  const y = (i, n) => cy + (i - (n - 1) / 2) * Z;
  const kurz = (t, n) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
  // Links stehen die Namen rechtsbündig an der Linie, rechts linksbündig.
  const knoten = (q, x, yy, links) => {
    const t = seiten.get(q), anker = links ? ' text-anchor="end"' : '';
    if (!t) return `<text class="mehr" x="${x}" y="${yy + 4}"${anker}>${esc(q)}</text>`;
    const text = kurz(t.kurz, 13), breite = text.length * 6.7 + 4;
    return `<a href="#/${q}">${t.gelernt ? `<rect x="${links ? x - breite + 2 : x - 2}" y="${yy - 9}" width="${breite}" height="17" fill="#ddf299"/>` : ''}<text x="${x}" y="${yy + 4}"${anker}>${esc(text)}</text><title>${esc(t.titel)}</title></a>`;
  };
  const linie = (x1, y1, x2) => `<path d="M${x1},${y1}L${x2},${cy}" stroke="#121212" stroke-width="1" fill="none"/><rect x="${x1 - 2}" y="${y1 - 2}" width="4" height="4" fill="#121212"/>`;
  return `<h2>Verbindungen</h2>
    <p class="seiten"><span>verweist hierher</span><span>verweist auf</span></p>
    <svg viewBox="0 0 ${B} ${H}" role="img" aria-label="${L.length} Seiten verweisen hierher, diese Seite verweist auf ${R.length}">
      ${L.map((q, i) => (seiten.has(q) ? linie(94, y(i, L.length), 108) : '') + knoten(q, 87, y(i, L.length), true)).join('')}
      ${R.map((q, i) => (seiten.has(q) ? linie(206, y(i, R.length), 192) : '') + knoten(q, 213, y(i, R.length))).join('')}
      <rect x="108" y="${cy - 13}" width="84" height="26" fill="#fff" stroke="#121212" stroke-width="1.5"/>
      <text class="mitte" x="150" y="${cy + 4}" text-anchor="middle">${esc(kurz(s.kurz, 11))}</text>
    </svg>
    <p class="legende">Angestrichen ist, was die Wohnungen dazugelernt haben.</p>`;
}

const aufbau = () => `<h2>So hängt es zusammen</h2>
  <ul class="aufbau">
    <li><b>Regel</b>nennt ihr Gerät, ihr Team und die Wohnungen, in denen sie gilt.</li>
    <li><b>Fall</b>nennt die Wohnung, das Gerät und jede Regel, die der Agent angewendet hat.</li>
    <li><b>Wohnung</b>nennt ihre Geräte mit Marke und Modell.</li>
    <li><b>Gerät und Team</b>haben keinen eigenen Inhalt. Was dort steht, sind Rückverweise.</li>
  </ul>`;

// ---------- Zeichnen ----------

function liste(jetzt) {
  const q = $('filter').value.trim().toLowerCase();
  const gruppen = ARTEN.map((art) => {
    let keys = [...seiten.keys()].filter((k) => k.startsWith(`${art}/`)).filter((k) => !q || `${seiten.get(k).kurz} ${seiten.get(k).titel}`.toLowerCase().includes(q));
    if (art === 'fall' || art === 'regel') keys = keys.reverse(); // neueste oben
    if (!keys.length) return '';
    return `<details class="gruppe" ${q ? 'open' : klapp(`g-${art}`, true)}><summary><span>${GRUPPE[art]}</span><span class="zahl">${keys.length}</span></summary><ul>${keys.map((k) => {
      const s = seiten.get(k), ohne = s.kurz === s.titel;
      return `<li><a href="#/${k}"${k === jetzt ? ' aria-current="page"' : ''}${ohne ? ' class="ohne"' : ''}>${ohne ? '' : mono(s.kurz, s.gelernt)}<span>${esc(s.titel)}</span></a></li>`;
    }).join('')}</ul></details>`;
  }).join('');
  return `<a class="alle" href="#/"${jetzt ? '' : ' aria-current="page"'}>Übersicht</a>${gruppen || '<p class="nichts">Dazu gibt es keine Seite.</p>'}`;
}

function male() {
  if (!d) return;
  const k = wo(), s = seiten.get(k);
  document.title = s ? `${s.kurz} · Playbook` : 'Playbook';
  $('kennung').textContent = s ? (s.art === 'regel' ? `${s.id} · V${regel(s.id).version}` : s.kurz) : 'Playbook';
  setze($('ich'), `Ich bin ${d.personen.map((p) => `<button data-tu="ich" data-id="${esc(p.name)}" aria-pressed="${p.name === ich}" title="${esc(d.teamNamen[p.team])}">${esc(p.name)}</button>`).join('')}`);
  setze($('liste'), liste(k));
  setze($('seite'), !k ? uebersicht() : s ? SEITE[s.art](s.id) + verweise(k) : '<p class="ueber"><span>Playbook</span></p><h1>Diese Seite gibt es nicht.</h1><p class="lead">Vielleicht wurde die Demo zurückgesetzt. <a href="#/">Zur Übersicht</a></p>');
  setze($('neben'), s ? karte(k) : aufbau());
}

const lade = beiAenderung(async () => {
  d = await hole('/api/playbook');
  baue();
  if (bearbeite && regel(bearbeite)?.status === 'stillgelegt') bearbeite = probe = null;
  male();
});

// ---------- Von Hand ändern ----------

const wert = (id) => $(id)?.value.trim() ?? '';

// Baut aus dem Formular den vollständigen Entwurf. Schalt- und Ticket-Schritte bleiben an ihrer Stelle, die Schritte für den Gast stehen dort, wo sie vorher standen.
function entwurfAusFormular(r) {
  const e = r.entwurf, id = r.id, marke = wert(`m-${id}`);
  const fest = e.schritte.filter((x) => x.art !== 'anleitung');
  let ab = e.schritte.findIndex((x) => x.art === 'anleitung');
  if (ab < 0) ab = e.schritte.findIndex((x) => x.art === 'ticket');
  const davor = ab < 0 ? fest.length : e.schritte.slice(0, ab).filter((x) => x.art !== 'anleitung').length;
  const anleitung = wert(`sch-${id}`).split('\n').map((z) => z.trim()).filter(Boolean).map((text) => ({ art: 'anleitung', text }));
  return {
    ...e,
    ausloeser: { klasse: e.ausloeser.klasse, geraet: wert(`g-${id}`) || undefined, fehlercode: wert(`c-${id}`) || undefined, symptome: d.vokabular.symptome.map((x) => x.key).filter((k) => $(`s-${id}-${k}`)?.checked) },
    bedingungen: [...e.bedingungen.filter((b) => b.feld !== 'marke'), ...(marke ? [{ feld: 'marke', wert: marke }] : [])],
    schritte: [...fest.slice(0, davor), ...anleitung, ...fest.slice(davor)],
    team: wert(`t-${id}`),
    eskalation: { dringlichkeit: wert(`d-${id}`) },
    gastText: wert(`tx-${id}`),
  };
}

let lauf = 0, takt;
async function pruefeJetzt() {
  const id = bearbeite, r = id && regel(id);
  if (!r || !$(`form-${id}`)) return;
  const nr = ++lauf, code = wert(`c-${id}`);
  let neu;
  try {
    neu = { id, code, antwort: await sende(`/api/regel/${id}/pruefen`, { entwurf: entwurfAusFormular(r) }) };
  } catch (e) {
    neu = { id, fehler: e.message };
  }
  if (nr !== lauf || bearbeite !== id) return; // inzwischen wurde weitergetippt oder abgebrochen
  probe = neu;
  male();
}
const pruefeBald = (e) => {
  if (!e.target.closest?.('form.aendern')) return;
  clearTimeout(takt);
  takt = setTimeout(pruefeJetzt, 300);
};
document.addEventListener('input', pruefeBald);
document.addEventListener('change', pruefeBald);

// ---------- Klicks ----------

const TU = {
  ich: (b) => { ich = b.dataset.id; localStorage.setItem('ich', ich); male(); },
  bearbeiten: (b) => { bearbeite = b.dataset.id; probe = null; male(); $(`tx-${bearbeite}`)?.focus(); pruefeJetzt(); },
  abbrechen: () => { bearbeite = probe = null; male(); },
  speichern: async () => {
    await sende(`/api/regel/${bearbeite}/aendern`, { person: ich, entwurf: entwurfAusFormular(regel(bearbeite)) });
    bearbeite = probe = null;
    await lade();
    $('versionen')?.scrollIntoView({ block: 'start' }); // die neue Version steht oben im Verlauf
  },
  regelFrei: (b) => sende(`/api/regel/${b.dataset.id}/freigeben`, { person: ich }),
  regelStill: (b) => sende(`/api/regel/${b.dataset.id}/stilllegen`, { person: ich }),
};

// Ein Klick, eine Anfrage. Knöpfe mit data-sicher fragen erst nach, damit auf der Bühne nichts aus Versehen stillgelegt wird.
async function tu(el) {
  const knopf = el.tagName === 'FORM' ? el.querySelector('button:not([type="button"])') : el;
  if (knopf.disabled || ruhig()) return; // ein Doppelklick ist kein zweiter Klick, auch nicht bei der Nachfrage
  ruhe();
  if (knopf.dataset.sicher && knopf.textContent !== knopf.dataset.sicher) {
    const vorher = knopf.textContent;
    knopf.textContent = knopf.dataset.sicher;
    setTimeout(() => { if (knopf.isConnected) knopf.textContent = vorher; }, 4000);
    return;
  }
  knopf.disabled = true;
  try {
    const antwort = await TU[el.dataset.tu](el);
    if (antwort?.ok) await lade();
  } catch (e) {
    melde(e.message);
  } finally {
    if (knopf.isConnected) knopf.disabled = false;
    ruhe();
  }
}
document.addEventListener('click', (e) => { const b = e.target.closest('button[data-tu]'); if (b) tu(b); });
document.addEventListener('submit', (e) => { e.preventDefault(); if (e.target.dataset.tu) tu(e.target); });
document.addEventListener('toggle', (e) => { const k = e.target.dataset?.auf; if (k) klappen.set(k, e.target.open); }, true);
$('filter').addEventListener('input', male);

// ---------- Wechsel zwischen Seiten, schmale Ansicht ----------

const schmal = matchMedia('(max-width: 860px)');
const klappe = () => { $('klappe').open = !schmal.matches; };
schmal.addEventListener('change', klappe);
klappe();
addEventListener('hashchange', () => {
  bearbeite = probe = null;
  klappe();
  male();
  scrollTo(0, 0);
});

$('heim').href = mit('/');
if (window.self === window.top) $('wege').innerHTML = `<a href="${mit('/team')}">Team-Ansicht</a><a href="${mit('/buehne')}">Alles auf einem Bildschirm</a>`;
