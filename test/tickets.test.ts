import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as T from '../src/kern/tickets.ts';
import { gastCheckout, gastSchreibt, ticketLoesen } from '../src/kern/ablauf.ts';
import { Regelverstoss } from '../src/kern/typen.ts';
import type { Ticket } from '../src/kern/typen.ts';
import { neueWelt } from './hilfe.ts';
import type { Welt } from './hilfe.ts';

const neu = (w: Welt, titel: string, extra: Partial<Ticket> = {}) => T.neuesTicket(w.z, w.u, { titel, art: 'gast', team: 'technik', umfang: { art: 'wohnung', wohnungIds: ['a'] }, ...extra });

test('Zustände: nur erlaubte Wechsel, jeder steht im Verlauf', () => {
  const w = neueWelt();
  const t = neu(w, 'Heizung');
  assert.equal(t.status, 'offen');
  assert.throws(() => T.uebernehmen(w.z, w.u, t.id, ''), Regelverstoss);
  assert.throws(() => T.uebernehmen(w.z, w.u, t.id, 'System'), Regelverstoss);
  T.uebernehmen(w.z, w.u, t.id, 'Deniz');
  assert.equal(t.status, 'in_arbeit');
  assert.equal(t.bearbeiter, 'Deniz');
  T.zurueckgeben(w.z, w.u, t.id, 'Deniz');
  assert.equal(t.status, 'offen');
  assert.equal(t.bearbeiter, undefined);
  T.schliesse(w.z, w.u, t.id, 'Deniz', 'gelöst');
  assert.equal(t.status, 'geloest');
  assert.ok(t.geloestUm);
  T.oeffneWieder(w.z, w.u, t.id, 'System', 'hat nicht geholfen');
  assert.equal(t.status, 'offen');
  assert.equal(t.geloestUm, undefined);
  T.macheHinfaellig(w.z, w.u, t.id, 'Deniz', 'doppelt');
  assert.throws(() => T.uebernehmen(w.z, w.u, t.id, 'Deniz'), /geht nicht/);
  assert.throws(() => T.schliesse(w.z, w.u, t.id, 'Deniz', 'x'), /geht nicht/);
  assert.equal(t.verlauf.length, 6);
  w.ok();
});

test('unzulässige Tickets werden gar nicht erst angelegt', () => {
  const w = neueWelt();
  assert.throws(() => neu(w, 'x', { team: 'hausmeister' as never }), /Team/);
  assert.throws(() => neu(w, 'x', { umfang: { art: 'buchung', wohnungIds: ['a'] } }), /Buchung/);
  assert.throws(() => neu(w, 'x', { umfang: { art: 'mehrere', wohnungIds: ['a'] } }), /zwei/);
  assert.equal(w.z.tickets.length, 0);
});

test('Abhängigkeiten: blockiert, bis alle Vorgänger erledigt sind', () => {
  const w = neueWelt();
  const [a, b, c] = [neu(w, 'Reinigung'), neu(w, 'Reparatur'), neu(w, 'Freigabe')];
  T.haengeAb(w.z, w.u, c.id, a.id);
  T.haengeAb(w.z, w.u, c.id, b.id);
  assert.equal(c.status, 'blockiert');
  assert.throws(() => T.schliesse(w.z, w.u, c.id, 'Deniz', 'x'), /wartet noch auf/);
  assert.throws(() => T.uebernehmen(w.z, w.u, c.id, 'Deniz'), /geht nicht/);
  T.schliesse(w.z, w.u, a.id, 'Jo', 'fertig');
  assert.equal(c.status, 'blockiert');
  assert.match(c.verlauf.at(-1)!.text, /wartet noch auf T-42/);
  T.macheHinfaellig(w.z, w.u, b.id, 'Deniz', 'hat sich erledigt');
  assert.equal(c.status, 'offen');
  assert.match(c.verlauf.at(-1)!.text, /automatisch: T-42 ist erledigt, Ticket ist frei/);
  w.ok();
});

