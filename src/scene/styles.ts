// Estéticas: el fósforo, el color de cada punta con su fuego, y las cajas para elegir.

import type { BoxId, HeadId, Kit } from "../app/settings.ts";
import type { Form, Shape } from "./layout.ts";
import { picture } from "./picture.ts";

type Rgb = readonly [number, number, number];

const lin = (hex: string): Rgb => {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255].map((v) => (v / 255) ** 2.2) as unknown as Rgb;
};

/** El fósforo de madera de siempre: lo único que se elige es la punta. Medidas en veces su largo; colores, en luz lineal. */
export const MATCH = {
  mesh: { stick: 0.125, head: 0.2, headLength: 0.125 },
  stick: lin("#d9b27c"),
  stickRough: 0.72,
  headRough: 0.62,
};
/** La mezcla con la que viene, y cómo se la dibuja en el panel. */
const PASTE = { scene: "#b0261b", swatch: "#b8281c" };

export interface FireInk {
  /** Borde, cuerpo y corazón de la llama; después, la luz que tira sobre la mesa. */
  low: Rgb;
  mid: Rgb;
  core: Rgb;
  glow: Rgb;
  /** Cuánto se nota la base azul del fuego de madera. */
  blue: number;
}

export interface HeadLook {
  name: string;
  /** Color de la mezcla. El original es el de siempre. */
  paste?: string;
  fire: FireInk;
}

const WOOD_FIRE: FireInk = { low: [1, 0.16, 0.02], mid: [1, 0.46, 0.09], core: [1, 0.8, 0.42], glow: [1, 0.42, 0.12], blue: 1 };

/** Fuego de un solo tono. Los colores que el ojo ve oscuros arden con más fuerza. */
function fire(tone: Rgb, gain: number, heart: number): FireInk {
  const each = (f: (v: number) => number) => tone.map(f) as unknown as Rgb;
  return {
    low: each((v) => v ** 1.7 * gain),
    mid: each((v) => (v * 0.92 + 0.08) * gain),
    core: each((v) => (v + (1 - v) * heart) * gain),
    glow: each((v) => v * gain),
    blue: 0,
  };
}

export const HEADS: Record<HeadId, HeadLook> = {
  original: { name: "Original", fire: WOOD_FIRE },
  rojo: { name: "Rojo", paste: "#c4221a", fire: fire([1, 0.1, 0.035], 1.25, 0.42) },
  amarillo: { name: "Amarillo", paste: "#efb21d", fire: fire([1, 0.68, 0.06], 1, 0.55) },
  verde: { name: "Verde", paste: "#2c8a3d", fire: fire([0.12, 1, 0.2], 0.95, 0.5) },
  celeste: { name: "Celeste", paste: "#5cb3e4", fire: fire([0.16, 0.72, 1], 1.1, 0.55) },
  azul: { name: "Azul", paste: "#2146b8", fire: fire([0.07, 0.2, 1], 1.7, 0.42) },
  violeta: { name: "Violeta", paste: "#6f37b0", fire: fire([0.5, 0.12, 1], 1.45, 0.45) },
  rosa: { name: "Rosa", paste: "#e0528f", fire: fire([1, 0.17, 0.48], 1.2, 0.5) },
};

/** Color de la punta, para dibujarla en el panel. */
export const headColor = (head: HeadId): string => HEADS[head].paste ?? PASTE.swatch;
/** Lo mismo, en luz lineal, para la escena. */
export const headPaste = (head: HeadId): Rgb => lin(HEADS[head].paste ?? PASTE.scene);

export const LABEL = { width: 1536, height: 1024 };

