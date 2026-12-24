"""One scan -> neutralised colour + normal + cavity at the delivery sizes."""
import numpy as np
from common import load, to_lin, blur, resize, smooth01, lum, ph_map, ac_zip

SIZES = (1024, 512)
FINE = 2048                    # colour only, for a close look on strong devices


def turn(a, k):
    return np.rot90(a, k).copy() if k else a


def ac_maps(spec):
    """Same four maps from an ambientCG material."""
    asset, res = spec['id'], spec.get('res', '2K-JPG')
    folder = ac_zip(asset, res)
    f = lambda key: folder / f'{asset}_{res}_{key}.jpg'
    col = to_lin(load(f('Color')))
    opt = lambda key, d: load(f(key)) if f(key).exists() else np.full(col.shape[:2], d, np.float32)
    ao, disp = (x[..., 0] if x.ndim == 3 else x for x in (opt('AmbientOcclusion', 1.0), opt('Displacement', 0.5)))
    return col, load(f('NormalGL')) * 2 - 1, ao, disp


def scan_maps(spec):
    """Maps of one Poly Haven (or ambientCG, site='ac') scan as float arrays: colour linear, normal as vectors, ao, height."""
    if spec.get('site') == 'ac':
        return turned(ac_maps(spec), spec.get('rot', 0))
    res = spec.get('res', '2k')
    asset = spec['id']
    col = to_lin(load(ph_map(asset, 'Diffuse', res)))
    S = col.shape[0]
    def opt(key, default):
        p = ph_map(asset, key, res)
        if p is None:
            return np.full((S, S), default, np.float32)
        a = load(p)
        return a[..., 0] if a.ndim == 3 else a
    nrm = load(ph_map(asset, 'nor_gl', res)) * 2 - 1
    ao = opt('AO', 1.0)
    disp = opt('Displacement', 0.5)
    return turned((col, nrm, ao, disp), spec.get('rot', 0))


def turned(maps, rot):
    col, nrm, ao, disp = maps
    k = rot % 4
    if k:
        col, nrm, ao, disp = (turn(x, k) for x in (col, nrm, ao, disp))
        for _ in range(k):                      # a quarter turn CCW of the image turns the vectors with it
            nrm = np.dstack([-nrm[..., 1], nrm[..., 0], nrm[..., 2]])
    return col, nrm, ao, disp