test('Vorgänger geht wieder auf: Nachfolger wartet wieder', () => {
  const w = neueWelt();
  const [a, c] = [neu(w, 'Reparatur'), neu(w, 'Freigabe')];
  T.haengeAb(w.z, w.u, c.id, a.id);
  T.schliesse(w.z, w.u, a.id, 'Deniz', 'fertig');
  T.uebernehmen(w.z, w.u, c.id, 'Mara');
  T.oeffneWieder(w.z, w.u, a.id, 'System', 'doch nicht');
  assert.equal(c.status, 'blockiert');
  w.ok();
});

test('Abhängigkeit im Kreis wird abgelehnt', () => {
  const w = neueWelt();
  const [a, b, c] = [neu(w, 'a'), neu(w, 'b'), neu(w, 'c')];
  T.haengeAb(w.z, w.u, b.id, a.id);
  T.haengeAb(w.z, w.u, c.id, b.id);
  assert.throws(() => T.haengeAb(w.z, w.u, a.id, c.id), /im Kreis/);
  assert.throws(() => T.haengeAb(w.z, w.u, a.id, a.id), /im Kreis/);
  assert.deepEqual(a.haengtAbVon, []);
  w.ok();
});

test('Dringlichkeit steigt nur, Teamwechsel gibt das Ticket frei', () => {
  const w = neueWelt();
  const t = neu(w, 'Heizung');
  assert.equal(T.erhoehe(w.u, t, 'hoch', 'System', 'x'), true);
  assert.equal(T.erhoehe(w.u, t, 'normal', 'System', 'x'), false);
  assert.equal(t.dringlichkeit, 'hoch');
  assert.equal(T.erhoehe(w.u, t, '+1', 'System', 'x'), true);
  assert.equal(T.erhoehe(w.u, t, '+1', 'System', 'x'), false);
  assert.equal(t.dringlichkeit, 'dringend');
  T.uebernehmen(w.z, w.u, t.id, 'Deniz');
  assert.equal(T.wechsleTeam(w.z, w.u, t.id, 'vor_ort', 'Deniz'), 'technik');
  assert.equal(t.status, 'offen');
  assert.equal(t.bearbeiter, undefined);
  assert.equal(t.team, 'vor_ort');
  w.ok();
});

test('Gast checkt aus: Mangel wandert zur Wohnung, Wechsel wird vorbereitet', async () => {
  const w = neueWelt();
  await gastSchreibt(w.z, w.u, 'BA', 'Die Spülmaschine blinkt und zeigt E24');
  await gastSchreibt(w.z, w.u, 'BA', 'Die Nachbarn machen Krach');
  const [mangel, laerm] = w.z.tickets;
  assert.equal(mangel.umfang.art, 'buchung');
  w.ok();

  const geaendert = await gastCheckout(w.z, w.u, 'BA');
  assert.equal(geaendert.length, 4);
  assert.deepEqual(mangel.umfang, { art: 'wohnung', wohnungIds: ['a'] });
  assert.equal(mangel.faelligBis, new Date('2026-11-30T15:00+01:00').toISOString());
  assert.match(mangel.verlauf.at(-1)!.text, /automatisch: Lena Brandt ist ausgecheckt. Ticket gehört jetzt zur Wohnung, fällig vor dem nächsten Check-in am Mo\.?, 30\.11\.? 15:00/);
  assert.equal(mangel.dringlichkeit, 'normal'); // nächster Gast kommt erst in zwei Tagen
  assert.equal(laerm.status, 'hinfaellig');
  assert.equal(w.z.faelle.find((f) => f.ticketId === laerm.id)!.status, 'geschlossen');
  assert.equal(w.z.faelle.find((f) => f.ticketId === laerm.id)!.ergebnis, undefined);

  const reinigung = w.z.tickets.find((t) => t.art === 'reinigung')!;
  const freigabe = w.z.tickets.find((t) => t.art === 'freigabe')!;
  assert.equal(reinigung.team, 'reinigung');
  assert.equal(reinigung.status, 'offen');
  assert.equal(freigabe.status, 'blockiert');
  assert.deepEqual(freigabe.haengtAbVon, [reinigung.id, mangel.id]);
  w.ok();

  // zweimal auschecken ändert nichts
  assert.deepEqual(await gastCheckout(w.z, w.u, 'BA'), []);
  assert.equal(w.z.tickets.length, 4);

  // Reinigung fertig: Freigabe wartet noch auf den Mangel
  assert.equal(T.reinigungFertig(w.z, w.u, 'a')!.id, reinigung.id);
  assert.equal(freigabe.status, 'blockiert');
  assert.equal(T.reinigungFertig(w.z, w.u, 'a'), undefined);
  // Mangel behoben (Gast ist weg, kein Gasttext nötig): Freigabe wird von selbst frei
  await ticketLoesen(w.z, w.u, mangel.id, 'Deniz', { art: 'einsatz', schritte: [], gastText: '' });
  assert.equal(freigabe.status, 'offen');
  assert.match(freigabe.verlauf.at(-1)!.text, /^automatisch: .* ist erledigt, Ticket ist frei/);
  assert.equal(w.z.faelle.find((f) => f.ticketId === mangel.id)!.ergebnis, 'mit_mensch');
  w.ok();
});

