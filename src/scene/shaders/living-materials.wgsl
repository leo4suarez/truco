// De qué está hecho cada cosa del living, dibujado desde cero al cargar: el revoque, el ladrillo, el cuero, el
// bronce. Cada material es una baldosa que se repite sin que se note, con su color, su aspereza y su relieve.

struct Bake { layer: f32, pass_index: f32, texel: f32, spare: f32 }
@group(0) @binding(0) var<uniform> bake: Bake;

struct Skin {
  /** Cuánto cambia el color propio de la cosa: 1 lo deja igual. */
  color: vec3f,
  rough: f32,
  /** Alto del relieve, en la medida de la baldosa. */
  h: f32,
  /** Lo saltado o gastado que deja ver otra cosa abajo. */
  worn: f32,
}

fn mix32(a: vec2u) -> u32 {
  var n = (a.x * 1597334677u) ^ (a.y * 3812015801u);
  n = (n ^ (n >> 15u)) * 2246822519u;
  return n ^ (n >> 13u);
}
fn cell_hash(c: vec2i, period: vec2i, seed: i32) -> f32 {
  let q = ((c % period) + period) % period;
  return f32(mix32(vec2u(q + vec2i(seed * 131, seed * 57)))) * (1.0 / 4294967296.0);
}
/** Ruido que empalma consigo mismo cada `period` celdas. */
fn tiled(p: vec2f, period: vec2i, seed: i32) -> f32 {
  let i = vec2i(floor(p));
  let f = fract(p);
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let a = mix(cell_hash(i, period, seed), cell_hash(i + vec2i(1, 0), period, seed), u.x);
  let b = mix(cell_hash(i + vec2i(0, 1), period, seed), cell_hash(i + vec2i(1, 1), period, seed), u.x);
  return mix(a, b, u.y);
}
fn cloud(uv: vec2f, cells: vec2i, octaves: i32, seed: i32) -> f32 {
  var n = cells;
  var sum = 0.0;
  var amp = 0.5;
  var total = 0.0;
  for (var o = 0; o < octaves; o++) {
    sum += amp * tiled(uv * vec2f(n) + f32(o) * 0.37, n, seed + o * 7);
    total += amp;
    amp *= 0.5;
    n *= 2;
  }
  return sum / total;
}
/** Celdas irregulares: x, distancia al centro más cercano; y, cuánto falta para la de al lado; z, un número por celda. */
fn cells(uv: vec2f, n: vec2i, seed: i32) -> vec3f {
  let p = uv * vec2f(n);
  let i = vec2i(floor(p));
  var near = 9.0;
  var next = 9.0;
  var id = 0.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let c = i + vec2i(x, y);
      let at = vec2f(c) + vec2f(cell_hash(c, n, seed), cell_hash(c, n, seed + 1)) - p;
      let d = dot(at, at);
      if (d < near) { next = near; near = d; id = cell_hash(c, n, seed + 2); } else if (d < next) { next = d; }
    }
  }
  return vec3f(sqrt(near), sqrt(next) - sqrt(near), id);
}

