// Mallas construidas a mano: el fósforo (un torno con sección variable) y la caja.

import { MATCH_LENGTH } from "./layout.ts";
import { TAU, normalize, smooth, type V3 } from "./math.ts";

export interface Mesh {
  vertices: Float32Array<ArrayBuffer>;
  indices: Uint32Array<ArrayBuffer>;
}

class Builder {
  vertices: number[] = [];
  indices: number[] = [];
  constructor(readonly stride: number) {}

  get count() {
    return this.vertices.length / this.stride;
  }

  vertex(...values: number[]): number {
    const at = this.count;
    this.vertices.push(...values);
    return at;
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.indices.push(a, b, c, a, c, d);
  }

  build(): Mesh {
    return { vertices: new Float32Array(this.vertices), indices: new Uint32Array(this.indices) };
  }
}

/** Radio de un cuadrado de puntas redondeadas: exponente 2 = círculo, más alto = más cuadrado. */
function superellipse(angle: number, exponent: number) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const r = (Math.abs(c) ** exponent + Math.abs(s) ** exponent) ** (-1 / exponent);
  const n = normalize([
    0,
    Math.sign(c) * Math.abs(c * r) ** (exponent - 1),
    Math.sign(s) * Math.abs(s * r) ** (exponent - 1),
  ]);
  return { y: c * r, z: s * r, n };
}

export const MATCH_STRIDE = 7; // posición, normal, t a lo largo

/** Fósforo acostado sobre X: la cola en t = 0 y la cabeza en t = 1. */
export function matchMesh(options: { stick: number; head: number; headLength: number; round: boolean }): Mesh {
  const around = 20;
  const b = new Builder(MATCH_STRIDE);
  const headStart = 1 - options.headLength;
  const ts: number[] = [0, 0.012];
  for (let i = 1; i <= 15; i++) ts.push((headStart * i) / 16);
  for (let i = 0; i <= 14; i++) ts.push(headStart + options.headLength * Math.sin((i / 14) * (Math.PI / 2)));

  const radius = (t: number) => {
    if (t <= 0.0001) return options.stick * 0.9;
    if (t < headStart) return options.stick;
    const u = (t - headStart) / options.headLength;
    // Sube rápido desde el palito, engorda y se cierra en la punta.
    const body = Math.sqrt(Math.max(0, 1 - Math.max(0, (u - 0.42) / 0.58) ** 2.3));
    return options.stick * 1.02 + (options.head - options.stick * 1.02) * smooth(0, 0.3, u) - options.head * (1 - body);
  };
  const place = (t: number) => (t - 0.5) * MATCH_LENGTH;

  const rings = ts.map((t) => {
    const e = 0.004;
    const slope = (radius(Math.min(1, t + e)) - radius(Math.max(0, t - e))) / (place(Math.min(1, t + e)) - place(Math.max(0, t - e)));
    const roundness = options.round ? 1 : smooth(headStart - 0.02, headStart + options.headLength * 0.25, t);
    const first = b.count;
    for (let i = 0; i < around; i++) {
      const p = superellipse((i / around) * TAU, 6 + (2 - 6) * roundness);
      const r = Math.max(0.001, radius(t));
      const n = normalize([-slope, p.n[1], p.n[2]]);
      b.vertex(place(t), p.y * r, p.z * r, ...n, t);
    }
    return first;
  });
  for (let r = 0; r + 1 < rings.length; r++)
    for (let i = 0; i < around; i++) {
      const j = (i + 1) % around;
      b.quad(rings[r] + i, rings[r + 1] + i, rings[r + 1] + j, rings[r] + j);
    }
  const tail = b.vertex(place(0), 0, 0, -1, 0, 0, 0);
  const rim = b.count;
  for (let i = 0; i < around; i++) {
    const p = superellipse((i / around) * TAU, options.round ? 2 : 6);
    b.vertex(place(0), p.y * options.stick * 0.9, p.z * options.stick * 0.9, -1, 0, 0, 0);
  }
  for (let i = 0; i < around; i++) b.indices.push(tail, rim + i, rim + ((i + 1) % around));
  return b.build();
}

export const BOX_STRIDE = 10; // posición, normal, uv, material, pieza

/** Materiales de la caja, en el mismo orden que el shader. */
export const Material = { label: 0, striker: 1, back: 2, card: 3, tray: 4, trayEnd: 5 } as const;

