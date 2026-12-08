import type { LayoutId } from '../engine/map.ts';
import type { Mixer } from './mixer.ts';
import { bake, bubble, creak, glide, grains, hiss, pew, play, ring, spot, type Place } from './voices.ts';

/** The day's weather, by boss: clear meadow days, the misty swamp, hot desert, the gale's blizzard, Sunday's dusk. */
export type Mood = 'clear' | 'swamp' | 'desert' | 'gale' | 'dusk';

export const MOODS: Record<string, Mood> = { swamp: 'swamp', mortar: 'desert', crate: 'desert', gale: 'gale', anvil: 'dusk' };

const rand = (a: number, b: number) => a + Math.random() * (b - a);

type Ear = (x: number) => Place;

/** Something that happens now and then: how often (seconds), and the sound. */
interface Event { every: [number, number]; play: (w: World) => void; when?: (w: World) => boolean }

/**
 * Who lives where. Meadow: skylarks singing high overhead, a blackbird, a far-off cuckoo, crickets in the grass,
 * frogs and methane bubbles in the swamp pit, the windmill creaking as its sails turn. Canyon: the canyon wren's
 * falling whistle off the rock walls, a red-tailed hawk's scream, cicadas in the heat, tumbleweeds, the timber
 * trestle groaning and quicksand burping in the gorge. Peaks: lake ice singing and booming, ravens, the chairlift
 * clacking over its towers, a cabin fire, cowbells far below at dusk and now and then a distant avalanche.
 */
const LIFE: Record<LayoutId, Record<string, Event>> = {
  meadow: {
    lark: { every: [4, 10], play: w => skylark(w.m, w.sky(0.05)), when: w => w.mood === 'clear' },
    blackbird: { every: [8, 18], play: w => blackbird(w.m, w.sky(0.07)), when: w => w.mood !== 'swamp' || Math.random() < 0.4 },
    cuckoo: { every: [18, 38], play: w => cuckoo(w.m, w.far(0.05)), when: w => w.mood === 'clear' },
    cricket: { every: [0.42, 0.62], play: w => cricket(w.m, w.at(-260 + Math.random() * 520, 0.045), rand(4300, 4900)) },
    frog: { every: [1.2, 4.5], play: w => frog(w.m, w.at(-34, 0.4)), when: w => w.mood === 'swamp' || Math.random() < 0.55 },
    burp: { every: [0.5, 2.4], play: w => swampBubbles(w.m, w.at(-34 + rand(-28, 28), 0.5)) },
    mill: { every: [2.2, 3.4], play: w => creak(w.m, w.m.now, w.at(206, 0.12), 0.4 + w.strength * 0.6), when: w => w.strength > 0.15 },
    thunder: { every: [22, 48], play: w => thunder(w.m, w.far(0.5)), when: w => w.mood === 'swamp' },
  },
  canyon: {
    wren: { every: [11, 24], play: w => canyonWren(w.m, w.at(rand(-380, 380), 0.12)) },
    hawk: { every: [20, 44], play: w => hawk(w.m, w.far(0.08)) },
    weed: { every: [5, 12], play: w => tumbleweed(w.m, w), when: w => w.strength > 0.3 },
    groan: { every: [7, 15], play: w => creak(w.m, w.m.now, w.at(-70, 0.3), 0.5 + w.strength, true) },
    sand: { every: [3, 8], play: w => quicksand(w.m, w.at(rand(-118, -20), 0.35)) },
  },
  peaks: {
    ice: { every: [2.5, 8], play: w => singingIce(w.m, w.at(rand(-238, -162), 0.5)) },
    boom: { every: [14, 30], play: w => iceBoom(w.m, w.at(rand(-230, -170), 0.6)) },
    raven: { every: [15, 32], play: w => raven(w.m, w.sky(0.09)), when: w => w.mood !== 'gale' },
    lift: { every: [2.6, 2.6], play: w => chairlift(w.m, w.at(rand(-20, 230), 0.12)) },
    bells: { every: [12, 26], play: w => cowbells(w.m, w.far(0.05)), when: w => w.mood === 'dusk' },
    slide: { every: [70, 140], play: w => avalanche(w.m, w.far(0.25)) },
  },
};

