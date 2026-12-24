"""projections, structure, roof pieces. Pivots: 'wall' = bottom centre on the wall face (z=0), 'floor' = bottom centre."""
import math
import numpy as np
from kitlib import Part, hexc, norm, M, arch_points, SHELTERED, LAYER
from parts_openings import PAINT, IRON, DARK, STONE, W

WOOD = '#7a5a40'          # untinted, weathered softwood
OLD = '#6e5a48'
CLAY = ('#a9573a', '#9b4c33', '#b4654a', '#8f4a36', '#a76148')
LIME = dict(layer='lime')
PL = dict(layer='lime', tint=1)        # plaster chimneys take the house plaster colour
PWHITE = '#f0ede6'
ASH = dict(layer='ashlar')
FE = dict(layer='metal')
SOOT = '#3a302a'

def shade(c, k):
    c = hexc(c) if isinstance(c, str) else c
    return tuple(max(0, min(1, v * k)) for v in c)

def bezier(pts, n):
    out = []
    for i in range(n + 1):
        t = i / n; q = [list(p) for p in pts]
        while len(q) > 1: q = [[(1 - t) * a[k] + t * b[k] for k in range(2)] for a, b in zip(q, q[1:])]
        out.append(tuple(q[0]))
    return out

def uv_scale(p, start, k):
    """zoom the scan on a single stone so it shows grain, not a whole wall"""
    for v in p.V[start:]: v[2] = (v[2][0] * k, v[2][1] * k)

# ---------------------------------------------------------------- loft helpers (candidates for kitlib)
def extrude(p, *a, **kw):
    """p.extrude as ONE piece of material: kitlib gives every face its own texture shift, which reads as patches"""
    start = len(p.V); p.extrude(*a, **kw)
    one = p.rng2.random()
    for v in p.V[start:]: v[8] = one

def loft(p, rings, c, smooth=False, caps=(True, True), cap_c=None, **kw):
    """skin consecutive rings (lists of N 3D points). u = length along the loft (wood grain), v = around.
    c: colour, or fn(ring index, point index) -> colour."""
    R = [np.array(r, float) for r in rings]; n = len(R[0]); m = len(R)
    if kw.get('rand') is None: kw['rand'] = p.rng2.random()          # one stone / log = one texture shift
    ctr = [r.mean(0) for r in R]
    e = R[0][1] - R[0][0]; nn = np.cross(e, R[1][0] - R[0][0])
    if np.dot(nn, (R[0][0] + R[0][1]) / 2 - ctr[0]) < 0: R = [r[::-1] for r in R]
    L = np.zeros((m, n))
    for i in range(1, m): L[i] = L[i - 1] + np.linalg.norm(R[i] - R[i - 1], axis=1)
    big = max(R, key=lambda r: np.linalg.norm(r - r.mean(0), axis=1).sum())
    per = [0.0]
    for j in range(n): per.append(per[-1] + float(np.linalg.norm(big[(j + 1) % n] - big[j])))
    col = c if callable(c) else (lambda i, j: hexc(c) if isinstance(c, str) else c)
    FN = np.zeros((m - 1, n, 3))
    for i in range(m - 1):
        for j in range(n):
            a, b, d, e = R[i][j], R[i][(j + 1) % n], R[i + 1][(j + 1) % n], R[i + 1][j]
            FN[i, j] = norm(np.cross(d - a, e - b))
    if smooth:
        P, N, UV, C, T = [], [], [], [], []
        for i in range(m):
            for j in range(n + 1):
                k = j % n; s = np.zeros(3)
                for ii in (i - 1, i):
                    if 0 <= ii < m - 1: s += FN[ii, k] + FN[ii, k - 1]
                P.append(R[i][k]); N.append(norm(s)); UV.append((L[i, k], per[j])); C.append(col(i, k))
        w = n + 1
        for i in range(m - 1):
            for j in range(n):
                a = i * w + j; T += [(a, a + 1, a + w + 1), (a, a + w + 1, a + w)]
        p.add(P, N, UV, T, C, **kw)
    else:
        for i in range(m - 1):
            for j in range(n):
                k = (j + 1) % n
                P = [R[i][j], R[i][k], R[i + 1][k], R[i + 1][j]]
                if np.linalg.norm(FN[i, j]) < .5: continue
                p.add(P, [FN[i, j]] * 4, [(L[i, j], per[j]), (L[i, k], per[j + 1]), (L[i + 1, k], per[j + 1]), (L[i + 1, j], per[j])],
                      [(0, 1, 2), (0, 2, 3)], [col(i, j), col(i, k), col(i + 1, k), col(i + 1, j)], **kw)
    for end, on in ((0, caps[0]), (m - 1, caps[1])):
        if not on: continue
        r = R[end] if end else R[end][::-1]
        nrm = np.zeros(3)
        for j in range(n): nrm += np.cross(r[j], r[(j + 1) % n])
        nrm = norm(nrm)
        u = norm(r[0] - r.mean(0)); v = np.cross(nrm, u)
        cc = cap_c if cap_c is not None else col(end, 0)
        P = list(r); UV = [(float(np.dot(q, u)), float(np.dot(q, v))) for q in P]
        p.add(P, [nrm] * n, UV, [(0, j, j + 1) for j in range(1, n - 1)], cc, **kw)

def sq_ring(y, a, b=None, ch=0.012, x=0.0, z=0.0):
    """chamfered rectangle (8 points) around the y axis, half widths a (x) and b (z)"""
    b = a if b is None else b; ch = max(0.0005, min(ch, a * .9, b * .9))
    q = [(-a + ch, b), (a - ch, b), (a, b - ch), (a, -b + ch), (a - ch, -b), (-a + ch, -b), (-a, -b + ch), (-a, b - ch)]
    return [(x + i, y, z + j) for i, j in q]

def round_ring(y, r, n=8, x=0.0, z=0.0, rz=None, start=0.0):
    rz = r if rz is None else rz
    return [(x + r * math.sin(start + 2 * math.pi * j / n), y, z + rz * math.cos(start + 2 * math.pi * j / n)) for j in range(n)]

def frame_of(t, up=(0, 1, 0)):
    t = norm(t); up = np.array(up, float)
    if abs(np.dot(t, up)) > 0.95: up = np.array([1.0, 0, 0]) if abs(t[0]) < .9 else np.array([0, 0, 1.0])
    s = norm(np.cross(up, t)); return s, np.cross(t, s), t

def beam(p, p0, p1, w, h, c, ch=0.012, caps=(True, True), **kw):
    """squared timber from p0 to p1: w sideways, h upright, chamfered edges, grain along it"""
    p0, p1 = np.array(p0, float), np.array(p1, float); s, q, t = frame_of(p1 - p0)
    ch = min(ch, w * .4, h * .4)
    sec = [(-w / 2 + ch, -h / 2), (w / 2 - ch, -h / 2), (w / 2, -h / 2 + ch), (w / 2, h / 2 - ch), (w / 2 - ch, h / 2), (-w / 2 + ch, h / 2), (-w / 2, h / 2 - ch), (-w / 2, -h / 2 + ch)]
    loft(p, [[o + s * a + q * b for a, b in sec] for o in (p0, p1)], c, caps=caps, **kw)

def limb_path(p, pts, radii, c, n=7, squash=1.0, up=(0, 1, 0), wob=0.0, caps=(True, True), smooth=True, **kw):
    """smooth tapered round form along a path: logs, necks, bodies, roots. radii: list; squash scales the upright radius."""
    pts = [np.array(q, float) for q in pts]; rings = []; r = p.rng
    side = None
    for i, o in enumerate(pts):
        t = norm(pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)])
        if side is None: side = frame_of(t, up)[0]
        side = norm(side - t * np.dot(side, t)); q = np.cross(t, side)
        ring = []
        for j in range(n):
            a = 2 * math.pi * j / n; k = 1 + (r.uniform(-wob, wob) if wob else 0)
            ring.append(o + (side * math.cos(a) + q * math.sin(a) * squash) * radii[i] * k)
        rings.append(ring)
    loft(p, rings, c, smooth=smooth, caps=caps, **kw)

def stone(p, x, y, z, w, h, d, c=STONE, j=0.012, bevel=0.022, layer='ashlar', tone=0.1, skip='y', ry=0.0, rz=0.0):
    """one dressed or field stone: corners jittered, own tone"""
    r = p.rng
    k = 1 + r.uniform(-tone, tone)
    with p.at((x, y, z), ry=ry + r.uniform(-j, j) * 100, rz=rz + r.uniform(-j, j) * 60):
        p.box(0, 0, 0, w + r.uniform(-j, j), h + r.uniform(-j, j) * .5, d + r.uniform(-j, j), shade(c, k), bevel=bevel, skip=skip, layer=layer)

def flag_stone(p, x, y, z, a, b, h, c, layer='ashlar', n=8):
    """a flat found stone: irregular outline, soft top edge"""
    r = p.rng
    out = [(math.sin(t) * a * r.uniform(.84, 1.14), math.cos(t) * b * r.uniform(.84, 1.14)) for t in (2 * math.pi * (i + r.uniform(-.25, .25)) / n for i in range(n))]
    lv = lambda yy, k: [(x + u * k, y + yy + r.uniform(-.004, .004), z + v * k) for u, v in out]
    loft(p, [lv(0, .93), lv(h * .35, 1.02), lv(h * .8, .98), lv(h, .84)], c, caps=(True, True), layer=layer)

# ---------------------------------------------------------------- alaturka tiles
def tile_run(p, p0, p1, up, rad, c=None, course=0.26, seg=4, lift=0.018, lip=True):
    """one column of half round cover tiles from the low end p0 to the high end p1; up = surface normal"""
    r = p.rng; p0, p1 = np.array(p0, float), np.array(p1, float); d = p1 - p0; L = float(np.linalg.norm(d))
    if L < 0.04: return
    t = d / L; up = norm(np.array(up, float) - t * np.dot(up, t)); s = norm(np.cross(t, up))
    n = max(1, int(round(L / course))); step = L / n
    for k in range(n):
        col = shade(c or r.choice(CLAY), 1 + r.uniform(-.09, .09))
        a = p0 + t * (step * k); b = p0 + t * min(L, step * (k + 1) + (0.04 if k < n - 1 else 0))
        jit = s * r.uniform(-.006, .006)
        P, N, UV = [], [], []
        for o, rr, h in ((a + jit, rad, lift), (b + jit, rad * .8, 0.0)):
            for j in range(seg + 1):
                th = math.pi * j / seg; nn = -s * math.cos(th) + up * math.sin(th)
                P.append(o + nn * rr + up * h); N.append(nn); UV.append((th * rr, float(np.dot(o - p0, t))))
        m = seg + 1; T = []
        for j in range(seg): T += [(j, m + j, m + j + 1), (j, m + j + 1, j + 1)]
        e1 = P[T[0][1]] - P[T[0][0]]; e2 = P[T[0][2]] - P[T[0][0]]
        if np.dot(np.cross(e1, e2), N[0]) < 0: T = [(x, z, y) for x, y, z in T]
        p.add(P, N, UV, T, col, layer='tile')
        if lip:                                       # the thickness of the tile at its low end
            Q = P[:m] + [a + jit + (P[j] - (a + jit) - up * lift) * .72 + up * lift for j in range(m)]
            T = []
            for j in range(seg):
                for tri in ((j, m + j, m + j + 1), (j, m + j + 1, j + 1)):
                    x, y, z = tri
                    T.append(tri if np.dot(np.cross(Q[y] - Q[x], Q[z] - Q[x]), -t) > 0 else (x, z, y))
            p.add(Q, [-t] * len(Q), [(q[0], q[1]) for q in Q], T, shade(col, .8), layer='tile')

