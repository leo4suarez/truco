import assert from "node:assert/strict";
import { test } from "node:test";
import { Board, type BoardEvents } from "../src/scene/board.ts";
import { BIG_BOX, BOX, MATCH_LENGTH, aloft, busy, createLayout, shade, sized, type Form } from "../src/scene/layout.ts";

type View = 15 | 30;

function table(view: View, mode: "lados" | "centro", scores: [number, number]) {
  const log: string[] = [];
  const events: BoardEvents = { impact() {}, take() {}, back() {}, ignite: (side, final) => log.push(`fuego ${side}${final ? " final" : ""}`), burned: (side) => log.push(`quemadas ${side}`) };
  const board = new Board(events);
  const layout = createLayout(view, mode);
  board.start(layout, scores, 30, true);
  const run = (seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 60) board.step(1 / 60);
  };
  run(3);
  return { board, layout, log, run, mine: () => board.bodies.filter((b) => b.side === 0) };
}

for (const mode of ["lados", "centro"] as const) {
  test(`el fósforo 15 cae en su lugar y se quema con los demás (tablero de 15, cajas: ${mode})`, () => {
    const { board, layout, log, run, mine } = table(15, mode, [14, 3]);
    assert.equal(mine().length, 14);
    board.sync([15, 3], 30);
    assert.equal(mine().length, 15);
    assert.equal(board.closing(0), true);

    // Prende recién cuando los quince están apoyados, el último incluido.
    while (!log.length) board.step(1 / 60);
    const last = mine().find((b) => b.index === 14)!;
    assert.equal(last.mode, "rest");
    assert.deepEqual([last.pos[0], last.pos[2]], [layout.slots[0][14].x, layout.slots[0][14].z]);
    assert.ok(mine().every((b) => b.burnTo === 1));

    run(12);
    assert.deepEqual(log, ["fuego 0", "quemadas 0"]);
    assert.equal(board.closing(0), false);
    assert.equal(mine().length, 0);
    assert.equal(board.bodies.filter((b) => b.side === 1).length, 3);
  });

  test(`con el tablero de 30, llegar a 15 no quema nada (cajas: ${mode})`, () => {
    const { board, log, run, mine } = table(30, mode, [14, 3]);
    board.sync([15, 3], 30);
    assert.equal(board.closing(0), false);
    run(6);
    board.sync([16, 3], 30);
    run(6);
    assert.deepEqual(log, []);
    assert.equal(mine().length, 16);
    assert.ok(mine().every((b) => b.mode === "rest" && b.burn === 0));
  });
}

test("cambiar de tablero con las malas cerradas las guarda o las trae, sin fuego", () => {
  const { board, log, run, mine } = table(30, "lados", [18, 3]);
  assert.equal(mine().length, 18);
  board.relayout(createLayout(15, "lados"));
  run(4);
  assert.deepEqual(mine().map((b) => b.index).sort((a, b) => a - b), [15, 16, 17]);
  assert.equal(board.bodies.length, 6);
  board.relayout(createLayout(30, "lados"));
  run(4);
  assert.equal(mine().length, 18);
  assert.ok(mine().every((b) => b.mode === "rest" && b.burn === 0));
  assert.deepEqual(log, []);
});

test("si se pasa al tablero de 30 mientras arden las malas, el fuego se apaga y quedan enteras", () => {
  const { board, run, mine } = table(15, "lados", [14, 0]);
  board.sync([15, 0], 30);
  run(1.8);
  board.relayout(createLayout(30, "lados"));
  assert.equal(board.closing(0), false);
  run(6);
  assert.equal(mine().length, 15);
  assert.ok(mine().every((b) => b.burn === 0 && b.ash === 0));
});

const LYING: Form = { tall: false, shape: [1, 1] };
const TALL: Form = { tall: true, shape: [1, 1] };
const SLIM: Form = { tall: true, shape: [1.155, 0.866] };
const FORMS = [[TALL, LYING], [LYING, TALL], [SLIM, TALL], [TALL, SLIM], [SLIM, SLIM]] as const;
for (const view of [15, 30] as const)
  for (const mode of ["lados", "centro"] as const)
    for (const narrow of [false, true])
      test(`las cajas paradas, abiertas, no pisan los fósforos (tablero de ${view}, cajas: ${mode}${narrow ? ", teléfono" : ""})`, () => {
        for (const forms of FORMS) {
          const { area, slots, boxes } = createLayout(view, mode, narrow, forms);
          (mode === "centro" ? [2] : [0, 1]).forEach((i) => {
            const box = boxes[i];
            const { tall: stands, shape } = forms[mode === "centro" ? 0 : i];
            const size = sized(mode === "centro" ? BIG_BOX : BOX, shape);
            assert.equal(Math.abs(Math.sin(box.yaw)) > 0.9, stands);
            const [w, d] = stands ? [size.width, size.length] : [size.length, size.width];
            const tray = 0.5 * 0.66 * size.length;
            const rect = { x0: box.x - w / 2, x1: box.x + w / 2, z0: box.z - d / 2 - (stands ? tray : 0), z1: box.z + d / 2 };
            assert.ok(rect.x0 >= area.x0 - 0.5 && rect.x1 <= area.x1 + 0.5 && rect.z1 <= area.z1);
            const half = MATCH_LENGTH / 2;
            // Cada fósforo, con lo que ocupa acostado o parado.
            for (const { x, z, yaw } of slots.flat()) {
              const [dx, dz] = [Math.abs(Math.cos(yaw)) * half + 0.2, Math.abs(Math.sin(yaw)) * half + 0.2];
              assert.ok(x + dx < rect.x0 || x - dx > rect.x1 || z + dz < rect.z0 || z - dz > rect.z1, `caja ${i} sobre un fósforo`);
            }
          });
        }
      });

