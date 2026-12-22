import { ZOOM, type BoxId, type BoxMode, type HeadId, type Kit, type MatchId, type SettingsStore, type SoundPack, type TableId } from "../app/settings.ts";
import type { Side } from "../app/rules.ts";
import type { Stage } from "../scene/stage.ts";
import { BOXES, HEADS, MATCHES, headColor } from "../scene/styles.ts";
import { choice, h, icon, slider, svg, toggle } from "./dom.ts";

const TABLES: Record<TableId, string> = {
  nogal: "Nogal gastado", rustica: "Tablones rústicos", "nogal-mantel": "Nogal con mantel a los costados", mantel: "Mantel a cuadros", pano: "Paño verde",
};
const PACKS: { value: SoundPack; label: string }[] = [
  { value: "madera", label: "Madera" },
  { value: "bombo", label: "Bombo legüero" },
  { value: "suave", label: "Paño" },
];

const keys = <K extends string>(record: Record<K, unknown>) => Object.keys(record) as K[];

/** Muestras: dibujos chicos que leen los colores de `--palito`, `--raya-palito` y `--punta`. */
const paintMatch = (el: HTMLElement, match: MatchId, head: string) => {
  const { stick, stripe } = MATCHES[match].swatch;
  el.style.setProperty("--palito", stick);
  el.style.setProperty("--raya-palito", stripe ?? "transparent");
  el.style.setProperty("--punta", head);
};

/** Un fósforo de 44 de largo con el centro en (x, y), mirando hacia `turn` grados. */
const MATCH = (x: number, y: number, turn: number) =>
  `<g transform="translate(${x} ${y}) rotate(${turn})"><path class="palito" d="M-22 0H18"/><path class="raya" d="M-20 0H16"/><ellipse class="punta" cx="18.5" cy="0" rx="4.4" ry="2.5"/></g>`;

/** Cuadrado y diagonal, como quedan en la mesa. */
const SQUARE = (y: number) =>
  MATCH(-25.6, y, -88) + MATCH(0, y - 25.6, 1.5) + MATCH(25.6, y, 91) + MATCH(0, y + 25.6, 178) + MATCH(0, y, -45);

const matchSample = () => svg("-30 -9 60 18", "sample match", MATCH(0, 0, 0));
const squaresSample = (count: 1 | 2) =>
  count === 1 ? svg("-32 -32 64 64", "sample board", SQUARE(0)) : svg("-32 -62 64 124", "sample board", SQUARE(-30) + SQUARE(30));

/** La punta prendida, con el fuego que hace ese color. */
function headSample(id: HeadId): SVGSVGElement {
  const el = svg("0 0 40 46", "sample head", `
    <path class="llama" d="M20 2c1.8 6.4 9.6 11.6 9.6 20.2a9.6 9.6 0 0 1-19.2 0C10.4 13.6 18.2 8.4 20 2Z"/>
    <path class="corazon" d="M20 12.5c.9 3.7 5.2 6.2 5.2 11a5.2 5.2 0 0 1-10.4 0c0-4.800 4.3-7.3 5.2-11Z"/>
    <path class="palito" d="M20 46V30"/><ellipse class="punta" cx="20" cy="28" rx="3.7" ry="5.6"/>`);
  const { mid, core } = HEADS[id].fire;
  const css = (tone: readonly number[]) => {
    const top = Math.max(...tone);
    return `rgb(${tone.map((v) => Math.round((v / top) ** 0.4545 * 255)).join(" ")})`;
  };
  el.style.setProperty("--llama", css(mid));
  el.style.setProperty("--corazon", css(core));
  el.style.setProperty("--punta", HEADS[id].paste ?? "var(--punta-original)");
  return el;
}

const boxSample = (id: BoxId) => h("img", { class: "sample box", src: BOXES[id].art, width: 1536, height: 1024, alt: "", draggable: "false" });

/** Dónde van las cajas: una por lado, enfrentadas, o una más grande en el medio. */
function placeSample(mode: BoxMode): { el: HTMLElement; paint: (kits: Readonly<[Kit, Kit]>) => void } {
  const sides: Side[] = mode === "lados" ? [0, 1] : [0];
  const labels = sides.map(() => h("img", { alt: "", draggable: "false" }));
  const boxes = labels.map((label) => h("span", { class: "abierta" }, label, h("i", {})));
  const el = h("span", { class: `sample places ${mode}`, "aria-hidden": "true" }, ...boxes);
  const paint = (kits: Readonly<[Kit, Kit]>) =>
    sides.forEach((side, i) => {
      const kit = kits[side];
      labels[i].src = BOXES[kit.box].art;
      boxes[i].classList.toggle("parada", !!BOXES[kit.box].tall);
      paintMatch(boxes[i], kit.match, headColor(kit));
    });
  return { el, paint };
}

