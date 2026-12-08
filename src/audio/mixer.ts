import type { LayoutId } from '../engine/map.ts';

export type BusName = 'music' | 'sfx' | 'amb' | 'ui';

const clamp = (v: number, lo = -1, hi = 1) => Math.min(hi, Math.max(lo, v));

/**
 * How each map answers a loud sound. The meadow is open ground with a soft ground bounce; the canyon throws back
 * hard slapback echoes from wall to wall; the peaks answer late from far slopes, darkened by snow.
 * Echoes are [delay s, level, side −1 left / 1 right].
 */
const ROOMS: Record<LayoutId, { decay: number; length: number; bright: number; echoes: [number, number, number][] }> = {
  meadow: { decay: 0.16, length: 0.9, bright: 0.55, echoes: [[0.03, 0.22, -1], [0.065, 0.14, 1]] },
  canyon: { decay: 0.4, length: 2.4, bright: 0.85, echoes: [[0.19, 0.55, -1], [0.36, 0.42, 1], [0.61, 0.27, -1], [0.97, 0.16, 1], [1.42, 0.09, -1]] },
  peaks: { decay: 0.36, length: 2.2, bright: 0.4, echoes: [[0.44, 0.3, 1], [1.08, 0.17, -1], [1.7, 0.07, 1]] },
};

/** The audio graph every sound plugs into: four buses into one limiter, and a shared echo tuned to the map. */
export class Mixer {
  readonly ctx: BaseAudioContext;
  readonly master: GainNode;
  readonly bus: Record<BusName, GainNode>;
  readonly white: AudioBuffer;
  readonly brown: AudioBuffer;
  private readonly verb: ConvolverNode;

  constructor(ctx: BaseAudioContext) {
    this.ctx = ctx;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.knee.value = 3;
    limiter.ratio.value = 16;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.2;
    // After the limiter, a gentle saturation curve rounds off anything that still overshoots instead of clipping it.
    const safety = ctx.createWaveShaper();
    safety.curve = knee();
    this.master = ctx.createGain();
    this.master.connect(limiter).connect(safety).connect(ctx.destination);
    const bus = (level: number) => {
      const g = ctx.createGain();
      g.gain.value = level;
      g.connect(this.master);
      return g;
    };
    this.bus = { music: bus(0.42), sfx: bus(0.9), amb: bus(0.55), ui: bus(0.5) };
    this.verb = ctx.createConvolver();
    this.verb.connect(this.bus.sfx);
    this.white = this.noiseBuffer(false);
    this.brown = this.noiseBuffer(true);
    this.room('meadow');
  }

  get now(): number {
    return this.ctx.currentTime;
  }

  /** A sound's output: its level, its place left to right, and how much of it reaches the map's echo. */
  out(bus: BusName, level: number, pan = 0, wet = 0): GainNode {
    const gain = this.ctx.createGain();
    gain.gain.value = level;
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = clamp(pan);
    gain.connect(panner).connect(this.bus[bus]);
    if (wet > 0) {
      const send = this.ctx.createGain();
      send.gain.value = wet;
      panner.connect(send).connect(this.verb);
    }
    return gain;
  }

  /** Looped noise starting at a random point, so no two noisy sounds line up. */
  noise(at: number, dur: number, brown = false): AudioBufferSourceNode {
    const src = this.ctx.createBufferSource();
    src.buffer = brown ? this.brown : this.white;
    src.loop = true;
    src.start(at, Math.random() * 2.5);
    src.stop(at + dur + 0.05);
    return src;
  }

  osc(type: OscillatorType, freq: number, at: number, dur: number): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, at);
    o.start(at);
    o.stop(at + dur + 0.05);
    return o;
  }

  filter(type: BiquadFilterType, freq: number, q = 0.7): BiquadFilterNode {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  }

  /** A gain that rises to `peak` over `attack`, holds, then dies away over `release`. */
  env(at: number, peak: number, attack: number, release: number, hold = 0): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + Math.max(0.001, attack));
    if (hold) g.gain.setValueAtTime(Math.max(0.0002, peak), at + attack + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + hold + release);
    return g;
  }

  /** Rebuilds the echo for a map. */
  room(map: LayoutId): void {
    const { decay, length, bright, echoes } = ROOMS[map];
    const rate = this.ctx.sampleRate;
    const n = Math.floor(length * rate);
    const ir = this.ctx.createBuffer(2, n, rate);
    for (let c = 0; c < 2; c++) {
      const data = ir.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / rate;
        // The tail darkens as it fades, like air and ground soaking up the highs.
        const k = bright * Math.exp(-t * 1.6) + 0.04;
        lp += k * ((Math.random() * 2 - 1) - lp);
        data[i] = lp * Math.exp(-t / decay) * 0.5;
      }
      for (const [delay, level, side] of echoes) {
        const gain = level * (side * (c ? 1 : -1) > 0 ? 1 : 0.55);
        const start = Math.floor(delay * rate);
        let tone = 0;
        for (let i = 0; i < 0.03 * rate && start + i < n; i++) {
          tone += 0.25 * ((Math.random() * 2 - 1) - tone);
          data[start + i]! += tone * gain * Math.exp(-i / (0.006 * rate)) * 2.2;
        }
      }
    }
    this.verb.buffer = ir;
  }

  private noiseBuffer(brown: boolean): AudioBuffer {
    const rate = this.ctx.sampleRate;
    const buffer = this.ctx.createBuffer(1, 3 * rate, rate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      last = brown ? (last + 0.02 * white) / 1.02 : white;
      data[i] = brown ? last * 3.5 : white;
    }
    return buffer;
  }
}

/** Straight up to 0.75, then a smooth bend that never quite reaches full scale. */
function knee(): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(2049);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / 1024) - 1;
    const a = Math.abs(x);
    curve[i] = Math.sign(x) * (a < 0.75 ? a : 0.75 + 0.24 * Math.tanh((a - 0.75) / 0.24));
  }
  return curve;
}
