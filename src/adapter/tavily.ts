// Handbuch-Suche für Mitarbeiter. Ohne Key oder bei Fehler: ehrliche Demo-Treffer, keine erfundenen Links.
import { deckel } from '../bremse.ts';

export type Treffer = { titel: string; url: string; auszug: string };

// Feste Einträge für den Demo-Modus, je einer für die zwei Tickets der Geschichte. Der erste passende gilt.
const DEMO: (Treffer & { wenn: RegExp })[] = [
  { wenn: /f\.?\s?28/i, titel: 'Vaillant ecoTEC, Störung F.28 (Demo-Eintrag)', url: '', auszug: 'Vaillant ecoTEC, Störung F.28: Zündung beim Anlauf fehlgeschlagen. Gashahn prüfen, Entstörtaste drücken. Kommt F.28 wieder, Techniker holen.' },
  { wenn: /kein warmes wasser|bleibt kalt/i, titel: 'Zentralheizung: Heizkörper und Wasser im ganzen Haus kalt (Demo-Eintrag)', url: '', auszug: 'Bleiben Heizkörper und Warmwasser in mehreren Wohnungen kalt, liegt es an der Anlage im Haus und nicht an der Wohnung. Hausverwaltung anrufen, nach Umwälzpumpe und Heizkreis fragen, den Gästen eine Uhrzeit nennen.' },
];
// Suchtreffer kommen als Markdown mit Überschriften und Leerzeilen. In der Team-Ansicht steht ein Absatz.
const glatt = (text: string): string => text.replace(/[#*_`>|]+/g, ' ').replace(/\s+/g, ' ').trim();

export function tavily(o: { key?: string; fetch?: typeof fetch; timeoutMs?: number; proStunde?: number } = {}): { suche: (frage: string) => Promise<{ quelle: 'tavily' | 'demo'; treffer: Treffer[] }> } {
  const hole = o.fetch ?? fetch;
  const demo = (frage: string) => ({ quelle: 'demo' as const, treffer: DEMO.filter((d) => d.wenn.test(frage)).slice(0, 1).map(({ titel, url, auszug }) => ({ titel, url, auszug })) });
  const frei = deckel(o.proStunde ?? 100); // jede Suche kostet: darüber die Demo-Treffer wie ohne Key
  return {
    async suche(frage) {
      if (!o.key || !frei()) return demo(frage);
      try {
        const r = await hole('https://api.tavily.com/search', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${o.key}` },
          body: JSON.stringify({ query: frage, max_results: 3, search_depth: 'basic' }),
          signal: AbortSignal.timeout(o.timeoutMs ?? 6000),
        });
        if (!r.ok) return demo(frage);
        const liste = (await r.json())?.results;
        if (!Array.isArray(liste)) return demo(frage);
        return {
          quelle: 'tavily' as const,
          treffer: liste.slice(0, 3).map((t: any) => ({ titel: String(t.title ?? ''), url: /^https?:\/\//i.test(String(t.url ?? '')) ? String(t.url) : '', auszug: glatt(String(t.content ?? '')).slice(0, 280) })),
        };
      } catch {
        return demo(frage);
      }
    },
  };
}
