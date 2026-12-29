import assert from "node:assert/strict";
import { test } from "node:test";
import { renderEffects } from "../src/audio/effects.ts";
import { FORM, SONG_SECONDS, renderSong, renderWin } from "../src/audio/song.ts";
import { RATE, pluck } from "../src/audio/synth.ts";

const rms = (x: Float32Array, a = 0, b = x.length) => Math.sqrt(x.subarray(a, b).reduce((s, v) => s + v * v, 0) / (b - a));

/** Altura por autocorrelación, con interpolación del pico. */
function pitch(x: Float32Array, about: number): number {
  const from = Math.floor(RATE * 0.1);
  const n = 8000;
  const r = (lag: number) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += x[from + i] * x[from + i + lag];
    return s;
  };
  let best = 0;
  let top = -Infinity;
  for (let lag = Math.floor(RATE / about / 1.06); lag <= (RATE / about) * 1.06; lag++) {
    const v = r(lag);
    if (v > top) [top, best] = [v, lag];
  }
  const [a, b, c] = [r(best - 1), top, r(best + 1)];
  return RATE / (best + (a - c) / (2 * (a - 2 * b + c)));
}

test("las cuerdas están afinadas (menos de 6 cents)", () => {
  for (const freq of [82.41, 110, 146.83, 220, 329.63, 440, 659.26, 880])
    for (const bright of [0.2, 0.5, 0.95]) {
      const cents = 1200 * Math.log2(pitch(pluck({ freq, seconds: 0.6, decay: 3, bright, pick: 0.2, seed: 3 }), freq) / freq);
      assert.ok(Math.abs(cents) < 6, `${freq} Hz, brillo ${bright}: ${cents.toFixed(1)} cents`);
    }
});

test("cada compás entra en seis corcheas", () => {
  for (const { notes } of FORM) {
    let end = 0;
    for (const [start, span] of notes) {
      assert.ok(start >= end && start + span <= 6);
      end = start + span;
    }
  }
});

test("la música no satura, no tiene silencios y el bucle empalma", () => {
  const song = renderSong();
  assert.ok(SONG_SECONDS > 40 && SONG_SECONDS < 60, `${SONG_SECONDS} s`);
  for (const channel of song) {
    let top = 0;
    for (const v of channel) top = Math.max(top, Math.abs(v));
    assert.ok(top <= 0.83 && top > 0.7, `pico ${top}`);
    for (let i = 0; i + RATE <= channel.length; i += RATE) assert.ok(rms(channel, i, i + RATE) > 0.02, `silencio en ${i / RATE} s`);
    const jump = Math.abs(channel[0] - channel[channel.length - 1]);
    assert.ok(jump < 0.06, `salto de ${jump}`);
  }
});

test("los efectos y el remate tienen señal sana", () => {
  const bank = renderEffects();
  for (const sound of [...Object.values(bank.hit).flat(), ...bank.skin, ...bank.take, ...bank.back, ...bank.cloth, ...bank.page, ...bank.knob, ...bank.clink, ...bank.ashtray, ...Object.values(bank.bean).flat(), bank.strike, bank.crackle, ...renderWin()]) {
    assert.ok(sound.every((v) => Number.isFinite(v) && Math.abs(v) <= 1));
    assert.ok(rms(sound) > 0.004);
  }
});

/** Reparto de la energía por bandas, con filtros de primer orden en cascada. */
function above(x: Float32Array, freq: number): number {
  const k = 1 - Math.exp((-2 * Math.PI * freq) / RATE);
  let [a, b, high, all] = [0, 0, 0, 0];
  for (const v of x) {
    a += k * (v - a);
    b += k * (v - a - b);
    high += (v - a - b) ** 2;
    all += v * v;
  }
  return high / all;
}

test("el fósforo sobre la mesa suena a toque de madera: corto, sin nota sostenida y nunca igual", () => {
  const { hit } = renderEffects();
  for (const sound of hit.madera) {
    const start = sound.findIndex((v) => Math.abs(v) > 0.3);
    assert.ok(start < 0.004 * RATE, "arranca de golpe");
    const first = rms(sound, start, start + 400);
    // A los sesenta milésimos ya no queda casi nada: la madera no canta.
    assert.ok(rms(sound, start + 2650, start + 3500) < first * 0.09);
    assert.ok(above(sound, 900) > 0.12, "se oye el palito, no sólo el golpe sordo");
  }
  const [a, b] = hit.madera;
  let [same, x, y] = [0, 0, 0];
  for (let i = 0; i < 4000; i++) {
    same += a[i] * b[i];
    x += a[i] ** 2;
    y += b[i] ** 2;
  }
  assert.ok(Math.abs(same / Math.sqrt(x * y)) < 0.9);
  // Sobre tela, mucho más apagado que sobre madera.
  assert.ok(above(hit.suave[0], 900) < above(hit.madera[0], 900) / 2);
});

test("el fuego da la vuelta sin corte", () => {
  const { crackle } = renderEffects();
  assert.ok(Math.abs(crackle[0] - crackle[crackle.length - 1]) < 0.05);
});

test("apoyar la caja, la radio, el mazo o el cenicero suena corto, y cada vez distinto", () => {
  const { box, radio, deck, ashtray, clink } = renderEffects();
  for (const sounds of [box, radio, deck, ashtray, clink]) {
    assert.ok(sounds.length > 1);
    for (const sound of sounds) {
      assert.ok(rms(sound) > 0.005, "se oye");
      assert.ok(sound.every((v) => Number.isFinite(v) && Math.abs(v) <= 1));
      assert.ok(sound.length < RATE * 0.8);
    }
    assert.ok(sounds[0].some((v, i) => Math.abs(v - (sounds[1][i] ?? 0)) > 0.01));
  }
});
