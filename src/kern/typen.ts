// Alle Datenformen der Demo. Nur Typen, kein Code.
// Arbios echte Daten werden in src/adapter/arbio.ts auf Wohnung und Buchung abgebildet.

export type Team = 'gaesteservice' | 'technik' | 'reinigung' | 'vor_ort' | 'notdienst';
export type Klasse = 'geraet' | 'wlan' | 'zugang' | 'sauberkeit' | 'ausstattung' | 'laerm' | 'buchung' | 'unbekannt';
export type NotfallArt = 'wasser' | 'gas' | 'feuer' | 'strom';
export type Dringlichkeit = 'normal' | 'hoch' | 'dringend' | 'kritisch'; // kritisch gibt es nur bei Notfall-Tickets
export type Schaltgeraet = 'licht' | 'router';
export type Schaltaktion = 'an' | 'aus' | 'neustart';

// ---------- Stammdaten (kommen über den Adapter) ----------

export type Geraet = { art: string; marke?: string; modell?: string };
export type Steckdose = { geraet: Schaltgeraet; adresse?: string };
export type Wohnung = {
  id: string;
  name: string;
  haus: string;
  ort: string;
  geraete: Geraet[];
  steckdosen: Steckdose[];
  // Was der Gast zur Begrüßung sieht, aus Arbios Wohnungsprofil. Fehlt, wenn die Daten es nicht hergeben.
  info?: { etage?: number; flaeche?: number; wlan?: { name: string; passwort: string }; haus?: string; gegend?: string; tipps?: { name: string; text: string; art?: string }[] };
};
export type Buchung = {
  id: string;
  wohnungId: string;
  gast: string;
  von: string; // ISO
  bis: string; // ISO
  ausgecheckt?: boolean;
};

// ---------- Erkennung ----------

// Was aus einer Gastnachricht herausgelesen wird. Bei Regeln heißt dasselbe "Auslöser":
// geraet/fehlercode/marke leer = egal, symptome = müssen alle vorkommen.
export type Merkmale = {
  klasse: Klasse;
  geraet?: string;
  fehlercode?: string;
  marke?: string; // nur im Fall, nie im Auslöser (dort steht die Marke als Bedingung)
  symptome: string[];
};
export type Erkennung = {
  merkmale: Merkmale;
  notfall?: NotfallArt;
  befehl?: { geraet: Schaltgeraet; aktion: Schaltaktion };
  rueckmeldung?: 'ja' | 'nein';
  verschlimmerung?: 'stark' | 'schwach';
  gruss?: boolean;
};

// ---------- Playbook ----------

export type Bedingung = { feld: 'marke' | 'wohnung' | 'haus'; wert: string };
export type Schritt =
  | { art: 'anleitung'; text: string }
  | { art: 'schalten'; geraet: Schaltgeraet; aktion: Schaltaktion }
  | { art: 'ticket'; titel: string }; // ein Team muss hin, der Agent legt das Ticket selbst an

export type Handlung = {
  schritte: Schritt[];
  team: Team; // wer zuständig ist, wenn ein Mensch gebraucht wird
  eskalation: { dringlichkeit: Dringlichkeit };
  gastText: string;
  umfang: 'buchung' | 'wohnung' | 'mehrere';
};
export type Muster = { ausloeser: Merkmale; bedingungen: Bedingung[] };

export type Herkunft = {
  art: 'start' | 'gelernt' | 'anweisung' | 'fest'; // anweisung = ein Mitarbeiter hat sie dem Agenten im Terminal diktiert
  fallId?: string;
  ticketId?: string;
  geloestVon?: string;
  bestaetigtVon: string;
  bestaetigtUm: string;
};
export type Ausnahme = { wohnungId: string; grund: string; von: string; um: string };
// Wie eine Version entstanden ist. Version 1 hat keinen Eintrag, jede weitere nennt einen Menschen.
export type Aenderung = { um: string; von: string; art: 'hand' | 'erweitert' | 'ersetzt' | 'bestaetigt' | 'freigabe'; text: string };

