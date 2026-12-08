import type { WeaponId } from '../engine/rules.ts';
import { PACE } from '../render/pace.ts';
import type { Source } from '../render/pyro.ts';
import type { Mixer } from './mixer.ts';
import { bake, glide, hiss, play, ring, spot, type Place, type Surface } from './voices.ts';

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** Wobbles a level up and down at random, smoothly, the way a fire, a crowd or thunder never holds still. */
function flutter(param: AudioParam, at: number, dur: number, base: number, depth: number, rate: number): void {
  const n = Math.max(2, Math.round(dur * rate));
  const curve = new Float32Array(n);
  let v = 0;
  for (let i = 0; i < n; i++) {
    v += (Math.random() * 2 - 1 - v) * 0.5;
    const env = Math.max(0, Math.sin((Math.PI * i) / (n - 1))) ** 0.6;
    curve[i] = Math.max(0, base * env * (1 + depth * v));
  }
  param.setValueCurveAtTime(curve, at, dur);
}

/** Noise through a filter whose level follows a wobbling curve. */
function roar(m: Mixer, at: number, to: AudioNode, o: { type: BiquadFilterType; freq: number; q?: number; level: number; dur: number; depth: number; rate: number; brown?: boolean; sweep?: number }): void {
  const f = m.filter(o.type, o.freq, o.q);
  if (o.sweep) f.frequency.exponentialRampToValueAtTime(o.sweep, at + o.dur);
  const g = m.ctx.createGain();
  g.gain.value = 0;
  flutter(g.gain, at, o.dur, o.level, o.depth, o.rate);
  m.noise(at, o.dur + 0.05, o.brown).connect(f).connect(g).connect(to);
}

let crackle: AudioBuffer | null = null;
/** Embers crackling as they fall: soft pops, thick at first and thinning out, never two alike. */
function crackleBuffer(m: Mixer): AudioBuffer {
  return crackle ??= bake(m, 1.3, (d, rate) => {
    for (let t = 0.02; t < 1.15;) {
      t += rand(0.003, 0.011) * (1 + t * 2);
      const start = Math.floor(t * rate);
      const len = Math.floor(rand(0.0015, 0.005) * rate);
      const level = rand(0.05, 0.32) * (1 - t / 1.2) ** 2;
      const k = rand(0.25, 0.6);
      let lp = 0;
      for (let i = 0; i < len && start + i < d.length; i++) {
        lp += k * ((Math.random() * 2 - 1) - lp);
        d[start + i]! += lp * level * Math.exp((-4 * i) / len);
      }
    }
  });
}

/** Electricity: a buzzing, spitting band of noise that never settles. */
function zap(m: Mixer, at: number, to: AudioNode, level: number, dur: number): void {
  roar(m, at, to, { type: 'bandpass', freq: 3200, q: 0.9, level, dur, depth: 1.5, rate: 70 });
  roar(m, at, to, { type: 'bandpass', freq: 160, q: 6, level: level * 1.6, dur, depth: 1.2, rate: 40, brown: true });
}

/** A soft burst of powder: air pushed out of a paper shell, no bang in it. */
function poof(m: Mixer, at: number, to: AudioNode, level: number): void {
  hiss(m, at, to, { type: 'lowpass', freq: 1100, sweep: 260, peak: level, attack: 0.006, release: 0.45 });
  hiss(m, at, to, { type: 'bandpass', freq: 1900, q: 1.1, peak: level * 0.45, attack: 0.001, release: 0.035 });
}

/* ------------------------------------------------------------------ launch */

