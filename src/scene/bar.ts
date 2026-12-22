// El bar porteño de la recepción, en geometría: una pared con banderines y cuadros, el estante de
// botellas, la ochava con la puerta de vidrio a la calle, lámparas de opalina y sillas de Viena.

import boca from "../assets/bar/boca.webp?url";
import camiseta from "../assets/bar/camiseta.webp?url";
import cuadros from "../assets/bar/cuadros.webp?url";
import diego from "../assets/bar/diego.webp?url";
import independiente from "../assets/bar/independiente.webp?url";
import river from "../assets/bar/river.webp?url";
import { caps } from "./lettering.ts";
import { seeded, type V3 } from "./math.ts";
import { Mesher, rgb, type Rgb, type UvRect } from "./mesher.ts";
import { PENNANT, paintPennant, type ClubId } from "./pennants.ts";
import { picture } from "./picture.ts";
import { PHONE } from "./device.ts";
import { PAGE } from "./cover.ts";
import { TROPHY, TROPHY_HALF } from "./trophy.ts";
import { BACK, FRAMES, PENNANTS, WAINSCOT, type FrameId } from "./wall.ts";

type Ctx = CanvasRenderingContext2D;

const CORNER = -24;
/** Ancla de lo que se retira cuando la pantalla es angosta. */
const WITH_ROOM = 4;
/** Desde acá, cada banderín y después cada cuadro: su lugar no está en la malla, se pasa aparte para poder moverlo. */
const HUNG = 10;
const WOOD = { dark: rgb("#4a2814"), mid: rgb("#7a4826"), light: rgb("#96602f"), black: rgb("#1c110b") };
const BRASS = rgb("#c99a3c");
const WHITE: Rgb = [1, 1, 1];

// ------------------------------------------------------------------ láminas

const SHEET = { w: 4096, h: 1792 };
const CLUB_ORDER: ClubId[] = ["boca", "river", "sanlorenzo", "racing", "independiente"];
const cell = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
const CELLS = {
  diego: cell(0, 720, 704, 992),
  street: cell(720, 720, 640, 992),
  bar: cell(1376, 720, 256, 800),
  salida: cell(1376, 1536, 512, 176),
  camiseta: cell(1904, 720, 704, 992),
  dial: cell(3216, 720, 384, 384),
  // Los de la foto del bar vienen juntos en `cuadros.webp`, al lado de los banderines.
  grafico: cell(2560, 0, 410, 514),
  redondo: cell(2978, 0, 310, 474),
  pepsi: cell(3296, 0, 282, 372),
  equipos: cell(3586, 0, 234, 324),
  violeta: cell(3296, 380, 222, 316),
  banda: cell(3828, 0, 168, 242),
  quimes: cell(3586, 332, 174, 260),
  tira: cell(3828, 250, 252, 196),
  plano: cell(2978, 482, 244, 172),
  vincha: cell(3940, 454, 148, 198),
  arquero: cell(3768, 454, 136, 190),
  amarillo: cell(2560, 522, 144, 106),
  festejo: cell(2712, 522, 122, 98),
};
type Cell = keyof typeof CELLS;

const uvOf = (c: { x: number; y: number; w: number; h: number }): UvRect => [(c.x + 1) / SHEET.w, (c.y + 1) / SHEET.h, (c.x + c.w - 1) / SHEET.w, (c.y + c.h - 1) / SHEET.h];
const uv = (name: Cell) => uvOf(CELLS[name]);
const uvClub = (id: ClubId) => uvOf(cell(CLUB_ORDER.indexOf(id) * PENNANT.w, 0, PENNANT.w, PENNANT.h));

/** La vereda de enfrente, quemada de luz y sin foco. */
function paintStreet(ctx: Ctx, w: number, h: number): void {
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#fffdf6");
  sky.addColorStop(0.55, "#f4f0e2");
  sky.addColorStop(1, "#cfc6b4");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  const blob = (x: number, y: number, rx: number, ry: number, color: string, alpha: number) => {
    ctx.save();
    ctx.translate(x * w, y * h);
    ctx.scale(rx * w, ry * h);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, `rgba(${color},${alpha})`);
    g.addColorStop(0.55, `rgba(${color},${alpha * 0.6})`);
    g.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  };
  blob(0.82, 0.24, 0.42, 0.26, "104,126,78", 0.75);
  blob(0.62, 0.36, 0.3, 0.16, "120,138,88", 0.55);
  blob(0.86, 0.6, 0.07, 0.34, "84,62,44", 0.6);
  blob(0.24, 0.5, 0.36, 0.2, "214,186,140", 0.6);
  blob(0.2, 0.78, 0.4, 0.12, "52,84,128", 0.7);
  blob(0.2, 0.72, 0.24, 0.06, "190,204,216", 0.7);
  blob(0.5, 1, 0.8, 0.16, "120,108,94", 0.7);
}

