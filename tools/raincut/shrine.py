"""Raincut's native-pitch scenery. Everything is painted on the Wet Pixels grid."""

from random import Random

from PIL import ImageDraw
from wet_pixels import Drawing

WIDTH, HEIGHT, HORIZON = 320, 180, 112
LAMP = "#ffb552"


def mountain(pen, points, ink, rng):
    for (x, y), (end, high) in zip(points, points[1:]):
        rough = 0
        for u in range(x, end):
            rough = max(-2, min(2, rough + rng.choice((-1, 0, 0, 1))))
            top = round(y + (high - y) * (u - x) / (end - x)) + rough
            pen.line((u, top, u, HORIZON), ink)


def pagoda(pen, x, y, tiers, scale, ink):
    # The eaves curl up at the tips. Leave lit slivers between the floors.
    pen.line((x, y - 10 * scale, x, y), ink, scale)
    for h in (3, 5, 6):
        pen.line((x - scale, y - h * scale, x + scale, y - h * scale), ink)
    for i in range(tiers):
        r = 9 + i
        points = [(0, -4), (r - 3, 1), (r, 0), (r - 2, 2), (5, 3), (4, 7)]
        pen.polygon([(x + sign * a * scale, y + b * scale) for sign in (-1, 1)
                     for a, b in (points if sign < 0 else points[::-1])], ink)
        for dx in (-3, -1, 2):
            pen.line((x + dx * scale, y + 3 * scale, x + dx * scale, y + 4 * scale), "#d17561")
        y += 6 * scale
    pen.rectangle((x - 5 * scale, y, x + 5 * scale, y + 24 * scale), ink)


