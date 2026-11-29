// Team-Ansicht. Zeigt nur an und schickt Klicks an den Server; entschieden wird im Kern (src/kern).
import { beiAenderung, demo, esc, hole, melde, mit, ruhe, ruhig, sende, setze, tag, uhr, zeit } from '/gemeinsam.js';

const $ = (id) => document.getElementById(id);
let s = null;
let ich = localStorage.getItem('ich') ?? 'Mara';
const auf = new Set(JSON.parse(sessionStorage.getItem('auf') ?? '[]')); // aufgeklappte Zeilen überleben das Neuzeichnen
const handbuch = {};
const frisch = new Map(); // was sich gerade von selbst geändert hat, leuchtet kurz
let spur = null;
let gezeigtesTerminal = -1;
const FRISCH_MS = 7000;

const STATUS = { offen: 'offen', geloest: 'gelöst', hinfaellig: 'hinfällig' };
const UMFANG = { buchung: 'ein Gast', wohnung: 'die Wohnung', mehrere: 'mehrere Wohnungen im Haus' };
const FALL = { wartet_auf_angabe: 'Agent fragt nach', wartet_auf_rueckmeldung: 'wartet auf den Gast', beim_team: 'beim Team' };
const RUECK = { offen: 'steht noch aus', geholfen: 'Dem Gast hat es geholfen.', nicht_geholfen: 'Dem Gast hat es nicht geholfen. Daraus wird keine Regel.', entfaellt: 'keine, jemand war vor Ort' };
// Vorlagen, damit auf der Bühne niemand tippen muss. Die Lösung bleibt die Entscheidung des Menschen.
const VORLAGEN = [
  { wenn: (m) => ['therme', 'heizung'].includes(m?.geraet) && !m.fehlercode && m.symptome?.includes('kein_warmwasser'), art: 'anleitung',
    schritte: ['Am 28.11. tauscht die Hausverwaltung (HV Brandl) bis etwa 16 Uhr die Umwälzpumpe der Zentralheizung im Vorderhaus. Bis dahin gibt es dort kein Warmwasser und keine Heizung.', 'Danach wird das Wasser wieder warm. Das dauert etwa eine Minute, die Leitungen sind lang.'],
    text: (g) => `Hallo ${g}, im ganzen Vorderhaus sind Heizung und Warmwasser gerade aus, weil die Hausverwaltung die Pumpe tauscht. Das liegt nicht an deiner Wohnung.` },
  { wenn: (m) => m?.geraet === 'spuelmaschine' && m.fehlercode === 'E24', art: 'anleitung',
    schritte: ['Maschine ausschalten und die Tür öffnen.', 'Das Sieb am Boden herausdrehen und unter fließendem Wasser ausspülen.', 'Sieb einsetzen, Tür schließen, Programm neu starten.'],
    text: (g) => `Hallo ${g}, E24 heißt bei Bosch: Das Wasser läuft nicht ab. Meist ist nur das Sieb zu.` },
  { wenn: (m) => m?.geraet === 'waschmaschine' && m.fehlercode === 'E18', art: 'anleitung',
    schritte: ['Maschine ausschalten.', 'Die kleine Klappe unten rechts öffnen und ein Handtuch davorlegen.', 'Den Drehverschluss langsam aufdrehen, Wasser ablaufen lassen, Flusen herausnehmen.', 'Verschluss fest zudrehen, Klappe zu, Programm neu starten.'],
    text: (g) => `Hallo ${g}, E18 heißt: Die Pumpe ist verstopft. Das lässt sich in fünf Minuten selbst beheben.` },
  { wenn: () => true, art: 'einsatz', schritte: [], text: (g) => `Hallo ${g}, das schauen wir uns vor Ort an. Jemand aus dem Team kommt heute vorbei und meldet sich vorher hier.` },
];

// Entwarnung nach einem Notfall. Der Text bleibt die Entscheidung des Menschen, gelernt wird daraus nie etwas.
const ENTWARNUNG = {
  wasser: (g) => `Hallo ${g}, Entwarnung: Der Notdienst war da, die Leitung ist dicht und der Haupthahn wieder offen. Du kannst das Wasser normal benutzen.`,
  gas: (g) => `Hallo ${g}, Entwarnung: Der Notdienst hat gemessen und gelüftet, es tritt kein Gas mehr aus. Du kannst wieder in die Wohnung. Die Therme bleibt aus, bis der Techniker sie freigibt.`,
  feuer: (g) => `Hallo ${g}, Entwarnung: Die Feuerwehr hat die Wohnung freigegeben, du kannst wieder hinein. Wir melden uns gleich wegen allem Weiteren.`,
  strom: (g) => `Hallo ${g}, Entwarnung: Der Notdienst hat den defekten Stromkreis abgeschaltet. Der Rest der Wohnung hat wieder Strom und ist sicher.`,
};

// Verweise ins Playbook. In der Bühne (iframe) schaltet die Bühne ihre dritte Spalte um, statt die Team-Ansicht zu verlassen.
const pb = (art, id, text = id) => `<a class="pb mono" href="${mit('/playbook')}#/${art}/${encodeURIComponent(id)}">${esc(text)}</a>`;
const klapp = (k) => `data-auf="${esc(k)}"${auf.has(k) ? ' open' : ''}`;
const neu = (k) => (frisch.has(k) ? ' frisch' : '');
// {gast} und {wohnung} sind Platzhalter in gelernten Texten; lesbar zeigen statt in Klammern
const platz = (text) => esc(text).replaceAll('{gast}', '<i class="platz">Vorname</i>').replaceAll('{wohnung}', '<i class="platz">Wohnung</i>');
const schritt = (x) => x.art === 'anleitung' ? platz(x.text)
  : x.art === 'schalten' ? `<span class="grau">Agent schaltet selbst:</span> ${x.geraet === 'router' ? 'Router' : 'Licht'} ${x.aktion === 'neustart' ? 'neu starten' : x.aktion}`
  : `<span class="grau">Agent legt ein Ticket an:</span> ${esc(x.titel)}`;
const liste = (zeilen) => (zeilen.length ? `<ol>${zeilen.map((z) => `<li>${z}</li>`).join('')}</ol>` : '<span class="grau">keine Schritte</span>');
const verlauf = (v) => `<ul class="verlaufsliste">${v.map((e) => `<li><span class="zahl">${uhr(e.um)}</span><span>${e.wer ? `<b>${esc(e.wer)}</b> ` : ''}${esc(e.text)}</span></li>`).join('')}</ul>`;

// ---------- Tickets ----------

function ticket(t) {
  const zu = t.status === 'geloest' || t.status === 'hinfaellig';
  const letzte = t.verlauf.at(-1);
  const wartet = t.vorgaenger.filter((v) => !v.erledigt).map((v) => v.id).join(', ');
  const status = t.status === 'in_arbeit' ? `in Arbeit, ${esc(t.bearbeiter)}` : t.status === 'blockiert' ? `wartet auf ${wartet}` : STATUS[t.status];
  return `<details class="zeile${zu ? ' zu' : ''}${neu(t.id)}" ${klapp(t.id)}>
    <summary>
      <span class="zeit zahl">${zeit(t.erstelltUm)}</span>
      <span class="was"><span class="titel"><span class="nr zahl">${t.id}</span> ${esc(t.titel)}</span><span class="zuletzt">${letzte ? `${esc(letzte.wer)}: ${esc(letzte.text)}` : ''}</span></span>
      <span class="wer">${esc(t.teamName)}${t.dringlichkeit !== 'normal' && !zu ? `<b class="${t.dringlichkeit === 'kritisch' ? 'dringend' : t.dringlichkeit}">${t.dringlichkeit}</b>` : ''}</span>
      <span class="status">${status}</span>
    </summary>
    <div class="innen">${ticketInnen(t, zu)}</div>
  </details>`;
}

