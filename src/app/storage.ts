import type { GameData, Team } from "./game.ts";
import type { Side, Target } from "./rules.ts";

/** Una partida cerrada. Plana y con id propio para poder ser una fila de Supabase tal cual. */
export interface GameRecord {
  id: string;
  seriesId: string;
  startedAt: string;
  endedAt: string;
  target: Target;
  teams: [Team, Team];
  scores: [number, number];
  /** null: se dejó sin terminar. */
  winner: Side | null;
}

/** Asíncrono aunque hoy sea local: pasar a Supabase es escribir otra clase con esta forma. */
export interface HistoryStore {
  list(): Promise<GameRecord[]>;
  save(record: GameRecord): Promise<void>;
  remove(id: string): Promise<void>;
}

/** La v1 quedó con las partidas de prueba de antes del estreno: no se lee más. */
const HISTORY_KEY = "truco:historial:v2";
const CURRENT_KEY = "truco:partida:v1";

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.warn("No se pudo guardar en este navegador", error);
  }
}

export class LocalHistoryStore implements HistoryStore {
  async list(): Promise<GameRecord[]> {
    return read<GameRecord[]>(HISTORY_KEY, []).sort((a, b) => b.endedAt.localeCompare(a.endedAt));
  }

  async save(record: GameRecord): Promise<void> {
    const rest = read<GameRecord[]>(HISTORY_KEY, []).filter((r) => r.id !== record.id);
    write(HISTORY_KEY, [record, ...rest]);
  }

  async remove(id: string): Promise<void> {
    write(HISTORY_KEY, read<GameRecord[]>(HISTORY_KEY, []).filter((r) => r.id !== id));
  }
}

/** La partida en curso se guarda en cada punto: cerrar la pestaña no pierde el tanteo. */
export const currentGame = {
  load: () => read<GameData | null>(CURRENT_KEY, null),
  save: (data: GameData) => write(CURRENT_KEY, data),
  clear: () => localStorage.removeItem(CURRENT_KEY),
};
