import assert from "node:assert/strict";
import { test } from "node:test";
import type { GameRecord } from "../src/app/storage.ts";
import { byUser, userKey } from "../src/app/versus.ts";

let n = 0;
/** Cada partida es más vieja que la anterior, como las devuelve el historial. */
const game = (a: string, b: string, scores: [number, number], winner: 0 | 1 | null): GameRecord => {
  const at = new Date(Date.UTC(2026, 0, 1) - n++ * 6e4).toISOString();
  return { id: String(n), seriesId: "s", startedAt: at, endedAt: at, target: 30, teams: [{ name: a }, { name: b }], scores, winner };
};

test("el mismo usuario escrito distinto es uno solo", () => {
  assert.equal(userKey("  José  Luis "), userKey("jose luis"));
  assert.equal(userKey("Emi/castel"), userKey("Castel y Emi"));
  assert.notEqual(userKey("Peña"), userKey("Pena"));
  assert.notEqual(userKey("Emi"), userKey("Emi/castel"));
});

test("el versus se cuenta desde los dos lados, sin importar de qué lado se sentaron", () => {
  const users = byUser([game("Ana", "Beto", [30, 20], 0), game("beto", "ana", [30, 12], 0), game("Ana", "Beto", [30, 29], 0)]);
  const [ana, beto] = users;
  assert.deepEqual([ana.name, ana.won, ana.lost], ["Ana", 2, 1]);
  assert.deepEqual([beto.name, beto.won, beto.lost], ["Beto", 1, 2]);
  assert.deepEqual(ana.rivals.map((r) => [r.name, r.won, r.lost]), [["Beto", 2, 1]]);
  assert.deepEqual(ana.rivals[0].games.map((g) => [g.result, g.mine, g.theirs]), [["won", 30, 20], ["lost", 12, 30], ["won", 30, 29]]);
});

test("cada rival va aparte y el más jugado primero", () => {
  const ana = byUser([game("Ana", "Caro", [30, 3], 0), game("Ana", "Beto", [3, 30], 1), game("Beto", "Ana", [4, 30], 1)]).find((u) => u.name === "Ana")!;
  assert.deepEqual(ana.rivals.map((r) => [r.name, r.won, r.lost]), [["Beto", 1, 1], ["Caro", 1, 0]]);
});

test("una partida sin terminar aparece pero no suma", () => {
  const [ana] = byUser([game("Ana", "Beto", [12, 9], null)]);
  assert.deepEqual([ana.won, ana.lost, ana.open, ana.rivals[0].games.length], [0, 0, 1, 1]);
});

test("con el mismo nombre de los dos lados no se cuenta doble", () => {
  const users = byUser([game("Ana", "ana", [30, 9], 0)]);
  assert.equal(users.length, 1);
  assert.equal(users[0].rivals[0].games.length, 1);
});

test("sin partidas no hay usuarios", () => assert.deepEqual(byUser([]), []));
