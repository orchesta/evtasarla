// Fetches the kit parts a house needs. A part whose file does not come is a plain box until it does.
import kitIndex from '../data/kit.json';
import { fileUrl } from './files.ts';
import type { KitLayer } from './kit.ts';
import { type PartGeometry, readPart } from './kitfile.ts';
import { refine } from './refine.ts';

const PARTS = (kitIndex as unknown as { parts: Record<string, { size: number[]; pivot: string; model?: boolean }> })
  .parts;
/** a file that did not come is asked for again after these pauses, and with every change of the house */
const RETRY_MS = [3_000, 15_000, 60_000];

/** Work for the processor in small pieces: one part after the other, and the page may move in between. */
const SLICE_MS = 8;
let line: Promise<unknown> = Promise.resolve(),
  since = 0;
function inTurn<T>(job: () => T): Promise<T> {
  const mine = line.then(async () => {
    if (performance.now() - since > SLICE_MS) {
      await new Promise(r => setTimeout(r));
      since = performance.now();
    }
    return job();
  });
  line = mine.catch(() => {});
  return mine;
}

/** stands in for a part that has no model yet */
function placeholder(id: string): PartGeometry {
  const [w, h, d] = PARTS[id]?.size ?? [0.5, 0.5, 0.5],
    P: number[] = [],
    N: number[] = [],
    I: number[] = [];
  for (let a = 0; a < 3; a++)
    for (const s of [-1, 1]) {
      const u = (a + 1) % 3,
        v = (a + 2) % 3,
        b = P.length / 3;
      for (const [i, j] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        const p = [0, 0, 0];
        p[a] = s;
        p[u] = i * s;
        p[v] = j;
        P.push((p[0] * w) / 2, ((p[1] + 1) * h) / 2, (p[2] * d) / 2);
        const n = [0, 0, 0, 0];
        n[a] = s * 127;
        N.push(...n);
      }
      I.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
  const n = P.length / 3,
    color = new Uint8Array(n * 4).fill(150);
  for (let i = 3; i < n * 4; i += 4) color[i] = 255;
  return {
    id,
    position: new Float32Array(P),
    normal: new Int8Array(N),
    aUv: new Float32Array(n * 2),
    color,
    aData: new Uint8Array(n * 4),
    index: new Uint16Array(I),
    min: [-w / 2, 0, -d / 2],
    max: [w / 2, h, d / 2],
  };
}

export class PartLoader {
  private readonly kit: KitLayer;
  private readonly base: string;
  /** how often curves are split */
  private readonly curves: number;
  /** a part arrived after its box had been shown */
  private readonly came: () => void;
  private readonly files = new Map<string, Promise<PartGeometry>>();
  private readonly standIns = new Set<string>();
  private again: ReturnType<typeof setTimeout> | undefined;
  private tries = 0;
  private dead = false;

  constructor(kit: KitLayer, base: string, curves: number, came: () => void) {
    this.kit = kit;
    this.base = base;
    this.curves = curves;
    this.came = came;
  }

  private file(id: string): Promise<PartGeometry> {
    let p = this.files.get(id);
    if (!p) {
      if (!PARTS[id] || PARTS[id].model === false) p = Promise.resolve(placeholder(id));
      else {
        p = fetch(fileUrl(this.base, 'kit', `${id}.bin`)).then(async r => {
          if (!r.ok) throw new Error(`${r.status}`);
          // rails, windows and posts stand in a house by the hundred: one step less for them
          const part = await readPart(await r.arrayBuffer());
          return inTurn(() => refine(part, this.curves - (/^(crt|anm|int)_/.test(id) ? 0 : 1)));
        });
        p.catch(() => this.files.delete(id));
      }
      this.files.set(id, p);
    }
    return p;
  }

  /** loads what is not there yet; all new parts go into the batches at once */
  async load(ids: Iterable<string>): Promise<void> {
    const { kit, standIns } = this;
    const missing = [...new Set(ids)].filter(id => !kit.has(id) || standIns.has(id));
    if (!missing.length) return;
    const answers = await Promise.allSettled(missing.map(id => this.file(id))),
      got: PartGeometry[] = [];
    if (this.dead) return;
    answers.forEach((a, i) => {
      const id = missing[i];
      if (a.status === 'fulfilled') {
        if (standIns.delete(id) || !kit.has(id)) got.push(a.value);
      } else if (!kit.has(id)) {
        console.warn(`kit part ${id} is missing`, a.reason);
        standIns.add(id);
        got.push(placeholder(id));
      }
    });
    if (got.length) kit.add(got);
    if (!standIns.size) this.tries = 0;
    else if (this.tries < RETRY_MS.length && this.again === undefined)
      this.again = setTimeout(
        () => {
          this.again = undefined;
          void this.load([...standIns]).then(() => {
            if (!this.dead) this.came();
          });
        },
        RETRY_MS[this.tries++],
      );
  }
  dispose(): void {
    this.dead = true;
    clearTimeout(this.again);
  }
}
