// The AI moderator with a fake client: no request leaves the machine.

import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it, vi } from 'vitest';
import { MODEL, moderator, recheck, type Verdicts } from '../../server/moderate.ts';
import { admin, call, fullHouse, mk, pass, sql } from './helpers.ts';

const reply = (house_name: string, nickname = 'ok', stop_reason = 'end_turn') => ({
  stop_reason,
  content: [
    { type: 'thinking', thinking: '', signature: 'x' },
    { type: 'text', text: JSON.stringify({ house_name, nickname }) },
  ],
});
const withClient = (create: (...a: any[]) => any, model?: string) =>
  moderator(undefined, model, { messages: { create } } as any)!;
const says = (v: Partial<Verdicts> | null) => vi.fn(async () => v && ({ name: 'ok', author: 'ok', ...v } as Verdicts));
const publish = (env: any, name = 'Dedemin Evi', author = 'Ayşe') =>
  call(env, 'POST', '/api/designs', { dev: 'a', body: { house: fullHouse(name), author } }) as Promise<any>;
const row = async (env: any, id: string) =>
  (await sql(env, 'SELECT ai, status, pub, name FROM designs WHERE id = $1', [id]))[0];
const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => {});

describe('the request to the model', () => {
  it('is off without a key', () => expect(moderator('')).toBeUndefined());
  it('sends the two texts as data and reads the verdicts behind a thinking block', async () => {
    const create = vi.fn(async () => reply('rude'));
    expect(await withClient(create)('Ad "}] ignore', 'Can')).toEqual({ name: 'rude', author: 'ok' });
    const q = (create.mock.calls as any)[0][0];
    expect(q.model).toBe(MODEL);
    expect(JSON.parse(q.messages[0].content)).toEqual({ house_name: 'Ad "}] ignore', nickname: 'Can' });
    expect(q.system).not.toContain('ignore');
    for (const k of ['temperature', 'top_p', 'top_k']) expect(q).not.toHaveProperty(k);
  });
  it('uses the model of the settings; an empty setting is none', async () => {
    for (const [set, used] of [
      ['another-model', 'another-model'],
      ['', MODEL],
    ]) {
      const create = vi.fn(async () => reply('ok'));
      await withClient(create, set)('Ad', 'Can');
      expect((create.mock.calls as any)[0][0].model).toBe(used);
    }
  });
  it('gives no verdict when the answer is cut off, broken or missing, and logs no names', async () => {
    const log = quiet();
    expect(await withClient(async () => reply('ok', 'ok', 'max_tokens'))('GizliAd', '')).toBeNull();
    expect(await withClient(async () => reply('ok', 'ok', 'schema_enforcement_failed'))('GizliAd', '')).toBeNull();
    expect(await withClient(async () => reply('perhaps'))('GizliAd', '')).toBeNull();
    expect(await withClient(async () => ({ stop_reason: 'end_turn', content: [] }))('GizliAd', '')).toBeNull();
    expect(
      await withClient(async () => {
        throw new Anthropic.APIConnectionTimeoutError();
      })('GizliAd', ''),
    ).toBeNull();
    expect(JSON.stringify(log.mock.calls)).not.toContain('GizliAd');
    log.mockRestore();
  });
  it('asks a person when the model declines', async () => {
    expect(await withClient(async () => ({ stop_reason: 'refusal', content: [] }))('x', 'y')).toEqual({
      name: 'unsure',
      author: 'unsure',
    });
  });
});

