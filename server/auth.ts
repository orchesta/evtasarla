// Who may open /yonetim. Two locks: Cloudflare Access in front of the server (checked here as well, so that nobody gets
// past it by finding the server's own address), and an account with a password and a session of our own behind it.
import { randomBytes, type ScryptOptions, scrypt, timingSafeEqual } from 'node:crypto';
import { createRemoteJWKSet, type JWTVerifyGetKey, jwtVerify } from 'jose';
import { challenge } from './challenge.ts';
import { type Env, empty, fail, hit, hits, hmac, json, limit, nowS, readJson, sha, tooMany } from './http.ts';

// ---------- Cloudflare Access ----------
export type AccessCheck = (req: Request) => Promise<boolean>;
/** team = https://<name>.cloudflareaccess.com, audience = the AUD tag of the application */
export function cloudflareAccess(
  team: string,
  audience: string,
  keys: JWTVerifyGetKey = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', team)),
): AccessCheck {
  return async req => {
    const token = req.headers.get('cf-access-jwt-assertion');
    if (!token) return false;
    try {
      await jwtVerify(token, keys, { issuer: new URL(team).origin, audience });
      return true;
    } catch {
      return false;
    }
  };
}

// ---------- passwords ----------
const COST = { N: 2 ** 16, r: 8, p: 1, maxmem: 2 ** 27 },
  KEY_BYTES = 32;
const derive = (password: string, salt: Buffer, o: ScryptOptions) =>
  new Promise<Buffer>((done, failed) =>
    scrypt(password.normalize('NFC'), salt, KEY_BYTES, o, (e, key) => (e ? failed(e) : done(key))),
  );
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16),
    key = await derive(password, salt, COST);
  return ['scrypt', COST.N, COST.r, COST.p, salt.toString('base64url'), key.toString('base64url')].join('$');
}
async function matches(password: string, stored: string): Promise<boolean> {
  const [, N, r, p, salt, key] = stored.split('$');
  const got = await derive(password, Buffer.from(salt, 'base64url'), { ...COST, N: +N, r: +r, p: +p });
  return timingSafeEqual(got, Buffer.from(key, 'base64url'));
}
/** compared when the name does not exist, so that both answers take the same time */
const nobody = hashPassword(randomBytes(16).toString('hex'));

export const NAME = /^[a-z0-9][a-z0-9._-]{1,31}$/;
export async function setAdmin(env: Pick<Env, 'db' | 'now'>, name: string, password: string): Promise<void> {
  if (!NAME.test(name)) throw new Error('a name has 2 to 32 of a-z, 0-9, dot, dash and underscore');
  const hash = await hashPassword(password);
  await env.db.tx(async q => {
    await q.run(
      'INSERT INTO admins (name, password, created) VALUES ($1, $2, $3) ON CONFLICT (name) DO UPDATE SET password = excluded.password',
      [name, hash, nowS(env)],
    );
    await q.run('DELETE FROM admin_sessions WHERE admin = $1', [name]); // a new password ends every open session
  });
}

// ---------- sessions ----------
const LONGEST_S = 12 * 3600,
  IDLE_S = 2 * 3600,
  SEEN_EVERY_S = 300,
  KNOWN_S = 180 * 86400;
const SESSION = 'yonetim',
  KNOWN = 'yonetim-known';
/** the __Host- prefix makes the browser refuse a cookie that another subdomain has set; it needs https */
const cookieName = (env: Env, name: string) => (env.PUBLIC_ORIGIN?.startsWith('https:') ? '__Host-' : '') + name;
const cookie = (env: Env, name: string, value: string, seconds: number) =>
  `${cookieName(env, name)}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${env.PUBLIC_ORIGIN?.startsWith('https:') ? '; Secure' : ''}`;

function cookieOf(req: Request, env: Env, name: string): string | null {
  for (const part of (req.headers.get('cookie') ?? '').split(';')) {
    const at = part.indexOf('=');
    if (part.slice(0, at).trim() === cookieName(env, name)) return part.slice(at + 1).trim();
  }
  return null;
}
const tokenOf = (req: Request, env: Env) => cookieOf(req, env, SESSION);

