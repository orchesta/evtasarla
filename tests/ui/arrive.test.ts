import { beforeEach, expect, it, vi } from 'vitest';

const sent: { e: string; s?: string }[] = [],
  stored = new Map<string, string>();
beforeEach(() => {
  sent.length = 0;
  stored.clear();
  vi.stubGlobal('navigator', { sendBeacon: (_: string, body: string) => !!sent.push(JSON.parse(body)) });
  // Object.keys() gives the entries of a real Storage
  vi.stubGlobal(
    'sessionStorage',
    new Proxy(
      {
        getItem: (k: string) => stored.get(k) ?? null,
        setItem: (k: string, v: string) => stored.set(k, v),
        removeItem: (k: string) => stored.delete(k),
      },
      {
        ownKeys: () => [...stored.keys()],
        getOwnPropertyDescriptor: (_, k) => ({ value: stored.get(String(k)), enumerable: true, configurable: true }),
      },
    ),
  );
});
/** a page that is loaded: module state is new, the tab's storage stays */
async function open(query: string) {
  vi.resetModules();
  const m = await import('../../app/state/api.ts');
  m.arrive(query);
  return m;
}
const said = () => sent.splice(0).map(x => (x.s ? `${x.e}:${x.s}` : x.e));

it('keeps the source for the whole visit, also when the address has lost it', async () => {
  let m = await open('?il=53&utm_source=Google');
  m.countOnce('editor_open');
  m.countOnce('first_change');
  expect(said()).toEqual(['land:google', 'editor_open', 'first_change:google']);
  m = await open('');
  m.countOnce('first_change');
  m.api.event('publish_ok');
  expect(said()).toEqual(['publish_ok:google']);
});

it('counts a visit without a source, and one from an unknown place', async () => {
  await open('?il=53');
  expect(said()).toEqual(['land']);
  stored.clear();
  await open('?utm_source=bizim-mahalle');
  expect(said()).toEqual(['land:other']);
  expect([...stored.values()]).not.toContain('bizim-mahalle');
});

it('starts a new count when the same tab comes back from another source', async () => {
  (await open('?utm_source=google')).countOnce('first_change');
  await open('?utm_source=google');
  expect(said()).toEqual(['land:google', 'first_change:google']);
  (await open('?utm_source=instagram')).countOnce('first_change');
  expect(said()).toEqual(['land:instagram', 'first_change:instagram']);
});