/** The shot leaving the gun: a deep thump from the barrel, the blast of gas, and the round tearing away. */
export function launch(m: Mixer, weapon: WeaponId, p: Place): void {
  const t = m.now;
  const big = weapon === 'mega' ? 1.7 : weapon === 'skipper' || weapon === 'splitter' ? 0.75 : 1;
  const out = spot(m, 'sfx', 0.6, p, 0.55);
  hiss(m, t, out, { type: 'lowpass', freq: 520, peak: 1.1 * big, attack: 0.003, release: 0.32 * big, brown: true });
  hiss(m, t, out, { type: 'bandpass', freq: 1100, q: 0.6, peak: 0.55, attack: 0.002, release: 0.11 * big });
  glide(m, t, out, { f0: 72, f1: 30, peak: 0.85 * big, attack: 0.004, release: 0.34 * big });
  hiss(m, t + 0.03, out, { type: 'bandpass', freq: 700, q: 0.9, sweep: 2600, peak: 0.28 * big, attack: 0.04, release: 0.42 });
  if (weapon === 'skipper') zap(m, t, out, 0.3, 0.22);
  if (weapon === 'digger') roar(m, t + 0.04, out, { type: 'bandpass', freq: 420, q: 3, level: 0.22, dur: 0.6, depth: 0.9, rate: 60, brown: true });
  if (weapon === 'splitter') poof(m, t + 0.02, out, 0.6);
  if (weapon === 'mega') hiss(m, t + 0.02, out, { type: 'lowpass', freq: 140, peak: 0.7, attack: 0.05, release: 1.4, brown: true });
}

/* ------------------------------------------------------------------ flight */

/**
 * A round in the air: air rushing past it, rising and falling with its speed, and as it drops a falling-bomb shriek
 * made from a narrow band of that rush rather than a pure tone, so it sounds like air and not a beep. The drill
 * whirrs as it spins and the ball of lightning hums.
 */
export class Rush {
  private readonly m: Mixer;
  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly band: BiquadFilterNode;
  private readonly shriek: BiquadFilterNode;
  private readonly body: GainNode;
  private readonly cry: GainNode;
  private readonly panner: StereoPannerNode;
  private readonly weapon: WeaponId;

  constructor(m: Mixer, weapon: WeaponId) {
    this.m = m;
    this.weapon = weapon;
    const t = m.now;
    this.panner = m.ctx.createStereoPanner();
    this.panner.connect(m.bus.sfx);
    const src = m.noise(t, 30);
    this.sources.push(src);
    this.band = m.filter('bandpass', 800, 0.9);
    this.body = m.ctx.createGain();
    this.body.gain.value = 0;
    src.connect(this.band).connect(this.body).connect(this.panner);
    this.shriek = m.filter('bandpass', 1500, weapon === 'mega' ? 14 : 18);
    this.cry = m.ctx.createGain();
    this.cry.gain.value = 0;
    src.connect(this.shriek).connect(this.cry).connect(this.panner);
    if (weapon === 'digger' || weapon === 'skipper') {
      const hum = m.filter('bandpass', weapon === 'digger' ? 380 : 150, weapon === 'digger' ? 3 : 7);
      const level = m.ctx.createGain();
      level.gain.value = weapon === 'digger' ? 0.12 : 0.2;
      const lfo = m.osc('sine', weapon === 'digger' ? 26 : 9, t, 30);
      const depth = m.ctx.createGain();
      depth.gain.value = weapon === 'digger' ? 0.1 : 0.08;
      lfo.connect(depth).connect(level.gain);
      src.connect(hum).connect(level).connect(this.body);
      this.sources.push(lfo);
    }
  }

  update(vy: number, speed: number, p: Place): void {
    const t = this.m.now;
    const fall = Math.min(1, Math.max(0, -vy / 7));
    const low = this.weapon === 'mega' ? 0.55 : 1;
    this.band.frequency.setTargetAtTime((380 + speed * 70) * low, t, 0.05);
    this.body.gain.setTargetAtTime(Math.min(1, speed / 9) * 0.22 * p.near, t, 0.05);
    this.shriek.frequency.setTargetAtTime((2100 - 1100 * fall) * low, t, 0.06);
    this.cry.gain.setTargetAtTime(this.weapon === 'skipper' || this.weapon === 'splitter' ? 0 : fall * fall * (this.weapon === 'mega' ? 1.3 : 0.75) * p.near, t, 0.06);
    this.panner.pan.setTargetAtTime(p.pan, t, 0.03);
  }

  stop(): void {
    const t = this.m.now;
    this.body.gain.setTargetAtTime(0, t, 0.015);
    this.cry.gain.setTargetAtTime(0, t, 0.015);
    for (const s of this.sources) s.stop(t + 0.12);
  }
}

/* -------------------------------------------------------------- mid-air moments */

