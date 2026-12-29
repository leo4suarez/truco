// Los ruidos de la mesa. De cada golpe hay varias versiones, cada una en otro punto de la tabla, para que ninguno suene repetido.

import type { SoundPack } from "../app/settings.ts";
import { air, blend, breath, carton, plank, ring, rub, seconds, stick, tape, touch, type Mode } from "./contact.ts";
import { RATE, random } from "./synth.ts";

export interface EffectBank {
  /** Una punta del fósforo que toca la mesa. La otra cae un instante después y suena aparte. */
  hit: Record<SoundPack, Float32Array[]>;
  /** Segunda punta del fósforo, en el juego de bombo. */
  skin: Float32Array[];
  take: Float32Array[];
  back: Float32Array[];
  /** Caja de fósforos que se apoya en la mesa. */
  box: Float32Array[];
  /** La radio y el mazo, cuando se apoyan. */
  radio: Float32Array[];
  deck: Float32Array[];
  /** Un fósforo que cae en el cenicero, y el cenicero cuando se apoya. */
  clink: Float32Array[];
  ashtray: Float32Array[];
  /** Lo mismo con porotos: contra la mesa pelada, sobre tela, y contra el vidrio. Uno que sale de la cazuela y otro que vuelve; y la cazuela que se apoya. */
  bean: Record<"wood" | "cloth" | "glass" | "take" | "back" | "bowl", Float32Array[]>;
  /** Mantel arrastrado sobre la madera. */
  cloth: Float32Array[];
  /** Tapa de la libreta que da la vuelta. */
  page: Float32Array[];
  /** Perilla de la radio. */
  knob: Float32Array[];
  strike: Float32Array;
  crackle: Float32Array;
}

const several = (count: number, make: (rand: () => number, seed: number) => Float32Array) =>
  Array.from({ length: count }, (_, i) => make(random((i + 1) * 7919), i + 1));

/** Palito contra tabla: toque durísimo y corto, con algún rebote de décimas de milímetro. */
const onWood = (rand: () => number, seed: number) => {
  const force = seconds(0.34);
  touch(force, 0.001, 0.24 + 0.1 * rand(), 1, 0.7, rand);
  let [t, f] = [0.001, 0.5];
  for (let i = 0; i < 3; i++) {
    t += 0.0028 + 0.0045 * rand();
    f *= 0.35 + 0.3 * rand();
    touch(force, t, 0.22 + 0.16 * rand(), f, 0.8, rand);
  }
  const table = ring(force, plank(rand));
  const match = ring(force, stick(rand));
  return tape(air(blend(0.34, [table, 1], [match, 2.3], [force, 0.3]), 0.1, seed), 0.78, 2.4);
};

/** El mismo palito sobre tela: la tela estira el toque y se come los agudos. */
const onCloth = (rand: () => number, seed: number) => {
  const force = seconds(0.34);
  touch(force, 0.001, 1.9 + 0.7 * rand(), 1, 0.3, rand);
  touch(force, 0.012 + 0.006 * rand(), 3, 0.25, 0.3, rand);
  const weave = seconds(0.34);
  rub(weave, 0.001, 0.05, () => 2600, (k) => (1 - k) ** 2 * 0.05, 0.3, rand);
  const table = ring(force, plank(rand).filter(([f]) => f < 900));
  return tape(air(blend(0.34, [table, 1], [ring(weave, stick(rand, 1500)), 0.5]), 0.07, seed), 0.7, 1.7, 4200);
};

/** Aro del bombo: madera dura, hueca. */
const onRim = (rand: () => number, seed: number) => {
  const force = seconds(0.3);
  touch(force, 0.001, 0.36, 1, 0.5, rand);
  touch(force, 0.0065 + 0.002 * rand(), 0.32, 0.3, 0.6, rand);
  const hoop: Mode[] = [430, 705, 1120, 1540, 2180, 3050].map((f, i) => [f * (0.95 + 0.1 * rand()), (0.75 + 0.5 * rand()) / (1 + 0.12 * i), 15 + 8 * rand()]);
  return tape(air(blend(0.3, [ring(force, hoop), 1], [ring(force, plank(rand)), 0.4], [force, 0.2]), 0.1, seed), 0.68, 2);
};

