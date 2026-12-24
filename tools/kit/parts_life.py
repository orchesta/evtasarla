"""animals and house furniture. Pivot floor (or wall), animals face +z. Interior parts are in life_int.py."""
import math
import numpy as np
from kitlib import Part, hexc, norm, SHELTERED, M
from life_lib import spline, organic, E, C, chain, eye, ear, blade, hugging, tone, mix, noise3, smooth01, S

# ------------------------------------------------------------------ hen and rooster
def _wing(p, surf, s, z0, L, ylo, yhi, colfn):
    """smooth folded wing under the feather tips"""
    def ray(u, v):
        t = ylo(u), yhi(u)
        return (s * .5, t[0] + (t[1] - t[0]) * v, z0 - u * L), (-s, 0, 0)
    hugging(p, surf, ray, 7, 4, lambda u, v: 0.002 + 0.011 * math.sin(math.pi * (.12 + .76 * u)) * math.sin(math.pi * (.14 + .72 * v)),
            colfn, edge=(0, 0, 0), flags=SHELTERED)

def _oval(u):
    """half height profile of a folded wing: round shoulder, narrowing to the rear"""
    return math.sqrt(max(0.05, 1 - ((u - .44) / .54) ** 2))

def _bird_leg(p, s, hip, foot, col, r=0.009, spur=False):
    knee = (s * foot[0], (hip[1] + 0.0) * 0.55, hip[2] - 0.018)
    p.tube([(s * hip[0], hip[1], hip[2]), knee, (s * foot[0], 0.012, foot[2])], [r * 1.5, r, r * 0.9], col, seg=5, caps=False, **S)
    f = np.array((s * foot[0], 0.010, foot[2]))
    for a, L in ((-32, .052), (2, .062), (36, .05), (180, .028)):
        d = np.array((math.sin(math.radians(a + s * 6)), 0, math.cos(math.radians(a + s * 6))))
        p.tube([f, f + d * L * .55 + (0, -.002, 0), f + d * L + (0, -.008, 0)], [r * .85, r * .6, 0.001], col, seg=4, caps=False, **S)
    if spur: p.tube([(s * foot[0], 0.05, foot[2] - .005), (s * foot[0], 0.06, foot[2] - .033)], [0.006, 0.001], '#c9b489', seg=4, **S)

def _bird_head(p, surf, z, y, comb_h, wattle, beak='#d79a2e', comb='#c22f27'):
    # beak: upper and lower mandible
    p.tube([(0, y - .002, z), (0, y - .008, z + .030), (0, y - .020, z + .046)], [0.016, 0.009, 0.001], beak, seg=5, **S)
    p.tube([(0, y - .014, z - .004), (0, y - .020, z + .030)], [0.009, 0.001], tone(beak, .8), seg=4, **S)
    for s in (-1, 1):
        eye(p, surf, (s * .2, y + .010, z - .018), (-s, 0, 0), 0.0085, '#1c100a', ring='#b8552c')
        p.ellipsoid((s * 0.010, y - .030 - wattle * .4, z - .010), (0.008, wattle, 0.012), comb, seg=6, rings=5, **S)
    # serrated comb
    n = 5; L = 0.075
    out = [(-L * .55, 0)]
    for i in range(n):
        t = (i + .5) / n; hh = comb_h * (0.55 + 0.45 * math.sin(math.pi * (0.2 + 0.7 * t)))
        out.append((-L * .55 + L * t, hh)); out.append((-L * .55 + L * (i + 1) / n, hh * 0.5 if i < n - 1 else 0))
    hit = surf.hit((0, y + .3, z - .03), (0, -1, 0))
    with p.at((0, hit[0][1] - .008, z - .028), ry=-90):
        p.extrude(out, 0.009, comb, bevel=0.0025, **S)

def _feather(p, surf, s, z0, y0, z1, y1, w, col, lift, seg=4):
    """one pointed feather lying on the flank: from (z0, y0) back to (z1, y1), pressed onto the body from the side"""
    def on(z, y, off):
        h = surf.hit((s * .5, y, z), (-s, 0, 0))
        x = abs(h[0][0]) if h else abs(surf.near((s * .1, y, z))[0][0])
        return np.array((s * (x + off), y, z))
    d = norm((0, y1 - y0, z1 - z0)); q = np.array((0, -d[2], d[1]))
    if q[1] < 0: q = -q
    mids, ups, dns = [], [], []
    for i in range(seg + 1):
        t = i / seg; z, y = z0 + (z1 - z0) * t, y0 + (y1 - y0) * t
        half = w / 2 * (1 - t ** 3) * (.55 + .45 * min(1, t * 3))
        off = lift * (.35 + .65 * t)
        mids.append(on(z, y, off + .004)); ups.append(on(z + q[2] * half, y + q[1] * half, off)); dns.append(on(z - q[2] * half, y - q[1] * half, off + .001))
    n = np.array((s * 1.0, .15, 0))
    for edge_, k in ((ups, 1.07), (dns, .90)):
        P = mids + edge_; m = seg + 1; T = []
        for i in range(seg):
            for tri in ((i, i + 1, m + i + 1), (i, m + i + 1, m + i)):
                nn = np.cross(P[tri[1]] - P[tri[0]], P[tri[2]] - P[tri[0]])
                T.append(tri if nn[0] * s > 0 else (tri[0], tri[2], tri[1]))
        p.add(P, [norm(n + (0, .5 if edge_ is ups else -.3, 0))] * len(P), None, T, tone(col, k), **S)

