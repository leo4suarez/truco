import { FRAMES, FRAME_WALL, PENNANTS, WALL, lowest, type FrameId } from "../scene/wall.ts";
import type { ClubId } from "../scene/pennants.ts";
import type { RoomId } from "./settings.ts";

export type Point = [number, number];

/** Un comentario pinchado en la escena, con lo necesario para entenderlo después sin tenerla delante. */
export interface Note {
  id: string;
  text: string;
  screen: "recepcion" | "partida";
  room: RoomId;
  /** Lo que tiene más cerca: "el banderín de Boca", "la puerta". */
  near: string;
  /** Lugar en la escena 3D. */
  point: [number, number, number];
  /** Dónde se hizo clic, de 0 a 1 en cada eje, y el tamaño de la ventana. */
  at: Point;
  window: Point;
  created: string;
}

/** Cómo está puesta la recepción de un ambiente. En Saladillo no hay banderines ni cuadros para mover. */
export interface Arrangement {
  /** En el bar, la luz ambiente y las bombillas de la pared; en Saladillo, la del día y la cálida de la casa. */
  light: { ambient: number; lamps: number };
  /** Sólo los que se movieron. */
  pennants: Partial<Record<ClubId, Point>>;
  frames: Partial<Record<FrameId, Point>>;
  /** La mesa: cuánto se corrieron la radio, la caja y la libreta, y el tamaño de ella. */
  desk: { radio: Point; box: Point; pad: Point; page: number };
}

/** Lo de afuera es la computadora; el teléfono parado, donde entra otra porción de la pared, lleva lo suyo. */
interface Place extends Arrangement {
  /** `null` hasta que se lo acomoda: mientras tanto, la pared y las luces son las de la computadora. */
  phone: Arrangement | null;
}

/** Lo de afuera es el bar, que estuvo primero. */
export interface SceneEdits extends Place {
  saladillo: Place;
  /** Cuánto se corrió cada listón de la partida desde su lugar. */
  ribbons: [Point, Point];
  notes: Note[];
}

export const MAX_LIGHT = 2;
export const RIBBON_REACH = { x: 7, z0: -1.6, z1: 7 };
/** Más chica no se lee; más grande no entra en la pantalla. En el living del teléfono arranca chica, para dejar ver la chimenea: puede crecer más. */
const PAGE_SIZE = { min: 0.7, max: 1.2, phone: 1.1, living: 1.9 };
export const pageRange = (room: RoomId, onPhone: boolean): Point => [PAGE_SIZE.min, onPhone ? (room === "bar" ? PAGE_SIZE.phone : PAGE_SIZE.living) : PAGE_SIZE.max];
const DESK_REACH = 80;
export const MAX_NOTE = 600;

/** La luz de fábrica: Saladillo es de día, con la casa apagada. */
export const factoryLight = (room: RoomId): Arrangement["light"] => ({ ambient: 1, lamps: room === "bar" ? 1 : 0 });
const asBuilt = (room: RoomId): Place => ({ light: factoryLight(room), pennants: {}, frames: {}, desk: { radio: [0, 0], box: [0, 0], pad: [0, 0], page: 1 }, phone: null });
export const untouched = (): SceneEdits => ({ ...asBuilt("bar"), saladillo: asBuilt("saladillo"), ribbons: [[0, 0], [0, 0]], notes: [] });

const placeOf = (value: SceneEdits, room: RoomId): Place => (room === "bar" ? value : value.saladillo);

/** Cómo va la recepción de ese ambiente en esa pantalla. */
export function arrangement(value: SceneEdits, onPhone: boolean, room: RoomId = "bar"): Arrangement {
  const { light, pennants, frames, desk, phone } = placeOf(value, room);
  if (!onPhone) return { light, pennants, frames, desk };
  return phone ?? { light, pennants, frames, desk: asBuilt(room).desk };
}

const inPlace = (value: SceneEdits, room: RoomId, patch: Partial<Place>): Partial<SceneEdits> =>
  room === "bar" ? patch : { saladillo: { ...value.saladillo, ...patch } };

/** Un cambio en esa pantalla. El primero en el teléfono se lleva una copia de todo: desde ahí ya no sigue a la computadora. */
export const rearranged = (value: SceneEdits, onPhone: boolean, patch: Partial<Arrangement>, room: RoomId = "bar"): Partial<SceneEdits> =>
  inPlace(value, room, onPhone ? { phone: { ...arrangement(value, true, room), ...patch } } : patch);

