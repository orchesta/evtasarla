// Shared by the server modules: the environment, errors, responses, security headers, identity and limits.
import type { House } from '../app/core/model.ts';
import type { AccessCheck } from './auth.ts';
import type { Db } from './db.ts';
import type { Files } from './files.ts';
import type { Img } from './images.ts';
import type { Moderator } from './moderate.ts';
import type { StaticFiles } from './static.ts';

/** Built by config.ts. The upper case names are environment variables of the same name, see .env.example. */
export interface Env {
  db: Db;
  /** pictures of the houses; may be a public bucket */
  images: Files;
  /** photos of real houses, never public (photos.ts); without it that section is off */
  photos?: Files;
  /** draws an uploaded picture anew (redraw.ts); null = it does not open as a picture */
  redraw(img: Img, card?: boolean): Promise<Uint8Array | null>;
  /** the built app, for index.html */
  assets?: StaticFiles;
  /** score() of app/core/usta.ts; the client's own score is never trusted */
  usta?(house: House): number;
  /** reads names before they are public, see moderate.ts */
  moderator?: Moderator;
  /** plate code -> name */
  provinces?: ReadonlyMap<number, string>;
  /** the lock in front of the admin area (auth.ts); without it that area does not exist */
  access?: AccessCheck;
  /** 'index.html', 'app.js', 'app.css' of server/admin */
  adminFiles?: Record<string, string>;
  /** ms and network, for tests */
  now?(): number;
  fetch?: typeof fetch;

  SECRET: string;
  PUBLIC_ORIGIN?: string;
  IMAGE_GATE?: string;
  TURNSTILE_SECRET?: string;
  TURNSTILE_SITEKEY?: string;
  PHOTO_QUOTA_MB?: string;
  AI_DAILY?: string;
  READ_ONLY?: string;
}
/** main.ts puts the address of the visitor here, whatever the proxy in front calls its header */
export const IP_HEADER = 'x-client-ip';

export class Err extends Error {
  status: number;
  code: string;
  extra?: object;
  headers?: Record<string, string>;
  constructor(status: number, code: string, extra?: object, headers?: Record<string, string>) {
    super(code);
    this.status = status;
    this.code = code;
    this.extra = extra;
    this.headers = headers;
  }
}
export const fail = (status: number, code: string, extra?: object, headers?: Record<string, string>): never => {
  throw new Err(status, code, extra, headers);
};

export function securityHeaders(): Record<string, string> {
  return {
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self' https://challenges.cloudflare.com",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "media-src 'self' blob:",
      "font-src 'self'",
      "connect-src 'self' blob:",
      "worker-src 'self' blob:",
      'frame-src https://challenges.cloudflare.com',
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; '),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Strict-Transport-Security': 'max-age=31536000',
  };
}

export const NOSNIFF = { 'X-Content-Type-Options': 'nosniff' };
export function json(data: unknown, status = 200, cache = 'no-store', headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cache, ...NOSNIFF, ...headers },
  });
}
export const empty = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });

const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
export const sha = async (s: string) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const keys = new Map<string, Promise<CryptoKey>>();
export async function hmac(secret: string, msg: string): Promise<string> {
  let k = keys.get(secret);
  if (!k)
    keys.set(
      secret,
      (k = crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])),
    );
  return hex(await crypto.subtle.sign('HMAC', await k, enc.encode(msg))).slice(0, 32);
}
export function randomId(n: number): string {
  const A = '0123456789abcdefghijklmnopqrstuvwxyz';
  let s = '';
  while (s.length < n)
    for (const x of crypto.getRandomValues(new Uint8Array(n))) if (x < 252 && s.length < n) s += A[x % 36];
  return s;
}

export const nowS = (env: Pick<Env, 'now'>) => Math.floor((env.now?.() ?? Date.now()) / 1000);
/** Turkey has been UTC+3 all year since 2016 */
export const TR_OFFSET = 10800;
export const weekOf = (s: number) => Math.floor((s + TR_OFFSET - 345600) / 604800); // Monday
export const dayOf = (s: number) => new Date((s + TR_OFFSET) * 1000).toISOString().slice(0, 10);