def anm_hen(p):
    r = p.rng
    body, dark, light, gold = '#9d5a2a', '#5a3119', '#bd7c3c', '#c98a3f'
    prims = [E((0, 0.205, -0.015), (0.108, 0.104, 0.142), rx=8), E((0, 0.190, 0.048), (0.100, 0.098, 0.094)),
             E((0, 0.235, -0.115), (0.066, 0.068, 0.082), rx=-30),
             *chain([(0, 0.22, 0.068), (0, 0.288, 0.118), (0, 0.345, 0.136)], [0.072, 0.043, 0.030]),
             E((0, 0.357, 0.150), (0.035, 0.037, 0.043)),
             E((0.048, 0.135, -0.012), (0.036, 0.055, 0.042), rx=12), E((-0.048, 0.135, -0.012), (0.036, 0.055, 0.042), rx=12)]
    def col(q, n):
        c = mix(body, light, smooth01(.05, .13, q[2]) * smooth01(.3, .2, q[1]))
        c = mix(c, gold, smooth01(.24, .30, q[1]) * smooth01(.02, .09, q[2]))          # hackle
        c = mix(c, dark, smooth01(-.09, -.19, q[2]) * smooth01(.19, .25, q[1]))
        return tone(c, 1 + .34 * noise3(q, 38) + .12 * noise3(q, 95))
    surf = organic(p, prims, 0.007, 620, col)
    _bird_head(p, surf, 0.186, 0.362, 0.030, 0.014)
    # wings: a smooth shield, then flight feathers overlapping its rear half
    for side in (-1, 1):
        _wing(p, surf, side, 0.080, 0.20, lambda u: 0.217 + 0.020 * u - 0.046 * _oval(u), lambda u: 0.217 + 0.022 * u + 0.042 * _oval(u),
              lambda u, v: tone(mix('#8c4a22', '#a9602a', v), 1 - .28 * u * u))
        for k in range(5):
            _feather(p, surf, side, -0.005 - k * .010, 0.252 - k * .015, -0.165 + k * .004, 0.262 - k * .017, 0.030, tone('#5a3218', 1 + .10 * (k % 2) - .05 * k), 0.015 + .001 * k)
    # tail: short upright fan of pointed feathers
    for i, (x, h, back) in enumerate(((-.030, .365, -.225), (.030, .365, -.225), (-.016, .405, -.215), (.016, .408, -.213), (0, .420, -.205), (0, .345, -.243))):
        blade(p, [(x * .5, 0.235, -0.145), (x * .9, (0.235 + h) / 2 + .02, -0.185), (x * 1.5, h, back)], [0.062, 0.072, 0.018],
              tone('#4a2a14' if i % 2 else '#33200f', 1 + r.uniform(-.1, .15)), face=(1, 0, 0.25 * x / .03), flags=SHELTERED)
    for s in (-1, 1): _bird_leg(p, s, (0.047, 0.115, -0.008), (0.048, 0, 0.014), '#d9a535')

def anm_rooster(p):
    r = p.rng
    breast, gold, rust, bronze = '#231a17', '#cf7a24', '#8c3116', '#5c2413'
    prims = [E((0, 0.245, -0.005), (0.092, 0.098, 0.140), rx=-22), E((0, 0.243, 0.052), (0.088, 0.100, 0.085)),
             E((0, 0.262, -0.095), (0.062, 0.062, 0.085), rx=-30),
             *chain([(0, 0.27, 0.07), (0, 0.365, 0.122), (0, 0.432, 0.128)], [0.075, 0.042, 0.030]),
             E((0, 0.447, 0.142), (0.034, 0.038, 0.044)),
             E((0.046, 0.175, -0.01), (0.035, 0.062, 0.042), rx=14), E((-0.046, 0.175, -0.01), (0.035, 0.062, 0.042), rx=14)]
    def col(q, n):
        c = mix(breast, bronze, smooth01(.24, .34, q[1]) * smooth01(.06, -.04, q[2]))
        c = mix(c, gold, smooth01(.30, .355, q[1] + .25 * (.09 - q[2])))
        c = mix(c, '#1f3a2c', smooth01(.25, .2, q[1]) * smooth01(.0, .09, q[2]) * .6)
        return tone(c, 1 + .3 * noise3(q, 45))
    surf = organic(p, prims, 0.007, 560, col)
    _bird_head(p, surf, 0.178, 0.452, 0.048, 0.024)
    # hackle and saddle feathers hang over neck and rump
    for i in range(13):
        a = math.radians(-165 + i * 27.5); ss, cc = math.sin(a), math.cos(a)
        if cc > .75: continue
        blade(p, [(ss * .026, 0.428, 0.128 + cc * .028), (ss * .050, 0.372, 0.106 + cc * .050), (ss * .085, 0.300 - .02 * cc, 0.062 + cc * .06)], [0.020, 0.032, 0.004],
              tone('#d98a26', 1 + r.uniform(-.18, .14)), face=(ss, .25, cc), flags=SHELTERED)
    for side in (-1, 1):
        _wing(p, surf, side, 0.092, 0.19, lambda u: 0.258 + 0.006 * u - 0.052 * _oval(u), lambda u: 0.258 + 0.006 * u + 0.048 * _oval(u),
              lambda u, v: '#94360f' if v > .5 else '#1d3c30' if u < .7 else '#7a3012')
        for k in range(4):
            _feather(p, surf, side, -0.010 - k * .008, 0.286 - k * .019, -0.165 + k * .004, 0.265 - k * .024, 0.032, tone('#a9511a', 1 + .12 * (k % 2)), 0.015 + .001 * k)
        for k in range(3):
            blade(p, [(side * (.040 + .006 * k), 0.305 - .012 * k, -0.06 - .02 * k), (side * (.078 - .006 * k), 0.262 - .014 * k, -0.11 - .02 * k), (side * .082, 0.195 - .012 * k, -0.135 - .02 * k)],
                  [0.028, 0.028, 0.003], tone('#c96f1f', 1 + r.uniform(-.15, .1)), face=(side, .3, -.1), flags=SHELTERED)
    # sickle feathers: long arches up, back and down
    base = np.array((0, 0.280, -0.145))
    for i, (x, rise, reach, drop, col_) in enumerate(((-.012, .255, .150, .17, '#10302a'), (.016, .235, .165, .19, '#153a30'),
                                             (-.034, .19, .155, .15, '#1b2a2c'), (.036, .175, .130, .12, '#10302a'),
                                             (0, .265, .100, .07, '#20443a'), (-.022, .14, .135, .14, '#122420'), (.022, .12, .12, .11, '#1b2a2c'))):
        pts = [base + (x * .2, 0, 0.01), base + (x * .7, rise * .72, -reach * .16), base + (x, rise, -reach * .52),
               base + (x * 1.4, rise * .80, -reach * .92), base + (x * 1.7, rise - drop, -reach * 1.08)]
        blade(p, pts, [0.036, 0.070, 0.068, 0.046, 0.004], smooth=3, col= tone(col_, 1 + r.uniform(-.05, .25)), face=(1, 0.1, 0), flags=SHELTERED)
    for s in (-1, 1): _bird_leg(p, s, (0.046, 0.150, -0.006), (0.050, 0, 0.012), '#d6a02c', r=0.010, spur=True)

