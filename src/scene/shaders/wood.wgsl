import { hash21, hash22, vnoise, fbm, fibers } from "./noise.wgsl";

export struct Wood {
  albedo: vec3f,
  rough: f32,
  height: f32,
}

// Corte de un tronco: los anillos son conos, y un plano que los corta casi de costado
// dibuja las vetas alargadas y los arcos típicos de una tabla.
fn rings(q: vec2f, seed: f32, width: f32, density: f32) -> f32 {
  let center = (hash21(vec2f(seed, 3.0)) - 0.5) * width * 1.5;
  let slope = mix(0.012, 0.05, hash21(vec2f(seed, 5.0)));
  let depth = 0.7 + 1.5 * vnoise(vec2f(q.x * 0.045 + seed * 9.0, seed)) + slope * abs(q.x);
  let bend = 0.9 * (fbm(vec2f(q.x * 0.07 + seed * 4.0, q.y * 0.22), 3) - 0.5);
  let d = length(vec2f(q.y - center + bend, depth));
  return d * density + 0.5 * (fibers(vec2f(q.x * 0.22, q.y * 2.6 + seed), 3) - 0.5);
}

fn latewood(phase: f32) -> f32 {
  let s = fract(phase);
  return smoothstep(0.2, 0.93, s) * (1.0 - smoothstep(0.94, 1.0, s));
}

/** Poros: guiones cortos y finos que siguen la fibra, cada uno con su largo. */
export fn pores_at(p: vec2f, cell: vec2f, chance: f32) -> f32 {
  var out = 0.0;
  let row = floor(p.y / cell.y);
  for (var j = -1; j <= 1; j++) {
    let y = row + f32(j);
    let x = p.x / cell.x + hash21(vec2f(y, 77.0)) * 9.0;
    let g = floor(x);
    for (var i = -1; i <= 1; i++) {
      let id = vec2f(g + f32(i), y);
      let r = hash22(id * vec2f(1.0, 3.0) + 19.0);
      if (hash21(id + 5.0) > chance) { continue; }
      let half = cell.x * mix(0.12, 0.48, r.x * r.x);
      let dx = (x - id.x - 0.5 - (r.y - 0.5) * 0.7) * cell.x;
      let dy = p.y - (y + 0.5 + (r.x - 0.5) * 0.8) * cell.y - dx * (r.y - 0.5) * 0.05;
      let w = cell.y * mix(0.14, 0.36, r.y) * sqrt(max(0.0, 1.0 - (dx * dx) / (half * half)));
      out = max(out, (1.0 - smoothstep(w * 0.5, w + 0.004, abs(dy))) * step(abs(dx), half) * mix(0.5, 1.0, r.x));
    }
  }
  return out;
}

// Rayas finas de uso, en cualquier dirección.
fn scratches(p: vec2f, cell: f32, chance: f32) -> f32 {
  var out = 0.0;
  let g = floor(p / cell);
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let c = g + vec2f(f32(i), f32(j));
      if (hash21(c * 1.7 + 11.0) > chance) { continue; }
      let r = hash22(c + 40.0);
      let a = hash21(c + 90.0) * 6.283;
      let dir = vec2f(cos(a), sin(a));
      let rel = p - (c + r) * cell;
      let along = dot(rel, dir);
      let half = cell * mix(0.15, 0.6, hash21(c + 7.0));
      let off = dot(rel, vec2f(-dir.y, dir.x)) + 0.05 * sin(along * 1.3 + r.x * 6.0);
      let w = 0.012 + 0.012 * r.y;
      out = max(out, (1.0 - smoothstep(w * 0.4, w, abs(off))) * smoothstep(half, half * 0.3, abs(along)));
    }
  }
  return out;
}

// Golpes y agujeritos.
fn dents(p: vec2f, cell: f32, chance: f32, radius: f32) -> f32 {
  let c = floor(p / cell);
  if (hash21(c + 211.0) > chance) { return 0.0; }
  let r = 0.25 + 0.5 * hash22(c + 17.0);
  let rel = (p / cell - c - r) * cell;
  let size = radius * mix(0.4, 1.3, hash21(c + 5.0));
  return 1.0 - smoothstep(size * 0.45, size, length(rel * vec2f(0.8, 1.15)));
}

