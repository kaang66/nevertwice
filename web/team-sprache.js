// Sprache der Team-Seite: Deutsch oder Englisch. ?lang=en in der Adresse gewinnt (für Links an die Jury), sonst gilt die letzte Wahl im Browser.
// In den Bereichen steht jeder Text als T('deutsch', 'english'), so bleiben beide Fassungen nebeneinander und keine fehlt.
const gemerkt = () => { try { return localStorage.getItem('team-sprache'); } catch { return null; } };
let s = (new URLSearchParams(location.search).get('lang') ?? gemerkt()) === 'en' ? 'en' : 'de';
document.documentElement.lang = s;

export const sprache = () => s;
export const T = (de, en) => (s === 'en' ? en : de);
export function setzeSprache(neu) {
  s = neu === 'en' ? 'en' : 'de';
  document.documentElement.lang = s;
  try { localStorage.setItem('team-sprache', s); } catch { /* ohne Speicher gilt die Wahl bis zum Neuladen */ }
}
