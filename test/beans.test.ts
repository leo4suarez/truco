import assert from "node:assert/strict";
import { test } from "node:test";
import { ASHTRAY } from "../src/scene/ashtray.ts";
import { BEAN, BEAN_STRIDE, BOWL, BOWL_STRIDE, HEAP, beanMesh, bowlMesh, heap } from "../src/scene/beans.ts";
import { Board, type BoardEvents } from "../src/scene/board.ts";
import { busy, createLayout, type Slot } from "../src/scene/layout.ts";

type View = 15 | 30;

function table(view: View, scores: [number, number]) {
  const log: string[] = [];
  const events: BoardEvents = { impact() {}, take() {}, back() {}, clink: () => log.push("vidrio"), ignite: () => log.push("fuego"), burned: () => log.push("quemadas") };
  const board = new Board(events);
  const layout = createLayout(view, "cazuela");
  board.tray = { pos: [layout.ashtray.x, 0, layout.ashtray.z], yaw: { value: 0 } };
  board.start(layout, scores, 30, true);
  const run = (seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 60) board.step(1 / 60);
  };
  run(3);
  const of = (side: 0 | 1) => board.bodies.filter((b) => b.side === side);
  return { board, layout, log, run, mine: () => of(0), theirs: () => of(1), ashes: () => board.bodies.filter((b) => b.mode === "discarded") };
}

/** El eje de un poroto, para medir cuánto lo separa de otro. */
const spine = ({ x, z, yaw }: Slot) => [-0.5, -0.25, 0, 0.25, 0.5].map((t) => [x + Math.cos(yaw) * t * (BEAN.length - BEAN.width), z - Math.sin(yaw) * t * (BEAN.length - BEAN.width)]);
const gap = (a: Slot, b: Slot) => Math.min(...spine(a).flatMap(([ax, az]) => spine(b).map(([bx, bz]) => Math.hypot(ax - bx, az - bz)))) - BEAN.width;

test("las mallas miran para afuera", () => {
  for (const [mesh, stride] of [[beanMesh(), BEAN_STRIDE], [bowlMesh(), BOWL_STRIDE]] as const) {
    const { vertices: v, indices } = mesh;
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => indices[t + k] * stride);
      const [u, w] = [b, c].map((o) => [0, 1, 2].map((k) => v[o + k] - v[a + k]));
      const face = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      if (Math.hypot(...face) > 1e-7) assert.ok(face[0] * v[a + 3] + face[1] * v[a + 4] + face[2] * v[a + 5] > 0);
    }
  }
  const { vertices: v } = beanMesh();
  for (let i = 0; i < v.length; i += BEAN_STRIDE) assert.ok(v[i] * v[i + 3] + v[i + 1] * v[i + 4] + v[i + 2] * v[i + 5] > 0);
});

test("los porotos de la cazuela quedan adentro y apoyados", () => {
  const pile = heap();
  assert.equal(pile.length, HEAP.full);
  assert.ok(pile.every(({ pos: [x, y, z] }) => Math.hypot(x, z) < BOWL.inner && y > 0 && y < BOWL.height * 2.2));
});

for (const narrow of [false, true])
  for (const view of [15, 30] as const)
    test(`con porotos nada se pisa (${narrow ? "teléfono" : "mesa"}, tablero de ${view})`, () => {
      for (const props of [false, true]) {
        const layout = createLayout(view, "cazuela", narrow, undefined, props);
        const { area, slots, boxes, ashtray, lines } = layout;
        const bowl = boxes[3];
        assert.ok(Math.hypot(bowl.x - ashtray.x, bowl.z - ashtray.z) > BOWL.radius + ASHTRAY.radius);
        assert.ok(Math.abs(bowl.x) + BOWL.radius <= area.x1 + 0.01 && bowl.z + BOWL.radius <= area.z1 + 0.01);
        const all = slots.flat();
        all.forEach((a, i) => {
          for (const b of all.slice(i + 1)) assert.ok(gap(a, b) > 0, `dos porotos encimados: ${JSON.stringify([a, b])}`);
          assert.ok(Math.hypot(a.x - bowl.x, a.z - bowl.z) > BOWL.radius + BEAN.length / 2);
          assert.ok(Math.hypot(a.x - ashtray.x, a.z - ashtray.z) > ASHTRAY.radius + BEAN.length / 2);
          // Tampoco tapan la tiza.
          for (const [x0, z0, x1, z1] of lines) assert.ok(Math.hypot(Math.max(Math.min(x0, x1) - a.x, 0, a.x - Math.max(x0, x1)), Math.max(Math.min(z0, z1) - a.z, 0, a.z - Math.max(z0, z1))) > BEAN.width / 2);
        });
        for (const { x0, x1, z0, z1 } of busy(layout)) assert.ok(Math.hypot(Math.max(x0 - ashtray.x, 0, ashtray.x - x1), Math.max(z0 - ashtray.z, 0, ashtray.z - z1)) > ASHTRAY.radius);
      }
    });

