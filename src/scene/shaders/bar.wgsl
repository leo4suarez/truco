// El bar: madera, revoque, paño, vidrio y bronce, con la luz de las lámparas y la calle.
import { hash21, vnoise, fbm, fibers } from "./noise.wgsl";
import { Scene, ign, next_turn } from "./scene.wgsl";
import { Bar, place } from "./bar-room.wgsl";
import { holes, ruled } from "./paper.wgsl";

@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var<uniform> bar: Bar;
@group(0) @binding(2) var shadow_map: texture_depth_2d;
@group(0) @binding(3) var shadow_cmp: sampler_comparison;
@group(0) @binding(4) var sheet: texture_2d<f32>;
@group(0) @binding(5) var smp: sampler;
@group(0) @binding(6) var note: texture_2d<f32>;

struct Out {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) n: vec3f,
  @location(2) uv: vec2f,
  @location(3) tint: vec3f,
  @location(4) @interpolate(flat) material: f32,
}

@vertex fn vs_main(
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
  @location(3) tint: vec3f,
  @location(4) material: f32,
  @location(5) anchor: f32,
) -> Out {
  let world = place(position, anchor, bar.shift.x, bar.hung[clamp(i32(anchor) - 10, 0, 21)]);
  return Out(scene.view_proj * vec4f(world, 1.0), world, normal, uv, tint, material);
}

fn shadow(world: vec3f, n: vec3f, pixel: vec2f) -> f32 {
  let q = bar.light_proj * vec4f(world + n * 0.09, 1.0);
  let uv = q.xy * vec2f(0.5, -0.5) + 0.5;
  if (any(uv < vec2f(0.002)) || any(uv > vec2f(0.998)) || q.z > 1.0) { return 1.0; }
  let turn = ign(pixel) * 6.283;
  var lit = 0.0;
  var dir = vec2f(cos(turn), sin(turn));
  for (var i = 0; i < 9; i++) {
    let r = sqrt((f32(i) + 0.5) / 9.0) * bar.key.w * 7.0;
    lit += textureSampleCompareLevel(shadow_map, shadow_cmp, uv + dir * r, q.z - 0.0012);
    dir = next_turn(dir);
  }
  return lit / 9.0;
}

fn spec(n: vec3f, v: vec3f, l: vec3f, rough: f32) -> f32 {
  let h = normalize(v + l);
  let p = 2.0 / (rough * rough * rough * rough) - 2.0;
  return pow(max(dot(n, h), 0.0), p) * (p + 2.0) * 0.04 * max(dot(n, l), 0.0);
}

/** Lo que reflejan los vidrios: la puerta a la izquierda y las lámparas arriba. */
fn bar_room(r: vec3f, ambient: f32, bulbs: f32) -> vec3f {
  let door = smoothstep(0.62, 0.74, -r.x) * (1.0 - smoothstep(0.30, 0.42, abs(r.y))) * smoothstep(-0.2, 0.25, r.z + 0.4);
  let lamps = smoothstep(0.90, 0.97, dot(r, normalize(vec3f(0.35, 0.62, 0.7))));
  return (vec3f(0.05, 0.036, 0.022) + vec3f(0.95, 0.94, 0.86) * door) * ambient + vec3f(1.5, 0.95, 0.42) * lamps * bulbs;
}

const SHEET = vec2f(9.4, 12.4);

/** Distancia a un rectángulo de puntas apenas redondeadas, en centímetros. Adentro es negativa. */
fn sheet_edge(p: vec2f) -> f32 {
  let q = abs(p - SHEET * 0.5) - SHEET * 0.5 + 0.12;
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - 0.12;
}

