// El cenicero de vidrio: su forma y cómo se acomodan adentro los fósforos que se deshacen.
// Lo dibuja `table.wgsl`, que así deja ver por el vidrio la misma mesa que hay abajo.

import { cross, normalize, sub, type V3 } from "./math.ts";
import type { Mesh } from "./meshes.ts";

/** Por afuera: hasta el borde, y el alto. */
export const ASHTRAY = { radius: 3.3, height: 1.5 };
/** Cuántos fósforos junta. Pasados ésos, el de más abajo se hunde y desaparece. */
export const ASHTRAY_ROOM = 10;
export const GLASS_STRIDE = 6;

/** De la mitad del fondo al borde, y por afuera hasta la base: radio y altura. */
const PROFILE: readonly (readonly [number, number])[] = [
  [0, 0.42], [0.7, 0.42], [1.35, 0.42], [1.8, 0.43], [2.04, 0.48], [2.2, 0.58], [2.31, 0.74], [2.4, 0.95], [2.48, 1.18], [2.57, 1.36], [2.69, 1.46], [2.83, 1.5],
  [2.99, 1.5], [3.13, 1.47], [3.24, 1.38], [3.3, 1.22], [3.29, 1.0], [3.23, 0.7], [3.15, 0.4], [3.07, 0.17], [2.99, 0.06], [2.88, 0.02],
];
/** Las cuatro muescas donde se apoya el cigarrillo. */
const REST = { half: 0.44, deep: 0.52, blend: 13 };
const QUARTER = Math.PI / 2;

/** Los ángulos de cada columna: apretados en las muescas, que es donde hay forma. */
const TURNS = [0, 1, 2, 3].flatMap((k) => {
  const zone = 0.21;
  const fine = Array.from({ length: 18 }, (_, i) => -zone + (i / 18) * zone * 2);
  const wide = Array.from({ length: 16 }, (_, i) => zone + (i / 16) * (QUARTER - zone * 2));
  return [...fine, ...wide].map((a) => k * QUARTER + a);
});

function point(row: number, angle: number): V3 {
  const [r, y] = PROFILE[row];
  const near = angle - Math.round(angle / QUARTER) * QUARTER;
  const across = (r * Math.sin(near)) / REST.half;
  const groove = ASHTRAY.height - REST.deep + across * across * REST.deep;
  // Se funden con un labio redondeado, como sale del molde.
  const k = REST.blend;
  const low = r > 2.2 && groove < 4 ? -Math.log(Math.exp(-k * y) + Math.exp(-k * groove)) / k : y;
  return [Math.cos(angle) * r, low, Math.sin(angle) * r];
}

export function glassMesh(): Mesh {
  const rows = PROFILE.length;
  const vertices: number[] = [];
  for (let row = 0; row < rows; row++)
    for (const angle of TURNS) {
      const at = point(row, angle);
      const out = sub(point(Math.min(rows - 1, row + 1), angle), point(Math.max(0, row - 1), angle));
      const along = row ? sub(point(row, angle + 0.012), point(row, angle - 0.012)) : [-Math.sin(angle), 0, Math.cos(angle)] as V3;
      vertices.push(...at, ...normalize(cross(along, out)));
    }
  const indices: number[] = [];
  const n = TURNS.length;
  // Primero el fondo y al final la pared de afuera: lo de adelante se mezcla con lo que ya está dibujado atrás.
  for (let row = 0; row + 1 < rows; row++)
    for (let i = 0; i < n; i++) {
      const [a, b] = [row * n + i, row * n + ((i + 1) % n)];
      indices.push(a, b, b + n, a, b + n, a + n);
    }
  return { vertices: new Float32Array(vertices), indices: new Uint32Array(indices) };
}

export interface Lying {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

/** Cómo queda en el cenicero el fósforo que cayó en ese orden, contando desde el fondo. */
export function lying(level: number, seed: number): Lying {
  const loose = (k: number) => ((seed * k) % 1) - 0.5;
  const yaw = level * 2.4 + loose(7.13) * 0.9;
  // Los de abajo quedan casi acostados; los de arriba, cruzados sobre los otros, con una punta contra la pared.
  const pitch = Math.min(0.34, 0.05 + level * 0.045) * (loose(13.7) < 0 ? -1 : 1);
  const [side, along] = [loose(3.31) * 0.9, loose(5.77) * 0.2];
  return {
    x: Math.cos(yaw) * along + Math.sin(yaw) * side,
    z: -Math.sin(yaw) * along + Math.cos(yaw) * side,
    y: 0.57 + Math.max(level * 0.15, Math.sin(Math.abs(pitch)) * 2.1),
    yaw, pitch,
  };
}
