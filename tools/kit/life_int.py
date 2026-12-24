"""house furniture of parts_life. Pivot floor (bottom centre) or wall (bottom centre on the wall face, +z into the room)."""
import math
import numpy as np
from kitlib import Part, hexc, norm, arch_points, EMIT, SHELTERED
from life_lib import rgb, tone, mix, smooth01, noise3, spline, blade

PAINT = '#efe9e0'                                   # tintable: near white, the engine supplies the paint colour
W = dict(layer='wood', tint=1)                      # painted / stained timber
CL = dict(layer='cloth', tint=1)                    # textile in the house colour
CF = dict(layer='cloth')                            # textile with its own colour
BRASS = '#b59048'; COPPER = '#b8724a'; TINNED = '#aaa69a'; IRON = '#33302d'
WHITE = '#e8e3d6'; LACE = '#ece7da'; DEEP = '#2b2320'

# ------------------------------------------------------------------ small builders
def quad(p, a, b, c, d, col, uv=None, **kw):
    """flat quad, ccw seen from its visible side"""
    P = [np.array(v, float) for v in (a, b, c, d)]
    n = norm(np.cross(P[1] - P[0], P[2] - P[0]) + np.cross(P[2] - P[0], P[3] - P[0]))
    if uv is None:
        ax = int(np.argmax(np.abs(n)))
        uv = [(v[2], v[1]) if ax == 0 else (v[0], v[2]) if ax == 1 else (v[0], v[1]) for v in P]
    p.add(P, [n] * 4, uv, [(0, 1, 2), (0, 2, 3)], col, **kw)

def xprism(p, prof, x0, x1, col, caps=True, smooth=55, **kw):
    """a cross section [(z, y)] running from x0 to x1: mattresses, boards with mouldings. Joins seamlessly end to end."""
    n = len(prof)
    area = sum(prof[i][0] * prof[(i + 1) % n][1] - prof[(i + 1) % n][0] * prof[i][1] for i in range(n))
    if area < 0: prof = prof[::-1]
    en = []
    for i in range(n):
        a, b = np.array(prof[i]), np.array(prof[(i + 1) % n]); e = b - a
        en.append(norm((e[1], -e[0])))
    cosl = math.cos(math.radians(smooth)); v = 0.0
    for i in range(n):
        a, b = prof[i], prof[(i + 1) % n]
        na, nb = en[i], en[i]
        if np.dot(en[i - 1], en[i]) > cosl: na = norm(en[i - 1] + en[i])
        if np.dot(en[(i + 1) % n], en[i]) > cosl: nb = norm(en[(i + 1) % n] + en[i])
        ln = math.dist(a, b)
        P = [(x0, a[1], a[0]), (x0, b[1], b[0]), (x1, b[1], b[0]), (x1, a[1], a[0])]
        N = [(0, na[1], na[0]), (0, nb[1], nb[0]), (0, nb[1], nb[0]), (0, na[1], na[0])]
        UV = [(x0, v), (x0, v + ln), (x1, v + ln), (x1, v)]
        T = [(0, 1, 2), (0, 2, 3)]
        if np.dot(np.cross(np.subtract(P[1], P[0]), np.subtract(P[2], P[0])), np.add(N[0], N[1])) < 0: T = [(0, 2, 1), (0, 3, 2)]
        p.add(P, N, UV, T, col, **kw); v += ln
    if caps:
        for x, s in ((x0, -1), (x1, 1)):
            f = [(x, y, z) for z, y in prof]
            nn = np.zeros(3)
            for i in range(n): nn += np.cross(f[i], f[(i + 1) % n])
            if nn[0] * s < 0: f = f[::-1]
            p.tri_soup([f], col, **kw)

def cushion(p, w, h, t, col, n=6, pinch=0.04, base=0.0, back_n=None, back_t=None, **kw):
    """a stuffed square cushion in the xy plane (w x h, thickness t along z), centred on x, bottom at y=0."""
    def pt(u, v, side):
        k = 1 - pinch * (1 - u * u) * v * v; l = 1 - pinch * (1 - v * v) * u * u
        fill = max(0.0, 1 - abs(u) ** 3.5) ** .42 * max(0.0, 1 - abs(v) ** 3.5) ** .42
        return np.array((u * w / 2 * k, h / 2 + v * h / 2 * l, side * ((t / 2 if side > 0 or back_t is None else back_t) * fill + base)))
    for side, n in ((1, n), (-1, back_n or n)):
        G = [[pt(math.sin((i / n * 2 - 1) * math.pi / 2), math.sin((j / n * 2 - 1) * math.pi / 2), side) for j in range(n + 1)] for i in range(n + 1)]
        P, N, UV, T = [], [], [], []
        for i in range(n + 1):
            for j in range(n + 1):
                du = G[min(i + 1, n)][j] - G[max(i - 1, 0)][j]; dv = G[i][min(j + 1, n)] - G[i][max(j - 1, 0)]
                nn = norm(np.cross(du, dv)) * side
                if np.linalg.norm(nn) < .5: nn = np.array((0, 0, side))
                P.append(G[i][j]); N.append(nn); UV.append((G[i][j][0], G[i][j][1]))
        for i in range(n):
            for j in range(n):
                a, b, c, d = i * (n + 1) + j, (i + 1) * (n + 1) + j, (i + 1) * (n + 1) + j + 1, i * (n + 1) + j + 1
                T += [(a, b, c), (a, c, d)] if side > 0 else [(a, c, b), (a, d, c)]
        p.add(P, N, UV, T, col, **kw)

def soft(p, x, y, z, w, h, d, r, col, skip='', **kw):
    """rounded box (folded bedding, quilts, loaves): centre x, z, bottom y"""
    half = np.array((w, h, d)) / 2; r = min(r, min(half) * .98); inner = half - r
    ctr = np.array((x, y + h / 2, z))
    def axis(a): return [-1.0, -0.72, 0.72, 1.0] if half[a] > r * 1.2 else [-1.0, 0.0, 1.0]
    for ax in range(3):
        u, v = [(2, 1), (0, 2), (0, 1)][ax]
        for s in (-1, 1):
            if 'xXyYzZ'[ax * 2 + (s > 0)] in skip: continue
            us, vs = axis(u), axis(v)
            P, N, UV, T = [], [], [], []
            for a in us:
                for b in vs:
                    q = np.zeros(3); q[ax] = s * half[ax]; q[u] = a * half[u]; q[v] = b * half[v]
                    c = np.clip(q, -inner, inner); nn = norm(q - c)
                    P.append(ctr + c + nn * r); N.append(nn); UV.append((q[u] + ctr[u], q[v] + ctr[v]))
            m = len(vs)
            for i in range(len(us) - 1):
                for j in range(m - 1):
                    a, b, c, e = i * m + j, (i + 1) * m + j, (i + 1) * m + j + 1, i * m + j + 1
                    for tri in ((a, b, c), (a, c, e)):
                        nn = np.cross(P[tri[1]] - P[tri[0]], P[tri[2]] - P[tri[0]])
                        T.append(tri if np.dot(nn, N[tri[0]] + N[tri[1]] + N[tri[2]]) > 0 else (tri[0], tri[2], tri[1]))
            p.add(P, N, UV, T, col, **kw)

def seam(p, w, h, pinch, col, r=0.007, **kw):
    """cord sewn round the edge of a cushion() of the same size"""
    pts = []
    for side in range(4):
        for i in range(4):
            t = i / 4 * 2 - 1
            u, v = [(t, -1), (1, t), (-t, 1), (-1, -t)][side]
            pts.append((u * w / 2 * (1 - pinch * (1 - u * u) * v * v), h / 2 + v * h / 2 * (1 - pinch * (1 - v * v) * u * u), 0.0))
    p.tube(pts, r, col, seg=3, closed=True, **kw)

def lace(p, x0, x1, y, drop, z, n, col=LACE, z2=None, **kw):
    """hanging scalloped edging in the xy plane, seen from +z. z2: z of the lower edge (leans out)."""
    z2 = z if z2 is None else z2; w = (x1 - x0) / n
    for i in range(n):
        a = x0 + i * w; m = y - drop
        pts = [(a, y, z), (a, y - drop * .42, z + (z2 - z) * .42), (a + w * .25, y - drop * .82, z + (z2 - z) * .82), (a + w * .5, m, z2),
               (a + w * .75, y - drop * .82, z + (z2 - z) * .82), (a + w, y - drop * .42, z + (z2 - z) * .42), (a + w, y, z)]
        p.tri_soup([pts], col, **kw)

def rosette(p, x, y, z, r, c, petals=8, depth=0.012, **kw):
    """carved flower facing +z"""
    for i in range(petals):
        a = 2 * math.pi * i / petals; b = math.pi / petals * .82
        tip = (x + math.sin(a) * r, y + math.cos(a) * r, z + depth * .25)
        l = (x + math.sin(a - b) * r * .62, y + math.cos(a - b) * r * .62, z)
        rr = (x + math.sin(a + b) * r * .62, y + math.cos(a + b) * r * .62, z)
        mid = (x + math.sin(a) * r * .55, y + math.cos(a) * r * .55, z + depth)
        for f in ((( x, y, z + depth * .4), l, mid), (l, tip, mid), (tip, rr, mid), (rr, (x, y, z + depth * .4), mid)):
            f = [np.array(v) for v in f]
            if np.cross(f[1] - f[0], f[2] - f[0])[2] < 0: f = f[::-1]
            p.tri_soup([f], c, **kw)
    q = [(x + r * .24, y, z), (x, y + r * .24, z), (x - r * .24, y, z), (x, y - r * .24, z)]
    for i in range(4): p.tri_soup([[q[i], q[(i + 1) % 4], (x, y, z + depth * 1.5)]], c, **kw)

def back_face(p, x0, x1, y0, y1, c, z=0.004, **kw):
    """closes a wall piece from behind: a cut-away may remove the wall it stands on"""
    quad(p, (x1, y0, z), (x0, y0, z), (x0, y1, z), (x1, y1, z), c, **kw)