export async function paintSheet(): Promise<HTMLCanvasElement> {
  const canvas = document.createElement("canvas");
  // En el teléfono un banderín ocupa cien píxeles: con la mitad de lámina sobra.
  const scale = PHONE ? 0.5 : 1;
  canvas.width = SHEET.w * scale;
  canvas.height = SHEET.h * scale;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);
  const paint = (c: { x: number; y: number; w: number; h: number }, draw: (ctx: Ctx, w: number, h: number) => void) => {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.beginPath();
    ctx.rect(0, 0, c.w, c.h);
    ctx.clip();
    draw(ctx, c.w, c.h);
    ctx.restore();
  };
  const [photo, wall, shirt, ...badges] = await Promise.all([diego, cuadros, camiseta, boca, river, independiente].map(picture));
  const badge: Partial<Record<ClubId, ImageBitmap>> = { boca: badges[0], river: badges[1], independiente: badges[2] };
  CLUB_ORDER.forEach((id, i) => paint(cell(i * PENNANT.w, 0, PENNANT.w, PENNANT.h), (c) => paintPennant(c, id, badge[id])));
  paint(CELLS.street, paintStreet);
  paint(CELLS.salida, (c, w, h) => {
    c.fillStyle = "#1f6a4a";
    c.fillRect(0, 0, w, h);
    c.strokeStyle = "#e9efe2";
    c.lineWidth = 9;
    c.strokeRect(12, 12, w - 24, h - 24);
    c.fillStyle = "#e9efe2";
    c.textAlign = "center";
    c.font = caps(112);
    c.fillText("SALIDA", w / 2, h / 2 + 39);
  });
  paint(CELLS.dial, (c, w) => {
    c.fillStyle = "#e0c48a";
    c.fillRect(0, 0, w, w);
    c.strokeStyle = "#3a2415";
    c.lineWidth = 7;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      c.beginPath();
      c.moveTo(w / 2 + Math.cos(a) * w * 0.42, w / 2 + Math.sin(a) * w * 0.42);
      c.lineTo(w / 2 + Math.cos(a) * w * (i % 3 ? 0.36 : 0.3), w / 2 + Math.sin(a) * w * (i % 3 ? 0.36 : 0.3));
      c.stroke();
    }
    c.strokeStyle = "#a6261b";
    c.beginPath();
    c.moveTo(w / 2, w / 2);
    c.lineTo(w * 0.72, w * 0.3);
    c.stroke();
  });
  paint(CELLS.bar, (c, w) => {
    // Pintado del lado de la calle: de adentro se lee al revés.
    c.translate(w, 0);
    c.scale(-1, 1);
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.lineJoin = "round";
    [..."BAR"].forEach((letter, i) => {
      c.font = caps(270, "semi-condensed");
      c.strokeStyle = "#7a170d";
      c.lineWidth = 26;
      c.strokeText(letter, w / 2, 140 + i * 262);
      c.fillStyle = "#d23a22";
      c.fillText(letter, w / 2, 140 + i * 262);
    });
  });
  // El cuadro de Diego: la foto, tal cual.
  const d = CELLS.diego;
  ctx.drawImage(photo, d.x, d.y, d.w, d.h);
  ctx.drawImage(wall, CELLS.grafico.x, CELLS.grafico.y);
  const c = CELLS.camiseta;
  ctx.drawImage(shirt, c.x, c.y, c.w, c.h);
  return canvas;
}

// ------------------------------------------------------------------ geometría

