// Who gets into the admin area: Cloudflare Access, accounts, sessions.
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { describe, expect, test } from 'vitest';
import { cloudflareAccess, setAdmin } from '../../server/auth.ts';
import type { Env } from '../../server/http.ts';
import { admin, call, clock, mk, type Opt, sql } from './helpers.ts';

const ORIGIN = 'https://ev.example',
  PASSWORD = 'correct horse battery';
const login = (env: Env, name: string, password: string, o: Opt = {}) =>
  call(env, 'POST', '/api/admin/login', { body: { name, password }, headers: { origin: ORIGIN }, ...o });
const cookieOf = (r: { headers: Headers }) => r.headers.get('set-cookie')!.split(';')[0];
const see = (env: Env, cookie: string) => call(env, 'GET', '/api/admin/queue', { headers: { cookie } });

describe('sign in', () => {
  test('name and password open a session in a strict cookie; signing out ends it', async () => {
    const env = await mk();
    await setAdmin(env, 'ayse', PASSWORD);
    expect((await call(env, 'GET', '/api/admin/queue')).status).toBe(401);
    const r = await login(env, 'ayse', PASSWORD);
    expect([r.status, r.json]).toEqual([200, { name: 'ayse' }]);
    expect(r.headers.getSetCookie()[0]).toMatch(
      /^__Host-yonetim=[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=43200; Secure$/,
    );
    const cookie = cookieOf(r);
    expect((await see(env, cookie)).status).toBe(200);
    // neither the password nor the session can be read out of the database
    const stored = JSON.stringify([
      await sql(env, 'SELECT * FROM admins'),
      await sql(env, 'SELECT * FROM admin_sessions'),
    ]);
    expect(stored).not.toContain(PASSWORD);
    expect(stored).not.toContain(cookie.split('=')[1]);
    await call(env, 'POST', '/api/admin/logout', { headers: { cookie, origin: ORIGIN } });
    expect((await see(env, cookie)).status).toBe(401);
  });

  test('a wrong name and a wrong password get the same answer', async () => {
    const env = await mk();
    await setAdmin(env, 'ayse', PASSWORD);
    const a = await login(env, 'ayse', 'wrong password'),
      b = await login(env, 'nobody', PASSWORD);
    expect([a.status, a.text]).toEqual([401, b.text]);
    expect((await login(env, "x' OR 1=1 --", PASSWORD)).status).toBe(401);
    expect((await call(env, 'POST', '/api/admin/login', { body: {}, headers: { origin: ORIGIN } })).status).toBe(401);
  });

  test('guessing stops, from one address and for one account from many', async () => {
    const env = await mk();
    await setAdmin(env, 'ayse', PASSWORD);
    for (let i = 0; i < 10; i++) expect((await login(env, 'ayse', 'guess' + i)).status).toBe(401);
    expect((await login(env, 'ayse', PASSWORD)).status).toBe(429);
    // wrong passwords from many addresses; a hundred real ones would take minutes, so the count is set
    expect((await login(env, 'ayse', PASSWORD, { ip: '10.0.2.1' })).status).toBe(200);
    const [counted] = await sql(env, "SELECT n FROM limits WHERE k LIKE '%ayse%'");
    expect(counted.n).toBe(10); // the refused try and the good one are not in it
    await sql(env, "UPDATE limits SET n = 100 WHERE k LIKE '%ayse%'");
    expect((await login(env, 'ayse', PASSWORD, { ip: '10.0.2.1' })).status).toBe(429);
  });

  test('strangers who use up the tries of an account do not lock out a browser the admin has used', async () => {
    const env = await mk();
    await setAdmin(env, 'ayse', PASSWORD);
    await setAdmin(env, 'can', PASSWORD);
    const known = (r: { headers: Headers }) => r.headers.getSetCookie()[1].split(';')[0];
    const mark = known(await login(env, 'ayse', PASSWORD, { ip: '10.1.0.1' })),
      other = known(await login(env, 'can', PASSWORD, { ip: '10.1.0.2' }));
    await login(env, 'ayse', 'guess', { ip: '10.1.0.3' });
    await sql(env, "UPDATE limits SET n = 100 WHERE k = 'login:a:ayse'");
    let from = 10;
    const tryWith = (cookie: string, password = PASSWORD) =>
      login(env, 'ayse', password, { ip: `10.1.1.${from++}`, headers: { origin: ORIGIN, cookie } });
    expect((await tryWith('')).status).toBe(429);
    expect((await tryWith(mark)).status).toBe(200);
    // it is no key: it replaces no password, opens no page, is bound to its account and has a limit as well
    expect((await tryWith(mark, 'guess')).status).toBe(401);
    expect((await see(env, mark)).status).toBe(401);
    expect((await tryWith(other)).status).toBe(429);
    expect((await tryWith(mark.replace(/=\d/, '=9'))).status).toBe(429);
    await sql(env, "UPDATE limits SET n = 100 WHERE k LIKE 'login:k:ayse:%'");
    expect((await tryWith(mark)).status).toBe(429);
    await sql(env, "DELETE FROM limits WHERE k LIKE 'login:k:%'");
    clock.ms += 181 * 86400_000;
    await login(env, 'ayse', 'guess', { ip: '10.1.2.1' });
    await sql(env, "UPDATE limits SET n = 100 WHERE k = 'login:a:ayse'");
    expect((await tryWith(mark)).status).toBe(429); // too old
  });

  test('a new password makes the mark of a known browser worthless', async () => {
    const env = await mk();
    await setAdmin(env, 'ayse', PASSWORD);
    const mark = (await login(env, 'ayse', PASSWORD)).headers.getSetCookie()[1].split(';')[0];
    await setAdmin(env, 'ayse', 'another long password');
    await login(env, 'ayse', 'guess', { ip: '10.1.0.3' });
    await sql(env, "UPDATE limits SET n = 100 WHERE k = 'login:a:ayse'");
    const r = await login(env, 'ayse', 'another long password', {
      ip: '10.1.0.4',
      headers: { origin: ORIGIN, cookie: mark },
    });
    expect(r.status).toBe(429);
  });

  test('nobody can lock the admin out with tries that carry no token', async () => {
    const env = await mk({ TURNSTILE_SECRET: 's', TURNSTILE_SITEKEY: 'site' });
    env.fetch = (async () => Response.json({ success: true })) as unknown as typeof fetch;
    await setAdmin(env, 'ayse', PASSWORD);
    for (let i = 0; i < 40; i++)
      expect((await login(env, 'ayse', 'guess', { ip: `10.0.${i}.1` })).code).toBe('challenge_required');
    const headers = { origin: ORIGIN, 'x-turnstile': 't' };
    expect((await login(env, 'ayse', PASSWORD, { headers })).status).toBe(200);
  });

  test('a session ends after two idle hours, after twelve hours, and with a new password', async () => {
    const env = await mk(),
      t0 = clock.ms,
      hour = 3600_000;
    try {
      await setAdmin(env, 'ayse', PASSWORD);
      const idle = cookieOf(await login(env, 'ayse', PASSWORD)),
        busy = cookieOf(await login(env, 'ayse', PASSWORD));
      for (let h = 1; h < 12; h++) {
        clock.ms = t0 + h * hour;
        expect((await see(env, busy)).status, `hour ${h}`).toBe(200);
      }
      expect((await see(env, idle)).status).toBe(401);
      clock.ms = t0 + 12 * hour;
      expect((await see(env, busy)).status).toBe(401);
      const old = cookieOf(await login(env, 'ayse', PASSWORD));
      await setAdmin(env, 'ayse', 'another long password');
      expect((await see(env, old)).status).toBe(401);
    } finally {
      clock.ms = t0;
    }
  });

  test('changes need our own Origin, and every one is written down', async () => {
    const env = await mk();
    await setAdmin(env, 'ayse', PASSWORD);
    const cookie = cookieOf(await login(env, 'ayse', PASSWORD));
    const on = (headers: Record<string, string>) =>
      call(env, 'POST', '/api/admin/readonly', { body: { on: true }, headers: { cookie, ...headers } });
    expect((await on({})).code).toBe('bad_origin');
    expect((await on({ origin: 'https://evil.example' })).code).toBe('bad_origin');
    expect((await on({ origin: ORIGIN })).status).toBe(200);
    expect((await admin(env, 'GET', 'log')).json.items).toMatchObject([
      { admin: 'ayse', action: 'read only on' },
      { admin: 'ayse', action: 'login' },
    ]);
  });

  test('on plain http the cookie has no __Host- prefix, otherwise a developer could not sign in', async () => {
    const env = await mk({ PUBLIC_ORIGIN: 'http://localhost:5180' });
    await setAdmin(env, 'ayse', PASSWORD);
    const r = await login(env, 'ayse', PASSWORD, { headers: { origin: 'http://localhost:5180' } });
    expect(r.headers.get('set-cookie')).toMatch(/^yonetim=/);
    expect(r.headers.get('set-cookie')).not.toContain('Secure');
  });
});

describe('Cloudflare Access', () => {
  test('page and API exist only for requests with a valid token of our own application', async () => {
    const team = 'https://team.cloudflareaccess.com';
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const other = await generateKeyPair('RS256');
    const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), alg: 'RS256' }] });
    const token = (o: { aud?: string; iss?: string; exp?: string; key?: CryptoKey } = {}) =>
      new SignJWT({ email: 'someone@example.com' })
        .setProtectedHeader({ alg: 'RS256' })
        .setAudience(o.aud ?? 'our-app')
        .setIssuer(o.iss ?? team)
        .setIssuedAt()
        .setExpirationTime(o.exp ?? '5m')
        .sign(o.key ?? privateKey);
    const env = await mk({
      access: cloudflareAccess(team, 'our-app', keys),
      adminFiles: { 'index.html': '<!doctype html>' },
    });
    const visit = async (path: string, jwt?: string) =>
      (await call(env, 'GET', path, { headers: jwt ? { 'cf-access-jwt-assertion': jwt } : {} })).status;
    const good = await token();
    expect(await visit('/yonetim', good)).toBe(200);
    expect(await visit('/api/admin/queue', good)).toBe(401); // the second lock
    for (const bad of [
      undefined,
      'x.y.z',
      await token({ aud: 'another-app' }),
      await token({ iss: 'https://evil.cloudflareaccess.com' }),
      await token({ exp: '-5m' }),
      await token({ key: other.privateKey }),
    ]) {
      expect(await visit('/yonetim', bad)).toBe(404);
      expect(await visit('/api/admin/queue', bad)).toBe(404);
    }
  });
});
