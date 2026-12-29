// Hornea la mesa una sola vez: color y rugosidad en una textura, relieve en la otra.
import { Wood, walnut, rustic } from "./wood.wgsl";
import { gingham, felt, leather } from "./cloth.wgsl";

struct Bake { rect: vec4f, kind: f32, pass_index: f32, texel: f32, relief: f32 }
@group(0) @binding(0) var<uniform> bake: Bake;

fn material(p: vec2f) -> Wood {
  if (bake.kind < 0.5) { return walnut(p); }
  if (bake.kind < 1.5) { return rustic(p); }
  if (bake.kind < 2.5) { return gingham(p); }
  if (bake.kind < 3.5) { return felt(p); }
  return leather(p);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let p = bake.rect.xy + uv * bake.rect.zw;
  let w = material(p);
  if (bake.pass_index < 0.5) {
    return vec4f(pow(w.albedo, vec3f(1.0 / 2.2)), w.rough);
  }
  let e = bake.texel;
  let hx = material(p + vec2f(e, 0.0)).height;
  let hz = material(p + vec2f(0.0, e)).height;
  let slope = vec2f(w.height - hx, w.height - hz) / e * bake.relief;
  let n = normalize(vec3f(slope.x, 1.0, slope.y));
  return vec4f(n.x * 0.5 + 0.5, n.z * 0.5 + 0.5, clamp(0.5 + w.height * 2.0, 0.0, 1.0), 1.0);
}
