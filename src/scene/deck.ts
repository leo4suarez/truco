// El mazo de naipes: suelto, boca abajo, o asomado de su caja Casino. Acá están sus medidas, su forma,
// el dorso de cada color y cómo se cambia uno por otro.

import verde from "../assets/mazos/casino-verde.webp";
import rojo from "../assets/mazos/casino-rojo.webp";
import type { DeckId } from "../app/settings.ts";
import { Spring, clamp, lerp, mulQ, type Quat, type V3 } from "./math.ts";
import { rgb, type Rgb } from "./mesher.ts";
import { PART, type Kind, type Parts } from "./parts.ts";
import { Prop } from "./prop.ts";
import { Showcase } from "./showcase.ts";

export const CARD = { width: 6.1, height: 9.5, pile: 1.5 };
/** La caja, por afuera. `lid`: la solapa que cierra, con su lengüeta. */
const CASE = { width: 6.46, height: 9.86, depth: 1.86, wall: 0.045, lid: 2.86 };
/** Cuánto asoman las cartas, y cuánto más al señalarlas. */
const OUT = 1.9;
const MORE = 0.75;
/** Abierta sobre la mesa: del pie de la caja a la punta de la lengüeta. */
const LONG = CASE.height + CASE.lid;
/** El centro de la caja, contado desde el centro de todo, hacia la boca. */
const HOME = (CASE.height - LONG) / 2;
/** En el teléfono parado no hay alto para la caja abierta entera: va un poco más chica. */
const SMALL = 0.84;
/** El tamaño con que se muestra en el aire: entero, entra donde flota una caja de fósforos. */
const AFLOAT = { loose: 0.78, cased: 0.6 };

export interface DeckLook {
  name: string;
  /** Cómo se llama la caja en el panel. */
  caseName: string;
  /** La caja: el costado y el frente, uno al lado del otro. */
  art: string;
  /** Las dos tintas del tramado, y el papel. */
  back: readonly [string, string, string];
}
export const DECKS: Record<DeckId, DeckLook> = {
  rojo: { name: "Rojo", caseName: "Caja roja", art: rojo, back: ["#b3172a", "#c8263a", "#f3ece0"] },
  verde: { name: "Verde", caseName: "Caja verde", art: verde, back: ["#0f6b3c", "#1c8a50", "#f1efe0"] },
};

/** Lo que ocupa en la mesa. */
export const deckSize = (cased: boolean, narrow = false) => {
  const k = narrow ? SMALL : 1;
  return cased ? { width: CASE.width * k, length: LONG * k, height: CASE.depth * k } : { width: CARD.width, length: CARD.height, height: CARD.pile };
};

/** La lámina de la caja: el costado mide lo que su espesor. */
const SPINE = CASE.depth / (CASE.depth + CASE.width);

export function deckMesh(m: Parts): void {
  // Paquetes apenas corridos, como queda después de emparejarlo a mano.
  m.anchor = PART.pile;
  const packs = 6;
  const thick = (CARD.pile - 0.05) / packs;
  for (let i = 0; i < packs; i++) {
    const [dx, dy] = [Math.sin(i * 2.4) * 0.07, Math.cos(i * 3.7) * 0.08];
    m.tablet([dx - CARD.width / 2, dy - CARD.height / 2, i * thick], [dx + CARD.width / 2, dy + CARD.height / 2, (i + 1) * thick - 0.006], 0.42, 0.02, "edge", rgb("#ece5d4"));
    if (i === packs - 1) cardBack(m, [dx, dy, (i + 1) * thick]);
  }
  m.anchor = PART.card;
  m.tablet([-CARD.width / 2, -CARD.height / 2, 0], [CARD.width / 2, CARD.height / 2, 0.035], 0.42, 0.012, "edge", rgb("#f1ebdc"));
  // Despegado del canto: con el teléfono la cámara está más lejos y, más cerca, se pelean por el mismo lugar.
  cardBack(m, [0, 0, 0.05]);
  m.anchor = PART.pack;
  caseMesh(m);
}

