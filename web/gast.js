// Die Seite hinter dem NFC-Sticker: /w/<wohnung>. Sie kennt Wohnung und Buchung, der Gast tippt nur.
import { beiAenderung, demo, esc, hole, melde, mit, PASSER, ruhe, ruhig, sende, setze, uhr } from '/gemeinsam.js';

const wohnung = decodeURIComponent(location.pathname.split('/')[2]);
const api = `/api/gast/${encodeURIComponent(wohnung)}`;
const $ = (id) => document.getElementById(id);

// Feste Texte der Seite. Schreibt der Gast nicht deutsch, steht die Seite englisch da; die Antworten übersetzt der Server.
const TEXTE = {
  de: {
    hallo: (n) => (n ? `Hallo ${n}.` : 'Hallo.'),
    sag: 'Schön, dass du gut angekommen bist. Alles, was du für die Tage brauchst, steht hier.',
    licht: 'Licht im Wohnzimmer', lichtKurz: 'Licht', stand: { an: 'an', aus: 'aus', neustart: 'startet neu', blinkt: 'blinkt als Warnsignal' }, anschalten: 'Licht anschalten', ausschalten: 'Licht ausschalten',
    router: 'WLAN-Router', neuStarten: 'Neu starten', routerSatz: 'Bitte den Router neu starten',
    stufen: { Gemeldet: 'Gemeldet', 'In Arbeit': 'In Arbeit', Erledigt: 'Erledigt' },
    team: 'Unser Team', mensch: 'Gerade schreibt jemand aus unserem Team mit dir.',
    ja: 'Ja, hat geholfen', nein: 'Nein, geht noch nicht',
    frage: 'Was ist los?', nachricht: 'Deine Nachricht', senden: 'Senden',
    foto: 'Foto senden', beispielfoto: 'Beispielfoto senden', deinFoto: 'Dein Foto', fotoKaputt: 'Das Foto konnte ich nicht öffnen. Schreib mir bitte, was du siehst.',
    sprechen: 'Sprechen', stopp: 'Aufnahme beenden', keinMikro: 'Das Mikrofon ist hier nicht freigegeben. Schreib mir bitte.', erkennt: 'Ich schreibe auf, was du gesagt hast', antwortKommt: 'Die Antwort kommt', gehoertEcht: 'So habe ich dich verstanden. Tippe auf Senden, die Antwort lese ich dir vor.', gehoert: 'Attrappe: Ohne Gradium-Key steht hier ein fester Beispielsatz. Tippe auf Senden, die Antwort wird vorgelesen.',
    vorlesen: 'Vorlesen', keineStimme: 'Dieser Browser kann nicht vorlesen.',
    notfall: 'Notfall', nfTitel: 'Notfall melden', nf112: 'Bei Gefahr für Leben zuerst 112 anrufen.', nfWaehlen: 'Erst die Art wählen', nfLos: (a) => `Notdienst rufen: ${a}`, zu: 'Abbrechen',
    arten: {},
    alarm: (a) => `Notfall ${a}`, fehlalarm: 'Fehlalarm? Alarm aufheben', wirklich: 'Ja, alles in Ordnung. Aufheben', informiert: 'Unser Notdienst ist informiert. Bei Gefahr für Leben: 112.', lichtAn: null, lichtAus: null,
    gemeldet: (um) => `Gemeldet ${um}.`, uebernommen: (um) => `Der Notdienst hat um ${um} übernommen.`,
    nichtAngekommen: 'Deine Notfall-Meldung ist nicht angekommen. Ruf jetzt die 112 an.', versucheWeiter: 'Ich sende sie alle paar Sekunden von selbst noch einmal.', nochmal: 'Noch einmal senden',
    keineVerbindung: 'Ich versuche es alle paar Sekunden wieder. Bei Gefahr für Leben: 112.', zurStart: 'Zur Übersicht der Wohnungen',
    keineBuchung: 'Für diese Wohnung läuft gerade keine Buchung. Schreiben und Schalten geht erst wieder mit einem Gast.',
    original: 'Deutsch', englisch: 'English', fest: {},
    bereiche: { start: 'Start', steuerung: 'Steuerung', chat: 'Assistent' }, spracheTitel: 'Sprache', oeffnen: 'Öffnen', schreiben: 'Schreiben',
    wegeTitel: 'Was du hier tun kannst', wegChat: 'Schreib, sprich oder schick ein Foto. Zum Beispiel: „Die Dusche ist kalt.“',
    willkommen: 'Schön, dass du da bist.', bis: (tag, um) => `Du wohnst hier bis ${tag}, Check-out um ${um} Uhr.`,
    zettelTitel: 'Für deinen Aufenthalt', wlan: 'WLAN', netz: 'Netz', passwort: 'Passwort', kopieren: 'Kopieren', kopiert: 'Kopiert', checkout: 'Check-out', wohnungZeile: 'Wohnung',
    etage: (e) => (e === 0 ? 'Erdgeschoss' : `${e}. Stock`),
    hausTitel: 'Rund ums Haus', route: 'Route', routeZu: (n) => `Route zu ${n} in der Karten-App`, gruss: (ort) => `Schöne Tage in ${ort}!`, absender: 'Dein Team von Arbio', plan: 'Grundriss der Wohnung', planZu: 'Schließen', laufen: (n) => (n === 1 ? '1 Anliegen läuft gerade.' : `${n} Anliegen laufen gerade.`),
    wo: 'Wo', groesse: 'Größe', bisZeile: 'Bis', uhrzeit: (u) => `${u} Uhr`,
    kiMarke: 'Arbio Home Assistant', kiTitel: 'Etwas klappt nicht?', kiText: 'Schreib, sprich oder schick ein Foto. Der Assistent kennt deine Wohnung.', kiOeffnen: 'Home Assistant öffnen',
    steuerMarke: 'Deine Wohnung', steuerTitel: 'Licht, Klima und mehr', zurSteuerung: 'Zur Steuerung',
    kiName: 'Arbio Home Assistant', kiKennt: (w) => `Kennt ${w}`, kiHinweis: 'Du schreibst mit einer KI. Unser Team liest mit.',
    steuerHilfe: 'Reagiert etwas nicht?', assistentFragen: 'Assistent fragen',
    klima: 'Heizung / Klima', klimaAn: 'Heizung / Klima anschalten', klimaAus: 'Heizung / Klima ausschalten', waermer: 'Wärmer', kaelter: 'Kälter', klimaSchieber: 'Temperatur', komma: ',',
    modi: { heizen: 'Heizen', kuehlen: 'Kühlen', auto: 'Auto' }, modusTitel: 'Modus', kurz: { heizt: 'heizt', kuehlt: 'kühlt', haelt: 'hält', ruht: 'pausiert' },
    lauf: { heizt: 'Heizt', kuehlt: 'Kühlt', haelt: 'Hält die Temperatur', ruht: 'Pausiert' }, raum: (r) => `Raum\u00a0${r}`,
    rauch: 'Rauchmelder', rauchAktiv: 'Aktiv', rauchFest: 'Fest eingebaut', rauchText: 'Lässt sich nicht ausschalten. Bei Rauch geht sofort ein Alarm an unseren Notdienst.', rauchFakten: 'Zuletzt geprüft heute um 6:00\u00a0Uhr · Batterie\u00a092\u00a0%',
    wahlFrage: 'In welcher Sprache möchtest du die Seite lesen?', weiter: 'Weiter', hilfe: 'Wobei kann ich dir helfen?', aufenthalt: 'Dein Aufenthalt', tippen: 'Tippen zum Schalten',
  },
  en: {
    hallo: (n) => (n ? `Hello ${n}.` : 'Hello.'),
    sag: 'Good to have you here. Everything you need for your stay is right here.',
    licht: 'Living room light', lichtKurz: 'Light', stand: { an: 'on', aus: 'off', neustart: 'restarting', blinkt: 'flashing as a warning' }, anschalten: 'Switch light on', ausschalten: 'Switch light off',
    router: 'Wifi router', neuStarten: 'Restart', routerSatz: 'Please restart the router',
    stufen: { Gemeldet: 'Reported', 'In Arbeit': 'In progress', Erledigt: 'Done' },
    team: 'Our team', mensch: 'Someone from our team is writing with you right now.',
    ja: 'Yes, that helped', nein: 'No, still not working',
    frage: 'What is wrong?', nachricht: 'Your message', senden: 'Send',
    foto: 'Send a photo', beispielfoto: 'Send sample photo', deinFoto: 'Your photo', fotoKaputt: 'I could not open the photo. Please write what you see.',
    sprechen: 'Speak', stopp: 'Stop recording', keinMikro: 'The microphone is not available here. Please type instead.', erkennt: 'Writing down what you said', antwortKommt: 'The answer is on its way', gehoertEcht: 'This is what I understood. Tap Send and I will read the answer to you.', gehoert: 'Mock: without a Gradium key this is a fixed sample sentence. Tap Send and the answer is read aloud.',
    vorlesen: 'Read aloud', keineStimme: 'This browser cannot read aloud.',
    notfall: 'Emergency', nfTitel: 'Report an emergency', nf112: 'If life is in danger, call 112 first.', nfWaehlen: 'Choose what happened', nfLos: (a) => `Alert emergency team: ${a}`, zu: 'Cancel',
    arten: { feuer: 'Fire', gas: 'Gas', wasser: 'Water', strom: 'Electricity' },
    alarm: (a) => `Emergency: ${a}`, fehlalarm: 'False alarm? Cancel the alert', wirklich: 'Yes, all fine. Cancel it', informiert: 'Our emergency team has been alerted. If life is in danger: 112.', lichtAn: 'The lamp is flashing as a warning signal.', lichtAus: 'Nothing is being switched in the flat.',
    gemeldet: (um) => `Reported ${um}.`, uebernommen: (um) => `The emergency team took over at ${um}.`,
    nichtAngekommen: 'Your emergency report did not get through. Call 112 now.', versucheWeiter: 'I keep sending it again every few seconds.', nochmal: 'Send again',
    keineVerbindung: 'I keep trying every few seconds. If life is in danger: 112.', zurStart: 'Back to the list of flats',
    keineBuchung: 'There is no running booking for this flat. Writing and switching work again once a guest is here.',
    original: 'Deutsch', englisch: 'English',
    bereiche: { start: 'Start', steuerung: 'Controls', chat: 'Assistant' }, spracheTitel: 'Language', oeffnen: 'Open', schreiben: 'Write',
    wegeTitel: 'What you can do here', wegChat: 'Write, speak or send a photo. For example: “The shower is cold.”',
    willkommen: 'Good to have you here.', bis: (tag, um) => `You are staying until ${tag}, check-out at ${um}.`,
    zettelTitel: 'For your stay', wlan: 'Wi-Fi', netz: 'Network', passwort: 'Password', kopieren: 'Copy', kopiert: 'Copied', checkout: 'Check-out', wohnungZeile: 'Flat',
    etage: (e) => (e === 0 ? 'Ground floor' : `Floor ${e}`),
    hausTitel: 'Around the house', route: 'Route', routeZu: (n) => `Directions to ${n} in your maps app`, gruss: (ort) => `Enjoy your days in ${ort}!`, absender: 'Your Arbio team', plan: 'Apartment floor plan', planZu: 'Close', laufen: (n) => (n === 1 ? '1 request in progress.' : `${n} requests in progress.`),
    wo: 'Where', groesse: 'Size', bisZeile: 'Until', uhrzeit: (u) => u,
    kiMarke: 'Arbio Home Assistant', kiTitel: 'Something not working?', kiText: 'Write, speak or send a photo. The assistant knows your flat.', kiOeffnen: 'Open Home Assistant',
    steuerMarke: 'Your flat', steuerTitel: 'Light, climate and more', zurSteuerung: 'Go to controls',
    kiName: 'Arbio Home Assistant', kiKennt: (w) => `Knows ${w}`, kiHinweis: 'You are writing with an AI. Our team reads along.',
    steuerHilfe: 'Something not responding?', assistentFragen: 'Ask the assistant',
    klima: 'Heating / AC', klimaAn: 'Switch heating / AC on', klimaAus: 'Switch heating / AC off', waermer: 'Warmer', kaelter: 'Cooler', klimaSchieber: 'Temperature', komma: '.',
    modi: { heizen: 'Heat', kuehlen: 'Cool', auto: 'Auto' }, modusTitel: 'Mode', kurz: { heizt: 'heating', kuehlt: 'cooling', haelt: 'holding', ruht: 'paused' },
    lauf: { heizt: 'Heating', kuehlt: 'Cooling', haelt: 'Holding', ruht: 'Paused' }, raum: (r) => `Room\u00a0${r}`,
    rauch: 'Smoke detector', rauchAktiv: 'Active', rauchFest: 'Built in', rauchText: "Can't be switched off. If there is smoke, our emergency team is alerted right away.", rauchFakten: 'Last checked today, 06:00 · Battery\u00a092%',
    wahlFrage: 'Which language would you like to read this page in?', weiter: 'Continue', hilfe: 'How can I help you?', aufenthalt: 'Your stay', tippen: 'Tap to switch',
    // Feste Sätze des Servers zum Ticket-Stand. Titel aus den Daten bleiben deutsch.
    fest: {
      'Gemeldet. Unser Team hat es auf dem Tisch.': 'Reported. Our team has it on the desk.',
      'In Arbeit. Jemand kümmert sich gerade darum.': 'In progress. Someone is taking care of it right now.',
      'In Arbeit. Bei uns läuft noch ein Schritt davor.': 'In progress. One step before it is still running on our side.',
      'Erledigt.': 'Done.',
      'Notfall gemeldet': 'Emergency reported',
      'Unser Notdienst ist informiert und meldet sich.': 'Our emergency team has been alerted and will contact you.',
      'Der Notdienst hat übernommen und kümmert sich.': 'The emergency team has taken over and is on it.',
      'Feste Notfallregel': 'Fixed emergency rule',
    },
  },
};