/** Nogal encerado y con años de uso: marrón oscuro, manchado, con brillo gastado. */
export fn walnut(p: vec2f) -> Wood {
  let width = 7.4;
  let row = floor(p.y / width + 0.37);
  let local = (p.y / width + 0.37 - row - 0.5) * width;
  let seed = hash21(vec2f(row, 1.0)) * 40.0 + row;
  let q = vec2f(p.x + seed * 13.0, local);

  let phase = rings(q, seed, width, 1.35);
  let late = latewood(phase);
  let line = smoothstep(0.80, 0.93, fract(phase)) * (1.0 - smoothstep(0.94, 1.0, fract(phase)));
  let fiber = fibers(vec2f(q.x * 1.5, q.y * 15.0), 4);
  let fine = fibers(vec2f(q.x * 4.2, q.y * 38.0), 3);
  let pores = pores_at(q, vec2f(0.72, 0.05), 0.16 + 0.34 * late) * smoothstep(0.3, 0.7, vnoise(q * vec2f(0.45, 1.9)));

  let blotch = fbm(p * vec2f(0.16, 0.19) + 3.0, 4);
  let stain = smoothstep(0.52, 0.80, fbm(p * vec2f(0.24, 0.30) + 20.0, 5));
  let mottled = fbm(p * vec2f(1.15, 1.6) + 50.0, 5);
  // Reflejo tornasolado cruzado a la veta, propio del nogal.
  let figure = fbm(vec2f(p.x * 1.9 + 2.0 * fiber, p.y * 0.55) + 80.0, 3);

  let dark = vec3f(0.028, 0.0112, 0.0056);
  let mid = vec3f(0.098, 0.0400, 0.0168);
  let light = vec3f(0.205, 0.0920, 0.0385);

  var tone = 0.57 + 0.50 * (blotch - 0.5) + 0.20 * (fiber - 0.5) + 0.12 * (fine - 0.5);
  tone += 0.46 * (mottled - 0.5) + 0.24 * (figure - 0.5) + 0.12 * (hash21(vec2f(row, 8.0)) - 0.5);
  tone -= 0.17 * late + 0.17 * line;
  tone -= 0.21 * stain;
  var c = mix(mix(dark, mid, smoothstep(0.0, 0.5, tone)), light, smoothstep(0.42, 1.0, tone));
  c *= 1.0 - 0.32 * pores;

  let seamDistance = width * 0.5 - abs(local);
  let seamWobble = 0.02 + 0.018 * vnoise(vec2f(p.x * 0.9, row));
  let seam = 1.0 - smoothstep(seamWobble, seamWobble + 0.05, seamDistance);
  let nearSeam = exp(-seamDistance * 5.0);
  c *= 1.0 - 0.78 * seam - 0.18 * nearSeam;

  let scratch = scratches(p, 6.5, 0.42) * smoothstep(0.35, 0.6, vnoise(p * vec2f(3.0, 4.0)));
  let dent = dents(p, 5.3, 0.22, 0.11);
  c = mix(c, light * 1.05, 0.34 * scratch);
  c *= 1.0 - 0.45 * dent;

  let wear = smoothstep(0.45, 0.7, fbm(p * vec2f(0.1, 0.14) + 70.0, 3));
  let rough = 0.40 + 0.16 * wear + 0.16 * pores + 0.10 * stain + 0.1 * scratch + 0.12 * (fiber - 0.5);
  let height = 0.012 * fiber + 0.006 * fine - 0.022 * pores - 0.10 * seam - 0.012 * scratch - 0.022 * dent + 0.02 * mottled;
  return Wood(c, clamp(rough, 0.2, 0.95), height);
}

