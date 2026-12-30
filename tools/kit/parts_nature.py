"""trees, plants, rocks, piles, season things. pivot floor (flag and wall vine: wall, swing: hang)."""
import math
import numpy as np
from kitlib import Part, hexc, norm, LEAVES, EVERGREEN, BLOOM, GRASS, SHELTERED, EMIT

TAU = 2 * math.pi
UP = np.array([0.0, 1.0, 0.0])

def V(*a): return np.array(a, float)
def shade(c, k): return tuple(min(1.0, v * k) for v in (hexc(c) if isinstance(c, str) else c))
def mix(a, b, t):
    a, b = (hexc(a) if isinstance(a, str) else a), (hexc(b) if isinstance(b, str) else b)
    return tuple(x + (y - x) * t for x, y in zip(a, b))
def rdir(r): return norm([r.gauss(0, 1), r.gauss(0, 1), r.gauss(0, 1)])
def vnoise(q, scale, seed=0.0):
    from mathutils import noise, Vector
    return noise.noise(Vector((q[0] / scale + seed, q[1] / scale + seed * 1.7, q[2] / scale - seed)))

# ---------------------------------------------------------------- meshes (move to kitlib if others need fused bodies)
def frames(pts):
    """tangent, side, up per point of a polyline, without twisting"""
    n = len(pts); T = [norm(pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]) for i in range(n)]
    s = norm(np.cross(UP if abs(T[0][1]) < .9 else V(1, 0, 0), T[0])); out = []
    for t in T:
        s = norm(s - t * np.dot(s, t)); out.append((t, s, np.cross(t, s)))
    return out

def closed_tube(pts, rad, seg=10):
    """watertight tube (for voxel union)"""
    P, F = [], []
    for p, r, (t, s, q) in zip(pts, rad, frames(pts)):
        for j in range(seg):
            a = TAU * j / seg; P.append(p + (s * math.cos(a) + q * math.sin(a)) * r)
    for i in range(len(pts) - 1):
        for j in range(seg):
            a, b = i * seg + j, i * seg + (j + 1) % seg; F += [(a, b, b + seg), (a, b + seg, a + seg)]
    for end, i, sg in ((0, 0, -1), (len(pts) - 1, (len(pts) - 1) * seg, 1)):
        c = len(P); P.append(pts[end] + frames(pts)[end][0] * sg * rad[end] * .5)
        for j in range(seg):
            a, b = i + j, i + (j + 1) % seg; F.append((c, a, b) if sg > 0 else (c, b, a))
    return P, F

