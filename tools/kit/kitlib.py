"""kitlib: small mesh builder for evtasarla kit parts.

All authoring is in APP space: metres, x right, y up, z front (south). Pivot = origin.
Pure Python + numpy; Blender is only needed for the BVH ambient-occlusion bake (mathutils.bvhtree).
A part is a list of verts (pos, nrm, uv in metres, rgb(sRGB 0..1), tint, layer, flags, sway, rand) and triangles.
Grain runs along u for wood, boards and log; courses run along u for ashlar, brick and adobe.
"""
import math, os, random, json, struct
import numpy as np

# the same numbers as app/core/model.ts (LAYER, FLAG, LEAF_CELL): append only
LAYER = {n: i for i, n in enumerate(
    ['flat', 'rubble', 'rubble_lime', 'rubble_dark', 'ashlar', 'basalt', 'mud', 'adobe', 'lime', 'boards', 'wood', 'log',
     'brick', 'tile', 'shingle', 'cobble', 'flagstone', 'basalt_paving', 'grass', 'soil', 'straw', 'bark', 'leaf',
     'cloth', 'rock', 'metal', 'kilim'])}
# Every layer is neutral: the colour you give is the average colour you get. leaf and kilim keep their own colours (give '#ffffff').
# LEAVES: season colour, gone in winter. EVERGREEN: foliage that stays. SHELTERED: never snowed on (animals, things under a hood).
GLASS, EMIT, LEAVES, GRASS, EVERGREEN, SHELTERED, BLOOM, WATER = 1, 2, 4, 8, 16, 32, 64, 128
CELL = {n: i for i, n in enumerate(
    ['broad_a', 'broad_b', 'olive_a', 'olive_b', 'pine_a', 'pine_b', 'poplar', 'vine',
     'geranium', 'rose', 'blossom', 'shrub', 'grass_tuft', 'straw_tuft', 'cabbage', 'litter'])}

def hexc(h): return tuple(int(h[i:i + 2], 16) / 255 for i in (1, 3, 5))

def M(t=(0, 0, 0), rx=0, ry=0, rz=0, s=(1, 1, 1)):
    """4x4 matrix, angles in degrees, order: scale, rz, rx, ry, translate"""
    a, b, c = map(math.radians, (rx, ry, rz))
    Rx = np.array([[1, 0, 0], [0, math.cos(a), -math.sin(a)], [0, math.sin(a), math.cos(a)]])
    Ry = np.array([[math.cos(b), 0, math.sin(b)], [0, 1, 0], [-math.sin(b), 0, math.cos(b)]])
    Rz = np.array([[math.cos(c), -math.sin(c), 0], [math.sin(c), math.cos(c), 0], [0, 0, 1]])
    m = np.eye(4); m[:3, :3] = Ry @ Rx @ Rz @ np.diag(s); m[:3, 3] = t
    return m

def norm(v):
    v = np.asarray(v, float); n = np.linalg.norm(v)
    return v / n if n > 1e-12 else v

