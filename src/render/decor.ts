import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MAP, plankSlot, plankX, type Layout } from '../engine/map.ts';
import type { Scenario } from '../engine/scenarios.ts';
import type { Biome } from './biomes.ts';
import { BACK, FRONT, type Land } from './land.ts';
import { blobGeo, cactusGeo, pineGeo, rockGeo, treeGeo } from './models.ts';
import { signpost } from './props.ts';
import { siteFor, type Landmarks, type Quality, type Site, type SiteContext, type Swayer } from './sites/index.ts';
import {
  bare, canvasTexture, clamp01, instanced, mergeStatic, mesh, paint, placementMatrix, radialTexture, random, standard,
  vertexColored, type Placement,
} from './util.ts';

export type { Quality } from './sites/index.ts';

const DEPTH = FRONT - BACK;
const C = (h: string) => new THREE.Color(h);

interface Swaying { mesh: THREE.InstancedMesh; items: (Swayer & { sink?: boolean; knock?: number })[] }

/** Everything around the fight: sky, plants, rocks and the map's landmarks, and the wind cues among them. */
export class Decor {
  readonly group = new THREE.Group();
  private readonly still = new THREE.Group();
  private readonly swaying: Swaying[] = [];
  private readonly sinking: Swaying[] = [];
  private readonly anchored: { prop: THREE.Object3D; x: number; y: number; z: number }[] = [];
  private readonly planks: THREE.InstancedMesh;
  private readonly plankItems: Placement[];
  /** Each plank's dip under load and how fast it is moving, for a springy deck. */
  private readonly give: { y: number; v: number; live: boolean }[];
  private time = 0;
  private readonly landmarks: Landmarks;
  private readonly leaves: THREE.Mesh[] = [];
  private readonly r = random(7);
  private readonly land: Land;
  private readonly layout: Layout;
  private readonly biome: Biome;
  private snow: THREE.Points | null = null;
  private wind = 0;

  constructor(scene: THREE.Scene, land: Land, scenario: Scenario, quality: Quality, layout: Layout, biome: Biome) {
    this.land = land;
    this.layout = layout;
    this.biome = biome;
    scene.add(this.group);
    this.group.add(this.still);
    const site = siteFor(layout.id);
    const ctx: SiteContext = {
      scene, group: this.group, still: this.still, land, layout, biome, quality, r: this.r,
      track: (m, items, o) => this.track(m, items, o),
      anchor: prop => this.anchored.push({ prop, x: prop.position.x, y: prop.position.y, z: prop.position.z }),
      bare: x => this.bare(x),
    };
    this.addSky(scene, site);
    site.sky?.(ctx);
    this.addPlants(site, quality);
    this.addRocks(site);
    this.landmarks = site.build(ctx);
    this.planks = this.landmarks.planks;
    const { deck } = layout;
    this.plankItems = Array.from({ length: deck.count }, (_, i) =>
      ({ x: plankX(deck, i), y: deck.y, z: 0, ry: (this.r() - 0.5) * 0.07, rz: (this.r() - 0.5) * 0.05, rx: (this.r() - 0.5) * 0.04 }));
    this.plankItems.forEach((o, i) => this.planks.setMatrixAt(i, placementMatrix(o)));
    this.give = this.plankItems.map(() => ({ y: 0, v: 0, live: true }));
    this.addSandbags(scenario);
    signpost(this.still, site.sign.text, site.sign.x, land.heightAt(site.sign.x, site.sign.z), site.sign.z);
    this.addLeaves();
    if (biome.snow) this.addSnow(quality);
    mergeStatic(this.still);
  }

