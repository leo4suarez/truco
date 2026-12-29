// El listón con el nombre: una cinta de verdad, arqueada, que se dobla por debajo en las puntas
// y deja ver el reverso dorado. Se reconstruye en la CPU mientras se desenrolla.

import type { Gpu, Texture } from "vgpu";
import { BACK, FIRST, HIGH, MARGIN, MAX_HALF, SECOND, UNDER, bandLift, halfFor } from "./band.ts";
import { buildMips, mippedTexture, upload } from "./gpu.ts";
import type { NameSpot } from "./layout.ts";
import { Spring, add, clamp, cross, lerp, normalize, scale, sub, type V3 } from "./math.ts";
import { fitCaps } from "./lettering.ts";

export const RIBBON_STRIDE = 9; // posición, normal, largo y ancho sobre la cinta, distancia a la punta
export const BAND = 2.7;
/** Largo de cinta que cubre la textura del nombre. */
export const TEXT_SPAN = 16;
const TEXTURE = [2560, 432] as const;
const RADIUS = 11.5;

const MAIN = 26;
const FOLD = 7;
const MIDDLE = 3;
const TAIL = 14;
const ACROSS = 6;
const SECTIONS = MAIN + FOLD + MIDDLE + FOLD + TAIL;
export const RIBBON_VERTICES = 2 * (SECTIONS + 1) * (ACROSS + 1);

export function ribbonIndices(): Uint32Array<ArrayBuffer> {
  const out: number[] = [];
  const row = ACROSS + 1;
  for (let half = 0; half < 2; half++) {
    const base = half * (SECTIONS + 1) * row;
    for (let i = 0; i < SECTIONS; i++)
      for (let j = 0; j < ACROSS; j++) {
        const a = base + i * row + j;
        out.push(a, a + 1, a + row + 1, a, a + row + 1, a + row);
      }
  }
  return new Uint32Array(out);
}

export class Ribbon {
  readonly texture: Texture;
  /** 0 enrollado, 1 abierto. */
  readonly unroll = new Spring(0, 0.72);
  readonly #x = new Spring(0, 0.6);
  readonly #z = new Spring(0, 0.6);
  readonly #scale = new Spring(1, 0.6);
  readonly #half = new Spring(4, 0.4);
  #canvas = document.createElement("canvas");
  #name = "";
  #dirty = true;
  #data = new Float32Array(RIBBON_VERTICES * RIBBON_STRIDE);

