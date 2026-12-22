struct Blur { step: vec2f }
@group(0) @binding(0) var<uniform> blur: Blur;
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  var sum = textureSampleLevel(src, smp, uv, 0.0) * 0.19648;
  var offsets = array<vec2f, 3>(vec2f(1.41176, 0.29690), vec2f(3.29412, 0.09447), vec2f(5.17647, 0.01038));
  for (var i = 0; i < 3; i++) {
    let o = offsets[i];
    sum += (textureSampleLevel(src, smp, uv + blur.step * o.x, 0.0) + textureSampleLevel(src, smp, uv - blur.step * o.x, 0.0)) * o.y;
  }
  return sum;
}
