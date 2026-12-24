"""Layers that combine or cut scans. Each returns (colour linear, normal vectors, ao, height) at 2048 px, tileable."""
import numpy as np
from common import blur, resize, smooth01, lum
from process import scan_maps, crop_tile

S = 2048


def maps(asset, **kw):
    col, nrm, ao, disp = scan_maps({'id': asset, **kw})
    if col.shape[0] != S:
        col, nrm, ao, disp = (resize(a, S) for a in (col, nrm, ao, disp))
    return col, nrm, ao, disp


def unit(n):
    return n / np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-6)


def band(a, sigma_small, sigma_large):
    return blur(a, sigma_small) - blur(a, sigma_large)


def shift(a, fx, fy):
    """wrap shift, so two uses of a scan do not line up"""
    return np.roll(a, (int(fy * a.shape[0]), int(fx * a.shape[1])), axis=(0, 1))


def rel(col):
    """luminance relative to its own local mean: the pattern of a scan without its colour"""
    l = lum(col)
    return l / np.maximum(blur(l, 90), 1e-4)


def lime():
    """Hand-laid limewash: fine grain of a painted wall, lumps and trowel waves of older plaster, a few hairline cracks."""
    col, nrm, ao, disp = maps('painted_plaster_wall')
    c2, n2, ao2, d2 = maps('medieval_wall_01')
    _, n3, _, d3 = maps('clay_plaster')
    pattern = 1 + 0.55 * (rel(col) - 1) + 0.13 * (rel(shift(c2, .31, .17)) - 1) + 0.10 * (rel(maps('clay_floor_001')[0]) - 1)
    crack = cracks(shift(c2, .5, .4))
    pattern = pattern * (1 - 0.30 * crack)
    colour = np.dstack([pattern] * 3) * col.reshape(-1, 3).mean(0)
    n = nrm.copy()
    n[..., :2] = (nrm[..., :2] * 1.5
                  + blur(shift(n2, .31, .17)[..., :2], 5) * 0.55
                  + band(n3[..., :2], 7, 120) * 1.0)
    height = 0.5 + band(shift(d2, .31, .17), 4, 160) * 0.3 - crack * 0.05
    occl = np.clip(1 - 0.35 * crack, 0, 1) * (0.75 + 0.25 * ao)
    return colour.astype(np.float32), unit(n), occl.astype(np.float32), height.astype(np.float32)


