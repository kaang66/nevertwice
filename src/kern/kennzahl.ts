// Die eine Zahl: Welcher Anteil der abgeschlossenen Fälle kam ohne Menschen aus?
// "Ohne Mensch" zählt nur, wenn eine Regel angewendet wurde, der Gast "hat geholfen" gesagt hat und nie ein Ticket nötig war.
import type { Zustand } from './typen.ts';

export function kennzahl(z: Zustand) {
  const zu = z.faelle.filter((f) => f.ergebnis && f.geschlossenUm).sort((a, b) => a.geschlossenUm!.localeCompare(b.geschlossenUm!));
  let ohne = 0;
  const verlauf = zu.map((f, i) => {
    if (f.ergebnis === 'ohne_mensch') ohne++;
    return { um: f.geschlossenUm!, fallId: f.id, ohneMensch: f.ergebnis === 'ohne_mensch', anteil: Math.round((100 * ohne) / (i + 1)) };
  });
  return {
    faelle: zu.length,
    ohneMensch: ohne,
    anteil: zu.length ? Math.round((100 * ohne) / zu.length) : 0,
    verlauf,
    gelernt: z.regeln.filter((r) => (r.herkunft.art === 'gelernt' || r.herkunft.art === 'anweisung') && r.status === 'aktiv').length,
  };
}
