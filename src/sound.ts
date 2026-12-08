import { blast, crack, knockout, launch, pop, Rush, shieldBreak, shieldHit, shieldUp } from './audio/boom.ts';
import { TankEngine, type Chassis, type Ground } from './audio/engine.ts';
import { Mixer } from './audio/mixer.ts';
import { Music, type Scene } from './audio/music.ts';
import * as voice from './audio/voices.ts';
import { HERE, type Deck, type Place, type Surface, type Water } from './audio/voices.ts';
import { MOODS, World } from './audio/world.ts';
import { plankSlot, type Layout, type LayoutId } from './engine/map.ts';
import type { WeaponId } from './engine/rules.ts';
import type { Side } from './engine/state.ts';

const MUTE_KEY = 'duel-muted';
const MUSIC_URL = './music/battle.mp3';

/** Per map: the soil shells throw up, the water things sink into, and the deck the tracks rattle over. */
const GROUNDS: Record<LayoutId, { soil: Surface & Ground; water: Water; deck: Deck }> = {
  meadow: { soil: 'dirt', water: 'swamp', deck: 'rope' },
  canyon: { soil: 'sand', water: 'quicksand', deck: 'trestle' },
  peaks: { soil: 'snow', water: 'lake', deck: 'ice' },
};

/** Half the distance between a tank's front and rear road wheels, in world units. */
const AXLE = 18;

/** A tank's movement this frame, as the arena reports it; a knocked-out tank's engine is no longer running. */
export interface TankMotion { x: number; speed: number; throttle: boolean; chassis: Chassis; running: boolean }

interface Stage { layout: Layout; scenario: string; ear: (x: number) => Place }

/**
 * Every sound in the game. The context starts on the first tap (browsers allow nothing earlier); until then calls
 * are ignored. A fight's stage brings its own echo, wind and wildlife, each tank gets a live engine, and the
 * score plays underneath. Engines, wind, tracks and decks are synthesised as they happen so they follow the play.
 */
class Sound {
  private ctx: AudioContext | null = null;
  private mix: Mixer | null = null;
  private music: Music | null = null;
  private world: World | null = null;
  private stageInfo: Stage | null = null;
  private readonly engines: (TankEngine | null)[] = [null, null];
  private readonly chassis: (Chassis | null)[] = [null, null];
  private readonly axles: [number, number][] = [[-1, -1], [-1, -1]];
  private readonly rushes = new Map<number, Rush>();
  /** The weapon fired last, whose rounds are the ones in the air. */
  private weapon: WeaponId = 'shell';
  private turretVoice: { osc: OscillatorNode; level: GainNode } | null = null;
  private readonly frames = [0, 0];
  muted = (() => {
    try { return localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; }
  })();

