// Los fósforos sobre la mesa, o los porotos. El tablero siempre se deduce del puntaje: `sync` compara lo que hay
// con lo que debería haber y mueve, quema o devuelve lo que haga falta. Cada uno tiene su propio movimiento, así
// se puede anotar o deshacer sin esperar a que termine el anterior. Los porotos no se queman: vuelven a la cazuela.

import { HALF, matchStatus, slotOf, type Side, type Target } from "../app/rules.ts";
import { ASHTRAY, ASHTRAY_ROOM, lying } from "./ashtray.ts";
import { BEAN, HEAP, settled } from "./beans.ts";
import { Boxes, Bowl, SOURCES } from "./boxes.ts";
import { LOBBY, lobbyMatches, scattered, MATCH_LENGTH as L, MATCH_RADIUS as R, createLayout, type Layout, type Slot } from "./layout.ts";
import { TAU, add, clamp, easeOut, euler, lerp, nearestAngle, rotate, scale, seeded, type Quat, type V3 } from "./math.ts";

const GRAVITY = 560;
const HOLD = 2.3;
/** Lugares en la memoria de la placa: primero los fósforos de un equipo, después los del otro y al final los porotos. */
export const TEAM_MATCHES = 128;
export const MAX_MATCHES = TEAM_MATCHES * 3;
export const MATCH_FLOATS = 12;

type Mode = "leaving" | "flying" | "falling" | "rest" | "held" | "returning" | "entering" | "tossed" | "dropping" | "discarded" | "sinking";

export interface Body {
  side: Side | null;
  /** De quién es, aunque todavía no esté anotado: decide palito, punta y fuego. */
  team: Side;
  bean: boolean;
  index: number;
  seed: number;
  mode: Mode;
  clock: number;
  /** Está adentro del cenicero: primero sube, para no atravesar el vidrio. */
  climb: boolean;
  /** Ya adentro: a qué altura del cenicero está. */
  nest: number;
  from: V3;
  axis: V3;
  box: number;
  pos: V3;
  vel: V3;
  yaw: number;
  yawV: number;
  pitch: number;
  pitchV: number;
  roll: number;
  rollV: number;
  rollTo: number;
  target: Slot;
  /** Altura y velocidad de cada punta mientras cae: primero toca una y después la otra. */
  ends: [number, number];
  endsV: [number, number];
  burn: number;
  burnTo: number;
  burnRate: number;
  burnDelay: number;
  heat: number;
  ash: number;
  ashTo: number;
  glow: number;
  glowTo: number;
}

export interface BoardEvents {
  /** Una punta tocó la mesa. `force` va de 0 a 1. */
  impact(force: number, x: number): void;
  take(x: number): void;
  back(x: number): void;
  /** Un fósforo cayó en el cenicero. */
  clink(force: number, x: number): void;
  ignite(side: Side, final: boolean): void;
  /** Terminaron de quemarse las malas. */
  burned(side: Side): void;
}

/** Dónde está el cenicero. Lo que tiene adentro va con él. */
export interface Tray {
  readonly pos: V3;
  readonly yaw: { readonly value: number };
}

export interface SyncOptions {
  /** La mesa se arma con ese puntaje: nada se quema ni se deshace. */
  arrive?: boolean;
  adopt?: { body: Body; side: Side };
  /** Los que sobran van al cenicero, en vez de volver a la caja. */
  toss?: boolean;
  /** El que falta sale del cenicero, si hay alguno de ese equipo. */
  recover?: boolean;
}

/** De punta a punta, y a qué altura queda el medio cuando está apoyado. */
const span = (b: Body) => (b.bean ? BEAN.length : L);
const low = (b: Body) => (b.bean ? BEAN.height / 2 : R);

const damp = (value: number, velocity: number, target: number, response: number, damping: number, h: number): [number, number] => {
  const w = TAU / response;
  const v = velocity + (w * w * (target - value) - 2 * damping * w * velocity) * h;
  return [value + v * h, v];
};

export class Board {
  readonly boxes = new Boxes();
  layout: Layout = createLayout(15, "lados");
  bodies: Body[] = [];
  held: Body | null = null;
  /** Punto del aire donde está la mano. */
  hand: V3 = [0, HOLD, 0];
  #handV: V3 = [0, 0, 0];
  #grab = 0;
  #placed: [Map<number, Body>, Map<number, Body>] = [new Map(), new Map()];
  #scores: [number, number] = [0, 0];
  #target: Target = 30;
  #fire: ({ final: boolean; since: number } | null)[] = [null, null];
  /** Llegó a 15 y las malas todavía están cayendo o ardiendo. */
  #closing: [boolean, boolean] = [false, false];
  #lobby = true;
  /** Lo que hay en el cenicero, o va en camino, desde el fondo. */
  #ashes: Body[] = [];
  tray: Tray = { pos: [0, 0, 0], yaw: { value: 0 } };
  reducedMotion = false;
  playing = false;

  private events: BoardEvents;

  constructor(events: BoardEvents) {
    this.events = events;
    this.lobby(true);
  }

  // ---------------------------------------------------------------- escena

  lobby(instant: boolean): void {
    this.#lobby = true;
    this.playing = false;
    this.held = null;
    this.#fire = [null, null];
    if (instant) this.bodies = [];
    for (const map of this.#placed) {
      for (const body of map.values()) this.#sendBack(body);
      map.clear();
    }
    this.#empty();
    this.boxes.lobby(instant);
    this.#spill(instant);
  }

