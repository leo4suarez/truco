// Letra a mano, de un solo trazo, como quien anota apurado con una tiza.
// Sólo existen los signos que hacen falta para cantar el tanto: números y "MALAS BUENAS EN DE".

type Point = [number, number];
/** Trazos en un cuadro de 1 de alto (0 arriba, 1 abajo). Cada trazo es una curva por esos puntos. */
interface Glyph {
  width: number;
  strokes: Point[][];
}

const corner = (...p: Point[]): Point[] => p.flatMap((q, i) => (i > 0 && i < p.length - 1 ? [q, q] : [q]));

const GLYPHS: Record<string, Glyph> = {
  "0": { width: 0.62, strokes: [[[0.36, 0.02], [0.1, 0.22], [0.05, 0.62], [0.24, 0.98], [0.5, 0.84], [0.58, 0.4], [0.42, 0.05], [0.3, 0.04]]] },
  "1": { width: 0.62, strokes: [corner([0.1, 0.27], [0.36, 0.02], [0.33, 1])] },
  "2": { width: 0.62, strokes: [corner([0.07, 0.24], [0.2, 0.05], [0.45, 0.05], [0.53, 0.27], [0.36, 0.58], [0.05, 0.97], [0.6, 0.93])] },
  "3": { width: 0.62, strokes: [[[0.08, 0.1], [0.34, 0.01], [0.53, 0.2], [0.42, 0.42], [0.24, 0.48], [0.24, 0.48], [0.5, 0.55], [0.57, 0.8], [0.32, 1], [0.05, 0.89]]] },
  "4": { width: 0.62, strokes: [corner([0.38, 0.01], [0.04, 0.65], [0.62, 0.62]), [[0.45, 0.36], [0.42, 1]]] },
  "5": { width: 0.62, strokes: [[[0.14, 0.04], [0.1, 0.43], [0.1, 0.43], [0.38, 0.4], [0.56, 0.62], [0.46, 0.93], [0.2, 1], [0.04, 0.9]], [[0.13, 0.05], [0.55, 0.02]]] },
  "6": { width: 0.62, strokes: [[[0.45, 0.02], [0.17, 0.3], [0.06, 0.7], [0.24, 0.98], [0.5, 0.88], [0.53, 0.62], [0.33, 0.5], [0.1, 0.66]]] },
  "7": { width: 0.62, strokes: [corner([0.04, 0.07], [0.57, 0.04], [0.24, 1]), [[0.16, 0.52], [0.5, 0.48]]] },
  "8": { width: 0.62, strokes: [[[0.5, 0.14], [0.28, 0.01], [0.1, 0.18], [0.24, 0.42], [0.47, 0.6], [0.52, 0.86], [0.28, 1], [0.07, 0.84], [0.17, 0.6], [0.43, 0.38], [0.52, 0.16]]] },
  "9": { width: 0.62, strokes: [[[0.52, 0.22], [0.32, 0.01], [0.08, 0.2], [0.18, 0.47], [0.42, 0.44], [0.53, 0.2], [0.5, 0.6], [0.36, 1]]] },
  A: { width: 0.68, strokes: [corner([0.03, 1], [0.34, 0.02], [0.63, 0.99]), [[0.14, 0.66], [0.55, 0.62]]] },
  B: { width: 0.6, strokes: [[[0.1, 0.03], [0.07, 0.99]], [[0.08, 0.05], [0.42, 0.03], [0.5, 0.26], [0.32, 0.46], [0.1, 0.48], [0.1, 0.48], [0.46, 0.5], [0.57, 0.76], [0.38, 0.97], [0.05, 0.98]]] },
  D: { width: 0.64, strokes: [[[0.1, 0.03], [0.07, 0.98]], [[0.06, 0.05], [0.42, 0.1], [0.6, 0.46], [0.45, 0.86], [0.05, 0.98]]] },
  E: { width: 0.54, strokes: [corner([0.5, 0.05], [0.08, 0.04], [0.06, 0.97], [0.52, 0.94]), [[0.08, 0.5], [0.42, 0.47]]] },
  L: { width: 0.52, strokes: [corner([0.1, 0.02], [0.07, 0.97], [0.5, 0.93])] },
  M: { width: 0.82, strokes: [corner([0.04, 0.99], [0.13, 0.03], [0.4, 0.66], [0.68, 0.02], [0.78, 0.98])] },
  N: { width: 0.68, strokes: [corner([0.06, 0.99], [0.09, 0.04], [0.56, 0.96], [0.61, 0.01])] },
  S: { width: 0.56, strokes: [[[0.5, 0.14], [0.3, 0.01], [0.09, 0.15], [0.14, 0.38], [0.38, 0.52], [0.51, 0.75], [0.34, 0.98], [0.05, 0.9]]] },
  U: { width: 0.64, strokes: [[[0.07, 0.02], [0.06, 0.6], [0.2, 0.95], [0.42, 0.95], [0.56, 0.6], [0.58, 0.01]]] },
  " ": { width: 0.42, strokes: [] },
};

