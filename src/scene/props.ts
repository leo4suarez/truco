// Lo que se toca en la escena además de los fósforos: la radio, la libreta donde se escriben los equipos,
// con su tapa, el mazo boca abajo y el cenicero. Acá están su forma, dónde se paran y cómo se los señala.
// La del cenicero, que es de vidrio, está en `ashtray.ts`.

import { ASHTRAY } from "./ashtray.ts";
import { COVER, COVER_ROWS, PAGE, RING, coverHalf, coverPose, covered, type CoverPose } from "./cover.ts";
import type { Spot } from "./layout.ts";
import { Deck, deckMesh } from "./deck.ts";
import { Spring, add, clamp, compose, corners, euler, hitBox, lerp, mulQ, rotate, scale, sub, turnX, type M4, type Quat, type V3 } from "./math.ts";
import { Mesher, rgb, type Rgb } from "./mesher.ts";
import type { Mesh } from "./meshes.ts";
import { KINDS, PART, type Kind } from "./parts.ts";
import { Prop } from "./prop.ts";
import { HINGE, NEEDLE, RADIO, WHEEL, radioMesh } from "./radio.ts";
import { UPRIGHT } from "./wall.ts";

export const PROP_IDS = ["radio", "libreta", "mazo", "cenicero"] as const;
export type PropId = (typeof PROP_IDS)[number];

export function propMesh(): Mesh {
  const m = new Mesher<Kind>(KINDS);
  radioMesh(m);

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

  deckMesh(m);
  return m.build();
}

/** La tapa, cortada en franjas para que se pueda curvar. Su origen son los agujeros y cuelga hacia abajo. */
function coverSheet(m: Mesher<Kind>): void {
  const white = [1, 1, 1] as const;
  const kraft = rgb("#8a6a45");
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
    strip((up) => (s > 0 ? [[coverHalf(up), bottom + up, front], [coverHalf(up), bottom + up, back]] : [[-coverHalf(up), bottom + up, back], [-coverHalf(up), bottom + up, front]]), out, "cover", white);
  }
  for (const [y, up] of [[bottom, 0], [COVER.hole, COVER.height]] as const) {
    const w = coverHalf(up);
    // El canto lleva la tinta del borde de la tapa.
    const rim = (at: number) => [0.1, COVER.hole - at + (up ? 0.06 : -0.06), COVER.width - 0.1, COVER.hole - at + (up ? 0.06 : -0.06)] as const;
    m.quad(up ? [[-w, y, front], [w, y, front], [w, y, back], [-w, y, back]] : [[-w, y, back], [w, y, back], [w, y, front], [-w, y, front]], "cover", white, rim(y));
  }
}

const spot = (x: number, z: number, yaw = 0, y = 0): Spot => ({ x, y, z, yaw });
/** Lo que se levanta la libreta al ponerla o sacarla: pasa por encima de la caja. */
const HOP = 3;

/** La recepción en pantalla grande: la libreta al medio, la radio a la izquierda. Con más ancho se separan. */
export function lobbySpots(aspect: number): Pick<Record<PropId, Spot>, "radio" | "libreta"> {
  const wide = clamp(aspect - 1.33, -0.2, 0.75);
  return { radio: spot(-9.3 - wide * 6, -4.6, 0.3), libreta: spot(0, 3.3) };
}

/** En el living el medio es de la chimenea: la radio a la izquierda y la libreta a la derecha. Con el teléfono parado, la libreta adelante. */
export function livingSpots(aspect: number): Pick<Record<PropId, Spot>, "radio" | "libreta"> {
  const wide = clamp(aspect - 1.33, -0.2, 0.75);
  return { radio: spot(-11.4 - wide * 6, -3.4, 0.42), libreta: aspect < UPRIGHT ? spot(0, 7) : spot(10.4 + wide * 7, -1.4, -0.24) };
}

/** En pantallas chicas: parado, la libreta atrás y la caja adelante; acostado, una al lado de la otra. */
export const smallSpot = (upright: boolean): Spot => (upright ? spot(0, -2.4) : spot(0, 3.3));

const { width: W, height: H, depth: D } = RADIO;
const RADIO_BOUNDS: [V3, V3] = [[-W / 2 - 0.2, 0, -D / 2 - 0.2], [W / 2 + 0.2, H + 0.5, D / 2 + 0.2]];
const LEAN = turnX(-PAGE.lean);
/** Acostado: el dorso mira para arriba y la parte alta de la carta apunta al fondo. */
const FLAT = turnX(-Math.PI / 2);
const PEEK = 0.32;
const LEAVING = 0.55;
const TOP: V3 = [0, PAGE.height * Math.cos(PAGE.lean), -PAGE.height * Math.sin(PAGE.lean)];

