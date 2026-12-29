// La cazuelita: barro cocido por afuera, esmaltada por adentro y en el borde, donde el esmalte se chorreó.
import { hash21, vnoise, fbm } from "./noise.wgsl";
import { Scene, Surface, sun_shadow, shade, aloft } from "./scene.wgsl";

struct Look { glow: f32, inner: f32, tall: f32 }
@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var<storage, read> parts: array<mat4x4f>;
@group(0) @binding(2) var<uniform> look: Look;
@group(0) @binding(3) var shadow_map: texture_depth_2d;
@group(0) @binding(4) var shadow_cmp: sampler_comparison;

struct Out {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) n: vec3f,
  @location(2) local: vec3f,
  @location(3) side: vec3f,
}

@vertex fn vs_main(@location(0) position: vec3f, @location(1) normal: vec3f, @builtin(instance_index) id: u32) -> Out {
  let m = parts[id * 2u];
  let world = m * vec4f(position, 1.0);
  return Out(scene.view_proj * world, world.xyz, (m * vec4f(normal, 0.0)).xyz, position, normal);
}

@fragment fn fs_main(in: Out) -> @location(0) vec4f {
  let p = in.local;
  let r = length(p.xz);
  let angle = atan2(p.z, p.x);
  let out_ward = dot(normalize(in.side), vec3f(p.x, 0.0, p.z) / max(r, 0.001));
  // Adentro, el labio entero y lo que se chorreó por afuera.
  let run = 1.50 + 0.17 * (vnoise(vec2f(angle * 3.2 + 9.0, 1.0)) - 0.5) - 0.62 * pow(vnoise(vec2f(angle * 2.1 + 30.0, 4.0)), 4.0);
  let outer = smoothstep(-0.05, 0.15, out_ward) * smoothstep(look.inner - 0.02, look.inner + 0.02, r);
  let edge = p.y - run;
  let glazed = mix(1.0, smoothstep(-0.018, 0.018, edge), outer);

  // Barro: rojizo, con el grano de la arcilla, las vueltas del torno y el fondo ahumado por el fuego.
  let turns = vnoise(vec2f(p.y * 11.0 + 0.22 * sin(angle + 1.0), 3.0)) * 0.65 + vnoise(vec2f(p.y * 34.0, angle * 0.8)) * 0.35;
  let grit = vnoise(vec2f(angle * 58.0, p.y * 21.0 + r * 9.0));
  let patch_ = fbm(vec2f(angle * 1.6, p.y * 1.1 + r), 4);
  var clay = mix(vec3f(0.355, 0.135, 0.062), vec3f(0.470, 0.215, 0.108), patch_) * (0.80 + 0.26 * turns + 0.14 * grit);
  let soot = (1.0 - smoothstep(0.05, 0.95, p.y + 0.5 * (patch_ - 0.5))) * smoothstep(0.42, 0.70, vnoise(vec2f(angle * 0.9 + 4.0, 8.0)));
  clay = mix(clay, vec3f(0.050, 0.030, 0.022), soot * 0.72);
  // Un par de saltaduras claras.
  clay = mix(clay, vec3f(0.60, 0.36, 0.22), smoothstep(0.93, 0.98, vnoise(vec2f(angle * 9.0, p.y * 7.0 + 40.0))) * 0.5);

  // Esmalte al plomo: miel oscura, más fino y claro en el borde, más hondo donde se juntó.
  let pool = fbm(vec2f(angle * 2.4 + 3.0, r * 1.5 + p.y), 4);
  var enamel = mix(vec3f(0.092, 0.027, 0.010), vec3f(0.178, 0.060, 0.021), pool);
  let lip = smoothstep(1.86, 2.08, p.y);
  enamel = mix(enamel, vec3f(0.250, 0.098, 0.040), lip * (0.25 + 0.6 * vnoise(vec2f(angle * 7.0, 2.0))));
  // Donde termina, la gota: un cordón más grueso y oscuro.
  let bead = outer * exp(-pow((edge - 0.05) / 0.045, 2.0));
  enamel *= 1.0 - 0.35 * bead;
  let craze = smoothstep(0.02, 0.0, abs(vnoise(vec2f(angle * 13.0, (r + p.y) * 6.0)) - 0.5)) * 0.22;
  enamel *= 1.0 - craze;

  let albedo = mix(clay, enamel, glazed);
  let rough = mix(0.86 - 0.1 * turns, 0.13 + 0.10 * pool, glazed);
  let up = vec3f(0.0, 1.0, 0.0);
  let wave = (turns - 0.5) * mix(0.30, 0.07, glazed) + bead * sign(edge - 0.05) * -0.22;
  let chip = vec3f(grit, hash21(floor(vec2f(angle * 90.0, p.y * 60.0))), 1.0 - grit) - 0.5;
  let n = normalize(normalize(in.n) + up * wave + chip * mix(0.16, 0.012, glazed));

  let shadow = sun_shadow(scene, shadow_map, shadow_cmp, in.world, n, in.clip.xy);
  // Adentro, cuanto más hondo menos luz; afuera, la mesa tapa por abajo.
  let ground = smoothstep(-0.1, 1.3, in.world.y);
  let open = mix(mix(0.20, 1.0, smoothstep(0.3, look.tall, p.y)), mix(0.30, 1.0, mix(ground, 1.0, n.y * 0.5 + 0.5)), outer);
  let f = Surface(albedo, rough, n, mix(0.035, 0.05, glazed), open);
  var lit = shade(scene, f, in.world, shadow) + aloft(scene, f, in.world);
  lit *= 1.0 + look.glow * 0.35;
  return vec4f(lit, length(scene.eye.xyz - in.world));
}
