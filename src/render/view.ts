import * as THREE from 'three';
import { slopeUnder } from '../engine/flight.ts';
import { MAP, plankSlot } from '../engine/map.ts';
import type { WeaponId } from '../engine/rules.ts';
import { cloneGame, support, type Game, type GameEvent, type Intent, type Side } from '../engine/state.ts';
import { biomeFor } from './biomes.ts';
import { Decor, type Quality } from './decor.ts';
import { cloudTexture } from './fields.ts';
import { AimRing, Animator, Effects } from './fx.ts';
import { Land } from './land.ts';
import type { SkinId } from '../shared/skins.ts';
import type { TankMotion } from '../sound.ts';
import { makeBarrel, makeCrate } from './models.ts';
import { push, settle, stopsAt } from './motion.ts';
import { Post } from './post.ts';
import { DOME, Pyro, WRECK, type Ward } from './pyro.ts';
import { siteFor } from './sites/index.ts';
import { createStage, detectQuality, PIXEL_RATIO, type Stage } from './stage.ts';
import { BOSS_LOOKS, makeTank, RIVAL_LOOK, SKIN_LOOKS, type TankLook, type TankModel } from './tanks.ts';
import { radialTexture } from './util.ts';

export type Cue = GameEvent | { t: 'bounce'; x: number; y: number } | { t: 'split'; x: number; y: number };

/** Physics ticks shown per second of flight: slower than the engine's 120, so the eye can follow a round. */
const FLIGHT_TICKS = 86;
const PITCH = (20 * Math.PI) / 180;
const FOV = 30;
const LOOK_Z = -20;
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** Frees the GPU side of a model that is no longer drawn. */
function release(root: THREE.Object3D): void {
  root.traverse(o => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    for (const material of [m.material].flat()) {
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose();
      material.dispose();
    }
  });
}

interface TankView {
  model: TankModel;
  colors: THREE.Color[];
  tilt: THREE.Group;
  ward: Ward;
  /** Puts the tank back together after it has been blown apart. */
  mend: (() => void) | null;
  stars: THREE.Group;
  x: number;
  y: number;
  facing: 1 | -1;
  angle: number;
  /** Where the tank was last frame, its smoothed speed and whether its throttle is open. */
  lastX: number;
  speed: number;
  throttle: boolean;
  /** Body pitch on its springs, and the countdowns to the next puff of dust and of exhaust. */
  pitch: number;
  pitchV: number;
  dust: number;
  smoke: number;
}

interface Frame { x: number; y: number; width: number }

/** The 3D arena: mirrors a game's state and plays its events as animation. */
export class Arena {
  private readonly stage: Stage;
  private readonly anim = new Animator();
  private readonly land: Land;
  private readonly decor: Decor;
  private readonly fx: Effects;
  private readonly pyro: Pyro;
  /** The glow and shock-wave pass, when the device can afford it. */
  private post: Post | null;
  private readonly ring: AimRing;
  private readonly world = new THREE.Group();
  private readonly tanks: [TankView, TankView];
  private readonly barrels: THREE.Group[];
  private readonly crates: { root: THREE.Group; chute: THREE.Group }[];
  private shown: Game;
  /** The state the events being played lead to: falling sparks and debris land on its ground. */
  private next: Game;
  private aimDots: THREE.Group | null = null;
  private bossDots: THREE.Group | null = null;
  private warning: number[] | null = null;
  /** Whose round is in the air, for its trail colour, and which weapon fired it. */
  private shooter: Side = 0;
  private weapon: WeaponId = 'shell';
  private frame: Frame;
  private readonly current = { x: 0, y: 30, width: 900 };
  private shake = 0;
  /** Slow motion after a big hit: how slow, until when (page time, ms), and how long it takes to ease back. */
  private slowMo = { scale: 1, until: 0, ease: 0 };
  private wind = 0;
  private time = 0;
  private last = 0;
  private raf = 0;
  private shadowsDirty = true;
  private slowFrames = 0;
  private readonly canvas: HTMLCanvasElement;
  private readonly me: Side;
  private readonly skins: [SkinId, SkinId];
  private readonly mode: Game['mode'];
  private readonly scenario: string;
  private readonly dustColor: string;
  /** Hears every tank's movement each frame. */
  onMotion: ((side: Side, motion: TankMotion) => void) | null = null;
  /** Hears each shell in flight every frame (x, falling speed in units per tick, speed), then null as it lands. */
  onShell: ((id: number, at: { x: number; vy: number; speed: number } | null) => void) | null = null;
  private shells = 0;