/** How each map carries wind: overall level, where its body sits, and its own texture on top. */
const AIR: Record<LayoutId, { level: number; body: number; texture: { type: BiquadFilterType; freq: number; q: number; level: number } }> = {
  meadow: { level: 0.8, body: 1, texture: { type: 'highpass', freq: 3200, q: 0.5, level: 0.05 } },
  canyon: { level: 1, body: 1.35, texture: { type: 'highpass', freq: 4800, q: 0.4, level: 0.07 } },
  peaks: { level: 1, body: 0.8, texture: { type: 'highpass', freq: 5600, q: 0.5, level: 0.06 } },
};

/**
 * The air and the life around the fight. Wind is a stereo bed whose upwind side is louder, with gusts that sweep
 * across in the direction it blows and a whistle off ropes and wires whose pitch rises with its speed (an Aeolian
 * tone: about 0.2 × speed ÷ thickness), so you can hear which way it blows and roughly how hard.
 */
export class World {
  readonly m: Mixer;
  readonly mood: Mood;
  strength = 0;
  private dir = 1;
  private readonly map: LayoutId;
  private readonly ear: Ear;
  private readonly sides: { gain: GainNode; band: BiquadFilterNode; low: BiquadFilterNode; base: number }[] = [];
  private readonly whistle: OscillatorNode;
  private readonly whistleLevel: GainNode;
  private readonly texture: GainNode;
  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly next = new Map<string, number>();
  private readonly timer: ReturnType<typeof setInterval>;
  private gustAt = 0;

  constructor(m: Mixer, map: LayoutId, mood: Mood, ear: Ear) {
    this.m = m;
    this.map = map;
    this.mood = mood;
    this.ear = ear;
    const t = m.now;
    for (const pan of [-0.75, 0.75]) {
      const band = m.filter('bandpass', 500, 0.5);
      const low = m.filter('lowpass', 1500);
      const gain = m.ctx.createGain();
      gain.gain.value = 0;
      this.keep(m.noise(t, 1e5, pan > 0)).connect(band).connect(low).connect(gain).connect(m.out('amb', 1, pan, 0.08));
      this.sides.push({ gain, band, low, base: 0 });
    }
    this.whistle = this.keep(m.osc('sine', 500, t, 1e5));
    const vibrato = this.keep(m.osc('sine', 5.5, t, 1e5));
    const depth = m.ctx.createGain();
    depth.gain.value = 6;
    vibrato.connect(depth).connect(this.whistle.frequency);
    this.whistleLevel = m.ctx.createGain();
    this.whistleLevel.gain.value = 0;
    this.whistle.connect(this.whistleLevel).connect(m.out('amb', 1, 0.15, 0.15));
    const air = AIR[map].texture;
    this.texture = m.ctx.createGain();
    this.texture.gain.value = 0;
    this.keep(m.noise(t, 1e5)).connect(m.filter(air.type, air.freq, air.q)).connect(this.texture).connect(m.out('amb', 1));
    if (mood === 'desert') this.cicadas();
    if (map === 'peaks') this.cable();
    this.timer = setInterval(() => this.tick(), 200);
  }

  /** The round's wind, signed: positive blows left to right. */
  wind(w: number): void {
    this.strength = Math.min(1, (Math.abs(w) / 1.4) * (this.mood === 'gale' ? 1.1 : 1));
    this.dir = w < 0 ? -1 : 1;
    const t = this.m.now;
    const s = this.strength;
    const { level, body } = AIR[this.map];
    for (const [i, side] of this.sides.entries()) {
      const upwind = (i === 0) === (this.dir > 0);
      side.base = (0.025 + 0.24 * s ** 1.2) * level * (upwind ? 1.35 : 0.7);
      side.gain.gain.setTargetAtTime(side.base, t, 0.8);
      side.band.frequency.setTargetAtTime((330 + 620 * s) * body, t, 0.8);
      side.low.frequency.setTargetAtTime(900 + 3300 * s, t, 0.8);
    }
    this.whistle.frequency.setTargetAtTime(360 + 900 * s, t, 0.9);
    this.whistleLevel.gain.setTargetAtTime(Math.max(0, s - 0.25) * 0.05 * level, t, 0.9);
    this.texture.gain.setTargetAtTime(AIR[this.map].texture.level * s ** 1.3, t, 0.8);
  }

