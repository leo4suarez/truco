// La pared de la chimenea, entera: el revoque alisado a mano con sus chorreaduras y rajaduras, el revestimiento que
// imita piedra y la mezcla entre los ladrillos. Las juntas y las marcas están medidas sobre las fotos.
import { fbm, fibers, hash21, vnoise } from "./noise.wgsl";

struct Bake { rect: vec4f, texel: f32, pass_index: f32, spare: vec2f }
@group(0) @binding(0) var<uniform> bake: Bake;

struct Skin { color: vec3f, rough: f32, h: f32 }

// Las hiladas del revestimiento, de arriba para abajo.
const ROWS = array<f32, 10>(-109.6, -123.5, -146.0, -157.5, -180.0, -191.0, -203.5, -215.0, -226.5, -238.0);
// Chorreaduras del revoque: x, de dónde sale, largo, fuerza.
const DRIPS = array<vec4f, 11>(
  vec4f(47.0, 130.0, 118.0, 0.40), vec4f(58.5, 130.0, 86.0, 0.55), vec4f(66.0, 130.0, 128.0, 0.60), vec4f(72.5, 130.0, 74.0, 0.50), vec4f(81.0, 130.0, 104.0, 0.75),
  vec4f(88.0, 130.0, 132.0, 0.45), vec4f(97.0, 130.0, 62.0, 0.40), vec4f(108.0, 130.0, 90.0, 0.30), vec4f(-34.0, 130.0, 44.0, 0.16), vec4f(171.0, 130.0, 60.0, 0.20), vec4f(-250.0, 130.0, 70.0, 0.14),
);
// Las del revestimiento, abajo de la ventana derecha: x, de dónde sale, largo, fuerza.
const TEARS = array<vec4f, 9>(
  vec4f(138.0, -118.0, 26.0, 0.35), vec4f(149.0, -118.0, 44.0, 0.60), vec4f(156.5, -118.0, 58.0, 0.85), vec4f(163.0, -118.0, 36.0, 0.65), vec4f(177.0, -118.0, 22.0, 0.40),
  vec4f(192.0, -118.0, 52.0, 0.55), vec4f(205.0, -118.0, 62.0, 0.75), vec4f(214.0, -118.0, 34.0, 0.60), vec4f(-160.0, -118.0, 18.0, 0.22),
);
// Rajaduras finas: de un punto a otro.
const CRACKS = array<vec4f, 9>(
  vec4f(-294.0, 14.0, -262.0, 12.0), vec4f(-262.0, 12.0, -205.0, 13.6), vec4f(-136.0, 13.0, -124.0, 14.4), vec4f(130.0, 9.4, 182.0, 8.2), vec4f(182.0, 8.2, 240.0, 9.8),
  vec4f(240.0, 9.8, 297.0, 8.6), vec4f(-52.0, -112.0, -118.0, -110.2), vec4f(66.0, -110.6, 134.0, -111.4), vec4f(-128.0, 17.5, -121.0, 24.0),
);

fn segment(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let d = b - a;
  return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0));
}

