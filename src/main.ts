import "@fontsource-variable/cabin/wdth.css";
import "@fontsource/gochi-hand/latin-400.css";
import "./style.css";

import { Game, type GameData, type GameSetup } from "./app/game.ts";
import { HALF, standing, type BoardView, type Side } from "./app/rules.ts";
import { RIBBON_REACH, SceneStore, arrangement, pageRange, rearranged, type Arrangement, type Point } from "./app/scene-edits.ts";
import { keepFresh } from "./app/fresh.ts";
import { startPulse } from "./app/pulse.ts";
import { DEFAULTS, PHONE_DEFAULTS, SettingsStore, type Move, type RoomId } from "./app/settings.ts";
import { LocalHistoryStore, currentGame, type GameRecord } from "./app/storage.ts";
import { TableAudio } from "./audio/audio.ts";
import { ASHTRAY } from "./scene/ashtray.ts";
import { BOWL } from "./scene/beans.ts";
import type { Body, SyncOptions } from "./scene/board.ts";
import { boardShot, lobbyShot, menuShot, wallShot, type Shot } from "./scene/camera.ts";
import { hems, rim, seen, type P } from "./scene/cloth.ts";
import { TableInput } from "./scene/input.ts";
import { LOBBY, TABLE, aloft, busy, createLayout, footprint, lobbyBox, settle, shade, type Layout, type NameSpot, type Rect, type Spot, wing } from "./scene/layout.ts";
import { corners, nearestAngle, type V3 } from "./scene/math.ts";
import { Stage } from "./scene/stage.ts";
import { COVER, PAGE } from "./scene/cover.ts";
import { CARD, deckSize } from "./scene/deck.ts";
import { RADIO } from "./scene/radio.ts";
import { livingSpots, lobbySpots, smallSpot, type PropId } from "./scene/props.ts";
import { PHONE } from "./scene/device.ts";
import { forms } from "./scene/styles.ts";
import { TROPHY_HALF, TROPHY_LAMP } from "./scene/trophy.ts";
import { FAR_WALL, LIVING_THINGS } from "./scene/saladillo-place.ts";
import { BACK, FRAMES, FRAME_WALL, FRAME_Z, PENNANTS, PENNANT_RATIO, PENNANT_Z, UPRIGHT, WALL, framed, frameNear, hang, landmarks, lowest, unhang, type Landmark } from "./scene/wall.ts";
import { Drawer } from "./ui/drawer.ts";
import { h, icon } from "./ui/dom.ts";
import { Editor, type Handle } from "./ui/editor.ts";
import { historyPanel } from "./ui/history.ts";
import { HOLD_TO_EDIT, onHold } from "./ui/hold.ts";
import { Guide, type Mark } from "./ui/guide.ts";
import { Hud } from "./ui/hud.ts";
import { looksPanel } from "./ui/looks.ts";
import type { Frame } from "./ui/place.ts";
import { RadioPanel } from "./ui/radio.ts";
import { Reception } from "./ui/reception.ts";
import { Tag } from "./ui/tag.ts";
import { Winner, announce, verb } from "./ui/winner.ts";

const PANEL = 392;
/** Ancho desde el que hay lugar para todo. Una ventana angosta de computadora entra; un teléfono acostado no, por el alto. */
const ROOMY = 640;
const beans = () => settings.value.counter === "porotos";
const hintCenter = () => `Arrastrá un ${beans() ? "poroto de la cazuela" : "fósforo de la caja"} hasta el lado que sumó, o hacé clic en ese lado`;
/** En el menú la cámara queda fija, que la libreta entre justa; el zoom es para la mesa. Con la tapa cerrada mira de más cerca. */
const MENU_ZOOM = 0.8;
const CLOSE_UP = 0.9;
/** Píxeles de CSS por centímetro de hoja. */
const INK = 56;

/** Adentro del teléfono de `celular.html`: el lugar de esa página para el panel del editor, que así no tapa la escena. */
const bench = import.meta.env.DEV && self !== top && new URLSearchParams(location.search).has("celular") ? parent.document.querySelector<HTMLElement>("#panel") : null;
document.body.toggleAttribute("data-banco", !!bench);

const settings = new SettingsStore(PHONE || bench ? PHONE_DEFAULTS : DEFAULTS);
const scene = new SceneStore(import.meta.env.DEV);
const history = new LocalHistoryStore();
const audio = new TableAudio(settings);
const reduced = matchMedia("(prefers-reduced-motion: reduce)");

let stage: Stage | null = null;
let input: TableInput | null = null;
let game: Game | null = null;
let layout: Layout = createLayout(15, settings.value.boxMode);
/** Teléfono parado: la mesa se arma en columnas más juntas. */
const upright = () => innerWidth < innerHeight * UPRIGHT;
let narrow = upright();
/** Pantalla grande: todo se maneja tocando las cosas de la escena, sin barra de botones. */
const scenic = () => innerWidth > ROOMY && innerHeight > 600 && !upright();
/** También en el teléfono parado: en la partida están la radio y el mazo, y la caja abre Estética. Acostado no hay lugar y quedan los botones. */
const handy = () => scenic() || upright();
document.body.toggleAttribute("data-parado", upright());
/** Con el dedo no hay lugar para acomodar la mesa: la del teléfono se arma desde la computadora. */
const movable = () => scenic() || !!bench;
/** En la computadora, con la ventana angosta como un teléfono: la recepción se acomoda en `celular.html`. */
const apart = () => import.meta.env.DEV && import.meta.env.MODE !== "celular" && !bench && upright();
/** El ambiente que hay que mostrar. */
const place = (): RoomId => settings.value.room;
/** El que se está viendo: mientras se cambia, todavía es el anterior. */
const inside = (): RoomId => stage?.room ?? place();
/** Cómo está puesta la recepción de este ambiente en esta pantalla. */
const look = (): Arrangement => arrangement(scene.value, upright(), inside());
const rearrange = (patch: Partial<Arrangement>) => scene.set(rearranged(scene.value, upright(), patch, inside()));
let winnerTimer = 0;
/** Fósforo que la mano acaba de soltar: ocupa el lugar del punto en vez de sacar otro. */
let adopt: { body: Body; side: Side } | undefined;
/** El fósforo que se acaba de soltar en el cenicero cae ahí. */
let binned = false;

// ------------------------------------------------------------------ interfaz

const LOOKS = "Estética";
const drawer = new Drawer(() => frame(0.5));
const looks = looksPanel(settings, { preview: () => audio.sample(), front: (side) => stage?.setFront(side), dressing: () => drawer.showing === LOOKS && !game && frame(0.6) });
const reception = new Reception({
  start: (setup) => begin(Game.create(setup)),
  resume: () => {
    const saved = currentGame.load();
    if (saved) begin(new Game(saved));
  },
  names: (names) => looks.names(names),
  history: (opener) => showHistory(opener),
  turn: () => {
    if (!stage) return;
    stage.props.lift.target = 0;
    stage.props.turn.target = 1;
    if (reduced.matches) {
      // Sin la vuelta: la hoja aparece en el lugar.
      stage.props.turn.snap(1);
      reception.page.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: "ease" });
    }
    audio.page();
    frame(1.2);
  },
  shut: () => {
    if (!stage) return;
    // Vuelve por el mismo camino, desde donde esté.
    stage.props.turn.target = 0;
    if (reduced.matches) stage.props.turn.snap(0);
    audio.page();
    frame(1.2);
  },
});
// La tapa se despega un poco al señalarla, y más al apretarla: ya la tiene la mano.
for (const [event, amount] of [["pointerenter", 1], ["pointerdown", 1.9], ["pointerup", 1], ["pointerleave", 0], ["pointercancel", 0]] as const)
  reception.cover.addEventListener(event, ({ pointerType }) => {
    if (!stage || reception.open || (event === "pointerenter" && pointerType === "touch")) return;
    stage.props.lift.target = reduced.matches ? 0 : amount;
    stage.props.attention(amount ? "libreta" : null, amount > 1);
    stage.wake();
  });
