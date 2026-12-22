// Llamas, chispas y humo a partir de los fósforos que se están quemando.

import type { Body } from "./board.ts";
import { MATCH_LENGTH as L } from "./layout.ts";
import { Board } from "./board.ts";
import { add, clamp, normalize, rotate, smooth, type V3 } from "./math.ts";

export const MAX_PUFFS = 320;
export const PUFF_FLOATS = 12;

interface Spark {
  team: number;
  pos: V3;
  vel: V3;
  life: number;
  span: number;
}

interface Smoke {
  pos: V3;
  life: number;
  span: number;
  size: number;
  seed: number;
}

export class Fire {
  readonly lights: [number, number, number, number][] = Array.from({ length: 6 }, () => [0, -10, 0, 0]);
  readonly data = new Float32Array(MAX_PUFFS * PUFF_FLOATS);
  count = 0;
  /** Cuánto fuego hay en la mesa, de 0 a 1: baja la luz de la ventana y mueve el sonido. */
  heat = 0;
  #sparks: Spark[] = [];
  #smoke: Smoke[] = [];
  #levels = new Float32Array(6);
  #time = 0;

  step(dt: number, bodies: readonly Body[], cameraUp: V3, calm: boolean): boolean {
    this.#time += dt;
    this.count = 0;
    // Desde arriba una llama vertical se vería de punta: se inclina hacia la parte alta de la pantalla.
    const axis = normalize(add([0, 0.75, 0], cameraUp));
    const sums = Array.from({ length: 6 }, () => ({ x: 0, y: 0, z: 0, w: 0 }));
    let total = 0;

    for (const b of bodies) {
      if (b.burnTo < b.burn || b.burn <= 0 || b.burn >= 1 || b.mode === "returning") continue;
      const q = Board.quat(b);
      const front = 1 - b.burn * 1.06;
      const at = (t: number): V3 => add(b.pos, rotate(q, [(t - 0.5) * L, 0, 0]));
      const flare = smooth(0, 0.02, b.burn) * (1 + 0.9 * Math.exp(-(((b.burn - 0.07) / 0.05) ** 2)));
      const fade = smooth(1, 0.9, b.burn);
      const breathe = 0.86 + 0.14 * Math.sin(this.#time * 9 + b.seed * 40);
      const power = flare * fade * breathe;
      const tip = at(clamp(front + 0.015));
      this.#push(tip, 0, 0.62 * (0.75 + 0.25 * power), 2.35 * power, power, b.seed + 0.1, axis, b.team);
      this.#push(at(clamp(front + 0.075)), 0, 0.42, 1.45 * power, power * 0.8, b.seed * 3.1 + 0.37, axis, b.team);
      if (b.burn > 0.1) this.#push(at(clamp(front + 0.15)), 0, 0.3, 0.9 * power, power * 0.5, b.seed * 5.7 + 0.71, axis, b.team);

      const cluster = b.team * 3 + Math.floor((b.index % 15) / 5);
      const s = sums[cluster];
      s.x += tip[0] * power;
      s.y += 1.1 * power;
      s.z += (tip[2] - 0.4) * power;
      s.w += power;
      total += power;

      if (!calm && Math.random() < dt * (b.burn < 0.12 ? 26 : 3.2)) this.#spark(tip, b.burn < 0.12 ? 1.5 : 0.8, b.team);
      if (Math.random() < dt * 1.1) this.#smoke.push({ pos: tip, life: 0, span: 1.8 + Math.random(), size: 0.8 + Math.random() * 0.7, seed: Math.random() * 10 });
    }

    let active = total > 0;
    for (let i = 0; i < 6; i++) {
      const s = sums[i];
      const flicker = 0.84 + 0.1 * Math.sin(this.#time * 13.7 + i * 2) + 0.08 * Math.sin(this.#time * 31 + i * 5);
      const goal = s.w > 0 ? Math.min(s.w, 9) * 1.5 * flicker : 0;
      this.#levels[i] += (goal - this.#levels[i]) * Math.min(1, dt * 14);
      if (s.w > 0) this.lights[i] = [s.x / s.w, s.y / s.w, s.z / s.w, this.#levels[i]];
      else this.lights[i][3] = this.#levels[i] < 0.004 ? 0 : this.#levels[i];
      if (this.lights[i][3] > 0) active = true;
    }
    this.heat += (clamp(total / 9) - this.heat) * Math.min(1, dt * 3.2);
    if (this.heat > 0.004) active = true;
    else this.heat = 0;

    this.#sparks = this.#sparks.filter((s) => (s.life += dt) < s.span);
    for (const s of this.#sparks) {
      s.vel = [s.vel[0] * (1 - dt * 1.5), s.vel[1] - dt * 7, s.vel[2] * (1 - dt * 1.5)];
      s.pos = add(s.pos, [s.vel[0] * dt, s.vel[1] * dt, s.vel[2] * dt]);
      const k = 1 - s.life / s.span;
      this.#push(s.pos, 1, 0.05, 0.13 + Math.hypot(...s.vel) * 0.016, k, 0, normalize(add(s.vel, [0.001, 0.001, 0])), s.team);
    }
    this.#smoke = this.#smoke.filter((s) => (s.life += dt) < s.span);
    for (const s of this.#smoke) {
      const k = s.life / s.span;
      this.#push(add(s.pos, [0, 0.6 + k * 1.8, 0]), 2, s.size * (0.8 + k), s.size * (3 + 3.4 * k), 0.15 * Math.sin(k * Math.PI), s.seed, axis);
    }
    return active || this.#sparks.length > 0 || this.#smoke.length > 0;
  }

  /** Penacho corto al deshacerse la ceniza o al encender. */
  #spark(from: V3, force: number, team: number): void {
    if (this.#sparks.length > 110) return;
    const a = Math.random() * Math.PI * 2;
    const v = (2 + Math.random() * 5) * force;
    this.#sparks.push({ pos: [...from], vel: [Math.cos(a) * v, 2 + Math.random() * 5 * force, Math.sin(a) * v - 1.5], life: 0, span: 0.35 + Math.random() * 0.65, team });
  }

  #push(p: V3, kind: number, w: number, h: number, power: number, seed: number, axis: V3, team = 0): void {
    if (this.count >= MAX_PUFFS) return;
    this.data.set([...p, kind, w, h, power, seed, ...axis, team], this.count++ * PUFF_FLOATS);
  }
}
