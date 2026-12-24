"""The 4 x 4 leaf atlas (model.ts LEAF_CELL): every cell is one twig or plant composed from scanned CC0 leaves,
petals and needles, stem at the bottom centre. Cell row 0 is at the BOTTOM of the image."""
import numpy as np
from PIL import Image
from scipy import ndimage
from common import load, to_lin, to_srgb, blur, resize, ac_zip, ph_map, ph_info, lum

C = 640                      # working size of one cell; the atlas is delivered at 2048 (colour), 1024 and 512
MARGIN = 10


# ------------------------------------------------------------------ sprites
class Sprite:
    """rgb linear, normal xy, alpha; stem end at the bottom."""
    def __init__(self, rgb, nxy, a):
        self.rgb, self.nxy, self.a = rgb, nxy, a


def cut(rgb, nrm, alpha, min_area=1500, keep=40):
    lab, n = ndimage.label(alpha > 0.5)
    boxes = ndimage.find_objects(lab)
    out = []
    order = sorted(range(n), key=lambda i: -int((lab[boxes[i]] == i + 1).sum()))
    for i in order[:keep]:
        sl = boxes[i]
        own = ndimage.binary_dilation(lab[sl] == i + 1, iterations=2)
        if own.sum() < min_area:
            continue
        a = (alpha[sl] * own).astype(np.float32)
        out.append(Sprite(rgb[sl].astype(np.float32), nrm[sl][..., :2].astype(np.float32), a))
    return out


def rotate_sprite(s, deg):
    """counter-clockwise; normal vectors turn with the picture"""
    r = lambda x, o=1: ndimage.rotate(x, deg, axes=(1, 0), reshape=True, order=o, mode='constant', cval=0.0)
    a = np.clip(r(s.a), 0, 1)
    rgb = np.dstack([r(s.rgb[..., i]) for i in range(3)])
    nx, ny = r(s.nxy[..., 0]), r(s.nxy[..., 1])
    c, si = np.cos(np.radians(deg)), np.sin(np.radians(deg))
    ys, xs = np.nonzero(a > 0.2)
    sl = (slice(ys.min(), ys.max() + 1), slice(xs.min(), xs.max() + 1))
    return Sprite(rgb[sl].astype(np.float32), np.dstack([nx * c - ny * si, nx * si + ny * c])[sl].astype(np.float32), a[sl])


def upright(s):
    """turn the long axis vertical (keeping which end was lower)"""
    ys, xs = np.nonzero(s.a > 0.5)
    cov = np.cov(np.vstack([xs - xs.mean(), -(ys - ys.mean())]))
    v = np.linalg.eigh(cov)[1][:, -1]
    if v[1] < 0:
        v = -v
    return rotate_sprite(s, 90 - np.degrees(np.arctan2(v[1], v[0])))


def acg(asset, pre=0, straighten=False, res='2K-JPG', min_area=1500):
    folder = ac_zip(asset, res)
    f = lambda k: folder / f'{asset}_{res}_{k}.jpg'
    rgb = to_lin(load(f('Color')))
    alpha = load(f('Opacity'))
    alpha = alpha[..., 0] if alpha.ndim == 3 else alpha
    nrm = load(f('NormalGL')) * 2 - 1
    sp = cut(rgb, nrm, alpha, min_area)
    if pre:
        sp = [rotate_sprite(s, pre) for s in sp]
    if straighten:
        sp = [upright(s) for s in sp]
    return sp


def ph_sheet(asset, keys=('Diffuse', 'Alpha', 'nor_gl'), res='2k'):
    rgb = to_lin(load(ph_map(asset, keys[0], res, ('png', 'jpg'))))
    a = load(ph_map(asset, keys[1], res, ('png', 'jpg')))
    a = a[..., 0] if a.ndim == 3 else a
    nrm = load(ph_map(asset, keys[2], res)) * 2 - 1
    return rgb, a, nrm


