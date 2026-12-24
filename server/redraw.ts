// No byte of an uploaded file is kept: the picture is opened and drawn anew, and only the new file is stored. Whatever
// was hidden in the old one (a script, an archive, a broken header made for some viewer) stays behind.
import sharp from 'sharp';
import type { Img } from './images.ts';

sharp.cache(false);
sharp.concurrency(1); // several uploads at once must not take every core from the web server

const MAX_PIXELS = 2048 * 2048,
  SECONDS = 10;

/** cleanImage() has already checked type and size; null = it does not open as a picture */
export async function redraw(img: Img): Promise<Uint8Array | null> {
  try {
    const picture = sharp(img.bytes, { limitInputPixels: MAX_PIXELS, failOn: 'error', pages: 1 }).timeout({
      seconds: SECONDS,
    });
    return new Uint8Array(
      await (img.type === 'image/webp' ? picture.webp({ quality: 88 }) : picture.jpeg({ quality: 88 })).toBuffer(),
    );
  } catch {
    return null;
  }
}
