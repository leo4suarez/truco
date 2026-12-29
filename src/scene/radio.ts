// La radio, una Winco W-223: el frente plateado con la punta izquierda redondeada y la tapa de atrás gris, encastradas;
// el parlante de agujeros, la placa del dial con su aguja, la punta derecha con los puntitos de agarre, la rueda del
// volumen, la antena telescópica, el conector del auricular y las patitas.

import { add, lerp, scale, type V3 } from "./math.ts";
import { rgb } from "./mesher.ts";
import { PART, type Parts } from "./parts.ts";

export const RADIO = { width: 9.6, height: 6, depth: 2.5 };
const { width: W, height: H, depth: D } = RADIO;
/** Lo que levantan las patitas. */
const FOOT = 0.22;

export const WHEEL: V3 = [2.75, H - 0.46, -0.02];
const TIRE = { radius: 0.78, half: 0.2 };
export const HINGE: V3 = [-W / 2 + 0.78, H + 0.06, -0.78];
const DIAL = { x0: 1.02, x1: 3.3, y0: 0.62, y1: 5.4 };
/** La ranura de la aguja, sobre la placa, de 0 a 1 desde arriba a la izquierda. */
const SLOT = { u0: 0.725, u1: 0.8, v0: 0.292, v1: 0.888 };
/** Dónde anda la aguja: su centro, y cuánto sube y baja. */
export const NEEDLE = {
  x: lerp(DIAL.x0, DIAL.x1, (SLOT.u0 + SLOT.u1) / 2),
  y: [lerp(DIAL.y1, DIAL.y0, SLOT.v1 - 0.05), lerp(DIAL.y1, DIAL.y0, SLOT.v0 + 0.05)] as const,
  z: D / 2 + 0.016,
};

/** Dónde está cada dibujo en la lámina de `paintRadio`, en píxeles. */
export const RADIO_SHEET = 1024;
const CELL = { dial: [0, 0, 488, 1024], legend: [512, 0, 1024, 128] } as const;
const cell = ([x0, y0, x1, y1]: readonly number[]) => [x0 / RADIO_SHEET, y0 / RADIO_SHEET, x1 / RADIO_SHEET, y1 / RADIO_SHEET] as const;

/** Un punto del corte y para dónde mira ahí. `cut`: es de la punta que encastra, que no se redondea hacia ese lado. */
interface Rim { x: number; z: number; nx: number; nz: number; cut?: boolean }

/** Un cuarto de elipse, del corte visto desde arriba. */
const arc = (cx: number, cz: number, rx: number, rz: number, quarter: number, steps: number): Rim[] =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const a = (quarter + i / steps) * (Math.PI / 2);
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const l = Math.hypot(c / rx, s / rz);
    return { x: cx + c * rx, z: cz + s * rz, nx: c / rx / l, nz: s / rz / l };
  });

/** La esquina que va contra la junta. */
const joint = (cx: number, cz: number, r: number, quarter: number): Rim[] => arc(cx, cz, r, r, quarter, 3).map((p) => ({ ...p, cut: true }));

/** Una carcasa con ese corte, los cantos de arriba y de abajo redondeados y las dos tapas. */
function casing(m: Parts, rim: readonly Rim[], [low, high]: readonly [number, number], round: number, material: "shell" | "wing" | "dark", tint: readonly [number, number, number], warp = (x: number, _y: number) => x): void {
  const steps = 6;
  const bend = Array.from({ length: steps + 1 }, (_, i) => (i / steps) * (Math.PI / 2));
  const rows = [
    ...bend.map((a) => ({ y: low + round * (1 - Math.sin(a)), inset: round * (1 - Math.cos(a)), up: -Math.sin(a) })).reverse(),
    ...[0.2, 0.4, 0.6, 0.8].map((k) => ({ y: lerp(low + round, high - round, k), inset: 0, up: 0 })),
    ...bend.map((a) => ({ y: high - round * (1 - Math.sin(a)), inset: round * (1 - Math.cos(a)), up: Math.sin(a) })),
  ];
  const at = ({ x, z, nx, nz, cut }: Rim, y: number, inset: number): V3 => (cut ? [warp(x, y), y, z - Math.sign(z) * inset] : [warp(x - nx * inset, y), y, z - nz * inset]);
  m.skin(rows.map(({ y, inset, up }) =>
    rim.map((p) => {
      const out = Math.sqrt(1 - up * up);
      return m.vertex(at(p, y, inset), [p.nx * out, up, p.nz * out], [p.x, y], tint, material);
    })), true);
  for (const [{ y, inset }, up] of [[rows[0], -1], [rows[rows.length - 1], 1]] as const)
    m.fan([rim.reduce((sum, p) => sum + p.x, 0) / rim.length, y, 0], [0, up, 0], rim.map((p) => at(p, y, inset)), material, tint);
}

