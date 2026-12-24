// From scene to pixels. Everything is drawn into a linear half-float target and tone mapped in one last pass.
//  - live:  one multisampled frame while something moves (sun shadow map + sky light without occlusion)
//  - still: when nothing moves the picture is refined. Sun and sky are sampled one direction at a time, each with its own
//           shadow map, and averaged: soft sun shadows, real ambient occlusion under eaves and trees, clean edges.
//  - breathe: the finished still stays, animals and cloths are drawn over it, and the leaves are shifted by the wind
// Posters, share pictures and film frames use the same still sampling, so they look like the resting editor.
import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Camera,
  type Color,
  DepthTexture,
  DirectionalLight,
  FrontSide,
  HalfFloatType,
  HemisphereLight,
  LinearFilter,
  type Material,
  Mesh,
  type MeshLambertMaterial,
  NoBlending,
  type PerspectiveCamera,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  Vector3,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import type { Garden } from './kit.ts';
import {
  CUT_COVERAGE,
  CUT_HARD,
  createSway,
  LEAVES,
  MOVING,
  TAG_ALONE,
  TAG_LIVE,
  TAG_PLAIN,
  type UberUniforms,
} from './material.ts';

export interface LightState {
  /** direction towards the sun */
  dir: Vector3;
  sun: Color;
  sunI: number;
  sky: Color;
  ground: Color;
  hemiI: number;
  exposure: number;
  night: number;
}
/** a browser that never says that its shaders are ready gets drawn to anyway */
const WARM_MS = 8000;
export const SUN_SAMPLES = 8,
  SKY_SAMPLES = 24;

const TRI = new BufferGeometry();
TRI.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const VERT =
  'varying vec2 vP; void main() { vP = position.xy * 0.5 + 0.5; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';

const RESOLVE = /* glsl */ `
uniform sampler2D tLive, tSun, tSky, tBloom, tSway;
uniform vec2 uScale;           // part of the live target that is in use
uniform float uSunN, uSkyN, uMix, uExposure, uBloom, uVignette, uGrain, uAlpha;
uniform int uOver;             // what of tLive goes over the still: 0 nothing, 1 the pixels tagged with alpha 2, 2 all there is
varying vec2 vP;
vec3 tone( vec3 c ) {
  // identity below 0.72, soft shoulder above: the colour somebody picks is the colour they get
  c *= uExposure;
  const float a = 0.72;
  float peak = max( c.r, max( c.g, c.b ) );
  if ( peak > a ) {
    float d = 1.0 - a, np = 1.0 - d * d / ( peak + d - a );
    c *= np / peak;
    c = mix( c, vec3( np ), 1.0 - 1.0 / ( 0.18 * ( peak - np ) + 1.0 ) );
  }
  return c;
}
vec4 still( vec2 at ) { return texture2D( tSun, at ) * uSunN + vec4( texture2D( tSky, at ).rgb * uSkyN, 0.0 ); }
void main() {
  vec4 live = texture2D( tLive, vP * uScale );
  vec4 c = live;
  if ( uMix > 0.0 ) {
    vec4 s = still( vP );
    if ( uOver == 2 ) {
      vec2 px = 1.0 / vec2( textureSize( tSway, 0 ) );
      vec2 off = 0.25 * ( texture2D( tSway, vP + px ).xy + texture2D( tSway, vP - px ).xy + texture2D( tSway, vP + vec2( px.x, - px.y ) ).xy + texture2D( tSway, vP - vec2( px.x, - px.y ) ).xy );
      // only leaves move (alpha 2 in the still), and what they uncover; the house behind them stays
      vec4 from = still( vP - off );
      s = mix( s, from, clamp( max( from.a, s.a ) - 1.0, 0.0, 1.0 ) );
    }
    if ( uOver == 2 ) c = vec4( s.rgb * ( 1.0 - min( live.a, 1.0 ) ) + live.rgb, 1.0 );
    else c = mix( live, s, uMix * ( uOver == 1 ? 1.0 - clamp( live.a - 1.0, 0.0, 1.0 ) : 1.0 ) );
  }
  float a = mix( 1.0, clamp( c.a, 0.0, 1.0 ), uAlpha );
  vec3 col = uAlpha > 0.5 ? c.rgb / max( a, 0.001 ) : c.rgb;
  col += texture2D( tBloom, vP ).rgb * uBloom;
  col = tone( col );
  vec2 q = vP - 0.5;
  col *= 1.0 - uVignette * dot( q, q );
  vec3 srgb = mix( 1.055 * pow( max( col, 0.0 ), vec3( 1.0 / 2.4 ) ) - 0.055, col * 12.92, vec3( lessThanEqual( col, vec3( 0.0031308 ) ) ) );
  srgb += ( fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) - 0.5 ) * uGrain;   // hides banding
  gl_FragColor = vec4( srgb * ( uAlpha > 0.5 ? a : 1.0 ), a );
}`;
const DOWN = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uPx; uniform float uCut, uGain; uniform vec2 uArea; varying vec2 vP;
vec3 g( vec2 o ) { vec3 c = texture2D( tSrc, ( vP + o * uPx ) * uArea ).rgb * uGain; float m = max( c.r, max( c.g, c.b ) ); return uCut > 0.0 ? c * smoothstep( uCut, uCut * 1.8, m ) * min( 1.0, 6.0 / max( m, 0.001 ) ) : c; }
void main() { gl_FragColor = vec4( ( g( vec2( -1.0, -1.0 ) ) + g( vec2( 1.0, -1.0 ) ) + g( vec2( -1.0, 1.0 ) ) + g( vec2( 1.0, 1.0 ) ) + g( vec2( 0.0 ) ) * 2.0 ) / 6.0, 1.0 ); }`;
const BLUR = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uDir; varying vec2 vP;
void main() {
  vec3 c = texture2D( tSrc, vP ).rgb * 0.2;
  for ( int i = 1; i < 6; i ++ ) { float w = 0.4 * ( 1.0 - float( i ) / 6.0 ) * 0.4; c += ( texture2D( tSrc, vP + uDir * float( i ) ).rgb + texture2D( tSrc, vP - uDir * float( i ) ).rgb ) * w; }
  gl_FragColor = vec4( c, 1.0 );
}`;

