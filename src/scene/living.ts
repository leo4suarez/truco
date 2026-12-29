// El living de Saladillo en la placa. La forma y la luz vienen horneadas en `living.bin`; los materiales se dibujan
// acá, una sola vez. Se arma recién cuando alguien elige ese ambiente: quien juega en el bar no baja nada de esto.

import { draw, effect, frame, geometry, sampler, target, texture, uniforms, type Gpu, type Target, type Texture } from "vgpu";
import gardenSheet from "../assets/saladillo/jardin.webp";
import printSheet from "../assets/saladillo/laminas.webp";
import baked from "../assets/saladillo/living.bin?url";
import { PHONE } from "./device.ts";
import { buildMips, copyInto, mippedTexture, upload } from "./gpu.ts";
import { FINE, TONE, fromLog, open } from "./living-file.ts";
import shader from "./shaders/living.wgsl";
import materialShader from "./shaders/living-materials.wgsl";
import wallShader from "./shaders/living-wall.wgsl";

type Offscreen = Target & { destroy(): void };

/** Lado de cada material y de la pared entera. En el teléfono alcanza con la mitad: son cuatro veces menos memoria. */
const SKIN = PHONE ? 384 : 768;
const WALL: readonly [number, number] = PHONE ? [1700, 910] : [3400, 1820];
/** Lo que mide la baldosa de cada material: lo mismo que `TILE` en `living.wgsl`. */
const TILE = [58, 34, 46, 30, 34, 9, 38, 44, 46, 30, 34, 11, 34, 104, 42];
/** Rincón de arriba a la izquierda de la pared, ancho y alto (para abajo). */
const WALL_RECT = [-339, 130, 679, -364];

async function sheet(gpu: Gpu, url: string, label: string, half: boolean): Promise<Texture> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`No se pudo traer ${url}: ${response.status}`);
  const full = await createImageBitmap(await response.blob(), { premultiplyAlpha: "none" });
  const [w, h] = half ? [full.width >> 1, full.height >> 1] : [full.width, full.height];
  const tex = mippedTexture(gpu, [w, h], label);
  if (half) {
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(full, 0, 0, w, h);
    upload(gpu, canvas, tex);
  } else gpu.gpu.queue.copyExternalImageToTexture({ source: full }, { texture: tex.gpu, premultipliedAlpha: false }, [w, h]);
  full.close();
  buildMips(gpu, tex);
  return tex;
}

/** Dibuja una lámina en franjas, para no trabar la placa con una sola pasada larguísima. */
async function paint(gpu: Gpu, code: typeof wallShader, bake: Record<string, unknown>, size: readonly [number, number], into: Texture, layer: number, strips: number): Promise<void> {
  const temp = target(gpu, { size: [...size], format: "rgba8unorm", label: "horno" }) as Offscreen;
  const pass = effect(gpu, code, { label: "horno", set: { bake } as never });
  await pass.compile(temp);
  for (let i = 0; i < strips; i++) {
    const [y0, y1] = [i, i + 1].map((k) => Math.floor((size[1] * k) / strips));
    frame(gpu, (f) => f.pass({ target: temp, clear: i === 0, scissor: [0, y0, size[0], y1 - y0] }, pass));
    if (strips > 1) await gpu.gpu.queue.onSubmittedWorkDone();
  }
  copyInto(gpu, temp.color, into, layer);
  pass.dispose();
  temp.destroy();
}

async function materials(gpu: Gpu): Promise<{ skins: Texture; reliefs: Texture; wall_color: Texture; wall_relief: Texture }> {
  const side: [number, number] = [SKIN, SKIN];
  const [skins, reliefs] = ["colores", "relieves"].map((name) => mippedTexture(gpu, side, `living-${name}`, TILE.length));
  const [wall_color, wall_relief] = ["color", "relieve"].map((name) => mippedTexture(gpu, WALL, `living-pared-${name}`));
  for (const [i, spare] of TILE.entries())
    await Promise.all([skins, reliefs].map((into, pass_index) => paint(gpu, materialShader, { layer: i, pass_index, texel: 1 / SKIN, spare }, side, into, i, 1)));
  const texel = WALL_RECT[2] / WALL[0];
  await paint(gpu, wallShader, { rect: WALL_RECT, texel, pass_index: 0, spare: [0, 0] }, WALL, wall_color, 0, 4);
  await paint(gpu, wallShader, { rect: WALL_RECT, texel, pass_index: 1, spare: [0, 0] }, WALL, wall_relief, 0, 12);
  for (const t of [skins, reliefs, wall_color, wall_relief]) buildMips(gpu, t);
  return { skins, reliefs, wall_color, wall_relief };
}

