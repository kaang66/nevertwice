// Gradium: Sprechen (TTS) und Hören (STT) per REST. Ohne Key gibt es eine Attrappe, die Oberfläche spricht dann mit der Stimme des Browsers.
// Adressen und Felder nach docs.gradium.ai (gelesen am 28.11.2026, Live-Diktat und PCM-Strom am 29.11.). Live geprüft am selben Tag: Vorlesen liefert Ton, derselbe Ton ergibt im Diktat wieder den Satz.
// Selbst prüfen: node --env-file=.env -e "import('./src/adapter/gradium.ts').then(async (m) => console.log(await m.gradium({ key: process.env.GRADIUM_API_KEY }).sprich('Hallo', 'de')))"
import { deckel } from '../bremse.ts';

type GradiumOptionen = { key?: string; fetch?: typeof fetch; timeoutMs?: number; basis?: string; proStunde?: number };

// Stimmen aus der Gradium-Dokumentation. Für andere Sprachen spricht die englische Stimme.
const STIMMEN: Record<string, string> = { de: 'ZOiGbnYdgKSBM_rH', en: 'dh0EzP6jCroK6prq' }; // Dominik und Mark: Männerstimmen (Kaans Wunsch, 29.11.)
const SPRACHEN = ['en', 'fr', 'de', 'es', 'pt'];
export const ATTRAPPE_GEHOERT = 'Die Dusche ist eiskalt und die Heizkörper auch';

export function gradium(o: GradiumOptionen = {}): {
  echt: boolean;
  sprich: (text: string, sprache?: string) => Promise<{ strom: ReadableStream<Uint8Array>; typ: string } | null>; // null: Die Oberfläche nimmt die Browser-Stimme
  hoere: (audio: Uint8Array, typ: string, sprache?: string) => Promise<string | null>;
  zugang: (sprache?: string) => Promise<{ token: string; sprache: string } | null>; // Einmal-Schlüssel, mit dem der Browser selbst live zu Gradium spricht
} {
  const hole = o.fetch ?? fetch;
  const basis = o.basis ?? 'https://api.gradium.ai/api';
  const frei = deckel(o.proStunde ?? 300); // über der Grenze wie ohne Key: Browser-Stimme, Diktat per Tippen
  return {
    echt: !!o.key,
    async sprich(text, sprache = 'de') {
      if (!o.key || !text.trim() || !frei()) return null;
      try {
        const r = await hole(`${basis}/speech/tts`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-api-key': o.key },
          // Roh-PCM statt WAV: Der erste Ton ist nach etwa 0,1 s da, der Browser spielt ihn ab, während der Rest noch kommt.
        body: JSON.stringify({ text: text.slice(0, 1500), voice_id: STIMMEN[sprache] ?? STIMMEN.en, output_format: 'pcm_24000', only_audio: true }),
          signal: AbortSignal.timeout(o.timeoutMs ?? 12_000),
        });
        return r.ok && r.body ? { strom: r.body, typ: 'audio/pcm;rate=24000' } : null;
      } catch {
        return null; // der Key steht nur im Header, ein Fehlertext geht trotzdem nicht nach außen
      }
    },
    async zugang(sprache) {
      if (!o.key || !frei()) return null;
      try {
        const r = await hole(`${basis}/api-keys/token`, { headers: { 'x-api-key': o.key }, signal: AbortSignal.timeout(o.timeoutMs ?? 5_000) });
        const token = r.ok ? (await r.json())?.token : null;
        return typeof token === 'string' ? { token, sprache: sprache && SPRACHEN.includes(sprache) ? sprache : 'any' } : null;
      } catch {
        return null;
      }
    },
    async hoere(audio, typ, sprache) {
      if (!o.key) return ATTRAPPE_GEHOERT;
      if (!audio.length || !['audio/wav', 'audio/pcm', 'audio/ogg'].includes(typ) || !frei()) return null;
      const abfrage = new URLSearchParams({ json_config: JSON.stringify({ language: sprache && SPRACHEN.includes(sprache) ? sprache : 'any' }), input_format: typ.slice(6), model: 'default' });
      try {
        const r = await hole(`${basis}/speech/asr?${abfrage}`, { method: 'POST', headers: { 'content-type': typ, 'x-api-key': o.key }, body: audio, signal: AbortSignal.timeout(o.timeoutMs ?? 15_000) });
        if (!r.ok) return null;
        // Antwort kommt zeilenweise: {"type":"text","text":"..."} ... {"type":"end_text"}
        let text = '';
        for (const zeile of (await r.text()).split('\n')) {
          if (!zeile.trim()) continue;
          const j = JSON.parse(zeile);
          if (j?.type === 'error') return null;
          if (j?.type === 'text' && typeof j.text === 'string') text += (text ? ' ' : '') + j.text.trim();
        }
        return text.trim() || null;
      } catch {
        return null;
      }
    },
  };
}