class Pass {
  readonly scene = new Scene();
  readonly material: ShaderMaterial;
  constructor(fragmentShader: string, uniforms: Record<string, { value: unknown }>, additive = false) {
    this.material = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      blending: additive ? AdditiveBlending : NoBlending,
      premultipliedAlpha: true,
    });
    const m = new Mesh(TRI, this.material);
    m.frustumCulled = false;
    this.scene.add(m);
    this.scene.matrixAutoUpdate = false;
  }
}
const flat = new Camera();
/** what the types of three.js leave out of a shader program */
interface Program {
  isReady(): boolean;
  getUniforms(): unknown;
  getAttributes(): unknown;
}

/** low-discrepancy points: every prefix of the sequence is spread evenly, so the refinement looks good from the first samples on */
const r2 = (i: number, a: number, b: number): [number, number] => [
  (0.5 + i * 0.7548776662466927 + a) % 1,
  (0.5 + i * 0.5698402909980532 + b) % 1,
];

export interface TargetSet {
  live: WebGLRenderTarget;
  one: WebGLRenderTarget;
  sun: WebGLRenderTarget;
  sky: WebGLRenderTarget;
  bloomA: WebGLRenderTarget;
  bloomB: WebGLRenderTarget;
  /** how far the wind moves every leaf on the screen; only where the garden lives */
  sway: WebGLRenderTarget | null;
  /** animals and cloths are left out of the still and drawn over it */
  alive: boolean;
  w: number;
  h: number;
}
export function makeTargets(w: number, h: number, samples: number, still = true, life = false): TargetSet {
  const o = { type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter } as const;
  const s = still ? [w, h] : [1, 1],
    b = [Math.max(1, w >> 2), Math.max(1, h >> 2)];
  return {
    w,
    h,
    live: new WebGLRenderTarget(w, h, { ...o, samples }),
    one: new WebGLRenderTarget(s[0], s[1], life ? { ...o, depthTexture: new DepthTexture(w, h) } : o),
    sun: new WebGLRenderTarget(s[0], s[1], { ...o, depthBuffer: false }),
    sky: new WebGLRenderTarget(s[0], s[1], { ...o, depthBuffer: false }),
    bloomA: new WebGLRenderTarget(b[0], b[1], { ...o, depthBuffer: false }),
    bloomB: new WebGLRenderTarget(b[0], b[1], { ...o, depthBuffer: false }),
    sway: life ? new WebGLRenderTarget(b[0], b[1], o) : null,
    alive: false,
  };
}
export function freeTargets(t: TargetSet) {
  for (const k of ['live', 'one', 'sun', 'sky', 'bloomA', 'bloomB'] as const) t[k].dispose();
  t.one.depthTexture?.dispose();
  t.sway?.dispose();
}

