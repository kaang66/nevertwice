// Die Lernlogik. Aus einer menschlichen Lösung wird ein Regel-Vorschlag, geprüft gegen das Playbook.
// Aktiv wird eine Regel nur durch bestaetige() oder gibFrei(), und beide verlangen einen Menschen.
import { entscheide, gleicheHandlung, gewicht, markeImFall, passung, zentralBeheizt, SCHWELLE_PRUEFUNG, vergleiche, vertrauen } from './abgleich.ts';
import { beschreibe, nenne, saeubere, VOKABULAR } from './erkennung.ts';
import { buchungVon, fallVon, mensch, regelVon, stempel, wohnungVon } from './hilfen.ts';
import { NOTFALLREGELN } from './notfall.ts';
import { TEAMS } from './tickets.ts';
import { Regelverstoss } from './typen.ts';
import type { Aenderung, Anwendung, Bedingung, Entscheidung, Entwurf, Fall, Herkunft, Muster, Pruefung, Regel, Schritt, Ticket, Umgebung, Vorschlag, Zustand } from './typen.ts';

const prozent = (v: number) => `${Math.round(v * 100)} %`;
const maske = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---------- Verallgemeinern ----------

// Namen raus, Platzhalter rein. Beim Anwenden setzt fuelle() den aktuellen Gast und die aktuelle Wohnung ein.
export function neutralisiere(text: string, gast: string, wohnungName = ''): string {
  let t = text;
  const [vor = '', ...rest] = gast.trim().split(/\s+/);
  const nach = rest.join(' '); // "de Vries" ist ein Nachname, nicht zwei
  const letzter = rest.at(-1) ?? ''; // "Frau Schmidt" bei Anna Maria Schmidt
  const wort = (name: string) => `(?<![\\wäöüß])${maske(name)}(?![\\wäöüß])`;
  const anrede = '(?:Frau|Herrn?|Mrs?|Ms)\\.?\\s+';
  // "Frau Brandt", "Lena Brandt", "Brandt" und "Lena" werden alle derselbe Platzhalter.
  // Mit Anrede oder Vorname davor ist es sicher der Name, auch klein geschrieben.
  if (nach.length > 1) {
    const name = `(?:${wort(nach)}|${wort(letzter)})`;
    t = t.replace(new RegExp(`${anrede}(?:${wort(vor)}\\s+)?${name}|${wort(vor)}\\s+${name}`, 'gi'), '{gast}');
    // Der Nachname allein nur in seiner Schreibweise: Bei Gästin "Lea Lange" bleibt "nicht zu lange drücken" stehen.
    for (const n of new Set([nach, letzter])) if (n.length > 1) t = t.replace(new RegExp(wort(n), 'g'), '{gast}');
  }
  if (vor.length > 1) t = t.replace(new RegExp(wort(vor), 'gi'), '{gast}');
  if (wohnungName) t = t.replace(new RegExp(maske(wohnungName), 'gi'), '{wohnung}');
  return t.trim();
}
export const fuelle = (text: string, gast: string, wohnungName: string): string =>
  text.replaceAll('{gast}', gast.split(' ')[0]).replaceAll('{wohnung}', wohnungName);

export type Loesung = { art: 'anleitung' | 'einsatz'; schritte: string[]; gastText: string };

// Aus "Spülmaschine in Wohnung 12 blinkt E24" wird "Spülmaschine (Bosch), Fehler E24":
// Wohnung und Gast fallen weg. Gibt es einen Fehlercode, fallen auch die Merkmale weg (der Code sagt genug),
// dafür kommt die Marke als Bedingung dazu, weil derselbe Code bei jedem Hersteller etwas anderes heißt.
export function verallgemeinere(z: Zustand, fall: Fall, ticket: Ticket, loesung: Loesung): { entwurf: Entwurf; weggelassen: string[]; bezugRegelId?: string } {
  const wohnung = wohnungVon(z, fall.wohnungId);
  const buchung = buchungVon(z, fall.buchungId);
  const m = fall.merkmale;
  const weggelassen = [`Wohnung „${wohnung.name}“`, `Gast ${buchung.gast}`];
  const neutral = (t: string) => neutralisiere(t, buchung.gast, wohnung.name);

  let muster: Muster = { ausloeser: saeubere({ klasse: m.klasse, geraet: m.geraet, fehlercode: m.fehlercode, symptome: m.fehlercode ? [] : m.symptome }), bedingungen: [] };
  if (m.fehlercode && m.symptome.length) weggelassen.push(`Merkmal „${m.symptome.map(nenne).join(', ')}“ (der Fehlercode reicht)`);
  const marke = markeImFall(m, wohnung);
  if (m.fehlercode && marke) muster.bedingungen.push({ feld: 'marke', wert: marke });
  // Heizung und Warmwasser ohne eigene Therme kommen vom Haus (Zentralheizung). Was dort hilft, gilt nur in diesem Haus,
  // nie in einer Wohnung mit eigener Therme (Arbio S04: Vorderhaus Lindenhof, Wartung durch die Hausverwaltung).
  const zentral = ['heizung', 'therme'].includes(m.geraet ?? '') && zentralBeheizt(wohnung);
  if (zentral && wohnung.haus) muster.bedingungen.push({ feld: 'haus', wert: wohnung.haus });

  // Hat in diesem Fall eine Regel nicht geholfen? Dann geht es um genau deren Auslöser: ersetzen oder Ausnahme.
  const gescheitert = [...fall.anwendungen].reverse().find((a) => a.ausgang === 'nicht_geholfen' || a.ausgang === 'ueberstimmt');
  const bezug = gescheitert && z.regeln.find((r) => r.id === gescheitert.regelId && r.status !== 'stillgelegt');
  if (bezug) muster = { ausloeser: structuredClone(bezug.ausloeser), bedingungen: structuredClone(bezug.bedingungen) };

  const schritte: Schritt[] =
    loesung.art === 'anleitung'
      ? loesung.schritte.map((s) => s.trim()).filter(Boolean).map((text) => ({ art: 'anleitung', text: neutral(text) }))
      : [{ art: 'ticket', titel: beschreibe(muster.ausloeser) }];
  return {
    entwurf: { ...muster, schritte, team: ticket.team, eskalation: { dringlichkeit: ticket.dringlichkeit === 'dringend' ? 'hoch' : ticket.dringlichkeit }, gastText: neutral(loesung.gastText), umfang: ticket.umfang.art },
    weggelassen,
    bezugRegelId: bezug?.id,
  };
}