const hud = new Hud({
  leave: () => leave(),
  undo: () => undo(),
  add: (side) => void game?.add(side),
  looks: (opener) => showLooks(opener),
  edit: (opener) => edit(opener),
  sound: () => settings.set("sound", !settings.value.sound),
  music: () => settings.set("music", !settings.value.music),
});
const radio = new RadioPanel(settings, () => stage?.wake());
const tag = new Tag(HOLD_TO_EDIT);
const guide = new Guide(() => {
  const [top, side] = [16 + unsafe("arriba"), 16];
  return { x: side, y: top, width: innerWidth - side * 2, height: innerHeight - top - 16 - unsafe("abajo") };
});
let guideTimer = 0;
const showLooks = (opener: HTMLElement) => {
  guide.did("estetica");
  if (!handy()) guide.did("musica");
  // En el teléfono el panel es bajo: abre con los dos equipos cerrados, para que se vea todo lo que hay.
  looks.playing(!!game);
  if (PHONE || upright()) looks.fold();
  drawer.show(LOOKS, looks.el, opener, true);
};
const showHistory = (opener: HTMLElement) => void historyPanel(history).then((panel) => drawer.show("Historial", panel, opener));
const winner = new Winner({ rematch: () => rematch(), leave: () => leave(), undo: () => undo() });

const lobbyButton = (label: string, className: string, onClick: (el: HTMLButtonElement) => void) => {
  const el = h("button", { type: "button", class: `bar-button ${className}`, "aria-expanded": "false" }, label);
  el.addEventListener("click", () => onClick(el));
  return el;
};
const musicButton = h("button", { type: "button", class: "bar-button suplente", on: { click: () => settings.set("music", !settings.value.music) } }, icon("music", true), "Música");
const looksButton = lobbyButton("Estética", "suplente cajita", showLooks);
onHold(looksButton, HOLD_TO_EDIT, () => edit(looksButton));
const lobbyBar = h(
  "nav",
  { class: "lobby-bar", "aria-label": "Opciones" },
  musicButton,
  lobbyButton("Historial", "barra", showHistory),
  looksButton,
);
const editor = new Editor(scene, {
  screen: () => (game ? "partida" : "recepcion"),
  room: inside,
  dock: bench,
  look,
  arrange: rearrange,
  onPhone: upright,
  handles: () => {
    if (!stage) return [];
    if (game) return ribbonHandles(stage);
    return [...(inside() === "bar" ? [...frameHandles(stage), ...pennantHandles(stage)] : []), ...(movable() ? deskHandles(stage) : [])];
  },
  locate: (x, y) => locate(stage!, x, y),
  project: (point) => stage!.project(point),
  closed: () => {
    reception.el.inert = false;
    frame(0.6);
    if (input && game) input.enabled = true;
    input?.refresh();
  },
});
document.body.append(reception.el, lobbyBar, hud.el, winner.el, guide.el, radio.el, tag.el, drawer.el, editor.el);

const paintToggles = () => {
  musicButton.setAttribute("aria-pressed", String(settings.value.music));
  hud.setSound(settings.value.sound);
  hud.setMusic(settings.value.music);
  if (!stage) return;
  stage.props.power.target = settings.value.music ? 1 : 0;
  stage.props.volume.target = settings.value.musicVolume;
  stage.wake();
};
paintToggles();
receive();

// ------------------------------------------------------------------ partida

/** La mesa para esta partida, en esta pantalla. */
const arrange = (data: GameData): Layout => createLayout(view(data), beans() ? "cazuela" : settings.value.boxMode, (narrow = upright()), forms(settings.value.kits), handy(), deckSize(settings.value.deck.cased, narrow).length);
const view = (data: GameData): BoardView => (data.target === 15 ? 15 : settings.value.view);

function begin(next: Game): void {
  const saved = currentGame.load();
  // Empezar otra deja la anterior en el historial, sin terminar.
  if (saved && saved.id !== next.data.id && saved.moves.length) void history.save(record(new Game(saved)));
  game = next;
  currentGame.save(game.data);
  game.onChange(({ kind, before, after, enteredBuenas, winner: won }) => {
    if (!game) return;
    currentGame.save(game.data);
    window.clearTimeout(winnerTimer);
    takeDown();
    paint({ adopt, toss: kind === "undo" || binned, recover: kind === "undo" || kind === "redo" });
    adopt = undefined;
    if (after[0] + after[1] > before[0] + before[1]) guide.did("sumar", 1100);
    if (after[0] + after[1] > 0) hud.hint(null);
    const [a, b] = game.data.teams;
    const tally = `${a.name} ${standing(after[0], game.target)}, ${b.name} ${standing(after[1], game.target)}`;
    if (won === undefined) {
      hud.say(enteredBuenas === undefined ? tally : `${game.data.teams[enteredBuenas].name} entra en buenas. ${tally}`);
      // Se deshizo el punto que la cerraba: esa partida todavía no terminó.
      if (before[0] >= game.target || before[1] >= game.target) {
        void history.remove(game.data.id);
        frame(0.7);
      }
    } else {
      hud.say(`${announce(game.data, won)}, ${after[won]} a ${after[won === 0 ? 1 : 0]}`);
      void history.save(record(game));
      winnerTimer = window.setTimeout(() => void celebrate(won), reduced.matches ? 500 : 1900);
    }
  });

  drawer.close();
  takeDown();
  document.body.dataset.screen = "partida";
  radio.close();
  const [a, b] = game.data.teams;
  document.title = `${a.name} y ${b.name}, anotador de truco`;
  hud.names(a.name, b.name);
  looks.names([a.name, b.name]);
  layout = arrange(game.data);
  hud.update(game);
  if (stage) travel(1, (instant) => {
    stage!.board.start(layout, game!.scores, game!.target, instant);
    stage!.lobby.target = 0;
    paint({ arriving: true });
  });
  if (input) input.enabled = true;
  input?.refresh();
  hud.hint(null);
  explain();
  if (game.winner !== undefined) winnerTimer = window.setTimeout(() => void celebrate(game!.winner!), 1900);
  (document.activeElement as HTMLElement | null)?.blur();
}

/** Pasa el estado de la partida a la mesa y a la barra. */
function paint({ arriving, ...options }: SyncOptions & { arriving?: boolean } = {}): void {
  if (!game) return;
  hud.update(game);
  if (!stage) return;
  const scores = game.scores;
  if (!arriving) stage.board.sync(scores, game.target, options);
  for (const side of [0, 1] as const) {
    stage.ribbons[side].set(game.data.teams[side].name, nameSpot(side));
    stage.ribbons[side].unroll.target = 1;
    stage.states[side].set(stage.board.closing(side) ? `${HALF} malas` : standing(scores[side], game.target), layout.states[side]);
    stage.states[side].opacity.target = 1;
  }
  stage.lines[0].target = 1;
  stage.lines[1].target = layout.view === 30 ? 1 : 0;
  input?.refresh();
  stage.wake();
}

function undo(): void {
  input?.cancel();
  // Que se vea caer antes de seguir con la guía.
  guide.did("deshacer", game?.canUndo ? 1500 : 0);
  game?.undo();
}

