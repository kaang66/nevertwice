"""Baut die NFC-Druckdateien fuer die Arbio-Demo (Konzept, Big Berlin Hack 2026).

Alle Masse in mm. Schrift wird mit HarfBuzz gesetzt (Kerning) und mit fontTools in Pfade
umgewandelt, die SVGs enthalten also keinen <text>.
Aufruf: python bauen.py   (braucht fonttools + uharfbuzz, siehe README)
"""
import re
import json, pathlib, subprocess, glob, os
import uharfbuzz as hb
from fontTools.ttLib import TTCollection, TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

HIER = pathlib.Path(__file__).resolve().parent
RAUS = HIER.parent
DRUCK, VORSCHAU = RAUS / "druck", RAUS / "vorschau"
B = 2.0  # Beschnitt

INK, PAPER, GREY, DARK2, LIME, WHITE = "#121212", "#f3f3f3", "#939393", "#2c2c2c", "#ddf299", "#ffffff"
GREY_D = "#5a5a5a"  # Grau auf hellem Grund, sonst zu blass im Druck

HN, MENLO = "/System/Library/Fonts/HelveticaNeue.ttc", "/System/Library/Fonts/Menlo.ttc"
HAAS = str(HIER / "schrift" / "haas-disp-55.otf")  # Arbio-Schrift von arbio.com, nicht im Repo (Lizenz), siehe README
FACES = {"haas": (HAAS, None), "reg": (HN, 0), "bold": (HN, 1), "med": (HN, 10), "light": (HN, 7), "mono": (MENLO, 0)}
_cache = {}


def face(name):
    if name not in _cache:
        path, idx = FACES[name]
        tt = TTFont(path) if idx is None else TTCollection(path).fonts[idx]
        blob = hb.Blob.from_file_path(path)
        hbface = hb.Face(blob, idx or 0)
        _cache[name] = (tt, hb.Font(hbface), tt["head"].unitsPerEm)
    return _cache[name]


def shape(s, fname):
    tt, font, upm = face(fname)
    buf = hb.Buffer()
    buf.add_str(s)
    buf.guess_segment_properties()
    hb.shape(font, buf, {"kern": True, "liga": False})
    return tt, upm, buf.glyph_infos, buf.glyph_positions


def measure(s, fname, size):
    _, upm, _, pos = shape(s, fname)
    return sum(p.x_advance for p in pos) * size / upm


def text(s, x, y, size, fname="reg", fill=INK, anchor="start", hoch=1.0, track=0.0):
    """Eine Zeile als Pfad. y = Grundlinie. hoch = senkrecht strecken, track = Sperrung in em."""
    tt, upm, infos, pos = shape(s, fname)
    k = size / upm
    t = track * upm
    w = (sum(p.x_advance for p in pos) + t * (len(pos) - 1)) * k
    if anchor == "end":
        x -= w
    elif anchor == "middle":
        x -= w / 2
    order, gs = tt.getGlyphOrder(), tt.getGlyphSet()
    pen = SVGPathPen(gs, ntos=lambda v: f"{v:.3f}".rstrip("0").rstrip("."))
    cx = 0
    for info, p in zip(infos, pos):
        gname = order[info.codepoint]
        gs[gname].draw(TransformPen(pen, (k, 0, 0, -k * hoch, x + (cx + p.x_offset) * k, y - p.y_offset * k)))
        cx += p.x_advance + t
    d = pen.getCommands()
    return f'<path fill="{fill}" d="{d}"/>' if d else ""


def wrap(s, fname, size, width):
    lines, cur = [], ""
    for word in s.split():
        test = f"{cur} {word}".strip()
        if cur and measure(test, fname, size) > width:
            lines.append(cur)
            cur = word
        else:
            cur = test
    return lines + [cur] if cur else lines


def para(s, x, y, size, width, lead, fname="reg", fill=INK):
    """Absatz, gibt (svg, y nach der letzten Zeile) zurueck."""
    out = []
    for i, line in enumerate(wrap(s, fname, size, width)):
        out.append(text(line, x, y + i * lead, size, fname, fill))
    return "".join(out), y + (len(out) - 1) * lead


