// Builds houses off the main thread. Finished arrays move to the page without a copy; sections that did not change are only named.

import { buildModel } from '../core/build/index.ts';
import type { BuiltModel, Detail, SectionId } from '../core/contracts.ts';
import type { House } from '../core/model.ts';

export interface Ask {
  id: number;
  house: House;
  detail: Detail;
}
export interface Answer {
  id: number;
  model?: Omit<BuiltModel, 'sections'> & { sections: Partial<BuiltModel['sections']> };
  error?: string;
}
const page = self as unknown as {
  postMessage(m: Answer, move: Transferable[]): void;
  onmessage: ((e: MessageEvent<Ask>) => void) | null;
};
let last: BuiltModel | null = null;

page.onmessage = ({ data: { id, house, detail } }) => {
  try {
    const m = buildModel(house, detail, last),
      sections: Partial<BuiltModel['sections']> = {},
      move = new Set<ArrayBufferLike>();
    for (const k of Object.keys(m.sections) as SectionId[]) {
      const s = m.sections[k];
      if (last?.sections[k] === s) continue; // the page still has it
      sections[k] = s;
      for (const a of [s.position, s.normal, s.aUv, s.color, s.aData, s.index]) move.add(a.buffer);
    }
    last = m;
    page.postMessage({ id, model: { ...m, sections } }, [...move] as Transferable[]);
  } catch (e) {
    last = null;
    page.postMessage({ id, error: String((e as Error)?.message ?? e) }, []);
  }
};
