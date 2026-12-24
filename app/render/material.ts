// The one surface material ("uber"): scanned textures from an array, tint per vertex and per instance, seasons, snow,
// windows that glow at night, build stages. A Lambert material of three r188 with patched shader chunks, plus a small
// gloss term. tests/render/material.test.ts fails when a patched chunk disappears in a three.js update.
import {
  Color,
  DoubleSide,
  FrontSide,
  MeshDepthMaterial,
  MeshLambertMaterial,
  ShaderMaterial,
  type Side,
  type Texture,
  Vector2,
  Vector3,
  Vector4,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { FLAG } from '../core/model.ts';
import type { TextureLibrary } from './textures.ts';

/** live frames: the four samples of a pixel cover part of it, or (without them) all or nothing */
/** camera layers for the pictures that show only this (pipeline.ts) */
export const MOVING = 1,
  LEAVES = 2;
/** fires whose light falls on what stands around them */
export const LIT = 4;
/** in the alpha of a kit instance, beside the stage: under a roof | walks about. Its fraction is the place in the step */
export const SHELTERED = 16,
  WALKS = 32;
export const CUT_COVERAGE = -1,
  CUT_HARD = -2;

/** `moves`: kit parts with joints (joints.ts) */
export type UberKind = 'surface' | 'kit' | 'moves' | 'leaf';
/** what the alpha of a moving part says: it stands alone in its picture, or 1, or 1 and "take this one, not the still" */
export const TAG_ALONE = 0,
  TAG_PLAIN = 1,
  TAG_LIVE = 2;

export function createUniforms(tex: TextureLibrary) {
  return {
    ...tex.uniforms,
    /** 0..8: stage s is complete when uStage >= s + 1 */
    uStage: { value: 8 },
    uDrop: { value: 0.9 },
    /** x = stage that bounces after a change, y = amount in metres */
    uPop: { value: new Vector2(-1, 0) },
    uSnow: { value: 0 },
    uWet: { value: 0 },
    uNight: { value: 0 },
    /** deciduous leaves vary between two season colours; 0 = bare trees */
    uLeafA: { value: new Color(1, 1, 1) },
    uLeafB: { value: new Color(1, 1, 1) },
    uLeafOn: { value: 1 },
    /** how leaf cards are cut: 0..1 = this sample's share of a still picture, CUT_COVERAGE, CUT_HARD */
    uCut: { value: CUT_COVERAGE },
    uBloom: { value: 0 },
    uGrass: { value: new Color(1, 1, 1) },
    uGlow: { value: new Color(0xffb460) },
    uSkyTop: { value: new Color(0x5a86b8) },
    uSkyHorizon: { value: new Color(0xcfd8dc) },
    uGround: { value: new Color(0x55483a) },
    uSunDir: { value: new Vector3(0, 1, 0) },
    /** 1 = irregular materials show shuffled pieces of their scan, 0 = plain repeats (weak devices) */
    uShuffle: { value: 1 },
    /** emissive parts count once while the still picture is averaged */
    uEmit: { value: 1 },
    /** seconds; stands still with the picture */
    uTime: { value: 0 },
    /** 0..1: how much the animals and cloths move, and the leaves in the wind */
    uLife: { value: 0 },
    uSway: { value: 0 },
    uTag: { value: TAG_PLAIN },
    /** the alpha of leaves in a still picture: 2 marks what the wind may shift */
    uLeafTag: { value: 1 },
    /** depth of the finished still picture, and the near and far plane it was drawn with */
    tDepth: { value: null as Texture | null },
    uRange: { value: new Vector2(0.1, 100) },
    /** 1 = those who walk leave no shadow in the maps: they are somewhere else soon (fx.ts draws one) */
    uFree: { value: 0 },
    /** part of the usual step between texels: a still averages many samples, so it can show finer ones */
    uFine: { value: 1 },
    /** 1 = close stones and joints stand out in depth */
    uDeep: { value: 0 },
    /** place and strength of a fire | where its opening looks, 1 = only there */
    uFire: { value: Array.from({ length: LIT }, () => new Vector4(0, 0, 0, 0)) },
    uFireDir: { value: Array.from({ length: LIT }, () => new Vector4(0, 0, 1, 0)) },
    /** light on smoke, snow and birds */
    uAir: { value: new Color(1, 1, 1) },
    /** the plot (west, north, width, depth) and the height of the house: where things fly */
    uPlot: { value: new Vector4(-5, -5, 10, 10) },
    uRoof: { value: 6 },
  };
}
export type UberUniforms = ReturnType<typeof createUniforms>;

function replace(src: string, chunk: string, code: string): string {
  const tag = `#include <${chunk}>`;
  if (!src.includes(tag)) throw new Error(`material: chunk <${chunk}> not found (three.js changed?)`);
  return src.replace(tag, code);
}
const after = (src: string, chunk: string, code: string) => replace(src, chunk, `#include <${chunk}>\n${code}`);

// Vertex data (core/contracts.ts SurfaceBuffers): color = sqrt(linear tint * AO), a = tint mask;
// aData = layer, flags, build stage (surface) | sway (kit), random. Per kit instance: rgb = linear tint, a = stage + SHELTERED + WALKS + step + 64 * number.
const VERT_DATA = /* glsl */ `
attribute vec4 aData;
uniform float uStage, uDrop, uLeafOn, uBloom;
uniform vec2 uPop;
vec4 uberInstance() {
  #ifdef USE_BATCHING_COLOR
    return getBatchingColor( getIndirectIndex( gl_DrawID ) );
  #else
    return vec4( 1.0, 1.0, 1.0, aData.z );
  #endif
}
#ifdef USE_BATCHING
// a number of its own for every instance: from its place, or given when it walks about
float uberOwn() {
  float a = uberInstance().a;
  return mod( a, 64.0 ) >= ${WALKS}.0 ? floor( a / 64.0 ) / 8.0 + 0.06 : fract( sin( dot( getBatchingMatrix( getIndirectIndex( gl_DrawID ) )[ 3 ].xz, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
}
#endif
`;
/** build stages: hidden geometry collapses to a point (no discard, early depth test stays) */
const VERT_STAGE = /* glsl */ `
{
  int uberF = int( aData.y + 0.5 );
  float uberS = floor( mod( uberInstance().a, 16.0 ) );
  float uberT = clamp( uStage - uberS, 0.0, 1.0 ), uberK = 1.0 - uberT;
  transformed.y += uberK * uberK * uDrop;
  if ( abs( uberS - uPop.x ) < 0.5 ) transformed.y += uPop.y * ( 0.35 + 0.1 * position.y );
  bool uberGone = uberT <= 0.0
    || ( ( uberF & ${FLAG.leaves} ) != 0 && uLeafOn < 0.5 ) || ( ( uberF & ${FLAG.bloom} ) != 0 && uBloom < 0.5 );
  if ( uberGone ) transformed = vec3( 0.0 );
}
`;

/** parts with joints: every vertex turns about its own point (joints.ts) */
const SWING_PARS = /* glsl */ `
attribute vec4 aPivot, aSwing;
uniform float uTime, uLife;
float uberRnd( float n ) { return fract( sin( n * 91.3458 ) * 47453.5453 ) * 2.0 - 1.0; }
float uberSwing( float own, float gait ) {
  if ( aSwing.w > 4.5 ) return gait > 0.0 ? sin( ( gait + ( length( aSwing.xyz ) - 1.0 ) * 0.5 ) * 6.2832 ) : 0.0;   // a leg
  float rate = length( aSwing.xyz ), t = uTime * rate + own * 7.0, at = floor( t ), f = fract( t );
  if ( aSwing.w < 0.5 ) return sin( t * 6.2832 ) * ( 0.3 + 0.7 * smoothstep( 0.0, 0.5, sin( uTime * 0.55 + own * 19.0 ) + 0.55 ) );   // a tail: now and then harder
  if ( aSwing.w < 1.5 ) return mix( uberRnd( at + own ), uberRnd( at + 1.0 + own ), smoothstep( 0.0, 0.2, f ) );   // looks there, then somewhere else
  if ( aSwing.w < 2.5 ) return ( gait > 0.0 ? 0.0 : 1.0 ) * step( -0.3, uberRnd( at + own ) ) * smoothstep( 0.0, 0.1, f ) * smoothstep( 0.62, 0.5, f ) * ( 0.8 + 0.2 * sin( f * 62.0 ) );
  if ( aSwing.w < 3.5 ) return sin( t * 6.2832 ) * 0.7 + sin( t * 2.3 + 1.0 ) * 0.3;
  float w = t * 6.2832 - position.x * 3.4;   // a wave that runs through the cloth
  return ( sin( w ) * 0.7 + sin( w * 1.9 + 0.7 ) * 0.3 ) * ( 0.7 + 0.3 * sin( uTime * 0.37 + own * 5.0 ) );
}
vec3 uberTurn( vec3 v, float a ) {
  vec3 k = normalize( aSwing.xyz );
  return v * cos( a ) + cross( k, v ) * sin( a ) + k * dot( k, v ) * ( 1.0 - cos( a ) );
}
`;
/** Coats: animals have plain colours, so from close by thin strands that run back and down are drawn on them. vHair = the
 *  place on the part, so the coat moves along; strands finer than a pixel fade out. */
const HAIR = /* glsl */ `
varying vec3 vHair;
float hairRnd( vec3 p ) { p = fract( p * 0.3183099 + vec3( 0.71, 0.113, 0.419 ) ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float hairNoise( vec3 x ) {
  vec3 i = floor( x ), f = fract( x );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( hairRnd( i ), hairRnd( i + vec3( 1, 0, 0 ) ), f.x ), mix( hairRnd( i + vec3( 0, 1, 0 ) ), hairRnd( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
    mix( mix( hairRnd( i + vec3( 0, 0, 1 ) ), hairRnd( i + vec3( 1, 0, 1 ) ), f.x ), mix( hairRnd( i + vec3( 0, 1, 1 ) ), hairRnd( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
float uberHair() {
  vec3 p = vHair + 0.012 * vec3( sin( vHair.z * 23.0 + vHair.y * 17.0 ), sin( vHair.x * 29.0 + vHair.z * 19.0 ), 0.0 );
  vec3 q = vec3( p.x, p.y * 0.83 - p.z * 0.55, p.y * 0.55 + p.z * 0.83 ) + 8.0;   // z runs along the strands
  float wide = max( length( dFdx( vHair ) ), length( dFdy( vHair ) ) );
  return ( hairNoise( q * vec3( 420.0, 420.0, 34.0 ) ) - 0.5 ) * smoothstep( 0.0024, 0.0007, wide )
    + ( hairNoise( q * vec3( 120.0, 120.0, 15.0 ) ) - 0.5 ) * 0.8 * smoothstep( 0.008, 0.002, wide );
}
`;
/** is something of the still picture in front? Metres of slack for what stands on or in it */
export const SEEN = /* glsl */ `
uniform sampler2D tDepth;
uniform vec2 uRange;
float uberFar( float d ) { return uRange.x * uRange.y / ( uRange.y - d * ( uRange.y - uRange.x ) ); }
float uberSeen( vec2 at, float slack ) { return step( uberFar( gl_FragCoord.z ) - slack, uberFar( texture2D( tDepth, at ).r ) ); }
`;

const FRAG_PARS = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray uTexA, uTexN;
uniform float uSnow, uWet, uNight, uEmit, uTexSize, uShuffle, uFine, uDeep;
uniform vec4 uFire[ ${LIT} ], uFireDir[ ${LIT} ];
uniform vec3 uGlow, uSkyTop, uSkyHorizon, uGround;
flat varying vec4 vInfo;    // flags, random, shelter, own colours
flat varying vec4 vL0;      // slot, gain, snow, gloss
flat varying vec2 vL1;      // normal strength, fade
flat varying vec4 vL2;      // close by: slot, finer by, strength, gain
flat varying float vDeep;   // height of the relief, metres
varying vec2 vTuv;
varying vec3 vWorld;
float gGloss = 0.0, gLeaf = 0.0;
float uberHash( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
// tangent frame from derivatives, so no tangent attribute is needed
vec3 uberPerturb( vec3 eyePos, vec3 N, vec2 uv, vec2 m ) {
  vec3 q0 = dFdx( eyePos ), q1 = dFdy( eyePos );
  vec2 st0 = dFdx( uv ), st1 = dFdy( uv );
  vec3 q1p = cross( q1, N ), q0p = cross( N, q0 );
  vec3 T = q1p * st0.x + q0p * st1.x, B = q1p * st0.y + q0p * st1.y;
  float det = max( dot( T, T ), dot( B, B ) );
  float s = det == 0.0 ? 0.0 : inversesqrt( det );
  return normalize( T * ( m.x * s ) + B * ( m.y * s ) + N * sqrt( max( 0.05, 1.0 - dot( m, m ) ) ) );
}
// Irregular materials: every corner of a triangle lattice shows another piece of the scan. Where pieces meet the
// higher stone wins (texN.b), so no stone is cut or blurred. Most pixels need one sample only.
void uberSurface( vec2 uv, vec2 dx, vec2 dy, float pieces, out vec3 a, out vec3 n ) {
  if ( pieces < 0.5 ) {
    a = textureGrad( uTexA, vec3( uv, vL0.x ), dx, dy ).rgb; n = textureGrad( uTexN, vec3( uv, vL0.x ), dx, dy ).xyz;
    return;
  }
  vec2 st = mat2( 1.0, 0.0, -0.57735027, 1.15470054 ) * uv * pieces, cell = floor( st ), f = st - cell;
  float s = step( 1.0, f.x + f.y ), s2 = 2.0 * s - 1.0;
  vec3 w = vec3( ( f.x + f.y - 1.0 ) * s2, s - f.y * s2, s - f.x * s2 ), h = vec3( -9.0 );
  vec2 v[ 3 ] = vec2[ 3 ]( cell + s, cell + vec2( s, 1.0 - s ), cell + vec2( 1.0 - s, s ) );
  vec3 ca[ 3 ] = vec3[ 3 ]( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) ), cn[ 3 ] = vec3[ 3 ]( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
  float top = max( w.x, max( w.y, w.z ) );
  for ( int i = 0; i < 3; i ++ ) if ( top - w[ i ] < 0.3 ) {
    vec3 at = vec3( uv + vec2( uberHash( v[ i ] ), uberHash( v[ i ].yx + 17.3 ) ), vL0.x );
    ca[ i ] = textureGrad( uTexA, at, dx, dy ).rgb; cn[ i ] = textureGrad( uTexN, at, dx, dy ).xyz;
    h[ i ] = w[ i ] * 4.0 + cn[ i ].b;
  }
  vec3 b = max( h - max( h.x, max( h.y, h.z ) ) + 0.18, 0.0 );
  b /= b.x + b.y + b.z;
  a = ca[ 0 ] * b.x + ca[ 1 ] * b.y + ca[ 2 ] * b.z; n = cn[ 0 ] * b.x + cn[ 1 ] * b.y + cn[ 2 ] * b.z;
}
// close by a stone stands out of its joint: the look-up slides along the line of sight by the height it meets
vec2 uberParallax( vec2 uv, vec2 dx, vec2 dy, vec3 eyePos, vec3 N, float pieces ) {
  vec3 q0 = dFdx( eyePos ), q1 = dFdy( eyePos ), V = normalize( - eyePos );
  float det = dot( N, cross( q0, q1 ) ), nv = max( dot( N, V ), 0.35 );
  if ( abs( det ) < 1e-12 ) return uv;
  vec3 gu = ( cross( q1, N ) * dx.x + cross( N, q0 ) * dy.x ) / det, gv = ( cross( q1, N ) * dx.y + cross( N, q0 ) * dy.y ) / det;
  vec3 P = ( V - N * dot( N, V ) ) / nv, a, n;
  vec2 slide = vec2( dot( P, gu ), dot( P, gv ) ) * vDeep;
  uberSurface( uv, dx, dy, pieces, a, n );
  return uv + slide * ( n.b - 0.7 );
}
vec3 uberSky( vec3 R ) {
  vec3 up = mix( uSkyHorizon, uSkyTop, smoothstep( 0.0, 0.75, R.y ) );
  return mix( up, uGround, smoothstep( 0.02, -0.25, R.y ) );
}
#ifdef UBER_LEAF
uniform float uCut, uLeafTag;
float gFar = 0.0;
float uberAlpha() {
  vec2 px = vTuv * uTexSize, dx = dFdx( px ), dy = dFdy( px );
  float lod = max( 0.0, 0.5 * log2( min( dot( dx, dx ), dot( dy, dy ) ) ) - 1.0 );
  gFar = smoothstep( 0.0, 2.0, lod );
  // one level sharper than usual: the still picture averages many samples, and the air between the leaves has to stay open
  float a = texture( uTexN, vec3( vTuv, vL0.x ), - 1.0 ).b * ( 1.0 + lod * 0.1 );   // small mips keep some of their coverage
  return mix( 1.0, a, step( 0.01, vL1.y ) );
}
#endif
`;

const LIGHT = /* glsl */ `
void RE_Direct_Uber( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  float ndl = dot( geometryNormal, directLight.direction );
  // leaves: soft wrap plus light that shines through
  float lit = mix( saturate( ndl ), 0.78 * saturate( ndl * 0.6 + 0.4 ), gLeaf );
  vec3 irradiance = lit * directLight.color;
  reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
  if ( gGloss > 0.0 ) {
    float e = exp2( 2.0 + 8.0 * gGloss );
    float h = saturate( dot( geometryNormal, normalize( directLight.direction + geometryViewDir ) ) );
    reflectedLight.directSpecular += saturate( ndl ) * directLight.color * pow( h, e ) * ( e + 8.0 ) * ( 0.04 / 25.13 ) * ( 0.3 + 0.7 * gGloss );
  }
}
#undef RE_Direct
#define RE_Direct RE_Direct_Uber
`;

function patch(shader: WebGLProgramParametersWithUniforms, u: UberUniforms, kind: UberKind) {
  Object.assign(shader.uniforms, u);
  let v = shader.vertexShader;
  v = after(
    v,
    'common',
    `
    attribute vec2 aUv;
    uniform vec4 uL0[ 32 ];
    uniform vec4 uL1[ 32 ];
    uniform vec4 uL2[ 32 ];
    uniform float uDepth[ 32 ];
    uniform vec3 uLeafA, uLeafB, uGrass;
    flat varying vec4 vInfo; flat varying vec4 vL0; flat varying vec2 vL1; flat varying vec4 vL2; flat varying float vDeep;
    varying vec2 vTuv; varying vec3 vWorld;`,
  );
  v = after(v, 'batching_pars_vertex', VERT_DATA);
  v = replace(v, 'color_vertex', '');
  v = after(
    v,
    'batching_vertex',
    `
    {
      vec4 inst = uberInstance();
      int f = int( aData.y + 0.5 ), layer = int( aData.x + 0.5 );
      float rnd = aData.w / 255.0, shelter = step( 15.5, mod( inst.a, 32.0 ) );
      #ifdef USE_BATCHING
        float own = uberOwn();
      #else
        float own = 0.0;
      #endif
      if ( ( f & ${FLAG.sheltered} ) != 0 ) shelter = 1.0;
      vec3 c = color.rgb * color.rgb * mix( vec3( 1.0 ), inst.rgb, color.a );
      if ( ( f & ${FLAG.leaves} ) != 0 ) c *= mix( uLeafA, uLeafB, fract( rnd * 0.55 + own * 0.6 ) );
      if ( ( f & ${FLAG.grass} ) != 0 ) c *= uGrass;
      vec4 a = uL0[ layer ], b = uL1[ layer ];
      if ( b.w < 0.5 ) c *= 0.93 + 0.14 * fract( rnd * 7.31 + own * 3.17 );   // no two stones or boards alike
      vColor = vec4( c, 1.0 );
      // all panes of one window share a value: same curtains, same lamp
      vInfo = vec4( aData.y, ( f & ${FLAG.glass} ) != 0 ? own : fract( rnd + own ), shelter, b.w );
      vL0 = vec4( a.y, a.z, a.w, b.x );
      vL1 = b.yz;
      vL2 = uL2[ layer ];
      vDeep = uDepth[ layer ];
      bool atlas = ( f & ${FLAG.glass} ) != 0 || b.w > 0.5;
      vTuv = aUv * ( ( f & ${FLAG.glass} ) != 0 ? 1.0 : a.x ) + ( atlas ? vec2( 0.0 ) : vec2( fract( rnd * 13.7 + own ), fract( rnd * 5.3 + own * 2.0 ) ) );
    }`,
  );
  if (kind === 'moves') {
    v = after(v, 'common', `${SWING_PARS}varying vec3 vHair;`);
    v = after(
      v,
      'beginnormal_vertex',
      `
      float uberA = 0.0;
      if ( aPivot.w > 0.0 && uLife > 0.0 ) {
        uberA = aPivot.w * uLife * uberSwing( uberOwn(), fract( uberInstance().a ) );
        objectNormal = uberTurn( objectNormal, uberA );
      }`,
    );
  }
  const turn =
    'vHair = position; if ( uberA != 0.0 ) transformed = aPivot.xyz + uberTurn( transformed - aPivot.xyz, uberA );';
  v = after(v, 'begin_vertex', (kind === 'moves' ? turn : '') + VERT_STAGE);
  v = after(
    v,
    'project_vertex',
    `
    {
      vec4 p = vec4( transformed, 1.0 );
      #ifdef USE_BATCHING
        p = batchingMatrix * p;
      #endif
      vWorld = ( modelMatrix * p ).xyz;
    }`,
  );
  shader.vertexShader = v;

  let f = shader.fragmentShader;
  f = after(f, 'common', `uniform float uTime;${FRAG_PARS}`);
  f = after(f, 'lights_lambert_pars_fragment', LIGHT);
  f = replace(
    f,
    'map_fragment',
    `
    int uberF = int( vInfo.x + 0.5 );
    bool isGlass = ( uberF & ${FLAG.glass} ) != 0;
    float fade = isGlass ? 0.0 : vL1.y;
    vec3 texA, texN;
    vec2 at = vTuv, tdx = dFdx( vTuv ), tdy = dFdy( vTuv );
    float texel = max( length( tdx ), length( tdy ) ) * uTexSize;   // texels under a pixel
    #ifndef UBER_LEAF
      if ( uDeep > 0.5 && vDeep > 0.0 && ! isGlass && texel < 2.6 ) at = mix( at, uberParallax( at, tdx, tdy, - vViewPosition, normalize( vNormal ), - vInfo.w * uShuffle ), smoothstep( 2.6, 1.4, texel ) );
    #endif
    uberSurface( at, tdx * uFine, tdy * uFine, - vInfo.w * uShuffle, texA, texN );
    texA *= vL0.y;
    #ifndef UBER_LEAF
      // close by: the grain of the stuff itself, from a scan laid on much finer
      if ( vL2.z > 0.0 && ! isGlass && texel * vL2.y < 7.0 ) {
        vec3 fine = vec3( at * vL2.y + 0.31, vL2.x );
        vec2 fx = tdx * vL2.y * uFine, fy = tdy * vL2.y * uFine;
        float k = vL2.z * smoothstep( 7.0, 2.5, texel * vL2.y );
        vec3 own = textureGrad( uTexA, fine, fx, fy ).rgb * vL2.w, bump = textureGrad( uTexN, fine, fx, fy ).xyz;
        texA *= mix( 1.0, clamp( dot( own, vec3( 0.34, 0.45, 0.21 ) ), 0.35, 1.8 ), k );
        texN.xy += ( bump.xy - 0.5 ) * k * 0.9;
        texN.b *= mix( 1.0, 0.45 + 0.7 * bump.b, k );
      }
    #endif
    #ifdef UBER_LEAF
      texA = texture( uTexA, vec3( vTuv, vL0.x ), - 1.0 ).rgb * vL0.y;
      diffuseColor.a = uberAlpha();
      gLeaf = 1.0;
      texN.b = 1.0;
      diffuseColor.rgb *= mix( vec3( 0.25, 0.32, 0.12 ), texA, fade );
    #else
      // broad tone drift taken from the scan itself: breaks up repeats
      float drift = mix( 1.0, texture( uTexA, vec3( vTuv * 0.093 + 0.37, vL0.x ), 3.5 ).g * vL0.y, 0.3 * ( 1.0 - max( vInfo.w, 0.0 ) ) );
      diffuseColor.rgb *= mix( vec3( 1.0 ), texA * drift, fade );
      gGloss = vL0.w;
      #ifdef UBER_MOVES
        if ( uShuffle > 0.5 && vL1.y == 0.0 && ( uberF & ${FLAG.water} ) == 0 ) diffuseColor.rgb *= 1.0 + 0.55 * uberHair();
      #endif
    #endif
    float cavity = mix( 1.0, texN.b, fade );
    diffuseColor.rgb *= mix( 0.48, 1.04, cavity );`,
  );
  if (kind === 'leaf')
    f = replace(
      f,
      'alphatest_fragment',
      `
    // near: a sharp edge. Far away a pixel holds many needles and gaps, so it is covered in part: a still picture lets
    // every sample decide anew, which averages to the right share
    diffuseColor.a = clamp( ( diffuseColor.a - 0.5 ) / mix( max( fwidth( diffuseColor.a ), 0.001 ), 1.0, gFar ) + 0.5, 0.0, 1.0 );
    float cut = uCut >= 0.0 ? 0.01 + 0.98 * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) + uCut ) : uCut < -1.5 ? 0.5 : 0.02;
    if ( diffuseColor.a < cut ) discard;
    if ( uCut != ${CUT_COVERAGE.toFixed(1)} ) diffuseColor.a = uLeafTag;`,
    );
  f = after(
    f,
    'normal_fragment_maps',
    `
    #ifdef UBER_LEAF
      normal *= faceDirection;   // both sides of a card are lit by the normal of the crown: undo the turn
    #else
      if ( ! isGlass ) normal = uberPerturb( - vViewPosition, normal, vTuv, ( texN.xy * 2.0 - 1.0 ) * vL1.x * fade );
    #endif
    vec3 nW = transformNormalByInverseViewMatrix( normal, viewMatrix );
    float open = 1.0 - vInfo.z;
    // rain darkens and polishes what looks up, snow covers it
    float wet = uWet * open * smoothstep( -0.2, 0.7, nW.y );
    diffuseColor.rgb *= 1.0 - 0.38 * wet;
    gGloss = min( 0.85, gGloss + 0.35 * wet );
    float snow = isGlass || ( uberF & ${FLAG.water} ) != 0 ? 0.0 : uSnow * open * smoothstep( 0.42, 0.72, nW.y + ( cavity - 0.6 ) * 0.25 + 0.35 * ( vL0.z - 0.5 ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.86, 0.89, 0.93 ), snow );
    gGloss *= 1.0 - snow;`,
  );
  f = after(
    f,
    'emissivemap_fragment',
    `
    if ( isGlass ) {
      // uv runs 0..1 over the whole window: a dim room, lace curtains, sky reflection, lamp light at night
      vec3 V = normalize( vWorld - cameraPosition );
      vec3 Nw = normalize( nW + 0.012 * vec3( sin( vWorld.y * 9.0 + vWorld.x * 3.0 ), 0.0, sin( vWorld.y * 7.0 + vWorld.z * 4.0 ) ) );
      vec3 R = reflect( V, Nw );
      float F = 0.05 + 0.95 * pow( 1.0 - saturate( abs( dot( V, Nw ) ) ), 5.0 );
      float id = vInfo.y, x = abs( vTuv.x - 0.5 ) * 2.0, y = vTuv.y;
      float gap = mix( 0.30, 0.85, fract( id * 3.7 ) ) * ( 0.75 + 0.35 * ( 1.0 - y ) );
      float side = id > 0.22 ? smoothstep( gap - 0.05, gap + 0.05, x ) : 0.0;
      float lace = id > 0.5 && id < 0.8 ? smoothstep( 0.52, 0.5, y ) * 0.75 : 0.0;
      float cloth = max( side, lace ) * ( 0.8 + 0.2 * sin( vTuv.x * 58.0 + id * 9.0 ) );
      vec3 room = mix( vec3( 0.018, 0.016, 0.014 ), vec3( 0.42, 0.40, 0.36 ), cloth * 0.85 );
      diffuseColor.rgb = room * vColor.rgb;
      totalEmissiveRadiance += uberSky( R ) * F * 0.9 * ( 1.0 - 0.7 * uNight );
      float lamp = step( 0.34, fract( id * 5.3 + 0.21 ) ) * smoothstep( 0.05, 0.6, uNight );
      totalEmissiveRadiance += uGlow * lamp * ( 0.55 + 0.75 * y ) * ( 0.75 + 0.5 * cloth ) * 1.5;
    }
    if ( ( uberF & ${FLAG.emissive} ) != 0 ) totalEmissiveRadiance += diffuseColor.rgb * ( 0.6 + 3.2 * uNight );
    if ( ( uberF & ${FLAG.water} ) != 0 ) {
      vec3 V = normalize( vWorld - cameraPosition );
      vec3 Nw = normalize( vec3( 0.05 * sin( vWorld.x * 14.0 + vWorld.z * 5.0 + uTime * 2.3 ) + 0.03 * sin( vWorld.z * 31.0 + uTime * 3.7 ), 1.0, 0.05 * sin( vWorld.z * 17.0 - vWorld.x * 6.0 - uTime * 1.9 ) + 0.03 * sin( vWorld.x * 27.0 - uTime * 3.1 ) ) );
      float F = 0.04 + 0.96 * pow( 1.0 - saturate( - dot( V, Nw ) ), 5.0 );
      totalEmissiveRadiance += uberSky( reflect( V, Nw ) ) * F * ( 1.0 - 0.6 * uNight );
      gGloss = 0.9;
    }
    for ( int i = 0; i < ${LIT}; i ++ ) {   // the light of a fire on what stands around it
      if ( uFire[ i ].w <= 0.0 ) break;
      vec3 L = uFire[ i ].xyz - vWorld;
      float d2 = dot( L, L );
      if ( d2 > 6.0 ) continue;
      L *= inversesqrt( max( d2, 1e-5 ) );
      float out1 = mix( 1.0, smoothstep( - 0.35, 0.5, dot( - L, uFireDir[ i ].xyz ) ), uFireDir[ i ].w );
      totalEmissiveRadiance += diffuseColor.rgb * vec3( 1.0, 0.4, 0.1 ) * saturate( dot( nW, L ) * 0.85 + 0.1 ) * out1 * ( 0.5 + 0.9 * uNight ) * smoothstep( 6.0, 0.5, d2 ) / ( 0.05 + d2 * 1.6 ) * 0.6;
    }
    totalEmissiveRadiance *= uEmit;`,
  );
  const sum =
    'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;';
  if (!f.includes(sum)) throw new Error('material: Lambert sum line changed');
  f = f.replace(
    sum,
    'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.directSpecular + reflectedLight.indirectDiffuse + totalEmissiveRadiance;',
  );
  if (kind === 'moves') {
    f = after(f, 'common', `uniform float uTag;${SEEN}${HAIR}`);
    f = after(
      f,
      'dithering_fragment',
      `
    if ( uTag > 0.5 ) gl_FragColor.a = uTag;
    else {
      vec2 px = 1.0 / vec2( textureSize( tDepth, 0 ) ), at = gl_FragCoord.xy * px;
      float seen = 0.25 * ( uberSeen( at + px * vec2( 0.5, 0.2 ), 0.12 ) + uberSeen( at + px * vec2( -0.2, 0.5 ), 0.12 ) + uberSeen( at - px * vec2( 0.5, 0.2 ), 0.12 ) + uberSeen( at - px * vec2( -0.2, 0.5 ), 0.12 ) );
      if ( seen <= 0.0 ) discard;
      gl_FragColor = vec4( gl_FragColor.rgb * seen, seen );
    }`,
    );
  }
  shader.fragmentShader = f;
}

/** The wind: how far every leaf card would move on the screen. The finished picture is shifted by that (pipeline.ts). */
export function createSway(u: UberUniforms) {
  return new ShaderMaterial({
    uniforms: { ...u, uArea: { value: new Vector2(1, 1) } },
    side: DoubleSide,
    vertexShader: /* glsl */ `
