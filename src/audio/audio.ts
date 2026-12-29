// Mezclador: la música de la radio en bucle, golpes de la mesa y fuego.
// Los navegadores no dejan sonar nada hasta el primer gesto: ahí arranca.

import type { SettingsStore } from "../app/settings.ts";
import type { EffectBank } from "./effects.ts";
import { RATE } from "./synth.ts";

type Stereo = [Float32Array, Float32Array];

/** Con qué suena cada una de `Stage.things` que no es una caja. */
const THING: Record<number, string> = { 3: "radio", 4: "deck", 5: "ashtray", 6: "bowl" };

export class TableAudio {
  #ctx = new AudioContext({ latencyHint: "interactive" });
  #master = this.#ctx.createGain();
  #music = this.#ctx.createGain();
  #effects = this.#ctx.createGain();
  #fire = this.#ctx.createGain();
  #bank: Record<string, AudioBuffer[]> = {};
  #win: AudioBuffer | null = null;
  /** Cuánto se la escucha donde se está: entera en la recepción, de fondo si la radio quedó en la mesa. */
  #presence = 1;
  #lastHit = 0;
  #voices = 0;

  constructor(private settings: SettingsStore) {
    const limiter = this.#ctx.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.12;
    this.#music.gain.value = 0;
    this.#fire.gain.value = 0;
    this.#speaker(this.#music).connect(this.#master);
    this.#fire.connect(this.#effects);
    this.#effects.connect(this.#master);
    this.#master.connect(limiter).connect(this.#ctx.destination);
    this.#effects.gain.value = settings.value.sound ? 1 : 0;

    settings.onChange((_, changed) => {
      if (changed === "sound") this.#effects.gain.setTargetAtTime(settings.value.sound ? 1 : 0, this.#ctx.currentTime, 0.03);
      if (changed === "music" || changed === "musicVolume") {
        this.#announce();
        this.#mixMusic(0.25);
      }
    });
    this.#announce();

    // Con el dedo el permiso para sonar llega recién al levantarlo: apoyarlo no alcanza, y así pedirlo ahí no sirve.
    // Después de una llamada o de bloquear el teléfono, Safari lo deja en "interrupted", que no es "suspended".
    const wake = () => {
      if (this.#ctx.state !== "running") void this.#ctx.resume().catch(() => {});
    };
    for (const type of ["pointerdown", "pointerup", "touchend", "click", "keydown"]) addEventListener(type, wake, { capture: true, passive: true });
    document.addEventListener("visibilitychange", () => void (document.hidden ? this.#ctx.suspend() : navigator.userActivation?.hasBeenActive && this.#ctx.resume()));

    const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<{ effects?: EffectBank; win?: Stereo; song?: Stereo }>) => {
      if (data.effects) this.#loadEffects(data.effects);
      if (data.win) this.#win = this.#buffer(...data.win);
      if (data.song) {
        this.#loop(this.#buffer(...data.song), this.#music);
        this.#mixMusic(0.6);
        worker.terminate();
      }
    };
  }

  /**
   * El iPhone toma lo que suena en una página como un ruidito, y con el teléfono en silencio lo calla. Con la radio
   * prendida se le avisa que es música, y suena igual; a cambio, corta la de otras aplicaciones. Apagada, convive.
   */
  #announce(): void {
    const { music, musicVolume } = this.settings.value;
    const session = (navigator as { audioSession?: { type: string } }).audioSession;
    if (session) session.type = music && musicVolume > 0 ? "playback" : "ambient";
  }

  /** Al sentarse a la mesa la música baja; si ahí no hay radio, se apaga. */
  scene(lobby: boolean, radio: boolean): void {
    const presence = lobby ? 1 : radio ? 0.6 : 0;
    if (presence === this.#presence) return;
    this.#presence = presence;
    this.#mixMusic(lobby ? 0.7 : 0.45);
  }

  get #beans(): boolean {
    return this.settings.value.counter === "porotos";
  }

  /** Una caja, la radio, el mazo, el cenicero o la cazuela se apoya en otro lado. `thing` es su lugar en `Stage.things`. */
  rest(thing: number, x: number): void {
    this.#play(THING[thing] ?? "box", 0.85, x);
  }

  /** Se la levanta: en la caja se mueven los fósforos; lo demás apenas se despega de la mesa. */
  lift(thing: number, x: number): void {
    if (thing < 3) this.take(x);
    else this.#play(THING[thing], 0.22, x);
  }

  /** La tela que se arrastra. */
  cloth(x: number): void {
    this.#play("cloth", 0.9, x);
  }

  /** La tapa de la libreta da la vuelta. */
  page(): void {
    this.#play("page", 0.8, 0);
  }

  /** La tapa se apoya atrás. */
  settle(): void {
    this.#play("deck", 0.4, 0);
  }

  /** El clic de la perilla de la radio. */
  knob(x: number): void {
    this.#play("knob", 0.8, x);
  }

  impact(force: number, x: number): void {
    const now = performance.now();
    const second = now - this.#lastHit < 170;
    this.#lastHit = now;
    const pack = this.settings.value.soundPack;
    const skin = pack === "bombo" && second;
    const own = this.#beans && pack !== "bombo" ? (pack === "suave" ? "beanCloth" : "beanWood") : pack;
    this.#play(skin ? "skin" : own, 0.25 + force * 0.75, x);
  }

  take(x: number): void {
    this.#play(this.#beans ? "beanTake" : "take", 0.7, x);
  }

  back(x: number): void {
    this.#play(this.#beans ? "beanBack" : "back", 0.8, x);
  }

  /** Lo que cae en el cenicero. */
  clink(force: number, x: number): void {
    this.#play(this.#beans ? "beanGlass" : "clink", 0.2 + force * 0.6, x);
  }

  strike(): void {
    this.#play("strike", 0.9, 0);
  }

  win(): void {
    if (this.#win) this.#start(this.#win, 0.75, 0, 1, 0.5);
  }

  /** Prueba del juego elegido en el panel. */
  sample(): void {
    this.impact(0.8, 0);
    setTimeout(() => this.impact(0.6, 0), 95);
  }

  /** Nivel del fuego, de 0 a 1. */
  heat(level: number): void {
    const target = Math.min(1, level) * 0.5;
    if (Math.abs(this.#fire.gain.value - target) > 0.01 || target === 0) this.#fire.gain.setTargetAtTime(target, this.#ctx.currentTime, 0.12);
  }

  /** Un parlante chico: sin graves hondos ni brillo, con la caja sonando en el medio y apenas saturado. */
  #speaker(from: AudioNode): AudioNode {
    const band = (type: BiquadFilterType, frequency: number, Q: number, gain = 0) => {
      const filter = this.#ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = frequency;
      filter.Q.value = Q;
      filter.gain.value = gain;
      return filter;
    };
    const cone = this.#ctx.createWaveShaper();
    cone.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * 1.5) / 1.5 * 1.1);
    cone.oversample = "2x";
    return [band("highpass", 170, 0.7), band("peaking", 420, 1.1, 2.5), band("peaking", 1500, 0.9, 3.5), cone, band("lowpass", 5600, 0.6)].reduce<AudioNode>((a, b) => a.connect(b), from);
  }

  #mixMusic(seconds: number): void {
    const { music, musicVolume } = this.settings.value;
    const level = music ? musicVolume ** 1.6 * 0.9 * this.#presence : 0;
    this.#music.gain.cancelScheduledValues(this.#ctx.currentTime);
    this.#music.gain.setTargetAtTime(level, this.#ctx.currentTime, seconds / 2);
  }