def remesh(prims, voxel, target, smooth=2):
    """union of closed meshes through Blender: voxel remesh, smooth, decimate to `target` triangles"""
    import bpy
    P, F = [], []
    for vs, fs in prims:
        b = len(P); P += [tuple(map(float, v)) for v in vs]; F += [tuple(b + k for k in f) for f in fs]
    me = bpy.data.meshes.new('k3'); me.from_pydata(P, [], F); me.update()
    ob = bpy.data.objects.new('k3', me); bpy.context.scene.collection.objects.link(ob)
    m = ob.modifiers.new('r', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = voxel
    if smooth:
        s = ob.modifiers.new('s', 'SMOOTH'); s.iterations = smooth; s.factor = .6
    def evaluated():
        dg = bpy.context.evaluated_depsgraph_get(); e = ob.evaluated_get(dg); mm = e.to_mesh(); mm.calc_loop_triangles()
        vs = np.array([v.co for v in mm.vertices], float); ts = [tuple(t.vertices) for t in mm.loop_triangles]
        e.to_mesh_clear(); return vs, ts
    vs, ts = evaluated()
    if len(ts) > target:
        d = ob.modifiers.new('d', 'DECIMATE'); d.ratio = target / len(ts); d.use_collapse_triangulate = True
        vs, ts = evaluated()
    bpy.data.objects.remove(ob); bpy.data.meshes.remove(me)
    return vs, ts

def vertex_normals(vs, ts):
    N = np.zeros_like(vs)
    for t in ts:
        a, b, c = vs[list(t)]; n = np.cross(b - a, c - a)
        for k in t: N[k] += n
    return N / np.maximum(np.linalg.norm(N, axis=1), 1e-12)[:, None]

def add_bark(p, bodies, voxel, target, colfn, layer='bark', smooth=2, seg=10, **kw):
    """bodies: [(points, radii)] fused into one trunk; uv = metres along the nearest limb and around it"""
    vs, ts = remesh([closed_tube(pts, rad, seg) for pts, rad in bodies], voxel, target, smooth)
    N = vertex_normals(vs, ts)
    segs = []
    for pts, rad in bodies:
        L = 0.0
        for i, (t, s, q) in zip(range(len(pts) - 1), frames(pts)):
            a, b = pts[i], pts[i + 1]; ln = np.linalg.norm(b - a)
            d = norm(b - a); s2 = norm(s - d * np.dot(s, d))
            segs.append((a, d, ln, (rad[i] + rad[i + 1]) / 2, L, s2, np.cross(d, s2))); L += ln
    A = np.array([s[0] for s in segs]); D = np.array([s[1] for s in segs])
    Ln = np.array([s[2] for s in segs]); R = np.array([s[3] for s in segs])
    P, NN, UV, C, T, ids = [], [], [], [], [], {}
    for t in ts:
        c = vs[list(t)].mean(0)
        h = np.clip(((c - A) * D).sum(1), 0, Ln)
        k = int(np.argmin(np.linalg.norm(c - A - D * h[:, None], axis=1) - R))
        a, d, ln, r, s0, s, q = segs[k]
        ac = math.atan2(np.dot(c - a, q), np.dot(c - a, s))
        tri = []
        for i in t:
            w = vs[i] - a; an = math.atan2(np.dot(w, q), np.dot(w, s))
            an += TAU * round((ac - an) / TAU)
            key = (i, k, round(an, 2))
            if key not in ids:
                ids[key] = len(P); P.append(vs[i]); NN.append(N[i])
                UV.append((s0 + float(np.dot(w, d)), an * max(r, .03))); C.append(colfn(vs[i], N[i]))
            tri.append(ids[key])
        T.append(tuple(tri))
    p.add(P, NN, UV, T, C, layer=layer, **kw)

def add_mesh(p, vs, ts, colfn, layer, angle=40, **kw):
    """triangle mesh with smoothing by angle and box projected uv"""
    fn = []
    for t in ts:
        a, b, c = vs[list(t)]; fn.append(norm(np.cross(b - a, c - a)))
    around = {}
    for i, t in enumerate(ts):
        for k in t: around.setdefault(k, []).append(i)
    cosl = math.cos(math.radians(angle))
    P, N, UV, C, T, ids = [], [], [], [], [], {}
    for i, t in enumerate(ts):
        ax = int(np.argmax(np.abs(fn[i]))); tri = []
        for k in t:
            n = norm(sum((fn[j] for j in around[k] if np.dot(fn[j], fn[i]) > cosl), np.zeros(3)))
            key = (k, ax, tuple(np.round(n, 2)))
            if key not in ids:
                v = vs[k]; ids[key] = len(P); P.append(v); N.append(n)
                UV.append((v[2], v[1]) if ax == 0 else (v[0], v[2]) if ax == 1 else (v[0], v[1]))
                C.append(colfn(v, n))
            tri.append(ids[key])
        T.append(tuple(tri))
    p.add(P, N, UV, T, C, layer=layer, **kw)

def stick(p, pts, rad, c, seg=3, layer='bark', colfn=None, **kw):
    """open tube with pointed or open ends: branches and twigs (cheap: no caps)"""
    pts = [np.array(q, float) for q in pts]
    P, N, UV, C, T = [], [], [], [], []
    L = 0.0; m = seg + 1
    for i, (q0, r, (t, s, q)) in enumerate(zip(pts, rad, frames(pts))):
        if i: L += np.linalg.norm(pts[i] - pts[i - 1])
        for j in range(m):
            a = TAU * j / seg; nn = s * math.cos(a) + q * math.sin(a)
            P.append(q0 + nn * r); N.append(nn); UV.append((L, a * r)); C.append(colfn(P[-1], nn) if colfn else (hexc(c) if isinstance(c, str) else c))
    for i in range(len(pts) - 1):
        for j in range(seg):
            a = i * m + j; T += [(a, a + 1, a + m + 1), (a, a + m + 1, a + m)]
    p.add(P, N, UV, T, C, layer=layer, **kw)

def bow(r, p0, p1, n=3, sag=0.0, wob=0.0):
    """polyline from p0 to p1; sag > 0 arches upward in the middle, wob = random kinks"""
    p0, p1 = np.array(p0, float), np.array(p1, float); ln = np.linalg.norm(p1 - p0)
    out = []
    for i in range(n + 1):
        t = i / n; k = math.sin(math.pi * t)
        j = V(r.uniform(-1, 1), r.uniform(-1, 1), r.uniform(-1, 1)) * wob * ln * (0 < i < n)
        out.append(p0 + (p1 - p0) * t + UP * sag * ln * k + j)
    return out

def taper(r0, r1, n): return [r0 + (r1 - r0) * i / (n - 1) for i in range(n)]

def leaf_card(p, cell, mid, grow, face, L, k, normal, flags, W=None, sway=.6, tint=(1, 1, 1), crop=1.0):
    """card placed by its centre; k = brightness. crop < 1 keeps only the stem end of the atlas cell (leaves without the flower)"""
    if flags & EVERGREEN:     # sideways normals: winter dusts the foliage instead of painting it white
        n = norm(normal)
        if n[1] > .34:
            h = V(n[0], 0, n[2])
            h = norm(h) if np.linalg.norm(h) > .05 else norm(V(face[0], 0, face[2] + .01))
            normal = h * math.sqrt(1 - .34 ** 2) + UP * .34
    grow = norm(grow)
    p.card(cell, mid - grow * L * .5, grow, face, L, W or L, c=tuple(min(1, v * k) for v in tint), normal=normal, flags=flags, sway=sway)
    if crop < 1:          # relative to the stem row, so it holds whichever way the atlas rows run
        v0 = p.V[-4][2][1]
        for q in p.V[-2:]: q[2] = (q[2][0], v0 + (q[2][1] - v0) * crop)

def foliage(p, centre, clumps, cells, n, size, flags, inner=.3, tint=(1, 1, 1), flat=0.0, droop=0.0, bright=(.8, 1.0), wide=1.0, spray=.22):
    """leaf cards in clusters. clumps: [(x, y, z, radius)]; n cards in total, shared by radius^2.
    flat: squash of each cluster. wide: card width / length. spray: share of small sprigs that stick out of the cluster
    and break its round outline. Cards near a cluster's heart are bigger and darker."""
    r = p.rng; centre = np.array(centre, float)
    tot = sum(c[3] ** 2 for c in clumps)
    for x, y, z, rad in clumps:
        c = V(x, y, z); m = max(4, int(round(n * rad * rad / tot)))
        rad3 = V(1, 1 - flat, 1) * rad
        off = r.uniform(0, TAU); tone = r.uniform(.86, 1.08)
        for i in range(m):
            # golden spiral: even cover, so clusters look full from every side and from above
            h = 1 - 2 * (i + .5) / m; a = i * 2.39996 + off; q = math.sqrt(1 - h * h)
            u = norm(V(math.sin(a) * q, h, math.cos(a) * q) + rdir(r) * .45)
            k0 = r.random()
            deep = k0 < inner; out_ = k0 > 1 - spray
            f = r.uniform(.2, .55) if deep else r.uniform(1.0, 1.28) if out_ else r.uniform(.6, .95)
            L = r.uniform(size[0], size[1]) * (1.12 if deep else .68 if out_ else 1.0)
            mid = c + u * rad3 * f
            out = norm(mid - centre)
            grow = norm((u * 1.3 + rdir(r) * .5 - UP * droop) if out_ else (u * .5 + rdir(r) * .8 + UP * (.25 - droop)))
            face = norm(u + rdir(r) * .75 + UP * .2)
            nn = norm(u * .8 + out * .6 + UP * .35)
            k = (r.uniform(.55, .7) if deep else r.uniform(*bright)) * tone * (1.0 if u[1] > -.3 else .86)
            leaf_card(p, r.choice(cells), mid, grow, face, L, k, nn, flags, W=L * wide * r.uniform(.85, 1.1), tint=tint)

def twigs(p, start, clumps, c, r0=.035, n=4, sub=2, up=.2, flat=0.0, flags=0, colfn=None):
    """second and third order branches inside each cluster: what stands there in winter"""
    r = p.rng
    for x, y, z, rad in clumps:
        base = V(*start(x, y, z, rad)); ctr = V(x, y, z)
        for i in range(n):
            a = TAU * (i + r.random() * .6) / n
            tip = ctr + V(math.sin(a), r.uniform(-.3, .9) + up, math.cos(a)) * rad * r.uniform(.6, .9) * V(1, 1 - flat, 1)
            path = bow(r, base, tip, 2, .08, .09)
            stick(p, path, [r0, r0 * .62, .008], c, colfn=colfn, flags=flags, sway=.2)
            for k in range(sub):
                a0 = path[1] + (path[2] - path[1]) * r.uniform(0, .6) if k else path[1]
                d = norm(norm(path[2] - path[0]) * .6 + rdir(r) * .9 + UP * .35)
                stick(p, [a0, a0 + norm(d + rdir(r) * .4) * rad * .56], [r0 * .38, .004], c, colfn=colfn, flags=flags, sway=.3)

def ico(p, ctr, radii, c, sub=1, noise=0.0, smooth=True, **kw):
    """small round thing (fruit, berry, coal). sub 0 = octahedron, 1 = 32 tris"""
    r = p.rng
    vs = [V(1, 0, 0), V(-1, 0, 0), V(0, 1, 0), V(0, -1, 0), V(0, 0, 1), V(0, 0, -1)]
    ts = [(0, 2, 4), (4, 2, 1), (1, 2, 5), (5, 2, 0), (0, 4, 3), (4, 1, 3), (1, 5, 3), (5, 0, 3)]
    for _ in range(sub):
        mid = {}; nt = []
        def mp(a, b):
            k = (min(a, b), max(a, b))
            if k not in mid: mid[k] = len(vs); vs.append(norm(vs[a] + vs[b]))
            return mid[k]
        for a, b, d in ts:
            ab, bd, da = mp(a, b), mp(b, d), mp(d, a); nt += [(a, ab, da), (ab, b, bd), (da, bd, d), (ab, bd, da)]
        ts = nt
    rad = np.array(radii, float)
    P = [np.array(ctr) + v * rad * (1 + r.uniform(-noise, noise)) for v in vs]
    p.add(P, [norm(v / rad) for v in vs], [(v[0] * rad[0], v[1] * rad[1]) for v in vs], ts, c, **kw)

def grapes(p, at, n, rad, col, flags=LEAVES):
    """a hanging bunch: rings of berries narrowing downwards, broad shoulders"""
    r = p.rng; at = V(*at); i = 0; y = 0.0
    for ring, w in ((5, 1.9), (4, 1.6), (3, 1.15), (2, .75), (1, 0)):
        for k in range(ring):
            if i >= n + 3: return
            a = TAU * k / ring + i * .7
            q = at + V(math.sin(a) * rad * w, -y - rad + r.uniform(-.4, .4) * rad, math.cos(a) * rad * w)
            ico(p, q, (rad, rad * 1.12, rad), shade(col, r.uniform(.82, 1.18)), sub=0, flags=flags)
            i += 1
        y += rad * 1.5

# ---------------------------------------------------------------- trees
def roots(r, base_r, n=4, reach=2.0):
    out = []
    a0 = r.uniform(0, TAU)
    for i in range(n):
        a = a0 + TAU * i / n + r.uniform(-.3, .3); d = V(math.sin(a), 0, math.cos(a))
        out.append(([d * base_r * .2 + V(0, base_r * 1.7, 0), d * base_r * .95 + V(0, base_r * .45, 0), d * base_r * reach + V(0, -.04, 0)],
                    [base_r * .5, base_r * .36, base_r * .13]))
    return out

def bark_col(base, dark, light, scale=.35, seed=1.0):
    def f(q, n):
        a = vnoise(q, scale, seed); b = vnoise(q, scale * .35, seed + 5)
        col = mix(base, light if a > 0 else dark, min(1, abs(a) * 1.8))
        return shade(col, 1 + b * .18)
    return f

def crt_tree_olive(p):
    r = p.rng; bc = bark_col('#857d6e', '#514a40', '#a8a190', .18)
    bodies = []
    # three thick strands that fuse at foot and fork and part in between: the old, fluted, hollow olive trunk
    for i in range(3):
        a0 = TAU * i / 3 + .4; pts, rad = [], []
        for k in range(7):
            t = k / 6; a = a0 + t * 1.5
            rr = .085 + .065 * math.sin(math.pi * t) + r.uniform(-.025, .025)
            pts.append(V(math.sin(a) * rr + .13 * math.sin(t * 2.6), t * 1.36 - .02, math.cos(a) * rr))
            rad.append(.165 - .075 * t + r.uniform(-.02, .02))
        bodies.append((pts, rad))
    bodies += roots(r, .29, 5, 1.85)
    for k in range(6):   # burls
        a = r.uniform(0, TAU); y = r.uniform(.2, 1.1)
        bodies.append(([V(math.sin(a) * .15, y, math.cos(a) * .15), V(math.sin(a) * .27, y + .07, math.cos(a) * .27)], [.1, .055]))
    clumps = [(-1.12, 2.28, .2, .37), (-.72, 2.02, -.2, .30), (1.1, 2.4, -.12, .39), (.74, 2.08, .25, .30), (.12, 3.05, .05, .38),
              (-.38, 2.2, -.82, .35), (.34, 2.24, .8, .36), (-.75, 2.84, .4, .34), (.7, 2.9, -.36, .35), (-.6, 2.62, -.5, .30),
              (.8, 2.64, .46, .31), (-.1, 2.48, .08, .34), (.0, 3.26, .1, .22), (-1.3, 2.55, -.2, .24), (1.32, 2.72, .15, .24), (-.1, 2.75, .6, .27), (.2, 2.62, -.7, .27)]
    heads = [V(-.72, 2.0, .12), V(.7, 2.12, -.05), V(.02, 2.5, .0), V(-.22, 1.98, -.5), V(.22, 2.02, .48)]
    for i, h in enumerate(heads):
        a = TAU * (i % 3) / 3 + .4 + 1.5
        start = V(math.sin(a) * .07 + .07, 1.2, math.cos(a) * .07)
        path = bow(r, start, h, 3, .09, .1)
        bodies.append((path, [.105, .08, .056, .034]))
    add_bark(p, bodies, .022, 1100, bc, smooth=2)
    def start(x, y, z, rad):
        return min(heads, key=lambda h: np.linalg.norm(h - V(x, y, z)))
    twigs(p, start, clumps, '#8d8676', r0=.028, n=3, sub=2)
    # light, airy, silvery
    foliage(p, (0, 2.3, 0), clumps, ['olive_a', 'olive_b'], 500, (.21, .33), EVERGREEN, inner=.2, bright=(.9, 1.0), wide=.8, spray=.3, tint=(1.0, 1.0, .97))

def crt_tree_fruit(p):
    r = p.rng; bc = bark_col('#6e5f52', '#4a3e34', '#8c7d6c', .22)
    trunk = [V(0, -.02, 0), V(.03, .4, .01), V(-.04, .82, -.02), V(.0, 1.2, .0)]
    bodies = [(trunk, [.17, .13, .115, .11])] + roots(r, .15, 4, 2.0)
    heads = [V(-.68, 2.1, .2), V(.7, 2.05, -.12), V(.02, 2.55, .05), V(-.12, 2.05, -.66), V(.18, 2.1, .66)]
    for h in heads:
        bodies.append((bow(r, V(h[0] * .05, 1.1, h[2] * .05), h, 3, .1, .06), [.085, .066, .048, .03]))
    add_bark(p, bodies, .02, 700, bc)
    clumps = [(-1.0, 2.25, .15, .52), (1.0, 2.2, -.1, .52), (.05, 3.02, .0, .50), (-.2, 2.25, -.95, .50), (.25, 2.2, .95, .50),
              (-.65, 2.8, .5, .48), (.68, 2.85, -.45, .48), (-.6, 2.7, -.55, .44), (.65, 2.65, .55, .44), (.0, 2.35, .05, .55)]
    def start(x, y, z, rad): return min(heads, key=lambda h: np.linalg.norm(h - V(x, y, z)))
    twigs(p, start, clumps, '#6e5f52', r0=.03, n=4, sub=1)
    foliage(p, (0, 2.3, 0), clumps, ['broad_a', 'broad_b'], 430, (.24, .37), LEAVES, inner=.26, wide=.82, droop=.15, spray=.26)
    foliage(p, (0, 2.3, 0), [(x, y, z, rad * 1.04) for x, y, z, rad in clumps], ['blossom'], 240, (.15, .23), BLOOM, inner=.1, bright=(.9, 1.0), wide=.85)
    # plums: purple dots under the leaves
    for x, y, z, rad in clumps[:9]:
        for k in range(3):
            d = norm(V(x, y - 2.45, z) + rdir(r) * .7)
            q = V(x, y, z) + d * rad * .93 + V(0, -.05, 0)
            ico(p, q, (.028, .034, .028), '#5c2f55', sub=0, flags=LEAVES)

def crt_tree_pomegranate(p):
    r = p.rng; bc = bark_col('#8a7660', '#5e4e3d', '#a8957c', .14)
    stems = []; bodies = []
    for i in range(6):
        a = TAU * i / 6 + r.uniform(-.35, .35); d = V(math.sin(a), 0, math.cos(a))
        tip = d * r.uniform(.45, .65) + V(0, r.uniform(1.45, 1.75), 0)
        mid = d * r.uniform(.18, .26) + V(0, .7, 0) + V(r.uniform(-.1, .1), 0, r.uniform(-.1, .1))
        pts = [d * .09 + V(0, -.02, 0), d * .13 + V(0, .33, 0), mid, (mid + tip) / 2 + d * .12, tip]
        bodies.append((pts, [.062, .046, .038, .030, .022])); stems.append(tip)
    bodies.append(([V(0, -.03, 0), V(0, .16, 0)], [.17, .11]))
    add_bark(p, bodies, .014, 520, bc, smooth=1, seg=8)
    for i in range(5):   # suckers from the foot
        a = r.uniform(0, TAU); d = V(math.sin(a), 0, math.cos(a))
        stick(p, [d * .12, d * .25 + V(0, .45, 0), d * r.uniform(.3, .45) + V(0, r.uniform(.7, 1.0), 0)], [.014, .01, .004], '#8a7660')
    clumps = [(-.62, 1.65, .1, .40), (.62, 1.62, -.05, .40), (.0, 2.18, 0, .42), (-.1, 1.6, -.62, .40), (.12, 1.62, .62, .40),
              (-.45, 2.0, .35, .36), (.45, 2.05, -.3, .36), (-.42, 1.95, -.38, .34), (.45, 1.9, .38, .34), (.0, 1.55, 0, .45),
              (-.5, 1.1, .3, .28), (.48, 1.15, -.28, .28)]
    def start(x, y, z, rad):
        return min(stems, key=lambda h: np.linalg.norm(h - V(x, y, z))) * V(1, .92, 1)
    twigs(p, start, clumps, '#8a7660', r0=.022, n=3, sub=1)
    foliage(p, (0, 1.6, 0), clumps, ['shrub', 'broad_a', 'broad_b'], 450, (.17, .27), LEAVES, inner=.24, tint=(.95, 1.0, .8), wide=.72, spray=.28)
    for x, y, z, rad in clumps[:11]:
        d = norm(V(x, y - 1.6, z) + rdir(r) * .5 + V(0, -.1, 0))
        q = V(x, y, z) + d * (rad + .08)
        k = r.uniform(.058, .072)
        col = r.choice(['#b02a24', '#c03a22', '#9c1f2c'])
        ico(p, q, (k, k * .93, k), col, sub=1, noise=.03, flags=LEAVES)
        for j in range(5):   # the little crown of the fruit
            a = TAU * j / 5; e = V(math.sin(a), 0, math.cos(a))
            base = q + V(0, -k * .88, 0)
            p.tri_soup([[base + e * k * .28, base + e * k * .34 + V(0, -k * .42, 0), base + V(math.sin(a + 1.2), 0, math.cos(a + 1.2)) * k * .28]], shade(col, .8), flags=LEAVES)
            p.tri_soup([[base + e * k * .28, base + V(math.sin(a + 1.2), 0, math.cos(a + 1.2)) * k * .28, base + e * k * .34 + V(0, -k * .42, 0)]], shade(col, .8), flags=LEAVES)

def plane_bark(q, n):
    """plane tree: flakes of cream, olive and grey bark; darker, rough foot"""
    a = vnoise(q, .30, 3.0) + .5 * vnoise(q, .12, 9.0); b = vnoise(q, .22, 14.0)
    col = hexc('#a29980')
    if a > .07: col = hexc('#d6cfb2')
    elif a < -.09: col = hexc('#6e6c50')
    if b > .26: col = hexc('#857a6c')
    foot = max(0.0, 1 - q[1] / 1.0)
    return mix(col, '#6c6155', foot * .8)

def crt_tree_plane(p):
    r = p.rng
    trunk = [V(0, -.04, 0), V(.02, .55, .0), V(-.05, 1.25, .03), V(.02, 1.95, .0), V(.0, 2.5, -.02)]
    bodies = [(trunk, [.47, .36, .325, .31, .27])] + roots(r, .42, 6, 1.9)
    heads = []
    limbs = [(V(-1.5, 4.3, .45), .20), (V(1.55, 4.5, -.35), .20), (V(.15, 5.6, .1), .21), (V(-.35, 4.1, -1.45), .17), (V(.45, 3.9, 1.45), .17)]
    for h, rr in limbs:
        st = V(h[0] * .08, 2.15 + r.uniform(-.2, .25), h[2] * .08)
        path = bow(r, st, h, 4, .10, .05)
        bodies.append((path, taper(rr, .085, 5))); heads.append(h)
    for a, y in ((1.1, 1.5), (3.9, 2.0)):   # knots where old limbs were cut
        d = V(math.sin(a), 0, math.cos(a))
        bodies.append(([d * .24 + V(0, y, 0), d * .42 + V(0, y + .1, 0)], [.13, .09]))
    add_bark(p, bodies, .035, 950, plane_bark, smooth=3, seg=12)
    clumps = [(-1.75, 4.6, .5, .72), (1.75, 4.8, -.4, .72), (-.4, 4.4, -1.7, .7), (.5, 4.2, 1.7, .7),
              (-1.55, 5.8, -.55, .76), (1.5, 6.0, .55, .76), (.15, 7.15, .05, .82), (-.8, 6.6, .9, .72), (.85, 6.7, -.85, .72),
              (.55, 5.3, 1.35, .7), (-.6, 5.5, -1.25, .7), (-1.2, 3.75, -.7, .52), (1.25, 3.85, .8, .52), (.0, 6.0, .0, .8), (-1.35, 5.1, 1.1, .6), (1.35, 5.2, -1.15, .6)]
    # second level: thick branches from the limb ends to the clusters
    subs = []
    for x, y, z, rad in clumps:
        h = min(heads, key=lambda h: np.linalg.norm(h - V(x, y, z)))
        end = V(x, y - rad * .2, z)
        path = bow(r, h - norm(h - V(0, 2.3, 0)) * .15, end, 3, .10, .07)
        stick(p, path, [.085, .066, .048, .032], None, seg=5, colfn=plane_bark)
        subs.append(end)
    def start(x, y, z, rad): return (x, y - rad * .2, z)
    twigs(p, start, clumps, '#8f8772', r0=.032, n=4, sub=2)
    foliage(p, (0, 5.2, 0), clumps, ['broad_a', 'broad_b'], 720, (.34, .54), LEAVES, inner=.26, flat=.12, wide=.8, droop=.12, spray=.25)

def crt_tree_poplar(p):
    r = p.rng
    bc = bark_col('#b3ac98', '#6f685a', '#c9c3b0', .28)
    def foot(q, n): return mix(bc(q, n), '#6a6154', max(0, 1 - q[1] / 1.4))
    trunk = [V(0, -.04, 0), V(.01, .6, .0), V(-.02, 2.2, .01), V(.02, 4.2, -.01), V(.0, 6.2, .0), V(.01, 7.6, .0), V(.0, 8.6, .0)]
    rad = [.23, .15, .125, .095, .065, .038, .012]
    bodies = [(trunk, rad)] + roots(r, .19, 4, 1.8)
    add_bark(p, bodies, .022, 430, foot, seg=8)
    def trunk_r(y): return float(np.interp(y, [t[1] for t in trunk], rad))
    n = 26
    for i in range(n):
        t = i / (n - 1); y = 1.25 + t * 6.7
        a = i * 2.39996; spread = math.sin(math.pi * min(1, .16 + t * .84)) ** .6 if t < .99 else .2
        ln = .46 * spread + .14
        d = V(math.sin(a), 0, math.cos(a)); side = V(d[2], 0, -d[0])
        # branches leave low and turn steeply upward
        st = V(0, y - .3, 0); mid = d * ln * .72 + V(0, y + .12, 0); tip = d * ln * .9 + V(0, y + .85, 0)
        stick(p, [st, mid, tip], [trunk_r(y) * .62, max(.016, trunk_r(y) * .38), .006], '#a49d8a')
        for k in (-1, 1):
            s0 = st + (mid - st) * r.uniform(.6, 1.0)
            e = s0 + side * k * r.uniform(.1, .2) + d * .05 + V(0, r.uniform(.45, .7), 0)
            stick(p, [s0, e], [.013, .003], '#9a9380')
        for k in range(3):                   # broom of upright shoots: the winter silhouette
            s0 = mid + (tip - mid) * (k * .4)
            a2 = a + r.uniform(-1.6, 1.6)
            stick(p, [s0, s0 + V(math.sin(a2) * .09, r.uniform(.3, .55), math.cos(a2) * .09)], [.008, .002], '#8f8878')
    m = 640
    for i in range(m):
        t = (i + .5) / m; y = 1.35 + t * 7.4 + r.uniform(-.15, .15)
        rr = float(np.interp(y, [1.2, 2.2, 3.6, 5.6, 7.2, 8.4, 9.0], [.28, .62, .7, .62, .42, .2, .05])) * (1 + .5 * vnoise((0, y, i % 3), .7, 2.0))
        a = i * 2.39996 + r.uniform(-.3, .3); d = V(math.sin(a), 0, math.cos(a))
        deep = i % 4 == 0
        L = r.uniform(.27, .4) * (.72 if y > 7.8 else 1)
        mid = d * max(0, rr * (r.uniform(.15, .45) if deep else r.uniform(.6, 1.0))) + V(0, y, 0)
        grow = norm(UP * 1.2 + d * .3 + rdir(r) * .25)          # poplar twigs stand upright
        face = norm(d + rdir(r) * .8)
        leaf_card(p, 'poplar', mid, grow, face, L, r.uniform(.58, .7) if deep else r.uniform(.82, 1.0),
                  norm(d * 1.4 + UP * .5), LEAVES, W=L * .8, tint=(.95, 1.0, .85))

def crt_tree_pine(p):
    """black pine: straight reddish grey trunk, irregular flat tiers"""
    r = p.rng
    bc = bark_col('#77614f', '#4a3b30', '#96806a', .16)
    trunk = [V(0, -.04, 0), V(.03, .55, 0), V(-.03, 2.0, .02), V(.04, 3.6, -.02), V(.0, 4.8, .0), V(.02, 5.8, 0)]
    rad = [.22, .15, .12, .085, .05, .012]
    add_bark(p, [(trunk, rad)] + roots(r, .17, 4, 1.8), .02, 300, bc, seg=8)
    def tr(y): return V(float(np.interp(y, [t[1] for t in trunk], [t[0] for t in trunk])), y, 0)
    tiers = [(2.1, 1.12, 3), (2.75, 1.22, 4), (3.45, 1.08, 4), (4.15, .85, 4), (4.8, .62, 3), (5.3, .4, 3)]
    a = .5
    clumps = []
    for y, reach, n in tiers:
        a += 1.1
        for i in range(n):
            an = a + TAU * i / n + r.uniform(-.25, .25); d = V(math.sin(an), 0, math.cos(an))
            ln = reach * r.uniform(.82, 1.08); yy = y + r.uniform(-.2, .2)
            tip = tr(yy) + d * ln + V(0, .12, 0)
            path = [tr(yy - .12), tr(yy) + d * ln * .5 + V(0, -.04, 0), tip]
            stick(p, path, [.05 * reach + .01, .03 * reach + .008, .008], '#6d594a', seg=3)
            for k in (-1, 1):
                s0 = path[1]; e = s0 + (d * .5 + V(d[2], .2, -d[0]) * k * .6) * ln * .45
                stick(p, [s0, e], [.018, .004], '#6d594a')
            c = tr(yy) + d * ln * .72 + V(0, .14, 0)
            clumps.append((c[0], c[1], c[2], .24 + .2 * reach))
            if reach > .8: q = tr(yy) + (d * .5 + V(d[2], .2, -d[0]) * r.choice((-1, 1)) * .6) * ln * .75; clumps.append((q[0], q[1] + .1, q[2], .2 + .12 * reach))
    clumps.append((0, 5.72, 0, .3))
    for y in (2.6, 3.3, 4.0, 4.6): clumps.append((r.uniform(-.15, .15), y, r.uniform(-.15, .15), .42))
    # dead stubs below the crown
    for k in range(4):
        an = r.uniform(0, TAU); y = r.uniform(.9, 1.8); d = V(math.sin(an), 0, math.cos(an))
        stick(p, [tr(y), tr(y) + d * r.uniform(.2, .34) + V(0, .04, 0)], [.028, .006], '#5d4d40')
    # cushions of needles on the branch ends: small sprigs that all point up and outwards, flat below, trunk and air between
    tot = sum(c[3] ** 2 for c in clumps)
    for x, y, z, rr in clumps:
        c = V(x, y, z); m = max(7, int(round(470 * rr * rr / tot))); off = r.uniform(0, TAU); tone = r.uniform(.88, 1.06)
        for i in range(m):
            an = i * 2.39996 + off; f = math.sqrt((i + .5) / m)
            d = V(math.sin(an), 0, math.cos(an)); low = i % 4 == 3
            mid = c + d * rr * f * r.uniform(.8, 1.02) + V(0, (1 - f * f) * rr * .42 + r.uniform(-.05, .05) - (rr * .16 if low else 0), 0)
            grow = norm(d * (.35 + .75 * f) + UP * r.uniform(.45, 1.0) + rdir(r) * .22)
            face = norm(d * r.uniform(-.4, .8) + rdir(r) * .8 + UP * .25)
            L = r.uniform(.27, .39) * (.8 if y > 5.2 else 1)
            leaf_card(p, r.choice(['pine_a', 'pine_b']), mid, grow, face, L, (r.uniform(.5, .62) if low else r.uniform(.84, 1.0)) * tone,
                      norm(d * f + UP * .9), EVERGREEN, W=L * .62, tint=(1.0, 1.0, .9))

def crt_tree_cypress(p):
    r = p.rng
    add_bark(p, [([V(0, -.03, 0), V(0, .3, 0), V(.01, 1.2, 0)], [.13, .085, .06])] + roots(r, .1, 3, 1.7), .016, 120, bark_col('#6e5a49', '#46382d', '#8a7663', .1), seg=7)
    stick(p, [V(0, 1.1, 0), V(0, 3.5, 0), V(0, 5.7, 0)], [.06, .035, .008], '#5d4b3c', seg=4)
    ys = [.35, .7, 1.5, 2.9, 4.2, 5.2, 5.75, 6.05]; rs = [.14, .36, .50, .47, .34, .2, .09, .01]
    def scale_card(y, a, f, L, k):
        rr = float(np.interp(y, ys, rs)) * (1 + .22 * vnoise((a % TAU, y, 0), .5, 7.0)); d = V(math.sin(a), 0, math.cos(a))
        W = min(L * .5, rr * 1.7 + .07)
        mid = d * max(0, rr * f - W * .2) + V(0, y, 0)
        grow = norm(UP + d * .1 + rdir(r) * .12)
        leaf_card(p, r.choice(['pine_a', 'pine_b']), mid, grow, norm(d + rdir(r) * .7), L, k, norm(d + UP * .45), EVERGREEN,
                  W=W, tint=(.8, .92, .84))
    n = 430
    for i in range(n):
        t = (i + .5) / n; y = .6 + t * 5.05 + r.uniform(-.12, .12)
        scale_card(y, i * 2.39996, r.uniform(.72, 1.02), r.uniform(.26, .4) * (1.08 - t * .35), r.uniform(.7, 1.0))
    for i in range(44):
        y = .65 + 4.6 * (i + .5) / 44
        scale_card(y, i * 2.39996 + 1.3, .3, .6, r.uniform(.48, .6))
    for k, y in enumerate((5.5, 5.7, 5.9)):
        for a in range(2):
            scale_card(y, a * math.pi / 2 + k, 0.0, .36 - k * .05, .9)

# ---------------------------------------------------------------- pots and plants
def round_leaf(p, c, n, rad, col, flags, cup=.2):
    """one scalloped, cupped leaf (sunflower), two sided"""
    r = p.rng; c = V(*c); n = norm(n)
    s = norm(np.cross(n, V(.3, .1, 1))); t = np.cross(n, s); a0 = r.uniform(0, TAU); m = 7
    ring = []
    for k in range(m):
        a = a0 + TAU * k / m; rr = rad * (1 if k % 2 == 0 else .86) * r.uniform(.93, 1.05)
        if k == 0: rr *= .45                      # the notch at the stalk
        ring.append(c + (s * math.cos(a) + t * math.sin(a)) * rr + n * rad * cup * r.uniform(.6, 1.3))
    P = [c] + ring
    cs = [shade(col, .8)] + [shade(col, r.uniform(.95, 1.12)) for _ in ring]
    for sg in (1, -1):
        T = [(0, k + 1, (k + 1) % m + 1) if sg > 0 else (0, (k + 1) % m + 1, k + 1) for k in range(m)]
        p.add(P, [n] * (m + 1), None, T, cs, flags=flags, ao=False)

def leaf_mound(p, y, rad, n, L, cell='geranium', crop=.44, tint=(1, 1, 1)):
    """leaves of a pot plant spilling over the rim: stem-end crops of the atlas, lying nearly flat"""
    r = p.rng
    for i in range(n):
        a = i * 2.39996 + .5; d = V(math.sin(a), 0, math.cos(a)); h = (i + .5) / n
        mid = d * rad * (1.0 - .55 * h) * r.uniform(.85, 1.12) + V(0, y + .09 * h + r.uniform(-.012, .012), 0)
        grow = norm(d + UP * (r.uniform(-.25, .3) + h * .5))
        leaf_card(p, cell, mid, grow, norm(UP + d * .45 + rdir(r) * .3), L * r.uniform(.85, 1.15), r.uniform(.78, 1.0),
                  norm(d + UP), EVERGREEN, W=L * 1.15, tint=tint, crop=crop)

def crt_pot_geranium(p):
    r = p.rng; clay = '#a85c3a'
    c = dict(layer='tile', tint=1.0)
    p.lathe([(0, 0), (.088, 0), (.096, .012), (.098, .02), (.088, .022)], shade(clay, .85), seg=12, **c)     # saucer
    p.lathe([(.072, .018), (.078, .022), (.108, .17), (.122, .172), (.125, .2), (.119, .207), (.106, .207), (.101, .19), (.098, .178)],
            '#b5653f', seg=12, **c)
    p.lathe([(.099, .178), (.06, .188), (0, .192)], '#4a3626', seg=12, layer='soil')
    for i in range(6):               # flower stems at different heights so the heads stay apart and leaves show between
        a = i * 2.39996; d = V(math.sin(a), 0, math.cos(a))
        lean = [.08, .5, .75, .45, .8, .6][i]; h = [.3, .25, .2, .27, .22, .18][i]
        grow = norm(UP + d * lean); side = V(d[2], 0, -d[0])
        p.card('geranium', d * .02 + V(0, .18, 0), grow, norm(np.cross(side, grow)), h, h * .8,
               c=shade('#ffffff', r.uniform(.86, 1.0)), normal=norm(d + UP * .4), flags=EVERGREEN, sway=.3)
    leaf_mound(p, .208, .115, 18, .085)

def crt_tin_planter(p):
    """square olive oil tin, painted, with a flowering plant"""
    r = p.rng; base = '#e8e6e0'
    m = dict(layer='metal', tint=1.0)
    w, h = .235, .27
    p.box(0, .004, 0, w, h, w, base, bevel=.012, skip='Y', **m)
    for y in (.0, h - .012):                                   # rolled seams
        for sx, sz, ww, dd in ((0, 1, w + .012, .012), (0, -1, w + .012, .012), (1, 0, .012, w - .012), (-1, 0, .012, w - .012)):
            p.box(sx * w / 2, y, sz * w / 2, ww, .016, dd, shade(base, .78), bevel=0, **m)
    for y in (.12,):                                      # pressed ribs
        p.box(0, y, w / 2 + .001, w - .05, .011, .006, shade(base, .93), bevel=0, skip='z', **m)
        p.box(0, y, -w / 2 - .001, w - .05, .011, .006, shade(base, .93), bevel=0, skip='Z', **m)
    i_ = w / 2 - .004; inner = shade(base, .6)
    for a, b in (((-i_, i_), (i_, i_)), ((i_, i_), (i_, -i_)), ((i_, -i_), (-i_, -i_)), ((-i_, -i_), (-i_, i_))):
        p.tri_soup([[(a[0], h - .05, a[1]), (b[0], h - .05, b[1]), (b[0], h + .004, b[1]), (a[0], h + .004, a[1])][::-1]], inner, **m)
    p.box(0, h - .04, 0, w - .012, .006, w - .012, '#4a3626', bevel=0, skip='yxXzZ', layer='soil')
    p.tube([(-w / 2 - .004, h - .03, 0), (-w / 2 - .022, h - .08, 0), (-w / 2 - .016, h - .15, 0)], .0035, '#6e6862', seg=4, layer='metal')
    for i in range(6):
        a = i * 2.39996; d = V(math.sin(a), 0, math.cos(a))
        lean = 0 if i < 2 else r.uniform(.3, .6)
        side = V(d[2], 0, -d[0]) if i >= 2 else V(1 - i, 0, i)
        L = r.uniform(.28, .31) if i < 2 else r.uniform(.2, .26)
        p.card('rose' if i % 3 != 2 else 'geranium', d * (0 if i < 2 else .02) + V(0, h - .045, 0), norm(UP + d * lean), norm(np.cross(side, norm(UP + d * lean))), L, L * .9,
               c=shade('#ffffff', r.uniform(.84, 1.0)), normal=norm(d + UP * .4), flags=EVERGREEN, sway=.3)
    leaf_mound(p, h - .005, .10, 11, .085)
    for sx, sz in ((-1, 1), (1, -1), (1, 1)):                   # rust creeping up from the foot and the seams
        p.tri_soup([[V(sx * (w / 2 + .0015), .016, sz * (w / 2 - .09)), V(sx * (w / 2 + .0015), .016, sz * (w / 2 - .015)), V(sx * (w / 2 + .0015), .016 + r.uniform(.03, .07), sz * (w / 2 - .03))][::(1 if sx * sz < 0 else -1)]], '#7a5236', layer='metal')

def crt_bush(p):
    """box shrub, clipped now and then: a few uneven lobes with a ragged skin"""
    r = p.rng
    for i in range(7):
        a = TAU * i / 7; d = V(math.sin(a), 0, math.cos(a))
        stick(p, [d * .05, d * .15 + V(0, .2, 0), d * .28 + V(0, .42, 0)], [.022, .014, .005], '#6e5c47')
    lobes = [(0, .42, 0, .26), (-.21, .28, .08, .21), (.22, .29, -.05, .22), (.05, .26, .22, .2), (-.07, .27, -.21, .2), (.13, .45, .1, .17), (-.15, .46, -.04, .16)]
    tot = sum(q[3] ** 2 for q in lobes)
    for x, y, z, rad in lobes:
        c = V(x, y, z); m = int(round(380 * rad * rad / tot)); off = r.uniform(0, TAU)
        for i in range(m):
            h = 1 - 1.75 * (i + .5) / m; a = i * 2.39996 + off; q = math.sqrt(max(0, 1 - h * h))
            u = norm(V(math.sin(a) * q, h, math.cos(a) * q) + rdir(r) * .3)
            sprig = i % 7 == 6
            mid = c + u * rad * (r.uniform(1.0, 1.18) if sprig else r.uniform(.72, .95))
            mid[1] = max(mid[1], .09)
            L = r.uniform(.105, .155) * (.8 if sprig else 1)
            grow = norm(u * (1.2 if sprig else .35) + rdir(r) * .7 + UP * .3)
            leaf_card(p, 'shrub', mid, grow, norm(u + rdir(r) * .6), L, r.uniform(.68, 1.0) if h > -.3 else r.uniform(.55, .7),
                      norm(u + UP * .3), EVERGREEN, W=L * .95, tint=(.86, .98, .76))
    for i in range(14):                                                     # dark heart
        a = i * 2.39996; d = V(math.sin(a), 0, math.cos(a))
        leaf_card(p, 'shrub', d * .13 + V(0, .27 + .012 * i, 0), norm(d + UP), norm(d + rdir(r)), .3, .5, norm(d + UP), EVERGREEN, tint=(.84, .95, .76))

def vine_stem(p, pts, rad, seg=5):
    stick(p, pts, rad, '#6b5744', seg=seg)

def crt_vine_wall(p):
    r = p.rng
    bc = bark_col('#6b5744', '#46382b', '#8a755e', .12)
    trunk = [V(-.52, -.03, .1), V(-.44, .32, .08), V(-.55, .68, .075), V(-.43, 1.05, .07), V(-.48, 1.45, .065), V(-.34, 1.78, .06)]
    twine = [V(-.44, -.03, .13), V(-.53, .34, .11), V(-.45, .7, .1), V(-.52, 1.02, .085), V(-.45, 1.4, .06)]
    add_bark(p, [(trunk, [.07, .052, .046, .04, .034, .028]), (twine, [.032, .025, .022, .018, .012])], .011, 420, bc, seg=8, smooth=1)
    canes = [[V(-.34, 1.78, .06), V(-.1, 2.04, .06), V(.3, 2.16, .065), V(.7, 2.08, .06), V(.9, 1.86, .06)],
             [V(-.48, 1.45, .065), V(-.1, 1.6, .06), V(.25, 1.52, .065), V(.55, 1.66, .06), V(.84, 1.45, .06)],
             [V(-.34, 1.78, .06), V(-.55, 2.1, .06), V(-.86, 2.12, .05)],
             [V(-.43, 1.05, .07), V(-.66, 1.3, .06), V(-.86, 1.62, .05)],
             [V(.25, 1.52, .065), V(.42, 1.22, .07), V(.38, .95, .065)],
             [V(.3, 2.16, .065), V(.34, 2.36, .05)],
             [V(-.55, .68, .075), V(-.74, .8, .06), V(-.8, 1.0, .05)]]
    for c in canes:
        vine_stem(p, c, taper(.022, .007, len(c)), seg=4)
    for c in canes:                                   # last year's side shoots: what hangs on the wall in winter
        for a, b in zip(c, c[1:]):
            m = (a + b) / 2
            e = m + V(r.uniform(-.14, .14), r.uniform(-.2, .14), r.uniform(.0, .04))
            stick(p, [m, e], [.006, .002], '#7a6348')
    # leaves hang from the canes: thick near the old wood, single sprigs at the tips
    def card(x, y, k, L, dx):
        mid = V(max(-.86, min(.86, x)), min(2.24, y), r.uniform(.09, .17))
        grow = norm(V(dx + r.uniform(-.7, .7), r.uniform(-1, .15), r.uniform(-.1, .15)))
        face = norm(V(r.uniform(-.45, .45), r.uniform(-.05, .6), 1))
        leaf_card(p, 'vine', mid, grow, face, L, k, norm(V(mid[0] * .3 + r.uniform(-.3, .3), .55, 1)), LEAVES, W=L * .95)
    for j, c in enumerate(canes):
        lens = [np.linalg.norm(b - a) for a, b in zip(c, c[1:])]; total = sum(lens)
        n = int(total / .034)
        for i in range(n):
            t = (i + .5) / n * total; k = 0
            while t > lens[k]: t -= lens[k]; k += 1
            q = c[k] + (c[k + 1] - c[k]) * t / lens[k]
            tip = i > n * .8
            spread = .09 if tip else .2
            L = r.uniform(.14, .19) if tip else r.uniform(.18, .27)
            card(q[0] + r.gauss(0, spread * .8), q[1] + r.gauss(-.07, spread * .8), r.uniform(.62, .76) if i % 3 == 0 else r.uniform(.84, 1.0), L, (q[0] + .3) * .2)
    for x, y in ((-.55, 1.85), (-.15, 1.85), (.2, 1.85), (.6, 1.85), (-.6, 1.55), (.0, 1.35), (.55, 1.3)):      # body of the crown
        for i in range(7): card(x + r.uniform(-.17, .17), y + r.uniform(-.14, .14), r.uniform(.62, .92), r.uniform(.19, .28), 0)
    for x, y, sx in ((-.86, 2.12, -1), (.9, 1.86, 1), (.34, 2.36, .3), (-.8, 1.0, -.4), (.38, .95, .2), (.84, 1.45, .6)):      # curling tendrils
        q = V(x, y, .07)
        stick(p, [q, q + V(sx * .07, .06, .02), q + V(sx * .1, -.01, .03), q + V(sx * .07, -.04, .03)], [.005, .004, .003, .002], '#8a9a48', flags=LEAVES, layer='flat')
    for x, y in ((-.62, 1.3), (-.2, 1.44), (.22, 1.34), (.6, 1.5), (.42, .96), (-.04, 1.9)):
        stick(p, [V(x, y + .1, .1), V(x, y, .22)], [.004, .003], '#7a8a40', flags=LEAVES)
        grapes(p, (x, y, .22), 11, .022, '#4e2c52' if r.random() < .6 else '#98a84a')

def crt_arbour_vine_3x3(p):
    r = p.rng; wood = hexc('#e9dfd2'); W = dict(layer='wood', tint=1.0)
    H = 2.3
    for sx in (-1, 1):
        for sz in (-1, 1):
            x, z = sx * 1.35, sz * 1.35
            p.box(x, -.02, z, .24, .14, .24, '#8d857a', bevel=.02, layer='rock')                    # stone foot
            p.board(x, .11, z, .115, H - .11, .115, wood, wobble=.004, bevel=.014, **W)
            for dx, dz in ((-sx, 0), (0, -sz)):                                             # knee braces
                a = V(x, H - .48, z); b = V(x + dx * .42, H - .03, z + dz * .42)
                p.tube([a, b], .033, wood, seg=4, **W)
    for sz in (-1, 1): p.board(0, H, sz * 1.35, 2.98, .12, .1, wood, bevel=.012, **W)          # beams
    for i in range(5): p.board(-1.32 + i * .66, H + .12, 0, .075, .075, 2.98, wood, bevel=.01, **W)
    for i in range(4):
        z = -1.05 + i * .7
        p.tube([(-1.46, H + .215, z + r.uniform(-.04, .04)), (0, H + .22, z + r.uniform(-.04, .04)), (1.46, H + .215, z + r.uniform(-.04, .04))], .022, shade(wood, .85), seg=5, **W)
    bc = bark_col('#6f5a46', '#47382a', '#8d7760', .12)
    for x, z, turn in ((-1.35, 1.35, 1.0), (1.35, -1.35, -1.0)):
        for s in range(2):
            pts = []
            for k in range(11):
                t = k / 10; a = turn * t * 4.2 + s * math.pi + r.uniform(-.45, .45)
                rr = .10 - .015 * t + (.08 if k == 0 else r.uniform(-.012, .03))
                pts.append(V(x + math.sin(a) * rr, t * (H + .2), z + math.cos(a) * rr))
            pts.append(V(x * .75, H + .27, z * .75))
            vine_stem(p, pts, taper(.042 - s * .012, .016, len(pts)), seg=5)
    canes = []
    for x, z in ((-1.0, 1.0), (1.0, -1.0)):
        for tx, tz in ((-x, z), (x, -z), (0, 0), (-x * .7, -z * .2), (-x * .1, -z * .9)):
            path = bow(r, V(x, H + .26, z), V(tx * 1.15 + r.uniform(-.15, .15), H + .25, tz * 1.15 + r.uniform(-.15, .15)), 4, .0, .07)
            for q in path[1:]: q[1] = H + .25 + r.uniform(-.02, .05)
            vine_stem(p, path, taper(.017, .006, 5), seg=3)
            canes.append(path)
    # canopy: jittered grid with a few holes to the sky
    n = 18
    for i in range(n):
        for j in range(n):
            x = -1.36 + 2.72 * (i + .5) / n; z = -1.36 + 2.72 * (j + .5) / n
            if vnoise((x, 0, z), .5, 4.0) < -.28: continue
            mid = V(x + r.uniform(-.1, .1), H + .29 + r.uniform(-.05, .12) + .2 * max(0, vnoise((x, 0, z), .42, 8.0)), z + r.uniform(-.1, .1))
            grow = norm(V(r.uniform(-1, 1), r.uniform(-.25, .15), r.uniform(-1, 1)))
            face = norm(V(r.uniform(-.5, .5), 1, r.uniform(-.5, .5)))
            leaf_card(p, 'vine', mid, grow, face, r.uniform(.24, .35), r.uniform(.72, 1.0), norm(V(x * .25, 1, z * .25)), LEAVES)
    # hanging fringe
    for side in range(4):
        for i in range(18):
            t = -1.3 + 2.6 * (i + .5) / 18 + r.uniform(-.1, .1)
            x, z = [(t, 1.38), (1.38, t), (t, -1.38), (-1.38, t)][side]
            out = norm(V(x, 0, z))
            mid = V(x, H + .2 - r.uniform(0, .22), z)
            leaf_card(p, 'vine', mid, V(r.uniform(-.4, .4), -1, r.uniform(-.4, .4)), norm(out + rdir(r) * .4), r.uniform(.21, .32), r.uniform(.7, .95),
                      norm(out + UP * .8), LEAVES)
    for i in range(14):
        a = i * 2.39996; rr = .35 + .95 * math.sqrt((i + .5) / 14)
        x, z = math.sin(a) * rr, math.cos(a) * rr
        stick(p, [V(x, H + .27, z), V(x, H + .03, z)], [.004, .003], '#7a8a40', flags=LEAVES)
        grapes(p, (x, H + .03, z), 9, .025, r.choice(['#59376a', '#a2ae50', '#6a3560']))

def tuft(p, x, z, h, w, n, cell, flags, k=(.8, 1.0), y=0.0, tint=(1, 1, 1)):
    r = p.rng
    for i in range(n):
        a = i * math.pi / n + r.uniform(-.2, .2); d = V(math.sin(a), 0, math.cos(a))
        side = V(d[2], 0, -d[0])
        lean = r.uniform(-.25, .25)
        hh = h * r.uniform(.82, 1.08)
        p.card(cell, V(x, y, z) + side * r.uniform(-.04, .04), norm(UP + side * lean), side, hh, w, c=tuple(min(1, v * r.uniform(*k)) for v in tint),
               normal=norm(UP * 1.0 + side * r.uniform(-.3, .3)), flags=flags, sway=.8)

def crt_grass_tuft(p):
    """blades bend outwards from one foot; uneven heights, a few dry ones"""
    r = p.rng
    for i in range(3):
        a = i * math.pi / 3 + r.uniform(-.2, .2); side = V(math.cos(a), 0, math.sin(a))
        h = r.uniform(.3, .37)
        p.card('grass_tuft', V(r.uniform(-.03, .03), -.01, r.uniform(-.03, .03)), norm(UP + rdir(r) * .15), side, h, h * .55,
               c=shade((.95, 1, .9), r.uniform(.9, 1.05)), normal=UP, flags=GRASS, sway=.8)
    for i in range(8):
        a = i * TAU / 8 + r.uniform(-.3, .3); d = V(math.sin(a), 0, math.cos(a))
        h = r.uniform(.2, .3); dry = i == 5
        h *= .7 if dry else 1
        p.card('straw_tuft' if dry else 'grass_tuft', d * r.uniform(.02, .07) - UP * .01, norm(UP + d * r.uniform(.45, .9)), norm(UP - d * .7), h, h * .5,
               c=(.82, .8, .66) if dry else shade((.95, 1, .9), r.uniform(.78, 1.0)), bend=.22, normal=norm(UP + d * .35), flags=GRASS, sway=.8)

# ---------------------------------------------------------------- rocks and piles
def rock_prim(r, ctr, size, seed, cuts=7):
    """an icosphere pushed about and sliced flat: broken stone"""
    import bmesh
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1)
    vs = np.array([v.co for v in bm.verts], float); fs = [tuple(v.index for v in f.verts) for f in bm.faces]; bm.free()
    for i, v in enumerate(vs):
        k = 1 + .34 * vnoise(v, .75, seed) + .13 * vnoise(v, .3, seed + 3)
        vs[i] = v * k
    for c in range(cuts):
        n = rdir(r)
        if c == 0: n = norm(V(r.uniform(-.2, .2), 1, r.uniform(-.2, .2)))
        d = r.uniform(.62, .84)
        over = vs @ n - d
        vs -= np.outer(np.maximum(over, 0), n)
    lo, hi = vs.min(0), vs.max(0)
    vs = (vs - (lo + hi) / 2) / (hi - lo) * V(*size) + V(*ctr)
    return vs, fs

