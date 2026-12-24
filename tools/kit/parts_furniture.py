"""more indoor furniture. Pivot floor (bottom centre) or wall (bottom centre on the wall face, +z into the room).
Things that hang on a wall have their bottom at y = 0; the app lifts them."""
import math
import numpy as np
from kitlib import Part, norm, arch_points, EMIT
from life_lib import tone, mix, spline, blade
from life_int import (PAINT, W, CF, BRASS, COPPER, TINNED, IRON, LACE, BOWL, JUG, EWER, quad, xprism, cushion, soft, seam, lace,
                      rosette, back_face, panel, knob, vessel, spout_handle, bulge, sedir_base, MATTRESS)

WALNUT = '#6a4228'; OAK = '#8a5c36'; DARK = '#3a281b'; CREAM = '#ddd3b8'; INDIGO = '#2b3a66'; OCHRE = '#b9822f'
TEAL = '#2f5a52'; RUST = '#a5482c'; CLAY = '#b0673f'; LINEN = '#e6dfcc'
FW = dict(layer='wood'); TW = dict(layer='wood', tint=1); ME = dict(layer='metal')

# ------------------------------------------------------------------ small builders
def post(p, x, z, y0, y1, w0, w1, col, x1=None, z1=None, chamfer=.22, **kw):
    """tapered square timber with chamfered corners, from (x, y0, z) to (x1, y1, z1)"""
    x1 = x if x1 is None else x1; z1 = z if z1 is None else z1
    def ring(cx, cy, cz, w):
        h = w / 2; c = w * chamfer
        return [np.array((cx + a, cy, cz + b)) for a, b in ((-h, h - c), (-h + c, h), (h - c, h), (h, h - c), (h, -h + c), (h - c, -h), (-h + c, -h), (-h, -h + c))]
    a, b = ring(x, y0, z, w0), ring(x1, y1, z1, w1)
    faces = [[a[i], a[(i + 1) % 8], b[(i + 1) % 8], b[i]] for i in range(8)] + [b, a[::-1]]
    p.tri_soup(faces, col, **kw)

def peg(p, x, y, z, col=DARK, r=0.008, **kw):
    """the head of a wooden pin, facing +z"""
    pts = [(x + r * math.cos(i * math.pi / 3), y + r * math.sin(i * math.pi / 3), z) for i in range(6)]
    for i in range(6): p.tri_soup([[pts[i], pts[(i + 1) % 6], (x, y, z + r * .5)]], col, **kw)

def turned(p, x, y, z, h, r, col, seg=8, **kw):
    """a lathe turned leg or spindle"""
    prof = [(.001, 0), (r * .55, 0), (r * .85, h * .08), (r * .5, h * .16), (r * .72, h * .26), (r, h * .46), (r * .62, h * .66), (r * .55, h * .76),
            (r * .95, h * .82), (r * .6, h * .88), (r * .9, h * .93), (r * .9, h), (.001, h)]
    with p.at((x, y, z)): p.lathe(prof, col, seg=seg, smooth_angle=50, **kw)

def spindle(p, x, y, z, h, r, col, seg=5, **kw):
    """a light turned spindle for rows of them"""
    with p.at((x, y, z)): p.lathe([(r * .6, 0), (r * .55, h * .15), (r, h * .45), (r * .55, h * .8), (r * .6, h)], col, seg=seg, smooth_angle=50, **kw)

def strip(p, L, R, col, **kw):
    """a ribbon between two polylines, visible from the side where L -> R -> along turns counter clockwise"""
    for i in range(len(L) - 1): quad(p, L[i], R[i], R[i + 1], L[i + 1], col, **kw)

def sheet(p, G, col, thick=0.004, colfn=None, back=None, **kw):
    """cloth: a grid of points G[i][j] (i across +x, j up), smooth shaded, both faces and a closed rim"""
    n, m = len(G) - 1, len(G[0]) - 1
    G = np.array(G, float); NN = np.zeros_like(G)
    for i in range(n + 1):
        for j in range(m + 1):
            du = G[min(i + 1, n), j] - G[max(i - 1, 0), j]; dv = G[i, min(j + 1, m)] - G[i, max(j - 1, 0)]
            NN[i, j] = norm(np.cross(du, dv))
    F = G + NN * thick / 2; B = G - NN * thick / 2
    for i in range(n):
        for j in range(m):
            c = colfn(i, j) if colfn else col
            ids = ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))
            for S, sg, cc in ((F, 1, c), (B, -1, back or c)):
                P = [S[a] for a in ids]; N = [NN[a] * sg for a in ids]
                p.add(P, N, [(q[0], q[1]) for q in P], [(0, 1, 2), (0, 2, 3)] if sg > 0 else [(0, 2, 1), (0, 3, 2)], cc, **kw)
    rim = [(i, 0) for i in range(n)] + [(n, j) for j in range(m)] + [(i, m) for i in range(n, 0, -1)] + [(0, j) for j in range(m, 0, -1)]
    for k in range(len(rim)):
        a, b = rim[k], rim[(k + 1) % len(rim)]
        p.tri_soup([[B[a], B[b], F[b], F[a]]], col, **kw)

