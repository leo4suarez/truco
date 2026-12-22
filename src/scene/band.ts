// Las cuentas del listón: cuánto mide según el nombre y cuánto se levanta de la mesa.

import { clamp } from "./math.ts";

/** Medio largo, sin las colas. El más corto deja aire a los costados de un nombre de dos o tres letras. */
export const MIN_HALF = 3.4;
export const MAX_HALF = 5.9;
/** Aire entre la última letra y la punta. */
export const MARGIN = 0.65;
/** Alto de la punta, desde donde la cinta se dobla para atrás. */
export const HIGH = 0.98;
/** Radio del primer doblez y del segundo, y cuánto vuelve la cinta por debajo entre uno y otro. */
export const [FIRST, SECOND, BACK] = [0.2, 0.17, 1.05];
/** Alto del pedazo que vuelve por debajo. */
export const UNDER = HIGH - FIRST * 2;

const CENTER = 0.3;

export const halfFor = (text: number): number => clamp(text / 2 + MARGIN, MIN_HALF, MAX_HALF);

/**
 * Alto de la cinta en la parte `t` del centro (0) a la punta (1). El centro descansa cerca de la mesa y las
 * puntas suben. En los cortos sube antes: si no, el doblez dorado, que mide siempre lo mismo, queda más alto
 * que la cinta y la atraviesa.
 */
export function bandLift(t: number, half: number): number {
  const fold = clamp(1 - (BACK + SECOND + 0.03) / half, 0.1, 0.99);
  const curve = Math.min(3, Math.log(0.49) / Math.log(fold));
  return CENTER + (HIGH - CENTER) * t ** curve;
}
