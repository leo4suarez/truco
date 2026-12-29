// De lo que sale del trazador a lo que baja el juego.

import { gzipSync } from "node:zlib";
import { FINE, TONE, encode, join, toLog, type Contents, type Field } from "../src/scene/living-file.ts";
import { STRIDE, type Part } from "./house.ts";
import { KINDS } from "./kinds.ts";

const WALL = [680, 364] as const;
const MIRROR = Array.from({ length: 6 }, (_, i) => [256 >> i, 128 >> i] as const);
/** Lo que guarda el trazador en cada punto: día, su dirección, lámpara, su dirección, cuánto está a cielo abierto y si vale. */
const BAKED = 14;
/** Qué tan clara queda la pared con cada luz al máximo de lo normal. */
const LEVEL = { day: 0.165, lamp: 0.15 };

interface View { z: number; w: number; h: number }

export function pack(solid: Part, wall: Part, glass: Part, light: Buffer, views: readonly View[]) {
  const floats = new Float32Array(light.buffer.slice(light.byteOffset, light.byteOffset + light.byteLength));
  const count = solid.vertices.length / STRIDE;
  let at = 0;
  const take = (n: number) => floats.subarray(at, (at += n));
  const baked = take(count * BAKED);
  const map = take(WALL[0] * WALL[1] * BAKED);
  const mirror = MIRROR.map(([w, h]) => ({ day: take(w * h * 3), lamp: take(w * h * 3) }));
  const layers = views.map((v) => take(v.w * v.h * 4));
  if (at !== floats.length) throw new Error(`Sobran ${floats.length - at} números en lo que calculó el trazador`);

  // Las dos luces, llevadas a la misma escala: la pared alrededor de la chimenea es la referencia.
  const mean = (k: number) => {
    let [sum, n] = [0, 0];
    for (let y = 60; y < 240; y++) for (let x = 200; x < 480; x++) {
      if (Math.abs(x - 340) < 54 && y > 125) continue;
      const i = (y * WALL[0] + x) * BAKED + k;
      sum += ((map[i] * 0.545 * 0.3 + map[i + 1] * 0.475 * 0.59 + map[i + 2] * 0.305 * 0.11) / Math.PI);
      n++;
    }
    return sum / n;
  };
  const gain = { day: LEVEL.day / mean(0), lamp: LEVEL.lamp / mean(6) };
  console.log("escala", gain);

  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  const reach = [Infinity, -Infinity];
  const v = solid.vertices;
  const printed = (kind: number) => (kind >= KINDS.print && kind <= KINDS.woven) || kind === KINDS.note;
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) {
      low[k] = Math.min(low[k], v[i * STRIDE + k]);
      high[k] = Math.max(high[k], v[i * STRIDE + k]);
    }
    if (!printed(v[i * STRIDE + 11])) for (let k = 0; k < 2; k++) {
      reach[0] = Math.min(reach[0], v[i * STRIDE + 6 + k]);
      reach[1] = Math.max(reach[1], v[i * STRIDE + 6 + k]);
    }
  }
  const octa = (x: number, y: number, z: number): [number, number] => {
    const l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
    let [a, b] = [x / l, y / l];
    if (z < 0) [a, b] = [(1 - Math.abs(b)) * (a >= 0 ? 1 : -1), (1 - Math.abs(a)) * (b >= 0 ? 1 : -1)];
    return [Math.round(a * 1023), Math.round(b * 1023)];
  };
  const place = new Uint16Array(count * 3);
  const normal = new Int16Array(count * 2);
  const uv = new Uint16Array(count * 2);
  const tint = new Uint8Array(count * 3);
  const kind = new Uint8Array(count);
  const gloss = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const q = v.subarray(i * STRIDE, (i + 1) * STRIDE);
    for (let k = 0; k < 3; k++) place[i * 3 + k] = Math.round(((q[k] - low[k]) / (high[k] - low[k])) * 65535);
    normal.set(octa(q[3], q[4], q[5]), i * 2);
    // Lo impreso va en fracciones de su lámina; la hoja, en centímetros; el resto, en medidas de la casa.
    for (let k = 0; k < 2; k++) uv[i * 2 + k] = Math.round((q[11] === KINDS.note ? (q[6 + k] + 1) / 16 : printed(q[11]) ? q[6 + k] : (q[6 + k] - reach[0]) / (reach[1] - reach[0])) * 65535);
    for (let k = 0; k < 3; k++) tint[i * 3 + k] = Math.round(Math.sqrt(Math.min(1, Math.max(0, q[8 + k]))) * 255);
    kind[i] = q[11] + (q[12] > 9 ? 32 * (q[12] - 29) : 0);
    gloss[i] = Math.round((q[12] > 9 ? 0.75 : q[12]) * 255);
  }

  const tone = (c: number, g: number) => Math.max(-100, Math.min(100, Math.round(Math.log2(Math.max(c, 1e-5) / Math.max(g, 1e-5)) * TONE)));
  const lights = (from: Float32Array, n: number, top: number, turn: number) => {
    const [day, dayTone, dayDir, lamp, lampTone, lampDir, ao] = [new Uint16Array(n), new Int8Array(n * 2), new Int8Array(n * 3), new Uint16Array(n), new Int8Array(n * 2), new Int8Array(n * 3), new Uint8Array(n)];
    for (let i = 0; i < n; i++) {
      const q = from.subarray(i * BAKED, (i + 1) * BAKED);
      for (const [level, colour, dir, k, g] of [[day, dayTone, dayDir, 0, gain.day], [lamp, lampTone, lampDir, 6, gain.lamp]] as const) {
        level[i] = toLog(q[k + 1] * g, top);
        // A oscuras el color no se ve, y guardarlo sería guardar ruido.
        if (level[i]) { colour[i * 2] = tone(q[k], q[k + 1]); colour[i * 2 + 1] = tone(q[k + 2], q[k + 1]); }
        for (let c = 0; c < 3; c++) dir[i * 3 + c] = Math.round(q[k + 3 + c] * turn) * Math.round(127 / turn);
      }
      ao[i] = Math.round(Math.min(1, q[12]) * 31) * 8;
    }
    return { day, dayTone, dayDir, lamp, lampTone, lampDir, ao };
  };
  const own = lights(baked, count, 255, 21);
  const flat = lights(map, WALL[0] * WALL[1], FINE, 21);
  const tris = solid.indices.length / 3;
  const corner = new Int32Array(tris);
  const others = new Int32Array(tris * 2);
  // Los triángulos: cada uno contra el anterior, y sus otras dos puntas contra la primera.
  for (let t = 0; t < tris; t++) {
    corner[t] = solid.indices[t * 3];
    others[t * 2] = solid.indices[t * 3 + 1] - corner[t];
    others[t * 2 + 1] = solid.indices[t * 3 + 2] - corner[t];
  }
  const cells = mirror.reduce((n, m) => n + m.day.length / 3, 0);
  const [mirrorLight, mirrorTone] = [new Uint16Array(cells * 2), new Int8Array(cells * 4)];
  let put = 0;
  for (const { day, lamp } of mirror) for (let i = 0; i < day.length; i += 3) {
    [[day, gain.day], [lamp, gain.lamp]].forEach((pair, side) => {
      const [from, k] = pair as [Float32Array, number];
      mirrorLight[put * 2 + side] = toLog(from[i + 1] * k, FINE);
      mirrorTone[put * 4 + side * 2] = tone(from[i], from[i + 1]);
      mirrorTone[put * 4 + side * 2 + 1] = tone(from[i + 2], from[i + 1]);
    });
    put++;
  }

  const pixels = WALL[0] * WALL[1];
  const lit = (name: string, n: number, bytes: 1 | 2): Field[] => {
    const of = (what: string) => (name ? name + what[0].toUpperCase() + what.slice(1) : what);
    return ["day", "lamp"].flatMap((w): Field[] => [{ name: of(w), count: n, parts: 1, bytes }, { name: of(`${w}Tone`), count: n, parts: 2, bytes: 1, signed: true }, { name: of(`${w}Dir`), count: n, parts: 3, bytes: 1, signed: true }]).concat({ name: of("ao"), count: n, parts: 1, bytes: 1 });
  };
  const fields: Field[] = [
    { name: "place", count, parts: 3, bytes: 2 }, { name: "normal", count, parts: 2, bytes: 2, signed: true }, { name: "uv", count, parts: 2, bytes: 2 },
    { name: "tint", count, parts: 3, bytes: 1 }, { name: "kind", count, parts: 1, bytes: 1 }, { name: "gloss", count, parts: 1, bytes: 1 }, ...lit("", count, 1),
    { name: "corner", count: tris, parts: 1, bytes: 3 }, { name: "others", count: tris, parts: 2, bytes: 3, signed: true }, ...lit("wall", pixels, 2),
    { name: "mirrorLight", count: cells, parts: 2, bytes: 2 }, { name: "mirrorTone", count: cells, parts: 4, bytes: 1, signed: true },
    { name: "facade", count: wall.vertices.length / STRIDE, parts: 3, bytes: 3, signed: true }, { name: "facadeIndex", count: wall.indices.length, parts: 1, bytes: 2 },
    { name: "glass", count: glass.vertices.length / STRIDE, parts: 8, bytes: 3, signed: true }, { name: "glassIndex", count: glass.indices.length, parts: 1, bytes: 2 },
  ];
  // Lo poco que no va comprimido en cajas: a milésimas.
  const thousandths = (part: Part, parts: number) => {
    const n = part.vertices.length / STRIDE;
    const out = new Int32Array(n * parts);
    for (let i = 0; i < n; i++) for (let k = 0; k < parts; k++) out[i * parts + k] = Math.round(part.vertices[i * STRIDE + k] * 1000);
    return out;
  };
  const contents: Contents = { low, high, uv: [reach[0], reach[1]], wall: WALL, mirror: MIRROR, fields };
  const body = encode(fields, {
    place, normal, uv, tint, kind, gloss, ...own, corner, others, mirrorLight, mirrorTone,
    ...Object.fromEntries(Object.entries(flat).map(([k, v]) => [`wall${k[0].toUpperCase()}${k.slice(1)}`, v])),
    facade: thousandths(wall, 3), facadeIndex: wall.indices, glass: thousandths(glass, 8), glassIndex: glass.indices,
  });
  return { file: gzipSync(join(contents, body), { level: 9 }), garden: sheet(layers, views) };
}

/** Las capas del jardín, en una sola lámina, tal cual salen: rojo, verde, azul y cuánto tapa. */
function sheet(layers: readonly Float32Array[], views: readonly View[]) {
  const width = Math.max(...views.map((v) => v.w)) * 2;
  const rows = [views.slice(0, 3), views.slice(3)];
  const height = Math.max(...rows.map((r) => r.reduce((n, v) => n + v.h, 0)));
  const data = new Float32Array(width * height * 4);
  rows.forEach((row, side) => {
    let y0 = 0;
    row.forEach((v, i) => {
      const from = layers[side * 3 + i];
      for (let y = 0; y < v.h; y++) data.set(from.subarray(y * v.w * 4, (y + 1) * v.w * 4), ((y0 + y) * width + side * (width / 2)) * 4);
      y0 += v.h;
    });
  });
  return { data, width, height };
}