def rect(x, y, w, h, fill, rx=0):
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{fill}"/>'


def line(x1, y1, x2, y2, stroke=INK, sw=0.25):
    return f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{stroke}" stroke-width="{sw}"/>'


def circle(cx, cy, r, fill="none", stroke=None, sw=0.3):
    s = f' stroke="{stroke}" stroke-width="{sw}"' if stroke else ""
    return f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="{fill}"{s}/>'


def ablesepunkt(cx, cy, r, col=INK, sw=0.3):
    """Haltepunkt ueber dem Chip: Kreis mit vier Passermarken-Strichen. Innen bleibt frei."""
    t = r * 0.28
    return (circle(cx, cy, r, stroke=col, sw=sw)
            + line(cx, cy - r - t, cx, cy - r + t * 0.45, col, sw)
            + line(cx, cy + r - t * 0.45, cx, cy + r + t, col, sw)
            + line(cx - r - t, cy, cx - r + t * 0.45, cy, col, sw)
            + line(cx + r - t * 0.45, cy, cx + r + t, cy, col, sw))


def svg(w, h, body, bg):
    """Dokument = Endformat + Beschnitt rundum. body in Endformat-Koordinaten."""
    W, H = w + 2 * B, h + 2 * B
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}mm" height="{H}mm" viewBox="0 0 {W} {H}">'
            f'<title>Konzept fuer Arbio, Big Berlin Hack 2026. Endformat {w:g} x {h:g} mm, {B:g} mm Beschnitt</title>'
            f'{rect(0, 0, W, H, bg)}<g transform="translate({B} {B})">{body}</g></svg>')


# ---------------------------------------------------------------- Inhalte

TYPEN = {"dishwasher": "Spuelmaschine", "washing_machine": "Waschmaschine", "boiler": "Therme", "tv": "Fernseher", "router": "Router"}


def wohnungen():
    # Kopie aus claude/arbio-demo-9f0813:daten/arbio-mock/properties.json (nur gelesen)
    return json.loads((HIER / "properties.json").read_text())


def nummer(p):
    return p["title"].split("Wohnung")[-1].strip()


# ---------------------------------------------------------------- Richtung A: Typenschild

CW, CH = 50.0, 70.0  # Karte hochkant, PVC 0,86 mm
CHIP_C = (CW / 2, CH / 2)  # Annahme: Inlay mittig, siehe README


def karte_a_vorne(p):
    pid = p["property_id"]
    m = 4.0
    o = [text("arbio", m, 8.6, 5.4, "bold"),
         text(pid, CW - m, 8.2, 2.2, "med", INK, "end"),
         line(m, 11, CW - m, 11, INK, 0.3),
         text("Smart Assistant", m - 0.2, 18.2, 5.0, "bold")]
    cx, cy = CHIP_C
    o.append(ablesepunkt(cx, cy, 9.0))
    o.append(text("Need help?", m, 51.2, 4.2, "reg"))
    o.append(text(p["building"] + ", Wohnung " + nummer(p), m, 55.4, 2.0, "reg", GREY_D))
    o.append(rect(-B, 58.2, CW + 2 * B, CH - 58.2 + B, LIME))
    o.append(text("Tap me!", m - 0.2, 65.0, 5.0, "bold"))
    return svg(CW, CH, "".join(o), PAPER)


def karte_a_hinten(p):
    pid = p["property_id"]
    m = 4.0
    o = [text("arbio", m, 8.0, 4.0, "bold", WHITE),
         text(pid, CW - m, 8.0, 2.4, "mono", LIME, "end")]
    en = (f"This card belongs to flat {pid}. Hold your phone to the front. "
          "A page opens that knows this flat: Wi-Fi, appliances, house rules. "
          "Something not working? Tell it there.")
    s, y = para(en, m, 15.5, 2.3, CW - 2 * m, 3.15, "reg", WHITE)
    o.append(s)
    de = "Hilfe nötig? Handy an die Vorderseite halten. Die Seite kennt diese Wohnung."
    s, y = para(de, m, y + 5.0, 2.0, CW - 2 * m, 2.8, "reg", GREY)
    o.append(s)
    o.append(text("Please leave this card in the flat.", m, 61.0, 2.3, "med", WHITE))
    o.append(text("Konzept für Arbio, Big Berlin Hack 2026", m, 66.0, 1.6, "reg", GREY))
    return svg(CW, CH, "".join(o), INK)



