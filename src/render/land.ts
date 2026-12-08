import * as THREE from 'three';
import { ParametricGeometry } from 'three/addons/geometries/ParametricGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MAP, type Layout } from '../engine/map.ts';
import type { Terrain } from '../engine/terrain.ts';
import type { Biome } from './biomes.ts';
import { taperTube } from './models.ts';
import type { Site } from './sites/index.ts';
import { canvasTexture, clamp01, fbm, mesh, n3, paint, radialTexture, random, V3, vertexColored } from './util.ts';

export const BACK = -150;
export const FRONT = 36;
const DEPTH = FRONT - BACK;
const SWAMP_BOTTOM = -58;
const K = 3.5;
const STEP = 2;
/** Depths of the ground's rows from the back to the front edge: close together near the play plane, where craters are. */
const ROW_Z = [...Array.from({ length: 9 }, (_, i) => BACK + i * 10), ...Array.from({ length: 32 }, (_, i) => -60 + i * 3), FRONT];
const ROWS = ROW_Z.length - 1;
const C = (h: string) => new THREE.Color(h);
const WIDTH = MAP.maxX - MAP.minX;

/** The diorama slab: cut front face, grassy top, swamp layer, rocky underside and water. */
export class Land {
  private readonly group = new THREE.Group();
  private readonly base: Float64Array;
  private readonly front: THREE.BufferGeometry;
  private readonly skin: THREE.BufferGeometry;
  private readonly skinBase: Float32Array;
  private readonly lip = new THREE.Group();
  private readonly water = new THREE.Group();
  private readonly waterMats: THREE.Material[];
  private readonly biome: Biome;
  private readonly layout: Layout;
  private readonly site: Site;
  /** Top of the front face texture, a little above the highest ground. */
  private readonly topY: number;
  private heights: Float64Array;
  /** Each crater's span along x, from where the ground starts to dip to where it comes back up. */
  private pits: [number, number][] = [];

