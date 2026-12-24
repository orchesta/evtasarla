"""One square metre of flat-woven kilim, drawn here (the only texture that is not a scan; the weave relief is).
Motifs on a 128 x 128 knot grid: su yolu (running water), elibelinde (hands on hips), koc boynuzu (ram's horn),
bereket (abundance, horns around a diamond). Tiles along U and V."""
import numpy as np
from PIL import Image, ImageDraw
from common import to_lin, to_srgb, blur, resize, ph_info
from process import scan_maps

N = 128
CREAM, MADDER, INDIGO, WALNUT, OCHRE, DARK = range(6)
PALETTE = ['#cdbb93', '#8f3226', '#26365c', '#5a3b26', '#b07c2c', '#2a2320']


def mirror(pts, cx):
    return [(2 * cx - x, y) for x, y in pts]


class Canvas:
    """polygons in knot coordinates, wrapped left-right"""
    def __init__(self):
        self.a = np.full((N, N), CREAM, np.uint8)

    def poly(self, pts, c):
        for dx in (-N, 0, N):
            m = Image.new('L', (N * 8, N * 8), 0)
            ImageDraw.Draw(m).polygon([((x + dx) * 8, y * 8) for x, y in pts], fill=255)
            hit = np.asarray(m.resize((N, N), Image.BOX)) > 127
            self.a[hit] = c

    def band(self, y0, y1, c):
        self.a[y0:y1] = c

    def diamond(self, cx, cy, rx, ry, c):
        self.poly([(cx, cy - ry), (cx + rx, cy), (cx, cy + ry), (cx - rx, cy)], c)


def su_yolu(k, y0, ground, line, teeth):
    k.band(y0, y0 + 10, ground)
    for x in range(0, N, 16):
        k.poly([(x, y0 + 7), (x + 6, y0 + 1), (x + 10, y0 + 1), (x + 16, y0 + 7), (x + 16, y0 + 10), (x + 8, y0 + 3), (x, y0 + 10)], line)
        k.diamond(x + 8, y0 + 8, 2, 2, teeth)


