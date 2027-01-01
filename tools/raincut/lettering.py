"""Raincut's display lettering, seal, and 5 by 7 bitmap typeface."""
from math import ceil
from random import Random

from PIL import ImageDraw
from wet_pixels import Drawing


# One five-bit row per byte. Lower case shares the same small capitals.
GLYPHS = {
    " ": "00000000000000", "!": "04040404040004", "?": "0e110102040004",
    "&": "0c120c0815120d", "'": "04040800000000", "(": "02040808080402",
    ")": "08040202020408", "+": "0004041f040400", ",": "00000000000408",
    "-": "0000001f000000", ".": "00000000000004", "/": "01010204081010",
    "0": "0e11131519110e", "1": "040c040404040e", "2": "0e11010204081f",
    "3": "1e01010e01011e", "4": "02060a121f0202", "5": "1f10101e01011e",
    "6": "0e10101e11110e", "7": "1f010204080808", "8": "0e11110e11110e",
    "9": "0e11110f01010e", ":": "00040000000400", "<": "00020408040200",
    "=": "00001f001f0000", ">": "00080402040800", "A": "0e11111f111111",
    "B": "1e11111e11111e", "C": "0f10101010100f", "D": "1e11111111111e",
    "E": "1f10101e10101f", "F": "1f10101e101010", "G": "0f10101711110f",
    "H": "1111111f111111", "I": "0e04040404040e", "J": "0702020212120c",
    "K": "11121418141211", "L": "1010101010101f", "M": "111b1515111111",
    "N": "11191915131311", "O": "0e11111111110e", "P": "1e11111e101010",
    "Q": "0e11111115120d", "R": "1e11111e141211", "S": "0f10100e01011e",
    "T": "1f040404040404", "U": "1111111111110e", "V": "111111110a0a04",
    "W": "11111115151b11", "X": "11110a040a1111", "Y": "11110a04040404",
    "Z": "1f01020408101f", "[": "0e08080808080e", "]": "0e02020202020e",
    "_": "0000000000001f", "|": "04040404040404", "%": "19190204081313",
}


def typeface(root, game):
    letters = sorted(set(GLYPHS) | {c.lower() for c in GLYPHS})
    h = ceil(len(letters) / 16) * 9
    doc = Drawing(112, h)
    sheet = doc.layers[0].images[0]
    rows = [
        'info face="Raincut" size=7 bold=0 italic=0 charset="" unicode=1 '
        'stretchH=100 smooth=0 aa=1 padding=0,0,0,0 spacing=1,1',
        f'common lineHeight=8 base=7 scaleW=112 scaleH={h} pages=1 packed=0',
        'page id=0 file="letters.png"',
        f'chars count={len(letters)}',
    ]
    for i, char in enumerate(letters):
        x, y = 1 + i % 16 * 7, 1 + i // 16 * 9
        for dy, row in enumerate(bytes.fromhex(GLYPHS[char.upper()])):
            for dx in range(5):
                if row & (16 >> dx):
                    sheet.putpixel((x + dx, y + dy), (255, 255, 255, 255))
        rows.append(f'char id={ord(char)} x={x} y={y} width=5 height=7 '
                    'xoffset=0 yoffset=0 xadvance=6 page=0 chnl=15')
    doc.save(root / "type")
    sheet.save(game / "letters.png")
    (game / "letters.fnt").write_text("\n".join(rows) + "\n", encoding="ascii")