  /** Wind cues: the sock, plants and whatever else the map sways or spins. */
  setWind(wind: number): void {
    this.wind = wind;
    const strength = Math.min(1, Math.abs(wind));
    const sock = this.landmarks.sock;
    sock.rotation.y = wind < 0 ? Math.PI : 0;
    sock.children.forEach((seg, i) => {
      const len = 5.2 + strength * 2.6;
      seg.scale.y = len / 7.8;
      seg.rotation.z = -Math.PI / 2 - (1 - strength) * 0.45 * (i / 6);
      seg.position.set(len * (i + 0.5) * (0.86 + strength * 0.14), -(1 - strength) * i * i * 0.7 - i * 0.25, Math.sin(i * 1.3) * 0.7);
    });
    this.landmarks.wind?.(wind);
    for (const s of this.swaying) this.place(s);
  }

  /** Hides plants and props whose ground was blown away. */
  refreshGround(): void {
    for (const s of [...this.swaying, ...this.sinking]) this.place(s);
    for (const a of this.anchored) a.prop.visible = this.land.heightAt(a.x, a.z) > a.y - 1.5;
  }

  /** Plants near a blast are knocked away from it and stay bent for the rest of the fight. */
  blast(x: number, y: number, radius: number): void {
    const reach = radius * 1.5;
    for (const s of this.swaying) {
      let bent = false;
      for (const o of s.items) {
        const d = Math.hypot(o.x - x, o.y - y, o.z);
        if (d >= reach) continue;
        const push = (1 - d / reach) * 0.8 * (o.x < x ? 1 : -1);
        if (Math.abs(push) > Math.abs(o.knock ?? 0)) o.knock = push;
        bent = true;
      }
      if (bent) this.place(s);
    }
  }

  /** A new fight: every plant stands straight again. */
  straighten(): void {
    for (const s of this.swaying) for (const o of s.items) o.knock = 0;
  }

  setPlanks(live: boolean[]): void {
    const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    live.forEach((on, i) => {
      Object.assign(this.give[i]!, { y: 0, v: 0, live: on });
      this.planks.setMatrixAt(i, on ? placementMatrix(this.plankItems[i]!) : hidden);
    });
    this.planks.instanceMatrix.needsUpdate = true;
  }

  breakPlank(index: number): THREE.Matrix4 {
    const m = placementMatrix({ ...this.plankItems[index]!, y: this.layout.deck.y + this.give[index]!.y }, new THREE.Matrix4());
    this.give[index]!.live = false;
    this.planks.setMatrixAt(index, new THREE.Matrix4().makeScale(0, 0, 0));
    this.planks.instanceMatrix.needsUpdate = true;
    return m;
  }

  /** How far the deck under x has dipped right now; zero off the deck. */
  sagAt(x: number): number {
    const i = plankSlot(this.layout.deck, x);
    return i >= 0 && this.give[i]!.live ? this.give[i]!.y : 0;
  }

  /**
   * Planks dip under the tanks on the deck and spring back after they roll on: a rope bridge sways,
   * the trestle barely flexes and ice slabs bob on the lake even with nothing on them. True if a plank that casts a
   * shadow moved, so the shadows need redrawing.
   */
  bear(loads: number[], dt: number): boolean {
    this.time += dt;
    const { give, spread, bob } = this.biome.deck;
    let changed = false;
    this.plankItems.forEach((item, i) => {
      const g = this.give[i]!;
      if (!g.live) return;
      let target = bob * Math.sin(this.time * 1.4 + i * 1.9);
      for (const x of loads) target -= give * Math.exp(-(((item.x - x) / spread) ** 2));
      g.v += ((target - g.y) * 140 - g.v * 7) * dt;
      g.y += g.v * dt;
      if (Math.abs(g.v) < 1e-3 && Math.abs(target - g.y) < 1e-3) return;
      const tilt = bob ? (this.give[i + 1]?.y ?? g.y) - (this.give[i - 1]?.y ?? g.y) : 0;
      this.planks.setMatrixAt(i, placementMatrix({ ...item, y: item.y + g.y, rz: (item.rz ?? 0) + tilt * 0.05 }));
      changed = true;
    });
    if (changed) this.planks.instanceMatrix.needsUpdate = true;
    return changed && this.planks.castShadow;
  }

  get plankGeometry(): THREE.BufferGeometry {
    return this.planks.geometry;
  }

