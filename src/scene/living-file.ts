// Cómo viaja el living ya horneado. El horno escribe `living.bin` con esto y el juego lo lee: la malla, la luz de
// cada vértice, la de la pared del fondo y lo que se refleja. Va todo en restas contra el anterior, y comprimido.

/** Un campo: cuántos componentes tiene cada elemento y de cuántos bytes. */
export interface Field { name: string; count: number; parts: number; bytes: 1 | 2 | 3; signed?: boolean }
export interface Contents {
  /** De dónde a dónde van las posiciones y los dibujos, para volver a sus medidas. */
  low: readonly number[];
  high: readonly number[];
  uv: readonly [number, number];
  wall: readonly [number, number];
  /** Ancho y alto de cada nivel del reflejo. */
  mirror: readonly (readonly [number, number])[];
  fields: readonly Field[];
}

/** Luces en escala logarítmica: de 2⁻¹⁰ a 2⁴, y el cero aparte. */
const LOW = -10;
const SPAN = 14;
export const toLog = (v: number, top: number): number => (v < 2 ** LOW ? 0 : Math.min(top, 1 + Math.round(((Math.log2(v) - LOW) / SPAN) * (top - 1))));
export const fromLog = (v: number, top: number): number => (v === 0 ? 0 : 2 ** (LOW + ((v - 1) / (top - 1)) * SPAN));
/** Cuánta luz: en 11 bits donde va a una lámina, en 8 en los vértices. */
export const FINE = 2047;
/** El color de la luz: cuánto más rojo y más azul que verde, en pasos de un doceavo de diafragma. */
export const TONE = 12;

const wrap = (bytes: number) => 2 ** (bytes * 8);

export function encode(fields: readonly Field[], data: Readonly<Record<string, ArrayLike<number>>>): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(fields.reduce((n, f) => n + f.count * f.parts * f.bytes, 0));
  let at = 0;
  for (const { name, count, parts, bytes } of fields) {
    const values = data[name];
    if (values.length !== count * parts) throw new Error(`${name}: ${values.length} valores y se esperaban ${count * parts}`);
    const mod = wrap(bytes);
    for (let p = 0; p < parts; p++) {
      let last = 0;
      for (let i = 0; i < count; i++) {
        const v = values[i * parts + p];
        const step = (((v - last) % mod) + mod) % mod;
        last = v;
        for (let b = 0; b < bytes; b++) out[at + b * count + i] = Math.floor(step / 256 ** b) & 255;
      }
      at += count * bytes;
    }
  }
  return out;
}

export function decode(fields: readonly Field[], raw: Uint8Array): Record<string, Int32Array> {
  const out: Record<string, Int32Array> = {};
  let at = 0;
  for (const { name, count, parts, bytes, signed } of fields) {
    const values = (out[name] = new Int32Array(count * parts));
    const mod = wrap(bytes);
    for (let p = 0; p < parts; p++) {
      let last = 0;
      for (let i = 0; i < count; i++) {
        let step = raw[at + i];
        if (bytes > 1) step += raw[at + count + i] * 256;
        if (bytes > 2) step += raw[at + 2 * count + i] * 65536;
        last = (last + step) % mod;
        values[i * parts + p] = signed && last >= mod / 2 ? last - mod : last;
      }
      at += count * bytes;
    }
  }
  if (at !== raw.length) throw new Error("living.bin está cortado");
  return out;
}

const MAGIC = 0x4c444153;
/** Encabezado en JSON y atrás los datos; todo comprimido con gzip. */
export function join(contents: Contents, body: Uint8Array): Uint8Array<ArrayBuffer> {
  const text = new TextEncoder().encode(JSON.stringify(contents));
  const out = new Uint8Array(8 + text.length + body.length);
  new DataView(out.buffer).setUint32(0, MAGIC, true);
  new DataView(out.buffer).setUint32(4, text.length, true);
  out.set(text, 8);
  out.set(body, 8 + text.length);
  return out;
}

export async function open(file: Uint8Array<ArrayBuffer>): Promise<{ contents: Contents; data: Record<string, Int32Array> }> {
  const raw = new Uint8Array(await new Response(new Blob([file]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  const view = new DataView(raw.buffer);
  if (view.getUint32(0, true) !== MAGIC) throw new Error("living.bin no es del living");
  const size = view.getUint32(4, true);
  const contents = JSON.parse(new TextDecoder().decode(raw.subarray(8, 8 + size))) as Contents;
  return { contents, data: decode(contents.fields, raw.subarray(8 + size)) };
}
