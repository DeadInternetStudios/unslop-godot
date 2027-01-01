"""Raincut combat cels. Pose coordinates are relative to the foot, positive Y up.

Draw into empty Wet Pixels cels. No reference sheet or underpainting is needed.
Each strike has one contact. Match the first active cel to combat.gd.
"""
from math import cos, radians, sin
from PIL import ImageDraw
from wet_pixels import Drawing, Exposure

INK = "#080d19"
DARK = "#101626"
STEEL = "#3e647f"
RIM = "#83ccdd"
BONE = "#fff3cd"
GOLD = "#ffb54d"
RED = "#f33234"
RUBY = "#8b1832"
FLAME = "#ff6948"
ICE = "#a3f9ff"
WHITE = "#f7ffff"

# Hip X, hip Y, collar X, collar Y, trailing foot, leading foot, hilt, blade angle.
REST = (0, 13, 1, 25, (-7, 0), (7, 0), (8, 15), 21)
# Reed draws from the hip, cuts upward and settles into a high guard.
SWING = [
    (-3, 11, -1, 23, (-10, 0), (7, 0), (-4, 12), 191),
    (3, 10, 10, 20, (-12, 0), (11, 0), (19, 16), 5),
    (5, 11, 10, 22, (-10, 0), (12, 0), (16, 25), 39),
    (3, 12, 6, 24, (-8, 0), (11, 0), (7, 32), 83),
    (2, 13, 3, 25, (-8, 0), (10, 0), (6, 31), 89),
    (1, 13, 2, 26, (-8, 0), (10, 0), (8, 27), 82),
    (1, 12, 2, 25, (-8, 0), (10, 0), (10, 21), 70),
    (0, 12, 1, 24, (-8, 0), (9, 0), (9, 17), 48),
    (0, 12, 2, 24, (-8, 0), (8, 0), (7, 14), 10),
]
POSES = {
    "idle": ([REST] * 12, 100),
    "cut": (SWING, 65),
    "run": ([(0, 11 + bob, 6, 22 + bob, far, near, (2, 13 + bob), 192)
             for far, near, bob in [
                 ((-10, 0), (6, 4), 0), ((-13, 4), (11, 3), 2),
                 ((-8, 7), (6, 0), 0), ((0, 6), (-2, 0), -1),
                 ((6, 4), (-10, 0), 0), ((11, 3), (-13, 4), 2),
                 ((6, 0), (-8, 7), 0), ((-2, 0), (0, 6), -1)]], 90),
    "guard": ([(0, 11, 0, 23, (-9, 0), (9, 0), (11, 17), 78),
               (-2, 10, -1, 21, (-9, 0), (9, 0), (8, 15), 69)], 85),
    "ready": ([(-3, 11, -5, 24, (-10, 0), (9, 0), (0, 28), 117),
               (-4, 10, -5, 22, (-10, 0), (9, 0), (-2, 29), 131)], 120),
    "dash": ([(2, 8, 10, 15, (-13, 0), (9, 0), (9, 10), 195),
              (3, 9, 10, 17, (-10, 0), (12, 0), (8, 10), 185)], 80),
    "hurt": ([(-2, 10, -8, 22, (-8, 0), (9, 0), (3, 15), -21),
              (-3, 9, -6, 20, (-9, 0), (8, 0), (3, 13), -29)], 95),
    "fall": ([(-1, 10, -6, 20, (-9, 0), (10, 0), (4, 13), -22),
              (0, 5, 2, 17, (-8, 0), (7, 0), (8, 8), -18),
              (0, 3, 7, 10, (-11, 0), (4, 0), (13, 3), -4),
              (-3, 2, 9, 4, (-15, 0), (-6, 0), (12, 2), 0)], 95),
}

