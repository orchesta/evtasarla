"""openings. Pivot 'hole': bottom centre of the wall hole on the OUTER wall face (z=0), front +z.
Parts must fill the hole w x h; trim may overlap the wall by a few cm in front (z 0..0.05).

Depth bands (metres), so that parts sharing one hole never touch:
  window          -0.155 .. -0.05   (only casings and sills, OUTSIDE the hole, come in front of the wall)
  grille/lattice  -0.045 .. +0.01
  closed shutter  -0.04  .. +0.02
  open shutter    +0.008 .. +0.06, inner edge >= 0.085 (0.80 hole) from the hole: window casings stay <= 0.066 wide
"""
import math
import numpy as np
from kitlib import Part, arch_points, hexc, norm, EMIT, SHELTERED, LAYER

PAINT = '#efe9e0'          # tintable surfaces: near white, alpha=1, engine supplies the paint colour
IRON = '#3d3936'; BRASS = '#a58443'; DARK = '#1d1612'
STONE = '#d9c7a3'
W = dict(layer='wood', tint=1)
FE = dict(layer='metal')
LIME = dict(layer='lime')
# 'ashlar' is a whole coursed wall and 'rock' a cliff face; dressed limestone and basalt are fine grained, so they use 'lime'
ASH = dict(layer='lime')            # dressed block
ROUGH = dict(layer='rock')          # field stone
CARVE = dict(layer='lime')          # carved and moulded limestone: fine grain only
CS = 0.066                 # casing width beside a hole that may carry shutters


# ============================================================ helpers (candidates for kitlib)
def bx(p, x, y, z, w, h, d, c, bevel=0.008, skip='', **kw):
    """p.box, without the slit it leaves: a skipped face also drops its chamfer, so the box stops one bevel short on that side"""
    b = min(bevel, min(w, h, d) * 0.225)
    lo = {k: (b if k in skip else 0.0) for k in 'xyz'}; hi = {k: (b if k.upper() in skip else 0.0) for k in 'xyz'}
    p.box(x + (hi['x'] - lo['x']) / 2, y - lo['y'], z + (hi['z'] - lo['z']) / 2,
          w + lo['x'] + hi['x'], h + lo['y'] + hi['y'], d + lo['z'] + hi['z'], c, bevel=bevel, skip=skip, **kw)


def mould(p, pts, prof, c, closed=False, cap=True, smooth=34, **kw):
    """sweep a profile along a path in the xy plane with mitred corners and grain along the path.
    pts: [(x, y)]; prof: [(s, z)] from the inner back edge, over the front, to the outer back edge;
    s is measured to the LEFT of travel (outward for a path running up, across and down)."""
    pts = [np.array(q, float) for q in pts]
    n = len(pts); segs = n if closed else n - 1
    D = [norm(pts[(i + 1) % n] - pts[i]) for i in range(segs)]
    N = [np.array([-d[1], d[0]]) for d in D]
    mit, vn = [], []
    for i in range(n):
        a = N[(i - 1) % segs] if (closed or i > 0) else N[0]
        b = N[i % segs] if (closed or i < n - 1) else N[segs - 1]
        m = norm(a + b); mit.append(m / max(0.35, float(np.dot(m, a))))
        vn.append((a, b, float(np.dot(a, b)) > math.cos(math.radians(smooth))))
    U = [0.0]
    for i in range(segs): U.append(U[-1] + float(np.linalg.norm(pts[(i + 1) % n] - pts[i])))
    V = [0.0]
    for j in range(len(prof) - 1): V.append(V[-1] + math.dist(prof[j], prof[j + 1]))
    def at(i, j): q = pts[i % n] + mit[i % n] * prof[j][0]; return np.array([q[0], q[1], prof[j][1]])
    P, NN, UV, T = [], [], [], []
    for j in range(len(prof) - 1):
        ds, dz = prof[j + 1][0] - prof[j][0], prof[j + 1][1] - prof[j][1]
        ns, nz = norm([-dz, ds])
        for i in range(segs):
            i1 = (i + 1) % n
            n0 = norm(vn[i][0] + vn[i][1]) if vn[i][2] else N[i]
            n1 = norm(vn[i1][0] + vn[i1][1]) if vn[i1][2] else N[i]
            b = len(P)
            P += [at(i, j), at(i1, j), at(i1, j + 1), at(i, j + 1)]
            NN += [(n0[0] * ns, n0[1] * ns, nz), (n1[0] * ns, n1[1] * ns, nz), (n1[0] * ns, n1[1] * ns, nz), (n0[0] * ns, n0[1] * ns, nz)]
            UV += [(U[i], V[j]), (U[i + 1], V[j]), (U[i + 1], V[j + 1]), (U[i], V[j + 1])]
            for t in ((0, 1, 2), (0, 2, 3)):
                q = [P[b + k] for k in t]
                cr = np.cross(q[1] - q[0], q[2] - q[0])
                if np.linalg.norm(cr) < 1e-10: continue
                t = [b + k for k in t]
                if np.dot(cr, np.add(NN[b], NN[b + 1])) < 0: t = [t[0], t[2], t[1]]
                T.append(tuple(t))
    p.add(P, NN, UV, T, c, **kw)
    if cap and not closed:
        for i, sg in ((0, -1.0), (n - 1, 1.0)):
            ring = [at(i, j) for j in range(len(prof))]
            d = D[0] if sg < 0 else D[-1]
            nrm = np.zeros(3)
            for k in range(len(ring)): nrm += np.cross(ring[k], ring[(k + 1) % len(ring)])
            if np.dot(nrm[:2], d * sg) < 0: ring = ring[::-1]
            p.tri_soup([ring], c, **kw)


def rect_path(x0, y0, x1, y1):
    return [(x0, y0), (x0, y1), (x1, y1), (x1, y0)]


def rail_prof(t, back, front, ch=0.006, inner=True):
    """member of width t with a chamfered (moulded) inner edge"""
    pr = [(0, back), (0, front - ch), (ch, front), (t - ch * .5, front), (t, front - ch * .5), (t, back)]
    return pr if inner else pr[1:]


def frame(p, w, h, t, back, front, c=PAINT, bottom=True, ch=0.008, **kw):
    """timber frame filling a w x h hole"""
    kw = kw or W
    prof = [(0, back), (0, front - ch), (ch, front), (t, front)]        # outer faces are buried in the reveal
    if bottom: mould(p, rect_path(-w / 2 + t, t, w / 2 - t, h - t), prof, c, closed=True, **kw)
    else: mould(p, [(-w / 2 + t, 0), (-w / 2 + t, h - t), (w / 2 - t, h - t), (w / 2 - t, 0)], prof, c, cap=False, **kw)


def pane(p, x0, y0, x1, y1, z, hole):
    p.glass([(x0, y0), (x1, y1)], z, *hole)


def sash(p, cx, y0, w, h, cols, rows, z, hole, t=0.042, bar=0.017, c=PAINT, glaze=True):
    """one glazed leaf, z = its front face"""
    x0, x1 = cx - w / 2 + t, cx + w / 2 - t
    mould(p, rect_path(x0, y0 + t, x1, y0 + h - t), rail_prof(t, z - 0.034, z), c, closed=True, **W)
    bp = [(-bar / 2, z - 0.024), (-bar / 2, z - 0.012), (0, z - 0.004), (bar / 2, z - 0.012), (bar / 2, z - 0.024)]
    for i in range(1, cols):
        x = x0 + (x1 - x0) * i / cols
        mould(p, [(x, y0 + t), (x, y0 + h - t)], bp, c, cap=False, **W)
    for j in range(1, rows):
        y = y0 + t + (h - 2 * t) * j / rows
        mould(p, [(x0, y), (x1, y)], [(s, zz - 0.001) for s, zz in bp], c, cap=False, **W)
    if glaze: pane(p, x0 - .005, y0 + t - .005, x1 + .005, y0 + h - t + .005, z - 0.022, hole)


def casing(p, w, h, t=CS, front=0.026, c=PAINT, path=None, **kw):
    """pervaz: moulded architrave around the hole, mitred; the bottom ends stand on the sill"""
    kw = kw or W
    o = -0.012                                   # laps the reveal edge so no seam shows
    prof = [(0, -0.01), (0, front - .006), (.007, front), (.020, front), (.026, front - .010), (t - o - .016, front - .010),
            (t - o - .010, front - .002), (t - o, front - .006), (t - o, 0)]
    a = w / 2 + o
    mould(p, path or [(-a, 0), (-a, h + o), (a, h + o), (a, 0)], prof, c, cap=False, **kw)


def sill(p, w, t=0.055, out=0.085, ext=0.045, c=PAINT, back=-0.052, y=0.008, **kw):
    """denizlik: sloped sill board with a drip nose; top just covers the bottom reveal"""
    kw = kw or W
    hw = w / 2 + CS + ext
    o = [(back, y), (out - .012, y - .014), (out, y - .026), (out, y - t + .012), (out - .014, y - t), (-0.004, y - t)]
    f = [[(-hw, yy, z) for z, yy in o], [(hw, yy, z) for z, yy in o]]
    faces = [[f[0][i], f[1][i], f[1][i + 1], f[0][i + 1]] for i in range(len(o) - 1)]
    faces += [f[0], f[1][::-1]]
    P, N, UV, T = [], [], [], []
    ctr = np.array([0, y - t / 2, out / 3])
    for fc in faces:
        q = [np.array(v, float) for v in fc]
        nn = norm(np.cross(q[1] - q[0], q[2] - q[0]))
        if np.dot(nn, np.mean(q, 0) - ctr) < 0: q = q[::-1]; nn = -nn
        b = len(P)
        for v in q: P.append(v); N.append(nn); UV.append((v[0], v[2] + v[1]) if abs(nn[0]) < .9 else (v[2], v[1]))
        T += [(b, b + i, b + i + 1) for i in range(1, len(q) - 1)]
    p.add(P, N, UV, T, c, **kw)


def cornice(p, w, y, t=CS, c=PAINT, ext=0.04, **kw):
    """moulded head board over the casing"""
    kw = kw or W
    hw = w / 2 + t + ext
    bx(p, 0, y, 0.014, hw * 2 - .05, 0.022, 0.028, c, bevel=0.007, skip='z', **kw)
    bx(p, 0, y + .022, 0.030, hw * 2, 0.026, 0.060, c, bevel=0.009, skip='z', **kw)


def peg(p, x, y, z, r=0.012, c=IRON, h=None, seg=6, **kw):
    """domed nail head / peg seen from +z"""
    kw = kw or FE
    h = h or r * .65
    P = [(x, y, z + h)]; N = [(0, 0, 1)]
    for i in range(seg):
        a = 2 * math.pi * i / seg
        P.append((x + r * math.cos(a), y + r * math.sin(a), z)); N.append(norm((math.cos(a), math.sin(a), .55)))
    p.add(P, N, [(q[0], q[1]) for q in P], [(0, 1 + i, 1 + (i + 1) % seg) for i in range(seg)], c, **kw)


def strap(p, x0, x1, y, z, hw=0.022, c=IRON, nails=3, pin=True):
    """hand forged strap hinge: pintle at x0, tapering to a spear tip at x1"""
    s = 1 if x1 > x0 else -1; L = abs(x1 - x0)
    o = [(0, -hw), (L * .72, -hw * .55), (L * .80, -hw * .45), (L * .86, -hw * .95), (L, 0),
         (L * .86, hw * .95), (L * .80, hw * .45), (L * .72, hw * .55), (0, hw)]
    p.extrude([(x0 + s * a, y + b) for a, b in o], 0.007, c, z=z + 0.0035, bevel=0.0, back=False, **FE)
    for i in range(nails): peg(p, x0 + s * L * (.14 + .56 * i / max(1, nails - 1)), y, z + 0.007, r=hw * .38)
    if pin:
        p.tube([(x0, y - hw * 1.5, z + .002), (x0, y + hw * 1.5, z + .002)], 0.010, c, seg=5, **FE)


def ring(p, x, y, z, rx, ry, r=0.008, c=IRON, n=10, plate=0.034, **kw):
    """ring knocker hanging from a boss on a rosette"""
    if plate:
        o = [(x + plate * (1 if i % 2 else .72) * math.cos(i * math.pi / 6), y + plate * (1 if i % 2 else .72) * math.sin(i * math.pi / 6)) for i in range(12)]
        p.extrude(o, 0.008, c, z=z + .004, bevel=0.0, back=False, **FE)
    peg(p, x, y, z + 0.008, r=0.017, c=c, h=0.022)
    path = [(x + rx * math.sin(a), y - ry + ry * math.cos(a), z + 0.022 - 0.004 * math.cos(a)) for a in [i * 2 * math.pi / n for i in range(n)]]
    p.tube(path, [r * (1 + .45 * (1 - math.cos(i * 2 * math.pi / n)) / 2) for i in range(n)], c, seg=4, closed=True, **FE)


def planks(p, x0, x1, y0, y1, z, t=0.03, pw=0.14, c=PAINT, gap=0.006, top=None, shade=0.11, back=True, rough=0.0, **kw):
    """vertical boards, random widths, front face at z. top(x) gives a shaped upper end."""
    kw = kw or W
    r = p.rng; n = max(1, int(round((x1 - x0) / pw)))
    ws = [r.uniform(.82, 1.18) for _ in range(n)]; k = (x1 - x0) / sum(ws)
    x = x0
    for i in range(n):
        wd = ws[i] * k
        tone = 1 + r.uniform(-shade, shade)      # one factor for all three channels
        col = tuple(min(1, v * tone) for v in hexc(c))
        dz = r.uniform(-.003, .001)
        a, b = x + gap / 2, x + wd - gap / 2
        jit = lambda: r.uniform(-rough, rough)
        if top:
            o = [(a, y0), (b, y0), (b, top(b)), ((a + b) / 2, top((a + b) / 2)), (a, top(a))]
        else:
            o = [(a + jit(), y0), (b + jit(), y0), (b + jit(), (y0 + y1) / 2), (b + jit(), y1 - abs(jit())),
                 (a + jit(), y1 - abs(jit())), (a + jit(), (y0 + y1) / 2)]
        plank_solid(p, o, z - t + dz, z + dz, col, **kw)
        x += wd
    if back:
        ya = y1 if not top else min(top(x0), top(x1))
        o = [(x0, y0), (x1, y0), (x1, ya), (x0, ya)]
        if top: o = [(x0, y0), (x1, y0), (x1, top(x1))] + [(x1 + (x0 - x1) * i / 8, top(x1 + (x0 - x1) * i / 8)) for i in range(1, 9)]
        p.tri_soup([[(a, b, z - t - .004) for a, b in o]], tuple(v * .5 for v in hexc(c)), **kw)


