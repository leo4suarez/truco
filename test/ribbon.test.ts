import assert from "node:assert/strict";
import { test } from "node:test";
import { BACK, HIGH, MARGIN, MAX_HALF, MIN_HALF, SECOND, UNDER, bandLift, halfFor } from "../src/scene/band.ts";

test("el doblez dorado queda siempre debajo de la cinta, sea corto o largo el nombre", () => {
  for (let half = MIN_HALF; half <= MAX_HALF; half += 0.05) {
    // Todo lo que tapa el doblez: desde donde termina de volver hasta la punta.
    for (let x = half - BACK - SECOND; x <= half; x += 0.02) assert.ok(bandLift(x / half, half) > UNDER + 0.04, `medio ${half.toFixed(2)}, a ${x.toFixed(2)}`);
  }
});

test("la cinta apoya en el centro, termina en la punta y nunca baja en el camino", () => {
  for (const half of [0.35, MIN_HALF, 4.5, MAX_HALF]) {
    assert.ok(bandLift(0, half) < UNDER);
    assert.equal(bandLift(1, half), HIGH);
    for (let t = 0.05; t <= 1; t += 0.05) assert.ok(bandLift(t, half) >= bandLift(t - 0.05, half));
  }
});

test("un nombre corto tiene aire a los costados y uno largo entra justo", () => {
  assert.equal(halfFor(0), MIN_HALF);
  assert.ok(halfFor(3) - 1.5 > 1.5);
  assert.equal(halfFor(8), 4 + MARGIN);
  assert.equal(halfFor(40), MAX_HALF);
});
