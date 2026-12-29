// El living de la casa de Saladillo, modelado sobre un video y cuatro fotos: la pared de la chimenea con sus
// dos ventanas, el rincón del sillón, el ropero y todo lo que está colgado o apoyado.
// Se mide en la unidad de las fotos: el panel de ladrillos tiene 100 de ancho, su borde de arriba está en
// y = 0 y la pared en z = 0. No llega al juego: de acá sale `living.bin`, ya con la luz calculada (ver `hornear.ts`).

import { add, cross, normalize, scale, seeded, sub, type V3 } from "../src/scene/math.ts";
import { Mesher, rgb, type Rgb, type UvRect } from "../src/scene/mesher.ts";
import { PAGE } from "../src/scene/cover.ts";
import { FAR_WALL, ROOM } from "../src/scene/saladillo-place.ts";
import { TROPHY, TROPHY_HALF } from "../src/scene/trophy.ts";
import { HORSE_BOX, calf, horse, onPanel, pouch, santa } from "./figures.ts";
import { KINDS, type Kind } from "./kinds.ts";
import { relief, type Outline } from "./relief.ts";
import { sculpt } from "./sculpt.ts";
import sheets from "../src/assets/saladillo/laminas.json" with { type: "json" };

type M = Mesher<Kind>;

export const HOUSE = { left: -339, right: 340, ceiling: 130, floor: -234, near: 430 };
const { left: LEFT, right: RIGHT, ceiling: CEILING, floor: FLOOR, near: NEAR } = HOUSE;
export const WINDOWS = [
  { x0: -285, x1: -135, y0: -117, y1: 11 },
  { x0: 133.5, x1: 292, y0: -118.5, y1: 6.5 },
] as const;
/** Lo que sobresale el revestimiento de abajo, y lo hundido que está el fondo de los ladrillos. */
export const WAINSCOT = { top: -109.6, out: 1.1 };
export const PANEL = { x: 50, bottom: -112, deep: -2.6 };

const WHITE: Rgb = [1, 1, 1];
const grey = (v: number): Rgb => [v, v, v];
const by = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];
const between3 = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const FRAME = rgb("#858d8a");
const POST = rgb("#40706a");
const SHUTTER = rgb("#7cb8a0");
const PINE: Rgb = [0.35, 0.102, 0.022];
const BRASS: Rgb = [0.62, 0.43, 0.19];
const IRON = rgb("#26211e");
const IVORY = rgb("#d9cda6");

type Sheet = keyof typeof sheets;
/** Un pedazo de una lámina, en fracciones. */
const piece = (name: Sheet, x0 = 0, y0 = 0, x1 = 1, y1 = 1): UvRect => {
  const [a, b, c, d] = sheets[name];
  return [a + (c - a) * x0, b + (d - b) * y0, a + (c - a) * x1, b + (d - b) * y1];
};

/** Cuatro ejes para poner algo inclinado: dónde va su origen y hacia dónde apuntan su x, su y y su z. */
interface Pose { at: V3; x: V3; y: V3; z: V3 }
const facing = (at: V3, yaw: number, lean = 0): Pose => {
  const x: V3 = [Math.cos(yaw), 0, -Math.sin(yaw)];
  const front: V3 = [Math.sin(yaw), 0, Math.cos(yaw)];
  const y = add(scale([0, 1, 0], Math.cos(lean)), scale(front, -Math.sin(lean)));
  return { at, x, y, z: cross(x, y) };
};

/** Un vértice: posición, normal, uv, color, material, brillo y a qué se mueve (0 quieto, 1 el cuadro, 2 su lámpara). */
export const STRIDE = 13;
const HUNG = 30;
export interface Part { vertices: Float32Array; indices: Uint32Array }

/** Junta mallas, cada una con su lugar, y parte los triángulos grandes: la luz se guarda en los vértices. */
export class Room {
  #vertices: number[] = [];
  #indices: number[] = [];

  add(build: (m: M) => void, { pose, engine = false, fine = 0 }: { pose?: Pose; engine?: boolean; fine?: number } = {}): void {
    const m = new Mesher<Kind>(KINDS);
    build(m);
    const { vertices, indices } = m.build();
    const base = this.#vertices.length / STRIDE;
    for (let i = 0; i < vertices.length; i += STRIDE) {
      let p: V3 = [vertices[i], vertices[i + 1], vertices[i + 2]];
      let n: V3 = [vertices[i + 3], vertices[i + 4], vertices[i + 5]];
      if (pose) {
        const turn = (v: V3) => add(add(scale(pose.x, v[0]), scale(pose.y, v[1])), scale(pose.z, v[2]));
        p = add(pose.at, turn(p));
        n = turn(n);
      }
      // El cuadro viene en centímetros de la mesa.
      if (engine) p = [p[0] / ROOM.scale, p[1] / ROOM.scale + ROOM.top, (p[2] - ROOM.edge) / ROOM.scale + ROOM.far];
      this.#vertices.push(...p, ...n, ...vertices.subarray(i + 6, i + STRIDE));
    }
    const add3 = fine ? this.#split(Array.from(indices, (i) => i + base), fine) : Array.from(indices, (i) => i + base);
    for (const i of add3) this.#indices.push(i);
  }

  /** Parte por el lado más largo hasta que ninguno pase de `most`. El largo no depende de qué triángulo pregunta, así que no quedan rendijas. */
  #split(indices: number[], most: number): number[] {
    const v = this.#vertices;
    const halves = new Map<number, number>();
    const long = (a: number, b: number) => (v[a * STRIDE] - v[b * STRIDE]) ** 2 + (v[a * STRIDE + 1] - v[b * STRIDE + 1]) ** 2 + (v[a * STRIDE + 2] - v[b * STRIDE + 2]) ** 2;
    const half = (a: number, b: number): number => {
      const key = Math.min(a, b) * 4194304 + Math.max(a, b);
      const known = halves.get(key);
      if (known !== undefined) return known;
      const id = v.length / STRIDE;
      for (let i = 0; i < STRIDE; i++) v.push(i === 10 || i === 12 ? v[a * STRIDE + i] : (v[a * STRIDE + i] + v[b * STRIDE + i]) / 2);
      const n = normalize([v[id * STRIDE + 3], v[id * STRIDE + 4], v[id * STRIDE + 5]]);
      for (let i = 0; i < 3; i++) v[id * STRIDE + 3 + i] = n[i];
      halves.set(key, id);
      return id;
    };
    const out: number[] = [];
    const stack = indices;
    while (stack.length) {
      const [c, b, a] = [stack.pop()!, stack.pop()!, stack.pop()!];
      const [ab, bc, ca] = [long(a, b), long(b, c), long(c, a)];
      const top = Math.max(ab, bc, ca);
      if (top <= most * most) out.push(a, b, c);
      else if (top === ab) { const h = half(a, b); stack.push(a, h, c, h, b, c); }
      else if (top === bc) { const h = half(b, c); stack.push(a, b, h, a, h, c); }
      else { const h = half(c, a); stack.push(a, b, h, h, b, c); }
    }
    return out;
  }

  build(): Part {
    // Cada triángulo, mirando para donde dicen sus normales; los que no tienen superficie no van.
    const v = this.#vertices;
    const indices: number[] = [];
    for (let t = 0; t < this.#indices.length; t += 3) {
      const [a, b, c] = [this.#indices[t], this.#indices[t + 1], this.#indices[t + 2]];
      const at = (i: number, k = 0): V3 => [v[i * STRIDE + k], v[i * STRIDE + k + 1], v[i * STRIDE + k + 2]];
      const n = cross(sub(at(b), at(a)), sub(at(c), at(a)));
      if (Math.hypot(...n) < 1e-7) continue;
      const m = add(add(at(a, 3), at(b, 3)), at(c, 3));
      if (n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < 0) indices.push(a, c, b);
      else indices.push(a, b, c);
    }
    return { vertices: new Float32Array(v), indices: new Uint32Array(indices) };
  }
}

/** Arco de una curva suave que pasa por los puntos. */
function curve(points: readonly V3[], steps = 6): V3[] {
  const at = (i: number) => points[Math.min(points.length - 1, Math.max(0, i))];
  const out: V3[] = [];
  for (let i = 0; i + 1 < points.length; i++)
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      out.push([0, 1, 2].map((j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3)) as V3);
    }
  return [...out, at(points.length - 1)];
}

/** Caño que cambia de grueso. `hollow`: se lo ve de adentro. */
function horn(m: M, points: readonly V3[], radii: readonly number[], kind: Kind, tint: (t: number, a: number) => Rgb, sides = 16, hollow = false): void {
  let up: V3 = [0.1, 0.1, 0.98];
  const rings = points.map((p, i) => {
    const dir = normalize(sub(points[Math.min(points.length - 1, i + 1)], points[Math.max(0, i - 1)]));
    const side = normalize(cross(dir, up));
    up = normalize(cross(side, dir));
    const t = i / (points.length - 1);
    const r = radii[Math.min(radii.length - 1, Math.floor(t * (radii.length - 1)))] * (1 - ((t * (radii.length - 1)) % 1)) + radii[Math.min(radii.length - 1, Math.floor(t * (radii.length - 1)) + 1)] * ((t * (radii.length - 1)) % 1);
    return { p, dir, ring: Array.from({ length: sides + 1 }, (_, k) => {
      const a = (k / sides) * Math.PI * 2;
      const n = add(scale(side, Math.cos(a)), scale(up, Math.sin(a)));
      return m.vertex(add(p, scale(n, r)), hollow ? scale(n, -1) : n, [t * 40, (k / sides) * 12], tint(t, a), kind);
    }) };
  });
  for (let i = 0; i + 1 < rings.length; i++)
    for (let k = 0; k < sides; k++) {
      const [a, b, c, d] = [rings[i].ring[k], rings[i + 1].ring[k], rings[i + 1].ring[k + 1], rings[i].ring[k + 1]];
      if (hollow) { m.triangle(a, c, b); m.triangle(a, d, c); }
      else { m.triangle(a, b, c); m.triangle(a, c, d); }
    }
}

type Tint = Rgb | ((u: number, v: number, p: V3) => Rgb);
interface Skin {
  kind: Kind;
  tint: Tint;
  uv?: (u: number, v: number, p: V3) => [number, number];
  /** −1 si la cara que se ve es la de atrás. */
  side?: 1 | -1;
  /** Qué pedazos van: sin esto, todos. */
  keep?: (u: number, v: number) => boolean;
}
/** Una superficie cualquiera, punto por punto. Las normales salen de los vecinos: queda toda suave. */
function skin(m: M, nu: number, nv: number, point: (u: number, v: number) => V3, { kind, tint, uv, side = 1, keep }: Skin): void {
  const e = 0.35;
  const ids = Array.from({ length: nv + 1 }, (_, j) => Array.from({ length: nu + 1 }, (_, i) => {
    const [u, v] = [i / nu, j / nv];
    const p = point(u, v);
    const raw = cross(sub(point(u + e / nu, v), point(u - e / nu, v)), sub(point(u, v + e / nv), point(u, v - e / nv)));
    return m.vertex(p, scale(normalize(add(raw, [0, 1e-9, 0])), side), uv?.(u, v, p) ?? [p[0] + p[2] * 0.6, p[1] + p[2] * 0.3], typeof tint === "function" ? tint(u, v, p) : tint, kind);
  }));
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      if (keep && !keep((i + 0.5) / nu, (j + 0.5) / nv)) continue;
      m.triangle(ids[j][i], ids[j][i + 1], ids[j + 1][i + 1]);
      m.triangle(ids[j][i], ids[j + 1][i + 1], ids[j + 1][i]);
    }
}
const bend = (v: number, k: number) => Math.sign(v) * Math.abs(v) ** k;
/** Algo tapizado: una caja de cantos blandos. `soft` va de casi cuadrada (0,1) a redonda (1). */
function puff(m: M, at: V3, half: V3, kind: Kind, tint: Tint, soft = 0.3, warp: (p: V3) => V3 = (p) => p, detail: [number, number] = [44, 26]): void {
  skin(m, detail[0], detail[1], (u, v) => {
    const a = u * Math.PI * 2;
    const b = (Math.min(1, Math.max(0, v)) - 0.5) * Math.PI * 0.998;
    const flat = bend(Math.cos(b), soft);
    return add(at, warp([half[0] * flat * bend(Math.cos(a), soft), half[1] * bend(Math.sin(b), soft), half[2] * flat * bend(Math.sin(a), soft)]));
  }, { kind, tint, side: -1 });
}
/** Un listón que puede arquearse: `mid` da el centro a lo largo, `half` medio alto y medio fondo. */
function lath(m: M, x0: number, x1: number, mid: (t: number) => readonly [y: number, z: number], [hy, hz]: readonly [number, number], tint: Tint): void {
  skin(m, 14, 20, (u, v) => {
    const [y, z] = mid(u);
    return [x0 + (x1 - x0) * u, y + hy * bend(Math.cos(v * Math.PI * 2), 0.35), z + hz * bend(Math.sin(v * Math.PI * 2), 0.35)];
  }, { kind: "wood", tint, uv: (u, v) => [u * 40, v * 9], side: -1 });
}
const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** Ruido parejo de una dimensión y media: alcanza para que nada quede planchado. */
const ripple = (x: number, y: number) => Math.sin(x * 1.7 + Math.sin(y * 1.3 + x * 0.4) * 1.6) * 0.5 + Math.sin(y * 2.3 - x * 0.9 + Math.sin(x * 2.1) * 1.2) * 0.5;