def plank_solid(p, o, z0, z1, c, ch=0.005, **kw):
    """convex board outline (ccw), chamfered front rim, no back; grain vertical"""
    o = [np.array(q, float) for q in o]; n = len(o)
    ctr = sum(o) / n
    x0 = min(q[0] for q in o); along = p.rng.uniform(0, 1.2); flip = p.rng.random() < .5
    x1 = max(q[0] for q in o)
    inner = [q + np.clip(ctr - q, -ch, ch) for q in o]
    P, N, UV, T = [], [], [], []
    def face(vs, nn):
        b = len(P)
        for v in vs: P.append(v); N.append(nn); UV.append((v[1] + along, (x1 - v[0] if flip else v[0] - x0) + v[2]))
        T.extend((b, b + i, b + i + 1) for i in range(1, len(vs) - 1))
    face([(q[0], q[1], z1) for q in inner], (0, 0, 1))
    for i in range(n):
        a, b = o[i], o[(i + 1) % n]; ia, ib = inner[i], inner[(i + 1) % n]
        e = norm(b - a); nn = (e[1], -e[0], 0)
        face([(a[0], a[1], z1 - ch), (b[0], b[1], z1 - ch), (ib[0], ib[1], z1), (ia[0], ia[1], z1)], norm((nn[0], nn[1], 1)))
        face([(a[0], a[1], z0), (b[0], b[1], z0), (b[0], b[1], z1 - ch), (a[0], a[1], z1 - ch)], nn)
    p.add(P, N, UV, T, c, **kw)


def poly(p, o, z0, z1, c, bevel=0.008, **kw):
    """stone or timber slab from z0 to z1 with a chamfered front and no back face"""
    p.extrude(o, z1 - z0, c, z=(z0 + z1) / 2, bevel=bevel, back=False, **kw)


def block(p, x0, y0, x1, y1, z0, z1, c, jit=0.004, bevel=0.012, shade=0.07, **kw):
    """one dressed stone"""
    kw = kw or ASH
    r = p.rng; k = 1 + r.uniform(-shade, shade)
    col = tuple(min(1, v * k) for v in hexc(c))
    j = lambda: r.uniform(-jit, jit)
    poly(p, [(x0 + j(), y0 + j()), (x1 + j(), y0 + j()), (x1 + j(), y1 + j()), (x0 + j(), y1 + j())], z0, z1 + j() * .7, col, bevel=bevel, **kw)


def spandrels(p, arch, a, top, z0, z1, c, bevel=0.004, **kw):
    """fill between an arch (points left to right) and the top corners of the rectangular hole, half width a"""
    m = len(arch) // 2
    left = [q for q in arch[:m + 1]]
    right = [q for q in arch[m:]]
    y0 = arch[0][1]
    a += .008; top += .008
    L = [(-a, y0)] + ([left[0]] if left[0][0] > -a + 1e-4 else []) + left[1:] + ([(0, top)] if top - left[-1][1] > .002 else []) + [(-a, top)]
    R = [(a, top)] + ([(0, top)] if top - right[0][1] > .002 else []) + right[:-1] + ([right[-1]] if right[-1][0] < a - 1e-4 else []) + [(a, y0)]
    for o in (L, R):
        q = [o[0]]
        for s in o[1:]:
            if math.dist(s, q[-1]) > 1e-3: q.append(s)
        poly(p, q, z0, z1, c, bevel=bevel, **kw)


def round_bar(p, a, b, r, c=IRON, seg=4, **kw):
    p.tube([a, b], r, c, seg=seg, caps=False, **(kw or FE))


def knot(p, x, y, z, r, c=IRON):
    """swollen eye of a lokma grille"""
    P = [(x, y, z + r), (x + r, y, z), (x, y + r * 1.25, z), (x - r, y, z), (x, y - r * 1.25, z)]
    N = [(0, 0, 1), (1, 0, .4), (0, 1, .4), (-1, 0, .4), (0, -1, .4)]
    p.add(P, [norm(n) for n in N], [(q[0], q[1]) for q in P], [(0, 1, 2), (0, 2, 3), (0, 3, 4), (0, 4, 1)], c, **FE)


def lokma(p, w, h, z, nx, ny, r=0.009, arch=None, y0=0.0):
    """wrought grille: vertical bars threaded through eyes on the flat cross bars. arch(x) -> top of a bar."""
    top = arch or (lambda x: h)
    xs = [-w / 2 + w * (i + 1) / (nx + 1) for i in range(nx)]
    for x in xs:
        round_bar(p, (x, y0, z), (x, top(x), z), r)
    for j in range(ny):
        y = y0 + (h - y0) * (j + 1) / (ny + 1)
        half = w / 2
        if arch:
            lo, hi = 0.0, w / 2
            for _ in range(20):
                m = (lo + hi) / 2
                if arch(m) > y: lo = m
                else: hi = m
            half = lo
        round_bar(p, (-half, y, z - .002), (half, y, z - .002), r * .95)
        for x in xs:
            if abs(x) < half - .02: knot(p, x, y, z - .002, r * 2.1)


def lath(p, a, b, z0, z1, t, c=PAINT, **kw):
    """flat lath from a to b: front and two sides only"""
    kw = kw or W
    a, b = np.array(a, float), np.array(b, float)
    d = norm(b - a); n = np.array([-d[1], d[0]]) * t / 2
    L = float(np.linalg.norm(b - a))
    q = [a - n, b - n, b + n, a + n]
    P, N, UV, T = [], [], [], []
    def face(vs, nn, uv):
        base = len(P); P.extend(vs); N.extend([nn] * 4); UV.extend(uv); T.extend([(base, base + 1, base + 2), (base, base + 2, base + 3)])
    off = p.rng.uniform(0, 1)
    face([(v[0], v[1], z1) for v in q], (0, 0, 1), [(off, 0), (off + L, 0), (off + L, t), (off, t)])
    for i, j, s in ((0, 1, -1), (2, 3, 1)):
        nn = (s * n[0] / (t / 2), s * n[1] / (t / 2), 0)
        face([(q[i][0], q[i][1], z0), (q[j][0], q[j][1], z0), (q[j][0], q[j][1], z1), (q[i][0], q[i][1], z1)], nn,
             [(off, 0), (off + L, 0), (off + L, z1 - z0), (off, z1 - z0)])
    p.add(P, N, UV, T, c, **kw)


def lattice(p, x0, y0, x1, y1, z, pitch, t, c=PAINT, d=0.010, **kw):
    """diagonal laths clipped to a rectangle, two layers"""
    for sgn, zz in ((1, z), (-1, z + d)):
        ks = [y - sgn * x for x in (x0, x1) for y in (y0, y1)]
        k = math.floor(min(ks) / pitch) * pitch + pitch / 2
        while k < max(ks):
            xa, xb = sorted(((y0 - k) * sgn, (y1 - k) * sgn))
            xa, xb = max(xa, x0), min(xb, x1)
            if xb - xa > 0.03:
                lath(p, (xa, sgn * xa + k), (xb, sgn * xb + k), zz, zz + d, t, c)
            k += pitch


def shrink(o, d=0.010):
    """pull a polygon inward by about d (the plaster web stays 2d wide between neighbours)"""
    cx, cy = sum(q[0] for q in o) / len(o), sum(q[1] for q in o) / len(o)
    return [(x + (cx - x) * d / (math.dist((x, y), (cx, cy)) or 1), y + (cy - y) * d / (math.dist((x, y), (cx, cy)) or 1)) for x, y in o]


def grow(o, d=0.010):
    return shrink(o, -d)


def tracery(p, outline, holes, z, c='#e6dfcf'):
    """carved gypsum screen: each hole gets its own sheet of coloured glass 14 mm behind the face"""
    for o, col in holes: stained(p, grow(o, .006), z - .014, col)
    p.extrude(outline, 0.022, c, z=z - .011, bevel=0.0, holes=[o for o, _ in holes], back=False, **LIME)
    p.tri_soup([[(x, y, z - .026) for x, y in outline]], '#8d877c', ao=False, **LIME)      # no sight through the joints


def star_lights(cy, r, cols):
    """centre roundel ringed by eight pointed petals"""
    out = [(disc(0, cy, r * .34, 8), cols[0])]
    for i in range(8):
        a = math.pi / 4 * i
        d = lambda rr, da: (rr * math.cos(a + da), cy + rr * math.sin(a + da))
        out.append(([d(r * .47, 0), d(r * .73, .25), d(r, 0), d(r * .73, -.25)], cols[1 + i % 2]))
    return out


def stained(p, o, z, c):
    """coloured glass: the glass shader cannot colour the lamp light, so these glow through the EMIT flag"""
    a = sum(o[i][0] * o[(i + 1) % len(o)][1] - o[(i + 1) % len(o)][0] * o[i][1] for i in range(len(o)))
    if a < 0: o = o[::-1]
    c = tuple(v * .66 for v in hexc(c))       # they glow at night: keep them below the clear panes
    p.add([(x, y, z) for x, y in o], [(0, 0, 1)] * len(o), list(o), [(0, i, i + 1) for i in range(1, len(o) - 1)], c, layer='flat', flags=EMIT, ao=False)


def disc(cx, cy, r, n=8, start=None):
    s = math.pi / n if start is None else start
    return [(cx + r * math.cos(s + 2 * math.pi * i / n), cy + r * math.sin(s + 2 * math.pi * i / n)) for i in range(n)]


# ============================================================ windows
def opn_window_sash_2x4(p):
    w, h = 0.70, 1.40
    frame(p, w, h, 0.05, -0.155, -0.052)
    iw = w - 0.096; half = (h - 0.096) / 2
    sash(p, 0, 0.048 + half - .018, iw, half + .018, 2, 2, -0.100, (w, h), t=0.038)
    sash(p, 0, 0.048, iw, half + .016, 2, 2, -0.062, (w, h), t=0.038)          # lower sash slides up in front
    for s in (-1, 1):                                                          # parting beads and lift pegs
        bx(p, s * (iw / 2 + .002), 0.05, -0.058, 0.014, h - 0.1, 0.012, PAINT, bevel=0.003, skip='zyY', **W)
        peg(p, s * 0.16, 0.048 + .019, -0.062, r=0.011, h=0.012)
    casing(p, w, h)
    sill(p, w)
    cornice(p, w, h + CS - .012)


def casement_leaves(p, w, y0, h, rows, hole, z=-0.066, cols=1, t=0.040, hinges=True):
    lw = w / 2
    for s in (-1, 1):
        sash(p, s * lw / 2, y0, lw + .0004, h, cols, rows, z, hole, t=t)
    bx(p, 0, y0 + .004, z + 0.005, 0.028, h - .008, 0.012, PAINT, bevel=0.004, skip='z', **W)      # astragal
    peg(p, 0.0, y0 + h * .50, z + 0.011, r=0.012)
    bx(p, 0.0, y0 + h * .50 - .045, z + 0.015, 0.008, 0.06, 0.006, IRON, bevel=0.002, skip='z', **FE)
    if hinges:
        for s in (-1, 1):
            for y in (y0 + h * .16, y0 + h * .84):
                bx(p, s * (w / 2 - .002), y - .03, z + .004, 0.012, 0.06, 0.008, IRON, bevel=0.002, skip='z', **FE)


def opn_window_casement(p):
    w, h = 0.80, 1.22
    frame(p, w, h, 0.052, -0.155, -0.052)
    iw = w - 0.104
    casement_leaves(p, iw, 0.052, 0.77, 2, (w, h))
    mould(p, [(-iw / 2 - .012, 0.846), (iw / 2 + .012, 0.846)], [(-.026, -0.13), (-.026, -0.062), (-.010, -0.046), (.014, -0.050), (.024, -0.062), (.024, -0.13)], PAINT, cap=False, **W)
    for s in (-1, 1): sash(p, s * iw / 4, 0.870, iw / 2 + .0004, h - 0.052 - 0.870, 1, 1, -0.066, (w, h), t=0.032)
    bx(p, 0, 0.870, -0.066, 0.032, h - 0.052 - 0.870, 0.014, PAINT, bevel=0.004, skip='zyY', **W)
    casing(p, w, h)
    sill(p, w)
    cornice(p, w, h + CS - .012)


def opn_window_tall_casement(p):
    """the row window of Safranbolu konaks: dark flat surround, two narrow leaves of four panes, transom at two thirds"""
    w, h = 0.70, 1.40
    frame(p, w, h, 0.042, -0.155, -0.052)
    iw = w - 0.084
    casement_leaves(p, iw, 0.042, 0.875, 3, (w, h), t=0.034)
    bx(p, 0, 0.917, -0.092, iw, 0.042, 0.074, PAINT, bevel=0.008, skip='zxX', **W)
    casement_leaves(p, iw, 0.959, h - .042 - .959, 1, (w, h), t=0.034, hinges=False)
    # surround: a broad flat board standing proud, with a thin bead at the inner edge
    prof = [(0, -0.008), (0, 0.030), (0.006, 0.036), (0.016, 0.036), (0.020, 0.028), (0.074, 0.028), (0.078, 0.022), (0.078, 0)]
    a = w / 2 - .012
    mould(p, [(-a, 0), (-a, h - .012), (a, h - .012), (a, 0)], prof, PAINT, cap=False, **W)
    sill(p, w, t=0.05, out=0.07, ext=0.02)
    bx(p, 0, h + .064, 0.024, w + 0.20, 0.032, 0.048, PAINT, bevel=0.009, skip='z', **W)
    for s in (-1, 1):
        for y in (h + .028, 0.03): peg(p, s * (w / 2 + .024), y, 0.028, r=0.007, **W)


