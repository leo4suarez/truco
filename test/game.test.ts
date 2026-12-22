import assert from "node:assert/strict";
import { test } from "node:test";
import { Game, type GameSetup } from "../src/app/game.ts";
import { matchStatus, slotOf, standing } from "../src/app/rules.ts";

const setup = (target: 15 | 30): GameSetup => ({
  target,
  teams: [
    { name: "Nosotros" },
    { name: "Ellos" },
  ],
});
const play = (game: Game, side: 0 | 1, points: number) => {
  for (let i = 0; i < points; i++) game.add(side);
};

test("el tanto se canta dentro de cada mitad", () => {
  assert.equal(standing(0, 30), "en malas");
  assert.equal(standing(1, 30), "1 mala");
  assert.equal(standing(14, 30), "14 malas");
  assert.equal(standing(15, 30), "en buenas");
  assert.equal(standing(16, 30), "1 buena");
  assert.equal(standing(29, 30), "14 buenas");
  assert.equal(standing(7, 15), "7 de 15");
});

test("avisa una sola vez cuando un equipo entra en buenas", () => {
  const game = Game.create(setup(30));
  const entered: unknown[] = [];
  game.onChange((e) => e.enteredBuenas !== undefined && entered.push(e.enteredBuenas));
  play(game, 0, 14);
  assert.deepEqual(entered, []);
  play(game, 0, 1);
  play(game, 1, 3);
  play(game, 0, 1);
  assert.deepEqual(entered, [0]);
});

test("a 30 gana el primero que llega y no se puede seguir sumando", () => {
  const game = Game.create(setup(30));
  play(game, 1, 30);
  assert.equal(game.winner, 1);
  assert.equal(game.add(0), false);
  assert.deepEqual(game.scores, [0, 30]);
});

test("a 15 se gana en 15 y nunca se entra en buenas", () => {
  const game = Game.create(setup(15));
  let entered = false;
  game.onChange((e) => (entered ||= e.enteredBuenas !== undefined));
  play(game, 0, 15);
  assert.equal(game.winner, 0);
  assert.equal(entered, false);
});

test("deshacer vuelve atrás de a un movimiento, incluso el punto que cerró la partida", () => {
  const game = Game.create(setup(15));
  play(game, 1, 4);
  play(game, 0, 15);
  assert.equal(game.winner, 0);
  assert.equal(game.undo(), true);
  assert.equal(game.winner, undefined);
  assert.deepEqual(game.scores, [14, 4]);
  game.redo();
  assert.deepEqual(game.scores, [15, 4]);
});

test("un punto nuevo descarta lo que se podía rehacer", () => {
  const game = Game.create(setup(30));
  play(game, 0, 2);
  game.undo();
  play(game, 1, 1);
  assert.equal(game.canRedo, false);
  assert.deepEqual(game.scores, [1, 1]);
});

test("pasar un fósforo de lado se deshace de una sola vez", () => {
  const game = Game.create(setup(30));
  play(game, 0, 3);
  assert.equal(game.transfer(0), true);
  assert.deepEqual(game.scores, [2, 1]);
  game.undo();
  assert.deepEqual(game.scores, [3, 0]);
});

test("no hay puntaje negativo", () => {
  const game = Game.create(setup(30));
  assert.equal(game.remove(0), false);
  assert.equal(game.transfer(1), false);
  assert.equal(game.undo(), false);
  assert.deepEqual(game.scores, [0, 0]);
});

test("de a 15, las malas se van al quemarse y las buenas arrancan del primer lugar", () => {
  assert.equal(matchStatus(3, 14, 30, 15), "live");
  assert.equal(matchStatus(3, 15, 30, 15), "gone");
  assert.equal(matchStatus(15, 16, 30, 15), "live");
  assert.equal(slotOf(15, 30, 15), 0);
  assert.equal(matchStatus(20, 30, 30, 15), "fire");
});

test("de a 30, las malas no se queman al llegar a 15: sólo arde el que gana", () => {
  assert.equal(matchStatus(3, 15, 30, 30), "live");
  assert.equal(matchStatus(3, 29, 30, 30), "live");
  assert.equal(slotOf(15, 30, 30), 15);
  assert.equal(matchStatus(3, 30, 30, 30), "fire");
  assert.equal(matchStatus(16, 30, 30, 30), "fire");
});
