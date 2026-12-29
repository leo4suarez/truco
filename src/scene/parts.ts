// Las piezas de los objetos de la mesa: qué materiales entiende `prop-main.wgsl` y qué matriz mueve a cada una.

import type { Mesher } from "./mesher.ts";

export const KINDS = {
  shell: 0, grille: 1, dial: 2, wing: 3, chrome: 4, dark: 5, page: 6, board: 7, wire: 8, edge: 9, back: 10, red: 11, legend: 12, wheel: 13, cover: 14, pack: 15, raw: 16, led: 17, steel: 18,
} as const;
export type Kind = keyof typeof KINDS;
export type Parts = Mesher<Kind>;

/** El shader separa la radio, la libreta y el mazo por el número de pieza: van en ese orden. */
export const PART = { radio: 0, wheel: 1, needle: 2, antenna: 3, page: 4, cover: 5, pile: 6, card: 7, pack: 8 } as const;
export const PROP_PARTS = 9;
