"""Candidate sheet: several scans for one layer, lit like the app. python cand.py <out.jpg> id:tile[:rot] ..."""
import sys
from PIL import Image, ImageDraw
from common import ph_info
from process import prepare
import preview

W, H = 500, 500


def layer_of(spec):
    out, gain, mean = prepare(spec)
    from common import hexcol
    ly = preview.Layer.__new__(preview.Layer)
    ly.info = {'tile': spec['tile'], 'gain': gain, 'normal': 1.0, 'tint': hexcol(mean)}
    a, n = out[1024]
    ly.a, ly.n = preview.mips(a), preview.mips(n)
    return ly


def main():
    out, items = sys.argv[1], sys.argv[2:]
    sheet = Image.new('RGB', (len(items) * W, H * 2 + 16), (20, 20, 22))
    d = ImageDraw.Draw(sheet)
    for i, it in enumerate(items):
        p = it.split(':')
        tile = float(p[1]) if len(p) > 1 and p[1] else ph_info(p[0])['dimensions'][0] / 1000
        ly = layer_of({'id': p[0], 'tile': tile, 'rot': int(p[2]) if len(p) > 2 else 0})
        sheet.paste(preview.img(preview.closeup(ly, ly.info['tint'], W, 1.5)), (i * W, 16))
        sheet.paste(preview.img(preview.angled(ly, ly.info['tint'], W, H)), (i * W, 16 + H))
        d.text((i * W + 4, 2), f'{p[0]} {tile:.2f}m gain {ly.info["gain"]:.2f} {ly.info["tint"]}', fill=(255, 255, 255))
    sheet.save(out, quality=90)


if __name__ == '__main__':
    main()