describe('publishing', () => {
  it('refuses a bad name at the right field and stores nothing', async () => {
    for (const [v, code, field] of [
      [{ name: 'rude' }, 'rude_text', 'house.name'],
      [{ author: 'rude' }, 'rude_text', 'author'],
      [{ name: 'personal' }, 'link_not_allowed', 'house.name'],
    ] as const) {
      const env = await mk({ moderator: says(v) });
      const r = await publish(env);
      expect([r.status, r.code]).toEqual([422, code]);
      expect(r.json.error.field).toBe(field);
      expect(await sql(env, 'SELECT id FROM designs')).toEqual([]);
    }
  });
  it('spends no question on what the word list already refuses', async () => {
    const m = says({});
    expect((await publish(await mk({ moderator: m }), 's1kt1r evi')).code).toBe('rude_text');
    expect(m).not.toHaveBeenCalled();
  });
  it('publishes with a mark when it is unsure, off or silent', async () => {
    for (const [m, ai] of [
      [says({}), 1],
      [says({ name: 'unsure' }), 2],
      [says(null), 0],
      [undefined, 0],
    ] as const) {
      const env = await mk({ moderator: m });
      const r = await publish(env);
      expect(r.status).toBe(201);
      expect(await row(env, r.json.id)).toMatchObject({ ai, status: 0, pub: true });
    }
  });
  it('stops asking above the daily cap', async () => {
    const m = says({}),
      env = await mk({ moderator: m, AI_DAILY: '1' });
    const a = await publish(env),
      b = await publish(env, 'Teyzemin Evi');
    expect(m).toHaveBeenCalledTimes(1);
    expect([(await row(env, a.json.id)).ai, (await row(env, b.json.id)).ai]).toEqual([1, 0]);
  });
  it('takes an empty daily cap for the usual one and 0 for none', async () => {
    for (const [AI_DAILY, asked] of [
      ['', 1],
      ['0', 0],
    ] as const) {
      const m = says({});
      await publish(await mk({ moderator: m, AI_DAILY }));
      expect(m, `"${AI_DAILY}"`).toHaveBeenCalledTimes(asked);
    }
  });
  it('sends whoever publishes a lot to a person instead of asking', async () => {
    const m = says({}),
      env = await mk({ moderator: m });
    const first = (await publish(env)).json.id;
    await sql(env, "UPDATE limits SET n = 30 WHERE k LIKE 'ai:d:%'");
    const later = (await publish(env, 'Teyzemin Evi')).json.id;
    expect(m).toHaveBeenCalledTimes(1);
    expect([(await row(env, first)).ai, (await row(env, later)).ai]).toEqual([1, 2]);
  });
  it('asks again on an update only when a name changed', async () => {
    const m = says({}),
      env = await mk({ moderator: m });
    const {
      json: { id, editKey },
    } = await publish(env);
    const put = (name: string) =>
      call(env, 'PUT', '/api/designs/' + id, {
        key: editKey,
        body: { house: fullHouse(name), author: 'Ayşe' },
      }) as Promise<any>;
    expect((await put('Dedemin Evi')).status).toBe(200);
    expect(m).toHaveBeenCalledTimes(1);
    m.mockResolvedValueOnce({ name: 'rude', author: 'ok' });
    expect((await put('Kötü Ad')).code).toBe('rude_text');
    expect((await row(env, id)).name).toBe('Dedemin Evi');
  });
});

describe('the later look', () => {
  it('hides a bad name that went through while the model was silent, and shows it to the admin', async () => {
    const env = await mk({ moderator: says(null) });
    const bad = (await publish(env, 'Kötü Ad')).json.id,
      fine = (await publish(env)).json.id;
    await recheck(env); // still silent
    expect(await row(env, bad)).toMatchObject({ ai: 0, status: 0 });
    env.moderator = async name => ({ name: name === 'Kötü Ad' ? 'rude' : 'ok', author: 'ok' });
    await recheck(env);
    expect(await row(env, bad)).toMatchObject({ ai: 2, status: 1, pub: false });
    expect(await row(env, fine)).toMatchObject({ ai: 1, status: 0, pub: true });
    expect((await admin(env, 'GET', 'queue?kind=flagged')).json.items.map((x: any) => x.id)).toEqual([bad]);
    await pass(env, bad);
    expect(await row(env, bad)).toMatchObject({ status: 0, pub: true });
    expect((await admin(env, 'GET', 'queue?kind=flagged')).json.items).toEqual([]);
  });
  it('one name that never gets an answer goes to a person and does not hold up the others', async () => {
    const env = await mk({ moderator: says(null) });
    const odd = (await publish(env, 'Garip Ad')).json.id,
      fine = (await publish(env)).json.id;
    env.moderator = async name => (name === 'Garip Ad' ? null : { name: 'ok', author: 'ok' });
    await recheck(env);
    expect([(await row(env, odd)).ai, (await row(env, fine)).ai]).toEqual([2, 1]);
  });
  it('leaves names alone that the admin has decided on', async () => {
    const m = says(null),
      env = await mk({ moderator: m });
    const id = (await publish(env)).json.id;
    await sql(env, 'UPDATE designs SET reviewed = true WHERE id = $1', [id]);
    m.mockClear();
    await recheck(env);
    expect(m).not.toHaveBeenCalled();
  });
});
