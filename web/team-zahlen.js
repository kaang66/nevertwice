// Bereich Zahlen: wie vielen Gästen geholfen wurde und wie gut der Assistent wird. Nur Anzeige, keine Aktionen.
// Alles wird aus stand und playbook gerechnet. Die Namen folgen src/kern/kennzahl.ts und src/kern/auswertung.ts.
import { esc, setze, tag, zeit } from '/gemeinsam.js';
import { T } from '/team-sprache.js';

const fall = () => ({ wartet_auf_angabe: T('Assistent fragt nach', 'Assistant is asking'), wartet_auf_rueckmeldung: T('wartet auf den Gast', 'waiting for the guest'), beim_team: T('beim Team', 'with the team') });
const dauer = (min) => (min == null ? '–' : min < 90 ? `${min} min` : min < 2880 ? `${Math.round(min / 60)} ${T('Std.', 'h')}` : `${Math.round(min / 1440)} ${T('Tage', 'days')}`);
const mittel = (xs) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length / 60000) : null);
const erledigt = (t) => t.status === 'geloest' || t.status === 'hinfaellig';
const prozent = (a, b) => (b ? Math.round((100 * a) / b) : 0);
// Eine Zahl in Tabellen: 0 immer blass, sonst normal oder (gelernt) in Limette. Überall gleich.
const zahl = (n, gelernt) => (!n ? '<span class="blass">0</span>' : gelernt ? `<span class="z-gelernt">${n}</span>` : `${n}`);

// ---------- Kopf: die wichtigsten Zahlen, verschieden gewichtet ----------

function kopf(c, d) {
  const { stand: s, link } = c, k = s.kennzahl, davor = k.verlauf.at(-2)?.anteil;
  const offen = s.tickets.filter((t) => !erledigt(t));
  const notfall = offen.filter((t) => t.dringlichkeit === 'kritisch').length, dringend = offen.filter((t) => t.dringlichkeit === 'dringend').length;
  const eilig = [notfall && `${notfall} ${notfall === 1 ? T('Notfall', 'emergency') : T('Notfälle', 'emergencies')}`, dringend && `${dringend} ${T('dringend', 'urgent')}`].filter(Boolean).join(', ');
  const warten = s.vorschlaege.filter((v) => v.status === 'offen').length;
  const aktiv = c.playbook.regeln.filter((r) => r.status === 'aktiv').length; // gleiche Menge wie das Gedächtnis, k.gelernt ist die Teilmenge daraus
  const allein = c.playbook.regeln.filter((r) => r.status === 'aktiv' && r.vertrauen >= 0.7).length; // 70 % wie ALLEIN im Gedächtnis (src/kern/abgleich.ts)
  const pruef = c.playbook.regeln.filter((r) => r.status === 'in_pruefung').length;
  const seit = d.alle[0]?.um;
  return `<div class="z-kopf">
    <div class="z-haupt">
      <p class="eyebrow">${T('Gästen geholfen', 'Guests helped')}</p>
      <p class="z-gross">${k.faelle}</p>
      <p class="z-woher">${[seit && `${T('seit', 'since')} ${tag(seit)}`, `${d.offen} ${T('offen', 'open')}`].filter(Boolean).join(' · ')}</p>
    </div>
    <div class="z-haupt">
      <p class="eyebrow">${T('Ohne Menschen', 'Without a person')}</p>
      <p class="z-gross">${k.ohneMensch} <span class="z-von">${T('von', 'of')} ${k.faelle}</span> <span class="z-anteil">${k.anteil} %</span></p>
      ${davor != null && davor !== k.anteil ? `<p class="z-woher">${T('vorher', 'before')} ${davor} %</p>` : ''}
    </div>
    <dl class="z-neben">
      <div><dt class="eyebrow">${T('Offene Tickets', 'Open tickets')}</dt><dd><a href="${link('gasthilfe')}">${offen.length}</a></dd><p class="z-woher">${eilig ? `<span class="z-dazu">${eilig}</span>` : ''}</p></div>
      <div><dt class="eyebrow">${T('Aktive Regeln', 'Active rules')}</dt><dd><a href="${link('gedaechtnis/uebersicht')}">${aktiv}</a></dd><p class="z-woher">${[`${aktiv - k.gelernt} ${T('Start', 'starter')}`, k.gelernt ? `<span class="z-gelernt">${k.gelernt} ${T('gelernt', 'learned')}</span>` : `0 ${T('gelernt', 'learned')}`, `${allein} ${T('allein', 'alone')}`, warten && `<span class="z-dazu">${warten} ${T('zu bestätigen', 'to confirm')}</span>`, pruef && `<span class="z-dazu">${pruef} ${T('in Prüfung', 'under review')}</span>`].filter(Boolean).join(' · ')}</p></div>
      <div><dt class="eyebrow">${T('Ø bis gelöst', 'Avg. to solve')}</dt><dd>${dauer(d.dauer.alle)}</dd><p class="z-woher">${d.dauer.ohne != null && d.dauer.mit != null ? `${T('ohne Mensch', 'no person')} ${dauer(d.dauer.ohne)} · ${T('mit Mensch', 'with a person')} ${dauer(d.dauer.mit)}` : ''}</p></div>
    </dl>
  </div>`;
}