def panel(p, x, y, w, h, z, c, carve=None, **kw):
    """raised field in a moulded surround, front at about z + 0.022"""
    t = min(0.028, w * .12)
    a, b, d, e = x - w / 2 + t / 2, x + w / 2 - t / 2, y + t / 2, y + h - t / 2
    path = [(a, d, z), (b, d, z), (b, e, z), (a, e, z), (a, d, z)]
    for k in range(4):                                   # mitred moulding
        u, v = np.array(path[k]), np.array(path[k + 1]); along = norm(v - u); inn = np.cross((0, 0, 1), along)
        o0, o1 = u - along * t / 2 - inn * t / 2, v + along * t / 2 - inn * t / 2
        i0, i1 = u + along * t / 2 + inn * t / 2, v - along * t / 2 + inn * t / 2
        r0, r1 = u + (0, 0, .018), v + (0, 0, .018)
        p.tri_soup([[o0, o1, r1, r0], [r0, r1, i1, i0]], c, **kw)
    p.box(x, y + t * 1.7, z + .006, w - t * 3.4, h - t * 3.4, 0.014, c, bevel=0.007, skip='z', **kw)
    cy = y + h / 2
    if carve == 'diamond':
        dx, dy = (w - t * 4.4) / 2, (h - t * 4.4) / 2
        out = [(x, cy + dy), (x - dx, cy), (x, cy - dy), (x + dx, cy)]
        ins = [(x + (a - x) * .62, cy + (b - cy) * .62) for a, b in out]
        with p.at((0, 0, z + .016)): p.extrude(out, 0.008, c, bevel=0.002, holes=(ins,), back=False, **kw)
        rosette(p, x, cy, z + .014, min(dx, dy) * .5, c, 6, 0.008, **kw)
    elif carve == 'oval':
        rx, ry = (w - t * 5) / 2, (h - t * 5) / 2
        p.tube([(x + rx * math.sin(a), cy + ry * math.cos(a), z + .015) for a in [i * math.pi / 6 for i in range(12)]], 0.007, c, seg=3, closed=True, **kw)
        rosette(p, x, cy, z + .012, min(rx, ry) * .55, c, 6, 0.007, **kw)
    elif carve == 'rosette':
        rosette(p, x, cy, z + .013, min(w, h) * .30, c, 8, 0.012, **kw)

def knob(p, x, y, z, c=BRASS, r=0.016):
    with p.at((x, y, z), rx=90):
        p.lathe([(r * .9, 0), (r * .4, r * .5), (r, r * 1.3), (0.001, r * 2)], c, seg=7, layer='metal')

def vessel(p, x, y, z, prof, c, seg=7, layer='metal', k=1.0, **kw):
    with p.at((x, y, z), s=(k, k, k)):
        p.lathe(prof, c, seg=seg, layer=layer, **kw)

EWER = [(0.033, 0), (0.052, 0.050), (0.040, 0.085), (0.016, 0.112), (0.015, 0.150), (0.026, 0.165), (0.001, 0.170)]
BOWL = [(0.032, 0), (0.068, 0.052), (0.058, 0.052), (0.001, 0.016)]
JUG = [(0.030, 0), (0.052, 0.045), (0.024, 0.095), (0.022, 0.120), (0.032, 0.132), (0.001, 0.128)]

def spout_handle(p, x, y, z, c, k=1.0, layer='metal'):
    p.tube([(x + .040 * k, y + .055 * k, z), (x + .072 * k, y + .095 * k, z), (x + .085 * k, y + .150 * k, z)], [0.011 * k, 0.007 * k, 0.005 * k], c, seg=4, layer=layer)
    p.tube([(x - .016 * k, y + .145 * k, z), (x - .066 * k, y + .130 * k, z), (x - .072 * k, y + .080 * k, z), (x - .045 * k, y + .055 * k, z)], 0.007 * k, c, seg=4, caps=False, layer=layer)

def fire(p, x, y, z, k=1.0):
    r = p.rng
    for i, (a, b) in enumerate((((-.17, .02, .05), (.13, .06, -.05)), ((.18, .02, .06), (-.11, .09, -.02)), ((-.06, .02, -.08), (.05, .11, .06)))):
        p.tube([(x + a[0] * k, y + a[1], z + a[2]), (x + b[0] * k, y + b[1], z + b[2])], [0.032 * k, 0.026 * k], '#4a3224', seg=5, layer='bark')
    for i in range(9):
        p.ellipsoid((x + r.uniform(-.14, .14) * k, y + .012, z + r.uniform(-.06, .07)), (0.034 * k, 0.012, 0.028), r.choice(['#e0561a', '#8a2a10', '#f08a20']), seg=4, rings=2, noise=.3, flags=EMIT, ao=False)
    for i, (dx, hh, w) in enumerate(((-.075, .17, .07), (.0, .27, .10), (.07, .20, .075), (-.02, .16, .06), (.035, .13, .05))):
        dz = (i % 3 - 1) * .022
        blade(p, [(x + dx * k, y + .04, z + dz), (x + (dx + r.uniform(-.02, .02)) * k, y + .04 + hh * .5 * k, z + dz), (x + (dx + r.uniform(-.03, .03)) * k, y + .04 + hh * k, z + dz)],
              [w * .55 * k, w * k * .8, 0.004], '#e8641a' if i < 3 else '#f2a12c', face=(0, 0, 1), thick=0.012, flags=EMIT, ao=False)
        blade(p, [(x + dx * k * .9, y + .05, z + dz + .014), (x + dx * k, y + .05 + hh * .5 * k, z + dz + .014)],
              [w * .4 * k, 0.003], '#f5c04a', face=(0, 0, 1), thick=0.006, flags=EMIT, ao=False)

# ------------------------------------------------------------------ sofra: cloth, wooden drum, copper tray, food
def int_sofra(p):
    r = p.rng; n = 24
    # floor cloth with woven rings
    rings = [(0.0, '#d8cfb8'), (0.30, '#d8cfb8'), (0.34, '#8e2f26'), (0.40, '#d8cfb8'), (0.43, '#2f3a5a'), (0.455, '#d8cfb8'), (0.495, None)]
    wob = [1 + r.uniform(-.018, .012) for _ in range(n)]
    def cp(rad, i): k = wob[i % n] if rad > .42 else 1; a = 2 * math.pi * i / n; return (rad * k * math.sin(a), 0.012 if rad < .49 else 0.003, rad * k * math.cos(a))
    for (r0, c), (r1, _) in zip(rings, rings[1:]):
        for i in range(n):
            if r0 == 0: p.tri_soup([[(0, .012, 0), cp(r1, i), cp(r1, i + 1)]], c, **CF)
            else: quad(p, cp(r0, i), cp(r1, i), cp(r1, i + 1), cp(r0, i + 1), c, **CF)
    # drum (kasnak)
    p.lathe([(0.235, 0.012), (0.245, 0.030), (0.222, 0.040), (0.215, 0.160), (0.240, 0.170), (0.240, 0.186)], '#8a6038', seg=16, layer='boards')
    # tinned copper tray with raised rim
    p.lathe([(0.20, 0.186), (0.395, 0.190), (0.425, 0.214), (0.412, 0.218), (0.385, 0.202), (0.001, 0.200)], '#b98a66', seg=28, layer='metal')
    p.lathe([(0.300, 0.2012), (0.270, 0.2018)], '#d6b48e', seg=28, layer='metal')
    y = 0.200
    # flat breads, stacked, one torn
    for i, (x, z, rad) in enumerate(((-0.205, 0.045, 0.125), (-0.19, 0.06, 0.112))):
        with p.at((x, y + i * .017, z), ry=r.uniform(0, 360), s=(1, 1, .86)):
            p.lathe([(0.001, 0), (rad * .94, 0.001), (rad, 0.010), (rad * .86, 0.019), (rad * .4, 0.022), (0.001, 0.020)], '#c29255' if i else '#b98644', seg=13, layer='mud', smooth_angle=70)
    for _ in range(6):
        p.ellipsoid((-0.19 + r.uniform(-.07, .07), y + .038, 0.06 + r.uniform(-.06, .06)), (0.013, 0.004, 0.011), '#8d5a28', seg=4, rings=2)
    # bowls of soup, yoghurt, a plate of olives
    for x, z, soup in ((0.08, 0.24, '#b4511f'), (0.215, -0.04, '#c98a2c'), (-0.045, -0.235, '#e6e0d0')):
        vessel(p, x, y, z, BOWL, COPPER, seg=9, k=1.05)
        vessel(p, x, y, z, [(0.059, 0.042), (0.001, 0.046)], soup, seg=9, layer='flat')
    vessel(p, 0.14, y, -0.22, [(0.001, 0), (0.06, 0.002), (0.082, 0.018), (0.074, 0.018), (0.055, 0.008), (0.001, 0.008)], '#d9d2c0', seg=11, layer='flat')
    for i in range(7):
        a = i * 2.4; k = .012 + .005 * i
        p.ellipsoid((0.14 + k * math.cos(a), y + .017, -0.22 + k * math.sin(a)), (0.012, 0.010, 0.015), '#35301c', seg=4, rings=3)
    vessel(p, 0.0, y, 0.0, EWER, COPPER, seg=8, k=0.78)
    spout_handle(p, 0, y, 0, COPPER, 0.78)
    for x, z, a in ((0.20, 0.19, -35), (-0.16, -0.17, 130)):
        with p.at((x, y + .012, z), ry=a):
            p.tube([(0, 0.004, -0.09), (0, 0, 0.04)], 0.007, '#9a6c3c', seg=5, layer='wood')
            p.ellipsoid((0, 0, 0.065), (0.022, 0.008, 0.033), '#a87844', seg=6, rings=3, layer='wood')

# ------------------------------------------------------------------ kilim: uneven edge, woven field, tinted borders, fringe
def int_kilim(p):
    r = p.rng
    xs = [-0.975, -0.875, -0.815, -0.755, 0.755, 0.815, 0.875, 0.975]
    zs = [-1.43, -1.33, -1.27, -1.21, -0.8, -0.4, 0.0, 0.4, 0.8, 1.21, 1.27, 1.33, 1.43]
    off = {}
    def P(i, j):
        if (i, j) not in off:
            x, z = xs[i], zs[j]
            ex = r.uniform(-.018, .022) if i in (0, len(xs) - 1) else r.uniform(-.004, .004)
            ez = r.uniform(-.012, .012) if j in (0, len(zs) - 1) else 0
            off[(i, j)] = (x + ex, 0.011 + .004 * noise3((x, 0, z), 7), z + ez)
        return off[(i, j)]
    nx, nz = len(xs) - 1, len(zs) - 1
    for i in range(nx):
        for j in range(nz):
            ring = min(i, nx - 1 - i, j, nz - 1 - j)
            q = (P(i, j), P(i, j + 1), P(i + 1, j + 1), P(i + 1, j))
            if ring == 0: quad(p, *q, PAINT, layer='cloth', tint=1, rand=.4)
            elif ring == 1: quad(p, *q, '#d9c9a0', layer='cloth', rand=.4)
            elif ring == 2: quad(p, *q, '#2a3350', layer='cloth', rand=.4)
            else: quad(p, *q, '#ffffff', layer='kilim', rand=0)
    edge = [(0, j) for j in range(nz + 1)] + [(i, nz) for i in range(1, nx + 1)] + [(nx, j) for j in range(nz - 1, -1, -1)] + [(i, 0) for i in range(nx - 1, 0, -1)]
    for k in range(len(edge)):
        a, b = np.array(P(*edge[k])), np.array(P(*edge[(k + 1) % len(edge)]))
        q = [a, (a[0], 0.0, a[2]), (b[0], 0.0, b[2]), b]
        if np.dot(np.cross(np.subtract(q[1], q[0]), np.subtract(q[2], q[0])), (a[0] + b[0], 0, (a[2] + b[2]))) < 0: q = q[::-1]
        quad(p, *q, PAINT, layer='cloth', tint=1)
    for s in (-1, 1):                                   # knotted fringe
        x = -0.965
        while x < 0.965:
            L = r.uniform(.055, .072); dx = r.uniform(-.014, .014); z = s * 1.428
            f = [(x, 0.010, z), (x + .022, 0.010, z), (x + .011 + dx, 0.002, z + s * L)]
            p.tri_soup([f if s < 0 else f[::-1]], '#d9cfb4', **CF)
            x += .039

