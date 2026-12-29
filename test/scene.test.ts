import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { SceneStore, arrangement, pageRange, parseEdits, rearranged, restored, untouched, type Note } from "../src/app/scene-edits.ts";
import { BAR_NAIL, TROPHY_HALF, Trophy } from "../src/scene/trophy.ts";
import { FRAMES, FRAME_WALL, PENNANTS, WAINSCOT, hang, landmarks, lowest, unhang } from "../src/scene/wall.ts";

const note = (id: string, text: string): Note => ({ id, text, screen: "recepcion", room: "bar", near: "la puerta", point: [-30, 2, -56], at: [0.2, 0.3], window: [1440, 900], created: "2026-12-20T00:00:00.000Z" });

test("un banderín soltado en un lugar se ve justo ahí, en cualquier ancho de pantalla", () => {
  for (const shift of [-9, -4.25, 0, 3, 9])
    for (let seen = -20; seen <= 45; seen += 0.5) assert.ok(Math.abs(hang(unhang(seen, shift), shift) - seen) < 1e-6);
});

test("de fábrica los cuatro grandes acompañan a la placa como siempre", () => {
  for (const { x } of PENNANTS.slice(0, 4)) assert.ok(Math.abs(hang(x, -6) - (x + Math.sign(x) * 0.42 * -6)) < 1e-9);
});

test("lo que hay en la escena se nombra donde está ahora", () => {
  const moved = landmarks(0, { boca: [3, 10] }).find((l) => l.label === "el banderín de Boca")!;
  assert.equal(moved.at[0], hang(3, 0));
  assert.ok(moved.at[1] < 10);
});

test("lo guardado se lee aunque venga roto o fuera de rango", () => {
  assert.deepEqual(parseEdits(null), untouched());
  assert.deepEqual(parseEdits({ light: "x", pennants: [], ribbons: 3, notes: {} }), untouched());
  const read = parseEdits({ light: { ambient: 9, lamps: -1 }, pennants: { boca: [999, 5], otro: [1, 1], river: ["a"] }, notes: [{ text: "  " }, { text: " más luz " }, 4] });
  assert.deepEqual(read.light, { ambient: 2, lamps: 0 });
  assert.deepEqual(read.pennants, { boca: [50, 5] });
  assert.deepEqual(read.notes.map((n) => n.text), ["más luz"]);
});

test("leer lo que se escribió da lo mismo", () => {
  const edits = { ...untouched(), light: { ambient: 0.35, lamps: 1.6 }, pennants: { racing: [-10.25, 8.5] as [number, number] }, notes: [note("a", "Sumar un reloj")] };
  assert.deepEqual(parseEdits(JSON.parse(JSON.stringify(edits))), edits);
});

const original = globalThis.fetch;
afterEach(() => void (globalThis.fetch = original));
const reply = (status: number, value: unknown) => ({ ok: status < 400, status, json: async () => value }) as Response;

test("los cambios van al archivo del proyecto, y al reabrir gana lo que diga el archivo", async () => {
  let file: unknown = {};
  let writes = 0;
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      file = JSON.parse(String(init.body));
      writes++;
    }
    return reply(200, file);
  }) as typeof fetch;
  const store = new SceneStore(true);
  await store.load();
  store.set({ notes: [note("a", "Uno")] });
  store.set({ notes: [note("a", "Uno"), note("b", "Dos")] });
  assert.equal(store.state, "saving");
  await store.flush();
  assert.equal(store.state, "saved");
  assert.equal(writes, 1);
  // Alguien resolvió el primero por afuera.
  file = { ...(file as object), notes: [note("b", "Dos")] };
  await store.load();
  assert.deepEqual(store.value.notes.map((n) => n.id), ["b"]);
});

test("si el archivo no se puede leer, no se lo pisa", async () => {
  let writes = 0;
  globalThis.fetch = (async (_url: string, init?: RequestInit) => (init?.method === "PUT" ? (writes++, reply(200, {})) : reply(500, {}))) as typeof fetch;
  const store = new SceneStore(true);
  await store.load();
  store.set({ light: { ambient: 0.5, lamps: 1 } });
  await store.flush();
  assert.equal(store.state, "failed");
  assert.equal(writes, 0);
});

test("la mesa del menú se lee sin confiar en lo guardado", () => {
  assert.deepEqual(parseEdits({}).desk, { radio: [0, 0], box: [0, 0], pad: [0, 0], page: 1 });
  assert.deepEqual(parseEdits({ desk: { radio: [-2.8, -10.52], box: [1.24, -6.69], pad: [0.5, -4], page: 0.82 } }).desk, { radio: [-2.8, -10.52], box: [1.24, -6.69], pad: [0.5, -4], page: 0.82 });
  assert.deepEqual(parseEdits({ desk: { radio: ["x", null], box: [900, -900], page: 7 } }).desk, { radio: [0, 0], box: [80, -80], pad: [0, 0], page: 1.2 });
  assert.equal(parseEdits({ desk: { page: 0.1 } }).desk.page, 0.7);
});

