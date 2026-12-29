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

/** Arrugas de tironear la tela: marcas cortas, casi derechas, cada una con su largo, su giro y su hondura. */
fn creases(p: vec2f, size: f32, seed: f32) -> f32 {
  let q = p / size;
  let cell = floor(q);
  var h = 0.0;
  for (var i = -1; i <= 1; i++) {
    for (var j = -1; j <= 1; j++) {
      let c = cell + vec2f(f32(i), f32(j));
      let a = hash21(c + seed);
      let b = hash21(c + seed + 17.3);
      let e = hash21(c + seed + 41.7);
      // Casi todas van para el mismo lado: el del tirón.
      let turn = 0.28 + (a - 0.5) * 1.5 + select(0.0, 1.2, e > 0.78);
      let d = q - c - vec2f(b, hash21(c + seed + 29.1));
      let along = d.x * cos(turn) + d.y * sin(turn);
      let across = d.y * cos(turn) - d.x * sin(turn) + 0.10 * sin(along * 2.4 + a * 6.0);
      let reach = 0.45 + 0.55 * b;
      let fade = 1.0 - smoothstep(reach * 0.25, reach, abs(along));
      let width = 0.045 + 0.06 * e;
      let ridge = exp(-pow(across / width, 2.0)) - 0.55 * exp(-pow((across - width * 1.9) / (width * 1.2), 2.0));
      h += ridge * fade * (0.35 + 0.65 * hash21(c + seed + 53.9));
    }
  }
  return h;
}

/** Cuerina marrón oscura, tirada sobre la mesa: poros finos, arrugas de tironearla y dobleces de haber estado guardada. */
export fn leather(p: vec2f) -> Wood {
  let cloud = fbm(p * vec2f(0.09, 0.12) + 8.0, 4);
  let worn = fbm(p * 0.42 + 63.0, 4);
  let wide = creases(p, 17.0, 3.0);
  let thin = creases(p, 6.4, 71.0);
  // Lo que queda entre arruga y arruga: abollado, estirado apenas para el lado del tirón.
  let q = vec2f(p.x * 0.55 + p.y * 0.24, p.y * 0.95 - p.x * 0.30);
  let crumple = 1.0 - abs(2.0 * fbm(q * 0.9 + 13.0, 3) - 1.0) + 0.5 * (1.0 - abs(2.0 * vnoise(q * 2.6 + 5.0) - 1.0));
  let swell = vnoise(p * vec2f(0.05, 0.13) + 21.0);
  let pore = vnoise(p * 15.0) * 0.6 + vnoise(p * 31.0 + 9.0) * 0.4;
  let tone = clamp(0.36 + 0.34 * (cloud - 0.5) + 0.26 * (worn - 0.5) + 0.26 * (pore - 0.5) + 0.16 * wide + 0.12 * thin, 0.0, 1.0);
  let c = mix(vec3f(0.0070, 0.0038, 0.0029), vec3f(0.050, 0.0225, 0.0135), tone);
  return Wood(c, clamp(0.37 + 0.07 * worn + 0.06 * pore, 0.0, 1.0), 0.085 * wide + 0.030 * thin + 0.013 * crumple + 0.006 * pore + 0.55 * swell);
}
