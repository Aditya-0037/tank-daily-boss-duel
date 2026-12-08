import type { Mixer } from './mixer.ts';
import { bake, glide, grains, hiss, play, ring, type Place } from './voices.ts';

/** The tank chassis the 3D models use; each has its own engine. */
export type Chassis = 'classic' | 'heavy' | 'howitzer' | 'scout' | 'hover';
/** What the running gear rolls on. */
export type Ground = 'dirt' | 'sand' | 'snow' | 'deck';

/**
 * Diesel engines by chassis: cylinders set the firing note (rpm ÷ 60 × cylinders ÷ 2 for a four-stroke),
 * rough adds the uneven, lumpy orders of a big diesel, tone is where the exhaust's brightness sits.
 * The wheeled scout has tyres instead of track links; the hover tank is a turbine with no running gear at all.
 */
const ENGINES: Record<Exclude<Chassis, 'hover'>, { cylinders: number; idle: number; top: number; tone: number; rough: number; links: boolean }> = {
  classic: { cylinders: 8, idle: 720, top: 2500, tone: 900, rough: 0.35, links: true },
  heavy: { cylinders: 12, idle: 560, top: 2100, tone: 680, rough: 0.28, links: true },
  howitzer: { cylinders: 6, idle: 640, top: 2200, tone: 760, rough: 0.55, links: true },
  scout: { cylinders: 4, idle: 950, top: 3800, tone: 1500, rough: 0.4, links: false },
};

/** Grains of whatever the tracks are crushing, looped and sped up with the tank. */
const GROUND: Record<Ground, { count: number; tone: number; len: [number, number]; level: [number, number]; ring?: number }> = {
  dirt: { count: 70, tone: 0.2, len: [0.008, 0.03], level: [0.05, 0.2] },
  sand: { count: 220, tone: 0.8, len: [0.002, 0.008], level: [0.03, 0.1] },
  snow: { count: 110, tone: 0.45, len: [0.01, 0.04], level: [0.05, 0.18], ring: 1500 },
  deck: { count: 24, tone: 0.3, len: [0.01, 0.03], level: [0.03, 0.08] },
};

/** World units between track links hitting the sprocket. */
const LINK = 4.1;
const TOP_SPEED = 34;

const groundCache = new Map<Ground, AudioBuffer>();
const clanks: AudioBuffer[] = [];

/** A firing pulse train as one wave: harmonics of the full engine cycle, strongest at the firing order. */
function firing(m: Mixer, cylinders: number, rough: number): PeriodicWave {
  const n = 72;
  const re = new Float32Array(n + 1);
  const im = new Float32Array(n + 1);
  for (let k = 1; k <= n; k++) {
    const order = k % cylinders === 0 ? 3.2 : k % (cylinders / 2) === 0 ? 1.4 : rough * (0.3 + 0.7 * Math.random());
    const a = order / k ** 0.8;
    const phase = Math.random() * Math.PI * 2;
    re[k] = a * Math.cos(phase);
    im[k] = a * Math.sin(phase);
  }
  return m.ctx.createPeriodicWave(re, im);
}

function softClip(amount: number): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(1024);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
  }
  return curve;
}

/**
 * One tank's drivetrain as a continuous sound. Engine speed chases a target set by the throttle and the road speed,
 * quickly when revving and slowly when falling back, so a tap gives a short blip and a long hold climbs to a roar.
 * Load opens up the exhaust and adds grit; track links clank in time with the wheels; the ground crunches under
 * them; now and then an idler squeals. Engaging and braking clunk and hiss like a real gearbox and brakes.
 */
export class TankEngine {
  private readonly m: Mixer;
  private readonly spec: (typeof ENGINES)[keyof typeof ENGINES] | null;
  private readonly out: GainNode;
  private readonly panner: StereoPannerNode;
  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly beat: OscillatorNode;
  private readonly drive: GainNode;
  private readonly body: BiquadFilterNode;
  private readonly level: GainNode;
  private readonly knock: GainNode;
  private readonly knockRate: OscillatorNode;
  private readonly whine: OscillatorNode;
  private readonly whineLevel: GainNode;
  private readonly rumble: GainNode;
  private readonly crunch: GainNode;
  private crunchSource: AudioBufferSourceNode | null = null;
  private ground: Ground | null = null;
  private rpm = 0;
  private spool = 0;
  private wasThrottle = false;
  private rolling = false;
  /** When a started engine catches; until then the starter turns it over slowly. */
  private catchAt = 0;
  private travelled = 0;
  private lastX: number | null = null;

