// Lo que se toca en la escena además de los fósforos: la radio, la libreta donde se escriben los equipos,
// con su tapa, el mazo boca abajo y el cenicero. Acá están su forma, dónde se paran y cómo se los señala.
// La del cenicero, que es de vidrio, está en `ashtray.ts`.

import { ASHTRAY } from "./ashtray.ts";
import type { Movable } from "./boxes.ts";
import type { P } from "./cloth.ts";
import { COVER, COVER_ROWS, PAGE, RING, coverHalf, coverPose, covered, type CoverPose } from "./cover.ts";
import type { Spot } from "./layout.ts";
import { Spring, add, clamp, compose, corners, euler, hitBox, lerp, mulQ, nearestAngle, rotate, scale, sub, turnX, type M4, type Quat, type V3 } from "./math.ts";
import { Mesher, rgb, type Rgb } from "./mesher.ts";
import type { Mesh } from "./meshes.ts";

export const PROP_IDS = ["radio", "libreta", "mazo", "cenicero"] as const;
export type PropId = (typeof PROP_IDS)[number];

/** Lo que entiende `prop-main.wgsl`. */
const KINDS = { plastic: 0, grille: 1, dial: 2, ribs: 3, chrome: 4, dark: 5, page: 6, board: 7, wire: 8, edge: 9, back: 10, red: 11, legend: 12, wheel: 13, cover: 14 } as const;
type Kind = keyof typeof KINDS;

export const RADIO = { width: 9.6, height: 6, depth: 2.5 };
export const CARD = { width: 6.1, height: 9.5, pile: 1.5 };

/** Qué matriz mueve a cada pieza. */
const PART = { radio: 0, wheel: 1, needle: 2, antenna: 3, page: 4, cover: 5, pile: 6, card: 7 } as const;
export const PROP_PARTS = 8;

const { width: W, height: H, depth: D } = RADIO;
const WHEEL: V3 = [3.1, H - 0.42, 0.1];
const HINGE: V3 = [-W / 2 + 0.55, H + 0.1, -0.7];
const DIAL = { x0: 1.05, x1: 3.95, y0: 0.75, y1: 5.1 };

/** Dónde está cada dibujo en la lámina de `paintProps`, de 0 a 1. */
const CELL = { card: [0, 0, 656 / 2048, 1], dial: [688 / 2048, 0, 1288 / 2048, 900 / 1024], legend: [1312 / 2048, 0, 1952 / 2048, 128 / 1024] } as const;