class Part:
    def __init__(self, id, seed=None, **meta):
        self.id = id; self.meta = meta
        self.rng = random.Random(seed if seed is not None else id); self.rng2 = random.Random('r' + str(id))
        self.V = []; self.T = []; self.stack = [np.eye(4)]; self.noao = set()

    # ---------------- state ----------------
    def push(self, m): self.stack.append(self.stack[-1] @ m)
    def pop(self): self.stack.pop()

    class _At:
        def __init__(s, p, m): s.p, s.m = p, m
        def __enter__(s): s.p.push(s.m)
        def __exit__(s, *a): s.p.pop()
    def at(self, t=(0, 0, 0), rx=0, ry=0, rz=0, s=(1, 1, 1)): return Part._At(self, M(t, rx, ry, rz, s))

    # ---------------- low level ----------------
    def add(self, P, N, UV, tris, c, tint=0.0, layer=0, flags=0, sway=0.0, ao=True, rand=None):
        """append a primitive. c: '#hex', (r,g,b) sRGB, or a list with one colour per vertex."""
        m = self.stack[-1]; R = m[:3, :3]; NM = np.linalg.inv(R).T; flip = np.linalg.det(R) < 0
        if isinstance(c, str): c = hexc(c)
        per = isinstance(c, list)
        base = len(self.V); lay = LAYER[layer] if isinstance(layer, str) else layer
        if rand is None: rand = self.rng2.random()      # one value per stone / board: the shader shifts and shades the texture with it
        for i, (p, n) in enumerate(zip(P, N)):
            q = R @ np.asarray(p, float) + m[:3, 3]
            nn = norm(NM @ np.asarray(n, float))
            u = (UV[i][0], UV[i][1]) if UV is not None else (0.0, 0.0)
            cc = c[i] if per else c
            if not ao: self.noao.add(len(self.V))
            self.V.append([q, nn, u, cc, tint, lay, flags, sway, rand])
        for t in tris:
            a, b, d = (base + k for k in t)
            self.T.append((a, d, b) if flip else (a, b, d))

    def tri_soup(self, faces, c, smooth=False, **kw):
        """faces: list of 3D polygons (ccw seen from outside). flat shaded, box projected uv."""
        P, N, UV, T = [], [], [], []
        for f in faces:
            f = [np.asarray(v, float) for v in f]
            n = np.zeros(3)
            for i in range(len(f)): n += np.cross(f[i], f[(i + 1) % len(f)])
            n = norm(n); ax = int(np.argmax(np.abs(n))); b = len(P)
            for v in f:
                P.append(v); N.append(n)
                UV.append((v[2], v[1]) if ax == 0 else (v[0], v[2]) if ax == 1 else (v[0], v[1]))
            T += [(b, b + i, b + i + 1) for i in range(1, len(f) - 1)]
        self.add(P, N, UV, T, c, **kw)

    # ---------------- primitives ----------------
    def box(self, x, y, z, w, h, d, c, bevel=0.008, skip='', **kw):
        """chamfered box centred at x,z with BOTTOM at y. 24 verts, 44 tris; face normals give a soft edge.
        skip: letters of faces to omit among 'xXyYzZ' (lower = negative side), saves tris on hidden faces.
        uv: u runs along the longer side of each face (wood grain follows the member)."""
        half = np.array([w, h, d]) / 2; ctr = np.array([x, y + h / 2, z])
        b = min(bevel, min(half) * 0.45)
        P, N, UV, T = [], [], [], []
        vid = {}
        keys = 'xXyYzZ'
        faces = []
        for ax in range(3):
            for sgn in (-1, 1):
                if keys[ax * 2 + (sgn > 0)] in skip: continue
                u, v = [(2, 1), (0, 2), (0, 1)][ax]
                if 2 * half[v] > 2 * half[u]: u, v = v, u
                quad = []
                for su, sv in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                    p = np.zeros(3); p[ax] = sgn * half[ax]; p[u] = su * (half[u] - b); p[v] = sv * (half[v] - b)
                    n = np.zeros(3); n[ax] = sgn
                    corner = tuple(int(np.sign(p[k])) if k != ax else sgn for k in range(3))
                    vid[(ax, corner)] = len(P); quad.append(len(P))
                    P.append(p + ctr); N.append(n); UV.append((p[u] + ctr[u], p[v] + ctr[v]))
                e1 = P[quad[1]] - P[quad[0]]; e2 = P[quad[2]] - P[quad[0]]
                if np.dot(np.cross(e1, e2), N[quad[0]]) < 0: quad = quad[::-1]
                T += [(quad[0], quad[1], quad[2]), (quad[0], quad[2], quad[3])]
                faces.append((ax, sgn))
        if b > 1e-5:
            def tri(a, bb, cc):
                n = np.cross(P[bb] - P[a], P[cc] - P[a]); o = (P[a] + P[bb] + P[cc]) / 3 - ctr
                T.append((a, bb, cc) if np.dot(n, o) > 0 else (a, cc, bb))
            have = set(faces)
            for a1, a2 in ((0, 1), (0, 2), (1, 2)):          # 12 edge chamfers
                a3 = 3 - a1 - a2
                for s1 in (-1, 1):
                    for s2 in (-1, 1):
                        if (a1, s1) not in have or (a2, s2) not in have: continue
                        k = []
                        for s3 in (-1, 1):
                            cr = [0, 0, 0]; cr[a1] = s1; cr[a2] = s2; cr[a3] = s3; k.append(tuple(cr))
                        p0, p1 = vid[(a1, k[0])], vid[(a1, k[1])]; q0, q1 = vid[(a2, k[0])], vid[(a2, k[1])]
                        tri(p0, p1, q1); tri(p0, q1, q0)
            for sx in (-1, 1):
                for sy in (-1, 1):
                    for sz in (-1, 1):
                        if (0, sx) in have and (1, sy) in have and (2, sz) in have:
                            tri(vid[(0, (sx, sy, sz))], vid[(1, (sx, sy, sz))], vid[(2, (sx, sy, sz))])
        self.add(P, N, UV, T, c, **kw)

    def board(self, x, y, z, w, h, d, c, wobble=0.006, shade=0.07, **kw):
        """a box with seeded size/angle/tone jitter: the hand made look."""
        r = self.rng
        k = 1 + r.uniform(-shade, shade)
        col = hexc(c) if isinstance(c, str) else c
        col = tuple(min(1, v * k) for v in col)
        with self.at((x, y + h / 2, z), rz=r.uniform(-1, 1) * wobble * 60):
            self.box(0, -h / 2, 0, w + r.uniform(-wobble, wobble), h + r.uniform(-wobble, wobble) * .5, d, col, **kw)

    def lathe(self, profile, c, seg=12, arc=360.0, start=0.0, smooth_angle=40, caps=True, colors=None, **kw):
        """profile: [(radius, y), ...] bottom to top, around the y axis. Sharp corners split normals."""
        pts = [np.array(p, float) for p in profile]
        segs = []
        for i in range(len(pts) - 1):
            d = pts[i + 1] - pts[i]
            segs.append(norm(np.array([d[1], -d[0]])))          # outward for bottom-to-top
        rows = []; vlen = 0.0; cosl = math.cos(math.radians(smooth_angle))
        for i, p in enumerate(pts):
            if i: vlen += np.linalg.norm(p - pts[i - 1])
            prev = segs[i - 1] if i else segs[0]; nxt = segs[i] if i < len(segs) else segs[-1]
            col = colors[i] if colors else c
            if np.dot(prev, nxt) > cosl: rows.append((p, norm(prev + nxt), vlen, col, True))
            else:
                rows.append((p, prev, vlen, col, False)); rows.append((p, nxt, vlen, col, True))
        closed = arc >= 359.9; n = seg + 1
        P, N, UV, C, T = [], [], [], [], []
        rref = max(p[0] for p in pts)
        for p, nn, v, col, _ in rows:
            for j in range(n):
                a = math.radians(start + arc * j / seg)
                P.append((p[0] * math.sin(a), p[1], p[0] * math.cos(a)))
                N.append((nn[0] * math.sin(a), nn[1], nn[0] * math.cos(a)))
                UV.append((v, a * rref)); C.append(hexc(col) if isinstance(col, str) else col)
        for i in range(len(rows) - 1):
            if not rows[i][4]: continue
            for j in range(seg):
                a, b = i * n + j, i * n + j + 1; d, e = a + n, b + n
                if rows[i][0][0] > 1e-5: T.append((a, b, e))
                if rows[i + 1][0][0] > 1e-5: T.append((a, e, d))
        self.add(P, N, UV, T, C, **kw)

    def tube(self, path, radius, c, seg=6, caps=True, closed=False, **kw):
        """round tube along a 3D polyline. radius: number or list (tapered limbs, tails)."""
        pts = [np.array(p, float) for p in path]; n = len(pts)
        rad = radius if isinstance(radius, (list, tuple)) else [radius] * n
        tang = [norm(pts[(i + 1) % n if closed else min(i + 1, n - 1)] - pts[(i - 1) % n if closed else max(i - 1, 0)]) for i in range(n)]
        up = np.array([0, 1, 0]) if abs(tang[0][1]) < 0.9 else np.array([1, 0, 0])
        s = norm(np.cross(up, tang[0])); P, N, UV, T = [], [], [], []
        L = 0.0; m = seg + 1
        for i in range(n):
            s = norm(s - tang[i] * np.dot(s, tang[i])); q = np.cross(tang[i], s)
            if i: L += np.linalg.norm(pts[i] - pts[i - 1])
            for j in range(m):
                a = 2 * math.pi * j / seg; nn = s * math.cos(a) + q * math.sin(a)
                P.append(pts[i] + nn * rad[i]); N.append(nn); UV.append((L, a * rad[i]))
        for i in range(n if closed else n - 1):
            for j in range(seg):
                a = i * m + j; b = a + 1; d = ((i + 1) % n) * m + j; e = d + 1
                T += [(a, b, e), (a, e, d)]
        self.add(P, N, UV, T, c, **kw)
        if caps and not closed:
            for i, sg in ((0, -1), (n - 1, 1)):
                if rad[i] < 0.004: continue
                ring = [P[i * m + j] for j in range(seg)]
                self.tri_soup([ring if sg > 0 else ring[::-1]], c, **kw)

    def sweep(self, profile, path, c, closed_profile=True, caps=True, up=(0, 0, 1), **kw):
        """sweep a 2D profile [(a,b)] along a polyline with mitred joints (mouldings, frames, arches).
        a is measured sideways (tangent x up, i.e. to the right of travel), b along up."""
        pts = [np.array(p, float) for p in path]; up = norm(up); rings = []
        for i, p in enumerate(pts):
            t0 = norm(p - pts[i - 1]) if i else norm(pts[1] - p)
            t1 = norm(pts[i + 1] - p) if i < len(pts) - 1 else t0
            s0, s1 = norm(np.cross(t0, up)), norm(np.cross(t1, up))
            s = norm(s0 + s1); k = 1 / max(0.35, np.dot(s, s0))
            rings.append([p + s * a * k + up * b for a, b in profile])
        m = len(profile); faces = []
        for i in range(len(pts) - 1):
            for j in range(m if closed_profile else m - 1):
                j2 = (j + 1) % m
                faces.append([rings[i][j], rings[i + 1][j], rings[i + 1][j2], rings[i][j2]])
        if caps and closed_profile: faces += [rings[0], rings[-1][::-1]]
        area = sum(profile[i][0] * profile[(i + 1) % m][1] - profile[(i + 1) % m][0] * profile[i][1] for i in range(m))
        if area < 0: faces = [f[::-1] for f in faces]
        self.tri_soup(faces, c, **kw)

    def extrude(self, outline, depth, c, z=0.0, bevel=0.0, holes=(), back=True, **kw):
        """2D outline in the xy plane (any winding), thickened along z, centred at z. Curved brackets,
        arch spandrels, plank shapes. bevel chamfers the front and back rims."""
        from mathutils.geometry import tessellate_polygon
        from mathutils import Vector
        def area(o): return sum(o[i][0] * o[(i + 1) % len(o)][1] - o[(i + 1) % len(o)][0] * o[i][1] for i in range(len(o))) / 2
        loops = [list(outline) if area(outline) > 0 else list(outline)[::-1]]
        for h in holes: loops.append(list(h) if area(h) < 0 else list(h)[::-1])
        def inset(o, d):
            res = []
            for i, p in enumerate(o):
                a, b, cc = np.array(o[i - 1], float), np.array(p, float), np.array(o[(i + 1) % len(o)], float)
                e0, e1 = norm(b - a), norm(cc - b)
                n0, n1 = np.array([-e0[1], e0[0]]), np.array([-e1[1], e1[0]])   # inward for ccw
                nn = norm(n0 + n1); k = 1 / max(0.4, np.dot(nn, n0))
                res.append(tuple(b + nn * d * k))
            return res
        inner = [inset(l, bevel) for l in loops] if bevel > 0 else loops
        flat = [p for l in inner for p in l]
        idx = tessellate_polygon([[Vector((p[0], p[1], 0)) for p in l] for l in inner])
        for sg in ((1, -1) if back else (1,)):
            P = [(p[0], p[1], z + sg * depth / 2) for p in flat]; T = []
            for t in idx:
                a, b, d = [np.array(flat[k]) for k in t]
                cr = (b - a)[0] * (d - a)[1] - (b - a)[1] * (d - a)[0]
                T.append(tuple(t) if (cr > 0) == (sg > 0) else (t[0], t[2], t[1]))
            self.add(P, [(0, 0, sg)] * len(P), [(p[1], p[0]) for p in flat], T, c, **kw)
        for l, il in zip(loops, inner):
            L = 0.0
            for i in range(len(l)):
                j = (i + 1) % len(l)
                a, b = np.array(l[i], float), np.array(l[j], float); e = b - a; ln = np.linalg.norm(e)
                if ln < 1e-6: continue
                n = (e[1] / ln, -e[0] / ln, 0)
                zf, zb = z + depth / 2 - bevel, z - depth / 2 + bevel
                self.add([(a[0], a[1], zb), (b[0], b[1], zb), (b[0], b[1], zf), (a[0], a[1], zf)], [n] * 4,
                         [(L, 0), (L + ln, 0), (L + ln, depth), (L, depth)], [(0, 1, 2), (0, 2, 3)], c, **kw)
                if bevel > 0:
                    for sg, zz in ((1, zf), (-1, zb)):
                        ia, ib = il[i], il[j]; zi = z + sg * depth / 2
                        q = [(a[0], a[1], zz), (b[0], b[1], zz), (ib[0], ib[1], zi), (ia[0], ia[1], zi)]
                        if sg < 0: q = q[::-1]
                        nn = norm((n[0], n[1], sg))
                        self.add(q, [nn] * 4, [(L, 0), (L + ln, 0), (L + ln, bevel), (L, bevel)], [(0, 1, 2), (0, 2, 3)], c, **kw)
                L += ln

    def ellipsoid(self, ctr, radii, c, seg=10, rings=7, rot=(0, 0, 0), noise=0.0, colfn=None, **kw):
        """colfn(unit_direction)->colour lets one blob carry markings."""
        r = self.rng; R = M(rx=rot[0], ry=rot[1], rz=rot[2])[:3, :3]; rad = np.array(radii, float)
        P, N, C, UV, T = [], [], [], [], []
        jit = {}
        for i in range(rings + 1):
            th = math.pi * i / rings
            for j in range(seg):
                ph = 2 * math.pi * j / seg + (i % 2) * math.pi / seg * (1 if noise else 0)
                u = np.array([math.sin(th) * math.sin(ph), -math.cos(th), math.sin(th) * math.cos(ph)])
                key = i if i in (0, rings) else (i, j)
                if isinstance(key, int): k = jit.setdefault(key, 1 + r.uniform(-noise, noise))
                else: k = 1 + r.uniform(-noise, noise)
                P.append(np.array(ctr) + R @ (u * rad * k)); N.append(R @ norm(u / rad))
                C.append(colfn(u) if colfn else (hexc(c) if isinstance(c, str) else c))
                UV.append((ph * rad[0], th * rad[1]))
        for i in range(rings):
            for j in range(seg):
                a = i * seg + j; b = i * seg + (j + 1) % seg; d = a + seg; e = b + seg
                if i > 0: T.append((a, b, e))
                if i < rings - 1: T.append((a, e, d))
        self.add(P, N, UV, T, C, **kw)

    def limb(self, p0, p1, r0, r1, c, seg=7, **kw):
        self.tube([p0, p1], [r0, r1], c, seg=seg, **kw)

    def leaf(self, p, d, up, L, W, c, **kw):
        """one pointed leaf: 4 verts, 2 tris front + 2 back."""
        p, d = np.array(p, float), norm(d); s = norm(np.cross(d, up)); n = norm(np.cross(s, d))
        q = [p, p + d * L * .5 + s * W * .5, p + d * L, p + d * L * .5 - s * W * .5]
        for sg in (1, -1):
            T = [(0, 1, 2), (0, 2, 3)] if sg > 0 else [(0, 2, 1), (0, 3, 2)]
            self.add(q, [n * sg] * 4, None, T, c, **kw)

    def card(self, cell, p, d, face, L, W=None, c='#ffffff', bend=0.0, normal=None, flags=LEAVES, sway=.6, **kw):
        """a leafy twig from the leaf atlas (layer 'leaf', alpha cut out): stem at p, grows along d, seen from `face`.
        normal: shading normal for all corners (outward from the crown centre looks soft). The leaf material draws both sides, so one side is enough: 4 or 6 verts."""
        W = W or L; p, d = np.array(p, float), norm(d); s = norm(np.cross(d, face)); n = norm(np.cross(s, d))
        k = CELL[cell] if isinstance(cell, str) else cell; u0, v0 = (k % 4) / 4, (k // 4) / 4; e = 0.004
        rows = [0, .5, 1] if bend else [0, 1]
        P, UV = [], []
        for t in rows:
            q = p + d * L * t - n * bend * L * t * t
            for sg in (-1, 1): P.append(q + s * W * .5 * sg); UV.append((u0 + (e if sg < 0 else .25 - e), v0 + e + (.25 - 2 * e) * t))
        T = []
        for i in range(len(rows) - 1):
            a = i * 2; T += [(a, a + 1, a + 3), (a, a + 3, a + 2)]
        nn = norm(normal) if normal is not None else n
        self.add(P, [nn] * len(P), UV, T, c, layer='leaf', flags=flags, sway=sway, ao=kw.pop('ao', False), **kw)

    def glass(self, outline, z, w, h, c='#ffffff'):
        """window glass: a flat polygon in the xy plane at depth z, seen from +z. outline: [(x0, y0), (x1, y1)] for a rectangle or a list of 3+ points.
        w, h: size of the WHOLE window hole (x -w/2..w/2, y 0..h). uv = position inside the hole 0..1, so all panes of a window together show one
        room: the shader draws the dim room, curtains, sky reflection and the lamp at night. Never put anything opaque or dark behind glass."""
        o = [tuple(map(float, q)) for q in outline]
        if len(o) == 2: (x0, y0), (x1, y1) = o; o = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
        if sum(o[i][0] * o[(i + 1) % len(o)][1] - o[(i + 1) % len(o)][0] * o[i][1] for i in range(len(o))) < 0: o = o[::-1]
        self.add([(x, y, z) for x, y in o], [(0, 0, 1)] * len(o), [((x + w / 2) / w, y / h) for x, y in o],
                 [(0, i, i + 1) for i in range(1, len(o) - 1)], c, flags=GLASS, ao=False)

    def leaf_cluster(self, ctr, radius, n, colors, L=0.11, W=0.05, squash=1.0, **kw):
        r = self.rng
        for _ in range(n):
            u = norm([r.gauss(0, 1), r.gauss(0, 1), r.gauss(0, 1)])
            p = np.array(ctr) + u * np.array([1, squash, 1]) * radius * r.uniform(.72, 1.05)
            d = norm(u * .6 + np.array([r.uniform(-1, 1), r.uniform(-.6, .9), r.uniform(-1, 1)]))
            self.leaf(p, d, norm(u + (0, .8, 0)), L * r.uniform(.8, 1.25), W * r.uniform(.8, 1.2), r.choice(colors), **kw)

    def crown(self, ctr, radii, core, leaves, n=260, L=0.12, W=0.055, lumps=1, **kw):
        """blobby crown: a noisy dark core plus a shell of leaves. moves with the wind."""
        kw.setdefault('flags', LEAVES); kw.setdefault('sway', .6)
        self.ellipsoid(ctr, [v * .60 for v in radii], core, seg=7, rings=5, noise=.28, **kw)
        self.leaf_cluster(ctr, radii[0], n, leaves, L, W, squash=radii[1] / radii[0], **kw)

    def rod_grid(self, x0, x1, y0, y1, z, nx, ny, r, c, **kw):
        for i in range(nx):
            x = x0 + (x1 - x0) * (i + 1) / (nx + 1); self.tube([(x, y0, z), (x, y1, z)], r, c, seg=4, caps=False, **kw)
        for j in range(ny):
            y = y0 + (y1 - y0) * (j + 1) / (ny + 1); self.tube([(x0, y, z + r), (x1, y, z + r)], r, c, seg=4, caps=False, **kw)

    def tile_slope(self, width, length, c=('#b0603f', '#a05236', '#bd6d47', '#94492f'), pitch_x=0.2, course=0.3, seg=4):
        """alaturka tiles on a slope lying in the local xz plane: eave at z=0, rising toward -z, y up.
        Every column is a half round 'over' tile; the gap between columns reads as the 'under' tile."""
        r = self.rng; nx = max(1, int(round(width / pitch_x))); pw = width / nx
        nz = max(1, int(math.ceil(length / course)))
        self.box(0, -0.035, -length / 2, width, 0.025, length, '#7e4430', bevel=0, skip='y')
        for i in range(nx):
            x = -width / 2 + pw * (i + .5)
            for k in range(nz):
                z0 = -k * course; z1 = max(-length, z0 - course * 1.12)
                if z0 - z1 < .04: continue
                col = hexc(r.choice(c)); rx0, rx1 = pw * .42, pw * .34; lift = 0.022
                P, N = [], []
                for z, rr, yy in ((z0, rx0, lift), (z1, rx1, 0.0)):
                    for j in range(seg + 1):
                        a = math.pi * j / seg
                        P.append((x - math.cos(a) * rr, yy - .01 + math.sin(a) * rr * .85, z))
                        N.append(norm((-math.cos(a) * .85, math.sin(a), 0)))
                m = seg + 1; T = []
                for j in range(seg): T += [(j, j + 1, m + j + 1), (j, m + j + 1, m + j)]
                self.add(P, N, None, T, col)
                # front lip of the tile (fan, faces +z)
                self.add(P[:m], [(0, 0, 1)] * m, None, [(0, j + 1, j) for j in range(1, seg)], tuple(v * .72 for v in col))

    # ---------------- finishing ----------------
    def arrays(self):
        V = self.V
        P = np.array([v[0] for v in V], np.float64)
        N = np.array([v[1] for v in V]); UV = np.array([v[2] for v in V], np.float64)
        C = np.array([v[3] for v in V]); A = np.array([v[4] for v in V], float)
        S = np.array([[v[5], v[6], int(round(v[7] * 255)), int(v[8] * 255)] for v in V], np.uint8)
        return P, N, UV, C, A, S, np.array(self.T, np.int64)

    def stats(self):
        P = np.array([v[0] for v in self.V])
        return dict(verts=len(self.V), tris=len(self.T), min=P.min(0).round(3).tolist(), max=P.max(0).round(3).tolist())

def arch_points(w, h_spring, rise, n=10, kind='segment', x=0.0):
    """points from left springing to right springing along an arch of span w."""
    a = w / 2; pts = []
    if kind == 'pointed':
        R = (a * a + rise * rise) / (2 * a)           # two centres on the springing line
        cx = R - a; end = math.atan2(rise, -cx)
        for i in range(n // 2 + 1):
            t = math.pi + (end - math.pi) * i / (n // 2)
            pts.append((x + cx + R * math.cos(t), h_spring + R * math.sin(t)))
        pts += [(2 * x - px, py) for px, py in pts[-2::-1]]
        return pts
    R = (a * a + rise * rise) / (2 * rise); cy = h_spring + rise - R; t0 = math.asin(a / R)
    if rise > a: t0 = math.pi - t0
    for i in range(n + 1):
        t = -t0 + 2 * t0 * i / n
        pts.append((x + R * math.sin(t), cy + R * math.cos(t)))
    return pts

# ---------------- ambient occlusion by ray casting ----------------
def bake_ao(part, samples=48, dist=0.6, floor=0.38, planes=(), bias=0.004):
    """per vertex AO with mathutils.bvhtree. planes: list of ('y',0) ground or ('z',0) wall behind the part.
    The ray origin is pulled slightly toward the centroid of the adjacent triangles so corner vertices that
    touch another solid do not come out black."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    P = np.array([v[0] for v in part.V]); N = np.array([v[1] for v in part.V])
    verts = [Vector(p) for p in P]; tris = [list(t) for t in part.T]
    lo, hi = P.min(0) - .5, P.max(0) + .5
    for ax, val in planes:
        a = 'xyz'.index(ax); u, w = [k for k in range(3) if k != a]; b = len(verts)
        for su, sw in ((0, 0), (1, 0), (1, 1), (0, 1)):
            q = [0, 0, 0]; q[a] = val - 0.002; q[u] = (lo, hi)[su][u]; q[w] = (lo, hi)[sw][w]
            verts.append(Vector(q))
        tris += [[b, b + 1, b + 2], [b, b + 2, b + 3]]
    bvh = BVHTree.FromPolygons(verts, tris)
    # pull direction: toward neighbours
    acc = np.zeros_like(P); cnt = np.zeros(len(P))
    for t in part.T:
        c = P[list(t)].mean(0)
        for k in t: acc[k] += c; cnt[k] += 1
    pull = acc / np.maximum(cnt, 1)[:, None] - P
    pl = np.linalg.norm(pull, axis=1); pull *= (np.minimum(pl * .5, .03) / np.maximum(pl, 1e-9))[:, None]
    # cosine weighted hammersley set
    dirs = []
    for i in range(samples):
        bits, f, k = 0.0, 0.5, i
        while k: bits += f * (k & 1); k >>= 1; f *= 0.5
        u1 = (i + .5) / samples; r = math.sqrt(u1); ph = 2 * math.pi * bits
        dirs.append((r * math.cos(ph), r * math.sin(ph), math.sqrt(1 - u1)))
    ao = np.ones(len(P))
    for i in range(len(P)):
        if i in part.noao: continue
        n = Vector(N[i]); t = n.orthogonal().normalized(); bt = n.cross(t)
        o = Vector(P[i] + pull[i]) + n * bias
        occ = 0.0
        for x, y, z in dirs:
            d = t * x + bt * y + n * z
            # front faces occlude; back faces mean we started inside an overlapping solid: step through them
            src, left = o, dist
            for _ in range(4):
                hit = bvh.ray_cast(src, d, left)
                if hit[0] is None: break
                if hit[1].dot(d) < 0: occ += 1.0 - ((dist - left + hit[3]) / dist) ** 2; break
                src = hit[0] + d * 0.001; left -= hit[3] + 0.001
                if left <= 0: break
        ao[i] = floor + (1 - floor) * (1 - occ / samples)
    return ao

# ---------------- raw writer (pack.ts turns these into public/kit/<id>.bin) ----------------
def write_raw(path, part, ao):
    """'EVKR' | u32 header bytes | JSON | f32 pos*3 | f32 nrm*3 | f32 uv*2 (m) | u8 col*4 (rgb = sqrt(linear colour x AO), a = tint mask)
    | u8 dat*4 (layer, flags, sway, random) | u32 index"""
    P, N, UV, C, A, S, T = part.arrays(); st = part.stats()
    lin = np.where(C <= 0.04045, C / 12.92, ((np.clip(C, 0, 1) + 0.055) / 1.055) ** 2.4) * ao[:, None]
    col = np.round(np.clip(np.sqrt(lin), 0, 1) * 255).astype('u1')
    col = np.concatenate([col, np.round(A * 255).astype('u1')[:, None]], 1)
    head = json.dumps(dict(id=part.id, v=len(P), i=int(T.size), min=st['min'], max=st['max'])).encode()
    head += b' ' * (-len(head) % 4)
    tmp = f'{path}.{os.getpid()}'
    with open(tmp, 'wb') as f:
        f.write(b'EVKR' + struct.pack('<I', len(head)) + head)
        for a, t in ((P, '<f4'), (N, '<f4'), (UV, '<f4'), (col, 'u1'), (S, 'u1'), (T, '<u4')): f.write(np.ascontiguousarray(a).astype(t).tobytes())
    os.replace(tmp, path)      # others may be packing right now