def pick_at(sheet, points, min_area=300):
    """sprites whose component contains one of the given points (fractions of the model texture sheet)"""
    rgb, alpha, nrm = sheet
    lab, _ = ndimage.label(alpha > 0.5)
    boxes = ndimage.find_objects(lab)
    out = []
    S = alpha.shape[0]
    for fx, fy in points:
        x, y = int(fx * S), int(fy * S)
        win = lab[y - 30:y + 31, x - 30:x + 31]
        ids, n = np.unique(win[win > 0], return_counts=True)
        if not len(ids):
            raise ValueError(f'no leaf part at {fx},{fy}')
        i = int(ids[np.argmax(n)])
        sl = boxes[i - 1]
        own = ndimage.binary_dilation(lab[sl] == i, iterations=2)
        if own.sum() >= min_area:
            out.append(Sprite(rgb[sl].astype(np.float32), nrm[sl][..., :2].astype(np.float32), (alpha[sl] * own).astype(np.float32)))
    return out


# ------------------------------------------------------------------ canvas
class Cell:
    def __init__(self, seed):
        self.rgb = np.zeros((C, C, 3), np.float32)
        self.nxy = np.zeros((C, C, 2), np.float32)
        self.a = np.zeros((C, C), np.float32)
        self.rng = np.random.default_rng(seed)

    def put(self, s, x, y, length, angle=0.0, tone=1.0, tint=(1, 1, 1), anchor='stem', tilt=0.18, shadow=0.45, squash=1.0, flip=None):
        """x, y in cell units (y down). angle: degrees from straight up, clockwise. length: longest side in cell units."""
        rng = self.rng
        rgb, nxy, a = s.rgb, s.nxy, s.a
        if rng.random() < 0.5 if flip is None else flip:
            rgb, a = rgb[:, ::-1], a[:, ::-1]
            nxy = nxy[:, ::-1] * np.array([-1, 1], np.float32)
        h, w = a.shape
        k = length * C / max(h, w)
        nw, nh = max(2, round(w * k * squash)), max(2, round(h * k))
        pre = a[..., None]
        rgbp = resize(np.ascontiguousarray(rgb * pre), nw, nh, wrap=False)
        nxp = resize(np.ascontiguousarray(nxy * pre), nw, nh, wrap=False)
        ap = np.clip(resize(np.ascontiguousarray(a), nw, nh, wrap=False), 0, 1)
        t = Sprite(np.clip(rgbp / np.maximum(ap, 0.05)[..., None], 0, 1), nxp / np.maximum(ap, 0.05)[..., None], ap)
        # pad so that the anchor is the centre of the image, then turn about it
        ay = nh - 1 if anchor == 'stem' else nh // 2
        half = int(np.ceil(np.hypot(nw / 2, max(ay, nh - ay)))) + 2
        big = lambda v: np.pad(v, ((half - ay, half - (nh - ay)), (half - nw // 2, half - (nw - nw // 2))) + ((0, 0),) * (v.ndim - 2))
        rgbb, nb, ab = big(t.rgb), big(t.nxy), big(t.a)
        r = lambda v: ndimage.rotate(v, -angle, reshape=False, order=1, mode='constant')
        ab = np.clip(r(ab), 0, 1)
        rgbb = np.dstack([r(rgbb[..., i]) for i in range(3)])
        nx, ny = r(nb[..., 0]), r(nb[..., 1])
        c, si = np.cos(np.radians(-angle)), np.sin(np.radians(-angle))
        nx, ny = nx * c - ny * si, nx * si + ny * c
        tx, ty = rng.normal(0, tilt), rng.normal(0, tilt)
        nx, ny = np.clip(nx + tx, -0.85, 0.85), np.clip(ny + ty, -0.85, 0.85)
        x0, y0 = int(round(x * C)) - half, int(round(y * C)) - half
        dx0, dy0 = max(x0, 0), max(y0, 0)
        dx1, dy1 = min(x0 + 2 * half, C), min(y0 + 2 * half, C)
        if dx1 <= dx0 or dy1 <= dy0:
            return
        sl = (slice(dy0 - y0, dy1 - y0), slice(dx0 - x0, dx1 - x0))
        dl = (slice(dy0, dy1), slice(dx0, dx1))
        al = ab[sl][..., None]
        if shadow:
            sh = blur(np.pad(ab, 12), 5.0)[12:-12, 12:-12]
            sh = np.roll(sh, (9, 4), (0, 1))[sl][..., None]
            self.rgb[dl] *= 1 - shadow * sh * (1 - al)
        col = rgbb[sl] * np.array(tint, np.float32) * tone
        self.rgb[dl] = self.rgb[dl] * (1 - al) + col * al
        self.nxy[dl] = self.nxy[dl] * (1 - al) + np.dstack([nx, ny])[sl] * al
        self.a[dl] = np.maximum(self.a[dl], al[..., 0])

    def stroke(self, pts, w0, w1, colour, grain):
        """tapered twig along a polyline (cell units), skin taken from a bark scan, lit as a cylinder"""
        p = np.array(pts, np.float32) * C
        yy, xx = np.mgrid[0:C, 0:C].astype(np.float32)
        lens = np.linalg.norm(np.diff(p, axis=0), axis=1)
        total, done = lens.sum(), 0.0
        best = np.full((C, C), 9.0, np.float32)
        side = np.zeros((C, C, 2), np.float32)
        for (ax, ay), (bx, by), ln in zip(p[:-1], p[1:], lens):
            dx, dy = bx - ax, by - ay
            t = np.clip(((xx - ax) * dx + (yy - ay) * dy) / max(ln * ln, 1e-3), 0, 1)
            ox, oy = xx - ax - t * dx, yy - ay - t * dy
            d = np.hypot(ox, oy)
            r = (w0 + (w1 - w0) * (done + t * ln) / total) * C / 2
            q = d / np.maximum(r, 0.6)
            m = q < best
            best[m] = q[m]
            side[m] = np.dstack([ox / np.maximum(r, 0.6), -oy / np.maximum(r, 0.6)])[m]
            done += ln
        al = np.clip((1.15 - best) * 4, 0, 1)[..., None]
        skin = grain[:C, :C][..., None] * np.array(colour, np.float32)
        self.rgb = self.rgb * (1 - al) + skin * al
        self.nxy = self.nxy * (1 - al) + np.clip(side, -0.8, 0.8) * al
        self.a = np.maximum(self.a, al[..., 0])


def bezier(a, b, c, n=8):
    t = np.linspace(0, 1, n)[:, None]
    return (1 - t) ** 2 * np.array(a) + 2 * (1 - t) * t * np.array(b) + t ** 2 * np.array(c)


def angle_of(dx, dy):
    """clockwise from straight up, y down"""
    return float(np.degrees(np.arctan2(dx, -dy)))


def scatter(rng, n, cx, cy, rx, ry):
    """n points spread evenly inside an ellipse (sunflower pattern with jitter)"""
    i = np.arange(n) + 0.5
    r = np.sqrt(i / n)
    t = i * 2.39996 + rng.random() * 6.3
    x = cx + rx * r * np.cos(t) + rng.normal(0, 0.02, n)
    y = cy + ry * r * np.sin(t) + rng.normal(0, 0.02, n)
    return list(zip(x, y))


def crown(cell, leaves, grain, bark, n, size, centre=(0.5, 0.47), radius=(0.37, 0.38), droop=0.0, tint=(1, 1, 1), jitter=28,
          tones=(0.72, 1.22), twig=(0.026, 0.008), branches=6, spray=0.0):
    """A broadleaf twig: forking stems, then leaves from the inside (darker) outwards.
    spray: leaves further than this from a shoot are left out, so that a card reads as sprays with air between, not as a disc."""
    rng = cell.rng
    cx, cy = centre
    rx, ry = radius
    root = (0.5, 0.995)
    fork = (0.5 + rng.normal(0, 0.02), cy + ry * 0.55)
    paths = [bezier(root, (0.51, 0.85), fork), bezier(fork, (cx, cy + 0.05), (cx + rng.normal(0, .04), cy - ry * 0.6))]
    for i in range(branches):
        a = np.radians(-150 + 300 * (i + 0.5) / branches + rng.normal(0, 12))
        reach = 1.0 if spray else 0.72
        end = (cx + rx * reach * np.sin(a), cy - ry * reach * np.cos(a))
        start = paths[1][rng.integers(0, 4)] if i % 2 else fork
        paths.append(bezier(tuple(start), ((start[0] + end[0]) / 2, min(start[1], end[1]) + 0.02), end))
    for i, p in enumerate(paths):
        cell.stroke(p, twig[0] if i < 2 else twig[0] * 0.55, twig[1], bark, grain)
    pts = scatter(rng, n, cx, cy, rx, ry)
    nodes = np.vstack(paths[1:])
    if spray:
        shoots = np.vstack([p[len(p) // 3:] for p in paths[1:]])
        pts = [q for q in pts if np.sqrt(((shoots - q) ** 2).sum(1).min()) < spray * rng.uniform(0.6, 1.25)]
    def depth(p):
        return ((p[0] - cx) / rx) ** 2 + ((p[1] - cy) / ry) ** 2 + rng.random() * 0.45
    for x, y in sorted(pts, key=depth):
        d2 = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2
        k = nodes[np.argmin(((nodes - (x, y)) ** 2).sum(1))]
        out = angle_of(x - cx, y - cy)
        ang = out + rng.normal(0, jitter)
        if droop:
            ang = ang + droop * (((180 - ang) + 180) % 360 - 180)
        ln = size * rng.uniform(0.78, 1.18)
        # the blade is centred on its point, its stalk turned towards the branch
        ux, uy = np.sin(np.radians(ang)), -np.cos(np.radians(ang))
        bx, by = x - ux * ln * 0.5, y - uy * ln * 0.5
        if ((k[0] - bx) ** 2 + (k[1] - by) ** 2) < 0.02:
            cell.stroke([tuple(k), (bx, by)], 0.008, 0.005, bark, grain)
        tone = rng.uniform(*tones) * (0.62 + 0.38 * min(1, d2 * 1.4))
        warm = 1 + rng.normal(0, 0.09)
        cell.put(leaves[rng.integers(len(leaves))], bx, by, ln, ang, tone, (tint[0] * warm, tint[1], tint[2] / warm),
                 squash=rng.uniform(0.7, 1.0))


def florets(cell, flower, cx, cy, r, n, size, tones=(0.8, 1.15), tint=(1, 1, 1)):
    rng = cell.rng
    pts = scatter(rng, n, cx, cy, r, r * 0.82)
    for x, y in sorted(pts, key=lambda p: p[1] + rng.random() * 0.05):
        cell.put(flower, x, y, size * rng.uniform(0.8, 1.15), rng.uniform(0, 360), rng.uniform(*tones), tint,
                 anchor='centre', shadow=0.35, squash=rng.uniform(0.75, 1))


def recolour(sprite, colour, keep=0.0):
    """petals dyed to `colour`, keeping the veins and shading of the scan"""
    l = lum(sprite.rgb)
    m = l[sprite.a > 0.5].mean()
    c = np.array(colour, np.float32) * (np.clip(l / m, 0.3, 1.8) ** 0.8)[..., None]
    return Sprite(np.clip(c * (1 - keep) + sprite.rgb * keep, 0, 1).astype(np.float32), sprite.nxy, sprite.a)


# ------------------------------------------------------------------ the sixteen cells
def cells():
    grain = lum(to_lin(load(ph_map('bark_brown_02', 'Diffuse', '1k'))))
    grain = (grain / grain.mean()).clip(0.3, 2.2)[:C, :C]
    brown = (0.085, 0.055, 0.033)
    grey = (0.14, 0.12, 0.09)
    green = (0.06, 0.10, 0.025)

    beech, lilac_h, horn, heart = acg('LeafSet024'), acg('LeafSet023', pre=90), acg('LeafSet014'), acg('LeafSet004')
    willow = acg('LeafSet013', straighten=True)
    maple = acg('LeafSet010')
    round_ = acg('LeafSet009')
    crane = acg('LeafSet025')
    small = acg('LeafSet001')
    box = acg('LeafSet002')
    veined = acg('LeafSet018')
    fallen = acg('LeafSet011') + acg('LeafSet012') + acg('LeafSet030') + acg('LeafSet027') + acg('LeafSet028', min_area=2500)
    blades = acg('Foliage001', straighten=True) + acg('Foliage006', straighten=True) + acg('Foliage008', pre=90)
    heads = acg('Foliage002', straighten=True, min_area=400) + acg('Foliage003', straighten=True, min_area=400)
    heads = [s for s in heads if s.a.shape[0] > 900]      # whole stalks only, not single seeds
    ears = acg('Foliage004', straighten=True, min_area=400)

    pine = ph_sheet('pine_tree_01', ('twig_diff', 'twig_alpha', 'twig_nor_gl'))
    peri = ph_sheet('periwinkle_plant', ('Diffuse', 'opacity', 'nor_gl'))
    empo = ph_sheet('flower_empodium')
    twigs = pick_at(pine, [(0.125, 0.19), (0.77, 0.43)])
    twigs = [upright(t) for t in twigs]
    flower = pick_at(peri, [(0.405, 0.366)])[0]
    stamen = pick_at(empo, [(0.665, 0.647)])[0]

    out = {}

    c = Cell(1); crown(c, beech, grain, brown, 230, 0.112, tint=(0.80, 0.92, 0.70), radius=(0.43, 0.42), branches=9, spray=0.062); out['broad_a'] = c
    c = Cell(2); crown(c, horn, grain, brown, 215, 0.115, tint=(0.46, 0.58, 0.55), radius=(0.43, 0.42), branches=9, spray=0.058); out['broad_b'] = c

    for name, seed, silver in (('olive_a', 3, 0.30), ('olive_b', 4, 0.45)):
        c = Cell(seed); rng = c.rng
        leaf = []
        for s in willow:
            l = lum(s.rgb)[..., None]
            leaf.append(Sprite((l * np.array([0.86, 1.0, 0.72]) * 0.72 + s.rgb * 0.12).astype(np.float32), s.nxy, s.a))
        stems = [bezier((0.5, 0.995), (0.52, 0.7), (0.5, 0.12), 14)]
        for i, (y, sx) in enumerate(((0.82, -1), (0.76, 1), (0.62, -1), (0.56, 1), (0.40, -1), (0.36, 1))):
            stems.append(bezier((0.5, y), (0.5 + sx * 0.2, y - 0.08), (0.5 + sx * rng.uniform(.26, .38), y - rng.uniform(.14, .30)), 10))
        for i, p in enumerate(stems):
            c.stroke(p, 0.022 if i == 0 else 0.012, 0.004, grey, grain)
        spots = [(p[j], p[j] - p[j - 1]) for p in stems for j in range(2, len(p))]
        for k in rng.permutation(int(len(spots) * 3.4)):
            pos, d = spots[k % len(spots)]
            sgn = 1 if k % 2 else -1
            ang = angle_of(*d) + sgn * rng.uniform(25, 70)
            pale = rng.random() < silver
            c.put(leaf[rng.integers(len(leaf))], pos[0] + rng.normal(0, .012), pos[1] + rng.normal(0, .012), rng.uniform(0.12, 0.17), ang,
                  rng.uniform(1.35, 1.75) if pale else rng.uniform(0.7, 1.15), (1.0, 1.02, 1.25) if pale else (1, 1, 1),
                  shadow=0.3, squash=1.25)
        out[name] = c

    for name, seed, spread in (('pine_a', 5, 1.0), ('pine_b', 6, 0.8)):
        c = Cell(seed); rng = c.rng
        c.stroke(bezier((0.5, 0.995), (0.5, 0.6), (0.5, 0.2)), 0.034, 0.012, brown, grain)
        sprigs = []
        for i, y in enumerate((0.95, 0.88, 0.80, 0.72, 0.64, 0.56, 0.48, 0.40)):
            for sx in (-1, 1):
                sprigs.append((0.5, y - (0.04 if sx > 0 else 0), sx * rng.uniform(42, 70) * spread, 0.50 - i * 0.024))
        sprigs += [(0.5, 0.42, 0, 0.42), (0.5, 0.60, -20, 0.40), (0.5, 0.55, 22, 0.40), (0.5, 0.98, -38 * spread, 0.46), (0.5, 0.98, 40 * spread, 0.46)]
        for x, y, ang, ln in sprigs:
            c.put(twigs[rng.integers(len(twigs))], x, y, ln * rng.uniform(.9, 1.08), ang + rng.normal(0, 6),
                  rng.uniform(0.62, 1.0), (0.66, 0.90, 0.72), squash=rng.uniform(1.25, 1.55), shadow=0.35)
        out[name] = c

    c = Cell(7); crown(c, heart, grain, grey, 240, 0.105, droop=0.45, tint=(0.95, 1.05, 0.75), radius=(0.38, 0.43), tones=(0.75, 1.3), branches=9, spray=0.06); out['poplar'] = c
    c = Cell(8); crown(c, maple, grain, brown, 30, 0.34, droop=0.35, tint=(0.44, 0.54, 0.52), radius=(0.33, 0.34), jitter=40); out['vine'] = c

    c = Cell(9); rng = c.rng
    crown(c, crane, grain, green, 26, 0.27, centre=(0.5, 0.66), radius=(0.33, 0.24), tint=(0.62, 0.72, 0.60), jitter=45)
    red = recolour(flower, (0.55, 0.012, 0.010))
    for hx, hy, hr, n in ((0.29, 0.34, 0.125, 17), (0.71, 0.29, 0.135, 19), (0.50, 0.15, 0.115, 14), (0.56, 0.50, 0.085, 9)):
        c.stroke(bezier((0.5, 0.82), (hx, 0.6), (hx, hy)), 0.014, 0.010, green, grain)
        florets(c, red, hx, hy, hr, n, 0.11)
    out['geranium'] = c

    c = Cell(10); rng = c.rng
    crown(c, small, grain, green, 70, 0.19, centre=(0.5, 0.54), radius=(0.37, 0.34), tint=(0.48, 0.62, 0.48))
    petal = recolour(flower, (0.50, 0.035, 0.075))
    heart_ = recolour(flower, (0.30, 0.008, 0.030))
    for hx, hy, d in ((0.33, 0.33, 0.29), (0.68, 0.48, 0.25), (0.55, 0.17, 0.22), (0.29, 0.66, 0.17)):
        for k, (sp, scale, tone) in enumerate(((petal, 1.0, 1.0), (petal, 0.80, 1.18), (petal, 0.60, 0.92), (heart_, 0.44, 1.15), (petal, 0.27, 0.85), (heart_, 0.16, 0.8))):
            c.put(sp, hx, hy - k * d * 0.012, d * scale, k * 47 + rng.uniform(0, 30), tone, anchor='centre', shadow=0.4, tilt=0.3)
    out['rose'] = c

    c = Cell(11); rng = c.rng
    limbs = [bezier((0.5, 0.995), (0.55, 0.7), (0.46, 0.45), 10), bezier((0.46, 0.45), (0.40, 0.28), (0.45, 0.10), 8),
             bezier((0.50, 0.75), (0.30, 0.66), (0.16, 0.46), 9), bezier((0.50, 0.62), (0.72, 0.52), (0.86, 0.30), 9),
             bezier((0.46, 0.45), (0.62, 0.34), (0.68, 0.12), 8), bezier((0.45, 0.32), (0.30, 0.26), (0.20, 0.16), 6)]
    for i, p in enumerate(limbs):
        c.stroke(p, 0.030 if i == 0 else 0.018, 0.007, brown, grain)
    spots = [p[j] for p in limbs for j in range(2, len(p))]
    for k in range(80):
        x, y = spots[rng.integers(len(spots))] + rng.normal(0, .045, 2)
        c.put(small[rng.integers(len(small))], x, y, rng.uniform(.07, .11), rng.uniform(-90, 90), rng.uniform(.9, 1.3), (0.8, 1.0, 0.55), anchor='centre')
    white = recolour(flower, (0.86, 0.70, 0.70))
    pink = recolour(flower, (0.80, 0.34, 0.42))
    gold = recolour(stamen, (0.70, 0.42, 0.03))
    for k in rng.permutation(int(len(spots) * 2.3)):
        x, y = spots[k % len(spots)] + rng.normal(0, .048, 2)
        d = rng.uniform(0.09, 0.14)
        c.put(white if rng.random() < 0.68 else pink, x, y, d, rng.uniform(0, 360), rng.uniform(.85, 1.1), anchor='centre', shadow=0.3, tilt=0.3)
        c.put(gold, x, y, d * 0.34, rng.uniform(0, 360), 1.0, anchor='centre', shadow=0.2)
    out['blossom'] = c

    c = Cell(12); rng = c.rng
    for k, (x, y) in enumerate(sorted(scatter(rng, 74, 0.5, 0.56, 0.36, 0.33), key=lambda p: rng.random())):
        ang = angle_of(x - 0.5, y - 0.95) * 0.9 + rng.normal(0, 22)
        ln = rng.uniform(0.22, 0.32)
        c.put(box[rng.integers(len(box))], x - np.sin(np.radians(ang)) * ln * .5, y + np.cos(np.radians(ang)) * ln * .5, ln, ang,
              rng.uniform(0.55, 1.05) * (0.8 + 0.3 * (k / 74)), (0.55, 0.68, 0.50), squash=1.2)
    for p in (bezier((0.5, 0.995), (0.45, 0.85), (0.3, 0.7)), bezier((0.5, 0.995), (0.57, 0.85), (0.72, 0.72))):
        c.stroke(p, 0.024, 0.006, brown, grain)
    out['shrub'] = c

    for name, seed, parts, tint, n in (('grass_tuft', 13, blades, (0.80, 0.92, 0.55), 110), ('straw_tuft', 14, blades, None, 150)):
        c = Cell(seed); rng = c.rng
        stalks = parts if tint else [recolour(s, (0.42, 0.29, 0.10)) for s in blades[:14]]
        for k in range(n):
            u = rng.uniform(-1, 1)
            ang = u * 42 + rng.normal(0, 9)
            ln = rng.uniform(0.45, 0.93) * (1 - 0.25 * abs(u))
            c.put(stalks[rng.integers(len(stalks))], 0.5 + u * 0.17 + rng.normal(0, .03), 0.985 + rng.uniform(-.02, .01), ln, ang,
                  rng.uniform(0.6, 1.2), tint or (1, 1, 1), squash=rng.uniform(1.0, 1.6) if tint else rng.uniform(0.22, 0.42), shadow=0.3)
        if not tint:
            pale = [recolour(s, (0.55, 0.42, 0.19)) for s in heads + ears]
            for k in range(44):
                u = rng.uniform(-1, 1)
                c.put(pale[rng.integers(len(pale))], 0.5 + u * 0.14, 0.97, rng.uniform(0.6, 0.95) * (1 - 0.2 * abs(u)), u * 34 + rng.normal(0, 7),
                      rng.uniform(.85, 1.2), squash=1.7, shadow=0.2)
        out[name] = c

    c = Cell(15); rng = c.rng
    cab = []
    for s in veined:
        l = lum(s.rgb)
        rel = (l / l[s.a > 0.5].mean())[..., None]
        cab.append(Sprite(np.clip(np.array([0.135, 0.235, 0.135]) * rel ** 1.5, 0, 1).astype(np.float32), s.nxy * 1.3, s.a))
    for ang, ln in ((-92, .40), (90, .41), (-70, .50), (66, .52), (-50, .58), (47, .60), (-30, .62), (32, .66), (-8, .70), (12, .68)):
        c.put(cab[rng.integers(len(cab))], 0.5 + ang * 0.0006, 0.95 - abs(ang) * 0.0003, ln, ang + rng.normal(0, 7), rng.uniform(.5, .95),
              squash=rng.uniform(.8, 1.1), shadow=0.6, tilt=0.35)
    for ang, ln, y in ((-58, .34, .93), (55, .36, .93), (-30, .42, .94), (27, .40, .94), (-12, .46, .95), (10, .44, .95)):
        c.put(cab[rng.integers(len(cab))], 0.5, y, ln, ang + rng.normal(0, 5), rng.uniform(1.0, 1.45), (1.1, 1.08, 0.85), squash=.85, shadow=0.55, tilt=0.35)
    for ang, y in ((-25, .80), (28, .78), (2, .72)):
        c.put(cab[rng.integers(len(cab))], 0.5 + ang * .002, y, 0.27, ang, rng.uniform(1.3, 1.65), (1.15, 1.1, 0.8), anchor='centre', squash=1.0, shadow=0.6, tilt=0.3)
    out['cabbage'] = c

    c = Cell(16); rng = c.rng
    for x, y in sorted(scatter(rng, 170, 0.5, 0.5, 0.41, 0.41), key=lambda p: rng.random()):
        c.put(fallen[rng.integers(len(fallen))], x, y, rng.uniform(0.11, 0.18), rng.uniform(0, 360), rng.uniform(0.5, 1.0), anchor='centre',
              shadow=0.5, squash=rng.uniform(.6, 1), tilt=0.3)
    out['litter'] = c
    return out


ORDER = ['broad_a', 'broad_b', 'olive_a', 'olive_b', 'pine_a', 'pine_b', 'poplar', 'vine',
         'geranium', 'rose', 'blossom', 'shrub', 'grass_tuft', 'straw_tuft', 'cabbage', 'litter']


def bleed(rgb, a):
    """push-pull: colour of the leaves spreads under the mask, so mip maps get no dark fringes"""
    w = (a > 0.5).astype(np.float32)[..., None]
    pyr = [(rgb * w, w)]
    while pyr[-1][1].shape[0] > 1:
        c, k = pyr[-1]
        if c.shape[0] % 2:
            c, k = np.pad(c, ((0, 1), (0, 1), (0, 0))), np.pad(k, ((0, 1), (0, 1), (0, 0)))
        down = lambda v: v[0::2, 0::2] + v[1::2, 0::2] + v[0::2, 1::2] + v[1::2, 1::2]
        dc, dk = down(c), down(k)
        pyr.append((dc / np.maximum(dk, 1), np.minimum(dk, 1)) if False else (dc / np.maximum(dk, 1e-6) * np.minimum(dk, 1), np.minimum(dk, 1)))
    fill = pyr[-1][0] / np.maximum(pyr[-1][1], 1e-6)
    for c, k in reversed(pyr[:-1]):
        up = np.repeat(np.repeat(fill, 2, 0), 2, 1)[:c.shape[0], :c.shape[1]]
        fill = c + up * (1 - k)
    return fill


def build():
    made = cells()
    ims = {}
    for size in (2048, 1024, 512):
        cs = size // 4
        rgb = np.zeros((size, size, 3), np.float32)
        nxy = np.zeros((size, size, 2), np.float32)
        a = np.zeros((size, size), np.float32)
        for i, name in enumerate(ORDER):
            cell = made[name]
            m = max(2, MARGIN * cs // C)
            inner = cs - 2 * m
            pre = cell.a[..., None]
            al = np.clip(resize(cell.a, inner, inner, wrap=False), 0, 1)
            col = resize(np.ascontiguousarray(bleed(cell.rgb, cell.a)), inner, inner, wrap=False)
            n = resize(np.ascontiguousarray(cell.nxy * pre), inner, inner, wrap=False) / np.maximum(al, 0.05)[..., None]
            # small leaves and needles lose area in the alpha cut when shrunk: keep the covered share of the large image
            want = (cell.a > 0.5).mean()
            lo, hi = 0.5, 2.5
            for _ in range(14):
                k = (lo + hi) / 2
                lo, hi = (k, hi) if (al * k > 0.5).mean() < want else (lo, k)
            al = np.clip(al * lo, 0, 1)
            y0, x0 = (3 - i // 4) * cs + m, (i % 4) * cs + m
            rgb[y0:y0 + inner, x0:x0 + inner] = np.clip(col, 0, 1)
            nxy[y0:y0 + inner, x0:x0 + inner] = np.clip(n, -0.85, 0.85)
            a[y0:y0 + inner, x0:x0 + inner] = al
        rgb = np.clip(bleed(rgb, a), 0, 1)
        nxy[a < 0.05] = 0
        images_n = np.dstack([nxy[..., 0] * 0.5 + 0.5, nxy[..., 1] * 0.5 + 0.5, a]).astype(np.float32)
        ims[size] = (to_srgb(rgb.astype(np.float32)), images_n)
    src = [{'site': 'ambientCG', 'id': i, 'url': f'https://ambientcg.com/a/{i}', 'author': 'ambientCG (Lennart Demes)', 'licence': 'CC0'}
           for i in ('LeafSet001', 'LeafSet002', 'LeafSet004', 'LeafSet009', 'LeafSet010', 'LeafSet011', 'LeafSet012', 'LeafSet013',
                     'LeafSet014', 'LeafSet018', 'LeafSet023', 'LeafSet024', 'LeafSet025', 'LeafSet027', 'LeafSet028', 'LeafSet030',
                     'Foliage001', 'Foliage002', 'Foliage003', 'Foliage004', 'Foliage006', 'Foliage008')]
    for i in ('pine_tree_01', 'periwinkle_plant', 'flower_empodium', 'bark_brown_02'):
        src.append({'site': 'Poly Haven', 'id': i, 'url': f'https://polyhaven.com/a/{i}', 'author': ', '.join(ph_info(i)['authors']), 'licence': 'CC0'})
    cover = {n: round(float((made[n].a > 0.5).mean()), 3) for n in ORDER}
    print('leaf opaque share', cover)
    return ims, 1.0, '#ffffff', src