export function propMesh(): Mesh {
  const m = new Mesher<Kind>(KINDS);
  const silver = rgb("#bdbab2");
  const black = rgb("#1c1b1b");
  const white = [1, 1, 1] as const;

  // La radio: cuerpo de plástico plateado, parlante de agujeros, dial oscuro y la punta derecha acanalada.
  m.anchor = PART.radio;
  m.tablet([-W / 2, 0.16, -D / 2], [W / 2, H, D / 2], 0.62, 0.3, "plastic", silver);
  m.tablet([W / 2 - 0.85, 0.3, -D / 2 + 0.1], [W / 2 + 0.07, H - 0.14, D / 2 + 0.05], 0.4, 0.2, "ribs", rgb("#a9a69e"));
  const z = D / 2 + 0.012;
  m.quad([[-4.4, 0.8, z], [0.75, 0.8, z], [0.75, 5.2, z], [-4.4, 5.2, z]], "grille", silver, [0, 0, 5.15, 4.4]);
  m.tablet([DIAL.x0 - 0.16, DIAL.y0 - 0.16, D / 2 - 0.1], [DIAL.x1 + 0.16, DIAL.y1 + 0.16, D / 2 + 0.07], 0.22, 0.06, "dark", black);
  const face = D / 2 + 0.082;
  m.quad([[DIAL.x0, DIAL.y0, face], [DIAL.x1, DIAL.y0, face], [DIAL.x1, DIAL.y1, face], [DIAL.x0, DIAL.y1, face]], "dial", white, CELL.dial);
  for (const x of [-W / 2 + 1.1, W / 2 - 1.5]) m.box([x - 0.45, 0, -0.75], [x + 0.45, 0.2, 0.75], "dark", black, 0.05);
  // El canto de arriba: las leyendas al lado de cada rueda, para leerlas con la radio vista desde arriba.
  m.quad([[-1.6, H + 0.004, 0.85], [2.2, H + 0.004, 0.85], [2.2, H + 0.004, 0.09], [-1.6, H + 0.004, 0.09]], "legend", silver, CELL.legend);
  m.box([-1.95, H - 0.05, -0.32], [4.25, H + 0.012, -0.18], "dark", rgb("#8b8880"), 0.01);
  m.tube([[HINGE[0], H - 0.1, HINGE[2]], [HINGE[0], H + 0.16, HINGE[2]]], 0.2, "chrome", white, 14);

  m.anchor = PART.wheel;
  const ring = Array.from({ length: 2 }, (_, i): V3 => [0, 0, -0.34 + i * 0.68]);
  m.tube(ring, 0.78, "wheel", rgb("#2c2a29"), 36);
  for (const side of [-1, 1]) disc(m, side * 0.34, 0.78, "dark", black);

  m.anchor = PART.needle;
  m.box([-0.028, -0.95, 0], [0.028, 0.95, 0.03], "red", rgb("#e0301e"), 0.008);

  m.anchor = PART.antenna;
  const reach = [0, 3, 5.7, 8.1];
  [0.115, 0.085, 0.058].forEach((r, i) => m.tube([[reach[i], 0, 0], [reach[i + 1], 0, 0]], r, "chrome", white, 12));
  m.sphere([reach[3] + 0.06, 0, 0], 0.13, "chrome", white, 14);

  // La libreta: hojas, cartón y espiral arriba.
  const { width, height } = PAGE;
  m.anchor = PART.page;
  m.box([-width / 2, 0.02, -0.52], [width / 2, height, -0.02], "edge", rgb("#e6dcc4"), 0.02);
  m.quad([[-width / 2, 0.02, 0], [width / 2, 0.02, 0], [width / 2, height, 0], [-width / 2, height, 0]], "page", rgb("#efe5cd"), [0, 0, width, height]);
  m.box([-width / 2 - 0.12, -0.08, -0.68], [width / 2 + 0.12, height + 0.05, -0.52], "board", rgb("#8a6a45"), 0.03);
  const rings = 25;
  for (let i = 0; i < rings; i++) {
    const x = lerp(-width / 2 + 0.35, width / 2 - 0.35, i / (rings - 1));
    // La boca de la espiral entra por el agujero de la hoja y sale por atrás del cartón.
    m.tube(Array.from({ length: 15 }, (_, k): V3 => {
      const a = -1.15 + (k / 14) * 5.4;
      return [x + k * 0.007, RING.y + Math.sin(a) * RING.high, RING.z + Math.cos(a) * RING.deep];
    }), 0.042, "wire", rgb("#a5a39c"), 6);
  }
  m.anchor = PART.cover;
  coverSheet(m);

  // El mazo: paquetes apenas corridos, como queda después de emparejarlo a mano.
  m.anchor = PART.pile;
  const packs = 6;
  const thick = (CARD.pile - 0.05) / packs;
  for (let i = 0; i < packs; i++) {
    const [dx, dy] = [Math.sin(i * 2.4) * 0.07, Math.cos(i * 3.7) * 0.08];
    const top = i === packs - 1;
    m.tablet([dx - CARD.width / 2, dy - CARD.height / 2, i * thick], [dx + CARD.width / 2, dy + CARD.height / 2, (i + 1) * thick - 0.006], 0.42, 0.02, "edge", rgb("#ece5d4"));
    if (top) cardBack(m, [dx, dy, (i + 1) * thick]);
  }
  m.anchor = PART.card;
  m.tablet([-CARD.width / 2, -CARD.height / 2, 0], [CARD.width / 2, CARD.height / 2, 0.035], 0.42, 0.012, "edge", rgb("#f1ebdc"));
  // Despegado del canto: con el teléfono la cámara está más lejos y, más cerca, se pelean por el mismo lugar.
  cardBack(m, [0, 0, 0.05]);
  return m.build();
}

