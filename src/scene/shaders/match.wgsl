import { vnoise } from "./noise.wgsl";

export struct Match {
  pos: vec3f,
  burn: f32,     // cuánto avanzó el fuego: 0 entero, 1 quemado hasta la cola
  quat: vec4f,
  extra: vec4f,  // desvanecido, semilla, brasa, resalte
}

export fn turn(q: vec4f, v: vec3f) -> vec3f {
  let t = 2.0 * cross(q.xyz, v);
  return v + q.w * t + cross(q.xyz, t);
}

/** Al quemarse, el palito pierde cuerpo y se enrosca hacia arriba. */
export fn match_world(m: Match, position: vec3f, t: f32) -> vec3f {
  let past = t - (1.0 - m.burn * 1.06);
  let burnt = smoothstep(0.0, 0.16, past);
  let thin = 1.0 - 0.42 * burnt * smoothstep(1.0, 0.8, t) - 0.18 * burnt - 0.5 * m.extra.x;
  var w = m.pos + turn(m.quat, vec3f(position.x, position.yz * thin));
  let bend = max(past, 0.0);
  let hook = 0.55 + 0.9 * fract(m.extra.y * 7.31);
  let sideways = (fract(m.extra.y * 3.77) - 0.5) * 1.5;
  let across = turn(m.quat, vec3f(0.0, 0.0, 1.0));
  w += (vec3f(0.0, 1.0, 0.0) * hook + vec3f(across.x, 0.0, across.z) * sideways) * bend * bend * 1.25;
  return w;
}

/** Ceniza: el fósforo se deshace en granos. */
export fn crumble(m: Match, position: vec3f) -> bool {
  if (m.extra.x <= 0.0) { return false; }
  let grain = vnoise(vec2f(position.x * 3.2 + m.extra.y * 31.0, position.y * 9.0 + position.z * 11.0)) * 0.6
    + vnoise(vec2f(position.x * 9.0, position.z * 23.0 + m.extra.y * 17.0)) * 0.4;
  return grain < m.extra.x * 1.15;
}