def beam(p, a, b, t, z0, z1, c=PAINT, jit=0.006, n=None, round_=0.022, **kw):
    """adze squared timber from a to b (xy), t thick: faceted, uneven, with waney arrises and sawn ends"""
    kw = kw or W
    r = p.rng
    a, b = np.array(a, float), np.array(b, float)
    L = float(np.linalg.norm(b - a)); d = (b - a) / L; s = np.array([-d[1], d[0]])
    n = n or max(2, int(L / 0.22))
    ch = min(round_, t * .3)
    tone = 1 + r.uniform(-.09, .06)
    col = tuple(min(1, v * tone) for v in hexc(c))
    rings = []
    for i in range(n + 1):
        u = i / n
        o = a + d * L * u + s * r.uniform(-jit, jit) * .6
        h = t / 2 + r.uniform(-jit, jit) * .7
        zf = z1 + r.uniform(-jit, jit)
        sec = [(-h, z0), (-h, zf - ch * r.uniform(.6, 1.4)), (-h + ch * r.uniform(.7, 1.3), zf), (r.uniform(-.25, .25) * t, zf + r.uniform(0, jit * .8)),
               (h - ch * r.uniform(.7, 1.3), zf), (h, zf - ch * r.uniform(.6, 1.4)), (h, z0)]
        rings.append([np.array([o[0] + s[0] * q, o[1] + s[1] * q, z]) for q, z in sec])
    off = r.uniform(0, 1)
    P, N, UV, T = [], [], [], []
    def face(vs, uv):
        nn = norm(np.cross(vs[1] - vs[0], vs[2] - vs[0]) + np.cross(vs[2] - vs[0], vs[3] - vs[0]) if len(vs) == 4 else np.cross(vs[1] - vs[0], vs[2] - vs[0]))
        k = len(P); P.extend(vs); N.extend([nn] * len(vs)); UV.extend(uv); T.extend((k, k + i, k + i + 1) for i in range(1, len(vs) - 1))
    m = len(rings[0])
    for i in range(n):
        for j in range(m - 1):
            q = [rings[i][j], rings[i + 1][j], rings[i + 1][j + 1], rings[i][j + 1]]
            u0, u1 = off + L * i / n, off + L * (i + 1) / n
            v0, v1 = j * t / 4, (j + 1) * t / 4
            face(q, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)])
    for i, sg in ((0, -1), (n, 1)):
        ring = rings[i] if sg < 0 else rings[i][::-1]
        nn = np.cross(ring[2] - ring[0], ring[4] - ring[0])
        if np.dot(nn[:2], d * sg) < 0: ring = ring[::-1]
        face(ring, [(q[2], q[1]) for q in ring])
    # winding: the section runs from the back over the front to the back, outward is checked per face
    for k, (i, j, l) in enumerate(T):
        cr = np.cross(P[j] - P[i], P[l] - P[i])
        if np.dot(cr, N[i]) < 0: T[k] = (i, l, j)
    mid = (a + b) / 2
    for k in range(len(N)):
        out = P[k] - np.array([mid[0], mid[1], (z0 + z1) / 2])
        if abs(float(np.dot(N[k][:2], d))) < .9:
            perp = out.copy(); perp[:2] -= d * np.dot(perp[:2], d)
            if np.dot(N[k], perp) < 0: N[k] = -N[k]
    for k, (i, j, l) in enumerate(T):
        if np.dot(np.cross(P[j] - P[i], P[l] - P[i]), N[i]) < 0: T[k] = (i, l, j)
    p.add(P, N, UV, T, col, **kw)


def rough(p, x0, y0, x1, y1, z0, z1, c, jit=0.008, bevel=0.02, shade=.1):
    """field stone: lumpy outline with knocked off corners, broad worn chamfer"""
    r = p.rng; k = 1 + r.uniform(-shade, shade)
    col = tuple(min(1, v * k) for v in hexc(c))
    cut = min(x1 - x0, y1 - y0) * .24
    cs = [cut * r.uniform(.5, 1.4) for _ in range(4)]
    base = [[(x0 + cs[0], y0), (x1 - cs[1], y0)], [(x1, y0 + cs[1]), (x1, y1 - cs[2])], [(x1 - cs[2], y1), (x0 + cs[3], y1)], [(x0, y1 - cs[3]), (x0, y0 + cs[0])]]
    o = []
    for a, b in base:                       # one or two extra bumps along each side
        L = math.dist(a, b); n = 2 if L > .14 else 1
        o.append(a)
        for i in range(1, n): o.append((a[0] + (b[0] - a[0]) * i / n + r.uniform(-jit, jit) * 1.6, a[1] + (b[1] - a[1]) * i / n + r.uniform(-jit, jit) * 1.6))
        o.append(b)
    o = [(x + r.uniform(-jit, jit) * .5, y + r.uniform(-jit, jit) * .5) for x, y in o]
    poly(p, o, z0, z1 + r.uniform(-.006, .006), col, bevel=min(bevel, cut * .6), **ROUGH)


def hewn(p, o, z0, z1, c=PAINT, jit=0.006, bevel=0.012, **kw):
    """adze-hewn timber: irregular outline"""
    kw = kw or W
    r = p.rng; out = []
    for i, a in enumerate(o):
        b = o[(i + 1) % len(o)]
        L = math.dist(a, b); n = max(1, int(L / 0.34))
        for k in range(n):
            t = k / n
            out.append((a[0] + (b[0] - a[0]) * t + r.uniform(-jit, jit), a[1] + (b[1] - a[1]) * t + r.uniform(-jit, jit)))
    tone = 1 + r.uniform(-.09, .06)
    col = tuple(min(1, v * tone) for v in hexc(c))
    horiz = max(q[0] for q in o) - min(q[0] for q in o) > max(q[1] for q in o) - min(q[1] for q in o)
    n0 = len(p.V)
    poly(p, out, z0, z1 + r.uniform(-.004, .004), col, bevel=bevel, **kw)
    if horiz:                                   # extrude puts grain along y; turn it for beams
        for v in p.V[n0:]:
            if v[1][2] > .5: v[2] = (v[2][1], v[2][0])


def opn_window_village_small(p):
    """rubble wall window: squared jambs, a heavy uneven lintel beam bearing well into the wall, a split sill"""
    w, h = 0.60, 0.70
    for s in (-1, 1):
        beam(p, (s * (w / 2 - .018), 0.0), (s * (w / 2 - .022), h + .004), 0.082, -0.15, -0.006 if s < 0 else -0.012, jit=.005, n=4, round_=.016)
    beam(p, (-w / 2 - .12, h + .022), (w / 2 + .13, h + .032), 0.118, -0.12, 0.042, jit=.009, n=5)
    beam(p, (-w / 2 - .075, -.022), (w / 2 + .070, -.018), 0.078, -0.14, 0.048, jit=.007, n=4)
    iw = w - 0.11
    for s in (-1, 1):
        sash(p, s * iw / 4, 0.014, iw / 2 + .004, h - .046, 1, 3, -0.062, (w, h), t=0.036, bar=0.015)
    bx(p, 0, 0.03, -0.055, 0.022, h - .07, 0.014, PAINT, bevel=0.004, skip='z', **W)
    bx(p, 0, h - .048, -0.095, iw + .01, 0.052, 0.034, PAINT, bevel=0.004, skip='zxX', **W)      # head, under the uneven lintel
    peg(p, 0, 0.30, -0.048, r=0.011)
    for s in (-1, 1):                                       # trenails holding lintel to jambs
        peg(p, s * (w / 2 - .02), h + .030, 0.047, r=0.011, h=0.008, seg=5, **W)


def opn_window_wide(p):
    w, h = 1.40, 1.45
    frame(p, w, h, 0.065, -0.155, -0.052)
    iw = w - 0.13; lw = (iw - 0.10) / 3
    for i in (-1, 0, 1):
        sash(p, i * (lw + .05), 0.065, lw, h - .13, 1, 3, -0.066, (w, h), t=0.042)
    for s in (-1, 1):
        x = s * (lw + .05) / 2
        bx(p, x, 0.065, -0.093, 0.052, h - .13, 0.092, PAINT, bevel=0.009, skip='zyY', **W)      # mullions
        for y in (h * .2, h * .78):
            bx(p, x + s * .032, y, -0.058, 0.012, 0.065, 0.008, IRON, bevel=0.002, skip='z', **FE)
    for x in (0.02, lw / 2 + .075): bx(p, x + .02, h * .48, -0.056, 0.008, 0.06, 0.012, IRON, bevel=0.002, skip='z', **FE)
    casing(p, w, h, t=0.075)
    sill(p, w, ext=0.05)
    hewn(p, [(-w / 2 - .14, h + .06), (w / 2 + .14, h + .06), (w / 2 + .14, h + .15), (-w / 2 - .14, h + .15)], 0.0, 0.05, jit=0.003, bevel=0.012)
    for x in (-w / 2 - .02, w / 2 + .02): peg(p, x, h + .105, 0.050, r=0.014, **W)


def arch_top_fn(a, hs, rise):
    R = (a * a + rise * rise) / (2 * rise)
    return lambda x: hs + rise - R + math.sqrt(max(0.0, R * R - x * x))


def opn_window_stone_arch(p):
    w, hs, rise = 0.90, 1.30, 0.45
    h = hs + rise
    a = w / 2
    inner = arch_points(w, hs, rise, 18)
    outer = arch_points(w + 0.36, hs, rise + 0.18, 18)
    n = 9
    for i in range(n):                         # voussoirs: warm and pale limestone in turn
        k0, k1 = i * 2, i * 2 + 2
        o = inner[k0:k1 + 1] + outer[k0:k1 + 1][::-1]
        col = hexc('#cbb086' if i % 2 == 0 else '#b89a70')
        if i != n // 2: poly(p, o, -0.075, 0.035, col, bevel=0.010, **ASH)
    # keystone: stands proud and carries a carved rosette
    k = [(-0.075, h - .004), (0.075, h - .004), (0.105, h + .225), (-0.105, h + .225)]
    poly(p, k, -0.075, 0.058, '#ceb48b', bevel=0.014, **ASH)
    cy = h + .11
    for i in range(8):
        an = i * math.pi / 4
        c0, s0 = math.cos(an), math.sin(an)
        o = [(c0 * .014 - s0 * 0, cy + s0 * .014), (c0 * .040 - s0 * .020, cy + s0 * .040 + c0 * .020),
             (c0 * .066, cy + s0 * .066), (c0 * .040 + s0 * .020, cy + s0 * .040 - c0 * .020)]
        poly(p, o, 0.055, 0.072, '#e0cda6', bevel=0.005, **CARVE)
    peg(p, 0, cy, 0.058, r=0.022, c='#cdb58c', h=0.024, seg=8, **CARVE)
    # hood mould over the voussoirs
    hood = arch_points(w + 0.36, hs, rise + 0.18, 18)
    mould(p, hood, [(-.004, 0.0), (-.004, 0.050), (.012, 0.066), (.038, 0.060), (.052, 0.030), (.052, 0.0)], '#bda178', smooth=40, **CARVE)
    spandrels(p, inner, a, h, -0.10, -0.002, '#bfa47b', **ASH)
    for s in (-1, 1):                          # long and short jamb stones, then a carved impost
        y = 0.0; j = 0
        while y < hs - .09:
            bh = min(0.31, hs - .08 - y)
            bw = 0.17 if j % 2 == 0 else 0.25
            x0, x1 = sorted((s * a, s * (a + bw)))
            block(p, x0, y + .004, x1, y + bh - .004, -0.075, 0.032, '#c4aa80')
            y += bh; j += 1
        x0, x1 = sorted((s * (a - .004), s * (a + .24)))
        block(p, x0, hs - .08, x1, hs - .034, -0.075, 0.050, '#ccb38a', jit=0.001, bevel=0.010)
        x0, x1 = sorted((s * (a - .004), s * (a + .265)))
        block(p, x0, hs - .034, x1, hs + .003, -0.075, 0.068, '#ccb38a', jit=0.001, bevel=0.012)
        # sill corbels
        with p.at((s * (a - .02), 0, 0), ry=-90):
            p.extrude([(0.0, -0.13), (0.11, -0.13), (0.105, -0.165), (0.075, -0.185), (0.055, -0.225), (0.0, -0.265)], 0.11, '#b29670', bevel=0.012, **ASH)
    block(p, -a - .22, -0.135, a + .22, -0.075, -0.02, 0.085, '#baa078', jit=0.002, bevel=0.012)
    block(p, -a - .27, -0.075, a + .27, 0.006, -0.11, 0.135, '#c6af88', jit=0.002, bevel=0.018)
    # timber window deep in the reveal
    mould(p, [(-a + .05, 0.0), (-a + .05, hs)] + arch_points(w - .10, hs, rise - .05, 14)[1:-1] + [(a - .05, hs), (a - .05, 0.0)],
          [(0, -0.155), (0, -0.108), (.008, -0.098), (.052, -0.098)], PAINT, cap=False, **W)
    casement_leaves(p, w - 0.10, 0.008, hs - .035, 3, (w, h), z=-0.112, t=0.042)
    bx(p, 0, hs - .03, -0.13, w - .09, 0.058, 0.060, PAINT, bevel=0.008, skip='zxX', **W)
    top = arch_points(w - .09, hs, rise - .045, 18)
    p.glass([(-a + .045, hs)] + top[1:-1] + [(a - .045, hs)], -0.130, w, h)
    for an in (-60, -30, 0, 30, 60):
        t = math.radians(an); L = 0.37 if abs(an) > 45 else 0.39
        lath(p, (math.sin(t) * .06, hs + .02 + math.cos(t) * .06), (math.sin(t) * L, hs + .02 + math.cos(t) * L), -0.130, -0.115, 0.018)
    mould(p, [(-.085, hs + .022)] + [(-.085 * math.cos(math.pi * i / 6), hs + .022 + .085 * math.sin(math.pi * i / 6)) for i in range(1, 6)] + [(.085, hs + .022)],
          [(-.008, -0.128), (-.008, -0.112), (.008, -0.112), (.008, -0.128)], PAINT, cap=False, **W)
    # forged grille just behind the face
    lokma(p, w, h, -0.026, 4, 7, r=0.0095, arch=arch_top_fn(a, hs, rise), y0=0.0)


