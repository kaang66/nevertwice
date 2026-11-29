// Bereich Grundriss: der Plan der Wohnung aus dem Handy-Scan, darauf rot umkreist, wo gerade etwas ist.
// Pläne liegen fest als web/grundriss-<wohnungId>.svg. Adresse: #grundriss/<wohnungId>[/<ticketId>].
// zeige() kommt alle paar Sekunden: Plan, Punkte und Ringe bleiben stehen, nur was sich ändert, wird angefasst.
import DOMPurify from '/purify.js';
import { esc, setze } from '/gemeinsam.js';
import { T, sprache } from '/team-sprache.js';

export const PLAENE = ['lindenhof-loft-31', 'lindenhof-studio-11', 'lindenhof-balcony-21', 'kanalblick-loft', 'hofgarten-penthouse'];
const NS = 'http://www.w3.org/2000/svg';
const offen = (t) => !['geloest', 'hinfaellig'].includes(t.status);

const RAUM = () => ({ wohnen: T('Wohnen', 'Living'), kueche: T('Küche', 'Kitchen'), kochnische: T('Kochnische', 'Kitchenette'), bad: T('Bad', 'Bath'), bad2: T('Gästebad', 'Guest bath'), schlafen: T('Schlafen', 'Bedroom'), schlafen2: T('Schlafen 2', 'Bedroom 2'), flur: T('Flur', 'Hall'), balkon: T('Balkon', 'Balcony'), terrasse: T('Terrasse', 'Terrace'), abstell: T('HWR', 'Utility') });
// Kürzel auf dem Plan, ganzer Name in der Karte.
const GERAET = () => ({
  rauchmelder: [T('RM', 'SA'), T('Rauchmelder', 'Smoke alarm')], heizung: [T('HZ', 'RAD'), T('Heizung', 'Radiator')], therme: [T('TH', 'BLR'), T('Therme', 'Boiler')],
  haupthahn: [T('HH', 'MV'), T('Haupthahn', 'Main valve')], router: [T('WLAN', 'WIFI'), T('Router', 'Router')], waschbecken: [T('SP', 'SNK'), T('Spüle', 'Sink')], dusche: [T('DU', 'SHW'), T('Dusche', 'Shower')],
  kaffeemaschine: [T('KM', 'COF'), T('Kaffeemaschine', 'Coffee machine')], waschmaschine: [T('WM', 'WSH'), T('Waschmaschine', 'Washer')], trockner: [T('TR', 'DRY'), T('Trockner', 'Dryer')],
  spuelmaschine: [T('GS', 'DW'), T('Spülmaschine', 'Dishwasher')], klimaanlage: [T('KL', 'AC'), T('Klimaanlage', 'Air conditioning')],
});
const NOTFALL = () => ({ feuer: T('Feuer', 'Fire'), wasser: T('Wasser', 'Water'), gas: 'Gas', strom: T('Strom', 'Power') });
const TEAM = () => ({ technik: T('Technik', 'Maintenance'), reinigung: T('Reinigung', 'Cleaning'), gaesteservice: T('Gästeservice', 'Guest service'), vor_ort: T('Team vor Ort', 'On-site team'), notdienst: T('Notdienst', 'Emergency service') });
// Ohne Gerät: Raum aus dem Falltext. shortcut: feste Wortliste, reicht für die Demo-Fälle; besser wäre ein Raum-Merkmal aus src/kern.
const WOERTER = [
  ['bad', /(bad|dusche|wc|toilett|klo|handt|bath|shower|towel)/i], ['kueche', /(küche|kueche|spüle|herd|ofen|kitchen|sink|stove|oven)/i],
  ['schlafen', /(schlafzimmer|bett|bedroom|\bbed\b)/i], ['balkon', /(balkon|balcony)/i], ['terrasse', /(terrasse|terrace)/i],
  ['flur', /(flur|eingang|wohnungstür|hallway|entrance)/i], ['wohnen', /(wohnzimmer|sofa|couch|fernseh|living|\btv\b)/i],
];

const svgText = new Map(); // wohnungId -> Promise<string>
const gezeigt = new Set(); // Ringe, die schon einmal aufgezogen sind
let c = null, el0 = null;

const ladePlan = (id) => {
  if (!svgText.has(id)) svgText.set(id, (PLAENE.includes(id) ? fetch(`/grundriss-${encodeURIComponent(id)}.svg`) : Promise.reject(new Error('kein Plan'))).then((r) => { if (!r.ok) throw new Error(r.status); return r.text(); }).catch((e) => { svgText.delete(id); throw e; }));
  return svgText.get(id);
};

