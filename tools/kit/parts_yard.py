"""courtyard objects: gates, fences, yard furniture, outbuildings, household props. pivot floor (bottom centre)
unless parts.json says otherwise."""
import json, math, os, random
import numpy as np
from kitlib import Part, hexc, arch_points, norm, EMIT, WATER, SHELTERED
from parts_openings import PAINT, IRON, DARK, STONE, W

TAU = math.tau
WOODC = '#8a6440'; WOOD_D = '#6a4a30'; WOOD_GREY = '#8d7b64'
TIMBER = dict(layer='wood')

def mul(c, k):
    c = hexc(c) if isinstance(c, str) else c
    return tuple(max(0, min(1, v * k)) for v in c)

# ====================================================================== helpers (candidates for kitlib)
def beam(p, a, b, w, t, c, shade=0.08, bevel=0.008, skip='', **kw):
    """timber from a to b, w wide (horizontal), t thick; grain along the member"""
    a, b = np.array(a, float), np.array(b, float); d = b - a; L = float(np.linalg.norm(d)); x = d / L
    up = np.array((0, 1, 0.0)) if abs(x[1]) < 0.92 else np.array((1.0, 0, 0))
    y = norm(up - x * np.dot(up, x)); z = np.cross(x, y)
    m = np.eye(4); m[:3, 0] = x; m[:3, 1] = y; m[:3, 2] = z; m[:3, 3] = a
    if min(w, t) < 0.085: bevel = 0          # a chamfer this small costs 32 triangles and is never seen
    p.push(m); p.box(L / 2, -t / 2, 0, L, t, w, mul(c, 1 + p.rng.uniform(-shade, shade)), bevel=bevel, skip=skip, **kw); p.pop()

def rock(p, ctr, size, c, jit=0.18, bevel=None, ry=0.0, shade=0.1, **kw):
    """irregular watertight stone: a chamfered box whose corners are pushed around. ctr = centre."""
    tmp = Part('tmp', seed=p.rng.random())
    w, h, d = size
    tmp.box(0, -h / 2, 0, w, h, d, c, bevel=bevel if bevel is not None else min(size) * 0.28)
    seed = p.rng.random(); off = {}
    P, N = [], []
    for v in tmp.V:
        q = v[0]
        key = tuple(1 if t > 0 else -1 for t in q)          # one offset per corner keeps faces welded
        if key not in off:
            r = random.Random(f'{seed}{key}')
            off[key] = np.array([r.uniform(-1, 1) * w, r.uniform(-1, 1) * h, r.uniform(-1, 1) * d]) * jit * 0.5
        P.append(q + off[key]); N.append(v[1])
    T = tmp.T
    col = mul(c, 1 + p.rng.uniform(-shade, shade))
    uv = [v[2] for v in tmp.V]
    with p.at(ctr, ry=ry): p.add(P, N, uv, T, col, **kw)

def surface(p, fn, nu, nv, c, closed=False, flip=False, two=0.0, uvs=None, **kw):
    """smooth grid: fn(u, v) -> xyz with u, v in 0..1. normal = du x dv (flip reverses).
    closed: u wraps. two: thickness of a second, reversed skin (cloth seen from both sides). c: colour or colfn(u, v)."""
    cols = nu if closed else nu + 1
    G = np.array([[fn(i / nu, j / nv) for i in range(cols)] for j in range(nv + 1)], float)
    Nn = np.zeros_like(G)
    for j in range(nv):
        for i in range(nu):
            i2 = (i + 1) % cols
            a, b, d, e = G[j, i], G[j, i2], G[j + 1, i], G[j + 1, i2]
            n = np.cross(e - a, d - b)
            for jj, ii in ((j, i), (j, i2), (j + 1, i), (j + 1, i2)): Nn[jj, ii] += n
    sg = -1.0 if flip else 1.0
    P, N, UV, C = [], [], [], []
    ul = [0.0]
    mid = nv // 2
    for i in range(1, nu + 1): ul.append(ul[-1] + float(np.linalg.norm(G[mid, i % cols] - G[mid, (i - 1) % cols])))
    vl = [0.0]
    for j in range(1, nv + 1): vl.append(vl[-1] + float(np.linalg.norm(G[j, 0] - G[j - 1, 0])))
    for j in range(nv + 1):
        for i in range(nu + 1):
            ii = i % cols
            P.append(G[j, ii]); N.append(norm(Nn[j, ii]) * sg)
            UV.append(uvs(i / nu, j / nv) if uvs else (ul[i], vl[j]))
            col = c(i / nu, j / nv) if callable(c) else c
            C.append(hexc(col) if isinstance(col, str) else col)
    T = []; m = nu + 1
    for j in range(nv):
        for i in range(nu):
            a = j * m + i; b = a + 1; d = a + m; e = d + 1
            for t in ((a, b, e), (a, e, d)):
                if np.linalg.norm(np.cross(P[t[1]] - P[t[0]], P[t[2]] - P[t[0]])) < 1e-9: continue
                T.append(t if not flip else (t[0], t[2], t[1]))
    p.add(P, N, UV, T, C, **kw)
    if two:
        P2 = [q - n * two for q, n in zip(P, N)]
        p.add(P2, [-n for n in N], UV, [(a, d, b) for a, b, d in T], C, **kw)

def revolve(p, prof, c, seg=14, wob=0.0, rib=0, ribd=0.0, sx=1.0, sz=1.0, **kw):
    """smooth round body from [(r, y)] bottom to top, with seeded lumps and optional ribs"""
    n = len(prof) - 1; ph = p.rng.uniform(0, 9)
    def fn(u, v):
        j = int(round(v * n)); r, y = prof[j]
        a = u * TAU
        k = 1 + wob * (math.sin(3 * a + ph + y * 11) * .6 + math.sin(5 * a - ph + y * 23) * .4)
        if rib: k *= 1 - ribd * (1 - abs(math.cos(rib * a / 2))) ** 2
        return (math.sin(a) * r * k * sx, y, math.cos(a) * r * k * sz)
    half = math.pi * max(r for r, _ in prof)
    vl = [0.0]
    for (r0, y0), (r1, y1) in zip(prof, prof[1:]): vl.append(vl[-1] + math.hypot(r1 - r0, y1 - y0))
    surface(p, fn, seg, n, (lambda u, v: c(u, v)) if callable(c) else c, closed=True,
            uvs=lambda u, v: (vl[int(round(v * n))], abs(2 * u - 1) * half), **kw)

def ring(p, c, r, y, col, t=0.008, n=12, seg=4, **kw):
    cx, cz = c
    p.tube([(cx + r * math.sin(i * TAU / n), y, cz + r * math.cos(i * TAU / n)) for i in range(n)], t, col, seg=seg, closed=True, **kw)

def disc(p, ctr, r, col, seg=14, **kw):
    x, y, z = ctr
    P = [(x, y, z)] + [(x + r * math.sin(i * TAU / seg), y, z + r * math.cos(i * TAU / seg)) for i in range(seg)]
    p.add(P, [(0, 1, 0)] * len(P), [(q[0], q[2]) for q in P], [(0, 1 + i, 1 + (i + 1) % seg) for i in range(seg)], col, **kw)

def wedge(p, r0, r1, a0, a1, y0, y1, c, bev=0.015, jit=0.0, cx=0.0, cz=0.0, **kw):
    """curved block of a stone ring (angles in degrees, 0 = +z), chamfered on top, flat shaded"""
    r = p.rng; k = max(1, int((a1 - a0) / 18))
    j = lambda s: r.uniform(-s, s)
    dr0, dr1, dy = j(jit), j(jit), j(jit * .6)
    def pt(rr, a, y):
        a = math.radians(a); return (cx + rr * math.sin(a), y, cz + rr * math.cos(a))
    ri, ro, yt = r0 + dr0 * .5, r1 + dr1, y1 + dy
    faces = []
    angs = [a0 + (a1 - a0) * i / k for i in range(k + 1)]
    bd = math.degrees(bev / ((ri + ro) / 2))
    top = [a0 + bd] + angs[1:-1] + [a1 - bd]
    for i in range(k):
        a, b = angs[i], angs[i + 1]; ta, tb = top[i], top[i + 1]
        faces.append([pt(ro, a, y0), pt(ro, b, y0), pt(ro, b, yt - bev), pt(ro, a, yt - bev)])
        faces.append([pt(ro, a, yt - bev), pt(ro, b, yt - bev), pt(ro - bev, tb, yt), pt(ro - bev, ta, yt)])
        faces.append([pt(ro - bev, ta, yt), pt(ro - bev, tb, yt), pt(ri + bev, tb, yt), pt(ri + bev, ta, yt)])
        faces.append([pt(ri + bev, ta, yt), pt(ri + bev, tb, yt), pt(ri, b, yt - bev), pt(ri, a, yt - bev)])
        faces.append([pt(ri, a, yt - bev), pt(ri, b, yt - bev), pt(ri, b, y0), pt(ri, a, y0)])
    for a, ta, rev in ((angs[0], top[0], False), (angs[-1], top[-1], True)):
        f = [pt(ri, a, y0), pt(ro, a, y0), pt(ro, a, yt - bev), pt(ro - bev, ta, yt), pt(ri + bev, ta, yt), pt(ri, a, yt - bev)]
        faces.append(f[::-1] if rev else f)
    p.tri_soup(faces, mul(c, 1 + r.uniform(-.09, .09)), **kw)

def clip_courses(p, x0, x1, y0, y1, hh, bw, floor, c, depth, z=0.0, bevel=0.014, gap=0.009, shade=0.1, **kw):
    """ashlar courses filling x0..x1, y0..y1 above the curve floor(x) (arch heads). Blocks are through stones."""
    r = p.rng; y = y0; row = 0
    while y < y1 - 0.02:
        h = min(hh * r.uniform(.88, 1.12), y1 - y)
        if y1 - (y + h) < hh * .45: h = y1 - y
        x = x0; first = True
        while x < x1 - 0.02:
            w = bw * r.uniform(.7, 1.3)
            if first and row % 2: w *= .55
            first = False
            if x1 - (x + w) < bw * .45: w = x1 - x
            xa, xb = x + gap / 2, min(x + w, x1) - gap / 2
            ya, yb = y + gap / 2, y + h - gap / 2
            seg = []
            def flush():
                if len(seg) >= 2 and seg[-1][0] - seg[0][0] > 0.03:
                    bot = [seg[0]]
                    for q in seg[1:-1]:
                        if abs(q[1] - bot[-1][1]) > 0.004: bot.append(q)
                    bot.append(seg[-1])
                    poly = bot + [(seg[-1][0], yb), (seg[0][0], yb)]
                    p.extrude(poly, depth + r.uniform(-.008, .008), mul(r.choice(c), 1 + r.uniform(-shade, shade)), z=z, bevel=bevel, **kw)
                seg.clear()
            for i in range(9):
                xx = xa + (xb - xa) * i / 8
                f = max(ya, floor(xx) + gap) if floor else ya
                if f < yb - 0.035: seg.append((xx, f))
                else: flush()
            flush()
            x += w
        y += h; row += 1

def tile_roof(p, width, length, c=('#a85f43', '#9a543c', '#b06c4c', '#8f4c36', '#a8684a'), pitch_x=0.19, course=0.26):
    """alaturka tiles in the local xz plane: eave at z = 0, rising toward -z (fired clay texture)"""
    r = p.rng; nx = max(1, int(round(width / pitch_x))); pw = width / nx; nz = max(1, int(math.ceil(length / course)))
    p.box(0, -0.035, -length / 2, width, 0.028, length, '#6e3d2c', bevel=0, skip='y', layer='tile')
    for i in range(nx):
        x = -width / 2 + pw * (i + .5)
        for k in range(nz):
            z0 = -k * course + r.uniform(-.012, .012); z1 = max(-length, z0 - course * 1.14)
            if z0 - z1 < .04: continue
            col = mul(r.choice(c), 1 + r.uniform(-.07, .07))
            P, N, UV = [], [], []
            for z, rr, yy in ((z0, pw * .44, 0.026), (z1, pw * .34, 0.0)):
                for j in range(4):
                    a = math.pi * j / 3
                    P.append((x - math.cos(a) * rr, yy - .012 + math.sin(a) * rr * .85, z))
                    N.append(norm((-math.cos(a) * .85, math.sin(a), 0))); UV.append((-z, a * rr))
            T = []
            for j in range(3): T += [(j, j + 1, 5 + j), (j, 5 + j, 4 + j)]
            p.add(P, N, UV, T, col, layer='tile')
            p.add(P[:4], [(0, 0, 1)] * 4, UV[:4], [(0, j + 1, j) for j in range(1, 3)], mul(col, .7), layer='tile')

def shingle_slope(p, e0, e1, r0, r1, courses, c, sw=0.2, thick=0.022, layer='shingle'):
    """roof slope from eave edge e0->e1 up to ridge edge r0->r1 (seen from outside: e0 left). Rows of split
    boards, each lifted at its lower end so the courses cast shadow and the eave is ragged."""
    r = p.rng
    e0, e1, r0, r1 = (np.array(v, float) for v in (e0, e1, r0, r1))
    nrm = norm(np.cross(e1 - e0, r0 - e0))
    if nrm[1] < 0: nrm = -nrm
    for k in range(courses):
        ta, tb = k / courses, min(1.0, (k + 1.3) / courses)
        la, ra = e0 + (r0 - e0) * ta, e1 + (r1 - e1) * ta
        lb, rb = e0 + (r0 - e0) * tb, e1 + (r1 - e1) * tb
        width = float(np.linalg.norm(ra - la))
        if width < .03: continue
        n = max(1, int(round(width / sw)))
        cuts = [0.0] + [(i + r.uniform(-.25, .25)) / n for i in range(1, n)] + [1.0]
        for i in range(n):
            u0, u1 = cuts[i], cuts[i + 1]
            drop = r.uniform(-.025, .02) / max(.2, float(np.linalg.norm(lb - la)))
            a = la + (ra - la) * u0 + (lb - la) * drop + nrm * thick
            b = la + (ra - la) * u1 + (lb - la) * drop + nrm * thick
            d = lb + (rb - lb) * u1 + nrm * .002
            e = lb + (rb - lb) * u0 + nrm * .002
            col = mul(r.choice(c), 1 + r.uniform(-.08, .08))
            s = float(np.linalg.norm(b - a)); L = float(np.linalg.norm(d - b)); uo = r.uniform(0, 3)
            nn = norm(np.cross(b - a, e - a))
            if nn[1] < 0: nn = -nn
            q = [a, b, d, e]
            T = [(0, 1, 2), (0, 2, 3)] if np.dot(np.cross(b - a, d - a), nn) > 0 else [(0, 2, 1), (0, 3, 2)]
            p.add(q, [nn] * 4, [(uo, 0), (uo + s, 0), (uo + s, L), (uo, L)], T, col, layer=layer)
            # butt end of the board
            lo = [a - nrm * thick, b - nrm * thick, b, a]; fn = norm(la - lb)
            T = [(0, 1, 2), (0, 2, 3)] if np.dot(np.cross(lo[1] - lo[0], lo[2] - lo[0]), fn) > 0 else [(0, 2, 1), (0, 3, 2)]
            p.add(lo, [fn] * 4, [(0, 0), (s, 0), (s, thick), (0, thick)], T, mul(col, .7), layer=layer)

def poly(p, pts, c, face=None, **kw):
    """flat polygon, turned so that it looks toward `face`"""
    pts = [np.array(v, float) for v in pts]
    if face is not None:
        n = np.zeros(3)
        for i in range(len(pts)): n += np.cross(pts[i], pts[(i + 1) % len(pts)])
        if np.dot(n, face) < 0: pts = pts[::-1]
    p.tri_soup([pts], c, **kw)

def log(p, a, b, r, c, seg=7, end='#b08a5c', **kw):
    """round wood with pale sawn ends"""
    a, b = np.array(a, float), np.array(b, float); d = norm(b - a)
    p.tube([a, b], r, c, seg=seg, caps=False, **kw)
    up = np.array((0, 1.0, 0)) if abs(d[1]) < .9 else np.array((1.0, 0, 0))
    s = norm(np.cross(up, d)); q = np.cross(d, s)
    for o, sg in ((a, -1), (b, 1)):
        ringp = [o + (s * math.cos(TAU * i / seg) + q * math.sin(TAU * i / seg)) * r for i in range(seg)]
        poly(p, ringp, end, face=d * sg, layer='wood')