  get plankMaterial(): THREE.Material {
    return this.planks.material as THREE.Material;
  }

  animate(dt: number): void {
    this.landmarks.animate?.(dt, this.wind);
    for (const leaf of this.leaves) {
      leaf.position.x += dt * this.wind * 60;
      leaf.position.y += Math.sin(leaf.position.x * 0.05) * dt * 6;
      leaf.rotation.x += dt * 2;
      leaf.rotation.z += dt * 1.3;
      if (leaf.position.x > MAP.maxX) leaf.position.x = MAP.minX;
      if (leaf.position.x < MAP.minX) leaf.position.x = MAP.maxX;
    }
    if (this.snow) {
      const p = this.snow.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        let x = p.getX(i) + dt * (this.wind * 70 + Math.sin(p.getY(i) * 0.05 + i) * 6);
        let y = p.getY(i) - dt * (16 + (i % 7) * 3);
        if (y < SNOW_BOX.bottom) y += SNOW_BOX.top - SNOW_BOX.bottom;
        if (x > SNOW_BOX.right) x -= SNOW_BOX.right - SNOW_BOX.left;
        if (x < SNOW_BOX.left) x += SNOW_BOX.right - SNOW_BOX.left;
        p.setXY(i, x, y);
      }
      p.needsUpdate = true;
    }
  }

  /** Flooded ground and hard rock stay bare. */
  private bare(x: number): boolean {
    const { rock, water } = this.layout;
    return this.land.heightAt(x) < water + 2 || rock.some(r => x > r.from - 4 && x < r.to + 4);
  }

  /** Flakes falling through the arena and drifting with the wind. */
  private addSnow(quality: Quality): void {
    const count = { high: 900, medium: 600, low: 300 }[quality];
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions.set([
        SNOW_BOX.left + this.r() * (SNOW_BOX.right - SNOW_BOX.left),
        SNOW_BOX.bottom + this.r() * (SNOW_BOX.top - SNOW_BOX.bottom),
        BACK + this.r() * (FRONT + 160 - BACK),
      ], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const flake = radialTexture([[0, 'rgba(255,255,255,1)'], [0.45, 'rgba(255,255,255,.85)'], [1, 'rgba(255,255,255,0)']], 64);
    this.snow = new THREE.Points(geo, new THREE.PointsMaterial({ map: flake, size: 3.4, transparent: true, depthWrite: false, opacity: 0.9 }));
    this.snow.frustumCulled = false;
    this.group.add(this.snow);
  }

  private place(s: Swaying): void {
    const m = new THREE.Matrix4();
    const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    s.items.forEach((o, i) => {
      const ground = this.land.heightAt(o.x, o.z);
      const dug = o.sink !== false && ground < o.y - 1.5 - (o.sy ?? o.s ?? 1) * 0.2;
      s.mesh.setMatrixAt(i, dug ? hidden : placementMatrix({ ...o, rz: (o.rz ?? 0) - this.wind * o.lean + (o.knock ?? 0) }, m));
    });
    s.mesh.instanceMatrix.needsUpdate = true;
  }

  private track(mesh: THREE.InstancedMesh, items: Swayer[], { sway = true, sink = true } = {}): void {
    const entry: Swaying = { mesh, items: items.map(o => ({ ...o, sink })) };
    (sway ? this.swaying : this.sinking).push(entry);
  }

  private addSky(scene: THREE.Scene, site: Site): void {
    const sun = new THREE.Sprite(new THREE.SpriteMaterial({
      map: radialTexture([[0, '#fffef4'], [0.1, '#fff3c6'], [0.28, '#ffdb93cc'], [0.55, '#ffc07a40'], [1, '#ffb07000']]),
      fog: false, depthWrite: false, transparent: true,
    }));
    sun.position.set(700, 700, -2400);
    sun.scale.set(1100, 1100, 1);
    scene.add(sun);
    const textures = [1, 2, 3, 4].map(cloudTexture);
    const cloud = (x: number, y: number, z: number, s: number, opacity = 1) => {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: textures[Math.floor(this.r() * 4)]!, transparent: true, depthWrite: false, opacity }));
      sprite.position.set(x, y, z);
      sprite.scale.set(s, s / 2, 1);
      scene.add(sprite);
    };
    for (const [x, y, z, s] of [[-620, 420, -900, 560], [240, 520, -1300, 700], [760, 330, -800, 480], [-200, 300, -600, 340], [480, 250, -500, 300], [-860, 220, -1100, 520]] as const) cloud(x, y, z, s);
    for (let i = 0; i < 16; i++) cloud(-1500 + this.r() * 3000, -330 - this.r() * 150, -300 - this.r() * 1300, 600 + this.r() * 500, 0.95);
    for (let i = 0; i < 4; i++) cloud(-700 + this.r() * 1400, -300 - this.r() * 60, 180 + this.r() * 200, 380 + this.r() * 220, 0.9);
    this.island(site, -1050, 140, -1300, 2.1);
    this.island(site, 1150, 40, -1500, 2.5);
  }

  private island(site: Site, x: number, y: number, z: number, s: number): void {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.scale.setScalar(s);
    this.group.add(g);
    const { rock: [base, light], cap: [capTop, capSide] } = this.biome.island;
    const under = rockGeo(91 + x, { flat: 1.3, moss: 0, base, light });
    under.scale(36, 40, 22);
    under.translate(0, -26, 0);
    mesh(under, vertexColored(), g, false, false).rotation.x = Math.PI;
    const cap = blobGeo(7, 0.1, 2);
    cap.scale(38, 6, 24);
    mesh(paint(cap, (_p, n, c) => void c.set(n.y > 0.3 ? capTop : capSide)), vertexColored(), g, false, false).position.y = 2;
    site.island(g, Math.abs(x));
  }

  private addPlants(site: Site, quality: Quality): void {
    const top = (x: number, z = 0) => this.land.heightAt(x, z);
    const slope = (x: number) => (top(x + 1.5) - top(x - 1.5)) / 3;
    const kind = this.biome.plants;
    const snowy = kind === 'snowy';
    const shapes = kind === 'cactus'
      ? [cactusGeo(11, 1), cactusGeo(23, 1.1), cactusGeo(37, 0.8, true), cactusGeo(5, 1.1), cactusGeo(9, 0.9, true)]
      : snowy ? [pineGeo(13, 1.1, true), pineGeo(21, 0.95, true), pineGeo(29, 1.2, true), pineGeo(5, 1, true), pineGeo(9, 1.2, true)]
        : [treeGeo(11, 1), treeGeo(23, 1.15), treeGeo(37, 0.9), pineGeo(5, 1), pineGeo(9, 1.2)];
    const treeMat = vertexColored({ roughness: 0.85 });
    const groups: Swayer[][] = shapes.map(() => []);
    for (const [x, z, k, s] of site.trees) groups[k]!.push({ x, y: top(x, z) - 2, z, s: s * 1.5, ry: this.r() * 6, lean: 0.06 });
    groups.forEach((list, k) => list.length && this.track(instanced(shapes[k]!, treeMat, list, this.group), list));

    const bush = mergeGeometries([0, 1, 2].map(k => {
      const g = blobGeo(80 + k, 0.22);
      g.scale(6 - k, 5 - k * 0.8, 6 - k);
      g.translate(k * 4.5 - 4, k === 1 ? 2 : 0, (k - 1) * 2);
      const d = C(this.biome.bush[0]);
      const l = C(this.biome.bush[1]);
      return bare(paint(g, (p, n, c) => void c.copy(d).lerp(l, clamp01(p.y / 7 + 0.4 + n.y * 0.2))));
    }));
    const bushes: Swayer[] = [];
    for (let i = 0; i < 40; i++) {
      const x = MAP.minX + 8 + this.r() * (MAP.maxX - MAP.minX - 16);
      if (this.bare(x) || Math.abs(slope(x)) > 0.6) continue;
      const z = BACK + 6 + this.r() * 70;
      bushes.push({ x, y: top(x, z), z, s: 0.8 + this.r() * 0.7, ry: this.r() * 6, lean: 0.03 });
    }
    this.track(instanced(bush, vertexColored({ roughness: 0.9 }), bushes, this.group), bushes);

    const blade = new THREE.BufferGeometry();
    const levels = [[0, 0.5, 0], [0.36, 0.4, 0.06], [0.7, 0.24, 0.18], [1, 0, 0.34]] as const;
    const P: number[] = [];
    const CC: number[] = [];
    const I: number[] = [];
    const root = C(this.biome.blades.root);
    const tip = C(this.biome.blades.tip);
    levels.forEach(([h, w, zz], i) => {
      P.push(-w / 2, h, zz, w / 2, h, zz);
      const c = root.clone().lerp(tip, h);
      CC.push(c.r, c.g, c.b, c.r, c.g, c.b);
      if (i < levels.length - 1) I.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    });
    blade.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    blade.setAttribute('color', new THREE.Float32BufferAttribute(CC, 3));
    blade.setIndex(I);
    blade.computeVertexNormals();
    const count = Math.round({ high: 9000, medium: 4500, low: 1800 }[quality] * this.biome.blades.density);
    const grass: Swayer[] = [];
    while (grass.length < count) {
      const x = MAP.minX + 1 + this.r() * (MAP.maxX - MAP.minX - 2);
      if (this.bare(x) || Math.abs(slope(x)) > 0.7) continue;
      const z = BACK + 2 + this.r() * (DEPTH - 3.4);
      const h = 3.2 + this.r() * 4.2;
      grass.push({ x, y: top(x, z) + 0.3, z, sx: 1.3 + this.r() * 0.9, sy: h, sz: h, ry: this.r() * Math.PI * 2, rz: (this.r() - 0.5) * 0.25, lean: 0.25 });
    }
    const tint = this.biome.blades.tints.map(C);
    this.track(instanced(blade, vertexColored({ side: THREE.DoubleSide, roughness: 0.9 }), grass, this.group, { cast: false, colors: i => tint[i % tint.length]! }), grass);
  }

  private addRocks(site: Site): void {
    const top = (x: number, z = 0) => this.land.heightAt(x, z);
    const slope = (x: number) => (top(x + 1.5) - top(x - 1.5)) / 3;
    const { base, light, cover } = this.biome.rocks;
    const big = [0, 1, 2, 3, 4].map(k => rockGeo(10 + k * 7, { flat: 0.62 + k * 0.05, detail: 3, base, light, mossC: cover }));
    const small = [0, 1, 2].map(k => rockGeo(50 + k * 9, { flat: 0.6 + k * 0.06, detail: 2, base, light, mossC: cover }));
    const mat = vertexColored({ roughness: 0.9 });
    const groups: Swayer[][] = [[], [], [], [], []];
    const pebbles: Swayer[][] = [[], [], []];
    const put = (x: number, z: number, s: number, k = Math.floor(this.r() * 5)) =>
      (s < 5 ? pebbles[k % 3]! : groups[k]!).push({ x, y: top(x, z) + s * 0.03, z, s, sy: s * (0.9 + this.r() * 0.3), ry: this.r() * 6, rx: (this.r() - 0.5) * 0.2, lean: 0 });
    for (const [x, z, s] of site.rocks) put(x, z, s);
    for (let i = 0; i < 40; i++) {
      const x = MAP.minX + 6 + this.r() * (MAP.maxX - MAP.minX - 12);
      if (this.bare(x) || Math.abs(slope(x)) > 0.5) continue;
      put(x, BACK + 4 + this.r() * (DEPTH - 8), 1.5 + this.r() * 2.5);
    }
    for (const [x, y, z, s] of site.perched ?? []) {
      groups[Math.floor(this.r() * 5)]!.push({ x, y, z, s, sy: s * 0.85, ry: this.r() * 6, rx: (this.r() - 0.5) * 0.4, lean: 0 });
    }
    groups.forEach((list, k) => list.length && this.track(instanced(big[k]!, mat, list, this.group), list, { sway: false }));
    pebbles.forEach((list, k) => list.length && this.track(instanced(small[k]!, mat, list, this.group, { cast: false }), list, { sway: false }));
  }

  /** A ring of sandbags in front of each tank that stands on open ground. */
  private addSandbags(scenario: Scenario): void {
    const { deck, rock } = this.layout;
    const open = (x: number) => plankSlot(deck, x) < 0 && !rock.some(r => x >= r.from && x <= r.to);
    const camps: [number, number][] = [[scenario.player, -1]];
    if (open(scenario.rival)) camps.push([scenario.rival, 1]);
    const bags: Swayer[] = [];
    for (const [cx, dir] of camps) {
      for (let row = 0; row < 2; row++) {
        for (let k = 0; k < 7 - row; k++) {
          const a = (dir < 0 ? Math.PI : 0) + (-0.95 + (k + row * 0.5) * (1.9 / 6)) * (dir < 0 ? -1 : 1);
          const x = cx + Math.cos(a) * 38;
          const z = Math.sin(a) * 38;
          bags.push({ x, y: this.land.heightAt(x, z) + 2.6 + row * 5.3, z, ry: -a + Math.PI / 2, rz: (this.r() - 0.5) * 0.1, lean: 0 });
        }
      }
    }
    const tones = ['#cdb47c', '#c2a86e', '#d6c08c'].map(C);
    const im = instanced(new RoundedBoxGeometry(12.4, 5.6, 8.2, 2, 2.6), standard('#ffffff', { roughness: 0.95 }), bags, this.group, { colors: i => tones[i % 3]! });
    this.track(im, bags, { sway: false });
  }

  private addLeaves(): void {
    const mats = this.biome.drift.map(c => new THREE.MeshStandardMaterial({ color: c, side: THREE.DoubleSide, roughness: 0.6 }));
    for (let i = 0; i < 22; i++) {
      const leaf = mesh(new THREE.CircleGeometry(2.4, 6), mats[i % 3]!, this.group, false, false);
      leaf.scale.y = 0.5;
      leaf.position.set(MAP.minX + this.r() * (MAP.maxX - MAP.minX), 100 + this.r() * 160, -24 + this.r() * 50);
      leaf.rotation.set(this.r() * 3, this.r() * 3, this.r() * 3);
      this.leaves.push(leaf);
    }
  }
}

