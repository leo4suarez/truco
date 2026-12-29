import { MAX_LIGHT, MAX_NOTE, factoryLight, restored, untouched, type Arrangement, type Note, type SceneEdits, type SceneStore } from "../app/scene-edits.ts";
import type { RoomId } from "../app/settings.ts";
import { h, slider } from "./dom.ts";

/** Algo de la escena que se puede agarrar. Las medidas van en píxeles de pantalla. */
export interface Handle {
  id: string;
  label: string;
  box(): { x: number; y: number; width: number; height: number };
  /** Lo agarra en ese punto y devuelve cómo seguir a la mano. */
  grab(x: number, y: number): (x: number, y: number) => void;
  /** Se la soltó después de moverla. */
  drop?(): void;
  /** Agarrada de las dos puntas de arriba cambia de tamaño. Con el teclado, más y menos. */
  sizes?: { grab: Handle["grab"]; nudge(by: number): void };
  /** Se puede sacar del cuadro y volver a traer. */
  stow?: { away(): void; bring(): void };
  nudge(dx: number, dy: number): void;
}

export interface EditorHooks {
  /** Otra página donde poner el panel, para que no tape la escena. */
  dock: HTMLElement | null;
  screen(): Note["screen"];
  room(): RoomId;
  /** Cómo está puesta la recepción en esta pantalla, y cómo cambiarla. */
  look(): Arrangement;
  arrange(patch: Partial<Arrangement>): void;
  onPhone(): boolean;
  handles(): Handle[];
  /** Qué hay en ese píxel. */
  locate(x: number, y: number): Pick<Note, "point" | "near">;
  project(point: Note["point"]): [number, number];
  closed(): void;
}

const SLOP = 4;
/** Con menos que esto a la vista, algo está afuera del cuadro. */
const GLIMPSE = 0.15;
const LIGHTS: Record<RoomId, Record<keyof Arrangement["light"], string>> = {
  bar: { ambient: "Luz ambiente", lamps: "Bombillas de la pared" },
  saladillo: { ambient: "Luz del día", lamps: "Luz cálida de la casa" },
};
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** Corre el anotador y deja tocar la escena: luces, cosas que se mueven y comentarios pinchados. */
export class Editor {
  readonly el: HTMLElement;
  open = false;
  /** Hay algo en la mano: lo que se mueve tiene que ir pegado a ella. */
  holding = false;
  #store: SceneStore;
  #hooks: EditorHooks;
  #opener: HTMLElement | null = null;
  #scene = h("div", { class: "editor-scene" });
  #marks = h("div", { class: "editor-marks" });
  #handles: { handle: Handle; el: HTMLElement }[] = [];
  #pins: { note: Note; el: HTMLElement }[] = [];
  #draft: { note: Note; isNew: boolean; el: HTMLFormElement; text: HTMLTextAreaElement } | null = null;
  #lights = h("div", { class: "editor-lights" });
  /** Lo que quedó afuera del cuadro. */
  #away = h("div", { class: "editor-away", hidden: true });
  #hint = h("p", {});
  #state = h("p", { class: "editor-state", role: "status" });
  #reset = h("button", { type: "button", class: "secondary" }, "Restablecer");
  #done = h("button", { type: "button", class: "primary" }, "Listo");
  /** Lo que había antes de restablecer, para poder arrepentirse. */
  #before: Partial<SceneEdits> | null = null;

