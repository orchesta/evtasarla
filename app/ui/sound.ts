// Short, soft sounds made on the spot: stone, wood, tiles, a spoon in a tea glass. No files, nothing plays by itself:
// every sound answers a tap, and the switch is among the settings.
import { sound } from '../state/settings.ts';

const LOUD = 0.32;
let ctx: AudioContext | null = null,
  out: AudioNode | null = null,
  hiss: AudioBuffer | null = null;

/** browsers let a page speak only after a tap, and Safari only from inside its handler */
function wake(): void {
  if (!sound.peek()) return;
  try {
    if (!ctx) {
      ctx = new AudioContext({ latencyHint: 'interactive' });
      const gain = ctx.createGain(),
        limit = ctx.createDynamicsCompressor();
      gain.gain.value = LOUD;
      gain.connect(limit).connect(ctx.destination);
      out = gain;
      hiss = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate);
      const d = hiss.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    /* no sound on this device */
  }
}
for (const e of ['pointerup', 'keydown']) globalThis.document?.addEventListener(e, wake, { capture: true });
globalThis.document?.addEventListener('visibilitychange', () => {
  if (document.hidden && ctx?.state === 'running') void ctx.suspend();
});

/** a tone that dies away */
function ring(at: number, hz: number, long: number, loud: number, type: OscillatorType = 'sine', to = hz): void {
  const o = ctx!.createOscillator(),
    g = ctx!.createGain();
  o.type = type;
  o.frequency.setValueAtTime(hz, at);
  if (to !== hz) o.frequency.exponentialRampToValueAtTime(to, at + long);
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(loud, at + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, at + long);
  o.connect(g).connect(out!);
  o.start(at);
  o.stop(at + long);
}
/** a short scrape of noise around one pitch */
function scrape(at: number, hz: number, long: number, loud: number, q = 1.2): void {
  const s = ctx!.createBufferSource(),
    f = ctx!.createBiquadFilter(),
    g = ctx!.createGain();
  s.buffer = hiss;
  f.type = 'bandpass';
  f.frequency.value = hz;
  f.Q.value = q;
  g.gain.setValueAtTime(loud, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + long);
  s.connect(f).connect(g).connect(out!);
  s.start(at, Math.random() * 0.2, long);
}

const stone = (at: number, up = 1) => {
  ring(at, 150 * up, 0.12, 0.5, 'sine', 80 * up);
  scrape(at, 900 * up, 0.07, 0.55);
};
const wood = (at: number, up = 1) => {
  ring(at, 420 * up, 0.09, 0.4, 'triangle', 300 * up);
  scrape(at, 1700 * up, 0.03, 0.35, 2);
};
const tile = (at: number, up = 1) => {
  ring(at, 1150 * up, 0.08, 0.2, 'triangle', 900 * up);
  scrape(at, 3200, 0.045, 0.3, 2.5);
};
const earth = (at: number, up = 1) => {
  ring(at, 110 * up, 0.13, 0.55, 'sine', 60);
  scrape(at, 420, 0.1, 0.35, 0.8);
};
/** the spoon against a thin waisted glass */
const glass = (at: number, up = 1, loud = 0.24) => {
  for (const [k, l, v] of [
    [1, 0.9, 1],
    [2.76, 0.5, 0.45],
    [5.4, 0.22, 0.2],
  ])
    ring(at, 1480 * up * k, l, loud * v);
};
/** what each build stage is made of: foundation, walls, openings, upper floors, frame, tiles, projections, yard */
const STAGE = [earth, stone, wood, wood, wood, tile, wood, earth];

const SOUNDS = {
  /** a change of one part of the house; the hammer never falls twice on the same spot */
  change: (at: number, stage = 6) => (STAGE[stage] ?? wood)(at, 0.94 + Math.random() * 0.12),
  /** the house builds itself: every stage a little higher */
  build: (at: number, stage = 0) => STAGE[stage]?.(at, 0.85 + stage * 0.06),
  dice: (at: number) => {
    for (const [t, up] of [
      [0, 1.1],
      [0.07, 1.3],
      [0.15, 1.05],
      [0.26, 1.2],
    ])
      wood(at + t, up);
  },
  find: (at: number) => {
    glass(at, 0.75, 0.13);
    glass(at + 0.13, 1, 0.15);
  },
  tea: (at: number, n = 2) => {
    for (let i = 0; i < Math.min(5, n); i++) glass(at + i * 0.13, i % 2 ? 1.06 : 1);
  },
  /** hayırlı olsun */
  done: (at: number) => {
    for (const [t, up] of [
      [0, 0.75],
      [0.14, 0.89],
      [0.28, 1],
      [0.46, 1.5],
    ])
      glass(at + t, up, 0.2);
  },
} as const;
export type SoundId = keyof typeof SOUNDS;

export function play(id: SoundId, n?: number): void {
  if (!sound.peek() || document.hidden || globalThis.navigator?.userActivation?.hasBeenActive === false) return;
  wake();
  if (!ctx) return;
  const asked = performance.now(),
    // a sound that comes late belongs to nothing any more
    now = () => ctx!.state === 'running' && performance.now() - asked < 200 && SOUNDS[id](ctx!.currentTime + 0.005, n);
  if (ctx.state === 'running') now();
  else ctx.resume().then(now, () => {});
}
