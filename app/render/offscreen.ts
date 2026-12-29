// Pictures and films: drawn outside the visible canvas, which stands still meanwhile, with the same light samples as the
// resting view. Everything is put back afterwards.
import type { WebGLRenderer } from 'three';
import type { CameraPose, FilmOptions, Insets, PictureOptions } from '../core/contracts.ts';
import { clamp, type Env, STAGES } from '../core/model.ts';
import { fit, type Rig } from './camera.ts';
import { VIEWS, viewPose } from './framing.ts';
import type { HouseView } from './house.ts';
import type { UberUniforms } from './material.ts';
import type { Motion } from './motion.ts';
import {
  freeTargets,
  makePicture,
  makeTargets,
  type Pipeline,
  SKY_SAMPLES,
  type StillState,
  SUN_SAMPLES,
} from './pipeline.ts';
import type { createSky } from './sky.ts';

export interface StudioHost {
  renderer: WebGLRenderer;
  pipe: Pipeline;
  u: UberUniforms;
  sky: ReturnType<typeof createSky>;
  rig: Rig;
  house: HouseView;
  motion: Motion;
  /** no drawing any more: the context is lost or the viewer closed */
  stopped(): boolean;
  light(e: Env): void;
  /** the canvas may move again */
  done(): void;
}
export interface Shot {
  picture(p: PictureOptions): Promise<ImageData>;
  /** the picture at any second of the film */
  film(f: FilmOptions): Promise<(t: number) => Promise<ImageData>>;
}
type Safe = { x: number; y: number; w: number; h: number };
const nextTask = () => new Promise<void>(r => setTimeout(r));

export class Studio {
  /** the canvas has to wait */
  busy = false;
  /** the house is being dressed for the picture or back again */
  dressing = false;
  private readonly o: StudioHost;
  constructor(o: StudioHost) {
    this.o = o;
  }

  private dress(on: boolean) {
    this.dressing = true;
    this.o.house.pose(on);
    this.dressing = false;
  }

  async open<T>(w: number, h: number, work: (shot: Shot) => Promise<T>): Promise<T> {
    const { renderer, pipe, u, sky, rig, house, motion } = this.o;
    if (!house.model) throw new Error('no-model');
    while (this.busy) await nextTask();
    this.busy = true;
    const t = makeTargets(w, h, 0),
      out = makePicture(w, h),
      cam = rig.camera.clone(),
      buf = new Uint8Array(w * h * 4),
      row = w * 4,
      asp = sky.uniforms.uAspect.value,
      was = { time: u.uTime.value, life: u.uLife.value };
    this.dress(true);
    u.uStage.value = STAGES;
    u.uPop.value.y = 0;
    u.uLife.value = u.uTime.value = 0;
    sky.uniforms.uAspect.value = w / h;

    const draw = async (samples: number, cutout = false): Promise<ImageData> => {
      const st: StillState = { sun: 0, sky: 0 };
      while (st.sun + st.sky < samples) {
        for (let i = 0; i < 4; i++) pipe.still(cam, t, st);
        if (samples > 16) await nextTask();
        if (this.o.stopped()) throw new Error('lost');
      }
      pipe.resolve(t, { st, mix: 1, target: out, cutout });
      await renderer.readRenderTargetPixelsAsync(out, 0, 0, w, h, buf);
      const img = new ImageData(w, h);
      for (let y = 0; y < h; y++) img.data.set(buf.subarray((h - 1 - y) * row, (h - y) * row), y * row);
      return img;
    };
    /** the part of the picture that must contain the house */
    const room = (s: Safe) => ({ w: s.w * w, h: s.h * h, height: h });
    const aim = (pose: CameraPose, s: Safe) => {
      const insets: Insets = {
        left: s.x * w,
        top: s.y * h,
        right: (1 - s.x - s.w) * w,
        bottom: (1 - s.y - s.h) * h,
      };
      rig.apply(pose, w, h, insets, cam);
    };

    const picture = async (p: PictureOptions) => {
      if (p.env) this.o.light(p.env);
      sky.mesh.visible = !p.cutout;
      const safe = p.safe ?? { x: 0.04, y: 0.05, w: 0.92, h: 0.9 },
        view = p.view ?? 'hero';
      aim(typeof view === 'string' ? viewPose(house.model, view, room(safe)) : view, safe);
      const img = await draw(p.samples ?? SUN_SAMPLES + SKY_SAMPLES, p.cutout);
      if (p.cutout) unblend(img);
      return img;
    };
    const film = async (f: FilmOptions) => {
      // from the whole plot in towards the house, turning all the way
      const safe = f.safe ?? { x: 0.03, y: 0.28, w: 0.94, h: 0.46 },
        r = room(safe),
        { az, el } = VIEWS.hero,
        b = house.model!.bounds;
      const from = fit(b.plot, az - 32, el + 7, r.w, r.h, h, 0.92),
        to = fit(b.house, az + 10, el - 3, r.w, r.h, h, 1.12);
      const show = (sec: number) => {
        const k = clamp(sec / f.seconds, 0, 1),
          m = k * k * (3 - 2 * k),
          mid = (p: number, q: number) => p + (q - p) * m;
        u.uTime.value = sec;
        u.uLife.value = 1;
        u.uStage.value = clamp((k - 0.03) / 0.72, 0, 1) * STAGES;
        aim(
          {
            az: mid(from.az, to.az),
            el: mid(from.el, to.el),
            radius: mid(from.radius, to.radius),
            target: [0, 1, 2].map(c => mid(from.target[c], to.target[c])) as [number, number, number],
          },
          safe,
        );
      };
      // as many light samples as this device manages in a reasonable time
      show(f.seconds);
      await draw(8);
      const t0 = performance.now();
      await draw(8);
      const ms = performance.now() - t0,
        samples = ms < 18 ? 32 : ms < 38 ? 16 : 8;
      return (sec: number) => {
        show(sec);
        return draw(samples);
      };
    };

    try {
      return await work({ picture, film });
    } finally {
      sky.mesh.visible = true;
      motion.settle();
      sky.uniforms.uAspect.value = asp;
      u.uTime.value = was.time;
      u.uLife.value = was.life;
      this.busy = false;
      freeTargets(t);
      out.dispose();
      this.dress(false);
      this.o.done();
    }
  }
}

/** colours at half transparent edges as they are, not darkened by what is missing */
function unblend({ data }: ImageData) {
  for (let i = 0; i < data.length; i += 4) {
    const k = data[i + 3];
    if (k && k < 255) for (let c = 0; c < 3; c++) data[i + c] = Math.min(255, (data[i + c] * 255) / k);
  }
}