// ---------- Prüfen ----------

const GERAETEKLASSEN = new Set(['geraet', 'wlan', 'zugang']);
const DRINGLICH: unknown[] = ['normal', 'hoch', 'dringend'];
// Ein Regeltext geht an jeden Gast, auf den die Regel passt. Deshalb Obergrenzen, und zwar als Ablehnung, nie als stilles Kürzen.
const MAX = { schritte: 12, schritt: 500, gastText: 1000, bedingung: 80 };

export function validiere(e: Entwurf): string | undefined {
  const a = e.ausloeser;
  if (a.klasse === 'unbekannt') return 'Problemklasse fehlt.';
  if (GERAETEKLASSEN.has(a.klasse) && !a.geraet) return 'Gerät fehlt.';
  if (GERAETEKLASSEN.has(a.klasse) && !a.fehlercode && !a.symptome.length) return 'Auslöser zu breit: Fehlercode oder Merkmal nötig.';
  // Nur die Klasse als Auslöser ("irgendetwas zur Buchung") darf ein Team zuweisen, aber nie allein antworten.
  if (!a.geraet && !a.fehlercode && !a.symptome.length && e.schritte.some((s) => s.art !== 'ticket')) return `Auslöser zu breit: So würde die Regel jede Meldung der Art „${nenne(a.klasse)}“ allein beantworten. Ein Merkmal ergänzen.`;
  if (a.fehlercode && !a.geraet) return 'Ein Fehlercode braucht ein Gerät.';
  if (!e.schritte.length) return 'Schritte fehlen.';
  if (e.schritte.length > MAX.schritte) return `Zu viele Schritte: höchstens ${MAX.schritte}.`;
  if (e.schritte.some((s) => s.art === 'anleitung' && !s.text.trim())) return 'Ein Schritt hat keinen Text.';
  if (e.schritte.some((s) => (s.art === 'anleitung' ? s.text : s.art === 'ticket' ? s.titel : '').length > MAX.schritt)) return `Ein Schritt ist zu lang: höchstens ${MAX.schritt} Zeichen.`;
  if (!e.gastText.trim()) return 'Text für den Gast fehlt.';
  if (e.gastText.length > MAX.gastText) return `Text für den Gast ist zu lang: höchstens ${MAX.gastText} Zeichen.`;
  if (typeof e.team !== 'string' || !Object.hasOwn(TEAMS, e.team)) return 'Team fehlt.';
  if (!DRINGLICH.includes(e.eskalation?.dringlichkeit)) return 'Dringlichkeit ungültig: normal, hoch oder dringend. „Kritisch“ vergeben nur die festen Notfallregeln.';
  if (e.team === 'notdienst') return 'Der Notdienst gehört den festen Notfallregeln. Notfälle werden nicht gelernt.';
  const felder = e.bedingungen.map((b) => b.feld);
  if (new Set(felder).size !== felder.length) return 'Eine Bedingung steht doppelt da.';
  if (e.bedingungen.some((b) => !b.wert.trim())) return 'Eine Bedingung hat keinen Wert.';
  if (e.bedingungen.some((b) => b.wert.length > MAX.bedingung)) return 'Eine Bedingung ist zu lang.';
  if (felder.includes('marke') && !a.geraet) return 'Eine Marke braucht ein Gerät.';
  return undefined;
}

// Gleiche Lösung, ähnlicher Auslöser: Was beiden gemeinsam ist, kann eine einzige Regel werden.
// Nur wenn Gerät, Fehlercode und Bedingungen gleich sind und danach noch etwas Eindeutiges übrig bleibt.
function gemeinsam(e: Muster, r: Muster): Muster | undefined {
  const a = e.ausloeser;
  const b = r.ausloeser;
  const bed = (x: Bedingung[]) => x.map((c) => `${c.feld}=${c.wert.toLowerCase()}`).sort().join('|');
  if (a.klasse !== b.klasse || a.geraet !== b.geraet || a.fehlercode !== b.fehlercode || bed(e.bedingungen) !== bed(r.bedingungen)) return undefined;
  const symptome = a.symptome.filter((s) => b.symptome.includes(s));
  if (!a.fehlercode && !symptome.length) return undefined;
  if (symptome.length === b.symptome.length) return undefined; // r deckt das schon ab
  return { ausloeser: saeubere({ ...b, symptome }), bedingungen: structuredClone(r.bedingungen) };
}

