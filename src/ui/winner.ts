import type { GameData } from "../app/game.ts";
import type { Side } from "../app/rules.ts";
import { paintRibbon } from "../scene/lettering.ts";
import { h } from "./dom.ts";

/** "Ganó Ana", "Ganaron Los Pibes", "Ganamos Nosotros": el verbo según lo que dice el nombre. */
function verb(data: GameData, winner: Side): string {
  const name = data.teams[winner].name.trim().toLowerCase();
  const known: Record<string, string> = { nosotros: "Ganamos", nosotras: "Ganamos", yo: "Gané", vos: "Ganaste", ellos: "Ganaron", ellas: "Ganaron" };
  return known[name] ?? (/^(los|las) | [ye] |[&,+]/.test(name) ? "Ganaron" : "Ganó");
}

export const announce = (data: GameData, winner: Side) => `${verb(data, winner)} ${data.teams[winner].name}`;

/** El anuncio ocupa la mitad del que perdió, así se ve arder la del que ganó. */
export class Winner {
  readonly el: HTMLElement;
  #title = h("h2", { tabindex: "-1" });
  #score = h("p", { class: "final" });
  #series = h("p", { class: "series" });

  constructor(hooks: { rematch: () => void; leave: () => void; undo: () => void }) {
    this.el = h(
      "section",
      { class: "winner", inert: true, "aria-label": "Fin de la partida" },
      h(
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
      ),
    );
  }

  show(data: GameData, winner: Side, scores: [number, number], series: [number, number]): void {
    const canvas = h("canvas", { "aria-hidden": "true" });
    paintRibbon(canvas, data.teams[winner].name, { width: 640, band: 104, arch: 0.95 });
    this.#title.replaceChildren(h("span", { "aria-hidden": "true" }, verb(data, winner)), h("span", { class: "oculto" }, announce(data, winner)), canvas);
    const loser = winner === 0 ? 1 : 0;
    this.#score.textContent = `${scores[winner]} a ${scores[loser]}`;
    const played = series[0] + series[1];
    const [a, b] = data.teams;
    this.#series.hidden = played < 2;
    this.#series.textContent =
      series[0] === series[1]
        ? `Van iguales, ${series[0]} a ${series[1]}`
        : `${series[0] > series[1] ? a.name : b.name}, arriba en la serie: ${Math.max(...series)} a ${Math.min(...series)}`;
    this.el.dataset.loser = loser === 0 ? "left" : "right";
    this.el.dataset.open = "";
    this.el.inert = false;
    this.#title.focus({ preventScroll: true });
  }

  hide(): void {
    delete this.el.dataset.open;
    this.el.inert = true;
  }
}