# ================================================================ brackets
def prj_bracket_eliboh(p):
    """eli bogrunde: 0.10 plank, 0.75 out, 0.95 down, S + C scroll outline, turned pendant. pivot wall, y=0 lowest point."""
    o = [(0.0, 0.0), (0.09, 0.0)]
    o += bezier([(0.09, 0.0), (0.20, 0.03), (0.21, 0.17), (0.12, 0.19)], 8)[1:]          # bottom curl
    o += bezier([(0.12, 0.19), (0.20, 0.27), (0.17, 0.50), (0.34, 0.60)], 8)[1:]         # belly of the S
    o += bezier([(0.34, 0.60), (0.52, 0.70), (0.55, 0.56), (0.46, 0.57)], 8)[1:]         # middle curl
    o += bezier([(0.46, 0.57), (0.54, 0.69), (0.62, 0.80), (0.75, 0.82)], 8)[1:]         # sweep to the tip
    o += [(0.75, 0.88), (0.0, 0.88)]
    hole = bezier([(0.07, 0.62), (0.08, 0.80), (0.30, 0.82), (0.29, 0.73)], 7) + bezier([(0.29, 0.73), (0.16, 0.73), (0.13, 0.66), (0.07, 0.62)], 6)[1:-1]
    with p.at((0, 0, 0), ry=-90):                 # local x (out) -> world +z
        extrude(p, o, 0.09, PAINT, bevel=0.014, holes=[hole], **W)
        p.board(0.40, 0.88, 0.0, 0.82, 0.07, 0.13, PAINT, wobble=0, **W)   # head beam
        p.board(0.035, 0.02, 0.0, 0.07, 0.90, 0.12, PAINT, wobble=0, **W)  # wall leg
        for side in (-1, 1):                      # incised scroll line, raised 6 mm
            line = bezier([(0.06, 0.10), (0.10, 0.34), (0.10, 0.52), (0.30, 0.66)], 9)
            p.tube([(x, y, side * 0.047) for x, y in line], 0.011, PAINT, seg=4, **W)
        with p.at((0.70, 0.64, 0)):               # pendant of graded balls
            p.lathe([(0, 0), (.022, .012), (.028, .03), (.012, .05), (.04, .075), (.042, .095), (.016, .118), (.05, .15), (.038, .185), (.02, .19), (.02, .24)], PAINT, seg=10, **W)

def peg(p, pos, axis='x', r=0.016, L=0.02, c=OLD):
    """head of a wooden peg or forged nail"""
    s, q, t = frame_of({'x': (1, 0, 0), 'z': (0, 0, 1), '-x': (-1, 0, 0), '-z': (0, 0, -1)}[axis])
    o = np.array(pos, float)
    ring = lambda k, rr: [o + t * k + (s * math.cos(a) + q * math.sin(a)) * rr for a in (math.pi / 6 * (2 * j + 1) for j in range(6))]
    loft(p, [ring(-.004, r), ring(L, r * .7)], c, caps=(False, True), layer='wood')

def prj_bracket_strut(p):
    """payanda: straight squared strut from a stone wall corbel to the sill beam. 0.12 x 1.20 x 0.80"""
    beam(p, (0, 1.13, 0.0), (0, 1.13, 0.80), 0.12, 0.14, PAINT, ch=0.018, **W)     # bearer under the floor
    beam(p, (0, 0.085, 0.035), (0, 1.075, 0.70), 0.10, 0.105, PAINT, ch=0.017, **W)
    beam(p, (0, 0.05, 0.022), (0, 1.07, 0.022), 0.105, 0.044, PAINT, ch=.008, caps=(False, False), **W)   # wall plate
    stone(p, 0, 0.0, 0.055, 0.12, 0.13, 0.11, c='#9d9483', j=0.006, skip='yz', layer='rock')      # seat stone
    for s in ('x', '-x'):
        sx = 1 if s == 'x' else -1
        peg(p, (sx * 0.06, 1.135, 0.70), s)

def prj_bracket_curved_plank(p):
    """kivrik payanda: a quarter curved brace with a wall leg and a bearer. 0.12 x 0.90 x 0.70"""
    with p.at(ry=-90):
        o = bezier([(0.03, 0.05), (0.07, 0.50), (0.30, 0.76), (0.66, 0.80)], 9)        # outer (lower) edge
        o += [(0.66, 0.835)]
        o += bezier([(0.55, 0.835), (0.36, 0.82), (0.26, 0.75), (0.22, 0.68)], 4)
        o += bezier([(0.22, 0.68), (0.23, 0.64), (0.19, 0.625), (0.17, 0.62)], 3)[1:]      # small cusp
        o += bezier([(0.17, 0.62), (0.10, 0.48), (0.085, 0.30), (0.085, 0.14)], 5)[1:]
        o += [(0.03, 0.14)]
        extrude(p, o, 0.085, PAINT, bevel=0.012, **W)
        for side in (-1, 1):                          # carved bead following the curve
            line = bezier([(0.065, 0.28), (0.11, 0.54), (0.30, 0.74), (0.58, 0.81)], 9)
            p.tube([(x, y, side * 0.044) for x, y in line[::2] + [line[-1]]], 0.008, PAINT, seg=3, caps=False, **W)
    beam(p, (0, 0.865, 0.0), (0, 0.865, 0.70), 0.12, 0.07, PAINT, ch=0.014, **W)
    beam(p, (0, 0.0, 0.022), (0, 0.84, 0.022), 0.11, 0.044, PAINT, ch=.008, **W)

def prj_bracket_stacked_beams(p):
    """bindirmeli: three beams, each reaching further, with cushion laths between. 0.20 x 0.60 x 1.00"""
    for i, (y, L) in enumerate(((0.0, 0.46), (0.21, 0.72), (0.42, 1.0))):
        h = 0.18; w = 0.19 - (i == 0) * .012
        cur = [(0.0, y), (L - 0.15, y)]
        cur += bezier([(L - 0.15, y), (L - 0.07, y), (L - 0.10, y + 0.09), (L, y + 0.10)], 3)[1:]      # hollow cut nose
        cur += [(L, y + h), (0.0, y + h)]
        with p.at((p.rng.uniform(-.004, .004), 0, 0), ry=-90): extrude(p, cur, w, shade(PAINT, p.rng.uniform(.92, 1)), bevel=0.014, **W)
        if i < 2:
            for z in (0.06, L - 0.19):
                p.box(0, y + h - .002, z, 0.20, 0.034, 0.09, shade(PAINT, .9), bevel=0, skip='yY', **W)

def prj_bracket_stone_corbel(p):
    """tas konsol: one stepped ogee stone, Mardin / Antep. 0.22 x 0.50 x 0.60"""
    S = '#b9a582'; ST = dict(layer='lime')
    o = [(-0.02, 0.0), (0.07, 0.0)]
    o += bezier([(0.07, 0.0), (0.17, 0.0), (0.19, 0.12), (0.12, 0.15)], 4)[1:]
    o += bezier([(0.19, 0.15), (0.22, 0.27), (0.30, 0.29), (0.34, 0.27)], 4)
    o += bezier([(0.39, 0.29), (0.40, 0.39), (0.50, 0.42), (0.56, 0.41)], 4)
    o += [(0.56, 0.43), (-0.02, 0.43)]
    with p.at(ry=-90):
        extrude(p, o, 0.17, S, bevel=0.016, **ST)
        for s, rx in ((1, 90), (-1, -90)):                                  # rosette and carved line on both cheeks
            with p.at((0.085, 0.085, 0), rx=rx): p.lathe([(0.046, .078), (0.043, .095), (0.0, .104)], shade(S, .94), seg=8, smooth_angle=30, **ST)
            line = bezier([(0.05, 0.19), (0.07, 0.34), (0.24, 0.37), (0.50, 0.405)], 5)
            p.tube([(x, y, s * 0.086) for x, y in line], 0.009, shade(S, 1.04), seg=4, caps=False, **ST)
    p.box(0, 0.43, 0.29, 0.22, 0.07, 0.62, shade(S, 1.02), bevel=0.016, **ST)    # cap slab

def scroll(cx, cy, r0, r1, a0, a1, n=12):
    out = []
    for i in range(n + 1):
        t = i / n; a = math.radians(a0 + (a1 - a0) * t); r = r0 + (r1 - r0) * t
        out.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return out

def flat_bar(p, pts2, x, w=0.035, t=0.009, c=IRON):
    """flat wrought bar in the (z out, y up) plane: w across the wall, t thick"""
    pts = [(x, y, z) for z, y in pts2]
    rings = []
    for i, q in enumerate(pts):
        a = np.array(pts[min(i + 1, len(pts) - 1)]) - np.array(pts[max(i - 1, 0)])
        n = norm(np.cross((1, 0, 0), a)); q = np.array(q)
        rings.append([q + np.array((w / 2, 0, 0)) + n * t / 2, q - np.array((w / 2, 0, 0)) + n * t / 2,
                      q - np.array((w / 2, 0, 0)) - n * t / 2, q + np.array((w / 2, 0, 0)) - n * t / 2])
    loft(p, rings, c, layer='metal')

