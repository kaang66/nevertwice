import assert from 'node:assert/strict';
import { test } from 'node:test';
import { entscheide, gewicht, passung, vergleiche, vertrauen } from '../src/kern/abgleich.ts';
import type { Bedingung, Merkmale, Regel } from '../src/kern/typen.ts';
import { neueWelt } from './hilfe.ts';

let nr = 100;
function regel(ausloeser: Merkmale, bedingungen: Bedingung[] = [], text = 'Sieb reinigen', extra: Partial<Regel> = {}): Regel {
  return {
    id: `R-${++nr}`, version: 1, status: 'aktiv', fest: false, ausloeser, bedingungen, ausnahmen: [],
    schritte: [{ art: 'anleitung', text }], team: 'technik', eskalation: { dringlichkeit: 'normal' }, gastText: 'So geht es:', umfang: 'buchung',
    herkunft: { art: 'gelernt', bestaetigtVon: 'Mara', bestaetigtUm: '2026-11-28T13:02:00.000Z' },
    erfolge: 0, fehlschlaege: 0, offen: 0, vertrauen: vertrauen(0, 0), vorversionen: [], verlauf: [], ...extra,
  };
}
const { z } = neueWelt();
const [A, , C] = z.wohnungen; // A: Bosch, C: Miele
const E24: Merkmale = { klasse: 'geraet', geraet: 'spuelmaschine', fehlercode: 'E24', symptome: ['blinkt'] };
const boschE24 = () => regel({ klasse: 'geraet', geraet: 'spuelmaschine', fehlercode: 'E24', symptome: [] }, [{ feld: 'marke', wert: 'Bosch' }]);

test('Vertrauen: frisch 80 %, ein Fehlschlag macht unsicher, zwei schicken in die Prüfung', () => {
  assert.equal(vertrauen(0, 0), 0.8);
  assert.ok(vertrauen(0, 1) < 0.7 && vertrauen(0, 1) >= 0.6);
  assert.ok(vertrauen(0, 2) < 0.6);
  assert.ok(vertrauen(10, 1) > 0.85);
  assert.ok(vertrauen(1, 1) >= 0.7);
});

test('Passung: Marke, Fehlercode, Merkmale, Ausnahme', () => {
  const r = boschE24();
  assert.equal(passung(r, E24, A).passt, true);
  assert.match(passung(r, E24, C).abweichung!, /Bosch, hier Miele/);
  assert.match(passung(r, { ...E24, fehlercode: 'E15' }, A).abweichung!, /E24, hier E15/);
  assert.deepEqual(passung(r, { ...E24, fehlercode: undefined }, A), { passt: false, fehlt: ['fehlercode'] });
  assert.equal(passung(r, { ...E24, geraet: 'waschmaschine' }, A).abweichung, 'anderes Gerät');
  assert.equal(passung({ ...r, ausnahmen: [{ wohnungId: 'a' }] }, E24, A).abweichung, 'Ausnahme für diese Wohnung');
  // Marke aus der Nachricht schlägt die Stammdaten
  assert.equal(passung(r, { ...E24, marke: 'Bosch' }, C).passt, true);
  const blinktPiept = regel({ klasse: 'geraet', geraet: 'spuelmaschine', symptome: ['blinkt', 'piept'] });
  assert.match(passung(blinktPiept, E24, A).abweichung!, /Merkmal fehlt: piept/);
});

test('die speziellere Regel gewinnt', () => {
  const allgemein = regel({ klasse: 'geraet', geraet: 'spuelmaschine', symptome: ['blinkt'] }, [], 'Aus- und wieder einschalten');
  const speziell = boschE24();
  assert.ok(gewicht(speziell) > gewicht(allgemein));
  const e = entscheide([allgemein, speziell], E24, A);
  assert.equal(e.art, 'anwenden');
  assert.equal(e.art === 'anwenden' && e.regel.id, speziell.id);
  assert.ok(e.begruendung.some((b) => b.includes('am speziellsten')));
  // in der Miele-Wohnung bleibt nur die allgemeine
  const m = entscheide([allgemein, speziell], E24, C);
  assert.equal(m.art === 'anwenden' && m.regel.id, allgemein.id);
});

