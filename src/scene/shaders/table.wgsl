import { hash21, vnoise, fibers } from "./noise.wgsl";
import { pores_at } from "./wood.wgsl";
import { Scene, Surface, sun_shadow, shade, room, living_at } from "./scene.wgsl";
import { reflected, mirror_share } from "./living-light.wgsl";

struct Table {
  size: vec4f,            // medio ancho, medio fondo, cambio de mesa, 1 si el cambio es sin deslizar
  states: array<vec4f, 2>, // franja de cada tanto (x0, z0, ancho, alto)
  state_ink: vec4f,       // opacidad y avance del cambio, por lado
  lines: array<vec4f, 3>, // líneas de tiza (x0, z0, x1, z1)
  line_alpha: vec4f,
  ghosts: array<vec4f, 2>, // dónde caerá el próximo fósforo (x, z, giro, opacidad)
  hover: vec4f,           // luz sobre cada mitad, largo y grueso del fósforo
  kinds: vec4f,           // mesa de ahora, la que entra (0 nogal, 1 tablones, 2 mantel, 3 paño, 4 cuero), y si hay mantel a los costados
  hems: array<vec4f, 3>,  // borde de cada tela: hacia adentro (x, z), distancia y semilla
  slides: vec4f,          // cuánto se corrió cada tela a lo largo de su borde. w: cuánto se alarga la mesa hacia quien mira
  ruffles: vec4f,         // cuánto se arruga cada una mientras la arrastran
  glass: vec4f,           // el cenicero: dónde está (x, z), cuánto se levantó y cuánto giró
  glass_look: vec4f,      // si está, y su resalte; en el living, cuánta luz del día y cuánta de la casa refleja la mesa
}

@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var<uniform> board: Table;
@group(0) @binding(2) var shadow_map: texture_depth_2d;
@group(0) @binding(3) var shadow_cmp: sampler_comparison;
@group(0) @binding(4) var contact_map: texture_2d<f32>;
@group(0) @binding(5) var smp: sampler;
@group(0) @binding(6) var grain_smp: sampler;
@group(1) @binding(0) var color_a: texture_2d<f32>;
@group(1) @binding(1) var relief_a: texture_2d<f32>;
@group(1) @binding(2) var color_b: texture_2d<f32>;
@group(1) @binding(3) var relief_b: texture_2d<f32>;
@group(1) @binding(4) var state_a: texture_2d<f32>;
@group(1) @binding(5) var state_b: texture_2d<f32>;
@group(1) @binding(6) var cloth_color: texture_2d<f32>;
@group(1) @binding(8) var house: texture_2d_array<f32>;
@group(1) @binding(7) var cloth_relief: texture_2d<f32>;

// La madera horneada cubre esto; más allá se repite en espejo.
const BAKED = vec2f(38.0, 25.0);

struct Out {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) n: vec3f,
}

@vertex fn vs_main(@builtin(vertex_index) i: u32) -> Out {
  var corner = array<vec2f, 6>(vec2f(-1, -1), vec2f(-1, 1), vec2f(1, 1), vec2f(-1, -1), vec2f(1, 1), vec2f(1, -1));
  let c = corner[i % 6u];
  let face = i / 6u;
  let h = board.size.xy;
  let front = h.y + board.slides.w;
  var world = vec3f(c.x * h.x, 0.0, select(-h.y, front, c.y > 0.0));
  var n = vec3f(0.0, 1.0, 0.0);
  let drop = (c.y * 0.5 + 0.5) * -3.2;
  if (face == 1u) { world = vec3f(c.x * h.x, drop, front); n = vec3f(0.0, 0.0, 1.0); }
  if (face == 2u) { world = vec3f(-h.x, drop, select(-h.y, front, c.x > 0.0)); n = vec3f(-1.0, 0.0, 0.0); }
  if (face == 3u) { world = vec3f(h.x, drop, select(-h.y, front, c.x > 0.0)); n = vec3f(1.0, 0.0, 0.0); }
  var out: Out;
  out.clip = scene.view_proj * vec4f(world, 1.0);
  out.world = world;
  out.n = n;
  return out;
}

