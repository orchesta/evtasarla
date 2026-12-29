// Browser side of the community API. No UI, no framework.

import errors from './errors.json' with { type: 'json' };
import type {
  Card,
  Config,
  Design,
  EventName,
  League,
  ListParams,
  MineItem,
  Page,
  PhotoSetInput,
  Published,
  PublishInput,
  Rated,
  ReportReason,
  Source,
  TeaName,
  Teas,
} from './types.ts';
import { SOURCED } from './types.ts';

export * from './types.ts';

// ------------------------------------------------------------------ errors
/** `network`, `timeout` and `aborted` are made here; every other code comes from the server. */
export class ApiError extends Error {
  code: string;
  status: number;
  retryAfter: number | undefined;
  field: string | undefined;
  siteKey: string | undefined;
  /** publishing cannot work right now: offer the hash link (core/share.ts) and keep the draft */
  fallback: boolean;
  constructor(
    code: string,
    status: number,
    fallback: boolean,
    extra: { retryAfter?: number; field?: string; siteKey?: string } = {},
  ) {
    super(code);
    this.code = code;
    this.status = status;
    this.fallback = fallback;
    this.retryAfter = extra.retryAfter;
    this.field = extra.field;
    this.siteKey = extra.siteKey;
  }
}
export function errorText(code: string, lang: 'tr' | 'en'): string {
  const table: Record<string, { tr: string; en: string }> = errors;
  return (table[code] ?? table.server_error)[lang];
}

// ------------------------------------------------------------------ setup
export interface ApiOptions {
  /** origin of the server, default '' (same origin) */
  base?: string;
  fetch?: typeof fetch;
  /** default localStorage; null = memory only */
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  timeoutMs?: number;
  /** asked when the server wants to know that a person is there; gives the token for the second try */
  challenge?(siteKey: string): Promise<string>;
  /** where this visitor came from, for the counters */
  source?(): Source | null;
}
export interface CallOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}
export interface MyHouse {
  id: string;
  key: string;
  name: string;
  /** unix seconds */
  created: number;
}

/** photos of a real house that were sent from this browser; the key takes them back */
export interface MyPhotoSet {
  id: string;
  key: string;
  /** unix seconds */
  created: number;
  /** photos that have arrived */
  count: number;
  place: string;
}

const DEVICE_KEY = 'evtasarla.device',
  MINE_KEY = 'evtasarla.mine',
  PHOTOS_KEY = 'evtasarla.photos';
const ID = /^[0-9a-z]{10}$/,
  EDIT_KEY = /^[0-9a-z]{32}$/,
  DEVICE = /^[A-Za-z0-9_-]{16,64}$/;

/** localStorage can be missing, blocked (throws on access) or full; a memory copy keeps the session working. */
function safeStore(given: ApiOptions['storage']) {
  const memory = new Map<string, string>(),
    dirty = new Set<string>();
  const real = () => {
    if (given !== undefined) return given;
    try {
      return globalThis.localStorage ?? null;
    } catch {
      return null;
    }
  };
  return {
    get(k: string): string | null {
      if (!dirty.has(k)) {
        try {
          const s = real();
          if (s) return s.getItem(k);
        } catch {
          /* blocked */
        }
      }
      return memory.get(k) ?? null;
    },
    set(k: string, v: string): void {
      memory.set(k, v);
      try {
        const s = real();
        if (!s) return;
        s.setItem(k, v);
        dirty.delete(k);
      } catch {
        dirty.add(k);
      }
    },
    remove(k: string): void {
      memory.delete(k);
      dirty.delete(k);
      try {
        real()?.removeItem(k);
      } catch {
        /* blocked */
      }
    },
  };
}
function randomDeviceId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16)); // randomUUID needs a secure context
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

