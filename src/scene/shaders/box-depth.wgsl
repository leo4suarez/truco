import { placed } from "./curl.wgsl";

struct View { proj: mat4x4f, contact: f32 }
@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var<storage, read> parts: array<mat4x4f>;

struct Out { @builtin(position) clip: vec4f, @location(0) height: f32 }

@vertex fn vs_main(@location(0) position: vec3f, @location(1) part: f32, @builtin(instance_index) id: u32) -> Out {
  let world = placed(parts[id * 2u + u32(part + 0.5)], position, vec3f(0.0)).world;
  return Out(view.proj * vec4f(world, 1.0), world.y);
}

@fragment fn fs_main(in: Out) -> @location(0) vec4f {
  return vec4f(exp(-max(in.height - 0.02, 0.0) * 1.5) * view.contact, 0.0, 0.0, 1.0);
}
