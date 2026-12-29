// Las figuras del living: los caballos de loza, la ternera, la bota de Navidad y lo que cuelga con ellos.
// Cada una se mide sobre su foto, en píxeles del recorte, y se modela en volumen.

import type { V3 } from "../src/scene/math.ts";
import type { Rgb } from "../src/scene/mesher.ts";
import { blend, bone, carve, limb, lump, pillow, type Clay } from "./sculpt.ts";

type Spot = (x: number, y: number, z?: number) => V3;
const paper = (x0: number, y0: number, sx: number, sy: number): Spot => (x, y, z = 0) => [x0 + x * sx, y0 - y * sy, z];
/** Puntos del dibujo con su altura y su radio, ya en la habitación. */
const chain = (at: Spot, points: readonly (readonly [number, number, number, number])[], k?: number): Clay =>
  limb(points.map(([x, y, z, r]) => [...at(x, y, z), r] as const), k);

/** Un caballo parado de manos, de loza esmaltada, chato por atrás. */
export function horse(): Clay {
  const at = paper(-110.8 - 75 * 0.0609, -5.8 + 55 * 0.0642, 0.0609, 0.0642);
  const body = blend([
    // Cogote, pecho, lomo y anca.
    chain(at, [[432, 128, 1.9, 2.7], [418, 182, 1.7, 3.1], [424, 236, 1.5, 4.1], [452, 300, 1.3, 5.3]], 1.6),
    lump(at(462, 350, 1.3), [6.1, 6.0, 4.1], 0.3),
    chain(at, [[448, 372, 1.1, 5.0], [388, 452, 1.0, 4.3], [318, 520, 1.1, 4.7]], 2.4),
    lump(at(284, 545, 1.5), [5.5, 5.2, 4.2], 0.5),
    lump(at(322, 590, 1.2), [3.5, 3.7, 3.3]),
  ], 2.6);
  const muscles = blend([
    lump(at(500, 336, 3.9), [3.1, 2.1, 1.7], 0.45),
    lump(at(470, 385, 3.6), [3.4, 1.7, 1.6], 0.5),
    lump(at(420, 330, 3.5), [2.0, 4.0, 1.6], -0.35),
    lump(at(268, 535, 4.1), [3.0, 3.4, 1.7], 0.4),
    lump(at(330, 480, 3.5), [2.6, 1.7, 1.4], 0.75),
    lump(at(395, 480, 3.0), [3.0, 1.3, 1.3], 0.85),
  ], 1.2);
  const head = blend([
    chain(at, [[446, 106, 2.6, 2.35], [505, 124, 2.7, 1.75], [558, 142, 2.5, 1.15]], 0.9),
    lump(at(468, 132, 3.3), [2.1, 1.75, 1.6], -0.3),
    lump(at(570, 146, 2.7), [1.05, 1.25, 1.1], -0.4),
    bone(at(428, 84, 2.8), at(440, 58, 3.0), 0.85, 0.28),
    bone(at(414, 92, 1.7), at(420, 66, 1.6), 0.8, 0.28),
    // Arco del ojo y carrillo.
    lump(at(497, 108, 3.9), [0.75, 0.5, 0.55], -0.3),
  ], 0.75);
  const legs = blend([
    // Las manos: la de arriba dobla y vuelve a la de abajo.
    chain(at, [[528, 312, 1.4, 2.6], [572, 292, 1.5, 1.95], [636, 256, 1.6, 1.6], [674, 274, 1.6, 1.45], [694, 318, 1.6, 1.25], [703, 366, 1.6, 1.2]], 0.7),
    chain(at, [[505, 388, 1.8, 3.0], [560, 368, 2.0, 2.2], [622, 352, 2.0, 1.65], [668, 356, 2.0, 1.6], [682, 400, 2.0, 1.15], [680, 446, 1.9, 1.05], [664, 482, 1.8, 1.3], [656, 512, 1.6, 0.75]], 0.7),
    // La pata de apoyo, con el garrón marcado.
    chain(at, [[326, 606, 1.4, 3.0], [292, 646, 1.4, 2.2], [262, 676, 1.4, 1.75], [252, 716, 1.4, 1.35], [262, 764, 1.4, 1.2], [252, 812, 1.4, 1.2], [244, 842, 1.2, 0.8]], 0.9),
    lump(at(268, 662, 1.9), [1.5, 1.1, 1.3], 0.7),
  ], 0.7);
  // La cola, en tres mechones retorcidos.
  const tail = blend([0, 1, 2].map((i) => {
    const o = (i - 1) * 11;
    return chain(at, [[222, 506 + o * 0.4, 1.3, 1.1], [166, 494 + o * 0.7, 1.7, 1.15], [116 + o * 0.6, 518 + o * 0.4, 1.9 - i * 0.25, 1.2], [104 + o, 562, 2.0 - i * 0.2, 1.25], [128 + o, 612, 1.9, 1.2], [146 + o * 1.1, 654, 1.8, 1.1], [188 + o * 0.7, 690 - o * 0.4, 1.7, 1.0], [228 + o * 0.3, 716 - o * 0.3, 1.5, 0.85]], 0.6);
  }), 0.55);
  const locks = [
    [[408, 88], [372, 112], [352, 146]], [[396, 104], [352, 132], [322, 180]], [[388, 124], [340, 158], [314, 214]], [[382, 146], [338, 186], [306, 246]],
    [[378, 172], [332, 212], [300, 278]], [[374, 198], [336, 246], [290, 306]], [[372, 224], [346, 270], [322, 316]], [[372, 246], [360, 288], [352, 318]], [[436, 78], [462, 84], [478, 100]],
  ] as const;
  const mane = blend(locks.map(([a, b, c], i) => chain(at, [[a[0], a[1], 2.4, 0.95], [b[0], b[1], 2.6 + 0.4 * Math.sin(i * 2.1), 1.05], [c[0], c[1], 2.0 + 0.3 * Math.cos(i * 1.7), 0.42]], 0.5)), 0.32);
  const whole = blend([blend([body, muscles], 1.5), head, legs, tail, mane], 0.85);
  const cuts: Clay[] = [
    bone(at(588, 162, 2.9), at(540, 160, 3.6), 0.2, 0.12),
    bone(at(574, 140, 3.7), at(579, 145, 3.6), 0.28),
    bone(at(502, 118, 4.4), at(494, 116, 4.4), 0.24),
    // Surcos: la paletilla, el flanco y la nalga.
    bone(at(440, 300, 6.4), at(500, 420, 5.6), 0.55, 0.3),
    bone(at(352, 540, 5.6), at(330, 470, 5.8), 0.5, 0.25),
  ];
  let clay = whole;
  for (const cut of cuts) clay = carve(clay, cut, 0.5);
  return (x, y, z) => Math.max(clay(x, y, z), 0.25 - z);
}
export const HORSE_BOX: readonly [V3, V3] = [[-113, -59, -0.4], [-69.5, -4, 7.2]];