# A rival commits to one blade path per tell. A sweep cuts across the ankles.
SWEEP = [
    (-3, 10, -5, 21, (-9, 0), (10, 0), (-6, 14), 166),
    (3, 7, 12, 14, (-12, 0), (11, 0), (19, 7), -6),
    (5, 8, 11, 17, (-10, 0), (12, 0), (17, 7), 12),
    (2, 9, 7, 19, (-9, 0), (11, 0), (14, 11), 29),
    (1, 11, 3, 22, (-8, 0), (10, 0), (11, 14), 36),
    REST,
]
OVERHAND = [
    (-3, 11, -3, 23, (-10, 0), (7, 0), (2, 30), 112),
    (3, 10, 10, 20, (-12, 0), (11, 0), (19, 17), 3),
    (5, 8, 12, 17, (-12, 0), (13, 0), (17, 11), -18),
    (4, 9, 11, 17, (-12, 0), (13, 0), (14, 9), -19),
    (3, 10, 8, 19, (-10, 0), (11, 0), (13, 10), -12),
    SWING[8], REST,
]
ENEMY = {
    "cut": (OVERHAND, 65),
    "sweep": (SWEEP, 65),
    "low": ([(-3, 8, -5, 19, (-10, 0), (10, 0), (-3, 14), 183),
             (-4, 7, -6, 18, (-11, 0), (10, 0), (-6, 12), 187)], 120),
}


