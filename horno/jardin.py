# Guarda las capas del jardín: jardin.py entrada.raw ancho alto salida.webp
import sys
import numpy as np
from PIL import Image

raw, w, h, out = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
a = np.fromfile(raw, "<f4").reshape(h, w, 4).copy()
# Donde no hay hojas el color no se ve, pero se cuela en los niveles chicos: se rellena con el de al lado.
seen = a[..., 3] > 0.004
fill = np.where(seen[..., None], a[..., :3], 0)
weight = seen.astype(float)
for step in (1, 2, 4, 8, 16, 32):
    s = sum(np.roll(fill, (dy, dx), (0, 1)) for dy in (-step, 0, step) for dx in (-step, 0, step))
    n = sum(np.roll(weight, (dy, dx), (0, 1)) for dy in (-step, 0, step) for dx in (-step, 0, step))
    ready = (weight == 0) & (n > 0)
    fill[ready] = s[ready] / n[ready][:, None]
    weight[ready] = 1
# La luz va en escala comprimida: 1 en la lámina son 12 en la escena.
color = np.clip(fill / 12, 0, 1) ** (1 / 2.6)
rgba = np.concatenate([color, np.clip(a[..., 3:], 0, 1)], -1)
Image.fromarray((rgba * 255 + 0.5).astype("uint8"), "RGBA").save(out, quality=80, method=6, exact=True)
