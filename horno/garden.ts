// Lo que se ve por las ventanas: miles de hojas de verdad, con el sol atravesándolas. El horno lo pinta en capas,
// y en el juego cada capa queda a su distancia: al girar se mueven unas contra otras.

import { add, cross, normalize, scale, seeded, sub, type V3 } from "../src/scene/math.ts";
import { rgb, type Rgb } from "../src/scene/mesher.ts";
import { KINDS } from "./kinds.ts";
import views from "../src/scene/garden-views.json" with { type: "json" };

export interface Layer { vertices: number[]; indices: number[] }
/** Cada capa: a qué distancia queda, qué rectángulo cubre y cuántos puntos tiene. */
export const VIEWS = views as readonly { z: number; x0: number; y0: number; x1: number; y1: number; w: number; h: number }[];

export function garden(): { vertices: Float32Array; indices: Uint32Array } {
  const [v, ix]: [number[], number[]] = [[], []];
  const random = seeded(77);
  const between = (a: number, b: number) => a + (b - a) * random();
  const bell = () => (random() + random() + random()) / 1.5 - 1;
  let layer = 0;
  const vertex = (p: V3, n: V3, c: Rgb, kind: number) => { v.push(...p, ...n, ...c, kind, layer); return v.length / 11 - 1; };
  const leaf = (at: V3, dir: V3, long: number, wide: number, tone: Rgb) => {
    const face = normalize([bell(), Math.abs(bell()) + 0.35, bell()]);
    const side = normalize(cross(dir, face));
    const up = normalize(cross(side, dir));
    const tip = add(add(at, scale(dir, long)), scale([0, -1, 0], long * 0.16));
    const mid = add(add(at, scale(dir, long * 0.42)), scale(up, -wide * 0.12));
    const n = [normalize(add(up, scale(side, 0.35))), normalize(sub(up, scale(side, 0.35)))];
    for (const s of [0, 1]) {
      const edge = add(add(at, scale(dir, long * 0.45)), scale(side, (s ? 1 : -1) * wide * 0.5));
      const ids = [at, edge, tip, mid].map((p) => vertex(p, n[s ? 0 : 1], tone, KINDS.leaf));
      ix.push(ids[0], ids[1], ids[3], ids[3], ids[1], ids[2]);
    }
  };
  const pick = (tones: readonly string[]): Rgb => {
    const c = rgb(tones[Math.floor(random() * tones.length)]);
    const k = between(0.7, 1.25);
    return [c[0] * k, c[1] * k, c[2] * k];
  };
  const stick = (points: readonly V3[], r0: number, r1: number, tone: Rgb) => {
    const rings = points.map((p, i) => {
      const dir = normalize(sub(points[Math.min(points.length - 1, i + 1)], points[Math.max(0, i - 1)]));
      const side = normalize(cross(dir, [0.1, 0.2, 1]));
      const up = cross(side, dir);
      const r = r0 + ((r1 - r0) * i) / (points.length - 1);
      return Array.from({ length: 6 }, (_, k) => {
        const n = add(scale(side, Math.cos(k * 1.047)), scale(up, Math.sin(k * 1.047)));
        return vertex(add(p, scale(n, r)), n, tone, KINDS.wood);
      });
    });
    for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < 6; k++) {
      const q = (k + 1) % 6;
      ix.push(rings[i][k], rings[i][q], rings[i + 1][q], rings[i][k], rings[i + 1][q], rings[i + 1][k]);
    }
  };
  /** Una rama que se va abriendo, con hojas todo a lo largo. */
  const spray = (at: V3, dir: V3, long: number, size: readonly [number, number], slim: number, tones: readonly string[], each: number, droop = 0.4) => {
    const points: V3[] = [at];
    let d = dir;
    const steps = 7;
    for (let i = 0; i < steps; i++) {
      d = normalize(add(d, [bell() * 0.28, bell() * 0.2 - droop * 0.16, bell() * 0.28]));
      points.push(add(points[i], scale(d, long / steps)));
    }
    stick(points, long * 0.011 + 0.12, 0.1, rgb("#6a5a46"));
    for (let i = 0; i < steps * each; i++) {
      const k = Math.min(steps - 1, Math.floor(random() * steps));
      const p = add(points[k], scale(sub(points[k + 1], points[k]), random()));
      const l = between(size[0], size[1]);
      leaf(p, normalize(add(add(d, [bell() * 1.3, bell() * 1.1 - droop, bell() * 1.3]), [0, 0, 0])), l, l * between(slim * 0.8, slim * 1.2), pick(tones));
    }
  };
  const ground = (x0: number, x1: number, z0: number, z1: number, y: number, tone: Rgb) => {
    const ids = [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]].map((p) => vertex(p as V3, [0, 1, 0], tone, KINDS.floor));
    ix.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
  };
  const lit = ["#8d9c4e", "#7d9550", "#6b8a4c", "#a3a95c", "#88a05c"];
  const cool = ["#5f8a5a", "#4f7d55", "#74985f", "#5b8468"];

  // 0. Izquierda, al fondo: más árboles y el pasto.
  layer = 0;
  ground(-1100, -60, -330, -1000, -150, rgb("#8e9a5a"));
  for (let i = 0; i < 520; i++) spray([between(-900, -120), between(-140, 230) * Math.sqrt(random()) - 20, between(-560, -400)], normalize([bell(), bell() + 0.2, bell()]), between(30, 60), [8, 15], 0.5, lit, 5);
  // 1. El árbol que tapa casi todo: cuelga desde arriba y deja pasar el cielo por los claros.
  layer = 1;
  stick([[-372, -170, -168], [-366, -90, -164], [-374, -20, -160], [-350, 60, -158], [-330, 130, -150]], 8, 4.5, rgb("#5b4c3c"));
  for (let i = 0; i < 1150; i++) {
    const at: V3 = [between(-500, -130), between(-62, 118), between(-176, -122)];
    const gap = Math.hypot((at[0] + 283) / 36, (at[1] + 30) / 34) < 1 || Math.hypot((at[0] + 402) / 30, (at[1] + 8) / 26) < 1 || Math.hypot((at[0] + 214) / 26, (at[1] + 44) / 22) < 1;
    if (gap && random() > 0.08) continue;
    if (at[1] < -20 && random() > 0.42 + (at[1] + 62) / 90) continue;
    spray(at, normalize([bell(), -0.5 + bell() * 0.6, bell() * 0.7]), between(13, 26), [3.0, 5.6], 0.36, lit, 7, 0.8);
  }
  // 2. Los arbustos sobre la pirca.
  layer = 2;
  for (let i = 0; i < 620; i++) spray([between(-470, -128), between(-150, -96) + 14 * bell(), between(-112, -72)], normalize([bell() * 0.7, 0.8 + random(), bell() * 0.5]), between(12, 30), [3.2, 6.4], 0.44, cool, 6, 0.2);
  for (let i = 0; i < 54; i++) for (let k = 0; k < 3; k++) {
    // La pirca: piedras sueltas, una por una.
    const [cx, cy, cz] = [-470 + i * 7 + (k % 2) * 3.5, -147 + k * 8.4, -58 + 3 * bell()];
    const [hx, hy, hz] = [between(3.2, 4.4), between(3.6, 4.5), 6];
    const tone = rgb(["#a39c8c", "#8d8678", "#b3ab98", "#968a76"][Math.floor(random() * 4)]);
    const ring = Array.from({ length: 7 }, (_, j) => Array.from({ length: 13 }, (_, q) => {
      const [a, b] = [(q / 12) * Math.PI * 2, (j / 6) * Math.PI - Math.PI / 2];
      const soft = (t: number) => Math.sign(t) * Math.abs(t) ** 0.55;
      const n: V3 = [Math.cos(b) * Math.cos(a), Math.sin(b), Math.cos(b) * Math.sin(a)];
      return vertex([cx + hx * soft(Math.cos(b)) * soft(Math.cos(a)), cy + hy * soft(Math.sin(b)), cz + hz * soft(Math.cos(b)) * soft(Math.sin(a))], n, tone, KINDS.stone);
    }));
    for (let j = 0; j < 6; j++) for (let q = 0; q < 12; q++) ix.push(ring[j][q], ring[j + 1][q], ring[j + 1][q + 1], ring[j][q], ring[j + 1][q + 1], ring[j][q + 1]);
  }
  // 3. Derecha, al fondo: el campo seco, la línea de árboles y el cielo blanco.
  layer = 3;
  ground(-100, 2600, -300, -3200, -152, rgb("#c2aa6c"));
  for (let i = 0; i < 700; i++) spray([between(60, 2200), -150 + Math.abs(bell()) * 95, between(-1500, -1050)], normalize([bell(), 0.4 + random(), bell()]), between(40, 90), [20, 38], 0.6, ["#5d7a5a", "#6c8866", "#4e6b52"], 5);
  // 4. Una rama fina que baja desde arriba.
  layer = 4;
  for (let i = 0; i < 420; i++) {
    const x = between(150, 520);
    const y = 96 - Math.abs(bell()) * (70 + 34 * Math.sin(x * 0.031)) + 4 * bell();
    spray([x, y, between(-170, -132)], normalize([bell(), -0.35 + bell() * 0.5, bell() * 0.6]), between(12, 26), [2.0, 4.2], 0.2, ["#4f7a62", "#5f8a72", "#456b58"], 11, 0.5);
  }
  // 5. El cerco: hojas anchas y largas, con alguna rosa china.
  layer = 5;
  for (let i = 0; i < 430; i++) {
    const x = between(120, 520);
    const top = -112 + 22 * Math.sin(x * 0.037 + 1) + (x > 300 ? 12 : 0);
    spray([x, top - 34 + 16 * bell(), between(-124, -74)], normalize([bell() * 0.6, 0.9 + random(), bell() * 0.5]), between(16, 34), [5, 10.5], 0.34, ["#5f9a68", "#4d8659", "#7aac74", "#5c9079"], 5, 0.1);
  }
  for (const [x, low, z] of [[168, 4, -72], [207, 9, -70], [226, 16, -72], [340, 5, -72], [372, 12, -70], [388, 3, -74], [352, 18, -70]] as const) {
    const y = -112 + 22 * Math.sin(x * 0.037 + 1) + (x > 300 ? 12 : 0) - low;
    for (let i = 0; i < 11; i++) leaf([x + bell(), y + bell(), z], normalize([Math.cos(i * 1.05), Math.sin(i * 1.05), 0.5 * random()]), between(3, 4.4), between(2.6, 3.4), rgb(i % 3 ? "#c93a30" : "#d9584a"));
  }
  return { vertices: new Float32Array(v), indices: new Uint32Array(ix) };
}
