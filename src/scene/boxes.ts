// Las cajas de fósforos: dónde están, cuánto se abre la bandeja y qué queda adentro.

import type { Side } from "../app/rules.ts";
import type { P, Pull } from "./cloth.ts";
import { BIG_BOX, BOX, LOBBY, lobbyBox, sized, type BoxPose, type BoxSize, type Forms, type Layout, type Shape } from "./layout.ts";
import { Spring, add, clamp, compose, euler, hitBox, lerp, mulQ, nearestAngle, rotate, seeded, slerp, sub, turnX, type M4, type Quat, type V3 } from "./math.ts";

const TRAY_TRAVEL = 0.66;
/** Cuánto se levanta una caja para moverla. */
const RAISE = 1.3;

export interface Pose {
  pos: V3;
  yaw: number;
}

/** Algo que se levanta de la mesa y va con la mano. */
export interface Movable {
  readonly x: Spring;
  readonly z: Spring;
  readonly yaw: Spring;
  /** Está en la mano: mientras tanto nadie más lo mueve. */
  readonly held: boolean;
  grab(): void;
  /** Lo apoya donde esté. Con envión sigue un poco: el lugar final lo decide quien arma la mesa. */
  drop(velocity: P, spin: number): void;
}

export class Box implements Movable {
  size: BoxSize;
  readonly x: Spring;
  readonly z: Spring;
  readonly yaw: Spring;
  readonly roll: Spring;
  readonly open: Spring;
  readonly glow = new Spring(0, 0.25);
  /** 0 apoyada en la mesa, 1 en el aire, mostrando la etiqueta. */
  readonly lift = new Spring(0, 0.7, 0.86);
  /** En la mano: apenas levantada de la mesa. */
  readonly raise = new Spring(0, 0.26, 0.9);
  /** Para dónde se la mira mientras flota: sigue apenas al puntero. */
  readonly look = [new Spring(0, 0.6), new Spring(0, 0.6)] as const;
  /** Dónde flota. */
  aloft: V3 = [0, 8, 10];
  /** La etiqueta se lee con la caja parada. */
  tall = false;
  still = false;
  #time = 0;
  opens: 1 | -1 = 1;
  /** Hacia dónde tiene que abrir. Para cambiar de lado, la bandeja se cierra primero. */
  #wants: 1 | -1 = 1;
  /** De quién es la caja: decide la etiqueta y los fósforos que trae. */
  team: Side = 0;
  count: number;
  #shape: Shape = [1, 1];

  readonly big: boolean;
  held = false;
  /** Dónde va cuando nadie la tiene. */
  #rest: BoxPose;

  constructor(big: boolean, pose: BoxPose) {
    this.big = big;
    this.#rest = pose;
    this.size = big ? BIG_BOX : BOX;
    this.count = this.capacity;
    this.x = new Spring(pose.x, 0.62, 0.92);
    this.z = new Spring(pose.z, 0.62, 0.92);
    this.yaw = new Spring(pose.yaw, 0.62, 0.9);
    this.roll = new Spring(pose.roll, 0.42, 0.72);
    this.open = new Spring(0, 0.34, 0.86);
    this.opens = this.#wants = pose.opens;
  }