// Eine Regel für eine Wohnung oder ein Haus, das es nicht gibt, würde nie greifen. Meist ist es ein Tippfehler.
function ortFehlt(z: Zustand, e: Entwurf): string | undefined {
  for (const b of e.bedingungen) {
    if (b.feld === 'wohnung' && !z.wohnungen.some((w) => w.id === b.wert)) return `Die Wohnung „${b.wert}“ gibt es nicht.`;
    if (b.feld === 'haus' && !z.wohnungen.some((w) => w.haus.trim().toLowerCase() === b.wert.trim().toLowerCase())) return `Das Haus „${b.wert}“ gibt es nicht.`;
  }
  return undefined;
}

export function pruefe(z: Zustand, e: Entwurf, ausserRegel?: string): Pruefung {
  const p: Pruefung = { gesperrt: validiere(e) ?? ortFehlt(z, e), widersprueche: [], hinweise: [] };
  if (e.ausloeser.fehlercode && !e.bedingungen.some((b) => b.feld === 'marke')) p.hinweise.push('Fehlercode ohne Marke: Die Regel gilt dann für jede Marke. Derselbe Code heißt bei jedem Hersteller etwas anderes.');
  for (const r of z.regeln) {
    if (r.id === ausserRegel || (r.status !== 'aktiv' && r.status !== 'in_pruefung')) continue;
    const lage = vergleiche(e, r);
    if (lage === 'getrennt') continue;
    const selbeLoesung = gleicheHandlung(e, r);
    const name = `${r.id} (${beschreibe(r.ausloeser, r.bedingungen.find((b) => b.feld === 'marke')?.wert)})`;
    if (lage === 'gleich') {
      if (selbeLoesung) p.dublette ??= r.id;
      else p.widersprueche.push(r.id);
    } else if (selbeLoesung && lage !== 'spezieller' && gemeinsam(e, r)) {
      p.erweiterbar ??= r.id;
      p.hinweise.push(`Gleiche Lösung wie ${name}. Beide lassen sich zu einer Regel zusammenlegen.`);
    } else if (lage === 'spezieller') {
      p.hinweise.push(selbeLoesung ? `${name} deckt das mit derselben Lösung schon ab.` : `Spezieller als ${name}. Die neue Regel hat in ihrem Fall Vorrang.`);
    } else if (lage === 'allgemeiner') {
      p.hinweise.push(`Allgemeiner als ${name}. ${r.id} behält in seinem Fall Vorrang.`);
    } else if (!selbeLoesung) {
      const [ge, gr] = [gewicht(e), gewicht(r)];
      p.hinweise.push(ge === gr ? `Kann gleichzeitig mit ${name} zutreffen. Dann entscheidet ein Mensch.` : `Kann gleichzeitig mit ${name} zutreffen. Dann gewinnt ${ge > gr ? 'die neue Regel' : r.id}.`);
    }
  }
  return p;
}

// ---------- Vorschlag anlegen, ändern, entscheiden ----------

export function schlageVor(z: Zustand, u: Umgebung, ticket: Ticket, fall: Fall, loesung: Loesung, person: string): Vorschlag {
  const geloestVon = mensch(person);
  for (const alt of z.vorschlaege) {
    if (alt.ticketId !== ticket.id || alt.status !== 'offen') continue;
    Object.assign(alt, { status: 'abgelehnt', entschiedenVon: 'System', entschiedenUm: stempel(u) }); // überholt durch die neue Lösung
  }
  const { entwurf, weggelassen, bezugRegelId } = verallgemeinere(z, fall, ticket, loesung);
  const v: Vorschlag = {
    id: `V-${++z.zaehler.vorschlag}`,
    status: 'offen',
    quelle: 'loesung',
    fallId: fall.id,
    ticketId: ticket.id,
    bezugRegelId,
    entwurf,
    weggelassen,
    pruefung: pruefe(z, entwurf),
    gastRueckmeldung: loesung.art === 'anleitung' ? 'offen' : 'entfaellt',
    geloestVon,
    erstelltUm: stempel(u),
  };
  z.vorschlaege.push(v);
  return v;
}

// Ein Mitarbeiter diktiert dem Agenten eine Regel. Auch daraus wird nur ein Vorschlag: gleiche Prüfung, gleiche Bestätigung.
export function schlageAnweisungVor(z: Zustand, u: Umgebung, entwurf: Entwurf, anweisung: string, person: string, weggelassen: string[] = []): Vorschlag {
  const geloestVon = mensch(person);
  const v: Vorschlag = {
    id: `V-${++z.zaehler.vorschlag}`,
    status: 'offen',
    quelle: 'anweisung',
    anweisung: anweisung.trim().slice(0, 500),
    entwurf,
    weggelassen,
    pruefung: pruefe(z, entwurf),
    gastRueckmeldung: 'entfaellt',
    geloestVon,
    erstelltUm: stempel(u),
  };
  z.vorschlaege.push(v);
  return v;
}

