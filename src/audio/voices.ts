import type { BusName, Mixer } from './mixer.ts';

/** Where a sound comes from: left to right, and how close (1 on screen, falling off beyond its edges). */
export interface Place { pan: number; near: number }
export const HERE: Place = { pan: 0, near: 1 };

/** What a shell lands in, which decides what flies up after the bang. */
export type Surface = 'dirt' | 'sand' | 'snow' | 'rock' | 'wood' | 'ice';
export type Water = 'swamp' | 'quicksand' | 'lake';

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** Output for a sound at a place: farther away is quieter and duller. */
export function spot(m: Mixer, bus: BusName, level: number, p: Place, wet = 0): AudioNode {
  const out = m.out(bus, level * p.near, p.pan, wet);
  if (p.near > 0.97) return out;
  const dull = m.filter('lowpass', 700 + 17000 * p.near * p.near);
  dull.connect(out);
  return dull;
}

/** Filtered noise with an envelope. */
export function hiss(m: Mixer, at: number, to: AudioNode, o: { type: BiquadFilterType; freq: number; q?: number; peak: number; attack: number; release: number; hold?: number; brown?: boolean; sweep?: number }): void {
  const f = m.filter(o.type, o.freq, o.q);
  if (o.sweep) f.frequency.exponentialRampToValueAtTime(o.sweep, at + o.attack + (o.hold ?? 0) + o.release);
  m.noise(at, o.attack + (o.hold ?? 0) + o.release, o.brown).connect(f).connect(m.env(at, o.peak, o.attack, o.release, o.hold)).connect(to);
}

/** An oscillator gliding from f0 to f1 with an envelope. */
export function glide(m: Mixer, at: number, to: AudioNode, o: { wave?: OscillatorType; f0: number; f1?: number; peak: number; attack: number; release: number; hold?: number }): OscillatorNode {
  const dur = o.attack + (o.hold ?? 0) + o.release;
  const osc = m.osc(o.wave ?? 'sine', o.f0, at, dur);
  if (o.f1 && o.f1 !== o.f0) osc.frequency.exponentialRampToValueAtTime(o.f1, at + dur);
  osc.connect(m.env(at, o.peak, o.attack, o.release, o.hold)).connect(to);
  return osc;
}

/** Struck metal or wood: inharmonic partials [Hz, level, decay s] ringing down together. */
export function ring(m: Mixer, at: number, to: AudioNode, partials: [number, number, number][], detune = 1): void {
  for (const [f, level, decay] of partials) glide(m, at, to, { f0: f * detune, peak: level, attack: 0.002, release: decay });
}

/** A tiny bubble: a sine that rises in pitch as it shrinks (the Minnaert resonance). */
export function bubble(m: Mixer, at: number, to: AudioNode, freq: number, level: number): void {
  const dur = 0.03 + 6 / freq;
  glide(m, at, to, { f0: freq, f1: freq * 1.7, peak: level, attack: 0.002, release: dur });
}

/** A sound rendered sample by sample, for grainy textures too busy to build from nodes. */
export function bake(m: Mixer, seconds: number, fill: (data: Float32Array, rate: number) => void): AudioBuffer {
  const rate = m.ctx.sampleRate;
  const buffer = m.ctx.createBuffer(1, Math.ceil(seconds * rate), rate);
  fill(buffer.getChannelData(0), rate);
  return buffer;
}

/** Scatters short grains: each a burst of filtered noise with its own pitch, level and length. */
export function grains(data: Float32Array, rate: number, count: number, o: { from: number; to: number; tone: number; len: [number, number]; level: [number, number]; ring?: number }): void {
  for (let g = 0; g < count; g++) {
    const t = rand(o.from, o.to) ** 1.6 / o.to ** 0.6;
    const start = Math.floor(t * rate);
    const len = Math.floor(rand(o.len[0], o.len[1]) * rate);
    const level = rand(o.level[0], o.level[1]) * (1 - (t - o.from) / (o.to - o.from) * 0.6);
    const k = Math.min(0.95, o.tone * rand(0.6, 1.4));
    const freq = o.ring ? o.ring * rand(0.7, 1.4) : 0;
    let lp = 0;
    for (let i = 0; i < len && start + i < data.length; i++) {
      lp += k * ((Math.random() * 2 - 1) - lp);
      const tone = freq ? Math.sin((2 * Math.PI * freq * i) / rate) * 0.6 : 0;
      data[start + i]! += (lp + tone) * level * Math.exp((-5 * i) / len);
    }
  }
}

