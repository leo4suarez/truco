import type { BoardView, Side } from "./rules.ts";

export const ROOM_IDS = ["bar", "saladillo"] as const;
/** Dónde está la mesa: el bar, o el living de la casa de Saladillo. */
export type RoomId = (typeof ROOM_IDS)[number];
export type TableId = "nogal" | "rustica" | "nogal-mantel" | "mantel" | "pano" | "cuero";
/** En el orden en que se ofrecen. */
export const BOX_IDS = ["patitos", "fragata", "ranchera", "parana", "rey", "condor", "diablo", "gallo", "yaguarete", "felice", "estrellas", "labrador"] as const;
export type BoxId = (typeof BOX_IDS)[number];
/** Color de la punta, que también es el del fuego. */
export const HEAD_IDS = ["original", "rojo", "amarillo", "verde", "celeste", "azul", "violeta", "rosa"] as const;
export type HeadId = (typeof HEAD_IDS)[number];
export type BoxMode = "lados" | "centro";
export const COUNTER_IDS = ["fosforos", "porotos"] as const;
/** Con qué se anota. */
export type CounterId = (typeof COUNTER_IDS)[number];
export type SoundPack = "madera" | "bombo" | "suave";

/** Con qué anota cada equipo. */
export interface Kit {
  box: BoxId;
  head: HeadId;
}

export const DECK_IDS = ["rojo", "verde"] as const;
export type DeckId = (typeof DECK_IDS)[number];
/** El mazo con que se juega: el color del dorso, que es el de la caja, y si está guardado en ella o suelto. */
export interface Deck {
  color: DeckId;
  cased: boolean;
}

/** La tapa de la libreta. */
export const PAD_IDS = ["fileteado", "almacenero", "gloria", "sol"] as const;
export type PadId = (typeof PAD_IDS)[number];

/** Cuánto se arrastró cada una de las tres telas del mantel corrido, en centímetros, y cuánto giró. En la partida y en el menú van por separado. */
export type Pulls = readonly (readonly [x: number, z: number, turn: number])[];
export type ClothPlace = "partida" | "menu";
export const AT_HOME: Pulls = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
/** Las telas que se sacaron de la mesa. Vuelven al elegir de nuevo esa mesa, o acomodando todo. */
export type Bare = Readonly<Record<ClothPlace, readonly number[]>>;
const ALL_LAID: Bare = { partida: [], menu: [] };

/** Cuánto se corrió y cuánto giró cada cosa de la partida desde su lugar: las tres cajas, la radio, el mazo, el cenicero y la cazuela, en ese orden. Cada disposición de la mesa lleva la suya: "lados-15", "centro-30", "cazuela-30"… */
export type Move = readonly [x: number, z: number, turn: number];
export type Moves = Readonly<Record<string, readonly Move[]>>;
export const MOVABLE = 7;

export interface Settings {
  room: RoomId;
  table: TableId;
  /** La mesa que se dejó puesta en cada ambiente: al volver está la misma. */
  kept: Readonly<Record<RoomId, TableId>>;
  cloth: Readonly<Record<ClothPlace, Pulls>>;
  bare: Bare;
  moved: Moves;
  counter: CounterId;
  kits: readonly [Kit, Kit];
  deck: Deck;
  pad: PadId;
  boxMode: BoxMode;
  view: BoardView;
  /** 1 es la mesa justa a la pantalla; más grande, más cerca. */
  zoom: number;
  /** Grano de película sobre la escena, de 0 a 1. */
  grain: number;
  sound: boolean;
  soundPack: SoundPack;
  music: boolean;
  musicVolume: number;
}

export const ZOOM = { min: 0.7, max: 1.5 };

export const DEFAULTS: Settings = {
  room: "bar",
  table: "nogal",
  kept: { bar: "nogal", saladillo: "cuero" },
  cloth: { partida: AT_HOME, menu: AT_HOME },
  bare: ALL_LAID,
  moved: {},
  counter: "fosforos",
  kits: [{ box: "fragata", head: "original" }, { box: "fragata", head: "original" }],
  deck: { color: "rojo", cased: false },
  pad: "fileteado",
  boxMode: "lados",
  view: 15,
  zoom: 0.8,
  grain: 0.2,
  sound: true,
  soundPack: "madera",
  music: true,
  musicVolume: 0.6,
};

/** De fábrica en el teléfono: los 30 puntos a la vista, que a lo alto entran; la mesa más cerca, y menos grano, que en una pantalla chica se nota más. */
export const PHONE_DEFAULTS: Settings = { ...DEFAULTS, view: 30, zoom: 1.15, grain: 0.1 };

const KEY = "truco:estetica:v2";
const OLD_KEY = "truco:estetica:v1";

const known = <T extends string>(ids: readonly T[], id: unknown, fallback: T): T => (ids.includes(id as T) ? (id as T) : fallback);

function kit(from: Partial<Kit> | undefined): Kit {
  const base = DEFAULTS.kits[0];
  return { box: known(BOX_IDS, from?.box, base.box), head: known(HEAD_IDS, from?.head, base.head) };
}

function pulls(from: unknown): Pulls {
  const list = Array.isArray(from) ? from : [];
  // Las guardadas antes de que se pudieran girar tienen dos números.
  return AT_HOME.map((home, i) => (Array.isArray(list[i]) && list[i].length > 1 && list[i].every(Number.isFinite) ? [list[i][0], list[i][1], list[i][2] ?? 0] : home) as [number, number, number]);
}

const taken = (from: unknown): readonly number[] => (Array.isArray(from) ? AT_HOME.map((_, i) => i).filter((i) => from.includes(i)) : []);