// Drei Ansichten auf einer Seite, gewählt über den Hash: #start (Begrüßung), #steuerung, #chat. Die Bühne springt mit #chat direkt in den Chat.
const BEREICHE = ['start', 'steuerung', 'chat'];
const bereich = () => (BEREICHE.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'start');
// Bewegung nach den Regeln aus Anlay (wissens-podcast/app/DESIGN.md): immer dieselbe Kurve, nur das Neue bewegt sich,
// das Alte verschwindet sofort, gleiche Ansicht neu gezeichnet = keine Animation, reduced-motion schaltet alles ab.
const SANFT = 'cubic-bezier(.32,.72,0,1)';
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const bewege = (el, von, ms, extra = {}) => !still() && el?.animate([von, { opacity: 1, transform: 'none', filter: 'none' }], { duration: ms, easing: SANFT, fill: 'backwards', ...extra });
// Karten kommen gestaffelt herein: 42 px von unten, unscharf, 800 ms, 60 ms Versatz.
const kommtRein = (els) => [...els].forEach((el, i) => bewege(el, { opacity: 0, transform: 'translateY(42px)', filter: 'blur(10px)' }, 800, { delay: i * 60 }));

let warBereich = null;
// Linse auf den aktiven Reiter legen. Ohne Änderung nichts tun, damit ein laufendes Gleiten nicht abbricht.
function setzeLinse(sofort) {
  const nav = $('bereiche'), aktiv = nav.querySelector('a[aria-current]');
  let linse = nav.querySelector('.linse');
  if (!linse) nav.prepend(linse = Object.assign(document.createElement('i'), { className: 'linse' }));
  if (!aktiv || nav.hidden) return;
  const ziel = { left: `${aktiv.offsetLeft}px`, top: `${aktiv.offsetTop}px`, width: `${aktiv.offsetWidth}px`, height: `${aktiv.offsetHeight}px` };
  if (Object.keys(ziel).every((k) => linse.style[k] === ziel[k])) return;
  linse.style.transition = sofort ? 'none' : '';
  Object.assign(linse.style, ziel);
}
addEventListener('resize', () => setzeLinse(true));
function zeigeBereich() {
  const b = bereich();
  for (const x of document.querySelectorAll('[data-bereich]')) x.hidden = x.dataset.bereich !== b;
  const nav = $('bereiche'), warVersteckt = nav.hidden;
  nav.hidden = b === 'start';
  for (const a of nav.querySelectorAll('a')) a.toggleAttribute('aria-current', a.dataset.zu === b);
  // Die Linse unter dem aktiven Reiter gleitet hinüber (520 ms); taucht die Leiste erst auf, steht sie sofort richtig.
  setzeLinse(warVersteckt || still());
  // Tiefer (nach rechts) kommt von rechts, zurück von links: 28 px, 340 ms.
  if (warBereich && warBereich !== b) {
    const r = BEREICHE.indexOf(b) > BEREICHE.indexOf(warBereich) ? 1 : -1;
    bewege(document.querySelector(`[data-bereich="${b}"]`), { opacity: 0, transform: `translateX(${28 * r}px)` }, 340);
  }
  warBereich = b;
}

