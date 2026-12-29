// Anotar con porotos: el poroto, la cazuelita de barro de la que salen y cómo se amontonan adentro.
// Los dibuja `bean.wgsl`.

import { TAU, clamp, cross, euler, lerp, normalize, scale, seeded, sub, type Quat, type V3 } from "./math.ts";
import type { Mesh } from "./meshes.ts";

/** Un poroto alubia, apenas más grande que de verdad para que se lea al lado de los nombres. */
export const BEAN = { length: 2, width: 1.3, height: 0.94 };
export const BEAN_STRIDE = 6;
/** El último es la pieza, como en las cajas: así las dos comparten la sombra. La cazuela tiene una sola. */
export const BOWL_STRIDE = 7;

/** La cazuela: hasta el borde, y el alto. */
export const BOWL = { radius: 3.5, height: 2.1, inner: 3.33 };
/** Cuántos porotos se ven adentro cuando está llena, y los que quedan aunque la mesa esté llena de puntos. */
export const HEAP = { full: 29, least: 17 };

/** Largo por ancho: un riñón, con la pancita de un lado y el ombligo del otro, que es el de +Z. */
function skin(u: number, v: number): V3 {
  const x = Math.cos(u);
  const girth = Math.sin(u) ** 0.86;
  const [side, up] = [Math.sin(v), Math.cos(v)];
  const dent = 0.13 * Math.exp(-((x / 0.36) ** 2)) * Math.max(0, side) ** 1.5;
  return [
    (x * BEAN.length) / 2,
    (up * girth * BEAN.height) / 2,
    side * girth * 0.56 + 0.2 * (x * x - 0.4) * girth ** 0.3 - dent * girth,
  ];
}

export function beanMesh(): Mesh {
  const [rows, around] = [22, 18];
  const vertices: number[] = [];
  const indices: number[] = [];
  const e = 1e-3;
  for (let i = 0; i <= rows; i++)
    for (let k = 0; k < around; k++) {
      const [u, v] = [clamp((i / rows) * Math.PI, 0.02, Math.PI - 0.02), (k / around) * TAU];
      const along = sub(skin(u + e, v), skin(u - e, v));
      const across = sub(skin(u, v + e), skin(u, v - e));
      vertices.push(...skin(u, v), ...normalize(cross(along, across)));
    }
  for (let i = 0; i < rows; i++)
    for (let k = 0; k < around; k++) {
      const [a, b] = [i * around + k, i * around + ((k + 1) % around)];
      indices.push(a, b + around, b, a, a + around, b + around);
    }
  return { vertices: new Float32Array(vertices), indices: new Uint32Array(indices) };
}

/** Del medio del fondo al borde, y por afuera hasta la base: radio y altura. Torneada a mano, con el labio vuelto. */
const PROFILE: readonly (readonly [number, number])[] = [
  [0, 0.28], [1.1, 0.28], [1.85, 0.33], [2.38, 0.52], [2.74, 0.86], [2.97, 1.27], [3.09, 1.66], [3.15, 1.92], [3.22, 2.05], [3.33, 2.1],
  [3.44, 2.06], [3.5, 1.95], [3.49, 1.82], [3.42, 1.7], [3.36, 1.5], [3.25, 1.14], [3.06, 0.72], [2.82, 0.36], [2.64, 0.13], [2.54, 0.02], [2.4, 0],
];
const LIP = 9;

/** La misma línea, sin quiebres. */
function curve(t: number): [number, number] {
  const i = Math.min(PROFILE.length - 2, Math.floor(t));
  const k = t - i;
  const at = (n: number) => PROFILE[clamp(n, 0, PROFILE.length - 1)];
  return [0, 1].map((axis) => {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)].map((p) => p[axis]);
    return b + 0.5 * k * (c - a + k * (2 * a - 5 * b + 4 * c - d + k * (3 * (b - c) + d - a)));
  }) as [number, number];
}

/** Al tornearla quedó apenas ovalada. */
const wobble = (angle: number) => 1 + 0.006 * Math.sin(angle * 2 + 0.7) + 0.003 * Math.sin(angle * 5);

export function bowlMesh(): Mesh {
  const [fine, around] = [3, 72];
  const rows = (PROFILE.length - 1) * fine;
  const vertices: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const [r, y] = curve(i / fine);
    const [[r0, y0], [r1, y1]] = [curve(Math.max(0, i / fine - 0.05)), curve(Math.min(PROFILE.length - 1.001, i / fine + 0.05))];
    const n = normalize([-(y1 - y0), r1 - r0, 0]);
    for (let k = 0; k < around; k++) {
      const a = (k / around) * TAU;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      vertices.push(c * r * wobble(a), y, s * r * wobble(a), c * n[0], n[1], s * n[0], 0);
    }
  }
  for (let i = 0; i < rows; i++)
    for (let k = 0; k < around; k++) {
      const [a, b] = [i * around + k, i * around + ((k + 1) % around)];
      indices.push(a, b, b + around, a, b + around, a + around);
    }
  return { vertices: new Float32Array(vertices), indices: new Uint32Array(indices) };
}

/** Hasta dónde llega la pared por adentro, a esa altura. */
function wall(y: number): number {
  for (let i = 1; i <= LIP; i++) {
    const [[r0, y0], [r1, y1]] = [PROFILE[i - 1], PROFILE[i]];
    if (y <= y1) return y1 > y0 ? lerp(r0, r1, clamp((y - y0) / (y1 - y0))) : r1;
  }
  return Infinity;
}

