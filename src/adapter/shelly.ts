// Shelly Plug S Gen3 über die lokale RPC-API. Ohne Adresse (oder mit nurAttrappe) spielt eine Attrappe den Zustand nach.
import type { Schaltaktion, Schaltgeraet, Umgebung, Wohnung } from '../kern/typen.ts';

type Schaltstand = 'an' | 'aus' | 'neustart' | 'blinkt';
type ShellyOptionen = { adressen?: Partial<Record<Schaltgeraet, string>>; wohnung?: string; nurAttrappe?: boolean; fetch?: typeof fetch; timeoutMs?: number; jetzt?: () => number };

const NEUSTART_MS = 8000;
const BLINK_TAKT_MS = 1000; // an, aus, an: langsam genug für das Relais
const BLINK_MAX_MS = 90_000; // danach bleibt die Lampe an, auch wenn der Alarm noch läuft
const ANFANG: Record<Schaltgeraet, Schaltstand> = { licht: 'aus', router: 'an' };

export function shelly(o: ShellyOptionen = {}): {
  schalte: Umgebung['schalte'];
  stand: (wohnung: Wohnung) => Partial<Record<Schaltgeraet, { stand: Schaltstand; echt: boolean }>>;
  zuruecksetzen: () => void;
  blinke: (wohnung: Wohnung) => void; // Warnsignal: Lampe an/aus im Takt, bis stoppe() kommt
  stoppe: (wohnung: Wohnung) => void;
} {
  const hole = o.fetch ?? fetch;
  const jetzt = o.jetzt ?? Date.now;
  const merk = new Map<string, { stand: Schaltstand; bis?: number }>();
  const blinker = new Map<string, { takt?: ReturnType<typeof setInterval> }>();

  const adresseVon = (w: Wohnung, g: Schaltgeraet): string | undefined => {
    const a = w.steckdosen.find((s) => s.geraet === g)?.adresse ?? (w.id === o.wohnung ? o.adressen?.[g] : undefined); // die echte Steckdose steht nur in einer Wohnung, alle anderen bleiben Attrappe
    return a && /^[a-z0-9.-]+(:\d+)?$/i.test(a) ? a : undefined;
  };
  const echt = (w: Wohnung, g: Schaltgeraet) => !o.nurAttrappe && !!adresseVon(w, g);
  const setze = async (w: Wohnung, g: Schaltgeraet, abfrage: string): Promise<boolean> => {
    try {
      return (await hole(`http://${adresseVon(w, g)}/rpc/Switch.Set?${abfrage}`, { signal: AbortSignal.timeout(o.timeoutMs ?? 2500) })).ok;
    } catch {
      return false;
    }
  };
  const lies = (w: Wohnung, g: Schaltgeraet): Schaltstand => {
    if (g === 'licht' && blinker.has(w.id)) return 'blinkt';
    const m = merk.get(`${w.id}:${g}`);
    if (!m) return ANFANG[g];
    return m.stand === 'neustart' && jetzt() >= (m.bis ?? 0) ? 'an' : m.stand;
  };

  return {
    async schalte(wohnung, geraet, aktion: Schaltaktion) {
      if (!wohnung.steckdosen.some((s) => s.geraet === geraet)) return false;
      if (echt(wohnung, geraet)) {
        if (!(await setze(wohnung, geraet, `id=0&on=${aktion === 'an'}${aktion === 'neustart' ? '&toggle_after=8' : ''}`))) return false;
      }
      merk.set(`${wohnung.id}:${geraet}`, { stand: aktion, bis: jetzt() + NEUSTART_MS });
      return true;
    },
    stand(wohnung) {
      const aus: Partial<Record<Schaltgeraet, { stand: Schaltstand; echt: boolean }>> = {};
      for (const s of wohnung.steckdosen) aus[s.geraet] = { stand: lies(wohnung, s.geraet), echt: echt(wohnung, s.geraet) };
      return aus;
    },
    blinke(wohnung) {
      if (blinker.has(wohnung.id) || !wohnung.steckdosen.some((s) => s.geraet === 'licht')) return;
      const eintrag: { takt?: ReturnType<typeof setInterval> } = {};
      blinker.set(wohnung.id, eintrag);
      if (!echt(wohnung, 'licht')) return; // Attrappe: Der Stand heißt "blinkt", die Oberfläche blinkt selbst
      const ende = jetzt() + BLINK_MAX_MS;
      let an = false;
      eintrag.takt = setInterval(() => {
        an = jetzt() >= ende ? true : !an;
        if (jetzt() >= ende) clearInterval(eintrag.takt);
        void setze(wohnung, 'licht', `id=0&on=${an}`);
      }, BLINK_TAKT_MS);
      eintrag.takt.unref?.();
    },
    stoppe(wohnung) {
      const eintrag = blinker.get(wohnung.id);
      if (!eintrag) return;
      clearInterval(eintrag.takt);
      blinker.delete(wohnung.id);
      merk.set(`${wohnung.id}:licht`, { stand: 'an' }); // nach dem Alarm bleibt das Licht an
      if (echt(wohnung, 'licht')) void setze(wohnung, 'licht', 'id=0&on=true');
    },
    zuruecksetzen: () => {
      for (const b of blinker.values()) clearInterval(b.takt);
      blinker.clear();
      merk.clear();
    },
  };
}