  constructor(private gpu: Gpu, label: string) {
    [this.#canvas.width, this.#canvas.height] = TEXTURE;
    this.texture = mippedTexture(gpu, TEXTURE, label);
  }

  get half(): number {
    return this.#half.value;
  }

  /** Medio ancho sobre la mesa, con las colas. */
  get reach(): number {
    return (this.#half.value + 1.6) * this.#scale.value;
  }

  get visible(): boolean {
    return this.unroll.value > 0.02;
  }

  set(name: string, spot: NameSpot, instant = false): void {
    this.#x.target = spot.x;
    this.#z.target = spot.z;
    this.#scale.target = spot.scale;
    if (name !== this.#name) {
      this.#name = name;
      this.#half.target = this.#draw(name);
    }
    if (instant || !this.visible) for (const s of [this.#x, this.#z, this.#scale, this.#half]) s.snap(s.target);
    this.#dirty = true;
  }

  /** `waits`: todavía no es momento de desenrollarse. */
  step(dt: number, waits = false): boolean {
    const springs = [this.unroll, this.#x, this.#z, this.#scale, this.#half];
    // Se enrolla más rápido de lo que se abre: no tiene que quedar en el camino de lo que cruza la mesa.
    this.unroll.response = this.unroll.target ? 0.72 : 0.34;
    const moving = springs.some((s) => !s.settled(1e-3));
    if (moving) this.#dirty = true;
    for (const s of springs) if (!(waits && s === this.unroll && s.target > s.value)) s.step(dt);
    return moving;
  }

  /** Vértices nuevos si algo cambió. */
  take(): Float32Array<ArrayBuffer> | null {
    if (!this.#dirty) return null;
    this.#dirty = false;
    this.#build();
    return this.#data;
  }

  /** Escribe el nombre y devuelve cuánta cinta hace falta a cada lado del centro. */
  #draw(name: string): number {
    const ctx = this.#canvas.getContext("2d")!;
    const [w, h] = TEXTURE;
    const unit = w / TEXT_SPAN;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#fff";
    const text = name.toLocaleUpperCase("es-AR");
    const width = fitCaps(ctx, text, h * 0.41, (MAX_HALF - MARGIN) * 2 * unit);
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(text, w / 2 + parseFloat(ctx.letterSpacing) / 2, h * 0.705);
    ctx.letterSpacing = "0px";
    upload(this.gpu, this.#canvas, this.texture);
    buildMips(this.gpu, this.texture);
    return halfFor(width / unit);
  }

  #build(): void {
    const k = clamp(this.unroll.value, 0, 1.06);
    const size = this.#scale.value * Math.min(1, k * 4);
    const half = lerp(0.35, this.#half.value, k);
    const end = half / RADIUS;
    const place: V3 = [this.#x.value, 0, this.#z.value];
    let at = 0;

    for (const side of [1, -1]) {
      // Línea central: posición, hacia arriba de la letra, y largo recorrido.
      const points: V3[] = [];
      const outs: V3[] = [];
      const lengths: number[] = [];
      const push = (p: V3, out: V3, length: number) => {
        points.push(p);
        outs.push(out);
        lengths.push(length);
      };
      for (let i = 0; i <= MAIN; i++) {
        const a = (end * i) / MAIN;
        const lift = bandLift(i / MAIN, half) + 0.05 * (1 - Math.cos(a * 11));
        push([side * RADIUS * Math.sin(a), i === MAIN ? HIGH : lift, RADIUS * (1 - Math.cos(a))], [side * Math.sin(a), 0, -Math.cos(a)], RADIUS * a);
      }
      const tip = points[MAIN];
      const out = outs[MAIN];
      const along: V3 = [side * Math.cos(end), 0, Math.sin(end)];
      const from = (forward: number, y: number, down: number): V3 => add([tip[0], y, tip[2]], add(scale(along, forward), scale(out, -down)));
      const shift = BAND * 0.4;
      const [back, r1, r2, under] = [BACK, FIRST, SECOND, UNDER];
      let length = half;
      for (let i = 1; i <= FOLD; i++) {
        const t = (i / FOLD) * Math.PI;
        push(from(Math.sin(t) * r1, HIGH - r1 * (1 - Math.cos(t)), shift * 0.12 * (i / FOLD)), out, length + r1 * t);
      }
      length += r1 * Math.PI;
      for (let i = 1; i <= MIDDLE; i++) {
        const t = i / MIDDLE;
        push(from(-back * t, under, shift * lerp(0.12, 0.9, t)), out, length + back * t);
      }
      length += back;
      for (let i = 1; i <= FOLD; i++) {
        const t = (i / FOLD) * Math.PI;
        push(from(-back - Math.sin(t) * r2, under - r2 * (1 - Math.cos(t)), shift * lerp(0.9, 1, i / FOLD)), out, length + r2 * t);
      }
      length += r2 * Math.PI;
      const low = under - r2 * 2;
      const tail = back + 1.75;
      for (let i = 1; i <= TAIL; i++) {
        const t = i / TAIL;
        // La punta se levanta un poco y vuelve a apoyar.
        const y = Math.max(0.07, low * (1 - t) + 0.34 * Math.sin(t * Math.PI * 1.25) ** 2 + 0.07);
        push(from(-back + tail * t, y, shift + 0.18 * t * t), out, length + tail * t);
      }
      length += tail;

      for (let i = 0; i <= SECTIONS; i++) {
        // En el centro las dos mitades comparten tangente: así no se nota la unión.
        const t: V3 = i === 0 ? [side, 0, 0] : normalize(sub(points[Math.min(SECTIONS, i + 1)], points[i - 1]));
        const n = normalize(side === 1 ? cross(t, outs[i]) : cross(outs[i], t));
        for (let j = 0; j <= ACROSS; j++) {
          const v = j / ACROSS;
          const p = add(points[i], scale(outs[i], (0.5 - v) * BAND));
          // Apenas abombada a lo ancho.
          const crown = i <= MAIN ? 0.08 * Math.sin(v * Math.PI) : 0;
          const w = add(place, scale([p[0], p[1] + crown, p[2]], size));
          const tilt = i <= MAIN ? add(n, scale(outs[i], -0.09 * Math.cos(v * Math.PI) * -1)) : n;
          this.#data.set([...w, ...normalize(tilt), side * lengths[i], v, length - lengths[i]], at);
          at += RIBBON_STRIDE;
        }
      }
    }
  }
}