# ------------------------------------------------------------------ cushions and divans
def bulge(x, y, w, h, t):
    """front surface of a cushion() at (x, y)"""
    u, v = x / (w / 2), (y - h / 2) / (h / 2)
    return t / 2 * max(0.0, 1 - abs(u) ** 3.5) ** .42 * max(0.0, 1 - abs(v) ** 3.5) ** .42

def motif(p, x, y, k, zf):
    """embroidered diamonds lying on the curved face zf(x, y)"""
    for i, (s, c) in enumerate(((1.0, LACE), (0.70, '#2f4a38'), (0.42, '#c79a3a'), (0.18, '#2a3350'))):
        n = (2, 2, 1, 1)[i]
        def at(a, b):                                    # a, b in 0..1 across the diamond
            dx, dy = (a - b) * k * s, (a + b - 1) * k * s
            return (x + dx, y + dy, zf(x + dx, y + dy) + .004 + i * .0022)
        for a in range(n):
            for b in range(n):
                quad(p, at(a / n, b / n), at((a + 1) / n, b / n), at((a + 1) / n, (b + 1) / n), at(a / n, (b + 1) / n), c, **CF)

def int_cushion_floor(p):
    with p.at((0, 0.048, 0.26), rx=-90):
        cushion(p, 0.54, 0.52, 0.25, PAINT, n=7, pinch=.07, back_n=1, back_t=0.0, **CL)
        zf = lambda x, y: bulge(x, y, 0.54, 0.52, 0.25)
        motif(p, 0, 0.26, 0.135, zf)
        for yy in (0.075, 0.445):                        # woven bands either side of the motif
            for col, dy, wd in (('#d9c9a0', 0, .022), ('#2a3350', .030 if yy < .26 else -.030, .012)):
                for i in range(8):
                    a, b = -.225 + i * .45 / 8, -.225 + (i + 1) * .45 / 8
                    quad(p, *[(x, y, zf(x, y) + .004) for x, y in ((a, yy + dy - wd / 2), (b, yy + dy - wd / 2), (b, yy + dy + wd / 2), (a, yy + dy + wd / 2))], col, **CF)
    pts = []
    for i in range(24):                                  # piping along the seam
        side, t = i // 6, (i % 6) / 6 * 2 - 1
        u, v = [(t, -1), (1, t), (-t, 1), (-1, -t)][side]
        pts.append((u * 0.27 * (1 - .07 * (1 - u * u) * v * v), 0.048, -v * 0.26 * (1 - .07 * (1 - v * v) * u * u)))
    p.tube(pts, 0.008, LACE, seg=3, closed=True, **CF)
    for i in range(24):                                  # gusset from the seam down to the floor
        a, b = np.array(pts[i]), np.array(pts[(i + 1) % 24])
        q = [a, (a[0] * .93, 0.0, a[2] * .93), (b[0] * .93, 0.0, b[2] * .93), b]
        if np.dot(np.cross(np.subtract(q[1], q[0]), np.subtract(q[2], q[0])), (a[0] + b[0], 0, a[2] + b[2])) < 0: q = q[::-1]
        quad(p, *q, PAINT, **CL)
    for sx in (-1, 1):
        for sz in (-1, 1):
            p.tube([(sx * .268, .048, sz * .258), (sx * .292, .012, sz * .280)], [0.006, 0.014], '#c9a23c', seg=4, **CF)

def back_cushion(p, x, w, h, z, lean=-9, flap=True):
    with p.at((x, 0.395, z), rx=lean):
        cushion(p, w, h, 0.17, PAINT, n=5, pinch=.05, base=0.004, back_n=3, **CL)
        seam(p, w, h, .05, LACE, **CF)
        zf = lambda x, y: bulge(x, y, w, h, 0.17) + 0.004
        motif(p, 0, h * .34, min(w, h) * .15, zf)
        if flap:                                         # white crochet cloth thrown over the top, scalloped and pierced
            hw = w * .42; top = h * .975; deep = h * .38
            def at(a, t, lift=.011):                     # a -1..1 across, t 0..1 down the point
                px = hw * a * (1 - t * .9); py = top - t * deep
                return (px, py, zf(px, py) + lift)
            rows = 3; cols = 4
            for j in range(rows):
                for i in range(cols):
                    a0, a1 = i / cols * 2 - 1, (i + 1) / cols * 2 - 1
                    quad(p, at(a0, (j + 1) / rows), at(a1, (j + 1) / rows), at(a1, j / rows), at(a0, j / rows), LACE, **CF)
            for sd in (-1, 1):                           # scallops along both slanting edges
                for j in range(4):
                    t0, t1 = j / 4, (j + 1) / 4
                    a, m, b = np.array(at(sd, t0)), np.array(at(sd, (t0 + t1) / 2)), np.array(at(sd, t1))
                    out = m + (sd * .032, -.018, 0)
                    for f in ([a, out, m], [m, out, b]):
                        if np.cross(f[1] - f[0], f[2] - f[0])[2] < 0: f = f[::-1]
                        p.tri_soup([f], LACE, **CF)
            for a, t, k in ((-.5, .18, .019), (0, .18, .019), (.5, .18, .019), (-.25, .44, .019), (.25, .44, .019)):
                cx, cy, _ = at(a, t)                     # openwork: the cover shows through
                q = [(cx + dx * k, cy + dy * k) for dx, dy in ((0, -1), (1, 0), (0, 1), (-1, 0))]
                quad(p, *[(qx, qy, zf(qx, qy) + .016) for qx, qy in q], PAINT, **CL)
            for i in range(cols):                        # the part folded back over the top edge
                a, b = at(i / cols * 2 - 1, 0), at((i + 1) / cols * 2 - 1, 0)
                quad(p, a, b, (b[0], top + .02, -0.02), (a[0], top + .02, -0.02), LACE, **CF)

def sedir_base(p, x0, x1, z_front):
    xprism(p, [(0.02, 0.0), (z_front - .09, 0.0), (z_front - .09, 0.232), (0.02, 0.232)], x0, x1, '#3a281b', layer='wood')
    xprism(p, [(0.0, 0.232), (z_front - .015, 0.232), (z_front, 0.247), (z_front - .015, 0.268), (0.0, 0.268)], x0, x1, '#7a5030', layer='wood')

MATTRESS = [(0.0, 0.268), (0.755, 0.268), (0.785, 0.292), (0.792, 0.330), (0.775, 0.372), (0.73, 0.394), (0.40, 0.399), (0.0, 0.396)]

def int_sedir_1m(p):
    r = p.rng
    sedir_base(p, -0.5, 0.5, 0.775)
    # front of the platform: posts and pointed blind arches, two per metre
    for k in (-1, 1):
        x = k * .25
        out = [(x - .25, 0.0), (x - .175, 0.0), (x - .175, 0.095)] + arch_points(.35, .095, .11, 8, 'pointed', x) + [(x + .175, 0.095), (x + .175, 0.0), (x + .25, 0.0), (x + .25, 0.235), (x - .25, 0.235)]
        with p.at((0, 0, 0.715)):
            p.extrude(out, 0.05, '#6c4529', bevel=0.007, back=False, layer='wood')
        rosette(p, x - .212, 0.155, 0.741, 0.028, '#8a5c36', 6, 0.008, layer='wood')
    rosette(p, 0.462, 0.155, 0.741, 0.028, '#8a5c36', 6, 0.008, layer='wood')
    # mattress with its woven cover: two darker stripes along the length
    xprism(p, MATTRESS, -0.5, 0.5, PAINT, **CL)
    for z0, z1 in ((0.50, 0.545), (0.62, 0.645)):
        quad(p, (-.5, .4005, z0), (-.5, .4005, z1), (.5, .4005, z1), (.5, .4005, z0), '#d9c9a0', **CF)
    # pleated red skirt with woven bands, white lace edge above
    n = 16
    def sk(i, y):
        x = -0.5 + i / n
        return (x, y, 0.797 + (0.35 - y) * .10 * (0.5 - 0.5 * math.cos(2 * math.pi * x / .125)))
    for i in range(n):
        for y0, y1, c, k in ((0.350, 0.230, PAINT, 1), (0.230, 0.205, '#2a3350', 0), (0.205, 0.185, '#d9c9a0', 0), (0.185, 0.135, PAINT, 1)):
            quad(p, sk(i, y1), sk(i + 1, y1), sk(i + 1, y0), sk(i, y0), c, layer='cloth', tint=k, rand=.3)
    xprism(p, [(0.776, 0.335), (0.803, 0.335), (0.800, 0.374), (0.774, 0.381)], -0.5, 0.5, LACE, caps=True, **CF)
    lace(p, -0.5, 0.5, 0.336, 0.062, 0.806, 8, z2=0.812, **CF)
    for s in (-1, 1):
        back_cushion(p, s * 0.25, 0.485, 0.44, 0.135)

def int_sedir_corner(p):
    sedir_base(p, -0.4, 0.4, 0.785)
    xprism(p, [(z, y) for z, y in MATTRESS[:1]] + [(0.80, 0.268), (0.80, 0.385), (0.785, 0.396), (0.0, 0.396)], -0.4, 0.4, PAINT, **CL)
    for z0, z1 in ((0.50, 0.545), (0.62, 0.645)):
        quad(p, (-.4 + z0, .4005, z0), (-.4 + z0, .4005, z1), (.4, .4005, z1), (.4, .4005, z0), '#d9c9a0', **CF)
        with p.at((0, 0, 0)):
            quad(p, (-.4 + z0, .4006, z0), (-.4 + z0, .4006, .8), (-.4 + z1, .4006, .8), (-.4 + z1, .4006, z1), '#d9c9a0', **CF)
    back_cushion(p, 0.11, 0.56, 0.44, 0.135)             # along the back wall
    with p.at((-0.4, 0, 0.51), ry=90):                   # along the side wall
        back_cushion(p, 0.0, 0.56, 0.44, 0.135)
    with p.at((-0.262, 0, 0.138), ry=45):
        with p.at((0, 0.395, 0.0), rx=-8):
            cushion(p, 0.31, 0.40, 0.17, '#cdbb92', n=5, pinch=.05, **CF)
            seam(p, 0.31, 0.40, .05, '#8e2f26', **CF)
            motif(p, 0, 0.21, 0.075, lambda x, y: bulge(x, y, 0.31, 0.40, 0.17))

