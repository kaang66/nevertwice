# Drehbuch: 2 Minuten NeverTwice

Aufnahme auf einem Bildschirm, Seite `/buehne`: links Daniels Handy (Lindenhof Studio 11), in der Mitte Sarahs Handy (Lindenhof Balcony 21), rechts das Team. Die beiden Handys öffnen auf der Bühne direkt im Bereich „Assistent“ (`/w/<wohnung>#chat`), die Begrüßung mit Sprachwahl und die „Steuerung“ (Licht, Router) erreicht man oben über die Reiter. Sprechtext rund 250 Wörter, das passt in zwei Minuten, wenn beim Klicken weitergesprochen wird.

## Vor der Aufnahme

1. `npm start` (live, mit allen Keys). In der Team-Ansicht muss oben stehen: Gemini, Gradium, Tavily, „Zählung ClickHouse“.
2. Alle anderen Tabs von `localhost:4180` schließen. Fenster mindestens 1300 px breit, sonst werden die Handys schmal.
3. In der Team-Ansicht ganz unten „Demo zurücksetzen“ (zwei Klicks mit kurzer Pause).
4. Aussehen wählen: Startseite, Zeile „Aussehen“. Danach `/buehne` öffnen.
5. Mikrofon im Browser einmal freigeben (Sarahs Handy, „Sprechen“, wieder beenden, zurücksetzen).
6. Einmal komplett proben. Besonders: Tavily-Treffer in Schritt 3 und die englische Nachricht in Schritt 5.

Notfallplan: Fällt das WLAN aus, dieselbe Aufnahme mit `/buehne?demo=1`. Dann kommen feste Antworten, nichts geht ins Netz, alle Klicks bleiben gleich. Gesprochen wird dann der feste Beispielsatz, und es liest die Stimme des Browsers vor.

## Ablauf

| Zeit | Klicks | Sprechtext | Zeigt |
|---|---|---|---|
| 0:00 bis 0:10 | Bühne steht, noch nichts geklickt. Maus auf Sarahs Handy. | „Bei Arbio weiß das System alles über die Wohnung. Was im Einzelfall zu tun ist, weiß nur ein Mensch. Deshalb wird derselbe Fall immer wieder von Hand gelöst. Bei uns genau einmal.“ | das Problem in einem Satz |
| 0:10 bis 0:28 | Sarahs Handy: „Sprechen“, laut sagen: „Die Dusche ist eiskalt, die Heizkörper auch.“ Dann „Aufnahme beenden“, „Senden“. Die Antwort wird vorgelesen, zwei Sekunden laufen lassen. | „Sarah hält ihr Handy an den Sticker in der Wohnung und spricht einfach. Der Agent kennt den Fall nicht. Er rät nicht, er sagt das und holt die Technik.“ | Gradium: Sprache rein und raus. Ebene 1. |
| 0:28 bis 0:40 | Team: Das neue Ticket ist markiert. Aufklappen. Rechts auf „Was am häufigsten kommt“ zeigen: Die Zeile „Therme“ ist neu, darunter steht die Quelle. | „Im Team liegt das Ticket schon bei der Technik. Rechts steht, wie oft jedes Problem schon kam und wie lange es im Schnitt dauerte. Das zählt ClickHouse.“ | Ebene 3. ClickHouse. |
| 0:40 bis 0:58 | Im Ticket: „Im Handbuch nachsehen“. Treffer mit Quelle erscheinen. Dann „Vorlage einsetzen“, „Gelöst, an den Gast senden“. Der Vorschlag erscheint: „Regel bestätigen“. | „Mara sieht im Handbuch nach, Tavily liefert die Quelle. Sie löst den Fall einmal. Daraus macht das System einen Vorschlag, der nur für dieses Haus gilt. Erst wenn ein Mensch bestätigt, ist es eine Regel.“ | Tavily. Das Lernen. Ebene 2. |
| 0:58 bis 1:15 | Daniels Handy: tippen „The shower is ice cold and the radiators are cold too“, Senden. Antwort kommt sofort, darunter angestrichen „Angewendet: Regel von …“. Dann „Yes, that helped“. Rechts steigt „Ohne Menschen gelöst“. | „Daniel wohnt im selben Haus und schreibt englisch. Gemini liest die Nachricht, die Regel greift, niemand im Team muss etwas tun. Die Zahl rechts steigt, und in ClickHouse steht der zweite Fall.“ | Gemini. Kennzahl. Gelernt und sofort angewendet. |
| 1:15 bis 1:27 | Team, „Gespräche“: Daniels Gespräch aufklappen, „Übernehmen“. Rechts daneben stehen passende Regeln und Antwortvorschläge. „Einsetzen“ anklicken, nicht senden. | „Will ein Mensch selbst antworten, schweigt der Agent und legt die passenden Regeln und fertige Antworten daneben.“ | Ebene 2. |
| 1:27 bis 1:45 | Sarahs Handy: „Notfall“ oben rechts, „Gas“, „Notdienst rufen: Gas“. Alarm-Leiste beim Gast und im Team, die Lampe blinkt. Team: in der Leiste „Übernehmen“. Beim Gast steht „Der Notdienst hat um … übernommen“. | „Bei Gefahr wird nichts gelernt und nichts geraten. Vier feste Regeln, ein Knopf, der Notdienst sieht es sofort, und der Gast sieht, wann jemand übernommen hat.“ | Sicherheit. Würden wir es am Montag benutzen. |
| 1:45 bis 1:55 | Team, „Wohnungen“: bei Daniel „Gast checkt aus“. Zwei neue Tickets erscheinen: Reinigung, und die Freigabe wartet darauf. | „Tickets ändern sich selbst. Der Gast checkt aus, die Reinigung bekommt ihr Ticket, die Freigabe wartet darauf.“ | Ebene 3. |
| 1:55 bis 2:00 | Auf „Playbook“ wechseln, die neue Regel steht oben. Stehen lassen. | „Jeder Fall wird einmal von einem Menschen gelöst. Danach von jeder Wohnung allein.“ | Schlussbild |

