// Cámara orbital con resortes. En juego encuadra el tablero dentro del espacio que dejan los paneles.

import type { RoomId } from "../app/settings.ts";
import type { Rect } from "./layout.ts";
import { Spring, add, clamp, cross, dot, lookAt, mul, normalize, perspective, scale, sub, type M4, type V3 } from "./math.ts";
import { Orbit } from "./orbit.ts";

export interface Shot {
  target: V3;
  azimuth: number;
  elevation: number;
  distance: number;
  fov: number;
}

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const DEG = Math.PI / 180;

/** Recepción: a la altura de la mesa, con la caja abajo al medio y el bar atrás. */
export function lobbyShot(aspect: number, inset: number, zoom = 1): Shot {
  // Con el panel abierto, la caja se corre al centro de lo que queda libre.
  const distance = (27 + clamp(1.25 - aspect) * 9) / zoom;
  const fov = 30 * DEG;
  return { target: [inset * distance * Math.tan(fov / 2) * aspect, 5.7 / zoom, 0.2], azimuth: 0, elevation: 13 * DEG, distance, fov };
}

/** El living entero, como se lo ve sentado a la mesa: la chimenea al medio y las dos ventanas. Con el teléfono parado, la chimenea arriba. */
export function livingShot(aspect: number, inset: number, zoom = 1): Shot {
  const tall = clamp((1.3 - aspect) / 0.8);
  const fov = (46 + 18 * tall) * DEG;
  const distance = (29 + 13 * tall) / zoom;
  return { target: [inset * distance * Math.tan(fov / 2) * aspect, 9 + tall, 0], azimuth: 0, elevation: 0.055 + 0.125 * tall, distance, fov };
}

/** El encuadre del menú en cada ambiente. */
export const menuShot = (room: RoomId, aspect: number, inset: number, zoom = 1): Shot => (room === "bar" ? lobbyShot : livingShot)(aspect, inset, zoom);

export class Camera {
  /** Lo que la persona giró la escena, por encima del encuadre. */
  readonly orbit = new Orbit();
  readonly tx = new Spring(0, 0.95);
  readonly ty = new Spring(0, 0.95);
  readonly tz = new Spring(0, 0.95);
  readonly azimuth = new Spring(0, 0.95);
  readonly elevation = new Spring(1, 0.95);
  readonly distance = new Spring(30, 0.95);
  readonly fov = new Spring(30 * DEG, 0.95);
  /** Paralaje: la cámara acompaña apenas al puntero, para que se note el volumen. */
  readonly swayX = new Spring(0, 0.8);
  readonly swayY = new Spring(0, 0.8);
  eye: V3 = [0, 30, 0];
  up: V3 = [0, 1, 0];
  right: V3 = [1, 0, 0];
  forward: V3 = [0, 0, -1];
  viewProj: M4 = new Float32Array(16);
  aspect = 1.6;

  /**
   * `trip`: 1 de la recepción a la mesa de juego, −1 de vuelta. De ida primero sube y después se aleja; de vuelta se
   * acerca desde arriba y recién ahí baja. Así pasa por encima de la mesa, sin irse para atrás ni al ras.
   */
  to(shot: Shot, response: number, trip: 1 | 0 | -1 = 0): void {
    this.tx.target = shot.target[0];
    this.ty.target = shot.target[1];
    this.tz.target = shot.target[2];
    this.azimuth.target = shot.azimuth;
    this.elevation.target = shot.elevation;
    this.distance.target = shot.distance;
    this.fov.target = shot.fov;
    for (const s of this.#main) {
      s.response = response;
      if (response === 0) s.snap(s.target);
    }
    if (!trip) return;
    this.elevation.response *= trip > 0 ? 0.82 : 1.12;
    for (const s of [this.distance, this.fov]) s.response *= trip > 0 ? 1.1 : 0.84;
  }

