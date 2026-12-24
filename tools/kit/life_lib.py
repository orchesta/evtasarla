"""helpers of parts_life: fused organic bodies (Blender voxel remesh), eyes, ears, feathers, cloth hugging a body."""
import math
import numpy as np
from kitlib import Part, hexc, norm, M, SHELTERED

S = dict(flags=SHELTERED)

def rgb(c): return hexc(c) if isinstance(c, str) else tuple(c)
def tone(c, k): return tuple(max(0.0, min(1.0, v * k)) for v in rgb(c))
def mix(a, b, t):
    a, b = rgb(a), rgb(b); t = max(0.0, min(1.0, float(t)))
    return tuple(x + (y - x) * t for x, y in zip(a, b))
def smooth01(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t)
def noise3(q, f):
    """cheap smooth noise -1..1, deterministic in position"""
    x, y, z = q[0] * f, q[1] * f, q[2] * f
    return (math.sin(x + 1.7 * math.sin(y * .83 + 1.3)) * math.sin(y * 1.13 + 1.9 * math.sin(z * .71)) +
            math.sin(z * .97 + 1.5 * math.sin(x * .91 + 2.1)) * .7) / 1.7

# ---------------- primitives of an organic body: (verts, faces), outward winding
def _rings(rows, seg):
    """rows: list of (centre, s, q, ra, rb); first and last are poles (single vertex)"""
    V, F = [], []
    idx = []
    for i, (c, s, q, rr) in enumerate(rows):
        if rr < 1e-9: idx.append([len(V)] * seg); V.append(c); continue
        ring = []
        for j in range(seg):
            a = 2 * math.pi * j / seg
            ring.append(len(V)); V.append(c + (s * math.cos(a) + q * math.sin(a)) * rr)
        idx.append(ring)
    for i in range(len(rows) - 1):
        for j in range(seg):
            a, b, d, e = idx[i][j], idx[i][(j + 1) % seg], idx[i + 1][j], idx[i + 1][(j + 1) % seg]
            f = []
            for v in (a, b, e, d):
                if v not in f: f.append(v)
            if len(f) > 2: F.append(f)
    return V, F

def E(c, radii, rx=0, ry=0, rz=0, seg=14, rings=10):
    R = M(rx=rx, ry=ry, rz=rz)[:3, :3]
    V, F = [], []
    ax, s = np.array((0, 1.0, 0)), np.array((1.0, 0, 0)); q = np.cross(ax, s)
    rows = []
    for i in range(rings + 1):
        t = math.pi * i / rings - math.pi / 2
        rows.append((ax * math.sin(t), s, q, math.cos(t) if 0 < i < rings else 0.0))
    V, F = _rings(rows, seg)
    rad = np.array(radii, float); c = np.array(c, float)
    return [c + R @ (v * rad) for v in V], F

def C(p0, p1, r0, r1, sx=1.0, seg=12):
    """tapered capsule; sx flattens it sideways (necks, faces)"""
    p0, p1 = np.array(p0, float), np.array(p1, float)
    L = np.linalg.norm(p1 - p0); a = (p1 - p0) / L if L > 1e-9 else np.array((0, 1.0, 0))
    s = norm(np.cross((0, 1, 0) if abs(a[1]) < .9 else (1, 0, 0), a)); q = np.cross(a, s)
    rows = []
    for i, ang in enumerate((-90, -55, -25, 0)):
        t = math.radians(ang); rows.append((p0 + a * r0 * math.sin(t), s, q, r0 * math.cos(t) if i else 0.0))
    for i, ang in enumerate((0, 25, 55, 90)):
        t = math.radians(ang); rows.append((p1 + a * r1 * math.sin(t), s, q, r1 * math.cos(t) if i < 3 else 0.0))
    V, F = _rings(rows, seg)
    if sx != 1.0:
        out = []
        for v in V:
            t = max(0.0, min(L, float(np.dot(v - p0, a)))); o = p0 + a * t; d = v - o; d[0] *= sx; out.append(o + d)
        V = out
    return V, F

