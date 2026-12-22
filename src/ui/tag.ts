import { h } from "./dom.ts";

/** El nombre de lo que se está señalando, arriba de la cosa misma. Mientras se mantiene apretada, se va llenando. */
export class Tag {
  readonly el = h("span", { class: "tag holdable", "aria-hidden": "true" });
  #name = "";

  constructor(ms: number) {
    this.el.style.setProperty("--hold", `${ms}ms`);
  }

  place(name: string | null, [x, y]: readonly [number, number], holding: boolean): void {
    if (name && name !== this.#name) this.el.textContent = this.#name = name;
    this.el.toggleAttribute("data-open", !!name);
    this.el.toggleAttribute("data-holding", !!name && holding);
    // Cuando se apaga queda donde estaba: que no se corra mientras se va.
    if (name) this.el.style.translate = `${Math.round(Math.min(innerWidth - 60, Math.max(60, x)))}px ${Math.round(Math.max(44, y))}px`;
  }
}
