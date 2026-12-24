// Makes a photo small enough to send. Drawing it on a canvas also leaves its metadata behind: the place where it was
// taken, the time and the camera never leave the device.
import { PHOTO_RULES } from '../../api/types.ts';

export type ShrinkError = 'open' | 'small';
export class PhotoError extends Error {
  reason: ShrinkError;
  constructor(reason: ShrinkError) {
    super(reason);
    this.reason = reason;
  }
}
/** the size it is sent in: the long side fits the limit, nothing is made larger; null = too small to be useful */
export function targetSize(w: number, h: number): [number, number] | null {
  const k = Math.min(1, PHOTO_RULES.longSide / Math.max(w, h)),
    size: [number, number] = [Math.round(w * k), Math.round(h * k)];
  return Math.min(...size) < PHOTO_RULES.shortSide ? null : size;
}

export async function shrink(file: Blob): Promise<Blob> {
  let picture: ImageBitmap;
  try {
    picture = await createImageBitmap(file); // turned the way the camera was held
  } catch {
    throw new PhotoError('open');
  }
  try {
    const size = targetSize(picture.width, picture.height);
    if (!size) throw new PhotoError('small');
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = size;
    const pen = canvas.getContext('2d');
    if (!pen) throw new PhotoError('open');
    pen.fillStyle = '#fff'; // under a transparent PNG
    pen.fillRect(0, 0, ...size);
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(picture, 0, 0, ...size);
    for (const quality of [0.86, 0.75, 0.6]) {
      const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/jpeg', quality));
      if (blob && blob.size <= PHOTO_RULES.bytes) return blob;
    }
    throw new PhotoError('open');
  } finally {
    picture.close();
  }
}
