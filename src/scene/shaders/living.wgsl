// El living de Saladillo. Nada sale de una foto: la forma está modelada, los materiales se dibujan al cargar y la
// luz se calculó con un trazador de rayos (ver `horno/`).
import { fbm, fibers, vnoise } from "./noise.wgsl";
import { Scene } from "./scene.wgsl";
import { hang, measured } from "./saladillo-room.wgsl";
import { Living, Light, arriving, reflected, mirror_share, cornered } from "./living-light.wgsl";
import { holes, ruled } from "./paper.wgsl";

@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var<uniform> living: Living;
@group(0) @binding(2) var smp: sampler;       // se repite
@group(0) @binding(3) var clamped: sampler;
@group(0) @binding(4) var house: texture_2d_array<f32>;
@group(0) @binding(5) var skins: texture_2d_array<f32>;
@group(0) @binding(6) var reliefs: texture_2d_array<f32>;
@group(0) @binding(7) var prints: texture_2d<f32>;
@group(0) @binding(8) var note: texture_2d<f32>;
@group(0) @binding(9) var wall_light: texture_2d_array<f32>;
@group(0) @binding(10) var wall_color: texture_2d<f32>;
@group(0) @binding(11) var wall_relief: texture_2d<f32>;
@group(0) @binding(12) var garden: texture_2d<f32>;

// Cuánto mide la baldosa de cada material, en medidas de la casa.
const TILE = array<f32, 15>(58.0, 34.0, 46.0, 30.0, 34.0, 9.0, 38.0, 44.0, 46.0, 30.0, 34.0, 11.0, 34.0, 104.0, 42.0);
const WOOD_LONG = 4.0;
const WALL_AT = vec4f(-339.0, 130.0, 679.0, 364.0);

struct Out {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  // Con el centro del píxel afuera del triángulo, lo que se estira hasta ahí se dispara: se toma adentro.
  @location(1) @interpolate(perspective, centroid) n: vec3f,
  @location(2) uv: vec4f,          // dibujo, brillo, cielo abierto
  @location(3) @interpolate(perspective, centroid) tint: vec3f,
  @location(4) @interpolate(flat) kind: vec2u,
  @location(5) @interpolate(perspective, centroid) day: vec3f,
  @location(6) @interpolate(perspective, centroid) day_to: vec3f,
  @location(7) @interpolate(perspective, centroid) lamp: vec3f,
  @location(8) @interpolate(perspective, centroid) lamp_to: vec3f,
}

fn unfold(e: vec2f) -> vec3f {
  var n = vec3f(e, 1.0 - abs(e.x) - abs(e.y));
  let t = max(-n.z, 0.0);
  n.x += select(t, -t, n.x >= 0.0);
  n.y += select(t, -t, n.y >= 0.0);
  return normalize(n);
}
/** Escala logarítmica, igual que en `living-file.ts`. */
fn level(v: u32) -> f32 { return select(exp2(-10.0 + (f32(v) - 1.0) / 254.0 * 14.0), 0.0, v == 0u); }
fn warm(v: u32, tone: vec2i) -> vec3f {
  let t = exp2(vec2f(tone) / 12.0);
  return vec3f(t.x, 1.0, t.y) * level(v);
}
fn placed(p: vec3f) -> vec3f { return vec3f(p.x * 0.36, (p.y + 148.0) * 0.36, (p.z - 195.0) * 0.36 - 25.0); }
/** Dónde están la pared de atrás de quien mira y el cielo raso. */
const NEAR_WALL = 59.6;
const CEILING = 100.08;
fn eye() -> vec3f { return scene.eye.xyz + vec3f(0.0, 0.0, living.win.z); }

