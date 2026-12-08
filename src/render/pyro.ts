import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { WeaponId } from '../engine/rules.ts';
import { Animator } from './fx.ts';
import { FRONT } from './land.ts';
import { rockGeo } from './models.ts';
import { bare, canvasTexture, paint, radialTexture, vertexColored } from './util.ts';
import { Billows, Bolt, Bubble, Confetti, GRAVITY, Scar, Sparks, Wake, lin, type Billow, type Mark, type RGB, type Shade, type Spark, type WakeLook } from './fields.ts';
import { PACE } from './pace.ts';
import { GLOW_LAYER, type Lens } from './post.ts';

/** What went off: a weapon's round, a fuel barrel, or a tank's own ammunition as it is knocked out. */
export type Source = WeaponId | 'barrel' | 'wreck';

const TAU = Math.PI * 2;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;
const times = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

const FIRE = ['#ffb43a', '#ff7a1f', '#ffd36b'].map(lin);
const EMBER = ['#ff9a3c', '#ffcf6a', '#ff6a1f'].map(lin);
const LAVA = ['#ff3d00', '#ff6a00', '#ffa000'].map(lin);
const VOLT = ['#9ff3ff', '#5fd6ff', '#e8fbff'].map(lin);
const VIOLET = lin('#b07cff');
/** Holi powder: pink, yellow, green, blue, purple, one per bomblet in the order they leave the pod. */
const HOLI = ['#ff2d95', '#ffd400', '#2ee66b', '#2d8cff', '#a347ff'].map(lin);
const WHITE: RGB = [1, 1, 1];

const PREMULTIPLIED = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
} as const;

/* ================================================================== rounds */

type Kind = 'shell' | 'drill' | 'plasma' | 'pod' | 'bomb' | 'bomblet';
const KIND: Record<WeaponId, Kind> = { shell: 'shell', digger: 'drill', skipper: 'plasma', splitter: 'pod', mega: 'bomb' };

/** The round in the air, modelled nose along +x so it can turn to face where it is going. */
function projectile(kind: Kind): THREE.BufferGeometry {
  switch (kind) {
    case 'shell': {
      const g = new THREE.LatheGeometry([[0, -5], [2.3, -5], [2.5, -4.1], [2.5, 1.4], [2.1, 3.1], [1.3, 4.6], [0, 5.6]].map(([r, h]) => new THREE.Vector2(r, h)), 14);
      g.rotateZ(-Math.PI / 2);
      return paint(g, (p, _n, c) => c.set(p.x > 3 ? '#3b4048' : p.x < -4 ? '#a85f26' : '#e0ab45'));
    }
    case 'drill': {
      const g = new THREE.ConeGeometry(3.2, 12, 14, 8);
      g.rotateZ(-Math.PI / 2);
      return paint(g, (p, _n, c) => c.set((Math.atan2(p.z, p.y) / TAU + p.x * 0.16 + 4) % 1 < 0.5 ? '#aab3bd' : '#ff8a1f'));
    }
    case 'pod':
      return paint(new THREE.SphereGeometry(3.6, 22, 16), (p, _n, c) => c.setRGB(...HOLI[Math.floor(((Math.atan2(p.z, p.y) / TAU + 0.5) * 5) % 5)]!));
    case 'bomb': {
      const body = new THREE.CapsuleGeometry(3.4, 10, 6, 16);
      body.rotateZ(-Math.PI / 2);
      const fins = [0, 1, 2, 3].map(i => {
        const f = new THREE.BoxGeometry(4.6, 0.7, 6);
        f.translate(-7.2, 0, 0);
        f.rotateX(Math.PI / 4 + (i * Math.PI) / 2);
        return f;
      });
      const g = mergeGeometries([body, ...fins].map(x => bare(x)));
      return paint(g, (p, _n, c) => c.set(p.x > 6 ? '#2d2f2a' : p.x > 2.6 && p.x < 4 ? '#c4352a' : p.x < -5 ? '#3f4c22' : '#5d7030'));
    }
    default:
      return new THREE.SphereGeometry(kind === 'plasma' ? 3.6 : 2.3, 16, 12);
  }
}

/* ================================================================= the show */

export interface PyroHooks {
  /** Asks the camera to shake by this many world units. */
  shake(amount: number): void;
  /** Slows the whole scene to `scale` for `hold` seconds, then eases back over `ease` seconds. */
  time(scale: number, hold: number, ease: number): void;
  /** Asks the camera to take in this box for the rest of the shot, so a tall blast is not cut off. */
  frame(x0: number, x1: number, y0: number, y1: number): void;
  /** Height at x where a falling thing comes to rest, after the blast has dug its crater. */
  ground(x: number): number;
  /** Height of the drawn ground surface at x and depth z, as it is now. */
  surface(x: number, z: number): number;
  /** Solid things that cast shadows moved this frame, so the shadows need drawing again. */
  moved(): void;
  /** Colour of the loose soil on this map. */
  soil: string;
}

export interface Trail {
  move(x: number, y: number): void;
  done(): void;
}

/** A tank's shield as the show draws it: a dome of light round the tank. */
export interface Ward {
  /** Builds the dome up round the tank, cell by cell from the ground. */
  raise(): void;
  /** Puts the dome up at once, as it stands between turns. */
  show(): void;
  /**
   * A blast at (x, y) met the dome: it flashes and ripples out from the nearest point of the dome, then the dome
   * gives way.
   */
  block(x: number, y: number): void;
  hide(): void;
}

/** A shield dome's size, and how high its centre sits above the ground under the tank. */
export const DOME = { radius: 48, lift: 24 };

/** How a knocked-out tank lies afterwards: leaning over, and charred to this share of black. */
export const WRECK = { lean: 0.32, char: 0.75, black: new THREE.Color('#25211e') };

/** The parts of a knocked-out tank that the blast throws about. */
export interface Hull {
  /** The group the tank sits and leans in. */
  body: THREE.Object3D;
  gun: THREE.Object3D;
  aerial: THREE.Object3D;
  paint: THREE.MeshPhysicalMaterial[];
  x: number;
  y: number;
  facing: 1 | -1;
}

/**
 * Every weapon flies and goes off as its own thing, and the dearer the shot the bigger the show: the shell is a
 * cartoon boom, the digger a volcano, the skipper a strike of lightning, the splitter a cluster of Holi colour, and
 * the Mega Bomb a nuke. Fire, smoke and powder are lit noise that thins away; anything brighter than white glows
 * through the post pass, which also bends the picture round shock fronts and over hot ground.
 */