# ------------------------------------------------------------------ donkey
def anm_donkey(p):
    r = p.rng
    grey, pale, dark = '#80756b', '#d6ccbd', '#453b33'
    prims = [E((0, 0.805, -0.05), (0.205, 0.235, 0.40)), E((0, 0.830, 0.225), (0.175, 0.235, 0.20)),
             E((0, 0.875, -0.34), (0.195, 0.212, 0.215)),
             E((0, 0.99, 0.20), (0.075, 0.075, 0.17)),
             # neck: deep in side view, narrow from the front
             *chain([(0, 0.90, 0.30), (0, 1.07, 0.46), (0, 1.215, 0.555)], [0.170, 0.122, 0.098], sx=0.68),
             E((0, 1.245, 0.605), (0.092, 0.105, 0.105), rx=35),
             E((0.0, 1.165, 0.645), (0.080, 0.100, 0.085), rx=40),
             *chain([(0, 1.215, 0.650), (0, 1.085, 0.755)], [0.086, 0.058], sx=0.95),
             E((0, 1.062, 0.772), (0.066, 0.060, 0.064), rx=40)]
    for s in (-1, 1):
        prims += [E((s * .11, 0.80, 0.26), (0.085, 0.17, 0.11), rx=12),
                  *chain([(s * .118, 0.72, 0.265), (s * .120, 0.55, 0.262), (s * .112, 0.37, 0.278), (s * .112, 0.34, 0.278), (s * .114, 0.12, 0.272), (s * .114, 0.055, 0.300)],
                         [0.078, 0.052, 0.040, 0.043, 0.030, 0.037]),
                  E((s * .125, 0.79, -0.345), (0.105, 0.19, 0.15), rx=-22),
                  *chain([(s * .132, 0.68, -0.315), (s * .128, 0.56, -0.345), (s * .120, 0.415, -0.455), (s * .120, 0.38, -0.452), (s * .120, 0.12, -0.415), (s * .120, 0.055, -0.385)],
                         [0.088, 0.062, 0.046, 0.042, 0.029, 0.036])]
    prims += chain([(0, 0.985, -0.50), (0, 0.86, -0.615), (0, 0.62, -0.645), (0, 0.50, -0.645)], [0.040, 0.028, 0.020, 0.017])
    muzzle_tip = np.array((0, 1.045, 0.805))
    def col(q, n):
        c = hexc(grey)
        belly = smooth01(-.35, -.75, n[1]) * smooth01(.82, .70, q[1]) * smooth01(.3, .45, q[1])
        c = mix(c, pale, belly)
        c = mix(c, pale, smooth01(.34, .22, q[1]) * .0)
        c = mix(c, '#5e544c', smooth01(.42, .12, q[1]))                                    # darker lower legs
        inner = smooth01(.06, .02, abs(q[0])) if False else 0.0
        back = smooth01(.050, .022, abs(q[0])) * smooth01(.45, .75, n[1]) * smooth01(.62, .40, q[2])
        c = mix(c, dark, back * .95)
        cross = smooth01(.050, .025, abs(q[2] - .20)) * smooth01(.80, .92, q[1])            # shoulder cross
        c = mix(c, dark, cross * .8)
        c = mix(c, pale, smooth01(.135, .095, np.linalg.norm(q - muzzle_tip)))
        c = mix(c, '#3a302b', smooth01(.052, .030, np.linalg.norm(q - muzzle_tip)))
        return tone(c, 1 + .11 * noise3(q, 13) + .07 * noise3(q, 45))
    surf = organic(p, prims, 0.011, 1260, col)
    # eyes with a pale ring, nostrils, mouth
    for s in (-1, 1):
        eye(p, surf, (s * .5, 1.232, 0.660), (-s, 0, 0), 0.020, '#140d0a', ring=pale)
        h = surf.hit((s * .030, 1.075, 1.2), (0, -0.05, -1))
        if h: p.ellipsoid(tuple(h[0]), (0.012, 0.018, 0.009), '#1d1512', seg=6, rings=4, rot=(0, s * 20, s * 25), **S)
    p.tube([(s * 0.054, 1.022, 0.755) if False else (-0.047, 1.030, 0.787), (0, 1.014, 0.812), (0.047, 1.030, 0.787)], 0.004, '#4a3c34', seg=4, caps=False, **S)
    # long ears, pale inside with dark tips
    for s in (-1, 1):
        ear(p, (s * 0.052, 1.325, 0.578), (s * 0.150, 1.655, 0.515), 0.105, face=(s * .25, -0.1, 1), outer=grey, inner='#c4a899', tip_col=dark, cup=0.030)
    # upright dark mane along the crest and a forelock
    crest = []
    for i in range(9):
        t = i / 8
        z0 = 0.235 + t * 0.33
        h = surf.hit((0, 1.8, z0 - t * .02), (0, -1, 0))
        crest.append(h[0])
    for i, q in enumerate(crest):
        t = i / 8
        hh = 0.055 + 0.035 * math.sin(math.pi * t) + r.uniform(-.006, .006)
        blade(p, [q + (0, -.02, .0), q + (0, hh * .6, -.008), q + (0, hh, -.02 + r.uniform(-.008, .008))], [0.075, 0.060, 0.008],
              tone('#3b312a', 1 + r.uniform(-.12, .15)), face=(1, 0, 0), flags=SHELTERED)
    blade(p, [(0, 1.340, 0.575), (0, 1.372, 0.612), (0, 1.338, 0.652)], [0.05, 0.040, 0.006], '#3b312a', face=(.5, 1, .2), thick=0.018, flags=SHELTERED)
    # tail tuft
    for i in range(6):
        a = i * math.pi / 3
        x, z = .022 * math.sin(a), .022 * math.cos(a)
        blade(p, [(x * .5, 0.56, -0.645 + z * .5), (x * 1.6, 0.44, -0.648 + z * 1.4), (x, 0.29 + r.uniform(-.03, .04), -0.645 + z * .7)],
              [0.034, 0.048, 0.006], tone('#362c26', 1 + r.uniform(-.12, .15)), face=(math.sin(a), 0, math.cos(a)), flags=SHELTERED)
    # hooves
    for s in (-1, 1):
        for x, z in ((s * .114, 0.308), (s * .120, -0.376)):
            with p.at((x, 0, z), s=(1, 1, 1.12)):
                p.lathe([(0.001, 0), (0.052, 0), (0.049, 0.030), (0.039, 0.070), (0.001, 0.072)], '#2e2723', seg=8, **S)
    # woven saddle blanket (kilim), leather straps and two bags
    def back(z0, z1, a0, a1):
        def ray(u, v):
            a = math.radians(a0 + (a1 - a0) * u)
            d = np.array((math.sin(a), math.cos(a), 0))
            o = np.array((0, 0.80, z0 + (z1 - z0) * v))
            return o + d * 0.8, -d
        return ray
    hugging(p, surf, back(-0.215, 0.165, -100, 100), 14, 5, lambda u, v: 0.017,
            lambda u, v: '#ffffff', edge=(0.014, 0.014, 0.004), layer='kilim', uv=(1.2, 0.38), flags=SHELTERED)
    for z0, c in ((-0.215, '#8e2a22'), (0.135, '#8e2a22'), (-0.175, '#26304e'), (0.098, '#26304e')):
        hugging(p, surf, back(z0, z0 + 0.030, -100, 100), 14, 1, lambda u, v: 0.022, lambda u, v: c, edge=(0.004, 0.004, 0.004), layer='cloth', flags=SHELTERED)
    hugging(p, surf, back(0.060, 0.092, -180, 180), 18, 1, lambda u, v: 0.026, lambda u, v: '#4a2f1c', edge=(0.004, 0.004, 0.004), flags=SHELTERED)
    for s in (-1, 1):
        with p.at((s * 0.232, 0.645, -0.085), rz=s * 5):
            p.box(0, 0, 0, 0.075, 0.215, 0.235, '#96392c', bevel=0.030, layer='cloth', **S)
            p.box(s * 0.004, 0.150, 0, 0.082, 0.072, 0.242, '#3a2e44', bevel=0.022, layer='cloth', **S)
            for k, cc in enumerate(('#d9c08a', '#2f5848', '#d9c08a')):
                p.box(s * 0.040, 0.040 + k * .032, 0, 0.004, 0.018, 0.225, cc, bevel=0.0015, layer='cloth', **S)
            for k in range(5):
                p.tube([(s * .03, 0.012, -.09 + k * .045), (s * .034, -0.040, -.09 + k * .045)], [0.009, 0.003], '#c4552f' if k % 2 else '#d9c08a', seg=4, caps=False, **S)
    # rope halter and lead
    for y, z, rx, ry_ in ((1.092, 0.752, 0.064, 0.070),):
        ring = []
        for i in range(12):
            a = i * math.pi / 6
            axis_n = norm((0, -0.13, 0.11)); u = np.array((1.0, 0, 0)); v = norm(np.cross(axis_n, u))
            o = np.array((0, 1.112, 0.733)); d = u * math.cos(a) + v * math.sin(a)
            h = surf.hit(o + d * 0.4, -d)
            ring.append(h[0] + d * 0.006 if h else o + d * rx)
        p.tube(ring, 0.008, '#b99b62', seg=4, closed=True, **S)
    for s in (-1, 1):
        a = surf.hit((s * .4, 1.115, .735), (-s, 0, 0))[0]
        b = surf.hit((s * .4, 1.215, .595), (-s, 0, 0))[0]
        c = surf.hit((s * .4, 1.315, .555), (-s, 0, 0))
        p.tube([a + (s * .006, 0, 0), b + (s * .008, 0, 0)] + ([c[0] + (s * .006, 0, 0)] if c else []), 0.007, '#b99b62', seg=4, caps=False, **S)
    p.tube(spline([(0.0, 1.045, 0.735), (0.03, 0.87, 0.67), (0.08, 0.80, 0.52), (0.15, 0.85, 0.37), (0.175, 0.95, 0.20)], [0] * 5, 3)[0], 0.008, '#b99b62', seg=4, **S)

