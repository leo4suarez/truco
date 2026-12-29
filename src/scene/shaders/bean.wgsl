import { Match, turn } from "./match.wgsl";

/** Ninguno es igual a otro: más largo, más angosto o más panzón. El alto no cambia, así todos apoyan bien. */
export fn bean_world(m: Match, position: vec3f) -> vec3f {
  let k = fract(m.extra.y * vec2f(13.7, 29.3));
  return m.pos + turn(m.quat, position * vec3f(0.9 + 0.16 * k.x, 1.0, 0.92 + 0.12 * k.y));
}