fn plaster(uv: vec2f) -> Skin {
  let sand = cloud(uv, vec2i(190), 3, 1);
  let drag = cloud(uv + 0.02 * cloud(uv, vec2i(5), 2, 9), vec2i(26, 7), 4, 3);
  let blot = cloud(uv, vec2i(5), 4, 5);
  let pit = smoothstep(0.16, 0.05, cells(uv, vec2i(34), 11).x) * step(0.62, cells(uv, vec2i(34), 11).z);
  return Skin(vec3f(0.94 + 0.12 * blot) * (0.97 + 0.06 * sand) * (1.0 - 0.03 * pit), 0.86 - 0.10 * drag, 0.028 * sand + 0.10 * drag - 0.018 * pit, 0.0);
}
fn brick(uv: vec2f) -> Skin {
  let clay = cloud(uv, vec2i(7), 5, 21);
  let grit = cloud(uv, vec2i(90), 3, 23);
  let hole = cells(uv + 0.02 * cloud(uv, vec2i(9), 3, 33), vec2i(26), 25);
  let pit = smoothstep(0.05 + 0.30 * hole.z, 0.04, hole.x) * step(0.70, hole.z) * 0.7;
  let stone = cells(uv, vec2i(44), 27);
  let speck = smoothstep(0.24, 0.14, stone.x) * step(0.86, stone.z);
  let salt = smoothstep(0.60, 0.78, cloud(uv, vec2i(6), 5, 29)) * (0.4 + 0.6 * grit);
  let soot = smoothstep(0.42, 0.70, cloud(uv, vec2i(4), 4, 31));
  var c = mix(vec3f(0.70, 0.67, 0.66), vec3f(1.24, 1.16, 1.10), clay) * (0.86 + 0.28 * grit);
  c = mix(c, c * vec3f(0.62, 0.64, 0.68), soot * 0.7);
  c += vec3f(0.55, 0.75, 0.80) * salt * 0.42 + vec3f(0.35, 0.40, 0.38) * speck;
  c *= 1.0 - 0.55 * pit;
  return Skin(c, 0.94 - 0.08 * soot, 0.075 * grit + 0.34 * clay - 0.14 * pit, salt);
}
fn stone(uv: vec2f) -> Skin {
  let bed = cloud(uv, vec2i(4, 10), 5, 41);
  let grain = cloud(uv, vec2i(120), 2, 43);
  let hole = cells(uv, vec2i(40), 45);
  let pit = smoothstep(0.30, 0.06, hole.x) * step(0.72, hole.z) * 0.6;
  let chisel = cloud(uv, vec2i(12), 4, 47);
  let stain = smoothstep(0.45, 0.75, cloud(uv, vec2i(3), 5, 49));
  let c = mix(vec3f(0.72, 0.70, 0.68), vec3f(1.22, 1.20, 1.16), bed) * (0.90 + 0.20 * grain) * mix(vec3f(1.0), vec3f(0.70, 0.66, 0.60), stain) * (1.0 - 0.4 * pit);
  return Skin(c, 0.84 - 0.12 * stain, 0.035 * grain + 0.50 * chisel - 0.12 * pit, 0.0);
}
fn wood(uv: vec2f) -> Skin {
  // La u corre a lo largo de la veta.
  let sway = cloud(uv, vec2i(3, 3), 3, 61);
  let rings = uv.y + 0.07 * (sway - 0.5);
  let year = cloud(vec2f(uv.x, rings), vec2i(2, 22), 3, 63);
  let line = cloud(vec2f(uv.x, rings), vec2i(5, 90), 3, 65);
  let vein = smoothstep(0.55, 0.80, year);
  let pore = smoothstep(0.66, 0.80, tiled(uv * vec2f(60.0, 260.0), vec2i(60, 260), 67)) * (0.4 + 0.6 * vein);
  let blot = cloud(uv, vec2i(4, 3), 3, 69);
  let c = mix(vec3f(1.22, 1.24, 1.30), vec3f(0.60, 0.52, 0.46), vein * 0.85) * (0.86 + 0.28 * line) * (0.86 + 0.28 * blot) * (1.0 - 0.38 * pore);
  let hand = cloud(uv, vec2i(9, 3), 4, 71);
  return Skin(c, 0.30 + 0.16 * hand + 0.10 * pore, 0.030 * line - 0.05 * pore + 0.04 * year, 0.0);
}
fn leather(uv: vec2f) -> Skin {
  let warp = uv + 0.012 * vec2f(cloud(uv, vec2i(9), 3, 81), cloud(uv, vec2i(9), 3, 83));
  let pebble = cells(warp, vec2i(74), 85);
  let grain = smoothstep(0.0, 0.34, pebble.y);
  // Arruguitas largas y finas, donde el cuero se dobla siempre igual.
  let wrinkle = abs(2.0 * cloud(warp, vec2i(4, 15), 3, 87) - 1.0);
  let fold = mix(1.0, smoothstep(0.0, 0.07, wrinkle), 0.45 * smoothstep(0.42, 0.62, cloud(uv, vec2i(3), 3, 93)));
  let long = cloud(warp, vec2i(3, 14), 4, 89);
  let use_ = cloud(uv, vec2i(3), 5, 91);
  let dry = smoothstep(0.50, 0.75, use_);
  let c = mix(vec3f(0.70, 0.66, 0.64), vec3f(1.26, 1.24, 1.20), use_) * mix(0.84, 1.0, grain) * mix(0.76, 1.0, fold) * (0.90 + 0.20 * long);
  return Skin(c + vec3f(0.10, 0.12, 0.13) * dry, 0.40 + 0.20 * dry + 0.12 * (1.0 - grain), 0.018 * grain + 0.05 * fold + 0.08 * long, dry);
}
fn cloth(uv: vec2f) -> Skin {
  let n = vec2f(28.0);
  let p = uv * n;
  let over = step(0.5, fract((floor(p.x) + floor(p.y)) * 0.5));
  let f = fract(p) - 0.5;
  let warp = sqrt(max(0.0, 1.0 - 4.2 * f.x * f.x)) * mix(0.55, 1.0, over);
  let weft = sqrt(max(0.0, 1.0 - 4.2 * f.y * f.y)) * mix(1.0, 0.55, over);
  let top = max(warp, weft);
  let fuzz = cloud(uv, vec2i(110), 2, 95);
  let thick = cloud(uv, vec2i(3, 28), 2, 97);
  return Skin(vec3f(mix(0.55, 1.10, top) * (0.84 + 0.32 * fuzz) * (0.88 + 0.24 * thick)), 0.94, 0.16 * top + 0.05 * fuzz, 0.0);
}
fn metal(uv: vec2f) -> Skin {
  let age = cloud(uv, vec2i(5), 5, 101);
  let spot = cells(uv, vec2i(26), 103);
  let pox = smoothstep(0.34, 0.12, spot.x) * step(0.72, spot.z);
  let rub = cloud(uv, vec2i(4, 120), 2, 105) * 0.5 + cloud(uv, vec2i(120, 4), 2, 107) * 0.5;
  let brown = smoothstep(0.40, 0.66, age);
  let c = mix(vec3f(1.10, 1.08, 1.04), vec3f(0.62, 0.52, 0.42), brown) * (0.90 + 0.18 * rub) * (1.0 - 0.45 * pox);
  return Skin(c, 0.17 + 0.24 * brown + 0.12 * rub + 0.2 * pox, 0.014 * rub - 0.03 * pox + 0.02 * age, brown);
}
fn enamel(uv: vec2f) -> Skin {
  // Pincelada a lo alto, y algún salto de pintura.
  let stroke = cloud(uv + vec2f(0.01 * cloud(uv, vec2i(4), 2, 113), 0.0), vec2i(64, 4), 3, 111);
  let dust = cloud(uv, vec2i(6), 5, 115);
  let chip = smoothstep(0.775, 0.800, cloud(uv, vec2i(17), 4, 117));
  let line = smoothstep(0.030, 0.012, cells(uv + 0.02 * cloud(uv, vec2i(12), 3, 119), vec2i(4, 3), 121).y) * smoothstep(0.52, 0.68, dust);
  let c = vec3f(0.90 + 0.10 * stroke) * mix(vec3f(0.90, 0.89, 0.86), vec3f(1.05), dust) * (1.0 - 0.16 * line);
  return Skin(c, 0.36 + 0.22 * dust + 0.3 * chip, 0.016 * stroke - 0.05 * chip - 0.012 * line, chip);
}
fn glaze(uv: vec2f) -> Skin {
  let peel = cloud(uv, vec2i(16), 3, 131);
  let pool = cloud(uv, vec2i(5), 3, 133);
  let chip = smoothstep(0.790, 0.805, cloud(uv, vec2i(15), 4, 135));
  return Skin(vec3f(0.86 + 0.26 * pool), 0.10 + 0.08 * pool + 0.6 * chip, 0.012 * peel - 0.05 * chip, chip);
}
fn iron(uv: vec2f) -> Skin {
  let pit = cloud(uv, vec2i(40), 3, 141);
  let rust = smoothstep(0.48, 0.70, cloud(uv, vec2i(6), 5, 143));
  let c = mix(vec3f(0.85, 0.88, 0.92), vec3f(2.0, 1.25, 0.80), rust * 0.75) * (0.75 + 0.5 * pit);
  return Skin(c, 0.46 + 0.3 * rust, 0.12 * pit + 0.05 * rust, rust);
}
fn horn(uv: vec2f) -> Skin {
  let streak = cloud(uv + 0.03 * cloud(uv, vec2i(5), 2, 153), vec2i(6, 30), 4, 151);
  let fine = cloud(uv, vec2i(10, 150), 2, 155);
  let c = mix(vec3f(0.60, 0.54, 0.46), vec3f(1.18, 1.16, 1.12), streak) * (0.90 + 0.18 * fine);
  return Skin(c, 0.26 + 0.18 * streak, 0.05 * fine + 0.05 * streak, 0.0);
}
fn pile(uv: vec2f) -> Skin {
  let tuft = cloud(uv + 0.03 * cloud(uv, vec2i(10), 2, 163), vec2i(34), 3, 161);
  let hair = cloud(uv, vec2i(170, 60), 2, 165);
  let nap = cloud(uv, vec2i(4), 3, 167);
  return Skin(vec3f(0.58 + 0.72 * tuft) * (0.84 + 0.3 * hair) * (0.88 + 0.24 * nap), 1.0, 0.22 * tuft + 0.08 * hair, 0.0);
}
fn wool(uv: vec2f) -> Skin {
  let curl = cells(uv + 0.05 * vec2f(cloud(uv, vec2i(8), 2, 171), cloud(uv, vec2i(8), 2, 173)), vec2i(12), 175);
  let round = 1.0 - smoothstep(0.0, 0.75, curl.x);
  let hair = 0.5 + 0.5 * sin(curl.x * 46.0 + curl.z * 6.0 + 5.0 * cloud(uv, vec2i(30), 2, 177));
  return Skin(vec3f(0.62 + 0.46 * round) * (0.92 + 0.12 * hair), 1.0, 0.9 * round + 0.07 * hair, 0.0);
}
fn tiles(uv: vec2f) -> Skin {
  let p = uv * 4.0;
  let f = abs(fract(p) - 0.5);
  let joint = smoothstep(0.484, 0.492, max(f.x, f.y));
  let one = cell_hash(vec2i(floor(p)), vec2i(4), 181);
  let chip = cells(uv, vec2i(120), 183);
  let c = mix(0.62, 1.34, chip.z) * smoothstep(0.0, 0.12, chip.y) * (0.90 + 0.16 * one) * (0.82 + 0.36 * cloud(uv, vec2i(4), 4, 185));
  return Skin(vec3f(c) * mix(1.0, 0.42, joint), 0.30 + 0.5 * joint + 0.12 * one, -0.12 * joint, joint);
}

