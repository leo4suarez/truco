// Reglas de puntaje del truco argentino que le importan al anotador.
//
// Una partida a 30 se divide en malas (los primeros 15) y buenas (los otros 15).
// En la mesa se canta el tanto dentro de la mitad: con 16 puntos se tiene "1 buena".
// A 15 se juega una sola mitad.

export type Target = 15 | 30;
export type Side = 0 | 1;
export type BoardView = 15 | 30;
export type Phase = "malas" | "buenas";

export const HALF = 15;

export function phaseOf(score: number, target: Target): Phase {
  return target === 30 && score >= HALF ? "buenas" : "malas";
}

/** Lo que se lee debajo del nombre: "7 malas", "1 buena", "en buenas", "7 de 15". */
export function standing(score: number, target: Target): string {
  if (target === 15) return `${score} de 15`;
  if (score >= 30) return "30";
  const phase = phaseOf(score, target);
  const n = phase === "buenas" ? score - HALF : score;
  if (n === 0) return `en ${phase}`;
  return `${n} ${n === 1 ? phase.slice(0, -1) : phase}`;
}

export type MatchStatus = "live" | "gone" | "fire";

/**
 * Cómo está en la mesa el fósforo del punto `index` (desde 0) de un equipo con `score`.
 * Las malas sólo se queman cuando el tablero es de a 15 y las buenas necesitan el lugar: de a 30 quedan todas a la vista.
 * Todo el tablero se deduce del puntaje: así deshacer es simplemente volver a un puntaje anterior.
 */
export function matchStatus(index: number, score: number, target: Target, view: BoardView): MatchStatus {
  if (target === 30 && view === 15 && index < HALF && score >= HALF) return "gone";
  return score >= target ? "fire" : "live";
}

/** Lugar del fósforo en el tablero. De a 15, las buenas vuelven a empezar desde el primer lugar. */
export function slotOf(index: number, target: Target, view: BoardView): number {
  return target === 30 && view === 15 ? index % HALF : index;
}
