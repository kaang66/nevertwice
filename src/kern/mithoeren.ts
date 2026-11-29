// Mithören (Arbios Ebene 2): Ein Mensch führt das Gespräch, der Agent liefert daneben passende Regeln und Antwortvorschläge.
// Rein gerechnet aus dem Zustand. Ein Vorschlag ändert nichts: keine Regel-Zähler, kein Ticket, keine Nachricht.
import { passung } from './abgleich.ts';
import { beschreibe, erkenneLexikon } from './erkennung.ts';
import { fuelle, neutralisiere } from './lernen.ts';
import { TEAMS } from './tickets.ts';
import type { Merkmale, Zustand } from './typen.ts';

type Mithoeren = {
  buchungId: string;
  gehoert?: { um: string; text: string; beschreibung: string };
  regeln: { id: string; beschreibung: string; passt: boolean; grund?: string; vertrauen: number; status: string; schaltet?: string }[];
  vorschlaege: { quelle: string; text: string; schritte: string[] }[];
};

export function mithoere(z: Zustand, buchungId: string): Mithoeren {
  const buchung = z.buchungen.find((b) => b.id === buchungId);
  const wohnung = buchung && z.wohnungen.find((w) => w.id === buchung.wohnungId);
  const g = z.gespraeche[buchungId];
  const aus: Mithoeren = { buchungId, regeln: [], vorschlaege: [] };
  if (!buchung || !wohnung || !g) return aus;

  // Worum geht es gerade? Zuerst das, was während der Übernahme mitgehört wurde, sonst die letzte Gastnachricht, sonst der letzte Fall.
  const letzte = [...g.nachrichten].reverse().find((n) => n.von === 'gast');
  const fall = [...z.faelle].reverse().find((f) => f.buchungId === buchungId && !f.notfall && f.merkmale.klasse !== 'unbekannt');
  let m: Merkmale | undefined = g.gehoert?.merkmale;
  let quelle = g.gehoert && { um: g.gehoert.um, text: g.gehoert.text };
  if ((!m || m.klasse === 'unbekannt') && letzte) {
    const e = erkenneLexikon(letzte.deutsch ?? letzte.text).merkmale;
    if (e.klasse !== 'unbekannt') [m, quelle] = [e, { um: letzte.um, text: letzte.deutsch ?? letzte.text }];
  }
  if ((!m || m.klasse === 'unbekannt') && fall) [m, quelle] = [fall.merkmale, { um: fall.eroeffnetUm, text: fall.text }];
  if (!m || m.klasse === 'unbekannt' || !quelle) return aus;
  aus.gehoert = { ...quelle, beschreibung: beschreibe(m) };

  const gesehen = new Set<string>();
  const merke = (quelleText: string, text: string, schritte: string[]) => {
    const schluessel = `${text}|${schritte.join('|')}`.toLowerCase();
    if (!text.trim() || gesehen.has(schluessel) || aus.vorschlaege.length >= 4) return;
    gesehen.add(schluessel);
    aus.vorschlaege.push({ quelle: quelleText, text, schritte });
  };

  for (const r of z.regeln) {
    if (r.status === 'stillgelegt' || r.ausloeser.klasse !== m.klasse || (r.ausloeser.geraet && m.geraet && r.ausloeser.geraet !== m.geraet)) continue;
    const p = passung(r, m, wohnung);
    const schaltet = r.schritte.flatMap((s) => (s.art === 'schalten' ? [`${s.geraet === 'licht' ? 'Licht' : 'Router'} ${s.aktion === 'neustart' ? 'neu starten' : s.aktion}`] : [])).join(', ');
    aus.regeln.push({
      id: r.id,
      beschreibung: beschreibe(r.ausloeser, r.bedingungen.find((b) => b.feld === 'marke')?.wert),
      passt: p.passt,
      grund: p.abweichung ?? (p.fehlt.length ? `Angabe fehlt: ${p.fehlt.map((f) => (f === 'fehlercode' ? 'Fehlercode' : 'Marke')).join(', ')}` : r.status === 'in_pruefung' ? 'in Prüfung' : undefined),
      vertrauen: r.vertrauen,
      status: r.status,
      schaltet: schaltet || undefined,
    });
    // Regeln, die selbst schalten, liefern keinen Antworttext: „Ich habe den Router neu gestartet“ wäre gelogen, solange niemand geschaltet hat.
    const ticket = r.schritte.find((s) => s.art === 'ticket') as { titel: string } | undefined;
    const anleitung = r.schritte.flatMap((s) => (s.art === 'anleitung' ? [fuelle(s.text, buchung.gast, wohnung.name)] : []));
    const vertraut = `Regel ${r.id}, Vertrauen ${Math.round(r.vertrauen * 100)} %`;
    if (p.passt && !schaltet && ticket) {
      // Der gastText einer Ticket-Regel meldet „Ich habe Bescheid gegeben“, beim Mithören legt aber niemand ein Ticket an. Darum nur ein Text, der verspricht, was der Mensch noch tun muss.
      merke(`${vertraut}. Sonst legt der Agent ein Ticket an (${TEAMS[r.team]}: ${ticket.titel}), beim Mithören nicht`, `Das tut mir leid. Ich gebe unserem Team ${TEAMS[r.team]} Bescheid: ${ticket.titel}.`, anleitung);
    }
    else if (p.passt && !schaltet) merke(vertraut, fuelle(r.gastText, buchung.gast, wohnung.name), anleitung);
  }
  aus.regeln.sort((a, b) => Number(b.passt) - Number(a.passt));

  // Frühere Lösungen aus Tickets zum selben Gerät: mit dem Namen dieses Gastes statt des damaligen.
  for (const t of [...z.tickets].reverse()) {
    const tm = t.merkmale;
    if (!t.loesung?.gastText || !tm || tm.klasse !== m.klasse || tm.geraet !== m.geraet || (tm.fehlercode && m.fehlercode && tm.fehlercode !== m.fehlercode)) continue;
    const damals = z.faelle.find((f) => f.id === t.fallIds[0]);
    const gast = z.buchungen.find((b) => b.id === damals?.buchungId)?.gast ?? '';
    const alt = z.wohnungen.find((w) => w.id === damals?.wohnungId)?.name ?? '';
    const um = (text: string) => fuelle(neutralisiere(text, gast, alt), buchung.gast, wohnung.name);
    merke(`Ticket ${t.id}, gelöst von ${t.loesung.von}`, um(t.loesung.gastText), t.loesung.art === 'anleitung' ? t.loesung.schritte.map(um) : []);
  }
  return aus;
}