# ------------------------------------------------------------------ bedding cupboard with carved doors and arched niches
def niche_board(p, x, y0, y1, w, z, n, c, back_c, item=True):
    """a board with n stacked pointed niches, a backing behind and small vessels in them"""
    hh = (y1 - y0) / n
    holes = []
    for i in range(n):
        a = y0 + i * hh + .055; nw = w - .075
        holes.append([(x - nw / 2, a)] + [(x + nw / 2, a)] + arch_points(nw, a + hh * .48, hh * .28, 6, 'pointed', x)[::-1])
    with p.at((0, 0, z)):
        p.extrude([(x - w / 2, y0), (x + w / 2, y0), (x + w / 2, y1), (x - w / 2, y1)], 0.04, c, bevel=0.006, holes=holes, back=False, layer='wood', tint=1)
    quad(p, (x - w / 2, y0, z - .12), (x + w / 2, y0, z - .12), (x + w / 2, y1, z - .12), (x - w / 2, y1, z - .12), back_c, **W)
    for i in range(n):
        a = y0 + i * hh + .055
        quad(p, (x - w / 2, a, z - .12), (x - w / 2, a, z - .015), (x + w / 2, a, z - .015), (x + w / 2, a, z - .12), c, **W)
        for s in (-1, 1):
            q = [(x + s * (w / 2 - .035), a, z - .12), (x + s * (w / 2 - .035), a, z - .015), (x + s * (w / 2 - .035), a + hh * .7, z - .015), (x + s * (w / 2 - .035), a + hh * .7, z - .12)]
            quad(p, *(q if s > 0 else q[::-1]), c, **W)
        if item:
            kind = (i + (x > 0)) % 3
            if kind == 0: vessel(p, x, a, z - .055, JUG, COPPER, seg=8, k=.8)
            elif kind == 1: vessel(p, x, a, z - .060, BOWL, '#4f7a72', seg=8, layer='flat', k=.85)
            else: vessel(p, x, a, z - .055, EWER, TINNED, seg=8, k=.66)

def bedding(p, x0, x1, y, z, d, seed_cols):
    r = p.rng; top = y
    for c, h, shrink in seed_cols:
        w = (x1 - x0) - shrink - r.uniform(0, .03)
        soft(p, (x0 + x1) / 2 + r.uniform(-.012, .012), top, z + r.uniform(-.012, .012), w, h, d - r.uniform(0, .04), h * .42, c, skip='yz', **CF)
        top += h * .93
    return top

def int_yukluk(p):
    r = p.rng; c = PAINT
    back_face(p, -0.70, 0.70, 0.0, 2.20, tone(c, .8), layer='boards', tint=1)
    # carcass
    for s in (-1, 1): p.box(s * 0.675, 0.0, 0.27, 0.05, 2.11, 0.54, c, bevel=0.008, skip='y', **W)
    quad(p, (-.66, 0, .012), (.66, 0, .012), (.66, 2.1, .012), (-.66, 2.1, .012), tone(c, .8), layer='boards', tint=1)
    p.box(0, 0.0, 0.285, 1.33, 0.075, 0.53, tone(c, .85), bevel=0.008, **W)
    for y in (0.50, 1.58): p.box(0, y, 0.29, 1.32, 0.055, 0.56, c, bevel=0.01, **W)
    # cornice
    xprism(p, [(0.0, 2.08), (0.555, 2.08), (0.60, 2.135), (0.60, 2.165), (0.57, 2.20), (0.0, 2.20)], -0.70, 0.70, c, smooth=20, **W)
    # lower part: two drawers
    for s in (-1, 1):
        quad(p, (s * .33 - .32, .07, .520), (s * .33 + .32, .07, .520), (s * .33 + .32, .50, .520), (s * .33 - .32, .50, .520), tone(c, .9), **W)
        panel(p, s * 0.325, 0.11, 0.57, 0.36, 0.522, c, carve='diamond', **W)
        knob(p, s * 0.09, 0.29, 0.540)
    # middle: carved double doors between niche columns
    for s in (-1, 1):
        x = s * 0.2275
        p.board(x, 0.56, 0.515, 0.448, 1.015, 0.035, c, wobble=.002, shade=.05, **W)
        panel(p, x, 0.60, 0.36, 0.27, 0.532, c, carve='diamond', **W)
        panel(p, x, 0.90, 0.36, 0.64, 0.532, c, **W)
        rosette(p, x, 1.34, 0.546, 0.082, c, 8, 0.014, **W)
        rosette(p, x, 1.09, 0.546, 0.082, c, 8, 0.014, **W)
        with p.at((0, 0, 0.55)):
            p.extrude([(x, 1.285), (x - .035, 1.215), (x, 1.145), (x + .035, 1.215)], 0.01, c, bevel=0.003, back=False, **W)
        knob(p, s * 0.035, 1.02, 0.55)
        for y in (0.68, 1.45): p.box(s * 0.438, y, 0.537, 0.022, 0.09, 0.012, IRON, bevel=0.003, skip='z', layer='metal')
    for s in (-1, 1):
        niche_board(p, s * 0.555, 0.555, 1.58, 0.205, 0.52, 3, c, tone(c, .62))
    # top: open shelf with the folded bedding, an arched valance in front
    bedding(p, -0.62, -0.02, 1.635, 0.29, 0.46, (('#8e2a26', .10, 0), ('#d9cfbc', .085, .03), ('#2f4560', .095, .02), ('#b4463a', .075, .07)))
    top = bedding(p, 0.03, 0.62, 1.635, 0.29, 0.46, (('#c9a23c', .09, 0), ('#e4ddcc', .11, .02), ('#8e2a26', .085, .04)))
    soft(p, 0.32, top - .005, 0.29, 0.40, 0.09, 0.30, 0.045, LACE, **CF)
    out = [(-0.65, 2.085), (-0.65, 1.88)]
    for x0, x1 in ((-0.65, -0.217), (-0.217, 0.217), (0.217, 0.65)):
        out += [(x0 + .03, 1.89)] + arch_points(x1 - x0 - .06, 1.89, .15, 8, 'pointed', (x0 + x1) / 2) + [(x1 - .03, 1.89), (x1, 1.88)]
    out += [(0.65, 2.085)]
    with p.at((0, 0, 0.535)):
        p.extrude(out, 0.03, c, bevel=0.006, **W)
    for x in (-0.217, 0.217): rosette(p, x, 2.0, 0.55, 0.045, c, 6, 0.01, **W)

# ------------------------------------------------------------------ carved wall cupboard
def int_cupboard_carved(p):
    c = PAINT
    p.box(0, 0.0, 0.145, 1.06, 0.14, 0.29, tone(c, .9), bevel=0.012, **W)
    p.box(0, 0.14, 0.12, 0.98, 1.80, 0.24, c, bevel=0.006, skip='zy', **W)
    back_face(p, -0.49, 0.49, 0.14, 1.94, tone(c, .8), layer='boards', tint=1)
    for s in (-1, 1):                                    # pilasters
        p.box(s * 0.47, 0.14, 0.262, 0.09, 1.80, 0.045, c, bevel=0.012, skip='z', **W)
        for y in (0.20, 1.86): rosette(p, s * 0.47, y, 0.286, 0.032, c, 6, 0.008, **W)
        for k in (-1, 0, 1): p.box(s * 0.47 + k * .022, 0.27, 0.284, 0.011, 1.52, 0.008, c, bevel=0, skip='zyY', **W)
    for s in (-1, 1):                                    # two narrow leaves with four fields each
        x = s * 0.213
        p.board(x, 0.16, 0.252, 0.415, 1.76, 0.03, c, wobble=.0015, shade=.05, **W)
        for y, h, kind in ((0.20, 0.27, 'diamond'), (0.50, 0.55, 'oval'), (1.08, 0.55, 'oval'), (1.66, 0.22, 'rosette')):
            panel(p, x, y, 0.34, h, 0.266, c, carve=kind, **W)
        knob(p, s * 0.033, 1.065, 0.285)
    p.box(0, 0.16, 0.276, 0.022, 1.76, 0.02, c, bevel=0.006, skip='z', **W)
    xprism(p, [(0.0, 1.935), (0.29, 1.935), (0.33, 1.975), (0.33, 2.0), (0.30, 2.025), (0.0, 2.025)], -0.55, 0.55, c, smooth=20, **W)
    # curved crest
    crest = [(-0.52, 2.02), (0.52, 2.02), (0.52, 2.06), (0.42, 2.065), (0.33, 2.10), (0.24, 2.09), (0.17, 2.19), (0.08, 2.27), (0.0, 2.30),
             (-0.08, 2.27), (-0.17, 2.19), (-0.24, 2.09), (-0.33, 2.10), (-0.42, 2.065), (-0.52, 2.06)]
    with p.at((0, 0, 0.27)):
        p.extrude(crest, 0.04, c, bevel=0.008, **W)
    rosette(p, 0, 2.14, 0.29, 0.085, c, 10, 0.016, **W)
    for s in (-1, 1):
        rosette(p, s * 0.33, 2.055, 0.29, 0.035, c, 6, 0.01, **W)
        p.tube(spline([(s * .10, 2.07, .295), (s * .19, 2.05, .295), (s * .23, 2.10, .295), (s * .18, 2.135, .295), (s * .16, 2.10, .295)], [0] * 5, 3)[0], 0.009, c, seg=4, **W)

