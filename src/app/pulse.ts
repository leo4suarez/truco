/**
 * En `npm run celular` el teléfono le cuenta a la computadora a cuántos cuadros por segundo va, y sale
 * en la consola del servidor. En la versión publicada no existe.
 */
export function startPulse(state: () => { busy: number; quality: number } | null): (dt: number) => void {
  const born = Math.round(performance.now());
  let steps: number[] = [];
  let since = 0;
  const send = () => {
    since = 0;
    const sorted = [...steps].sort((a, b) => a - b);
    steps = [];
    // Un rato quieto no dice nada: sólo se cuenta lo que se movió.
    if (sorted.length < 20) return;
    const at = (part: number) => Math.round(sorted[Math.floor((sorted.length - 1) * part)] * 10_000) / 10;
    const { busy = 0, quality = 1 } = state() ?? {};
    const body = JSON.stringify({ cuadros: sorted.length, medio: at(0.5), p95: at(0.95), peor: at(1), placa: Math.round(busy * 10) / 10, definicion: Math.round(quality * 100) / 100, pantalla: [innerWidth, innerHeight, devicePixelRatio], cargó: born });
    void fetch("/pulso", { method: "POST", body, headers: { "content-type": "application/json" } }).catch(() => {});
  };
  return (dt) => {
    steps.push(dt);
    since ||= window.setTimeout(send, 5000);
  };
}