SW = SH = 120.0  # Acryl 2,5-3 mm, NTAG213
STICK_C = (SW / 2, SH / 2)


BLACK, APP_LIME = "#0e0e0d", "#c8f25c"  # Hintergrund und Gruen aus der Arbio-App


def bogen_d(cx, cy, r, a0, a1):
    """Kreisbogen als Pfad-Daten, Winkel in Grad, 0 = rechts, positiv = im Uhrzeigersinn."""
    import math
    x0, y0 = cx + r * math.cos(math.radians(a0)), cy + r * math.sin(math.radians(a0))
    x1, y1 = cx + r * math.cos(math.radians(a1)), cy + r * math.sin(math.radians(a1))
    return f"M{x0:.3f} {y0:.3f}A{r} {r} 0 {int(abs(a1 - a0) > 180)} 1 {x1:.3f} {y1:.3f}"


def strich(d, sw=1.1, col=WHITE):
    return f'<path d="{d}" fill="none" stroke="{col}" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/>'


def tap_zeichen(art, cx, cy):
    """Eigene Tap-Zeichen, Linienstaerke wie die Icons in der Arbio-App. ~26 mm hoch."""
    if art == "handy":  # Handy, links davon drei Wellen
        px = cx + 7
        o = [f'<rect x="{px - 6.5}" y="{cy - 12}" width="13" height="24" rx="2.6" fill="none" stroke="{WHITE}" stroke-width="1.1"/>',
             strich(f"M{px - 1.8} {cy - 9.3}H{px + 1.8}")]
        o += [strich(bogen_d(px - 9.5, cy, r, 145, 215)) for r in (3.5, 7.5, 11.5)]
        return "".join(o)
    if art == "haus":  # Haus, darin Wellen nach oben aus einem Punkt
        o = [strich(f"M{cx - 13} {cy - 1}L{cx} {cy - 13}L{cx + 13} {cy - 1}"),
             strich(f"M{cx - 10} {cy - 3.6}V{cy + 12}H{cx + 10}V{cy - 3.6}"),
             circle(cx, cy + 7, 1.2, WHITE)]
        o += [strich(bogen_d(cx, cy + 7, r, 225, 315)) for r in (4.0, 7.5)]
        return "".join(o)
    # "wellen": Punkt und drei Wellen nach rechts, wie ein Funkzeichen
    x0 = cx - 8
    o = [circle(x0, cy, 1.6, WHITE)]
    o += [strich(bogen_d(x0, cy, r, -48, 48), 1.4) for r in (6.0, 11.0, 16.0)]
    return "".join(o)


def sticker_ha(zeichen="handy"):
    """Home Assistant, 120 x 120 wie der grosse BRC-Sticker, aufgebaut wie das schwarze
    BRC-Bewertungs-Design: oben gross das Wort, darunter die NFC-Hand, unten die Marke."""
    cx = SW / 2
    fs = 26.6  # "Assistant" ~104 mm breit; Satz 1:1 wie t-display auf arbio.com: ohne Sperrung, Zeilenabstand 1
    logo, lw = (HIER / "arbio_logo.svgfrag").read_text(), 22.0
    o = [f'<g transform="translate({cx - lw / 2} 8) scale({lw / 693:.5f})">{logo}</g>',  # echtes Logo oben mittig
         text("Home", cx, 43.0, fs, "haas", APP_LIME, "middle"),
         text("Assistant", cx, 43.0 + fs, fs, "haas", APP_LIME, "middle"),
         tap_zeichen(zeichen, cx, 90.5),
         text("Tap me", cx, 112.0, 6.2, "haas", WHITE, "middle")]
    return svg(SW, SH, "".join(o), BLACK)