export class Pipeline {
  readonly sun = new DirectionalLight();
  readonly hemi = new HemisphereLight();
  private readonly renderer: WebGLRenderer;
  private readonly scene: Scene;
  private readonly u: UberUniforms;
  private readonly add: Pass;
  private readonly resolvePass: Pass;
  private readonly down: Pass;
  private readonly blur: Pass;
  private light: LightState | null = null;
  /** centre and radius of what has to cast shadows */
  private readonly centre = new Vector3(0, 2, 0);
  private reach = 14;
  private readonly liveMap: number;
  private readonly skyMap: number;
  private maps: { sun: DirectionalLight['shadow']['map']; sky: DirectionalLight['shadow']['map'] } = {
    sun: null,
    sky: null,
  };
  private shadowDirty = true;
  /** objects that only exist in the live and sun passes (sky, highlight) */
  readonly onceOnly: { visible: boolean }[] = [];
  /** what of the scene can move by itself */
  garden: () => Garden = () => ({ moving: null, leaves: null, air: null });
  /** called before every picture: whoever walks goes to where the clock says */
  before: () => void = () => {};
  private readonly sway: ReturnType<typeof createSway>;
  vignette = 0.5;
  /** still pictures show stones and joints in depth */
  deep = false;

  constructor(renderer: WebGLRenderer, scene: Scene, u: UberUniforms, shadowSize: number) {
    this.renderer = renderer;
    this.scene = scene;
    this.u = u;
    this.liveMap = shadowSize;
    this.skyMap = Math.max(1024, shadowSize >> 1);
    this.sun.castShadow = true;
    this.sun.shadow.radius = 2.2;
    for (const l of [this.sun, this.hemi]) l.layers.enable(MOVING);
    scene.add(this.sun, this.sun.target, this.hemi);
    this.sway = createSway(u);
    const T = (names: string[]) => Object.fromEntries(names.map(n => [n, { value: null as unknown }]));
    this.add = new Pass(
      'uniform sampler2D tSrc; varying vec2 vP; void main() { gl_FragColor = texture2D( tSrc, vP ); }',
      T(['tSrc']),
      true,
    );
    this.resolvePass = new Pass(RESOLVE, {
      ...T(['tLive', 'tSun', 'tSky', 'tBloom', 'tSway']),
      uScale: { value: new Vector2(1, 1) },
      uSunN: { value: 1 },
      uSkyN: { value: 1 },
      uMix: { value: 0 },
      uExposure: { value: 1 },
      uBloom: { value: 0 },
      uVignette: { value: 0.5 },
      uGrain: { value: 1 / 255 },
      uAlpha: { value: 0 },
      uOver: { value: 0 },
    });
    this.down = new Pass(DOWN, {
      ...T(['tSrc']),
      uPx: { value: new Vector2() },
      uCut: { value: 0 },
      uGain: { value: 1 },
      uArea: { value: new Vector2(1, 1) },
    });
    this.blur = new Pass(BLUR, { ...T(['tSrc']), uDir: { value: new Vector2() } });
  }

  setLight(l: LightState) {
    this.light = l;
    this.shadowDirty = true;
  }
  setBounds(centre: Vector3, reach: number) {
    this.centre.copy(centre);
    this.reach = reach;
    this.shadowDirty = true;
  }
  shadowsChanged() {
    this.shadowDirty = true;
  }

  private aim(dir: Vector3, map: 'sun' | 'sky') {
    const s = this.sun,
      c = s.shadow.camera,
      r = this.reach,
      size = map === 'sun' ? this.liveMap : this.skyMap;
    s.position.copy(this.centre).addScaledVector(dir, r * 2.2);
    s.target.position.copy(this.centre);
    s.updateMatrixWorld();
    s.target.updateMatrixWorld();
    c.left = c.bottom = -r;
    c.right = c.top = r;
    c.near = r * 0.2;
    c.far = r * 4.2;
    c.updateProjectionMatrix();
    s.shadow.mapSize.set(size, size);
    const texel = (2 * r) / size;
    s.shadow.normalBias = texel * 2.2;
    s.shadow.bias = -0.00025;
    // each map keeps its own render target, so switching costs no allocation
    s.shadow.map = this.maps[map];
  }
  private keep(map: 'sun' | 'sky') {
    this.maps[map] = this.sun.shadow.map;
  }