export type Regel = Muster &
  Handlung & {
    id: string;
    version: number;
    status: 'aktiv' | 'in_pruefung' | 'stillgelegt';
    fest: boolean;
    notfall?: NotfallArt;
    ausnahmen: Ausnahme[];
    herkunft: Herkunft;
    erfolge: number;
    fehlschlaege: number;
    offen: number; // angewendet, Rückmeldung steht aus
    vertrauen: number;
    aenderung?: Aenderung;
    vorversionen: Omit<Regel, 'vorversionen'>[];
    verlauf: { um: string; text: string }[];
  };

export type Pruefung = {
  gesperrt?: string; // darf so nicht bestätigt werden
  dublette?: string; // Regel-Id: gleicher Auslöser, gleiche Lösung
  widersprueche: string[]; // Regel-Ids: gleicher Auslöser, andere Lösung
  erweiterbar?: string; // Regel-Id: gleiche Lösung, Auslöser lässt sich zusammenlegen
  hinweise: string[];
};
export type Entwurf = Muster & Handlung;
export type Vorschlag = {
  id: string;
  status: 'offen' | 'bestaetigt' | 'abgelehnt';
  quelle: 'loesung' | 'anweisung'; // aus der Lösung eines Tickets oder aus einer Anweisung im Team-Terminal
  fallId?: string; // nur bei quelle "loesung"
  ticketId?: string;
  anweisung?: string; // Wortlaut des Mitarbeiters
  bezugRegelId?: string; // Regel, die in diesem Fall nicht geholfen hat
  entwurf: Entwurf;
  weggelassen: string[]; // was beim Verallgemeinern gestrichen wurde
  pruefung: Pruefung;
  gastRueckmeldung: 'offen' | 'geholfen' | 'nicht_geholfen' | 'entfaellt';
  geloestVon: string;
  erstelltUm: string;
  entschiedenVon?: string;
  entschiedenUm?: string;
  ergebnis?: { art: 'neu' | 'zusammengefuehrt' | 'ersetzt' | 'ausnahme' | 'erweitert'; regelId: string; version: number };
};
export type Entscheidung = 'ersetzen' | 'nur_hier' | 'erweitern';

// ---------- Fälle und Gespräch ----------

export type Anwendung = {
  regelId: string;
  version: number;
  um: string;
  ausgang: 'offen' | 'geholfen' | 'nicht_geholfen' | 'ueberstimmt' | 'abgebrochen';
  freigabeVon?: string; // Mensch hat die unsichere Regel freigegeben
};
export type Fall = {
  id: string;
  buchungId: string;
  wohnungId: string;
  text: string;
  merkmale: Merkmale;
  quelle: 'lexikon' | 'lexikon+gemini' | 'foto';
  notfall?: NotfallArt;
  status: 'wartet_auf_angabe' | 'wartet_auf_rueckmeldung' | 'beim_team' | 'geschlossen';
  gefragt: ('problem' | 'fehlercode' | 'marke')[];
  anwendungen: Anwendung[];
  ticketId?: string;
  ergebnis?: 'ohne_mensch' | 'mit_mensch' | 'notfall';
  eroeffnetUm: string;
  geschlossenUm?: string;
  protokoll: { um: string; art: string; begruendung: string[] }[]; // warum der Agent so entschieden hat
};

export type Nachricht = {
  id: string;
  um: string;
  von: 'gast' | 'agent' | 'team';
  name?: string;
  text: string;
  schritte?: string[];
  regelHinweis?: string; // "Angewendet: Regel von 14:02 ..."
  ticketId?: string;
  fallId?: string;
  foto?: string; // kleine Vorschau (Daten-URL) oder Pfad zum Beispielbild
  notfall?: NotfallArt; // feste Notfall-Antwort: wird nie maschinell übersetzt
  deutsch?: string; // Gast schrieb in einer anderen Sprache: so liest es das Team
  englisch?: string; // Gast schrieb nicht englisch: so liest es das Team in der englischen Ansicht
  fremd?: { sprache: string; text: string; schritte?: string[] }; // Antwort in der Sprache des Gastes
  fremdVerworfen?: string; // Übersetzung in diese Sprache brachte einen neuen Link oder eine neue Zahl: nicht noch einmal anfragen
};
export type Gespraech = {
  buchungId: string;
  nachrichten: Nachricht[];
  aktiverFallId?: string;
  sprache?: string; // zuletzt erkannte Sprache des Gastes (ISO, "de" = keine Übersetzung)
  uebernommenVon?: string; // ein Mensch führt das Gespräch, der Agent hört nur mit
  gehoert?: { um: string; text: string; merkmale: Merkmale }; // letzte Gastnachricht während der Übernahme
};