# ------------------------------------------------------------------ shelf module
def int_sergen_1m(p):
    c = PAINT
    xprism(p, [(0.0, 0.095), (0.140, 0.095), (0.155, 0.106), (0.162, 0.112), (0.170, 0.122), (0.170, 0.135), (0.0, 0.135)], -0.5, 0.5, c, smooth=20, **W)
    for i in range(8):                                   # scalloped lambrequin under the edge
        x = -0.5 + i / 8
        lace(p, x, x + .125, 0.096, 0.034, 0.138, 1, c, **W)
    for x in (-0.25, 0.25):
        prof = [(0, 0.095), (0.125, 0.095), (0.12, 0.075), (0.085, 0.068), (0.062, 0.050), (0.060, 0.030), (0.035, 0.014), (0.020, 0.0), (0, 0.0)]
        with p.at((x, 0, 0), ry=-90):                    # local x runs out of the wall
            p.extrude(prof, 0.034, c, bevel=0.005, **W)
    y = 0.135
    with p.at((-0.27, y + .058, 0.035), rx=-12):         # copper plate leaning on the wall
        with p.at(rx=90):
            p.lathe([(0.001, -0.010), (0.044, -0.010), (0.064, 0.008), (0.062, 0.014), (0.056, 0.012), (0.040, 0.0), (0.020, 0.0), (0.012, 0.007), (0.001, 0.008)], '#c08055', seg=12, layer='metal')
    vessel(p, 0.02, y, 0.08, JUG, TINNED, seg=10, k=0.85)
    vessel(p, 0.17, y, 0.09, BOWL, '#4f7a72', seg=10, layer='flat', k=0.8)
    vessel(p, 0.36, y, 0.075, EWER, COPPER, seg=9, k=0.66)
    spout_handle(p, 0.36, y, 0.075, COPPER, 0.66)

# ------------------------------------------------------------------ dowry chest
def int_chest(p):
    c = PAINT
    for s in (-1, 1):
        for z in (-0.215, 0.215): p.box(s * 0.48, 0.0, z, 0.10, 0.09, 0.09, tone(c, .85), bevel=0.014, **W)
    p.box(0, 0.075, 0, 1.03, 0.365, 0.50, c, bevel=0.012, skip='Y', **W)
    p.box(0, 0.075, 0, 1.06, 0.05, 0.53, tone(c, .92), bevel=0.01, **W)
    # lid with a gentle crown
    xprism(p, [(-0.272, 0.438), (0.272, 0.438), (0.272, 0.478), (0.235, 0.515), (0.08, 0.532), (-0.08, 0.532), (-0.235, 0.515), (-0.272, 0.478)], -0.55, 0.55, c, smooth=40, **W)
    for x in (-0.325, 0.0, 0.325):
        panel(p, x, 0.14, 0.285, 0.265, 0.25, c, carve='rosette' if x == 0 else 'diamond', **W)
    for s in (-1, 1):
        x = s * 0.495
        p.box(x, 0.085, 0.253, 0.045, 0.35, 0.012, IRON, bevel=0.003, skip='z', layer='metal')
        xs = s * 0.40
        xprism(p, [(0.274, 0.44), (0.278, 0.479), (0.237, 0.520), (0.08, 0.537), (-0.08, 0.537), (-0.237, 0.520), (-0.278, 0.479), (-0.274, 0.44),
                   (-0.262, 0.476), (-0.228, 0.508), (-0.08, 0.526), (0.08, 0.526), (0.228, 0.508), (0.262, 0.476)], xs - .024, xs + .024, IRON, layer='metal')
        for y in (0.12, 0.26, 0.39): p.ellipsoid((x, y, 0.262), (0.010, 0.010, 0.007), '#8a847a', seg=4, rings=2)
        p.tube([(s * .517, 0.33, -0.07), (s * .545, 0.29, -0.05), (s * .545, 0.29, 0.05), (s * .517, 0.33, 0.07)], 0.010, IRON, seg=4, layer='metal')
    p.box(0, 0.375, 0.262, 0.075, 0.07, 0.014, BRASS, bevel=0.004, skip='z', layer='metal')
    p.box(0, 0.425, 0.278, 0.024, 0.06, 0.012, BRASS, bevel=0.003, layer='metal')
    # folded cloth on the lid
    soft(p, -0.18, 0.528, -0.01, 0.40, 0.035, 0.32, 0.016, '#8e3a30', skip='y', **CF)
    soft(p, -0.17, 0.560, -0.01, 0.34, 0.030, 0.27, 0.014, '#d8c9a6', skip='y', **CF)

# ------------------------------------------------------------------ brazier
def int_mangal(p):
    r = p.rng
    p.lathe([(0.001, 0), (0.285, 0.0), (0.300, 0.028), (0.285, 0.030), (0.270, 0.014), (0.001, 0.014)], '#a07c40', seg=16, layer='metal')
    p.lathe([(0.150, 0.014), (0.135, 0.035), (0.070, 0.070), (0.055, 0.110), (0.085, 0.130), (0.060, 0.150), (0.060, 0.165)], BRASS, seg=16, layer='metal')
    p.lathe([(0.060, 0.165), (0.170, 0.190), (0.232, 0.250), (0.245, 0.300), (0.285, 0.312), (0.285, 0.328), (0.240, 0.332), (0.230, 0.300)], BRASS, seg=16, layer='metal')
    p.lathe([(0.230, 0.300), (0.001, 0.300)], '#3a302a', seg=16)
    for i in range(9):
        a = r.uniform(0, 6.28); k = r.uniform(.02, .2)
        p.ellipsoid((k * math.cos(a), 0.310, k * math.sin(a)), (0.028, 0.018, 0.024), r.choice(['#d8501a', '#f07a1c', '#5a2414']), seg=4, rings=3, noise=.3, flags=EMIT, ao=False)
    # domed pierced lid, raised on three columns so the embers show
    lid = [(0.232, 0.395), (0.240, 0.412), (0.215, 0.420), (0.200, 0.475), (0.160, 0.525), (0.095, 0.560), (0.045, 0.575), (0.030, 0.600), (0.052, 0.625), (0.030, 0.650), (0.010, 0.668), (0.001, 0.700)]
    p.lathe(lid, '#bd9a52', seg=16, layer='metal', smooth_angle=50)
    p.lathe([(0.001, 0.388), (0.225, 0.395)], '#6a5228', seg=16, layer='metal')
    for i in range(3):
        a = 2 * math.pi * (i + .5) / 3
        p.tube([(0.245 * math.sin(a), 0.315, 0.245 * math.cos(a)), (0.228 * math.sin(a), 0.405, 0.228 * math.cos(a))], 0.010, BRASS, seg=4, layer='metal')
    for row, (rad, y, k) in enumerate(((0.2085, 0.448, 12), (0.1815, 0.500, 10), (0.130, 0.5435, 8))):
        slope = [0.26, 0.67, 1.05][row]
        for i in range(k):
            a = 2 * math.pi * (i + row * .5) / k
            out = np.array((math.sin(a) * math.cos(slope), math.sin(slope), math.cos(a) * math.cos(slope)))
            side = np.array((math.cos(a), 0, -math.sin(a))); up = np.cross(out, side)
            o = np.array((math.sin(a) * rad, y, math.cos(a) * rad)) + out * .004
            f = [o - up * .020, o + side * .011, o + up * .020, o - side * .011]
            if np.dot(np.cross(f[1] - f[0], f[2] - f[0]), out) < 0: f = f[::-1]
            p.tri_soup([f], '#2a1c12', ao=False)
    for s in (-1, 1):
        ring = [(s * (0.285 + .028 * math.sin(a)), 0.285 - .028 + .028 * math.cos(a), 0) for a in [i * math.pi / 4 for i in range(8)]]
        p.tube(ring, 0.007, BRASS, seg=4, closed=True, layer='metal')

# ------------------------------------------------------------------ drum stove with pipe and kettle
def int_stove(p):
    iron = '#3d3a37'; pipe = '#77736d'
    z = 0.09
    p.box(0, 0, 0.06, 0.50, 0.014, 0.66, '#6b675f', bevel=0.004, layer='metal')
    for sx in (-1, 1):
        for sz in (-1, 1):
            p.tube([(sx * .15, 0.20, z + sz * .13), (sx * .185, 0.10, z + sz * .165), (sx * .175, 0.014, z + sz * .16)], [0.020, 0.014, 0.018], IRON, seg=4, layer='metal')
    with p.at((0, 0, z)):
        p.lathe([(0.001, 0.17), (0.19, 0.17), (0.215, 0.19), (0.215, 0.215), (0.198, 0.225), (0.198, 0.44), (0.212, 0.45), (0.212, 0.47), (0.198, 0.48),
                 (0.198, 0.68), (0.218, 0.695), (0.218, 0.72), (0.235, 0.73), (0.235, 0.755), (0.001, 0.762)], iron, seg=14, layer='metal')
        for rad in (0.09, 0.14): p.tube([(rad * math.sin(a), 0.763, rad * math.cos(a)) for a in [i * math.pi / 6 for i in range(12)]], 0.006, '#282624', seg=4, closed=True, layer='metal')
    # doors
    p.box(0, 0.44, z + 0.20, 0.19, 0.19, 0.025, '#2c2a28', bevel=0.008, skip='z', layer='metal')
    for i in range(3): p.box(0, 0.475 + i * .033, z + 0.214, 0.12, 0.013, 0.004, '#f0701c', bevel=0.001, skip='z', flags=EMIT, ao=False)
    p.box(0, 0.25, z + 0.20, 0.17, 0.10, 0.025, '#2c2a28', bevel=0.008, skip='z', layer='metal')
    p.box(0, 0.292, z + 0.217, 0.05, 0.016, 0.014, TINNED, bevel=0.003, layer='metal')
    p.tube([(0.10, 0.54, z + .215), (0.135, 0.54, z + .245)], 0.009, TINNED, seg=4, layer='metal')
    # pipe: up, then an elbow back into the chimney breast
    path = [(0, 0.75, -0.035), (0, 1.90, -0.035), (0, 2.01, -0.055), (0, 2.09, -0.115), (0, 2.125, -0.20), (0, 2.125, -0.40)]
    p.tube(path, 0.062, pipe, seg=10, caps=False, layer='metal')
    for y in (0.77, 1.20, 1.66):
        with p.at((0, y, -0.035)): p.lathe([(0.062, 0), (0.072, 0.008), (0.072, 0.028), (0.062, 0.036)], '#8b8780', seg=10, layer='metal')
    for zz in (-0.25, -0.39):
        with p.at((0, 2.125, zz), rx=90): p.lathe([(0.062, -.015), (0.074, -.008), (0.074, .008), (0.062, .015)], '#8b8780', seg=10, layer='metal')
    p.box(0, 1.36, -0.035, 0.16, 0.014, 0.014, IRON, bevel=0.002, layer='metal')
    # kettle and teapot
    kx, kz = 0.0, z + 0.075
    with p.at((kx, 0.762, kz)):
        p.lathe([(0.001, 0), (0.075, 0), (0.095, 0.035), (0.085, 0.095), (0.045, 0.125), (0.030, 0.130), (0.001, 0.132)], TINNED, seg=10, layer='metal')
        p.lathe([(0.030, 0.128), (0.058, 0.160), (0.052, 0.200), (0.020, 0.215), (0.012, 0.235), (0.001, 0.238)], '#c2bcae', seg=8, layer='metal')
    p.tube([(kx + .085, 0.80, kz), (kx + .125, 0.85, kz), (kx + .140, 0.89, kz)], [0.014, 0.008, 0.006], TINNED, seg=4, layer='metal')
    p.tube([(kx - .048, 0.945, kz), (kx - .10, 0.955, kz), (kx - .11, 0.90, kz), (kx - .06, 0.885, kz)], 0.008, IRON, seg=4, caps=False, layer='metal')