@vertex fn vs_main(
  @location(0) place: vec4f,
  @location(1) oct: vec2f,
  @location(2) uv: vec2f,
  @location(3) tint: vec4f,
  @location(4) what: vec4u,
  @location(5) tone: vec4i,
  @location(6) day_to: vec4f,
  @location(7) lamp_to: vec4f,
) -> Out {
  let kind = what.x & 31u;
  let moves = what.x >> 5u;
  let world = hang(placed(living.low.xyz + place.xyz * living.size.xyz), select(0.0, 29.0 + f32(moves), moves > 0u), living.hung);
  var out: Out;
  // Todo se calcula con el living en su lugar; en la partida se dibuja más atrás, y quien mira se corre con él.
  out.clip = scene.view_proj * vec4f(world - vec3f(0.0, 0.0, living.win.z), 1.0);
  out.world = world;
  out.n = unfold(oct * (32767.0 / 1023.0));
  // Con la cámara del otro lado, esa pared o el techo taparían la mesa: se ven sólo desde adentro.
  let looks = eye();
  if ((looks.z > NEAR_WALL - 1.5 && world.z > NEAR_WALL - 0.4 && out.n.z < -0.9) || (looks.y > CEILING - 1.5 && world.y > CEILING - 0.4 && out.n.y < -0.9)) {
    out.clip = vec4f(0.0, 0.0, -1.0, 1.0);
  }
  let printed = (kind >= 13u && kind <= 15u);
  out.uv = vec4f(select(select(living.low.w + uv * living.size.w, uv, printed), uv * 16.0 - 1.0, kind == 21u), tint.w, f32(what.y) / 248.0);
  out.tint = tint.rgb * tint.rgb;
  out.kind = vec2u(kind, moves);
  out.day = warm(what.z, tone.xy);
  out.day_to = day_to.xyz;
  out.lamp = warm(what.w, tone.zw);
  out.lamp_to = lamp_to.xyz;
  return out;
}

struct Skin { color: vec3f, rough: f32, slope: vec3f, high: f32, worn: f32 }

fn sheet_at(layer: i32, uv: vec2f, dx: vec2f, dy: vec2f) -> array<vec4f, 2> {
  return array<vec4f, 2>(textureSampleGrad(skins, smp, uv, layer, dx, dy), textureSampleGrad(reliefs, smp, uv, layer, dx, dy));
}

/** El material envuelto en la forma: se proyecta desde los ejes que más mira, así no se estira. */
fn wrapped(layer: i32, p: vec3f, n: vec3f, px: vec3f, py: vec3f) -> Skin {
  let k = 1.0 / TILE[layer];
  var w = pow(abs(n), vec3f(6.0));
  w = max(w / (w.x + w.y + w.z) - 0.06, vec3f(0.0));
  w /= w.x + w.y + w.z;
  var c = vec4f(0.0);
  var r = vec4f(0.0);
  var slope = vec3f(0.0);
  if (w.x > 0.0) {
    let s = sheet_at(layer, p.zy * k + 0.31, px.zy * k, py.zy * k);
    c += s[0] * w.x; r += s[1] * w.x;
    slope += vec3f(0.0, s[1].y - 0.5, s[1].x - 0.5) * w.x;
  }
  if (w.y > 0.0) {
    let s = sheet_at(layer, p.xz * k + 0.67, px.xz * k, py.xz * k);
    c += s[0] * w.y; r += s[1] * w.y;
    slope += vec3f(s[1].x - 0.5, 0.0, s[1].y - 0.5) * w.y;
  }
  if (w.z > 0.0) {
    let s = sheet_at(layer, p.xy * k, px.xy * k, py.xy * k);
    c += s[0] * w.z; r += s[1] * w.z;
    slope += vec3f(s[1].xy - 0.5, 0.0) * w.z;
  }
  return Skin(c.rgb * c.rgb * 2.0, c.a, slope * 4.0, r.z * 2.0 - 1.0, r.w);
}

/** De una pendiente en el dibujo a una en el espacio. */
fn along(slope: vec2f, n: vec3f, px: vec3f, py: vec3f, dx: vec2f, dy: vec2f) -> vec3f {
  let a = cross(py, n);
  let b = cross(n, px);
  let t = a * dx.x + b * dy.x;
  let u = a * dx.y + b * dy.y;
  let k = 1.0 / sqrt(max(max(dot(t, t), dot(u, u)), 1e-20));
  return t * k * slope.x + u * k * slope.y;
}