  get #main(): Spring[] {
    return [this.tx, this.ty, this.tz, this.azimuth, this.elevation, this.distance, this.fov];
  }

  step(dt: number): boolean {
    const springs = [...this.#main, this.swayX, this.swayY];
    for (const s of springs) if (s.response > 0) s.step(dt);
    const turning = this.orbit.step(dt);
    this.update();
    return springs.some((s) => !s.settled(4e-4)) || turning;
  }

  update(): void {
    const target: V3 = [this.tx.value, this.ty.value, this.tz.value];
    const a = this.azimuth.value + this.swayX.value + this.orbit.x.value;
    const e = clamp(this.elevation.value + this.swayY.value + this.orbit.y.value, 0.03, 1.5);
    const d = this.distance.value * Math.exp(-this.orbit.zoom.value);
    this.eye = add(target, [Math.sin(a) * Math.cos(e) * d, Math.sin(e) * d, Math.cos(a) * Math.cos(e) * d]);
    this.forward = normalize(sub(target, this.eye));
    this.right = normalize(cross(this.forward, [0, 1, 0]));
    this.up = cross(this.right, this.forward);
    this.viewProj = mul(perspective(this.fov.value, this.aspect, 1, 420), lookAt(this.eye, target));
  }

  /** Hacia dónde mira un punto de la pantalla (en −1…1). */
  ray(nx: number, ny: number): V3 {
    const t = Math.tan(this.fov.value / 2);
    return normalize(add(this.forward, add(scale(this.right, nx * t * this.aspect), scale(this.up, ny * t))));
  }

  /** Dónde corta el plano y = `height` el rayo que pasa por el punto de pantalla (en −1…1). */
  onPlane(nx: number, ny: number, height: number): V3 {
    const dir = this.ray(nx, ny);
    const k = dir[1] < -1e-3 ? (height - this.eye[1]) / dir[1] : 200;
    return add(this.eye, scale(dir, k));
  }

  /** Lo mismo contra una pared de frente, en z = `depth`. */
  onWall(nx: number, ny: number, depth: number): V3 {
    const dir = this.ray(nx, ny);
    return add(this.eye, scale(dir, dir[2] < -1e-3 ? (depth - this.eye[2]) / dir[2] : 200));
  }
}

/** De frente a la pared: la distancia justa para que algo de ese medio ancho y medio alto entre en el espacio libre. */
export function wallShot([x, y, z]: V3, [hx, hy]: readonly [number, number], width: number, height: number, { top, right, bottom, left }: Insets): Shot {
  const fov = 30 * DEG;
  // Píxeles por centímetro.
  const unit = Math.max(1, Math.min((width - left - right) / (2 * hx), (height - top - bottom) / (2 * hy)));
  const target: V3 = [x - (left - right) / 2 / unit, y + (top - bottom) / 2 / unit, z];
  return { target, azimuth: 0, elevation: 0.06, distance: height / unit / (2 * Math.tan(fov / 2)), fov };
}

/** Encuadre del tablero: la distancia justa para que `area` entre en el espacio libre. */
export function boardShot(area: Rect, width: number, height: number, insets: Insets): Shot {
  const fov = 27 * DEG;
  const elevation = 66 * DEG;
  const aspect = width / height;
  const t = Math.tan(fov / 2);
  const free = {
    x0: (insets.left / width) * 2 - 1,
    x1: 1 - (insets.right / width) * 2,
    y0: (insets.bottom / height) * 2 - 1,
    y1: 1 - (insets.top / height) * 2,
  };
  const forward: V3 = [0, -Math.sin(elevation), -Math.cos(elevation)];
  const up: V3 = [0, Math.cos(elevation), -Math.sin(elevation)];
  let distance = 40;
  let target: V3 = [(area.x0 + area.x1) / 2, 0, (area.z0 + area.z1) / 2];
  for (let i = 0; i < 24; i++) {
    const eye = sub(target, scale(forward, distance));
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const x of [area.x0, area.x1])
      for (const z of [area.z0, area.z1]) {
        const v = sub([x, 0, z], eye);
        const depth = dot(v, forward);
        const px = v[0] / (depth * t * aspect);
        const py = dot(v, up) / (depth * t);
        x0 = Math.min(x0, px);
        x1 = Math.max(x1, px);
        y0 = Math.min(y0, py);
        y1 = Math.max(y1, py);
      }
    distance *= Math.max((x1 - x0) / (free.x1 - free.x0), (y1 - y0) / (free.y1 - free.y0)) ** 0.8;
    const ex = (x0 + x1) / 2 - (free.x0 + free.x1) / 2;
    const ey = (y0 + y1) / 2 - (free.y0 + free.y1) / 2;
    target = [target[0] + ex * distance * t * aspect * 0.9, 0, target[2] - (ey * distance * t * 0.9) / Math.sin(elevation)];
  }
  return { target, azimuth: 0, elevation, distance, fov };
}
