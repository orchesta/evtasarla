// Links that need no server: the whole house inside the URL fragment.
// Format: "1." + base64url(deflate-raw(JSON of the validated House)). The digit is the format version.
import { deflateSync, Inflate, strFromU8, strToU8 } from 'fflate';
import type { House } from './model.ts';
import { dropBadName, validateHouse } from './validate.ts';

/** bounds for hostile input: characters of the link, bytes after inflating */
export const SHARE_MAX_TEXT = 64 * 1024;
const MAX_BYTES = 96 * 1024,
  CHUNK = 512;

export function encodeHouse(house: House): string {
  const packed = deflateSync(strToU8(JSON.stringify(house)), { level: 9 });
  let bin = '';
  for (let i = 0; i < packed.length; i += 0x8000) bin += String.fromCharCode(...packed.subarray(i, i + 0x8000));
  return '1.' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Accepts the payload, with or without a leading "#d=". Null for anything that is not a valid house. */
export function decodeHouse(text: string): House | null {
  try {
    if (typeof text !== 'string' || text.length > SHARE_MAX_TEXT) return null;
    const m = /^(?:#?d=)?1\.([A-Za-z0-9_-]+)$/.exec(text);
    if (!m) return null;
    const bin = atob(m[1].replace(/-/g, '+').replace(/_/g, '/'));
    const data = Uint8Array.from(bin, c => c.charCodeAt(0));
    const parts: Uint8Array[] = [];
    let total = 0,
      done = false;
    const inflate = new Inflate((chunk, final) => {
      total += chunk.length;
      if (total > MAX_BYTES) throw new Error('too large'); // stops a decompression bomb early
      parts.push(chunk);
      done = final;
    });
    // fed in small pieces so that one step can never expand to much more than MAX_BYTES
    for (let i = 0; i < data.length; i += CHUNK) inflate.push(data.subarray(i, i + CHUNK), i + CHUNK >= data.length);
    if (!done) return null;
    const all = new Uint8Array(total);
    let o = 0;
    for (const p of parts) {
      all.set(p, o);
      o += p.length;
    }
    return validateHouse(dropBadName(JSON.parse(strFromU8(all)))).house;
  } catch {
    return null;
  }
}
