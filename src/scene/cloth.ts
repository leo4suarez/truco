// El mantel corrido sobre la mesa de nogal: una punta en cada esquina de la izquierda y todo el costado derecho.
// Se acomoda a lo que entra en pantalla, siempre por afuera de los listones y los fósforos.

import type { Shot } from "./camera.ts";
import { TABLE, type Layout } from "./layout.ts";
import { lerp } from "./math.ts";

export type P = readonly [number, number];
/** Borde de una tela: la tela queda a la izquierda de quien camina de `a` hacia `b`, visto desde arriba. */
export interface Hem {
  a: P;
  b: P;
}
export type Hems = [Hem, Hem, Hem];

/** Hacia adentro de la tela, y a qué distancia del centro de la mesa está el borde. */
export function inward({ a, b }: Hem): { n: P; t: number } {
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const size = Math.hypot(dx, dz) || 1;
  const n: P = [dz / size, -dx / size];
  return { n, t: a[0] * n[0] + a[1] * n[1] };
}

/** Una tela movida a mano: cuánto se corrió y cuánto giró, en radianes, alrededor del medio de su borde. */
export type Pull = readonly [x: number, z: number, turn: number];

const middle = ({ a, b }: Hem): P => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
/** Gira como las agujas del reloj, visto desde arriba. */
const spin = ([x, z]: P, turn: number): P => [x * Math.cos(turn) - z * Math.sin(turn), x * Math.sin(turn) + z * Math.cos(turn)];
const dot = (a: P, b: P) => a[0] * b[0] + a[1] * b[1];
/** Lugar de un punto a lo largo de un borde que mira hacia `n`. */
const along = (p: P, n: P) => p[1] * n[0] - p[0] * n[1];

/** Dónde quedó el borde después de moverla. `slide` es lo que se corrió a lo largo, para que el dibujo vaya pegado a la tela. */
export function pulled(hem: Hem, [x, z, turn]: Pull): { n: P; t: number; slide: number } {
  const home = inward(hem).n;
  const from = middle(hem);
  const n = spin(home, turn);
  const at: P = [from[0] + x, from[1] + z];
  return { n, t: dot(at, n), slide: along(at, n) - along(from, home) };
}

/** Gira la tela alrededor del punto de la mesa que está en `pivot`, que queda quieto. */
export function turned(hem: Hem, [x, z, turn]: Pull, pivot: P, by: number): Pull {
  const from = middle(hem);
  const arm = spin([from[0] + x - pivot[0], from[1] + z - pivot[1]], by);
  return [pivot[0] + arm[0] - from[0], pivot[1] + arm[1] - from[1], turn + by];
}

/** Lo que siempre queda a la vista de cada tela, para poder volver a agarrarla. */
const HOLD = 4;

/** Hasta dónde se deja llevar una tela: puede taparlo todo, pero no irse de la pantalla. `give` es cuánto cede pasado el límite. */
export function leash(hem: Hem, [x, z, turn]: Pull, seen: readonly P[], give = 0): Pull {
  const n = spin(inward(hem).n, turn);
  const t = dot(middle(hem), n);
  const reach = seen.map((p) => dot(p, n));
  const [low, high] = [Math.min(...reach) - 2 - t, Math.max(0, Math.max(...reach) - HOLD - t)];
  const soft = (v: number, a: number, b: number) => (v < a ? a + (v - a) * give : v > b ? b + (v - b) * give : v);
  const across = soft(x * n[0] + z * n[1], low, high);
  const aside = soft(along([x, z], n), -60, 60);
  return [across * n[0] - aside * n[1], across * n[1] + aside * n[0], turn];
}

const mix = (a: P, b: P, k: number): P => [lerp(a[0], b[0], k), lerp(a[1], b[1], k)];

/** Corre el borde hacia afuera lo justo para que cada punto quede sobre la madera, con ese aire. */
function clear(hem: Hem, points: readonly P[], air: number): Hem {
  const { n, t } = inward(hem);
  const over = Math.max(0, ...points.map((p) => p[0] * n[0] + p[1] * n[1] - t + air));
  const move = (p: P): P => [p[0] + n[0] * over, p[1] + n[1] * over];
  return { a: move(hem.a), b: move(hem.b) };
}

