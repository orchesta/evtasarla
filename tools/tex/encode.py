"""AVIF through ffmpeg (libaom). _a is 4:2:0, _n is 4:4:4; full range, BT.709 matrix, sRGB transfer, signalled in the file."""
import os, shutil, subprocess, tempfile
from pathlib import Path
import numpy as np
from PIL import Image, ImageFile

ImageFile.MAXBLOCK = 1 << 24          # progressive JPEG of noisy images needs a larger buffer (format test)

FFMPEG = os.environ.get('FFMPEG') or shutil.which('ffmpeg') or 'ffmpeg'


def run(args):
    subprocess.run([FFMPEG, '-hide_banner', '-loglevel', 'error', '-y', *args], check=True)


def encode(arr8, path, crf, chroma, cpu=2):
    target = Path(path)
    path = target.with_name(f'{target.stem}.part{target.suffix}')     # the app may be reading: write aside, then rename
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as t:
        png = Path(t) / 'i.png'
        Image.fromarray(arr8).save(png)
        ext = path.suffix[1:]
        if ext == 'avif':
            run(['-i', str(png), '-vf', f'scale=out_color_matrix=bt709:out_range=pc:flags=accurate_rnd+full_chroma_int+lanczos,format=yuv{chroma}p',
                 '-c:v', 'libaom-av1', '-still-picture', '1', '-crf', str(crf), '-b:v', '0', '-cpu-used', str(cpu),
                 '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'iec61966-2-1', '-color_range', 'pc', str(path)])
        elif ext == 'webp':
            Image.fromarray(arr8).save(path, quality=crf, method=6)
        else:
            Image.fromarray(arr8).save(path, quality=crf, subsampling=0 if chroma == '444' else 2, optimize=True, progressive=True)
    path.replace(target)
    return target.stat().st_size


def decode_any(path):
    """float32 RGB 0..1"""
    path = Path(path)
    if path.suffix == '.avif':
        with tempfile.TemporaryDirectory() as t:
            png = Path(t) / 'o.png'
            run(['-i', str(path), '-vf', 'scale=in_color_matrix=bt709:in_range=pc:flags=accurate_rnd+full_chroma_int+full_chroma_inp,format=rgb24', str(png)])
            return np.asarray(Image.open(png).convert('RGB'), np.float32) / 255
    return np.asarray(Image.open(path).convert('RGB'), np.float32) / 255
