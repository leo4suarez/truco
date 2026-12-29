import { Match } from "./match.wgsl";
import { bean_world } from "./bean.wgsl";

struct View { proj: mat4x4f, contact: f32 }
@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var<storage, read> beans: array<Match>;

struct Out { @builtin(position) clip: vec4f, @location(0) height: f32 }

@vertex fn vs_main(@location(0) position: vec3f, @builtin(instance_index) id: u32) -> Out {
  let world = bean_world(beans[id], position);
  return Out(view.proj * vec4f(world, 1.0), world.y);
}

// Es redondo: toca la mesa en una manchita, y la sombra de contacto se abre a su alrededor.
@fragment fn fs_main(in: Out) -> @location(0) vec4f {
  return vec4f(exp(-max(in.height - 0.3, 0.0) * 1.7) * 0.82 * view.contact, 0.0, 0.0, 1.0);
}
