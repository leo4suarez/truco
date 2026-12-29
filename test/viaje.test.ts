import assert from "node:assert/strict";
import { test } from "node:test";
import { Box } from "../src/scene/boxes.ts";
import { Camera, boardShot, menuShot, type Shot } from "../src/scene/camera.ts";
import { BACKSTAGE, LOBBY, createLayout, wing } from "../src/scene/layout.ts";
import { Prop } from "../src/scene/prop.ts";

const table = (aspect: number): Shot =>
  boardShot(createLayout(aspect < 0.8 ? 30 : 15, "lados", aspect < 0.8, undefined, true).area, 900 * aspect, 900, { top: 40, right: 20, bottom: 22, left: 20 });

/** Lo que hace la cámara, con cuadros parejos y con otros que se demoran. */
function travel(from: Shot, to: Shot, trip: 1 | -1): { eye: Camera["eye"]; elevation: number }[] {
  const camera = new Camera();
  camera.to(from, 0);
  camera.update();
  camera.to(to, 0.9, trip);
  return Array.from({ length: 150 }, (_, i) => {
    camera.step(i % 7 === 0 ? 1 / 20 : 1 / 60);
    return { eye: camera.eye, elevation: camera.elevation.value };
  });
}

test("de la recepción a la mesa la cámara va siempre para arriba, y de vuelta siempre para abajo", () => {
  for (const room of ["bar", "saladillo"] as const)
    for (const aspect of [0.46, 1.45, 2.2]) {
      const [menu, board] = [menuShot(room, aspect, 0), table(aspect)];
      for (const trip of [1, -1] as const) {
        const path = trip > 0 ? travel(menu, board, 1) : travel(board, menu, -1);
        path.slice(1).forEach(({ eye }, i) => assert.ok((eye[1] - path[i].eye[1]) * trip > -0.05, `${room} ${aspect} ${trip}: cuadro ${i}`));
        const low = menu.target[1] + menu.distance * Math.sin(menu.elevation);
        assert.ok(path.every(({ eye }) => eye[1] > low - 0.3), "nunca más abajo que la recepción");
      }
    }
});

test("de vuelta se acerca desde arriba antes de bajar", () => {
  const [menu, board] = [menuShot("saladillo", 1.45, 0), table(1.45)];
  const at = travel(board, menu, -1)[14];
  const lowered = (board.elevation - at.elevation) / (board.elevation - menu.elevation);
  assert.ok(lowered < 0.7, `${lowered}`);
});

test("lo que está en una sola escena entra y sale por su costado o por adelante, nunca por el fondo", () => {
  for (const aspect of [0.46, 1.45, 2.2]) {
    const { boxes, radio, deck, ashtray } = createLayout(30, "lados", aspect < 0.8, undefined, true);
    for (const at of [boxes[1], radio!, deck!, ashtray]) {
      const out = wing(at, aspect);
      assert.ok(out.z >= at.z);
      assert.ok(out.x === at.x ? out.z > at.z + 10 : Math.abs(out.x) > Math.abs(at.x) + 5 && out.z === at.z);
    }
    // El mazo y la radio, cada uno por el suyo: no se cruzan.
    assert.ok((wing(deck!, aspect).x - wing(radio!, aspect).x) * (deck!.x - radio!.x) > 0);
  }
  assert.ok(Math.abs(wing({ x: 20, z: 0 }, 1.45, 0.8).x) > Math.abs(wing({ x: 20, z: 0 }, 1.45, 1).x), "con la cámara más lejos, más afuera");
});

test("la caja que se va se guarda recién cuando ya no se la ve, y vuelve a entrar por el costado", () => {
  const box = new Box(false, LOBBY.box);
  box.leave({ x: 48, z: 5 }, false);
  for (let i = 0; i < 60; i++) box.step(1 / 60);
  assert.ok(!box.parked && box.x.value > 40, "todavía puede estar recibiendo fósforos");
  for (let i = 0; i < 60; i++) box.step(1 / 60);
  assert.ok(box.parked && box.z.value === BACKSTAGE);
  box.place(LOBBY.box, false, { x: -48, z: 12 });
  assert.deepEqual([box.parked, box.x.value, box.z.value], [false, -48, 12]);
});

test("si se cambia de idea a mitad de camino, la libreta sigue desde donde está", () => {
  const pad = new Prop({ x: 0, y: 0, z: 3, yaw: 0 }, 3);
  pad.leave({ x: 48, z: 3 }, 0.55);
  for (let i = 0; i < 10; i++) pad.step(1 / 60);
  const before = pad.pos;
  assert.ok(before[0] > 5 && before[1] > 2.9, "ya va levantada");
  pad.place({ x: 0, y: 0, z: 3, yaw: 0 }, 0.68, { x: 48, z: 3 });
  assert.deepEqual(pad.pos, before);
  for (let i = 0; i < 150; i++) pad.step(1 / 60);
  assert.ok(Math.hypot(...pad.pos.map((v, i) => v - [0, 0, 3][i])) < 0.05);
  assert.ok(!pad.parked);
});