def rock_col(base, seed):
    def f(q, n):
        a = vnoise(q, .4, seed); b = vnoise(q, .13, seed + 2)
        col = mix(base, '#a89c86' if a > 0 else '#6f6b64', min(1, abs(a) * 1.6))
        if n[1] > .55 and b > .1: col = mix(col, '#7d7c56', min(1, (b - .1) * 2.2))      # moss and lichen on top
        col = mix(col, '#6a5a46', max(0, .16 - q[1]) * 3.5)                             # soil splash at the foot
        return shade(col, 1 + b * .12)
    return f

def put_rock(p, ctr, size, tris, seed, voxel, base='#8e877b'):
    vs, ts = remesh([rock_prim(p.rng, ctr, size, seed)], voxel, tris, smooth=1)
    add_mesh(p, vs, ts, rock_col(base, seed), 'rock', angle=34)

def crt_rock_a(p):
    put_rock(p, (0, .34, 0), (1.18, .86, .98), 240, 2.0, .035)
    put_rock(p, (.46, .07, .3), (.36, .24, .3), 36, 8.0, .02)

def crt_rock_b(p):
    put_rock(p, (-.38, .36, -.1), (1.05, .9, .95), 190, 11.0, .035)
    put_rock(p, (.5, .24, .05), (.9, .62, .84), 140, 12.0, .03, '#938a7a')
    put_rock(p, (.12, .14, .5), (.62, .4, .46), 80, 13.0, .02)
    put_rock(p, (.18, .66, -.2), (.6, .5, .55), 60, 14.0, .02, '#857f75')
    for i, (x, z) in enumerate(((-.86, .42), (.9, .48), (-.4, .62))):
        put_rock(p, (x, .05, z), (.25, .18, .22), 22, 20.0 + i, .016)