const pun = new DataView(new ArrayBuffer(4));
/** Un número en 16 bits con coma, como lo guarda la placa. */
export function half(v: number): number {
  pun.setFloat32(0, v);
  const x = pun.getUint32(0);
  const sign = (x >>> 16) & 0x8000;
  const e = ((x >>> 23) & 255) - 112;
  if (e <= 0) return sign;
  return e >= 31 ? sign | 0x7bff : sign | (e << 10) | ((x >>> 13) & 1023);
}

/** Los vértices como los lee `vs_main`: 36 bytes cada uno. */
export function packed(data: Record<string, Int32Array>): { vertices: Uint8Array<ArrayBuffer>; indices: Uint32Array<ArrayBuffer> } {
  const { place, normal, uv, tint, kind, gloss, ao, day, dayTone, dayDir, lamp, lampTone, lampDir, corner, others } = data;
  const n = kind.length;
  const vertices = new Uint8Array(n * 36);
  const words = new Uint16Array(vertices.buffer);
  const small = new Int8Array(vertices.buffer);
  for (let i = 0; i < n; i++) {
    const [w, b] = [i * 18, i * 36];
    for (let k = 0; k < 3; k++) words[w + k] = place[i * 3 + k];
    for (let k = 0; k < 2; k++) {
      words[w + 4 + k] = normal[i * 2 + k];
      words[w + 6 + k] = uv[i * 2 + k];
      small[b + 24 + k] = dayTone[i * 2 + k];
      small[b + 26 + k] = lampTone[i * 2 + k];
    }
    for (let k = 0; k < 3; k++) {
      vertices[b + 16 + k] = tint[i * 3 + k];
      small[b + 28 + k] = dayDir[i * 3 + k];
      small[b + 32 + k] = lampDir[i * 3 + k];
    }
    vertices[b + 19] = gloss[i];
    vertices[b + 20] = kind[i];
    vertices[b + 21] = ao[i];
    vertices[b + 22] = day[i];
    vertices[b + 23] = lamp[i];
  }
  const indices = new Uint32Array(corner.length * 3);
  corner.forEach((c, t) => indices.set([c, c + others[t * 2], c + others[t * 2 + 1]], t * 3));
  return { vertices, indices };
}

export interface Mood {
  /** Luz del día, 1 como viene, y la cálida de la casa, que viene apagada. */
  day: number;
  lamps: number;
  time: number;
  /** El cuadro de la partida ganada: dónde, cuánto se inclina, a qué altura está el clavo. */
  hung: readonly [number, number, number, number];
  /** Su lámpara y cuánto está escrito. */
  win: readonly [number, number];
  /** Cuánto retrocede el living entero para hacerle lugar a la mesa de la partida. */
  back: number;
}

export type Living = Awaited<ReturnType<typeof bringLiving>>;