/** Parche de cuero con la maza: los modos de una membrana, que arranca tensa y afloja. */
const onSkin = (rand: () => number, seed: number) => {
  const force = seconds(0.8);
  touch(force, 0.001, 5.5, 1, 0.2, rand);
  const base = 74 * (0.97 + 0.06 * rand());
  const head: Mode[] = [1, 1.59, 2.14, 2.3, 2.65, 2.92, 3.5, 4.1].map((ratio, i) => [base * ratio * (0.99 + 0.02 * rand()), i ? 0.55 / i ** 0.6 : 1, i ? 6 + 3 * rand() : 11]);
  const slap = seconds(0.8);
  rub(slap, 0.001, 0.03, () => 3000, (k) => (1 - k) ** 2 * 0.1, 0.5, rand);
  const drum = ring(force, head);
  return tape(air(blend(0.8, [drum, 1], [ring(slap, carton(rand)), 0.6]), 0.08, seed), 0.8, 1.35, 5200);
};

/** Dedos entre los palitos: se rozan entre ellos y contra el cartón de la bandeja. */
const rummage = (rand: () => number, seed: number, falls: boolean) => {
  const span = 0.36;
  const sticks = seconds(span);
  const tray = seconds(span);
  rub(sticks, 0.002, 0.13, () => 420, (k) => Math.sin(Math.PI * Math.min(1, k * 1.1 + 0.05)) * 0.16, 0.3, rand);
  rub(tray, 0, 0.15, () => 900, (k) => (1 - k) * 0.12, 0.7, rand);
  let t = 0.012;
  for (let i = 0; i < 6; i++) {
    t += 0.008 + 0.026 * rand();
    touch(sticks, t, 0.35 + 0.25 * rand(), 0.25 + 0.6 * rand() ** 2, 0.8, rand);
  }
  if (falls) {
    // Vuelve a la caja: cae sobre los otros, rebota y el cartón retumba.
    [0.09, 0.118, 0.137, 0.149].forEach((at, i) => {
      const f = 0.95 * 0.55 ** i;
      touch(sticks, at + 0.004 * rand(), 0.26, f * 1.5, 0.7, rand);
      touch(tray, at + 0.004 * rand(), 0.8, f * 0.8, 0.4, rand);
    });
  }
  const body = ring(tray, carton(rand));
  return tape(air(blend(span, [ring(sticks, stick(rand, 2150)), 1], [ring(sticks, stick(rand, 2600)), 0.6], [body, falls ? 0.5 : 0.4]), 0.09, seed), falls ? 0.5 : 0.36, 1.6);
};

/** La caja entera se apoya: primero un canto, después toda la base, y adentro los fósforos se acomodan. */
const setDown = (rand: () => number, seed: number) => {
  const span = 0.4;
  const base = seconds(span);
  const sticks = seconds(span);
  touch(base, 0.001, 1.1, 0.55, 0.4, rand);
  touch(base, 0.019 + 0.008 * rand(), 1.5, 1, 0.4, rand);
  let t = 0.012;
  for (let i = 0; i < 9; i++) {
    t += 0.004 + 0.022 * rand();
    touch(sticks, t, 0.3 + 0.3 * rand(), (0.2 + 0.5 * rand()) * (1 - i / 11), 0.8, rand);
  }
  return tape(air(blend(span, [ring(base, carton(rand)), 1], [ring(base, plank(rand)), 0.5], [ring(sticks, stick(rand, 2300)), 0.45]), 0.1, seed), 0.6, 1.7, 6200);
};