#include <common>
#include <batching_pars_vertex>
${VERT_DATA}
uniform float uTime, uSway;
varying vec2 vOff;
vec3 wind( vec3 p ) {
  float gust = 0.55 + 0.45 * sin( uTime * 0.47 - p.x * 0.16 - p.z * 0.1 );
  float a = sin( uTime * 1.35 - p.x * 0.75 - p.z * 0.5 ), b = sin( uTime * 2.7 + p.x * 2.3 + p.y * 1.9 + p.z * 2.1 );
  return vec3( a * 0.7 + b * 0.3 + 0.35, b * 0.2, a * 0.3 - b * 0.3 ) * gust;
}
void main() {
  #include <batching_vertex>
  vec3 transformed = position;
  ${VERT_STAGE}
  vec4 w = modelMatrix * batchingMatrix * vec4( transformed, 1.0 );
  float k = saturate( ( aData.z / 255.0 - 0.2 ) * 2.2 ) * min( 1.0, 0.4 + 0.2 * w.y ) * 0.15 * uSway;
  gl_Position = projectionMatrix * viewMatrix * w;
  vec4 to = projectionMatrix * viewMatrix * vec4( w.xyz + wind( w.xyz ) * k, 1.0 );
  vOff = clamp( ( to.xy / max( to.w, 0.1 ) - gl_Position.xy / max( gl_Position.w, 0.1 ) ) * 0.5, - 0.02, 0.02 );
}`,
    fragmentShader: /* glsl */ `