// Wischen zwischen Start, Steuerung und Assistent: Die Ansicht folgt dem Finger. Ab 84 px (oder schnell gewischt) geht es weiter,
// sonst federt sie in 380 ms zurück. Am Rand gibt sie nur zäh nach. Nicht auf der Begrüßung, nicht auf Schaltern und Eingaben.
let wisch = null;
const main = document.querySelector('main');
main.addEventListener('touchstart', (e) => {
  wisch = null;
  if (e.touches.length !== 1 || e.target.closest('input, textarea, .kipp, .regler, .modi, .schieber, .oben') || $('start').dataset.schritt === 'wahl' && bereich() === 'start') return;
  const p = e.touches[0];
  wisch = { x: p.clientX, y: p.clientY, t: performance.now(), dx: 0, an: null, el: document.querySelector(`[data-bereich="${bereich()}"]`) };
}, { passive: true });
main.addEventListener('touchmove', (e) => {
  if (!wisch) return;
  const p = e.touches[0], dx = p.clientX - wisch.x, dy = p.clientY - wisch.y;
  if (wisch.an === null) {
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
    wisch.an = Math.abs(dx) > Math.abs(dy) * 1.3;
    if (!wisch.an) return void (wisch = null);
  }
  const i = BEREICHE.indexOf(bereich()), rand = (dx > 0 && i === 0) || (dx < 0 && i === BEREICHE.length - 1);
  wisch.dx = rand ? 0 : dx;
  wisch.el.style.transform = `translateX(${rand ? dx * 0.2 : dx}px)`;
  wisch.el.style.opacity = String(1 - Math.min(Math.abs(dx) / 700, 0.35));
}, { passive: true });
const wischEnde = () => {
  if (!wisch?.an) return void (wisch = null);
  const { dx, el, t: t0 } = wisch;
  wisch = null;
  const von = { transform: el.style.transform, opacity: el.style.opacity };
  el.style.transform = el.style.opacity = '';
  const ziel = BEREICHE[BEREICHE.indexOf(bereich()) + (dx < 0 ? 1 : -1)];
  if (ziel && (Math.abs(dx) > 84 || (Math.abs(dx) > 30 && Math.abs(dx) / (performance.now() - t0) > 0.5))) return void (location.hash = ziel);
  if (!still()) el.animate([von, { transform: 'none', opacity: 1 }], { duration: 380, easing: SANFT });
};
main.addEventListener('touchend', wischEnde);
main.addEventListener('touchcancel', wischEnde);

// Licht schaltet sofort sichtbar um; die Antwort des Servers zeichnet erst neu, wenn die Bewegung durch ist.
let stillBis = 0;
function lichtSofort(aktion) {
  const an = aktion === 'an';
  for (const k of document.querySelectorAll('.lampe, .geraet-kachel:has(.strahlen)')) { k.classList.toggle('an', an); k.classList.toggle('aus', !an); }
  for (const k of document.querySelectorAll('.lampe .kipp')) k.setAttribute('aria-checked', String(an));
  for (const i of document.querySelectorAll('.lampe .seg i')) i.classList.toggle('voll', an);
  for (const st of document.querySelectorAll('.lampe .stand, .geraet-kachel:has(.strahlen) .stand')) st.textContent = t.stand[aktion];
  stillBis = performance.now() + 420;
}

let s = null;
const weiterKey = () => `nt-weiter-${s.buchung?.id}`;
const ersterBesuch = () => !!s.buchung && !localStorage.getItem(weiterKey());
let t = TEXTE.de;
let unterwegs = false;
let gezeigt = null;
let art = null; // im Notfall-Dialog gewählt
let entwarnFrage = false; // erster Tipp auf Fehlalarm fragt nach, erst der zweite hebt den Alarm auf
let aufnahme = null; // läuft gerade eine Aufnahme fürs Sprechen
let diktiert = ''; // der Text, der zuletzt aus dem Diktat kam: Wer gesprochen hat, bekommt die Antwort auch gesprochen
let klang = null; // AudioContext fürs Vorlesen
let spielt = []; // Tonstücke, die gerade laufen oder geplant sind: es läuft immer nur eine Antwort
let startet = false; // das Mikrofon wird gerade geöffnet
let stoerung = null; // der Server antwortet nicht oder kennt die Wohnung nicht: steht fest oben, nicht nur kurz als Meldung
let offenePanik = null; // Notfall-Meldung, die nicht angekommen ist: { art, netz }

// Was schiefgeht, bleibt stehen, bis es wieder geht. Eine verlorene Notfall-Meldung steht über allem.
function maleStoerung() {
  const html = offenePanik
    ? `<b>${t.nichtAngekommen}</b>${offenePanik.netz ? `<p>${t.versucheWeiter}</p>` : `<p>${esc(offenePanik.grund)}</p>`}<button class="rot" data-tu="panikNochmal">${t.nochmal}</button>`
    : stoerung ? `<b>${esc(stoerung.text)}</b>${stoerung.netz ? `<p>${t.keineVerbindung}</p>` : ''}${s ? '' : `<p><a href="${mit('/')}">${t.zurStart}</a></p>`}` : '';
  setze($('stoerung'), html);
  $('stoerung').hidden = !html;
  if (!s) $('text').disabled = $('senden').disabled = true; // ohne Stand gibt es nichts, wohin eine Nachricht ginge
}

