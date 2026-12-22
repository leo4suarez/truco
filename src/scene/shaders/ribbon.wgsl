// Listón de tela: rojo por delante, dorado por detrás, con filete y rayitas de grabado.
import { vnoise, hash21 } from "./noise.wgsl";
import { Scene, Surface, sun_shadow, shade } from "./scene.wgsl";

struct Ribbon { half: f32, band: f32, span: f32, pad: f32 }
@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var<uniform> ribbon: Ribbon;
@group(0) @binding(2) var shadow_map: texture_depth_2d;
@group(0) @binding(3) var shadow_cmp: sampler_comparison;
@group(0) @binding(4) var name: texture_2d<f32>;
@group(0) @binding(5) var smp: sampler;

struct Out {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) n: vec3f,
  @location(2) uv: vec2f,
  @location(3) end: f32,
}

@vertex fn vs_main(@location(0) position: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f, @location(3) end: f32) -> Out {
  return Out(scene.view_proj * vec4f(position, 1.0), position, normal, uv, end);
}

@fragment fn fs_main(in: Out) -> @location(0) vec4f {
  let v = in.uv.y;
  let along = abs(in.uv.x);
  let text = textureSample(name, smp, vec2f(in.uv.x / ribbon.span + 0.5, v));
  // Cola de golondrina
  let notch = in.end - 0.75 * (1.0 - abs(2.0 * v - 1.0));
  if (notch < 0.0) { discard; }

  let view = normalize(scene.eye.xyz - in.world);
  var n = normalize(in.n);
  let front = dot(n, view) > 0.0;
  if (!front) { n = -n; }

  // Trama de la tela: hilos a lo largo y a lo ancho.
  let q = vec2f(in.uv.x, v * ribbon.band);
  let weave = vnoise(q * vec2f(7.0, 60.0)) * 0.6 + vnoise(q * vec2f(60.0, 9.0)) * 0.4 - 0.5;
  var albedo = select(vec3f(0.62, 0.33, 0.028), vec3f(0.335, 0.0085, 0.0125), front) * (1.0 + 0.22 * weave);
  let ink = vec3f(0.018, 0.011, 0.008);

  // Filete negro en los bordes, como en la baraja.
  let border = min(min(v, 1.0 - v) * ribbon.band, notch * 0.8);
  let aa = fwidth(border) + 0.004;
  albedo = mix(ink, albedo, smoothstep(0.085 - aa, 0.085 + aa, border));

  // Rayitas de grabado que nacen en cada doblez.
  let from_fold = select(along - ribbon.half - 0.6, ribbon.half - along, along < ribbon.half);
  let line = floor(v * 11.0);
  let reach = 0.22 + 0.75 * hash21(vec2f(line, select(3.0, 9.0, along < ribbon.half)));
  let stroke = 1.0 - smoothstep(0.10, 0.24, abs(fract(v * 11.0) - 0.5));
  let hatch = stroke * (1.0 - smoothstep(reach * 0.7, reach, from_fold)) * step(0.0, from_fold);
  albedo = mix(albedo, ink * 3.0, hatch * 0.6);

  let main = step(along, ribbon.half);
  let letter = text.r * main * f32(front);
  albedo = mix(albedo, vec3f(0.84, 0.81, 0.74) * (1.0 + 0.1 * weave), letter);

  // Lo que queda abajo del doblez recibe menos luz.
  let tucked = (1.0 - main) * (1.0 - smoothstep(0.0, 2.2, along - ribbon.half - 0.8));
  let occlusion = 1.0 - 0.55 * tucked;
  let shadow = sun_shadow(scene, shadow_map, shadow_cmp, in.world, n, in.clip.xy);
  let f = Surface(albedo, 0.58 - 0.1 * weave, n, 0.045, occlusion);
  return vec4f(shade(scene, f, in.world, shadow), length(scene.eye.xyz - in.world));
}