  /** `me` is the side this screen plays, so the camera frames that tank on its turn; `skins` are the players' paint jobs. */
  constructor(canvas: HTMLCanvasElement, game: Game, quality: Quality = detectQuality(), me: Side = 0, skins: [SkinId, SkinId] = ['blue', 'blue']) {
    this.canvas = canvas;
    this.me = me;
    this.skins = [...skins];
    this.mode = game.mode;
    this.scenario = game.scenario.id;
    this.stage = createStage(canvas, quality, game.scenario.id);
    this.stage.scene.add(this.world);
    this.shown = this.next = cloneGame(game);
    const biome = biomeFor(game.layout.id);
    this.dustColor = biome.dust;
    this.land = new Land(this.world, this.shown.terrain, biome, siteFor(game.layout.id));
    this.decor = new Decor(this.stage.scene, this.land, game.scenario, quality, game.layout, biome);
    this.fx = new Effects(this.world, this.anim);
    const cloud = cloudTexture();
    const { renderer } = this.stage;
    this.post = quality !== 'low' && Post.supported(renderer) ? new Post(renderer, cloud, 4) : null;
    this.pyro = new Pyro(this.world, this.stage.scene, {
      shake: amount => (this.shake = Math.max(this.shake, amount)),
      time: (scale, hold, ease) => this.slow(scale, hold, ease),
      ground: x => support(this.next, x),
      surface: (x, z) => this.land.heightAt(x, z) + 0.5,
      frame: (x0, x1, y0, y1) => (this.frame = this.fit(x0, x1, y0, y1)),
      moved: () => (this.shadowsDirty = true),
      soil: biome.dust,
    }, cloud, this.post, quality === 'low');
    this.ring = new AimRing(this.world);
    this.tanks = [this.makeTankView(makeTank(this.lookFor(0))), this.makeTankView(makeTank(this.lookFor(1)))];
    this.barrels = game.barrels.map(() => {
      const b = makeBarrel();
      this.world.add(b);
      return b;
    });
    this.crates = game.crates.map(c => {
      const crate = makeCrate(c.kind === 'repair' ? '#22c55e' : c.kind === 'shield' ? '#38bdf8' : c.kind === 'fuel' ? '#f59e0b' : '#d946ef');
      crate.root.visible = false;
      this.world.add(crate.root);
      return crate;
    });
    this.frame = this.turnFrame();
    Object.assign(this.current, this.frame);
    this.show(game);
    this.resize();
    this.raf = requestAnimationFrame(this.loop);
  }

  /** Snaps every visual to the game's state. */
  show(game: Game): void {
    this.shown = cloneGame(game);
    this.land.update(this.shown.terrain);
    if (game.round === 0) this.decor.straighten();
    this.decor.refreshGround();
    this.setWind(game.wind);
    this.decor.setPlanks(game.planks);
    game.barrels.forEach((b, i) => {
      this.barrels[i]!.visible = b.live;
      this.barrels[i]!.position.set(b.x, b.y, 4);
    });
    game.crates.forEach((c, i) => {
      const view = this.crates[i]!;
      view.root.visible = c.live;
      view.root.position.set(c.x, c.y, 0);
      view.chute.visible = false;
    });
    game.tanks.forEach((t, side) => {
      const view = this.tanks[side]!;
      if (t.shield) view.ward.show();
      else view.ward.hide();
      view.stars.visible = t.stunned && !t.fate;
      if (view.mend) {
        // A tank blown apart in front of us lies where the blast left it, until a new game puts it back together.
        if (t.fate) return;
        view.mend();
        view.mend = null;
      }
      const wrecked = t.fate === 'destroyed';
      view.x = view.lastX = t.x;
      view.facing = t.facing;
      view.tilt.visible = !t.fate || wrecked;
      view.model.paint.forEach((m, i) => m.color.copy(view.colors[i]!).lerp(WRECK.black, wrecked ? WRECK.char : 0));
      this.placeTank(side as Side);
      if (wrecked) view.tilt.rotation.z -= view.facing * WRECK.lean;
    });
    this.shadowsDirty = true;
  }

  /** Your aim: turret, angle ring and the dotted no-wind guide. */
  aim(side: Side, angle: number, power: number, guide: number[]): void {
    const tank = this.tanks[side];
    tank.angle = angle;
    tank.facing = angle <= 90 ? 1 : -1;
    this.placeTank(side);
    this.ring.show(tank.model.pivot.getWorldPosition(new THREE.Vector3()), angle, power);
    this.aimDots && this.fx.dispose(this.aimDots);
    this.aimDots = this.fx.dots(guide, '#ffffff');
  }

  clearAim(): void {
    this.ring.hide();
    this.aimDots && this.fx.dispose(this.aimDots);
    this.aimDots = null;
  }

  /** The boss's announced shot: its turret turns and red dots show the first part of its path. */
  telegraph(intent: Intent, guide: number[]): void {
    const tank = this.tanks[1];
    tank.angle = intent.angle;
    tank.facing = intent.angle <= 90 ? 1 : -1;
    this.placeTank(1);
    this.clearTelegraph();
    this.bossDots = this.fx.dots(guide, '#ff4d3d', 3);
    this.warning = guide;
  }

  clearTelegraph(): void {
    this.bossDots && this.fx.dispose(this.bossDots);
    this.bossDots = null;
    this.warning = null;
  }