/** Cuánto falta hasta el borde de la mesa: al del costado y al del fondo o al de adelante, el más cercano. */
fn margin(p: vec2f) -> vec2f {
  let h = board.size.xy;
  return vec2f(h.x - abs(p.x), min(p.y + h.y, h.y + board.slides.w - p.y));
}

fn segment(p: vec2f, a: vec2f, b: vec2f) -> vec2f {
  let ab = b - a;
  let t = clamp(dot(p - a, ab) / max(dot(ab, ab), 0.0001), 0.0, 1.0);
  return vec2f(length(p - a - ab * t), t * length(ab));
}

/** Lo que la fibra le deja agarrar a la tiza en cada punto. */
fn tooth_at(p: vec2f) -> f32 {
  return 0.6 * vnoise(p * vec2f(9.0, 21.0)) + 0.4 * vnoise(p * vec2f(26.0, 44.0) + 7.0);
}

/** Pliegues de una tela corrida: nacen en el borde y se pierden hacia adentro. */
fn folds(q: vec2f) -> f32 {
  return 0.62 * vnoise(vec2f(q.x * 0.17, q.y * 0.045)) + 0.26 * vnoise(vec2f(q.x * 0.43 + 9.0, q.y * 0.11)) + 0.12 * vnoise(q * vec2f(0.9, 0.5) + 40.0);
}

/** Qué tan adentro de la tela está el punto. El borde ondula con los pliegues. */
fn inside(p: vec2f, hem: vec4f, slide: f32) -> vec2f {
  let along = dot(p, vec2f(-hem.y, hem.x)) - slide + hem.w * 37.0;
  let wave = 0.9 * (vnoise(vec2f(along * 0.13, hem.w)) - 0.5) + 0.3 * (vnoise(vec2f(along * 0.41, hem.w + 5.0)) - 0.5);
  return vec2f(along, dot(p, hem.xy) - hem.z + wave);
}

const RIM = 3.3;
const FOOT = 2.95;
const TALL = 1.5;

/** Lo que el cenicero le hace a la luz que llega a la mesa: x, cuánto sol pasa; y, cuánto tapa de cerca. */
fn through_glass(p: vec2f) -> vec2f {
  if (board.glass_look.x < 0.5) { return vec2f(1.0); }
  let off = p - board.glass.xy;
  if (dot(off, off) > 60.0) { return vec2f(1.0); }
  let lift = board.glass.z;
  // La sombra va del pie al borde, corrida para el lado contrario a la ventana.
  let away = -scene.light.xz / scene.light.y;
  let rise = away * lift;
  let span = away * TALL;
  let t = clamp(dot(off - rise, span) / dot(span, span), 0.0, 1.0);
  let d = length(off - rise - span * t) - mix(FOOT, RIM, t);
  let soft = 0.10 + 0.22 * t + 0.16 * lift;
  let body = 1.0 - smoothstep(-soft, soft, d);
  // El vidrio no tapa: corre la luz. La saca de abajo de las paredes y la junta en una media luna del otro lado.
  let q = off - rise - span * 0.86;
  let r = length(q) / RIM;
  let turn = atan2(q.y, q.x);
  let wall = smoothstep(0.55, 0.80, r);
  let toward = dot(q, normalize(away)) / max(length(q), 0.001);
  let ripple = 0.72 + 0.28 * sin(turn * 24.0) * sin(turn * 7.0 + 1.0);
  let bright = exp(-pow((r - 0.86) / 0.055, 2.0)) * smoothstep(0.25, 0.95, toward) * 2.3
    + exp(-pow((r - 0.60) / 0.10, 2.0)) * smoothstep(0.55, 1.0, toward) * 0.55;
  let near = exp(-max(length(off) - FOOT, 0.0) * 2.6) * exp(-lift * 1.6);
  return vec2f(1.0 - body * mix(0.20, 0.66, wall) + body * bright * ripple * exp(-lift * 0.5), 1.0 - 0.42 * near);
}