/** Tablones recuperados: pino lavado por el tiempo, con grietas, nudos y agujeros de clavo. */
export fn rustic(p: vec2f) -> Wood {
  let width = 6.1;
  let shift = 0.09 * (vnoise(vec2f(p.x * 0.12, 4.0)) - 0.5);
  let coord = p.y / width + 0.18 + shift * 0.4;
  let row = floor(coord);
  let local = (coord - row - 0.5) * width;
  let seed = hash21(vec2f(row, 21.0)) * 40.0 + row;
  var q = vec2f(p.x + seed * 17.0, local);

  // Nudos: la veta los rodea.
  var knot = 0.0;
  var knotRing = 0.0;
  let cell = 13.0;
  let kc = floor(q.x / cell);
  for (var i = -1; i <= 1; i++) {
    let id = kc + f32(i);
    if (hash21(vec2f(id, seed)) > 0.42) { continue; }
    let r = hash22(vec2f(id + 3.0, seed));
    let at = vec2f((id + 0.2 + 0.6 * r.x) * cell, (r.y - 0.5) * width * 0.6);
    let rel = (vec2f(q.x, local) - at) * vec2f(0.62, 1.0);
    let size = mix(0.28, 0.62, hash21(vec2f(id, seed + 9.0)));
    let d = length(rel) / size;
    q.y += sign(rel.y) * 0.75 * size * exp(-d * d * 0.32);
    knot = max(knot, 1.0 - smoothstep(0.75, 1.05, d + 0.25 * (vnoise(rel * 5.0) - 0.5)));
    knotRing = max(knotRing, exp(-abs(d - 1.05) * 3.5));
  }

  let late = latewood(rings(q, seed, width, 2.35));
  let fiber = fibers(vec2f(q.x * 0.55, q.y * 13.0), 4);
  let fine = fibers(vec2f(q.x * 1.6, q.y * 40.0), 3);

  // Grietas largas que siguen la veta.
  var crack = 0.0;
  for (var i = 0; i < 4; i++) {
    let r = hash22(vec2f(f32(i) + 1.0, seed + 60.0));
    let span = 26.0;
    let start = floor(q.x / span + r.x);
    let h = hash22(vec2f(start + f32(i) * 7.0, seed + 5.0));
    let u = fract(q.x / span + r.x);
    let center = (h.x - 0.5) * width * 0.92 + 0.5 * (fbm(vec2f(q.x * 0.16, f32(i) + seed), 3) - 0.5);
    let taper = smoothstep(0.02, 0.35, u) * smoothstep(mix(0.45, 0.95, h.y), mix(0.25, 0.6, h.y), u);
    let w = taper * mix(0.015, 0.06, h.y) * (0.6 + 0.8 * vnoise(vec2f(q.x * 1.4, f32(i))));
    crack = max(crack, (1.0 - smoothstep(w * 0.5, w + 0.018, abs(q.y - center))) * step(0.02, taper));
  }
  let checks = smoothstep(0.83, 0.94, fibers(vec2f(q.x * 0.32, q.y * 9.0 + 40.0), 2)) * smoothstep(0.4, 0.7, vnoise(p * 0.4));

  let grime = fbm(p * vec2f(0.12, 0.2) + 7.0, 5);
  let bleach = smoothstep(0.35, 0.75, fbm(p * vec2f(0.09, 0.25) + 33.0, 4));

  let dark = vec3f(0.050, 0.0390, 0.0300);
  let mid = vec3f(0.135, 0.1090, 0.0860);
  let light = vec3f(0.268, 0.2330, 0.1960);
  let gray = vec3f(0.218, 0.2020, 0.1840);

  var tone = 0.56 + 0.7 * (grime - 0.5) + 0.5 * (fiber - 0.5) + 0.2 * (fine - 0.5) - 0.36 * late;
  tone += 0.22 * (hash21(vec2f(row, 2.0)) - 0.5);
  var c = mix(mix(dark, mid, smoothstep(0.0, 0.48, tone)), light, smoothstep(0.4, 1.0, tone));
  c = mix(c, gray * (0.6 + 0.8 * tone), 0.42 * bleach);
  c = mix(c, vec3f(0.070, 0.033, 0.015) * (0.7 + 0.6 * fiber), 0.86 * knot);
  c *= 1.0 - 0.35 * knotRing * (1.0 - knot);
  c *= 1.0 - 0.6 * checks;

  let nail = dents(p, 6.0, 0.35, 0.13);
  let worm = dents(p + 31.0, 1.45, 0.16, 0.055);
  let seamDistance = width * 0.5 - abs(local);
  let gap = 0.05 + 0.05 * vnoise(vec2f(p.x * 0.7, row)) + 0.05 * smoothstep(0.7, 0.9, vnoise(vec2f(p.x * 0.35, row + 9.0)));
  let seam = 1.0 - smoothstep(gap, gap + 0.045, seamDistance);
  let rounded = exp(-max(seamDistance - gap, 0.0) * 4.2);
  let holes = max(max(crack, seam), max(nail, worm));
  c *= 1.0 - 0.30 * rounded;
  c = mix(c, vec3f(0.010, 0.0065, 0.004), 0.94 * holes);

  let rough = clamp(0.8 + 0.12 * (fiber - 0.5) - 0.08 * late, 0.55, 0.97);
  let height = 0.035 * fiber + 0.012 * fine + 0.03 * late - 0.05 * checks - 0.22 * holes - 0.09 * rounded + 0.05 * knot + 0.05 * grime;
  return Wood(c, rough, height);
}
