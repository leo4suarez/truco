/** Cuánto hay que mantener Estética para editar la escena. */
export const HOLD_TO_EDIT = 2500;

/** Mantener apretado un botón abre algo aparte de su clic. El avance se ve en el botón, y soltar antes lo cancela. */
export function onHold(button: HTMLButtonElement, ms: number, done: () => void): void {
  let timer = 0;
  let finished = false;
  button.classList.add("holdable");
  button.style.setProperty("--hold", `${ms}ms`);

  const start = () => {
    finished = false;
    clearTimeout(timer);
    button.dataset.holding = "";
    timer = window.setTimeout(() => {
      stop();
      finished = true;
      done();
    }, ms);
  };
  const stop = () => {
    clearTimeout(timer);
    delete button.dataset.holding;
  };

  button.addEventListener("pointerdown", (e) => e.button === 0 && start());
  for (const name of ["pointerup", "pointerleave", "pointercancel", "blur"] as const) button.addEventListener(name, stop);
  // En pantallas táctiles, apretar largo abriría el menú del sistema.
  button.addEventListener("contextmenu", (e) => "holding" in button.dataset && e.preventDefault());
  // Con el teclado, igual: la barra espaciadora hace clic recién al soltarla.
  button.addEventListener("keydown", (e) => e.key === " " && !e.repeat && start());
  button.addEventListener("keyup", (e) => {
    if (e.key !== " ") return;
    stop();
    if (finished) e.preventDefault();
  });
  // Lo que se completó no cuenta además como clic.
  button.addEventListener("click", (e) => {
    if (!finished) return;
    finished = false;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, { capture: true });
}