/** Las marcas de la primera partida, en orden de importancia. Acostado, el teléfono tiene botones en vez de cosas. */
function marks(): Mark[] {
  const button = (el: HTMLElement) => () => el.getBoundingClientRect() as Frame;
  const thing = (i: number, tall: number) => () => {
    if (!stage || !homes()[i]) return null;
    const { x, z } = stage.things[i];
    const { x: dx, z: dz, hx, hz } = foot(i, (settings.value.moved[tablePlace()] ?? [])[i]?.[2] ?? 0);
    return around(stage, corners([x.value + dx, 0, z.value + dz], [0, 0, 0, 1], [-hx, 0, -hz], [hx, tall, hz]));
  };
  const real = handy();
  const columns = () => {
    if (!stage) return null;
    const { names, slots, area, ashtray } = layout;
    const [left, right] = [names[0].x - 6 * names[0].scale, names[1].x + 6 * names[1].scale];
    // Dos cuadrados; acostado, uno: abajo tiene que entrar el cartel.
    const [top, bottom] = [names[0].z - 2.2 * names[0].scale, Math.min(slots[0][real ? 9 : 4].z + 2.8, ashtray.z - ASHTRAY.radius - 1)];
    return around(stage, [Math.max(left, area.x0), Math.min(right, area.x1)].flatMap((x) => [top, bottom].map((z): V3 => [x, 0, z])));
  };
  return [
    { id: "sumar", title: "Anotá un punto", text: `Tocá el lado del equipo que lo ganó. ${beans() ? "El poroto" : "El fósforo"} se agrega en el momento.`, at: columns },
    { id: "deshacer", title: "Deshacé un punto", text: `Si te equivocaste, tocá el cenicero: el último ${beans() ? "poroto" : "fósforo"} cae adentro.`, at: thing(5, ASHTRAY.height) },
    real
      ? { id: "estetica", title: "Cambiá la estética", text: `Tocá la ${beans() ? "cazuela" : "caja de fósforos"} para elegir la mesa, el mantel y con qué se anota.`, at: thing({ lados: 0, centro: 2, cazuela: 6 }[layout.source], stage!.board.boxes.home.size.height) }
      : { id: "estetica", title: "Cambiá la estética", text: "Tocá Estética para elegir la mesa, el mantel y con qué se anota.", at: button(hud.looks) },
    real
      ? { id: "salir", title: "Salí de la partida", text: "Tocá el mazo para volver al inicio. Lo anotado queda guardado para seguir después.", at: thing(4, CARD.pile) }
      : { id: "salir", title: "Salí de la partida", text: "Tocá Salir para volver al inicio. Lo anotado queda guardado para seguir después.", at: button(hud.exit) },
    real
      ? { id: "musica", title: "Prendé o apagá la música", text: "Tocá la radio: ahí se prende, se apaga y se le cambia el volumen.", at: thing(3, RADIO.height) }
      : { id: "musica", title: "Prendé o apagá la música", text: "Está adentro de Estética, junto con el volumen.", at: button(hud.looks) },
  ];
}

/** Cuando la cámara ya llegó a la mesa. */
function explain(): void {
  window.clearTimeout(guideTimer);
  if (!stage || !game || game.winner !== undefined) return;
  guideTimer = window.setTimeout(() => {
    if (!game || game.winner !== undefined) return;
    guide.start(marks());
    guide.aside(drawer.open || editor.open);
  }, reduced.matches ? 500 : 1300);
}

async function celebrate(won: Side): Promise<void> {
  if (!game || game.winner !== won) return;
  const { data } = game;
  // Cuántas ganó cada uno desde que se sentaron.
  const played = (await history.list()).filter((r) => r.seriesId === data.seriesId);
  if (game?.data !== data || game.winner !== won) return;
  const series: [number, number] = [played.filter((r) => r.winner === 0).length, played.filter((r) => r.winner === 1).length];
  const [a, b] = data.teams;
  const here = () => game?.data === data && game.winner === won;
  if (stage) {
    const date = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "long" }).format(new Date());
    if (!(await stage.win({ names: [a.name, b.name], scores: game.scores, winner: won, verb: verb(data, won), series: played.length > 1 ? series : null, date }, here))) return;
  }
  winner.show(data, won, game.scores, series);
  guide.close();
  drawer.close();
  radio.close();
  hud.hint(null);
  audio.win();
  frame(1.15);
}

/** Se terminó de mirar el cuadro: la cámara vuelve a la mesa. */
function takeDown(): void {
  winner.hide();
  if (!stage?.trophy.shown) return;
  stage.trophy.down();
  if (game) stage.lobby.target = 0;
}

function rematch(): void {
  if (!game) return;
  const { target, teams, seriesId } = game.data;
  currentGame.clear();
  begin(Game.create({ target, teams }, seriesId));
}

function leave(): void {
  window.clearTimeout(winnerTimer);
  window.clearTimeout(guideTimer);
  guide.close("salir");
  input?.cancel();
  takeDown();
  drawer.close();
  hud.hint(null);
  // Terminada ya está en el historial; a medio jugar queda para seguirla.
  if (game && (game.winner !== undefined || !game.canUndo)) currentGame.clear();
  game = null;
  receive();
  if (!stage) return;
  if (input) input.enabled = false;
  travel(-1, (instant) => {
    stage!.board.lobby(instant);
    stage!.lobby.target = 1;
    for (const s of [...writings(), ...stage!.hover, ...stage!.ghost]) s.target = 0;
  });
  input?.refresh();
}

/** Lo que se despliega y se escribe en la mesa al empezar. */
const writings = () => [...stage!.ribbons.map((r) => r.unroll), ...stage!.states.map((t) => t.opacity), ...stage!.lines];

/** De una escena a la otra. Se puede cambiar de idea a mitad de camino: todo sigue desde donde está. */
function travel(trip: 1 | -1, change: (instant: boolean) => void): void {
  if (!reduced.matches) {
    change(false);
    return frame(0.9, trip);
  }
  // Con menos movimiento no se viaja: se apaga la luz y se prende del otro lado.
  const there = !!game;
  stage!.blink(() => {
    if (there !== !!game) return;
    change(true);
    for (const s of [stage!.lobby, ...writings()]) s.snap(s.target);
    frame(0);
  });
}

function receive(): void {
  document.body.dataset.screen = "recepcion";
  document.title = "Anotador de truco";
  const saved = currentGame.load();
  const open = saved?.moves.length ? new Game(saved) : null;
  // Si la página se cerró con el anuncio puesto, esa partida ya está en el historial.
  if (open?.winner !== undefined) currentGame.clear();
  reception.offer(open && open.winner === undefined ? { names: [open.data.teams[0].name, open.data.teams[1].name], scores: open.scores } : null);
  void history.list().then((records) => reception.know([...new Set(records.flatMap((r) => r.teams.map((t) => t.name)))].slice(0, 60)));
  looks.names(reception.names);
  reception.invite();
}

function record(of: Game): GameRecord {
  const { id, seriesId, startedAt, target, teams } = of.data;
  return { id, seriesId, startedAt, endedAt: new Date().toISOString(), target, teams, scores: of.scores, winner: of.winner ?? null };
}

// ------------------------------------------------------------------ editar la escena

/** Dónde va el listón de cada equipo: su lugar, más lo que se lo haya corrido. */
function nameSpot(side: Side): NameSpot {
  const { x, z, scale } = layout.names[side];
  const [dx, dz] = scene.value.ribbons[side];
  return { x: x + dx * scale, z: z + dz * scale, scale };
}

function edit(opener: HTMLElement): void {
  if (!stage) return;
  if (!game && apart()) return location.assign("./celular.html");
  drawer.close();
  input?.cancel();
  if (input) input.enabled = false;
  input?.refresh();
  // Sin el vaivén del puntero: lo que se acomoda tiene que quedarse quieto.
  stage.camera.swayX.target = stage.camera.swayY.target = 0;
  radio.close();
  reception.el.inert = true;
  void editor.show(opener);
  frame(0.6);
  stage.wake();
}