export interface BoxLook {
  name: string;
  side: Rgb;
  striker: Rgb;
  /** Dirección de la etiqueta. */
  art: string;
  /** La etiqueta se lee con la caja parada: en la mesa se gira y los fósforos salen por arriba. La imagen viene acostada, con lo de arriba a la derecha. */
  tall?: boolean;
  /** Largo y ancho con respecto a la caja común, cuando la etiqueta tiene otra proporción. */
  shape?: Shape;
  /** Cuánto se gastaron la tinta y el raspador: 0 es recién comprada. */
  wear?: number;
  /** Cuánto cubre el raspador entre punto y punto. Con 1 es una franja lisa, con el color de la caja arriba y abajo. */
  coat?: number;
  /** Lámina con las partes que llevan laca encima de la tinta, en blanco. El resto queda mate. */
  lacquer?: string;
}

// Las etiquetas de referencia, rehechas tinta por tinta.
const art = (name: string) => new URL(`../assets/cajas/${name}.webp`, import.meta.url).href;

export const BOXES: Record<BoxId, BoxLook> = {
  patitos: { name: "Tres Patitos", side: lin("#d92f27"), striker: lin("#7d5440"), art: art("patitos"), wear: 0, coat: 1 },
  fragata: { name: "Fragata", side: lin("#dfe6e8"), striker: lin("#5a3340"), art: art("fragata") },
  ranchera: { name: "Ranchera", side: lin("#11529c"), striker: lin("#5a3324"), art: art("ranchera"), wear: 0 },
  parana: { name: "Paraná", side: lin("#dcc59d"), striker: lin("#4a2a20"), art: art("parana") },
  rey: { name: "El Rey", side: lin("#efece2"), striker: lin("#4a2a24"), art: art("rey"), tall: true },
  condor: { name: "Cóndor", side: lin("#eadfbf"), striker: lin("#5a2028"), art: art("condor") },
  diablo: { name: "El Diablo", side: lin("#c91f29"), striker: lin("#2a1622"), art: art("diablo"), tall: true, shape: [1.155, 0.866] },
  gallo: { name: "El Gallo", side: lin("#e4dacd"), striker: lin("#3a2622"), art: art("gallo"), tall: true, wear: 0.6 },
  yaguarete: { name: "Match Sticks", side: lin("#1f93a5"), striker: lin("#33211f"), art: art("match-sticks"), lacquer: art("match-sticks-laca") },
  felice: { name: "Felice", side: lin("#0c4a2c"), striker: lin("#8c5733"), art: art("felice"), wear: 0, coat: 1, lacquer: art("felice-laca") },
  estrellas: { name: "Three Stars", side: lin("#ecd676"), striker: lin("#2f1a16"), art: art("three-stars") },
  labrador: { name: "Labrador", side: lin("#4a0d1a"), striker: lin("#40231e"), art: art("perro"), wear: 0 },
};

/** La etiqueta entera, del tamaño de `LABEL`. Con laca van los píxeles sueltos: el alfa dice cuánto de mate, y un lienzo le comería color a la tinta. */
export async function drawLabel(id: BoxId): Promise<HTMLCanvasElement | ImageData> {
  const { art, lacquer } = BOXES[id];
  const [ink, gloss] = await Promise.all([picture(art), lacquer ? picture(lacquer) : null]);
  const canvas = document.createElement("canvas");
  canvas.width = LABEL.width;
  canvas.height = LABEL.height;
  const ctx = canvas.getContext("2d")!;
  const draw = (image: ImageBitmap) => ctx.drawImage(image, 0, 0, LABEL.width, LABEL.height);
  draw(ink);
  if (!gloss) return canvas;
  const read = () => ctx.getImageData(0, 0, LABEL.width, LABEL.height);
  const label = read();
  draw(gloss);
  const mask = read().data;
  for (let i = 0; i < mask.length; i += 4) label.data[i + 3] = 255 - mask[i];
  return label;
}

/** Cómo es y cómo se apoya la caja de cada equipo. */
export const forms = (kits: Readonly<[Kit, Kit]>): [Form, Form] =>
  kits.map(({ box }) => ({ tall: !!BOXES[box].tall, shape: BOXES[box].shape ?? [1, 1] })) as [Form, Form];
