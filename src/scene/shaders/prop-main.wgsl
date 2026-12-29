// La radio, la libreta y el mazo: una sola malla, cada pieza con su matriz. Los materiales están en `parts.ts`.
import { hash21, vnoise, fbm } from "./noise.wgsl";
import { holes, ruled } from "./paper.wgsl";
import { placed } from "./curl.wgsl";
import { Scene, Surface, sun_shadow, shade, lamp } from "./scene.wgsl";

struct Look {
  glow: vec4f,  // resalte: radio, libreta, mazo
  power: f32,   // la radio está prendida
  lamp: f32,    // luz de frente, para la recepción
  finish: vec4f, // la tapa de la libreta: aspereza, brillo de frente, trama de la tela y cuánto se le hunden los oscuros
}
@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var<storage, read> parts: array<mat4x4f>;
@group(0) @binding(2) var<uniform> look: Look;
@group(0) @binding(3) var shadow_map: texture_depth_2d;
@group(0) @binding(4) var shadow_cmp: sampler_comparison;
@group(0) @binding(5) var art: texture_2d<f32>;
@group(0) @binding(6) var smp: sampler;
@group(0) @binding(7) var cover: texture_2d<f32>;
@group(0) @binding(8) var back: texture_2d<f32>;
@group(0) @binding(9) var pack: texture_2d<f32>;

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

/** Por dónde encastran el frente y la tapa de atrás de la radio. */
const SEAM = -0.12;
/** Distancia entre los agujeros del parlante, su radio y su hondura. */
const PITCH = 0.19;
const HOLE = 0.048;
const DEEP = 0.15;

struct Paint { albedo: vec3f, rough: f32, f0: f32, jitter: vec3f, shut: f32 }

/** Plástico pintado de plateado: escamitas que titilan, canto apenas pelado y huellas en el brillo. Detrás de la junta, plástico gris graneado. */
fn silvered(local: vec3f, facing: vec3f, grain: vec3f, tint: vec3f, split: f32) -> Paint {
  let fine = 1.0 - smoothstep(0.006, 0.03, max(grain.x, max(grain.y, grain.z)));
  let at = floor(local * 95.0);
  let h = vec2f(hash21(at.xy + at.z * 7.0), hash21(at.zx + at.y * 13.0)) - 0.5;
  let cloud = fbm(local.xy * 1.7 + local.z * 2.3, 3) - 0.5;
  let scuff = fbm(vec2f(local.x * 0.9 + local.z, local.y * 26.0 + local.z * 31.0), 2);
  var albedo = tint * (1.0 + 0.16 * h.x * fine + 0.10 * cloud);
  var rough = 0.36 + 0.16 * cloud + 0.10 * smoothstep(0.6, 0.85, scuff);
  var f0 = 0.21;
  var jitter = vec3f(h.x, h.y, h.x * h.y) * 0.10 * fine;
  // En el canto de arriba, de tanto agarrarla, la pintura se fue y asoma el plástico.
  let bare = (1.0 - smoothstep(0.02, 0.12, abs(facing.y - 0.76))) * smoothstep(0.62, 0.72, fbm(local.xz * vec2f(7.0, 9.0) + 7.0, 4));
  albedo = mix(albedo, vec3f(0.085, 0.083, 0.080), bare * 0.55);
  let behind = split * (1.0 - smoothstep(-0.006, 0.006, local.z - SEAM));
  albedo = mix(albedo, vec3f(0.150, 0.148, 0.142) * (1.0 + 0.18 * cloud), behind);
  rough = mix(mix(rough, 0.6, bare), 0.58, behind);
  f0 = mix(f0, 0.045, max(behind, bare));
  jitter = mix(jitter, vec3f(h.y, h.x, h.x) * 0.16 * fine, behind);
  let shut = split * (1.0 - smoothstep(0.010, 0.026, abs(local.z - SEAM)));
  return Paint(albedo * (1.0 - 0.85 * shut), rough, f0, jitter, shut);
}