/** The ball of lightning slamming the ground: a thud and a spit of current. */
export function pop(m: Mixer, p: Place): void {
  const t = m.now;
  const out = spot(m, 'sfx', 0.55, p, 0.5);
  hiss(m, t, out, { type: 'lowpass', freq: 600, peak: 0.8, attack: 0.002, release: 0.14, brown: true });
  glide(m, t, out, { f0: 95, f1: 45, peak: 0.5, attack: 0.003, release: 0.16 });
  zap(m, t, out, 0.35, 0.18);
}

/** The splitter's pod bursting: a party-popper crack and a puff of powder. */
export function crack(m: Mixer, p: Place): void {
  const t = m.now;
  const out = spot(m, 'sfx', 0.55, p, 0.6);
  hiss(m, t, out, { type: 'highpass', freq: 900, peak: 0.8, attack: 0.0008, release: 0.04 });
  poof(m, t + 0.01, out, 0.7);
  roar(m, t + 0.05, out, { type: 'highpass', freq: 5000, level: 0.07, dur: 0.8, depth: 1, rate: 22 });
}

/* ------------------------------------------------------------------ impacts */

/**
 * A bang: a hard front, the fireball's roar falling in pitch, a punch in the chest and a long rumble the map's echo
 * carries. `size` is about 1 for a shell.
 */
function bang(m: Mixer, at: number, size: number, p: Place, wet = 0.75): AudioNode {
  const s = Math.min(2.4, Math.max(0.3, size));
  const out = spot(m, 'sfx', 0.6, p, wet);
  hiss(m, at, out, { type: 'bandpass', freq: 2200, q: 0.5, peak: 0.9, attack: 0.0008, release: 0.08 });
  hiss(m, at, out, { type: 'lowpass', freq: 2600, sweep: 260, q: 0.8, peak: 1, attack: 0.004, release: 0.5 + 0.55 * s });
  glide(m, at, out, { f0: 60, f1: 24, peak: 1.1, attack: 0.004, release: 0.6 + 0.6 * s });
  hiss(m, at + 0.05, out, { type: 'lowpass', freq: 150, peak: 0.55 * s, attack: 0.08, release: 1.3 + 1.3 * s, brown: true });
  return out;
}

/** Earth, sand or snow pattering back down: a soft shower rather than a rattle of clicks. */
function shower(m: Mixer, at: number, surface: Surface, size: number, p: Place, bright = 1): void {
  const out = spot(m, 'sfx', 0.4, p, 0.3);
  const freq = (surface === 'sand' ? 3200 : surface === 'snow' ? 1300 : surface === 'ice' ? 4200 : 1700) * bright;
  roar(m, at + 0.12, out, { type: 'bandpass', freq, q: 0.8, level: 0.35 * Math.min(1.4, size), dur: 1 + 0.4 * size, depth: 1.2, rate: 26 });
}