  constructor(m: Mixer, chassis: Chassis, level: number) {
    this.m = m;
    const ctx = m.ctx;
    const t = m.now;
    this.spec = chassis === 'hover' ? null : ENGINES[chassis];
    this.panner = ctx.createStereoPanner();
    this.out = ctx.createGain();
    this.out.gain.value = level;
    this.out.connect(this.panner).connect(m.bus.sfx);
    const keep = <T extends AudioScheduledSourceNode>(s: T): T => {
      this.sources.push(s);
      return s;
    };

    // The firing note: a turbine's whine for the hover tank, a diesel's pulse train for everything else.
    this.beat = keep(ctx.createOscillator());
    if (this.spec) this.beat.setPeriodicWave(firing(m, this.spec.cylinders, this.spec.rough));
    else this.beat.type = 'sawtooth';
    this.drive = ctx.createGain();
    const shaper = ctx.createWaveShaper();
    shaper.curve = softClip(2.6);
    this.body = m.filter('lowpass', this.spec?.tone ?? 2600, 0.9);
    const exhaust = m.filter('peaking', this.spec ? this.spec.tone * 0.35 : 1400, 1.4);
    exhaust.gain.value = 6;
    this.level = ctx.createGain();
    this.level.gain.value = 0;
    this.beat.connect(this.drive).connect(shaper).connect(this.body).connect(exhaust).connect(this.level).connect(this.out);
    this.beat.start(t);

    // Diesel knock (or the hover tank's jet wash): bright noise pulsing at the firing rate.
    this.knock = ctx.createGain();
    this.knock.gain.value = 0;
    const pulse = ctx.createGain();
    pulse.gain.value = 0.5;
    this.knockRate = keep(ctx.createOscillator());
    const depth = ctx.createGain();
    depth.gain.value = this.spec ? 0.5 : 0.1;
    this.knockRate.connect(depth).connect(pulse.gain);
    this.knockRate.start(t);
    const knockBand = m.filter('bandpass', this.spec ? 2300 : 900, this.spec ? 1.2 : 0.6);
    const knockNoise = keep(m.noise(t, 1e5));
    knockNoise.connect(knockBand).connect(pulse).connect(this.knock).connect(this.out);

    // A turbocharger, or the turbine's high whine, spooling up with the engine.
    this.whine = keep(ctx.createOscillator());
    this.whine.type = 'sine';
    this.whineLevel = ctx.createGain();
    this.whineLevel.gain.value = 0;
    this.whine.connect(this.whineLevel).connect(this.out);
    this.whine.start(t);

    // Running gear: a low rumble of the hull on its suspension and the crunch of the ground.
    this.rumble = ctx.createGain();
    this.rumble.gain.value = 0;
    const rumbleBand = m.filter('bandpass', this.spec ? 130 : 220, 0.8);
    keep(m.noise(t, 1e5, true)).connect(rumbleBand).connect(this.rumble).connect(this.out);
    this.crunch = ctx.createGain();
    this.crunch.gain.value = 0;
    this.crunch.connect(this.out);
  }

  /** Cranks the starter for half a second, then the engine catches, flares and settles to idle. */
  start(): void {
    const t = this.m.now;
    this.catchAt = t + 0.5;
    if (!this.spec) return;
    const crank = this.m.osc('sawtooth', 150, t, 0.5);
    crank.frequency.exponentialRampToValueAtTime(230, t + 0.5);
    crank.connect(this.m.filter('bandpass', 900, 2)).connect(this.m.env(t, 0.14, 0.04, 0.12, 0.34)).connect(this.out);
  }