test("los porotos no se queman: al cerrar las malas vuelven a la cazuela", () => {
  const { board, layout, log, run, mine, theirs } = table(15, [14, 3]);
  assert.ok(board.bodies.every((b) => b.bean));
  board.sync([15, 3], 30);
  assert.equal(mine().length, 15);
  assert.equal(board.closing(0), true);
  run(8);
  assert.equal(mine().filter((b) => b.mode === "rest").length, 0);
  assert.equal(theirs().length, 3);
  assert.equal(board.closing(0), false);
  assert.equal(log.includes("fuego"), false);
  assert.ok(board.bodies.every((b) => b.burn === 0 && b.ash === 0));
  board.sync([16, 3], 30);
  run(3);
  const [first] = mine();
  assert.deepEqual([first.mode, first.pos[0], first.pos[2]], ["rest", layout.slots[0][15 % layout.slots[0].length].x, layout.slots[0][15 % layout.slots[0].length].z]);
});

for (const wait of [0.1, 0.6, 1.2, 2, 8])
  test(`deshacer el 15 a los ${wait} s: vuelven catorce, y el último va al cenicero`, () => {
    const { board, run, mine, ashes } = table(15, [14, 2]);
    board.sync([15, 2], 30);
    run(wait);
    board.sync([14, 2], 30, { toss: true });
    run(6);
    assert.deepEqual(mine().map((b) => b.index).sort((a, b) => a - b), Array.from({ length: 14 }, (_, i) => i));
    assert.ok(mine().every((b) => b.mode === "rest"));
    assert.equal(ashes().length, 1);
    assert.equal(board.bodies.length, 17);
  });

test("ganar no prende nada, y deshacerlo deja el tanteo como estaba", () => {
  const { board, log, run, mine, ashes } = table(30, [29, 4]);
  for (const wait of [0.2, 1.4, 5]) {
    board.sync([30, 4], 30, { recover: true });
    run(wait);
    board.sync([29, 4], 30, { toss: true });
    run(5);
    assert.equal(mine().length, 29);
    assert.equal(ashes().length, 1);
    assert.ok(mine().every((b) => b.mode === "rest" && b.burn === 0));
  }
  assert.equal(log.includes("fuego"), false);
});

test("deshacer y rehacer rápido no pierde ni repite porotos", () => {
  const { board, run, mine, ashes } = table(15, [9, 9]);
  for (let i = 0; i < 12; i++) {
    board.sync([8, 9], 30, { toss: true });
    run(0.05 + (i % 4) * 0.13);
    board.sync([9, 9], 30, { recover: true });
    run(0.05 + (i % 3) * 0.17);
  }
  run(3);
  assert.deepEqual([mine().length, ashes().length, board.bodies.length], [9, 0, 18]);
});

test("cambiar entre fósforos y porotos a mitad de partida respeta el tanteo, aunque se cambie de idea rápido", () => {
  const { board, run, mine, theirs } = table(15, [9, 4]);
  for (const mode of ["lados", "cazuela", "centro", "cazuela", "lados"] as const) {
    board.relayout(createLayout(15, mode));
    run(0.35);
  }
  run(4);
  assert.deepEqual([mine().length, theirs().length, board.bodies.length], [9, 4, 13]);
  assert.ok(board.bodies.every((b) => !b.bean && b.mode === "rest"));
  board.relayout(createLayout(30, "cazuela"));
  run(4);
  assert.deepEqual([mine().length, theirs().length, board.bodies.length], [9, 4, 13]);
  assert.ok(board.bodies.every((b) => b.bean && b.mode === "rest"));
});

test("cambiar mientras vuelven las malas no deja nada en el aire", () => {
  const { board, run, mine } = table(15, [14, 0]);
  board.sync([15, 0], 30);
  run(1);
  board.relayout(createLayout(15, "lados"));
  run(5);
  assert.equal(board.closing(0), false);
  assert.equal(mine().length, 0);
  assert.equal(board.bodies.length, 0);
});

test("en la recepción también se cambia, ida y vuelta, sin que sobre ninguno", () => {
  const { board, run } = table(15, [3, 3]);
  board.lobby(false);
  run(4);
  const beans = board.bodies.length;
  assert.ok(board.bodies.every((b) => b.bean && b.mode === "rest"));
  for (const on of [false, true, false, true, false]) {
    board.counter(on);
    run(0.2);
  }
  run(5);
  assert.ok(board.bodies.every((b) => !b.bean && b.mode === "rest"));
  board.counter(true);
  run(5);
  assert.equal(board.bodies.length, beans);
});