def sticker_a(p):
    pid = p["property_id"]
    m = 8.0
    o = [text("arbio", m, 15.0, 9.0, "bold"),
         text("Smart Assistant", SW - m, 14.2, 3.6, "med", INK, "end"),
         line(m, 19.5, SW - m, 19.5, INK, 0.45),
         text("Need help?", m, 33.0, 10.0, "reg"),
         text("Tap me!", m, 44.0, 10.0, "bold")]
    cx, cy = STICK_C
    r = 13.5
    o.append(ablesepunkt(cx, cy, r, INK, 0.45))
    col_w = cx - r - 6 - m
    s, _ = para("Wi-Fi, heating, dishwasher: this flat knows its appliances and tells you what to do.",
                m, 56.0, 2.9, col_w, 4.0, "reg", INK)
    o.append(s)
    x2 = cx + r + 6
    s, _ = para("Hilfe nötig? Handy hier anhalten. Die Wohnung kennt ihre Geräte.",
                x2, 56.0, 2.9, SW - m - x2, 4.0, "reg", GREY_D)
    o.append(s)
    o.append(text("Can't be fixed here? Someone comes by.", m, 88.0, 3.2, "med"))
    o.append(rect(-B, 96.0, SW + 2 * B, SH - 96.0 + B, LIME))
    o.append(text(p["building"] + ", Wohnung " + nummer(p) + "  ·  " + pid, m, 104.2, 3.6, "bold"))
    o.append(text("Works without an app, iPhone and Android.", m, 109.6, 2.7, "reg"))
    o.append(text("Konzept für Arbio, Big Berlin Hack 2026", m, 114.6, 2.3, "reg", GREY_D))
    o.append(text("NFC  NTAG213", SW - m, 114.6, 2.3, "mono", INK, "end"))
    return svg(SW, SH, "".join(o), PAPER)


# ---------------------------------------------------------------- Richtung B: Klingelschild

def karte_b_vorne(p):
    m = 5.0
    o = [rect(m, 7, CW - 2 * m, 16, DARK2, 0.8),
         rect(m + 1.1, 8.1, CW - 2 * m - 2.2, 13.8, PAPER, 0.3),
         text(nummer(p), m + 3.0, 19.6, 10.0, "bold"),
         text("Smart Assistant", m + 11.0, 14.2, 2.4, "med"),
         text(f'{p["building"]} · {p["property_id"]}', m + 11.0, 17.8, 1.8, "reg", GREY_D)]
    cx, cy = CHIP_C
    o.append(circle(cx, cy, 10.5, DARK2))
    o.append(circle(cx, cy, 7.8, LIME))
    o.append(text("Need help?", m, 54.6, 3.4, "reg", WHITE))
    o.append(text("Tap me!", m, 59.4, 3.4, "bold", LIME))
    o.append(text("arbio", m, 67.0, 3.6, "bold", WHITE))
    o.append(text("Konzept · Big Berlin Hack", CW - m, 66.8, 1.6, "reg", GREY, "end"))
    return svg(CW, CH, "".join(o), INK)


def sticker_b(p):
    m = 10.0
    o = [rect(m, 10, SW - 2 * m, 28, DARK2, 1.6),
         rect(m + 2, 12, SW - 2 * m - 4, 24, PAPER, 0.6),
         text(nummer(p), m + 6, 31.2, 17.0, "bold"),
         text("Smart Assistant", m + 22, 22.5, 4.4, "med"),
         text(f'{p["building"]} · {p["property_id"]}', m + 22, 29.0, 3.4, "reg", GREY_D)]
    cx, cy = STICK_C
    o.append(circle(cx, cy, 17.0, DARK2))
    o.append(circle(cx, cy, 12.5, LIME))
    o.append(text("Need help?", m, 91.0, 6.0, "reg", WHITE))
    o.append(text("Tap me!", m + measure("Need help? ", "reg", 6.0), 91.0, 6.0, "bold", LIME))
    o.append(text("Hilfe nötig? Handy an den Knopf halten.", m, 98.0, 3.0, "reg", GREY))
    o.append(text("arbio", m, 111.0, 6.0, "bold", WHITE))
    o.append(text("Konzept für Arbio, Big Berlin Hack 2026", SW - m, 110.6, 2.4, "reg", GREY, "end"))
    return svg(SW, SH, "".join(o), INK)


