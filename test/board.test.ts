import assert from "node:assert/strict";
import { test } from "node:test";
import { ASHTRAY } from "../src/scene/ashtray.ts";
import { Board, type Body, type BoardEvents } from "../src/scene/board.ts";
import type { V3 } from "../src/scene/math.ts";
import { BIG_BOX, BOX, MATCH_LENGTH, aloft, busy, createLayout, shade, sized, type Form } from "../src/scene/layout.ts";

type View = 15 | 30;

function table(view: View, mode: "lados" | "centro", scores: [number, number]) {
  const log: string[] = [];
  const events: BoardEvents = { impact() {}, take() {}, back() {}, clink: () => log.push("vidrio"), ignite: (side, final) => log.push(`fuego ${side}${final ? " final" : ""}`), burned: (side) => log.push(`quemadas ${side}`) };
  const board = new Board(events);
  const layout = createLayout(view, mode);
  board.tray = { pos: [layout.ashtray.x, 0, layout.ashtray.z], yaw: { value: 0 } };
  board.start(layout, scores, 30, true);
  const run = (seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 60) board.step(1 / 60);
  };
  run(3);
  return { board, layout, log, run, mine: () => board.bodies.filter((b) => b.side === 0), ashes: () => board.bodies.filter((b) => b.mode === "discarded") };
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
      // En su caja es más largo: baja del borde lo que hace falta, sin llegar a los listones.
      const [width, length] = [5.43, 10.69];
      const boxed = createLayout(view, mode, true, undefined, true, length);
      for (const far of [boxed.area.z0, boxed.area.z0 - 14]) {
        const { deck, radio } = aloft(boxed, far, 17)!;
        const card = shade(deck.yaw, width, length);
        assert.ok(deck.z - card.hz > far - 1.2 && deck.z + card.hz < Math.min(...busy(boxed).map((r) => r.z0)));
        assert.ok(radio.x - shade(radio.yaw, 9.6, 2.5).hx > card.hx);
      }
    });

/** Adentro del cenicero: ninguna punta pasa la pared ni toca la madera. */
function within(b: Body, [x, , z]: V3) {
  const reach = Math.cos(b.pitch) * MATCH_LENGTH * 0.5;
  for (const end of [-1, 1]) assert.ok(Math.hypot(b.pos[0] + Math.cos(b.yaw) * reach * end - x, b.pos[2] - Math.sin(b.yaw) * reach * end - z) < 2.75);
  assert.ok(b.pos[1] - Math.abs(Math.sin(b.pitch)) * MATCH_LENGTH * 0.5 > 0.4);
}

for (const [view, mode] of [[15, "lados"], [30, "centro"]] as const)
  test(`al deshacer el fósforo cae en el cenicero, y al rehacer sale de ahí (tablero de ${view}, cajas: ${mode})`, () => {
    const { board, layout, log, run, mine, ashes } = table(view, mode, [7, 3]);
    const gone = mine().find((b) => b.index === 6)!;
    board.sync([6, 3], 30, { toss: true });
    let high = 0;
    for (let t = 0; t < 2; t += 1 / 60) {
      board.step(1 / 60);
      const near = Math.hypot(gone.pos[0] - layout.ashtray.x, gone.pos[2] - layout.ashtray.z);
      // Pasa por encima del borde, no a través.
      if (gone.mode === "tossed" && near < 3.3 && near > 1.2) assert.ok(gone.pos[1] > ASHTRAY.height, `a ${near} del medio va a ${gone.pos[1]}`);
      high = Math.max(high, gone.pos[1]);
    }
    assert.ok(high < 6);
    assert.deepEqual(ashes(), [gone]);
    assert.ok(log.includes("vidrio"));
    within(gone, board.tray.pos);

    board.sync([7, 3], 30, { recover: true });
    assert.equal(mine().find((b) => b.index === 6), gone);
    run(2.5);
    const slot = layout.slots[0][6];
    assert.deepEqual([gone.mode, gone.pos[0], gone.pos[2]], ["rest", slot.x, slot.z]);
    assert.equal(board.bodies.length, 10);
  });