// ---------- Verlauf: Anteil ohne Menschen, Fall für Fall, als Stufenlinie ----------

function verlauf(c) {
  const { stand: s, link } = c, v = s.kennzahl.verlauf;
  const kopfzeile = `<h2 class="eyebrow">${T('Ohne Menschen, je Fall', 'Without a person, per case')}</h2>`;
  if (v.length < 2) return `${kopfzeile}<p class="z-leer">${T('Ab zwei Fällen.', 'From two cases.')}</p>`;
  const B = 760, H = 230, L = 44, R = 56, O = 14, U = 48; // Ränder: links Achse, rechts Endwert, unten Fall-IDs und Tage
  const breit = B - L - R, hoch = H - O - U, n = v.length;
  const x = (i) => L + Math.round(((i + 0.5) / n) * breit), y = (a) => O + Math.round(hoch - (a / 100) * hoch);
  const linie = v.map((p, i) => (i ? `H${x(i)}V${y(p.anteil)}` : `M${x(0)},${y(p.anteil)}`)).join('') + `H${L + breit}`;
  const jede = Math.ceil(n / 16); // höchstens 16 Beschriftungen, sonst wird es unlesbar
  const raster = [0, 25, 50, 75, 100].map((a) => `<path class="z-raster${a === 0 ? ' z-null' : ''}" d="M${L},${y(a)}H${L + breit}"/><text class="z-achse" x="${L - 8}" y="${y(a) + 4}" text-anchor="end">${a} %</text>`).join('');
  const punkte = v.map((p, i) => {
    const neuerTag = !i || tag(v[i - 1].um) !== tag(p.um);
    const beschriften = i % jede === 0 || i === n - 1;
    return `<a href="${link(`gedaechtnis/fall/${p.fallId}`)}"><title>${esc(p.fallId)}, ${zeit(p.um)}: ${p.ohneMensch ? T('ohne Menschen', 'without a person') : T('mit Mensch', 'with a person')}, ${T('danach', 'then')} ${p.anteil} %</title>
      <rect class="z-treffer" x="${x(i) - breit / n / 2}" y="${O}" width="${breit / n}" height="${hoch + 34}"/>
      ${p.ohneMensch ? `<rect class="z-ohne" x="${x(i) - 5}" y="${y(p.anteil) - 5}" width="10" height="10"/>` : `<rect class="z-mit" x="${x(i) - 3}" y="${y(p.anteil) - 3}" width="6" height="6"/>`}
      ${beschriften ? `<text class="z-id" x="${x(i)}" y="${H - U + 18}" text-anchor="middle">${esc(p.fallId)}</text>` : ''}
    </a>${neuerTag ? `<text class="z-tag" x="${x(i)}" y="${H - U + 36}" text-anchor="middle">${tag(p.um)}</text>` : ''}`;
  }).join('');
  const ende = v.at(-1).anteil;
  return `${kopfzeile}
    <svg class="z-linie" viewBox="0 0 ${B} ${H}" role="img" aria-label="${T('Anteil ohne Menschen nach jedem abgeschlossenen Fall', 'Share without a person after each closed case')}: ${esc(v.map((p) => `${p.fallId} ${p.anteil} %`).join(', '))}">
      ${raster}<path class="z-stufe" d="${linie}"/>${punkte}
      <text class="z-ende" x="${L + breit + 8}" y="${y(ende) + 5}">${ende} %</text>
    </svg>
    <p class="z-woher z-legende"><span><span class="z-kaestchen"></span> ${T('ohne Mensch', 'no person')}</span><span><span class="z-kaestchen z-klein-k"></span> ${T('mit Mensch, Notfall', 'with a person, emergency')}</span></p>`;
}