/** De qué es cada marco. */
const RAILS: Record<FrameId, { tint: Rgb; kind?: "wood" | "metal"; depth?: number }> = {
  diego: { tint: WOOD.black, depth: 0.75 },
  camiseta: { tint: WOOD.dark, depth: 0.75 },
  grafico: { tint: rgb("#38211a") },
  redondo: { tint: rgb("#17110e") },
  pepsi: { tint: rgb("#5a3a1c") },
  equipos: { tint: rgb("#c9a042"), kind: "metal" },
  violeta: { tint: rgb("#3d3a4c"), depth: 0.7 },
  banda: { tint: rgb("#7a4a30"), depth: 0.4 },
  quimes: { tint: rgb("#1b2a66") },
  plano: { tint: rgb("#d9d2c4") },
  vincha: { tint: rgb("#b4b8a6"), kind: "metal", depth: 0.45 },
  arquero: { tint: rgb("#6a4526") },
  amarillo: { tint: rgb("#a9aca8"), kind: "metal", depth: 0.4 },
  festejo: { tint: rgb("#b98a4e"), depth: 0.75 },
  tira: { tint: rgb("#3b2817"), depth: 0.7 },
};

/** Un cuadro colgado en (0, 0). `level` lo despega un pelo, así dos encimados no se pelean por el mismo lugar. */
function frame(m: Mesher, { id, width, height, rail }: (typeof FRAMES)[number], level: number): void {
  const { tint, kind = "wood", depth = 0.55 } = RAILS[id];
  const [x0, x1, y0, y1] = [-width / 2, width / 2, -height / 2, height / 2];
  const z = BACK + 0.05 + level;
  const face = rail ? z + 0.12 : z + 0.09;
  if (rail) {
    m.box([x0 - rail, y1, z], [x1 + rail, y1 + rail, z + depth], kind, tint, 0.12);
    m.box([x0 - rail, y0 - rail, z], [x1 + rail, y0, z + depth], kind, tint, 0.12);
    m.box([x0 - rail, y0, z], [x0, y1, z + depth], kind, tint, 0.12);
    m.box([x1, y0, z], [x1 + rail, y1, z + depth], kind, tint, 0.12);
  } else m.box([x0, y0, z], [x1, y1, z + 0.08], "paint", tint, 0.02);
  m.quad([[x0, y0, face], [x1, y0, face], [x1, y1, face], [x0, y1, face]], "photo", WHITE, uv(id));
  if (id === "vincha") cord(m, x0 - rail / 2, x1 + rail / 2, y0 - rail / 2, y1 + rail / 2, z + depth, tint);
}

/** El marco plateado va torcido como una soga: tramitos en diagonal todo alrededor. */
function cord(m: Mesher, x0: number, x1: number, y0: number, y1: number, z: number, tint: Rgb): void {
  const twist = (x: number, y: number, dx: number, dy: number) => m.tube([[x - dx, y - dy, z - 0.03], [x, y, z + 0.07], [x + dx, y + dy, z - 0.03]], 0.09, "metal", tint, 8);
  for (let x = x0 + 0.2; x < x1 - 0.1; x += 0.25) for (const y of [y0, y1]) twist(x, y, 0.1, 0.17);
  for (let y = y0 + 0.2; y < y1 - 0.1; y += 0.25) for (const x of [x0, x1]) twist(x, y, 0.17, 0.1);
}

function pennant(m: Mesher, id: ClubId, x: number, y: number, w: number, seed: number): void {
  const h = (w * PENNANT.h) / PENNANT.w;
  const z = BACK + 0.75;
  const random = seeded(seed);
  const [a, b, c] = [random() * 6, random() * 6, 0.6 + random() * 0.5];
  // Cuelga del palo: arriba está derecho y abajo se despega y ondula.
  m.cloth([x, y, z], w, h, uvClub(id), (u, v) => Math.sin(u * 7 + a) * 0.16 * v + Math.sin(v * 4.4 + b) * 0.2 * v + v * v * c * 0.5 - (u - 0.5) ** 2 * 0.9 * v);
  const reach = w / 2 + 0.34;
  m.tube([[x - reach, y + 0.02, z], [x, y + 0.02, z], [x + reach, y + 0.02, z]], 0.15, "wood", WOOD.dark, 10);
  for (const s of [-1, 1]) {
    m.sphere([x + s * reach, y + 0.02, z], 0.23, "metal", BRASS, 12);
    m.tube([[x + s * (reach - 0.3), y + 0.1, z], [x + s * reach * 0.48, y + 0.72, z - 0.25], [x, y + 1.42, BACK + 0.32]], 0.055, "paint", rgb("#d9b44e"), 6);
    // Borla
    m.lathe([x + s * reach, y - 1.05, z + 0.06], [[0.02, 0], [0.2, 0.06], [0.15, 0.55], [0.09, 0.62], [0.12, 0.74], [0.03, 0.9]], "paint", rgb("#dcab38"), 10);
  }
  m.sphere([x, y + 1.42, BACK + 0.3], 0.13, "metal", rgb("#5a5a58"), 10);
}