def stepped(p, x, y, k, zf, cols, lift=.004):
    """a stepped kilim diamond (rows of little rectangles) lying on the surface zf(x, y); colours from the rim inwards"""
    rows = 7; h = k * 2 / rows
    for i in range(rows):
        d = abs(i - rows // 2)
        for j, c in enumerate(cols):
            half = k * (1 - d / (rows // 2 + .6)) - j * k * .27
            if half <= k * .06: continue
            y0 = y - k + i * h; y1 = y0 + h
            def at(a, b): return (a, b, zf(a, b) + lift + j * .002)
            for a0, a1 in ((x - half, x), (x, x + half)): quad(p, at(a0, y0), at(a1, y0), at(a1, y1), at(a0, y1), c, **CF)

def tulip_glass(p, x, y, z):
    """tea glass on its saucer"""
    with p.at((x, y, z)):
        p.lathe([(.001, 0), (.030, 0), (.046, .009), (.040, .009), (.028, .005), (.001, .005)], '#d9d2c0', seg=10)
        p.lathe([(.017, .006), (.022, .018), (.016, .038), (.0175, .052)], '#8c2c10', seg=8, smooth_angle=60)
        p.lathe([(.0175, .052), (.023, .074)], '#cfdcd6', seg=8, layer='metal')
        p.lathe([(.023, .074), (.0245, .078), (.021, .078)], '#d4b566', seg=8, layer='metal')
        p.lathe([(.021, .078), (.0165, .060), (.001, .058)], '#a23a14', seg=8)
        p.tube([(.030, .012, .016), (-.012, .016, .040)], .0022, TINNED, seg=3, **ME)

# ------------------------------------------------------------------ wooden divan with carved arm rests
def int_divan_2m(p):
    c = PAINT; green = TEAL; gold = '#c08c2c'
    # legs: turned in front, square behind
    for x in (-0.945, -0.32, 0.32, 0.945):
        turned(p, x, 0.0, 0.715, 0.235, 0.046, c, seg=5, **TW)
        post(p, x, 0.06, 0.0, 0.235, 0.06, 0.07, tone(c, .85), **TW)
    # front rail with a scalloped lower edge, side and back rails
    out = [(-0.98, 0.31), (-0.98, 0.225)]
    for x0, x1 in ((-0.98, -0.32), (-0.32, 0.32), (0.32, 0.98)):
        w = x1 - x0
        out += [(x0 + .07, 0.225), (x0 + .14, 0.19), (x0 + w * .34, 0.215), (x0 + w / 2, 0.175), (x1 - w * .34, 0.215), (x1 - .14, 0.19), (x1 - .07, 0.225)]
    out += [(0.98, 0.225), (0.98, 0.31)]
    with p.at((0, 0, 0.725)): p.extrude(out, 0.05, c, bevel=0.008, **TW)
    for x in (-0.65, 0.0, 0.65): rosette(p, x, 0.255, 0.751, 0.034, tone(c, 1.0), 8, 0.01, **TW)
    for x in (-0.945, -0.32, 0.32, 0.945): peg(p, x, 0.27, 0.751, r=.011)
    p.box(0, 0.235, 0.385, 1.90, 0.065, 0.69, tone(c, .8), bevel=0.006, **TW)
    # back board with a crest of three arches
    crest = [(-0.94, 0.28), (0.94, 0.28), (0.94, 0.74)]
    for x in (0.62, 0.0, -0.62):
        crest += [(x + .30, 0.75), (x + .21, 0.775), (x + .12, 0.83), (x, 0.865), (x - .12, 0.83), (x - .21, 0.775), (x - .30, 0.75)]
    crest += [(-0.94, 0.74)]
    with p.at((0, 0, 0.026)): p.extrude(crest, 0.04, c, bevel=0.008, **TW)
    for x in (-0.62, 0.0, 0.62): rosette(p, x, 0.795, 0.047, 0.045, c, 8, 0.012, **TW)
    # arm rests: a shaped cheek with a round rail along its top
    top = [(0.02, 0.73), (0.12, 0.70), (0.24, 0.585), (0.40, 0.55), (0.56, 0.57), (0.66, 0.61), (0.74, 0.60)]
    for s in (-1, 1):
        x = s * 0.955
        cheek = [(0.02, 0.235), (0.77, 0.235), (0.77, 0.56)] + top[::-1]
        with p.at((x, 0, 0), ry=-90): p.extrude(cheek, 0.045, c, bevel=0.007, **TW)
        p.tube([(x, y + .012, z) for z, y in top], 0.032, c, seg=6, **TW)
        with p.at((x, 0.612, 0.75), rz=90, ry=0):
            p.lathe([(.001, -.040), (.030, -.040), (.044, -.015), (.044, .015), (.030, .040), (.001, .040)], c, seg=10, **TW)
        spindle(p, x, 0.30, 0.775, 0.27, 0.032, c, seg=6, **TW)
        with p.at((x + s * .0235, 0.40, 0.40), ry=s * 90):
            rosette(p, 0, 0, 0, 0.085, c, 8, 0.014, **TW)
    # mattress in green cloth with cream and gold stripes, hanging front edge with lace
    soft(p, 0, 0.30, 0.405, 1.865, 0.13, 0.70, 0.045, green, skip='y', **CF)
    for z0, z1, col in ((0.50, 0.555, CREAM), (0.575, 0.595, gold), (0.64, 0.66, CREAM)):
        quad(p, (-.89, .4312, z0), (-.89, .4312, z1), (.89, .4312, z1), (.89, .4312, z0), col, **CF)
    p.tube([(-.89, .417, .751), (.89, .417, .751)], 0.008, gold, seg=4, **CF)
    lace(p, -0.88, 0.88, 0.340, 0.052, 0.757, 12, **CF)
    # three back cushions and two bolsters
    for x, col, inner in ((-0.52, gold, (CREAM, green, gold)), (0.0, green, (CREAM, gold, green)), (0.52, gold, (CREAM, green, gold))):
        with p.at((x, 0.418, 0.165), rx=-11):
            cushion(p, 0.50, 0.38, 0.16, col, n=4, pinch=.05, base=0.003, back_n=1, back_t=0.02, **CF)
            seam(p, 0.50, 0.38, .05, CREAM, **CF)
            stepped(p, 0, 0.19, 0.12, lambda a, b: bulge(a, b, .50, .38, .16) + .003, inner)
    for s in (-1, 1):
        with p.at((s * 0.83, 0.515, 0.42), rx=90):
            p.lathe([(.001, -.27), (.055, -.268), (.082, -.245), (.090, -.20), (.090, .20), (.082, .245), (.055, .268), (.001, .27)], RUST, seg=8, layer='cloth', smooth_angle=60)
            for y in (-.19, .19):
                p.lathe([(.0915, y - .010), (.0915, y + .010)], CREAM, seg=8, layer='cloth')
        for k in range(8):
            a = k * math.pi / 4
            p.tri_soup([[(s * .83, .515, .694), (s * .83 + .052 * math.cos(a - .28), .515 + .052 * math.sin(a - .28), .690), (s * .83 + .052 * math.cos(a + .28), .515 + .052 * math.sin(a + .28), .690)]], CREAM if k % 2 else gold, **CF)

# ------------------------------------------------------------------ the sedir in indigo and cream kilim cloth
def int_sedir_blue_1m(p):
    sedir_base(p, -0.5, 0.5, 0.775)
    for k in (-1, 1):
        x = k * .25
        out = [(x - .25, 0.0), (x - .175, 0.0), (x - .175, 0.095)] + arch_points(.35, .095, .11, 8, 'pointed', x) + [(x + .175, 0.095), (x + .175, 0.0), (x + .25, 0.0), (x + .25, 0.235), (x - .25, 0.235)]
        with p.at((0, 0, 0.715)): p.extrude(out, 0.05, '#6c4529', bevel=0.007, back=False, **FW)
        rosette(p, x - .212, 0.155, 0.741, 0.028, '#8a5c36', 6, 0.008, **FW)
    rosette(p, 0.462, 0.155, 0.741, 0.028, '#8a5c36', 6, 0.008, **FW)
    xprism(p, MATTRESS, -0.5, 0.5, INDIGO, **CF)
    for z0, z1, col in ((0.475, 0.50, CREAM), (0.52, 0.585, CREAM), (0.605, 0.63, CREAM), (0.67, 0.685, OCHRE)):
        quad(p, (-.5, .4008, z0), (-.5, .4008, z1), (.5, .4008, z1), (.5, .4008, z0), col, **CF)
    for i in range(8):                                   # little diamonds woven into the broad band
        x = -0.5 + (i + .5) / 8
        quad(p, (x, .4020, .525), (x - .036, .4020, .5525), (x, .4020, .58), (x + .036, .4020, .5525), INDIGO if i % 2 else RUST, **CF)
    # pleated skirt: indigo with a cream band carrying a zigzag
    n = 16
    def sk(x, y, lift=0.0): return (x, y, 0.797 + (0.35 - y) * .10 * (0.5 - 0.5 * math.cos(2 * math.pi * x / .125)) + lift)
    for i in range(n):
        x0, x1 = -0.5 + i / n, -0.5 + (i + 1) / n
        for y0, y1, col in ((0.350, 0.262, INDIGO), (0.262, 0.247, OCHRE), (0.247, 0.180, CREAM), (0.180, 0.165, OCHRE), (0.165, 0.135, INDIGO)):
            quad(p, sk(x0, y1), sk(x1, y1), sk(x1, y0), sk(x0, y0), col, rand=.3, layer='cloth')
        p.tri_soup([[sk(x0, .180, .003), sk(x1, .180, .003), sk((x0 + x1) / 2, .244, .003)]], INDIGO if i % 2 else RUST, **CF)
    xprism(p, [(0.776, 0.335), (0.803, 0.335), (0.800, 0.374), (0.774, 0.381)], -0.5, 0.5, CREAM, caps=True, **CF)
    lace(p, -0.5, 0.5, 0.336, 0.062, 0.806, 8, z2=0.812, **CF)
    for s in (-1, 1):
        with p.at((s * 0.25, 0.395, 0.135), rx=-9):
            w, h = 0.485, 0.44
            cushion(p, w, h, 0.17, CREAM, n=5, pinch=.05, base=0.004, back_n=3, **CF)
            seam(p, w, h, .05, INDIGO, **CF)
            zf = lambda a, b: bulge(a, b, w, h, 0.17) + 0.004
            stepped(p, 0, h * .52, 0.135, zf, (INDIGO, OCHRE, CREAM, RUST))
            for yy, col in ((h * .10, INDIGO), (h * .155, RUST), (h * .86, INDIGO)):
                for i in range(6):
                    a, b = -w * .41 + i * w * .82 / 6, -w * .41 + (i + 1) * w * .82 / 6
                    quad(p, *[(x, y, zf(x, y) + .003) for x, y in ((a, yy - .008), (b, yy - .008), (b, yy + .008), (a, yy + .008))], col, **CF)

# ------------------------------------------------------------------ village table
def int_table_wood(p):
    c = PAINT; H = 0.75
    for i in range(5):                                   # plank top between two breadboard ends
        p.board(0, H - .04, -0.288 + i * .144, 1.06, 0.04, 0.141, c, wobble=.0015, shade=.1, bevel=0.006, **TW)
    for s in (-1, 1):
        p.board(s * 0.567, H - .042, 0, 0.068, 0.043, 0.722, tone(c, .9), wobble=.001, bevel=0.008, **TW)
        for z in (-0.26, 0.0, 0.26):
            p.box(s * 0.567, H + .0005, z, 0.014, 0.003, 0.014, DARK, bevel=0, skip='y', **FW)
    for sx in (-1, 1):
        for sz in (-1, 1):
            post(p, sx * .515, sz * .285, 0.0, 0.44, 0.048, 0.072, c, **TW)
            post(p, sx * .515, sz * .285, 0.44, H - .04, 0.072, 0.072, c, **TW)
            peg(p, sx * .515, 0.665, sz * .285 + .037) if sz > 0 else None
    for sz in (-1, 1): p.box(0, 0.615, sz * .29, 0.96, 0.095, 0.028, tone(c, .88), bevel=0.005, **TW)
    for sx in (-1, 1):
        p.box(sx * .52, 0.615, 0, 0.028, 0.095, 0.50, tone(c, .88), bevel=0.005, **TW)
        p.box(sx * .515, 0.13, 0, 0.034, 0.05, 0.52, tone(c, .85), bevel=0.008, **TW)
    p.box(0, 0.133, 0, 1.00, 0.044, 0.034, tone(c, .85), bevel=0.008, **TW)
    for s in (-1, 1): p.box(s * .545, 0.138, 0, 0.026, 0.032, 0.022, DARK, bevel=0.004, **FW)    # through tenons
    # woven runner hanging over both ends
    for x0, x1, col in ((-0.34, 0.34, LINEN),):
        p.box(0, H + .001, 0, 0.68, 0.005, 0.30, col, bevel=0.0015, skip='y', **CF)
        for z in (-0.11, -0.085, 0.085, 0.11):
            quad(p, (x0, H + .007, z - .008), (x0, H + .007, z + .008), (x1, H + .007, z + .008), (x1, H + .007, z - .008), RUST if abs(z) > .1 else INDIGO, **CF)
    y = H + .006
    vessel(p, -0.17, y, 0.0, [(.001, 0), (.052, .002), (.078, .055), (.082, .105), (.058, .160), (.026, .190), (.024, .225), (.036, .245), (.028, .245), (.001, .235)], CLAY, seg=10, layer='mud')
    p.tube([(-0.145, y + .228, 0), (-0.092, y + .205, 0), (-0.098, y + .140, 0)], 0.009, CLAY, seg=5, layer='mud')
    vessel(p, 0.07, y, 0.03, [(.001, 0), (.05, 0), (.095, .062), (.083, .062), (.045, .014), (.001, .014)], COPPER, seg=12)
    for dx, dz, col in ((-.022, 0, '#b4382a'), (.028, .018, '#c9702a'), (.006, -.028, '#a83224')):
        p.ellipsoid((0.07 + dx, y + .050, 0.03 + dz), (.031, .030, .031), col, seg=7, rings=5)
    with p.at((0.27, y, -0.015), ry=25):
        p.lathe([(.001, 0), (.098, .002), (.108, .018), (.092, .034), (.045, .042), (.001, .040)], '#bd8a48', seg=12, layer='mud', smooth_angle=70)

# ------------------------------------------------------------------ rush seat chair
def int_chair_wood(p):
    c = PAINT; S = 0.45
    for s in (-1, 1):
        post(p, s * .192, .188, 0.0, S + .035, 0.032, 0.046, c, **TW)                    # front legs
        post(p, s * .185, -.200, 0.0, S, 0.036, 0.046, c, z1=-.175, **TW)                # back posts, bent
        post(p, s * .185, -.175, S, 0.93, 0.046, 0.032, c, z1=-.235, **TW)
        turned(p, s * .185, 0.925, -.235, 0.045, 0.020, c, seg=7, **TW)
        for y, seg in ((0.16, 0), (0.28, 0)):
            p.tube([(s * .19, y, .188), (s * .186, y, -.19)], 0.012, c, seg=6, **TW)
    p.tube([(-.19, 0.22, .188), (.19, 0.22, .188)], 0.013, c, seg=6, **TW)
    p.tube([(-.186, 0.19, -.19), (.186, 0.19, -.19)], 0.012, c, seg=6, **TW)
    # back slats, curved, with a small carved middle
    for y, h in ((0.62, 0.065), (0.79, 0.095)):
        z = -.175 - (y - S) / (0.93 - S) * .06
        pts = [(-.165, z), (-.09, z - .014), (0, z - .019), (.09, z - .014), (.165, z)]
        for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
            a = math.degrees(math.atan2(-(z1 - z0), x1 - x0))
            with p.at(((x0 + x1) / 2, y, (z0 + z1) / 2), ry=a):
                p.box(0, 0, 0, math.hypot(x1 - x0, z1 - z0) + .004, h, 0.018, c, bevel=0.005, skip='xX' if -.1 < x0 < .05 else '', **TW)
    rosette(p, 0, 0.838, -.2315, 0.030, c, 6, 0.008, **TW)
    # seat rails
    for z in (.188, -.175): p.box(0, S - .035, z, 0.37, 0.045, 0.036, tone(c, .9), bevel=0.008, **TW)
    for s in (-1, 1): p.box(s * .19, S - .035, .006, 0.036, 0.045, 0.34, tone(c, .9), bevel=0.008, **TW)
    # rush: four triangles of strands meeting in the middle
    o = np.array((0, S + .014, .006))
    cor = [np.array(v) for v in ((-.175, S + .012, .175), (.175, S + .012, .175), (.165, S + .012, -.162), (-.165, S + .012, -.162))]
    straw = ('#c9a860', '#b89450', '#d6b871', '#a98646', '#cdae68')
    for k in range(4):
        a, b = cor[k], cor[(k + 1) % 4]
        n = 7
        for i in range(n):
            t0, t1 = i / n, (i + 1) / n
            u0, v0 = a + (o - a) * t0, b + (o - b) * t0
            u1, v1 = a + (o - a) * t1, b + (o - b) * t1
            um, vm = (u0 + u1) / 2 + (0, .006, 0), (v0 + v1) / 2 + (0, .006, 0)
            col = straw[(i + k) % len(straw)]
            for f in ([u0, v0, vm, um], [um, vm, v1, u1]):
                if i == n - 1 and f[2] is v1: f = [um, vm, o]
                p.tri_soup([f], col, layer='straw')
        q = [a, b, b - (0, .03, 0), a - (0, .03, 0)]
        p.tri_soup([q[::-1]], '#a98646', layer='straw')
    p.tri_soup([[cor[0] - (0, .03, 0), cor[3] - (0, .03, 0), cor[2] - (0, .03, 0), cor[1] - (0, .03, 0)]], '#8a6c38', layer='straw')

# ------------------------------------------------------------------ copper tray on folding legs, with tea
def int_tray_table(p):
    wood = OAK
    # two crossing frames that fold flat
    for a, z in ((1, .150), (1, -.150), (-1, .118), (-1, -.118)):
        p0, p1 = (-a * .235, 0.012, z), (a * .215, 0.425, z)
        d = math.degrees(math.atan2(p1[1] - p0[1], p1[0] - p0[0])); L = math.hypot(p1[0] - p0[0], p1[1] - p0[1])
        with p.at(((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, z), rz=d):
            p.box(0, -.016, 0, L, 0.032, 0.028, wood if a > 0 else tone(wood, .85), bevel=0.008, **FW)
    for a in (-1, 1):
        zz = .150 if a > 0 else .118
        for x, y in ((-a * .228, .026), (a * .205, .405)):
            p.tube([(x, y, -zz), (x, y, zz)], 0.012, tone(wood, .75), seg=6, **FW)
    mid = (0.012 + 0.425) / 2
    p.tube([(-.01, mid, -.172), (-.01, mid, .172)], 0.006, IRON, seg=5, **ME)
    for s in (-1, 1): p.ellipsoid((-.01, mid, s * .172), (0.012, 0.012, 0.007), BRASS, seg=6, rings=3, layer='metal')
    # the tray: hammered copper, scalloped rim, engraved rings
    y = 0.432
    p.lathe([(.001, y), (.345, y), (.378, y + .024), (.366, y + .030), (.340, y + .012), (.001, y + .010)], '#a9673f', seg=28, layer='metal')
    for i in range(24):
        a = 2 * math.pi * (i + .5) / 24
        p.ellipsoid((.372 * math.sin(a), y + .027, .372 * math.cos(a)), (0.014, 0.006, 0.014), '#bd7c52', seg=5, rings=3, layer='metal')
    for r0, r1, col in ((.300, .283, '#c98e62'), (.215, .207, '#c98e62'), (.090, .075, '#c98e62')):
        p.lathe([(r0, y + .0112), (r1, y + .0116)], col, seg=28, layer='metal')
    for i in range(16):
        a = 2 * math.pi * i / 16
        def at(r, b): return (r * math.sin(a + b), y + .0118, r * math.cos(a + b))
        p.tri_soup([[at(.225, 0), at(.253, .07), at(.281, 0), at(.253, -.07)]], '#8f5232', layer='metal')
    y += .012
    for x, z in ((.19, .12), (.05, .22), (-.18, .15), (.235, -.075)):
        tulip_glass(p, x, y, z)
    # the stacked tea pots
    with p.at((-.085, y, -.095)):
        p.lathe([(.001, 0), (.068, 0), (.088, .030), (.082, .085), (.055, .112), (.050, .118)], TINNED, seg=12, layer='metal')
        p.lathe([(.050, .118), (.062, .140), (.058, .180), (.036, .196), (.012, .200), (.014, .218), (.001, .222)], '#c6c0b2', seg=12, layer='metal')
    p.tube([(-.015, y + .045, -.095), (.030, y + .085, -.095), (.045, y + .125, -.095)], [0.015, 0.008, 0.006], TINNED, seg=5, **ME)
    p.tube([(-.130, y + .185, -.095), (-.195, y + .175, -.095), (-.200, y + .105, -.095), (-.165, y + .075, -.095)], 0.009, IRON, seg=5, caps=False, **ME)
    vessel(p, .12, y, -.19, [(.001, 0), (.038, 0), (.058, .040), (.050, .044), (.001, .030)], COPPER, seg=10)
    for i in range(7):
        a = i * 2.4; k = .006 + .004 * i
        p.box(.12 + k * math.cos(a), y + .028 + .002 * (i % 3), -.19 + k * math.sin(a), .017, .016, .017, '#f0ece0', bevel=0.002, ao=False)

# ------------------------------------------------------------------ rocking cradle (besik)
def int_cradle(p):
    c = PAINT; L = 0.43
    for s in (-1, 1):
        x = s * L
        with p.at((x, 0, 0), ry=90):                     # local x runs across the cradle
            rocker = [(z, .60 - math.sqrt(.60 ** 2 - z * z)) for z in [i * .33 / 6 for i in range(-6, 7)]]
            rocker += [(.33, .135), (.29, .140), (.24, .098), (-.24, .098), (-.29, .140), (-.33, .135)]
            p.extrude(rocker, 0.06, tone(c, .82), bevel=0.01, **TW)
            end = [(-.20, .09), (.20, .09), (.235, .40), (.20, .45), (.12, .455), (.08, .52), (0, .555), (-.08, .52), (-.12, .455), (-.20, .45), (-.235, .40)]
            heart = [(0, .285), (.035, .315), (.055, .35), (.045, .378), (.02, .385), (0, .362), (-.02, .385), (-.045, .378), (-.055, .35), (-.035, .315)]
            p.extrude(end, 0.036, c, bevel=0.008, holes=(heart,), **TW)
        for z in (-.22, .22):
            spindle(p, x, .09, z, .48, .032, c, seg=7, **TW)
            p.ellipsoid((x, .59, z), (.028, .028, .028), c, seg=7, rings=4, **TW)
        with p.at((x + s * .019, 0, 0), ry=s * 90):
            rosette(p, 0, .465, 0, .042, c, 6, .010, **TW)
            rosette(p, 0, .17, 0, .042, c, 6, .010, **TW)
    for z in (-.215, .215):                              # sides: two rails with spindles
        p.box(0, .125, z, .84, .05, .028, c, bevel=0.008, **TW)
        p.box(0, .345, z, .84, .045, .032, c, bevel=0.009, **TW)
        for i in range(9):
            spindle(p, -.32 + i * .08, .172, z, .176, .017, c, **TW)
    p.box(0, .12, 0, .84, .03, .42, tone(c, .75), bevel=0.004, **TW)
    # the carrying rod
    p.tube([(-L, .515, 0), (L, .515, 0)], .017, c, seg=8, **TW)
    for x in (-.14, 0, .14):
        with p.at((x, .515, 0), rz=90): p.lathe([(.017, -.022), (.026, 0), (.017, .022)], c, seg=8, **TW)
    # bedding
    soft(p, 0, .148, 0, .815, .09, .395, .035, LINEN, skip='y', **CF)
    soft(p, -.285, .225, 0, .20, .075, .30, .037, '#f1ede2', skip='y', **CF)
    nx, nz = 8, 6
    def q(i, j):
        u, v = i / nx, j / nz * 2 - 1
        y = .262 + .030 * (1 - v * v) + .012 * abs(math.sin(math.pi * (i + j) / 2.0))
        if j in (0, nz): y = .20
        return (-.17 + u * .575, y, v * (.196 if j in (0, nz) else .188))
    G = [[q(i, nz - j) for j in range(nz + 1)] for i in range(nx + 1)]
    sheet(p, G, '#9d2f34', colfn=lambda i, j: OCHRE if j in (0, nz - 1) or i == nx - 1 else ('#9d2f34' if (i + j) % 4 else '#b8463c'), layer='cloth')
    soft(p, -.17, .278, 0, .07, .03, .37, .014, LACE, skip='y', **CF)
    # blue bead charm on the rod
    p.tube([(.21, .50, 0), (.21, .415, 0)], .003, RUST, seg=3, caps=False, **CF)
    p.ellipsoid((.21, .40, 0), (.022, .022, .012), '#1f5fb0', seg=7, rings=4)
    p.ellipsoid((.21, .40, .010), (.011, .011, .005), '#e8eef4', seg=6, rings=3)
    p.ellipsoid((.21, .40, .0145), (.005, .005, .003), '#10161f', seg=6, rings=3)
    p.tube([(.21, .385, 0), (.21, .335, 0)], [.006, .016], OCHRE, seg=6, **CF)

# ------------------------------------------------------------------ mirror in a carved frame, with an embroidered towel
def int_mirror_wall(p):
    c = WALNUT
    out = [(-.25, .10), (.25, .10), (.27, .14), (.27, .62), (.29, .66), (.24, .70), (.20, .76), (.11, .80), (.07, .87), (0, .90),
           (-.07, .87), (-.11, .80), (-.20, .76), (-.24, .70), (-.29, .66), (-.27, .62), (-.27, .14)]
    hole = [(-.19, .19), (.19, .19)] + arch_points(.38, .56, .15, 12, 'pointed')[::-1]
    with p.at((0, 0, .022)): p.extrude(out, .036, c, bevel=0.008, holes=(hole,), **FW)
    rim = [(-.196, .184, .042), (.196, .184, .042)] + [(x, y, .042) for x, y in arch_points(.392, .56, .156, 12, 'pointed')[::-1]] + [(-.196, .184, .042)]
    p.tube(rim, .009, '#b8934a', seg=5, **ME)
    # silvered glass with two soft glints
    glass = [(-.195, .185), (.195, .185)] + arch_points(.39, .56, .155, 12, 'pointed')[::-1]
    p.tri_soup([[(x, y, .012) for x, y in glass]], '#93a5ab', **ME)
    for x0, w in ((-.155, .085), (-.035, .028)):
        p.tri_soup([[(x0, .215, .0128), (x0 + w, .215, .0128), (x0 + w + .15, .60, .0128), (x0 + .15, .60, .0128)]], '#b9c8cc', **ME)
    back_face(p, -.25, .25, .10, .66, tone(c, .7), z=.003, **FW)
    rosette(p, 0, .80, .042, .052, '#b8934a', 10, .012, **ME)
    for s in (-1, 1):
        rosette(p, s * .23, .155, .042, .028, '#8a5c36', 6, .008, **FW)
        rosette(p, s * .185, .72, .042, .026, '#8a5c36', 6, .008, **FW)
    # little shelf with brackets, comb and bottle
    xprism(p, [(0, .075), (.10, .075), (.112, .088), (.10, .10), (0, .10)], -.28, .28, tone(c, 1.15), **FW)
    for s in (-1, 1):
        with p.at((s * .20, 0, 0), ry=-90):
            p.extrude([(0, 0), (.02, 0), (.035, .035), (.08, .05), (.085, .076), (0, .076)], .028, c, bevel=0.005, **FW)
    vessel(p, .17, .10, .055, [(.001, 0), (.030, 0), (.034, .05), (.012, .075), (.012, .10), (.016, .105), (.001, .112)], '#3f7a6a', seg=8, layer='flat')
    p.box(-.10, .10, .065, .13, .012, .03, '#c9a86a', bevel=0.003, **FW)
    for i in range(10): p.box(-.155 + i * .012, .112, .065, .005, .016, .006, '#c9a86a', bevel=0, skip='y', **FW)
    # white towel with worked ends thrown over the shoulders of the frame
    for s in (-1, 1):
        def q(i, j):
            u, v = i / 4, j / 8
            y = .22 + v * .52
            x = s * (.262 + .030 * u - .004 * u + (v ** 3) * -.050)
            z = .049 + .010 * math.sin(u * math.pi * 3) * (1 - v * .6) - (0.0 if v < .99 else .006)
            return (s * (.255 + .055 * u - .06 * v ** 3), y, z)
        G = [[q(i if s > 0 else 4 - i, j) for j in range(9)] for i in range(5)]
        sheet(p, G, LINEN, colfn=lambda i, j: RUST if j == 1 else INDIGO if j == 2 else OCHRE if (j == 0 and i % 2) else LINEN, layer='cloth')
        a, b = sorted((s * .255, s * .310))
        lace(p, a, b, .22, .032, .049, 3, **CF)

# ------------------------------------------------------------------ pendulum wall clock
def int_clock_wall(p):
    c = WALNUT; gilt = '#c4a052'
    back_face(p, -.135, .135, .12, .70, tone(c, .7), z=.003, **FW)
    quad(p, (-.135, .12, .022), (.135, .12, .022), (.135, .70, .022), (-.135, .70, .022), '#241a14', **FW)
    for s in (-1, 1):
        p.box(s * .130, .12, .052, .030, .60, .095, c, bevel=0.007, **FW)
        turned(p, s * .130, .15, .112, .54, .014, gilt, seg=6, **ME)
        for y in (.13, .69): p.box(s * .130, y, .112, .030, .022, .030, c, bevel=0.004, **FW)
    for y0, y1, w, d in ((.085, .12, .34, .135), (.70, .735, .34, .135), (.735, .752, .37, .148), (.398, .42, .24, .110)):
        p.box(0, y0, d / 2, w, y1 - y0, d, c, bevel=0.008, **FW)
    # carved pediment and finials
    crest = [(-.155, .752), (.155, .752), (.14, .775), (.09, .785), (.055, .825), (0, .845), (-.055, .825), (-.09, .785), (-.14, .775)]
    with p.at((0, 0, .105)): p.extrude(crest, .03, c, bevel=0.007, **FW)
    rosette(p, 0, .795, .121, .028, gilt, 8, .008, **ME)
    for x in (-.155, 0, .155):
        y = .845 if x == 0 else .752
        with p.at((x, y, .105)):
            p.lathe([(.008, 0), (.016, .014), (.006, .024), (.012, .036), (.001, .055)], gilt, seg=7, layer='metal')
    # dial
    cy = .56
    quad(p, (-.118, .42, .092), (.118, .42, .092), (.118, .70, .092), (-.118, .70, .092), c, **FW)
    with p.at((0, cy, .093), rx=90):
        p.lathe([(.108, 0), (.112, .012), (.100, .018), (.092, .008)], gilt, seg=24, layer='metal')
        p.lathe([(.092, .008), (.001, .008)], '#ece5d2', seg=24)
    for i in range(12):
        a = i * math.pi / 6; r0, r1 = (.064, .084) if i % 3 == 0 else (.072, .083); w = .0045 if i % 3 == 0 else .0025
        d = np.array((math.sin(a), math.cos(a), 0)); s = np.array((math.cos(a), -math.sin(a), 0)); o = np.array((0, cy, .1022))
        quad(p, o + d * r0 - s * w, o + d * r0 + s * w, o + d * r1 + s * w, o + d * r1 - s * w, '#1d1814')
    for a, L, w, z in ((math.radians(-60), .050, .006, .1042), (math.radians(60), .074, .004, .1062)):
        d = np.array((math.sin(a), math.cos(a), 0)); s = np.array((math.cos(a), -math.sin(a), 0)); o = np.array((0, cy, z))
        f = [o - d * .014 - s * w, o - d * .014 + s * w, o + d * L]
        if np.cross(f[1] - f[0], f[2] - f[0])[2] < 0: f = f[::-1]
        p.tri_soup([f], '#141010')
    peg(p, 0, cy, .107, gilt, .009, **ME)
    for s in (-1, 1): rosette(p, s * .095, .445, .093, .018, gilt, 6, .005, **ME)
    # open door below: the pendulum and its weights
    for s in (-1, 1): p.box(s * .105, .125, .100, .022, .273, .016, c, bevel=0.004, **FW)
    for y in (.125, .376): p.box(0, y, .100, .19, .022, .016, c, bevel=0.004, **FW)
    p.tube([(0, .40, .055), (.022, .23, .055)], .004, gilt, seg=5, **ME)
    with p.at((.025, .205, .055), rx=90):
        p.lathe([(.001, -.008), (.030, -.007), (.046, 0), (.030, .007), (.014, .009), (.001, .012)], gilt, seg=14, layer='metal')
    for s in (-1, 1):
        p.tube([(s * .065, .40, .045), (s * .065, .29, .045)], .0018, gilt, seg=3, caps=False, **ME)
        with p.at((s * .065, .24, .045)):
            p.lathe([(.001, 0), (.014, .004), (.014, .048), (.004, .056)], gilt, seg=8, layer='metal')
    # drop below the case
    drop = [(-.14, .085), (-.10, .06), (-.06, .055), (-.035, .02), (0, 0), (.035, .02), (.06, .055), (.10, .06), (.14, .085)]
    with p.at((0, 0, .085)): p.extrude(drop, .03, c, bevel=0.007, **FW)
    rosette(p, 0, .052, .101, .022, gilt, 6, .006, **ME)

# ------------------------------------------------------------------ wall shelf full of copper
def pan(p, x, top, z, r, col, handle=.12):
    """a pan hanging by its handle, its bottom turned to the room"""
    cy = top - handle - r
    with p.at((x, cy, z), rx=90):
        p.lathe([(r * .80, -.028), (r, .016), (r * 1.07, .022), (r * .96, .026), (r * .90, .016), (r * .72, .020), (.001, .022)], col, seg=16, layer='metal')
        p.lathe([(.001, -.028), (r * .80, -.028)], tone(col, .8), seg=16, layer='metal')
    p.tube([(x, cy + r * .95, z + .010), (x, top - .025, z + .004)], [.011, .008], col, seg=5, **ME)
    p.tube([(x + .014 * math.sin(a), top - .012 + .014 * math.cos(a), z) for a in [i * math.pi / 4 for i in range(8)]], .0045, col, seg=4, closed=True, **ME)

def int_shelf_copper(p):
    c = PAINT; A, B = .34, .66
    for y in (A, B):
        xprism(p, [(0, y), (.185, y), (.200, y + .012), (.185, y + .032), (0, y + .032)], -.56, .56, c, **TW)
    for s in (-1, 1):
        cheek = [(0, .24), (.035, .24), (.05, .285), (.10, .30), (.15, .34), (.15, .372), (.07, .40), (.055, .52), (.10, .60), (.17, .66), (.17, .69), (.12, .72), (.05, .74), (.03, .80), (0, .80)]
        with p.at((s * .50, 0, 0), ry=-90): p.extrude(cheek, .032, c, bevel=0.007, **TW)
    p.box(0, .285, .014, .97, .055, .024, tone(c, .85), bevel=0.006, **TW)
    for x in (-.36, -.12, .13, .37):
        p.tube([(x, .312, .024), (x, .305, .055), (x, .325, .062)], .0045, IRON, seg=4, **ME)
    pan(p, -.36, .325, .058, .105, COPPER, .115)
    pan(p, -.12, .325, .058, .082, '#c48458', .10)
    pan(p, .37, .325, .058, .092, COPPER, .14)
    # ladle
    p.tube([(.13, .325, .058), (.13, .10, .055)], .006, COPPER, seg=5, **ME)
    with p.at((.13, .070, .062), rx=90):
        p.lathe([(.001, -.022), (.030, -.015), (.045, .006), (.038, .006), (.025, -.008), (.001, -.012)], COPPER, seg=10, layer='metal')
    y = A + .032
    vessel(p, -.36, y, .10, [(.001, 0), (.060, 0), (.085, .045), (.082, .095), (.090, .105), (.070, .125), (.020, .145), (.022, .165), (.001, .168)], COPPER, seg=12)
    for k, x in enumerate((-.14, -.14, -.14)):
        vessel(p, x, y + k * .030, .105, BOWL, COPPER if k % 2 == 0 else TINNED, seg=12, k=1.25 - k * .08)
    vessel(p, .10, y, .10, JUG, TINNED, seg=10, k=1.35)
    vessel(p, .34, y, .10, EWER, COPPER, seg=10, k=1.25)
    spout_handle(p, .34, y, .10, COPPER, 1.25)
    y = B + .032
    with p.at((-.24, y + .150, .040), rx=-10):
        with p.at(rx=90):
            p.lathe([(.001, -.008), (.10, -.008), (.155, .010), (.150, .018), (.135, .014), (.095, .002), (.001, .004)], '#c08055', seg=24, layer='metal')
            for r0 in (.085, .040): p.lathe([(r0, .0048), (r0 - .010, .0052)], '#e0aa80', seg=24, layer='metal')
    vessel(p, .08, y, .10, [(.001, 0), (.055, 0), (.072, .030), (.070, .085), (.078, .092), (.060, .100), (.030, .122), (.012, .128), (.016, .142), (.001, .150)], '#c4835a', seg=12)
    vessel(p, .27, y, .10, JUG, COPPER, seg=10, k=1.0)
    vessel(p, .40, y, .10, BOWL, '#4f7a72', seg=10, layer='flat', k=.95)
    # lace edging under both shelves
    lace(p, -.47, .47, A - .001, .030, .192, 14, **CF)
    lace(p, -.47, .47, B - .001, .030, .192, 14, **CF)

# ------------------------------------------------------------------ window curtains on a rod
def int_curtain(p):
    wood = WALNUT; top = 1.50; cloth = '#e9e1cc'
    p.tube([(-.70, top + .012, .075), (.70, top + .012, .075)], .014, wood, seg=8, **FW)
    for s in (-1, 1):
        with p.at((s * .70, top + .012, .075), rz=-s * 90):
            p.lathe([(.014, 0), (.030, .012), (.034, .028), (.018, .042), (.010, .048), (.016, .058), (.001, .066)], '#b8934a', seg=10, layer='metal')
        p.box(s * .665, top - .005, .038, .022, .032, .076, wood, bevel=0.005, **FW)
        p.box(s * .665, top - .035, .006, .035, .085, .012, wood, bevel=0.004, **FW)
    def smooth(t): return t * t * (3 - 2 * t)
    ys = [0.0, .05, .12, .175, .34, .50, .56, .62, .78, .98, 1.22, 1.485]
    def edge(y):                                         # inner edge of the right hand curtain
        if y >= .56: return .012 + .47 * (1 - smooth((y - .56) / (1.485 - .56))) ** 1.3
        return .482 - .17 * smooth((.56 - y) / .56)
    for s in (-1, 1):
        n = 12
        def pt(i, y, lift=0.0):
            u = i / n; x0 = edge(y); x1 = .635
            tight = 1 - min(1.0, abs(y - .56) / .5)
            amp = .026 * (1 - tight * .75) + .004
            z = .068 + amp * math.sin(u * math.pi * 7 + .6 * math.sin(y * 3 + s)) - .012 * (1 - y / 1.5) * (1 - u)
            return (s * (x0 + (x1 - x0) * u), y, z + lift)
        G = [[pt(i if s > 0 else n - i, y) for y in ys] for i in range(n + 1)]
        def colfn(i, j):
            if j == 1: return RUST
            if j == 2: return INDIGO if (i % 2) else OCHRE
            return cloth
        sheet(p, G, cloth, thick=.005, colfn=colfn, layer='cloth')
        for i in range(n):                               # crochet edge along the hem
            a, b = np.array(pt(i, 0.0)), np.array(pt(i + 1, 0.0)); m = (a + b) / 2 + (0, -.040, 0)
            f = [a, b, b + (a - b) * .2 + (0, -.028, 0), m, a + (b - a) * .2 + (0, -.028, 0)]
            f = [f[0], f[4], f[3], f[2], f[1]]
            p.tri_soup([[v + (0, 0, .001) for v in f], [v - (0, 0, .001) for v in f][::-1]], LACE, **CF)
        for j in range(len(ys) - 1):                     # and up the inner edge
            a, b = np.array(pt(0, ys[j])), np.array(pt(0, ys[j + 1])); k = max(1, int(round((ys[j + 1] - ys[j]) / .08)))
            for t in range(k):
                q0, q1 = a + (b - a) * t / k, a + (b - a) * (t + 1) / k
                m = (q0 + q1) / 2 + (-s * .024, 0, 0)
                f = [q0, m, q1] if s < 0 else [q1, m, q0]
                p.tri_soup([[v + (0, 0, .004) for v in f], [v + (0, 0, .002) for v in f][::-1]], LACE, **CF)
        # tie back and tassel
        ring = [(s * (.5585 + .085 * math.cos(a)), .56 + .012 * math.cos(a) + .0, .068 + .034 * math.sin(a)) for a in [i * math.pi / 5 for i in range(10)]]
        p.tube(ring, .016, RUST, seg=5, closed=True, **CF)
        p.tube([(s * .50, .548, .108), (s * .49, .46, .112)], .004, OCHRE, seg=3, caps=False, **CF)
        p.tube([(s * .49, .47, .112), (s * .488, .40, .113)], [.008, .022], RUST, seg=7, **CF)
        # rings
        for k in range(5):
            x = s * (.07 + k * .135)
            p.tube([(x, top + .012 + .020 * math.cos(a), .075 + .020 * math.sin(a)) for a in [i * math.pi * .4 for i in range(5)]], .004, '#b8934a', seg=3, closed=True, **ME)
    # short valance in front, red, with lace
    n = 24
    def v(i, y):
        x = -.64 + 1.28 * i / n
        z = .108 + .014 * math.sin(i * math.pi / 2.0) * (1.49 - y) / .14
        yy = y if y > 1.4 else y - .030 * abs(math.sin(math.pi * i / 12))
        return (x, yy, z)
    G = [[v(i, y) for y in (1.355, 1.385, 1.41, 1.485)] for i in range(n + 1)]
    sheet(p, G, '#8e2f2a', colfn=lambda i, j: OCHRE if j == 1 else '#8e2f2a', layer='cloth')
    for i in range(n):
        a, b = np.array(v(i, 1.355)), np.array(v(i + 1, 1.355))
        f = [a, (a + b) / 2 + (0, -.032, 0), b]
        p.tri_soup([[q + (0, 0, .002) for q in f], [q for q in f][::-1]], LACE, **CF)

# ------------------------------------------------------------------ kitchen counter with a stone top and basin
def int_counter_kitchen(p):
    c = PAINT; stone = '#b7ac98'; H = .82
    # wooden carcass: plank cupboard on the left, open shelf on the right
    for x in (-.665, .02, .665): p.box(x, 0.0, .285, .05, H - .07, .52, c, bevel=0.008, skip='y', **TW)
    p.box(-.322, .03, .27, .64, .04, .50, tone(c, .8), bevel=0.005, **TW)
    p.box(.342, .03, .27, .60, .04, .52, tone(c, .9), bevel=0.006, **TW)
    p.box(.342, .40, .26, .60, .035, .50, c, bevel=0.006, **TW)
    p.box(0, H - .14, .535, 1.33, .07, .03, tone(c, .9), bevel=0.008, **TW)
    quad(p, (-.67, 0, .015), (.67, 0, .015), (.67, H - .07, .015), (-.67, H - .07, .015), tone(c, .55), **TW)
    back_face(p, -.69, .69, 0, H - .07, tone(c, .7), z=.003, **TW)
    for x in (-.485, -.160):                             # two ledged plank doors
        for k in range(3): p.board(x + (k - 1) * .104, .075, .515, .102, .60, .024, c, wobble=.001, shade=.1, **TW)
        for y in (.14, .56):
            p.box(x, y, .534, .30, .055, .016, tone(c, .85), bevel=0.005, skip='z', **TW)
            for dx in (-.10, 0, .10): peg(p, x + dx, y + .027, .543, IRON, .007, **ME)
        knob(p, x + (.11 if x < -.3 else -.11), .40, .532, IRON, .018)
    # stone top with a round hole for the basin
    hole = [(-.30 + .185 * math.cos(a), -.30 + .185 * math.sin(a)) for a in [i * math.pi / 8 for i in range(16)]]
    with p.at((0, H - .035, 0), rx=-90):                 # local y runs to the back
        p.extrude([(-.72, -.60), (.72, -.60), (.72, -.012), (-.72, -.012)], .07, stone, bevel=0.012, holes=(hole,), layer='rock')
    with p.at((-.30, 0, .30)):
        p.lathe([(.205, H), (.196, H + .012), (.180, H + .008), (.165, H - .05), (.120, H - .105), (.001, H - .115)], COPPER, seg=16, layer='metal', smooth_angle=50)
        p.lathe([(.030, H - .112), (.001, H - .110)], DARK, seg=10, layer='metal')
    # back splash and a spout shelf
    p.box(0, H, .028, 1.44, .20, .05, tone(stone, .9), bevel=0.012, layer='rock')
    xprism(p, [(0, H + .20), (.115, H + .20), (.125, H + .213), (.115, H + .228), (0, H + .228)], -.72, .72, c, **TW)
    # ewer for washing, soap, jars and a board
    y = H
    vessel(p, -.58, y, .17, EWER, COPPER, seg=10, k=1.45); spout_handle(p, -.58, y, .17, COPPER, 1.45)
    soft(p, -.56, y, .47, .085, .035, .055, .016, '#b9b476', skip='y')
    jar = [(.001, 0), (.055, 0), (.085, .05), (.090, .12), (.062, .175), (.045, .19), (.052, .215), (.040, .215), (.001, .205)]
    vessel(p, .14, y, .16, jar, CLAY, seg=9, layer='mud')
    vessel(p, .34, y, .15, jar, '#4f7a62', seg=9, layer='flat', k=.82)
    with p.at((.14, y + .215, .16)): p.lathe([(.001, 0), (.046, 0), (.040, .014), (.012, .020), (.015, .034), (.001, .038)], OAK, seg=9, layer='wood')
    p.box(.47, y, .40, .28, .025, .20, '#b08a58', bevel=0.008, **FW)
    for x, z, col in ((.42, .39, '#d9d0b8'), (.50, .43, '#a83224'), (.54, .37, '#c9702a')):
        p.ellipsoid((x, y + .052, z), (.032, .030, .032), col, seg=6, rings=4)
    vessel(p, .60, y, .15, [(.001, 0), (.045, 0), (.055, .14), (.046, .14), (.001, .13)], OAK, seg=10, layer='wood')
    for dx, dz, lean in ((-.02, 0, -.05), (.015, .015, .04), (.01, -.02, .0)):
        p.tube([(.60 + dx, y + .10, .15 + dz), (.60 + dx + lean, y + .30, .15 + dz)], .007, '#a87844', seg=5, **FW)
        p.ellipsoid((.60 + dx + lean, y + .32, .15 + dz), (.022, .034, .008), '#a87844', seg=6, rings=4, layer='wood')
    for x, k, col in ((-.40, 1.0, TINNED), (-.22, .9, COPPER)):
        vessel(p, x, H + .228, .06, BOWL, col, seg=8, k=k * .9)
    vessel(p, .02, H + .228, .06, JUG, COPPER, seg=10, k=.85)
    # things on the open shelf
    vessel(p, .22, .435, .28, [(.001, 0), (.10, 0), (.135, .07), (.135, .15), (.150, .165), (.120, .17), (.001, .15)], COPPER, seg=11)
    vessel(p, .49, .435, .27, jar, CLAY, seg=10, layer='mud', k=1.15)
    vessel(p, .22, .07, .27, jar, '#8a4a30', seg=10, layer='mud', k=1.45)
    soft(p, .48, .07, .28, .24, .24, .30, .08, '#bda57a', skip='y', **CF)
    lace(p, .045, .64, .40, .035, .522, 7, **CF)

# ------------------------------------------------------------------ chest of drawers (konsol)
def int_dresser(p):
    c = PAINT; H = .84
    for s in (-1, 1):
        for z in (.07, .44): turned(p, s * .50, 0, z, .12, .038, tone(c, .85), **TW)
    p.box(0, .11, .255, 1.08, H - .15, .47, c, bevel=0.01, **TW)
    p.box(0, .11, .26, 1.12, .045, .50, tone(c, .9), bevel=0.012, **TW)
    apron = [(-.46, .112), (-.38, .09), (-.20, .105), (-.08, .075), (0, .065), (.08, .075), (.20, .105), (.38, .09), (.46, .112)]
    with p.at((0, 0, .475)): p.extrude(apron, .022, c, bevel=0.005, **TW)
    xprism(p, [(0, H - .045), (.50, H - .045), (.545, H - .015), (.545, H), (.525, H + .012), (0, H + .012)], -.58, .58, c, smooth=20, **TW)
    def drawer(x, y, w, h, kind):
        p.box(x, y, .493, w, h, .018, tone(c, .95), bevel=0.006, skip='z', **TW)
        panel(p, x, y + .025, w - .07, h - .05, .501, c, carve=kind, **TW)
    for s in (-1, 1):
        drawer(s * .26, .585, .50, .18, None)
        knob(p, s * .26, .675, .522, BRASS, .020)
    for y in (.175, .38):
        drawer(0, y, 1.02, .19, None)
        for s in (-1, 1):
            with p.at((s * .28, y + .095, .523)):
                p.tube([(-.05, 0, 0), (-.035, -.028, .016), (.035, -.028, .016), (.05, 0, 0)], .006, BRASS, seg=5, **ME)
                for x in (-.05, .05): peg(p, x, 0, -.002, BRASS, .014, **ME)
        peg(p, 0, y + .095, .524, BRASS, .016, **ME)
    # lace cloth: over the top and down the front as a point
    T = H + .012
    p.box(0, T, .29, .86, .004, .44, LACE, bevel=0.001, skip='y', **CF)
    quad(p, (-.43, T + .004, .51), (-.43, T + .004, .551), (.43, T + .004, .551), (.43, T + .004, .51), LACE, **CF)
    lace(p, -.43, .43, T + .004, .075, .551, 8, **CF)
    for i in range(8):
        x = -.43 + (i + .5) * .1075
        quad(p, (x, T - .040, .5525), (x + .015, T - .025, .5525), (x, T - .010, .5525), (x - .015, T - .025, .5525), tone(c, .8), **TW)
    for s in (-1, 1):
        with p.at((s * .43, 0, 0), ry=s * 90):
            a, b = (-.51, -.07) if s > 0 else (.07, .51)
            lace(p, a, b, T + .004, .05, .001, 6, **CF)
    y = T + .004
    vessel(p, -.30, y, .24, [(.001, 0), (.045, 0), (.070, .06), (.055, .12), (.025, .16), (.028, .20), (.045, .22), (.036, .22), (.001, .20)], '#2f5f8a', seg=12, layer='flat')
    r = p.rng
    for i in range(6):
        a = i * 1.05; tx, tz = -.30 + .075 * math.cos(a), .24 + .055 * math.sin(a); ty = y + r.uniform(.31, .39)
        p.tube([(-.30, y + .20, .24), (tx, ty, tz)], .0035, '#4f6b34', seg=3, caps=False)
        p.ellipsoid((tx, ty, tz), (.028, .022, .028), ('#b8323a', '#d8647a', '#e8e0d0')[i % 3], seg=7, rings=4, noise=.18)
        for s in (-1, 1): p.leaf((tx * .5 - .15, ty - .06, tz * .5 + .12), (s, .5, .2), (0, 1, 0), .06, .028, '#557038')
    with p.at((.02, y, .17), rx=-10):                     # framed photograph
        p.box(0, 0, 0, .22, .28, .018, '#b8934a', bevel=0.006, **ME)
        quad(p, (-.085, .025, .0095), (.085, .025, .0095), (.085, .255, .0095), (-.085, .255, .0095), '#c9bb9a')
        p.tri_soup([[(-.065, .045, .0102), (.065, .045, .0102), (.045, .10, .0102), (-.045, .10, .0102)]], '#4a3c30')
        p.tri_soup([[(.030 * math.cos(i * math.pi / 5), .145 + .038 * math.sin(i * math.pi / 5), .0102) for i in range(10)]], '#6a5440')
    for x, k, col in ((.27, 1.0, '#a8b86a'), (.37, .75, '#d9c060')):
        vessel(p, x, y, .26, [(.001, 0), (.036, 0), (.038, .11), (.014, .135), (.013, .16)], col, seg=8, layer='flat', k=k)
        vessel(p, x, y + .16 * k, .26, [(.016, 0), (.016, .022), (.001, .026)], BRASS, seg=8, k=k)
    vessel(p, .30, y, .40, [(.001, 0), (.030, 0), (.075, .030), (.066, .030), (.001, .012)], COPPER, seg=12)

# ------------------------------------------------------------------ valve radio on a small stand
def int_radio(p):
    c = WALNUT; H = .66
    for s in (-1, 1):
        for z in (.07, .35):
            turned(p, s * .255, 0, z, H - .09, .030, c, **FW)
            p.box(s * .255, H - .09, z, .052, .07, .052, c, bevel=0.007, **FW)
    for z in (.07, .35): p.box(0, H - .085, z, .47, .06, .022, tone(c, .9), bevel=0.005, **FW)
    for s in (-1, 1): p.box(s * .255, H - .085, .21, .022, .06, .24, tone(c, .9), bevel=0.005, **FW)
    p.box(0, .17, .21, .52, .022, .30, tone(c, .95), bevel=0.006, **FW)
    p.box(0, H - .025, .21, .62, .035, .42, c, bevel=0.012, **FW)
    # books on the lower board
    for i, (w, col) in enumerate(((.20, '#6a2f2a'), (.19, '#2f4a3a'), (.17, '#31406a'))):
        soft(p, -.08 + i * .008, .192 + i * .038, .21, w, .038, .15, .006, col)
        quad(p, (-.08 + i * .008 - w / 2 + .01, .197 + i * .038, .2855), (-.08 + i * .008 + w / 2 - .01, .197 + i * .038, .2855), (-.08 + i * .008 + w / 2 - .01, .225 + i * .038, .2855), (-.08 + i * .008 - w / 2 + .01, .225 + i * .038, .2855), '#e0d6bc')
    T = H + .01
    p.box(0, T, .235, .52, .004, .36, LACE, bevel=0.001, skip='y', **CF)
    quad(p, (-.26, T + .004, .415), (-.26, T + .004, .428), (.26, T + .004, .428), (.26, T + .004, .415), LACE, **CF)
    lace(p, -.26, .26, T + .004, .085, .428, 5, **CF)
    y = T + .004
    # cabinet with a rounded top
    body = [(-.23, y + .012), (.23, y + .012), (.23, y + .21)] + [(.23 - .085 * (1 - math.cos(a)), y + .21 + .085 * math.sin(a)) for a in [i * math.pi / 10 for i in range(1, 6)]]
    body += [(-.23 + .085 * (1 - math.cos(a)), y + .21 + .085 * math.sin(a)) for a in [i * math.pi / 10 for i in range(5, 0, -1)]] + [(-.23, y + .21)]
    with p.at((0, 0, .20)): p.extrude(body, .20, '#7a4526', bevel=0.014, **FW)
    for s in (-1, 1): p.box(s * .17, y, .20, .05, .012, .16, DARK, bevel=0.003, **FW)
    f = .301
    # speaker cloth and its bars
    cloth = [(-.17, y + .135), (.17, y + .135), (.17, y + .21)] + [(x, yy) for x, yy in arch_points(.34, y + .21, .06, 10)[::-1][1:-1]] + [(-.17, y + .21)]
    p.tri_soup([[(x, yy, f) for x, yy in cloth]], '#c9ad77', layer='cloth')
    p.tube([(x, yy, f + .002) for x, yy in cloth] + [(cloth[0][0], cloth[0][1], f + .002)], .007, '#c9a25a', seg=5, **ME)
    for x in (-.10, -.05, 0, .05, .10):
        p.box(x, y + .138, f + .004, .012, .105 + .022 * (1 - (x / .12) ** 2), .008, '#5a321c', bevel=0.003, skip='z', **FW)
    # dial and knobs
    p.box(0, y + .045, f, .25, .066, .008, '#c9a25a', bevel=0.003, skip='z', **ME)
    quad(p, (-.112, y + .054, f + .0045), (.112, y + .054, f + .0045), (.112, y + .102, f + .0045), (-.112, y + .102, f + .0045), '#e8b95a', flags=EMIT, ao=False)
    for i in range(11):
        x = -.095 + i * .019
        quad(p, (x - .0015, y + .080, f + .0052), (x + .0015, y + .080, f + .0052), (x + .0015, y + (.096 if i % 5 == 0 else .090), f + .0052), (x - .0015, y + (.096 if i % 5 == 0 else .090), f + .0052), '#3a2a18', ao=False)
    quad(p, (.028, y + .056, f + .006), (.033, y + .056, f + .006), (.033, y + .100, f + .006), (.028, y + .100, f + .006), '#b02818', ao=False)
    for s in (-1, 1):
        with p.at((s * .175, y + .076, f - .004), rx=90):
            p.lathe([(.030, 0), (.030, .012), (.022, .018), (.020, .030), (.001, .033)], '#2a1c14', seg=12)
            p.lathe([(.010, .0325), (.001, .035)], BRASS, seg=8, layer='metal')
    p.box(0, y + .272, f - .004, .07, .012, .006, BRASS, bevel=0.002, skip='z', **ME)

# ------------------------------------------------------------------ gas lamp on a wall bracket
def int_lamp_wall(p):
    c = WALNUT
    plate = [(-.05, .03), (0, 0), (.05, .03), (.065, .10), (.045, .16), (.07, .24), (.045, .31), (0, .34), (-.045, .31), (-.07, .24), (-.045, .16), (-.065, .10)]
    with p.at((0, 0, .011)): p.extrude(plate, .022, c, bevel=0.006, **FW)
    rosette(p, 0, .10, .022, .036, '#8a5c36', 8, .008, **FW)
    for y in (.035, .305): peg(p, 0, y, .022, IRON, .008, **ME)
    # tin reflector behind the flame
    with p.at((0, .325, .030), rx=90):
        p.lathe([(.001, -.008), (.038, -.006), (.075, .004), (.092, .022), (.086, .024), (.070, .012), (.001, .004)], '#c6c0ae', seg=18, layer='metal')
    for i in range(12):
        a = i * math.pi / 6
        p.tri_soup([[(0, .325, .040), (.064 * math.cos(a - .13), .325 + .064 * math.sin(a - .13), .042), (.064 * math.cos(a + .13), .325 + .064 * math.sin(a + .13), .042)]], '#e8e2d0', **ME)
    # scroll arm and cradle ring
    arm, _ = spline([(0, .06, .022), (0, .045, .07), (0, .08, .12), (0, .16, .13), (0, .195, .13)], [0] * 5, 3)
    p.tube(arm, .007, IRON, seg=6, **ME)
    curl, _ = spline([(0, .14, .022), (0, .12, .055), (0, .085, .065), (0, .075, .042), (0, .095, .040)], [0] * 5, 3)
    p.tube(curl, .0055, IRON, seg=5, **ME)
    z = .13
    with p.at((0, 0, z)):
        p.lathe([(.001, .188), (.025, .19), (.040, .200), (.040, .206), (.028, .206)], IRON, seg=10, layer='metal')
        p.lathe([(.028, .204), (.052, .220), (.055, .240), (.040, .262), (.020, .270), (.020, .280), (.033, .286), (.031, .303), (.022, .306)], BRASS, seg=12, layer='metal')
    prof = [(.022, .306), (.038, .330), (.040, .352), (.027, .384), (.018, .414), (.019, .478)]
    for rad, y in ((.023, .307), (.020, .478)):
        p.tube([(rad * math.sin(i * math.pi / 4), y, z + rad * math.cos(i * math.pi / 4)) for i in range(8)], .002, '#cfd9d6', seg=3, closed=True)
    for deg, r in ((75, .0016), (-75, .0016), (25, .0008)):
        a = math.radians(deg)
        p.tube([(rad * math.sin(a), y, z + rad * math.cos(a)) for rad, y in prof], r, '#cfd9d6', seg=3, caps=False)
    with p.at((0, 0, z)): p.lathe([(.001, .303), (.009, .304), (.008, .318), (.001, .319)], '#3a342c', seg=6)
    blade(p, [(0, .316, z), (0, .343, z), (0, .388, z)], [.010, .027, .002], '#ffa830', face=(0, 0, 1), thick=.009, smooth=3, flags=EMIT, ao=False)
    blade(p, [(0, .318, z + .010), (0, .335, z + .011), (0, .357, z + .007)], [.006, .012, .001], '#ffe08a', face=(0, 0, 1), thick=.003, smooth=2, flags=EMIT, ao=False)

# ------------------------------------------------------------------ kilim in indigo, stepped medallions
def int_kilim_blue(p):
    nx, nz = 32, 48; w, L = 1.60, 2.30; r = p.rng
    navy, red, cream, gold, sage = '#25345c', '#9a3c28', '#ddd2b4', '#c08c32', '#5d7a62'
    def cell(i, j):
        u = abs(i - (nx - 1) / 2); v = j - (nz - 1) / 2
        ex, ez = min(i, nx - 1 - i), min(j, nz - 1 - j); e = min(ex, ez)
        if e == 0: return navy
        if e in (1, 2): return cream if ((i + j) // 2) % 2 else red
        if e == 3: return navy
        if e == 4: return gold
        best = 99
        for cz in (-13, 0, 13):                          # three hooked medallions
            d = int(u // 2) * 2 + abs(v - cz)
            best = min(best, d)
        if best < 2: return gold
        if best < 4: return navy
        if best < 7: return cream
        if best < 9: return red
        if best < 11: return navy
        d2 = abs(u - 9.5) + min(abs(v - 6.5), abs(v + 6.5))
        if d2 < 2: return cream
        if d2 < 3.5: return gold
        return sage if best < 12 else red
    def P(i, j):
        x = -w / 2 + w * i / nx; z = -L / 2 + L * j / nz
        return (x + .004 * math.sin(z * 9), .010, z)
    for j in range(nz):
        i = 0
        while i < nx:
            col = cell(i, j); k = i + 1
            while k < nx and cell(k, j) == col: k += 1
            quad(p, P(i, j), P(i, j + 1), P(k, j + 1), P(k, j), col, layer='cloth', rand=.4)
            i = k
    edge = [(0, j) for j in range(nz + 1)] + [(i, nz) for i in range(1, nx + 1)] + [(nx, j) for j in range(nz - 1, -1, -1)] + [(i, 0) for i in range(nx - 1, 0, -1)]
    for k in range(len(edge)):
        a, b = np.array(P(*edge[k])), np.array(P(*edge[(k + 1) % len(edge)]))
        q = [a, (a[0], 0.0, a[2]), (b[0], 0.0, b[2]), b]
        if np.dot(np.cross(np.subtract(q[1], q[0]), np.subtract(q[2], q[0])), (a[0] + b[0], 0, a[2] + b[2])) < 0: q = q[::-1]
        quad(p, *q, navy, **CF)
    for j, s in ((0, -1), (nz, 1)):                      # knotted fringe
        for i in range(nx):
            a, b = np.array(P(i, j)), np.array(P(i + 1, j))
            d = r.uniform(-.012, .012); ln = r.uniform(.055, .072)
            f = [a + (.008, 0, 0), b - (.008, 0, 0), (a + b) / 2 + (d, -.008, s * ln)]
            p.tri_soup([f if s < 0 else f[::-1]], cream, **CF)

# ------------------------------------------------------------------ leather pouf
def int_pouf(p):
    leather = ('#8a4a26', '#a3602f'); gold = '#c99a4a'
    prof = [(.19, .004), (.245, .045), (.265, .130), (.255, .215), (.215, .272), (.205, .282)]
    for i in range(8):
        col = leather[i % 2]
        p.lathe(prof, col, seg=4, arc=45, start=i * 45, layer='cloth', smooth_angle=60)
        p.lathe([(.205, .282), (.15, .308), (.07, .322), (.001, .326)], leather[(i + 1) % 2], seg=4, arc=45, start=i * 45, layer='cloth', smooth_angle=60)
        a = math.radians(i * 45)
        line = [(r * math.sin(a), y, r * math.cos(a)) for r, y in prof + [(.15, .309), (.07, .323), (.03, .326)]]
        p.tube(line, .006, gold, seg=4, caps=False, layer='cloth')
        # tooled diamond on each side panel
        b = a + math.radians(22.5)
        def at(r, y, da): return (r * math.sin(b + da), y, r * math.cos(b + da))
        R = .2625
        for f, col2 in (([at(R, .075, 0), at(R + .003, .14, .17), at(R, .205, 0), at(R + .003, .14, -.17)], CREAM),
                        ([at(R + .004, .11, 0), at(R + .006, .14, .08), at(R + .004, .172, 0), at(R + .006, .14, -.08)], INDIGO if i % 2 else RUST)):
            c0 = at(R + (.006 if col2 == CREAM else .009), .14, 0)
            for k in range(4):
                t = [f[k], f[(k + 1) % 4], c0]
                n = np.cross(np.subtract(t[1], t[0]), np.subtract(t[2], t[0]))
                if np.dot(n, (math.sin(b), 0, math.cos(b))) < 0: t = t[::-1]
                p.tri_soup([t], col2, **CF)
    for y, r in ((.047, .247), (.273, .217)):
        p.tube([(r * math.sin(i * math.pi / 16), y, r * math.cos(i * math.pi / 16)) for i in range(32)], .007, gold, seg=4, closed=True, layer='cloth')
    p.lathe([(.001, 0), (.19, .004)], '#5a2f18', seg=32, layer='cloth')
    for k, (rad, col, y) in enumerate(((.13, CREAM, .318), (.085, RUST, .3235), (.04, INDIGO, .3285))):
        for i in range(8):
            a = math.radians(i * 45 + 22.5)
            def at(r, da, yy): return (r * math.sin(a + da), yy, r * math.cos(a + da))
            p.tri_soup([[(0, .3275 + k * .0022, 0), at(rad * .5, -.39, y + .002), at(rad, 0, y - .004)]], col, **CF)
            p.tri_soup([[(0, .3275 + k * .0022, 0), at(rad, 0, y - .004), at(rad * .5, .39, y + .002)]], col, **CF)
    p.ellipsoid((0, .332, 0), (.022, .012, .022), gold, seg=8, rings=4, layer='cloth')

# ------------------------------------------------------------------ spinning wheel (cikrik)
def int_spinning_wheel(p):
    c = PAINT; wx, wy, R = -.20, .46, .30
    # plank base on short splayed legs
    p.box(.07, .11, 0, 1.00, .05, .15, c, bevel=0.012, **TW)
    for x in (-.37, .51):
        for s in (-1, 1):
            post(p, x + (.04 if x > 0 else -.04), s * .14, 0.0, .115, .034, .044, tone(c, .85), x1=x, z1=s * .045, **TW)
    # the two posts of the wheel
    for s in (-1, 1):
        post(p, wx, s * .085, .14, wy + .06, .06, .045, c, **TW)
        turned(p, wx, wy + .058, s * .085, .06, .024, c, seg=7, **TW)
    # wheel: two rims, spokes and the zigzag cord that carries the belt
    for s in (-1, 1):
        z = s * .042
        p.tube([(wx + R * math.cos(i * math.pi / 14), wy + R * math.sin(i * math.pi / 14), z) for i in range(28)], .012, c, seg=5, closed=True, **TW)
        for i in range(6):
            a = i * math.pi / 3 + (s > 0) * math.pi / 6
            p.tube([(wx + .04 * math.cos(a), wy + .04 * math.sin(a), z), (wx + R * math.cos(a), wy + R * math.sin(a), z)], [.014, .009], c, seg=5, caps=False, **TW)
    zig = [(wx + (R + .010) * math.cos(i * math.pi / 14), wy + (R + .010) * math.sin(i * math.pi / 14), .042 if i % 2 else -.042) for i in range(28)]
    p.tube(zig, .0028, '#d9cfb4', seg=3, closed=True, layer='cloth')
    p.tube([(wx, wy, -.115), (wx, wy, .125)], .012, IRON, seg=6, **ME)
    with p.at((wx, wy, -.052), rx=90): p.lathe([(.001, 0), (.052, 0), (.042, .035), (.042, .069), (.052, .104), (.001, .104)], tone(c, .85), seg=10, **TW)
    p.tube([(wx, wy, .122), (wx + .075, wy - .055, .124)], .009, IRON, seg=5, **ME)
    p.tube([(wx + .075, wy - .055, .120), (wx + .075, wy - .055, .185)], .016, c, seg=7, **TW)
    # spindle head
    hx, hy = .46, .33
    for s in (-1, 1):
        post(p, hx, s * .055, .14, hy + .05, .044, .032, c, **TW)
    p.tube([(hx, hy, -.075), (hx, hy, .075)], .006, IRON, seg=5, **ME)
    p.tube([(hx, hy, .06), (hx, hy, .21)], [.005, .0015], IRON, seg=5, **ME)
    with p.at((hx, hy, -.016), rx=90): p.lathe([(.001, 0), (.028, 0), (.018, .016), (.028, .032), (.001, .032)], tone(c, .8), seg=10, **TW)
    with p.at((hx, hy, .07), rx=90):
        p.lathe([(.010, 0), (.040, .020), (.036, .055), (.012, .105), (.005, .11)], '#e4dcc4', seg=12, layer='cloth', smooth_angle=60)
    # drive cord from the rim to the pulley
    dx, dy = hx - wx, hy - wy; D = math.hypot(dx, dy); base = math.atan2(dy, dx); off = math.acos((R - .02) / D)
    for s in (-1, 1):
        a = base + s * off
        p.tube([(wx + (R + .012) * math.cos(a), wy + (R + .012) * math.sin(a), 0), (hx + .020 * math.cos(a), hy + .020 * math.sin(a), 0)], .0028, '#d9cfb4', seg=3, caps=False, layer='cloth')
    # wool balls on the base
    for x, col in ((.14, '#a2332a'), (.24, '#2e3a6b')):
        p.ellipsoid((x, .205, .015), (.048, .046, .048), col, seg=10, rings=7, layer='cloth')
        for a in (0, 62, 118):
            with p.at((x, .205, .015), ry=a, rz=30):
                p.tube([(.050 * math.cos(i * math.pi / 6), .048 * math.sin(i * math.pi / 6), 0) for i in range(12)], .0025, tone(col, 1.3), seg=3, closed=True, layer='cloth')

# ------------------------------------------------------------------ folding book stand (rahle) with an open book
def _rahle(p):
    c = PAINT; A = 38.0; t = .030
    ca, sa = math.cos(math.radians(A)), math.sin(math.radians(A))
    half = .27                                            # length of a board each side of the crossing
    cy = half * ca + .012
    for s in (-1, 1):                                     # two boards crossing: s = side the top leans to
        with p.at((0, cy, 0), rx=s * A):
            out = [(-.19, -half), (-.11, -half), (-.085, -half + .055), (-.035, -half + .08), (0, -half + .12), (.035, -half + .08), (.085, -half + .055), (.11, -half),
                   (.19, -half), (.175, -.08), (.19, .0), (.175, .08), (.19, half - .03), (.16, half), (-.16, half), (-.19, half - .03), (-.175, .08), (-.19, 0), (-.175, -.08)]
            hole = [(0, -.105), (.07, -.06), (0, -.018), (-.07, -.06)]
            if s > 0: p.extrude(out, t, c, bevel=0.007, holes=(hole,), **TW)
            else: p.extrude([(x * .985, y) for x, y in out], t * .96, tone(c, .9), bevel=0.007, holes=(hole,), **TW)
            face = t / 2
            for zz, ry in ((face, 0), (-face, 180)):
                with p.at((0, 0, 0), ry=ry):
                    rosette(p, 0, .10, face - .001, .048, c, 8, .009, **TW)
                    for x in (-.14, .14): p.tube([(x, -.20, face), (x * .93, 0, face), (x, .20, face)], .0055, tone(c, .8), seg=4, **TW)
    p.tube([(-.20, cy, 0), (.20, cy, 0)], .010, DARK, seg=6, **FW)
    # the book lies in the V: two leaves, each following its board
    cover, pages = '#2f4a38', '#eee4c8'
    for s in (-1, 1):
        d = np.array((0, ca, s * sa)); n = np.array((0, sa, -s * ca))          # up the board, out of the V
        o = np.array((0, cy, 0)) + n * (t / 2 + .002)
        def at(x, u, h): return o + d * u + n * h + np.array((x, 0, 0))
        def slab(x0, x1, u0, u1, h0, h1, col):
            v = [[at(x, u, h) for x, u in ((x0, u0), (x1, u0), (x1, u1), (x0, u1))] for h in (h0, h1)]
            faces = [v[1], v[0][::-1]] + [[v[0][i], v[0][(i + 1) % 4], v[1][(i + 1) % 4], v[1][i]] for i in range(4)]
            m = sum((q for f in v for q in f), np.zeros(3)) / 8
            out = []
            for f in faces:
                fn = np.cross(f[1] - f[0], f[2] - f[0]); fc = sum(f, np.zeros(3)) / len(f)
                out.append(f if np.dot(fn, fc - m) > 0 else f[::-1])
            p.tri_soup(out, col)
        slab(-.17, .17, .022, .255, 0, .010, cover)
        slab(-.158, .158, .030, .243, .010, .030, pages)
        def lay(x0, x1, u0, u1, h, col):
            f = [at(x0, u0, h), at(x1, u0, h), at(x1, u1, h), at(x0, u1, h)]
            if np.dot(np.cross(f[1] - f[0], f[2] - f[0]), n) < 0: f = f[::-1]
            p.tri_soup([f], col, ao=False)
        for x0, x1, u0, u1 in ((-.138, .138, .048, .052), (-.138, .138, .222, .226), (-.138, -.134, .052, .222), (.134, .138, .052, .222)):
            lay(x0, x1, u0, u1, .0308, '#b8934a')
        for i in range(9):
            x = -.108 + i * .027
            lay(x, x + .009, .068, .204 - (.05 if i == (8 if s < 0 else 3) else 0), .0308, '#5a4a38')
        if s < 0: lay(-.142, -.130, .022, .252, .0314, '#a2332a')       # the ribbon marker

def int_rahle(p):
    with p.at(ry=90): _rahle(p)

def _moved(f, t):
    """sets the mesh on its pivot: centred on the floor, lowest point at y = 0"""
    def g(p):
        with p.at(t): f(p)
    g.__name__ = f.__name__
    return g

SHIFT = dict(int_chair_wood=(0, 0, .021), int_tray_table=(0, -.004, 0), int_shelf_copper=(0, .007, 0), int_curtain=(0, .04, 0),
             int_spinning_wheel=(-.029, 0, -.027), int_rahle=(0, -.007, 0))

PARTS = {f.__name__: f for f in (int_divan_2m, int_sedir_blue_1m, int_table_wood, int_chair_wood, int_tray_table, int_cradle, int_mirror_wall,
                                 int_clock_wall, int_shelf_copper, int_curtain, int_counter_kitchen, int_dresser, int_radio, int_lamp_wall,
                                 int_kilim_blue, int_pouf, int_spinning_wheel, int_rahle)}
PARTS.update({k: _moved(PARTS[k], t) for k, t in SHIFT.items()})