export function play(m: Mixer, buffer: AudioBuffer, at: number, to: AudioNode, rate = 1): AudioBufferSourceNode {
  const src = m.ctx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = rate;
  src.connect(to);
  src.start(at);
  return src;
}

/* ------------------------------------------------------------------ impacts */

/** Ice answering a hit or a crack: the frozen-lake "pew", high notes arriving first as the wave spreads. */
export function pew(m: Mixer, at: number, to: AudioNode, level: number): void {
  const f0 = rand(4200, 6800);
  glide(m, at, to, { f0, f1: f0 * rand(0.06, 0.12), peak: level * 0.22, attack: 0.002, release: rand(0.08, 0.16) });
  glide(m, at, to, { f0: f0 * 1.5, f1: f0 * 0.15, peak: level * 0.06, attack: 0.002, release: 0.1 });
}

const WATER: Record<Water, { plunge: number; spray: number; bubbles: [number, number]; gloop: boolean }> = {
  swamp: { plunge: 180, spray: 0.35, bubbles: [160, 480], gloop: true },
  quicksand: { plunge: 120, spray: 0, bubbles: [70, 200], gloop: true },
  lake: { plunge: 230, spray: 0.55, bubbles: [300, 900], gloop: false },
};

/** Something going under: the plunge, spray (none in quicksand), then bubbles; icy water also tinkles with shards. */
export function splash(m: Mixer, kind: Water, size: number, p: Place): void {
  const t = m.now;
  const w = WATER[kind];
  const out = spot(m, 'sfx', 0.9, p, 0.45);
  glide(m, t, out, { f0: w.plunge, f1: w.plunge * 0.4, peak: 0.7 * size, attack: 0.004, release: 0.3 });
  if (w.spray) hiss(m, t, out, { type: 'bandpass', freq: 2600, q: 0.5, peak: w.spray * size, attack: 0.01, release: 0.75 });
  if (w.gloop) hiss(m, t + 0.02, out, { type: 'lowpass', freq: 380, q: 2, peak: 0.45 * size, attack: 0.03, release: 0.6, brown: true });
  for (let i = 0; i < 6 + size * 8; i++) bubble(m, t + rand(0.08, 1.2), out, rand(...w.bubbles), rand(0.04, 0.12));
  if (kind === 'lake') for (let i = 0; i < 5; i++) ring(m, t + rand(0.05, 0.5), out, [[rand(3000, 5200), 0.05, 0.08]]);
}

/** Armour struck: a heavy inharmonic clang. */
export function struck(m: Mixer, p: Place): void {
  const out = spot(m, 'sfx', 0.7, p, 0.4);
  ring(m, m.now, out, [[420, 0.4, 0.5], [1090, 0.3, 0.35], [1870, 0.2, 0.25], [2760, 0.14, 0.18]], rand(0.94, 1.06));
}

const splinterCache = new Map<'wood' | 'ice', AudioBuffer>();
/** Splinters of wood, or shards of ice, raining down from a broken deck piece. */
function splinters(m: Mixer, kind: 'wood' | 'ice'): AudioBuffer {
  let buffer = splinterCache.get(kind);
  if (!buffer) splinterCache.set(kind, buffer = bake(m, 1, (d, r) => grains(d, r, 26, { from: 0.02, to: 0.9, tone: 0.6, len: [0.006, 0.03], level: [0.06, 0.2], ring: kind === 'ice' ? 3600 : 1100 })));
  return buffer;
}

/** A deck piece giving way: rope-bridge plank, trestle tie (with its rail), or an ice slab. */
export function breakDeck(m: Mixer, deck: Deck, p: Place): void {
  const t = m.now;
  const out = spot(m, 'sfx', 0.8, p, 0.5);
  if (deck === 'ice') {
    hiss(m, t, out, { type: 'highpass', freq: 2400, peak: 0.6, attack: 0.001, release: 0.08 });
    pew(m, t + 0.01, out, 1);
    pew(m, t + 0.09, out, 0.6);
  } else {
    hiss(m, t, out, { type: 'bandpass', freq: 1400, q: 1.2, peak: 0.7, attack: 0.001, release: 0.06 });
    ring(m, t, out, deck === 'trestle' ? [[520, 0.3, 0.1], [1180, 0.2, 0.06], [2140, 0.15, 0.25], [3400, 0.08, 0.2]] : [[340, 0.35, 0.12], [790, 0.2, 0.08], [1320, 0.12, 0.05]]);
  }
  play(m, splinters(m, deck === 'ice' ? 'ice' : 'wood'), t + 0.02, spot(m, 'sfx', 0.5, p));
  setTimeout(() => splash(m, deck === 'ice' ? 'lake' : deck === 'trestle' ? 'quicksand' : 'swamp', 0.4, p), 650);
}