Wird es zu lang: zuerst 1:15 bis 1:27 streichen (Ebene 2 ist schon bei „Regel bestätigen“ zu sehen), dann 1:45 bis 1:55.

## Neue Reihenfolge (29.11., Plan, noch nicht eingearbeitet)

Kaan, 29.11.: Das Video zeigt die Team-Seite `/team` in dieser Reihenfolge. Der Ablauf oben wird im Film-Chat darauf umgebaut.

1. **Gasthilfe**: Meldung kommt rein, Ticket, Handbuch, Lösen, Regel-Vorschlag (wie bisher 0:10 bis 1:15).
2. **Grundriss** (Reiter seit 29.11.): Gastnachricht in Lindenhof Studio 11 „Der Rauchmelder schrillt und es raucht in der Küche“ ergibt Notfall Feuer. Im Grundriss ist der Rauchmelder rot umkreist. Antippen, die Karte zeigt was, wo und wer dran ist. „Jemanden rufen“, dann „Ticket öffnen“ und lösen. Der Ring verschwindet. Ersetzt den Gas-Notfall auf der Bühne.
3. **Gedächtnis, kurz als Schluss**: Jemand fragt den Assistenten (Chat-Leiste unten links oder Demo-Knopf). Im Graphen springt er animiert Frage → Wohnung → Gerät → Regel → Fall → Antwort, ein Durchlauf, dann bleibt der Pfad stehen. **Noch nicht gebaut** (Aufgabe 3), erst auf Kaans „los“. Pfad aus den Regeln und Notizen, die der Chat-Endpunkt mitliefert, sonst fester Demo-Pfad je Beispielfrage.

**Slogan** fürs Schlussbild: „Teach me once, never twice.“ oder „Ask me once, never twice.“ (Wahl offen).

**Zahlen werden nicht gezeigt.** Die ClickHouse-Momente („Was am häufigsten kommt“) müssen dann anders in den Film, oder als Einblendung.

## Wertung von Arbio, je ein Moment

| Wertungspunkt | Moment |
|---|---|
| Technical complexity | 0:40 bis 1:15: Aus einer Lösung wird ein Vorschlag mit Geltungsbereich (nur dieses Haus), bestätigt von einem Menschen, sofort angewendet. Dahinter 235 Tests. |
| User experience | 0:10 bis 0:28: Sticker, sprechen, Antwort hören. Kein Login, keine App. |
| Creativity | 0:58 bis 1:15: Die Kennzahl „Ohne Menschen gelöst“ steigt sichtbar, weil gerade etwas gelernt wurde. |
| Would we use it on Monday | 1:27 bis 1:55: Notfall mit festen Regeln, Zuständigkeit klar, Tickets ändern sich selbst. Arbios echte Daten laufen schon (`daten/arbio`). |
| Look and feel | durchgehend: eine Fassung, die aus Arbios Welt kommt (siehe „Aussehen“ auf der Startseite). |

## Partner, je ein Moment

| Partner | Moment | Side Challenge |
|---|---|---|
| Gradium | 0:10 bis 0:28, sprechen und vorlesen in einem Zug | Best use of voice |
| ClickHouse | 0:28 bis 0:40 und 1:15, „Was am häufigsten kommt“: Therme erst 1 Fall, nach Daniel 2 Fälle, darunter die Quelle | Best Build on ClickHouse |
| Tavily | 0:40 bis 0:48, Handbuch-Treffer mit Quelle, „In die Schritte übernehmen“ | Best use of Tavily |
| Gemini | 0:58 bis 1:15, englische Nachricht, Antwort deutsch und englisch | |
| Aikido | kein Klick in der Demo. Im Video als Einblendung über dem Schlussbild: „Repo geprüft mit Aikido“. Geht erst, wenn das öffentliche Repo verbunden ist. | |

## Geprobt und nicht geprobt

Live über den laufenden Server geprüft (28.11., 17 Uhr): Sarahs Meldung ergibt das Ticket bei der Technik. Tavily liefert drei Treffer mit Quelle. Vorlage, Lösen, „Regel bestätigen“ ergibt R-4, nur für Lindenhof Vorderhaus. Daniels englischer Satz trifft die Regel, die Antwort kommt deutsch und englisch, kein zweites Ticket.

Wichtig: Daniels Satz muss beide Merkmale nennen (kalt und kein warmes Wasser). „No hot water in the shower“ allein trifft die Regel nicht und legt ein zweites Ticket an.

ClickHouse: Die Quelle unter der Tabelle springt nach einer Änderung manchmal erst nach bis zu 15 Sekunden von „eigener Stand“ auf ClickHouse, wenn der Dienst geschlafen hat. Vor der Aufnahme einmal eine Meldung schicken und zurücksetzen, dann ist er wach.

Nicht geprobt: der ganze Ablauf am Stück mit Stoppuhr, das echte Mikrofon, die Bühne in den neuen Fassungen. Die Zeiten sind geschätzt.