  /**
   * Has the browser compile every shader of the first pictures, and waits without holding up the page. A phone needs a
   * second or two for them; drawing at once would freeze everything until the last one is ready.
   * @param kinds one mesh of every kind that will stand in the scene
   */
  async warm(cam: PerspectiveCamera, t: TargetSet, kinds: readonly Mesh[], stopped: () => boolean): Promise<void> {
    const g = this.renderer,
      compile = (m: Mesh, look: Material) => {
        const was = m.material;
        m.material = look;
        g.compile(m, cam, this.scene);
        m.material = was;
      };
    g.setRenderTarget(t.live); // the colour space of the target is part of a shader
    for (const m of kinds) {
      const look = m.material as MeshLambertMaterial,
        depth = m.customDepthMaterial;
      compile(m, look);
      if (look.alphaToCoverage) {
        cam.layers.set(LEAVES); // no light reaches this one (breathe)
        compile(m, this.sway);
        cam.layers.set(0);
      }
      if (!depth) continue;
      // as the shadow map will set them
      depth.side = look.shadowSide ?? (look.side === FrontSide ? BackSide : look.side);
      depth.alphaTest = look.alphaToCoverage ? 0.5 : 0;
      compile(m, depth);
    }
    for (const p of [this.add, this.down, this.blur]) g.compile(p.scene, flat);
    g.setRenderTarget(null);
    g.compile(this.resolvePass.scene, flat);
    const programs = (g.info.programs ?? []) as unknown as Program[],
      end = performance.now() + WARM_MS;
    const pause = () => new Promise(r => setTimeout(r, 4));
    while (!stopped() && performance.now() < end && !programs.every(p => p.isReady())) await pause();
    // asking a program for its inputs takes a while too: one by one, so that the page can move in between
    for (const p of [...programs]) {
      if (stopped()) return;
      p.getUniforms();
      p.getAttributes();
      await pause();
    }
  }

  /** one ordinary frame into the live target */
  live(cam: PerspectiveCamera, t: TargetSet, scale = 1) {
    const l = this.light!,
      g = this.renderer;
    this.before();
    this.u.uFree.value = t.alive ? 1 : 0;
    this.u.uFine.value = 0.8;
    this.u.uDeep.value = 0;
    this.aim(l.dir, 'sun');
    this.sun.color.copy(l.sun);
    this.sun.intensity = l.sunI;
    this.hemi.color.copy(l.sky);
    this.hemi.groundColor.copy(l.ground);
    this.hemi.intensity = l.hemiI;
    this.u.uEmit.value = 1;
    this.u.uCut.value = t.live.samples ? CUT_COVERAGE : CUT_HARD;
    this.u.uTag.value = t.alive ? TAG_LIVE : TAG_PLAIN;
    this.u.uSunDir.value.copy(l.dir);
    g.shadowMap.needsUpdate = this.shadowDirty || !this.maps.sun;
    const w = Math.max(1, Math.round(t.w * scale)),
      h = Math.max(1, Math.round(t.h * scale));
    t.live.viewport.set(0, 0, w, h);
    t.live.scissor.set(0, 0, w, h);
    t.live.scissorTest = scale < 1;
    g.setRenderTarget(t.live);
    g.render(this.scene, cam);
    this.keep('sun');
    this.shadowDirty = false;
    g.setRenderTarget(null);
    return { x: w / t.w, y: h / t.h };
  }