export type Deck = 'rope' | 'trestle' | 'ice';

/** A wheel rolling onto the next deck piece: a hollow plank thunk, a trestle tie's clack and rail, or a knock on ice. */
export function knock(m: Mixer, deck: Deck, weight: number, p: Place): void {
  const t = m.now;
  const out = spot(m, 'sfx', 0.32 * weight, p, 0.15);
  const d = rand(0.92, 1.08);
  if (deck === 'rope') {
    ring(m, t, out, [[150, 0.5, 0.09], [410, 0.3, 0.06], [880, 0.12, 0.03]], d);
    if (Math.random() < 0.35) creak(m, t + rand(0.05, 0.2), out, rand(0.2, 0.4));
  } else if (deck === 'trestle') {
    ring(m, t, out, [[230, 0.45, 0.06], [620, 0.3, 0.04], [2150, 0.12, 0.2]], d);
  } else {
    ring(m, t, out, [[380, 0.55, 0.06], [1450, 0.3, 0.05]], d);
    hiss(m, t, out, { type: 'bandpass', freq: 520, q: 1.5, peak: 0.45, attack: 0.04, release: 0.3 });
    if (Math.random() < 0.3) pew(m, t + rand(0.02, 0.2), out, 0.4);
  }
}

/** Wood or rope under strain: a stick-slip squeal, the rapid catch-and-release of fibres rubbing. */
export function creak(m: Mixer, at: number, to: AudioNode, level: number, low = false): void {
  const dur = rand(0.25, 0.6);
  const osc = m.osc('sawtooth', low ? rand(48, 75) : rand(95, 160), at, dur);
  osc.frequency.linearRampToValueAtTime((low ? 60 : 130) * rand(0.8, 1.3), at + dur);
  const band = m.filter('bandpass', low ? 420 : rand(700, 1100), 3);
  osc.connect(band).connect(m.env(at, level * 0.5, dur * 0.4, dur * 0.6)).connect(to);
}

/* ------------------------------------------------------------------ pickups and moments */

/** A supply crate floating down: the canopy fluttering, then the crate thumping onto the ground. */
export function parachute(m: Mixer, p: Place): void {
  const t = m.now;
  const out = spot(m, 'sfx', 0.35, p, 0.2);
  const flap = m.osc('square', 7, t, 1.3);
  const depth = m.ctx.createGain();
  depth.gain.value = 0.5;
  const band = m.filter('bandpass', 750, 0.8);
  const level = m.env(t, 0.5, 0.3, 1.0);
  flap.connect(depth).connect(level.gain);
  m.noise(t, 1.3).connect(band).connect(level).connect(out);
  hiss(m, t + 1.3, out, { type: 'lowpass', freq: 300, peak: 0.9, attack: 0.004, release: 0.18 });
  ring(m, t + 1.3, out, [[180, 0.5, 0.1], [420, 0.25, 0.06]]);
}

/** Picking up a crate, by what is inside. */
export function pickup(m: Mixer, kind: 'repair' | 'shield' | 'fuel' | 'ammo', p: Place): void {
  const t = m.now;
  const out = spot(m, 'sfx', 0.5, p, 0.3);
  if (kind === 'repair') {
    for (let i = 0; i < 6; i++) hiss(m, t + i * 0.045, out, { type: 'highpass', freq: 4200, peak: 0.25, attack: 0.001, release: 0.015 });
    [1320, 1760].forEach((f, i) => glide(m, t + 0.3 + i * 0.09, out, { f0: f, peak: 0.12, attack: 0.004, release: 0.35 }));
  }
  if (kind === 'shield') shimmer(m, t, out);
  if (kind === 'fuel') {
    [150, 128, 110].forEach((f, i) => bubble(m, t + i * 0.12, out, f, 0.35));
    ring(m, t + 0.4, out, [[620, 0.12, 0.2], [1480, 0.08, 0.15]]);
  }
  if (kind === 'ammo') {
    ring(m, t, out, [[520, 0.3, 0.25], [1240, 0.2, 0.18]]);
    for (let i = 0; i < 5; i++) ring(m, t + 0.12 + i * 0.05, out, [[rand(2800, 3600), 0.06, 0.05]]);
  }
}

