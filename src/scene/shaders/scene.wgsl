// Lo que comparten la mesa, las cajas y los fósforos: cámara, luz y sombras.
import { vnoise } from "./noise.wgsl";
import { measured, mirrored } from "./saladillo-room.wgsl";

export struct Scene {
  view_proj: mat4x4f,
  light_proj: mat4x4f,
  eye: vec4f,            // xyz, w: luz de frente para lo que se muestra en el aire
  light: vec4f,          // xyz hacia la ventana, w intensidad
  light_color: vec4f,    // rgb, w: 0 en el bar; en el living de Saladillo, 1 más lo que retrocede en la partida
  ambient: vec4f,        // rgb, w tiempo
  shadow: vec4f,         // x: texel, y: tamaño de penumbra, z y w: muestras para buscar qué tapa y para la penumbra
  contact: vec4f,        // rectángulo xz que cubre el mapa de contacto (x0, z0, ancho, alto)
  fire: array<vec4f, 6>, // xyz, intensidad: tres focos por equipo
  flame: array<vec4f, 8>, // por equipo: borde (w: base azul), cuerpo, corazón y luz
}

const PI = 3.14159265;

export fn ign(p: vec2f) -> f32 {
  return fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715))));
}

/** Gira el ángulo áureo: las muestras se reparten en espiral sin calcular senos en cada paso. */
export fn next_turn(d: vec2f) -> vec2f {
  return vec2f(d.x * -0.737366696 - d.y * 0.675492676, d.x * 0.675492676 - d.y * 0.737366696);
}

/** Sombra de ventana: la penumbra crece con la distancia entre el objeto y la mesa. */
export fn sun_shadow(s: Scene, map: texture_depth_2d, cmp: sampler_comparison, world: vec3f, n: vec3f, pixel: vec2f) -> f32 {
  let q = s.light_proj * vec4f(world + n * 0.03, 1.0);
  let uv = q.xy * vec2f(0.5, -0.5) + 0.5;
  if (any(uv < vec2f(0.002)) || any(uv > vec2f(0.998)) || q.z > 1.0) { return 1.0; }
  let turn = ign(pixel) * 6.283;
  let start = vec2f(cos(turn), sin(turn));
  let size = 1.0 / s.shadow.x;
  var blocker = 0.0;
  var found = 0.0;
  var dir = start;
  let look = s.shadow.z;
  for (var i = 0.0; i < look; i += 1.0) {
    let r = sqrt((i + 0.5) / look) * s.shadow.y * 1.7;
    let at = clamp(vec2i((uv + dir * r) * size), vec2i(0), vec2i(i32(size) - 1));
    let d = textureLoad(map, at, 0);
    if (d < q.z - 0.0012) { blocker += d; found += 1.0; }
    dir = next_turn(dir);
  }
  if (found < 0.5) { return 1.0; }
  let gap = clamp((q.z - blocker / found) * 26.0, 0.12, 1.25);
  var lit = 0.0;
  dir = start;
  let taps = s.shadow.w;
  for (var i = 0.0; i < taps; i += 1.0) {
    let r = sqrt((i + 0.5) / taps) * s.shadow.y * gap;
    lit += textureSampleCompareLevel(map, cmp, uv + dir * r, q.z - 0.0009);
    dir = next_turn(dir);
  }
  return lit / taps;
}

/** En qué punto del living cae uno de la mesa. */
export fn living_at(s: Scene, world: vec3f) -> vec3f { return measured(world + vec3f(0.0, 0.0, s.light_color.w - 1.0)); }

/** La habitación reflejada: en el bar, penumbra cálida y una ventana alta a la izquierda; en Saladillo, las dos ventanas de verdad. */
export fn room(s: Scene, world: vec3f, r: vec3f, rough: f32) -> vec3f {
  if (s.light_color.w > 0.5) { return mirrored(living_at(s, world), r, rough, 0.6) * 0.85; }
  let up = smoothstep(-0.3, 1.0, r.y);
  var c = mix(vec3f(0.016, 0.012, 0.009), vec3f(0.115, 0.105, 0.095), up);
  let window = normalize(vec3f(-0.62, 0.52, -0.6));
  let sharp = mix(46.0, 2.6, sqrt(rough));
  let power = mix(2.6, 0.34, sqrt(rough));
  c += vec3f(1.0, 0.92, 0.80) * power * exp((dot(r, window) - 1.0) * sharp);
  return c;
}