def chain(pts, radii, sx=1.0):
    return [C(pts[i], pts[i + 1], radii[i], radii[i + 1], sx=sx) for i in range(len(pts) - 1)]

class Surf:
    def __init__(self, verts, tris):
        from mathutils.bvhtree import BVHTree
        from mathutils import Vector
        self.V = Vector
        self.bvh = BVHTree.FromPolygons([Vector(v) for v in verts], tris)
    def hit(self, o, d, dist=3.0):
        h = self.bvh.ray_cast(self.V(np.array(o, float).tolist()), self.V(norm(d).tolist()), dist)
        if h[0] is None: return None
        return np.array(h[0]), np.array(h[1])
    def near(self, q):
        h = self.bvh.find_nearest(self.V(np.array(q, float).tolist()))
        return np.array(h[0]), np.array(h[1])

def organic(p, prims, voxel, tris, colfn, smooth=4, layer='flat', flags=SHELTERED, tint=0.0):
    """fuse closed primitives into one skin: voxel remesh, smooth, decimate to about `tris`, colour by position."""
    import bpy
    V, F = [], []
    for v, f in prims:
        b = len(V); V += [tuple(map(float, x)) for x in v]; F += [[b + k for k in ff] for ff in f]
    me = bpy.data.meshes.new('o'); me.from_pydata(V, [], F); me.update()
    ob = bpy.data.objects.new('o', me); bpy.context.scene.collection.objects.link(ob)
    m = ob.modifiers.new('r', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = voxel
    s = ob.modifiers.new('s', 'SMOOTH'); s.factor = 0.6; s.iterations = smooth
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg); tmp = ev.to_mesh(); tmp.calc_loop_triangles(); have = len(tmp.loop_triangles); ev.to_mesh_clear()
    d = ob.modifiers.new('d', 'DECIMATE'); d.ratio = min(1.0, tris / max(1, have))
    d.use_collapse_triangulate = True                  # no use_symmetry: it left folded slivers along x = 0, seen through as holes
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg); res = ev.to_mesh(); res.calc_loop_triangles()
    P = [np.array(v.co, float) for v in res.vertices]
    N = [np.array(n.vector, float) for n in res.vertex_normals]
    T = [tuple(t.vertices) for t in res.loop_triangles]
    ev.to_mesh_clear()
    bpy.data.objects.remove(ob); bpy.data.meshes.remove(me)
    ym = sum(v[1] for v in P) / len(P)
    UV = [(q[2], math.atan2(q[0], q[1] - ym) * 0.2) for q in P]
    p.add(P, N, UV, T, [rgb(colfn(q, n)) for q, n in zip(P, N)], layer=layer, flags=flags, tint=tint)
    return Surf(P, T)

def eye(p, surf, o, d, r, col, ring=None, slit=False):
    """set an eye into the skin where the ray hits it, with a light spot"""
    h = surf.hit(o, d)
    if h is None: return
    q, n = h
    if np.dot(n, d) > 0: n = -n
    u = norm(np.cross((0, 1, 0), n)); v = np.cross(n, u)
    def disc(rr, lift, c, sq=1.0, seg=10, dome=0.35):
        P = [q + n * (lift + rr * dome)]; N = [n]
        for i in range(seg):
            a = 2 * math.pi * i / seg
            off = u * math.cos(a) * rr + v * math.sin(a) * rr * sq
            P.append(q + off + n * lift); N.append(norm(n + off / rr * .7))
        T = [(0, 1 + i, 1 + (i + 1) % seg) for i in range(seg)]
        p.add(P, N, None, T, c, ao=False, **S)
    if ring: disc(r * 1.5, r * .10, ring, .85, dome=.25)
    disc(r, r * .30, col, .9, dome=.55)
    if slit: disc(r * .30, r * .80, '#0c0a08', 2.6, seg=6, dome=.2)
    g = q + n * (r * .95) + v * r * .34 + u * r * .26
    s = r * .24
    p.add([g - u * s, g - v * s, g + u * s, g + v * s], [n] * 4, None, [(0, 1, 2), (0, 2, 3)], '#f4f2ec', ao=False, **S)

