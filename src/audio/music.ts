import type { Mixer } from './mixer.ts';

/** How the score sits under each screen: full in battle, muffled and lower behind the briefing and the result. */
export type Scene = 'menu' | 'battle' | 'result';
const SCENES: Record<Scene, { level: number; cutoff: number }> = {
  menu: { level: 0.6, cutoff: 1500 },
  battle: { level: 1, cutoff: 18000 },
  result: { level: 0.5, cutoff: 1000 },
};
/** Seconds the end of each lap overlaps the start of the next. */
const SEAM = 4;

/** The background score: loaded once the fight starts, looped with a crossfade at the seam, ducked under big blasts. */
export class Music {
  private readonly m: Mixer;
  private readonly tone: BiquadFilterNode;
  private readonly level: GainNode;
  private readonly duckGain: GainNode;
  private buffer: AudioBuffer | null = null;
  private loading: Promise<void> | null = null;
  private looping = false;

  constructor(m: Mixer) {
    this.m = m;
    this.tone = m.filter('lowpass', SCENES.menu.cutoff, 0.5);
    this.level = m.ctx.createGain();
    this.level.gain.value = SCENES.menu.level;
    this.duckGain = m.ctx.createGain();
    this.tone.connect(this.level).connect(this.duckGain).connect(m.bus.music);
  }

  /** Fetches and starts the score; safe to call again. */
  play(url: string): Promise<void> {
    this.loading ??= fetch(url)
      .then(r => r.arrayBuffer())
      .then(data => this.m.ctx.decodeAudioData(data))
      .then(buffer => {
        this.buffer = buffer;
        this.lap(this.m.now + 0.1);
      })
      .catch(() => { this.loading = null; });
    return this.loading;
  }

  scene(scene: Scene): void {
    const t = this.m.now;
    this.tone.frequency.setTargetAtTime(SCENES[scene].cutoff, t, 0.5);
    this.level.gain.setTargetAtTime(SCENES[scene].level, t, 0.5);
  }

  /** Dips the score for a moment so a big blast or a stinger lands clear. */
  duck(depth: number, hold: number): void {
    const g = this.duckGain.gain;
    const t = this.m.now;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(1 - depth, t, 0.03);
    g.setTargetAtTime(1, t + hold, 0.6);
  }

  private lap(at: number): void {
    const buffer = this.buffer!;
    const src = this.m.ctx.createBufferSource();
    src.buffer = buffer;
    const fade = this.m.ctx.createGain();
    const end = at + buffer.duration;
    fade.gain.setValueAtTime(0.0001, at);
    fade.gain.exponentialRampToValueAtTime(1, at + (this.looping ? SEAM : 2));
    fade.gain.setValueAtTime(1, end - SEAM);
    fade.gain.linearRampToValueAtTime(0.0001, end);
    src.connect(fade).connect(this.tone);
    src.start(at);
    this.looping = true;
    const next = end - SEAM;
    setTimeout(() => this.lap(next), Math.max(0, (next - this.m.now - 1) * 1000));
  }
}