/** La radio se apoya: dos patitas de goma y después las otras dos. El gabinete hueco retumba y la antena tintinea apenas. */
const radioDown = (rand: () => number, seed: number) => {
  const span = 0.5;
  const feet = seconds(span);
  const loose = seconds(span);
  touch(feet, 0.001, 2.1, 0.6, 0.3, rand);
  touch(feet, 0.026 + 0.012 * rand(), 2.6, 1, 0.3, rand);
  touch(feet, 0.058 + 0.01 * rand(), 1.8, 0.2, 0.4, rand);
  for (const at of [0.03, 0.047, 0.071]) touch(loose, at + 0.006 * rand(), 0.24, 0.3 + 0.3 * rand(), 0.6, rand);
  const cabinet: Mode[] = [168, 254, 372, 545, 810, 1240, 1820].map((f, i) => [f * (0.94 + 0.12 * rand()), i ? 0.9 / i ** 0.45 : 0.8, 7 + 4 * rand()]);
  const rod: Mode[] = [1480, 2630, 4100].map((f, i) => [f * (0.96 + 0.08 * rand()), 0.5 / (i + 1), 26 + 10 * rand()]);
  return tape(air(blend(span, [ring(feet, cabinet), 1], [ring(feet, plank(rand)), 0.6], [ring(loose, rod), 0.16]), 0.1, seed), 0.62, 1.6, 5200);
};

/** El mazo se apoya: papel apretado, sin eco propio. Se oye la tabla, el aire que sale de abajo y las cartas que se acomodan. */
const deckDown = (rand: () => number, seed: number) => {
  const span = 0.36;
  const base = seconds(span);
  const cards = seconds(span);
  touch(base, 0.001, 2.4, 0.4, 0.5, rand);
  touch(base, 0.017 + 0.006 * rand(), 3.1, 1, 0.5, rand);
  rub(cards, 0.004, 0.085, (k) => 1500 - 900 * k, (k) => (1 - k) ** 1.5 * 0.4, 0.28, rand);
  const paper: Mode[] = [520, 860, 1330, 2100, 3300].map((f, i) => [f * (0.9 + 0.2 * rand()), 0.7 / (1 + 0.3 * i), 2.2 + rand()]);
  const puff = breath(0.12, 240, 1900, (t) => Math.min(1, t * 160) * Math.exp(-t * 48), 0.4, rand);
  return tape(air(blend(span, [ring(base, plank(rand).filter(([f]) => f < 1100)), 1], [ring(base, paper), 0.5], [ring(cards, paper), 0.5], [puff, 1.2, 0.012]), 0.08, seed), 0.55, 1.6, 5000);
};

/** Vidrio prensado, grueso: pocos modos, altos y separados. Apoyado en la mesa se apaga enseguida: no es una copa. */
const glass = (rand: () => number, base: number, q: number): Mode[] =>
  [1, 1.62, 2.31, 3.08, 4.2].map((ratio, i) => [base * ratio * (0.97 + 0.06 * rand()), (0.5 + 0.5 * rand()) / (1 + 0.55 * i), q * (0.8 + 0.4 * rand())]);

/** Palito contra vidrio: un toque seco y claro, y la otra punta que cae después. */
const onGlass = (rand: () => number, seed: number) => {
  const span = 0.34;
  const force = seconds(span);
  let [t, f] = [0.001, 1];
  for (let i = 0; i < 4; i++) {
    touch(force, t, 0.2 + 0.1 * rand(), f, 0.6, rand);
    t += (0.03 + 0.022 * rand()) * 0.62 ** i;
    f *= 0.4 + 0.25 * rand();
  }
  return tape(air(blend(span, [ring(force, glass(rand, 1720, 34)), 1], [ring(force, stick(rand, 2100)), 1.1], [ring(force, plank(rand).filter(([f]) => f < 900)), 0.25]), 0.08, seed), 0.42, 1.5, 7200);
};

/** El cenicero se apoya: pesa, así que manda la tabla, con un tono de vidrio apagado. */
const glassDown = (rand: () => number, seed: number) => {
  const span = 0.42;
  const base = seconds(span);
  touch(base, 0.001, 0.7, 0.5, 0.4, rand);
  touch(base, 0.021 + 0.008 * rand(), 1, 1, 0.4, rand);
  touch(base, 0.041 + 0.006 * rand(), 0.6, 0.22, 0.5, rand);
  return tape(air(blend(span, [ring(base, plank(rand).filter(([f]) => f < 1500)), 1], [ring(base, glass(rand, 1180, 22)), 0.55]), 0.09, seed), 0.6, 1.6, 6000);
};

/** Un poroto seco: macizo y chiquito. No canta como el palito: hace un toque corto, opaco, casi sin cola. */
const pebble = (rand: () => number, base = 2300): Mode[] =>
  [1, 1.58, 2.24, 3.1].map((ratio, i) => [base * (0.86 + 0.28 * rand()) * ratio, 0.8 / (i + 1), 4.5 + 3 * rand()]);