  stop(): void {
    clearInterval(this.timer);
    const t = this.m.now;
    for (const side of this.sides) side.gain.gain.setTargetAtTime(0, t, 0.3);
    for (const s of this.sources) s.stop(t + 1.5);
  }

  /** A place on the battlefield, at this level. */
  at(x: number, level: number): AudioNode {
    return spot(this.m, 'amb', level, this.ear(x), 0.2);
  }

  /** Somewhere overhead, left or right. */
  sky(level: number): AudioNode {
    return spot(this.m, 'amb', level, { pan: rand(-0.7, 0.7), near: 0.9 }, 0.15);
  }

  /** Far across the valley. */
  far(level: number): AudioNode {
    return spot(this.m, 'amb', level, { pan: rand(-0.8, 0.8), near: 0.35 }, 0.5);
  }

  get windDir(): number {
    return this.dir;
  }

  private keep<T extends AudioScheduledSourceNode>(s: T): T {
    this.sources.push(s);
    return s;
  }

  private tick(): void {
    const t = this.m.now;
    // The air never holds steady: each side wanders around its level, more so in a strong wind, and the whistle
    // in the ropes rises and falls in pitch and strength with each push of air.
    const push = Math.random() * 2 - 1;
    for (const side of this.sides) side.gain.gain.setTargetAtTime(side.base * (1 + 0.4 * this.strength * (Math.random() * 2 - 1)), t, 0.5);
    this.whistle.frequency.setTargetAtTime((360 + 900 * this.strength) * (1 + 0.06 * push * this.strength), t, 0.4);
    this.whistleLevel.gain.setTargetAtTime(Math.max(0, this.strength - 0.25) * 0.05 * AIR[this.map].level * (0.6 + 0.6 * Math.max(0, push)), t, 0.4);
    if (t >= this.gustAt) {
      if (this.gustAt && this.strength > 0.05) this.gust();
      this.gustAt = t + rand(1.5, 4) + (1 - this.strength) * rand(3, 7);
    }
    for (const [name, e] of Object.entries(LIFE[this.map])) {
      const due = this.next.get(name);
      if (due === undefined) {
        this.next.set(name, t + rand(0, e.every[1]));
        continue;
      }
      if (t < due) continue;
      this.next.set(name, t + rand(...e.every));
      if (!e.when || e.when(this)) e.play(this);
    }
  }

  /** A gust: a swell of air that moves across the stereo field the way the wind blows. */
  private gust(): void {
    const m = this.m;
    const t = m.now;
    const s = this.strength;
    const dur = rand(1.6, 3.2) * (1.2 - s * 0.4);
    const panner = m.ctx.createStereoPanner();
    panner.pan.setValueAtTime(-this.dir * 0.85, t);
    panner.pan.linearRampToValueAtTime(this.dir * 0.85, t + dur);
    panner.connect(m.bus.amb);
    const band = m.filter('bandpass', 280, 0.9);
    band.frequency.exponentialRampToValueAtTime((600 + 900 * s) * AIR[this.map].body, t + dur * 0.45);
    band.frequency.exponentialRampToValueAtTime(320, t + dur);
    m.noise(t, dur).connect(band).connect(m.env(t, (0.04 + 0.22 * s) * AIR[this.map].level, dur * 0.45, dur * 0.55)).connect(panner);
    if (this.map === 'peaks' && s > 0.45) {
      const howl = m.filter('bandpass', 520, 9);
      howl.frequency.exponentialRampToValueAtTime(820, t + dur * 0.5);
      howl.frequency.exponentialRampToValueAtTime(480, t + dur);
      m.noise(t, dur).connect(howl).connect(m.env(t, 0.35 * s, dur * 0.5, dur * 0.5)).connect(panner);
    }
  }

