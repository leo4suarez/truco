import { hash21, vnoise, fbm } from "./noise.wgsl";
import { Scene, Surface, sun_shadow, shade, aloft, falloff } from "./scene.wgsl";
import { Match, turn } from "./match.wgsl";
import { bean_world } from "./bean.wgsl";

@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var<storage, read> beans: array<Match>;
@group(0) @binding(2) var shadow_map: texture_depth_2d;
@group(0) @binding(3) var shadow_cmp: sampler_comparison;

struct Out {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) n: vec3f,
  @location(2) local: vec3f,
  @location(3) @interpolate(flat) id: u32,
}

@vertex fn vs_main(@location(0) position: vec3f, @location(1) normal: vec3f, @builtin(instance_index) id: u32) -> Out {
  let m = beans[id];
  var out: Out;
  out.world = bean_world(m, position);
  out.clip = scene.view_proj * vec4f(out.world, 1.0);
  out.n = turn(m.quat, normal);
  out.local = position;
  out.id = id;
  return out;
}

@fragment fn fs_main(in: Out) -> @location(0) vec4f {
  let m = beans[in.id];
  let seed = m.extra.y;
  let p = in.local;
  let around = atan2(p.y, p.z);
  // Cáscara de alubia: marfil, con unos más tostados que otros y nubes muy suaves.
  let tone = hash21(vec2f(seed * 977.0, 5.0));
  var skin = mix(vec3f(0.665, 0.590, 0.462), vec3f(0.620, 0.500, 0.338), tone * tone);
  let cloud = fbm(vec2f(p.x * 1.7 + seed * 40.0, around * 0.8 + seed * 9.0), 3);
  skin *= 0.90 + 0.20 * cloud;
  // Alguna pintita, y las venas finísimas que corren de punta a punta.
  let veins = vnoise(vec2f(p.x * 1.6 + seed * 21.0, around * 15.0));
  skin *= 1.0 - 0.055 * smoothstep(0.55, 0.9, veins);
  let turned = vec2f(p.x * 0.8 + around * 0.36, around * 0.48 - p.x * 0.6);
  let speck = smoothstep(0.84, 1.0, vnoise(turned * 11.0 + seed * 83.0)) * smoothstep(0.35, 0.75, vnoise(turned * 3.0 + seed * 19.0));
  skin = mix(skin, vec3f(0.34, 0.215, 0.115), speck * 0.5 * step(0.45, hash21(vec2f(seed * 311.0, 2.0))));

  // El ombligo: una marca ovalada, hundida y más opaca, con el borde tostado.
  let q = vec2f(p.x, p.y) / vec2f(0.235, 0.105);
  let eye = length(q) + 0.10 * (vnoise(p.xy * 26.0 + seed * 7.0) - 0.5);
  let near = step(0.0, p.z);
  let scar = near * (1.0 - smoothstep(0.62, 0.86, eye));
  let ring = near * smoothstep(0.55, 0.92, eye) * (1.0 - smoothstep(0.98, 1.5, eye));
  skin = mix(skin, vec3f(0.80, 0.74, 0.62), scar * 0.75);
  skin = mix(skin, vec3f(0.40, 0.255, 0.130), ring * 0.62);
  skin *= 1.0 - 0.5 * near * (1.0 - smoothstep(0.02, 0.16, abs(q.y))) * (1.0 - smoothstep(0.6, 0.8, abs(q.x)));

  // Piel tensa pero nunca del todo lisa: el brillo se quiebra apenas.
  let grain = vec2f(vnoise(vec2f(p.x * 9.0 + seed * 5.0, around * 5.0)), vnoise(vec2f(p.x * 9.0 + 60.0, around * 5.0 + seed * 3.0))) - 0.5;
  let fine = vnoise(vec2f(p.x * 30.0, around * 19.0 + seed * 50.0)) - 0.5;
  let bump = turn(m.quat, vec3f(grain.x, grain.y, fine * 0.5));
  let n = normalize(normalize(in.n) + bump * 0.075 - turn(m.quat, vec3f(q.x, q.y, 0.0)) * scar * 0.22);
  let rough = mix(0.33 + 0.09 * cloud, 0.72, scar);

  let shadow = sun_shadow(scene, shadow_map, shadow_cmp, in.world, n, in.clip.xy);
  // Lo tapan la mesa, por abajo, y los otros porotos cuando está en el montón.
  let ground = smoothstep(-0.05, 0.75, in.world.y);
  let buried = m.burn;
  let open = mix(mix(0.36, 1.0, mix(ground, 1.0, n.y * 0.5 + 0.5)), 0.62 + 0.38 * max(n.y, 0.0), step(0.01, buried)) * (1.0 - 0.62 * buried);
  let f = Surface(skin, rough, n, 0.042, open);
  var lit = shade(scene, f, in.world, shadow) + aloft(scene, f, in.world);

  // Por dentro es almidón: la luz entra, da vuelta el borde de la sombra y sale más cálida.
  let sun = scene.light_color.rgb * scene.light.w * falloff(in.world);
  let wrap = max((dot(n, scene.light.xyz) + 0.55) / 1.55, 0.0) - max(dot(n, scene.light.xyz), 0.0);
  lit += skin * vec3f(1.0, 0.72, 0.42) * sun * max(wrap, 0.0) * 0.105 * mix(0.35, 1.0, shadow) * (1.0 - 0.7 * buried);
  // La mesa le devuelve algo de su color por abajo.
  lit += skin * vec3f(0.34, 0.20, 0.11) * scene.ambient.rgb * max(-n.y, 0.0) * 0.55 * (1.0 - buried);
  lit *= 1.0 + m.extra.w * 0.3;
  return vec4f(lit, length(scene.eye.xyz - in.world));
}
