import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  publish: vi.fn(),
  update: vi.fn(),
  uploadImage: vi.fn(),
  editKey: vi.fn(),
  forget: vi.fn(),
}));
vi.mock('../../app/state/api.ts', () => ({ api }));
vi.mock('../../app/share/pictures.ts', () => ({
  viewerWith: async () => ({}),
  poster: async () => new Blob(['p']),
  linkPicture: async () => new Blob(['l']),
}));

const { ApiError } = await import('../../app/api/client.ts');
const { send } = await import('../../app/share/job.ts');
type Input = Parameters<typeof send>[1];
const input = { house: {}, author: 'Ayşe', remixOf: null } as unknown as Input;
const no = () => {};

beforeEach(() => {
  for (const f of Object.values(api)) f.mockReset();
  api.publish.mockResolvedValue({ design: { id: 'new', name: 'Ev' } });
  api.update.mockImplementation(async (id: string) => ({ id, name: 'Ev' }));
  api.uploadImage.mockResolvedValue({});
  api.editKey.mockReturnValue('key');
});

describe('a house on its way to the server', () => {
  it('is announced before its pictures are up', async () => {
    const order: string[] = [];
    api.uploadImage.mockImplementation(async () => void order.push('picture'));
    await send('d1', input, undefined, no, d => order.push(d.id));
    expect(order).toEqual(['new', 'picture', 'picture']);
  });

  it('sent twice at once becomes one house', async () => {
    const both = await Promise.all([send('d2', input, undefined, no, no), send('d2', input, undefined, no, no)]);
    expect(api.publish).toHaveBeenCalledTimes(1);
    expect(api.update).toHaveBeenCalledTimes(1);
    expect(both.map(s => [s.design.id, s.updated])).toEqual([
      ['new', false],
      ['new', true],
    ]);
  });

  it('is published anew when it is gone from the server, but not after another error', async () => {
    api.update.mockRejectedValueOnce(new ApiError('not_found', 404, false));
    expect((await send('d3', input, 'old', no, no)).updated).toBe(false);
    expect(api.forget).toHaveBeenCalledWith('old');
    api.publish.mockClear();
    api.update.mockRejectedValueOnce(new ApiError('network', 0, true));
    await expect(send('d3', input, 'old', no, no)).rejects.toMatchObject({ code: 'network' });
    expect(api.publish).not.toHaveBeenCalled();
  });

  it('survives lost pictures', async () => {
    api.uploadImage.mockRejectedValue(new ApiError('bad_image', 415, false));
    expect((await send('d4', input, undefined, no, no)).design.id).toBe('new');
  });
});