  /** Los que quedan sueltos en la recepción. */
  #spill(instant: boolean): void {
    this.#loose().forEach((slot, i) => {
      const body = this.#create(null, i, 200 + i, slot);
      body.team = slot.x < 0 ? 0 : 1;
      if (instant) this.#lay(body);
      else {
        this.#fromBox(body, this.#beans ? 3 : 0);
        // Los de la izquierda caen cuando la caja les pasa por al lado; los demás, cuando ya se apoyó.
        body.clock = -(slot.x < 0 ? 0.1 : 0.55) - i * 0.05;
      }
      this.bodies.push(body);
    });
  }

  #aspect: number | null = null;

  #loose(): Slot[] {
    const spots = this.#aspect === null ? LOBBY.matches : lobbyMatches(this.#aspect);
    return this.#beans ? scattered(spots) : spots;
  }

  #beans = false;

  /** Con porotos o con fósforos. En la recepción se cambia la caja por la cazuela; en la partida lo trae la disposición de la mesa. */
  counter(beans: boolean, instant = false): void {
    if (beans === this.#beans) return;
    if (this.#lobby) {
      for (const body of this.bodies) if (body.mode !== "returning" && body.mode !== "entering") this.#sendBack(body);
      if (instant) this.bodies = [];
    }
    this.#beans = beans;
    this.boxes.counter(beans, instant);
    if (this.#lobby) this.#spill(instant);
  }

  /** La recepción con la libreta en el medio: la caja y los fósforos sueltos se corren. `null`, como en el teléfono. */
  aside(aspect: number | null, instant = false): void {
    if (aspect === this.#aspect) return;
    this.#aspect = aspect;
    this.boxes.aside(aspect, instant);
    if (!this.#lobby) return;
    const spots = this.#loose();
    for (const body of this.bodies) {
      if (body.side !== null || body.mode === "returning" || body.mode === "entering" || !spots[body.index]) continue;
      body.target = spots[body.index];
      if (instant) this.#lay(body);
      else if (body.mode === "rest") this.#hop(body);
    }
  }

  /** ¿Hay un fósforo suelto en ese punto de la mesa? */
  looseAt(x: number, z: number): boolean {
    return this.#lobby && this.bodies.some((b) => {
      const [dx, dz] = [x - b.pos[0], z - b.pos[2]];
      const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
      return b.mode === "rest" && Math.abs(dx * c - dz * s) < span(b) / 2 + 0.4 && Math.abs(dx * s + dz * c) < (b.bean ? 1.1 : 0.7);
    });
  }

  /** De la recepción a la mesa de juego: los fósforos sueltos vuelven y las cajas van a su lugar. */
  start(layout: Layout, scores: [number, number], target: Target, instant = false): void {
    this.#lobby = false;
    this.playing = true;
    this.layout = layout;
    this.#target = target;
    this.#scores = [0, 0];
    this.#fire = [null, null];
    this.#empty();
    if (instant) this.bodies = [];
    for (const body of this.bodies) if (body.side === null) this.#sendBack(body);
    this.#beans = layout.source === "cazuela";
    for (const map of this.#placed) {
      for (const body of map.values()) this.#sendBack(body);
      map.clear();
    }
    this.boxes.game(layout, instant);
    this.sync(scores, target, { arrive: true });
  }

  relayout(layout: Layout): void {
    const beans = layout.source === "cazuela";
    if (!this.#lobby && beans !== this.#beans) {
      // De fósforos a porotos, o al revés: cada uno vuelve de donde salió y el tanteo se arma de nuevo con lo otro.
      this.#empty();
      this.#fire = [null, null];
      this.#closing = [false, false];
      for (const map of this.#placed) {
        for (const body of map.values()) this.#sendBack(body);
        map.clear();
      }
      this.#beans = beans;
    }
    this.layout = layout;
    if (this.#lobby) return;
    this.boxes.game(layout, false);
    for (const side of [0, 1] as const)
      for (const body of this.#placed[side].values()) {
        const { x, z } = body.target;
        body.target = this.#slot(side, body.index);
        // Si sólo cambiaron las cajas, los que ya están anotados no se mueven.
        if (body.mode === "rest" && (x !== body.target.x || z !== body.target.z)) this.#hop(body);
      }
    // De a 15 las malas ya cerradas no se muestran; de a 30 están todas.
    this.sync(this.#scores, this.#target, { arrive: true });
  }

  /** Lleva la mesa al puntaje dado. */
  sync(scores: [number, number], target: Target, options: SyncOptions = {}): void {
    const before = this.#scores;
    this.#scores = [...scores];
    this.#target = target;
    // Al deshacer o rehacer un cambio de lado, el fósforo cruza la mesa: no pasa por la caja ni por el cenicero.
    const crossing = (options.toss || options.recover) && (scores[0] - before[0]) * (scores[1] - before[1]) < 0;
    let spare: Body | undefined;
    for (const side of [0, 1] as const) {
      const placed = this.#placed[side];
      const last = before[side] - 1;
      const burnt = !placed.has(last) && matchStatus(last, before[side], target, this.layout.view) === "gone";
      for (const [index, body] of placed) {
        if (index < scores[side]) continue;
        placed.delete(index);
        if (options.adopt?.body === body) continue;
        if (crossing && !spare && body.burn === 0) spare = body;
        else if (options.toss) this.#toss(body);
        else this.#sendBack(body);
      }
      // El que cerró las malas ya era ceniza: se rehace en su lugar y recién ahí va al cenicero.
      if (options.toss && !crossing && burnt && last === scores[side]) {
        const body = this.#create(side, last, side * 100 + last, this.#slot(side, last));
        if (this.#beans) {
          this.#fromBox(body, 3);
          body.climb = true;
        } else {
          this.#lay(body);
          this.#rekindle(body);
        }
        this.bodies.push(body);
        this.#toss(body);
      }
    }
    for (const side of [0, 1] as const) {
      const placed = this.#placed[side];
      const score = scores[side];
      const won = score >= target;
      const crowded = this.layout.view === HALF;
      if (score !== before[side] || !crowded) this.#closing[side] = crowded && !options.arrive && target === 2 * HALF && score === HALF && before[side] < HALF;

      let order = 0;
      for (let i = 0; i < score; i++) {
        const status = matchStatus(i, score, target, this.layout.view);
        let body = placed.get(i);
        // Al pasar al tablero de a 15 con las malas ya cerradas, vuelven a la caja: el fuego es sólo para el punto que las cierra.
        if (body && status === "gone" && options.arrive) {
          placed.delete(i);
          this.#sendBack(body);
          continue;
        }
        if (!body) {
          // El que cierra las malas también se anota: cae en su lugar y recién ahí se quema con los demás.
          const scored = !options.arrive && i >= before[side];
          if (status === "gone" && !scored) continue;
          const adopted = options.adopt?.side === side && i === score - 1 ? options.adopt.body : undefined;
          const known: Body | undefined = scored ? spare ?? (options.recover ? this.#recover(side) : undefined) : undefined;
          spare = undefined;
          body = adopted ?? known ?? this.#create(side, i, side * 100 + i, this.#slot(side, i));
          body.side = side;
          body.team = side;
          body.index = i;
          body.target = this.#slot(side, i);
          placed.set(i, body);
          if (adopted) this.#release(body);
          else if (known) {
            body.mode = "flying";
            body.clock = 0;
            this.#aimRoll(body);
          } else {
            this.bodies.push(body);
            const rewound = !options.arrive && before[side] > score;
            if (rewound && this.#beans) {
              this.#fromBox(body, 3);
              body.clock = -(order++) * 0.028;
            } else if (rewound) {
              // Vuelve de las cenizas: el fuego corre para atrás.
              this.#lay(body);
              this.#rekindle(body);
            } else if (this.boxes.all[this.#boxFor(side)]) {
              this.#fromBox(body, this.#boxFor(side));
              if (options.arrive) body.clock = -0.7 - (order++) * 0.028 - side * 0.05;
            }
          }
        }
        if (status === "live") {
          body.burnTo = 0;
          body.ashTo = 0;
          body.burnDelay = 0;
        }
      }

      // Lo que se apagó entre dos puntajes todavía está en la mesa: hay que encenderlo.
      const pending = [...placed.values()].some((b) => matchStatus(b.index, score, target, this.layout.view) !== "live" && b.burnTo === 0);
      if (pending) this.#fire[side] ??= { final: won, since: 0 };
      else this.#fire[side] = null;
      if (this.#fire[side]) this.#fire[side].final = won;

      // Si sigue anotando mientras se queman las malas, el fuego se apura.
      if (score > before[side] && !won)
        for (const body of placed.values()) if (body.burnTo === 1 && body.burn < 1) body.burnRate = 2.6;
    }
    this.#restock();
  }

  /** Mientras se queman las malas todavía se lee "15 malas". */
  closing(side: Side): boolean {
    return this.#closing[side];
  }

  get active(): number[] {
    return [...SOURCES[this.layout.source]];
  }

  next(side: Side): Slot {
    const index = Math.min(this.#scores[side], this.#target - 1);
    return this.#slot(side, index);
  }

  // ---------------------------------------------------------------- mano

  /** Saca un fósforo de la caja con la mano. */
  grabFromBox(box: number): void {
    const body = this.#create(null, 0, 300 + Math.floor(Math.random() * 90), { x: 0, z: 0, yaw: 0 });
    body.team = this.boxes.all[box].teamOf(this.boxes.all[box].count - 1);
    this.#fromBox(body, box);
    body.mode = "held";
    this.bodies.push(body);
    this.#hold(body, body.bean ? 0 : 0.27 * L);
    this.boxes.all[box].count -= 1;
    this.events.take(body.pos[0]);
  }

  /** El último fósforo de un lado se puede agarrar para sacarlo o pasarlo. */
  topBody(side: Side): Body | undefined {
    const body = this.#placed[side].get(this.#scores[side] - 1);
    return body && body.burnTo === 0 && body.burn === 0 ? body : undefined;
  }

  bodyAt(x: number, z: number): Body | undefined {
    for (const side of [0, 1] as const) {
      const body = this.topBody(side);
      if (!body || body.mode !== "rest") continue;
      const dx = x - body.pos[0];
      const dz = z - body.pos[2];
      if (body.bean) {
        if (Math.hypot(dx, dz) < 1.25) return body;
        continue;
      }
      const c = Math.cos(body.yaw);
      const s = Math.sin(body.yaw);
      const u = dx * c - dz * s;
      const v = dx * s + dz * c;
      if (Math.abs(u) < L / 2 + 0.25 && Math.abs(v) < 0.55) return body;
    }
    return undefined;
  }

  grabBody(body: Body, x: number, z: number): void {
    const u = (x - body.pos[0]) * Math.cos(body.yaw) - (z - body.pos[2]) * Math.sin(body.yaw);
    body.mode = "held";
    body.glowTo = 0;
    this.#hold(body, clamp(u, -span(body) * 0.45, span(body) * 0.45));
    this.events.take(body.pos[0]);
  }

  #hold(body: Body, grab: number): void {
    this.held = body;
    this.#grab = grab;
    body.clock = 0;
    body.from = [...body.pos];
    body.rollTo = body.roll;
  }

  moveHand(to: V3, velocity: V3): void {
    this.hand = to;
    this.#handV = velocity;
  }

  /** Cae en el lugar de su equipo: sigue con la velocidad de la mano. */
  drop(): Body | null {
    const body = this.held;
    this.held = null;
    return body;
  }

  /** ¿Ese punto de la mesa está sobre el cenicero? */
  over(x: number, z: number): boolean {
    const [tx, , tz] = this.tray.pos;
    return !this.#lobby && Math.hypot(x - tx, z - tz) < ASHTRAY.radius + 0.6;
  }

  returnHeld(body: Body): void {
    if (body.side !== null && this.#placed[body.side].get(body.index) === body) this.#release(body);
    else {
      this.#sendBack(body);
      this.#restock();
    }
  }

  #release(body: Body): void {
    body.mode = "flying";
    body.clock = 0;
    const speed = Math.hypot(this.#handV[0], this.#handV[2]);
    const k = speed > 60 ? 60 / speed : 1;
    body.vel = [this.#handV[0] * k, 0, this.#handV[2] * k];
    this.#aimRoll(body);
  }

  // ---------------------------------------------------------------- cuerpos

  #slot(side: Side, index: number): Slot {
    return this.layout.slots[side][slotOf(index, this.#target, this.layout.view)];
  }

  #boxFor(side: Side): number {
    return SOURCES[this.layout.source][side] ?? SOURCES[this.layout.source][0];
  }

  #create(side: Side | null, index: number, seed: number, target: Slot): Body {
    const bean = this.#beans;
    return {
      side, index, target, bean,
      team: side ?? 0,
      seed: seeded(seed + 1)(),
      mode: "rest",
      clock: 0,
      climb: false,
      nest: 0,
      from: [0, 0, 0],
      axis: [1, 0, 0],
      box: 0,
      pos: [target.x, bean ? BEAN.height / 2 : R, target.z],
      vel: [0, 0, 0],
      yaw: target.yaw, yawV: 0,
      pitch: 0, pitchV: 0,
      roll: 0, rollV: 0, rollTo: 0,
      ends: [0, 0], endsV: [0, 0],
      burn: 0, burnTo: 0, burnRate: 0.42, burnDelay: 0, heat: 0,
      ash: 0, ashTo: 0, glow: 0, glowTo: 0,
    };
  }

  #lay(body: Body): void {
    body.mode = "rest";
    body.pos = [body.target.x, low(body), body.target.z];
    body.yaw = body.target.yaw;
    body.vel = [0, 0, 0];
    body.pitch = body.roll = 0;
  }

  #fromBox(body: Body, box: number): void {
    const b = this.boxes.all[box];
    const random = seeded(body.seed * 9999 + this.bodies.length);
    const mouth = b.mouth(random() * 2 - 1);
    body.mode = "leaving";
    body.clock = 0;
    body.box = box;
    body.from = mouth.pos;
    body.pos = [...mouth.pos];
    body.axis = b.axis;
    body.yaw = mouth.yaw;
    body.pitch = 0;
    body.roll = 0;
    this.#aimRoll(body);
  }

  #aimRoll(body: Body): void {
    // Da un cuarto o media vuelta sobre sí mismo y siempre termina apoyado en una cara.
    // El poroto sólo se queda quieto de panza o de lomo.
    const quarter = body.bean ? Math.PI : Math.PI / 2;
    if (body.bean) {
      body.rollTo = (Math.round(body.roll / quarter) + (body.seed > 0.5 ? 1 : -1)) * quarter;
      return;
    }
    body.rollTo = Math.round(body.roll / quarter) * quarter + quarter * (body.seed > 0.5 ? 1 : -1) * (body.seed > 0.75 || body.seed < 0.25 ? 2 : 1);
  }

  /** Un saltito para ir de un lugar a otro cuando cambia la disposición. */
  #hop(body: Body): void {
    body.mode = "flying";
    body.clock = -((body.index * 0.018) % 0.3);
    body.vel = [0, 0, 0];
  }

  #sendBack(body: Body): void {
    if (!body.bean && (body.burn > 0.02 || body.ash > 0)) {
      // Lo quemado no vuelve a la caja: se deshace.
      body.burnTo = 1;
      body.ashTo = 1;
      body.burnRate = 5;
      if (body.mode !== "rest") body.mode = "falling";
      body.side = null;
      return;
    }
    if (body.mode === "leaving" && body.clock < 0) {
      this.bodies = this.bodies.filter((b) => b !== body);
      return;
    }
    // Los porotos son gordos y todos van al mismo hueco: los que están apoyados salen en fila, cada vez más seguidos.
    const line = body.bean && body.mode === "rest" ? this.bodies.filter((b) => b.bean && b.mode === "returning").length : 0;
    body.mode = "returning";
    body.clock = -0.11 * Math.sqrt(line);
    // El que nunca llegó a anotarse vuelve a la caja de la que salió.
    if (body.side !== null) body.box = this.#boxFor(body.side);
    else if (!this.#lobby && !this.active.includes(body.box)) body.box = this.active[0];
    body.side = null;
    body.glowTo = 0;
    body.rollTo = Math.round(body.roll / (Math.PI / 2)) * (Math.PI / 2);
  }

  /** Vuelve de las cenizas: el fuego corre para atrás. */
  #rekindle(body: Body): void {
    body.burn = 1;
    body.ash = 1;
    body.heat = 0.8;
  }

  /** Al cenicero. Si se había quemado se rehace, como los demás. */
  #toss(body: Body): void {
    body.mode = "tossed";
    body.clock = 0;
    body.vel = [0, 0, 0];
    if (body.side !== null) body.box = this.#boxFor(body.side);
    if (body.ash > 0) body.clock = -0.5;
    body.burnTo = body.ashTo = 0;
    body.side = null;
    body.glowTo = 0;
    this.#aimRoll(body);
    this.#ashes.push(body);
    if (this.#ashes.length > ASHTRAY_ROOM) this.#ashes.shift()!.mode = "sinking";
  }

  /** El último que cayó de ese equipo, para devolverlo a la mesa. */
  #recover(side: Side): Body | undefined {
    const at = this.#ashes.findLastIndex((b) => b.team === side);
    if (at < 0) return undefined;
    const [body] = this.#ashes.splice(at, 1);
    body.climb = body.mode === "discarded" || body.mode === "dropping";
    if (body.mode === "tossed" && body.clock < 0) this.#lay(body);
    return body;
  }

  /** Se vacía: cada fósforo vuelve a su caja. */
  #empty(): void {
    for (const body of this.#ashes) {
      body.climb = body.mode === "discarded";
      this.#sendBack(body);
    }
    this.#ashes = [];
  }

  #restock(): void {
    const live = (side: Side) => [...this.#placed[side].values()].filter((b) => b.burn === 0).length;
    const [a, b] = [live(0), live(1)];
    const [left, right, big, bowl] = this.boxes.all;
    left.count = Math.max(8, left.capacity - a);
    right.count = Math.max(8, right.capacity - b);
    big.count = Math.max(20, big.capacity - a - b);
    bowl.count = Math.max(HEAP.least, HEAP.full - Math.round((a + b) * 0.6));
  }

  hover(body: Body | undefined): void {
    for (const b of this.bodies) b.glowTo = b === body ? 1 : 0;
  }

  // ---------------------------------------------------------------- tiempo

  step(dt: number): boolean {
    let moving = this.boxes.step(dt);
    const n = Math.max(1, Math.ceil(dt / 0.0042));
    for (let i = 0; i < n; i++) for (const body of this.bodies) this.#move(body, dt / n);
    this.#ignite(dt);
    this.bodies = this.bodies.filter((body) => this.#fireStep(body, dt));
    for (const side of [0, 1] as const)
      if (this.#closing[side] && !this.#fire[side] && [...this.#placed[side].values()].every((b) => b.burn >= 1) && !this.bodies.some((b) => b.bean && b.mode === "returning" && b.clock < 0)) {
        this.#closing[side] = false;
        this.events.burned(side);
      }
    for (const body of this.bodies)
      if ((body.mode !== "rest" && !this.#lies(body)) || body.burn !== body.burnTo || body.ash !== body.ashTo || body.heat > 0.004 || Math.abs(body.glow - body.glowTo) > 0.01) moving = true;
    return moving || this.#fire.some(Boolean);
  }

  /** Quieto en el cenicero, en su altura. */
  #lies(b: Body): boolean {
    return b.mode === "discarded" && Math.abs(b.vel[1]) < 0.02 && Math.abs(b.pitchV) < 0.02;
  }

  /** Cómo queda en el cenicero, en la mesa. */
  #bed(b: Body): { x: number; y: number; z: number; yaw: number; pitch: number } {
    const { pos, yaw } = this.tray;
    const { x, y, z, yaw: own, pitch } = (b.bean ? settled : lying)(Math.max(0, this.#ashes.indexOf(b)), b.seed);
    const [c, s] = [Math.cos(yaw.value), Math.sin(yaw.value)];
    return { x: pos[0] + x * c + z * s, y: pos[1] + y, z: pos[2] - x * s + z * c, yaw: own + yaw.value, pitch };
  }

  #move(b: Body, h: number): void {
    if (b.clock === Infinity) return;
    b.glow += (b.glowTo - b.glow) * Math.min(1, h * 16);
    if (b.mode === "rest") {
      b.pos[1] = low(b) + b.glow * 0.16;
      return;
    }
    b.clock += h;

    if (b.mode === "leaving") {
      if (b.clock < 0) {
        // Espera su turno adentro de la caja, aunque la caja se esté moviendo.
        const box = this.boxes.all[b.box];
        const mouth = box.mouth(b.seed * 2 - 1);
        b.from = mouth.pos;
        b.pos = [...mouth.pos];
        b.axis = box.axis;
        b.yaw = mouth.yaw;
        return;
      }
      const time = 0.1;
      const k = clamp(b.clock / time);
      const travel = this.#stride(b);
      b.pos = add(add(b.from, scale(b.axis, k * travel)), [0, k * k * 0.75, 0]);
      b.pitch = 0.16 * k;
      if (k >= 1) {
        b.mode = "flying";
        b.vel = add(scale(b.axis, travel / time), [0, 9, 0]);
        if (b.side !== null) this.events.take(b.pos[0]);
      }
      return;
    }

    if (b.climb) {
      // Todavía entre las paredes de vidrio: primero para arriba.
      [b.pos[1], b.vel[1]] = damp(b.pos[1], b.vel[1], this.tray.pos[1] + ASHTRAY.height + 1.6, 0.16, 1, h);
      [b.pitch, b.pitchV] = damp(b.pitch, b.pitchV, 0, 0.2, 1, h);
      if (b.pos[1] > this.tray.pos[1] + ASHTRAY.height + 0.5) b.climb = false;
      return;
    }

    if (b.mode === "tossed") {
      if (b.clock < 0) return;
      const bed = this.#bed(b);
      const quick = this.reducedMotion ? 0.2 : 0.4;
      [b.pos[0], b.vel[0]] = damp(b.pos[0], b.vel[0], bed.x, quick, 1, h);
      [b.pos[2], b.vel[2]] = damp(b.pos[2], b.vel[2], bed.z, quick, 1, h);
      [b.yaw, b.yawV] = damp(b.yaw, b.yawV, nearestAngle(b.yaw, bed.yaw), 0.36, 0.9, h);
      [b.roll, b.rollV] = damp(b.roll, b.rollV, b.rollTo, 0.4, 1, h);
      const distance = Math.hypot(bed.x - b.pos[0], bed.z - b.pos[2]);
      // Arranca corriéndose por la mesa y se levanta para pasar el borde.
      const height = this.tray.pos[1] + ASHTRAY.height + 0.85 + clamp(distance * 0.06, 0, this.reducedMotion ? 0.2 : 0.9);
      [b.pos[1], b.vel[1]] = damp(b.pos[1], b.vel[1], height, 0.24, 1, h);
      [b.pitch, b.pitchV] = damp(b.pitch, b.pitchV, clamp(distance * 0.05, 0, 0.3) * (b.seed > 0.5 ? 1 : -1), 0.24, 0.8, h);
      if (distance < 0.35 && b.pos[1] > this.tray.pos[1] + ASHTRAY.height + 0.2) {
        b.mode = "dropping";
        b.vel[1] = Math.min(b.vel[1], 0);
      }
      return;
    }

    if (b.mode === "dropping") {
      const bed = this.#bed(b);
      [b.pos[0], b.vel[0]] = damp(b.pos[0], b.vel[0], bed.x, 0.16, 1, h);
      [b.pos[2], b.vel[2]] = damp(b.pos[2], b.vel[2], bed.z, 0.16, 1, h);
      [b.yaw, b.yawV] = damp(b.yaw, b.yawV, nearestAngle(b.yaw, bed.yaw), 0.2, 0.7, h);
      [b.pitch, b.pitchV] = damp(b.pitch, b.pitchV, bed.pitch, 0.15, 0.45, h);
      [b.roll, b.rollV] = damp(b.roll, b.rollV, b.rollTo, 0.2, 0.7, h);
      b.vel[1] -= GRAVITY * h;
      b.pos[1] += b.vel[1] * h;
      if (b.pos[1] > bed.y) return;
      const speed = -b.vel[1];
      b.pos[1] = bed.y;
      if (speed > 6) this.events.clink(clamp(speed / 46), b.pos[0]);
      b.vel[1] = speed > 12 ? speed * 0.24 : 0;
      if (b.vel[1]) return;
      b.mode = "discarded";
      b.nest = bed.y - this.tray.pos[1];
      return;
    }

    if (b.mode === "discarded" || b.mode === "sinking") {
      // Adentro del cenicero va con él, y baja un lugar cuando se hunde el de más abajo.
      const bed = this.#bed(b);
      const gone = b.mode === "sinking";
      const floor = bed.y - this.tray.pos[1];
      [b.nest, b.vel[1]] = damp(b.nest, b.vel[1], gone ? floor - 0.8 : floor, 0.3, 1, h);
      b.pos = [bed.x, this.tray.pos[1] + b.nest, bed.z];
      b.yaw = bed.yaw;
      [b.pitch, b.pitchV] = damp(b.pitch, b.pitchV, gone ? 0 : bed.pitch, 0.18, 0.5, h);
      if (gone && b.nest < floor - 0.7) b.clock = Infinity;
      return;
    }

    if (b.mode === "held") {
      const target = this.playing ? this.next(this.hand[0] < 0 ? 0 : 1) : { yaw: b.yaw };
      [b.yaw, b.yawV] = damp(b.yaw, b.yawV, nearestAngle(b.yaw, target.yaw), 0.42, 0.8, h);
      const dir = rotate(euler(b.yaw, 0, 0), [1, 0, 0]);
      const along = this.#handV[0] * dir[0] + this.#handV[2] * dir[2];
      const across = this.#handV[0] * -dir[2] + this.#handV[2] * dir[0];
      const hang = this.#grab / (span(b) / 2);
      [b.pitch, b.pitchV] = damp(b.pitch, b.pitchV, clamp(0.26 * hang - along * 0.011, -0.7, 0.7), 0.3, 0.55, h);
      [b.roll, b.rollV] = damp(b.roll, b.rollV, b.rollTo + clamp(across * 0.02, -0.8, 0.8), 0.3, 0.6, h);
      const tip = rotate(euler(b.yaw, b.pitch, 0), [this.#grab, 0, 0]);
      const want: V3 = [this.hand[0] - tip[0], this.hand[1] - tip[1], this.hand[2] - tip[2]];
      // La mano manda. Sólo el primer instante se mezcla con el lugar de donde salió.
      const k = easeOut(b.clock / 0.15);
      b.pos = [lerp(b.from[0], want[0], k), lerp(b.from[1], want[1], k) + Math.sin(k * Math.PI) * 0.35, lerp(b.from[2], want[2], k)];
      return;
    }

    if (b.mode === "flying") {
      if (b.clock < 0) return;
      const quick = this.reducedMotion ? 0.2 : 0.32;
      [b.pos[0], b.vel[0]] = damp(b.pos[0], b.vel[0], b.target.x, quick, 1, h);
      [b.pos[2], b.vel[2]] = damp(b.pos[2], b.vel[2], b.target.z, quick, 1, h);
      [b.yaw, b.yawV] = damp(b.yaw, b.yawV, nearestAngle(b.yaw, b.target.yaw), 0.3, 0.9, h);
      [b.roll, b.rollV] = damp(b.roll, b.rollV, b.rollTo, 0.34, 1, h);
      const distance = Math.hypot(b.target.x - b.pos[0], b.target.z - b.pos[2]);
      const height = low(b) + clamp(0.35 + distance * 0.3, 0.6, this.reducedMotion ? 0.9 : 2.7);
      [b.pos[1], b.vel[1]] = damp(b.pos[1], b.vel[1], height, 0.2, 1, h);
      const lean = clamp(distance * 0.05, 0, 0.3) * (b.seed > 0.5 ? 1 : -1);
      [b.pitch, b.pitchV] = damp(b.pitch, b.pitchV, lean + (b.seed - 0.5) * 0.22, 0.22, 0.8, h);
      if (distance < 0.6) this.#fall(b);
      return;
    }

    if (b.mode === "falling") {
      if (b.clock < 0) return;
      [b.pos[0], b.vel[0]] = damp(b.pos[0], b.vel[0], b.target.x, 0.26, 1, h);
      [b.pos[2], b.vel[2]] = damp(b.pos[2], b.vel[2], b.target.z, 0.26, 1, h);
      [b.yaw, b.yawV] = damp(b.yaw, b.yawV, nearestAngle(b.yaw, b.target.yaw), 0.26, 1, h);
      [b.roll, b.rollV] = damp(b.roll, b.rollV, b.rollTo, 0.22, 1, h);
      for (const i of [0, 1] as const) {
        b.endsV[i] -= GRAVITY * h;
        b.ends[i] += b.endsV[i] * h;
        if (b.ends[i] < 0) {
          const v = -b.endsV[i];
          b.ends[i] = 0;
          // El poroto pesa más y es macizo: pica una vez y se acuesta.
          const bounce = v > 9 ? (b.bean ? 0.36 : 0.3) : 0;
          b.endsV[i] = v * bounce;
          // Una varilla que pega de una punta baja la otra con más fuerza.
          b.endsV[1 - i] -= v * (1 + bounce) * 0.42;
          if (v > 9) this.events.impact(clamp(v / 60), b.pos[0]);
        }
      }
      b.pos[1] = low(b) + (b.ends[0] + b.ends[1]) / 2;
      b.pitch = Math.asin(clamp((b.ends[1] - b.ends[0]) / span(b), -0.95, 0.95));
      const still = b.ends[0] < 0.01 && b.ends[1] < 0.01 && Math.abs(b.endsV[0]) < 9 && Math.abs(b.endsV[1]) < 9;
      const there = Math.hypot(b.target.x - b.pos[0], b.target.z - b.pos[2]) < 0.004 && Math.abs(b.yaw - nearestAngle(b.yaw, b.target.yaw)) < 0.003;
      if (still && there) {
        b.mode = "rest";
        b.pos = [b.target.x, low(b), b.target.z];
        b.pitch = 0;
        b.roll = b.rollTo;
        b.vel = [0, 0, 0];
      }
      return;
    }

    // Vuelta a la caja
    if (b.clock < 0) return;
    const box = this.boxes.all[b.box];
    const mouth = box.mouth(b.seed * 2 - 1);
    const door = add(mouth.pos, add(scale(box.axis, this.#stride(b)), [0, 0.7, 0]));
    if (b.mode === "returning") {
      // Cada poroto se asoma a la cazuela por su lado.
      if (b.bean) {
        door[0] += Math.cos(b.seed * TAU) * 1.5;
        door[2] += Math.sin(b.seed * TAU) * 1.5;
      }
      [b.pos[0], b.vel[0]] = damp(b.pos[0], b.vel[0], door[0], 0.27, 1, h);
      [b.pos[2], b.vel[2]] = damp(b.pos[2], b.vel[2], door[2], 0.27, 1, h);
      [b.yaw, b.yawV] = damp(b.yaw, b.yawV, nearestAngle(b.yaw, mouth.yaw), 0.24, 1, h);
      [b.roll, b.rollV] = damp(b.roll, b.rollV, b.rollTo, 0.24, 1, h);
      [b.pitch, b.pitchV] = damp(b.pitch, b.pitchV, 0.1, 0.24, 1, h);
      const distance = Math.hypot(door[0] - b.pos[0], door[2] - b.pos[2]);
      [b.pos[1], b.vel[1]] = damp(b.pos[1], b.vel[1], door[1] + clamp(distance * 0.2, 0, 1.6), 0.18, 1, h);
      if (distance < 0.9 || b.clock > 1.2) {
        b.mode = "entering";
        b.clock = 0;
        b.from = [...b.pos];
      }
      return;
    }
    const k = easeOut(b.clock / 0.12);
    b.pos = [lerp(b.from[0], mouth.pos[0], k), lerp(b.from[1], mouth.pos[1], k), lerp(b.from[2], mouth.pos[2], k)];
    b.pitch *= 1 - k;
    b.yaw = lerp(b.yaw, nearestAngle(b.yaw, mouth.yaw), k);
    if (b.clock >= 0.12) {
      b.clock = Infinity;
      this.events.back(b.pos[0]);
    }
  }

  /** Cuánto recorre derecho al salir, antes de volar a su lugar: lo que asoma de la bandeja, o hasta pasar el borde de la cazuela. */
  #stride(b: Body): number {
    return b.bean ? 1.5 : L * 0.62;
  }

  #fall(b: Body): void {
    b.mode = "falling";
    const y = Math.max(0, b.pos[1] - low(b));
    const lean = Math.sin(b.pitch) * (span(b) / 2);
    b.ends = [Math.max(0, y - lean), Math.max(0, y + lean)];
    b.endsV = [b.vel[1], b.vel[1]];
  }

  // ---------------------------------------------------------------- fuego

  #ignite(dt: number): void {
    for (const side of [0, 1] as const) {
      const fire = this.#fire[side];
      if (!fire) continue;
      fire.since += dt;
      const bodies = [...this.#placed[side].values()];
      // Espera a que el último fósforo termine de caer.
      if (fire.since < 1.6 && bodies.some((b) => b.mode !== "rest" && b.mode !== "held")) continue;
      this.#fire[side] = null;
      let order = 0;
      for (const body of bodies) {
        const status = matchStatus(body.index, this.#scores[side], this.#target, this.layout.view);
        if (status === "live" || body.burnTo === 1) continue;
        body.burnTo = 1;
        if (body.bean) {
          this.#settle(body, status === "gone", order++);
          continue;
        }
        body.ashTo = status === "gone" ? 1 : 0;
        body.burnRate = (fire.final ? 0.2 : 0.4) * (0.88 + body.seed * 0.26);
        // Un respiro para que se lea el tanto completo antes de prender.
        body.burnDelay = 0.35 + order++ * (this.reducedMotion ? 0 : 0.055);
      }
      if (order && !this.#beans) this.events.ignite(side, fire.final);
    }
  }

  /** Lo que con fósforos es fuego: las malas completas vuelven a la cazuela y las del que ganó pegan un saltito, de a uno. */
  #settle(body: Body, done: boolean, order: number): void {
    const wait = 0.35 + order * (this.reducedMotion ? 0 : 0.055);
    if (done) {
      this.#placed[body.side!].delete(body.index);
      this.#sendBack(body);
      body.clock = -wait;
    } else if (!this.reducedMotion && body.mode === "rest") {
      this.#fall(body);
      body.clock = -wait;
      body.endsV = [46 + body.seed * 14, 60 - body.seed * 14];
      this.#aimRoll(body);
    }
  }

  #fireStep(b: Body, dt: number): boolean {
    if (b.clock === Infinity) return false;
    if (b.bean) {
      b.burn = b.burnTo;
      return true;
    }
    if (b.burnTo > b.burn) {
      b.burnDelay -= dt;
      if (b.burnDelay > 0) return true;
      // La cabeza prende de golpe; después el palito se consume parejo.
      const rate = b.burn < 0.12 ? Math.max(b.burnRate, 0.62) : b.burnRate;
      b.burn = Math.min(1, b.burn + rate * dt);
      b.heat = 1;
    } else if (b.burnTo < b.burn) {
      b.burn = Math.max(0, b.burn - dt * 2.4);
      b.heat = b.burn > 0 ? 0.8 : 0;
      b.ash = Math.max(0, b.ash - dt * 5);
      return true;
    } else {
      b.heat = Math.max(0, b.heat - dt * (b.ashTo ? 1.1 : 0.42));
    }
    if (b.ashTo > b.ash && b.burn >= 1 && b.heat < 0.72) {
      b.ash = Math.min(1, b.ash + dt * (b.burnRate > 1 ? 3 : 1.15));
      if (b.ash >= 1) {
        if (b.side !== null && this.#placed[b.side].get(b.index) === b) this.#placed[b.side].delete(b.index);
        return false;
      }
    } else if (b.ashTo < b.ash) b.ash = Math.max(0, b.ash - dt * 5);
    return true;
  }

  // ---------------------------------------------------------------- salida

  static quat(b: Body): Quat {
    return euler(b.yaw, b.pitch, b.roll);
  }

  /**
   * Datos por pieza para la GPU: lo que hay en la mesa y lo que asoma en cada caja. Devuelve cuántos fósforos hay de cada equipo y cuántos porotos.
   * En los porotos, el lugar de lo quemado dice cuánto los tapan los otros.
   */
  write(out: Float32Array): [number, number, number] {
    const n: [number, number, number] = [0, 0, 0];
    const push = (team: 0 | 1 | 2, p: V3, burn: number, q: Quat, ash: number, seed: number, heat: number, glow: number) => {
      if (n[team] >= TEAM_MATCHES) return;
      out.set([...p, burn, ...q, ash, seed, heat, glow], (team * TEAM_MATCHES + n[team]++) * MATCH_FLOATS);
    };
    for (const b of this.bodies) push(b.bean ? 2 : b.team, b.pos, b.bean ? 0 : b.burn, Board.quat(b), b.ash, b.seed, b.heat, b.glow);
    for (const box of this.boxes.all) {
      if (Math.abs(box.x.value) > 52 || box.z.value > 48) continue;
      for (let i = 0; i < box.count; i++) {
        if (box instanceof Bowl) {
          const m = box.matchPose(i);
          push(2, m.pos, m.deep, m.quat, 0, m.seed, 0, box.glow.value * 0.4);
          continue;
        }
        const m = box.matchPose(i);
        push(box.teamOf(i), m.pos, 0, m.quat, 0, m.seed, 0, box.glow.value * 0.4);
      }
    }
    return n;
  }
}

export { HALF };
