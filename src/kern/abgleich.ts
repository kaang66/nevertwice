// Welche Regel gilt für diesen Fall? Rein rechnerisch, ohne Sprachmodell, mit Begründung.
// Grundsatz: Die speziellere Regel gewinnt. Bei Gleichstand, Unsicherheit oder Lücke entscheidet ein Mensch.
import { beschreibe, nenne } from './erkennung.ts';
import type { Handlung, Merkmale, Muster, Regel, Wohnung } from './typen.ts';

// Vertrauen = (Erfolge + 4) / (Erfolge + Fehlschläge + 5).
// Eine frisch bestätigte Regel startet bei 80 %. Ein Fehlschlag ohne Erfolg drückt sie auf 67 % (unsicher),
// der zweite auf 57 % (zurück in die Prüfung). Eine Regel mit 10 Erfolgen verträgt einen Fehlschlag (88 %).
const SCHWELLE_AUTO = 0.7; // darunter wendet der Agent die Regel nicht mehr allein an
export const SCHWELLE_PRUEFUNG = 0.6; // darunter geht die Regel zurück in die Prüfung
export const vertrauen = (erfolge: number, fehlschlaege: number): number => (erfolge + 4) / (erfolge + fehlschlaege + 5);

const klein = (s: string) => s.trim().toLowerCase();

export function markeImFall(m: Merkmale, wohnung: Wohnung): string | undefined {
  return m.marke ?? wohnung.geraete.find((g) => g.art === m.geraet)?.marke;
}

// Heizung und Warmwasser kommen vom Haus, wenn die Wohnung keine eigene Therme hat (Arbio: "central heating of the building").
export const zentralBeheizt = (w: Wohnung): boolean => !w.geraete.some((g) => g.art === 'therme');

export type Passung = { passt: boolean; fehlt: ('fehlercode' | 'marke')[]; abweichung?: string };

// Prüft eine Regel gegen einen Fall. "fehlt" heißt: nichts spricht dagegen, aber eine Angabe fehlt noch.
export function passung(regel: Muster & { ausnahmen?: { wohnungId: string }[] }, m: Merkmale, wohnung: Wohnung): Passung {
  const a = regel.ausloeser;
  const nein = (abweichung: string): Passung => ({ passt: false, fehlt: [], abweichung });
  if (a.klasse !== m.klasse) return nein('andere Problemklasse');
  if (a.geraet && a.geraet !== m.geraet) return nein('anderes Gerät');
  if (a.fehlercode && m.fehlercode && a.fehlercode !== m.fehlercode) return nein(`Regel gilt für Fehler ${a.fehlercode}, hier ${m.fehlercode}`);
  const ohne = a.symptome.filter((s) => !m.symptome.includes(s));
  if (ohne.length) return nein(`Merkmal fehlt: ${ohne.map(nenne).join(', ')}`);
  if (regel.ausnahmen?.some((x) => x.wohnungId === wohnung.id)) return nein('Ausnahme für diese Wohnung');
  const fehlt: Passung['fehlt'] = [];
  if (a.fehlercode && !m.fehlercode) fehlt.push('fehlercode');
  for (const b of regel.bedingungen) {
    if (b.feld === 'wohnung' && b.wert !== wohnung.id) return nein('Regel gilt nur für eine andere Wohnung');
    if (b.feld === 'haus' && klein(b.wert) !== klein(wohnung.haus)) return nein('Regel gilt nur für ein anderes Haus');
    if (b.feld === 'marke') {
      const marke = markeImFall(m, wohnung);
      if (!marke && a.geraet === 'therme' && zentralBeheizt(wohnung)) return nein('Die Wohnung hat keine eigene Therme');
      if (!marke) fehlt.push('marke');
      else if (klein(marke) !== klein(b.wert)) return nein(`Regel gilt für ${b.wert}, hier ${marke}`);
    }
  }
  return { passt: fehlt.length === 0, fehlt };
}

// Je mehr eine Regel festlegt, desto spezieller. Der Fehlercode zählt am meisten, weil das Gerät ihn selbst meldet.
export function gewicht(regel: Muster): number {
  let g = regel.ausloeser.symptome.length;
  if (regel.ausloeser.geraet) g += 4;
  if (regel.ausloeser.fehlercode) g += 8;
  for (const b of regel.bedingungen) g += b.feld === 'wohnung' ? 4 : 2;
  return g;
}

function felder(m: Muster): Map<string, string> {
  const f = new Map<string, string>();
  if (m.ausloeser.geraet) f.set('geraet', m.ausloeser.geraet);
  if (m.ausloeser.fehlercode) f.set('fehlercode', m.ausloeser.fehlercode);
  for (const b of m.bedingungen) f.set(b.feld, klein(b.wert));
  return f;
}

// Verhältnis zweier Muster, aus Sicht von a.
export function vergleiche(a: Muster, b: Muster): 'gleich' | 'spezieller' | 'allgemeiner' | 'ueberlappend' | 'getrennt' {
  if (a.ausloeser.klasse !== b.ausloeser.klasse) return 'getrennt';
  const fa = felder(a);
  const fb = felder(b);
  for (const [k, v] of fa) if (fb.has(k) && fb.get(k) !== v) return 'getrennt';
  const teil = (x: string[], y: string[]) => x.every((s) => y.includes(s));
  const aDecktB = [...fa.keys()].every((k) => fb.has(k)) && teil(a.ausloeser.symptome, b.ausloeser.symptome);
  const bDecktA = [...fb.keys()].every((k) => fa.has(k)) && teil(b.ausloeser.symptome, a.ausloeser.symptome);
  if (aDecktB && bDecktA) return 'gleich';
  if (aDecktB) return 'allgemeiner';
  if (bDecktA) return 'spezieller';
  return 'ueberlappend';
}