test("si la caja cambia de lado para abrir, primero se cierra", () => {
  const { board, run } = table(15, "lados", [0, 0]);
  const box = board.boxes.all[1];
  assert.equal(box.opens, -1);
  board.relayout(createLayout(15, "lados", false, [LYING, SLIM]));
  while (box.opens === -1) board.step(1 / 60);
  assert.ok(box.open.value < 0.05);
  run(3);
  assert.ok(Math.abs(box.open.value - 0.45) < 0.01);
  assert.ok(Math.abs(Math.sin(box.yaw.value)) > 0.9);
  // Más larga que ancha: entran menos fósforos por capa y siguen adentro.
  assert.equal(box.size.length, BOX.length * 1.155);
  for (let i = 0; i < box.capacity; i++) {
    const { pos } = box.matchPose(i);
    assert.ok(Math.abs(pos[0] - box.x.value) < box.size.width / 2);
  }
});

test("arrastrando el fósforo 15 queda apoyado y se quema, no colgado en el aire", () => {
  const { board, run, mine } = table(15, "lados", [14, 0]);
  board.grabFromBox(0);
  run(0.3);
  const body = board.drop()!;
  board.sync([15, 0], 30, { adopt: { body, side: 0 } });
  assert.ok(mine().includes(body));
  run(12);
  assert.equal(board.bodies.length, 0);
});

test("anotar 16 mientras arden las malas, y deshacer el 15, no dejan nada de más", () => {
  const { board, log, run, mine } = table(15, "lados", [14, 0]);
  board.sync([15, 0], 30);
  run(1.5);
  board.sync([16, 0], 30);
  assert.equal(board.closing(0), false);
  run(12);
  assert.deepEqual(mine().map((b) => b.index), [15]);
  board.sync([15, 0], 30);
  board.sync([14, 0], 30);
  run(6);
  assert.equal(mine().length, 14);
  assert.ok(mine().every((b) => b.mode === "rest" && b.burn === 0));
  assert.deepEqual(log, ["fuego 0"]);
});

for (const view of [15, 30] as const)
  for (const mode of ["lados", "centro"] as const)
    test(`en el teléfono parado todo entra y nada se pisa (tablero de ${view}, cajas: ${mode})`, () => {
      const { area, slots, boxes, names } = createLayout(view, mode, true);
      // Más angosto que alto, como la pantalla.
      assert.ok(area.x1 - area.x0 <= 30);
      const lowest = Math.max(...slots.flat().map((s) => s.z)) + MATCH_LENGTH / 2;
      const used = mode === "centro" ? [boxes[2]] : [boxes[0], boxes[1]];
      const size = mode === "centro" ? BIG_BOX : BOX;
      for (const box of used) {
        assert.ok(box.z - size.width / 2 > lowest);
        assert.ok(box.z + size.width / 2 <= area.z1);
        assert.ok(Math.abs(box.x) + size.length / 2 <= area.x1);
      }
      assert.ok(names[1].x - names[0].x >= 2 * 7.5 * names[0].scale);
    });

for (const view of [15, 30] as const)
  for (const mode of ["lados", "centro"] as const)
    test(`en el teléfono, el mazo y la radio van arriba sin pisar nada (tablero de ${view}, cajas: ${mode})`, () => {
      const plain = createLayout(view, mode, true);
      const layout = createLayout(view, mode, true, undefined, true);
      // Hacerles lugar no corre el tablero ni las cajas.
      assert.deepEqual([layout.names, layout.slots, layout.boxes, layout.states], [plain.names, plain.slots, plain.boxes, plain.states]);
      assert.ok(layout.area.x1 === plain.area.x1 && layout.area.z0 < plain.area.z0);
      const tops = busy(layout).map((r) => r.z0);
      // Con poco alto quedan pegados a los listones; con mucho, contra el borde de arriba.
      for (const far of [layout.area.z0, layout.area.z0 - 14]) {
        const { deck, radio } = aloft(layout, far, 17)!;
        const [card, set] = [shade(deck.yaw, 6.1, 9.5), shade(radio.yaw, 9.6, 2.5)];
        assert.equal(deck.x, 0);
        assert.ok(deck.z + card.hz < Math.min(...tops) && radio.z + set.hz < Math.min(...tops));
        assert.ok(deck.z - card.hz > far - 1.2, "el mazo entra en la pantalla");
        assert.ok(radio.x - set.hx > card.hx, "la radio no toca el mazo");
        assert.ok(radio.x + set.hx < 17, "la radio entra a lo ancho");
      }
      assert.equal(aloft(plain, -30, 17), null);
    });
