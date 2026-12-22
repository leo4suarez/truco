import { h, icon } from "./dom.ts";
import { HOLD_TO_EDIT, onHold } from "./hold.ts";

export interface HudHooks {
  leave(): void;
  undo(): void;
  add(side: 0 | 1): void;
  looks(opener: HTMLElement): void;
  /** Estética apretado un rato largo. */
  edit(opener: HTMLElement): void;
  sound(): void;
  music(): void;
}

/** Barra de la partida. Se anota tocando la mesa y se deshace con el cenicero: acá quedan salir, el sonido y la estética. */
export class Hud {
  readonly el: HTMLElement;
  /** En pantallas grandes y en el teléfono parado son cosas de la mesa: el botón sólo aparece con el teclado. */
  readonly looks: HTMLButtonElement;
  readonly music: HTMLButtonElement;
  readonly exit: HTMLButtonElement;
  #sound: HTMLButtonElement;
  #hint = h("p", { class: "hint" });
  #hintText = "";
  #live = h("p", { class: "oculto", role: "status" });
  /** Lo mismo que tocando la mesa, para el teclado y los lectores de pantalla. */
  #add: [HTMLButtonElement, HTMLButtonElement];
  #undo: HTMLButtonElement;

  constructor(hooks: HudHooks) {
    const button = (props: Record<string, unknown>, onClick: (el: HTMLButtonElement) => void, ...children: (Node | string)[]) => {
      const el = h("button", { type: "button", class: "bar-button", ...props }, ...children);
      el.addEventListener("click", () => onClick(el));
      return el;
    };
    this.#undo = button({}, hooks.undo, "Deshacer el último punto");
    this.#sound = button({ class: "bar-button suplente", "aria-label": "Sonidos de la mesa", title: "Sonidos de la mesa" }, hooks.sound, icon("sound", true));
    this.#add = [button({}, () => hooks.add(0)), button({}, () => hooks.add(1))];
    const looks = (this.looks = button({ class: "bar-button suplente", "aria-expanded": "false" }, hooks.looks, "Estética"));
    onHold(looks, HOLD_TO_EDIT, () => hooks.edit(looks));
    this.music = button({ class: "bar-button suplente escena" }, hooks.music, icon("music", true), "Música");
    this.exit = button({ class: "bar-button suplente" }, hooks.leave, "Salir");
    this.el = h(
      "div",
      { class: "hud" },
      h("div", { class: "bar" }, h("div", {}, this.exit), h("div", {}, this.#sound, this.music, looks)),
      h("div", { class: "keys" }, ...this.#add, this.#undo),
      this.#hint,
      this.#live,
    );
  }

  names(a: string, b: string): void {
    [a, b].forEach((name, i) => (this.#add[i].textContent = `Sumar un punto a ${name}`));
  }

  update(state: { canUndo: boolean }): void {
    this.#undo.disabled = !state.canUndo;
  }

  setMusic(on: boolean): void {
    this.music.setAttribute("aria-pressed", String(on));
  }

  setSound(on: boolean): void {
    this.#sound.setAttribute("aria-pressed", String(on));
  }

  hint(text: string | null): void {
    if (text) this.#hint.textContent = this.#hintText = text;
    this.#hint.toggleAttribute("data-open", !!text);
  }

  /** Vuelve a mostrar el aviso con un empujoncito. */
  nudge(text: string): void {
    this.hint(text);
    this.#hint.animate([{ transform: "translate(-50%, 0) scale(1)" }, { transform: "translate(-50%, 0) scale(1.04)" }, { transform: "translate(-50%, 0) scale(1)" }], { duration: 240, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
  }

  say(text: string): void {
    this.#live.textContent = text;
  }
}
