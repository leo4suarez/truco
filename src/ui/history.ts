import type { GameRecord, HistoryStore } from "../app/storage.ts";
import { byUser, type Played, type Rivalry, type Tally, type User } from "../app/versus.ts";
import { h, icon } from "./dom.ts";

const day = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short" });
const dayWithYear = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short", year: "numeric" });
const time = new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false });

function dayLabel(date: Date): string {
  const today = new Date();
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const ago = Math.round((start(today) - start(date)) / 864e5);
  if (ago === 0) return "hoy";
  if (ago === 1) return "ayer";
  return (date.getFullYear() === today.getFullYear() ? day : dayWithYear).format(date);
}

function duration(record: GameRecord): string {
  const minutes = Math.round((Date.parse(record.endedAt) - Date.parse(record.startedAt)) / 6e4);
  if (minutes < 1) return "menos de un minuto";
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60 ? `${minutes % 60} min` : ""}`.trim();
}

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function summary({ won, lost, open }: Tally): string {
  const closed = won + lost > 0 && `${count(won, "ganada", "ganadas")}, ${count(lost, "perdida", "perdidas")}`;
  return [closed, open > 0 && `${open} sin terminar`].filter(Boolean).join(", ");
}

const RESULTS: Record<keyof Tally, string> = { won: "Ganada", lost: "Perdida", open: "Sin terminar" };

function gameRow({ record, result, mine, theirs }: Played, onRemove: () => void): HTMLElement {
  const actions = h("div", { class: "row-actions" });
  const idle = h("button", { type: "button", class: "quiet" }, "Borrar");
  const sure = h("button", { type: "button", class: "quiet danger" }, "Sí, borrar");
  const no = h("button", { type: "button", class: "quiet" }, "No");
  idle.addEventListener("click", () => {
    actions.replaceChildren(sure, no);
    no.focus();
  });
  no.addEventListener("click", () => {
    actions.replaceChildren(idle);
    idle.focus();
  });
  sure.addEventListener("click", onRemove);
  actions.append(idle);

  const ended = new Date(record.endedAt);
  const facts = [`${capital(dayLabel(ended))} ${time.format(ended)}`, `a ${record.target}`, result !== "open" && duration(record)].filter(Boolean);
  return h(
    "li",
    { class: `game ${result}` },
    h("div", { class: "result" }, h("span", {}, RESULTS[result]), h("span", { class: "points" }, `${mine} a ${theirs}`)),
    h("div", { class: "facts" }, h("span", {}, facts.join(", ")), actions),
  );
}

/** Desplegables: cada usuario trae sus versus, y cada versus sus partidas. */
export async function historyPanel(store: HistoryStore): Promise<HTMLElement> {
  const el = h("div", { class: "history" });
  /** Lo desplegado se mantiene al borrar una partida. */
  const unfolded = new Set<string>();
  const fold = (id: string, className: string, name: string | false, head: Node[], ...body: Node[]) => {
    const details = h("details", { class: `fold ${className}`, name, open: unfolded.has(id), "data-id": id }, h("summary", {}, ...head, icon("down")), h("div", { class: "fold-body" }, ...body));
    details.addEventListener("toggle", () => (details.open ? unfolded.add(id) : unfolded.delete(id)));
    return details;
  };

  const versus = (user: User, rival: Rivalry) => {
    const id = `${user.key}|${rival.key}`;
    const about = `${count(rival.games.length, "partida", "partidas")}, última ${dayLabel(new Date(rival.games[0].record.endedAt))}`;
    return fold(
      id,
      "versus",
      false,
      [
        h("span", {}, h("strong", {}, `Contra ${rival.name}`), h("small", {}, about)),
        h("span", { class: rival.won > rival.lost ? "tally ahead" : "tally" }, `${rival.won} a ${rival.lost}`),
      ],
      h("ol", {}, ...rival.games.map((game) => gameRow(game, () => void remove(game.record.id, [id, user.key])))),
    );
  };

  const remove = async (gameId: string, folds: string[]) => {
    await store.remove(gameId);
    await render();
    // El botón que tenía el foco ya no está: vuelve al desplegable que siga existiendo.
    const all = [...el.querySelectorAll<HTMLElement>("details")];
    const next = folds.map((id) => all.find((d) => d.dataset.id === id)).find(Boolean) ?? all[0];
    next?.querySelector("summary")?.focus({ preventScroll: true });
  };

  const render = async () => {
    const users = byUser(await store.list());
    if (!users.length) {
      el.replaceChildren(h("p", { class: "empty" }, "Todavía no hay partidas. Cuando termine la primera, queda anotada acá, en este navegador."));
      return;
    }
    el.replaceChildren(
      ...users.map((user) =>
        fold(user.key, "user", "usuarios", [h("span", {}, h("strong", {}, user.name), h("small", {}, summary(user)))], ...user.rivals.map((rival) => versus(user, rival))),
      ),
    );
  };

  const [first] = byUser(await store.list());
  if (first) unfolded.add(first.key);
  await render();
  return el;
}