def split_log(p, cx, cy, r, a0, span, depth, z, bark, pale):
    """one split billet lying front to back: bark on the round face, pale split faces and ends"""
    rg = p.rng
    pts = []
    for i in range(4):
        a = a0 + span * i / 3; pts.append((math.cos(a) * r, math.sin(a) * r))
    pts.append((-math.cos(a0 + span / 2) * r * .12, -math.sin(a0 + span / 2) * r * .12))
    mx = sum(q[0] for q in pts) / 5; my = sum(q[1] for q in pts) / 5
    pts = [(q[0] - mx + cx, q[1] - my + cy) for q in pts]
    z0, z1 = z - depth / 2, z + depth / 2
    for i in range(5):
        a, b = pts[i], pts[(i + 1) % 5]
        e = V(b[0] - a[0], b[1] - a[1], 0); n = norm(V(e[1], -e[0], 0))
        is_bark = i < 3
        col = shade(bark if is_bark else mix(pale, '#8a6440', .35), rg.uniform(.85, 1.12))
        nn = [n] * 4
        if is_bark:
            na = norm(V(a[0] - mx - cx + (mx), a[1] - cy, 0)); nb = norm(V(b[0] - cx, b[1] - cy, 0))
            nn = [na, nb, nb, na]
        ln = float(np.linalg.norm(e))
        p.add([(a[0], a[1], z0), (b[0], b[1], z0), (b[0], b[1], z1), (a[0], a[1], z1)], nn,
              [(z0, 0), (z0, ln), (z1, ln), (z1, 0)], [(0, 1, 2), (0, 2, 3)], col, layer='bark' if is_bark else 'wood')
    end = shade(pale, rg.uniform(.86, 1.12))
    for zz, sg in ((z1, 1), (z0, -1)):
        P = [(q[0], q[1], zz + (rg.uniform(-.006, .006))) for q in pts]
        T = [(0, i, i + 1) if sg > 0 else (0, i + 1, i) for i in range(1, 4)]
        col = [shade(end, .93)] * 4 + [shade(end, .72)]                       # darker heart wood
        p.add(P, [(0, 0, sg)] * 5, [(q[0], q[1]) for q in pts], T, col, layer='wood')