const BOTTLES: Record<string, [number, number][]> = {
  wine: [[0.02, 0], [0.46, 0], [0.5, 0.08], [0.5, 2.5], [0.44, 2.85], [0.2, 3.3], [0.17, 3.6], [0.17, 4.2], [0.21, 4.24], [0.21, 4.4], [0.02, 4.42]],
  bitter: [[0.02, 0], [0.54, 0], [0.58, 0.08], [0.58, 2.1], [0.5, 2.5], [0.26, 2.95], [0.2, 3.2], [0.2, 3.9], [0.25, 3.94], [0.25, 4.2], [0.02, 4.22]],
  gin: [[0.02, 0], [0.5, 0], [0.55, 0.1], [0.62, 2.7], [0.56, 3], [0.24, 3.25], [0.2, 3.4], [0.2, 3.75], [0.27, 3.78], [0.27, 4], [0.02, 4.02]],
  siphon: [[0.02, 0], [0.6, 0], [0.64, 0.1], [0.64, 1.9], [0.56, 2.4], [0.3, 2.8], [0.26, 2.95]],
};

function shelves(m: Mesher): void {
  const random = seeded(909);
  const glass = ["#1d3318", "#35160b", "#55300d", "#12363a", "#6b430d", "#241009", "#28471f"].map(rgb);
  const labels = ["#e7dcc0", "#b9281f", "#d9a02c", "#efe8d4", "#1f4a7a"].map(rgb);
  for (const y of [2.1, -4.3]) {
    m.box([-12.6, y - 0.5, BACK], [12.6, y, BACK + 2.9], "wood", WOOD.mid, 0.1);
    m.box([-12.6, y - 0.95, BACK], [12.6, y - 0.5, BACK + 0.4], "wood", WOOD.dark, 0.06);
    for (const x of [-10, 0, 10]) m.box([x - 0.2, y - 1.9, BACK], [x + 0.2, y - 0.5, BACK + 1.9], "wood", WOOD.dark, 0.08);
    for (let x = -11.7; x < 11.9; x += 1.42 + random() * 0.32) {
      const kind = random() < 0.16 ? "siphon" : ["wine", "bitter", "gin"][Math.floor(random() * 3)];
      const at: V3 = [x, y, BACK + 1.3 + random() * 0.6];
      const profile = BOTTLES[kind];
      const wide = profile[3][0];
      if (kind === "siphon") {
        m.lathe(at, profile, "glass", rgb("#2f7f9c"), 20);
        m.lathe([at[0], at[1] + 2.9, at[2]], [[0.3, 0], [0.32, 0.5], [0.2, 0.7], [0.18, 1.15], [0.02, 1.2]], "metal", rgb("#b9bcb8"), 16);
        m.box([at[0] - 0.85, at[1] + 3.35, at[2] - 0.09], [at[0], at[1] + 3.52, at[2] + 0.09], "metal", rgb("#b9bcb8"), 0.03);
        continue;
      }
      m.lathe(at, profile, "glass", glass[Math.floor(random() * glass.length)], 20);
      const label = labels[Math.floor(random() * labels.length)];
      m.lathe(at, [[wide + 0.015, 0.55], [wide + 0.02, 0.56], [wide + 0.02, 1.75], [wide + 0.015, 1.76]], "paint", label, 20);
      const top = profile[profile.length - 1][1];
      m.lathe([at[0], at[1] + top - 0.5, at[2]], [[0.26, 0], [0.27, 0.02], [0.27, 0.5], [0.02, 0.54]], "metal", random() < 0.5 ? rgb("#8f2018") : BRASS, 12);
    }
  }
}

