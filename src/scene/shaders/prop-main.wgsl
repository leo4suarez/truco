// La radio, la libreta y el mazo: una sola malla, cada pieza con su matriz.
import { hash21, vnoise, fbm } from "./noise.wgsl";
import { placed } from "./curl.wgsl";
import { Scene, Surface, sun_shadow, shade, lamp } from "./scene.wgsl";

struct Look {
  glow: vec4f,  // resalte: radio, libreta, mazo
  power: f32,   // luz del dial
  lamp: f32,    // luz de frente, para la recepción
}
@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var<storage, read> parts: array<mat4x4f>;
@group(0) @binding(2) var<uniform> look: Look;
@group(0) @binding(3) var shadow_map: texture_depth_2d;
@group(0) @binding(4) var shadow_cmp: sampler_comparison;
@group(0) @binding(5) var art: texture_2d<f32>;
@group(0) @binding(6) var smp: sampler;
@group(0) @binding(7) var cover: texture_2d<f32>;

struct Out {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) n: vec3f,
  @location(2) uv: vec2f,
  @location(3) tint: vec3f,
  @location(4) local: vec3f,
  @location(5) @interpolate(flat) material: f32,
  @location(6) @interpolate(flat) part: f32,
}

@vertex fn vs_main(
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
  @location(3) tint: vec3f,
  @location(4) material: f32,
  @location(5) part: f32,
) -> Out {
  let at = placed(parts[u32(part + 0.5)], position, normal);
  var out: Out;
  out.clip = scene.view_proj * vec4f(at.world, 1.0);
  out.world = at.world;
  out.n = at.normal;
  out.uv = uv;
  out.tint = tint;
  out.local = position;
  out.material = material;
  out.part = part;
  return out;
}

/** Una raya de medio ancho `w`, siempre lisa aunque quede más fina que un píxel. */
fn stripe(d: f32, w: f32, step: f32) -> f32 {
  let px = max(step, 0.0001);
  return clamp((w - abs(d)) / px + 0.5, 0.0, 1.0) * min(1.0, 2.0 * w / px);
}

/** Agujeros por donde pasa la espiral. */
fn holes(uv: vec2f) -> f32 {
  let hx = (uv.x - 0.35) / ((9.4 - 0.7) / 24.0);
  let row = step(-0.5, hx) * step(hx, 24.5);
  return row * (1.0 - smoothstep(0.08, 0.10, length(vec2f((fract(hx + 0.5) - 0.5) * 0.3625, uv.y - 0.24))));
}

