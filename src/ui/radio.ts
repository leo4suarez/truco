import type { SettingsStore } from "../app/settings.ts";
import { h, toggle } from "./dom.ts";

/** Los controles de la radio, al lado de ella: prenderla y el volumen. */
export class RadioPanel {
  readonly el: HTMLElement;
  open = false;
  #opener: HTMLElement | null = null;
  #volume = h("input", { type: "range", min: 0, max: 100, "aria-label": "Volumen de la música" });
  #power: { el: HTMLElement; set: (on: boolean) => void };

  constructor(settings: SettingsStore, private onToggle: () => void) {
    this.#power = toggle({ label: "Música", value: settings.value.music, onChange: (on) => settings.set("music", on) });
    this.#volume.addEventListener("input", () => {
      settings.set("musicVolume", Number(this.#volume.value) / 100);
      // Mover la rueda la prende, como en la de verdad.
      if (!settings.value.music) settings.set("music", true);
    });
    this.el = h("section", { class: "radio", inert: true, "aria-label": "Radio" }, this.#power.el, this.#volume);
    this.el.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      this.close();
    });
    addEventListener("pointerdown", (e) => this.open && !this.el.contains(e.target as Node) && this.#outside(e), { capture: true });
    const paint = () => {
      const { music, musicVolume } = settings.value;
      this.#power.set(music);
      this.#volume.value = `${Math.round(musicVolume * 100)}`;
      this.#volume.style.setProperty("--fill", `${this.#volume.value}%`);
    };
    paint();
    settings.onChange((_, changed) => (changed === "music" || changed === "musicVolume") && paint());
  }

  /** Tocar la propia radio la cierra por su cuenta: acá sólo cuenta lo de afuera. */
  onRadio: (e: PointerEvent) => boolean = () => false;
  #outside(e: PointerEvent): void {
    if (!this.onRadio(e)) this.close();
  }

  toggle(opener: HTMLElement): void {
    if (this.open) return this.close();
    this.open = true;
    this.#opener = opener;
    this.el.inert = false;
    this.el.dataset.open = "";
    if (document.activeElement === opener) this.el.querySelector("input")!.focus({ preventScroll: true });
    this.onToggle();
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    const focused = this.el.contains(document.activeElement);
    this.el.inert = true;
    delete this.el.dataset.open;
    if (focused) this.#opener?.focus({ preventScroll: true });
    this.onToggle();
  }

  /** Arriba de la radio o, si no entra, abajo. `foot` es hasta dónde llega ella y `right`, dónde empieza el cajón si está abierto. */
  place([x, y]: readonly [number, number], foot: number, right: number): void {
    if (!this.open) return;
    const { offsetWidth: w, offsetHeight: hgt, style } = this.el;
    const above = y - hgt - 14;
    const left = Math.max(16, Math.min(right - w - 16, x - w / 2));
    style.translate = `${Math.round(left)}px ${Math.round(above > 16 ? above : foot + 10)}px`;
    // Sale de la radio, esté donde esté.
    style.transformOrigin = `${Math.round(x - left)}px ${above > 16 ? "100%" : "0"}`;
  }
}