const fract = (v: number) => v - Math.floor(v);
const rough3 = (x: number, y: number, z: number) => fract(Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453);
/** Ruido suave en el espacio, de −1 a 1. */
function noise3(x: number, y: number, z: number): number {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const s = (t: number) => t * t * (3 - 2 * t);
  const [u, v, w] = [s(x - i), s(y - j), s(z - k)];
  let sum = 0;
  for (let c = 0; c < 8; c++) {
    const [a, b, d] = [c & 1, (c >> 1) & 1, c >> 2];
    sum += rough3(i + a, j + b, k + d) * (a ? u : 1 - u) * (b ? v : 1 - v) * (d ? w : 1 - w);
  }
  return sum * 2 - 1;
}
const lumpy = (p: V3, size: number, seed: number): number => {
  const q = scale(p, 1 / size);
  return noise3(q[0] + seed, q[1], q[2]) * 0.62 + noise3(q[0] * 2.3 + 7, q[1] * 2.3 + seed, q[2] * 2.3) * 0.38;
};

interface Block {
  /** Radio del canto, cuánto se aparta de lo parejo, de qué tamaño son esos bultos y cada cuánto va un vértice. */
  round?: number;
  rough?: number;
  lumps?: number;
  cell?: number;
  seed?: number;
  /** Caras que no van: "-z" es la de atrás. */
  skip?: string;
}
/** Un bloque con los cantos redondeados y la cara viva: ladrillo, piedra, tirante. En `uv`, la u corre a lo largo. */
function block(m: M, from: V3, to: V3, kind: Kind, tint: Rgb | ((p: V3) => Rgb), { round = 0.5, rough = 0, lumps = 5, cell = 4, seed = 0, skip = "" }: Block = {}): void {
  const size = sub(to, from);
  const r = Math.min(round, ...size.map((s) => s * 0.46));
  const long = size.indexOf(Math.max(...size));
  const lo = from.map((v) => v + r) as V3;
  const hi = to.map((v) => v - r) as V3;
  const ticks = [0, 1, 2].map((a) => {
    const n = Math.max(1, Math.round((hi[a] - lo[a]) / cell));
    return [from[a], from[a] + r * 0.42, ...Array.from({ length: n + 1 }, (_, i) => lo[a] + ((hi[a] - lo[a]) * i) / n), to[a] - r * 0.42, to[a]];
  });
  const slide = rough3(from[0], from[1] + seed, from[2]) * 90;
  for (let a = 0; a < 3; a++)
    for (const s of [-1, 1]) {
      if (skip.includes(`${s < 0 ? "-" : "+"}${"xyz"[a]}`)) continue;
      const [u, w] = [(a + 1) % 3, (a + 2) % 3];
      const ids = ticks[w].map((tw) => ticks[u].map((tu) => {
        const p: V3 = [0, 0, 0];
        p[a] = s < 0 ? from[a] : to[a];
        p[u] = tu;
        p[w] = tw;
        const q = p.map((v, i) => Math.min(hi[i], Math.max(lo[i], v))) as V3;
        let n = normalize(sub(p, q));
        let at = add(q, scale(n, r));
        if (rough) {
          const e = lumps * 0.12;
          const h = lumpy(at, lumps, seed);
          const g = [0, 1, 2].map((i) => { const o: V3 = [...at]; o[i] += e; return (lumpy(o, lumps, seed) - h) / e; }) as V3;
          const along = g[0] * n[0] + g[1] * n[1] + g[2] * n[2];
          at = add(at, scale(n, h * rough));
          n = normalize(sub(n, scale(sub(g, scale(n, along)), rough)));
        }
        const across = a === long ? w : a === w ? u : a === u ? w : [0, 1, 2].find((i) => i !== long && i !== a)!;
        const side = across === long ? [0, 1, 2].find((i) => i !== long && i !== a)! : across;
        const uv: [number, number] = a === long ? [p[u] * 0.35 + slide, p[w]] : [p[long] + slide, p[side] + a * 7.3 + slide * 0.31];
        return m.vertex(at, n, uv, typeof tint === "function" ? tint(at) : tint, kind);
      }));
      for (let j = 0; j + 1 < ticks[w].length; j++)
        for (let i = 0; i + 1 < ticks[u].length; i++) {
          const q = [ids[j][i], ids[j][i + 1], ids[j + 1][i + 1], ids[j + 1][i]];
          if (s > 0) { m.triangle(q[0], q[1], q[2]); m.triangle(q[0], q[2], q[3]); }
          else { m.triangle(q[0], q[2], q[1]); m.triangle(q[0], q[3], q[2]); }
        }
    }
}

/** Una fleje: de sección chata, como una herradura o una cinta. `face` es hacia dónde mira el lado ancho. */
function strap(m: M, points: readonly V3[], face: V3, wide: (t: number) => number, thick: number, kind: Kind, tint: Rgb): void {
  const sides = 12;
  const rings = points.map((p, i) => {
    const dir = normalize(sub(points[Math.min(points.length - 1, i + 1)], points[Math.max(0, i - 1)]));
    const side = normalize(cross(dir, face));
    const up = normalize(cross(side, dir));
    const t = i / (points.length - 1);
    return Array.from({ length: sides + 1 }, (_, k) => {
      const a = (k / sides) * Math.PI * 2;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const n = normalize(add(scale(side, Math.sign(c) * Math.abs(c) ** 1.6 / wide(t)), scale(up, Math.sign(s) * Math.abs(s) ** 1.6 / thick)));
      return m.vertex(add(p, add(scale(side, bend(c, 0.5) * wide(t)), scale(up, bend(s, 0.5) * thick))), n, [t * 30, k], tint, kind);
    });
  });
  for (let i = 0; i + 1 < rings.length; i++)
    for (let k = 0; k < sides; k++) {
      m.triangle(rings[i][k], rings[i + 1][k], rings[i + 1][k + 1]);
      m.triangle(rings[i][k], rings[i + 1][k + 1], rings[i][k + 1]);
    }
}

/** Soga de dos cabos retorcidos. */
function cord(m: M, points: readonly V3[], r: number, tint: Rgb): void {
  for (const phase of [0, Math.PI]) {
    let along = 0;
    m.tube(points.map((p, i): V3 => {
      const q = points[Math.max(0, i - 1)];
      along += Math.hypot(...sub(p, q));
      const dir = normalize(sub(points[Math.min(points.length - 1, i + 1)], q));
      const side = normalize(cross(dir, [0, 0, 1]));
      const a = along * (2.1 / r) * 0.5 + phase;
      return add(p, add(scale(side, Math.cos(a) * r * 0.5), [0, 0, Math.sin(a) * r * 0.5]));
    }), r * 0.62, "cloth", tint, 6);
  }
}

// ------------------------------------------------------------------ la casa