test('Check-out kurz vor dem nächsten Gast macht den Mangel eilig', async () => {
  const w = neueWelt();
  await gastSchreibt(w.z, w.u, 'BA', 'Die Waschmaschine piept und läuft nicht ab');
  w.um('11:00', '2026-11-30');
  await gastCheckout(w.z, w.u, 'BA');
  assert.equal(w.z.tickets[0].dringlichkeit, 'hoch');
  assert.match(w.z.tickets[0].verlauf.at(-1)!.text, /weniger als 24 Stunden/);
  w.ok();
});

test('der Gast sieht nur seine Anliegen, kurz und ohne Internes', async () => {
  const w = neueWelt();
  await gastSchreibt(w.z, w.u, 'BA', 'Die Spülmaschine blinkt und zeigt E24');
  await gastSchreibt(w.z, w.u, 'BB', 'Der Fernseher zeigt kein Bild');
  T.uebernehmen(w.z, w.u, w.z.tickets[0].id, 'Deniz');
  const sicht = T.gastSicht(w.z, 'BA');
  assert.deepEqual(sicht.map(({ stufen, ...rest }) => rest), [{ id: 'T-41', titel: 'Spülmaschine, Fehler E24, blinkt', stand: 'In Arbeit. Jemand kümmert sich gerade darum.', erledigt: false, stufe: 1 }]);
  assert.deepEqual(sicht[0].stufen.map((s) => [s.name, Boolean(s.um)]), [['Gemeldet', true], ['In Arbeit', true], ['Erledigt', false]]);
  assert.ok(!JSON.stringify(sicht).includes('Deniz'));
  assert.deepEqual(T.gastSicht(w.z, 'BC'), []);
});

test('wieder geöffnete Freigabe wartet auf einen Mangel, der inzwischen in der Wohnung offen ist', async () => {
  const w = neueWelt();
  await gastCheckout(w.z, w.u, 'BA');
  T.reinigungFertig(w.z, w.u, 'a');
  const freigabe = w.z.tickets.find((t) => t.art === 'freigabe')!;
  await ticketLoesen(w.z, w.u, freigabe.id, 'Jo', { art: 'einsatz', schritte: [], gastText: '' });
  const mangel = neu(w, 'Heizung');
  T.oeffneWieder(w.z, w.u, freigabe.id, 'Mara', 'doch nicht frei');
  assert.equal(freigabe.status, 'blockiert');
  assert.ok(freigabe.haengtAbVon.includes(mangel.id));
  w.ok();
});