/** La luz guardada en la pared: también es la que recibe el cuadro. */
fn on_wall(p: vec2f) -> Light {
  let uv = (p - WALL_AT.xy) / WALL_AT.zw * vec2f(1.0, -1.0);
  let a = textureSampleLevel(wall_light, clamped, uv, 0, 0.0);
  let b = textureSampleLevel(wall_light, clamped, uv, 1, 0.0);
  let c = textureSampleLevel(wall_light, clamped, uv, 2, 0.0);
  let d = textureSampleLevel(wall_light, clamped, uv, 3, 0.0);
  return Light(a.rgb, b.rgb, c.rgb, d.rgb, a.a);
}

fn finished(color: vec3f, l: Light, n0: vec3f, n: vec3f, v: vec3f, p: vec3f, f0: vec3f, rough: f32, metal: f32, open: f32) -> vec3f {
  let light = arriving(l, n0, n, living.look);
  let nv = max(dot(n, v), 0.02);
  // Un reflejo no puede venir de adentro de la cosa.
  var r = reflect(-v, n);
  r = normalize(r + n0 * max(0.0, 0.02 - dot(r, n0)));
  var shine = reflected(house, clamped, p, r, rough, living.look);
  // Lo que está a oscuras refleja menos, sobre todo si es áspero.
  let around = dot(light, vec3f(0.3, 0.6, 0.1)) * 1.6;
  let mean = dot(reflected(house, clamped, p, n, 1.0, living.look), vec3f(0.3, 0.6, 0.1));
  shine *= mix(1.0, clamp(around / max(mean, 1e-4), 0.0, 1.5), clamp(rough * 1.5, 0.15, 1.0)) * cornered(open, nv, rough);
  return color * light * (1.0 - metal) * mix(1.0, 0.5 + 0.5 * open, 0.35) + shine * mirror_share(f0, rough, nv);
}

const SHEET = vec2f(9.4, 12.4);
fn sheet_edge(p: vec2f) -> f32 {
  let q = abs(p - SHEET * 0.5) - SHEET * 0.5 + 0.12;
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - 0.12;
}
/** La hoja enmarcada sobre paño verde, con lo que se lleva escrito. */
fn framed_note(p: vec2f, dx: vec2f, dy: vec2f, written: f32) -> vec3f {
  let px = abs(dx) + abs(dy);
  let felt = vec3f(0.016, 0.052, 0.026) * (0.75 + 0.5 * fibers(p * vec2f(9.0, 3.0), 3));
  let mat = felt * mix(0.35, 1.0, smoothstep(-0.1, 0.55, sheet_edge(p - vec2f(0.03, 0.14))));
  var paper = ruled(vec3f(0.80, 0.72, 0.55), p, px);
  let ink = textureSampleGrad(note, clamped, p / SHEET, dx / SHEET, dy / SHEET);
  let shown = smoothstep(ink.ba - 0.012, ink.ba + 0.002, vec2f(written));
  let load = 0.90 + 0.10 * vnoise(p * 26.0);
  paper = mix(paper, vec3f(0.006, 0.022, 0.300), clamp(ink.r * shown.x * load, 0.0, 1.0));
  paper = mix(paper, vec3f(0.50, 0.028, 0.018), clamp(ink.g * shown.y * load, 0.0, 1.0));
  let edge = max(px.x, px.y);
  let on = (1.0 - smoothstep(-edge, edge, sheet_edge(p))) * (1.0 - holes(p));
  return mix(mat, paper, on);
}

