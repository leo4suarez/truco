// Lo que se puede tocar de la pared del bar: dónde cuelga cada banderín y cómo se llama cada cosa.
// Sin nada de GPU, así también lo usan las pruebas y el servidor de desarrollo.

import { clamp, lerp, type V3 } from "./math.ts";
import type { ClubId } from "./pennants.ts";

export const BACK = -62;
/** Por debajo de este ancho sobre alto es un teléfono parado, y la recepción lleva su propio acomodo. */
export const UPRIGHT = 0.8;
export const PENNANT_Z = BACK + 0.75;
/** Alto sobre ancho del paño. */
export const PENNANT_RATIO = 704 / 512;

export interface Hung {
  id: ClubId;
  label: string;
  /** Lugar de fábrica: el medio del palo. */
  x: number;
  y: number;
  width: number;
}

/** Los cuatro grandes, en arco a los costados: el medio queda para la placa del menú. */
export const PENNANTS: readonly Hung[] = [
  { id: "racing", label: "Racing", x: -18.2, y: 13.9, width: 4.4 },
  { id: "boca", label: "Boca", x: -13.2, y: 15.3, width: 4.4 },
  { id: "river", label: "River", x: 13.2, y: 15.3, width: 4.4 },
  { id: "sanlorenzo", label: "San Lorenzo", x: 18.2, y: 13.9, width: 4.4 },
  { id: "independiente", label: "Independiente", x: 40.6, y: 11, width: 4.75 },
];

export type FrameId = "diego" | "camiseta" | "grafico" | "redondo" | "pepsi" | "equipos" | "violeta" | "banda" | "quimes" | "plano" | "vincha" | "arquero" | "amarillo" | "festejo" | "tira";

export interface Frame {
  id: FrameId;
  label: string;
  /** Lugar de fábrica: el centro. */
  x: number;
  y: number;
  /** La lámina, sin el marco. */
  width: number;
  height: number;
  /** Ancho del marco. En cero va sin enmarcar. */
  rail: number;
  /** En una pantalla angosta se encimaría con el cuadro de Diego. En el teléfono parado sí puede estar: ahí se elige qué se ve. */
  room?: boolean;
}

/** Los cuadros. Salvo Diego y la camiseta, salen todos de la foto de un bar de verdad. */
export const FRAMES: readonly Frame[] = [
  { id: "diego", label: "Diego", x: 30.5, y: 4.8, width: 9.4, height: 13.2, rail: 0.5 },
  { id: "camiseta", label: "La camiseta del 98", x: 19.4, y: 4.8, width: 9.4, height: 13.2, rail: 0.5, room: true },
  { id: "grafico", label: "El Gráfico", x: -16.4, y: 2.2, width: 5.6, height: 7, rail: 0.4 },
  { id: "redondo", label: "Redondo", x: 16.3, y: 2.2, width: 4.7, height: 7.2, rail: 0.32 },
  { id: "pepsi", label: "Pepsi", x: 38.1, y: 7.4, width: 4.1, height: 5.4, rail: 0.36 },
  { id: "equipos", label: "Los equipos", x: 38, y: 13.6, width: 3.6, height: 5, rail: 0.34 },
  { id: "violeta", label: "Marco violeta", x: 38, y: 0.9, width: 3.5, height: 5, rail: 0.44 },
  { id: "banda", label: "La banda roja", x: -18.4, y: 15.7, width: 2.6, height: 3.7, rail: 0.22 },
  { id: "quimes", label: "Quimes", x: -21.6, y: 3.9, width: 2.4, height: 3.6, rail: 0 },
  { id: "plano", label: "Plano del local", x: -21.6, y: 0.1, width: 3, height: 2.1, rail: 0 },
  { id: "vincha", label: "La vincha azul", x: 23.2, y: 16.2, width: 2.2, height: 2.9, rail: 0.52 },
  { id: "arquero", label: "El arquero", x: -22, y: 15.4, width: 2.2, height: 3.1, rail: 0.36 },
  { id: "amarillo", label: "El de amarillo", x: 16, y: 16.7, width: 2.4, height: 1.8, rail: 0.14 },
  { id: "festejo", label: "El festejo", x: 33.2, y: 16.5, width: 2.1, height: 1.7, rail: 0.28 },
  { id: "tira", label: "La tira de tres", x: 28.3, y: 16.3, width: 3.8, height: 2.95, rail: 0.36 },
];

/** Desde dónde se los ve: el frente del vidrio. */
export const FRAME_Z = BACK + 0.3;

/** Hasta dónde se puede colgar algo sin salirse del revoque. */
export const WALL = { x0: -21.4, x1: 50, y0: 0, y1: 20 };
export const FRAME_WALL = { x0: -23, x1: 50, y0: -1, y1: 20 };
/** Donde termina el zócalo de madera, que sobresale de la pared. */
export const WAINSCOT = -2.7;

