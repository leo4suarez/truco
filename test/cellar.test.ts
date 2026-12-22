import assert from "node:assert/strict";
import { test } from "node:test";
import { SHELVES, WINES } from "../src/scene/cellar.ts";

test("en la vinoteca están los vinos pedidos, y nada se encima", () => {
  const all = SHELVES.flatMap(({ items }) => items.map(([id]) => id));
  const count = (id: string) => all.filter((it) => it === id).length;
  const least = { primus: 5, enemigo: 3, dv: 3, catena: 2, argentino: 1 };
  for (const id of WINES) assert.ok(count(id) >= least[id], `${id}: ${count(id)}`);
  assert.ok(all.filter((id) => ["mundo", "orejona", "america", "barrio"].includes(id)).length >= 4);

  const half: Record<string, number> = { mundo: 0.88, orejona: 1.79, america: 1.4, barrio: 1.16, sifon: 0.66 };
  for (const { items } of SHELVES) {
    items.forEach(([id, x], i) => {
      const reach = half[id] ?? 0.54;
      assert.ok(Math.abs(x) + reach <= 12.6, `${id} en ${x} se sale del estante`);
      const [next, at] = items[i + 1] ?? [];
      if (next) assert.ok(at! - x > reach + (half[next] ?? 0.54), `${id} y ${next} se tocan`);
    });
  }
});
