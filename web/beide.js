// Ein Ticket von beiden Seiten: links der eine Satz und die drei Stufen des Gastes, rechts dasselbe Ticket beim Team.
import { beiAenderung, esc, hole, mit, setze, uhr, zeit } from '/gemeinsam.js';

const RANG = { kritisch: 0, dringend: 1, hoch: 2, normal: 3 };
const STATUS = { offen: 'offen', geloest: 'gelöst', hinfaellig: 'hinfällig' };
const zu = (t) => t.status === 'geloest' || t.status === 'hinfaellig';

const gast = (t) => (t.gastSichten.length
  ? t.gastSichten.map((g) => `<div class="sicht${g.erledigt ? ' zu' : ''}">
      <p class="wer">Handy von ${esc(g.gast)}, ${esc(g.wohnung)}</p>
      <h3>${esc(g.titel)}</h3>
      <p>${esc(g.stand)}</p>
      <ol class="stufen">${g.stufen.map((st, i) => `<li class="${i <= g.stufe ? 'da' : ''}">${esc(st.name)}${st.um ? ` <span class="zahl">${uhr(st.um)}</span>` : ''}</li>`).join('')}</ol>
    </div>`).join('')
  : '<p class="nichts">Der Gast sieht davon nichts.</p>');

function team(t) {
  const intern = t.verlauf.filter((e) => e.intern).length;
  const wartet = t.vorgaenger.filter((v) => !v.erledigt).map((v) => v.id).join(', ');
  const status = t.status === 'in_arbeit' ? `in Arbeit, ${esc(t.bearbeiter)}` : t.status === 'blockiert' ? `wartet auf ${esc(wartet)}` : STATUS[t.status];
  return `<h3><span class="mono">${esc(t.id)}</span> ${esc(t.titel)}</h3>
    <p class="stand"><span>${esc(t.teamName)}</span><span class="${zu(t) ? '' : t.dringlichkeit}">${esc(t.dringlichkeit)}</span><b>${status}</b></p>
    <ul class="verlauf">${t.verlauf.map((e) => `<li${e.intern ? ' class="intern"' : ''}><span class="zahl">${uhr(e.um)}</span><span><b>${esc(e.wer)}</b> ${esc(e.text)}</span><span class="mono">${e.intern ? 'intern' : ''}</span></li>`).join('')}</ul>
    <p class="zaehler">${t.verlauf.length} ${t.verlauf.length === 1 ? 'Eintrag' : 'Einträge'} im Verlauf, ${intern} davon nur intern. Der Gast sieht keinen davon, nur den Satz links.</p>`;
}

function male(s) {
  const offen = s.tickets.filter((t) => !zu(t)).sort((a, b) => RANG[a.dringlichkeit] - RANG[b.dringlichkeit] || b.erstelltUm.localeCompare(a.erstelltUm));
  const fertig = s.tickets.filter(zu).sort((a, b) => (b.geloestUm ?? b.erstelltUm).localeCompare(a.geloestUm ?? a.erstelltUm)).slice(0, 5);
  setze(document.getElementById('liste'), offen.length + fertig.length
    ? [...offen, ...fertig].map((t) => `<article class="paar${zu(t) ? ' zu' : ''}${t.dringlichkeit === 'kritisch' && !zu(t) ? ' kritisch' : ''}">
        <div class="seite" data-seite="Das sieht der Gast"><p class="zeit zahl">${zeit(t.erstelltUm)}</p>${gast(t)}</div>
        <div class="seite" data-seite="Das sieht das Team">${team(t)}</div>
      </article>`).join('')
    : '<p class="nichts">Gerade gibt es kein Ticket. Sobald ein Gast etwas meldet, das der Agent nicht allein löst, steht es hier.</p>');
}

document.getElementById('heim').href = mit('/');
beiAenderung(async () => male(await hole('/api/stand')));