export class Pyro {
  private readonly clock = { value: 0 };
  private readonly windForce = { value: 0 };
  private readonly shade: Shade;
  /** Daylight on solid things that have no surface of their own to light: grit, powder, confetti. */
  private readonly daylight = { value: new THREE.Color() };
  private readonly smoke: Billows;
  private readonly fire: Billows;
  private readonly sparks: Sparks;
  private readonly confetti: Confetti;
  private readonly parent: THREE.Object3D;
  /** The show's own animations, on its own clock: they run at the show's pace and never hold up the arena. */
  private readonly anim = new Animator();
  private readonly hooks: PyroHooks;
  private readonly lens: Lens | null;
  private readonly cloud: THREE.Texture;
  private readonly scale: number;
  private readonly soil: RGB;
  private readonly blast = new THREE.PointLight('#ffb054', 0, 700, 1.1);
  private readonly blaze = new THREE.PointLight('#ff7a28', 0, 460, 1.2);
  private blastLevel = 0;
  private blazeLevel = 0;
  private blazeLeft = 0;
  private until = 0;
  private readonly glowMap = radialTexture([[0, 'rgba(255,255,255,1)'], [0.15, 'rgba(255,255,255,.8)'], [0.4, 'rgba(255,255,255,.22)'], [1, 'rgba(255,255,255,0)']]);
  private readonly starMap = starTexture();
  private readonly flameMap = flameTexture();
  private readonly raysMap = raysTexture();
  private readonly flame = new THREE.PlaneGeometry(2, 1).translate(1, 0, 0);
  private readonly sphere = new THREE.SphereGeometry(1, 40, 24);
  private readonly shapes = new Map<Kind, THREE.BufferGeometry>();
  private readonly metal = vertexColored({ metalness: 0.55, roughness: 0.38 });
  private readonly rockShapes = [rockGeo(311, { base: '#5c3f28', light: '#8a6038', moss: 0 }), rockGeo(312, { base: '#3a302a', light: '#5e5048', moss: 0 })];
  private readonly dirtRock = vertexColored({ roughness: 0.95 });
  private readonly lavaRock = vertexColored({ roughness: 0.8, emissive: new THREE.Color('#ff4a00'), emissiveIntensity: 6 });
  private readonly shard = shardGeo();
  private readonly armour = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.45 });
  private readonly wheel = wheelGeo();
  private readonly rubber = vertexColored({ roughness: 0.75, metalness: 0.15 });
  private splitIndex = 0;

  constructor(parent: THREE.Object3D, scene: THREE.Scene, hooks: PyroHooks, cloud: THREE.Texture, lens: Lens | null, lowQuality = false) {
    this.parent = parent;
    this.hooks = hooks;
    this.cloud = cloud;
    this.lens = lens;
    this.scale = lowQuality ? 0.55 : 1;
    this.soil = lin(hooks.soil);
    const suns = scene.children.filter((o): o is THREE.DirectionalLight => (o as THREE.DirectionalLight).isDirectionalLight);
    const sun = suns.reduce((a, b) => (b.intensity > a.intensity ? b : a));
    const sky = scene.children.find((o): o is THREE.HemisphereLight => (o as THREE.HemisphereLight).isHemisphereLight)!;
    this.shade = {
      uSun: { value: sun.color.clone().multiplyScalar(sun.intensity) },
      uSunDir: { value: sun.position.clone().sub(sun.target.position).normalize() },
      uSky: { value: sky.color.clone().multiplyScalar(sky.intensity) },
      uGround: { value: sky.groundColor.clone().multiplyScalar(sky.intensity) },
      uFlash: { value: new THREE.Vector4() },
      uFlashColor: { value: this.blast.color },
    };
    this.daylight.value.copy(this.shade.uSky.value).multiplyScalar(0.7).add(this.shade.uSun.value.clone().multiplyScalar(0.4)).addScalar(0.25);
    this.smoke = new Billows(parent, lowQuality ? 360 : 700, 16, this.clock, this.windForce, cloud, this.shade);
    this.fire = new Billows(parent, lowQuality ? 200 : 400, 18, this.clock, this.windForce, cloud, this.shade);
    this.sparks = new Sparks(parent, lowQuality ? 1400 : 2800, 20, this.clock, this.windForce, this.daylight);
    this.confetti = new Confetti(parent, lowQuality ? 200 : 400, 19, this.clock, this.windForce, this.daylight);
    for (const f of [this.fire, this.sparks]) this.glow(f.mesh);
    this.blast.position.set(0, 0, 40);
    this.blaze.position.set(0, 0, 30);
    parent.add(this.blast, this.blaze);
  }

  set wind(w: number) {
    this.windForce.value = w * 22;
  }

  /** Runs every frame with the scene's (possibly slowed) time step. */
  update(frame: number): void {
    const dt = frame * PACE;
    const now = (this.clock.value += dt);
    this.anim.update(dt);
    for (const f of [this.smoke, this.fire, this.sparks, this.confetti]) f.flush();
    this.blastLevel *= Math.exp(-dt * 6);
    this.blast.intensity = this.blastLevel;
    this.blazeLeft = Math.max(0, this.blazeLeft - dt);
    const flicker = 0.7 + 0.3 * Math.sin(now * 23) * Math.sin(now * 7.3 + 1);
    this.blaze.intensity = this.blazeLevel * Math.min(1, this.blazeLeft / 1.5) * flicker;
    this.shade.uFlash.value.set(this.blast.position.x, this.blast.position.y, 0, this.blastLevel / 40);
    this.lens?.update(dt);
    if (now < Math.max(this.until, this.smoke.end, this.fire.end, this.sparks.end)) this.lens?.wake(0.1);
  }

  /** Puts something on the glow layer, so its brightest light spreads past its edges. */
  private glow<T extends THREE.Object3D>(o: T): T {
    o.layers.enable(GLOW_LAYER);
    return o;
  }

  /** Keeps the glow pass awake this much longer for effects that are not particles. */
  private hold(seconds: number): void {
    this.until = Math.max(this.until, this.clock.value + seconds);
  }

  /* -------------------------------------------------------------- launch */

  /** The gun firing, in the weapon's own manner. */
  muzzle(weapon: WeaponId, at: THREE.Vector3, angle: number): void {
    const a = (angle * Math.PI) / 180;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const tip = { x: at.x + dx * 2, y: at.y + dy * 2 };
    const fan = (n: number, palette: readonly RGB[], speed: number, spread = 0.4) => {
      for (let i = 0; i < n * this.scale; i++) {
        const s = rand(-spread, spread);
        const v = rand(0.45, 1) * speed;
        this.throw({ ...tip, z: at.z, vx: (dx * Math.cos(s) - dy * Math.sin(s)) * v, vy: (dy * Math.cos(s) + dx * Math.sin(s)) * v, life: rand(0.25, 0.5), color: pick(palette), size: rand(1.6, 2.4), stretch: 0.03, drag: 4.5, gravity: 0.5, glow: 5, cool: 0.05 });
      }
    };
    const puffs = (n: number, size: number, o: Partial<Billow> = {}) => {
      for (let i = 0; i < n; i++) {
        const s = rand(-1.1, 1.1);
        const v = rand(40, 110) * (1 - Math.abs(s) * 0.45);
        this.smoke.add({ x: tip.x + dx * 4, y: tip.y + dy * 4, z: at.z + rand(-3, 3), vx: (dx * Math.cos(s) - dy * Math.sin(s)) * v, vy: (dy * Math.cos(s) + dx * Math.sin(s)) * v, life: rand(1.2, 1.9), size: rand(0.7, 1.1) * size, grow: 1.7, dark: 0.3, opacity: 0.75, rise: 9, drag: 4.2, spin: rand(-0.6, 0.6), thin: 0.12, ...o });
      }
    };
    switch (weapon) {
      case 'shell':
        this.blossom(tip.x, tip.y, at.z, a, 30, lin('#ffcf7a'), 6, 0.1);
        this.lit(tip.x, tip.y, lin('#ffb060'), 1.1);
        this.lens?.ring(tip.x, tip.y, at.z, 56, 0.3, 7);
        fan(18, FIRE, 340);
        puffs(7, 7);
        return;
      case 'digger':
        this.blossom(tip.x, tip.y, at.z, a, 27, lin('#ffb066'), 5, 0.1);
        this.lit(tip.x, tip.y, lin('#ff9a50'), 1);
        fan(24, EMBER, 300);
        puffs(7, 7, { tint: times(this.soil, 1.1), dark: 0.5 });
        return;
      case 'skipper':
        this.blossom(tip.x, tip.y, at.z, a, 32, lin('#8fe8ff'), 7, 0.12);
        this.lit(tip.x, tip.y, lin('#7fdcff'), 1.2);
        this.lens?.ring(tip.x, tip.y, at.z, 50, 0.3, 7);
        for (let i = 0; i < 3; i++) this.zap(tip.x, tip.y, tip.x + dx * rand(26, 44) + rand(-12, 12), tip.y + dy * rand(26, 44) + rand(-12, 12), 1.6, 0.2, pick(VOLT), 0);
        fan(14, VOLT, 260);
        return;
      case 'splitter':
        this.blossom(tip.x, tip.y, at.z, a, 26, lin('#fff4dc'), 5, 0.1);
        this.lit(tip.x, tip.y, lin('#fff0d0'), 0.8);
        HOLI.forEach(tint => puffs(1, 5, { tint, opacity: 0.92, dark: 0 }));
        for (let i = 0; i < 12 * this.scale; i++) {
          const s = rand(-0.5, 0.5);
          const v = rand(90, 220);
          this.confetti.add({ ...tip, vx: (dx * Math.cos(s) - dy * Math.sin(s)) * v, vy: (dy * Math.cos(s) + dx * Math.sin(s)) * v, life: rand(1.3, 1.9), color: pick(HOLI), size: 2.4 });
        }
        return;
      case 'mega':
        this.blossom(tip.x, tip.y, at.z, a, 44, lin('#ffc87a'), 7, 0.14);
        this.lit(tip.x, tip.y, lin('#ffa860'), 1.8);
        this.lens?.ring(tip.x, tip.y, at.z, 80, 0.4, 10);
        this.lens?.punch(0.15);
        for (let i = 0; i < 3; i++) this.fire.add({ x: tip.x + dx * (6 + i * 5), y: tip.y + dy * (6 + i * 5), z: at.z, vx: dx * 60, vy: dy * 60, life: 0.5, size: 6 - i, grow: 0.8, heat: 1, burn: 0.6, dark: 0.7, rise: 10, drag: 5, thin: 0.05 });
        fan(30, FIRE, 380);
        puffs(9, 8.5, { dark: 0.55 });
        this.hooks.shake(5);
    }
  }

  /* -------------------------------------------------------------- flight */

  /** The round in the air: its own model turned to face its path, and its own trail. */
  trail(weapon: WeaponId, tint = '#ffe7a0', child = -1): Trail {
    const kind: Kind = child >= 0 ? 'bomblet' : KIND[weapon];
    const own = child >= 0 ? HOLI[child % HOLI.length]! : null;
    const root = new THREE.Group();
    const spin = new THREE.Group();
    root.add(spin);
    let shape = this.shapes.get(kind);
    if (!shape) this.shapes.set(kind, (shape = projectile(kind)));
    const glowing = kind === 'plasma' || kind === 'bomblet';
    const body = glowing ? times(own ?? lin('#dffcff'), kind === 'plasma' ? 6 : 2.2) : null;
    const material = body ? new THREE.MeshBasicMaterial({ color: new THREE.Color(...body) }) : this.metal;
    const model = new THREE.Mesh(shape, material);
    spin.add(body ? this.glow(model) : model);
    const haloColor = own ?? (kind === 'plasma' ? lin('#5fd6ff') : kind === 'bomb' ? lin('#ff8a3a') : kind === 'drill' ? lin('#ffb067') : kind === 'pod' ? WHITE : lin(tint));
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowMap, color: new THREE.Color(...times(haloColor, kind === 'plasma' ? 4 : 1.4)), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: kind === 'plasma' ? 1 : 0.6 }));
    halo.scale.setScalar(kind === 'plasma' ? 30 : kind === 'bomb' ? 22 : kind === 'bomblet' ? 12 : 14);
    root.add(this.glow(halo));
    const beacon = kind === 'bomb' ? new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(8, 0.4, 0.2) })) : null;
    if (beacon) {
      beacon.position.set(1, 3.6, 0);
      spin.add(this.glow(beacon));
    }
    this.parent.add(root);
    const ribbon = kind === 'shell' ? this.ribbon(() => times(lin(tint), 3), 1.8, 16)
      : kind === 'plasma' ? this.ribbon(() => times(VOLT[1]!, 2.4), 3.4, 30)
      : kind === 'pod' ? this.ribbon(i => times(HOLI[((Math.floor(i / 3) % 5) + 5) % 5]!, 2.2), 3, 40)
      : null;
    const arcs = kind === 'plasma' ? [new Bolt(this.parent, VOLT[0]!, 5, 3), new Bolt(this.parent, VIOLET, 4, 3)] : [];
    for (const arc of arcs) this.glow(arc.mesh);
    const look: WakeLook | null = kind === 'shell' ? { width: 2.2, grow: 2, life: 1.6, rise: 5, dark: 0.2, opacity: 0.62 }
      : kind === 'drill' ? { width: 2.4, grow: 1.7, life: 1.3, rise: 2, tint: this.soil, opacity: 0.72 }
      : kind === 'bomb' ? { width: 4.6, grow: 2.3, life: 2.8, rise: 7, dark: 0.55, opacity: 0.82 }
      : kind === 'bomblet' ? { width: 2.6, grow: 1.8, life: 1.3, rise: 2, tint: own!, opacity: 0.88 }
      : null;
    const wake = look ? this.wake(look) : null;
    let last: { x: number; y: number } | null = null;
    let travelled = 0;
    let shed = 0;
    return {
      move: (x, y) => {
        const dx = last ? x - last.x : 0;
        const dy = last ? y - last.y : 0;
        const step = Math.hypot(dx, dy);
        last = { x, y };
        travelled += step;
        root.position.set(x, y, 0);
        if (step > 0.01) root.rotation.z = Math.atan2(dy, dx);
        if (kind === 'bomb') spin.rotation.x = Math.sin(travelled * 0.05) * 0.25;
        else spin.rotation.x += step * (kind === 'drill' ? 0.5 : kind === 'pod' || kind === 'bomblet' ? 0.12 : 0.05);
        if (beacon) beacon.visible = Math.floor(travelled / 14) % 2 === 0;
        ribbon?.add(x, y);
        if (step > 0.01) wake?.add(x - (dx / step) * 5, y - (dy / step) * 5);
        for (const arc of arcs) {
          const a = rand(0, TAU);
          const r = rand(9, 18);
          arc.strike(x, y, x + Math.cos(a) * r, y + Math.sin(a) * r, 1.2, 0.35);
          arc.alpha = rand(0.4, 1);
        }
        for (shed += step; shed > 3.4; shed -= 3.4) this.shed(kind, x, y, dx / (step || 1), dy / (step || 1));
        this.hold(0.2);
      },
      done: () => {
        root.removeFromParent();
        if (material !== this.metal) material.dispose();
        halo.material.dispose();
        if (beacon) {
          beacon.geometry.dispose();
          (beacon.material as THREE.Material).dispose();
        }
        ribbon?.fade();
        wake?.let();
        for (const arc of arcs) arc.dispose();
      },
    };
  }

  /** What a round sheds besides its wake every few units of flight: embers, sparks, glitter, or rocket fire. */
  private shed(kind: Kind, x: number, y: number, ux: number, uy: number): void {
    switch (kind) {
      case 'drill':
        this.throw({ x: x - ux * 5, y: y - uy * 5, vx: -ux * 60 + rand(-40, 40), vy: -uy * 60 + rand(-40, 40), life: 0.35, color: pick(EMBER), size: 1.6, stretch: 0.03, drag: 3, gravity: 0.6, glow: 4.5, cool: 0.04 });
        return;
      case 'plasma': {
        const a = rand(0, TAU);
        this.throw({ x, y, vx: Math.cos(a) * 50 - ux * 20, vy: Math.sin(a) * 50 - uy * 20, life: rand(0.18, 0.32), color: pick(VOLT), size: 1.6, stretch: 0.03, drag: 4, gravity: 0.1, glow: 6, cool: 0.04 });
        return;
      }
      case 'pod':
        this.throw({ x, y, vx: rand(-16, 16) - ux * 12, vy: rand(-16, 10) - uy * 12, life: rand(0.5, 0.9), color: pick(HOLI), size: 1.8, stretch: 0, drag: 2, gravity: 0.2, glow: 3.5, twinkle: 0.8, cool: 0.03 });
        return;
      case 'bomb':
        this.fire.add({ x: x - ux * 9, y: y - uy * 9, z: 1, vx: -ux * 50, vy: -uy * 50, life: rand(0.22, 0.32), size: rand(3, 4), grow: 0.5, heat: 1, burn: 0.8, dark: 0.6, drag: 6, thin: 0.05 });
    }
  }

  /** A smoke wake that is laid as something flies; `let()` leaves it to thin away and then clears it. */
  private wake(look: WakeLook): Wake & { let(): void } {
    const wake = new Wake(this.parent, look, this.clock, this.windForce, this.cloud, this.shade);
    return Object.assign(wake, {
      let: () => this.anim.add(() => {
        if (this.clock.value < wake.end) return true;
        wake.dispose();
        return false;
      }),
    });
  }

  /** A ribbon of light behind a round; `color(i)` colours it along its length, so a pod can trail a rainbow. */
  private ribbon(color: (i: number) => RGB, width: number, max: number): { add(x: number, y: number): void; fade(): void } {
    const positions = new Float32Array(max * 2 * 3);
    const shade = new Float32Array(max * 2 * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(shade, 3));
    const index: number[] = [];
    for (let i = 0; i < max - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    geo.setIndex(index);
    const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const mesh = this.glow(new THREE.Mesh(geo, material));
    mesh.frustumCulled = false;
    this.parent.add(mesh);
    const trail: { x: number; y: number }[] = [];
    let count = 0;
    return {
      add: (x, y) => {
        trail.unshift({ x, y });
        if (trail.length > max) trail.pop();
        count++;
        for (let i = 0; i < max; i++) {
          const p = trail[Math.min(i, trail.length - 1)]!;
          const q = trail[Math.min(i + 1, trail.length - 1)]!;
          const len = Math.hypot(p.x - q.x, p.y - q.y) || 1;
          const w = width * (1 - i / max);
          positions.set([p.x - ((p.y - q.y) / len) * w, p.y + ((p.x - q.x) / len) * w, 0, p.x + ((p.y - q.y) / len) * w, p.y - ((p.x - q.x) / len) * w, 0], i * 6);
          const a = (1 - i / max) ** 1.6;
          const c = color(count - i);
          shade.set([c[0] * a, c[1] * a, c[2] * a, c[0] * a, c[1] * a, c[2] * a], i * 6);
        }
        geo.attributes.position!.needsUpdate = true;
        geo.attributes.color!.needsUpdate = true;
      },
      fade: () => {
        this.anim.add((_dt, age) => {
          material.opacity = 1 - age / 0.35;
          if (age < 0.35) return true;
          mesh.removeFromParent();
          geo.dispose();
          material.dispose();
          return false;
        });
      },
    };
  }

  /* --------------------------------------------------------- mid-air moments */

  /** The skipper slamming the ground: a crack of light and current running out along the ground. */
  bounce(x: number, y: number): void {
    this.flash(x, y + 5, 14, lin('#bff4ff'), 9, 60, 0.18);
    this.lit(x, y, lin('#7fdcff'), 1.3);
    this.lens?.ring(x, y + 4, 10, 90, 0.35, 9);
    for (let i = 0; i < 4; i++) {
      const tx = x + (i % 2 ? 1 : -1) * rand(30, 70);
      this.zap(x, y + 2, tx, this.hooks.ground(tx) + 2, 2, 0.32, pick(VOLT), 0, 0, 6);
    }
    this.spray(x, y + 3, 16, VOLT, 90, 200, { glow: 6, size: 2 }, 1);
    this.scar(x, 34, 'plasma', 2.6, lin('#4fc8ff'));
    this.hooks.shake(3);
  }

  /** The splitter's pod bursting open: a pop, a puff of every colour, and a fling of confetti. */
  split(x: number, y: number): void {
    this.flash(x, y, 12, WHITE, 6, 70, 0.16);
    this.lit(x, y, lin('#fff2d0'), 0.9);
    this.lens?.ring(x, y, 10, 70, 0.3, 7);
    this.splitIndex = 0;
    HOLI.forEach((tint, i) => {
      const a = (i / HOLI.length) * TAU;
      this.smoke.add({ x: x + Math.cos(a) * 4, y: y + Math.sin(a) * 4, z: rand(6, 14), vx: Math.cos(a) * 70, vy: Math.sin(a) * 70, life: rand(1.4, 1.9), size: rand(6, 8), grow: 1.9, tint, opacity: 0.95, rise: 3, drag: 3.4, spin: rand(-0.6, 0.6), thin: 0.04, soft: 0.8, smooth: 0.7 });
    });
    for (let i = 0; i < 26 * this.scale; i++) {
      const a = rand(0, TAU);
      const v = rand(60, 190);
      this.confetti.add({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v + 40, life: rand(1.8, 2.6), color: pick(HOLI), size: rand(2.2, 3.2) });
    }
    this.hooks.shake(2);
  }

  /* ----------------------------------------------------------------- impacts */

  /** A round landing. `radius` is the blast's reach in world units. */
  burst(source: Source, x: number, y: number, radius: number): void {
    switch (source) {
      case 'shell': return this.boom(x, y, radius);
      case 'digger': return this.volcano(x, y, radius);
      case 'skipper': return this.thunder(x, y, radius);
      case 'splitter': return this.holi(x, y, radius);
      case 'mega': return this.nuke(x, y, radius);
      case 'barrel': return this.explode(x, y, radius, 1);
      case 'wreck': return this.explode(x, y, radius, 1.3);
    }
  }

  /**
   * Shell: a cartoon BOOM. A hard-edged star of light for an instant, then a fireball drawn like a cartoon, with flat
   * bands of colour and an ink line, rolling up into a toon smoke cloud while a ring of smoke runs out along the ground.
   */
  private boom(x: number, y: number, radius: number): void {
    const s = radius / 30;
    this.hooks.time(0.1, 0.06, 0.16);
    this.lens?.punch(0.3);
    this.lens?.ring(x, y + 12, 10, 170 * s, 0.5, 17);
    this.lit(x, y, lin('#ffb050'), 1.7 * s);
    this.star(x, y + 18 * s, 105 * s, 0.08);
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * TAU + rand(-0.3, 0.3);
      const r = rand(8, 22) * s;
      this.fire.add({
        x: x + Math.cos(a) * r, y: y + 22 * s + Math.sin(a) * r * 0.75, z: rand(8, 16),
        vx: Math.cos(a) * rand(70, 140) * s, vy: Math.sin(a) * rand(40, 100) * s + 50 * s,
        life: rand(1.8, 2.4), size: rand(9, 14) * s, grow: rand(1.3, 1.8), heat: 1, burn: rand(0.42, 0.55), dark: 0.66,
        rise: 38, drag: 3.6, toon: 1, spin: rand(-0.8, 0.8), thin: rand(0, 0.05),
      });
    }
    for (let i = 0; i < 12; i++) {
      const side = i % 2 ? 1 : -1;
      this.smoke.add({
        x: x + side * rand(6, 16) * s, y: y + rand(3, 9) * s, z: rand(4, 18),
        vx: side * rand(110, 200) * s, vy: rand(8, 36) * s, delay: rand(0.02, 0.08),
        life: rand(2, 2.6), size: rand(10, 14) * s, grow: 1.1, dark: 0.6, rise: 8, drag: 3.2, toon: 1, spin: rand(-0.5, 0.5), thin: 0.05,
      });
    }
    this.spray(x, y + 6, 22, FIRE, 160 * s, 300 * s, { glow: 5 });
    this.dirt(x, y, 26, s);
    this.rocks(x, y, 7, s);
    this.scar(x, radius * 1.5, 'soot', 9);
    this.hooks.shake(6 * s);
  }

  /**
   * Digger: it bores in grinding out sparks and grit, the ground shakes while glowing cracks spread from it with steam
   * hissing up through them, and then it blows like a volcano: a fountain of lava pouring up for a second, a jet of
   * fire, burning rocks, and a column of ash lit from below, leaving a lava pool that cools for seconds after.
   */
  private volcano(x: number, y: number, radius: number): void {
    const s = radius / 20;
    this.spray(x, y + 2, 16, EMBER, 90, 200, { glow: 5 }, 0.8);
    this.dirt(x, y, 18, 0.8, 0.6);
    this.lit(x, y, lin('#ff7a2a'), 0.9);
    this.scar(x, 100 * s, 'lava', 11, lin('#ff5a10'));
    const beat = 0.45;
    let tick = 0;
    this.anim.add((dt, age) => {
      if (age < beat) {
        if (Math.random() < 0.5) this.hooks.shake(1.5 + age * 7);
        this.kindle(x, y + 6, lin('#ff4a10'), 30 + 160 * (age / beat), 1);
        if ((tick += dt) > 0.04) {
          tick = 0;
          this.spray(x, y + 2, 3, EMBER, 80, 180, { glow: 5, life: 0.5 }, 0.5);
          const sx = x + rand(-80, 80) * s * (0.25 + age / beat);
          const ground = this.hooks.surface(sx, rand(-10, 14));
          this.smoke.add({ x: sx, y: ground + 2, z: rand(0, 16), vx: rand(-6, 6), vy: rand(50, 90), life: rand(1, 1.4), size: rand(3.5, 5.5), grow: 2.2, dark: 0, opacity: 0.7, rise: 24, drag: 2, spin: rand(-0.6, 0.6), thin: 0.18, soft: 0.6 });
          this.throw({ x: sx, y: this.hooks.ground(sx) + 1, vx: rand(-20, 20), vy: rand(80, 170), life: rand(0.5, 0.8), color: pick(LAVA), size: rand(2.5, 3.5), stretch: 0.012, drag: 1, gravity: 1, glow: 5, cool: 0.04 });
        }
        return true;
      }
      this.erupt(x, y, s);
      return false;
    });
  }

  private erupt(x: number, y: number, s: number): void {
    this.hooks.time(0.15, 0.05, 0.25);
    this.lens?.punch(0.45);
    this.lens?.ring(x, y + 10, 10, 240 * s, 0.6, 22);
    this.lens?.haze(x, y + 60, 10, 90 * s, 5, 6);
    this.lit(x, y, lin('#ff5a1f'), 2.2);
    this.kindle(x, y + 30, lin('#ff5a1f'), 190, 5);
    this.flash(x, y + 10, 14, lin('#ffb060'), 6, 150 * s, 0.25);
    this.rocks(x, y + 4, 12, 1.3, true);
    this.after(0.35, () => this.rocks(x, y + 4, 8, 1.1, true));
    this.spray(x, y + 20, 40, EMBER, 30, 110, { gravity: -0.12, drag: 1, twinkle: 0.7, life: 2.8, glow: 4, size: 2 }, 1.2);
    let pour = 0;
    let ash = 0;
    this.anim.add((dt, age) => {
      const strong = Math.max(0, 1 - age / 1.1);
      if (age > 1.7) return false;
      if (Math.random() < 0.6) this.hooks.shake(2 + strong * 3);
      if (strong > 0 && (pour += dt) > 0.028) {
        pour = 0;
        for (let i = 0; i < 3 * this.scale; i++) {
          const a = Math.PI / 2 + rand(-0.42, 0.42);
          const v = rand(250, 470) * (0.6 + 0.4 * strong);
          this.throw({ x: x + rand(-5, 5), y: y + 6, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(2, 2.8), color: pick(LAVA), size: rand(9, 15), stretch: 0.008, drag: 0.3, gravity: 1, glow: 3.2, cool: 0.05, shrink: 0.45 });
        }
        this.fire.add({ x: x + rand(-6, 6), y: y + rand(6, 12), z: rand(6, 14), vx: rand(-24, 24), vy: rand(190, 280) * (0.5 + 0.5 * strong), life: rand(0.9, 1.2), size: rand(11, 16) * s * 0.8, grow: 1.2, heat: 1, burn: 0.6, dark: 0.92, rise: 30, drag: 2.2, spin: rand(-0.8, 0.8), thin: 0.04 });
      }
      if ((ash += dt) > 0.06) {
        ash = 0;
        this.smoke.add({ x: x + rand(-10, 10), y: y + rand(14, 30), z: rand(2, 14), vx: rand(-24, 24), vy: rand(130, 190), life: rand(3.2, 4.2), size: rand(11, 16) * s * 0.8, grow: 2.6, heat: 0.55, burn: 0.18, dark: 0.93, opacity: 0.93, rise: 22, drag: 1.4, spin: rand(-0.4, 0.4), thin: 0.06 });
      }
      return true;
    });
  }

  /**
   * Skipper's last bounce: lightning strikes the ball from the sky again and again, a bubble of plasma swells and
   * bursts, bolts tear outward and crawl along the ground, and the ground keeps crackling where it hit.
   */
  private thunder(x: number, y: number, radius: number): void {
    const s = radius / 32;
    this.hooks.time(0.06, 0.08, 0.2);
    const top = y + 560;
    [0, 0.1, 0.22].forEach((delay, i) => {
      const from = x + rand(-60, 60);
      this.zap(from, top, x, y + 4, 8 - i * 1.5, i ? 0.12 : 0.18, i === 1 ? VIOLET : lin('#8fe8ff'), 2, delay, 10);
      this.after(delay, () => {
        this.lens?.punch(i ? 0.35 : 0.7, i ? 0 : 0.003);
        this.lit(x, y + 40, lin('#9fe4ff'), i ? 1.8 : 2.6);
      });
    });
    this.dome(x, y + 8, 82 * s, 0.5, lin('#6fdcff'));
    this.flash(x, y + 10, 16, lin('#cff6ff'), 6, 120 * s, 0.25);
    this.lens?.ring(x, y + 8, 10, 260 * s, 0.6, 24);
    for (let i = 0; i < 9; i++) {
      const a = rand(0.15, Math.PI - 0.15);
      const len = rand(70, 150) * s;
      this.zap(x, y + 8, x + Math.cos(a) * len, y + 8 + Math.sin(a) * len * 0.8, 3.4, rand(0.3, 0.55), i % 3 ? pick(VOLT) : VIOLET, 1, rand(0.02, 0.18), 7);
    }
    for (let i = 0; i < 7; i++) {
      const tx = x + (i % 2 ? 1 : -1) * rand(50, 130) * s;
      this.zap(x, y + 2, tx, this.hooks.ground(tx) + 2, 2.8, rand(0.45, 0.75), pick(VOLT), 1, rand(0.05, 0.25), 6);
    }
    for (let i = 0; i < 12; i++) {
      const cx = x + rand(-70, 70) * s;
      const cy = this.hooks.ground(cx) + rand(1, 8);
      this.zap(cx, cy, cx + rand(-26, 26), cy + rand(4, 26), 1.8, 0.2, pick(VOLT), 0, rand(0.4, 2), 5);
    }
    this.spray(x, y + 8, 40, VOLT, 120, 300, { glow: 7, size: 2.4, stretch: 0.05 }, 1.35);
    for (let i = 0; i < 4; i++) {
      this.smoke.add({ x: x + rand(-14, 14), y: y + rand(10, 24), z: rand(4, 14), vx: rand(-20, 20), vy: rand(20, 50), delay: rand(0.3, 0.5), life: rand(2.2, 3), size: rand(7, 10) * s, grow: 1.6, dark: 0.15, opacity: 0.4, rise: 12, drag: 1.8, spin: rand(-0.4, 0.4), thin: 0.15, soft: 0.5 });
    }
    this.rocks(x, y, 5, 0.9);
    this.scar(x, radius * 1.6, 'plasma', 6, lin('#3fb8ff'));
    this.scar(x, radius * 1.3, 'soot', 9);
    this.hooks.shake(7 * s);
  }

  /** One of the splitter's bomblets: a cloud of Holi powder in its own shade, a spray of grains and confetti, and a stain. */
  private holi(x: number, y: number, radius: number): void {
    const s = radius / 26;
    const tint = HOLI[this.splitIndex++ % HOLI.length]!;
    const next = HOLI[this.splitIndex % HOLI.length]!;
    this.flash(x, y + 8, 12, WHITE, 5, 70 * s, 0.16);
    this.lit(x, y, tint, 1.1);
    this.lens?.ring(x, y + 8, 10, 110 * s, 0.4, 10);
    for (let i = 0; i < 11; i++) {
      const a = Math.PI / 2 + rand(-1.3, 1.3);
      const v = rand(40, 130) * s;
      this.smoke.add({ x: x + rand(-8, 8), y: y + rand(6, 18), z: rand(-4, 16), vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(2.8, 3.6), size: rand(13, 18) * s, grow: 1.7, tint: i < 8 ? tint : next, opacity: 0.95, rise: 5, drag: 3.4, spin: rand(-0.5, 0.5), thin: 0.02, soft: 0.8, smooth: 0.7 });
    }
    for (let i = 0; i < 70 * this.scale; i++) {
      const a = Math.PI / 2 + rand(-1.25, 1.25);
      const v = rand(90, 300) * s;
      this.throw({ x, y: y + 6, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(1.6, 2.6), color: i % 4 ? tint : next, size: rand(1.4, 2.6), stretch: 0.006, drag: 2.6, gravity: 0.35, solid: 1, shrink: 0.2 });
    }
    for (let i = 0; i < 30 * this.scale; i++) {
      const a = Math.PI / 2 + rand(-1.1, 1.1);
      const v = rand(140, 300) * s;
      this.confetti.add({ x, y: y + 8, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(2.4, 3.2), color: i % 3 ? tint : pick(HOLI), size: rand(3.2, 4.4) });
    }
    this.scar(x, radius * 2, 'powder', 16, tint);
    this.hooks.shake(4.5 * s);
  }

  /**
   * Mega Bomb: a nuke. Time stops on a blinding flash, a shock front bends the air, a wall of dust races out along
   * the ground, a fireball climbs on a stem of smoke and opens into a mushroom with a ring of vapour round it, and
   * burning ash falls for seconds after over a molten crater.
   */
  private nuke(x: number, y: number, radius: number): void {
    const s = radius / 64;
    this.hooks.time(0.06, 0.12, 1.1);
    this.hooks.frame(x - 240 * s, x + 240 * s, y - 40, y + 430 * s);
    this.lens?.punch(0.35, 0.005);
    this.lens?.ring(x, y + 20, 10, 620 * s, 0.9, 29);
    this.lens?.haze(x, y + 90 * s, 10, 170 * s, 6, 7);
    this.lit(x, y, lin('#ffe0b0'), 3.6);
    this.kindle(x, y + 60, lin('#ff7a28'), 180, 5);
    this.flash(x, y + 16, 16, lin('#fff6e8'), 5, 170 * s, 0.14);
    this.rays(x, y + 16, 380 * s, 0.3);
    for (let i = 0; i < 14; i++) {
      const a = rand(0, TAU);
      this.fire.add({ x: x + Math.cos(a) * rand(0, 22) * s, y: y + 26 * s + Math.sin(a) * rand(0, 16) * s, z: rand(6, 16), vx: Math.cos(a) * rand(40, 120) * s, vy: rand(30, 110) * s, life: rand(2.4, 3.2), size: rand(16, 24) * s, grow: 1.1, heat: 0.8, burn: rand(0.4, 0.55), dark: 0.88, rise: 70 * s, drag: 2.6, spin: rand(-0.4, 0.4), thin: 0.06 });
    }
    let stem = 0;
    let cap = 0;
    this.anim.add((dt, age) => {
      const top = y + (60 + 300 * (1 - Math.exp(-age * 1.1))) * s;
      if (age < 1.3 && (stem += dt) > 0.06) {
        stem = 0;
        this.smoke.add({ x: x + rand(-8, 8) * s, y: y + rand(10, 40) * s, z: rand(4, 14), vx: rand(-10, 10), vy: rand(150, 220) * s, life: rand(2.6, 3.4), size: rand(13, 18) * s, grow: 1.1, heat: 0.75, burn: 0.3, dark: 0.85, rise: 20, drag: 1.4, spin: rand(-0.5, 0.5), thin: 0.04 });
      }
      if (age > 0.25 && age < 1.8 && (cap += dt) > 0.05) {
        cap = 0;
        const out = rand(-1, 1);
        this.smoke.add({ x: x + out * 30 * s, y: top + rand(-14, 14) * s, z: rand(6, 18), vx: out * 160 * s, vy: rand(-12, 26), life: rand(3.4, 4.4), size: rand(20, 28) * s, grow: 1.2, heat: 0.7, burn: 0.28, dark: 0.92, rise: 12, drag: 1.2, spin: rand(-0.4, 0.4), thin: 0.03 });
      }
      return age < 1.8;
    });
    this.after(0.35, () => {
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * TAU;
        const r = 26 * s;
        this.smoke.add({ x: x + Math.cos(a) * r, y: y + 120 * s + Math.sin(a) * r * 0.34, z: 10 + Math.sin(a) * 8, vx: Math.cos(a) * 130 * s, vy: Math.sin(a) * 44 * s, life: rand(1.8, 2.4), size: rand(10, 14) * s, grow: 1.5, dark: 0, opacity: 0.7, rise: 6, drag: 1.8, spin: rand(-0.5, 0.5), thin: 0.14 });
      }
    });
    for (let i = 0; i < 26; i++) {
      const side = i % 2 ? 1 : -1;
      this.smoke.add({ x: x + side * rand(10, 34) * s, y: y + rand(2, 8), z: rand(-6, 18), vx: side * rand(230, 360) * s, vy: rand(4, 26), delay: rand(0, 0.15), life: rand(2.4, 3.2), size: rand(15, 22) * s, grow: 1.8, tint: this.soil, opacity: 0.88, rise: 6, drag: 1.5, spin: rand(-0.4, 0.4), thin: 0.06 });
    }
    this.spray(x, y + 20, 70, FIRE, 220, 520, { glow: 7, size: 3.2, life: 1.6 }, 1.4);
    for (let i = 0; i < 130 * this.scale; i++) {
      this.throw({ x: x + rand(-140, 140) * s, y: y + rand(140, 300) * s, vx: rand(-20, 20), vy: rand(-10, 20), delay: rand(0.8, 2.6), life: rand(1.8, 2.8), color: pick(EMBER), size: rand(1.8, 2.8), stretch: 0.02, drag: 2.2, gravity: 0.14, glow: 4, twinkle: 0.7, shrink: 0.3 });
    }
    this.dirt(x, y, 46, 1.6);
    this.rocks(x, y, 16, 1.8);
    this.scar(x, radius * 2.2, 'soot', 14);
    this.scar(x, radius * 1.4, 'lava', 10, lin('#ff6a1a'));
    this.hooks.shake(12);
    this.after(0.5, () => this.hooks.shake(8));
  }

  /** A barrel or a tank's own ammunition going up: a fireball, thick black smoke, sparks and embers. */
  private explode(x: number, y: number, radius: number, s: number): void {
    const k = (radius / 56) * s;
    this.hooks.time(0.1, 0.08, 0.2);
    this.lens?.punch(0.45 * s);
    this.lens?.ring(x, y + 14, 10, 230 * k, 0.55, 22);
    this.lit(x, y, lin('#ff9a40'), 2.4 * s);
    this.flash(x, y + 16, 16, lin('#ffe2b0'), 8, 170 * k, 0.3);
    this.fireball(x, y, 22 * k, 12);
    for (let i = 0; i < 10; i++) {
      this.smoke.add({ x: x + rand(-14, 14) * k, y: y + rand(16, 34) * k, z: rand(2, 12), vx: rand(-30, 30), vy: rand(50, 100), delay: rand(0.12, 0.4), life: rand(3, 4), size: rand(14, 20) * k, grow: 1.6, dark: 0.95, opacity: 0.92, rise: 30, drag: 1.5, spin: rand(-0.4, 0.4), thin: 0.04 });
    }
    this.spray(x, y + 12, 50, FIRE, 150 * k, 330 * k, { glow: 6 });
    this.spray(x, y + 20, 24, EMBER, 30, 90, { gravity: -0.1, drag: 1, twinkle: 0.7, life: 2.2, glow: 4, size: 2 }, 1.2);
    this.dirt(x, y, 20, k);
    this.rocks(x, y, 8, 1.2);
    this.scar(x, radius * 1.4, 'soot', 12);
    this.hooks.shake(10 * s);
  }

  /** A ball of fire swelling out of a blast and rolling up into the smoke it turns into. */
  private fireball(x: number, y: number, size: number, n: number): void {
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU);
      const r = rand(0, 0.5) * size;
      this.fire.add({
        x: x + Math.cos(a) * r, y: y + size * 0.7 + Math.sin(a) * r * 0.8, z: rand(6, 16),
        vx: Math.cos(a) * rand(1.6, 3.4) * size, vy: Math.sin(a) * rand(1, 2.4) * size + size * 1.6,
        life: rand(1.8, 2.6), size: size * rand(0.6, 0.85), grow: rand(0.6, 0.9), heat: 0.92, burn: rand(0.42, 0.56), dark: 0.86,
        rise: size * 2.4, drag: 3, spin: rand(-0.6, 0.6), thin: rand(0, 0.05),
      });
    }
  }

  /* ----------------------------------------------------------------- shield */

  /**
   * The dome a tank raises for its shield, sat in `holder`, the group the tank leans in. A dome still building up or
   * giving way finishes doing so: `show` and `hide` only change one that is standing still.
   */
  ward(holder: THREE.Object3D): Ward {
    const { radius, lift } = DOME;
    const bubble = new Bubble(holder, this.cloud, this.clock, lin('#56c4ff'));
    this.glow(bubble.mesh);
    bubble.mesh.position.y = lift;
    let state: 'down' | 'up' | 'breaking' = 'down';
    const stand = (reveal: number, size: number) => {
      state = 'up';
      bubble.mesh.visible = true;
      bubble.shatter = 0;
      bubble.reveal = reveal;
      bubble.mesh.scale.setScalar(size);
      this.anim.add((_dt, age) => {
        if (state !== 'up') return false;
        bubble.alpha = 0.88 + 0.12 * Math.sin(age * 2.6);
        bubble.wobble = 0.15 + 0.85 * Math.max(0, 1 - age / 1.2);
        return true;
      });
    };
    return {
      raise: () => {
        stand(0, radius * 0.05);
        const c = this.centre(bubble.mesh);
        const foot = c.y - lift;
        this.flash(c.x, foot + 12, 16, lin('#9feaff'), 4, 110, 0.25);
        this.lens?.ring(c.x, foot + 8, 10, 130, 0.45, 8);
        this.scar(c.x, radius * 1.1, 'plasma', 1.6, lin('#3fb8ff'));
        for (let i = 0; i < 28 * this.scale; i++) {
          const a = rand(0, Math.PI);
          this.throw({ x: c.x + Math.cos(a) * radius * rand(0.5, 1), y: foot + rand(2, 10), vx: rand(-10, 10), vy: rand(40, 120), life: rand(0.8, 1.4), color: pick(VOLT), size: rand(1.6, 2.4), stretch: 0.02, drag: 1.5, gravity: -0.15, glow: 4, twinkle: 0.8, cool: 0.05 });
        }
        this.anim.add((_dt, age) => {
          if (state !== 'up') return false;
          const k = Math.min(1, age / 0.5);
          bubble.mesh.scale.setScalar(radius * Math.max(0.05, 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2));
          bubble.reveal = Math.min(1, age / 0.65);
          return k < 1 || age < 0.65;
        });
        this.hold(1);
      },
      show: () => {
        if (state === 'down') stand(1, radius);
      },
      block: (bx, by) => {
        if (state !== 'up') return;
        state = 'breaking';
        const c = this.centre(bubble.mesh);
        const d = Math.hypot(bx - c.x, by - c.y) || 1;
        const x = c.x + ((bx - c.x) / d) * radius;
        const y = c.y + ((by - c.y) / d) * radius;
        const hit = bubble.mesh.worldToLocal(this.parent.localToWorld(new THREE.Vector3(x, y, 0))).normalize();
        bubble.strike(hit);
        this.flash(x, y, 18, lin('#d8f8ff'), 6, 70, 0.2);
        this.lens?.ring(x, y, 14, 110, 0.4, 12);
        this.lit(x, y, lin('#8fe8ff'), 1.4);
        const ox = (x - c.x) / radius;
        const oy = (y - c.y) / radius;
        for (let i = 0; i < 30 * this.scale; i++) {
          const along = (i % 2 ? 1 : -1) * rand(120, 260);
          const out = rand(20, 70);
          this.throw({ x, y, vx: -oy * along + ox * out, vy: ox * along + oy * out, life: rand(0.35, 0.7), color: pick(VOLT), size: rand(1.8, 2.6), stretch: 0.04, drag: 2.5, gravity: 0.4, glow: 5, cool: 0.05 });
        }
        const angle = Math.atan2(y - c.y, x - c.x);
        for (let i = 0; i < 4; i++) {
          const a = angle + (i % 2 ? 1 : -1) * rand(0.5, 1.1);
          this.zap(x, y, c.x + Math.cos(a) * radius, c.y + Math.sin(a) * radius, 1.6, rand(0.2, 0.32), pick(VOLT), 0, 0, 6);
        }
        this.hooks.shake(4);
        let broke = false;
        this.anim.add((_dt, age) => {
          bubble.wobble = 1.2;
          if (age < 0.3) return true;
          if (!broke) {
            broke = true;
            this.flash(c.x, c.y, 16, lin('#bff4ff'), 4, 120, 0.25);
            this.lens?.ring(c.x, c.y, 10, 150, 0.45, 10);
            for (let i = 0; i < 44 * this.scale; i++) {
              const a = rand(0.1, Math.PI - 0.1);
              const v = rand(60, 170);
              this.confetti.add({ x: c.x + Math.cos(a) * radius, y: c.y + Math.sin(a) * radius * 0.95, vx: Math.cos(a) * v, vy: Math.sin(a) * v + 30, life: rand(1, 1.6), color: i % 3 ? lin('#9feaff') : WHITE, size: rand(2.2, 3.6) });
              if (i % 2) this.throw({ x: c.x + Math.cos(a) * radius, y: c.y + Math.sin(a) * radius, vx: Math.cos(a) * v * 1.4, vy: Math.sin(a) * v * 1.4, life: rand(0.4, 0.8), color: pick(VOLT), size: 2, stretch: 0.03, drag: 2, gravity: 0.5, glow: 5, cool: 0.05 });
            }
          }
          const k = Math.min(1, (age - 0.3) / 0.5);
          bubble.shatter = k;
          if (k < 1) return true;
          bubble.mesh.visible = false;
          state = 'down';
          return false;
        });
        this.hold(1.2);
      },
      hide: () => {
        if (state !== 'up') return;
        state = 'down';
        bubble.mesh.visible = false;
      },
    };
  }

  /** Where an object is, in the show's own space. */
  private centre(o: THREE.Object3D): THREE.Vector3 {
    return this.parent.worldToLocal(o.getWorldPosition(new THREE.Vector3()));
  }

  /* ----------------------------------------------------------------- knockout */

  /**
   * A tank knocked out. It shudders while its paint glows red hot and fire spits from it, then blows apart in slow
   * motion: a fireball, the gun cartwheeling away trailing fire and smoke, the aerial flying off, plates of armour and
   * a road wheel thrown clear, and the hull hops and lands leaning, charred and burning under a column of smoke.
   * Returns a function that puts the tank back together.
   */
  wreck(h: Hull): () => void {
    const { x, y, facing } = h;
    const parts = [h.gun, h.aerial].map(o => ({ o, parent: o.parent!, position: o.position.clone(), quaternion: o.quaternion.clone(), scale: o.scale.clone() }));
    const hot = new THREE.Color('#ff3a10');
    const paint = h.paint.map(m => m.color.clone());
    const rest = { y: h.body.position.y, tilt: h.body.rotation.z };
    let alive = true;
    const beat = 0.6;
    let leak = 0;
    this.anim.add((dt, age) => {
      if (!alive) return false;
      const k = Math.min(1, age / beat);
      for (const m of h.paint) m.emissive.copy(hot).multiplyScalar(0.8 * k * (0.7 + 0.3 * Math.sin(age * 45)));
      if (age < beat) {
        if (Math.random() < 0.18) this.spit(x + rand(-20, 20), y + rand(14, 30));
        if ((leak += dt) > 0.04) {
          leak = 0;
          this.smoke.add({ x: x + rand(-16, 16), y: y + rand(18, 30), z: rand(-4, 12), vx: rand(-10, 10), vy: rand(20, 45), life: rand(1.2, 1.8), size: rand(4, 6), grow: 2, dark: 0.9, opacity: 0.8, rise: 14, drag: 1.6, spin: rand(-0.5, 0.5), thin: 0.08 });
        }
        this.hooks.shake(1 + k * 2.5);
        return true;
      }
      blow();
      return false;
    });
    const blow = () => {
      this.hooks.time(0.1, 0.18, 1);
      this.lens?.punch(0.5, 0.003);
      this.lens?.ring(x, y + 16, 10, 330, 0.7, 27);
      this.lit(x, y, lin('#ff9a40'), 2.8);
      this.flash(x, y + 20, 16, lin('#ffe8c0'), 6, 170, 0.22);
      this.rays(x, y + 20, 260, 0.25);
      this.fireball(x, y + 4, 34, 18);
      for (let i = 0; i < 10; i++) {
        this.smoke.add({ x: x + rand(-22, 22), y: y + rand(24, 44), z: rand(0, 14), vx: rand(-50, 50), vy: rand(60, 120), delay: rand(0.3, 0.7), life: rand(3.4, 4.4), size: rand(12, 17), grow: 1.9, dark: 0.9, opacity: 0.85, rise: 30, drag: 1.4, spin: rand(-0.4, 0.4), thin: 0.1 });
      }
      this.spray(x, y + 18, 70, i => (i % 2 ? FIRE : EMBER), 170, 380, { glow: 6 });
      this.spray(x, y + 26, 30, EMBER, 30, 100, { gravity: -0.1, drag: 1, twinkle: 0.7, life: 2.4, glow: 4, size: 2 }, 1.2);
      this.plates(x, y + 16, h.paint, 18);
      this.wheelOff(x, y, facing);
      this.rocks(x, y, 8, 1.2);
      this.scar(x, 80, 'soot', 16);
      parts.forEach(({ o }, i) => this.fling(o, i === 0 ? -facing : facing, i === 0 ? 330 : 260, () => alive));
      const lean = -facing * WRECK.lean;
      this.anim.add((_dt, age) => {
        if (!alive) return false;
        const hop = Math.max(0, age * (0.7 - age)) * 150;
        h.body.position.y = rest.y + hop;
        this.hooks.moved();
        h.body.rotation.z = rest.tilt + lean * Math.min(1, age / 0.8) + Math.sin(age * 18) * 0.06 * Math.max(0, 1 - age / 1.2);
        const k = Math.min(1, age / 0.35);
        h.paint.forEach((m, i) => {
          m.color.copy(paint[i]!).lerp(WRECK.black, WRECK.char * k);
          m.emissive.copy(hot).multiplyScalar(0.8 * Math.max(0, 1 - age / 1.4));
        });
        return age < 1.6;
      });
      this.burn(x, y, () => alive);
      this.hooks.shake(14);
    };
    return () => {
      alive = false;
      for (const p of parts) {
        p.parent.add(p.o);
        p.o.position.copy(p.position);
        p.o.quaternion.copy(p.quaternion);
        p.o.scale.copy(p.scale);
      }
      for (const m of h.paint) m.emissive.setRGB(0, 0, 0);
      this.blazeLeft = 0;
    };
  }

  /** A part torn off and thrown, cartwheeling and trailing fire and smoke, bouncing once and lying where it stops. */
  private fling(o: THREE.Object3D, dir: number, speed: number, alive: () => boolean): void {
    this.parent.attach(o);
    const v = new THREE.Vector3(dir * rand(70, 130), speed, rand(-30, 30));
    const spin = new THREE.Vector3(rand(-4, 4), rand(-4, 4), dir * rand(8, 14));
    let landed = false;
    let trail = 0;
    const wake = this.wake({ width: 2.6, grow: 2.4, life: 2.4, rise: 8, dark: 0.85, opacity: 0.8 });
    this.anim.add((dt, age) => {
      if (!alive() || landed || age > 8) {
        wake.let();
        return false;
      }
      wake.add(o.position.x, o.position.y);
      this.hooks.moved();
      v.y -= GRAVITY * 1.2 * dt;
      o.position.addScaledVector(v, dt);
      o.rotation.x += spin.x * dt;
      o.rotation.y += spin.y * dt;
      o.rotation.z += spin.z * dt;
      if (age < 0.9 && (trail += dt) > 0.03) {
        trail = 0;
        this.fire.add({ x: o.position.x, y: o.position.y, z: o.position.z + 2, life: rand(0.3, 0.45), size: rand(3, 4), grow: 0.4, heat: 1, burn: 0.7, dark: 0.8, rise: 20, drag: 3, thin: 0.05 });
      }
      const floor = this.hooks.ground(o.position.x) + 2;
      if (v.y < 0 && o.position.y < floor) {
        o.position.y = floor;
        if (Math.abs(v.y) > 90) {
          v.y *= -0.35;
          v.x *= 0.5;
          spin.multiplyScalar(0.4);
          this.dust(o.position.x, floor, 0.4);
        } else landed = true;
      }
      return true;
    });
  }

  /** A road wheel knocked off the hull: it flies, bounces, and rolls away downhill. */
  private wheelOff(x: number, y: number, facing: number): void {
    const mesh = new THREE.Mesh(this.wheel, this.rubber);
    const r = 5.5;
    mesh.scale.setScalar(r);
    mesh.position.set(x, y + 10, 16);
    mesh.castShadow = true;
    this.parent.add(mesh);
    const dir = -facing * (Math.random() < 0.7 ? 1 : -1);
    const v = new THREE.Vector2(dir * rand(110, 160), rand(190, 250));
    let turn = -dir * 12;
    let trail = 0;
    this.anim.add((dt, age) => {
      const p = mesh.position;
      const slope = (this.hooks.ground(p.x + 2) - this.hooks.ground(p.x - 2)) / 4;
      v.y -= GRAVITY * 1.2 * dt;
      const floor = this.hooks.ground(p.x) + r;
      if (p.y <= floor + 0.5 && v.y <= 0) {
        if (v.y < -60) {
          v.y *= -0.4;
          v.x *= 0.8;
          this.dust(p.x, floor - r, 0.3);
        } else {
          v.y = 0;
          v.x = (v.x - GRAVITY * slope * 0.6 * dt) * Math.exp(-dt * 0.9);
        }
        turn = -v.x / r;
      }
      p.x += v.x * dt;
      p.y = Math.max(this.hooks.ground(p.x) + r, p.y + v.y * dt);
      mesh.rotation.z += turn * dt;
      this.hooks.moved();
      if (age < 1.4 && (trail += dt) > 0.05) {
        trail = 0;
        this.smoke.add({ x: p.x, y: p.y, z: 16, life: 1, size: 2.6, grow: 1.8, dark: 0.8, opacity: 0.6, rise: 8, drag: 2, thin: 0.12 });
      }
      if (age > 5.5) mesh.scale.setScalar(r * Math.max(0, 1 - (age - 5.5) / 0.5));
      if (age < 6) return true;
      mesh.removeFromParent();
      return false;
    });
  }

  /** A wreck burning: flames licking up from the hull, a column of black smoke leaning with the wind, and hot air. */
  private burn(x: number, y: number, alive: () => boolean): void {
    this.kindle(x, y + 24, lin('#ff7a28'), 130, 7);
    this.lens?.haze(x, y + 60, 10, 60, 7, 5);
    let flame = 0;
    let smoke = 0;
    this.anim.add((dt, age) => {
      if (!alive() || age > 8) return false;
      const strong = age < 4.5;
      if ((flame += dt) > (strong ? 0.045 : 0.1)) {
        flame = 0;
        this.fire.add({ x: x + rand(-18, 18), y: y + rand(14, 24), z: rand(-2, 14), vx: rand(-6, 6), vy: rand(24, 46), life: rand(0.6, 0.9), size: rand(7, 11) * (strong ? 1 : 0.7), grow: 0.35, heat: 1, burn: 0.75, dark: 0.9, rise: 100, drag: 2, tall: 1.5, spin: rand(-1, 1), thin: 0.06 });
        if (Math.random() < 0.25) this.throw({ x: x + rand(-12, 12), y: y + 26, vx: rand(-20, 20), vy: rand(40, 90), life: rand(0.8, 1.3), color: pick(EMBER), size: 1.8, stretch: 0.02, drag: 1.5, gravity: -0.05, glow: 4, twinkle: 0.6 });
      }
      if ((smoke += dt) > (strong ? 0.1 : 0.22)) {
        smoke = 0;
        this.smoke.add({ x: x + rand(-10, 10), y: y + 32, z: rand(0, 12), vx: rand(-8, 8), vy: rand(40, 60), life: rand(3.2, 4.2), size: rand(7, 10), grow: 2.6, dark: 0.93, opacity: strong ? 0.88 : 0.6, rise: 16, drag: 1.2, spin: rand(-0.4, 0.4), thin: 0.06 });
      }
      this.hold(0.2);
      return true;
    });
  }

  /** A pop inside a dying tank: a spit of flame and sparks. */
  private spit(x: number, y: number): void {
    this.fire.add({ x, y, z: 14, vx: rand(-20, 20), vy: rand(30, 60), life: 0.45, size: rand(4, 6), grow: 0.6, heat: 1, burn: 0.6, dark: 0.85, rise: 40, drag: 3, thin: 0.05 });
    for (let i = 0; i < 7; i++) {
      const a = rand(0, TAU);
      const v = rand(70, 160);
      this.throw({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(0.3, 0.5), color: pick(FIRE), size: 1.8, stretch: 0.04, drag: 3, gravity: 0.6, glow: 5, cool: 0.04 });
    }
    this.lit(x, y, lin('#ffb060'), 0.6);
  }

  /** Torn plates of armour in the tank's own colours, tumbling out trailing smoke and lying where they land. */
  private plates(x: number, y: number, paint: THREE.MeshPhysicalMaterial[], n: number): void {
    const count = Math.round(n * this.scale);
    const mesh = new THREE.InstancedMesh(this.shard, this.armour, count);
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    this.parent.add(mesh);
    const colors = [...paint.map(m => m.color.clone()), new THREE.Color('#3a3d44'), new THREE.Color('#2a2622')];
    for (let i = 0; i < count; i++) mesh.setColorAt(i, colors[i % colors.length]!);
    this.tumble(mesh, x, y, count, 1.5, () => new THREE.Vector3(rand(3, 6), rand(2.4, 4.5), rand(2, 3.5)), (px, py, pz) => {
      this.smoke.add({ x: px, y: py, z: pz, life: rand(0.8, 1.1), size: rand(2, 2.8), grow: 1.8, dark: 0.85, opacity: 0.55, rise: 6, drag: 2.5, thin: 0.15 });
    }, false, 3.5);
  }

  /* -------------------------------------------------------------- building blocks */

  /** Throws a spark; one heavy enough to fall comes to rest where its path meets the ground. */
  private throw(s: Spark): void {
    if ((s.gravity ?? 0.5) > 0.25) s.land = this.landing(s);
    this.sparks.add(s);
  }

  /** When a thrown spark first touches the ground, from its closed-form path. */
  private landing(s: Spark): number {
    const k = Math.max(s.drag ?? 1.2, 0.0001);
    const gx = this.windForce.value / k;
    const gy = (-GRAVITY * (s.gravity ?? 0.5)) / k;
    const at = (t: number): [number, number] => {
      const e = (1 - Math.exp(-k * t)) / k;
      return [s.x + gx * t + (s.vx - gx) * e, s.y + gy * t + (s.vy - gy) * e];
    };
    const above = (t: number) => {
      const [px, py] = at(t);
      return py > this.hooks.ground(px) + 1;
    };
    let lo = 0;
    for (let t = 0.04; t < s.life; t += 0.04) {
      if (above(t)) {
        lo = t;
        continue;
      }
      let hi = t;
      for (let i = 0; i < 5; i++) {
        const mid = (lo + hi) / 2;
        if (above(mid)) lo = mid;
        else hi = mid;
      }
      return lo;
    }
    return 1e4;
  }

  /** A fan of sparks out of a blast; they streak and cool, and those that fall rest as embers where they land. */
  private spray(x: number, y: number, n: number, palette: readonly RGB[] | ((i: number) => readonly RGB[]), lo: number, hi: number, o: Partial<Spark> = {}, spread = 1.25): void {
    for (let i = 0; i < n * this.scale; i++) {
      const a = Math.PI / 2 + rand(-spread, spread);
      const v = rand(lo, hi);
      const colors = typeof palette === 'function' ? palette(i) : palette;
      this.throw({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(0.8, 1.4), color: pick(colors), size: rand(2.2, 3.4), stretch: 0.045, drag: 1.6, gravity: 0.9, glow: 5, cool: 0.08, ...o });
    }
  }

  /** Grit and clods kicked out of the ground: solid specks in the soil's colour that arc out and land. */
  private dirt(x: number, y: number, n: number, s: number, cone = 1.3): void {
    for (let i = 0; i < n * this.scale; i++) {
      const a = Math.PI / 2 + rand(-cone, cone);
      const v = rand(80, 250) * s;
      this.throw({ x: x + rand(-4, 4), y: y + 3, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(1.2, 1.8), color: times(this.soil, rand(0.35, 0.8)), size: rand(1.8, 3.6), stretch: 0.01, drag: 1.1, gravity: 1, solid: 1, shrink: 0.15 });
    }
  }

  /** A skirt of dust running out along the ground. */
  private dust(x: number, y: number, s: number): void {
    for (let i = 0; i < 8 * s; i++) {
      const side = i % 2 ? 1 : -1;
      this.smoke.add({ x: x + side * rand(4, 12), y: y + 2, z: rand(-4, 12), vx: side * rand(90, 170) * Math.sqrt(s), vy: rand(4, 16), life: rand(1.2, 1.7), size: rand(6, 9) * Math.sqrt(s), grow: 1.5, tint: this.soil, opacity: 0.7, rise: 3, drag: 2.6, spin: rand(-0.5, 0.5), thin: 0.1 });
    }
  }

  /** Lightning from a to b, re-struck along a fresh path every few hundredths of a second, with `forks` branches. */
  private zap(ax: number, ay: number, bx: number, by: number, width: number, life: number, glow: RGB, forks = 1, delay = 0, core = 7): void {
    const bolts = [new Bolt(this.parent, glow, core, 5), ...Array.from({ length: forks }, () => new Bolt(this.parent, glow, core * 0.7, 4))];
    for (const b of bolts) this.glow(b.mesh).visible = false;
    let next = 0;
    this.anim.add((_dt, age) => {
      const t = age - delay;
      if (t < 0) return true;
      if (t >= life) {
        for (const b of bolts) b.dispose();
        return false;
      }
      if (t >= next) {
        next = t + rand(0.03, 0.06);
        const pts = bolts[0]!.strike(ax, ay, bx, by, width);
        const n = pts.length / 2;
        for (let i = 1; i < bolts.length; i++) {
          const j = Math.floor(rand(0.15, 0.75) * n);
          const sx = pts[j * 2]!;
          const sy = pts[j * 2 + 1]!;
          const a = Math.atan2(by - ay, bx - ax) + rand(-0.9, 0.9);
          const len = Math.hypot(bx - ax, by - ay) * rand(0.2, 0.42);
          bolts[i]!.strike(sx, sy, sx + Math.cos(a) * len, sy + Math.sin(a) * len, width * 0.55);
        }
      }
      const fade = (1 - t / life) ** 0.7;
      for (const b of bolts) {
        b.mesh.visible = true;
        b.alpha = fade * (Math.random() < 0.22 ? 0.3 : 1);
      }
      return true;
    });
    this.hold(delay + life);
  }

  /** A bubble of plasma that swells to `reach`, crackling, then bursts. */
  private dome(x: number, y: number, reach: number, life: number, color: RGB): void {
    const material = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Vector3(...color) }, uAlpha: { value: 1 }, uCloud: { value: this.cloud }, uTime: this.clock },
      vertexShader: /* glsl */ `
        varying vec3 vNormal;
        varying vec3 vView;
        varying vec3 vLocal;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vView = normalize(-mv.xyz);
          vLocal = position;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uAlpha;
        uniform sampler2D uCloud;
        uniform float uTime;
        varying vec3 vNormal;
        varying vec3 vView;
        varying vec3 vLocal;
        void main() {
          float rim = pow(1.0 - abs(dot(vNormal, vView)), 2.4);
          float f = texture2D(uCloud, vLocal.xy * 0.55 + vLocal.z * 0.3 + vec2(uTime * 0.9, -uTime * 0.6)).g;
          float vein = 1.0 - smoothstep(0.0, 0.05, abs(f - 0.5));
          gl_FragColor = vec4(uColor * (rim * 3.5 + vein * (0.5 + rim * 4.0) + 0.06), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb * uAlpha, 0.0);
        }`,
      ...PREMULTIPLIED,
    });
    const mesh = this.glow(new THREE.Mesh(this.sphere, material));
    mesh.position.set(x, y, 8);
    mesh.renderOrder = 21;
    this.parent.add(mesh);
    this.anim.add((_dt, age) => {
      const k = Math.min(1, age / life);
      const swell = 1 - (1 - Math.min(1, k / 0.35)) ** 3;
      mesh.scale.setScalar(reach * (0.15 + 0.85 * swell) * (1 + 0.12 * Math.max(0, k - 0.6)));
      material.uniforms.uAlpha!.value = (k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4) * (0.85 + 0.15 * Math.random());
      if (k < 1) return true;
      mesh.removeFromParent();
      material.dispose();
      return false;
    });
    this.hold(life);
  }

  /** Real chunks of rock thrown out of the crater, tumbling with a trail of dust, or of fire if they are lava. */
  private rocks(x: number, y: number, n: number, s: number, lava = false): void {
    const count = Math.round(n * this.scale);
    const mesh = new THREE.InstancedMesh(this.rockShapes[lava ? 1 : 0]!, lava ? this.lavaRock : this.dirtRock, count);
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    if (lava) this.glow(mesh);
    this.parent.add(mesh);
    const trail = lava
      ? (px: number, py: number, pz: number) => this.fire.add({ x: px, y: py, z: pz, life: rand(0.5, 0.75), size: rand(2.6, 3.6), grow: 0.5, heat: 1, burn: 0.6, dark: 0.9, rise: 24, drag: 3, thin: 0.12 })
      : (px: number, py: number, pz: number) => this.smoke.add({ x: px, y: py, z: pz, life: rand(0.7, 1), size: rand(2, 2.8), grow: 1.5, tint: this.soil, opacity: 0.6, rise: 4, drag: 3, thin: 0.2 });
    this.tumble(mesh, x, y, count, s, () => new THREE.Vector3().setScalar(rand(1.8, 3.4) * Math.sqrt(s)), trail, lava);
  }

  /** Throws the instances of `mesh` out of a blast; each tumbles with its trail, lands and sinks from sight. */
  private tumble(mesh: THREE.InstancedMesh, x: number, y: number, n: number, s: number, size: () => THREE.Vector3, trail: (x: number, y: number, z: number) => void, upward = false, life = 2.6): void {
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const scaled = new THREE.Vector3();
    const pieces = Array.from({ length: n }, () => {
      const a = upward ? Math.PI / 2 + rand(-0.7, 0.7) : rand(0.3, Math.PI - 0.3);
      const v = rand(120, 250) * s;
      return {
        p: new THREE.Vector3(x + rand(-4, 4), y + 4, rand(-6, 14)), v: new THREE.Vector3(Math.cos(a) * v, Math.sin(a) * v, rand(-40, 40)),
        r: new THREE.Vector3(rand(0, 6), rand(0, 6), rand(0, 6)), w: new THREE.Vector3(rand(-9, 9), rand(-9, 9), rand(-9, 9)),
        size: size(), rest: 0,
      };
    });
    let shed = 0;
    this.anim.add((dt, age) => {
      const drop = (shed += dt) > 0.04;
      if (drop) shed = 0;
      pieces.forEach((p, i) => {
        if (!p.rest) {
          p.v.y -= GRAVITY * 1.1 * dt;
          p.p.addScaledVector(p.v, dt);
          p.r.addScaledVector(p.w, dt);
          if (drop) trail(p.p.x, p.p.y, p.p.z);
          const floor = this.hooks.ground(p.p.x);
          if (p.v.y < 0 && p.p.y < floor) {
            p.p.y = floor;
            p.rest = age;
          }
        }
        const sink = p.rest ? Math.max(0, 1 - Math.max(0, age - p.rest - (life - 1.2)) / 0.6) : 1;
        m4.compose(p.p, q.setFromEuler(e.set(p.r.x, p.r.y, p.r.z)), scaled.copy(p.size).multiplyScalar(sink));
        mesh.setMatrixAt(i, m4);
      });
      mesh.instanceMatrix.needsUpdate = true;
      this.hooks.moved();
      if (age < life + 0.6) return true;
      mesh.removeFromParent();
      mesh.dispose();
      return false;
    });
  }

  /** A mark left on the ground for `life` seconds; it settles into the crater as the crater is dug. */
  private scar(x: number, radius: number, mark: Mark, life: number, tint: RGB = [0, 0, 0]): void {
    const scar = new Scar(this.parent, this.cloud, x, radius, mark, tint, this.daylight, FRONT);
    if (mark === 'lava' || mark === 'plasma') this.glow(scar.mesh);
    scar.life = life;
    this.anim.add((_dt, age) => {
      scar.age = age;
      scar.fit(this.hooks.surface);
      if (age < life) return true;
      scar.dispose();
      return false;
    });
    if (mark === 'lava' || mark === 'plasma') this.hold(life * 0.6);
  }

  /** The gun's flash: tongues of flame along the barrel, brighter than white at the root. */
  private blossom(x: number, y: number, z: number, angle: number, size: number, color: RGB, power: number, life: number): void {
    const material = new THREE.MeshBasicMaterial({ map: this.flameMap, color: new THREE.Color(...times(color, power)), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const mesh = this.glow(new THREE.Mesh(this.flame, material));
    mesh.position.set(x, y, z + 2);
    mesh.rotation.z = angle;
    mesh.renderOrder = 23;
    this.parent.add(mesh);
    this.anim.add((_dt, age) => {
      const k = Math.min(1, age / life);
      mesh.scale.set(size * (0.7 + 0.5 * k), size * 0.45 * (1 - 0.4 * k), 1);
      material.opacity = (1 - k) ** 1.5;
      if (k < 1) return true;
      mesh.removeFromParent();
      material.dispose();
      return false;
    });
    this.flash(x, y, z + 3, color, power, size * 1.6, life * 1.6);
  }

  /** A ball of light brighter than white; the glow pass spreads it far past its edge. */
  private flash(x: number, y: number, z: number, color: RGB, power: number, size: number, life: number): void {
    const material = new THREE.SpriteMaterial({ map: this.glowMap, color: new THREE.Color(...times(color, power)), transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending });
    const sprite = this.glow(new THREE.Sprite(material));
    sprite.position.set(x, y, z);
    sprite.renderOrder = 22;
    this.parent.add(sprite);
    this.anim.add((_dt, age) => {
      const k = Math.min(1, age / life);
      sprite.scale.setScalar(size * (0.55 + 0.45 * Math.sqrt(k)));
      material.opacity = (1 - k) ** 2;
      if (k < 1) return true;
      sprite.removeFromParent();
      material.dispose();
      return false;
    });
    this.hold(life);
  }

  /** The cartoon instant of impact: a hard-edged star of light, there for a couple of frames. */
  private star(x: number, y: number, size: number, life: number): void {
    const material = new THREE.SpriteMaterial({ map: this.starMap, color: new THREE.Color(2.6, 2.3, 1.8), transparent: true, depthWrite: false, depthTest: false, rotation: rand(0, TAU) });
    const sprite = this.glow(new THREE.Sprite(material));
    sprite.position.set(x, y, 18);
    sprite.renderOrder = 23;
    this.parent.add(sprite);
    this.anim.add((_dt, age) => {
      const k = Math.min(1, age / life);
      sprite.scale.setScalar(size * (0.75 + 0.35 * Math.sqrt(k)));
      material.opacity = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
      if (k < 1) return true;
      sprite.removeFromParent();
      material.dispose();
      return false;
    });
  }

  /** Glare spikes for the instant of the biggest blasts, turning a little as they fade. */
  private rays(x: number, y: number, size: number, life: number): void {
    const material = new THREE.SpriteMaterial({ map: this.raysMap, color: new THREE.Color(4, 3.6, 3), transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, rotation: rand(0, TAU) });
    const sprite = this.glow(new THREE.Sprite(material));
    sprite.position.set(x, y, 20);
    sprite.renderOrder = 23;
    this.parent.add(sprite);
    this.anim.add((dt, age) => {
      const k = Math.min(1, age / life);
      sprite.scale.setScalar(size * (0.6 + 0.4 * k));
      material.rotation += dt * 0.5;
      material.opacity = (1 - k) ** 2;
      if (k < 1) return true;
      sprite.removeFromParent();
      material.dispose();
      return false;
    });
  }

  /** Throws the blast's light onto the ground and the tanks for a moment. */
  private lit(x: number, y: number, color: RGB, strength: number): void {
    if (strength * 80 < this.blastLevel) return;
    this.blast.position.set(x, y + 30, 46);
    this.blast.color.setRGB(...color);
    this.blastLevel = strength * 80;
  }

  /** A fire's own light that stays and flickers for `seconds`. */
  private kindle(x: number, y: number, color: RGB, level: number, seconds: number): void {
    this.blaze.position.set(x, y, 40);
    this.blaze.color.setRGB(...color);
    this.blazeLevel = level;
    this.blazeLeft = Math.max(this.blazeLeft, seconds);
  }

  /** Runs `then` after `seconds` of show time. */
  private after(seconds: number, then: () => void): void {
    this.anim.add((_dt, age) => {
      if (age < seconds) return true;
      then();
      return false;
    });
  }
}

/** A spiky star for the cartoon instant of impact: hard edges, white at the heart, yellow at the tips. */
function starTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 256, (x, w) => {
    x.translate(w / 2, w / 2);
    x.beginPath();
    const points = 24;
    for (let i = 0; i < points; i++) {
      const a = (i / points) * TAU;
      const r = (i % 2 ? 0.38 : i % 4 === 0 ? 1 : 0.74) * (w / 2) * (0.9 + Math.random() * 0.1);
      x.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    x.closePath();
    const g = x.createRadialGradient(0, 0, 0, 0, 0, w / 2);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.42, '#fffbea');
    g.addColorStop(0.7, '#ffe48a');
    g.addColorStop(1, '#ffb43a');
    x.fillStyle = g;
    x.fill();
  });
}