def opn_window_stone_lintel(p):
    w, h = 0.80, 1.20
    a = w / 2
    for s in (-1, 1):                          # dressed jambs in long and short work
        y = 0.0; j = 0
        for bh in (0.20, 0.40, 0.20, 0.40):
            bw = 0.21 if j % 2 == 0 else 0.13
            x0, x1 = sorted((s * a, s * (a + bw)))
            block(p, x0, y + .004, x1, y + bh - .004, -0.06, 0.028, '#bdae8e', bevel=0.012)
            y += bh; j += 1
    # monolithic lintel with a low gable and a carved panel
    poly(p, [(-a - .19, h), (a + .19, h), (a + .19, h + .17), (0, h + .235), (-a - .19, h + .17)], -0.10, 0.042, '#c4b595', bevel=0.016, **ASH)
    mould(p, [(-a - .20, h + .175), (0, h + .243), (a + .20, h + .175)], [(-.008, 0.0), (-.008, 0.060), (.012, 0.072), (.036, 0.050), (.036, 0.0)], '#b7a787', **CARVE)
    for o in (disc(0, h + .105, .052, 8), ):
        poly(p, o, 0.04, 0.056, '#c8ba9b', bevel=0.008, **CARVE)
    peg(p, 0, h + .105, 0.056, r=0.022, c='#c9b896', h=0.012, seg=8, **CARVE)
    for x0, x1 in ((-.34, -.09), (.09, .34)):            # sunk panels beside the rosette
        mould(p, rect_path(x0, h + .068, x1, h + .140), [(-.012, 0.040), (-.006, 0.056), (.006, 0.056), (.012, 0.040)], '#c8ba9b', closed=True, **CARVE)
    block(p, -a - .10, -0.075, a + .10, 0.008, -0.052, 0.10, '#c0b191', jit=0.002, bevel=0.020)
    # timber casement, deep set
    frame(p, w, h, 0.05, -0.155, -0.075)
    casement_leaves(p, w - 0.10, 0.05, h - .10, 3, (w, h), z=-0.088)


def lobed_points(a, hs, rise, nl, depth, per=5):
    """pointed arch whose edge is scalloped: cusps point into the opening"""
    base = arch_points(2 * a, hs, rise, 2 * 30, 'pointed')
    half = base[:31]
    L = [0.0]
    for i in range(1, len(half)): L.append(L[-1] + math.dist(half[i - 1], half[i]))
    def at(s):
        for i in range(1, len(half)):
            if s <= L[i] + 1e-9:
                t = (s - L[i - 1]) / (L[i] - L[i - 1] or 1)
                q = (half[i - 1][0] + (half[i][0] - half[i - 1][0]) * t, half[i - 1][1] + (half[i][1] - half[i - 1][1]) * t)
                d = norm((half[i][0] - half[i - 1][0], half[i][1] - half[i - 1][1]))
                return q, (d[1], -d[0])                 # inward
        return half[-1], (0, -1)
    out = []
    for i in range(nl * per + 1):
        u = i / (nl * per)
        q, n = at(u * L[-1])
        k = depth * (1 - abs(math.sin(math.pi * nl * u)))
        if i == 0: k = depth * .5
        out.append((q[0] + n[0] * k, q[1] + n[1] * k))
    out[-1] = (0.0, out[-1][1])
    return out                                           # left springing to apex


def opn_window_lobed(p):
    w, h = 1.00, 2.40
    a = w / 2; hs = 1.62; rise = h - hs - .015
    B1, B2, WH = '#514f4e', '#474544', '#d3ccbd'
    nl = 5; per = 3
    inner = lobed_points(a - .012, hs, rise - .012, nl, 0.075, per)
    outer = arch_points(w + 0.40, hs, rise + 0.21, 40, 'pointed')[:21]
    nv = nl * 2
    for side in (-1, 1):
        def m(o): return o if side < 0 else [(-x, y) for x, y in o][::-1]
        for i in range(nv):                      # black and white wedge stones, half a lobe each
            k0 = round(i * (nl * per) / nv); k1 = round((i + 1) * (nl * per) / nv)
            j0 = round(i * 20 / nv); j1 = round((i + 1) * 20 / nv)
            o = inner[k0:k1 + 1] + outer[j0:j1 + 1][::-1]
            white = i % 2 == 1
            poly(p, m(o), -0.09, 0.040 if white else 0.034, hexc(WH if white else B1), bevel=0.007, **ASH)
    # toothed outer edge and a moulded basalt label
    edge = arch_points(w + 0.40, hs, rise + 0.21, 48, 'pointed')
    for i in range(1, 47, 3):
        a0, a1 = edge[i], edge[i + 2]
        mid = edge[i + 1]; d = norm((a1[0] - a0[0], a1[1] - a0[1])); n = (-d[1], d[0])
        o = [a0, a1, (mid[0] + n[0] * .055, mid[1] + n[1] * .055)]
        p.extrude(o, 0.028, WH, z=0.014, bevel=0.0, back=False, **ASH)
    # spandrel corners of the hole that the arch stones leave open
    spandrels(p, arch_points(w - .02, hs, rise - .02, 20, 'pointed'), a, h, -0.14, 0.008, B2, **ASH)
    for s in (-1, 1):                            # flat basalt jambs, capital at the springing
        y = 0.0; j = 0
        while y < hs - .11:
            bh = min(0.385, hs - .10 - y) if hs - .10 - y > .50 else hs - .10 - y
            x0, x1 = sorted((s * (a - .006), s * (a + (.20 if j % 2 == 0 else .25))))
            block(p, x0, y + .004, x1, y + bh - .004, -0.09, 0.028, B1 if j % 2 == 0 else B2, shade=.05)
            y += bh; j += 1
        x0, x1 = sorted((s * (a - .035), s * (a + .24)))
        block(p, x0, hs - .10, x1, hs - .055, -0.09, 0.045, B2, jit=.001)
        x0, x1 = sorted((s * (a - .05), s * (a + .27)))
        block(p, x0, hs - .055, x1, hs - .002, -0.09, 0.065, WH, jit=.001)
    block(p, -a - .28, -0.095, a + .28, 0.008, -0.10, 0.11, B1, jit=.002, bevel=.018)
    # timber sash: 4 x 7 small panes below, small arched lights in the tympanum
    iw = w - .02
    frame(p, w + .002, hs - .03, 0.055, -0.155, -0.095)
    sash(p, 0, 0.045, iw - .09, hs - .12, 4, 7, -0.108, (w, h), t=0.032, bar=0.015)
    bx(p, 0, hs - .075, -0.125, iw, 0.070, 0.06, PAINT, bevel=0.01, skip='zxX', **W)
    glass = arch_points(w - .002, hs, rise - .004, 20, 'pointed')          # runs under the lobed stones
    p.glass([(-a + .001, hs - .02)] + glass[1:-1] + [(a - .001, hs - .02)], -0.132, w, h)
    top = arch_points(w - .03, hs, rise - .03, 20, 'pointed')
    mould(p, [(-a + .055, hs - .02)] + [(x * .89, hs + (y - hs) * .93) for x, y in top[1:-1]] + [(a - .055, hs - .02)],
          [(-.004, -0.135), (-.004, -0.112), (.042, -0.112), (.042, -0.135)], PAINT, cap=False, **W)
    for x, yt in ((-.23, .36), (0, .66), (.23, .36)):
        lath(p, (x, hs - .02), (x, hs + yt), -0.130, -0.112, 0.022)
    for x in (-.115, .115):
        arc = [(x - .105, hs + .20)] + [(x - .105 * math.cos(math.pi * i / 6), hs + .20 + .105 * math.sin(math.pi * i / 6)) for i in range(1, 6)] + [(x + .105, hs + .20)]
        mould(p, arc, [(-.008, -0.130), (-.008, -0.114), (.008, -0.114), (.008, -0.130)], PAINT, cap=False, **W)
    lath(p, (-.40, hs + .20), (.40, hs + .20), -0.130, -0.116, 0.018)
    # white painted iron scrollwork across the lower third
    z = -0.030
    for y in (0.045, 0.66, 0.735): round_bar(p, (-a, y, z), (a, y, z), 0.011, c=WH)
    for i in range(7):
        x = -a + .02 + i * (w - .04) / 6
        round_bar(p, (x, 0.0, z - .004), (x, 0.735, z - .004), 0.008, c=WH)
        peg(p, x, 0.76, z - .006, r=0.018, c=WH, h=0.02)
    for i in range(6):
        cx = -a + .02 + (i + .5) * (w - .04) / 6
        for yy, sg in ((0.23, 1), (0.50, -1)):
            path = []
            for k in range(8):
                t = k / 7; an = -math.pi / 2 + t * math.pi * 2.35; rr = .066 * (1 - .68 * t)
                path.append((cx + sg * rr * math.cos(an) * .95, yy + sg * (rr * math.sin(an)) + sg * t * .02, z + .006))
            p.tube(path, 0.006, WH, seg=3, caps=False, **FE)
        lath(p, (cx, 0.29), (cx, 0.44), z, z + .01, 0.012, c=WH, **FE)


def opn_window_round_head(p):
    w, h = 0.80, 1.70
    a = w / 2; hs = h - a - .0
    t = 0.052
    R = a - t
    def semi(r, n=16, y=hs): return [(-r * math.cos(math.pi * i / n), y + r * math.sin(math.pi * i / n)) for i in range(n + 1)]
    path = [(-R, t)] + semi(R) + [(R, t)]
    mould(p, path, [(0, -0.155), (0, -0.064), (.010, -0.052), (t, -0.052)], PAINT, cap=False, **W)
    bx(p, 0, 0, -0.103, w, t, 0.10, PAINT, bevel=0.008, skip='zxXy', **W)
    spandrels(p, semi(a - .004, 16), a, h, -0.155, -0.010, PAINT, bevel=0.004, **W)
    for s in (-1, 1):                                        # raised triangle in each spandrel
        o = [(s * (a - .035), h - .035), (s * (a - .035), h - .17), (s * (a - .17), h - .035)]
        poly(p, o[::s], -0.010, 0.010, PAINT, bevel=0.012, **W)
    # two leaves, then a fan light with radial bars
    casement_leaves(p, 2 * R - .004, t, hs - t - .03, 3, (w, h), t=0.038)
    bx(p, 0, hs - .032, -0.095, 2 * R, 0.058, 0.082, PAINT, bevel=0.010, skip='zxX', **W)
    top = semi(R - .004, 16, hs + .02)
    p.glass([(x, y - (0 if 0 < i < 16 else 0)) for i, (x, y) in enumerate(top)], -0.088, w, h)
    mould(p, semi(R - .040, 16, hs + .026), [(0, -0.09), (0, -0.072), (.008, -0.064), (.040, -0.064)], PAINT, cap=False, **W)
    mould(p, semi(.11, 8, hs + .026), [(-.009, -0.090), (-.009, -0.076), (0, -0.068), (.009, -0.076), (.009, -0.090)], PAINT, cap=False, **W)
    for an in (36, 72, 108, 144):
        c0, s0 = -math.cos(math.radians(an)), math.sin(math.radians(an))
        lath(p, (c0 * .115, hs + .026 + s0 * .115), (c0 * (R - .04), hs + .026 + s0 * (R - .04)), -0.088, -0.071, 0.017)
    # moulded archivolt, imposts and keystone
    ca = a - .012
    mould(p, [(-ca, 0)] + semi(ca, 20) + [(ca, 0)],
          [(0, -0.01), (0, 0.016), (.010, 0.026), (.030, 0.026), (.038, 0.014), (.060, 0.020), (.074, 0.034), (.086, 0.030), (.086, 0)], PAINT, cap=False, **W)
    for s in (-1, 1):
        bx(p, s * (a + .036), hs - .045, 0.022, 0.12, 0.028, 0.044, PAINT, bevel=0.007, skip='z', **W)
        bx(p, s * (a + .036), hs - .017, 0.027, 0.135, 0.030, 0.054, PAINT, bevel=0.009, skip='z', **W)
    poly(p, [(-.038, h - .05), (.038, h - .05), (.058, h + .11), (-.058, h + .11)], 0.0, 0.052, PAINT, bevel=0.012, **W)
    poly(p, [(-.018, h - .025), (.018, h - .025), (.028, h + .082), (-.028, h + .082)], 0.048, 0.064, PAINT, bevel=0.008, **W)
    bx(p, 0, h + .11, 0.028, 0.15, 0.028, 0.056, PAINT, bevel=0.008, skip='z', **W)
    sill(p, w, t=0.06, out=0.095, ext=0.05)