def ear(p, base, tip, width, face, outer, inner, cup=0.015, tip_col=None, point=False):
    """cupped leaf shaped ear from base to tip, the hollow looks toward `face`"""
    base, tip_ = np.array(base, float), np.array(tip, float)
    d = tip_ - base; f = np.array(face, float); f = norm(f - norm(d) * np.dot(f, norm(d))); s = norm(np.cross(d, f))
    n = 6; k = 5
    front, back = [], []
    for i in range(n + 1):
        t = i / n
        w = width * ((1 - t) ** .8 * .95 + .05 if point else math.sin(math.pi * (.16 + .80 * t)) ** .75) * (1 if i < n else .12)
        fr, bk = [], []
        for j in range(k):
            a = j / (k - 1) * 2 - 1
            c = base + d * t + s * a * w / 2 + f * cup * (a * a - .6) * (1 - t * .5) * 2
            th = max(0.004, width * .11) * (1 - a * a) * (1 - t * .7) + .0015
            fr.append(c + f * th * .5); bk.append(c - f * th * .9)
        front.append(fr); back.append(bk)
    for sheet, col, sign in ((front, inner, 1), (back, outer, -1)):
        P, N, C_, T = [], [], [], []
        for i in range(n + 1):
            for j in range(k):
                P.append(sheet[i][j]); a = j / (k - 1) * 2 - 1
                N.append(norm(f * sign - s * a * .7 * sign))
                cc = rgb(col)
                if sign > 0 and abs(a) > .8: cc = rgb(outer)
                if tip_col: cc = mix(cc, tip_col, smooth01(.68, .92, i / n))
                C_.append(cc)
        for i in range(n):
            for j in range(k - 1):
                a, b, c, e = i * k + j, i * k + j + 1, (i + 1) * k + j + 1, (i + 1) * k + j
                q = [(a, b, c), (a, c, e)]
                nn = np.cross(P[b] - P[a], P[e] - P[a])
                if np.dot(nn, f * sign) < 0: q = [(x, z, y) for x, y, z in q]
                T += q
        p.add(P, N, None, T, C_, flags=SHELTERED)
    # rim between the two sheets
    for j_ in (0, k - 1):
        for i in range(n):
            quad = [front[i][j_], front[i + 1][j_], back[i + 1][j_], back[i][j_]]
            out = s * (1 if j_ else -1)
            if np.dot(np.cross(quad[1] - quad[0], quad[2] - quad[0]), out) < 0: quad = quad[::-1]
            p.add(quad, [out] * 4, None, [(0, 1, 2), (0, 2, 3)], mix(outer, tip_col, smooth01(.68, .92, i / n)) if tip_col else outer, flags=SHELTERED)