/** Lo que se ve de la mesa a la altura `z`: borde izquierdo y borde derecho. */
function visible(shot: Shot, aspect: number, right: number, z: number): P {
  const { elevation, distance, target } = shot;
  const [sin, cos] = [Math.sin(elevation), Math.cos(elevation)];
  const depth = distance + target[1] * sin - (z - target[2]) * cos;
  const half = depth * Math.tan(shot.fov / 2) * aspect;
  return [target[0] - half, target[0] + half * right];
}

/** A qué `z` toca la mesa el borde de arriba (1) o el de abajo (−1) de la pantalla. */
function depthAt(shot: Shot, ny: number): number {
  const down = shot.elevation - Math.atan(ny * Math.tan(shot.fov / 2));
  const height = shot.target[1] + Math.sin(shot.elevation) * shot.distance;
  return shot.target[2] + Math.cos(shot.elevation) * shot.distance - height / Math.tan(down);
}

/** La mesa que se ve a esa altura de la pantalla (en −1…1): a qué `z` está y hasta dónde llega a los costados. */
export function rim(shot: Shot, aspect: number, ny: number): { z: number; half: number } {
  const z = depthAt(shot, ny);
  return { z, half: visible(shot, aspect, 1, z)[1] - shot.target[0] };
}

/** Las cuatro puntas de la mesa que entran en pantalla. */
export function seen(shot: Shot, aspect: number, right: number): P[] {
  // En la recepción la cámara mira casi al ras: arriba de todo no hay mesa.
  const level = shot.elevation - shot.fov / 2 < 0.05;
  const far = level ? -TABLE.z : Math.max(-TABLE.z - 46, depthAt(shot, 1));
  return [far, depthAt(shot, -1)].flatMap((z) => visible(shot, aspect, right, z).map((x): P => [x, z]));
}

/** `right`: hasta dónde llega lo que no tapa el panel, de −1 a 1. Sin `layout`, la recepción. */
export function hems(shot: Shot, aspect: number, right: number, layout: Layout | null): Hems {
  const see = (z: number) => visible(shot, aspect, right, z);
  const share = (z: number, k: number) => lerp(see(z)[1], see(z)[0], k);
  if (!layout) {
    const back = -TABLE.z;
    return [
      { a: [see(-3)[0], -3], b: [share(back, 0.7), back] },
      { a: [-60, 60], b: [-90, 30] },
      { a: [share(back, 0.27), back], b: [Math.max(11.4, share(4, 0.2)), 4] },
    ];
  }
  const { names, slots, boxes, boxMode } = layout;
  const spots = slots[1];
  const bottom = Math.max(...spots.map((s) => s.z)) + 2.4;
  const column = Math.max(...spots.map((s) => s.x)) + 2.4;
  const ribbon = names[1].x + 7.5 * names[1].scale;
  const ribbonZ = names[1].z;
  const [z0, z1] = [depthAt(shot, 1), depthAt(shot, -1)];
  const at = (z: number, k: number): P => [share(z, k), z];
  const [topLeft, topRight, lowLeft, lowRight] = [at(z0, 1), at(z0, 0), at(z1, 1), at(z1, 0)];

  // Abajo, la caja de la derecha entra apoyada sobre la tela si tiene lugar al costado.
  const box = boxes[1];
  const beside = boxMode === "lados" && box.z < bottom;
  const low = beside ? box.x - 3.9 : boxMode === "lados" ? box.x + 3.4 : column + 1.4;
  const lowZ = beside ? box.z : bottom;
  return [
    clear({ a: mix(topLeft, lowLeft, 0.4), b: mix(topLeft, topRight, 0.3) }, [[-ribbon, ribbonZ - 1.6 * names[0].scale], [-ribbon, ribbonZ + 4 * names[0].scale]], 0.6),
    clear({ a: mix(lowLeft, lowRight, 0.3), b: mix(lowLeft, topLeft, 0.42) }, [[-column, bottom]], 1),
    { a: [Math.max(ribbon + 0.7, share(ribbonZ, 0.27)), ribbonZ], b: [Math.max(low, share(lowZ, 0.27)), lowZ] },
  ];
}