# ------------------------------------------------------------------ oil lamp
def int_lamp_gas(p):
    p.lathe([(0.001, 0), (0.075, 0.0), (0.072, 0.012), (0.040, 0.024), (0.018, 0.045), (0.016, 0.070), (0.030, 0.082)], BRASS, seg=10, layer='metal')
    p.lathe([(0.030, 0.082), (0.064, 0.100), (0.070, 0.125), (0.052, 0.152), (0.026, 0.162), (0.026, 0.175), (0.042, 0.182), (0.040, 0.205), (0.026, 0.208)], BRASS, seg=10, layer='metal')
    # clear glass chimney: there is no see-through material, so only its rims and the glints on it are built
    prof = [(0.027, 0.208), (0.047, 0.236), (0.050, 0.262), (0.034, 0.298), (0.022, 0.332), (0.023, 0.405)]
    glass = '#cfd9d6'
    for rad, y in ((0.028, 0.209), (0.024, 0.405)):
        p.tube([(rad * math.sin(i * math.pi / 4), y, rad * math.cos(i * math.pi / 4)) for i in range(8)], 0.0022, glass, seg=3, closed=True)
    for deg, r_ in ((80, 0.0017), (-80, 0.0017), (180, 0.0014), (35, 0.0009)):
        a = math.radians(deg)
        p.tube([(rad * math.sin(a), y, rad * math.cos(a)) for rad, y in prof], r_, glass, seg=3, caps=False)
    p.lathe([(0.001, 0.205), (0.010, 0.206), (0.009, 0.222), (0.001, 0.223)], '#3a342c', seg=6)      # wick tube
    blade(p, [(0, 0.220, 0), (0, 0.248, 0), (0, 0.296, 0)], [0.012, 0.030, 0.002], '#ffa830', face=(0, 0, 1), thick=0.010, smooth=3, flags=EMIT, ao=False)
    blade(p, [(0, 0.222, 0.011), (0, 0.240, 0.012), (0, 0.264, 0.008)], [0.007, 0.014, 0.001], '#ffe08a', face=(0, 0, 1), thick=0.003, smooth=2, flags=EMIT, ao=False)
    for s in (-1, 1): p.tube([(s * .040, 0.195, 0), (s * .062, 0.200, 0)], 0.009, '#8a6c34', seg=6, layer='metal')

# ------------------------------------------------------------------ upright carpet loom
def int_loom(p):
    r = p.rng; c = PAINT; z = -0.22
    for s in (-1, 1):
        p.board(s * 0.69, 0.06, z, 0.10, 1.54, 0.11, c, wobble=.002, bevel=0.015, **W)
        p.board(s * 0.69, 0.0, 0.0, 0.11, 0.075, 1.18, tone(c, .9), wobble=.001, bevel=0.014, **W)
        p.tube([(s * .69, 0.07, 0.25), (s * .69, 0.62, z + .05)], 0.035, c, seg=6, **W)
    for y, rad in ((1.47, 0.050), (0.32, 0.062)):
        p.tube([(-0.75, y, z + .02), (0.75, y, z + .02)], rad, c, seg=8, **W)
        for s in (-1, 1): p.board(s * 0.745, y - .016, z + .07, 0.028, 0.032, 0.14, tone(c, .75), **W)
    # warp
    zz = z + .083
    for i in range(30):
        x = -0.56 + 1.12 * i / 29
        quad(p, (x - .004, 0.86, zz), (x + .004, 0.86, zz), (x + .004, 1.47, z + .070), (x - .004, 1.47, z + .070), '#d9cfb4', **CF)
    # woven part, with coloured rows up to the fell
    for y0, y1, col, lay in ((0.34, 0.40, '#7d2a26', 'cloth'), (0.40, 0.74, '#ffffff', 'kilim'), (0.74, 0.77, '#d9c9a0', 'cloth'), (0.77, 0.83, '#7d2a26', 'cloth'), (0.83, 0.86, '#2a3350', 'cloth')):
        quad(p, (-.575, y0, zz + .004), (.575, y0, zz + .004), (.575, y1, zz + .002), (-.575, y1, zz + .002), col, layer=lay, rand=0)
        quad(p, (.575, y0, zz - .006), (-.575, y0, zz - .006), (-.575, y1, zz - .006), (.575, y1, zz - .006), col, layer=lay, rand=0)
    for s in (-1, 1):
        q = [(s * .575, .34, zz - .006), (s * .575, .34, zz + .004), (s * .575, .86, zz + .002), (s * .575, .86, zz - .006)]
        quad(p, *(q if s < 0 else q[::-1]), '#7d2a26', **CF)
    for y, col in ((1.02, c), (1.16, c)):
        p.tube([(-0.66, y, z + .10), (0.66, y, z + .10)], 0.016, col, seg=6, **W)
    # wool balls hung from the top beam
    for i, col in enumerate(('#a2332a', '#2e3a6b', '#c9942e', '#3d5a3a', '#d9cfb4', '#a2332a', '#6a3a5a')):
        x = -0.54 + i * 0.18 + r.uniform(-.03, .03); y = r.uniform(1.19, 1.32)
        p.tube([(x, 1.47, z + .075), (x, y, z + .125)], 0.004, col, seg=3, caps=False)
        p.ellipsoid((x, y - .035, z + .128), (0.045, 0.042, 0.045), col, seg=6, rings=4, noise=.1, layer='cloth')
    # low bench with a cushion, beater comb and knife
    for s in (-1, 1): p.board(s * 0.42, 0.0, 0.40, 0.07, 0.24, 0.24, c, **W)
    p.board(0, 0.24, 0.40, 1.02, 0.045, 0.28, c, **W)
    soft(p, -0.12, 0.283, 0.40, 0.52, 0.055, 0.25, 0.026, '#8e3a30', **CF)
    with p.at((0.32, 0.287, 0.42), ry=25):
        p.board(0, 0, 0, 0.16, 0.035, 0.05, '#7a5030', layer='wood')
        for i in range(8): p.box(-0.07 + i * .02, 0.006, 0.055, 0.007, 0.012, 0.07, IRON, bevel=0.001, layer='metal')

# ------------------------------------------------------------------ brass bed
def scroll(p, x, y, z, rad, s, c):
    pts = []
    for i in range(10):
        t = i / 9; a = t * 3.6 * math.pi / 2 * 1.4
        k = rad * (1 - .72 * t)
        pts.append((x + s * (math.sin(a) * k), y - math.cos(a) * k + rad * .0, z))
    p.tube(pts, 0.008, c, seg=4, layer='metal')

def bed_end(p, z, h):
    brass = '#c09a4a'
    for s in (-1, 1):
        x = s * 0.665
        p.tube([(x, 0.0, z), (x, h, z)], 0.024, brass, seg=6, caps=False, layer='metal')
        for y in (0.44, h * .80, h - .02):
            with p.at((x, y, z)): p.lathe([(0.024, -.018), (0.037, 0), (0.024, .018)], '#d4b566', seg=6, layer='metal')
        with p.at((x, h, z)): p.lathe([(0.024, 0), (0.016, .012), (0.040, .035), (0.034, .062), (0.012, .072), (0.001, .085)], '#d4b566', seg=8, layer='metal')
    p.tube([(-0.665, 0.45, z), (0.665, 0.45, z)], 0.018, brass, seg=6, layer='metal')
    top = lambda x: h * .80 + h * .14 * math.cos(x / 0.665 * math.pi / 2) ** 1.5
    p.tube([(x, top(x), z) for x in np.linspace(-0.665, 0.665, 9)], 0.017, brass, seg=5, caps=False, layer='metal')
    p.tube([(-0.665, h * .64, z), (0.665, h * .64, z)], 0.012, brass, seg=5, layer='metal')
    for x in (-0.46, -0.27, 0.27, 0.46):
        p.tube([(x, 0.45, z), (x, top(x), z)], 0.010, brass, seg=5, caps=False, layer='metal')
        with p.at((x, h * .64, z)): p.lathe([(0.010, -.014), (0.022, 0), (0.010, .014)], '#d4b566', seg=6, layer='metal')
    mid = (h * .64 + top(0)) / 2; rad = (top(0) - h * .64) / 2 - .012
    for s in (-1, 1):
        scroll(p, s * (rad * .95), mid, z, rad * .9, -s, brass)
        p.tube([(s * .09, 0.45, z), (s * .09, h * .64, z)], 0.010, brass, seg=5, caps=False, layer='metal')
    with p.at((0, mid + rad * .4, z), rx=90): p.lathe([(0.001, -.012), (0.036, -.008), (0.046, 0), (0.036, .008), (0.001, .012)], '#d4b566', seg=10, layer='metal')

def int_bed_brass(p):
    brass = '#c09a4a'
    bed_end(p, -0.96, 1.415)
    bed_end(p, 0.96, 1.0)
    for s in (-1, 1):
        p.tube([(s * .665, 0.44, -0.96), (s * .665, 0.44, 0.96)], 0.022, brass, seg=6, layer='metal')
    soft(p, 0, 0.42, 0, 1.28, 0.20, 1.86, 0.07, '#e2dccd', skip='y', **CF)
    # satin quilt, puffed in diamonds, hanging a little over the sides
    nx, nz = 10, 12
    def q(i, j):
        u, v = i / nx * 2 - 1, j / nz
        x = u * 0.665; z = -0.28 + v * 1.18
        y = 0.632 + 0.026 * abs(math.sin(math.pi * (i + j) / 4) * math.sin(math.pi * (i - j) / 4)) + .012 * (1 - u * u)
        if i in (0, nx): y = 0.50; x = u * 0.668
        return (x, y, z)
    for i in range(nx):
        for j in range(nz):
            quad(p, q(i, j), q(i, j + 1), q(i + 1, j + 1), q(i + 1, j), '#9c2a2e' if 1 <= i < nx - 1 else '#c9962f', layer='cloth', rand=.5)
    for j, s in ((0, -1), (nz, 1)):
        for i in range(nx):
            a, b = q(i, j), q(i + 1, j)
            f = [(a[0], 0.60, a[2]), (b[0], 0.60, b[2]), b, a]
            if np.cross(np.subtract(f[1], f[0]), np.subtract(f[2], f[0]))[2] * s < 0: f = f[::-1]
            p.tri_soup([f], '#c9962f', **CF)
    soft(p, 0, 0.625, -0.36, 1.32, 0.05, 0.17, 0.024, LACE, skip='y', **CF)          # turned down sheet
    for s in (-1, 1):
        with p.at((s * 0.31, 0.635, -0.66), rx=-68):
            cushion(p, 0.56, 0.36, 0.20, '#ece8dd', n=5, pinch=.06, back_n=3, **CF)
    # lace valance on three sides
    for s in (-1, 1):
        with p.at((0, 0, 0), ry=90 * s):
            lace(p, -0.93, 0.93, 0.43, 0.17, 0.667, 18, **CF)
            lace(p, -0.93, 0.93, 0.43, 0.02, 0.669, 1, '#d8d0bc', **CF)
            quad(p, (.93, .23, .655), (-.93, .23, .655), (-.93, .43, .655), (.93, .43, .655), '#cfc6b0', **CF)
    lace(p, -0.64, 0.64, 0.43, 0.17, 0.955, 12, **CF)
    quad(p, (-.64, .26, .945), (.64, .26, .945), (.64, .43, .945), (-.64, .43, .945), '#cfc6b0', **CF)