# ---------------------------------------------------------------- Pruefansicht + A4-Bogen

def pruef(svg_src, w, h, chip, r_chip):
    """Legt Schnittkante (rot), Sicherheitsabstand 3 mm (blau) und Chip-Zone (gruen) ueber den Entwurf."""
    over = (f'<g transform="translate({B} {B})" fill="none" stroke-width="0.2">'
            f'<rect x="0" y="0" width="{w}" height="{h}" stroke="#e00000"/>'
            f'<rect x="3" y="3" width="{w-6}" height="{h-6}" stroke="#0060ff" stroke-dasharray="1 0.6"/>'
            f'<circle cx="{chip[0]}" cy="{chip[1]}" r="{r_chip}" stroke="#00a040" stroke-dasharray="0.8 0.5"/></g>')
    return svg_src.replace("</svg>", over + "</svg>")


def bogen(teile):
    """A4 quer zum Selbstdrucken: Teile in Endformat+Beschnitt, mit Schnittmarken."""
    W, H = 297.0, 210.0
    o = [rect(0, 0, W, H, WHITE)]
    for name, src, x, y, w, h in teile:
        inner = src.split(">", 1)[1].rsplit("</svg>", 1)[0]
        inner = inner.split("</title>", 1)[1]
        o.append(f'<svg x="{x - B}" y="{y - B}" width="{w + 2*B}" height="{h + 2*B}" viewBox="0 0 {w + 2*B} {h + 2*B}">{inner}</svg>')
        for cx in (x, x + w):
            for cy in (y, y + h):
                dx = -1 if cx == x else 1
                dy = -1 if cy == y else 1
                o.append(line(cx + dx * (B + 1), cy, cx + dx * (B + 5), cy, INK, 0.15))
                o.append(line(cx, cy + dy * (B + 1), cx, cy + dy * (B + 5), INK, 0.15))
        o.append(text(name, x, y + h + B + 4.5, 2.2, "reg", GREY_D))
    o.append(text("Bei 100 % drucken (nicht 'An Seite anpassen'). Konzept für Arbio, Big Berlin Hack 2026.",
                  10, H - 8, 2.6, "reg", GREY_D))
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}mm" height="{H}mm" viewBox="0 0 {W} {H}">'
            + "".join(o) + "</svg>")


# ---------------------------------------------------------------- PDF ueber Headless-Chrome

def chrome():
    if os.environ.get("CHROME"):
        return os.environ["CHROME"]
    hits = sorted(glob.glob(os.path.expanduser(
        "~/Library/Caches/ms-playwright/chromium_headless_shell-*/chrome-*/chrome-headless-shell")))
    if not hits:
        raise SystemExit("Kein chrome-headless-shell gefunden, CHROME=/pfad/zum/chrome setzen")
    return hits[-1]


def pdf(svg_files, out, w_mm, h_mm):
    """Eine Seite pro SVG, Seitengroesse = Datei inkl. Beschnitt. Vektor bleibt Vektor."""
    imgs = "".join(f'<img src="{f.resolve().as_uri()}">' for f in svg_files)
    html = (f"<!doctype html><style>@page{{size:{w_mm}mm {h_mm}mm;margin:0}}html,body{{margin:0}}"
            f"img{{display:block;width:{w_mm}mm;height:{h_mm}mm;break-after:page}}</style>{imgs}")
    tmp = out.with_suffix(".tmp.html")
    tmp.write_text(html)
    subprocess.run([chrome(), "--headless", "--no-pdf-header-footer", "--allow-file-access-from-files",
                    f"--print-to-pdf={out}", tmp.as_uri()], check=True, capture_output=True)
    tmp.unlink()