def cracks(strength_from, at=(.13, .71)):
    """thin dark lines of a cracked-earth scan, kept only in a few places"""
    src = maps('mud_cracked_dry_03')[0]
    cl = lum(src)
    line = smooth01(-(cl / np.maximum(blur(cl, 10), 1e-4)), -0.72, -0.45)
    where = smooth01(blur(lum(strength_from), 70) / lum(strength_from).mean(), 1.02, 1.12)
    return blur(np.tile(resize(line, S // 2), (2, 2)) * shift(where, *at), 0.8)


def mud():
    """Mud plaster with chopped straw: trowelled clay, the straw and grit of a trodden floor scan, some cracks."""
    col, nrm, ao, disp = maps('clay_plaster')
    c2, n2, ao2, d2 = maps('dirt_floor')
    c3 = maps('clay_floor_001')[0]
    l2 = lum(c2)
    fleck = l2 / np.maximum(blur(l2, 6), 1e-4)
    straw = smooth01(fleck, 1.12, 1.4)
    crack = cracks(c3)
    pattern = (1 + 0.6 * (rel(col) - 1)) * (1 + 0.55 * (rel(c3) - 1)) * (1 + 0.6 * (fleck - 1)) * (1 - 0.35 * crack)
    colour = np.clip(pattern, 0.25, 2.2)[..., None] * col.reshape(-1, 3).mean(0)
    pale = col.reshape(-1, 3).mean(0) * np.array([1.9, 1.9, 1.5], np.float32)
    colour = colour * (1 - 0.5 * straw[..., None]) + pale * (0.5 * straw[..., None])
    n = nrm.copy()
    n[..., :2] = nrm[..., :2] * 0.9 + n2[..., :2] * 0.55
    height = 0.5 + band(disp, 2, 120) * 0.5 + band(d2, 1, 20) * 0.3 - crack * 0.05
    return colour.astype(np.float32), unit(n), (np.clip(1 - 0.35 * crack, 0, 1) * (0.7 + 0.3 * ao)).astype(np.float32), height.astype(np.float32)


def soil():
    """Trodden earth (dirt_floor) with the small stones of a dry mud scan strewn over parts of it."""
    col, nrm, ao, disp = maps('dirt_floor')
    c2, n2, ao2, d2 = maps('brown_mud_dry')
    rise = d2 - blur(d2, 9)
    stone = smooth01(rise, np.percentile(rise, 86), np.percentile(rise, 95))
    where = smooth01(blur(lum(shift(col, .37, .59)), 80) / lum(col).mean(), 0.97, 1.04)
    stone = blur(stone * (0.25 + 0.75 * where), 1.0)[..., None]
    grey = lum(c2)[..., None] / lum(c2).mean() * lum(col).mean()
    colour = col * (1 - stone) + (grey * np.array([1.15, 1.08, 0.96], np.float32)) * stone
    n = nrm.copy()
    n[..., :2] = nrm[..., :2] * (1 - 0.6 * stone) + n2[..., :2] * stone * 1.1
    ring = np.clip(blur(stone[..., 0], 5) - stone[..., 0], 0, 1)
    return colour.astype(np.float32), unit(n), (ao * (1 - 0.8 * ring)).astype(np.float32), disp + stone[..., 0] * 0.04


def adobe():
    """Sun-dried mud bricks: the soft, uneven coursing of an old block wall, faced with the skin of trodden clay."""
    col, nrm, ao, disp = maps('white_sandstone_bricks')
    c2, n2, ao2, d2 = maps('clay_plaster')
    l = rel(col)
    # the joints of mud mortar must still read across a yard: darker than the bricks, and the bricks differ in tone
    joint = smooth01(blur(disp, 40) - blur(disp, 2), 0.01, np.percentile(blur(disp, 40) - blur(disp, 2), 96))
    pattern = (1 + 0.75 * (l - 1)) * (1 + 0.9 * (rel(c2) - 1)) * (1 - 0.3 * joint)
    colour = np.clip(pattern[..., None], 0.2, 2) * c2.reshape(-1, 3).mean(0)
    trodden = maps('dirt_floor')[0]
    fleck = lum(trodden) / np.maximum(blur(lum(trodden), 6), 1e-4)
    straw = 0.45 * smooth01(fleck, 1.12, 1.4)[..., None]
    colour = colour * (1 - straw) + c2.reshape(-1, 3).mean(0) * np.array([1.9, 1.9, 1.5], np.float32) * straw
    n = nrm.copy()
    n[..., :2] = blur(nrm[..., :2], 2.0) * 0.85 + n2[..., :2] * 0.8
    soft = blur(disp, 3.0)
    return colour.astype(np.float32), unit(n), blur(ao, 2), soft


def tile_clay():
    """Surface of a fired roof tile: red clay, soot, lime bloom and lichen, no tile pattern (the tiles are geometry)."""
    col, nrm, ao, disp = maps('red_plaster_weathered')
    moss = maps('worn_mossy_plasterwall')[0]
    rock, rn, _, rd = maps('rock_boulder_dry')
    mean = col.reshape(-1, 3).mean(0)
    clay = mean * (np.maximum(col, 1e-4) / mean) ** 1.2
    ml = blur(lum(moss), 3)
    soot = smooth01(-ml / np.maximum(blur(ml, 200), 1e-4), -0.80, -0.35)
    big = rel(shift(moss, .4, .2))
    clay = clay * (1 - 0.55 * soot[..., None]) * (1 + 0.30 * (blur(big, 25) - 1))[..., None]
    rl = lum(rock)
    bloom = smooth01(blur(rl, 2) / np.maximum(blur(rl, 160), 1e-4), 1.12, 1.55)
    bloom = bloom * smooth01(blur(lum(shift(rock, .23, .57)), 60) / rl.mean(), 0.97, 1.10)
    lime_col = np.array([0.50, 0.40, 0.30], np.float32)
    clay = clay * (1 - 0.55 * bloom[..., None]) + lime_col * (0.55 * bloom[..., None])
    lich = smooth01(rel(shift(rock, .61, .13)), 1.22, 1.6) * smooth01(blur(lum(shift(moss, .7, .5)), 50) / lum(moss).mean(), 0.99, 1.1)
    ochre = np.array([0.33, 0.24, 0.09], np.float32)
    clay = clay * (1 - 0.6 * lich[..., None]) + ochre * (0.6 * lich[..., None])
    fine = rel(shift(rock, .11, .83))
    clay = clay * (1 + 0.22 * (fine - 1))[..., None]
    n = nrm.copy()
    n[..., :2] = nrm[..., :2] * 1.3 + rn[..., :2] * 0.35
    height = 0.5 + (disp - blur(disp, 30)) + band(rd, 1, 30) * 0.3 + lich * 0.02
    return clay.astype(np.float32), unit(n), ao, height.astype(np.float32)


# clean board interiors of old_planks_02 (rows, fraction of the turned scan)
STRIPS = [(0.145, 0.252), (0.423, 0.532), (0.284, 0.394), (0.705, 0.828), (0.562, 0.678), (0.862, 0.968)]


def timber():
    """One piece of sawn timber without board seams: the insides of several boards, stacked with soft joins."""
    col, nrm, ao, disp = maps('old_planks_02', rot=1)
    f = 40
    pieces = [[], [], [], []]
    for i, (a, b) in enumerate(STRIPS):
        y0, y1 = int(a * S), int(b * S)
        for k, m in enumerate((col, nrm, ao, disp)):
            pieces[k].append(np.roll(m[y0:y1], i * 377, axis=1))
    out = []
    for parts in pieces:
        total = sum(p.shape[0] - f for p in parts)
        acc = np.zeros((total,) + parts[0].shape[1:], np.float32)
        w = np.zeros(total, np.float32)
        y = 0
        for p in parts:
            h = p.shape[0]
            t = np.minimum(1, np.minimum(np.arange(h) + 0.5, h - np.arange(h) - 0.5) / f).astype(np.float32)
            idx = (np.arange(y, y + h)) % total
            acc[idx] += p * t.reshape((-1,) + (1,) * (p.ndim - 1))
            w[idx] += t
            y += h - f
        out.append(acc / w.reshape((-1,) + (1,) * (acc.ndim - 1)))
    H = out[0].shape[0]
    out = [crop_tile(a, (0, 0, H / S, 1)) if False else a for a in out]
    # square up: take a width equal to the stacked height, with a cross-fade so it tiles along the grain
    res = []
    for a in out:
        fx = 96
        c = a[:, :H].copy()
        t = smooth01(np.linspace(0, 1, fx), 0, 1).astype(np.float32).reshape((1, -1) + (1,) * (a.ndim - 2))
        c[:, H - fx:] = c[:, H - fx:] * (1 - t) + a[:, S - fx:] * t if False else c[:, H - fx:] * (1 - t) + np.take(a, range(-fx, 0), axis=1) * t
        res.append(resize(c, S))
    col, nrm, ao, disp = res
    l = lum(col)
    pit = blur(smooth01(-l / np.maximum(blur(l, 12), 1e-4), -0.72, -0.5), 2.0)[..., None]
    col = col * (1 - 0.8 * pit) + blur(col, 9) * (0.8 * pit)
    nrm = nrm * (1 - 0.7 * pit) + np.array([0, 0, 1], np.float32) * (0.7 * pit)
    ao = ao + (1 - ao) * 0.6 * pit[..., 0]
    disp = disp * (1 - pit[..., 0]) + blur(disp, 9) * pit[..., 0]
    return col.astype(np.float32), unit(nrm.astype(np.float32)), ao.astype(np.float32), disp.astype(np.float32)


def straw():
    """reed_roof_04 without the binding stripe at its edge."""
    m = maps('reed_roof_04')
    out = [resize(crop_tile(a, (0.04, 0.17, 0.70, 0.70)), S) for a in m]
    return out[0], unit(out[1]), out[2], out[3]


def cloth():
    """hessian at twice the tile, so that the weave is not finer than the screen"""
    m = maps('hessian_380')
    out = [np.tile(resize(a, S // 2), (2, 2) + (1,) * (a.ndim - 2)) for a in m]
    return out[0], unit(out[1]), out[2], out[3]


def rubble_lime():
    """Rubble bedded in lime: the stones of stone_wall with their joints filled flush with a pale, sandy mortar."""
    col, nrm, ao, disp = (shift(a, .5, .5) for a in maps('stone_wall'))     # not in step with the dry wall
    c2, n2, ao2, d2 = maps('clay_plaster')
    deep = blur(disp, 45) - blur(disp, 3)
    edge = blur(rel(c2), 3) - 1                                              # ragged, hand-spread edges of the mortar
    mortar = smooth01(deep + 0.25 * np.std(deep) * edge / max(float(edge.std()), 1e-4),
                      np.percentile(deep, 50), np.percentile(deep, 72))[..., None]
    mean = col.reshape(-1, 3).mean(0)
    pale = mean * np.array([1.30, 1.31, 1.34], np.float32) * (1 + 1.1 * (rel(c2) - 1))[..., None]
    colour = col * (1 - mortar) + pale * mortar
    n = nrm * (1 - 0.85 * mortar)
    n[..., :2] += n2[..., :2] * 0.8 * mortar
    n[..., 2] += 0.85 * mortar[..., 0]
    occl = ao * (1 - mortar[..., 0]) + 0.93 * mortar[..., 0]
    height = disp * (1 - mortar[..., 0]) + (blur(disp, 45) - 0.3 * np.std(deep) + 0.05 * (d2 - blur(d2, 9))) * mortar[..., 0]
    return colour.astype(np.float32), unit(n).astype(np.float32), occl.astype(np.float32), height.astype(np.float32)