  #buffer(...channels: Float32Array[]): AudioBuffer {
    const buffer = this.#ctx.createBuffer(channels.length, channels[0].length, RATE);
    channels.forEach((c, i) => buffer.copyToChannel(c as Float32Array<ArrayBuffer>, i));
    return buffer;
  }

  #loadEffects(bank: EffectBank): void {
    const many = (list: Float32Array[]) => list.map((s) => this.#buffer(s));
    this.#bank = {
      madera: many(bank.hit.madera), bombo: many(bank.hit.bombo), suave: many(bank.hit.suave),
      skin: many(bank.skin), take: many(bank.take), back: many(bank.back), box: many(bank.box), radio: many(bank.radio), deck: many(bank.deck), clink: many(bank.clink), ashtray: many(bank.ashtray),
      beanWood: many(bank.bean.wood), beanCloth: many(bank.bean.cloth), beanGlass: many(bank.bean.glass), beanTake: many(bank.bean.take), beanBack: many(bank.bean.back), bowl: many(bank.bean.bowl),
      cloth: many(bank.cloth), page: many(bank.page), knob: many(bank.knob), strike: many([bank.strike]),
    };
    this.#loop(this.#buffer(bank.crackle), this.#fire);
  }

  #loop(buffer: AudioBuffer, to: AudioNode): void {
    const source = this.#ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(to);
    source.start();
  }

  #play(name: string, gain: number, x: number): void {
    const options = this.#bank[name];
    if (!options) return;
    this.#start(options[Math.floor(Math.random() * options.length)], gain, x, 0.94 + Math.random() * 0.12, 0);
  }

  #start(buffer: AudioBuffer, gain: number, x: number, rate: number, delay: number): void {
    // Al cargar un tablero entero caen treinta juntos: con diez voces alcanza.
    if (this.#ctx.state !== "running" || this.#voices > 10) return;
    const source = this.#ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const level = this.#ctx.createGain();
    level.gain.value = gain;
    const pan = this.#ctx.createStereoPanner();
    pan.pan.value = Math.max(-0.7, Math.min(0.7, x / 22));
    source.connect(level).connect(pan).connect(this.#effects);
    this.#voices++;
    source.onended = () => this.#voices--;
    source.start(this.#ctx.currentTime + delay);
  }
}
