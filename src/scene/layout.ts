// Dónde va cada cosa sobre la mesa, en centímetros aproximados.
// El fósforo mide siempre lo mismo: ver el tablero de a 30 aleja la cámara, no achica las piezas.

import type { BoardView, Side } from "../app/rules.ts";
import type { BoxMode } from "../app/settings.ts";
import { ASHTRAY } from "./ashtray.ts";
import { seeded } from "./math.ts";

export const MATCH_LENGTH = 4.4;
export const MATCH_RADIUS = 0.13;
export const TABLE = { x: 38, z: 25 };

/** Medio lado del cuadrado que forman cuatro fósforos. */
const HALF_SIDE = 2.56;

export interface Slot {
  x: number;
  z: number;
  /** Hacia dónde apunta la cabeza. */
  yaw: number;
}

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export interface NameSpot {
  x: number;
  z: number;
  scale: number;
}

export interface BoxPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Vuelta sobre el largo: en 90° la caja queda parada de canto, con la etiqueta al frente. */
  roll: number;
  /** Hacia qué extremo se desliza la bandeja, en su propio eje. */
  opens: 1 | -1;
}

/** Un objeto apoyado en la mesa. */
export interface Spot {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface Layout {
  view: BoardView;
  boxMode: BoxMode;
  /** La caja de cada equipo. */
  forms: Forms;
  area: Rect;
  /** Centro del listón de cada equipo y su tamaño. */
  names: [NameSpot, NameSpot];
  /** Franja donde se escribe el tanto con tiza, abajo del listón. */
  states: [Rect, Rect];
  slots: [Slot[], Slot[]];
  boxes: [BoxPose, BoxPose, BoxPose];
  /** La radio de canto a la izquierda y el mazo a la derecha. En el teléfono parado van arriba, por encima de los listones. */
  radio: Spot | null;
  deck: Spot | null;
  /** El cenicero, donde caen los fósforos que se deshacen: al pie de la línea del medio, o a un costado si ahí va la caja grande. */
  ashtray: Spot;
  /** Líneas de tiza: la del medio y, de a 30, la que separa malas de buenas en cada lado. */
  lines: [number, number, number, number][];
}

/** Lo que ocupan el mazo y la radio arriba de los listones, en el teléfono parado. */
const ROOF = 11.4;

/**
 * En el teléfono sobra alto: el mazo y la radio van contra el borde de arriba de la pantalla, el mazo al medio.
 * `far` es la mesa que se ve más al fondo y `half` hasta dónde llega a los costados. Si no sobra, quedan pegados a los listones.
 */
export function aloft({ radio, deck }: Layout, far: number, half: number): { radio: Spot; deck: Spot } | null {
  if (!radio || !deck) return null;
  const up = Math.min(deck.z, far + 6.2) - deck.z;
  return { deck: { ...deck, z: deck.z + up }, radio: { ...radio, x: Math.max(8.6, half - 6.7), z: radio.z + up } };
}

/** Largo y ancho de una caja, en veces la común. */
export type Shape = readonly [length: number, width: number];
export interface Form {
  /** Va parada, para que la etiqueta se lea derecha. */
  tall: boolean;
  shape: Shape;
}
export type Forms = readonly [Form, Form];
const COMMON: Form = { tall: false, shape: [1, 1] };

const heading = (dx: number, dz: number) => Math.atan2(-dz, dx);

/** Cuadrado y diagonal, con las cabezas dando la vuelta: izquierda, arriba, derecha, abajo, cruz. */
function square(cx: number, cz: number, seed: number): Slot[] {
  const s = HALF_SIDE;
  const sides: [number, number, number, number][] = [
    [-s, 0, 0, -1],
    [0, -s, 1, 0],
    [s, 0, 0, 1],
    [0, s, -1, 0],
    [0, 0, 1, -1],
  ];
  return sides.map(([x, z, dx, dz], i) => {
    const random = seeded(seed * 31 + i * 7 + 3);
    return {
      x: cx + x + (random() - 0.5) * 0.16,
      z: cz + z + (random() - 0.5) * 0.16,
      yaw: heading(dx, dz) + (random() - 0.5) * 0.085,
    };
  });
}

export const BOX = { length: 5.4, width: 3.6, height: 1.5 };
/** Apaisada como la etiqueta: la bandeja sale por el costado. */
export const BIG_BOX = { length: 8.1, width: 5.4, height: 2.2 };

export type BoxSize = typeof BOX;
export const sized = (box: BoxSize, [length, width]: Shape): BoxSize => ({ length: box.length * length, width: box.width * width, height: box.height });

/** Lo que asoma la bandeja, entreabierta como queda en la partida. */
const TRAY = 0.33;

/** Un cuarto de vuelta para que la etiqueta parada se lea derecha: apoya en la misma línea y abre hacia arriba. */
function upright(pose: BoxPose, size: BoxSize, base: number): BoxPose {
  return { ...pose, z: pose.z + (base - size.length) / 2, yaw: Math.PI / 2 + pose.yaw, opens: 1 };
}

/** Cajas guardadas fuera de cuadro. */
const AWAY = (x: number, z: number): BoxPose => ({ x, y: 0, z, yaw: 0, roll: 0, opens: 1 });

/**
 * Cada equipo lleva una sola columna: los cuadrados se apilan de arriba hacia abajo, nunca al costado.
 * De a 15 son tres; de a 30, seis, con la raya que separa malas de buenas a la mitad.
 * `narrow`, para el teléfono parado: columnas juntas y las cajas abajo, que a los costados no hay lugar.
 * `props` hace lugar para la radio y el mazo, que en pantallas grandes y en el teléfono parado reemplazan a los botones.
 */
export function createLayout(view: BoardView, boxMode: BoxMode, narrow = false, forms: Forms = [COMMON, COMMON], props = false): Layout {
  const center = boxMode === "centro";
  const big = view === 30;
  // La caja grande, abierta, ocupa el medio: las columnas le hacen lugar.
  const column = narrow ? 7.4 : big ? 13 : center ? 10.4 : 8.2;
  const scale = narrow ? 0.96 : big ? 1.55 : 1;
  const top = big ? -21.2 : -12.4;
  const ribbon = top + 1.75 * scale;
  const state = ribbon + 3.75 * scale;
  const pitch = big ? 5.75 : 5.95;
  const first = state + 0.85 * scale + 1.25 + HALF_SIDE;
  const gap = 1.5;
  const rows = Array.from({ length: big ? 6 : 3 }, (_, i) => first + i * pitch + (i > 2 ? gap : 0));
  const last = rows[rows.length - 1];
  const bottom = last + HALF_SIDE + 0.5;
  // Las cajas van bien separadas de los fósforos que cuentan: las dos chicas a los costados, la grande más abajo.
  const base = center ? BIG_BOX : BOX;
  const deep = base.width / 2;
  const sizes = forms.map((form) => sized(base, form.shape));
  const used = center ? [0] : [0, 1];
  const boxX = narrow ? column + 0.9 : column + (big ? 13.4 : 11.9);
  // En el teléfono las paradas necesitan, además, lugar para abrirse hacia arriba.
  const taller = narrow ? Math.max(0, ...used.map((i) => (forms[i].tall ? sizes[i].length * (1 + TRAY) - base.width - 1.2 : 0))) : 0;
  const boxZ = narrow ? bottom + 2 + deep + taller : center ? last + (big ? 1.6 : 2.1) : last - (big ? 1.6 : 0.8);
  const half = narrow || center ? Math.max(column + 7.4 * scale, narrow ? 0 : column + HALF_SIDE + 8.8) : boxX + 3;
  const over = top - 0.6 - 4.75;
  const aside = big ? 1 : -3.1;
  const divide = big ? (rows[2] + rows[3]) / 2 : 0;
  const reach = HALF_SIDE + 1.1;
  const stack = (x: number, seed: number) => rows.flatMap((z, i) => square(x, z, seed + i));
  const strip = (x: number): Rect => ({ x0: x - 5 * scale, x1: x + 5 * scale, z0: state - 0.85 * scale, z1: state + 0.85 * scale });
  const away = half + 90;
  const ashtray: Spot = {
    x: !center ? 0 : narrow ? 9.4 : half - 3.9, y: 0, yaw: 0.3,
    z: narrow ? boxZ - (center ? 0.3 : 0.6) : center ? boxZ - 0.4 : bottom - ASHTRAY.radius - 0.2,
  };
  const foot = ashtray.z - ASHTRAY.radius - 0.8;
  const place = (pose: BoxPose, i: number) => (forms[i].tall ? upright(pose, sizes[i], base.width) : pose);
  return {
    view,
    boxMode,
    forms,
    area: { x0: -half, z0: narrow && props ? top - ROOF : top, x1: half, z1: center || narrow ? Math.max(boxZ + deep + 0.5, ashtray.z + ASHTRAY.radius + 0.3) : bottom },
    names: [{ x: -column, z: ribbon, scale }, { x: column, z: ribbon, scale }],
    states: [strip(-column), strip(column)],
    slots: [stack(-column, 1), stack(column, 11)],
    boxes: center
      ? [AWAY(-away, 6), AWAY(away, 6), place({ x: forms[0].tall ? 0 : -1.35, y: 0, z: boxZ, yaw: 0.025, roll: 0, opens: 1 }, 0)]
      : [
          place({ x: -boxX, y: 0, z: boxZ, yaw: 0.06, roll: 0, opens: 1 }, 0),
          place({ x: boxX, y: 0, z: boxZ, yaw: -0.05, roll: 0, opens: -1 }, 1),
          AWAY(0, 58),
        ],
    radio: !props ? null : narrow ? { x: 8.6, y: 0, z: over + 0.2, yaw: -0.09 } : { x: 1.7 - half, y: 0, z: aside, yaw: Math.PI / 2 - 0.05 },
    deck: !props ? null : narrow ? { x: 0, y: 0, z: over, yaw: -0.04 } : { x: half - 3.7, y: 0, z: aside, yaw: -0.07 },
    ashtray,
    lines: [
      [0, top + 1, 0, center && !narrow ? boxZ - (forms[0].tall ? sizes[0].length * (1 + TRAY) - deep + 1.2 : 4) : center ? bottom - 0.6 : Math.min(bottom - 0.6, foot)],
      [-column - reach, divide, -column + reach, divide],
      [column - reach, divide, column + reach, divide],
    ],
  };
}

/** En pantallas grandes la libreta va al medio, y la caja se corre a su derecha. Con más ancho se separan. */
export function lobbyBox(aspect: number): BoxPose {
  const wide = Math.max(-0.2, Math.min(0.75, aspect - 1.33));
  return { x: 7.7 + wide * 5, y: 0, z: 0.4, yaw: 0.22, roll: 0, opens: 1 };
}

/** Los fósforos sueltos, por afuera de la libreta. */
export const lobbyMatches = (aspect: number): Slot[] => {
  const { x } = lobbyBox(aspect);
  return [
    { x: x + 0.7, z: 3.9, yaw: 0.25 },
    { x: x + 2.9, z: 3.3, yaw: 2.5 },
    { x: x + 0.4, z: 5, yaw: -0.18 },
    { x: -x - 0.2, z: 3.7, yaw: 0.35 },
    { x: -x - 1.9, z: 2.2, yaw: 2.75 },
  ];
};

/** Bodegón de la recepción: la caja abierta abajo al medio y unos fósforos sueltos alrededor. */
export const LOBBY = {
  boxes: [
    { x: -0.9, y: 0, z: 4.6, yaw: 0.2, roll: 0, opens: 1 },
    { x: 34, y: 0, z: 2, yaw: 0, roll: 0, opens: -1 },
    { x: 0, y: 0, z: 58, yaw: 0, roll: 0, opens: 1 },
  ] as [BoxPose, BoxPose, BoxPose],
  matches: [
    { x: 6.7, z: 5.8, yaw: 0.5 },
    { x: 8.1, z: 4.2, yaw: 2.3 },
    { x: 8.4, z: 7.5, yaw: -0.3 },
    { x: -7.6, z: 6.6, yaw: 0.35 },
    { x: -8.7, z: 4.8, yaw: 2.75 },
  ] as Slot[],
};

/** Lo que ocupa una caja en la mesa, con la bandeja asomada: corrimiento del centro y medias medidas. */
export function footprint({ yaw, opens }: BoxPose, { length, width }: BoxSize): { x: number; z: number; hx: number; hz: number } {
  const [c, s] = [Math.cos(yaw), -Math.sin(yaw)];
  const out = (opens * TRAY * length) / 2;
  const [l, w] = [(length * (1 + TRAY)) / 2, width / 2];
  return { x: c * out, z: s * out, hx: Math.abs(c) * l + Math.abs(s) * w, hz: Math.abs(s) * l + Math.abs(c) * w };
}

/** Lo mismo para algo de medidas simples, centrado en su lugar. */
export function shade(yaw: number, length: number, width: number): ReturnType<typeof footprint> {
  const [c, s] = [Math.abs(Math.cos(yaw)), Math.abs(Math.sin(yaw))];
  return { x: 0, z: 0, hx: (c * length + s * width) / 2, hz: (s * length + c * width) / 2 };
}

/** Lo que nada puede tapar en plena partida: listones, tantos y fósforos. */
export function busy({ names, slots, states }: Layout): Rect[] {
  const around = (x: number, z: number, hx: number, hz: number): Rect => ({ x0: x - hx, x1: x + hx, z0: z - hz, z1: z + hz });
  return [
    ...names.map(({ x, z, scale }) => around(x, z + 0.4 * scale, 6.9 * scale, 2.3 * scale)),
    ...states.map(({ x0, x1, z0, z1 }) => ({ x0: x0 + 1.5, x1: x1 - 1.5, z0, z1 })),
    ...slots.map((column): Rect => {
      const [xs, zs] = [column.map((s) => s.x), column.map((s) => s.z)];
      return { x0: Math.min(...xs) - 0.5, x1: Math.max(...xs) + 0.5, z0: Math.min(...zs) - 0.5, z1: Math.max(...zs) + 0.5 };
    }),
  ];
}

/** El lugar libre más cercano a donde se quiso apoyar algo. `seen` son las cuatro puntas de mesa que entran en pantalla. */
export function settle(at: readonly [number, number], foot: ReturnType<typeof footprint>, rocks: readonly Rect[], seen: readonly (readonly [number, number])[]): [number, number] {
  const [farLeft, farRight, nearLeft, nearRight] = seen;
  const air = 0.5;
  const inside = (x: number, z: number): [number, number] => {
    const depth = Math.min(nearLeft[1] - foot.hz - foot.z - air, Math.max(farLeft[1] + foot.hz - foot.z + air, z));
    const k = (depth + foot.z - farLeft[1]) / (nearLeft[1] - farLeft[1]);
    const [x0, x1] = [farLeft[0] + (nearLeft[0] - farLeft[0]) * k, farRight[0] + (nearRight[0] - farRight[0]) * k];
    const [low, high] = [x0 + foot.hx - foot.x + air, x1 - foot.hx - foot.x - air];
    // Más ancho que lo que se ve: al medio.
    return [low > high ? (low + high) / 2 : Math.min(high, Math.max(low, x)), depth];
  };
  const free = (x: number, z: number) => rocks.every((r) => x + foot.x + foot.hx < r.x0 || x + foot.x - foot.hx > r.x1 || z + foot.z + foot.hz < r.z0 || z + foot.z - foot.hz > r.z1);
  const wanted = inside(...at);
  if (free(...wanted)) return wanted;
  // En anillos cada vez más grandes: el primero libre es el más cercano.
  for (let r = 0.4; r < 60; r += 0.4)
    for (let i = 0, n = Math.ceil(r * 12); i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const spot = inside(wanted[0] + Math.cos(a) * r, wanted[1] + Math.sin(a) * r);
      if (free(...spot)) return spot;
    }
  return wanted;
}

export const other = (side: Side): Side => (side === 0 ? 1 : 0);
