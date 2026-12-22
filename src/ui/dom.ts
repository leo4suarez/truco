type Child = Node | string | number | null | undefined | false;
type Props = Record<string, unknown> & { on?: { [K in keyof HTMLElementEventMap]?: (event: HTMLElementEventMap[K]) => void } };

/** Crea un elemento. Las claves van como atributo; `on` lleva los eventos. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "on") {
      for (const [name, fn] of Object.entries(value as object)) el.addEventListener(name, fn as EventListener);
    } else if (value === false || value == null) continue;
    else if (value === true) el.setAttribute(key, "");
    else el.setAttribute(key, String(value));
  }
  el.append(...children.filter((c): c is Node | string | number => c != null && c !== false).map((c) => (c instanceof Node ? c : String(c))));
  return el;
}

const ICONS = {
  undo: '<path d="M4 9h9.5a5.5 5.5 0 0 1 0 11H8"/><path d="M8 4.5 3.5 9 8 13.5"/>',
  redo: '<path d="M20 9h-9.5a5.5 5.5 0 0 0 0 11H16"/><path d="M16 4.5 20.5 9 16 13.5"/>',
  music: '<path d="M9 17.5V5.2l10-2v12.3"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="16.5" cy="15.5" r="2.5"/>',
  sound: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"/>',
  down: '<path d="m6 9.5 6 6 6-6"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  off: '<path d="M4 4l16 16"/>',
} as const;

export type IconName = keyof typeof ICONS;

export function svg(viewBox: string, className: string, content: string): SVGSVGElement {
  const holder = document.createElement("div");
  holder.innerHTML = `<svg viewBox="${viewBox}" class="${className}" aria-hidden="true">${content}</svg>`;
  return holder.firstElementChild as SVGSVGElement;
}

export const icon = (name: IconName, slashed = false): SVGSVGElement =>
  svg("0 0 24 24", "icon", `${ICONS[name]}${slashed ? `<g class="slash">${ICONS.off}</g>` : ""}`);

interface Option<T extends string> {
  value: T;
  label: string;
  /** Muestra que va arriba del nombre. */
  sample?: Element;
}

/** Grupo de opciones con radios de verdad: flechas del teclado y lector de pantalla andan solos. */
export function choice<T extends string>(config: {
  name: string;
  legend: string;
  hideLegend?: boolean;
  options: Option<T>[];
  value: T;
  onPick: (value: T) => void;
  className?: string;
}): { el: HTMLFieldSetElement; set: (value: T) => void } {
  const inputs = config.options.map((o) => {
    const input = h("input", { type: "radio", name: config.name, value: o.value });
    input.checked = o.value === config.value;
    input.addEventListener("change", () => input.checked && config.onPick(o.value));
    return input;
  });
  const el = h(
    "fieldset",
    { class: `choice ${config.className ?? ""}` },
    h("legend", { class: config.hideLegend ? "oculto" : "" }, config.legend),
    h("div", { class: "options" }, ...config.options.map((o, i) => h("label", { class: "option" }, inputs[i], o.sample, h("span", {}, o.label)))),
  );
  return { el, set: (value) => inputs.forEach((input) => (input.checked = input.value === value)) };
}

export function toggle(config: { label: string; value: boolean; onChange: (on: boolean) => void }): { el: HTMLElement; set: (on: boolean) => void } {
  const input = h("input", { type: "checkbox", role: "switch" });
  input.checked = config.value;
  input.addEventListener("change", () => config.onChange(input.checked));
  return { el: h("label", { class: "toggle" }, h("span", {}, config.label), input), set: (on) => (input.checked = on) };
}

/** Perilla con su valor en por ciento al lado del título. */
export function slider(config: { label: string; min: number; max: number; value: number; snap?: number; onInput: (percent: number) => void }): HTMLElement {
  const { label, min, max, snap } = config;
  const input = h("input", { type: "range", min, max, step: 1, value: config.value, "aria-label": label });
  const shown = h("output", { "aria-hidden": "true" });
  const show = () => {
    shown.textContent = `${input.value} %`;
    input.setAttribute("aria-valuetext", `${input.value} por ciento`);
    input.style.setProperty("--fill", `${((Number(input.value) - min) / (max - min)) * 100}%`);
  };
  show();
  input.addEventListener("input", () => {
    if (snap !== undefined && Math.abs(Number(input.value) - snap) <= 2) input.value = `${snap}`;
    show();
    config.onInput(Number(input.value));
  });
  return h("section", { class: "knob" }, h("h3", {}, label, shown), input);
}