/** La ternera echada, de yeso pintado. */
export function calf(): { clay: Clay; tint: (p: V3) => Rgb; box: readonly [V3, V3] } {
  const at = paper(-11.2 - 765 * 0.066, -90.6 + 100 * 0.0717, 0.066, 0.0717);
  const Z = 8.6;
  const clay = blend([
    blend([
      lump(at(828, 232, Z), [3.7, 3.7, 3.0], 0.1),
      chain(at, [[826, 238, Z, 3.0], [900, 240, Z, 2.95], [968, 240, Z, 3.0], [1008, 236, Z + 0.2, 2.7]], 1.4),
      chain(at, [[1006, 226, Z + 0.4, 2.5], [1032, 192, Z + 0.6, 1.95], [1048, 162, Z + 0.8, 1.7]], 1.0),
    ], 1.5),
    blend([
      lump(at(1056, 152, Z + 1.0), [2.2, 1.9, 1.8], -0.5),
      chain(at, [[1064, 158, Z + 1.4, 1.65], [1084, 176, Z + 1.9, 1.2], [1096, 184, Z + 2.0, 1.0]], 0.8),
      lump(at(1012, 166, Z + 1.0), [0.62, 1.75, 0.95], 0.25),
      lump(at(1106, 150, Z + 0.3), [0.5, 1.4, 0.8], -0.3),
      lump(at(1068, 118, Z + 0.9), [1.5, 0.8, 1.0], -0.1),
      bone(at(1086, 122, Z + 0.8), at(1096, 106, Z + 0.7), 0.42, 0.2),
    ], 0.5),
    // Las patas dobladas.
    chain(at, [[990, 262, Z + 1.8, 1.7], [1030, 250, Z + 2.6, 1.15], [1066, 274, Z + 2.8, 0.95], [1090, 294, Z + 2.8, 0.95]], 0.6),
    chain(at, [[950, 276, Z + 2.0, 1.5], [1010, 288, Z + 3.0, 1.05], [1060, 294, Z + 3.4, 0.9]], 0.6),
    chain(at, [[812, 262, Z + 1.8, 2.0], [872, 282, Z + 2.6, 1.3], [846, 294, Z + 3.3, 0.95]], 0.7),
    chain(at, [[800, 270, Z + 1.0, 1.6], [782, 284, Z + 2.2, 1.0], [806, 294, Z + 3.2, 0.95]], 0.6),
    chain(at, [[792, 206, Z - 1, 0.7], [776, 250, Z, 0.5], [786, 292, Z + 1, 0.55]], 0.5),
  ], 0.7);
  const patch = (p: V3, u: number, v: number, ru: number, rv: number) => {
    const [x, y] = at(u, v);
    const wobble = 1 + 0.16 * Math.sin(p[0] * 2.3 + p[1] * 1.7) + 0.1 * Math.sin(p[1] * 3.9 - p[0]);
    return Math.hypot((p[0] - x) / (ru * 0.066), (p[1] - y) / (rv * 0.0717)) < wobble;
  };
  const tint = (p: V3): Rgb => {
    if (patch(p, 822, 212, 40, 34) || patch(p, 978, 240, 26, 32) || patch(p, 1070, 112, 24, 12)) return [0.018, 0.017, 0.017];
    if ([[1092, 297], [1068, 297], [846, 297], [806, 297]].some(([u, v]) => patch(p, u, v, 17, 13))) return [0.075, 0.028, 0.017];
    if (patch(p, 1100, 188, 12, 12)) return [0.52, 0.19, 0.12];
    if (patch(p, 1012, 168, 9, 20)) return [0.55, 0.20, 0.09];
    const old = 0.5 + 0.5 * Math.sin(p[0] * 1.1 + 2 * Math.sin(p[1] * 0.9));
    return [0.62 - 0.05 * old, 0.55 - 0.07 * old, 0.40 - 0.09 * old];
  };
  const [x0, y0] = at(752, 314);
  const [x1, y1] = at(1132, 92);
  return { clay: (x, y, z) => Math.max(clay(x, y, z), y0 + 0.9 - y), tint, box: [[x0, y0, 4.2], [x1, y1, 14]] };
}