const artName = (a) => t.arten[a.art] ?? a.name;
const fest = (satz) => esc(t.fest[satz] ?? satz);
const absaetze = (text) => esc(text).split('\n').map((z) => `<p>${z}</p>`).join('');
const schritte = (liste) => (liste?.length ? `<ol>${liste.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : '');

// Symbole aus Lucide (ISC-Lizenz), demselben Satz, den revenue.arbio.com benutzt. Strich statt Fläche, Farbe kommt aus currentColor.
const ICON = {
  foto: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
  sprechen: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v3"/>',
  stopp: '<rect width="14" height="14" x="5" y="5" rx="2"/>',
  senden: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  warnung: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  start: '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  steuerung: '<rect width="20" height="12" x="2" y="6" rx="6"/><circle cx="16" cy="12" r="2"/>',
  chat: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  wlan: '<path d="M12 20h.01"/><path d="M2 8.82a15 15 0 0 1 20 0"/><path d="M5 12.859a10 10 0 0 1 14 0"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/>',
  kopieren: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  haken: '<path d="M20 6 9 17l-5-5"/>',
  licht: '<g transform="translate(12 23) scale(.8) translate(-12 -22)" stroke-width="2.19"><path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/></g><g class="strahlen"><path d="M12 4.6V2"/><path d="M16.1 5.9l1.5-2.1"/><path d="M7.9 5.9 6.4 3.8"/><path d="M18.6 9.4l2.4-.9"/><path d="M5.4 9.4 3 8.5"/></g>',
  router: '<path d="M2 8.8a15 15 0 0 1 20 0"/><path d="M5 12.9a10 10 0 0 1 14 0"/><path d="M8.5 16.4a5 5 0 0 1 7 0"/><path d="M12 20h.01" stroke-width="2.6"/>',
  neu: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  kalender: '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>',
  croissant: '<path d="m4.6 13.11 5.79-3.21c1.89-1.05 4.79 1.78 3.71 3.71l-3.22 5.81C8.8 23.16.79 15.23 4.6 13.11Z"/><path d="m10.5 9.5-1-2.29C9.2 6.48 8.8 6 8 6H4.5C2.79 6 2 6.5 2 8.5a7.71 7.71 0 0 0 2 4.83"/><path d="M8 6c0-1.55.24-4-2-4-2 0-2.5 2.17-2.5 4"/><path d="m14.5 13.5 2.29 1c.73.3 1.21.7 1.21 1.5v3.5c0 1.71-.5 2.5-2.5 2.5a7.71 7.71 0 0 1-4.83-2"/><path d="M18 16c1.55 0 4-.24 4 2 0 2-2.17 2.5-4 2.5"/>',
  baum: '<path d="M8 19a4 4 0 0 1-2.24-7.32A3.5 3.5 0 0 1 9 6.03V6a3 3 0 1 1 6 0v.04a3.5 3.5 0 0 1 3.24 5.65A4 4 0 0 1 16 19Z"/><path d="M12 19v3"/>',
  route: '<polygon points="3 11 22 2 13 21 11 13 3 11"/>',
  thermo: '<path d="M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0Z"/>',
  rauch: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5"/><path d="M12 5.6h.01" stroke-width="2.4"/>',
  schloss: '<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  minus: '<path d="M5 12h14"/>',
  ort: '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
};
const ic = (name) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICON[name]}</svg>`;
// Kleine Bilder für die Orte in der Nähe, aus dem Namen geraten: Bäcker = Croissant, Tram/Bus/Bahn = Haltestellen-H, Park = Baum.
function tippBild(x) {
  const n = `${x.name} ${x.text}`;
  if (/b(ä|ae)cker|bakery|caf(é|e)|kaffee|coffee/i.test(n)) return `<span class="bild hell">${ic('croissant')}</span>`;
  if (/\btram\b|\bbus\b|bahn|haltestelle|station|\b[MUS]\d/i.test(n)) return '<span class="bild lime"><b>H</b></span>';
  if (/park|garten|wald|see\b|ufer/i.test(n)) return `<span class="bild dunkel">${ic('baum')}</span>`;
  return `<span class="bild dunkel">${ic('ort')}</span>`;
}
// Route in der Karten-App: Apple-Geräte bekommen Apple Karten, alle anderen Google Maps. Flughafen und Bahnhof mit Öffis, sonst zu Fuß.
const APPLE = /iPhone|iPad|Macintosh/.test(navigator.userAgent);
function route(x, gegend) {
  const ziel = encodeURIComponent([x.name, gegend].filter(Boolean).join(', '));
  const weit = /airport|station/.test(x.art ?? '');
  return APPLE ? `https://maps.apple.com/?daddr=${ziel}&dirflg=${weit ? 'r' : 'w'}` : `https://www.google.com/maps/dir/?api=1&destination=${ziel}&travelmode=${weit ? 'transit' : 'walking'}`;
}
const SYMBOL = { foto: ic('foto'), sprechen: ic('sprechen'), stopp: ic('stopp'), senden: ic('senden') };
// Balken wie auf revenue.arbio.com: schmale hohe Striche. voll = an, halb = schraffiert (läuft noch), sonst niedrig und dunkel. bis: nur die ersten so viele tragen art.
const striche = (n, art = '', bis = n) => `<span class="seg" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<i class="${i < bis ? art : ''}"></i>`).join('')}</span>`;

// Heizung / Klima: Attrappe ohne Server. Zustand im Browser je Wohnung, die Raumtemperatur läuft alle 2 s um 0,1° Richtung Soll.
const klimaKey = `nt-klima-${location.pathname}`;
let klima = { an: true, soll: 22, raum: 20.5, modus: 'heizen' };
try {
  const g = JSON.parse(localStorage.getItem(klimaKey)) ?? {};
  klima = { an: g.an === undefined ? true : !!g.an, soll: Math.min(30, Math.max(16, Number(g.soll) || 22)), raum: Number(g.raum) || 20.5, modus: ['heizen', 'kuehlen', 'auto'].includes(g.modus) ? g.modus : 'heizen' };
} catch {}
const merkeKlima = () => { try { localStorage.setItem(klimaKey, JSON.stringify(klima)); } catch {} };
const grad = (x) => `${x.toFixed(1).replace('.', t.komma)}°`;
// ruht: der Modus lässt das Gerät nicht arbeiten (Heizen, aber Raum zu warm); der Raum gleicht sich dann von selbst an.
const klimaLauf = () => {
  const d = klima.raum - klima.soll;
  if (Math.abs(d) < 0.05) return 'haelt';
  if (d < 0) return klima.modus === 'kuehlen' ? 'ruht' : 'heizt';
  return klima.modus === 'heizen' ? 'ruht' : 'kuehlt';
};
const KLIMA = {
  kipp: () => { klima.an = !klima.an; },
  plus: () => { klima.soll = Math.min(30, klima.soll + 0.5); },
  minus: () => { klima.soll = Math.max(16, klima.soll - 0.5); },
  heizen: () => { klima.modus = 'heizen'; },
  kuehlen: () => { klima.modus = 'kuehlen'; },
  auto: () => { klima.modus = 'auto'; },
};
// Farbe der Heizung: Heizen ist orange, Kühlen blau, Auto nach Zieltemperatur. Wärmer heißt kräftiger orange, kälter kräftiger blau; hell wie das Limette.
const klimaAkzent = (k) => {
  const a = Math.min(Math.max((k.soll - 16) / 14, 0), 1), warm = k.modus === 'heizen' || (k.modus === 'auto' && a >= 0.5);
  return warm ? `color-mix(in oklab, #ff9a45 ${Math.round(35 + 65 * a)}%, #ffd8b0)` : `color-mix(in oklab, #5fa8ff ${Math.round(35 + 65 * (1 - a))}%, #cfe5ff)`;
};
// Nur Text und Attribute setzen, das Gerüst bleibt stehen: Fokus und ein laufender Tipp überleben so jeden Tick.
function maleKlima() {
  const k = klima, aus = !k.an || !s?.buchung, voll = k.an ? Math.ceil(((k.soll - 16) / 14) * 20 - 1e-9) : 0; // aufrunden: ein Tipp auf einen Strich füllt genau bis zu ihm
  const karte = document.querySelector('#klima .klima');
  if (karte) {
    karte.classList.toggle('an', k.an); karte.classList.toggle('aus', !k.an);
    karte.querySelector('.stand').textContent = k.an ? `${t.lauf[klimaLauf()]} · ${t.raum(grad(k.raum))}` : t.stand.aus;
    const kipp = karte.querySelector('.kipp');
    kipp.setAttribute('aria-checked', String(k.an)); kipp.setAttribute('aria-label', k.an ? t.klimaAus : t.klimaAn); kipp.disabled = !s?.buchung;
    karte.querySelector('.soll').textContent = grad(k.soll);
    karte.querySelector('[data-klima="minus"]').disabled = aus || k.soll <= 16;
    karte.querySelector('[data-klima="plus"]').disabled = aus || k.soll >= 30;
    for (const b of karte.querySelectorAll('.modi button')) { b.setAttribute('aria-pressed', String(k.modus === b.dataset.klima)); b.disabled = aus; }
    karte.style.setProperty('--klima', klimaAkzent(k));
    karte.querySelectorAll('.seg i').forEach((i, n) => i.classList.toggle('voll', n < voll));
    const sch = karte.querySelector('.schieber');
    sch.setAttribute('aria-valuenow', String(k.soll)); sch.setAttribute('aria-valuetext', grad(k.soll)); sch.setAttribute('aria-disabled', String(aus)); sch.tabIndex = aus ? -1 : 0;
  }
  const kachel = document.querySelector('.klima-kachel');
  if (kachel) {
    kachel.classList.toggle('an', k.an); kachel.classList.toggle('aus', !k.an);
    kachel.style.setProperty('--klima', klimaAkzent(k));
    kachel.querySelector('.stand').textContent = k.an ? `${grad(k.soll)} · ${t.kurz[klimaLauf()]}` : t.stand.aus;
  }
}
// Der Balken ist ein Schieber: Finger oder Maus setzen die Solltemperatur in 0,5°-Schritten, die Tastatur auch.
const setzeSoll = (x) => { const neu = Math.min(30, Math.max(16, Math.round(x * 2) / 2)); if (neu === klima.soll) return; klima.soll = neu; merkeKlima(); maleKlima(); };
const sollAus = (el, e) => { const r = el.querySelector('.seg').getBoundingClientRect(); return 16 + 14 * Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1); };
document.addEventListener('pointerdown', (e) => {
  const el = e.target.closest('.klima .schieber');
  if (!el || el.getAttribute('aria-disabled') === 'true' || e.button > 0 || el.classList.contains('zieht')) return; // ein Finger zur Zeit
  e.preventDefault(); el.focus({ preventScroll: true });
  const id = e.pointerId;
  el.setPointerCapture(id); el.classList.add('zieht');
  setzeSoll(sollAus(el, e));
  const zieh = (m) => { if (m.pointerId === id) setzeSoll(sollAus(el, m)); };
  const los = (m) => { if (m.pointerId !== id) return; el.classList.remove('zieht'); el.removeEventListener('pointermove', zieh); el.removeEventListener('pointerup', los); el.removeEventListener('pointercancel', los); };
  el.addEventListener('pointermove', zieh); el.addEventListener('pointerup', los); el.addEventListener('pointercancel', los);
});
document.addEventListener('keydown', (e) => {
  const el = e.target.closest?.('.klima .schieber');
  if (!el || el.getAttribute('aria-disabled') === 'true') return;
  const ziel = { ArrowRight: klima.soll + 0.5, ArrowUp: klima.soll + 0.5, ArrowLeft: klima.soll - 0.5, ArrowDown: klima.soll - 0.5, Home: 16, End: 30, PageUp: klima.soll + 2, PageDown: klima.soll - 2 }[e.key];
  if (ziel === undefined) return;
  e.preventDefault();
  setzeSoll(ziel);
});
setInterval(() => {
  if (!s || !klima.an || Math.abs(klima.raum - klima.soll) < 0.05) return;
  klima.raum = Math.round((klima.raum + (klima.raum < klima.soll ? 0.1 : -0.1)) * 10) / 10;
  merkeKlima();
  maleKlima();
}, 2000);

