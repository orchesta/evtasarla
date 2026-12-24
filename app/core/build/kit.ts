// What the builder knows about kit parts: size and how to stretch them. Geometry is loaded by the renderer.
import kitFile from '../../data/kit.json' with { type: 'json' };
import type { KitPlacement } from '../contracts.ts';
import type { Side } from '../model.ts';

export interface PartInfo {
  category: string;
  size: [number, number, number];
  pivot: string;
  tint?: string;
  place?: string;
  porch?: boolean;
  flat?: boolean;
  trunk?: number;
  min?: number[];
  max?: number[];
  tris?: number;
  model?: boolean;
}
export const KIT = (kitFile as unknown as { parts: Record<string, PartInfo> }).parts;
export const sizeOf = (part: string): [number, number, number] => KIT[part]?.size ?? [1, 1, 1];

/** turn a part so that its front (+z) looks to side N, E, S, W */
export const SIDE_ROT: readonly number[] = [Math.PI, Math.PI / 2, 0, -Math.PI / 2];
export const rotOf = (nx: number, nz: number): number => Math.atan2(nx, nz);
export const OUT: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
export const sideOf = (nx: number, nz: number): Side =>
  Math.abs(nx) > Math.abs(nz) ? (nx > 0 ? 1 : 3) : nz > 0 ? 2 : 0;

export function place(
  part: string,
  x: number,
  y: number,
  z: number,
  rotY: number,
  tint: string,
  stage: number,
  scale: readonly [number, number, number] = [1, 1, 1],
  sheltered = false,
): KitPlacement {
  const p: KitPlacement = { part, x, y, z, rotY, sx: scale[0], sy: scale[1], sz: scale[2], tint, stage };
  if (sheltered) p.sheltered = true;
  return p;
}