def crop_tile(a, box):
    """box = (x, y, w, h) as fractions; the cut edges are cross-faded with the pixels beyond them so it tiles again."""
    S = a.shape[0]
    x, y, w, h = (int(round(v * S)) for v in box)
    f = max(8, w // 12)
    idx_x = (np.arange(x - f, x + w) % S)
    idx_y = (np.arange(y - f, y + h) % S)
    c = a[np.ix_(idx_y, idx_x)].astype(np.float32)
    def fade(c, axis, n):
        c = np.moveaxis(c, axis, 0)
        out = c[f:f + n].copy()
        t = smooth01(np.linspace(0, 1, f), 0, 1).astype(np.float32).reshape((-1,) + (1,) * (c.ndim - 1))
        out[n - f:] = out[n - f:] * (1 - t) + c[:f] * t
        return np.moveaxis(out, 0, axis)
    c = fade(c, 0, h)
    c = fade(c, 1, w)
    return c


def heal(a, rects):
    """Covers an eye-catching spot with another part of the same scan: (x, y, w, h, dx, dy) as fractions, soft edge."""
    a = a.copy()
    H, W = a.shape[:2]
    for x, y, w, h, dx, dy in rects:
        yy, xx = np.arange(int(y * H), int((y + h) * H)) % H, np.arange(int(x * W), int((x + w) * W)) % W
        f = max(4, len(yy) // 6)
        ramp = lambda n: smooth01(np.minimum(np.arange(n), np.arange(n)[::-1]) / f, 0, 1).astype(np.float32)
        m = np.outer(ramp(len(yy)), ramp(len(xx))).reshape((len(yy), len(xx)) + (1,) * (a.ndim - 2))
        src = a[np.ix_((yy + int(dy * H)) % H, (xx + int(dx * W)) % W)]
        a[np.ix_(yy, xx)] = a[np.ix_(yy, xx)] * (1 - m) + src * m
    return a


def even_out(col, strength, frac=0.1):
    """Removes large-scale brightness and colour drift, which is what gives a repeat away."""
    sigma = col.shape[0] * frac
    low = blur(col, sigma)
    mean = col.reshape(-1, 3).mean(0)
    return np.clip(col / np.maximum(low / mean, 1e-3) ** strength, 0, None).astype(np.float32)


def calm(col, strength, frac=0.018, limit=1.4):
    """Softens single eye-catching spots (a white stone, a dark hole): only what lies far outside the usual spread."""
    low = lum(blur(col, col.shape[0] * frac))
    lr = np.log(np.maximum(low / low.mean(), 1e-3))
    t = limit * lr.std()
    excess = lr - np.clip(lr, -t, t)
    return (col * np.exp(-strength * excess)[..., None]).astype(np.float32)


def normalise_gain(col, gain=None):
    """Per channel: mean of the stored linear value = 1/gain. Returns (stored, gain, mean colour of the scan)."""
    mean = col.reshape(-1, 3).mean(0)
    r = col / mean
    peak = r.max(axis=2)
    if gain is None:
        gain = float(np.ceil(np.percentile(peak, 99.8) * 20) / 20)
        gain = min(max(gain, 1.3), 2.6)
    # soft shoulder instead of hard clipping for the few very bright texels
    knee = gain * 0.75
    over = np.maximum(r - knee, 0)
    r = np.where(r > knee, knee + (gain - knee) * (1 - np.exp(-over / (gain - knee))), r)
    out = r / gain
    for _ in range(3):
        out = np.clip(out * (1 / gain) / out.reshape(-1, 3).mean(0), 0, 1)
    return out.astype(np.float32), gain, mean


def cavity_map(ao, disp, tile, spec):
    """1 = open surface, 0 = deep joint. tile in metres."""
    S = disp.shape[0]
    px_per_m = S / tile
    depth = blur(disp, px_per_m * spec.get('cav_radius', 0.025)) - disp
    pos = np.clip(depth, 0, None)
    scale = max(np.percentile(pos, 98.5), 1e-4)
    d = np.clip(pos / scale, 0, 1)
    c = np.clip(ao, 0, 1) ** spec.get('ao_pow', 1.0) * (1 - spec.get('cav', 0.6) * d)
    c = c / max(np.percentile(c, 72), 1e-3)
    return np.clip(c, 0, 1).astype(np.float32)


def sharpen(a, amount):
    return np.clip(a + amount * (a - blur(a, 0.7)), 0, None).astype(np.float32)


def deliver(col, nrm, cav, spec, gain_fixed=None):
    """Downsample to the delivery sizes. Returns {size: (albedo_srgbable_linear, normal_rgb)}, gain, mean."""
    base = {}
    for size in (FINE, *SIZES):
        c = np.clip(resize(col, size), 0, None)
        c = sharpen(c, spec.get('sharpen', 0.25))
        n = resize(nrm, size)
        n = n / np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-6)
        k = np.clip(resize(cav, size), 0, 1)
        base[size] = (c, n, k)
    _, gain, mean = normalise_gain(base[1024][0], gain_fixed)
    out = {}
    for size, (c, n, k) in base.items():
        stored, _, _ = normalise_gain(c, gain)
        nn = np.dstack([n[..., 0] * 0.5 + 0.5, n[..., 1] * 0.5 + 0.5, k])
        out[size] = (stored, nn.astype(np.float32))
    return out, gain, mean


def prepare(spec, maps=None):
    """Full chain for a tileable scan. spec keys: id, tile, rot, crop, flat, nflat, sat, contrast, nscale, cav..."""
    col, nrm, ao, disp = maps or scan_maps(spec)
    if 'heal' in spec:
        col, nrm, ao, disp = (heal(a, spec['heal']) for a in (col, nrm, ao, disp))
    if 'crop' in spec:
        col, nrm, ao, disp = (crop_tile(a, spec['crop']) for a in (col, nrm, ao, disp))
        n = min(col.shape[0], col.shape[1])
        col, ao, disp = (resize(a, n) for a in (col, ao, disp))
        nrm = resize(nrm, n)
    col = even_out(col, spec.get('flat', 0.85), spec.get('flat_radius', 0.06))
    col = calm(col, spec.get('calm', 0.6))
    if spec.get('nflat', 0.6):
        nrm = nrm.copy()
        nrm[..., :2] -= blur(nrm[..., :2], col.shape[0] * 0.08) * spec.get('nflat', 0.6)
    if spec.get('sat', 1.0) != 1.0:
        g = lum(col)[..., None]
        col = np.clip(g + (col - g) * spec['sat'], 0, None).astype(np.float32)
    if spec.get('contrast', 1.0) != 1.0:
        m = col.reshape(-1, 3).mean(0)
        col = (m * (np.maximum(col, 1e-5) / m) ** spec['contrast']).astype(np.float32)
    if spec.get('nscale', 1.0) != 1.0:
        nrm = nrm.copy()
        nrm[..., :2] *= spec['nscale']
    nrm /= np.maximum(np.linalg.norm(nrm, axis=2, keepdims=True), 1e-6)
    cav = cavity_map(ao, disp, spec['tile'], spec)
    return deliver(col, nrm, cav, spec, spec.get('gain'))