export async function bringLiving(gpu: Gpu, shared: { scene: unknown; screen: Target }) {
  const bring = async () => {
    const response = await fetch(baked);
    if (!response.ok) throw new Error(`No se pudo traer el living: ${response.status}`);
    return open(new Uint8Array(await response.arrayBuffer()));
  };
  const [{ contents, data }, prints, garden, painted] = await Promise.all([bring(), sheet(gpu, printSheet, "living-laminas", PHONE), sheet(gpu, gardenSheet, "living-jardin", false), materials(gpu)]);

  // La luz de la pared: cuatro láminas, una por cada mitad de cada luz.
  const [w, h] = contents.wall;
  const half4 = new Uint16Array(w * h * 16);
  const glow = (tone: Int32Array, light: Int32Array, i: number, k: number) => {
    const g = fromLog(light[i], FINE);
    return k === 1 ? g : g * 2 ** (tone[i * 2 + (k >> 1)] / TONE);
  };
  for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) {
    half4[i * 4 + k] = half(glow(data.wallDayTone, data.wallDay, i, k));
    half4[(w * h + i) * 4 + k] = half(data.wallDayDir[i * 3 + k] / 127);
    half4[(2 * w * h + i) * 4 + k] = half(glow(data.wallLampTone, data.wallLamp, i, k));
    half4[(3 * w * h + i) * 4 + k] = half(data.wallLampDir[i * 3 + k] / 127);
  }
  for (let i = 0; i < w * h; i++) half4[i * 4 + 3] = half(data.wallAo[i] / 248);
  const wall_light = texture(gpu, { kind: "2d-array", size: [w, h], layers: 4, format: "rgba16float", usage: ["texture_binding", "copy_dst"], label: "living-luz" });
  gpu.gpu.queue.writeTexture({ texture: wall_light.gpu }, half4, { bytesPerRow: w * 8, rowsPerImage: h }, [w, h, 4]);

  const { mirror } = contents;
  const house = texture(gpu, { kind: "2d-array", size: [...mirror[0]], layers: 2, format: "rgba16float", usage: ["texture_binding", "copy_dst"], mipLevelCount: mirror.length, label: "living-reflejo" });
  let from = 0;
  mirror.forEach(([mw, mh], mipLevel) => {
    for (const side of [0, 1]) {
      const out = new Uint16Array(mw * mh * 4);
      for (let i = 0; i < mw * mh; i++) {
        const g = fromLog(data.mirrorLight[(from + i) * 2 + side], FINE);
        const tone = (k: number) => 2 ** (data.mirrorTone[(from + i) * 4 + side * 2 + k] / TONE);
        out.set([half(g * tone(0)), half(g), half(g * tone(1)), half(1)], i * 4);
      }
      gpu.gpu.queue.writeTexture({ texture: house.gpu, mipLevel, origin: [0, 0, side] }, out, { bytesPerRow: mw * 8 }, [mw, mh]);
    }
    from += mw * mh;
  });

  const { low, high, uv } = contents;
  const living = uniforms(gpu, {
    look: [1, 0, 0, 0], hung: [0, 400, 0, 0], win: [0, 0, 0, 0],
    low: [low[0], low[1], low[2], uv[0]], size: [high[0] - low[0], high[1] - low[1], high[2] - low[2], uv[1] - uv[0]],
  });
  const linear = { minFilter: "linear", magFilter: "linear", mipmapFilter: "linear" } as const;
  const smp = sampler(gpu, { ...linear, addressModeU: "repeat", addressModeV: "repeat", maxAnisotropy: PHONE ? 2 : 8 });
  const clamped = sampler(gpu, { ...linear, maxAnisotropy: PHONE ? 2 : 8 });
  const base = { scene: shared.scene, living };
  const lit = { ...base, clamped, house };
  const { vertices, indices } = packed(data);
  const room = draw(gpu, {
    label: "living", shader, entry: { vertex: "vs_main", fragment: "fs_main" },
    geometry: geometry(gpu, {
      label: "living", indices,
      buffers: [{
        data: vertices, stride: 36,
        attributes: {
          place: { format: "unorm16x4", offset: 0 }, oct: { format: "snorm16x2", offset: 8 }, uv: { format: "unorm16x2", offset: 12 }, tint: { format: "unorm8x4", offset: 16 },
          what: { format: "uint8x4", offset: 20 }, tone: { format: "sint8x4", offset: 24 }, day_to: { format: "snorm8x4", offset: 28 }, lamp_to: { format: "snorm8x4", offset: 32 },
        },
      }],
    }),
    set: { ...lit, smp, skins: painted.skins, reliefs: painted.reliefs, prints, note: prints, wall_light } as never,
  });
  const plain = (values: Int32Array) => Float32Array.from(values, (v) => v / 1000);
  const wall = draw(gpu, {
    label: "living-pared", shader, entry: { vertex: "vs_wall", fragment: "fs_wall" },
    geometry: geometry(gpu, { label: "living-pared", indices: Uint32Array.from(data.facadeIndex), buffers: [{ data: plain(data.facade), stride: 12, attributes: { position: { format: "float32x3", offset: 0 } } }] }),
    set: { ...lit, smp, ...painted, wall_light } as never,
  });
  const outside = draw(gpu, { label: "living-jardin", shader, entry: { vertex: "vs_garden", fragment: "fs_garden" }, vertices: 6, set: { ...base, clamped, garden } as never });
  const panes = draw(gpu, {
    label: "living-vidrios", shader, entry: { vertex: "vs_glass", fragment: "fs_glass" },
    geometry: geometry(gpu, {
      label: "living-vidrios", indices: Uint32Array.from(data.glassIndex),
      buffers: [{ data: plain(data.glass), stride: 32, attributes: { position: { format: "float32x3", offset: 0 }, normal: { format: "float32x3", offset: 12 }, uv: { format: "float32x2", offset: 24 } } }],
    }),
    set: lit as never,
    depth: { write: false }, blend: { color: { src: "one", dst: "one-minus-src-alpha" }, alpha: { src: "zero", dst: "one" } },
  });
  const all = [room, wall, outside, panes];
  await Promise.all(all.map((d) => d.compile(shared.screen)));

  return {
    /** En el orden en que conviene dibujarlas: lo de adelante tapa a lo de atrás, y los vidrios al final. */
    all,
    triangles: indices.length / 3,
    house,
    /** La tinta de la partida ganada. */
    ink: (note: Texture) => room.set({ note }),
    set: ({ day, lamps, time, hung, win, back }: Mood) => living.set({ look: [day, lamps, 0, time], hung: [...hung], win: [...win, back, 0] }),
  };
}
