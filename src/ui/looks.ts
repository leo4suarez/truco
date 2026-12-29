import { BOX_IDS, ROOM_IDS, ZOOM, type BoxId, type BoxMode, type CounterId, type Deck, type DeckId, type HeadId, type Kit, type PadId, type RoomId, type SettingsStore, type SoundPack, type TableId } from "../app/settings.ts";
import type { Side } from "../app/rules.ts";
import type { Stage } from "../scene/stage.ts";
import { DECKS } from "../scene/deck.ts";
import { PADS } from "../scene/cover-art.ts";
import { BOXES, HEADS, headColor } from "../scene/styles.ts";
import { choice, h, icon, slider, svg, toggle } from "./dom.ts";
import bar from "../assets/menu/ambiente-bar.webp";
import saladillo from "../assets/menu/ambiente-saladillo.webp";

const ROOM_ART: Record<RoomId, string> = { bar, saladillo };

const ROOMS: Record<RoomId, string> = { bar: "El bar", saladillo: "Saladillo" };
const TABLES: Record<TableId, string> = {
  nogal: "Nogal gastado", rustica: "Tablones rústicos", "nogal-mantel": "Nogal con mantel a los costados", mantel: "Mantel a cuadros", pano: "Paño verde", cuero: "Cuero marrón",
};
const PACKS: { value: SoundPack; label: string }[] = [
  { value: "madera", label: "Madera" },
  { value: "bombo", label: "Bombo legüero" },
  { value: "suave", label: "Paño" },
];

const keys = <K extends string>(record: Record<K, unknown>) => Object.keys(record) as K[];

/** Los fósforos de las muestras son dibujos chicos que leen el color de la punta de `--punta`. */
const paintHead = (el: HTMLElement | SVGElement, head: HeadId) => el.style.setProperty("--punta", headColor(head));

/** Un fósforo de 44 de largo con el centro en (x, y), mirando hacia `turn` grados. */
const STICK = (x: number, y: number, turn: number) =>
  `<g transform="translate(${x} ${y}) rotate(${turn})"><path class="palito" d="M-22 0H18"/><ellipse class="punta" cx="18.5" cy="0" rx="4.4" ry="2.5"/></g>`;

/** Cuadrado y diagonal, como quedan en la mesa. */
const SQUARE = (y: number) =>
  STICK(-25.6, y, -88) + STICK(0, y - 25.6, 1.5) + STICK(25.6, y, 91) + STICK(0, y + 25.6, 178) + STICK(0, y, -45);

/** Un poroto visto de arriba, con la pancita para abajo antes de girarlo. */
const BEAN = (x: number, y: number, turn: number) =>
  `<g transform="translate(${x} ${y}) rotate(${turn})"><path class="poroto" d="M-9.600 .6C-10-4.600-5.400-6.200-2-4.900-.700-4.400.700-4.400 2-4.900 5.400-6.200 10-4.600 9.600.6 9.200 5 4.600 6.700 0 6.700S-9.200 5-9.600.6Z"/><path class="panza" d="M-8.700 1.900C-7.200 4.900-3.600 5.900 0 5.900S7.200 4.900 8.700 1.900C8.400 5.200 4.400 6.700 0 6.700S-8.400 5.200-8.700 1.900Z"/><ellipse class="brillo" cx="-4.900" cy="-1.300" rx="2.700" ry="1.200" transform="rotate(-14 -4.900 -1.300)"/></g>`;

/** Cinco, como en un dado. */
const FIVE = (y: number) => BEAN(-15, y - 15, -52) + BEAN(15, y - 14, 38) + BEAN(14, y + 15, -41) + BEAN(-15, y + 14, 50) + BEAN(0, y, -80);

const GROUPS: Record<CounterId, (y: number) => string> = { fosforos: SQUARE, porotos: FIVE };

const squaresSample = (count: 1 | 2, counter: CounterId = "fosforos") =>
  count === 1 ? svg("-32 -32 64 64", "sample board", GROUPS[counter](0)) : svg("-32 -62 64 124", "sample board", GROUPS[counter](-30) + GROUPS[counter](30));

/** Los colores del fuego que hace esa punta. */
function paintFlame(el: SVGElement, id: HeadId): void {
  const { mid, core } = HEADS[id].fire;
  const css = (tone: readonly number[]) => {
    const top = Math.max(...tone);
    return `rgb(${tone.map((v) => Math.round((v / top) ** 0.4545 * 255)).join(" ")})`;
  };
  el.style.setProperty("--llama", css(mid));
  el.style.setProperty("--corazon", css(core));
  paintHead(el, id);
}

