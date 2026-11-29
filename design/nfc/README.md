# NFC-Requisiten für die Arbio-Demo

Konzept für Arbio, Big Berlin Hack 2026. Kein offizielles Arbio-Produkt.

Ein NFC-Sticker oder eine Karte liegt in der Wohnung. Antippen öffnet die Gast-Seite `/w/<wohnung>`, ohne App.

- **A Typenschild:** aufgebaut wie das Typenschild an einem Gerät, oben die Wohnungs-ID, dann „Smart Assistant“, ein Haltepunkt über dem Chip, „Need help?“ und unten „Tap me!“.
- **B Klingelschild** (Skizze): schwarzes Klingelschild mit Namensfenster, der Klingelknopf ist der Haltepunkt.
- **HA-Sticker:** 120 × 120 mm, schwarz, „Home Assistant“ und „Tap me“. Das ist der Sticker aus dem Video.

Farben aus Arbios Website: `#121212`, `#f3f3f3`, `#939393`, `#ddf299`.

## Dateien

| Datei | Wofür |
|---|---|
| `druck/A_karte_<id>_50x70mm_2mm-beschnitt.pdf` | Karte 50 × 70 mm je Wohnung, Seite 1 vorne, Seite 2 hinten |
| `druck/A_karte_<id>_vorne.svg` / `_hinten.svg` | dieselben Seiten als SVG |
| `druck/A_sticker_…`, `druck/B_…` | Sticker 120 × 120 mm und Richtung B |
| `druck/HA_sticker_home-assistant_120x120mm_2mm-beschnitt.pdf` | Home-Assistant-Sticker aus dem Video |
| `druck/A4_bogen_selbstdruck.pdf` | zum Selbstdrucken, mit Schnittmarken |
| `vorschau/pruef_*.svg` | Prüfansicht: rot Schnittkante, blau Sicherheitsabstand, grün Chip-Zone |
| `mockups/*.png` | Bilder fürs Video |
| `quelle/` | Bauskript und Mockup-HTML |

Alle Druckdateien: Endformat plus 2 mm Beschnitt, Schrift in Pfade umgewandelt.

## Karte auf die Wohnungs-URL schreiben (iPhone)

1. App **NFC Tools** öffnen, „Schreiben“, „Datensatz hinzufügen“, „URL / URI“, die Adresse der Wohnungsseite eintragen.
2. „Schreiben“ antippen und die Karte an die Oberkante des iPhones halten.
3. Kein Schreibschutz setzen, sonst ist die Karte für immer auf diese Adresse festgelegt.
