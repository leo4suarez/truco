import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { livingShot } from "../src/scene/camera.ts";
import { FINE, decode, encode, fromLog, open, toLog, type Field } from "../src/scene/living-file.ts";
import { Orbit, livingReach, stretch } from "../src/scene/orbit.ts";
import { ROOM } from "../src/scene/saladillo-place.ts";

const LIVING_REACH = livingReach(1.75, livingShot(1.75, 0).fov);

const run = (orbit: Orbit, seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 60) orbit.step(1 / 60);
};

test("el living mide lo mismo en la escena y en la placa de video", () => {
  const shader = readFileSync(new URL("../src/scene/shaders/saladillo-room.wgsl", import.meta.url), "utf8");
  const found = /PLACE[^=]*=\s*vec4f\(([^)]*)\)/.exec(shader);
  assert.deepEqual(found![1].split(",").map(Number), [ROOM.scale, ROOM.top, ROOM.far, ROOM.edge]);
});

test("la escena va pegada a la mano y en el borde se estira cada vez menos", () => {
  assert.equal(stretch(0.4, -1, 1), 0.4);
  const [near, far, huge] = [stretch(1.1, -1, 1), stretch(1.6, -1, 1), stretch(80, -1, 1)];
  assert.ok(near > 1 && far > near && huge > far);
  assert.ok(huge < 1.21);
  assert.equal(stretch(-1.6, -1, 1), -far);
});

test("soltada en movimiento sigue de largo, pero nunca queda pasada del borde", () => {
  const orbit = new Orbit();
  orbit.grab();
  for (let i = 0; i < 8; i++) orbit.drag(-14, 0, 1 / 60, 0.1, 1200, LIVING_REACH);
  const let_go = orbit.x.value;
  orbit.release(0.1, LIVING_REACH, 0, false);
  assert.ok(orbit.x.target > let_go + 0.05);
  run(orbit, 3);
  assert.ok(Math.abs(orbit.x.value - orbit.x.target) < 1e-3);

  orbit.grab();
  for (let i = 0; i < 30; i++) orbit.drag(-90, 0, 1 / 60, 0.1, 1200, LIVING_REACH);
  assert.ok(orbit.x.value > LIVING_REACH.side);
  orbit.release(0.1, LIVING_REACH, 0, false);
  run(orbit, 3);
  assert.ok(Math.abs(orbit.x.value - LIVING_REACH.side) < 1e-3);
});

test("si la mano se quedó quieta antes de soltar, la escena se queda donde está", () => {
  const orbit = new Orbit();
  orbit.grab();
  for (let i = 0; i < 8; i++) orbit.drag(-14, 0, 1 / 60, 0.1, 1200, LIVING_REACH);
  const at = orbit.x.value;
  orbit.release(0.1, LIVING_REACH, 0.3, false);
  run(orbit, 2);
  assert.ok(Math.abs(orbit.x.value - at) < 1e-3);
});

test("el giro nunca deja ver lo que no está hecho: ni la puerta, ni el techo, ni el fondo del ropero", () => {
  const seen = (v: number, axis: "x" | "y" | "z") => (axis === "x" ? v / ROOM.scale : axis === "y" ? v / ROOM.scale + ROOM.top : (v - ROOM.edge) / ROOM.scale + ROOM.far);
  for (const aspect of [0.45, 0.6, 0.75, 1, 1.33, 1.6, 1.78, 2.2, 2.6]) {
    const shot = livingShot(aspect, 0);
    const reach = livingReach(aspect, shot.fov);
    const wide = Math.atan(Math.tan(shot.fov / 2) * aspect);
    // Girada del todo, el borde de la pantalla pega en la pared de costado antes de llegar a la puerta.
    const x = seen(Math.sin(reach.side) * shot.distance, "x");
    const z = seen(Math.cos(reach.side) * shot.distance, "z");
    const out = reach.side + wide;
    assert.ok(z - (339 + x) / Math.tan(out) < 214 || out < 0.2, `aspecto ${aspect}: se ve hasta z = ${(z - (339 + x) / Math.tan(out)).toFixed(0)}`);
    // Lo más bajo que baja la cámara, el borde de arriba no llega al techo.
    const low = Math.max(0.03, reach.low);
    const eye = seen(shot.target[1] + Math.sin(low) * shot.distance, "y");
    const top = eye + Math.tan(shot.fov / 2 - low) * z;
    assert.ok(top < 130, `aspecto ${aspect}: se ve hasta y = ${top.toFixed(0)}`);
  }
});

test("el living guardado vuelve igual, con saltos y números negativos", () => {
  const fields: Field[] = [
    { name: "lejos", count: 4, parts: 2, bytes: 2 },
    { name: "tono", count: 4, parts: 1, bytes: 1, signed: true },
    { name: "indice", count: 5, parts: 1, bytes: 3, signed: true },
  ];
  const data = { lejos: [0, 65535, 65535, 0, 12, 40000, 7, 7], tono: [-128, 127, 0, -3], indice: [0, 350000, -350000, 1, 2] };
  const back = decode(fields, encode(fields, data));
  for (const f of fields) assert.deepEqual([...back[f.name]], data[f.name as keyof typeof data], f.name);
  for (const v of [0.001, 0.02, 0.4, 3, 15]) assert.ok(Math.abs(fromLog(toLog(v, FINE), FINE) / v - 1) < 0.005);
  assert.equal(fromLog(toLog(0, FINE), FINE), 0);
});

test("la casa horneada está entera y sin huecos en la malla", async () => {
  const { contents, data } = await open(new Uint8Array(readFileSync(new URL("../src/assets/saladillo/living.bin", import.meta.url))));
  for (const f of contents.fields) assert.equal(data[f.name].length, f.count * f.parts, f.name);
  const size = (name: string) => contents.fields.find((f) => f.name === name)!.count;
  const count = size("place");
  assert.ok(count > 200_000);
  // Cada triángulo guarda su primera punta y a cuánto quedan las otras dos.
  data.corner.forEach((corner, i) => {
    for (const to of [corner, corner + data.others[i * 2], corner + data.others[i * 2 + 1]]) assert.ok(to >= 0 && to < count);
  });
  assert.equal(contents.low.length, 3);
  assert.ok(contents.mirror.length >= 4);
});