  /** Desert cicadas: a shrill buzz swelling and fading in the heat. */
  private cicadas(): void {
    const m = this.m;
    const t = m.now;
    const band = m.filter('bandpass', 5400, 7);
    const buzz = m.ctx.createGain();
    buzz.gain.value = 0.5;
    const rate = this.keep(m.osc('square', 118, t, 1e5));
    const depth = m.ctx.createGain();
    depth.gain.value = 0.5;
    rate.connect(depth).connect(buzz.gain);
    const swell = m.ctx.createGain();
    swell.gain.value = 0.035;
    const tide = this.keep(m.osc('sine', 0.07, t, 1e5));
    const tideDepth = m.ctx.createGain();
    tideDepth.gain.value = 0.03;
    tide.connect(tideDepth).connect(swell.gain);
    this.keep(m.noise(t, 1e5)).connect(band).connect(buzz).connect(swell).connect(m.out('amb', 1, 0.3, 0.1));
  }

  /** The chairlift's haul cable humming on its sheaves. */
  private cable(): void {
    const m = this.m;
    const t = m.now;
    const hum = m.out('amb', 0.008, 0.25);
    for (const f of [92, 138, 184]) this.keep(m.osc('sine', f, t, 1e5)).connect(hum);
  }
}

/* ------------------------------------------------------------------ birds and beasts */

/** A skylark high overhead: a long, fast warble of chirps. */
function skylark(m: Mixer, to: AudioNode): void {
  const t = m.now;
  const notes = 14 + Math.floor(Math.random() * 18);
  const osc = m.osc('sine', 3500, t, notes * 0.09 + 0.2);
  const gain = m.ctx.createGain();
  gain.gain.value = 0;
  osc.connect(gain).connect(to);
  let at = t;
  for (let i = 0; i < notes; i++) {
    const dur = rand(0.03, 0.08);
    const f = rand(2800, 5400);
    osc.frequency.setValueAtTime(f, at);
    osc.frequency.linearRampToValueAtTime(f * rand(0.8, 1.3), at + dur);
    gain.gain.setTargetAtTime(rand(0.4, 1), at, 0.004);
    gain.gain.setTargetAtTime(0, at + dur * 0.7, 0.006);
    at += dur + rand(0.005, 0.03);
  }
}

/** A blackbird's fluting phrase: a few rich whistled notes with slides. */
function blackbird(m: Mixer, to: AudioNode): void {
  let at = m.now;
  for (let i = 0, n = 4 + Math.floor(Math.random() * 4); i < n; i++) {
    const dur = rand(0.09, 0.22);
    const f = rand(1400, 3100);
    glide(m, at, to, { f0: f, f1: f * rand(0.85, 1.2), peak: rand(0.5, 1), attack: 0.015, release: dur });
    glide(m, at, to, { f0: f * 2, f1: f * 2.2, peak: 0.08, attack: 0.015, release: dur * 0.8 });
    at += dur + rand(0.02, 0.09);
  }
}

/** A cuckoo far off: two falling notes, called two or three times. */
function cuckoo(m: Mixer, to: AudioNode): void {
  const t = m.now;
  const soft = m.filter('lowpass', 1800);
  soft.connect(to);
  for (let i = 0, n = 2 + Math.floor(Math.random() * 2); i < n; i++) {
    const at = t + i * 0.85;
    glide(m, at, soft, { wave: 'triangle', f0: 700, f1: 690, peak: 1, attack: 0.03, release: 0.18 });
    glide(m, at + 0.26, soft, { wave: 'triangle', f0: 585, f1: 570, peak: 0.9, attack: 0.03, release: 0.28 });
  }
}

/** A field cricket's chirp: three quick pulses of a pure tone. */
function cricket(m: Mixer, to: AudioNode, freq: number): void {
  const t = m.now;
  for (let i = 0; i < 3; i++) glide(m, t + i * 0.034, to, { f0: freq, peak: 1, attack: 0.003, release: 0.016 });
}