test('Gleichstand mit verschiedenen Lösungen geht an einen Menschen', () => {
  const x = regel({ klasse: 'geraet', geraet: 'spuelmaschine', symptome: ['blinkt'] }, [], 'Tür fest zudrücken');
  const y = regel({ klasse: 'geraet', geraet: 'spuelmaschine', symptome: ['piept'] }, [], 'Salz nachfüllen');
  const e = entscheide([x, y], { klasse: 'geraet', geraet: 'spuelmaschine', symptome: ['blinkt', 'piept'] }, A);
  assert.equal(e.art, 'mensch');
  assert.equal(e.art === 'mensch' && e.grund, 'konflikt');
  // gleiche Lösung ist kein Konflikt
  const y2 = regel({ klasse: 'geraet', geraet: 'spuelmaschine', symptome: ['piept'] }, [], 'Tür fest zudrücken');
  assert.equal(entscheide([x, y2], { klasse: 'geraet', geraet: 'spuelmaschine', symptome: ['blinkt', 'piept'] }, A).art, 'anwenden');
});

test('unsichere Regel, Regel in Prüfung und stillgelegte Regel werden nie allein angewendet', () => {
  const unsicher = { ...boschE24(), fehlschlaege: 1, vertrauen: vertrauen(0, 1) };
  const e1 = entscheide([unsicher], E24, A);
  assert.equal(e1.art === 'mensch' && e1.grund, 'unsicher');
  const e2 = entscheide([{ ...boschE24(), status: 'in_pruefung' }], E24, A);
  assert.equal(e2.art === 'mensch' && e2.grund, 'in_pruefung');
  assert.equal(entscheide([{ ...boschE24(), status: 'stillgelegt' }], E24, A).art, 'unbekannt');
  assert.equal(entscheide([{ ...boschE24(), fest: true }], E24, A).art, 'unbekannt');
});

test('fehlt eine Angabe, fragt der Agent einmal und rät danach nicht', () => {
  const r = boschE24();
  const ohneCode: Merkmale = { klasse: 'geraet', geraet: 'spuelmaschine', symptome: ['blinkt'] };
  const e = entscheide([r], ohneCode, A);
  assert.equal(e.art === 'nachfragen' && e.feld, 'fehlercode');
  assert.equal(entscheide([r], ohneCode, A, ['fehlercode']).art, 'unbekannt');
  // Wohnung ohne bekannte Marke: mit Code wird nach der Marke gefragt
  const ohneMarke = { ...A, geraete: [] };
  const f = entscheide([r], E24, ohneMarke);
  assert.equal(f.art === 'nachfragen' && f.feld, 'marke');
  // Code unbekannt geblieben: nicht auch noch nach der Marke fragen
  assert.equal(entscheide([r], ohneCode, ohneMarke, ['fehlercode']).art, 'unbekannt');
  // eine speziellere Regel könnte passen: erst fragen, dann die allgemeine nehmen
  const allgemein = regel({ klasse: 'geraet', geraet: 'spuelmaschine', symptome: ['blinkt'] }, [], 'Aus- und wieder einschalten');
  assert.equal(entscheide([r, allgemein], ohneCode, A).art, 'nachfragen');
  const danach = entscheide([r, allgemein], ohneCode, A, ['fehlercode']);
  assert.equal(danach.art === 'anwenden' && danach.regel.id, allgemein.id);
});

test('kennt der Agent nichts Passendes, sagt er warum', () => {
  const e = entscheide([boschE24()], E24, C);
  assert.equal(e.art, 'unbekannt');
  assert.ok(e.begruendung.some((b) => b.includes('hier Miele')));
  assert.ok(e.begruendung.at(-1)!.includes('rät nicht'));
});

test('Verhältnis zweier Auslöser', () => {
  const a = boschE24();
  const m = (ausloeser: Merkmale, bedingungen: Bedingung[] = []) => ({ ausloeser, bedingungen });
  assert.equal(vergleiche(a, boschE24()), 'gleich');
  assert.equal(vergleiche(a, m({ klasse: 'geraet', geraet: 'spuelmaschine', fehlercode: 'E24', symptome: [] })), 'spezieller');
  assert.equal(vergleiche(m({ klasse: 'geraet', geraet: 'spuelmaschine', fehlercode: 'E24', symptome: [] }), a), 'allgemeiner');
  assert.equal(vergleiche(a, m({ klasse: 'geraet', geraet: 'spuelmaschine', fehlercode: 'E24', symptome: [] }, [{ feld: 'marke', wert: 'Miele' }])), 'getrennt');
  assert.equal(vergleiche(a, m({ klasse: 'geraet', geraet: 'spuelmaschine', fehlercode: 'E15', symptome: [] }, [{ feld: 'marke', wert: 'bosch' }])), 'getrennt');
  assert.equal(vergleiche(m({ klasse: 'geraet', geraet: 'spuelmaschine', symptome: ['blinkt'] }), m({ klasse: 'geraet', geraet: 'spuelmaschine', symptome: ['piept'] })), 'ueberlappend');
  assert.equal(vergleiche(a, m({ klasse: 'wlan', geraet: 'router', symptome: [] })), 'getrennt');
});
