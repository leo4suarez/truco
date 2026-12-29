// El cuadro de la partida ganada: la hoja de la libreta con los nombres, enmarcada y colgada en la
// pared del bar, más arriba de todo lo demás. El resultado se escribe con lapicera cuando la cámara llega.

import type { Side } from "../app/rules.ts";
import { PAGE } from "./cover.ts";
import { handWrite } from "./handwriting.ts";
import { Spring, clamp, type V3 } from "./math.ts";
import { BACK } from "./wall.ts";

/** Lo que ocupan el paño, el filete y la varilla del marco. */
export const TROPHY = { mat: 0.75, lip: 0.14, rail: 0.75 };
/** Dónde cuelga en el bar: el centro, arriba de los cuadros que se pueden mover. */
export const BAR_NAIL: V3 = [0, 30, BACK + 0.4];
/** Medio ancho y medio alto, con el marco. */
export const TROPHY_HALF = [PAGE.width, PAGE.height].map((v) => v / 2 + TROPHY.mat + TROPHY.lip + TROPHY.rail) as [number, number];
/** Lo que sobresale la lámpara por arriba del marco. */
export const TROPHY_LAMP = 2.3;

export interface Result {
  names: readonly [string, string];
  scores: readonly [number, number];
  winner: Side;
  /** "Ganaron Los Pibes", en verbo y nombre. */
  verb: string;
  /** Cuántas ganó cada uno, si ya jugaron otra. */
  series: readonly [number, number] | null;
  date: string;
}

/** Segundos desde que se cuelga: se endereza, se prende la lámpara y se escribe. */
const SETTLE = 0.45;
const LIGHT = 0.5;
const WRITE = [1.05, 3.1] as const;

export class Trophy {
  /** El centro del cuadro, en la pared del ambiente en el que se está. */
  at: V3 = BAR_NAIL;
  /** Cuánto está torcido, en radianes, alrededor del clavo. */
  readonly tilt = new Spring(0, 1.05, 0.2);
  readonly lamp = new Spring(0, 0.4);
  /** 1: la cámara mira para acá. */
  readonly gaze = new Spring(0, 0.8);
  #clock = Infinity;
  #up = false;

  hang(still: boolean): void {
    this.#up = true;
    this.#clock = still ? Infinity : 0;
    this.gaze.target = 1;
    if (still) {
      this.tilt.snap(0);
      this.lamp.target = 1;
    } else {
      this.tilt.snap(-0.085);
      this.lamp.snap(0);
    }
  }

  /** La cámara se va: queda colgado hasta que nadie lo ve. */
  down(): void {
    this.#up = false;
    this.#clock = Infinity;
    this.gaze.target = this.lamp.target = this.tilt.target = 0;
  }

  get shown(): boolean {
    return this.#up || this.gaze.value > 0.01;
  }