def mockups():
    """HTML-Mockups (quelle/mockup-*.html) als 1080x1920-PNG nach mockups/."""
    ziel = RAUS / "mockups"
    ziel.mkdir(exist_ok=True)
    for html in sorted(HIER.glob("mockup-*.html")):
        png = ziel / (html.stem.replace("mockup-", "") + ".png")
        subprocess.run([chrome(), "--headless", "--hide-scrollbars", "--allow-file-access-from-files",
                        "--window-size=1080,1920", f"--screenshot={png}", html.as_uri()],
                       check=True, capture_output=True)


def main():
    DRUCK.mkdir(exist_ok=True)
    VORSCHAU.mkdir(exist_ok=True)
    ps = wohnungen()
    cw, ch, sw, sh = CW + 2 * B, CH + 2 * B, SW + 2 * B, SH + 2 * B
    teile = []

    def schreib(name, src):
        f = DRUCK / f"{name}.svg"
        f.write_text(src)
        return f

    for p in ps:
        pid = p["property_id"].lower()
        if not re.fullmatch(r"[a-z0-9-]+", pid): raise ValueError(f"komische property_id: {pid!r}")  # kein Pfad aus den Daten
        v = schreib(f"A_karte_{pid}_vorne", karte_a_vorne(p))
        h = schreib(f"A_karte_{pid}_hinten", karte_a_hinten(p))
        pdf([v, h], DRUCK / f"A_karte_{pid}_50x70mm_2mm-beschnitt.pdf", cw, ch)
        teile += [(f"{p['property_id']} vorne", v.read_text()), (f"{p['property_id']} hinten", h.read_text())]
    s = schreib("A_sticker_ka12-3", sticker_a(ps[0]))
    pdf([s], DRUCK / "A_sticker_ka12-3_120x120mm_2mm-beschnitt.pdf", sw, sh)
    bv = schreib("B_karte_ka12-3_vorne", karte_b_vorne(ps[0]))
    bh = DRUCK / "B_karte_ka12-3_hinten.svg"
    bh.write_text(karte_a_hinten(ps[0]))  # Rueckseite in B wie in A
    pdf([bv, bh], DRUCK / "B_karte_ka12-3_50x70mm_2mm-beschnitt.pdf", cw, ch)
    bs = schreib("B_sticker_ka12-3", sticker_b(ps[0]))
    pdf([bs], DRUCK / "B_sticker_ka12-3_120x120mm_2mm-beschnitt.pdf", sw, sh)

    ha = schreib("HA_sticker_home-assistant", sticker_ha())
    pdf([ha], DRUCK / "HA_sticker_home-assistant_120x120mm_2mm-beschnitt.pdf", sw, sh)

    # Pruefansichten (nicht zum Druck)
    (VORSCHAU / "pruef_A_karte_ka12-3_vorne.svg").write_text(pruef(karte_a_vorne(ps[0]), CW, CH, CHIP_C, 12.5))
    (VORSCHAU / "pruef_A_sticker_ka12-3.svg").write_text(pruef(sticker_a(ps[0]), SW, SH, STICK_C, 12.5))

    # A4-Bogen quer: Seite 1 drei Karten (oben vorne, unten hinten), Seite 2 der Sticker
    lay = [(name, src, 20 + (i // 2) * 66, 16 + (i % 2) * 90, CW, CH) for i, (name, src) in enumerate(teile)]
    b1, b2 = DRUCK / "A4_bogen_selbstdruck_1.svg", DRUCK / "A4_bogen_selbstdruck_2.svg"
    b1.write_text(bogen(lay))
    b2.write_text(bogen([("Sticker KA12-3", s.read_text(), 20, 20, SW, SH)]))
    pdf([b1, b2], DRUCK / "A4_bogen_selbstdruck.pdf", 297, 210)
    mockups()
    print("fertig:", len(list(DRUCK.glob("*"))), "Dateien in", DRUCK)


if __name__ == "__main__":
    main()