/** La punta prendida, con el fuego que hace ese color. */
function headSample(id: HeadId): SVGSVGElement {
  const el = svg("0 0 40 46", "sample head", `
    <path class="llama" d="M20 2c1.8 6.4 9.6 11.6 9.6 20.2a9.6 9.6 0 0 1-19.2 0C10.4 13.6 18.2 8.4 20 2Z"/>
    <path class="corazon" d="M20 12.5c.9 3.7 5.2 6.2 5.2 11a5.2 5.2 0 0 1-10.4 0c0-4.800 4.3-7.3 5.2-11Z"/>
    <path class="palito" d="M20 46V30"/><ellipse class="punta" cx="20" cy="28" rx="3.7" ry="5.6"/>`);
  paintFlame(el, id);
  return el;
}

const roomSample = (id: RoomId) => h("img", { class: "sample room", src: ROOM_ART[id], width: 312, height: 168, alt: "", draggable: "false" });

const boxSample = (id: BoxId) => h("img", { class: "sample box", src: BOXES[id].art, width: 1536, height: 1024, alt: "", draggable: "false" });

/** Color de una cara de la caja, para dibujarla en el panel. */
const flat = (tone: readonly number[]) => `rgb(${tone.map((v) => Math.round(v ** 0.4545 * 255)).join(" ")})`;

/** Dónde van las cajas, cerradas: una de cada lado de la raya, o una más grande en el medio. */
function placeSample(mode: BoxMode): { el: HTMLElement; paint: (kits: Readonly<[Kit, Kit]>) => void } {
  const sides: Side[] = mode === "lados" ? [0, 1] : [0];
  const labels = sides.map(() => h("img", { alt: "", draggable: "false" }));
  const boxes = labels.map((label) => h("span", { class: "cerrada" }, h("span", {}, label), h("i", {})));
  const el = h("span", { class: `sample places ${mode}`, "aria-hidden": "true" }, ...boxes);
  const paint = (kits: Readonly<[Kit, Kit]>) =>
    sides.forEach((side, i) => {
      const { art, tall, side: edge, striker } = BOXES[kits[side].box];
      labels[i].src = art;
      boxes[i].classList.toggle("parada", !!tall);
      boxes[i].style.setProperty("--canto", flat(edge));
      boxes[i].style.setProperty("--raspador", flat(striker));
    });
  return { el, paint };
}

/** El mazo visto de arriba: suelto, o asomado de su caja. */
function deckSample(): { el: HTMLElement; paint: (deck: Deck) => void } {
  const box = h("img", { alt: "", draggable: "false", loading: "lazy" });
  const el = h("span", { class: "sample mazo", "aria-hidden": "true" }, h("i", {}), box);
  return {
    el,
    paint: ({ color, cased }) => {
      const { art, back: [one, two, paper] } = DECKS[color];
      if (cased) box.src = art;
      box.hidden = !cased;
      el.classList.toggle("en-caja", cased);
      for (const [name, tone] of [["--tinta", one], ["--otra", two], ["--papel", paper]]) el.style.setProperty(name, tone);
    },
  };
}

const padSample = (id: PadId) => h("img", { class: "sample tapa", src: PADS[id].thumb, width: 240, height: 310, alt: "", draggable: "false" });

/** Desplegable de Estética. Hay uno solo abierto a la vez. */
function fold(className: string, picture: HTMLElement, name: string, ...body: HTMLElement[]): { el: HTMLDetailsElement; title: HTMLElement; summary: HTMLElement } {
  const title = h("strong", {}, name);
  const summary = h("small", {});
  const el = h("details", { class: `fold kit ${className}`, name: "vestir" }, h("summary", {}, picture, h("span", {}, title, summary), icon("down")), h("div", { class: "kit-body" }, ...body));
  return { el, title, summary };
}