export function radioMesh(m: Parts): void {
  const silver = rgb("#8d8d8b");
  const gray = rgb("#6c6b68");
  const black = rgb("#161616");
  const white = [1, 1, 1] as const;

  m.anchor = PART.radio;
  // El cuerpo: atrás con cantos chicos, y adelante a la izquierda la curva grande. Esa punta, además, hace panza.
  // A la derecha termina adentro de la otra pieza.
  const seam = DIAL.x1 + 0.26;
  const [hw, hd] = [W / 2, D / 2];
  const belly = (x: number, y: number) => {
    const k = (y - (FOOT + H) / 2) / ((H - FOOT) / 2);
    return x < 0 ? x + 0.3 * k * k * Math.max(0, (-x - 1.9) / (hw - 1.9)) : x;
  };
  casing(m, [
    ...joint(seam + 0.2, hd - 0.1, 0.1, 0),
    ...arc(-hw + 1.55, hd - 1.2, 1.55, 1.2, 1, 16),
    ...arc(-hw + 0.32, -hd + 0.32, 0.32, 0.32, 2, 6),
    ...joint(seam + 0.2, -hd + 0.1, 0.1, 3),
  ], [FOOT, H], 0.34, "shell", silver, belly);

  // El parlante: los agujeros los hace el shader, con su fondo.
  const z = D / 2 + 0.006;
  m.quad([[-3.5, 0.62, z], [0.86, 0.62, z], [0.86, 5.42, z], [-3.5, 5.42, z]], "grille", silver, [0, 0, 4.36, 4.8]);

  // La placa del dial en su marco. La ranura de la aguja está pintada, con la sombra de su borde.
  const { x0, x1, y0, y1 } = DIAL;
  const face = D / 2 + 0.012;
  m.tablet([x0 - 0.055, y0 - 0.055, D / 2 - 0.1], [x1 + 0.055, y1 + 0.055, D / 2 + 0.006], 0.24, 0.004, "dark", black);
  m.quad([[x0, y0, face], [x1, y0, face], [x1, y1, face], [x0, y1, face]], "dial", white, cell(CELL.dial));
  // La lucecita de TUNE.
  dome(m, [lerp(x0, x1, 0.115), lerp(y1, y0, 0.1655), face], 0.042, 0.02, "led", rgb("#b3170f"));

  // La punta derecha es otra pieza, encastrada como una tapa: un pelo más grande que el cuerpo, con la junta marcada
  // y dos hileras de puntitos para agarrarla.
  const [front, end] = [hd + 0.05, hw + 0.05];
  casing(m, [
    ...arc(end - 0.55, front - 0.42, 0.55, 0.42, 0, 10),
    ...joint(seam + 0.05, front - 0.05, 0.05, 1),
    ...joint(seam + 0.05, -hd + 0.02, 0.05, 2),
    ...arc(end - 0.32, -hd - 0.03 + 0.32, 0.32, 0.32, 3, 6),
  ], [FOOT - 0.03, H + 0.03], 0.3, "wing", silver);
  casing(m, [...joint(seam + 0.05, hd - 0.02, 0.026, 0), ...joint(seam - 0.004, hd - 0.02, 0.026, 1), ...joint(seam - 0.004, -hd + 0.02, 0.026, 2), ...joint(seam + 0.05, -hd + 0.02, 0.026, 3)], [FOOT - 0.006, H + 0.006], 0.33, "dark", rgb("#1a1917"));
  for (let i = 0; i < 7; i++) {
    const y = lerp(0.95, H - 0.75, i / 6);
    dome(m, [seam + 0.42, y, front], 0.07, 0.045, "wing", silver);
    dome(m, [end, y, 0.3], 0.07, 0.045, "wing", silver, [1, 0, 0]);
  }

  // Arriba: el canal donde se guarda la antena, la boca de la rueda y la llave de banda.
  const top = H + 0.004;
  m.quad([[HINGE[0] + 0.2, top, HINGE[2] + 0.17], [W / 2 - 0.55, top, HINGE[2] + 0.17], [W / 2 - 0.55, top, HINGE[2] - 0.17], [HINGE[0] + 0.2, top, HINGE[2] - 0.17]], "dark", rgb("#3a3937"));
  m.box([W / 2 - 1.5, H - 0.02, HINGE[2] - 0.2], [W / 2 - 1.28, H + 0.15, HINGE[2] - 0.1], "wing", gray, 0.03);
  m.box([W / 2 - 1.5, H - 0.02, HINGE[2] + 0.1], [W / 2 - 1.28, H + 0.15, HINGE[2] + 0.2], "wing", gray, 0.03);
  const [wx, , wz] = WHEEL;
  m.box([wx - 0.76, H - 0.3, wz - TIRE.half - 0.06], [wx + 0.76, H + 0.008, wz + TIRE.half + 0.06], "dark", rgb("#0e0e0e"), 0.004);
  m.box([-2.55, H - 0.1, -0.16], [-1.55, H + 0.01, 0.16], "dark", rgb("#131313"), 0.006);
  m.box([-2.5, H - 0.05, -0.12], [-2.06, H + 0.11, 0.12], "wing", gray, 0.03);
  for (let i = 0; i < 4; i++) m.box([-2.42 + i * 0.085, H + 0.1, -0.1], [-2.38 + i * 0.085, H + 0.135, 0.1], "wing", gray, 0.012);
  m.quad([[-1.45, top, 0.27], [2, top, 0.27], [2, top, -0.27], [-1.45, top, -0.27]], "legend", silver, cell([512, 0, 1024, 80]));
  m.quad([[-2.75, top, 0.55], [-1.35, top, 0.55], [-1.35, top, 0.27], [-2.75, top, 0.27]], "legend", silver, cell([512, 80, 722, 122]));

  // El costado izquierdo: la rueda de sintonía asomada y el conector del auricular.
  const left = -W / 2;
  m.box([left - 0.004, 3.55, -0.62], [left + 0.3, 5.05, -0.22], "dark", rgb("#0e0e0e"), 0.004);
  knurl(m, [left + 0.55, 4.3, -0.42], 0.72, 0.13, rgb("#2a2928"));
  m.place([left - 0.01, 1.5, -0.3], -Math.PI / 2, () => {
    ring(m, 0.17, 0.1, 0.05, "steel");
    ring(m, 0.1, 0, -0.02, "dark");
  });

  // Las patitas, y los tornillos de atrás.
  for (const x of [-W / 2 + 1.6, W / 2 - 1.15]) for (const fz of [-0.62, 0.68]) m.lathe([x, 0, fz], [[0, 0], [0.1, 0.012], [0.16, 0.06], [0.18, 0.13], [0.18, FOOT + 0.1]], "wing", gray, 14);
  for (const [x, y] of [[-3.6, 0.9], [3.6, 0.9], [-3.6, 5.2], [3.6, 5.2]]) m.place([x, y, -D / 2 - 0.004], Math.PI, () => ring(m, 0.13, 0, 0.01, "steel"));

  // El codo de la antena, con su tornillo.
  m.lathe([HINGE[0], H - 0.02, HINGE[2]], [[0.27, 0], [0.27, 0.05], [0.22, 0.08], [0, 0.08]], "steel", white, 22);

  m.anchor = PART.wheel;
  knurl(m, [0, 0, 0], TIRE.radius, TIRE.half, rgb("#242322"));

  m.anchor = PART.needle;
  m.box([-0.085, -0.075, -0.01], [0.085, 0.075, 0.03], "red", rgb("#d42317"), 0.014);

  m.anchor = PART.antenna;
  // Cinco tramos, cada uno con el labio del que lo contiene.
  m.box([-0.24, -0.02, -0.11], [0.62, 0.2, 0.11], "steel", white, 0.05);
  m.place([0, 0.09, 0.105], 0, () => ring(m, 0.075, 0, 0.02, "steel"));
  const reach = [0.55, 2.5, 4.2, 5.7, 7, 8.05];
  reach.slice(0, -1).forEach((from, i) => {
    const r = 0.104 - i * 0.016;
    const to = reach[i + 1];
    rod(m, [[from, r], [to - 0.09, r], [to - 0.08, r + 0.008], [to - 0.015, r + 0.008], [to, r - 0.004], [to, 0]], 0.09);
  });
  rod(m, [[8.05, 0.04], [8.07, 0.1], [8.11, 0.125], [8.34, 0.125], [8.4, 0.1], [8.42, 0.04], [8.42, 0]], 0.09);
}

