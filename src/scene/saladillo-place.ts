// Dónde queda el living de Saladillo respecto de la mesa. Aparte del resto, para saberlo sin traer la escena entera.

import type { V3 } from "./math.ts";
import type { Landmark } from "./wall.ts";

/** Centímetros de la mesa por unidad de la foto, y dónde caen en la foto la tapa de la mesa y su borde del fondo. */
export const ROOM = { scale: 0.36, top: -148, far: 195, edge: -25 };
export const inRoom = ([x, y, z]: V3): V3 => [x * ROOM.scale, (y - ROOM.top) * ROOM.scale, (z - ROOM.far) * ROOM.scale + ROOM.edge];
/** La pared del fondo, en las medidas de la mesa. */
export const FAR_WALL = inRoom([0, 0, 0])[2];
/** Dónde se cuelga el cuadro de la partida ganada: arriba de los ladrillos. */
export const NAIL = inRoom([0, 33, 0]);

/** Hasta dónde puede crecer la mesa en la partida sin meterse en el ropero ni en el friso, y para atrás. */
export const LIVING_TABLE = { x: 98, z: 71 };

const thing = (label: string, x: number, y: number, z: number, wide: number, tall: number): Landmark => ({ label, at: inRoom([x, y, z]), half: [(wide / 2) * ROOM.scale, (tall / 2) * ROOM.scale] });

/** Cómo se llama cada cosa del living, para saber a qué apunta un comentario. Lo chico va antes que lo que tiene atrás. */
export const LIVING_THINGS: readonly Landmark[] = [
  thing("los platos de la chimenea", 0, -30, 2, 100, 55),
  thing("los platos de abajo", 17, -68, 2, 60, 26),
  thing("la repisa de la chimenea", 0, -102, 8, 128, 22),
  thing("la chimenea", 0, -165, 4, 126, 84),
  thing("la ventana izquierda", -210, -54, 0, 136, 106),
  thing("la ventana derecha", 213, -56, 0, 144, 104),
  thing("el sillón largo", -215, -180, 20, 235, 60),
  thing("el sillón de la manta", 219, -175, 60, 100, 90),
  thing("el ropero", 300, -140, 60, 60, 140),
  thing("el cuadro de los caballos", -335, -36, 60, 30, 63),
];
