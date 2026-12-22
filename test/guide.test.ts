import assert from "node:assert/strict";
import { test } from "node:test";
import { beside, type Frame } from "../src/ui/place.ts";

const apart = (a: Frame, b: Frame) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
const inside = (a: Frame, b: Frame) => a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height;

test("el cartel de la guía entra en la pantalla y no tapa lo que señala", () => {
  const cases: [string, Frame, [number, number][]][] = [
    ["celular", { x: 16, y: 63, width: 370, height: 733 }, [[80, 60], [200, 60], [340, 60], [80, 740], [200, 740], [200, 400]]],
    ["acostado", { x: 16, y: 16, width: 780, height: 343 }, [[45, 37], [750, 37], [406, 330], [220, 320]]],
    ["computadora", { x: 16, y: 16, width: 1478, height: 833 }, [[250, 310], [1200, 340], [755, 600], [280, 600]]],
  ];
  for (const [name, screen, spots] of cases)
    for (const [x, y] of spots)
      for (const [w, tall] of [[320, 170], [320, 192]] as const) {
        const hole = { x: x - 50, y: y - 40, width: 100, height: 80 };
        const [cx, cy] = beside(hole, [w, tall], screen);
        const card = { x: cx, y: cy, width: w, height: tall };
        assert.ok(inside(card, screen), `${name} ${x},${y}: se sale`);
        assert.ok(apart(card, hole), `${name} ${x},${y}: lo tapa`);
      }
});

test("si no entra en ningún lado, el cartel igual queda en la pantalla", () => {
  const screen = { x: 16, y: 16, width: 780, height: 343 };
  const [x, y] = beside({ x: 200, y: 20, width: 400, height: 300 }, [320, 170], screen);
  assert.ok(inside({ x, y, width: 320, height: 170 }, screen));
});