/** La caja acostada boca arriba: la boca hacia +y, con la solapa abierta por detrás. */
function caseMesh(m: Parts): void {
  const { width, height, depth, wall } = CASE;
  const [hw, hh] = [width / 2, height / 2];
  const ink = [1, 1, 1] as const;
  const card = rgb("#a49b8b");

  // El contorno, visto desde la boca, con los cuatro cantos doblados. `u` corre por la lámina.
  const r = 0.075;
  const folds = 4;
  interface Edge { x: number; z: number; nx: number; nz: number; u: number }
  const corner = (cx: number, cz: number, from: number, u: number): Edge[] =>
    Array.from({ length: folds + 1 }, (_, i) => {
      const a = from + (i / folds) * (Math.PI / 2);
      return { x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r, nx: Math.cos(a), nz: Math.sin(a), u };
    });
  const strip = (edges: readonly Edge[], y0: number, y1: number) =>
    m.skin([y0, y1].map((y) => edges.map(({ x, z, nx, nz, u }) => m.vertex([x, y, z], [nx, 0, nz], [u, (hh - y) / height], ink, "pack"))), false);
  const [topRight, topLeft, lowLeft, lowRight] = [corner(hw - r, depth - r, 0, 1), corner(-hw + r, depth - r, Math.PI / 2, SPINE), corner(-hw + r, r, Math.PI, 0), corner(hw - r, r, Math.PI * 1.5, 0)];
  const last = <T,>(list: readonly T[]) => list[list.length - 1];
  for (const fold of [topRight, topLeft, lowLeft, lowRight]) strip(fold, -hh, hh);
  strip([last(topRight), topLeft[0]], -hh, hh);
  strip([last(topLeft), lowLeft[0]], -hh, hh);
  // El costado derecho repite el izquierdo, y el dorso repite el frente.
  strip([{ ...last(lowRight), u: 0 }, { ...topRight[0], u: SPINE }], -hh, hh);
  strip([{ ...last(lowLeft), u: 1 }, { ...lowRight[0], u: SPINE }], -hh, hh);
  // El pie sigue los dos colores del frente.
  m.quad([[-hw + 0.02, -hh, 0.02], [hw - 0.02, -hh, 0.02], [hw - 0.02, -hh, depth - 0.006], [-hw + 0.02, -hh, depth - 0.006]], "pack", ink, [SPINE, 0.996, 1, 0.996]);

  // La boca: el espesor del cartón y, adentro, el cartón sin imprimir.
  const [iw, i0, i1] = [hw - wall, wall, depth - wall];
  const lip = (a: V3, b: V3, c: V3, d: V3) => m.quad([a, b, c, d], "raw", card, [0, 0, 0, 0]);
  lip([-hw, hh, i1], [hw, hh, i1], [hw, hh, depth], [-hw, hh, depth]);
  for (const s of [-1, 1]) lip([s * iw, hh, 0], [s * hw, hh, 0], [s * hw, hh, depth], [s * iw, hh, depth]);
  const well = 3;
  const inner = (a: V3, b: V3) => m.quad([[a[0], hh - well, a[2]], [b[0], hh - well, b[2]], b, a], "raw", card, [0, 0, 1, well]);
  inner([-iw, hh, i1], [iw, hh, i1]);
  inner([-iw, hh, i0], [iw, hh, i0]);
  for (const s of [-1, 1]) inner([s * iw, hh, i0], [s * iw, hh, i1]);

  // La solapa, abierta: sigue la cara de atrás, se despega de la mesa y la lengüeta quiere volver a cerrarse.
  const rows = 18;
  const flap = Array.from({ length: rows + 1 }, (_, i) => {
    const s = (i / rows) * CASE.lid;
    const tongue = clamp((s - depth) / (CASE.lid - depth));
    const rise = 0.05 + 0.075 * s * s * 0.35 + 0.34 * tongue * tongue;
    const round = 0.62;
    const d = Math.max(0, round - (CASE.lid - s));
    const half = lerp(hw - 0.07, hw - 0.2, clamp(tongue * 6)) - round + Math.sqrt(Math.max(0, round * round - d * d));
    return { y: hh + s, z: rise, half, s };
  });
  const slope = flap.map((_, i) => {
    const [a, b] = [flap[Math.max(0, i - 1)], flap[Math.min(rows, i + 1)]];
    const l = Math.hypot(b.y - a.y, b.z - a.z);
    return [-(b.z - a.z) / l, (b.y - a.y) / l] as const;
  });
  const sheet = (lift: number, up: number, material: Kind, tint: Rgb) =>
    m.skin(flap.map(({ y, z, half, s }, i) => [-1, -0.5, 0, 0.5, 1].map((k) => m.vertex([k * half, y, z + lift], [0, slope[i][0] * up, slope[i][1] * up], up > 0 ? [k * half, well + 1 - s * 0.2] : [SPINE + 0.02, 0.05], tint, material))), false);
  sheet(0, 1, "raw", card);
  sheet(-wall, -1, "pack", ink);
  for (const s of [-1, 1]) m.skin(flap.map(({ y, z, half }) => [m.vertex([s * half, y, z], [s, 0, 0], [0, well + 1], card, "raw"), m.vertex([s * half, y, z - wall], [s, 0, 0], [0, well + 1], card, "raw")]), false);
}

/** El dorso, con las puntas redondeadas y el dibujo hasta el borde. */
function cardBack(m: Parts, [x, y, z]: V3): void {
  const [hw, hh, r] = [CARD.width / 2 - 0.015, CARD.height / 2 - 0.015, 0.42];
  const at = (dx: number, dy: number) => m.vertex([x + dx, y + dy, z], [0, 0, 1], [0.5 + dx / CARD.width, 0.5 - dy / CARD.height], [1, 1, 1], "back");
  const middle = at(0, 0);
  const rim = [0, 1, 2, 3].flatMap((k) =>
    Array.from({ length: 9 }, (_, i) => {
      const a = (k + i / 8) * (Math.PI / 2);
      const [sx, sy] = [k === 0 || k === 3 ? 1 : -1, k < 2 ? 1 : -1];
      return at(sx * (hw - r) + Math.cos(a) * r, sy * (hh - r) + Math.sin(a) * r);
    }),
  );
  rim.forEach((v, i) => m.triangle(middle, v, rim[(i + 1) % rim.length]));
}

