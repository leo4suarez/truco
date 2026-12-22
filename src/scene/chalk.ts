// El tanto de cada equipo, escrito a mano con tiza abajo del listón. El canvas lleva dos tintas:
// verde el tanto nuevo y azul el anterior, para borrarlo de a poco.

import type { Gpu, Texture } from "vgpu";
import { buildMips, mippedTexture, upload } from "./gpu.ts";
import type { Rect } from "./layout.ts";
import { handWrite } from "./handwriting.ts";
import { Spring } from "./math.ts";

const SIZE = [1536, 256] as const;

export class ChalkState {
  readonly texture: Texture;
  readonly opacity = new Spring(0, 0.5);
  /** 0: se ve el tanto anterior; 1: el nuevo. */
  readonly change = new Spring(1, 0.32);
  #canvas = document.createElement("canvas");
  #state = "";
  #previous = "";

  constructor(private gpu: Gpu, label: string) {
    [this.#canvas.width, this.#canvas.height] = SIZE;
    this.texture = mippedTexture(gpu, SIZE, label);
  }

  set(state: string, rect: Rect): void {
    if (state === this.#state) return;
    this.#previous = this.opacity.value > 0.05 ? this.#state : "";
    this.#state = state;
    this.change.snap(0);
    this.change.target = 1;

    const ctx = this.#canvas.getContext("2d")!;
    const [w, h] = SIZE;
    const virtual = (h * (rect.x1 - rect.x0)) / (rect.z1 - rect.z0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, w, h);
    ctx.setTransform(w / virtual, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "lighter";
    for (const [text, color] of [[this.#state, "#0f0"], [this.#previous, "#00f"]]) {
      ctx.strokeStyle = color;
      handWrite(ctx, text.toLocaleUpperCase("es-AR"), virtual / 2, 51, 150, 24);
    }
    upload(this.gpu, this.#canvas, this.texture);
    buildMips(this.gpu, this.texture);
  }
}