function nachricht(n) {
  let inhalt;
  if (n.notfall && n.fremd) {
    // Notfall: die festen Schritte immer deutsch und englisch, nie maschinell übersetzt. Die Sprache des Gastes steht oben.
    const de = `<div lang="de"><p class="sprachmarke">${t.original}</p>${absaetze(n.text)}${schritte(n.schritte)}</div>`;
    const en = `<div lang="en"><p class="sprachmarke">${t.englisch}</p>${absaetze(n.fremd.text)}${schritte(n.fremd.schritte)}</div>`;
    inhalt = s.sprache === 'de' ? de + en : en + de;
  } else if (n.fremd && n.fremd.sprache === s.sprache && s.sprache !== 'de') {
    inhalt = `<div lang="${esc(n.fremd.sprache)}">${absaetze(n.fremd.text)}${schritte(n.fremd.schritte)}</div><div class="klein" lang="de"><p class="sprachmarke">${t.original}</p>${absaetze(n.text)}${schritte(n.schritte)}</div>`;
  } else {
    inhalt = absaetze(n.text) + schritte(n.schritte);
  }
  return `<div class="n ${n.von}${n.notfall ? ' notfall' : ''}">
    ${n.von === 'team' ? `<span class="wer">${t.team}</span>` : ''}
    ${n.foto ? `<img src="${esc(n.foto)}" alt="${t.deinFoto}" width="160">` : ''}
    ${inhalt}
    ${n.von === 'gast' ? '' : `<p class="unter">${n.von === 'agent' ? '<span class="ki">KI</span> ' : ''}${n.regelHinweis ? `<span class="${n.notfall ? 'fest' : 'marker'}">${fest(n.regelHinweis)}</span> ` : ''}${uhr(n.um)} <button class="leise" data-vorlesen="${esc(n.id)}">${t.vorlesen}</button></p>`}
  </div>`;
}