  constructor(parent: THREE.Object3D, terrain: Terrain, biome: Biome, site: Site) {
    this.biome = biome;
    this.layout = terrain.layout;
    this.site = site;
    this.topY = Math.max(...this.layout.profile.map(([, y]) => y)) + 10;
    parent.add(this.group, this.lip, this.water);
    this.base = terrain.heights.slice();
    this.heights = this.base;
    const columns = WIDTH / STEP + 1;

    this.front = new THREE.BufferGeometry();
    this.front.setAttribute('position', new THREE.BufferAttribute(new Float32Array(columns * 6), 3));
    this.front.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(columns * 4), 2));
    this.front.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(columns * 6).map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
    this.front.setIndex(strip(columns, 2, false));
    mesh(this.front, new THREE.MeshStandardMaterial({ map: this.frontTexture(), roughness: 0.95 }), this.group, false, true);

    this.skin = new THREE.BufferGeometry();
    this.skinBase = new Float32Array(columns * (ROWS + 1));
    const pos = new Float32Array(columns * (ROWS + 1) * 3);
    for (let i = 0; i < columns; i++) {
      const x = MAP.minX + i * STEP;
      for (let j = 0; j <= ROWS; j++) {
        const z = ROW_Z[j]!;
        const flat = Math.abs(this.slope(x, this.base)) < 0.5 && !this.isRock(x);
        const edge = clamp01((FRONT - 1.2 - z) / 5);
        this.skinBase[i * (ROWS + 1) + j] = flat ? 1.4 * fbm(x * 0.045, 0, z * 0.07, 3) * edge : 0;
        pos.set([x, 0, z], (i * (ROWS + 1) + j) * 3);
      }
    }
    this.skin.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.skin.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pos.length), 3));
    this.skin.setIndex(strip(columns, ROWS + 1, true));
    mesh(this.skin, vertexColored({ roughness: 0.95 }), this.group, true, true);

    this.addCaps();
    this.addSwamp();
    this.addUnderside();
    this.waterMats = waterMaterials(biome);
    this.update(terrain);
  }

  update(terrain: Terrain): void {
    this.heights = terrain.heights;
    this.pits = this.findPits();
    this.updateFront();
    this.updateSkin();
    this.rebuild(this.lip, () => this.buildLip());
    this.rebuild(this.water, () => this.buildWater());
  }

  /**
   * Ground height at x and depth z. A crater is a round pit: full depth on the play plane, where the tanks drive, and
   * shallower away from it, so its rim is a circle on the ground about as wide as the crater is long.
   */
  heightAt(x: number, z = 0): number {
    const base = sample(this.base, x);
    const dug = base - sample(this.heights, x);
    if (dug <= 0) return base;
    const pit = this.pits.find(([a, b]) => x >= a && x <= b);
    if (!pit) return base - dug;
    const r = (pit[1] - pit[0]) / 2;
    const u = (x - (pit[0] + pit[1]) / 2) / r;
    return base - dug * Math.sqrt(Math.max(0, 1 - (z * z) / (r * r * Math.max(0.001, 1 - u * u))));
  }

  private findPits(): [number, number][] {
    const pits: [number, number][] = [];
    let from = -1;
    for (let i = 0; i <= this.heights.length; i++) {
      const dug = i < this.heights.length && this.base[i]! - this.heights[i]! > 0.05;
      if (dug && from < 0) from = i;
      if (!dug && from >= 0) {
        pits.push([MAP.minX + from - 1, MAP.minX + i]);
        from = -1;
      }
    }
    return pits;
  }

  private slope(x: number, h: Float64Array): number {
    return (sample(h, x + 1.5) - sample(h, x - 1.5)) / 3;
  }

  private isRock(x: number): boolean {
    return this.layout.rock.some(r => x > r.from - 4 && x < r.to);
  }

  private updateFront(): void {
    const p = this.front.attributes.position as THREE.BufferAttribute;
    const uv = this.front.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < p.count / 2; i++) {
      const x = MAP.minX + i * STEP;
      const top = this.heightAt(x, FRONT);
      p.setXYZ(i * 2, x, MAP.floor, FRONT);
      p.setXYZ(i * 2 + 1, x, top, FRONT);
      const u = (x - MAP.minX) / WIDTH;
      uv.setXY(i * 2, u, 0);
      uv.setXY(i * 2 + 1, u, (top - MAP.floor) / (this.topY - MAP.floor));
    }
    p.needsUpdate = uv.needsUpdate = true;
    this.front.computeBoundingSphere();
  }

  private updateSkin(): void {
    const p = this.skin.attributes.position as THREE.BufferAttribute;
    const col = this.skin.attributes.color as THREE.BufferAttribute;
    const { tones, dirt: d, rock: r, cover, bank, scorch: s } = this.biome.ground;
    const [g1, g2, g3, g4] = tones.map(C) as [THREE.Color, THREE.Color, THREE.Color, THREE.Color];
    const dirt = C(d), rock = C(r), moss = C(cover), mud = C(bank), scorch = C(s);
    const c = new THREE.Color();
    for (let k = 0; k < p.count; k++) {
      const x = p.getX(k);
      const z = p.getZ(k);
      const ground = this.heightAt(x, z);
      const dug = sample(this.base, x) - ground;
      const y = ground + 0.5 + (dug > 0.5 ? 0 : this.skinBase[k]!);
      p.setY(k, y);
      const sl = Math.abs(this.heightAt(x + 1.5, z) - this.heightAt(x - 1.5, z)) / 3;
      const t = fbm(x * 0.025, 1, z * 0.05, 3);
      const t2 = n3(x * 0.11, 4, z * 0.13);
      c.copy(g1).lerp(g2, clamp01(0.5 - t * 1.6)).lerp(g3, clamp01(t * 1.8)).lerp(g4, clamp01(t2 - 0.35) * 0.8);
      if (this.isRock(x) && y > 90) c.copy(rock).lerp(moss, clamp01((0.9 - sl) * 0.8) * (0.6 + t));
      else if (sl > 0.55) c.lerp(dirt, clamp01((sl - 0.55) * 1.4));
      if (y < this.layout.water + 2 && sample(this.base, x) < this.layout.water + 2) c.copy(mud);
      if (dug > 0.5) c.lerp(scorch, Math.min(0.85, dug / 6 + 0.25));
      c.multiplyScalar(0.9 + 0.12 * t2);
      col.setXYZ(k, c.r, c.g, c.b);
    }
    p.needsUpdate = col.needsUpdate = true;
    this.skin.computeVertexNormals();
    this.skin.computeBoundingSphere();
  }

  private rebuild(group: THREE.Group, build: () => void): void {
    for (const child of [...group.children]) {
      group.remove(child);
      (child as THREE.Mesh).geometry.dispose();
    }
    build();
  }

  /** Rounded grass overhang along the front edge, broken wherever craters or cliffs cut it. */
  private buildLip(): void {
    const [dark, light] = this.biome.lip.map(C) as [THREE.Color, THREE.Color];
    let run: THREE.Vector3[] = [];
    const icicles: THREE.BufferGeometry[] = [];
    const flush = () => {
      if (run.length > 3) {
        const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(run), run.length * 2, 2.3, 8, false);
        paint(tube, (_p, n, c) => void c.copy(dark).lerp(light, clamp01(n.y * 0.8 + 0.45)));
        mesh(tube, LIP_MATERIAL, this.lip, false, true);
        if (this.biome.icicles) {
          for (let k = 1; k < run.length - 1; k += 2) {
            const p = run[k]!;
            const length = 3 + 6 * Math.abs(n3(p.x * 0.3, 2, 5));
            icicles.push(new THREE.ConeGeometry(0.9, length, 6).rotateX(Math.PI).translate(p.x, p.y - 2 - length / 2, FRONT - 0.4));
          }
        }
      }
      run = [];
    };
    for (let x = MAP.minX + 1; x <= MAP.maxX - 1; x += 3) {
      const h = this.heightAt(x, FRONT);
      const intact = sample(this.base, x) - h < 1;
      const slope = (this.heightAt(x + 1.5, FRONT) - this.heightAt(x - 1.5, FRONT)) / 3;
      if (intact && Math.abs(slope) < 1.25 && !(this.isRock(x) && h > 92)) run.push(V3(x, h + 0.4, FRONT - 1));
      else flush();
    }
    flush();
    if (icicles.length) mesh(mergeGeometries(icicles), ICE_MATERIAL, this.lip, false, false);
  }

  private buildWater(): void {
    const { water } = this.layout;
    let from = -1;
    for (let i = 0; i <= this.heights.length; i++) {
      const wet = i < this.heights.length && this.heights[i]! < water;
      if (wet && from < 0) from = i;
      if (!wet && from >= 0) {
        const x0 = MAP.minX + from - 1;
        const x1 = MAP.minX + i;
        // Water that lay there from the start runs the full depth; a flooded crater holds it only in its pit.
        const lake = this.base[Math.floor((from + i) / 2)]! < water;
        const depth = lake ? DEPTH : Math.min(DEPTH, x1 - x0 + 4);
        const box = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, water - MAP.floor, depth), this.waterMats);
        box.position.set((x0 + x1) / 2, (water + MAP.floor) / 2, lake ? (BACK + FRONT) / 2 + 0.2 : Math.min(0, FRONT - 0.5 - depth / 2));
        this.water.add(box);
        from = -1;
      }
    }
  }

  private frontTexture(): THREE.Texture {
    const r = random(21);
    const W = Math.round(WIDTH * K);
    const TOPY = this.topY;
    const H = Math.round((TOPY - MAP.floor) * K);
    const toPx = (X: number, Y: number) => [(X - MAP.minX) * K, (TOPY - Y) * K] as const;
    const hex = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
    const f = this.biome.face;
    const COL = {
      humus: hex(f.humus), top: hex(f.top), topL: hex(f.topLight), clay: hex(f.clay), sand: hex(f.sand),
      rock: hex(f.rock), rockD: hex(f.rockDark), wet: hex(f.wet), st1: hex(f.stone[0]), st2: hex(f.stone[1]), st3: hex(f.stone[2]),
    };
    const layers = f.layers?.map(hex);
    const ground = (X: number) => sample(this.base, X);
    return canvasTexture(W, H, (x) => {
      const img = x.createImageData(W, H);
      const d = img.data;
      for (let px = 0; px < W; px++) {
        const X = MAP.minX + px / K;
        const s = ground(X);
        const tower = f.masonry && this.isRock(X);
        const b1 = 9 + 2 * Math.sin(X * 0.07);
        const b2 = 27 + 4 * Math.sin(X * 0.031 + 1) + 2 * Math.sin(X * 0.11);
        const b3 = 36 + 3 * Math.sin(X * 0.027 + 2);
        const b4 = 46 + 3 * Math.sin(X * 0.02 + 4);
        for (let py = 0; py < H; py++) {
          const Y = TOPY - py / K;
          const dep = Math.max(0, s - Y);
          const i = (py * W + px) * 4;
          let c: number[];
          let shade = 1;
          if (tower && Y > 70 && dep > 1) {
            const v = n3(X * 0.07, Y * 0.07, 9) + 0.5 * n3(X * 0.2, Y * 0.2, 3);
            const crack = Math.abs(n3(X * 0.11 + 4, Y * 0.11, 1)) < 0.035;
            c = v > 0.22 ? COL.st3 : v > -0.12 ? COL.st1 : COL.st2;
            shade = crack ? 0.55 : 0.92 + 0.12 * n3(X * 0.5, Y * 0.5, 2);
          } else if (dep < b1) c = COL.humus;
          else if (layers) c = layers[Math.floor((Y + 60 + 5 * n3(X * 0.015, Y * 0.04, 7)) / 7.5) % layers.length]!;
          else if (dep < b2) c = COL.top.map((v, j) => v + (COL.topL[j]! - v) * clamp01(1 - (dep - b1) / 14));
          else if (dep < b3) c = COL.clay;
          else if (dep < b4) c = COL.sand;
          else c = n3(X * 0.08, Y * 0.12, 3) > 0.25 ? COL.rockD : COL.rock;
          if (!tower) shade *= 0.78 + 0.22 * clamp01((dep - 2) / 12);
          if (Y < -14 && !tower) {
            const t = Math.min(1, (-14 - Y) / 16);
            c = c.map((v, j) => v * (1 - t * 0.65) + COL.wet[j]! * t * 0.65);
          }
          const grain = 1 + 0.05 * (((px * 13 + py * 7) % 11) / 11 - 0.5);
          d[i] = c[0]! * shade * grain;
          d[i + 1] = c[1]! * shade * grain;
          d[i + 2] = c[2]! * shade * grain;
          d[i + 3] = 255;
        }
      }
      x.putImageData(img, 0, 0);
      const inside = (X: number, Y: number, m = 6) => ground(X) - Y > m && Y > -27;
      for (let i = 0; i < 900; i++) {
        const X = MAP.minX + r() * WIDTH;
        const Y = -27 + r() * 150;
        if (!inside(X, Y, 11) || (this.isRock(X) && Y > 70)) continue;
        const [a, b] = toPx(X, Y);
        const rr = (1.2 + r() * 3.4) * K * 0.5;
        const rot = r() * 3;
        x.fillStyle = 'rgba(30,15,8,.38)';
        x.beginPath();
        x.ellipse(a + rr * 0.25, b + rr * 0.3, rr * 1.35, rr, rot, 0, 7);
        x.fill();
        const g = x.createLinearGradient(a - rr, b - rr, a + rr, b + rr);
        const tone = 150 + r() * 70;
        g.addColorStop(0, `rgba(${tone + 50},${tone + 30},${tone + 10},1)`);
        g.addColorStop(1, `rgba(${tone - 40},${tone - 55},${tone - 60},1)`);
        x.fillStyle = g;
        x.beginPath();
        x.ellipse(a, b, rr * 1.3, rr * 0.95, rot, 0, 7);
        x.fill();
      }
      x.lineCap = 'round';
      for (let i = 0; i < (f.roots ? 90 : 0); i++) {
        const X = MAP.minX + 4 + r() * (WIDTH - 8);
        const s = ground(X);
        if (!inside(X, s - 8, 1) || this.isRock(X)) continue;
        let [a, b] = toPx(X, s - 5);
        const w = (1 + r() * 2.2) * K * 0.5;
        x.strokeStyle = 'rgba(52,30,18,.85)';
        x.lineWidth = w;
        x.beginPath();
        x.moveTo(a, b);
        for (let k = 0; k < 5; k++) {
          a += (r() - 0.5) * 18;
          b += 7 + r() * 9;
          x.lineTo(a, b);
        }
        x.stroke();
        x.strokeStyle = 'rgba(160,110,70,.35)';
        x.lineWidth = w * 0.35;
        x.stroke();
      }
      this.site.paintFront?.(x, toPx, inside);
    });
  }

  private addCaps(): void {
    const cliff = cliffTexture();
    for (const [x, rotation] of [[MAP.minX, -Math.PI / 2], [MAP.maxX, Math.PI / 2]] as const) {
      const top = sample(this.base, x);
      const cap = mesh(new THREE.PlaneGeometry(DEPTH, top - MAP.floor), new THREE.MeshStandardMaterial({ map: cliff, roughness: 0.95, color: this.biome.cliff }), this.group, false, true);
      cap.rotation.y = rotation;
      cap.position.set(x, (top + MAP.floor) / 2, (BACK + FRONT) / 2);
    }
  }

  private addSwamp(): void {
    const texture = canvasTexture(2048, 96, (x, W, H) => {
      const r = random(9);
      const g = x.createLinearGradient(0, 0, 0, H);
      for (const [o, c] of this.biome.swamp.stops) g.addColorStop(o, c);
      x.fillStyle = g;
      x.fillRect(0, 0, W, H);
      x.globalAlpha = 0.08;
      x.strokeStyle = '#e8fff0';
      x.lineWidth = 2;
      for (let i = 0; i < 26; i++) {
        x.beginPath();
        const y = 14 + r() * 70;
        x.moveTo(0, y);
        for (let k = 0; k <= 40; k++) x.lineTo(k * 52, y + Math.sin(k * 0.8 + i) * 4);
        x.stroke();
      }
      x.globalAlpha = 1;
      for (let i = 0; i < 160; i++) {
        const a = r() * W;
        const b = 10 + r() * 82;
        const rr = 1.5 + r() * 5;
        const gg = x.createRadialGradient(a - rr * 0.3, b - rr * 0.3, 0, a, b, rr);
        gg.addColorStop(0, 'rgba(255,255,255,.9)');
        gg.addColorStop(0.5, 'rgba(200,255,220,.35)');
        gg.addColorStop(1, 'rgba(200,255,220,.05)');
        x.fillStyle = gg;
        x.beginPath();
        x.arc(a, b, rr, 0, 7);
        x.fill();
      }
    });
    const swamp = mesh(new THREE.BoxGeometry(WIDTH + 0.6, MAP.floor - SWAMP_BOTTOM, DEPTH + 0.6),
      new THREE.MeshStandardMaterial({ map: texture, roughness: 0.2, emissive: this.biome.swamp.glow, emissiveIntensity: 0.35 }), this.group);
    swamp.position.set(0, (MAP.floor + SWAMP_BOTTOM) / 2, (BACK + FRONT) / 2);
  }

  private addUnderside(): void {
    const A = 430;
    const B = DEPTH / 2 + 4;
    const zc = (BACK + FRONT) / 2;
    const top = SWAMP_BOTTOM + 0.4;
    const geo = new ParametricGeometry((u, v, t) => {
      const ang = u * Math.PI * 2 + Math.PI * 1.5;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const sx = Math.sign(ca) * Math.abs(ca) ** 0.25;
      const sz = Math.sign(sa) * Math.abs(sa) ** 0.25;
      const shrink = (1 - v) ** 0.8;
      const depthHere = 118 + 55 * fbm(sx * 1.3 + 3, sz * 0.6, 1.7, 3);
      let x = sx * A * (0.03 + 0.97 * shrink);
      let z = sz * B * (0.12 + 0.88 * shrink);
      let y = top - v ** 1.1 * depthHere;
      const dsp = v * 16 * fbm(x * 0.018, y * 0.03, z * 0.05, 4);
      x += sx * dsp * 1.4;
      z += sz * dsp * 0.7;
      y -= v ** 2.4 * 30 * Math.max(0, fbm(x * 0.03 + 7, 0, z * 0.05, 2) + 0.25);
      t.set(x, y, zc + z);
    }, 260, 40);
    geo.computeVertexNormals();
    const u = this.biome.under;
    const [r1, r2, r3] = u.rock.map(C) as [THREE.Color, THREE.Color, THREE.Color];
    const soil = C(u.soil), moss = C(u.cover);
    paint(geo, (p, n, c) => {
      const dTop = top - p.y;
      const warp = fbm(p.x * 0.012, p.y * 0.02, p.z * 0.02, 3);
      const layer = Math.sin((dTop + warp * 22) * 0.16);
      c.copy(r1).lerp(r2, clamp01(0.5 + 0.5 * layer) * 0.7).lerp(r3, clamp01(warp * 1.6) * 0.5);
      if (dTop < 7) c.lerp(soil, 1 - dTop / 7);
      if (n.y > 0.35) c.lerp(moss, Math.min(0.7, (n.y - 0.35) * 1.5));
      c.multiplyScalar(1 - Math.min(0.45, dTop / 200) + 0.07 * n3(p.x * 0.12, p.y * 0.12, p.z * 0.12));
    });
    mesh(geo, vertexColored({ roughness: 1 }), this.group);
    const r = random(31);
    const rootMat = vertexColored({ roughness: 0.9 });
    for (let i = 0; i < 22; i++) {
      const x0 = -400 + r() * 800;
      const z0 = FRONT - 6 + r() * 6;
      const y0 = SWAMP_BOTTOM - 2;
      const L = 26 + r() * 46;
      const vine = !!u.vines && i % 3 === 0;
      const g = taperTube([V3(x0, y0, z0), V3(x0 + (r() - 0.5) * 10, y0 - L * 0.4, z0 + 3), V3(x0 + (r() - 0.5) * 18, y0 - L * 0.75, z0 + 5),
        V3(x0 + (r() - 0.5) * 22, y0 - L, z0 + 4)], vine ? 0.7 : 1.8, 0.25, 10, 5);
      mesh(paint(g, (_p, _n, c) => void c.set(vine ? u.vines! : u.roots)), rootMat, this.group, false, false);
    }
    const fallTex = canvasTexture(64, 512, (x, W, H) => {
      const g = x.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, u.fall[0]);
      g.addColorStop(0.6, u.fall[1]);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g;
      x.fillRect(0, 0, W, H);
      x.strokeStyle = 'rgba(255,255,255,.75)';
      for (let i = 0; i < 10; i++) {
        x.lineWidth = 1 + (i % 3);
        x.beginPath();
        x.moveTo(4 + i * 6, 0);
        x.bezierCurveTo(6 + i * 6, 160, 2 + i * 6, 320, 5 + i * 6, H);
        x.stroke();
      }
    });
    const fg = new THREE.PlaneGeometry(20, 300, 1, 24);
    const fp = fg.attributes.position!;
    for (let i = 0; i < fp.count; i++) {
      const tt = (150 - fp.getY(i)) / 300;
      fp.setX(i, fp.getX(i) - tt * tt * 34);
    }
    const fall = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ map: fallTex, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    fall.position.set(MAP.minX - 4, SWAMP_BOTTOM - 140, FRONT - 14);
    fall.rotation.y = 0.35;
    this.group.add(fall);
    const mist = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTexture([[0, 'rgba(255,255,255,.85)'], [1, 'rgba(255,255,255,0)']]), transparent: true, depthWrite: false }));
    mist.position.set(MAP.minX - 40, -330, FRONT - 6);
    mist.scale.set(110, 60, 1);
    this.group.add(mist);
  }
}