/** the first groups of an IPv6 address or numbers of an IPv4 one */
export function ipPrefix(ip: string, v4Parts = 4, v6Groups = 4): string {
  const v4 = /(?:^|:)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(ip);
  if (v4) return v4[1].split('.').slice(0, v4Parts).join('.');
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.split('%')[0].toLowerCase().split('::');
  const a = head ? head.split(':') : [],
    b = tail ? tail.split(':') : [];
  const groups =
    tail === undefined ? a : [...a, ...new Array<string>(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
  return groups
    .slice(0, v6Groups)
    .map(g => g.replace(/^0+(?=.)/, ''))
    .join(':');
}
/** the visitor's address as it is */
export const ipOf = (req: Request) => req.headers.get(IP_HEADER) ?? '0.0.0.0';
/** for limits: IPv4 as is, IPv6 cut to its /56, because many customers are given that much and could walk through it */
export const clientIp = (req: Request) =>
  ipPrefix(ipOf(req)).replace(/^((?:[^:]*:){3})([^:]*)$/, (_, net, last) => net + last.padStart(4, '0').slice(0, 2));
/** for votes: a provider hands out a whole /48 to anybody who asks, so that counts as one */
export const voteNetwork = (req: Request) => ipPrefix(ipOf(req), 4, 3);
/** for reports, which can hide a house: neighbours in one IPv4 block count as one as well */
export const reportNetwork = (req: Request) => ipPrefix(ipOf(req), 3, 3);

export async function readBytes(req: Request, max: number): Promise<Uint8Array> {
  if (Number(req.headers.get('content-length') ?? 0) > max) fail(413, 'too_large');
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader(),
    parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > max) {
      await reader.cancel();
      fail(413, 'too_large');
    }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
// biome-ignore lint/suspicious/noExplicitAny: what a stranger sent; every field is checked where it is read
export type Fields = Record<string, any>;
export async function readJson(req: Request, max: number): Promise<Fields> {
  // the JSON content type forces a preflight on other origins, so a plain HTML form cannot post here
  if (!(req.headers.get('content-type') ?? '').startsWith('application/json')) fail(415, 'json_required');
  return parseObject(await readBytes(req, max));
}
export function parseObject(bytes: Uint8Array): Fields {
  let v: unknown;
  try {
    v = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    fail(400, 'bad_json');
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) fail(400, 'bad_json');
  return v as Fields;
}

// ---------- rate limits ----------
/** counted in memory, so that a flood does not reach the database; one table per server, tests start several */
const floods = new WeakMap<Db, Map<number, { slot: number; seen: Map<string, number> }>>();
const MAX_KEYS = 100_000;
/** at most max times in windowS seconds */
export function memLimit(env: Env, key: string, max: number, windowS = 60): boolean {
  let all = floods.get(env.db);
  if (!all) floods.set(env.db, (all = new Map()));
  const slot = Math.floor(nowS(env) / windowS);
  let flood = all.get(windowS);
  if (flood?.slot !== slot || flood.seen.size > MAX_KEYS) all.set(windowS, (flood = { slot, seen: new Map() }));
  const n = (flood.seen.get(key) ?? 0) + 1;
  flood.seen.set(key, n);
  return n <= max;
}
/** [limit per IP, limit per device, window seconds]. IP limits are generous: Turkish mobile networks share addresses. */
export const RATE = {
  create: [60, 12, 3600],
  update: [240, 60, 3600],
  upload: [240, 60, 3600],
  rate: [600, 120, 3600],
  name: [60, 12, 3600],
  report: [30, 10, 86400],
  photos: [12, 4, 86400],
  photoUpload: [120, 40, 86400],
  login: [10, 10, 900],
} as const;

/** rotates daily, so stored keys cannot be followed over time */
export const ipKey = async (req: Request, env: Env, action: string) =>
  `${action}:i:${await hmac(env.SECRET, `ip:${Math.floor(nowS(env) / 86400)}:${clientIp(req)}`)}`;

/** how often a key was counted in the running window, without counting */
export async function hits(env: Env, key: string, windowS: number): Promise<{ n: number; retry: number }> {
  const t = nowS(env),
    end = (Math.floor(t / windowS) + 1) * windowS;
  const r = await env.db.one<{ n: number }>('SELECT n FROM limits WHERE k = $1 AND win = $2', [key, end]);
  return { n: r?.n ?? 0, retry: end - t };
}
export async function hit(env: Env, key: string, windowS: number): Promise<{ n: number; retry: number }> {
  const t = nowS(env),
    end = (Math.floor(t / windowS) + 1) * windowS;
  const r = await env.db.one<{ n: number }>(
    'INSERT INTO limits (k, win, n) VALUES ($1, $2, 1) ON CONFLICT (k, win) DO UPDATE SET n = limits.n + 1 RETURNING n',
    [key, end],
  );
  return { n: r!.n, retry: end - t };
}
export const tooMany = (retryAfter: number) =>
  fail(429, 'rate_limited', { retryAfter }, { 'Retry-After': String(retryAfter) });
/** Counts one action for the IP (and device). Returns the IP count. */
export async function limit(req: Request, env: Env, action: keyof typeof RATE, dev?: string): Promise<number> {
  const [ipMax, devMax, win] = RATE[action];
  const key = await ipKey(req, env, action);
  if (!memLimit(env, key, Math.max(30, ipMax))) tooMany(60);
  const a = await hit(env, key, win);
  if (a.n > ipMax) tooMany(a.retry);
  if (dev) {
    const b = await hit(env, action + ':d:' + dev, win);
    if (b.n > devMax) tooMany(b.retry);
  }
  return a.n;
}

export async function deviceHash(req: Request, env: Env): Promise<string> {
  const d = req.headers.get('x-device') ?? '';
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(d)) fail(400, 'device_required');
  return hmac(env.SECRET, 'dev:' + d);
}
export async function notBanned(env: Env, device: string): Promise<void> {
  if (await env.db.one('SELECT 1 FROM bans WHERE device = $1', [device])) fail(403, 'banned');
}
/** the switch of the admin page; the READ_ONLY variable wins over it */
export async function isReadOnly(env: Env): Promise<boolean> {
  if (env.READ_ONLY === '1') return true;
  return (await env.db.one<{ v: string }>("SELECT v FROM settings WHERE k = 'read_only'"))?.v === '1';
}