def opn_window_top_arched(p):
    """gypsum tracery with coloured glass in a slim timber surround, ogee-round head"""
    w, h = 0.45, 0.60
    a = w / 2; hs = 0.37; rise = h - hs
    t = 0.032
    top = [(-(a - t) * math.cos(math.pi * i / 14), hs + (rise - t) * math.sin(math.pi * i / 14) ** .9) for i in range(15)]
    top[7] = (0.0, h - t + .006)
    path = [(-a + t, t)] + top + [(a - t, t)]
    mould(p, path, [(0, -0.07), (0, -0.008), (.010, 0.006), (.028, 0.020), (.046, 0.018), (.052, 0.0)], PAINT, cap=False, **W)
    bx(p, 0, -0.012, -0.022, w + .05, 0.046, 0.090, PAINT, bevel=0.010, skip='z', **W)
    spandrels(p, [(x * a / (a - t), hs + (y - hs) * 1.02) for x, y in top], a, h, -0.08, -0.004, PAINT, tint=1, **LIME)      # plastered in the house colour
    cy = .212
    lights = star_lights(cy, .145, ('#2f8a80', '#c08a2a', '#8e2f26'))
    for s in (-1, 1):
        lights.append(([(s * .170, .048), (s * .170, .116), (s * .100, .048)], '#2f5f8e'))          # corners below the star
        lights.append(([(s * .170, .376), (s * .104, .376), (s * .170, .312)], '#2f5f8e'))
        lights.append(([(s * .014, .393), (s * .062, .385), (s * .062, .442), (s * .014, .470)], '#5f8a38'))
        lights.append(([(s * .078, .383), (s * .156, .380), (s * .128, .442), (s * .078, .462)], '#b4592a'))
    lights.append(([(0, .480), (.030, .508), (0, .540), (-.030, .508)], '#c08a2a'))
    outline = [(-a + t - .004, t - .004)] + [(x * 1.02, y + .004) for x, y in top] + [(a - t + .004, t - .004)]
    tracery(p, outline, lights, -0.022)


def opn_window_top_square(p):
    w = h = 0.40
    frame(p, w, h, 0.040, -0.09, -0.012)
    mould(p, rect_path(-w / 2 + .012, .012, w / 2 - .012, h - .012),
          [(0, -0.01), (0, 0.012), (.008, 0.020), (.040, 0.016), (.048, 0.0)], PAINT, closed=True, **W)
    cy = .20
    lights = star_lights(cy, .130, ('#2f8a80', '#c4652a', '#c99a32'))
    for sx in (-1, 1):
        for sy in (-1, 1):
            lights.append(([(sx * .150, cy + sy * .150), (sx * .068, cy + sy * .150), (sx * .150, cy + sy * .068)], '#4f8a3c'))
    a = .166
    tracery(p, [(-a, cy - a), (a, cy - a), (a, cy + a), (-a, cy + a)], lights, -0.022)
    peg(p, 0, cy, -0.036, r=0.014, c='#e6dfcf', h=0.014, **LIME)


def opn_window_vent_round(p):
    """one squared block of limestone, barely proud of the wall, with a moulded round eye"""
    w = 0.40
    cy = 0.20
    n = 16
    def circ(r, i): a = 2 * math.pi * i / n; return (r * math.cos(a), cy + r * math.sin(a))
    c = '#c5aa80'
    p.extrude([(-.204, -.004), (.202, -.002), (.206, w + .002), (-.201, w + .005)], 0.024, c, z=-0.002, bevel=0.008,
              holes=[[circ(.128, i) for i in range(n)]], back=False, **ASH)
    ring_path = [circ(.104, -i) for i in range(n)]            # clockwise: left of travel = outward
    mould(p, ring_path, [(0, -0.05), (0, 0.020), (.016, 0.036), (.036, 0.026), (.050, 0.040), (.064, 0.014)], '#cdb48a', closed=True, smooth=40, **CARVE)
    mould(p, ring_path, [(.001, -0.15), (.001, -0.048)], '#6d5a43', closed=True, smooth=40, **CARVE)
    p.tri_soup([[(x, y, -0.148) for x, y in [circ(.108, i) for i in range(n)]]], '#1a130e', ao=False)
    round_bar(p, (-.106, cy, -0.024), (.106, cy, -0.024), 0.008)
    round_bar(p, (0, cy - .106, -0.016), (0, cy + .106, -0.016), 0.008)
    knot(p, 0, cy, -0.016, 0.016)


def opn_window_slit(p):
    """loophole between four field stones of the rubble wall"""
    w, h = 0.20, 0.50
    for s in (-1, 1):                       # splayed cheeks running into the wall
        x_out, x_in = s * .050, s * .028
        q = [(x_out, .05, .004), (x_in, .05, -.15), (x_in, h - .06, -.15), (x_out, h - .06, .004)]
        p.tri_soup([q[::-1] if s > 0 else q], '#7d705e', **ROUGH)
    rough(p, -.138, .040, -.040, .25, -0.06, 0.022, '#a2937a')
    rough(p, -.128, .255, -.042, h - .050, -0.06, 0.014, '#908269')
    rough(p, .038, .045, .126, .31, -0.06, 0.016, '#877a66')
    rough(p, .042, .315, .134, h - .056, -0.06, 0.026, '#9b8d74')
    rough(p, -.150, h - .082, .145, h + .046, -0.16, 0.040, '#a19279', jit=.011, bevel=.030)
    rough(p, -.122, -0.044, .134, .062, -0.10, 0.030, '#83765f', jit=.009, bevel=.024)
    p.tri_soup([[(-.034, 0, -.15), (.034, 0, -.15), (.034, h - .05, -.15), (-.034, h - .05, -.15)]], '#1a140f', ao=False)
    for x0, y0, x1, y1 in ((-.103, 0, -.044, h), (.044, 0, .103, h), (-.044, h - .065, .044, h), (-.044, 0, .044, .052)):      # mortar behind the joints
        p.tri_soup([[(x0, y0, -.03), (x1, y0, -.03), (x1, y1, -.03), (x0, y1, -.03)]], '#6b604f', **LIME)


# ============================================================ shutters, lattices, grilles
def open_leaf(p, s, w, h, hole_w, face):
    """place one open leaf beside the hole and draw its hinges; face(p, lw, h) draws the leaf around x=0"""
    total = 1.77 / 0.80 * hole_w
    lw = total / 2 - hole_w / 2 - 0.085
    xin = hole_w / 2 + 0.085
    with p.at((s * xin, 0, 0.022), ry=s * p.rng.uniform(1.0, 2.8)):
        with p.at((s * lw / 2, 0, 0)):
            face(p, lw, h, s)
    for y in (h * .16, h * .82):
        # the pintle is driven into the wall just outside the casing
        x = s * (hole_w / 2 + 0.076)
        bx(p, x - s * .006, y - .045, 0.008, 0.026, 0.02, 0.026, IRON, bevel=0.003, skip='z', **FE)
        p.tube([(x, y - .04, 0.032), (x, y + .032, 0.032)], 0.009, IRON, seg=6, **FE)


def plank_face(p, lw, h, s):
    planks(p, -lw / 2, lw / 2, 0.004, h - .004, 0.008, t=0.024, pw=0.105, back=False, rough=0.003, shade=.13)
    p.tri_soup([[(-lw / 2 + .004, .006, -0.017), (-lw / 2 + .004, h - .006, -0.017), (lw / 2 - .004, h - .006, -0.017), (lw / 2 - .004, .006, -0.017)]], PAINT, **W)
    for y in (h * .16, h * .82):
        bx(p, 0, y - .040, 0.016, lw - .016, 0.080, 0.018, PAINT, bevel=0.006, skip='z', **W)
        strap(p, -s * (lw / 2 + .004), s * lw * .36, y, 0.025, hw=0.021, pin=False, nails=3)
        peg(p, s * lw * .42, y, 0.025, r=0.009)
    # diagonal brace from the lower hinge up to the free edge
    y0, y1 = h * .16 + .042, h * .82 - .042
    a, b = (-s * (lw / 2 - .02), y0), (s * (lw / 2 - .02), y1)
    d = .036
    poly(p, [(a[0], a[1]), (a[0] + s * d * 1.6, a[1]), (b[0], b[1]), (b[0] - s * d * 1.6, b[1])][::s], 0.006, 0.022, PAINT, bevel=0.005, **W)


def opn_shutter_plank_pair(p):
    w, h = 0.80, 1.22
    for s in (-1, 1):
        open_leaf(p, s, w, h, w, plank_face)
        x = s * (1.77 / 2 - .03)                        # hold-back hook in the wall
        p.tube([(x, -0.035, 0.004), (x, -0.035, 0.05), (x, .02, 0.058)], 0.008, IRON, seg=4, **FE)


def panel(p, x0, y0, x1, y1, z, c=PAINT, depth=0.018):
    """raised and fielded panel: moulding round a sunk bed, field with four slopes"""
    mould(p, rect_path(x0, y0, x1, y1), [(-.022, z - .004), (-.008, z + .008), (.004, z + .010), (.008, z)], c, closed=True, **W)
    m = min(x1 - x0, y1 - y0)
    g = min(.035, m * .14); ix = min(.045, m * .2)
    a0, b0, a1, b1 = x0 + g, y0 + g, x1 - g, y1 - g
    O = [(a0, b0, z - .006), (a1, b0, z - .006), (a1, b1, z - .006), (a0, b1, z - .006)]
    I = [(a0 + ix, b0 + ix, z + depth - .006), (a1 - ix, b0 + ix, z + depth - .006), (a1 - ix, b1 - ix, z + depth - .006), (a0 + ix, b1 - ix, z + depth - .006)]
    k = 1 + p.rng.uniform(-.05, .05)
    col = tuple(min(1, v * k) for v in hexc(c))
    p.tri_soup([[O[i], O[(i + 1) % 4], I[(i + 1) % 4], I[i]] for i in range(4)] + [I], col, **W)


def framed_leaf(p, lw, h, rails, st=0.062, z=0.014, t=0.030, c=PAINT):
    """stile and rail construction. rails: [(y0, y1)] bottom to top; panels fill between them."""
    for s in (-1, 1):
        bx(p, s * (lw / 2 - st / 2), 0.004, z - t / 2, st, h - .008, t, c, bevel=0.004, skip='zy', **W)
    for y0, y1 in rails:
        bx(p, 0, y0, z - t / 2 - .001, lw - 2 * st + .006, y1 - y0, t, c, bevel=0.004, skip='zxX', **W)
    for (_, a), (b, _) in zip(rails, rails[1:]):
        yield -lw / 2 + st, a, lw / 2 - st, b


def panel_face(p, lw, h, s):
    rails = [(0.004, .09), (h * .34, h * .34 + .06), (h * .50, h * .50 + .06), (h - .075, h - .004)]
    for x0, y0, x1, y1 in framed_leaf(p, lw, h, rails, st=0.058):
        panel(p, x0 + .008, y0 + .008, x1 - .008, y1 - .008, 0.002)
        p.tri_soup([[(x0, y0, -.005), (x1, y0, -.005), (x1, y1, -.005), (x0, y1, -.005)]], PAINT, **W)
    p.tri_soup([[(-lw / 2 + .004, .006, -0.017), (-lw / 2 + .004, h - .006, -0.017), (lw / 2 - .004, h - .006, -0.017), (lw / 2 - .004, .006, -0.017)]], PAINT, **W)
    for y in (h * .16, h * .82):
        strap(p, -s * (lw / 2 + .004), s * lw * .24, y, 0.014, hw=0.018, pin=False, nails=3)
    peg(p, s * (lw / 2 - .03), h * .50 + .03, 0.013, r=0.012)


def opn_shutter_panel_pair(p):
    w, h = 0.80, 1.22
    for s in (-1, 1):
        open_leaf(p, s, w, h, w, panel_face)
        x = s * (1.77 / 2 - .03)
        p.tube([(x, -0.035, 0.004), (x, -0.035, 0.048), (x, .02, 0.056)], 0.008, IRON, seg=4, **FE)


def louvre_face(p, lw, h, s):
    st = 0.052
    rails = [(0.004, .085), (h * .47, h * .47 + .055), (h - .07, h - .004)]
    for x0, y0, x1, y1 in framed_leaf(p, lw, h, rails, st=st, z=0.018, t=0.036):
        n = int((y1 - y0) / 0.052)
        step = (y1 - y0) / n
        for i in range(n):                  # slats shed the rain: upper edge toward the wall
            yc = y0 + step * (i + .5)
            zf, zb, dy, th = 0.012, -0.014, 0.022, 0.008
            f = [(x0, yc - dy, zf), (x1, yc - dy, zf), (x1, yc + dy, zb), (x0, yc + dy, zb)]
            top = [(x, y + th, z) for x, y, z in f]
            p.tri_soup([top, [f[0], f[1], top[1], top[0]], [f[0], f[3], f[2], f[1]]], PAINT, flags=SHELTERED, **W)
    for y in (h * .14, h * .84):
        strap(p, -s * (lw / 2 + .004), s * lw * .12, y, 0.018, hw=0.017, pin=False, nails=3)
    bx(p, s * (lw / 2 - .03), h * .47 + .006, 0.022, 0.022, 0.045, 0.01, IRON, bevel=0.003, skip='z', **FE)


def opn_shutter_louvre_pair(p):
    w, h = 0.80, 1.40
    for s in (-1, 1):
        open_leaf(p, s, w, h, w, louvre_face)
        x = s * (1.77 / 2 - .03)
        p.tube([(x, -0.035, 0.004), (x, -0.035, 0.048), (x, .02, 0.056)], 0.008, IRON, seg=4, **FE)


