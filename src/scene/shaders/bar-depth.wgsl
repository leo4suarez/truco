import { Bar, place } from "./bar-room.wgsl";

@group(0) @binding(0) var<uniform> bar: Bar;
@group(0) @binding(1) var sheet: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;

struct Out { @builtin(position) clip: vec4f, @location(0) uv: vec2f, @location(1) @interpolate(flat) material: f32 }

@vertex fn vs_main(@location(0) position: vec3f, @location(1) uv: vec2f, @location(2) material: f32, @location(3) anchor: f32) -> Out {
  // La lámpara del cuadro de la partida ganada no hace sombra: taparía lo escrito.
  if (anchor > 30.5) { return Out(vec4f(2.0, 2.0, 2.0, 1.0), uv, material); }
  return Out(bar.light_proj * vec4f(place(position, anchor, bar.shift.x, bar.hung[clamp(i32(anchor) - 10, 0, 21)]), 1.0), uv, material);
}

@fragment fn fs_main(in: Out) -> @location(0) vec4f {
  let a = textureSample(sheet, smp, in.uv).a;
  let m = i32(in.material + 0.5);
  // Las opalinas y el vidrio de la calle no tapan la luz.
  if (((m == 2 || m == 9) && a < 0.5) || m == 6 || m == 11) { discard; }
  return vec4f(0.0, 0.0, 0.0, 1.0);
}
