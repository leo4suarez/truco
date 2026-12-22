import assert from "node:assert/strict";
import { test } from "node:test";
import { inward, leash, pulled, turned, type Hem, type P } from "../src/scene/cloth.ts";
import { busy, createLayout, footprint, settle, BOX } from "../src/scene/layout.ts";

const hem: Hem = { a: [12, 25], b: [16, -25] };
const seen: P[] = [[-30, -20], [30, -20], [-22, 18], [22, 18]];
const near = (a: number, b: number, what = "") => assert.ok(Math.abs(a - b) < 1e-9, `${what} ${a} ≠ ${b}`);

test("sin tocarla, la tela queda en su borde", () => {
  const { n, t } = inward(hem);
  const now = pulled(hem, [0, 0, 0]);
  near(now.n[0], n[0]);
  near(now.n[1], n[1]);
  near(now.t, t);
  near(now.slide, 0);
});

test("al girarla, el punto de la mano no se mueve de la tela", () => {
  const pivot: P = [18, 4];
  /** Lugar de un punto de la mesa sobre la tela: a lo ancho y a lo largo. */
  const onCloth = (pull: readonly [number, number, number]) => {
    const { n, t, slide } = pulled(hem, pull);
    return [pivot[0] * n[0] + pivot[1] * n[1] - t, pivot[1] * n[0] - pivot[0] * n[1] - slide];
  };
  const from = [3, -2, 0.2] as const;
  const [across, along] = onCloth(from);
  for (const by of [0.4, -1.1, Math.PI]) {
    const now = onCloth(turned(hem, from, pivot, by));
    near(now[0], across, "a lo ancho");
    near(now[1], along, "a lo largo");
  }
});

test("por más que se tire, siempre queda tela a la vista", () => {
  for (const pull of [[400, 0, 0], [-400, 300, 1], [90, -90, -2.4]] as const) {
    const { n, t } = pulled(hem, leash(hem, pull, seen));
    assert.ok(Math.max(...seen.map((p) => p[0] * n[0] + p[1] * n[1])) - t >= 4 - 1e-9);
  }
});

test("una caja soltada encima de algo termina en un lugar libre", () => {
  for (const view of [15, 30] as const) {
    const layout = createLayout(view, "lados", false, undefined, true);
    const rocks = busy(layout);
    const foot = footprint(layout.boxes[0], BOX);
    for (const rock of rocks) {
      const [x, z] = settle([(rock.x0 + rock.x1) / 2, (rock.z0 + rock.z1) / 2], foot, rocks, [[-60, -30], [60, -30], [-60, 30], [60, 30]]);
      const over = rocks.filter((r) => x + foot.x + foot.hx > r.x0 && x + foot.x - foot.hx < r.x1 && z + foot.z + foot.hz > r.z0 && z + foot.z - foot.hz < r.z1);
      assert.equal(over.length, 0, `vista ${view}`);
    }
  }
});