const LIP_MATERIAL = vertexColored({ roughness: 0.9 });
const ICE_MATERIAL = new THREE.MeshPhysicalMaterial({ color: '#dff4ff', roughness: 0.08, clearcoat: 1, transparent: true, opacity: 0.9 });

function sample(h: Float64Array, x: number): number {
  const f = Math.min(h.length - 1.001, Math.max(0, x - MAP.minX));
  const i = Math.floor(f);
  const t = f - i;
  return h[i]! * (1 - t) + h[i + 1]! * t;
}

/** Triangle indices for a grid of `columns` x `rows` vertices laid out column by column. */
function strip(columns: number, rows: number, rowsTowardViewer: boolean): number[] {
  const index: number[] = [];
  for (let i = 0; i < columns - 1; i++) {
    for (let j = 0; j < rows - 1; j++) {
      const a = i * rows + j;
      const b = a + rows;
      if (rowsTowardViewer) index.push(a, a + 1, b, b, a + 1, b + 1);
      else index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  return index;
}

function cliffTexture(): THREE.Texture {
  const t = canvasTexture(256, 256, x => {
    const r = random(5);
    x.fillStyle = '#c9c4c0';
    x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 70; i++) {
      const rr = 6 + r() * 16;
      x.fillStyle = `rgba(${150 + r() * 70},${145 + r() * 70},${140 + r() * 70},.55)`;
      x.beginPath();
      x.ellipse(r() * 256, r() * 256, rr * 1.4, rr, r() * 3, 0, 7);
      x.fill();
    }
    x.strokeStyle = 'rgba(60,50,50,.45)';
    x.lineWidth = 2;
    for (let i = 0; i < 26; i++) {
      x.beginPath();
      let a = r() * 256;
      let b = r() * 256;
      x.moveTo(a, b);
      for (let k = 0; k < 4; k++) {
        a += (r() - 0.5) * 30;
        b += (r() - 0.5) * 30;
        x.lineTo(a, b);
      }
      x.stroke();
    }
  }, { repeat: true });
  t.repeat.set(4, 4);
  return t;
}

function waterMaterials(biome: Biome): THREE.Material[] {
  const w = biome.water;
  const front = canvasTexture(256, 256, (x, W, H) => {
    const r = random(4);
    const g = x.createLinearGradient(0, 0, 0, H);
    for (const [o, c] of w.front) g.addColorStop(o, c);
    x.fillStyle = g;
    x.fillRect(0, 0, W, H);
    x.globalAlpha = 0.22;
    x.strokeStyle = '#ffffff';
    x.lineWidth = 2;
    for (let i = 0; i < 14; i++) {
      x.beginPath();
      for (let k = 0; k <= 16; k++) x.lineTo(k * 16, 20 + i * 17 + Math.sin(k * 1.3 + i * 2) * 5);
      x.stroke();
    }
    x.globalAlpha = 1;
    for (let i = 0; i < 26; i++) {
      x.strokeStyle = 'rgba(255,255,255,.7)';
      x.lineWidth = 1.4;
      x.beginPath();
      x.arc(r() * W, 20 + r() * 220, 1.5 + r() * 4, 0, 7);
      x.stroke();
    }
    x.fillStyle = 'rgba(255,255,255,.9)';
    x.fillRect(0, 0, W, 4);
  });
  const top = canvasTexture(256, 256, (x, W, H) => {
    const r = random(8);
    x.fillStyle = w.top;
    x.fillRect(0, 0, W, H);
    for (let i = 0; i < 30; i++) {
      x.strokeStyle = `rgba(255,255,255,${0.12 + r() * 0.2})`;
      x.lineWidth = 1.5;
      x.beginPath();
      x.ellipse(r() * W, r() * H, 8 + r() * 26, 4 + r() * 10, 0, 0, 7);
      x.stroke();
    }
  });
  const hidden = new THREE.MeshBasicMaterial({ visible: false });
  return [hidden, hidden,
    new THREE.MeshStandardMaterial({ map: top, roughness: w.roughness, metalness: 0.1, transparent: true, opacity: w.opacity - 0.02 }),
    hidden,
    new THREE.MeshStandardMaterial({ map: front, roughness: w.roughness + 0.04, transparent: true, opacity: w.opacity, emissive: w.glow, emissiveIntensity: 0.35 }),
    hidden];
}