/** La tapa, cortada en franjas para que se pueda curvar. Su origen son los agujeros y cuelga hacia abajo. */
function coverSheet(m: Mesher<Kind>): void {
  const white = [1, 1, 1] as const;
  const [kraft, green] = [rgb("#8a6a45"), rgb("#16300b")];
  const [back, front] = [COVER.gap, COVER.gap + COVER.thick];
  const bottom = COVER.hole - COVER.height;
  const strip = (at: (up: number) => [V3, V3], n: (up: number) => V3, material: Kind, tint: Rgb) => {
    let last: [number, number] | null = null;
    for (const up of COVER_ROWS) {
      const next = at(up).map((p) => m.vertex(p, n(up), [p[0] + COVER.width / 2, COVER.hole - p[1]], tint, material)) as [number, number];
      if (last) {
        m.triangle(last[0], last[1], next[1]);
        m.triangle(last[0], next[1], next[0]);
      }
      last = next;
    }
  };
  strip((up) => [[-coverHalf(up), bottom + up, front], [coverHalf(up), bottom + up, front]], () => [0, 0, 1], "cover", white);
  strip((up) => [[coverHalf(up), bottom + up, back], [-coverHalf(up), bottom + up, back]], () => [0, 0, -1], "board", kraft);
  for (const s of [-1, 1]) {
    const out = (up: number): V3 => {
      const d = clamp((COVER.round - up) / COVER.round);
      return [s * Math.sqrt(1 - d * d), -d, 0];
    };
    strip((up) => (s > 0 ? [[coverHalf(up), bottom + up, front], [coverHalf(up), bottom + up, back]] : [[-coverHalf(up), bottom + up, back], [-coverHalf(up), bottom + up, front]]), out, "board", green);
  }
  for (const [y, up] of [[bottom, 0], [COVER.hole, COVER.height]] as const) {
    const w = coverHalf(up);
    m.quad(up ? [[-w, y, front], [w, y, front], [w, y, back], [-w, y, back]] : [[-w, y, back], [w, y, back], [w, y, front], [-w, y, front]], "board", green);
  }
}

function disc(m: Mesher<Kind>, z: number, r: number, material: Kind, tint: readonly [number, number, number]): void {
  const n: V3 = [0, 0, Math.sign(z)];
  const middle = m.vertex([0, 0, z], n, [0, 0], tint, material);
  const rim = Array.from({ length: 37 }, (_, k) => m.vertex([Math.cos((k / 36) * Math.PI * 2) * r, Math.sin((k / 36) * Math.PI * 2) * r, z], n, [k / 36, 1], tint, material));
  for (let k = 0; k < 36; k++) m.triangle(middle, rim[k], rim[k + 1]);
}

/** El dorso, con las puntas redondeadas y el dibujo hasta el borde. */
function cardBack(m: Mesher<Kind>, [x, y, z]: V3): void {
  const [hw, hh, r] = [CARD.width / 2 - 0.015, CARD.height / 2 - 0.015, 0.42];
  const [u0, v0, u1, v1] = CELL.card;
  const at = (dx: number, dy: number) => m.vertex([x + dx, y + dy, z], [0, 0, 1], [lerp(u0, u1, 0.5 + dx / CARD.width), lerp(v0, v1, 0.5 - dy / CARD.height)], [1, 1, 1], "back");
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

/** El dorso de las cartas, el dial con la marca y las leyendas del canto. */
export function paintProps(brand: ImageBitmap): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [2048, 1024];
  const ctx = canvas.getContext("2d")!;

  // Tramado rojo: listones cruzados a 45° que dejan un cuadradito blanco en cada hueco.
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, 672, 1024);
  ctx.clip();
  ctx.fillStyle = "#f3ece0";
  ctx.fillRect(0, 0, 672, 1024);
  ctx.globalCompositeOperation = "multiply";
  ctx.lineWidth = 17;
  for (const [slope, color] of [[1, "#b3172a"], [-1, "#c8263a"]] as const) {
    ctx.strokeStyle = color;
    ctx.beginPath();
    for (let c = -1100; c < 1800; c += 40) {
      ctx.moveTo(c, slope > 0 ? 0 : 1024);
      ctx.lineTo(c + 1024, slope > 0 ? 1024 : 0);
    }
    ctx.stroke();
  }
  ctx.restore();

  const caps = (size: number, width = "") => `700 ${width} ${size}px "Cabin Variable", sans-serif`;
  const [x, w] = [688, 600];
  ctx.fillStyle = "#131211";
  ctx.fillRect(x - 16, 0, w + 32, 912);
  ctx.textAlign = "center";
  ctx.fillStyle = "#e9e2d2";
  ctx.drawImage(brand, x + 56, 76, w - 112, ((w - 112) * brand.height) / brand.width);
  const scale = (y: number, name: string, marks: string[], tone: string, up: boolean) => {
    ctx.strokeStyle = ctx.fillStyle = tone;
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (let i = 0; i <= 24; i++) {
      const px = x + 48 + (i / 24) * (w - 96);
      const long = i % 6 === 0 ? 34 : i % 3 ? 14 : 22;
      ctx.moveTo(px, y);
      ctx.lineTo(px, y + (up ? -long : long));
    }
    ctx.moveTo(x + 46, y);
    ctx.lineTo(x + w - 46, y);
    ctx.stroke();
    ctx.font = caps(42, "condensed");
    marks.forEach((mark, i) => ctx.fillText(mark, x + 50 + (i / (marks.length - 1)) * (w - 100), y + (up ? -50 : 78)));
    ctx.font = caps(34);
    ctx.fillText(name, x + w / 2, y + (up ? -112 : 134));
  };
  scale(400, "FM  MHz", ["88", "92", "96", "102", "108"], "#f1c77a", true);
  scale(520, "AM  kHz", ["53", "70", "90", "120", "160"], "#eadfca", false);
  ctx.fillStyle = "#b9b1a0";
  ctx.font = caps(32);
  ctx.fillText("TUNE", x + 96, 852);
  ctx.fillText("W-223", x + w - 100, 852);

  ctx.clearRect(1300, 0, 748, 140);
  ctx.fillStyle = "#1d1b19";
  ctx.font = caps(66, "condensed");
  ctx.textAlign = "right";
  ctx.letterSpacing = "8px";
  ctx.fillText("VOLUMEN", 1940, 88);
  return canvas;
}