let eingeblendet = false;
function zeichne() {
  const warte = stillBis - performance.now();
  if (warte > 0) return void setTimeout(zeichne, warte);
  t = s.sprache === 'de' ? TEXTE.de : TEXTE.en;
  document.documentElement.lang = s.sprache === 'de' ? 'de' : 'en';
  document.title = s.wohnung.name;
  $('kennung').textContent = s.wohnung.name;
  // Der Anhänger trägt die Nummer aus dem Namen ("Lindenhof Studio 11" -> Studio / 11). Ohne Nummer kein Anhänger.
  const nr = s.wohnung.name.match(/(\S+)\s+(\d+)\s*$/);
  document.querySelector('.anhaenger').style.display = nr ? '' : 'none';
  $('nummer').textContent = nr?.[2] ?? '';
  $('nummer-wort').textContent = nr?.[1].toUpperCase() ?? '';
  $('hallo').textContent = t.hallo(s.buchung?.vorname);
  const wahl = ersterBesuch();
  $('start').dataset.schritt = wahl ? 'wahl' : 'fertig';
  $('sag').textContent = !s.buchung ? t.keineBuchung : wahl ? t.sag : t.hilfe;
  $('wahl').hidden = !wahl;
  setze($('wahl'), wahl ? `<p>${t.wahlFrage}</p><div class="sprachen"><button data-sprache="de" lang="de">Deutsch</button><button data-sprache="en" lang="en">English</button></div>
    <button class="knopf lime breit" data-tu="weiter">${t.weiter}${ic('senden')}</button>` : '');
  const b = s.buchung, info = s.wohnung.info ?? {};
  const sprachcode = t === TEXTE.de ? 'de-DE' : 'en-GB';
  const abreise = b && new Date(b.bis).toLocaleDateString(sprachcode, { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'Europe/Berlin' });
  const abUhr = b && new Date(b.bis).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
  // Im Umschlag: das, wonach Gäste in der ersten Stunde fragen.
  const daten = [
    info.etage !== undefined && [t.wo, t.etage(info.etage)],
    info.flaeche && [t.groesse, `${info.flaeche} m²`],
    b && [t.bisZeile, esc(abreise)],
    b && [t.checkout, t.uhrzeit(abUhr)],
  ].filter(Boolean);
  $('aufenthalt').hidden = !daten.length;
  setze($('aufenthalt'), `<p class="eyebrow">${ic('kalender')}${t.aufenthalt}</p><dl class="daten">${daten.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`);
  const w = info.wlan;
  $('wlan').hidden = !w;
  setze($('wlan'), w ? `<p class="eyebrow">${ic('wlan')}${t.wlan}</p><div class="felder">
    <p class="feld"><span>${t.netz}</span><b>${esc(w.name)}</b></p>
    ${w.passwort ? `<p class="feld"><span>${t.passwort}</span><b>${esc(w.passwort)}</b></p><button class="knopf hohl" data-kopiere="${esc(w.passwort)}">${ic('kopieren')}<span>${t.kopieren}</span></button>` : ''}</div>` : '');
  // Rund ums Haus: Arbios eigene Beschreibung und die Orte in der Nähe, wie im Begrüßungsbrief eines Gastgebers.
  const tipps = info.tipps ?? [];
  $('haus').hidden = !info.haus && !tipps.length;
  setze($('haus'), `<p class="eyebrow">${ic('ort')}${t.hausTitel}</p>${info.haus ? `<p>${esc(info.haus)}</p>` : ''}${tipps.length ? `<ul class="tipps">${tipps.map((x) => `<li>${tippBild(x)}<div><p><b>${esc(x.name)}</b> ${esc(x.text)}</p><a class="route" href="${esc(route(x, info.gegend))}" target="_blank" rel="noopener" aria-label="${esc(t.routeZu(x.name))}">${ic('route')}${t.route}</a></div></li>`).join('')}</ul>` : ''}`);
  setze($('gruss'), b ? `${esc(t.gruss(s.wohnung.ort))}<small>${t.absender}</small>` : '');
  $('plan-knopf').textContent = t.plan;
  $('plan-zu').textContent = t.planZu;
  $('plan-bild').alt = t.plan;
  $('sprache').setAttribute('aria-label', t.spracheTitel);
  for (const k of document.querySelectorAll('[data-sprache]')) { k.setAttribute('aria-pressed', k.dataset.sprache === (s.sprache === 'de' ? 'de' : 'en')); k.disabled = !s.buchung; }
  for (const a of $('bereiche').querySelectorAll('a')) setze(a, `${ic(a.dataset.zu)}${t.bereiche[a.dataset.zu]}`);
  setzeLinse(true);
  setze($('nf-knopf'), `${ic('warnung')}<span>${t.notfall}</span>`);
  $('nf-knopf').disabled = !s.buchung;
  maleStoerung();

  const a = s.alarm;
  setze($('alarm'), a ? `<i class="takt"></i><p><b>${esc(t.alarm((a.arten ?? [a.art]).map((art) => t.arten[art] ?? s.notfallArten.find((x) => x.art === art)?.name ?? a.name).join(', ')))}</b> ${t.informiert}</p><p class="stand">${esc(t.gemeldet(uhr(a.seit)))}${a.uebernommenUm ? ` <b>${esc(t.uebernommen(uhr(a.uebernommenUm)))}</b>` : ''}</p><p>${esc((a.licht ? t.lichtAn : t.lichtAus) ?? a.lichtGrund)}</p><button class="entwarnen" data-tu="entwarnen"${s.buchung ? '' : ' disabled'}>${entwarnFrage ? t.wirklich : t.fehlalarm}</button>` : '');
  if (!a) entwarnFrage = false;
  $('alarm').hidden = !a;

  const l = s.schalter.licht;
  setze($('lampe'), l ? `<div class="karte lampe ${l.stand}">
    <div class="geraet"><span class="kachel">${ic('licht')}</span><p><b>${t.licht}</b><span class="stand">${t.stand[l.stand] ?? esc(l.stand)}</span></p>
    ${l.stand === 'blinkt' ? '' : `<button class="kipp" role="switch" aria-checked="${l.stand === 'an'}" aria-label="${l.stand === 'an' ? t.ausschalten : t.anschalten}" data-licht="${l.stand === 'an' ? 'aus' : 'an'}"${s.buchung ? '' : ' disabled'}></button>`}</div>
    ${striche(20, l.stand === 'an' ? 'voll' : l.stand === 'blinkt' ? 'rot' : '')}
  </div>` : '');
  const r = s.schalter.router;
  setze($('schalter'), r ? `<div class="karte"><div class="geraet"><span class="kachel">${ic('router')}</span><p><b>${t.router}</b><span class="stand${r.stand === 'neustart' ? '' : ' an'}">${t.stand[r.stand] ?? esc(r.stand)}</span></p><button class="knopf hohl" data-sag="${esc(t.routerSatz)}"${r.stand === 'neustart' || !s.buchung ? ' disabled' : ''}>${ic('neu')}<span>${t.neuStarten}</span></button></div>${r.stand === 'neustart' ? striche(20, 'halb') : ''}</div>` : '');
  setze($('klima'), `<div class="karte klima">
    <div class="geraet"><span class="kachel">${ic('thermo')}</span><p><b>${t.klima}</b><span class="stand"></span></p>
    <button class="kipp" role="switch" data-klima="kipp"></button></div>
    <p class="soll"></p>
    <div class="regler"><button data-klima="minus" aria-label="${t.kaelter}">${ic('minus')}</button><button data-klima="plus" aria-label="${t.waermer}">${ic('plus')}</button></div>
    <div class="modi" role="group" aria-label="${t.modusTitel}">${['heizen', 'kuehlen', 'auto'].map((m) => `<button data-klima="${m}">${t.modi[m]}</button>`).join('')}</div>
    <div class="schieber" role="slider" tabindex="0" aria-label="${t.klimaSchieber}" aria-valuemin="16" aria-valuemax="30">${striche(20)}</div>
  </div>`);
  setze($('rauch'), `<div class="karte rauch an"><div class="geraet"><span class="kachel">${ic('rauch')}</span><p><b>${t.rauch}</b><span class="stand">${t.rauchAktiv}</span></p><span class="schloss" role="img" aria-label="${t.rauchFest}" title="${t.rauchFest}">${ic('schloss')}</span></div>
    <p>${t.rauchText}</p><p class="fakten">${t.rauchFakten}</p></div>`);
  setze($('steuer-hilfe'), `<p>${t.steuerHilfe}</p><a class="knopf lime" href="#chat">${ic('chat')}${t.assistentFragen}</a>`);

  const offen = s.anliegen.filter((x) => !x.erledigt).length;
  // Alle Kacheln sind nur Anzeige und führen zur Steuerung; geschaltet wird dort.
  const lage = [
    l && `<a class="geraet-kachel ${l.stand}" href="#steuerung">${ic('licht')}<b>${t.lichtKurz}</b><span class="stand">${l.stand === 'blinkt' ? t.stand.blinkt : t.stand[l.stand] ?? esc(l.stand)}</span></a>`,
    r && `<a class="geraet-kachel ${r.stand}" href="#steuerung">${ic('router')}<b>${t.router}</b><span class="stand">${t.stand[r.stand] ?? esc(r.stand)}</span></a>`,
    `<a class="geraet-kachel klima-kachel" href="#steuerung">${ic('thermo')}<b>${t.klima}</b><span class="stand"></span></a>`,
    `<a class="geraet-kachel rauch-kachel an" href="#steuerung">${ic('rauch')}<b>${t.rauch}</b><span class="stand">${t.rauchAktiv}</span></a>`,
  ].filter(Boolean).join('');
  // Der Assistent ist der Hauptweg: schwarz und limettengrün wie "Weg 3 · mit Arbio".
  setze($('wege'), `<div class="weg ki"><p class="eyebrow">${ic('chat')}${t.kiMarke}</p><h2>${t.kiTitel}</h2><p>${t.kiText}${offen ? ` ${t.laufen(offen)}` : ''}</p>
      <a class="knopf voll breit" href="#chat">${t.kiOeffnen}${ic('senden')}</a></div>
    <div class="weg steuer"><p class="eyebrow">${ic('steuerung')}${t.steuerMarke}</p><h2>${t.steuerTitel}</h2><div class="kacheln">${lage}</div><a class="knopf voll breit" href="#steuerung">${t.zurSteuerung}${ic('senden')}</a></div>`);
  maleKlima();

  setze($('ki-kopf'), `<span class="punkt" aria-hidden="true">${ic('chat')}</span><p><b>${t.kiName}</b><span>${esc(t.kiKennt(s.wohnung.name))}</span></p><span class="ki-schild">KI</span><p class="hinweis">${t.kiHinweis}</p>`);
  setze($('anliegen'), s.anliegen.map((x) => `<li class="${x.erledigt ? 'zu' : ''}"><b>${fest(x.titel)}</b>${fest(x.stand)}
    ${x.stufen ? `<ol class="stufen">${x.stufen.map((st, i) => `<li class="${i < x.stufe || (i === x.stufe && (x.erledigt || i === x.stufen.length - 1)) ? 'da' : i === x.stufe ? 'da jetzt' : ''}">${striche(7)}${t.stufen[st.name] ?? esc(st.name)}${st.um ? ` <span class="zahl">${uhr(st.um)}</span>` : ''}</li>`).join('')}</ol>` : ''}</li>`).join(''));

  setze($('verlauf'), s.nachrichten.map(nachricht).join(''));
  $('mensch').textContent = t.mensch;
  $('mensch').hidden = !s.uebernommen;
  // Keine Beispiel-Probleme zum Antippen: Der Gast schreibt, was wirklich ist. Nur auf eine Rückfrage gibt es Ja und Nein.
  setze($('schnell'), s.wartetAufAntwort ? `<button data-sag="${t.ja}">${t.ja}</button><button data-sag="${t.nein}">${t.nein}</button>` : '');

  const zu = !s.buchung;
  $('text').placeholder = t.frage;
  $('text').setAttribute('aria-label', t.nachricht);
  setze($('senden'), SYMBOL.senden);
  $('senden').setAttribute('aria-label', t.senden);
  $('text').disabled = $('senden').disabled = zu || unterwegs;
  $('gehoert').textContent = s.modus.stimme === 'gradium' ? t.gehoertEcht : t.gehoert;
  // Echte Aufnahme nur, wo der Browser das Mikrofon hergibt (localhost oder https). Im WLAN ohne https fehlt der Knopf mit Gradium.
  setze($('werkzeug'), `${s.modus.foto === 'aus' ? '' : `<button type="button" class="rund" data-tu="foto" aria-label="${s.modus.foto === 'beispiel' ? t.beispielfoto : t.foto}" title="${s.modus.foto === 'beispiel' ? t.beispielfoto : t.foto}"${zu ? ' disabled' : ''}>${SYMBOL.foto}</button>`}
    ${s.modus.stimme === 'gradium' && !navigator.mediaDevices?.getUserMedia ? '' : `<button type="button" class="rund${aufnahme ? ' laeuft' : ''}" data-tu="sprechen" aria-label="${aufnahme ? t.stopp : t.sprechen}" title="${aufnahme ? t.stopp : t.sprechen}"${zu ? ' disabled' : ''}>${aufnahme ? SYMBOL.stopp : SYMBOL.sprechen}</button>`}`);

  if (s.nachrichten.length !== gezeigt && bereich() === 'chat') nachUnten(); // auch beim ersten Laden: die Bühne öffnet direkt mit #chat
  gezeigt = s.nachrichten.length;
  // Beim ersten Öffnen in dieser Sitzung kommen die Karten der Startseite gestaffelt herein, danach nie wieder.
  if (!eingeblendet && bereich() === 'start') {
    eingeblendet = true;
    if (!sessionStorage.getItem('nt-eingeblendet')) { sessionStorage.setItem('nt-eingeblendet', '1'); kommtRein($('start').querySelectorAll(':scope > :not([hidden])')); }
  }
}