# ------------------------------------------------------------------ fireplaces
def int_ocak_hood(p):
    lime = '#ded8cb'; soot = '#2a241f'; L = dict(layer='lime')
    # front of the lower part with the pointed hearth opening and two arched niches each side
    hearth = [(-0.37, 0.07), (-0.37, 0.60)] + arch_points(0.74, 0.60, 0.40, 12, 'pointed') + [(0.37, 0.60), (0.37, 0.07)]
    out = [(-0.70, 0.0), (-0.37, 0.0)] + hearth + [(0.37, 0.0), (0.70, 0.0), (0.70, 1.45), (-0.70, 1.45)]
    holes = []
    for s in (-1, 1):
        for y in (0.36, 0.88):
            x = s * 0.535
            holes.append([(x - .095, y), (x + .095, y)] + arch_points(0.19, y + .25, 0.13, 8, 'pointed', x)[::-1])
    with p.at((0, 0, 0.27)):
        p.extrude(out, 0.10, lime, bevel=0.016, holes=holes, back=False, **L)
    for s in (-1, 1):
        for y in (0.36, 0.88):
            x = s * 0.535
            quad(p, (x - .11, y, .225), (x + .11, y, .225), (x + .11, y + .40, .225), (x - .11, y + .40, .225), '#bdb5a4', **L)
        quad(p, *([(s * .70, 0, 0), (s * .70, 0, .24), (s * .70, 1.45, .24), (s * .70, 1.45, 0)][::-s]), lime, **L)
        vessel(p, s * 0.535, 0.36, 0.262, EWER if s < 0 else JUG, COPPER, seg=9, k=0.95)
        vessel(p, s * 0.535, 0.88, 0.262, JUG if s < 0 else BOWL, '#4f7a72' if s > 0 else TINNED, seg=9, k=0.9)
    # carved trim around the opening
    p.tube([(x, y, 0.325) for x, y in [(-0.405, 0.07), (-0.405, 0.60)] + arch_points(0.81, 0.60, 0.45, 14, 'pointed') + [(0.405, 0.60), (0.405, 0.07)]], 0.014, '#b9ae98', seg=5, **L)
    # soot-blackened firebox
    quad(p, (-.40, 0, .03), (.40, 0, .03), (.40, 1.05, .03), (-.40, 1.05, .03), soot, **L)
    for s in (-1, 1):
        quad(p, *([(s * .40, 0, .23), (s * .40, 0, .03), (s * .40, 1.05, .03), (s * .40, 1.05, .23)][::s]), tone(soot, 1.5), **L)
    quad(p, (-.40, 1.05, .03), (.40, 1.05, .03), (.40, 1.05, .23), (-.40, 1.05, .23), soot, **L)
    # stone hearth and fire
    p.box(0, 0.0, 0.24, 0.96, 0.07, 0.42, '#a89a82', bevel=0.014, layer='ashlar')
    fire(p, 0.0, 0.072, 0.20, 1.1)
    vessel(p, 0.27, 0.07, 0.34, EWER, COPPER, seg=8, k=1.25)
    spout_handle(p, 0.27, 0.07, 0.34, COPPER, 1.25)
    # wooden apron (yasmak): shelf, carved valance
    wood = '#7a4e2c'
    xprism(p, [(0.0, 1.45), (0.40, 1.45), (0.43, 1.485), (0.45, 1.50), (0.45, 1.525), (0.0, 1.525)], -0.70, 0.70, wood, smooth=20, layer='wood')
    edge = [(-0.68, 1.452)]
    for i in range(8):
        a = -0.68 + i * .17
        edge += [(a + .01, 1.40), (a + .045, 1.385), (a + .085, 1.355), (a + .125, 1.385), (a + .16, 1.40)]
    edge += [(0.68, 1.452)]
    with p.at((0, 0, 0.385)):
        p.extrude(edge, 0.028, wood, bevel=0.005, layer='wood')
    for i in range(8): rosette(p, -0.595 + i * .17, 1.415, 0.40, 0.024, '#b8934a', 6, 0.007)
    # faceted hood to the ceiling
    quad(p, (-.70, 1.52, .02), (.70, 1.52, .02), (.70, 2.60, .02), (-.70, 2.60, .02), lime, **L)
    for s in (-1, 1):
        quad(p, *([(s * .70, 1.52, 0), (s * .70, 1.52, .02), (s * .70, 2.60, .02), (s * .70, 2.60, 0)][::-s]), lime, **L)
    back_face(p, -0.70, 0.70, 0.0, 2.60, lime, z=0.0, **L)
    half = [(0.23 * math.sin(a), 2.598, 0.23 * math.cos(a) * 0.74) for a in [math.radians(-90 + 180 * i / 7) for i in range(8)]]
    p.tri_soup([half], lime, **L)
    prof = [(0.56, 1.525), (0.54, 1.60), (0.50, 1.60), (0.42, 1.86), (0.31, 2.14), (0.235, 2.40), (0.22, 2.48), (0.27, 2.50), (0.27, 2.56), (0.23, 2.60)]
    SZ = 0.74
    with p.at((0, 0, 0.0), s=(1, 1, SZ)):
        p.lathe(prof, lime, seg=7, arc=180, start=-90, smooth_angle=15, layer='lime')
        for rad, y, col in ((0.545, 1.60, '#b8934a'), (0.425, 1.86, '#b9ae98'), (0.315, 2.14, '#b9ae98'), (0.272, 2.53, '#b8934a')):
            p.tube([(rad * math.sin(a), y, rad * math.cos(a)) for a in [math.radians(-90 + 180 * i / 7) for i in range(8)]], 0.013, col, seg=5)
    # rows of little pointed niches on the facets, each in a raised frame
    for y, rad, hw, h in ((1.645, 0.486, 0.046, 0.165), (1.915, 0.401, 0.034, 0.135)):
        ky = (prof[3][0] - prof[4][0]) / (prof[4][1] - prof[3][1])
        for i in range(7):
            a = math.radians(-90 + 180 * (i + .5) / 7); k = math.cos(math.radians(90 / 7))
            def on(u, v, lift=.004):
                rr = (rad - ky * v) * k + lift
                return (math.sin(a) * rr + math.cos(a) * u, y + v, (math.cos(a) * rr - math.sin(a) * u) * SZ)
            shape = [(-hw, 0), (hw, 0), (hw, h * .58), (hw * .6, h * .84), (0, h), (-hw * .6, h * .84), (-hw, h * .58)]
            p.tri_soup([[on(u, v) for u, v in shape]], '#57493c', ao=False)
            out = [(u * 1.34, v * 1.12 if v > 0 else -.008) for u, v in shape]
            for j in range(1, len(shape) + 1):               # frame band, none under the sill
                m, o = j % len(shape), (j + 1) % len(shape)
                if j == len(shape): m, o = 0, 1
                if m == 0: continue
                quad(p, on(*out[m], .010), on(*out[o % len(shape)], .010), on(*shape[o % len(shape)], .014), on(*shape[m], .014), '#eae4d7', **L)
            quad(p, on(-hw * 1.34, -.014, .012), on(hw * 1.34, -.014, .012), on(hw * 1.34, .002, .012), on(-hw * 1.34, .002, .012), '#eae4d7', **L)

def int_ocak_plain(p):
    r = p.rng; st = ['#aa9d88', '#978b78', '#b6a990', '#8c8272']
    quad(p, (-.42, 0, .02), (.42, 0, .02), (.42, 1.0, .02), (-.42, 1.0, .02), '#2b241f', layer='rubble')
    back_face(p, -0.58, 0.58, 0.0, 1.20, '#8f8676', z=0.0, layer='rubble')
    for s in (-1, 1):
        y = 0.0
        for k, bh in enumerate((.25, .22, .27, .21)):
            p.board(s * (0.475 + r.uniform(-.008, .008)), y, 0.20, 0.23 + r.uniform(-.015, .02), bh - .008, 0.40 + r.uniform(-.02, .02), r.choice(st), bevel=0.03, shade=.1, layer='ashlar')
            y += bh
        quad(p, *([(s * .36, 0, .06), (s * .36, 0, .02), (s * .36, .97, .02), (s * .36, .97, .06)][::-s]), '#3a322a', layer='rubble')
    p.board(0, 0.945, 0.22, 1.19, 0.20, 0.44, '#a2957f', wobble=.003, bevel=0.035, layer='ashlar')
    p.board(0, 1.145, 0.25, 1.20, 0.055, 0.50, '#6e4a2c', wobble=.002, bevel=0.012, layer='wood')
    # tapered plaster hood
    a = [(-0.56, 1.20, 0.0), (-0.56, 1.20, 0.42), (0.56, 1.20, 0.42), (0.56, 1.20, 0.0)]
    b = [(-0.34, 1.60, 0.0), (-0.34, 1.60, 0.22), (0.34, 1.60, 0.22), (0.34, 1.60, 0.0)]
    mud = '#c9bca2'
    for f in ([a[3], a[0], b[0], b[3]], [a[1], a[2], b[2], b[1]], [a[0], a[1], b[1], b[0]], [a[2], a[3], b[3], b[2]], [b[0], b[1], b[2], b[3]]):
        quad(p, *f, mud, layer='mud')
    # raised hearth slab and fire with a cauldron on its chain
    p.box(0, 0.0, 0.31, 1.14, 0.07, 0.58, '#8f8676', bevel=0.02, layer='rock')
    fire(p, 0.0, 0.072, 0.25, 1.15)
    for i in range(7):
        y = 0.955 - i * .066
        ring = [(0.015 * math.sin(t) if i % 2 == 0 else 0.0, y - .040 * (1 - math.cos(t)) * .5 * 1.1, 0.29 + (0.015 * math.sin(t) if i % 2 else 0.0)) for t in [j * math.pi / 2 for j in range(4)]]
        p.tube(ring, 0.0045, IRON, seg=3, closed=True, layer='metal')
    with p.at((0, 0.245, 0.29)):
        p.lathe([(0.001, 0), (0.09, 0.012), (0.145, 0.065), (0.150, 0.125), (0.128, 0.175), (0.145, 0.195), (0.130, 0.198), (0.115, 0.17), (0.001, 0.16)], '#3b332d', seg=11, layer='metal')
    p.tube([(-0.138, 0.44, 0.29), (-0.10, 0.475, 0.29), (0, 0.50, 0.29), (0.10, 0.475, 0.29), (0.138, 0.44, 0.29)], 0.008, IRON, seg=5, layer='metal')
    vessel(p, -0.43, 1.20, 0.36, JUG, COPPER, seg=9, k=1.0)
    vessel(p, 0.40, 1.20, 0.37, BOWL, TINNED, seg=9, k=1.1)

