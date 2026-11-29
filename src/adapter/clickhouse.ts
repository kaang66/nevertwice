// ClickHouse über die HTTP-Schnittstelle: Fälle, Tickets und Lern-Ereignisse als Zeilen, ausgewertet mit SQL.
// Ohne Zugang oder bei einem Fehler meldet jede Funktion das zurück (false / null), und der Server zählt aus dem eigenen Stand.
// Zugang nur über die Umgebung: CLICKHOUSE_URL (z. B. https://xyz.eu-central-1.aws.clickhouse.cloud:8443), CLICKHOUSE_USER, CLICKHOUSE_PASSWORD.
import { minuten } from '../kern/auswertung.ts';
import type { Ereignis, Haeufigkeit } from '../kern/auswertung.ts';

type ClickhouseOptionen = { url?: string; user?: string; passwort?: string; tabelle?: string; fetch?: typeof fetch; timeoutMs?: number };

export function adresse(roh: string): string {
  const u = new URL(/^https?:\/\//.test(roh) ? roh : `https://${roh}`);
  if (!u.port && u.hostname.endsWith('.clickhouse.cloud')) u.port = '8443';
  return u.origin;
}

export function clickhouse(o: ClickhouseOptionen = {}): {
  echt: boolean;
  neu: (zeilen: Ereignis[]) => Promise<boolean>; // Tabelle neu anlegen und alles schreiben: Der Stand der Demo ist die Quelle, ClickHouse der Spiegel
  schreibe: (zeilen: Ereignis[]) => Promise<boolean>;
  haeufig: () => Promise<Haeufigkeit[] | null>;
} {
  const hole = o.fetch ?? fetch;
  const tabelle = /^[a-z_][a-z0-9_]*$/i.test(o.tabelle ?? '') ? o.tabelle! : 'nevertwice_ereignisse';
  let basis = '';
  try { if (o.url && o.passwort) basis = adresse(o.url); } catch { /* unlesbare Adresse (z. B. ein stehen gebliebener Platzhalter): wie ohne Zugang */ }
  const echt = !!basis;
  let nr = 0; // Reihenfolge der Zeilen: Die jüngste Zeile eines Falls gilt

  // Die Abfrage steht in der Adresse, die Daten im Körper. Der Zugang steht nur in den Headern.
  async function sende(sql: string, koerper = ''): Promise<Response | null> {
    try {
      const r = await hole(`${basis}/?${new URLSearchParams({ query: sql, date_time_input_format: 'best_effort' })}`, {
        method: 'POST',
        headers: { 'x-clickhouse-user': o.user || 'default', 'x-clickhouse-key': o.passwort!, 'content-type': 'text/plain; charset=utf-8' },
        body: koerper,
        signal: AbortSignal.timeout(o.timeoutMs ?? 5000),
      });
      return r.ok ? r : null;
    } catch {
      return null;
    }
  }

  const schreibe = async (zeilen: Ereignis[]): Promise<boolean> => {
    if (!echt) return false;
    if (!zeilen.length) return true;
    return !!(await sende(`INSERT INTO ${tabelle} FORMAT JSONEachRow`, zeilen.map((z) => JSON.stringify({ ...z, nr: ++nr })).join('\n')));
  };

  return {
    echt,
    schreibe,
    async neu(zeilen) {
      if (!echt) return false;
      const spalten = ['geschlossen', 'id', 'signatur', 'problem', 'wohnung', 'haus', 'status', 'ergebnis', 'regel', 'team'].map((s) => `${s} String`).join(', ');
      // Weg und neu statt leeren: So passt die Tabelle auch nach einer Änderung der Spalten.
      if (!(await sende(`DROP TABLE IF EXISTS ${tabelle}`))) return false;
      if (!(await sende(`CREATE TABLE ${tabelle} (nr UInt64, um DateTime64(3, 'UTC'), art LowCardinality(String), ${spalten}) ENGINE = MergeTree ORDER BY (art, id, nr)`))) return false;
      return schreibe(zeilen);
    },
    async haeufig() {
      if (!echt) return null;
      // Dieselbe Rechnung wie zaehle() in src/kern/auswertung.ts.
      const r = await sende(`SELECT signatur, any(problem) AS problem, count() AS faelle, uniqExact(wohnung) AS wohnungen, countIf(ergebnis = 'ohne_mensch') AS ohne_mensch, avg(toUnixTimestamp64Milli(parseDateTime64BestEffortOrNull(geschlossen, 3, 'UTC')) - toUnixTimestamp64Milli(um)) AS dauer_ms, toUnixTimestamp64Milli(max(um)) AS zuletzt
        FROM (SELECT id, argMax(signatur, nr) AS signatur, argMax(problem, nr) AS problem, argMax(wohnung, nr) AS wohnung, argMax(ergebnis, nr) AS ergebnis, argMax(geschlossen, nr) AS geschlossen, max(um) AS um FROM ${tabelle} WHERE art = 'fall' GROUP BY id)
        WHERE signatur != '' AND NOT startsWith(signatur, 'unbekannt|') GROUP BY signatur ORDER BY faelle DESC, zuletzt DESC, signatur ASC SETTINGS select_sequential_consistency = 1 FORMAT JSON`); // die Einstellung: erst zählen, wenn die eben geschriebene Zeile auf jeder Replik da ist
      try {
        const daten = (await r?.json())?.data;
        if (!Array.isArray(daten)) return null;
        // ClickHouse schreibt 64-Bit-Zahlen in JSON als Text.
        return daten.map((d: any) => ({ signatur: String(d.signatur), problem: String(d.problem), faelle: Number(d.faelle), wohnungen: Number(d.wohnungen), ohneMensch: Number(d.ohne_mensch), dauerMin: minuten(d.dauer_ms == null ? null : Number(d.dauer_ms)), zuletzt: new Date(Number(d.zuletzt)).toISOString() }));
      } catch {
        return null;
      }
    },
  };
}
