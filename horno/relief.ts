// Un adorno con volumen a partir de su foto: el contorno marca hasta dónde llega y la panza sale de
// qué tan lejos del borde está cada punto, como un globo que se infla adentro de la silueta.

import { add, cross, normalize, scale, type V3 } from "../src/scene/math.ts";
import type { Mesher, Rgb, UvRect } from "../src/scene/mesher.ts";

export interface Outline {
  /** Contorno en píxeles del recorte, con la y para abajo. */
  p: readonly (readonly [number, number])[];
  /** Dónde queda en la habitación el píxel (0, 0) del recorte. */
  o: V3;
  /** Cuánto se avanza por cada píxel a la derecha y por cada píxel para abajo. */
  ax: V3;
  ay: V3;
}

export interface Shape {
  /** A cuánto del borde llega a su altura, en píxeles. Sin esto, la mitad de la parte más ancha. */
  soft?: number;
  /** Cuánto sobresale, en unidades de la habitación. Sin esto, lo mismo que `soft`: queda redondo. */
  deep?: number;
  /** De 0, plano con el canto redondeado, a 1, redondo del todo. */
  round?: number;
  /** Altura del canto. Si es negativa, no tiene: es algo suelto y se cierra por atrás. */
  rim?: number;
  /** Celdas del lado más largo. */
  cells?: number;
  /** Relieve propio de la figura, además de la panza. */
  detail?: (x: number, y: number, inside: number) => number;
}

/** Distancia con signo al contorno: positiva adentro. */
function distances(p: Outline["p"], nx: number, ny: number, at: (i: number, j: number) => readonly [number, number]): Float32Array {
  const out = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const [x, y] = at(i, j);
      let best = Infinity;
      let inside = false;
      for (let k = 0, l = p.length - 1; k < p.length; l = k++) {
        const [ax, ay] = p[l];
        const [bx, by] = p[k];
        const [dx, dy] = [bx - ax, by - ay];
        const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
        best = Math.min(best, (x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2);
        if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
      }
      out[j * nx + i] = (inside ? 1 : -1) * Math.sqrt(best);
    }
  return out;
}