/** An energy shield humming up around a tank. */
export function shimmer(m: Mixer, at: number, to: AudioNode): void {
  glide(m, at, to, { f0: 150, f1: 330, peak: 0.4, attack: 0.18, release: 0.5 });
  glide(m, at, to, { f0: 152, f1: 335, peak: 0.3, attack: 0.18, release: 0.5 });
  hiss(m, at + 0.1, to, { type: 'highpass', freq: 6500, peak: 0.14, attack: 0.15, release: 0.4 });
}

/** The boss dazed: a bonk on the turret and cartoon birds circling its head. */
export function dazed(m: Mixer, p: Place): void {
  const t = m.now;
  ring(m, t, spot(m, 'sfx', 0.5, p, 0.3), [[720, 0.3, 0.25], [1530, 0.2, 0.2]]);
  for (let i = 0; i < 5; i++) {
    glide(m, t + 0.2 + i * 0.16, spot(m, 'sfx', 0.25, { pan: p.pan + (i % 2 ? 0.25 : -0.25), near: p.near }), { f0: 3200, f1: 4300, peak: 0.2, attack: 0.005, release: 0.08 });
  }
}

/** Gone under: a sunk tank gurgles and groans as it settles; a dropped one falls first. */
export function fate(m: Mixer, how: 'sank' | 'fell', water: Water, p: Place): void {
  const t = m.now;
  const delay = how === 'fell' ? 0.5 : 0;
  if (how === 'fell') hiss(m, t, spot(m, 'sfx', 0.4, p), { type: 'bandpass', freq: 1200, sweep: 300, peak: 0.5, attack: 0.1, release: 0.4 });
  setTimeout(() => {
    splash(m, water, 1.3, p);
    const out = spot(m, 'sfx', 0.6, p, 0.3);
    for (let i = 0; i < 14; i++) bubble(m, m.now + 0.3 + rand(0, 1.6), out, rand(90, 260), rand(0.1, 0.25));
    glide(m, m.now + 0.2, out, { wave: 'sawtooth', f0: 72, f1: 38, peak: 0.12, attack: 0.3, release: 1.2 });
  }, delay * 1000);
}

/** Running into the end of the drive: a dull hull thud and gear rattling. */
export function bump(m: Mixer, p: Place): void {
  const t = m.now;
  const out = spot(m, 'sfx', 0.45, p, 0.2);
  glide(m, t, out, { f0: 95, f1: 55, peak: 0.8, attack: 0.002, release: 0.16 });
  ring(m, t + 0.01, out, [[780, 0.12, 0.08], [1650, 0.08, 0.06]]);
}

/* ------------------------------------------------------------------ interface */

/** The radio clicking open for a new round. */
export function squelch(m: Mixer): void {
  const t = m.now;
  const out = m.out('ui', 0.9);
  hiss(m, t, out, { type: 'bandpass', freq: 2200, q: 2, peak: 0.35, attack: 0.002, release: 0.09 });
  glide(m, t, out, { f0: 1800, peak: 0.15, attack: 0.001, release: 0.012 });
}

/** The boss's warning over the radio: two beeps through a tinny speaker, under static. */
export function alarm(m: Mixer): void {
  const t = m.now;
  const radio = m.filter('bandpass', 1500, 1.1);
  radio.connect(m.out('ui', 1));
  [0, 0.2].forEach(at => glide(m, t + at, radio, { wave: 'square', f0: 880, f1: 860, peak: 0.45, attack: 0.005, release: 0.12, hold: 0.04 }));
  hiss(m, t, radio, { type: 'bandpass', freq: 3000, q: 0.8, peak: 0.08, attack: 0.02, release: 0.45 });
}

/** Racking a different round: a slide and a latch. */
export function rack(m: Mixer): void {
  const t = m.now;
  const out = m.out('ui', 0.5);
  hiss(m, t, out, { type: 'highpass', freq: 2600, peak: 0.35, attack: 0.001, release: 0.02 });
  hiss(m, t + 0.03, out, { type: 'bandpass', freq: 1400, q: 1, peak: 0.15, attack: 0.02, release: 0.05 });
  ring(m, t + 0.09, out, [[2400, 0.18, 0.05], [3600, 0.08, 0.03]]);
}