/** A blast, by what went off: each weapon has its own, timed to its show. `size` is about 1 for a shell. */
export function blast(m: Mixer, source: Source, size: number, surface: Surface, p: Place): void {
  const t = m.now;
  switch (source) {
    case 'shell':
      bang(m, t, size, p);
      shower(m, t, surface, size, p);
      return;
    case 'digger': {
      const out = spot(m, 'sfx', 0.6, p, 0.5);
      hiss(m, t, out, { type: 'lowpass', freq: 900, peak: 0.6, attack: 0.002, release: 0.12, brown: true });
      const erupt = 0.45 / PACE;
      roar(m, t + 0.1, out, { type: 'lowpass', freq: 120, level: 0.6, dur: erupt - 0.05, depth: 0.9, rate: 20, brown: true });
      bang(m, t + erupt, 1.2, p, 0.6);
      roar(m, t + erupt + 0.02, spot(m, 'sfx', 0.55, p, 0.6), { type: 'bandpass', freq: 520, q: 0.7, level: 0.6, dur: 2, depth: 0.6, rate: 9, sweep: 260 });
      roar(m, t + erupt + 0.05, spot(m, 'sfx', 0.45, p, 0.5), { type: 'highpass', freq: 3000, level: 0.12, dur: 1.4, depth: 0.7, rate: 12 });
      shower(m, t + erupt + 0.15, surface, 1.4, p, 0.6);
      return;
    }
    case 'skipper': {
      const out = spot(m, 'sfx', 0.65, p, 0.9);
      hiss(m, t, out, { type: 'highpass', freq: 1000, peak: 1, attack: 0.0006, release: 0.05 });
      hiss(m, t, out, { type: 'bandpass', freq: 3000, q: 0.8, peak: 0.6, attack: 0.001, release: 0.09 });
      glide(m, t, out, { f0: 70, f1: 28, peak: 0.9, attack: 0.004, release: 0.7 });
      roar(m, t + 0.08, out, { type: 'lowpass', freq: 240, level: 0.8, dur: 2.6, depth: 0.9, rate: 4, brown: true });
      roar(m, t + 0.9, out, { type: 'lowpass', freq: 170, level: 0.45, dur: 2, depth: 0.9, rate: 3, brown: true });
      zap(m, t, out, 0.35, 0.7 / PACE);
      const second = t + 0.28 / PACE;
      hiss(m, second, out, { type: 'highpass', freq: 1400, peak: 0.6, attack: 0.0006, release: 0.05 });
      roar(m, second + 0.05, out, { type: 'lowpass', freq: 200, level: 0.45, dur: 1.8, depth: 0.9, rate: 4, brown: true });
      return;
    }
    case 'splitter': {
      const out = spot(m, 'sfx', 0.55, p, 0.7);
      poof(m, t, out, 1.3 * Math.min(1.2, size));
      glide(m, t, out, { f0: 90, f1: 48, peak: 0.65, attack: 0.003, release: 0.25 });
      roar(m, t + 0.08, out, { type: 'highpass', freq: 5200, level: 0.08, dur: 1.2, depth: 1, rate: 22 });
      return;
    }
    case 'mega': {
      bang(m, t, 2.4, p, 0.9);
      const out = spot(m, 'sfx', 0.6, p, 0.9);
      glide(m, t, out, { f0: 44, f1: 19, peak: 1, attack: 0.01, release: 2.2 });
      roar(m, t + 0.05, out, { type: 'bandpass', freq: 260, q: 0.7, level: 0.5, dur: 1.4, depth: 0.5, rate: 8, sweep: 1300 });
      roar(m, t + 0.5, out, { type: 'lowpass', freq: 260, level: 0.55, dur: 2.4, depth: 0.6, rate: 6, brown: true });
      roar(m, t + 1.3, out, { type: 'lowpass', freq: 180, level: 0.35, dur: 2.2, depth: 0.7, rate: 5, brown: true });
      shower(m, t, surface, 2, p);
      const embers = m.ctx.createGain();
      embers.gain.value = 0.35;
      const lp = m.filter('lowpass', 3000);
      lp.connect(embers).connect(spot(m, 'sfx', 0.5, p, 0.9));
      play(m, crackleBuffer(m), t + 0.9, lp, rand(0.8, 0.95));
      return;
    }
    case 'barrel':
    case 'wreck': {
      const out = spot(m, 'sfx', 0.6, p, 0.7);
      hiss(m, t, out, { type: 'lowpass', freq: 220, sweep: 1500, q: 1.1, peak: 0.9, attack: 0.07, release: 0.5 });
      bang(m, t + 0.04, source === 'wreck' ? 1.6 : 1.2, p);
      roar(m, t + 0.3, spot(m, 'sfx', 0.45, p, 0.5), { type: 'bandpass', freq: 900, q: 0.6, level: 0.4, dur: 1.8, depth: 1, rate: 20 });
    }
  }
}

/**
 * A tank knocked out: metal groaning and current spitting while small blasts go off inside it, then the big one,
 * a clatter of scrap coming down, and the wreck crackling as it burns.
 */
