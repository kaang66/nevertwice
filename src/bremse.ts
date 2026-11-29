// Bremse gegen Skripte: feste Zeitfenster je Schlüssel, nur im Speicher. Nach einem Neustart zählt alles neu.
// shortcut: festes Fenster erlaubt am Fensterrand kurz die doppelte Menge, reicht gegen Dauerfeuer; Token-Bucket erst, wenn das stört.
export function bremse(jetzt = () => Date.now()): (schluessel: string, grenze: number, fensterMs: number) => number {
  const fenster = new Map<string, { bis: number; anzahl: number }>();
  let aufgeraeumt = 0;
  // 0 heißt: geht noch. Sonst die Sekunden, bis das Fenster wieder offen ist (für retry-after).
  return (schluessel, grenze, fensterMs) => {
    const t = jetzt();
    if (t - aufgeraeumt > 60_000) {
      for (const [k, f] of fenster) if (f.bis <= t) fenster.delete(k); // abgelaufene Fenster weg, sonst wächst die Tabelle mit jedem Absender
      aufgeraeumt = t;
    }
    let f = fenster.get(schluessel);
    if (!f || f.bis <= t) fenster.set(schluessel, (f = { bis: t + fensterMs, anzahl: 0 }));
    if (f.anzahl >= grenze) return Math.max(1, Math.ceil((f.bis - t) / 1000));
    f.anzahl++;
    return 0;
  };
}

// Kostendeckel für einen bezahlten Dienst: höchstens so viele Aufrufe pro Stunde, danach verhält sich der Adapter wie ohne Key.
export function deckel(proStunde: number, jetzt?: () => number): () => boolean {
  const b = bremse(jetzt);
  return () => b('', proStunde, 3_600_000) === 0;
}