// ---------- Letzte Fälle als Tabelle ----------

function ausgang(f, c) {
  const { link } = c;
  const regel = (id) => `<a class="mono" href="${link(id.startsWith('N-') ? `gedaechtnis/notfall/${id}` : `gedaechtnis/regel/${id}`)}">${esc(id)}</a>`;
  const ticket = f.ticketId ? ` <a class="mono" href="${link(`gasthilfe/ticket/${f.ticketId}`)}">${esc(f.ticketId)}</a>` : '';
  if (f.status !== 'geschlossen') return `<span class="z-offen">${fall()[f.status] ?? T('offen', 'open')}</span>${ticket}`;
  if (f.ergebnis === 'ohne_mensch') return `<span class="z-gelernt">${T('ohne Menschen', 'without a person')}</span> ${T('mit', 'via')} ${f.regeln.map(regel).join(', ')}`;
  if (f.ergebnis === 'mit_mensch') return `${T('mit Mensch', 'with a person')}${ticket}`;
  if (f.ergebnis === 'notfall') return `${T('Notfall', 'emergency')}${ticket}`;
  return `${T('beendet', 'ended')}${ticket}`;
}

function faelle(c, d) {
  const { link } = c, liste = [...d.alle].reverse();
  const kopfzeile = `<h2 class="eyebrow">${T('Alle Fälle', 'All cases')} <span class="z-zahl">${liste.length}</span></h2>`;
  if (!liste.length) return `${kopfzeile}<p class="z-leer">${T('Noch keine.', 'None yet.')}</p>`;
  return `${kopfzeile}
    <table class="z-tabelle z-faelle"><colgroup><col class="z-c-zeit"><col class="z-c-fall"><col><col class="z-c-gast"><col class="z-c-wohnung"><col class="z-c-ausgang"></colgroup><thead><tr><th scope="col">${T('Zeit', 'Time')}</th><th scope="col">${T('Fall', 'Case')}</th><th scope="col">${T('Was', 'What')}</th><th scope="col">${T('Gast', 'Guest')}</th><th scope="col">${T('Wohnung', 'Apartment')}</th><th scope="col">${T('Ausgang', 'Outcome')}</th></tr></thead>
    <tbody>${liste.map((f) => {
      const b = d.buchung[f.id];
      return `<tr${f.status !== 'geschlossen' ? ' class="z-zeile-offen"' : ''}>
        <td class="z-zeit">${zeit(f.um)}</td>
        <td><a class="mono" href="${link(`gedaechtnis/fall/${f.id}`)}">${esc(f.id)}</a></td>
        <td>${esc(f.beschreibung)}</td>
        <td>${b && d.gespraech.has(b) ? `<a href="${link(`gasthilfe/gespraech/${b}`)}">${esc(f.gast)}</a>` : esc(f.gast)}</td>
        <td><a href="${link(`gasthilfe/wohnung/${f.wohnungId}`)}">${esc(d.wohnung[f.wohnungId]?.name ?? f.wohnungId)}</a></td>
        <td>${ausgang(f, c)}</td></tr>`;
    }).join('')}</tbody></table>`;
}