@fragment fn fs_main(in: Out) -> @location(0) vec4f {
  let kind = i32(in.material + 0.5);
  let print = textureSample(art, smp, in.uv);
  let printed = textureSample(cover, smp, in.uv / vec2f(9.64, 12.46));
  let dealt = textureSample(back, smp, in.uv);
  let boxed = textureSample(pack, smp, in.uv);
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

  let eye = normalize(scene.eye.xyz - in.world);
  /** Desde dónde se la mira, contado en los ejes de la pieza. */
  let from_here = normalize((transpose(relief) * vec4f(eye, 0.0)).xyz);

  let facing = normalize((transpose(relief) * vec4f(in.n, 0.0)).xyz);

  if (kind == 0 || kind == 1 || kind == 3 || kind == 12) {
    let paint = silvered(in.local, facing, grain, in.tint, step(0.5, abs(in.material - 3.0)));
    albedo = paint.albedo;
    rough = paint.rough;
    f0 = paint.f0;
    n = normalize(n + paint.jitter);
    occlusion = 1.0 - 0.7 * paint.shut * step(in.material, 0.5);
    if (kind == 12) {
      albedo = mix(albedo, vec3f(0.016), print.a * 0.92);
    }
    if (kind == 1) {
      // Parlante: agujeros de verdad, con pared y con la tela negra en el fondo.
      let g = in.uv / PITCH;
      let id = floor(g);
      let c = (fract(g) - 0.5) * vec2f(PITCH, -PITCH);
      let there = step(0.0, id.x) * step(id.x, 21.5) * step(0.0, id.y) * step(id.y, 24.5);
      let wide = max(px.x, px.y);
      let soft = max(wide * 0.7, 0.003);
      let far = length(c);
      let hole = (1.0 - smoothstep(HOLE - soft, HOLE + soft, far)) * there;
      // Bien de lejos cada agujero es menos que un píxel: queda el gris que hacen entre todos.
      let blend = smoothstep(0.45, 1.1, wide / PITCH);
      let ground = c - from_here.xy / max(from_here.z, 0.08) * DEEP;
      let floor_seen = 1.0 - smoothstep(HOLE - 0.006, HOLE + 0.006, length(ground));
      let inside = mix(albedo * 0.34 * (1.0 - 0.6 * smoothstep(0.0, HOLE * 1.6, length(ground) - HOLE)), vec3f(0.010, 0.010, 0.011) * (0.7 + 0.6 * vnoise(ground * 90.0)), floor_seen);
      let chamfer = (smoothstep(HOLE - 0.004, HOLE + 0.004, far) - smoothstep(HOLE + 0.010, HOLE + 0.022, far)) * there * (1.0 - smoothstep(0.008, 0.03, wide));
      let cover_up = mix(hole, 0.2 * there, blend);
      albedo = mix(albedo, inside, cover_up);
      n = normalize(n + (relief * vec4f(-c / HOLE, 0.0, 0.0)).xyz * chamfer * 0.7);
      rough = mix(rough, 0.95, cover_up);
      f0 = mix(f0, 0.01, cover_up);
      occlusion = 1.0 - 0.72 * cover_up;
    }
  } else if (kind == 2) {
    // La placa del dial, serigrafiada y mate. La lucecita de TUNE la tiñe alrededor.
    albedo = pow(print.rgb, vec3f(2.2)) * (0.95 + 0.1 * bumps);
    rough = 0.40 + 0.12 * fbm(in.local.xy * vec2f(1.2, 9.0), 3);
    f0 = 0.05;
    let d = length((in.uv - vec2f(0.115 * 0.4766, 0.1655)) * vec2f(4.78, 4.78));
    light = vec3f(0.85, 0.06, 0.03) * look.power * (0.16 * exp(-d * d * 90.0) + 0.03 * exp(-d * 5.0));
  } else if (kind == 4 || kind == 18) {
    // Cromo de la antena; acero en el codo y los tornillos.
    let brushed = vnoise(vec2f(in.uv.x * 60.0, in.uv.y * 240.0)) - 0.5;
    albedo = vec3f(select(0.17, 0.2, kind == 18));
    rough = select(0.13, 0.27, kind == 18) + 0.05 * brushed;
    f0 = select(0.8, 0.62, kind == 18);
  } else if (kind == 5) {
    rough = 0.42 + 0.1 * bumps;
  } else if (kind == 6) {
    albedo = ruled(albedo, in.uv, px);
    albedo = mix(albedo, vec3f(0.02), holes(in.uv));
    occlusion = mix(1.0, 0.62, smoothstep(0.9, 0.1, in.uv.y));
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
    albedo = pow(dealt.rgb, vec3f(2.2)) * (0.96 + 0.08 * vnoise(in.local.xy * 9.0));
    // Barniz gastado por las manos.
    rough = 0.34 + 0.22 * fbm(in.local.xy * 1.3, 3);
  } else if (kind == 11) {
    rough = 0.33;
    light = in.tint * look.power * 0.12;
  } else if (kind == 13) {
    // Rueda estriada: el lomo de cada diente, pulido por el dedo.
    let ridge = saturate(in.uv.x) * step(abs(facing.z), 0.9);
    albedo *= 1.0 + 0.7 * ridge;
    rough = mix(0.62, 0.36, ridge);
  } else if (kind == 15) {
    // Cartulina impresa y barnizada. El dorado es tinta metálica: brilla como metal y no como papel.
    let ink = boxed.rgb;
    let gold = smoothstep(0.10, 0.20, min(ink.r, ink.g) - ink.b);
    albedo = pow(ink, vec3f(2.2)) * (0.93 + 0.10 * vnoise(in.local.xy * 8.0));
    albedo = mix(albedo, albedo * vec3f(0.80, 0.74, 0.62), gold);
    let smear = fbm(in.local.xy * 1.4 + in.local.z, 3) - 0.5;
    rough = mix(0.30, 0.34, gold) + 0.16 * smear;
    f0 = mix(0.05, 0.40, gold);
    // Los cantos doblados pierden la tinta primero.
    let q = abs(facing);
    let bend = smoothstep(0.08, 0.27, 1.0 - max(q.x, max(q.y, q.z)));
    let tip = (1.0 - smoothstep(0.0, 0.06, 4.93 - abs(in.local.y))) * step(0.5, q.x + q.z) * step(abs(in.local.y), 4.95);
    let flake = fbm(vec2f(in.local.y * 11.0 + in.local.x * 6.0, in.local.z * 17.0 + in.local.x * 9.0) + 3.0, 4);
    let worn = max(bend, tip) * smoothstep(0.54, 0.70, flake);
    albedo = mix(albedo, vec3f(0.47, 0.42, 0.35), worn * 0.8);
    rough = mix(rough, 0.85, worn);
    f0 = mix(f0, 0.04, worn);
  } else if (kind == 16) {
    // Cartón sin imprimir, con fibra. Adentro de la caja la luz se pierde.
    albedo *= 0.92 + 0.30 * (fbm(in.local.xy * vec2f(9.0, 13.0) + in.local.z * 11.0, 4) - 0.5) + 0.10 * bumps;
    rough = 0.9;
    occlusion = mix(1.0, 0.08, smoothstep(0.0, 1.4, in.uv.y) * step(in.uv.y, 3.05));
  } else if (kind == 17) {
    rough = 0.2;
    light = vec3f(1.0, 0.09, 0.04) * look.power * 3.2;
  } else if (kind == 14) {
    // La tapa: cartulina impresa y barnizada, o forrada en tela. El revelado hunde los oscuros,
    // y el verde del fileteado tiene que verse como el del anotador: se lo sube un poco antes.
    albedo = pow(printed.rgb, vec3f(look.finish.w)) * (0.94 + 0.12 * vnoise(in.uv * 7.0));
    albedo = mix(albedo, vec3f(0.01), holes(in.uv - vec2f(0.12, 0.0)));
    rough = look.finish.x + 0.12 * bumps;
    f0 = look.finish.y;
    // Los hilos de la tela, que de lejos se funden.
    let thread = in.uv * 42.0;
    let near = look.finish.z * (1.0 - smoothstep(0.25, 0.7, max(px.x, px.y) * 42.0));
    let weave = sin(thread.x * 6.283) * sin(thread.y * 6.283);
    albedo *= 1.0 + 0.10 * near * weave;
    n = normalize(n + (relief * vec4f(cos(thread.x * 6.283), cos(thread.y * 6.283), 0.0, 0.0)).xyz * 0.10 * near);
  }

  let view = eye;
  if (dot(n, view) < 0.0 && dot(normalize(in.n), view) < 0.0) { n = -n; }
  let shadow = sun_shadow(scene, shadow_map, shadow_cmp, in.world, n, in.clip.xy);
  let ground = mix(0.45, 1.0, smoothstep(0.0, 0.9, in.world.y));
  let f = Surface(albedo, rough, n, f0, occlusion * mix(ground, 1.0, max(n.y, 0.0)));
  var lit = shade(scene, f, in.world, shadow) + lamp(scene, f, in.world, look.lamp) + light;
  let which = select(select(2, 1, in.part < 5.5), 0, in.part < 3.5);
  lit *= 1.0 + look.glow[which] * 0.2;
  return vec4f(lit, length(scene.eye.xyz - in.world));
}