/** Lo de ese ambiente en esa pantalla como está en `from`, sin tocar nada más de `value`. */
export function restored(value: SceneEdits, from: SceneEdits, onPhone: boolean, room: RoomId): Partial<SceneEdits> {
  const { phone, light, pennants, frames, desk } = placeOf(from, room);
  return inPlace(value, room, onPhone ? { phone } : { light, pennants, frames, desk });
}

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});
const within = (value: unknown, low: number, high: number, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.round(Math.min(high, Math.max(low, value)) * 100) / 100 : fallback;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const words = (value: unknown, limit: number): string => (typeof value === "string" ? value.trim().slice(0, limit) : "");

function parseArrangement(from: Record<string, unknown>, room: RoomId, onPhone: boolean): Arrangement {
  const light = record(from.light);
  const factory = factoryLight(room);
  const pennants: Arrangement["pennants"] = {};
  for (const { id, x, y } of PENNANTS) {
    const at = list(record(from.pennants)[id]);
    if (at.length === 2) pennants[id] = [within(at[0], WALL.x0, WALL.x1, x), within(at[1], WALL.y0, WALL.y1, y)];
  }
  const frames: Arrangement["frames"] = {};
  for (const frame of FRAMES) {
    const { id, x, y } = frame;
    const saved = record(from.frames);
    // La camiseta ocupa el lugar que tenía el afiche de la milonga.
    const at = list(saved[id] ?? (id === "camiseta" ? saved.milonga : undefined));
    if (at.length === 2) frames[id] = [within(at[0], FRAME_WALL.x0, FRAME_WALL.x1, x), within(at[1], lowest(frame), FRAME_WALL.y1, y)];
  }
  const desk = record(from.desk);
  const moved = (value: unknown): Point => {
    const [x, z] = list(value);
    return [within(x, -DESK_REACH, DESK_REACH, 0), within(z, -DESK_REACH, DESK_REACH, 0)];
  };
  return {
    light: { ambient: within(light.ambient, 0, MAX_LIGHT, factory.ambient), lamps: within(light.lamps, 0, MAX_LIGHT, factory.lamps) },
    pennants,
    frames,
    desk: { radio: moved(desk.radio), box: moved(desk.box), pad: moved(desk.pad), page: within(desk.page, PAGE_SIZE.min, Math.max(PAGE_SIZE.max, pageRange(room, onPhone)[1]), 1) },
  };
}

const parsePlace = (from: Record<string, unknown>, room: RoomId): Place => ({
  ...parseArrangement(from, room, false),
  phone: from.phone && typeof from.phone === "object" ? parseArrangement(record(from.phone), room, true) : null,
});

/** Lee lo guardado sin confiar en que esté completo ni en rango. */
export function parseEdits(raw: unknown): SceneEdits {
  const from = record(raw);
  const ribbon = (side: number): Point => {
    const [x, z] = list(list(from.ribbons)[side]);
    return [within(x, -RIBBON_REACH.x, RIBBON_REACH.x, 0), within(z, RIBBON_REACH.z0, RIBBON_REACH.z1, 0)];
  };
  const notes = list(from.notes).slice(0, 200).flatMap((entry): Note[] => {
    const n = record(entry);
    const text = words(n.text, MAX_NOTE);
    if (!text) return [];
    const [x, y, z] = list(n.point);
    const [px, py] = list(n.at);
    const [w, h] = list(n.window);
    return [{
      id: words(n.id, 60) || `${words(n.created, 40)}-${text.length}`,
      text,
      screen: n.screen === "partida" ? "partida" : "recepcion",
      room: n.room === "saladillo" ? "saladillo" : "bar",
      near: words(n.near, 80),
      point: [within(x, -200, 200, 0), within(y, -200, 200, 0), within(z, -200, 200, 0)],
      at: [within(px, 0, 1, 0.5), within(py, 0, 1, 0.5)],
      window: [within(w, 0, 1e5, 0), within(h, 0, 1e5, 0)],
      created: words(n.created, 40),
    }];
  });
  return {
    ...parsePlace(from, "bar"),
    saladillo: parsePlace(record(from.saladillo), "saladillo"),
    ribbons: [ribbon(0), ribbon(1)],
    notes,
  };
}

const URL = "./escena.json";
const KEY = "truco:escena:v1";

export type SaveState = "saved" | "saving" | "failed";

/**
 * Los cambios de la escena. Con `npm run dev` van al archivo `escena.json` del proyecto, para que
 * la próxima sesión los lea; en la versión publicada, que no puede escribirlo, a este navegador.
 */
export class SceneStore {
  value: SceneEdits = untouched();
  state: SaveState = "saved";
  readonly inProject: boolean;
  #listeners = new Set<(value: SceneEdits) => void>();
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** El archivo existe pero no se pudo leer: mejor no pisarlo. */
  #unreadable = false;

  constructor(inProject: boolean) {
    this.inProject = inProject;
  }

  onChange(listener: (value: SceneEdits) => void): void {
    this.#listeners.add(listener);
  }

  /** Se vuelve a leer cada vez que se abre el editor: el archivo pudo cambiar por afuera. */
  async load(): Promise<void> {
    if (this.#timer !== undefined) return;
    let raw: unknown = {};
    try {
      const response = await fetch(URL, { cache: "no-store" });
      this.#unreadable = this.inProject && !response.ok;
      if (response.ok) raw = await response.json();
    } catch {
      this.#unreadable = this.inProject;
    }
    if (!this.inProject) {
      try {
        raw = { ...record(raw), ...record(JSON.parse(localStorage.getItem(KEY) ?? "{}")) };
      } catch { /* Lo guardado no se entiende: queda lo publicado. */ }
    }
    this.value = parseEdits(raw);
    this.state = this.#unreadable ? "failed" : "saved";
    this.#tell();
  }

  set(patch: Partial<SceneEdits>): void {
    this.value = { ...this.value, ...patch };
    this.state = "saving";
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.flush(), 300);
    this.#tell();
  }

  async flush(): Promise<void> {
    if (this.#timer === undefined) return;
    clearTimeout(this.#timer);
    this.#timer = undefined;
    const sent = this.value;
    let ok = false;
    try {
      const body = JSON.stringify(sent);
      if (!this.inProject) {
        localStorage.setItem(KEY, body);
        ok = true;
      } else if (!this.#unreadable) ok = (await fetch(URL, { method: "PUT", headers: { "content-type": "application/json" }, body, keepalive: true })).ok;
    } catch { /* Se avisa en el panel. */ }
    if (this.value !== sent) return;
    this.state = ok ? "saved" : "failed";
    this.#tell();
  }

  #tell(): void {
    for (const listener of this.#listeners) listener(this.value);
  }
}
