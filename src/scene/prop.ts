// Un objeto apoyado en la mesa: va a su lugar con resortes, y se lo puede levantar y llevar a otro lado.

import type { Movable } from "./boxes.ts";
import type { P } from "./cloth.ts";
import { BACKSTAGE, type Spot } from "./layout.ts";
import { Spring, euler, nearestAngle, smooth, type Quat, type V3 } from "./math.ts";

/** Cuánto se levanta para moverla. */
const RAISE = 1.3;
/** A cuántos centímetros de su lugar ya viaja levantado, o recién se empieza a apoyar. */
const LANDING = 4;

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
  /** Segundos desde que se fue de la escena, o `null` si está. */
  #left: number | null = null;
  /** Desde dónde se fue o adónde está llegando: ahí se lo apoya. */
  #landing: Spot | null = null;
  readonly #hop: number;
  /** Todavía no se movió de donde entra. */
  #ready = false;

  /** `hop`: lo que lo levanta la mano al entrarlo o sacarlo, para pasar por encima de lo demás. */
  constructor(at: Spot, hop = 0) {
    this.#rest = at;
    this.#hop = hop;
    this.x = new Spring(at.x, 0.7, 1);
    this.y = new Spring(at.y, 0.5, 1);
    this.z = new Spring(at.z, 0.7, 1);
    this.yaw = new Spring(at.yaw, 0.7, 1);
  }

  /** Guardado donde no se lo ve. */
  get parked(): boolean {
    return this.#left !== null && this.z.value === BACKSTAGE;
  }

  /** Sale de la escena por ahí. */
  leave({ x, z }: { x: number; z: number }, response: number): void {
    if (this.parked) return;
    this.#ready = false;
    if (this.#left === null) {
      this.#left = 0;
      this.#landing ??= { ...this.#rest, x: this.x.value, z: this.z.value };
    }
    this.held = false;
    this.x.target = x;
    this.z.target = z;
    this.y.target = 0;
    for (const s of this.springs) s.response = response || s.response;
    if (response === 0) this.#park();
  }

  #park(): void {
    this.#left = Infinity;
    this.#landing = null;
    this.z.snap(BACKSTAGE);
  }

  /** `waits`: lo que está por entrar espera un momento más. */
  step(dt: number, waits = false): boolean {
    if (waits && this.#ready) return true;
    this.#ready = false;
    for (const s of [...this.springs, this.glow]) s.step(dt);
    const there = this.x.settled(0.02) && this.z.settled(0.02);
    if (this.#left === null) {
      if (there) this.#landing = null;
    } else if (!this.parked) {
      this.#left += dt;
      if (this.x.settled(0.5) && this.z.settled(0.5)) this.#park();
      return true;
    }
    return [...this.springs, this.glow].some((s) => !s.settled(2e-3));
  }

  /** `from` es por dónde entra, si no estaba. */
  place(at: Spot, response: number, from?: { x: number; z: number }): void {
    if (this.parked && from) {
      const turned = Math.sign(from.x - at.x) * -0.35;
      [this.x, this.y, this.z, this.yaw].forEach((s, i) => s.snap([from.x, at.y, from.z, at.yaw + turned][i]));
      this.#landing = at;
      this.#ready = response > 0;
    } else if (this.#landing) this.#landing = at;
    this.#left = null;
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
    const { x, z } = this.#landing ?? { x: this.x.value, z: this.z.value };
    const far = Math.hypot(this.x.value - x, this.z.value - z);
    return [this.x.value, this.y.value + this.#hop * smooth(0, LANDING, far), this.z.value];
  }

  get quat(): Quat {
    return euler(this.yaw.value, 0, 0);
  }
}