const limit = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** El recuadro de pantalla que encierra esos puntos de la escena. */
function around(on: Stage, points: readonly V3[]): ReturnType<Handle["box"]> {
  const at = points.map((p) => on.project(p));
  const [xs, ys] = [at.map((p) => p[0]), at.map((p) => p[1])];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** Lo que hay apoyado en la mesa del menú: todo se corre, y la libreta además cambia de tamaño. */
function deskHandles(on: Stage): Handle[] {
  const { props, board, camera } = on;
  const aspect = () => innerWidth / innerHeight;
  const change = (patch: Partial<Arrangement["desk"]>) => rearrange({ desk: { ...look().desk, ...patch } });
  const slides = (id: Loose, label: string, box: Handle["box"], tall: () => number, touch: (dir: V3) => number): Handle => {
    const at = (): Point => {
      const now = desk(aspect());
      const { x, z } = (id === "pad" ? now.libreta : now[id])!;
      return [x, z];
    };
    // Se guarda donde queda de verdad: pasarse del borde y volver no deja un tramo muerto.
    const move = (x: number, z: number) => {
      const { x: hx, z: hz } = home(id, aspect());
      const [sx, sz] = within(id, [x, z], aspect());
      change({ [id]: [sx - hx, sz - hz] });
    };
    return {
      id: `mesa-${id}`,
      label,
      box,
      grab: (px, py) => {
        // El punto que se tocó queda debajo de la mano: se mueve en el plano de la altura a la que está.
        const dir = camera.ray((px / innerWidth) * 2 - 1, 1 - (py / innerHeight) * 2);
        const far = touch(dir);
        const height = far < Infinity ? camera.eye[1] + dir[1] * far : tall() / 2;
        const back = -TABLE.z - 6;
        const from = on.slide(px, py, height, back);
        const [x, z] = at();
        return (qx, qy) => {
          const to = on.slide(qx, qy, height, back);
          move(x + to[0] - from[0], z + to[2] - from[2]);
        };
      },
      drop: () => audio.rest({ box: 0, radio: 3, pad: 4 }[id], at()[0]),
      nudge: (dx, dz) => move(at()[0] + dx * 0.2, at()[1] + dz * 0.2),
    };
  };
  const box = () => board.boxes.home;
  const touched = (id: PropId) => (dir: V3) => {
    const thing = props.at(camera.eye, dir);
    return thing?.id === id ? thing.far : Infinity;
  };
  const resize = (size: number) => change({ page: limit(size, ...pageRange(inside(), upright())) });
  return [
    {
      ...slides("pad", "La libreta", () => around(on, props.corners("libreta")), () => PAGE.height * props.size.value, touched("libreta")),
      sizes: {
        // Crece desde donde se apoya: cuenta cuánto se aleja la mano de ahí.
        grab: (px, py) => {
          const [bx, by] = on.project(props.all.libreta.pos);
          const from = Math.max(60, Math.hypot(px - bx, py - by));
          const { page } = look().desk;
          return (qx, qy) => resize((page * Math.hypot(qx - bx, qy - by)) / from);
        },
        nudge: (by) => resize(look().desk.page + by * 0.02),
      },
    },
    ...(upright() ? [] : [slides("radio", "La radio", () => around(on, props.corners("radio")), () => RADIO.height, touched("radio"))]),
    slides("box", beans() ? "La cazuela de porotos" : "La caja de fósforos", () => around(on, corners(box().origin, box().quat, ...box().bounds)), () => box().size.height, (dir) => board.boxes.touch(camera.eye, dir)),
  ];
}

/** En el teléfono entra una parte de la pared: lo que se saca del cuadro queda a un costado, y se lo trae al medio. */
function stowed(on: Stage, depth: number, hangAt: (x: number, y: number) => void): Handle["stow"] {
  if (!bench) return undefined;
  return {
    away: () => hangAt(WALL.x1, 10),
    bring: () => {
      const [x, y] = on.unproject(innerWidth / 2, innerHeight * 0.13, depth);
      hangAt(x, y);
    },
  };
}

function pennantHandles(on: Stage): Handle[] {
  return PENNANTS.map(({ id, label, x: homeX, y: homeY, width }) => {
    const at = (): Point => look().pennants[id] ?? [homeX, homeY];
    const move = (x: number, y: number) => rearrange({ pennants: { ...look().pennants, [id]: [limit(x, WALL.x0, WALL.x1), limit(y, WALL.y0, WALL.y1)] } });
    return {
      id,
      label,
      box: () => {
        const [x, y] = [hang(at()[0], on.shift), at()[1]];
        const [left, top] = on.project([x - width / 2 - 0.5, y + 0.6, PENNANT_Z]);
        const [right, bottom] = on.project([x + width / 2 + 0.5, y - width * PENNANT_RATIO, PENNANT_Z]);
        return { x: left, y: top, width: right - left, height: bottom - top };
      },
      stow: stowed(on, PENNANT_Z, (x, y) => move(unhang(x, on.shift), y + (width * PENNANT_RATIO) / 2)),
      grab: (px, py) => {
        const from = on.unproject(px, py, PENNANT_Z);
        const [dx, dy] = [hang(at()[0], on.shift) - from[0], at()[1] - from[1]];
        return (qx, qy) => {
          const to = on.unproject(qx, qy, PENNANT_Z);
          move(unhang(to[0] + dx, on.shift), to[1] + dy);
        };
      },
      nudge: (dx, dy) => move(at()[0] + dx * 0.2, at()[1] - dy * 0.2),
    };
  });
}

function frameHandles(on: Stage): Handle[] {
  return FRAMES.map((frame) => {
    const { id, label, width, height, rail } = frame;
    const [half, high] = [width / 2 + rail, height / 2 + rail];
    const at = (): Point => look().frames[id] ?? [frame.x, frame.y];
    const seen = () => hang(at()[0], on.shift, frameNear(on.shift));
    const move = (x: number, y: number) => rearrange({ frames: { ...look().frames, [id]: [limit(x, FRAME_WALL.x0, FRAME_WALL.x1), limit(y, lowest(frame), FRAME_WALL.y1)] } });
    return {
      id: `cuadro-${id}`,
      label,
      box: () => {
        if (!framed(frame, at()[0], on.shift, upright())) return { x: -999, y: -999, width: 0, height: 0 };
        // Las cuatro esquinas: contra los costados, la perspectiva corre las de arriba más que las de abajo.
        return around(on, [-half, half].flatMap((dx) => [-high, high].map((dy): V3 => [seen() + dx, at()[1] + dy, FRAME_Z])));
      },
      stow: stowed(on, FRAME_Z, (x, y) => move(unhang(x, on.shift, frameNear(on.shift)), y)),
      grab: (px, py) => {
        const from = on.unproject(px, py, FRAME_Z);
        const [dx, dy] = [seen() - from[0], at()[1] - from[1]];
        return (qx, qy) => {
          const to = on.unproject(qx, qy, FRAME_Z);
          move(unhang(to[0] + dx, on.shift, frameNear(on.shift)), to[1] + dy);
        };
      },
      nudge: (dx, dy) => move(at()[0] + dx * 0.2, at()[1] - dy * 0.2),
    };
  });
}

function ribbonHandles(on: Stage): Handle[] {
  return ([0, 1] as const).map((side) => {
    const move = (x: number, z: number) => {
      const ribbons: [Point, Point] = [...scene.value.ribbons];
      ribbons[side] = [limit(x, -RIBBON_REACH.x, RIBBON_REACH.x), limit(z, RIBBON_REACH.z0, RIBBON_REACH.z1)];
      scene.set({ ribbons });
    };
    return {
      id: `liston-${side}`,
      label: `Listón de ${game!.data.teams[side].name}`,
      box: () => {
        const { x, z, scale } = nameSpot(side);
        const { reach } = on.ribbons[side];
        const [left, top] = on.project([x - reach, 0.5, z - 1.6 * scale]);
        const [right, bottom] = on.project([x + reach, 0, z + 4.4 * scale]);
        return { x: left, y: top, width: right - left, height: bottom - top };
      },
      grab: (px, py) => {
        const from = on.unproject(px, py);
        const [x, z] = scene.value.ribbons[side];
        return (qx, qy) => {
          const to = on.unproject(qx, qy);
          const { scale } = layout.names[side];
          move(x + (to[0] - from[0]) / scale, z + (to[2] - from[2]) / scale);
        };
      },
      nudge: (dx, dz) => move(scene.value.ribbons[side][0] + dx * 0.1, scene.value.ribbons[side][1] + dz * 0.1),
    };
  });
}

/** Lo que hay sobre la mesa en plena partida, para nombrar a qué apunta un comentario. */
function tableLandmarks(): Landmark[] {
  const sides = ["izquierda", "derecha"] as const;
  const { cenicero } = stage!.props.all;
  const tray: Landmark = { label: "el cenicero", at: [cenicero.x.value, 0.8, cenicero.z.value], half: [3.4, 3.2] };
  return [tray, ...([0, 1] as const).flatMap((side): Landmark[] => {
    const { x, z, scale } = nameSpot(side);
    const state = layout.states[side];
    const column = layout.slots[side];
    const [top, bottom] = [Math.min(...column.map((s) => s.z)), Math.max(...column.map((s) => s.z))];
    const middle = layout.source !== "lados";
    const box = stage!.board.boxes.all[{ lados: side, centro: 2, cazuela: 3 }[layout.source]].origin;
    const { x: thingX, z: thingZ } = stage!.things[3 + side];
    return [
      ...(layout.radio ? [{ label: side === 0 ? "la radio" : "el mazo", at: [thingX.value, 1, thingZ.value] as V3, half: [4, 4] as const }] : []),
      { label: `el listón de la ${sides[side]}`, at: [x, 0.5, z], half: [stage!.ribbons[side].reach, 1.7 * scale] },
      { label: `el tanto de la ${sides[side]}`, at: [(state.x0 + state.x1) / 2, 0, (state.z0 + state.z1) / 2], half: [2.6 * scale, 0.8 * scale] },
      { label: `los ${beans() ? "porotos" : "fósforos"} de la ${sides[side]}`, at: [layout.names[side].x, 0, (top + bottom) / 2], half: [3, (bottom - top) / 2 + 1] },
      { label: beans() ? "la cazuela" : middle ? "la caja del medio" : `la caja de la ${sides[side]}`, at: [box[0], 1, box[2]], half: beans() ? [3.7, 3.7] : middle ? [5.6, 3] : [3.6, 2] },
    ];
  })];
}

/** Lo que hay sobre la mesa del menú. */
function menuLandmarks(): Landmark[] {
  const { board, props } = stage!;
  const [x, , z] = board.boxes.home.origin;
  const { radio, libreta } = props.all;
  return [
    ...(scenic() ? [{ label: "la radio", at: [radio.x.value, RADIO.height / 2, radio.z.value] as V3, half: [5, 3.4] as const }] : []),
    ...(movable() ? [
      { label: reception.open ? "la libreta" : "la tapa de la libreta", at: [libreta.x.value, 6 * props.size.value, libreta.z.value - 1.6] as V3, half: [4.8 * props.size.value, 6.2 * props.size.value] as const },
    ] : []),
    { label: beans() ? "la cazuela de porotos" : "la caja de fósforos", at: [x, 0.8, z], half: [4.4, 2] },
    ...board.bodies.map((body): Landmark => ({ label: beans() ? "los porotos sueltos" : "los fósforos sueltos", at: [body.pos[0], 0, body.pos[2]], half: [2, 1] })),
  ];
}

/** El punto de la escena que hay en ese píxel y lo que tiene más cerca. */
function locate(on: Stage, px: number, py: number): { point: V3; near: string } {
  const onTable = on.unproject(px, py);
  const wall = !game && (onTable[2] < -TABLE.z || onTable[2] > 60);
  const point = wall ? on.unproject(px, py, inside() === "bar" ? BACK : FAR_WALL) : onTable;
  let near = wall ? "la pared" : "la mesa";
  let best = 1.2;
  for (const { label, at, half } of game ? tableLandmarks() : [...(inside() === "bar" ? landmarks(on.shift, look().pennants, look().frames, upright()) : LIVING_THINGS), ...menuLandmarks()]) {
    const [x, y] = on.project(at);
    const unit = on.project([at[0] + 1, at[1], at[2]])[0] - x;
    const far = Math.max(Math.abs(px - x) / (half[0] * unit), Math.abs(py - y) / (half[1] * unit));
    if (far < best) [best, near] = [far, label];
  }
  return { point, near };
}

scene.onChange(() => {
  if (!stage) return;
  stage.setWall(look());
  if (!game) placeDesk(editor.holding ? 0 : 0.35);
  if (game) for (const side of [0, 1] as const) stage.ribbons[side].set(game.data.teams[side].name, nameSpot(side), editor.open);
});
addEventListener("pagehide", () => void scene.flush());

// ------------------------------------------------------------------ cámara

/** Lo que el cajón tapa del costado, para encuadrar en lo que queda libre. Si no queda casi nada, o si sube desde abajo, nada. */
const covered = () => (drawer.open && innerWidth - PANEL > 260 ? PANEL : 0);

/** `trip`: 1 si se va de la recepción a la mesa, −1 si se vuelve. */
function frame(response: number, trip: 1 | 0 | -1 = 0): void {
  if (!stage) return;
  const [w, hgt] = [innerWidth, innerHeight];
  const panel = covered();
  const quick = reduced.matches ? Math.min(response, 0.3) : response;
  const { zoom, cloth, bare } = settings.value;
  const free = 1 - (panel / w) * 2;
  const wide = scenic();
  // Vistiendo la mesa: el menú se va y la caja de la recepción queda flotando para verla de cerca.
  const dressing = drawer.showing === LOOKS;
  document.body.toggleAttribute("data-scenic", wide);
  document.body.toggleAttribute("data-parado", upright());
  document.body.toggleAttribute("data-looks", dressing);
  document.body.toggleAttribute("data-living", !game && inside() !== "bar");
  audio.scene(!game, handy());
  guide.aside(drawer.open || editor.open);
  if (!wide && !(game && layout.radio)) radio.close();
  const { board, props } = stage;
  if (!viewable()) stage.camera.orbit.home(quick);
  if (!game) {
    const living = inside() !== "bar";
    const still = menuShot(inside(), w / hgt, panel / w, living ? (dressing ? zoom / settings.factory.zoom : 1) : dressing ? zoom : MENU_ZOOM);
    const shot = living ? (reception.open && !dressing ? pageShot(w / hgt, panel / w) : still)
      : wide && !dressing && !editor.open && !reception.open ? lobbyShot(w / hgt, panel / w, CLOSE_UP) : still;
    stage.camera.to(padded() ? coverShot(shot, w, hgt, panel) : shot, quick, trip);
    // En el living la libreta va a un costado y deja el medio libre: ahí queda la caja, con los fósforos alrededor.
    board.aside(upright() || living ? null : w / hgt, response === 0);
    const up = dressing ? showcase(shot) : null;
    board.boxes.home.shown.show(looks.dressed === "caja" ? up : null, reduced.matches);
    props.all.mazo.shown.show(looks.dressed === "mazo" ? up : null, reduced.matches);
    // La portada se elige con la libreta cerrada, aunque se la haya abierto.
    props.turn.target = reception.open && !padded() ? 1 : 0;
    placeDesk(quick);
    stage.layCloth(hems(still, w / hgt, free, null), seen(still, w / hgt, free), cloth.menu, bare.menu, quick);
  } else {
    props.all.mazo.shown.show(null);
    const { area } = layout;
    const side = Math.max(16, w * 0.022);
    // Los botones sólo se ven con el teléfono acostado.
    const edge = 8 + unsafe("arriba");
    const insets = { top: wide ? 40 : narrow ? edge : 66, right: side + panel, bottom: Math.max(22, unsafe("abajo")), left: side };
    // Más zoom es menos distancia, sin moverse del centro de la mesa.
    // Con el teléfono parado sobra alto y falta ancho: el margen que deja alejarse no se nota.
    let near = narrow ? Math.max(zoom, Math.min(0.97, zoom * 1.22)) : zoom;
    const fit = boardShot(area, w, hgt, insets);
    const middle = [(area.x0 + area.x1) / 2, 0, (area.z0 + area.z1) / 2];
    const closer = (by: number) => ({ ...fit, target: fit.target.map((v, i) => middle[i] + (v - middle[i]) / by) as typeof fit.target, distance: fit.distance / by });
    // El zoom de fábrica cede si por arriba o por abajo algo se iría de la pantalla. El elegido a mano, no.
    const spills = (by: number) => {
      const at = (y: number) => rim(closer(by), w / hgt, 1 - (y / hgt) * 2).z;
      return at(insets.top) > area.z0 + 0.6 || at(hgt - insets.bottom / 2) < area.z1;
    };
    if (zoom === settings.factory.zoom) while (near > 1 && spills(near)) near = Math.max(1, near - 0.01);
    const shot = closer(near);
    ground = seen(shot, w / hgt, free);
    const { z: back, half: reach } = rim(shot, w / hgt, 1 - (edge / hgt) * 2);
    roof = narrow ? aloft(layout, back, reach) : null;
    stage.far = roof ? roof.deck.z - 6 : 0;
    placeThings(quick);
    stage.layCloth(hems(shot, w / hgt, free, layout), seen(shot, w / hgt, free), cloth.partida, bare.partida, quick);
    if (winner.open) {
      // El cuadro, con su lámpara, en lo que dejan libre los botones.
      const [hx, hy] = TROPHY_HALF;
      const { right, bottom } = winner.room;
      const lamp = TROPHY_LAMP / 2;
      const [tx, ty, tz] = stage.trophy.at;
      stage.camera.to(wallShot([tx, ty + lamp, tz], [hx, hy + lamp], w, hgt, { top: Math.max(14, hgt * 0.035) + unsafe("arriba"), left: 18, right: right + 18, bottom: bottom + 14 }), quick);
    } else stage.camera.to(shot, quick, trip);
  }
  stage.wake();
}

/** Se puede girar la escena: sólo desde el plano inicial del living, mientras no haya nada abierto que pida verlo de frente. */
const viewable = (): boolean =>
  !game && inside() !== "bar" && !editor.open && !radio.open && !(drawer.open && !scenic()) && drawer.showing !== LOOKS && !winner.open && !reception.open;

/** Se está eligiendo la portada: en el menú queda sólo la libreta, cerrada. */
const padded = () => !game && drawer.showing === LOOKS && looks.dressed === "portada";

/** La libreta cerrada en el medio de lo que deja libre el cajón, con la misma inclinación que `shot`. */
function coverShot({ fov, elevation }: Shot, w: number, hgt: number, panel: number): Shot {
  const { libreta, page } = desk(w / hgt);
  const sheet = upright() && !panel ? Math.min(drawer.el.offsetHeight, hgt * 0.6) : 0;
  const [freeW, freeH] = [w - panel, hgt - sheet];
  const unit = Math.min((freeW * 0.8) / COVER.width, (freeH * (sheet ? 0.86 : 0.74)) / COVER.height) / page;
  const half = (PAGE.height / 2) * page;
  const [right, up] = [panel / 2 / unit, -sheet / 2 / unit];
  const middle: V3 = [libreta.x, libreta.y + half * Math.cos(PAGE.lean), libreta.z - half * Math.sin(PAGE.lean)];
  return {
    fov, elevation, azimuth: 0, distance: hgt / unit / (2 * Math.tan(fov / 2)),
    target: [middle[0] + right, middle[1] + up * Math.cos(elevation), middle[2] - up * Math.sin(elevation)],
  };
}

/** La hoja de cerca, como se la ve en el bar: ahí se escribe. */
function pageShot(aspect: number, inset: number): Shot {
  const shot = lobbyShot(aspect, inset, MENU_ZOOM);
  const { libreta, page } = desk(aspect);
  const from = scenic() ? lobbySpots(aspect).libreta : smallSpot(upright());
  const size = page / (scenic() ? 1 : smallPage(aspect, shot));
  const [x, y, z] = shot.target;
  // Acostado, un poco a la izquierda: a la derecha están los botones.
  const aside = scenic() || upright() ? 0 : 2.6;
  return { ...shot, target: [libreta.x + (x - from.x + aside) * size, y * size, libreta.z + (z - from.z) * size], distance: shot.distance * size };
}

/** Con qué nombre se guarda dónde quedó cada cosa de la partida: cada disposición de la mesa lleva la suya. */
const tablePlace = () => `${layout.source}-${layout.view}${narrow ? "-parado" : ""}`;

/** Lo que se puede correr en la mesa del menú. */
type Loose = "radio" | "box" | "pad";

/** Dónde va cada cosa del menú si nadie la corrió. */
function home(id: Loose, aspect: number): Spot {
  if (inside() !== "bar") {
    const { radio, libreta } = livingSpots(aspect);
    return id === "radio" ? radio : id === "pad" ? libreta : { ...LOBBY.box, z: upright() ? 10.8 : 2.8 };
  }
  if (id === "radio") return lobbySpots(aspect).radio;
  if (!upright()) return id === "box" ? lobbyBox(aspect) : lobbySpots(aspect).libreta;
  return id === "box" ? LOBBY.box : smallSpot(true);
}

/** Tamaño de la libreta. En el teléfono parado se cuenta desde el que entra justo; en el living, desde uno que deja ver la pared. */
const pageSize = (aspect: number) => look().desk.page * (upright() ? smallPage(aspect) : 1) * (inside() === "bar" ? 1 : upright() ? 0.47 : 0.92);

/** El lugar de la mesa del menú más cercano a ése en el que entra lo que ocupa cada cosa. */
function within(id: Loose, at: Point, aspect: number): Point {
  // La libreta ocupa para atrás: la hoja va recostada y la tapa le hace de pie.
  const page = pageSize(aspect);
  const deep = PAGE.height * 0.53 * page;
  const { yaw } = home(id, aspect);
  const foot = id === "radio" ? shade(yaw, RADIO.width, RADIO.depth)
    : id === "box" ? beans() ? shade(0, 2 * BOWL.radius, 2 * BOWL.radius) : footprint(upright() || inside() !== "bar" ? LOBBY.box : lobbyBox(aspect), stage!.board.boxes.all[0].size)
    : { ...shade(yaw, COVER.width * page, deep), z: -deep / 2 };
  // En el teléfono la caja y la libreta son casi tan anchas como la pantalla: pueden asomar cortadas por un costado.
  if (upright()) foot.hx *= 0.35;
  return settle(at, foot, [], seen(menuShot(inside(), aspect, 0, inside() === "bar" ? MENU_ZOOM : 1), aspect, 1));
}

/** El menú: cada cosa en su lugar, más lo que se la haya corrido editando la escena. Con el teléfono acostado no se corre nada. */
function desk(aspect: number) {
  if (!scenic() && !upright()) return inside() === "bar"
    ? { radio: undefined, libreta: smallSpot(false), box: lobbyBox(aspect), page: smallPage(aspect) }
    : { radio: undefined, libreta: home("pad", aspect), box: home("box", aspect), page: smallPage(aspect) * 0.62 };
  const moves = look().desk;
  const put = (id: Loose): Spot => {
    const at = home(id, aspect);
    const [dx, dz] = moves[id];
    if (!dx && !dz) return at;
    const [x, z] = within(id, [at.x + dx, at.z + dz], aspect);
    return { ...at, x, z };
  };
  return { radio: upright() ? undefined : put("radio"), libreta: put("pad"), box: put("box"), page: pageSize(aspect) };
}

/** En pantallas chicas la libreta mide lo que entra: a lo ancho con el teléfono parado, a lo alto acostado. */
function smallPage(aspect: number, { fov, distance, elevation, target } = menuShot(inside(), aspect, 0, inside() === "bar" ? MENU_ZOOM : 1)): number {
  const { z } = smallSpot(upright());
  const far = distance + (target[1] - 6) * Math.sin(elevation) - (z - target[2]) * Math.cos(elevation);
  const tall = 2 * far * Math.tan(fov / 2);
  return Math.min((0.9 * tall * aspect) / COVER.width, ((upright() ? 0.62 : 0.84) * tall) / COVER.height);
}

/** Por dónde entra y sale lo que está en una sola de las dos escenas. */
function door(at: { x: number; z: number }, id?: PropId): { x: number; z: number } {
  const aspect = innerWidth / innerHeight;
  // La libreta, para el lado contrario al de la radio.
  const { radio, libreta } = desk(aspect);
  const side = id !== "libreta" ? undefined : radio && radio.x > libreta.x ? -1 : 1;
  return wing(at, aspect, settings.value.zoom, side);
}

function placeDesk(response: number): void {
  const { board, props } = stage!;
  const aspect = innerWidth / innerHeight;
  const { radio, libreta, box, page } = desk(aspect);
  const from = inside() === "bar" ? home("box", aspect) : LOBBY.box;
  // Vistiendo la mesa se va todo; en el teléfono, también al editar: la libreta taparía la pared.
  const away = (drawer.showing === LOOKS && !padded()) || (editor.open && !movable());
  props.arrange(away ? {} : padded() ? { libreta } : { radio, libreta }, (id, at) => door(at, id), 1, response, page);
  // En el teléfono la caja está justo delante de la libreta: mientras se elige la portada, se corre.
  const clear = padded() && upright() ? 34 : 0;
  const moved: Move = [box.x - from.x + clear, box.z - from.z, 0];
  board.boxes.move([moved, [0, 0, 0], [0, 0, 0], moved], response === 0);
  stage!.wake();
}

/** Las cuatro puntas de mesa que entran en pantalla durante la partida. */
let ground: readonly P[] = [];
/** En el teléfono parado, la radio y el mazo contra el borde de arriba. */
let roof: ReturnType<typeof aloft> = null;
/** Lo que el teléfono tapa con su marco de ese lado, en píxeles. */
const unsafe = (side: "arriba" | "abajo") => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(`--${side}`)) || 0;
/** Dónde va en la partida cada una de `stage.things` si nadie la movió, y lo que ocupa girada así. */
const homes = (): readonly (Spot | null)[] => [...layout.boxes.slice(0, 3), roof?.radio ?? layout.radio, roof?.deck ?? layout.deck, layout.ashtray, layout.boxes[3]];
function foot(i: number, turn: number): ReturnType<typeof footprint> {
  if (i < 3) return footprint({ ...layout.boxes[i], yaw: layout.boxes[i].yaw + turn }, stage!.board.boxes.all[i].size);
  if (i === 6) return shade(0, 2 * BOWL.radius, 2 * BOWL.radius);
  const deck = deckSize(settings.value.deck.cased, narrow);
  const [length, width] = i === 3 ? [RADIO.width, RADIO.depth] : i === 4 ? [deck.width, deck.length] : [2 * ASHTRAY.radius, 2 * ASHTRAY.radius];
  if (i === 5) turn = -homes()[i]!.yaw;
  return shade(homes()[i]!.yaw + turn, length, width);
}