uniform vec2 uArea;   // size of this picture in pixels
varying vec2 vOff;
${SEEN}
void main() {
  if ( uberSeen( gl_FragCoord.xy / uArea, 0.5 ) < 0.5 ) discard;
  gl_FragColor = vec4( vOff, 0.0, 1.0 );
}`,
  });
}

/** One pair per object kind: a material must never serve both a Mesh and a BatchedMesh (three would switch programs on every draw). */
export function createUber(u: UberUniforms, kind: UberKind, castBothSides = false) {
  const defines: Record<string, string> =
    kind === 'leaf' ? { UBER_LEAF: '' } : kind === 'moves' ? { UBER_MOVES: '' } : {};
  const material = new MeshLambertMaterial({ vertexColors: true, side: kind === 'leaf' ? DoubleSide : FrontSide });
  material.defines = { ...material.defines, ...defines };
  material.alphaToCoverage = kind === 'leaf';
  if (castBothSides) material.shadowSide = 2 as Side;
  material.onBeforeCompile = s => patch(s, u, kind);
  material.customProgramCacheKey = () => `uber-${kind}`;
  const depth = new MeshDepthMaterial();
  depth.defines = { ...defines };
  depth.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    let v = after(s.vertexShader, 'batching_pars_vertex', VERT_DATA);
    const gone = 'if ( uFree > 0.5 && mod( uberInstance().a, 64.0 ) >= 32.0 ) transformed = vec3( 0.0 );';
    if (kind === 'moves') v = after(v, 'common', 'uniform float uFree;');
    v = after(v, 'begin_vertex', VERT_STAGE + (kind === 'moves' ? gone : ''));
    if (kind === 'leaf') {
      v = after(
        v,
        'common',
        'attribute vec2 aUv; uniform vec4 uL0[ 32 ]; uniform vec4 uL1[ 32 ]; varying vec3 vCut; flat varying float vFade;',
      );
      v = after(
        v,
        'uv_vertex',
        'vCut = vec3( aUv, uL0[ int( aData.x + 0.5 ) ].y ); vFade = uL1[ int( aData.x + 0.5 ) ].z;',
      );
      let f = after(
        s.fragmentShader,
        'common',
        'precision highp sampler2DArray; uniform sampler2DArray uTexN; varying vec3 vCut; flat varying float vFade;',
      );
      f = after(f, 'map_fragment', 'if ( vFade > 0.01 && texture( uTexN, vCut ).b < 0.45 ) discard;');
      s.fragmentShader = f;
    }
    s.vertexShader = v;
  };
  depth.customProgramCacheKey = () => `uber-depth-${kind}`;
  return { material, depth };
}
