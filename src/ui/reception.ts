import type { GameSetup, Team } from "../app/game.ts";
import type { Side, Target } from "../app/rules.ts";
import { choice, h } from "./dom.ts";

const FALLBACK = ["Nosotros", "Ellos"] as const;
const KEY = "truco:mesa:v2";

type Names = [string, string];

interface Draft {
  target: Target;
  names: Names;
}

export interface Resume {
  names: Names;
  scores: [number, number];
}

interface Hooks {
  start(setup: GameSetup): void;
  resume(): void;
  history(opener: HTMLButtonElement): void;
  /** Se dio vuelta la tapa. */
  turn(): void;
  /** Alguien escribió un nombre. */
  names(names: Names): void;
}

/** Hay teclado de verdad: poner el cursor en un campo no tapa media pantalla. */
const typing = matchMedia("(hover: hover) and (pointer: fine)");

/** La recepción: una libreta cerrada y, al dar vuelta la tapa, quiénes juegan y a cuánto. Recuerda la última mesa armada. */
export class Reception {
  readonly el: HTMLElement;
  /** El formulario, que se apoya sobre la hoja. */
  readonly page: HTMLFormElement;
  /** La tapa la dibuja la escena: el botón va encima, sin nada pintado. */
  readonly cover = h("button", { type: "button", class: "cover", "aria-label": "Anotar jugadores" });
  #draft: Draft = { target: 30, names: ["", ""] };
  #inputs: [HTMLInputElement, HTMLInputElement];
  #resume = h("button", { type: "button", class: "resume", hidden: true });
  #known = h("datalist", { id: "conocidos" });

  constructor(private hooks: Hooks) {
    try {
      this.#draft = { ...this.#draft, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
    } catch {
      /* mesa vacía */
    }
    this.#resume.addEventListener("click", () => hooks.resume());

    const field = (side: Side) => {
      const input = h("input", { type: "text", list: "conocidos", maxlength: 18, spellcheck: "false", autocapitalize: "words" });
      input.value = this.#draft.names[side];
      input.addEventListener("input", () => {
        this.#draft.names[side] = input.value;
        this.#save();
        hooks.names(this.names);
      });
      return input;
    };
    this.#inputs = [field(0), field(1)];

    const target = choice({
      name: "tantos",
      legend: "A cuánto se juega",
      hideLegend: true,
      className: "cards plain",
      options: [
        { value: "15", label: "A 15" },
        { value: "30", label: "A 30" },
      ],
      value: `${this.#draft.target}`,
      onPick: (value) => {
        this.#draft.target = Number(value) as Target;
        this.#save();
      },
    });

    const past = h("button", { type: "button", class: "past" }, "Partidas anteriores");
    past.addEventListener("click", () => hooks.history(past));
    const form = (this.page = h(
      "form",
      { class: "setup", autocomplete: "off" },
      h("h2", {}, "¿Quiénes juegan?"),
      ...this.#inputs.map((input, i) => h("label", { class: "field" }, h("span", {}, `Equipo ${i + 1}`), input)),
      target.el,
      h("button", { type: "submit", class: "primary" }, h("span", {}, "Empezar partida")),
      this.#resume,
      past,
    ));
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      this.#save();
      const team = (side: Side): Team => ({ name: this.#draft.names[side].trim() || FALLBACK[side] });
      hooks.start({ target: this.#draft.target, teams: [team(0), team(1)] });
    });

    form.inert = true;
    this.cover.addEventListener("click", (event) => {
      if (this.open) return;
      form.inert = false;
      this.cover.hidden = true;
      hooks.turn();
      // Con el teclado o el mouse se sigue escribiendo; con el dedo, el teclado taparía la hoja.
      if (typing.matches || event.detail === 0) this.#inputs[0].focus({ preventScroll: true });
    });
    this.el = h("main", { class: "reception" }, h("h1", { class: "oculto" }, "Anotador de truco"), this.cover, form, this.#known);
  }

  /** Ya se dio vuelta la tapa. Queda así hasta que se vuelva a abrir la página. */
  get open(): boolean {
    return !this.page.inert;
  }

  get names(): Names {
    return [this.#draft.names[0].trim(), this.#draft.names[1].trim()];
  }

  /** Sin nombres cargados, se puede empezar a escribir de una. */
  invite(): void {
    if (this.open && typing.matches && this.names.every((name) => !name)) this.#inputs[0].focus({ preventScroll: true });
  }

  /** Partida guardada a medio jugar. */
  offer(resume: Resume | null): void {
    this.#resume.hidden = !resume;
    if (!resume) return;
    const { names, scores } = resume;
    this.#resume.replaceChildren("Seguir la partida: ", h("strong", {}, `${names[0]} ${scores[0]}, ${names[1]} ${scores[1]}`));
  }

  know(names: string[]): void {
    this.#known.replaceChildren(...names.map((value) => h("option", { value })));
  }

  #save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.#draft));
    } catch {
      /* no pasa nada: se vuelve a escribir */
    }
  }
}