@fragment fn fs_main(in: Out) -> @location(0) vec4f {
  // Todo lo que compara un píxel con el de al lado va antes de la primera bifurcación.
  let dx = dpdx(in.uv.xy);
  let dy = dpdy(in.uv.xy);
  let p = measured(in.world);
  let px = dpdx(p);
  let py = dpdy(p);
  let kind = in.kind.x;
  let v = normalize(eye() - in.world);
  let depth = length(eye() - in.world);
  let flat_n = normalize(in.n);
  let n0 = select(flat_n, -flat_n, dot(flat_n, v) < 0.0);
  let gloss = clamp(in.uv.z, 0.0, 1.0);
  var open = clamp(in.uv.w, 0.0, 1.0);
  var l = Light(in.day, in.day_to, in.lamp, in.lamp_to, open);
  if (in.kind.y > 0u) { l = on_wall(p.xy); open = 0.9; }

  if (kind == 22u) { return vec4f(in.tint * (0.02 + 9.0 * living.win.x), depth); }
  if (kind == 18u) { return vec4f(in.tint * arriving(l, n0, n0, living.look), depth); }
  if (kind == 21u) {
    let sheet = framed_note(in.uv.xy, dx, dy, living.win.y);
    var c = finished(sheet, l, n0, n0, v, p, vec3f(0.045), 0.10, 0.0, open);
    c += sheet * vec3f(1.0, 0.86, 0.62) * 0.75 * living.win.x * smoothstep(17.0, 1.0, in.uv.y);
    return vec4f(c, depth);
  }
  if (kind == 17u) {
    // La malla del hogar: alambre tejido que de lejos se funde.
    let w = in.uv.xy * 1.15;
    let f = abs(fract(w) - 0.5);
    let near = 1.0 - smoothstep(0.30, 1.0, (abs(dx.x) + abs(dy.x) + abs(dx.y) + abs(dy.y)) * 1.15);
    let wire = max(f.x, f.y);
    let cover = mix(0.46, smoothstep(0.30, 0.36, wire), near);
    let turn = fract(52.9829189 * fract(dot(in.clip.xy, vec2f(0.06711056, 0.00583715))));
    if (cover < 0.06 + 0.90 * turn * step(near, 0.98)) { discard; }
    let round = normalize(n0 + vec3f(sin((fract(w.x) - 0.5) * 9.0) * step(f.y, f.x), sin((fract(w.y) - 0.5) * 9.0) * step(f.x, f.y), 0.0) * 0.5 * near);
    return vec4f(finished(in.tint, l, n0, round, v, p, vec3f(0.12), 0.5, 0.4, open), depth);
  }

  var color = in.tint;
  var rough = 0.7;
  var f0 = vec3f(0.04);
  var metal = 0.0;
  var slope = vec3f(0.0);
  var fuzz = 0.0;
  var cavity = 0.0;

  if (kind >= 13u && kind <= 15u) {
    let seen = textureSampleGrad(prints, clamped, in.uv.xy, dx, dy).rgb;
    color = pow(seen, vec3f(2.2)) * in.tint * select(1.0, 0.62, kind == 14u);
    if (kind == 15u) {
      let s = wrapped(5, p, n0, px, py);
      color *= s.color * 1.1; slope = s.slope * 0.7; rough = 0.95; fuzz = 0.5; cavity = s.high;
    } else {
      // El dibujo en relieve: lo claro sobresale. Se mira la lámina apenas corrida para los dos lados.
      let t = vec2f(length(dx), length(dy));
      let e = max(max(t.x, t.y), 0.0005);
      let g = vec3f(0.3, 0.6, 0.1);
      let hx = dot(textureSampleGrad(prints, clamped, in.uv.xy + vec2f(e, 0.0), dx, dy).rgb - textureSampleGrad(prints, clamped, in.uv.xy - vec2f(e, 0.0), dx, dy).rgb, g);
      let hy = dot(textureSampleGrad(prints, clamped, in.uv.xy + vec2f(0.0, e), dx, dy).rgb - textureSampleGrad(prints, clamped, in.uv.xy - vec2f(0.0, e), dx, dy).rgb, g);
      slope = along(-vec2f(hx, hy) * select(0.35, 1.5, kind == 14u), n0, px, py, dx, dy);
      rough = select(mix(0.42, 0.12, gloss), 0.44, kind == 14u);
    }
  } else if (kind == 19u) {
    // Vidrio de color: oscuro de frente, encendido en los bordes.
    color = in.tint * (0.5 + 1.6 * pow(1.0 - max(dot(n0, v), 0.0), 2.0));
    rough = 0.08;
  } else {
    var layer = i32(kind);
    if (kind == 16u) { layer = 13; }
    if (kind == 20u) { layer = 6; }
    if (kind == 26u) { layer = 14; }
    var s: Skin;
    if (kind == 3u) {
      let k = vec2f(1.0 / (TILE[3] * WOOD_LONG), 1.0 / TILE[3]);
      let a = sheet_at(3, in.uv.xy * k, dx * k, dy * k);
      s = Skin(a[0].rgb * a[0].rgb * 2.0, a[0].a, along((a[1].xy - 0.5) * 4.0, n0, px, py, dx, dy), a[1].z * 2.0 - 1.0, a[1].w);
    } else { s = wrapped(layer, p, n0, px, py); }
    color = in.tint * s.color;
    slope = s.slope;
    rough = clamp(s.rough + (0.55 - gloss) * 0.42, 0.06, 1.0);
    cavity = s.high;
    switch kind {
      case 1u: { color = mix(color, vec3f(0.36, 0.33, 0.29), s.worn * 0.38); rough = s.rough; f0 = vec3f(0.03); }
      case 3u: { f0 = vec3f(0.045); }
      case 4u: { slope *= 1.25; f0 = vec3f(0.045); }
      case 5u: { fuzz = 0.6; rough = 1.0; f0 = vec3f(0.02); }
      case 6u, 20u: {
        metal = 1.0;
        f0 = color * 1.12;
        if (kind == 20u && in.uv.y < 4000.0) {
          // Martillado: bolitas en filas trabadas.
          let row = floor(in.uv.y / 3.1);
          let cell = vec2f(fract(in.uv.x / 3.6 + 0.5 * (row - 2.0 * floor(row * 0.5))) - 0.5, fract(in.uv.y / 3.1) - 0.5) * vec2f(3.6, 3.1);
          let d = length(cell) / 1.42;
          let dome = smoothstep(1.05, 0.95, d);
          slope += along(cell * dome * 0.55, n0, px, py, dx, dy);
          f0 *= mix(0.60, 1.0, smoothstep(1.25, 0.75, d));
        }
      }
      case 7u: { color = mix(color, vec3f(0.20, 0.16, 0.12), s.worn * 0.75); }
      case 8u: {
        // Cerámica: donde se cachó se ve la pasta blanca.
        color = mix(color, vec3f(0.62, 0.58, 0.52), s.worn * smoothstep(0.35, 0.05, in.tint.g));
        rough = clamp(s.rough, 0.07, 1.0);
        f0 = vec3f(0.045);
      }
      case 9u: { f0 = vec3f(0.10); rough = s.rough; }
      case 26u: {
        // El pelo acostado: opaco de frente y plateado cuando la luz viene de atrás, a lo largo de cada mechón.
        fuzz = 0.55;
        f0 = vec3f(0.040);
        rough = s.rough;
      }
      case 11u, 12u: { fuzz = 1.0; rough = 1.0; f0 = vec3f(0.015); }
      default: {}
    }
  }
  let n = normalize(n0 + slope - n0 * dot(slope, n0) * 0.5);
  open *= clamp(1.0 + cavity * 0.55, 0.45, 1.0);
  var c = finished(color, l, n0, n, v, p, f0, rough, metal, open);
  // El pelo de la felpa y de la tela agarra luz en los bordes.
  if (fuzz > 0.0) { c += color * arriving(l, n0, n0, living.look) * fuzz * 1.3 * pow(1.0 - max(dot(n0, v), 0.0), 2.5); }
  // La lámpara del cuadro también le da al marco.
  if (in.kind.y == 1u) { c += color * vec3f(1.0, 0.80, 0.52) * living.win.x * 0.35 * max(n.y, 0.0); }
  return vec4f(c, depth);
}