const spot = (x: number, z: number, yaw = 0, y = 0): Spot => ({ x, y, z, yaw });
const GONE: Record<PropId, Spot> = { radio: spot(-64, -5, 0.3), libreta: spot(-60, 3.4, 0.35), mazo: spot(66, 4, -0.4), cenicero: spot(62, 32, 1.4) };

/** La recepción en pantalla grande: la libreta al medio, la radio a la izquierda. Con más ancho se separan. */
export function lobbySpots(aspect: number): Record<PropId, Spot> {
  const wide = clamp(aspect - 1.33, -0.2, 0.75);
  return { radio: spot(-9.3 - wide * 6, -4.6, 0.3), libreta: spot(0, 3.3), mazo: GONE.mazo, cenicero: GONE.cenicero };
}

/** En pantallas chicas: parado, la libreta atrás y la caja adelante; acostado, una al lado de la otra. */
export const smallSpot = (upright: boolean): Spot => (upright ? spot(0, -2.4) : spot(0, 3.3));

/** Cuánto se levanta para moverla. */
const RAISE = 1.3;

export class Prop implements Movable {
  readonly x: Spring;
  readonly y: Spring;
  readonly z: Spring;
  readonly yaw: Spring;
  /** Resalte cuando el puntero lo señala. */
  readonly glow = new Spring(0, 0.25);
  held = false;
  /** Dónde va cuando nadie la tiene. */
  #rest: Spot;

  constructor(at: Spot) {
    this.#rest = at;
    this.x = new Spring(at.x, 0.7, 1);
    this.y = new Spring(at.y, 0.5, 1);
    this.z = new Spring(at.z, 0.7, 1);
    this.yaw = new Spring(at.yaw, 0.7, 1);
  }

  place(at: Spot, response: number): void {
    this.#rest = at;
    if (this.held) return;
    this.x.target = at.x;
    this.y.target = at.y;
    this.z.target = at.z;
    this.yaw.target = nearestAngle(this.yaw.value, at.yaw);
    for (const s of this.springs) {
      if (response === 0) s.snap(s.target);
      else s.response = response;
    }
  }

  grab(): void {
    this.held = true;
    this.y.response = 0.26;
    this.y.target = this.#rest.y + RAISE;
  }

