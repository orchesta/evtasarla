"""Builds the texture library: public/tex/{512,1024}/<name>_{a,n}.avif, 2048/<name>_a.avif, the .webp fallback
of the 512 set, and app/data/layers.json.

Needs Python 3.12 with numpy and Pillow, and ffmpeg with libaom on PATH (or set FFMPEG).
Downloads (CC0, Poly Haven and ambientCG) are cached in TEX_CACHE, default <temp>/tex-cache, never in the project.

    python build.py                 everything
    python build.py lime rubble     only these layers (layers.json is rewritten from all built layers)
    python build.py --fine rubble   only the 2048 colour of these layers (--json: only the table)
    python check.py                 verifies the files against layers.json
    python preview.py <outdir> [name...]   lit sheets for checking by eye

Table of layers: layers.py. Scan combinations: compose.py. Leaf atlas: leaf.py. Kilim: kilim.py.
_a = colour (sRGB). The renderer uploads pictures upside down (v = 0 is the bottom row), so never flip them here. _n = normal X, Y (OpenGL, +Y up) in R, G and cavity in B (leaf: opacity).
"""
import json, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image
from common import CACHE, OUT, LAYERS_JSON, u8, to_srgb, to_lin, hexcol, ph_info, save
from layers import LAYERS, BY_NAME
from encode import encode, decode_any
import compose
from process import prepare, scan_maps, FINE, SIZES

EXT = 'avif'
# Size caps in KB per image (colour, normal). The quality (AVIF crf) is the best one that fits:
# 14 layers of a typical house stay under 900 KB at 512 and under 3 MB at 1024.
CAP = {512: (24, 36), 1024: (72, 132), FINE: (300, 0)}
CRF_RANGE = (20, 52)
MASTER = CACHE / 'out'


def sources(spec):
    out = []
    for asset in spec.get('uses') or ([spec['scan']] if 'scan' in spec else []):
        if spec.get('site') == 'ac':
            out.append({'site': 'ambientCG', 'id': asset, 'url': f'https://ambientcg.com/a/{asset}', 'author': 'ambientCG (Lennart Demes)', 'licence': 'CC0'})
        else:
            info = ph_info(asset)
            out.append({'site': 'Poly Haven', 'id': asset, 'url': f'https://polyhaven.com/a/{asset}',
                        'author': ', '.join(info.get('authors', {})), 'licence': 'CC0'})
    return out


def render_master(spec, sizes=(FINE, *SIZES)):
    """Writes the lossless masters and returns the layers.json entry without sizes."""
    name = spec['name']
    if spec.get('make') == 'leaf':
        import leaf
        images, gain, tint, src = leaf.build()
    elif spec.get('make') == 'kilim':
        import kilim
        images, gain, tint, src = kilim.build()
    else:
        args = dict(spec)
        args['id'] = spec.get('scan')
        maps = getattr(compose, spec['make'])() if 'make' in spec else scan_maps(args)
        images, gain, mean = prepare(args, maps)
        images = {s: (to_srgb(a), n) for s, (a, n) in images.items()}
        tint, src = hexcol(mean), sources(spec)
    for size, (a, n) in images.items():
        if size not in sizes:
            continue
        save(a, MASTER / str(size) / f'{name}_a.png')
        if size != FINE:
            save(n, MASTER / str(size) / f'{name}_n.png')
    meta = {'id': spec['id'], 'name': name, 'tile': spec['tile'], 'tint': tint, 'gain': round(float(gain), 3),
            'gloss': spec['gloss'], 'normal': spec['normal'], 'snow': spec['snow'], 'src': src}
    (MASTER / 'meta').mkdir(parents=True, exist_ok=True)
    (MASTER / 'meta' / f'{name}.json').write_text(json.dumps(meta), encoding='utf-8')
    return meta


def fit(arr, path, cap, chroma):
    """Lowest crf whose file fits the cap; returns that crf."""
    lo, hi = CRF_RANGE
    best = None
    while lo <= hi:
        mid = (lo + hi) // 2
        if encode(arr, path, mid, chroma, cpu=6) <= cap * 1024:
            best, hi = mid, mid - 1
        else:
            lo = mid + 1
    crf = best if best is not None else CRF_RANGE[1]
    encode(arr, path, crf, chroma, cpu=3)
    return crf


def encode_layer(spec, sizes=(FINE, *SIZES)):
    name = spec['name']
    jobs = []
    for size in sizes:
        cap_a, cap_n = spec.get('cap', {}).get(size, CAP[size])
        for kind, cap, chroma in (('a', cap_a, '420'), ('n', cap_n, '444'))[:1 if size == FINE else 2]:
            arr = np.asarray(Image.open(MASTER / str(size) / f'{name}_{kind}.png'))
            jobs.append((arr, OUT / str(size) / f'{name}_{kind}.{EXT}', cap, chroma))
    with ThreadPoolExecutor(2) as ex:
        crfs = list(ex.map(lambda j: fit(*j), jobs))
    if name not in ('leaf', 'kilim'):
        fix_mean(spec, jobs, crfs)
    if 512 in sizes:
        fallback(spec, [j[1] for j in jobs if j[1].parent.name == '512'])
    return [f'{j[1].parent.name}/{j[1].stem[-1]}:{c}' for j, c in zip(jobs, crfs)]


