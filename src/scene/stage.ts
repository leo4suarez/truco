// El motor: arma las texturas, dibuja cada pasada con vgpu y sólo trabaja cuando algo se mueve.
//
//   contacto (desde arriba) → sombra de la ventana → escena HDR → brillo → imagen final

import {
  draw, effect, frame, geometry, init, sampler, storage, surface, target, texture, uniforms,
  type Gpu, type Target, type Texture,
} from "vgpu";
import type { SceneEdits } from "../app/scene-edits.ts";
import type { BoxId, Deck as DeckChoice, DeckId, Kit, PadId, RoomId, TableId } from "../app/settings.ts";
import { buildBar, paintSheet } from "./bar.ts";
import { GLASS_STRIDE, glassMesh } from "./ashtray.ts";
import { BEAN_STRIDE, BOWL, BOWL_STRIDE, beanMesh, bowlMesh } from "./beans.ts";
import { Board, MATCH_FLOATS, MAX_MATCHES, TEAM_MATCHES, type BoardEvents } from "./board.ts";
import { Camera } from "./camera.ts";
import { ChalkState } from "./chalk.ts";
import { PHONE } from "./device.ts";
import { Fire, MAX_PUFFS, PUFF_FLOATS } from "./fire.ts";
import { buildMips, copyInto, mippedTexture, upload } from "./gpu.ts";
import { BIG_BOX, BOX, MATCH_LENGTH, TABLE, type Rect, type Slot } from "./layout.ts";
import { Spring, add, clamp, lerp, smooth, lookAt, mul, normalize, ortho, scale, sub, nearestAngle, type M4, type V3 } from "./math.ts";
import { BAR_STRIDE } from "./mesher.ts";
import { BOX_STRIDE, MATCH_STRIDE, boxMesh, matchMesh, type Mesh } from "./meshes.ts";
import winco from "../assets/menu/winco.webp";
import { picture } from "./picture.ts";
import type { Movable } from "./boxes.ts";
import { PADS, paintCover } from "./cover-art.ts";
import { COVER, PAGE } from "./cover.ts";
import { DECKS, paintBack } from "./deck.ts";
import { PROP_PARTS } from "./parts.ts";
import { Props, propMesh } from "./props.ts";
import { paintRadio } from "./radio.ts";
import { RIBBON_STRIDE, RIBBON_VERTICES, Ribbon, BAND, TEXT_SPAN, ribbonIndices } from "./ribbon.ts";
import { BAR_NAIL, TROPHY_HALF, Trophy, inkFont, paintResult, type Result } from "./trophy.ts";
import { FRAMES, PENNANTS, UPRIGHT, framed, frameNear, hang } from "./wall.ts";
import { FAR_WALL, LIVING_TABLE, NAIL } from "./saladillo-place.ts";
import type { Living } from "./living.ts";
import { leash, pulled, turned, type Hem, type Hems, type P, type Pull } from "./cloth.ts";
import { BOXES, HEADS, LABEL, MATCH, drawLabel, headPaste } from "./styles.ts";
import bakeShader from "./shaders/bake.wgsl";
import barDepthShader from "./shaders/bar-depth.wgsl";
import barShader from "./shaders/bar.wgsl";
import beanDepthShader from "./shaders/bean-depth.wgsl";
import beanShader from "./shaders/bean-main.wgsl";
import blurShader from "./shaders/blur.wgsl";
import bowlShader from "./shaders/bowl.wgsl";
import boxDepthShader from "./shaders/box-depth.wgsl";
import boxShader from "./shaders/box-main.wgsl";
import downShader from "./shaders/down.wgsl";
import fireShader from "./shaders/fire.wgsl";
import matchDepthShader from "./shaders/match-depth.wgsl";
import matchShader from "./shaders/match-main.wgsl";
import presentShader from "./shaders/present.wgsl";
import propShader from "./shaders/prop-main.wgsl";
import ribbonDepthShader from "./shaders/ribbon-depth.wgsl";
import ribbonShader from "./shaders/ribbon.wgsl";
import tableShader from "./shaders/table.wgsl";
import upShader from "./shaders/up.wgsl";

const TEAMS = [0, 1] as const;
const SHADOW = PHONE ? 1536 : 3072;
/** Muestras para buscar qué tapa la luz, y para la penumbra. */
const SHADOW_TAPS = PHONE ? [8, 12] : [12, 28];
const CONTACT: readonly [number, number] = PHONE ? [512, 320] : [1024, 640];
/** Son cien megas menos de memoria por mesa. */
const BAKE: readonly [number, number] = PHONE ? [2048, 1348] : [4096, 2696];
/** Luz del salón: de adelante, arriba y a la izquierda. Cubre toda la pared. */
const BAR_KEY: V3 = normalize([-0.4, 0.72, 0.8]);
const BAR_SHADOW = PHONE ? 1536 : 3072;
const SUN: V3 = normalize([-0.6, 0.82, -0.44]);
type Surface = Exclude<TableId, "nogal-mantel">;
const KIND: Record<Surface, number> = { nogal: 0, rustica: 1, mantel: 2, pano: 3, cuero: 4 };
const RELIEF: Record<Surface, number> = { nogal: 0.8, rustica: 0.55, mantel: 1, pano: 1, cuero: 1 };
/** El mantel corrido se apoya sobre la mesa de nogal de siempre. */
const under = (id: TableId): Surface => (id === "nogal-mantel" ? "nogal" : id);

type Offscreen = Target & { destroy(): void };
interface Layers {
  main: Offscreen;
  down: Offscreen[];
  up: Offscreen[];
}
interface Wood {
  color: Texture;
  relief: Texture;
}

/** Pasa `next` a `last` y dice si cambió algo. */
function renew(last: Float32Array, next: ArrayLike<number>): boolean {
  let changed = false;
  for (let i = 0; i < next.length; i++) {
    if (last[i] === next[i]) continue;
    last[i] = next[i];
    changed = true;
  }
  return changed;
}

const rgb1 = (c: readonly number[], w = 1): [number, number, number, number] => [c[0], c[1], c[2], w];

/** Lo que se puede cambiar de la pared. Las luces van de 0 a 2, con 1 como viene. */
export type WallLook = Pick<SceneEdits, "light" | "pennants" | "frames">;

/** El ojo nota más un cambio en lo oscuro que en lo claro. */
const level = (amount: number) => amount ** 1.7;

export interface StageHooks extends BoardEvents {
  frame(dt: number, stage: Stage): void;
  /** Se acaba de dibujar un cuadro: la cámara ya está en su lugar. */
  drawn?(): void;
}

/** De 1, la recepción, a 0, la partida: desde acá se despliegan los nombres y se escribe en la mesa. */
const WRITING = 0.28;
/** Y desde acá entran las cosas que en la recepción no están. */
const ENTERING = 0.55;

export class Stage {
  readonly camera = new Camera();
  readonly board: Board;
  readonly fire = new Fire();
  /** Radio, libreta, mazo y cenicero. */
  readonly props = new Props();
  /** Nombre de cada equipo, en su listón. */
  readonly ribbons: [Ribbon, Ribbon];
  /** Tanto de cada equipo, con tiza. */
  readonly states: [ChalkState, ChalkState];
  readonly hover = [new Spring(0, 0.3), new Spring(0, 0.3)] as const;
  readonly ghost = [new Spring(0, 0.22), new Spring(0, 0.22)] as const;
  readonly ghostAt: [Slot, Slot] = [{ x: 0, z: 0, yaw: 0 }, { x: 0, z: 0, yaw: 0 }];
  /** 1: recepción, con fondo desenfocado; 0: juego. */
  readonly lobby = new Spring(1, 0.8);
  /** 1: la mesa mide lo de la recepción; 0, lo de la partida. */
  readonly #small = new Spring(1, 0.16);
  readonly lines = [new Spring(0, 0.5), new Spring(0, 0.5)] as const;
  /** El cuadro de la partida ganada. */
  readonly trophy = new Trophy();
  /** Su tinta. Se hace la primera vez que alguien gana. */
  #ink: ReturnType<typeof mippedTexture> | null = null;
  reducedMotion = false;
  /** Hasta dónde llega para el fondo lo que hay en la partida, si pasa el tablero: ahí también tiene que haber sombra. */
  far = 0;