// Der Server legt für denselben Notfall nur ein Ticket an, deshalb darf die Meldung beliebig oft wiederholt werden.
const nachUnten = () => window.scrollTo(0, document.documentElement.scrollHeight);

async function panik(a) {
  try {
    await sende(`${api}/panik`, { art: a });
    offenePanik = null;
  } catch (e) {
    offenePanik = { art: a, netz: !!e.netz, grund: e.message };
  }
  maleStoerung();
}

const lade = beiAenderung(async () => {
  if (offenePanik?.netz && !unterwegs) await panik(offenePanik.art);
  try {
    s = await hole(api);
    stoerung = null;
  } catch (e) {
    stoerung = { text: e.message, netz: !!e.netz };
    return maleStoerung();
  }
  zeichne();
});

// Doppeltes Tippen schickt nur eine Anfrage: Solange eine unterwegs ist, sind die Knöpfe gesperrt.
async function einmal(tu) {
  if (unterwegs || ruhig()) return;
  unterwegs = true;
  $('senden').disabled = true;
  try {
    await tu();
  } catch (e) {
    melde(e.message);
  } finally {
    unterwegs = false;
    await lade();
    ruhe();
  }
}

// Zeigt beim Warten, dass etwas passiert: Text mit Punkten und ein Balken in der Eingabe. laedt(null) macht den Balken voll und blendet beides aus.
function laedt(text) {
  const form = $('eingabe');
  if (text) {
    $('laedt-text').textContent = text;
    $('laedt').hidden = false;
    form.classList.remove('laedt', 'fertig');
    void form.offsetWidth; // Balken von vorn, auch wenn er gerade noch lief
    form.classList.add('laedt');
    return;
  }
  if (!form.classList.contains('laedt')) return;
  $('laedt').hidden = true;
  form.classList.replace('laedt', 'fertig');
}

function sag(text) {
  text = text.trim();
  if (!text) return;
  const laut = diktiert === text;
  diktiert = '';
  const vorher = s.nachrichten.length;
  if (laut) freiTon();
  laedt(t.antwortKommt);
  return einmal(async () => {
    await sende(`${api}/nachricht`, { text });
    $('text').value = '';
    $('gehoert').hidden = true;
  }).then(() => {
    laedt(null);
    const antwort = laut && s.nachrichten.slice(vorher).findLast((n) => n.von !== 'gast');
    if (antwort) vorlesen(antwort.id).catch(() => {}); // klappt das Vorlesen nicht, steht die Antwort trotzdem da
  });
}

// Eigene Anfrage für Foto und Ton: Die Antwort kann Ton sein, und ein Foto zu lesen dauert länger als die 8 Sekunden in gemeinsam.js.
async function schicke(pfad, daten) {
  let r;
  try {
    const roh = daten instanceof Blob; // Ton geht roh, alles andere als JSON
    r = await fetch(mit(api + pfad), { method: 'POST', headers: daten ? { 'content-type': roh ? daten.type : 'application/json' } : {}, body: daten && (roh ? daten : JSON.stringify(daten)), signal: AbortSignal.timeout(20000) });
  } catch {
    throw new Error('Keine Antwort nach 20 Sekunden. Bitte noch einmal versuchen.');
  }
  if (r.ok && r.headers.get('content-type')?.startsWith('audio/')) return r; // Ton wird gelesen, während er kommt
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.fehler ?? 'Das hat nicht geklappt.');
  return j;
}

// Das Foto wird im Handy verkleinert: höchstens 1024 px zum Lesen, 160 px als Vorschau im Verlauf.
async function fotoSenden(datei) {
  let bild;
  try { bild = await createImageBitmap(datei); } catch { throw new Error(t.fotoKaputt); }
  const male = (max, guete) => {
    const f = Math.min(1, max / Math.max(bild.width, bild.height));
    const c = Object.assign(document.createElement('canvas'), { width: Math.round(bild.width * f), height: Math.round(bild.height * f) });
    c.getContext('2d').drawImage(bild, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', guete);
  };
  await schicke('/foto', { daten: male(1024, 0.82).split(',')[1], typ: 'image/jpeg', vorschau: male(160, 0.6) });
}

// Der Browser liefert Rohwerte (16 kHz mono). Sie gehen schon beim Sprechen live zu Gradium; als WAV liegen sie bereit, falls das nicht klappt. Höchstens 20 Sekunden.
async function starteAufnahme() {
  const ctx = new AudioContext({ sampleRate: 16000 }); // noch im Tippen anlegen, sonst bleibt er auf iOS stumm (suspended)
  if (navigator.audioSession) navigator.audioSession.type = 'auto'; // nach dem Vorlesen stand es auf reinem Abspielen
  let strom;
  try { strom = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (f) { ctx.close(); throw f; }
  const live = liveDiktat(ctx.sampleRate);
  const quelle = ctx.createMediaStreamSource(strom);
  const proz = ctx.createScriptProcessor(2048, 1, 1);
  const teile = [];
  proz.onaudioprocess = (e) => {
    const teil = new Float32Array(e.inputBuffer.getChannelData(0));
    teile.push(teil);
    live.sende(teil);
  };
  quelle.connect(proz);
  proz.connect(ctx.destination);
  const uhr = setTimeout(() => aufnahme && TU.sprechen(), 20000);
  aufnahme = async () => {
    clearTimeout(uhr);
    proz.disconnect();
    quelle.disconnect();
    strom.getTracks().forEach((s) => s.stop());
    await ctx.close();
    return { text: await live.ende(), wav: wav(teile, ctx.sampleRate) };
  };
}

// Live-Diktat: Der Ton geht direkt zu Gradium, mit einem Einmal-Schlüssel vom Server (der Key bleibt dort). Nach dem Stopp ist der Text dann nach etwa 0,4 s da statt nach 3 bis 5 s.
// Jeder Fehler endet in null, dann geht die ganze Aufnahme wie früher über den Server.
function liveDiktat(rate) {
  const SCHLUSS = JSON.stringify({ type: 'end_of_stream' });
  let ws = null, warte = [], zu = false, text = '', fertig;
  const ende = new Promise((r) => (fertig = r));
  schicke('/hoeren').then(({ token, sprache }) => {
    const w = new WebSocket(`wss://api.gradium.ai/api/speech/asr?token=${encodeURIComponent(token)}`);
    w.onopen = () => w.send(JSON.stringify({ type: 'setup', model_name: 'default', input_format: `pcm_${rate}`, json_config: { language: sprache } }));
    w.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.type === 'ready') { ws = w; warte.forEach((x) => w.send(x)); warte = null; if (zu) w.send(SCHLUSS); }
      else if (m.type === 'text') $('text').value = text = `${text} ${m.text}`.trim(); // der Gast sieht schon beim Sprechen mit
      else if (m.type === 'end_of_stream') { fertig(text); w.close(); }
      else if (m.type === 'error') fertig(null);
    };
    w.onerror = w.onclose = () => fertig(null); // nach end_of_stream ohne Wirkung, ein Promise löst nur einmal
  }).catch(() => fertig(null));
  return {
    sende: (teil) => {
      const x = JSON.stringify({ type: 'audio', audio: btoa(String.fromCharCode(...pcm16([teil]))) });
      if (ws) ws.send(x);
      else warte?.push(x);
    },
    ende: () => {
      zu = true;
      ws?.send(SCHLUSS);
      return Promise.race([ende, new Promise((r) => setTimeout(r, 5000, null))]);
    },
  };
}

function pcm16(teile) {
  const d = new DataView(new ArrayBuffer(teile.reduce((a, x) => a + x.length, 0) * 2));
  let o = 0;
  for (const x of teile) for (const v of x) { d.setInt16(o, Math.max(-1, Math.min(1, v)) * 0x7fff, true); o += 2; }
  return new Uint8Array(d.buffer);
}

