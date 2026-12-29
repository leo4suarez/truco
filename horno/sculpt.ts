// Esculpir: una figura se arma sumando huesos y bultos que se funden entre sí, como arcilla, y de ahí sale su malla.

import { normalize, sub, type V3 } from "../src/scene/math.ts";
import type { Mesher, Rgb } from "../src/scene/mesher.ts";

/** Distancia con signo a una forma: negativa adentro. */
export type Clay = (x: number, y: number, z: number) => number;

/** Un hueso: de `a` a `b`, con un radio en cada punta. */
export function bone(a: V3, b: V3, ra: number, rb = ra): Clay {
  const [dx, dy, dz] = sub(b, a);
  const l2 = dx * dx + dy * dy + dz * dz || 1e-9;
  return (x, y, z) => {
    const [px, py, pz] = [x - a[0], y - a[1], z - a[2]];
    const t = Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / l2));
    return Math.sqrt((px - dx * t) ** 2 + (py - dy * t) ** 2 + (pz - dz * t) ** 2) - ra - (rb - ra) * t;
  };
}

/** Varios huesos seguidos: cada punto con su radio. */
export const limb = (points: readonly (readonly [number, number, number, number])[], k = 0.6): Clay =>
  blend(points.slice(1).map((p, i) => bone([points[i][0], points[i][1], points[i][2]], [p[0], p[1], p[2]], points[i][3], p[3])), k);

/** Un bulto ovalado, girado `turn` en el plano de la pared. */
export function lump(at: V3, half: V3, turn = 0): Clay {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const least = Math.min(...half);
  return (x, y, z) => {
    const [px, py, pz] = [x - at[0], y - at[1], z - at[2]];
    const [u, v, w] = [(px * c + py * s) / half[0], (-px * s + py * c) / half[1], pz / half[2]];
    const k = Math.sqrt(u * u + v * v + w * w);
    // Aproximada, pero nunca se pasa: alcanza para fundir y para encontrar la piel.
    return k < 1e-6 ? -least : (k * (k - 1)) / Math.sqrt((u / half[0]) ** 2 + (v / half[1]) ** 2 + (w / half[2]) ** 2);
  };
}

/** Funde varias formas. `k`: hasta qué distancia se pegan. */
export function blend(shapes: readonly Clay[], k: number): Clay {
  return (x, y, z) => {
    let d = shapes[0](x, y, z);
    for (let i = 1; i < shapes.length; i++) {
      const e = shapes[i](x, y, z);
      const h = Math.max(k - Math.abs(d - e), 0) / k;
      d = Math.min(d, e) - h * h * k * 0.25;
    }
    return d;
  };
}

/** Le saca `b` a `a`, con el canto redondeado. */
export const carve = (a: Clay, b: Clay, k = 0.3): Clay => (x, y, z) => {
  const [d, e] = [a(x, y, z), -b(x, y, z)];
  const h = Math.max(k - Math.abs(d - e), 0) / k;
  return Math.max(d, e) + h * h * k * 0.25;
};

export interface Finish<K extends string> {
  material: K;
  tint: Rgb | ((p: V3) => Rgb);
  uv?: (p: V3) => [number, number];
}

