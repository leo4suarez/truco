import { Spring } from "../scene/math.ts";
import { h, svg } from "./dom.ts";
import { beside, type Frame } from "./place.ts";

export type MarkId = "sumar" | "deshacer" | "estetica" | "salir" | "musica";

export interface Mark {
  id: MarkId;
  title: string;
  text: string;
  /** Lo que se señala, en píxeles de pantalla. Se vuelve a pedir cada vez que se mueve la escena. */
  at(): Frame | null;
}

const SEEN = "truco:guia:v1";
/** Aire entre lo señalado y el borde del claro, y cuánto se redondea. */
const [PAD, ROUND] = [10, 16];
/** Lo que el claro deja contra el borde de la pantalla. */
const RIM = 6;
/** De una marca a la otra se desliza: así se ve adónde pasó a señalar. */
const GLIDE = 0.42;

/**
 * La guía de la primera partida: oscurece la mesa, deja un claro sobre lo que explica y al lado va el cartel.
 * Por el claro se puede tocar de verdad, y hacerlo vale como «Siguiente».
 */
export class Guide {
  readonly el: HTMLElement;
  open = false;
  #marks: Mark[] = [];
  #index = 0;
  #away = false;
  #shade = svg("0 0 1 1", "guide-shade", '<path class="guide-dim" fill-rule="evenodd"/><rect class="guide-ring"/>');
  #dim = this.#shade.querySelector("path")!;
  #ring = this.#shade.querySelector("rect")!;
  #words = h("div", { class: "guide-words", "aria-live": "polite" });
  #count = h("p", { class: "guide-count" });
  #skip = h("button", { type: "button", class: "quiet", on: { click: () => this.end() } }, "Saltear");
  #next = h("button", { type: "button", class: "primary", on: { click: () => this.next() } });
  #card: HTMLElement;
  #size: [number, number] = [0, 0];
  /** El claro (lugar y medidas) y el cartel. */
  #hole = Array.from({ length: 4 }, () => new Spring(0, GLIDE));
  #spot = [new Spring(0, GLIDE), new Spring(0, GLIDE)];
  #still = matchMedia("(prefers-reduced-motion: reduce)");
  #frame = 0;
  #last = 0;
  #timer = 0;