const offenerVorschlag = (z: Zustand, id: string): Vorschlag => {
  const v = z.vorschlaege.find((x) => x.id === id);
  if (!v) throw new Regelverstoss(`Vorschlag ${id} gibt es nicht`);
  if (v.status !== 'offen') throw new Regelverstoss(`Vorschlag ${id} ist schon entschieden`);
  return v;
};

// Nimmt nur an, was ein Entwurf haben darf. Alles aus dem Browser läuft hier durch.
export function leseEntwurf(roh: any): Entwurf {
  const text = (x: unknown) => (typeof x === 'string' ? x.trim() : '');
  const a = roh?.ausloeser ?? {};
  const klasse = VOKABULAR.klassen.find((k) => k.key === a.klasse)?.key ?? 'unbekannt';
  const schritte: Schritt[] = [];
  for (const s of Array.isArray(roh?.schritte) ? roh.schritte : []) {
    if (s?.art === 'anleitung' && text(s.text)) schritte.push({ art: 'anleitung', text: text(s.text) });
    else if (s?.art === 'ticket') schritte.push({ art: 'ticket', titel: text(s.titel) || 'Einsatz' });
    else if (s?.art === 'schalten' && ['licht', 'router'].includes(s.geraet) && ['an', 'aus', 'neustart'].includes(s.aktion)) schritte.push({ art: 'schalten', geraet: s.geraet, aktion: s.aktion });
  }
  const bedingungen: Bedingung[] = [];
  for (const b of Array.isArray(roh?.bedingungen) ? roh.bedingungen : []) if (['marke', 'wohnung', 'haus'].includes(b?.feld) && text(b.wert)) bedingungen.push({ feld: b.feld, wert: text(b.wert) });
  return {
    ausloeser: saeubere({
      klasse,
      geraet: VOKABULAR.geraete.find((g) => g.key === a.geraet)?.key,
      fehlercode: /^[A-Za-z]{0,2}[ -]?\d{1,3}$/.test(text(a.fehlercode)) ? text(a.fehlercode) : undefined,
      symptome: (Array.isArray(a.symptome) ? a.symptome : []).filter((s: unknown) => VOKABULAR.symptome.some((x) => x.key === s)),
    }),
    bedingungen,
    schritte,
    team: typeof roh?.team === 'string' ? roh.team : undefined,
    eskalation: { dringlichkeit: DRINGLICH.includes(roh?.eskalation?.dringlichkeit) ? roh.eskalation.dringlichkeit : 'normal' },
    gastText: text(roh?.gastText),
    umfang: ['buchung', 'wohnung', 'mehrere'].includes(roh?.umfang) ? roh.umfang : 'buchung',
  };
}

export function aendereVorschlag(z: Zustand, id: string, roh: unknown): Vorschlag {
  const v = offenerVorschlag(z, id);
  const [alt, neu] = [v.entwurf, leseEntwurf(roh)];
  v.entwurf = neu;
  v.pruefung = pruefe(z, neu);
  // Anderes Gerät, anderer Fehler oder andere Schritte: Das Ja des Gastes galt der alten Lösung und zählt für diese nicht.
  const [a, n] = [alt.ausloeser, neu.ausloeser];
  const andere = a.klasse !== n.klasse || a.geraet !== n.geraet || a.fehlercode !== n.fehlercode || !gleicheHandlung({ ...alt, team: neu.team }, neu);
  if (andere && (v.gastRueckmeldung === 'geholfen' || v.gastRueckmeldung === 'offen')) v.gastRueckmeldung = 'entfaellt';
  return v;
}

function bewerte(u: Umgebung, r: Regel): void {
  r.vertrauen = vertrauen(r.erfolge, r.fehlschlaege);
  if (r.status === 'aktiv' && r.vertrauen < SCHWELLE_PRUEFUNG) {
    r.status = 'in_pruefung';
    r.verlauf.push({ um: stempel(u), text: `automatisch zurück in die Prüfung: Vertrauen ${prozent(r.vertrauen)}` });
  }
}

// Neue Version: alter Stand wandert in die Vorversionen, Zähler fangen neu an.
function neueVersion(u: Umgebung, r: Regel, aenderung: Partial<Entwurf>, herkunft: Herkunft, art: Aenderung['art'], text: string): Regel {
  const { vorversionen, ...alt } = r;
  vorversionen.push(structuredClone(alt));
  Object.assign(r, structuredClone(aenderung), { version: r.version + 1, status: 'aktiv', herkunft, erfolge: 0, fehlschlaege: 0, offen: 0 });
  r.vertrauen = vertrauen(0, 0);
  r.aenderung = { um: stempel(u), von: herkunft.bestaetigtVon, art, text };
  r.verlauf.push({ um: stempel(u), text });
  return r;
}

function neueRegel(z: Zustand, u: Umgebung, e: Entwurf, herkunft: Herkunft, text: string): Regel {
  const r: Regel = {
    ...structuredClone(e),
    id: `R-${++z.zaehler.regel}`,
    version: 1,
    status: 'aktiv',
    fest: false,
    ausnahmen: [],
    herkunft,
    erfolge: 0,
    fehlschlaege: 0,
    offen: 0,
    vertrauen: vertrauen(0, 0),
    vorversionen: [],
    verlauf: [{ um: stempel(u), text }],
  };
  z.regeln.push(r);
  return r;
}

