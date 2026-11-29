# NFC-Requisiten für die Arbio-Demo

Konzept für Arbio, Big Berlin Hack 2026. Kein offizielles Arbio-Produkt: „arbio“ steht als schlichte Wortmarke in Helvetica Neue da, das echte Logo ist nicht nachgebaut.

Zwei Richtungen:

- **A Typenschild** (ausgearbeitet): aufgebaut wie das Typenschild an einem Gerät. Oben „arbio“ und die Wohnungs-ID, dann „Smart Assistant“, ein Haltepunkt über dem Chip, „Need help?“ und unten im limettengrünen Streifen „Tap me!“. Rückseite englisch mit einer deutschen Zeile.
- **B Klingelschild** (Skizze): schwarzes Klingelschild mit Namensfenster „Smart Assistant“, der Klingelknopf ist der Haltepunkt, darunter „Need help? Tap me!“.

Text nach Kaans Vorgabe vom 27.11.: „Smart Assistant“, „Need help?“, „Tap me!“.

Farben aus dem CSS von arbio.com: `#121212`, `#f3f3f3`, `#939393`, Markenfarbe `#ddf299`.

## Maße und Quellen

| Teil | Maß | Quelle | Sicher? |
|---|---|---|---|
| Kleine Karte | **50 × 70 mm**, PVC 0,86 mm, glänzend, NTAG213 | Rechnungen Kazhirun (QS 20260711) und Xinyetong (2026-Kaan-0801) in `Finanzen Claude/01 Gewerbe/Ausgaben/2026/`, Vault-Notiz „Warenbestellung China“ | Maß ja |
| Karte: Ausrichtung | hochkant angenommen | nirgends festgehalten | **nein** |
| Karte: Chip-Position | mittig angenommen (Haltepunkt bei 25/35 mm) | nirgends festgehalten | **nein** |
| Karte: Eckenradius | im Mockup 3 mm | nirgends festgehalten | **nein** |
| Großer Sticker | **120 × 120 mm**, Acryl 2,5 bis 3 mm, NTAG213 | berlin-review-cards.de (Produkt „Sticker“, `website/public/index.html`), Rechnung Kazhirun | Maß ja |
| Sticker: Chip-Position | mittig angenommen | nirgends festgehalten | **nein** |
| Sticker: Eckenradius | im Mockup 4,5 mm (wie Tisch-Sticker) | Vault „Warenbestellung China“ nennt R4,5 nur für 60 × 60 | **nein** |

Im Geschäfts-Gmail gibt es keine Alibaba-Mails, die Absprachen liefen im Alibaba-Chat. Die Maße stammen deshalb aus den Rechnungen.

Chip finden geht schnell: NFC Tools öffnen, „Lesen“ antippen und die Karte langsam über die Oberkante des iPhones schieben. Wo sie gelesen wird, sitzt der Chip. Sitzt er nicht in der Mitte, in `quelle/bauen.py` die Werte `CHIP_C` bzw. `STICK_C` ändern und neu bauen.

**Achtung, gesperrte Karten:** Auf der Kazhirun-Rechnung steht „The business card requires a programmed link and needs to be locked.“ Die 150 Karten von dort sind also vermutlich auf `kaan.berlin-review-cards.de` festgeschrieben und lassen sich nicht neu beschreiben. Erst mit NFC Tools lesen. Steht dort „Beschreibbar: Nein“ bzw. „Read-only“, eine Karte von Xinyetong nehmen oder einen unbeschriebenen 60 × 60-Tisch-Sticker.

## Dateien