  constructor(store: SceneStore, hooks: EditorHooks) {
    this.#store = store;
    this.#hooks = hooks;
    this.el = h(
      "section",
      { class: "editor", inert: true, tabindex: "-1", "aria-label": "Editar la escena" },
      this.#scene,
      this.#marks,
    );
    const panel = h("div", { class: "editor-panel" }, this.#lights, this.#away, h("div", { class: "editor-foot" }, h("div", {}, this.#hint, this.#state), h("div", { class: "editor-actions" }, this.#reset, this.#done)));
    if (hooks.dock) hooks.dock.replaceChildren(panel);
    else this.el.append(panel);
    this.#scene.addEventListener("click", (e) => this.#clickScene(e));
    // Con el panel aparte, el mismo botón vuelve a editar después de probar.
    this.#done.addEventListener("click", () => (this.open ? this.close() : void this.show(this.#done)));
    this.#reset.addEventListener("click", () => this.#restore());
    this.el.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      if (this.#draft) this.#dismiss();
      else this.close();
    });
    store.onChange(() => this.open && this.#paint());
  }

  async show(opener: HTMLElement): Promise<void> {
    if (this.open) return;
    this.open = true;
    this.#opener = opener;
    this.#before = null;
    document.body.dataset.editing = "";
    this.el.inert = false;
    this.el.focus({ preventScroll: true });
    await this.#store.load();
    if (this.open) this.#build();
  }

  close(): void {
    if (!this.open) return;
    this.#commit();
    void this.#store.flush();
    this.open = this.holding = false;
    delete document.body.dataset.editing;
    this.el.inert = true;
    this.#handles = [];
    this.#pins = [];
    this.#marks.replaceChildren();
    this.#dress();
    this.#hooks.closed();
    this.#opener?.focus({ preventScroll: true });
    this.#opener = null;
  }

  /** Cambió el tamaño de la ventana: en otra pantalla se agarran otras cosas. */
  fit(): void {
    if (this.open && !this.holding) this.#build();
  }

  /** Acomoda marcos, pinches y el comentario abierto sobre lo que señalan. */
  place(): void {
    if (!this.open) return;
    for (const { handle, el } of this.#handles) {
      const { x, y, width, height } = handle.box();
      el.hidden = !width;
      el.style.transform = `translate(${x}px, ${y}px)`;
      el.style.width = `${width}px`;
      el.style.height = `${height}px`;
    }
    for (const { note, el } of this.#pins) {
      const [x, y] = this.#hooks.project(note.point);
      el.style.transform = `translate(${x}px, ${y}px)`;
    }
    this.#sort();
    if (this.#draft) {
      const { el, note } = this.#draft;
      const [x, y] = this.#hooks.project(note.point);
      const [w, tall] = [el.offsetWidth, el.offsetHeight];
      const left = x + 22 + w > innerWidth - 12 ? x - 22 - w : x + 22;
      el.style.transform = `translate(${Math.max(12, left)}px, ${Math.min(Math.max(12, y - 24), innerHeight - tall - 12)}px)`;
    }
  }

  // ---------------------------------------------------------------- armado

  #build(): void {
    this.#dismiss();
    // En la recepción y en la partida se agarran cosas distintas: se arma todo de nuevo.
    this.#marks.replaceChildren();
    this.#handles = this.#hooks.handles().map((handle) => ({ handle, el: this.#handle(handle) }));
    this.#hint.textContent = `${this.#movable()} Un clic en otro lado deja un comentario.`;
    this.#buildLights();
    this.#dress();
    this.#paint();
  }

  /** Qué se puede arrastrar acá. */
  #movable(): string {
    const { dock } = this.#hooks;
    if (this.#hooks.screen() === "partida") return "Arrastrá los listones.";
    // Con el teléfono acostado no se corre nada.
    if (!this.#handles.length) return "Acá se regula la luz.";
    if (this.#hooks.room() === "saladillo") return `Arrastrá ${dock ? "" : "la radio, "}la caja o la libreta, que además se agranda de las puntas.`;
    if (dock) return "Arrastrá los cuadros, los banderines, la caja o la libreta, que además se agranda de las puntas. Lo que saques del teléfono queda guardado acá.";
    return this.#handles.some(({ handle }) => handle.sizes) ? "Arrastrá lo de la pared, la radio, la caja o la libreta, que además se agranda de las puntas." : "Arrastrá los banderines y los cuadros.";
  }

  #buildLights(): void {
    const { light } = this.#hooks.look();
    const room = this.#hooks.room();
    const knob = (key: keyof Arrangement["light"]) =>
      slider({
        label: LIGHTS[room][key], min: 0, max: MAX_LIGHT * 100, snap: factoryLight(room)[key] * 100, value: Math.round(light[key] * 100),
        onInput: (percent) => {
          this.#before = null;
          this.#hooks.arrange({ light: { ...this.#hooks.look().light, [key]: percent / 100 } });
        },
      });
    this.#lights.replaceChildren(knob("ambient"), knob("lamps"));
  }

  /** Qué se ve del panel. Aparte de la escena, queda puesto aunque se la esté probando. */
  #dress(): void {
    const lobby = this.#hooks.screen() === "recepcion";
    const resting = !!this.#hooks.dock && !this.open;
    this.#lights.hidden = !lobby || resting;
    this.#reset.hidden = this.#hint.hidden = resting;
    if (resting) this.#away.hidden = true;
    this.#done.textContent = !this.#hooks.dock ? "Listo" : this.open ? "Probar" : "Seguir editando";
  }