  drop([vx, vz]: P, spin: number): void {
    this.held = false;
    this.place(this.#rest, 0.42);
    this.y.response = 0.26;
    [this.x.velocity, this.z.velocity, this.yaw.velocity] = [vx, vz, spin];
  }

  get springs(): Spring[] {
    return [this.x, this.y, this.z, this.yaw];
  }

  get pos(): V3 {
    return [this.x.value, this.y.value, this.z.value];
  }

  get quat(): Quat {
    return euler(this.yaw.value, 0, 0);
  }
}

const RADIO_BOUNDS: [V3, V3] = [[-W / 2 - 0.2, 0, -D / 2 - 0.2], [W / 2 + 0.2, H + 0.5, D / 2 + 0.2]];
const LEAN = turnX(-PAGE.lean);
/** Acostado: el dorso mira para arriba y la parte alta de la carta apunta al fondo. */
const FLAT = turnX(-Math.PI / 2);
const PEEK = 0.32;
const TOP: V3 = [0, PAGE.height * Math.cos(PAGE.lean), -PAGE.height * Math.sin(PAGE.lean)];

export class Props {
  readonly all: Record<PropId, Prop> = { radio: new Prop(GONE.radio), libreta: new Prop(GONE.libreta), mazo: new Prop(GONE.mazo), cenicero: new Prop(GONE.cenicero) };
  /** Rueda del volumen, antena (0 plegada, 1 parada), luz del dial y carta de arriba corrida. */
  readonly volume = new Spring(0.6, 0.25);
  readonly antenna = new Spring(1, 0.8, 0.85);
  readonly power = new Spring(1, 0.5);
  readonly peek = new Spring(0, 0.3, 0.85);
  /** La tapa: 0 cerrada, 1 dada vuelta. Y cuánto se la levanta al señalarla. */
  readonly turn = new Spring(0, 1.3);
  readonly lift = new Spring(0, PEEK, 0.8);
  /** Tamaño de la libreta: crece desde donde se apoya. */
  readonly size = new Spring(1, 0.4);
  shown = false;

  /** Cada cosa a su lugar: `spots` sin una de ellas la manda afuera. */
  arrange(spots: Partial<Record<PropId, Spot>>, antenna: number, response: number, size = 1): void {
    for (const id of PROP_IDS) this.all[id].place(spots[id] ?? GONE[id], response);
    this.antenna.target = antenna;
    this.size.target = size;
    if (response === 0) for (const s of [this.antenna, this.size]) s.snap(s.target);
    else this.size.response = response;
  }

  attention(id: PropId | null, pressed = false): void {
    for (const each of PROP_IDS) this.all[each].glow.target = each === id ? (pressed ? 1.6 : 1) : 0;
    this.peek.target = id === "mazo" ? (pressed ? 1.35 : 1) : 0;
  }

  step(dt: number): boolean {
    const springs = [...PROP_IDS.flatMap((id) => [...this.all[id].springs, this.all[id].glow]), this.volume, this.antenna, this.power, this.peek, this.size, this.turn, this.lift];
    for (const s of springs) s.step(dt);
    return springs.some((s) => !s.settled(2e-3));
  }

  #near(id: PropId): boolean {
    return Math.abs(this.all[id].x.value) < 50;
  }

  /** ¿Hay algo cerca del cuadro, además del cenicero? */
  get visible(): boolean {
    return PROP_IDS.some((id) => id !== "cenicero" && this.#near(id));
  }

  get glass(): boolean {
    return this.#near("cenicero");
  }

  /** Qué toca el rayo que sale del ojo, y a qué distancia. */
  at(from: V3, dir: V3): { id: PropId; far: number } | null {
    let best: { id: PropId; far: number } | null = null;
    const { radio, libreta, mazo, cenicero } = this.all;
    const k = this.size.value;
    const { radius, height } = ASHTRAY;
    const tries: [PropId, number][] = [
      ["radio", hitBox(from, dir, radio.pos, radio.quat, ...RADIO_BOUNDS)],
      ["libreta", hitBox(from, dir, libreta.pos, mulQ(libreta.quat, LEAN), scale([-PAGE.width / 2, 0, -0.7], k), scale([PAGE.width / 2, PAGE.height + 0.4, 0.1], k))],
      ["mazo", hitBox(from, dir, mazo.pos, mazo.quat, [-CARD.width / 2 - 0.3, 0, -CARD.height / 2 - 0.3], [CARD.width / 2 + 0.3, CARD.pile, CARD.height / 2 + 0.3])],
      ["cenicero", hitBox(from, dir, cenicero.pos, [0, 0, 0, 1], [-radius, 0, -radius], [radius, height, radius])],
    ];
    for (const [id, far] of tries) if (far < (best?.far ?? Infinity)) best = { id, far };
    return best;
  }

  /** Un punto de la hoja, en centímetros desde su esquina de arriba a la izquierda. `out` es cuánto sobresale. */
  onPage(x: number, y: number, out = 0.01): V3 {
    const { pos, quat } = this.all.libreta;
    return add(add(pos, [0, 0.06, 0]), rotate(mulQ(quat, LEAN), scale([x - PAGE.width / 2, PAGE.height - y, out], this.size.value)));
  }

  get #cover(): CoverPose {
    return coverPose(this.turn.value, this.turn.velocity, this.lift.value);
  }

