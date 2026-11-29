// Was immer gelten muss, egal in welcher Reihenfolge etwas passiert. Die Tests prüfen das nach jedem Schritt.
import { SCHWELLE_PRUEFUNG, vergleiche, vertrauen } from './abgleich.ts';
import { validiere } from './lernen.ts';
import { alarme, NOTFALL_ANSAGE, NOTFALLREGELN } from './notfall.ts';
import { erledigt, TEAMS } from './tickets.ts';
import type { Zustand } from './typen.ts';

export function verstoesse(z: Zustand): string[] {
  const v: string[] = [];
  const ticket = (id: string) => z.tickets.find((t) => t.id === id);

  for (const t of z.tickets) {
    if (!Object.hasOwn(TEAMS, t.team)) v.push(`${t.id}: kein gültiges Team`);
    const offeneVorgaenger = t.haengtAbVon.filter((id) => !ticket(id) || !erledigt(ticket(id)!));
    if (t.haengtAbVon.some((id) => !ticket(id))) v.push(`${t.id}: hängt von einem Ticket ab, das es nicht gibt`);
    if ((t.status === 'offen' || t.status === 'in_arbeit') && offeneVorgaenger.length) v.push(`${t.id}: ${t.status}, obwohl ${offeneVorgaenger.join(', ')} offen ist`);
    if (t.status === 'blockiert' && !offeneVorgaenger.length) v.push(`${t.id}: blockiert ohne offenen Vorgänger`);
    if (t.status === 'in_arbeit' && !t.bearbeiter) v.push(`${t.id}: in Arbeit ohne Bearbeiter`);
    const n = t.umfang.wohnungIds.length;
    if (t.umfang.art === 'buchung' && (!t.umfang.buchungId || n !== 1)) v.push(`${t.id}: Umfang Buchung unvollständig`);
    if (t.umfang.art === 'wohnung' && n !== 1) v.push(`${t.id}: Umfang Wohnung braucht eine Wohnung`);
    if (t.umfang.art === 'mehrere' && n < 2) v.push(`${t.id}: Umfang Mehrere braucht zwei Wohnungen`);
    if (new Set(t.umfang.wohnungIds).size !== n) v.push(`${t.id}: Wohnung doppelt im Umfang`);
    if (t.umfang.wohnungIds.some((id) => !z.wohnungen.some((w) => w.id === id))) v.push(`${t.id}: unbekannte Wohnung`);
    if (!t.verlauf.length) v.push(`${t.id}: kein Verlauf`);
    if ((t.dringlichkeit === 'kritisch') !== (t.art === 'notfall')) v.push(`${t.id}: "kritisch" gehört genau zu den Notfall-Tickets`);
    if (t.art === 'notfall' && t.team !== 'notdienst' && !erledigt(t)) v.push(`${t.id}: offener Notfall nicht beim Notdienst`);
    const kreis = (id: string, weg: string[]): boolean => weg.includes(id) || (ticket(id)?.haengtAbVon ?? []).some((x) => kreis(x, [...weg, id]));
    if (kreis(t.id, [])) v.push(`${t.id}: Abhängigkeit im Kreis`);
    // Zuständigkeit und Umfang
    if ((t.status === 'offen' || t.status === 'blockiert') && t.bearbeiter) v.push(`${t.id}: ${t.status}, trägt aber noch den Bearbeiter ${t.bearbeiter}`);
    if (!erledigt(t) && t.umfang.art === 'buchung' && z.buchungen.find((b) => b.id === t.umfang.buchungId)?.ausgecheckt) v.push(`${t.id}: hängt an einer Buchung, deren Gast abgereist ist`);
    if (t.art === 'notfall' && t.haengtAbVon.length) v.push(`${t.id}: Notfall wartet auf ein anderes Ticket`);
    if ((t.status === 'geloest') !== !!t.geloestUm) v.push(`${t.id}: Zeitpunkt der Lösung passt nicht zum Status`);
    if (t.loesung && t.status !== 'geloest') v.push(`${t.id}: Lösung an einem Ticket, das nicht gelöst ist`);
    // Eine offene Freigabe wartet auf jeden offenen Notfall und Mangel ihrer Wohnung (oder der hängt von Hand an ihr).
    if (t.art === 'freigabe' && !erledigt(t)) {
      const haengtAn = (von: string, ziel: string, weg: string[] = []): boolean => von === ziel || (!weg.includes(von) && (ticket(von)?.haengtAbVon ?? []).some((x) => haengtAn(x, ziel, [...weg, von])));
      for (const m of z.tickets) {
        if (erledigt(m) || (m.art !== 'gast' && m.art !== 'notfall') || m.umfang.art === 'buchung' || !m.umfang.wohnungIds.includes(t.umfang.wohnungIds[0])) continue;
        if (!haengtAn(t.id, m.id) && !haengtAn(m.id, t.id)) v.push(`${t.id}: Freigabe wartet nicht auf ${m.id}`);
      }
    }
  }
  // Notfälle: ein Alarm je Wohnung und Art, und wo Gas oder Stromgefahr offen ist, blinkt keine Lampe.
  const al = alarme(z);
  for (const a of al) {
    if (al.some((b) => b !== a && b.wohnungId === a.wohnungId && b.art === a.art)) v.push(`${a.ticketId}: zweiter Alarm ${a.art} in derselben Wohnung`);
    if (a.licht && al.some((b) => b.wohnungId === a.wohnungId && !NOTFALL_ANSAGE[b.art].licht)) v.push(`${a.ticketId}: Lampe blinkt, obwohl in der Wohnung Gas oder Stromgefahr offen ist`);
  }

  const lebendig = z.regeln.filter((r) => r.status === 'aktiv' || r.status === 'in_pruefung');
  for (const r of z.regeln) {
    if (r.fest) v.push(`${r.id}: feste Regel im veränderlichen Zustand`);
    if (!r.herkunft.bestaetigtVon?.trim() || ['System', 'Agent'].includes(r.herkunft.bestaetigtVon)) v.push(`${r.id}: ohne Menschen bestätigt`);
    if (r.team === 'notdienst') v.push(`${r.id}: gelernte Regel für den Notdienst`);
    if (typeof r.team !== 'string' || !Object.hasOwn(TEAMS, r.team)) v.push(`${r.id}: Team ist kein bekanntes Team`);
    if (Math.abs(r.vertrauen - vertrauen(r.erfolge, r.fehlschlaege)) > 1e-9) v.push(`${r.id}: Vertrauen passt nicht zu den Zählern`);
    if (r.status === 'aktiv' && r.vertrauen < SCHWELLE_PRUEFUNG) v.push(`${r.id}: aktiv trotz Vertrauen unter der Prüfschwelle`);
    if (r.erfolge < 0 || r.fehlschlaege < 0 || r.offen < 0) v.push(`${r.id}: negativer Zähler`);
    if (r.vorversionen.length !== r.version - 1) v.push(`${r.id}: Vorversionen passen nicht zur Versionsnummer`);
    if (r.ausloeser.klasse === 'unbekannt') v.push(`${r.id}: Auslöser ohne Problemklasse`);
    if (r.eskalation.dringlichkeit === 'kritisch') v.push(`${r.id}: "kritisch" vergibt nur die feste Notfallregel`);
    // Jede Version nach der ersten nennt den Menschen, der sie ausgelöst hat. Die alten Stände stehen lückenlos in Reihenfolge.
    for (const [i, alt] of r.vorversionen.entries()) if (alt.version !== i + 1) v.push(`${r.id}: Vorversion ${i + 1} trägt die Nummer ${alt.version}`);
    for (const stand of [...r.vorversionen.slice(1), ...(r.version > 1 ? [r] : [])]) {
      const von = stand.aenderung?.von?.trim();
      if (!von || ['System', 'Agent'].includes(von)) v.push(`${r.id} v${stand.version}: Version ohne Menschen`);
    }
  }
  // Was im Playbook lebt, hat die Prüfung bestanden, egal auf welchem Weg es hineinkam (gelernt, diktiert, von Hand geändert).
  for (const r of lebendig) {
    const fehler = validiere(r);
    if (fehler) v.push(`${r.id}: besteht die Prüfung nicht (${fehler})`);
  }
  for (const a of lebendig) for (const b of lebendig) if (a.id < b.id && vergleiche(a, b) === 'gleich') v.push(`${a.id} und ${b.id}: gleicher Auslöser`);
  if (NOTFALLREGELN.length !== 4 || !NOTFALLREGELN.every((r) => Object.isFrozen(r) && r.fest && r.team === 'notdienst')) v.push('Notfallregeln wurden verändert');
  if (!Object.isFrozen(NOTFALL_ANSAGE) || !Object.values(NOTFALL_ANSAGE).every((a) => Object.isFrozen(a) && Object.isFrozen(a.schritte) && a.schritte.length >= 3)) v.push('Notfall-Ansagen wurden verändert');
  if (NOTFALL_ANSAGE.gas.licht || NOTFALL_ANSAGE.strom.licht) v.push('Bei Gas und Stromgefahr darf nichts geschaltet werden');

  for (const f of z.faelle) {
    if (f.ergebnis === 'ohne_mensch' && (f.ticketId || !f.anwendungen.some((a) => a.ausgang === 'geholfen' && !a.freigabeVon))) v.push(`${f.id}: zählt als ohne Mensch, war es aber nicht`);
    if (f.ergebnis && f.status !== 'geschlossen') v.push(`${f.id}: Ergebnis ohne Abschluss`);
    if (f.notfall && f.ergebnis && f.ergebnis !== 'notfall') v.push(`${f.id}: Notfall falsch gezählt`);
    if (f.status === 'beim_team' && !f.ticketId) v.push(`${f.id}: beim Team ohne Ticket`);
    if (f.ticketId && !ticket(f.ticketId)) v.push(`${f.id}: Ticket fehlt`);
    if (f.status === 'beim_team' && f.ticketId && ticket(f.ticketId) && erledigt(ticket(f.ticketId)!)) v.push(`${f.id}: beim Team, aber Ticket ${f.ticketId} ist erledigt`);
    if ((f.status === 'wartet_auf_angabe' || f.status === 'wartet_auf_rueckmeldung') && z.buchungen.find((b) => b.id === f.buchungId)?.ausgecheckt) v.push(`${f.id}: wartet auf die Antwort eines abgereisten Gastes`);
    if (f.ticketId && ticket(f.ticketId) && !ticket(f.ticketId)!.fallIds.includes(f.id)) v.push(`${f.id}: Ticket ${f.ticketId} kennt den Fall nicht`);
  }
  for (const r of z.regeln) {
    const offen = z.faelle.flatMap((f) => f.anwendungen).filter((a) => a.regelId === r.id && a.version === r.version && a.ausgang === 'offen').length;
    if (offen !== r.offen) v.push(`${r.id}: Zähler "offen" ${r.offen}, tatsächlich ${offen}`);
  }
  for (const p of z.vorschlaege) {
    if (p.status === 'bestaetigt' && (!p.entschiedenVon?.trim() || ['System', 'Agent'].includes(p.entschiedenVon) || !p.ergebnis)) v.push(`${p.id}: bestätigt ohne Menschen`);
    if (z.faelle.find((f) => f.id === p.fallId)?.notfall) v.push(`${p.id}: Vorschlag aus einem Notfall`);
    if (p.quelle === 'loesung' ? !p.fallId || !p.ticketId : p.quelle !== 'anweisung' || !p.anweisung?.trim()) v.push(`${p.id}: Herkunft des Vorschlags unklar`);
    if (!p.geloestVon?.trim() || ['System', 'Agent'].includes(p.geloestVon)) v.push(`${p.id}: Vorschlag ohne Menschen`);
  }
  // Jede gelernte Regel lässt sich auf einen Vorschlag zurückführen, den ein Mensch bestätigt hat.
  for (const r of z.regeln) {
    if (r.herkunft.art === 'gelernt' && !z.vorschlaege.some((p) => p.status === 'bestaetigt' && p.quelle === 'loesung' && p.ergebnis?.regelId === r.id)) v.push(`${r.id}: gelernt ohne bestätigten Vorschlag`);
    if (r.herkunft.art === 'anweisung' && !z.vorschlaege.some((p) => p.status === 'bestaetigt' && p.quelle === 'anweisung' && p.ergebnis?.regelId === r.id)) v.push(`${r.id}: aus einer Anweisung, aber ohne bestätigten Vorschlag`);
    if (r.herkunft.art === 'fest') v.push(`${r.id}: feste Herkunft im veränderlichen Zustand`);
  }
  // Mithören und Terminal
  for (const g of Object.values(z.gespraeche)) {
    if (g.uebernommenVon !== undefined && (!g.uebernommenVon.trim() || ['System', 'Agent'].includes(g.uebernommenVon))) v.push(`Gespräch ${g.buchungId}: übernommen ohne Menschen`);
    if (g.uebernommenVon && z.buchungen.find((b) => b.id === g.buchungId)?.ausgecheckt) v.push(`Gespräch ${g.buchungId}: übernommen, obwohl der Gast weg ist`);
    for (const n of g.nachrichten) if (n.notfall && (n.fremd?.sprache !== 'en' || !n.schritte?.length)) v.push(`${n.id}: Notfall-Antwort ohne feste Schritte`);
  }
  for (const e of z.terminal) {
    if (!e.von?.trim() || ['System', 'Agent'].includes(e.von)) v.push(`${e.id}: Terminal-Eintrag ohne Menschen`);
    if (e.vorschlagId && !z.vorschlaege.some((p) => p.id === e.vorschlagId)) v.push(`${e.id}: verweist auf einen Vorschlag, den es nicht gibt`);
  }
  return v;
}