/** The sling stretching past another tenth of power: a ratchet tooth. */
export function ratchet(m: Mixer, power: number): void {
  const t = m.now;
  const out = m.out('ui', 0.6);
  hiss(m, t, out, { type: 'highpass', freq: 3500, peak: 0.3, attack: 0.001, release: 0.008 });
  glide(m, t, out, { wave: 'triangle', f0: 420 + power * 9, peak: 0.12, attack: 0.001, release: 0.03 });
}

/** Coins: one clink spent from the chest, a cascade arriving in the bank. */
export function coins(m: Mixer, count: number): void {
  const t = m.now;
  const out = m.out('ui', 0.4);
  for (let i = 0; i < count; i++) {
    const at = t + i * (count > 2 ? 0.055 : 0.07);
    const f = (count > 2 ? 2400 + i * 140 : 2637) * rand(0.98, 1.02);
    ring(m, at, out, [[f, 0.22, 0.22], [f * 1.5, 0.12, 0.16], [f * 2.7, 0.05, 0.1]]);
  }
}

/** A brass chord: detuned saws per note through a lowpass that opens on the attack, like a section of horns. */
function horns(m: Mixer, at: number, to: AudioNode, notes: number[], dur: number, level: number, open: number): void {
  for (const f of notes) {
    for (const d of [0.995, 1, 1.006]) {
      const osc = m.osc('sawtooth', f * d, at, dur + 0.4);
      const lp = m.filter('lowpass', 500, 1.2);
      lp.frequency.setValueAtTime(500, at);
      lp.frequency.exponentialRampToValueAtTime(open, at + 0.08);
      lp.frequency.exponentialRampToValueAtTime(open * 0.45, at + dur);
      osc.connect(lp).connect(m.env(at, level, 0.04, 0.35, dur - 0.04)).connect(to);
    }
  }
}

/** A snare roll swelling into a hit. */
function roll(m: Mixer, at: number, to: AudioNode, dur: number, from: number, rise: boolean): void {
  for (let i = 0, n = Math.floor(dur * 18); i < n; i++) {
    const k = rise ? i / n : 1 - i / n;
    hiss(m, at + i / 18, to, { type: 'bandpass', freq: 2600, q: 0.8, peak: from * (0.3 + 0.7 * k), attack: 0.001, release: 0.06 });
  }
}

const NOTE = (n: number) => 261.63 * 2 ** (n / 12);

/** Victory: a snare roll into a rising horn call over a cymbal and timpani. */
export function victory(m: Mixer): void {
  const t = m.now;
  const out = m.out('ui', 0.7, 0, 0.4);
  roll(m, t, out, 0.7, 0.25, true);
  const triad = (root: number) => [NOTE(root), NOTE(root + 4), NOTE(root + 7)];
  horns(m, t + 0.72, out, triad(7), 0.16, 0.05, 2600);
  horns(m, t + 0.92, out, triad(7), 0.16, 0.05, 2600);
  horns(m, t + 1.12, out, [...triad(12), NOTE(0)], 1.5, 0.06, 3200);
  hiss(m, t + 1.12, out, { type: 'highpass', freq: 6000, peak: 0.25, attack: 0.01, release: 1.8 });
  glide(m, t + 1.12, out, { f0: 98, f1: 92, peak: 0.6, attack: 0.005, release: 1.2 });
}

/** Defeat: a fading timpani roll under a falling minor horn line. */
export function defeat(m: Mixer): void {
  const t = m.now;
  const out = m.out('ui', 1, 0, 0.4);
  for (let i = 0; i < 20; i++) glide(m, t + i / 14, out, { f0: 88, f1: 80, peak: 0.35 * (1 - i / 20), attack: 0.004, release: 0.18 });
  [[0, 3, 7], [-2, 2, 5], [-4, 0, 3], [-5, -1, 2]].forEach((chord, i) => {
    horns(m, t + 0.2 + i * 0.42, out, chord.map(n => NOTE(n - 12)), i === 3 ? 1.6 : 0.38, 0.075, 1100);
  });
}

/** The till: a bell and coins for a purchase. */
export function till(m: Mixer): void {
  const t = m.now;
  ring(m, t, m.out('ui', 0.5), [[1568, 0.2, 0.6], [3136, 0.1, 0.4], [4700, 0.05, 0.3]]);
  coins(m, 6);
}