/** La ochava: puerta de dos hojas con banderola, girada 45° hacia el salón. `u` corre desde la esquina. */
function door(m: Mesher): void {
  const [bottom, lintel, transom] = [-12, 12.2, 7];
  // x local crece hacia la esquina, así que `u` va para atrás.
  const box = (u0: number, u1: number, y0: number, y1: number, z0: number, z1: number, tint: Rgb = WOOD.mid, bevel = 0.12) => m.box([-u1, y0, z0], [-u0, y1, z1], "wood", tint, bevel);
  const pane = (u0: number, u1: number, y0: number, y1: number, part: UvRect) => {
    m.quad([[-u1, y0, -0.35], [-u0, y0, -0.35], [-u0, y1, -0.35], [-u1, y1, -0.35]], "street", WHITE, part);
  };
  const s = uv("street");
  const slice = (a: number, b: number, c: number, d: number): UvRect => [s[0] + (s[2] - s[0]) * a, s[1] + (s[3] - s[1]) * c, s[0] + (s[2] - s[0]) * b, s[1] + (s[3] - s[1]) * d];

  m.quad([[-34, bottom, -0.6], [0, bottom, -0.6], [0, 26, -0.6], [-34, 26, -0.6]], "plaster", WHITE);
  box(0.2, 1.3, bottom, lintel, -0.5, 0.9, WOOD.dark);
  box(15.7, 16.8, bottom, lintel, -0.5, 0.9, WOOD.dark);
  box(0, 17, lintel, lintel + 1.2, -0.5, 1.5, WOOD.dark, 0.2);
  box(1.3, 15.7, transom - 0.5, transom + 0.5, -0.4, 0.8, WOOD.dark);
  // Banderola: vidrios angostos y la persiana de atrás
  for (let i = 0; i < 6; i++) {
    const u = 1.5 + i * 2.38;
    pane(u, u + 2.2, transom + 0.6, lintel, slice(i / 6, (i + 1) / 6, 0, 0.2));
    if (i) box(u - 0.2, u + 0.02, transom + 0.5, lintel, -0.4, 0.35, WOOD.mid, 0.05);
  }
  for (let y = transom + 0.9; y < lintel; y += 0.72) box(1.4, 15.6, y, y + 0.34, -0.34, -0.16, rgb("#8d8168"), 0.03);
  // Hojas
  for (const [k, u] of [1.45, 8.55].entries()) {
    const w = 7;
    box(u, u + 1.35, bottom, transom - 0.55, -0.3, 0.5);
    box(u + w - 1.35, u + w, bottom, transom - 0.55, -0.3, 0.5);
    box(u + 1.35, u + w - 1.35, transom - 2, transom - 0.55, -0.3, 0.5);
    // Junquillo
    box(u + 1.3, u + 1.6, bottom, transom - 1.95, -0.3, 0.2, WOOD.light, 0.06);
    box(u + w - 1.6, u + w - 1.3, bottom, transom - 1.95, -0.3, 0.2, WOOD.light, 0.06);
    pane(u + 1.6, u + w - 1.6, bottom, transom - 2, slice(k * 0.5, k * 0.5 + 0.5, 0.12, 1));
    if (k === 0) {
      const c = u + w / 2;
      m.quad([[-c - 1.15, -6.4, -0.28], [-c + 1.15, -6.4, -0.28], [-c + 1.15, 0.8 + 3.2, -0.28], [-c - 1.15, 0.8 + 3.2, -0.28]], "letters", WHITE, uv("bar"));
    }
  }
  for (const u of [7.8, 9.2]) {
    m.tube([[-u, -4.6, 0.55], [-u, -4.4, 1], [-u, -1.6, 1], [-u, -1.4, 0.55]], 0.16, "metal", BRASS, 10);
  }
  // Radio vieja sobre el dintel
  m.box([-9.4, lintel + 1.2, -0.3], [-3.2, lintel + 5, 1.5], "wood", rgb("#6b3a1b"), 0.4);
  m.box([-9, lintel + 1.7, 1.4], [-6.2, lintel + 4.6, 1.56], "paint", rgb("#2a1a10"), 0.05);
  for (let k = 0; k < 5; k++) m.box([-8.9 + k * 0.56, lintel + 1.8, 1.5], [-8.62 + k * 0.56, lintel + 4.5, 1.7], "wood", WOOD.light, 0.04);
  m.quad([[-5.9, lintel + 2.4, 1.56], [-3.7, lintel + 2.4, 1.56], [-3.7, lintel + 4.6, 1.56], [-5.9, lintel + 4.6, 1.56]], "photo", WHITE, uv("dial"));
  m.box([-15.6, lintel + 1.3, 0.5], [-10.6, lintel + 3, 0.8], "paint", rgb("#1f6a4a"), 0.05);
  m.quad([[-15.5, lintel + 1.35, 0.82], [-10.7, lintel + 1.35, 0.82], [-10.7, lintel + 2.95, 0.82], [-15.5, lintel + 2.95, 0.82]], "photo", WHITE, uv("salida"));
}

