import type { GameRecord } from "./storage.ts";
import type { Side } from "./rules.ts";

export interface Tally {
  won: number;
  lost: number;
  /** Partidas que se dejaron sin terminar: se muestran, pero no suman para nadie. */
  open: number;
}

/** Una partida contada desde un lado. */
export interface Played {
  record: GameRecord;
  result: keyof Tally;
  mine: number;
  theirs: number;
}

export interface Rivalry extends Tally {
  key: string;
  name: string;
  games: Played[];
}

export interface User extends Tally {
  key: string;
  name: string;
  rivals: Rivalry[];
}

/**
 * Quién es quién: no importan mayúsculas, acentos ni espacios de más, y en las parejas
 * tampoco el orden ("Emi/Castel" y "castel y emi" son los mismos). La ñ sí distingue.
 */
export function userKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[́̈]/g, "")
    .normalize("NFC")
    .toLowerCase()
    .split(/[/&+,]|\s[ye]\s/)
    .map((part) => part.trim().replace(/\s+/g, " "))
    .filter(Boolean)
    .sort()
    .join("/");
}

/** Agrupa las partidas por usuario, y las de cada uno por rival. Espera la más nueva primero. */
export function byUser(records: readonly GameRecord[]): User[] {
  const users = new Map<string, User>();
  const names = new Map<string, string>();
  // El nombre se muestra como se escribió la última vez.
  for (const { teams } of records) for (const { name } of teams) if (!names.has(userKey(name))) names.set(userKey(name), name);

  for (const record of records) {
    const keys = record.teams.map((team) => userKey(team.name));
    for (const side of [0, 1] as const) {
      const other: Side = side === 0 ? 1 : 0;
      // Con el mismo nombre de los dos lados es una sola partida, no dos.
      if (side === 1 && keys[0] === keys[1]) continue;
      const [key, rivalKey] = [keys[side], keys[other]];
      let user = users.get(key);
      if (!user) users.set(key, (user = { key, name: names.get(key)!, won: 0, lost: 0, open: 0, rivals: [] }));
      let rival = user.rivals.find((r) => r.key === rivalKey);
      if (!rival) user.rivals.push((rival = { key: rivalKey, name: names.get(rivalKey)!, won: 0, lost: 0, open: 0, games: [] }));
      const result = record.winner === null ? "open" : record.winner === side ? "won" : "lost";
      user[result]++;
      rival[result]++;
      rival.games.push({ record, result, mine: record.scores[side], theirs: record.scores[other] });
    }
  }

  for (const user of users.values()) user.rivals.sort((a, b) => b.games.length - a.games.length);
  return [...users.values()].sort((a, b) => b.won - a.won || a.lost - b.lost || a.name.localeCompare(b.name, "es"));
}
