import { h, icon } from "./dom.ts";

/** Cajón lateral. No bloquea la mesa: se puede seguir anotando con el panel abierto. */
export class Drawer {
  readonly el: HTMLElement;
  readonly body = h("div", { class: "drawer-body" });
  open = false;
  #title = h("h2", {});
  #opener: HTMLElement | null = null;
  #heading: string | null = null;

  constructor(private onToggle: () => void) {
    const close = h("button", { type: "button", class: "icon-button", "aria-label": "Cerrar", on: { click: () => this.close() } }, icon("close"));
    this.el = h("aside", { class: "drawer", inert: true }, h("header", {}, this.#title, close), this.body);
    this.el.setAttribute("aria-labelledby", (this.#title.id = "cajon-titulo"));
  }

  get showing(): string | null {
    return this.open ? this.#heading : null;
  }

  /** `sheet`: en el teléfono parado sube desde abajo y deja ver la escena. */
  show(title: string, content: Node, opener: HTMLElement, sheet = false): void {
    if (this.open && this.#heading === title) return this.close();
    this.#heading = title;
    this.#title.textContent = title;
    if (sheet !== this.el.classList.contains("hoja") && !this.open) {
      // Cambia de borde estando cerrado: que salte a su nuevo lugar en vez de cruzar la pantalla en diagonal.
      this.el.style.transition = "none";
      this.el.classList.toggle("hoja", sheet);
      void this.el.offsetWidth;
      this.el.style.transition = "";
    } else this.el.classList.toggle("hoja", sheet);
    this.body.replaceChildren(content);
    this.body.scrollTop = 0;
    this.#opener?.setAttribute("aria-expanded", "false");
    this.#opener = opener;
    opener.setAttribute("aria-expanded", "true");
    this.open = true;
    this.el.inert = false;
    this.el.dataset.open = "";
    this.onToggle();
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    const focused = this.el.contains(document.activeElement);
    this.el.inert = true;
    delete this.el.dataset.open;
    const opener = this.#opener;
    this.#opener = null;
    opener?.setAttribute("aria-expanded", "false");
    this.onToggle();
    // Después de avisar: el botón pudo estar escondido mientras el cajón estaba abierto.
    if (focused) opener?.focus({ preventScroll: true });
  }
}