struct Wall { @builtin(position) clip: vec4f, @location(0) p: vec3f }
@vertex fn vs_wall(@location(0) position: vec3f) -> Wall {
  let world = placed(position);
  return Wall(scene.view_proj * vec4f(world - vec3f(0.0, 0.0, living.win.z), 1.0), position);
}

@fragment fn fs_wall(in: Wall) -> @location(0) vec4f {
  let p = in.p;
  let world = placed(p);
  let uv = (p.xy - WALL_AT.xy) / WALL_AT.zw * vec2f(1.0, -1.0);
  let c = textureSample(wall_color, clamped, uv);
  let r = textureSample(wall_relief, clamped, uv);
  // De cerca, el grano de verdad: la lámina de la pared entera no llega a tanto.
  let mortar = abs(p.x) < 50.0 && p.y < 0.0 && p.y > -112.0;
  let layer = select(select(0, 2, p.y < -109.6), 1, mortar);
  let fine = vec2f(41.0, 37.0);
  let grain = textureSample(skins, smp, p.xy / fine, layer);
  let bumps = textureSample(reliefs, smp, p.xy / fine, layer).xy - 0.5;
  let v = normalize(eye() - world);
  let n0 = vec3f(0.0, 0.0, 1.0);
  let slope = (r.xy - 0.5) * 2.0 + bumps * vec2f(1.3);
  let n = normalize(vec3f(slope, 1.0));
  let l = on_wall(p.xy);
  let hollow = clamp(r.z * 2.0, 0.35, 1.0);
  let color = c.rgb * c.rgb * mix(vec3f(1.0), grain.rgb * grain.rgb * 2.0, 0.28) * mix(0.72, 1.0, hollow);
  var out = finished(color, l, n0, n, v, p + vec3f(0.0, 0.0, 1.5), vec3f(0.035), clamp(c.a, 0.3, 1.0), 0.0, l.open * hollow);
  // La lámpara del cuadro baña la pared de abajo.
  if (living.win.x > 0.01) {
    let from_lamp = (world.xy - living.hung.xy - vec2f(0.0, living.hung.w)) / vec2f(9.0, 10.0);
    out += color * vec3f(1.0, 0.78, 0.48) * living.win.x * 0.30 * exp(-dot(from_lamp, from_lamp));
  }
  return vec4f(out, length(eye() - world));
}

