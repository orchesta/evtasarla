"""Verifies the delivered textures against layers.json and model.ts. Exit code 1 on any failure.  python check.py"""
import json, re, sys
import numpy as np
from scipy.ndimage import uniform_filter1d
from common import SRC, OUT, LAYERS_JSON, to_lin
from encode import decode_any

# a village house with a tiled roof, a yard and a tree
TYPICAL = ['lime', 'rubble', 'wood', 'boards', 'tile', 'ashlar', 'cobble', 'soil', 'grass', 'bark', 'leaf', 'rock', 'metal', 'flagstone']
BUDGET = {'512': 900 * 1024, '1024': 3 * 1024 * 1024}
fails = []


def check(ok, msg):
    if not ok:
        fails.append(msg)


def seam(img):
    """A coherent step across the wrap edge, compared with such steps inside the tile. Averaging 32 px along the
    edge first: the noise of a lossy codec is not a seam, an offset is."""
    worst = 0.0
    for axis in (0, 1):
        a = np.moveaxis(img, axis, 0)
        d = np.roll(a, -1, 0) - a
        s = np.abs(uniform_filter1d(d, 32, axis=1, mode='wrap')).mean(axis=(1, 2))
        worst = max(worst, float(s[-1] / max(np.percentile(s[:-1], 98), 1 / 255)))
    return worst