| Datei | Wofür |
|---|---|
| `druck/A_karte_<id>_50x70mm_2mm-beschnitt.pdf` | Druckdatei je Wohnung (ka12-3, ka12-7, we41-2), Seite 1 vorne, Seite 2 hinten |
| `druck/A_karte_<id>_vorne.svg` / `_hinten.svg` | dieselben Seiten als SVG |
| `druck/A_sticker_ka12-3_120x120mm_2mm-beschnitt.pdf` + `.svg` | großer Sticker, Richtung A |
| `druck/B_karte_ka12-3_…pdf`, `B_sticker_ka12-3_…pdf` + SVGs | Richtung B (Rückseite der Karte wie A) |
| `druck/A4_bogen_selbstdruck.pdf` | zum Selbstdrucken: Seite 1 drei Karten vorne und hinten, Seite 2 der Sticker, mit Schnittmarken |
| `vorschau/pruef_*.svg` | Prüfansicht, nicht drucken: rot Schnittkante, blau 3 mm Sicherheitsabstand, grün angenommene Chip-Zone |
| `mockups/karten.png`, `router.png` | 1080 × 1920 fürs Video |
| `mockups/richtungen.png` | A und B nebeneinander zum Entscheiden |
| `quelle/` | Bauskript, Mockup-HTML, Kopie von `properties.json` |

Alle PDFs und SVGs: Endformat plus 2 mm Beschnitt rundum, Schrift in Pfade umgewandelt (keine eingebetteten Schriften, keine Pixelbilder). Die Seitengröße der PDFs rundet Chrome auf 54,02 × 74,08 mm bzw. 123,87 mm, also höchstens 0,1 mm Abweichung. Farben sind RGB; für eine Serie in der Druckerei in CMYK wandeln lassen und einen Probedruck verlangen, das Limettengrün kippt sonst leicht.

Für die Bühne morgen reicht der A4-Bogen: auf mattem Etikettenpapier mit dem Epson bei 100 % drucken (nicht „An Seite anpassen“), an den Schnittmarken ausschneiden und auf vorhandene 50 × 70-Karten kleben. Papier über dem Chip stört das Lesen nicht.

## Karte auf die Wohnungs-URL umschreiben (iPhone)

1. Demo im Hack-WLAN starten: `HOST=0.0.0.0 npm start` im Demo-Ordner.
2. IP des Macs holen: `ipconfig getifaddr en0`. Die URL ist dann `http://<IP>:4180/w/ka12-3` (bzw. `ka12-7`, `we41-2`).
3. App **NFC Tools** (wakdev, kostenlos) öffnen, „Schreiben“, „Datensatz hinzufügen“, „URL / URI“, URL eintragen, OK.
4. „Schreiben“ antippen und die Karte an die Oberkante des iPhones halten, bis es bestätigt.
5. Test: Bildschirm entsperren, Karte an die Oberkante halten, Hinweis antippen, Seite muss aufgehen.

Nicht „Schreibschutz setzen“ wählen, sonst ist die Karte für immer auf diese Adresse festgelegt. Die IP ändert sich mit dem WLAN, also die Karten erst vor Ort beschreiben. NTAG213 fasst 144 Byte, die URL passt locker.

## Neu bauen

```bash
python3 -m venv /tmp/nfc-venv && /tmp/nfc-venv/bin/pip install fonttools uharfbuzz
```

```bash
/tmp/nfc-venv/bin/python design/nfc/quelle/bauen.py
```

Braucht Helvetica Neue und Menlo aus macOS und ein `chrome-headless-shell` (Playwright-Cache, sonst `CHROME=/pfad` setzen). Für eine echte Serie die Schriften durch Arbios eigene ersetzen (laut CSS Haas Grotesk Display und Monument Grotesk Mono), die Lizenz dafür liegt bei Arbio.

## Home-Assistant-Sticker (HA)

`druck/HA_sticker_home-assistant_120x120mm_2mm-beschnitt.pdf`: 120 × 120 mm wie der große BRC-Sticker, schwarz. Oben mittig das echte Arbio-Logo (Pfade aus dem Logo-SVG von arbio.com, `quelle/arbio_logo.svgfrag`), „Home Assistant“ im App-Grün `#c8f25c` in Neue Haas Grotesk Display 55, gesetzt wie `t-display` auf arbio.com (keine Sperrung, Zeilenabstand 1), darunter das Handy-Zeichen und „Tap me“.


Die Schrift ist eine Kaufschrift und liegt nicht im Repo. Zum Neubauen nach `quelle/schrift/haas-disp-55.otf` legen (woff2 von arbio.com `/dist/assets/NHaasGroteskDSPro-55Rg-*.woff2`, mit fontTools + brotli nach OTF umwandeln).