export function knockout(m: Mixer, p: Place): void {
  const t = m.now;
  const beat = 0.6 / PACE;
  const out = spot(m, 'sfx', 0.6, p, 0.6);
  roar(m, t, out, { type: 'bandpass', freq: 260, q: 2.5, level: 0.4, dur: beat, depth: 1, rate: 10, sweep: 520 });
  zap(m, t + 0.05, out, 0.18, beat - 0.1);
  for (let i = 0; i < 3; i++) bang(m, t + rand(0.1, beat - 0.1), 0.35, p, 0.5);
  bang(m, t + beat, 2, p, 0.85);
  hiss(m, t + beat, out, { type: 'lowpass', freq: 300, sweep: 1600, q: 1, peak: 0.7, attack: 0.06, release: 0.7 });
  roar(m, t + beat + 0.3, spot(m, 'sfx', 0.45, p, 0.4), { type: 'bandpass', freq: 2600, q: 0.9, level: 0.3, dur: 1.4, depth: 1.3, rate: 24 });
  roar(m, t + beat + 0.6, spot(m, 'sfx', 0.4, p, 0.5), { type: 'bandpass', freq: 900, q: 0.6, level: 0.28, dur: 3, depth: 1, rate: 18 });
  const embers = m.ctx.createGain();
  embers.gain.value = 0.3;
  const lp = m.filter('lowpass', 3200);
  lp.connect(embers).connect(spot(m, 'sfx', 0.5, p, 0.7));
  play(m, crackleBuffer(m), t + beat + 0.4, lp, rand(0.8, 0.95));
  play(m, crackleBuffer(m), t + beat + 1.6, lp, rand(0.7, 0.85));
}

/* ------------------------------------------------------------------ shield */

/** A shield going up: an energy hum swelling and rising, a sweep of air, and a bright chime as the dome closes. */
export function shieldUp(m: Mixer, p: Place): void {
  const t = m.now;
  const out = spot(m, 'sfx', 0.6, p, 0.45);
  glide(m, t, out, { wave: 'triangle', f0: 110, f1: 220, peak: 0.22, attack: 0.3, hold: 0.15, release: 0.6 });
  glide(m, t, out, { f0: 165, f1: 330, peak: 0.16, attack: 0.3, hold: 0.15, release: 0.6 });
  hiss(m, t, out, { type: 'bandpass', freq: 900, q: 1.2, sweep: 4200, peak: 0.22, attack: 0.35, release: 0.35 });
  ring(m, t + 0.65 / PACE, out, [[1568, 0.14, 0.9], [2349, 0.09, 0.7], [3136, 0.06, 0.5]]);
}

/** A round meeting the shield: a deep energy thump, a crackle across the dome and a ringing shimmer. */
export function shieldHit(m: Mixer, p: Place): void {
  const t = m.now;
  const out = spot(m, 'sfx', 0.75, p, 0.5);
  glide(m, t, out, { f0: 140, f1: 48, peak: 0.7, attack: 0.003, release: 0.35 });
  hiss(m, t, out, { type: 'lowpass', freq: 900, peak: 0.55, attack: 0.002, release: 0.2, brown: true });
  zap(m, t + 0.01, out, 0.3, 0.35);
  ring(m, t, out, [[620, 0.12, 0.8], [1290, 0.08, 0.6], [2210, 0.05, 0.4]]);
}

let glass: AudioBuffer | null = null;
/** Shards of the dome falling: short bright pings at random pitches, thick at first and thinning out. */
function glassBuffer(m: Mixer): AudioBuffer {
  return glass ??= bake(m, 1.2, (d, rate) => {
    for (let t = 0; t < 1;) {
      t += rand(0.008, 0.03) * (1 + t * 3);
      const f = rand(2600, 7200);
      const start = Math.floor(t * rate);
      const len = Math.floor(rand(0.02, 0.08) * rate);
      const level = rand(0.05, 0.22) * (1 - t);
      for (let i = 0; i < len && start + i < d.length; i++) d[start + i]! += Math.sin((2 * Math.PI * f * i) / rate) * level * Math.exp((-6 * i) / len);
    }
  });
}

/** The shield giving way, in step with the dome: a shatter, shards tinkling down, and its energy whining away. */
export function shieldBreak(m: Mixer, p: Place): void {
  const t = m.now + 0.3 / PACE;
  const out = spot(m, 'sfx', 0.7, p, 0.55);
  hiss(m, t, out, { type: 'highpass', freq: 2500, peak: 0.55, attack: 0.001, release: 0.12 });
  play(m, glassBuffer(m), t, out);
  glide(m, t, out, { wave: 'triangle', f0: 880, f1: 110, peak: 0.14, attack: 0.01, release: 0.7 });
  roar(m, t, out, { type: 'bandpass', freq: 2600, q: 0.8, level: 0.1, dur: 0.6, depth: 1.2, rate: 40, sweep: 600 });
}