  get #perLayer(): number {
    return Math.floor((this.size.width - 0.6) / 0.345);
  }

  get capacity(): number {
    return this.#perLayer * (this.big ? 5 : 3);
  }

  /** Cambia de proporción: la malla es la misma, estirada. */
  set shape(shape: Shape) {
    const full = this.count >= this.capacity;
    this.#shape = shape;
    this.size = sized(this.big ? BIG_BOX : BOX, shape);
    this.count = full ? this.capacity : Math.min(this.count, this.capacity);
  }

  place(pose: BoxPose, instant: boolean): void {
    this.#wants = pose.opens;
    if (instant) this.opens = pose.opens;
    this.#rest = pose;
    if (this.held) return;
    this.x.target = pose.x;
    this.z.target = pose.z;
    this.yaw.target = nearestAngle(this.yaw.value, pose.yaw);
    this.roll.target = pose.roll;
    if (instant) for (const s of [this.x, this.z, this.yaw, this.roll]) s.snap(s.target);
  }

  grab(): void {
    this.held = true;
    this.raise.target = 1;
  }

  drop([vx, vz]: P, spin: number): void {
    this.held = false;
    this.raise.target = 0;
    this.place(this.#rest, false);
    [this.x.velocity, this.z.velocity, this.yaw.velocity] = [vx, vz, spin];
  }

  step(dt: number): boolean {
    const springs = [this.x, this.z, this.yaw, this.roll, this.open, this.glow, this.lift, this.raise, ...this.look];
    const floats = this.lift.value > 0.01 && !this.still;
    this.#time = floats ? this.#time + dt : 0;
    const turning = this.opens !== this.#wants;
    const { target } = this.open;
    if (turning) this.open.target = 0;
    for (const s of springs) s.step(dt);
    this.open.target = target;
    if (turning && this.open.value < 0.04) this.opens = this.#wants;
    return turning || floats || springs.some((s) => !s.settled());
  }

  get quat(): Quat {
    const table = euler(this.yaw.value, 0, this.roll.value);
    const k = clamp(this.lift.value);
    if (k <= 0) return table;
    // De frente a quien mira, con la etiqueta derecha, y un vaivén lento para que se le vean los costados.
    const sway = Math.sin(this.#time * 0.7) * 0.2 + this.look[0].value * 0.45;
    const shown = mulQ(euler(sway, 0, 0), mulQ(turnX(1.08 - this.look[1].value * 0.3), euler(this.tall ? Math.PI / 2 : 0, 0, 0)));
    return slerp(table, shown, k);
  }

  get origin(): V3 {
    // Parada de canto, apoya sobre el costado: el centro sube medio ancho.
    const table: V3 = [this.x.value, Math.abs(Math.sin(this.roll.value)) * (this.size.width / 2) + Math.max(0, this.raise.value) * RAISE, this.z.value];
    const k = this.lift.value;
    if (k <= 0) return table;
    // Flota centrada: con la bandeja abierta, el medio está más hacia ese lado.
    const middle = rotate(this.quat, [this.trayOffset / 2, this.size.height / 2, 0]);
    const bob = this.still ? 0 : Math.sin(this.#time * 1.15) * 0.1;
    return table.map((v, i) => lerp(v, this.aloft[i] - middle[i] + (i === 1 ? bob : 0), k)) as V3;
  }

  /** Dónde está el atado de fósforos: contra la punta que se abre, aunque la caja sea más larga que ellos. */
  get #bundle(): number {
    return this.trayOffset + this.opens * ((this.size.length - BOX.length) / 2);
  }

  get trayOffset(): number {
    return this.open.value * this.opens * this.size.length * TRAY_TRAVEL;
  }

  matrices(): [M4, M4] {
    const q = this.quat;
    const p = this.origin;
    const stretch = (m: M4): M4 => {
      for (let i = 0; i < 3; i++) {
        m[i] *= this.#shape[0];
        m[8 + i] *= this.#shape[1];
      }
      return m;
    };
    return [stretch(compose(p, q)), stretch(compose(add(p, rotate(q, [this.trayOffset, 0, 0])), q))];
  }

  /** Lo que ocupa con la bandeja como está, contado desde su centro. */
  get bounds(): [V3, V3] {
    const { length, width, height } = this.size;
    return [[-length / 2 + Math.min(0, this.trayOffset), 0, -width / 2], [length / 2 + Math.max(0, this.trayOffset), height, width / 2]];
  }

  /** De quién es cada fósforo de la bandeja: la caja del medio los trae intercalados. */
  teamOf(index: number): Side {
    return this.big ? ((index % 2) as Side) : this.team;
  }

  /** Lugar de un fósforo dentro de la bandeja, en el mundo. */
  matchPose(index: number): { pos: V3; quat: Quat; yaw: number; seed: number } {
    const random = seeded(index * 13 + (this.big ? 500 : 7));
    const layer = Math.floor(index / this.#perLayer);
    const column = index % this.#perLayer;
    const spacing = (this.size.width - 0.96) / (this.#perLayer - 1);
    const local: V3 = [
      this.#bundle + this.opens * 0.06 + (random() - 0.5) * 0.16,
      0.36 + layer * 0.27 + random() * 0.03,
      -(this.size.width - 0.96) / 2 + column * spacing + (layer % 2 ? spacing * 0.3 : 0) * (column < this.#perLayer - 1 ? 1 : 0),
    ];
    const turn = (this.opens === 1 ? 0 : Math.PI) + (random() - 0.5) * 0.035;
    return {
      pos: add(this.origin, rotate(this.quat, local)),
      quat: mulQ(this.quat, euler(turn, 0, random() * 0.5)),
      yaw: this.yaw.value + turn,
      seed: random(),
    };
  }

  /** De dónde sale el próximo fósforo: arriba de todo, cerca del medio. */
  mouth(spread = 0): Pose {
    const top = this.matchPose(Math.max(0, this.count - 1));
    const p = rotate(this.quat, [this.#bundle, 0, spread * this.size.width * 0.3]);
    const o = this.origin;
    return { pos: [o[0] + p[0], top.pos[1] + 0.2, o[2] + p[2]], yaw: this.yaw.value + (this.opens === 1 ? 0 : Math.PI) };
  }

  /** Eje por el que asoman las cabezas. */
  get axis(): V3 {
    return rotate(this.quat, [this.opens, 0, 0]);
  }

  /** ¿El punto (x, z) de la mesa está sobre la caja o su bandeja? */
  hit(x: number, z: number, margin = 0.35): boolean {
    const dx = x - this.x.value;
    const dz = z - this.z.value;
    const c = Math.cos(this.yaw.value);
    const s = Math.sin(this.yaw.value);
    const u = dx * c - dz * s;
    const v = dx * s + dz * c;
    const l = this.size.length / 2;
    const lo = Math.min(-l, -l + this.trayOffset) - margin;
    const hi = Math.max(l, l + this.trayOffset) + margin;
    return u > lo && u < hi && Math.abs(v) < this.size.width / 2 + margin;
  }
}

export class Boxes {
  readonly all: [Box, Box, Box] = [
    new Box(false, LOBBY.boxes[0]),
    new Box(false, LOBBY.boxes[1]),
    new Box(true, LOBBY.boxes[2]),
  ];
  #resting = [0.62, 0, 0];
  #forms: Forms | null = null;
  /** Equipo que se está vistiendo en el panel: en la recepción, la caja de la mesa es la suya. */
  #front: Side = 0;

  constructor() {
    this.all[1].team = 1;
  }

  get front(): Side {
    return this.#front;
  }

  set front(side: Side) {
    this.#front = side;
    if (this.#atLobby) this.all[0].team = side;
    this.#fit();
  }

  /** De qué forma es la caja de cada equipo. La grande es la del primero. */
  set forms(forms: Forms) {
    this.#forms = forms;
    this.#fit();
  }

  #fit(): void {
    if (!this.#forms) return;
    const [a, b, big] = this.all;
    a.shape = this.#forms[a.team].shape;
    a.tall = this.#forms[a.team].tall;
    b.shape = this.#forms[1].shape;
    big.shape = this.#forms[0].shape;
  }

  /** Cuánto se corrió y cuánto giró cada caja desde su lugar. */
  #moved: readonly Pull[] = [];
  #poses: readonly BoxPose[] = LOBBY.boxes;

  #lay(poses: readonly BoxPose[], instant: boolean): void {
    this.#poses = poses;
    this.all.forEach((box, i) => {
      const [x, z, turn] = this.#moved[i] ?? [0, 0, 0];
      box.place({ ...poses[i], x: poses[i].x + x, z: poses[i].z + z, yaw: poses[i].yaw + turn }, instant);
    });
  }

  /** Las corre de su lugar. */
  move(moved: readonly Pull[], instant = false): void {
    this.#moved = moved;
    this.#lay(this.#poses, instant);
  }

  #atLobby = true;
  #aspect: number | null = null;

  /** Con la libreta puesta, la caja le hace lugar según el ancho de la pantalla; `null` la deja al medio. */
  aside(aspect: number | null, instant: boolean): void {
    this.#aspect = aspect;
    if (this.#atLobby) this.#lay(LOBBY.boxes.map((_, i) => this.#home(i)), instant);
  }

  /** A qué distancia el rayo toca la caja de la recepción, o infinito si está en el aire. */
  touch(from: V3, dir: V3): number {
    const [box] = this.all;
    if (box.lift.target) return Infinity;
    const [min, max] = box.bounds;
    return hitBox(from, dir, box.origin, box.quat, sub(min, [0.3, 0, 0.3]), add(max, [0.3, 0.2, 0.3]));
  }

  #home(i: number): BoxPose {
    return i === 0 && this.#aspect !== null ? lobbyBox(this.#aspect) : LOBBY.boxes[i];
  }

  /** Levanta la caja de la recepción para mostrarla en ese lugar, o la vuelve a apoyar. */
  show(at: V3 | null, still = false): void {
    const [box] = this.all;
    box.still = still;
    if (at) box.aloft = at;
    box.lift.target = at ? 1 : 0;
  }

  /** Hacia dónde está el puntero, de −1 a 1. */
  watch(x: number, y: number): void {
    const [box] = this.all;
    box.look[0].target = x;
    box.look[1].target = y;
  }

  lobby(instant: boolean): void {
    this.#atLobby = true;
    this.all[0].team = this.#front;
    this.#fit();
    this.#resting = [0.62, 0, 0];
    this.#lay(LOBBY.boxes.map((_, i) => this.#home(i)), instant);
    this.all.forEach((box, i) => {
      box.count = box.capacity;
      box.open.target = this.#resting[i];
      if (instant) box.open.snap(box.open.target);
    });
  }

  game(layout: Layout, instant: boolean): void {
    this.#atLobby = false;
    this.show(null);
    this.#front = 0;
    this.all[0].team = 0;
    this.#forms = layout.forms;
    this.#fit();
    this.#resting = [0.45, 0.45, 0.5];
    this.#lay(layout.boxes, instant);
    this.all.forEach((box, i) => {
      box.open.target = this.#resting[i];
      if (instant) box.open.snap(box.open.target);
    });
  }

  /** Reacción de la caja al puntero: apenas se abre más. */
  attention(index: number, level: 0 | 1 | 2): void {
    this.all.forEach((box, i) => {
      const k = i === index ? level : 0;
      box.open.target = this.#resting[i] + k * 0.06;
      box.glow.target = k * 0.5;
    });
  }

  at(x: number, z: number, active: readonly number[]): number {
    return active.find((i) => this.all[i].hit(x, z)) ?? -1;
  }

  step(dt: number): boolean {
    let moving = false;
    for (const box of this.all) moving = box.step(dt) || moving;
    return moving;
  }
}
