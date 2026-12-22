import { HALF, type Side, type Target } from "./rules.ts";

export interface Team {
  name: string;
}

export interface GameSetup {
  target: Target;
  teams: [Team, Team];
}

/** Un movimiento es lo que se deshace de una vez. Pasar un fósforo de lado suma y resta juntos. */
export type Move = readonly [number, number];

export interface GameData extends GameSetup {
  id: string;
  startedAt: string;
  /** Une las revanchas de una misma sentada. */
  seriesId: string;
  moves: Move[];
  undone: Move[];
}

export interface GameEvent {
  kind: "add" | "remove" | "transfer" | "undo" | "redo";
  before: [number, number];
  after: [number, number];
  /** Equipo que acaba de llegar a 15 en una partida a 30. */
  enteredBuenas?: Side;
  winner?: Side;
}

export class Game {
  readonly data: GameData;
  #listeners = new Set<(event: GameEvent) => void>();

  constructor(data: GameData) {
    this.data = data;
  }

  static create(setup: GameSetup, seriesId: string = crypto.randomUUID()): Game {
    return new Game({
      ...structuredClone(setup),
      id: crypto.randomUUID(),
      startedAt: new Date().toISOString(),
      seriesId,
      moves: [],
      undone: [],
    });
  }

  get target(): Target {
    return this.data.target;
  }

  get scores(): [number, number] {
    const total: [number, number] = [0, 0];
    for (const [a, b] of this.data.moves) {
      total[0] += a;
      total[1] += b;
    }
    return total;
  }

  get winner(): Side | undefined {
    const [a, b] = this.scores;
    return a >= this.target ? 0 : b >= this.target ? 1 : undefined;
  }

  get canUndo(): boolean {
    return this.data.moves.length > 0;
  }

  get canRedo(): boolean {
    return this.data.undone.length > 0;
  }

  onChange(listener: (event: GameEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  add(side: Side): boolean {
    return this.#play("add", side === 0 ? [1, 0] : [0, 1]);
  }

  remove(side: Side): boolean {
    return this.#play("remove", side === 0 ? [-1, 0] : [0, -1]);
  }

  /** El punto se anotó del lado equivocado: pasa al otro. */
  transfer(from: Side): boolean {
    return this.#play("transfer", from === 0 ? [-1, 1] : [1, -1]);
  }

  undo(): boolean {
    const before = this.scores;
    const move = this.data.moves.pop();
    if (!move) return false;
    this.data.undone.push(move);
    this.#emit("undo", before);
    return true;
  }

  redo(): boolean {
    const before = this.scores;
    const move = this.data.undone.pop();
    if (!move) return false;
    this.data.moves.push(move);
    this.#emit("redo", before);
    return true;
  }

  #play(kind: GameEvent["kind"], move: Move): boolean {
    if (this.winner !== undefined) return false;
    const before = this.scores;
    if (before[0] + move[0] < 0 || before[1] + move[1] < 0) return false;
    this.data.moves.push(move);
    this.data.undone.length = 0;
    this.#emit(kind, before);
    return true;
  }

  #emit(kind: GameEvent["kind"], before: [number, number]): void {
    const after = this.scores;
    const entered = ([0, 1] as const).find((s) => this.target === 30 && before[s] < HALF && after[s] >= HALF);
    const event: GameEvent = { kind, before, after, enteredBuenas: entered, winner: this.winner };
    for (const listener of this.#listeners) listener(event);
  }
}
