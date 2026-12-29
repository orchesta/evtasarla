// What has no solid form: flames, sparks, smoke, flying snow and leaves, birds, butterflies, fireworks, the shadow under who walks.
// All of it is one list of small cards that the graphics card moves by itself; only the clock (uTime) changes.
import {
  Color,
  CustomBlending,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Matrix4,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from 'three';
import type { Box3, KitPlacement } from '../core/contracts.ts';
import { gardenFinds } from '../core/finds.ts';
import { FLAG, LAYER, type SeasonId } from '../core/model.ts';
import type { Body } from './kit.ts';
import type { PartGeometry } from './kitfile.ts';
import { LIT, MOVING, SEEN, type UberUniforms } from './material.ts';

type V3 = readonly [number, number, number];
interface Fire {
  /** middle of its foot, in the part's own metres */
  at: V3;
  wide: number;
  high: number;
  /** where the light gets out: true = only through the opening in front (+z) */
  front?: boolean;
  smoke?: V3;
}
/** parts with a fire: their modelled tongues are taken off and these burn instead */
export const FIRES: Readonly<Record<string, Fire>> = {
  crt_oven_dome: { at: [-0.03, 0.6, 0.6], wide: 0.17, high: 0.27, front: true, smoke: [-0.04, 1.6, -0.34] },
  crt_tandir: { at: [0.02, 0.01, 0.03], wide: 0.16, high: 0.27, smoke: [0, 0.3, 0] },
  crt_hearth_open: { at: [0, 0.05, 0.02], wide: 0.17, high: 0.36, smoke: [0, 0.4, 0] },
  int_ocak_hood: { at: [0, 0.07, 0.22], wide: 0.17, high: 0.34, front: true },
  int_ocak_plain: { at: [-0.02, 0.07, 0.26], wide: 0.17, high: 0.34, front: true },
};
/** butterflies like these */
const FLOWERS = /^crt_(pot_geranium|sunflower|tin_planter|veg_row|beehive|tree_fruit|vine_wall)$/;

const KIND = {
  flame: 0,
  smoke: 1,
  spark: 2,
  shadow: 3,
  bird: 4,
  butterfly: 5,
  snow: 6,
  leaf: 7,
  firefly: 8,
  firework: 9,
} as const;

/** Takes the modelled tongues of flame off a part: glowing pieces that stand up. The embers under them stay. */
export function withoutFlames(p: PartGeometry): PartGeometry {
  if (!FIRES[p.id]) return p;
  const { position: P, index: I } = p,
    n = P.length / 3,
    root = new Int32Array(n).map((_, i) => i),
    at = new Map<string, number>();
  const find = (i: number): number => {
    while (root[i] !== i) i = root[i] = root[root[i]];
    return i;
  };
  for (let i = 0; i < n; i++) {
    const key = `${Math.round(P[i * 3] * 2e4)},${Math.round(P[i * 3 + 1] * 2e4)},${Math.round(P[i * 3 + 2] * 2e4)}`,
      other = at.get(key);
    if (other === undefined) at.set(key, i);
    else root[find(i)] = find(other);
  }
  for (let i = 0; i < I.length; i += 3) {
    root[find(I[i])] = find(I[i + 1]);
    root[find(I[i + 1])] = find(I[i + 2]);
  }
  const low = new Float32Array(n).fill(Infinity),
    top = new Float32Array(n).fill(-Infinity);
  for (let i = 0; i < n; i++) {
    const r = find(i);
    low[r] = Math.min(low[r], P[i * 3 + 1]);
    top[r] = Math.max(top[r], P[i * 3 + 1]);
  }
  const keep: number[] = [];
  for (let i = 0; i < I.length; i += 3) {
    const v = I[i],
      r = find(v),
      glows = (p.aData[v * 4 + 1] & FLAG.emissive) !== 0 && p.aData[v * 4] === LAYER.flat;
    if (!glows || top[r] - low[r] < 0.055) keep.push(v, I[i + 1], I[i + 2]);
  }
  return { ...p, index: new Uint16Array(keep) };
}

export function createFx(u: UberUniforms) {
  const material = new ShaderMaterial({
    uniforms: u as unknown as Record<string, { value: unknown }>,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    // colours come multiplied by their cover; the covers add up, which marks the pixel as "take this one" (pipeline.ts)
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: OneFactor,
    vertexShader: /* glsl */ `
attribute vec4 iAt, iForm;   // place, kind | width, height, seed, rate
uniform float uTime, uLife, uStage, uNight;
uniform vec3 uSunDir;
uniform vec4 uPlot;          // west, north, width, depth
uniform float uRoof;         // height of the house
varying vec2 vQ;
flat varying vec4 vI;        // kind, seed, strength, age
float rnd( float n ) { return fract( sin( n * 91.3458 ) * 47453.5453 ); }
void main() {
  float kind = iAt.w, seed = iForm.z, t = uTime * iForm.w + seed * 17.0, age = fract( t ), turn = floor( t );
  vec3 at = iAt.xyz, right = vec3( viewMatrix[ 0 ].x, viewMatrix[ 1 ].x, viewMatrix[ 2 ].x ), up = vec3( viewMatrix[ 0 ].y, viewMatrix[ 1 ].y, viewMatrix[ 2 ].y );
  vec2 q = position.xy, size = iForm.xy;
  float strength = uLife;
  vec3 p;
  if ( kind < 0.5 ) {   // a flame stands upright, and still shows something from above
    strength = 1.0;
    p = at + normalize( vec3( right.x, 0.0, right.z ) ) * q.x * size.x + normalize( vec3( 0.0, 1.0, 0.0 ) + up * 0.45 ) * ( q.y * 1.3 - 0.3 ) * size.y;
  } else if ( kind < 1.5 ) {   // smoke
    vec3 wind = vec3( 0.55 + 0.2 * sin( uTime * 0.21 ), 0.0, 0.18 * sin( uTime * 0.33 + 1.0 ) );
    p = at + vec3( 0.0, age * size.y, 0.0 ) + wind * age * age * size.y * 0.75;
    p.xz += 0.12 * size.y * age * ( vec2( rnd( turn + seed ), rnd( turn + seed + 3.0 ) ) - 0.5 );
    float r = size.x * ( 0.8 + 3.2 * age ), a = ( rnd( turn + seed + 5.0 ) - 0.5 ) * 6.0 + age * 0.8;
    vec2 o = mat2( cos( a ), sin( a ), - sin( a ), cos( a ) ) * vec2( q.x, q.y * 2.0 - 1.0 ) * r;
    p += right * o.x + up * o.y;
    strength *= smoothstep( 0.0, 0.12, age ) * pow( 1.0 - age, 1.4 );
  } else if ( kind < 2.5 ) {   // sparks fly up in a curl
    float a = rnd( turn + seed ) * 6.28, r = rnd( turn + seed + 2.0 );
    p = at + vec3( cos( a + age * 3.0 ) * ( 0.02 + 0.09 * age ), age * size.y * ( 0.5 + 0.5 * r ), sin( a + age * 4.0 ) * ( 0.02 + 0.09 * age ) );
    p += ( right * q.x + up * ( q.y * 2.0 - 1.0 ) ) * size.x;
    strength *= step( 0.35, r ) * ( 1.0 - age );
  } else if ( kind < 3.5 ) {   // a shadow lies on the ground, away from the sun
    vec2 to = - normalize( uSunDir.xz + 1e-4 );
    float reach = min( 1.5, length( uSunDir.xz ) / max( 0.1, uSunDir.y ) ) * size.y * 0.5;
    // the body seen from the sun: half its width (size.x) and half its length (rate), turned by its heading (seed)
    float c = dot( to, vec2( sin( iForm.z ), cos( iForm.z ) ) ), sn = sqrt( max( 0.0, 1.0 - c * c ) );
    float across = length( vec2( iForm.w * sn, size.x * c ) ), along = length( vec2( iForm.w * c, size.x * sn ) );
    vec2 l = to * ( reach + ( q.y * 2.0 - 1.0 ) * ( reach + along * 1.15 ) ) + vec2( - to.y, to.x ) * q.x * across * 1.15;
    p = at + vec3( l.x, 0.015, l.y );
    strength = 1.0;
  } else if ( kind < 4.5 ) {   // birds circle over the house, beat their wings and glide
    vec2 mid = uPlot.xy + uPlot.zw * ( 0.5 + 0.25 * vec2( rnd( seed ) - 0.5, rnd( seed + 1.0 ) - 0.5 ) );
    float a = uTime * iForm.w * ( rnd( seed + 9.0 ) < 0.3 ? - 1.0 : 1.0 ) + seed * 6.28, way = rnd( seed + 9.0 ) < 0.3 ? - 1.0 : 1.0;
    float r = size.y * ( 1.0 + 0.3 * sin( a * 2.3 + seed * 9.0 ) );
    vec3 c = vec3( mid.x + cos( a ) * r, uRoof + 1.2 + 1.8 * rnd( seed + 4.0 ) + 0.5 * sin( a * 3.0 ), mid.y + sin( a ) * r * 0.8 );
    vec3 ahead = normalize( vec3( - sin( a ) * way, 0.12 * cos( a * 3.0 ), cos( a ) * way * 0.8 ) ), side = normalize( cross( ahead, vec3( 0.0, 1.0, 0.0 ) ) );
    // the wider the wings, the slower they beat
    float beat = sin( uTime * 17.0 * min( 1.0, 0.3 / size.x ) + seed * 40.0 ) * smoothstep( - 0.2, 0.3, sin( uTime * 1.3 * min( 1.0, 0.5 / size.x ) + seed * 20.0 ) );
    age = size.x;
    p = c + side * q.x * size.x * cos( beat * 0.7 ) + ahead * ( q.y - 0.5 ) * size.x * 1.1 + vec3( 0.0, ( abs( q.x ) * ( beat * 0.8 + 0.18 ) + q.x * 0.3 * way ) * size.x, 0.0 );
    strength *= 1.0 - smoothstep( 0.4, 0.7, uNight );
  } else if ( kind < 5.5 ) {   // butterflies
    vec3 c = at + vec3( sin( uTime * 0.7 + seed * 9.0 ) * 0.5 + sin( uTime * 1.9 + seed * 5.0 ) * 0.16, size.y + 0.16 * sin( uTime * 1.3 + seed * 7.0 ) + 0.05 * sin( uTime * 6.1 + seed ), cos( uTime * 0.6 + seed * 4.0 ) * 0.45 + sin( uTime * 2.3 + seed * 3.0 ) * 0.14 );
    float a = uTime * 0.8 + seed * 6.0, beat = 0.2 + 1.1 * abs( sin( uTime * 13.0 + seed * 30.0 ) );
    vec3 ahead = vec3( cos( a ), 0.0, sin( a ) ), side = vec3( - sin( a ), 0.0, cos( a ) );
    p = c + side * q.x * size.x * cos( beat ) + ahead * ( q.y - 0.5 ) * size.x * 1.5 + vec3( 0.0, abs( q.x ) * sin( beat ) * size.x, 0.0 );
    strength *= 1.0 - smoothstep( 0.3, 0.6, uNight );
  } else if ( kind > 8.5 ) {   // fireworks: a spark climbs, opens into a ball and sinks. at = shot, height and angle of its way
    // with the clock at rest, as in a still picture, all of them stand open
    float clock = uTime * iForm.w + 0.29 + at.x * 0.075, go = floor( clock );
    age = fract( clock );
    vec3 mid = vec3( uPlot.x + fract( at.x * 0.27 + 0.1 + go * 0.618 ) * uPlot.z, uRoof + 3.2 + 2.4 * fract( at.x * 0.38 + go * 0.77 ), uPlot.y + fract( at.x * 0.5 + 0.2 + go * 0.37 ) * uPlot.w );
    vec3 way = vec3( cos( at.z ) * sqrt( 1.0 - at.y * at.y ), at.y, sin( at.z ) * sqrt( 1.0 - at.y * at.y ) ) * size.y * ( 0.8 + 0.3 * rnd( seed ) );
    float open = max( 0.0, ( age - 0.2 ) / 0.8 ), was = max( 0.0, open - 0.035 - 0.07 * open );
    vec3 head, tail;
    if ( age < 0.2 ) {
      float up1 = smoothstep( 0.0, 1.0, age * 5.0 );
      head = vec3( mid.x, mix( uRoof * 0.5, mid.y, up1 ), mid.z );
      tail = head - vec3( 0.0, 0.7 * ( 1.0 - up1 ) + 0.1, 0.0 );
      strength = step( seed, 0.02 );
    } else {
      head = mid + way * ( 1.0 - exp( - 4.5 * open ) ) - vec3( 0.0, 1.9 * open * open, 0.0 );
      tail = mid + way * ( 1.0 - exp( - 4.5 * was ) ) - vec3( 0.0, 1.9 * was * was, 0.0 );
      strength = pow( 1.0 - open, 1.2 ) * ( 0.7 + 0.3 * sin( uTime * 26.0 + seed * 90.0 ) );
    }
    vec3 along = normalize( head - tail + 1e-4 ), side = normalize( cross( along, cross( right, up ) ) + 1e-4 );
    p = mix( tail, head + along * size.x, q.y ) + side * q.x * size.x;
    strength *= smoothstep( 0.5, 0.7, uNight );
    seed = fract( go * 0.618 + at.x * 0.23 );
  } else if ( kind > 7.5 ) {   // fireflies wander over the grass and blink
    vec2 where = vec2( rnd( seed * 3.1 ), rnd( seed * 7.7 + 2.0 ) );
    p = vec3( uPlot.x + where.x * uPlot.z, 0.4 + 3.0 * rnd( seed + 4.0 ) + 0.18 * sin( uTime * 0.9 + seed * 60.0 ), uPlot.y + where.y * uPlot.w );
    p.xz += vec2( sin( uTime * 0.37 + seed * 50.0 ), cos( uTime * 0.29 + seed * 80.0 ) ) * 0.9;
    p += ( right * q.x + up * ( q.y * 2.0 - 1.0 ) ) * size.x;
    strength *= smoothstep( 0.5, 0.7, uNight ) * pow( max( 0.0, sin( uTime * ( 0.9 + 0.8 * rnd( seed + 6.0 ) ) + seed * 90.0 ) ), 2.0 );
  } else {   // snow and leaves come down over the whole plot
    float high = uRoof + 3.0, leaf = step( 6.5, kind );
    vec2 where = vec2( rnd( turn + seed * 3.1 ), rnd( turn + seed * 7.7 + 2.0 ) );
    p = vec3( uPlot.x + where.x * uPlot.z, high * ( 1.0 - age ) , uPlot.y + where.y * uPlot.w );
    p.xz += vec2( sin( uTime * 0.9 + seed * 30.0 ), cos( uTime * 0.7 + seed * 50.0 ) ) * mix( 0.22, 0.6, leaf ) + vec2( 0.8, 0.2 ) * age;
    float a = leaf * ( uTime * 2.2 + seed * 30.0 );
    vec2 o = mat2( cos( a ), sin( a ), - sin( a ), cos( a ) ) * vec2( q.x, ( q.y * 2.0 - 1.0 ) * mix( 1.0, 0.35 + 0.65 * abs( sin( a * 1.3 ) ), leaf ) ) * size.x;
    p += right * o.x + up * o.y;
    strength *= smoothstep( 0.0, 0.1, age ) * smoothstep( 1.0, 0.95, age );
  }
  vQ = q;
  vI = vec4( kind, seed, strength * step( 7.9, uStage ), age );
  gl_Position = vI.z <= 0.0 ? vec4( 2.0, 2.0, 2.0, 1.0 ) : projectionMatrix * viewMatrix * vec4( p, 1.0 );
}`,
    fragmentShader: /* glsl */ `
uniform float uTime, uTag, uEmit, uNight;
uniform vec3 uAir;
varying vec2 vQ;
flat varying vec4 vI;
${SEEN}
float hash( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
float noise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( hash( i ), hash( i + vec2( 1, 0 ) ), f.x ), mix( hash( i + vec2( 0, 1 ) ), hash( i + vec2( 1, 1 ) ), f.x ), f.y );
}
float fbm( vec2 p ) { return noise( p ) * 0.55 + noise( p * 2.1 + 7.3 ) * 0.3 + noise( p * 4.3 + 3.1 ) * 0.15; }
vec4 flame( vec2 q, float seed ) {
  // the card is three times as wide as the fire: room for the glow around it
  float x = q.x * 3.0, y = ( q.y * 1.3 - 0.3 ) * 1.25, t = uTime + seed * 31.0;
  float h = max( y, 0.0 );
  x += ( fbm( vec2( x * 0.7 + seed * 9.0, y * 1.5 - t * 1.7 ) ) - 0.5 ) * 1.5 * h;                 // the whole tongue bends
  float lick = fbm( vec2( x * 2.3 + seed * 5.0, y * 1.9 - t * 2.6 ) );
  float tall = 0.62 + 0.38 * noise( vec2( t * 2.1, seed * 13.0 ) );
  float body = 1.0 - abs( x ) / ( 0.98 * pow( max( 0.0, 1.0 - h / tall ), 0.62 ) + 0.02 );
  float heat = body * 0.95 + ( lick - 0.52 ) * ( 0.5 + 2.1 * h );
  heat *= smoothstep( - 0.16, 0.04, y );
  float a = smoothstep( 0.02, 0.3, heat );
  vec3 c = mix( vec3( 0.85, 0.11, 0.006 ), vec3( 1.25, 0.36, 0.025 ), smoothstep( 0.1, 0.45, heat ) );
  c = mix( c, vec3( 1.5, 0.92, 0.2 ), smoothstep( 0.45, 1.0, heat * ( 1.15 - 0.6 * h ) ) );
  float beat = 0.75 + 0.5 * noise( vec2( t * 5.0, seed ) ), d = length( vec2( q.x * 1.05, ( q.y - 0.38 ) * 1.5 ) );
  float glow = pow( max( 0.0, 1.0 - d ), 2.2 ) * beat * ( 0.22 + 0.25 * uNight );
  return vec4( c * a + vec3( 0.9, 0.27, 0.04 ) * glow, min( 1.0, a * 0.7 + glow * 0.35 ) );
}
void main() {
  float kind = vI.x, seed = vI.y, k = vI.z;
  vec2 c = vec2( vQ.x, vQ.y * 2.0 - 1.0 );
  float r = dot( c, c );
  vec4 o;
  if ( kind < 0.5 ) o = flame( vQ, seed );
  else if ( kind < 1.5 ) {
    float a = smoothstep( 1.0, 0.0, r ) * smoothstep( 0.25, 0.75, fbm( c * 1.3 + seed * 90.0 + vI.w * 1.2 ) + 0.3 * ( 1.0 - r ) ) * 0.3 * k;
    o = vec4( uAir * 0.62 * a, a );
  } else if ( kind < 2.5 ) { float a = smoothstep( 1.0, 0.0, r ) * k; o = vec4( vec3( 1.6, 0.6, 0.08 ) * a, a ); }
  else if ( kind < 3.5 ) { float a = smoothstep( 1.0, 0.45, r ) * mix( 0.85, 0.66, vQ.y ) * k; o = vec4( 0.0, 0.0, 0.0, a ); }
  else if ( kind < 4.5 ) {   // a swallow: long narrow wings, forked tail
    float x = abs( vQ.x ), y = vQ.y, back = 0.72 - 0.42 * x * x;
    float wing = step( y, back ) * step( back - 0.26 * ( 1.0 - x ) - 0.02, y );
    float trunk = step( length( vec2( vQ.x * 7.0, ( y - 0.6 ) * 2.6 ) ), 1.0 ), tail = step( abs( x - ( 0.36 - y ) * 0.3 ), 0.045 ) * step( y, 0.4 );
    float a = max( wing, max( trunk, tail ) ) * k;
    // a stork is whiter than what else flies here, and black at the wing tips
    float white = step( 0.5, vI.w );
    o = vec4( uAir * mix( mix( vec3( 0.7, 0.7, 0.68 ), vec3( 1.05, 1.04, 1.0 ), white ), mix( vec3( 0.3, 0.31, 0.34 ), vec3( 0.06 ), white ), max( step( mix( 0.72, 0.55, white ), x ), tail * ( 1.0 - white ) ) ) * a, a );
  } else if ( kind < 5.5 ) {
    float x = abs( vQ.x ), y = vQ.y;
    float a = max( step( length( vec2( ( x - 0.5 ) * 2.0, ( y - 0.66 ) * 3.2 ) ), 1.0 ), step( length( vec2( ( x - 0.36 ) * 2.9, ( y - 0.3 ) * 3.8 ) ), 1.0 ) );
    vec3 wing = seed < 0.35 ? vec3( 0.9, 0.86, 0.72 ) : seed < 0.7 ? vec3( 0.92, 0.5, 0.08 ) : vec3( 0.95, 0.78, 0.16 );
    wing *= 1.0 - 0.75 * step( 0.72, length( vec2( ( x - 0.5 ) * 2.0, ( y - 0.66 ) * 3.2 ) ) ) * step( 0.5, y );
    a = max( a, step( x, 0.05 ) * step( abs( y - 0.5 ), 0.3 ) ) * k;
    o = vec4( uAir * wing * step( 0.05, x ) * a * 0.8, a );
  } else if ( kind < 6.5 ) { float a = smoothstep( 1.0, 0.2, r ) * 0.85 * k; o = vec4( uAir * 0.95 * a, a ); }
  else if ( kind > 8.5 ) {
    float a = smoothstep( 1.0, 0.1, abs( vQ.x ) ) * vQ.y * vQ.y * k;
    vec3 fire = seed < 0.28 ? vec3( 1.7, 0.85, 0.2 ) : seed < 0.5 ? vec3( 1.8, 0.22, 0.16 ) : seed < 0.7 ? vec3( 0.3, 1.5, 0.45 ) : vec3( 0.35, 0.7, 2.0 );
    o = vec4( mix( fire, vec3( 1.7, 1.6, 1.4 ), smoothstep( 0.8, 1.0, vQ.y ) * 0.6 ) * a * 1.4, a );
  } else if ( kind > 7.5 ) { float a = ( smoothstep( 1.0, 0.0, r ) * 0.35 + smoothstep( 0.12, 0.0, r ) ) * k; o = vec4( vec3( 1.1, 1.35, 0.25 ) * a, a ); }
  else {
    float a = step( abs( c.x ), 0.62 * ( 1.0 - c.y * c.y ) ) * k;
    o = vec4( uAir * mix( vec3( 0.55, 0.2, 0.04 ), vec3( 0.66, 0.43, 0.07 ), fract( seed * 7.0 ) ) * a, a );
  }
  o.rgb *= uEmit;
  if ( uTag < 0.5 ) {
    vec2 px = 1.0 / vec2( textureSize( tDepth, 0 ) );
    o *= uberSeen( gl_FragCoord.xy * px, 0.045 );
  }
  if ( o.a < 0.002 ) discard;
  gl_FragColor = o;
}`,
  });
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute(
    'position',
    new Float32BufferAttribute([-1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 1, 0, 0, 1, 0, 1, 1, 0], 3),
  );
  geometry.setIndex([0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4]);
  geometry.instanceCount = 0;
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.layers.enable(MOVING);
  mesh.renderOrder = 2;
  return { mesh, geometry, material };
}

export class Fx {
  readonly mesh: Mesh;
  private readonly u: UberUniforms;
  private readonly own: ReturnType<typeof createFx>;
  private walkers = 0;
  constructor(u: UberUniforms) {
    this.u = u;
    this.own = createFx(u);
    this.mesh = this.own.mesh;
  }
  /** anything here that can be seen moving? */
  get any(): boolean {
    return this.own.geometry.instanceCount > 0;
  }

  /** @param walkers how many need a shadow of their own; they come first in the list */
  set(
    list: readonly KitPlacement[],
    o: { house: Box3; plot: Box3; season: SeasonId; walkers: number; box(part: string): Box3 | null },
  ) {
    const at: number[] = [],
      form: number[] = [];
    const add = (kind: number, p: V3, wide: number, high: number, seed: number, rate = 1) => {
      at.push(p[0], p[1], p[2], kind);
      form.push(wide, high, seed, rate);
    };
    const { u } = this,
      { house, plot, season } = o,
      turn = new Quaternion(),
      up = new Vector3(0, 1, 0),
      m = new Matrix4(),
      v = new Vector3();
    this.walkers = o.walkers;
    for (let i = 0; i < o.walkers; i++) add(KIND.shadow, [0, -9, 0], 0, 0, 0);
    const smoke = (p: V3, wide: number, high: number, n: number, rate: number) => {
      for (let i = 0; i < n; i++) add(KIND.smoke, p, wide, high, (i / n + ((p[0] * 3.7 + 50) % 1)) / 17, rate);
    };
    const met = gardenFinds(
      list.map(k => k.part),
      season,
    );
    let lit = 0,
      chimneys = 0,
      flowers = 0;
    for (const k of list) {
      const own = ((Math.abs(k.x * 12.9898 + k.z * 78.233) * 43.7) % 1) + 0.001;
      const place = (q: V3): V3 =>
        v
          .set(...q)
          .applyMatrix4(
            m.compose(new Vector3(k.x, k.y, k.z), turn.setFromAxisAngle(up, k.rotY), new Vector3(k.sx, k.sy, k.sz)),
          )
          .toArray();
      const f = FIRES[k.part];
      if (f) {
        const p = place(f.at);
        for (let i = 0; i < 3; i++) {
          const a = i * 2.1 + own * 6,
            r = i ? f.wide * 0.42 : 0,
            s = i ? 0.62 : 1;
          add(
            KIND.flame,
            [p[0] + Math.cos(a) * r, p[1], p[2] + Math.sin(a) * r * 0.5],
            f.wide * 1.8 * s,
            f.high * 1.25 * s,
            (own + i * 0.31) % 1,
          );
        }
        for (let i = 0; i < 9; i++) add(KIND.spark, p, 0.007, f.high * 2.4, (own + i * 0.137) % 1, 0.55);
        if (f.smoke) smoke(place(f.smoke), 0.12, 2.1, 14, 0.15);
        // the bread steams in front of the oven
        if (met.has('bread') && k.part !== 'crt_hearth_open' && f.smoke)
          smoke([p[0], p[1] + f.high, p[2]], 0.1, 1.1, 8, 0.24);
        if (lit < LIT) {
          u.uFire.value[lit].set(p[0], p[1] + f.high * 0.45, p[2], 1);
          u.uFireDir.value[lit++].set(Math.sin(k.rotY), 0, Math.cos(k.rotY), f.front ? 1 : 0);
        }
      }
      if (k.part.startsWith('roof_chimney') && chimneys++ % 3 === 0 && chimneys < 6) {
        const b = o.box(k.part);
        if (b)
          smoke(place([(b.min[0] + b.max[0]) / 2, b.max[1] * 0.94, (b.min[2] + b.max[2]) / 2]), 0.19, 3.6, 20, 0.1);
      }
      const busy = met.has('bees');
      if (FLOWERS.test(k.part) && flowers < (busy ? 14 : 6) && (season === 'summer' || season === 'spring')) {
        const b = o.box(k.part);
        if (b && (flowers++ % 2 === 0 || busy))
          add(KIND.butterfly, [k.x, k.y, k.z], 0.045, Math.min(1.7, b.max[1] * 0.8 + 0.2), own);
      }
      if (busy && k.part === 'crt_beehive')
        for (let i = 0; i < 9; i++) add(KIND.butterfly, [k.x, k.y, k.z], 0.03, 0.5 + 0.12 * i, 0.72 + i * 0.037);
      if (met.has('tea') && k.part === 'crt_cay_set') {
        const b = o.box(k.part);
        if (b) smoke(place([0, b.max[1] * 0.9, 0]), 0.028, 0.5, 9, 0.3);
      }
    }
    for (let i = lit; i < LIT; i++) u.uFire.value[i].w = 0;
    // trees and water bring the whole flock
    for (let i = 0; i < (met.has('birds') ? 15 : 6); i++)
      add(KIND.bird, [0, 0, 0], 0.3, 4.2 + (i % 7) * 0.55, (0.071 + i * 0.163) % 1, 0.42 + 0.05 * (i % 3));
    if (met.has('stork')) add(KIND.bird, [0, 0, 0], 1.05, 6.5, 0.41, 0.2);
    if (met.has('fireflies')) for (let i = 0; i < 64; i++) add(KIND.firefly, [0, 0, 0], 0.095, 1, (i * 0.61803) % 1);
    if (met.has('fireworks'))
      for (let shot = 0; shot < 4; shot++)
        for (let i = 0; i < 70; i++)
          add(
            KIND.firework,
            [shot, 1 - (2 * (i + 0.5)) / 70, i * 2.39996],
            0.066,
            2.6 + 0.4 * shot,
            (i * 0.61803) % 1,
            0.24 + 0.03 * ((shot * 2) % 5),
          );
    const big = met.has('snow') ? 1.55 : 1;
    if (season === 'winter')
      for (let i = 0; i < 340 * big; i++)
        add(
          KIND.snow,
          [0, 0, 0],
          (0.022 + 0.018 * ((i * 0.618) % 1)) * big,
          1,
          (i * 0.61803) % 1,
          0.085 + 0.04 * ((i * 0.37) % 1),
        );
    if (season === 'autumn')
      for (let i = 0; i < 26; i++)
        add(KIND.leaf, [0, 0, 0], 0.075, 1, (i * 0.61803) % 1, 0.1 + 0.05 * ((i * 0.37) % 1));
    u.uPlot.value.set(plot.min[0], plot.min[2], plot.max[0] - plot.min[0], plot.max[2] - plot.min[2]);
    u.uRoof.value = house.max[1];

    const g = this.own.geometry,
      n = at.length / 4;
    if ((g.getAttribute('iAt')?.count ?? 0) < n) {
      // attributes cannot grow: a new pair, with some room
      g.dispose();
      for (const name of ['iAt', 'iForm'])
        g.setAttribute(
          name,
          new InstancedBufferAttribute(new Float32Array((n + 64) * 4), 4).setUsage(DynamicDrawUsage),
        );
    }
    for (const [name, from] of [
      ['iAt', at],
      ['iForm', form],
    ] as const) {
      const a = g.getAttribute(name) as InstancedBufferAttribute;
      a.array.set(from);
      a.needsUpdate = true;
    }
    g.instanceCount = n;
  }
  /** the shadow of walker i */
  shade(i: number, at: V3, heading: number, body: Body) {
    if (i >= this.walkers) return;
    const { iAt, iForm } = this.own.geometry.attributes as Record<string, InstancedBufferAttribute>;
    iAt.setXYZ(i, ...at);
    iForm.setXYZW(i, body.wide, body.high, heading, body.long);
    iAt.needsUpdate = iForm.needsUpdate = true;
  }
  /** colour of what floats in the light of this hour */
  setLight(sun: Color, sunI: number, sky: Color, skyI: number) {
    this.u.uAir.value
      .copy(sun)
      .multiplyScalar(sunI * 0.13)
      .add(new Color().copy(sky).multiplyScalar(skyI * 0.3));
  }
  dispose() {
    this.own.geometry.dispose();
    this.own.material.dispose();
  }
}
