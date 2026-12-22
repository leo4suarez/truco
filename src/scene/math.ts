// Matemática mínima de la escena. Matrices por columnas, profundidad 0–1 (WebGPU).
// Ejes: x a la derecha, y hacia arriba, z hacia quien mira. La mesa está en y = 0.

export type V3 = [number, number, number];
export type Quat = [number, number, number, number];
export type M4 = Float32Array<ArrayBuffer>;

export const TAU = Math.PI * 2;
export const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const easeOut = (t: number) => 1 - (1 - clamp(t)) ** 3;

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const normalize = (a: V3): V3 => scale(a, 1 / (Math.hypot(...a) || 1));

export function mulQ(a: Quat, b: Quat): Quat {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

export function rotate(q: Quat, v: V3): V3 {
  const u: V3 = [q[0], q[1], q[2]];
  const t = scale(cross(u, v), 2);
  return add(add(v, scale(t, q[3])), cross(u, t));
}

/** yaw alrededor de Y, después pitch alrededor de Z, después roll sobre el propio eje X. */
export function euler(yaw: number, pitch: number, roll: number): Quat {
  const y: Quat = [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)];
  const z: Quat = [0, 0, Math.sin(pitch / 2), Math.cos(pitch / 2)];
  const x: Quat = [Math.sin(roll / 2), 0, 0, Math.cos(roll / 2)];
  return mulQ(mulQ(y, z), x);
}

export function mul(a: M4, b: M4): M4 {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      out[c * 4 + r] = s;
    }
  return out;
}

export function compose(p: V3, q: Quat, s = 1): M4 {
  const x = scale(rotate(q, [1, 0, 0]), s);
  const y = scale(rotate(q, [0, 1, 0]), s);
  const z = scale(rotate(q, [0, 0, 1]), s);
  return new Float32Array([...x, 0, ...y, 0, ...z, 0, ...p, 1]);
}

/** Vuelta alrededor del eje X. */
export const turnX = (angle: number): Quat => [Math.sin(angle / 2), 0, 0, Math.cos(angle / 2)];

/** Entre dos giros, por el camino corto. */
export function slerp(a: Quat, b: Quat, k: number): Quat {
  const near = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const angle = Math.acos(Math.min(1, Math.abs(near)));
  const [p, q] = angle < 1e-3 ? [1 - k, k] : [Math.sin((1 - k) * angle) / Math.sin(angle), Math.sin(k * angle) / Math.sin(angle)];
  const to = near < 0 ? -q : q;
  const mixed = a.map((v, i) => v * p + b[i] * to);
  const size = Math.hypot(...mixed) || 1;
  return mixed.map((v) => v / size) as Quat;
}

/** A qué distancia el rayo entra en una caja girada, o infinito. */
export function hitBox(from: V3, dir: V3, pos: V3, quat: Quat, min: V3, max: V3): number {
  const back: Quat = [-quat[0], -quat[1], -quat[2], quat[3]];
  const [o, d] = [rotate(back, sub(from, pos)), rotate(back, dir)];
  let [near, far] = [0, Infinity];
  for (let i = 0; i < 3; i++) {
    const [a, b] = [(min[i] - o[i]) / d[i], (max[i] - o[i]) / d[i]];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  return near <= far ? near : Infinity;
}

/** Las ocho puntas de una caja girada. */
export function corners(pos: V3, quat: Quat, min: V3, max: V3): V3[] {
  return [0, 1, 2, 3, 4, 5, 6, 7].map((k) => add(pos, rotate(quat, [k & 1 ? max[0] : min[0], k & 2 ? max[1] : min[1], k & 4 ? max[2] : min[2]])));
}

export function lookAt(eye: V3, target: V3, up: V3 = [0, 1, 0]): M4 {
  const z = normalize(sub(eye, target));
  const x = normalize(cross(up, z));
  const y = cross(z, x);
  return new Float32Array([
    x[0], y[0], z[0], 0,
    x[1], y[1], z[1], 0,
    x[2], y[2], z[2], 0,
    -dot(x, eye), -dot(y, eye), -dot(z, eye), 1,
  ]);
}

export function perspective(fov: number, aspect: number, near: number, far: number): M4 {
  const f = 1 / Math.tan(fov / 2);
  const out = new Float32Array(16);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = far / (near - far);
  out[11] = -1;
  out[14] = (near * far) / (near - far);
  return out;
}

export function ortho(l: number, r: number, b: number, t: number, near: number, far: number): M4 {
  return new Float32Array([
    2 / (r - l), 0, 0, 0,
    0, 2 / (t - b), 0, 0,
    0, 0, 1 / (near - far), 0,
    (l + r) / (l - r), (b + t) / (b - t), near / (near - far), 1,
  ]);
}

/** Resorte con los dos números de Apple: respuesta en segundos y amortiguación (1 = sin rebote). */
export class Spring {
  value: number;
  velocity = 0;
  target: number;
  response: number;
  damping: number;

  constructor(value: number, response = 0.35, damping = 1) {
    this.response = response;
    this.damping = damping;
    this.value = value;
    this.target = value;
  }

  snap(value: number): void {
    this.value = this.target = value;
    this.velocity = 0;
  }

  step(dt: number): void {
    const w = TAU / this.response;
    // Pasos cortos: estable aunque un cuadro se demore.
    const n = Math.max(1, Math.ceil(dt / 0.004));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.velocity += (w * w * (this.target - this.value) - 2 * this.damping * w * this.velocity) * h;
      this.value += this.velocity * h;
    }
  }

  settled(eps = 1e-3): boolean {
    return Math.abs(this.target - this.value) < eps && Math.abs(this.velocity) < eps * 10;
  }
}

/** Azar repetible: el mismo fósforo cae siempre con la misma imperfección. */
export function seeded(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** El ángulo equivalente a `to` más cercano a `from`: gira por el camino corto. */
export function nearestAngle(from: number, to: number, period = TAU): number {
  return to + Math.round((from - to) / period) * period;
}
