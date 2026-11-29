// Zugang von außen: Hinter Tunnel und Worker sieht der Server jede Anfrage als 127.0.0.1. Die Cloudflare-Header verraten, dass sie aus dem Internet kommt.
// Dann gilt: Team nur mit Team-Schlüssel, eine Wohnung nur mit ihrem eigenen Schlüssel. Der Schlüssel kommt einmal per ?k= und bleibt danach als Cookie.
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { amRechner, fuerGaeste } from './jury.ts';

export const vonAussen = (req: IncomingMessage): boolean => !!(req.headers['cf-connecting-ip'] || req.headers['cf-ray']) || !amRechner(req.socket.remoteAddress); // jedes Gerät außer dem Mac selbst, auch bei HOST=0.0.0.0 ohne Jury-Modus

export const token = (geheimnis: string, wofuer: string): string => createHmac('sha256', geheimnis).update(wofuer).digest('base64url').slice(0, 32);
const gleich = (a: string | null | undefined, b: string): boolean => {
  const x = Buffer.from(a ?? ''), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
const kekse = (kopf = ''): Record<string, string> => Object.fromEntries(kopf.split(';').map((s) => s.trim().split(/=(.*)/s).slice(0, 2)).filter(([n, v]) => n && v));
// Secure nur über HTTPS (Cloudflare): Im Jury-WLAN mit http:// würde der Browser das Cookie sonst verwerfen.
// Über HTTPS mit __Host-: Dann nimmt der Browser das Cookie nur von genau diesem Host, mit Secure und Path=/, keine Subdomain kann es unterschieben.
const keks = (name: string, wert: string, https: boolean) => `${https ? '__Host-' : ''}${name}=${wert}; Path=/; Max-Age=604800; HttpOnly; SameSite=Strict${https ? '; Secure' : ''}`;

// Darf diese Anfrage von außen durch? setze: Cookie, das mit der Antwort mitgeht. Im Zweifel nein.
export function pruefe(geheimnis: string, req: IncomingMessage, pfad: string, k: string | null): { ok: boolean; team: boolean; setze?: string } {
  const c = Object.fromEntries(Object.entries(kekse(req.headers.cookie)).map(([n, v]) => [n.replace(/^__Host-/, ''), v])); // mit und ohne Präfix (http im Jury-WLAN)
  const https = !!(req.headers['cf-connecting-ip'] || req.headers['cf-ray']);
  const team = token(geheimnis, 'team');
  if (pfad === '/team' && gleich(k, team)) return { ok: true, team: true, setze: keks('nt_team', team, https) };
  if (gleich(c.nt_team, team)) return { ok: true, team: true };
  if (!fuerGaeste(pfad)) return { ok: false, team: false };
  // Grundriss nur mit dem Schlüssel genau dieser Wohnung (Cookie), nicht für jeden.
  const plan = /^\/grundriss-([a-z0-9-]+)\.svg$/.exec(pfad);
  if (plan) return { ok: gleich(c[`nt_w_${plan[1]}`], token(geheimnis, `wohnung:${plan[1]}`)), team: false };
  const wohnung = /^\/(?:w|api\/gast)\/([^/]+)/.exec(pfad);
  if (wohnung) {
    const id = wohnung[1];
    if (!/^[a-z0-9-]+$/.test(id)) return { ok: false, team: false }; // die ID landet im Cookie-Namen
    const soll = token(geheimnis, `wohnung:${id}`);
    if (pfad.startsWith('/w/') && gleich(k, soll)) return { ok: true, team: false, setze: keks(`nt_w_${id}`, soll, https) };
    return { ok: gleich(c[`nt_w_${id}`], soll), team: false };
  }
  // Der Strom sendet nur eine Versionsnummer. Trotzdem nur für jemanden, der schon eine Wohnung offen hat.
  if (pfad === '/api/strom') return { ok: Object.entries(c).some(([n, v]) => n.startsWith('nt_w_') && gleich(v, token(geheimnis, `wohnung:${n.slice(5)}`))), team: false };
  return { ok: true, team: false }; // Skripte, Stil und Grundrisse der Gastseite
}
