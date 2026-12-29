// Hornea el living: arma la casa, le calcula la luz y deja `living.bin` y `jardin.webp` en `src/assets/saladillo`.
//
//   node horno/hornear.ts [muestras]
//
// Hace falta un compilador de C++ y, para el jardín, Python con Pillow. Sólo se corre si cambia algo de la casa:
// el juego usa lo ya horneado.

import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { garden, VIEWS } from "./garden.ts";
import { KINDS } from "./kinds.ts";
import { STRIDE, facade, house, table, type Part } from "./house.ts";
import { pack } from "./pack.ts";

const here = fileURLToPath(new URL(".", import.meta.url));
const assets = join(here, "../src/assets/saladillo/");
const work = process.env.HORNO ?? join(tmpdir(), "horno-saladillo");
mkdirSync(work, { recursive: true });
const [spp = "400", ...only] = process.argv.slice(2);

const t0 = performance.now();
const { solid: whole, glass } = house();
const { seen: solid, hidden } = facing(whole);
const wall = facade();
const top = table();
console.log(`casa: ${whole.vertices.length / STRIDE} vértices, a la vista ${solid.vertices.length / STRIDE} vértices (${Math.round(performance.now() - t0)} ms)`);

/**
 * Aparta los triángulos que dan la espalda desde cualquier lugar donde pueda estar la cámara: el dorso de los ladrillos,
 * de los platos, del ropero. Con el giro limitado no se ven nunca, así que sólo se usan para calcular la luz.
 */
function facing({ vertices: v, indices }: Part): { seen: Part; hidden: Part } {
  const eyes = [-260, 260].flatMap((x) => [-150, 130].flatMap((y) => [195, 1100].map((z) => [x, y, z] as const)));
  const split: [number[], number[]] = [[], []];
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t] * STRIDE, indices[t + 1] * STRIDE, indices[t + 2] * STRIDE];
    const [ux, uy, uz, wx, wy, wz] = [v[b] - v[a], v[b + 1] - v[a + 1], v[b + 2] - v[a + 2], v[c] - v[a], v[c + 1] - v[a + 1], v[c + 2] - v[a + 2]];
    const n = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
    const thin = [KINDS.screen, KINDS.dark, KINDS.woven, KINDS.print, KINDS.note].includes(v[a + 11] as never);
    const shown = thin || v[a + 12] > 9 || eyes.some(([x, y, z]) => n[0] * (x - v[a]) + n[1] * (y - v[a + 1]) + n[2] * (z - v[a + 2]) > 0);
    split[shown ? 0 : 1].push(indices[t], indices[t + 1], indices[t + 2]);
  }
  const [seen, hidden] = split.map((list): Part => {
    const names = new Map<number, number>();
    const out = new Uint32Array(list.length);
    list.forEach((i, k) => {
      let id = names.get(i);
      if (id === undefined) names.set(i, (id = names.size));
      out[k] = id;
    });
    const kept = new Float32Array(names.size * STRIDE);
    for (const [from, to] of names) kept.set(v.subarray(from * STRIDE, (from + 1) * STRIDE), to * STRIDE);
    return { vertices: kept, indices: out };
  });
  return { seen, hidden };
}

