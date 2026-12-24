"""Build kit parts into raw files (tools/kit/raw/<id>.evr). Then: node tools/kit/pack.ts
blender --background --factory-startup --python build.py -- [module or part id ...]     (nothing = everything)
One module per owner: parts_<module>.py exports PARTS = {part_id: function(Part)}."""
import sys, os, time, json, importlib, glob
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
sys.dont_write_bytecode = True
import kitlib
RAW = os.path.join(HERE, 'raw'); os.makedirs(RAW, exist_ok=True)
SPEC = {p['id']: p for p in json.load(open(os.path.join(HERE, 'parts.json'), encoding='utf-8'))['parts']}
MODS = sorted(os.path.basename(f)[6:-3] for f in glob.glob(os.path.join(HERE, 'parts_*.py')))
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
want = [a for a in argv if a not in MODS]
seen = set()
for name in MODS:
    if argv and name not in argv and not want: continue
    mod = importlib.import_module('parts_' + name)
    for pid, fn in mod.PARTS.items():
        if argv and name not in argv and pid not in want: continue
        assert pid in SPEC, pid + ' is not in parts.json (add it to gen_parts.py first)'
        assert pid not in seen, pid + ' is built twice'
        seen.add(pid)
        spec = SPEC[pid]; piv = spec['pivot']
        t = time.perf_counter(); p = kitlib.Part(pid); fn(p); t1 = time.perf_counter()
        # what surrounds the part in the app: ground under 'floor', wall face behind 'wall', reveal back behind 'hole'
        planes = {'floor': [('y', 0)], 'wall': [('z', 0)], 'hole': [('z', -0.14)], 'hang': []}[piv]
        ao = kitlib.bake_ao(p, samples=48, planes=planes, dist=0.8 if piv == 'floor' else 0.45)
        t2 = time.perf_counter(); s = p.stats()
        kitlib.write_raw(os.path.join(RAW, pid + '.evr'), p, ao)
        size = [round(b - a, 2) for a, b in zip(s['min'], s['max'])]
        over = '  OVER BUDGET ' + str(spec['tris']) if s['tris'] > spec['tris'] * 1.05 else ''
        print(f'PART {pid:28s} v={s["verts"]:6d} t={s["tris"]:6d} size={size} wanted={spec["size"]} build {t1-t:5.2f}s ao {t2-t1:5.2f}s{over}')
missing = [w for w in want if w not in seen]
if missing: print('NOT FOUND', missing); sys.exit(1)
