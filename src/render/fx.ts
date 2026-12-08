import * as THREE from 'three';
import { mesh, radialTexture, random } from './util.ts';

/** Runs per-frame animations; each returns false once finished. */
export class Animator {
  private readonly items: { step: (dt: number, age: number) => boolean | void; age: number }[] = [];

  add(step: (dt: number, age: number) => boolean | void): void {
    this.items.push({ step, age: 0 });
  }

  get busy(): boolean {
    return this.items.length > 0;
  }

  update(dt: number): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i]!;
      item.age += dt;
      if (item.step(dt, item.age) === false) this.items.splice(i, 1);
    }
  }
}

const easeOut = (t: number) => 1 - (1 - t) ** 3;

interface Puff { sp: THREE.Sprite; age: number; life: number; vx: number; vy: number; size: number; alpha: number }

/** Dust and exhaust puffs, splashes and aim guides, built from shared geometry so each costs little. */
export class Effects {
  private readonly r = random(99);
  private readonly droplet = new THREE.MeshStandardMaterial({ color: '#e9fff6', roughness: 0.1, transparent: true, opacity: 0.9 });
  private readonly dot = new THREE.SphereGeometry(1, 14, 10);
  private readonly disc = new THREE.CircleGeometry(1, 16);
  private readonly outline = new THREE.MeshBasicMaterial({ color: '#0c1730', depthTest: false, depthWrite: false });
  private readonly soft = radialTexture([[0, 'rgba(255,255,255,.9)'], [0.5, 'rgba(255,255,255,.45)'], [1, 'rgba(255,255,255,0)']]);
  private readonly puffs: Puff[] = [];
  private nextPuff = 0;
  private readonly parent: THREE.Object3D;
  private readonly anim: Animator;
  wind = 0;

  constructor(parent: THREE.Object3D, anim: Animator) {
    this.parent = parent;
    this.anim = anim;
  }

  /** A soft puff of dust, snow or exhaust, from a fixed pool of sprites so a driving tank allocates nothing. */
  puff(x: number, y: number, z: number, color: THREE.ColorRepresentation, size: number, vx: number, vy: number, life: number, alpha = 0.6): void {
    if (!this.puffs.length) {
      for (let i = 0; i < 56; i++) {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.soft, transparent: true, depthWrite: false }));
        sp.visible = false;
        this.parent.add(sp);
        this.puffs.push({ sp, age: 0, life: 1, vx: 0, vy: 0, size: 0, alpha: 0 });
      }
    }
    const p = this.puffs[this.nextPuff]!;
    this.nextPuff = (this.nextPuff + 1) % this.puffs.length;
    p.sp.position.set(x, y, z);
    p.sp.material.color.set(color);
    p.sp.visible = true;
    Object.assign(p, { age: 0, life, vx, vy, size, alpha });
  }

  /** Drifts and fades the puffs; runs every frame. */
  update(dt: number): void {
    for (const p of this.puffs) {
      if (!p.sp.visible) continue;
      p.age += dt;
      const k = p.age / p.life;
      if (k >= 1) {
        p.sp.visible = false;
        continue;
      }
      p.vx *= 1 - Math.min(1, dt * 2.4);
      p.sp.position.x += (p.vx + this.wind * 24 * k) * dt;
      p.sp.position.y += p.vy * dt;
      p.sp.scale.setScalar(p.size * (1 + 1.8 * k));
      p.sp.material.opacity = p.alpha * (1 - k) * Math.min(1, p.age / 0.06);
    }
  }

  splash(x: number, y: number): void {
    const g = new THREE.Group();
    g.position.set(x, y, 8);
    this.parent.add(g);
    const drops = Array.from({ length: 22 }, () => {
      const m = mesh(this.dot, this.droplet, g, false, false);
      m.scale.setScalar(1.2 + this.r() * 1.8);
      const a = Math.PI / 2 + (this.r() - 0.5) * 1.2;
      const v = 60 + this.r() * 90;
      return { m, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: (this.r() - 0.5) * 50 };
    });
    const ripple = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 40), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    ripple.rotation.x = -Math.PI / 2;
    ripple.position.y = 0.6;
    g.add(ripple);
    this.anim.add((dt, age) => {
      for (const d of drops) {
        d.vy -= 300 * dt;
        d.m.position.x += d.vx * dt;
        d.m.position.y = Math.max(-4, d.m.position.y + d.vy * dt);
        d.m.position.z += d.vz * dt;
      }
      const t = Math.min(1, age / 1.2);
      ripple.scale.setScalar(4 + 40 * easeOut(t));
      (ripple.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - t);
      if (age < 1.3) return true;
      this.dispose(g);
      return false;
    });
  }

  /** A dotted guide drawn over everything, outlined so it reads on sky and grass, tapering along the path. */
  dots(path: number[], color: string, every = 3, outlined = true): THREE.Group {
    const g = new THREE.Group();
    const count = path.length / 2;
    const n = Math.max(0, Math.ceil((count - 2) / every));
    const layer = (material: THREE.Material, grow: number, order: number) => {
      const m = new THREE.InstancedMesh(this.disc, material, n);
      const matrix = new THREE.Matrix4();
      for (let k = 0; k < n; k++) {
        const i = 2 + k * every;
        const size = 3 + 1.4 * (1 - i / count) + grow;
        m.setMatrixAt(k, matrix.makeScale(size, size, 1).setPosition(path[i * 2]!, path[i * 2 + 1]!, 0));
      }
      m.renderOrder = order;
      m.frustumCulled = false;
      g.add(m);
    };
    if (outlined) layer(this.outline, 1.3, 10);
    layer(new THREE.MeshBasicMaterial({ color, depthTest: false, depthWrite: false }), 0, 11);
    this.parent.add(g);
    return g;
  }

  /** Frees what an effect created; shared geometry and materials stay. */
  dispose(o: THREE.Object3D): void {
    o.removeFromParent();
    const sharedMats: THREE.Material[] = [this.droplet, this.outline];
    const sharedGeos: THREE.BufferGeometry[] = [this.dot, this.disc];
    o.traverse(c => {
      const m = c as THREE.Mesh;
      if (c instanceof THREE.InstancedMesh) c.dispose();
      for (const mat of [m.material ?? []].flat()) if (!sharedMats.includes(mat)) mat.dispose();
      if (!(c instanceof THREE.Sprite) && m.geometry && !sharedGeos.includes(m.geometry)) m.geometry.dispose();
    });
  }
}

