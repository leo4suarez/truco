import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { AT_HOME, DEFAULTS, PHONE_DEFAULTS, SettingsStore } from "../src/app/settings.ts";

const saved = new Map<string, string>();
Object.assign(globalThis, { localStorage: { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v) } });
beforeEach(() => saved.clear());

test("sin nada guardado arranca con los valores de fábrica", () => {
  const { value } = new SettingsStore();
  assert.deepEqual(value, DEFAULTS);
  assert.equal(value.zoom, 0.8);
  assert.equal(value.grain, 0.2);
});

test("en el teléfono cambian de fábrica sólo el tablero, el zoom y el grano, y lo elegido manda", () => {
  const { value } = new SettingsStore(PHONE_DEFAULTS);
  assert.deepEqual(value, { ...DEFAULTS, view: 30, zoom: 1.15, grain: 0.1 });
  saved.set("truco:estetica:v2", JSON.stringify({ zoom: 0.92, view: 15 }));
  const { zoom, grain, view } = new SettingsStore(PHONE_DEFAULTS).value;
  assert.deepEqual([zoom, grain, view], [0.92, 0.1, 15]);
});

test("la caja y los fósforos de antes pasan a los dos equipos", () => {
  saved.set("truco:estetica:v1", JSON.stringify({ table: "rustica", box: "patitos", match: "carbon", zoom: 1.2, grain: 0.4 }));
  const { value } = new SettingsStore();
  const kit = { box: "patitos", match: "carbon", head: "original" };
  assert.deepEqual(value.kits, [kit, kit]);
  assert.equal(value.table, "rustica");
  assert.equal(value.zoom, 0.8);
});

test("lo elegido en la segunda versión se respeta, zoom incluido", () => {
  saved.set("truco:estetica:v2", JSON.stringify({ box: "felice", zoom: 0.92 }));
  const { value } = new SettingsStore();
  assert.deepEqual(value.kits.map((k) => [k.box, k.match]), [["felice", "clasico"], ["felice", "clasico"]]);
  assert.equal(value.zoom, 0.92);
});

test("cada equipo se viste por separado y queda guardado", () => {
  const store = new SettingsStore();
  store.dress(1, { head: "verde", box: "parana" });
  assert.deepEqual(store.value.kits[0], DEFAULTS.kits[0]);
  assert.deepEqual(new SettingsStore().value.kits[1], { box: "parana", match: "clasico", head: "verde" });
});

test("una caja o un color que ya no existe vuelve al de fábrica", () => {
  saved.set("truco:estetica:v2", JSON.stringify({ kits: [{ box: "vieja", match: "cera", head: "negro" }, {}] }));
  assert.deepEqual(new SettingsStore().value.kits, [{ box: "fragata", match: "cera", head: "original" }, DEFAULTS.kits[1]]);
});

test("los manteles guardados antes de poder girarlos siguen en su lugar", () => {
  saved.set("truco:estetica:v2", JSON.stringify({ cloth: { partida: [[3, -2], [1, 2, 0.5], ["x", 0]] } }));
  const { partida, menu } = new SettingsStore().value.cloth;
  assert.deepEqual(partida, [[3, -2, 0], [1, 2, 0.5], [0, 0, 0]]);
  assert.deepEqual(menu, AT_HOME);
});

test("un mantel sacado no vuelve solo: hay que elegir la mesa de nuevo o acomodar todo", () => {
  saved.set("truco:estetica:v2", JSON.stringify({ table: "nogal-mantel", cloth: { partida: [[3, -2, 1]] }, bare: { partida: [2, 7, "x"] } }));
  const store = new SettingsStore();
  assert.deepEqual(store.value.bare, { partida: [2], menu: [] });
  store.stripCloth("partida", 0);
  assert.deepEqual(new SettingsStore().value.bare.partida, [0, 2]);
  assert.deepEqual(store.value.cloth.partida, AT_HOME);
  store.lay("nogal-mantel");
  assert.deepEqual(store.value.bare.partida, []);
  store.stripCloth("menu", 1);
  assert.ok(store.untidy);
  store.tidy();
  assert.ok(!store.untidy);
});

test("lo movido y girado en la partida se recuerda; la del menú se mueve en la escena", () => {
  saved.set("truco:estetica:v2", JSON.stringify({ moved: { menu: [[9, 9]], "lados-15": [[4, 1], [null, 2], [0, 0], [3, 0, 1.5]] } }));
  const store = new SettingsStore();
  const none = [0, 0, 0];
  assert.deepEqual(store.value.moved, { "lados-15": [[4, 1, 0], none, none, [3, 0, 1.5]] });
  store.move("lados-15", 4, [-2, 5, 0.3]);
  assert.deepEqual(new SettingsStore().value.moved["lados-15"], [[4, 1, 0], none, none, [3, 0, 1.5], [-2, 5, 0.3], none]);
  assert.ok(store.untidy);
  store.tidy();
  assert.ok(!store.untidy);
});