def prj_bracket_iron_scroll(p):
    """demir kivrimli konsol: flat bar triangle filled with C and S curls. 0.05 x 0.80 x 0.80"""
    flat_bar(p, [(0.012, 0.0), (0.012, 0.79)], 0, 0.045, 0.016)
    flat_bar(p, [(0.0, 0.79), (0.80, 0.79)], 0, 0.045, 0.018)
    # wavy diagonal
    pts = bezier([(0.015, 0.06), (0.26, 0.10), (0.22, 0.34), (0.40, 0.42)], 8) + bezier([(0.40, 0.42), (0.58, 0.50), (0.52, 0.74), (0.77, 0.74)], 8)[1:]
    flat_bar(p, pts, 0, 0.032, 0.012)
    flat_bar(p, scroll(0.76, 0.765, 0.026, 0.026, -90, 90, 6), 0, 0.03, 0.009)
    # big curl in the corner, two smaller ones
    big = bezier([(0.015, 0.30), (0.02, 0.60), (0.14, 0.775), (0.32, 0.775)], 7)
    flat_bar(p, big, 0, 0.026, 0.01)
    flat_bar(p, [big[-1]] + scroll(0.325, 0.665, 0.108, 0.035, 85, -265, 16), 0, 0.026, 0.009)
    flat_bar(p, [(0.02, 0.36)] + scroll(0.115, 0.40, 0.092, 0.03, 180, 505, 15), 0, 0.026, 0.009)
    flat_bar(p, [(0.50, 0.785)] + scroll(0.555, 0.71, 0.072, 0.026, 100, -230, 13), 0, 0.024, 0.009)
    flat_bar(p, scroll(0.095, 0.17, 0.058, 0.022, 80, -260, 11), 0, 0.022, 0.008)
    for y in (0.05, 0.42, 0.74):
        peg(p, (0.0, y, 0.02), 'z', r=0.015, L=0.012, c=IRON)

def prj_bracket_eave(p):
    """sacak payandasi: small flat carved bracket with a wavy outline and a drop. 0.08 x 0.40 x 0.40"""
    o = [(0.0, 0.0), (0.04, 0.0)]
    o += bezier([(0.04, 0.0), (0.11, 0.03), (0.10, 0.11), (0.06, 0.12)], 3)[1:]
    o += bezier([(0.06, 0.12), (0.14, 0.13), (0.11, 0.25), (0.22, 0.27)], 3)[1:]
    o += bezier([(0.22, 0.27), (0.28, 0.33), (0.20, 0.34), (0.27, 0.30)], 3)[1:]
    o += bezier([(0.27, 0.30), (0.30, 0.36), (0.36, 0.34), (0.39, 0.34)], 3)[1:]
    o += [(0.39, 0.355), (0.0, 0.355)]
    hole = scroll(0.072, 0.262, 0.034, 0.034, 0, 320, 7)
    with p.at(ry=-90): extrude(p, o, 0.05, PAINT, bevel=0.008, holes=[hole], **W)
    p.board(0, 0.355, 0.20, 0.08, 0.045, 0.40, PAINT, wobble=0, **W)

def prj_joist_end(p):
    """square joist head with chamfered nose and end grain. 0.14 x 0.16 x 0.35"""
    r = p.rng
    def ring(z, a, b, y, ch):
        q = [(-a + ch, -b), (a - ch, -b), (a, -b + ch), (a, b - ch), (a - ch, b), (-a + ch, b), (-a, b - ch), (-a, -b + ch)]
        return [(i, y + j, z) for i, j in q]
    loft(p, [ring(-0.01, .070, .080, .080, .016), ring(0.25, .068, .078, .080, .016), ring(0.33, .067, .058, .100, .016), ring(0.35, .055, .045, .102, .014)],
         PAINT, caps=(False, True), cap_c=shade(PAINT, .72), **W)

def prj_fretwork_arch(p):
    """suslu kemer: sawn board between two posts, scalloped ogee edge with a centre drop, dentils on top. 2.0 x 0.5 x 0.08"""
    half = bezier([(-1.0, 0.0), (-0.93, 0.0), (-0.90, 0.07), (-0.93, 0.10)], 3)
    half += bezier([(-0.93, 0.10), (-0.80, 0.09), (-0.79, 0.21), (-0.80, 0.24)], 4)[1:]
    half += bezier([(-0.80, 0.24), (-0.64, 0.19), (-0.60, 0.28), (-0.60, 0.33)], 4)[1:]
    half += bezier([(-0.60, 0.33), (-0.40, 0.27), (-0.34, 0.36), (-0.33, 0.38)], 4)[1:]
    half += bezier([(-0.33, 0.38), (-0.17, 0.345), (-0.07, 0.36), (-0.05, 0.33)], 4)[1:]
    half += bezier([(-0.05, 0.33), (-0.075, 0.27), (-0.02, 0.27), (0.0, 0.225)], 4)[1:]        # pendant
    o = half + [(-x, y) for x, y in half[-2::-1]] + [(1.0, 0.43), (-1.0, 0.43)]
    holes = []
    for s in (-1, 1):
        holes.append(scroll(s * 0.885, 0.29, 0.045, 0.045, 0, 320, 7))
        holes.append(scroll(s * 0.70, 0.345, 0.033, 0.033, 0, 315, 6))
        holes.append([(s * 0.47 + a, 0.385 + b) for a, b in ((-.035, 0), (0, -.02), (.035, 0), (0, .02))])
    extrude(p, o, 0.05, PAINT, z=0.035, holes=holes, **W)
    for x, y, rr in ((-.79, .355, .036), (.79, .355, .036), (0, .385, .030)):
        with p.at((x, y, 0.052), rx=90): p.lathe([(rr, 0), (rr * .8, .012), (rr * .34, .008), (0, .020)], shade(PAINT, .96), seg=8, smooth_angle=20, **W)
    bead = [(x, y + 0.028) for x, y in half[3:-3:2]]
    for s in (1, -1): p.tube([(s * x, y, 0.063) for x, y in bead], 0.009, PAINT, seg=3, caps=False, **W)
    p.board(0, 0.43, 0.040, 2.0, 0.035, 0.06, PAINT, wobble=0, shade=0, **W)
    for i in range(21):
        p.box(-0.95 + i * 0.095, 0.452, 0.052, 0.05, 0.030, 0.045, PAINT, bevel=0, skip='yYz', **W)
    p.box(0, 0.478, 0.045, 2.0, 0.022, 0.09, PAINT, bevel=0.006, skip='xX', **W)

def prj_door_hood(p):
    """kapi sundurmasi: two brackets, boarded soffit, short tiled slope. 2.0 x 0.60 x 0.55"""
    r = p.rng
    a = math.atan2(0.23, 0.52)
    zf, yf, yb = 0.53, 0.29, 0.52                      # front edge, underside heights
    for s in (-1, 1):
        x = s * 0.86
        with p.at((x, 0, 0), ry=-90):
            o = [(0.0, 0.0), (0.035, 0.0)]
            o += bezier([(0.035, 0.0), (0.10, 0.02), (0.09, 0.09), (0.06, 0.10)], 3)[1:]
            o += bezier([(0.06, 0.10), (0.16, 0.12), (0.14, 0.25), (0.33, 0.28)], 5)[1:]
            o += [(0.40, 0.31), (0.40, 0.335), (0.0, 0.50)]
            extrude(p, o, 0.065, shade(PAINT, .96), bevel=0.01, holes=[[(0.06, 0.22), (0.06, 0.41), (0.21, 0.35)]], **W)
        p.board(x, 0.0, 0.02, 0.08, 0.54, 0.04, PAINT, wobble=0, **W)
        beam(p, (x, yb + .004, 0.0), (x, yf - .006, zf - .02), 0.07, 0.06, PAINT, **W)
    beam(p, (-1.0, yf + .03, zf - .10), (1.0, yf + .03, zf - .10), 0.07, 0.06, PAINT, **W)
    beam(p, (-0.99, yb, 0.015), (0.99, yb, 0.015), 0.05, 0.08, PAINT, **W)
    L = math.hypot(zf, yb - yf)
    n = 6
    for i in range(n):                                  # soffit boards, run down the slope
        x = -0.99 + (i + .5) * 1.98 / n
        beam(p, (x, yb + .045, 0.0), (x, yf + .045, zf), 1.98 / n - .006, 0.02, shade(PAINT, r.uniform(.86, 1)), ch=0.004, **W)
    up = (0, math.cos(a), math.sin(a))
    bed = lambda dy: [(-1.0, yb + dy, 0.0), (1.0, yb + dy, 0.0), (1.0, yf + dy, zf), (-1.0, yf + dy, zf)]
    b0, b1 = bed(.052), bed(.085)
    p.tri_soup([[b1[3], b1[2], b1[1], b1[0]]], '#80462f', layer='tile')
    p.tri_soup([[b0[3], b1[3], b1[0], b0[0]], [b0[2], b0[1], b1[1], b1[2]], [b0[3], b0[2], b1[2], b1[3]]], '#7a5540', layer='tile')
    for i in range(12):
        x = -0.935 + i * 0.17
        tile_run(p, (x, yf + .085, zf + .012), (x, yb + .07, 0.02), up, 0.056, course=0.25)
        if i < 11: tile_run(p, (x + .085, yf + .072, zf - .004), (x + .085, yb + .065, 0.02), up, 0.028, c='#874531', course=0.3, seg=2, lift=.008, lip=False)
    for i in range(5):                                   # lime mortar flashing against the wall
        stone(p, -0.80 + i * 0.40, yb + .075, 0.028, 0.405, 0.05, 0.05, c='#d8d0bf', j=0.008, layer='lime', tone=.03, skip='yz')

# ================================================================ posts and column
def block(p, x0, x1, y0, y1, z0, z1, c, ch=0.022, j=0.006, n=3, layer='lime', k=1.0):
    """one hand dressed stone: worn arrises, wavy edges (length along x)"""
    r = p.rng; start = len(p.V)
    def ring(x, inset):
        q = [(z0 + ch, y0), (z1 - ch, y0), (z1, y0 + ch), (z1, y1 - ch), (z1 - ch, y1), (z0 + ch, y1), (z0, y1 - ch), (z0, y0 + ch)]
        zm, ym = (z0 + z1) / 2, (y0 + y1) / 2
        return [(x, ym + (y - ym) * (1 - inset * 2 / (y1 - y0)) + r.uniform(-j, j) * .6, zm + (z - zm) * (1 - inset * 2 / (z1 - z0)) + r.uniform(-j, j)) for z, y in q]
    xs = [x0 + ch] + [x0 + (x1 - x0) * i / n for i in range(1, n)] + [x1 - ch]
    loft(p, [ring(x0, ch * .8)] + [ring(x + r.uniform(-j, j), 0) for x in xs] + [ring(x1, ch * .8)], c, layer=layer)
    uv_scale(p, start, k)

def pad_stone(p, rad, h, c='#aaa08d'):
    """the pale flat stone a village post stands on: irregular, much wider than the post"""
    start = len(p.V)
    flag_stone(p, 0, 0, 0, rad, rad * .92, h, c, layer='rock', n=10)
    uv_scale(p, start, .6)

