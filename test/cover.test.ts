import assert from "node:assert/strict";
import { test } from "node:test";
import { COVER, PAGE, coverPose, covered, onCover } from "../src/scene/cover.ts";
import type { V3 } from "../src/scene/math.ts";

const EYE: V3 = [0, 8, 40];
const LONG = COVER.height - COVER.hole;

test("la tapa cerrada cubre la hoja entera y abierta no tapa nada", () => {
  assert.ok(covered(coverPose(0, 0), EYE) < 0.01);
  assert.equal(covered(coverPose(1, 0), EYE), PAGE.height);
});

test("al girar destapa la hoja de abajo hacia arriba, sin volver atrás", () => {
  let before = 0;
  for (let turn = 0; turn <= 1; turn += 0.02) {
    const now = covered(coverPose(turn, 0), EYE);
    assert.ok(now >= before - 1e-6, `a ${turn.toFixed(2)} volvió a tapar`);
    before = now;
  }
});

test("la tapa no atraviesa la hoja, por más rápido que vaya", () => {
  for (const speed of [-3, -1, 0, 1, 3])
    for (let turn = 0; turn <= 1; turn += 0.02) {
      const pose = coverPose(turn, speed);
      for (let s = 0.5; s <= LONG; s += 0.5) {
        const [y, z] = onCover(pose, s, COVER.gap);
        // Antes de media vuelta va por delante; después, por atrás. Arriba de la hoja no hay con qué chocar.
        if (y < PAGE.height - 0.3) assert.ok(turn < 0.5 ? z > -0.01 : z < -0.3, `giro ${turn.toFixed(2)}, velocidad ${speed}: ${z.toFixed(2)}`);
      }
    }
});