def spline(pts, widths, k=2):
    """Catmull-Rom subdivision of a polyline and its widths"""
    P = [np.array(q, float) for q in pts]; n = len(P); out, w = [], []
    for i in range(n - 1):
        p0, p1, p2, p3 = P[max(i - 1, 0)], P[i], P[i + 1], P[min(i + 2, n - 1)]
        for j in range(k):
            t = j / k
            out.append(0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
            w.append(widths[i] + (widths[i + 1] - widths[i]) * t)
    return out + [P[-1]], w + [widths[-1]]

def blade(p, pts, widths, col, face, thick=0.004, smooth=1, **kw):
    """a long feather or lock of hair: a two sided strip along pts, broad side looking along `face`"""
    if smooth > 1: pts, widths = spline(pts, widths, smooth)
    pts = [np.array(q, float) for q in pts]; n = len(pts); f0 = norm(face)
    rows = []
    for i in range(n):
        t = norm(pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)])
        f = norm(f0 - t * np.dot(f0, t)); s = norm(np.cross(t, f))
        rows.append((pts[i] - s * widths[i] / 2, pts[i] + f * thick, pts[i] + s * widths[i] / 2, pts[i] - f * thick, f, s))
    for side in (1, -1):
        P, N, T = [], [], []
        for l, mf, r, mb, f, s in rows:
            mid = mf if side > 0 else mb
            P += [l, mid, r]; N += [norm(f * side - s * .5), f * side, norm(f * side + s * .5)]
        for i in range(n - 1):
            for j in range(2):
                a, b, c, e = i * 3 + j, i * 3 + j + 1, i * 3 + j + 4, i * 3 + j + 3
                q = [(a, b, c), (a, c, e)]
                nn = np.cross(P[b] - P[a], P[e] - P[a])
                if np.dot(nn, rows[i][4] * side) < 0: q = [(x, z, y) for x, y, z in q]
                T += q
        p.add(P, N, None, T, [tone(col, 1.0 if j != 1 else 1.25) for _ in range(n) for j in range(3)], **kw)

def hugging(p, surf, ray, nu, nv, off, colfn, edge=(0.0, 0.0, 0.0), layer='flat', uv=None, **kw):
    """a sheet laid onto a body: ray(u, v) -> (origin, direction) toward the body; lifted by off(u, v) along the normal.
    edge: how far the rim drops back toward the body along u, v (so it has thickness)."""
    G, Nn, W = [], [], []
    for i in range(nu + 1):
        row, rn, rw = [], [], []
        for j in range(nv + 1):
            u, v = i / nu, j / nv
            o, d = ray(u, v); o = np.array(o, float); d = norm(d)
            h = surf.hit(o, d)
            if h is None: h = surf.near(o + d * np.linalg.norm(o) * .5)
            q, n = h
            if np.dot(n, d) > 0: n = -n
            row.append(q + n * off(u, v)); rn.append(n); rw.append(q - n * 0.004)
        G.append(row); Nn.append(rn); W.append(rw)
    # one quad per cell so colours stay crisp
    for i in range(nu):
        for j in range(nv):
            idx = ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))
            P = [G[a][b] for a, b in idx]; N = [Nn[a][b] for a, b in idx]
            UV = [(a / nu * uv[0], b / nv * uv[1]) for a, b in idx] if uv else [(q[2], q[1]) for q in P]
            T = [(0, 1, 2), (0, 2, 3)]
            if np.dot(np.cross(P[1] - P[0], P[2] - P[0]), N[0]) < 0: T = [(0, 2, 1), (0, 3, 2)]
            p.add(P, N, UV, T, colfn((i + .5) / nu, (j + .5) / nv), layer=layer, rand=0.3, **kw)
    # rim: drop the border down to the body
    border = [(i, 0) for i in range(nu)] + [(nu, j) for j in range(nv)] + [(i, nv) for i in range(nu, 0, -1)] + [(0, j) for j in range(nv, 0, -1)]
    cen = sum(G[a][b] for a, b in border) / len(border)
    for k in range(len(border)):
        a, b = border[k], border[(k + 1) % len(border)]
        q = [G[a[0]][a[1]], G[b[0]][b[1]], W[b[0]][b[1]], W[a[0]][a[1]]]
        nn = np.cross(q[1] - q[0], q[2] - q[0])
        if np.linalg.norm(nn) < 1e-10: continue
        out = (q[0] + q[1]) / 2 - cen
        if np.dot(nn, out) < 0: q = q[::-1]; nn = -nn
        u, v = (a[0] + b[0]) / 2 / nu, (a[1] + b[1]) / 2 / nv
        p.add(q, [norm(nn)] * 4, [(0, 0), (.05, 0), (.05, .02), (0, .02)], [(0, 1, 2), (0, 2, 3)], colfn(min(u, .999), min(v, .999)), layer=layer, **kw)