/** Un torneado a lo largo de X: pares de posición y radio. */
function rod(m: Parts, profile: readonly (readonly [number, number])[], y: number, sides = 16): void {
  const rings = profile.map(([x, r], i) => {
    const [a, b] = [profile[Math.max(0, i - 1)], profile[Math.min(profile.length - 1, i + 1)]];
    const [dx, dr] = [b[0] - a[0], b[1] - a[1]];
    const l = Math.hypot(dx, dr) || 1;
    return Array.from({ length: sides }, (_, k) => {
      const t = (k / sides) * Math.PI * 2;
      const [c, s] = [Math.cos(t), Math.sin(t)];
      return m.vertex([x, y + c * r, s * r], [-dr / l, (c * dx) / l, (s * dx) / l], [x, k / sides], [1, 1, 1], "chrome");
    });
  });
  m.skin(rings, true);
}

/** Una rueda estriada, con el eje hacia quien mira: los dientes son de verdad. */
function knurl(m: Parts, [x, y, z]: V3, r: number, half: number, tint: readonly [number, number, number]): void {
  const teeth = 44;
  const lip = 0.045;
  const rim = (radius: number, at: number, nz: number) =>
    Array.from({ length: teeth * 4 }, (_, k) => {
      const t = (k / (teeth * 4)) * Math.PI * 2;
      const up = k % 4 < 2;
      const slant = k % 4 === 0 ? -0.75 : k % 4 === 1 ? 0.75 : k % 4 === 2 ? -0.35 : 0.35;
      const q = radius - (up ? 0 : 0.045);
      const [c, s] = [Math.cos(t), Math.sin(t)];
      const [nx, ny] = [Math.cos(t + slant), Math.sin(t + slant)];
      const l = Math.hypot(1, nz);
      return m.vertex([x + c * q, y + s * q, z + at], [nx / l, ny / l, nz / l], [up ? 1 : 0, 0], tint, "wheel");
    });
  m.skin([rim(r - lip, -half, -1.4), rim(r, -half + lip, 0), rim(r, half - lip, 0), rim(r - lip, half, 1.4)], true);
  for (const s of [-1, 1]) {
    const ringOf = (q: number): V3[] => Array.from({ length: 44 }, (_, k) => [x + Math.cos((k / 44) * Math.PI * 2) * q, y + Math.sin((k / 44) * Math.PI * 2) * q, z + s * half]);
    m.fan([x, y, z + s * half], [0, 0, s], ringOf(r - lip), "wheel", tint);
  }
}