/** Marks a browser in which this admin has signed in before. It opens nothing: it only gives that browser a count of
 *  wrong passwords of its own. A new password makes it worthless. */
const knownMark = async (env: Env, name: string, stored: string, until: number) =>
  `${until}.${await hmac(env.SECRET, `known:${name}:${until}:${stored}`)}`;
async function isKnown(req: Request, env: Env, name: string, stored: string): Promise<string | null> {
  const mark = cookieOf(req, env, KNOWN) ?? '',
    until = Number(mark.split('.')[0]);
  return until > nowS(env) && mark === (await knownMark(env, name, stored, until)) ? mark : null;
}
export async function openSession(env: Env, admin: string): Promise<string> {
  const token = randomBytes(32).toString('base64url'),
    t = nowS(env);
  await env.db.run('INSERT INTO admin_sessions (token_hash, admin, created, seen) VALUES ($1, $2, $3, $3)', [
    await sha(token),
    admin,
    t,
  ]);
  return cookie(env, SESSION, token, LONGEST_S);
}
/** the name of the admin behind a request; everything under /api/admin except the login starts here */
export async function signedIn(req: Request, env: Env): Promise<string> {
  const token = tokenOf(req, env),
    t = nowS(env);
  const row =
    token &&
    (await env.db.one<{ admin: string; seen: number }>(
      'SELECT admin, seen FROM admin_sessions WHERE token_hash = $1 AND created > $2 AND seen > $3',
      [await sha(token), t - LONGEST_S, t - IDLE_S],
    ));
  if (!row) return fail(401, 'unauthorized');
  if (t - row.seen > SEEN_EVERY_S)
    await env.db.run('UPDATE admin_sessions SET seen = $2 WHERE token_hash = $1', [await sha(token), t]);
  return row.admin;
}
export async function login(req: Request, env: Env): Promise<Response> {
  const { name, password } = await readJson(req, 1024);
  if (typeof name !== 'string' || typeof password !== 'string' || !NAME.test(name) || password.length > 200)
    return fail(401, 'unauthorized');
  await challenge(req, env);
  await limit(req, env, 'login');
  const row = await env.db.one<{ password: string }>('SELECT password FROM admins WHERE name = $1', [name]);
  // Guessing one account from many addresses: only wrong passwords count. Strangers can fill that count and close the
  // door for an hour, but not for a browser the admin has used before, which has a count of its own.
  const mark = row && (await isKnown(req, env, name, row.password)),
    account = mark ? `login:k:${name}:${(await sha(mark)).slice(0, 16)}` : `login:a:${name}`,
    tries = await hits(env, account, 3600);
  if (tries.n >= 100) tooMany(tries.retry);
  const right = await matches(password, row?.password ?? (await nobody));
  if (!row || !right) {
    await hit(env, account, 3600);
    return fail(401, 'unauthorized');
  }
  await note(env, name, 'login');
  const res = json({ name }, 200, 'no-store', { 'Set-Cookie': await openSession(env, name) });
  const again = await knownMark(env, name, row.password, nowS(env) + KNOWN_S);
  res.headers.append('Set-Cookie', cookie(env, KNOWN, again, KNOWN_S));
  return res;
}
export async function logout(req: Request, env: Env): Promise<Response> {
  const token = tokenOf(req, env);
  if (token) await env.db.run('DELETE FROM admin_sessions WHERE token_hash = $1', [await sha(token)]);
  const res = empty();
  res.headers.set('Set-Cookie', cookie(env, SESSION, '', 0));
  return res;
}
export async function cleanupSessions(env: Env): Promise<void> {
  const t = nowS(env);
  await env.db.run('DELETE FROM admin_sessions WHERE created < $1 OR seen < $2', [t - LONGEST_S, t - IDLE_S]);
  await env.db.run('DELETE FROM admin_log WHERE at < $1', [t - 365 * 86400]);
}

/** who did what; shown on the admin page */
export async function note(env: Env, admin: string, action: string, target = ''): Promise<void> {
  await env.db.run('INSERT INTO admin_log (at, admin, action, target) VALUES ($1, $2, $3, $4)', [
    nowS(env),
    admin,
    action,
    target,
  ]);
}