def foot_stone(p, half, h, c='#aaa08d'):
    pad_stone(p, half * 1.5, h, c)

def yastik(p, y, half, c=PAINT, depth=0.17):
    """saddle cushion on a post head: one piece with a hollow-cut end on each side; top at y + 0.16"""
    r = bezier([(0.09, 0.0), (0.14, 0.0), (0.13, 0.05), (0.17, 0.055)], 3) + bezier([(0.17, 0.055), (half - .03, 0.045), (half, 0.09)], 3)[1:] + [(half, 0.16)]
    o = r + [(-x, v) for x, v in r[::-1]]
    extrude(p, [(x, y + v) for x, v in o], depth, c, bevel=0.012, **W)

def capital_arm(p, s):
    o = [(0.06, 0.0), (0.06, 0.24), (0.47, 0.24), (0.47, 0.205)]
    o += bezier([(0.47, 0.205), (0.36, 0.21), (0.33, 0.13), (0.39, 0.10)], 6)[1:]
    o += bezier([(0.39, 0.10), (0.28, 0.06), (0.21, 0.15), (0.19, 0.09)], 5)[1:]
    o += bezier([(0.19, 0.09), (0.12, 0.09), (0.12, 0.02), (0.06, 0.0)], 5)[1:-1]
    extrude(p, [(s * x, y) for x, y in o], 0.13, PAINT, bevel=0.014, **W)
    line = bezier([(0.10, 0.15), (0.20, 0.22), (0.34, 0.18), (0.43, 0.222)], 6)          # incised bead on both cheeks
    for side in (-1, 1): p.tube([(s * x, y, side * 0.066) for x, y in line], 0.008, PAINT, seg=4, caps=False, **W)

def str_post_hayat(p):
    """0.18 post on a pad stone, stop chamfered, octagonal shaft, two armed bracket capital under a saddle beam. total 2.60."""
    pad_stone(p, 0.18, 0.11)
    loft(p, [sq_ring(y, a, ch=ch) for y, a, ch in ((.10, .093, .01), (.52, .093, .01), (.62, .088, .05), (2.04, .080, .046), (2.12, .092, .01), (2.32, .092, .01))],
         PAINT, caps=(False, False), **W)
    for y, a in ((0.50, .106), (2.11, .103)): p.box(0, y, 0, a * 2, 0.032, a * 2, PAINT, bevel=0.01, **W)
    with p.at((0, 2.30, 0)):
        p.box(0, 0, 0, 0.15, 0.24, 0.155, PAINT, **W)
        for s in (-1, 1): capital_arm(p, s)
    p.board(0, 2.54, 0, 1.04, 0.06, 0.18, PAINT, wobble=0, shade=.04, **W)
    for s in (-1, 1): peg(p, (0, 2.43, s * 0.077), 'z' if s > 0 else '-z', r=.018, L=.016)

def str_post_square(p):
    """kare direk: chamfer stopped above the foot and below the head, saddle cushion on top. total 2.60"""
    pad_stone(p, 0.17, 0.10)
    s = 0.085
    rings = [sq_ring(y, a, ch=ch) for y, a, ch in ((0.09, s, .008), (0.58, s, .008), (0.69, s - .003, .040), (1.93, s - .007, .040), (2.04, s - .005, .008), (2.445, s - .005, .008))]
    loft(p, rings, PAINT, caps=(False, False), **W)
    yastik(p, 2.44, 0.22)

def str_post_turned(p):
    """torna direk: square base and head, turned shaft with rings and a swelling. total 2.60"""
    pad_stone(p, 0.18, 0.11)
    loft(p, [sq_ring(y, a, ch=ch) for y, a, ch in ((.10, .095, .012), (.60, .095, .012), (.645, .078, .024))], PAINT, caps=(False, True), **W)
    prof = [(.070, .63), (.092, .665), (.070, .70), (.056, .73), (.072, .76), (.088, .84), (.092, .94), (.081, 1.10), (.066, 1.60), (.060, 1.93),
            (.078, 1.955), (.061, 1.98), (.061, 2.01), (.086, 2.045), (.064, 2.085), (.076, 2.13)]
    p.lathe(prof, PAINT, seg=10, smooth_angle=50, caps=False, **W)
    loft(p, [sq_ring(y, a, ch=ch) for y, a, ch in ((2.11, .076, .022), (2.15, .093, .012), (2.40, .093, .012))], PAINT, caps=(True, False), **W)
    loft(p, [sq_ring(2.395, .108, ch=.014), sq_ring(2.442, .108, ch=.014)], PAINT, **W)
    yastik(p, 2.44, 0.24, depth=0.19)

def str_post_log(p):
    """agac govdesi direk: peeled, adze hewn crooked trunk on a pad stone, hewn bolster beam. total 2.50"""
    r = p.rng
    pad_stone(p, 0.20, 0.11, '#9c937f')
    rings = []; m = 11; n = 9
    kj = [r.uniform(.86, 1.12) for _ in range(n)]                        # the trunk is not round: same ridges all the way up
    for i in range(m):
        t = i / (m - 1); y = 0.10 + t * 2.25; k = math.sin(t * math.pi)
        x = 0.03 * math.sin(t * 5.1) * k; z = 0.022 * math.sin(t * 3.3 + 1) * k
        rad = 0.128 - 0.033 * t + (0.022 if i == 0 else 0) + r.uniform(-.006, .006)
        tw = t * 0.9
        rings.append([(x + math.sin(tw + 2 * math.pi * j / n) * rad * kj[j] * r.uniform(.985, 1.015), y, z + math.cos(tw + 2 * math.pi * j / n) * rad * kj[j] * r.uniform(.985, 1.015)) for j in range(n)])
    tone = [r.uniform(.86, 1.0) for _ in range(n)]
    loft(p, rings, lambda i, j: shade(PAINT, tone[j % n]), smooth=True, caps=(False, False), **W)
    for y, a in ((0.82, 0.6), (1.62, 3.5)):                              # knots: sawn off branch stubs
        d = np.array((math.sin(a), 0.35, math.cos(a)))
        o = np.array((0, y, 0))
        limb_path(p, [o + d * .07, o + d * .14], [.042, .024], shade(PAINT, .72), n=6, caps=(False, True), **W)
    for k in range(3):                                                   # drying checks
        a = 0.5 + k * 2.1; y = 0.35 + k * .55
        d = np.array((math.sin(a), 0, math.cos(a)))
        p.tube([d * .121 + (0, y, 0), d * .118 + (0, y + .22, 0), d * .105 + (0, y + .46, 0)], [.001, .009, .001], shade(PAINT, .36), seg=3, caps=False, **W)
    o = [(-0.16, 2.34), (0.16, 2.34), (0.25, 2.43), (0.25, 2.50), (-0.25, 2.50), (-0.25, 2.43)]
    extrude(p, o, 0.19, shade(PAINT, .93), bevel=0.02, **W)
    for s in (-1, 1): peg(p, (s * .07, 2.43, 0.095), 'z', r=.018, L=.014)

def str_column_stone(p):
    """tas sutun: square plinth, torus base, tapered shaft, faceted (baklava) capital. 0.35 x 2.80. Soft carved limestone."""
    S = '#b9a582'; ASH = dict(layer='lime')
    p.box(0, 0, 0, 0.35, 0.12, 0.35, shade(S, .9), bevel=0.018, skip='y', **ASH)
    p.box(0, 0.12, 0, 0.30, 0.07, 0.30, shade(S, .97), bevel=0.014, **ASH)
    p.lathe([(.125, .185), (.148, .215), (.151, .235), (.135, .262), (.116, .272), (.112, .29), (.128, .305), (.118, .32)], shade(S, .98), seg=16, smooth_angle=60, **ASH)
    for y0, y1, r0, r1, k in ((.32, 1.14, .118, .114, 1.0), (1.14, 1.95, .114, .105, .93), (1.95, 2.28, .105, .100, 1.03)):     # drums, hairline joints
        p.lathe([(r0 - .006, y0), (r0, y0 + .008), (r1, y1 - .008), (r1 - .006, y1)], shade(S, k), seg=16, smooth_angle=30, caps=False, **ASH)
    p.lathe([(.098, 2.28), (.122, 2.30), (.122, 2.325), (.102, 2.345)], shade(S, 1.02), seg=16, smooth_angle=30, **ASH)
    y0, y1 = 2.342, 2.60
    ro = .106; a = .165
    octa = [(ro * math.sin(math.pi / 4 * j), y0, ro * math.cos(math.pi / 4 * j)) for j in range(8)]
    top = [(a * sx, y1, a * sz) for sx, sz in ((0, 1), (1, 1), (1, 0), (1, -1), (0, -1), (-1, -1), (-1, 0), (-1, 1))]
    faces = []
    for j in range(8):
        k = (j + 1) % 8
        faces += [[octa[j], octa[k], top[k]], [octa[j], top[k], top[j]]]
    for i, f in enumerate(faces): p.tri_soup([f], shade(S, .99 if i % 2 else .9), **ASH)
    p.box(0, 2.598, 0, 0.35, 0.075, 0.35, S, bevel=0.014, **ASH)
    p.box(0, 2.672, 0, 0.30, 0.055, 0.30, shade(S, .82), bevel=0.01, skip='y', **ASH)
    p.box(0, 2.726, 0, 0.35, 0.074, 0.35, shade(S, 1.02), bevel=0.014, **ASH)

# ================================================================ rails (repeat along x every 1.0)
def rails(p, top, bottom=0.05, cap_w=0.105, bot_h=0.07):
    """bottom rail and moulded hand rail that run through both ends"""
    beam_x(p, bottom + bot_h / 2, 0, 0.075, bot_h)
    beam_x(p, top - 0.062, 0, 0.062, 0.044)
    y = top - 0.042
    sec = [(-.038, 0), (.038, 0), (cap_w / 2, .014), (cap_w / 2, .028), (cap_w / 2 - .02, .042), (-cap_w / 2 + .02, .042), (-cap_w / 2, .028), (-cap_w / 2, .014)]
    loft(p, [[(x, y + v, z) for z, v in sec] for x in (-0.5, 0.5)], PAINT, caps=(False, False), **W)

def beam_x(p, y, z, d, h, c=PAINT, ch=0.01):
    sec = [(-d / 2 + ch, -h / 2), (d / 2 - ch, -h / 2), (d / 2, -h / 2 + ch), (d / 2, h / 2 - ch), (d / 2 - ch, h / 2), (-d / 2 + ch, h / 2), (-d / 2, h / 2 - ch), (-d / 2, -h / 2 + ch)]
    loft(p, [[(x, y + v, z + u) for u, v in sec] for x in (-0.5, 0.5)], c, caps=(False, False), **W)

