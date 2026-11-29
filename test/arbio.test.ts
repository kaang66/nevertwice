// Arbios Datenpaket (daten/arbio) -> Wohnung und Buchung.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ladeStammdaten, ortszeit } from '../src/adapter/arbio.ts';

const { wohnungen, buchungen } = ladeStammdaten('daten/arbio');
const w = (id: string) => wohnungen.find((x) => x.id === id)!;

test('alle zehn Wohnungen mit lesbarer Adresse, Haus und Stadt', () => {
  assert.equal(wohnungen.length, 10);
  assert.equal(new Set(wohnungen.map((x) => x.id)).size, 10);
  assert.equal(w('lindenhof-balcony-21').haus, 'Lindenhof Vorderhaus');
  assert.equal(w('lindenhof-studio-11').haus, w('lindenhof-balcony-21').haus); // S04 und S02 teilen die Zentralheizung
  assert.equal(w('lindenhof-loft-31').haus, 'Lindenhof Hinterhaus');
  assert.equal(w('hofgarten-family-7').ort, 'Wien');
});

test('Geräte aus Ausstattung und Technik: eigene Therme nur im Hinterhaus, Router mit Marke', () => {
  assert.deepEqual(w('lindenhof-loft-31').geraete.find((g) => g.art === 'therme'), { art: 'therme', marke: 'Vaillant', modell: 'ecoTEC' });
  assert.equal(w('lindenhof-balcony-21').geraete.some((g) => g.art === 'therme'), false);
  assert.equal(w('lindenhof-balcony-21').geraete.some((g) => g.art === 'heizung'), true);
  assert.equal(w('kanalblick-work-and-stay').geraete.find((g) => g.art === 'router')?.marke, 'AVM');
  assert.equal(w('lindenhof-studio-11').geraete.some((g) => g.art === 'trockner'), false); // Föhn ist kein Trockner
});

test('Begrüßung: Etage, Fläche und WLAN aus dem Wohnungsprofil', () => {
  const { haus, tipps, ...rest } = w('lindenhof-studio-11').info!;
  assert.deepEqual(rest, { etage: 1, flaeche: 31, wlan: { name: 'Lindenhof-11', passwort: 'Kastanie-2203' }, gegend: '10437 Berlin' });
  assert.match(haus!, /green courtyard/);
  assert.deepEqual(tipps!.map((t) => t.name), ['Bäckerei Kornfeld', 'Tram M10', 'Mauerpark']);
});

test('Buchungen: Ortszeit mit Sommer- und Winterzeit, stornierte fehlen', () => {
  assert.equal(ortszeit('2026-11-25', '15:00', 'Europe/Berlin'), '2026-11-25T14:00:00.000Z');
  assert.equal(ortszeit('2026-06-12', '15:00', 'Europe/Vienna'), '2026-06-12T13:00:00.000Z');
  const sarah = buchungen.find((b) => b.id === 'rsv-03585cf0370c')!;
  assert.equal(sarah.wohnungId, 'lindenhof-balcony-21');
  assert.equal(sarah.gast, 'Sarah Whitfield');
  const roh = JSON.parse(readFileSync('daten/arbio/reservations.json', 'utf8')) as any[];
  const storniert = roh.filter((r) => r.lifecycleState === 'cancelled').map((r) => r.resourceId);
  assert.ok(storniert.length > 0);
  assert.equal(buchungen.filter((b) => storniert.includes(b.id)).length, 0);
});