const GAP = 0.17;

function noise(seed: number): number {
  const x = Math.sin(seed * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

/** Curva suave que pasa por todos los puntos (Catmull-Rom centrípeta). Un punto repetido hace esquina. */
function curve(points: Point[]): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p1 = points[i];
    const p2 = points[i + 1];
    if (p1[0] === p2[0] && p1[1] === p2[1]) continue;
    const p0 = points[i - 1] ?? p1;
    const p3 = points[i + 2] ?? p2;
    const n = Math.max(4, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) * 40));
    for (let k = out.length ? 1 : 0; k <= n; k++) {
      const t = k / n;
      const f = (a: number, b: number, c: number, d: number) => {
        const m1 = p0 === p1 || (p0[0] === p1[0] && p0[1] === p1[1]) ? c - b : (c - a) / 2;
        const m2 = p3 === p2 || (p3[0] === p2[0] && p3[1] === p2[1]) ? c - b : (d - b) / 2;
        const [t2, t3] = [t * t, t * t * t];
        return (2 * t3 - 3 * t2 + 1) * b + (t3 - 2 * t2 + t) * m1 + (3 * t2 - 2 * t3) * c + (t3 - t2) * m2;
      };
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  return out;
}

export function handWidth(text: string, size: number): number {
  return [...text].reduce((sum, c) => sum + (GLYPHS[c]?.width ?? 0.5) + GAP, -GAP) * size;
}

/**
 * Escribe `text` centrado en (x, y arriba) con el color que tenga `ctx.strokeStyle`.
 * La tiza se apoya de costado: el trazo que baja sale más grueso que el que cruza.
 */
export function handWrite(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, thick: number): void {
  let pen = x - handWidth(text, size) / 2;
  ctx.save();
  ctx.lineCap = "round";
  [...text].forEach((c, index) => {
    const glyph = GLYPHS[c];
    if (!glyph) return;
    // El desparejo depende del signo y del lugar: "MALAS" no baila cuando sólo cambia el número.
    const seed = c.charCodeAt(0) * 3.7 + (text.length - index) * 11.3;
    const lean = (noise(seed) - 0.5) * 0.09;
    const drop = (noise(seed + 1) - 0.5) * 0.07;
    const grow = 0.95 + noise(seed + 2) * 0.1;
    glyph.strokes.forEach((stroke, s) => {
      const line = curve(stroke).map(([px, py]): Point => {
        const wobble = Math.sin(py * 7 + seed) * 0.008;
        return [pen + (px + (0.5 - py) * lean + wobble) * size * grow, y + (py * grow + drop) * size];
      });
      for (let i = 1; i < line.length; i++) {
        const [a, b] = [line[i - 1], line[i]];
        const t = i / line.length;
        const down = Math.abs(b[1] - a[1]) / (Math.hypot(b[0] - a[0], b[1] - a[1]) + 1e-6);
        const press = 0.72 + 0.28 * down + 0.16 * Math.sin(t * 9 + seed + s) - 0.22 * Math.max(0, t - 0.8) * 5 * 0.6;
        ctx.lineWidth = thick * press;
        ctx.beginPath();
        ctx.moveTo(...a);
        ctx.lineTo(...b);
        ctx.stroke();
      }
    });
    pen += (glyph.width + GAP) * size;
  });
  ctx.restore();
}
