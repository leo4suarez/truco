export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Aire entre lo señalado y el cartel. */
const GAP = 14;

/** Dónde va el cartel para no tapar lo que señala: en pantallas anchas al costado, en las altas abajo o arriba. */
export function beside(hole: Frame, card: readonly [number, number], screen: Frame): [number, number] {
  const [w, tall] = card;
  const [right, bottom] = [screen.x + screen.width, screen.y + screen.height];
  const fit = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
  const column = fit(hole.x + hole.width / 2 - w / 2, screen.x, right - w);
  const row = fit(hole.y + hole.height / 2 - tall / 2, screen.y, bottom - tall);
  const under = { at: [column, hole.y + hole.height + GAP], room: bottom - hole.y - hole.height - GAP - tall };
  const over = { at: [column, hole.y - GAP - tall], room: hole.y - GAP - tall - screen.y };
  const after = { at: [hole.x + hole.width + GAP, row], room: right - hole.x - hole.width - GAP - w };
  const before = { at: [hole.x - GAP - w, row], room: hole.x - GAP - w - screen.x };
  const order = screen.width > screen.height ? [after, before, under, over] : [under, over, after, before];
  const place = order.find(({ room }) => room >= 0) ?? order.reduce((a, b) => (b.room > a.room ? b : a));
  return [fit(place.at[0], screen.x, right - w), fit(place.at[1], screen.y, bottom - tall)];
}
