"""Shared helpers for the texture tools: downloads (cached outside the project), colour space, wrap filters."""
import json, os, tempfile, urllib.request, zipfile
from pathlib import Path
import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
HERE = Path(__file__).resolve().parent
SRC = HERE.parent.parent
OUT = SRC / 'public' / 'tex'
LAYERS_JSON = SRC / 'app' / 'data' / 'layers.json'
CACHE = Path(os.environ.get('TEX_CACHE') or Path(tempfile.gettempdir()) / 'tex-cache')
AGENT = {'User-Agent': 'texture-tool/1.0'}


def http(url, path):
    if not path.exists() or path.stat().st_size == 0:
        path.parent.mkdir(parents=True, exist_ok=True)
        req = urllib.request.Request(url, headers=AGENT)
        data = urllib.request.urlopen(req, timeout=300).read()
        tmp = path.with_suffix(path.suffix + '.part')
        tmp.write_bytes(data)
        tmp.replace(path)
    return path


def api(url, name):
    return json.loads(http(url, CACHE / 'api' / (name + '.json')).read_text(encoding='utf-8'))


def ph_info(asset):
    return api('https://api.polyhaven.com/info/' + asset, 'ph_info_' + asset)


def ph_map(asset, key, res='2k', exts=('jpg', 'png')):
    """Path of one Poly Haven map (downloaded once), or None when the asset has no such map."""
    files = api('https://api.polyhaven.com/files/' + asset, 'ph_files_' + asset)
    if key not in files:
        return None
    node = files[key]
    node = node.get(res) or node[sorted(node)[-1]]
    ext = next(e for e in exts if e in node)
    return http(node[ext]['url'], CACHE / ('ph_' + asset) / f'{key}_{res}.{ext}')


def ac_zip(asset, res='2K-JPG'):
    """Folder with the extracted images of an ambientCG asset."""
    folder = CACHE / ('ac_' + asset) / res
    if not folder.exists():
        z = http(f'https://ambientcg.com/get?file={asset}_{res}.zip', CACHE / ('ac_' + asset) / f'{res}.zip')
        tmp = folder.with_name(folder.name + '.tmp')
        tmp.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(z) as f:
            for n in f.namelist():
                if n.lower().endswith(('.jpg', '.png')) and '/' not in n and '\\' not in n:
                    (tmp / n).write_bytes(f.read(n))
        tmp.replace(folder)
    return folder


# ------------------------------------------------------------------ pixels
def load(path):
    """float32 0..1, HxW or HxWx3."""
    im = Image.open(path)
    if im.mode.startswith('I'):
        return np.asarray(im, dtype=np.float32) / 65535.0
    if im.mode not in ('L', 'RGB'):
        im = im.convert('RGB')
    return np.asarray(im, dtype=np.float32) / 255.0


def to_lin(s):
    return np.where(s <= 0.04045, s / 12.92, ((s + 0.055) / 1.055) ** 2.4).astype(np.float32)


def to_srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - 0.055).astype(np.float32)


def u8(a):
    return (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)


def save(a, path):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(u8(a)).save(path)


def blur(a, sigma):
    """Gaussian blur with wrap-around, so the result stays tileable."""
    if a.ndim == 3:
        return np.stack([blur(a[..., i], sigma) for i in range(a.shape[2])], axis=2)
    h, w = a.shape
    fy = np.fft.fftfreq(h)[:, None]
    fx = np.fft.rfftfreq(w)[None, :]
    g = np.exp(-2 * (np.pi * sigma) ** 2 * (fx * fx + fy * fy))
    return np.fft.irfft2(np.fft.rfft2(a) * g, s=a.shape).astype(np.float32)


def resize(a, w, h=None, wrap=True):
    """Lanczos on linear float data; wrap padding keeps tiles seamless."""
    h = h or w
    if a.ndim == 3:
        return np.stack([resize(a[..., i], w, h, wrap) for i in range(a.shape[2])], axis=2)
    sh, sw = a.shape
    if (sw, sh) == (w, h):
        return a.astype(np.float32)
    if not wrap:
        return np.asarray(Image.fromarray(a.astype(np.float32)).resize((w, h), Image.LANCZOS))
    py, px = max(8, round(8 * sh / h)), max(8, round(8 * sw / w))
    p = np.pad(a, ((py, py), (px, px)), mode='wrap').astype(np.float32)
    box = (px, py, px + sw, py + sh)
    return np.asarray(Image.fromarray(p).resize((w, h), Image.LANCZOS, box=box))


def smooth01(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def lum(c):
    return c[..., 0] * 0.2126 + c[..., 1] * 0.7152 + c[..., 2] * 0.0722


def hexcol(rgb_lin):
    r, g, b = u8(to_srgb(np.asarray(rgb_lin, np.float32)))
    return f'#{r:02x}{g:02x}{b:02x}'


def from_hex(s):
    return to_lin(np.array([int(s[i:i + 2], 16) / 255 for i in (1, 3, 5)], np.float32))