/** Lo guardado, llevado a lugares donde no tape nada de lo que se usa ni se salga de la pantalla. `last` es lo que se acaba de soltar: cede eso, no lo demás. */
function arranged(moves: readonly Move[], last = -1): Move[] {
  const at = homes();
  const all = at.map((_, i): Move => moves[i] ?? [0, 0, 0]);
  const here = (i: number): Rect => {
    const [{ x, z, hx, hz }, home] = [foot(i, all[i][2]), at[i]!];
    const [cx, cz] = [home.x + all[i][0] + x, home.z + all[i][1] + z];
    return { x0: cx - hx - 0.4, x1: cx + hx + 0.4, z0: cz - hz - 0.4, z1: cz + hz + 0.4 };
  };
  const used = [...stage!.board.active.map((i) => (i === 3 ? 6 : i)), 3, 4, 5].filter((i) => at[i]);
  const fixed = busy(layout);
  for (const i of [...used.filter((i) => i !== last), ...used.filter((i) => i === last)]) {
    const [dx, dz, turn] = all[i];
    if (!dx && !dz && !turn) continue;
    const home = at[i]!;
    const others = used.filter((k) => k !== i).map(here);
    const [x, z] = settle([home.x + dx, home.z + dz], foot(i, turn), [...fixed, ...others], ground);
    all[i] = [x - home.x, z - home.z, turn];
  }
  return all;
}

