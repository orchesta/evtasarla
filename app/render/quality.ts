// What can this device do, and how much do we ask of it?
import type { Detail, Level } from '../core/contracts.ts';

export interface Quality {
  detail: Detail;
  /** upper limit of drawn pixels */
  pixels: number;
  ratio: number;
  samples: number;
  shadow: number;
  texture: number;
  sharp: number;
  /** how often curved edges of the kit parts are split: rounder animals, jars and posts */
  curves: number;
  /** the finest colours from very close by */
  fine: boolean;
  /** the sharp textures always, not only from close by on a large screen */
  eager: boolean;
  still: boolean;
}
export const QUALITY: Record<Level, Quality> = {
  high: {
    detail: 'fine',
    pixels: 6.5e6,
    ratio: 2.5,
    samples: 4,
    shadow: 4096,
    texture: 512,
    sharp: 1024,
    curves: 2,
    fine: true,
    eager: true,
    still: true,
  },
  mid: {
    detail: 'high',
    pixels: 2.6e6,
    ratio: 1.75,
    samples: 4,
    shadow: 2048,
    texture: 512,
    sharp: 1024,
    curves: 1,
    fine: false,
    eager: false,
    still: true,
  },
  low: {
    detail: 'low',
    pixels: 0.9e6,
    ratio: 1.5,
    samples: 0,
    shadow: 1024,
    texture: 512,
    sharp: 512,
    curves: 0,
    fine: false,
    eager: false,
    still: true,
  },
};
export interface Probe {
  ok: boolean;
  software: boolean;
  /** a graphics unit that shares the processor's memory, as far as the browser tells */
  modest: boolean;
  maxTexture: number;
}
/** cheap check before the 3D code is even downloaded */
export function probeWebGL(): Probe {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return { ok: false, software: false, modest: false, maxTexture: 0 };
    // Firefox names the graphics unit right away and warns about the extension; the others say "WebKit WebGL" without it
    let name = String(gl.getParameter(gl.RENDERER));
    const info = /^webkit/i.test(name) && gl.getExtension('WEBGL_debug_renderer_info');
    if (info) name = String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL));
    const out = {
      ok: !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float'),
      software: /swiftshader|llvmpipe|software|basic render/i.test(name),
      modest: /intel(?!.*\barc\b)|radeon(\(tm\))? (vega \d+ )?graphics|mali|adreno|powervr/i.test(name),
      maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
    };
    gl.getExtension('WEBGL_lose_context')?.loseContext(); // phones allow only a few contexts
    return out;
  } catch {
    return { ok: false, software: false, modest: false, maxTexture: 0 };
  }
}
export function chooseLevel(p: Probe = probeWebGL()): Level {
  const memory = (navigator as { deviceMemory?: number }).deviceMemory,
    cores = navigator.hardwareConcurrency ?? 8; // memory: Chromium only
  if (p.software || p.maxTexture < 4096 || (memory !== undefined && memory <= 3) || cores <= 4) return 'low';
  const phone = Math.min(screen.width, screen.height) < 700;
  return phone || p.modest || cores < 8 || p.maxTexture < 8192 ? 'mid' : 'high';
}
/** in-app browsers: no reliable downloads or share sheet */
export function inAppBrowser(ua = navigator.userAgent): string | null {
  const m = /(Instagram|FBAN|FBAV|FB_IAB|musical_ly|TikTok|BytedanceWebview|Line\/|Twitter|LinkedInApp|Snapchat)/i.exec(
    ua,
  );
  if (m) return m[1];
  return /Android.*; wv\)/.test(ua) ? 'webview' : null;
}
/** 1 = films in full size, 2/3 = only smaller ones, 0 = this browser cannot write an MP4 */
export async function filmScale(width: number, height: number, fps: number): Promise<number> {
  if (typeof VideoEncoder === 'undefined') return 0;
  for (const k of [1, 2 / 3])
    for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42e028']) {
      try {
        const r = await VideoEncoder.isConfigSupported({
          codec,
          width: Math.round(width * k),
          height: Math.round(height * k),
          framerate: fps,
          bitrate: 6e6,
        });
        if (r.supported) return k;
      } catch {
        /* not this one */
      }
    }
  return 0;
}