export function createApi(options: ApiOptions = {}) {
  const base = options.base ?? '';
  const store = safeStore(options.storage);
  const defaultTimeout = options.timeoutMs ?? 12_000;

  // ---------------------------------------------------------------- local data
  function deviceId(): string {
    let d = store.get(DEVICE_KEY);
    if (!d || !DEVICE.test(d)) store.set(DEVICE_KEY, (d = randomDeviceId()));
    return d;
  }
  function parseMine(text: string | null): MyHouse[] {
    try {
      const v: unknown = JSON.parse(text ?? '[]');
      if (!Array.isArray(v)) return [];
      return v
        .filter((h): h is MyHouse => !!h && ID.test(h.id) && EDIT_KEY.test(h.key))
        .map(h => ({ id: h.id, key: h.key, name: String(h.name ?? ''), created: Number(h.created) || 0 }));
    } catch {
      return [];
    }
  }
  const myHouses = () => parseMine(store.get(MINE_KEY));
  const saveMine = (list: MyHouse[]) => store.set(MINE_KEY, JSON.stringify(list));
  function remember(h: MyHouse): void {
    saveMine([h, ...myHouses().filter(x => x.id !== h.id)]);
  }
  function forget(id: string): void {
    saveMine(myHouses().filter(x => x.id !== id));
  }
  const editKey = (id: string) => myHouses().find(h => h.id === id)?.key ?? null;
  /** Link for the owner only ("send to myself"). The key stays in the fragment, which is never sent to a server. */
  function ownerLink(id: string, origin = base || globalThis.location?.origin || ''): string | null {
    const key = editKey(id);
    return key ? `${origin}/e/${id}#k=${key}` : null;
  }
  /** Call on the design page: stores the key from "#k=..." and returns true. The caller then removes the fragment. */
  function adoptOwnerKey(id: string, hash: string): boolean {
    const m = /(?:^#|&)k=([0-9a-z]{32})(?:&|$)/.exec(hash);
    if (!m || !ID.test(id)) return false;
    // never replace a stored key: a crafted link could otherwise take the owner's access to their own house away
    const have = editKey(id);
    if (have) return have === m[1];
    remember({ id, key: m[1], name: '', created: 0 });
    return true;
  }
  /** Text the user can keep as a backup of "my houses". */
  const exportMine = () => JSON.stringify(myHouses());
  function importMine(text: string): number {
    const have = myHouses(),
      add = parseMine(text).filter(h => !have.some(x => x.id === h.id));
    saveMine([...have, ...add]);
    return add.length;
  }
  function myPhotos(): MyPhotoSet[] {
    try {
      const v: unknown = JSON.parse(store.get(PHOTOS_KEY) ?? '[]');
      if (!Array.isArray(v)) return [];
      return v
        .filter((s): s is MyPhotoSet => !!s && ID.test(s.id) && EDIT_KEY.test(s.key))
        .map(s => ({
          id: s.id,
          key: s.key,
          created: Number(s.created) || 0,
          count: Number(s.count) || 0,
          place: String(s.place ?? ''),
        }));
    } catch {
      return [];
    }
  }
  const savePhotos = (list: MyPhotoSet[]) => store.set(PHOTOS_KEY, JSON.stringify(list));
  function photoBearer(id: string): Record<string, string> {
    const key = myPhotos().find(s => s.id === id)?.key;
    if (!key) throw new ApiError('edit_key_required', 401, false);
    return { Authorization: `Bearer ${key}` };
  }
  function wipe(): void {
    for (const k of [DEVICE_KEY, MINE_KEY, PHOTOS_KEY]) store.remove(k);
  }

  // ---------------------------------------------------------------- transport
  interface Req extends CallOptions {
    method?: string;
    body?: unknown;
    raw?: Blob;
    headers?: Record<string, string>;
  }
  /** any JSON of our server: the result, or an error */
  type Answer = { error?: { code: string; retryAfter?: number; field?: string; siteKey?: string } } | null;
  async function once(path: string, o: Req): Promise<unknown> {
    const ctrl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, o.timeoutMs ?? defaultTimeout);
    const onAbort = () => ctrl.abort();
    if (o.signal?.aborted) ctrl.abort();
    o.signal?.addEventListener('abort', onAbort);
    try {
      const headers: Record<string, string> = { ...o.headers };
      let body: BodyInit | undefined;
      if (o.body !== undefined) {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(o.body);
      }
      if (o.raw) {
        headers['Content-Type'] = o.raw.type;
        body = o.raw;
      }
      const res = await (options.fetch ?? fetch)(base + path, {
        method: o.method ?? 'GET',
        headers,
        body,
        signal: ctrl.signal,
        credentials: 'omit',
      });
      if (res.status === 204) return undefined;
      const text = await res.text();
      let data: Answer = null;
      if ((res.headers.get('content-type') ?? '').startsWith('application/json')) {
        try {
          data = JSON.parse(text);
        } catch {
          /* broken */
        }
      }
      if (res.ok && data) return data;
      const e = data?.error;
      // any 5xx, the panic switch, or a limit that will not lift for a long while
      if (e?.code)
        throw new ApiError(
          e.code,
          res.status,
          res.status >= 500 || e.code === 'read_only' || (e.retryAfter ?? 0) > 600,
          e,
        );
      // not our JSON: a quota or error page of the host, a captive portal, a proxy
      throw new ApiError(res.status === 429 ? 'rate_limited' : 'server_error', res.status, true);
    } catch (e) {
      if (e instanceof ApiError) throw e;
      if (timedOut) throw new ApiError('timeout', 0, true);
      if (o.signal?.aborted) throw new ApiError('aborted', 0, false);
      throw new ApiError('network', 0, true);
    } finally {
      clearTimeout(timer);
      o.signal?.removeEventListener('abort', onAbort);
    }
  }
  async function call<T>(path: string, o: Req = {}): Promise<T> {
    try {
      return (await once(path, o)) as T;
    } catch (e) {
      const get = (o.method ?? 'GET') === 'GET';
      if (get && e instanceof ApiError && e.code === 'network') return (await once(path, o)) as T; // one retry
      if (e instanceof ApiError && e.code === 'challenge_required' && e.siteKey && options.challenge) {
        const token = await options.challenge(e.siteKey);
        return (await once(path, { ...o, headers: { ...o.headers, 'X-Turnstile': token } })) as T;
      }
      throw e;
    }
  }
  const device = (): Record<string, string> => ({ 'X-Device': deviceId() });
  function bearer(id: string, key?: string): Record<string, string> {
    const k = key ?? editKey(id);
    if (!k) throw new ApiError('edit_key_required', 401, false);
    return { Authorization: 'Bearer ' + k };
  }
  const one = (id: string) => `/api/designs/${encodeURIComponent(id)}`;

  // ---------------------------------------------------------------- endpoints
  return {
    deviceId,
    myHouses,
    remember,
    forget,
    editKey,
    ownerLink,
    adoptOwnerKey,
    exportMine,
    importMine,
    wipe,

    health: (o?: CallOptions) => call<{ ok: boolean; time: number; readOnly: boolean }>('/api/health', o),
    config: (o?: CallOptions) => call<Config>('/api/config', o),

    async publish(input: PublishInput, o: CallOptions = {}): Promise<Published> {
      const r = await call<Published>('/api/designs', {
        ...o,
        method: 'POST',
        body: input,
        headers: device(),
      });
      remember({ id: r.id, key: r.editKey, name: r.design.name, created: r.design.created });
      return r;
    },
    /** fresh = past every cache, for the owner who may just have changed it */
    async get(id: string, o: CallOptions & { fresh?: boolean } = {}): Promise<Design> {
      return (await call<{ design: Design }>(one(id) + (o.fresh ? `?t=${Date.now()}` : ''), o)).design;
    },
    /** The design the server put into the page (/e/:id), so that no request is needed. Once: later it may be outdated. */
    embedded(doc: Pick<Document, 'getElementById'> = document): Design | null {
      try {
        const el = doc.getElementById('design'),
          text = el?.textContent;
        el?.remove();
        return text ? (JSON.parse(text) as Design) : null;
      } catch {
        return null;
      }
    },
    /** Full replace. The key defaults to the stored one. */
    async update(id: string, input: PublishInput, o: CallOptions & { key?: string } = {}): Promise<Design> {
      const d = (
        await call<{ design: Design }>(one(id), { ...o, method: 'PUT', body: input, headers: bearer(id, o.key) })
      ).design;
      const h = myHouses().find(x => x.id === id);
      if (h) remember({ ...h, name: d.name });
      return d;
    },
    async remove(id: string, o: CallOptions & { key?: string } = {}): Promise<void> {
      await call<void>(one(id), { ...o, method: 'DELETE', headers: bearer(id, o.key) });
      forget(id);
    },
    list(p: ListParams = {}, o?: CallOptions): Promise<Page> {
      const q = new URLSearchParams();
      for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
      const s = q.toString();
      return call<Page>('/api/designs' + (s ? '?' + s : ''), o);
    },
    rate(id: string, stars: number, o: CallOptions = {}): Promise<Rated> {
      return call(one(id) + '/rating', { ...o, method: 'PUT', body: { stars }, headers: device() });
    },
    /** Who rated it. fresh = past every cache, after the visitor has changed something. */
    teas(id: string, p: { before?: number; fresh?: boolean } = {}, o?: CallOptions): Promise<Teas> {
      const q = new URLSearchParams();
      if (p.before) q.set('before', String(p.before));
      if (p.fresh) q.set('t', String(Date.now()));
      return call(`${one(id)}/ratings${q.size ? '?' + q : ''}`, o);
    },
    /** The name next to all teas of this browser; an empty nickname takes it away. */
    async showName(name: TeaName, o: CallOptions = {}): Promise<TeaName | null> {
      return (await call<{ me: TeaName | null }>('/api/me', { ...o, method: 'PUT', body: name, headers: device() })).me;
    },
    /** Decoration only, never fails. Call once per design per session. */
    async view(id: string): Promise<void> {
      try {
        await call(one(id) + '/view', { method: 'POST' });
      } catch {
        /* ignore */
      }
    },
    async report(id: string, reason: ReportReason, note = '', o: CallOptions = {}): Promise<void> {
      await call(one(id) + '/report', {
        ...o,
        method: 'POST',
        body: { reason, note: note.slice(0, 200) },
        headers: device(),
      });
    },
    /** thumb = poster 768x960 JPEG or WebP (max 150 KB); og = 1200x630 JPEG (max 300 KB) */
    uploadImage(
      id: string,
      kind: 'thumb' | 'og',
      picture: Blob,
      o: CallOptions & { key?: string } = {},
    ): Promise<{ url: string; width: number; height: number }> {
      return call(`${one(id)}/image/${kind}`, {
        timeoutMs: 30_000,
        ...o,
        method: 'PUT',
        raw: picture,
        headers: bearer(id, o.key),
      });
    },
    myPhotos,
    /** The text and the permission; returns the id the photos are sent to. */
    async startPhotos(input: PhotoSetInput, o: CallOptions = {}): Promise<string> {
      const { id, key } = await call<{ id: string; key: string }>('/api/photos', {
        ...o,
        method: 'POST',
        body: input,
        headers: device(),
      });
      savePhotos([{ id, key, created: Math.floor(Date.now() / 1000), count: 0, place: input.place }, ...myPhotos()]);
      return id;
    },
    /** JPEG within PHOTO_RULES; n counts from 1, the same n again replaces the photo */
    async sendPhoto(id: string, n: number, photo: Blob, o: CallOptions = {}): Promise<void> {
      await call(`/api/photos/${id}/${n}`, {
        timeoutMs: 90_000,
        ...o,
        method: 'PUT',
        raw: photo,
        headers: photoBearer(id),
      });
      savePhotos(myPhotos().map(s => (s.id === id ? { ...s, count: Math.max(s.count, n) } : s)));
    },
    /** Deletes them on the server too. A set that is gone already counts as done. */
    async takeBackPhotos(id: string, o: CallOptions = {}): Promise<void> {
      try {
        await call<void>(`/api/photos/${id}`, { ...o, method: 'DELETE', headers: photoBearer(id) });
      } catch (e) {
        if (!(e instanceof ApiError && e.code === 'not_found')) throw e;
      }
      savePhotos(myPhotos().filter(s => s.id !== id));
    },
    league: (month?: string, o?: CallOptions) =>
      call<League>('/api/league' + (month ? '?month=' + encodeURIComponent(month) : ''), o),
    /** State of the houses stored in this browser (also the hidden ones). */
    async mine(o?: CallOptions): Promise<MineItem[]> {
      const all = myHouses(),
        out: MineItem[] = [];
      for (let i = 0; i < all.length; i += 24) {
        const items = all.slice(i, i + 24).map(h => ({ id: h.id, key: h.key }));
        out.push(...(await call<{ items: MineItem[] }>('/api/mine', { ...o, method: 'POST', body: { items } })).items);
      }
      return out;
    },
    /** Anonymous counter. Survives leaving the page; never fails. */
    event(e: EventName, n = 1): void {
      const s = SOURCED.includes(e) ? (options.source?.() ?? undefined) : undefined;
      const body = JSON.stringify({ e, n, s });
      try {
        if (!options.fetch && globalThis.navigator?.sendBeacon?.(base + '/api/e', body)) return;
        void (options.fetch ?? fetch)(base + '/api/e', {
          method: 'POST',
          body,
          keepalive: true,
          credentials: 'omit',
        }).catch(() => {});
      } catch {
        /* ignore */
      }
    },
  };
}
export type { Card, Design };
