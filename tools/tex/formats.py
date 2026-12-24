"""Measures AVIF, WebP and JPEG on finished textures: bytes at equal quality, then writes files for formats.mjs.

    python formats.py <folder with *_a.png and *_n.png masters> <output folder>
    node formats.mjs <output folder>        decode time and support in Chromium, Firefox, WebKit
Equal quality: colour by SSIM of the luminance, normals by the mean angle error in degrees."""
import json, sys, tempfile
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import uniform_filter
from encode import encode, decode_any


def ssim(a, b):
    x, y = (v @ np.array([0.299, 0.587, 0.114], np.float32) for v in (a, b))
    f = lambda v: uniform_filter(v, 7)
    mx, my = f(x), f(y)
    vx, vy, cov = f(x * x) - mx * mx, f(y * y) - my * my, f(x * y) - mx * my
    c1, c2 = 0.01 ** 2, 0.03 ** 2
    return float((((2 * mx * my + c1) * (2 * cov + c2)) / ((mx * mx + my * my + c1) * (vx + vy + c2))).mean())


def angle(a, b):
    def vec(t):
        xy = t[..., :2] * 2 - 1
        v = np.dstack([xy, np.sqrt(np.clip(1 - (xy ** 2).sum(-1), 0.05, 1))])
        return v / np.linalg.norm(v, axis=-1, keepdims=True)
    return float(np.degrees(np.arccos(np.clip((vec(a) * vec(b)).sum(-1), -1, 1))).mean())


def main():
    src, out = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    rows = []
    for png in sorted(src.glob('*.png')):
        kind = png.stem[-1]
        arr = np.asarray(Image.open(png).convert('RGB'))
        ref = arr.astype(np.float32) / 255
        chroma = '444' if kind == 'n' else '420'
        score = lambda p: ssim(ref, decode_any(p)) if kind == 'a' else -angle(ref, decode_any(p))
        base = out / f'{png.stem}.avif'
        encode(arr, base, 36 if kind == 'a' else 34, chroma, cpu=3)
        target = score(base)
        row = {'image': png.stem, 'target': round(abs(target), 4), 'avif': base.stat().st_size}
        for ext in ('webp', 'jpg'):
            path = out / f'{png.stem}.{ext}'
            lo, hi, best = 20, 100, None
            while lo <= hi:
                q = (lo + hi) // 2
                encode(arr, path, q, chroma)
                if score(path) >= target:
                    best, hi = q, q - 1
                else:
                    lo = q + 1
            encode(arr, path, best or 100, chroma)
            row[ext] = path.stat().st_size
            row[ext + '_q'] = best or 100
            row[ext + '_reached'] = best is not None
            row[ext + '_score'] = round(abs(score(path)), 4)
        rows.append(row)
        print(row, flush=True)
    (out / 'sizes.json').write_text(json.dumps(rows, indent=1), encoding='utf-8')


if __name__ == '__main__':
    main()
