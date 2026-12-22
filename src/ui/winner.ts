import type { GameData } from "../app/game.ts";
import type { Side } from "../app/rules.ts";
import { h } from "./dom.ts";

/** "Ganó Ana", "Ganaron Los Pibes", "Ganamos Nosotros": el verbo según lo que dice el nombre. */
export function verb(data: GameData, winner: Side): string {
  const name = data.teams[winner].name.trim().toLowerCase();
  const known: Record<string, string> = { nosotros: "Ganamos", nosotras: "Ganamos", yo: "Gané", vos: "Ganaste", ellos: "Ganaron", ellas: "Ganaron" };
  return known[name] ?? (/^(los|las) | [ye] |[&,+]/.test(name) ? "Ganaron" : "Ganó");
}

export const announce = (data: GameData, winner: Side) => `${verb(data, winner)} ${data.teams[winner].name}`;

/** Lo que se puede hacer con la partida ganada. El resultado está escrito en el cuadro de la escena: acá va dicho para quien no lo ve. */
export class Winner {
  readonly el: HTMLElement;
  open = false;
  #title = h("h2", { class: "escrito", tabindex: "-1" });
  #score = h("p", { class: "escrito" });
  #series = h("p", { class: "escrito" });
  #actions: HTMLElement;

  constructor(hooks: { rematch: () => void; leave: () => void; undo: () => void }) {
    this.#actions = h(
      "div",
      { class: "winner-text" },
      this.#title,
      this.#score,
      this.#series,
      h(
        "div",
        { class: "winner-actions" },
        h("button", { type: "button", class: "primary", on: { click: hooks.rematch } }, "Revancha"),
        h("button", { type: "button", class: "secondary", on: { click: hooks.leave } }, "Salir"),
      ),
      h("button", { type: "button", class: "quiet", on: { click: hooks.undo } }, "Me equivoqué, deshacer el último punto"),
    );
    this.el = h("section", { class: "winner", inert: true, "aria-label": "Fin de la partida" }, this.#actions);
  }

  show(data: GameData, winner: Side, scores: [number, number], series: [number, number]): void {
    this.#title.textContent = announce(data, winner);
    const loser = winner === 0 ? 1 : 0;
    this.#score.textContent = `${scores[winner]} a ${scores[loser]}`;
    const played = series[0] + series[1];
    const [a, b] = data.teams;
    this.#series.hidden = played < 2;
    this.#series.textContent =
      series[0] === series[1]
        ? `Van iguales, ${series[0]} a ${series[1]}`
        : `${series[0] > series[1] ? a.name : b.name}, arriba en la serie: ${Math.max(...series)} a ${Math.min(...series)}`;
    this.open = true;
    this.el.dataset.open = "";
    document.body.dataset.won = "";
    this.el.inert = false;
    this.#title.focus({ preventScroll: true });
  }

  hide(): void {
    this.open = false;
    delete this.el.dataset.open;
    delete document.body.dataset.won;
    this.el.inert = true;
  }

  /** Lo que ocupan los botones: abajo o, con el teléfono acostado, a la derecha. */
  get room(): { right: number; bottom: number } {
    const { offsetLeft, offsetTop } = this.#actions;
    const aside = offsetLeft > innerWidth * 0.4;
    return aside ? { right: innerWidth - offsetLeft, bottom: 0 } : { right: 0, bottom: innerHeight - offsetTop };
  }
}