// Der einzige Weg, auf dem aus einem Vorschlag eine aktive Regel wird.
export function bestaetige(z: Zustand, u: Umgebung, id: string, person: string, entscheidung?: Entscheidung): Regel {
  const v = offenerVorschlag(z, id);
  const name = mensch(person);
  const fall = v.fallId ? fallVon(z, v.fallId) : undefined;
  if (fall?.notfall) throw new Regelverstoss('Notfälle werden nicht gelernt.');
  const woher = v.fallId ? `Fall ${v.fallId}` : `Anweisung von ${v.geloestVon}`;
  if (v.gastRueckmeldung === 'nicht_geholfen') throw new Regelverstoss('Diese Lösung hat dem Gast nicht geholfen. Daraus wird keine Regel.');
  const p = (v.pruefung = pruefe(z, v.entwurf));
  if (p.gesperrt) throw new Regelverstoss(p.gesperrt);
  const herkunft: Herkunft = { art: v.quelle === 'anweisung' ? 'anweisung' : 'gelernt', fallId: v.fallId, ticketId: v.ticketId, geloestVon: v.geloestVon, bestaetigtVon: name, bestaetigtUm: stempel(u) };
  const frei = (e: Entwurf, ausser?: string) => {
    const q = pruefe(z, e, ausser);
    if (q.gesperrt) throw new Regelverstoss(q.gesperrt);
    if (q.dublette || q.widersprueche.length) throw new Regelverstoss(`Das würde mit ${q.dublette ?? q.widersprueche[0]} zusammenfallen.`);
  };

  let regel: Regel;
  let art: NonNullable<Vorschlag['ergebnis']>['art'];
  if (entscheidung === 'erweitern') {
    if (!p.erweiterbar) throw new Regelverstoss('Hier gibt es nichts zusammenzulegen.');
    const ziel = regelVon(z, p.erweiterbar);
    const muster = gemeinsam(v.entwurf, ziel)!;
    frei({ ...v.entwurf, ...muster }, ziel.id);
    regel = neueVersion(u, ziel, muster, herkunft, 'erweitert', `Auslöser erweitert nach ${woher}, bestätigt von ${name}`);
    art = 'erweitert';
  } else if (p.dublette) {
    regel = regelVon(z, p.dublette);
    if (regel.status === 'in_pruefung') neueVersion(u, regel, {}, { ...regel.herkunft, bestaetigtVon: name, bestaetigtUm: stempel(u) }, 'bestaetigt', `nach ${woher} erneut bestätigt von ${name}, wieder aktiv`);
    else regel.verlauf.push({ um: stempel(u), text: `durch ${woher} erneut bestätigt von ${name}` });
    art = 'zusammengefuehrt';
  } else if (p.widersprueche.length) {
    const alt = regelVon(z, p.widersprueche[0]);
    if (entscheidung === 'ersetzen') {
      const { ausloeser, bedingungen, ...handlung } = v.entwurf;
      regel = neueVersion(u, alt, handlung, herkunft, 'ersetzt', `Lösung ersetzt nach ${woher}, bestätigt von ${name}`);
      art = 'ersetzt';
    } else if (entscheidung === 'nur_hier') {
      if (!fall) throw new Regelverstoss('„Nur für diese Wohnung“ geht nur bei einem Vorschlag aus einem Fall. Bei einer Anweisung die Wohnung als Bedingung eintragen.');
      const hier: Entwurf = { ...v.entwurf, bedingungen: [...v.entwurf.bedingungen.filter((b) => b.feld !== 'wohnung'), { feld: 'wohnung', wert: fall.wohnungId }] };
      frei(hier);
      if (!alt.ausnahmen.some((x) => x.wohnungId === fall.wohnungId)) alt.ausnahmen.push({ wohnungId: fall.wohnungId, grund: `eigene Regel nach Fall ${v.fallId}`, von: name, um: stempel(u) });
      alt.verlauf.push({ um: stempel(u), text: `Ausnahme für ${wohnungVon(z, fall.wohnungId).name}, eingetragen von ${name}` });
      regel = neueRegel(z, u, hier, herkunft, `gelernt aus ${woher} als Ausnahme zu ${alt.id}, bestätigt von ${name}`);
      art = 'ausnahme';
    } else {
      throw new Regelverstoss(`Widerspruch zu ${alt.id}: gleicher Auslöser, andere Lösung. Ersetzen oder nur für diese Wohnung?`);
    }
  } else {
    regel = neueRegel(z, u, v.entwurf, herkunft, v.fallId ? `gelernt aus ${woher}, bestätigt von ${name}` : `angelegt nach ${woher}, bestätigt von ${name}`);
    art = 'neu';
  }

  // Die Lösung hat dem Gast schon einmal geholfen: Das ist der erste Erfolg der Regel.
  if (v.gastRueckmeldung === 'geholfen' && art !== 'zusammengefuehrt') {
    regel.erfolge++;
    bewerte(u, regel);
  }
  Object.assign(v, { status: 'bestaetigt', entschiedenVon: name, entschiedenUm: stempel(u), ergebnis: { art, regelId: regel.id, version: regel.version } });
  return regel;
}