def opn_shutter_closed(p):
    w, h = 0.80, 1.22
    for s in (-1, 1):
        xa, xb = sorted((s * .002, s * (w / 2 - .004)))
        planks(p, xa, xb, 0.006, h - .005, -0.012, t=0.026, pw=0.135, back=False, rough=0.0, shade=.13, gap=0.005)
        for y in (h * .17, h * .81):
            strap(p, s * (w / 2 - .012), s * .07, y, -0.013, hw=0.024, nails=3)
        for y in (.055, h - .055):
            for x in (.09, .29): peg(p, s * x, y, -0.013, r=0.009, seg=4)
    bx(p, 0.014, 0.008, -0.006, 0.036, h - .016, 0.014, PAINT, bevel=0.005, skip='z', **W)     # cover strip
    ring(p, -.055, h * .50, -0.012, 0.028, 0.032, r=0.006, plate=0.026, n=8)
    bx(p, .012, h * .42, 0.003, 0.09, 0.022, 0.008, IRON, bevel=0.002, skip='z', **FE)
    # behind the joints
    p.tri_soup([[(-w / 2, 0, -0.04), (w / 2, 0, -0.04), (w / 2, h, -0.04), (-w / 2, h, -0.04)]], '#8a827a', **W)


def opn_lattice_kafes(p):
    """privacy screen over the lower half of a window"""
    w, h = 0.70, 0.70
    t = 0.046
    mould(p, rect_path(-w / 2 + t, t + .008, w / 2 - t, h - t), [(0, -0.042), (0, -0.004), (.008, 0.006), (t, 0.006)], PAINT, closed=True, **W)
    lattice(p, -w / 2 + t - .006, t + .002, w / 2 - t + .006, h - t + .006, -0.030, 0.100, 0.019)
    bx(p, 0, h - .014, -0.004, w + .004, 0.028, 0.040, PAINT, bevel=0.008, skip='z', **W)        # hand rail cap
    for s in (-1, 1):
        for y in (.05, h - .06): peg(p, s * (w / 2 - .022), y, 0.006, r=0.008)


def opn_lattice_full(p):
    """two lattice leaves in a moulded frame (Safranbolu / Konya)"""
    w, h = 0.70, 1.40
    t = 0.034
    mould(p, rect_path(-w / 2 + t, t + .008, w / 2 - t, h - t), [(0, -0.042), (0, -0.002), (.008, 0.008), (t, 0.008)], PAINT, closed=True, **W)
    lw = (w - 2 * t) / 2
    st = 0.044
    for s in (-1, 1):
        cx = s * lw / 2
        x0, x1 = cx - lw / 2 + st + .001, cx + lw / 2 - st - .001
        y0, y1 = t + .008 + st, h - t - st
        mould(p, rect_path(x0, y0, x1, y1), [(0, -0.040), (0, -0.012), (.008, -0.004), (st, -0.004)], PAINT, closed=True, **W)
        lattice(p, x0 - .004, y0 - .004, x1 + .004, y1 + .004, -0.032, 0.092, 0.018, d=0.009)
        for y in (h * .14, h * .84):
            bx(p, s * (lw - .004), y, -0.001, 0.018, 0.085, 0.010, IRON, bevel=0.002, skip='z', **FE)
    bx(p, 0, t + .012, -0.001, 0.018, h - 2 * t - .014, 0.010, PAINT, bevel=0.004, skip='z', **W)
    peg(p, -.022, h * .47, -0.003, r=0.014)
    p.tube([(-.022, h * .47, 0.008), (-.028, h * .44, 0.014), (-.018, h * .415, 0.012)], 0.005, IRON, seg=4, **FE)


def opn_grille_iron(p):
    w, h = 0.80, 1.20
    lokma(p, w, h, -0.014, 5, 7, r=0.0085, y0=0.0)
    for s in (-1, 1):                                  # flat side bars pinned into the reveal
        bx(p, s * (w / 2 - .007), 0.004, -0.019, 0.012, h - .008, 0.012, IRON, bevel=0.002, skip='z', **FE)


def opn_grille_timber(p):
    w, h = 0.80, 1.20
    for i in range(3):                                  # turned square on edge
        x = -w / 2 + w * (i + 1) / 4 + p.rng.uniform(-.006, .006)
        with p.at((x, 0, -0.018), ry=45 + p.rng.uniform(-6, 6)):
            bx(p, 0, 0, 0, 0.027, h, 0.027, PAINT, bevel=0, skip='yY', **W)
    for y, t in ((h * .022, .046), (h * .50, .038), (h * .978, .046)):
        beam(p, (-w / 2, y), (w / 2, y + p.rng.uniform(-.004, .004)), t, -0.014, 0.008, jit=.0025, n=3, round_=.008)
        for i in range(3): peg(p, -w / 2 + w * (i + 1) / 4, y, 0.010, r=0.007, seg=4)


# ============================================================ doors
def threshold(p, w, c='#b3a387', out=0.11, t=0.075, top=0.028, ext=0.07):
    """stone step with the middle worn hollow by feet"""
    xs = [-w / 2 - ext, -w * .28, 0, w * .28, w / 2 + ext]
    dip = [0, -.006, -.015, -.006, 0]
    z0 = -0.17
    faces = []
    for i in range(4):
        x0, x1, y0, y1 = xs[i], xs[i + 1], top + dip[i], top + dip[i + 1]
        faces.append([(x0, y0, z0), (x0, y0, out - .025), (x1, y1, out - .025), (x1, y1, z0)])
        faces.append([(x0, y0, out - .025), (x0, y0 - .018, out), (x1, y1 - .018, out), (x1, y1, out - .025)])
        faces.append([(x0, y0 - .018, out), (x0, top - t, out), (x1, top - t, out), (x1, y1 - .018, out)])
    for s, i in ((-1, 0), (1, 4)):
        x = xs[i]
        q = [(x, top - t, z0), (x, top - t, out), (x, top - .018, out), (x, top, out - .025), (x, top, z0)]
        faces.append(q if s < 0 else q[::-1])
    p.tri_soup(faces, c, **ASH)


def panel_leaf(p, s, lw, h, z):
    """one leaf of the panelled konak door; s = -1 left, 1 right"""
    with p.at((s * lw / 2, 0, z)):
        st = 0.085
        rails = [(0.0, .17), (h * .385, h * .385 + .085), (h * .545, h * .545 + .085), (h - .105, h)]
        cells = []
        for sx in (-1, 1):
            bx(p, sx * (lw / 2 - st / 2 - .002), 0, -0.019, st, h, 0.038, PAINT, bevel=0.005, skip='zy', **W)
        for y0, y1 in rails:
            bx(p, 0, y0, -0.020, lw - 2 * st, y1 - y0, 0.038, PAINT, bevel=0.005, skip='zxX', **W)
        for (_, a), (b, _) in zip(rails, rails[1:]): cells.append((a, b))
        x0, x1 = -lw / 2 + st, lw / 2 - st
        for i, (a, b) in enumerate(cells):
            p.tri_soup([[(x0 - .01, a - .01, -.016), (x1 + .01, a - .01, -.016), (x1 + .01, b + .01, -.016), (x0 - .01, b + .01, -.016)]], PAINT, **W)
            panel(p, x0 + .012, a + .012, x1 - .012, b - .012, -0.006, depth=0.022)
            if i != 1:
                cy = (a + b) / 2                    # lozenge boss on the tall fields
                dx, dy = (x1 - x0) * .2, (b - a) * .22
                O = [(0, cy - dy, .014), (dx, cy, .014), (0, cy + dy, .014), (-dx, cy, .014)]
                top = (0, cy, .030)
                p.tri_soup([[O[k], O[(k + 1) % 4], top] for k in range(4)], PAINT, **W)
        for y in (.085, h * .385 + .042, h * .545 + .042, h - .052):
            for i in range(3):
                peg(p, -lw / 2 + .075 + i * (lw - .15) / 2, y, -0.001, r=0.014)


def opn_door_double_panel(p):
    w, h = 1.40, 2.30
    t = 0.085
    frame(p, w, h, t, -0.17, -0.03, bottom=False, ch=0.016)
    lw = (w - 2 * t) / 2
    lh = h - t - 0.002
    with p.at((0, 0.004, 0)):
        for s in (-1, 1): panel_leaf(p, s, lw + .002, lh, -0.072)
        mould(p, [(0.012, 0.004), (0.012, lh - .004)], [(-.026, -0.072), (-.026, -0.060), (-.008, -0.048), (.008, -0.048), (.026, -0.060), (.026, -0.072)], PAINT, **W)
        for s in (-1, 1):
            ring(p, s * 0.115, lh * .545 + .06, -0.070, 0.052, 0.065, r=0.009, plate=0.05)
            peg(p, s * 0.115, lh * .545 - .075, -0.068, r=0.022, c=BRASS, h=0.012, seg=8)
        p.tube([(0.07, lh * .43, -0.072), (0.08, lh * .43, -0.040), (0.20, lh * .43, -0.040), (0.21, lh * .43, -0.072)], 0.011, IRON, seg=5, **FE)
    casing(p, w, h, t=0.11, front=0.036)
    for s in (-1, 1):                                # plinth blocks under the architrave
        bx(p, s * (w / 2 + .048), -0.04, 0.026, 0.14, 0.22, 0.052, PAINT, bevel=0.012, skip='z', **W)
    bx(p, 0, h + .098, 0.016, w + .26, 0.075, 0.032, PAINT, bevel=0.008, skip='z', **W)
    for x in (-.45, 0, .45):
        poly(p, [(x - .05, h + .135), (x, h + .11), (x + .05, h + .135), (x, h + .16)], 0.030, 0.044, PAINT, bevel=0.009, **W)
    bx(p, 0, h + .173, 0.032, w + .32, 0.024, 0.064, PAINT, bevel=0.008, skip='z', **W)
    bx(p, 0, h + .197, 0.052, w + .40, 0.036, 0.104, PAINT, bevel=0.012, skip='z', **W)
    threshold(p, w, out=0.12, ext=0.14)


def timber_door_frame(p, w, h, t, front, lintel=0.13, over=0.09, c=PAINT, jit=0.004):
    for s in (-1, 1):
        beam(p, (s * (w / 2 - t / 2 + .012), 0.0), (s * (w / 2 - t / 2 + .012), h - t + .004), t + .026, -0.17, front, c=c, jit=jit, n=6, round_=.014)
    y = h - t + lintel / 2
    beam(p, (-w / 2 - over, y), (w / 2 + over, y + .006), lintel, -0.14, front + .022, c=c, jit=jit * 1.6, n=7)
    for s in (-1, 1): peg(p, s * (w / 2 - t / 2), h - t + lintel * .45, front + .028, r=0.015, h=0.012, seg=5, **W)


def opn_door_plank_single(p):
    w, h = 0.85, 1.80
    t = 0.07
    timber_door_frame(p, w, h, t, -0.016, lintel=0.14, over=0.10)
    a = w / 2 - t
    y0, y1 = 0.0, h - t + .012
    planks(p, -a, a, y0, y1, -0.062, t=0.035, pw=0.118, shade=.13, rough=0.0, gap=0.007)
    rows = (.22, h * .52, y1 - .21)
    for y in rows:                                     # nail rows mark the ledges behind
        for i in range(7):
            peg(p, -a + .045 + i * (2 * a - .09) / 6 + p.rng.uniform(-.008, .008), y + p.rng.uniform(-.006, .006), -0.062, r=0.015, h=0.013, seg=5)
    for y in (rows[0] + .09, rows[2] - .09):
        strap(p, a - .012, -a * .45, y, -0.062, hw=0.024, nails=4)
    # thumb latch and hasp
    bx(p, -a + .075, h * .50, -0.058, 0.032, 0.17, 0.008, IRON, bevel=0.003, skip='z', **FE)
    p.tube([(-a + .075, h * .50 + .035, -0.056), (-a + .075, h * .50 + .055, -0.022), (-a + .075, h * .50 + .125, -0.022), (-a + .075, h * .50 + .148, -0.056)], 0.008, IRON, seg=5, **FE)
    bx(p, -a + .10, h * .50 - .04, -0.056, 0.13, 0.024, 0.01, IRON, bevel=0.003, skip='z', **FE)
    ring(p, .02, h * .64, -0.062, 0.040, 0.048, r=0.007, plate=0.035, n=10)
    threshold(p, w, c='#a99a80', out=0.09, ext=0.07)


def opn_door_plank_double(p):
    w, h = 1.30, 2.00
    t = 0.085
    timber_door_frame(p, w, h, t, -0.012, lintel=0.16, over=0.11, jit=0.003)
    a = w / 2 - t
    y0, y1 = 0.0, h - t + .012
    for s in (-1, 1):
        xa, xb = sorted((s * .003, s * a))
        planks(p, xa, xb, y0, y1, -0.066, t=0.038, pw=0.135, shade=.12, rough=0.0, gap=0.006)
        for y in (.30, y1 - .28):
            strap(p, s * (a - .012), s * .10, y, -0.066, hw=0.028, nails=4)
        for y in (y0 + .10, h * .52, y1 - .10):
            for i in range(3):
                peg(p, s * (.095 + i * (a - .17) / 2), y, -0.066, r=0.019, h=0.016, seg=5)
        ring(p, s * 0.125, h * .60, -0.066, 0.048, 0.058, r=0.008, plate=0.044, n=10)
    mould(p, [(0.018, y0 + .004), (0.018, y1 - .004)], [(-.030, -0.066), (-.030, -0.052), (-.012, -0.040), (.012, -0.040), (.030, -0.052), (.030, -0.066)], PAINT, **W)
    for y in (.16, .55, .94, 1.33, 1.72): peg(p, .018, y, -0.040, r=0.012)
    threshold(p, w, c='#a99a80', out=0.11, ext=0.09)