function wainscot(m: Mesher): void {
  const [top, x0, x1] = [WAINSCOT - 0.7, CORNER, 62];
  for (let x = x0; x < x1; x += 1.7) m.box([x + 0.04, -14, BACK], [x + 1.66, top, BACK + 0.32], "wood", WOOD.mid, 0.12);
  m.box([x0, top, BACK], [x1, WAINSCOT, BACK + 0.75], "wood", WOOD.dark, 0.16);
}

function hangingLamp(m: Mesher, x: number, y: number, z: number, r: number): void {
  m.tube([[x, y + r, z], [x, y + 14, z]], 0.1, "metal", BRASS, 8);
  m.lathe([x, y + r * 0.86, z], [[r * 0.52, 0], [r * 0.5, 0.2], [0.24, 0.5], [0.16, 0.9]], "metal", BRASS, 18);
  m.sphere([x, y, z], r, "light", [1, 0.76, 0.42], 28);
}

/** El cuadro de la partida ganada, en (0, 0): madera oscura, filete dorado y la hoja apenas torcida sobre paño verde. */
function trophy(m: Mesher): void {
  const [x1, y1] = TROPHY_HALF;
  const z = BACK + 0.05;
  /** Una varilla que da la vuelta con las esquinas a inglete. Cada punto de su corte: cuánto entra y cuánto sobresale. */
  const moulding = (cut: readonly (readonly [number, number])[], kind: "wood" | "metal", tint: Rgb) => {
    const corner = (k: number, [inset, out]: readonly [number, number]): V3 => [(k === 1 || k === 2 ? 1 : -1) * (x1 - inset), (k > 1 ? 1 : -1) * (y1 - inset), z + out];
    let grain = 0;
    for (let k = 0; k < 4; k++)
      cut.slice(1).forEach((next, i) => {
        const [from, to] = [cut[i], next];
        const after = (k + 1) % 4;
        const across = Math.hypot(to[0] - from[0], to[1] - from[1]);
        m.quad([corner(k, from), corner(after, from), corner(after, to), corner(k, to)], kind, tint, [k * 31, grain, k * 31 + 2 * (k % 2 ? y1 : x1), grain + across]);
        grain += across;
      });
  };
  const { rail, lip } = TROPHY;
  moulding([[0, 0], [0, 0.5], [0.1, 0.74], [0.3, 0.86], [0.46, 0.84], [0.62, 0.68], [rail, 0.5], [rail, 0.3]], "wood", WOOD.dark);
  moulding([[rail, 0.3], [rail, 0.52], [rail + 0.05, 0.58], [rail + lip - 0.04, 0.54], [rail + lip, 0.44], [rail + lip, 0.15]], "metal", BRASS);
  // El dibujo va en centímetros de hoja, así que el paño queda en los que sobran alrededor.
  const [a, b] = [x1 - rail, y1 - rail];
  const turn = 0.012;
  const at = (x: number, y: number): [number, number] => [PAGE.width / 2 + x * Math.cos(turn) - y * Math.sin(turn), PAGE.height / 2 - (x * Math.sin(turn) + y * Math.cos(turn))];
  const n: V3 = [0, 0, 1];
  const v = ([[-a, -b], [a, -b], [a, b], [-a, b]] as const).map(([x, y]) => m.vertex([x, y, z + 0.2], n, at(x, y), WHITE, "note"));
  m.triangle(v[0], v[1], v[2]);
  m.triangle(v[0], v[2], v[3]);
}

/** Lámpara de cuadro: brazo curvo y pantalla de chapa, prendida sobre la foto. */
function pictureLamp(m: Mesher, x: number, y: number, bulb: "light" | "spot" = "light"): void {
  const z = BACK;
  m.tube([[x, y + 0.7, z], [x, y + 1.7, z + 0.7], [x, y + 1.9, z + 1.7], [x, y + 1.5, z + 2.5]], 0.12, "metal", BRASS, 10);
  m.lathe([x, y + 0.45, z + 2.5], [[1.75, 0], [1.7, 0.06], [0.95, 0.55], [0.34, 0.85], [0.3, 1.15], [0.02, 1.2]], "metal", rgb("#e8e4d8"), 26);
  m.sphere([x, y + 0.42, z + 2.5], 0.5, bulb, [1, 0.84, 0.56], 16);
}