/** El cuero sin espejos: retazos del mismo horneado, cada uno corrido a otro lugar y fundido con sus vecinos. */
fn patches(baked: texture_2d<f32>, plane: vec2f, gx: vec2f, gy: vec2f) -> vec4f {
  let step_size = vec2f(42.0, 27.0);
  let q = plane / step_size + vec2f(0.5, 0.42) + 0.05 * vec2f(vnoise(plane * 0.21), vnoise(plane * 0.21 + 50.0));
  let cell = floor(q);
  let w = smoothstep(vec2f(0.40), vec2f(0.60), q - cell);
  var sum = vec4f(0.0);
  for (var i = 0; i < 2; i++) {
    for (var j = 0; j < 2; j++) {
      let weight = select(1.0 - w.x, w.x, i == 1) * select(1.0 - w.y, w.y, j == 1);
      if (weight < 0.002) { continue; }
      let c = cell + vec2f(f32(i), f32(j));
      let center = (c - vec2f(0.5, 0.42)) * step_size;
      let shift = (vec2f(hash21(c + 3.0), hash21(c + 19.0)) - 0.5) * vec2f(20.0, 14.0);
      sum += weight * textureSampleGrad(baked, grain_smp, (plane - center + shift) / (BAKED * 2.0) + 0.5, gx / (BAKED * 2.0), gy / (BAKED * 2.0));
    }
  }
  return sum;
}

@fragment fn fs_main(in: Out) -> @location(0) vec4f {
  let p = in.world.xz;
  // En los cantos se repite la veta del borde.
  let on_top = in.n.y > 0.5;
  var plane = p;
  if (!on_top) { plane = vec2f(p.x + in.world.y * 0.2, p.y + in.world.y * 0.9); }
  let uv = plane / (BAKED * 2.0) + 0.5;
  let color = textureSample(color_a, grain_smp, uv);
  let relief = textureSample(relief_a, grain_smp, uv);
  return vec4f(surface(in.world, in.n, plane, in.clip.xy, color, relief, dpdx(p), dpdy(p)), length(scene.eye.xyz - in.world));
}

