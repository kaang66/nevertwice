// Team-Ansicht, Rahmen: Kopfleiste, vier Bereiche, Notfall-Leiste. Jeder Bereich zeichnet sich selbst (team-hilfe.js, team-grundriss.js, team-gedaechtnis.js, team-zahlen.js).
// Adresse: #bereich/art/id, z. B. #gasthilfe/ticket/T-42 oder #gedaechtnis/regel/R-1. Jeder Bereich bekommt den Rest nach dem ersten Teil.
import { beiAenderung, esc, hole, melde, mit, ruhe, ruhig, sende, setze } from '/gemeinsam.js';
import { T, sprache, setzeSprache } from '/team-sprache.js';
import * as gasthilfe from '/team-hilfe.js';
import * as grundriss from '/team-grundriss.js';
import * as zahlen from '/team-zahlen.js';
import * as gedaechtnis from '/team-gedaechtnis.js';

const BEREICHE = { gasthilfe, grundriss, gedaechtnis, zahlen };
const $ = (id) => document.getElementById(id);
let stand = null, playbook = null;
let scharf = null; // Zurücksetzen wartet auf den zweiten Klick

const adresse = () => {
  const [b, ...rest] = decodeURIComponent(location.hash.slice(1)).split('/');
  return BEREICHE[b] ? { bereich: b, rest } : { bereich: 'gasthilfe', rest: [] };
};

// Wer klickt, steht beim Server in jedem Eintrag. Die Anmeldung baut Arbio selbst; bis dahin gilt die erste Person aus dem Team.
const ich = () => stand?.personen?.[0]?.name ?? 'Mara';

// Für die Bereiche: dorthin springen, eine Aktion an den Server schicken (Fehler stehen sichtbar unten), neu laden.
export const gehe = (pfad) => { if (location.hash.slice(1) !== pfad) location.hash = pfad; };
export const link = (pfad) => `#${pfad.split('/').map(encodeURIComponent).join('/')}`;
export async function tu(pfad, daten = {}) {
  if (ruhig()) return null;
  ruhe();
  try {
    const r = await sende(pfad, { person: ich(), ...daten });
    await laden();
    return r;
  } catch (e) {
    melde(e.message);
    return null;
  }
}


const NOTFALL = () => ({ feuer: T('Feuer', 'Fire'), wasser: T('Wasser', 'Water'), gas: 'Gas', strom: T('Strom', 'Power') });
const alarm = () => stand.alarme.map((a) => {
  const da = stand.tickets.find((x) => x.id === a.ticketId)?.status === 'in_arbeit';
  return `<p><i class="punkt" aria-hidden="true"></i><b>${T('Notfall', 'Emergency')} ${esc(NOTFALL()[a.art] ?? a.name)}</b><span>${esc(a.wohnung)}</span>
    <span class="tu">${da ? '' : `<button data-alarm="uebernehmen" data-id="${esc(a.ticketId)}">${T('Übernehmen', 'Take it')}</button>`}<a class="knopf" href="${link(`gasthilfe/ticket/${a.ticketId}`)}">${T('Ticket öffnen', 'Open ticket')}</a></span></p>`;
}).join('');

function zeichne() {
  if (!stand || !playbook) return;
  const { bereich, rest } = adresse();
  for (const b of Object.keys(BEREICHE)) {
    $(b).hidden = b !== bereich;
    document.querySelector(`#reiter a[data-b="${b}"]`).toggleAttribute('aria-current', b === bereich);
  }
  const offen = stand.tickets.filter((t) => !['geloest', 'hinfaellig'].includes(t.status)).length;
  $('z-gasthilfe').textContent = offen || '';
  $('z-grundriss').textContent = stand.alarme.length || '';
  const vorschlaege = stand.vorschlaege.filter((v) => v.status === 'offen').length;
  $('z-gedaechtnis').textContent = vorschlaege || '';
  setze($('alarm'), alarm());
  $('alarm').hidden = !stand.alarme.length;
  const namen = { gasthilfe: T('Gasthilfe', 'Guest help'), grundriss: T('Grundriss', 'Floor plan'), gedaechtnis: T('Gedächtnis', 'Memory'), zahlen: T('Zahlen', 'Numbers') };
  for (const b of Object.keys(BEREICHE)) document.querySelector(`#reiter a[data-b="${b}"] .name`).textContent = namen[b];
  $('sprache').textContent = sprache() === 'en' ? 'Deutsch' : 'English';
  if (!scharf) $('neu').textContent = T('Demo zurücksetzen', 'Reset demo');
  document.title = namen[bereich] + ' · Arbio Team';
  BEREICHE[bereich].zeige($(bereich), { stand, playbook, rest, ich: ich(), tu, gehe, link, laden });
}

const laden = beiAenderung(async () => {
  [stand, playbook] = await Promise.all([hole('/api/stand'), hole('/api/playbook')]);
  zeichne();
});

addEventListener('hashchange', zeichne);
$('alarm').addEventListener('click', (e) => {
  const k = e.target.closest('[data-alarm="uebernehmen"]');
  if (k) tu(`/api/ticket/${encodeURIComponent(k.dataset.id)}/uebernehmen`);
});
$('heim').href = mit('/');
$('sprache').addEventListener('click', () => { setzeSprache(sprache() === 'en' ? 'de' : 'en'); zeichne(); });
// Zurücksetzen braucht zwei Klicks, damit es auf der Bühne nicht aus Versehen passiert (wie auf der alten Seite).
$('neu').addEventListener('click', async () => {
  if (ruhig()) return; // ein Doppelklick ist kein zweiter Klick
  ruhe();
  const k = $('neu');
  if (!scharf) {
    k.textContent = T('Wirklich alles zurücksetzen?', 'Really reset everything?');
    scharf = setTimeout(() => { scharf = null; k.textContent = T('Demo zurücksetzen', 'Reset demo'); }, 4000);
    return;
  }
  clearTimeout(scharf);
  scharf = null;
  k.textContent = T('Demo zurücksetzen', 'Reset demo');
  try { await sende('/api/zuruecksetzen'); dispatchEvent(new Event('zurueckgesetzt')); await laden(); } catch (e) { melde(e.message); }
});