/** Lo que necesita el trazador de cada vértice: posición, normal, color y material. */
function plain({ vertices }: Part): Float32Array {
  const n = vertices.length / STRIDE;
  const out = new Float32Array(n * 11);
  const mean = new Map(Object.entries(JSON.parse(readFileSync(join(assets, "laminas.json"), "utf8")) as Record<string, number[]>));
  for (let i = 0; i < n; i++) {
    const at = i * STRIDE;
    out.set(vertices.subarray(at, at + 6), i * 11);
    const kind = vertices[at + 11];
    let tint: ArrayLike<number> = vertices.subarray(at + 8, at + 11);
    // Lo impreso lleva el color medio de su lámina.
    if (kind >= 13 && kind <= 15) {
      const [u, v] = [vertices[at + 6], vertices[at + 7]];
      const name = [...mean].find(([, [a, b, c, d]]) => u >= a - 0.002 && u <= c + 0.002 && v >= b - 0.002 && v <= d + 0.002)?.[0] ?? "faja";
      tint = SHEET_TONE[name] ?? [0.3, 0.26, 0.2];
    }
    out.set(tint as Float32Array, i * 11 + 6);
    out[i * 11 + 9] = kind;
  }
  return out;
}
const SHEET_TONE: Record<string, readonly number[]> = {
  escudo: [0.55, 0.55, 0.50], caballos: [0.20, 0.17, 0.12], jujuy: [0.33, 0.27, 0.16], manta: [0.08, 0.075, 0.055], isla: [0.34, 0.26, 0.15],
  greca: [0.27, 0.25, 0.18], ciervo: [0.33, 0.24, 0.15], flor: [0.28, 0.17, 0.13], paisaje: [0.25, 0.20, 0.15], sarten: [0.27, 0.24, 0.20], faja: [0.42, 0.40, 0.33],
};

const leaves = garden();
const others = [wall, top, hidden];
const outside = { vertices: new Float32Array(others.reduce((n, p) => n + (p.vertices.length / STRIDE) * 11, 0)), indices: new Uint32Array(others.reduce((n, p) => n + p.indices.length, 0)) };
{
  let [v, i] = [0, 0];
  for (const part of others) {
    part.indices.forEach((q, k) => { outside.indices[i + k] = q + v / 11; });
    i += part.indices.length;
    outside.vertices.set(plain(part), v);
    v += (part.vertices.length / STRIDE) * 11;
  }
}
const solidPlain = plain(solid);
// El cuadro de la partida ganada no siempre está: no hace sombra ni guarda luz propia, la toma de la pared.
const still = solid.indices.filter((v) => solid.vertices[v * STRIDE + 12] < 9);
const head = new Uint32Array([0x41534143, solid.vertices.length / STRIDE, still.length, outside.vertices.length / 11, outside.indices.length, leaves.vertices.length / 11, leaves.indices.length, VIEWS.length]);
const views = new Uint8Array(VIEWS.length * 36);
VIEWS.forEach((v, i) => {
  new Float32Array(views.buffer, i * 36, 5).set([v.z, v.x0, v.y0, v.x1, v.y1]);
  new Int32Array(views.buffer, i * 36 + 20, 4).set([v.w, v.h, i, i < 3 ? 1 : 2]);
});
const chunks = [head, solidPlain, still, outside.vertices, outside.indices, leaves.vertices, leaves.indices, views];
writeFileSync(join(work, "casa.bin"), Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength))));

const tracer = join(work, "tracer");
const source = join(here, "tracer.cpp");
const fresh = (() => { try { return statSync(tracer).mtimeMs > statSync(source).mtimeMs; } catch { return false; } })();
if (!fresh) execFileSync("c++", ["-O3", "-march=native", "-ffast-math", "-std=c++20", source, "-o", tracer], { stdio: "inherit" });
// Con sólo `empacar` se vuelve a guardar lo último que calculó.
if (only.join() !== "empacar") execFileSync(tracer, [join(work, "casa.bin"), join(work, "luz.bin"), spp, ...only], { stdio: "inherit" });

if (!only.length || only.includes("empacar")) {
  const { file, garden: sheet } = pack(solid, wall, glass, readFileSync(join(work, "luz.bin")), VIEWS);
  writeFileSync(join(assets, "living.bin"), file);
  writeFileSync(join(work, "jardin.raw"), sheet.data);
  execFileSync("python3", [join(here, "jardin.py"), join(work, "jardin.raw"), String(sheet.width), String(sheet.height), join(assets, "jardin.webp")], { stdio: "inherit" });
  console.log(`living.bin: ${(file.byteLength / 1e6).toFixed(2)} MB`);
}
