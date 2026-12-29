// Puntero sobre la mesa: clic en un lado para anotar, o sacar el fósforo de la caja y soltarlo.
// La mano se sigue uno a uno; al soltar, el fósforo hereda la velocidad con la que venía.
// El mantel corrido también se agarra: un clic encima anota igual que en la madera, arrastrarlo lo mueve
// y, con la R apretada, gira; con la D se lo saca de la mesa. En la partida las cajas, la radio, el mazo y el cenicero se levantan manteniéndolos apretados
// y van con la mano; mientras dura la R, giran solos. En el menú no: ahí mantener la caja abre el editor
// de la escena, y es él quien mueve las cosas.

import type { Side } from "../app/rules.ts";
import type { Body } from "./board.ts";
import type { Movable } from "./boxes.ts";
import { livingReach, type Reach } from "./orbit.ts";
import type { P, Pull } from "./cloth.ts";
import type { V3 } from "./math.ts";
import type { PropId } from "./props.ts";
import type { Stage } from "./stage.ts";

const SLOP = 6;
const HAND = 2.3;
/** Para girar la escena hay que correrse más: un toque con el dedo temblando tiene que seguir anotando. */
const TURN_SLOP = { fine: 7, touch: 13 };
/** Lo que acerca cada paso de la rueda, y lo que se acerca de más al pellizcar en el panel táctil. */
const WHEEL = { step: 0.0011, pinch: 0.011 };
/** Cuánto hay que mantener apretada una cosa para levantarla. Más corto, en las cajas, se confunde con sacar un fósforo. */
const LIFT = 340;
/** Un clic lento: la cosa llegó a levantarse, pero no se la quiso mover. */
const SLOW_CLICK = 650;
/** Radianes por píxel al girar el mantel: media pantalla es una media vuelta. */
const SPIN = 0.0042;
/** Radianes por segundo a los que gira lo que se levantó, y qué tan rápido arranca y frena. */
const WHIRL = 1.9;
const EASE = 8;
/** Lugar de la radio, del mazo y del cenicero en `stage.things`, después de las tres cajas. La cazuela, que para lo demás es una caja, va última. */
const THINGS: Partial<Record<PropId, number>> = { radio: 3, mazo: 4, cenicero: 5 };
const BOWL_THING = 6;

export interface TableActions {
  add(side: Side, body?: Body): void;
  /** `tray`: se lo soltó en el cenicero, y no en la caja. */
  remove(side: Side, tray?: boolean): void;
  transfer(from: Side, body: Body): void;
  /** Clic en la caja del medio, o en la cazuela: no se sabe para qué lado va. */
  askSide(): void;
  /** El mantel quedó en otro lado. */
  cloth(index: number, to: Pull): void;
  /** Se sacó ese mantel de la mesa. */
  strip(index: number, x: number): void;
  /** Se agarró el mantel y empieza a correr. */
  tug(x: number): void;
  /** Se levantó una de `stage.things`. */
  lift(thing: number, x: number): void;
  /** Se la apoyó en ese punto de la mesa, mirando para ese lado. */
  rest(thing: number, at: P, yaw: number): void;
  /** Se tocó la radio, el mazo o el cenicero. */
  prop(id: PropId): void;
  /** Se tocó la caja de un equipo, o los fósforos de la recepción. */
  dress(side: Side): void;
  /** Se la mantuvo apretada, sin moverla, `hold` milisegundos. */
  edit(): void;
  readonly hold: number;
  /** La partida y el menú se manejan tocando las cosas: en pantallas grandes y en el teléfono parado. */
  readonly scenic: boolean;
  /** Mantener apretada la caja abre el editor. */
  readonly editable: boolean;
  readonly locked: boolean;
  /** Se puede girar la escena arrastrando donde no hay nada. */
  readonly orbit: boolean;
}

/** Lo que hay debajo del puntero. */
interface Spotted {
  x: number;
  z: number;
  box: number;
  body: Body | undefined;
  side: Side;
  /** Tela, o −1. */
  cloth: number;
  prop: PropId | null;
}