fn plaster(p: vec2f) -> Skin {
  let bend = vec2f(fbm(p * 0.05, 3), fbm(p * 0.05 + 40.0, 3)) - 0.5;
  // La llana: pasadas largas en arco, cada una un poco más alta que la otra.
  let sweep = fibers((p + bend * 26.0) * mat2x2f(0.88, -0.47, 0.47, 0.88) * vec2f(0.018, 0.085) + 7.0, 4);
  let belly = fbm(p * 0.017 + 3.0, 4);
  let ridge = smoothstep(0.56, 0.60, sweep) * (1.0 - smoothstep(0.60, 0.74, sweep));
  let sand = vnoise(p * 3.1) * 0.6 + vnoise(p * 6.7 + 5.0) * 0.4;
  let pock = smoothstep(0.93, 0.98, vnoise(p * 0.62 + 70.0));
  // Cremoso: más verde a la izquierda, donde mandan los árboles, y más rosado a la derecha.
  var c = mix(vec3f(0.385, 0.340, 0.208), vec3f(0.400, 0.340, 0.236), smoothstep(-300.0, 260.0, p.x));
  let stain = fbm(p * vec2f(0.013, 0.009) + 21.0, 5);
  c *= mix(vec3f(0.86, 0.85, 0.81), vec3f(1.07, 1.06, 1.05), smoothstep(0.25, 0.75, stain));
  c *= 0.965 + 0.07 * fbm(p * 0.11 + 9.0, 4);
  c *= 0.985 + 0.03 * sand;
  var wet = 0.0;
  for (var i = 0; i < 11; i++) {
    let d = DRIPS[i];
    let run = d.y - p.y;
    if (run < 0.0 || run > d.z * 1.1) { continue; }
    let x = p.x - d.x - 1.6 * (vnoise(vec2f(p.y * 0.045, f32(i) * 9.0)) - 0.5) * 2.0;
    let wide = 1.5 + 1.5 * vnoise(vec2f(p.y * 0.03, f32(i) * 5.0 + 3.0));
    let end = smoothstep(d.z * 1.05, d.z * 0.6, run);
    // El agua deja el borde más oscuro que el medio.
    let body = smoothstep(wide, wide * 0.72, abs(x));
    let rim = body * smoothstep(wide * 0.35, wide * 0.9, abs(x));
    wet = max(wet, (0.45 * body + 0.55 * rim) * end * d.w * (0.7 + 0.3 * vnoise(vec2f(x * 2.0, p.y * 0.4))));
  }
  c *= mix(vec3f(1.0), vec3f(0.60, 0.52, 0.38), wet * 0.80);
  // El borde de abajo, donde apoya la mano y se junta la tierra.
  c *= mix(vec3f(0.86, 0.84, 0.80), vec3f(1.0), smoothstep(-110.0, -92.0, p.y + 7.0 * fbm(p * 0.09, 3)));
  var crack = 0.0;
  for (var i = 0; i < 9; i++) {
    let a = CRACKS[i];
    let shake = (vec2f(vnoise(p * 0.35), vnoise(p * 0.35 + 30.0)) - 0.5) * 3.4 + (vec2f(vnoise(p * 1.4), vnoise(p * 1.4 + 30.0)) - 0.5) * 0.8;
    crack = max(crack, smoothstep(0.34, 0.10, segment(p + shake, a.xy, a.zw)) * smoothstep(0.22, 0.5, vnoise(p * 0.16 + f32(i) * 13.0)));
  }
  c *= 1.0 - 0.45 * crack;
  c *= 1.0 - 0.07 * pock;
  return Skin(c, 0.80 - 0.10 * sweep + 0.05 * wet, belly * 1.5 + sweep * 0.42 + ridge * 0.05 + sand * 0.007 - pock * 0.05 - crack * 0.20 - wet * 0.03);
}

