// Startzustand der Demo: drei Regeln aus dem Start-Playbook und acht abgeschlossene Fälle als Vorgeschichte (2 von 8 ohne Mensch = 25 %).
// Wohnungen und Buchungen kommen von außen (src/adapter/arbio.ts), hier steht nichts über einzelne Wohnungen.
import { vertrauen } from './abgleich.ts';
import { erkenneLexikon } from './erkennung.ts';
import type { Buchung, Entwurf, Fall, Regel, Wohnung, Zustand } from './typen.ts';

const STUNDE = 3600 * 1000;

function startregel(nr: number, e: Entwurf, erfolge: number, fehlschlaege: number, um: string): Regel {
  return {
    ...e,
    id: `R-${nr}`,
    version: 1,
    status: 'aktiv',
    fest: false,
    ausnahmen: [],
    herkunft: { art: 'start', bestaetigtVon: 'Arbio Betrieb', bestaetigtUm: um },
    erfolge,
    fehlschlaege,
    offen: 0,
    vertrauen: vertrauen(erfolge, fehlschlaege),
    vorversionen: [],
    verlauf: [{ um, text: 'aus dem Start-Playbook übernommen' }],
  };
}

const VORGESCHICHTE: { text: string; vorStunden: number; regel?: string }[] = [
  { text: 'Das WLAN geht nicht', vorStunden: 52, regel: 'R-1' },
  { text: 'Es fehlen Handtücher im Bad', vorStunden: 49 },
  { text: 'Die Waschmaschine piept ständig', vorStunden: 45 },
  { text: 'Die Schlüsselbox klemmt', vorStunden: 31 },
  { text: 'Internet funktioniert nicht', vorStunden: 28, regel: 'R-1' },
  { text: 'Die Heizung bleibt kalt', vorStunden: 24 },
  { text: 'Der Fernseher zeigt kein Bild', vorStunden: 9 },
  { text: 'Können wir später auschecken?', vorStunden: 5 },
];

export function neuerZustand(stamm: { wohnungen: Wohnung[]; buchungen: Buchung[] }, jetzt: Date): Zustand {
  const vor = (stunden: number) => new Date(jetzt.getTime() - stunden * STUNDE).toISOString();
  const seit = vor(24 * 60);
  const regeln: Regel[] = [
    startregel(1, {
      ausloeser: { klasse: 'wlan', geraet: 'router', symptome: ['geht_nicht'] },
      bedingungen: [],
      schritte: [
        { art: 'schalten', geraet: 'router', aktion: 'neustart' },
        { art: 'anleitung', text: 'Warte etwa eine Minute, bis die Lampe am Router wieder dauerhaft leuchtet.' },
        { art: 'anleitung', text: 'Verbinde dich dann neu mit dem WLAN. Name und Passwort stehen auf der Karte am Router.' },
      ],
      team: 'technik',
      eskalation: { dringlichkeit: 'normal' },
      gastText: 'Ich habe den Router gerade für dich neu gestartet. Das hilft in den meisten Fällen.',
      umfang: 'buchung',
    }, 11, 1, seit),
    startregel(2, {
      ausloeser: { klasse: 'ausstattung', symptome: [] },
      bedingungen: [],
      schritte: [{ art: 'ticket', titel: 'Ausstattung nachliefern' }],
      team: 'reinigung',
      eskalation: { dringlichkeit: 'normal' },
      gastText: 'Das tut mir leid. Ich habe unserer Reinigung Bescheid gegeben, sie bringt dir die Sachen vorbei. Den Stand siehst du hier.',
      umfang: 'buchung',
    }, 7, 0, seit),
    startregel(3, {
      ausloeser: { klasse: 'geraet', geraet: 'therme', fehlercode: 'F28', symptome: [] },
      bedingungen: [{ feld: 'marke', wert: 'Vaillant' }],
      schritte: [
        { art: 'anleitung', text: 'Drück an der Therme die Entstörtaste (durchgestrichene Flamme) etwa eine Sekunde lang.' },
        { art: 'anleitung', text: 'Warte zwei Minuten. Die Therme zündet neu, danach wird das Wasser wieder warm.' },
      ],
      team: 'technik',
      eskalation: { dringlichkeit: 'hoch' },
      gastText: 'F28 heißt bei Vaillant: Die Therme hat nicht gezündet. Das lässt sich fast immer selbst beheben.',
      umfang: 'buchung',
    }, 3, 0, seit),
  ];

  const faelle: Fall[] = stamm.buchungen.length
    ? VORGESCHICHTE.map((v, i) => {
        const buchung = stamm.buchungen[i % stamm.buchungen.length];
        const um = vor(v.vorStunden);
        const zu = vor(v.vorStunden - (v.regel ? 0.1 : 2.5));
        return {
          id: `F-${i + 1}`,
          buchungId: buchung.id,
          wohnungId: buchung.wohnungId,
          text: v.text,
          merkmale: erkenneLexikon(v.text).merkmale,
          quelle: 'lexikon',
          status: 'geschlossen',
          gefragt: [],
          anwendungen: v.regel ? [{ regelId: v.regel, version: 1, um, ausgang: 'geholfen' }] : [],
          ergebnis: v.regel ? 'ohne_mensch' : 'mit_mensch',
          eroeffnetUm: um,
          geschlossenUm: zu,
          protokoll: [],
        } satisfies Fall;
      })
    : [];

  return {
    wohnungen: structuredClone(stamm.wohnungen),
    buchungen: structuredClone(stamm.buchungen),
    regeln,
    vorschlaege: [],
    faelle,
    tickets: [],
    gespraeche: {},
    terminal: [],
    zaehler: { fall: faelle.length, ticket: 40, regel: regeln.length, vorschlag: 0, nachricht: 0 },
  };
}