def crt_woodpile(p):
    r = p.rng
    for z in (-.17, .17):
        p.tube([(-.97, .045, z), (.97, .045, z)], .045, '#5d4a38', seg=6, layer='bark')       # bearers
    for sx in (-1, 1):
        for z in (-.15, .15):
            p.tube([(sx * .97, -.02, z), (sx * .995, .6, z), (sx * 1.01, 1.1, z * .9)], [.042, .037, .03], '#6a543e', seg=6, layer='bark')
    y = .14; row = 0
    while y < 1.02:
        x = -.93 + (.07 if row % 2 else 0)
        top = y > .84
        while x < .9:
            rr = r.uniform(.085, .115)
            if top and r.random() < .22 + abs(x) * .15: x += rr * 1.6; continue
            span = r.uniform(1.6, 2.7)
            split_log(p, x + rr * .75, y + r.uniform(-.012, .012), rr, r.uniform(0, TAU), span, r.uniform(.44, .52), r.uniform(-.035, .035),
                      r.choice(['#5f4a36', '#6e573f', '#503f30', '#7a624a']), r.choice(['#c79c68', '#b98c5a', '#d0ab7a', '#a87c50']))
            x += rr * 1.56
        y += .136; row += 1

def lumpy_dome(p, profile, seg, col, layer, noise, seed, **kw):
    """profile [(radius, y)], displaced; returns a function giving the surface point for (angle, t)"""
    ys = [y for _, y in profile]
    def point(a, i):
        rr, y = profile[i]
        q = V(math.sin(a) * rr, y, math.cos(a) * rr)
        k = 1 + noise * (vnoise(q, .45, seed) + .5 * vnoise(q, .16, seed + 4)) if rr > 0 else 1
        return V(q[0] * k, q[1] + (noise * .35 * vnoise(q, .3, seed + 9) if 0 < i < len(profile) - 1 else 0), q[2] * k)
    P, F = [], []
    n = len(profile)
    for i in range(n):
        for j in range(seg): P.append(point(TAU * j / seg + (i % 2) * math.pi / seg, i))
    for i in range(n - 1):
        for j in range(seg):
            a, b = i * seg + j, i * seg + (j + 1) % seg; d, e = a + seg, b + seg
            if i % 2 == 0: F += [(a, b, d), (b, e, d)]
            else: F += [(a, b, e), (a, e, d)]
    add_mesh(p, np.array(P), F, col, layer, angle=75, **kw)

def crt_haystack(p):
    with p.at(s=(.86, .86, .86)): _haystack(p)

def _haystack(p):
    r = p.rng
    prof = [(1.0, -.02), (1.1, .16), (1.08, .42), (.95, .68), (.76, .9), (.53, 1.09), (.3, 1.23), (.09, 1.31), (.02, 1.33)]
    def col(q, n):
        a = vnoise(q, .35, 6.0); b = vnoise((q[0] * 3, q[1], q[2] * 3), .3, 2.0)
        c = mix('#b89a5c', '#93743f' if a < 0 else '#cdb272', min(1, abs(a) * 2))
        return shade(c, (1 + b * .2) * (.74 + .26 * min(1, max(0, q[1]) / .45)))     # damp dark foot
    lumpy_dome(p, prof, 20, col, 'straw', .16, 3.0)
    ys = [y for _, y in prof]; rs = [x for x, _ in prof]
    def on(a, y): return V(math.sin(a), 0, math.cos(a)) * float(np.interp(y, ys, rs)) + V(0, y, 0)
    # loose straw lying along the slope, lapped like thatch so no card reads as a separate tag
    n = 230
    for i in range(n):
        t = (i + .5) / n; y = .22 + 1.08 * t; a = i * 2.39996 + r.uniform(-.3, .3)
        d = V(math.sin(a), 0, math.cos(a)); top = on(a, y)
        L = r.uniform(.3, .46)
        down = norm(on(a + r.uniform(-.35, .35), max(.02, y - .26)) - top)
        out = norm(d + UP * float(np.interp(y, [0, .6, 1.33], [0, .8, 2.0])))
        p.card('straw_tuft', top + out * .035, norm(down + out * .06 + rdir(r) * .28), out, L * 1.1, L * r.uniform(.24, .4),
               c=shade((1, .93, .8), r.uniform(.7, .98)), normal=norm(out + UP * .3), flags=0, sway=.2)
    for i in range(34):                                    # wisps that break the outline
        a = i * 2.39996 + 1.0; y = r.uniform(.12, 1.15); d = V(math.sin(a), 0, math.cos(a))
        q = on(a, y); g = norm(d * .7 + rdir(r) * .8 - UP * .2)
        p.tri_soup([[q, q + g * r.uniform(.16, .3), q + UP * .014]], '#c4a866', layer='straw')
        p.tri_soup([[q, q + UP * .014, q + g * .2]], '#a89052', layer='straw')
    for i in range(16):                                    # litter of straw on the ground
        a = i * 2.39996; d = V(math.sin(a), 0, math.cos(a)); base = d * r.uniform(.85, 1.0) + V(0, .015 + i * .0006, 0)
        p.card('straw_tuft', base, d, UP, .34, .28, c=(.8, .74, .6), normal=UP, flags=0, sway=0)
    p.tube([(0, 1.15, 0), (.04, 1.66, .01)], [.04, .028], '#6a543e', seg=6, layer='bark')          # the centre pole
    for k in range(5):
        a = k * TAU / 5; d = V(math.sin(a), 0, math.cos(a))
        p.card('straw_tuft', V(.01, 1.44, 0), norm(d - UP * 1.2), norm(d + UP), .32, .2, c=(.86, .8, .64), normal=norm(d + UP), flags=0, sway=.2)