/** La caja del menú se mueve editando la escena: lo que haya quedado de cuando se la arrastraba no cuenta. */
function moves(from: unknown): Moves {
  // Las guardadas antes de que se pudieran girar tienen dos números.
  const move = (at: unknown): Move => (Array.isArray(at) && at.length > 1 && at.every(Number.isFinite) ? [at[0], at[1], at[2] ?? 0] : [0, 0, 0]);
  return Object.fromEntries(Object.entries(from && typeof from === "object" ? from : {}).filter(([place, list]) => place !== "menu" && Array.isArray(list)).map(([place, list]) => [place, (list as unknown[]).slice(0, MOVABLE).map(move)]));
}

/** Lo que la persona eligió, venga de la versión que venga. */
function chosen(): Partial<Settings> {
  try {
    const saved = localStorage.getItem(KEY);
    // La primera versión guardaba todo junto: de ahí, zoom y grano toman el valor nuevo.
    const { zoom, grain, ...old } = JSON.parse(saved ?? localStorage.getItem(OLD_KEY) ?? "{}");
    // Antes la caja era la misma para los dos, y también se elegía la madera del fósforo: eso ya no cuenta.
    const { box, match, kits = box ? [{ box }, { box }] : undefined, deck, pad, cloth, bare, moved, room, kept, counter, ...rest } = old;
    return { ...rest, ...(deck && { deck: { color: known(DECK_IDS, deck.color, DEFAULTS.deck.color), cased: deck.cased === true } }), ...(pad && { pad: known(PAD_IDS, pad, DEFAULTS.pad) }), ...(counter && { counter: known(COUNTER_IDS, counter, DEFAULTS.counter) }), ...(room && { room: known(ROOM_IDS, room, DEFAULTS.room) }), ...(kept && { kept: { ...DEFAULTS.kept, ...kept } }), ...(cloth && { cloth: { partida: pulls(cloth.partida), menu: pulls(cloth.menu) } }), ...(bare && { bare: { partida: taken(bare.partida), menu: taken(bare.menu) } }), ...(moved && { moved: moves(moved) }), ...(kits && { kits: [kit(kits[0]), kit(kits[1])] }), ...(saved && zoom !== undefined && { zoom }), ...(saved && grain !== undefined && { grain }) };
  } catch {
    return {};
  }
}

export class SettingsStore {
  /** Lo que vale todo lo que la persona no tocó en este aparato. */
  readonly factory: Settings;
  #chosen = chosen();
  #value: Settings;
  #listeners = new Set<(value: Settings, changed: keyof Settings) => void>();

  constructor(factory: Settings = DEFAULTS) {
    this.factory = factory;
    this.#value = { ...factory, ...this.#chosen };
  }

  get value(): Readonly<Settings> {
    return this.#value;
  }

  set<K extends keyof Settings>(key: K, value: Settings[K]): void {
    if (this.#value[key] === value) return;
    this.#save({ [key]: value }, key);
  }

  #save(patch: Partial<Settings>, changed: keyof Settings): void {
    this.#value = { ...this.#value, ...patch };
    this.#chosen = { ...this.#chosen, ...patch };
    try {
      localStorage.setItem(KEY, JSON.stringify(this.#chosen));
    } catch {
      /* sin almacenamiento, dura lo que dure la pestaña */
    }
    for (const listener of this.#listeners) listener(this.#value, changed);
  }

  /** Cambia una parte del juego de un equipo. */
  dress(side: Side, part: Partial<Kit>): void {
    const [a, b] = this.#value.kits;
    this.set("kits", side === 0 ? [{ ...a, ...part }, b] : [a, { ...b, ...part }]);
  }

  /** Dónde quedó una tela después de arrastrarla. */
  pullCloth(place: ClothPlace, index: number, to: Pulls[number]): void {
    const { cloth } = this.#value;
    this.set("cloth", { ...cloth, [place]: cloth[place].map((from, i) => (i === index ? to : from)) });
  }

  /** Saca una tela de la mesa. Si vuelve, vuelve a su lugar de siempre. */
  stripCloth(place: ClothPlace, index: number): void {
    const { bare } = this.#value;
    this.set("bare", { ...bare, [place]: [...bare[place].filter((i) => i !== index), index] });
    this.pullCloth(place, index, AT_HOME[index]);
  }

  /** Se cambia de ambiente, y con él la mesa por la que se había dejado allá. Avisa una sola vez, como `room`. */
  go(room: RoomId): void {
    const { room: from, table, kept } = this.#value;
    if (room !== from) this.#save({ room, table: kept[room], kept: { ...kept, [from]: table } }, "room");
  }

  /** Elegir la mesa con mantel es volver a ponerlo entero. */
  lay(table: TableId): void {
    if (table === "nogal-mantel") this.set("bare", ALL_LAID);
    this.set("table", table);
  }

  /** Dónde quedó una caja, la radio, el mazo, el cenicero o la cazuela, contado desde su lugar de siempre. */
  move(place: string, index: number, to: Move): void {
    const { moved } = this.#value;
    this.set("moved", { ...moved, [place]: Array.from({ length: MOVABLE }, (_, i) => (i === index ? to : moved[place]?.[i] ?? [0, 0, 0])) });
  }

  /** Todo lo que se movió en la partida, y el mantel, a su lugar de fábrica. */
  tidy(): void {
    this.set("moved", {});
    this.set("cloth", DEFAULTS.cloth);
    this.set("bare", ALL_LAID);
  }

  get untidy(): boolean {
    const { moved, cloth, bare } = this.#value;
    return bare.partida.length + bare.menu.length > 0 || [...Object.values(moved), ...Object.values(cloth)].some((list) => list.some((at) => at.some((v) => v !== 0)));
  }

  onChange(listener: (value: Settings, changed: keyof Settings) => void): void {
    this.#listeners.add(listener);
  }
}