def sky(root):
    rng = Random(621)
    doc = Drawing(WIDTH, HORIZON)
    pen = ImageDraw.Draw(doc.layers[0].images[0])
    bands = ["#101424", "#151a2e", "#1a2037", "#232943", "#303151", "#3f3c59",
             "#4e455e", "#664e65", "#81586c", "#a36473", "#c37677", "#df8874"]
    for row, ink in enumerate(bands):
        y = 9 * row
        pen.rectangle((0, y, WIDTH, HORIZON), ink)
        for _ in range(10):
            x = rng.randrange(WIDTH)
            pen.rectangle((x, y - rng.randint(1, 3), x + rng.randint(2, 25), y), ink)
    for _ in range(67):
        x, y = rng.randrange(WIDTH), rng.randrange(46)
        pen.point((x, y), rng.choice(("#48506b", "#494462", "#928397")))
    # Layers of vermilion mist around a blood moon, then the light on the clouds.
    for r, ink in [(44, "#723748"), (40, "#9f3b4a"), (37, "#d44444"), (34, "#ff6047")]:
        pen.ellipse((159 - r, 61 - r, 159 + r, 61 + r), ink)
    for y in range(29, 88):
        x = int((34**2 - (y - 61) ** 2) ** .5)
        pen.line((159 - x, y, 159 + x, y), "#ff7652" if y < 47 else "#ff543e" if y < 69 else "#f83e37")
    for x, y, w in [(141, 40, 4), (175, 36, 3), (172, 44, 8), (179, 47, 3), (138, 64, 6)]:
        pen.line((x, y, x + w, y), "#fb6342")
    for x, y, w, ink in [(32, 34, 114, "#302d46"), (73, 47, 60, "#44374d"),
                         (175, 53, 89, "#593849"), (190, 31, 120, "#24273b"),
                         (68, 70, 90, "#823d4e"), (148, 79, 91, "#9e4750")]:
        pen.line((x, y, x + w, y), ink)
        for _ in range(13):
            a = rng.randint(x, x + w - 9)
            h = rng.randint(1, 4)
            pen.rectangle((a, y - h, min(x + w - 4, a + rng.randint(3, 27)), y), ink)
        pen.line((x + w // 3, y + 2, x + w // 3 + 15, y + 2), ink)
    mountain(pen, [(0, 75), (50, 50), (86, 73), (108, 61), (134, 83), (168, 93),
                   (213, 62), (224, 71), (266, 44), (320, 83)], "#54384e", rng)
    pagoda(pen, 224, 59, 5, 1, "#362c43")
    pagoda(pen, 244, 78, 3, 1, "#362c43")
    pagoda(pen, 92, 81, 3, 1, "#40334c")
    mountain(pen, [(0, 62), (55, 74), (83, 91), (123, 80), (154, 104),
                   (193, 87), (225, 85), (251, 88), (295, 64), (320, 70)], "#332b42", rng)
    for _ in range(120):
        x = rng.randrange(WIDTH)
        y = rng.randrange(90, 110)
        pen.line((x, y, x + rng.randint(2, 29), y), rng.choice(("#48344e", "#663950", "#6f3e51")))
    # Distant roofs and pine trees break up the reflection at the horizon.
    for x in range(0, WIDTH, 5):
        h = int(abs(x - 160) / 8) + rng.randrange(4, 13)
        for j in range(4):
            w, y = j + 2, HORIZON - h + j * 3
            pen.polygon([(x, y - 3), (x - w, y + 3), (x + w, y + 3)], "#172035")
        pen.line((x, HORIZON - h, x, HORIZON), "#172035")
    for x in range(-9, 333, 21):
        y = rng.randint(96, 106)
        pen.polygon([(x - 16, y + 6), (x, y), (x + 17, y + 6)], "#101729")
        pen.rectangle((x - 11, y + 5, x + 11, HORIZON), "#101729")
        for u in range(x - 8, x + 9, 3):
            if rng.randrange(4) == 1:
                pen.rectangle((u, y + 7, u + 1, y + 8), "#d5583d")
    # Three small crows and the broken ribbon of a shrine rope.
    for x, y in [(142, 52), (152, 49), (156, 56), (178, 62)]:
        pen.line([(x - 3, y - 1), (x, y + 1), (x + 2, y - 1), (x + 3, y - 1)], "#301e31")
    doc.save(root / "sky")


def gate(root):
    rng = Random(941)
    doc = Drawing(WIDTH, 119, pivot=(160, 119))
    pen = ImageDraw.Draw(doc.layers[0].images[0])
    # Balustrade behind the fighting lane.
    for x in range(0, WIDTH, 16):
        pen.rectangle((x, 108, x + 2, 118), "#10131e")
        pen.line((x + 2, 110, x + 2, 117), "#6a3132")
    for y in (105, 113):
        pen.rectangle((0, y, WIDTH, y + 2), "#110f1e")
        pen.line((0, y, WIDTH, y), "#893736" if y == 105 else "#41232f")
    for x in range(16, WIDTH, 48):
        pen.rectangle((x - 2, 103, x + 2, 118), "#160f1c")
        pen.rectangle((x - 3, 102, x + 3, 103), "#53242c")
        pen.line((x - 2, 101, x + 2, 101), "#b34c37")
    # Torii on either bank, cropped so the fighting lane stays open.
    for sign, origin in [(1, 0), (-1, 319)]:
        def pts(pairs):
            return [(origin + sign * x, y) for x, y in pairs]
        def line(pairs, ink, w=1):
            pen.line(pts(pairs), ink, w)
        def poly(pairs, ink):
            pen.polygon(pts(pairs), ink)
        poly([(45, 37), (55, 37), (59, 119), (45, 119)], "#180f1d")
        line([(52, 45), (56, 111)], "#69232b", 3)
        line([(54, 45), (58, 110)], "#ca4030")
        for y in (63, 66, 94, 97, 100):
            line([(46, y), (56, y)], "#321724", 2)
        poly([(0, 34), (55, 34), (79, 29), (74, 37), (57, 41), (0, 41)], "#0b111f")
        line([(0, 41), (58, 41), (72, 38)], "#94302b", 3)
        line([(0, 31), (51, 32), (79, 28)], "#44435a")
        line([(0, 51), (65, 51)], "#110f20", 5)
        line([(0, 49), (65, 49)], "#86302c")
        line([(64, 49), (64, 52)], "#f2633d")
        line([(0, 52), (18, 59), (36, 58), (51, 52)], "#191621")
        for x, y in [(11, 58), (33, 59), (42, 57)]:
            line([(x, y), (x + 2, y + 3), (x, y + 4), (x + 2, y + 7)], "#bd907f", 2)
        # Hanging lanterns.
        for x, y in [(25, 78), (60, 67)]:
            line([(x, 52), (x, y + 14)], "#131022")
            poly([(x - 6, y - 5), (x - 3, y - 8), (x + 3, y - 8), (x + 6, y - 5),
                  (x + 6, y + 5), (x + 3, y + 8), (x - 3, y + 8), (x - 6, y + 5)], "#9f2129")
            line([(x, y - 7), (x, y + 7)], "#ff512e", 8)
            line([(x + 1, y - 5), (x + 1, y + 5)], LAMP, 4)
            for d in (-8, 8, -3, 3):
                line([(x - 5, y + d), (x + 5, y + d)], "#351322" if abs(d) == 8 else "#df3520", 2 if abs(d) == 8 else 1)
            line([(x - 1, y + 10), (x - 1, y + 16)], "#af2527", 2)
        # Branches and maple leaves hang over the opening.
        for branch in [[(0, 48), (11, 31), (39, 20), (59, 6), (95, 4)],
                       [(0, 76), (12, 42), (10, 0)], [(4, 12), (91, 4), (114, 18)]]:
            line(branch, "#090f1d", 5)
        for _ in range(92):
            x = rng.randrange(117)
            y = int(rng.random()**1.5 * (30 - x / 5))
            ink = rng.choice(("#0b101d", "#090e19", "#241427", "#451327", "#78192b"))
            for _ in range(14):
                a, b = x + rng.randrange(-8, 9), y + rng.randrange(-5, 6)
                line([(a, b), (a + rng.randrange(1, 5), b + rng.randrange(-1, 2))], ink, rng.randrange(1, 4))
        for _ in range(42):
            x = rng.randrange(44)
            line([(x, 118), (x + rng.randrange(-5, 6), 118 - rng.randrange(1, 13))], rng.choice(("#0b1220", "#241833", "#5a2430")))
    doc.save(root / "gate")


def pave(root):
    doc = Drawing(WIDTH, HEIGHT - HORIZON)
    pen = ImageDraw.Draw(doc.layers[0].images[0])
    rng = Random(203)
    for y in range(0, HEIGHT - HORIZON, 7):
        x = -rng.randrange(43)
        while x < WIDTH:
            w = rng.randrange(22, 56)
            pen.rectangle((x, y, x + w - 1, y + 6), "#181c2d")
            pen.rectangle((x + 1, y + 1, x + w - 1, y + 6), rng.choice(("#344059", "#2c354f", "#343954", "#293650")))
            pen.line((x + 2, y + 1, x + w - 3, y + 1), "#545169")
            for _ in range(6):
                a, b = x + rng.randrange(w - 5), y + rng.randrange(1, 7)
                pen.line((a, b, a + rng.randrange(2, 6), b), rng.choice(("#434965", "#24283c", "#384860")))
            x += w
    doc.save(root / "stone")
