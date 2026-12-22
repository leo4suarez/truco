// La tapa de la libreta. Cuelga del espiral por delante de la hoja; al darla vuelta los agujeros corren
// por el alambre, pasa por arriba y termina atrás, abierta como un pie: la libreta queda parada sola.
// Acá están sus medidas, por dónde anda y qué parte de la hoja tapa mientras tanto.

import { TAU, clamp, lerp, smooth, type V3 } from "./math.ts";

/** La hoja: el origen es el medio del borde de abajo, y mira hacia +z. */
export const PAGE = { width: 9.4, height: 12.4, lean: 0.27 };
/** `hole`: a cuánto del borde de arriba están los agujeros. `gap` y `thick`: aire hasta la hoja y espesor del cartón. */
export const COVER = { width: 9.64, height: 12.46, hole: 0.24, gap: 0.02, thick: 0.1, round: 0.3 };
/** Lo que mide desde los agujeros hasta abajo. */
const LONG = COVER.height - COVER.hole;
/** El alambre, en el espacio de la hoja. */
export const RING = { y: PAGE.height + 0.02, z: -0.3, high: 0.36, deep: 0.43 };
/** Cuánto se abre el pie respecto de la vertical. */
const SPLAY = 0.26;
/** Vuelta entera menos lo que le falta para llegar a la mesa. */
const TURN = TAU - PAGE.lean - SPLAY;
/** Cuánto se separa de la hoja al señalarla. */
const LIFT = 0.13;

export interface CoverPose {
  /** Dónde están los agujeros, y cuánto giró: 0 cuelga adelante, un cuarto apunta a quien mira. */
  hole: V3;
  angle: number;
  /** Radianes de curva por centímetro. Positivo, la punta va adelante. */
  curl: number;
}

/** `turn` va de 0, cerrada, a 1, atrás. El cartón se dobla sólo mientras se mueve: la mano tira de la punta y después la frena el aire. */
export function coverPose(turn: number, speed: number, peek = 0): CoverPose {
  const angle = turn * TURN + peek * LIFT * (1 - clamp(turn));
  const around = lerp(-0.8, Math.PI + 0.8, clamp(turn));
  const bend = clamp(speed * lerp(0.62, -0.34, smooth(0.04, 0.42, turn)), -0.8, 1);
  return {
    // Atrás del todo ya no está el lomo de las hojas: queda un poco más lejos.
    hole: [0, RING.y + RING.high * Math.sin(around), RING.z + RING.deep * Math.cos(around) - 0.2 * clamp(turn)],
    angle,
    // Nunca se mete en la hoja.
    curl: Math.max(bend, -0.9 * angle) / LONG,
  };
}

/** Un punto de la tapa, a `s` centímetros de los agujeros y `t` de su cara de atrás: alto y profundidad en el espacio de la hoja. */
export function onCover({ hole, angle, curl }: CoverPose, s: number, t = COVER.gap + COVER.thick): readonly [y: number, z: number] {
  const a = curl * Math.max(s, 0);
  const k = Math.abs(a) < 1e-4 ? 0 : 1 / curl;
  const y = (k ? -Math.sin(a) * k : -s) + Math.sin(a) * t;
  const z = (k ? (1 - Math.cos(a)) * k : 0) + Math.cos(a) * t;
  const [c, d] = [Math.cos(angle), Math.sin(angle)];
  return [hole[1] + y * c + z * d, hole[2] + z * c - y * d];
}

/** Hasta dónde baja la tapa sobre la hoja, vista desde `eye`: la altura del último renglón tapado. Con todo a la vista, la de la hoja entera. */
export function covered(pose: CoverPose, eye: V3): number {
  let low = PAGE.height;
  for (let i = 0; i <= 16; i++) {
    const [y, z] = onCover(pose, (LONG * i) / 16);
    if (z > 0.005 && z < eye[2] - 0.5) low = Math.min(low, eye[1] + ((y - eye[1]) * eye[2]) / (eye[2] - z));
  }
  return clamp(low, 0, PAGE.height);
}

/** Medio ancho de la tapa a la altura `up` desde su borde de abajo, con las puntas redondeadas. */
export const coverHalf = (up: number): number => {
  const { round, width } = COVER;
  const d = Math.max(0, round - up);
  return width / 2 - round + Math.sqrt(Math.max(0, round * round - d * d));
};
/** A qué alturas, desde abajo, se corta la malla: más juntas en las puntas. */
export const COVER_ROWS: readonly number[] = [0, 0.06, 0.14, 0.26, COVER.round, ...Array.from({ length: 20 }, (_, i) => lerp(COVER.round, COVER.height, (i + 1) / 20))];