  #gpu: Gpu;
  #screen: ReturnType<typeof surface>;
  #hooks: StageHooks;
  #pending = 0;
  #last = 0;
  #time = 0;
  #quality = PHONE ? 0.8 : 1;
  #slow = 0;
  /** Cuánto tarda la placa por cuadro, y cuántos se midieron. Sólo en el teléfono. */
  #busy = 0;
  #timed = 0;
  /** Lo que hace sombra, como quedó la última vez: si nada se movió, los mapas de sombra siguen sirviendo. */
  #cast = { matches: new Float32Array(MAX_MATCHES * MATCH_FLOATS), parts: new Float32Array(8 * 16), places: new Float32Array(PROP_PARTS * 16), light: new Float32Array(16), top: new Float32Array(16), shown: new Float32Array(6) };
  #recast = true;
  #swap: Spring | null = null;
  #barShift = Number.NaN;
  #wall = { light: { ambient: 1, lamps: 1 }, pennants: {} as WallLook["pennants"], frames: {} as WallLook["frames"] };
  #wallChanged = false;
  /** El cuadro de la partida ganada se movió, o cambió su luz, desde el último cuadro. */
  #swung = false;
  /** Cómo estaba colgado en el mapa de sombra: afuera, o con esa inclinación. */
  #lean = Number.POSITIVE_INFINITY;
  /** Dónde cuelga cada banderín y cada cuadro con este ancho de pantalla. */
  #hung: number[][] = [];
  #grain = 0;
  #flicker = 0;
  #boxes: [BoxId | null, BoxId | null] = [null, null];
  #boxInk = { side: [[1, 1, 1, 1], [1, 1, 1, 1]], striker: [[0, 0, 0, 1], [0, 0, 0, 1]], lacquer: [0, 0, 0, 0] };
  #flame: number[][] = Array.from({ length: 8 }, () => [1, 0.4, 0.1, 0]);
  #wood!: Wood;
  #nextWood: Wood | null = null;
  #surface: Surface = "nogal";
  #nextSurface: Surface = "nogal";
  /** Cuenta los cambios de mesa: si se eligió otra mientras se horneaba, la primera ya no va. */
  #choice = 0;
  #cloth: Wood | null = null;
  readonly #spread = new Spring(0, 0.8);
  readonly #hems = Array.from({ length: 12 }, () => new Spring(0, 0.8));
  /** Cuánto arrastró la mano cada tela, y cuánto se arruga mientras tanto. */
  readonly #pulls = [0, 1, 2].map(() => ({ x: new Spring(0, 0.42), z: new Spring(0, 0.42), turn: new Spring(0, 0.42), ruffle: new Spring(0, 0.4) }));
  #seen: P[] = [];
  /** Cuánto de cada tela está puesto: en cero, se la sacó. */
  readonly #laid = [0, 1, 2].map(() => new Spring(1, 0.6));
  #targets!: Layers;
  /** En el teléfono hay dos juegos: uno más chico mientras algo se mueve y el completo para cuando se queda quieto. */
  #sets: { still?: Layers; moving?: Layers } = {};
  #r!: ReturnType<Stage["createResources"]>;
  #room: RoomId = "bar";
  /** El living de Saladillo, desde que alguien lo elige. */
  #living: Living | null = null;
  #moving = 0;
  /** Cuenta los cambios de mazo, y de qué color es la caja que ya se trajo. */
  #dealt = 0;
  #packed: DeckId | null = null;
  #pack: Texture | null = null;
  /** Cuenta los cambios de portada, y cómo brilla la que está. */
  #padded = 0;
  #finish: readonly number[] = [0.44, 0.04, 0, 1.78];
  /** 1: a oscuras, para cambiar de ambiente sin que se vea el corte. */
  readonly #dusk = new Spring(0, 0.34);
  /** Avisa que ya está oscuro. */
  #dark: (() => void) | null = null;

  private constructor(gpu: Gpu, readonly canvas: HTMLCanvasElement, hooks: StageHooks) {
    this.#gpu = gpu;
    this.#hooks = hooks;
    this.#screen = surface(gpu, canvas, { dpr: [1, 2] });
    this.board = new Board(hooks);
    this.board.tray = this.props.all.cenicero;
    this.ribbons = [new Ribbon(gpu, "liston-a"), new Ribbon(gpu, "liston-b")];
    this.states = [new ChalkState(gpu, "tiza-a"), new ChalkState(gpu, "tiza-b")];
  }