/** The gun's flash: a long tongue of flame along the barrel and two shorter ones angled off it, hot at the root. */
function flameTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 128, (x, _w, h) => {
    x.globalCompositeOperation = 'lighter';
    const lobe = (at: number, len: number, wide: number, angle: number, a: number) => {
      x.save();
      x.translate(6, h / 2);
      x.rotate(angle);
      x.translate(at, 0);
      x.scale(len, wide);
      const g = x.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, `rgba(255,255,255,${a})`);
      g.addColorStop(0.35, `rgba(255,236,170,${a * 0.85})`);
      g.addColorStop(0.7, `rgba(255,150,60,${a * 0.4})`);
      g.addColorStop(1, 'rgba(255,90,20,0)');
      x.fillStyle = g;
      x.beginPath();
      x.arc(0, 0, 1, 0, TAU);
      x.fill();
      x.restore();
    };
    lobe(110, 120, 22, 0, 1);
    lobe(46, 52, 14, 0.62, 0.75);
    lobe(46, 52, 14, -0.62, 0.75);
    lobe(16, 26, 34, 0, 1);
  });
}

/** Glare spikes for the instant of a big blast. */
function raysTexture(): THREE.CanvasTexture {
  return canvasTexture(512, 512, (x, w) => {
    x.translate(w / 2, w / 2);
    x.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * TAU + rand(-0.08, 0.08);
      const len = (w / 2) * rand(0.4, 1);
      const wide = rand(0.008, 0.02);
      const g = x.createLinearGradient(0, 0, Math.cos(a) * len, Math.sin(a) * len);
      g.addColorStop(0, 'rgba(255,255,255,0.8)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g;
      x.beginPath();
      x.moveTo(0, 0);
      x.lineTo(Math.cos(a - wide) * len, Math.sin(a - wide) * len);
      x.lineTo(Math.cos(a + wide) * len, Math.sin(a + wide) * len);
      x.closePath();
      x.fill();
    }
  });
}

/** A torn plate of armour: a jagged outline with a little thickness. */
function shardGeo(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  [1, 0.5, 0.95, 0.6, 0.85, 0.4, 1, 0.55].forEach((r, i, all) => {
    const a = (i / all.length) * TAU;
    if (i) shape.lineTo(Math.cos(a) * r, Math.sin(a) * r * 0.75);
    else shape.moveTo(Math.cos(a) * r, Math.sin(a) * r * 0.75);
  });
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: false });
  g.center();
  return g;
}

/** A road wheel: a dark rubber tyre round a grey hub, its axle along z. */
function wheelGeo(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(1, 1, 0.7, 20, 1);
  g.rotateX(Math.PI / 2);
  return paint(g, (p, n, c) => c.set(Math.abs(n.z) > 0.5 && Math.hypot(p.x, p.y) < 0.7 ? '#9aa0a8' : '#26282c'));
}