def flames(p, ctr, r, h, n=5):
    """curled tongues: a deep orange skin with shorter yellow ones inside, never straight cones"""
    rr = p.rng
    for i in range(n + n // 2):
        core = i >= n
        a = rr.uniform(0, TAU); d = rr.uniform(0, r * (.35 if core else 1))
        x, y, z = ctr[0] + d * math.cos(a), ctr[1], ctr[2] + d * math.sin(a)
        hh = h * rr.uniform(.35, .55) if core else h * rr.uniform(.45, 1.0)
        w = hh * (.13 if core else .10)
        ph, amp = rr.uniform(0, TAU), hh * rr.uniform(.07, .16)
        pts = [(x + amp * math.sin(ph + t * 4.5) * t, y + hh * t, z + amp * .6 * math.cos(ph + t * 4.5) * t) for t in (0, .3, .62, 1)]
        col = rr.choice(['#a85e04', '#b86c06']) if core else rr.choice(['#8c3400', '#9a3e00', '#702600'])
        p.tube(pts, [w * .7, w, w * .55, .001], col, seg=4, caps=False, flags=EMIT | SHELTERED, ao=False)

def embers(p, ctr, rx, rz, n, y):
    r = p.rng
    for i in range(n):
        a = r.uniform(0, TAU); d = math.sqrt(r.random())
        x, z = ctr[0] + rx * d * math.cos(a), ctr[1] + rz * d * math.sin(a)
        hot = r.random() < .6
        rock(p, (x, y + r.uniform(0, .012), z), (r.uniform(.03, .065), .025, r.uniform(.03, .06)),
             r.choice(['#8e3a02', '#6c2402', '#a04c04']) if hot else '#2a211c', jit=.4, bevel=0, ry=r.uniform(0, 180),
             flags=(EMIT if hot else 0) | SHELTERED, ao=False)

def leaf_door(p, x0, x1, y0, top, z, n, t, c, **kw):
    """plank door leaf; top: function x -> height. Vertical grain."""
    r = p.rng; pw = (x1 - x0) / n
    for i in range(n):
        a = x0 + i * pw + .003; b = x0 + (i + 1) * pw - .003
        p.extrude([(a, y0), (b, y0), (b, top(b)), ((a + b) / 2, top((a + b) / 2)), (a, top(a))], t, mul(c, 1 + r.uniform(-.1, .08)),
                  z=z + r.uniform(-.003, .003), bevel=0, **kw)

def stud(p, x, y, z, r=0.016, c=IRON, n=4):
    """domed nail head on a face looking +z"""
    P = [(x, y, z + r * .75)] + [(x + r * math.cos(TAU * i / n), y + r * math.sin(TAU * i / n), z) for i in range(n)]
    N = [(0, 0, 1)] + [norm((math.cos(TAU * i / n), math.sin(TAU * i / n), .6)) for i in range(n)]
    p.add(P, N, None, [(0, 1 + i, 1 + (i + 1) % n) for i in range(n)], c, layer='metal')

def strap(p, x0, x1, y, z, h=0.055, studs=5, point=True):
    """iron hinge strap on a face looking +z, pivot end at x0"""
    sg = 1 if x1 > x0 else -1
    pts = [(x0, y - h / 2), (x1 - sg * h, y - h * .32), (x1, y), (x1 - sg * h, y + h * .32), (x0, y + h / 2)]
    p.extrude(pts, 0.012, IRON, z=z + .006, back=False, layer='metal')
    for k in range(studs): stud(p, x0 + (x1 - x0) * (k + .5) / (studs + .4), y, z + .012, 0.013)

# ====================================================================== gates and fences
MARDIN = ['#c9ab7e', '#bd9f72', '#d2b68a', '#c4a476']

def crt_gate_tiled(p):
    """courtyard gate: stone piers, arched double plank door, small two slope tiled hood. wall ends butt at x = +-1.30"""
    r = p.rng; S = dict(layer='rock')
    w, hs, rise = 1.70, 1.95, 0.30
    stones = ['#cdb993', '#bba681', '#c6b08a', '#b49d7a']
    inner = arch_points(w, hs, rise, 12)
    # mortar core behind the stones
    p.extrude([(-1.29, 0), (-w / 2 - .02, 0), (-w / 2 - .02, hs)] + [(x * 1.02, y + .02) for x, y in inner[1:-1]] +
              [(w / 2 + .02, hs), (w / 2 + .02, 0), (1.29, 0), (1.29, 2.40), (-1.29, 2.40)], 0.45, '#9b8d75', layer='mud')
    R = ((w / 2) ** 2 + rise ** 2) / (2 * rise); cy = hs + rise - R
    top = lambda x: cy + math.sqrt(max(0.0, R * R - x * x))
    for s in (-1, 1):                                   # pier quoins, long and short
        y = 0.0; k = 0
        while y < hs - .02:
            bh = min(r.uniform(.27, .33), hs - y)
            if hs - (y + bh) < .15: bh = hs - y
            cuts = [(w / 2, 1.30)] if k % 2 else [(w / 2, w / 2 + .21), (w / 2 + .21, 1.30)]
            for a, b in cuts:
                p.box(s * (a + b) / 2, y + .005, 0, b - a - .009, bh - .01, 0.50 + r.uniform(-.006, .006),
                      mul(r.choice(stones), 1 + r.uniform(-.07, .07)), bevel=0.02, **S)
            y += bh; k += 1
    ov = arch_points(w + .34, hs, rise + .15, 12)
    n = 9                                               # voussoir ring
    for i in range(n):
        a, b = i * 12 // n, (i + 1) * 12 // n
        p.extrude(inner[a:b + 1] + ov[a:b + 1][::-1], 0.52, mul(r.choice(stones), 1 + r.uniform(-.08, .08) - (i % 2) * .06), bevel=0.012, **S)
    R2 = (((w + .34) / 2) ** 2 + (rise + .15) ** 2) / (2 * (rise + .15)); cy2 = hs + rise + .15 - R2
    fl = lambda x: cy2 + math.sqrt(max(0, R2 * R2 - x * x)) if abs(x) < (w + .34) / 2 else hs
    clip_courses(p, -1.30, 1.30, hs, 2.40, .22, .40, fl, stones, 0.50, **S)
    # leaves
    for s in (-1, 1):
        x0, x1 = (-w / 2, -.006) if s < 0 else (.006, w / 2)
        leaf_door(p, x0, x1, 0.04, lambda x: top(min(abs(x), w / 2 - .002)) - .004, 0.02, 5, 0.06, PAINT, **W)
        for y, x in ((0.36, .80), (1.08, .80), (1.76, .72)): strap(p, s * (w / 2 - .01), s * (w / 2 - x * .9), y, 0.05, studs=3)
        for k in range(4): stud(p, s * (.09 + k * .165), .72, .05); stud(p, s * (.09 + k * .165), 1.45, .05)
        ringp = [(s * 0.13 + 0.062 * math.sin(i * TAU / 12), 1.20 + 0.062 * math.cos(i * TAU / 12), 0.066) for i in range(12)]
        p.tube(ringp, 0.009, IRON, seg=4, closed=True, layer='metal')
        stud(p, s * .13, 1.27, .05, .034)
        for y in (.45, 1.45): beam(p, (s * .08, y, -.025), (s * (w / 2 - .05), y, -.025), .03, .1, PAINT, **W)
    p.extrude([(-w / 2, .02), (w / 2, .02)] + [(x, y - .01) for x, y in inner[::-1]], .008, mul(PAINT, .7), z=-.012, bevel=0, back=True, tint=1, layer='boards')
    p.box(0.008, 0.04, 0.052, 0.035, top(0) - .06, 0.022, PAINT, **W)
    p.box(0, -0.02, 0.0, w + .06, 0.075, 0.60, '#a8977a', bevel=0.02, **S)
    # hood: timber plates and rafters, tiles front and back, round ridge tiles
    for s in (-1, 1): beam(p, (-1.40, 2.45, s * 0.30), (1.40, 2.45, s * 0.30), .10, .10, '#6a4128', **TIMBER)
    for x in (-1.3, -0.87, -0.43, 0.0, 0.43, 0.87, 1.3):
        beam(p, (x, 2.52, -0.52), (x, 2.52, 0.52), .08, .08, '#6a4128', **TIMBER)
    for x in (-1.3, 0, 1.3): beam(p, (x, 2.50, 0), (x, 2.84, 0), .09, .09, '#6a4128', **TIMBER)
    pitch = 25; L = 0.62 / math.cos(math.radians(pitch))
    for ry in (0, 180):
        with p.at((0, 0, 0), ry=ry):
            with p.at((0, 2.605, 0.62), rx=pitch):
                tile_roof(p, 2.86, L)
    ridge_y = 2.605 + 0.62 * math.tan(math.radians(pitch)) + 0.04
    for i in range(8):
        x = -1.44 + i * 0.36
        p.tube([(x, ridge_y + .008, 0), (x + .375, ridge_y - .012, 0)], [0.09, 0.072], mul('#9c563c', 1 + r.uniform(-.1, .1)), seg=6, layer='tile')
    for s in (-1, 1):
        poly(p, [(s * 1.34, 2.55, -0.45), (s * 1.34, 2.55, 0.45), (s * 1.34, ridge_y - .07, 0)], '#d9ccb0', face=(s, 0, 0), layer='lime')
        poly(p, [(s * 1.33, 2.55, -0.45), (s * 1.33, 2.55, 0.45), (s * 1.33, ridge_y - .07, 0)], '#d9ccb0', face=(-s, 0, 0), layer='lime')

def crt_gate_arch_stone(p):
    """Mardin courtyard door in a high stone frame: segmental arch, voussoir ring, hood moulding, cornice"""
    r = p.rng; S = dict(layer='lime')
    a, hs, rise = 0.74, 1.92, 0.34; w = 2 * a
    inner = arch_points(w, hs, rise, 14)
    def circ(half, h):                       # floor curve of an arch of half span `half` and rise h
        R = (half * half + h * h) / (2 * h); cy = hs + h - R
        return lambda x: cy + math.sqrt(max(0, R * R - x * x)) if abs(x) < half else hs
    p.extrude([(-1.288, 0), (-a - .02, 0), (-a - .02, hs)] + [(x * 1.03, y + .025) for x, y in inner[1:-1]] +
              [(a + .02, hs), (a + .02, 0), (1.288, 0), (1.288, 2.95), (-1.288, 2.95)], 0.46, '#a08a68', layer='mud')
    y = 0.0; k = 0
    while y < hs - .02:
        bh = min(r.uniform(.27, .34), hs - y)
        if hs - (y + bh) < .16: bh = hs - y
        for s in (-1, 1):
            m = a + (.20 if k % 2 == 0 else .36)
            for q0, q1 in ((a, m), (m, 1.30)):
                p.box(s * (q0 + q1) / 2, y + .005, 0, q1 - q0 - .009, bh - .01, 0.50 + r.uniform(-.006, .006),
                      mul(r.choice(MARDIN), 1 + r.uniform(-.06, .06)), bevel=0.018, skip='y', **S)
        y += bh; k += 1
    o1 = arch_points(w + .46, hs, rise + .21, 14)
    n = 11
    for i in range(n):
        i0, i1 = round(i * 14 / n), round((i + 1) * 14 / n)
        p.extrude(inner[i0:i1 + 1] + o1[i0:i1 + 1][::-1], 0.52, mul(MARDIN[i % 2 * 2], 1 + r.uniform(-.07, .05)), bevel=0.012, back=True, **S)
    o2 = arch_points(w + .64, hs, rise + .30, 14)     # projecting hood moulding with label stops
    for i in range(7):
        i0, i1 = 2 * i, 2 * i + 2
        p.extrude(o1[i0:i1 + 1] + o2[i0:i1 + 1][::-1], 0.57, mul(MARDIN[2], 1 + r.uniform(-.04, .04)), bevel=0.018, **S)
    for s in (-1, 1): p.box(s * (a + .30), hs - .09, 0, .17, .09, 0.57, MARDIN[1], bevel=0.02, **S)
    fl = circ(a + .32, rise + .30)
    clip_courses(p, -1.30, 1.30, hs, 2.94, .27, .48, fl, MARDIN, 0.50, **S)
    # zigzag frieze and two step cornice
    for face in (1,):
        for i in range(16):
            x = -1.2 + i * .157
            p.extrude([(x, 2.80), (x + .15, 2.80), (x + .075, 2.91)], 0.025, mul(MARDIN[2], 1 + r.uniform(-.05, .05)), z=face * .262, bevel=0, back=False, **S)
    p.box(0, 2.935, 0, 2.60, 0.075, 0.54, MARDIN[2], bevel=0.016, **S)
    for i in range(4):
        p.box(-.975 + i * .65, 3.01, 0, .64, 0.10, 0.60, mul(MARDIN[i % 2], 1.04), bevel=0.028, **S)
    for i in range(4):
        p.box(-.975 + i * .65, 3.11, 0, .645, 0.09, 0.50, mul(MARDIN[(i + 1) % 2], .97), bevel=0.03, **S)
    # carved rosette over the crown
    cy = 2.66
    for i in range(8):
        an = i * TAU / 8
        p.extrude([(0, cy), (.085 * math.cos(an - .3), cy + .085 * math.sin(an - .3)), (.11 * math.cos(an), cy + .11 * math.sin(an)),
                   (.085 * math.cos(an + .25), cy + .085 * math.sin(an + .25))], 0.03, mul(MARDIN[2], 1.03), z=.262, bevel=0.007, back=False, **S)
    # leaves, deep in the reveal
    R = (a * a + rise * rise) / (2 * rise); cyl = hs + rise - R
    top = lambda x: cyl + math.sqrt(max(0, R * R - x * x))
    for s in (-1, 1):
        x0, x1 = (-a, -.006) if s < 0 else (.006, a)
        leaf_door(p, x0, x1, 0.10, lambda x: top(min(abs(x), a - .002)) - .004, -0.06, 4, 0.065, PAINT, **W)
        for y in (0.30, 0.72, 1.14, 1.56, 1.98):
            p.box(s * a / 2 + s * .003, y, -0.022, a - .03, 0.05, 0.01, IRON, bevel=0.003, skip='z', layer='metal')
            for i in range(4): stud(p, s * (.09 + i * .185), y + .025, -.017, .019)
        for y in (.51, 1.35):
            for i in range(4): stud(p, s * (.155 + i * .148), y + .025, -.026, .012)
        ringp = [(s * 0.11 + 0.055 * math.sin(i * TAU / 12), 1.27 + 0.055 * math.cos(i * TAU / 12), -0.008) for i in range(12)]
        p.tube(ringp, 0.009, '#6b5636', seg=4, closed=True, layer='metal'); stud(p, s * .11, 1.33, -.012, .035, '#6b5636')
        for y in (.45, 1.55): beam(p, (s * .06, y, -.11), (s * (a - .04), y, -.11), .035, .11, PAINT, **W)
    p.extrude([(-a, .06), (a, .06)] + [(x, y - .012) for x, y in inner[::-1]], .008, mul(PAINT, .7), z=-.078, bevel=0, back=True, tint=1, layer='boards')
    p.box(.006, .10, -.017, .034, top(0) - .12, .022, PAINT, **W)
    p.box(0, 0, 0.0, w - .004, 0.105, 0.54, '#a38a64', bevel=0.025, **S)

def crt_gate_wood_simple(p):
    """plank garden gate between two posts: cross rails, brace, strap hinges, wooden latch"""
    r = p.rng
    for s in (-1, 1):
        beam(p, (s * .73, 0, 0), (s * .73, 1.76, 0), .14, .14, '#e3dbd0', tint=1, **TIMBER)
        p.box(s * .73, 1.755, 0, .17, .045, .17, '#d6cdc0', bevel=.018, tint=1, **TIMBER)
    n = 7; x0, x1 = -.652, .652; pw = (x1 - x0) / n
    for i in range(n):
        a = x0 + i * pw + .006; b = x0 + (i + 1) * pw - .006
        t = 1.58 + .09 * math.sin((i + .5) / n * math.pi) + r.uniform(-.025, .025)
        p.extrude([(a, .07), (b, .07), (b, t - .02), ((a + b) / 2 + r.uniform(-.04, .04), t + .02), (a, t - .03)], .032,
                  mul(PAINT, 1 + r.uniform(-.13, .04)), z=-.004, bevel=.005, **W)
    for y in (.30, 1.30):
        beam(p, (-.645, y, .030), (.645, y, .030), .034, .11, '#ded5c8', **W)
        for i in range(n): stud(p, x0 + (i + .5) * pw, y, .047, .011)
        strap(p, -.66, -.24, y, .047, h=.045, studs=3)
        p.tube([(-.66, y - .05, .055), (-.66, y + .05, .055)], .014, IRON, seg=6, layer='metal')
    for y in (.30, 1.30): beam(p, (-.645, y, -.037), (.645, y, -.037), .032, .10, '#cfc5b6', **W)
    beam(p, (-.58, .36, .028), (.58, 1.24, .028), .03, .10, '#e6ded2', **W)
    beam(p, (.40, .92, .040), (.70, .92, .052), .025, .055, '#cfc5b6', **W)
    for x in (.44, .56): p.box(x, .878, .045, .03, .085, .04, IRON, bevel=.004, layer='metal')
    rock(p, (0, .025, 0), (1.28, .06, .15), '#9d9283', jit=.05, layer='rock')

def crt_gate_cart(p):
    """kuzulu kapi: two tall leaves, the right one with a low wicket door; timber frame and tile coping"""
    r = p.rng; frame_c = '#d8cfc2'
    for s in (-1, 1):
        beam(p, (s * 1.19, 0, 0), (s * 1.19, 2.28, 0), .22, .21, frame_c, tint=1, **TIMBER)
        rock(p, (s * 1.19, .08, 0), (.24, .17, .29), '#a09482', jit=.07, layer='rock')
    beam(p, (-1.30, 2.34, 0), (1.30, 2.34, 0), .24, .15, frame_c, tint=1, **TIMBER)
    for x in (-1.0, -.5, 0, .5, 1.0): beam(p, (x, 2.445, -.15), (x, 2.445, .15), .09, .06, frame_c, tint=1, **TIMBER)
    for ry in (0, 180):
        with p.at((0, 0, 0), ry=ry):
            with p.at((0, 2.485, .17), rx=22): tile_roof(p, 2.58, .185, course=.2, pitch_x=.172)
    for i in range(7):
        x = -1.30 + i * .371
        p.tube([(x, 2.562, 0), (x + .385, 2.55, 0)], [.062, .05], mul('#9c563c', 1 + r.uniform(-.1, .1)), seg=8, layer='tile')
    top = lambda x: 2.255
    leaf_door(p, -1.075, -.008, .06, top, -.01, 5, .055, PAINT, **W)
    leaf_door(p, .008, 1.075, .06, top, -.01, 5, .055, PAINT, **W)
    p.box(0, .06, -.022, 2.15, 2.19, .008, mul(PAINT, .7), bevel=0, tint=1, layer='boards')
    for s in (-1, 1):
        for y in (.20, 2.05):
            strap(p, s * 1.07, s * .36, y, .02, h=.06, studs=5)
        for i in range(7): stud(p, s * (.08 + i * .155), 1.88, .02, .018)
        beam(p, (s * .03, 1.0, -.055), (s * 1.06, 1.0, -.055), .035, .12, frame_c, **W)
        beam(p, (s * 1.02, .2, -.052), (s * .10, 2.05, -.052), .03, .10, frame_c, **W)
    # wicket in the right leaf
    x0, x1, y0, y1 = .20, .90, .24, 1.70
    for a, b in (((x0, y0 - .045), (x0, y1 + .045)), ((x1, y0 - .045), (x1, y1 + .045))):
        beam(p, (a[0], a[1], .030), (b[0], b[1], .030), .03, .07, '#c9bfb0', **W)
    for y in (y0 - .02, y1 + .02): beam(p, (x0 + .03, y, .030), (x1 - .03, y, .030), .03, .07, '#c9bfb0', **W)
    leaf_door(p, x0 + .04, x1 - .04, y0 + .02, lambda x: y1 - .025, .030, 4, .022, PAINT, **W)
    for y in (.55, 1.40):
        strap(p, x1 + .02, x0 + .24, y, .042, h=.045, studs=4)
    p.tube([(x0 + .13 + .05 * math.sin(i * TAU / 10), 1.02 + .05 * math.cos(i * TAU / 10), .055) for i in range(10)], .008, IRON, seg=4, closed=True, layer='metal')
    stud(p, x0 + .13, 1.075, .042, .028)
    ringp = [(-.14 + .065 * math.sin(i * TAU / 12), 1.2 + .065 * math.cos(i * TAU / 12), .035) for i in range(12)]
    p.tube(ringp, .01, IRON, seg=4, closed=True, layer='metal'); stud(p, -.14, 1.27, .018, .035)
    p.box(-.004, .06, .022, .04, 2.19, .02, frame_c, **W)

def crt_fence_wood_2m(p):
    """split pickets on two rails; the pattern repeats every 2 m without a seam"""
    r = p.rng
    for y, z in ((.30, -.012), (.80, -.012)):
        p.tube([(-1.0, y, z), (1.0, y, z)], .030, '#c9c0b2', seg=6, caps=False, tint=1, **TIMBER)
    for x in (-.5, .5):
        with p.at((x, 0, -.012)):
            revolve(p, [(.050, 0), (.047, .5), (.045, .99), (.032, 1.035), (0, 1.045)], '#b9b0a3', seg=7, wob=.07, tint=1, **TIMBER)
    n = 14; pw = 2.0 / n
    for i in range(n):
        x = -1 + (i + .5) * pw + r.uniform(-.008, .008); w = pw * r.uniform(.62, .78) / 2
        t = 1.04 + r.uniform(-.06, .05); lean = r.uniform(-.015, .015)
        p.extrude([(x - w, .03 + r.uniform(0, .04)), (x + w * .9, .03 + r.uniform(0, .04)), (x + w + lean, t - .07),
                   (x + lean + r.uniform(-.02, .02), t + .02), (x - w + lean, t - .075)],
                  .026, mul(PAINT, r.uniform(.74, 1.0)), z=.031, **W)
        for y in (.30, .80): stud(p, x, y, .045, .008)

def strand(p, pts, ry, rz, c, **kw):
    """flattened withy: diamond section, no caps"""
    P, N, UV, T = [], [], [], []; L = 0
    for i, q in enumerate(pts):
        if i: L += math.dist(q, pts[i - 1])
        for k, (dy, dz) in enumerate(((ry, 0), (0, rz), (-ry, 0), (0, -rz), (ry, 0))):
            P.append((q[0], q[1] + dy, q[2] + dz)); N.append(norm((0, dy / ry, dz / rz))); UV.append((L, k * ry))
    for i in range(len(pts) - 1):
        for k in range(4):
            a = i * 5 + k; b = a + 1; d = a + 5; e = d + 1
            T += [(a, e, b), (a, d, e)]
    p.add(P, N, UV, T, c, **kw)

def crt_fence_wattle_2m(p):
    """hazel rods woven tight through upright stakes; period 2/3 m so copies join"""
    r = p.rng; n = 6
    for i in range(n):
        x = -1 + (i + .5) * 2 / n; t = r.uniform(.99, 1.07); dx = r.uniform(-.018, .018)
        p.tube([(x, 0, 0), (x + dx * .6, .9, r.uniform(-.008, .008)), (x + dx, t, 0), (x + dx * 1.05, t + .035, 0)],
               [.031, .027, .024, .004], mul('#8a7258', r.uniform(.8, 1.1)), seg=5, caps=False, layer='bark')
    cols = ['#a98f6c', '#8f775a', '#bda582', '#7d6750', '#9c8b74']
    y = .048; row = 0
    while y < .935:
        phase = math.pi * (row % 2); pts = []
        e0 = r.uniform(-.008, .008); h = r.uniform(.034, .046); col = mul(r.choice(cols), 1 + r.uniform(-.1, .1))
        for k in range(13):
            x = -1 + k / 6
            jy = e0 if k in (0, 12) else r.uniform(-.016, .016)
            pts.append((x, y + jy, .040 * math.sin(TAU * (x + 1) / (2 / 3) + phase)))
        strand(p, pts, h, .017, col, layer='wood')
        y += .078; row += 1

# ====================================================================== water and fire
def crt_fountain_wall(p):
    """village fountain on a wall: framed stone panel, pointed niche with rosette, brass spout, trough with water"""
    r = p.rng; S = dict(layer='lime')
    cols = ['#c6bca6', '#b9ae97', '#cfc5ae']
    a, spring, rise = .30, 1.02, .30
    niche = [(-a, .50)] + arch_points(2 * a, spring, rise, 8, kind='pointed') + [(a, .50)]
    p.extrude([(-.55, 0), (.55, 0), (.55, 1.52), (-.55, 1.52)], .10, cols[0], z=.05, holes=[niche], bevel=.01, back=False, **S)
    poly(p, [(x, y, .012) for x, y in niche], '#a99f8c', face=(0, 0, 1), **S)
    # niche frame, voussoirs
    o = [(-a - .07, .50)] + arch_points(2 * a + .14, spring, rise + .09, 8, kind='pointed') + [(a + .07, .50)]
    for i in range(len(o) - 1):
        p.extrude([niche[i], niche[i + 1], o[i + 1], o[i]], .035, mul(cols[2], 1 + r.uniform(-.06, .06)), z=.114, bevel=.008, back=False, **S)
    for s in (-1, 1):                    # engaged colonnettes
        with p.at((s * .47, 0, .125)):
            p.box(0, .48, -.005, .11, .07, .09, cols[1], bevel=.012, **S)
            p.lathe([(.04, .55), (.032, .60), (.032, 1.33), (.05, 1.39), (.05, 1.42)], cols[2], seg=8, **S)
            p.box(0, 1.42, -.005, .11, .06, .09, cols[1], bevel=.012, **S)
    p.box(0, 1.50, .075, 1.22, .07, .15, cols[1], bevel=.018, **S)
    p.box(0, 1.57, .09, 1.30, .075, .18, cols[2], bevel=.022, **S)
    p.extrude([(-.45, 1.645), (.45, 1.645), (.18, 1.69), (0, 1.70), (-.18, 1.69)], .10, cols[0], z=.05, bevel=.015, back=False, **S)
    # carved carkifelek on the mirror stone
    cy = .97
    for i in range(8):
        an = i * TAU / 8
        pt = lambda rr, t: (rr * math.cos(an + t), cy + rr * math.sin(an + t))
        p.extrude([pt(.022, 0), pt(.075, -.05), pt(.135, .42), pt(.128, .72), pt(.082, .55)], .026, mul(cols[2], 1.04), z=.025, bevel=.006, back=False, **S)
    p.tube([(.15 * math.cos(i * TAU / 16), cy + .15 * math.sin(i * TAU / 16), .02) for i in range(10)], .012, cols[2], seg=3, closed=True, **S)
    stud(p, 0, cy, .024, .032, cols[1])
    for x in (-.14, .0, .14): p.box(x, 1.42, .11, .11, .028, .012, cols[1], bevel=.004, skip='z', **S)
    # spout
    ringp = [(.045 * math.cos(i * TAU / 10), .73 + .045 * math.sin(i * TAU / 10), .025) for i in range(10)]
    p.tube(ringp, .014, '#9a7a3c', seg=5, closed=True, layer='metal')
    p.tube([(0, .73, .01), (0, .73, .17), (0, .71, .215), (0, .675, .23)], [.022, .019, .019, .016], '#9a7a3c', seg=8, layer='metal')
    p.tube([(0, .675, .232), (0, .56, .262), (0, .43, .275), (0, .305, .278)], [.008, .010, .012, .016], '#cfe6ea', seg=6, caps=False, flags=WATER, ao=False)
    # trough
    zc, d = .35, .46
    p.box(0, 0, zc, 1.02, .09, d - .04, cols[1], bevel=.015, **S)
    for s in (-1, 1): rock(p, (s * .56, .225, zc), (.13, .45, d + .02), cols[0], jit=.04, bevel=.028, **S)
    rock(p, (0, .235, zc + d / 2 - .055), (.99, .31, .11), cols[2], jit=.03, bevel=.025, **S)
    rock(p, (0, .235, zc - d / 2 + .045), (.99, .31, .09), cols[0], jit=.03, bevel=.02, **S)
    poly(p, [(-.50, .325, zc - .15), (-.50, .325, zc + .13), (.50, .325, zc + .13), (.50, .325, zc - .15)], '#3d6a6e', face=(0, 1, 0), flags=WATER, ao=False)
    for s in (-1, 1):                    # cup shelves and a tinned cup
        p.box(s * .43, .60, .13, .10, .035, .09, cols[2], bevel=.01, **S)
    with p.at((.43, .635, .135)):
        p.lathe([(0, 0), (.028, 0), (.036, .06), (.031, .06), (.026, .012), (0, .012)], '#b8a06a', seg=8, layer='metal')

def crt_pool_rect(p):
    """low stone rimmed basin: upright slabs, broad chamfered coping, still water"""
    r = p.rng; cols = ['#807b72', '#736f67', '#8b857a']
    S = dict(layer='basalt')
    def slab(x, z, w, d, y, h, bev):
        rock(p, (x, y + h / 2, z), (w, h, d), r.choice(cols), jit=.012, bevel=bev, shade=.08, **S)
    for s in (-1, 1):
        slab(0, s * .635, 1.84, .17, 0, .36, .012)
        slab(s * .885, 0, .17, 1.10, 0, .36, .012)
        for k in (-1, 0, 1): slab(k * .665, s * .625, .655, .25, .355, .095, .026)
        for k in (-1, 1): slab(s * .875, k * .25, .25, .49, .355, .095, .026)
    poly(p, [(-.81, .31, -.56), (-.81, .31, .56), (.81, .31, .56), (.81, .31, -.56)], '#3f6d70', face=(0, 1, 0), flags=WATER, ao=False)

def crt_pool_round(p):
    """round courtyard pool of dressed stone with a carved water chalice and falling jets"""
    r = p.rng; cols = ['#9a9184', '#8a8176', '#a69d8e']
    n = 12
    for i in range(n):
        a0, a1 = i * 30 + .5, (i + 1) * 30 - .5
        wedge(p, 1.29, 1.43, a0, a1, 0, .08, r.choice(cols), bev=.012, layer='basalt')
        wedge(p, 1.31, 1.39, a0 + 15, a1 + 15, .08, .38, r.choice(cols), bev=.006, layer='basalt')
        wedge(p, 1.24, 1.50, a0, a1, .375, .465, r.choice(cols), bev=.028, jit=.004, layer='basalt')
    n2 = 24
    P = [(0, .34, 0)] + [(1.32 * math.sin(i * TAU / n2), .34, 1.32 * math.cos(i * TAU / n2)) for i in range(n2)]
    p.add(P, [(0, 1, 0)] * len(P), [(q[0], q[2]) for q in P], [(0, 1 + i, 1 + (i + 1) % n2) for i in range(n2)], '#416f72', flags=WATER, ao=False)
    stone = '#cfc6b2'
    p.lathe([(.30, .20), (.30, .40), (.25, .44), (.16, .46), (.11, .54), (.085, .66), (.11, .76), (.14, .80), (.10, .84),
             (.13, .87), (.30, .93), (.43, 1.00), (.46, 1.05), (.43, 1.07), (.39, 1.04), (.20, .99), (0, .98)], stone, seg=16, smooth_angle=35, layer='lime')
    disc(p, (0, 1.035, 0), .40, '#4d7f82', seg=16, flags=WATER, ao=False)
    p.lathe([(.07, .99), (.05, 1.08), (.085, 1.13), (.05, 1.19), (.022, 1.22), (.03, 1.25), (.015, 1.30), (0, 1.30)], stone, seg=10, layer='lime')
    for i in range(8):                   # carved ribs under the bowl and jets falling into the pool
        a = (i + .5) * TAU / 8; s, c = math.sin(a), math.cos(a)
        p.tube([(s * .13, .87, c * .13), (s * .31, .93, c * .31), (s * .44, 1.01, c * .44)], [.012, .026, .014], stone, seg=4, layer='lime')
        a = i * TAU / 8; s, c = math.sin(a), math.cos(a)
        at = lambda t: (s * (.44 + .36 * t), 1.055 + .20 * t - .92 * t * t, c * (.44 + .36 * t))
        p.tube([at(k * .12) for k in range(6)], [.012, .0105, .0095, .0085, .0075, .006], '#a9d2d8', seg=4, caps=False, flags=WATER, ao=False)
        for k, t in enumerate((.64, .73, .82, .91, .99)):
            a0, a1 = np.array(at(t)), np.array(at(t + .045))
            p.tube([a0, (a0 + a1) / 2, a1], [.002, .012 - .0008 * k, .002], '#b8dde2', seg=4, caps=False, flags=WATER, ao=False)

def crt_oven_dome(p):
    """domed bread oven: rubble plinth, mud plastered dome, brick arched mouth with soot, embers, peel, split wood"""
    r = p.rng
    stones = ['#a99a83', '#998a74', '#b7a890', '#8d8070']
    p.box(-.04, 0, 0, 1.30, .50, 1.36, '#8f8270', bevel=.03, layer='mud')
    for y, h in ((0, .19), (.19, .17), (.36, .15)):
        for side in (0, 1, 2, 3):
            x = -.69
            while x < .67:
                wd = min(r.uniform(.36, .60), .69 - x)
                if .69 - (x + wd) < .2: wd = .69 - x
                with p.at((-.04, 0, 0), ry=side * 90):
                    rock(p, (x + wd / 2, y + h / 2, .625 + (.02 if side % 2 == 0 else -.01)), (wd - .012, h - .012, .15), r.choice(stones), jit=.14, layer='rock')
                x += wd
    for x, w in ((-.55, .52), (-.02, .52), (.50, .50)):
        rock(p, (x - .03, .555, .02), (w - .008, .10, 1.56), '#b9a98c', jit=.02, bevel=.025, layer='rock')
    mud = hexc('#c9ae86')
    R, H = .67, .74; phs = r.uniform(0, 9)
    def fn(u, v):
        a = u * TAU; t = v * math.pi / 2 * .985
        k = 1 + .018 * math.sin(3 * a + 7 * t + phs) + .012 * math.sin(7 * a - 11 * t)
        x = -.04 + math.sin(a) * R * math.cos(t) * k; y = .60 + H * math.sin(t) * k; z = -.04 + math.cos(a) * R * math.cos(t) * k
        if abs(x + .04) < .26 and y < 1.09 and z > .46: z = .46          # flat behind the porch so the mouth stays open
        return (x, y, z)
    def soot(u, v):
        a = u * TAU
        near = max(0, math.cos(a)) ** 6 * max(0, 1 - abs(v - .66) * 2.6)
        return tuple(m * (1 - .62 * near) + d * .62 * near for m, d in zip(mud, hexc('#2c231d')))
    surface(p, fn, 28, 9, soot, closed=True, layer='mud')
    disc(p, (-.04, .60 + H * .998, -.04), .06, mud, seg=10, layer='mud')
    # mouth: short brick porch
    with p.at((-.04, 0, .62)):
        ri, hs, rise = .21, .84, .20
        inner = arch_points(2 * ri, hs, rise, 13); outer = arch_points(2 * ri + .22, hs, rise + .11, 13)
        for i in range(13):
            p.extrude([inner[i], inner[i + 1], outer[i + 1], outer[i]], .24, mul('#b26a48', 1 + r.uniform(-.18, .1) - i % 2 * .08 - (.3 if abs(i - 6) < 2 else .12 if abs(i - 6) < 4 else 0)), bevel=.008, layer='rock')
        for s in (-1, 1):
            for k in range(3):
                p.box(s * (ri + .06), .605 + k * .08, 0, .118, .074, .24 + r.uniform(-.01, .01), mul('#b26a48', 1 + r.uniform(-.18, .1)), bevel=.008, layer='rock')
        back = [(-ri, .605)] + inner + [(ri, .605)]
        poly(p, [(x, y, -.11) for x, y in back], '#160e09', face=(0, 0, 1), ao=False)
        poly(p, [(x * .62, .606 + (y - .606) * .24, -.104) for x, y in back], '#5e1f06', face=(0, 0, 1), flags=EMIT, ao=False)
        embers(p, (0, -.01), .17, .07, 9, .615)
        flames(p, (.02, .61, -.02), .10, .19, 6)
        p.box(0, .59, .09, .62, .025, .16, '#8f8270', bevel=.008, layer='ashlar')
    with p.at((-.04, 0, -.34)):
        p.lathe([(.12, 1.18), (.095, 1.50), (.12, 1.53), (.12, 1.60), (.07, 1.60), (.07, 1.45)], '#b59a75', seg=10, layer='mud')
        disc(p, (0, 1.56, 0), .07, '#1a130e', seg=10, ao=False)
    # peel leaning on the plinth
    beam(p, (.70, .03, .72), (.63, 1.33, .45), .035, .035, WOODC, **TIMBER)
    with p.at((.70, .03, .72), rz=3, rx=-11):
        p.extrude([(-.11, 0), (.11, 0), (.115, .30), (.03, .39), (-.03, .39), (-.115, .30)], .022, '#9b7148', z=.012, bevel=.006, layer='wood')
    for row, n in ((0, 4), (1, 3), (2, 2)):
        for k in range(n):
            y = .06 + row * .10; z = -.50 + k * .125 + row * .062
            log(p, (.64 + r.uniform(-.02, .02), y, z), (.85 + r.uniform(-.03, .01), y, z + r.uniform(-.02, .02)), r.uniform(.052, .064),
                mul('#5c4330', r.uniform(.85, 1.2)), seg=5, layer='bark')

def crt_tandir(p):
    """pit oven: mud plinth ring, fired clay mouth, sooty throat with embers, iron trivet, black pot, sheet lid,
    a few flat breads on the rim"""
    r = p.rng; seg = 22
    def fn_of(prof, wob):
        def f(u, v):
            a = u * TAU; j = int(round(v * (len(prof) - 1))); rr, y = prof[j]
            k = 1 + wob * (math.sin(3 * a + j) + .6 * math.sin(7 * a - 2 * j))
            return (math.sin(a) * rr * k, y, math.cos(a) * rr * k)
        return f
    outer = [(.445, 0), (.44, .06), (.42, .115), (.385, .142), (.35, .148)]
    surface(p, fn_of(outer, .014), seg, 4, '#b79a75', closed=True, layer='mud')
    lip = [(.35, .148), (.347, .184), (.325, .202), (.29, .199), (.27, .176)]
    def clay(u, v): return mul('#a9693f', 1 - .35 * (v > .7) + .1 * math.sin(u * 37) - .16 * max(0, math.sin(u * 11)) * (v > .4))
    surface(p, fn_of(lip, .006), seg, 4, clay, closed=True, layer='tile')
    throat = [(.27, .176), (.262, .11), (.245, .012)]
    def soot(u, v): return hexc(['#4a2a1b', '#241811', '#3a1a0c'][int(round(v * 2))])
    surface(p, fn_of(throat, .0), seg, 2, soot, closed=True, ao=False)
    disc(p, (0, .012, 0), .248, '#2a1408', seg=seg, ao=False)
    embers(p, (0, 0), .19, .19, 14, .014)
    flames(p, (.04, .02, .05), .11, .17, 7)
    for a in (20, 110):
        with p.at((0, .208, 0), ry=a):
            p.box(0, 0, 0, .64, .015, .024, '#3b332d', bevel=0, layer='metal')
    with p.at((-.04, .223, -.03)):
        p.lathe([(0, 0), (.07, .002), (.112, .028), (.132, .068), (.124, .104), (.098, .122), (.098, .138), (.112, .146), (.094, .148), (.084, .12), (0, .115)],
                '#322a25', seg=16, smooth_angle=50, layer='tile')
        for s in (-1, 1): p.tube([(s * .122, .095, 0), (s * .158, .10, 0), (s * .12, .122, 0)], .008, '#322a25', seg=4, layer='tile')
    with p.at((.34, .185, -.20), rz=-14, rx=-10):
        p.lathe([(0, 0), (.15, 0), (.152, .01), (.10, .022), (0, .028)], '#4a433d', seg=18, layer='metal')
        p.tube([(-.035, .025, 0), (-.022, .055, 0), (.022, .055, 0), (.035, .025, 0)], .007, IRON, seg=4)
    for k in range(3):                       # a small stack of flat breads on the shoulder of the plinth
        ph = r.uniform(0, 9)
        with p.at((-.26 + .008 * k, .196 + .011 * k, .26 - .008 * k), rx=13, rz=13, ry=r.uniform(0, 90)):
            prof = [(0, 0), (.108, 0), (.116, .005), (.104, .011), (.06, .013), (0, .012)]
            def bread(u, v, ph=ph, k=k):
                j = int(round(v * (len(prof) - 1))); rr, y = prof[j]; a = u * TAU
                rr *= (1 - .06 * k) * (1 + .045 * math.sin(3 * a + ph) + .025 * math.sin(7 * a - ph))
                return (math.sin(a) * rr, y + .0025 * math.sin(a * 5 + j * 2 + ph) * (0 < j < 5), math.cos(a) * rr)
            surface(p, bread, 18, len(prof) - 1,
                    lambda u, v, k=k: mul('#c9a06a', 1.08 - .3 * max(0, math.sin(u * 19 + v * 23 + k) * math.sin(u * 44 - v * 13)) - .12 * (v < .5)),
                    closed=True, layer='lime')
    p.tube([(.33, .196, .19), (.23, .212, .16), (.13, .236, .11), (.12, .214, .09)], .007, IRON, seg=4, layer='metal')     # bread hook

def crt_hearth_open(p):
    """outdoor hearth: ring of sooted fire stones, burning logs, iron tripod with a tinned copper cauldron"""
    r = p.rng
    for i in range(11):
        if i == 0: continue                      # stoking gap in front
        a = i * TAU / 11
        rr = r.uniform(.33, .36)
        rock(p, (math.sin(a) * rr, .062, math.cos(a) * rr), (r.uniform(.16, .21), r.uniform(.11, .165), r.uniform(.11, .15)),
             r.choice(['#a89a86', '#8f8373', '#b7a993', '#7c7266']), jit=.34, ry=math.degrees(a) + r.uniform(-15, 15), layer='rock')
    def ash(u, v):
        a = u * TAU; rr = .29 * (1 - v)
        return (math.sin(a) * rr, .012 + .045 * v + .008 * math.sin(9 * a) * (v > 0), math.cos(a) * rr)
    surface(p, ash, 14, 2, lambda u, v: hexc(['#8d857c', '#4a433d', '#1f1915'][int(round(v * 2))]), closed=True, layer='mud')
    for a, l in ((20, .36), (95, .31), (175, .37), (250, .31), (320, .30)):
        an = math.radians(a)
        o = (math.sin(an) * l, .048, math.cos(an) * l); inw = (math.sin(an) * .05, .085, math.cos(an) * .05)
        mid = tuple((x + y) / 2 for x, y in zip(o, inw))
        log(p, o, mid, .036, '#6a4c33', seg=6, layer='bark')
        p.tube([mid, inw], [.036, .022], '#1f1814', seg=6, layer='bark')
    embers(p, (0, 0), .13, .13, 18, .062)
    flames(p, (0, .065, 0), .11, .27, 9)
    apex = (0, .82, 0)
    for a in (45, 165, 285):
        an = math.radians(a)
        p.tube([(math.sin(an) * .43, 0, math.cos(an) * .43), (math.sin(an) * .015, .80, math.cos(an) * .015), (-math.sin(an) * .03, .83, -math.cos(an) * .03)],
               .011, IRON, seg=5, layer='metal')
    ring(p, (0, 0), .025, .792, IRON, t=.009, n=8, layer='metal')
    p.tube([(0, .79, 0), (0, .66, 0)], .005, IRON, seg=4, layer='metal')
    cop = '#9a5a36'
    with p.at((0, .31, 0)):
        p.lathe([(0, 0), (.08, .006), (.135, .035), (.168, .085), (.172, .135), (.158, .19), (.162, .213), (.186, .222), (.182, .234), (.15, .232), (.146, .17), (0, .17)],
                cop, seg=20, layer='metal', smooth_angle=50, colors=[mul('#2a201b', 1), hexc('#33241c'), hexc('#5a3624'), hexc(cop), hexc(cop), hexc(cop), hexc(cop), hexc('#c08a5c'), hexc('#c08a5c'), hexc('#8d8a82'), hexc('#7a766c'), hexc('#7a766c')])
        disc(p, (0, .197, 0), .149, '#c9b98e', seg=20, flags=0, ao=False)
        p.tube([(-.176, .218, 0), (-.155, .29, 0), (-.09, .345, 0), (0, .362, 0), (.09, .345, 0), (.155, .29, 0), (.176, .218, 0)], .007, IRON, seg=4, layer='metal')
        p.tube([(.02, .20, .03), (.19, .33, .09)], .009, WOODC, seg=5, layer='wood')

def crt_well(p):
    """rubble curb with worn coping, wet shaft, forked posts, windlass with rope coils, staved bucket"""
    r = p.rng
    stones = ['#a2957f', '#b3a58c', '#918571', '#a89c88']
    def shaft(u, v):
        a = u * TAU
        rr, y = [(.34, .20), (.34, .50), (.34, .74)][int(round(v * 2))]
        return (math.sin(a) * rr, y, math.cos(a) * rr)
    surface(p, shaft, 14, 2, lambda u, v: hexc(['#26261f', '#4e4c40', '#7a7363'][int(round(v * 2))]), closed=True, flip=True, layer='rubble')
    disc(p, (0, .34, 0), .345, '#2f4f52', seg=14, flags=WATER, ao=False)
    p.lathe([(.47, 0), (.47, .66)], '#776b58', seg=18, layer='mud', caps=False)
    for k, (y, h) in enumerate(((0, .21), (.21, .23), (.44, .21))):
        a = r.uniform(0, 40)
        end = a + 360
        while a < end - 1:
            w = r.uniform(26, 46)
            if end - (a + w) < 22: w = end - a
            wedge(p, .40, .535, a + .7, a + w - .7, y + .006, y + h - .004, r.choice(stones), bev=.035, jit=.018, layer='rock')
            a += w
    for i in range(8):
        wedge(p, .33, .57, i * 45 + .6, (i + 1) * 45 - .6, .65, .755, r.choice(['#c3b59a', '#b6a88e', '#cbbda2']), bev=.026, jit=.004, layer='lime')
    for a in (-12, -4, 6, 16):                 # rope grooves worn into the lip
        with p.at((0, .754, 0), ry=a):
            p.box(0, 0, .365, .018, .004, .085, '#6d604c', bevel=0, skip='y')
    for s in (-1, 1):
        beam(p, (s * .565, 0, 0), (s * .565, 1.68, 0), .12, .11, '#745035', **TIMBER)
        for t in (-1, 1): beam(p, (s * .565, 1.64, 0), (s * (.565 + t * .055), 1.86, 0), .09, .05, '#745035', **TIMBER)
        rock(p, (s * .565, .06, 0), (.19, .13, .22), '#8d8270', jit=.2, layer='rock')
    log(p, (-.63, 1.72, 0), (.61, 1.72, 0), .052, '#8a6038', seg=9, layer='wood')
    for i in range(7):
        x = -.07 + i * .024
        p.tube([(x, 1.72 + .062 * math.cos(k * TAU / 10), .062 * math.sin(k * TAU / 10)) for k in range(10)], .0105, '#c2a574', seg=4, closed=True)
    p.tube([(.61, 1.72, 0), (.65, 1.72, 0), (.65, 1.55, .02), (.75, 1.55, .02)], .017, IRON, seg=5, layer='metal')
    p.tube([(.685, 1.55, .02), (.755, 1.55, .02)], .027, WOODC, seg=7, layer='wood')
    p.tube([(.07, 1.66, .045), (.07, 1.27, .06)], .011, '#c2a574', seg=4)
    with p.at((.07, .98, .06)):
        for i in range(10):
            wedge(p, .088, .112, i * 36 + 1, (i + 1) * 36 - 1, 0, .20, '#8a6440', bev=.005, layer='wood')
        disc(p, (0, .175, 0), .09, '#355c62', seg=10, flags=WATER, ao=False)
        for y in (.035, .16): ring(p, (0, 0), .114, y, IRON, t=.007, n=10, layer='metal')
        p.tube([(-.105, .19, 0), (-.07, .27, 0), (0, .295, 0), (.07, .27, 0), (.105, .19, 0)], .008, IRON, seg=4, layer='metal')

# ====================================================================== furniture and vehicles
def crt_bench(p):
    """slatted bench on iron end frames with scrolled arms"""
    r = p.rng; iron = '#2b2726'
    for s in (-1, 1):
        x = s * .80
        p.tube([(x, 0, .24), (x, .10, .19), (x, .43, .22), (x, .47, .22)], .022, iron, seg=5, layer='metal')
        p.tube([(x, 0, -.27), (x, .12, -.19), (x, .43, -.17), (x, .62, -.22), (x, .85, -.28)], .022, iron, seg=5, layer='metal')
        p.tube([(x, .415, -.18), (x, .415, .23)], .020, iron, seg=5, layer='metal')
        p.tube([(x, .43, .22), (x, .55, .25), (x, .63, .22), (x, .645, .12), (x, .635, -.05), (x, .66, -.22)], .020, iron, seg=5, layer='metal')
        p.tube([(x, .25, .205), (x, .31, .05), (x, .25, -.185)], .012, iron, seg=4, layer='metal')
    p.tube([(-.80, .26, 0), (.80, .26, 0)], .011, iron, seg=5, layer='metal')
    for i, z in enumerate((.215, .105, -.005, -.115)):
        beam(p, (-.90, .452 - (.008 if i == 0 else 0), z), (.90, .452 - (.008 if i == 0 else 0), z), .095, .032, PAINT, **W)
    for y, z in ((.575, -.190), (.690, -.228), (.805, -.262)):
        with p.at((0, y, z), rx=-17):
            p.box(0, -.046, 0, 1.80, .092, .028, mul(PAINT, 1 + r.uniform(-.08, .04)), bevel=.007, **W)
    for x in (-.80, .80):
        for z in (.215, -.115): stud(p, x, .452, z + .0, .001)

def cushion(p, ctr, w, h, d, cols, n=1, nv=6, **kw):
    """stuffed pad lying in xz: puffy top and bottom that meet in a seam; n stripes across x in the given colours"""
    x0, y0, z0 = ctr
    cols = [cols] if isinstance(cols, str) else cols
    edge = lambda t: max(0.0, 1 - abs(2 * t - 1) ** 5) ** .5
    for i in range(n):
        seg = 6 if n == 1 else 2 if i in (0, n - 1) else 1
        for sg in (1, -1):
            def fn(u, v, i=i, sg=sg):
                t = (i + u) / n
                x = x0 + (t - .5) * w * (1 - .05 * (1 - edge(v)))
                z = z0 + (v - .5) * d * (1 - .05 * (1 - edge(t)))
                return (x, y0 + sg * h / 2 * edge(t) * edge(v), z)
            surface(p, fn, seg, nv, cols[i % len(cols)], flip=sg > 0, **kw)

def crt_taht(p):
    """courtyard platform: square legs with stretchers, slatted deck, spindle rail on three sides, bedding"""
    r = p.rng; wood = PAINT
    for x in (-.95, .95):
        for z, h in ((.55, .60), (-.55, .90)):
            beam(p, (x, 0, z), (x, h, z), .085, .085, wood, **W)
            p.box(x, h, z, .10, .035, .10, wood, bevel=.015, **W)
    for z in (.55, -.55):
        beam(p, (-.91, .39, z), (.91, .39, z), .05, .10, wood, **W)
        beam(p, (-.91, .13, z), (.91, .13, z), .035, .05, wood, bevel=0, **W)
    for x in (-.95, .95): beam(p, (x, .39, -.51), (x, .39, .51), .05, .10, wood, **W); beam(p, (x, .13, -.51), (x, .13, .51), .035, .05, wood, **W)
    n = 10
    for i in range(n):
        z = -.54 + (i + .5) * 1.08 / n
        beam(p, (-.985, .455, z), (.985, .455, z), .098, .03, wood, shade=.13, bevel=0, **W)
    beam(p, (-.91, .87, -.55), (.91, .87, -.55), .055, .055, wood, **W)
    for i in range(12):
        x = -.84 + i * .1527
        p.box(x, .47, -.55, .045, .375, .022, mul(wood, 1 + r.uniform(-.1, .04)), bevel=0, skip='yY', **W)
    for s in (-1, 1):
        beam(p, (s * .95, .74, -.51), (s * .95, .74, .51), .05, .05, wood, **W)
        beam(p, (s * .95, .74, .55), (s * .95, .60, .55), .05, .05, wood, **W)
        for i in range(5):
            p.box(s * .95, .47, -.36 + i * .18, .022, .25, .045, mul(wood, 1 + r.uniform(-.1, .04)), bevel=0, skip='yY', **W)
    cushion(p, (0, .515, .02), 1.80, .10, .98, '#8c3228', layer='cloth', flags=SHELTERED)
    cushion(p, (0, .575, .06), 1.46, .035, .80, ['#c2a878', '#8c3228', '#c2a878', '#2f4358'], n=15, nv=4, layer='cloth', flags=SHELTERED)
    for x, c, c2 in ((-.46, '#a5432f', '#d8c7a0'), (.44, '#34506a', '#d8c7a0')):
        with p.at((x, .71, -.42), rx=77):
            cushion(p, (0, 0, 0), .76, .17, .34, [c, c2, c], n=9, nv=4, layer='cloth', flags=SHELTERED)
    for s in (-1, 1):
        with p.at((s * .80, .625, .08), rx=90):
            revolve(p, [(0, -.28), (.075, -.275), (.095, -.24), (.095, .24), (.075, .275), (0, .28)],
                    lambda u, v: hexc('#b08a55' if v in (0, 1) or .3 < v < .7 else '#8c3228'), seg=10, layer='cloth', flags=SHELTERED)

def wheel(p, x, R, hub_y, z):
    """solid plank wheel in the yz plane: three boards, wooden battens, iron tyre and hub"""
    r = p.rng
    with p.at((x, hub_y, z), ry=90):
        for a, b in ((-R, -R * .36), (-R * .35, R * .35), (R * .36, R)):
            pts = []
            for i in range(7):
                u = a + (b - a) * i / 6; u = max(-R + .001, min(R - .001, u)); pts.append((u, -math.sqrt(R * R - u * u)))
            pts += [(u, -v) for u, v in pts[::-1]]
            p.extrude(pts, .085, mul(WOOD_GREY, 1 + r.uniform(-.1, .1)), bevel=.012, layer='wood')
        p.tube([(R * math.cos(i * TAU / 24), R * math.sin(i * TAU / 24), 0) for i in range(18)], .028, '#4a423a', seg=4, closed=True, layer='metal')
        for s in (-1, 1):
            for y in (-R * .5, R * .5):
                p.box(0, y - .035, s * .055, R * 1.45, .07, .03, mul(WOOD_GREY, .85), bevel=.008, **TIMBER)
                for i in (-1, 1):
                    with p.at((0, 0, 0), ry=0 if s > 0 else 180): stud(p, i * R * .6, y, .07, .016)
            with p.at((0, 0, s * .045), rx=90 * s):
                p.lathe([(.13, 0), (.12, .06), (.08, .085), (0, .085)], '#6d5a44', seg=10, **TIMBER)

def crt_cart_oxen(p):
    """kagni: solid wheels, plank bed narrowing to the long pole, side stakes, yoke resting on the ground"""
    r = p.rng; R = .50
    for s in (-1, 1): wheel(p, s * .70, R, R + .028, -.55)
    log(p, (-.80, R + .028, -.55), (.80, R + .028, -.55), .055, '#6b5138', seg=8, layer='wood')
    # two long frame beams that join into the pole
    for s in (-1, 1):
        beam(p, (s * .48, .64, -1.50), (s * .48, .64, -.20), .09, .10, WOOD_D, **TIMBER)
        beam(p, (s * .48, .64, -.24), (s * .06, .58, .80), .09, .10, WOOD_D, **TIMBER)
        p.box(s * .48, .57, -.55, .12, .07, .24, WOOD_D, **TIMBER)
    beam(p, (0, .595, .55), (0, .11, 1.56), .12, .11, WOOD_D, **TIMBER)
    for i in range(12):
        z = -1.45 + i * .162
        hw = .56 if z < -.25 else .56 - (z + .25) * .5
        beam(p, (-hw, .715, z), (hw, .715, z), .15, .04, WOOD_GREY, shade=.14, **TIMBER)
    for s in (-1, 1):
        for z in (-1.40, -.95, -.15, .25):
            hw = .54 if z < -.25 else .54 - (z + .25) * .45
            p.tube([(s * hw, .68, z), (s * (hw + .05), 1.19 + r.uniform(-.04, .05), z)], [.028, .022], mul(WOODC, r.uniform(.8, 1.05)), seg=5, layer='wood')
        p.tube([(s * .57, 1.04, -1.46), (s * .585, 1.06, -.55), (s * .47, 1.05, .30)], .028, WOODC, seg=6, layer='wood')
    # yoke
    pts = [(x, .085 + .045 * math.cos(x * 9) - .02, 1.55) for x in (-.68, -.52, -.35, -.17, 0, .17, .35, .52, .68)]
    p.tube(pts, .05, '#7a5a3a', seg=7, layer='wood')
    for s in (-1, 1):
        for x in (s * .22, s * .52):
            p.tube([(x, .20, 1.55), (x, .06, 1.56), (x, .02, 1.60)], .012, WOOD_D, seg=4, layer='wood')
    ring(p, (0, 1.45), .09, .14, '#8d7650', t=.012, n=8)

def tyre(p, x, y, z, R, w, rim, lugs):
    """rubber tyre with tread bars and a dished wheel disc; axle along x"""
    with p.at((x, y, z), rz=-90):
        ri = R * .62
        p.lathe([(ri, -w * .40), (R * .86, -w * .50), (R, -w * .36), (R, w * .36), (R * .86, w * .50), (ri, w * .40)], '#282624', seg=20, smooth_angle=50)
        for sg in (-1, 1):
            p.lathe([(ri + .004, sg * w * .36), (ri * .86, sg * w * .20), (ri * .38, sg * w * .10), (ri * .25, sg * w * .34), (0, sg * w * .34)][::(1 if sg > 0 else -1)],
                    rim, seg=14, layer='metal')
    for i in range(lugs):
        a = i * TAU / lugs
        with p.at((x, y, z), rx=math.degrees(a)):
            for s in (-1, 1):
                with p.at((s * w * .2, R, 0), ry=s * 32):
                    p.box(0, -.008, 0, w * .46, .032, R * .09, '#2b2927', bevel=0, skip='y')

def crt_tractor(p):
    """small old farm tractor, faded red"""
    r = p.rng; red = '#a53527'; dred = '#7e2b20'; cream = '#cfc4a4'; dk = '#2a2826'
    Mt = dict(layer='metal')
    for s in (-1, 1):
        tyre(p, s * .70, .625, -.82, .62, .34, cream, 14)
        tyre(p, s * .60, .33, 1.05, .33, .17, cream, 0)
        def guard(u, v, s=s, rr=.72):
            t = math.radians(10 + 162 * v); edge = 1 - .025 * (2 * u - 1) ** 4
            return (s * (.50 + .40 * u), .625 + math.sin(t) * rr * edge, -.82 + math.cos(t) * rr * edge)
        surface(p, guard, 4, 12, red, flip=s < 0, **Mt)
        surface(p, lambda u, v, g=guard: g(u, v, rr=.695), 1, 12, dred, flip=s > 0, **Mt)
        arc = [math.radians(10 + 162 * k / 12) for k in range(13)]
        for x, fc, col in ((s * .90, s, dred), (s * .497, -s, red)):
            poly(p, [(x, .625 + math.sin(t) * .702, -.82 + math.cos(t) * .702) for t in arc], col, face=(fc, 0, 0), **Mt)
        p.tube([(s * .902, .625 + math.sin(t) * .702, -.82 + math.cos(t) * .702) for t in arc], .014, dred, seg=4, **Mt)
    p.box(0, .48, -.80, 1.14, .16, .20, dk, bevel=.02, **Mt)
    p.box(0, .48, -.45, .42, .40, .80, dk, bevel=.06, **Mt)           # gearbox
    p.box(0, .46, .45, .34, .42, 1.05, '#45413c', bevel=.05, **Mt)    # engine block
    for i in range(5):
        for s in (-1, 1): p.box(s * .19, .62, .20 + i * .14, .05, .16, .08, '#34312d', bevel=.012, **Mt)
    p.box(0, .28, 1.05, .98, .10, .11, dk, bevel=.02, **Mt)
    p.box(0, .33, 1.05, .16, .24, .16, dk, bevel=.02, **Mt)
    # bonnet: rounded loft from dash to nose
    def hood(u, v):
        a = (u - .5) * math.pi
        z = -.02 + v * 1.40
        hw = .27 - .03 * v; top = 1.33 - .07 * v
        sq = lambda t, e: math.copysign(abs(t) ** e, t)
        return (sq(math.sin(a), .5) * hw, .86 + sq(math.cos(a), .45) * (top - .86), z)
    surface(p, hood, 10, 3, red, flip=True, **Mt)
    for z, face in ((-.02, -1), (1.38, 1)):
        poly(p, [hood(i / 10, (z + .02) / 1.40) for i in range(11)], red, face=(0, 0, face), **Mt)
    p.box(0, .84, .67, .52, .05, 1.42, dred, bevel=.012, **Mt)
    # grille
    p.box(0, .70, 1.405, .40, .48, .04, dk, bevel=.012, **Mt)
    for i in range(7): p.box(0, .745 + i * .062, 1.432, .34, .022, .012, cream, bevel=.004, skip='z', **Mt)
    for s in (-1, 1):
        with p.at((s * .31, 1.03, 1.28), rx=90):
            p.lathe([(.035, -.05), (.072, .05), (.066, .065), (0, .065)], dk, seg=10, **Mt)
            disc(p, (0, .068, 0), .055, '#e9e4cf', seg=10)
    p.tube([(.17, 1.20, .62), (.17, 2.02, .62)], .030, '#3a302a', seg=8, **Mt)
    p.tube([(.17, 1.45, .62), (.17, 1.80, .62)], .056, '#4a3a30', seg=8, **Mt)
    p.tube([(.17, 2.02, .62), (.17, 2.13, .66), (.17, 2.18, .74)], .030, '#3a302a', seg=8, **Mt)
    # dash, steering wheel, seat
    p.box(0, .95, -.10, .54, .40, .16, red, bevel=.05, **Mt)
    p.tube([(0, 1.24, -.14), (0, 1.48, -.36)], .022, dk, seg=6, **Mt)
    with p.at((0, 1.49, -.37), rx=-48):
        ring(p, (0, 0), .19, 0, dk, t=.018, n=16, seg=5)
        for a in (0, 120, 240):
            p.tube([(0, 0, 0), (.19 * math.sin(math.radians(a)), 0, .19 * math.cos(math.radians(a)))], .010, dk, seg=4)
    p.tube([(0, .85, -.75), (0, 1.05, -.86)], .035, dk, seg=6, **Mt)
    cushion(p, (0, 1.085, -.86), .40, .09, .34, '#4a3526', nv=4, layer='cloth')
    with p.at((0, 1.22, -1.06), rx=78):
        cushion(p, (0, 0, 0), .40, .08, .24, '#4a3526', nv=4, layer='cloth')
    p.box(0, .50, -1.36, .08, .07, .46, dk, bevel=.012, **Mt)
    p.box(0, .48, -1.56, .26, .05, .07, dk, bevel=.01, **Mt)
    for s in (-1, 1):
        p.box(s * .40, .42, -.30, .24, .03, .34, dk, bevel=.008, **Mt)
        p.tube([(s * .22, .55, -.4), (s * .40, .44, -.3)], .02, dk, seg=4)

def crt_churn_yayik(p):
    """tall tapered stave churn with split-withy and iron hoops, lid and long plunger"""
    r = p.rng; n = 14
    def q(a, rr, y): return (rr * math.sin(a), y, rr * math.cos(a))
    prof = [(.146, 0), (.142, .22), (.128, .46), (.110, .70)]
    for i in range(n):
        a0, a1 = i * TAU / n, (i + 1) * TAU / n
        col = mul('#c9bdac', r.uniform(.74, 1.1)); uo = r.uniform(0, 3)
        for (r0, y0), (r1, y1) in zip(prof, prof[1:]):
            pts = [q(a0, r0, y0), q(a1, r0, y0), q(a1, r1, y1), q(a0, r1, y1)]
            nn = [norm((math.sin(a), .06, math.cos(a))) for a in (a0, a1, a1, a0)]
            p.add(pts, nn, [(y0 + uo, 0), (y0 + uo, .07), (y1 + uo, .07), (y1 + uo, 0)], [(0, 1, 2), (0, 2, 3)], col, tint=1, layer='wood')
        poly(p, [q(a0, .110, .70), q(a1, .110, .70), q(a1, .088, .70), q(a0, .088, .70)], mul(col, 1.06), face=(0, 1, 0), tint=1, layer='wood')
    p.lathe([(.092, .66), (.092, .722), (.084, .732), (.028, .736), (.028, .75), (0, .75)], '#b5a794', seg=n, tint=1, **TIMBER)
    for y, rr, t in ((.035, .148, .011), (.066, .147, .009), (.27, .1405, .009), (.475, .129, .009), (.645, .116, .009), (.676, .114, .008)):
        iron = y in (.27, .475)
        ring(p, (0, 0), rr, y, IRON if iron else '#96764c', t=t * .85 if not iron else .007, n=n, layer='metal' if iron else 'wood', **({} if iron else {'tint': 0}))
    p.tube([(0, .74, 0), (0, .985, 0)], .0165, '#d5cabb', seg=7, tint=1, **TIMBER)
    ring(p, (0, 0), .019, .752, '#efe8d6', t=.010, n=10)            # a little cream round the plunger
    log(p, (-.085, .985, 0), (.085, .985, 0), .021, '#c4b6a2', seg=8, tint=1, layer='wood', end='#d5c8b4')

# ====================================================================== outbuildings
def crt_serender(p):
    """Black Sea granary: pad stones, ground beams, tapered posts with braces and mouse discs, plank box with
    gallery, hipped shingle roof, loose ladder"""
    r = p.rng; chest = ['#7c5a3e', '#6d4e36', '#8a674a']
    T = dict(tint=1, **TIMBER); C = '#d5c8b8'; C2 = '#c2b3a0'
    xs = (-1.02, 0, 1.02); zs = (-.86, .66)
    for x in xs:
        for z in zs: rock(p, (x, .055, z), (.36, .12, .36), '#8f8676', jit=.2, layer='rock')
    for z in zs: beam(p, (-1.30, .20, z), (1.30, .20, z), .16, .17, C2, **T)
    for x in (-1.02, 1.02): beam(p, (x, .25, -1.12), (x, .25, .92), .15, .15, C, **T)
    for x in xs:
        for z in zs:
            sq = [(.145, .26), (.085, 1.48)]
            for k in range(8):
                a0, a1 = k * 45 + 22.5, k * 45 + 67.5
                q = lambda a, rr, y: (x + rr * math.sin(math.radians(a)), y, z + rr * math.cos(math.radians(a)))
                am = math.radians(k * 45 + 45); uo = r.uniform(0, 2)
                p.add([q(a0, sq[0][0], sq[0][1]), q(a1, sq[0][0], sq[0][1]), q(a1, sq[1][0], sq[1][1]), q(a0, sq[1][0], sq[1][1])],
                      [(math.sin(am), .05, math.cos(am))] * 4, [(uo, 0), (uo, .09), (uo + 1.22, .08), (uo + 1.22, .02)],
                      [(0, 1, 2), (0, 2, 3)], mul(C, r.uniform(.9, 1.04)), **T)
            # mouse disc: wide face down
            with p.at((x, 1.47, z)):
                p.lathe([(.09, 0), (.285, .015), (.30, .05), (.20, .13), (.10, .165), (0, .165)], '#b3a892', seg=14, smooth_angle=30, layer='ashlar')
            p.box(x, 1.62, z, .16, .07, .16, C2, **T)
    for x, sg in ((-1.02, 1), (1.02, -1)):
        for z in zs: beam(p, (x + sg * .46, .29, z), (x + sg * .09, .82, z), .07, .09, C2, **T)
        beam(p, (x, .32, -.40), (x, .82, -.76), .07, .09, C2, **T)
        beam(p, (x, .32, .20), (x, .82, .56), .07, .09, C2, **T)
    for s in (-1, 1): beam(p, (s * .46, .29, -.86), (s * .09, .82, -.86), .07, .09, C2, **T)
    for z in zs: beam(p, (-1.34, 1.74, z), (1.34, 1.74, z), .15, .14, C, **T)
    for i in range(9):
        x = -1.20 + i * .30
        beam(p, (x, 1.86, -1.18), (x, 1.86, 1.24), .09, .11, C2, **T)
    for i in range(13):
        z = -1.12 + i * .192
        beam(p, (-1.28, 1.94, z), (1.28, 1.94, z), .188, .045, C, shade=.14, bevel=0, **T)
    # box of horizontal planks, corner ends crossing like a log house
    x0, x1, z0, z1 = -1.10, 1.10, -1.06, .52
    y = 1.965; k = 0
    while y < 3.03:
        h = min(.19, 3.05 - y)
        ex = .09 if k % 2 == 0 else .02; ez = .02 if k % 2 == 0 else .09
        def pl(a, b): beam(p, a, b, .07, h - .009, r.choice(['#d8ccbc', '#c9bba8', '#d0c2b0']), shade=.1, bevel=0, **T)
        yc = y + h / 2
        pl((x0 - ex, yc, z0), (x1 + ex, yc, z0))
        pl((x0, yc, z0 - ez), (x0, yc, z1 + ez)); pl((x1, yc, z0 - ez), (x1, yc, z1 + ez))
        if y < 2.92: pl((x0 - ex, yc, z1), (-.38, yc, z1)); pl((.38, yc, z1), (x1 + ex, yc, z1))
        else: pl((x0 - ex, yc, z1), (x1 + ex, yc, z1))
        y += h; k += 1
    p.box(0, 1.97, (z0 + z1) / 2, 2.19, 1.05, z1 - z0 - .03, '#2c2016', bevel=0, skip='y', ao=False)
    # door
    for s in (-1, 1): beam(p, (s * .36, 1.97, z1 + .02), (s * .36, 2.93, z1 + .02), .09, .08, '#b9a890', **T)
    beam(p, (-.40, 2.93, z1 + .02), (.40, 2.93, z1 + .02), .09, .08, '#b9a890', **T)
    leaf_door(p, -.31, .31, 1.975, lambda x: 2.89, z1 - .005, 4, .04, '#b5a084', tint=1, **TIMBER)
    for yy in (2.15, 2.70): strap(p, -.31, .18, yy, z1 + .018, h=.045, studs=3)
    p.box(.22, 2.40, z1 + .02, .03, .13, .03, IRON, layer='metal')
    for s in (-1, 1):
        for i in range(3): p.box(s * (.68 + (i - 1) * .07), 2.52, z1 + .034, .028, .20, .006, '#20160f', bevel=0, skip='z', ao=False)
    # gallery posts and rail
    zg = 1.18
    for x in (-1.22, -.40, .40, 1.22):
        beam(p, (x, 1.96, zg), (x, 3.08, zg), .08, .08, C, **T)
    for a, b in ((-1.22, -.40), (.40, 1.22)):
        beam(p, (a, 2.55, zg), (b, 2.55, zg), .06, .06, C, **T)
        for i in range(5):
            x = a + (b - a) * (i + .7) / 5.4
            p.box(x, 1.965, zg, .05, .56, .025, mul(C2, r.uniform(.9, 1.05)), bevel=0, skip='yY', **T)
    for x in (-1.22, 1.22):
        beam(p, (x, 2.55, .56), (x, 2.55, zg), .06, .06, C, **T)
        for i in range(3): p.box(x, 1.965, .70 + i * .16, .025, .56, .05, C2, bevel=0, skip='yY', **T)
    # wall plates, rafters and hip roof
    for z in (z0, zg): beam(p, (-1.34, 3.10, z), (1.34, 3.10, z), .09, .09, C2, **T)
    for x in (-1.22, 1.22): beam(p, (x, 3.09, z0), (x, 3.09, zg), .09, .09, C2, **T)
    ex, zb, zf, ye, ya, rh = 1.60, -1.55, 1.58, 3.06, 3.76, .45
    zc = (zb + zf) / 2
    A, B, Cc, D = (-ex, ye, zf), (ex, ye, zf), (ex, ye, zb), (-ex, ye, zb)
    R0, R1 = (-rh, ya, zc), (rh, ya, zc)
    sh = ['#8b7a66', '#7b6a57', '#9a8872', '#6f604f']
    shingle_slope(p, A, B, R0, R1, 8, sh, sw=.19)
    shingle_slope(p, Cc, D, R1, R0, 8, sh, sw=.19)
    shingle_slope(p, B, Cc, R1, R1, 8, sh, sw=.19)
    shingle_slope(p, D, A, R0, R0, 8, sh, sw=.19)
    for pts in ((A, B, R1, R0), (Cc, D, R0, R1), (B, Cc, R1), (D, A, R0)):      # underside boards
        poly(p, [(q[0], q[1] - .025, q[2]) for q in pts], '#8a745c', face=(0, -1, 0), layer='boards')
    for a, b in ((A, B), (B, Cc), (Cc, D), (D, A)):
        beam(p, (a[0], ye - .035, a[2]), (b[0], ye - .035, b[2]), .035, .085, C2, **T)
    for a, b in ((A, R0), (B, R1), (Cc, R1), (D, R0), (R0, R1)):
        p.tube([(a[0], a[1] + .035, a[2]), (b[0], b[1] + .03, b[2])], .032, '#6d5d4a', seg=5, layer='shingle')
    # loose ladder to the gallery
    for x in (-.24, .24):
        beam(p, (x, .02, 1.56), (x, 2.15, 1.22), .05, .09, C2, **T)
    for i in range(7):
        t = (i + 1) / 8
        beam(p, (-.27, .02 + 2.13 * t, 1.56 - .34 * t), (.27, .02 + 2.13 * t, 1.56 - .34 * t), .07, .03, C, **T)

def crt_hay_store(p):
    """hay barn: stone footing, timber frame with vertical boards, gable with air slats, open leaf, straw spilling"""
    r = p.rng; T = dict(tint=1, **TIMBER)
    hw, zb, zf = 1.36, -1.24, .98
    ye = 2.12; yr = 2.88
    for side, (a, b) in enumerate((((-hw, zf), (hw, zf)), ((hw, zf), (hw, zb)), ((hw, zb), (-hw, zb)), ((-hw, zb), (-hw, zf)))):
        a3, b3 = np.array((a[0], 0, a[1])), np.array((b[0], 0, b[1]))
        L = float(np.linalg.norm(b3 - a3)); d = (b3 - a3) / L
        ry = math.degrees(math.atan2(-d[2], d[0]))
        with p.at(tuple((a3 + b3) / 2), ry=ry):
            x = -L / 2
            while x < L / 2 - .02:                              # footing
                w = min(r.uniform(.38, .66), L / 2 - x)
                if L / 2 - (x + w) < .18: w = L / 2 - x
                if not (side == 0 and -.65 < x + w / 2 < .65):
                    rock(p, (x + w / 2, .13, 0), (w - .012, .27, .24), r.choice(['#a29580', '#8f8371', '#b0a28a']), jit=.14, layer='rock')
                x += w
            n = int(round(L / .2)); pw = L / n
            for i in range(n):
                x = -L / 2 + (i + .5) * pw
                if side == 0 and abs(x) < .68: continue
                p.box(x, .24, r.uniform(-.006, .006), pw - .004, ye - .24, .045, mul(PAINT, r.uniform(.72, .98)), bevel=0, skip='yY', **W)
            if side == 0:
                for i in range(7):
                    x = -.60 + i * .2
                    p.box(x, 1.82, 0, .19, ye - 1.82, .045, mul(PAINT, r.uniform(.72, .98)), bevel=.008, **W)
        beam(p, (a[0], 0, a[1]), (a[0], ye + .04, a[1]), .14, .14, '#c6b7a2', **T)
        beam(p, (a[0], ye, a[1]), (b[0], ye, b[1]), .12, .11, '#c6b7a2', **T)
    beam(p, (hw, .28, zf), (hw, ye, zf - .9), .05, .09, '#c6b7a2', **T)
    for s in (-1, 1): beam(p, (s * .71, 0, zf), (s * .71, 1.84, zf), .11, .11, '#c6b7a2', **T)
    beam(p, (-.76, 1.82, zf + .005), (.76, 1.82, zf + .005), .13, .10, '#c6b7a2', **T)
    # gables: boards in front with air gaps, closed behind
    for z, gap in ((zf, .085), (zb, .012)):
        n = 15
        for i in range(n):
            x = -hw + (i + .5) * 2 * hw / n; w = 2 * hw / n - gap
            t0 = ye + (yr - ye) * (1 - (abs(x) + w / 2) / hw); t1 = ye + (yr - ye) * (1 - max(0, abs(x) - w / 2) / hw)
            tl, tr = (t1, t0) if x > 0 else (t0, t1)
            if max(tl, tr) < ye + .08: continue
            p.extrude([(x - w / 2, ye + .04), (x + w / 2, ye + .04), (x + w / 2, max(ye + .05, tr)), (x - w / 2, max(ye + .05, tl))], .035,
                      mul(PAINT, r.uniform(.7, .95)), z=z, **W)
    # roof
    ex = 1.52; y0 = ye + .02; top = 3.0
    y_eave = y0 - .02; zr0, zr1 = -1.34, 1.14
    sh = ['#8d7b63', '#7b6a55', '#9b8a71', '#6e5f4d']
    shingle_slope(p, (ex, y_eave, zr1), (ex, y_eave, zr0), (0, top - .05, zr1), (0, top - .05, zr0), 7, sh, sw=.30)
    shingle_slope(p, (-ex, y_eave, zr0), (-ex, y_eave, zr1), (0, top - .05, zr0), (0, top - .05, zr1), 7, sh, sw=.30)
    for s in (-1, 1):
        poly(p, [(s * ex, y_eave - .03, zr0), (s * ex, y_eave - .03, zr1), (0, top - .08, zr1), (0, top - .08, zr0)], '#86715a', face=(-s, -1, 0), layer='boards')
        for z in (zr0, zr1):
            beam(p, (s * ex, y_eave - .01, z), (0, top - .045, z), .045, .10, '#c6b7a2', **T)
        beam(p, (s * ex, y_eave - .015, zr0), (s * ex, y_eave - .015, zr1), .04, .06, '#c6b7a2', **T)
    p.tube([(0, top - .025, zr0 - .02), (0, top - .025, zr1 + .02)], .05, '#6d5d4a', seg=6, layer='shingle')
    # open leaf swung outward on the left, braced
    with p.at((-.66, 0, zf + .04), ry=-28):
        leaf_door(p, 0, .66, .05, lambda x: 1.74, 0, 4, .04, '#d9d0c4', tint=1, **TIMBER)
        for y in (.35, 1.45):
            beam(p, (.03, y, .035), (.63, y, .035), .03, .10, '#c6b7a2', **T)
            strap(p, 0, .40, y, .052, h=.045, studs=3)
        beam(p, (.07, .42, .033), (.60, 1.38, .033), .028, .09, '#c6b7a2', **T)
    # hay: a heap filling the doorway and a little spilling out
    def heap(cx, cz, rx, h, rz, n, m, col):
        ph = r.uniform(0, 9)
        def fn(u, v):
            a = u * TAU
            rr = (1 - v ** 2.2)
            k = 1 + .16 * math.sin(5 * a + ph + 9 * v) + .1 * math.sin(11 * a - 17 * v)
            return (cx + math.sin(a) * rx * rr * k, h * (v ** .8) * (1 + .09 * math.sin(7 * a + 13 * v + ph)) + .005, cz + math.cos(a) * rz * rr * k)
        surface(p, fn, n, m, col, closed=True, layer='straw')
    heap(.12, .52, .92, 1.22, .55, 16, 5, '#c8a860')
    heap(.28, .98, .46, .28, .27, 12, 3, '#cfb26c')
    for i in range(44):                                   # loose stalks
        x = r.uniform(-.45, .85); z = r.uniform(.9, 1.28) if i < 22 else r.uniform(.72, .98)
        y = .012 if i < 22 else r.uniform(.15, .95) * max(0, 1 - ((x - .12) / .9) ** 2) + .1
        a = r.uniform(0, TAU); l = r.uniform(.08, .2)
        p.leaf((x, y, z), (math.cos(a) * l, r.uniform(-.03, .07), math.sin(a) * l), (0, 1, 0), l, .012, r.choice(['#d8bd7a', '#bd9e58', '#e0c98c']))
    p.box(0, 0, zf, 1.30, .08, .18, '#a89a82', layer='ashlar', bevel=.02)

def crt_coop_hen(p):
    """plank hen house on short legs: single pitch board roof, pop hole with cleated ramp, slatted window, nest box"""
    r = p.rng; T = dict(tint=1, **TIMBER)
    x0, x1, z0, z1 = -.66, .50, -.46, .30
    yb = .22; yf, yk = 1.02, .86
    for x in (x0, x1):
        for z, h in ((z1, yf), (z0, yk)):
            beam(p, (x, 0, z), (x, h, z), .07, .07, '#c2b39d', **T)
    def top(z): return yk + (yf - yk) * (z - z0) / (z1 - z0)
    p.box((x0 + x1) / 2, yb - .045, (z0 + z1) / 2, x1 - x0 + .04, .045, z1 - z0 + .04, '#c2b39d', **T)
    n = 8; pw = (x1 - x0) / n
    for i in range(n):
        x = x0 + (i + .5) * pw
        for z, h in ((z1, yf - .01), (z0, yk - .01)):
            front = z == z1
            if front and -.44 < x < -.14:                      # above the pop hole
                p.box(x, .56, z, pw - .009, h - .56, .028, mul(PAINT, r.uniform(.75, 1)), bevel=0, skip='yY', **W); continue
            if front and 0 < x < .36:
                p.box(x, yb, z, pw - .009, .36, .028, mul(PAINT, r.uniform(.75, 1)), bevel=0, skip='yY', **W)
                p.box(x, .80, z, pw - .009, h - .80, .028, mul(PAINT, r.uniform(.75, 1)), bevel=0, skip='yY', **W); continue
            p.box(x, yb, z + r.uniform(-.004, .004), pw - .009, h - yb, .028, mul(PAINT, r.uniform(.75, 1)), bevel=0, skip='yY', **W)
    for x in (x0, x1):
        m = 5; pd = (z1 - z0) / m
        for i in range(m):
            a, b = z0 + i * pd + .004, z0 + (i + 1) * pd - .004
            col = mul(PAINT, r.uniform(.72, .95))
            for dx, sg in ((-.014, -1), (.014, 1)):
                poly(p, [(x + dx, yb, a), (x + dx, yb, b), (x + dx, top(b), b), (x + dx, top(a), a)], col, face=(sg, 0, 0), **W)
    # dark inside of the hole, its frame and the window bars
    poly(p, [(-.45, yb, z1 - .03), (-.13, yb, z1 - .03), (-.13, .57, z1 - .03), (-.45, .57, z1 - .03)], '#181009', face=(0, 0, 1), ao=False)
    for x in (-.43, -.15): p.box(x, yb, z1 + .022, .045, .36, .025, '#b5a48c', **T)
    p.box(-.29, .56, z1 + .022, .33, .045, .025, '#b5a48c', **T)
    poly(p, [(-.01, .58, z1 - .03), (.37, .58, z1 - .03), (.37, .80, z1 - .03), (-.01, .80, z1 - .03)], '#1d150e', face=(0, 0, 1), ao=False)
    for i in range(4): p.box(.045 + i * .09, .575, z1, .022, .23, .02, '#c9b9a0', bevel=.004, **T)
    for y in (.565, .80): p.box(.18, y, z1 + .022, .43, .035, .025, '#b5a48c', **T)
    # ramp
    a, b = np.array((-.29, yb - .01, z1 + .02)), np.array((-.29, .012, z1 + .29))
    beam(p, a, b, .24, .022, '#cdbfa9', **T)
    for i in range(4):
        q = a + (b - a) * (i + .6) / 4.4
        beam(p, (q[0] - .12, q[1] + .02, q[2]), (q[0] + .12, q[1] + .02, q[2]), .025, .018, '#b09d84', **T)
    for z, h in ((z1, yf), (z0, yk)): beam(p, (x0 - .04, h + .012, z), (x1 + .04, h + .012, z), .06, .075, '#b5a48c', **T)
    for x in (x0, x1): beam(p, (x, yk + .005, z0), (x, yf + .005, z1), .05, .065, '#b5a48c', **T)
    # nest box on the right
    p.box(.64, .42, -.08, .26, .30, .52, '#cdbfa9', **T)
    with p.at((.64, .735, -.08), rz=-22):
        p.box(.01, 0, 0, .32, .028, .58, '#8c7760', bevel=.007, layer='boards')
    # roof: overlapping boards down the slope (high at the front)
    ang = math.degrees(math.atan2(yf - yk, z1 - z0))
    m = 8; pw = 1.42 / m
    for i in range(m):
        x = -.79 + (i + .5) * pw
        with p.at((x, (yf + yk) / 2 + .045 + (i % 2) * .018, (z0 + z1) / 2), rx=-ang):
            p.box(0, 0, r.uniform(-.012, .012), pw + .022, .024, 1.04, mul('#8d7962', r.uniform(.82, 1.12)), bevel=.007, layer='boards')
    for x, z in ((-.45, .10), (.28, -.20)): rock(p, (x, top(z) + .11, z), (.17, .09, .14), '#8f8676', jit=.3, layer='rock')

def crt_outhouse(p):
    """board privy on a stone footing: plank door with vent slits, single pitch roof"""
    r = p.rng; T = dict(tint=1, **TIMBER)
    hw = .45; z0, z1 = -.50, .42; yb = .14; yf, yk = 1.90, 1.68
    for x in (-hw + .1, 0, hw - .1):
        for z in (z0 + .06, z1 - .06): rock(p, (x * 1.15, .075, z), (.27, .16, .24), r.choice(['#9b8f7b', '#897e6c']), jit=.16, layer='rock')
    top = lambda z: yk + (yf - yk) * (z - z0) / (z1 - z0)
    for x in (-hw, hw):
        for z in (z0, z1): beam(p, (x, yb, z), (x, top(z), z), .07, .07, '#c0b09a', **T)
    p.box(0, yb, (z0 + z1) / 2, 2 * hw + .06, .05, z1 - z0 + .06, '#c0b09a', **T)
    n = 5
    for side in (-1, 1):
        pd = (z1 - z0) / n
        for i in range(n):
            a, b = z0 + i * pd + .005, z0 + (i + 1) * pd - .005
            col = mul(PAINT, r.uniform(.72, .96))
            for dx, sg in ((-.012, -1), (.012, 1)):
                x = side * hw + dx
                poly(p, [(x, yb, a), (x, yb, b), (x, top(b), b), (x, top(a), a)], col, face=(sg, 0, 0), **W)
    pw = 2 * hw / 5
    for i in range(5):
        x = -hw + (i + .5) * pw
        p.box(x, yb, z0, pw - .01, yk - yb, .025, mul(PAINT, r.uniform(.72, .96)), bevel=0, skip='yY', **W)
        p.box(x, 1.72, z1, pw - .01, yf - 1.72 - .01, .025, mul(PAINT, r.uniform(.72, .96)), bevel=0, skip='yY', **W)
    for x in (-.36, .36): p.box(x, yb, z1, .12, 1.58, .03, mul(PAINT, .86), **W)
    beam(p, (-.42, 1.72, z1 + .02), (.42, 1.72, z1 + .02), .05, .08, '#c0b09a', **T)
    poly(p, [(-.31, yb, z1 - .05), (.31, yb, z1 - .05), (.31, 1.70, z1 - .05), (-.31, 1.70, z1 - .05)], '#140e09', face=(0, 0, 1), ao=False)
    leaf_door(p, -.295, .295, .22, lambda x: 1.655, z1 + .012, 4, .032, '#d8cec1', tint=1, **TIMBER)
    for y in (.45, 1.38):
        beam(p, (-.28, y, z1 + .038), (.28, y, z1 + .038), .022, .09, '#c0b09a', **T)
        strap(p, -.30, .06, y, z1 + .05, h=.04, studs=3)
    beam(p, (-.25, .51, z1 + .036), (.25, 1.32, z1 + .036), .02, .08, '#c0b09a', **T)
    for x in (-.07, 0, .07): p.box(x, 1.48, z1 + .027, .028, .12, .006, '#140e09', bevel=0, skip='z', ao=False)
    p.box(.22, .95, z1 + .045, .028, .11, .035, IRON, layer='metal')
    for z, h in ((z1, yf), (z0, yk)): beam(p, (-hw - .04, h + .01, z), (hw + .04, h + .01, z), .06, .08, '#b5a48c', **T)
    for x in (-hw, hw): beam(p, (x, yk, z0), (x, yf, z1), .05, .07, '#b5a48c', **T)
    ang = math.degrees(math.atan2(yf - yk, z1 - z0))
    for i in range(6):
        x = -.51 + (i + .5) * 1.02 / 6
        with p.at((x, (yf + yk) / 2 + .045 + (i % 2) * .018, (z0 + z1) / 2), rx=-ang):
            p.box(0, 0, r.uniform(-.015, .015), 1.02 / 6 + .022, .025, 1.08, mul('#857159', r.uniform(.82, 1.14)), bevel=.007, layer='boards')
    rock(p, (0, .065, .52), (.55, .13, .18), '#a89d89', jit=.14, layer='rock')

def crt_tent_black(p):
    """yoruk goat hair tent: sagging ridge on poles, walls of woven strips, front flap raised on poles, ropes"""
    r = p.rng
    hair = ['#453b34', '#54473d', '#3a322c', '#615245']
    X = 2.55; zb, zr, zf = -1.55, -.15, 1.05
    ridge = lambda x: 2.12 - .16 * math.sin(math.pi * ((x + X) / (2 * X) * 3) % math.pi) - .10 * (abs(x) / X) ** 3
    eb = lambda x: 1.02 - .10 * abs(math.sin(math.pi * (x + X) / X))
    ef = lambda x: 1.42 - .12 * abs(math.sin(math.pi * (x + X) / (X * 2 / 3)))
    stripe = lambda j: hexc(hair[(0, 1, 0, 2, 3, 0, 1, 2)[j % 8]])
    def panel(fa, fb, n, sag, col, nv=2):
        """cloth strip between two curves of x"""
        def fn(u, v):
            x = -X + 2 * X * u
            a, b = np.array(fa(x)), np.array(fb(x))
            q = a + (b - a) * v
            q[1] -= sag * math.sin(math.pi * v)
            return q
        surface(p, fn, n, nv, col, two=.012, layer='cloth')
    def band(fa, fb, strips, sag, n=12):
        for j in range(strips):
            t0, t1 = j / strips, (j + 1) / strips
            def mk(t, fa=fa, fb=fb):
                def g(x):
                    a, b = np.array(fa(x)), np.array(fb(x)); q = a + (b - a) * t
                    q[1] -= sag * math.sin(math.pi * t); return q
                return g
            panel(mk(t0), mk(t1), n, 0, stripe(j), 1)
    R = lambda x: (x, ridge(x), zr)
    B = lambda x: (x, eb(x), zb)
    F = lambda x: (x, ef(x), zf)
    band(B, R, 4, .10)
    band(R, F, 4, .09)
    band(lambda x: (x * 1.06, .015, zb - .28), B, 3, .0, 9)            # back wall
    for s in (-1, 1):                                                    # end walls
        x = s * X
        top = [(zb, eb(x)), ((zb + zr) / 2, (eb(x) + ridge(x)) / 2 - .09), (zr, ridge(x)), ((zr + zf) / 2, (ridge(x) + ef(x)) / 2 - .08), (zf, ef(x))]
        for i in range(len(top) - 1):
            (za, ya), (zz, yz) = top[i], top[i + 1]
            pts = [(x + s * .10, .015, za - (.2 if i == 0 else 0)), (x + s * .10, .015, zz + (.15 if i == 3 else 0)), (x, yz, zz), (x, ya, za)]
            col = stripe(i * 3)
            poly(p, pts, col, face=(s, 0, 0), layer='cloth')
            poly(p, [(q[0] - s * .012, q[1], q[2]) for q in pts], col, face=(-s, 0, 0), layer='cloth')
    # woven hem band under the front edge
    def hem(u, v):
        x = -X + 2 * X * u
        return (x, ef(x) - .17 * v + .004 * math.sin(40 * u), zf + .015 + .02 * v)
    surface(p, hem, 24, 1, lambda u, v: hexc('#7a3326' if int(u * 24) % 2 else '#4a3b2c'), flip=True, two=.008, layer='cloth')
    for i in range(36):
        x = -X + (i + .5) * 2 * X / 36
        poly(p, [(x - .028, ef(x) - .165, zf + .037), (x + .028, ef(x) - .165, zf + .037), (x, ef(x) - .26, zf + .04)],
             '#9a7c52' if i % 3 else '#8a3a2a', face=(0, 0, 1), layer='cloth')
        poly(p, [(x - .028, ef(x) - .165, zf + .032), (x + .028, ef(x) - .165, zf + .032), (x, ef(x) - .26, zf + .035)],
             '#6b5538', face=(0, 0, -1), layer='cloth')
    for x in (-X + .03, -.85, .85, X - .03):
        beam(p, (x, 0, zf - .04), (x, ef(x) + .02, zf - .02), .055, .055, '#7a5c3c', **TIMBER)
        beam(p, (x, 0, zr), (x, ridge(x) - .03, zr), .07, .07, '#6b4f34', **TIMBER)
        # guy ropes and pegs
        for z, y, zz in ((zf, ef(x), 1.92), (zb, eb(x), -1.97)):
            end = (x * 1.14, .04, zz)
            p.tube([(x, y - .01, z), end], .011, '#8d7a58', seg=4, caps=False)
            beam(p, (end[0], 0, end[2] + (.03 if zz > 0 else -.03)), (end[0], .14, end[2] - (.04 if zz > 0 else -.04)), .04, .04, '#6b4f34', **TIMBER)
    for s in (-1, 1):
        for z in (zr,):
            p.tube([(s * X, ridge(s * X), z), (s * 2.98, .05, z)], .011, '#8d7a58', seg=4, caps=False)
            beam(p, (s * 2.97, 0, z), (s * 2.93, .15, z), .045, .045, '#6b4f34', **TIMBER)
    # reed screen along the lower front, one half
    for i in range(46):
        x = -X + .06 + i * .038
        h = .62 + r.uniform(-.02, .02)
        p.box(x, 0, zf - .02, .030, h, .016, mul('#b59a64', r.uniform(.78, 1.12)), bevel=0, skip='yzxX', layer='straw')
        poly(p, [(x - .015, 0, zf - .03), (x + .015, 0, zf - .03), (x + .015, h, zf - .03), (x - .015, h, zf - .03)], '#8d764c', face=(0, 0, -1), layer='straw')
    for y in (.16, .46):
        p.tube([(-X + .04, y, zf), (-X + 1.80, y, zf)], .013, '#6e3a2c', seg=4)
    # floor kilim and bedding inside
    if has_layer('kilim'):
        poly(p, [(-1.9, .02, -1.2), (1.9, .02, -1.2), (1.9, .02, .7), (-1.9, .02, .7)], '#ffffff', face=(0, 1, 0), layer='kilim', flags=SHELTERED)
    else:
        woven(p, lambda x, s: (np.array((x, .02, s - 1.2)), np.array((0, 1.0, 0))), -1.9, 1.9, 0, 1.9, two=0, flags=SHELTERED, seg=1, step=9)
    for i, c in enumerate(('#8c3228', '#c2a878', '#34506a')):
        cushion(p, (1.45, .14 + i * .2, -1.0), 1.2 - i * .08, .2, .55, c, nv=4, layer='cloth', flags=SHELTERED)
    for x, c in ((-1.5, '#a89066'), (-1.05, '#9a835c')):
        with p.at((x, 0, -1.05)): sack_body(p, .22, .55, c, seg=8)

def crt_beehive(p):
    """two hollow log hives (kara kovan) lying on a plank stand under a board and stone cover"""
    r = p.rng
    for x in (-.37, .37):
        for z in (-.19, .19):
            beam(p, (x, 0, z), (x * .97, .36, z), .065, .065, '#6a4a30', **TIMBER)
    for z in (-.19, .19): beam(p, (-.43, .37, z), (.43, .37, z), .07, .06, '#7a5a3c', **TIMBER)
    for x, y in ((-.215, .555), (.215, .545), (0.0, .875)):
        rr = .155 if y < .8 else .14
        L = .54 if y < .8 else .50
        with p.at((x, y if y < .8 else .835, 0), rx=90):
            revolve(p, [(rr * .96, -L / 2), (rr * 1.03, -L * .3), (rr, L * .05), (rr * 1.05, L * .3), (rr * .97, L / 2)],
                    lambda u, v: mul('#6b5440', 1 + .12 * math.sin(u * 40) - .08 * (v == .5)), seg=14, wob=.045, layer='bark')
        yy = y if y < .8 else .835
        for s in (-1, 1):
            z = s * (L / 2 - .012)
            ang = [i * TAU / 14 for i in range(14)]
            rim = [(x + math.sin(a) * rr * .98, yy + math.cos(a) * rr * .98, s * L / 2) for a in ang]
            inr = [(x + math.sin(a) * rr * .74, yy + math.cos(a) * rr * .74, s * L / 2) for a in ang]
            for i in range(14):
                j = (i + 1) % 14
                poly(p, [rim[i], rim[j], inr[j], inr[i]], mul('#a8875c', r.uniform(.85, 1.05)), face=(0, 0, s), layer='wood')
            poly(p, [(q[0], q[1], z) for q in inr], '#8a7258', face=(0, 0, s), layer='boards')
            if s > 0:
                for i in range(3):
                    disc_pts = [(x + (i - 1) * .035 + .009 * math.sin(a), yy - rr * .48 + .009 * math.cos(a), z + .002) for a in ang[::2]]
                    poly(p, disc_pts, '#150e08', face=(0, 0, 1), ao=False)
                beam(p, (x - .07, yy - rr * .56, L / 2 - .02), (x + .07, yy - rr * .56, L / 2 - .02), .05, .014, '#9b7a52', **TIMBER)
    for s in (-1, 1):
        with p.at((s * .13, .985, 0), rz=-s * 17):
            p.box(s * .03, -.012, r.uniform(-.015, .015), .34, .026, .60, mul('#7d6a54', r.uniform(.9, 1.1)), bevel=.007, layer='boards')
    rock(p, (.0, 1.02, -.02), (.19, .09, .22), '#8f8676', jit=.3, layer='rock')

# ====================================================================== props
def crt_jar_kup(p):
    """big storage jar: thick rolled rim, rope marks on shoulder and belly"""
    prof = [(0, 0), (.115, 0), (.170, .08), (.228, .20), (.274, .34), (.296, .48), (.292, .57), (.268, .69),
            (.222, .775), (.170, .835), (.146, .865), (.150, .90), (.192, .935), (.195, .975), (.160, 1.0), (.118, .93)]
    def col(u, v):
        j = int(round(v * (len(prof) - 1)))
        k = 1 + .08 * math.sin(u * TAU * 2 + j * .7) * math.sin(j * 1.9) - (.22 if j <= 1 else 0) - (.12 if j == 10 else 0)
        return mul('#a4603f', k)
    revolve(p, prof, col, seg=22, wob=.005, tint=1, layer='tile')
    disc(p, (0, .93, 0), .119, '#24150f', seg=22, ao=False)
    for y, rr in ((.48, .296), (.69, .268)):          # applied rope bands, twisted by the potter's thumb
        p.tube([((rr - .002) * math.sin(i * TAU / 36), y + .004 * (i % 2), (rr - .002) * math.cos(i * TAU / 36)) for i in range(36)],
               [.0125 if i % 2 else .009 for i in range(36)], '#96532f', seg=3, closed=True, tint=1, layer='tile')

def crt_jar_testi(p):
    """water jug: round belly, narrow neck, flared lip, strap handle"""
    prof = [(0, 0), (.058, 0), (.062, .018), (.096, .065), (.112, .125), (.106, .18), (.078, .23), (.038, .268), (.031, .31),
            (.033, .345), (.052, .385), (.049, .398), (.030, .392), (.025, .35)]
    def col(u, v):
        j = int(round(v * (len(prof) - 1)))
        return mul('#b06c45', 1 - (.2 if j in (5, 7) else 0) - (.18 if j <= 2 else 0) + .05 * math.sin(u * TAU * 3 + j))
    revolve(p, prof, col, seg=18, wob=.012, tint=1, layer='tile')
    disc(p, (0, .35, 0), .026, '#25160f', seg=18, ao=False)
    p.tube([(.028, .322, 0), (.056, .343, 0), (.085, .340, 0), (.105, .317, 0), (.114, .283, 0), (.114, .244, 0), (.104, .212, 0), (.088, .188, 0)], [.013, .014, .0145, .0145, .014, .0135, .0135, .015], '#a5633f', seg=6, tint=1, layer='tile')

def crt_barrel(p):
    """coopered cask standing on end: separate staves, iron hoops, sunk head"""
    r = p.rng
    prof = [(.315, 0), (.368, .22), (.392, .50), (.368, .78), (.315, 1.0)]
    n = 18
    for i in range(n):
        a0 = i * TAU / n; a1 = (i + 1) * TAU / n; am = (a0 + a1) / 2
        col = mul(PAINT, r.uniform(.72, 1.0))
        P, N, UV, T = [], [], [], []
        for j, (rr, y) in enumerate(prof):
            for a in (a0, am, a1):
                k = rr * (1.0 if a != am else 1.012)
                P.append((math.sin(a) * k, y, math.cos(a) * k)); N.append(norm((math.sin(a), (j - 2) * .12, math.cos(a)))); UV.append((y, a * rr))
        for j in range(len(prof) - 1):
            for k in range(2):
                q = j * 3 + k; T += [(q, q + 1, q + 4), (q, q + 4, q + 3)]
        p.add(P, N, UV, T, col, **W)
        q = lambda a, rr, y: (math.sin(a) * rr, y, math.cos(a) * rr)
        poly(p, [q(a0, .315, 1.0), q(a1, .315, 1.0), q(a1, .275, 1.0), q(a0, .275, 1.0)], mul(col, 1.05), face=(0, 1, 0), **W)
        poly(p, [q(a0, .275, 1.0), q(a1, .275, 1.0), q(a1, .272, .955), q(a0, .272, .955)], mul(col, .85), face=(-math.sin(am), 0, -math.cos(am)), **W)
    disc(p, (0, .951, 0), .274, '#241810', seg=n, ao=False)
    for x in range(5):                                        # head boards
        a, b = -.275 + x * .11 + .004, -.275 + (x + 1) * .11 - .004
        za, zb_ = math.sqrt(max(.001, .275 ** 2 - a * a)), math.sqrt(max(.001, .275 ** 2 - b * b))
        zm = math.sqrt(max(.001, .275 ** 2 - ((a + b) / 2) ** 2))
        poly(p, [(a, .955, -za), (a, .955, za), ((a + b) / 2, .955, zm), (b, .955, zb_), (b, .955, -zb_), ((a + b) / 2, .955, -zm)],
             mul('#d8cfc2', r.uniform(.78, 1.0)), face=(0, 1, 0), **W)
    for y, rr in ((.07, .335), (.23, .372), (.76, .374), (.93, .337)):
        with p.at((0, y, 0)):
            p.lathe([(rr - .006, -.028), (rr + .010, -.022), (rr + .010, .022), (rr - .006, .028)], '#46403a', seg=n, layer='metal')
    with p.at((0, .47, .39), rx=90):
        p.lathe([(.032, 0), (.028, .02), (0, .02)], '#b8a78c', seg=8, **W)

def sack_body(p, rad, h, c, seg=14):
    r = p.rng; ph = r.uniform(0, 9)
    prof = [(0, 0), (.86, .004), (1.08, .07), (1.06, .22), (.96, .40), (.88, .58), (.74, .72), (.52, .80), (.34, .85), (.40, .93), (.48, 1.0), (.18, .97), (0, .95)]
    def fn(u, v):
        j = int(round(v * (len(prof) - 1))); rr, y = prof[j]; a = u * TAU
        fold = .12 if rr < .6 else .06
        k = 1 + fold * math.sin(a * 5 + ph + j * .9) + .5 * fold * math.sin(a * 3 - j * 2.1)
        k *= 1 + .06 * math.cos(a * 4) * (1 < j < 6)
        lean = .07 * y * y
        return (math.sin(a) * rr * rad * k + lean * h * .4, y * h * (1 + (.04 * math.sin(a * 3 + ph) if j > 8 else 0)), math.cos(a) * rr * rad * .86 * k)
    surface(p, fn, seg, len(prof) - 1, c, closed=True, layer='cloth')

def crt_sack(p):
    """open burlap grain sack, mouth rolled down, heaped with wheat and a wooden scoop"""
    r = p.rng; rad, h = .205, .70; ph = r.uniform(0, 9); seg = 24
    #        radius factor, height
    prof = [(0, 0), (.84, .003), (1.10, .045), (1.15, .13), (1.07, .22), (1.10, .33), (1.00, .46), (.99, .60), (.93, .72), (.86, .82), (.88, .875)]
    def shape(u, j):
        rr, y = prof[j]; a = u * TAU
        k = 1 + .050 * math.sin(a * 4 + ph + j * 1.3) + .032 * math.sin(a * 7 - j * 2.2) + .025 * math.sin(a * 2 + j * .7)
        if j in (4, 6): k -= .05 * max(0, math.sin(a * 3 + ph + j))             # slump creases
        k *= 1 + .09 * abs(math.sin(a)) ** 8 * (j < 4)                          # the two stitched bottom ears
        sag = .016 * math.sin(a * 3 + ph) * (j > 7)
        return (math.sin(a) * rr * rad * k, y * h + sag, math.cos(a) * rr * rad * .90 * k)
    def col(u, v):
        j = int(round(v * (len(prof) - 1))); i = int(round(u * seg)) % seg
        k = 1 - .22 * (j <= 2) + .09 * math.sin(i * 2.7 + j * 1.9) - .12 * (j in (4, 6)) * (math.sin(u * TAU * 3 + ph + j) > 0)
        return mul('#99794c', k * (.62 if i == 6 else 1))                      # dark column: the sewn seam
    surface(p, lambda u, v: shape(u, int(round(v * (len(prof) - 1)))), seg, len(prof) - 1, col, closed=True, layer='cloth')
    # rolled collar
    top = [shape(i / seg, len(prof) - 1) for i in range(seg)]
    p.tube([(x * 1.03, y + .012, z * 1.03) for x, y, z in top], .030, '#b29363', seg=6, closed=True, layer='cloth')
    def inner(u, v):
        x, y, z = shape(u, len(prof) - 1)
        k = [.93, .86][int(round(v))]
        return (x * k, y + .02 - .09 * v, z * k)
    surface(p, inner, seg, 1, '#6e5533', closed=True, flip=True, layer='cloth')
    def wheat(u, v):
        x, y, z = shape(u, len(prof) - 1)
        k = .9 * (1 - v)
        return (x * k, h * .835 + .055 * v ** .7 + .006 * math.sin(u * 31 + v * 9) * (v < .9), z * k)
    surface(p, wheat, 14, 3, lambda u, v: mul('#c9a04c', 1 + .12 * math.sin(u * 53 + v * 17)), closed=True, layer='straw')
    for i in range(16):
        a = r.uniform(0, TAU); d = math.sqrt(r.random()) * .13
        rock(p, (math.sin(a) * d, h * .875 - d * .12, math.cos(a) * d * .9), (.017, .011, .012), r.choice(['#d8b45c', '#b98f3e']), jit=.3, bevel=0, ry=r.uniform(0, 180))
    with p.at((.045, h * .875, .02), rz=-38, rx=12):
        p.lathe([(.016, .0), (.014, .10), (.022, .112), (.017, .13), (0, .134)], '#7a5332', seg=8, layer='wood')
    for i in range(22):                       # spilled grain
        a = r.uniform(-1.0, 1.1); d = r.uniform(1.12, 1.19)
        rock(p, (math.sin(a) * rad * d, .006, math.cos(a) * rad * d * .9), (.018, .011, .012), r.choice(['#d8b45c', '#b98f3e']), jit=.3, bevel=0, ry=r.uniform(0, 180))

def fruit(p, c, rad, col, sq=.9, seg=8):
    """apple: broad shoulders, dimple with a stem"""
    x, y, z = c
    prof = [(0, -.9), (.75, -.72), (1.0, .08), (.86, .66), (.45, .90), (0, .70)]
    with p.at((x, y, z), rz=p.rng.uniform(-28, 28), rx=p.rng.uniform(-28, 28)):
        revolve(p, [(a * rad, b * rad * sq) for a, b in prof], lambda u, v: mul(col, 1 + .14 * math.sin(u * TAU + v * 2) - .1 * (v < .2)), seg=seg)
        p.tube([(0, .62 * rad * sq, 0), (.006, 1.18 * rad * sq, .003)], .0028, '#5a4024', seg=3, caps=False)

def crt_basket(p):
    """withy basket, woven row by row round upright stakes, bowed handle, filled with apples and quinces"""
    r = p.rng
    base = lambda y: .132 + .083 * math.sin(min(1, y / .215) * math.pi / 2) ** .9
    n = 24; rows = 6
    for j in range(rows):
        y = .018 + j * .035
        pts = []
        for i in range(n):
            a = i * TAU / n
            rr = base(y) + ((.008 if (i // 2 + j) % 2 else -.010) if i % 2 == 0 else -.001)
            pts.append((rr * math.sin(a), y + .003 * math.sin(a * 5 + j), rr * math.cos(a)))
        p.tube(pts, .0175, mul(['#b08b52', '#9a7641', '#c19c62'][j % 3], 1 + r.uniform(-.08, .08)), seg=4, closed=True, layer='wood')
    for i in range(12):
        a = i * TAU / 12
        p.tube([((base(y) + .001) * math.sin(a), y, (base(y) + .001) * math.cos(a)) for y in (.0, .08, .218)], .0092, '#7a5529', seg=4, caps=False, layer='wood')
    def inner(u, v):
        a = u * TAU; y = [.02, .12, .215][int(round(v * 2))]; rr = base(y) - .012
        return (rr * math.sin(a), y, rr * math.cos(a))
    surface(p, inner, 16, 2, '#6f5230', closed=True, flip=True, layer='straw')
    disc(p, (0, .006, 0), .13, '#7d5d34', seg=14, layer='straw')
    def twist(path, rad, k):
        for s in (0, math.pi):
            p.tube([(q[0] + math.cos(s + i * 1.9) * k * (q[0] / .22), q[1] + math.sin(s + i * 1.9) * k, q[2] + math.cos(s + i * 1.9) * k * (q[2] / .22)) for i, q in enumerate(path)],
                   rad, '#a27c45', seg=4, closed=len(path) >= 20, layer='wood')
    twist([(.212 * math.sin(i * TAU / 20), .221, .212 * math.cos(i * TAU / 20)) for i in range(20)], .012, .007)
    hp = [(-.21 * math.cos(t * math.pi / 14), .20 + .148 * math.sin(t * math.pi / 14) ** .75, 0) for t in range(15)]
    for s in (-1, 1):
        p.tube([(q[0], q[1] + s * .007 * math.cos(i * 1.5), q[2] + .007 * math.sin(i * 1.5) * s) for i, q in enumerate(hp)], .0085, '#96713e', seg=4, layer='wood')
    disc(p, (0, .14, 0), .185, '#4d3a22', seg=14, layer='straw')
    for i in range(9):
        a = i * TAU / 8; d = .122 if i < 8 else 0
        col = ['#a8332a', '#b5522c', '#cfa62e', '#8d9a3a', '#a8332a', '#cfa62e', '#96322a', '#b0a23a', '#b23c2a'][i]
        fruit(p, (math.sin(a) * d, .186 + (.052 if i == 8 else r.uniform(0, .015)), math.cos(a) * d), r.uniform(.049, .058), col)

def pepper(p, top, length, rad, col, lean):
    """a wrinkled, slightly curled drying pepper: fat shoulder, crooked tail"""
    x, y, z = top
    lx, lz = lean
    k = p.rng.uniform(-.014, .014)
    pts = [(x, y, z), (x + lx * .45, y - length * .2, z + lz * .45), (x + lx * .9 + k * .3, y - length * .55, z + lz * .85), (x + lx + k, y - length, z + lz * .7 - k * .5)]
    p.tube(pts, [rad * .5, rad * 1.12, rad * .75, .0012], col, seg=4, caps=False)

def crt_dry_peppers(p):
    """three thick garlands of red peppers on strings, hung from a short stick. top at y = 0.8"""
    r = p.rng
    log(p, (-.15, .782, 0), (.15, .782, 0), .012, '#6a4a30', seg=6, layer='wood')
    p.tube([(-.11, .782, 0), (0, .80, 0), (.11, .782, 0)], .004, '#b59c70', seg=3)
    cols = ['#a11f0f', '#c02e14', '#7c140c', '#97250f', '#b8481a', '#5e1109']
    for x, end in ((-.098, .10), (.002, .0), (.10, .19)):
        p.tube([(x, .78, 0), (x + r.uniform(-.008, .008), end + .1, 0)], .0045, '#b59c70', seg=3, caps=False)
        y = .755; k = 0
        while y > end + .115:
            a = k * 2.4
            top = (x + .008 * math.cos(a), y, .006 * math.sin(a))
            pepper(p, top, r.uniform(.085, .125), r.uniform(.0145, .0185), r.choice(cols), (.031 * math.cos(a), .019 * math.sin(a)))
            if k % 3 == 0: p.tube([(x, y + .02, 0), top, (top[0], y - .012, top[2])], [.003, .007, .006], '#7a7436', seg=3, caps=False)
            y -= r.uniform(.026, .033); k += 1

def has_layer(name):
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'app', 'data', 'layers.json')
    with open(path, encoding='utf-8') as f: return any(l['name'] == name for l in json.load(f)['layers'])

KILIM = dict(red='#8f3226', blue='#26365c', cream='#cdbb93', brown='#4a2e20', ochre='#b07c2c')
#            share of the length, ground, motif (None = plain stripe), repeats across
BANDS = [(.035, 'brown', None, 0), (.022, 'cream', None, 0), (.07, 'blue', 'cream', 8), (.022, 'ochre', None, 0), (.025, 'brown', None, 0),
         (.21, 'red', 'blue', 3), (.025, 'brown', None, 0), (.022, 'cream', None, 0), (.062, 'ochre', 'brown', 10),
         (.022, 'cream', None, 0), (.025, 'brown', None, 0), (.21, 'red', 'cream', 3), (.025, 'brown', None, 0),
         (.022, 'ochre', None, 0), (.07, 'blue', 'cream', 8), (.022, 'cream', None, 0), (.11, 'brown', None, 0)]

def woven(p, at, x0, x1, s0, s1, two=.006, flags=0, seg=6, step=.1):
    """flat-woven bands with stepped diamonds, on the sheet at(x, s) -> (point, normal); s runs s0..s1 along the warp"""
    total = sum(b[0] for b in BANDS); t = s0
    def patch(pts, col, layer='cloth'):
        P, N = zip(*(at(x, s) for x, s in pts))
        tri = [(0, i, i + 1) for i in range(1, len(pts) - 1)]
        if np.dot(np.cross(P[1] - P[0], P[2] - P[0]), N[0]) < 0: tri = [(a, c, b) for a, b, c in tri]
        p.add(P, N, [(x, s) for x, s in pts], tri, hexc(col), layer=layer, flags=flags, rand=.5)
        if two: p.add([q - n * two for q, n in zip(P, N)], [-n for n in N], [(x, s) for x, s in pts], [(a, c, b) for a, b, c in tri], hexc(col), layer=layer, flags=flags, rand=.5)
    for share, ground, motif, rep in BANDS:
        h = (s1 - s0) * share / total; a, b = t, t + h; t = b
        k = max(1, int(math.ceil(h / step))); cuts = [a + h * i / k for i in range(k + 1)]
        xs = [x0 + (x1 - x0) * i / seg for i in range(seg + 1)]
        if not motif:
            for c0, c1 in zip(cuts, cuts[1:]):
                for xa, xb in zip(xs, xs[1:]): patch([(xa, c0), (xb, c0), (xb, c1), (xa, c1)], KILIM[ground])
            continue
        w = (x1 - x0) / rep; m = (a + b) / 2
        for i in range(rep):
            xa = x0 + i * w; xc = xa + w / 2; xb = xa + w
            L, B, R, T = (xa + w * .06, m), (xc, a + h * .08), (xb - w * .06, m), (xc, b - h * .08)
            g = KILIM[ground]
            patch([(xa, a), (xc, a), B, L], g); patch([(xa, a), L, (xa, m)], g); patch([(xa, m), L, (xa, b)], g)
            patch([L, T, (xc, b), (xa, b)], g)
            patch([(xc, a), (xb, a), R, B], g); patch([(xb, a), (xb, m), R], g); patch([(xb, m), (xb, b), R], g)
            patch([T, R, (xb, b), (xc, b)], g)
            inner = [(xc + (q[0] - xc) * .5, m + (q[1] - m) * .5) for q in (L, B, R, T)]
            for k, (q0, q1) in enumerate(((L, B), (B, R), (R, T), (T, L))):
                patch([q0, q1, inner[(k + 1) % 4], inner[k]], KILIM[motif])
            patch(inner, KILIM['ochre' if motif != 'ochre' and ground != 'ochre' else 'red'])

def drape(p, fn, nu, nv, c, **kw):
    surface(p, fn, nu, nv, c, two=.006, layer=kw.pop('layer', 'cloth'), **kw)

def crt_kilim_hang(p):
    """kilim thrown over a wooden rail on two posts, long side to the front, fringed ends"""
    r = p.rng
    for s in (-1, 1):
        beam(p, (s * .515, 0, 0), (s * .515, .76, 0), .055, .055, WOOD_D, **TIMBER)
        for t in (-1, 1): beam(p, (s * .515, 0, t * .075), (s * .515, .22, 0), .035, .04, WOOD_D, **TIMBER)
    log(p, (-.55, .766, 0), (.55, .766, 0), .023, WOODC, seg=5, layer='wood')
    w = .46
    # v: back hem -> over the rail -> front hem
    path = [(-.070, .36), (-.050, .55), (-.038, .73), (-.026, .787), (0, .798), (.026, .787), (.040, .73), (.052, .50), (.066, .29), (.075, .10)]
    n = len(path) - 1
    def fn(u, v):
        j = int(round(v * n)); z, y = path[j]
        x = -w + 2 * w * u
        hang = min(1, abs(.793 - y) / .3)
        return (x * (1 + .012 * hang * math.sin(9 * v)), y - .012 * hang * math.sin(math.pi * u * 2.0 + 1), z + .018 * hang * math.sin(u * TAU * 2.4 + 1.3) * (1 if j > 4 else -1))
    L = [0]
    for i in range(1, len(path)): L.append(L[-1] + math.dist(path[i], path[i - 1]))
    if has_layer('kilim'):
        drape(p, fn, 8, n, '#ffffff', layer='kilim', flip=True, uvs=lambda u, v: (u * .92 + .04, L[int(round(v * n))] * .9))
    else:
        def point(u, s):
            i = max(0, min(n - 1, next((k for k in range(n) if L[k + 1] >= s), n - 1)))
            v0 = (i + (s - L[i]) / (L[i + 1] - L[i])) / n
            a, b = np.array(fn(u, i / n)), np.array(fn(u, (i + 1) / n))
            return a + (b - a) * (v0 * n - i)
        def at(x, s):
            u = (x + w) / (2 * w)
            q = point(u, s)
            du = point(min(1, u + .02), s) - point(max(0, u - .02), s)
            ds = point(u, min(L[-1], s + .03)) - point(u, max(0, s - .03))
            return q, norm(np.cross(ds, du))
        woven(p, at, -w, w, 0, L[-1])
    for v, sg in ((0.0, -1), (1.0, 1)):
        for i in range(30):
            u = (i + .5) / 30; q = fn(u, v)
            poly(p, [(q[0] - .0065, q[1] + .004, q[2]), (q[0] + .0065, q[1] + .004, q[2]), (q[0] + r.uniform(-.012, .012), q[1] - r.uniform(.05, .075), q[2] + .004 * sg)],
                 '#d8c7a0', face=(0, 0, sg), layer='cloth')

def peg(p, x, y, z):
    p.box(x, y - .035, z + .008, .016, .075, .014, '#b08d5c', bevel=0, skip='z', **TIMBER)

def crt_laundry_line(p):
    """rope between two forked poles: a sheet, a shirt, a flowered salvar (baggy trousers) and a striped towel,
    with real folds hanging from the pegs"""
    r = p.rng
    for s in (-1, 1):
        x = s * 1.44
        p.tube([(x, 0, 0), (x + s * .018, .9, .008), (x, 1.80, 0)], [.040, .033, .029], '#8a6c4a', seg=6, layer='bark')
        for t in (-1, 1): p.tube([(x, 1.78, 0), (x + t * .05, 1.90, 0)], [.022, .014], '#8a6c4a', seg=5, layer='bark')
    line = lambda x: 1.82 - .12 * (1 - (x / 1.44) ** 2)
    p.tube([(-1.44 + i * .24, line(-1.44 + i * .24), 0) for i in range(13)], .006, '#d8d0ba', seg=4, caps=False)
    def fold(u, v, freq, amp, ph):
        """pleats that start at the pegs and open downward, plus a light breeze"""
        return amp * (.18 + .82 * v ** .7) * math.sin(u * freq + ph + v * 1.1) + amp * .35 * math.sin(u * freq * 2.3 - ph + v * 4) * v + .045 * v * v

    # sheet thrown with a short flap behind
    ph = r.uniform(0, 9)
    def sheet(u, v):
        x = -1.30 + .84 * u
        pegs = math.sin(math.pi * u * 2) ** 2
        y = line(x) + .012 - .045 * pegs * max(0, 1 - 3 * v) - (.98 + .03 * math.sin(u * 9)) * v
        return (x + .035 * math.sin(v * 3 + u * 2) * v * (2 * u - 1), y, .010 + fold(u, v, 15, .055, ph) * min(1, v * 6))
    surface(p, sheet, 16, 7, '#dcd8ca', two=.006, flip=True, layer='cloth')
    def flap(u, v):
        x = -1.30 + .84 * u
        return (x, line(x) + .012 - .045 * math.sin(math.pi * u * 2) ** 2 * (1 - v) - .24 * v, -.012 - .02 * v * (1 + math.sin(u * 14 + 1)))
    surface(p, flap, 8, 2, '#d3cec0', two=.005, layer='cloth')
    for x in (-1.27, -.88, -.49): peg(p, x, line(x) + .012, .012)

    # shirt pegged at the shoulders
    cx = .0; blue = '#6f93ac'; ph = r.uniform(0, 9)
    def shirt(u, v):
        t = 2 * u - 1
        hw = .185 - .02 * math.sin(math.pi * v) + .012 * v
        x = cx + t * hw
        neck = max(0, 1 - (t / .34) ** 2)
        y = line(x) - .006 - .075 * neck * max(0, 1 - 6 * v) - .03 * t * t * max(0, 1 - 3 * v) - .66 * v
        return (x, y, .012 + fold(u, v, 9, .022, ph))
    surface(p, shirt, 10, 6, blue, two=.006, flip=True, layer='cloth')
    for s in (-1, 1):
        def sleeve(u, v, s=s):
            top_o = (cx + s * .185, line(cx + s * .185) - .04)
            x0 = top_o[0] + s * .075 * v - s * .085 * (1 - u) * (1 - .35 * v)
            y0 = top_o[1] - .46 * v - .11 * (1 - u) * (1 - v)
            return (x0, y0 + .01, .028 + .02 * math.sin(v * 5 + u * 3 + s) * v + .03 * v * v)
        surface(p, sleeve, 3, 5, mul(blue, .96), two=.005, flip=s > 0, layer='cloth')
    p.tube([(cx - .065, line(cx) - .012, .028), (cx - .035, line(cx) - .075, .030), (cx, line(cx) - .088, .031), (cx + .035, line(cx) - .075, .030), (cx + .065, line(cx) - .012, .028)],
           .009, '#a9c0d0', seg=4, caps=False, layer='cloth')
    for i in range(4): disc_z = .020 + fold(.5, .2 + i * .18, 9, .022, ph); p.box(cx, line(cx) - .006 - .66 * (.2 + i * .18), disc_z + .004, .014, .014, .006, '#e8e4d8', bevel=0, skip='z')
    for x in (-.15, .15): peg(p, x, line(x) + .012, .014)

    # salvar: gathered waist, very wide seat, narrow cuffs
    ph = r.uniform(0, 9)
    def salvar_col(u, v):
        return mul('#73304f', 1 + .09 * math.sin(u * 40 + v * 6) - (.3 if v < .08 else 0))
    def seat(u, v):
        t = 2 * u - 1
        hw = .19 + .055 * math.sin(math.pi / 2 * v)
        x = .60 + t * hw
        return (x, line(x) - .004 - .40 * v - .05 * v * (1 - t * t), .010 + (.030 * math.sin(u * 26 + ph) * (1 - .6 * v) + .012 * math.sin(u * 9) * v))
    surface(p, seat, 14, 4, salvar_col, two=.006, flip=True, layer='cloth')
    for s in (-1, 1):
        def leg(u, v, s=s):
            t = 2 * u - 1
            x0 = .60 + s * (.118 + .028 * v)
            hw = .127 * (1 - v ** 1.6) + .045 * v ** 1.6
            x = x0 + t * hw
            y = line(.60) - .40 - .40 * v - .05 * (1 - abs(x - .60) / .25) * (1 - v)
            y += (line(x) - line(.60)) * (1 - v)
            return (x, y, .012 + .026 * math.sin(u * 11 + ph + s) * (1 - v * .5) + .03 * v * v)
        surface(p, leg, 6, 5, lambda u, v: hexc('#c99a45') if .7 < v < .9 else salvar_col(u * .43, .4 + v * .6), two=.005, flip=True, layer='cloth')
    for x in (.44, .60, .76): peg(p, x, line(x) + .010, .016)

    # towel folded over the line
    ph = r.uniform(0, 9)
    stripes = ('#e2dac6', '#e2dac6', '#a8382a', '#e2dac6', '#e2dac6', '#e2dac6', '#e2dac6', '#2f4a66', '#a8382a', '#e2dac6')
    for side, length in ((1, .56), (-1, .42)):
        def towel(u, v, side=side, length=length):
            x = .99 + .31 * u
            z = side * (.008 + .012 * min(1, v * 8)) + .016 * math.sin(u * 8 + ph) * v
            return (x, line(x) + .012 - length * v, z)
        nv = len(stripes) - 1
        surface(p, towel, 5, nv, lambda u, v, side=side: hexc(stripes[int(round(v * nv))]), two=.005, flip=side > 0, layer='cloth')
    for x in (1.02, 1.27): peg(p, x, line(x) + .016, .022)

def pumpkin(p, x, y, z, rad, h, col, tilt=0, seg=16):
    prof = [(.18, .06), (.66, .0), (.97, .22), (1.0, .50), (.90, .80), (.58, .98), (.20, .93), (0, .86)]
    rib = 8
    def shade(u, v):
        groove = (1 - abs(math.cos(u * math.pi * rib))) ** 2
        return mul(col, 1 - .30 * groove - .12 * max(0, .35 - v) + .06 * math.sin(u * 43 + v * 29))
    with p.at((x, y, z), rz=tilt, ry=p.rng.uniform(0, 90)):
        revolve(p, [(a * rad, b * h) for a, b in prof], shade, seg=seg, rib=rib, ribd=.17, wob=.022)
        p.tube([(0, h * .84, 0), (.006, h * .99, 0), (.022, h * 1.09, .006), (.05, h * 1.11, .014)],
               [rad * .13, rad * .065, rad * .055, rad * .06], '#8d8656', seg=5, layer='bark')

def crt_pumpkins(p):
    """loose heap of pale, flat, ribbed winter squash"""
    pumpkin(p, -.21, 0, -.12, .235, .27, '#c9b78c', seg=24)
    pumpkin(p, .24, 0, -.15, .205, .24, '#c4792f', seg=24)
    pumpkin(p, .03, 0, .18, .165, .21, '#d2c49c', 4, seg=24)
    pumpkin(p, -.30, 0, .21, .14, .17, '#b96a28', -3)
    pumpkin(p, .32, 0, .17, .12, .15, '#c9a25e', 6)
    pumpkin(p, .00, .235, -.12, .14, .17, '#cf8a38', -9)

def crt_cay_set(p):
    """brass samovar with a porcelain teapot on its crown, a copper tray with waisted tea glasses, sugar bowl"""
    r = p.rng; brass = '#bd923c'; dk = '#8a6a2c'; Mt = dict(layer='metal'); white = '#e6e0d2'
    with p.at((-.14, 0, -.03)):
        p.box(0, 0, 0, .19, .022, .19, dk, bevel=.008, **Mt)
        p.lathe([(.086, .022), (.082, .034), (.05, .052), (.04, .078), (.062, .098), (.07, .106)], brass, seg=14, smooth_angle=55, **Mt)
        body = [(.07, .106), (.108, .124), (.127, .165), (.131, .21), (.122, .265), (.103, .305), (.092, .322)]
        revolve(p, body, lambda u, v: mul(brass, 1 + .10 * math.cos(u * TAU * 8) - .08 * (v < .2)), seg=24, rib=8, ribd=.05, **Mt)
        p.lathe([(.092, .322), (.108, .33), (.108, .342), (.09, .35), (.07, .366), (.042, .372), (.034, .39), (.036, .41), (.056, .418), (.052, .424), (0, .424)],
                brass, seg=14, smooth_angle=45, **Mt)
        for y, rr in ((.124, .109), (.305, .104)): ring(p, (0, 0), rr, y, dk, t=.0055, n=18, seg=4, **Mt)
        p.lathe([(0, .424), (.038, .425), (.062, .442), (.073, .466), (.068, .492), (.048, .508), (.028, .512), (.03, .518), (.022, .53), (.008, .535), (.012, .544), (0, .55)],
                white, seg=14, smooth_angle=55)
        for y, rr in ((.466, .0735), (.509, .040)): ring(p, (0, 0), rr, y, '#8a2f22', t=.0028, n=18, seg=4)
        p.tube([(.062, .452, 0), (.088, .460, 0), (.100, .482, 0), (.104, .505, 0), (.118, .516, 0)], [.014, .011, .0085, .007, .006], white, seg=7)
        p.tube([(-.062, .497, 0), (-.09, .505, 0), (-.104, .485, 0), (-.098, .455, 0), (-.066, .443, 0)], .0075, white, seg=6)
        for s in (-1, 1):
            p.tube([(s * .112, .288, 0), (s * .15, .298, 0), (s * .166, .275, 0), (s * .163, .235, 0), (s * .14, .218, 0), (s * .122, .222, 0)], .0085, dk, seg=6, **Mt)
            p.tube([(s * .166, .278, 0), (s * .164, .236, 0)], .0145, '#3a2416', seg=8)
        p.tube([(0, .168, .118), (0, .170, .170), (0, .162, .186), (0, .145, .192)], [.015, .011, .010, .008], dk, seg=8, **Mt)
        p.tube([(0, .170, .162), (0, .208, .162)], .0055, dk, seg=5, **Mt)
        p.tube([(-.024, .210, .162), (.024, .210, .162)], .007, dk, seg=6, **Mt)
    with p.at((.135, 0, .035)):
        p.lathe([(0, .006), (.152, .006), (.162, .024), (.169, .024), (.156, 0), (0, 0)], '#ad6c3e', seg=28, smooth_angle=30, **Mt)
        for x, z, full in ((-.072, -.058, 1), (.062, -.058, 1), (.028, .082, 1), (-.086, .052, 0)):
            with p.at((x, .007, z), s=(1.18, 1.18, 1.18)):
                p.lathe([(0, .001), (.036, .002), (.040, .008), (.024, .006), (0, .006)], '#efe9da', seg=9, smooth_angle=55)
                ring(p, (0, 0), .037, .0075, '#a33a26', t=.0022, n=9, seg=3)
                glass = [(.019, .056), (.0215, .066), (.027, .082), (.027, .087), (.0235, .086)]
                if full:
                    p.lathe([(.017, .008), (.022, .016), (.0245, .027), (.020, .040), (.0175, .048), (.019, .056), (.0215, .066), (.0228, .070)], '#8e2c0a', seg=9, smooth_angle=60)
                    p.lathe([(.0228, .070), (.027, .082), (.027, .087), (.0235, .086), (.021, .072)], '#dfe5e2', seg=9, smooth_angle=60)
                    disc(p, (0, .0725, 0), .0215, '#6e1f06', seg=9, ao=False)
                else:
                    p.lathe([(.017, .008), (.022, .016), (.0245, .027), (.020, .040), (.0175, .048)] + glass + [(.020, .072), (.016, .052), (.019, .028), (0, .014)], '#d3dedb', seg=9, smooth_angle=60)
                p.tube([(.030, .011, .012), (-.012, .010, .036)], [.0022, .0034], '#c4c4bc', seg=4, layer='metal')
        with p.at((.088, .007, .040)):
            p.lathe([(0, 0), (.02, 0), (.022, .008), (.038, .028), (.040, .038), (.035, .036), (0, .030)], '#e6e0d2', seg=14, smooth_angle=55)
            ring(p, (0, 0), .039, .033, '#8a2f22', t=.0024, n=14, seg=3)
            for k in range(9):
                a = k * 2.4; d = .004 + .0026 * k
                with p.at((math.cos(a) * d, .030 + (.012 if k < 3 else .002), math.sin(a) * d), ry=r.uniform(0, 90), rz=r.uniform(-25, 25)):
                    p.box(0, 0, 0, .016, .013, .016, '#f1ede4', bevel=0, skip='y')
    for v in p.V: v[6] |= SHELTERED

PARTS = {f.__name__: f for f in (
    crt_gate_tiled, crt_gate_arch_stone, crt_gate_wood_simple, crt_fence_wood_2m, crt_fence_wattle_2m, crt_fountain_wall,
    crt_pool_rect, crt_tandir, crt_hearth_open, crt_jar_kup, crt_laundry_line, crt_taht, crt_bench, crt_serender,
    crt_hay_store, crt_coop_hen, crt_cart_oxen, crt_churn_yayik, crt_gate_cart, crt_kilim_hang, crt_cay_set,
    crt_dry_peppers, crt_pumpkins, crt_jar_testi, crt_pool_round, crt_outhouse, crt_beehive, crt_oven_dome, crt_well,
    crt_barrel, crt_sack, crt_basket, crt_tractor, crt_tent_black)}