  /** Camera visit that shows the boss and its whole warning path, then back to you. */
  async scout(): Promise<void> {
    const path = this.warning;
    if (!path) return;
    const boss = this.tanks[1];
    let [x0, x1, y1] = [boss.x - 40, boss.x + 40, boss.y + 60];
    for (let i = 0; i < path.length; i += 2) {
      x0 = Math.min(x0, path[i]!);
      x1 = Math.max(x1, path[i]!);
      y1 = Math.max(y1, path[i + 1]! + 40);
    }
    this.frame = this.fit(x0, x1, boss.y - 30, y1);
    await wait(1500);
    this.frame = this.turnFrame();
  }

  focusTurn(): void {
    this.frame = this.turnFrame();
  }

  /** While you pull back to aim, the camera pulls out until both tanks are in view. */
  overview(): void {
    const [a, b] = this.tanks;
    this.frame = this.fit(Math.min(a.x, b.x) - 40, Math.max(a.x, b.x) + 40, Math.min(a.y, b.y) - 30, Math.max(a.y, b.y) + 160);
  }

  /** Your tank under the hold-to-drive controls: where it has rolled to and whether you are on the throttle. */
  steer(side: Side, x: number, throttle: boolean): void {
    const view = this.tanks[side];
    view.throttle = throttle;
    if (x === view.x) return;
    this.clearAim();
    view.x = x;
    this.shown.tanks[side].x = x;
    this.placeTank(side);
  }

  /** Drives a tank to x the way a held throttle would: pulls away, cruises and brakes to a stop right there. */
  drive(side: Side, to: number): Promise<void> {
    const view = this.tanks[side];
    const from = view.x;
    const length = Math.abs(to - from);
    if (length < 0.01) return Promise.resolve();
    view.facing = to > from ? 1 : -1;
    const m = { d: 0, v: 0 };
    let braking = false;
    return new Promise(resolve => {
      this.anim.add(dt => {
        braking ||= stopsAt(m) >= length - 0.5;
        const done = braking ? settle(m, length, dt) : (push(m, 1, dt), false);
        view.throttle = !braking;
        view.x = from + view.facing * m.d;
        this.shown.tanks[side].x = view.x;
        this.placeTank(side);
        if (!done) return true;
        resolve();
        return false;
      });
    });
  }

  /** A transparent close-up of a tank, used as its avatar in the HUD. */
  portrait(side: Side, size = 160): string {
    const { scene } = this.stage;
    const view = this.tanks[side];
    const camera = new THREE.PerspectiveCamera(30, 1, 1, 4000);
    const face = view.facing;
    camera.position.set(view.x + face * 82, view.y + 66, 132);
    camera.lookAt(view.x + face * 6, view.y + 32, 0);
    const background = scene.background;
    scene.background = null;
    const url = this.snapshot(scene, camera, size);
    scene.background = background;
    return url;
  }