/** El mazo: primero si va suelto o en su caja, y después de qué color. Los colores se muestran como se eligió arriba. */
function deckPanel(settings: SettingsStore): { el: HTMLDetailsElement; paint: () => void } {
  const { deck } = settings.value;
  const deal = (part: Partial<Deck>) => settings.set("deck", { ...settings.value.deck, ...part });
  const icon = deckSample();
  const colors = Object.fromEntries(keys(DECKS).map((id) => [id, deckSample()])) as Record<DeckId, ReturnType<typeof deckSample>>;
  const [loose, cased] = [deckSample(), deckSample()];
  const labels = Object.fromEntries(keys(DECKS).map((id) => [id, h("span", {})])) as Record<DeckId, HTMLElement>;
  const tint = choice({ name: "mazo", legend: "Color", className: "cards", value: deck.color, options: keys(DECKS).map((id) => ({ value: id, label: labels[id], sample: colors[id].el })), onPick: (color) => deal({ color }) });
  const { el, summary } = fold(
    "naipes", icon.el, "Mazo de cartas",
    choice({ name: "estuche", legend: "Cómo va en la mesa", className: "cards", value: deck.cased ? "caja" : "suelto", options: [{ value: "suelto", label: "Suelto", sample: loose.el }, { value: "caja", label: "En su caja", sample: cased.el }], onPick: (how) => deal({ cased: how === "caja" }) }).el,
    tint.el,
  );
  return {
    el,
    paint: () => {
      const now = settings.value.deck;
      icon.paint(now);
      for (const id of keys(DECKS)) colors[id].paint({ ...now, color: id });
      loose.paint({ ...now, cased: false });
      cased.paint({ ...now, cased: true });
      for (const id of keys(DECKS)) labels[id].textContent = now.cased ? DECKS[id].caseName : `Mazo ${DECKS[id].name.toLowerCase()}`;
      summary.textContent = `${DECKS[now.color].name}, ${now.cased ? "en su caja" : "suelto"}`;
    },
  };
}

/** La tapa de la libreta del menú. */
function padPanel(settings: SettingsStore): { el: HTMLDetailsElement; paint: () => void } {
  const icon = h("img", { alt: "", draggable: "false" });
  const { el, summary } = fold("libreta", icon, "Portada del anotador", choice({ name: "portada", legend: "Portada del anotador", hideLegend: true, className: "cards", value: settings.value.pad, options: keys(PADS).map((id) => ({ value: id, label: PADS[id].name, sample: padSample(id) })), onPick: (id) => settings.set("pad", id) }).el);
  return {
    el,
    paint: () => {
      const { name, thumb } = PADS[settings.value.pad];
      icon.src = thumb;
      summary.textContent = name;
    },
  };
}

/** El dibujo del desplegable: la etiqueta, derecha aunque la caja se lea parada. */
function labelIcon(): { el: HTMLImageElement; paint: (id: BoxId) => void } {
  const el = h("img", { alt: "", draggable: "false" });
  return {
    el,
    paint: (id) => {
      el.src = BOXES[id].art;
      el.classList.toggle("parada", !!BOXES[id].tall);
    },
  };
}

/** La caja del medio, que es una sola para los dos: la del primer equipo. */
function middlePanel(settings: SettingsStore, onFront: (side: Side) => void): { el: HTMLDetailsElement; paint: () => void } {
  const label = labelIcon();
  const box = choice({ name: "caja-medio", legend: "Caja del medio", hideLegend: true, className: "cards", value: settings.value.kits[0].box, options: BOX_IDS.map((id) => ({ value: id, label: BOXES[id].name, sample: boxSample(id) })), onPick: (id) => settings.dress(0, { box: id }) });
  const { el, summary } = fold("medio", h("span", { class: "que" }, label.el), "Caja del medio", box.el);
  el.addEventListener("toggle", () => el.open && onFront(0));
  return {
    el,
    paint: () => {
      const { kits, boxMode } = settings.value;
      el.hidden = boxMode !== "centro";
      if (el.hidden) el.open = false;
      box.set(kits[0].box);
      label.paint(kits[0].box);
      summary.textContent = BOXES[kits[0].box].name;
    },
  };
}

/** Desplegable de un equipo: su caja, si tiene una propia, y el color de la punta. */
function kitPanel(side: Side, settings: SettingsStore, onFront: (side: Side) => void): { el: HTMLDetailsElement; paint: () => void; name: (name: string) => void } {
  const kit = settings.value.kits[side];
  const dress = (part: Partial<Kit>) => {
    onFront(side);
    settings.dress(side, part);
  };
  const box = choice({ name: `caja-${side}`, legend: "Caja", className: "cards", value: kit.box, options: BOX_IDS.map((id) => ({ value: id, label: BOXES[id].name, sample: boxSample(id) })), onPick: (id) => dress({ box: id }) });
  const head = choice({ name: `punta-${side}`, legend: "Color de la punta y del fuego", className: "cards four", value: kit.head, options: keys(HEADS).map((id) => ({ value: id, label: HEADS[id].name, sample: headSample(id) })), onPick: (id) => dress({ head: id }) });

  const label = labelIcon();
  const tip = headSample(kit.head);
  const { el, title, summary } = fold("equipo", h("span", { class: "que" }, label.el, tip as unknown as HTMLElement), "", box.el, head.el);
  el.addEventListener("toggle", () => el.open && onFront(side));

  return {
    el,
    name: (name) => (title.textContent = name ? `Equipo ${side + 1}: ${name}` : `Equipo ${side + 1}`),
    paint: () => {
      const { kits, boxMode } = settings.value;
      const mine = kits[side];
      const shared = boxMode === "centro";
      const { name } = BOXES[mine.box];
      const point = `unta ${HEADS[mine.head].name.toLowerCase()}`;
      // Con una sola caja en el medio, lo propio de cada equipo es la punta.
      box.el.hidden = label.el.hidden = shared;
      tip.toggleAttribute("hidden", !shared);
      box.set(mine.box);
      label.paint(mine.box);
      paintFlame(tip, mine.head);
      summary.textContent = shared ? `P${point}` : mine.head === "original" ? name : `${name}, p${point}`;
    },
  };
}

