"""Draws the hero seal and the surface textures. Needs numpy, scipy and pillow.

Usage: python3 scripts/build-seal.py LAYERS
LAYERS, made by scripts/seal-layers.mjs, holds l0.png to l4.png: each line group of rosette.svg, and the W, in white on black at 1800 x 1800.
"""
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as blur

LAYERS, OUT, S = sys.argv[1], 'public/icons/', 1800
rng = np.random.default_rng(7)
f32 = np.float32
yy, xx = np.mgrid[0:S, 0:S].astype(f32)
x, y = (xx - S / 2) / (S / 1000), (yy - S / 2) / (S / 1000)  # the units of rosette.svg, centred
r, th = np.hypot(x, y), np.arctan2(y, x)
line = [np.asarray(Image.open(f'{LAYERS}/l{i}.png').convert('L'), f32) / 255 for i in range(5)]
step = lambda a, b, v: np.clip((v - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((v - a) / (b - a), 0, 1))
band = lambda a, b, s=1.6: step(a - s, a + s, r) * (1 - step(b - s, b + s, r))
noise = lambda s: (lambda n: n / n.std())(blur(rng.standard_normal((S, S)).astype(f32), s))

# Each ring is its own piece of material, at its own height.
outer, coral, pale, inner, disc = band(381, 484), band(255.5, 378), band(156.5, 252.5), band(91, 153.5), band(-9, 88)
levels = 9 * outer + 13 * coral + 9 * pale + 13 * inner + 17 * disc
grain, fine, brush = noise(1.5), noise(0.8), noise(0.9)
# Woven cloth: two sets of threads passing over and under.
p = 9.5
u, v = (x + y) / p, (x - y) / p
over = (np.floor(u) + np.floor(v)) % 2
thread = np.where(over > 0, np.sin(np.pi * (u % 1)), np.sin(np.pi * (v % 1)))
weave = np.sqrt(np.clip(thread, 0, 1))
# Turned metal: fine circular scratches.
turns = np.interp(r, np.linspace(0, 760, 6000), blur(rng.standard_normal(6000), 0.8)).astype(f32)
turns /= turns.std()
height = blur(levels, 1.0) + blur(sum(line[:4]), 0.8) * 3.4 + blur(line[4], 1.6) * 13
height += outer * weave * 4.6 + inner * weave * 4.6 + coral * (grain * 1.15 + fine * 0.3) + pale * turns * 0.16 + disc * fine * 0.05
gy, gx = np.gradient(height)
n = np.stack([-gx, -gy, np.full_like(gx, 1.5)], -1)
n /= np.linalg.norm(n, axis=-1, keepdims=True)
unit = lambda a: np.array(a, f32) / np.linalg.norm(a)
key, side, view = unit((-0.52, -0.72, 0.46)), unit((0.85, 0.35, 0.38)), np.array((0, 0, 1), f32)
lit = lambda l: np.clip(n @ l, 0, 1)
shine = lambda l, k: np.clip(n @ unit(l + view), 0, 1) ** k
# One soft lamp above and to the left. It falls away across the seal.
lamp = np.exp(-((x + 190) ** 2 + (y + 260) ** 2) / (2 * 360 ** 2))
glance = np.exp(-((x - 330) ** 2 + (y - 300) ** 2) / (2 * 170 ** 2))
fall = 0.13 + 1.36 * lamp + 0.2 * glance
cone = lambda a, k: np.abs(np.cos(th - a)) ** k
sheen = 1.15 * cone(-2.15, 22) + 0.5 * cone(-1.15, 60) + 0.35 * cone(-0.35, 40)

rgb = lambda s: (np.array([int(s[i:i + 2], 16) for i in (0, 2, 4)], f32) / 255) ** 2.2
mix = lambda a, b, m: a + (b - a) * m[..., None]
base = np.zeros((S, S, 3), f32) + rgb('0a4a4e')
base = mix(base, rgb('0c565a'), outer)
base = mix(base, rgb('11676a'), coral)
base = mix(base, rgb('1a7f7c'), pale)
base = mix(base, rgb('0b5053'), inner)
base = mix(base, rgb('0f6d6c'), disc)
ink = np.zeros_like(base)
for l, c in zip(line, ('9ff0db', 'ff8f6e', 'ffffff', '9ff0db', 'ffffff')):
    ink = np.maximum(ink, l[..., None] * rgb(c) * (1.35 if c == 'ff8f6e' else 1))
wet = np.clip(sum(line), 0, 1)
gloss = 0.30 + 0.35 * (outer + inner) + 0.35 * pale + 0.6 * disc
col = base * (0.3 + 1.25 * lit(key) + 0.28 * lit(side))[..., None] * fall[..., None]
col += (rgb('d9fff4') * (gloss * shine(key, 26) * 0.42)[..., None] + rgb('8fe3cf') * (0.10 * shine(side, 14))[..., None]) * fall[..., None]
col += rgb('d2fff2') * ((pale * 0.34 + disc * 0.30) * sheen * (1 + 0.10 * turns))[..., None] * fall[..., None]
spark = np.clip(grain * 0.7 + fine * 0.7 - 1.5, 0, 1) * coral
col += rgb('ffe3d6') * (spark * 0.7 * fall)[..., None]
col = col * (1 - 0.6 * wet[..., None]) + ink * (0.16 + 0.8 * lit(key))[..., None] * (0.12 + 0.82 * fall[..., None])
# Bevels between the rings catch the lamp as thin bright lines.
for e in (484, 378, 252.5, 153.5, 88):
    rim = np.exp(-((r - e) / 0.95) ** 2)
    col += rgb('e4fff7') * (rim * (0.04 + 1.0 * np.clip(-np.cos(th - 0.95), 0, 1) ** 3 + 0.25 * np.clip(np.cos(th - 0.8), 0, 1) ** 8))[..., None]
for e in (379.8, 254, 155, 89.6):
    col *= (1 - 0.72 * np.exp(-((r - e) / 1.3) ** 2))[..., None]
col = np.clip(col, 0, 1) ** (1 / 2.2)
face = 1 - step(484, 486, r)
drop = 0.5 * (1 - step(470, 500, np.hypot(x - 7, y - 11)))
alpha = np.maximum(face, drop * (1 - face))
img = np.dstack([col * face[..., None], alpha])
img = Image.fromarray((np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA')
for size in (1500, 840):
    img.resize((size, size), Image.LANCZOS).save(f'{OUT}seal-{size}.webp', quality=74, alpha_quality=80, method=6)

# Fine grain and woven cloth, as small tiles that repeat without a seam.
T = 240
g = blur(rng.standard_normal((T, T)), 0.55, mode='wrap')
g /= g.std()
def tile(v, name):
    a = np.dstack([np.where(v > 0, 255, 0), np.clip(np.abs(v), 0, 1) * 255 + 0.5]).astype(np.uint8)
    Image.fromarray(a, 'LA').save(OUT + name, optimize=True)
tile(g * 0.036, 'grain.png')
tile(g * 0.011, 'paper.png')
W = 96
wy, wx = np.mgrid[0:W, 0:W] / (W / 8)
o = (np.floor(wx) + np.floor(wy)) % 2
t = np.where(o > 0, np.sin(np.pi * (wx % 1)), np.sin(np.pi * (wy % 1)))
slope = np.where(o > 0, np.cos(np.pi * (wx % 1)), np.cos(np.pi * (wy % 1)))
tile(0.3 * slope * (0.4 + 0.6 * t) - 0.24 * (1 - t), 'weave.png')