/** The angle arc and power wedge drawn around the player's turret while aiming. */
export class AimRing {
  readonly group = new THREE.Group();
  private readonly arc: THREE.Mesh;
  private readonly wedge: THREE.Mesh;
  private readonly knob: THREE.Mesh;
  private static readonly R0 = 48;
  private static readonly R1 = 53;

  constructor(parent: THREE.Object3D) {
    const mat = (color: string, opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, order = 9) => {
      const x = new THREE.Mesh(geo, m);
      x.renderOrder = order;
      this.group.add(x);
      return x;
    };
    const { R0, R1 } = AimRing;
    add(new THREE.RingGeometry(R0, R1, 48, 1, 0, Math.PI / 2), mat('#0b1530', 0.4), 8);
    this.arc = add(new THREE.RingGeometry(R0, R1, 48, 1, 0, 1), mat('#ffffff', 0.95));
    for (let t = 0; t <= 90; t += 15) {
      const a = (t * Math.PI) / 180;
      const tick = add(new THREE.PlaneGeometry(t % 45 ? 4 : 7, 1.1), mat('#ffffff', 0.85));
      tick.position.set(Math.cos(a) * (R1 + 4), Math.sin(a) * (R1 + 4), 0);
      tick.rotation.z = a;
    }
    const w = new THREE.Shape();
    w.moveTo(0, -3.2);
    w.lineTo(1, -1);
    w.lineTo(1, 1);
    w.lineTo(0, 3.2);
    w.closePath();
    this.wedge = add(new THREE.ShapeGeometry(w), mat('#ffc93c', 0.95));
    this.knob = add(new THREE.CircleGeometry(4.2, 20), mat('#ffffff', 1), 10);
    this.group.visible = false;
    parent.add(this.group);
  }

  show(at: THREE.Vector3, angle: number, power: number): void {
    const left = angle > 90;
    const rad = ((left ? 180 - angle : angle) * Math.PI) / 180;
    const { R0, R1 } = AimRing;
    this.group.visible = true;
    this.group.position.set(at.x, at.y, 0);
    this.group.scale.x = left ? -1 : 1;
    this.arc.geometry.dispose();
    this.arc.geometry = new THREE.RingGeometry(R0, R1, 48, 1, 0, Math.max(0.01, rad));
    this.wedge.position.set(Math.cos(rad) * (R1 + 8), Math.sin(rad) * (R1 + 8), 0);
    this.wedge.rotation.z = rad;
    this.wedge.scale.set(20 + power * 0.6, 1, 1);
    this.knob.position.set(Math.cos(rad) * ((R0 + R1) / 2), Math.sin(rad) * ((R0 + R1) / 2), 0);
  }

  hide(): void {
    this.group.visible = false;
  }
}