/** La hoja enmarcada sobre paño verde, con lo que se lleva escrito. `p` en centímetros desde la esquina de la hoja. */
fn framed_note(p: vec2f, dx: vec2f, dy: vec2f, written: f32) -> vec3f {
  let px = abs(dx) + abs(dy);
  let felt = vec3f(0.012, 0.042, 0.020) * (0.75 + 0.5 * fibers(p * vec2f(9.0, 3.0), 3));
  // La hoja está despegada del paño: le hace sombra para abajo.
  let mat = felt * mix(0.35, 1.0, smoothstep(-0.1, 0.55, sheet_edge(p - vec2f(0.03, 0.14))));
  var paper = ruled(vec3f(0.866, 0.788, 0.615), p, px);
  let ink = textureSampleGrad(note, smp, p / SHEET, dx / SHEET, dy / SHEET);
  let shown = smoothstep(ink.ba - 0.012, ink.ba + 0.002, vec2f(written));
  // La lapicera no carga siempre igual.
  let load = 0.90 + 0.10 * vnoise(p * 26.0);
  paper = mix(paper, vec3f(0.003, 0.016, 0.300), clamp(ink.r * shown.x * load, 0.0, 1.0));
  paper = mix(paper, vec3f(0.50, 0.024, 0.014), clamp(ink.g * shown.y * load, 0.0, 1.0));
  let edge = max(px.x, px.y);
  let on = (1.0 - smoothstep(-edge, edge, sheet_edge(p))) * (1.0 - holes(p));
  return mix(mat, paper, on);
}