// ------------------------------------------------------------------ afuera

struct Outside { @builtin(position) clip: vec4f, @location(0) world: vec3f }
@vertex fn vs_garden(@builtin(vertex_index) i: u32) -> Outside {
  let q = vec2f(select(0.0, 1.0, i == 1u || i == 2u || i == 4u), select(0.0, 1.0, i == 2u || i > 3u));
  let world = placed(vec3f(mix(-620.0, 620.0, q.x), mix(-420.0, 330.0, q.y), -72.0));
  return Outside(scene.view_proj * vec4f(world - vec3f(0.0, 0.0, living.win.z), 1.0), world);
}

struct Layer { z: f32, at: vec4f, sheet: vec4f, haze: f32, blur: f32 }

/** Una capa del jardín, a su distancia, vista desde donde está el ojo. */
fn layer_at(o: vec3f, d: vec3f, l: Layer) -> vec4f {
  let q = o + d * ((l.z - o.z) / d.z);
  let f = (q.xy - l.at.xy) / (l.at.zw - l.at.xy);
  let inside = smoothstep(vec2f(0.0), vec2f(0.012), f) * smoothstep(vec2f(0.0), vec2f(0.012), 1.0 - f);
  let g = clamp(f, vec2f(0.002), vec2f(0.998));
  let uv = l.sheet.xy + vec2f(g.x, 1.0 - g.y) * l.sheet.zw;
  let s = textureSampleLevel(garden, clamped, uv, l.blur);
  return vec4f(pow(s.rgb, vec3f(2.6)) * 12.0, s.a * inside.x * inside.y);
}