# ------------------------------------------------------------------ Van cat, sitting: white, auburn crown and tail, one eye blue, one amber
def anm_cat(p):
    white, auburn, shade = '#e4ded1', '#b4622c', '#c9c0b0'
    prims = [E((0, 0.092, -0.080), (0.074, 0.088, 0.100), rx=-25),
             *chain([(0, 0.095, -0.055), (0, 0.172, 0.012), (0, 0.215, 0.038)], [0.070, 0.056, 0.040]),
             E((0, 0.162, 0.040), (0.052, 0.072, 0.047)),
             E((0, 0.268, 0.062), (0.057, 0.052, 0.052)), E((0, 0.250, 0.103), (0.027, 0.021, 0.022)),
             E((0.028, 0.252, 0.084), (0.030, 0.027, 0.028)), E((-0.028, 0.252, 0.084), (0.030, 0.027, 0.028))]
    for s in (-1, 1):
        prims += [E((s * .056, 0.072, -0.072), (0.042, 0.066, 0.078), rx=30),
                  *chain([(s * .030, 0.160, 0.055), (s * .030, 0.080, 0.078), (s * .031, 0.022, 0.090)], [0.027, 0.0180, 0.0170]),
                  E((s * .032, 0.016, 0.105), (0.021, 0.016, 0.029)),
                  E((s * .068, 0.015, -0.010), (0.022, 0.015, 0.046))]
    prims += [E((0, 0.040, -0.140), (0.050, 0.038, 0.050))]                                 # closes the crease above the tail root
    # fluffy tail lying round the right side to the front paws
    prims += chain([(0, 0.045, -0.165), (0.070, 0.030, -0.178), (0.114, 0.028, -0.105), (0.112, 0.028, -0.010), (0.085, 0.028, 0.070), (0.048, 0.030, 0.108)],
                   [0.022, 0.024, 0.025, 0.024, 0.021, 0.011])
    def col(q, n):
        c = mix(white, shade, smooth01(.0, -.8, n[1]) * .5)
        head = smooth01(.268, .286, q[1] + .10 * (.075 - q[2]) + .004 * noise3(q, 90)) * smooth01(.0045, .013, abs(q[0]))
        c = mix(c, auburn, head)
        tail = max(smooth01(.082, .092, abs(q[0])), smooth01(.150, .166, -q[2])) * smooth01(.075, .062, q[1])
        rings = 1 - .28 * smooth01(.2, .8, math.sin((q[2] + q[0] * .8) * 2 * math.pi / .07))
        c = mix(c, tone(auburn, rings), tail)
        return tone(c, 1 + .05 * noise3(q, 60))
    surf = organic(p, prims, 0.0050, 1550, col, smooth=7)
    for s, iris in ((-1, '#5f9fd6'), (1, '#d39a2a')):
        eye(p, surf, (s * .046, 0.273, 0.4), (-s * .09, 0, -1), 0.0082, iris, ring='#a5654a', slit=True)
        ear(p, (s * 0.034, 0.302, 0.054), (s * 0.060, 0.357, 0.047), 0.048, face=(s * .75, 0, 1), outer=auburn, inner='#d99a92', cup=0.011, point=True)
    h = surf.hit((0, 0.257, 0.4), (0, 0, -1))
    p.ellipsoid(tuple(h[0]), (0.0085, 0.0065, 0.005), '#c97f7a', seg=6, rings=4, **S)
    for s in (-1, 1):
        for k, dy in enumerate((-.005, .005)):
            p.tube([(s * 0.016, 0.249 + dy * .4, 0.118), (s * 0.070, 0.247 + dy * 2.0, 0.104 - k * .004)], [0.0009, 0.0004], '#d8d2c4', seg=3, caps=False, **S)