/** A frog's croak: a buzz of glottal pulses through its throat's two resonances, ribbit-ribbit. */
function frog(m: Mixer, to: AudioNode): void {
  const t = m.now;
  const pitch = rand(28, 40);
  for (let i = 0, n = 1 + Math.floor(Math.random() * 3); i < n; i++) {
    const at = t + i * rand(0.18, 0.3);
    const osc = m.osc('square', pitch, at, 0.16);
    osc.frequency.linearRampToValueAtTime(pitch * 1.25, at + 0.14);
    const env = m.env(at, 0.9, 0.02, 0.12);
    for (const [f, q] of [[620, 5], [1450, 4]] as const) osc.connect(m.filter('bandpass', f * rand(0.9, 1.1), q)).connect(env);
    env.connect(to);
  }
}

/** Gas working up through swamp mud: small plinks and the odd deep blorp. */
function swampBubbles(m: Mixer, to: AudioNode): void {
  const t = m.now;
  for (let i = 0, n = 1 + Math.floor(Math.random() * 3); i < n; i++) bubble(m, t + i * rand(0.05, 0.2), to, rand(220, 640), rand(0.3, 0.7));
  if (Math.random() < 0.25) {
    bubble(m, t + 0.1, to, rand(80, 120), 0.9);
    hiss(m, t + 0.1, to, { type: 'lowpass', freq: 300, peak: 0.4, attack: 0.01, release: 0.12, brown: true });
  }
}

/** Thunder rolling in from far away over the swamp. */
function thunder(m: Mixer, to: AudioNode): void {
  const t = m.now;
  hiss(m, t, to, { type: 'lowpass', freq: 140, peak: 1, attack: 0.5, release: 3.8, brown: true });
  hiss(m, t + 0.2, to, { type: 'lowpass', freq: 600, peak: 0.25, attack: 0.08, release: 1.2 });
}

/** The canyon wren: a cascade of sweet whistles falling down the scale, each slurring up at its start. */
function canyonWren(m: Mixer, to: AudioNode): void {
  let at = m.now;
  let f = rand(4600, 5600);
  const notes = 9 + Math.floor(Math.random() * 5);
  for (let i = 0; i < notes; i++) {
    const dur = 0.05 + 0.04 * (i / notes) ** 2;
    glide(m, at, to, { f0: f * 0.9, f1: f * 1.04, peak: 0.6 + 0.4 * Math.sin((i / notes) * Math.PI), attack: 0.006, release: dur });
    at += dur + 0.035 + 0.04 * (i / notes);
    f *= rand(0.91, 0.95);
  }
  for (let i = 0; i < 2; i++) {
    glide(m, at, to, { wave: 'sawtooth', f0: 2100, f1: 1700, peak: 0.12, attack: 0.008, release: 0.09 });
    at += 0.16;
  }
}

/** A red-tailed hawk's harsh, falling scream: "kee-eeeer". */
function hawk(m: Mixer, to: AudioNode): void {
  const t = m.now;
  const throat = m.filter('bandpass', 2300, 1.6);
  throat.connect(to);
  const osc = m.osc('sawtooth', 2700, t, 1.3);
  osc.frequency.exponentialRampToValueAtTime(1850, t + 1.2);
  const rough = m.osc('sine', 55, t, 1.3);
  const depth = m.ctx.createGain();
  depth.gain.value = 0.4;
  const env = m.env(t, 0.8, 0.12, 0.95);
  rough.connect(depth).connect(env.gain);
  osc.connect(env).connect(throat);
}