@fragment fn fs_main(in: Out) -> @location(0) vec4f {
  let kind = i32(in.material + 0.5);
  let print = textureSample(art, smp, in.uv);
  let printed = textureSample(cover, smp, in.uv / vec2f(9.64, 12.46));
  // Cuánto mide un píxel sobre la pieza, en centímetros.
  let px = fwidth(in.uv);
  let grain = fwidth(in.local);
  let relief = parts[u32(in.part + 0.5)];
  var n = normalize(in.n);
  var albedo = in.tint;
  var rough = 0.5;
  var f0 = 0.04;
  var occlusion = 1.0;
  var light = vec3f(0.0);
  let bumps = vnoise(in.local.xy * 21.0 + in.local.z * 13.0);

  if (kind == 0) {
    // Plástico pintado de plateado: granito fino y algo de roce en los cantos.
    let speck = hash21(floor(in.local.xy * 90.0 + in.local.z * 57.0));
    albedo *= 0.90 + 0.14 * speck * (1.0 - smoothstep(0.004, 0.02, max(grain.x, max(grain.y, grain.z)))) + 0.08 * (fbm(in.local.xy * 1.6, 3) - 0.5);
    rough = 0.36 + 0.12 * bumps;
    f0 = 0.22;
  } else if (kind == 1) {
    // Parlante: agujeros redondos en damero, con el borde de abajo que agarra la luz.
    let g = in.uv / 0.235;
    let row = floor(g.y);
    let cell = vec2f(fract(g.x + 0.5 * (row - 2.0 * floor(row * 0.5))), fract(g.y)) - 0.5;
    let edge = min(min(in.uv.x, 5.15 - in.uv.x), min(in.uv.y, 4.4 - in.uv.y));
    let soft = max(px.y / 0.235, 0.02);
    let inside = smoothstep(0.02, 0.10, edge);
    let hole = (1.0 - smoothstep(0.33 - soft, 0.33 + soft, length(cell))) * inside;
    let lip = (smoothstep(0.30, 0.36, length(cell)) - smoothstep(0.38, 0.46, length(cell))) * inside * (1.0 - smoothstep(0.1, 0.4, soft));
    albedo = mix(albedo * 0.92, vec3f(0.006), hole);
    n = normalize(n + (relief * vec4f(cell.x, -cell.y, 0.0, 0.0)).xyz * lip * 1.6);
    rough = mix(0.38, 0.95, hole);
    f0 = mix(0.22, 0.02, hole);
    occlusion = 1.0 - 0.8 * hole;
  } else if (kind == 2) {
    albedo = pow(print.rgb, vec3f(2.2));
    rough = 0.12;
    // Prendida, los números se encienden desde atrás.
    let ink = smoothstep(0.12, 0.7, max(print.r, print.g));
    light = albedo * ink * look.power * vec3f(2.4, 1.65, 0.75) + vec3f(0.050, 0.026, 0.008) * look.power;
  } else if (kind == 3) {
    let wave = in.local.y * 34.0;
    let fade = 1.0 - smoothstep(0.3, 1.4, grain.y * 34.0);
    n = normalize(n + (relief * vec4f(0.0, cos(wave), 0.0, 0.0)).xyz * 0.55 * fade);
    albedo *= 1.0 - 0.45 * fade * smoothstep(-0.2, -1.0, sin(wave));
    rough = 0.34;
    f0 = 0.2;
  } else if (kind == 4) {
    albedo = vec3f(0.50, 0.49, 0.47);
    rough = 0.16;
    f0 = 0.72;
  } else if (kind == 5) {
    rough = 0.3 + 0.1 * bumps;
  } else if (kind == 6) {
    // Hoja rayada: renglones celestes, margen rojo y fibra apenas.
    let paper = fbm(in.uv * vec2f(6.0, 5.0), 4) - 0.5;
    albedo *= 1.0 + 0.10 * paper + 0.05 * (vnoise(in.uv * 60.0) - 0.5);
    let y = in.uv.y;
    let rule = stripe((fract((y - 0.25) / 0.8 + 0.5) - 0.5) * 0.8, 0.012, px.y) * step(1.3, y);
    albedo = mix(albedo, vec3f(0.20, 0.36, 0.52), rule * 0.55);
    albedo = mix(albedo, vec3f(0.62, 0.10, 0.09), stripe(in.uv.x - 0.72, 0.014, px.x) * 0.62);
    albedo = mix(albedo, vec3f(0.02), holes(in.uv));
    occlusion = mix(1.0, 0.62, smoothstep(0.9, 0.1, y));
    rough = 0.82;
  } else if (kind == 7) {
    albedo *= 1.0 + 0.35 * (fbm(in.local.xy * vec2f(7.0, 9.0), 4) - 0.5);
    rough = 0.85;
  } else if (kind == 8) {
    rough = 0.24;
    f0 = 0.55;
    albedo *= 0.6;
  } else if (kind == 9) {
    // Canto de cartas o de hojas: una raya por cada una.
    let line = in.local.z * 32.0;
    let fade = 1.0 - smoothstep(0.35, 1.0, grain.z * 32.0);
    let side = 1.0 - abs((transpose(relief) * vec4f(n, 0.0)).z);
    albedo *= 1.0 - 0.42 * smoothstep(0.62, 0.95, fract(line)) * fade * step(0.02, side);
    rough = 0.8;
  } else if (kind == 10) {
    albedo = pow(print.rgb, vec3f(2.2)) * (0.96 + 0.08 * vnoise(in.local.xy * 9.0));
    // Barniz gastado por las manos.
    rough = 0.34 + 0.22 * fbm(in.local.xy * 1.3, 3);
  } else if (kind == 11) {
    rough = 0.35;
    light = in.tint * look.power * 0.35;
  } else if (kind == 12) {
    albedo = mix(in.tint, vec3f(0.02), print.a);
    rough = 0.4;
    f0 = 0.2;
  } else if (kind == 14) {
    // La tapa: cartulina impresa y barnizada, apenas granulada. El revelado hunde los oscuros,
    // y el verde tiene que verse como el del anotador: se los sube un poco antes.
    albedo = pow(printed.rgb, vec3f(1.78)) * (0.94 + 0.12 * vnoise(in.uv * 7.0));
    albedo = mix(albedo, vec3f(0.01), holes(in.uv - vec2f(0.12, 0.0)));
    rough = 0.44 + 0.12 * bumps;
  } else {
    // Rueda estriada: los dientes van a lo largo del canto.
    let teeth = in.uv.y / (0.78 * 4.0) * 226.0;
    let fade = 1.0 - smoothstep(0.35, 1.6, px.y / (0.78 * 4.0) * 226.0);
    albedo *= 1.0 + 0.9 * fade * sin(teeth);
    rough = 0.42;
  }

  let view = normalize(scene.eye.xyz - in.world);
  if (dot(n, view) < 0.0 && dot(normalize(in.n), view) < 0.0) { n = -n; }
  let shadow = sun_shadow(scene, shadow_map, shadow_cmp, in.world, n, in.clip.xy);
  let ground = mix(0.45, 1.0, smoothstep(0.0, 0.9, in.world.y));
  let f = Surface(albedo, rough, n, f0, occlusion * mix(ground, 1.0, max(n.y, 0.0)));
  var lit = shade(scene, f, in.world, shadow) + lamp(scene, f, in.world, look.lamp) + light;
  let which = select(select(2, 1, in.part < 5.5), 0, in.part < 3.5);
  lit *= 1.0 + look.glow[which] * 0.2;
  return vec4f(lit, length(scene.eye.xyz - in.world));
}