def cake(p, c, out, rad, t, col, tilt=0.0, full=False):
    """one hand slapped cake, a lumpy rounded disc; in the stack only the half that shows is built"""
    r = p.rng; c = V(*c); out = norm(V(out[0], 0, out[2])); s = norm(np.cross(UP, out))
    n = 8 if full else 5
    angles = [TAU * k / n for k in range(n)] if full else [-1.85 + 3.7 * k / (n - 1) for k in range(n)]
    pts = [(out * math.cos(a) + s * math.sin(a)) * rad * r.uniform(.84, 1.16) for a in angles]
    lean = s * tilt
    rows = [(.84, -.48), (1.04, -.04), (.82, .44)]
    vs = [c + q * k + UP * (t * h * r.uniform(.85, 1.2) + float(np.dot(q, lean))) for k, h in rows for q in pts]
    mid = len(vs); vs.append(c + UP * t * .56 + out * rad * .1)
    T = []
    m = n if full else n - 1
    for i in range(2):
        for k in range(m):
            j = (k + 1) % n; a0, a1 = i * n + k, i * n + j
            T += [(a0, a1, a1 + n), (a0, a1 + n, a0 + n)]
    for k in range(m): T.append((2 * n + k, 2 * n + (k + 1) % n, mid))
    if not full: T.append((2 * n + n - 1, 2 * n, mid))
    add_mesh(p, np.array(vs), T, lambda q, nn: shade(col, .88 + .16 * max(0, nn[1]) + .14 * vnoise(q, .05, 3.0)), 'mud', angle=80)

def crt_dung_stack(p):
    """tezeklik: flat round cakes laid course on course in a round heap, a smear of fresh dung plaster over the crown against rain"""
    r = p.rng
    ys = [-.02, .3, .62, .88, 1.08]; rs = [.72, .73, .68, .57, .42]
    lumpy_dome(p, list(zip(rs, ys)), 14, lambda q, n: hexc('#4c3c2c'), 'mud', .05, 1.0)
    cols = ['#66523a', '#76603f', '#584632', '#826c49', '#6c583c', '#8a7450']
    y = .05; row = 0
    while y < 1.04:
        rr = float(np.interp(y, ys, rs))
        n = max(8, int(round(TAU * rr / .39)))
        for k in range(n):
            a = TAU * (k + .5 * (row % 2) + r.uniform(-.2, .2)) / n
            d = V(math.sin(a), 0, math.cos(a))
            cake(p, d * (rr + r.uniform(-.02, .04)) + V(0, y + r.uniform(-.014, .014), 0), d + rdir(r) * .2, r.uniform(.2, .245), r.uniform(.13, .165), r.choice(cols), r.uniform(-.16, .16))
        y += .116; row += 1
    def cap_col(q, n): return shade(mix('#8a7250', '#6a573c', max(0, min(1, .5 + 2.2 * vnoise(q, .22, 9.0)))), 1 + .16 * vnoise(q, .07, 5.0))
    # the plaster runs down unevenly over the upper courses
    seg = 18; prof = [(.64, .93), (.58, 1.1), (.49, 1.22), (.34, 1.32), (.17, 1.39), (.0, 1.41)]
    P, F = [], []
    for i, (rr, y) in enumerate(prof):
        for j in range(seg):
            a = TAU * j / seg
            drip = (.16 * max(0, vnoise((math.sin(a) * 2, 0, math.cos(a) * 2), .7, 4.0) * 2) + .05 * (j % 2)) if i == 0 else 0
            k = 1 + .2 * vnoise((math.sin(a) * rr, y, math.cos(a) * rr), .22, 7.0) + (.05 if i == 0 else 0)
            P.append(V(math.sin(a) * rr * k, y - drip + .05 * vnoise((a, y, 0), .4, 2.0), math.cos(a) * rr * k))
    for i in range(len(prof) - 1):
        for j in range(seg):
            a, b = i * seg + j, i * seg + (j + 1) % seg; F += [(a, b, b + seg), (a, b + seg, a + seg)]
    add_mesh(p, np.array(P), F, cap_col, 'mud', angle=80)
    for i in range(46):                                       # chopped straw sticking out of the cakes
        a = i * 2.39996; y = r.uniform(.06, 1.02); d = V(math.sin(a), 0, math.cos(a))
        q = d * (float(np.interp(y, ys, rs)) + r.uniform(.2, .23)) + V(0, y, 0)
        g = norm(np.cross(UP, d) * r.uniform(-1, 1) + UP * r.uniform(-.7, .7) + d * .25) * r.uniform(.05, .1)
        p.tri_soup([[q, q + g, q + V(0, .007, 0)]], '#b8a06a', layer='flat'); p.tri_soup([[q, q + V(0, .007, 0), q + g]], '#b8a06a', layer='flat')
    for i in range(5):                                        # loose cakes drying on the ground
        a = -1.2 + i * .6 + r.uniform(-.15, .15); d = V(math.sin(a), 0, math.cos(a))
        cake(p, d * r.uniform(.89, .95) + V(0, .035 + .002 * i, 0), d, r.uniform(.14, .17), .065, r.choice(cols), r.uniform(-.2, .2), full=True)

# ---------------------------------------------------------------- field rows
def blade(p, base, direction, L, W, droop, c, flags, n=4):
    """a long bent leaf (maize), folded along the midrib, two sided"""
    base = V(*base); d = norm(direction); side = norm(np.cross(d, UP))
    pts = []
    for i in range(n + 1):
        t = i / n
        pts.append(base + d * L * t - UP * droop * L * t * t)
    P, N, T = [], [], []
    for i, q in enumerate(pts):
        t = i / n; w = W * math.sin(math.pi * min(.93, .12 + t * .88)) * .5
        tang = norm(pts[min(i + 1, n)] - pts[max(i - 1, 0)]); up = norm(np.cross(side, tang))
        if up[1] < 0: up = -up
        P += [q - side * w + up * w * .35, q, q + side * w + up * w * .35]; N += [up] * 3
    cs = [shade(c, 1.25 if k % 3 == 1 else 1.0) for k in range(len(P))]
    front = []
    for i in range(n):
        a = i * 3
        for k in (0, 1): front += [(a + k, a + k + 1, a + k + 4), (a + k, a + k + 4, a + k + 3)]
    p.add(P, N, None, front, cs, flags=flags, ao=False)
    p.add(P, N, None, [(a, c_, b) for a, b, c_ in front], cs, flags=flags, ao=False)

def crt_corn_row(p):
    r = p.rng
    lumpy_ridge(p, 2.0, .34, .07)
    xs = [-.82 + i * .328 for i in range(6)]
    for i, x in enumerate(xs):
        x += r.uniform(-.04, .04); z = r.uniform(-.06, .06) + (.05 if i % 2 else -.05); h = r.uniform(1.55, 1.82)
        lean = V(r.uniform(-.05, .05), 0, r.uniform(-.04, .04))
        pts = [V(x, 0, z), V(x, h * .35, z) + lean * .4, V(x, h * .68, z) + lean, V(x, h, z) + lean * 1.3]
        stick(p, pts, [.019, .015, .011, .005], '#8a9a48', seg=3, layer='flat', flags=LEAVES)
        stick(p, [V(x, -.01, z), V(x + lean[0] * .3, r.uniform(.2, .34), z + lean[2] * .3)], [.022, .017], '#9a8452', seg=3, layer='straw')
        a = r.uniform(-.5, .5)
        for k in range(6):
            t = .1 + .15 * k + r.uniform(-.03, .03); y = h * t
            a += math.pi * .92 + r.uniform(-.4, .4)
            d = V(math.cos(a) * .7, 0, math.sin(a) * .35)
            high = k >= 4
            blade(p, V(x, y, z) + lean * t, norm(d) + UP * (r.uniform(1.6, 2.3) if high else r.uniform(.8, 1.4)),
                  r.uniform(.36, .46) if high else r.uniform(.5, .66), .1 if high else .13, r.uniform(.4, .6) if high else r.uniform(.7, 1.05),
                  r.choice(['#5f8a34', '#6d9a3a', '#547c2e', '#7c9a44']), LEAVES, n=3)
        for k in range(3):                                     # tassel
            a2 = k * 1.6 + i
            stick(p, [pts[-1], pts[-1] + V(math.sin(a2) * .07, .14 + .03 * (k % 2), math.cos(a2) * .07)], [.0055, .003], '#c2a86a', layer='flat', flags=LEAVES)
        if i % 3 != 2:                                         # cob in its husk with silk
            sd = 1 if i % 2 else -1; c = V(x, h * .48, z + sd * .045)
            p.tube([c, c + V(0, .09, sd * .04), c + V(0, .19, sd * .07)], [.022, .036, .008], '#a8b060', seg=5, flags=LEAVES)
            for k in range(3):
                stick(p, [c + V(0, .18, sd * .07), c + V(r.uniform(-.05, .05), .24, sd * r.uniform(.08, .12))], [.004, .002], '#8a5a34', layer='flat', flags=LEAVES)

def lumpy_ridge(p, length, width, h):
    """a low hoed ridge of earth, x from -length/2 to length/2; same section at both ends so rows join"""
    nx = 10
    sec = [(-.5, -.01), (-.34, .62), (0, 1.0), (.34, .62), (.5, -.01)]
    P, F = [], []
    for i in range(nx + 1):
        x = -length / 2 + length * i / nx
        for j, (w, y) in enumerate(sec):
            k = 1 + (0 if i in (0, nx) else .35 * vnoise((x, j, 0), .3, 8.0))
            wz = 1 + (0 if i in (0, nx) else .5 * vnoise((x * 3, j, 0), .4, 2.0))
            P.append(V(x, y * h * k, w * width * wz))
    m = len(sec)
    for i in range(nx):
        for j in range(m - 1):
            a = i * m + j; F += [(a, a + 1, a + m + 1), (a, a + m + 1, a + m)]
    add_mesh(p, np.array(P), F, lambda q, n: shade('#7a5b40', 1 + .22 * vnoise(q, .12, 1.0)), 'soil', angle=60)

def crt_sunflower(p):
    r = p.rng
    for x, z, h, tilt in ((-.13, -.06, 1.46, .05), (.07, .0, 1.66, -.12), (.13, .1, 1.12, .2)):
        top = V(x + r.uniform(-.03, .03), h - .08, z - .04)
        face = norm(V(x * .8 + r.uniform(-.12, .12), tilt - .1, 1))       # the heavy heads nod
        neck = top + V(0, .075, .0)
        c = neck + face * .085 - UP * .01
        stick(p, [V(x * .8, -.02, z), V(x * .9, h * .5, z - .03), top, neck, c - face * .03], [.022, .019, .016, .015, .013], '#718c3e', seg=4, layer='flat', flags=LEAVES)
        stick(p, [V(x * .8, -.01, z), V(x * .86, r.uniform(.2, .36), z - .008)], [.022, .017], '#8a7448', seg=4, layer='straw')
        s = norm(np.cross(UP, face)); u = np.cross(face, s); m = 10
        ring = lambda rad, off: [c + (s * math.cos(TAU * k / m) + u * math.sin(TAU * k / m)) * rad + face * off for k in range(m)]
        rim, inner = ring(.09, 0), ring(.058, .026)
        mid = c + face * .02
        for k in range(m):
            j = (k + 1) % m
            p.tri_soup([[rim[k], rim[j], inner[j], inner[k]]], '#6a4a1e' if k % 2 else '#7a5a22', flags=LEAVES)
            p.tri_soup([[inner[k], inner[j], mid]], '#35241a' if k % 2 else '#453020', flags=LEAVES)
            p.tri_soup([[rim[j], rim[k], c - face * .05]], '#5f7a34', flags=LEAVES)              # green back
        for layer_, (n, L0, off) in enumerate(((17, .11, 0.0), (12, .075, .012))):               # two rings of rays
            for k in range(n):
                a = TAU * (k + .5 * layer_ + r.random() * .3) / n
                d = s * math.cos(a) + u * math.sin(a); side = np.cross(face, d)
                b0 = c + d * .082 + face * off; L = L0 * r.uniform(.85, 1.2)
                tip = b0 + d * L + face * r.uniform(-.035, .02)
                mm = b0 + d * L * .5 + face * .014
                col = r.choice(['#e9b414', '#f2c522', '#dc9c0c']) if not layer_ else '#e6a80e'
                quad = [b0, mm - side * .019, tip, mm + side * .019]
                nn = norm(face + d * .2)
                p.add(quad, [nn] * 4, None, [(0, 1, 2), (0, 2, 3)], col, flags=LEAVES, ao=False)
                p.add(quad, [nn] * 4, None, [(0, 2, 1), (0, 3, 2)], col, flags=LEAVES, ao=False)
        a = r.uniform(0, TAU)
        for k in range(4):
            y = h * (.2 + .17 * k); a += 2.4
            d = V(math.sin(a), 0, math.cos(a) * .7); q = V(x * .9, y, z - .02)
            rad = r.uniform(.12, .16) * (1 - .1 * k)
            stick(p, [q, q + norm(d) * .09 + V(0, .06, 0)], [.007, .005], '#718c3e', layer='flat', flags=LEAVES)
            # big rough heart-shaped leaf hanging from its stalk
            stem = q + norm(d) * .09 + V(0, .06, 0)
            p.card('cabbage', stem, norm(norm(d) - UP * r.uniform(.25, .7)), norm(UP + norm(d) * .5), rad * 1.9, rad * 1.7,
                   c=shade((.82, 1.0, .62), r.uniform(.82, 1.0)), bend=.2, normal=norm(norm(d) * .4 + UP), flags=LEAVES, sway=.6)