# ------------------------------------------------------------------ grain bin (ambar)
def int_grain_bin(p):
    with p.at((0, 0, -0.035), s=(0.972, 1, 0.84)):       # keeps the spill in front inside the footprint
        _grain_bin(p)

def _grain_bin(p):
    r = p.rng; c = PAINT
    for x in (-0.945, -0.315, 0.315, 0.945):
        for z in (-0.39, 0.39):
            p.board(x, 0.0, z, 0.17, 0.10, 0.17, '#8d8578', bevel=0.03, skip='y', layer='rock')
            p.board(x, 0.095, z, 0.11, 1.53, 0.11, tone(c, .88), wobble=.002, bevel=0.015, skip='y', **W)
    y = 0.17
    while y < 1.49:
        bh = min(r.uniform(.155, .19), 1.50 - y)
        for side in (-1, 1):
            p.board(0, y, side * 0.39, 1.86, bh - .006, 0.045, c, wobble=.0015, shade=.14, skip='z' if side > 0 else 'Z', **W)
            with p.at((side * 0.945, y, 0), ry=side * 90):
                p.board(0, 0, 0, 0.67, bh - .006, 0.045, c, wobble=.003, shade=.14, skip='z', **W)
        y += bh
    p.box(0, 0.15, 0, 1.90, 0.04, 0.76, tone(c, .7), bevel=0.004, **W)
    quad(p, (-.93, .17, .365), (.93, .17, .365), (.93, 1.5, .365), (-.93, 1.5, .365), tone(c, .35), **W)
    quad(p, (.93, .17, -.365), (-.93, .17, -.365), (-.93, 1.5, -.365), (.93, 1.5, -.365), tone(c, .35), **W)
    for z in (-0.40, 0.40): p.board(0, 1.50, z, 2.0, 0.09, 0.10, tone(c, .9), wobble=.001, **W)
    for s in (-1, 1):                                    # wedge boards closing the ends under the pitched lid
        x = s * 0.945
        p.tri_soup([[(x, 1.49, 0.40), (x, 1.49, -0.40), (x, 1.64, -0.43), (x, 1.59, 0.43)][::s]], tone(c, .95), **W)
    # plank lid, slightly pitched to the front, with battens
    with p.at((0, 1.615, 0), rx=4):
        n = 9
        for i in range(n):
            p.board(-1.0 + 2.0 / n * (i + .5), 0, 0, 2.0 / n - .006, 0.04, 0.90, c, wobble=.003, shade=.14, skip='y', **W)
        for z in (-0.28, 0.28): p.board(0, 0.04, z, 1.94, 0.028, 0.08, tone(c, .85), wobble=.001, **W)
    # hatch with sliding shutter and the small vent
    z = 0.425
    for s in (-1, 1): p.board(s * 0.155, 0.22, z, 0.05, 0.40, 0.035, tone(c, .8), **W)
    p.board(0, 0.57, z, 0.36, 0.05, 0.035, tone(c, .8), **W)
    quad(p, (-.13, .23, .417), (.13, .23, .417), (.13, .57, .417), (-.13, .57, .417), '#181210', ao=False)
    p.board(0, 0.33, z, 0.262, 0.25, 0.022, c, **W)
    p.box(0, 0.36, z + .025, 0.09, 0.03, 0.03, IRON, bevel=0.005, layer='metal')
    quad(p, (.53, 1.18, .416), (.71, 1.18, .416), (.71, 1.34, .416), (.53, 1.34, .416), '#181210', ao=False)
    for s in (-1, 1):
        p.board(0.62 + s * .11, 1.17, z, 0.035, 0.19, 0.03, tone(c, .8), **W)
        p.board(0.62, 1.155 if s < 0 else 1.335, z, 0.255, 0.035, 0.03, tone(c, .8), **W)
    for x in (-0.63, 0.63):
        for y0 in (0.30, 1.02, 1.42): p.box(x, y0, 0.416, 0.03, 0.03, 0.012, IRON, bevel=0, skip='z', layer='metal')
    # spilled grain and a wooden measure
    with p.at((0.02, 0.0, 0.43), s=(1.3, 1, .5)):
        p.lathe([(0.13, 0.002), (0.08, 0.028), (0.001, 0.055)], '#c9a352', seg=9, layer='straw')
    with p.at((-0.45, 0.0, 0.52)):
        p.lathe([(0.001, 0), (0.085, 0), (0.095, 0.16), (0.080, 0.16), (0.075, 0.12), (0.001, 0.12)], '#8a6038', seg=9, layer='wood')
        p.lathe([(0.077, 0.13), (0.001, 0.145)], '#c9a352', seg=9, layer='straw')

# ------------------------------------------------------------------ carved ceiling rosette (hang: top face at y = 0.08)
def int_ceiling_rose(p):
    with p.at(s=(1.079, 1, 1.079)):                      # 1.50 across the flats
        _ceiling_rose(p)

def _ceiling_rose(p):
    c = PAINT; top = 0.08; pale = '#f2e0b4'; gilt = '#f0c25a'; red = '#d0654a'; teal = '#72b3a4'
    def under(pts, col, **kw):
        f = [np.array(v, float) for v in pts]
        n = np.zeros(3)
        for i in range(len(f)): n += np.cross(f[i], f[(i + 1) % len(f)])
        p.tri_soup([f if n[1] < 0 else f[::-1]], col, **kw)
    def pol(a, rad, y): return (rad * math.sin(a), y, rad * math.cos(a))
    oct_ = [math.radians(22.5 + 45 * i) for i in range(8)]
    # boarded octagonal ground, its eight segments alternating in tone, and a top cover
    for i in range(8):
        a, b = oct_[i], oct_[(i + 1) % 8]
        under([pol(a, .75, .058), pol(b, .75, .058), pol(b, .565, .058), pol(a, .565, .058)], teal if i % 2 else red, **W)
        under([pol(a, .565, .058), pol(b, .565, .058), (0, .058, 0)], tone(red if i % 2 else teal, .9), **W)
        p.tri_soup([[(0, top, 0), pol(a, .75, top), pol(b, .75, top)]], c, **W)
        quad(p, pol(a, .75, .058), pol(b, .75, .058), pol(b, .75, top), pol(a, .75, top), tone(c, .9), **W)
    # outer and inner mouldings
    for rad, w, y in ((0.722, 0.038, 0.040), (0.565, 0.018, 0.046)):
        p.sweep([(-w / 2, 0), (w / 2, 0), (w / 4, y - .060), (-w / 4, y - .060)],
                [pol(a, rad, .060) for a in [math.radians(22.5 - 22.5 + 45 * i + 22.5) for i in range(8)] + [math.radians(22.5)]], c, up=(0, 1, 0), caps=False, **W)
    # sunburst: long carved leaves with a ridge, alternately long and short
    n = 32
    for i in range(n):
        a = 2 * math.pi * i / n; long = i % 2 == 0
        r0, r1, wd = 0.17, 0.535 if long else 0.43, 0.040 if long else 0.028
        rm = r0 + (r1 - r0) * .68; side = np.array((math.cos(a), 0, -math.sin(a)))
        base = np.array(pol(a, r0, .058)); tip = np.array(pol(a, r1, .056))
        mid = np.array(pol(a, rm, .058)); ridge = np.array(pol(a, rm, .030))
        l, rr = mid - side * wd, mid + side * wd
        cl = pale if long else gilt
        under([base, l, ridge], cl); under([base, ridge, rr], tone(cl, .74))
        under([l, tip, ridge], tone(cl, .9)); under([ridge, tip, rr], tone(cl, .66))
    # ring of six-petal flowers
    for i in range(16):
        a = 2 * math.pi * (i + .5) / 16
        x, z = 0.642 * math.sin(a), 0.642 * math.cos(a)
        for k in range(6):
            b = 2 * math.pi * k / 6 + a
            tip = (x + .058 * math.sin(b), .052, z + .058 * math.cos(b))
            l = (x + .034 * math.sin(b - .5), .050, z + .034 * math.cos(b - .5))
            rr = (x + .034 * math.sin(b + .5), .050, z + .034 * math.cos(b + .5))
            under([(x, .040, z), l, tip], '#efe6d0'); under([(x, .040, z), tip, rr], '#cfc2a4')
        for k in range(6):
            b, d = 2 * math.pi * k / 6, 2 * math.pi * (k + 1) / 6
            under([(x + .018 * math.sin(b), .038, z + .018 * math.cos(b)), (x + .018 * math.sin(d), .038, z + .018 * math.cos(d)), (x, .026, z)], gilt)
    # central disc and hanging eight-sided boss with its flower
    p.lathe([(0.001, 0.016), (0.055, 0.018), (0.075, 0.030), (0.105, 0.032), (0.130, 0.044), (0.175, 0.040), (0.190, 0.058)], pale, seg=16, smooth_angle=20)
    p.lathe([(0.001, 0.0), (0.024, 0.004), (0.020, 0.012), (0.045, 0.018)], gilt, seg=8, smooth_angle=20)
    for k in range(8):
        a = 2 * math.pi * k / 8
        under([(0, .014, 0), pol(a - .22, .075, .020), pol(a, .115, .026)], gilt); under([(0, .014, 0), pol(a, .115, .026), pol(a + .22, .075, .020)], tone(gilt, .85))

INTERIOR = {f.__name__: f for f in (int_sofra, int_kilim, int_cushion_floor, int_sedir_1m, int_sedir_corner, int_yukluk, int_ocak_hood,
                                    int_grain_bin, int_sergen_1m, int_chest, int_mangal, int_stove, int_lamp_gas, int_cupboard_carved,
                                    int_loom, int_ocak_plain, int_bed_brass, int_ceiling_rose)}