const geraetVon = (t) => t.merkmale?.geraet ?? t.faelle.find((f) => f.merkmale?.geraet)?.merkmale.geraet;
const punkte = (poly) => poly.getAttribute('points').trim().split(/\s+/).map((p) => p.split(',').map(Number));
function innen([x, y], ps) {
  let drin = false;
  for (let i = 0, j = ps.length - 1; i < ps.length; j = i++) {
    const [xi, yi] = ps[i], [xj, yj] = ps[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) drin = !drin;
  }
  return drin;
}
const raumBei = (svg, x, y) => [...svg.querySelectorAll('[data-raum]')].find((g) => innen([x, y], punkte(g.querySelector('.boden'))));
const raumName = (g) => g && RAUM()[g.querySelector('[data-label]')?.dataset.label ?? g.dataset.raum];

// Wo der Ring hinkommt: aufs Gerät, sonst in die Mitte des Raums.
function ort(t, svg) {
  const g = geraetVon(t);
  const a = g && svg.querySelector(`[data-geraet="${g}"]`);
  if (a) {
    const x = +a.getAttribute('cx'), y = +a.getAttribute('cy');
    return { x, y, r: 36, geraet: g, raum: raumBei(svg, x, y) };
  }
  const text = t.faelle.map((f) => f.text).join(' ');
  const k = WOERTER.find(([k, re]) => re.test(text) && svg.querySelector(`[data-raum="${k}"]`))?.[0] ?? (svg.querySelector('[data-raum="wohnen"]') ? 'wohnen' : svg.querySelector('[data-raum]').dataset.raum);
  const raum = svg.querySelector(`[data-raum="${k}"]`);
  const ps = punkte(raum.querySelector('.boden'));
  const xs = ps.map((p) => p[0]), ys = ps.map((p) => p[1]);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2, r: 44, raum };
}

function wohnungFuer(s, rest) {
  if (PLAENE.includes(rest[0])) return rest[0];
  const hier = s.tickets.filter((t) => offen(t) && PLAENE.includes(t.umfang.wohnungIds[0]));
  const neu = (xs) => [...xs].sort((a, b) => b.erstelltUm.localeCompare(a.erstelltUm))[0];
  return (neu(hier.filter((t) => t.art === 'notfall')) ?? neu(hier))?.umfang.wohnungIds[0] ?? 'lindenhof-loft-31';
}

const neu = (tag, attr = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attr)) e.setAttribute(k, v); return e; };

// Einmal je eingesetztem Plan: kleine Punkte mit Kürzel auf jedes Gerät, darüber die Ebene für Ringe.
function richteEin(svg) {
  const lage = neu('g', { class: 'gr-punkte' });
  for (const a of svg.querySelectorAll('[data-geraet]')) {
    const x = +a.getAttribute('cx'), y = +a.getAttribute('cy');
    const g = neu('g', { 'data-art': a.dataset.geraet });
    g.append(neu('circle', { cx: x, cy: y, r: 3.2 }), Object.assign(neu('text', { x: x + 6, y: y - 5 }), { textContent: '' }), neu('title'));
    lage.append(g);
  }
  svg.append(lage, neu('g', { class: 'gr-ringe' }));
}

function beschrifte(svg) {
  const R = RAUM(), G = GERAET();
  for (const t of svg.querySelectorAll('text[data-label]')) { const n = R[t.dataset.label]?.toUpperCase(); if (n && t.textContent !== n) t.textContent = n; }
  for (const g of svg.querySelectorAll('.gr-punkte [data-art]')) {
    const [k, n] = G[g.dataset.art] ?? [g.dataset.art.slice(0, 3).toUpperCase(), g.dataset.art];
    if (g.querySelector('text').textContent !== k) { g.querySelector('text').textContent = k; g.querySelector('title').textContent = n; }
  }
}

function kopfzeile(t, s) {
  if (t.art !== 'notfall') return TEAM()[t.team] ?? t.teamName;
  const nf = t.faelle.find((f) => f.notfall)?.notfall;
  return `${T('Notfall', 'Emergency')} ${NOTFALL()[nf] ?? s.alarme.find((a) => a.ticketId === t.id)?.name ?? ''}`.trim();
}

