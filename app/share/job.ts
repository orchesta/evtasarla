// The way of a house to the server: pictures, the house itself, then the pictures. A lost picture never loses the house.

import { ApiError } from '../api/client.ts';
import type { Design, PublishInput } from '../api/types.ts';
import type { House } from '../core/model.ts';
import { api } from '../state/api.ts';
import { linkPicture, poster, viewerWith } from './pictures.ts';

export type Step = 'draw' | 'send' | 'upload';
export interface Sent {
  design: Design;
  poster: Blob | null;
  updated: boolean;
}

type Kind = 'thumb' | 'og';
const waiting = new Map<string, { id: string; kind: Kind; blob: Blob }>();
const DELAYS = [4_000, 15_000, 60_000, 180_000];

/** true when it arrived; otherwise it is tried again later, without a word */
async function upload(id: string, kind: Kind, blob: Blob, attempt = 0): Promise<boolean> {
  const slot = `${id}/${kind}`,
    item = { id, kind, blob };
  waiting.set(slot, item);
  try {
    await api.uploadImage(id, kind, blob);
  } catch (e) {
    const later = e instanceof ApiError && (e.fallback || e.code === 'busy' || e.code === 'rate_limited');
    if (!later) waiting.delete(slot);
    else if (attempt < DELAYS.length)
      setTimeout(() => {
        if (waiting.get(slot) === item) void upload(id, kind, blob, attempt + 1);
      }, DELAYS[attempt]);
    return false;
  }
  if (waiting.get(slot) === item) waiting.delete(slot);
  return true;
}
/** pictures that are still here: after the connection returns, and before the next publish */
export function retryUploads(): void {
  for (const w of waiting.values()) void upload(w.id, w.kind, w.blob, DELAYS.length);
}
globalThis.addEventListener?.('online', retryUploads);

/** by draft: a house that is on its way must not become a second one when it is sent again */
const running = new Map<string, Promise<Sent>>();

export async function send(
  draft: string,
  input: PublishInput & { house: House },
  published: string | undefined,
  step: (s: Step) => void,
  /** the house is on the server; its pictures follow */
  arrived: (d: Design) => void,
): Promise<Sent> {
  const before = running.get(draft) ?? Promise.resolve(null),
    job = before.catch(() => null).then(b => deliver(input, b?.design.id ?? published, step, arrived));
  running.set(draft, job);
  try {
    return await job;
  } finally {
    if (running.get(draft) === job) running.delete(draft);
  }
}

async function deliver(
  input: PublishInput & { house: House },
  published: string | undefined,
  step: (s: Step) => void,
  arrived: (d: Design) => void,
): Promise<Sent> {
  retryUploads();
  step('draw');
  let pictures: [Blob, Blob] | null = null;
  try {
    const v = await viewerWith(input.house);
    if (v) pictures = [await poster(v, input.house), await linkPicture(v, input.house)];
  } catch (e) {
    console.warn('pictures', e);
  }

  step('send');
  let design: Design | null = null;
  // without the key of this device the design cannot be changed: it becomes a new one
  if (published && api.editKey(published)) {
    const { remixOf: _, ...change } = input;
    try {
      design = await api.update(published, change);
    } catch (e) {
      if (!(e instanceof ApiError && e.code === 'not_found')) throw e;
      api.forget(published);
    }
  }
  const updated = design !== null;
  design ??= (await api.publish(input)).design;
  arrived(design);

  if (pictures) {
    step('upload');
    await Promise.all([upload(design.id, 'thumb', pictures[0]), upload(design.id, 'og', pictures[1])]);
  }
  return { design, poster: pictures?.[0] ?? null, updated };
}