const NAMES: Record<PropId, string | null> = { radio: "Música", mazo: "Salir", cenicero: "Deshacer", libreta: null };

interface Press {
  id: number;
  x: number;
  y: number;
  box: number;
  body: Body | undefined;
  side: Side;
  cloth: number;
  prop: PropId | null;
  since: number;
  /** Ya sirvió para otra cosa: al soltar no cuenta como clic. */
  spent: boolean;
}

/** Una tela en la mano: de dónde se la agarró y cuánto corrida estaba. */
interface Tug {
  index: number;
  from: P;
  at: Pull;
}

/** Una tela que gira alrededor del punto donde estaba el puntero al apretar la R. */
interface Turn {
  index: number;
  pivot: P;
  from: number;
  at: Pull;
  /** Último ángulo, para saber a qué velocidad va. */
  by: number;
  speed: number;
}

/** Algo en la mano: a qué distancia de su centro se lo agarró, y a qué altura. */
interface Carry {
  index: number;
  thing: Movable;
  height: number;
  grip: P;
  velocity: P;
  moved: boolean;
  /** Con la R y sin apretarlo: gira en su lugar, no sigue a la mano. */
  loose: boolean;
  turned: boolean;
  /** Radianes por segundo. */
  spin: number;
}

const thingOf = ({ box, prop }: { box: number; prop: PropId | null }): number => (prop ? THINGS[prop] ?? -1 : box === 3 ? BOWL_THING : box);

export class TableInput {
  /** Con la partida en juego: se anota. Sin partida sólo se puede mover el mantel. */
  enabled = false;
  #tug: Tug | null = null;
  #turn: Turn | null = null;
  #turning = false;
  #carry: Carry | null = null;
  #lifting = 0;
  #pull: [number, number] = [0, 0];
  #press: Press | null = null;
  /** Los dedos que están girando la escena, y cuándo se movió el último. */
  #fingers = new Map<number, { x: number; y: number }>();
  #stirred = 0;
  /** Reloj de lo que se mantiene apretado para editar la escena. */
  #hold = 0;
  /** Lo señalado que tiene nombre, y dónde escribirlo. */
  pointed: { name: string; at: V3 } | null = null;
  #from: Side | null = null;
  #pointer = { nx: 0, ny: 0, px: 0, inside: false, fine: true };
  #hand: V3 = [0, HAND, 0];
  #velocity: V3 = [0, 0, 0];

