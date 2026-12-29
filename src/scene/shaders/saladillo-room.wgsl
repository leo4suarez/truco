// Dónde queda el living respecto de la mesa, y cómo se refleja en lo que hay sobre ella.
export fn hang(position: vec3f, anchor: f32, hung: vec4f) -> vec3f {
  if (anchor < 9.0) { return position; }
  if (anchor > 30.5) { return position + vec3f(hung.xy, 0.0); }
  let c = cos(hung.z);
  let s = sin(hung.z);
  let p = position.xy - vec2f(0.0, hung.w);
  return vec3f(hung.x + c * p.x - s * p.y, hung.y + hung.w + s * p.x + c * p.y, position.z);
}

// Lo mismo que `ROOM` en `saladillo-place.ts`: escala, tapa de la mesa, su borde del fondo, y dónde cae ese borde en la mesa.
const PLACE = vec4f(0.36, -148.0, 195.0, -25.0);

/** De la mesa a las medidas de la foto. */
export fn measured(world: vec3f) -> vec3f {
  return vec3f(world.x / PLACE.x, world.y / PLACE.x + PLACE.y, (world.z - PLACE.w) / PLACE.x + PLACE.z);
}

// Las dos ventanas: centro y medio tamaño del vidrio.
const LEFT_AT = vec3f(-210.0, -54.0, 0.0);
const LEFT_HALF = vec2f(68.0, 53.0);
const RIGHT_AT = vec3f(213.0, -56.0, 0.0);
const RIGHT_HALF = vec2f(72.0, 52.0);
// Reflejado se ve el cielo: mucho más fuerte y con más color que lo que llega a iluminar.
const LEFT_SKY = vec3f(4.2, 3.0, 1.9);
const RIGHT_SKY = vec3f(3.6, 4.7, 5.6);

fn box_edge(q: vec2f, half_size: vec2f) -> f32 {
  let e = abs(q) - half_size;
  return length(max(e, vec2f(0.0))) + min(max(e.x, e.y), 0.0);
}

/** Lo que se ve reflejado en la dirección `r`: las dos ventanas donde están de verdad, y las paredes. */
export fn mirrored(p: vec3f, r: vec3f, rough: f32, walls: f32) -> vec3f {
  var c = mix(vec3f(0.085, 0.07, 0.052), vec3f(0.30, 0.285, 0.23), smoothstep(-0.55, 0.65, r.y)) * walls;
  c *= mix(1.0, 0.72, smoothstep(0.1, 0.9, r.z));
  if (r.z < -0.02 && p.z > 2.0) {
    let t = -p.z / r.z;
    let hit = p.xy + r.xy * t;
    let blur = 2.5 + t * rough * rough * 1.7;
    // Borde difuso, con cola larga: lo áspero sigue brillando aunque el reflejo justo caiga afuera del vidrio.
    let l = max(box_edge(hit - LEFT_AT.xy, LEFT_HALF) / blur + 0.6, 0.0);
    let q = max(box_edge(hit - RIGHT_AT.xy, RIGHT_HALF) / blur + 0.6, 0.0);
    let left = pow(1.0 + l * l, -2.0);
    let right = pow(1.0 + q * q, -2.0);
    // El parante del medio parte el reflejo en dos.
    let sharp = 1.0 / (1.0 + blur * 0.2);
    let bar_l = mix(1.0, smoothstep(2.0, 6.0, abs(hit.x - LEFT_AT.x)), sharp);
    let bar_r = mix(1.0, smoothstep(2.0, 6.0, abs(hit.x - RIGHT_AT.x)), sharp);
    // Lo que está contra la misma pared no llega a verlas.
    let near = smoothstep(1.5, 9.0, p.z) / (1.0 + blur * blur * 0.00040);
    c += (LEFT_SKY * left * bar_l + RIGHT_SKY * right * bar_r) * near;
  }
  return c;
}

fn lobe(p: vec3f, v: vec3f, n: vec3f, at: vec3f, tight: f32) -> f32 {
  let l = normalize(at - p);
  return pow(max(dot(n, normalize(l + v)), 0.0), tight) * smoothstep(0.0, 0.25, dot(n, l));
}

/** El lustre de la cuerina de la mesa mirada al ras: rojizo del lado del sol, celeste del lado del cielo. */
export fn glaze(p: vec3f, v: vec3f, n: vec3f) -> vec3f {
  let low = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  return (vec3f(1.0, 0.44, 0.24) * lobe(p, v, n, LEFT_AT, 16.0) * 0.26 + vec3f(0.42, 0.68, 1.0) * lobe(p, v, n, RIGHT_AT, 16.0) * 1.7) * low;
}