/** Pone las cajas o la cazuela, la radio, el mazo y el cenicero donde se los dejó. */
function placeThings(response: number): void {
  const { board, props } = stage!;
  const moves = arranged(settings.value.moved[tablePlace()] ?? []);
  const put = (home: Spot | null, [dx, dz, turn]: Move): Spot | undefined => home ? { ...home, x: home.x + dx, z: home.z + dz, yaw: home.yaw + turn } : undefined;
  board.boxes.move([...moves.slice(0, 3), moves[6]], response === 0);
  props.all.mazo.narrow = narrow;
  const [, , , radio, deck, ashtray] = homes();
  props.arrange({ radio: put(radio, moves[3]), mazo: put(deck, moves[4]), cenicero: put(ashtray, moves[5]) }, (id, at) => door(at, id), 0, response);
}

/** Se apoyó algo: se guarda el lugar libre más cercano a donde se lo soltó. */
function rest(thing: number, [x, z]: P, yaw: number): void {
  const home = homes()[thing];
  if (!home) return;
  const moves = [...arranged(settings.value.moved[tablePlace()] ?? [])];
  moves[thing] = [x - home.x, z - home.z, nearestAngle(0, yaw - home.yaw)];
  settings.move(tablePlace(), thing, arranged(moves, thing)[thing]);
  audio.rest(thing, x);
}