  static async create(canvas: HTMLCanvasElement, look: { table: TableId; kits: readonly [Kit, Kit]; deck: DeckChoice; pad: PadId }, hooks: StageHooks): Promise<Stage> {
    const gpu = await init({ powerPreference: "high-performance" });
    gpu.onError((error) => console.error("GPU:", error));
    const stage = new Stage(gpu, canvas, hooks);
    stage.#r = stage.createResources(...(await Promise.all([paintSheet(), paintCover(look.pad), picture(winco)])));
    stage.#finish = PADS[look.pad].finish;
    stage.#surface = stage.#nextSurface = under(look.table);
    stage.#wood = await stage.#bakeWood(stage.#surface);
    // Lo que refleja el cuero en el living: hasta que se lo traiga, nada.
    stage.#onTable({ house: texture(gpu, { kind: "2d-array", size: [1, 1], layers: 2, format: "rgba16float", usage: ["texture_binding", "copy_dst"], label: "sin-casa" }) });
    // Hasta que haga falta el mantel, ocupa su lugar la misma mesa.
    stage.#onTable({ cloth_color: stage.#wood.color, cloth_relief: stage.#wood.relief });
    stage.#bindWood();
    if (look.table === "nogal-mantel") {
      await stage.#bringCloth();
      stage.#spread.snap(1);
    }
    stage.#resize(false);
    await Promise.all([...TEAMS.map((side) => stage.setKit(side, look.kits[side])), stage.setDeck(look.deck, true)]);
    const { r, t } = { r: stage.#r, t: stage.#targets };
    await Promise.all([
      ...[r.bar, r.table, ...r.ribbons.map((x) => x.main), ...r.matches.map((m) => m.main), r.smallBoxes, r.bigBox, r.bowl, r.props, r.glass, r.flames].map((d) => d.compile(t.main)),
      ...[...r.matches.map((m) => m.shadow), r.smallShadow, r.bigShadow, r.bowlShadow, r.propShadow, ...r.ribbons.map((x) => x.shadow)].map((d) => d.compile(r.shadow)),
      ...[...r.matches.map((m) => m.contact), r.smallContact, r.bigContact, r.bowlContact, r.propContact, ...r.ribbons.map((x) => x.contact)].map((d) => d.compile(r.contact)),
      r.barDepth.compile(r.barShadow),
      r.present.compile(stage.#screen),
    ]);
    new ResizeObserver(() => stage.wake()).observe(canvas);
    document.addEventListener("visibilitychange", () => stage.wake());
    return stage;
  }

  // ---------------------------------------------------------------- recursos

  private createResources(sheetArt: HTMLCanvasElement, coverArt: HTMLCanvasElement, brand: ImageBitmap) {
    const gpu = this.#gpu;
    const cover = mippedTexture(gpu, [coverArt.width, coverArt.height], "tapa");
    upload(gpu, coverArt, cover);
    buildMips(gpu, cover);
    const linear = sampler(gpu, { minFilter: "linear", magFilter: "linear", mipmapFilter: "linear" });
    const grain = sampler(gpu, { minFilter: "linear", magFilter: "linear", mipmapFilter: "linear", maxAnisotropy: 8, addressModeU: "mirror-repeat", addressModeV: "mirror-repeat" });
    const compare = sampler(gpu, { compare: "less-equal", minFilter: "linear", magFilter: "linear" });

    const shadow = target(gpu, { size: [SHADOW, SHADOW], format: "r8unorm", depth: "depth32float", label: "sombra" }) as Offscreen;
    const contactOptions = { size: CONTACT, format: "r8unorm", clearColor: [0, 0, 0, 0] } as const;
    const contact = target(gpu, { ...contactOptions, label: "contacto" }) as Offscreen;
    const contactB = target(gpu, { ...contactOptions, label: "contacto-b" }) as Offscreen;

    const matchBuffer = storage(gpu, MAX_MATCHES * MATCH_FLOATS * 4, "read");
    const partBuffer = storage(gpu, 8 * 64, "read");
    const puffBuffer = storage(gpu, MAX_PUFFS * PUFF_FLOATS * 4, "read");

    const zero = new Float32Array(16);
    const scene = uniforms(gpu, {
      view_proj: zero, light_proj: zero, eye: [0, 0, 0, 1], light: [...SUN, 1], light_color: [1, 1, 1, 1],
      ambient: [0, 0, 0, 0], shadow: [1 / SHADOW, 0.01, ...SHADOW_TAPS], contact: [0, 0, 1, 1],
      fire: Array.from({ length: 6 }, () => [0, 0, 0, 0]),
      flame: this.#flame,
    });
    const depthMap = { shadow_map: shadow.depth!, shadow_cmp: compare };

    const tableSet = { scene, ...depthMap, contact_map: contact, smp: linear, grain_smp: grain, state_a: this.states[0].texture, state_b: this.states[1].texture };
    const table = draw(gpu, { label: "mesa", shader: tableShader, vertices: 24, set: tableSet });
    // El vidrio calcula la mesa que tiene debajo: es el mismo programa, con otra entrada.
    const glass = draw(gpu, {
      label: "cenicero", shader: tableShader, entry: { vertex: "vs_glass", fragment: "fs_glass" }, cull: "back",
      geometry: this.#geometry(glassMesh(), GLASS_STRIDE, { position: 0, normal: 12 }, "cenicero"),
      set: tableSet, blend: { color: { src: "one", dst: "one-minus-src-alpha" }, alpha: { src: "zero", dst: "one" } },
    });

    // El bar es una sola malla quieta: su sombra se calcula una vez por cada ancho de pantalla.
    const sheet = mippedTexture(gpu, [sheetArt.width, sheetArt.height], "bar-laminas");
    upload(gpu, sheetArt, sheet);
    buildMips(gpu, sheet);
    const barShadow = target(gpu, { size: [BAR_SHADOW, BAR_SHADOW], format: "r8unorm", depth: "depth32float", label: "bar-sombra" }) as Offscreen;
    const room = buildBar();
    const barUniform = uniforms(gpu, {
      light_proj: mul(ortho(-46, 46, -46, 46, 20, 140), lookAt(add([3, 3, -58], scale(BAR_KEY, 80)), [3, 3, -58])),
      key: [...BAR_KEY, 1 / 3072],
      shift: [0, 1, 1, 0],
      hung: [...PENNANTS, ...FRAMES, { x: 0, y: 400 }, { x: 0, y: 400 }].map(({ x, y }) => [x, y, 0, 0]),
      win: [0, 0, 0, 0],
    });
    const barMips = sampler(gpu, { minFilter: "linear", magFilter: "linear", mipmapFilter: "linear", maxAnisotropy: 8 });
    const bar = draw(gpu, {
      label: "bar", shader: barShader,
      geometry: this.#geometry(room, BAR_STRIDE, { position: 0, normal: 12, uv: 24, tint: 32, material: 44, anchor: 48 }, "bar"),
      set: { scene, bar: barUniform, shadow_map: barShadow.depth!, shadow_cmp: compare, sheet, smp: barMips, note: sheet },
    });
    const barDepth = draw(gpu, {
      label: "bar-sombra", shader: barDepthShader, depth: { bias: 2, biasSlopeScale: 1.6 },
      geometry: this.#geometry(room, BAR_STRIDE, { position: 0, uv: 24, material: 44, anchor: 48 }, "bar-sombra"),
      set: { bar: barUniform, sheet, smp: barMips },
    });
    const small = boxMesh(BOX);
    const big = boxMesh(BIG_BOX);
    const boxAttributes = { position: 0, normal: 12, uv: 24, material: 32, part: 36 };
    const depthAttributes = { position: 0, part: 36 };
    const smallGeometry = this.#geometry(small, BOX_STRIDE, boxAttributes, "caja");
    const bigGeometry = this.#geometry(big, BOX_STRIDE, boxAttributes, "caja-grande");
    const smallDepth = this.#geometry(small, BOX_STRIDE, depthAttributes, "caja-sombra");
    const bigDepth = this.#geometry(big, BOX_STRIDE, depthAttributes, "caja-grande-sombra");

    const labels = TEAMS.map((side) => mippedTexture(gpu, [LABEL.width, LABEL.height], `etiqueta-${side}`));
    const boxSet = { scene, parts: partBuffer, look: { ...this.#boxInk, glow: [0, 0, 0, 0], team: [0, 1, 0, 0] }, ...depthMap, label_a: labels[0], label_b: labels[1], smp: grain };
    const smallBoxes = draw(gpu, { label: "cajas", shader: boxShader, geometry: smallGeometry, instances: 2, set: boxSet });
    const bigBox = draw(gpu, { label: "caja-grande", shader: boxShader, geometry: bigGeometry, instances: 1, firstInstance: 2, set: boxSet });

    const view = (contactOn: number) => ({ proj: zero, contact: contactOn });
    const bias = { bias: 2, biasSlopeScale: 1.6 };
    const max = { color: { src: "one", dst: "one", op: "max" } } as const;
    const depthDraw = (name: string, geo: typeof smallDepth, instances: number, firstInstance: number, contactOn: number) =>
      draw(gpu, {
        label: `${name}-${contactOn ? "contacto" : "sombra"}`, shader: boxDepthShader, geometry: geo, instances, firstInstance,
        set: { view: view(contactOn), parts: partBuffer }, ...(contactOn ? { blend: max } : { depth: bias }),
      });

    const pot = bowlMesh();
    const potDepth = this.#geometry(pot, BOWL_STRIDE, { position: 0, part: 24 }, "cazuela-sombra");
    const bowl = draw(gpu, {
      label: "cazuela", shader: bowlShader, geometry: this.#geometry(pot, BOWL_STRIDE, { position: 0, normal: 12 }, "cazuela"), instances: 1, firstInstance: 3,
      set: { scene, parts: partBuffer, look: { glow: 0, inner: BOWL.inner, tall: BOWL.height }, ...depthMap },
    });

    const props = propMesh();
    const printed = (art: HTMLCanvasElement, label: string) => {
      const sheet = mippedTexture(gpu, [art.width, art.height], label);
      upload(gpu, art, sheet);
      buildMips(gpu, sheet);
      return sheet;
    };
    const back = printed(paintBack("rojo"), "dorso");
    const propBuffer = storage(gpu, PROP_PARTS * 64, "read");
    const propDepth = this.#geometry(props, BAR_STRIDE, { position: 0, part: 48 }, "objetos-sombra");
    const propDraw = (contactOn: number) =>
      draw(gpu, {
        label: `objetos-${contactOn ? "contacto" : "sombra"}`, shader: boxDepthShader, geometry: propDepth,
        set: { view: view(contactOn), parts: propBuffer }, ...(contactOn ? { blend: max } : { depth: bias }),
      });

    const ribbons = this.ribbons.map((ribbon, i) => {
      const mesh: Mesh = { vertices: new Float32Array(RIBBON_VERTICES * RIBBON_STRIDE), indices: ribbonIndices() };
      const full = this.#geometry(mesh, RIBBON_STRIDE, { position: 0, normal: 12, uv: 24, end: 32 }, `liston-${i}`);
      const thin = this.#geometry(mesh, RIBBON_STRIDE, { position: 0, uv: 24, end: 32 }, `liston-${i}-sombra`);
      return {
        meshes: [full, thin],
        main: draw(gpu, { label: `liston-${i}`, shader: ribbonShader, geometry: full, set: { scene, ribbon: { half: 4, band: BAND, span: TEXT_SPAN, pad: 0 }, ...depthMap, name: ribbon.texture, smp: grain } }),
        shadow: draw(gpu, { label: `liston-${i}-sombra`, shader: ribbonDepthShader, geometry: thin, set: { view: view(0) }, depth: bias }),
        contact: draw(gpu, { label: `liston-${i}-contacto`, shader: ribbonDepthShader, geometry: thin, set: { view: view(1) }, blend: max }),
      };
    });

    const matchStyle = { stick: rgb1(MATCH.stick, MATCH.stickRough), head: rgb1(headPaste("original"), MATCH.headRough), start: 1 - MATCH.mesh.headLength };
    const flames = draw(gpu, {
      label: "fuego", shader: fireShader, vertices: 6, instances: 0, set: { scene, puffs: puffBuffer },
      depth: { write: false }, blend: { color: { src: "one", dst: "one-minus-src-alpha" }, alpha: { src: "zero", dst: "one" } },
    });

    const downs = Array.from({ length: 5 }, (_, i) => effect(gpu, downShader, { label: `reduce-${i}`, set: { smp: linear } }));
    const ups = Array.from({ length: 3 }, (_, i) => effect(gpu, upShader, { label: `brillo-${i}`, set: { smp: linear } }));

    // Un dibujo por equipo: cada uno tiene su color de punta.
    const matches = [
      ...TEAMS.map((side) => this.#matchDraws(side, matchMesh(MATCH.mesh), { scene, matches: matchBuffer, style: matchStyle, ...depthMap }, matchBuffer, bias, max)),
      this.#beanDraws({ scene, beans: matchBuffer, ...depthMap }, matchBuffer, bias, max),
    ];

    return {
      linear, compare, shadow, contact, contactB, matchBuffer, partBuffer, puffBuffer, scene, bar, barDepth, barShadow, barUniform, table, glass, labels,
      smallBoxes, bigBox, bowl, flames, ribbons, bias, max, depthMap,
      propBuffer, cover, back,
      props: draw(gpu, {
        label: "objetos", shader: propShader,
        geometry: this.#geometry(props, BAR_STRIDE, { position: 0, normal: 12, uv: 24, tint: 32, material: 44, part: 48 }, "objetos"),
        set: { scene, parts: propBuffer, look: { glow: [0, 0, 0, 0], power: 1, lamp: 1, finish: [0.44, 0.04, 0, 1.78] }, ...depthMap, art: printed(paintRadio(brand), "radio"), cover, back, pack: back, smp: barMips },
      }),
      propShadow: propDraw(0),
      propContact: propDraw(1),
      smallShadow: depthDraw("caja", smallDepth, 2, 0, 0),
      bigShadow: depthDraw("caja-grande", bigDepth, 1, 2, 0),
      bowlShadow: depthDraw("cazuela", potDepth, 1, 3, 0),
      smallContact: depthDraw("caja", smallDepth, 2, 0, 1),
      bigContact: depthDraw("caja-grande", bigDepth, 1, 2, 1),
      bowlContact: depthDraw("cazuela", potDepth, 1, 3, 1),
      blurH: effect(gpu, blurShader, { set: { src: contact, smp: linear, blur: { step: [1 / 1024, 0] } } }),
      blurV: effect(gpu, blurShader, { set: { src: contactB, smp: linear, blur: { step: [0, 1 / 640] } } }),
      downs, ups,
      present: effect(gpu, presentShader, { label: "imagen", set: { smp: linear } }),
      matches,
    };
  }

  /** La mesa y el cenicero comparten todo lo que se dibuja sobre la madera. */
  #onTable(set: Record<string, unknown>): void {
    for (const d of [this.#r.table, this.#r.glass]) d.set(set as never);
  }

  #geometry(mesh: Mesh, floats: number, attributes: Record<string, number>, label: string) {
    const format = (name: string) => (name === "uv" ? "float32x2" : ["position", "normal", "tint"].includes(name) ? "float32x3" : "float32") as GPUVertexFormat;
    return geometry(this.#gpu, {
      label,
      buffers: [
        {
          data: mesh.vertices,
          stride: floats * 4,
          attributes: Object.fromEntries(Object.entries(attributes).map(([name, offset]) => [name, { format: format(name), offset }])),
        },
      ],
      indices: mesh.indices,
    });
  }

  #matchDraws(side: 0 | 1, mesh: Mesh, set: Record<string, unknown>, matches: unknown, bias: object, max: object) {
    const gpu = this.#gpu;
    const full = this.#geometry(mesh, MATCH_STRIDE, { position: 0, normal: 12, t: 24 }, "fosforo");
    const thin = this.#geometry(mesh, MATCH_STRIDE, { position: 0, t: 24 }, "fosforo-sombra");
    const view = (contact: number) => ({ proj: new Float32Array(16), contact });
    const firstInstance = side * TEAM_MATCHES;
    return {
      main: draw(gpu, { label: `fosforos-${side}`, shader: matchShader, geometry: full, instances: 0, firstInstance, set }),
      shadow: draw(gpu, { label: `fosforos-${side}-sombra`, shader: matchDepthShader, geometry: thin, instances: 0, firstInstance, set: { view: view(0), matches }, depth: bias }),
      contact: draw(gpu, { label: `fosforos-${side}-contacto`, shader: matchDepthShader, geometry: thin, instances: 0, firstInstance, set: { view: view(1), matches }, blend: max as never }),
    };
  }

  /** Los porotos van al final de la misma memoria. */
  #beanDraws(set: Record<string, unknown>, beans: unknown, bias: object, max: object) {
    const gpu = this.#gpu;
    const mesh = beanMesh();
    const thin = this.#geometry(mesh, BEAN_STRIDE, { position: 0 }, "poroto-sombra");
    const view = (contact: number) => ({ proj: new Float32Array(16), contact });
    const firstInstance = 2 * TEAM_MATCHES;
    return {
      main: draw(gpu, { label: "porotos", shader: beanShader, geometry: this.#geometry(mesh, BEAN_STRIDE, { position: 0, normal: 12 }, "poroto"), instances: 0, firstInstance, set }),
      shadow: draw(gpu, { label: "porotos-sombra", shader: beanDepthShader, geometry: thin, instances: 0, firstInstance, set: { view: view(0), beans }, depth: bias }),
      contact: draw(gpu, { label: "porotos-contacto", shader: beanDepthShader, geometry: thin, instances: 0, firstInstance, set: { view: view(1), beans }, blend: max as never }),
    };
  }

  // ---------------------------------------------------------------- estética

  /** Viste a un equipo: la caja, y el color de la punta y del fuego. */
  async setKit(side: 0 | 1, kit: Kit): Promise<void> {
    this.#r.matches[side].main.set({ style: { head: rgb1(headPaste(kit.head), MATCH.headRough) } });
    const { low, mid, core, glow, blue } = HEADS[kit.head].fire;
    this.#flame.splice(side * 4, 4, rgb1(low, blue), rgb1(mid, 0), rgb1(core, 0), rgb1(glow, 0));
    this.wake();
    if (this.#boxes[side] !== kit.box) await this.#setBox(side, kit.box);
  }

  async #setBox(side: 0 | 1, id: BoxId): Promise<void> {
    this.#boxes[side] = id;
    const look = BOXES[id];
    const label = await drawLabel(id);
    // Si mientras cargaba eligieron otra, gana la última.
    if (this.#boxes[side] !== id) return;
    const r = this.#r;
    upload(this.#gpu, label, r.labels[side]);
    buildMips(this.#gpu, r.labels[side]);
    this.#boxInk.side[side] = rgb1(look.side, look.wear ?? 1);
    this.#boxInk.striker[side] = rgb1(look.striker, look.coat ?? 0.55);
    this.#boxInk.lacquer[side] = look.lacquer ? 1 : 0;
    for (const d of [r.smallBoxes, r.bigBox]) d.set({ look: this.#boxInk });
    this.wake();
  }

  /** Cambia el mazo: el color del dorso, y si está en su caja o suelto. `still`, sin levantarlo de la mesa. */
  async setDeck({ color, cased }: DeckChoice, still = this.reducedMotion): Promise<void> {
    const choice = ++this.#dealt;
    const art = cased && this.#packed !== color ? await picture(DECKS[color].art) : null;
    // Si mientras se la traía se eligió otro, vale el último.
    if (choice !== this.#dealt) return;
    const { props, back } = this.#r;
    this.props.all.mazo.swap(() => {
      upload(this.#gpu, paintBack(color), back);
      buildMips(this.#gpu, back);
      if (art) {
        const old = this.#pack;
        this.#pack = mippedTexture(this.#gpu, [art.width, art.height], "caja-casino");
        upload(this.#gpu, art, this.#pack);
        buildMips(this.#gpu, this.#pack);
        props.set({ pack: this.#pack });
        this.#packed = color;
        old?.destroy();
      }
      this.props.all.mazo.cased = cased;
    }, still);
    this.wake();
  }

  /** Cambia la tapa de la libreta. */
  async setPad(id: PadId): Promise<void> {
    const choice = ++this.#padded;
    const art = await paintCover(id);
    if (choice !== this.#padded) return;
    const { cover } = this.#r;
    upload(this.#gpu, art, cover);
    buildMips(this.#gpu, cover);
    this.#finish = PADS[id].finish;
    // Se despega apenas y vuelve a caer: se nota que es otra.
    if (!this.reducedMotion) this.props.lift.velocity += 16;
    this.wake();
  }

  /** En la recepción hay una sola caja a la vista: la del equipo que se está vistiendo. */
  setFront(side: 0 | 1): void {
    this.board.boxes.front = side;
    this.wake();
  }

  /** Con `ready`, espera a que sea el momento y aparece ya puesta, sin la transición. */
  async setTable(id: TableId, ready?: () => Promise<void>): Promise<void> {
    const choice = ++this.#choice;
    const surface = under(id);
    const draped = id === "nogal-mantel";
    const next = surface === this.#nextSurface ? null : await this.#bakeWood(surface);
    if (draped) await this.#bringCloth();
    await ready?.();
    if (choice !== this.#choice) {
      next?.color.destroy();
      next?.relief.destroy();
      return;
    }
    const still = !!ready || this.reducedMotion;
    this.#spread.response = still ? 0 : 0.8;
    this.#spread.target = draped ? 1 : 0;
    if (still) this.#spread.snap(this.#spread.target);
    this.wake();
    if (!next) return;
    if (this.#nextWood) this.#finishSwap();
    this.#nextWood = next;
    this.#nextSurface = surface;
    if (ready) return this.#finishSwap();
    this.#onTable({ color_b: next.color, relief_b: next.relief });
    this.#swap = new Spring(0.001, this.reducedMotion ? 0.3 : 0.85);
    this.#swap.target = 1;
    this.wake();
  }

  async #bringCloth(): Promise<void> {
    if (this.#cloth) return;
    const cloth = await this.#bakeWood("mantel");
    // Dos pedidos seguidos pueden hornearlo a la vez: queda el primero.
    if (this.#cloth) {
      cloth.color.destroy();
      cloth.relief.destroy();
      return;
    }
    this.#cloth = cloth;
    this.#onTable({ cloth_color: cloth.color, cloth_relief: cloth.relief });
  }

  /** Dónde queda el borde de cada tela. Se corren junto con la cámara. */
  layCloth(hems: Hems, seen: P[], pulls: readonly Pull[], bare: readonly number[], response: number): void {
    this.#seen = seen;
    this.#laid.forEach((laid, i) => {
      laid.target = bare.includes(i) ? 0 : 1;
      if (response === 0 || this.reducedMotion) laid.snap(laid.target);
    });
    this.#pulls.forEach(({ x, z, turn }, i) => {
      // La que se está yendo sale derecho, sin volver antes a su lugar.
      if (bare.includes(i) && this.#laid[i].value > 0.01) return;
      [x.target, z.target] = leash(hems[i], pulls[i], seen);
      turn.target = nearestAngle(turn.value, pulls[i][2]);
      x.response = z.response = turn.response = response;
      // Lo que estaba afuera entra ya acomodado.
      if (response === 0 || this.#laid[i].value < 0.01) [x, z, turn].forEach((s) => s.snap(s.target));
    });
    hems.flatMap(({ a, b }) => [...a, ...b]).forEach((value, i) => {
      const spring = this.#hems[i];
      spring.target = value;
      spring.response = response;
      if (response === 0) spring.snap(value);
    });
    this.wake();
  }

  #hem(i: number): Hem {
    const [x0, z0, x1, z1] = this.#hems.slice(i * 4, i * 4 + 4).map((s) => s.value);
    return { a: [x0, z0], b: [x1, z1] };
  }

  /** Qué tela hay en ese punto de la mesa: la de más arriba, o −1. */
  clothAt(x: number, z: number): number {
    if (this.#spread.target < 1 || !this.#cloth || Math.abs(x) > TABLE.x + 100 || Math.abs(z) > TABLE.z + 46) return -1;
    if (this.lobby.target === 1 && Math.abs(z) > TABLE.z) return -1;
    return [2, 1, 0].find((i) => {
      if (this.#laid[i].target < 1) return false;
      const { n, t } = pulled(this.#hem(i), this.clothPull(i));
      return x * n[0] + z * n[1] > t;
    }) ?? -1;
  }

  /** Lo que se levanta y se mueve en la partida, en el orden en que se guarda: las tres cajas, la radio, el mazo y el cenicero. */
  get things(): readonly Movable[] {
    const { radio, mazo, cenicero } = this.props.all;
    const [left, right, big, bowl] = this.board.boxes.all;
    return [left, right, big, radio, mazo, cenicero, bowl];
  }

  clothPull(i: number): Pull {
    const { x, z, turn } = this.#pulls[i];
    return [x.value, z.value, turn.value];
  }

  /** La tela gira alrededor de `pivot`; `from` es cómo estaba al empezar y `by`, cuánto lleva girado. */
  turnCloth(i: number, from: Pull, pivot: P, by: number, speed: number): void {
    const { x, z, turn, ruffle } = this.#pulls[i];
    const to = turned(this.#hem(i), from, pivot, by);
    [x, z, turn].forEach((s, k) => s.snap(to[k]));
    ruffle.target = this.reducedMotion ? 0 : clamp(speed / 2.4);
    this.wake();
  }

  /** La tela sigue a la mano uno a uno; pasado el límite, cede cada vez menos. */
  pullCloth(i: number, to: Pull, speed: number): void {
    const { x, z, ruffle } = this.#pulls[i];
    const [px, pz] = leash(this.#hem(i), to, this.#seen, 0.25);
    x.snap(px);
    z.snap(pz);
    ruffle.target = this.reducedMotion ? 0 : clamp(speed / 45);
    this.wake();
  }

  /** Tira de ella hasta sacarla de la mesa. */
  stripCloth(i: number): void {
    this.#laid[i].target = 0;
    if (this.reducedMotion) this.#laid[i].snap(0);
    this.#pulls[i].ruffle.target = 0;
    this.wake();
  }

  /** La suelta con el envión que traía: patina apenas y se queda. Devuelve dónde. */
  dropCloth(i: number, [vx, vz]: P): Pull {
    const { x, z, turn, ruffle } = this.#pulls[i];
    const glide = this.reducedMotion ? 0 : 0.07;
    const rest = leash(this.#hem(i), [x.value + vx * glide, z.value + vz * glide, turn.value], this.#seen);
    [x.target, z.target] = rest;
    x.response = z.response = 0.42;
    if (glide) [x.velocity, z.velocity] = [vx, vz];
    ruffle.target = 0;
    this.wake();
    return rest;
  }

  #finishSwap(): void {
    if (!this.#nextWood) return;
    this.#surface = this.#nextSurface;
    const old = this.#wood;
    this.#wood = this.#nextWood;
    this.#nextWood = null;
    this.#swap = null;
    this.#bindWood();
    old.color.destroy();
    old.relief.destroy();
  }

  #bindWood(): void {
    const { color, relief } = this.#wood;
    if (!this.#cloth) this.#onTable({ cloth_color: color, cloth_relief: relief });
    this.#onTable({ color_a: color, relief_a: relief, color_b: color, relief_b: relief });
  }

  async #bakeWood(id: Surface): Promise<Wood> {
    const gpu = this.#gpu;
    const out: Texture[] = [];
    const [w, h] = BAKE;
    for (const pass of [0, 1]) {
      const temp = target(gpu, { size: BAKE, format: "rgba8unorm", label: "horno" }) as Offscreen;
      const bake = effect(gpu, bakeShader, {
        label: "madera",
        set: { bake: { rect: [-TABLE.x, -TABLE.z, TABLE.x * 2, TABLE.z * 2], kind: KIND[id], pass_index: pass, texel: (TABLE.x * 2) / w, relief: RELIEF[id] } },
      });
      await bake.compile(temp);
      // En franjas, para no trabar la placa con una sola pasada larguísima.
      const strips = 8;
      for (let i = 0; i < strips; i++) {
        const y0 = Math.floor((h * i) / strips);
        const y1 = Math.floor((h * (i + 1)) / strips);
        frame(gpu, (f) => f.pass({ target: temp, clear: i === 0, scissor: [0, y0, w, y1 - y0] }, bake));
        await gpu.gpu.queue.onSubmittedWorkDone();
      }
      const tex = mippedTexture(gpu, BAKE, `madera-${id}-${pass}`);
      copyInto(gpu, temp.color, tex);
      buildMips(gpu, tex);
      bake.dispose();
      temp.destroy();
      out.push(tex);
    }
    return { color: out[0], relief: out[1] };
  }

  /** Muestra de la madera para el panel: la misma receta, en chiquito. */
  async woodSwatch(id: TableId, width: number, height: number): Promise<ImageData> {
    if (id === "nogal-mantel") {
      const [wood, cloth] = await Promise.all([this.woodSwatch("nogal", width, height), this.woodSwatch("mantel", width, height)]);
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const inside = Math.max(x - width * 0.72 + y * 0.12, height * 0.52 - x * 0.8 - y, y - height * 0.6 - x * 0.75);
          if (inside < -5) continue;
          const at = (y * width + x) * 4;
          // Afuera del borde, su sombra sobre la madera.
          for (let c = 0; c < 3; c++) wood.data[at + c] = inside > 0 ? cloth.data[at + c] : wood.data[at + c] * (0.5 - inside * 0.1);
        }
      return wood;
    }
    const out = target(this.#gpu, { size: [width, height], format: "rgba8unorm" }) as Offscreen;
    const bake = effect(this.#gpu, bakeShader, {
      set: { bake: { rect: [-9, -8, 17, (17 * height) / width], kind: KIND[id], pass_index: 0, texel: 0.02, relief: 1 } },
    });
    bake.draw(out);
    const pixels = new Uint8ClampedArray(await out.color.read({ mipLevel: 0, region: "all" }));
    for (let i = 0; i < pixels.length; i += 4) {
      for (let c = 0; c < 3; c++) pixels[i + c] = Math.min(255, pixels[i + c] * 1.28);
      pixels[i + 3] = 255;
    }
    bake.dispose();
    out.destroy();
    return new ImageData(pixels, width, height);
  }

  setWall({ light, pennants, frames }: WallLook): void {
    this.#wall = { light, pennants, frames };
    this.#wallChanged = true;
    this.wake();
  }

  /** Pinta el resultado, lo cuelga en la pared y prende el bar. La cámara la mueve quien llama. */
  async win(result: Result, still: () => boolean): Promise<boolean> {
    await inkFont(Object.values(result).flat().join(""));
    if (!still()) return false;
    const art = paintResult(result, PHONE ? 84 : 112);
    this.#ink ??= mippedTexture(this.#gpu, [art.width, art.height], "resultado");
    upload(this.#gpu, art, this.#ink);
    buildMips(this.#gpu, this.#ink);
    this.#r.bar.set({ note: this.#ink });
    this.#living?.ink(this.#ink);
    this.trophy.hang(this.reducedMotion);
    this.lobby.target = 1;
    this.wake();
    return true;
  }

  get room(): RoomId {
    return this.#room;
  }

  /** Cambia de ambiente y de mesa: la luz baja, se cambia todo a oscuras y vuelve a subir. `enter` se llama en lo oscuro. */
  async setRoom(id: RoomId, table: TableId, enter?: () => void, quick = this.reducedMotion): Promise<void> {
    const choice = ++this.#moving;
    if (id === "saladillo" && !this.#living) {
      const { bringLiving } = await import("./living.ts");
      const living = await bringLiving(this.#gpu, { scene: this.#r.scene, screen: this.#targets.main });
      // Dos pedidos seguidos traen lo mismo: queda el primero.
      this.#living ??= living;
      this.#onTable({ house: this.#living.house });
      if (this.#ink) this.#living.ink(this.#ink);
    }
    // Mientras se traía se eligió otro: ése se encarga.
    if (choice !== this.#moving) return;
    await this.setTable(table, async () => {
      if (quick || choice !== this.#moving) return;
      await new Promise<void>((dark) => {
        this.#dark = dark;
        this.#dusk.target = 1;
        this.wake();
      });
    });
    if (choice !== this.#moving) return;
    if (id !== this.#room) {
      this.#room = id;
      this.trophy.at = id === "bar" ? BAR_NAIL : [NAIL[0], NAIL[1], FAR_WALL + 0.4];
      this.#barShift = Number.NaN;
    }
    enter?.();
    this.#dusk.target = 0;
    this.wake();
  }

  /** Se apaga, cambia y se prende. Para quien prefiere menos movimiento, en vez de viajar de una escena a la otra. */
  blink(change: () => void): void {
    const before = this.#dark;
    this.#dark = () => {
      before?.();
      change();
      this.#dusk.target = 0;
    };
    this.#dusk.target = 1;
    this.wake();
  }

  /** Cuánto se abren (o se cierran) los costados del bar con este ancho de pantalla. */
  get shift(): number {
    return Math.round(clamp((this.camera.aspect - 1.6) * 23.6, -9, 9) * 4) / 4;
  }

  /** De la escena a la pantalla, en píxeles de CSS. */
  project([x, y, z]: V3): [number, number] {
    const m = this.camera.viewProj;
    const at = (row: number) => m[row] * x + m[row + 4] * y + m[row + 8] * z + m[row + 12];
    const w = Math.max(at(3), 1e-3);
    return [((at(0) / w + 1) / 2) * this.canvas.clientWidth, ((1 - at(1) / w) / 2) * this.canvas.clientHeight];
  }

  /** La matriz de CSS que apoya sobre la hoja un elemento de `density` píxeles por centímetro. */
  pageMatrix(density: number): string {
    return this.#matrix(this.props.onPage(0, 0), this.props.onPage(PAGE.width, 0), this.props.onPage(0, PAGE.height), PAGE, density);
  }

  /** Lo mismo sobre la tapa cerrada. */
  coverMatrix(density: number): string {
    const side = (PAGE.width - COVER.width) / 2;
    const front = COVER.gap + COVER.thick;
    return this.#matrix(this.props.onPage(side, 0, front), this.props.onPage(side + COVER.width, 0, front), this.props.onPage(side, PAGE.height, front), COVER, density);
  }

  #matrix(corner: V3, right: V3, bottom: V3, { width, height }: { width: number; height: number }, density: number): string {
    const across = scale(sub(right, corner), 1 / (width * density));
    const down = scale(sub(bottom, corner), 1 / (height * density));
    const m = this.camera.viewProj;
    const [w, h] = [this.canvas.clientWidth / 2, this.canvas.clientHeight / 2];
    const column = ([x, y, z]: V3, one: number) => {
      const at = (row: number) => m[row] * x + m[row + 4] * y + m[row + 8] * z + m[row + 12] * one;
      const depth = at(3);
      return [w * (at(0) + depth), h * (depth - at(1)), 0, depth];
    };
    const [a, b, o] = [column(across, 0), column(down, 0), column(corner, 1)];
    // Dividida por la distancia de la esquina, para que los números queden cerca de uno.
    const all = [...a, ...b, 0, 0, o[3], 0, ...o].map((v) => +(v / o[3]).toFixed(9));
    return `matrix3d(${all.join(",")})`;
  }

  /** De un píxel al punto de la escena: contra la mesa, o contra una pared en z = `depth`. */
  unproject(px: number, py: number, depth?: number): V3 {
    const nx = (px / this.canvas.clientWidth) * 2 - 1;
    const ny = 1 - (py / this.canvas.clientHeight) * 2;
    return depth === undefined ? this.camera.onPlane(nx, ny, 0) : this.camera.onWall(nx, ny, depth);
  }

  /** De un píxel al punto que está a esa altura de la mesa. Más allá del fondo sigue por la pared de z = `back`, sin saltos. */
  slide(px: number, py: number, height: number, back: number): V3 {
    const [nx, ny] = [(px / this.canvas.clientWidth) * 2 - 1, 1 - (py / this.canvas.clientHeight) * 2];
    const at = this.camera.onPlane(nx, ny, height);
    return at[2] < back ? this.camera.onWall(nx, ny, back) : at;
  }

  // ---------------------------------------------------------------- cuadro

  wake(): void {
    if (this.#pending || document.hidden) return;
    this.#pending = requestAnimationFrame((now) => this.#tick(now));
  }

  #tick(now: number): void {
    this.#pending = 0;
    const raw = this.#last ? (now - this.#last) / 1000 : 1 / 60;
    // Al despertar después de una pausa se arranca con un paso normal. Y un reloj que va para atrás haría explotar los resortes.
    const dt = raw <= 0 || raw > 0.25 ? 1 / 60 : Math.min(raw, 1 / 20);
    this.#last = now;
    this.#adapt(raw);
    if (this.#step(dt)) this.wake();
    else {
      this.#last = 0;
      this.#film();
    }
  }

  /** Grano de película, de 0 a 1. */
  setGrain(amount: number): void {
    this.#grain = amount;
    this.wake();
  }

  /** Con la escena quieta el grano sigue vivo, a doce cuadros: sólo se repite la última pasada. */
  #film(): void {
    clearTimeout(this.#flicker);
    if (!this.#grain || this.reducedMotion || document.hidden) return;
    this.#flicker = window.setTimeout(() => {
      if (this.#pending) return;
      this.#time += 1 / 12;
      this.#r.present.set({ o: { time: this.#time % 64 } });
      frame(this.#gpu, (f) => f.pass(this.#screen, this.#r.present));
      this.#film();
    }, 1000 / 12);
  }

  #adapt(dt: number): void {
    if (PHONE || dt > 0.25) return;
    this.#slow = clamp(this.#slow + (dt > 0.024 ? 1 : -0.5), 0, 40);
    if (this.#slow >= 40 && this.#quality > 0.55) {
      this.#quality -= 0.15;
      this.#slow = 0;
    }
  }

  /** El teléfono se mide a sí mismo: si a la placa le sobra tiempo, sube la definición; si no llega, la baja y no insiste. */
  #clock(): void {
    const from = performance.now();
    void this.#gpu.gpu.queue.onSubmittedWorkDone().then(() => {
      const took = performance.now() - from;
      this.#busy += (took - this.#busy) * (this.#timed ? 0.12 : 1);
      if (++this.#timed < 24) return;
      if (this.#busy > 13 && this.#quality > 0.55) {
        this.#quality = Math.max(0.55, this.#quality - 0.12);
        this.#slow = 1;
      } else if (this.#busy < 6 && this.#quality < 1 && !this.#slow) this.#quality = Math.min(1, this.#quality + 0.1);
      else return;
      this.#timed = 0;
    });
  }

  /** Para el registro del teléfono: milisegundos de placa por cuadro y con cuánta definición dibuja al moverse. */
  get pace(): { busy: number; quality: number } {
    return { busy: this.#busy, quality: this.#quality };
  }

  #resize(moving: boolean): void {
    const [sw, sh] = this.#screen.size;
    const quick = PHONE && moving && this.#quality < 1;
    // Tope de píxeles: en un monitor 5K la escena se calcula a menos y se amplía.
    const cap = Math.min(1, Math.sqrt(6.2e6 / (sw * sh))) * (quick || !PHONE ? this.#quality : 1);
    const size: [number, number] = [Math.max(16, Math.round(sw * cap)), Math.max(16, Math.round(sh * cap))];
    const name = quick ? "moving" : "still";
    let layers = this.#sets[name];
    if (layers && layers === this.#targets && layers.main.size[0] === size[0] && layers.main.size[1] === size[1]) return;
    const gpu = this.#gpu;
    const at = (n: number): [number, number] => [Math.max(1, size[0] >> n), Math.max(1, size[1] >> n)];
    if (!layers) {
      const make = (n: number) => target(gpu, { size: at(n), format: "rgba16float", label: `nivel-${n}` }) as Offscreen;
      layers = this.#sets[name] = {
        main: target(gpu, { size, format: "rgba16float", depth: true, msaa: true, label: "escena" }) as Offscreen,
        down: [1, 2, 3, 4, 5].map(make),
        up: [2, 3, 4].map(make),
      };
    } else if (layers.main.size[0] !== size[0] || layers.main.size[1] !== size[1]) {
      layers.main.resize(size);
      layers.down.forEach((t, i) => t.resize(at(i + 1)));
      layers.up.forEach((t, i) => t.resize(at(i + 2)));
    }
    this.#targets = layers;
    const { main, down, up } = layers;
    const r = this.#r;
    r.downs.forEach((d, i) => {
      const src = i ? down[i - 1] : main;
      d.set({ src, down: { texel: src.texelSize, knee: 0 } });
    });
    // Sube del nivel más chico al más grande sumando halos.
    r.ups.forEach((u, i) => {
      const below = i === 2 ? down[4] : up[i + 1];
      u.set({ src: down[i + 1], below, up: { texel: below.texelSize, mixing: 0.62 } });
    });
    r.present.set({ src: main, half_res: down[0], quarter_res: down[1], glow: up[0] });
  }

  #step(dt: number): boolean {
    this.#time += dt;
    this.#hooks.frame(dt, this);
    const { camera, board, fire } = this;
    camera.aspect = this.#screen.size[0] / this.#screen.size[1];
    let active = camera.step(dt);
    // Primero los objetos: lo que hay en el cenicero va con él.
    active = this.props.step(dt, this.lobby.target === 0 && this.lobby.value > ENTERING) || active;
    active = board.step(dt) || active;
    active = fire.step(dt, board.bodies, camera.up, this.reducedMotion) || active;
    const swinging = this.trophy.step(dt);
    if (swinging) this.#swung = true;
    active = swinging || active;
    // Los nombres, la tiza y los tantos aparecen recién con la cámara arriba: antes, las cosas todavía les cruzan por encima.
    const waits = this.lobby.value > WRITING && this.lobby.target === 0;
    const written = [...this.lines, ...this.states.map((s) => s.opacity)];
    for (const s of written) s.response = s.target ? 0.5 : 0.24;
    // En el living la mesa se agranda y se achica con la cámara arriba: las sillas van con su borde, y se las vería correrse.
    // En el bar crece enseguida, que atrás no hay nada.
    const { value: lobby, target: to } = this.lobby;
    this.#small.target = this.#room === "bar" ? lobby
      // Yendo y viniendo del cuadro, mientras se mira la pared: el mazo y la radio siguen apoyados.
      : this.trophy.gaze.value > 0.05 ? (to ? smooth(0.85, 1, lobby) : smooth(0.6, 1, lobby))
      : to ? smooth(0.4, 0.95, lobby) : smooth(0, 0.55, lobby);
    for (const ribbon of this.ribbons) active = ribbon.step(dt, waits) || active;
    const springs = [...this.#hems, ...this.#pulls.flatMap((p) => [p.x, p.z, p.turn, p.ruffle]), ...this.#laid, this.#spread, ...this.hover, ...this.ghost, ...this.lines, this.lobby, this.#small, ...this.states.flatMap((s) => [s.opacity, s.change])];
    if (this.#swap) springs.push(this.#swap);
    for (const s of springs) if (s.response > 0 && !(waits && s.target > s.value && written.includes(s))) s.step(dt);
    active = springs.some((s) => !s.settled(2e-3)) || active;
    if (this.#swap && this.#swap.value > 0.997) this.#finishSwap();
    this.#dusk.step(dt);
    if (this.#dark && this.#dusk.value > 0.985) {
      const change = this.#dark;
      this.#dark = null;
      change();
    }
    active = !this.#dusk.settled(2e-3) || active;
    this.#resize(active);
    this.#render();
    if (PHONE && active) this.#clock();
    this.#hooks.drawn?.();
    return active;
  }

  /** Medio ancho y medio fondo de la mesa del living en la partida: lo justo para que no se le vean los bordes en el encuadre de siempre. */
  #reach(): [number, number] {
    const far = (axis: 0 | 1) => Math.max(0, ...this.#seen.map((p) => Math.abs(p[axis]))) + 3;
    return [clamp(far(0), TABLE.x + 24, LIVING_TABLE.x), clamp(far(1), TABLE.z, LIVING_TABLE.z)];
  }

  #region(): { center: V3; radius: number; rect: [number, number, number, number] } {
    const k = clamp(this.lobby.value);
    const { area } = this.board.layout;
    const a: Rect = { ...area, z0: Math.min(area.z0, this.far) };
    const center: V3 = [lerp((a.x0 + a.x1) / 2, 0, k), 0, lerp((a.z0 + a.z1) / 2, 0, k)];
    const radius = lerp(Math.hypot(a.x1 - a.x0, a.z1 - a.z0) / 2 + 2.5, this.props.visible ? 18 : 13.5, k);
    const w = Math.max(a.x1 - a.x0 + 9, 40);
    const h = (w * CONTACT[1]) / CONTACT[0];
    return { center, radius, rect: [center[0] - w / 2, center[2] - h / 2, w, h] };
  }

  #render(): void {
    const r = this.#r;
    const t = this.#targets;
    const { camera, board, fire } = this;
    const { center, radius, rect } = this.#region();

    const cast = this.#cast;
    let moved = this.#recast;
    this.#recast = false;
    const matches = new Float32Array(MAX_MATCHES * MATCH_FLOATS);
    const count = board.write(matches);
    // Con fósforos, ni la cazuela ni los porotos pasan por la placa.
    const beans = !board.boxes.all[3].parked;
    if (renew(cast.matches, matches)) {
      r.matchBuffer.write(matches);
      moved = true;
    }
    const parts = new Float32Array(8 * 16);
    board.boxes.all.forEach((box, i) => box.matrices().forEach((m, j) => parts.set(m, (i * 2 + j) * 16)));
    if (renew(cast.parts, parts)) {
      r.partBuffer.write(parts);
      moved = true;
    }
    r.puffBuffer.write(fire.data);
    const { props } = this;
    const onTable = props.visible ? [r.props] : [];
    if (onTable.length) {
      const places = new Float32Array(PROP_PARTS * 16);
      props.matrices(places);
      if (renew(cast.places, places)) {
        r.propBuffer.write(places);
        moved = true;
      }
    }
    const ribbons = this.ribbons.flatMap((ribbon, i) => {
      const vertices = ribbon.take();
      if (vertices) {
        moved = true;
        for (const geo of r.ribbons[i].meshes) geo.write(vertices);
        r.ribbons[i].main.set({ ribbon: { half: lerp(0.35, ribbon.half, clamp(ribbon.unroll.value)) } });
      }
      return ribbon.visible ? [r.ribbons[i]] : [];
    });

    const lightProj = mul(ortho(-radius, radius, -radius, radius, 4, 66), lookAt(add(center, scale(SUN, 36)), center));
    const top: M4 = new Float32Array([
      2 / rect[2], 0, 0, 0, 0, 0, 0, 0, 0, -2 / rect[3], 0, 0, (-2 * rect[0]) / rect[2] - 1, (2 * rect[1]) / rect[3] + 1, 0.5, 1,
    ]);
    if (renew(cast.shown, [...count, onTable.length, ...this.ribbons.map((ribbon) => +ribbon.visible)])) moved = true;
    const reshade = renew(cast.light, lightProj) || moved;
    const retouch = renew(cast.top, top) || moved;
    const dim = 1 - 0.5 * fire.heat;
    const lobby = clamp(this.lobby.value);
    // La luz de la recepción también le da a la mesa.
    const saladillo = this.#room === "saladillo" ? this.#living : null;
    const [ambient, lamps] = [level(this.#wall.light.ambient), level(this.#wall.light.lamps)];
    // Por las ventanas del living entra mucho: para arriba va de a poco, y para abajo llega casi a la noche.
    const house = lerp(1, !saladillo ? 0.14 + 0.86 * ambient : ambient > 1 ? ambient ** 0.4 : 0.05 + 0.95 * ambient, lobby);
    // En el living, además, la luz cálida de la casa, que no depende de la del día.
    const warm = saladillo ? lamps * lobby : 0;
    // En juego la mesa llega más allá del cuadro; en la recepción se le ve el borde del fondo.
    // En el living crece sólo lo que se ve, y las sillas y la chimenea retroceden con su borde.
    const [wide, deepest] = saladillo ? this.#reach() : [TABLE.x + 100, TABLE.z + 46];
    const small = clamp(this.#small.value);
    const size = [lerp(wide, TABLE.x + 24, small), lerp(deepest, TABLE.z, small)];
    const back = size[1] - TABLE.z;
    r.scene.set({
      view_proj: camera.viewProj,
      light_proj: lightProj,
      eye: [...camera.eye, 0.95 * clamp(Math.max(...this.board.boxes.showing.map((s) => s.lift.value)))],
      light: [...SUN, dim * house],
      // Va dividida por la del día porque el shader las multiplica: los reflejos de las ventanas sí se van con el sol.
      light_color: [10.6 + (8.4 * warm) / house, 9.3 + (5.6 * warm) / house, 7.5 + (2.8 * warm) / house, saladillo ? 1 + back : 0],
      ambient: [dim * (0.62 * house + 0.4 * warm), dim * (0.56 * house + 0.27 * warm), dim * (0.5 * house + 0.14 * warm), this.#time],
      shadow: [1 / SHADOW, 0.34 / (radius * 2), ...SHADOW_TAPS],
      contact: rect,
      fire: fire.lights,
      flame: this.#flame,
    });
    if (reshade) for (const d of [...r.matches.map((m) => m.shadow), r.smallShadow, r.bigShadow, r.bowlShadow, r.propShadow, ...r.ribbons.map((x) => x.shadow)]) d.set({ view: { proj: lightProj } });
    if (retouch) for (const d of [...r.matches.map((m) => m.contact), r.smallContact, r.bigContact, r.bowlContact, r.propContact, ...r.ribbons.map((x) => x.contact)]) d.set({ view: { proj: top } });

    const { layout } = board;
    const box = (n: Rect) => [n.x0, n.z0, n.x1 - n.x0, n.z1 - n.z0];
    const ghost = (i: 0 | 1) => [this.ghostAt[i].x, this.ghostAt[i].z, this.ghostAt[i].yaw, this.ghost[i].value];
    const { radio, libreta, mazo, cenicero } = props.all;
    const cloths = [0, 1, 2].map((i) => pulled(this.#hem(i), this.clothPull(i)));
    this.#onTable({
      board: {
        size: [size[0], size[1], this.#swap ? clamp(this.#swap.value) : 0, this.reducedMotion ? 1 : 0],
        kinds: [KIND[this.#surface], KIND[this.#nextSurface], this.#cloth && this.#spread.value > 0.004 ? 1 : 0, 0],
        // Sin mantel, cada tela espera fuera de cuadro por su lado, aunque se la haya arrastrado hasta el medio.
        hems: cloths.map(({ n, t }, i) => {
          const away = Math.max(46, ...this.#seen.map(([x, z]) => x * n[0] + z * n[1] + 4 - t));
          return [n[0], n[1], t + (1 - Math.min(this.#spread.value, this.#laid[i].value)) * away, i + 1];
        }),
        // Del lado de quien mira, el borde queda siempre afuera del cuadro mientras la cámara sube o baja.
        slides: [...cloths.map((c) => c.slide), 46 * smooth(0.28, 0.53, camera.elevation.value)],
        ruffles: [...this.#pulls.map((p) => clamp(p.ruffle.value)), 0],
        states: layout.states.map(box),
        state_ink: this.states.flatMap((n) => [clamp(n.opacity.value), clamp(n.change.value)]),
        lines: layout.lines,
        line_alpha: [this.lines[0].value, this.lines[1].value, this.lines[1].value, 0],
        ghosts: [ghost(0), ghost(1)],
        hover: [this.hover[0].value, this.hover[1].value, ...(layout.source === "cazuela" ? [1.06, 0.86] : [MATCH_LENGTH, 0.2])],
        glass: [cenicero.x.value, cenicero.z.value, Math.max(0, cenicero.y.value), cenicero.yaw.value],
        glass_look: [props.glass ? 1 : 0, cenicero.glow.value, saladillo ? dim * house : 0, saladillo ? dim * warm : 0],
      },
    });
    const { all } = board.boxes;
    const boxLook = { glow: all.map((b) => b.glow.value), team: all.map((b) => b.team) };
    r.bowl.set({ look: { glow: all[3].glow.value } });
    for (const d of [r.smallBoxes, r.bigBox]) d.set({ look: boxLook });
    r.props.set({ look: { glow: [radio.glow.value, libreta.glow.value, mazo.glow.value, 0], power: props.power.value, finish: [...this.#finish], lamp: Math.max(0.58 * lobby, 0.95 * clamp(mazo.shown.lift.value)) } });
    // El foco va a la mesa o, si la caja está en el aire, a la caja.
    // Con la libreta corrida al fondo, se enfoca allá: es lo que hay que leer.
    const deep = lerp(1.5, Math.min(1.5, libreta.z.value + 2), lobby);
    const sharp = Math.hypot(camera.eye[0], camera.eye[1] - 1, camera.eye[2] - deep);
    // Lo que se está mostrando en el aire: la caja o el mazo, el que esté más arriba.
    const shown = [...board.boxes.showing, mazo.shown].reduce((a, b) => (b.lift.value > a.lift.value ? b : a));
    const exposure = lerp(1.08, 1.45, lobby);
    r.present.set({
      o: {
        size: this.#screen.size, exposure: exposure * (1 - clamp(this.#dusk.value)), bloom: 0.045 + 0.07 * fire.heat,
        focus: [lerp(lerp(sharp, Math.hypot(...sub(shown.aloft, camera.eye)), clamp(shown.lift.value)), Math.abs(this.trophy.at[2] - camera.eye[2]), clamp(this.trophy.gaze.value)), 3.2, lobby * (saladillo ? 0.12 : 0.36), lerp(0.42, saladillo ? 0.3 : 0.58, lobby)],
        time: this.#time % 64,
        grain: this.#grain,
        grain_size: Math.max(1, (this.#screen.size[0] / Math.max(1, this.canvas.clientWidth)) * 1.15),
      },
    });

    // En pantallas anchas la puerta y el cuadro se abren; en angostas se arriman al centro.
    const { shift } = this;
    const { trophy } = this;
    const rehung = shift !== this.#barShift || this.#wallChanged;
    // Mientras se hamaca, en el teléfono la sombra del cuadro espera: se vuelve a hacer cuando se queda quieto.
    const lean = trophy.shown ? trophy.tilt.value : Number.POSITIVE_INFINITY;
    const relight = !saladillo && lobby > 0.02 && (rehung || (lean !== this.#lean && (!PHONE || trophy.tilt.settled())));
    if (relight) this.#lean = lean;
    if (!saladillo && lobby > 0.02 && (rehung || relight || this.#swung)) {
      this.#swung = false;
      const { light, pennants, frames } = this.#wall;
      if (rehung) {
        this.#barShift = shift;
        this.#wallChanged = false;
        this.#hung = [
          ...PENNANTS.map((p) => {
            const [x, y] = pennants[p.id] ?? [p.x, p.y];
            return [hang(x, shift), y, 0, 0];
          }),
          ...FRAMES.map((p) => {
            const [x, y] = frames[p.id] ?? [p.x, p.y];
            return [hang(x, shift, frameNear(shift)), framed(p, x, shift, this.camera.aspect < UPRIGHT) ? y : 400, 0, 0];
          }),
        ];
      }
      const high = trophy.shown ? trophy.at[1] : 400;
      r.barUniform.set({
        shift: [shift, level(light.ambient), level(light.lamps), 0],
        hung: [...this.#hung, [trophy.at[0], high, trophy.tilt.value, TROPHY_HALF[1] + 0.3], [trophy.at[0], high, 0, 0]],
        win: [clamp(trophy.lamp.value, 0, 1.2), trophy.written, 0, 0],
      });
    }

    const indoors = saladillo && (lobby > 0.02 || camera.orbit.turned);
    if (indoors) {
      this.#swung = false;
      const [x, y] = trophy.at;
      saladillo.set({ day: house, lamps: warm, time: this.#time, hung: [x, trophy.shown ? y : 4000, trophy.tilt.value, TROPHY_HALF[1] + 0.3], win: [clamp(trophy.lamp.value, 0, 1.2), trophy.written], back });
    }

    frame(this.#gpu, (f) => {
      if (relight) f.pass({ target: r.barShadow, clear: [0, 0, 0, 1] }, r.barDepth);
      if (reshade) f.pass({ target: r.shadow, clear: [0, 0, 0, 1] }, (p) => {
        p.draw(r.smallShadow);
        p.draw(r.bigShadow);
        if (beans) p.draw(r.bowlShadow);
        if (onTable.length) p.draw(r.propShadow);
        for (const ribbon of ribbons) p.draw(ribbon.shadow);
        r.matches.forEach((m, i) => count[i] && p.draw(m.shadow, { instances: count[i] }));
      });
      if (retouch) f.pass({ target: r.contact, clear: [0, 0, 0, 0] }, (p) => {
        p.draw(r.smallContact);
        p.draw(r.bigContact);
        if (beans) p.draw(r.bowlContact);
        if (onTable.length) p.draw(r.propContact);
        for (const ribbon of ribbons) p.draw(ribbon.contact);
        r.matches.forEach((m, i) => count[i] && p.draw(m.contact, { instances: count[i] }));
      });
      if (retouch) f.pass(r.contactB, r.blurH);
      if (retouch) f.pass(r.contact, r.blurV);
      f.pass({ target: t.main, clear: [0.012, 0.009, 0.0075, 90] }, (p) => {
        p.draw(r.table);
        for (const ribbon of ribbons) p.draw(ribbon.main);
        p.draw(r.smallBoxes);
        p.draw(r.bigBox);
        if (beans) p.draw(r.bowl);
        for (const d of onTable) p.draw(d);
        r.matches.forEach((m, i) => count[i] && p.draw(m.main, { instances: count[i] }));
        if (props.glass) p.draw(r.glass);
        // Después de la mesa: lo que ella tapa ya no se calcula.
        if (indoors) for (const d of saladillo.all) p.draw(d);
        else if (!saladillo && lobby > 0.02) p.draw(r.bar);
        if (fire.count) p.draw(r.flames, { instances: fire.count });
      });
      r.downs.forEach((d, i) => f.pass(t.down[i], d));
      for (let i = r.ups.length - 1; i >= 0; i--) f.pass(t.up[i], r.ups[i]);
      f.pass(this.#screen, r.present);
    });
  }

  dispose(): void {
    clearTimeout(this.#flicker);
    cancelAnimationFrame(this.#pending);
    this.#gpu.dispose();
  }
}
