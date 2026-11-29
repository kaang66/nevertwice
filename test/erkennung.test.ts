import assert from 'node:assert/strict';
import { test } from 'node:test';
import { beschreibe, ergaenze, erkenneLexikon } from '../src/kern/erkennung.ts';

const m = (text: string) => erkenneLexikon(text).merkmale;

test('liest Gerät, Fehlercode und Merkmal aus einer Gastnachricht', () => {
  assert.deepEqual(m('Die Spülmaschine blinkt und zeigt E24'), { klasse: 'geraet', geraet: 'spuelmaschine', fehlercode: 'E24', symptome: ['blinkt'] });
  assert.deepEqual(m('WLAN geht nicht'), { klasse: 'wlan', geraet: 'router', symptome: ['geht_nicht'] });
  assert.deepEqual(m('Es fehlen Handtücher im Bad'), { klasse: 'ausstattung', symptome: ['handtuecher'] });
  assert.deepEqual(m('Die Miele Waschmaschine piept'), { klasse: 'geraet', geraet: 'waschmaschine', marke: 'Miele', symptome: ['piept'] });
  assert.equal(m('alles doof hier').klasse, 'unbekannt');
});

test('Fehlercodes in allen Schreibweisen', () => {
  assert.equal(m('Therme zeigt F.28').fehlercode, 'F28');
  assert.equal(m('Spülmaschine: e 24').fehlercode, 'E24');
  assert.equal(m('Waschmaschine Fehler 18').fehlercode, '18');
  assert.equal(m('Die Spülmaschine blinkt seit 5 Minuten').fehlercode, undefined);
});

test('Notfälle werden erkannt', () => {
  const art = (t: string) => erkenneLexikon(t).notfall;
  assert.equal(art('Es riecht hier stark nach Gas'), 'gas');
  assert.equal(art('Hilfe, hier brennt es!'), 'feuer');
  assert.equal(art('In der Küche ist Feuer'), 'feuer');
  assert.equal(art('Der Rauchmelder schrillt, es ist alles voller Rauch'), 'feuer');
  assert.equal(art('Aus der Decke läuft Wasser'), 'wasser');
  assert.equal(art('Es tropft von der Decke'), 'wasser');
  assert.equal(art('Rohrbruch im Bad, alles steht unter Wasser'), 'wasser');
  assert.equal(art('Die Steckdose schlägt Funken'), 'strom');
  assert.equal(art('Die Spülmaschine zeigt E24 und es riecht nach Gas'), 'gas');
  assert.equal(art('smells like gas in the kitchen'), 'gas');
});

test('harmlose Sätze sind kein Notfall', () => {
  for (const t of [
    'Das Licht brennt nicht',
    'Im Bad brennt das Licht nicht',
    'Die Glühbirne ist durchgebrannt',
    'Der Rauchmelder piept alle paar Minuten',
    'Der Gasherd geht nicht an',
    'Der Wasserhahn tropft',
    'Wo finde ich ein Feuerzeug?',
    'Die Spülmaschine tropft ein bisschen',
    'jetzt tropft es',
    'Die Dusche wird nicht warm',
  ]) assert.equal(erkenneLexikon(t).notfall, undefined, t);
});

test('Schaltbefehle: nur klare Bitten, kein Problem als Befehl', () => {
  const b = (t: string) => erkenneLexikon(t).befehl;
  assert.deepEqual(b('Mach bitte das Licht an'), { geraet: 'licht', aktion: 'an' });
  assert.deepEqual(b('Licht aus'), { geraet: 'licht', aktion: 'aus' });
  assert.deepEqual(b('Kannst du die Lampe ausschalten?'), { geraet: 'licht', aktion: 'aus' });
  assert.deepEqual(b('Starte den Router bitte neu'), { geraet: 'router', aktion: 'neustart' });
  assert.equal(b('Das Licht geht nicht an'), undefined);
  assert.equal(b('Die Lampe ist kaputt'), undefined);
  assert.equal(b('Das Licht im Flur war gestern Abend die ganze Zeit an'), undefined);
  assert.deepEqual(m('Das Licht geht nicht an'), { klasse: 'geraet', geraet: 'licht', symptome: ['geht_nicht_an'] });
});

test('Rückmeldung und Verschlimmerung', () => {
  const e = erkenneLexikon;
  assert.equal(e('Ja, läuft wieder').rueckmeldung, 'ja');
  assert.equal(e('Nein, geht immer noch nicht').rueckmeldung, 'nein');
  assert.equal(e('ja aber sie funktioniert trotzdem nicht').rueckmeldung, 'nein');
  assert.equal(e('jetzt tropft es').verschlimmerung, 'stark');
  assert.equal(e('wann kommt denn jemand?').verschlimmerung, 'schwach');
  assert.equal(e('Hallo').gruss, true);
});

test('Gemini füllt nur Lücken und nur aus dem Vokabular', () => {
  const basis = m('Das Ding in der Küche blinkt und zeigt E24');
  assert.equal(basis.geraet, undefined);
  assert.deepEqual(ergaenze(basis, { geraet: 'spuelmaschine', fehlercode: 'E99', symptome: ['piept', 'erfunden'] }), { klasse: 'geraet', geraet: 'spuelmaschine', fehlercode: 'E24', symptome: ['blinkt', 'piept'] });
  assert.equal(ergaenze(basis, { geraet: 'raumschiff' }).geraet, undefined);
  assert.equal(ergaenze(m('Die Spülmaschine blinkt'), { geraet: 'waschmaschine' }).geraet, 'spuelmaschine');
  assert.deepEqual(ergaenze(basis, null), basis);
  // Das Modell zählt die halbe Symptomliste auf: nichts davon zählt.
  assert.deepEqual(ergaenze(basis, { symptome: ['piept', 'tropft', 'laut', 'kalt', 'klemmt'] }).symptome, basis.symptome);
});

test('Auslöser lesbar beschrieben', () => {
  assert.equal(beschreibe({ klasse: 'geraet', geraet: 'spuelmaschine', fehlercode: 'E24', symptome: [] }, 'Bosch'), 'Spülmaschine (Bosch), Fehler E24');
  assert.equal(beschreibe({ klasse: 'ausstattung', symptome: [] }), 'Ausstattung fehlt');
});