export struct Surface {
  albedo: vec3f,
  rough: f32,
  n: vec3f,
  f0: f32,
  occlusion: f32,
}

fn ggx(n: vec3f, v: vec3f, l: vec3f, rough: f32, f0: f32) -> f32 {
  let h = normalize(v + l);
  let nl = max(dot(n, l), 0.0);
  let nv = max(dot(n, v), 0.001);
  let nh = max(dot(n, h), 0.0);
  let a = rough * rough;
  let a2 = a * a;
  let d = a2 / (PI * pow(nh * nh * (a2 - 1.0) + 1.0, 2.0));
  let k = (rough + 1.0) * (rough + 1.0) / 8.0;
  let g = 1.0 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k)) * 0.25;
  let f = f0 + (1.0 - f0) * pow(1.0 - max(dot(v, h), 0.0), 5.0);
  return d * g * f * nl;
}

/** La luz entra por la izquierda y se va apagando hacia el otro rincón. */
export fn falloff(world: vec3f) -> f32 {
  let d = length((world.xz - vec2f(-13.0, -9.0)) * vec2f(1.0, 1.15));
  return mix(1.12, 0.50, smoothstep(2.0, 40.0, d));
}

/** Una lámpara del lado de quien mira: sin ella, lo que está de frente queda a contraluz. */
export fn lamp(s: Scene, f: Surface, world: vec3f, strength: f32) -> vec3f {
  if (strength <= 0.001) { return vec3f(0.0); }
  let v = normalize(s.eye.xyz - world);
  let l = normalize(vec3f(-0.34, 0.60, 0.72));
  let color = vec3f(1.0, 0.90, 0.76) * strength;
  return color * (f.albedo * (max(dot(f.n, l), 0.0) + 0.10 * f.occlusion) + min(ggx(f.n, v, l, max(f.rough, 0.12), f.f0), 5.0));
}

/** Lo mismo, sólo para lo que está despegado de la mesa. */
export fn aloft(s: Scene, f: Surface, world: vec3f) -> vec3f {
  return lamp(s, f, world, s.eye.w * smoothstep(0.2, 1.4, world.y));
}

export fn shade(s: Scene, f: Surface, world: vec3f, shadow: f32) -> vec3f {
  let v = normalize(s.eye.xyz - world);
  let l = s.light.xyz;
  let sun = s.light_color.rgb * s.light.w * falloff(world) * shadow;
  let nl = max(dot(f.n, l), 0.0);
  var out = f.albedo * sun * nl / PI;
  out += sun * min(ggx(f.n, v, l, f.rough, f.f0), 6.0);

  let sky = mix(0.42, 1.0, f.n.y * 0.5 + 0.5);
  out += f.albedo * s.ambient.rgb * sky * f.occlusion * falloff(world);

  let r = reflect(-v, f.n);
  // Mirando justo de frente el producto puede pasarse de 1 por un pelo, y una potencia de un negativo quema la imagen.
  let nv = clamp(dot(f.n, v), 0.0, 1.0);
  let fresnel = f.f0 + (max(1.0 - f.rough, f.f0) - f.f0) * pow(1.0 - nv, 5.0);
  out += room(s, world, r, f.rough) * fresnel * f.occlusion * mix(0.35, 1.0, shadow) * s.light.w * 0.33;

  for (var i = 0; i < 6; i++) {
    let fire = s.fire[i];
    if (fire.w <= 0.001) { continue; }
    let to = fire.xyz - world;
    let d2 = dot(to, to);
    let dir = to / sqrt(d2 + 0.0001);
    let glow = s.flame[select(3, 7, i > 2)].rgb * fire.w / (1.0 + d2 * 0.16);
    let wrap = max((dot(f.n, dir) + 0.25) / 1.25, 0.0);
    out += f.albedo * glow * wrap * mix(0.5, 1.0, f.occlusion);
    out += glow * min(ggx(f.n, v, dir, max(f.rough, 0.3), f.f0), 4.0) * 0.5;
  }
  return out;
}
