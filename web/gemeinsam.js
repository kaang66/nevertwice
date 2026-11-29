// Kleine Helfer für alle drei Seiten. ?demo=1 wandert an jede Anfrage und jeden Link mit.
import DOMPurify from '/purify.js'; // DOMPurify 3.5.0 (Cure53), unverändert aus npm
export const demo = new URLSearchParams(location.search).get('demo') === '1';
// Der Schlüssel aus ?k= steckt nach dem Laden im Cookie. Aus Adresszeile und Verlauf nehmen, damit er nicht am Beamer oder im geteilten Link landet.
if (new URLSearchParams(location.search).has('k')) { const u = new URL(location.href); u.searchParams.delete('k'); history.replaceState(history.state, '', u); }
export const mit = (pfad) => (demo ? pfad + (pfad.includes('?') ? '&' : '?') + 'demo=1' : pfad);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// Baut ein Element ohne innerHTML: Texte landen als Textknoten, nie als HTML.
export const el = (tag, attrs = {}, ...kinder) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); e.append(...kinder); return e; };
export const uhr = (iso) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
export const tag = (iso) => new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
export const zeit = (iso) => (new Date(iso).toDateString() === new Date().toDateString() ? uhr(iso) : `${tag(iso)} ${uhr(iso)}`);

const WARTEN = 8000; // nach 8 Sekunden ohne Antwort sagt die Seite das, statt zu hängen

async function frage(pfad, optionen) {
  let r;
  try {
    r = await fetch(mit(pfad), { ...optionen, signal: AbortSignal.timeout(WARTEN) });
  } catch {
    throw Object.assign(new Error('Keine Antwort nach 8 Sekunden. Bitte noch einmal versuchen.'), { netz: true }); // netz: Der Server war nicht zu erreichen, abgelehnt hat er nichts
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.fehler ?? 'Das hat nicht geklappt.');
  return j;
}
export const hole = (pfad) => frage(pfad);
export const sende = (pfad, daten = {}) => frage(pfad, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(daten) });

// Fehler stehen sichtbar unten auf der Seite, nie nur in der Konsole.
let weg;
export function melde(text) {
  let el = document.getElementById('meldung');
  if (!el) {
    el = Object.assign(document.createElement('p'), { id: 'meldung' });
    el.setAttribute('role', 'alert');
    document.body.append(el);
  }
  el.textContent = text;
  el.hidden = false;
  clearTimeout(weg);
  weg = setTimeout(() => (el.hidden = true), 7000);
}

// Ersetzt den Inhalt nur, wenn er sich geändert hat, und rettet dabei Eingaben und den Cursor.
export function setze(el, html) {
  if (el._html === html) return;
  const werte = new Map();
  for (const f of el.querySelectorAll('input[id],textarea[id],select[id]')) werte.set(f.id, f.type === 'radio' || f.type === 'checkbox' ? f.checked : f.value);
  const aktiv = el.contains(document.activeElement) ? document.activeElement : null;
  const [id, von, bis] = [aktiv?.id, aktiv?.selectionStart, aktiv?.selectionEnd];
  el.innerHTML = DOMPurify.sanitize(html, { ADD_ATTR: ['target'] }); // target nur mit rel=noopener im Code; alles HTML geht durch den Filter, auch wenn die Teile schon mit esc() entschärft sind
  el._html = html;
  for (const [k, w] of werte) {
    const f = document.getElementById(k);
    if (!f) continue;
    if (typeof w === 'boolean') f.checked = w;
    else f.value = w;
  }
  const f = id && document.getElementById(id);
  if (f) {
    f.focus({ preventScroll: true });
    if (von != null) try { f.setSelectionRange(von, bis); } catch { /* kein Textfeld */ }
  }
}

// Der Server meldet jede Änderung. Zusätzlich alle 4 Sekunden nachsehen, falls die Verbindung abreißt.
export function beiAenderung(tu) {
  // Läuft schon ein Laden, kommt danach genau eines hinterher: Wer auf los() wartet, hat den Stand von nach seinem Aufruf.
  let laeuft = null, danach = null;
  const los = () => {
    if (!laeuft) return (laeuft = (async () => { try { await tu(); } catch (e) { melde(e.message); } })().finally(() => { laeuft = null; }));
    return (danach ??= laeuft.then(() => { danach = null; return los(); }));
  };
  // Der Browser erlaubt je Adresse nur sechs Verbindungen über alle Tabs. Verdeckte Tabs geben ihre Dauerverbindung deshalb ab.
  let strom = null;
  const verbinde = () => {
    strom?.close();
    strom = document.hidden ? null : Object.assign(new EventSource('/api/strom'), { onmessage: los });
    if (!document.hidden) los();
  };
  document.addEventListener('visibilitychange', verbinde);
  verbinde();
  setInterval(los, 4000);
  return los;
}

// Nach jeder Aktion zählt 400 ms lang kein Klick: Der zweite Klick eines Doppelklicks träfe sonst den Knopf, der nach dem Neuzeichnen an derselben Stelle steht.
let ruheBis = 0;
export const ruhig = () => Date.now() < ruheBis;
export const ruhe = () => { ruheBis = Date.now() + 400; };

// Haltepunkt von den NFC-Karten: Kreis mit vier Passermarken. Steht überall, wo die Wohnung selbst etwas tut.
export const PASSER = '<svg class="passer" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="6.2"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4"/></svg>';
