// "Falta envido": pieza original para la recepción, con aire de chacarera en Re mayor.
// Dos guitarras: una lleva la melodía a dúo en terceras, la otra rasguea; abajo, el bombo legüero.
// El compás es de 6/8 con la hemiola de siempre: por momentos se cuenta en tres.

import { Bus, RATE, bombo, finish, guitarBody, pluck, random, rim, room } from "./synth.ts";

/** Segundos por compás. */
const BAR = 1.18;
const EIGHTH = BAR / 6;
const SCALE = [0, 2, 4, 5, 7, 9, 11];

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
/** Grado de la escala de Re mayor (1 = Re4) a nota MIDI. */
const degree = (d: number) => 62 + SCALE[(((d - 1) % 7) + 7) % 7] + 12 * Math.floor((d - 1) / 7);

type Chord = "D" | "D7" | "Em" | "G" | "A7";
const CHORDS: Record<Chord, { bass: [number, number]; notes: number[] }> = {
  D: { bass: [50, 45], notes: [57, 62, 66] },
  D7: { bass: [50, 45], notes: [57, 60, 66] },
  Em: { bass: [40, 47], notes: [55, 59, 64] },
  G: { bass: [43, 50], notes: [55, 59, 67] },
  A7: { bass: [45, 40], notes: [55, 61, 64] },
};

/** [corchea, duración, grado, grado de la segunda voz]. Sin segunda voz va una tercera abajo. */
type Note = [number, number, number, number?];
interface Bar {
  chord: Chord;
  notes: Note[];
}

const bar = (chord: Chord, ...notes: Note[]): Bar => ({ chord, notes });

const A: Bar[] = [
  bar("D", [0, 1, 5], [1, 1, 6], [2, 1, 5], [3, 1, 3], [4, 1, 5], [5, 1, 8]),
  bar("Em", [0, 2, 6], [2, 1, 5], [3, 1, 4], [4, 1, 5], [5, 1, 6]),
  bar("A7", [0, 2, 7], [2, 1, 6], [3, 2, 4], [5, 1, 2]),
  bar("D", [0, 3, 3], [4, 1, 3], [5, 1, 4]),
  bar("D", [0, 2, 5], [2, 1, 5], [3, 2, 8, 5], [5, 1, 7]),
  bar("G", [0, 1, 8], [1, 1, 7], [2, 1, 6], [3, 1, 6], [4, 1, 5], [5, 1, 4]),
  bar("A7", [0, 2, 4], [2, 1, 2], [3, 1, 4], [4, 1, 3], [5, 1, 2]),
  bar("D", [0, 4, 3]),
];

/** El mismo tema con el final contado en tres. */
const A2: Bar[] = [
  ...A.slice(0, 6),
  bar("A7", [0, 2, 4], [2, 2, 7], [4, 2, 9]),
  bar("D", [0, 2, 10, 8], [2, 2, 8, 5], [4, 2, 5, 3]),
];

const B: Bar[] = [
  bar("G", [0, 2, 8], [2, 1, 8], [3, 1, 9], [4, 1, 8], [5, 1, 6]),
  bar("D", [0, 2, 5], [2, 1, 3], [3, 1, 5], [4, 1, 6], [5, 1, 5]),
  bar("A7", [0, 2, 4], [2, 1, 4], [3, 1, 5], [4, 1, 4], [5, 1, 2]),
  bar("D7", [0, 1, 3], [1, 1, 5], [2, 1, 8, 5], [3, 3, 10, 8]),
  bar("G", [0, 2, 8], [2, 1, 10], [3, 1, 11], [4, 1, 10], [5, 1, 8]),
  bar("D", [0, 2, 10], [2, 1, 8], [3, 2, 5], [5, 1, 3]),
  bar("A7", [0, 2, 9], [2, 2, 7], [4, 2, 4]),
  bar("D", [0, 4, 3]),
];

const vamp = (...chords: Chord[]): Bar[] => chords.map((chord) => ({ chord, notes: [] }));

export const FORM: Bar[] = [
  ...vamp("D", "A7", "A7", "D"),
  ...A,
  ...A2,
  ...vamp("G", "D", "A7", "D"),
  ...B,
  ...A2,
];

export const SONG_SECONDS = FORM.length * BAR;

