// Anonymous daily counters: (day, event, count), nothing about who.
import { EVENT_NAMES } from '../app/api/types.ts';
import {
  clientIp,
  dayOf,
  type Env,
  empty,
  fail,
  isReadOnly,
  memLimit,
  nowS,
  parseObject,
  readBytes,
  tooMany,
} from './http.ts';

const MAX_N = 10,
  PER_MINUTE = 60;

/** navigator.sendBeacon posts text/plain, so the content type is not checked; the Origin check still applies. */
export async function countEvent(req: Request, env: Env): Promise<Response> {
  if (!memLimit(env, 'e:' + clientIp(req), PER_MINUTE)) tooMany(60);
  const b = parseObject(await readBytes(req, 200));
  const n = b.n ?? 1;
  if (!(EVENT_NAMES as readonly string[]).includes(b.e)) fail(422, 'invalid_field', { field: 'e' });
  if (!Number.isInteger(n) || n < 1 || n > MAX_N) fail(422, 'invalid_field', { field: 'n' });
  if (!(await isReadOnly(env))) {
    await env.db.run(
      'INSERT INTO counters (day, event, n) VALUES ($1, $2, $3) ON CONFLICT (day, event) DO UPDATE SET n = counters.n + excluded.n',
      [dayOf(nowS(env)), b.e, n],
    );
  }
  return empty();
}
/** newest day first */
export async function counterTable(
  env: Env,
  days = 30,
): Promise<{ events: readonly string[]; days: { day: string; counts: Record<string, number> }[] }> {
  const rows = await env.db.all<{ day: string; event: string; n: number }>(
    'SELECT day, event, n FROM counters WHERE day > $1 ORDER BY day DESC',
    [dayOf(nowS(env) - days * 86400)],
  );
  const out: { day: string; counts: Record<string, number> }[] = [];
  for (const r of rows) {
    if (out[out.length - 1]?.day !== r.day) out.push({ day: r.day, counts: {} });
    out[out.length - 1].counts[r.event] = r.n;
  }
  return { events: EVENT_NAMES, days: out };
}
