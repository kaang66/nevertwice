// Sicherheits-Header für jede Antwort. HTML bekommt dazu eine strenge Content-Security-Policy:
// Skripte nur vom eigenen Server oder als genau die eingebetteten Blöcke, die in der Datei stehen (per SHA-256), nichts von fremden Seiten.
import { createHash } from 'node:crypto';

export const SCHUTZ: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'x-frame-options': 'SAMEORIGIN',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'permissions-policy': 'camera=(self), microphone=(self), geolocation=(), payment=(), usb=()',
  'strict-transport-security': 'max-age=31536000',
};

export function csp(html: string): string {
  const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
  return [
    "default-src 'self'",
    `script-src 'self' ${hashes.join(' ')}`.trim(),
    "style-src 'self'", // kein Inline-CSS: Stil nur aus den eigenen .css-Dateien; element.style aus dem eigenen Skript bleibt erlaubt
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "connect-src 'self'",
    "frame-src 'self'",
    "frame-ancestors 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ');
}

export const kopf = (typ: string, inhalt?: unknown): Record<string, string> => ({
  ...SCHUTZ,
  'content-type': typ,
  'cache-control': 'no-store',
  ...(typ.startsWith('text/html') && inhalt != null && { 'content-security-policy': csp(String(inhalt)) }),
});
