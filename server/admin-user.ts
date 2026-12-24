// The people who may open /yonetim:
//   node server/admin-user.ts add <name>       asks for a password; for a known name it sets a new one
//   node server/admin-user.ts remove <name>
//   node server/admin-user.ts list
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { setAdmin } from './auth.ts';
import { openPostgres } from './db.ts';

const MIN_LENGTH = 12;

async function askPassword(): Promise<string> {
  let quiet = false;
  const out = new Writable({
    write(chunk, _, done) {
      if (!quiet) process.stderr.write(chunk);
      done();
    },
  });
  const rl = createInterface({ input: process.stdin, output: out, terminal: process.stdin.isTTY });
  const ask = async (question: string) => {
    process.stderr.write(question);
    quiet = true; // what is typed does not appear on the screen
    const answer = await rl.question('');
    quiet = false;
    process.stderr.write('\n');
    return answer;
  };
  try {
    const password = await ask(`Password, at least ${MIN_LENGTH} characters: `);
    if (password.length < MIN_LENGTH) throw new Error('too short');
    if (process.stdin.isTTY && (await ask('Once more: ')) !== password) throw new Error('the two are not the same');
    return password;
  } finally {
    rl.close();
  }
}

const [action, name = ''] = process.argv.slice(2),
  url = process.env.DATABASE_URL;
try {
  if (!url) throw new Error('DATABASE_URL is not set. The development server has its own account, see tools/dev.ts.');
  if (!['add', 'remove', 'list'].includes(action)) throw new Error('use: add <name>, remove <name> or list');
  const db = await openPostgres(url);
  try {
    if (action === 'add') {
      await setAdmin({ db }, name, await askPassword());
      console.log(`${name} may sign in at /yonetim`);
    } else if (action === 'remove')
      console.log((await db.run('DELETE FROM admins WHERE name = $1', [name])) ? 'removed' : 'no such name');
    else for (const a of await db.all<{ name: string }>('SELECT name FROM admins ORDER BY name')) console.log(a.name);
  } finally {
    await db.close();
  }
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
}
