// Vonage SMS: Bei einem neuen Ticket geht eine SMS ans Team, bei einem Notfall an den Notdienst.
// Ohne Zugang oder ohne Zielnummer wird nichts gesendet, und die Team-Ansicht sagt das (Attrappe).
// Zugang nur über die Umgebung: VONAGE_API_KEY, VONAGE_API_SECRET, VONAGE_AN (Zielnummer mit Ländervorwahl), VONAGE_VON (Absender, Standard "NeverTwice").
import { bremse, deckel } from '../bremse.ts';

type VonageOptionen = { key?: string; secret?: string; an?: string; von?: string; fetch?: typeof fetch; timeoutMs?: number; proStunde?: number; notfallProStunde?: number };

export function vonage(o: VonageOptionen = {}): { echt: boolean; sms: (text: string, wofuer?: { notfall?: boolean; wohnung?: string }) => Promise<{ ok: boolean; grund?: string }> } {
  const hole = o.fetch ?? fetch;
  const an = (o.an ?? '').replace(/[^\d]/g, ''); // Vonage will die Nummer ohne Plus und Leerzeichen
  const echt = !!(o.key && o.secret && an);
  const frei = deckel(o.proStunde ?? 30); // jede SMS kostet: mehr als 30 in der Stunde ist ein Skript, kein Gast
  const freiNotfall = deckel(o.notfallProStunde ?? 20); // eigener Topf: Gast-Tickets dürfen die Notfall-SMS nie leeren
  const jeWohnung = bremse();
  return {
    echt,
    async sms(text, { notfall = false, wohnung }: { notfall?: boolean; wohnung?: string } = {}) {
      if (!echt) return { ok: false, grund: 'kein Vonage-Zugang' };
      if (!notfall && wohnung && jeWohnung(wohnung, 5, 3_600_000)) return { ok: false, grund: 'Stundengrenze für SMS dieser Wohnung erreicht' };
      // Auch Notfälle je Wohnung gedeckelt: Wer nur den Schlüssel einer Wohnung hat, kann den gemeinsamen Notfall-Topf der anderen nie leeren.
      if (notfall && wohnung && jeWohnung(`notfall:${wohnung}`, 3, 3_600_000)) return { ok: false, grund: 'Stundengrenze für Notfall-SMS dieser Wohnung erreicht' };
      if (!(notfall ? freiNotfall() : frei())) return { ok: false, grund: notfall ? 'Stundengrenze für Notfall-SMS erreicht' : 'Stundengrenze für SMS erreicht' };
      try {
        const r = await hole('https://rest.nexmo.com/sms/json', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ api_key: o.key, api_secret: o.secret, to: an, from: o.von || 'NeverTwice', text: text.slice(0, 300) }),
          signal: AbortSignal.timeout(o.timeoutMs ?? 6000),
        });
        if (!r.ok) return { ok: false, grund: `Vonage antwortet mit ${r.status}` };
        const m = (await r.json())?.messages?.[0];
        // status "0" heißt angenommen. Der Fehlertext kommt von Vonage und enthält keinen Zugang.
        return m?.status === '0' ? { ok: true } : { ok: false, grund: String(m?.['error-text'] ?? 'Vonage hat die SMS nicht angenommen').slice(0, 160) };
      } catch {
        return { ok: false, grund: 'Vonage ist nicht erreichbar' };
      }
    },
  };
}
