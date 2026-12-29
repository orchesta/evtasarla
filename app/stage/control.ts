// The one 3D view of the app: one canvas and one WebGL context, moved between pages by <Stage>.
// three, the viewer and the building worker are imported only when warm() or show() asks for them.
import { effect, type ReadonlySignal, signal } from '@preact/signals';
import type { Builder, BuiltModel, Insets, Level, Viewer } from '../core/contracts.ts';
import type { House } from '../core/model.ts';
import { t } from '../i18n/index.ts';
import { countOnce } from '../state/api.ts';
import { drawn, lessMotion, type QualityChoice, quality } from '../state/settings.ts';
import { toast } from '../ui/toast.ts';

export type StageStatus = 'off' | 'loading' | 'ready' | 'no-webgl' | 'lost' | 'failed';
export interface ShowOptions {
  animate?: 'none' | 'pop' | 'build';
  stage?: number;
}

const status = signal<StageStatus>('off'),
  viewer = signal<Viewer | null>(null),
  model = signal<BuiltModel | null>(null);
const shown = signal(false),
  slow = signal(false);
/** the textures of the model on screen have arrived: a poster may give way to it */
const sharp = signal(false);
/** nothing has been drawn on this canvas yet; while a house is rebuilt it still shows the old one */
export const blank = signal(true);
function newCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.className = 'sg-canvas';
  return c;
}
/** for <Stage>: the canvas (a new one after a restart) and how often show() was called */
export const canvas = signal<HTMLCanvasElement | null>(null);
export const shows = signal(0);
export const takeCanvas = () => canvas.peek() ?? (canvas.value = newCanvas());

let builder: Builder | null = null,
  starting: Promise<boolean> | null = null;
let wanted: House | null = null,
  onScreen: House | null = null,
  turn = 0;
/** the house that is on its way to the screen */
let coming: { shape: string; done: Promise<boolean> } | null = null;
/** the most this device turned out to manage; only counts while nobody chose a level */
let cap: Level | null = null;
let losses = 0,
  startedWith: QualityChoice = 'auto',
  slowTimer: ReturnType<typeof setTimeout> | undefined;

/** after the next paint, so that the page is visible before the 3D code is fetched */
const painted = () => new Promise<void>(r => requestAnimationFrame(() => setTimeout(r)));

function waitFor(on: boolean): void {
  clearTimeout(slowTimer);
  slowTimer = undefined;
  if (on)
    slowTimer = setTimeout(() => {
      slow.value = true;
    }, 6000);
  else slow.value = false;
}

function start(): Promise<boolean> {
  return (starting ??= (async () => {
    status.value = 'loading';
    await painted();
    const [render, client] = await Promise.all([import('../render/viewer.ts'), import('./builder.ts')]);
    startedWith = quality.peek();
    const v = await render.createViewer({
      canvas: takeCanvas(),
      level: cap ?? startedWith,
      input: 'none',
      reducedMotion: lessMotion.peek(),
    });
    builder = client.createBuilder(v.detail);
    v.on('sharp', () => {
      sharp.value = true;
    });
    v.on('lost', () => {
      status.value = 'lost';
      if (++losses >= 2) ease(v.level, true);
    });
    v.on('restored', () => {
      status.value = 'ready';
    });
    v.on('slow', () => {
      if (quality.peek() === 'auto') ease(v.level);
    });
    viewer.value = v;
    drawn.value = v.level;
    status.value = 'ready';
    return true;
  })().catch((e: Error) => {
    console.warn('3D view', e);
    status.value = e.message === 'no-webgl' ? 'no-webgl' : 'failed';
    if (e.message === 'no-webgl') countOnce('webgl_fail');
    waitFor(false);
    return false;
  }));
}

/** everything that changes what has to be built */
const shape = (h: House) => JSON.stringify({ ...h, env: null, name: '' });

