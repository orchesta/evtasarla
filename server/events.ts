// Anonymous daily counters: (day, event, count), nothing about who. An event that came with a source is counted a second
// time as "event:source".
import { EVENT_NAMES, type EventName, SOURCED, SOURCES, type Source } from '../app/api/types.ts';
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
  const names: string[] = [b.e];
  // anybody can send anything here: only the names of the list become rows
  if (b.s != null && SOURCED.includes(b.e)) names.push(`${b.e}:${SOURCES.includes(b.s) ? b.s : 'other'}`);
  if (!(await isReadOnly(env))) {
    await env.db.run(
      `INSERT INTO counters (day, event, n) SELECT $1::text, unnest($2::text[]), $3::int
       ON CONFLICT (day, event) DO UPDATE SET n = counters.n + excluded.n`,
      [dayOf(nowS(env)), names, n],
    );
  }
  return empty();
}
interface CounterDay {
  day: string;
  counts: Record<string, number>;
  /** the same for the visits that came with a source, in the order of SOURCES */
  from: { source: Source; counts: Record<string, number> }[];
}
/** newest day first */
export async function counterTable(
  env: Env,
  days = 30,
): Promise<{ events: readonly EventName[]; sourced: readonly EventName[]; days: CounterDay[] }> {
  const rows = await env.db.all<{ day: string; event: string; n: number }>(
    'SELECT day, event, n FROM counters WHERE day > $1 ORDER BY day DESC',
    [dayOf(nowS(env) - days * 86400)],
  );
  const out: CounterDay[] = [];
  for (const r of rows) {
    if (out.at(-1)?.day !== r.day) out.push({ day: r.day, counts: {}, from: [] });
    const { counts, from } = out.at(-1)!;
    const [event, source] = r.event.split(':') as [EventName, Source?];
    if (!source) counts[event] = r.n;
    else {
      let f = from.find(x => x.source === source);
      if (!f) from.push((f = { source, counts: {} }));
      f.counts[event] = r.n;
    }
  }
  for (const d of out) d.from.sort((a, b) => SOURCES.indexOf(a.source) - SOURCES.indexOf(b.source));
  return { events: EVENT_NAMES, sourced: SOURCED, days: out };
}