  /** Called every frame with where the tank is, its speed and whether its throttle is open. */
  update(x: number, speed: number, throttle: boolean, ground: Ground, dt: number, p: Place): void {
    const t = this.m.now;
    const ratio = Math.min(1, speed / TOP_SPEED);
    if (this.spec && throttle && !this.wasThrottle) this.engage(p);
    if (this.spec && !throttle && this.wasThrottle && this.rpm > this.idle + 0.55 * (this.top - this.idle)) this.blowOff(p);
    if (speed > 6) this.rolling = true;
    if (this.spec && this.rolling && !throttle && speed < 1.5) {
      this.rolling = false;
      this.brake(p);
    }
    this.wasThrottle = throttle;

    const target = throttle ? this.idle + (this.top - this.idle) * (0.42 + 0.58 * ratio) : this.idle + (this.top - this.idle) * 0.22 * ratio;
    if (t < this.catchAt) this.rpm = this.idle * 0.22;
    else if (this.catchAt) {
      this.catchAt = 0;
      this.rpm = this.idle * 1.9;
    }
    this.rpm += (target - this.rpm) * (1 - Math.exp(-dt / (target > this.rpm ? 0.26 : 0.6)));
    const rev = (this.rpm - this.idle) / (this.top - this.idle);
    const load = throttle ? 1 - 0.55 * ratio : 0.08;
    this.spool += ((throttle ? rev : 0) - this.spool) * (1 - Math.exp(-dt / 0.7));
    this.panner.pan.setTargetAtTime(p.pan, t, 0.05);
    const near = p.near;

    if (this.spec) {
      const cycle = this.rpm / 120;
      this.beat.frequency.setTargetAtTime(cycle, t, 0.03);
      this.knockRate.frequency.setTargetAtTime(cycle * this.spec.cylinders, t, 0.03);
      this.drive.gain.setTargetAtTime(0.9 + 2.6 * load, t, 0.05);
      this.body.frequency.setTargetAtTime(this.spec.tone * (1 + 1.9 * rev + 1.3 * load), t, 0.05);
      this.level.gain.setTargetAtTime((0.05 + 0.25 * rev + 0.18 * load) * near, t, 0.05);
      this.knock.gain.setTargetAtTime((0.006 + 0.04 * rev * load) * near, t, 0.05);
      this.whine.frequency.setTargetAtTime(1900 + 3400 * this.spool, t, 0.08);
      this.whineLevel.gain.setTargetAtTime(0.012 * this.spool * near, t, 0.1);
    } else {
      const spin = Math.max(this.spool, throttle ? 0.35 : 0.12) + 0.5 * ratio;
      this.beat.frequency.setTargetAtTime(160 + 300 * spin, t, 0.12);
      this.body.frequency.setTargetAtTime(1800 + 2600 * spin, t, 0.1);
      this.drive.gain.setTargetAtTime(0.6, t, 0.1);
      this.level.gain.setTargetAtTime((0.05 + 0.12 * spin) * near, t, 0.1);
      this.knockRate.frequency.setTargetAtTime(30, t, 0.1);
      this.knock.gain.setTargetAtTime((0.03 + 0.16 * spin) * near, t, 0.1);
      this.whine.frequency.setTargetAtTime(3200 + 2800 * spin, t, 0.12);
      this.whineLevel.gain.setTargetAtTime(0.025 * spin * near, t, 0.12);
    }

    this.rumble.gain.setTargetAtTime((this.spec ? 0.4 : 0.15) * ratio ** 0.8 * near, t, 0.06);
    if (this.spec) this.roll(x, speed, ground, near, p);
  }

  dispose(): void {
    const t = this.m.now;
    this.out.gain.setTargetAtTime(0, t, 0.1);
    for (const s of [...this.sources, this.crunchSource]) s?.stop(t + 0.5);
  }

  private get idle(): number {
    return this.spec?.idle ?? 0;
  }

  private get top(): number {
    return this.spec?.top ?? 1;
  }

  /** Links clank on the sprocket every LINK units driven; the ground crunches; idlers squeal now and then. */
  private roll(x: number, speed: number, ground: Ground, near: number, p: Place): void {
    const ratio = Math.min(1, speed / TOP_SPEED);
    const t = this.m.now;
    if (ground !== this.ground) {
      this.ground = ground;
      this.crunchSource?.stop(t + 0.1);
      this.crunchSource = play(this.m, groundBuffer(this.m, ground), t, this.crunch);
      this.crunchSource.loop = true;
    }
    this.crunchSource!.playbackRate.setTargetAtTime(0.55 + 0.9 * ratio, t, 0.05);
    this.crunch.gain.setTargetAtTime((this.spec!.links ? 0.5 : 0.7) * ratio ** 0.7 * near, t, 0.06);
    if (this.lastX !== null) this.travelled += Math.abs(x - this.lastX);
    this.lastX = x;
    if (this.spec!.links) {
      while (this.travelled >= LINK) {
        this.travelled -= LINK;
        if (speed > 0.5) play(this.m, clank(this.m), t, this.clankLevel(0.05 + 0.12 * ratio, near), 0.92 + Math.random() * 0.16);
      }
      if (speed > 8 && Math.random() < 0.012 * ratio) this.squeal(p);
    }
  }

