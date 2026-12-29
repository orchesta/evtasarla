// The 3D view: owns the canvas, the light and the frame loop, and puts the parts together. Draws only when something changed.
//   house.ts      what stands in the scene      input.ts     fingers, mouse, keys
//   framing.ts    where the camera looks        motion.ts    what moves by itself
//   pipeline.ts   from scene to pixels          offscreen.ts pictures and films
import { Color, Mesh, NoToneMapping, PCFShadowMap, Plane, Scene, Vector3, WebGLRenderer } from 'three';
import type { CameraPose, CreateViewer, Viewer, ViewerEvents, ViewerOptions, ViewId } from '../core/contracts.ts';
import { clamp, type Env } from '../core/model.ts';
import layers from '../data/layers.json';
import { Rig } from './camera.ts';
import { viewPose } from './framing.ts';
import { HouseView } from './house.ts';
import { createInput } from './input.ts';
import { Life } from './life.ts';
import { recipe } from './lighting.ts';
import { createUniforms } from './material.ts';
import { Motion } from './motion.ts';
import { Studio } from './offscreen.ts';
import { rayAt } from './pick.ts';
import {
  freeTargets,
  makeTargets,
  Pipeline,
  SKY_SAMPLES,
  type StillState,
  SUN_SAMPLES,
  type TargetSet,
} from './pipeline.ts';
import { chooseLevel, filmScale, probeWebGL, QUALITY } from './quality.ts';
import { createSky } from './sky.ts';
import { Speed } from './speed.ts';
import { type LayerManifest, TextureLibrary } from './textures.ts';

const DEG = Math.PI / 180;
const SAMPLES = SUN_SAMPLES + SKY_SAMPLES;
/** screen pixels per metre from which the sharper textures are worth their megabytes, and the finest ones */
const CLOSE = 130,
  VERY_CLOSE = 330;
/** ms between two pictures while the house only turns by itself */
const EASY = 30;

function createRenderer(canvas: HTMLCanvasElement): WebGLRenderer {
  const r = new WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    stencil: false,
    depth: false,
    powerPreference: 'high-performance',
  });
  r.toneMapping = NoToneMapping;
  r.shadowMap.enabled = true;
  r.shadowMap.type = PCFShadowMap;
  r.shadowMap.autoUpdate = false;
  r.autoClear = true;
  return r;
}

function createEvents() {
  const all: { [K in keyof ViewerEvents]?: Set<(e: ViewerEvents[K]) => void> } = {};
  type Any = Set<(e: unknown) => void>;
  return {
    /** events without data are sent without it */
    emit<K extends keyof ViewerEvents>(k: K, e?: ViewerEvents[K]) {
      for (const f of (all[k] ?? []) as Any) f(e);
    },
    on<K extends keyof ViewerEvents>(k: K, fn: (e: ViewerEvents[K]) => void) {
      const set = ((all[k] as Any | undefined) ??= new Set()) as Any;
      set.add(fn as (e: unknown) => void);
      return () => void set.delete(fn as (e: unknown) => void);
    },
  };
}