  /** `room` es la parte de la pantalla donde puede ir el cartel, sin la hora ni los bordes del teléfono. */
  constructor(private room: () => Frame) {
    this.#card = h("section", { class: "guide-card", role: "dialog", "aria-label": "Cómo se usa el anotador" }, this.#words, h("div", { class: "guide-foot" }, this.#count, this.#skip, this.#next));
    this.el = h("div", { class: "guide", inert: true }, this.#shade, this.#card);
    // Lo oscuro no deja pasar el dedo: si no, tocar para seguir leyendo sumaría un punto.
    this.el.addEventListener("pointerdown", (e) => e.target === this.#dim && e.preventDefault());
  }

  /** Está a la vista: sobra el nombre de lo que se señala. */
  get showing(): boolean {
    return this.open && !this.#away;
  }

  /** Por cuál va: la que sigue a la última que se vio. */
  static get reached(): number {
    try {
      return Number(localStorage.getItem(SEEN)) || 0;
    } catch {
      return Infinity;
    }
  }

  static #reach(index: number): void {
    try {
      localStorage.setItem(SEEN, String(index));
    } catch {
      // Sin dónde guardarlo se va a ver de nuevo: no hay más que hacer.
    }
  }

  /** Arranca donde se la dejó. */
  start(marks: Mark[]): void {
    if (this.open || Guide.reached >= marks.length) return;
    this.#marks = marks;
    this.open = true;
    this.#away = false;
    this.#show(Guide.reached, true);
    this.el.inert = false;
    this.el.dataset.open = "";
    this.#next.focus({ preventScroll: true });
  }

  /** Cambió la pantalla: las mismas marcas, en su nuevo lugar. */
  retell(marks: Mark[]): void {
    if (!this.open) return;
    this.#marks = marks;
    this.#show(this.#index, true);
  }

  next(): void {
    if (!this.open) return;
    window.clearTimeout(this.#timer);
    if (this.#index + 1 >= this.#marks.length) return this.end();
    Guide.#reach(this.#index + 1);
    this.#show(this.#index + 1);
  }

  #on(id: MarkId | undefined): boolean {
    return this.open && this.#marks[this.#index].id === id;
  }

  /** Se hizo lo que decía esa marca. `after`, lo que tarda en verse antes de pasar a la que sigue. */
  did(id: MarkId, after = 0): void {
    if (!this.#on(id)) return;
    window.clearTimeout(this.#timer);
    this.#timer = window.setTimeout(() => this.#on(id) && this.next(), after);
  }

  /** Terminarla o saltearla: no vuelve. */
  end(): void {
    Guide.#reach(this.#marks.length);
    this.close();
  }

  /** Se fue de la partida: la próxima vez sigue desde donde quedó. `did`, si con irse hizo lo que decía la marca. */
  close(did?: MarkId): void {
    window.clearTimeout(this.#timer);
    if (!this.open) return;
    if (did && this.#on(did)) Guide.#reach(this.#index + 1);
    this.open = false;
    this.#hide();
  }

  /** Mientras hay un panel abierto se corre, y después sigue. */
  aside(away: boolean): void {
    if (!this.open || away === this.#away) return;
    this.#away = away;
    if (away) return this.#hide();
    this.el.inert = false;
    this.el.dataset.open = "";
    this.place(true);
  }

  #hide(): void {
    if (this.el.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    this.el.inert = true;
    delete this.el.dataset.open;
  }

  #show(index: number, at = false): void {
    this.#index = index;
    const { title, text } = this.#marks[index];
    const last = index === this.#marks.length - 1;
    this.#words.replaceChildren(h("div", {}, h("h2", {}, title), h("p", {}, text)));
    this.#count.textContent = `${index + 1} de ${this.#marks.length}`;
    this.#skip.hidden = last;
    this.#next.textContent = last ? "Listo" : "Siguiente";
    this.#size = [this.#card.offsetWidth, this.#card.offsetHeight];
    this.place(at);
  }

  /** Se llama también cada vez que se mueve la escena: la mesa puede estar todavía llegando. */
  place(at = false): void {
    if (!this.open || this.#away) return;
    const thing = this.#marks[this.#index].at();
    if (!thing) return;
    // Lo que se sale de la pantalla no hace falta señalarlo.
    const [x0, y0] = [Math.max(RIM, thing.x - PAD), Math.max(RIM, thing.y - PAD)];
    const hole = { x: x0, y: y0, width: Math.min(innerWidth - RIM, thing.x + thing.width + PAD) - x0, height: Math.min(innerHeight - RIM, thing.y + thing.height + PAD) - y0 };
    const to = [hole.x, hole.y, hole.width, hole.height, ...beside(hole, this.#size, this.room())];
    const all = [...this.#hole, ...this.#spot];
    if (at || this.#still.matches) {
      all.forEach((s, i) => s.snap(to[i]));
      return this.#draw();
    }
    if (all.every((s, i) => Math.abs(s.target - to[i]) < 0.1)) return;
    all.forEach((s, i) => (s.target = to[i]));
    if (this.#frame) return;
    this.#last = performance.now();
    this.#frame = requestAnimationFrame(this.#step);
  }

  #step = (now: number): void => {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.#last) / 1000));
    this.#last = now;
    const all = [...this.#hole, ...this.#spot];
    for (const s of all) s.step(dt);
    const moving = this.open && !all.every((s) => s.settled(0.2));
    if (!moving) for (const s of all) s.snap(s.target);
    this.#draw();
    this.#frame = moving ? requestAnimationFrame(this.#step) : 0;
  };

  #draw(): void {
    const [x, y, w, tall] = this.#hole.map((g) => g.value);
    const r = Math.min(ROUND, w / 2, tall / 2);
    this.#shade.setAttribute("viewBox", `0 0 ${innerWidth} ${innerHeight}`);
    const arc = (dx: number, dy: number) => `a${r} ${r} 0 0 1 ${dx} ${dy}`;
    this.#dim.setAttribute("d", `M0 0H${innerWidth}V${innerHeight}H0ZM${x + r} ${y}h${w - 2 * r}${arc(r, r)}v${tall - 2 * r}${arc(-r, r)}h${2 * r - w}${arc(-r, -r)}v${2 * r - tall}${arc(r, -r)}Z`);
    for (const [name, value] of Object.entries({ x, y, width: w, height: tall, rx: r })) this.#ring.setAttribute(name, String(value));
    this.#card.style.translate = `${this.#spot[0].value.toFixed(1)}px ${this.#spot[1].value.toFixed(1)}px`;
  }
}