/** Dónde flota la caja: siempre a la misma distancia de quien mira, en el medio de lo que deja libre el cajón. */
function showcase(shot: Shot): V3 {
  // Con la cámara más abierta tiene que ir más cerca para verse del mismo tamaño.
  // Y en una ventana angosta, más lejos, para que entre al lado del cajón.
  const low = narrow && !covered();
  const away = low ? 43 : 21 * Math.max(1, (0.72 * innerHeight) / Math.max(240, innerWidth - PANEL));
  const near = 1 - (away * Math.tan(Math.PI / 12)) / Math.tan(shot.fov / 2) / shot.distance;
  const [x, y, z] = shot.target;
  const along = shot.distance * near;
  // En el teléfono el cajón sube desde abajo: el medio de lo libre está más arriba.
  const rise = low ? 0.56 * (1 - near) * shot.distance * Math.tan(shot.fov / 2) : 0;
  return [x * near, y + Math.sin(shot.elevation) * along + Math.cos(shot.elevation) * rise, z + Math.cos(shot.elevation) * along - Math.sin(shot.elevation) * rise];
}

/** Acomoda la mesa de nuevo, con la partida como está. */
function relayout(): void {
  if (!stage || !game) return;
  input?.cancel();
  layout = arrange(game.data);
  stage.board.relayout(layout);
  paint();
}

addEventListener("resize", () => {
  if (game && (narrow !== upright() || handy() !== !!layout.radio)) relayout();
  stage?.setWall(look());
  editor.fit();
  frame(0.25);
  if (guide.open) guide.retell(marks());
});

// ------------------------------------------------------------------ estética y teclado

settings.onChange((value, changed) => {
  paintToggles();
  if (!stage) return;
  if (changed === "table") void stage.setTable(value.table);
  if (changed === "room") void move();
  if (changed === "kits") for (const side of [0, 1] as const) void stage.setKit(side, value.kits[side]);
  if (changed === "deck") void stage.setDeck(value.deck);
  if (changed === "pad") void stage.setPad(value.pad);
  if (changed === "zoom") frame(0.22);
  if (changed === "moved" || changed === "cloth" || changed === "bare") frame(0.42);
  if (changed === "grain") stage.setGrain(value.grain);
  const boxes = forms(value.kits);
  if (changed === "kits" && !game) stage.board.boxes.forms = boxes;
  // En la partida, si son de otra forma o van paradas en vez de acostadas, hay que hacerles lugar.
  const reshaped = changed === "kits" && JSON.stringify(boxes) !== JSON.stringify(layout.forms);
  // Y a la caja del mazo, que es más larga que las cartas sueltas.
  const longer = changed === "deck" && layout.deckLong !== deckSize(value.deck.cased, narrow).length;
  if (changed === "counter" && !game) {
    stage.board.counter(beans());
    frame(0.7);
  }
  if ((changed === "view" || changed === "boxMode" || changed === "counter" || reshaped || longer) && game) {
    relayout();
    frame(0.7);
  }
});

/** Se muda la mesa al otro ambiente. Si no se pudo traer, se queda donde estaba. */
async function move(): Promise<void> {
  if (!stage || place() === stage.room) return;
  const from = stage.room;
  document.body.dataset.mudando = "";
  try {
    await stage.setRoom(place(), settings.value.table, () => {
      stage!.setWall(look());
      frame(0);
      // Entra girando apenas: se nota que hay una casa alrededor.
      if (inside() !== "bar" && !reduced.matches && !game) stage!.camera.azimuth.snap(-0.16), stage!.camera.azimuth.target = 0, stage!.camera.azimuth.response = 2.4;
    });
  } catch (error) {
    console.error(error);
    settings.go(from);
    hud.say("No se pudo cargar el living de Saladillo. Fijate la conexión y probá de nuevo.");
  } finally {
    delete document.body.dataset.mudando;
  }
}