  /** sample i of the still picture; the first SUN_SAMPLES * 4 steps go sun, sky, sky, sky … */
  still(cam: PerspectiveCamera, t: TargetSet, st: StillState) {
    const g = this.renderer,
      l = this.light!,
      i = st.sun + st.sky;
    if (i === 0) {
      this.before();
      for (const a of [t.sun, t.sky]) {
        g.setRenderTarget(a);
        g.setClearColor(0x000000, 0);
        g.clear();
      }
    }
    const isSun = i % 4 === 0;
    // half a pixel of jitter: anti-aliasing for free
    const [jx, jy] = r2(isSun ? st.sun : st.sky, 0.13, 0.71),
      v = cam.view!;
    const ox = v.offsetX,
      oy = v.offsetY;
    cam.setViewOffset(
      v.fullWidth,
      v.fullHeight,
      ox + ((jx - 0.5) * v.fullWidth) / t.w,
      oy + ((jy - 0.5) * v.fullHeight) / t.h,
      v.width,
      v.height,
    );
    this.u.uCut.value = ((isSun ? st.sun : st.sky) * 0.618034) % 1;
    const dir = new Vector3();
    if (isSun) {
      // a sun disc a little larger than the real one: soft but readable shadows
      const [a, b] = r2(st.sun, 0.31, 0.17),
        rad = 0.022 * Math.sqrt(a),
        ang = b * Math.PI * 2;
      const t1 = new Vector3(0, 1, 0).cross(l.dir).normalize(),
        t2 = new Vector3().crossVectors(l.dir, t1);
      dir
        .copy(l.dir)
        .addScaledVector(t1, Math.cos(ang) * rad)
        .addScaledVector(t2, Math.sin(ang) * rad)
        .normalize();
      this.sun.color.copy(l.sun);
      this.sun.intensity = l.sunI;
      this.hemi.intensity = 0;
      this.u.uEmit.value = 1;
    } else {
      // uniform sky dome: the average over all directions equals the sky half of the hemisphere light
      const [a, b] = r2(st.sky, 0.07, 0.43),
        y = 0.06 + 0.94 * a,
        s = Math.sqrt(1 - y * y),
        ang = b * Math.PI * 2;
      dir.set(Math.cos(ang) * s, y, Math.sin(ang) * s);
      this.sun.color.copy(l.sky);
      this.sun.intensity = (l.hemiI * 2) / 1.06;
      this.hemi.color.set(0x000000);
      this.hemi.groundColor.copy(l.ground);
      this.hemi.intensity = l.hemiI;
      this.u.uEmit.value = 0;
    }
    this.u.uSunDir.value.copy(dir);
    const shown = this.onceOnly.map(o => o.visible);
    if (!isSun) for (const o of this.onceOnly) o.visible = false;
    // what moves only casts its shadow here
    const mover = this.garden().moving?.material as MeshLambertMaterial | undefined;
    if (mover) mover.colorWrite = mover.depthWrite = !t.alive;
    const { air } = this.garden();
    if (air) air.visible = !t.alive;
    this.u.uFree.value = t.alive ? 1 : 0;
    this.u.uFine.value = 0.45;
    this.u.uDeep.value = this.deep ? 1 : 0;
    this.u.uTag.value = TAG_PLAIN;
    this.u.uLeafTag.value = t.alive ? 2 : 1;
    const key = isSun ? 'sun' : 'sky';
    this.aim(dir, key);
    g.shadowMap.needsUpdate = true;
    g.setRenderTarget(t.one);
    g.render(this.scene, cam);
    this.keep(key);
    if (air) air.visible = true;
    if (mover) mover.colorWrite = mover.depthWrite = true;
    this.onceOnly.forEach((o, k) => {
      o.visible = shown[k];
    });
    cam.setViewOffset(v.fullWidth, v.fullHeight, ox, oy, v.width, v.height);
    this.add.material.uniforms.tSrc.value = t.one.texture;
    g.setRenderTarget(isSun ? t.sun : t.sky);
    const auto = g.autoClear;
    g.autoClear = false;
    g.render(this.add.scene, flat);
    g.autoClear = auto;
    g.setRenderTarget(null);
    if (isSun) st.sun++;
    else st.sky++;
    this.shadowDirty = true; // the live frame needs its own sun map again
  }

  /** the finished still with what lives in the garden: only the few moving parts are drawn anew */
  breathe(cam: PerspectiveCamera, t: TargetSet, st: StillState) {
    const g = this.renderer,
      { u } = this,
      { leaves } = this.garden();
    this.before();
    if (this.shadowDirty) this.live(cam, t); // the last light sample has left the shadows of another direction behind
    u.tDepth.value = t.one.depthTexture;
    u.uRange.value.set(cam.near, cam.far);
    u.uTag.value = TAG_ALONE;
    g.setClearColor(0x000000, 0);
    // without such parts this still empties the picture (clear() alone would not reach the resolved samples)
    const only = (layer: number, to: WebGLRenderTarget) => {
      cam.layers.set(layer);
      g.setRenderTarget(to);
      g.render(this.scene, cam);
    };
    t.live.viewport.set(0, 0, t.w, t.h);
    t.live.scissorTest = false;
    only(MOVING, t.live);
    const look = leaves?.material;
    if (leaves) leaves.material = this.sway;
    this.sway.uniforms.uArea.value.set(t.sway!.width, t.sway!.height);
    only(LEAVES, t.sway!);
    if (leaves) leaves.material = look!;
    cam.layers.set(0);
    u.tDepth.value = null; // the next still sample draws into it
    u.uTag.value = TAG_PLAIN;
    this.resolve(t, { st, over: true });
  }