/** La piel de `clay` dentro de la caja, con celdas de `cell`: un vértice por celda que la piel atraviesa, y los vecinos se unen. */
export function sculpt<K extends string>(m: Mesher<K>, clay: Clay, from: V3, to: V3, cell: number, { material, tint, uv = (p) => [p[0] + p[2] * 0.6, p[1] + p[2] * 0.3] }: Finish<K>): void {
  const [nx, ny, nz] = [0, 1, 2].map((i) => Math.ceil((to[i] - from[i]) / cell) + 1);
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const field = new Float32Array(nx * ny * nz);
  // De a bloques: si el centro está lejos de la piel, todo el bloque también.
  const B = 6;
  const far = cell * B * 0.9;
  for (let k0 = 0; k0 < nz; k0 += B) for (let j0 = 0; j0 < ny; j0 += B) for (let i0 = 0; i0 < nx; i0 += B) {
    const middle = clay(from[0] + (i0 + B / 2) * cell, from[1] + (j0 + B / 2) * cell, from[2] + (k0 + B / 2) * cell);
    const skip = Math.abs(middle) > far * 1.35;
    for (let k = k0; k < Math.min(nz, k0 + B); k++) for (let j = j0; j < Math.min(ny, j0 + B); j++) for (let i = i0; i < Math.min(nx, i0 + B); i++)
      field[at(i, j, k)] = skip ? middle : clay(from[0] + i * cell, from[1] + j * cell, from[2] + k * cell);
  }
  const ids = new Int32Array(nx * ny * nz).fill(-1);
  const e = cell * 0.35;
  for (let k = 0; k + 1 < nz; k++) for (let j = 0; j + 1 < ny; j++) for (let i = 0; i + 1 < nx; i++) {
    let [sx, sy, sz, n] = [0, 0, 0, 0];
    for (let c = 0; c < 8; c++) {
      const [x, y, z] = [c & 1, (c >> 1) & 1, c >> 2];
      const a = field[at(i + x, j + y, k + z)];
      for (const [bit, dx, dy, dz] of [[1, 1, 0, 0], [2, 0, 1, 0], [4, 0, 0, 1]]) {
        if (c & bit) continue;
        const b = field[at(i + x + dx, j + y + dy, k + z + dz)];
        if (a < 0 === b < 0) continue;
        const t = a / (a - b);
        sx += x + dx * t;
        sy += y + dy * t;
        sz += z + dz * t;
        n++;
      }
    }
    if (!n) continue;
    const p: V3 = [from[0] + (i + sx / n) * cell, from[1] + (j + sy / n) * cell, from[2] + (k + sz / n) * cell];
    const normal = normalize([clay(p[0] + e, p[1], p[2]) - clay(p[0] - e, p[1], p[2]), clay(p[0], p[1] + e, p[2]) - clay(p[0], p[1] - e, p[2]), clay(p[0], p[1], p[2] + e) - clay(p[0], p[1], p[2] - e)]);
    ids[at(i, j, k)] = m.vertex(p, normal, uv(p), typeof tint === "function" ? tint(p) : tint, material);
  }
  const face = (a: number, b: number, c: number, d: number, out: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (out) { m.triangle(a, b, c); m.triangle(a, c, d); }
    else { m.triangle(a, c, b); m.triangle(a, d, c); }
  };
  for (let k = 1; k + 1 < nz; k++) for (let j = 1; j + 1 < ny; j++) for (let i = 1; i + 1 < nx; i++) {
    const a = field[at(i, j, k)] < 0;
    if (a !== field[at(i + 1, j, k)] < 0) face(ids[at(i, j - 1, k - 1)], ids[at(i, j, k - 1)], ids[at(i, j, k)], ids[at(i, j - 1, k)], a);
    if (a !== field[at(i, j + 1, k)] < 0) face(ids[at(i - 1, j, k - 1)], ids[at(i - 1, j, k)], ids[at(i, j, k)], ids[at(i, j, k - 1)], a);
    if (a !== field[at(i, j, k + 1)] < 0) face(ids[at(i - 1, j - 1, k)], ids[at(i, j - 1, k)], ids[at(i, j, k)], ids[at(i - 1, j, k)], a);
  }
}

/** Un almohadón con esa silueta: `half` de medio grueso, con los bordes redondeados en `round`. */
export function pillow(outline: readonly (readonly [number, number])[], z: number, half: number, round: number): Clay {
  return (x, y, w) => {
    let best = Infinity;
    let inside = false;
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      const [ax, ay] = outline[j];
      const [bx, by] = outline[i];
      const [dx, dy] = [bx - ax, by - ay];
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, (x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2);
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    }
    const flat = (inside ? -1 : 1) * Math.sqrt(best) + round;
    const deep = Math.abs(w - z) - half + round;
    return Math.hypot(Math.max(flat, 0), Math.max(deep, 0)) + Math.min(Math.max(flat, deep), 0) - round;
  };
}