BAL = [(0.030, 0.00), (0.030, 0.07), (0.018, 0.085), (0.022, 0.11), (0.040, 0.20), (0.043, 0.25), (0.030, 0.33), (0.016, 0.46),
       (0.020, 0.50), (0.028, 0.52), (0.018, 0.54), (0.018, 0.57), (0.030, 0.59), (0.030, 0.65)]

def str_rail_turned_1m(p):
    """torna korkuluk: six vase balusters per metre. Height 0.85."""
    rails(p, 0.85)
    for i in range(6):
        with p.at((-0.5 + (i + .5) / 6, 0.118, 0), s=(1, 1.075, 1)): p.lathe(BAL, shade(PAINT, p.rng.uniform(.93, 1)), seg=8, caps=False, **W)

def str_rail_plank_1m(p):
    """daraba: vertical boards with narrow joints and a sawn notch at every joint, between rails. 0.85"""
    r = p.rng
    rails(p, 0.85, cap_w=0.08)
    n = 6; pw = 1.0 / n
    for i in range(n):
        x = -0.5 + (i + .5) * pw
        w = pw / 2 - .0035; y0, y1 = 0.115, 0.768
        o = [(-w, y0), (w, y0), (w, 0.59), (w - .024, 0.645), (w, 0.70), (w, y1), (-w, y1), (-w, 0.70), (-w + .024, 0.645), (-w, 0.59)]
        with p.at((x, 0, r.uniform(-.003, .003))):
            extrude(p, o, 0.024, shade(PAINT, r.uniform(.86, 1.0)), **W)
    beam_x(p, 0.17, 0.019, 0.016, 0.04, shade(PAINT, .94), ch=.004)

def str_rail_fretsawn_1m(p):
    """oyma tahtali: flat boards sawn into vases, pierced, edge to edge. Five per metre. 0.85"""
    r = p.rng
    rails(p, 0.85, cap_w=0.09)
    y0, y1 = 0.115, 0.768
    side = [(.096, y0), (.096, .15), (.050, .175), (.040, .205), (.062, .23)]
    side += bezier([(.062, .23), (.108, .27), (.106, .37), (.066, .43)], 4)[1:]
    side += bezier([(.066, .43), (.026, .49), (.030, .54), (.036, .58)], 3)[1:]
    side += bezier([(.036, .58), (.040, .63), (.092, .62), (.096, .68)], 3)[1:]
    side += [(.052, .71), (.052, .73), (.096, .75), (.096, y1)]
    o = side + [(-x, y) for x, y in side[::-1]]
    for i in range(5):
        x = -0.4 + i * 0.2
        holes = [scroll(0, 0.325, 0.030, 0.030, 90, 411, 7), [(0, .475), (.012, .515), (0, .555), (-.012, .515)]]
        with p.at((x, 0, r.uniform(-.0025, .0025))):
            extrude(p, o, 0.026, shade(PAINT, r.uniform(.9, 1.0)), holes=holes, **W)

def str_rail_iron_1m(p):
    """ferforje: a bar every 0.25, a broad heart and scroll motif filling each bay, flat top rail. 0.95"""
    p.box(0, 0.936, 0, 1.0, 0.014, 0.048, IRON, bevel=0.004, skip='xX', **FE)
    for y, h, d in ((0.115, 0.018, 0.018), (0.80, 0.015, 0.015), (0.918, 0.020, 0.018)):
        p.box(0, y, 0, 1.0, h, d, IRON, bevel=0, skip='xX', **FE)
    for i in range(4):
        x = -0.375 + i * 0.25
        p.box(x, 0.0, 0, 0.018, 0.93, 0.018, IRON, bevel=0, skip='yY', **FE)
        with p.at((x, 0.868, 0), rz=45): p.box(0, -.022, 0, .044, .044, .02, IRON, bevel=0, **FE)
    for k in range(5):
        cx = -0.5 + k * 0.25                # motif between two bars; the joint motif is shared by neighbouring panels
        for s in (-1, 1):
            if (k == 0 and s < 0) or (k == 4 and s > 0): continue
            low = [(.006, .13), (.070, .21), (.100, .30), (.082, .37)] + scroll(.055, .363, .028, .013, 15, 250, 6)
            p.tube([(cx + s * x_, y_, 0) for x_, y_ in low], 0.0075, IRON, seg=3, caps=False, **FE)
            up = [(.082, .37), (.032, .45), (.014, .55), (.040, .64)] + scroll(.066, .652, .030, .012, 150, -160, 6)
            p.tube([(cx + s * x_, y_, 0) for x_, y_ in up], 0.0075, IRON, seg=3, caps=False, **FE)
        if 0 < k < 4:
            p.box(cx, 0.13, 0, 0.012, 0.56, 0.012, IRON, bevel=0, skip='yY', **FE)
            with p.at((cx, 0, 0)): p.lathe([(.001, .69), (.022, .725), (0, .79)], IRON, seg=4, smooth_angle=20, **FE)

def str_rail_cross_1m(p):
    """capraz korkuluk: two St Andrew's crosses per metre. 0.90"""
    r = p.rng
    rails(p, 0.90, cap_w=0.095, bot_h=0.08)
    y0, y1 = 0.125, 0.82
    p.box(0, y0, 0, 0.07, y1 - y0, 0.072, PAINT, bevel=0.01, skip='yY', **W)
    for s in (-1, 1):                  # half studs: the neighbour panel gives the other half
        p.box(s * 0.4825, y0, 0, 0.035, y1 - y0, 0.072, PAINT, bevel=0, skip=('yYX' if s > 0 else 'yYx'), **W)
    for xa, xb in ((-0.465, -0.035), (0.035, 0.465)):
        k = r.uniform(.9, 1)
        beam(p, (xa, y0, 0.008), (xb, y1, 0.008), 0.036, 0.050, shade(PAINT, k), ch=.008, **W)
        beam(p, (xa, y1, -0.010), (xb, y0, -0.010), 0.036, 0.050, shade(PAINT, k * .95), ch=.008, **W)
        peg(p, ((xa + xb) / 2, (y0 + y1) / 2, 0.025), 'z', r=.012, L=.012)

# ================================================================ steps, ladder, button beam
def str_steps_entry(p):
    """giris basamaklari: three stone steps and a landing against the door, solid to the wall. 1.50 x 0.68 x 1.20 (4 risers)"""
    r = p.rng
    tones = ['#968d7c', '#a0957f', '#8c8475', '#a59a84']
    for i in range(4):
        y0 = 0.17 * i; y1 = y0 + 0.168; zf = 1.19 - i * 0.28; w = 1.49 - i * 0.07
        back = max(0.0, zf - 0.36)
        def cuts(n, a, b):
            return [a] + [a + (b - a) * k / n + r.uniform(-.1, .1) for k in range(1, n)] + [b]
        for a, b in zip(*(lambda c: (c, c[1:]))(cuts(3 if i % 2 == 0 else 2, -w / 2, w / 2))):     # tread stones at the front
            block(p, a + .002, b - .002, y0 - (.004 if i else 0), y1 + r.uniform(-.005, .002), back, zf + r.uniform(-.012, .008), r.choice(tones), ch=.016, n=1)
        if back > 0.01:                                                  # filling behind, seen at the flanks only
            for a, b in ((-w / 2 + .01, -w * .12), (-w * .12, w * .18), (w * .18, w / 2 - .01)):
                block(p, a, b - .003, y0 - (.004 if i else 0), y1 - .004, 0.0, back + .012, r.choice(tones), ch=.012, n=1)

def str_ladder_hand(p):
    """el merdiveni: two peeled poles and round rungs, leaning slightly back. 0.55 x 3.0 x 0.20"""
    r = p.rng
    zz = lambda y: 0.075 - 0.15 * y / 3.0
    for s in (-1, 1):
        pts = [(s * (0.255 - 0.045 * t) + r.uniform(-.006, .006), 3.0 * t, zz(3.0 * t) + r.uniform(-.005, .005)) for t in (0, .25, .5, .75, 1)]
        limb_path(p, pts, [.030, .030, .028, .025, .022], PAINT, n=6, wob=.08, **W)
    for i in range(9):
        y = 0.27 + i * 0.30 + r.uniform(-.012, .012); half = 0.255 - 0.045 * y / 3.0
        limb_path(p, [(-half - .035, y + r.uniform(-.01, .01), zz(y)), (half + .035, y + r.uniform(-.01, .01), zz(y))],
                  [.019, .017], shade(PAINT, r.uniform(.82, 1)), n=5, **W)

def str_beam_button(p):
    """dugmeli hatil ucu: a squared juniper end standing out of the rubble wall. 0.12 x 0.12 x 0.20"""
    def ring(z, a, y, ch):
        q = [(-a + ch, -a), (a - ch, -a), (a, -a + ch), (a, a - ch), (a - ch, a), (-a + ch, a), (-a, a - ch), (-a, -a + ch)]
        return [(i + p.rng.uniform(-.003, .003), y + j + p.rng.uniform(-.003, .003), z) for i, j in q]
    loft(p, [ring(-.02, .060, .06, .015), ring(.175, .056, .058, .018), ring(.20, .045, .056, .016)], '#7d6149', caps=(False, True), cap_c=hexc('#96785a'), layer='wood')

# ================================================================ chimneys (y = 0 is the top of the engine's base)
def shaft(p, levels, c=PWHITE, ch=0.02, caps=(False, False), **kw):
    loft(p, [sq_ring(y, a, ch=ch) for y, a in levels], c, caps=caps, **(kw or PL))

def smoke_head(p, y0, h, half, slot, c=PWHITE, soot=True):
    """open smoke head: four corner piers, one slot on every face, sooted inside"""
    pw = half - slot / 2
    for sx in (-1, 1):
        for sz in (-1, 1):
            p.box(sx * (half - pw / 2), y0, sz * (half - pw / 2), pw, h, pw, c, bevel=0.012, skip='yY', **PL)
    p.box(0, y0 - .005, 0, half * 1.1, h + .01, half * 1.1, SOOT, bevel=0, skip='yY', layer='flat')
    if soot:
        for ry in (0, 90, 180, 270):                      # lintel underside and smoke stain above each slot
            with p.at(ry=ry):
                p.tri_soup([[(-slot / 2, y0 + h, half - .004), (slot / 2, y0 + h, half - .004), (slot / 2, y0 + h - .025, half - .03), (-slot / 2, y0 + h - .025, half - .03)][::-1]], '#6a5a4c', **LIME)