/** La mesa en un punto, con todo lo que tiene pintado, tendido o apoyado encima. */
fn surface(world: vec3f, up: vec3f, plane: vec2f, pixel: vec2f, first: vec4f, first_relief: vec4f, gx: vec2f, gy: vec2f) -> vec3f {
  let p = world.xz;
  let on_top = up.y > 0.5;
  let uv = plane / (BAKED * 2.0) + 0.5;
  let k = board.size.z;

  var color = first;
  var relief = first_relief;
  var swap = 0.0;
  var color2 = color;
  var relief2 = relief;
  if (board.kinds.x > 3.5) {
    color = patches(color_a, plane, gx, gy);
    relief = patches(relief_a, plane, gx, gy);
  }
  // La otra mesa sólo hace falta mientras se cambia.
  if (k > 0.0) {
    color2 = textureSampleGrad(color_b, grain_smp, uv, gx / (BAKED * 2.0), gy / (BAKED * 2.0));
    relief2 = textureSampleGrad(relief_b, grain_smp, uv, gx / (BAKED * 2.0), gy / (BAKED * 2.0));
    if (board.kinds.y > 3.5) {
      color2 = patches(color_b, plane, gx, gy);
      relief2 = patches(relief_b, plane, gx, gy);
    }
    let dissolve = smoothstep(k * 1.4 - 0.4, k * 1.4, relief2.z * 0.35 + vnoise(p * 0.45) * 0.65);
    swap = select(1.0 - dissolve, k, k >= 1.0);
  }
  // Las telas no se funden: se tienden desde la derecha, y para sacarlas se tira de ellas para el mismo lado.
  var laid = 0.0;
  if (k > 0.0 && k < 1.0 && board.size.w < 0.5 && max(board.kinds.x, board.kinds.y) > 1.5) {
    let lay = board.kinds.y > 1.5;
    let front = mix(46.0, -46.0, select(1.0 - k, k, lay)) + 1.6 * (vnoise(vec2f(p.y * 0.16, k * 3.0)) - 0.5) + p.y * 0.12;
    let cover = smoothstep(-0.05, 0.05, p.x - front);
    swap = select(1.0 - cover, cover, lay);
    laid = (1.0 - cover) * exp(-max(front - p.x, 0.0) * 1.6);
  }
  let kind = select(board.kinds.x, board.kinds.y, swap > 0.5);
  let woody = select(0.0, 1.0, kind < 1.5);
  color = mix(color, color2, swap);
  relief = mix(relief, relief2, swap);

  // El mantel corrido: de abajo hacia arriba, cada tela tapa y hace sombra a lo que tiene debajo.
  var draped = 0.0;
  var shaded = 1.0;
  var q = vec2f(0.0);
  var hem = board.hems[0];
  var ruffle = 0.0;
  if (board.kinds.z > 0.5) {
    let toward = scene.light.xz / scene.light.y * 0.34;
    for (var i = 0; i < 3; i++) {
      let edge = board.hems[i];
      // Lejos del borde no hay onda ni sombra que calcular.
      let deep = dot(p, edge.xy) - edge.z;
      if (deep < -3.0) { continue; }
      let at = inside(p, edge, board.slides[i]);
      if (deep > 1.5) {
        shaded = 1.0;
        draped = 1.0;
      } else {
        let cover = smoothstep(-0.03, 0.03, at.y);
        let dim = smoothstep(-0.22, 0.16, inside(p + toward, edge, board.slides[i]).y);
        let under = 1.0 - max(0.55 * dim, 0.42 * exp(min(at.y, 0.0) * 3.2));
        shaded = mix(shaded * under, 1.0, cover);
        draped = max(draped, cover);
      }
      if (at.y > -0.03) { q = at; hem = edge; ruffle = board.ruffles[i]; }
    }
  }

  var albedo = pow(color.rgb, vec3f(2.2));
  var rough = color.a;
  // Fibra fina calculada en el momento: la madera no se ve borrosa de cerca.
  let dist = length(scene.eye.xyz - world);
  let close = (1.0 - smoothstep(30.0, 75.0, dist)) * woody;
  var micro = 0.0;
  var dash = 0.0;
  if (close > 0.0 && draped < 1.0) {
    micro = fibers(vec2f(plane.x * 6.5, plane.y * 62.0), 3) - 0.5;
    let some = smoothstep(0.25, 0.7, vnoise(plane * vec2f(0.6, 2.1)));
    if (some > 0.0) { dash = pores_at(plane + 40.0, vec2f(0.42, 0.034), 0.42) * some; }
  }
  albedo *= 1.0 + close * (0.26 * micro - 0.26 * dash);
  rough = clamp(rough + close * (0.12 * micro + 0.2 * dash), 0.2, 0.97);

  var n = up;
  if (on_top) {
    var t = (relief.xy * 2.0 - 1.0) + vec2f(0.0, micro * 0.05 * close);
    if (kind > 3.5) {
      // Los dobleces de haber estado guardada: cruzan toda la mesa.
      let fold = p - vec2f(21.0 + 0.3 * vnoise(vec2f(p.y * 0.2, 4.0)), -10.5 + 0.3 * vnoise(vec2f(p.x * 0.2, 9.0)));
      t += fold * exp(-fold * fold * 7.0) * 0.55;
    }
    n = normalize(vec3f(t.x, 1.0, t.y));
    // Canto redondeado
    let edge = margin(p);
    n = normalize(n + vec3f(sign(p.x) * exp(-edge.x * 5.0), 0.0, sign(p.y) * exp(-edge.y * 5.0)) * 0.9);
    if (woody > 0.0 && min(edge.x, edge.y) < 4.0) { albedo *= 1.0 + 0.7 * exp(-min(edge.x, edge.y) * 3.0) * vnoise(p * vec2f(0.8, 2.0)); }
  }

  // La mesa de paño tiene su marco de madera lustrada.
  var frame = 0.0;
  if (kind > 2.5 && kind < 3.5) {
    let sides = margin(p);
    let edge = min(sides.x, sides.y);
    frame = select(1.0, 1.0 - smoothstep(1.7, 1.74, edge), on_top);
    var grain = 0.0;
    if (frame > 0.0) { grain = fibers(vec2f(plane.x * 0.7, plane.y * 9.0), 4); }
    albedo = mix(albedo * (1.0 - 0.6 * exp(-max(edge - 1.74, 0.0) * 4.0)), mix(vec3f(0.030, 0.0105, 0.005), vec3f(0.150, 0.058, 0.024), grain), frame);
    rough = mix(rough, 0.34, frame);
    let bevel = smoothstep(1.45, 1.7, edge);
    n = normalize(mix(n, normalize(up - vec3f(sign(p.x) * step(sides.x, sides.y), 0.0, sign(p.y) * step(sides.y, sides.x)) * bevel * 0.7), frame));
  }

  if (draped > 0.0) {
    let f = folds(q + hem.w * 5.0);
    let slope = vec2f(folds(q + hem.w * 5.0 + vec2f(0.2, 0.0)) - f, folds(q + hem.w * 5.0 + vec2f(0.0, 0.2)) - f) / 0.2;
    // La trama va derecha con el borde y se corre con cada pliegue.
    let weave = q + vec2f((f - 0.5) * (0.9 + 0.5 * ruffle), 0.0);
    let turn = mat2x2f(vec2f(-hem.y, hem.x), vec2f(hem.x, hem.y));
    let cloth_uv = weave / (BAKED * 2.0) + 0.5;
    let ddx = (gx * turn) / (BAKED * 2.0);
    let ddy = (gy * turn) / (BAKED * 2.0);
    let dye = textureSampleGrad(cloth_color, grain_smp, cloth_uv, ddx, ddy);
    let bumps = textureSampleGrad(cloth_relief, grain_smp, cloth_uv, ddx, ddy).xy * 2.0 - 1.0;
    // Dobladillo: tela doble, con el borde redondeado y su costura.
    let stitch = (1.0 - smoothstep(0.02, 0.05, abs(q.y - 0.62))) * smoothstep(0.18, 0.3, abs(fract(q.x * 2.4) - 0.5));
    let ledge = exp(-abs(q.y - 0.74) * 12.0);
    var fabric = pow(dye.rgb, vec3f(2.2));
    fabric *= 1.0 - 0.30 * ledge;
    fabric = mix(fabric, vec3f(0.52, 0.48, 0.42), 0.7 * stitch);
    let tilt = bumps + slope * (-1.15 - 1.7 * ruffle) + vec2f(0.0, -1.4 * exp(-max(q.y, 0.0) * 9.0) + 0.45 * ledge);
    let flat_n = vec3f(tilt.x * -hem.y + tilt.y * hem.x, 1.0, tilt.x * hem.x + tilt.y * hem.y);
    albedo = mix(albedo, fabric, draped);
    rough = mix(rough, 0.9, draped);
    if (on_top) { n = normalize(mix(n, normalize(flat_n), draped)); }
  }

  // Tiza: agarra en lo alto de la fibra y salta los poros.
  var chalk = 0.0;
  var ghost = 0.0;
  if (on_top) {
    for (var i = 0; i < 2; i++) {
      let r = board.states[i];
      let away = abs(p - r.xy - r.zw * 0.5) - r.zw * 0.5;
      if (max(away.x, away.y) > 0.05) { continue; }
      // El trazo tiembla un poco: es una mano, no una imprenta.
      let shake = vec2f(vnoise(p * 7.0), vnoise(p * 7.0 + 30.0)) - 0.5;
      let q = (p + shake * 0.055 - r.xy) / r.zw;
      if (all(q > vec2f(0.0)) && all(q < vec2f(1.0))) {
        var t: vec4f;
        if (i == 0) { t = textureSampleLevel(state_a, smp, q, 1.2); } else { t = textureSampleLevel(state_b, smp, q, 1.2); }
        // Se escribe de izquierda a derecha; lo borrado deja una pátina.
        let tooth = tooth_at(p);
        let pen = board.state_ink[i * 2 + 1] * 1.5 - 0.25;
        let written = 1.0 - smoothstep(pen - 0.12, pen + 0.02, q.x + (tooth - 0.5) * 0.12);
        let ink = max(t.g * written, t.b * mix(1.0, 0.055, written));
        if (ink <= 0.0) { continue; }
        // Costado de la tiza: el centro del trazo carga más y los bordes se desgranan.
        let grain = smoothstep(0.62 - 0.62 * ink, 0.86 - 0.40 * ink, tooth);
        chalk = max(chalk, ink * mix(0.14, 1.0, grain) * board.state_ink[i * 2]);
      }
    }
    for (var i = 0; i < 3; i++) {
      let l = board.lines[i];
      if (board.line_alpha[i] <= 0.0 || segment(p, l.xy, l.zw).x > 0.25) { continue; }
      let wobble = vec2f(vnoise(vec2f(p.y * 0.35, 3.0)), vnoise(vec2f(p.x * 0.35, 8.0))) * 0.14 - 0.07;
      let d = segment(p + wobble, l.xy, l.zw);
      let body = 1.0 - smoothstep(0.03, 0.085, d.x);
      chalk = max(chalk, body * smoothstep(0.30, 0.55, tooth_at(p)) * 0.62 * board.line_alpha[i]);
    }
    for (var i = 0; i < 2; i++) {
      let g = board.ghosts[i];
      if (g.w < 0.004) { continue; }
      let c = cos(g.z);
      let s = sin(g.z);
      let rel = p - g.xy;
      let q = vec2f(rel.x * c - rel.y * s, rel.x * s + rel.y * c);
      let half = board.hover.z * 0.5 - 0.12;
      let d = length(vec2f(q.x - clamp(q.x, -half, half), q.y));
      // La sombra de un fósforo que todavía no está: palito más cabeza, con el borde difuso.
      let head = length((q - vec2f(half - 0.02, 0.0)) * vec2f(0.8, 1.0)) - 0.21;
      let body = min(d - board.hover.w * 0.62, head);
      ghost = max(ghost, (1.0 - smoothstep(-0.10, 0.24, body)) * g.w);
    }
  }
  // Sobre el mantel la tiza no se vería: ahí se escribe con fibra negra.
  let inked = max(select(0.0, 1.0, kind > 1.5 && kind < 2.5), draped);
  chalk = mix(chalk, smoothstep(0.03, 0.22, chalk), inked);
  albedo = mix(albedo, mix(vec3f(0.78, 0.75, 0.68), vec3f(0.012, 0.010, 0.014), inked), chalk * 0.92);
  rough = mix(rough, 0.95, chalk);

  let contact_uv = (p - scene.contact.xy) / scene.contact.zw;
  var occlusion = 1.0;
  if (on_top && all(contact_uv > vec2f(0.0)) && all(contact_uv < vec2f(1.0))) {
    occlusion = 1.0 - 0.86 * textureSampleLevel(contact_map, smp, contact_uv, 0.0).r;
  }
  let glass = through_glass(p);
  occlusion *= shaded * (1.0 - 0.5 * laid) * glass.y;
  let shadow = sun_shadow(scene, shadow_map, shadow_cmp, world, up, pixel) * glass.x;
  let woolly = max(select(0.0, 1.0, kind > 1.5 && kind < 3.5) * (1.0 - frame), draped);
  let f = Surface(albedo, rough, n, 0.04 * (1.0 - chalk) * (1.0 - 0.8 * woolly), occlusion);
  var lit = shade(scene, f, world, shadow * mix(1.0, occlusion, 0.55));
  // El pelo del paño y la pelusa de la tela brillan apenas cuando se los mira de costado.
  lit += lit * woolly * 0.9 * pow(1.0 - max(dot(normalize(scene.eye.xyz - world), n), 0.0), 3.0);
  if (kind > 3.5 && scene.light_color.w > 0.5) {
    // El lustre del cuero: la casa y las ventanas, reflejadas donde están de verdad.
    let view = normalize(scene.eye.xyz - world);
    let nv = max(dot(view, n), 0.02);
    let polish = clamp(rough, 0.2, 1.0);
    let back = reflect(-view, n);
    // De la ventana derecha entra cielo abierto, frío; del lado de los árboles llega menos y más tibio.
    let sky_side = mix(vec3f(0.62, 0.60, 0.58), vec3f(1.05, 1.60, 2.20), smoothstep(-0.15, 0.55, back.x + p.x * 0.006));
    lit += sky_side * reflected(house, smp, living_at(scene, world), back, polish, vec4f(board.glass_look.zw, 0.0, 0.0)) * mirror_share(vec3f(0.045), polish, nv) * mix(0.35, 1.0, occlusion) * (1.0 - chalk);
    // El cuero cae por el costado: ahí da la claridad de la pieza, que se pierde hacia abajo.
    if (!on_top) { lit += albedo * mix(vec3f(0.62, 0.58, 0.50), vec3f(0.50, 0.58, 0.70), 0.5 + 0.5 * up.x) * exp(world.y * 0.35) * (0.8 + 0.4 * vnoise(vec2f(plane.x * 0.5, world.y * 0.3))); }
  }
  lit *= 1.0 - 0.74 * ghost;
  let side = select(board.hover.y, board.hover.x, p.x < 0.0);
  lit *= 1.0 + side * 0.16 * smoothstep(0.0, 1.2, abs(p.x));
  return lit;
}

