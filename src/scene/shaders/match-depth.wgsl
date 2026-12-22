import { Match, match_world, crumble } from "./match.wgsl";

struct View { proj: mat4x4f, contact: f32 }
@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var<storage, read> matches: array<Match>;

struct Out {
  @builtin(position) clip: vec4f,
  @location(0) local: vec3f,
  @location(1) height: f32,
  @location(2) @interpolate(flat) id: u32,
}

@vertex fn vs_main(@location(0) position: vec3f, @location(1) t: f32, @builtin(instance_index) id: u32) -> Out {
  let world = match_world(matches[id], position, t);
  var out: Out;
  out.clip = view.proj * vec4f(world, 1.0);
  out.local = position;
  out.height = world.y;
  out.id = id;
  return out;
}

@fragment fn fs_main(in: Out) -> @location(0) vec4f {
  if (crumble(matches[in.id], in.local)) { discard; }
  return vec4f(exp(-max(in.height - 0.12, 0.0) * 1.9) * view.contact, 0.0, 0.0, 1.0);
}