function wav(teile, rate) {
  const daten = pcm16(teile);
  const d = new DataView(new ArrayBuffer(44));
  const wort = (o, s) => [...s].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0)));
  wort(0, 'RIFF'); d.setUint32(4, 36 + daten.length, true); wort(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true);
  d.setUint32(24, rate, true); d.setUint32(28, rate * 2, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); wort(36, 'data'); d.setUint32(40, daten.length, true);
  return new Blob([d, daten], { type: 'audio/wav' });
}

// iOS spielt nur Ton, wenn der AudioContext im Tippen selbst angelegt oder fortgesetzt wurde. Darum hier, bevor auf die Antwort gewartet wird.
function freiTon() {
  if (navigator.audioSession) navigator.audioSession.type = 'playback'; // iOS: auch bei Stumm-Schalter hörbar, wie ein Video
  klang ??= new AudioContext();
  klang.resume();
}

function stille() {
  spielt.forEach((q) => q.stop());
  spielt = [];
}

// Gradium schickt 16-Bit-PCM als Strom. Jedes Stück wird gleich hinten angehängt: Die Stimme beginnt, während der Rest noch lädt.
async function spiele(r) {
  const rate = Number(/rate=(\d+)/.exec(r.headers.get('content-type'))?.[1] ?? 24000);
  const leser = r.body.getReader();
  const meine = spielt;
  let zeit = klang.currentTime + 0.1, rest = new Uint8Array(0);
  while (spielt === meine) { // ein neues Vorlesen hält dieses an
    const { done, value } = await leser.read();
    if (done) return;
    const b = new Uint8Array(rest.length + value.length);
    b.set(rest);
    b.set(value, rest.length);
    const n = b.length >> 1;
    rest = b.slice(n * 2); // ein halbes Sample wartet aufs nächste Stück
    if (!n) continue;
    const d = new DataView(b.buffer, 0, n * 2);
    const puffer = klang.createBuffer(1, n, rate);
    const kanal = puffer.getChannelData(0);
    for (let i = 0; i < n; i++) kanal[i] = d.getInt16(i * 2, true) / 32768;
    const q = Object.assign(klang.createBufferSource(), { buffer: puffer });
    q.connect(klang.destination);
    zeit = Math.max(zeit, klang.currentTime + 0.02);
    q.start(zeit);
    zeit += puffer.duration;
    meine.push(q);
  }
  leser.cancel().catch(() => {});
}

async function vorlesen(id) {
  freiTon();
  const a = await schicke('/vorlesen', { id });
  stille();
  window.speechSynthesis?.cancel();
  if (a instanceof Response) return spiele(a);
  if (!window.speechSynthesis) return melde(t.keineStimme);
  speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(a.text), { lang: a.sprache }));
}

async function gehoert(a) {
  diktiert = $('text').value = (a?.text || (await schicke('/gesprochen', a?.wav)).text).trim();
  $('gehoert').hidden = false;
}

const TU = {
  foto: () => (s.modus.foto === 'beispiel' ? einmal(() => schicke('/foto', { daten: 'AAAA', typ: 'image/jpeg', vorschau: '/beispiel-f28.svg' })) : $('datei').click()),
  sprechen: async () => {
    if (s.modus.stimme !== 'gradium') return einmal(gehoert);
    if (unterwegs || startet || ruhig()) return; // sonst startet ein Doppelklick zwei Aufnahmen oder wirft eine laufende weg
    if (!aufnahme) {
      startet = true;
      try { await starteAufnahme(); } catch { return melde(t.keinMikro); } finally { startet = false; ruhe(); }
      return zeichne();
    }
    const fertig = aufnahme;
    aufnahme = null;
    laedt(t.erkennt);
    return einmal(async () => gehoert(await fertig())).then(() => laedt(null));
  },
  notfall: () => {
    art = null;
    setze($('nf-titel'), `${ic('warnung')}${t.nfTitel}`);
    $('nf-112').textContent = t.nf112;
    $('nf-zu').textContent = t.zu;
    maleNotfall();
    $('notfall').showModal();
  },
  panikNochmal: () => panik(offenePanik.art).then(lade),
  entwarnen: () => {
    if (!entwarnFrage) { entwarnFrage = true; return zeichne(); }
    entwarnFrage = false;
    einmal(() => sende(`${api}/entwarnen`, {}));
  },
};

function maleNotfall() {
  setze($('nf-arten'), s.notfallArten.map((a) => `<button data-art="${a.art}" aria-pressed="${a.art === art}">${esc(artName(a))}</button>`).join(''));
  const gewaehlt = s.notfallArten.find((a) => a.art === art);
  $('nf-los').disabled = !gewaehlt;
  $('nf-los').textContent = gewaehlt ? t.nfLos(artName(gewaehlt)) : t.nfWaehlen;
}

$('eingabe').addEventListener('submit', (e) => { e.preventDefault(); sag($('text').value); });
$('datei').addEventListener('change', () => { const d = $('datei').files[0]; $('datei').value = ''; if (d) einmal(() => fotoSenden(d)); });
// Pop-up raus: 32 px runter und ausblenden in 200 ms. Der Notfall selbst wartet nie auf die Bewegung.
const schliesse = (d) => (still() ? d.close() : d.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(32px)' }], { duration: 200, easing: SANFT }).finished.then(() => d.close()));
$('nf-zu').addEventListener('click', () => schliesse($('notfall')));
// Grundriss: nur für Wohnungen, die einen Plan haben (web/grundriss-<id>.svg).
const planUrl = `/grundriss-${encodeURIComponent(wohnung)}.svg`;
fetch(planUrl).then((r) => { $('plan-knopf').hidden = !r.ok; }).catch(() => {});
$('plan-knopf').addEventListener('click', () => { $('plan-bild').src = planUrl; $('plan').showModal(); });
$('plan-zu').addEventListener('click', () => schliesse($('plan')));
// Der Notfall wartet auf nichts: Auch wenn gerade ein Foto oder ein Diktat unterwegs ist, geht die Meldung sofort raus.
$('nf-los').addEventListener('click', () => { panik(art).then(lade); schliesse($('notfall')); });
document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  if (b.dataset.kopiere) navigator.clipboard?.writeText(b.dataset.kopiere).then(() => { setze(b, `${ic('haken')}<span>${t.kopiert}</span>`); }, () => {});
  else if (b.dataset.sag) {
    if (bereich() !== 'chat') location.hash = 'chat'; // der Router-Knopf in der Steuerung ist ein Satz an den Assistenten: dessen Antwort steht im Chat
    sag(b.dataset.sag);
  } else if (b.dataset.tu === 'weiter') { localStorage.setItem(weiterKey(), '1'); zeichne(); window.scrollTo(0, 0); kommtRein($('start').querySelectorAll(':scope > :not([hidden])'));
  } else if (b.dataset.sprache) einmal(() => sende(`${api}/sprache`, { sprache: b.dataset.sprache }));
  else if (b.dataset.licht) { const aktion = b.dataset.licht; if (!unterwegs) lichtSofort(aktion); einmal(() => sende(`${api}/schalten`, { aktion })); }
  else if (b.dataset.klima) { KLIMA[b.dataset.klima](); merkeKlima(); maleKlima(); }
  else if (b.dataset.vorlesen) vorlesen(b.dataset.vorlesen).catch((f) => melde(f.message));
  else if (b.dataset.art) { art = b.dataset.art; maleNotfall(); }
  else if (b.dataset.tu) TU[b.dataset.tu]();
});

// Im Chat steht das Neueste unten, in den anderen Ansichten der Anfang oben.
addEventListener('hashchange', () => { zeigeBereich(); if (bereich() === 'chat') nachUnten(); else window.scrollTo(0, 0); });
zeigeBereich();

if (window.self === window.top) $('rand').innerHTML = `<p>Das sieht der Gast, wenn er sein Handy an den Sticker in der Wohnung hält.</p>
  <p>${demo ? 'Demo-Modus: feste Antworten, nichts geht ins Netz.' : ''}</p>
  <p><a href="${mit('/team')}">Team-Ansicht</a><br><a href="${mit('/buehne')}">Alles auf einem Bildschirm</a><br><a href="${mit('/')}">Andere Wohnung</a></p>`;