export function renderSong(): [Float32Array, Float32Array] {
  const length = Math.round(SONG_SECONDS * RATE);
  const guitars = new Bus(length, true);
  const drums = new Bus(length, true);
  const rand = random(2024);
  // Mano humana: cada ataque se corre unos milisegundos y cambia un poco de fuerza.
  const human = (ms: number) => (rand() - 0.5) * ms * 0.001;
  const at = (barIndex: number, eighth: number) => (barIndex * BAR + eighth * EIGHTH) * RATE;
  let seed = 1;

  const string = (midi: number, when: number, seconds: number, gain: number, pan: number, bright: number, pick: number, mute?: number) =>
    guitars.add(pluck({ freq: hz(midi), seconds, decay: 3.4 - (midi - 40) * 0.045, bright, pick, seed: seed++, mute }), when, gain, pan);

  /** Rasguido: las cuerdas suenan en fila, para abajo o para arriba. */
  const strum = (chord: Chord, when: number, gain: number, down: boolean, ring: number) => {
    const notes = down ? CHORDS[chord].notes : [...CHORDS[chord].notes].reverse();
    notes.forEach((midi, i) => string(midi, when + i * 0.009 * RATE, ring + 0.12, gain * (0.9 + rand() * 0.2), 0.42, down ? 0.42 : 0.58, 0.24, ring));
  };

  /** Chasquido: la mano cae sobre las cuerdas y las apaga. */
  const slap = (when: number, gain: number) => {
    for (const midi of [57, 62, 66]) string(midi, when, 0.09, gain, 0.42, 0.95, 0.4, 0.004);
  };

  FORM.forEach(({ chord, notes }, i) => {
    const phrase = i % 8;
    const soft = i < 4;
    const [root, fifth] = CHORDS[chord].bass;

    string(root, at(i, 0) + human(8) * RATE, 1.25, 0.56, 0.3, 0.24, 0.3, 0.62);
    if (phrase % 2) string(fifth, at(i, 4) + human(8) * RATE, 0.7, 0.4, 0.3, 0.24, 0.3, 0.36);
    strum(chord, at(i, 1) + human(8) * RATE, 0.19, false, EIGHTH * 0.9);
    strum(chord, at(i, 2) + human(8) * RATE, 0.3, true, EIGHTH * 0.9);
    slap(at(i, 3) + human(6) * RATE, 0.26);
    strum(chord, at(i, 4) + human(8) * RATE, 0.31, true, EIGHTH * 0.95);
    strum(chord, at(i, 5) + human(8) * RATE, 0.2, false, EIGHTH * 0.9);

    // Cada voz es una guitarra: una a cada lado, apenas desparejas.
    for (const [start, span, top, low] of notes) {
      const accent = (start === 0 || start === 3 ? 1 : 0.84) * (0.93 + rand() * 0.14);
      const ring = Math.max(0.3, span * EIGHTH * 1.05);
      const when = at(i, start);
      string(degree(top), when + human(9) * RATE, ring + 0.3, 0.74 * accent, -0.34, 0.56, 0.17, ring);
      string(degree(low ?? top - 2), when + (0.004 + human(11)) * RATE, ring + 0.3, 0.56 * accent, 0.12, 0.46, 0.22, ring);
    }
    if (!notes.length && phrase % 4 === 3) {
      // Subida que presenta la vuelta siguiente.
      [1, 2, 3, 4].forEach((d, k) => string(degree(d), at(i, 2 + k) + human(8) * RATE, 0.5, 0.4 + k * 0.06, -0.3, 0.45, 0.2, EIGHTH));
    }

    // Bombo: aro en los tiempos, parche contestando en la tercera y la quinta corchea.
    const level = soft ? 0.7 : 1;
    const hit = (eighth: number, sound: Float32Array, gain: number) => drums.add(sound, at(i, eighth) + human(7) * RATE, gain * level * (0.9 + rand() * 0.2), -0.08);
    hit(0, rim(1, seed++), 0.16);
    hit(1, rim(0.8, seed++), 0.09);
    hit(2, bombo(0.8, seed++), 0.27);
    hit(4, bombo(1, seed++), 0.37);
    if (phrase === 7) {
      hit(0, bombo(0.9, seed++), 0.28);
      hit(5, bombo(0.7, seed++), 0.22);
    } else hit(3, rim(0.7, seed++), 0.08);
  });

  guitarBody(guitars);
  for (let i = 0; i < length; i++) {
    guitars.left[i] += drums.left[i];
    guitars.right[i] += drums.right[i];
  }
  room(guitars, 0.34);
  finish([guitars.left, guitars.right], 0.82, 1.35);
  return [guitars.left, guitars.right];
}

/** Remate de la partida ganada: rasguido, subida y el chan-chan. */
export function renderWin(): [Float32Array, Float32Array] {
  const bus = new Bus(Math.round(4.2 * RATE), false);
  let seed = 900;
  const string = (midi: number, t: number, seconds: number, gain: number, pan: number, mute?: number) =>
    bus.add(pluck({ freq: hz(midi), seconds, decay: 3.2, bright: 0.5, pick: 0.2, seed: seed++, mute }), t * RATE, gain, pan);
  const chord = (notes: number[], t: number, gain: number, ring: number) => notes.forEach((midi, i) => string(midi, t + i * 0.013, ring + 0.2, gain, i / notes.length - 0.4, ring));
  chord([50, 57, 62, 66], 0, 0.42, 0.34);
  [1, 3, 5, 8, 10, 12].forEach((d, i) => {
    string(degree(d), 0.36 + i * 0.115, 0.7, 0.5, -0.3, 0.3);
    string(degree(d - 2), 0.365 + i * 0.115, 0.7, 0.36, 0.2, 0.3);
  });
  chord([45, 55, 61, 64, 69], 1.12, 0.5, 0.3);
  chord([50, 57, 62, 66, 74], 1.5, 0.56, 2.2);
  for (const [t, g] of [[0, 0.5], [0.36, 0.26], [0.59, 0.26], [0.82, 0.32], [1.12, 0.62], [1.5, 0.8]]) bus.add(bombo(1, seed++), t * RATE, g, 0);
  guitarBody(bus);
  room(bus, 0.4);
  finish([bus.left, bus.right], 0.8, 1.3);
  return [bus.left, bus.right];
}