export function lehneAb(z: Zustand, u: Umgebung, id: string, person: string): Vorschlag {
  const v = offenerVorschlag(z, id);
  return Object.assign(v, { status: 'abgelehnt', entschiedenVon: mensch(person), entschiedenUm: stempel(u) });
}

// Der Gast meldet zurück, ob die Lösung des Teams geholfen hat. Kommt die Rückmeldung nach der Bestätigung, zählt sie für die Regel.
export function rueckmeldungZurLoesung(z: Zustand, u: Umgebung, ticketId: string, geholfen: boolean): void {
  // Bei einem Haus-Ticket antworten mehrere Gäste. Ein Nein wiegt schwerer als ein Ja davor, danach zählt nichts mehr.
  const v = [...z.vorschlaege].reverse().find((x) => x.ticketId === ticketId && (x.status !== 'abgelehnt' || x.entschiedenVon !== 'System'));
  if (!v || (v.gastRueckmeldung !== 'offen' && v.gastRueckmeldung !== 'geholfen')) return;
  v.gastRueckmeldung = geholfen ? 'geholfen' : 'nicht_geholfen';
  const e = v.ergebnis;
  const r = e && e.art !== 'zusammengefuehrt' ? z.regeln.find((x) => x.id === e.regelId && x.version === e.version) : undefined;
  if (!r) return;
  if (geholfen) r.erfolge++;
  else r.fehlschlaege++;
  r.verlauf.push({ um: stempel(u), text: geholfen ? 'Gast bestätigt: Die Lösung hat geholfen' : 'Gast meldet: Die Lösung hat nicht geholfen' });
  bewerte(u, r);
}

// ---------- Anwenden und Korrigieren ----------

export function merkeAnwendung(z: Zustand, u: Umgebung, fall: Fall, regel: Regel, freigabeVon?: string): Anwendung {
  const a: Anwendung = { regelId: regel.id, version: regel.version, um: stempel(u), ausgang: 'offen', freigabeVon };
  fall.anwendungen.push(a);
  if (!regel.fest) regel.offen++;
  return a;
}

// buchungId kommt nur vom Gast: Dessen „nein“ zählt je Regelversion und Buchung einmal, sonst schickt ein Gast mit zwei Fällen eine Regel für alle in die Prüfung.
export function meldeAusgang(z: Zustand, u: Umgebung, a: Anwendung, ausgang: 'geholfen' | 'nicht_geholfen' | 'abgebrochen', buchungId?: string): void {
  if (a.ausgang !== 'offen') return;
  a.ausgang = ausgang;
  const r = z.regeln.find((x) => x.id === a.regelId && x.version === a.version);
  if (!r) return; // feste Regel oder inzwischen neue Version: zählt nicht
  r.offen = Math.max(0, r.offen - 1);
  const schonGezaehlt = buchungId !== undefined && z.faelle.some((f) => f.buchungId === buchungId && f.anwendungen.some((x) => x !== a && x.regelId === a.regelId && x.version === a.version && x.ausgang === ausgang));
  // je Buchung zählt ein "ja" oder "nein" nur einmal, sonst bläst ein Gast die Zahl auf
  if (ausgang === 'geholfen' && !schonGezaehlt) r.erfolge++;
  if (ausgang === 'nicht_geholfen' && !schonGezaehlt) r.fehlschlaege++;
  bewerte(u, r);
}

// Ein Mensch sagt: Der Agent lag hier falsch. Die Regel bekommt eine Ausnahme für die Wohnung oder geht zurück in die Prüfung.
export function ueberstimme(z: Zustand, u: Umgebung, fall: Fall, person: string, art: 'ausnahme' | 'pruefung'): Regel {
  const name = mensch(person);
  const a = [...fall.anwendungen].reverse().find((x) => x.ausgang === 'offen' || x.ausgang === 'geholfen');
  if (!a) throw new Regelverstoss(`In Fall ${fall.id} gibt es keine Regel-Anwendung zum Überstimmen`);
  if (NOTFALLREGELN.some((n) => n.id === a.regelId)) throw new Regelverstoss('Feste Notfallregeln lassen sich nicht überstimmen.');
  const r = regelVon(z, a.regelId);
  if (r.version === a.version) {
    if (a.ausgang === 'geholfen') r.erfolge = Math.max(0, r.erfolge - 1);
    else r.offen = Math.max(0, r.offen - 1);
    r.fehlschlaege++;
  }
  a.ausgang = 'ueberstimmt';
  const wohnung = wohnungVon(z, fall.wohnungId);
  if (art === 'ausnahme') {
    if (!r.ausnahmen.some((x) => x.wohnungId === wohnung.id)) r.ausnahmen.push({ wohnungId: wohnung.id, grund: `überstimmt in Fall ${fall.id}`, von: name, um: stempel(u) });
    r.verlauf.push({ um: stempel(u), text: `${name} überstimmt den Agenten in Fall ${fall.id}: Ausnahme für ${wohnung.name}` });
  } else {
    if (r.status === 'aktiv') r.status = 'in_pruefung';
    r.verlauf.push({ um: stempel(u), text: `${name} überstimmt den Agenten in Fall ${fall.id}: zurück in die Prüfung` });
  }
  bewerte(u, r);
  return r;
}