/** Barro cocido: suena un poco, ronco, y se apaga porque está lleno. */
const pottery = (rand: () => number, q: number): Mode[] =>
  [1, 1.49, 2.27, 2.94, 3.86, 5.1].map((ratio, i) => [610 * ratio * (0.95 + 0.1 * rand()), (0.6 + 0.4 * rand()) / (1 + 0.4 * i), q * (0.8 + 0.4 * rand())]);

/** Cae, pica una o dos veces cada vez más seguido y se acuesta: pesa más que un fósforo, y la tabla se entera. */
const beanOnWood = (rand: () => number, seed: number) => {
  const span = 0.36;
  const force = seconds(span);
  touch(force, 0.001, 0.42 + 0.14 * rand(), 1, 0.45, rand);
  let [t, f, gap] = [0.001, 0.34, 0.03 + 0.012 * rand()];
  for (let i = 0; i < 3; i++) {
    t += gap;
    gap *= 0.55;
    touch(force, t, 0.4 + 0.2 * rand(), f, 0.5, rand);
    f *= 0.45;
  }
  return tape(air(blend(span, [ring(force, plank(rand)), 1.25], [ring(force, pebble(rand)), 1.3], [force, 0.22]), 0.1, seed), 0.8, 2, 6400);
};

const beanOnCloth = (rand: () => number, seed: number) => {
  const force = seconds(0.32);
  touch(force, 0.001, 2.4 + 0.8 * rand(), 1, 0.3, rand);
  touch(force, 0.021 + 0.008 * rand(), 3, 0.22, 0.3, rand);
  return tape(air(blend(0.32, [ring(force, plank(rand).filter(([f]) => f < 800)), 1], [ring(force, pebble(rand, 1500)), 0.35]), 0.07, seed), 0.68, 1.6, 3600);
};

const beanOnGlass = (rand: () => number, seed: number) => {
  const span = 0.34;
  const force = seconds(span);
  let [t, f] = [0.001, 1];
  for (let i = 0; i < 4; i++) {
    touch(force, t, 0.3 + 0.12 * rand(), f, 0.4, rand);
    t += (0.036 + 0.02 * rand()) * 0.6 ** i;
    f *= 0.4 + 0.2 * rand();
  }
  return tape(air(blend(span, [ring(force, glass(rand, 1480, 30)), 1.1], [ring(force, pebble(rand)), 0.8], [ring(force, plank(rand).filter(([f]) => f < 900)), 0.3]), 0.08, seed), 0.46, 1.5, 6800);
};

/** Dedos en la cazuela: los porotos ruedan unos sobre otros. Si `falls`, además cae uno encima. */
const stir = (rand: () => number, seed: number, falls: boolean) => {
  const span = 0.4;
  const beans = seconds(span);
  const wall = seconds(span);
  let t = falls ? 0.004 : 0.012;
  for (let i = 0, count = falls ? 5 : 9; i < count; i++) {
    const f = falls ? 0.9 * 0.6 ** i : (0.25 + 0.6 * rand() ** 2) * (1 - i / 12);
    touch(beans, t, 0.45 + 0.3 * rand(), f, 0.5, rand);
    if (rand() > 0.5) touch(wall, t + 0.002, 0.5, f * 0.6, 0.4, rand);
    t += falls ? 0.036 * 0.72 ** i + 0.01 * rand() : 0.008 + 0.022 * rand();
  }
  return tape(air(blend(span, [ring(beans, pebble(rand, 1900)), 1], [ring(beans, pebble(rand, 2600)), 0.6], [ring(wall, pottery(rand, 9)), 0.7]), 0.09, seed), falls ? 0.5 : 0.4, 1.6, 6200);
};