  toggleMute(): void {
    this.muted = !this.muted;
    try { localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0'); } catch { /* Private browsing: muted for this visit only. */ }
    if (this.mix) this.mix.master.gain.setTargetAtTime(this.muted ? 0 : 1, this.mix.now, 0.05);
  }

  /** Browsers only allow audio after a user gesture: call from one. */
  unlock(): void {
    if (this.ctx) return void this.ctx.resume();
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.mix = new Mixer(this.ctx);
    this.mix.master.gain.value = this.muted ? 0 : 1;
    this.music = new Music(this.mix);
    addEventListener('visibilitychange', () => void (document.hidden ? this.ctx?.suspend() : this.ctx?.resume()));
    if (this.stageInfo) this.build();
  }

  /** The fight's place: its map and weather, and how to place a world x on screen. Rebuilds the wildlife and echo. */
  stage(layout: Layout, scenario: string, ear: (x: number) => Place): void {
    this.stageInfo = { layout, scenario, ear };
    if (this.mix) this.build();
  }

  /** The score: muffled behind menus, full in battle. Starts loading the first time it is asked for. */
  scene(scene: Scene): void {
    if (!this.music) return;
    if (scene === 'battle') void this.music.play(MUSIC_URL);
    this.music.scene(scene);
  }

  /** Each frame, for each tank: drives its engine and running gear, and the deck it rolls across. */
  motion(side: Side, m: TankMotion): void {
    const mix = this.mix;
    const stage = this.stageInfo;
    if (!mix || !stage) return;
    if (!m.running) {
      this.engines[side]?.dispose();
      this.engines[side] = this.chassis[side] = null;
      return;
    }
    if (this.chassis[side] !== m.chassis) {
      this.engines[side]?.dispose();
      this.engines[side] = new TankEngine(mix, m.chassis, side === 0 ? 0.6 : 0.45);
      this.engines[side]!.start();
      this.chassis[side] = m.chassis;
    }
    const dt = Math.min(0.1, Math.max(0.001, mix.now - this.frames[side]!));
    this.frames[side] = mix.now;
    const place = stage.ear(m.x);
    const { deck } = stage.layout;
    const onDeck = plankSlot(deck, m.x) >= 0;
    this.engines[side]!.update(m.x, m.speed, m.throttle, onDeck ? 'deck' : GROUNDS[stage.layout.id].soil, dt, place);
    if (m.chassis === 'hover') return;
    const axles = this.axles[side]!;
    [m.x - AXLE, m.x + AXLE].forEach((x, i) => {
      const slot = plankSlot(deck, x);
      if (slot !== axles[i] && slot >= 0 && m.speed > 0.5) voice.knock(mix, GROUNDS[stage.layout.id].deck, 0.5 + Math.min(1, m.speed / 20), place);
      axles[i] = slot;
    });
  }

  /** The round's wind. */
  wind(w: number): void {
    this.world?.wind(w);
  }

  /** A round in flight, each frame; null once it has landed. vy is world units per physics tick. */
  shell(id: number, at: { x: number; vy: number; speed: number } | null): void {
    const mix = this.mix;
    if (!mix || !this.stageInfo) return;
    let rush = this.rushes.get(id);
    if (!at) {
      rush?.stop();
      this.rushes.delete(id);
      return;
    }
    if (!rush) this.rushes.set(id, rush = new Rush(mix, this.weapon));
    rush.update(at.vy, at.speed, this.stageInfo.ear(at.x));
  }

  fire(weapon: WeaponId, x: number): void {
    this.weapon = weapon;
    this.with(m => launch(m, weapon, this.place(x)));
  }

  boom(source: WeaponId | 'barrel', x: number, radius: number, surface: Surface): void {
    this.with(m => {
      blast(m, source, radius / 32, surface, this.place(x));
      this.music?.duck(radius > 50 ? 0.6 : 0.35, 1);
    });
  }

  splash(x: number): void {
    this.with(m => voice.splash(m, this.water, 1, this.place(x)));
  }

  /** The skipper's ball of lightning striking the ground on its way. */
  bounce(x: number): void {
    this.with(m => pop(m, this.place(x)));
  }

  /** The splitter's pod bursting open in the air. */
  split(x: number): void {
    this.with(m => crack(m, this.place(x)));
  }

  hit(blocked: boolean, x: number): void {
    this.with(m => {
      const p = this.place(x);
      if (!blocked) return voice.struck(m, p);
      shieldHit(m, p);
      shieldBreak(m, p);
    });
  }

  plank(x: number): void {
    const deck = this.stageInfo ? GROUNDS[this.stageInfo.layout.id].deck : 'rope';
    this.with(m => voice.breakDeck(m, deck, this.place(x)));
  }

  crate(state: 'drop' | 'take' | 'lost', kind: 'repair' | 'shield' | 'fuel' | 'ammo', x: number): void {
    this.with(m => {
      if (state === 'drop') voice.parachute(m, this.place(x));
      else if (state === 'take') voice.pickup(m, kind, this.place(x));
      else voice.splash(m, this.water, 0.5, this.place(x));
    });
  }

  stun(x: number): void {
    this.with(m => voice.dazed(m, this.place(x)));
  }

  shield(x: number): void {
    this.with(m => shieldUp(m, this.place(x)));
  }

  fate(how: 'destroyed' | 'sank' | 'fell', x: number): void {
    this.with(m => {
      if (how === 'destroyed') knockout(m, this.place(x));
      else voice.fate(m, how, this.water, this.place(x));
      this.music?.duck(0.7, 2);
    });
  }

  /** Hitting the end of how far the tank can drive. */
  bump(): void {
    this.with(m => voice.bump(m, HERE));
  }

  /** The turret traversing as you aim: a servo whine that follows how fast the gun moves. */
  turret(degreesPerFrame: number): void {
    const mix = this.mix;
    if (!mix || this.muted) return;
    if (!this.turretVoice) {
      const osc = mix.osc('sawtooth', 260, mix.now, 1e5);
      const level = mix.ctx.createGain();
      level.gain.value = 0;
      osc.connect(mix.filter('bandpass', 1100, 2.5)).connect(level).connect(mix.out('ui', 1));
      this.turretVoice = { osc, level };
    }
    const t = mix.now;
    const speed = Math.min(1, Math.abs(degreesPerFrame) / 3);
    this.turretVoice.osc.frequency.setTargetAtTime(220 + 260 * speed, t, 0.03);
    this.turretVoice.level.gain.setTargetAtTime(0.03 + 0.05 * speed, t, 0.02);
    this.turretVoice.level.gain.setTargetAtTime(0, t + 0.09, 0.05);
  }

  round(): void { this.with(voice.squelch); }
  warn(): void { this.with(voice.alarm); }
  select(): void { this.with(voice.rack); }
  stretch(power: number): void { this.with(m => voice.ratchet(m, power)); }
  coin(): void { this.with(m => voice.coins(m, 1)); }
  reward(): void { this.with(m => voice.coins(m, 7)); }
  buy(): void { this.with(voice.till); }

  win(): void {
    this.with(m => {
      this.music?.duck(0.8, 2.6);
      voice.victory(m);
    });
  }

  lose(): void {
    this.with(m => {
      this.music?.duck(0.8, 2.6);
      voice.defeat(m);
    });
  }

  private get water(): Water {
    return this.stageInfo ? GROUNDS[this.stageInfo.layout.id].water : 'swamp';
  }

  private place(x: number): Place {
    return this.stageInfo?.ear(x) ?? HERE;
  }

  private with(play: (m: Mixer) => void): void {
    if (this.mix && !this.muted) play(this.mix);
  }

  private build(): void {
    const { layout, scenario, ear } = this.stageInfo!;
    const mix = this.mix!;
    mix.room(layout.id);
    this.world?.stop();
    this.world = new World(mix, layout.id, MOODS[scenario] ?? 'clear', ear);
    for (const e of this.engines) e?.dispose();
    this.engines.fill(null);
    this.chassis.fill(null);
  }
}

export const sound = new Sound();

/** What a shell hit at x, y, for the debris that comes down after it. */
export function surfaceAt(layout: Layout, x: number, y: number): Surface {
  if (plankSlot(layout.deck, x) >= 0 && Math.abs(y - layout.deck.y) < 8) return GROUNDS[layout.id].deck === 'ice' ? 'ice' : 'wood';
  if (layout.rock.some(r => x >= r.from && x <= r.to)) return 'rock';
  return GROUNDS[layout.id].soil;
}

export function buzz(pattern: number | number[]): void {
  navigator.vibrate?.(pattern);
}