/** Un botoncito redondeado sobre una cara. */
function dome(m: Parts, at: V3, r: number, tall: number, material: "wing" | "led", tint: readonly [number, number, number], n: V3 = [0, 0, 1]): void {
  const [u, v]: [V3, V3] = n[0] ? [[0, 0, -1], [0, 1, 0]] : [[1, 0, 0], [0, 1, 0]];
  const rings = [0, 0.4, 0.75, 1].map((k) => {
    const a = k * (Math.PI / 2);
    return Array.from({ length: 10 }, (_, i) => {
      const t = (i / 10) * Math.PI * 2;
      const out = add(scale(u, Math.cos(t)), scale(v, Math.sin(t)));
      return m.vertex(add(at, add(scale(out, r * Math.cos(a)), scale(n, tall * Math.sin(a)))), add(scale(out, Math.cos(a)), scale(n, Math.sin(a) + 0.05)), [0, 0], tint, material);
    });
  });
  m.skin(rings, true);
}

/** Una arandela de frente a quien mira. Con el radio de adentro en cero es una tapita. */
function ring(m: Parts, r: number, inner: number, tall: number, material: "steel" | "dark"): void {
  const tint = material === "dark" ? rgb("#050505") : ([1, 1, 1] as const);
  const circle = (q: number, z: number, n: (c: number, s: number) => V3) =>
    Array.from({ length: 20 }, (_, k) => {
      const [c, s] = [Math.cos((k / 20) * Math.PI * 2), Math.sin((k / 20) * Math.PI * 2)];
      return m.vertex([c * q, s * q, z], n(c, s), [0, 0], tint, material);
    });
  m.skin([circle(r, 0, (c, s) => [c, s, 0]), circle(r - 0.015, tall, (c, s) => [c * 0.6, s * 0.6, 0.8]), circle(inner, tall, () => [0, 0, 1])], true);
}