  /** Renders a scene off screen onto a transparent square, as a PNG data URL. */
  private snapshot(scene: THREE.Scene, camera: THREE.Camera, size: number): string {
    const { renderer } = this.stage;
    const target = new THREE.WebGLRenderTarget(size, size, { colorSpace: THREE.SRGBColorSpace, samples: 4 });
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, camera);
    const pixels = new Uint8Array(size * size * 4);
    renderer.readRenderTargetPixels(target, 0, 0, size, size, pixels);
    renderer.setRenderTarget(null);
    target.dispose();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const image = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) image.data.set(pixels.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
    ctx.putImageData(image, 0, 0);
    return canvas.toDataURL('image/png');
  }

  /** Plays one batch of events, then settles on the game's final state. */
  async play(events: GameEvent[], game: Game, cue: (c: Cue) => void): Promise<void> {
    let shooter: Side = 0;
    this.next = game;
    const drawn = [...events];
    const stops = new Map<GameEvent, { x: number; y: number }>();
    for (const [i, e] of drawn.entries()) {
      switch (e.t) {
        case 'round':
          this.setWind(e.wind);
          cue(e);
          break;
        case 'move':
          cue(e);
          await this.drive(e.side, e.to);
          break;
        case 'shield':
          this.tanks[e.side].ward.raise();
          cue(e);
          await wait(350);
          break;
        case 'fire':
          shooter = e.side;
          await this.fire(e, cue);
          break;
        case 'flight': {
          const flight = this.stopAtDomes(drawn, i, stops);
          await this.fly(flight.path, flight.bounces, flight.split, cue);
          if (shooter !== this.me) this.linger(flight.path);
          break;
        }
        case 'boom':
          this.pyro.burst(e.source, e.x, e.y, e.radius);
          this.decor.blast(e.x, e.y, e.radius);
          cue(e);
          await wait(e.source === 'barrel' ? 260 : 140);
          break;
        case 'splash':
          this.fx.splash(e.x, e.y);
          cue(e);
          await wait(200);
          break;
        case 'hit': {
          this.shown.tanks[e.side].hp = e.hp;
          const stop = stops.get(e);
          if (stop) this.tanks[e.side].ward.block(stop.x, stop.y);
          if (!e.blocked) this.flash(e.side);
          cue(e);
          break;
        }
        case 'carve':
          this.shown.terrain.carve(e.x, e.y, e.rx, e.ry);
          this.land.update(this.shown.terrain);
          this.decor.refreshGround();
          this.settleProps();
          break;
        case 'plank':
          this.shown.planks[e.index] = false;
          this.dropPlank(this.decor.breakPlank(e.index));
          this.settleProps();
          break;
        case 'barrel':
          this.shown.barrels[e.index]!.live = false;
          this.barrels[e.index]!.visible = false;
          break;
        case 'crate':
          await this.crate(e.index, e.state);
          cue(e);
          break;
        case 'stun':
          this.tanks[1].stars.visible = true;
          cue(e);
          break;
        case 'dazed':
          cue(e);
          await wait(900);
          this.tanks[1].stars.visible = false;
          break;
        case 'fate':
          this.shown.tanks[e.side].fate = e.fate;
          cue(e);
          await this.fate(e.side, e.fate);
          break;
        default:
          cue(e);
      }
    }
    await this.settled();
    this.show(game);
  }

  /**
   * A shot a shield stops is seen to stop on the dome: each round ends where its path meets the dome and goes off
   * there, though the engine still digs its crater where the round would have landed. The dome takes the blast as it
   * goes off, so each blocked hit is moved ahead of its blast and noted with where it met the dome. Rewrites the
   * events after the flight at `at` to match, and returns the flight as it is drawn.
   */
  private stopAtDomes(events: GameEvent[], at: number, stops: Map<GameEvent, { x: number; y: number }>): Extract<GameEvent, { t: 'flight' }> {
    const flight = events[at] as Extract<GameEvent, { t: 'flight' }>;
    const paths = [flight.path, ...(flight.split ?? [])];
    for (let i = at + 1; i < events.length && events[i]!.t !== 'flight'; i++) {
      const boom = events[i]!;
      if (boom.t !== 'boom') continue;
      const hit = events.slice(i + 1).find(n => n.t === 'boom' || n.t === 'flight' || (n.t === 'hit' && n.blocked));
      if (hit?.t !== 'hit') continue;
      events.splice(events.indexOf(hit), 1);
      events.splice(i++, 0, hit);
      // The dome sits above the tank and leans with it; a blast beside it, like a barrel's, stays where it is.
      const { tilt } = this.tanks[hit.side];
      const cx = tilt.position.x - Math.sin(tilt.rotation.z) * DOME.lift;
      const cy = tilt.position.y + Math.cos(tilt.rotation.z) * DOME.lift;
      const inside = (x: number, y: number) => Math.hypot(x - cx, y - cy) < DOME.radius;
      const which = paths.findIndex(p => Math.hypot(p[p.length - 2]! - boom.x, p[p.length - 1]! - boom.y) < 1);
      const path = paths[which] ?? [];
      let k = 0;
      while (k * 2 < path.length && !inside(path[k * 2]!, path[k * 2 + 1]!)) k++;
      if (k === 0 || k * 2 >= path.length) {
        stops.set(hit, { x: boom.x, y: boom.y });
        continue;
      }
      const [x0, y0, x1, y1] = [path[k * 2 - 2]!, path[k * 2 - 1]!, path[k * 2]!, path[k * 2 + 1]!];
      let lo = 0;
      let hi = 1;
      for (let j = 0; j < 12; j++) {
        const mid = (lo + hi) / 2;
        if (inside(x0 + (x1 - x0) * mid, y0 + (y1 - y0) * mid)) hi = mid;
        else lo = mid;
      }
      const x = x0 + (x1 - x0) * lo;
      const y = y0 + (y1 - y0) * lo;
      paths[which] = [...path.slice(0, k * 2), x, y];
      events[i] = { ...boom, x, y };
      stops.set(hit, { x, y });
    }
    return { ...flight, path: paths[0]!, ...(flight.split && { split: paths.slice(1) }) };
  }

  /** The rival's whole flight stays drawn for a moment, so you can see how the wind bent it. */
  private linger(path: number[]): void {
    const trail = this.fx.dots(path, '#ffe0d6', 4, false);
    this.anim.add((_dt, age) => {
      if (age < 2) return true;
      this.fx.dispose(trail);
      return false;
    });
  }

  /** Where a world x sits for the ears: left to right across the view, quieter and duller once off screen. */
  hear(x: number): { pan: number; near: number } {
    const off = (x - this.current.x) / (this.current.width / 2);
    return { pan: Math.max(-1, Math.min(1, off)) * 0.85, near: 1 / (1 + Math.max(0, Math.abs(off) - 1) * 1.6) };
  }

  /** Screen position (CSS pixels) of a world point, for labels and damage numbers. */
  screen(x: number, y: number, z = 0): { x: number; y: number } {
    const p = new THREE.Vector3(x, y, z).project(this.stage.camera);
    return { x: ((p.x + 1) / 2) * this.canvas.clientWidth, y: ((1 - p.y) / 2) * this.canvas.clientHeight };
  }

  tankScreen(side: Side): { x: number; y: number } {
    const t = this.tanks[side];
    return this.screen(t.x, t.y + 64);
  }

  /** The x range currently in view, for the minimap. */
  visibleRange(): [number, number] {
    return [this.current.x - this.current.width / 2, this.current.x + this.current.width / 2];
  }

  get landscape(): boolean {
    return this.canvas.clientWidth > this.canvas.clientHeight * 1.15;
  }

  resize(): void {
    const w = this.canvas.clientWidth || innerWidth;
    const h = this.canvas.clientHeight || innerHeight;
    this.stage.renderer.setSize(w, h, false);
    this.stage.camera.aspect = w / h;
    this.stage.camera.updateProjectionMatrix();
    this.frame = this.turnFrame();
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.stage.renderer.dispose();
    this.stage.renderer.forceContextLoss();
  }

  /** Repaints a player's tank, after a new pick in the garage. */
  dress(side: Side, skin: SkinId): void {
    this.skins[side] = skin;
    const view = this.tanks[side];
    // A blown-apart tank is put back together first, so the parts it threw go with its old model.
    view.mend?.();
    view.mend = null;
    view.tilt.remove(view.model.root);
    release(view.model.root);
    view.model = makeTank(this.lookFor(side));
    view.colors = view.model.paint.map(m => m.color.clone());
    view.tilt.add(view.model.root);
    this.placeTank(side);
  }

  /** A three-quarter view of a paint job on a clear background, for the garage. */
  preview(skin: SkinId, size = 200): string {
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight('#cfe3ff', '#7a5644', 1.2));
    const sun = new THREE.DirectionalLight('#ffe2bb', 2.6);
    sun.position.set(60, 120, 90);
    scene.add(sun, new THREE.AmbientLight('#ffffff', 0.35));
    scene.environment = this.stage.scene.environment;
    const tank = makeTank(SKIN_LOOKS[skin]);
    tank.pivot.rotation.z = 0.32;
    scene.add(tank.root);
    const camera = new THREE.PerspectiveCamera(30, 1, 1, 2000);
    camera.position.set(112, 70, 160);
    camera.lookAt(0, 28, 0);
    const url = this.snapshot(scene, camera, size);
    release(tank.root);
    return url;
  }

  private lookFor(side: Side): TankLook {
    if (side === 1 && this.mode === 'boss') return BOSS_LOOKS[this.scenario] ?? RIVAL_LOOK;
    if (side === 1 && this.skins[1] === this.skins[0]) return RIVAL_LOOK;
    return SKIN_LOOKS[this.skins[side]];
  }

  private makeTankView(model: TankModel): TankView {
    const tilt = new THREE.Group();
    tilt.add(model.root);
    this.world.add(tilt);
    const stars = new THREE.Group();
    const star = new THREE.SpriteMaterial({ map: radialTexture([[0, 'rgba(255,248,200,1)'], [0.35, 'rgba(255,214,70,.95)'], [1, 'rgba(255,200,40,0)']]), depthWrite: false });
    for (let i = 0; i < 3; i++) {
      const s = new THREE.Sprite(star);
      s.scale.setScalar(12);
      stars.add(s);
    }
    stars.position.y = 66;
    stars.visible = false;
    tilt.add(stars);
    return {
      model, colors: model.paint.map(m => m.color.clone()), tilt, ward: this.pyro.ward(tilt), mend: null, stars, x: 0, y: 0, facing: 1, angle: 45,
      lastX: 0, speed: 0, throttle: false, pitch: 0, pitchV: 0, dust: 0, smoke: Math.random(),
    };
  }

  private placeTank(side: Side): void {
    const view = this.tanks[side];
    const slope = slopeUnder(this.shown, view.x);
    const tilt = Math.atan(slope);
    view.y = support(this.shown, view.x) + this.decor.sagAt(view.x);
    view.tilt.position.set(view.x, view.y, 0);
    view.tilt.rotation.z = tilt;
    view.model.root.rotation.y = view.facing > 0 ? 0 : Math.PI;
    const elevation = view.facing > 0 ? view.angle - (tilt * 180) / Math.PI : 180 - view.angle + (tilt * 180) / Math.PI;
    view.model.pivot.rotation.z = (elevation * Math.PI) / 180;
    this.shadowsDirty = true;
  }

  private setWind(wind: number): void {
    this.wind = wind;
    this.fx.wind = wind;
    this.pyro.wind = wind;
    this.decor.setWind(wind);
  }

  private async fire(e: Extract<GameEvent, { t: 'fire' }>, cue: (c: Cue) => void): Promise<void> {
    this.shooter = e.side;
    this.weapon = e.weapon;
    const view = this.tanks[e.side];
    view.angle = e.angle;
    view.facing = e.angle <= 90 ? 1 : -1;
    this.placeTank(e.side);
    this.clearAim();
    this.clearTelegraph();
    this.pyro.muzzle(e.weapon, view.model.muzzle.getWorldPosition(new THREE.Vector3()), e.angle);
    const pivot = view.model.pivot;
    this.anim.add((_dt, age) => {
      pivot.position.x = 15.5 - Math.sin(Math.min(1, age / 0.25) * Math.PI) * 3;
      return age < 0.25;
    });
    cue(e);
    await wait(90);
  }

  private async fly(path: number[], bounces: number[], split: number[][] | undefined, cue: (c: Cue) => void): Promise<void> {
    await this.trace(path, bounces, cue);
    if (!split) return;
    const x = path[path.length - 2]!;
    const y = path[path.length - 1]!;
    this.pyro.split(x, y);
    cue({ t: 'split', x, y });
    await Promise.all(split.map((p, i) => this.trace(p, [], cue, i)));
  }

  /** Moves a round along a path while the camera follows it; `child` numbers a splitter's bomblets. */
  private trace(path: number[], bounces: number[], cue: (c: Cue) => void, child = -1): Promise<void> {
    const shell = this.pyro.trail(this.weapon, this.lookFor(this.shooter).trail, child);
    const points = path.length / 2;
    const id = this.shells++;
    let next = 0;
    return new Promise(resolve => {
      this.anim.add((_dt, age) => {
        const i = Math.min(points - 1, age * FLIGHT_TICKS);
        const k = Math.floor(i);
        const f = i - k;
        const x = path[k * 2]! + (path[Math.min(points - 1, k + 1) * 2]! - path[k * 2]!) * f;
        const y = path[k * 2 + 1]! + (path[Math.min(points - 1, k + 1) * 2 + 1]! - path[k * 2 + 1]!) * f;
        shell.move(x, y);
        this.follow(x, y);
        const k1 = Math.min(points - 1, k + 1);
        const vx = path[k1 * 2]! - path[k * 2]!;
        const vy = path[k1 * 2 + 1]! - path[k * 2 + 1]!;
        this.onShell?.(id, { x, vy, speed: Math.hypot(vx, vy) });
        while (next < bounces.length && bounces[next]! <= k) {
          const bx = path[bounces[next]! * 2]!;
          const by = path[bounces[next]! * 2 + 1]!;
          this.pyro.bounce(bx, by);
          cue({ t: 'bounce', x: bx, y: by });
          next++;
        }
        if (i < points - 1) return true;
        shell.done();
        this.onShell?.(id, null);
        resolve();
        return false;
      });
    });
  }

  private follow(x: number, y: number): void {
    if (this.landscape) {
      this.frame = { x: x * 0.25, y: 40, width: 860 };
      return;
    }
    this.frame = { x: this.clampX(x, 520), y: Math.max(30, y * 0.55), width: 520 };
  }

  private async crate(index: number, state: 'drop' | 'take' | 'lost'): Promise<void> {
    const view = this.crates[index]!;
    const crate = this.shown.crates[index]!;
    if (state === 'drop') {
      crate.live = true;
      crate.y = support(this.shown, crate.x);
      view.root.visible = view.chute.visible = true;
      view.chute.scale.setScalar(1);
      await this.tween(1300, t => {
        view.root.position.set(crate.x + Math.sin(t * 9) * 4 * (1 - t), crate.y + 320 * (1 - t) ** 1.4, 0);
        view.root.rotation.z = Math.sin(t * 7) * 0.12 * (1 - t);
      });
      await this.tween(300, t => view.chute.scale.setScalar(1 - t));
      view.chute.visible = false;
      return;
    }
    crate.live = false;
    const from = view.root.position.y;
    await this.tween(state === 'take' ? 350 : 900, t => {
      if (state === 'take') view.root.scale.setScalar(1.3 * (1 + t * 0.4) * (1 - t));
      else view.root.position.y = from - t * 30;
    });
    view.root.visible = false;
    view.root.scale.setScalar(1.3);
  }

  private async fate(side: Side, fate: 'destroyed' | 'sank' | 'fell'): Promise<void> {
    const view = this.tanks[side];
    if (fate === 'destroyed') {
      view.mend = this.pyro.wreck({ body: view.tilt, gun: view.model.pivot, aerial: view.model.antenna, paint: view.model.paint, x: view.x, y: view.y, facing: view.facing });
      await wait(2200);
      return;
    }
    const start = view.y;
    const { water } = this.shown.layout;
    if (fate === 'fell') {
      await this.tween(500, t => view.tilt.position.setY(start - (start - water) * t * t));
    }
    this.fx.splash(view.x, water);
    const top = view.tilt.position.y;
    await this.tween(1500, t => {
      view.tilt.position.y = top - 60 * t;
      view.tilt.rotation.z = Math.sin(t * 6) * 0.08 + t * 0.3;
    });
    view.tilt.visible = false;
  }

  private dropPlank(matrix: THREE.Matrix4): void {
    const plank = new THREE.Mesh(this.decor.plankGeometry, this.decor.plankMaterial);
    matrix.decompose(plank.position, plank.quaternion, plank.scale);
    this.world.add(plank);
    let vy = 20;
    const spin = (Math.random() - 0.5) * 6;
    this.anim.add((dt, age) => {
      vy -= 300 * dt;
      plank.position.y += vy * dt;
      plank.rotation.z += spin * dt;
      const { water } = this.shown.layout;
      if (plank.position.y > water - 6 && age < 3) return true;
      this.fx.splash(plank.position.x, water);
      plank.removeFromParent();
      return false;
    });
  }

  /** Re-seats tanks and props on whatever ground remains. */
  private settleProps(): void {
    for (const side of [0, 1] as const) if (!this.shown.tanks[side].fate) this.placeTank(side);
    this.shown.barrels.forEach((b, i) => {
      if (!b.live) return;
      b.y = support(this.shown, b.x);
      this.barrels[i]!.position.y = b.y;
    });
    this.shown.crates.forEach((c, i) => {
      if (!c.live) return;
      c.y = support(this.shown, c.x);
      this.crates[i]!.root.position.y = c.y;
    });
    this.shadowsDirty = true;
  }

  private flash(side: Side): void {
    const mats = this.tanks[side].model.paint;
    this.anim.add((_dt, age) => {
      const k = Math.max(0, 1 - age / 0.3);
      for (const m of mats) {
        m.emissive.setRGB(k, 0.15 * k, 0.1 * k);
      }
      return age < 0.3;
    });
  }

  private tween(ms: number, step: (t: number) => void): Promise<void> {
    return new Promise(resolve => {
      this.anim.add((_dt, age) => {
        const t = Math.min(1, age / Math.max(0.001, ms / 1000));
        step(t);
        if (t < 1) return true;
        resolve();
        return false;
      });
    });
  }

  private async settled(): Promise<void> {
    await wait(450);
  }

  private turnFrame(): Frame {
    if (this.landscape) return { x: 0, y: 55, width: 900 };
    const mine = this.tanks?.[this.me]?.x ?? -322;
    const theirs = this.tanks?.[this.me === 0 ? 1 : 0]?.x ?? 344;
    const toward = Math.sign(theirs - mine) || 1;
    return { x: this.clampX(mine + toward * 120, 500), y: 34, width: 500 };
  }

  /** The frame that shows a box of the world between the top HUD and the controls at the bottom. */
  private fit(x0: number, x1: number, y0: number, y1: number): Frame {
    const aspect = this.stage.camera.aspect;
    const [top, bottom] = this.landscape ? [0.18, 0.06] : [0.17, 0.32];
    const width = Math.max(x1 - x0 + 60, ((y1 - y0) / (1 - top - bottom)) * aspect);
    const height = width / aspect;
    return { x: this.clampX((x0 + x1) / 2, width), y: (y0 + y1) / 2 + ((top - bottom) / 2) * height, width };
  }

  private clampX(x: number, width: number): number {
    const half = width / 2;
    return Math.min(MAP.maxX - half + 40, Math.max(MAP.minX + half - 40, x));
  }

  /** Holds the whole scene at `scale` speed for `hold` seconds, then eases back over `ease`; a stronger slow-down wins. */
  private slow(scale: number, hold: number, ease: number): void {
    const now = performance.now();
    if (now < this.slowMo.until && scale > this.slowMo.scale) return;
    this.slowMo = { scale, until: now + hold * 1000, ease: ease * 1000 };
  }

  private timeScale(now: number): number {
    const { scale, until, ease } = this.slowMo;
    if (now < until) return scale;
    return now < until + ease ? scale + (1 - scale) * ((now - until) / ease) ** 2 : 1;
  }

  private readonly loop = (now: number): void => {
    this.raf = requestAnimationFrame(this.loop);
    const real = Math.min(0.05, (now - (this.last || now)) / 1000);
    const dt = real * this.timeScale(now);
    this.last = now;
    this.time += dt;
    this.anim.update(dt);
    this.decor.animate(dt);
    this.rollTanks(dt);
    this.fx.update(dt);
    this.pyro.update(dt);
    this.animateTanks();
    this.moveCamera(dt);
    const { renderer, scene, camera } = this.stage;
    if (this.shadowsDirty || this.anim.busy) renderer.shadowMap.needsUpdate = true;
    this.shadowsDirty = false;
    if (this.post) this.post.render(scene, camera);
    else renderer.render(scene, camera);
    this.watchSpeed(real);
  };

  /**
   * Everything that follows a tank's movement: wheels and track links, the body rocking on its springs, dust from
   * the tracks, exhaust (a cough of smoke as the throttle opens), the deck giving under it, and the motion listener.
   */
  private rollTanks(dt: number): void {
    if (!dt) return;
    const loads: number[] = [];
    this.tanks.forEach((view, side) => {
      const dx = view.x - view.lastX;
      view.lastX = view.x;
      const speed = view.speed + (dx / dt - view.speed) * Math.min(1, dt * 18);
      const accel = (speed - view.speed) / dt;
      view.speed = speed;
      if (dx) view.model.roll(dx * view.facing);
      const lean = Math.max(-0.07, Math.min(0.07, accel * view.facing * 0.0009));
      view.pitchV += ((lean - view.pitch) * 150 - view.pitchV * 13) * dt;
      view.pitch += view.pitchV * dt;
      view.model.root.rotation.z = view.pitch;
      // A wreck still weighs on the deck, but it neither smokes from its exhaust nor rides the planks.
      const running = !this.shown.tanks[side]!.fate;
      if (view.tilt.visible && plankSlot(this.shown.layout.deck, view.x) >= 0) loads.push(view.x);
      if (running) this.kick(view, dt);
      this.onMotion?.(side as Side, { x: view.x, speed: Math.abs(speed), throttle: view.throttle, chassis: this.lookFor(side as Side).chassis, running });
    });
    if (this.decor.bear(loads, dt)) this.shadowsDirty = true;
    if (loads.length) this.tanks.forEach((view, side) => !this.shown.tanks[side]!.fate && plankSlot(this.shown.layout.deck, view.x) >= 0 && this.placeTank(side as Side));
  }

  private kick(view: TankView, dt: number): void {
    const speed = Math.abs(view.speed);
    const away = -Math.sign(view.speed);
    for (view.dust -= speed * dt; view.dust < 0; view.dust += 5) {
      const z = Math.random() < 0.5 ? -13 : 13;
      this.fx.puff(view.x + away * 20 + (Math.random() - 0.5) * 6, view.y + 1.5, z, this.dustColor, 4 + speed * 0.1, away * (6 + speed * 0.3), 5 + Math.random() * 7, 0.8, 0.5);
    }
    const pipe = view.model.exhaust;
    if (!pipe) return;
    const opening = view.throttle && view.smoke > 0.5;
    view.smoke -= dt * (view.throttle ? 12 : speed > 1 ? 5 : 1.1);
    if (view.smoke > 0 && !opening) return;
    view.smoke = 1;
    const at = view.model.root.localToWorld(pipe.clone());
    const puffs = opening ? 3 : 1;
    for (let i = 0; i < puffs; i++) {
      this.fx.puff(at.x, at.y + i * 2, at.z, view.throttle ? '#3d3c44' : '#9a9aa4', view.throttle ? 3.6 + i : 2.4, -view.facing * (8 + i * 4), 9 + i * 3, view.throttle ? 1.2 : 0.9, view.throttle ? 0.45 : 0.16);
    }
  }

  private animateTanks(): void {
    const strength = Math.min(1, Math.abs(this.wind));
    for (const view of this.tanks) {
      view.model.antenna.rotation.y = (this.wind >= 0) === (view.facing > 0) ? 0 : Math.PI;
      const p = view.model.flag.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i) + 5;
        p.setZ(i, Math.sin(x * 0.7 - this.time * (4 + strength * 6)) * (0.4 + strength * 1.4) * (x / 10));
      }
      p.needsUpdate = true;
      view.stars.rotation.y += 0.05;
      view.stars.children.forEach((s, i) => {
        const a = this.time * 3 + (i * Math.PI * 2) / 3;
        s.position.set(Math.cos(a) * 14, Math.sin(this.time * 6 + i) * 2, Math.sin(a) * 14);
      });
    }
  }

  private moveCamera(dt: number): void {
    const k = 1 - Math.exp(-dt * 3.2);
    this.current.x += (this.frame.x - this.current.x) * k;
    this.current.y += (this.frame.y - this.current.y) * k;
    this.current.width += (this.frame.width - this.current.width) * k;
    const camera = this.stage.camera;
    const halfV = ((FOV / 2) * Math.PI) / 180;
    const halfH = Math.atan(Math.tan(halfV) * camera.aspect);
    const distance = this.current.width / 2 / Math.tan(halfH);
    this.shake *= Math.exp(-dt * 5.5);
    // Two sines per axis at unrelated rates make a shake that rolls rather than jitters.
    const wave = (rate: number, phase: number) => (Math.sin(this.time * rate + phase) * 0.62 + Math.sin(this.time * rate * 2.31 + phase * 1.7) * 0.38) * this.shake;
    const sx = wave(31, 0);
    const sy = wave(26, 2);
    camera.fov = FOV;
    camera.position.set(this.current.x + sx, this.current.y + distance * Math.sin(PITCH) + sy, LOOK_Z + distance * Math.cos(PITCH));
    camera.lookAt(this.current.x + sx * 0.4, this.current.y + sy * 0.4, LOOK_Z);
    camera.rotateZ(wave(19, 4) * 0.0018);
  }

  /** Steps quality down when frames stay slow, so phones keep a smooth frame rate. */
  private watchSpeed(dt: number): void {
    this.slowFrames = dt > 1 / 38 ? this.slowFrames + 1 : Math.max(0, this.slowFrames - 2);
    if (this.slowFrames < 90) return;
    this.slowFrames = 0;
    const { renderer, sun } = this.stage;
    const ratio = renderer.getPixelRatio();
    if (ratio > PIXEL_RATIO.low) {
      renderer.setPixelRatio(Math.max(PIXEL_RATIO.low, ratio - 0.5));
      this.resize();
    } else if (renderer.shadowMap.enabled) {
      renderer.shadowMap.enabled = false;
      sun.castShadow = false;
    } else {
      // Last to go is the glow pass: the effects still play, only without glow and bending.
      this.post = null;
    }
  }
}