function ticketInnen(t, zu) {
  const gruende = [...new Set([t.grund, ...t.faelle.flatMap((f) => f.protokoll.flatMap((p) => p.begruendung))].filter(Boolean))];
  const warum = gruende.filter((w) => !gruende.some((x) => x !== w && x.includes(w))); // 'Keine Regel passt.' nicht doppelt
  const gastWartet = t.faelle.some((f) => f.status !== 'geschlossen' && f.gastDa); // abgereiste Gäste bekommen keine Antwort mehr
  const vorlage = VORLAGEN.find((v) => v.wenn(t.merkmale));
  const nf = t.art === 'notfall' ? t.faelle.find((f) => f.notfall)?.notfall : undefined;
  const h = handbuch[t.id];
  let h_ = '';
  if (t.faelle.length) h_ += `<h3>Gemeldet</h3>${t.faelle.map((f) => `<blockquote>„${esc(f.text)}“<cite>${esc(f.gast)}, ${esc(f.wohnung)}, ${zeit(f.eroeffnetUm)}</cite></blockquote>`).join('')}`;
  if (warum.length) h_ += `<h3>Warum das hier liegt</h3><ul class="punkte">${warum.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>`;
  h_ += `<h3>Betrifft</h3><p>${UMFANG[t.umfang.art]}: ${t.wohnungen.map(esc).join(', ')}${t.faelligBis ? `. Fällig bis ${tag(t.faelligBis)} ${uhr(t.faelligBis)}` : ''}</p>`;
  const hk = t.haeufigkeit;
  if (hk?.faelle > 1) h_ += `<h3>Kam schon vor</h3><p>${esc(hk.problem)}: ${hk.faelle} Fälle in ${hk.wohnungen === 1 ? 'einer Wohnung' : `${hk.wohnungen} Wohnungen`}, ${hk.ohneMensch ? `${hk.ohneMensch} davon ohne Menschen gelöst` : 'bisher keiner ohne Menschen gelöst'}${hk.dauerMin == null ? '' : `, im Schnitt ${dauer(hk.dauerMin)} bis gelöst`}. <span class="grau">${s.auswertung.quelle === 'clickhouse' ? 'Gezählt in ClickHouse.' : 'Aus dem eigenen Stand gezählt.'}</span></p>`;
  if (t.sms && t.sms.stand !== 'attrappe') h_ += `<h3>SMS ans Team</h3><p>${SMS[t.sms.stand](t.sms)} <span class="grau">„${esc(t.sms.text)}“</span></p>`;
  if (t.vorgaenger.length) h_ += `<h3>Geht erst weiter, wenn das erledigt ist</h3><ul class="punkte">${t.vorgaenger.map((v) => `<li>${v.id} ${esc(v.titel)}: <b>${v.erledigt ? 'erledigt' : 'offen'}</b></li>`).join('')}</ul>`;
  // Dasselbe Ticket von der anderen Seite: Der Gast sieht einen Satz und drei Stufen, nie Namen, Notizen oder Gründe.
  if (t.gastSichten.length) h_ += `<h3>Das sieht der Gast</h3>${t.gastSichten.map((g) => `<p class="gastsicht"><b>${esc(g.gast)}:</b> ${esc(g.stand)} <span class="stufen">${g.stufen.map((x, i) => `<span class="${i <= g.stufe ? 'da' : ''}">${esc(x.name)}${x.um ? ` ${uhr(x.um)}` : ''}</span>`).join('')}</span></p>`).join('')}<p class="grau klein">Von ${t.verlauf.length} Einträgen im Verlauf sieht der Gast keinen. <a href="${mit('/beide')}" class="pb" data-seite="beide">Beide Seiten nebeneinander</a></p>`;
  if (t.loesung) h_ += `<h3>Lösung von ${esc(t.loesung.von)}, ${uhr(t.loesung.um)}</h3>${t.loesung.gastText ? `<p>${esc(t.loesung.gastText)}</p>` : ''}${t.loesung.schritte.length ? liste(t.loesung.schritte.map(esc)) : ''}`;

  if (!zu) {
    if (t.vorschlagRegeln.length) h_ += `<h3>Regeln, die der Agent nicht allein anwenden durfte</h3>${t.vorschlagRegeln.map((r) => `<div class="knoepfe"><span><b>${r.id}</b> ${esc(r.beschreibung)}, Vertrauen ${Math.round(r.vertrauen * 100)} %${r.abweichung ? `. ${esc(r.abweichung)}` : ''}</span>${r.passt ? `<button data-tu="regelFuerFall" data-id="${t.id}" data-regel="${r.id}">Für diesen Fall freigeben</button>` : ''}</div>`).join('')}`;
    if (t.status === 'blockiert') h_ += '<p class="knoepfe grau">Lösen geht erst, wenn die Schritte davor erledigt sind.</p>';
    else if (nf && gastWartet) h_ += `<form data-tu="entwarnen" data-id="${t.id}">
      <h3>Entwarnung</h3>
      <p class="grau">Der Gast sieht den Alarm, bis hier jemand Entwarnung gibt. Aus einem Notfall wird nie eine Regel.</p>
      <label for="lt-${t.id}">Was der Gast erfährt</label><textarea id="lt-${t.id}" rows="3"></textarea>
      <div class="knoepfe"><button class="voll">Entwarnung an den Gast senden</button><button type="button" data-tu="vorlageNotfall" data-id="${t.id}">Vorlage einsetzen</button></div>
    </form>`;
    else if (gastWartet) h_ += `<form data-tu="loesen" data-id="${t.id}">
      <h3>Lösen</h3>
      <fieldset class="art">
        <label><input type="radio" name="art-${t.id}" id="la-${t.id}" value="anleitung" checked> Der Gast kann es selbst</label>
        <label><input type="radio" name="art-${t.id}" id="le-${t.id}" value="einsatz"> Jemand fährt hin</label>
      </fieldset>
      <label for="ls-${t.id}">Schritte für den Gast, einer pro Zeile</label><textarea id="ls-${t.id}" rows="4"></textarea>
      <label for="lt-${t.id}">Was der Gast dazu erfährt</label><textarea id="lt-${t.id}" rows="2"></textarea>
      <div class="knoepfe"><button class="voll">Gelöst, an den Gast senden</button>${vorlage ? `<button type="button" data-tu="vorlage" data-id="${t.id}">Vorlage einsetzen</button>` : ''}<button type="button" data-tu="handbuch" data-id="${t.id}">Im Handbuch nachsehen</button></div>
    </form>`;
    else h_ += `<div class="knoepfe"><button class="voll" data-tu="erledigt" data-id="${t.id}">Erledigt</button></div>`;
    if (h) h_ += `<div class="handbuch"><p class="grau">Gesucht: ${esc(h.frage)}. ${h.quelle === 'tavily' ? 'Treffer von Tavily.' : 'Demo-Eintrag, keine Live-Suche.'}</p>${h.treffer.length ? `<ul>${h.treffer.map((x, i) => `<li><b>${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.titel)}</a>` : esc(x.titel)}</b>${x.url ? ` <span class="grau">${esc(quelle(x.url))}</span>` : ''}<br>${esc(x.auszug)}${gastWartet && !nf ? ` <button type="button" class="leise" data-tu="treffer" data-id="${t.id}" data-nr="${i}">In die Schritte übernehmen</button>` : ''}</li>`).join('')}</ul>` : '<p>Nichts gefunden.</p>'}</div>`;
    h_ += `<div class="knoepfe">${t.status === 'in_arbeit' && t.bearbeiter === ich ? `<button data-tu="zurueckgeben" data-id="${t.id}">Zurückgeben</button>` : t.status === 'in_arbeit' ? `<button data-tu="uebernehmen" data-id="${t.id}">Von ${esc(t.bearbeiter)} übernehmen</button>` : t.status === 'offen' ? `<button data-tu="uebernehmen" data-id="${t.id}">Übernehmen</button>` : ''}</div>
    <details class="mehr" ${klapp('mehr-' + t.id)}><summary>Abgeben oder schließen</summary>
      ${t.art === 'notfall' ? '<p class="grau">Ein offener Notfall bleibt beim Notdienst.</p>' : `<div class="reihe"><select id="tw-${t.id}" aria-label="Anderes Team">${Object.entries(s.teams).filter(([k]) => k !== t.team).map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join('')}</select><button data-tu="team" data-id="${t.id}">An dieses Team</button></div>`}
      <div class="reihe"><input type="text" id="tv-${t.id}" aria-label="Grund" placeholder="Grund, z. B. doppelt gemeldet"><button data-tu="verwerfen" data-id="${t.id}">Ohne Lösung schließen</button></div>
    </details>`;
  }
  return h_ + `<h3>Verlauf</h3>${verlauf(t.verlauf)}`;
}

function tickets() {
  const rang = { kritisch: -1, dringend: 0, hoch: 1, normal: 2 };
  const offen = s.tickets.filter((t) => t.status !== 'geloest' && t.status !== 'hinfaellig').sort((a, b) => rang[a.dringlichkeit] - rang[b.dringlichkeit] || b.erstelltUm.localeCompare(a.erstelltUm));
  const zu = s.tickets.filter((t) => !offen.includes(t)).sort((a, b) => (b.geloestUm ?? b.erstelltUm).localeCompare(a.geloestUm ?? a.erstelltUm)).slice(0, 8);
  return `<h2>Tickets <small>${offen.length} offen</small></h2>${offen.length + zu.length ? [...offen, ...zu].map(ticket).join('') : '<p class="leer">Gerade liegt nichts beim Team.</p>'}`;
}

// ---------- Vorschläge: aus einer Lösung wird eine Regel, aber erst nach einem Klick ----------

function vorschlag(v) {
  const e = v.entwurf, p = v.pruefung;
  const pruef = [];
  if (p.gesperrt) pruef.push(`<b class="alarm">So nicht möglich: ${esc(p.gesperrt)}</b>`);
  if (p.dublette) pruef.push(`Diese Regel gibt es schon als ${p.dublette}. Bestätigen zählt den Fall dort mit, es entsteht keine zweite.`);
  if (p.widersprueche.length) pruef.push(`<b>Widerspruch zu ${p.widersprueche.join(', ')}: gleicher Auslöser, andere Lösung.</b> Du entscheidest, welche gilt.`);
  pruef.push(...p.hinweise.map(esc));
  if (!pruef.length) pruef.push('Keine gleiche Regel, kein Widerspruch.');
  const nur = e.bedingungen.filter((b) => b.feld !== 'marke').map((b) => (b.feld === 'wohnung' ? `nur ${s.wohnungen.find((w) => w.id === b.wert)?.name ?? b.wert}` : `nur Haus ${b.wert}`));
  const zuSpaet = v.gastRueckmeldung === 'nicht_geholfen';
  const diktiert = v.quelle === 'anweisung';
  const rb = v.rueckblick;
  const knoepfe = p.gesperrt || zuSpaet ? ''
    : p.widersprueche.length ? `<button class="lime" data-tu="bestaetigen" data-id="${v.id}" data-wie="ersetzen">${p.widersprueche[0]} ersetzen</button>${v.fall ? `<button data-tu="bestaetigen" data-id="${v.id}" data-wie="nur_hier">Nur für diese Wohnung</button>` : ''}`
    : p.erweiterbar ? `<button class="lime" data-tu="bestaetigen" data-id="${v.id}" data-wie="erweitern">Mit ${p.erweiterbar} zusammenlegen</button><button data-tu="bestaetigen" data-id="${v.id}">Als eigene Regel bestätigen</button>`
    : `<button class="lime" data-tu="bestaetigen" data-id="${v.id}">Regel bestätigen</button>`;
  const marke = e.bedingungen.find((b) => b.feld === 'marke')?.wert ?? '';
  return `<div class="vorschlag${neu(v.id)}" id="v-${v.id}">
    <h3><span class="mono">${v.id}</span> ${diktiert ? `${esc(v.geloestVon)} hat das im Terminal angewiesen. Soll es ab jetzt gelten?` : 'Soll das ab jetzt für alle Wohnungen gelten?'}</h3>
    <dl class="karte">
      <dt>Wenn</dt><dd><b>${esc(v.beschreibung)}</b>${nur.length ? `, ${nur.map(esc).join(', ')}` : ''}</dd>
      <dt>Dann</dt><dd>${liste(e.schritte.map(schritt))}</dd>
      <dt>Gast erfährt</dt><dd>${platz(e.gastText) || '<span class="grau">nichts</span>'}</dd>
      <dt>Sonst zuständig</dt><dd>${esc(v.teamName)}${e.eskalation.dringlichkeit !== 'normal' ? `, ${e.eskalation.dringlichkeit}` : ''}</dd>
      ${v.weggelassen.length ? `<dt>Weggelassen</dt><dd class="gestrichen">${v.weggelassen.map((w) => `<span>${esc(w)}</span>`).join('')}</dd>` : ''}
      <dt>Prüfung</dt><dd>${pruef.join('<br>')}</dd>
      ${rb ? `<dt>Rückblick</dt><dd>${rb.treffer.length
        ? `Hätte auf ${rb.treffer.length} von ${rb.geprueft} früheren Fällen gepasst${rb.greift ? `, ${rb.greift} mal hätte die Wohnung selbst geantwortet` : ''}. ${rb.konflikte ? `<b>${rb.konflikte} mal gleichauf mit einer anderen Regel.</b>` : 'Kein Konflikt mit einer anderen Regel.'}
          <ul class="rueck">${rb.treffer.slice(0, 4).map((x) => `<li>${pb('fall', x.fallId)} ${esc(x.wohnung)}, ${zeit(x.um)}: „${esc(x.text)}“<br><span class="grau">Damals: ${esc(x.damals)}. Mit dieser Regel: ${esc(x.dann)}.</span></li>`).join('')}</ul>${rb.treffer.length > 4 ? `<span class="grau">und ${rb.treffer.length - 4} weitere</span>` : ''}`
        : `Hätte auf keinen der ${rb.geprueft} früheren Fälle gepasst.`}</dd>` : ''}
      ${diktiert ? '' : `<dt>Gast sagt</dt><dd>${RUECK[v.gastRueckmeldung]}</dd>`}
      <dt>Woher</dt><dd>${diktiert ? `Anweisung von ${esc(v.geloestVon)} um ${uhr(v.erstelltUm)}: „${esc(v.anweisung)}“` : `${v.ticketId}, gelöst von ${esc(v.geloestVon)} um ${uhr(v.erstelltUm)}. „${esc(v.fall?.text ?? '')}“`}</dd>
    </dl>
    <div class="knoepfe">${knoepfe}<button data-tu="ablehnen" data-id="${v.id}">Nicht übernehmen</button></div>
    <details class="mehr" ${klapp('aendern-' + v.id)}><summary>Vor dem Bestätigen ändern</summary>
      <form data-tu="aendern" data-id="${v.id}">
        <div class="zwei">
          <div><label for="vg-${v.id}">Gerät</label><select id="vg-${v.id}"><option value="">egal</option>${s.vokabular.geraete.map((g) => `<option value="${g.key}"${g.key === e.ausloeser.geraet ? ' selected' : ''}>${esc(g.name)}</option>`).join('')}</select></div>
          <div><label for="vt-${v.id}">Sonst zuständig</label><select id="vt-${v.id}">${Object.entries(s.teams).filter(([k]) => k !== 'notdienst').map(([k, n]) => `<option value="${k}"${k === e.team ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
          <div><label for="vc-${v.id}">Fehlercode</label><input type="text" id="vc-${v.id}" value="${esc(e.ausloeser.fehlercode ?? '')}"></div>
          <div><label for="vm-${v.id}">Nur bei Marke</label><input type="text" id="vm-${v.id}" value="${esc(marke)}"></div>
        </div>
        <label>Merkmale, die alle zutreffen müssen</label>
        <div class="haken">${s.vokabular.symptome.map((x) => `<label><input type="checkbox" id="vs-${v.id}-${x.key}" value="${x.key}"${e.ausloeser.symptome.includes(x.key) ? ' checked' : ''}> ${esc(x.name)}</label>`).join('')}</div>
        <label for="vsch-${v.id}">Schritte für den Gast, einer pro Zeile</label><textarea id="vsch-${v.id}" rows="4">${esc(e.schritte.filter((x) => x.art === 'anleitung').map((x) => x.text).join('\n'))}</textarea>
        <label for="vtx-${v.id}">Was der Gast dazu erfährt</label><textarea id="vtx-${v.id}" rows="2">${esc(e.gastText)}</textarea>
        <div class="knoepfe"><button>Änderung übernehmen</button></div>
      </form>
    </details>
  </div>`;
}

function vorschlaege() {
  const offen = s.vorschlaege.filter((v) => v.status === 'offen');
  const fertig = s.vorschlaege.filter((v) => v.status !== 'offen').slice(-3).reverse();
  if (!offen.length && !fertig.length) return '';
  const WAS = { neu: 'neue Regel', zusammengefuehrt: 'zählt mit bei', ersetzt: 'ersetzt, neue Version von', ausnahme: 'Ausnahme, neue Regel', erweitert: 'zusammengelegt in' };
  const woher = (v) => (v.quelle === 'anweisung' ? `Anweisung von ${esc(v.geloestVon)}` : `Vorschlag aus ${v.ticketId}`);
  return `<h2>Zu bestätigen <small>${offen.length ? `${offen.length} Vorschlag${offen.length > 1 ? 'e' : ''}. Nichts davon gilt, bevor ein Mensch bestätigt.` : 'nichts offen'}</small></h2>
    ${offen.map(vorschlag).join('')}
    ${fertig.map((v) => `<p class="entschieden">${uhr(v.entschiedenUm)} ${esc(v.entschiedenVon)}: ${v.status === 'abgelehnt' ? `${woher(v)} nicht übernommen` : `${woher(v)} bestätigt, ${WAS[v.ergebnis.art]} <span class="marker">${v.ergebnis.regelId}</span>`}</p>`).join('')}`;
}

const quelle = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };

const SMS = {
  gesendet: (x) => `Über Vonage gesendet um ${uhr(x.um)}.`,
  unterwegs: () => 'Wird gerade über Vonage gesendet.',
  fehler: (x) => `<b>Nicht angekommen:</b> ${esc(x.grund ?? 'Vonage hat nicht geantwortet')}. Bitte anrufen.`,
  attrappe: () => `Nicht gesendet, Attrappe (${s.modus.demo ? 'Demo-Modus' : 'kein Vonage-Zugang'}). Der Text wäre:`,
};

// ---------- Auswertung: Wie oft kam welches Problem schon? ----------

const dauer = (min) => (min == null ? '' : min < 90 ? `${min} min` : min < 2880 ? `${Math.round(min / 60)} Std.` : `${Math.round(min / 1440)} Tage`);

function auswertung() {
  const a = s.auswertung, m = s.modus;
  if (!a.zeilen.length) return '';
  const woher = a.quelle === 'clickhouse' ? 'Gezählt in ClickHouse.' : m.demo ? 'Demo-Modus: aus dem eigenen Stand gezählt, nichts geht zu ClickHouse.' : m.clickhouse ? 'ClickHouse hat den letzten Stand noch nicht. Gezählt aus dem eigenen.' : 'Aus dem eigenen Stand gezählt, ohne ClickHouse.';
  return `<h2>Was am häufigsten kommt</h2>
    <table class="haeufig"><thead><tr><th scope="col">Problem</th><th scope="col">Fälle</th><th scope="col">Wohnungen</th><th scope="col">ohne Menschen</th><th scope="col">Ø bis gelöst</th></tr></thead>
    <tbody>${a.zeilen.map((z) => `<tr><th scope="row">${esc(z.problem)}</th><td>${z.faelle}</td><td>${z.wohnungen}</td><td>${z.ohneMensch}</td><td>${dauer(z.dauerMin)}</td></tr>`).join('')}</tbody></table>
    <p class="legende">${woher}</p>`;
}

// ---------- Kennzahl ----------

function kennzahl() {
  const k = s.kennzahl, v = k.verlauf;
  const B = 420, H = 96, n = Math.max(v.length - 1, 1);
  const x = (i) => Math.round((i / n) * (B - 44)) + 2, y = (a) => Math.round(H - 8 - (a / 100) * (H - 20));
  const linie = v.map((p, i) => (i ? `H${x(i)}V${y(p.anteil)}` : `M${x(0)},${y(p.anteil)}`)).join('');
  const davor = v.at(-2)?.anteil;
  return `<h2>Ohne Menschen gelöst</h2>
    <p class="gross zahl${neu('kennzahl')}">${k.anteil} %</p>
    <p class="dazu">${k.ohneMensch} von ${k.faelle} abgeschlossenen Fällen.${davor != null && davor !== k.anteil ? ` Vor dem letzten Fall: ${davor} %.` : ''}</p>
    ${v.length > 1 ? `<svg viewBox="0 0 ${B} ${H}" role="img" aria-label="Anteil ohne Menschen, Fall für Fall: ${v.map((p) => p.anteil + ' %').join(', ')}">
      <path d="M2,${H - 8}H${B - 42}" style="stroke: var(--linie)" stroke-width="1" fill="none"/>
      <path d="${linie}" style="stroke: var(--schwarz)" stroke-width="2" fill="none" stroke-linejoin="miter"/>
      ${v.map((p, i) => (p.ohneMensch ? `<rect x="${x(i) - 4}" y="${y(p.anteil) - 4}" width="8" height="8" style="fill: var(--lime); stroke: var(--schwarz)" stroke-width="1.5"/>` : '')).join('')}
      <text x="${B - 34}" y="${y(k.anteil) + 5}" font-size="14" font-weight="700" style="fill: var(--schwarz)">${k.anteil} %</text>
    </svg>
    <p class="legende">Jede Stufe ist ein abgeschlossener Fall. Kästchen: ohne Menschen gelöst.</p>` : ''}
    <p class="dazu">${k.gelernt ? `<span class="marker">${k.gelernt} ${k.gelernt === 1 ? 'Regel' : 'Regeln'} dazugelernt</span>` : 'Noch nichts dazugelernt.'}</p>`;
}

// ---------- Playbook ----------

function regel(r) {
  const h = r.herkunft, gelernt = h.art === 'gelernt', diktiert = h.art === 'anweisung';
  const woher = gelernt ? `<span class="marker">gelernt um ${uhr(h.bestaetigtUm)}</span> aus ${h.fallId}, bestätigt von ${esc(h.bestaetigtVon)}`
    : diktiert ? `<span class="marker">angewiesen von ${esc(h.geloestVon ?? h.bestaetigtVon)}</span>, bestätigt von ${esc(h.bestaetigtVon)} um ${uhr(h.bestaetigtUm)}`
    : 'aus dem Start-Playbook';
  const stand = r.status === 'aktiv' ? `${Math.round(r.vertrauen * 100)} %` : r.status === 'in_pruefung' ? 'in Prüfung' : 'stillgelegt';
  return `<details class="zeile${r.status === 'stillgelegt' ? ' zu' : ''}${neu(r.id)}" ${klapp(r.id)}>
    <summary class="regelkopf">
      <span class="zeit zahl">${r.id}</span>
      <span class="was"><span class="titel">${esc(r.beschreibung)}${r.nur.length ? `, ${r.nur.map(esc).join(', ')}` : ''}</span><span class="zuletzt">${woher}${r.version > 1 ? `, Version ${r.version}` : ''}</span></span>
      <span class="status zahl">${stand}</span>
    </summary>
    <div class="innen">
      <h3>Dann</h3>${liste(r.schritte.map(schritt))}
      <h3>Gast erfährt</h3><p>${platz(r.gastText)}</p>
      <h3>Wenn es nicht hilft</h3><p>Ticket an ${esc(r.teamName)}${r.eskalation.dringlichkeit !== 'normal' ? `, ${r.eskalation.dringlichkeit}` : ''}</p>
      <h3>Bilanz</h3><p class="zahl">${r.erfolge} mal geholfen, ${r.fehlschlaege} mal nicht${r.offen ? `, ${r.offen} offen` : ''}. Vertrauen ${Math.round(r.vertrauen * 100)} %. Unter 70 % gibt ein Mensch frei, unter 60 % geht die Regel in die Prüfung.</p>
      ${gelernt ? `<h3>Herkunft</h3><p>Fall ${h.fallId}, Ticket ${h.ticketId}, gelöst von ${esc(h.geloestVon)}, bestätigt von ${esc(h.bestaetigtVon)} am ${tag(h.bestaetigtUm)} um ${uhr(h.bestaetigtUm)}.</p>` : ''}
      ${r.ausnahmenNamen.length ? `<h3>Gilt nicht in</h3><p>${r.ausnahmenNamen.map(esc).join(', ')}</p>` : ''}
      ${r.aenderung ? `<h3>Letzte Änderung</h3><p>Version ${r.version}, ${esc(r.aenderung.von)}, ${zeit(r.aenderung.um)}: ${esc(r.aenderung.text)}</p>` : ''}
      ${r.verlauf.length ? `<h3>Verlauf</h3>${verlauf(r.verlauf)}` : ''}
      <div class="knoepfe"><a class="knopf pb" href="${mit('/playbook')}#/regel/${r.id}">Im Playbook öffnen und ändern</a>${r.status === 'in_pruefung' ? `<button class="lime" data-tu="regelFrei" data-id="${r.id}">Wieder freigeben</button>` : ''}${r.status !== 'stillgelegt' ? `<button data-tu="regelStill" data-id="${r.id}" data-sicher="Wirklich stilllegen?">Stilllegen</button>` : ''}</div>
    </div>
  </details>`;
}

const playbook = () => `<h2>Playbook <small>${s.regeln.filter((r) => r.status === 'aktiv').length} Regeln aktiv. <a class="pb" href="${mit('/playbook')}">Als verlinkte Seiten</a></small></h2>
  ${[...s.regeln].reverse().map(regel).join('')}
  <h2 style="margin-top:26px">Fest, nie gelernt</h2>
  <p class="grau">Bei Gefahr gibt es keine gelernte Antwort. Diese vier stehen im Code und lassen sich hier nicht ändern.</p>
  <ul class="fest">${s.notfallregeln.map((r) => `<li><b>${esc(r.name)}</b><span>${esc(r.gastText)}</span></li>`).join('')}</ul>`;

// ---------- Fälle: was der Agent entschieden hat und warum ----------

function fall(f) {
  const regeln = [...new Set(f.anwendungen.map((a) => a.regelId))].join(', ');
  const stand = f.status !== 'geschlossen' ? FALL[f.status]
    : f.ergebnis === 'ohne_mensch' ? `<span class="marker">ohne Menschen, ${regeln}</span>`
    : f.ergebnis === 'mit_mensch' ? 'mit Mensch' : f.ergebnis === 'notfall' ? 'Notfall' : 'beendet';
  const fremd = f.anwendungen.some((a) => !a.regelId.startsWith('N-')) && !f.notfall;
  return `<details class="zeile${f.status === 'geschlossen' ? ' zu' : ''}" ${klapp(f.id)}>
    <summary>
      <span class="zeit zahl">${zeit(f.eroeffnetUm)}</span>
      <span class="was"><span class="titel"><span class="nr zahl">${f.id}</span> ${esc(f.notfall ? `Notfall ${s.notfallregeln.find((r) => r.id === 'N-' + f.notfall)?.name ?? ''}` : f.beschreibung)}</span><span class="zuletzt">${esc(f.gast)}, ${esc(f.wohnung)}</span></span>
      <span class="wer"></span>
      <span class="status">${stand}</span>
    </summary>
    <div class="innen">
      ${f.text ? `<blockquote>„${esc(f.text)}“</blockquote>` : ''}
      <h3>Was der Agent gemacht hat und warum</h3>
      <ul class="verlaufsliste">${f.protokoll.map((p) => `<li><span class="zahl">${uhr(p.um)}</span><span>${p.begruendung.map(esc).join('<br>')}</span></li>`).join('') || '<li><span></span><span class="grau">Aus dem Bestand vor der Demo.</span></li>'}</ul>
      ${f.anwendungen.length ? `<h3>Angewendet</h3><ul class="punkte">${f.anwendungen.map((a) => `<li>${a.regelId}, Version ${a.version}, ${uhr(a.um)}: ${a.ausgang.replace('_', ' ')}${a.freigabeVon ? `, freigegeben von ${esc(a.freigabeVon)}` : ''}</li>`).join('')}</ul>` : ''}
      ${fremd && f.protokoll.length ? `<div class="knoepfe"><button data-tu="ueberstimmen" data-id="${f.id}" data-wie="ausnahme">War hier falsch: Ausnahme für diese Wohnung</button><button data-tu="ueberstimmen" data-id="${f.id}" data-wie="pruefung">Regel in die Prüfung nehmen</button></div>` : ''}
    </div>
  </details>`;
}
const faelle = () => `<h2>Fälle <small>die letzten ${s.faelle.length}</small></h2>${[...s.faelle].reverse().map(fall).join('')}`;

// ---------- Alarm: offene Notfälle stehen über allem ----------

const alarm = () => s.alarme.map((a) => {
  const t = s.tickets.find((x) => x.id === a.ticketId);
  const da = t?.status === 'in_arbeit';
  return `<p><i class="blink" aria-hidden="true"></i><b>Notfall ${esc(a.name)}</b> ${esc(a.wohnung)}, gemeldet ${uhr(a.seit)}. <span class="mono">${a.ticketId}</span> liegt beim Notdienst, kritisch. ${da ? `${esc(t.bearbeiter)} hat um ${uhr(a.uebernommenUm ?? a.seit)} übernommen.` : '<b>Noch hat niemand übernommen.</b>'} ${esc(a.lichtGrund)}${a.licht && !s.modus.steckdoseEcht ? ' (Attrappe)' : ''} <span class="tu">${da ? '' : `<button data-tu="uebernehmen" data-id="${a.ticketId}">Übernehmen</button>`}<button data-tu="zeige" data-id="${a.ticketId}">Ticket öffnen</button></span></p>`;
}).join('');

// ---------- Terminal: dem Agenten eine Anweisung geben oder ihn nach einer Entscheidung fragen ----------

const TERMINAL_BEISPIELE = ['Bei WLAN-Problemen in Kanalblick immer zuerst Router neu starten', 'Warum hast du in Lindenhof Studio 11 so entschieden?', 'Was ist offen?'];
function terminal() {
  const e = s.terminal.slice(-6);
  return `<h2>Terminal <small>Anweisung geben oder nachfragen. Aus einer Anweisung wird ein Vorschlag, nie direkt eine Regel.</small></h2>
    <div class="term">
      <div class="log" id="tlog" tabindex="0" aria-label="Verlauf im Terminal">${e.length ? e.map((x) => `<div class="ein">
        <p class="frage"><span class="zahl">${uhr(x.um)}</span> ${esc(x.von)} › ${esc(x.text)}</p>
        ${x.zeilen.map((z) => `<p>${esc(z)}</p>`).join('')}
        ${x.vorschlagId && s.vorschlaege.some((v) => v.id === x.vorschlagId && v.status === 'offen') ? `<p><a href="#v-${x.vorschlagId}">${x.vorschlagId} steht unten bei „Zu bestätigen“</a></p>` : ''}
      </div>`).join('') : '<p class="still">Noch nichts gefragt. Schreib eine Anweisung in einem Satz oder frag nach einem Fall, einer Regel oder einer Wohnung.</p>'}</div>
      <form data-tu="terminal"><label for="tt">${esc(ich)} ›</label><input type="text" id="tt" maxlength="500" autocomplete="off" placeholder="Bei … immer zuerst …"><button>Senden</button></form>
    </div>
    <p class="beispiele">${TERMINAL_BEISPIELE.map((b) => `<button class="leise" data-tu="terminalBeispiel" data-text="${esc(b)}">${esc(b)}</button>`).join('')}</p>`;
}

// ---------- Gespräche: übernehmen und mithören lassen ----------

function gespraech(g) {
  const letzte = g.nachrichten.at(-1), m = g.mithoeren, meins = g.uebernommenVon === ich;
  const wer = (n) => (n.von === 'gast' ? g.gast.split(' ')[0] : n.von === 'team' ? n.name : 'Agent');
  const stand = g.ausgecheckt ? 'abgereist' : g.uebernommenVon ? `führt ${esc(g.uebernommenVon)}` : 'führt der Agent';
  return `<details class="zeile${g.ausgecheckt ? ' zu' : ''}" ${klapp('g-' + g.buchungId)}>
    <summary>
      <span class="zeit zahl">${zeit(g.letzte)}</span>
      <span class="was"><span class="titel">${esc(g.gast)}, ${esc(g.wohnung)}${g.sprache && g.sprache !== 'de' ? ` <span class="mono">${esc(g.sprache.toUpperCase())}</span>` : ''}</span><span class="zuletzt">${esc(wer(letzte))}: ${esc(letzte.text)}</span></span>
      <span class="wer"></span>
      <span class="status">${stand}</span>
    </summary>
    <div class="innen${m ? ' mithoeren' : ''}">
      <div>
        <ul class="gs">${g.nachrichten.map((n) => `<li class="${n.von}"><span class="zahl">${uhr(n.um)}</span><span><b>${esc(wer(n))}</b> ${esc(n.text)}${n.schritte?.length ? ` <span class="grau">(${n.schritte.length} Schritte)</span>` : ''}${n.deutsch ? `<br><span class="grau">Deutsch: ${esc(n.deutsch)}</span>` : ''}${n.foto ? `<br><img src="${esc(n.foto)}" alt="Foto vom Gast" width="120">` : ''}</span></li>`).join('')}</ul>
        ${meins ? `<form data-tu="gSchreiben" data-id="${esc(g.buchungId)}">
          <label for="ga-${esc(g.buchungId)}">Antwort an ${esc(g.gast.split(' ')[0])}</label><textarea id="ga-${esc(g.buchungId)}" rows="3"></textarea>
          <div class="knoepfe"><button class="voll">Senden</button><button type="button" data-tu="gZurueck" data-id="${esc(g.buchungId)}">An den Agenten zurückgeben</button></div>
        </form>`
        : g.ausgecheckt ? ''
        : g.uebernommenVon ? `<p class="knoepfe grau">${esc(g.uebernommenVon)} schreibt mit dem Gast. Der Agent antwortet solange nicht.</p>`
        : `<div class="knoepfe"><button data-tu="gUebernehmen" data-id="${esc(g.buchungId)}">Gespräch übernehmen</button><span class="grau">Der Agent hört dann nur noch mit.</span></div>`}
      </div>
      ${m ? `<div class="hoert">
        <h3>Der Agent hört mit</h3>
        ${m.gehoert ? `<p><b>${esc(m.gehoert.beschreibung)}</b><br><span class="grau">aus „${esc(m.gehoert.text)}“, ${uhr(m.gehoert.um)}</span></p>` : '<p class="grau">Noch nichts erkannt. Sobald der Gast etwas schreibt, stehen hier passende Regeln und Antworten.</p>'}
        ${m.regeln.length ? `<h3>Regeln dazu</h3><ul class="punkte">${m.regeln.map((r) => `<li>${pb('regel', r.id)} ${esc(r.beschreibung)}, ${Math.round(r.vertrauen * 100)} %: <b>${r.passt ? 'passt' : 'passt nicht'}</b>${r.grund ? `, ${esc(r.grund)}` : ''}${r.schaltet ? `. Die Regel schaltet selbst (${esc(r.schaltet)}). Das tut nur der Agent, wenn er das Gespräch wieder führt.` : ''}</li>`).join('')}</ul>` : ''}
        ${m.vorschlaege.length ? `<h3>Antwortvorschläge</h3>${m.vorschlaege.map((v, i) => `<div class="antwort"><p>${esc(v.text)}</p>${v.schritte.length ? `<ol>${v.schritte.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}<p class="grau klein">${esc(v.quelle)}</p>${meins ? `<button data-tu="gEinsetzen" data-id="${esc(g.buchungId)}" data-nr="${i}">Einsetzen</button>` : ''}</div>`).join('')}` : m.gehoert ? '<p class="grau">Dazu gibt es noch keine fertige Antwort.</p>' : ''}
      </div>` : ''}
    </div>
  </details>`;
}
const gespraeche = () => (s.gespraeche.length ? `<h2>Gespräche <small>${s.gespraeche.filter((g) => g.uebernommenVon).length} übernommen</small></h2>${[...s.gespraeche].sort((a, b) => b.letzte.localeCompare(a.letzte)).map(gespraech).join('')}` : '');

// ---------- Wohnungen und Ereignisse ----------

const SCH = { licht: 'Licht', router: 'Router' };
const wohnungen = () => `<h2>Wohnungen</h2><ul class="wohnungen">${s.wohnungen.map((w) => {
  const reinigung = s.tickets.some((t) => t.art === 'reinigung' && t.status !== 'geloest' && t.status !== 'hinfaellig' && t.umfang.wohnungIds.includes(w.id));
  return `<li><b>${esc(w.name)}</b><br>
    ${w.buchung ? `${esc(w.buchung.gast)}, bis ${tag(w.buchung.bis)}${w.naechste ? ` Danach ${esc(w.naechste.gast)} ab ${tag(w.naechste.von)}` : ''}` : '<span class="grau">niemand da</span>'}<br>
    <span class="grau">${Object.entries(w.schalter).map(([g, x]) => `${SCH[g]} ${x.stand === 'neustart' ? 'startet neu' : x.stand}${x.echt ? '' : ' (Attrappe)'}`).join(', ')}</span>
    <div class="knoepfe"><a class="knopf" href="${mit('/w/' + encodeURIComponent(w.id))}" target="_blank" rel="noopener">Gast-Seite</a>${w.buchung ? `<button data-tu="checkout" data-id="${esc(w.buchung.id)}">Gast checkt aus</button>` : ''}${reinigung ? `<button data-tu="reinigung" data-id="${esc(w.id)}">Reinigung fertig</button>` : ''}</div>
  </li>`;
}).join('')}</ul>`;

// ---------- Zeichnen ----------

// Merkt sich, was sich ohne Klick auf dieser Seite geändert hat, und lässt es kurz grün aufleuchten.
function merkeFrisches() {
  const jetzt = { kennzahl: String(s.kennzahl.anteil) };
  for (const t of s.tickets) jetzt[t.id] = [t.status, t.dringlichkeit, t.team, t.umfang.art, t.haengtAbVon.length, t.verlauf.length].join('|');
  for (const v of s.vorschlaege) if (v.status === 'offen') jetzt[v.id] = 'offen';
  for (const r of s.regeln) jetzt[r.id] = `${r.status}|${r.version}`;
  if (spur) for (const [k, w] of Object.entries(jetzt)) if (spur[k] !== w) frisch.set(k, Date.now());
  spur = jetzt;
  for (const [k, seit] of frisch) if (Date.now() - seit > FRISCH_MS) frisch.delete(k);
  if (frisch.size) setTimeout(() => { merkeFrisches(); male(); }, FRISCH_MS + 100);
}

function male() {
  const m = s.modus;
  $('modus').textContent = (m.demo ? 'Demo-Modus: feste Antworten, nichts geht ins Netz' : `Gemini ${m.gemini ? 'liest mit' : 'aus'}, Steckdose ${m.steckdoseEcht ? 'echt' : 'Attrappe'}, Handbuch-Suche ${m.handbuch ? 'live' : 'Demo'}, Stimme ${m.stimme ? 'Gradium' : 'Attrappe'}, Zählung ${m.clickhouse ? 'ClickHouse' : 'lokal'}${m.sms ? ', SMS Vonage' : ''}`) + (m.jury ? '. Jury-Modus: Fremde Geräte sehen nur die Wohnungsseiten.' : '');
  setze($('alarm'), alarm());
  $('alarm').hidden = !s.alarme.length;
  const zeilen = s.terminal.length;
  setze($('terminal'), terminal());
  if (zeilen !== gezeigtesTerminal) { gezeigtesTerminal = zeilen; const log = $('tlog'); if (log) log.scrollTop = log.scrollHeight; }
  setze($('gespraeche'), gespraeche());
  $('gespraeche').hidden = !$('gespraeche')._html;
  setze($('ich'), `Ich bin ${s.personen.map((p) => `<button data-tu="ich" data-id="${esc(p.name)}" aria-pressed="${p.name === ich}" title="${esc(s.teams[p.team])}">${esc(p.name)}</button>`).join('')}`);
  setze($('vorschlaege'), vorschlaege());
  $('vorschlaege').hidden = !$('vorschlaege')._html;
  setze($('tickets'), tickets());
  setze($('faelle'), faelle());
  setze($('kennzahl'), kennzahl());
  setze($('auswertung'), auswertung());
  $('auswertung').hidden = !$('auswertung')._html;
  setze($('playbook'), playbook());
  setze($('wohnungen'), wohnungen());
}

const lade = beiAenderung(async () => {
  s = await hole('/api/stand');
  merkeFrisches();
  male();
});
$('heim').href = mit('/');
$('seiten').innerHTML = `<a class="pb" href="${mit('/playbook')}">Playbook</a><a class="pb" data-seite="beide" href="${mit('/beide')}">Beide Seiten</a>`;

// ---------- Klicks ----------

const wert = (id) => document.getElementById(id)?.value.trim() ?? '';
const zeilen = (id) => wert(id).split('\n').map((z) => z.trim()).filter(Boolean);
const TU = {
  ich: (b) => { ich = b.dataset.id; localStorage.setItem('ich', ich); male(); },
  uebernehmen: (b) => sende(`/api/ticket/${b.dataset.id}/uebernehmen`, { person: ich }),
  zurueckgeben: (b) => sende(`/api/ticket/${b.dataset.id}/zurueckgeben`, { person: ich }),
  erledigt: (b) => sende(`/api/ticket/${b.dataset.id}/loesen`, { person: ich, art: 'einsatz', schritte: [], gastText: '' }),
  entwarnen: (f) => sende(`/api/ticket/${f.dataset.id}/loesen`, { person: ich, art: 'einsatz', schritte: [], gastText: wert(`lt-${f.dataset.id}`) }),
  vorlageNotfall: (b) => {
    const t = s.tickets.find((x) => x.id === b.dataset.id), f = t.faelle.find((x) => x.notfall && x.gastDa) ?? t.faelle.find((x) => x.notfall);
    document.getElementById(`lt-${t.id}`).value = ENTWARNUNG[f.notfall](f.gast.split(' ')[0]);
  },
  loesen: (f) => { const id = f.dataset.id; return sende(`/api/ticket/${id}/loesen`, { person: ich, art: document.getElementById(`le-${id}`).checked ? 'einsatz' : 'anleitung', schritte: zeilen(`ls-${id}`), gastText: wert(`lt-${id}`) }); },
  vorlage: (b) => {
    const id = b.dataset.id, t = s.tickets.find((x) => x.id === id), v = VORLAGEN.find((x) => x.wenn(t.merkmale));
    document.getElementById(`l${v.art === 'einsatz' ? 'e' : 'a'}-${id}`).checked = true;
    document.getElementById(`ls-${id}`).value = v.schritte.join('\n');
    document.getElementById(`lt-${id}`).value = v.text(t.faelle[0]?.gast.split(' ')[0] ?? '');
  },
  // Ein Treffer aus dem Handbuch wird zur ersten Fassung der Schritte. Der Mensch kürzt und bestätigt, erst dann lernt der Agent daraus.
  treffer: (b) => {
    const feld = document.getElementById(`ls-${b.dataset.id}`), x = handbuch[b.dataset.id]?.treffer[b.dataset.nr];
    if (feld && x) feld.value = [feld.value.trim(), x.auszug.trim()].filter(Boolean).join('\n');
    feld?.focus();
  },
  handbuch: async (b) => { handbuch[b.dataset.id] = await hole(`/api/handbuch?ticket=${b.dataset.id}`); male(); },
  team: (b) => sende(`/api/ticket/${b.dataset.id}/team`, { person: ich, team: wert(`tw-${b.dataset.id}`) }),
  verwerfen: (b) => sende(`/api/ticket/${b.dataset.id}/verwerfen`, { person: ich, grund: wert(`tv-${b.dataset.id}`) }),
  regelFuerFall: (b) => sende(`/api/ticket/${b.dataset.id}/freigeben`, { person: ich, regelId: b.dataset.regel }),
  bestaetigen: (b) => sende(`/api/vorschlag/${b.dataset.id}/bestaetigen`, { person: ich, entscheidung: b.dataset.wie }),
  ablehnen: (b) => sende(`/api/vorschlag/${b.dataset.id}/ablehnen`, { person: ich }),
  aendern: (f) => {
    const id = f.dataset.id, e = s.vorschlaege.find((v) => v.id === id).entwurf, marke = wert(`vm-${id}`);
    auf.delete('aendern-' + id);
    return sende(`/api/vorschlag/${id}/aendern`, { entwurf: {
      ...e,
      umfang: e.umfang,
      ausloeser: { klasse: e.ausloeser.klasse, geraet: wert(`vg-${id}`) || undefined, fehlercode: wert(`vc-${id}`) || undefined, symptome: s.vokabular.symptome.map((x) => x.key).filter((k) => document.getElementById(`vs-${id}-${k}`)?.checked) },
      bedingungen: [...e.bedingungen.filter((b) => b.feld !== 'marke'), ...(marke ? [{ feld: 'marke', wert: marke }] : [])],
      schritte: [...e.schritte.filter((x) => x.art === 'schalten'), ...zeilen(`vsch-${id}`).map((text) => ({ art: 'anleitung', text })), ...e.schritte.filter((x) => x.art === 'ticket')],
      team: wert(`vt-${id}`),
      gastText: wert(`vtx-${id}`),
    } });
  },
  regelFrei: (b) => sende(`/api/regel/${b.dataset.id}/freigeben`, { person: ich }),
  regelStill: (b) => sende(`/api/regel/${b.dataset.id}/stilllegen`, { person: ich }),
  ueberstimmen: (b) => sende(`/api/fall/${b.dataset.id}/ueberstimmen`, { person: ich, art: b.dataset.wie }),
  zeige: (b) => { auf.add(b.dataset.id); male(); document.querySelector(`[data-auf="${b.dataset.id}"]`)?.scrollIntoView({ block: 'center' }); },
  terminal: async () => { const a = await sende('/api/terminal', { person: ich, text: wert('tt') }); $('tt').value = ''; return a; },
  terminalBeispiel: (b) => { $('tt').value = b.dataset.text; $('tt').focus(); },
  gUebernehmen: (b) => { auf.add('g-' + b.dataset.id); return sende(`/api/gespraech/${encodeURIComponent(b.dataset.id)}/uebernehmen`, { person: ich }); },
  gZurueck: (b) => sende(`/api/gespraech/${encodeURIComponent(b.dataset.id)}/zurueckgeben`, { person: ich }),
  gSchreiben: async (f) => { const id = f.dataset.id, a = await sende(`/api/gespraech/${encodeURIComponent(id)}/schreiben`, { person: ich, text: wert(`ga-${id}`) }); document.getElementById(`ga-${id}`).value = ''; return a; },
  gEinsetzen: (b) => {
    const v = s.gespraeche.find((g) => g.buchungId === b.dataset.id)?.mithoeren?.vorschlaege[b.dataset.nr], feld = document.getElementById(`ga-${b.dataset.id}`);
    if (!v || !feld) return;
    feld.value = [v.text, ...v.schritte.map((x, i) => `${i + 1}. ${x}`)].join('\n');
    feld.focus();
  },
  checkout: (b) => sende('/api/ereignis/checkout', { buchungId: b.dataset.id }),
  reinigung: (b) => sende('/api/ereignis/reinigung', { wohnungId: b.dataset.id }),
};

// Ein Klick, eine Anfrage: Der Knopf bleibt gesperrt, bis der Server geantwortet hat.
async function tu(el) {
  const knopf = el.tagName === 'FORM' ? el.querySelector('button:not([type="button"])') : el;
  if (knopf.disabled || ruhig()) return;
  ruhe();
  if (knopf.dataset.sicher && knopf.textContent !== knopf.dataset.sicher) { // Stilllegen ist endgültig, also erst nachfragen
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
    knopf.disabled = false;
    ruhe();
  }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tu]');
  if (b) return tu(b);
  // In der Bühne bleibt die Team-Ansicht stehen: Die Bühne zeigt Playbook oder „Beide Seiten“ in ihrer dritten Spalte.
  const a = e.target.closest('a.pb');
  if (a && window.self !== window.top) {
    e.preventDefault();
    window.parent.postMessage({ zeige: a.dataset.seite ?? 'playbook', hash: new URL(a.href).hash }, location.origin);
  }
});
document.addEventListener('submit', (e) => { e.preventDefault(); if (e.target.dataset.tu) tu(e.target); });
document.addEventListener('toggle', (e) => {
  const k = e.target.dataset?.auf;
  if (!k) return;
  e.target.open ? auf.add(k) : auf.delete(k);
  sessionStorage.setItem('auf', JSON.stringify([...auf]));
}, true);

// Zurücksetzen braucht zwei Klicks, damit es auf der Bühne nicht aus Versehen passiert.
let scharf;
$('neu').addEventListener('click', async () => {
  if (ruhig()) return; // ein Doppelklick ist kein zweiter Klick
  ruhe();
  if (!scharf) {
    $('neu').textContent = 'Wirklich alles zurücksetzen?';
    scharf = setTimeout(() => { scharf = null; $('neu').textContent = 'Demo zurücksetzen'; }, 4000);
    return;
  }
  clearTimeout(scharf);
  scharf = null;
  $('neu').textContent = 'Demo zurücksetzen';
  try { await sende('/api/zuruecksetzen'); frisch.clear(); spur = null; await lade(); } catch (e) { melde(e.message); }
});