class Cel:
    def __init__(self, image):
        self.pen = ImageDraw.Draw(image)

    @staticmethod
    def point(p):
        return 48 + round(p[0]), 59 - round(p[1])

    def line(self, ink, *points, w=1):
        self.pen.line([self.point(p) for p in points], ink, w, joint="curve")

    def poly(self, ink, *points):
        self.pen.polygon([self.point(p) for p in points], ink)

    def dot(self, ink, x, y):
        self.pen.point(self.point((x, y)), ink)

    def mask(self, x, y, foe):
        def patch(ink, *points):
            self.poly(ink, *((x + a, y + b) for a, b in points))
        if foe == "ash":
            # A knot of hair over the ash guard's half mask.
            patch(INK, (-7, 0), (-8, 8), (-3, 12), (4, 11), (7, 6), (4, -2))
            patch(DARK, (-4, 10), (-11, 16), (-15, 13), (-17, 7), (-14, 9), (-13, 5), (-9, 12))
            patch(STEEL, (-7, 6), (-3, 11), (4, 10), (-2, 9))
            patch(RED, (-8, 7), (5, 8), (6, 6), (-7, 5))
            patch("#a7aaa6", (-1, 2), (6, 3), (4, -2), (1, -1))
            self.line(GOLD, (x + 1, y + 4), (x + 4, y + 4))
            self.line(RED, (x - 5, y + 11), (x - 8, y + 13))
        elif foe == "ghost":
            # A long white mane and a steel fox mask with slit eyes.
            patch(INK, (-8, -4), (-6, 10), (6, 9), (8, 2), (5, -2))
            patch("#b6cadd", (-14, -4), (-8, 10), (-4, 13), (3, 11), (-5, 3), (-7, -6), (-9, 0))
            patch(WHITE, (-12, 4), (-6, 13), (2, 12), (-3, 10))
            patch(BONE, (-4, 14), (2, 8), (7, 12), (6, 6), (9, 2), (4, -1), (-2, 2))
            patch(RED, (-3, 11), (1, 8), (-2, 8))
            patch(INK, (-1, 6), (5, 4), (2, 4))
            self.line(RED, (x + 2, y + 2), (x + 4, y + 1))
        elif foe:
            # Broken stag horns above a vermilion lacquer mask.
            patch(INK, (-6, 0), (-8, 8), (-4, 12), (3, 11), (7, 7), (6, 0), (3, -3))
            patch(RUBY, (-7, 5), (-5, 10), (1, 11), (5, 8), (-1, 8), (-3, 4))
            patch(RED, (-3, 6), (7, 8), (5, 2), (3, -1), (-1, 0))
            patch(INK, (-3, 6), (4, 4), (7, 6), (4, 2), (-2, 3))
            patch(BONE, (-1, 5), (3, 4), (1, 4))
            patch(GOLD, (-3, 7), (-6, 9), (-10, 17), (-9, 10), (-5, 6))
            patch(BONE, (-10, 17), (-9, 13), (-7, 11))
            patch(GOLD, (3, 8), (8, 16), (7, 10), (5, 7))
            patch(FLAME, (-1, 8), (5, 9), (7, 8), (4, 7))
            patch(BONE, (1, 2), (1, -1), (2, 1))
            self.dot(BONE, x + 5, y + 1)
        else:
            # Reed hat. A low brim hides all but the mask and one eye.
            patch(INK, (-7, -1), (-7, 6), (3, 9), (6, 4), (4, -2))
            patch("#234258", (-6, 1), (-5, 6), (-2, 4), (-4, 0))
            patch("#bcddda", (0, 2), (6, 3), (4, -1), (2, -1))
            self.line(ICE, (x + 1, y + 4), (x + 4, y + 4))
            patch(INK, (-14, 5), (-2, 14), (2, 14), (14, 5), (13, 4), (-11, 3))
            patch("#a96d46", (-12, 5), (-2, 13), (2, 13), (13, 5))
            patch("#e6bc76", (-8, 6), (-2, 13), (2, 13), (12, 6))
            patch(BONE, (-2, 12), (1, 13), (10, 7), (5, 8))
            for a in (-8, -4, 0, 5):
                self.line("#c58c56", (x + a // 2, y + 9), (x + a, y + 6))
            self.line(BONE, (x - 11, y + 5), (x + 13, y + 5))
            self.line(INK, (x - 2, y + 13), (x + 1, y + 13))
            self.line(RED, (x - 10, y + 4), (x - 10, y), (x - 11, y - 2))

    def paint(self, pose, clip, i, foe):
        hx, hy, x, y, back, front, grip, angle = pose
        accent, edge, cloth, trim = (RED, FLAME, "#55152a", "#b62434") if foe else (ICE, RIM, "#152b42", STEEL)
        if clip == "idle":
            bob = (0, 0, 0, 1, 1, 1, 1, 0, 0, 0, -1, -1)[i]
            y += bob
            grip = (grip[0], grip[1] + bob)
        # Loose trousers over shin guards, with separate boots at contact.
        for j, (a, b) in enumerate((back, front)):
            knee = ((hx + a) // 2 + (3 if j else -1), max(b + 1, (hy + b) // 2))
            self.line(INK, (hx, hy), knee, (a, b + 1), w=5)
            self.line(INK, (a - 2, b), (a + 3, b), w=2)
            self.line(cloth if j else DARK, (hx, hy), knee, (a, b + 2), w=3)
            self.line(trim, (knee[0] + 1, knee[1]), (a + 1, b + 3))
            self.line(edge if j else trim, (a, b + 1), (a + 2, b + 1))
        # Scabbard, rear arm, cuirass and split coat.
        self.line(INK, (hx - 20, hy - 4), (hx + 3, hy + 2), w=3)
        self.line(trim, (hx - 20, hy - 3), (hx + 3, hy + 3))
        self.line(GOLD, (hx - 20, hy - 3), (hx - 20, hy - 5))
        self.line(INK, (x + 4, y), grip, w=6)
        self.line(cloth, (x + 5, y), grip, w=4)
        self.poly(INK, (x - 7, y), (x + 5, y + 1), (hx + 5, hy + 1), (hx + 9, hy - 5),
                  (hx - 2, hy - 4), (hx - 13, hy - 8), (hx - 7, hy + 1))
        self.poly(cloth, (x - 6, y - 1), (x + 4, y), (hx + 4, hy), (hx + 7, hy - 4),
                  (hx - 1, hy - 3), (hx - 10, hy - 6), (hx - 5, hy))
        self.poly(trim, (x - 4, y - 2), (x + 2, y), (hx, hy + 3), (hx - 5, hy - 2))
        self.line(edge, (x + 4, y - 1), (hx + 2, hy + 5), (hx + 5, hy + 1))
        self.line(INK, (hx - 5, hy + 1), (hx + 4, hy + 2), w=3)
        self.line(GOLD, (hx - 5, hy + 1), (hx + 4, hy + 2))
        self.line(trim, (hx - 5, hy), (hx - 10, hy - 5))
        self.line(edge, (hx - 5, hy), (hx - 7, hy - 3))
        # Separate wind poses, keeping the knot on the collar.
        lift = (0, 2, 3, 2, 0, -2, -3, -1)[i % 8]
        tail = 28 if clip in ("run", "dash", "cut", "sweep") else 22
        self.poly(RUBY if not foe else INK, (x - 1, y + 2), (x - 12, y + 3), (x - tail, y + lift),
                  (x - tail + 6, y - 3 + lift), (x - tail - 3, y - 6 + lift),
                  (x - 13, y - 4), (x - 8, y - 1))
        self.line(RED, (x - 2, y + 1), (x - 12, y + 2), (x - tail, y + lift))
        self.line(FLAME if not foe else RUBY, (x - 3, y), (x - 12, y + 1), (x - tail + 1, y - 4 + lift))
        if clip == "fall" and i == 3:
            self.mask(x + 4, 2, foe)
        else:
            self.mask(x + 1, y + 1, foe)
        self.poly(RED if not foe else INK, (x - 6, y + 1), (x + 5, y), (x + 3, y - 3), (x - 5, y - 2))
        self.line(FLAME, (x - 5, y + 1), (x + 4, y))
        # A two-handed grip follows the turn of the shoulder through each attack.
        a, b = grip
        elbow = ((x + a) // 2 - 3, (y + b) // 2 - 4)
        self.line(INK, (x - 4, y - 3), elbow, grip, w=6)
        self.line(trim, (x - 4, y - 3), elbow, grip, w=4)
        self.line(DARK, elbow, (a - 1, b), w=3)
        self.line(edge, (elbow[0], elbow[1] + 2), (a, b + 2))
        if foe:
            for d in range(3):
                self.line(INK, (x - 9, y - 2 - d * 2), (x - 2, y - 1 - d * 2), w=2)
                self.line(RED, (x - 9, y - 2 - d * 2), (x - 3, y - 1 - d * 2))
        dx, dy = cos(radians(angle)), sin(radians(angle))
        tip = (a + 25 * dx - dy, b + 25 * dy + dx)
        self.line(INK, (a - dx * 6, b - dy * 6), tip, w=3)
        self.line(accent, (a + 3 * dx, b + 3 * dy), (a + 18 * dx, b + 18 * dy), tip, w=2)
        self.line(WHITE, (a + 5 * dx, b + 5 * dy + 1), tip)
        self.line(GOLD, (a + 2 * dx - 2 * dy, b + 2 * dy + 2 * dx), (a + 2 * dx + 2 * dy, b + 2 * dy - 2 * dx))
        self.line(BONE, (a - dx * 2, b - dy * 2), grip, w=2)
        if clip == "sweep" and i in (1, 2):
            height = 3 if i == 1 else 9
            self.poly(RED, (-3, 1), (32, height - 1), (43, height + 1), (19, height + 1))
            self.line(BONE, (7, 2), (36, height), (43, height + 1))
            self.line(FLAME, (8, 4), (34, height + 3))
        if clip == "cut" and i in ((1, 2) if foe else (1, 2, 3)):
            # The taper follows the angle of the blade through a single arc.
            spans = {1: (5, 97), 2: (-24, 21)} if foe else {1: (-24, 8), 2: (5, 47), 3: (42, 87)}
            start, end = spans[i]
            def arc(r):
                return [(4 + r * cos(radians(t)), 16 + .8 * r * sin(radians(t)))
                        for t in range(start, end + 1, 2)]
            self.poly(accent, *(arc(39) + arc(36)[::-1]))
            self.line(WHITE if not foe else BONE, *arc(39))
            self.line(edge, *arc(42)[::2])
        return (round(tip[0]) + 48, 59 - round(tip[1]))


def draw_fighter(root, name, foe):
    clips = {}
    for clip, (poses, hold) in (POSES | (ENEMY if foe else {})).items():
        doc = Drawing(96, 60, pivot=(48, 60), count=len(poses), ms=hold)
        doc.loop = clip in ("idle", "run")
        for i, pose in enumerate(poses):
            tip = Cel(doc.layers[0].images[i]).paint(pose, clip, i, foe)
            contacts = {key: (48 + a, 60) for key, (a, b) in zip(("back", "front"), pose[4:6]) if b == 0}
            strike = clip in ("cut", "sweep") and i == 1
            events = ["strike"] if strike else []
            doc.frames[i] = Exposure(ms=hold, contacts=contacts, sockets={"tip": tip}, events=events)
        dest = f"{name}-{clip}"
        doc.save(root / dest)
        clips[clip] = {"source": dest}
    return clips