/** La pared del fondo, el revestimiento y el hueco de los ladrillos. Su color y su luz van en láminas propias. */
export function facade(): Part {
  const room = new Room();
  room.add((m) => {
    const xs = [LEFT, WINDOWS[0].x0, WINDOWS[0].x1, -PANEL.x, PANEL.x, WINDOWS[1].x0, WINDOWS[1].x1, RIGHT];
    const ys = [FLOOR, -205, PANEL.bottom, WINDOWS[1].y0, WINDOWS[0].y0, WAINSCOT.top - 0.7, WAINSCOT.top, 0, WINDOWS[1].y1, WINDOWS[0].y1, CEILING].sort((a, b) => a - b);
    const flat = (x0: number, x1: number, y0: number, y1: number, z0: number, z1 = z0) => m.quad([[x0, y0, z0], [x1, y0, z0], [x1, y1, z1], [x0, y1, z1]], "facade", WHITE);
    const hole = (x: number, y: number) => WINDOWS.some((w) => x > w.x0 && x < w.x1 && y > w.y0 && y < w.y1) || (Math.abs(x) < PANEL.x && y < 0 && y > -205);
    for (let i = 0; i + 1 < xs.length; i++)
      for (let j = 0; j + 1 < ys.length; j++) {
        if (hole((xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2)) continue;
        const low = ys[j + 1] <= WAINSCOT.top - 0.6;
        const lip = !low && ys[j] < WAINSCOT.top - 0.1;
        flat(xs[i], xs[i + 1], ys[j], ys[j + 1], low || lip ? WAINSCOT.out : 0, low ? WAINSCOT.out : 0);
      }
    // Sigue un poco por detrás del revoque: si no, en el borde se cuela la luz de afuera.
    flat(-PANEL.x - 4, PANEL.x + 4, PANEL.bottom - 4, 4, PANEL.deep);
  });
  return room.build();
}

function shell(r: Room): void {
  r.add((m) => {
    m.anchor = 0.1;
    // El filo del revoque alrededor de los ladrillos.
    const edge = rgb("#b3a27c");
    const [x, y, z] = [PANEL.x, PANEL.bottom, PANEL.deep];
    // Asoma apenas por delante y se mete por detrás: así no queda ninguna rendija por donde se vea la luz de afuera.
    const [side, top, back, front] = [x - 0.06, -0.06, z - 0.8, 0.5];
    m.quad([[-side, y, back], [-side, y, front], [-side, top, front], [-side, top, back]], "plaster", edge);
    m.quad([[side, y, front], [side, y, back], [side, top, back], [side, top, front]], "plaster", edge);
    m.quad([[-side, top, front], [side, top, front], [side, top, back], [-side, top, back]], "plaster", edge);
  }, { fine: 3 });
  r.add((m) => {
    m.anchor = 0.1;
    const cream = rgb("#d2caa8");
    const left = (z0: number, z1: number, y0: number, y1: number) => m.quad([[LEFT, y0, z1], [LEFT, y0, z0], [LEFT, y1, z0], [LEFT, y1, z1]], "plaster", cream, [-z1, y0, -z0, y1]);
    // El vano de la puerta al cuarto oscuro va de z = 138 a z = 214.
    left(0, 138, -112, CEILING);
    left(138, 214, 21, CEILING);
    left(214, NEAR, FLOOR, CEILING);
    m.quad([[RIGHT, FLOOR, 0], [RIGHT, FLOOR, NEAR], [RIGHT, CEILING, NEAR], [RIGHT, CEILING, 0]], "plaster", rgb("#cbc8ae"), [0, FLOOR, NEAR, CEILING]);
    m.quad([[LEFT, CEILING, 0], [RIGHT, CEILING, 0], [RIGHT, CEILING, NEAR], [LEFT, CEILING, NEAR]], "plaster", rgb("#d8d4c4"), [LEFT, 0, RIGHT, NEAR]);
    m.quad([[RIGHT, FLOOR, NEAR], [LEFT, FLOOR, NEAR], [LEFT, CEILING, NEAR], [RIGHT, CEILING, NEAR]], "plaster", rgb("#cdc5a8"), [LEFT, FLOOR, RIGHT, CEILING]);
    m.quad([[LEFT, FLOOR, NEAR], [RIGHT, FLOOR, NEAR], [RIGHT, FLOOR, 0], [LEFT, FLOOR, 0]], "floor", rgb("#8e8a80"), [LEFT, 0, RIGHT, NEAR]);
    // Zócalo oscuro.
    m.anchor = 0.4;
    for (const [x0, x1] of [[LEFT, -68], [68, RIGHT]]) m.box([x0, FLOOR, 0], [x1, -224, 2.6], "stone", rgb("#2b2f2c"), 0.4);
  }, { fine: 14 });

  // Machimbre de pino barnizado: tabla por tabla, con su canaleta.
  r.add((m) => {
    const random = seeded(5);
    for (let k = 0; k < 16; k++) {
      m.anchor = 0.62;
      const [z0, z1] = [k * 8.62 + 0.16, (k + 1) * 8.62 - 0.16];
      const tone = by(rgb("#a5623a"), 0.82 + random() * 0.4);
      block(m, [LEFT - 0.5, -231, z0], [LEFT + 2.4, -112, z1], "wood", tone, { round: 0.75, cell: 6, seed: k, skip: "-x -y" });
    }
    m.quad([[LEFT + 0.6, FLOOR, 138], [LEFT + 0.6, FLOOR, 0], [LEFT + 0.6, -112, 0], [LEFT + 0.6, -112, 138]], "dark", grey(0.03));
    block(m, [LEFT, -113.6, 0], [LEFT + 4.6, -110.4, 138], "wood", rgb("#7a4a33"), { round: 0.7, cell: 5 });
    block(m, [LEFT, -110.8, 0], [LEFT + 6.2, -108.9, 138], "wood", rgb("#8a563c"), { round: 0.6, cell: 5 });
    block(m, [LEFT, -231, 0], [LEFT + 4, -222, 138], "wood", rgb("#7d482e"), { round: 0.5, cell: 8 });
  });

  // La puerta al cuarto oscuro. Desde donde se mira apenas se adivina, pero por ahí se escapa la luz.
  r.add((m) => {
    m.anchor = 0.25;
    const green = rgb("#3d4a3e");
    for (const z of [138, 208]) m.box([LEFT - 14, FLOOR, z], [LEFT + 1.4, 21, z + 6], "enamel", green, 0.7);
    m.box([LEFT - 14, 15, 138], [LEFT + 1.4, 21, 214], "enamel", green, 0.7);
    m.quad([[LEFT - 14, FLOOR, 214], [LEFT - 14, FLOOR, 138], [LEFT - 14, 21, 138], [LEFT - 14, 21, 214]], "dark", grey(0.02));
  }, { fine: 14 });
}

function sash(m: M, w: number, y0: number, y1: number, handle: -1 | 0 | 1): void {
  // Una hoja, desde su borde izquierdo: bastidor con chaflán hacia el vidrio.
  const [stile, rail, d] = [9, 9.5, 4.2];
  const old = { round: 0.45, rough: 0.05, lumps: 9, cell: 5 };
  m.anchor = 0.42;
  block(m, [0, y0, 0], [stile, y1, d], "enamel", FRAME, { ...old, seed: 1 });
  block(m, [w - stile, y0, 0], [w, y1, d], "enamel", FRAME, { ...old, seed: 2 });
  block(m, [stile - 0.1, y0 + 0.05, 0.1], [w - stile + 0.1, y0 + rail + 2, d - 0.12], "enamel", FRAME, { ...old, seed: 3 });
  block(m, [stile - 0.1, y1 - rail, 0.1], [w - stile + 0.1, y1 - 0.05, d - 0.12], "enamel", FRAME, { ...old, seed: 4 });
  // Contravidrio en chaflán y masilla vieja.
  const [a, b, c, e] = [stile, w - stile, y0 + rail + 2, y1 - rail];
  const putty = rgb("#6a6a55");
  const bead = { round: 0.3, rough: 0.08, lumps: 3, cell: 4 };
  block(m, [a - 0.2, c, 0.6], [a + 1.1, e, 2.9], "enamel", putty, bead);
  block(m, [b - 1.1, c, 0.6], [b + 0.2, e, 2.9], "enamel", putty, bead);
  block(m, [a, c - 0.2, 0.6], [b, c + 1.1, 2.9], "enamel", putty, bead);
  block(m, [a, e - 1.1, 0.6], [b, e + 0.2, 2.9], "enamel", putty, bead);
  if (handle) {
    // La manija de anillo, en su chapita.
    const x = handle < 0 ? stile * 0.5 : w - stile * 0.5;
    const y = (y0 + y1) / 2 - 11;
    m.anchor = 0.7;
    const old = rgb("#7d6c50");
    block(m, [x - 1.4, y - 7, d - 0.2], [x + 1.4, y + 7, d + 0.55], "metal", by(old, 0.7), { round: 0.4, cell: 3 });
    for (const k of [-5.6, 5.6]) m.sphere([x, y + k, d + 0.5], 0.42, "metal", by(old, 0.6), 8);
    m.sphere([x, y + 1.5, d + 1.4], 1.3, "metal", old, 14);
    m.tube(Array.from({ length: 33 }, (_, i) => {
      const t = (i / 32) * Math.PI * 2;
      return [x + Math.sin(t) * 3.1, y - 2.4 + Math.cos(t) * 4.6, d + 2.2 + 0.3 * Math.cos(t)] as V3;
    }), 0.46, "metal", old, 9);
  }
  // Bisagras.
  const side = handle < 0 ? w + 0.4 : -0.4;
  m.anchor = 0.3;
  for (const y of [y0 + 15, y1 - 15]) m.lathe([side, y - 5, d - 0.6], [[0, 0], [0.9, 0], [0.95, 0.3], [0.95, 4.7], [0.7, 5], [0.95, 5.3], [0.95, 9.7], [0.9, 10], [0.4, 10.6], [0, 10.8]], "enamel", by(FRAME, 0.8), 12);
}

function shutter(m: M, w: number, y0: number, y1: number): void {
  m.anchor = 0.35;
  const old = { round: 0.4, rough: 0.05, lumps: 8, cell: 6 };
  block(m, [0, y0, 0], [4.4, y1, 3], "enamel", SHUTTER, old);
  block(m, [w - 4.4, y0, 0], [w, y1, 3], "enamel", SHUTTER, old);
  for (const y of [y0, y1 - 6]) block(m, [4, y, 0], [w - 4, y + 6, 3], "enamel", SHUTTER, old);
  // Tablitas inclinadas, con luz entre una y otra.
  const n = Math.round((y1 - y0 - 12) / 3.5);
  const nx = 7;
  for (let i = 0; i < n; i++) {
    const y = y0 + 6 + ((y1 - y0 - 12) * (i + 0.5)) / n;
    const sag = (rough3(i, 3, 1) - 0.5) * 0.35;
    const cut: readonly (readonly [number, number])[] = [[-2.1, 3.2], [-1.7, 3.35], [1.75, 0.3], [1.5, -0.1], [-2.1, 3.0]];
    for (let k = 0; k + 1 < cut.length; k++) {
      const [[ya, za], [yb, zb]] = [cut[k], cut[k + 1]];
      const l = Math.hypot(yb - ya, zb - za);
      const normal: V3 = [0, (za - zb) / l, (yb - ya) / l];
      const rows = [[ya, za], [yb, zb]].map(([dy, z]) => Array.from({ length: nx + 1 }, (_, q) => m.vertex([4 + ((w - 8) * q) / nx, y + dy + sag * (q / nx), z], normal, [q * 5 + i * 9, dy + i * 3.1], SHUTTER, "enamel")));
      for (let q = 0; q < nx; q++) { m.triangle(rows[0][q], rows[0][q + 1], rows[1][q + 1]); m.triangle(rows[0][q], rows[1][q + 1], rows[1][q]); }
    }
  }
}

function windows(r: Room, glass: Room): void {
  const pane = (pose: Pose, w: number, y0: number, y1: number) =>
    glass.add((m) => m.quad([[8.8, y0 + 11.3, 1.6], [w - 8.8, y0 + 11.3, 1.6], [w - 8.8, y1 - 9.3, 1.6], [8.8, y1 - 9.3, 1.6]], "glass", WHITE, [0, y1 - y0, w, 0]), { pose });

  WINDOWS.forEach(({ x0, x1, y0, y1 }, side) => {
    r.add((m) => {
      m.anchor = 0.35;
      // Marco amurado, y el espesor de la pared hacia afuera.
      const [f, z0, z1] = [6.5, -7, 1.9];
      const old = { round: 0.5, rough: 0.07, lumps: 9, cell: 5 };
      block(m, [x0, y0, z0], [x0 + f, y1, z1], "enamel", FRAME, { ...old, seed: 11 });
      block(m, [x1 - f, y0, z0], [x1, y1, z1], "enamel", FRAME, { ...old, seed: 12 });
      block(m, [x0 + 0.1, y1 - f, z0], [x1 - 0.1, y1 - 0.05, z1 - 0.1], "enamel", FRAME, { ...old, seed: 13 });
      block(m, [x0 + 0.1, y0 + 0.05, z0], [x1 - 0.1, y0 + 4, z1 - 0.1], "enamel", FRAME, { ...old, seed: 14 });
      m.anchor = 0.05;
      const reveal = rgb("#c9cdbd");
      block(m, [x0 - 4, y0 - 4, -30], [x0 + 1, y1 + 4, -7], "plaster", reveal, { round: 0.6, cell: 7 });
      block(m, [x1 - 1, y0 - 4, -30], [x1 + 4, y1 + 4, -7], "plaster", reveal, { round: 0.6, cell: 7 });
      block(m, [x0 - 4, y1 - 1, -30], [x1 + 4, y1 + 4, -7], "plaster", rgb("#7a8878"), { round: 0.6, cell: 7 });
      block(m, [x0 - 4, y0 - 6, -34], [x1 + 4, y0 + 1, -7], "stone", rgb("#c8c6ba"), { round: 0.7, rough: 0.2, cell: 6 });
      // Los parantes de afuera, verde oscuro, con su canto comido.
      m.anchor = 0.3;
      for (const [a, b] of side ? [[174.5, 184], [235, 243.5]] : [[-245, -234], [-188.5, -174]])
        block(m, [a, y0 - 1, -19], [b, y1, -11], "enamel", POST, { round: 0.6, rough: 0.08, lumps: 8, cell: 5 });
    });
  });

  const [l, d] = WINDOWS;
  const top = [l.y1 - 6, d.y1 - 5.5];
  const low = [l.y0 + 3.5, d.y0 + 3.5];
  // Izquierda: una hoja cerrada y la otra abierta para adentro.
  const closed: Pose = facing([l.x0 + 5, 0, -2], 0);
  r.add((m) => sash(m, 72, low[0], top[0], 0), { pose: closed });
  pane(closed, 72, low[0], top[0]);
  const swing = Math.atan2(50, -40);
  // La hoja abierta gira sobre su bisagra derecha: su x va de la bisagra a la punta.
  const open: Pose = { at: [-139 - Math.cos(Math.PI - swing) * 66, 0, 1 + Math.sin(swing) * 66], x: [Math.cos(Math.PI - swing), 0, -Math.sin(swing)], y: [0, 1, 0], z: [Math.sin(swing), 0, Math.cos(Math.PI - swing)] };
  r.add((m) => sash(m, 66, low[0], top[0], -1), { pose: open });
  pane(open, 66, low[0], top[0]);
  // Derecha: las dos cerradas, una montada sobre la otra con su tapajuntas.
  for (const [x, w, z, h] of [[d.x0 + 4, 75, -2, 0], [d.x0 + 80.5, 74, -0.4, -1]] as const) {
    const pose = facing([x, 0, z], 0);
    r.add((m) => sash(m, w, low[1], top[1], h), { pose });
    pane(pose, w, low[1], top[1]);
  }
  r.add((m) => { m.anchor = 0.3; block(m, [d.x0 + 77.5, low[1], -3.4], [d.x0 + 82, top[1], -1.7], "enamel", by(FRAME, 0.8), { round: 0.4, rough: 0.05, lumps: 9, cell: 5, seed: 21 }); });
  // Celosías: la del medio de cada ventana se ve de frente; la de la otra punta, abierta para afuera.
  r.add((m) => shutter(m, 44, l.y0 + 2, l.y1 - 2), { pose: facing([l.x0 + 1, 0, -31], 0.16) });
  r.add((m) => shutter(m, 42, d.y0 + 2, d.y1 - 2), { pose: facing([d.x0 + 1, 0, -23], 0.1) });
  r.add((m) => shutter(m, 47, d.y0 + 2, d.y1 - 2), { pose: facing([d.x1 - 3, 0, -23], 1.05) });
}

// ------------------------------------------------------------------ la chimenea

/** Los ladrillos del panel, fila por fila: dónde empieza y dónde termina cada uno, medido sobre la foto. */
const COURSES: readonly (readonly [top: number, low: number, spans: readonly (readonly [number, number])[]])[] = [
  [-0.1, -6.2, [[-50, -41.5], [-38.8, -24], [-21.2, -7], [-4.6, 9], [10.4, 27], [29.8, 43], [45.8, 50]]],
  [-8.8, -15.7, [[-50, -30.6], [-29, -20], [-17.6, 13], [15.9, 30], [31.4, 46], [48.3, 50]]],
  [-18.8, -26.1, [[-50, -33.4], [-29.7, 0], [2.4, 33], [35.8, 50]]],
  [-28.8, -35.7, [[-50, -37.9], [-33.6, -17.4], [-12.7, 17.6], [20.4, 50]]],
  [-38.4, -45.2, [[-50, -31.9], [-27.2, 3.6], [6.4, 22], [24.8, 50]]],
  [-47.8, -54.2, [[-47, -17.9], [-13.7, 15.2], [17.8, 48.6]]],
  [-57.3, -63.7, [[-50, -31.8], [-29.6, -12.8], [-9.6, 20.2], [22.8, 50]]],
  [-66.4, -73.2, [[-50, -16.8], [-14.2, 18.6], [21.8, 50]]],
  [-75.8, -82.7, [[-48, -33.9], [-31.6, -1.4], [1.9, 33.2], [35.4, 50]]],
  [-85.3, -91.2, [[-47.5, -17.4], [-13.6, 17.6], [21.4, 50]]],
  [-94.9, -101.2, [[-50, -32.4], [-28.6, 2.2], [4.4, 35.2], [37.8, 50]]],
  [-104.3, -111, [[-47.5, -18.4], [-14.2, 15.2], [18.8, 50]]],
];

/** Los ladrillos de la chimenea, todos de la misma camada: gastados, entre el morado y el marrón. */
const OLD_BRICK = ["#5e4338", "#66483c", "#553f38", "#6b4a3b", "#53443d", "#73503f", "#5d453c"].map(rgb);
function bricks(r: Room): void {
  const tones = OLD_BRICK;
  const lime = rgb("#b9ae97");
  r.add((m) => {
    let n = 0;
    for (const [top, low, spans] of COURSES) for (const [x0, x1] of spans) {
      n++;
      const tone = by(tones[Math.floor(rough3(n, 2, 9) * tones.length)], 0.8 + rough3(n, 5, 1) * 0.45);
      const front = -0.35 + rough3(n, 1, 4) * 0.75;
      m.anchor = 0.12 + rough3(n, 8, 8) * 0.1;
      block(m, [x0, low, PANEL.deep - 1.4], [x1, top, front], "brick", (p) => {
        // Cal que chorreó del revoque en las puntas, y el horneado desparejo.
        const chalk = smooth(0.18, 0.5, lumpy(p, 2.4, 3) + smooth(44, 50, Math.abs(p[0])) * 0.55 + smooth(-5, 0, p[1]) * 0.25 - 0.32);
        const fired = by(tone, 1 + 0.32 * lumpy(p, 7, n));
        return between3(fired, lime, chalk * 0.75);
      }, { round: 0.95, rough: 0.42, lumps: 3.6, cell: 1.3, seed: n, skip: "-z" });
    }
  });
}

function chimney(r: Room): void {
  bricks(r);
  r.add((m) => {
    // Repisa de piedra marrón pulida, en dos escalones.
    m.anchor = 0.62;
    const slabTone = rgb("#a07e5c");
    block(m, [-64, -109.9, -1], [64, -106.4, 14.8], "stone", slabTone, { round: 0.55, rough: 0.07, lumps: 6, cell: 1.5, seed: 1, skip: "-z" });
    m.anchor = 0.4;
    block(m, [-63.3, -112, -1], [63.3, -110.05, 13.7], "stone", by(slabTone, 0.86), { round: 0.5, rough: 0.1, lumps: 5, cell: 1.8, seed: 2, skip: "-z" });
    // Pilares de piedra: dos bloques cada uno, con la junta partida.
    m.anchor = 0.16;
    const sand = (p: V3): Rgb => {
      const t = 0.5 + 0.5 * lumpy(p, 9, 4);
      const base = between3(rgb("#8a6d4e"), rgb("#b39a79"), t);
      // Tizne hacia la boca del hogar.
      return by(base, 1 - 0.45 * smooth(9, 1, Math.min(Math.abs(p[0] + 49), Math.abs(p[0] - 50))) * smooth(-118, -140, p[1]));
    };
    const rock = { round: 0.7, rough: 0.34, lumps: 4.5, cell: 1.5 };
    for (const [x0, x1, seam] of [[-62.5, -49, -134.2], [50, 63.5, -126]] as const) {
      block(m, [x0, seam + 0.12, -1], [x1, -112.05, 9.5], "stone", sand, { ...rock, seed: x0, skip: "-z" });
      block(m, [x0 + 0.15, -178, -1], [x1 - 0.1, seam - 0.14, 9.3], "stone", sand, { ...rock, seed: x0 + 3, skip: "-z" });
      block(m, [x0, -212, -1], [x1, -178.2, 9.6], "stone", sand, { ...rock, cell: 3, seed: x0 + 5, skip: "-z" });
    }
    // La hilera de ladrillos parados: anchos y angostos, unos más adentro que otros.
    const px = [[195, 298], [303, 351], [356, 451], [456, 508], [512, 606], [611, 655], [661, 751], [756, 820], [825, 915], [920, 970], [976, 1066], [1071, 1122], [1129, 1220], [1225, 1259], [1264, 1356], [1361, 1396], [1401, 1530], [1536, 1560], [1565, 1655]];
    px.forEach(([a, b], i) => {
      const narrow = b - a < 66;
      const x = (v: number) => -49 + (v - 195) * 0.0678;
      const tone = by(rgb(["#4d332a", "#5b3b2e", "#443029"][i % 3]), 0.75 + rough3(i, 4, 4) * 0.5);
      m.anchor = 0.1;
      block(m, [x(a), -130.4 + rough3(i, 2, 2), -1], [x(b), -112.3 - rough3(i, 6, 3) * 0.7, narrow ? 6.3 + rough3(i, 1, 1) * 0.7 : 7.5 + rough3(i, 7, 1) * 0.7], "brick", (p) => by(tone, 1 + 0.35 * lumpy(p, 5, i)), { round: 0.7, rough: 0.45, lumps: 3.4, cell: 1.4, seed: i + 70, skip: "-z" });
    });
    m.quad([[-49, -131, 5.2], [50, -131, 5.2], [50, -112, 5.2], [-49, -112, 5.2]], "plaster", rgb("#33251d"), [0, 0, 99, 19]);
    // Debajo, el cascote que los sostiene, comido por el fuego.
    let x = -48.6;
    for (let i = 0; x < 49; i++) {
      const w = 7 + rough3(i, 9, 2) * 9;
      const dark = by(rgb("#4a372b"), 0.55 + rough3(i, 3, 7) * 0.6);
      block(m, [x, -135.8 - rough3(i, 1, 5) * 1.4, -4], [Math.min(49.6, x + w), -130.3, 5.4 + rough3(i, 4, 8) * 1.4], "brick", (p) => by(dark, 1 + 0.4 * lumpy(p, 3, i)), { round: 1, rough: 0.7, lumps: 2.6, cell: 1.5, seed: i + 130, skip: "-z" });
      x += w + 0.35;
    }
  });
  // La boca: ladrillo negro de hollín.
  r.add((m) => {
    m.anchor = 0.05;
    const soot: Rgb = [0.030, 0.024, 0.021];
    const [x0, x1, y0, y1, z0, z1] = [-49, 50, -205, -130.5, -42, 7.6];
    m.quad([[x0 + 10, y0, z0], [x1 - 10, y0, z0], [x1 - 10, y1, z0 + 14], [x0 + 10, y1, z0 + 14]], "brick", soot, [0, 0, 80, 74]);
    m.quad([[x0, y0, z1], [x0 + 10, y0, z0], [x0 + 10, y1, z0 + 14], [x0, y1, z1]], "brick", soot, [0, 0, 50, 74]);
    m.quad([[x1 - 10, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1 - 10, y1, z0 + 14]], "brick", soot, [0, 0, 50, 74]);
    m.quad([[x0, y0, z1], [x1, y0, z1], [x1 - 10, y0, z0], [x0 + 10, y0, z0]], "brick", by(soot, 1.6), [0, 0, 99, 50]);
    m.quad([[x0 + 10, y1, z0 + 14], [x1 - 10, y1, z0 + 14], [x1, y1, z1], [x0, y1, z1]], "dark", by(soot, 0.4));
    // Leña apagada.
    m.anchor = 0.1;
    for (const [a, b, rad, y] of [[[-20, -12], [18, -22], 3.4, -201], [[-14, -24], [24, -10], 3, -200.6], [[-10, -16], [15, -18], 2.6, -195.5]] as const)
      m.tube(curve([[a[0], y, a[1]], [(a[0] + b[0]) / 2, y + 0.8, (a[1] + b[1]) / 2 + 1], [b[0], y, b[1]]], 5), rad, "wood", rgb("#3b2a1e"), 9);
  }, { fine: 9 });
  // Banco del hogar: losa gastada y ladrillos de verdad abajo.
  r.add((m) => {
    m.anchor = 0.25;
    const slabs = [-68, -31, 8, 40, 69];
    for (let i = 0; i < 4; i++) block(m, [slabs[i] + 0.2, -209, -2], [slabs[i + 1] - 0.2, -204.8, 33], "stone", (p) => by(rgb("#7d6a52"), 1 + 0.3 * lumpy(p, 8, i)), { round: 0.9, rough: 0.3, cell: 3, seed: i, skip: "-z" });
    m.anchor = 0.1;
    // Los mismos ladrillos de arriba, más vividos: con hollín, ceniza y la mezcla que los fue tapando.
    const ash = rgb("#8a7c67");
    for (let row = 0; row < 3; row++) for (let i = 0; i < 7; i++) {
      const x0 = -67 + i * 22.5 - (row % 2) * 11 + rough3(i, row, 2) * 1.6;
      const [a, b] = [Math.max(-67, x0), Math.min(68, x0 + 20.6 + rough3(i, row, 3) * 0.8)];
      if (b - a < 4) continue;
      const tone = by(OLD_BRICK[Math.floor(rough3(i, row, 8) * OLD_BRICK.length)], 0.72 + rough3(i, row, 6) * 0.4);
      block(m, [a, -217 - row * 9 + rough3(i, row, 4) * 0.6, 0], [b, -209.6 - row * 9, 30.6 + rough3(i, row, 1) * 1.4], "brick", (p) => {
        const dusty = smooth(0.02, 0.55, lumpy(p, 3.4, 5 + i) + 0.25 * lumpy(p, 9, row + 2));
        const smoked = by(tone, 1 + 0.36 * lumpy(p, 6, i * 3 + row));
        return between3(smoked, ash, dusty * 0.55);
      }, { round: 1.6, rough: 0.75, lumps: 3.6, cell: 2, seed: i * 7 + row, skip: "-z" });
    }
    m.quad([[-67, FLOOR, 30], [68, FLOOR, 30], [68, -209, 30], [-67, -209, 30]], "plaster", rgb("#4a3d31"));
  });
  // Pantalla de hierro: arco arriba, parantes y malla. En los parantes, dos bujías de adorno.
  r.add((m) => {
    m.anchor = 0.5;
    const arch = Array.from({ length: 49 }, (_, i): V3 => {
      const t = i / 48;
      return [-43.5 + t * 84.5, -143.5 + 11.5 * Math.sin(t * Math.PI) ** 1.6, 9.4];
    });
    strap(m, arch, [0, 0, 1], () => 1.35, 0.55, "iron", rgb("#5b4a3f"));
    for (const x of [-43.5, 41]) m.tube(Array.from({ length: 18 }, (_, i): V3 => [x, -204.5 + i * 3.88, 9.4]), 1.05, "iron", rgb("#46392f"), 9);
    m.tube([[-43.5, -203.4, 9.4], [0, -203.4, 9.4], [41, -203.4, 9.4]], 0.9, "iron", rgb("#46392f"), 8);
    for (const x of [-43.5, 41]) {
      m.anchor = 0.75;
      m.lathe([x, -139, 9.4], [[1.1, 0], [1.1, 1.2], [1.8, 1.25], [1.9, 1.4], [1.9, 2.5], [1.8, 2.65], [1.3, 2.8], [1.25, 3.2]], "metal", rgb("#a49e90"), 18);
      m.anchor = 0.9;
      m.lathe([x, -135.8, 9.4], [[1.25, 0], [1.3, 0.4], [1.05, 0.8], [1.2, 1.2], [1, 1.6], [1.1, 2], [0.85, 2.6], [0.75, 3.6], [0.5, 4.3]], "glaze", rgb("#dedacb"), 18);
      m.lathe([x, -131.6, 9.4], [[0.4, 0], [0.4, 0.9], [0, 1]], "metal", rgb("#c6c0b0"), 10);
    }
    m.anchor = 0;
    arch.slice(1).forEach((b, i) => {
      const a = arch[i];
      const n = 12;
      for (let k = 0; k < n; k++) {
        const h = (top: number, q: number) => -203.4 + ((top + 203.4) * q) / n;
        const [z0, z1] = [k, k + 1].map((q) => 9.1 - 0.9 * Math.sin((q / n) * Math.PI));
        m.quad([[a[0], h(a[1], k), z0], [b[0], h(b[1], k), z0], [b[0], h(b[1], k + 1), z1], [a[0], h(a[1], k + 1), z1]], "screen", rgb("#4a3d33"), [a[0], h(b[1], k + 1), b[0], h(b[1], k)]);
      }
    });
  });
}

/** Un disco torneado con su lámina: los platos y el sartencito. El dibujo ocupa todo su cuadrado. */
function dish(m: M, at: V3, radius: number, sheet: Sheet, kind: Kind, deep: number, wave = 0): void {
  const cut = [[0, 1.2 - deep * 0.6], [0.25, 1.2 - deep * 0.6], [0.5, 1.2 - deep * 0.6], [0.72, 1.3 - deep * 0.2], [0.86, 1.62], [0.93, 1.9], [0.97, 1.98], [0.99, 1.85], [1, 1.6], [0.985, 0.9], [0.95, 0.3], [0.9, 0]] as const;
  const [u0, v0, u1, v1] = sheets[sheet];
  const sides = 72;
  const rows = cut.map(([k, z], i) => {
    const [a, b] = [cut[Math.max(0, i - 1)], cut[Math.min(cut.length - 1, i + 1)]];
    const [dr, dz] = [(b[0] - a[0]) * radius, b[1] - a[1]];
    const l = Math.hypot(dr, dz) || 1;
    return Array.from({ length: sides + 1 }, (_, s) => {
      const t = (s / sides) * Math.PI * 2;
      const w = 1 + wave * Math.cos(t * 10) * k;
      const [c, q] = [Math.cos(t), Math.sin(t)];
      const inset = 0.965 * k * w;
      return m.vertex([at[0] + c * k * w * radius, at[1] + q * k * w * radius, at[2] + z], i === 0 ? [0, 0, 1] : [(-dz * c) / l, (-dz * q) / l, dr / l], [(u0 + u1) / 2 + ((u1 - u0) / 2) * c * inset, (v0 + v1) / 2 - ((v1 - v0) / 2) * q * inset], WHITE, kind);
    });
  });
  for (let i = 0; i + 1 < rows.length; i++)
    for (let s = 0; s < sides; s++) {
      m.triangle(rows[i][s], rows[i + 1][s], rows[i + 1][s + 1]);
      m.triangle(rows[i][s], rows[i + 1][s + 1], rows[i][s + 1]);
    }
}

function hung(r: Room): void {
  // Los dos caballos de loza: el mismo molde, uno mirando a cada lado.
  const red: Rgb = [0.235, 0.022, 0.016];
  r.add((m) => {
    m.anchor = 1;
    sculpt(m, horse(), ...HORSE_BOX, 0.46, { material: "glaze", tint: red });
  });
  r.add((m) => {
    m.anchor = 0.95;
    const left = horse();
    sculpt(m, (x, y, z) => left(-x, y - 0.8, z), [-HORSE_BOX[1][0], HORSE_BOX[0][1] + 0.8, HORSE_BOX[0][2]], [-HORSE_BOX[0][0], HORSE_BOX[1][1] + 0.8, HORSE_BOX[1][2]], 0.46, { material: "glaze", tint: by(red, 0.86) });
  });
  r.add((m) => {
    m.anchor = 0.3;
    dish(m, [-17.83, -12.33, 0.5], 9.58, "isla", "stamp", 0.45);
    dish(m, [16.25, -13.0, 0.5], 8.92, "greca", "stamp", 0.45);
    dish(m, [-0.67, -68.33, 0.5], 11.75, "jujuy", "stamp", 0.4);
    dish(m, [34.33, -69.17, 0.5], 9.5, "ciervo", "stamp", 0.45);
    m.anchor = 0.9;
    dish(m, [43.83, -15.33, 0.5], 6.17, "flor", "print", 1.2, 0.045);
    dish(m, [-41.25, -26.33, 0.5], 6.92, "paisaje", "print", 0.7);
    // El sartencito: su disco, el mango a rayas y el ganchito.
    dish(m, [-43.8, -63.1, 0.6], 5.65, "sarten", "print", 0.4);
    const stripe = (t: number): Rgb => (Math.floor(t * 13) % 2 ? rgb("#c7a64a") : rgb("#e2dcc6"));
    horn(m, curve([[-43.6, -57.9, 1.6], [-43.3, -55.6, 1.9], [-43.2, -53.6, 1.8], [-43.1, -52.2, 1.6]], 5), [1.15, 0.85, 0.8, 0.95, 0.35], "glaze", stripe, 14);
    m.anchor = 0.5;
    m.tube(Array.from({ length: 13 }, (_, i): V3 => [-43.1 + Math.sin(i * 0.52) * 0.75, -51.6 + Math.cos(i * 0.52) * 0.75, 1.6]), 0.17, "iron", IRON, 6);
  });
  r.add((m) => {
    const rope = rgb("#8a6a42");
    m.anchor = 0.05;
    // El cuerno grande, con su dibujo cosido, colgado de una soga.
    const c = (x: number, y: number, z: number): V3 => onPanel(x, y, z);
    m.anchor = 0.55;
    const long = curve([c(1140, 432, 4.8), c(1168, 452, 4.9), c(1212, 484, 4.8), c(1268, 500, 4.6), c(1326, 494, 4.4), c(1382, 462, 4.1), c(1424, 412, 3.8), c(1448, 360, 3.5), c(1458, 318, 3.2), c(1461, 294, 3.1)], 6);
    const ivory = (t: number, a: number): Rgb => {
      const streak = 0.5 + 0.5 * Math.sin(a * 3 + t * 5 + 1.4 * Math.sin(t * 17 + a * 2));
      const pale = between3(rgb("#a39876"), rgb("#d5c9a6"), streak);
      return between3(pale, rgb("#6b6452"), smooth(0.45, 0.72, t) * (0.45 + 0.4 * streak) * (1 - smooth(0.8, 0.96, t) * 0.8));
    };
    horn(m, long, [4.7, 4.5, 4.3, 3.9, 3.6, 3.3, 2.9, 2.4, 1.9, 1.7], "horn", ivory, 30);
    // La boca, hueca.
    horn(m, [long[0], long[4], long[9]], [4.35, 3.6, 0.4], "horn", () => rgb("#4a4132"), 30, true);
    m.sphere([long[long.length - 1][0], long[long.length - 1][1] - 0.35, long[long.length - 1][2]], 1.62, "horn", rgb("#5b4a35"), 18);
    m.anchor = 0.1;
    const stitch = rgb("#6b431f");
    const on = (x: number, y: number) => c(x, y, 8.4 - Math.abs(y - 492) * 0.018);
    for (const [a, b] of [[[1212, 470], [1302, 480]], [[1206, 512], [1298, 522]], [[1214, 466], [1206, 516]], [[1254, 472], [1250, 520]], [[1300, 476], [1294, 526]], [[1196, 492], [1216, 494]]])
      cord(m, curve([on(a[0], a[1]), on((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), on(b[0], b[1])], 7), 0.42, stitch);
    m.anchor = 0.05;
    cord(m, curve([c(1330, 130, 1.4), c(1308, 190, 1.6), c(1280, 250, 1.8), c(1240, 320, 2.6), c(1216, 372, 4.2), c(1200, 416, 5.4)], 12), 0.5, rope);
    cord(m, curve([c(1330, 130, 1.4), c(1350, 190, 1.6), c(1378, 254, 1.8), c(1402, 316, 2.6), c(1414, 366, 3.4)], 12), 0.5, rope);
    for (const [x, y, z] of [[1238, 324, 2.7], [1404, 322, 2.7], [1331, 132, 1.5]]) m.sphere(c(x, y, z), 1.0, "cloth", rope, 10);
    for (const [x, r0] of [[1412, 3.05], [1203, 0]] as const) if (r0) m.tube(Array.from({ length: 21 }, (_, i): V3 => {
      const [px, py, pz] = c(x, 398, 3.8);
      const a = (i / 20) * Math.PI * 2;
      return [px + Math.cos(a) * r0 * 0.9, py + Math.cos(a) * r0 * 0.5, pz + Math.sin(a) * r0];
    }), 0.3, "cloth", rope, 6);
    m.anchor = 0.2;
    sculpt(m, pouch(), [-17, -47, 1.5], [-6.5, -31.5, 9.6], 0.42, { material: "leather", tint: (p) => between3(rgb("#c9b895"), rgb("#8f7a58"), smooth(-0.1, 0.7, lumpy(p, 2.6, 2))) });

    // El otro cuerno, a la derecha, con su cadena.
    const at = (x: number, y: number, z: number): V3 => [(x + 1740) / 6 - 341.3333, 130 - (y + 765) / 6, z];
    m.anchor = 0.5;
    const second = curve([at(431, 272, 4.4), at(462, 270, 4.6), at(495, 257, 4.4), at(520, 232, 4), at(537, 196, 3.6), at(545, 160, 3.2), at(538, 128, 2.8), at(526, 104, 2.4), at(513, 86, 2.2)], 6);
    horn(m, second, [4.6, 4.5, 4.2, 3.7, 3, 2.4, 1.9, 1.5, 0.8], "horn", (t, a) => between3(rgb("#8a7a58"), rgb("#4d4637"), smooth(0.1, 0.6, t + 0.2 * Math.sin(a * 2 + t * 9))), 26);
    horn(m, [second[0], second[4], second[8]], [4.2, 3.4, 0.4], "horn", () => rgb("#3b3226"), 26, true);
    m.anchor = 0.7;
    const links = curve([at(432, 245, 4.6), at(456, 200, 3), at(480, 146, 2.6), at(500, 139, 3), at(521, 144, 4)], 8);
    links.slice(1).forEach((p, i) => {
      const dir = normalize(sub(p, links[i]));
      const side: V3 = i % 2 ? [0, 0, 1] : normalize(cross(dir, [0, 0, 1]));
      m.tube(Array.from({ length: 13 }, (_, k): V3 => {
        const a = (k / 12) * Math.PI * 2;
        return add(p, add(scale(dir, Math.cos(a) * 0.86), scale(side, Math.sin(a) * 0.5)));
      }), 0.17, "metal", rgb("#8d8472"), 5);
    });
    m.anchor = 0.15;
    m.tube(curve([at(474, 176, 2), at(434, 218, 1.8), at(406, 250, 2), at(402, 266, 2.2), at(411, 275, 2.6), at(427, 277, 4)], 8), 0.36, "leather", rgb("#4a3121"), 7);

    // Manija de hierro retorcido: cuatro varillas trenzadas entre dos chapitas.
    m.anchor = 0.45;
    const twist = (t: number): V3 => c(1506 - 8 * t + 8 * Math.sin(t * Math.PI), 556 + 152 * t, 2.2 + 1.5 * Math.sin(t * Math.PI));
    for (let k = 0; k < 4; k++) m.tube(Array.from({ length: 61 }, (_, i): V3 => {
      const t = i / 60;
      const a = t * 15 + (k * Math.PI) / 2;
      const fat = 0.5 + 0.12 * Math.sin(t * Math.PI);
      return add(twist(t), [Math.cos(a) * fat, 0, Math.sin(a) * fat]);
    }), 0.44, "iron", IRON, 7);
    for (const [y, s] of [[535, 1], [735, -1]] as const) {
      const [px, py] = c(s > 0 ? 1506 : 1496, y, 0);
      block(m, [px - 1.15, py - 2.1, 0.2], [px + 1.15, py + 2.1, 1.5], "iron", by(IRON, 1.5), { round: 0.55, rough: 0.12, lumps: 1.6, cell: 0.8 });
      m.sphere([px, py + s * 0.9, 1.5], 0.6, "metal", rgb("#8a7c63"), 10);
      for (const q of [0, 1]) m.sphere(add(twist(s > 0 ? 0.02 + q * 0.05 : 0.98 - q * 0.05), [0, 0, 0]), 1.05 - q * 0.15, "iron", IRON, 12);
    }
    // Clavos sueltos en el revoque.
    m.anchor = 0.6;
    for (const [x, y] of [[-128, 17.5], [-294, 24], [126.8, 18.9], [26.8, 5.9], [-3.2, -9.6]]) m.tube([[x, y, -0.4], [x, y, 0.8], [x, y + 0.05, 1.0]], 0.38, "iron", IRON, 7);
  });
  // La faja pampa, enmarcada y apoyada contra los ladrillos.
  r.add((m) => {
    const [w, h, f] = [62.8, 17.2, 1.7];
    const black = rgb("#1c1a1c");
    m.anchor = 0.72;
    const bar = { round: 0.35, rough: 0.03, cell: 2.4 };
    block(m, [-w, 0, 0], [w, f, 1.8], "enamel", black, bar);
    block(m, [-w, h - f, 0], [w, h, 1.8], "enamel", black, bar);
    block(m, [-w, f - 0.05, 0.02], [-w + f, h - f + 0.05, 1.78], "enamel", black, bar);
    block(m, [w - f, f - 0.05, 0.02], [w, h - f + 0.05, 1.78], "enamel", black, bar);
    m.anchor = 0;
    m.quad([[-w + f, f, 0.8], [w - f, f, 0.8], [w - f, h - f, 0.8], [-w + f, h - f, 0.8]], "woven", WHITE, piece("faja"));
  }, { pose: facing([0.8, -106.4, 6.4], 0, 0.3), fine: 1.6 });
}

/** El arbolito, el chopp, Papá Noel y lo demás que está adelante sobre el ropero. */
function shelf(r: Room): void {
  const y = -68;
  r.add((m) => {
    // Un vaso de cerveza que en realidad es una vela.
    m.anchor = 0.95;
    m.lathe([291, y, 11], [[0, 0], [4.6, 0], [4.7, 1.2], [3.2, 1.6], [3.4, 3], [4.6, 13], [5.2, 17], [5.1, 21], [5, 21.4]], "glaze", rgb("#4a2a17"), 30);
    m.lathe([291, y + 21.4, 11], [[5, 0], [5.05, 3.4], [4.8, 3.7], [0, 3.6]], "glaze", rgb("#c9b46a"), 30);
    // El cofrecito de cuero con herrajes.
    m.anchor = 0.35;
    block(m, [300.6, y, 65.4], [311.4, y + 4.6, 76], "leather", rgb("#3f2a26"), { round: 0.4, rough: 0.1, cell: 1.4 });
    skin(m, 24, 12, (u, v) => [306 + 5.4 * Math.cos(Math.PI * u), y + 4.6 + 3.4 * Math.sin(Math.PI * u), 65.4 + 10.6 * v], { kind: "leather", tint: rgb("#3f2a26"), side: -1 });
    m.anchor = 0.6;
    for (const z of [66.6, 70.7, 74.8]) block(m, [300.2, y, z - 0.45], [300.7, y + 4.8, z + 0.45], "metal", rgb("#6d5a3e"), { round: 0.15, cell: 2 });
    // Soga trenzada debajo de Papá Noel y los taquitos blancos.
    m.anchor = 0.05;
    for (const k of [7, 8.6, 10.2, 11.8]) cord(m, Array.from({ length: 90 }, (_, i): V3 => [309 + Math.cos(i * 0.0706) * k, y + 0.7, 62 + Math.sin(i * 0.0706) * k]), 0.8, rgb("#a8905c"));
    m.anchor = 0.5;
    block(m, [292.5, y, 57], [295, y + 6.6, 59.6], "enamel", rgb("#d9d4c8"), { round: 0.7, cell: 2 });
    block(m, [291, y, 71], [296, y + 1.8, 81], "enamel", rgb("#d3d8cf"), { round: 0.5, cell: 2.5 });
    // La bola de nieve sobre su base.
    m.anchor = 0.9;
    m.lathe([324, y, 93], [[0, 0], [4.4, 0], [4.4, 1], [3.9, 1.4], [3.9, 3.6], [4.2, 4], [3.4, 4.4]], "glaze", rgb("#5a1a18"), 26);
    m.sphere([324, y + 7.4, 93], 3.9, "bottle", rgb("#a9bdc0"), 26);
    // El arbolito nevado.
    m.anchor = 0;
    for (let i = 0; i < 7; i++) {
      const [r0, h] = [5.6 - i * 0.72, 3 + i * 4.1];
      skin(m, 40, 5, (u, v) => {
        const a = u * Math.PI * 2;
        const k = r0 * v * (1 + 0.3 * Math.sin(a * 11 + i) + 0.16 * Math.sin(a * 23 + i * 2));
        return [299 + Math.cos(a) * k, y + h + 4.6 - v * (5.4 + 0.7 * Math.sin(a * 11 + i)), 120 + Math.sin(a) * k];
      }, { kind: "cloth", tint: (u, v) => between3(rgb("#2c4a3a"), rgb("#c8d2cc"), smooth(0.55, 1, v) * (0.5 + 0.5 * Math.sin(u * 140 + i))), side: -1 });
    }
    m.lathe([299, y, 120], [[0, 0], [2.6, 0], [2.2, 2.6], [0.6, 3], [0.6, 6]], "wood", rgb("#4a3020"), 14);
    m.anchor = 1;
    m.sphere([299, y + 34, 120], 1.3, "metal", BRASS, 14);
  });
  r.add((m) => {
    const { clay, tint, box } = santa();
    m.anchor = 0.4;
    sculpt(m, clay, ...box, 0.5, { material: "glaze", tint });
    // Su bastón de caramelo.
    const candy = curve([[-6.6, 1.5, 2.4], [-6.4, 7, 2.5], [-6.4, 12, 2.4], [-7.4, 14.6, 2.4], [-9.4, 14.8, 2.4], [-10.4, 12.6, 2.4]], 8);
    horn(m, candy, [0.8, 0.8, 0.8], "glaze", (t, a) => (Math.sin(t * 34 + a) > 0 ? rgb("#b3202c") : rgb("#e6e0d6")), 14);
  }, { pose: facing([311, y + 1.4, 62], -0.95) });
  // El escudo de la provincia: una chapa ovalada esmaltada, apoyada contra la pared.
  r.add((m) => {
    m.anchor = 0.92;
    const [w, h] = [15.2, 20.6];
    const [u0, v0, u1, v1] = sheets.escudo;
    const rings = [[0, 1.1], [0.25, 1.08], [0.5, 1], [0.75, 0.78], [0.9, 0.5], [0.985, 0.2], [1, 0], [0.98, -0.3]].map(([k, z]) => Array.from({ length: 73 }, (_, i) => {
      const t = (i / 72) * Math.PI * 2;
      const [u, v] = [Math.cos(t) * k, Math.sin(t) * k];
      return m.vertex([u * w, v * h, z], normalize([u * 0.12, v * 0.12, 1]), [(u0 + u1) / 2 + ((u1 - u0) / 2) * u * 0.985, (v0 + v1) / 2 - ((v1 - v0) / 2) * v * 0.985], WHITE, "print");
    }));
    for (let i = 0; i + 1 < rings.length; i++)
      for (let k = 0; k < 72; k++) {
        m.triangle(rings[i][k], rings[i + 1][k], rings[i + 1][k + 1]);
        m.triangle(rings[i][k], rings[i + 1][k + 1], rings[i][k + 1]);
      }
  }, { pose: facing([302, y + 22.3, 33], -0.72, 0.13) });
}

function framed(r: Room): void {
  // Los cuatro caballos, en su tela plastificada.
  r.add((m) => {
    m.anchor = 0.85;
    const [z0, z1, y0, y1, x] = [25, 96.5, -67, -4, LEFT + 3.6];
    block(m, [LEFT - 0.5, y0, z0], [x - 0.05, y1, z1], "wood", rgb("#3a2216"), { round: 0.4, cell: 7, skip: "-x" });
    m.quad([[x, y0 + 0.4, z1 - 0.4], [x, y0 + 0.4, z0 + 0.4], [x, y1 - 0.4, z0 + 0.4], [x, y1 - 0.4, z1 - 0.4]], "print", WHITE, piece("caballos", 0.006, 0.006, 0.994, 0.994));
  }, { fine: 5 });
}

function chair(m: M, w: number, seed: number): void {
  // Respaldo de listones de pino barnizado, con el travesaño arqueado. El asiento queda del lado de la mesa.
  m.anchor = 0.86;
  const top = -119.4;
  const hand = { round: 0.62, rough: 0.05, lumps: 7, cell: 2.6 };
  const tone = (p: V3): Rgb => by(PINE, 1 + 0.12 * lumpy(p, 11, seed));
  for (const [i, x] of [0, w - 3.4].entries()) {
    block(m, [x, FLOOR, -1.7], [x + 3.4, top, 1.7], "wood", tone, { ...hand, seed: seed + i });
    block(m, [x, FLOOR, 36], [x + 3.4, -188, 39.2], "wood", tone, { ...hand, cell: 7 });
    block(m, [x + 0.5, -206, 1], [x + 2.9, -201, 37], "wood", tone, { ...hand, cell: 7 });
    block(m, [x + 0.5, -196, 1], [x + 2.9, -188, 37], "wood", tone, { ...hand, cell: 7 });
  }
  lath(m, 2.8, w - 2.8, (t) => [top - 5.7 + 1.5 * Math.sin(t * Math.PI), -0.7 * Math.sin(t * Math.PI)], [1.85, 1], PINE);
  lath(m, 2.8, w - 2.8, () => [-178, 0], [2, 1], PINE);
  for (const [i, t] of [0.27, 0.5, 0.74].entries()) block(m, [w * t - 1.3, -178, -0.95], [w * t + 1.3, top - 5.4 + 1.5 * Math.sin(t * Math.PI), 0.6], "wood", (p) => by(tone(p), 0.94), { ...hand, round: 0.45, seed: seed + 5 + i });
  puff(m, [w / 2, -186.6, 19.5], [w / 2 - 0.2, 1.7, 21], "wood", by(PINE, 0.9), 0.14);
}

function mantel(r: Room): void {
  const at = (x: number, y: number, z: number): V3 => [x / 8 - 113, 8 - y / 8, z];
  r.add((m) => {
    const y = -106.4;
    // Herraduras, el mango de madera encima y el sacacorchos.
    m.anchor = 0.45;
    const shoe = (cx: number, z: number, lean: number, s: number, tone: Rgb) => {
      const arc = Array.from({ length: 31 }, (_, i): V3 => {
        const t = (-0.16 + (i / 30) * 1.32) * Math.PI;
        return [cx + Math.cos(t) * 5.6 * s, y + 5.4 * s + Math.sin(t) * (Math.sin(t) > 0 ? 6.6 : 8.6) * s, z - (Math.sin(t) + 0.6) * lean];
      });
        strap(m, arc, [0, 0, 1], (t) => 1.15 + 0.55 * Math.sin(t * Math.PI), 0.62, "iron", tone);
      for (const k of [5, 8, 11, 19, 22, 25]) m.sphere([arc[k][0], arc[k][1], arc[k][2] + 0.55], 0.34, "dark", grey(0.02), 6);
    };
    shoe(-51, 10.2, 1.6, 1.02, IRON);
    shoe(-47.4, 6.2, 1.2, 0.94, rgb("#2a2420"));
    // El mango es una rama descortezada.
    const branch = curve([[-60.8, -94.4, 11.4], [-57, -93.9, 11.7], [-52, -93.5, 11.8], [-46, -93.7, 11.7], [-41.6, -93.1, 11.4], [-40.4, -93, 11.3]], 5);
    horn(m, branch, [0.3, 1.9, 2.25, 2.0, 1.85, 2.2, 2.3, 1.9, 0.3], "wood", (t, a) => by(rgb("#8a5530"), 0.85 + 0.3 * Math.sin(a * 3 + t * 12)), 20);
    m.anchor = 0.9;
    m.tube(curve([at(508, 826, 12), at(512, 845, 12.6), at(513, 868, 13)]), 0.45, "metal", rgb("#a9a69c"), 7);
    m.tube(Array.from({ length: 40 }, (_, i): V3 => {
      const [a, b, c] = at(513 + i * 0.12, 868 + i * 1.05, 13);
      return [a + Math.cos(i * 0.8) * 0.55, b, c + Math.sin(i * 0.8) * 0.55];
    }), 0.24, "metal", rgb("#b4b1a6"), 5);
    // Cajita redonda tallada.
    m.anchor = 0.35;
    m.lathe([-29.6, y, 8], [[0, 0], [7.4, 0], [7.8, 0.6], [7.8, 3.6], [7.5, 4], [7.5, 4.6], [7.1, 5.1], [6.3, 5.3], [6, 4.7], [4.6, 4.7], [4.2, 5.2], [2.4, 5.3], [0, 5.1]], "wood", rgb("#6e3c1f"), 32);
    const bead = rgb("#3a2115");
    for (let i = 0; i < 22; i++) {
      const t = (i / 22) * Math.PI * 2;
      m.sphere([-29.6 + Math.cos(t) * 5.3, y + 4.9, 8 + Math.sin(t) * 5.3], 0.6, "wood", bead, 6);
    }
    // Alfombrita con flecos, la base y la vaca.
    m.anchor = 0;
    block(m, [-20, y - 0.1, 3.4], [24, y + 0.55, 14.9], "cloth", rgb("#8a4028"), { round: 0.25, rough: 0.12, lumps: 4, cell: 1.4 });
    block(m, [-20, y - 1.4, 14.5], [24, y + 0.5, 15.2], "cloth", rgb("#7a3824"), { round: 0.3, rough: 0.12, lumps: 4, cell: 1.4 });
    const random = seeded(8);
    const thread = rgb("#c9b48a");
    for (const [x, s] of [[-20, -1], [24, 1]]) for (let i = 0; i < 26; i++) {
      const z = 3.6 + (i / 26) * 11.4;
      const l = 3 + random() * 2.6;
      const fall = z > 11 && s > 0 ? 2.6 : 0;
      m.tube(curve([[x, y + 0.4, z], [x + s * l * 0.5, y + 0.5 + random() * 0.5, z + random() - 0.3], [x + s * l, y + 0.25 - fall * random(), z + (fall ? 2.8 : 0) + random() * 1.4]], 3), 0.24, "cloth", thread, 5);
    }
    m.anchor = 0.3;
    block(m, [-11.6, y + 0.4, 3.8], [12.6, y + 2.3, 13.4], "enamel", rgb("#cfc3a2"), { round: 0.4, rough: 0.08, lumps: 3, cell: 1.3 });
    const cow = calf();
    m.anchor = 0.35;
    sculpt(m, cow.clay, ...cow.box, 0.34, { material: "glaze", tint: cow.tint });
    // Cuenco de madera con las pipas.
    m.anchor = 0.75;
    const bowl = rgb("#54281a");
    m.lathe([29.6, y, 8], [[0, 0], [6.9, 0], [7.4, 0.5], [7.5, 2.1], [7.1, 2.5], [7.5, 2.9], [7.7, 5.4], [7.3, 5.8], [7.6, 6.1], [7.5, 6.7], [6.8, 6.8], [6.5, 6], [6.3, 2.2], [0, 1.8]], "wood", bowl, 36);
    m.tube(curve([at(1078, 806, 6), at(1086, 828, 7), at(1094, 850, 8.2), at(1102, 868, 9)]), 0.85, "glaze", rgb("#1b1412"), 12);
    m.tube(curve([at(1090, 838, 7.5), at(1097, 856, 8.4), at(1108, 872, 9)]), 1.15, "wood", rgb("#6d3420"), 9);
    m.lathe([32, y + 4.4, 8.4], [[1.3, 0], [2, 1], [2.1, 3], [1.7, 3.9], [1.1, 3.9], [1, 1.6], [0, 1.4]], "wood", rgb("#6b3a24"), 14);
    m.tube(curve([[32, y + 6, 8.4], [35, y + 7.2, 9], [37.4, y + 7.4, 9.4]]), 0.6, "glaze", rgb("#1b1412"), 10);
    // La pipa en su pie de metal.
    m.anchor = 0.95;
    const silver = rgb("#a7a49a");
    m.lathe([51.8, y, 8.4], [[0, 0], [5.9, 0], [6.1, 0.4], [5.4, 0.9], [3.2, 1.5], [1.2, 1.9], [0.6, 2.4], [0, 2.4]], "metal", silver, 30);
    m.tube(curve([[53.6, y + 1.6, 8.4], [54.6, y + 6, 8.2], [54.3, y + 10.4, 8.4], [53.2, y + 12, 8.8]]), 0.3, "metal", silver, 6);
    m.tube(curve([[52.4, y + 1.8, 9.4], [53.6, y + 3.4, 10], [55, y + 3.6, 9.4]]), 0.26, "metal", silver, 6);
    m.anchor = 0.85;
    m.lathe([50.4, y + 1.7, 9.2], [[0, 0], [1.5, 0.2], [2.4, 1.4], [2.6, 3.2], [2.4, 5], [2.1, 5.4], [1.6, 5.3], [1.4, 2.6], [0, 2.2]], "wood", rgb("#42150f"), 20);
    horn(m, curve([[52, y + 3.2, 9], [52.6, y + 7.4, 8.6], [53.4, y + 11.4, 8.6], [55, y + 14, 8.8], [57.4, y + 15, 9.2]], 6), [1.2, 1.05, 0.95, 0.75, 0.45], "glaze", () => rgb("#141010"), 14);
    m.anchor = 0.1;
    for (let i = 0; i < 9; i++) m.tube([[54.6, y + 5.4 + i * 0.75, 7.4], [57.6, y + 4.2 + i * 1.05, 7]], 0.3, "cloth", rgb("#3b342f"), 5);
  });
}

function ashtrayStand(m: M): void {
  // Pie de bronce y madera torneada, con el plato arriba y su aro para llevarlo.
  const y = FLOOR;
  const wood = rgb("#4a1f12");
  const turned = (kind: Kind, tint: Rgb, gloss: number, cut: readonly (readonly [number, number])[]) => {
    m.anchor = gloss;
    m.lathe([0, y, 0], cut, kind, tint, 30);
  };
  turned("metal", BRASS, 0.9, [[0, 0], [11, 0], [11.4, 0.7], [11, 1.4], [9, 2], [5.6, 3.2], [3.2, 5], [2.6, 7], [2.9, 8], [2.5, 9], [2.6, 10.4]]);
  turned("metal", BRASS, 0.95, [[2.4, 10.2], [3, 10.6], [3.1, 11.6], [2.6, 12], [3, 12.5], [2.9, 13.4], [2.4, 13.8]]);
  turned("wood", wood, 1, [[2.3, 13.6], [2.7, 14.6], [2.2, 18], [2.1, 20.4], [2.5, 23.4], [2.4, 24.6]]);
  turned("metal", BRASS, 1, [[2.4, 24.4], [2.9, 25], [2.6, 26], [2.9, 26.8], [3.4, 28.6], [3, 30.2], [2.2, 31.2], [2.6, 31.8], [3.3, 33.6], [3.1, 35.2], [2.3, 36.2], [2.7, 37], [2.4, 38.4]]);
  turned("wood", wood, 1, [[2.3, 38.2], [2.6, 39], [2.4, 42], [2.1, 45.6], [2.2, 48.4], [2.6, 50.6], [2.4, 51.4]]);
  turned("metal", BRASS, 0.95, [[3.1, 51.2], [3.4, 51.8], [3, 52.6], [2.2, 54.4], [2, 57], [2.5, 59], [5.4, 60.2], [9.4, 61.2], [10.9, 62.6], [11, 63.3], [10.5, 63.2], [9, 62], [5, 61.1], [1.2, 61], [0.8, 62.2], [1, 62.8], [0.4, 63.4], [0, 63.4]]);
  m.anchor = 0.95;
  m.tube(Array.from({ length: 25 }, (_, i): V3 => [Math.sin((i / 24) * Math.PI * 2) * 1.5, y + 66.3 + Math.cos((i / 24) * Math.PI * 2) * 3.5, 0]), 0.42, "metal", BRASS, 9);
}

function sofa(r: Room): void {
  // Sillón largo tapizado en cuero vacuno con su pelo: respaldo en rollo, asiento de una sola pieza que cae adelante.
  const [x0, x1] = [-333, -98];
  const hide = (u: number, v: number, p: V3): Rgb => {
    // Más claro donde se apoya la gente y en los cantos.
    const worn = 0.75 + 0.35 * smooth(-0.2, 0.9, ripple(p[0] * 0.028, p[1] * 0.05)) + 0.2 * smooth(0.55, 1, Math.sin(v * Math.PI));
    return [0.070 * worn, 0.030 * worn, 0.0175 * worn];
  };
  r.add((m) => {
    m.anchor = 0.6;
    // Costuras que hunden el rollo, y pliegues que salen de ellas.
    const dent = (u: number) => [0.30, 0.655].reduce((d, s) => d + Math.exp(-(((u - s) * 46) ** 2)), 0);
    skin(m, 190, 46, (u, v) => {
      const a = v * Math.PI * 2;
      const x = x0 + (x1 - x0) * u;
      const slack = 1 - 0.045 * dent(u) - 0.010 * (1 + ripple(x * 0.09, a * 1.4)) - 0.02 * smooth(0.985, 1, u);
      const [c, s] = [Math.cos(a), Math.sin(a)];
      return [x, -171 + bend(s, 0.7) * 24.6 * slack - 1.2 * dent(u) * Math.max(s, 0), 14 + bend(c, 0.62) * (c > 0 ? 11.5 : 8) * slack + 0.45 * ripple(x * 0.16, a * 3) * Math.max(c, 0)];
    }, { kind: "hide", tint: hide, side: 1 });
    // La punta: badana clara gastada, el vivo oscuro, y atrás la tela verde grisácea del armazón.
    m.anchor = 0.2;
    puff(m, [x1 + 0.2, -171, 14], [2.2, 23.4, 8.6], "leather", rgb("#8f7d57"), 0.45);
    m.anchor = 0.5;
    puff(m, [x1 + 2.4, -171, 13], [1.2, 24.6, 10], "leather", rgb("#1d120d"), 0.4);
    m.anchor = 0.1;
    puff(m, [x1 + 5.6, -193, 8], [3.6, 41, 8], "leather", rgb("#6d7462"), 0.34);
    // Asiento.
    m.anchor = 0.6;
    const path = (l: number): readonly [number, number] => {
      if (l < 44) return [-187 - l * 0.24, 22 + l];
      if (l < 62) {
        const a = ((l - 44) / 18) * (Math.PI / 2);
        return [-197.6 - (1 - Math.cos(a)) * 10, 66 + Math.sin(a) * 11];
      }
      return [-207.6 - (l - 62), 77 - (l - 62) * 0.05];
    };
    skin(m, 200, 40, (u, v) => {
      const [y, z] = path(v * 79);
      const x = x0 + 3 + (x1 - x0 - 2) * u;
      // Hundido en el medio de cada lugar, con arrugas que bajan hacia el frente.
      const sag = 2.6 * Math.sin(v * Math.PI) * (0.5 + 0.5 * Math.cos((u * 3 - 0.5) * Math.PI * 2));
      const wrinkle = 0.7 * ripple(x * 0.11 + v * 2.2, v * 5) * smooth(0, 0.2, v);
      return [x, y - sag * 0.8 + wrinkle * 0.7, z + wrinkle * 0.5];
    }, { kind: "hide", tint: hide, side: -1 });
    m.anchor = 0.3;
    puff(m, [(x0 + x1) / 2 + 1, -216, 40], [(x1 - x0) / 2 - 1, 12, 34], "hide", rgb("#2f1a12"), 0.12);
    // Donde se rompió se ve la tela clara.
    m.anchor = 0;
    puff(m, [x1 - 12, -221, 74.5], [13, 8, 3], "leather", rgb("#b9ab93"), 0.4);
    puff(m, [x1 - 76, -223, 75], [16, 9, 3], "leather", rgb("#a8967c"), 0.4);
    for (const x of [x0 + 4, x1 - 10]) m.box([x, FLOOR, 62], [x + 4, FLOOR + 9, 66], "wood", rgb("#2c1a10"), 0.5);
    // La manta clara doblada que queda en la otra punta.
    puff(m, [-262, -178, 40], [20, 5, 15], "leather", rgb("#b9c4cd"), 0.35, ([x, y, z]) => [x, y + 0.8 * ripple(x * 0.3, z * 0.3), z]);
  });
}

function armchair(r: Room): void {
  const yaw = Math.atan2(-0.815, 0.579);
  const pose = facing([219.5, 0, 69.5], yaw);
  const cream = rgb("#a08d74");
  const uv = sheets.manta;
  const cloth = (u: number, v: number): [number, number] => [uv[0] + (uv[2] - uv[0]) * (0.01 + 0.98 * u), uv[1] + (uv[3] - uv[1]) * (0.02 + 0.96 * v)];
  r.add((m) => {
    m.anchor = 0.42;
    // Brazos: arriba planos y angostos, a los costados con panza, y atrás más finitos.
    for (const s of [-1, 1]) {
      puff(m, [s * 47.5, -207, 27], [6.2, 21, 39.5], "leather", (u, v) => by(cream, 0.62 + 0.42 * smooth(0.3, 1, v)), 0.2, ([x, y, z]) => {
        const t = (y + 21) / 42;
        const belly = Math.sin(Math.min(1, t * 1.05) * Math.PI) * 9 * (x * s > 0 ? 1 : 0);
        return [x + s * belly * (Math.abs(x) / 6.2), y + (z > 0 ? 0 : z * 0.02), z - (1 - t) * 6 * Math.max(0, z / 39)];
      });
      m.lathe([s * 44, FLOOR, 52], [[0, 0], [1.6, 0], [2.4, 10]], "wood", rgb("#3a2115"), 10);
      m.lathe([s * 44, FLOOR, -4], [[0, 0], [1.6, 0], [2.4, 10]], "wood", rgb("#3a2115"), 10);
    }
    puff(m, [0, -213, 24], [42, 13, 38], "leather", cream, 0.2);
  }, { pose });
  // Respaldo inclinado, con la manta del altiplano encima: cae por adelante, dobla arriba y asoma atrás.
  const lean = 0.16;
  r.add((m) => {
    m.anchor = 0.35;
    puff(m, [0, -177, -8], [42, 23, 6.4], "leather", cream, 0.3);
    m.anchor = 0;
    const path = (l: number): readonly [number, number] => {
      if (l < 46) return [-199 + l, 1.2];
      if (l < 72) {
        const a = ((l - 46) / 26) * Math.PI;
        return [-153 + Math.sin(a) * 2.6, -7.4 + Math.cos(a) * 8.6];
      }
      return [-153 - (l - 72), -16];
    };
    skin(m, 64, 44, (u, v) => {
      const [y, z] = path(v * 90);
      const x = (u - 0.5) * 88;
      const fold = 0.7 * Math.sin(u * 23 + v * 2) + 0.45 * ripple(x * 0.14, v * 6);
      // Los bordes caen un poco para los costados.
      const edge = smooth(0.42, 0.5, Math.abs(u - 0.5));
      return [x, y + (v > 0.5 ? (u - 0.5) * 2.4 : 0) - edge * 1.6, z + (v < 0.6 ? fold : -fold * 0.5) - (v < 0.6 ? edge * 3 : 0)];
    }, { kind: "woven", tint: WHITE, uv: (u, v) => cloth(u, 1 - Math.min(1, v / 0.72)), side: 1 });
  }, { pose: { ...pose, y: normalize(add([0, 1, 0], scale(pose.z, -lean))), at: add(pose.at, scale(pose.z, -200 * lean)) } });
  // La misma manta sigue por el asiento y cuelga adelante.
  r.add((m) => {
    m.anchor = 0;
    skin(m, 60, 40, (u, v) => {
      const l = v * 96;
      const x = (u - 0.5) * 80;
      const side = smooth(0.40, 0.5, Math.abs(u - 0.5));
      const bump = 0.5 * ripple(x * 0.16, v * 8);
      if (l < 60) return [x, -198.6 + side * 9 + bump * 0.6, 4 + l + side * 0];
      const a = Math.min(1, (l - 60) / 7) * (Math.PI / 2);
      return [x, -198.6 + side * 9 * (1 - 0.3 * Math.sin(a)) - (1 - Math.cos(a)) * 4.4 - Math.max(0, l - 67), 64 + Math.sin(a) * 4.4 + bump + side * 1.4];
    }, { kind: "woven", tint: WHITE, uv: (u, v) => cloth(u, Math.abs(((v * 1.5 + 0.12) % 2) - 1)), side: -1 });
  }, { pose });
  // El cuero de oveja del asiento: desde donde se mira sólo se adivina el bulto claro.
  r.add((m) => {
    m.anchor = 0;
    puff(m, [-8, -193, 40], [40, 5, 34], "wool", [0.82, 0.78, 0.70], 0.5, ([x, y, z]) => [x, y + 1.2 * ripple(x * 0.35, z * 0.35), z], [60, 24]);
  }, { pose });
}

function wardrobe(r: Room): void {
  const [front, top] = [278, -71];
  // Los cortes de las puertas, medidos en el video. El tramo angosto es un paño fijo.
  const doors = [[17, 47], [47, 106.7], [106.7, 149], [149, 194.5], [211.7, 255.6], [255.6, 300], [300, 344]] as const;
  const honey: Rgb = rgb("#a9662b");
  r.add((m) => {
    m.anchor = 0.7;
    const dark = rgb("#5e2c1a");
    // El costado de madera oscura, más alto que el resto.
    m.box([271, FLOOR, 11.5], [RIGHT, -61, 14.6], "wood", dark, 0.4);
    m.box([front + 1.6, FLOOR + 14, 14.6], [RIGHT, top, 345], "wood", by(honey, 0.35), 0.3);
    m.box([front - 2.4, top, 14.4], [RIGHT, -68, 347], "wood", rgb("#6b3517"), 0.8);
    m.box([front + 5, FLOOR, 16], [RIGHT, FLOOR + 14, 344], "wood", rgb("#24130c"), 0.4);
  });
  r.add((m) => {
    // Hojas enchapadas en madera clara, barnizadas.
    const shade = seeded(12);
    const door = (z0: number, z1: number, y0: number, y1: number, seed: number) => {
      m.anchor = 0.8;
      const tone = by(honey, 0.88 + shade() * 0.24);
      block(m, [front, y0 + 0.5, z0 + 0.5], [front + 2.2, y1 - 0.5, z1 - 0.5], "wood", tone, { round: 0.35, cell: z0 < 150 ? 5 : 12, seed, skip: "+x" });
    };
    doors.forEach(([z0, z1], i) => {
      door(z0, z1, -183, top - 0.6, i);
      door(z0, z1, -218, -184, i + 9);
    });
    door(194.5, 211.7, -218, top - 0.6, 20);
    // Manijas de marfil con puntas oscuras, un poco ladeadas, y las bocallaves de bronce.
    for (const [z, lean] of [[38.5, 2.6], [98, -1.8], [139.9, -2.4], [158.5, 2.6], [246.9, -2.4], [264.6, 2.8], [334, -2.2]]) {
      const [y0, y1, x] = [-139.5, -122.8, front - 3.4];
      m.anchor = 0.7;
      m.tube(curve([[x + 0.6, y0 + 2.4, z - lean * 0.75], [x - 0.5, (y0 + y1) / 2, z], [x + 0.6, y1 - 2.4, z + lean * 0.75]], 5), 0.85, "enamel", IVORY, 10);
      for (const [y, s] of [[y0, -1], [y1, 1]]) {
        m.tube([[x + 0.6, y - s * 2.6, z + s * lean * 0.75], [x + 0.9, y, z + s * lean]], 0.95, "metal", rgb("#3a2a1c"), 9);
        m.tube([[x + 0.9, y - s * 0.6, z + s * lean], [front, y - s * 0.6, z + s * lean]], 0.55, "metal", rgb("#3a2a1c"), 8);
      }
    }
    m.anchor = 1;
    for (const z of [52.5, 144, 154, 251, 260]) {
      m.box([front - 0.5, -136.4, z - 1], [front, -128.6, z + 1], "metal", BRASS, 0.3);
      m.box([front - 0.62, -133.4, z - 0.25], [front - 0.45, -131.4, z + 0.25], "iron", IRON, 0.05);
    }
    for (const [z0, z1] of doors) {
      m.anchor = 0.9;
      m.sphere([front - 1.5, -200, (z0 + z1) / 2], 1.5, "metal", rgb("#6d4a22"), 10);
    }
  });
}

function around(r: Room): void {
  r.add((m) => chair(m, 42.4, 1), { pose: facing([-71.9, 0, 184.1], -0.07) });
  r.add((m) => chair(m, 39.6, 2), { pose: facing([7.8, 0, 181.7], -0.4) });
  r.add(ashtrayStand, { pose: facing([114.4, 0, 18], 0.25) });
  r.add(ashtrayStand, { pose: facing([-173, 0, 90], 0.9) });
  r.add((m) => {
    // Mesita con el cenicero blanco redondo.
    m.anchor = 0.5;
    const top = rgb("#6d5436");
    m.box([-84, -203, 42], [-45, -200, 86], "wood", top, 0.6);
    for (const [x, z] of [[-82, 44], [-50, 44], [-82, 81], [-50, 81]]) m.box([x, FLOOR, z], [x + 3, -203, z + 3], "wood", rgb("#5a3a20"), 0.4);
    m.anchor = 0.9;
    m.lathe([-60, -200, 72], [[0, 0], [9.4, 0], [10.4, 2], [10.7, 3.9], [10.2, 4.5], [9.4, 4.4], [8.8, 3.6], [8, 0.9], [0, 0.8]], "enamel", rgb("#d9d0b6"), 40);
    for (let i = 0; i < 9; i++) if (i % 3 !== 1) m.box([-65 + i * 1.15, -198.2, 72 + Math.sqrt(108 - (-5 + i * 1.15) ** 2) - 0.25], [-64.3 + i * 1.15, -196.7, 72.2 + Math.sqrt(108 - (-5 + i * 1.15) ** 2)], "enamel", rgb("#3a2c1c"), 0.05);
  });
  // Leñero de bronce: una batea martillada con dos manijas de varilla que se abren en las puntas.
  r.add((m) => {
    m.anchor = 1;
    const plan = (a: number, k: number): readonly [number, number] => [102 + 27 * k * bend(Math.cos(a), 0.72), 60 + 34 * k * bend(Math.sin(a), 0.72)];
    skin(m, 60, 22, (u, v) => {
      const k = 1 - v * 0.999;
      const [x, z] = plan(u * Math.PI * 2, k);
      return [x, -224 + 8 * smooth(0.62, 1, k) ** 1.4, z];
    }, { kind: "hammered", tint: BRASS, uv: (_, v, p) => [p[0], p[2] + (v < 0.2 ? 5000 : 0)], side: 1 });
    m.tube(Array.from({ length: 61 }, (_, i): V3 => {
      const [x, z] = plan((i / 60) * Math.PI * 2, 1);
      return [x, -216, z];
    }), 0.8, "metal", BRASS, 9);
    for (const s of [-1, 1]) {
      m.tube(curve([[108 + s * 6.5, -220, 30], [108 + s * 4, -213, 31], [108 + s * 1.5, -205, 31.5], [108 + s * 1.2, -196, 36], [108.4 + s * 2, -189.5, 45], [109 + s * 2.4, -186.6, 58], [109 + s * 2.2, -189, 71], [108.6 + s * 1.5, -196.5, 81.5], [108 + s * 1.2, -206, 86.5], [108 + s * 1.5, -211, 87.5], [108 + s * 5.5, -217, 88], [108 + s * 7, -221, 87]], 5), 0.62, "metal", BRASS, 10);
    }
    m.box([106, -209.5, 86], [110, -205, 88.6], "metal", BRASS, 0.4);
    m.box([100, -221, 26.6], [116, -215.5, 28.4], "metal", BRASS, 0.4);
    for (const x of [-20, 20]) for (const z of [-22, 22]) m.sphere([102 + x, -228, 60 + z], 5.4, "metal", by(BRASS, 0.6), 12);
    // Leña adentro.
    m.anchor = 0.05;
    m.tube(curve([[88, -219.5, 50], [100, -218.6, 58], [114, -219.6, 62]], 5), 2.1, "wood", rgb("#5a422c"), 9);
    m.tube(curve([[90, -219.8, 72], [102, -219, 68], [116, -220, 74]], 5), 1.7, "wood", rgb("#4a3623"), 9);
  });
  // Balde de bronce viejo, con sus nervaduras de a pares.
  r.add((m) => {
    m.anchor = 0.75;
    const old = by(BRASS, 0.42);
    const rib = (y: number): [number, number][] => [0, 1.5].flatMap((d) => [[16.6, y + d - 0.6], [17.15, y + d - 0.25], [17.15, y + d + 0.25], [16.6, y + d + 0.6]]);
    m.lathe([163, FLOOR, 20], [[0, 0.6], [15.8, 0.6], [16.4, 1.4], ...rib(5), ...rib(11), ...rib(17), [16.6, 20.6], [17.4, 21], [17.7, 21.8], [17.3, 22.6], [16.5, 22.4]], "metal", old, 46);
    m.lathe([163, FLOOR, 20], [[16.5, 22.4], [16, 20], [15.8, 3], [0, 3]], "metal", by(old, 0.5), 46);
    // Lajas y ladrillos sueltos al costado del hogar.
    m.anchor = 0.15;
    m.box([70, -211.6, 21], [85.5, -205.4, 31.5], "stone", rgb("#8f5b45"), 0.9);
    m.box([70.6, -218.8, 20], [86.5, -212.4, 31], "stone", rgb("#81503d"), 0.9);
    m.box([69.8, -226, 20.4], [85, -219.4, 31.4], "stone", rgb("#5b4434"), 0.9);
    m.box([70.6, FLOOR, 20], [86, -226.6, 31], "stone", rgb("#4e3c30"), 0.9);
    const slate = rgb("#3b3530");
    for (let i = 0; i < 5; i++) m.box([87 + (i % 2) * 1.8, FLOOR + i * 4.2, 6 + (i % 3)], [105 - i * 0.9, FLOOR + 3.7 + i * 4.2, 22 - (i % 2) * 2], "stone", by(slate, 0.8 + (i % 3) * 0.2), 0.8);
  });
  // El fuelle: dos tablas con tachas, el cuero plegado en el medio y la chapa de bronce repujada.
  r.add((m) => {
    const oval = (a: number, grow: number): readonly [number, number] => {
      // Panza y, a la derecha, la paleta de la manija.
      const t = a * Math.PI * 2;
      const [c, s] = [Math.cos(t), Math.sin(t)];
      return [c * 17 * grow - 7, s * (9.4 + 1.4 * Math.sin(t * 2)) * grow];
    };
    const body = Array.from({ length: 46 }, (_, i) => oval(i / 46, 1));
    const paddle = Array.from({ length: 30 }, (_, i): readonly [number, number] => {
      const t = (i / 30) * Math.PI * 2;
      return [16 + 11 * bend(Math.cos(t), 0.6), 3.7 * bend(Math.sin(t), 0.55)];
    });
    const flat = (p: readonly (readonly [number, number])[], y: number): Outline => ({ p, o: [0, y, 0], ax: [1, 0, 0], ay: [0, 0, 1] });
    const wood = rgb("#3a1c10");
    for (const y of [0, 5.4]) {
      m.anchor = 0.8;
      relief(m, flat(body, y), [0, 0, 1, 1], [1, 1], "wood", wood, { soft: 1, deep: 0.35, rim: 1.1, cells: 52 });
      relief(m, flat(paddle, y), [0, 0, 1, 1], [1, 1], "wood", wood, { soft: 1, deep: 0.35, rim: 1.1, cells: 34 });
      m.anchor = 1;
      for (let i = 0; i < 40; i++) {
        const [x, z] = oval(i / 40, 1.0);
        m.sphere([x, y + 0.6, z], 0.55, "metal", BRASS, 6);
      }
      for (const [x, z] of [[12, 3.6], [17, 3.8], [22, 3.6], [26.4, 1.6], [26.4, -1.6], [22, -3.6], [17, -3.8], [12, -3.6]]) m.sphere([x, y + 0.6, z], 0.55, "metal", BRASS, 6);
    }
    m.anchor = 0.3;
    for (const [y, k] of [[1.7, 0.93], [2.7, 0.8], [3.7, 0.93], [4.7, 0.8]]) m.tube(Array.from({ length: 41 }, (_, i): V3 => {
      const [x, z] = oval(i / 40, k);
      return [x, y, z];
    }), 0.75, "leather", rgb("#2a160d"), 6);
    m.anchor = 1;
    relief(m, flat(body.map(([x, z]) => [(x + 7) * 0.74 - 7, z * 0.72]), 6.8), [0, 0, 1, 1], [1, 1], "metal", BRASS, { soft: 2.4, deep: 0.9, rim: 0.1, cells: 84, detail: (x, z, d) => 0.34 * Math.max(0, ripple(x * 0.95, z * 1.25)) * smooth(0.4, 1.4, d) });
    horn(m, [[-23, 3, 0], [-29, 3, 0], [-36, 3, 0]], [2.4, 1.3, 0.8], "metal", () => BRASS, 10);
  }, { pose: facing([66.5, -204.8, 23], -0.1) });
}

/** El cuadro de la partida ganada y su lámpara. Van en centímetros de la mesa: los mueve el shader. */
function trophy(r: Room): void {
  r.add((m) => {
    m.anchor = HUNG;
    const [x1, y1] = TROPHY_HALF;
    const z = FAR_WALL + 0.05;
    const { rail, lip } = TROPHY;
    const moulding = (cut: readonly (readonly [number, number])[], kind: Kind, tint: Rgb) => {
      const corner = (k: number, [inset, out]: readonly [number, number]): V3 => [(k === 1 || k === 2 ? 1 : -1) * (x1 - inset), (k > 1 ? 1 : -1) * (y1 - inset), z + out];
      for (let k = 0; k < 4; k++) cut.slice(1).forEach((next, i) => m.quad([corner(k, cut[i]), corner((k + 1) % 4, cut[i]), corner((k + 1) % 4, next), corner(k, next)], kind, tint, [k * 31, i, k * 31 + 24, i + 0.4]));
    };
    moulding([[0, 0], [0, 0.5], [0.1, 0.74], [0.3, 0.86], [0.46, 0.84], [0.62, 0.68], [rail, 0.5], [rail, 0.3]], "wood", rgb("#4a2814"));
    moulding([[rail, 0.3], [rail, 0.52], [rail + 0.05, 0.58], [rail + lip - 0.04, 0.54], [rail + lip, 0.44], [rail + lip, 0.15]], "metal", BRASS);
    const [a, b] = [x1 - rail, y1 - rail];
    const turn = 0.012;
    const spot = (x: number, y: number): [number, number] => [PAGE.width / 2 + x * Math.cos(turn) - y * Math.sin(turn), PAGE.height / 2 - (x * Math.sin(turn) + y * Math.cos(turn))];
    const v = ([[-a, -b], [a, -b], [a, b], [-a, b]] as const).map(([x, y]) => m.vertex([x, y, z + 0.2], [0, 0, 1], spot(x, y), WHITE, "note"));
    m.triangle(v[0], v[1], v[2]);
    m.triangle(v[0], v[2], v[3]);
    // Lámpara de cuadro: brazo, tulipa de bronce y el tubo.
    m.anchor = HUNG + 1;
    m.tube([[0, y1 + 0.2, z + 0.4], [0, y1 + 1.5, z + 1], [0, y1 + 1.9, z + 2.4]], 0.16, "metal", BRASS, 8);
    m.tube([[-2.6, y1 + 1.9, z + 2.4], [0, y1 + 1.9, z + 2.4], [2.6, y1 + 1.9, z + 2.4]], 0.42, "metal", BRASS, 12);
    m.tube([[-2.3, y1 + 1.62, z + 2.4], [2.3, y1 + 1.62, z + 2.4]], 0.22, "spot", [1, 0.84, 0.56], 8);
  }, { engine: true });
}


/** La mesa: en el juego se dibuja aparte, pero acá tapa el piso y tiñe lo que tiene cerca. */
export function table(): Part {
  const room = new Room();
  const [x, z0, z1] = [38 / ROOM.scale, ROOM.far, ROOM.far + 50 / ROOM.scale];
  room.add((m) => m.box([-x, ROOM.top - 9, z0], [x, ROOM.top - 0.5, z1], "leather", [0.055, 0.030, 0.021], 1));
  return room.build();
}

/** La casa entera, menos la pared del fondo y los vidrios. */
export function house(): { solid: Part; glass: Part } {
  const room = new Room();
  const glass = new Room();
  shell(room);
  windows(room, glass);
  chimney(room);
  hung(room);
  mantel(room);
  sofa(room);
  armchair(room);
  wardrobe(room);
  shelf(room);
  framed(room);
  around(room);
  trophy(room);
  return { solid: room.build(), glass: glass.build() };
}