const glatt = (s: string) => s.toLowerCase().replace(/[^a-z0-9äöüß]+/g, ' ').trim();
export function gleicheHandlung(a: Handlung, b: Handlung): boolean {
  if (a.team !== b.team || a.schritte.length !== b.schritte.length) return false;
  return a.schritte.every((s, i) => {
    const t = b.schritte[i];
    if (s.art !== t.art) return false;
    if (s.art === 'anleitung' && t.art === 'anleitung') return glatt(s.text) === glatt(t.text);
    if (s.art === 'schalten' && t.art === 'schalten') return s.geraet === t.geraet && s.aktion === t.aktion;
    return true; // zwei Ticket-Schritte ans selbe Team sind dieselbe Handlung
  });
}

type Entschluss =
  | { art: 'anwenden'; regel: Regel; begruendung: string[] }
  | { art: 'nachfragen'; feld: 'fehlercode' | 'marke'; begruendung: string[] }
  | { art: 'mensch'; grund: 'unsicher' | 'konflikt' | 'in_pruefung'; regeln: Regel[]; begruendung: string[] }
  | { art: 'unbekannt'; regeln: Regel[]; begruendung: string[] };

const prozent = (v: number) => `${Math.round(v * 100)} %`;

export function entscheide(regeln: Regel[], m: Merkmale, wohnung: Wohnung, gefragt: string[] = []): Entschluss {
  const marke = markeImFall(m, wohnung);
  const begruendung = [`Erkannt: ${beschreibe(m, marke)}`];
  const im_spiel = regeln.filter((r) => !r.fest && (r.status === 'aktiv' || r.status === 'in_pruefung'));
  const geprueft = im_spiel.map((regel) => ({ regel, p: passung(regel, m, wohnung), g: gewicht(regel) }));
  const treffer = geprueft.filter((x) => x.p.passt).sort((x, y) => y.g - x.g || y.regel.vertrauen - x.regel.vertrauen);
  const beste = treffer[0];

  // Könnte eine speziellere Regel passen, wenn wir eine Angabe mehr hätten? Dann erst fragen, einmal pro Angabe.
  const luecken = geprueft
    .filter((x) => x.regel.status === 'aktiv' && !x.p.abweichung && x.p.fehlt.length && x.g > (beste?.g ?? -1))
    .sort((x, y) => y.g - x.g);
  for (const x of luecken) {
    if (x.p.fehlt.some((f) => gefragt.includes(f))) continue; // schon gefragt, der Gast wusste es nicht
    const feld = x.p.fehlt[0];
    begruendung.push(`${x.regel.id} könnte passen, es fehlt: ${feld === 'fehlercode' ? 'Fehlercode' : 'Marke'}`);
    return { art: 'nachfragen', feld, begruendung };
  }

  if (!beste) {
    const aehnlich = geprueft
      .filter((x) => x.regel.ausloeser.klasse === m.klasse && (!x.regel.ausloeser.geraet || x.regel.ausloeser.geraet === m.geraet))
      .sort((x, y) => y.g - x.g)
      .slice(0, 3);
    for (const x of aehnlich) begruendung.push(`${x.regel.id} passt nicht: ${x.p.abweichung ?? 'Angabe fehlt (' + x.p.fehlt.join(', ') + ')'}`);
    begruendung.push('Keine Regel passt. Der Agent rät nicht.');
    return { art: 'unbekannt', regeln: aehnlich.map((x) => x.regel), begruendung };
  }

  for (const x of treffer) begruendung.push(`${x.regel.id} passt (Gewicht ${x.g}, Vertrauen ${prozent(x.regel.vertrauen)})`);
  const gleichauf = treffer.filter((x) => x.g === beste.g);
  if (gleichauf.length > 1 && !gleichauf.every((x) => gleicheHandlung(x.regel, beste.regel))) {
    begruendung.push(`Gleichstand zwischen ${gleichauf.map((x) => x.regel.id).join(' und ')} mit verschiedenen Lösungen. Ein Mensch entscheidet.`);
    return { art: 'mensch', grund: 'konflikt', regeln: gleichauf.map((x) => x.regel), begruendung };
  }
  if (treffer.length > 1) begruendung.push(`${beste.regel.id} ist am speziellsten und gewinnt.`);
  if (beste.regel.status === 'in_pruefung') {
    begruendung.push(`${beste.regel.id} ist in Prüfung und wird nicht allein angewendet.`);
    return { art: 'mensch', grund: 'in_pruefung', regeln: [beste.regel], begruendung };
  }
  if (beste.regel.vertrauen < SCHWELLE_AUTO) {
    begruendung.push(`Vertrauen ${prozent(beste.regel.vertrauen)} liegt unter ${prozent(SCHWELLE_AUTO)}. Ein Mensch gibt frei.`);
    return { art: 'mensch', grund: 'unsicher', regeln: [beste.regel], begruendung };
  }
  return { art: 'anwenden', regel: beste.regel, begruendung };
}