# ------------------------------------------------------------------ Kangal
def anm_dog(p):
    fawn, chest, black = '#b8925c', '#d8c49c', '#2b221d'
    prims = [E((0, 0.485, 0.125), (0.158, 0.185, 0.205)), E((0, 0.525, -0.245), (0.130, 0.135, 0.150)),
             *chain([(0, 0.500, 0.06), (0, 0.528, -0.19)], [0.142, 0.115], sx=0.98),
             *chain([(0, 0.545, 0.21), (0, 0.645, 0.315), (0, 0.710, 0.370)], [0.145, 0.112, 0.096], sx=0.95),
             E((0, 0.722, 0.398), (0.112, 0.100, 0.102)),
             *chain([(0, 0.695, 0.450), (0, 0.685, 0.525)], [0.064, 0.050], sx=1.0),
             E((0, 0.662, 0.465), (0.056, 0.038, 0.064))]
    for s in (-1, 1):
        prims += [E((s * .100, 0.47, 0.180), (0.070, 0.130, 0.098), rx=15),
                  E((s * .040, 0.712, 0.465), (0.040, 0.034, 0.040)),                              # jowls and cheeks
                  *chain([(s * .102, 0.44, 0.180), (s * .108, 0.31, 0.170), (s * .108, 0.12, 0.188), (s * .108, 0.052, 0.202)], [0.072, 0.052, 0.040, 0.042]),
                  E((s * .110, 0.032, 0.228), (0.052, 0.034, 0.064)),
                  E((s * .098, 0.475, -0.250), (0.074, 0.135, 0.115), rx=-25),
                  *chain([(s * .108, 0.42, -0.222), (s * .114, 0.31, -0.212), (s * .110, 0.170, -0.330), (s * .110, 0.135, -0.330), (s * .110, 0.048, -0.305)],
                         [0.085, 0.058, 0.040, 0.037, 0.038]),
                  E((s * .112, 0.030, -0.280), (0.048, 0.032, 0.062))]
    prims += chain([(0, 0.590, -0.355), (0, 0.660, -0.450), (0, 0.750, -0.465), (0, 0.800, -0.385), (0.030, 0.755, -0.310), (0.060, 0.680, -0.318)], [0.058, 0.066, 0.068, 0.058, 0.048, 0.028])
    def col(q, n):
        c = hexc(fawn)
        c = mix(c, chest, smooth01(-.25, -.7, n[1]) * smooth01(.56, .44, q[1]))
        c = mix(c, chest, smooth01(.62, .50, q[1]) * smooth01(.20, .30, q[2]) * smooth01(.3, .7, n[2]))
        c = mix(c, chest, smooth01(.20, .06, q[1]) * .8)
        c = mix(c, '#8a6a40', smooth01(.35, .8, n[1]) * smooth01(.08, -.1, q[2]) * .45)
        mask = smooth01(.438, .470, q[2] + .10 * (q[1] - .71) + .006 * noise3(q, 50)) * smooth01(.60, .63, q[1])
        c = mix(c, black, mask)
        for s in (-1, 1): c = mix(c, black, smooth01(.040, .022, np.linalg.norm(q - np.array((s * .052, .744, .480)))) * .85)
        return tone(c, 1 + .09 * noise3(q, 20) + .06 * noise3(q, 60))
    surf = organic(p, prims, 0.009, 1650, col)
    for s in (-1, 1):
        eye(p, surf, (s * .050, 0.744, 0.9), (-s * .02, 0, -1), 0.013, '#4a2a10', ring='#17100c')
        ear(p, (s * 0.085, 0.788, 0.375), (s * 0.150, 0.672, 0.405), 0.100, face=(s * 1, .25, .35), outer=black, inner='#3c2e27', cup=0.014)
    h = surf.hit((0, 0.705, 1.0), (0, 0, -1))
    p.ellipsoid(tuple(h[0] + (0, 0, -.006)), (0.033, 0.024, 0.020), '#100c0b', seg=8, rings=6, **S)
    p.tube([(-0.048, 0.660, 0.500), (-0.022, 0.650, 0.562), (0.022, 0.650, 0.562), (0.048, 0.660, 0.500)], 0.0045, '#14100e', seg=4, caps=False, **S)
    # spiked collar against wolves
    ax = norm((0, 0.75, 0.66)); u = np.array((1.0, 0, 0)); v = norm(np.cross(ax, u)); o = np.array((0, 0.628, 0.296))
    ring, spikes = [], []
    for i in range(16):
        a = i * math.pi / 8; d = u * math.cos(a) + v * math.sin(a)
        h = surf.hit(o + d * 0.5, -d)
        q = (h[0] if h else o + d * 0.1) + d * 0.004
        ring.append(q); spikes.append(d)
    p.tube(ring, 0.014, '#5a3a26', seg=5, closed=True, **S)
    for i in range(0, 16, 1):
        p.tube([ring[i] + spikes[i] * .008, ring[i] + spikes[i] * .040], [0.008, 0.001], '#9a9690', seg=4, caps=False, layer='metal', **S)
    for s in (-1, 1):
        for z0 in (0.280, -0.228):
            for k in (-1, 0, 1):
                p.tube([(s * .110 + k * .022, 0.022, z0 + .006), (s * .110 + k * .025, 0.006, z0 + .016)], [0.007, 0.002], '#2e241d', seg=4, caps=False, **S)