export class Props {
  readonly all = { radio: new Prop(spot(0, 0)), libreta: new Prop(spot(0, 0), HOP), mazo: new Deck(spot(0, 0)), cenicero: new Prop(spot(0, 0)) };
  /** Rueda del volumen, antena (0 plegada, 1 parada) y luz de la radio. */
  readonly volume = new Spring(0.6, 0.25);
  readonly antenna = new Spring(1, 0.8, 0.85);
  readonly power = new Spring(1, 0.5);
  /** La tapa: 0 cerrada, 1 dada vuelta. Y cuánto se la levanta al señalarla. */
  readonly turn = new Spring(0, 1.3);
  readonly lift = new Spring(0, PEEK, 0.8);
  /** Tamaño de la libreta: crece desde donde se apoya. */
  readonly size = new Spring(1, 0.4);
  shown = false;

  constructor() {
    for (const id of PROP_IDS) this.all[id].leave(spot(0, 0), 0);
  }

  /** Cada cosa a su lugar. La que falta en `spots` se va, y la que vuelve entra, por donde diga `wing`. */
  arrange(spots: Partial<Record<PropId, Spot>>, wing: (id: PropId, at: { x: number; z: number }) => { x: number; z: number }, antenna: number, response: number, size = 1): void {
    for (const id of PROP_IDS) {
      const [prop, at] = [this.all[id], spots[id]];
      // Lo que se va, se va antes de que la cámara abra el cuadro. Lo que entra, un poco más rápido que ella.
      if (at) prop.place(at, prop.parked ? response * 0.75 : response, wing(id, at));
      else prop.leave(wing(id, { x: prop.x.value, z: prop.z.value }), Math.min(response, LEAVING));
    }
    this.antenna.target = antenna;
    this.size.target = size;
    if (response === 0) for (const s of [this.antenna, this.size]) s.snap(s.target);
    else this.size.response = response;
  }

  attention(id: PropId | null, pressed = false): void {
    for (const each of PROP_IDS) this.all[each].glow.target = each === id ? (pressed ? 1.6 : 1) : 0;
    this.all.mazo.peek.target = id === "mazo" ? (pressed ? 1.35 : 1) : 0;
  }

  step(dt: number, waits = false): boolean {
    const springs = [this.volume, this.antenna, this.power, this.size, this.turn, this.lift];
    for (const s of springs) s.step(dt);
    const moving = PROP_IDS.map((id) => this.all[id].step(dt, waits)).some(Boolean);
    return this.all.mazo.tick(dt) || moving || springs.some((s) => !s.settled(2e-3));
  }

  /** ¿Hay algo en la escena, además del cenicero? */
  get visible(): boolean {
    return this.all.mazo.shown.floating || PROP_IDS.some((id) => id !== "cenicero" && !this.all[id].parked);
  }

  get glass(): boolean {
    return !this.all.cenicero.parked;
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
      // En el aire se lo está mirando, no es la salida.
      ["mazo", mazo.shown.floating ? Infinity : hitBox(from, dir, mazo.pos, mazo.quat, ...mazo.bounds)],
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
    return add(pos, rotate(quat, id === "radio" ? [0, H + 0.6, 0] : id === "mazo" ? [0, this.all.mazo.size.height, -this.all.mazo.size.length / 2 - 0.4] : id === "cenicero" ? rotate([-quat[0], -quat[1], -quat[2], quat[3]], [0, ASHTRAY.height, -ASHTRAY.radius - 0.3]) : scale(TOP, this.size.value)));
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
    // La aguja no se queda clavada: sube y baja por la ranura con la rueda.
    put(PART.needle, on(radio, [NEEDLE.x, lerp(...NEEDLE.y, 0.12 + 0.76 * this.volume.value), NEEDLE.z]));
    put(PART.antenna, on(radio, HINGE, turnZ(clamp(this.antenna.value, 0, 1.1) * 2.02)));
    const page = mulQ(libreta.quat, LEAN);
    const foot = add(libreta.pos, [0, 0.06, 0]);
    put(PART.page, compose(foot, page, size));
    const { hole, angle, curl } = this.#cover;
    const cover = compose(add(foot, rotate(page, scale(hole, size))), mulQ(page, turnX(-angle)), size);
    // La última fila no se usa: por ahí viaja la curva. La lee `curl.wgsl`.
    cover[3] = curl;
    put(PART.cover, cover);
    const { pile, card, turn, pack } = mazo.pieces;
    put(PART.pile, on(mazo, pile, FLAT, mazo.grown));
    put(PART.card, on(mazo, card, mulQ(euler(turn, 0, 0), FLAT), mazo.grown));
    put(PART.pack, on(mazo, pack, FLAT, mazo.cased ? mazo.grown : 0));
  }
}

const turnZ = (angle: number): Quat => [0, 0, Math.sin(angle / 2), Math.cos(angle / 2)];