def opn_door_stable(p):
    """low stable door: rough boards, ledged and braced on the outside, under a round log lintel"""
    w, h = 1.20, 1.70
    t = 0.09
    for s in (-1, 1):
        x0, x1 = sorted((s * (w / 2 - t), s * (w / 2 + .03)))
        hewn(p, [(x0, -0.02), (x1, -0.02), (x1, h - .03), (x0, h - .03)], -0.17, -0.018, jit=0.012, bevel=0.022)
    # log lintel, ends sawn
    path = [(-w / 2 - .21, h + .006, -0.055), (-w * .36, h - .002, -0.052), (-w * .05, h - .012, -0.046), (w * .22, h + .008, -0.052), (w / 2 + .02, h - .006, -0.056), (w / 2 + .22, h + .002, -0.054)]
    p.tube(path[:1] + path[2:4] + path[-1:], [0.098, 0.090, 0.098, 0.076], PAINT, seg=7, caps=True, **W)
    a = w / 2 - t
    y1 = h - .075
    planks(p, -a - .02, a + .02, 0.03, y1, -0.068, t=0.04, pw=0.20, shade=.11, rough=0.007, gap=0.014)
    for y in (0.20, y1 - .26):
        hewn(p, [(-a + .03, y), (a - .035, y + .008), (a - .04, y + .115), (-a + .028, y + .11)], -0.068, -0.040, jit=0.005, bevel=0.008)
        for i in (0, 2): peg(p, -a + .12 + i * (2 * a - .24) / 2, y + .056, -0.038, r=0.017, seg=4)
        strap(p, a - .008, -a * .15, y + .056, -0.038, hw=0.026, nails=0)
    hewn(p, [(-a + .04, 0.32), (-a + .17, 0.318), (a - .04, y1 - .27), (a - .17, y1 - .265)], -0.068, -0.046, jit=0.004, bevel=0.006)
    # wooden sliding bar in two keepers
    y = h * .50
    p.board(-.20, y, -0.028, 0.56, 0.07, 0.034, PAINT, bevel=0.010, **W)
    for x in (-.40, -.06):
        bx(p, x, y - .016, -0.016, 0.035, 0.102, 0.026, IRON, bevel=0.004, skip='z', **FE)
    peg(p, -.23, y + .035, -0.011, r=0.02, h=0.05, **W)
    block(p, -w / 2 - .02, -0.06, w / 2 + .02, 0.038, -0.15, 0.07, '#93887a', jit=0.012, bevel=0.022)


def opn_door_stone_arch(p):
    w, h = 1.20, 2.30
    a = w / 2
    ow = 1.00; oa = ow / 2                 # clear door width inside the stone
    hs = 1.68; rise = 0.50
    inner = arch_points(ow, hs, rise, 18)
    outer = arch_points(ow + 0.44, hs, rise + 0.22, 18)
    n = 9
    for i in range(n):
        o = inner[i * 2:i * 2 + 3] + outer[i * 2:i * 2 + 3][::-1]
        if i == n // 2: continue
        poly(p, o, -0.10, 0.050, hexc('#cbb087' if i % 2 == 0 else '#b69971'), bevel=0.012, **ASH)
    ht = hs + rise
    poly(p, [(-.085, ht - .012), (.085, ht - .012), (.12, ht + .27), (-.12, ht + .27)], -0.10, 0.082, '#ceb48b', bevel=0.018, **ASH)
    cy = ht + .13
    for i in range(6):
        an = i * math.pi / 3 + math.pi / 2
        c0, s0 = math.cos(an), math.sin(an)
        poly(p, [(c0 * .014, cy + s0 * .014), (c0 * .048 - s0 * .026, cy + s0 * .048 + c0 * .026), (c0 * .078, cy + s0 * .078),
                 (c0 * .048 + s0 * .026, cy + s0 * .048 - c0 * .026)], 0.078, 0.096, '#e2d0aa', bevel=0.006, **CARVE)
    peg(p, 0, cy, 0.082, r=0.022, c='#cdb58c', h=0.026, seg=8, **CARVE)
    mould(p, outer, [(-.004, 0.0), (-.004, 0.066), (.020, 0.090), (.070, 0.050), (.070, 0.0)], '#bda178', smooth=40, **CARVE)
    for s in (-1, 1):                       # jambs, imposts, plinths
        y = 0.20; j = 0
        while y < hs - .10:
            bh = min(0.34, hs - .09 - y)
            x0, x1 = sorted((s * oa, s * (oa + (.215 if j % 2 == 0 else .30))))
            block(p, x0, y + .004, x1, y + bh - .004, -0.10, 0.042, '#c2a87f')
            y += bh; j += 1
        x0, x1 = sorted((s * (oa - .004), s * (oa + .31)))
        block(p, x0, -0.03, x1, 0.20, -0.10, 0.072, '#a58d69', bevel=0.02)
        x0, x1 = sorted((s * (oa - .008), s * (oa + .27)))
        block(p, x0, hs - .09, x1, hs - .04, -0.10, 0.060, '#ccb38a', jit=.001)
        x0, x1 = sorted((s * (oa - .016), s * (oa + .30)))
        block(p, x0, hs - .04, x1, hs + .004, -0.10, 0.085, '#ccb38a', jit=.001, bevel=.014)
    # fill the hole corners behind the voussoirs
    spandrels(p, inner, a, h, -0.16, 0.006, '#b99e76', **ASH)
    for s in (-1, 1):
        x0, x1 = sorted((s * oa, s * a))
        block(p, x0, 0.0, x1, hs, -0.17, -0.10, '#b99e76', jit=0, bevel=0)
    # leaves: square headed plank door, a transom beam and a barred lunette
    planks(p, -oa, 0 - .002, 0.0, hs - .04, -0.115, t=0.036, pw=0.125, shade=.11, gap=0.006)
    planks(p, .002, oa, 0.0, hs - .04, -0.115, t=0.036, pw=0.125, shade=.11, gap=0.006)
    bx(p, 0.014, 0.015, -0.107, 0.052, hs - .055, 0.018, PAINT, bevel=0.006, skip='z', **W)
    hewn(p, [(-oa, hs - .055), (oa, hs - .055), (oa, hs + .055), (-oa, hs + .055)], -0.16, -0.066, jit=0.002, bevel=0.012)
    top = arch_points(ow - .004, hs, rise, 12)
    p.glass([(-oa + .002, hs)] + top[1:-1] + [(oa - .002, hs)], -0.135, w, h)
    mould(p, arch_points(ow - .10, hs + .02, rise - .06, 14), [(0, -0.14), (0, -0.108), (.008, -0.098), (.060, -0.098)], PAINT, smooth=40, **W)
    fn = arch_top_fn(oa - .02, hs, rise - .02)
    for x in (-.25, 0, .25): round_bar(p, (x, hs + .05, -0.085), (x, fn(x), -0.085), 0.012)
    round_bar(p, (-.40, hs + .22, -0.088), (.40, hs + .22, -0.088), 0.012)
    for x in (-.25, 0, .25): knot(p, x, hs + .22, -0.085, .024)
    for y in (.30, hs * .52, hs - .28):
        for s in (-1, 1):
            strap(p, s * (oa - .01), s * .085, y, -0.115, hw=0.022, nails=3)
    for y in (.16, hs * .52 - .22, hs * .52 + .22, hs - .14):
        for i in range(4): peg(p, -oa + .11 + i * (ow - .22) / 3, y, -0.115, r=0.016, h=0.013, seg=4)
    ring(p, -.12, 1.16, -0.114, 0.052, 0.062, r=0.009, plate=0.048)
    ring(p, .13, 1.16, -0.114, 0.036, 0.042, r=0.007, plate=0.038, n=10)
    threshold(p, ow, c='#b6a384', out=0.16, ext=0.20, top=0.05, t=0.12)


def rosette(p, x, y, z, r, c=PAINT):
    o = [(x + r * (1 if i % 2 == 0 else .55) * math.cos(i * math.pi / 8), y + r * (1 if i % 2 == 0 else .55) * math.sin(i * math.pi / 8)) for i in range(16)]
    top = (x, y, z + .016)
    p.tri_soup([[(o[i][0], o[i][1], z + .002), (o[(i + 1) % 16][0], o[(i + 1) % 16][1], z + .002), top] for i in range(16)], c, **W)


def batten(p, pts, z, t=0.022, d=0.012, closed=False, c=PAINT):
    mould(p, pts, [(-t / 2, z - .002), (-t / 2, z + d * .5), (0, z + d), (t / 2, z + d * .5), (t / 2, z - .002)], c, closed=closed, cap=False, **W)


def pyramid(p, x, y, z, hw, hh, d, c=PAINT):
    O = [(x, y - hh, z), (x + hw, y, z), (x, y + hh, z), (x - hw, y, z)]
    p.tri_soup([[O[i], O[(i + 1) % 4], (x, y, z + d)] for i in range(4)], c, **W)


def opn_door_room_carved(p):
    """single leaf with strapwork and rosettes under a multifoil arch, stepped crest above"""
    w, h = 1.00, 2.20
    a = w / 2; ow = 0.76; oa = ow / 2
    hs = 1.78
    # cusped arch of the frame
    cusp = []
    for side in (-1, 1):
        half = []
        ends = [(-oa, hs), (-oa * .80, hs + .13), (-oa * .46, hs + .215), (-oa * .16, hs + .25), (0, hs + .34)]
        for (x0, y0), (x1, y1) in zip(ends, ends[1:]):
            d = norm((x1 - x0, y1 - y0)); n = (-d[1], d[0]); L = math.dist((x0, y0), (x1, y1))
            for k in range(4):
                t = k / 4; b = math.sin(math.pi * t) * L * .22
                half.append((x0 + (x1 - x0) * t + n[0] * b, y0 + (y1 - y0) * t + n[1] * b))
        half.append((0, hs + .34))
        cusp += half if side < 0 else [(-x, y) for x, y in half[::-1]][1:]
    spandrels(p, cusp, a, h, -0.11, -0.036, PAINT, bevel=0.006, **W)
    for s in (-1, 1):
        x0, x1 = sorted((s * oa, s * a))
        bx(p, (x0 + x1) / 2, 0, -0.073, x1 - x0, hs, 0.074, PAINT, bevel=0.010, skip='zy', **W)
        rosette(p, s * .34, h - .15, -0.036, .078)
        rosette(p, s * .17, h - .065, -0.036, .040)
    mould(p, cusp, [(-.004, -0.09), (-.004, -0.026), (.012, -0.016), (.026, -0.030)], PAINT, smooth=50, cap=False, **W)
    for s in (-1, 1): batten(p, [(s * (oa + .045), 0.02), (s * (oa + .045), hs - .02)], -0.036, t=0.028, d=0.014)
    # outer frame and crest of stepped merlons
    mould(p, [(-a + .01, 0), (-a + .01, h - .01), (a - .01, h - .01), (a - .01, 0)],
          [(0, -0.04), (0, 0.010), (.012, 0.024), (.030, 0.020), (.036, 0.030), (.062, 0.030), (.070, 0.0)], PAINT, cap=False, **W)
    bx(p, 0, h + .052, 0.018, w + .14, 0.040, 0.036, PAINT, bevel=0.008, skip='z', **W)
    # crest: one sawn board, stepped gables rising toward a taller middle one, pierced by nothing
    n = 7; half = (w + .12) / 2; step = 2 * half / n
    o = [(-half, h + .090)]
    for i in range(n):
        x0 = -half + step * i; k = 1.0 + .22 * (3 - abs(i - 3)) / 3 + (.25 if i == 3 else 0) + p.rng.uniform(-.04, .04)
        for u, v in ((.04, .030), (.20, .030), (.20, .068), (.36, .068), (.50, .108), (.64, .068), (.80, .068), (.80, .030), (.96, .030)):
            o.append((x0 + step * u, h + .090 + v * k))
    o += [(half, h + .090)]
    poly(p, o, 0.0, 0.030, PAINT, bevel=0.006, **W)
    for i in range(n):
        peg(p, -half + step * (i + .5), h + .118, 0.030, r=0.017, h=0.012, seg=6, **W)
    # the leaf: square headed, strapwork of battens
    z = -0.088
    top = hs + .36
    bx(p, 0, 0.035, z - .018, ow + .02, top - .035, 0.032, PAINT, bevel=0.004, skip='zxXY', **W)
    z = -0.090
    zf = -0.090
    x0, x1 = -oa + .055, oa - .055
    batten(p, rect_path(x0, .12, x1, hs - .06), zf, t=0.044, d=0.030, closed=True)
    rows = [.12, .50, .90, 1.30, hs - .06]
    for y in rows[1:-1]: batten(p, [(x0, y), (x1, y)], zf, t=0.032, d=0.026)
    for y0, y1 in zip(rows, rows[1:]):
        cy = (y0 + y1) / 2; hx = (x1 - x0) / 2; hy = (y1 - y0) / 2
        batten(p, [(-hx, cy), (0, cy + hy), (hx, cy), (0, cy - hy)], zf - .001, t=0.026, d=0.022, closed=True)
        for sx in (-1, 1):
            for sy in (-1, 1):
                pyramid(p, sx * hx * .66, cy + sy * hy * .66, zf, .052, .058, .022)
        batten(p, rect_path(-.074, cy - .074, .074, cy + .074), zf + .001, t=0.018, d=0.022, closed=True)
        rosette(p, 0, cy, zf + .012, .060)
    for s in (-1, 1):
        for y in (rows[1], rows[2], rows[3]): peg(p, s * x1, y, zf + .024, r=.020, h=.018, seg=6, **W)
    ring(p, oa - .075, 1.10, zf + .014, 0.030, 0.036, r=0.006, plate=0.034, c=BRASS, n=10)
    p.board(0, -0.03, -0.045, w - .02, 0.068, 0.17, PAINT, wobble=0.002, bevel=0.012, **W)     # high timber threshold


