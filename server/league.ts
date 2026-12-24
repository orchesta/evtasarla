// Province league: one season per calendar month (Turkey time).
// A province scores the sum of its best 20 designs of the month, at most 3 per device. A rated design brings its Bayes
// rating, one that nobody has rated yet brings a single point: publishing helps, being liked helps more.
import type { League, LeagueRow } from '../app/api/types.ts';
import { gated, imgUrl, SEED_OWNER } from './designs.ts';
import { dayOf, type Env, fail, json, nowS, TR_OFFSET } from './http.ts';

export const BEST_N = 20,
  PER_DEVICE = 3,
  UNRATED = 1;
const FEW_DESIGNS = 5;

export const monthOf = (s: number) => dayOf(s).slice(0, 7);
export function monthRange(month: string): [number, number] {
  const y = Number(month.slice(0, 4)),
    m = Number(month.slice(5, 7));
  return [Date.UTC(y, m - 1, 1) / 1000 - TR_OFFSET, Date.UTC(y, m, 1) / 1000 - TR_OFFSET];
}
const before = (month: string) => monthOf(monthRange(month)[0] - 1);

async function compute(env: Env, month: string): Promise<void> {
  const [from, to] = monthRange(month);
  await env.db.tx(async q => {
    await q.run("SELECT pg_advisory_xact_lock(hashtext('league'))"); // one at a time: the timer and the admin's button
    await q.run('DELETE FROM league WHERE month = $1', [month]);
    await q.run(
      `INSERT INTO league (month, province, designs, score, best)
       WITH m AS (SELECT id, province, owner, created, CASE WHEN rn > 0 THEN bayes ELSE ${UNRATED} END AS points FROM designs
                  WHERE pub AND province IS NOT NULL AND owner <> '${SEED_OWNER}' AND created >= $2 AND created < $3),
       d AS (SELECT *, row_number() OVER (PARTITION BY province, owner ORDER BY points DESC, created, id) AS dn,
                    count(*) OVER (PARTITION BY province) AS total FROM m),
       c AS (SELECT *, row_number() OVER (PARTITION BY province ORDER BY points DESC, created, id) AS pn
             FROM d WHERE dn <= ${PER_DEVICE})
       SELECT $1, province, max(total), sum(points), max(id) FILTER (WHERE pn = 1) FROM c WHERE pn <= ${BEST_N} GROUP BY province`,
      [month, from, to],
    );
    await q.run(
      'INSERT INTO league_run (month, updated) VALUES ($1, $2) ON CONFLICT (month) DO UPDATE SET updated = excluded.updated',
      [month, nowS(env)],
    );
  });
}
/** Run every 10 minutes. The finished month is closed during the first day of the next one, then frozen. */
export async function updateLeague(env: Env): Promise<void> {
  const t = nowS(env),
    month = monthOf(t);
  await compute(env, month);
  if (t - monthRange(month)[0] < 86400) await compute(env, before(month));
}

interface LeagueRowSql {
  province: number;
  designs: number;
  score: number;
  /** the best house; all null when it was deleted meanwhile */
  id: string | null;
  name: string;
  thumb_img: string | null;
  reviewed: boolean;
  status: number;
}
async function rows(env: Env, month: string): Promise<LeagueRow[]> {
  const found = await env.db.all<LeagueRowSql>(
    `SELECT l.province, l.designs, l.score, d.id, d.name, d.thumb_img, d.reviewed, d.status
     FROM league l LEFT JOIN designs d ON d.id = l.best WHERE l.month = $1 ORDER BY l.score DESC, l.designs DESC, l.province`,
    [month],
  );
  return found.map(r => ({
    province: r.province,
    designs: r.designs,
    score: Math.round(r.score * 100) / 100,
    best: r.id && r.status === 0 ? { id: r.id, name: r.name, thumb: gated(env, r) ? null : imgUrl(r.thumb_img) } : null,
  }));
}
export async function league(env: Env, q: URLSearchParams): Promise<Response> {
  const month = q.get('month') ?? monthOf(nowS(env));
  if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) fail(400, 'bad_filter', { field: 'month' });
  const run = await env.db.one<{ updated: number }>('SELECT updated FROM league_run WHERE month = $1', [month]);
  const out: League = { month, updated: run?.updated ?? null, rows: await rows(env, month) };
  if (out.rows.reduce((n, r) => n + r.designs, 0) < FEW_DESIGNS)
    out.previous = { month: before(month), rows: await rows(env, before(month)) };
  return json(out, 200, 'public, max-age=60, s-maxage=120, stale-while-revalidate=600');
}