reduced.addEventListener("change", () => stage && (stage.reducedMotion = stage.board.reducedMotion = reduced.matches));

addEventListener("keydown", (event) => {
  if (editor.open) return;
  if (event.key === "Escape") {
    if (input?.holding) input.cancel();
    else if (radio.open) radio.close();
    else if (drawer.open) drawer.close();
    else if (!game) reception.close(true);
    return;
  }
  const target = event.target as HTMLElement;
  if (!game || target.matches("input")) return;
  const key = event.key.toLowerCase();
  if (key === "z" && !event.altKey) {
    event.preventDefault();
    if (event.shiftKey) game.redo();
    else undo();
  } else if (key === "y" && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    game.redo();
  } else if ((key === "arrowleft" || key === "arrowright") && !event.repeat && !event.metaKey && !event.altKey && !event.ctrlKey) {
    event.preventDefault();
    game.add(key === "arrowleft" ? 0 : 1);
  }
});

// ------------------------------------------------------------------ mesa

/** De qué lado se apoyó la tapa por última vez: `true`, atrás. */
let landed = false;
const pulse = import.meta.env.MODE === "celular" ? startPulse(() => stage?.pace ?? null) : null;
keepFresh(() => !game && !drawer.open && !editor.open && !reception.open);

async function setUpTable(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>("#escena")!;
  // Los nombres se dibujan en los listones: la letra tiene que estar cargada.
  const saved = scene.load();
  await Promise.all(["700", "700 semi-condensed", "700 condensed"].map((f) => document.fonts.load(`${f} 100px "Cabin Variable"`, "ÑANDÚ 15")));
  const { table, kits, deck, pad } = settings.value;
  stage = await Stage.create(canvas, { table, kits, deck, pad }, {
    frame: (dt, s) => {
      pulse?.(dt);
      input?.step(dt);
      audio.heat(s.fire.heat);
      if (landed !== reception.open && Math.abs(s.props.turn.value - Number(reception.open)) < 0.04) {
        landed = reception.open;
        if (!reduced.matches) audio.settle();
      }
    },
    drawn: () => {
      editor.place();
      dressScene();
      guide.place();
    },
    impact: (force, x) => audio.impact(force, x),
    take: (x) => audio.take(x),
    back: (x) => audio.back(x),
    clink: (force, x) => audio.clink(force, x),
    ignite: () => audio.strike(),
    burned: () => paint(),
  });
  stage.reducedMotion = stage.board.reducedMotion = reduced.matches;
  stage.board.boxes.forms = forms(kits);
  stage.board.counter(beans(), true);
  stage.board.boxes.wing = (at, side) => wing(at, innerWidth / innerHeight, settings.value.zoom, side);
  stage.setGrain(settings.value.grain);
  stage.props.power.snap(settings.value.music ? 1 : 0);
  stage.props.volume.snap(settings.value.musicVolume);
  input = new TableInput(stage, {
    add: (side, body) => {
      adopt = body && { body, side };
      if (!game?.add(side) && body) stage!.board.returnHeld(body);
      adopt = undefined;
    },
    remove: (side, tray = false) => {
      binned = tray;
      game?.remove(side);
      binned = false;
    },
    transfer: (from, body) => {
      adopt = { body, side: from === 0 ? 1 : 0 };
      if (!game?.transfer(from)) stage!.board.returnHeld(body);
      adopt = undefined;
    },
    askSide: () => hud.nudge(hintCenter()),
    cloth: (index, to) => settings.pullCloth(game ? "partida" : "menu", index, to),
    strip: (index, x) => {
      audio.cloth(x);
      settings.stripCloth(game ? "partida" : "menu", index);
      if (!game) return;
      hud.nudge("Sacaste el mantel. Para volver a ponerlo, elegí la mesa en Estética");
      setTimeout(() => hud.hint(null), 6000);
    },
    tug: (x) => audio.cloth(x),
    lift: (thing, x) => audio.lift(thing, x),
    rest,
    prop: (id) => useProp(id),
    dress: (side) => {
      looks.dress(side);
      showLooks(game ? hud.looks : looksButton);
    },
    edit: () => edit(game ? hud.looks : looksButton),
    hold: HOLD_TO_EDIT,
    get scenic() {
      return handy();
    },
    get editable() {
      return scenic() || (!game && apart());
    },
    get locked() {
      return !game || game.winner !== undefined;
    },
    get orbit() {
      return viewable();
    },
  });

  input.turnFrom(reception.cover);

  await saved;
  stage.setWall(look());
  if (place() !== "bar") await stage.setRoom(place(), settings.value.table, () => stage!.setWall(look()), true).catch((error) => {
    // Sin conexión y sin haber entrado nunca: se juega en el bar.
    console.error(error);
    settings.go("bar");
  });
  frame(0);
  if (game) {
    // La mesa terminó de cargar con la partida ya empezada.
    stage.board.start(layout, game.scores, game.target, true);
    stage.lobby.snap(0);
    stage.lobby.target = 0;
    input.enabled = true;
    paint({ arriving: true });
    explain();
  }
  if (!game && !reduced.matches) {
    // Entra acercándose a la libreta.
    stage.camera.to(inside() === "bar" ? lobbyShot(innerWidth / innerHeight, 0, 0.66) : { ...menuShot(inside(), innerWidth / innerHeight, 0, 0.86), azimuth: -0.2 }, 0);
    frame(1.7);
  }
  stage.wake();
  document.body.dataset.ready = "";
  if (bench) edit(looksButton);
  await looks.paintWood(stage);
}

/** Tocarla con las perillas a la vista las cierra: de eso se encarga `useProp`. */
radio.onRadio = ({ target, clientX, clientY }) => {
  if (!stage || target !== stage.canvas) return false;
  const dir = stage.camera.ray((clientX / innerWidth) * 2 - 1, 1 - (clientY / innerHeight) * 2);
  return stage.props.at(stage.camera.eye, dir)?.id === "radio";
};

/** La radio abre sus perillas; con el mazo se levanta de la mesa; al cenicero va el último fósforo. */
function useProp(id: PropId): void {
  if (id === "radio") {
    guide.did("musica");
    audio.knob(stage!.props.all.radio.x.value);
    radio.toggle(game ? hud.music : musicButton);
  } else if (id === "mazo") leave();
  else if (id === "cenicero") undo();
}

/** Lo que va escrito encima de la escena, cada vez que ella se mueve: la hoja, los nombres y las perillas. */
function dressScene(): void {
  if (!stage || !input) return;
  // De salida, lo escrito se apaga sobre la hoja que se va, no en el aire.
  if (!game || stage.lobby.value > 0.05) {
    const { page, cover } = reception;
    page.style.transform = stage.pageMatrix(INK);
    if (!reception.open) cover.style.transform = stage.coverMatrix(INK);
    // Lo escrito aparece a medida que la tapa lo destapa.
    const hidden = stage.props.hidden(stage.camera.eye);
    const clip = hidden > 0.01 ? `inset(${((100 * hidden) / PAGE.height).toFixed(2)}% 0 0)` : "";
    if (clip !== page.style.clipPath) page.style.clipPath = clip;
  }
  tag.place(radio.open || editor.open || guide.showing ? null : input.pointed?.name ?? null, input.pointed ? stage.project(input.pointed.at) : [0, 0], input.waiting);
  if (radio.open) radio.place(stage.project(stage.props.above("radio")), stage.project(stage.props.foot)[1], drawer.open ? innerWidth - PANEL : innerWidth);
}

setUpTable().catch((error) => {
  console.error(error);
  document.body.append(
    h("p", { class: "sin-gpu", role: "alert" }, "gpu" in navigator
      ? "La mesa no pudo arrancar en esta placa de video. Actualizá el navegador o probá con otro."
      : "La mesa necesita WebGPU y este navegador no lo tiene. Probá con Chrome, Edge o Safari 26."),
  );
});

// Para probar desde la consola en desarrollo.
if (import.meta.env.DEV) Object.assign(window, { truco: { get stage() { return stage; }, get game() { return game; }, HALF } });