// Ringe abgleichen: neue ziehen einmal auf, gelöste blenden kurz aus, bestehende bleiben stehen.
function ringe(svg, tickets, auf) {
  const ebene = svg.querySelector('.gr-ringe');
  const da = new Map([...ebene.querySelectorAll('.gr-mark:not(.weg)')].map((m) => [m.dataset.t, m]));
  const belegt = new Map();
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const t of tickets) {
    const o = ort(t, svg);
    const schluessel = `${Math.round(o.x)},${Math.round(o.y)}`;
    const n = belegt.get(schluessel) ?? 0; belegt.set(schluessel, n + 1);
    const r = o.r + n * 7; // zwei Tickets am selben Gerät: zweiter Ring etwas größer
    let m = da.get(t.id);
    da.delete(t.id);
    if (!m || m.dataset.pos !== `${schluessel},${r}`) {
      m?.remove();
      m = neu('g', { class: 'gr-mark', 'data-t': t.id, 'data-pos': `${schluessel},${r}`, tabindex: '0', role: 'button' });
      m.append(
        neu('circle', { class: 'gr-flaeche', cx: o.x, cy: o.y, r: r + 4 }),
        neu('circle', { class: 'gr-fokus', cx: o.x, cy: o.y, r: r + 6 }),
        neu('circle', { class: 'gr-ring', cx: o.x, cy: o.y, r, pathLength: 100, transform: `rotate(-90 ${o.x} ${o.y})` }),
        Object.assign(neu('text', { class: 'gr-tid', x: o.x + r * 0.72 + 3, y: o.y - r * 0.72 - 3 }), { textContent: t.id }),
      );
      if (!gezeigt.has(t.id) && !still) m.classList.add('zieh');
      gezeigt.add(t.id);
      ebene.append(m);
    }
    m.classList.toggle('nf', t.art === 'notfall');
    m.classList.toggle('auf', t.id === auf);
    m.setAttribute('aria-expanded', String(t.id === auf));
    m.setAttribute('aria-label', `${t.id} ${kopfzeile(t, c.stand)}`);
  }
  for (const m of da.values()) { m.classList.add('weg'); setTimeout(() => m.remove(), still ? 0 : 450); }
}

function zitat(t, s) {
  const f = t.faelle.find((x) => x.notfall) ?? t.faelle[0];
  if (!f) return '';
  const en = sprache() === 'en' && s.gespraeche.find((g) => g.buchungId === f.buchungId)?.nachrichten.find((n) => n.von === 'gast' && n.text === f.text)?.englisch;
  const x = en || f.text;
  const k = x.length > 90 ? x.slice(0, 88).trimEnd() + '…' : x;
  return T(`„${esc(k)}“`, `“${esc(k)}”`);
}

function wo(t, svg) {
  const o = ort(t, svg);
  return [raumName(o.raum), o.geraet && (GERAET()[o.geraet]?.[1] ?? o.geraet)].filter(Boolean).map(esc).join(' · ');
}

function karte(t, s, svg) {
  const id = esc(t.id), nf = t.art === 'notfall';
  const wer = t.status === 'in_arbeit' && t.bearbeiter ? `<p class="gr-wer">${esc(t.bearbeiter)} ${T('ist dran', 'is on it')}</p>` : `<p class="gr-wer blass">${T('Noch niemand', 'Nobody yet')}</p>`;
  return `<p class="eyebrow${nf ? ' gr-nf' : ''}">${esc(kopfzeile(t, s))} <span class="mono">${id}</span></p>
    <p class="gr-was">${zitat(t, s)}</p>
    <p class="gr-wo">${wo(t, svg)}</p>
    ${wer}
    <p class="gr-tu">${t.status === 'offen' ? `<button class="lime" data-ueb="${id}">${T('Jemanden rufen', 'Call someone')}</button>` : ''}<a class="knopf" href="${c.link(`gasthilfe/ticket/${t.id}`)}">${T('Ticket öffnen', 'Open ticket')}</a></p>`;
}

function lege(blatt, kartenEl, svg, tid) {
  const m = svg.querySelector(`.gr-mark[data-t="${CSS.escape(tid)}"] .gr-ring`);
  if (!m) return;
  const b = blatt.getBoundingClientRect(), p = m.getBoundingClientRect();
  const w = kartenEl.offsetWidth, h = kartenEl.offsetHeight;
  let x = p.right - b.left + 36; // rechts neben Ring und Ticketnummer
  if (x + w > b.width - 8) x = p.left - b.left - 12 - w;
  const y = Math.max(8, Math.min(p.top - b.top - 6, b.height - h - 8));
  kartenEl.style.left = `${Math.max(8, x)}px`;
  kartenEl.style.top = `${y}px`;
}