  /** tone map into the canvas (target null) or an 8 bit target */
  resolve(
    t: TargetSet,
    o: {
      scale?: { x: number; y: number };
      st?: StillState;
      mix?: number;
      target?: WebGLRenderTarget | null;
      cutout?: boolean;
      /** the live picture holds nothing but the moving parts */
      over?: boolean;
    },
  ) {
    const g = this.renderer,
      u = this.resolvePass.material.uniforms,
      l = this.light!;
    const mix = o.st?.sun && o.st.sky ? (o.mix ?? 1) : 0;
    const bloom = o.cutout ? 0 : 0.1 + 0.5 * l.night;
    if (bloom > 0.02 && !o.over)
      this.glow(
        t,
        mix > 0.5 ? t.sun : t.live,
        mix > 0.5 ? { x: 1, y: 1 } : (o.scale ?? { x: 1, y: 1 }),
        mix > 0.5 ? 1 / o.st!.sun : 1,
      );
    u.tLive.value = t.live.texture;
    u.tSun.value = t.sun.texture;
    u.tSky.value = t.sky.texture;
    u.tBloom.value = t.bloomA.texture;
    (u.uScale.value as Vector2).set(o.scale?.x ?? 1, o.scale?.y ?? 1);
    u.uSunN.value = 1 / Math.max(1, o.st?.sun ?? 1);
    u.uSkyN.value = 1 / Math.max(1, o.st?.sky ?? 1);
    u.uMix.value = mix;
    u.uExposure.value = l.exposure;
    u.uBloom.value = bloom;
    u.uVignette.value = o.cutout ? 0 : this.vignette;
    u.uAlpha.value = o.cutout ? 1 : 0;
    u.uOver.value = o.over ? 2 : t.alive ? 1 : 0;
    u.tSway.value = t.sway?.texture ?? null;
    g.setRenderTarget(o.target ?? null);
    g.render(this.resolvePass.scene, flat);
    g.setRenderTarget(null);
  }
  private glow(t: TargetSet, src: WebGLRenderTarget, area: { x: number; y: number }, gain: number) {
    const g = this.renderer,
      d = this.down.material.uniforms,
      b = this.blur.material.uniforms;
    d.tSrc.value = src.texture;
    (d.uPx.value as Vector2).set(1.5 / t.w, 1.5 / t.h);
    (d.uArea.value as Vector2).set(area.x, area.y);
    d.uCut.value = 1.05;
    d.uGain.value = gain;
    g.setRenderTarget(t.bloomA);
    g.render(this.down.scene, flat);
    for (let k = 0; k < 2; k++) {
      const s = k ? 2.6 : 1.1;
      b.tSrc.value = t.bloomA.texture;
      (b.uDir.value as Vector2).set(s / t.bloomA.width, 0);
      g.setRenderTarget(t.bloomB);
      g.render(this.blur.scene, flat);
      b.tSrc.value = t.bloomB.texture;
      (b.uDir.value as Vector2).set(0, s / t.bloomA.height);
      g.setRenderTarget(t.bloomA);
      g.render(this.blur.scene, flat);
    }
    g.setRenderTarget(null);
  }
  /** after a lost context every render target is empty */
  reset() {
    this.maps.sun?.dispose();
    this.maps.sky?.dispose();
    this.maps = { sun: null, sky: null };
    this.sun.shadow.map = null;
    this.shadowDirty = true;
  }
  dispose() {
    this.reset();
    this.sway.dispose();
    for (const p of [this.add, this.resolvePass, this.down, this.blur]) p.material.dispose();
  }
}
export interface StillState {
  sun: number;
  sky: number;
}
export const makePicture = (w: number, h: number) =>
  new WebGLRenderTarget(w, h, { type: UnsignedByteType, format: RGBAFormat, depthBuffer: false });
