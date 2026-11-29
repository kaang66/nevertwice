// Laufzettel fürs iPad. Start: node uebersicht/server.ts, dann http://127.0.0.1:4190
// Liest nur Dateien und Git, nie ein Sprachmodell. Im WLAN freigeben: HOST=0.0.0.0 node uebersicht/server.ts
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';

const PORT = Number(process.env.PORT ?? 4190);
const HOST = process.env.HOST ?? '127.0.0.1';
const HIER = import.meta.dirname;
const KEYS = join(homedir(), '.brc/ki-keys.env');
const DEMO = '/Users/kaangozuacik/bbh-arbio/.claude/worktrees/arbio-demo-9f0813';

// Nur Namen und da/fehlt. Werte verlassen diese Funktion nie, auch nicht ihre Länge.
export function keyStand(text: string): { name: string; da: boolean }[] {
  return text.split('\n').flatMap((zeile) => {
    const m = zeile.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/);
    if (!m) return [];
    return [{ name: m[1], da: m[2].trim().replace(/^(["'])(.*)\1$/, '$2').trim() !== '' }];
  });
}

const versuch = <T>(f: () => T): T | { fehler: string } => {
  try { return f(); } catch (e) { return { fehler: (e as Error).message.split('\n')[0] }; }
};

function lage() {
  return {
    keys: versuch(() => keyStand(readFileSync(KEYS, 'utf8'))),
    demo: versuch(() => {
      const git = (...a: string[]) => execFileSync('git', ['-C', DEMO, ...a], { encoding: 'utf8' });
      return {
        commits: git('log', '-8', '--format=%h%x09%ct%x09%s').trim().split('\n').filter(Boolean)
          .map((z) => { const [hash, zeit, text] = z.split('\t'); return { hash, zeit: Number(zeit) * 1000, text }; }),
        offen: git('status', '--porcelain').split('\n').filter(Boolean).length,
      };
    }),
    plan: versuch(() => ({ ...JSON.parse(readFileSync(join(HIER, 'stand.json'), 'utf8')), geaendert: statSync(join(HIER, 'stand.json')).mtimeMs })),
  };
}

if (import.meta.main) {
  createServer((req, res) => {
    const json = req.url === '/lage';
    res.writeHead(200, { 'content-type': json ? 'application/json' : 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(json ? JSON.stringify(lage()) : readFileSync(join(HIER, 'index.html')));
  }).listen(PORT, HOST, () => console.log(`Laufzettel: http://${HOST}:${PORT}`));
}
