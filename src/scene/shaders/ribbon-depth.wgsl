struct View { proj: mat4x4f, contact: f32 }
@group(0) @binding(0) var<uniform> view: View;

struct Out { @builtin(position) clip: vec4f, @location(0) uv: vec2f, @location(1) end: f32, @location(2) height: f32 }

@vertex fn vs_main(@location(0) position: vec3f, @location(1) uv: vec2f, @location(2) end: f32) -> Out {
  return Out(view.proj * vec4f(position, 1.0), uv, end, position.y);
}

@fragment fn fs_main(in: Out) -> @location(0) vec4f {
  if (in.end < 0.75 * (1.0 - abs(2.0 * in.uv.y - 1.0))) { discard; }
  return vec4f(exp(-max(in.height - 0.05, 0.0) * 2.4) * 0.8 * view.contact, 0.0, 0.0, 1.0);
}