/** La cazuela se apoya: el barro ronco, la tabla abajo y los porotos que se acomodan. */
const bowlDown = (rand: () => number, seed: number) => {
  const span = 0.46;
  const base = seconds(span);
  const beans = seconds(span);
  touch(base, 0.001, 0.9, 0.5, 0.5, rand);
  touch(base, 0.022 + 0.008 * rand(), 1.3, 1, 0.5, rand);
  let t = 0.016;
  for (let i = 0; i < 10; i++) {
    t += 0.004 + 0.02 * rand();
    touch(beans, t, 0.45 + 0.3 * rand(), (0.2 + 0.45 * rand()) * (1 - i / 12), 0.5, rand);
  }
  return tape(air(blend(span, [ring(base, plank(rand).filter(([f]) => f < 1500)), 1], [ring(base, pottery(rand, 13)), 0.6], [ring(beans, pebble(rand, 2000)), 0.5]), 0.1, seed), 0.62, 1.6, 5600);
};

/** Tela que se arrastra sobre la tabla. */
const drag = (rand: () => number, seed: number) => {
  const span = 0.42;
  const wool = seconds(span);
  rub(wool, 0, 0.36, () => 3400, (k) => Math.sin(Math.PI * k) ** 0.8 * 0.3, 0.45, rand);
  const under = ring(wool, plank(rand).filter(([f]) => f < 1200));
  const sigh = breath(span, 320, 2100, (t) => Math.max(0, Math.sin(Math.PI * Math.min(1, t / 0.38))) ** 1.4, 0.5, rand);
  return tape(air(blend(span, [sigh, 1], [under, 0.5]), 0.05, seed), 0.17, 0.8, 3600);
};

/** Perilla de baquelita: dos chapitas que hacen tope dentro de una caja de plástico. */
const click = (rand: () => number, seed: number) => {
  const force = seconds(0.16);
  touch(force, 0.001, 0.26, 0.45, 0.4, rand);
  touch(force, 0.011 + 0.003 * rand(), 0.22, 1, 0.5, rand);
  touch(force, 0.0165 + 0.002 * rand(), 0.5, 0.2, 0.5, rand);
  const shell: Mode[] = [390, 640, 980, 1420, 2050, 2900, 3900].map((f, i) => [f * (0.94 + 0.12 * rand()), 0.5 + 0.12 * i, 7 + 4 * rand()]);
  return tape(air(blend(0.16, [ring(force, shell), 1], [force, 0.35]), 0.06, seed), 0.5, 1.8);
};

/** Raspa a los tirones contra el raspador, prende de golpe y queda respirando. */
function strike(): Float32Array {
  const rand = random(3);
  const span = 1.8;
  const scrape = seconds(span);
  rub(scrape, 0.004, 0.2, (k) => 1500 + 2600 * k, (k) => (0.25 + 0.75 * k) * Math.min(1, (1 - k) * 9), 0.22, rand);
  const box = ring(scrape, carton(rand));
  const wood = ring(scrape, stick(rand, 2300));
  // La mezcla prende con un soplido que arranca fuerte y se achica; abajo, el fuego que agarra el palito.
  const flare = breath(1.5, 700, 7400, (t) => Math.min(1, t * 38) * (0.95 * Math.exp(-t * 7) + 0.2 * Math.exp(-t * 2.2)), 0.55, rand);
  const roar = breath(1.6, 60, 420, (t) => Math.min(1, t * 16) * Math.exp(-t * 2.6), 0.9, rand);
  const spit = seconds(span);
  rub(spit, 0.2, 0.75, (k) => 90 * (1 - k) + 14, (k) => (1 - k) * 0.7, 0.3, rand);
  return tape(air(blend(span, [wood, 0.75], [box, 0.35], [scrape, 0.4], [flare, 9, 0.19], [roar, 4.5, 0.2], [ring(spit, stick(rand, 1700)), 0.4]), 0.07, 9), 0.6, 1.4, 6800);
}

