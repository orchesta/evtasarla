// PostgreSQL. With DATABASE_URL a real server through a connection pool; without it an embedded one (PGlite) for
// development and tests, so nothing has to be installed.
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

type Params = readonly unknown[];
export interface Queries {
  /** the first row, or null */
  one<T>(sql: string, params?: Params): Promise<T | null>;
  all<T>(sql: string, params?: Params): Promise<T[]>;
  /** number of changed rows */
  run(sql: string, params?: Params): Promise<number>;
}
export interface Db extends Queries {
  /** everything or nothing; the work must use the queries it is given */
  tx<T>(work: (q: Queries) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

interface Result {
  rows: unknown[];
  changed: number;
}
const queries = (send: (sql: string, params: Params) => Promise<Result>): Queries => ({
  one: async <T>(sql: string, params: Params = []) => ((await send(sql, params)).rows[0] as T) ?? null,
  all: async <T>(sql: string, params: Params = []) => (await send(sql, params)).rows as T[],
  run: async (sql, params = []) => (await send(sql, params)).changed,
});

export async function openPostgres(url: string): Promise<Db> {
  const { default: pg } = await import('pg');
  pg.types.setTypeParser(pg.types.builtins.INT8, Number); // our counts and times stay far below 2^53
  const pool = new pg.Pool({ connectionString: url, max: 10, statement_timeout: 15_000 });
  pool.on('error', e => console.error('database connection lost:', e.message));
  const on = (c: Pick<typeof pool, 'query'>) =>
    queries(async (sql, params) => {
      const r = await c.query(sql, [...params]);
      return { rows: r.rows, changed: r.rowCount ?? 0 };
    });
  const db: Db = {
    ...on(pool),
    async tx(work) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const out = await work(on(client as unknown as typeof pool));
        await client.query('COMMIT');
        return out;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
  await migrate(db, sql => pool.query(sql));
  return db;
}

type Lite = import('@electric-sql/pglite').PGlite;
function embedded(lite: Lite): Db {
  const on = (c: Pick<Lite, 'query'>) =>
    queries(async (sql, params) => {
      const r = await c.query(sql, [...params]);
      return { rows: r.rows, changed: r.affectedRows ?? 0 };
    });
  return {
    ...on(lite),
    tx: work => lite.transaction(t => work(on(t as unknown as Lite))),
    close: () => lite.close(),
  };
}
/** folder undefined = in memory. One process at a time may use a folder. */
export async function openEmbedded(folder?: string): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  if (folder) mkdirSync(folder, { recursive: true });
  const lite = await PGlite.create(folder);
  const db = embedded(lite);
  await migrate(db, sql => lite.exec(sql));
  return db;
}
let blank: Promise<Blob> | undefined;
/** for tests: an empty database in memory, copied from one that has its tables already */
export async function cloneEmbedded(): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  blank ??= (async () => {
    const lite = await PGlite.create();
    await migrate(embedded(lite), sql => lite.exec(sql));
    const dump = await lite.dumpDataDir('none');
    await lite.close();
    return dump;
  })();
  return embedded(await PGlite.create({ loadDataDir: await blank }));
}

/** Runs the files of server/migrations that this database has not seen yet, in order. */
async function migrate(db: Db, script: (sql: string) => Promise<unknown>): Promise<void> {
  await script('CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY)');
  const dir = join(import.meta.dirname, 'migrations'),
    done = new Set((await db.all<{ name: string }>('SELECT name FROM migrations')).map(m => m.name));
  for (const file of readdirSync(dir).sort()) {
    if (!file.endsWith('.sql') || done.has(file)) continue;
    await script(`BEGIN; ${readFileSync(join(dir, file), 'utf8')}; INSERT INTO migrations VALUES ('${file}'); COMMIT;`);
  }
}