  constructor(private stage: Stage, private actions: TableActions) {
    const { canvas } = stage;
    canvas.addEventListener("pointerdown", (e) => this.#down(e));
    canvas.addEventListener("pointermove", (e) => this.#move(e));
    canvas.addEventListener("pointerup", (e) => this.#up(e));
    canvas.addEventListener("pointercancel", (e) => {
      this.#lose(e.pointerId);
      this.cancel();
    });
    canvas.addEventListener("wheel", (e) => {
      if (!this.actions.orbit) return;
      e.preventDefault();
      stage.camera.orbit.closer(-e.deltaY * (e.deltaMode ? 16 : 1) * (e.ctrlKey ? WHEEL.pinch : WHEEL.step), this.#reach);
      stage.wake();
    }, { passive: false });
    canvas.addEventListener("contextmenu", (e) => this.actions.orbit && e.preventDefault());
    canvas.addEventListener("pointerleave", () => {
      this.#pointer.inside = false;
      if (!this.#press) {
        this.#stopTurn();
        this.#rest();
      }
      this.#look();
    });
    addEventListener("keydown", (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest?.("input, textarea")) return;
      if (e.code === "KeyD") this.#strip();
      if (e.code !== "KeyR") return;
      this.#turning = true;
      this.#startTurn();
      this.#look();
    });
    addEventListener("keyup", (e) => e.code === "KeyR" && this.#release());
    addEventListener("blur", () => this.#release());
  }

  #release(): void {
    if (!this.#turning) return;
    this.#turning = false;
    this.#stopTurn();
    if (this.#carry?.loose) this.#rest();
    this.#look();
  }

  /** Con la R apretada, la tela que está en la mano o debajo del puntero empieza a girar. */
  #startTurn(): void {
    const { stage } = this;
    if (!this.#turning || this.#turn || stage.board.held || !this.#pointer.inside) return;
    if (this.#carry) {
      // Girarla es acomodarla: ya no se está esperando el editor.
      this.#quit();
      return stage.wake();
    }
    const thing = this.#tug || !this.enabled || this.actions.locked ? -1 : thingOf(this.#press ?? this.#pick());
    if (thing >= 0) {
      this.#quit();
      return this.#lift(thing, !this.#press);
    }
    const index = this.#tug?.index ?? (this.#press ? this.#press.cloth : this.#over());
    if (index < 0) return;
    const [x, , z] = stage.camera.onPlane(this.#pointer.nx, this.#pointer.ny, 0);
    this.#turn = { index, pivot: [x, z], from: this.#pointer.px, at: stage.clothPull(index), by: 0, speed: 0 };
    stage.wake();
  }

  /** Con la D, el mantel que está en la mano se va de la mesa. */
  #strip(): void {
    const index = this.#tug?.index ?? (this.#press ? this.#turn?.index : undefined);
    if (index === undefined) return;
    this.#tug = this.#turn = null;
    // Lo que queda del gesto ya no agarra ni anota nada.
    if (this.#press) Object.assign(this.#press, { cloth: -1, spent: true });
    const [x] = this.stage.camera.onPlane(this.#pointer.nx, this.#pointer.ny, 0);
    this.stage.stripCloth(index);
    this.actions.strip(index, x);
    this.#look();
  }

  /** La tela que hay justo debajo del puntero, si no hay otra cosa encima. */
  #over(): number {
    const { box, prop, cloth } = this.#pick();
    return box >= 0 || prop ? -1 : cloth;
  }

  #stopTurn(): void {
    const { stage } = this;
    if (!this.#turn) return;
    const { index, by } = this.#turn;
    this.#turn = null;
    if (this.#tug) {
      // Sigue en la mano: se la vuelve a llevar desde donde quedó.
      const [x, , z] = stage.camera.onPlane(this.#pointer.nx, this.#pointer.ny, 0);
      this.#tug.from = [x, z];
      this.#tug.at = stage.clothPull(index);
      this.#pull = [0, 0];
    } else if (by) this.actions.cloth(index, stage.dropCloth(index, [0, 0]));
  }

  /** Se está manteniendo apretada la caja. */
  get waiting(): boolean {
    return this.#hold !== 0;
  }

  #wait(): void {
    this.#hold = window.setTimeout(() => {
      this.cancel();
      this.#pointer.inside = false;
      this.#look();
      this.actions.edit();
    }, this.actions.hold);
  }

  #quit(): void {
    clearTimeout(this.#hold);
    clearTimeout(this.#lifting);
    this.#hold = this.#lifting = 0;
  }

  /** Se despega de la mesa, y desde ahí va con la mano. */
  #lift(index: number, loose = false): void {
    const { camera, props, things } = this.stage;
    const { nx, ny } = this.#pointer;
    const thing = things[index];
    // La radio es alta: el punto que se tocó tiene que quedar debajo del puntero.
    const dir = camera.ray(nx, ny);
    const far = index < 3 ? null : props.at(camera.eye, dir)?.far;
    const height = far ? camera.eye[1] + dir[1] * far : 1;
    const [x, , z] = camera.onPlane(nx, ny, height);
    this.#carry = { index, thing, height, grip: [thing.x.value - x, thing.z.value - z], velocity: [0, 0], moved: false, loose, turned: false, spin: 0 };
    thing.grab();
    this.actions.lift(index, x);
    this.#look();
  }

  #haul(carry: Carry, dt: number): void {
    const { stage } = this;
    const { thing, height, grip } = carry;
    // Arranca y frena suave: soltar la R no la clava.
    carry.spin += ((this.#turning ? -WHIRL : 0) - carry.spin) * (1 - Math.exp(-dt * EASE));
    if (Math.abs(carry.spin) > 0.01) {
      thing.yaw.snap(thing.yaw.value + carry.spin * dt);
      carry.turned = true;
      stage.wake();
    }
    // Hasta que no se la mueve de verdad, un temblor de la mano no la corre.
    if (!carry.moved) return;
    const [px, , pz] = stage.camera.onPlane(this.#pointer.nx, this.#pointer.ny, height);
    const to: P = [px + grip[0], pz + grip[1]];
    const k = Math.min(1, dt * 24);
    const now: P = [thing.x.value, thing.z.value];
    carry.velocity = carry.velocity.map((v, i) => v + ((to[i] - now[i]) / Math.max(dt, 1 / 240) - v) * k) as unknown as P;
    thing.x.snap(to[0]);
    thing.z.snap(to[1]);
  }

  /** La apoya donde está. Un envión corto alcanza para que patine, o gire, un poco más allá. */
  #rest(): boolean {
    if (!this.#carry) return false;
    const { index, thing, velocity, moved, turned, spin } = this.#carry;
    this.#carry = null;
    const [vx, vz] = moved ? velocity : [0, 0];
    const at: P = [thing.x.value + vx * 0.05, thing.z.value + vz * 0.05];
    const yaw = thing.yaw.value + spin * 0.1;
    thing.drop([vx, vz], spin);
    if (moved || turned) this.actions.rest(index, at, yaw);
    return moved || turned;
  }

  /** Se está girando la escena. */
  get turning(): boolean {
    return this.#fingers.size > 0;
  }

  get #reach(): Reach {
    const { aspect, fov } = this.stage.camera;
    return livingReach(aspect, fov.target);
  }

  /** Ese dedo empieza a girar la escena, o a pellizcarla si ya había otro. */
  #spinFrom(e: PointerEvent): void {
    if (!this.#fingers.size) this.stage.camera.orbit.grab();
    this.#fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.#stirred = e.timeStamp;
    this.stage.camera.swayX.target = this.stage.camera.swayY.target = 0;
    this.stage.wake();
  }

  #spinTo(e: PointerEvent): boolean {
    const finger = this.#fingers.get(e.pointerId);
    if (!finger) return false;
    const { camera, canvas } = this.stage;
    const spread = () => {
      const [a, b] = [...this.#fingers.values()];
      return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    const [dx, dy, before] = [e.clientX - finger.x, e.clientY - finger.y, spread()];
    [finger.x, finger.y] = [e.clientX, e.clientY];
    const dt = Math.max(0.001, (e.timeStamp - this.#stirred) / 1000);
    this.#stirred = e.timeStamp;
    // Con dos dedos cada uno mueve la mitad.
    const share = 1 / this.#fingers.size;
    camera.orbit.drag(dx * share, dy * share, dt, camera.elevation.target, canvas.clientWidth, this.#reach);
    if (before > 24) camera.orbit.closer(Math.log(Math.max(24, spread()) / before), this.#reach);
    this.stage.wake();
    return true;
  }

  /** Se levantó ese dedo. Con el último, la escena sigue de largo. */
  #lose(id: number, now = performance.now()): boolean {
    if (!this.#fingers.delete(id)) return false;
    if (this.#fingers.size) return true;
    const { camera, reducedMotion } = this.stage;
    if (this.actions.orbit) camera.orbit.release(camera.elevation.target, this.#reach, (now - this.#stirred) / 1000, reducedMotion);
    else camera.orbit.home(reducedMotion ? 0.25 : 0.7);
    this.stage.wake();
    return true;
  }

  /** Girar la escena también agarrando `el`, que está dibujado encima. Un toque sin arrastrar sigue siendo su clic. */
  turnFrom(el: HTMLElement): void {
    let from: { id: number; x: number; y: number } | null = null;
    let turned = false;
    el.style.touchAction = "none";
    el.addEventListener("pointerdown", (e) => {
      if (e.button === 0 && !from && this.actions.orbit) from = { id: e.pointerId, x: e.clientX, y: e.clientY };
      turned = false;
    });
    el.addEventListener("pointermove", (e) => {
      if (this.#spinTo(e) || from?.id !== e.pointerId || !this.actions.orbit) return;
      if (Math.hypot(e.clientX - from.x, e.clientY - from.y) < (e.pointerType === "touch" ? TURN_SLOP.touch : TURN_SLOP.fine)) return;
      turned = true;
      el.setPointerCapture(e.pointerId);
      this.#spinFrom(e);
    });
    for (const name of ["pointerup", "pointercancel"] as const) el.addEventListener(name, (e) => {
      if (from?.id === e.pointerId) from = null;
      this.#lose(e.pointerId, e.timeStamp);
    });
    el.addEventListener("click", (e) => {
      if (!turned) return;
      turned = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, { capture: true });
  }

  get holding(): boolean {
    return this.stage.board.held !== null;
  }

  /** Suelta sin anotar: el fósforo vuelve de donde salió. */
  cancel(): void {
    this.#quit();
    for (const id of [...this.#fingers.keys()]) this.#lose(id);
    this.#stopTurn();
    this.#letGo();
    this.#carry?.thing.drop([0, 0], 0);
    this.#carry = null;
    const body = this.stage.board.drop();
    if (body) this.stage.board.returnHeld(body);
    this.#press = null;
    this.#from = null;
    this.#look();
  }

  /** Llamar cuando cambia el tablero sin que se mueva el puntero. */
  refresh(): void {
    for (const side of [0, 1] as const) {
      const next = this.stage.board.next(side);
      const at = this.stage.ghostAt[side];
      if (next.x === at.x && next.z === at.z) continue;
      this.stage.ghostAt[side] = next;
      this.stage.ghost[side].snap(0);
    }
    this.#look();
  }

  /** Un paso por cuadro, antes de mover los fósforos. */
  step(dt: number): void {
    const { camera, board } = this.stage;
    if (this.#turn) this.#rotate(this.#turn, dt);
    else if (this.#tug) this.#drag(this.#tug, dt);
    if (this.#carry) this.#haul(this.#carry, dt);
    // Lo recién soltado se va de abajo del puntero sin que él se mueva.
    else if (this.pointed && !this.#press && this.stage.things.some(({ x, z }) => !x.settled(0.05) || !z.settled(0.05))) this.#look();
    if (!board.held) return;
    const { nx, ny } = this.#pointer;
    const to = camera.onPlane(nx, ny, HAND);
    const k = Math.min(1, dt * 24);
    this.#velocity = this.#velocity.map((v, i) => v + ((to[i] - this.#hand[i]) / Math.max(dt, 1 / 240) - v) * k) as unknown as V3;
    this.#hand = to;
    board.moveHand(to, this.#velocity);
  }

  #rotate(turn: Turn, dt: number): void {
    const by = (this.#pointer.px - turn.from) * SPIN;
    turn.speed += (Math.abs(by - turn.by) / Math.max(dt, 1 / 240) - turn.speed) * Math.min(1, dt * 24);
    turn.by = by;
    this.stage.turnCloth(turn.index, turn.at, turn.pivot, by, turn.speed);
    if (turn.speed > 0.01) this.stage.wake();
  }

  /** La tela va pegada al punto de donde se la agarró. */
  #drag({ index, from, at }: Tug, dt: number): void {
    const { stage } = this;
    const [x, , z] = stage.camera.onPlane(this.#pointer.nx, this.#pointer.ny, 0);
    const before = stage.clothPull(index);
    const k = Math.min(1, dt * 24);
    stage.pullCloth(index, [at[0] + x - from[0], at[1] + z - from[1], at[2]], Math.hypot(...this.#pull));
    const after = stage.clothPull(index);
    this.#pull = this.#pull.map((v, i) => v + ((after[i] - before[i]) / Math.max(dt, 1 / 240) - v) * k) as [number, number];
  }

  #letGo(): void {
    if (!this.#tug) return;
    const { index } = this.#tug;
    this.#tug = null;
    this.actions.cloth(index, this.stage.dropCloth(index, this.#pull));
  }

  #track(e: PointerEvent): void {
    const { canvas } = this.stage;
    const r = canvas.getBoundingClientRect();
    this.#pointer = {
      nx: ((e.clientX - r.left) / r.width) * 2 - 1,
      ny: 1 - ((e.clientY - r.top) / r.height) * 2,
      px: e.clientX,
      inside: true,
      fine: e.pointerType !== "touch",
    };
  }

  /** Qué hay debajo del puntero, sobre la madera. */
  #pick(): Spotted {
    const { camera, board, props } = this.stage;
    const { nx, ny } = this.#pointer;
    const [x, , z] = camera.onPlane(nx, ny, 0.13);
    const cloth = this.stage.clothAt(x, z);
    const none = { x, z, box: -1, body: undefined, side: (x < 0 ? 0 : 1) as Side, cloth, prop: null };
    const { scenic } = this.actions;
    const dir = camera.ray(nx, ny);
    // Con el teléfono acostado no hay radio ni mazo, pero el cenicero está igual.
    const thing = scenic || this.enabled ? props.at(camera.eye, dir) : null;
    if (!this.enabled) {
      const box = scenic ? board.boxes.touch(camera.eye, dir) : Infinity;
      if (thing && thing.far < box) return { ...none, cloth: -1, prop: thing.id };
      const loose = scenic && !board.boxes.home.shown.lift.target && board.looseAt(x, z);
      return box < Infinity || loose ? { ...none, box: board.boxes.homeIndex, cloth: -1 } : none;
    }
    if (thing) return { ...none, cloth: -1, prop: thing.id };
    // Las cajas tienen altura: se prueban a media altura para que agarrarlas de arriba funcione.
    const [bx, , bz] = camera.onPlane(nx, ny, 1);
    const box = board.boxes.at(bx, bz, board.active);
    return { ...none, box, body: box < 0 ? board.bodyAt(x, z) : undefined };
  }

  #down(e: PointerEvent): void {
    // El segundo dedo pellizca; el botón derecho gira desde cualquier lado.
    if (this.actions.orbit && (this.#fingers.size === 1 || (e.button === 2 && !this.#press))) {
      this.stage.canvas.setPointerCapture(e.pointerId);
      return this.#spinFrom(e);
    }
    if (this.#press || this.#fingers.size || e.button !== 0) return;
    this.#track(e);
    // Estaba girando en su lugar: si se la aprieta, pasa a la mano.
    this.#rest();
    const { box, body, side, cloth, prop } = this.#pick();
    // Con la partida terminada no se anota más, pero la radio y el mazo siguen andando.
    if (this.enabled && this.actions.locked && !prop) return;
    if (!this.enabled && cloth < 0 && box < 0 && !prop) {
      if (!this.actions.orbit) return;
      // Acá no hay nada que tocar: es la escena lo que se agarra, desde el primer momento.
      this.stage.canvas.setPointerCapture(e.pointerId);
      this.#spinFrom(e);
      return this.#look();
    }
    this.stage.canvas.setPointerCapture(e.pointerId);
    this.#press = { id: e.pointerId, x: e.clientX, y: e.clientY, box, body, side, cloth, prop, since: performance.now(), spent: false };
    if (box >= 0 && this.actions.editable) this.#wait();
    const thing = thingOf({ box, prop });
    if (thing >= 0 && this.enabled && !this.actions.locked) this.#lifting = window.setTimeout(() => this.#lift(thing), LIFT);
    this.#startTurn();
    this.#look();
  }

  #move(e: PointerEvent): void {
    if (this.#spinTo(e)) return;
    if (this.#press && e.pointerId !== this.#press.id) return;
    this.#track(e);
    this.#sway();
    const press = this.#press;
    const { board, camera } = this.stage;
    if (!press) this.#startTurn();
    if (press && !board.held && !this.#tug && Math.hypot(e.clientX - press.x, e.clientY - press.y) > SLOP) {
      this.#quit();
      const prop = press.prop && this.enabled && !this.actions.locked ? THINGS[press.prop] : undefined;
      // De la radio y del mazo no sale nada: arrastrarlos ya es querer moverlos.
      if (prop !== undefined && !this.#carry) this.#lift(prop);
      if (this.#carry) this.#carry.moved = true;
      else if (this.#turn) press.spent = true;
      else if (press.prop || (!this.enabled && press.box >= 0)) {
        // Correrse antes de soltar es arrepentirse: lo decide dónde se suelta.
      } else if (press.box >= 0 || press.body) {
        const { nx, ny } = this.#pointer;
        this.#hand = camera.onPlane(nx, ny, HAND);
        this.#velocity = [0, 0, 0];
        board.moveHand(this.#hand, this.#velocity);
        this.#from = press.body?.side ?? null;
        if (press.body) {
          const [x, , z] = camera.onPlane(nx, ny, 0.13);
          board.grabBody(press.body, x, z);
        } else board.grabFromBox(press.box);
      } else if (press.cloth >= 0) {
        const [x, , z] = camera.onPlane(this.#pointer.nx, this.#pointer.ny, 0);
        this.#pull = [0, 0];
        this.#tug = { index: press.cloth, from: [x, z], at: this.stage.clothPull(press.cloth) };
        this.actions.tug(x);
        this.stage.wake();
      }
    }
    this.#look();
  }

  #up(e: PointerEvent): void {
    if (this.#lose(e.pointerId, e.timeStamp)) {
      this.#track(e);
      if (!this.#pointer.fine) this.#pointer.inside = false;
      return this.#look();
    }
    const press = this.#press;
    if (!press || e.pointerId !== press.id) return;
    this.#track(e);
    this.#press = null;
    this.#quit();
    const { board } = this.stage;
    const from = this.#from;
    this.#from = null;

    const turned = this.#turn !== null || press.spent;
    this.#stopTurn();
    if (this.#carry) {
      const changed = this.#rest();
      if (changed || !this.actions.scenic || performance.now() - press.since >= SLOW_CLICK) {
        // Se la acomodó, o se la tuvo un rato en la mano: soltarla no es un clic.
      } else if (press.prop) this.actions.prop(press.prop);
      else this.actions.dress(press.box === 1 ? 1 : 0);
    } else if (this.#tug) this.#letGo();
    else if (turned) {
      // Se la giró: soltar el botón no anota.
    } else if (press.prop) {
      if (this.#pick().prop === press.prop) this.actions.prop(press.prop);
    } else if (!this.enabled) {
      // En el menú, tocar el mantel sin arrastrarlo no hace nada.
      if (press.box >= 0 && this.#pick().box === press.box) this.actions.dress(board.boxes.front);
    } else if (board.held) {
      // Un envión corto alcanza: cuenta hacia dónde iba, no sólo dónde se soltó.
      const reach = this.#hand[0] + this.#velocity[0] * 0.09;
      const side: Side = reach < 0 ? 0 : 1;
      const slow = Math.hypot(this.#velocity[0], this.#velocity[2]) < 40;
      const overTray = slow && board.over(this.#hand[0], this.#hand[2]);
      const overBox = overTray || (slow && this.#pick().box >= 0);
      const body = board.drop()!;
      if (from === null) {
        if (overBox) board.returnHeld(body);
        else this.actions.add(side, body);
      } else if (overBox) this.actions.remove(from, overTray);
      else if (side !== from) this.actions.transfer(from, body);
      else board.returnHeld(body);
    } else {
      const now = this.#pick();
      if (press.box >= 0) {
        if (now.box === press.box) {
          if (this.actions.scenic) this.actions.dress(press.box === 1 ? 1 : 0);
          else if (press.box >= 2) this.actions.askSide();
          else this.actions.add(press.box as Side);
        }
      } else if (now.box < 0 && !now.prop && now.side === press.side) this.actions.add(press.side);
    }
    if (!this.#pointer.fine) this.#pointer.inside = false;
    this.refresh();
  }

  #sway(): void {
    const { camera, reducedMotion } = this.stage;
    if (reducedMotion || !this.#pointer.fine || this.turning) return;
    for (const { shown } of [this.stage.board.boxes.home, this.stage.props.all.mazo]) shown.watch(this.#pointer.nx, this.#pointer.ny);
    const amount = this.enabled ? 0.012 : 0.03;
    camera.swayX.target = this.#pointer.nx * amount;
    camera.swayY.target = this.#pointer.ny * -amount * 0.6;
  }

  /** Luz de la mitad señalada, marca del próximo fósforo, caja que se entreabre y cursor. */
  #look(): void {
    const { board, hover, ghost, canvas, props } = this.stage;
    const { inside, fine } = this.#pointer;
    const live = this.enabled && !this.actions.locked;
    let side: Side | null = null;
    let box = -1;
    let body: Body | undefined;
    let prop: PropId | null = null;
    let cursor = "";
    const over = !this.turning && !this.#tug && !this.#turn && !this.#carry && !board.held && (this.#press || (inside && fine)) ? (this.#press ?? this.#pick()) : null;
    if (this.turning) cursor = "grabbing";
    else if (this.#turn) cursor = "ew-resize";
    else if (this.#tug || this.#carry) cursor = "grabbing";
    else if (over?.prop) {
      prop = over.prop;
      if (NAMES[prop]) cursor = "pointer";
    } else if (!this.enabled) {
      if (over && over.box >= 0) [box, cursor] = [over.box, "pointer"];
      else if (over && (over.cloth >= 0 || this.actions.orbit)) cursor = "grab";
    } else if (live && board.held) {
      side = this.stage.camera.onPlane(this.#pointer.nx, this.#pointer.ny, HAND)[0] < 0 ? 0 : 1;
      cursor = "grabbing";
    } else if (live && over) {
      const at = over;
      box = at.box;
      body = at.body;
      if (box < 0) side = at.side;
      else if (box < 2) side = box as Side;
      cursor = box >= 0 || body || at.cloth >= 0 ? "grab" : "pointer";
    }
    for (const s of [0, 1] as const) {
      hover[s].target = s === side ? (this.#press && !board.held ? 1.5 : 1) : 0;
      ghost[s].target = s === side && !body && (board.held || fine) ? 1 : 0;
      this.stage.ghostAt[s] = board.next(s);
    }
    board.boxes.attention(box, box < 0 ? 0 : this.#press ? 2 : 1);
    board.hover(body);
    props.attention(prop, !!this.#press);
    const name = prop ? NAMES[prop] : box >= 0 && this.actions.scenic ? "Estética" : null;
    const [bx, , bz] = box >= 0 ? board.boxes.all[box].origin : [0, 0, 0];
    if (((this.#tug && !this.#turn) || (this.#carry && !this.#turning)) && fine) {
      const [x, , z] = this.stage.camera.onPlane(this.#pointer.nx, this.#pointer.ny, 0);
      this.pointed = { name: this.#tug ? "R lo gira, D lo saca" : "Con la R, gira", at: [x, 2, z] };
    } else this.pointed = name ? { name, at: prop ? props.above(prop) : [bx, board.boxes.all[box].size.height + 1, bz] } : null;
    canvas.style.cursor = cursor;
    this.stage.wake();
  }
}