/** Fuego chico: respira grave y, de a racimos, la madera se quiebra. Da la vuelta sin corte. */
function crackle(): Float32Array {
  const n = 7 * RATE;
  const rand = random(404);
  const cracks = seconds(7.6);
  let t = 0.05;
  while (t < 6.9) {
    // Un quiebre trae otros chicos atrás.
    const force = 0.12 + 0.88 * rand() ** 4;
    let at = t;
    for (let i = 0, count = 1 + Math.floor(rand() * 5 * force + rand() * 2); i < count && at < 6.95; i++) {
      touch(cracks, at, 0.1 + 0.2 * rand(), force * (i ? 0.2 + 0.5 * rand() : 1), 1, rand);
      at += 0.003 + 0.03 * rand() ** 2;
    }
    t += 0.03 + 0.34 * rand() ** 1.7;
  }
  const twig: Mode[] = [340, 720, 1180, 1900, 2850, 4100].map((f, i) => [f * (0.9 + 0.2 * rand()), 0.35 + 0.17 * i, 3.5 + 3 * rand()]);
  const bed = breath(7.6, 50, 460, () => 1, 1, rand);
  const whisper = breath(7.6, 900, 3800, () => 1, 1.4, rand);
  const long = blend(7.6, [ring(cracks, twig), 1], [cracks, 0.4], [bed, 1.1], [whisper, 0.22]);
  // Los últimos seis décimos se funden con el principio.
  const seam = 0.6 * RATE;
  const loop = long.slice(0, n);
  for (let i = 0; i < seam && n + i < long.length; i++) loop[i] = long[i] * Math.sqrt(i / seam) + long[n + i] * Math.sqrt(1 - i / seam);
  return soften(loop, 0.55);
}

/** Como la cinta, pero sin apagar el final: el bucle tiene que empalmar. */
function soften(x: Float32Array, level: number): Float32Array {
  let top = 1e-6;
  for (const v of x) top = Math.max(top, Math.abs(v));
  let low = 0;
  for (let i = x.length - 200; i < x.length; i++) low += 0.6 * (Math.tanh((x[i] / top) * 1.6) - low);
  return x.map((v) => (low += 0.6 * (Math.tanh((v / top) * 1.6) - low)) * (level / Math.tanh(1.6)));
}

/** La tapa se despega, corre por el alambre —un tictac apretado, agujero por agujero— y empuja el aire al pasar. */
const flip = (rand: () => number, seed: number) => {
  const span = 0.8;
  const card = seconds(span);
  const wire = seconds(span);
  touch(card, 0.004, 1.4, 0.5, 0.6, rand);
  rub(card, 0.004, 0.5, () => 700, (k) => Math.sin(Math.PI * Math.min(1, k * 1.25)) ** 1.5 * 0.2, 0.9, rand);
  rub(wire, 0.05, 0.42, (k) => 90 + 130 * Math.sin(Math.PI * k), (k) => Math.sin(Math.PI * k) * 0.35, 0.22, rand);
  const paper: Mode[] = [310, 520, 840, 1290, 2050, 3100].map((f, i) => [f * (0.9 + 0.2 * rand()), 0.9 / (1 + 0.25 * i), 2.6 + 1.4 * rand()]);
  const coil: Mode[] = [2350, 3700, 5200].map((f, i) => [f * (0.94 + 0.12 * rand()), 0.5 / (i + 1), 12 + 6 * rand()]);
  const gust = breath(0.62, 180, 2100, (t) => Math.sin(Math.PI * Math.min(1, t / 0.6)) ** 2, 0.5, rand);
  return tape(air(blend(span, [ring(card, paper), 1], [ring(wire, coil), 0.22], [gust, 1.5, 0.02]), 0.08, seed), 0.42, 1.4, 5600);
};

export function renderEffects(): EffectBank {
  return {
    hit: { madera: several(8, onWood), bombo: several(4, onRim), suave: several(6, onCloth) },
    skin: several(4, onSkin),
    take: several(6, (rand, seed) => rummage(rand, seed, false)),
    back: several(6, (rand, seed) => rummage(rand, seed, true)),
    box: several(4, setDown),
    radio: several(3, radioDown),
    deck: several(3, deckDown),
    clink: several(5, onGlass),
    ashtray: several(3, glassDown),
    bean: {
      wood: several(8, beanOnWood),
      cloth: several(6, beanOnCloth),
      glass: several(5, beanOnGlass),
      take: several(5, (rand, seed) => stir(rand, seed, false)),
      back: several(5, (rand, seed) => stir(rand, seed, true)),
      bowl: several(3, bowlDown),
    },
    cloth: several(3, drag),
    page: several(2, flip),
    knob: several(3, click),
    strike: strike(),
    crackle: crackle(),
  };
}