/** Del panel de ladrillos, medido sobre la foto. */
export const onPanel: Spot = (x, y, z = 0) => [(x - 868) * 0.0996 - 50, -(y - 20) * 0.1005, z];
const flat = (points: readonly (readonly [number, number])[]) => points.map(([x, y]) => onPanel(x, y).slice(0, 2) as unknown as readonly [number, number]);

/** La bolsita de cuero crudo que cuelga del cuerno. */
export const pouch = (): Clay => blend([
  chain(onPanel, [[1222, 366, 4.4, 1.5], [1236, 388, 5.4, 2.2], [1250, 420, 5.8, 2.7], [1254, 438, 5.7, 2.2]], 0.9),
  lump(onPanel(1216, 360, 4.2), [1.6, 0.9, 1.2], 0.6),
], 0.7);

/** Papá Noel, medido sobre su foto: gorro, barba, panza y brazos. En unidades propias: 22 de alto, parado en y = 0. */
export function santa(): { clay: Clay; tint: (p: V3) => Rgb; box: readonly [V3, V3] } {
  const parts: [Clay, Rgb][] = [
    [blend([lump([0, 5.4, 0], [4.3, 5.4, 3.4]), chain((x, y, z = 0) => [x, y, z], [[-3.4, 7.8, 0.6, 1.7], [-5.0, 5.6, 1.8, 1.5], [-3.6, 4.4, 3.2, 1.2]]), chain((x, y, z = 0) => [x, y, z], [[3.4, 7.8, 0.6, 1.7], [5.0, 5.8, 1.6, 1.5], [3.8, 4.8, 3.0, 1.2]])], 0.8), [0.34, 0.018, 0.022]],
    [lump([0, 13.2, 0.6], [2.7, 2.8, 2.5]), [0.55, 0.27, 0.17]],
    [blend([lump([0, 10.9, 1.8], [3.3, 3.1, 1.9]), lump([-1.3, 12.2, 2.9], [1.4, 0.7, 0.6], 0.3), lump([1.3, 12.2, 2.9], [1.4, 0.7, 0.6], -0.3)], 0.5), [0.72, 0.68, 0.58]],
    [lump([0, 12.9, 3.2], [0.55, 0.5, 0.5]), [0.5, 0.12, 0.08]],
    [chain((x, y, z = 0) => [x, y, z], [[0, 15.2, 0, 3.0], [0.6, 17.4, -0.4, 2.2], [1.7, 19.2, -0.8, 1.2]], 0.8), [0.36, 0.02, 0.024]],
    [blend([0, 1, 2, 3, 4, 5, 6, 7].map((i) => lump([Math.cos(i * 0.785) * 2.6, 15.0, 0.2 + Math.sin(i * 0.785) * 2.5], [1.1, 0.8, 1.1])), 0.5), [0.74, 0.70, 0.62]],
    [lump([2.1, 20.6, -0.8], [1.35, 1.35, 1.35]), [0.74, 0.70, 0.62]],
    [blend([lump([-2.0, 1.2, 1.2], [2.0, 1.4, 2.6]), lump([2.0, 1.2, 1.2], [2.0, 1.4, 2.6])], 0.4), [0.03, 0.022, 0.018]],
    [lump([0, 6.2, 3.0], [2.2, 1.5, 1.0]), [0.45, 0.30, 0.08]],
  ];
  const clay = blend(parts.map(([c]) => c), 0.35);
  return {
    clay,
    tint: ([x, y, z]) => parts.reduce((best, [c, tone]) => { const d = c(x, y, z); return d < best[0] ? [d, tone] as [number, Rgb] : best; }, [Infinity, [1, 1, 1]] as [number, Rgb])[1],
    box: [[-7.5, -0.4, -4.4], [7.5, 22.6, 5.6]],
  };
}