# ------------------------------------------------------------------ Akkaraman sheep: cream fleece, dark face and legs, fat tail
def anm_sheep(p):
    r = p.rng
    wool, face = '#d9cbac', '#40302a'
    prims = [E((0, 0.475, -0.045), (0.180, 0.175, 0.330)), E((0, 0.470, 0.190), (0.150, 0.170, 0.170)),
             E((0, 0.480, -0.285), (0.168, 0.160, 0.170)),
             E((0, 0.395, -0.435), (0.130, 0.130, 0.090)),                                       # fat tail
             *chain([(0, 0.52, 0.245), (0, 0.615, 0.355)], [0.120, 0.085])]
    # fleece locks
    def lumps(c, rad, n, sz):
        for i in range(n):
            z = 1 - 2 * (i + .5) / n; a = i * 2.39996; k = math.sqrt(max(0, 1 - z * z))
            d = np.array((k * math.cos(a), k * math.sin(a), z))
            if d[1] < -.75: continue
            prims.append(E(tuple(np.array(c) + d * np.array(rad) * .93), (sz * r.uniform(.8, 1.2),) * 3, seg=8, rings=6))
    lumps((0, 0.475, -0.045), (0.180, 0.175, 0.330), 74, 0.050)
    lumps((0, 0.470, 0.190), (0.150, 0.170, 0.170), 26, 0.046)
    lumps((0, 0.480, -0.285), (0.168, 0.160, 0.170), 26, 0.047)
    lumps((0, 0.395, -0.435), (0.130, 0.130, 0.090), 16, 0.035)
    def col(q, n):
        c = mix(wool, '#b7a380', smooth01(.2, -.7, n[1]) * .8)
        return tone(c, 1 + .13 * noise3(q, 24) + .08 * noise3(q, 60))
    organic(p, prims, 0.010, 1150, col, smooth=2)
    head = [*chain([(0, 0.600, 0.350), (0, 0.665, 0.405)], [0.062, 0.062]),
            E((0, 0.668, 0.420), (0.064, 0.068, 0.075), rx=35),
            *chain([(0, 0.660, 0.440), (0, 0.565, 0.522)], [0.058, 0.037], sx=0.92),
            E((0, 0.560, 0.522), (0.038, 0.036, 0.040))]
    def hcol(q, n):
        c = mix(face, '#6a5348', smooth01(.515, .555, q[2]))
        return tone(c, 1 + .12 * noise3(q, 40))
    surf = organic(p, head, 0.006, 380, hcol)
    for s in (-1, 1):
        eye(p, surf, (s * .5, 0.655, 0.462), (-s, 0, 0), 0.0125, '#120b08', ring='#c9a66a')
        ear(p, (s * 0.050, 0.682, 0.385), (s * 0.172, 0.640, 0.402), 0.068, face=(0, .55, 1), outer=face, inner='#8a6258', cup=0.012)
        h = surf.hit((s * .016, 0.57, 1.0), (0, -.1, -1))
        if h: p.ellipsoid(tuple(h[0]), (0.006, 0.010, 0.005), '#150e0c', seg=5, rings=4, rot=(0, 0, s * 35), **S)
    # wool cap on the forehead
    cap = [E((0, 0.722, 0.390), (0.050, 0.036, 0.050))]
    for i in range(10):
        a = i * 2.39996; k = .2 + .8 * (i / 10)
        cap.append(E((k * .045 * math.cos(a), 0.728 - .012 * k, 0.388 + k * .040 * math.sin(a)), (0.022,) * 3, seg=7, rings=5))
    organic(p, cap, 0.006, 160, col, smooth=1)
    for s in (-1, 1):
        for pts, rad in (([(s * .098, 0.37, 0.205), (s * .100, 0.20, 0.205), (s * .100, 0.175, 0.207), (s * .100, 0.050, 0.215)], [0.043, 0.024, 0.026, 0.019]),
                         ([(s * .100, 0.38, -0.255), (s * .108, 0.235, -0.330), (s * .108, 0.210, -0.328), (s * .106, 0.050, -0.300)], [0.052, 0.027, 0.026, 0.019])):
            p.tube(pts, rad, face, seg=7, caps=False, **S)
            x, _, z = pts[-1]
            with p.at((x, 0, z + .008), s=(1, 1, 1.2)):
                p.lathe([(0.001, 0), (0.029, 0), (0.024, 0.040), (0.018, 0.056), (0.001, 0.058)], '#1f1a18', seg=8, **S)

