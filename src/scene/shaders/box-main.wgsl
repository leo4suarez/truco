import { hash21, vnoise, fbm } from "./noise.wgsl";
import { Scene, Surface, sun_shadow, shade, aloft, falloff } from "./scene.wgsl";

struct Look {
  side: array<vec4f, 2>,     // color del canto y del reverso, por equipo, y cuánto se gastó
  striker: array<vec4f, 2>,  // color del raspador, y cuánto cubre entre punto y punto
  glow: vec4f,               // resalte por caja
  team: vec4f,               // de quién es cada caja
  lacquer: vec4f,            // por equipo: 1 si lleva laca por partes, que está en el alfa de la etiqueta
}
@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var<storage, read> parts: array<mat4x4f>;
@group(0) @binding(2) var<uniform> look: Look;
@group(0) @binding(3) var shadow_map: texture_depth_2d;
@group(0) @binding(4) var shadow_cmp: sampler_comparison;
@group(0) @binding(5) var label_a: texture_2d<f32>;
@group(0) @binding(6) var label_b: texture_2d<f32>;
@group(0) @binding(7) var smp: sampler;

struct Out {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) n: vec3f,
  @location(2) uv: vec2f,
  @location(3) @interpolate(flat) material: f32,
  @location(4) local: vec3f,
  @location(5) @interpolate(flat) id: u32,
  @location(6) bow: vec3f,
}

@vertex fn vs_main(
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
  @location(3) material: f32,
  @location(4) part: f32,
  @builtin(instance_index) id: u32,
) -> Out {
  let m = parts[id * 2u + u32(part + 0.5)];
  let world = m * vec4f(position, 1.0);
  var out: Out;
  out.clip = scene.view_proj * world;
  out.world = world.xyz;
  out.n = normalize((m * vec4f(normal, 0.0)).xyz);
  out.uv = uv;
  out.material = material;
  out.local = position;
  out.id = id;
  // El cartón nunca es un espejo plano: apenas bombeado, el reflejo corre de una punta a la otra.
  out.bow = (m * vec4f(normal + vec3f(position.x * 0.05, 0.0, position.z * 0.045) * abs(normal.y), 0.0)).xyz;
  return out;
}

fn pane(d: f32, half: f32) -> f32 { return 1.0 - smoothstep(half - 0.045, half + 0.045, abs(d)); }

/** Lo que se ve en la laca: de frente, una fila de ventanas de dos hojas, así siempre hay alguna; con la caja apoyada, una claraboya larga en diagonal. */
fn glaze(r: vec3f) -> vec2f {
  let front = vec3f(-0.301, 0.622, 0.723);
  let right = vec3f(0.923, 0.0, 0.384);
  let up = cross(front, right);
  let q = vec2f(dot(r, right), dot(r, up)) / max(dot(r, front), 0.05);
  let nearest = abs(fract((q.x + q.y * 0.4) / 0.6 + 0.5) - 0.5) * 0.6;
  let window = pane(nearest - 0.085, 0.05) * exp(-dot(q * q, vec2f(0.7, 1.6))) + 0.26 * exp((dot(r, front) - 1.0) * 4.0);
  let slope = r.z / max(r.y, 0.05) + r.x * 0.55;
  let skylight = pane(slope + 0.42, 0.10) + 0.45 * pane(slope + 0.66, 0.05) + 0.10;
  return vec2f(window, skylight);
}