/** Silla de Viena: dos arcos de madera curvada y el asiento. */
function chair(m: Mesher, x: number, z: number, top: number, turn: number): void {
  m.place([x, 0, z], turn, () => {
    const arch = (half: number, high: number, foot: number): V3[] =>
      Array.from({ length: 25 }, (_, i) => {
        const t = (i / 24) * Math.PI;
        const bend = Math.sin(t) ** 0.55;
        return [-Math.cos(t) * half * (0.86 + 0.14 * bend), foot + (high - foot) * bend, -0.55 * bend] as V3;
      });
    m.tube([[-2.6, -20, 0.6], ...arch(2.7, top, -9), [2.6, -20, 0.6]], 0.27, "wood", WOOD.dark, 12);
    m.tube(arch(1.55, top - 2.3, -9), 0.2, "wood", WOOD.dark, 10);
    m.lathe([0, -9.4, 2.4], [[0.02, 0], [2.9, 0], [3.05, 0.2], [3, 0.5], [2.6, 0.6], [0.02, 0.55]], "wood", WOOD.mid, 30);
  });
}

/** Mesa vecina, con servilletero y azucarera. */
function neighbour(m: Mesher, x: number, z: number): void {
  m.box([x - 6.5, -0.9, z - 4], [x + 6.5, 0, z + 4], "wood", WOOD.light, 0.18);
  m.box([x - 2.2, 0, z - 0.8], [x + 0.6, 1.5, z + 0.8], "metal", rgb("#a9aca8"), 0.1);
  m.box([x - 2, 1.45, z - 0.6], [x + 0.4, 1.85, z + 0.6], "paint", rgb("#f1ede2"), 0.05);
  m.lathe([x + 2.6, 0, z], [[0.02, 0], [0.62, 0], [0.66, 0.08], [0.6, 1.5], [0.5, 1.6]], "glass", rgb("#8a8f86"), 18);
  m.lathe([x + 2.6, 1.6, z], [[0.52, 0], [0.5, 0.2], [0.14, 0.5], [0.12, 0.8], [0.02, 0.84]], "metal", rgb("#b9bcb8"), 16);
}

export function buildBar(): ReturnType<Mesher["build"]> {
  const m = new Mesher();
  // Pared del fondo: el borde izquierdo es la esquina de la ochava y se mueve con ella.
  m.anchor = 0;
  m.quad([[CORNER - 14, -14, BACK], [80, -14, BACK], [80, 60, BACK], [CORNER - 14, 60, BACK]], "plaster", WHITE);
  wainscot(m);
  shelves(m);

  PENNANTS.forEach(({ id, width }, i) => {
    m.anchor = HUNG + i;
    pennant(m, id, 0, 0, width, 40 + i);
  });
  FRAMES.forEach((it, i) => {
    m.anchor = HUNG + PENNANTS.length + i;
    frame(m, it, i * 0.012);
    // La lámpara va con el cuadro: si se lo mueve, lo sigue alumbrando.
    if (it.id === "diego") pictureLamp(m, 0, it.height / 2 + it.rail);
  });

  m.anchor = HUNG + PENNANTS.length + FRAMES.length;
  trophy(m);
  m.anchor++;
  pictureLamp(m, 0, TROPHY_HALF[1], "spot");

  m.anchor = 1;
  neighbour(m, 30, -44);
  chair(m, 21.5, -41, 1.6, 0.35);
  m.anchor = WITH_ROOM;
  hangingLamp(m, 21, 12.4, -50, 1.35);

  m.anchor = -1;
  m.place([CORNER, 0, BACK], Math.PI / 4, () => door(m));
  m.box([CORNER - 0.5, -14, BACK - 0.2], [CORNER + 0.5, 30, BACK + 0.9], "wood", WOOD.dark, 0.25);
  chair(m, -22.5, -43, 2.2, -0.4);
  m.anchor = -WITH_ROOM;
  hangingLamp(m, -21, 12.4, -50, 1.35);
  return m.build();
}