// ---------- Rechte Spalte: häufigste Probleme, Teams, Häuser ----------

function haeufig(c) {
  const a = c.stand.auswertung, m = c.stand.modus;
  const kopfzeile = `<h2 class="eyebrow">${T('Häufigste Probleme', 'Top issues')}</h2>`;
  const woher = `${T('Quelle', 'Source')}: ${a.quelle === 'clickhouse' ? 'ClickHouse' : m.demo ? T('lokal, Demo', 'local, demo') : m.clickhouse ? T('lokal, ClickHouse hängt nach', 'local, ClickHouse lagging') : T('lokal', 'local')}`;
  if (!a.zeilen.length) return `${kopfzeile}<p class="z-leer">${T('Noch keine.', 'None yet.')}</p>`;
  return `${kopfzeile}
    <table class="z-tabelle"><thead><tr><th scope="col">${T('Problem', 'Issue')}</th><th scope="col" class="z-r">${T('Fälle', 'Cases')}</th><th scope="col" class="z-r">${T('Wohn.', 'Apts.')}</th><th scope="col" class="z-r">${T('ohne Mensch', 'no person')}</th><th scope="col" class="z-r">${T('Ø bis gelöst', 'Avg. to solve')}</th></tr></thead>
    <tbody>${a.zeilen.map((z) => `<tr><th scope="row">${esc(z.problem)}</th><td class="z-r">${z.faelle}</td><td class="z-r">${z.wohnungen}</td><td class="z-r">${zahl(z.ohneMensch, true)}</td><td class="z-r">${dauer(z.dauerMin)}</td></tr>`).join('')}</tbody></table>
    <p class="z-woher">${woher}</p>`;
}

function teams(c) {
  const s = c.stand, kopfzeile = `<h2 class="eyebrow">${T('Tickets nach Team', 'Tickets by team')}</h2>`;
  if (!s.tickets.length) return `${kopfzeile}<p class="z-leer">${T('Noch keine.', 'None yet.')}</p>`;
  const zeilen = Object.entries(s.teams).map(([key, name]) => {
    const ts = s.tickets.filter((t) => t.team === key), geloest = ts.filter((t) => t.status === 'geloest' && t.geloestUm);
    return { name, offen: ts.filter((t) => !erledigt(t)).length, erledigt: ts.filter(erledigt).length, dauer: mittel(geloest.map((t) => Date.parse(t.geloestUm) - Date.parse(t.erstelltUm))) };
  });
  return `${kopfzeile}
    <table class="z-tabelle"><thead><tr><th scope="col">Team</th><th scope="col" class="z-r">${T('offen', 'open')}</th><th scope="col" class="z-r">${T('erledigt', 'done')}</th><th scope="col" class="z-r">${T('Ø bis gelöst', 'Avg. to solve')}</th></tr></thead>
    <tbody>${zeilen.map((z) => `<tr><th scope="row">${esc(z.name)}</th><td class="z-r">${zahl(z.offen)}</td><td class="z-r">${zahl(z.erledigt)}</td><td class="z-r">${dauer(z.dauer)}</td></tr>`).join('')}</tbody>
    <tfoot><tr><th scope="row">${T('Zusammen', 'Total')}</th><td class="z-r">${zahl(zeilen.reduce((a, z) => a + z.offen, 0))}</td><td class="z-r">${zahl(zeilen.reduce((a, z) => a + z.erledigt, 0))}</td><td></td></tr></tfoot></table>`;
}