def cabbage(p, x, y, z, s):
    r = p.rng
    ico(p, (x, y + .1 * s, z), (.09 * s, .085 * s, .09 * s), '#a9bd74', sub=1, noise=.07, flags=LEAVES)
    for k in range(6):
        a = TAU * k / 6 + r.uniform(-.2, .2); d = V(math.sin(a), 0, math.cos(a))
        up = .55 if k % 2 else 1.5
        p.card('cabbage', V(x, y + .01, z) + d * .03 * s, norm(d + UP * up), norm(UP * 1.0 - d * up * .8), .24 * s, .22 * s,
               c=shade((.92, 1.0, .94), r.uniform(.82, 1.0)), bend=-.18, normal=norm(d * .6 + UP), flags=LEAVES, sway=.2)

def crt_veg_row(p):
    """one bed: cabbages, spring onions, tomatoes tied to canes"""
    r = p.rng
    lumpy_ridge(p, 2.0, .4, .09)
    for i, x in enumerate((-.83, -.57, -.31)):
        cabbage(p, x + r.uniform(-.02, .02), .06, r.uniform(-.03, .03), r.uniform(.8, .95))
    for i in range(5):                                       # onions
        x = -.08 + i * .095; z = r.uniform(-.07, .07)
        for k in range(3):
            a = r.uniform(0, TAU)
            blade(p, (x, .07, z), V(math.sin(a) * .3, 1, math.cos(a) * .3), r.uniform(.17, .27), .018, .25, '#6f9848', LEAVES, n=2)
    for x in (.5, .74, .94):                                 # tomatoes
        x -= .04
        stick(p, [V(x, 0, -.02), V(x + .01, .59, -.02)], [.011, .009], '#8a6e4a', seg=4, layer='wood')
        stick(p, [V(x + .03, .05, 0), V(x + .02, .3, .01), V(x, .5, 0)], [.008, .006, .003], '#5d7a32', layer='flat', flags=LEAVES)
        for k in range(8):
            y = .1 + k * .056; a = k * 2.4
            d = V(math.sin(a), 0, math.cos(a))
            mid = V(x, y, 0) + d * .065
            leaf_card(p, 'shrub' if k % 3 else 'broad_b', mid, norm(d + UP * .3), norm(d * .3 + UP), r.uniform(.12, .17), r.uniform(.75, 1.0), norm(d + UP), LEAVES)
        for k in range(4):
            a = r.uniform(-1.6, 1.6) + (math.pi if k % 2 else 0)
            ico(p, (x + math.sin(a) * .08, .13 + k * .08, math.cos(a) * .1), (.028, .025, .028), r.choice(['#c4301f', '#b72a1c', '#cf6a22', '#7f9a3a']), sub=0, flags=LEAVES)

def crt_tea_row(p):
    """plucked tea hedge: flat rounded top, bare woody foot; ends repeat every 2 m"""
    r = p.rng
    for i in range(10):
        x = -.9 + i * .2 + r.uniform(-.04, .04)
        for k in range(3):
            z = (k - 1) * .2 + r.uniform(-.05, .05)
            stick(p, [V(x, -.02, z * .35), V(x + r.uniform(-.08, .08), .24, z * .8), V(x + r.uniform(-.14, .14), .48, z * 1.4)], [.018, .012, .005], '#77634c')
    lumpy_ridge(p, 2.0, .7, .05)
    def section(t):                      # t = -1..1 across the hedge
        a = max(-1.0, min(1.0, t)) * math.pi * .49
        if abs(t) > .7: return V(0, .14 + (1 - abs(t)) * 1.0, math.sin(a) * .4)
        return V(0, .34 + .34 * math.cos(a) ** .5, math.sin(a) * .42)
    for i in range(14):                  # second, darker layer behind the skin so no hole goes through
        for sz in (-1, 1):
            q = V(-.88 + i * .135, .3 + .16 * (i % 2), sz * .2)
            leaf_card(p, 'shrub', q, V(r.uniform(-1, 1), r.uniform(-.5, .5), 0), V(0, .25, sz), .36, .68, V(0, .4, sz), EVERGREEN, tint=(.88, 1.0, .72))
    nx, nt = 11, 9
    for i in range(nx):
        for j in range(nt):
            t = -1 + 2 * (j + .5) / nt
            x = -.91 + 1.82 * (i + .5 + (j % 2) * .5 - .25) / nx + r.uniform(-.04, .04)
            q = section(t + r.uniform(-.06, .06)) + V(x, r.uniform(-.025, .02), 0)
            out = norm(V(0, q[1] - .3, q[2] * 1.3))
            s = norm(np.cross(out, rdir(r)))
            leaf_card(p, 'shrub', q, norm(s + out * .15), norm(out + rdir(r) * .2), r.uniform(.21, .28), r.uniform(.74, 1.0), norm(out + UP * .5), EVERGREEN, tint=(.9, 1.0, .7))
    for i in range(16):                  # young flush lying flat: the picked top of a tea bush
        for z in (-.2, .0, .2):
            q = V(-.9 + 1.8 * (i + .5) / 16 + r.uniform(-.05, .05), .66 - abs(z) * .12 + r.uniform(-.01, .02), z + r.uniform(-.06, .06))
            a = r.uniform(0, TAU)
            leaf_card(p, 'shrub', q, V(math.sin(a), r.uniform(-.05, .15), math.cos(a)), UP + rdir(r) * .15, r.uniform(.17, .23), r.uniform(.88, 1.0), UP, EVERGREEN, tint=(1.0, 1.0, .66))
    for i in range(9):                   # low skirt on both faces
        for sz in (-1, 1):
            if i % 2 == 0:
                q2 = V(-.82 + i * .205, .2, sz * .3)
                leaf_card(p, 'shrub', q2, V(r.uniform(-1, 1), .2, 0), V(0, .2, sz), .26, .66, V(0, .5, sz), EVERGREEN, tint=(.88, 1.0, .72))
            q = V(-.82 + i * .205 + r.uniform(-.04, .04), (.24 if i % 2 else .4) + r.uniform(-.05, .05), sz * (.3 if i % 2 else .35))
            out = norm(V(0, .2, sz))
            leaf_card(p, 'shrub', q, V(r.uniform(-1, 1), r.uniform(-.3, .6), 0), norm(out + rdir(r) * .2), r.uniform(.24, .3), r.uniform(.6, .82), norm(out + UP * .5), EVERGREEN, tint=(.88, 1.0, .72))
    for i in range(12):                  # darker heart so nothing shows through
        x = -.76 + i * .138
        leaf_card(p, 'shrub', V(x, .42, 0), V(1, .15, 0), V(0, .25, 1), .46, .55, UP, EVERGREEN, tint=(.88, 1.0, .72))

# ---------------------------------------------------------------- season
SNOW = '#e3e8ef'

def snow_col(q, n):
    return shade(SNOW, 1 + .04 * vnoise(q, .09, 2.0) - .06 * max(0, .08 - q[1]) * 8)

def crt_snowman(p):
    r = p.rng
    def ball(ctr, rad, seed):
        vs, ts = sphere_prim(3)
        for i, v in enumerate(vs): vs[i] = v * (1 + .07 * vnoise(v, .55, seed) + .03 * vnoise(v, .2, seed + 2))
        return vs * V(*rad) + V(*ctr), ts
    vs, ts = remesh([ball((0, .27, 0), (.335, .3, .335), 1), ball((0, .66, 0), (.235, .23, .23), 2), ball((0, .98, .0), (.16, .16, .16), 3)], .018, 900, smooth=4)
    add_mesh(p, vs, ts, snow_col, 'flat', angle=89)
    dry = dict(flags=SHELTERED)                      # the winter snow must not whiten face, scarf and hat
    for sx in (-.055, .055):
        ico(p, (sx, 1.02, .15), (.024, .022, .018), '#17130f', sub=1, noise=.15, **dry)
    for k in range(5):
        x = -.066 + k * .033; ico(p, (x, .928 + abs(x) * .5, .15), (.012, .012, .01), '#241c16', sub=0, **dry)
    for y, z in ((.76, .222), (.66, .238), (.56, .22)):
        ico(p, (.004, y, z), (.024, .024, .018), '#1c1712', sub=1, noise=.2, **dry)
    p.tube([(0, .975, .14), (.008, .97, .22), (.014, .955, .29)], [.028, .017, .002], '#d2691c', seg=6, **dry)        # carrot
    for sx in (-1, 1):                                                                   # twig arms
        a = V(sx * .19, .72, 0); b = V(sx * .29, .79, .03); c = V(sx * .35, .89, .05)
        stick(p, [a, b, c], [.017, .012, .005], '#4f3c2a', seg=4)
        stick(p, [b, b + V(sx * .08, .0, .03)], [.008, .003], '#4f3c2a')
        stick(p, [c, c + V(sx * -.02, .1, 0)], [.006, .003], '#4f3c2a')
    # red knitted scarf, two ends hanging and curling with the body
    ring = [V(math.sin(a) * .148, .862 + .012 * math.sin(a * 2 + 1), math.cos(a) * .148) for a in [TAU * i / 14 for i in range(14)]]
    p.tube(ring, .036, '#a02a28', seg=6, closed=True, layer='cloth', **dry)
    for k, (x0, ln, col) in enumerate(((.06, .26, '#a82e2a'), (.1, .19, '#92241f'))):
        path = [V(x0, .87, .15 + .02 * k), V(x0 + .015, .80, .222 + .012 * k), V(x0 + .035 + .02 * k, .87 - ln * .7, .242 + .012 * k), V(x0 + .03 + .05 * k, .87 - ln, .232 + .012 * k)]
        for u0, u1 in zip(path, path[1:]):
            q = [u0 - V(.033, 0, 0), u1 - V(.035, 0, 0), u1 + V(.035, 0, 0), u0 + V(.033, 0, 0)]
            p.tri_soup([q], col, layer='cloth', **dry); p.tri_soup([q[::-1]], shade(col, .7), layer='cloth', **dry)
        end = path[-1]
        for j in range(5):                                                                  # fringe
            a = end + V(-.03 + j * .015, .004, 0)
            p.tri_soup([[a + V(-.005, 0, 0), a + V(0, -.04, .002), a + V(.005, 0, 0)]], col, layer='cloth', **dry)
    # an old copper pot for a hat
    with p.at((.01, 1.1, -.01), rz=-9, rx=-6):
        p.lathe([(.14, 0), (.132, .012), (.11, .014), (.1, .13), (.085, .145), (0, .15)], '#8a5236', seg=14, layer='metal', **dry)
        p.lathe([(0, -.002), (.14, 0)], '#4c2c1e', seg=14, layer='metal', **dry)
        p.lathe([(.108, .03), (.107, .044)], '#5c3624', seg=14, layer='metal', **dry)

def crt_newyear_tree(p):
    """young spruce with a garland of lights, glass balls and a star; three parcels at its foot"""
    r = p.rng
    stick(p, [V(0, -.04, 0), V(.01, .6, 0), V(0, 1.9, .01), V(0, 3.12, 0)], [.1, .075, .045, .012], '#6d594a', seg=6)
    low, top = .42, 3.16
    def reach(y):                        # five skirts, each a little wider at its foot
        u = (y - low) / (top - low); k = (u * 5) % 1
        return max(.03, (1 - u) ** .92 * .98 * (1.06 - .24 * k))
    n = 440
    for i in range(n):
        y = top - (top - low) * math.sqrt((i + .5) / n); a = i * 2.39996 + r.uniform(-.2, .2)
        d = V(math.sin(a), 0, math.cos(a)); deep = i % 5 == 0; rr = reach(y)
        L = r.uniform(.3, .4) * (.62 + .5 * rr)
        mid = d * rr * (r.uniform(.3, .5) if deep else r.uniform(.72, .98)) + V(0, y + r.uniform(-.05, .05), 0)
        grow = norm(d + UP * r.uniform(-.32, .2) + rdir(r) * .18)
        face = norm(UP * .75 + d * .55 + rdir(r) * .5)
        leaf_card(p, r.choice(['pine_a', 'pine_b']), mid, grow, face, L * (1.3 if deep else 1), r.uniform(.42, .56) if deep else r.uniform(.78, 1.0),
                  norm(d + UP * .55), EVERGREEN, W=L * (.95 if deep else .7), sway=.15, tint=(.8, 1.0, .82))
    for k in range(3):                   # the leader
        leaf_card(p, 'pine_a', V(0, 3.12, 0), UP, V(math.sin(k * 2.1), 0, math.cos(k * 2.1)), .34, .9, UP, EVERGREEN, W=.16, sway=.1, tint=(.8, 1.0, .82))
    dry = dict(flags=SHELTERED)
    glow = dict(flags=EMIT | SHELTERED, ao=False)
    turns, m = 5.6, 56                   # lights wound around it, closer together at the top
    for i in range(m):
        u = (i + .5) / m; y = low + .16 + (top - low - .3) * (1 - (1 - u) ** 1.35); a = TAU * turns * u
        q = V(math.sin(a), 0, math.cos(a)) * (reach(y) * 1.0 + .03) + V(0, y, 0)
        ico(p, q, (.036, .046, .036), ('#ffb04a', '#ff3a22', '#ffb04a', '#48cf4e', '#ffb04a', '#3d8bff')[i % 6], sub=0, **glow)
    for i in range(20):                  # glass balls hang under the tips
        u = (i + .5) / 20; y = low + .12 + (top - low - .5) * (1 - (1 - u) ** 1.3); a = i * 2.39996 + .7
        q = V(math.sin(a), 0, math.cos(a)) * reach(y) * .97 + V(0, y - .03, 0); s = .078 - .022 * u
        ico(p, q, (s, s, s), ('#b3202a', '#d8a23c', '#c9d3dc')[i % 3], sub=1, layer='metal', **dry)
    # a five pointed star, thick in the middle
    c = V(0, 3.4, 0); pts = [c + V(math.sin(TAU * k / 10), math.cos(TAU * k / 10), 0) * (.2 if k % 2 == 0 else .085) for k in range(10)]
    for sz in (1, -1):
        heart = c + V(0, 0, sz * .05)
        for k in range(10):
            f = [heart, pts[(k + 1) % 10], pts[k]]
            p.tri_soup([f if sz > 0 else f[::-1]], '#ffc94d', **glow)
    for x, z, w, h, d, turn, col, band in ((.62, .5, .38, .26, .3, 18, '#a8242c', '#e0b04a'), (.2, .86, .28, .2, .28, -24, '#2f6b4a', '#efe9dc'), (.95, .12, .26, .34, .24, 40, '#2c5788', '#e0b04a')):
        with p.at((x, 0, z), ry=turn):
            p.box(0, 0, 0, w, h, d, col, bevel=0, skip='y', layer='cloth', **dry)
            p.box(0, -.004, 0, w + .012, h + .012, .045, band, bevel=0, skip='y', layer='cloth', **dry)
            p.box(0, -.004, 0, .045, h + .012, d + .012, band, bevel=0, skip='y', layer='cloth', **dry)
            for s in (-1, 1):            # the bow
                ico(p, (s * .045, h + .03, 0), (.045, .026, .028), band, sub=0, layer='cloth', **dry)

