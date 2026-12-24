// The page's side of the building worker. Where workers are not allowed it builds on the page itself.
import type { Builder, BuiltModel, CreateBuilder } from '../core/contracts.ts';
import type { House } from '../core/model.ts';
import type { Answer, Ask } from './builder-worker.ts';

export const createBuilder: CreateBuilder = (detail): Builder => {
  let worker: Worker | null = null,
    local: typeof import('../core/build/index.ts') | null = null,
    previous: BuiltModel | null = null;
  let sections = {} as BuiltModel['sections'],
    next = 1,
    busy: Job | null = null,
    waiting: Job | null = null,
    dead = false;
  interface Job {
    id: number;
    house: House;
    ok: (m: BuiltModel | null) => void;
    no: (e: Error) => void;
  }

  const onPage = async (j: Job) => {
    try {
      local ??= await import('../core/build/index.ts');
      previous = local.buildModel(j.house, detail, previous);
      j.ok(waiting ? null : previous);
    } catch (e) {
      j.no(e as Error);
    }
    done();
  };
  const done = () => {
    busy = null;
    if (waiting && !dead) {
      const j = waiting;
      waiting = null;
      run(j);
    }
  };
  const run = (j: Job) => {
    busy = j;
    if (worker) worker.postMessage({ id: j.id, house: j.house, detail } satisfies Ask);
    else void onPage(j);
  };
  /** the worker never came up or died: everything goes on without it */
  const give = () => {
    worker?.terminate();
    worker = null;
    sections = {} as BuiltModel['sections'];
    if (busy) void onPage(busy);
  };
  try {
    worker = new Worker(new URL('./builder-worker.ts', import.meta.url), { type: 'module', name: 'build' });
    worker.onerror = e => {
      e.preventDefault();
      give();
    };
    worker.onmessage = ({ data }: MessageEvent<Answer>) => {
      if (!busy || data.id !== busy.id) return;
      const j = busy;
      if (data.model) {
        // unchanged parts stay the same objects, so nothing is uploaded twice
        sections = { ...sections, ...data.model.sections };
        // overtaken: its parts are kept, the picture is not shown
        j.ok(waiting ? null : { ...data.model, sections });
      } else j.no(new Error(data.error ?? 'build-failed'));
      done();
    };
  } catch {
    worker = null;
  }

  return {
    build(house) {
      return new Promise<BuiltModel | null>((ok, no) => {
        const j: Job = { id: next++, house: structuredClone(house), ok, no };
        if (!busy) return run(j);
        waiting?.ok(null);
        waiting = j;
      });
    },
    dispose() {
      dead = true;
      worker?.terminate();
      worker = null;
      waiting?.ok(null);
      waiting = null;
    },
  };
};
