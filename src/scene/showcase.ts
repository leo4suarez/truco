// Lo que se levanta de la mesa para mostrarse: flota frente a quien mira, sigue apenas al puntero y se mece.
// Lo usan la caja de fósforos y el mazo mientras se los elige en Estética.

import { Spring, clamp, euler, lerp, mulQ, rotate, slerp, turnX, type Quat, type V3 } from "./math.ts";

export class Showcase {
  /** 0 apoyado en la mesa, 1 en el aire. */
  readonly lift = new Spring(0, 0.7, 0.86);
  /** Para dónde se lo mira mientras flota. */
  readonly look = [new Spring(0, 0.6), new Spring(0, 0.6)] as const;
  /** Dónde flota. */
  aloft: V3 = [0, 8, 10];
  still = false;
  #time = 0;

  /** Lo levanta hasta ese lugar, o lo vuelve a apoyar. */
  show(at: V3 | null, still = false): void {
    this.still = still;
    if (at) this.aloft = at;
    this.lift.target = at ? 1 : 0;
  }

  /** Hacia dónde está el puntero, de −1 a 1. */
  watch(x: number, y: number): void {
    this.look[0].target = x;
    this.look[1].target = y;
  }

  get floating(): boolean {
    return this.lift.target > 0 || this.lift.value > 0.01;
  }

  /** Devuelve si sigue en movimiento. */
  step(dt: number): boolean {
    const floats = this.lift.value > 0.01 && !this.still;
    this.#time = floats ? this.#time + dt : 0;
    const springs = [this.lift, ...this.look];
    for (const s of springs) s.step(dt);
    return floats || springs.some((s) => !s.settled());
  }

  /** De frente a quien mira, con lo de arriba hacia arriba, y un vaivén lento para que se le vean los costados. `turn` endereza lo que se lee de costado; `tilt`, cuánto se inclina. */
  quat(table: Quat, turn = 0, tilt = 1.08): Quat {
    const k = clamp(this.lift.value);
    if (k <= 0) return table;
    const sway = Math.sin(this.#time * 0.7) * 0.2 + this.look[0].value * 0.45;
    const shown = mulQ(euler(sway, 0, 0), mulQ(turnX(tilt - this.look[1].value * 0.3), euler(turn, 0, 0)));
    return slerp(table, shown, k);
  }

  /** `middle`: el centro de la cosa contado desde donde se apoya, que es lo que tiene que quedar en su lugar. */
  origin(table: V3, quat: Quat, middle: V3): V3 {
    const k = this.lift.value;
    if (k <= 0) return table;
    const off = rotate(quat, middle);
    const bob = this.still ? 0 : Math.sin(this.#time * 1.15) * 0.1;
    return table.map((v, i) => lerp(v, this.aloft[i] - off[i] + (i === 1 ? bob : 0), k)) as V3;
  }
}