  /** Cuántos centímetros de hoja, desde arriba, tapa la tapa vista desde ahí. */
  hidden(eye: V3): number {
    if (this.turn.value > 0.6) return 0;
    const { pos, quat } = this.all.libreta;
    const [x, y, z, w] = mulQ(quat, LEAN);
    const from = scale(rotate([-x, -y, -z, w], sub(eye, add(pos, [0, 0.06, 0]))), 1 / this.size.value);
    return PAGE.height - covered(this.#cover, from);
  }

  /** Las puntas de la radio o de la hoja, para enmarcarlas en la pantalla. */
  corners(id: "radio" | "libreta"): V3[] {
    const { pos, quat } = this.all[id];
    if (id === "radio") return corners(pos, quat, ...RADIO_BOUNDS);
    return [[0, -0.4], [PAGE.width, -0.4], [0, PAGE.height], [PAGE.width, PAGE.height]].map(([x, y]) => this.onPage(x, y));
  }

  /** Dónde poner el nombre de cada cosa. */
  above(id: PropId): V3 {
    const { pos, quat } = this.all[id];
    return add(pos, rotate(quat, id === "radio" ? [0, H + 0.6, 0] : id === "mazo" ? [0, CARD.pile, -CARD.height / 2 - 0.4] : id === "cenicero" ? rotate([-quat[0], -quat[1], -quat[2], quat[3]], [0, ASHTRAY.height, -ASHTRAY.radius - 0.3]) : scale(TOP, this.size.value)));
  }

  /** El pie de la radio, del lado de quien mira: lo más abajo que se la ve. */
  get foot(): V3 {
    const { pos, quat } = this.all.radio;
    return corners(pos, quat, ...RADIO_BOUNDS).filter(([, y]) => y < 1).reduce((a, b) => (b[2] > a[2] ? b : a));
  }

  matrices(out: Float32Array): void {
    const { radio, libreta, mazo } = this.all;
    const put = (part: number, m: M4) => out.set(m, part * 16);
    const on = (prop: Prop, local: V3, turn?: Quat, size = 1): M4 => compose(add(prop.pos, rotate(prop.quat, scale(local, size))), turn ? mulQ(prop.quat, turn) : prop.quat, size);
    const size = this.size.value;
    put(PART.radio, on(radio, [0, 0, 0]));
    put(PART.wheel, on(radio, WHEEL, turnZ(2.4 - this.volume.value * 4.8)));
    // La aguja no se queda clavada: va de una punta a la otra del dial según el volumen de la rueda.
    put(PART.needle, on(radio, [lerp(DIAL.x0 + 0.35, DIAL.x1 - 0.35, 0.28 + 0.44 * this.volume.value), (DIAL.y0 + DIAL.y1) / 2 - 0.02, D / 2 + 0.085]));
    put(PART.antenna, on(radio, HINGE, turnZ(clamp(this.antenna.value, 0, 1.1) * 2.02)));
    const page = mulQ(libreta.quat, LEAN);
    const foot = add(libreta.pos, [0, 0.06, 0]);
    put(PART.page, compose(foot, page, size));
    const { hole, angle, curl } = this.#cover;
    const cover = compose(add(foot, rotate(page, scale(hole, size))), mulQ(page, turnX(-angle)), size);
    // La última fila no se usa: por ahí viaja la curva. La lee `curl.wgsl`.
    cover[3] = curl;
    put(PART.cover, cover);
    put(PART.pile, on(mazo, [0, 0, 0], FLAT));
    const k = this.peek.value;
    put(PART.card, on(mazo, [k * 0.55, CARD.pile + Math.abs(k) * 0.05, k * 0.3], mulQ(euler(-k * 0.07, 0, 0), FLAT)));
  }
}

const turnZ = (angle: number): Quat => [0, 0, Math.sin(angle / 2), Math.cos(angle / 2)];