def roof_chimney_plaster(p):
    """sivali baca: slender whitewashed shaft, smoke slots, stepped cap. 0.45 x 1.20"""
    shaft(p, [(-0.04, .178), (0.30, .170), (0.78, .162)])
    p.box(0, 0.77, 0, 0.37, 0.05, 0.37, PWHITE, bevel=0.012, **PL)
    smoke_head(p, 0.815, 0.19, 0.16, 0.11)
    p.box(0, 1.0, 0, 0.37, 0.055, 0.37, PWHITE, bevel=0.012, **PL)
    p.box(0, 1.052, 0, 0.45, 0.055, 0.45, shade(PWHITE, .97), bevel=0.016, **PL)
    loft(p, [sq_ring(1.104, .20, ch=.02), sq_ring(1.15, .14, ch=.02), sq_ring(1.20, .045, ch=.02)], PWHITE, caps=(False, True), **PL)

def gable_hood(p, y0, a, b, h, rad=0.042, gable=True):
    """little saddle roof of tiles: ridge along z, half width a (x), half length b"""
    for s in (-1, 1):
        q = [(s * a, y0, b), (s * a, y0, -b), (0, y0 + h, -b), (0, y0 + h, b)]
        if s < 0: q = q[::-1]
        p.tri_soup([q], '#8a4a33', layer='tile')
        p.tri_soup([[(x, y - .025, z) for x, y, z in q][::-1]], '#80503c', layer='tile')
        n = max(2, int(round(2 * b / 0.095)))
        up = norm((s * h, a, 0))
        for i in range(n):
            z = -b + (i + .5) * 2 * b / n
            tile_run(p, (s * (a + .02), y0 - .006, z), (s * .03, y0 + h * .88, z), up, rad, course=0.2)
        for z in (-b, b):                   # edge of the roof slab
            f = [(s * a, y0 - .025, z), (s * a, y0, z), (0, y0 + h, z), (0, y0 + h - .025, z)]
            p.tri_soup([f if s * z > 0 else f[::-1]], '#8a4a33', layer='tile')
        p.tri_soup([[(s * a, y0 - .025, -b), (s * a, y0 - .025, b), (s * a, y0, b), (s * a, y0, -b)][::s]], '#8a4a33', layer='tile')
    tile_run(p, (0, y0 + h - .008, b + .02), (0, y0 + h - .008, -b - .01), (0, 1, 0), rad * 1.15, course=0.22)
    for z, sg in ((b + .012, 1), (-b - .002, -1)):
        rr = rad * 1.0
        half = [(math.cos(math.pi * j / 5) * rr, y0 + h - .008 + math.sin(math.pi * j / 5) * rr, z) for j in range(6)]
        p.tri_soup([half if sg > 0 else half[::-1]], '#b8ab94', layer='lime')

def roof_chimney_tiled_hood(p):
    """kiremit sapkali: plastered shaft, four smoke openings, small tiled saddle roof with gables. 0.50 x 1.10"""
    shaft(p, [(-0.04, .165), (0.62, .155)])
    p.box(0, 0.61, 0, 0.37, 0.045, 0.37, PWHITE, bevel=0.012, **PL)
    smoke_head(p, 0.65, 0.17, 0.155, 0.13)
    p.box(0, 0.815, 0, 0.39, 0.05, 0.39, PWHITE, bevel=0.012, **PL)
    for s in (-1, 1):
        f = [(-.165, 0.862, s * .175), (.165, 0.862, s * .175), (0, 1.015, s * .175)]
        p.tri_soup([f if s > 0 else f[::-1]], PWHITE, **PL)
        smoke = [(-.025, .905, s * .177), (.025, .905, s * .177), (0, .95, s * .177)]
        p.tri_soup([smoke if s > 0 else smoke[::-1]], SOOT, layer='flat')
    gable_hood(p, 0.866, 0.225, 0.23, 0.185)

def roof_chimney_mugla(p):
    """Mugla bacasi: white shaft, a lantern with an arched opening on every side, crossing little tiled gables."""
    r = p.rng
    shaft(p, [(-0.30, .275), (0.76, .255)], '#f1eee6', ch=.035, layer='lime')
    p.box(0, 0.75, 0, 0.66, 0.045, 0.66, '#efebe2', bevel=0.014, **LIME)
    p.box(0, 0.79, 0, 0.60, 0.035, 0.60, '#f1eee6', bevel=0.012, **LIME)
    arch = [(-.25, 0), (-.115, 0)] + arch_points(.23, .15, .11, 6) + [(.115, 0), (.25, 0), (.25, .31), (-.25, .31)]
    for ry in (0, 90, 180, 270):
        with p.at((0, 0.822, 0), ry=ry):
            extrude(p, arch, 0.075, '#f1eee6', z=0.232, **LIME)
    p.box(0, 0.82, 0, 0.25, 0.30, 0.25, SOOT, bevel=0, skip='yY', layer='flat')
    p.box(0, 0.822, 0, 0.44, 0.008, 0.44, '#5a4b40', bevel=0, skip='y', **LIME)
    p.box(0, 1.128, 0, 0.60, 0.05, 0.60, '#efebe2', bevel=0.012, **LIME)
    y0, h, a = 1.19, 0.215, 0.37
    for ry in (0, 90, 180, 270):                      # one gabled wing per side, valleys run to the corners
        with p.at(ry=ry):
            f = [(-.27, 1.175, .28), (.27, 1.175, .28), (0, 1.175 + h * .80, .28)]
            p.tri_soup([f], '#f1eee6', **LIME)
            p.tri_soup([[(x, y, .282) for x, y in scroll(0, 1.232, .03, .03, 90, 450, 6)[:-1]]], SOOT, layer='flat')
            for s in (-1, 1):
                q = [(0, y0 + h, 0), (0, y0 + h, a), (s * a, y0, a)]
                if s < 0: q = q[::-1]
                p.tri_soup([q], '#8a4a33', layer='tile')
                p.tri_soup([[(x, y - .028, z) for x, y, z in q][::-1]], '#7c4a37', layer='tile')
                g = [(0, y0 + h - .028, a), (s * a, y0 - .028, a), (s * a, y0, a), (0, y0 + h, a)]
                p.tri_soup([g if s > 0 else g[::-1]], '#8a4a33', layer='tile')
                up = norm((s * h, a, 0))
                for z in (0.125, 0.235, 0.345):
                    tile_run(p, (s * (z - .004), y0 + h * (1 - (z - .004) / a), z), (s * .03, y0 + h * .95, z), up, 0.047, course=0.3, seg=3)
            tile_run(p, (0, y0 + h - .004, a + .025), (0, y0 + h - .004, .03), (0, 1, 0), 0.052, course=0.36, seg=3)
    p.lathe([(.065, y0 + h), (.06, y0 + h + .04), (.03, y0 + h + .06), (.042, y0 + h + .085), (0, y0 + h + .125)], '#d8ccb4', seg=7, smooth_angle=45, **LIME)

def roof_chimney_mud(p):
    """kerpic baca: squat tapering stump of mud plaster, sooty mouth, a rough slab on three stones. 0.55 x 0.60"""
    r = p.rng; C = '#9c7f62'
    lump = [r.uniform(-.012, .012) for _ in range(16)]
    def ring(y, a, j=0.008, n=16):
        out = []
        for i in range(n):
            t = 2 * math.pi * i / n; c, s = math.cos(t), math.sin(t)
            k = (abs(c) ** 3.2 + abs(s) ** 3.2) ** (-1 / 3.2)
            out.append((s * (k * a + lump[i]) + r.uniform(-j, j), y + r.uniform(-j, j) * .7, c * (k * a + lump[i]) + r.uniform(-j, j)))
        return out
    loft(p, [ring(-.04, .266, .004), ring(.06, .248), ring(.17, .216), ring(.29, .198), ring(.38, .190), ring(.425, .196), ring(.452, .160)], C, smooth=True, caps=(False, False), layer='mud')
    loft(p, [ring(.452, .160, .0), ring(.455, .118, .004)], shade(C, .7), caps=(False, False), layer='mud')
    loft(p, [ring(.455, .118, 0), ring(.37, .095, .003)], SOOT, caps=(False, True), layer='mud')
    def rock(x, y, z, a, b, h, col, n=11):
        start = len(p.V)
        out = [(math.sin(t) * r.uniform(.8, 1.15), math.cos(t) * r.uniform(.8, 1.15)) for t in (2 * math.pi * (i + r.uniform(-.3, .3)) / n for i in range(n))]
        lv = lambda yy, k: [(x + u * a * k, y + yy + r.uniform(-.005, .005) + .006 * u, z + v * b * k) for u, v in out]
        loft(p, [lv(0, .82), lv(h * .3, 1.02), lv(h * .72, .95), lv(h, .62)], col, caps=(True, True), layer='rock')
        uv_scale(p, start, .6)
    for x, z, k in ((-.115, .06, 0), (.115, .065, 1), (.01, -.12, 2)):
        rock(x, .435, z, .055, .058, .08, ['#7d705d', '#877866', '#716555'][k], n=7)
    # the lid: one found slab, thick broken edge, nearly flat top
    start = len(p.V)
    out = [(math.sin(t) * .235 * k, math.cos(t) * .215 * k) for t, k in ((2 * math.pi * (i + r.uniform(-.3, .3)) / 9, r.uniform(.78, 1.16)) for i in range(9))]
    lv = lambda y, k: [(.006 + u * k, y + r.uniform(-.006, .006) + .03 * v, v * k) for u, v in out]
    loft(p, [lv(.505, .9), lv(.53, 1.0), lv(.568, .95)], '#877a66', layer='rock')
    uv_scale(p, start, .6)
    rock(-.06, .562, -.05, .07, .06, .04, '#776a58', n=7)

