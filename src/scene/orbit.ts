// Girar la escena alrededor de la mesa. Va pegada a la mano, sigue de largo al soltarla y en los bordes se estira en vez de chocar.

import { Spring, clamp } from "./math.ts";

export interface Reach {
  /** Cuánto para cada costado, en radianes. */
  side: number;
  /** Altura más baja y más alta de la cámara, en radianes sobre la mesa. */
  low: number;
  high: number;
  /** Cuánto se puede acercar y alejar, como exponente: 0,7 es el doble de cerca. */
  near: number;
  far: number;
}

/** Lo más al costado que puede mirar un borde de la pantalla: hasta ahí hay casa. Más allá, la puerta y lo que queda detrás de quien mira. */
const WIDEST = 0.96;

/**
 * Cuánto se puede girar el living desde el plano inicial: lo que deja ver sólo lo que está hecho. Con la ventana
 * más ancha ya entra más de costado, así que gira menos. `fov` es la apertura vertical del encuadre.
 */
export function livingReach(aspect: number, fov: number): Reach {
  const half = Math.atan(Math.tan(fov / 2) * aspect);
  return { side: clamp(WIDEST - half, 0.1, 0.34), low: 0.04, high: 0.32, near: 0.36, far: 0 };
}

/** Cuánto más allá del borde se puede estirar. */
const GIVE = 0.05;
/** Segundos de envión que se suman al soltar. */
const GLIDE = 0.22;

/** Pasado el borde, cada centímetro de la mano mueve menos. */
export function stretch(v: number, low: number, high: number): number {
  const over = v > high ? v - high : v < low ? v - low : 0;
  return clamp(v, low, high) + Math.sign(over) * GIVE * (1 - 1 / ((Math.abs(over) * 0.55) / GIVE + 1));
}

export class Orbit {
  readonly x = new Spring(0, 0.5);
  readonly y = new Spring(0, 0.5);
  readonly zoom = new Spring(0, 0.4);
  held = false;
  /** Lo que la mano pidió, sin el freno del borde. */
  #want = { x: 0, y: 0, zoom: 0 };
  #speed = { x: 0, y: 0 };

  /** La mano la agarra donde esté, aunque venga patinando. */
  grab(): void {
    this.held = true;
    this.#want = { x: this.x.value, y: this.y.value, zoom: this.zoom.value };
    this.#speed = { x: 0, y: 0 };
    for (const s of [this.x, this.y, this.zoom]) s.snap(s.value);
  }

  /** `base` es la altura del encuadre; `width`, los píxeles que cruza la mano de lado a lado. */
  drag(dx: number, dy: number, dt: number, base: number, width: number, reach: Reach): void {
    const turn = 2.2 / clamp(width, 340, 1200);
    const want = this.#want;
    want.x -= dx * turn;
    want.y += dy * turn * 0.8;
    const k = 1 - Math.exp(-dt * 26);
    const next = { x: stretch(want.x, -reach.side, reach.side), y: stretch(want.y, reach.low - base, reach.high - base) };
    for (const axis of ["x", "y"] as const) {
      this.#speed[axis] += ((next[axis] - this[axis].value) / Math.max(dt, 1 / 240) - this.#speed[axis]) * k;
      this[axis].snap(next[axis]);
    }
  }

  /** Dos dedos o la rueda: `by` positivo acerca. */
  closer(by: number, reach: Reach): void {
    if (this.held) {
      this.#want.zoom += by;
      this.zoom.snap(stretch(this.#want.zoom, -reach.far, reach.near));
    } else this.zoom.target = clamp(this.zoom.target + by, -reach.far, reach.near);
  }

  /** Al soltarla sigue hasta donde la llevaba el envión, sin pasarse del borde. `still` es el tiempo que la mano estuvo quieta. */
  release(base: number, reach: Reach, still: number, calm: boolean): void {
    if (!this.held) return;
    this.held = false;
    const keep = calm || still > 0.09 ? 0 : 1;
    const go = (s: Spring, speed: number, low: number, high: number) => {
      s.velocity = speed * keep;
      s.target = clamp(s.value + speed * keep * GLIDE, low, high);
      s.response = keep ? 0.62 : 0.4;
    };
    go(this.x, this.#speed.x, -reach.side, reach.side);
    go(this.y, this.#speed.y, reach.low - base, reach.high - base);
    this.zoom.target = clamp(this.zoom.value, -reach.far, reach.near);
  }

  /** De vuelta al encuadre de siempre. */
  home(response: number): void {
    this.held = false;
    for (const s of [this.x, this.y, this.zoom]) {
      s.target = 0;
      s.response = response || 0.4;
      if (response === 0) s.snap(0);
    }
  }

  get turned(): boolean {
    return this.held || [this.x, this.y].some((s) => Math.abs(s.value) + Math.abs(s.target) > 1e-3);
  }

  step(dt: number): boolean {
    if (this.held) return true;
    const springs = [this.x, this.y, this.zoom];
    for (const s of springs) s.step(dt);
    return springs.some((s) => !s.settled(4e-4));
  }
}
