import { hash21, vnoise, fibers } from "./noise.wgsl";
import { Scene, Surface, sun_shadow, shade, aloft } from "./scene.wgsl";
import { Match, turn, match_world, crumble } from "./match.wgsl";

struct Style {
  stick: vec4f,   // color, w: rugosidad
  stripe: vec4f,  // segundo color, w: cuánta franja
  head: vec4f,    // color, w: rugosidad
  shape: vec4f,   // dónde empieza la cabeza, veta, cera
}
@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var<storage, read> matches: array<Match>;
@group(0) @binding(2) var<uniform> style: Style;
@group(0) @binding(3) var shadow_map: texture_depth_2d;
@group(0) @binding(4) var shadow_cmp: sampler_comparison;

struct Out {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) n: vec3f,
  @location(2) local: vec3f,
  @location(3) t: f32,
  @location(4) @interpolate(flat) id: u32,
}

@vertex fn vs_main(
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) t: f32,
  @builtin(instance_index) id: u32,
) -> Out {
  let m = matches[id];
  var out: Out;
  out.world = match_world(m, position, t);
  out.clip = scene.view_proj * vec4f(out.world, 1.0);
  out.n = turn(m.quat, normal);
  out.local = position;
  out.t = t;
  out.id = id;
  return out;
}

@fragment fn fs_main(in: Out) -> @location(0) vec4f {
  let m = matches[in.id];
  if (crumble(m, in.local)) { discard; }
  let seed = m.extra.y;
  let wobble = (vnoise(vec2f(in.local.y * 14.0 + seed * 9.0, in.local.z * 14.0)) - 0.5) * 0.02;
  let head = smoothstep(style.shape.x - 0.004, style.shape.x + 0.004, in.t + wobble);

  let around = in.local.y * 1.3 + in.local.z;
  let fiber = fibers(vec2f(in.local.x * 1.1 + seed * 50.0, around * 26.0 + seed * 13.0), 3) - 0.5;
  let fleck = smoothstep(0.76, 0.95, vnoise(vec2f(in.local.x * 2.6 + seed * 70.0, around * 34.0)));
  var stick = style.stick.rgb * (1.0 + (0.62 * fiber - 0.4 * fleck) * style.shape.y + 0.24 * (hash21(vec2f(seed * 977.0, 2.0)) - 0.5) * style.shape.y);
  let band = step(abs(fract(in.t * 1.12) - 0.5), 0.17 * style.stripe.w);
  stick = mix(stick, style.stripe.rgb * (1.0 + 0.3 * fiber), band * step(0.001, style.stripe.w));
  // La mezcla de la cabeza moja el palito.
  stick = mix(stick, stick * style.head.rgb * 1.6, 0.6 * smoothstep(style.shape.x - 0.035, style.shape.x, in.t));

  let bumps = vnoise(vec2f(in.t * 95.0 + seed * 20.0, atan2(in.local.z, in.local.y) * 5.0));
  let paste = style.head.rgb * (0.82 + 0.36 * bumps);
  var albedo = mix(stick, paste, head);
  var rough = mix(style.stick.w, style.head.w, head);

  // Quemado: carbón con vetas grises, y la brasa en el frente.
  let front = 1.0 - m.burn * 1.06;
  let ragged = in.t + (vnoise(vec2f(in.local.x * 7.0 + seed * 11.0, around * 12.0)) - 0.5) * 0.05;
  let char_mask = smoothstep(front - 0.012, front + 0.02, ragged) * step(0.0005, m.burn);
  let scorch = smoothstep(front - 0.12, front, ragged) * step(0.0005, m.burn);
  let flakes = vnoise(vec2f(in.local.x * 11.0 + seed * 5.0, around * 20.0));
  let coal = mix(vec3f(0.010, 0.0085, 0.0075), vec3f(0.085, 0.078, 0.072), smoothstep(0.66, 0.95, flakes) * 0.7);
  albedo = mix(albedo, albedo * vec3f(0.36, 0.20, 0.10), scorch);
  albedo = mix(albedo, coal, char_mask);
  rough = mix(rough, 0.92, char_mask);

  var n = normalize(in.n);
  let flat_n = normalize(cross(dpdx(in.world), dpdy(in.world)));
  n = normalize(n + (vec3f(bumps, flakes, bumps) - 0.5) * (0.16 * head + 0.35 * char_mask));
  if (dot(n, normalize(scene.eye.xyz - in.world)) < 0.0 && dot(flat_n, n) > 0.0) { n = flat_n; }

  let shadow = sun_shadow(scene, shadow_map, shadow_cmp, in.world, n, in.clip.xy);
  let ground = smoothstep(-0.02, 0.34, in.world.y);
  let f = Surface(albedo, rough, n, 0.04, mix(0.34, 1.0, mix(ground, 1.0, n.y * 0.5 + 0.5)));
  var lit = shade(scene, f, in.world, shadow) + aloft(scene, f, in.world);
  // La cera deja pasar algo de luz.
  lit += albedo * style.shape.z * (1.0 - head) * (1.0 - char_mask) * vec3f(0.24, 0.20, 0.15);

  let light = scene.flame[select(3u, 7u, in.id >= 128u)].rgb;
  let ember = exp(-abs(ragged - front) * 34.0) * m.extra.z * step(0.0005, m.burn);
  let veins = smoothstep(0.55, 0.9, flakes) * char_mask * m.extra.z * exp(-max(ragged - front, 0.0) * 5.0);
  lit += pow(light, vec3f(1.7)) * (ember * 7.0 + veins * 3.2);
  lit += pow(light, vec3f(1.2)) * step(0.001, m.extra.x) * m.extra.z * 0.4;
  lit *= 1.0 + m.extra.w * 0.35;
  return vec4f(lit, length(scene.eye.xyz - in.world));
}