/** La placa del dial y las leyendas de arriba. */
export function paintRadio(brand: ImageBitmap): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = RADIO_SHEET;
  const ctx = canvas.getContext("2d")!;
  const [w, tall] = [CELL.dial[2], CELL.dial[3]];
  const paper = "#d9d6cf";
  const line = "#1b1a19";
  /** Helvética angosta, como la de la placa: la letra se dibuja y se aprieta. */
  const write = (text: string, x: number, y: number, size: number, { squeeze = 0.8, color = paper, weight = 700, align = "center" as CanvasTextAlign } = {}) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(squeeze, 1);
    ctx.font = `${weight} ${size}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(text, 0, 0);
    ctx.restore();
  };

  ctx.fillStyle = "#6f6b66";
  ctx.fillRect(0, 0, w + 12, tall);
  const metal = ctx.createLinearGradient(0, 0, w, tall);
  metal.addColorStop(0, "rgb(255 250 240 / 0.07)");
  metal.addColorStop(0.5, "rgb(0 0 0 / 0)");
  metal.addColorStop(1, "rgb(0 0 0 / 0.1)");
  ctx.fillStyle = metal;
  ctx.fillRect(0, 0, w, tall);

  // La marca viene en blanco: se la tiñe del mismo gris claro que lo demás.
  const logo = document.createElement("canvas");
  [logo.width, logo.height] = [brand.width, brand.height];
  const ink = logo.getContext("2d")!;
  ink.drawImage(brand, 0, 0);
  ink.globalCompositeOperation = "source-in";
  ink.fillStyle = paper;
  ink.fillRect(0, 0, logo.width, logo.height);
  ctx.drawImage(logo, 78, 50, w - 156, ((w - 156) * brand.height) / brand.width);

  ctx.strokeStyle = line;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(28, 140, 196, 62, 31);
  ctx.stroke();
  write("TUNE", 142, 187, 45);
  write("W-223", w - 34, 184, 31, { align: "right", weight: 500, squeeze: 0.95 });
  write("AM", 104, 272, 58);
  write("FM", 252, 272, 58);

  const [from, to] = [318, 892];
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  for (let i = 0; i <= 10; i++) {
    const y = lerp(from, to, i / 10);
    ctx.moveTo(26, y);
    ctx.lineTo(SLOT.u0 * w - 18, y);
    ctx.moveTo(SLOT.u1 * w + 18, y);
    ctx.lineTo(w - 24, y);
  }
  ctx.stroke();
  // Los números cortan la raya que les pasa por detrás.
  const mark = (text: string, x: number, k: number) => {
    const y = lerp(from, to, k);
    ctx.fillStyle = "#6e6a65";
    const half = text.length * 13 + 5;
    ctx.fillRect(x - half, y - 21, half * 2, 42);
    write(text, x, y + 18, 51);
  };
  for (const [text, k] of [["16", 0.05], ["13", 0.17], ["10", 0.37], ["8", 0.53], ["7", 0.63], ["6", 0.77], ["5.3", 0.92]] as const) mark(text, 104, k);
  for (const [text, k] of [["108", 0.05], ["106", 0.21], ["102", 0.36], ["97", 0.54], ["92", 0.72], ["88", 0.9]] as const) mark(text, 252, k);
  write("X100", 104, 940, 34, { weight: 500 });
  write("KHz", 104, 976, 40, { weight: 500 });
  write("MHz", 252, 970, 40, { weight: 500 });
  // La ranura: negra, con el canto de arriba y el izquierdo en sombra y el derecho con un filo de luz.
  const slot = (SLOT.u1 - SLOT.u0) * w;
  const groove = (dx: number, dy: number, grow: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(SLOT.u0 * w - grow + dx, SLOT.v0 * tall - slot / 2 - grow + dy, slot + grow * 2, (SLOT.v1 - SLOT.v0) * tall + slot + grow * 2, slot / 2 + grow);
    ctx.fill();
  };
  groove(2, 2, 2, "rgb(255 248 235 / 0.28)");
  groove(-1, -1, 1, "#0a0a0a");
  groove(0, 0, 0, "#050505");
  groove(slot * 0.22, 6, -slot * 0.2, "#16110f");

  write("VOLUMEN", 1010, 62, 56, { align: "right", color: "#1d1b19", squeeze: 0.95 });
  write("AM", 548, 114, 34, { color: "#1d1b19" });
  write("FM", 676, 114, 34, { color: "#1d1b19" });
  return canvas;
}