def main():
    meta = json.loads(LAYERS_JSON.read_text(encoding='utf-8'))
    model = (SRC / 'app' / 'core' / 'model.ts').read_text(encoding='utf-8')
    block = re.search(r'export const LAYER = \{(.*?)\} as const', model, re.S).group(1)
    ids = {k: int(v) for k, v in re.findall(r'(\w+): (\d+)', block) if k != 'flat'}
    check({l['name']: l['id'] for l in meta['layers']} == ids, 'layers.json names/ids differ from model.ts LAYER')
    check([l['id'] for l in meta['layers']] == sorted(l['id'] for l in meta['layers']), 'layers not ordered by id')
    check(meta.get('fallback') == 'webp', 'fallback missing')
    check(meta['version'] == 1 and meta['sizes'] == [512, 1024] and meta['fine'] == 2048 and meta['ext'] in ('avif', 'webp', 'jpg'), 'header')
    print(f'{"layer":14} {"KB 512":>11} {"KB 1024":>11} {"gain":>5} {"mean err":>8} {"clip %":>7} {"seam a":>6} {"seam n":>6} {"tilt":>5}')
    for l in meta['layers']:
        name, ext = l['name'], meta['ext']
        for k in ('tile', 'tint', 'gain', 'gloss', 'normal', 'snow', 'src', 'bytes'):
            check(k in l, f'{name}: {k} missing')
        check(re.fullmatch('#[0-9a-f]{6}', l['tint']) is not None, f'{name}: tint')
        check(all(s.get('licence') in ('CC0', 'own work') for s in l['src']) and l['src'], f'{name}: licence')
        if name not in ('leaf', 'kilim', 'tile', 'grass', 'straw', 'shingle', 'cloth', 'rock', 'metal', 'bark', 'cobble',
                        'flagstone', 'basalt_paving', 'soil'):
            check(1024 / l['tile'] >= 400, f'{name}: {1024 / l["tile"]:.0f} px/m at 1024')
        err = clip = sa = sn = tilt = 0.0
        for size in meta['sizes']:
            for i, kind in enumerate('an'):
                path = OUT / str(size) / f'{name}_{kind}.{ext}'
                if not path.exists():
                    check(False, f'{path} missing')
                    continue
                check(path.stat().st_size == l['bytes'][str(size)][i], f'{name} {size} {kind}: byte count differs from layers.json')
                img = decode_any(path)
                check(img.shape == (size, size, 3), f'{name} {size} {kind}: shape {img.shape}')
                if name != 'leaf':
                    s = seam(img)
                    sa, sn = (max(sa, s), sn) if kind == 'a' else (sa, max(sn, s))
                if kind == 'a' and name not in ('leaf', 'kilim'):
                    lin = to_lin(img)
                    err = max(err, float(np.abs(lin.reshape(-1, 3).mean(0) * l['gain'] - 1).max()))
                    clip = max(clip, float((img.max(axis=2) >= 254.5 / 255).mean() * 100))
                if kind == 'n' and name != 'leaf':
                    xy = img[..., :2] * 2 - 1
                    tilt = max(tilt, float(np.abs(xy.reshape(-1, 2).mean(0)).max()))
        path = OUT / str(meta['fine']) / f'{name}_a.{ext}'      # colour only
        img = decode_any(path)
        check(img.shape == (meta['fine'],) * 2 + (3,), f'{name} fine: shape {img.shape}')
        check([path.stat().st_size] == l['bytes'][str(meta['fine'])], f'{name} fine: byte count differs from layers.json')
        if name not in ('leaf', 'kilim'):
            sa = max(sa, seam(img))
            err = max(err, float(np.abs(to_lin(img).reshape(-1, 3).mean(0) * l['gain'] - 1).max()))
        if name in ('leaf', 'kilim'):
            check(l['gain'] == 1 and l['tint'] == '#ffffff', f'{name}: must keep its own colours')
        check(err < 0.02, f'{name}: mean is off 1/gain by {err:.1%}')
        check(clip < 0.3, f'{name}: {clip:.2f} % of texels clip')
        check(sa < 2.0 and sn < 2.0, f'{name}: visible seam ({sa:.2f}, {sn:.2f})')
        check(tilt < 0.04, f'{name}: normals lean {tilt:.3f}')
        kb = lambda s: '/'.join(str(round(v / 1024)) for v in l['bytes'][s])
        print(f'{name:14} {kb("512"):>11} {kb("1024"):>11} {l["gain"]:5.2f} {err:8.2%} {clip:7.3f} {sa:6.2f} {sn:6.2f} {tilt:5.3f}')
    fb = 0
    for l in meta['layers']:
        for i, kind in enumerate('an'):
            path = OUT / '512' / f'{l["name"]}_{kind}.webp'
            if not path.exists():
                check(False, f'{path} missing')
                continue
            fb += path.stat().st_size
            img = decode_any(path)
            check(img.shape == (512, 512, 3), f'{l["name"]} webp {kind}: shape {img.shape}')
            if kind == 'a' and l['name'] not in ('leaf', 'kilim'):
                off = float(np.abs(to_lin(img).reshape(-1, 3).mean(0) * l['gain'] - 1).max())
                check(off < 0.02, f'{l["name"]} webp: mean is off 1/gain by {off:.1%}')
    mask = decode_any(OUT / '512' / f'leaf_n.{meta["ext"]}')[..., 2] > 0.5
    differ = float((mask != (decode_any(OUT / '512' / 'leaf_n.webp')[..., 2] > 0.5)).mean() * 100)
    check(differ < 1.5, f'leaf webp: cut-out differs on {differ:.1f} % of texels')
    print(f'webp fallback: {fb / 1024:.0f} KB in all, leaf cut-out differs on {differ:.2f} % of texels')
    by = {l['name']: l for l in meta['layers']}
    for s, limit in BUDGET.items():
        total = sum(sum(by[n]['bytes'][s]) for n in TYPICAL if n in by)
        worst = sum(sorted((sum(l['bytes'][s]) for l in meta['layers']), reverse=True)[:14])
        print(f'{s}: typical house {total / 1024:.0f} KB (limit {limit / 1024:.0f}), 14 largest {worst / 1024:.0f} KB, '
              f'all layers {sum(sum(l["bytes"][s]) for l in meta["layers"]) / 1024:.0f} KB')
        check(total <= limit, f'{s}: typical house over budget')
    # leaf atlas: every cell filled, nothing crossing into the neighbour
    for size in meta['sizes']:
        a = decode_any(OUT / str(size) / f'leaf_n.{meta["ext"]}')[..., 2] > 0.5
        c = size // 4
        shares = [a[(3 - i // 4) * c:(4 - i // 4) * c, i % 4 * c:(i % 4 + 1) * c].mean() for i in range(16)]
        check(min(shares) > 0.24, f'leaf {size}: a cell covers only {min(shares):.0%}')
        lines = [k * c + d for k in range(4) for d in (0, c - 1)]
        check(not a[lines].any() and not a[:, lines].any(), f'leaf {size}: a cell touches its border')
        print(f'leaf {size}: opaque share per cell ' + ' '.join(f'{v:.0%}' for v in shares))
    for f in fails:
        print('FAIL', f)
    print('OK' if not fails else f'{len(fails)} failures')
    sys.exit(1 if fails else 0)


if __name__ == '__main__':
    main()