test("el cenicero junta diez fósforos; cada uno queda adentro, y se mueven con él", () => {
  const { board, run, ashes } = table(30, "lados", [14, 14]);
  for (let n = 13; n >= 0; n--) {
    board.sync([n, 14], 30, { toss: true });
    run(0.2);
  }
  run(3);
  assert.equal(ashes().length, 10);
  assert.equal(board.bodies.length, 24);
  for (const b of ashes()) within(b, board.tray.pos);
  const before = ashes().map((b) => b.pos[0]);
  board.tray = { pos: [board.tray.pos[0] - 5, 2, board.tray.pos[2]], yaw: { value: 0 } };
  run(1 / 60);
  ashes().forEach((b, i) => assert.ok(Math.abs(b.pos[0] - before[i] + 5) < 1e-6 && b.pos[1] > 2.4));
  // Al irse de la partida se vacía: en la recepción quedan sólo los sueltos.
  board.lobby(false);
  run(4);
  assert.deepEqual(ashes(), []);
  assert.ok(board.bodies.every((b) => b.mode === "rest" && b.pos[1] < 1));
});

test("deshacer un cambio de lado lo cruza la mesa, sin pasar por el cenicero", () => {
  const { board, run, mine, ashes } = table(15, "lados", [5, 4]);
  const moved = mine().find((b) => b.index === 4)!;
  board.sync([4, 5], 30, { toss: true });
  run(2.5);
  assert.equal(moved.side, 1);
  assert.equal(moved.mode, "rest");
  assert.deepEqual(ashes(), []);
  assert.equal(board.bodies.length, 9);
});

test("deshacer el 15 con las malas ya quemadas: vuelven, y el último cae entero", () => {
  const { board, log, run, mine, ashes } = table(15, "lados", [14, 2]);
  board.sync([15, 2], 30);
  run(12);
  assert.equal(mine().length, 0);
  board.sync([14, 2], 30, { toss: true });
  run(4);
  assert.equal(mine().length, 14);
  assert.ok(mine().every((b) => b.mode === "rest" && b.burn < 0.01 && b.ash < 0.01));
  assert.equal(ashes().length, 1);
  assert.ok(ashes()[0].ash < 0.01);
  assert.equal(log.filter((l) => l === "vidrio").length > 0, true);
  // Rehacerlo cierra las malas otra vez.
  board.sync([15, 2], 30, { recover: true });
  run(14);
  assert.equal(mine().length, 0);
  assert.equal(ashes().length, 0);
});

test("deshacer y rehacer rápido no pierde ni repite fósforos", () => {
  const { board, run, mine, ashes } = table(15, "lados", [9, 9]);
  const all = new Set(board.bodies);
  for (let i = 0; i < 12; i++) {
    board.sync([8, 9], 30, { toss: true });
    run(0.05 + (i % 4) * 0.13);
    board.sync([9, 9], 30, { recover: true });
    run(0.05 + (i % 3) * 0.17);
  }
  run(3);
  assert.equal(mine().length, 9);
  assert.equal(ashes().length, 0);
  assert.ok(board.bodies.every((b) => all.has(b) && b.mode === "rest"));
});

for (const narrow of [false, true])
  for (const view of [15, 30] as const)
    for (const mode of ["lados", "centro"] as const)
      test(`el cenicero no pisa nada (${narrow ? "teléfono" : "mesa"}, ${view}, ${mode})`, () => {
        for (const props of narrow ? [false] : [false, true]) {
          const layout = createLayout(view, mode, narrow, undefined, props);
          const { x, z } = layout.ashtray;
          const r = ASHTRAY.radius;
          const clear = ({ x0, x1, z0, z1 }: { x0: number; x1: number; z0: number; z1: number }) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)) > r;
          for (const rect of busy(layout)) assert.ok(clear(rect), JSON.stringify(rect));
          for (const s of layout.slots.flat()) assert.ok(Math.hypot(s.x - x, s.z - z) > r + 1.2);
          assert.ok(z + r <= layout.area.z1 + 0.01 && x + r <= layout.area.x1 + 0.01);
        }
      });

test("deshacer el punto que ganó: vuelve todo entero y el último fósforo cae en el cenicero", () => {
  const { board, run, mine, ashes } = table(30, "lados", [29, 4]);
  for (const wait of [0.2, 1.4, 3, 10]) {
    board.sync([30, 4], 30, { recover: true });
    run(wait);
    board.sync([29, 4], 30, { toss: true });
    run(5);
    assert.equal(mine().length, 29);
    assert.equal(ashes().length, 1);
    assert.ok([...mine(), ...ashes()].every((b) => b.burn < 0.01 && b.ash < 0.01), `a los ${wait} s`);
  }
});