function aenderbar(z: Zustand, id: string): Regel {
  if (NOTFALLREGELN.some((n) => n.id === id)) throw new Regelverstoss('Feste Notfallregeln lassen sich nicht ändern.');
  return regelVon(z, id);
}

// Regel aus der Prüfung zurück in den Betrieb. Nur ein Mensch, und die Zähler fangen neu an.
export function gibFrei(z: Zustand, u: Umgebung, id: string, person: string): Regel {
  const r = aenderbar(z, id);
  const name = mensch(person);
  if (r.status !== 'in_pruefung') throw new Regelverstoss(`Regel ${id} ist nicht in Prüfung`);
  return neueVersion(u, r, {}, { ...r.herkunft, bestaetigtVon: name, bestaetigtUm: stempel(u) }, 'freigabe', `nach Prüfung wieder freigegeben von ${name}`);
}

export function legeStill(z: Zustand, u: Umgebung, id: string, person: string): Regel {
  const r = aenderbar(z, id);
  const name = mensch(person);
  r.status = 'stillgelegt';
  r.verlauf.push({ um: stempel(u), text: `stillgelegt von ${name}` });
  return r;
}

// ---------- Von Hand ändern ----------

const teamName = (t: string) => (TEAMS as Record<string, string>)[t] ?? t;
const schrittText = (s: Schritt) => (s.art === 'anleitung' ? s.text : s.art === 'schalten' ? `${s.geraet === 'licht' ? 'Licht' : 'Router'} ${s.aktion === 'neustart' ? 'neu starten' : s.aktion}` : `Ticket: ${s.titel}`);
const bedText = (b: Bedingung[]) => (b.length ? b.map((x) => `${x.feld} = ${x.wert}`).join(', ') : 'keine');

// Was sich zwischen zwei Ständen einer Regel geändert hat, in Worten. Steht im Verlauf und im Versionsvergleich des Playbooks.
export function unterschied(alt: Entwurf, neu: Entwurf): string[] {
  const u: string[] = [];
  const marke = (e: Entwurf) => e.bedingungen.find((b) => b.feld === 'marke')?.wert;
  const [a, n] = [beschreibe(alt.ausloeser, marke(alt)), beschreibe(neu.ausloeser, marke(neu))];
  // Marke und Haus vergleicht der Abgleich ohne Groß- und Kleinschreibung. Eine reine Schreibweise ist deshalb keine Änderung.
  if (a.toLowerCase() !== n.toLowerCase()) u.push(`Auslöser: ${a} → ${n}`);
  else if (alt.ausloeser.klasse !== neu.ausloeser.klasse) u.push(`Auslöser: Problemklasse ${nenne(alt.ausloeser.klasse)} → ${nenne(neu.ausloeser.klasse)}`);
  const rest = (e: Entwurf) => e.bedingungen.filter((b) => b.feld !== 'marke').sort((x, y) => x.feld.localeCompare(y.feld));
  if (bedText(rest(alt)).toLowerCase() !== bedText(rest(neu)).toLowerCase()) u.push(`Bedingungen: ${bedText(rest(alt))} → ${bedText(rest(neu))}`);
  const [sa, sn] = [alt.schritte.map(schrittText), neu.schritte.map(schrittText)];
  if (JSON.stringify(sa) !== JSON.stringify(sn)) u.push(`Schritte: ${sa.length} → ${sn.length} (${sn.filter((x) => !sa.includes(x)).length} neu, ${sa.filter((x) => !sn.includes(x)).length} gestrichen)`);
  if (alt.team !== neu.team) u.push(`Team: ${teamName(alt.team)} → ${teamName(neu.team)}`);
  if (alt.eskalation.dringlichkeit !== neu.eskalation.dringlichkeit) u.push(`Dringlichkeit: ${alt.eskalation.dringlichkeit} → ${neu.eskalation.dringlichkeit}`);
  if (alt.gastText.trim() !== neu.gastText.trim()) u.push('Text für den Gast geändert');
  if (alt.umfang !== neu.umfang) u.push(`Umfang: ${alt.umfang} → ${neu.umfang}`);
  return u;
}

// Vorab-Prüfung für die Oberfläche: Was würde passieren, wenn man das so speichert? Ändert nichts.
export function pruefeAenderung(z: Zustand, id: string, roh: unknown): { entwurf: Entwurf; pruefung: Pruefung; aenderungen: string[]; fehler?: string } {
  const r = aenderbar(z, id);
  const entwurf = leseEntwurf(roh);
  // Fehlende oder ungültige Dringlichkeit stuft eine Regel nie still herab: Dann bleibt, was sie hat.
  if (!DRINGLICH.includes((roh as { eskalation?: { dringlichkeit?: unknown } } | null)?.eskalation?.dringlichkeit)) entwurf.eskalation.dringlichkeit = r.eskalation.dringlichkeit;
  const pruefung = pruefe(z, entwurf, id);
  const aenderungen = unterschied(r, entwurf);
  const fehler =
    r.status === 'stillgelegt'
      ? `Regel ${id} ist stillgelegt und lässt sich nicht mehr ändern.`
      : (pruefung.gesperrt ??
        (pruefung.dublette
          ? `Das wäre dieselbe Regel wie ${pruefung.dublette}.`
          : pruefung.widersprueche.length
            ? `Widerspruch zu ${pruefung.widersprueche[0]}: gleicher Auslöser, andere Lösung.`
            : aenderungen.length
              ? undefined
              : 'Es hat sich nichts geändert.'));
  return { entwurf, pruefung, aenderungen, fehler };
}