/** Desplegable de un equipo: su caja, sus fósforos y el color de la punta. */
function kitPanel(side: Side, settings: SettingsStore, onFront: (side: Side) => void): { el: HTMLDetailsElement; paint: () => void; name: (name: string) => void } {
  const kit = settings.value.kits[side];
  const dress = (part: Partial<Kit>) => {
    onFront(side);
    settings.dress(side, part);
  };
  const box = choice({ name: `caja-${side}`, legend: "Caja", className: "cards", value: kit.box, options: keys(BOXES).map((id) => ({ value: id, label: BOXES[id].name, sample: boxSample(id) })), onPick: (id) => dress({ box: id }) });
  const samples = Object.fromEntries(keys(MATCHES).map((id) => [id, matchSample()])) as Record<MatchId, SVGSVGElement>;
  const match = choice({ name: `fosforo-${side}`, legend: "Fósforos", className: "cards", value: kit.match, options: keys(MATCHES).map((id) => ({ value: id, label: MATCHES[id].name, sample: samples[id] })), onPick: (id) => dress({ match: id }) });
  const head = choice({ name: `punta-${side}`, legend: "Color de la punta y del fuego", className: "cards four", value: kit.head, options: keys(HEADS).map((id) => ({ value: id, label: HEADS[id].name, sample: headSample(id) })), onPick: (id) => dress({ head: id }) });

  const label = h("img", { alt: "", draggable: "false" });
  const title = h("strong", {});
  const summary = h("small", {});
  const el = h("details", { class: "fold kit", name: "equipos" }, h("summary", {}, label, h("span", {}, title, summary), icon("down")), h("div", { class: "kit-body" }, box.el, match.el, head.el));
  el.addEventListener("toggle", () => el.open && onFront(side));

  return {
    el,
    name: (name) => (title.textContent = name ? `Equipo ${side + 1}: ${name}` : `Equipo ${side + 1}`),
    paint: () => {
      const { kits, boxMode } = settings.value;
      const mine = kits[side];
      const shared = boxMode === "centro";
      const { name, art } = BOXES[kits[shared ? 0 : side].box];
      // La caja del medio es una sola: se elige en el primer equipo.
      box.el.hidden = shared && side === 1;
      box.el.querySelector("legend")!.textContent = shared ? "Caja del medio, para los dos" : "Caja";
      label.src = art;
      summary.textContent = [name, MATCHES[mine.match].name.toLowerCase(), mine.head !== "original" && `punta ${HEADS[mine.head].name.toLowerCase()}`].filter(Boolean).join(", ");
      paintMatch(el, mine.match, headColor(mine));
      el.style.setProperty("--punta-original", MATCHES[mine.match].swatch.head);
      for (const id of keys(MATCHES)) paintMatch(samples[id] as unknown as HTMLElement, id, headColor({ ...mine, match: id }));
    },
  };
}

interface Hooks {
  /** Que se escuche cómo cae un fósforo. */
  preview(): void;
  /** Se está vistiendo a este equipo: que se vea en la mesa. */
  front(side: Side): void;
}

export interface Looks {
  el: HTMLElement;
  paintWood(stage: Stage): Promise<void>;
  names(names: readonly [string, string]): void;
  /** Abre el desplegable de ese equipo. */
  dress(side: Side): void;
  /** Cierra los dos. */
  fold(): void;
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
  const places = { lados: placeSample("lados"), centro: placeSample("centro") };
  const boards = choice({ name: "tablero", legend: "Tablero de las partidas a 30", className: "cards", value: `${v.view}`, options: [{ value: "15", label: "De a 15, fósforos grandes", sample: squaresSample(1) }, { value: "30", label: "Los 30 a la vista", sample: squaresSample(2) }], onPick: (view) => settings.set("view", view === "30" ? 30 : 15) });

  const tidy = h("button", { type: "button", class: "tidy", on: { click: () => settings.tidy() } }, "Volver todo a su lugar en la mesa");
  tidy.hidden = !settings.untidy;

  settings.onChange((value, changed) => {
    if (changed === "moved" || changed === "cloth" || changed === "bare") tidy.hidden = !settings.untidy;
    if (changed === "music") music.set(value.music);
    if (changed === "sound") sound.set(value.sound);
    if (changed === "kits" || changed === "boxMode" || changed === "table") paint();
  });

  const el = h(
    "div",
    { class: "looks" },
    choice({ name: "mesa", legend: "Mesa", className: "cards", value: v.table, options: keys(TABLES).map((id) => ({ value: id, label: TABLES[id], sample: woods[id] })), onPick: (id) => settings.lay(id) }).el,
    zoom,
    grain,
    h("section", { class: "kits" }, h("h3", {}, "Caja y fósforos de cada equipo"), ...kits.map((kit) => kit.el)),
    choice<BoxMode>({ name: "lugar", legend: "Dónde van las cajas", className: "cards", value: v.boxMode, options: [{ value: "lados", label: "Una por lado", sample: places.lados.el }, { value: "centro", label: "Una grande al medio", sample: places.centro.el }], onPick: (mode) => settings.set("boxMode", mode) }).el,
    tidy,
    boards.el,
    h(
      "section",
      { class: "sounds" },
      h("h3", {}, "Sonido"),
      music.el,
      volume,
      sound.el,
      choice({ name: "golpe", legend: "Cómo suena el fósforo al caer", hideLegend: true, className: "cards three", value: v.soundPack, options: PACKS, onPick: (pack) => { settings.set("soundPack", pack); hooks.preview(); } }).el,
    ),
  );

  function paint(): void {
    const { kits: dressed, table } = settings.value;
    for (const kit of kits) kit.paint();
    for (const place of Object.values(places)) place.paint(dressed);
    paintMatch(boards.el, dressed[0].match, headColor(dressed[0]));
    // Las muestras van apoyadas sobre la mesa elegida.
    el.style.setProperty("--madera", `var(--madera-${table})`);
  }
  paint();

  return {
    el,
    dress: (side) => {
      kits.forEach((kit, i) => (kit.el.open = i === side));
      hooks.front(side);
      kits[side].el.scrollIntoView({ block: "start" });
    },
    fold: () => kits.forEach((kit) => (kit.el.open = false)),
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