// Team-Terminal: Anweisung oder Frage eines Mitarbeiters und die Antwort des Agenten.
export type TerminalEintrag = {
  id: string;
  um: string;
  von: string;
  text: string;
  art: 'vorschlag' | 'antwort' | 'unklar';
  zeilen: string[];
  vorschlagId?: string;
  bezug?: string[]; // Fälle, Tickets, Regeln, auf die sich die Antwort stützt
};

// ---------- Tickets ----------

export type TicketStatus = 'offen' | 'blockiert' | 'in_arbeit' | 'geloest' | 'hinfaellig';
export type Umfang = { art: 'buchung' | 'wohnung' | 'mehrere'; buchungId?: string; wohnungIds: string[] };
export type Ticket = {
  id: string;
  titel: string;
  art: 'gast' | 'reinigung' | 'freigabe' | 'notfall';
  status: TicketStatus;
  team: Team;
  bearbeiter?: string;
  dringlichkeit: Dringlichkeit;
  umfang: Umfang;
  haengtAbVon: string[];
  fallIds: string[];
  merkmale?: Merkmale;
  faelligBis?: string;
  vorschlagRegelIds: string[]; // Hilfe für den Menschen: Regeln, die fast passen
  grund?: string; // warum es beim Menschen gelandet ist
  vonRegel?: { regelId: string; version: number; fallId: string }; // Ticket kam aus einer Regel (Team-Zuweisung gelernt)
  loesung?: { art: 'anleitung' | 'einsatz'; schritte: string[]; gastText: string; von: string; um: string };
  wartung?: import('./wartung.ts').Uebergabe & { von: string; um: string }; // an Maintenance weitergeleitet, nur Eintrag im System
  verlauf: { um: string; wer: string; text: string; intern: boolean }[];
  erstelltUm: string;
  geloestUm?: string;
};

// ---------- Gesamtzustand ----------

export type Zustand = {
  wohnungen: Wohnung[];
  buchungen: Buchung[];
  regeln: Regel[];
  vorschlaege: Vorschlag[];
  faelle: Fall[];
  tickets: Ticket[];
  gespraeche: Record<string, Gespraech>;
  terminal: TerminalEintrag[];
  zaehler: { fall: number; ticket: number; regel: number; vorschlag: number; nachricht: number };
};

// Alles, was der Kern von außen braucht. In Tests durch Attrappen ersetzt.
export type Umgebung = {
  jetzt: () => Date;
  schalte: (wohnung: Wohnung, geraet: Schaltgeraet, aktion: Schaltaktion) => Promise<boolean>;
  erkenne?: (text: string) => Promise<Gelesen | null>;
  // Foto vom Gerät: dieselbe Form wie bei Text. Danach rechnet der Kern wie immer.
  leseFoto?: (foto: { daten: string; typ: string }) => Promise<Gelesen | null>;
  // Antworten in die Sprache des Gastes. Gleich viele Texte zurück wie hinein, sonst gilt es als misslungen.
  uebersetze?: (eingabe: { sprache: string; texte: string[] }) => Promise<string[] | null>;
  // Lückenfüller fürs Team-Terminal, wenn die Wortlisten eine Anweisung nicht verstehen.
  leseAnweisung?: (text: string) => Promise<{ merkmale?: Partial<Merkmale>; schritte?: string[]; gastText?: string; team?: string } | null>;
  verallgemeinere?: (eingabe: {
    fallText: string;
    schritte: string[];
    gastText: string;
  }) => Promise<{ schritte: string[]; gastText: string } | null>;
};

// Was ein Sprachmodell aus Text oder Foto herausliest. Entschieden wird damit nichts.
export type Gelesen = { merkmale?: Partial<Merkmale>; notfall?: NotfallArt; sprache?: string; deutsch?: string; englisch?: string };

export class Regelverstoss extends Error {}