// Ein Mitarbeiter ändert eine Regel von Hand. Dieselbe Prüfung wie bei gelernten Regeln (zu breit, Dublette, Widerspruch),
// und jede Änderung ist eine neue Version: Der alte Stand bleibt lesbar, die Zähler fangen neu an.
export function aendereRegel(z: Zustand, u: Umgebung, id: string, roh: unknown, person: string): Regel {
  const name = mensch(person);
  const { entwurf, aenderungen, fehler } = pruefeAenderung(z, id, roh);
  if (fehler) throw new Regelverstoss(fehler);
  const r = regelVon(z, id);
  return neueVersion(u, r, entwurf, { ...r.herkunft, bestaetigtVon: name, bestaetigtUm: stempel(u) }, 'hand', `von Hand geändert von ${name}: ${aenderungen.join('; ')}`);
}

// ---------- Rückblick ----------

export type Rueckblick = {
  geprueft: number; // vergangene Fälle, die sich einordnen ließen
  treffer: { fallId: string; text: string; um: string; wohnung: string; damals: string; dann: string; neu: boolean }[];
  greift: number; // so oft hätte die Regel selbst geantwortet
  konflikte: number; // so oft hätte sie mit einer anderen Regel gleichauf gelegen
};

// Vor dem Bestätigen: Auf welche vergangenen Fälle hätte dieser Entwurf gepasst, und was wäre dann passiert?
// Rein gerechnet mit demselben Abgleich wie im Betrieb. Ändert nichts.
export function rueckblick(z: Zustand, e: Entwurf, ausserRegel?: string): Rueckblick {
  const probe: Regel = { ...structuredClone(e), id: 'NEU', version: 1, status: 'aktiv', fest: false, ausnahmen: structuredClone(z.regeln.find((r) => r.id === ausserRegel)?.ausnahmen ?? []), herkunft: { art: 'gelernt', bestaetigtVon: 'Rückblick', bestaetigtUm: '' }, erfolge: 0, fehlschlaege: 0, offen: 0, vertrauen: vertrauen(0, 0), vorversionen: [], verlauf: [] };
  const andere = z.regeln.filter((r) => r.id !== ausserRegel);
  const aus: Rueckblick = { geprueft: 0, treffer: [], greift: 0, konflikte: 0 };
  for (const f of z.faelle) {
    const wohnung = z.wohnungen.find((w) => w.id === f.wohnungId);
    if (!wohnung || f.notfall || f.merkmale.klasse === 'unbekannt') continue;
    aus.geprueft++;
    if (!passung(probe, f.merkmale, wohnung).passt) continue;
    const d = entscheide([...andere, probe], f.merkmale, wohnung, ['fehlercode', 'marke']);
    const letzte = f.anwendungen.at(-1);
    const damals = f.ergebnis === 'ohne_mensch' ? `Regel ${letzte?.regelId ?? ''} hat geholfen, ohne Menschen` : f.ergebnis === 'mit_mensch' ? 'ging ans Team' : f.status === 'geschlossen' ? 'ohne Wertung beendet' : 'noch offen';
    let dann: string;
    let neu = false;
    const ohneDose = e.schritte.find((s) => s.art === 'schalten' && !wohnung.steckdosen.some((x) => x.geraet === s.geraet));
    if (d.art === 'anwenden' && d.regel.id === 'NEU' && ohneDose?.art === 'schalten') {
      // Im Betrieb bricht die Regel hier ab und der Fall geht ans Team (wendeAn).
      dann = `bricht ab, weil es dort keine schaltbare Steckdose für ${ohneDose.geraet === 'licht' ? 'das Licht' : 'den Router'} gibt: ein Mensch schaut drauf`;
    } else if (d.art === 'anwenden' && d.regel.id === 'NEU') {
      neu = f.ergebnis !== 'ohne_mensch' || letzte?.regelId !== ausserRegel;
      dann = e.schritte.some((s) => s.art === 'ticket') ? `geht direkt an ${teamName(e.team)}` : 'der Agent antwortet selbst';
      aus.greift++;
    } else if (d.art === 'anwenden') dann = `${d.regel.id} hat Vorrang und antwortet weiter`;
    else if (d.art === 'mensch' && d.grund === 'konflikt') {
      dann = `Gleichstand mit ${d.regeln.filter((r) => r.id !== 'NEU').map((r) => r.id).join(', ')}: ein Mensch müsste entscheiden`;
      aus.konflikte++;
    } else dann = 'ein Mensch schaut drauf';
    aus.treffer.push({ fallId: f.id, text: f.text, um: f.eroeffnetUm, wohnung: wohnung.name, damals, dann, neu });
  }
  aus.treffer.reverse(); // neueste zuerst
  return aus;
}