def stripes(k, y0, c1=DARK, c2=CREAM):
    k.band(y0, y0 + 1, c1)
    for x in range(N):
        k.a[y0 + 1, x] = c2 if (x // 2) % 2 else MADDER
    k.band(y0 + 2, y0 + 3, c1)


def elibelinde(k, cx, y0, body, inner):
    """44 knots high: horned head, arms akimbo, a waist and a wide skirt."""
    k.diamond(cx, y0 + 8, 5, 6, body)
    k.diamond(cx, y0 + 8, 2, 2, inner)
    for s in (-1, 1):
        horn = [(cx + s * 3, y0 + 4), (cx + s * 9, y0 + 2), (cx + s * 12, y0 + 5), (cx + s * 12, y0 + 9), (cx + s * 8, y0 + 9),
                (cx + s * 8, y0 + 6), (cx + s * 10, y0 + 6), (cx + s * 9, y0 + 4), (cx + s * 4, y0 + 7)]
        k.poly(horn, body)
        arm = [(cx + s * 2, y0 + 14), (cx + s * 9, y0 + 14), (cx + s * 16, y0 + 21), (cx + s * 16, y0 + 24), (cx + s * 9, y0 + 29),
               (cx + s * 2, y0 + 29), (cx + s * 2, y0 + 25), (cx + s * 8, y0 + 25), (cx + s * 11, y0 + 22), (cx + s * 7, y0 + 18), (cx + s * 2, y0 + 18)]
        k.poly(arm, body)
    k.poly([(cx - 3, y0 + 12), (cx + 3, y0 + 12), (cx + 3, y0 + 29), (cx - 3, y0 + 29)], body)
    k.poly([(cx - 3, y0 + 29), (cx + 3, y0 + 29), (cx + 15, y0 + 41), (cx + 15, y0 + 43), (cx - 15, y0 + 43), (cx - 15, y0 + 41)], body)
    k.diamond(cx, y0 + 37, 4, 4, inner)
    k.diamond(cx, y0 + 37, 1.5, 1.5, body)
    k.diamond(cx, y0 + 21, 2, 3, inner)


def bereket(k, cx, y0):
    k.diamond(cx, y0 + 22, 14, 21, INDIGO)
    k.diamond(cx, y0 + 22, 10, 15, CREAM)
    k.diamond(cx, y0 + 22, 7, 11, MADDER)
    k.diamond(cx, y0 + 22, 4, 6, OCHRE)
    k.diamond(cx, y0 + 22, 2, 3, DARK)
    for s in (-1, 1):
        for t in (-1, 1):
            y = lambda v: y0 + 22 + t * v
            k.poly([(cx + s * 9, y(10)), (cx + s * 15, y(16)), (cx + s * 15, y(20)), (cx + s * 11, y(20)), (cx + s * 11, y(17)),
                    (cx + s * 13, y(17)), (cx + s * 8, y(12))], INDIGO)


def koc(k, cx, y0, c, eye):
    """ram's horns curling up and down from one stem, 34 knots high"""
    k.poly([(cx - 2, y0 + 5), (cx + 2, y0 + 5), (cx + 2, y0 + 29), (cx - 2, y0 + 29)], c)
    for s in (-1, 1):
        for t in (-1, 1):
            y = lambda v: y0 + 17 + t * v
            k.poly([(cx + s * 2, y(8)), (cx + s * 6, y(15)), (cx + s * 12, y(15)), (cx + s * 14, y(11)), (cx + s * 14, y(6)),
                    (cx + s * 7, y(6)), (cx + s * 7, y(9)), (cx + s * 11, y(9)), (cx + s * 11, y(12)), (cx + s * 8, y(12)), (cx + s * 4, y(5))], c)
    k.diamond(cx, y0 + 17, 5, 5, eye)
    k.diamond(cx, y0 + 17, 2, 2, CREAM)


def pattern():
    k = Canvas()
    su_yolu(k, 0, INDIGO, CREAM, OCHRE)
    stripes(k, 10)
    k.band(13, 61, MADDER)
    for cx in (16, 80):
        k.diamond(cx + 0, 37, 24, 30, CREAM)
        elibelinde(k, cx, 15, INDIGO, OCHRE)
        bereket(k, cx + 32, 15)
    k.band(13, 14, DARK)
    k.band(60, 61, DARK)
    stripes(k, 61)
    su_yolu(k, 64, WALNUT, CREAM, MADDER)
    stripes(k, 74)
    k.band(77, 115, INDIGO)
    for i, cx in enumerate((16, 48, 80, 112)):
        koc(k, cx, 79, CREAM if i % 2 == 0 else OCHRE, MADDER)
    for x in range(0, N, 32):
        k.diamond(x, 96, 3, 6, MADDER)
        k.diamond(x, 96, 1, 2, CREAM)
    stripes(k, 115)
    k.band(118, 126, OCHRE)
    for x in range(0, N, 8):
        k.diamond(x + 4, 122, 3, 3, WALNUT)
    k.band(126, 128, DARK)
    return k.a


def build():
    idx = pattern()
    S = 1024
    pal = to_lin(np.array([[int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)] for h in PALETTE], np.float32))
    rng = np.random.default_rng(7)
    yy, xx = np.mgrid[0:S, 0:S]
    # hand weaving: the edges of the shapes wander by a few pixels, periodically
    def wander(amp, sigma):
        n = blur(rng.standard_normal((S, S)).astype(np.float32), sigma)
        return n / n.std() * amp
    sx = ((xx + wander(2.2, 7)) % S).astype(int) * N // S
    sy = ((yy + wander(1.4, 9)) % S).astype(int) * N // S
    col = pal[idx[sy, sx]]
    # weft rows: each is a yarn of slightly other dye (abrash)
    rows = S // 4
    tone = rng.standard_normal(rows)
    slow = np.real(np.fft.ifft(np.fft.fft(rng.standard_normal(rows)) * np.exp(-(np.fft.fftfreq(rows) * rows / 14.0) ** 2)))
    tone = 0.035 * tone + 0.11 * slow / slow.std()
    warp = (yy + wander(0.8, 4))
    row = (warp // 4).astype(int) % rows
    hue = np.roll(tone, 97)[row][..., None] * np.array([0.5, 0.0, -0.5], np.float32)
    col = col * (1 + tone[row][..., None] + hue * 0.6)
    col = col * (1 + 0.10 * np.clip(wander(1, 1.2), -2, 2)[..., None])
    hair = blur(rng.standard_normal((S, S)).astype(np.float32), 0.6)
    col = col * (1 + 0.10 * hair[..., None] / hair.std() * 0.6)
    # relief: ribbed weft, slits where colours meet, and the scanned weave of a coarse cloth
    rib = np.abs(np.sin(np.pi * warp / 4.0))
    twist = 0.5 + 0.5 * np.sin((xx + 3 * row) * 2 * np.pi / 8.0)
    h = rib * 1.0 + twist * 0.25
    edge = ((idx[sy, sx] != idx[sy, np.roll(sx, 3, 1)])).astype(np.float32)
    h = h - blur(edge, 1.0) * 0.8
    h = blur(h.astype(np.float32), 0.7)
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.55
    gy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) * 0.55       # +Y is up
    _, hn, hao, _ = scan_maps({'id': 'hessian_380'})
    hn = np.tile(resize(hn, S // 3), (3, 3, 1))
    hn = resize(hn, S)
    n = np.dstack([-gx + hn[..., 0] * 0.6, -gy + hn[..., 1] * 0.6, np.ones((S, S), np.float32)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    cav = np.clip(0.72 + 0.32 * rib - 0.35 * blur(edge, 1.0), 0, 1)
    col = np.clip(col * (1 + 0.12 * (rib[..., None] - 0.65)), 0, 1).astype(np.float32)
    images = {}
    for size in (2048, 1024, 512):
        a = np.clip(resize(col, size), 0, 1)
        v = resize(n.astype(np.float32), size)
        v /= np.linalg.norm(v, axis=2, keepdims=True)
        c = np.clip(resize(cav.astype(np.float32), size), 0, 1)
        images[size] = (to_srgb(a), np.dstack([v[..., 0] * 0.5 + 0.5, v[..., 1] * 0.5 + 0.5, c]).astype(np.float32))
    src = [{'site': 'own drawing', 'id': 'kilim.py', 'url': '', 'author': 'this project', 'licence': 'own work'},
           {'site': 'Poly Haven', 'id': 'hessian_380', 'url': 'https://polyhaven.com/a/hessian_380', 'author': ', '.join(ph_info('hessian_380')['authors']), 'licence': 'CC0'}]
    return images, 1.0, '#ffffff', src