@fragment fn fs_main(in: Out) -> @location(0) vec4f {
  let team = u32(look.team[min(in.id, 3u)] + 0.5);
  let at = clamp(in.uv, vec2f(0.002), vec2f(0.998));
  let print = select(textureSample(label_a, smp, at), textureSample(label_b, smp, at), team == 1u);
  let side = look.side[team].rgb;
  let wear = look.side[team].a;
  let material = i32(in.material + 0.5);
  let fiber = fbm(in.local.xz * vec2f(5.0, 22.0) + in.local.y * 9.0, 3) - 0.5;
  let card = vec3f(0.42, 0.315, 0.205) * (1.0 + 0.34 * fiber);
  var albedo = card;
  var rough = 0.88;
  var n = normalize(in.n);
  var occlusion = 1.0;
  var gloss = (1.0 - print.a) * look.lacquer[team] * step(in.material, 0.5);
  // La laca tiene cuerpo: el borde levanta la luz.
  let across = dpdx(in.world);
  let down = dpdy(in.world);
  let step_x = cross(down, n);
  let step_y = cross(n, across);
  let area = dot(across, step_x);
  let edge = (dpdx(gloss) * step_x + dpdy(gloss) * step_y) * sign(area) / max(abs(area), 1e-7);

  if (material == 0) {
    albedo = pow(print.rgb, vec3f(2.2));
    // Recién comprada, el brillo es parejo: las manchas parecen mugre.
    rough = mix(0.46, 0.74, look.lacquer[team]) + 0.05 + 0.1 * (vnoise(in.uv * 40.0) - 0.5) * mix(0.15, 1.0, wear);
    // Roce en los bordes: la tinta salta y asoma el cartón.
    let e = min(min(in.uv.x, 1.0 - in.uv.x) * 1.5, min(in.uv.y, 1.0 - in.uv.y));
    let worn = smoothstep(0.48, 0.66, fbm(in.uv * vec2f(46.0, 34.0), 4) + 0.18 - e * 14.0) * 0.85 * wear;
    let rub = smoothstep(0.70, 0.80, fbm(in.uv * vec2f(9.0, 60.0) + 5.0, 4)) * 0.18 * wear;
    albedo = mix(albedo, vec3f(0.62, 0.53, 0.40), max(worn, rub * 0.5));
    rough = mix(rough, 0.85, worn);
    gloss *= 1.0 - max(worn, rub);
    albedo = mix(albedo, pow(albedo, vec3f(1.12)), gloss);
    n = normalize(n - edge * 0.016);
  } else if (material == 1) {
    // Raspador: trama de puntos con marcas de uso.
    let g = in.local.xy * 8.5;
    let row = floor(g.y);
    let cell = vec2f(fract(g.x + 0.5 * (row % 2.0)), fract(g.y)) - 0.5;
    let spots = 1.0 - smoothstep(0.28, 0.4, length(cell));
    let used = smoothstep(0.45, 0.75, fbm(vec2f(in.local.x * 0.9, in.local.y * 14.0), 4)) * wear;
    let coat = look.striker[team].a;
    // El liso es una franja: arriba y abajo sigue la tinta de la caja.
    let strip = select(1.0, 1.0 - smoothstep(0.355, 0.37, abs(in.uv.y - 0.5)), coat > 0.99);
    let grit = 0.8 + 0.4 * vnoise(in.local.xy * 40.0);
    albedo = mix(side, look.striker[team].rgb * grit, mix(coat, 1.0, spots) * strip);
    albedo = mix(albedo, vec3f(0.36, 0.25, 0.17), used * 0.38);
    rough = mix(0.7, 0.93, strip);
    n = normalize(n + vec3f(cell.x, cell.y, 0.0) * spots * 0.35 * step(coat, 0.99));
  } else if (material == 2) {
    albedo = side * (1.0 + 0.2 * fiber);
    rough = 0.7;
  } else if (material == 3) {
    // Recién comprada, el color da la vuelta por el canto.
    if (wear < 0.01 && abs(in.n.x) > 0.0 && in.local.y > 0.0) { albedo = mix(albedo, side, smoothstep(0.5, 0.9, abs(n.x))); }
    occlusion = 0.55;
  } else {
    albedo = vec3f(0.56, 0.50, 0.41) * (1.0 + 0.22 * fiber);
    occlusion = mix(0.32, 1.0, smoothstep(0.1, 1.3, in.local.y));
  }

  let view = normalize(scene.eye.xyz - in.world);
  if (dot(n, view) < 0.0) { n = -n; }
  let shadow = sun_shadow(scene, shadow_map, shadow_cmp, in.world, n, in.clip.xy);
  let ground = mix(0.45, 1.0, smoothstep(0.0, 0.7, in.world.y));
  let f = Surface(albedo, rough, n, 0.04, occlusion * mix(ground, 1.0, max(n.y, 0.0)));
  var lit = shade(scene, f, in.world, shadow) + aloft(scene, f, in.world);
  if (gloss > 0.004) {
    let wave = vec2f(vnoise(in.uv * vec2f(13.0, 9.0)), vnoise(in.uv * vec2f(12.0, 10.0) + 31.0)) - 0.5;
    let skin = normalize(in.bow + vec3f(wave.x, 0.0, wave.y) * 0.035 - edge * 0.016);
    let seen = glaze(reflect(-view, skin));
    let fresnel = 0.05 + 0.95 * pow(1.0 - max(dot(skin, view), 0.0), 5.0);
    let up = scene.eye.w * smoothstep(0.2, 1.4, in.world.y);
    let light = vec3f(1.0, 0.92, 0.80) * (seen.x * up * 4.2 + seen.y * (1.0 - min(up, 1.0)) * scene.light.w * falloff(in.world) * mix(0.3, 1.0, shadow) * 8.0);
    lit += light * fresnel * gloss;
  }
  lit *= 1.0 + look.glow[min(in.id, 3u)] * 0.22;
  return vec4f(lit, length(scene.eye.xyz - in.world));
}