def fix_mean(spec, jobs, crfs):
    """The codec shifts dark, saturated textures a little: nudge the input until the decoded mean is 1/gain."""
    meta = json.loads((MASTER / 'meta' / f'{spec["name"]}.json').read_text(encoding='utf-8'))
    want = 1 / meta['gain']
    for (arr, path, cap, chroma), crf in zip(jobs, crfs):
        if not path.stem.endswith('_a'):
            continue
        src = arr.astype(np.float32) / 255
        for _ in range(3):
            got = to_lin(decode_any(path)).reshape(-1, 3).mean(0)
            if np.max(np.abs(got / want - 1)) < 0.006:
                break
            src = to_srgb(np.clip(to_lin(src) * (want / got), 0, 1))
            encode(u8(src), path, crf, chroma, cpu=3)


def fallback(spec, avifs):
    """WebP copies of the 512 set for browsers without AVIF, about as large as the AVIF files."""
    for avif in avifs:
        arr = np.asarray(Image.open(MASTER / '512' / f'{avif.stem}.png'))
        path = avif.with_suffix('.webp')
        lo, hi, q = 45, 92, 45
        while lo <= hi:
            mid = (lo + hi) // 2
            if encode(arr, path, mid, '420') <= max(avif.stat().st_size * 1.1, 4096):
                q, lo = mid, mid + 1
            else:
                hi = mid - 1
        if spec['name'] == 'leaf' and avif.stem.endswith('_n'):
            cutout_webp(arr, path)
            continue
        encode(arr, path, q, '420')
        if avif.stem.endswith('_a') and spec['name'] not in ('leaf', 'kilim'):
            fix_mean(spec, [[arr, path, 0, '420']], [q])


def cutout_webp(arr, path):
    """B of the leaf atlas is the cut-out mask, which lossy WebP (always 4:2:0) smears: lossless, 16 levels."""
    a = arr // 16 * 16 + 8
    a[..., 2] = np.where(arr[..., 2] > 127, np.maximum(a[..., 2], 144), a[..., 2])
    tmp = path.with_name(path.name + '.part')
    Image.fromarray(a.astype(np.uint8)).save(tmp, 'WEBP', lossless=True, quality=100, method=6)
    tmp.replace(path)


def write_json():
    layers = []
    for spec in LAYERS:
        p = MASTER / 'meta' / f'{spec["name"]}.json'
        files = {s: [OUT / str(s) / f'{spec["name"]}_{k}.{EXT}' for k in 'an'] for s in SIZES}
        files[FINE] = [OUT / str(FINE) / f'{spec["name"]}_a.{EXT}']
        if not p.exists() or not all(f.exists() for fs in files.values() for f in fs):
            continue
        meta = json.loads(p.read_text(encoding='utf-8'))
        meta.update(normal=spec['normal'], gloss=spec['gloss'], snow=spec['snow'])
        meta['bytes'] = {str(s): [f.stat().st_size for f in files[s]] for s in sorted(files)}
        layers.append(meta)
    LAYERS_JSON.parent.mkdir(parents=True, exist_ok=True)
    head = f'{{"version":1,"sizes":[512,1024],"fine":{FINE},"ext":"{EXT}","fallback":"webp","layers":[\n'
    body = ',\n'.join(json.dumps(l, ensure_ascii=False, separators=(',', ':')) for l in layers)
    tmp = LAYERS_JSON.with_name('layers.json.part')
    tmp.write_text(head + body + '\n]}\n', encoding='utf-8')
    tmp.replace(LAYERS_JSON)
    return layers


def main(argv):
    encode_only = '--encode' in argv
    sizes = (FINE,) if '--fine' in argv else (FINE, *SIZES)
    if '--json' in argv:
        return write_json()
    names = [a for a in argv if not a.startswith('-')] or [l['name'] for l in LAYERS]
    for name in names:
        spec = BY_NAME[name]
        try:
            if not encode_only:
                render_master(spec, sizes)
            print(name, 'ok', encode_layer(spec, sizes), flush=True)
        except Exception as e:
            import traceback
            traceback.print_exc()
            print(name, 'FAILED', e, flush=True)
    layers = write_json()
    for s in ('512', '1024', str(FINE)):
        print(s, 'total KB', round(sum(sum(l['bytes'][s]) for l in layers) / 1024))


if __name__ == '__main__':
    main(sys.argv[1:])
