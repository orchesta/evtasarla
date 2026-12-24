// The short film of the house building itself, as an MP4 that WhatsApp and Instagram accept. Loaded only when somebody asks for it.
// Frames are drawn one after another as fast as the device can, not recorded in real time, so nothing is dropped.
import { BufferTarget, CanvasSource, Mp4OutputFormat, Output } from 'mediabunny';
import type { FilmOptions, FilmResult } from '../core/contracts.ts';

const BITRATE = 7_000_000; // six seconds stay well below the limit of a WhatsApp status

/** draws the picture for a moment (seconds) */
export type Draw = (t: number) => Promise<ImageData>;

/** `scale`: some phones only encode 720 pixels of width; the overlay still draws in the size that was asked for */
export async function encode(o: FilmOptions, scale: number, draw: Draw): Promise<FilmResult> {
  const c = document.createElement('canvas');
  c.width = Math.round(o.width * scale);
  c.height = Math.round(o.height * scale);
  const ctx = c.getContext('2d', { alpha: false })!,
    target = new BufferTarget();
  const out = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const source = new CanvasSource(c, { codec: 'avc', bitrate: BITRATE * scale, keyFrameInterval: 2 });
  out.addVideoTrack(source, { frameRate: o.fps });
  const stopped = () => {
    if (o.signal?.aborted) throw new DOMException('stopped', 'AbortError');
  };
  try {
    await out.start();
    const n = Math.round(o.seconds * o.fps);
    for (let i = 0; i < n; i++) {
      const t = i / o.fps;
      ctx.putImageData(await draw(t), 0, 0);
      stopped();
      if (o.overlay) {
        ctx.save();
        ctx.scale(scale, scale);
        o.overlay(ctx, t);
        ctx.restore();
      }
      await source.add(t, 1 / o.fps); // waits while the encoder is behind
      o.onProgress?.((i + 1) / n);
    }
    await out.finalize();
  } catch (e) {
    await out.cancel().catch(() => {});
    throw e;
  }
  return { blob: new Blob([target.buffer!], { type: 'video/mp4' }), ext: 'mp4' };
}
