import { timingSafeEqual } from 'node:crypto';
// Jury-Modus (npm run jury): Der Server hört im WLAN, damit Juroren mit dem eigenen Handy eine Karte antippen können.
// Ein fremdes Gerät erreicht dann nur die Wohnungsseite und was sie braucht. Team, Playbook und Zurücksetzen bleiben am Rechner.
const GAST_DATEIEN = new Set(['gast.js', 'gast.css', 'gemeinsam.js', 'purify.js', 'stil.css', 'look.js', 'looks.css', 'beispiel-f28.svg']);
const GAST_AKTIONEN = /^\/api\/gast\/[^/]+(\/(nachricht|foto|panik|entwarnen|schalten|sprache|vorlesen|gesprochen|hoeren))?$/;

export const fuerGaeste = (pfad: string): boolean => /^\/w\/[^/]+$/.test(pfad) || GAST_AKTIONEN.test(pfad) || pfad === '/api/strom' || GAST_DATEIEN.has(pfad.slice(1)) || /^\/grundriss-[a-z0-9-]+\.svg$/.test(pfad);
export const amRechner = (adresse: string | undefined): boolean => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(adresse ?? '');

// Hinter Tunnel und Worker kommt alles von 127.0.0.1, der echte Absender steht in cf-connecting-ip. Den Header setzt nur Cloudflare, also gilt er nur von 127.0.0.1: Sonst schreibt ihn jedes Gerät im WLAN selbst.
// undefined = direkt am Mac ohne Cloudflare: keine Bremse, und im Jury-Modus das Team.
// Über den Worker steht in cf-connecting-ip nur die Adresse des Workers, für alle Besucher dieselbe. Der Worker reicht die echte in x-nt-ip weiter,
// mit x-nt-schluessel als Beweis. Ohne den passenden Schlüssel zählt x-nt-ip nicht: Wer den Tunnel direkt aufruft, kann sie nicht fälschen.
export const absender = (req: { headers: Record<string, string | string[] | undefined>; socket: { remoteAddress?: string } }, workerSchluessel?: string): string | undefined => {
  const cf = req.headers['cf-connecting-ip'];
  if (!amRechner(req.socket.remoteAddress)) return req.socket.remoteAddress ?? '?';
  const ip = req.headers['x-nt-ip'], beweis = req.headers['x-nt-schluessel'];
  if (workerSchluessel && typeof ip === 'string' && ip && typeof beweis === 'string' && beweis.length === workerSchluessel.length && timingSafeEqual(Buffer.from(beweis), Buffer.from(workerSchluessel))) return ip;
  return typeof cf === 'string' && cf ? cf : undefined;
};