def sphere_prim(sub):
    import bmesh
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub + 1, radius=1)
    vs = np.array([v.co for v in bm.verts], float); fs = [tuple(v.index for v in f.verts) for f in bm.faces]; bm.free()
    return vs, fs

def crt_snow_pile(p):
    """wind blown drift: soft crests, a steeper lee side, thins to nothing at the rim"""
    seg = 30
    rings = [1.0, .92, .8, .64, .45, .24]
    def h(x, z):
        u, v = x / .8, z / .5
        d = max(0, 1 - (u * u + v * v))
        hump = .25 * math.exp(-((x + .22) ** 2 / .14 + (z + .04) ** 2 / .09)) + .17 * math.exp(-((x - .32) ** 2 / .09 + (z - .1) ** 2 / .05))
        return d ** .75 * (.17 + hump) * (1 + .14 * vnoise((x, 0, z), .25, 5.0))
    P = [V(0, h(0, 0), 0)]
    for f in rings:
        for j in range(seg):
            a = TAU * j / seg + f * 2
            k = 1 + .26 * vnoise((math.sin(a) * 2, 0, math.cos(a) * 2), .9, 3.0)
            x, z = math.sin(a) * .8 * f * min(k, 1.02), math.cos(a) * .5 * f * min(k, 1.02)
            P.append(V(x, h(x, z) if f < 1 else -.012, z))
    last = 1 + (len(rings) - 1) * seg
    F = [(0, last + j, last + (j + 1) % seg) for j in range(seg)]
    for i in range(len(rings) - 1):
        for j in range(seg):
            a, b = 1 + i * seg + j, 1 + i * seg + (j + 1) % seg; c, d = a + seg, b + seg
            F += [(a, b, d), (a, d, c)]
    add_mesh(p, np.array(P), F, snow_col, 'flat', angle=85)

def crt_leaf_pile(p):
    r = p.rng
    prof = [(.5, -.01), (.4, .07), (.27, .13), (.13, .17), (.02, .18)]
    lumpy_dome(p, prof, 14, lambda q, n: shade(mix('#6e4a22', '#8a5a20', max(0, min(1, .5 + 2 * vnoise(q, .12, 1.0)))), 1), 'flat', .2, 2.0)
    ys = [y for _, y in prof]; rs = [x for x, _ in prof]
    cols = [(1.0, .82, .35), (1.0, .62, .25), (.85, .42, .2), (.95, .9, .45), (.7, .5, .3)]
    def leaf(mid, nrm, L, col):
        grow = norm(np.cross(nrm, rdir(r)))
        leaf_card(p, 'litter', mid, grow, norm(nrm + rdir(r) * .25), L, r.uniform(.75, 1.0), norm(nrm + UP), 0, sway=.15, tint=col)
    n = 62
    for i in range(n):
        f = math.sqrt((i + .5) / n); a = i * 2.39996
        rr = .48 * f; y = float(np.interp(rr, rs[::-1], ys[::-1]))
        d = V(math.sin(a), 0, math.cos(a))
        leaf(d * rr + V(0, y + .02 + r.uniform(0, .025), 0), norm(UP + d * f * .6), r.uniform(.18, .27), r.choice(cols))
    for i in range(20):                       # blown off leaves around
        a = i * 2.39996; d = V(math.sin(a), 0, math.cos(a))
        leaf(d * r.uniform(.45, .56) + V(0, .012 + i * .0007, 0), UP, r.uniform(.12, .18), r.choice(cols))

def crt_swing(p):
    """a plank on two ropes under a beam, which lies in the crossing of two pairs of poles"""
    wood = hexc('#e6dccd'); rope = '#9a825a'; pole = '#8a7156'
    TOP, SEAT, W = 2.16, .44, .98
    stick(p, [V(-W - .16, TOP, 0), V(-.35, TOP + .012, .006), V(.4, TOP - .008, -.004), V(W + .16, TOP + .004, 0)], [.05, .053, .05, .046], pole, seg=7, layer='wood')
    for sx in (-1, 1):
        x = sx * W
        for sz in (-1, 1):               # the poles cross a little above the beam
            foot = V(x + sx * .13, -.05, sz * .6); head = V(x - sx * .01 * sz, TOP + .15, -sz * .075)
            stick(p, [foot, (foot + head) * .5 + V(sx * .012, 0, sz * .01), head], [.05, .044, .036], pole, seg=6, layer='wood')
        stick(p, [V(x + sx * .09, .62, -.44), V(x + sx * .09, .64, .44)], [.026, .024], pole, seg=5, layer='wood')   # keeps the feet together
        p.tube([(x, TOP - .06, -.07), (x + .02, TOP + .06, -.05), (x - .02, TOP + .07, .05), (x, TOP - .05, .07), (x, TOP - .06, -.07)], .017, shade(rope, .85), seg=5, layer='cloth')
    for sx in (-1, 1):
        x = sx * .25
        stick(p, [V(x, TOP - .04, 0), V(x, 1.3, .004), V(x, SEAT + .04, 0)], [.013, .013, .013], rope, seg=5, layer='cloth')
        p.tube([(x, TOP - .05, -.052), (x, TOP + .062, -.03), (x, TOP + .062, .03), (x, TOP - .05, .052), (x, TOP - .06, 0)], .015, shade(rope, .8), seg=5, layer='cloth')
        ico(p, (x, SEAT - .015, 0), (.03, .034, .03), shade(rope, .85), sub=1, layer='cloth')      # knot under the seat
        stick(p, [V(x, SEAT - .03, 0), V(x + sx * .012, SEAT - .12, .012)], [.009, .003], rope, layer='cloth')
        p.box(x, SEAT + .042, 0, .045, .008, .05, shade(rope, .8), bevel=.003, layer='cloth')
    p.board(0, SEAT, 0, .62, .042, .22, wood, wobble=.002, bevel=.01, layer='wood', tint=1.0)

# ---------------------------------------------------------------- flag (Turkish Flag Law 2893 proportions)
def crt_flag_tr(p):
    from mathutils.geometry import tessellate_polygon
    from mathutils import Vector
    G = .56; L = 1.5 * G; red = '#e30a17'; white = '#f4f2ee'
    x0 = -.42; y0 = .02                      # hoist edge (after the sleeve), bottom edge
    def circ(cx, r, a0, a1, n): return [(cx + r * math.cos(a0 + (a1 - a0) * i / n), r * math.sin(a0 + (a1 - a0) * i / n)) for i in range(n + 1)]
    c1, r1 = .5 * G, .25 * G                 # outer circle of the crescent
    c2, r2 = c1 + .0625 * G, .2 * G          # inner circle
    # the horns: where the two circles cross
    xi = (r1 * r1 - r2 * r2 + c2 * c2 - c1 * c1) / (2 * (c2 - c1)); yi = math.sqrt(r1 * r1 - (xi - c1) ** 2)
    a1 = math.atan2(yi, xi - c1); a2 = math.atan2(yi, xi - c2)
    outer = circ(c1, r1, a1, TAU - a1, 24); inner = circ(c2, r2, TAU - a2, a2, 18)
    cres = outer + inner[1:-1]
    R = G / 8; sc = c2 - r2 + G / 3 + R     # star circle: 1/3 G from the inner circle's edge
    star = []
    rin = R * math.sin(math.radians(18)) / math.sin(math.radians(126))
    for i in range(10):
        a = math.pi + TAU * i / 10; rr = R if i % 2 == 0 else rin
        star.append((sc + rr * math.cos(a), rr * math.sin(a)))
    def cy(o): return [(x, y + G / 2) for x, y in o]
    cres, star = cy(cres), cy(star)
    rect = [(0, 0), (L, 0), (L, G), (0, G)]
    def tess(loops):
        flat = [q for l in loops for q in l]
        return [[flat[k] for k in t] for t in tessellate_polygon([[Vector((q[0], q[1], 0)) for q in l] for l in loops])]
    def clip(poly, x, keep_low):
        out = []
        for i, a in enumerate(poly):
            b = poly[(i + 1) % len(poly)]
            ina = (a[0] <= x) == keep_low or a[0] == x; inb = (b[0] <= x) == keep_low or b[0] == x
            if ina: out.append(a)
            if ina != inb and a[0] != x and b[0] != x:
                t = (x - a[0]) / (b[0] - a[0]); out.append((x, a[1] + (b[1] - a[1]) * t))
        return out
    def wave(x, y):
        t = max(0, x) / L
        return .028 * math.sin(x / L * TAU * 1.35 - .6 + y * 2.2) * t ** .7
    def sag(x): return -.028 * (max(0, x) / L) ** 2
    def emit(tris, col, xa=0.0, xb=L, n=8):
        for tri in tris:
            for i in range(n):
                s0, s1 = xa + (xb - xa) * i / n, xa + (xb - xa) * (i + 1) / n
                poly = clip(clip(tri, s0, False), s1, True)
                if len(poly) < 3: continue
                area = sum(poly[k][0] * poly[(k + 1) % len(poly)][1] - poly[(k + 1) % len(poly)][0] * poly[k][1] for k in range(len(poly))) / 2
                if abs(area) < 2e-7: continue
                if area < 0: poly = poly[::-1]
                P, N = [], []
                for x, y in poly:
                    z = .03 + wave(x, y)
                    dzdx = (wave(x + .004, y) - wave(x - .004, y)) / .008; dzdy = (wave(x, y + .004) - wave(x, y - .004)) / .008
                    P.append((x0 + x, y0 + y + sag(x), z)); N.append(norm((-dzdx, -dzdy, 1)))
                uv = [(x, y) for x, y in poly]
                p.add(P, N, uv, [(0, k, k + 1) for k in range(1, len(P) - 1)], col, layer='cloth', ao=False)
                p.add([(q[0], q[1], q[2] - .0035) for q in P], [-v for v in N], uv, [(0, k + 1, k) for k in range(1, len(P) - 1)], col, layer='cloth', ao=False)
    emit(tess([rect, cres, star]), red)
    emit(tess([cres]), white)
    emit(tess([star]), white)
    emit(tess([[(-G / 30, 0), (0, 0), (0, G), (-G / 30, G)]]), white, -G / 30, 0.0, 1)          # hoist sleeve
    px = x0 - G / 60
    p.tube([(px, -.04, .03), (px, y0 + G + .03, .03)], .012, '#8c8f93', seg=8, layer='metal')
    ico(p, (px, y0 + G + .052, .03), (.024, .024, .024), '#b8964a', sub=1, layer='metal')
    for y in (.0, G - .01):                                                  # brackets into the wall
        p.box(px, y, .015, .03, .025, .032, '#3a3a3c', bevel=.004, skip='z', layer='metal')
        p.box(px, y - .012, .004, .055, .05, .008, '#3a3a3c', bevel=.003, skip='z', layer='metal')

PARTS = {f.__name__: f for f in (
    crt_tree_plane, crt_tree_olive, crt_tree_fruit, crt_tree_pine, crt_tree_poplar, crt_tree_pomegranate, crt_tree_cypress,
    crt_pot_geranium, crt_bush, crt_vine_wall, crt_arbour_vine_3x3, crt_grass_tuft, crt_rock_a, crt_rock_b, crt_woodpile,
    crt_veg_row, crt_haystack, crt_tin_planter, crt_tea_row, crt_corn_row, crt_sunflower, crt_dung_stack, crt_flag_tr,
    crt_snowman, crt_newyear_tree, crt_snow_pile, crt_leaf_pile, crt_swing)}