@fragment fn fs_main(in: Out) -> @location(0) vec4f {
  let depth = length(scene.eye.xyz - in.world);
  let art = textureSample(sheet, smp, in.uv);
  let dx = dpdx(in.uv);
  let dy = dpdy(in.uv);
  let m = i32(in.material + 0.5);
  let ink = pow(max(art.rgb, vec3f(0.0)), vec3f(2.2));

  // Con la luz ambiente baja también se hace de noche en la calle.
  let ambient = bar.shift.y;
  let bulbs = bar.shift.z;
  if (m == 6) { return vec4f(in.tint * (0.1 * ambient + 2.8 * bulbs), depth); }
  if (m == 11) { return vec4f(in.tint * (0.06 + 3.4 * bar.win.x), depth); }
  if (m == 7) { return vec4f(ink * vec3f(1.62, 1.58, 1.46) * ambient, depth); }

  var albedo = in.tint;
  var rough = 0.8;
  var f0 = 0.035;
  var n = normalize(in.n);
  let v = normalize(scene.eye.xyz - in.world);
  if (dot(n, v) < 0.0) { n = -n; }

  if (m == 0) {
    // Revoque pintado mil veces: manchas de humedad, humo y algún saltado contra el zócalo.
    let p = in.world.xy + in.world.zz * 0.7;
    let stain = fbm(p * 0.09, 3);
    let fine = fbm(p * 1.3, 2);
    albedo = mix(vec3f(0.55, 0.43, 0.24), vec3f(0.70, 0.60, 0.38), stain * 0.8 + fine * 0.3);
    let chip = smoothstep(0.62, 0.66, fbm(p * 0.42 + 31.0, 3) - 0.018 * (in.world.y + 2.0));
    albedo = mix(albedo, mix(vec3f(0.36, 0.30, 0.25), vec3f(0.52, 0.42, 0.44), fine), chip);
    let e = 0.3;
    let relief = vnoise(p * 0.8);
    let bump = vec2f(vnoise(p * 0.8 + vec2f(e, 0.0)) - relief, vnoise(p * 0.8 + vec2f(0.0, e)) - relief);
    n = normalize(n - vec3f(bump * 0.3, 0.0));
    rough = 0.85;
  } else if (m == 1) {
    let g = fibers(in.uv * vec2f(0.22, 2.6), 4);
    let line = fibers(in.uv * vec2f(0.5, 11.0) + 7.0, 3);
    albedo = in.tint * mix(0.55, 1.4, g) * mix(0.78, 1.12, line);
    rough = 0.42 + 0.2 * line;
  } else if (m == 2) {
    if (art.a < 0.5) { discard; }
    albedo = ink;
    // Trama del paño
    let weave = sin(in.uv.x * 4096.0 * 1.4) * sin(in.uv.y * 1792.0 * 1.4);
    albedo *= 1.0 + 0.05 * weave;
    rough = 0.72;
  } else if (m == 3) {
    albedo = ink * 0.94;
    rough = 0.16;
    f0 = 0.045;
  } else if (m == 12) {
    if (art.a < 0.5) { discard; }
    albedo = ink * 0.92;
    rough = 0.6;
  } else if (m == 4) {
    rough = 0.09;
    f0 = 0.06;
  } else if (m == 5) {
    rough = 0.26;
    f0 = 0.0;
  } else if (m == 10) {
    albedo = framed_note(in.uv, dx, dy, bar.win.y);
    rough = 0.82;
  } else if (m == 9) {
    if (art.a < 0.5) { discard; }
    return vec4f(ink * 1.15 * ambient, depth);
  }

  let key = bar.key.xyz;
  let lit = shadow(in.world, n, in.clip.xy);
  let warm = vec3f(3.5, 2.45, 1.36) * ambient;
  // La luz principal se concentra en la pared y cae hacia los rincones.
  let spread = (in.world.xy - vec2f(2.0, 7.0)) / vec2f(44.0, 21.0);
  let pool = mix(0.35, 1.0, exp(-dot(spread, spread)));
  let nk = max(dot(n, key), 0.0);
  var out = albedo * warm * nk * lit * pool * 0.32;
  let sky = mix(0.55, 1.0, n.y * 0.5 + 0.5);
  out += albedo * vec3f(0.17, 0.14, 0.11) * sky * ambient;

  // La calle: un rectángulo de luz fría que entra por la ochava.
  let from_door = vec3f(-32.0 - bar.shift.x, -1.0, -50.0) - in.world;
  let dd = dot(from_door, from_door);
  let door = from_door / sqrt(dd);
  let day = vec3f(1.35, 1.42, 1.44) * 260.0 / (260.0 + dd * 1.6) * ambient;
  out += albedo * day * max((dot(n, door) + 0.3) / 1.3, 0.0) * 0.6;

  // Opalinas y la lámpara del cuadro.
  var points = array<vec4f, 3>(
    vec4f(-21.0 - bar.shift.x, 12.4, -50.0, 34.0),
    vec4f(21.0 + bar.shift.x, 12.4, -50.0, 34.0),
    vec4f(bar.hung[5].x, bar.hung[5].y + 7.3, -59.0, 9.0),
  );
  for (var i = 0; i < 3; i++) {
    let to = points[i].xyz - in.world;
    let d2 = dot(to, to);
    let l = to / sqrt(d2);
    let glow = vec3f(1.0, 0.68, 0.34) * points[i].w / (6.0 + d2) * bulbs;
    out += albedo * glow * max((dot(n, l) + 0.15) / 1.15, 0.0);
    out += glow * spec(n, v, l, max(rough, 0.12)) * select(vec3f(1.0), albedo * 9.0, m == 5);
  }
  // La lámpara del cuadro de la partida ganada: va por su cuenta, para que se lea aunque el bar esté a oscuras.
  if (bar.win.x > 0.004) {
    let to = vec3f(bar.hung[21].x, bar.hung[21].y + 9.5, -51.5) - in.world;
    let d2 = dot(to, to);
    let l = to / sqrt(d2);
    let glow = vec3f(1.0, 0.87, 0.67) * 175.0 / (40.0 + d2) * bar.win.x * mix(0.35, 1.0, lit);
    out += albedo * glow * max((dot(n, l) + 0.1) / 1.1, 0.0);
    out += glow * spec(n, v, l, max(rough, 0.2)) * select(vec3f(0.5), albedo * 6.0, m == 5);
  }
  out += warm * lit * pool * spec(n, v, key, max(rough, 0.12)) * select(0.22, 0.04, m == 2) * select(vec3f(1.0), albedo * 9.0, m == 5);

  let r = reflect(-v, n);
  let fresnel = f0 + (1.0 - f0) * pow(1.0 - max(dot(n, v), 0.0), 5.0) * (1.0 - rough);
  if (m == 5) { out = out * 0.4 + bar_room(r, ambient, bulbs) * albedo * 1.6; }
  else { out += bar_room(r, ambient, bulbs) * fresnel * select(0.6, 1.6, m == 4); }
  // Vidrio de botella: el líquido deja pasar algo de luz por el borde.
  if (m == 4) { out += albedo * pow(1.0 - max(dot(n, v), 0.0), 2.0) * vec3f(0.9, 0.7, 0.45) * (0.8 * ambient + 0.2 * bulbs); }
  return vec4f(out, depth);
}