export interface Nested {
  pos: V3;
  quat: Quat;
  yaw: number;
  /** Cuánto lo tapan los de arriba: 0 a cielo abierto, 1 en el fondo. */
  deep: number;
}

let pile: Nested[] | undefined;

/** El montón: se los deja caer adentro una vez, cada uno como una cápsula, y quedan como cayeron. Del fondo para arriba. */
export function heap(): readonly Nested[] {
  if (pile) return pile;
  const random = seeded(71);
  const thick = 0.5;
  const reach = BEAN.length / 2 - thick;
  const beans = Array.from({ length: HEAP.full }, (_, i) => {
    const [ring, turn, yaw] = [Math.sqrt(random()) * 1.7, random() * TAU, random() * TAU];
    const middle: V3 = [Math.cos(turn) * ring, 1 + i * 0.16, Math.sin(turn) * ring];
    const half: V3 = [Math.cos(yaw) * reach, 0, Math.sin(yaw) * reach];
    const ends = [1, -1].map((side): V3 => [middle[0] + half[0] * side, middle[1], middle[2] + half[2] * side]);
    return { ends, before: ends.map((p): V3 => [...p]) };
  });
  const nudge = (p: V3, by: V3, k: number) => { for (let i = 0; i < 3; i++) p[i] += by[i] * k; };
  for (let step = 0; step < 170; step++) {
    for (const { ends, before } of beans)
      ends.forEach((p, e) => {
        const now: V3 = [...p];
        for (let i = 0; i < 3; i++) p[i] += (p[i] - before[e][i]) * 0.9 - (i === 1 ? 0.006 : 0);
        before[e] = now;
      });
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < beans.length; i++)
        for (let j = i + 1; j < beans.length; j++) {
          const [a, b] = [beans[i].ends, beans[j].ends];
          if (Math.abs(a[0][1] + a[1][1] - b[0][1] - b[1][1]) > 4) continue;
          const [s, t] = nearest(a[0], a[1], b[0], b[1]);
          const gap: V3 = [0, 1, 2].map((k) => lerp(a[0][k], a[1][k], s) - lerp(b[0][k], b[1][k], t)) as V3;
          const far = Math.hypot(...gap);
          if (far >= 2 * thick || far < 1e-6) continue;
          const push = scale(gap, (2 * thick - far) / far / 2);
          nudge(a[0], push, 1 - s), nudge(a[1], push, s), nudge(b[0], push, t - 1), nudge(b[1], push, -t);
        }
      for (const { ends: [a, b] } of beans) {
        const line = sub(b, a);
        const off = (Math.hypot(...line) - 2 * reach) / Math.hypot(...line) / 2;
        nudge(a, line, off), nudge(b, line, -off);
        for (const p of [a, b]) {
          p[1] = Math.max(p[1], PROFILE[0][1] + thick * 0.9);
          const [out, most] = [Math.hypot(p[0], p[2]), wall(p[1]) - thick * 0.95];
          if (out > most) p[0] *= most / out, p[2] *= most / out;
        }
      }
    }
  }
  const low = beans.map(({ ends: [a, b] }) => (a[1] + b[1]) / 2);
  pile = beans.map(({ ends: [a, b] }, i): Nested => {
    const dir = normalize(sub(a, b));
    const yaw = Math.atan2(-dir[2], dir[0]);
    const pos: V3 = [(a[0] + b[0]) / 2, low[i], (a[2] + b[2]) / 2];
    const over = beans.filter(({ ends: [c, d] }, k) => low[k] > low[i] + 0.35 && Math.hypot((c[0] + d[0]) / 2 - pos[0], (c[2] + d[2]) / 2 - pos[2]) < 1.5).length;
    return { pos, yaw, quat: euler(yaw, Math.asin(clamp(dir[1], -1, 1)), (random() - 0.5) * 1.1), deep: clamp(over / 3) };
  }).sort((a, b) => a.pos[1] - b.pos[1]);
  return pile;
}

/** Los puntos más cercanos de dos segmentos, de 0 a 1 en cada uno. */
function nearest(a: V3, b: V3, c: V3, d: V3): [number, number] {
  const [u, v, w] = [sub(b, a), sub(d, c), sub(a, c)];
  const of = (p: V3, q: V3) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const [uu, uv, vv, uw, vw] = [of(u, u), of(u, v), of(v, v), of(u, w), of(v, w)];
  const area = uu * vv - uv * uv;
  let s = area > 1e-6 ? clamp((uv * vw - vv * uw) / area) : 0.5;
  const t = clamp((uv * s + vw) / vv);
  s = clamp((uv * t - uw) / uu);
  return [s, t];
}

/** Cómo queda en el cenicero el poroto que cayó en ese orden: cuatro en el fondo, y los demás en los huecos de arriba. */
export function settled(level: number, seed: number): { x: number; y: number; z: number; yaw: number; pitch: number } {
  const loose = (k: number) => ((seed * k) % 1) - 0.5;
  const [floor, from, ring, around] = level < 4 ? [0, 0, 1.12, 4] : level < 8 ? [1, 4, 0.86, 4] : [2, 8, 0.45, 2];
  const angle = ((level - from) / around) * TAU + floor * 0.8;
  return {
    x: Math.cos(angle) * ring, z: Math.sin(angle) * ring,
    y: 0.45 + BEAN.height / 2 + floor * 0.72,
    yaw: Math.PI / 2 - angle + loose(7.13) * 0.7, pitch: loose(13.7) * 0.24,
  };
}