def roof_chimney_stone(p):
    """tas baca: coursed field stone in mortar, capstone on four piers. 0.55 x 1.20"""
    r = p.rng
    tones = ['#948b79', '#a0957f', '#878072', '#a89c84', '#8d8270']
    def st(x, y, z, w, h, d, skip='yz', tilt=1.6):
        start = len(p.V)
        with p.at((x, y + h / 2, z), rz=r.uniform(-tilt, tilt), ry=r.uniform(-2, 2)):
            p.box(0, -h / 2, 0, w, h, d, r.choice(tones), bevel=.022 + r.uniform(0, .008), skip=skip, layer='rock')
        uv_scale(p, start, .7)
    p.box(0, -0.04, 0, 0.44, 0.93, 0.44, '#b0a28a', bevel=0.0, skip='y', layer='mud')          # mortar bed behind the joints
    y = -0.04; k = 0
    for h in (.19, .15, .20, .16, .21):                                  # pinwheel bond: each stone laps one corner
        for ry in (0, 90, 180, 270):
            split = r.uniform(-.06, .08)
            a, b, e = (-.165, split, .258) if k % 2 else (-.258, split - .06, .165)
            with p.at(ry=ry):
                for x0, x1 in ((a, b), (b, e)):
                    st((x0 + x1) / 2, y + .006, .208 + r.uniform(-.008, .008), x1 - x0 - .012, h - .012 - r.uniform(0, .012), .08)
        y += h; k += 1
    st(0, y - .006, 0, .52, .056, .52, skip='', tilt=0)
    y += .046
    for sx in (-1, 1):
        for sz in (-1, 1): st(sx * .15, y, sz * .15, .13, .15, .13, skip='y')
    p.box(0, y - .02, 0, 0.19, 0.17, 0.19, SOOT, bevel=0, skip='y', layer='flat')
    start = len(p.V)
    flag_stone(p, 0, y + .146, 0, .265, .25, .072, '#8a8170', layer='rock', n=11)
    flag_stone(p, -.05, y + .212, .03, .11, .09, .05, '#968d7b', layer='rock', n=7)
    uv_scale(p, start, .6)

# ================================================================ flat roof pieces
def log_end(p, x, y, z0, z1, rad, droop=0.0, bark=True):
    """peeled pole end with weathered end grain: rings of colour, a split"""
    r = p.rng
    pts = [(x, y, z0), (x + r.uniform(-.008, .008), y - droop * .4 + r.uniform(-.006, .006), (z0 + z1) / 2), (x + r.uniform(-.012, .012), y - droop, z1 - .012)]
    limb_path(p, pts, [rad * 1.04, rad, rad * .97], '#7c6248', n=9, wob=.05, caps=(False, False), layer='wood')
    def ring(k, z, col):
        return [(pts[2][0] + math.sin(a) * rad * k, pts[2][1] + math.cos(a) * rad * k, z) for a in (2 * math.pi * j / 9 for j in range(9))]
    cols = [hexc('#6d543e'), hexc('#b39268'), hexc('#8d704f')]
    R = [ring(1.04, z1 - .016, 0), ring(.82, z1, 1), ring(.42, z1 + .002, 2)]
    loft(p, R, lambda i, j: cols[i], caps=(False, True), cap_c=hexc('#765a40'), layer='wood')
    a = r.uniform(0, 6.3)
    p.tri_soup([[(pts[2][0] + math.sin(a + d) * rad * k, pts[2][1] + math.cos(a + d) * rad * k, z1 + .004) for k, d in ((.08, 0), (.78, .12), (.78, -.02))]], '#3f3026', layer='flat')

def roof_log_end(p):
    """mertek ucu: one roof pole poking out below the earth lip. 0.20 x 0.20 x 0.45"""
    log_end(p, 0, 0.10, -0.04, 0.45, 0.094, droop=0.004)

def roof_brush_fringe(p):
    """cali sacak: layer of brush and reed squeezed out under the earth lip, 1 m, repeats. 0.18 high, 0.35 out"""
    r = p.rng; start = len(p.V)
    # packed mat: irregular front, same profile at both ends
    n = 5
    front = [0.17] + [r.uniform(.13, .21) for _ in range(n - 1)] + [0.17]
    sec = lambda x, f: [(x, .085, -.02), (x, .075, f * .7), (x, .105, f), (x, .15, f * .72), (x, .175, -.02)]
    cols = ['#6f5636', '#7d6440', '#8c7247', '#6a5435']
    loft(p, [sec(-.5 + i / n, front[i]) for i in range(n + 1)], lambda i, j: hexc(cols[(i % n * 3 + j) % 4]), caps=(False, False), layer='straw')
    for i in range(22):                                   # sticks of brush, crooked, drooping
        x = -.5 + (i + r.uniform(.1, .9)) / 22
        y = r.uniform(.075, .165); L = r.uniform(.24, .36); dx = r.uniform(-.11, .11)
        a = (x - dx * .4, y + .02, 0.02); b = (x + r.uniform(-.03, .03), y + r.uniform(-.01, .02), L * .65); c = (x + dx, y - r.uniform(.005, .085), L)
        p.tube([a, b, c], [.0095, .0065, .0018], r.choice(['#6b533a', '#86704a', '#a08a5e', '#5a4530']), seg=3, caps=False, layer='wood')
    for i in range(14):                                   # cut reed ends sticking out in a ragged row
        x = -.5 + (i + r.uniform(.2, .8)) / 14; y = r.uniform(.095, .15); z = r.uniform(.18, .27)
        p.tube([(x, y + .012, .05), (x + r.uniform(-.02, .02), y - .006, z)], [.012, .010], r.choice(['#b39c68', '#9a8356', '#c2ad7c']), seg=4, caps=True, layer='straw')
    for i in range(12):                                   # dry tufts
        x = -.5 + (i + .5) / 12 + r.uniform(-.02, .02)
        d = (r.uniform(-.55, .55), r.uniform(-.6, -.05), 1)
        face = (r.uniform(-.25, .25), 1, r.uniform(0, .5))
        p.card('straw_tuft', (x, r.uniform(.09, .15), r.uniform(.06, .13)), d, face, r.uniform(.15, .23), r.uniform(.10, .15),
               c=r.choice(['#d8ccb8', '#b8a890', '#e8e0d0', '#9c8c78']), normal=(0, .8, .6), flags=SHELTERED, sway=0.12, ao=True)
    for v in p.V[start:]: v[6] |= SHELTERED

def roof_spout_timber(p):
    """corten: hollowed half log, tilted out. 0.15 x 0.12 x 0.60"""
    C = '#80654a'
    def sec(z, y, k):
        q = [(-.050, 0), (.050, 0), (.075, .035), (.070, .085), (.045, .085), (.038, .042), (0, .030), (-.038, .042), (-.045, .085), (-.070, .085), (-.075, .035)]
        return [(a * k, y + b * k, z) for a, b in q]
    rings = [sec(-.03, .035, 1), sec(.30, .018, .97), sec(.60, .0, .9)]
    R = [np.array(x) for x in rings]
    for i in range(2):
        for j in range(11):
            k = (j + 1) % 11
            p.tri_soup([[R[i][j], R[i][k], R[i + 1][k], R[i + 1][j]]], C if not 4 <= j <= 7 else '#514031', layer='wood')
    # end grain
    e = rings[2]
    p.tri_soup([[e[0], e[1], e[2], e[5], e[6], e[7], e[10]], [e[2], e[3], e[4], e[5]], [e[10], e[7], e[8], e[9]]], '#9a7a58', layer='wood')

# ================================================================ stork
def stick(p, a, b, c, r0, col, kink=0.02):
    r = p.rng
    b = (b[0] + r.uniform(-kink, kink), b[1] + r.uniform(-kink, kink) * .5, b[2] + r.uniform(-kink, kink))
    p.tube([a, b, c], [r0, r0 * .85, r0 * .5], col, seg=3, caps=False, layer='wood')

def roof_stork_nest(p):
    """leylek yuvasi: wide untidy twig nest with a standing white stork. 0.90 x 1.20 x 0.90"""
    r = p.rng
    TW = ['#6b563f', '#54412f', '#836b4c', '#978066', '#47382a']
    loft(p, [round_ring(y, rr, 11) for y, rr in ((0.0, .19), (.05, .29), (.12, .33), (.175, .28), (.14, .12))],
         lambda i, j: hexc(['#4a3b2b', '#57452f', '#40342a'][(i * 5 + j * 3) % 3]), smooth=False, caps=(True, True), layer='straw')
    for i in range(68):
        a = r.uniform(0, 2 * math.pi); rad = r.uniform(.25, .42); y = r.uniform(.015, .205)
        if y < .06: rad *= .8
        span = r.uniform(.6, 1.35)
        def at(t, rr, yy): return (math.sin(a + t) * rr, max(.005, yy), math.cos(a + t) * rr)
        dy = r.uniform(-.07, .07)
        stick(p, at(-span / 2, rad * r.uniform(.8, 1.0), y - dy), at(0, rad, y), at(span / 2, rad * r.uniform(.9, 1.24), y + dy), r.uniform(.008, .015), r.choice(TW))
    for i in range(10):
        a = r.uniform(0, 6.3); rr = r.uniform(.05, .22)
        p.card('straw_tuft', (math.sin(a) * rr, .18, math.cos(a) * rr), (math.sin(a) * .9, r.uniform(.05, .4), math.cos(a) * .9), (0, 1, 0), .18, .13,
               c='#e8e0d0', normal=(0, 1, 0), flags=SHELTERED, sway=0, ao=True)
    # ---- the bird, built facing +z, then turned to stand side-on to the street
    WH, BK, RED = hexc('#e8e5dc'), hexc('#1c1b1d'), hexc('#c4432a')
    sh = dict(flags=SHELTERED)
    with p.at((0.02, 0, -0.01), ry=68):
        body = [(0, .665, -.215), (0, .665, -.16), (0, .672, -.08), (0, .695, .015), (0, .735, .085), (0, .785, .125),
                (0, .855, .128), (0, .925, .108), (0, .99, .108), (0, 1.045, .128), (0, 1.082, .158), (0, 1.088, .192), (0, 1.078, .222)]
        rad = [.018, .065, .112, .122, .092, .056, .036, .030, .029, .031, .043, .038, .016]
        limb_path(p, body, rad, WH, n=8, squash=1.0, layer='flat', **sh)
        # folded wing: white coverts in front, black flight feathers reaching past the tail
        for s in (-1, 1):
            path = [(s * .072, .742, .085), (s * .108, .728, .02), (s * .112, .705, -.07), (s * .093, .682, -.16), (s * .055, .652, -.25), (s * .022, .625, -.335)]
            rr = [.022, .060, .078, .070, .046, .010]
            rings = []
            for i, o in enumerate(path):
                o = np.array(o)
                rings.append([o + np.array((math.cos(a) * rr[i] * .34, math.sin(a) * rr[i], 0)) for a in (2 * math.pi * j / 6 for j in range(6))])
            loft(p, rings[:3], WH, smooth=True, caps=(True, False), layer='flat', **sh)
            loft(p, rings[2:], BK, smooth=True, caps=(False, True), layer='flat', **sh)
            for k, (dy, dz) in enumerate(((-.035, -.345), (.0, -.375), (.028, -.34))):          # primary tips
                p.leaf((s * .045, .665 + dy * .6, -.23), (-s * .18, -.25 + dy, -1), (s, .25, 0), abs(dz + .23) + .04, .04, BK, layer='flat', **sh)
            p.leaf((s * .098, .72, -.02), (-s * .1, -.35, -1), (s, .1, 0), .15, .055, BK, layer='flat', **sh)
        p.leaf((0, .675, -.19), (0, -.28, -1), (0, 1, 0), .13, .09, WH, layer='flat', **sh)          # white tail
        # bill: long, red, slightly drooping
        limb_path(p, [(0, 1.076, .212), (0, 1.052, .29), (0, 1.018, .365), (0, .985, .418)], [.019, .0135, .009, .0025], RED, n=6, layer='flat', **sh)
        for s in (-1, 1):
            p.ellipsoid((s * .037, 1.096, .19), (.008, .010, .011), '#17140f', seg=4, rings=2, layer='flat', **sh)
            p.tube([(s * .034, 1.092, .198), (s * .018, 1.081, .222)], [.006, .004], BK, seg=4, layer='flat', **sh)
        # legs: thigh feathers, long red shank, backward joint, three toes forward
        for s, dz in ((-1, -.035), (1, .045)):
            x = s * .052
            limb_path(p, [(x * .9, .66, dz * .2), (x, .565, dz * .5 - .012)], [.035, .014], WH, n=7, layer='flat', **sh)
            limb_path(p, [(x, .575, dz * .5 - .01), (x, .43, dz - .035), (x, .41, dz - .034), (x, .225, dz)], [.0125, .014, .0135, .0105], RED, n=6, layer='flat', **sh)
            for a in (-.55, 0, .55, math.pi):
                L = .085 if abs(a) < 2 else .04
                p.tube([(x, .228, dz), (x + math.sin(a) * L * .6, .222, dz + math.cos(a) * L * .6), (x + math.sin(a) * L, .198, dz + math.cos(a) * L)], [.009, .007, .002], RED, seg=4, caps=False, layer='flat', **sh)

