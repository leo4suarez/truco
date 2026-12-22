// La hoja del anotador, en centímetros desde su esquina de arriba a la izquierda. La usan la libreta y el cuadro de la partida ganada.
import { vnoise, fbm } from "./noise.wgsl";

/** Una raya de medio ancho `w`, siempre lisa aunque quede más fina que un píxel. */
export fn stripe(d: f32, w: f32, step: f32) -> f32 {
  let px = max(step, 0.0001);
  return clamp((w - abs(d)) / px + 0.5, 0.0, 1.0) * min(1.0, 2.0 * w / px);
}

/** Agujeros por donde pasa la espiral. */
export fn holes(uv: vec2f) -> f32 {
  let hx = (uv.x - 0.35) / ((9.4 - 0.7) / 24.0);
  let row = step(-0.5, hx) * step(hx, 24.5);
  return row * (1.0 - smoothstep(0.08, 0.10, length(vec2f((fract(hx + 0.5) - 0.5) * 0.3625, uv.y - 0.24))));
}

/** Hoja rayada: renglones celestes, margen rojo y fibra apenas. `px`: cuánto mide un píxel sobre ella. */
export fn ruled(tint: vec3f, uv: vec2f, px: vec2f) -> vec3f {
  let fiber = fbm(uv * vec2f(6.0, 5.0), 4) - 0.5;
  var color = tint * (1.0 + 0.10 * fiber + 0.05 * (vnoise(uv * 60.0) - 0.5));
  let rule = stripe((fract((uv.y - 0.25) / 0.8 + 0.5) - 0.5) * 0.8, 0.012, px.y) * step(1.3, uv.y);
  color = mix(color, vec3f(0.20, 0.36, 0.52), rule * 0.55);
  return mix(color, vec3f(0.62, 0.10, 0.09), stripe(uv.x - 0.72, 0.014, px.x) * 0.62);
}
