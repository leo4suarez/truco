// Cómo se ilumina el living. La luz ya está calculada, rebote por rebote, y guardada en dos partes —la del día y la
// cálida de la casa—; acá se la gira según el relieve de cada material y se le suma lo que refleja.

export struct Living {
  look: vec4f,     // x: luz del día, y: la cálida de la casa, z: libre, w: tiempo
  hung: vec4f,     // el cuadro de la partida ganada: x, y, giro, altura del clavo
  win: vec4f,      // x: su lámpara, y: cuánto está escrito, z: cuánto retrocede el living en la partida
  low: vec4f,      // de dónde salen las posiciones, w: la de los dibujos
  size: vec4f,     // y cuánto miden
}

export struct Light {
  day: vec3f,
  day_to: vec3f,   // hacia dónde viene la mayor parte; más largo cuanto más pareja la dirección
  lamp: vec3f,
  lamp_to: vec3f,
  open: f32,       // 1 a cielo abierto, 0 metido en un rincón
}

const PI = 3.14159265;
// Las paredes del living, para que lo reflejado caiga donde corresponde, y desde dónde se lo miró.
const ROOM_LOW = vec3f(-339.0, -234.0, 0.0);
const ROOM_HIGH = vec3f(340.0, 130.0, 430.0);
const EYE = vec3f(0.0, -72.0, 130.0);

fn lobe(to: vec3f, n: vec3f) -> f32 {
  let d = min(length(to), 0.98);
  let q = 0.5 * (1.0 + dot(to / max(length(to), 1e-4), n));
  let p = 1.0 + 2.0 * d;
  let a = (1.0 - d) / (1.0 + d);
  return a + (1.0 - a) * (p + 1.0) * pow(q, p);
}

/** Lo que le llega a una superficie que mira a `n`, sabiendo lo que le llega a la misma sin relieve, que mira a `n0`. */
export fn arriving(l: Light, n0: vec3f, n: vec3f, look: vec4f) -> vec3f {
  let day = clamp(lobe(l.day_to, n) / max(lobe(l.day_to, n0), 0.05), 0.0, 3.0);
  let lamp = clamp(lobe(l.lamp_to, n) / max(lobe(l.lamp_to, n0), 0.05), 0.0, 3.0);
  return (l.day * day * look.x + l.lamp * lamp * look.y) / PI;
}

/** La casa reflejada en la dirección `r`, más o menos borrosa. */
export fn reflected(house: texture_2d_array<f32>, smp: sampler, p: vec3f, r: vec3f, rough: f32, look: vec4f) -> vec3f {
  let q = clamp(p, ROOM_LOW + 1.0, ROOM_HIGH - 1.0);
  let inv = 1.0 / select(r, vec3f(1e-5), abs(r) < vec3f(1e-5));
  let far = max((ROOM_LOW - q) * inv, (ROOM_HIGH - q) * inv);
  let hit = q + r * min(far.x, min(far.y, far.z));
  // Lo muy borroso ya no viene de un punto: ahí manda la dirección.
  let d = normalize(mix(hit - EYE, r * 200.0, rough * rough * 0.7));
  let uv = vec2f(atan2(d.x, -d.z) / (2.0 * PI) + 0.5, acos(clamp(d.y, -1.0, 1.0)) / PI);
  let level = clamp(rough * 5.0, 0.0, 5.0);
  return textureSampleLevel(house, smp, uv, 0, level).rgb * look.x + textureSampleLevel(house, smp, uv, 1, level).rgb * look.y;
}

/** Cuánto de lo reflejado vuelve al ojo. */
export fn mirror_share(f0: vec3f, rough: f32, nv: f32) -> vec3f {
  let r = rough * vec4f(-1.0, -0.0275, -0.572, 0.022) + vec4f(1.0, 0.0425, 1.04, -0.04);
  let a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
  let ab = vec2f(-1.04, 1.04) * a + r.zw;
  return f0 * ab.x + ab.y;
}

export fn cornered(open: f32, nv: f32, rough: f32) -> f32 {
  return clamp(pow(nv + open, exp2(-16.0 * rough - 1.0)) - 1.0 + open, 0.0, 1.0);
}
