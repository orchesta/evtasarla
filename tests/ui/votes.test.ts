import { beforeEach, expect, it, vi } from 'vitest';

const rate = vi.hoisted(() => vi.fn());
vi.mock('../../app/state/api.ts', () => ({ api: { rate } }));
vi.mock('../../app/state/me.ts', () => ({ nameAfterTea: async () => {} }));

const data = new Map<string, string>();
let goOnline = () => {};
vi.stubGlobal('localStorage', {
  getItem: (k: string) => data.get(k) ?? null,
  setItem: (k: string, v: string) => void data.set(k, v),
});
vi.stubGlobal('addEventListener', (_: string, f: () => void) => {
  goOnline = f;
});
const { ApiError } = await import('../../app/api/client.ts');
const { myVote, pour } = await import('../../app/state/votes.ts');
const queue = () => JSON.parse(data.get('evtasarla.queue') ?? '{}');

beforeEach(async () => {
  data.clear();
  rate.mockReset().mockRejectedValueOnce(new ApiError('network', 0, true));
  expect(await pour('h', 4)).toBeNull();
  expect([myVote('h'), queue()]).toEqual([4, { h: 4 }]);
});
const online = async () => {
  goOnline();
  await vi.waitFor(() => expect(rate).toHaveBeenCalledTimes(2));
  await new Promise(done => setTimeout(done));
};

it('a tea poured offline is sent later', async () => {
  rate.mockResolvedValueOnce({ me: null });
  await online();
  expect([myVote('h'), queue()]).toEqual([4, {}]);
});
it.each(['busy', 'rate_limited', 'read_only'])('it keeps waiting while the server says %s', async code => {
  rate.mockRejectedValueOnce(new ApiError(code, 503, code === 'read_only'));
  await online();
  expect([myVote('h'), queue()]).toEqual([4, { h: 4 }]);
});
it('a tea refused for good does not look poured', async () => {
  rate.mockRejectedValueOnce(new ApiError('hidden', 410, false));
  await online();
  expect([myVote('h'), queue()]).toEqual([0, {}]);
});