  private clankLevel(level: number, near: number): GainNode {
    const g = this.m.ctx.createGain();
    g.gain.value = level * near;
    g.connect(this.out);
    return g;
  }

  /** An idler wheel squealing against the track: a wavering metal-on-metal whistle. */
  private squeal(p: Place): void {
    const t = this.m.now;
    const dur = 0.12 + Math.random() * 0.3;
    const f = 2200 + Math.random() * 1500;
    const osc = this.m.osc('sine', f, t, dur);
    const wobble = this.m.osc('sine', 18 + Math.random() * 16, t, dur);
    const depth = this.m.ctx.createGain();
    depth.gain.value = f * 0.025;
    wobble.connect(depth).connect(osc.frequency);
    osc.connect(this.m.env(t, 0.035 * p.near, dur * 0.3, dur * 0.7)).connect(this.out);
  }

  /** The gearbox taking up drive: a thump through the hull and a clink of the linkage. */
  private engage(p: Place): void {
    const t = this.m.now;
    glide(this.m, t, this.out, { f0: 92, f1: 56, peak: 0.35 * p.near, attack: 0.002, release: 0.12 });
    ring(this.m, t + 0.015, this.out, [[2150, 0.05 * p.near, 0.05], [3300, 0.025 * p.near, 0.04]]);
  }

  /** Coming to a stop: brakes hiss and squeak, and the hull rocks back onto its springs. */
  private brake(p: Place): void {
    const t = this.m.now;
    hiss(this.m, t, this.out, { type: 'highpass', freq: 2600, peak: 0.07 * p.near, attack: 0.01, release: 0.35 });
    glide(this.m, t + 0.05, this.out, { f0: 2900, f1: 2600, peak: 0.02 * p.near, attack: 0.01, release: 0.12 });
    glide(this.m, t + 0.12, this.out, { f0: 70, f1: 50, peak: 0.25 * p.near, attack: 0.004, release: 0.14 });
  }

  /** Lifting off at high revs: the turbo's wastegate sighs. */
  private blowOff(p: Place): void {
    hiss(this.m, this.m.now, this.out, { type: 'bandpass', freq: 3200, q: 0.9, peak: 0.06 * p.near, attack: 0.01, release: 0.25 });
  }
}

/** A track link meeting the sprocket: a short metal clack over a dull thud, four takes so repeats never match. */
function clank(m: Mixer): AudioBuffer {
  if (clanks.length < 4) {
    clanks.push(bake(m, 0.12, (d, r) => {
      const modes = [[850 + Math.random() * 250, 0.5, 0.03], [1750 + Math.random() * 300, 0.35, 0.02], [2900 + Math.random() * 400, 0.2, 0.012], [120, 0.6, 0.035]];
      for (let i = 0; i < d.length; i++) {
        const t = i / r;
        let v = i < 0.002 * r ? (Math.random() * 2 - 1) * 0.6 : 0;
        for (const [f, a, decay] of modes) v += Math.sin(2 * Math.PI * f! * t) * a! * Math.exp(-t / decay!);
        d[i] = v;
      }
    }));
    return clanks[clanks.length - 1]!;
  }
  return clanks[Math.floor(Math.random() * clanks.length)]!;
}

function groundBuffer(m: Mixer, ground: Ground): AudioBuffer {
  if (!groundCache.has(ground)) {
    const g = GROUND[ground];
    groundCache.set(ground, bake(m, 2, (d, r) => grains(d, r, g.count, { from: 0, to: 2, tone: g.tone, len: g.len, level: g.level, ring: g.ring })));
  }
  return groundCache.get(ground)!;
}