export const BACK_SHEET = [656, 1024] as const;

/** El tramado: listones cruzados a 45° que dejan un cuadradito de papel en cada hueco. */
export function paintBack(id: DeckId): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = BACK_SHEET;
  const ctx = canvas.getContext("2d")!;
  const [one, two, paper] = DECKS[id].back;
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, ...BACK_SHEET);
  ctx.globalCompositeOperation = "multiply";
  ctx.lineWidth = 17;
  for (const [slope, color] of [[1, one], [-1, two]] as const) {
    ctx.strokeStyle = color;
    ctx.beginPath();
    for (let c = -1100; c < 1800; c += 40) {
      ctx.moveTo(c, slope > 0 ? 0 : 1024);
      ctx.lineTo(c + 1024, slope > 0 ? 1024 : 0);
    }
    ctx.stroke();
  }
  return canvas;
}

/** El mazo en la mesa, con su caja o sin ella. */
export class Deck extends Prop {
  readonly shown = new Showcase();
  cased = false;
  narrow = false;
  /** Carta de arriba corrida o, en la caja, cuánto más asoman todas. */
  readonly peek = new Spring(0, 0.3, 0.85);
  /** Achicado, cuando no hay lugar para la caja abierta entera. */
  readonly #scale = new Spring(1, 0.5);
  /** 1: levantado de canto, que es cuando se cambia uno por otro sin que se note. */
  readonly #flip = new Spring(0, 0.3, 0.9);
  #next: (() => void) | null = null;

  /** Cambia de aspecto: se levanta de canto, ahí se hace `change`, y vuelve a caer. Si llega otro pedido en el medio, vale el último. */
  swap(change: () => void, still: boolean): void {
    if (still) {
      this.#next = null;
      this.#flip.target = 0;
      return change();
    }
    this.#next = change;
    this.#flip.target = 1;
  }

  tick(dt: number): boolean {
    this.#scale.target = this.cased && this.narrow ? SMALL : 1;
    const springs = [this.peek, this.#scale, this.#flip];
    for (const s of springs) s.step(dt);
    if (this.#next && this.#flip.value > 0.93) {
      this.#next();
      this.#next = null;
      this.#flip.target = 0;
    }
    return this.shown.step(dt) || springs.some((s) => !s.settled(2e-3));
  }

  get size(): { width: number; length: number; height: number } {
    const { width, length, height } = deckSize(this.cased);
    return { width: width * this.grown, length: length * this.grown, height: height * this.grown };
  }

  get grown(): number {
    return lerp(this.#scale.value, this.cased ? AFLOAT.cased : AFLOAT.loose, clamp(this.shown.lift.value));
  }

  override get quat(): Quat {
    const roll = (this.#flip.value * Math.PI) / 2;
    return mulQ(this.shown.quat(super.quat), [0, 0, Math.sin(roll / 2), Math.cos(roll / 2)]);
  }

  override get pos(): V3 {
    const k = this.#flip.value;
    const { width, height } = this.size;
    // Guardado está detrás de quien mira: para mostrarlo se lo trae del costado.
    const [x, y, z] = this.parked && this.shown.floating ? [48, 0, 4] : super.pos;
    // De canto apoya sobre el costado, y un poco más arriba para no rozar.
    return this.shown.origin([x, y + (Math.abs(Math.sin((k * Math.PI) / 2)) * width) / 2 + Math.abs(k) * 0.7, z], this.quat, [0, height / 2, 0]);
  }

  /** Cómo va cada pieza, contada desde el centro del mazo: corrimiento, giro sobre la mesa y tamaño. */
  get pieces(): { pile: V3; card: V3; turn: number; pack: V3 } {
    const k = this.peek.value;
    if (!this.cased) return { pile: [0, 0, 0], card: [k * 0.55, CARD.pile + Math.abs(k) * 0.05, k * 0.3], turn: -k * 0.07, pack: [0, 0, -HOME] };
    const z = -(HOME + (CASE.height - CARD.height) / 2 - 0.1 + OUT + k * MORE);
    const floor = CASE.wall + 0.03;
    // La de arriba va un poco más salida: es la que se está por sacar.
    return { pile: [0, floor, z], card: [0.03, floor + CARD.pile + 0.01, z - 0.14 - Math.max(0, k) * 0.3], turn: 0, pack: [0, 0, -HOME] };
  }

  /** Lo que se toca, contado desde su centro. */
  get bounds(): [V3, V3] {
    const { width, length, height } = this.size;
    return [[-width / 2 - 0.3, 0, -length / 2 - 0.3], [width / 2 + 0.3, height, length / 2 + 0.3]];
  }
}