# ------------------------------------------------------------------ goat kid
def anm_goat_kid(p):
    brown, black, white = '#7a4f30', '#2b221e', '#e3d9c8'
    prims = [E((0, 0.285, 0.050), (0.078, 0.098, 0.105)), E((0, 0.300, -0.115), (0.074, 0.084, 0.090)),
             *chain([(0, 0.285, 0.04), (0, 0.300, -0.10)], [0.074, 0.070]),
             *chain([(0, 0.315, 0.085), (0, 0.395, 0.150), (0, 0.440, 0.165)], [0.058, 0.040, 0.035]),
             E((0, 0.458, 0.178), (0.048, 0.050, 0.055), rx=30),
             *chain([(0, 0.452, 0.195), (0, 0.412, 0.248)], [0.038, 0.023]),
             *chain([(0, 0.345, -0.185), (0, 0.405, -0.222)], [0.026, 0.013])]
    for s in (-1, 1):
        prims += [*chain([(s * .048, 0.28, 0.075), (s * .052, 0.19, 0.078), (s * .052, 0.130, 0.088), (s * .052, 0.035, 0.090)], [0.036, 0.020, 0.021, 0.015]),
                  E((s * .042, 0.28, -0.125), (0.038, 0.068, 0.055), rx=-20),
                  *chain([(s * .050, 0.245, -0.115), (s * .054, 0.150, -0.168), (s * .054, 0.130, -0.168), (s * .052, 0.035, -0.142)], [0.035, 0.021, 0.019, 0.015])]
    def col(q, n):
        c = hexc(brown)
        saddle = smooth01(.0, .35, n[1]) * smooth01(.33, .37, q[1]) * smooth01(.1, .06, q[2])
        c = mix(c, black, saddle)
        c = mix(c, black, smooth01(.19, .10, q[1]))
        c = mix(c, white, smooth01(.022, .010, abs(q[0])) * smooth01(.19, .21, q[2]) * smooth01(.40, .43, q[1]))     # blaze
        c = mix(c, white, smooth01(.045, .03, np.linalg.norm(q - np.array((0, .405, .262)))))
        c = mix(c, white, smooth01(-.3, -.7, n[1]) * smooth01(.20, .24, q[1]))
        c = mix(c, white, smooth01(.37, .39, q[1]) * smooth01(-.19, -.21, q[2]) * smooth01(.2, -.2, n[1]))
        return tone(c, 1 + .13 * noise3(q, 35))
    surf = organic(p, prims, 0.0065, 950, col)
    for s in (-1, 1):
        eye(p, surf, (s * .4, 0.462, 0.202), (-s, 0, 0), 0.0105, '#130c07', ring='#d0a050')
        ear(p, (s * 0.036, 0.482, 0.160), (s * 0.118, 0.405, 0.172), 0.052, face=(s * .5, .3, 1), outer=black, inner='#8a5f50', cup=0.008)
        p.tube([(s * .020, 0.495, 0.168), (s * .026, 0.535, 0.152), (s * .032, 0.548, 0.128)], [0.012, 0.008, 0.002], '#51453a', seg=6, **S)
        h = surf.hit((s * .011, 0.418, 1.0), (0, 0, -1))
        if h: p.ellipsoid(tuple(h[0]), (0.004, 0.006, 0.004), '#1a1210', seg=5, rings=4, **S)
        for x, z in ((s * .052, 0.094), (s * .052, -0.138)):
            with p.at((x, 0, z), s=(1, 1, 1.2)):
                p.lathe([(0.001, 0), (0.022, 0), (0.019, 0.030), (0.014, 0.044), (0.001, 0.046)], '#1d1815', seg=7, **S)