/** Lo que se está eligiendo, para mostrarlo de cerca en el menú. */
export type Dressed = "caja" | "mazo" | "portada";

interface Hooks {
  /** Que se escuche cómo cae un fósforo. */
  preview(): void;
  /** Se está vistiendo a este equipo: que se vea en la mesa. */
  front(side: Side): void;
  /** Se abrió o se cerró un desplegable: hay otra cosa para mostrar. */
  dressing(): void;
}

export interface Looks {
  el: HTMLElement;
  paintWood(stage: Stage): Promise<void>;
  names(names: readonly [string, string]): void;
  /** Abre el desplegable de ese equipo, o el de la caja del medio. Con porotos va a la elección de con qué se anota. */
  dress(side: Side): void;
  /** Cierra todos. */
  fold(): void;
  readonly dressed: Dressed;
  /** Dentro de una partida la libreta no está: la portada se elige sólo desde el menú. */
  playing(on: boolean): void;
}

/** Todo cambia en el momento sobre la mesa que se ve al lado. */
export function looksPanel(settings: SettingsStore, hooks: Hooks): Looks {
  const v = settings.value;
  const woods = Object.fromEntries(keys(TABLES).map((id) => [id, h("canvas", { class: "sample", width: 312, height: 168, "aria-hidden": "true" })])) as Record<TableId, HTMLCanvasElement>;

  const music = toggle({ label: "Música", value: v.music, onChange: (on) => settings.set("music", on) });
  const sound = toggle({ label: "Sonidos de la mesa", value: v.sound, onChange: (on) => settings.set("sound", on) });
  const volume = h("input", { type: "range", min: 0, max: 100, value: Math.round(v.musicVolume * 100), "aria-label": "Volumen de la música" });
  const fill = () => volume.style.setProperty("--fill", `${volume.value}%`);
  fill();
  volume.addEventListener("input", () => {
    fill();
    settings.set("musicVolume", Number(volume.value) / 100);
  });
  const zoom = slider({
    label: "Zoom de la mesa",
    min: ZOOM.min * 100,
    max: ZOOM.max * 100,
    value: Math.round(v.zoom * 100),
    // Cerca del valor de fábrica se engancha solo.
    snap: Math.round(settings.factory.zoom * 100),
    onInput: (percent) => settings.set("zoom", percent / 100),
  });
  const grain = slider({ label: "Grano de película", min: 0, max: 100, value: Math.round(v.grain * 100), onInput: (percent) => settings.set("grain", percent / 100) });
  const kits = ([0, 1] as const).map((side) => kitPanel(side, settings, hooks.front));
  const deck = deckPanel(settings);
  const pad = padPanel(settings);
  const middle = middlePanel(settings, hooks.front);
  const folds = [middle, ...kits, deck, pad];
  for (const { el } of folds) el.addEventListener("toggle", () => hooks.dressing());
  const places = { lados: placeSample("lados"), centro: placeSample("centro") };
  // Con qué se anota manda sobre lo que sigue: las cajas y las puntas son cosa de los fósforos.
  const counter = choice<CounterId>({ name: "cuenta", legend: "Con qué se anota", className: "cards", value: v.counter, options: [{ value: "fosforos", label: "Con fósforos", sample: squaresSample(1) }, { value: "porotos", label: "Con porotos", sample: squaresSample(1, "porotos") }], onPick: (id) => settings.set("counter", id) });
  const place = choice<BoxMode>({ name: "lugar", legend: "Cajas de fósforos", className: "cards", value: v.boxMode, options: [{ value: "lados", label: "Una por lado", sample: places.lados.el }, { value: "centro", label: "Una grande al medio", sample: places.centro.el }], onPick: (mode) => settings.set("boxMode", mode) });
  const whose = h("h3", {});
  const boxes = h("section", { class: "cajas" }, place.el, h("div", { class: "kits" }, whose, middle.el, ...kits.map((kit) => kit.el)));
  const groups = [h("span", {}), h("span", {})];
  const boards = choice({ name: "tablero", legend: "Tablero de las partidas a 30", className: "cards", value: `${v.view}`, options: [{ value: "15", label: "De a 15, más grandes", sample: groups[0] }, { value: "30", label: "Los 30 a la vista", sample: groups[1] }], onPick: (view) => settings.set("view", view === "30" ? 30 : 15) });

  const tidy = h("button", { type: "button", class: "tidy", on: { click: () => settings.tidy() } }, "Volver todo a su lugar en la mesa");
  tidy.hidden = !settings.untidy;

  settings.onChange((value, changed) => {
    if (changed === "moved" || changed === "cloth" || changed === "bare") tidy.hidden = !settings.untidy;
    if (changed === "music") music.set(value.music);
    if (changed === "sound") sound.set(value.sound);
    if (changed === "kits" || changed === "boxMode" || changed === "counter" || changed === "table" || changed === "room" || changed === "deck" || changed === "pad") paint();
  });

  const rooms = choice({ name: "ambiente", legend: "Ambiente", className: "cards", value: v.room, options: ROOM_IDS.map((id) => ({ value: id, label: ROOMS[id], sample: roomSample(id) })), onPick: (id) => settings.go(id) });
  const turn = h("p", { class: "tip" }, "En Saladillo podés mirar alrededor: arrastrá la escena para girarla.");
  const tables = choice({ name: "mesa", legend: "Mesa", className: "cards", value: v.table, options: keys(TABLES).map((id) => ({ value: id, label: TABLES[id], sample: woods[id] })), onPick: (id) => settings.lay(id) });
  const things = h("h3", {});
  const el = h(
    "div",
    { class: "looks" },
    rooms.el,
    turn,
    tables.el,
    zoom,
    grain,
    counter.el,
    boxes,
    h("section", { class: "kits" }, things, deck.el, pad.el),
    tidy,
    boards.el,
    h(
      "section",
      { class: "sounds" },
      h("h3", {}, "Sonido"),
      music.el,
      volume,
      sound.el,
      choice({ name: "golpe", legend: "Cómo suena al caer", hideLegend: true, className: "cards three", value: v.soundPack, options: PACKS, onPick: (pack) => { settings.set("soundPack", pack); hooks.preview(); } }).el,
    ),
  );

  let shown: CounterId | null = null;
  function paint(): void {
    const { kits: dressed, table, room, counter: what, boxMode } = settings.value;
    // Cambiar de ambiente cambia también la mesa.
    rooms.set(room);
    tables.set(table);
    turn.hidden = room === "bar";
    for (const each of folds) each.paint();
    for (const each of Object.values(places)) each.paint(dressed);
    boxes.hidden = what === "porotos";
    if (boxes.hidden) for (const { el } of [middle, ...kits]) el.open = false;
    whose.textContent = boxMode === "centro" ? "Caja del medio y puntas" : "Caja de cada equipo";
    if (shown !== what) groups.forEach((group, i) => group.replaceChildren(squaresSample(i ? 2 : 1, what)));
    shown = what;
    for (const { el } of [boards, counter]) paintHead(el, dressed[0].head);
    // Las muestras van apoyadas sobre la mesa elegida.
    el.style.setProperty("--madera", `var(--madera-${table})`);
  }
  paint();

  return {
    el,
    dress: (side) => {
      const { counter: what, boxMode } = settings.value;
      const mine = what === "porotos" ? null : boxMode === "centro" ? middle.el : kits[side].el;
      for (const { el } of folds) el.open = el === mine;
      hooks.front(side);
      (mine ?? counter.el).scrollIntoView({ block: "start" });
    },
    fold: () => folds.forEach(({ el }) => (el.open = false)),
    get dressed() {
      return deck.el.open ? "mazo" : pad.el.open && !pad.el.hidden ? "portada" : "caja";
    },
    playing: (on) => {
      pad.el.hidden = on;
      if (on) pad.el.open = false;
      things.textContent = on ? "El mazo" : "El mazo y el anotador";
    },
    names: (names) => names.forEach((name, i) => kits[i].name(name)),
    paintWood: async (stage) => {
      for (const id of keys(TABLES)) {
        const wood = woods[id];
        wood.getContext("2d")!.putImageData(await stage.woodSwatch(id, wood.width, wood.height), 0, 0);
        el.style.setProperty(`--madera-${id}`, `url(${wood.toDataURL("image/jpeg", 0.85)})`);
      }
    },
  };
}
