import { renderEffects } from "./effects.ts";
import { renderSong, renderWin } from "./song.ts";

// Primero lo que hace falta en la mesa; la música tarda un poco más.
const effects = renderEffects();
postMessage({ effects });
postMessage({ win: renderWin() });
const song = renderSong();
postMessage({ song }, { transfer: song.map((c) => c.buffer) as ArrayBuffer[] });