test("los cuadros movidos quedan dentro de la pared y los que no existen se ignoran", () => {
  const { frames } = parseEdits({ frames: { diego: [2.39, 8.63], camiseta: [500, -500], otro: [1, 1], pepsi: [1] } });
  assert.deepEqual(frames, { diego: [2.39, 8.63], camiseta: [FRAME_WALL.x1, 4.5] });
  assert.deepEqual(parseEdits({ frames: { milonga: [23, 6] } }).frames, { camiseta: [23, 6] });
  for (const frame of FRAMES) {
    assert.ok(lowest(frame) - frame.height / 2 - frame.rail > WAINSCOT, `${frame.label} no se mete atrás del zócalo`);
    assert.ok(frame.y >= lowest(frame), `${frame.label} de fábrica entra en la pared`);
  }
});

test("la recepción del teléfono sale de la de la computadora hasta que se la toca, y después va por su cuenta", () => {
  const desktop = parseEdits({ light: { ambient: 0.31, lamps: 1.66 }, pennants: { boca: [3, 10] }, desk: { pad: [0.13, -5.9], page: 0.78 } });
  const before = arrangement(desktop, true);
  assert.deepEqual([before.light, before.pennants], [desktop.light, desktop.pennants]);
  assert.deepEqual(before.desk, untouched().desk);
  const edited = parseEdits({ ...desktop, ...rearranged(desktop, true, { desk: { ...before.desk, pad: [2, 1] } }) });
  assert.deepEqual(arrangement(edited, true).desk.pad, [2, 1]);
  assert.deepEqual(arrangement(edited, false), arrangement(desktop, false));
  // Cambiar después la de la computadora no toca la del teléfono.
  const later = parseEdits({ ...edited, ...rearranged(edited, false, { light: { ambient: 1, lamps: 1 } }) });
  assert.deepEqual(arrangement(later, true), arrangement(edited, true));
  assert.equal(later.light.ambient, 1);
});

test("cada ambiente se acomoda por su cuenta", () => {
  const bar = parseEdits({ light: { ambient: 0.31, lamps: 1.66 }, desk: { pad: [0.13, -5.9], page: 0.78 }, phone: { desk: { page: 0.89 } } });
  // Lo guardado antes de que existiera Saladillo: de día y con la casa apagada.
  assert.deepEqual(bar.saladillo, untouched().saladillo);
  assert.deepEqual(bar.saladillo.light, { ambient: 1, lamps: 0 });
  const desk = { ...bar.saladillo.desk, box: [4, -2] as [number, number] };
  const moved = parseEdits({ ...bar, ...rearranged(bar, false, { desk }, "saladillo") });
  assert.deepEqual(arrangement(moved, false, "saladillo").desk.box, [4, -2]);
  assert.deepEqual([arrangement(moved, false), arrangement(moved, true)], [arrangement(bar, false), arrangement(bar, true)]);
  // En el teléfono, la luz sale de la de la computadora y los lugares arrancan de fábrica.
  assert.deepEqual(arrangement(moved, true, "saladillo").desk, untouched().saladillo.desk);
  const large = pageRange("saladillo", true)[1];
  const both = parseEdits({ ...moved, ...rearranged(moved, true, { desk: { ...desk, page: large } }, "saladillo") });
  assert.equal(arrangement(both, true, "saladillo").desk.page, large);
  assert.deepEqual(arrangement(both, false, "saladillo"), arrangement(moved, false, "saladillo"));
  // Restablecer uno no toca nada de lo demás.
  assert.deepEqual({ ...both, ...restored(both, untouched(), true, "saladillo") }, moved);
  assert.deepEqual({ ...moved, ...restored(moved, untouched(), false, "saladillo") }, bar);
  assert.deepEqual(({ ...moved, ...restored(moved, untouched(), false, "bar") }).saladillo, moved.saladillo);
});

test("el cuadro de la partida ganada cuelga arriba de todo lo que se puede colgar", () => {
  const [, half] = TROPHY_HALF;
  for (const { y, width } of PENNANTS) assert.ok(y + 1.5 < BAR_NAIL[1] - half, `banderín de ${width}`);
  for (const frame of FRAMES) assert.ok(frame.y + frame.height / 2 + frame.rail < BAR_NAIL[1] - half, frame.label);
});

test("al colgarlo se endereza, se prende la lámpara y recién ahí se escribe", () => {
  const trophy = new Trophy();
  assert.equal(trophy.shown, false);
  trophy.hang(false);
  const tilted = trophy.tilt.value;
  trophy.step(0.3);
  assert.ok(trophy.shown && trophy.tilt.value === tilted && trophy.written === 0);
  let last = 0;
  for (let i = 0; i < 60 * 6; i++) {
    trophy.step(1 / 60);
    assert.ok(trophy.written >= last);
    last = trophy.written;
  }
  assert.equal(last, 1);
  assert.ok(Math.abs(trophy.tilt.value) < 2e-3 && trophy.lamp.value > 0.99);
  assert.equal(trophy.step(1 / 60), false, "se queda quieto");
  trophy.down();
  for (let i = 0; i < 60 * 4; i++) trophy.step(1 / 60);
  assert.equal(trophy.shown, false);
});

test("con menos movimiento, el cuadro aparece derecho y escrito", () => {
  const trophy = new Trophy();
  trophy.hang(true);
  trophy.step(1 / 60);
  assert.deepEqual([trophy.tilt.value, trophy.written], [0, 1]);
});