function geruest(el) {
  el.innerHTML = '<nav class="gr-wahl"></nav><div class="gr-blatt"><div class="gr-plan"></div><div class="gr-karte" hidden></div></div><aside class="gr-offen"></aside>';
  const zu = () => { const [w, t] = c.rest; if (t) c.gehe(`grundriss/${w}`); };
  const oeffne = (tid) => c.gehe(`grundriss/${el.querySelector('.gr-plan')._wid}/${tid}`);
  el.addEventListener('click', (e) => {
    const u = e.target.closest('[data-ueb]');
    if (u) return void c.tu(`/api/ticket/${encodeURIComponent(u.dataset.ueb)}/uebernehmen`);
    const m = e.target.closest('.gr-mark, [data-t]');
    if (m) return void (m.dataset.t === c.rest[1] ? zu() : oeffne(m.dataset.t));
    if (!e.target.closest('.gr-karte, a')) zu();
  });
  el.addEventListener('keydown', (e) => {
    const m = e.target.closest?.('.gr-mark');
    if (m && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); oeffne(m.dataset.t); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !el.hidden && c.rest[1]) zu(); });
  addEventListener('resize', () => { if (!el.hidden) zeige(el, c); });
}

export function zeige(el, ctx) {
  c = ctx;
  if (el0 !== el) { geruest(el); el0 = el; }
  const s = ctx.stand;
  const wid = wohnungFuer(s, ctx.rest);
  const auf = ctx.rest[0] === wid ? ctx.rest[1] : undefined;
  const alle = s.tickets.filter(offen);
  const von = (id) => alle.filter((t) => t.umfang.wohnungIds.includes(id));
  const hier = von(wid).sort((a, b) => (b.art === 'notfall') - (a.art === 'notfall') || a.erstelltUm.localeCompare(b.erstelltUm));
  const name = (id) => s.wohnungen.find((w) => w.id === id)?.name ?? id;

  setze(el.querySelector('.gr-wahl'), `<p class="eyebrow">${T('Wohnungen', 'Apartments')}</p>` + PLAENE.map((id) => {
    const n = von(id), nf = n.some((t) => t.art === 'notfall');
    return `<a href="${ctx.link(`grundriss/${id}`)}"${id === wid ? ' aria-current="page"' : ''}><span>${esc(name(id))}</span><span class="gr-zahl${nf ? ' gr-nf' : ''}">${n.length || ''}</span></a>`;
  }).join(''));

  const plan = el.querySelector('.gr-plan');
  if (plan._wid !== wid) {
    plan._wid = wid;
    plan.innerHTML = '';
    ladePlan(wid).then((text) => {
      if (plan._wid !== wid || plan.firstChild) return;
      plan.innerHTML = DOMPurify.sanitize(text);
      richteEin(plan.querySelector('svg'));
      zeige(el, c);
    }).catch(() => { if (plan._wid === wid) plan.innerHTML = `<p class="blass">${T('Plan fehlt', 'No plan')}</p>`; });
  }
  const svg = plan.querySelector('svg');
  const kartenEl = el.querySelector('.gr-karte');
  if (!svg) { kartenEl.hidden = true; setze(el.querySelector('.gr-offen'), ''); return; }

  beschrifte(svg);
  ringe(svg, hier, auf);
  setze(el.querySelector('.gr-offen'), `<p class="eyebrow">${T('Offen', 'Open')}</p>` + (hier.length
    ? hier.map((t) => `<button class="gr-zeile${t.art === 'notfall' ? ' gr-nf' : ''}" data-t="${esc(t.id)}"${t.id === auf ? ' aria-current="true"' : ''}><span class="mono">${esc(t.id)}</span><span>${esc(kopfzeile(t, s))}</span><span class="blass">${wo(t, svg)}</span></button>`).join('')
    : `<p class="blass">${T('Nichts offen', 'Nothing open')}</p>`));

  const t = auf && hier.find((x) => x.id === auf);
  kartenEl.hidden = !t;
  kartenEl.classList.toggle('gr-nf', !!t && t.art === 'notfall');
  if (t) { setze(kartenEl, karte(t, s, svg)); lege(el.querySelector('.gr-blatt'), kartenEl, svg, t.id); }
}