def opn_door_glazed_arch(p):
    """great glazed arch: carved stone hood, painted timber screen with fan light, sidelights and double doors"""
    w, h = 2.40, 4.00
    a = w / 2; hs = h - a
    def semi(r, n=28, y=hs): return [(-r * math.cos(math.pi * i / n), y + r * math.sin(math.pi * i / n)) for i in range(n + 1)]
    S = '#cfae8c'
    # stone: archivolt, jambs, rectangular hood mould
    inner = semi(a, 26); outer = semi(a + .24, 26)
    for i in range(13):
        k0, k1 = i * 2, i * 2 + 2
        poly(p, inner[k0:k1 + 1] + outer[k0:k1 + 1][::-1], -0.06, 0.038, hexc('#d0b08e' if i % 2 == 0 else '#c4a07e'), bevel=0.010, **ASH)
    mould(p, [(-a, 0.14)] + semi(a, 24) + [(a, 0.14)], [(-.006, -0.12), (-.006, 0.020), (.020, 0.050), (.048, 0.042), (.074, 0.062), (.092, 0.036)],
          '#d6b896', smooth=40, cap=False, **CARVE)
    for s in (-1, 1):
        y = 0.14; j = 0
        while y < hs - .10:
            bh = min(0.44, hs - .10 - y)
            x0, x1 = sorted((s * (a + .09), s * (a + (.24 if j % 2 == 0 else .34))))
            block(p, x0, y + .004, x1, y + bh - .004, -0.04, 0.036, S)
            y += bh; j += 1
        x0, x1 = sorted((s * (a + .01), s * (a + .36)))
        block(p, x0, -0.03, x1, 0.14, -0.12, 0.085, '#b89a7c', bevel=.02)
        x0, x1 = sorted((s * (a + .006), s * (a + .34)))
        block(p, x0, hs - .10, x1, hs, -0.06, 0.080, '#d9bd9c', jit=.001, bevel=.016)
    top = h + .34
    mould(p, [(-a - .28, hs), (-a - .28, top), (a + .28, top), (a + .28, hs)], [(-.035, 0.0), (-.035, 0.040), (-.012, 0.068), (.020, 0.062), (.040, 0.030), (.040, 0.0)], '#d3b492', **CARVE)
    for s in (-1, 1):
        cx, cy = s * (a - .02), h + .03
        poly(p, disc(cx, cy, .15, 10), -0.02, 0.040, S, bevel=0.014, **ASH)
        for i in range(8):
            an = i * math.pi / 4
            p.extrude(disc(cx + .075 * math.cos(an), cy + .075 * math.sin(an), .034, 4, an), 0.020, '#d9bd9c', z=0.046, bevel=0.0, back=False, **CARVE)
        peg(p, cx, cy, 0.040, r=0.036, c='#d9bd9c', h=0.03, seg=8, **CARVE)
    spandrels(p, semi(a - .004, 20), a, h, -0.17, 0.004, S, **ASH)
    poly(p, [(-.10, h - .06), (.10, h - .06), (.14, top - .04), (-.14, top - .04)], -0.02, 0.085, '#d9bd9c', bevel=0.02, **CARVE)
    # ---- timber screen
    F = -0.082
    t = 0.085
    mould(p, [(-a + t, 0.03)] + semi(a - t, 22) + [(a - t, 0.03)], [(0, -0.165), (0, F - .016), (.016, F), (t, F)], PAINT, cap=False, smooth=40, **W)
    p.glass(semi(a - t + .01, 22), -0.128, w, h)
    p.glass([(-a + t - .01, 0.03), (a - t + .01, hs)], -0.128, w, h)
    bp = lambda bw, fz: [(-bw / 2, -0.128), (-bw / 2, fz - .010), (bw / 2, fz), (bw / 2, -0.128)]
    R = a - t
    for k in (-3, -2, -1, 0, 1, 2, 3):                               # vertical and level bars of the fan light
        x = k * .29
        mould(p, [(x, hs + .05), (x, hs + math.sqrt(R * R - x * x) + .005)], bp(.034 if k % 2 else .046, -0.096), PAINT, cap=False, **W)
    for y in (hs + .40, hs + .76):
        half = math.sqrt(R * R - (y - hs) ** 2) + .005
        mould(p, [(-half, y), (half, y)], bp(.034, -0.099), PAINT, cap=False, **W)
    # transoms
    def rail(y, ht, c=PAINT):
        mould(p, [(-R, y), (R, y)], [(-ht / 2, -0.165), (-ht / 2, -0.078), (-ht / 4, -0.062), (ht / 4, -0.062), (ht / 2, -0.078), (ht / 2, -0.165)], c, cap=False, **W)
    rail(hs, 0.13); rail(2.26, 0.10)
    for x in (-.87, -.62, -.31, 0, .31, .62, .87):
        mould(p, [(x, 2.31), (x, hs - .065)], bp(.038, -0.096), PAINT, cap=False, **W)
    mx = 0.62
    for s in (-1, 1):
        bx(p, s * mx, 0.03, -0.11, 0.095, 2.18, 0.09, PAINT, bevel=0.012, skip='zyY', **W)
        # fixed sidelight: two panes wide above a panelled dado
        cx = s * (mx + .047 + (R - mx - .047) / 2)
        sw = R - mx - .047
        bx(p, cx, 0.03, -0.12, sw, 0.80, 0.036, PAINT, bevel=0.004, skip='zyxX', **W)
        with p.at((cx, 0, 0)): panel(p, -sw / 2 + .08, .13, sw / 2 - .08, .73, -0.100, depth=0.026)
        bx(p, cx, 0.83, -0.11, sw, 0.075, 0.060, PAINT, bevel=0.012, skip='zxX', **W)
        mould(p, [(cx, 0.90), (cx, 2.21)], bp(.032, -0.098), PAINT, cap=False, **W)
        for y in (1.34, 1.78): mould(p, [(cx - sw / 2, y), (cx + sw / 2, y)], bp(.030, -0.101), PAINT, cap=False, **W)
    lw = mx - .047
    for s in (-1, 1):
        cx = s * lw / 2
        with p.at((cx, 0, 0)):
            mould(p, rect_path(-lw / 2 + .085, 0.90, lw / 2 - .085, 2.125), [(0, -0.125), (0, -0.098), (.012, -0.086), (.083, -0.086)], PAINT, closed=True, **W)
            bx(p, 0, 0.035, -0.11, lw - .005, 0.79, 0.044, PAINT, bevel=0.006, skip='zy', **W)
            panel(p, -lw / 2 + .10, .16, lw / 2 - .10, .72, -0.086, depth=0.028)
            for y in (1.32, 1.72): mould(p, [(-lw / 2 + .08, y), (lw / 2 - .08, y)], bp(.030, -0.096), PAINT, cap=False, **W)
        for y in (.30, 1.15, 1.95):
            bx(p, s * (lw - .008), y, -0.082, 0.022, 0.11, 0.012, IRON, bevel=0.003, skip='z', **FE)
        p.tube([(s * .045, 1.02, -0.086), (s * .05, 1.04, -0.046), (s * .05, 1.16, -0.046), (s * .045, 1.18, -0.086)], 0.012, BRASS, seg=5, **FE)
    bx(p, 0.012, 0.035, -0.080, 0.040, 2.17, 0.020, PAINT, bevel=0.008, skip='z', **W)
    threshold(p, w - .04, c='#b09478', out=0.14, ext=0.02, top=0.045, t=0.11)


def fused(p, chains, voxel, tris, c, **kw):
    """organic body: chains of [(point, radius), ...] filled with balls, voxel remeshed into one skin and decimated"""
    import bpy, bmesh
    from mathutils import Matrix
    bm = bmesh.new()
    for chain in chains:
        for (a, ra), (b, rb) in zip(chain, chain[1:]):
            a, b = np.array(a, float), np.array(b, float)
            n = max(1, int(math.ceil(np.linalg.norm(b - a) / (min(ra, rb) * .45))))
            for i in range(n + 1):
                t = i / n
                bmesh.ops.create_icosphere(bm, subdivisions=1, radius=(ra + (rb - ra) * t) * 1.08, matrix=Matrix.Translation(tuple(a + (b - a) * t)))
    me = bpy.data.meshes.new('fused'); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new('fused', me); bpy.context.scene.collection.objects.link(ob)
    def modded(kind, **props):
        m = ob.modifiers.new(kind, kind)
        for k, v in props.items(): setattr(m, k, v)
    modded('REMESH', mode='VOXEL', voxel_size=voxel)
    modded('SMOOTH', iterations=4, factor=.6)
    def evaluated():
        return bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    full = evaluated(); full.calc_loop_triangles(); count = len(full.loop_triangles); bpy.data.meshes.remove(full)
    modded('DECIMATE', ratio=min(1.0, tris / count))
    out = evaluated(); out.calc_loop_triangles()
    P = [tuple(v.co) for v in out.vertices]
    T = [tuple(t.vertices) for t in out.loop_triangles]
    acc = np.zeros((len(P), 3))
    for t in T:
        q = [np.array(P[k]) for k in t]; acc[list(t)] += np.cross(q[1] - q[0], q[2] - q[0])
    p.add(P, [norm(n) for n in acc], [(q[0] + q[2], q[1]) for q in P], T, c, **kw)
    bpy.data.objects.remove(ob); bpy.data.meshes.remove(out); bpy.data.meshes.remove(me)


def opn_door_knocker_hand(p):
    """a slender hand holding a ball, hanging from a lace cuff on a hinge; cast brass on an iron rosette"""
    C = '#a98746'
    def rosette_iron(cy, r, n, z):
        o = [(r * (1 if i % 2 == 0 else .8) * math.cos(2 * math.pi * i / n + math.pi / 2), cy + r * (1 if i % 2 == 0 else .8) * math.sin(2 * math.pi * i / n + math.pi / 2)) for i in range(n)]
        p.extrude(o, z, IRON, z=z / 2, bevel=0.0, back=False, **FE)
    rosette_iron(0.148, .033, 16, .008)
    for s in (-1, 1):                                     # hinge knuckles and pin
        p.tube([(s * .017, .150, .006), (s * .017, .150, .030)], 0.0048, C, seg=5, **FE)
        peg(p, s * .017, .150, .034, r=.0065, c=C, h=.004, seg=4)
    p.tube([(-.020, .150, .030), (.020, .150, .030)], 0.0042, C, seg=6, **FE)
    p.tube([(0, .150, .030), (0, .134, .033)], 0.0062, C, seg=6, caps=False, **FE)
    # frilled lace cuff
    for y, r0, r1, z in ((.137, .010, .018, .033), (.126, .012, .022, .034)):
        n = 10
        ring_a = [(r0 * math.cos(2 * math.pi * i / n), y, z + r0 * .7 * math.sin(2 * math.pi * i / n)) for i in range(n)]
        ring_b = [(r1 * (1 if i % 2 else .82) * math.cos(2 * math.pi * i / n), y - .010 - (.003 if i % 2 else 0), z + r1 * .7 * (1 if i % 2 else .82) * math.sin(2 * math.pi * i / n)) for i in range(n)]
        p.tri_soup([[ring_a[i], ring_a[(i + 1) % n], ring_b[(i + 1) % n], ring_b[i]] for i in range(n)], C, **FE)
    # hand: wrist, broad flat palm, four fingers curling over the ball, thumb round its side
    chains = [[((0, .122, .033), .0082), ((0, .106, .034), .0080)]]
    for x0, x1, ytip, L in ((-.0150, -.0172, .040, .0046), (-.0050, -.0058, .030, .0050), (.0052, .0060, .032, .0050), (.0152, .0176, .046, .0042)):
        chains.append([((x0 * .35, .106, .034), .0070), ((x0 * .9, .086, .037), .0072), ((x0, .072, .041), .0056), ((x1, .054, .0510), L), ((x1, ytip + .006, .0495), L * .9), ((x1 * .85, ytip - .004, .0415), L * .75)])
    chains.append([((.006, .100, .033), .0068), ((.0215, .084, .034), .0062), ((.0265, .064, .036), .0054), ((.0215, .046, .040), .0046)])
    fused(p, chains, voxel=0.0016, tris=250, c=C, **FE)
    p.ellipsoid((0.0, .046, .030), (.0170, .0170, .0160), '#8d6d35', seg=6, rings=5, **FE)
    rosette_iron(.020, .019, 10, .006)                    # striker stud
    peg(p, 0, .020, .006, r=0.010, c=IRON, h=0.012, seg=6)


def recessed(fn):
    """what sits inside the wall hole is under the lintel: no snow or rain there (sills, hoods and steps in front still get it)"""
    def build(p):
        fn(p)
        for v in p.V:
            if v[5] == LAYER['rock']: v[2] = (v[2][0] * .8, v[2][1] * .8)         # field stones: only the broad forms of the cliff scan, shrunk it mottles
            elif v[5] == LAYER['lime']: v[2] = (v[2][0] * 2.0, v[2][1] * 2.0)     # plaster scan shrunk to the grain of sawn stone
        # whole faces only: a face running from inside the hole to the outside would get a jagged snow edge
        out = set()
        for t in p.T:
            if max(p.V[k][0][2] for k in t) > -0.004: out.update(t)
        for k, v in enumerate(p.V):
            if k not in out and v[0][2] < -0.004: v[6] |= SHELTERED
    return build


PARTS = {f.__name__: recessed(f) for f in (
    opn_window_sash_2x4, opn_window_casement, opn_window_tall_casement, opn_window_village_small, opn_window_wide,
    opn_window_stone_arch, opn_window_stone_lintel, opn_window_lobed, opn_window_round_head, opn_window_top_arched,
    opn_window_top_square, opn_window_vent_round, opn_window_slit,
    opn_shutter_plank_pair, opn_shutter_closed, opn_shutter_panel_pair, opn_shutter_louvre_pair, opn_lattice_kafes,
    opn_grille_iron, opn_grille_timber, opn_lattice_full,
    opn_door_double_panel, opn_door_plank_single, opn_door_plank_double, opn_door_stone_arch, opn_door_room_carved,
    opn_door_glazed_arch, opn_door_stable, opn_door_knocker_hand)}
