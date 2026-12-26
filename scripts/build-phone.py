"""Makes the lighter files that pages load on a phone, from the full ones. Run it after changing one of those.
Needs: pip install pillow fonttools brotli"""
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from PIL import Image, ImageDraw
from pathlib import Path

PUB = Path(__file__).resolve().parent.parent / 'public'
# Headings use one weight. The optical size axis stays, so large headings keep their shape.
font = instancer.instantiateVariableFont(TTFont(PUB / 'fonts/newsreader.woff2'), {'wght': 500})
font.flavor = 'woff2'
font.save(PUB / 'fonts/newsreader-500.woff2')
# The grain needs only a few steps of transparency.
for name, step in (('grain', 4), ('paper', 2)):
    light, alpha = Image.open(PUB / f'icons/{name}.png').convert('LA').split()
    alpha = alpha.point(lambda v: min(255, round(v / step) * step))
    light.paste(0, mask=alpha.point(lambda v: 255 if v == 0 else 0))
    Image.merge('RGBA', (light, light, light, alpha)).save(PUB / f'icons/{name}.webp', lossless=True, quality=100, method=6)
Image.open(PUB / 'icons/seal-840.webp').resize((560, 560), Image.LANCZOS).save(PUB / 'icons/seal-560.webp', quality=72, alpha_quality=80, method=6)
# The picture an iPhone shows while the installed app opens. The sizes are listed in src/app-shell.js too.
SCREENS = [(375, 667, 2), (414, 896, 2), (375, 812, 3), (414, 896, 3), (390, 844, 3), (393, 852, 3), (402, 874, 3), (420, 912, 3), (428, 926, 3), (430, 932, 3), (440, 956, 3)]
(PUB / 'icons/start').mkdir(exist_ok=True)
for w, h, d in SCREENS:
    W, H, k = w * d, h * d, d * 2.4 * 2
    im = Image.new('L', (W * 2, H * 2), 0)
    pen, ox, oy = ImageDraw.Draw(im), W - 24 * k, H - 20 * k
    for line in ([(2, 4), (15, 36), (24, 14)], [(24, 14), (33, 36), (46, 4)], [(10, 4), (19.5, 27)], [(38, 4), (28.5, 27)]):
        pen.line([(ox + x * k, oy + y * k) for x, y in line], fill=255, width=round(3.6 * k), joint='curve')
    out = Image.composite(Image.new('RGB', (W, H), '#fff'), Image.new('RGB', (W, H), '#071d20'), im.resize((W, H), Image.LANCZOS))
    out.quantize(16).save(PUB / f'icons/start/{w}x{h}-{d}.png', optimize=True)