async function show(house: House, o: ShowOptions = {}): Promise<boolean> {
  const wantedShape = shape(house);
  if (coming?.shape !== wantedShape) {
    const mine = { shape: wantedShape, done: bring(house, o) };
    coming = mine;
    try {
      return await mine.done;
    } finally {
      if (coming === mine) coming = null;
    }
  }
  // Somebody else on the page has asked for the same house. Asking anew would throw away what is half done, and two
  // that keep asking would never see it.
  wanted = house;
  shows.value = shows.peek() + 1;
  const ok = await coming.done;
  if (ok && wanted === house) {
    viewer.peek()?.setEnv(house.env);
    onScreen = house;
  }
  return ok;
}

async function bring(house: House, o: ShowOptions): Promise<boolean> {
  const mine = ++turn,
    same = onScreen !== null && (onScreen === house || shape(onScreen) === shape(house));
  wanted = house;
  if (!same) {
    shown.value = false;
    if (slowTimer === undefined) waitFor(true);
  }
  shows.value = shows.peek() + 1;
  if (!(await start()) || mine !== turn) return false;
  const v = viewer.peek()!;
  v.setEnv(house.env);
  if (same) {
    onScreen = house;
    shown.value = true;
    waitFor(false);
    if (o.animate === 'build') void v.playBuild();
    return true;
  }
  let built: BuiltModel | null;
  try {
    built = await builder!.build(house);
  } catch (e) {
    console.warn('build', e);
    if (mine === turn) {
      waitFor(false);
      if (!model.peek()) status.value = 'failed';
    }
    return false;
  }
  if (!built || mine !== turn) return false;
  const first = !model.peek();
  const drawn = new Promise<void>(done => {
    if (!first) return void requestAnimationFrame(() => requestAnimationFrame(() => done()));
    const off = v.on('first', () => {
      off();
      done();
    });
  });
  model.value = built;
  sharp.value = false;
  v.setModel(built, o);
  // a texture that never arrives must not keep the poster up
  setTimeout(() => {
    if (mine === turn) sharp.value = true;
  }, 8000);
  const on = canvas.peek();
  await drawn;
  on?.classList.add('sg-on');
  // after a restart there is another canvas, which is still empty
  if (on === canvas.peek()) blank.value = false;
  if (mine !== turn) return false;
  onScreen = house;
  shown.value = true;
  waitFor(false);
  return true;
}

/** throws the viewer away and builds the wanted house again on a fresh canvas, seen from where it was */
function restart(): void {
  const pose = shown.peek() ? viewer.peek()?.pose : undefined;
  viewer.peek()?.dispose();
  builder?.dispose();
  builder = null;
  starting = null;
  coming = null;
  onScreen = null;
  losses = 0;
  viewer.value = null;
  model.value = null;
  shown.value = false;
  sharp.value = false;
  blank.value = true;
  status.value = 'off';
  const old = canvas.peek();
  if (old) {
    const next = newCanvas();
    old.replaceWith(next);
    canvas.value = next;
  }
  if (wanted)
    void show(wanted).then(ok => {
      if (ok && pose) viewer.peek()?.view(pose, { ms: 0 });
    });
  else void start();
}

/** one level down; all the way after the graphics unit gave up twice */
function ease(from: Level, all = false): void {
  if (from === 'low') return;
  cap = all || from === 'mid' ? 'low' : 'mid';
  // not from inside the viewer's own event
  setTimeout(() => {
    restart();
    toast(t('state.lowPower'));
  });
}

export const stage: {
  status: ReadonlySignal<StageStatus>;
  viewer: ReadonlySignal<Viewer | null>;
  model: ReadonlySignal<BuiltModel | null>;
  /** the current house is really on screen */
  shown: ReadonlySignal<boolean>;
  sharp: ReadonlySignal<boolean>;
  /** loading takes longer than 6 s */
  slow: ReadonlySignal<boolean>;
  warm(): void;
  show(house: House, o?: ShowOptions): Promise<boolean>;
  retry(): void;
} = { status, viewer, model, shown, sharp, slow, warm: () => void start(), show, retry: restart };

export type StageInsets = Partial<Insets>;

effect(() => {
  viewer.value?.setMotion(lessMotion.value);
});
effect(() => {
  const chosen = quality.value;
  if (viewer.peek() && chosen !== startedWith) {
    cap = null;
    setTimeout(restart);
  }
});

if (import.meta.env?.DEV && typeof window !== 'undefined') Object.assign(window, { evt: { stage } });