# ================================================================ roller, swallow mound, dish
def roof_loghone(p):
    """log tasi: barrel shaped stone roller with a pin in each end and its wooden pull yoke lying ready. 0.72 x 0.35 x 0.70"""
    r = p.rng; C = '#8d877a'
    n = 16; rows = [(-.285, .122), (-.262, .150), (-.14, .165), (0, .171), (.14, .166), (.262, .151), (.285, .122)]
    bump = [r.uniform(-.005, .005) for _ in range(n)]
    zc = -0.175
    def ring(x, rr, j=.0035):
        return [(x + r.uniform(-j, j), .172 + math.cos(2 * math.pi * i / n) * (rr + bump[i] + r.uniform(-j, j)), zc + math.sin(2 * math.pi * i / n) * (rr + bump[i] + r.uniform(-j, j))) for i in range(n)]
    start = len(p.V)
    loft(p, [ring(x, rr) for x, rr in rows], C, smooth=True, caps=(False, False), layer='lime')
    for s in (-1, 1):                                                    # end face with its socket
        R = [ring(s * .285, .122, .002), ring(s * .292, .050, 0), ring(s * .262, .036, 0)]
        cols = [hexc('#9a9385'), hexc('#8d8678'), hexc('#35302a')]
        loft(p, R, lambda i, j: cols[i], caps=(False, True), layer='lime')
    WD = '#705338'
    for s in (-1, 1):                                                    # pin in the socket, arm down to the roof
        limb_path(p, [(s * .26, .172, zc), (s * .365, .172, zc)], [.026, .024], WD, n=7, layer='wood')
        beam(p, (s * .335, .185, zc - .03), (s * .30, .028, .30), .040, .046, WD, layer='wood')
        peg(p, (s * .366, .172, zc), 'x' if s > 0 else '-x', r=.014, L=.012)
    limb_path(p, [(-.35, .030, .31), (0, .034, .315), (.35, .030, .31)], [.027, .030, .027], '#7c5e40', n=7, layer='wood')

def roof_kirlangic_mound(p):
    """kirlangic ortu seen from the roof: lumpy earth mound, faintly stepped by the turning timber frames, a small roof light on top. 2.4 x 0.9"""
    r = p.rng; n = 22
    def ring(y, a, k, j):
        out = []
        for i in range(n):
            t = 2 * math.pi * (i + .5) / n
            c, s = math.cos(t), math.sin(t)
            q = 2 + 7 * (1 - k)
            rad = (abs(c) ** q + abs(s) ** q) ** (-1 / q)
            o = math.pi / 8
            oc = math.cos(o) / math.cos((t + o) % (2 * o) - o)          # octagon
            rr = a * (rad * (1 - k) + oc * 1.06 * k) * (1 + r.uniform(-j, j))
            out.append((s * rr, y + r.uniform(-j, j) * .55 * (y > 0), c * rr))
        return out
    levels = [(-.02, 1.19, .1, .012), (.05, 1.13, .2, .03), (.11, 1.01, .3, .04), (.15, .90, .45, .035), (.25, .855, .6, .03), (.31, .76, .4, .04),
              (.35, .66, .2, .035), (.44, .62, .3, .035), (.50, .52, .6, .035), (.54, .45, .8, .03), (.63, .42, .9, .025), (.70, .34, .5, .03), (.72, .22, .3, .0)]
    cols = [hexc(x) for x in ('#a08566', '#94795a', '#ab9070', '#9c8262')]
    pick = [[r.choice(cols) for _ in range(n)] for _ in levels]
    loft(p, [ring(*v) for v in levels], lambda i, j: pick[i][j % n], smooth=True, caps=(False, True), layer='soil')
    # timber frame and little hatch window in the crown
    p.box(0, .70, 0, .52, .075, .52, '#5c4633', bevel=.012, layer='wood')
    for s in (-1, 1):
        beam(p, (s * .23, .80, -.30), (s * .23, .80, .30), .07, .06, '#6b513a', layer='wood')
        beam(p, (-.30, .835, s * .21), (.30, .835, s * .21), .065, .05, '#62482f', layer='wood')
    p.box(0, .772, 0, .36, .06, .30, SOOT, bevel=0, skip='y', layer='flat')
    for s in (-1, 1): p.box(s * .09, .855, 0, .165, .025, .36, '#6e5640', bevel=.006, layer='wood')
    def at_height(y):                                                    # radius of the mound at a height
        for (y0, a0, *_), (y1, a1, *_) in zip(levels, levels[1:]):
            if y0 <= y <= y1: return a0 + (a1 - a0) * (y - y0) / (y1 - y0)
        return .3
    start = len(p.V)
    for i in range(12):                                                  # stones that hold the earth on the ledges
        a = i * 2.4 + r.uniform(-.3, .3); y = r.choice([.10, .12, .30, .32, .50, .03]); rr = at_height(y) * .98
        s = r.uniform(.04, .085)
        flag_stone(p, math.sin(a) * rr, y - .02, math.cos(a) * rr, s, s * .8, s * .75, r.choice(['#8b8374', '#9a9282', '#7c7466']), layer='rock', n=5)
    uv_scale(p, start, .8)

def roof_satellite_dish(p):
    """canak anten: white offset dish on a bent mast from the wall, feed arm and cable. 0.90 x 1.0 x 0.60"""
    WHT = '#d9d8d2'; GR = '#8c8f91'
    p.box(0, 0.05, 0.012, 0.12, 0.20, 0.024, GR, bevel=0.004, skip='z', **FE)
    p.tube([(0, .15, .02), (0, .15, .19), (0, .19, .23), (0, .56, .23)], .022, GR, seg=5, **FE)
    p.box(0, .48, .262, .10, .14, .06, GR, bevel=.008, **FE)
    c = np.array((0, .57, .32)); tilt = math.radians(24)
    ax = np.array((0, math.sin(tilt), math.cos(tilt))); up = np.array((0, math.cos(tilt), -math.sin(tilt))); sx = np.array((1.0, 0, 0))
    def ring(k, back):
        d = -0.085 * (1 - k * k) - back
        return [c + sx * math.sin(a) * .43 * k + up * math.cos(a) * .43 * k + ax * (d + .085) for a in (2 * math.pi * j / 14 for j in range(14))]
    def bowl(back, sign, col):
        ks = [0.001, .6, 1.0]
        P, N = [], []
        for k in ks:
            for q in ring(k, back):
                P.append(q); rv = q - c
                N.append(norm(ax - sx * np.dot(rv, sx) * .9 - up * np.dot(rv, up) * .9) * sign)
        T = []
        for i in range(2):
            for j in range(14):
                a, b = i * 14 + j, i * 14 + (j + 1) % 14
                for tri in ((a, b, b + 14), (a, b + 14, a + 14)):
                    x, y, z = tri
                    T.append(tri if np.dot(np.cross(P[y] - P[x], P[z] - P[x]), ax * sign) > 0 else (x, z, y))
        p.add(P, N, [(float(np.dot(q, sx)), float(np.dot(q, up))) for q in P], T, col, **FE)
    bowl(0, 1, WHT); bowl(.012, -1, '#b9b9b4')
    rim = ring(1.0, .006)
    p.tube(rim, .012, WHT, seg=3, closed=True, **FE)
    tip = c + ax * .27 - up * .16
    p.tube([c - up * .42 + ax * .085, tip], .009, GR, seg=4, **FE)
    for s in (-1, 1): p.tube([c + sx * s * .37 - up * .21 + ax * .075, tip], .0045, GR, seg=3, caps=False, **FE)
    p.box(tip[0], tip[1] - .035, tip[2], .055, .06, .075, '#54575a', bevel=.012, **FE)
    p.tube([tip - (0, .03, 0), c - up * .40 + ax * .05, (0.02, .30, .25), (0.04, .10, .10), (0.05, .02, .012)], .006, '#2c2c2c', seg=3, caps=False, **FE)

PARTS = {f.__name__: f for f in (
    prj_bracket_eliboh, prj_bracket_strut, prj_bracket_curved_plank, prj_bracket_stacked_beams, prj_bracket_stone_corbel, prj_bracket_iron_scroll,
    prj_bracket_eave, prj_joist_end, prj_fretwork_arch, prj_door_hood,
    str_post_hayat, str_post_square, str_post_turned, str_post_log, str_column_stone, str_rail_turned_1m, str_rail_plank_1m, str_rail_fretsawn_1m,
    str_rail_iron_1m, str_rail_cross_1m, str_steps_entry, str_ladder_hand, str_beam_button,
    roof_chimney_mugla, roof_chimney_plaster, roof_chimney_tiled_hood, roof_chimney_stone, roof_chimney_mud, roof_stork_nest, roof_spout_timber,
    roof_log_end, roof_brush_fringe, roof_loghone, roof_kirlangic_mound, roof_satellite_dish)}
