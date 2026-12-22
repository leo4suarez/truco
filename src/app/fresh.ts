import { h } from "../ui/dom.ts";

/**
 * Agregado a la pantalla de inicio no hay barra ni botón de recargar.
 * - La versión publicada abre sin conexión con `sw.js`, que arma `vite/offline.ts` al compilar.
 * - En `npm run celular` la página se entera de que cambió el código: al volver al anotador, si está en el
 *   menú sin nada abierto, se recarga sola; si no, ofrece hacerlo y espera a que la toquen.
 */
export function keepFresh(calm: () => boolean): void {
  if (import.meta.env.PROD) {
    if ("serviceWorker" in navigator) addEventListener("load", () => void navigator.serviceWorker.register("./sw.js").catch(() => {}), { once: true });
    return;
  }
  if (import.meta.env.MODE !== "celular") return;
  const stamp = () => fetch("/version", { cache: "no-store" }).then((r) => (r.ok ? r.text() : null)).catch(() => null);
  const born = stamp();
  let offer: HTMLButtonElement | null = null;
  const check = async (returning: boolean) => {
    const [then, now] = [await born, await stamp()];
    if (!then || !now || then === now) return;
    if (returning && calm()) return location.reload();
    offer ??= document.body.appendChild(h("button", { type: "button", class: "bar-button fresh", on: { click: () => location.reload() } }, "Hay cambios · Actualizar"));
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void check(true);
  });
  setInterval(() => document.visibilityState === "visible" && void check(false), 15_000);
}