struct Glass {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) n: vec3f,
  @location(2) local: vec3f,
}

fn spin(v: vec3f, angle: f32) -> vec3f {
  let c = cos(angle);
  let s = sin(angle);
  return vec3f(c * v.x + s * v.z, v.y, c * v.z - s * v.x);
}

@vertex fn vs_glass(@location(0) position: vec3f, @location(1) normal: vec3f) -> Glass {
  var out: Glass;
  out.world = spin(position, board.glass.w) + vec3f(board.glass.x, board.glass.z, board.glass.y);
  out.n = spin(normal, board.glass.w);
  out.local = position;
  out.clip = scene.view_proj * vec4f(out.world, 1.0);
  return out;
}

/** Vidrio prensado: se ve la mesa de abajo, corrida por cada cara, y encima lo que refleja del salón. */
@fragment fn fs_glass(in: Glass) -> @location(0) vec4f {
  let center = vec3f(board.glass.x, board.glass.z, board.glass.y);
  let radius = length(in.local.xz);
  let turn = atan2(in.local.z, in.local.x);
  let fine = max(length(dpdx(in.local)), length(dpdy(in.local)));
  let round = spin(vec3f(-sin(turn), 0.0, cos(turn)), board.glass.w);
  var n = normalize(in.n);
  // La pared de afuera viene estriada del molde, y nada queda perfectamente liso.
  let outside = smoothstep(3.18, 3.30, radius + max(1.2 - in.local.y, 0.0) * 0.12) * smoothstep(0.35, 0.0, n.y);
  n = normalize(n + round * sin(turn * 36.0) * 0.30 * outside * (1.0 - smoothstep(0.08, 0.25, fine)));
  n = normalize(n + (vec3f(vnoise(in.local.xz * 1.9), 0.5, vnoise(in.local.zx * 1.9 + 9.0)) - 0.5) * 0.05);

  let toward = normalize(in.world - scene.eye.xyz);
  let facing = max(dot(n, -toward), 0.0);
  let ray = refract(toward, n, 1.0 / 1.5);
  let high = max(in.world.y, 0.02);
  let reach = min(high / max(-ray.y, 0.2), 4.0);
  var p = in.world.xz + ray.xz * reach;

  // Por adentro del borde se ven las estrías de la pared de afuera, menos en las muescas, que son lisas.
  let wall = smoothstep(2.42, 2.62, radius) * (1.0 - smoothstep(3.16, 3.26, radius));
  let notch = smoothstep(0.05, 0.30, 1.46 - in.local.y) * smoothstep(2.60, 2.72, radius) * (1.0 - smoothstep(3.10, 3.2, radius));
  let flutes = wall * (1.0 - notch) * (1.0 - smoothstep(0.10, 0.30, fine));
  let rib = sin(turn * 48.0);
  p += round.xz * rib * 0.34 * flutes;

  // Abajo tiene la estrella tallada: cada gajo corre la madera para un lado.
  let q = spin(vec3f(p.x - center.x, 0.0, p.y - center.z), -board.glass.w);
  let deep = length(q.xz);
  let gajo = atan2(q.z, q.x) * 24.0 / 6.2831853;
  let half = fract(gajo) - 0.5;
  let cut = smoothstep(0.25, 0.8, deep) * (1.0 - smoothstep(2.35, 2.6, deep));
  let side = select(-1.0, 1.0, half > 0.0);
  let across = spin(vec3f(-q.z, 0.0, q.x) / max(deep, 0.001), board.glass.w);
  p += across.xz * side * 0.26 * cut;
  let width = max(fine * 1.2, 0.022) / max(deep * 0.2618, 0.05);
  let ridge = (1.0 - smoothstep(0.0, width, abs(half))) - (1.0 - smoothstep(0.0, width, 0.5 - abs(half)));

  let gx = dpdx(in.world.xz) * 1.2;
  let gy = dpdy(in.world.xz) * 1.2;
  let uv = p / (BAKED * 2.0) + 0.5;
  let wood = textureSampleGrad(color_a, grain_smp, uv, gx / (BAKED * 2.0), gy / (BAKED * 2.0));
  let grain = textureSampleGrad(relief_a, grain_smp, uv, gx / (BAKED * 2.0), gy / (BAKED * 2.0));
  var under = surface(vec3f(p.x, 0.0, p.y), vec3f(0.0, 1.0, 0.0), p, in.clip.xy, wood, grain, gx, gy);

  let shadow = sun_shadow(scene, shadow_map, shadow_cmp, in.world, n, in.clip.xy);
  let sun = scene.light_color.rgb * scene.light.w * shadow;
  // Cada gajo mira para otro lado: unos agarran la ventana y otros quedan en sombra.
  let lean = dot(across.xz * side, normalize(scene.light.xz));
  under *= 1.0 + cut * (0.30 * lean + 0.55 * ridge);
  under += sun * cut * (0.010 * max(lean, 0.0) + 0.030 * max(ridge, 0.0));

  // Lo que entra muy de costado ya no sale por abajo: rebota y trae el salón.
  let trapped = smoothstep(0.80, 0.58, -ray.y);
  let bounced = room(scene, in.world, vec3f(ray.x, -ray.y, ray.z), 0.10) * scene.light.w * mix(0.4, 1.0, shadow) * 0.62 + under * 0.70;
  under = mix(under, bounced, trapped);
  under *= 1.0 + flutes * (0.34 * rib + 0.55 * smoothstep(0.72, 1.0, rib));
  // La muesca es una canaleta: el fondo deja pasar todo y los costados se van a oscuro.
  under *= 1.0 + notch * (0.55 * smoothstep(0.55, 0.95, n.y) - 0.42 * (1.0 - smoothstep(0.55, 0.9, n.y)));
  // Vidrio común, apenas verdoso donde es más grueso.
  let thick = reach + 1.2 * smoothstep(2.3, 2.9, radius);
  under *= exp(-thick * vec3f(0.066, 0.030, 0.048));

  let gloss = shade(scene, Surface(vec3f(0.0), 0.10, n, 0.05, 1.0), in.world, shadow);
  // El canto junta luz: es lo que dibuja el borde.
  let edge = pow(1.0 - facing, 3.0);
  var lit = under * (1.0 - 0.55 * edge) + gloss * 1.6 + sun * 0.012 * smoothstep(2.45, 2.85, radius) * max(n.y, 0.0);
  lit *= 1.0 + board.glass_look.y * 0.28;
  // Por las paredes se adivinan los fósforos que quedaron detrás.
  let solid = mix(1.0, 0.72, smoothstep(2.35, 2.75, radius));
  return vec4f(lit * solid, solid);
}
