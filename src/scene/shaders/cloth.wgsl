import { hash21, vnoise, fbm, fibers } from "./noise.wgsl";
import { Wood } from "./wood.wgsl";

const CHECK = 2.6;
const THREADS = 12.0;

/** Mantel de bodegón: tafetán de hilos teñidos. Donde se cruzan rojo y blanco quedan los puntitos. */
export fn gingham(p: vec2f) -> Wood {
  // Ninguna tela está del todo derecha.
  let sway = vec2f(vnoise(p * 0.27 + 5.0), vnoise(p * 0.27 + 31.0)) - 0.5;
  let u = (p + sway * 0.24) * (THREADS / CHECK);
  let cell = floor(u);
  let d = fract(u) - 0.5;
  let over = fract((cell.x + cell.y) * 0.5) < 0.25;
  let across = select(d.y, d.x, over);
  let along = select(d.x, d.y, over);
  let line = select(cell.y, cell.x, over);
  let dyed = fract((line + 0.5) / (THREADS * 2.0)) < 0.5;

  // Cada hilo sube, pasa por arriba del otro y vuelve a bajar.
  let bump = (1.0 - 3.3 * across * across) * (1.0 - 1.9 * along * along);
  let own = hash21(vec2f(line, select(9.0, 4.0, over)));
  let slub = vnoise(vec2f(line * 3.7, select(u.x, u.y, over) * 0.16));
  let fuzz = vnoise(p * 41.0);

  let white = vec3f(0.500, 0.468, 0.410);
  let red = vec3f(0.400, 0.0085, 0.0105);
  var c = select(white, red * (0.80 + 0.42 * slub), dyed);
  c *= (0.60 + 0.50 * bump) * (0.93 + 0.12 * own) * (0.94 + 0.12 * fuzz);

  // Lavados y sobremesas: la tela se apaga y amarillea de a manchones.
  let used = smoothstep(0.45, 0.8, fbm(p * vec2f(0.13, 0.15) + 9.0, 4));
  c = mix(c, c * vec3f(0.90, 0.80, 0.62), 0.55 * used);

  // Dobleces de la plancha y ondas suaves.
  let fold = abs(fract(p / vec2f(24.0, 21.0) + vec2f(0.29, 0.21)) - 0.5) * vec2f(24.0, 21.0);
  let crease = exp(-fold.x * fold.x * 9.0) + exp(-fold.y * fold.y * 9.0);
  c *= 1.0 - 0.07 * crease;
  let height = 0.013 * bump + 0.26 * (fbm(p * 0.15 + 60.0, 3) - 0.5) + 0.035 * crease;
  return Wood(c, 0.9, height);
}

/** Paño de mesa de juego: lana verde apretada, con el pelo peinado para cualquier lado. */
export fn felt(p: vec2f) -> Wood {
  var nap = 0.0;
  var weight = 0.0;
  for (var i = 0; i < 3; i++) {
    let a = 0.55 + f32(i) * 1.07;
    let q = vec2f(p.x * cos(a) + p.y * sin(a), p.y * cos(a) - p.x * sin(a));
    let w = 0.15 + vnoise(p * 0.9 + f32(i) * 23.0);
    nap += w * fibers(q * vec2f(4.6, 21.0) + f32(i) * 13.0, 3);
    weight += w;
  }
  nap /= weight;
  let grain = vnoise(p * 27.0);
  let cloud = fbm(p * vec2f(0.12, 0.10) + 4.0, 4);
  let brushed = fbm(p * vec2f(0.5, 0.42) + 71.0, 3);

  let tone = clamp(0.5 + 0.55 * (cloud - 0.5) + 0.34 * (brushed - 0.5) + 1.5 * (nap - 0.5) + 0.42 * (grain - 0.5), 0.0, 1.0);
  var c = mix(vec3f(0.0004, 0.0200, 0.0125), vec3f(0.0016, 0.0920, 0.0580), tone);
  // Las puntas de lana agarran la luz.
  c += vec3f(0.004, 0.034, 0.024) * smoothstep(0.60, 0.80, nap) * smoothstep(0.4, 0.9, grain);
  return Wood(c, 0.96, 0.045 * nap + 0.010 * grain + 0.05 * cloud);
}
