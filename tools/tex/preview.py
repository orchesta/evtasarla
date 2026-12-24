"""Lights the finished files roughly as the app does (Lambert * tint, normal map, cavity, low warm sun, blue sky).
   python preview.py wall <name> [name...]  -> sheets with a 1.5 m close-up and an 8 x 6 m surface per tint"""
import json, sys
import numpy as np
from PIL import Image, ImageDraw
from common import OUT, LAYERS_JSON, load, to_lin, to_srgb, u8, from_hex, resize

SUN = np.array([-0.75, 0.42, 0.50]); SUN /= np.linalg.norm(SUN)      # from the left, low, raking
SUN_C = np.array([1.00, 0.80, 0.58]) * 2.3
SKY_C = np.array([0.42, 0.55, 0.80]) * 0.75
GND_C = np.array([0.45, 0.36, 0.26]) * 0.40


def shade(alb, n, cav):
    ndl = np.clip(n @ SUN, 0, 1)[..., None]
    up = (0.5 + 0.5 * n[..., 1])[..., None]
    amb = SKY_C * up + GND_C * (1 - up)
    c = cav[..., None]
    col = alb * (SUN_C * ndl * (0.45 + 0.55 * c) + amb * (0.25 + 0.75 * c))
    col *= 0.85
    return col / (1 + np.maximum(col - 0.8, 0) * 0.6)


def mips(a):
    out = [a]
    while out[-1].shape[0] > 4:
        x = out[-1]
        out.append((x[0::2, 0::2] + x[1::2, 0::2] + x[0::2, 1::2] + x[1::2, 1::2]) / 4)
    return out


def sample(chain, u, v, lod):
    """u, v in tiles; lod per pixel (nearest level, bilinear inside it)."""
    res = np.zeros(u.shape + (chain[0].shape[2],), np.float32)
    li = np.clip(np.round(lod).astype(int), 0, len(chain) - 1)
    for l, t in enumerate(chain):
        m = li == l
        if not m.any():
            continue
        h, w = t.shape[:2]
        x = (u[m] % 1) * w - 0.5
        y = ((-v[m]) % 1) * h - 0.5
        x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
        fx, fy = (x - x0)[:, None], (y - y0)[:, None]
        x0 %= w; y0 %= h
        x1, y1 = (x0 + 1) % w, (y0 + 1) % h
        res[m] = (t[y0, x0] * (1 - fx) * (1 - fy) + t[y0, x1] * fx * (1 - fy)
                  + t[y1, x0] * (1 - fx) * fy + t[y1, x1] * fx * fy)
    return res


class Layer:
    def __init__(self, info, ext, size=1024):
        base = OUT / str(size) / info['name']
        a = to_lin(load(f'{base}_a.{ext}')) if ext == 'png' else to_lin(decode(f'{base}_a.{ext}'))
        n = decode(f'{base}_n.{ext}')
        self.info = info
        self.a = mips(a)
        self.n = mips(n)


def decode(path):
    from encode import decode_any
    return decode_any(path)


def surface(layer, u_m, v_m, tint_hex, lod, normal_scale=None):
    """u_m, v_m in metres. Returns lit linear colour."""
    i = layer.info
    u, v = u_m / i['tile'], v_m / i['tile']
    a = sample(layer.a, u, v, lod) * i['gain'] * from_hex(tint_hex)
    t = sample(layer.n, u, v, lod)
    k = i['normal'] if normal_scale is None else normal_scale
    xy = (t[..., :2] * 2 - 1) * k
    z = np.sqrt(np.clip(1 - (xy ** 2).sum(-1), 0.05, 1))
    n = np.dstack([xy, z])
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return shade(a, n, t[..., 2])


def closeup(layer, tint, px=600, metres=1.5):
    i = layer.info
    j, k = np.meshgrid(np.arange(px), np.arange(px))
    u = j / px * metres + 0.13
    v = metres - k / px * metres + 0.07
    lod = np.full(u.shape, max(0, np.log2(layer.a[0].shape[0] / i['tile'] / (px / metres))))
    return surface(layer, u, v, tint, lod)


def angled(layer, tint, w=900, h=600, width=8.0, height=6.0, yaw=38.0):
    """An 8 x 6 m surface turned by yaw, seen by a pinhole camera."""
    i = layer.info
    ya = np.radians(yaw)
    f = w * 1.25
    dist = 9.0
    j, k = np.meshgrid(np.arange(w) - w / 2 + 0.5, h / 2 - np.arange(h) - 0.5)
    dx, dy = j / f, k / f
    # plane through (0,0,dist) spanned by (cos, 0, sin) and (0,1,0)
    ex = np.array([np.cos(ya), 0, np.sin(ya)])
    nrm = np.array([np.sin(ya), 0, -np.cos(ya)])
    denom = dx * nrm[0] + dy * nrm[1] + nrm[2]
    t = dist * nrm[2] / denom
    px, py, pz = dx * t, dy * t, t
    u = px * ex[0] + (pz - dist) * ex[2]
    v = py
    inside = (np.abs(u) < width / 2) & (np.abs(v) < height / 2) & (t > 0)
    texel = t / f / np.clip(np.abs(denom), 0.2, 1) * layer.a[0].shape[0] / i['tile']
    lod = np.clip(np.log2(np.maximum(texel, 1e-3)) * 0.9, 0, 12)
    col = surface(layer, u + width / 2, v + height / 2, tint, lod)
    bg = np.array([0.12, 0.16, 0.24])
    return np.where(inside[..., None], col, bg)


def img(x):
    return Image.fromarray(u8(to_srgb(x.astype(np.float32))))


TINTS = {
    'lime': ['#e8e4da', '#dfc9a0', '#a4503a', '#5f7ba6'], 'boards': ['#6e4c34', '#57704f', '#4c6d8c'],
    'wood': ['#6e4c34', '#4a3224', '#8c3b2c'], 'rubble': ['#b9a284', '#8b8b8a'], 'ashlar': ['#c8a46c'],
    'mud': ['#b08a62'], 'tile': ['#b4583a', '#8f4a36'],
}


def main(names, out, size=1024):
    meta = json.loads(LAYERS_JSON.read_text(encoding='utf-8'))
    by = {l['name']: l for l in meta['layers']}
    for name in names:
        ly = Layer(by[name], meta['ext'], size)
        tints = [by[name]['tint']] + TINTS.get(name, [])
        sheet = Image.new('RGB', (1500, 600 * len(tints)), (20, 20, 22))
        d = ImageDraw.Draw(sheet)
        for r, t in enumerate(tints):
            sheet.paste(img(closeup(ly, t)), (0, 600 * r))
            sheet.paste(img(angled(ly, t)), (600, 600 * r))
            d.text((6, 600 * r + 6), f'{name} {t} 1.5m | 8x6m', fill=(255, 255, 255))
        p = f'{out}/{name}.jpg'
        sheet.save(p, quality=90)
        print(p)


if __name__ == '__main__':
    args = sys.argv[1:]
    out = args.pop(0)
    meta = json.loads(LAYERS_JSON.read_text(encoding='utf-8'))
    main(args or [l['name'] for l in meta['layers'] if l['name'] not in ('leaf',)], out)
