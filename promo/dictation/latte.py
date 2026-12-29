import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter, map_coordinates

s = 1400
rng = np.random.default_rng(333)
y, x = np.mgrid[-s // 2 : s // 2, -s // 2 : s // 2] / (s / 2)
r = np.hypot(x, y)
a = np.arctan2(y, x)


def noise(k):
    f = gaussian_filter(rng.normal(size=r.shape), k)
    return f / f.std()


def band(r, c, w):
    return np.exp(-(((r - c) / w) ** 2))


def vec(v):
    return v[..., None]


def mix(f, g, t):
    return f * (1 - vec(t)) + g * vec(t)


def profile(x, p):
    return np.interp(x, *zip(*p))


# glazed cobalt saucer
sun = np.cos(a + 2.18)
v = (
    profile(
        r,
        [
            (0, 0.5),
            (0.55, 0.65),
            (0.7, 0.9),
            (0.79, 1.05),
            (0.92, 0.99),
            (0.967, 0.83),
            (0.975, 1),
            (0.98, 0.62),
            (0.991, 0.1),
        ],
    )
    - 0.28 * sun
)
out = vec(v) * [25, 65, 235]
out += vec(
    band(r, 0.971, 0.007) * (0.7 + sun * 0.55) * 140
    + band(r, 0.951, 0.005) * np.maximum(0, -sun) ** 4 * 120
    + band(r, 0.819, 0.082) * np.maximum(0, -sun) ** 10 * 100
)
out *= vec(1 - 0.7 * band(np.hypot(x - 0.08, y - 0.15), 0.55, 0.113))
# porcelain handle
h = ((x - 0.695) / 0.20) ** 2 + (y / 0.124) ** 2
out *= vec(
    1
    - 0.44
    * np.exp(-(((np.hypot((x - 0.72) / 0.22, (y - 0.06) / 0.174) - 0.73) / 0.44) ** 2))
)
out = mix(
    out,
    vec(217 + 27 * band(h, 0.56, 0.39) - 155 * band(h, 0.16, 0.1) - 65 * h**4 - y * 150)
    * [1, 0.99, 0.97],
    ((h < 1) & (h > 0.16)).astype(float),
)
# cup lip
v = profile(
    r,
    [
        (0, 220),
        (0.515, 163),
        (0.534, 179),
        (0.549, 245),
        (0.555, 252),
        (0.568, 215),
        (0.58, 150),
        (0.584, 130),
    ],
) + sun * profile(r, [(0, -40), (0.538, -38), (0.558, 5), (0.578, 46)])
out = mix(out, vec(v) * [1, 0.99, 0.95], (r < 0.584).astype(float))
f = noise(4)
z = noise(22)
d = r + 0.001 * f + 0.006 * z
milk = Image.new("L", (s, s))
draw = ImageDraw.Draw(milk)


def shape(X, Y):
    draw.polygon(
        [((u * 0.5 + 0.5) * s, (v * 0.5 + 0.5) * s) for u, v in zip(X, Y)], fill=245
    )


t = np.linspace(0, np.pi, 200)
for j in range(7):
    for sign in (1, -1):
        size = 0.374 - j * 0.026
        X = sign * (size * np.sin(t) + 0.012)
        Y = 0.315 - j * 0.060 - (0.485 - j * 0.057) * (1 - np.cos(t)) / 2
        shape(
            np.r_[X, X[::-1] * (0.928 - j * 0.011)],
            np.r_[Y, Y[::-1] - (0.024 + 0.003 * j) * np.sin(t)],
        )
t = np.linspace(-np.pi, np.pi, 200)
shape(
    0.164 * np.sin(t) ** 3,
    -0.235
    - 0.009 * (13 * np.cos(t) - 5 * np.cos(2 * t) - 2 * np.cos(3 * t) - np.cos(4 * t)),
)
shape([-0.011, -0.001, 0.018, 0.005], [-0.24, 0.417, 0.2, -0.23])
m = (
    map_coordinates(
        np.array(milk, dtype=float),
        [
            (y + 0.002 * f + 0.007 * z + 1) * s / 2,
            (x + 0.0015 * f + 0.004 * z + 1) * s / 2,
        ],
        order=1,
        mode="nearest",
    )
    / 255
)
cream = gaussian_filter(m, 1.7) * 0.77 + gaussian_filter(m, 11) * 0.3
v = (
    0.39
    + 0.24 * band(d, 0.474, 0.026)
    + 0.12 * np.cos(77 * d + 1.6 * np.sin(5 * a) + z) * band(d, 0.415, 0.1)
    + 0.063 * z
    + 0.028 * f
    - 0.28 * band(d, 0.519, 0.01)
)
v += 0.36 * gaussian_filter(m, 29)
coffee = mix(
    mix(np.array([75, 26, 8]), np.array([254, 176, 89]), v),
    np.array([255, 242, 212]),
    cream,
)
coffee *= vec(
    1 - 0.36 * band(r, 0.519, 0.009) - 0.2 * band(r, 0.507, 0.04) * np.maximum(sun, 0)
)
coffee += vec(
    115 * band(r, 0.515, 0.002) * np.maximum(0, -sun) ** 4 + noise(0) * 5 + noise(1) * 3
)
out = mix(out, coffee, (r < 0.522).astype(float))
out += vec(noise(0) * 2.2)
img = Image.fromarray(np.uint8(np.clip(out, 0, 255)))
img.putalpha(Image.fromarray(np.uint8(np.clip((0.985 - r) * 420, 0, 1) * 255)))
img.save("art/latte.webp", quality=94)
noiseImage = Image.fromarray(rng.integers(0, 255, (400, 400), dtype=np.uint8))
noiseImage.save("art/grain.jpg", quality=72)