  /** Lo que se fue del cuadro se ofrece en el panel. */
  #sort(): void {
    const out = this.#handles.filter(({ handle }) => {
      if (!handle.stow || this.holding) return false;
      const { x, y, width, height } = handle.box();
      const seen = Math.max(0, Math.min(innerWidth, x + width) - Math.max(0, x)) * Math.max(0, Math.min(innerHeight, y + height) - Math.max(0, y));
      return seen < GLIMPSE * width * height || !width;
    });
    if (this.holding) return;
    const ids = out.map(({ handle }) => handle.id).join();
    if (ids === this.#away.dataset.ids) return;
    this.#away.dataset.ids = ids;
    this.#away.hidden = !out.length;
    this.#away.replaceChildren(
      h("h3", {}, "Guardados. Tocá uno para colgarlo"),
      h("div", {}, ...out.map(({ handle, el }) => h("button", { type: "button", class: "chip", on: { click: () => {
        this.#before = null;
        handle.stow!.bring();
        el.focus({ preventScroll: true });
      } } }, handle.label))),
    );
  }

  #paint(): void {
    const { notes } = this.#store.value;
    const [screen, room] = [this.#hooks.screen(), this.#hooks.room()];
    // En la partida se ve la misma mesa en los dos ambientes.
    const shown = notes.filter((n) => n.screen === screen && (screen === "partida" || n.room === room));
    const same = shown.length === this.#pins.length && shown.every((n, i) => n === this.#pins[i].note);
    if (!same || (!this.#marks.childElementCount && this.#handles.length)) {
      this.#pins = shown.map((note, i) => ({ note, el: this.#pin(note, i + 1) }));
      this.#marks.replaceChildren(...this.#handles.map((x) => x.el), ...this.#pins.map((x) => x.el), ...(this.#draft ? [this.#draft.el] : []));
    }
    this.#reset.textContent = this.#before ? "Volver a lo que tenía" : "Restablecer";
    const where = this.#store.inProject ? "en escena.json, dentro del proyecto" : "en este navegador";
    this.#state.textContent = { saved: `Guardado ${where}`, saving: "Guardando…", failed: `No se pudo guardar ${where}` }[this.#store.state];
    this.#state.toggleAttribute("data-failed", this.#store.state === "failed");
    this.place();
  }

  #restore(): void {
    const now = this.#store.value;
    const pick = (from: SceneEdits): Partial<SceneEdits> =>
      this.#hooks.screen() === "partida" ? { ribbons: from.ribbons } : restored(now, from, this.#hooks.onPhone(), this.#hooks.room());
    const back = this.#before;
    this.#before = back ? null : pick(now);
    this.#store.set(back ?? pick(untouched()));
    this.#buildLights();
  }

  // ---------------------------------------------------------------- mover

  #handle(handle: Handle): HTMLElement {
    const el = h(
      "button",
      { type: "button", class: "handle", "aria-label": `${handle.label}: mover con las flechas${handle.sizes ? ", cambiar el tamaño con más y menos" : ""}` },
      h("span", {}, handle.label),
      ...(handle.sizes ? [h("i", {}), h("i", {})] : []),
    );
    let moved = false;
    let sizing = false;
    let follow: ((x: number, y: number) => void) | null = null;
    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || follow) return;
      this.#commit();
      el.setPointerCapture(e.pointerId);
      const corner = handle.sizes && (e.target as HTMLElement).localName === "i";
      follow = (corner ? handle.sizes! : handle).grab(e.clientX, e.clientY);
      sizing = !!corner;
      el.dataset.held = "";
      this.holding = true;
      moved = false;
    });
    el.addEventListener("pointermove", (e) => {
      if (!follow) return;
      this.#before = null;
      moved = true;
      follow(e.clientX, e.clientY);
    });
    const drop = (e: PointerEvent) => {
      if (!follow) return;
      follow = null;
      this.holding = false;
      const outside = e.clientX < 0 || e.clientY < 0 || e.clientX > innerWidth || e.clientY > innerHeight;
      if (moved && outside && e.type === "pointerup") handle.stow?.away();
      if (moved && !sizing) handle.drop?.();
      delete el.dataset.held;
      this.place();
    };
    el.addEventListener("pointerup", drop);
    el.addEventListener("pointercancel", drop);
    el.addEventListener("keydown", (e) => {
      const step = ARROWS[e.key];
      const size = handle.sizes && ({ "+": 1, "=": 1, "-": -1 } as Record<string, number>)[e.key];
      if ((!step && !size) || e.metaKey || e.ctrlKey) return;
      e.preventDefault();
      this.#before = null;
      if (size) return handle.sizes!.nudge(size);
      const k = e.shiftKey ? 5 : 1;
      handle.nudge(step[0] * k, step[1] * k);
    });
    return el;
  }

  // ---------------------------------------------------------------- comentarios

  #clickScene(e: MouseEvent): void {
    // Con uno abierto, el clic afuera lo cierra: no abre otro encima.
    if (this.#draft) return this.#commit();
    const { clientX: x, clientY: y } = e;
    this.#write(
      {
        id: crypto.randomUUID(), text: "", screen: this.#hooks.screen(), room: this.#hooks.room(), ...this.#hooks.locate(x, y),
        at: [x / innerWidth, y / innerHeight], window: [innerWidth, innerHeight], created: new Date().toISOString(),
      },
      true,
    );
  }

  #pin(note: Note, number: number): HTMLElement {
    const el = h("button", { type: "button", class: "pin", "aria-label": `Comentario ${number}, en ${note.near}: ${note.text}` }, h("span", {}, number), h("span", { class: "pin-text", "aria-hidden": "true" }, note.text));
    let from = [0, 0];
    el.addEventListener("pointerdown", (e) => (from = [e.clientX, e.clientY]));
    el.addEventListener("click", (e) => {
      if (e.detail && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > SLOP) return;
      const mine = this.#draft?.note.id === note.id;
      this.#commit();
      if (!mine) this.#write(note, false);
    });
    return el;
  }

  #write(note: Note, isNew: boolean): void {
    const text = h("textarea", { rows: 3, maxlength: MAX_NOTE, "aria-label": `Comentario en ${note.near}` });
    text.value = note.text;
    const remove = h("button", { type: "button", class: "quiet" }, isNew ? "Cancelar" : "Borrar");
    const el = h(
      "form",
      { class: "note" },
      h("p", {}, note.near[0].toUpperCase() + note.near.slice(1)),
      text,
      h("div", {}, remove, h("button", { type: "submit", class: "primary" }, "Guardar")),
    );
    el.addEventListener("submit", (e) => {
      e.preventDefault();
      this.#commit();
    });
    remove.addEventListener("click", () => {
      this.#dismiss();
      if (!isNew) this.#store.set({ notes: this.#store.value.notes.filter((n) => n.id !== note.id) });
    });
    text.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
      e.preventDefault();
      this.#commit();
    });
    this.#draft = { note, isNew, el, text };
    this.#marks.append(el);
    this.place();
    text.focus({ preventScroll: true });
  }

  #dismiss(): void {
    if (!this.#draft) return;
    const focused = this.#draft.el.contains(document.activeElement);
    this.#draft.el.remove();
    this.#draft = null;
    if (focused) this.el.focus({ preventScroll: true });
  }

  /** Guarda el comentario abierto. Vacío, uno nuevo se descarta y uno que ya estaba queda como era. */
  #commit(): void {
    if (!this.#draft) return;
    const { note, isNew, text } = this.#draft;
    const written = text.value.trim();
    this.#dismiss();
    if (!written || written === note.text) return;
    const { notes } = this.#store.value;
    this.#store.set({ notes: isNew ? [...notes, { ...note, text: written }] : notes.map((n) => (n.id === note.id ? { ...n, text: written } : n)) });
  }
}
