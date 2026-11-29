// Fester Link fürs Handy und den NFC-Sticker (nevertwice.brc-kaan.workers.dev): reicht jede Anfrage an den Tunnel zum Mac durch.
// Die Adresse in der Leiste bleibt dabei gleich, auch wenn der Tunnel neu startet und eine neue Adresse bekommt.
const AUS = 'NeverTwice ist gerade nicht erreichbar. Der Mac schläft oder ist offline.';

export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    // / und /gast leitet der Server selbst weiter, mit dem Schlüssel der Demo-Wohnung und allen Sicherheits-Headern.
    // Die echte Adresse des Besuchers mitgeben: Beim Server käme sonst nur die des Workers an, für alle dieselbe. Der Schlüssel beweist, dass es der Worker war.
    const kopf = new Headers(req.headers);
    kopf.set('x-nt-ip', req.headers.get('cf-connecting-ip') ?? '');
    kopf.set('x-nt-schluessel', env.SCHLUESSEL ?? '');
    const r = await fetch(env.ZIEL + u.pathname + u.search, { method: req.method, headers: kopf, body: req.body, redirect: 'manual' }).catch(() => null);
    if (!r || r.status >= 520) return new Response(AUS, { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    return r;
  },
};
