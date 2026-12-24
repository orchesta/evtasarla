// Backdrop: a studio gradient with a soft light behind the house; stars at night. Drawn in linear light like everything else.
import { BufferAttribute, BufferGeometry, Color, Mesh, ShaderMaterial } from 'three';
import type { Light } from './lighting.ts';

export function createSky() {
  const uniforms = {
    uTop: { value: new Color() },
    uHor: { value: new Color() },
    uBot: { value: new Color() },
    uHalo: { value: new Color() },
    uNight: { value: 0 },
    uGain: { value: 1 },
    uAspect: { value: 1 },
  };
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const material = new ShaderMaterial({
    uniforms,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = vec4( position.xy, 1.0, 1.0 ); }',
    fragmentShader: `uniform vec3 uTop, uHor, uBot, uHalo; uniform float uNight, uGain, uAspect; varying vec2 vP;
      float h2( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
      void main(){
        float y = vP.y * 0.5 + 0.5;
        vec3 c = mix( uBot, uHor, smoothstep( 0.0, 0.46, y ) );
        c = mix( c, uTop, smoothstep( 0.42, 1.0, y ) );
        vec2 q = vec2( vP.x * min( uAspect, 1.6 ) * 0.62, vP.y * 0.95 - 0.02 );
        c += uHalo * exp( - dot( q, q ) * 2.6 );
        if ( uNight > 0.3 ) {
          vec2 g = vec2( vP.x * uAspect, vP.y ) * 46.0, i = floor( g ), f = fract( g ) - 0.5;
          float r = h2( i ), s = step( 0.955, r );
          vec2 o = vec2( h2( i + 3.1 ), h2( i + 7.7 ) ) - 0.5;
          c += s * smoothstep( 0.05, 0.0, length( f - o * 0.8 ) ) * vec3( 0.75, 0.82, 1.0 ) * smoothstep( 0.45, 0.8, y ) * ( uNight - 0.3 ) * ( 0.3 + fract( r * 91.0 ) );
        }
        gl_FragColor = vec4( c * uGain, 1.0 );
      }`,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  mesh.matrixAutoUpdate = false;
  const set = (l: Light) => {
    uniforms.uTop.value.set(l.skyTop);
    uniforms.uHor.value.set(l.skyHorizon);
    uniforms.uBot.value.set(l.skyBottom);
    uniforms.uHalo.value.set(l.halo);
    uniforms.uNight.value = l.night;
    uniforms.uGain.value = 1 / l.exposure;
  };
  return {
    mesh,
    uniforms,
    set,
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