export function relief<K extends string>(m: Mesher<K>, outline: Outline, uv: UvRect, size: readonly [number, number], material: K, tint: Rgb, shape: Shape = {}): void {
  const { p, o, ax, ay } = outline;
  const xs = p.map((q) => q[0]);
  const ys = p.map((q) => q[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const step = Math.max(x1 - x0, y1 - y0) / (shape.cells ?? 44);
  const [nx, ny] = [Math.ceil((x1 - x0) / step) + 3, Math.ceil((y1 - y0) / step) + 3];
  const at = (i: number, j: number) => [x0 + (i - 1) * step, y0 + (j - 1) * step] as const;
  const d = distances(p, nx, ny, at);
  const perPixel = Math.hypot(...ax);
  const soft = shape.soft ?? Math.max(...d) * 0.92;
  const deep = shape.deep ?? soft * perPixel;
  const round = shape.round ?? 1;
  const rim = shape.rim ?? -1;

  let h = d.map((v, i) => {
    const t = Math.min(1, Math.max(0, v / soft));
    const [x, y] = at(i % nx, Math.floor(i / nx));
    return deep * (round * Math.sqrt(1 - (1 - t) ** 2) + (1 - round) * Math.min(1, t * 1.4)) + (v > 0 ? (shape.detail?.(x, y, v) ?? 0) : 0);
  });
  // Sin esto se ve la línea del medio, donde se juntan las dos laderas.
  for (let pass = 0; pass < 3; pass++) {
    const last = h;
    h = h.map((v, i) => (d[i] < step * 1.5 ? v : (last[i - 1] + last[i + 1] + last[i - nx] + last[i + nx] + v * 2) / 6));
  }

  const right = normalize(ax);
  const up = normalize(scale(ay, -1));
  const out = normalize(cross(right, up));
  const place = (x: number, y: number, z: number): V3 => add(add(o, add(scale(ax, x), scale(ay, y))), scale(out, z));
  const spot = (x: number, y: number): [number, number] => [uv[0] + ((uv[2] - uv[0]) * x) / size[0], uv[1] + ((uv[3] - uv[1]) * y) / size[1]];
  const height = (i: number, j: number) => h[Math.min(ny - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))];
  const normal = (i: number, j: number, side: number): V3 => {
    const [gx, gy] = [(height(i + 1, j) - height(i - 1, j)) / (2 * step * perPixel), (height(i, j + 1) - height(i, j - 1)) / (2 * step * perPixel)];
    return normalize(add(scale(out, side), add(scale(right, -gx), scale(up, gy))));
  };

  for (const side of rim < 0 ? [1, -1] : [1]) {
    const lift = (v: number) => (side > 0 ? Math.max(rim, 0) + v : -v * 0.75);
    const nodes = new Map<number, number>();
    const node = (i: number, j: number): number => {
      const key = (j * nx + i) * 3;
      let v = nodes.get(key);
      if (v === undefined) {
        const [x, y] = at(i, j);
        nodes.set(key, (v = m.vertex(place(x, y, lift(height(i, j))), normal(i, j, side), spot(x, y), tint, material)));
      }
      return v;
    };
    const cutAt = (i: number, j: number, down: boolean): readonly [number, number] => {
      const [a, b] = [d[j * nx + i], d[(down ? j + 1 : j) * nx + (down ? i : i + 1)]];
      const t = a / (a - b);
      const [x, y] = at(i, j);
      return down ? [x, y + step * t] : [x + step * t, y];
    };
    // Hacia dónde se va el contorno en ese punto.
    const away = (i: number, j: number): V3 => {
      const v = (a: number, b: number) => d[Math.min(ny - 1, Math.max(0, b)) * nx + Math.min(nx - 1, Math.max(0, a))];
      const [gx, gy] = [v(i + 1, j) - v(i - 1, j), v(i, j + 1) - v(i, j - 1)];
      return normalize(add(add(scale(right, -gx), scale(up, gy)), scale(out, 1e-4)));
    };
    const cuts = new Map<number, number>();
    const cut = (i: number, j: number, down: boolean): number => {
      const key = (j * nx + i) * 3 + (down ? 2 : 1);
      let v = cuts.get(key);
      if (v === undefined) {
        const [x, y] = cutAt(i, j, down);
        cuts.set(key, (v = m.vertex(place(x, y, lift(0)), normalize(add(away(i, j), scale(out, side * 0.25))), spot(x, y), tint, material)));
      }
      return v;
    };
    for (let j = 0; j + 1 < ny; j++)
      for (let i = 0; i + 1 < nx; i++) {
        const ring = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]] as const;
        const inside = ring.map(([a, b]) => d[b * nx + a] > 0);
        if (!inside.some(Boolean)) continue;
        const polygon: number[] = [];
        const edge: (readonly [number, number, boolean])[] = [];
        for (let k = 0; k < 4; k++) {
          const l = (k + 1) % 4;
          if (inside[k]) polygon.push(node(...ring[k]));
          if (inside[k] === inside[l]) continue;
          const [a, b] = [ring[k], ring[l]];
          const e = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), a[0] === b[0]] as const;
          edge.push(e);
          polygon.push(cut(...e));
        }
        for (let k = 1; k + 1 < polygon.length; k++) m.triangle(polygon[0], polygon[k], polygon[k + 1]);
        // El canto, hasta la pared.
        if (rim > 0 && edge.length === 2) {
          const n = away(i, j);
          const wall = edge.flatMap((e) => {
            const [x, y] = cutAt(...e);
            return [rim, 0].map((z) => m.vertex(place(x, y, z), n, spot(x, y), scale(tint as V3, 0.8), material));
          });
          m.triangle(wall[0], wall[1], wall[3]);
          m.triangle(wall[0], wall[3], wall[2]);
        }
      }
  }
}