export const createViewer: CreateViewer = async (o: ViewerOptions): Promise<Viewer> => {
  const { canvas, base = '/' } = o;
  const probe = probeWebGL();
  if (!probe.ok) throw new Error('no-webgl');
  const level = o.level && o.level !== 'auto' ? o.level : chooseLevel(probe),
    q = QUALITY[level];
  const renderer = createRenderer(canvas),
    scene = new Scene(),
    { emit, on } = createEvents();
  const manifest = layers as unknown as LayerManifest;
  const tex = new TextureLibrary(
    renderer,
    { ...manifest, sizes: manifest.sizes.length ? manifest.sizes : [4] },
    base,
    () => wake(),
  );
  const u = createUniforms(tex);
  u.uShuffle.value = q.detail === 'low' ? 0 : 1;
  const pipe = new Pipeline(renderer, scene, u, q.shadow),
    sky = createSky(),
    rig = new Rig();
  scene.add(sky.mesh);
  const restage = () => {
    if (studio.dressing) return; // the picture on the canvas is still right
    pipe.shadowsChanged();
    invalidate();
  };
  const house = new HouseView({
    renderer,
    scene,
    u,
    tex,
    base,
    curves: q.curves,
    walking: () => !!rig.walk,
    changed: restage,
  });
  pipe.onceOnly.push(sky.mesh, house.marks.root);
  const motion = new Motion(u, !!o.reducedMotion, () => pipe.shadowsChanged());
  const speed = new Speed(() => emit('slow')),
    life = new Life(u);
  pipe.garden = () => house.garden;
  pipe.before = () => house.kit.walk(u.uTime.value);
  pipe.deep = level === 'high';

  let env: Env = { time: 'golden', season: 'summer' };
  let targets: TargetSet | null = null,
    cssW = 1,
    cssH = 1;
  let raf = 0,
    last = 0,
    dirty = true,
    /** the shaders can be used; before that a frame would freeze the page */
    warm = false,
    lost = false,
    paused = false,
    disposed = false;
  /** the picture at rest: samples so far, and when it may start */
  let st: StillState = { sun: 0, sky: 0 },
    restAt = 0,
    liveScale = { x: 1, y: 1 },
    /** pictures in a row that took very long */
    heavy = 0;
  /** what the page still has to be told about the newest house */
  let first = true,
    firstPending = false,
    sharpPending = false;

  // ------------------------------------------------------------ frame loop
  function wake() {
    if (!raf && !lost && !paused && !disposed) raf = requestAnimationFrame(frame);
  }
  function invalidate() {
    dirty = true;
    wake();
  }
  function stop() {
    cancelAnimationFrame(raf);
    raf = 0;
  }

  function frame(t: number) {
    raf = 0;
    if (lost || paused || disposed || document.hidden || !targets || studio.busy) return;
    // a slow turn looks the same with half the pictures, and a phone stays cool
    const easy = motion.onlyTurned && !dirty && level !== 'high';
    if (easy && t - last < EASY) return wake();
    const dt = last ? Math.min(60, t - last) : 16;
    last = t;
    const moving = motion.step(dt, rig);
    if (moving) {
      dirty = true;
      // as slow as it was asked to be says nothing about the device
      speed.moved(easy && dt < EASY * 1.4 ? 20 : dt);
    } else speed.rested();
    if (tex.update(renderer, dt)) dirty = true;
    if (!warm || (first && !firstPending)) {
      // the page shows a photograph until the whole house is here; only the textures move in meanwhile
      if (tex.busy) wake();
      return;
    }
    if (!moving) {
      if (tex.size < q.sharp) {
        if (q.eager || (wide && pixelsPerMetre() > CLOSE)) tex.sharpen(q.sharp);
      } else if (q.fine && wide && tex.fine && pixelsPerMetre() > VERY_CLOSE) tex.sharpen(tex.fine);
    }
    if (dirty) {
      dirty = false;
      targets.alive = lives(t);
      life.redrawn(t, dt, targets.alive);
      drawLive(targets, moving ? speed.scale : 1);
      st = { sun: 0, sky: 0 };
      restAt = t + (moving ? 200 : 90);
      tell();
      wake();
    } else if (q.still && st.sun + st.sky < SAMPLES) {
      if (t >= restAt) {
        // a graphics card that has a hard time gets the lighter stones
        heavy = dt >= 60 ? heavy + 1 : 0;
        if (heavy > 10) pipe.deep = false;
        refine(targets, q.detail !== 'low' && dt < 24 ? 2 : 1);
      }
      wake();
    } else if (targets.alive) {
      const { draw, more } = life.step(t);
      if (draw) pipe.breathe(rig.camera, targets, st);
      if (more) wake();
    }
  }
  /** something here can move, and may */
  function lives(now: number) {
    const { moving, leaves, air } = house.garden,
      yes = !!targets?.sway && !motion.reduced && life.able(now) && !!(moving || leaves || air);
    if (!yes) life.halt();
    return yes;
  }
  function drawLive(to: TargetSet, scale: number) {
    rig.apply();
    liveScale = pipe.live(rig.camera, to, scale);
    pipe.resolve(to, { scale: liveScale });
  }
  /** nothing moves: a few more samples of light */
  function refine(to: TargetSet, n: number) {
    for (let i = 0; i < n && st.sun + st.sky < SAMPLES; i++) pipe.still(rig.camera, to, st);
    const done = st.sun + st.sky;
    if (done >= 8) pipe.resolve(to, { st, scale: liveScale, mix: clamp((done - 6) / 12, 0, 1) });
  }
  function tell() {
    emit('camera', rig.pose);
    if (firstPending) {
      firstPending = first = false;
      emit('first');
    }
    if (sharpPending && tex.complete) {
      sharpPending = false;
      emit('sharp');
    }
  }

  /** phones have neither the pixels to show the sharper textures nor the memory to keep them */
  const wide = Math.min(screen.width, screen.height) >= 700;
  function pixelsPerMetre() {
    if (rig.walk) return 600;
    const f = rig.free();
    return (Math.min(f.w, f.h) * (targets?.w ?? cssW)) / cssW / (2 * rig.pose.radius);
  }

  function resize() {
    if (studio.busy) return;
    const w = canvas.clientWidth || 1,
      h = canvas.clientHeight || 1,
      ratio = Math.min(devicePixelRatio || 1, q.ratio, Math.sqrt(q.pixels / (w * h))),
      pw = Math.max(1, Math.round(w * ratio)),
      ph = Math.max(1, Math.round(h * ratio)),
      other = cssW !== w || cssH !== h;
    cssW = w;
    cssH = h;
    rig.size(w, h);
    if (other) reframe(0);
    if (!targets || targets.w !== pw || targets.h !== ph) {
      renderer.setPixelRatio(1);
      renderer.setSize(pw, ph, false);
      if (targets) freeTargets(targets);
      targets = makeTargets(pw, ph, q.samples, q.still, q.still && q.samples > 0);
      sky.uniforms.uAspect.value = w / h;
      // draw in the same task: a resized canvas is blank until then
      if (!lost && !first) drawLive(targets, 1);
    }
    invalidate();
  }

  function light(e: Env) {
    const { light: l, season: s } = recipe(e.time, e.season),
      a = l.az * DEG,
      el = l.el * DEG;
    pipe.setLight({
      dir: new Vector3(Math.sin(a) * Math.cos(el), Math.sin(el), Math.cos(a) * Math.cos(el)),
      sun: new Color(l.sun),
      sunI: l.sunI,
      sky: new Color(l.hemiSky),
      ground: new Color(l.hemiGround),
      hemiI: l.hemiI,
      exposure: l.exposure,
      night: l.night,
    });
    sky.set(l);
    house.fx.setLight(new Color(l.sun), l.sunI, new Color(l.hemiSky), l.hemiI);
    u.uSkyTop.value.set(l.mirrorTop);
    u.uSkyHorizon.value.set(l.mirrorHorizon);
    u.uGround.value.set(l.hemiGround).multiplyScalar(0.35);
    u.uNight.value = l.night;
    u.uSnow.value = s.snow;
    u.uWet.value = s.wet;
    u.uLeafA.value.setRGB(...s.leafA);
    u.uLeafB.value.setRGB(...s.leafB);
    u.uLeafOn.value = s.leaves ? 1 : 0;
    u.uBloom.value = s.bloom ? 1 : 0;
    u.uGrass.value.setRGB(...s.grass);
  }

  // ------------------------------------------------------------ camera
  const poseOf = (v: ViewId, at?: CameraPose) => viewPose(house.model, v, { ...rig.free(), height: cssH }, at);
  const flight = (ms: number) => (motion.reduced ? 0 : ms);
  function fly(to: Partial<CameraPose>, ms: number) {
    rig.fly({ ...rig.pose, ...to }, flight(ms));
    invalidate();
  }
  /** keeps the house in the picture when it, the canvas or the panels change; the user's angle stays */
  function reframe(ms: number) {
    if (!house.model) return;
    const { plot } = house.model.bounds;
    rig.reach = { x0: plot.min[0] - 3, z0: plot.min[2] - 3, x1: plot.max[0] + 3, z1: plot.max[2] + 5 };
    const to = rig.goal(),
      p = motion.framed && poseOf(motion.framed, to);
    rig.home = poseOf('hero');
    rig.maxR = Math.max(8, rig.home.radius * 1.9);
    if (p && (Math.abs(p.radius - to.radius) > 0.01 || p.target.some((v, i) => Math.abs(v - to.target[i]) > 0.01)))
      rig.fly(p, flight(ms));
  }

  // ------------------------------------------------------------ from the screen into the scene
  const ground = new Plane(new Vector3(0, 1, 0), 0);
  /** the ray through a point of the page */
  function ray(x: number, y: number) {
    const r = canvas.getBoundingClientRect();
    rig.apply();
    return rayAt(rig.camera, ((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2);
  }
  function hit(x: number, y: number) {
    const { o: from, d } = ray(x, y),
      r = house.hit(from, d);
    return r.pick && { pick: r.pick, at: from.addScaledVector(d, r.t) };
  }
  function levelAt(x: number, y: number, level: number): { x: number; z: number } | null {
    const { o: from, d } = ray(x, y),
      t = (level - from.y) / d.y;
    return t > 0 && t < 160 ? { x: from.x + d.x * t, z: from.z + d.z * t } : null;
  }
  function pointAt(x: number, y: number): Vector3 | null {
    const met = hit(x, y);
    if (met) return met.at;
    const { o: from, d } = ray(x, y),
      t = -(from.y - ground.constant) / d.y;
    return t > 0 && t < 120 ? from.addScaledVector(d, t) : null;
  }

  // ------------------------------------------------------------ public
  const tilt = (d: number) => fly({ el: clamp(rig.pose.el + d, 1, 88) }, 220);
  const api: Viewer & { debug: unknown } = {
    level,
    detail: q.detail,
    get pose() {
      return { ...rig.pose, target: [...rig.pose.target] as [number, number, number] };
    },
    setModel(m, opts = {}) {
      const fresh = !house.model,
        p = m.bounds.plot,
        top = Math.max(m.bounds.house.max[1], p.max[1]);
      input.drop();
      house.set(m, () => {
        firstPending = fresh || firstPending;
        sharpPending = true;
      });
      pipe.setBounds(
        new Vector3((p.min[0] + p.max[0]) / 2, top * 0.35, (p.min[2] + p.max[2]) / 2),
        Math.hypot(p.max[0] - p.min[0], p.max[2] - p.min[2], top) * 0.5 + 0.6,
      );
      if (fresh) rig.pose = poseOf(motion.framed ?? 'hero');
      reframe(fresh ? 0 : 520);
      if (opts.animate === 'build') void api.playBuild();
      else if (opts.animate === 'pop' && opts.stage !== undefined) motion.pop(opts.stage);
      invalidate();
    },
    setEnv(e) {
      env = e;
      light(e);
      house.setSeason(e.season);
      invalidate();
    },
    setInsets(i) {
      const n = { ...rig.insets, ...i };
      if ((['top', 'right', 'bottom', 'left'] as const).every(e => n[e] === rig.insets[e])) return;
      rig.insets = n;
      reframe(first ? 0 : 320);
      invalidate();
    },
    view(v, opts = {}) {
      if (rig.walk) api.walk(false);
      motion.framed = typeof v === 'string' ? v : null;
      fly(typeof v === 'string' ? poseOf(v) : v, opts.ms ?? 650);
    },
    zoom(f) {
      motion.framed = null;
      fly({ radius: clamp(rig.goal().radius * f, rig.minR, rig.maxR) }, 220);
    },
    rotate: d => fly({ az: rig.goal().az + d }, 260),
    turn(v, ms) {
      motion.turn(v, ms);
      if (v) wake();
    },
    setInput: mode => input.set(mode),
    setMotion(v) {
      motion.calm(v);
      invalidate();
    },
    setQuiet(on) {
      life.quiet(on);
      invalidate();
    },
    glimpse(ms = 8000) {
      life.glimpse(performance.now(), ms);
      invalidate();
    },
    pick: (x, y) => hit(x, y)?.pick ?? null,
    highlight(main, others = [], ok = true) {
      house.highlight(main, others, ok);
      invalidate();
    },
    setGrab(p) {
      house.unshift(input.grabbed);
      input.grab(p);
    },
    shiftGrab(dx, dz, turn = 0, ok = true, dy = 0) {
      if (input.grabbed) house.shift(input.grabbed, dx, dz, turn, ok, dy);
    },
    walk(on, from, solid, floors) {
      if (on === !!rig.walk) return;
      if (on) {
        const b = house.model?.bounds.plot ?? { min: [-5, 0, -5], max: [5, 6, 5] };
        rig.hold();
        rig.solid = solid ?? (() => []);
        rig.floors = floors ?? (() => null);
        rig.walk = from
          ? { ...from, el: 9 }
          : { x: (b.min[0] + b.max[0]) / 2, y: 1.65, z: b.max[2] + 3.4, az: 0, el: -6 };
      } else rig.walk = null;
      house.veil();
      motion.push(0, 0);
      if (on && wide && tex.size < q.sharp) tex.sharpen(q.sharp);
      restage();
    },
    get walking() {
      return !!rig.walk;
    },
    push(right, ahead, up = 0) {
      motion.push(right, ahead, up);
      if (right || ahead || up) {
        last = 0;
        wake();
      }
    },
    setRoofless: v => house.setBare(v),
    ground: levelAt,
    hit(x, y) {
      const r = hit(x, y);
      return r && { pick: r.pick, at: r.at.toArray() as [number, number, number] };
    },
    ghost: (g, ok = true) => house.ghost(g, ok),
    project(p) {
      rig.apply();
      const v = new Vector3(...p).project(rig.camera);
      return { x: ((v.x + 1) / 2) * cssW, y: ((1 - v.y) / 2) * cssH, visible: v.z < 1 };
    },
    showStage(s) {
      motion.show(s);
      restage();
    },
    playBuild(opts = {}) {
      const done = motion.play(opts.ms ?? 4200, opts.onStage);
      invalidate();
      return done;
    },
    async picture(p) {
      const px = await studio.open(p.width, p.height, shot => shot.picture(p)),
        c = document.createElement('canvas');
      c.width = p.width;
      c.height = p.height;
      const ctx = c.getContext('2d')!;
      ctx.putImageData(px, 0, 0);
      await p.overlay?.(ctx, p.width, p.height);
      return new Promise<Blob>((ok, no) =>
        c.toBlob(b => (b ? ok(b) : no(new Error('picture-failed'))), p.type ?? 'image/jpeg', p.quality ?? 0.9),
      );
    },
    async film(f) {
      const scale = await filmScale(f.width, f.height, f.fps);
      if (!scale) throw new Error('no-video');
      const { encode } = await import('./film.ts');
      return studio.open(Math.round(f.width * scale), Math.round(f.height * scale), async shot =>
        encode(f, scale, await shot.film(f)),
      );
    },
    canFilm: async () => (await filmScale(1080, 1920, 30)) > 0,
    on,
    resize,
    pause() {
      paused = true;
      stop();
    },
    resume() {
      paused = false;
      last = 0;
      invalidate();
    },
    dispose() {
      disposed = true;
      stop();
      off.abort();
      watcher.disconnect();
      house.dispose();
      tex.dispose();
      sky.dispose();
      pipe.dispose();
      if (targets) freeTargets(targets);
      renderer.dispose();
      // the canvas goes with the viewer; without this the browser keeps its graphics memory until it tidies up
      if (!lost) renderer.forceContextLoss();
    },
    /** for the drawing tools and app/share/pictures.ts */
    debug: {
      renderer,
      scene,
      pipe,
      u,
      tex,
      kit: house.kit,
      rig,
      get stage() {
        return motion.shown;
      },
    },
  };

  const studio = new Studio({
    renderer,
    pipe,
    u,
    sky,
    rig,
    house,
    motion,
    light,
    stopped: () => lost || disposed,
    done() {
      last = 0;
      if (disposed) return;
      light(env);
      if (canvas.clientWidth !== cssW || canvas.clientHeight !== cssH) resize();
      else wake();
    },
  });
  const off = new AbortController(),
    { signal } = off;
  const input = createInput({
    canvas,
    signal,
    rig,
    motion,
    emit,
    pick: api.pick,
    project: api.project,
    level: levelAt,
    point: pointAt,
    changed: invalidate,
    keys: {
      ArrowLeft: () => api.rotate(-15),
      ArrowRight: () => api.rotate(15),
      ArrowUp: () => tilt(8),
      ArrowDown: () => tilt(-8),
      '+': () => api.zoom(0.85),
      '=': () => api.zoom(0.85),
      '-': () => api.zoom(1.18),
      Home: () => api.view('hero'),
    },
  });
  input.set(o.input ?? 'orbit');
  const watcher = new ResizeObserver(resize);
  watcher.observe(canvas);
  const again = () => {
    if (document.hidden) return;
    last = 0;
    invalidate();
  };
  document.addEventListener('visibilitychange', again, { signal });
  // somebody is there: the garden wakes up
  document.addEventListener(
    'pointermove',
    () => {
      life.rouse(performance.now());
      wake();
    },
    { signal, passive: true },
  );
  canvas.addEventListener(
    'webglcontextlost',
    e => {
      e.preventDefault();
      lost = true;
      stop();
      emit('lost');
    },
    { signal },
  );
  canvas.addEventListener(
    'webglcontextrestored',
    () => {
      lost = false;
      pipe.reset();
      tex.restore();
      invalidate();
      emit('restored');
    },
    { signal },
  );

  light(env);
  resize();
  const kinds = house.samples();
  void pipe
    .warm(
      rig.camera,
      targets!,
      [
        ...kinds.meshes,
        new Mesh(sky.mesh.geometry, sky.mesh.material),
        new Mesh(house.fx.mesh.geometry, house.fx.mesh.material),
      ],
      () => lost || disposed,
    )
    .then(() => {
      kinds.dispose();
      warm = true;
      invalidate();
    });
  return api;
};