let weedBuffer: AudioBuffer | null = null;
/** A tumbleweed bounding past: a dry, brittle rustle crossing the way the wind blows. */
function tumbleweed(m: Mixer, w: World): void {
  const t = m.now;
  const buffer = weedBuffer ??= bake(m, 2.5, (d, r) => grains(d, r, 160, { from: 0, to: 2.4, tone: 0.85, len: [0.002, 0.01], level: [0.03, 0.12] }));
  const panner = m.ctx.createStereoPanner();
  panner.pan.setValueAtTime(-w.windDir * 0.9, t);
  panner.pan.linearRampToValueAtTime(w.windDir * 0.9, t + 2.4);
  panner.connect(m.bus.amb);
  const level = m.env(t, 0.5 * w.strength, 0.5, 1.9);
  level.connect(panner);
  play(m, buffer, t, level);
}

/** Quicksand in the gorge: slow, thick gloops. */
function quicksand(m: Mixer, to: AudioNode): void {
  const t = m.now;
  bubble(m, t, to, rand(60, 110), 0.7);
  hiss(m, t, to, { type: 'lowpass', freq: 260, q: 2, peak: 0.3, attack: 0.03, release: 0.25, brown: true });
}

/** Lake ice singing: one to three of its laser-like pews as it shifts and cracks. */
function singingIce(m: Mixer, to: AudioNode): void {
  const t = m.now;
  for (let i = 0, n = 1 + Math.floor(Math.random() * 3); i < n; i++) pew(m, t + i * rand(0.07, 0.22), to, rand(0.5, 1));
}

/** The ice sheet booming as it settles: a deep thump that rings down in pitch. */
function iceBoom(m: Mixer, to: AudioNode): void {
  const t = m.now;
  glide(m, t, to, { f0: 58, f1: 34, peak: 0.8, attack: 0.004, release: 0.5 });
  glide(m, t, to, { f0: 190, f1: 120, peak: 0.3, attack: 0.004, release: 1.5 });
  hiss(m, t, to, { type: 'lowpass', freq: 240, peak: 0.4, attack: 0.002, release: 0.2 });
  pew(m, t + 0.03, to, 0.5);
}

/** A raven's gravelly "kraa", twice or three times. */
function raven(m: Mixer, to: AudioNode): void {
  const t = m.now;
  for (let i = 0, n = 2 + Math.floor(Math.random() * 2); i < n; i++) {
    const at = t + i * rand(0.38, 0.5);
    const osc = m.osc('sawtooth', rand(460, 520), at, 0.3);
    osc.frequency.linearRampToValueAtTime(rand(400, 440), at + 0.28);
    const env = m.env(at, 0.9, 0.02, 0.24);
    const rough = m.osc('sine', 62, at, 0.3);
    const depth = m.ctx.createGain();
    depth.gain.value = 0.45;
    rough.connect(depth).connect(env.gain);
    for (const [f, q] of [[1150, 2], [2500, 3]] as const) osc.connect(m.filter('bandpass', f, q)).connect(env);
    env.connect(to);
  }
}

/** A chair rolling over a lift tower's sheaves: clack-clack. */
function chairlift(m: Mixer, to: AudioNode): void {
  const t = m.now;
  ring(m, t, to, [[620, 0.5, 0.06], [1450, 0.3, 0.04]], rand(0.95, 1.05));
  ring(m, t + 0.13, to, [[600, 0.4, 0.06], [1400, 0.25, 0.04]], rand(0.95, 1.05));
}

/** Cowbells drifting up from a valley pasture at dusk. */
function cowbells(m: Mixer, to: AudioNode): void {
  const t = m.now;
  for (let i = 0, n = 3 + Math.floor(Math.random() * 4); i < n; i++) {
    ring(m, t + i * rand(0.25, 0.6), to, [[680, 0.5, 0.5], [1530, 0.3, 0.35], [2410, 0.2, 0.25]], rand(0.94, 1.06));
  }
}

/** A distant avalanche: a long low roar building and dying away. */
function avalanche(m: Mixer, to: AudioNode): void {
  const t = m.now;
  hiss(m, t, to, { type: 'lowpass', freq: 110, peak: 1, attack: 1.6, release: 4.5, brown: true });
  hiss(m, t + 0.8, to, { type: 'lowpass', freq: 700, peak: 0.15, attack: 1, release: 3 });
}
