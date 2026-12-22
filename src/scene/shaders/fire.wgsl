// Llamas, chispas y humo: carteles que miran a la cámara, sumados en HDR.
import { vnoise, fbm } from "./noise.wgsl";
import { Scene } from "./scene.wgsl";

struct Puff {
  pos: vec3f,
  kind: f32,    // 0 llama, 1 chispa, 2 humo
  size: vec2f,
  power: f32,
  seed: f32,
  axis: vec4f,  // hacia dónde crece, w: de qué equipo
}
@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var<storage, read> puffs: array<Puff>;

struct Out {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  @location(1) @interpolate(flat) id: u32,
}

@vertex fn vs_main(@builtin(vertex_index) i: u32, @builtin(instance_index) id: u32) -> Out {
  var corner = array<vec2f, 6>(vec2f(-1, 0), vec2f(1, 0), vec2f(1, 1), vec2f(-1, 0), vec2f(1, 1), vec2f(-1, 1));
  let c = corner[i];
  let p = puffs[id];
  let up = normalize(p.axis.xyz);
  let view = normalize(scene.eye.xyz - p.pos);
  let right = normalize(cross(up, view));
  let world = p.pos + right * c.x * p.size.x + up * (c.y - 0.08) * p.size.y;
  var out: Out;
  out.clip = scene.view_proj * vec4f(world, 1.0);
  out.uv = c;
  out.id = id;
  return out;
}

@fragment fn fs_main(in: Out) -> @location(0) vec4f {
  let p = puffs[in.id];
  let time = scene.ambient.w;
  let x = in.uv.x;
  let y = in.uv.y;
  if (p.kind > 1.5) {
    let swirl = vec2f(fbm(vec2f(x * 1.4 + p.seed, y * 2.0 - time * 0.55), 3), fbm(vec2f(x * 1.4 + p.seed + 9.0, y * 2.0 - time * 0.4), 3)) - 0.5;
    let q = vec2f(x + swirl.x * 1.6 * y, y);
    let body = exp(-q.x * q.x * mix(26.0, 4.5, y)) * smoothstep(0.0, 0.15, y) * smoothstep(1.0, 0.35, y);
    let a = body * smoothstep(0.25, 0.7, fbm(vec2f(q.x * 2.2, y * 3.0 - time * 0.7 + p.seed), 4)) * p.power;
    return vec4f(vec3f(0.30, 0.28, 0.27) * a, a);
  }
  let ink = u32(p.axis.w + 0.5) * 4u;
  let low = scene.flame[ink];
  let mid = scene.flame[ink + 1u].rgb;
  let heart = scene.flame[ink + 2u].rgb;
  if (p.kind > 0.5) {
    let d = length(vec2f(x, y * 2.0 - 1.0));
    let a = exp(-d * d * 5.0) * p.power;
    return vec4f(mix(mix(low.rgb, mid, 0.4), mix(mid, heart, 0.8), p.power) * a * 7.0, 0.0);
  }

  // Llama: una gota que el ruido va arrancando hacia arriba.
  let flow = time * 2.3 + p.seed * 17.0;
  let sway = (vnoise(vec2f(flow * 0.55, p.seed * 5.0)) - 0.5) * 0.9 * y * y;
  let lick = (fbm(vec2f(x * 1.7 + p.seed * 3.0, y * 2.4 - flow), 3) - 0.5);
  let q = x - sway + lick * 0.85 * y;
  let width = 0.62 * sqrt(max(y, 0.0) + 0.02) * pow(max(1.0 - y, 0.0), 0.72) * 1.75;
  let d = abs(q) / max(width, 0.001);
  let shape = smoothstep(1.0, 0.25, d) * smoothstep(0.0, 0.08, y) * smoothstep(1.0, 0.72, y + lick * 0.35);
  let core = smoothstep(0.75, 0.0, d) * smoothstep(0.95, 0.12, y);
  var c = mix(low.rgb, mid, smoothstep(0.05, 0.6, core));
  c = mix(c, heart, smoothstep(0.45, 1.0, core));
  // Zona oscura junto a la mecha y base azul.
  let base = smoothstep(0.22, 0.0, y) * low.w;
  c = mix(c, vec3f(0.12, 0.25, 0.95), base * 0.55);
  let energy = shape * (0.7 + 4.2 * core) * (1.0 - 0.5 * base) * p.power;
  return vec4f(c * energy, shape * 0.25 * p.power);
}