const SNOW_BOX = { left: -560, right: 560, bottom: -80, top: 420 };

function cloudTexture(seed: number): THREE.Texture {
  const r = random(seed);
  return canvasTexture(512, 256, x => {
    const puffs: [number, number, number][] = [];
    for (let i = 0; i < 30; i++) {
      const cx = 80 + r() * 350;
      const base = 170 - Math.sin(((cx - 80) / 350) * Math.PI) * 70;
      puffs.push([cx, base - r() * 40, 26 + r() * 46]);
    }
    for (const [cx, cy, rr] of puffs) {
      const g = x.createRadialGradient(cx, cy + rr * 0.35, rr * 0.1, cx, cy, rr);
      g.addColorStop(0, 'rgba(206,204,226,.9)');
      g.addColorStop(1, 'rgba(206,204,226,0)');
      x.fillStyle = g;
      x.beginPath();
      x.arc(cx, cy + rr * 0.25, rr, 0, 7);
      x.fill();
    }
    for (const [cx, cy, rr] of puffs) {
      const g = x.createRadialGradient(cx - rr * 0.2, cy - rr * 0.35, rr * 0.05, cx, cy, rr);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.55, 'rgba(255,248,242,.85)');
      g.addColorStop(1, 'rgba(255,240,232,0)');
      x.fillStyle = g;
      x.beginPath();
      x.arc(cx, cy, rr * 0.92, 0, 7);
      x.fill();
    }
  });
}
