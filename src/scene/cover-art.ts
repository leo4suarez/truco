// Lo impreso en la tapa de la libreta. La de fábrica se pinta acá: el fondo verde a pinceladas, como el del anotador,
// un filete dorado y el anotador al medio; encima, el uso. Las otras son láminas ya gastadas.

import art from "../assets/menu/placa.webp";
import almacenero from "../assets/portadas/almacenero.webp";
import almaceneroThumb from "../assets/portadas/almacenero-chica.webp";
import fileteadoThumb from "../assets/portadas/fileteado-chica.webp";
import gloria from "../assets/portadas/gloria.webp";
import gloriaThumb from "../assets/portadas/gloria-chica.webp";
import sol from "../assets/portadas/sol.webp";
import solThumb from "../assets/portadas/sol-chica.webp";
import type { PadId } from "../app/settings.ts";
import { COVER } from "./cover.ts";
import { PHONE } from "./device.ts";
import { seeded } from "./math.ts";
import { picture } from "./picture.ts";

const WIDE = 1400;
const TALL = Math.round((WIDE * COVER.height) / COVER.width);

export interface PadLook {
  name: string;
  thumb: string;
  /** La lámina. Sin ella, se pinta. */
  art?: string;
  /** Aspereza, brillo de frente, trama de la tela y cuánto se le hunden los oscuros. */
  finish: readonly [number, number, number, number];
}
export const PADS: Record<PadId, PadLook> = {
  fileteado: { name: "Fileteado", thumb: fileteadoThumb, finish: [0.44, 0.04, 0, 1.78] },
  almacenero: { name: "Almacenero", thumb: almaceneroThumb, art: almacenero, finish: [0.46, 0.04, 0, 2.05] },
  gloria: { name: "Gloria", thumb: gloriaThumb, art: gloria, finish: [0.24, 0.05, 0, 2.1] },
  sol: { name: "Sol de Mayo", thumb: solThumb, art: sol, finish: [0.74, 0.035, 1, 2.1] },
};

export async function paintCover(id: PadId): Promise<HTMLCanvasElement> {
  const sheet = PADS[id].art;
  const logo = await picture(sheet ?? art);
  const canvas = document.createElement("canvas");
  const size = PHONE ? 0.75 : 1;
  [canvas.width, canvas.height] = [Math.round(WIDE * size), Math.round(TALL * size)];
  const ctx = canvas.getContext("2d")!;
  ctx.scale(canvas.width / WIDE, canvas.height / TALL);
  if (sheet) {
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(logo, 0, 0, WIDE, TALL);
    return canvas;
  }
  const rand = seeded(41);

  // Los verdes salen del fondo del anotador: el más oscuro, el del medio y el de las luces.
  ctx.fillStyle = "#0a1e03";
  ctx.fillRect(0, 0, WIDE, TALL);
  for (let i = 0; i < 2600; i++) {
    const [x, y, long] = [rand() * WIDE * 1.2 - WIDE * 0.1, rand() * TALL, 90 + rand() * 460];
    const light = rand();
    ctx.strokeStyle = light < 0.45 ? `rgb(1 14 0 / ${0.1 + rand() * 0.2})` : light < 0.9 ? `rgb(24 52 8 / ${0.08 + rand() * 0.2})` : `rgb(44 78 16 / ${0.06 + rand() * 0.14})`;
    ctx.lineWidth = 1 + rand() * 5;
    ctx.beginPath();
    ctx.moveTo(x - long / 2, y);
    ctx.quadraticCurveTo(x, y + (rand() - 0.5) * 9, x + long / 2, y + (rand() - 0.5) * 7);
    ctx.stroke();
  }
  const edge = ctx.createRadialGradient(WIDE / 2, TALL * 0.46, WIDE * 0.35, WIDE / 2, TALL * 0.5, WIDE * 0.95);
  edge.addColorStop(0, "rgb(60 100 24 / 0.16)");
  edge.addColorStop(0.55, "rgb(0 0 0 / 0)");
  edge.addColorStop(1, "rgb(0 6 0 / 0.5)");
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, WIDE, TALL);

  // El filete: una línea gorda y una fina, con las puntas metidas para adentro.
  const frame = (inset: number, top: number, bite: number) => {
    const [x0, y0, x1, y1] = [inset, top, WIDE - inset, TALL - inset];
    ctx.beginPath();
    ctx.moveTo(x0 + bite, y0);
    ctx.lineTo(x1 - bite, y0);
    ctx.arc(x1, y0, bite, Math.PI, Math.PI / 2, true);
    ctx.lineTo(x1, y1 - bite);
    ctx.arc(x1, y1, bite, -Math.PI / 2, Math.PI, true);
    ctx.lineTo(x0 + bite, y1);
    ctx.arc(x0, y1, bite, 0, -Math.PI / 2, true);
    ctx.lineTo(x0, y0 + bite);
    ctx.arc(x0, y0, bite, Math.PI / 2, 0, true);
    ctx.closePath();
  };
  const gold = ctx.createLinearGradient(0, 0, WIDE, TALL);
  [["0", "#f3d27a"], ["0.25", "#b98324"], ["0.5", "#f0c860"], ["0.75", "#a9741c"], ["1", "#e9bd55"]].forEach(([at, color]) => gold.addColorStop(+at, color));
  const line = (inset: number, top: number, bite: number, width: number) => {
    // Sombra de pincel de un lado, como en todo fileteado.
    for (const [style, dx] of [["rgb(0 6 0 / 0.55)", 4], [gold, 0]] as const) {
      ctx.save();
      ctx.translate(dx, dx);
      frame(inset, top, bite);
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.stroke();
      ctx.restore();
    }
  };
  line(48, 104, 62, 7);
  line(68, 124, 62, 2.5);

  // El anotador, justo al medio del filete.
  const w = 1155;
  const h = (w * logo.height) / logo.width;
  ctx.save();
  ctx.shadowColor = "rgb(0 8 0 / 0.7)";
  ctx.shadowBlur = 34 * size;
  ctx.shadowOffsetY = 12 * size;
  ctx.drawImage(logo, (WIDE - w) / 2, (104 + TALL - 48 - h) / 2, w, h);
  ctx.restore();

  wear(ctx, rand);
  return canvas;
}

