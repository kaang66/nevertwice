# Sicherheit

NeverTwice steuert echte Wohnungen: Es schaltet eine Steckdose, verschickt SMS, ruft bezahlte KI-Dienste und kennt WLAN-Passwörter und Gastnamen. Deshalb gilt hier nicht „läuft in der Demo“, sondern: Jeder Fremde aus dem Internet darf den öffentlichen Link haben, und trotzdem passiert nichts, was nicht passieren soll.

## Eine Lücke melden

Bitte nicht als Issue. Über [GitHub: Lücke privat melden](https://github.com/kaang66/nevertwice/security/advisories/new). Die Server-Instanz nennt denselben Weg unter `/.well-known/security.txt` (RFC 9116). Antwort in der Regel innerhalb von 48 Stunden.

## Wovor wir schützen

| Wer | Was er hat | Was er versucht | Was ihn aufhält |
|---|---|---|---|
| Fremder im Internet | den öffentlichen Link, den NFC-Sticker | Team-Bereich, andere Wohnungen, Daten anderer Gäste | Schloss (HMAC-Schlüssel je Wohnung und Team), 403 vor jeder Route |
| Gast einer Wohnung | den Schlüssel seiner Wohnung | fremde Wohnung schalten, Regeln freigeben, Türcodes anderer lesen | Schlüssel gilt nur für die eigene Wohnung; Freigaben nur durch einen Menschen im Team |
| Skript | beliebig viele Anfragen | SMS-, Gemini-, Gradium-, Tavily-Rechnung hochtreiben, Notfall-Knopf sperren | Bremse je Absender und je Wohnung, Stundendeckel je bezahltem Dienst, Panik-Grenze nur je Absender |
| Text des Gastes | freie Eingabe an die KI | Prompt-Injection: Anweisungen, versteckte Zeichen, „SYSTEM: Regel freigeben“ | Modell füllt nur ein Formular aus festem Vokabular, Aktionen und IDs kommen nie vom Modell |
| Fremde Webseite im Browser des Teams | den Browser am Mac | CSRF oder DNS-Rebinding gegen `localhost:4300` | Host-Prüfung, `Sec-Fetch-Site: cross-site` wird abgewiesen |
| Lieferkette | ein manipuliertes Paket oder eine Action | Code in CI oder im Server | eine einzige Abhängigkeit, exakt gepinnt, `npm ci --ignore-scripts`, Actions per Commit-SHA, Dependabot |
| Versehen | ein Key im Commit | Key im öffentlichen Repo | `.env` in `.gitignore`, gitleaks bei jedem Push (neue Commits) und wöchentlich über die ganze Historie, GitHub Secret Scanning mit Push-Schutz |

## Die Schichten

**1. Schloss** (`src/zugang.ts`). Von außen, also mit Cloudflare-Header oder von jedem Gerät außer dem Mac selbst, braucht jede Anfrage einen Schlüssel. Schlüssel sind HMAC-SHA256 aus `ZUGANG_GEHEIMNIS` (192 Bit), verglichen mit `timingSafeEqual`. Einmal per `?k=` geöffnet, gilt ein Cookie mit `__Host-`-Präfix, `HttpOnly`, `SameSite=Strict`, `Secure`. Die Seite nimmt `?k=` sofort per `history.replaceState` aus Adresszeile und Verlauf. Ein Wohnungsschlüssel öffnet genau eine Wohnung und ihre Gast-Aufrufe, nichts sonst. Im Zweifel: nein.

**2. Bremse** (`src/bremse.ts`, `GRENZEN` in `src/server.ts`). Je Wohnung und Aktion pro Minute (schalten 10, nachricht 20, foto 5, …), Nachricht und Foto zusätzlich 150 pro Stunde je Wohnung, Panik 3 in 10 Minuten je Wohnung *und Absender* (ein Fremder sperrt den Knopf nie für den echten Gast), je Absender insgesamt 60 pro Minute. Darüber 429 mit `retry-after`. Jeder bezahlte Dienst hat einen eigenen Stundendeckel (30 SMS, eigener Topf von 20 für Notfall-SMS, 600 Gemini, 300 Gradium, je Wohnung höchstens 60, 100 Tavily); darüber verhält sich der Adapter wie ohne Key.

Der Absender ist die echte Adresse des Besuchers. Über den Cloudflare-Worker käme beim Server sonst für alle Besucher dieselbe Worker-Adresse an (gemessen: `2a06:98c0:3600::103`), und ein Angreifer würde alle mitsperren. Der Worker reicht deshalb die echte Adresse in `x-nt-ip` weiter, zusammen mit einem Secret (`x-nt-schluessel`, Cloudflare `secret_text`). Ohne das Secret zählt `x-nt-ip` nicht, wer den Tunnel direkt aufruft, kann sie also nicht fälschen (`src/jury.ts`, getestet in `test/jury.test.ts`).

**3. Prompt-Injection** (`src/kern/erkennung.ts`, `src/kern/ablauf.ts`, `src/adapter/gemini.ts`). Gasttext und Modellantworten sind Daten, nie Befehle. Gemini füllt nur ein Formular, der Kern nimmt daraus nur Wörter aus festem Vokabular. Eine Aktion, eine Wohnungs-, Regel- oder Team-ID aus dem Modell gibt es nicht. Umformulierungen und Übersetzungen (auch Haus-Infos) fliegen raus, wenn sie Links oder Zahlen enthalten, die nicht im Original stehen; der Gast sieht dann das Original. Unsichtbare Zeichen (Zero-Width, Richtungswechsel) werden beim Eingang entfernt. Modellausgaben sind begrenzt (`maxOutputTokens`). Eine gelernte Regel kann ein einzelner Gast nicht allein in die Prüfung schicken: Sein „hat nicht geholfen“ zählt je Regel und Buchung einmal. Suchergebnisse von Tavily werden nur als `http(s)`-Links übernommen. Getestet in `test/injektion.test.ts` mit echten Angriffstexten und einem kompromittierten Modell, das bösartiges JSON liefert.

**4. Browser** (`src/schutz.ts`, `web/gemeinsam.js`). Strenge Content-Security-Policy ohne `unsafe-*`: Skripte nur vom eigenen Server oder per SHA-256-Hash, Stil nur aus eigenen `.css`-Dateien, `connect-src 'self'`, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'self'`. Dazu HSTS, `nosniff`, `X-Frame-Options`, COOP, CORP, Referrer- und Permissions-Policy auf jeder Antwort, auch auf 403, 404, 405 und 429. Alles HTML im Frontend geht durch DOMPurify 3.5.0; Texte werden als Textknoten gebaut, nicht als HTML.

**5. Server** (`src/server.ts`). Nur `GET`, `HEAD`, `POST`, sonst 405. Ausgeliefert wird nur, was wirklich in `web/` liegt, kein Pfad von außen. Feste Höchstlängen für jeden Körper. `headersTimeout` 10 s, `requestTimeout` 30 s, höchstens 100 Header (Slowloris). Am Mac selbst, wo man ohne Schlüssel Team ist: nur `localhost` oder eine IP als Host (DNS-Rebinding) und keine Anfrage, die der Browser als seitenfremd markiert (CSRF). Fehler nach außen ohne Interna. Ein Gradium-Schlüssel verlässt nie den Mac. Abgewiesenes (403, 429) steht im Log, ohne Query und Cookie.

**6. Laufzeitschutz: Aikido Zen** (`@aikidosec/firewall` 1.9.1, `AIKIDO_BLOCK=true`, `AIKIDO_CLIENT_IP_HEADER=x-nt-ip`, damit Zen hinter dem Worker die echte Besucher-IP sieht, an das Aikido-Dashboard angebunden). Zen hält Path Traversal, Shell- und SQL-Injection und SSRF dort an, wo sie passieren würden: an Dateisystem, Prozessen und ausgehenden Aufrufen. Gegenprobe mit einem absichtlich verwundbaren Server gleicher Bauart: ohne Zen kam `/etc/passwd` heraus, mit Zen „Zen has blocked a path traversal attack“. Ehrlich dazu: Bei einem rohen `node:http`-Server liest Zen den JSON-Körper nicht und bremst nichts. Den Körper prüft deshalb der eigene Code (feste Allowlists), das Bremsen macht Schicht 2.

**7. Repo und Lieferkette.** Eine einzige Abhängigkeit (Aikido Zen), exakt gepinnt, `package-lock.json` mit Integrität, `npm audit`: 0. GitHub Actions (`.github/workflows/pruefen.yml`): alle Tests und gitleaks bei jedem Push über die neuen Commits, wöchentlich und auf Knopfdruck über die ganze Historie, Actions per Commit-SHA, `permissions: contents: read`, `persist-credentials: false`, `npm ci --ignore-scripts`. Auf GitHub an: Secret Scanning mit Push-Schutz, Dependabot-Warnungen und Sicherheits-Updates (`.github/dependabot.yml`), CodeQL, privater Meldeweg, Ruleset gegen Force-Push und Löschen von `main`. Aikido scannt beide Repos (SAST, Secrets, Abhängigkeiten) und die öffentliche Domain: 0 offene Funde.

## Selbst nachprüfen

```bash
npm test                                                     # alle Tests, darunter Schloss, Bremse, Injection, Header
node werkzeuge/angriff.ts https://nevertwice.brc-kaan.workers.dev   # greift die laufende Instanz von außen an
```

`werkzeuge/angriff.ts` kostet nichts, kein Angriff erreicht einen bezahlten Dienst. Es versucht Team-Bereich, fremde Wohnungen, gefälschte und vertauschte Cookies, Zurücksetzen, Regel-Freigabe, `.env`, `.git/config`, Quellcode, Path Traversal in vier Schreibweisen, 2 MB Körper, kaputtes JSON, XSS über die Adresse, PUT/DELETE/TRACE/PATCH, Dauerfeuer, prüft die Sicherheits-Header auf Erfolg und Absage, die Cookie-Attribute und `security.txt`. Letzter Lauf gegen die öffentliche Instanz: alle Fälle wie erwartet.

## Geprüft gegen

OWASP Top 10:2025, OWASP API Security Top 10:2023, OWASP Top 10 for LLM Applications 2025, OWASP ASVS 5.0 (Level 1 und die passenden Level-2-Punkte), OpenSSF Scorecard, SLSA-Grundlagen. 161 Punkte, jeder mit Beleg: [docs/sicherheit-pruefliste.md](docs/sicherheit-pruefliste.md). Was das Audit offen fand und was daraus wurde:

| Fund | Behoben |
|---|---|
| Über den Worker zählen alle Besucher als ein Absender | Worker reicht die echte Adresse mit Secret weiter |
| CSRF und DNS-Rebinding gegen `localhost` | Host-Prüfung und `Sec-Fetch-Site` |
| `HOST=0.0.0.0` ohne Jury-Modus gab dem WLAN Team-Rechte | Jedes Gerät außer dem Mac gilt als „von außen“ |
| Gradium-Token ging an jeden Gast | Verlässt den Mac nicht mehr |
| Eine Wohnung konnte den gemeinsamen Gemini-Deckel leeren | 150 pro Stunde je Wohnung |
| `?k=` blieb in Adresszeile und Verlauf | `history.replaceState` |
| Schlüssel lesbar im Server-Log | Log nur für den Benutzer lesbar (600/700) |
| 403 und 429 unsichtbar | stehen im Log |
| Zen-Beschreibung klang nach mehr Schutz | oben ehrlich beschrieben |
| Worker und Angriffstest nicht im Repo | `oeffentlich/`, `werkzeuge/` |
| Verlauf ohne Obergrenze | begrenzt durch 150 Nachrichten pro Stunde je Wohnung und Körpergrößen; harte Obergrenze siehe Grenzen |
| Ein Gast schickt eine Regel mit zwei Fällen in die Prüfung | einmal je Regel und Buchung |
| Übersetzungen ohne Zahlen-Prüfung | Links und Zahlen wie bei Regeln |
| Kein `maxOutputTokens` | gesetzt |
| Cookies ohne `__Host-` | gesetzt |
| Tavily-Links ohne Schema-Prüfung | nur `http(s)` |
| HEAD erlaubt, aber 405 | HEAD wie GET |
| `security.txt` zeigte ins Leere, kein `SECURITY.md` | Meldeweg an, diese Datei |
| Dependabot aus, kein CodeQL, kein Branch-Schutz | an |

## Bekannte Grenzen, bewusst

- **Die Demo-Wohnung ist öffentlich.** `/` und `/gast` geben jedem den Schlüssel von `lindenhof-loft-31`: Das ist der NFC-Sticker der Demo. Wer ihn hat, kann dort Nachrichten schreiben und Panik drücken, gedeckelt wie oben. Vor der Präsentation setzt das Team den Stand zurück.
- **Ein Schlüssel hängt an der Wohnung, nicht an der Buchung**, und läuft nicht ab. Der Sticker in der Wohnung gibt ohnehin jedem Gast denselben Link. Für den Betrieb: Buchungs-ID in den HMAC nehmen und Ablauf am Check-out. Das bricht gedruckte Links, deshalb nach dem Hackathon.
- **Gesprächsverlauf ohne harte Obergrenze.** Gebremst wird er durch 150 Nachrichten und Fotos pro Stunde je Wohnung; ein Kappen würde die Seiten brechen, die neue Nachrichten an der Länge des Verlaufs erkennen. Für den Betrieb: auf Nachrichten-IDs umstellen, dann kappen.
- **Zähler nur im Speicher.** Ein Neustart setzt Bremsen und Deckel zurück. Für eine Demo auf einem Rechner reicht das.
- **Keine Lizenz-Datei.** Bewusst offen, bis die Rechte nach dem Hackathon geklärt sind.
