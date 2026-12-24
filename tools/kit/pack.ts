// tools/kit/raw/*.evr -> public/kit/<part id>.bin + app/data/kit.json (all parts of parts.json, modelled or not)
// A part without a raw file keeps the .bin it has: raw files are not in the repository, so a fresh copy has only the parts
// that were just built.
// node tools/kit/pack.ts
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { decodePart, EVK_MAGIC, encodePart, type PartSource } from '../../app/render/kitfile.ts';

const here = new URL('./', import.meta.url);
const raw = new URL('raw/', here),
  out = new URL('../../public/kit/', here),
  data = new URL('../../app/data/kit.json', here);
interface Spec {
  id: string;
  name_tr: string;
  name_en: string;
  category: string;
  size: number[];
  pivot: string;
  stretch: unknown;
  tint_default: string | null;
  tris: number;
  stage: number;
  place?: string;
  porch?: boolean;
  flat?: boolean;
  trunk?: number;
}
const specs = JSON.parse(readFileSync(new URL('parts.json', here), 'utf8')).parts as Spec[];

function readRaw(url: URL): PartSource {
  const b = readFileSync(url),
    buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  const view = new DataView(buf);
  if (b.toString('latin1', 0, 4) !== 'EVKR') throw new Error(`${url}: not a raw part`);
  const hl = view.getUint32(4, true),
    h = JSON.parse(b.toString('utf8', 8, 8 + hl)) as { id: string; v: number; i: number };
  let o = 8 + hl;
  const f = (n: number) => {
    const a = new Float32Array(buf, o, n);
    o += n * 4;
    return a;
  };
  const u = (n: number) => {
    const a = new Uint8Array(buf, o, n);
    o += n;
    return a;
  };
  const position = f(h.v * 3),
    normal = f(h.v * 3),
    uv = f(h.v * 2),
    color = u(h.v * 4),
    dat = u(h.v * 4),
    index = new Uint32Array(buf, o, h.i);
  return weld({ id: h.id, position, normal, uv, color, data: dat, index });
}

/** merge identical vertices and order them by first use: smaller files, better vertex cache */
function weld(p: PartSource): PartSource {
  const v = p.position.length / 3,
    seen = new Map<string, number>(),
    name = new Int32Array(v).fill(-1);
  const key = (i: number) => {
    const q = (a: ArrayLike<number>, n: number, s: number) => {
      let k = '';
      for (let c = 0; c < n; c++) k += Math.round(a[i * n + c] * s) + ',';
      return k;
    };
    return q(p.position, 3, 4096) + q(p.normal, 3, 100) + q(p.uv, 2, 512) + q(p.color, 4, 1 / 3) + q(p.data, 4, 1);
  };
  let names = 0;
  const same = (i: number) => {
    if (name[i] < 0) {
      const s = key(i);
      let n = seen.get(s);
      if (n === undefined) seen.set(s, (n = names++));
      name[i] = n;
    }
    return name[i];
  };
  const place = new Map<number, number>(),
    order: number[] = [],
    index: number[] = [];
  for (let t = 0; t < p.index.length; t += 3) {
    const tri = [p.index[t], p.index[t + 1], p.index[t + 2]],
      n = tri.map(same);
    if (n[0] === n[1] || n[1] === n[2] || n[0] === n[2]) continue;
    n.forEach((k, c) => {
      let w = place.get(k);
      if (w === undefined) {
        place.set(k, (w = order.length));
        order.push(tri[c]);
      }
      index.push(w);
    });
  }
  const pick = (a: ArrayLike<number>, n: number) => {
    const r: number[] = new Array(order.length * n);
    order.forEach((i, k) => {
      for (let c = 0; c < n; c++) r[k * n + c] = a[i * n + c];
    });
    return r;
  };
  return {
    id: p.id,
    position: pick(p.position, 3),
    normal: pick(p.normal, 3),
    uv: pick(p.uv, 2),
    color: pick(p.color, 4),
    data: pick(p.data, 4),
    index,
  };
}

/** whole files only: others may be reading or packing right now */
function save(url: URL, body: string | Uint8Array) {
  if (existsSync(url) && Buffer.from(body as Uint8Array).equals(readFileSync(url))) return;
  const tmp = new URL(`${url.href}.${process.pid}`);
  writeFileSync(tmp, body);
  for (let i = 0; ; i++)
    try {
      renameSync(tmp, url);
      return;
    } catch (e) {
      if (i > 40) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
}
mkdirSync(out, { recursive: true });
const manifest: Record<string, unknown> = {},
  r3 = (a: number[]) => a.map(n => +n.toFixed(3));
let files = 0,
  tris = 0,
  bytes = 0;
const big: string[] = [];
for (const s of specs) {
  const src = new URL(`${s.id}.evr`, raw);
  const base = {
    tr: s.name_tr,
    en: s.name_en,
    category: s.category,
    size: s.size,
    pivot: s.pivot,
    stretch: s.stretch,
    tint: s.tint_default ?? '#ffffff',
    stage: s.stage,
    place: s.place,
    porch: s.porch,
    flat: s.flat,
    trunk: s.trunk,
  };
  const packed = new URL(`${s.id}.bin`, out),
    fresh = existsSync(src);
  if (!fresh && !existsSync(packed)) {
    manifest[s.id] = { ...base, model: false };
    continue;
  }
  const plain = fresh ? encodePart(readRaw(src)) : inflateRawSync(readFileSync(packed).subarray(EVK_MAGIC.length)),
    file = fresh ? Buffer.concat([EVK_MAGIC, deflateRawSync(plain, { level: 9 })]) : readFileSync(packed),
    g = decodePart(plain);
  if (fresh) save(packed, file);
  manifest[s.id] = { ...base, min: r3(g.min), max: r3(g.max), tris: g.index.length / 3, bytes: file.length };
  files++;
  tris += g.index.length / 3;
  bytes += file.length;
  if (file.length > 20000) big.push(`${s.id} ${(file.length / 1024).toFixed(1)} KB`);
}
for (const f of readdirSync(out))
  if (/\.bin$/.test(f) && !(manifest[f.slice(0, -4)] as { bytes?: number } | undefined)?.bytes)
    rmSync(new URL(f, out), { force: true });
// one line per part keeps the file readable and small
save(
  data,
  `{"parts":{\n${Object.entries(manifest)
    .map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`)
    .join(',\n')}\n}}\n`,
);
for (const f of existsSync(raw) ? readdirSync(raw) : [])
  if (f.endsWith('.evr') && !manifest[f.slice(0, -4)]) console.warn('not in parts.json:', f);
console.log(
  `${files} parts packed: ${tris} triangles, ${(bytes / 1024).toFixed(0)} KB. ${specs.length - files} parts have no model yet.`,
);
if (big.length) console.log('largest:', big.join(', '));