# ------------------------------------------------------------------ native brown cow
def anm_cow(p):
    brown, deep, pale, muzzle = '#6a4330', '#3c251b', '#b9a088', '#c8b7a4'
    prims = [E((0, 0.925, -0.105), (0.300, 0.345, 0.580)), E((0, 0.985, 0.330), (0.250, 0.350, 0.260)),
             E((0, 1.020, -0.565), (0.260, 0.290, 0.255)), E((0, 0.840, -0.110), (0.295, 0.300, 0.420)),
             *chain([(0, 1.22, 0.30), (0, 1.225, -0.20), (0, 1.245, -0.70)], [0.070, 0.050, 0.060]),
             *chain([(0, 1.010, 0.430), (0, 1.120, 0.680), (0, 1.190, 0.780)], [0.225, 0.140, 0.120], sx=0.72),
             *chain([(0, 0.82, 0.46), (0, 0.96, 0.74)], [0.085, 0.050], sx=0.5),                 # dewlap
             E((0, 1.215, 0.845), (0.125, 0.120, 0.125)),
             *chain([(0, 1.185, 0.895), (0, 0.990, 1.025)], [0.110, 0.082], sx=0.92),
             E((0, 0.965, 1.035), (0.095, 0.075, 0.080), rx=40)]
    for s in (-1, 1):
        prims += [E((s * .155, 1.165, -0.545), (0.085, 0.075, 0.100)),                            # hip bones
                  E((s * .160, 0.90, 0.380), (0.110, 0.250, 0.155), rx=10),
                  *chain([(s * .170, 0.80, 0.375), (s * .178, 0.60, 0.372), (s * .170, 0.385, 0.388), (s * .170, 0.345, 0.388), (s * .172, 0.140, 0.382), (s * .174, 0.065, 0.415)],
                         [0.110, 0.078, 0.060, 0.064, 0.047, 0.058]),
                  E((s * .165, 0.91, -0.610), (0.125, 0.265, 0.195), rx=-15),
                  *chain([(s * .180, 0.77, -0.600), (s * .184, 0.64, -0.640), (s * .172, 0.500, -0.755), (s * .172, 0.455, -0.752), (s * .174, 0.140, -0.690), (s * .176, 0.065, -0.655)],
                         [0.135, 0.090, 0.065, 0.058, 0.044, 0.056])]
    prims += chain([(0, 1.200, -0.800), (0, 1.050, -0.905), (0, 0.750, -0.915), (0, 0.500, -0.915)], [0.055, 0.040, 0.027, 0.022])
    tip = np.array((0, 0.940, 1.095))
    def col(q, n):
        c = hexc(brown)
        c = mix(c, deep, smooth01(.60, .15, q[1]))
        c = mix(c, deep, smooth01(.55, .95, q[2]) * smooth01(.95, 1.15, q[1]) * .7)
        c = mix(c, deep, smooth01(.30, .55, q[2]) * smooth01(.9, .7, q[1]) * .5)
        c = mix(c, pale, smooth01(.05, .02, abs(q[0])) * smooth01(.5, .8, n[1]) * smooth01(.55, .4, q[2]) * .5)
        c = mix(c, '#8d6246', smooth01(-.3, -.75, n[1]) * smooth01(.5, .7, q[1]))
        c = mix(c, muzzle, smooth01(.165, .130, np.linalg.norm(q - tip)))
        c = mix(c, '#4a3430', smooth01(.092, .055, np.linalg.norm(q - tip)))
        return tone(c, 1 + .14 * noise3(q, 7) + .07 * noise3(q, 30))
    surf = organic(p, prims, 0.014, 1600, col)
    for s in (-1, 1):
        eye(p, surf, (s * .6, 1.205, 0.900), (-s, 0, 0), 0.028, '#100a08', ring='#8d6b50')
        ear(p, (s * 0.095, 1.270, 0.790), (s * 0.300, 1.225, 0.800), 0.115, face=(0, .35, 1), outer=deep, inner='#b98c7a', cup=0.022)
        # horns: out, up and forward, dark tips
        p.tube([(s * .075, 1.310, 0.815), (s * .160, 1.355, 0.815), (s * .205, 1.425, 0.840)], [0.036, 0.028, 0.019], '#c8b592', seg=7, caps=False, **S)
        p.tube([(s * .205, 1.425, 0.840), (s * .215, 1.470, 0.870), (s * .208, 1.500, 0.900)], [0.019, 0.011, 0.001], '#4a3b30', seg=7, caps=False, **S)
        h = surf.hit((s * .040, 0.985, 1.6), (0, -.1, -1))
        if h: p.ellipsoid(tuple(h[0]), (0.019, 0.024, 0.012), '#160f0d', seg=7, rings=5, rot=(0, s * 20, s * 30), **S)
        # cloven hooves
        for x, z in ((s * .174, 0.425), (s * .176, -0.645)):
            for t in (-1, 1):
                with p.at((x + t * .031, 0, z), ry=t * 6, s=(0.62, 1, 1.25)):
                    p.lathe([(0.001, 0), (0.056, 0), (0.052, 0.035), (0.038, 0.078), (0.001, 0.080)], '#241c18', seg=8, **S)
    p.tube([(-0.066, 0.918, 1.045), (0, 0.894, 1.080), (0.066, 0.918, 1.045)], 0.006, '#3a2620', seg=4, caps=False, **S)
    for i in range(7):
        a = i * 2 * math.pi / 7
        x, z = .030 * math.sin(a), .030 * math.cos(a)
        blade(p, [(x * .4, 0.55, -0.915 + z * .4), (x * 1.6, 0.40, -0.918 + z * 1.6), (x, 0.24, -0.915 + z * .8)], [0.045, 0.062, 0.008],
              tone('#2e1d15', 1 + p.rng.uniform(-.1, .2)), face=(math.sin(a), 0, math.cos(a)), flags=SHELTERED)
    blade(p, [(0, 1.325, 0.86), (0, 1.355, 0.915), (0, 1.300, 0.965)], [0.085, 0.065, 0.008], deep, face=(.4, 1, .3), thick=0.022, flags=SHELTERED)
    # udder
    p.ellipsoid((0, 0.585, -0.370), (0.130, 0.095, 0.160), '#c99a8a', seg=12, rings=7, **S)
    for s in (-1, 1):
        for z in (-0.435, -0.315):
            p.tube([(s * .060, 0.52, z), (s * .066, 0.44, z)], [0.022, 0.014], '#bd877a', seg=6, **S)
    # yellow ear tag, rope collar with bell
    p.box(0.215, 1.200, 0.810, 0.038, 0.048, 0.006, '#e3bc2c', bevel=0.002, **S)
    ax = norm((0, 0.45, 0.89)); u = np.array((1.0, 0, 0)); v = norm(np.cross(ax, u)); o = np.array((0, 1.085, 0.610))
    ring = []
    for i in range(18):
        a = i * math.pi / 9; d = u * math.cos(a) + v * math.sin(a)
        h = surf.hit(o + d * 0.8, -d)
        ring.append((h[0] if h else o + d * .2) + d * .006)
    p.tube(ring, 0.014, '#8a7448', seg=5, closed=True, **S)
    low = min(ring, key=lambda q: q[1])
    with p.at((low[0], low[1] - 0.095, low[2] + .012)):
        p.lathe([(0.042, 0), (0.035, 0.030), (0.026, 0.075), (0.008, 0.092), (0.001, 0.094)], '#a5853f', seg=10, layer='metal', **S)

from life_int import INTERIOR

PARTS = {f.__name__: f for f in (anm_cat, anm_hen, anm_donkey, anm_dog, anm_cow, anm_goat_kid, anm_sheep, anm_rooster)}
PARTS.update(INTERIOR)
