import { ShaderLib, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { expect, test } from 'vitest';
import layers from '../../app/data/layers.json' with { type: 'json' };
import { createUber, createUniforms, type UberKind } from '../../app/render/material.ts';
import { type LayerManifest, TextureLibrary } from '../../app/render/textures.ts';

const renderer = { capabilities: { getMaxAnisotropy: () => 8 } } as unknown as WebGLRenderer;
const uniforms = () => createUniforms(new TextureLibrary(renderer, layers as unknown as LayerManifest, '/', () => {}));

// a three.js update that renames a chunk or the Lambert sum line makes the patches throw
test.each<UberKind>(['surface', 'kit', 'moves', 'leaf'])('%s: every patched shader chunk exists', kind => {
  const { material, depth } = createUber(uniforms(), kind);
  for (const [m, lib] of [
    [material, ShaderLib.lambert],
    [depth, ShaderLib.depth],
  ] as const) {
    const shader = {
      uniforms: {},
      vertexShader: lib.vertexShader,
      fragmentShader: lib.fragmentShader,
    } as unknown as WebGLProgramParametersWithUniforms;
    m.onBeforeCompile(shader, renderer);
    expect(shader.vertexShader).toContain('uberInstance');
    expect(shader.uniforms).toHaveProperty('uStage');
  }
});

test('only irregular materials are shuffled, leaves and kilims keep their colours', () => {
  const last = uniforms().uL1.value,
    of = (name: string) => last[layers.layers.find(l => l.name === name)!.id].w;
  for (const n of ['rubble', 'soil', 'grass', 'lime']) expect(of(n)).toBeLessThan(0);
  for (const n of ['brick', 'ashlar', 'boards', 'cobble', 'shingle']) expect(of(n)).toBeCloseTo(0);
  for (const n of ['leaf', 'kilim']) expect(of(n)).toBe(1);
});