/** Lo más abajo que puede ir el centro de un cuadro sin meterse atrás del zócalo. */
export const lowest = ({ height, rail }: Frame): number => Math.max(FRAME_WALL.y0, WAINSCOT + 0.1 + height / 2 + rail);

/** Cuánto acompaña a su costado cuando la pantalla se ensancha o se angosta. En el medio, nada; al fondo, lo mismo que la puerta. */
export function hang(x: number, shift: number, near = 0.42): number {
  const far = clamp((Math.abs(x) - 20) / 10);
  return x + clamp(x / 5, -1, 1) * lerp(near, shift < 0 ? 0.65 : 1, far) * shift;
}

/** Los cuadros no se arriman al angostarse: si no, taparían el estante. */
export const frameNear = (shift: number): number => (shift < 0 ? 0 : 0.42);

/** Los que no entran con este ancho de pantalla no se cuelgan. */
export function framed(frame: Frame, x: number, shift: number, upright = false): boolean {
  if (frame.room && shift < -4.4 && !upright) return false;
  const corner = -24 - shift * (shift < 0 ? 0.65 : 1);
  return hang(x, shift, frameNear(shift)) - frame.width / 2 - frame.rail > corner + 0.3;
}

/** Al revés: de dónde se lo ve a dónde hay que guardarlo. `hang` siempre crece, así que se busca por mitades. */
export function unhang(seen: number, shift: number, near = 0.42): number {
  let [low, high] = [-90, 90];
  for (let i = 0; i < 40; i++) {
    const middle = (low + high) / 2;
    if (hang(middle, shift, near) < seen) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

export interface Landmark {
  label: string;
  at: V3;
  /** Medio ancho y medio alto. */
  half: readonly [number, number];
}

type Fixed = Landmark & { anchor?: number };
const ON_WALL: readonly Fixed[] = [
  { label: "la puerta", at: [-30, -3, -56], half: [6, 9], anchor: -1 },
  { label: "la banderola de la puerta", at: [-30, 9.6, -56], half: [6, 2.6], anchor: -1 },
  { label: "la radio", at: [-28.5, 15.3, -57.5], half: [2.6, 2.2], anchor: -1 },
  { label: "el cartel de SALIDA", at: [-33.2, 14.3, -52.8], half: [2.2, 1.2], anchor: -1 },
  { label: "la silla de la izquierda", at: [-22.5, -3, -43], half: [3, 5.5], anchor: -1 },
  { label: "la lámpara colgante de la izquierda", at: [-21, 12.6, -50], half: [1.6, 2], anchor: -1 },
  { label: "el estante de arriba", at: [0, 4.2, BACK + 1.5], half: [12.6, 2.8] },
  { label: "el estante de abajo", at: [0, -2.2, BACK + 1.5], half: [12.6, 2.8] },
  { label: "la lámpara colgante de la derecha", at: [21, 12.6, -50], half: [1.6, 2], anchor: 1 },
  { label: "la silla de la derecha", at: [21.5, -3, -41], half: [3, 5], anchor: 1 },
  { label: "la mesa vecina", at: [30, 0.4, -44], half: [6.5, 1.6], anchor: 1 },
];

type Places<K extends string> = Readonly<Partial<Record<K, readonly [number, number]>>>;

/** Todo lo que hay en la recepción, donde se lo ve con este ancho de pantalla. */
export function landmarks(shift: number, places: Places<ClubId>, frames: Places<FrameId> = {}, upright = false): Landmark[] {
  const follow = (anchor = 0) => anchor * shift * (shift < 0 ? 0.65 : 1);
  return [
    ...ON_WALL.map(({ anchor, at, ...rest }) => ({ ...rest, at: [at[0] + follow(anchor), at[1], at[2]] as V3 })),
    ...FRAMES.flatMap((frame): Landmark[] => {
      const { id, label, width, height, rail } = frame;
      const [x, y] = frames[id] ?? [frame.x, frame.y];
      if (!framed(frame, x, shift, upright)) return [];
      return [{ label: `el cuadro «${label}»`, at: [hang(x, shift, frameNear(shift)), y, FRAME_Z], half: [width / 2 + rail, height / 2 + rail] }];
    }),
    ...PENNANTS.map(({ id, label, width, ...home }) => {
      const [x, y] = places[id] ?? [home.x, home.y];
      const high = (width * PENNANT_RATIO) / 2;
      return { label: `el banderín de ${label}`, at: [hang(x, shift), y - high, PENNANT_Z] as V3, half: [width / 2, high] as const };
    }),
  ];
}