fn tile(p: vec2f) -> Skin {
  var row = 0;
  for (var i = 0; i < 9; i++) { if (p.y + 0.6 * (vnoise(vec2f(p.x * 0.05, f32(i) * 7.0)) - 0.5) < ROWS[i]) { row = i; } }
  let r = f32(row);
  let high = ROWS[row];
  let low = ROWS[row + 1];
  // Los paños son de largos distintos en cada hilada.
  let pitch = 44.0 + 14.0 * hash21(vec2f(r, 3.0));
  let slide = pitch * hash21(vec2f(r, 5.0));
  let k = floor((p.x + slide) / pitch);
  let left = (k + 0.46 * (hash21(vec2f(k, r + 20.0)) - 0.5)) * pitch - slide;
  let right = (k + 1.0 + 0.46 * (hash21(vec2f(k + 1.0, r + 20.0)) - 0.5)) * pitch - slide;
  var id = vec2f(k, r);
  var a = left;
  var b = right;
  if (p.x < left) { id.x = k - 1.0; b = left; a = left - pitch; }
  if (p.x > right) { id.x = k + 1.0; a = right; b = right + pitch; }
  let shake = 0.35 * (fbm(p * 0.5, 3) - 0.5);
  let edge = min(min(high - p.y, p.y - low), min(p.x - a, b - p.x)) + shake;
  let joint = 1.0 - smoothstep(0.05, 0.38, edge);
  let rounded = 1.0 - smoothstep(0.2, 2.0, edge);
  // Piedra de molde: lajas partidas, cada paño con otro pedazo del dibujo.
  let q = p + hash21(id + 40.0) * 300.0;
  let slab = fbm(q * vec2f(0.055, 0.13), 4);
  let step_ = abs(fract(slab * 4.0 + 0.6 * vnoise(q * 0.09)) - 0.5) * 2.0;
  let split = fibers(q * mat2x2f(0.94, -0.34, 0.34, 0.94) * vec2f(0.05, 0.26), 4);
  let grit = vnoise(q * 2.4) * 0.6 + vnoise(q * 5.3) * 0.4;
  let h = slab * 0.85 + step_ * 0.11 + split * 0.20 + grit * 0.010;
  var c = vec3f(0.665, 0.64, 0.585) * (0.94 + 0.09 * hash21(id + 9.0));
  c *= mix(vec3f(0.95, 0.94, 0.92), vec3f(1.03), smoothstep(0.30, 0.62, split));
  let dirt = fbm(p * 0.020 + 50.0, 5);
  c *= mix(vec3f(0.84, 0.81, 0.74), vec3f(1.04), smoothstep(0.24, 0.66, dirt));
  c *= mix(1.0, 0.86, smoothstep(-196.0, -232.0, p.y));
  c *= 0.97 + 0.05 * grit;
  // La tierra se junta en la junta; en algunas saltó y quedó más clara.
  let filled = smoothstep(0.35, 0.65, vnoise(p * 0.07 + 90.0));
  c *= mix(vec3f(1.0), mix(vec3f(0.70, 0.65, 0.56), vec3f(0.93, 0.91, 0.88), filled), joint);
  var tear = 0.0;
  for (var i = 0; i < 9; i++) {
    let d = TEARS[i];
    let run = d.y - p.y;
    if (run < 0.0 || run > d.z) { continue; }
    let x = p.x - d.x - 1.4 * (vnoise(vec2f(p.y * 0.09, f32(i) * 11.0)) - 0.5) * 2.0;
    let wide = mix(1.9, 0.5, run / d.z);
    tear = max(tear, smoothstep(wide, wide * 0.3, abs(x)) * smoothstep(d.z, d.z * 0.55, run) * d.w * (0.55 + 0.45 * vnoise(vec2f(x * 1.6, p.y * 0.5))));
  }
  c *= mix(vec3f(1.0), vec3f(0.46, 0.42, 0.35), tear * 0.72);
  return Skin(c, 0.62 + 0.14 * grit + 0.12 * joint, h - joint * 0.30 - rounded * 0.18);
}

fn mortar(p: vec2f) -> Skin {
  let lump = fbm(p * 0.32, 4);
  let sand = vnoise(p * 2.6) * 0.5 + vnoise(p * 6.1) * 0.5;
  let c = vec3f(0.150, 0.110, 0.082) * mix(0.66, 1.36, lump) * (0.82 + 0.36 * sand);
  return Skin(c, 0.95, lump * 1.3 + sand * 0.12);
}

fn wall(p: vec2f) -> Skin {
  if (abs(p.x) < 50.0 && p.y < 0.0 && p.y > -112.0) { return mortar(p); }
  if (p.y < -109.6) { return tile(p); }
  return plaster(p);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let p = bake.rect.xy + uv * bake.rect.zw;
  let s = wall(p);
  if (bake.pass_index < 0.5) { return vec4f(sqrt(clamp(s.color, vec3f(0.0), vec3f(1.0))), s.rough); }
  let e = bake.texel;
  let slope = vec2f(wall(p - vec2f(e, 0.0)).h - wall(p + vec2f(e, 0.0)).h, wall(p - vec2f(0.0, e)).h - wall(p + vec2f(0.0, e)).h) / (2.0 * e);
  // Lo hondo recibe menos luz: se compara con lo que lo rodea.
  let around = (wall(p + vec2f(1.6, 0.0)).h + wall(p - vec2f(1.6, 0.0)).h + wall(p + vec2f(0.0, 1.6)).h + wall(p - vec2f(0.0, 1.6)).h) * 0.25;
  return vec4f(clamp(slope * 0.5 + 0.5, vec2f(0.0), vec2f(1.0)), clamp(0.5 + (s.h - around) * 0.7, 0.0, 1.0), 1.0);
}