/**
 * Caja de fósforos con la bandeja corriendo sobre X. La funda es un tubo de cartón
 * redondeado (pieza 0) y la bandeja un cajoncito (pieza 1).
 */
export function boxMesh(size: { length: number; width: number; height: number }): Mesh {
  const { length: L, width: W, height: H } = size;
  const b = new Builder(BOX_STRIDE);
  const wall = 0.075;

  const outline = (hw: number, hh: number, r: number) => {
    const points: { y: number; z: number; n: V3 }[] = [];
    // Ángulo desde +z girando hacia +y, -z y -y: una esquina por cuadrante.
    for (let k = 0; k < 4; k++)
      for (let i = 0; i <= 5; i++) {
        const angle = (k + i / 5) * (Math.PI / 2);
        const ny = Math.sin(angle);
        const nz = Math.cos(angle);
        const sy = k < 2 ? 1 : -1;
        const sz = k === 0 || k === 3 ? 1 : -1;
        points.push({ y: sy * (hh - r) + ny * r, z: sz * (hw - r) + nz * r, n: [0, ny, nz] });
      }
    return points;
  };

  const outer = outline(W / 2, H / 2, 0.13);
  const inner = outline(W / 2 - wall, H / 2 - wall, 0.06);
  const lift = H / 2;
  const uvOf = (x: number, z: number): [number, number] => [x / L + 0.5, z / W + 0.5];

  const n = outer.length;
  for (let i = 0; i < n; i++) {
    const p = outer[i];
    const q = outer[(i + 1) % n];
    const flat = Math.abs(p.y - q.y) < 1e-6 && Math.abs(p.z - q.z) > 1;
    const side = Math.abs(p.z - q.z) < 1e-6 && Math.abs(p.y - q.y) > 0.5;
    const material = side ? Material.striker : flat && p.y > 0 ? Material.label : flat ? Material.back : Material.label;
    const v = [p, q].flatMap((o) =>
      [-L / 2, L / 2].map((x) => {
        const uv = material === Material.striker ? [x / L + 0.5, o.y / H + 0.5] : uvOf(x, o.z);
        return b.vertex(x, o.y + lift, o.z, ...o.n, ...uv, material, 0);
      }),
    );
    b.quad(v[0], v[1], v[3], v[2]);
    // Cara de adentro
    const pi = inner[i];
    const qi = inner[(i + 1) % n];
    const w = [pi, qi].flatMap((o) =>
      [-L / 2, L / 2].map((x) => b.vertex(x, o.y + lift, o.z, -o.n[0], -o.n[1], -o.n[2], x / L + 0.5, o.z / W + 0.5, Material.card, 0)),
    );
    b.quad(w[0], w[2], w[3], w[1]);
    // Canto del cartón
    for (const end of [-1, 1]) {
      const x = (end * L) / 2;
      const c = [p, q, qi, pi].map((o) => b.vertex(x, o.y + lift, o.z, end, 0, 0, o.y, o.z, Material.card, 0));
      b.quad(c[0], c[1], c[2], c[3]);
    }
  }

  const slab = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, material: number) => {
    const faces: [V3, V3[]][] = [
      [[1, 0, 0], [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]],
      [[-1, 0, 0], [[x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0]]],
      [[0, 1, 0], [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]]],
      [[0, -1, 0], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]],
      [[0, 0, 1], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]],
      [[0, 0, -1], [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]],
    ];
    for (const [normal, points] of faces) {
      const id = points.map((p) => b.vertex(...p, ...normal, p[0], normal[1] === 0 ? p[1] : p[2], material, 1));
      b.quad(id[0], id[1], id[2], id[3]);
    }
  };
  const tl = L / 2 - 0.05;
  const tw = W / 2 - wall - 0.05;
  const floor = wall + 0.02;
  const rim = H - wall - 0.06;
  const t = 0.07;
  slab(-tl, floor, -tw, tl, floor + t, tw, Material.tray);
  slab(-tl, floor, -tw, tl, rim, -tw + t, Material.tray);
  slab(-tl, floor, tw - t, tl, rim, tw, Material.tray);
  slab(-tl, floor, -tw, -tl + t, rim, tw, Material.trayEnd);
  slab(tl - t, floor, -tw, tl, rim, tw, Material.trayEnd);
  return b.build();
}