def wordmark(root, game):
    # Drawn as individual carved silhouettes, sheared along the sword angle.
    rng = Random(458)
    doc = Drawing(176, 45)
    ink = doc.layers[0].images[0]
    pen = ImageDraw.Draw(ink)
    black = "#110e19"
    red = "#fe3526"
    bone = "#fff2ce"
    pale = "#fffbe8"
    strokes = [
        # R
        (18, [(0, 0), (15, 0), (19, 3), (18, 12), (13, 16), (20, 29),
              (12, 27), (7, 16), (6, 16), (5, 25), (-1, 28), (1, 4), (-3, 2)]),
        (18, [(6, 4), (13, 4), (12, 10), (6, 12)], True),
        # A
        (38, [(-2, 27), (5, 4), (5, 2), (14, -1), (19, 27), (12, 25), (11, 20),
              (6, 20), (4, 25)]),
        (38, [(7, 16), (10, 7), (11, 16)], True),
        # I
        (59, [(-1, 1), (7, 0), (5, 25), (-1, 27), (1, 5)]),
        # N
        (68, [(0, 0), (6, 1), (13, 15), (13, 1), (19, -1), (17, 26),
              (12, 25), (5, 11), (4, 25), (-1, 27), (1, 4)]),
        # C
        (91, [(3, 1), (19, -1), (16, 8), (13, 5), (7, 6), (6, 21), (14, 20),
              (18, 16), (16, 25), (3, 27), (0, 23), (0, 5)]),
        # U
        (112, [(0, 1), (7, 0), (6, 20), (11, 20), (14, 1), (20, -1),
               (17, 23), (12, 26), (3, 26), (0, 22)]),
        # T
        (135, [(-2, 0), (20, 0), (16, 6), (11, 5), (10, 25),
               (3, 29), (5, 5), (-3, 7)]),
    ]
    def slant(x, y):
        return x + (23 - y) // 5, y + 8
    for rise, hue in [(3, "#701833"), (1, black), (0, bone)]:
        for x, shape, *hole in strokes:
            path = [(u, v + rise) for u, v in (slant(x + a, b) for a, b in shape)]
            pen.polygon(path, black if hole else hue)
            if rise == 1 and not hole:
                pen.line(path + [path[0]], black, 3)
    for x in range(5, 160):
        for y in range(5, 38):
            if ink.getpixel((x, y))[:3] != (255, 242, 206):
                continue
            if y < 16:
                pen.point((x, y), pale)
            elif y > 28 and rng.random() < 0.62:
                pen.point((x, y), "#ffcca0")
            if rng.random() < 0.016:
                pen.line((x, y, x + rng.randrange(3), y), "#a86559")
    # Edge of a long shallow cut with visible blood on its lower lip.
    pen.polygon([(0, 36), (76, 19), (175, 3), (94, 21), (22, 32)], black)
    pen.polygon([(3, 35), (70, 22), (158, 7), (80, 23)], red)
    pen.line((53, 26, 160, 6), "#fff5d5")
    pen.line((20, 34, 85, 23), "#ed2d23")
    for x, y, length in [(23, 35, 4), (34, 35, 1), (103, 20, 5), (156, 7, 3)]:
        pen.line((x, y, x - length, y + 1), red)
    pen.rectangle((155, 21, 166, 33), "#bb1926")
    pen.rectangle((156, 22, 165, 32), outline="#ff8453")
    # Seal based on the three descending drops on the hilt.
    pen.line((158, 24, 163, 24), bone)
    pen.line((161, 24, 160, 30), bone)
    for x in (158, 163):
        pen.line((x, 26, x, 29), bone)
    doc.save(root / "title")
    ink.save(game / "title.png")


def paint_letters(root, game):
    typeface(root, game)
    wordmark(root, game)
    icon(root, game)


def icon(root, game):
    """A close-up of Reed for window chrome and the export."""
    doc = Drawing(64, 64)
    sheet = doc.layers[0].images[0]
    draw = ImageDraw.Draw(sheet)
    dark = "#080c1a"
    draw.rounded_rectangle((1, 1, 62, 62), radius=13, fill=dark)
    draw.ellipse((9, 6, 55, 52), "#b21f32")
    draw.ellipse((13, 7, 54, 48), "#f24030")
    draw.polygon([(9, 54), (20, 45), (24, 31), (44, 32), (43, 45),
                  (54, 58), (48, 62), (15, 62)], dark)
    draw.polygon([(14, 57), (24, 51), (41, 47), (32, 57), (33, 62), (17, 62)], "#22426a")
    draw.polygon([(22, 38), (11, 34), (11, 39), (2, 36), (4, 45),
                  (15, 42), (35, 51), (47, 43), (46, 39), (33, 44)], "#c91b31")
    draw.line([(3, 37), (11, 40), (15, 38), (34, 45), (46, 40)], "#ff5b34", 2)
    draw.polygon([(25, 30), (47, 30), (42, 34), (41, 39), (35, 36), (30, 39)], "#43659a")
    draw.line([(35, 34), (42, 32)], "#a2ffff", 2)
    draw.polygon([(5, 37), (19, 22), (26, 13), (31, 13), (54, 25), (59, 26)], dark)
    draw.polygon([(7, 34), (25, 14), (31, 14), (54, 24), (58, 25)], "#b69271")
    draw.polygon([(10, 32), (25, 14), (28, 14), (18, 30)], "#f1dba0")
    draw.polygon([(27, 14), (31, 14), (53, 24), (42, 26)], "#fff1c8")
    for x in range(18, 39, 5):
        draw.line((28, 16, x, 31 - (x - 18) // 5), "#785759")
    draw.line([(6, 34), (58, 25)], "#fffdde", 2)
    draw.line([(13, 57), (60, 33)], "#61bccb", 3)
    draw.line([(13, 56), (60, 32)], "#f5ffff")
    doc.save(root / "seal")
    sheet.save(game / "icon.png")
