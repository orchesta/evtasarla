// Publishes the ready houses of app/data/houses.json under the author "evtasarla". Safe to run again: ids are fixed.
// A production server does it by itself at its first start; run this after the ready houses have changed.
//   node server/seed.ts [--images <dir>]      with the settings of the server (.env.example)
// <dir> may hold <readyId>.webp or <readyId>.jpg (4:5 poster) and <readyId>.og.jpg (1200x630).
// Without DATABASE_URL it writes to the development database; stop the development server first.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ReadyHouse } from '../app/core/model.ts';
import { getRow, type ImageKind, insertDesign, readMeta, SEED_OWNER, storeImage, usta } from './designs.ts';
import { type Env, Err, nowS, randomId, sha } from './http.ts';

export const SEED_AUTHOR = 'evtasarla';
/** ten characters of [0-9a-z], always the same for the same ready house */
export const seedId = (readyId: string) =>
  BigInt(
    '0x' +
      createHash('sha256')
        .update('seed:' + readyId)
        .digest('hex')
        .slice(0, 16),
  )
    .toString(36)
    .padStart(10, '0')
    .slice(-10);

async function seedOne(env: Env, ready: ReadyHouse, images?: string): Promise<void> {
  const id = seedId(ready.id);
  const m = readMeta(
    {
      author: SEED_AUTHOR,
      province: ready.province,
      lang: 'tr',
      house: { ...ready.house, name: ready.house.name || ready.title.tr },
    },
    { seed: true },
  );
  const score = usta(env, m.model),
    r = await getRow(env, id);
  if (r && r.owner !== SEED_OWNER) throw new Err(409, 'id_taken');
  if (!r)
    await insertDesign(
      env.db,
      // nobody ever gets the edit key of a ready house
      { id, keyHash: await sha(randomId(32)), owner: SEED_OWNER, parent: null, at: nowS(env), ai: 1 },
      m,
      score,
    );
  else if (r.name !== m.name || r.house !== m.house || r.province !== m.province || r.usta !== score)
    await env.db.run(
      'UPDATE designs SET name = $2, province = $3, style = $4, house = $5, usta = $6, updated = $7 WHERE id = $1',
      [id, m.name, m.province, m.style, m.house, score, nowS(env)],
    );
  for (const [kind, file] of [
    ['thumb', `${ready.id}.webp`],
    ['thumb', `${ready.id}.jpg`],
    ['og', `${ready.id}.og.jpg`],
  ] satisfies [ImageKind, string][]) {
    const path = images && join(images, file);
    if (path && existsSync(path)) await storeImage(env, id, kind, readFileSync(path));
  }
  await env.db.run('UPDATE designs SET reviewed = true WHERE id = $1', [id]);
}

export async function seed(
  env: Env,
  houses: ReadyHouse[],
  images?: string,
): Promise<{ done: string[]; failed: string[] }> {
  const done: string[] = [],
    failed: string[] = [];
  for (const ready of houses)
    try {
      await seedOne(env, ready, images);
      done.push(`${ready.id} -> /e/${seedId(ready.id)}`);
    } catch (e) {
      failed.push(`${ready.id}: ${e instanceof Err ? `${e.code} ${JSON.stringify(e.extra ?? '')}` : e}`);
    }
  return { done, failed };
}

const ready = (): ReadyHouse[] =>
  JSON.parse(readFileSync(join(import.meta.dirname, '..', 'app', 'data', 'houses.json'), 'utf8'));

/** a new site starts with the ready houses, so that the gallery is not empty */
export async function seedNew(env: Env): Promise<void> {
  if (await env.db.one('SELECT id FROM designs LIMIT 1')) return;
  const { done, failed } = await seed(env, ready());
  console.log(`${done.length} ready houses published`);
  for (const line of failed) console.error('FAILED', line);
}

if (import.meta.main) {
  const { configure } = await import('./config.ts');
  const i = process.argv.indexOf('--images');
  const { env, close } = await configure();
  const r = await seed(env, ready(), i < 0 ? undefined : process.argv[i + 1]);
  await close();
  for (const line of r.done) console.log(line);
  for (const line of r.failed) console.error('FAILED', line);
  console.log(`${r.done.length} published, ${r.failed.length} failed`);
  process.exitCode = r.failed.length ? 1 : 0;
}
