import { describe, expect, test } from 'vitest';
import { type ApiError, createApi, errorText } from '../../app/api/client.ts';
import { handle } from '../../server/api.ts';
import { type Env, IP_HEADER } from '../../server/http.ts';
import { fullHouse, jpeg, mk, sql, webp } from './helpers.ts';

function memory(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const m = new Map<string, string>();
  return { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k) };
}
const through = (env: Env, ip: string) =>
  (async (url: any, init: any) => {
    const headers = new Headers(init.headers);
    headers.set(IP_HEADER, ip);
    return handle(new Request('https://ev.example' + url, { ...init, headers }), env);
  }) as typeof fetch;

describe('client against the server', () => {
  test('every endpoint', async () => {
    const env = await mk();
    const storage = memory();
    const me = createApi({ fetch: through(env, '1.0.0.1'), storage }),
      other = createApi({ fetch: through(env, '1.0.0.2'), storage: memory() });
    expect((await me.health()).ok).toBe(true);
    expect(await me.config()).toEqual({ readOnly: false, photos: true });
    const p = await me.publish({ house: fullHouse(), author: 'Ayşe' });
    expect(me.myHouses()).toMatchObject([{ id: p.id, key: p.editKey, name: 'Dedemin Evi' }]);
    expect((await me.get(p.id)).house).toEqual(fullHouse());
    expect((await me.update(p.id, { house: fullHouse('Yeni Ad') })).name).toBe('Yeni Ad');
    expect(
      (
        await me.uploadImage(
          p.id,
          'thumb',
          new Blob([webp(768, 960) as Uint8Array<ArrayBuffer>], { type: 'image/webp' }),
        )
      ).width,
    ).toBe(768);
    expect(
      (await me.uploadImage(p.id, 'og', new Blob([jpeg() as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }))).height,
    ).toBe(630);
    expect((await other.rate(p.id, 4)).rating).toEqual({ count: 1, avg: 4 });
    expect(await other.showName({ nick: 'Komşu', place: '61' })).toEqual({ nick: 'Komşu', place: '61' });
    expect((await other.rate(p.id, 4)).me).toEqual({ nick: 'Komşu', place: '61' });
    expect(await me.teas(p.id, { fresh: true })).toEqual({
      items: [{ nick: 'Komşu', place: '61', stars: 4 }],
      next: null,
      guests: 0,
    });
    await other.view(p.id);
    await other.report(p.id, 'spam', 'x');
    expect((await me.list({ sort: 'new', province: 78 })).items.map(c => c.id)).toEqual([p.id]);
    expect((await me.league()).month).toBe('2026-12');
    expect((await me.mine())[0]).toMatchObject({ ok: true, design: { id: p.id } });
    me.event('publish_ok');
    await new Promise(r => setTimeout(r, 50));
    expect(await sql(env, 'SELECT n FROM counters')).toEqual([{ n: 1 }]);
    // owner link and backup move the key to another browser
    const phone = createApi({ fetch: through(env, '1.0.0.3'), storage: memory() });
    const link = me.ownerLink(p.id, 'https://ev.example')!;
    expect(link).toBe(`https://ev.example/e/${p.id}#k=${p.editKey}`);
    expect(phone.adoptOwnerKey(p.id, '#k=' + p.editKey)).toBe(true);
    expect(phone.editKey(p.id)).toBe(p.editKey);
    expect(phone.adoptOwnerKey(p.id, '#k=' + '0'.repeat(32))).toBe(false); // a crafted link cannot replace a key
    expect(phone.editKey(p.id)).toBe(p.editKey);
    expect(createApi({ storage: memory() }).importMine(me.exportMine())).toBe(1);
    expect(createApi({ storage: memory() }).importMine('not json')).toBe(0);
    await phone.remove(p.id);
    expect(phone.myHouses()).toEqual([]);
    await expect(me.get(p.id)).rejects.toMatchObject({ code: 'not_found', status: 404, fallback: false });
    await expect(other.update(p.id, { house: fullHouse() })).rejects.toMatchObject({ code: 'edit_key_required' });
  });

  test('device id is stable; blocked storage still works for the session', () => {
    const blocked = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error();
      },
    };
    const a = createApi({ storage: blocked });
    expect(a.deviceId()).toMatch(/^[0-9a-f]{32}$/);
    expect(a.deviceId()).toBe(a.deviceId());
    a.remember({ id: 'aaaaaaaaaa', key: 'b'.repeat(32), name: 'x', created: 1 });
    expect(a.myHouses()).toHaveLength(1);
    const full = createApi({ storage: null });
    full.remember({ id: 'aaaaaaaaaa', key: 'b'.repeat(32), name: 'x', created: 1 });
    expect(full.myHouses()).toHaveLength(1);
  });

  test('when to use the fallback link; one retry for GET only', async () => {
    const api = (f: () => Promise<Response>, timeoutMs?: number) =>
      createApi({ fetch: f as any, storage: memory(), timeoutMs });
    const err = async (p: Promise<unknown>) =>
      p.then(
        () => {
          throw new Error('no error');
        },
        (e: ApiError) => [e.code, e.fallback],
      );
    const reply =
      (body: string, status: number, type = 'application/json') =>
      async () =>
        new Response(body, { status, headers: { 'content-type': type } });
    const house = fullHouse();
    expect(await err(api(reply('{"error":{"code":"busy"}}', 503)).publish({ house }))).toEqual(['busy', true]);
    expect(await err(api(reply('{"error":{"code":"read_only"}}', 503)).publish({ house }))).toEqual([
      'read_only',
      true,
    ]);
    expect(await err(api(reply('<html>quota', 429, 'text/html')).publish({ house }))).toEqual(['rate_limited', true]);
    expect(await err(api(reply('{"error":{"code":"rate_limited","retryAfter":60}}', 429)).publish({ house }))).toEqual([
      'rate_limited',
      false,
    ]);
    expect(await err(api(reply('<html>1102', 503, 'text/html')).publish({ house }))).toEqual(['server_error', true]);
    expect(await err(api(reply('{"error":{"code":"rude_text"}}', 422)).publish({ house }))).toEqual([
      'rude_text',
      false,
    ]);
    let n = 0;
    const down = async (): Promise<Response> => {
      n++;
      throw new TypeError('offline');
    };
    expect(await err(api(down).publish({ house }))).toEqual(['network', true]);
    expect(n).toBe(1);
    expect(await err(api(down).get('aaaaaaaaaa'))).toEqual(['network', true]);
    expect(n).toBe(3);
    const hang = (_u?: any, o?: any) =>
      new Promise<Response>((_, reject) => o.signal.addEventListener('abort', () => reject(new Error('aborted'))));
    expect(await err(api(hang as any, 20).health())).toEqual(['timeout', true]);
    const c = new AbortController();
    const waiting = err(api(hang as any).health({ signal: c.signal }));
    c.abort();
    expect(await waiting).toEqual(['aborted', false]);
    expect(errorText('busy', 'en')).toContain('busy');
    expect(errorText('something_new', 'tr')).toBeTruthy();
  });
});