@fragment fn fs_garden(in: Outside) -> @location(0) vec4f {
  let o = measured(eye());
  let p = measured(in.world);
  let d = normalize(p - o);
  let left = (o + d * (-o.z / d.z)).x < 0.0;
  let size = vec2f(textureDimensions(garden));
  let up = smoothstep(-0.10, 0.22, d.y);
  let glare = select(mix(vec3f(1.8, 2.3, 2.1), vec3f(4.2, 5.2, 5.8), up), mix(vec3f(1.5, 1.9, 1.3), vec3f(3.6, 4.2, 3.4), up), left);
  // Al fondo, el monte fuera de foco: manchas de hojas con el cielo colándose entre ellas.
  let far = o + d * ((-900.0 - o.z) / d.z);
  let leaves = fbm(far.xy * 0.0125 + 3.0, 4) + 0.30 * (vnoise(far.xy * 0.06) - 0.5);
  let thick = smoothstep(0.62, 0.40, leaves + select(smoothstep(-40.0, 120.0, far.y) * 0.45, -0.10, left));
  let lit = mix(vec3f(0.20, 0.34, 0.12), vec3f(0.80, 1.15, 0.55), smoothstep(0.25, 0.75, vnoise(far.xy * 0.035 + 20.0)));
  var c = mix(glare, lit, thick * 0.86);
  for (var i = 0; i < 3; i++) {
    let l = GARDEN[select(3, 0, left) + i];
    let s = layer_at(o, d, Layer(l.z, l.at, l.sheet / size.xyxy, l.haze, l.blur));
    c = mix(c, mix(s.rgb * vec3f(0.27, 0.30, 0.20), glare, l.haze), s.a);
  }
  return vec4f(c * living.look.x, length(eye() - in.world) + 60.0);
}

// Las mismas de `garden-views.json`: distancia, qué cubren y dónde están en la lámina.
const GARDEN = array<Layer, 6>(
  Layer(-420.0, vec4f(-850.0, -190.0, -140.0, 215.0), vec4f(0.0, 0.0, 640.0, 365.0), 0.14, 1.4),
  Layer(-150.0, vec4f(-505.0, -150.0, -130.0, 95.0), vec4f(0.0, 365.0, 720.0, 470.0), 0.05, 0.9),
  Layer(-86.0, vec4f(-455.0, -150.0, -125.0, -42.0), vec4f(0.0, 835.0, 720.0, 236.0), 0.03, 0.8),
  Layer(-420.0, vec4f(130.0, -190.0, 880.0, 215.0), vec4f(720.0, 0.0, 512.0, 276.0), 0.22, 1.2),
  Layer(-150.0, vec4f(115.0, -40.0, 525.0, 95.0), vec4f(720.0, 276.0, 720.0, 237.0), 0.10, 0.9),
  Layer(-92.0, vec4f(110.0, -150.0, 480.0, -36.0), vec4f(720.0, 513.0, 720.0, 222.0), 0.06, 0.8),
);

// ------------------------------------------------------------------ los vidrios

struct Pane { @builtin(position) clip: vec4f, @location(0) world: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f }
@vertex fn vs_glass(@location(0) position: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f) -> Pane {
  let world = placed(position);
  return Pane(scene.view_proj * vec4f(world - vec3f(0.0, 0.0, living.win.z), 1.0), world, normal, uv);
}
/** Con polvo y alguna telaraña: casi no se ven, salvo donde agarran la luz. */
@fragment fn fs_glass(in: Pane) -> @location(0) vec4f {
  let v = normalize(eye() - in.world);
  let flat_n = normalize(in.n);
  let wave = (vec2f(vnoise(in.uv * 0.07), vnoise(in.uv * 0.07 + 40.0)) - 0.5) * 0.02;
  let n = normalize(select(flat_n, -flat_n, dot(flat_n, v) < 0.0) + vec3f(wave, 0.0));
  let p = measured(in.world);
  let q = in.uv;
  let film = fbm(q * vec2f(0.06, 0.045) + 3.0, 3);
  let speck = smoothstep(0.90, 0.99, vnoise(q * 2.9 + 11.0));
  let rub = smoothstep(0.78, 0.96, fibers(vec2f(q.x * 0.05 + q.y * 0.03, q.y * 0.5 - q.x * 0.3), 2)) * 0.05;
  let dust = clamp(0.012 + 0.050 * film + 0.12 * speck + rub + 0.13 * exp(-q.y * 0.12), 0.0, 0.5);
  let nv = max(dot(n, v), 0.0);
  let fresnel = 0.08 + 0.75 * pow(1.0 - nv, 5.0);
  let glow = reflected(house, clamped, p, reflect(-v, n), 0.05, living.look) * fresnel;
  return vec4f(vec3f(1.5, 1.75, 1.6) * dust * living.look.x + glow, dust * 0.8 + fresnel * 0.5);
}