/** Años de cajón y de mesa: puntas y cantos pelados hasta el cartón, un quiebre y rayitas. Se tiene que notar recién al mirarla de cerca. */
function wear(ctx: CanvasRenderingContext2D, rand: () => number): void {
  const fleck = (x: number, y: number, wide: number, tall: number, color: string, turn = 0) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, wide, tall, turn, 0, Math.PI * 2);
    ctx.fill();
  };
  // Donde la agarran, el verde está un poco más opaco.
  for (const [x, y, r, alpha] of [[WIDE * 0.86, TALL * 0.82, 420, 0.1], [WIDE * 0.2, TALL * 0.9, 340, 0.07], [WIDE * 0.72, TALL * 0.2, 300, 0.05]]) {
    const dull = ctx.createRadialGradient(x, y, 0, x, y, r);
    dull.addColorStop(0, `rgb(150 156 112 / ${alpha})`);
    dull.addColorStop(1, "rgb(150 156 112 / 0)");
    ctx.fillStyle = dull;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 900; i++) {
    const side = Math.floor(rand() * 4);
    const [along, deep] = [rand(), rand() ** 3 * 17];
    const flat = side < 2;
    const [x, y] = [flat ? along * WIDE : side === 2 ? deep : WIDE - deep, flat ? (side === 0 ? deep : TALL - deep) : along * TALL];
    const long = 3 + rand() * 15;
    fleck(x, y, flat ? long : 1.5, flat ? 1.5 : long, `rgb(156 158 112 / ${0.08 + rand() * 0.28})`);
  }
  // Las puntas de abajo son las que más golpes se llevan.
  for (const [cx, cy, reach, many] of [[0, TALL, 74, 260], [WIDE, TALL, 96, 380], [0, 0, 40, 90], [WIDE, 0, 46, 110]]) {
    for (let i = 0; i < many; i++) {
      const [far, a] = [rand() ** 1.7 * reach, rand() * (Math.PI / 2)];
      const near = 1 - far / reach;
      fleck(cx + Math.cos(a) * far * (cx ? -1 : 1), cy + Math.sin(a) * far * (cy ? -1 : 1), 2 + rand() * 9 * near, 1 + rand() * 4 * near, `rgb(${near > 0.55 ? "168 140 96" : "120 126 80"} / ${0.12 + 0.4 * near * rand()})`, rand() * 3);
    }
  }
  const scratch = (x: number, y: number, a: number, long: number, color: string, width: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + Math.cos(a) * long * 0.5 + (rand() - 0.5) * 14, y + Math.sin(a) * long * 0.5 + (rand() - 0.5) * 14, x + Math.cos(a) * long, y + Math.sin(a) * long);
    ctx.stroke();
  };
  ctx.lineCap = "round";
  for (let i = 0; i < 34; i++) scratch(rand() * WIDE, rand() * TALL, (i % 3 ? -0.7 : 0.5) + (rand() - 0.5) * 0.9, 40 + rand() ** 2 * 260, `rgb(196 200 158 / ${0.1 + rand() * 0.17})`, 0.8 + rand() * 1.1);
  // Alguna vez se dobló la punta de abajo: el quiebre quedó marcado.
  for (const [dx, color, width] of [[0, "rgb(190 186 138 / 0.3)", 2.4], [4, "rgb(0 5 0 / 0.45)", 4]] as const) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(WIDE - 176 + dx, TALL);
    ctx.quadraticCurveTo(WIDE - 92 + dx, TALL - 84, WIDE, TALL - 218 + dx);
    ctx.stroke();
  }
  // Y la línea por donde se abre, abajo del espiral.
  for (let x = 0; x < WIDE; x += 26) fleck(x + rand() * 20, 82 + (rand() - 0.5) * 3, 9 + rand() * 12, 1, `rgb(178 180 132 / ${0.05 + rand() * 0.16})`);
}