  /** De 0 a 1, cuánto del resultado está escrito. */
  get written(): number {
    return clamp((this.#clock - WRITE[0]) / (WRITE[1] - WRITE[0]));
  }

  step(dt: number): boolean {
    const springs = [this.lamp, this.gaze];
    if (this.#clock < Infinity) {
      // Un cuadro largo, como el primero después de pintar la hoja, no se come el movimiento.
      this.#clock += Math.min(dt, 0.05);
      if (this.#clock > LIGHT) this.lamp.target = 1;
      if (this.#clock > WRITE[1] + 0.1) this.#clock = Infinity;
    }
    if (this.#clock > SETTLE) {
      this.tilt.target = 0;
      springs.push(this.tilt);
    }
    for (const s of springs) s.step(dt);
    return this.#clock < Infinity || springs.some((s) => !s.settled(1e-3));
  }
}

// ------------------------------------------------------------------ la hoja

const PEN = '400 100px "Gochi Hand", "Cabin Variable", cursive';
export const inkFont = (text: string) => document.fonts.load(PEN, text);

type Ctx = CanvasRenderingContext2D;

/** Un nombre largo, en dos renglones lo más parejos posible. */
function halves(name: string): string[] {
  const words = name.split(" ");
  const cuts = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(" "), words.slice(i + 1).join(" ")]);
  const longest = (lines: string[]) => Math.max(...lines.map((line) => line.length));
  return cuts.reduce((best, cut) => (longest(cut) < longest(best) ? cut : best), [name]);
}

/** El óvalo a mano, en un cuadro de 120 × 60: el mismo que encierra lo elegido en la libreta. */
const LOOP = "M84 7C52-1 12 5 6 27c-5 20 24 29 56 28 31-1 54-10 53-28C114 9 78 3 40 8";

/**
 * Sólo la tinta: el papel lo dibuja la placa. Rojo y verde son cuánta hay de azul y de roja;
 * azul y alfa, en qué momento se escribe cada una, de 0 a 1. `density`: píxeles por centímetro.
 */
export function paintResult({ names, scores, winner, verb, series, date }: Result, density: number): ImageData {
  const [w, h] = [Math.round(PAGE.width * density), Math.round(PAGE.height * density)];
  const layer = (): Ctx => {
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [w, h];
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.scale(density, density);
    ctx.globalCompositeOperation = "lighter";
    return ctx;
  };
  const [ink, when] = [layer(), layer()];
  const BLUE = "#f00";
  const RED = "#0f0";
  ink.fillStyle = ink.strokeStyle = BLUE;
  ink.lineCap = ink.lineJoin = "round";
  /** Lo que hay en ese recuadro se escribe de izquierda a derecha entre `from` y `to`. */
  const timed = (x: number, y: number, wide: number, tall: number, from: number, to: number) => {
    const sweep = when.createLinearGradient(x, y, x + wide, y + tall * 0.12);
    sweep.addColorStop(0, `rgb(${Math.round(from * 255)} 0 0)`);
    sweep.addColorStop(1, `rgb(${Math.round(to * 255)} 0 0)`);
    when.fillStyle = sweep;
    when.fillRect(x, y, wide, tall);
  };
  /** Deja puesto el tamaño más grande, hasta `size`, con el que `text` entra en `room`. */
  const fit = (text: string, size: number, room: number): number => {
    ink.font = PEN;
    const wide = ink.measureText(text).width / 100;
    const fits = Math.min(size, room / wide);
    ink.font = PEN.replace("100px", `${fits}px`);
    return fits;
  };
  const write = (text: string, x: number, y: number, lean = -0.012) => {
    ink.save();
    ink.translate(x, y);
    ink.rotate(lean);
    ink.fillText(text, 0, 0);
    ink.restore();
  };

  fit(date, 0.72, 4.6);
  ink.textAlign = "right";
  write(date, 8.95, 1.79);
  ink.textAlign = "left";
  const rows = [5.0, 7.4] as const;
  const turns = [[0.02, 0.2], [0.25, 0.43]] as const;
  names.forEach((name, i) => {
    const lines = fit(name, 1.35, 4.8) < 0.9 ? halves(name) : [name];
    const size = Math.min(...lines.map((line) => fit(line, lines.length > 1 ? 0.95 : 1.35, 4.8)));
    ink.font = PEN.replace("100px", `${size}px`);
    lines.forEach((line, k) => write(line, 1.1, rows[i] - (lines.length - 1 - k) * 0.88));
    handWrite(ink, `${scores[i]}`, 7.55, rows[i] - 1.36, 1.4, 0.125);
    timed(6.1, rows[i] - 1.75, 3, 2.1, turns[i][0], turns[i][1]);
  });

  // El tanto del que ganó, encerrado en rojo.
  const [cx, cy] = [7.55, rows[winner] - 0.65];
  const [loopW, loopH] = [3, 2.3];
  ink.save();
  ink.strokeStyle = RED;
  ink.translate(cx - loopW / 2, cy - loopH / 2);
  ink.scale(loopW / 120, loopH / 60);
  ink.beginPath();
  const loop = new Path2D(LOOP);
  // El grosor no se estira con el óvalo.
  const flat = new Path2D();
  flat.addPath(loop, new DOMMatrix([loopW / 120, 0, 0, loopH / 60, 0, 0]));
  ink.scale(120 / loopW, 60 / loopH);
  ink.lineWidth = 0.085;
  ink.stroke(flat);
  ink.restore();
  // Da la vuelta al revés de las agujas, desde arriba a la derecha.
  const around = when.createConicGradient(Math.atan2(-23 * loopH / 60, 24 * loopW / 120), cx, cy);
  around.addColorStop(0, `rgb(0 ${Math.round(0.64 * 255)} 0)`);
  around.addColorStop(1, `rgb(0 ${Math.round(0.49 * 255)} 0)`);
  when.fillStyle = around;
  when.fillRect(cx - 2, cy - 1.6, 4, 3.2);

  // El grito: en un renglón si entra con ganas, si no en dos.
  const cry = `¡${verb} ${names[winner]}!`;
  if (fit(cry, 1.55, 7.6) > 1.05) {
    write(cry, 1.1, 10.6, -0.025);
    timed(0.9, 9, 8.4, 2.3, 0.68, 0.94);
  } else {
    fit(`¡${verb}`, 1.2, 7.6);
    write(`¡${verb}`, 1.1, 9.8, -0.02);
    timed(0.9, 8.7, 8.4, 1.45, 0.68, 0.79);
    fit(`${names[winner]}!`, 1.4, 7.6);
    write(`${names[winner]}!`, 1.1, 11.4, -0.02);
    timed(0.9, 10.15, 8.4, 1.75, 0.8, 0.94);
  }
  if (series) {
    fit("Serie: 00 a 00", 0.72, 4);
    write(`Serie: ${series[0]} a ${series[1]}`, 1.1, 2.62);
    timed(0.9, 1.9, 3.4, 1, 0.95, 1);
  }

  const out = ink.getImageData(0, 0, w, h);
  const times = when.getImageData(0, 0, w, h).data;
  for (let i = 0; i < out.data.length; i += 4) {
    out.data[i + 2] = times[i];
    out.data[i + 3] = times[i + 1];
  }
  return out;
}