function haeuser(c, d) {
  const { link } = c, kopfzeile = `<h2 class="eyebrow">${T('Fälle nach Haus', 'Cases by building')}</h2>`;
  if (!d.alle.length) return `${kopfzeile}<p class="z-leer">${T('Noch keine.', 'None yet.')}</p>`;
  const gruppen = new Map();
  for (const f of d.alle) {
    const w = d.wohnung[f.wohnungId], haus = w?.haus ?? T('ohne Haus', 'no building');
    const g = gruppen.get(haus) ?? { haus, faelle: 0, ohne: 0, offen: 0, wohnungen: new Map() };
    const wz = g.wohnungen.get(f.wohnungId) ?? { id: f.wohnungId, name: w?.name ?? f.wohnungId, faelle: 0, ohne: 0, offen: 0 };
    for (const x of [g, wz]) { x.faelle++; if (f.ergebnis === 'ohne_mensch') x.ohne++; if (f.status !== 'geschlossen') x.offen++; }
    g.wohnungen.set(f.wohnungId, wz);
    gruppen.set(haus, g);
  }
  const reihe = (x) => `<td class="z-r">${x.faelle}</td><td class="z-r">${zahl(x.ohne, true)}</td><td class="z-r">${zahl(x.offen)}</td>`;
  return `${kopfzeile}
    <table class="z-tabelle z-haeuser"><thead><tr><th scope="col">${T('Haus, Wohnung', 'Building, apartment')}</th><th scope="col" class="z-r">${T('Fälle', 'Cases')}</th><th scope="col" class="z-r">${T('ohne Mensch', 'no person')}</th><th scope="col" class="z-r">${T('offen', 'open')}</th></tr></thead>
    ${[...gruppen.values()].sort((a, b) => b.faelle - a.faelle || a.haus.localeCompare(b.haus)).map((g) => `<tbody>
      <tr class="z-haus"><th scope="rowgroup">${esc(g.haus)}</th>${reihe(g)}</tr>
      ${[...g.wohnungen.values()].sort((a, b) => b.faelle - a.faelle || a.name.localeCompare(b.name)).map((w) => `<tr class="z-wohnung"><th scope="row"><a href="${link(`gasthilfe/wohnung/${w.id}`)}">${esc(w.name)}</a></th>${reihe(w)}</tr>`).join('')}
    </tbody>`).join('')}</table>`;
}

// ---------- Zeichnen ----------

// Was mehrere Teile brauchen, einmal rechnen. playbook.faelle hat alle Fälle, stand.faelle nur die letzten 14 (dort steht die Buchung).
function daten(c) {
  const alle = c.playbook.faelle, start = Object.fromEntries(alle.map((f) => [f.id, f.um]));
  const v = c.stand.kennzahl.verlauf.filter((p) => start[p.fallId]);
  const ms = (p) => Date.parse(p.um) - Date.parse(start[p.fallId]);
  return {
    alle,
    offen: alle.filter((f) => f.status !== 'geschlossen').length,
    wohnung: Object.fromEntries(c.playbook.wohnungen.map((w) => [w.id, w])),
    buchung: Object.fromEntries(c.stand.faelle.filter(Boolean).map((f) => [f.id, f.buchungId])),
    gespraech: new Set(c.stand.gespraeche.map((g) => g.buchungId)), // nur Buchungen mit Nachrichten haben ein Gespräch in der Gasthilfe
    dauer: { n: v.length, alle: mittel(v.map(ms)), ohne: mittel(v.filter((p) => p.ohneMensch).map(ms)), mit: mittel(v.filter((p) => !p.ohneMensch).map(ms)) },
  };
}

export function zeige(el, c) {
  if (!el.dataset.an) {
    el.innerHTML = '<div class="z-oben"></div><div class="z-spalten"><div class="z-links"><section class="z-teil" data-t="verlauf"></section><section class="z-teil" data-t="faelle"></section></div><div class="z-rechts"><section class="z-teil" data-t="haeufig"></section><section class="z-teil" data-t="teams"></section><section class="z-teil" data-t="haeuser"></section></div></div>';
    el.dataset.an = 1;
  }
  const d = daten(c);
  setze(el.querySelector('.z-oben'), kopf(c, d));
  const teile = { verlauf, faelle, haeufig, teams, haeuser };
  for (const t of el.querySelectorAll('[data-t]')) setze(t, teile[t.dataset.t](c, d));
}