/** Cuero vacuno con su pelo: corto, peinado para un lado, con remolinos y zonas donde el uso lo aplastó. */
fn hide(uv: vec2f) -> Skin {
  let lay = uv + 0.030 * vec2f(cloud(uv, vec2i(3), 3, 191), cloud(uv, vec2i(3), 3, 193));
  let hair = cloud(lay, vec2i(150, 22), 3, 195);
  let lock = cloud(lay, vec2i(34, 7), 3, 197);
  let coat = cloud(uv, vec2i(3), 4, 199);
  let bald = smoothstep(0.60, 0.76, cloud(uv, vec2i(5), 5, 201));
  let ends = smoothstep(0.62, 0.82, tiled(lay * vec2f(190.0, 46.0), vec2i(190, 46), 203));
  var c = mix(vec3f(0.66, 0.62, 0.60), vec3f(1.30, 1.22, 1.12), coat) * (0.70 + 0.60 * hair) * (0.84 + 0.32 * lock);
  c += vec3f(0.30, 0.34, 0.38) * ends * (0.35 + 0.65 * bald);
  return Skin(c, 0.62 - 0.10 * coat + 0.12 * hair, 0.055 * hair + 0.10 * lock, bald);
}

fn material(uv: vec2f) -> Skin {
  switch i32(bake.layer + 0.5) {
    case 0: { return plaster(uv); }
    case 1: { return brick(uv); }
    case 2: { return stone(uv); }
    case 3: { return wood(uv); }
    case 4: { return leather(uv); }
    case 5: { return cloth(uv); }
    case 6: { return metal(uv); }
    case 7: { return enamel(uv); }
    case 8: { return glaze(uv); }
    case 9: { return iron(uv); }
    case 10: { return horn(uv); }
    case 11: { return pile(uv); }
    case 12: { return wool(uv); }
    case 14: { return hide(uv); }
    default: { return tiles(uv); }
  }
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let s = material(uv);
  if (bake.pass_index < 0.5) { return vec4f(sqrt(clamp(s.color * 0.5, vec3f(0.0), vec3f(1.0))), s.rough); }
  let e = bake.texel;
  // La pendiente queda por unidad de la casa: `spare` es cuánto mide la baldosa.
  let slope = vec2f(material(uv - vec2f(e, 0.0)).h - material(uv + vec2f(e, 0.0)).h, material(uv - vec2f(0.0, e)).h - material(uv + vec2f(0.0, e)).h) / (2.0 * e * bake.spare);
  return vec4f(clamp(slope * 0.25 + 0.5, vec2f(0.0), vec2f(1.0)), clamp(0.5 + s.h * 0.5, 0.0, 1.0), clamp(s.worn, 0.0, 1.0));
}
