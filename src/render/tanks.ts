import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { SkinId } from '../shared/skins.ts';
import { blobGeo, taperTube } from './models.ts';
import { canvasTexture, mergeStatic, mesh, paint, radialTexture, random, standard, V3, vertexColored } from './util.ts';

export type Chassis = 'classic' | 'heavy' | 'howitzer' | 'scout' | 'hover';
export type Gear = 'cap' | 'tophat' | 'beret' | 'hardhat' | 'bush' | 'goggles' | 'bicorne';
/** A player tank's own body parts: fins, ears, a crown or neon lights. */
export type Theme = 'shark' | 'tiger' | 'royal' | 'cyber';
export type Pattern = 'camo' | 'tiger';
export type FlagDesign = 'plain' | 'star' | 'checker' | 'bolt' | 'crown' | 'wave';

export interface TankLook {
  chassis: Chassis;
  body: string;
  dark: string;
  accent: string;
  flag: string;
  flagDesign?: FlagDesign;
  /** Painted over the body panels; the colours are the pattern's own. */
  pattern?: { kind: Pattern; colors: string[] };
  /** Polished metal instead of glossy toy plastic. */
  metal?: boolean;
  /** Bosses wear their hat and a moustache; a plain player tank gets a commander's cupola. */
  gear?: Gear;
  theme?: Theme;
  /** Colour of the ribbon behind this tank's shells. */
  trail?: string;
  /** Road wheel hubs. */
  hub?: string;
}

export interface TankModel {
  root: THREE.Group;
  pivot: THREE.Group;
  muzzle: THREE.Object3D;
  antenna: THREE.Group;
  flag: THREE.BufferGeometry;
  paint: THREE.MeshPhysicalMaterial[];
  /** Turns the wheels and runs the track links for a stretch driven, in world units (negative is backwards). */
  roll(distance: number): void;
  /** Where exhaust smoke leaves the hull, in the model's own space; the hover tank has none. */
  exhaust: THREE.Vector3 | null;
}

export const SKIN_LOOKS: Record<SkinId, TankLook> = {
  blue: { chassis: 'classic', body: '#2f8cff', dark: '#1b4ea8', accent: '#eaf3ff', flag: '#2f8cff' },
  shark: { chassis: 'classic', body: '#5b7f9f', dark: '#2c4258', accent: '#f4f7fb', flag: '#2c4258', flagDesign: 'wave', theme: 'shark', trail: '#7fe3ff' },
  tiger: {
    chassis: 'heavy', body: '#ff8a1f', dark: '#2a2320', accent: '#fff1dc', flag: '#ff8a1f', flagDesign: 'bolt', theme: 'tiger', trail: '#ff7a1a',
    pattern: { kind: 'tiger', colors: ['#ff8a1f', '#1f1a17'] },
  },
  cyber: { chassis: 'hover', body: '#26325f', dark: '#0b1022', accent: '#2ff3ff', flag: '#18213f', flagDesign: 'bolt', theme: 'cyber', trail: '#ff4fd8' },
  royal: { chassis: 'classic', body: '#f2c14e', dark: '#8e1b2e', accent: '#fff3c4', flag: '#8e1b2e', flagDesign: 'crown', metal: true, theme: 'royal', trail: '#ffd23f', hub: '#f2c14e' },
};

/** A friend who picked the same paint as the host drives this instead, so the two tanks never look alike. */
export const RIVAL_LOOK: TankLook = { chassis: 'classic', body: '#ff5b3a', dark: '#9a2a17', accent: '#ffe4d8', flag: '#ffc93c' };

/** Each weekday boss has its own tank, keyed by scenario id. */
export const BOSS_LOOKS: Record<string, TankLook> = {
  crumb: { chassis: 'classic', body: '#7d8b3c', dark: '#4b5620', accent: '#efe6bf', flag: '#ffc93c', gear: 'cap' },
  swamp: { chassis: 'classic', body: '#5b7f3a', dark: '#2f4423', accent: '#c9d6a3', flag: '#6fbf4a', gear: 'bush', pattern: { kind: 'camo', colors: ['#5b7f3a', '#34552a', '#7b6a3c', '#9fae5c'] } },
  baron: { chassis: 'classic', body: '#8e2338', dark: '#4a0f1d', accent: '#f2c14e', flag: '#8e2338', flagDesign: 'crown', gear: 'tophat' },
  mortar: { chassis: 'howitzer', body: '#5d7fa3', dark: '#2f4660', accent: '#e0e7ef', flag: '#ffc93c', gear: 'beret' },
  crate: { chassis: 'classic', body: '#ffbf1f', dark: '#3a3a3a', accent: '#1d1d28', flag: '#ffbf1f', flagDesign: 'checker', gear: 'hardhat' },
  gale: { chassis: 'scout', body: '#eef6ff', dark: '#2f6f8f', accent: '#3aa7c9', flag: '#3aa7c9', flagDesign: 'bolt', gear: 'goggles' },
  anvil: { chassis: 'heavy', body: '#505868', dark: '#22262e', accent: '#ff5b3a', flag: '#ff5b3a', gear: 'bicorne' },
};

/** Where a chassis wants its hat and its moustache, in turret space. */
interface Anchors { hat: THREE.Vector3; face: THREE.Vector3 }

interface Kit {
  look: TankLook;
  root: THREE.Group;
  turret: THREE.Group;
  pivot: THREE.Group;
  body: THREE.MeshPhysicalMaterial;
  dark: THREE.MeshPhysicalMaterial;
  accent: THREE.MeshPhysicalMaterial;
  steel: THREE.MeshStandardMaterial;
  gun: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
  /** Running gear that moves as the tank drives, each fed the distance in model units. */
  rolls: ((distance: number) => void)[];
  exhaust: THREE.Vector3 | null;
}

const box = (w: number, h: number, d: number, r = Math.min(w, h, d) * 0.22) => new RoundedBoxGeometry(w, h, d, 2, r);
/** Models are built small and placed at this size. */
const SCALE = 1.3;
const add = (geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], parent: THREE.Object3D) => mesh(geo, mat, parent);
const along = (geo: THREE.BufferGeometry) => geo.rotateZ(-Math.PI / 2);

/**
 * A wind-up toy tank about 57 units long once placed at 1.3x. Every chassis keeps the gun pivot and
 * muzzle where the engine's ballistics expect them, so looks never change how a tank plays.
 */
export function makeTank(look: TankLook): TankModel {
  const root = new THREE.Group();
  const turret = new THREE.Group();
  turret.position.set(-2, 27, 0);
  root.add(turret);
  const pivot = new THREE.Group();
  pivot.position.set(15.5, 0.4, 0);
  turret.add(pivot);
  const kit: Kit = {
    look, root, turret, pivot,
    body: bodyMaterial(look),
    dark: new THREE.MeshPhysicalMaterial({ color: look.dark, roughness: 0.45, clearcoat: 0.5 }),
    accent: new THREE.MeshPhysicalMaterial({ color: look.accent, roughness: 0.35, clearcoat: 0.6, metalness: look.metal ? 0.6 : 0 }),
    steel: standard('#c6ccd6', { metalness: 0.75, roughness: 0.3 }),
    gun: standard('#40465a', { metalness: 0.55, roughness: 0.38 }),
    rubber: standard('#23262e', { roughness: 0.9 }),
    rolls: [],
    exhaust: null,
  };
  const anchors = CHASSIS[look.chassis](kit);
  if (look.gear) {
    GEAR[look.gear](kit, anchors);
    moustache(kit, anchors.face);
  } else if (look.theme) {
    THEMES[look.theme](kit, anchors);
  } else {
    cupola(kit, anchors.hat);
  }
  const muzzle = new THREE.Object3D();
  muzzle.position.set(31, 0, 0);
  pivot.add(muzzle);
  const compact = look.chassis === 'scout' || look.chassis === 'hover';
  const { antenna, flag, banner } = antennaFlag(kit, compact ? V3(-9, 5, -5) : V3(-12.5, 6, -6.5));
  windUpKey(root, look.chassis === 'howitzer' ? V3(-26, 23, 0) : V3(-26, 20, 0));

  root.traverse(o => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true;
  });
  mergeStatic(root, o => o === pivot || o === antenna);
  mergeStatic(pivot);
  mergeStatic(antenna, o => o === banner);
  root.scale.setScalar(SCALE);
  let travelled = 0;
  const roll = (distance: number) => {
    travelled += distance / SCALE;
    for (const r of kit.rolls) r(travelled);
  };
  return { root, pivot, muzzle, antenna, flag, paint: [kit.body, kit.dark, kit.accent], roll, exhaust: kit.exhaust };
}

function bodyMaterial(look: TankLook): THREE.MeshPhysicalMaterial {
  if (look.metal) return new THREE.MeshPhysicalMaterial({ color: look.body, metalness: 0.9, roughness: 0.24, clearcoat: 0.6, clearcoatRoughness: 0.15 });
  if (!look.pattern) return new THREE.MeshPhysicalMaterial({ color: look.body, roughness: 0.32, clearcoat: 0.9, clearcoatRoughness: 0.22 });
  const map = patternTexture(look.pattern.kind, look.pattern.colors);
  return new THREE.MeshPhysicalMaterial({ color: '#ffffff', map, roughness: 0.34, clearcoat: 0.85, clearcoatRoughness: 0.24 });
}

function patternTexture(kind: Pattern, colors: string[]): THREE.CanvasTexture {
  return canvasTexture(256, 256, (x, w, h) => {
    const r = random(kind.length * 977);
    x.fillStyle = colors[0]!;
    x.fillRect(0, 0, w, h);
    if (kind === 'camo') {
      for (const color of colors.slice(1)) {
        x.fillStyle = color;
        for (let i = 0; i < 9; i++) {
          const cx = r() * w;
          const cy = r() * h;
          x.beginPath();
          for (let k = 0; k <= 12; k++) {
            const a = (k / 12) * Math.PI * 2;
            const rad = 18 + 22 * r();
            x.lineTo(cx + Math.cos(a) * rad * 1.3, cy + Math.sin(a) * rad * 0.8);
          }
          x.fill();
        }
      }
    } else {
      x.fillStyle = colors[1]!;
      for (let i = 0; i < 6; i++) {
        const y0 = (i / 6) * h + r() * 8;
        const left = i % 2 ? w + 10 : -10;
        const tip = i % 2 ? w * (0.45 - r() * 0.3) : w * (0.55 + r() * 0.3);
        x.beginPath();
        x.moveTo(left, y0);
        x.quadraticCurveTo(w * 0.5, y0 - 16 + r() * 24, tip, y0 + 12);
        x.quadraticCurveTo(w * 0.5, y0 + 34, left, y0 + 26);
        x.fill();
      }
    }
  });
}

/* ------------------------------------------------------------------ running gear */

function wheelGeo(r = 4.5, w = 2.4, hub = '#9aa4b4') {
  const pts = [[0, -w / 2 - 0.2], [r * 0.45, -w / 2 - 0.2], [r * 0.62, -w / 2], [r * 0.7, -w / 2 + 0.1], [r * 0.92, -w / 2], [r, -w / 3], [r, w / 3],
    [r * 0.92, w / 2], [r * 0.7, w / 2 - 0.1], [r * 0.62, w / 2], [r * 0.45, w / 2 + 0.3], [r * 0.25, w / 2 + 0.7], [0, w / 2 + 0.8]]
    .map(([a, b]) => new THREE.Vector2(a, b));
  const g = new THREE.LatheGeometry(pts, 24);
  paint(g, (p, _n, c) => {
    const rr = Math.hypot(p.x, p.z);
    c.set(rr > r * 0.74 ? '#1f2229' : rr > r * 0.64 ? '#3b404c' : rr > r * 0.28 ? hub : '#5f6878');
  });
  g.rotateX(Math.PI / 2);
  return g;
}

/** A fat balloon tyre with a chunky tread, for the wheeled scout. */
function tyreGeo(r: number, w: number, hub: string) {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 16; i++) {
    const a = -Math.PI / 2 + (i / 16) * Math.PI;
    pts.push(new THREE.Vector2(r - w * 0.42 + Math.cos(a) * w * 0.42, Math.sin(a) * w * 0.5));
  }
  pts.unshift(new THREE.Vector2(0, -w * 0.32));
  pts.push(new THREE.Vector2(0, w * 0.32));
  const g = new THREE.LatheGeometry(pts, 36);
  const tread = new THREE.Color('#1b1e24');
  const lug = new THREE.Color('#2c3039');
  const rim = new THREE.Color(hub);
  paint(g, (p, _n, c) => {
    const rr = Math.hypot(p.x, p.z);
    const a = Math.atan2(p.z, p.x);
    if (rr < r * 0.5) c.copy(rim).multiplyScalar(rr < r * 0.18 ? 0.7 : 1);
    else c.copy(Math.cos(a * 18) > 0.3 && rr > r * 0.86 ? lug : tread);
  });
  g.rotateX(Math.PI / 2);
  return g;
}

function gearGeo(r = 4.8, teeth = 12, w = 2) {
  const s = new THREE.Shape();
  for (let i = 0; i <= teeth * 2; i++) {
    const a = (i / (teeth * 2)) * Math.PI * 2;
    const rr = i % 2 ? r * 0.82 : r;
    const a2 = a + Math.PI / (teeth * 2);
    s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    s.lineTo(Math.cos(a2) * rr, Math.sin(a2) * rr);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: true, bevelSize: 0.3, bevelThickness: 0.3, bevelSegments: 1 });
  g.translate(0, 0, -w / 2);
  return g;
}

/** A track loop on each side: rubber core, sprockets at both ends, road wheels and links that run round as it drives. */
function tracks(k: Kit, { length, radius, z, links, wheels, wheelR = 4.5 }: { length: number; radius: number; z: number; links: number; wheels: number[]; wheelR?: number }) {
  const per = 2 * length + 2 * Math.PI * radius;
  /** A point on the loop, `d` along it from the rear of the bottom run, and the link's tilt there. */
  const loop = (d: number): [number, number, number] => {
    if (d < length) return [-length / 2 + d, 0, 0];
    if (d < length + Math.PI * radius) { const t = (d - length) / radius; return [length / 2 + Math.sin(t) * radius, radius - Math.cos(t) * radius, t]; }
    if (d < 2 * length + Math.PI * radius) return [length / 2 - (d - length - Math.PI * radius), 2 * radius, Math.PI];
    const t = (d - 2 * length - Math.PI * radius) / radius;
    return [-length / 2 - Math.sin(t) * radius, radius + Math.cos(t) * radius, Math.PI + t];
  };
  const capMat = standard('#2c3038', { roughness: 0.5 });
  const wheelAt: THREE.Vector3[] = [];
  const gearAt: THREE.Vector3[] = [];
  for (const s of [-1, 1]) {
    add(new RoundedBoxGeometry(length + 4, radius * 1.7, 6.4, 3, 3.2), k.rubber, k.root).position.set(0, radius + 0.1, s * z);
    for (const x of wheels) wheelAt.push(V3(x, wheelR + 1.1, s * (z + 3.6)));
    for (const ex of [-length / 2 - 1.5, length / 2 + 1.5]) {
      gearAt.push(V3(ex, radius + 0.1, s * (z + 3.4)));
      const cap = add(new THREE.CylinderGeometry(1.8, 1.8, 3, 14), capMat, k.root);
      cap.rotation.x = Math.PI / 2;
      cap.position.set(ex, radius + 0.1, s * (z + 3.6));
    }
  }
  spinning(k, wheelGeo(wheelR, 2.4, k.look.hub), vertexColored({ metalness: 0.35, roughness: 0.45 }), wheelAt, wheelR);
  spinning(k, gearGeo(radius - 1.1), standard('#59606e', { metalness: 0.6, roughness: 0.45 }), gearAt, radius);
  const tread = new THREE.InstancedMesh(new RoundedBoxGeometry(3.1, 1.4, 8.6, 1, 0.5), standard('#2a2e37', { metalness: 0.25, roughness: 0.7 }), links * 2);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = V3(1, 1, 1);
  const at = V3(0, 0, 0);
  const run = (travelled: number) => {
    for (let i = 0; i < links; i++) {
      const [x, y, a] = loop((((i / links) * per - travelled) % per + per) % per);
      q.setFromAxisAngle(Z_AXIS, a);
      tread.setMatrixAt(i, m4.compose(at.set(x, y + 0.2, -z), q, one));
      tread.setMatrixAt(links + i, m4.compose(at.set(x, y + 0.2, z), q, one));
    }
    tread.instanceMatrix.needsUpdate = true;
  };
  run(0);
  k.root.add(tread);
  k.rolls.push(run);
}

const Z_AXIS = V3(0, 0, 1);

/** Wheels of one kind as a single instanced mesh that turns as the tank drives. */
function spinning(k: Kit, geo: THREE.BufferGeometry, mat: THREE.Material, at: THREE.Vector3[], radius: number): void {
  const wheels = new THREE.InstancedMesh(geo, mat, at.length);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = V3(1, 1, 1);
  const turn = (travelled: number) => {
    q.setFromAxisAngle(Z_AXIS, -travelled / radius);
    at.forEach((p, i) => wheels.setMatrixAt(i, m4.compose(p, q, one)));
    wheels.instanceMatrix.needsUpdate = true;
  };
  turn(0);
  k.root.add(wheels);
  k.rolls.push(turn);
}

function fenders(k: Kit, length: number, y: number, z: number) {
  for (const s of [-1, 1]) {
    add(box(length, 3.4, 2, 0.8), k.dark, k.root).position.set(0, y, s * z);
    for (let i = 0; i < 8; i++) add(new THREE.SphereGeometry(0.55, 8, 6), k.steel, k.root).position.set(-length * 0.42 + (i * length * 0.84) / 7, y + 0.2, s * (z + 1.1));
  }
}

const grilleTexture = () => canvasTexture(64, 32, x => {
  x.fillStyle = '#20242c';
  x.fillRect(0, 0, 64, 32);
  x.fillStyle = '#4a505c';
  for (let i = 0; i < 8; i++) x.fillRect(3 + i * 7.6, 3, 4, 26);
});

const starTexture = () => canvasTexture(128, 64, x => {
  x.fillStyle = '#ffffff';
  x.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? 9 : 22;
    x.lineTo(32 + Math.cos(a) * r, 33 + Math.sin(a) * r);
  }
  x.fill();
  x.font = '900 34px "Lilita One", Impact, sans-serif';
  x.textBaseline = 'middle';
  x.fillText('07', 64, 35);
});

function lamps(k: Kit, x: number, y: number, z: number) {
  for (const s of [-1, 1]) {
    const lamp = add(new THREE.CylinderGeometry(2, 2.2, 1.6, 16), k.steel, k.root);
    lamp.rotation.z = Math.PI / 2;
    lamp.position.set(x, y, s * z);
    const glow = add(new THREE.CircleGeometry(1.5, 16), new THREE.MeshBasicMaterial({ color: '#fff2b8' }), k.root);
    glow.rotation.y = Math.PI / 2;
    glow.position.set(x + 0.9, y, s * z);
  }
}

function exhausts(k: Kit, x: number, y: number, z: number, r = 1.3) {
  k.exhaust = V3(x - 3.5, y, z);
  for (const s of [-1, 1]) {
    const pipe = add(new THREE.CylinderGeometry(r, r * 1.15, 7, 12), k.gun, k.root);
    pipe.rotation.z = Math.PI / 2;
    pipe.position.set(x, y, s * z);
  }
}

function starDecals(k: Kit, x: number, y: number, z: number, w = 17) {
  const stars = new THREE.MeshStandardMaterial({ map: starTexture(), transparent: true, roughness: 0.5 });
  for (const s of [-1, 1]) {
    const star = add(new THREE.PlaneGeometry(w, w / 2), stars, k.turret);
    star.position.set(x, y, s * z);
    if (s < 0) star.rotation.y = Math.PI;
  }
}

/* ------------------------------------------------------------------ chassis */

const CHASSIS: Record<Chassis, (k: Kit) => Anchors> = {
  /** The original toy tank. */
  classic(k) {
    tracks(k, { length: 40, radius: 5.9, z: 11, links: 38, wheels: [-15, -7.5, 0, 7.5, 15] });
    fenders(k, 50, 12.4, 15.6);
    add(box(44, 9, 22, 3), k.body, k.root).position.set(0, 15.5, 0);
    add(box(40, 3, 25, 1.4), k.accent, k.root).position.set(-1, 20.6, 0);
    const glacis = add(box(13, 8, 22, 2.6), k.body, k.root);
    glacis.position.set(20.5, 15.2, 0);
    glacis.rotation.z = -0.52;
    const grille = new THREE.MeshStandardMaterial({ map: grilleTexture(), roughness: 0.6 });
    add(box(12, 2.6, 17, 0.8), [k.dark, k.dark, grille, k.dark, k.dark, k.dark], k.root).position.set(-14, 22.6, 0);
    exhausts(k, -24, 17.5, 7);
    lamps(k, 24.8, 17.8, 8);
    add(box(8, 3, 5, 0.6), standard('#6b7a3a', { roughness: 0.7 }), k.root).position.set(8, 23.2, -8.5);
    add(box(5.6, 5.2, 3.2, 0.6), standard('#3f5a2e', { roughness: 0.6 }), k.root).position.set(-4, 24.4, 10);

    add(box(25, 11.5, 19.5, 5.4), k.body, k.turret);
    add(box(17, 2.6, 15, 1.2), k.accent, k.turret).position.y = 6.2;
    add(box(6.4, 9.4, 11.5, 2.6), k.dark, k.turret).position.set(12.8, -0.4, 0);
    if (!k.look.theme) starDecals(k, -1.5, -0.3, 9.86);
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const smoke = add(new THREE.CylinderGeometry(0.9, 0.9, 3.2, 10), k.gun, k.turret);
        smoke.position.set(6 + i * 1.9, 3.4, s * 10.4);
        smoke.rotation.set(s * -0.5, 0, -0.7);
      }
    }
    add(along(new THREE.CylinderGeometry(2, 2.35, 26, 18)), k.gun, k.pivot).position.x = 13;
    for (const x of [8, 15]) add(along(new THREE.CylinderGeometry(2.75, 2.75, 2.2, 18)), k.gun, k.pivot).position.x = x;
    add(box(6.4, 4.4, 5.8, 0.8), k.gun, k.pivot).position.x = 27.4;
    return { hat: V3(-3, 6.6, 0), face: V3(15.8, -3.6, 0) };
  },

  /** A wide armoured brute with side skirts, a squat turret and a gun with a big muzzle brake. */
  heavy(k) {
    tracks(k, { length: 46, radius: 6.2, z: 11.6, links: 44, wheels: [-18, -10.8, -3.6, 3.6, 10.8, 18], wheelR: 4.6 });
    for (const s of [-1, 1]) {
      add(box(54, 7.5, 1.8, 0.7), k.body, k.root).position.set(0, 10.4, s * 17.8);
      add(box(54, 1.6, 2.4, 0.6), k.accent, k.root).position.set(0, 14.6, s * 17.8);
      for (let i = 0; i < 9; i++) add(new THREE.SphereGeometry(0.6, 8, 6), k.steel, k.root).position.set(-24 + i * 6, 10.4, s * 18.8);
    }
    add(box(48, 11, 24, 3), k.body, k.root).position.set(0, 17, 0);
    add(box(44, 3, 26.5, 1.4), k.accent, k.root).position.set(-1, 23.4, 0);
    const glacis = add(box(15, 10, 24, 2.6), k.body, k.root);
    glacis.position.set(22.5, 16.5, 0);
    glacis.rotation.z = -0.62;
    const grille = new THREE.MeshStandardMaterial({ map: grilleTexture(), roughness: 0.6 });
    add(box(14, 3, 19, 0.8), [k.dark, k.dark, grille, k.dark, k.dark, k.dark], k.root).position.set(-15, 25.4, 0);
    exhausts(k, -26.5, 19, 8, 1.7);
    lamps(k, 27.4, 19.6, 8.5);

    add(box(29, 12.5, 23, 5), k.body, k.turret).position.y = 0.6;
    add(box(19, 2.8, 17, 1.2), k.accent, k.turret).position.y = 7.4;
    add(box(8.5, 11.5, 13.5, 2.4), k.dark, k.turret).position.set(13.4, -0.2, 0);
    for (const s of [-1, 1]) {
      add(box(15, 6.5, 3.4, 1), k.dark, k.turret).position.set(-3, -0.8, s * 12.6);
      for (let i = 0; i < 4; i++) add(new THREE.SphereGeometry(0.55, 8, 6), k.steel, k.turret).position.set(11, -4 + i * 2.6, s * 11.9);
    }
    if (!k.look.theme) starDecals(k, -3, 3.9, 11.56, 12);
    add(along(new THREE.CylinderGeometry(2.7, 3, 25, 20)), k.gun, k.pivot).position.x = 13.5;
    add(along(new THREE.CylinderGeometry(3.5, 3.5, 5, 20)), k.gun, k.pivot).position.x = 15.5;
    add(box(8.5, 5.8, 7.6, 1), k.gun, k.pivot).position.x = 27.2;
    for (const s of [-1, 1]) add(box(5, 2.6, 0.6, 0.2), standard('#1c2028'), k.pivot).position.set(27.2, 0, s * 3.9);
    return { hat: V3(-3.5, 8.8, 0), face: V3(17.6, -3.4, 0) };
  },

  /** A self-propelled gun: boxy open-top casemate, a fat barrel on recoil cylinders and spades dug in at the back. */
  howitzer(k) {
    tracks(k, { length: 40, radius: 5.9, z: 11, links: 38, wheels: [-13.5, -4.5, 4.5, 13.5], wheelR: 5.1 });
    fenders(k, 50, 12.4, 15.6);
    add(box(46, 8, 22, 2.6), k.body, k.root).position.set(0, 15, 0);
    add(box(42, 2.4, 24.5, 1), k.accent, k.root).position.set(-1, 19.6, 0);
    const glacis = add(box(11, 7, 22, 2.4), k.body, k.root);
    glacis.position.set(21, 14.6, 0);
    glacis.rotation.z = -0.5;
    lamps(k, 24.4, 16.6, 8);
    exhausts(k, -24.5, 16.4, 7);
    for (const s of [-1, 1]) {
      const strut = add(box(17, 2.4, 2.4, 0.8), k.dark, k.root);
      strut.position.set(-27, 9, s * 8.5);
      strut.rotation.z = 0.62;
      add(box(2.2, 7.5, 7.5, 0.8), k.gun, k.root).position.set(-34.2, 3.8, s * 8.5);
    }
    const brass = standard('#d2a64a', { metalness: 0.7, roughness: 0.3 });
    const tip = standard('#e8402e', { roughness: 0.45 });
    for (const s of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const x = -21 + i * 3.2;
        add(new THREE.CylinderGeometry(1.3, 1.3, 5.6, 12), brass, k.root).position.set(x, 23.6, s * 8.6);
        add(new THREE.ConeGeometry(1.3, 2.6, 12), tip, k.root).position.set(x, 27.7, s * 8.6);
      }
    }

    add(box(25, 9, 21, 2), k.body, k.turret).position.set(-1.5, -1.5, 0);
    const front = add(box(9, 8, 21, 1.6), k.body, k.turret);
    front.position.set(11, -1.2, 0);
    front.rotation.z = -0.5;
    add(box(21, 1.6, 22.6, 0.7), k.accent, k.turret).position.set(-2.5, 3.4, 0);
    add(box(12, 0.6, 13, 0.25), standard('#1b1f27', { roughness: 0.8 }), k.turret).position.set(-4, 4.3, 0);
    for (const s of [-1, 1]) add(box(10, 4.6, 1.6, 0.6), k.dark, k.turret).position.set(-3, -1.4, s * 11.2);
    add(box(7.5, 8, 9, 1.4), k.gun, k.pivot).position.x = 0.5;
    add(along(new THREE.CylinderGeometry(3.2, 3.6, 26, 22)), k.gun, k.pivot).position.x = 14;
    for (const y of [-4.6, 4.6]) add(along(new THREE.CylinderGeometry(0.95, 0.95, 13, 10)), k.steel, k.pivot).position.set(8, y, 0);
    add(along(new THREE.CylinderGeometry(4.3, 4.3, 3.4, 22)), k.gun, k.pivot).position.x = 27.4;
    return { hat: V3(-4, 4.4, 0), face: V3(16.6, -4.6, 0) };
  },

  /** A light, fast buggy-tank on balloon tyres with a slim gun and a wind fan on the back. */
  scout(k) {
    const tyres: THREE.Vector3[] = [];
    for (const s of [-1, 1]) {
      for (const x of [-15, 15]) {
        tyres.push(V3(x, 7.8, s * 13.6));
        const arm = add(box(3, 2.2, 6, 0.6), k.gun, k.root);
        arm.position.set(x * 0.82, 11, s * 9.6);
        const fender = add(new THREE.CylinderGeometry(9.6, 9.6, 7.6, 22, 1, true, -Math.PI / 2, Math.PI), k.body, k.root);
        fender.material = new THREE.MeshPhysicalMaterial({ color: k.look.body, roughness: 0.32, clearcoat: 0.9, side: THREE.DoubleSide });
        fender.rotation.x = -Math.PI / 2;
        fender.position.set(x, 8.4, s * 13.6);
      }
    }
    spinning(k, tyreGeo(7.8, 6.4, k.look.accent), vertexColored({ roughness: 0.7, metalness: 0.1 }), tyres, 7.8);
    const side = new THREE.Shape();
    side.moveTo(-23, 10);
    side.lineTo(21, 10);
    side.lineTo(27, 14.5);
    side.lineTo(18, 21.5);
    side.lineTo(-20, 23);
    side.lineTo(-24, 18);
    side.closePath();
    const hull = new THREE.ExtrudeGeometry(side, { depth: 19, bevelEnabled: true, bevelSize: 1.6, bevelThickness: 1.6, bevelSegments: 3 });
    hull.translate(0, 0, -9.5);
    add(hull, k.body, k.root);
    add(box(42, 1, 5.4, 0.4), k.accent, k.root).position.set(-1, 24.5, 0);
    lamps(k, 25.6, 15, 6.5);
    exhausts(k, -25, 14, 5.5, 1.1);

    const fan = new THREE.Group();
    fan.position.set(-25.5, 29, 0);
    k.root.add(fan);
    add(new THREE.TorusGeometry(7.4, 1.1, 10, 32), k.dark, fan).rotation.y = Math.PI / 2;
    add(new THREE.SphereGeometry(1.6, 12, 10), k.accent, fan);
    for (let i = 0; i < 3; i++) {
      const blade = add(box(0.8, 6.4, 2.6, 0.3), k.steel, fan);
      const a = (i / 3) * Math.PI * 2;
      blade.position.set(0, Math.cos(a) * 3.4, Math.sin(a) * 3.4);
      blade.rotation.x = a + 0.4;
    }
    add(box(3, 8, 2.4, 0.6), k.gun, k.root).position.set(-24, 21.5, 0);

    add(new THREE.CylinderGeometry(9.8, 10.8, 3, 28), k.dark, k.turret).position.y = -2.4;
    const dome = add(new THREE.SphereGeometry(9, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), k.body, k.turret);
    dome.scale.set(1.3, 0.95, 1);
    add(box(9.5, 5.6, 7, 1.6), k.dark, k.turret).position.set(10.8, 0.6, 0);
    add(along(new THREE.CylinderGeometry(0.9, 0.9, 7, 10)), k.gun, k.turret).position.set(2, 8.6, 3.6);
    add(along(new THREE.CylinderGeometry(1.35, 1.65, 27, 16)), k.gun, k.pivot).position.x = 13.5;
    add(along(new THREE.CylinderGeometry(2, 2, 4.4, 16)), k.gun, k.pivot).position.x = 27.6;
    return { hat: V3(-2, 8, 0), face: V3(15.2, -2.2, 0) };
  },

  /** No tracks at all: a low wedge riding on four glowing hover pads. */
  hover(k) {
    const side = new THREE.Shape();
    side.moveTo(-24, 10);
    side.lineTo(19, 9);
    side.lineTo(27.5, 13.5);
    side.lineTo(19, 21.5);
    side.lineTo(-19, 22.5);
    side.lineTo(-25, 18);
    side.closePath();
    const hull = new THREE.ExtrudeGeometry(side, { depth: 21, bevelEnabled: true, bevelSize: 1.3, bevelThickness: 1.3, bevelSegments: 2 });
    hull.translate(0, 0, -10.5);
    add(hull, k.body, k.root);
    add(box(44, 2, 17, 0.8), k.dark, k.root).position.set(0, 9.4, 0);
    const glow = new THREE.MeshBasicMaterial({ color: k.look.accent });
    for (const x of [-14, 14]) for (const z of [-9, 9]) {
      add(new THREE.CylinderGeometry(4.4, 5.2, 2.6, 20), k.dark, k.root).position.set(x, 7, z);
      const ring = add(new THREE.TorusGeometry(4.5, 0.6, 8, 24), glow, k.root);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(x, 5.6, z);
      const disc = add(new THREE.CircleGeometry(3.8, 20), new THREE.MeshBasicMaterial({ color: '#c8fbff' }), k.root);
      disc.rotation.x = Math.PI / 2;
      disc.position.set(x, 5.5, z);
    }
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(64, 34), new THREE.MeshBasicMaterial({
      map: radialTexture([[0, 'rgba(120,250,255,.75)'], [0.45, 'rgba(80,220,255,.25)'], [1, 'rgba(60,200,255,0)']], 128),
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = 0.6;
    k.root.add(pool);
    const pink = new THREE.MeshBasicMaterial({ color: '#ff4fd8' });
    for (const z of [-11.9, 11.9]) {
      add(new THREE.BoxGeometry(36, 0.7, 0.7), glow, k.root).position.set(-1, 21.6, z);
      add(new THREE.BoxGeometry(40, 0.6, 0.6), pink, k.root).position.set(0, 11.4, z);
    }
    const nose = add(new THREE.BoxGeometry(0.8, 1.4, 17), glow, k.root);
    nose.position.set(23.4, 17.6, 0);
    nose.rotation.z = -0.75;
    for (const z of [-6, 6]) {
      add(along(new THREE.CylinderGeometry(2.6, 3.1, 5, 16)), k.dark, k.root).position.set(-25.5, 15, z);
      const flame = add(new THREE.CircleGeometry(2.2, 16), pink, k.root);
      flame.rotation.y = -Math.PI / 2;
      flame.position.set(-28.1, 15, z);
    }
    for (const s of [-1, 1]) {
      const wing = add(box(11, 0.9, 5.4, 0.3), k.body, k.root);
      wing.position.set(-8, 16, s * 13.6);
      wing.rotation.set(s * 0.25, 0, -0.18);
      for (const [x, y, len, rz] of [[6, 16.5, 14, -0.42], [-10, 18.5, 9, 0], [-16, 14, 7, 0.9]] as const) {
        const line = add(new THREE.BoxGeometry(len, 0.5, 0.5), glow, k.root);
        line.position.set(x, y, s * 11.9);
        line.rotation.z = rz;
      }
    }

    add(new THREE.CylinderGeometry(8.4, 10, 9, 6).rotateY(Math.PI / 6), k.body, k.turret);
    add(new THREE.CylinderGeometry(6, 8.4, 1.8, 6).rotateY(Math.PI / 6), k.dark, k.turret).position.y = 5.4;
    add(box(6, 6.4, 8.4, 1.2), k.dark, k.turret).position.set(11, 0.2, 0);
    add(along(new THREE.CylinderGeometry(1.5, 1.9, 27, 16)), k.gun, k.pivot).position.x = 13.5;
    for (const x of [9, 15, 21]) add(new THREE.TorusGeometry(2.15, 0.45, 8, 18).rotateY(Math.PI / 2), glow, k.pivot).position.x = x;
    add(along(new THREE.CylinderGeometry(2.4, 2, 4.4, 16)), k.gun, k.pivot).position.x = 27.4;
    add(new THREE.CircleGeometry(1.5, 16).rotateY(Math.PI / 2), pink, k.pivot).position.x = 29.65;
    return { hat: V3(-2, 6.4, 0), face: V3(14, -2, 0) };
  },
};

/* ------------------------------------------------------------------ gear */

function cupola(k: Kit, at: THREE.Vector3) {
  add(new THREE.CylinderGeometry(5, 5.4, 2.6, 22), k.dark, k.turret).position.set(at.x - 1, at.y + 1, 0);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    add(new THREE.BoxGeometry(1.4, 1.2, 1.4), standard('#9fd8ff', { metalness: 0.2, roughness: 0.1 }), k.turret).position.set(at.x - 1 + Math.cos(a) * 4.6, at.y + 2, Math.sin(a) * 4.6);
  }
  const hatch = add(new THREE.TorusGeometry(2, 0.55, 8, 16), k.steel, k.turret);
  hatch.rotation.x = Math.PI / 2;
  hatch.position.set(at.x - 1, at.y + 2.5, 0);
}

function moustache(k: Kit, at: THREE.Vector3) {
  const tache = standard('#2a1d18', { roughness: 0.75 });
  const o = V3(at.x - 15.8, at.y + 3.6, 0);
  for (const s of [-1, 1]) {
    const points = [V3(15.8, -3.6, 0), V3(16.6, -4.6, s * 5), V3(15.6, -3, s * 10), V3(14.2, -0.3, s * 12.6), V3(13.2, -1.6, s * 11.4), V3(13.8, -2.8, s * 10.6)];
    add(taperTube(points.map(p => p.add(o)), 2.1, 0.8, 30, 10), tache, k.turret);
  }
}

const GEAR: Record<Gear, (k: Kit, a: Anchors) => void> = {
  cap(k, { hat }) {
    const profile = [[0, 0], [7.4, 0], [7.8, 1.2], [8.2, 4.4], [6.6, 5.6], [0, 5.8]].map(([a, b]) => new THREE.Vector2(a, b));
    add(new THREE.LatheGeometry(profile, 28), standard('#2f3a4e', { roughness: 0.6 }), k.turret).position.copy(hat);
    add(new THREE.CylinderGeometry(8, 8, 0.5, 28), standard('#c7a23a', { metalness: 0.6, roughness: 0.3 }), k.turret).position.set(hat.x, hat.y + 1.4, 0);
    const visor = add(new THREE.CylinderGeometry(9.6, 9.6, 1, 28, 1, false, -1.1, 2.2), standard('#141a26', { roughness: 0.3 }), k.turret);
    visor.position.set(hat.x + 1.5, hat.y + 0.3, 0);
    visor.rotation.z = -0.12;
    badge(k, V3(hat.x + 7.6, hat.y + 3.8, 0), '#ffc93c');
  },

  tophat(k, { hat, face }) {
    const black = standard('#16161c', { roughness: 0.45 });
    const g = new THREE.Group();
    g.position.copy(hat);
    g.rotation.z = 0.12;
    k.turret.add(g);
    add(new THREE.CylinderGeometry(10, 10, 0.9, 30), black, g).position.y = 0.45;
    add(new THREE.CylinderGeometry(5.8, 6.3, 12, 28), black, g).position.y = 6.6;
    add(new THREE.CylinderGeometry(6.38, 6.42, 2.4, 28), standard('#c0392b', { roughness: 0.5 }), g).position.y = 2.2;
    const gold = standard('#f2c14e', { metalness: 0.85, roughness: 0.25 });
    add(new THREE.TorusGeometry(2.6, 0.45, 8, 24), gold, k.turret).position.set(face.x - 6, face.y + 6, 10.2);
    add(taperTube([V3(face.x - 6, face.y + 3.4, 10.4), V3(face.x - 8.6, face.y + 1.2, 10.7), V3(face.x - 11.8, face.y + 2.4, 10.4)], 0.3, 0.3, 10, 5), gold, k.turret);
  },

  beret(k, { hat }) {
    const cloth = standard('#7a1f2b', { roughness: 0.85 });
    const beret = add(blobGeo(41, 0.1), cloth, k.turret);
    beret.scale.set(7.6, 2.4, 7.2);
    beret.position.set(hat.x, hat.y + 1.6, 0);
    beret.rotation.z = 0.22;
    add(new THREE.CylinderGeometry(0.5, 0.5, 1.4, 8), cloth, k.turret).position.set(hat.x - 0.6, hat.y + 4, 0);
    badge(k, V3(hat.x + 6.2, hat.y + 2.4, 0), '#ffc93c');
  },

  hardhat(k, { hat }) {
    const yellow = new THREE.MeshPhysicalMaterial({ color: '#ffc21a', roughness: 0.3, clearcoat: 0.9 });
    add(new THREE.SphereGeometry(7.4, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), yellow, k.turret).position.copy(hat);
    const brim = add(new THREE.CylinderGeometry(9.4, 9.4, 0.8, 30), yellow, k.turret);
    brim.position.set(hat.x + 0.8, hat.y + 0.3, 0);
    brim.scale.set(1.15, 1, 1);
    add(box(15, 1.8, 2, 0.6), yellow, k.turret).position.set(hat.x, hat.y + 6.6, 0);
    const crateFace = canvasTexture(64, 64, x => {
      x.fillStyle = '#d9a35f';
      x.fillRect(0, 0, 64, 64);
      x.strokeStyle = '#7a4f24';
      x.lineWidth = 6;
      x.strokeRect(3, 3, 58, 58);
      x.beginPath();
      x.moveTo(6, 6);
      x.lineTo(58, 58);
      x.stroke();
    });
    const wood = new THREE.MeshStandardMaterial({ map: crateFace, roughness: 0.75 });
    const strap = standard('#2b2f38', { roughness: 0.6 });
    for (const [y, z, s] of [[27.2, -5, 8], [27.2, 5, 8], [34, 0, 7]] as const) add(box(s, s * 0.9, s, 0.5), wood, k.root).position.set(-19.5, y, z);
    add(box(1.2, 13, 20.4, 0.4), strap, k.root).position.set(-19.5, 29.5, 0);
  },

  bush(k, { hat }) {
    const r = random(77);
    const leaves = vertexColored({ roughness: 0.9 });
    const greens = ['#3f7a35', '#5c9a3e', '#2e5f2c', '#7aa84a'].map(c => new THREE.Color(c));
    const blob = (x: number, y: number, z: number, s: number, parent: THREE.Object3D) => {
      const g = blobGeo(Math.floor(r() * 1000), 0.25);
      const tint = greens[Math.floor(r() * greens.length)]!;
      paint(g, (_p, n, c) => void c.copy(tint).multiplyScalar(0.75 + 0.35 * Math.max(0, n.y)));
      add(g, leaves, parent).position.set(x, y, z);
      parent.children.at(-1)!.scale.setScalar(s);
    };
    for (const [x, z, s] of [[-6, -6, 4.6], [-1, 5, 4.2], [-8, 3, 3.8], [3, -5, 3.4]] as const) blob(hat.x + x + 3, hat.y + 1.4, z, s, k.turret);
    for (const [x, z, s] of [[-12, -11, 4], [8, 11.5, 3.6], [-18, 10, 3.4], [15, -11, 3.2]] as const) blob(x, 23.5, z, s, k.root);
    const reed = standard('#8a9b4a', { roughness: 0.8 });
    for (let i = 0; i < 5; i++) {
      const stalk = add(new THREE.CylinderGeometry(0.22, 0.32, 9 + r() * 5, 5), reed, k.turret);
      stalk.position.set(hat.x - 4 + r() * 6, hat.y + 6, -4 + r() * 8);
      stalk.rotation.set((r() - 0.5) * 0.5, 0, (r() - 0.5) * 0.6);
    }
    add(taperTube([V3(-19, 22, 9), V3(-19.5, 34, 9), V3(-17, 40, 9), V3(-14.5, 40.5, 9)], 1.5, 1.3, 14, 10), k.gun, k.root);
  },

  goggles(k, { hat }) {
    const strap = standard('#5a3b25', { roughness: 0.8 });
    const brass = standard('#c9a24a', { metalness: 0.75, roughness: 0.3 });
    const glass = new THREE.MeshPhysicalMaterial({ color: '#7fd4ff', metalness: 0.3, roughness: 0.05, clearcoat: 1 });
    const band = add(new THREE.TorusGeometry(8, 0.9, 6, 36), strap, k.turret);
    band.rotation.x = Math.PI / 2;
    band.position.set(hat.x + 2, hat.y - 4, 0);
    band.scale.set(1.3, 1, 1);
    for (const s of [-1, 1]) {
      const eye = new THREE.Group();
      eye.position.set(hat.x + 11.2, hat.y - 3, s * 3.4);
      eye.rotation.z = -0.5;
      k.turret.add(eye);
      add(new THREE.CylinderGeometry(2.8, 2.8, 2.2, 20).rotateZ(Math.PI / 2), brass, eye);
      add(new THREE.CircleGeometry(2.3, 20).rotateY(Math.PI / 2), glass, eye).position.x = 1.15;
    }
    const scarf = new THREE.MeshStandardMaterial({ color: '#ff5b3a', roughness: 0.7, side: THREE.DoubleSide });
    const tail = new THREE.PlaneGeometry(18, 3.2, 12, 1);
    const p = tail.attributes.position!;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      p.setY(i, p.getY(i) + Math.sin((x + 9) * 0.35) * 1.4 - (x + 9) * 0.12);
      p.setZ(i, Math.sin((x + 9) * 0.25) * 1.2);
    }
    tail.computeVertexNormals();
    add(tail, scarf, k.turret).position.set(hat.x - 17, hat.y - 4.5, 10);
  },

  bicorne(k, { hat }) {
    const black = standard('#14161c', { roughness: 0.5 });
    const gold = standard('#f2c14e', { metalness: 0.85, roughness: 0.25 });
    const half = new THREE.Shape();
    half.moveTo(-11, 0);
    half.absellipse(0, 0, 11, 7, Math.PI, 0, true);
    half.lineTo(-11, 0);
    const hatGeo = new THREE.ExtrudeGeometry(half, { depth: 3.2, bevelEnabled: true, bevelSize: 0.8, bevelThickness: 0.8, bevelSegments: 2 });
    hatGeo.translate(0, 0, -1.6);
    add(hatGeo, black, k.turret).position.set(hat.x, hat.y + 0.6, 0);
    const trim = new THREE.EllipseCurve(0, 0, 11.2, 7.2, Math.PI, 0, true);
    const pts = trim.getPoints(30).map(v => V3(v.x, v.y, 0));
    for (const s of [-1, 1]) {
      add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 30, 0.45, 6, false), gold, k.turret).position.set(hat.x, hat.y + 0.6, s * 2.5);
    }
    const cockade = add(new THREE.CylinderGeometry(2.2, 2.2, 0.6, 20), standard('#e8402e', { roughness: 0.5 }), k.turret);
    cockade.rotation.x = Math.PI / 2;
    cockade.position.set(hat.x + 2, hat.y + 4.2, 2.9);
    add(new THREE.SphereGeometry(1, 12, 8), standard('#ffffff', { roughness: 0.4 }), k.turret).position.set(hat.x + 2, hat.y + 4.2, 3.3);
  },
};

/* ------------------------------------------------------------------ themes */

/** Flat art on both flanks; `directional` art is mirrored on the far side so it still faces forward. */
function decals(parent: THREE.Object3D, map: THREE.Texture, w: number, h: number, x: number, y: number, z: number, directional = true) {
  const far = directional ? map.clone() : map;
  if (directional) {
    far.wrapS = THREE.RepeatWrapping;
    far.repeat.x = -1;
    far.needsUpdate = true;
  }
  for (const s of [1, -1]) {
    const plane = add(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: s > 0 ? map : far, transparent: true, roughness: 0.5 }), parent);
    plane.position.set(x, y, s * z);
    if (s < 0) plane.rotation.y = Math.PI;
  }
}

function fin(points: [number, number][], depth: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(...points[0]!);
  for (let i = 1; i < points.length; i += 2) shape.quadraticCurveTo(...points[i]!, ...points[i + 1]!);
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: 0.6, bevelThickness: 0.6, bevelSegments: 2 }).translate(0, 0, -depth / 2);
}

const THEMES: Record<Theme, (k: Kit, a: Anchors) => void> = {
  /** A dorsal fin, a tail fin, a white belly and a painted jaw full of teeth. */
  shark(k, { hat }) {
    const belly = new THREE.MeshPhysicalMaterial({ color: '#f4f7fb', roughness: 0.32, clearcoat: 0.9 });
    add(box(44.6, 3.4, 22.6, 1.2), belly, k.root).position.set(0, 12.6, 0);
    add(fin([[-9, 0], [-4, 7], [3, 15], [3.6, 7], [8.5, 0]], 1.6), k.body, k.turret).position.set(hat.x - 1.5, hat.y - 1.4, 0);
    add(fin([[2, 0], [-4, 6], [-10, 14], [-4.5, 10], [-2.5, 8.5], [1, 4], [5, 0]], 1.4), k.body, k.root).position.set(-21, 21.6, 0);
    for (const s of [-1, 1]) {
      const side = add(fin([[0, 0], [-4, -1], [-11, -6], [-4, -3.5], [3, -3]], 0.8), k.body, k.root);
      side.position.set(4, 17.5, s * 11.6);
      side.rotation.x = s * -0.6;
    }
    decals(k.root, sharkTexture(), 19, 9.5, 13, 15.5, 11.07);
    decals(k.turret, gillTexture(), 9, 6, -5, -0.4, 9.82);
  },

  /** Ears, eyes, whiskers, fangs and a striped tail on the heavy chassis. */
  tiger(k, { hat }) {
    const black = standard('#1f1a17', { roughness: 0.6 });
    const pink = standard('#ff9eb5', { roughness: 0.6 });
    for (const s of [-1, 1]) {
      const ear = add(fin([[-4, 0], [-3.6, 6], [0, 8], [3.6, 6], [4, 0]], 1.8), k.body, k.turret);
      ear.position.set(hat.x + 3, hat.y - 2, s * 7.6);
      ear.rotation.y = Math.PI / 2;
      const inner = add(fin([[-2.4, 0], [-2, 3.8], [0, 5.2], [2, 3.8], [2.4, 0]], 0.4), pink, k.turret);
      inner.position.set(hat.x + 4.4, hat.y - 1.2, s * 7.6);
      inner.rotation.y = Math.PI / 2;
      const eye = new THREE.Group();
      eye.position.set(14.62, 3, s * 9.3);
      eye.rotation.y = Math.PI / 2;
      k.turret.add(eye);
      add(new THREE.CircleGeometry(2.4, 20), standard('#fff8e8', { roughness: 0.3 }), eye);
      add(new THREE.CircleGeometry(1.8, 20), standard('#a8d93a', { roughness: 0.25 }), eye).position.z = 0.05;
      add(new THREE.PlaneGeometry(0.7, 2.9), black, eye).position.z = 0.1;
      const brow = add(box(0.6, 0.9, 5.4, 0.2), black, k.turret);
      brow.position.set(14.7, 5.6, s * 9.3);
      brow.rotation.x = s * 0.35;
      for (let i = 0; i < 3; i++) {
        const whisker = add(new THREE.CylinderGeometry(0.12, 0.18, 9, 4), standard('#fff8e8'), k.turret);
        whisker.position.set(18.2, 1.6 - i * 1.3, s * 10.4);
        whisker.rotation.set(Math.PI / 2 + s * (0.25 - i * 0.12), 0, 0.15 * (i - 1));
      }
      const fang = add(new THREE.ConeGeometry(0.9, 3.2, 10), standard('#fffdf4', { roughness: 0.3 }), k.turret);
      fang.position.set(17.9, -6.6, s * 3.2);
      fang.rotation.x = Math.PI;
    }
    const nose = add(new THREE.ConeGeometry(1.6, 1.6, 3), pink, k.turret);
    nose.position.set(17.9, 3.9, 0);
    nose.rotation.set(0, 0, -Math.PI / 2);
    const orange = new THREE.Color(k.look.body);
    const dark = new THREE.Color('#1f1a17');
    const tail = taperTube([V3(-24, 21, -7), V3(-30, 25, -7), V3(-34, 32, -6.5), V3(-32, 38, -6), V3(-28, 40, -6)], 1.5, 1, 30, 10);
    add(paint(tail, (p, _n, c) => void c.copy(Math.floor((p.y - 19) / 3.2) % 2 ? dark : orange)), vertexColored({ roughness: 0.6 }), k.root);
    decals(k.root, clawTexture(), 15, 7, -9, 10.4, 18.76);
  },

  /** A jewelled crown, a velvet drape with gold fringe and a ruby on the nose. */
  royal(k, { hat }) {
    const gold = new THREE.MeshPhysicalMaterial({ color: '#f5c542', metalness: 1, roughness: 0.2, clearcoat: 0.6 });
    const crown = new THREE.Group();
    crown.position.set(hat.x - 1, hat.y + 1.5, 0);
    k.turret.add(crown);
    add(new THREE.CylinderGeometry(5.2, 5.6, 3.4, 28, 1, true), new THREE.MeshPhysicalMaterial({ color: '#f5c542', metalness: 1, roughness: 0.2, clearcoat: 0.6, side: THREE.DoubleSide }), crown);
    add(new THREE.SphereGeometry(5, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), standard('#8e1b2e', { roughness: 0.85 }), crown).scale.set(1, 0.75, 1);
    const pearl = new THREE.MeshPhysicalMaterial({ color: '#fffaf0', roughness: 0.15, clearcoat: 1 });
    const gems = [new THREE.MeshPhysicalMaterial({ color: '#e0115f', roughness: 0.05, clearcoat: 1 }), new THREE.MeshPhysicalMaterial({ color: '#1f5fe0', roughness: 0.05, clearcoat: 1 })];
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      add(new THREE.ConeGeometry(1.2, 3.8, 8), gold, crown).position.set(Math.cos(a) * 5.2, 3.6, Math.sin(a) * 5.2);
      add(new THREE.SphereGeometry(0.75, 10, 8), pearl, crown).position.set(Math.cos(a) * 5.2, 5.7, Math.sin(a) * 5.2);
      const b = a + Math.PI / 5;
      add(new THREE.SphereGeometry(0.85, 10, 8), gems[i % 2]!, crown).position.set(Math.cos(b) * 5.7, 0.2, Math.sin(b) * 5.7);
    }
    add(new THREE.SphereGeometry(1.2, 12, 10), gold, crown).position.y = 4.6;
    decals(k.root, drapeTexture(), 40, 7, -1, 10.6, 16.75, false);
    decals(k.turret, crestTexture(), 8, 9, -1.5, -0.3, 9.86, false);
    const ruby = add(new THREE.SphereGeometry(1.9, 16, 12), gems[0]!, k.root);
    ruby.scale.set(0.6, 1.3, 1);
    ruby.position.set(25.2, 16.4, 0);
    const setting = add(new THREE.TorusGeometry(2.2, 0.45, 8, 20), gold, k.root);
    setting.rotation.y = Math.PI / 2;
    setting.scale.set(1, 1.25, 1);
    setting.position.set(25, 16.4, 0);
  },

  /** A glowing visor and twin fins on the hover tank's turret. */
  cyber(k, { hat }) {
    const glow = new THREE.MeshBasicMaterial({ color: k.look.accent });
    add(box(0.6, 2, 9.6, 0.25), glow, k.turret).position.set(7.9, 1.6, 0);
    for (const s of [-1, 1]) {
      const fin = add(box(5, 7.5, 0.6, 0.25), k.dark, k.turret);
      fin.position.set(hat.x - 4, hat.y + 2, s * 3.6);
      fin.rotation.z = 0.45;
      add(box(1.6, 0.6, 0.7, 0.2), glow, k.turret).position.set(hat.x - 5.8, hat.y + 5.6, s * 3.6);
    }
    add(new THREE.SphereGeometry(1.6, 14, 10), new THREE.MeshBasicMaterial({ color: '#ff4fd8' }), k.turret).position.set(hat.x + 2, hat.y - 0.2, 0);
  },
};

function sharkTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 128, (x, w, h) => {
    x.clearRect(0, 0, w, h);
    x.fillStyle = '#16161c';
    x.beginPath();
    x.moveTo(40, 64);
    x.quadraticCurveTo(150, 30, 252, 40);
    x.lineTo(252, 98);
    x.quadraticCurveTo(150, 104, 40, 64);
    x.fill();
    x.fillStyle = '#d8283a';
    x.beginPath();
    x.moveTo(52, 64);
    x.quadraticCurveTo(150, 40, 246, 48);
    x.lineTo(246, 90);
    x.quadraticCurveTo(150, 94, 52, 64);
    x.fill();
    x.fillStyle = '#ffffff';
    for (let i = 0; i < 9; i++) {
      const t = i / 8;
      const tx = 70 + t * 170;
      const top = 54 - 10 * t + 4;
      const bottom = 86 + 2 * t - 4;
      x.beginPath();
      x.moveTo(tx - 8, top);
      x.lineTo(tx + 8, top);
      x.lineTo(tx, top + 16);
      x.fill();
      x.beginPath();
      x.moveTo(tx - 8, bottom);
      x.lineTo(tx + 8, bottom);
      x.lineTo(tx, bottom - 14);
      x.fill();
    }
    x.fillStyle = '#16161c';
    x.beginPath();
    x.arc(150, 24, 17, 0, 7);
    x.fill();
    x.fillStyle = '#ffffff';
    x.beginPath();
    x.arc(150, 24, 14, 0, 7);
    x.fill();
    x.fillStyle = '#16161c';
    x.beginPath();
    x.arc(155, 24, 8, 0, 7);
    x.fill();
    x.fillStyle = '#ffffff';
    x.beginPath();
    x.arc(158, 20, 2.6, 0, 7);
    x.fill();
  });
}

function gillTexture(): THREE.CanvasTexture {
  return canvasTexture(96, 64, (x, w, h) => {
    x.clearRect(0, 0, w, h);
    x.strokeStyle = 'rgba(20,30,44,.85)';
    x.lineWidth = 5;
    x.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      x.beginPath();
      x.arc(30 + i * 20, 32, 22, -0.9, 0.9);
      x.stroke();
    }
  });
}

function clawTexture(): THREE.CanvasTexture {
  return canvasTexture(128, 64, (x, w, h) => {
    x.clearRect(0, 0, w, h);
    x.fillStyle = 'rgba(255,248,232,.92)';
    for (let i = 0; i < 3; i++) {
      x.beginPath();
      x.moveTo(30 + i * 24, 6);
      x.lineTo(42 + i * 24, 8);
      x.lineTo(28 + i * 24, 58);
      x.lineTo(22 + i * 24, 56);
      x.fill();
    }
  });
}

function drapeTexture(): THREE.CanvasTexture {
  return canvasTexture(512, 96, (x, w, h) => {
    x.clearRect(0, 0, w, h);
    x.fillStyle = '#8e1b2e';
    x.beginPath();
    x.moveTo(0, 0);
    x.lineTo(w, 0);
    for (let i = 16; i >= 0; i--) x.arc(i * 32, 70, 16, 0, Math.PI);
    x.fill();
    x.fillStyle = '#f5c542';
    x.fillRect(0, 0, w, 12);
    for (let i = 0; i <= 16; i++) {
      x.beginPath();
      x.arc(i * 32, 88, 5, 0, 7);
      x.fill();
    }
    for (let i = 0; i < 8; i++) {
      const cx = 32 + i * 64;
      x.beginPath();
      x.moveTo(cx, 22);
      x.quadraticCurveTo(cx + 10, 36, cx, 56);
      x.quadraticCurveTo(cx - 10, 36, cx, 22);
      x.fill();
      x.fillRect(cx - 10, 42, 20, 4);
    }
  });
}

function crestTexture(): THREE.CanvasTexture {
  return canvasTexture(96, 108, (x, w, h) => {
    x.clearRect(0, 0, w, h);
    x.fillStyle = '#f5c542';
    x.beginPath();
    x.moveTo(8, 26);
    x.lineTo(88, 26);
    x.lineTo(88, 62);
    x.quadraticCurveTo(88, 92, 48, 104);
    x.quadraticCurveTo(8, 92, 8, 62);
    x.fill();
    x.fillStyle = '#8e1b2e';
    x.beginPath();
    x.moveTo(16, 32);
    x.lineTo(80, 32);
    x.lineTo(80, 62);
    x.quadraticCurveTo(80, 86, 48, 96);
    x.quadraticCurveTo(16, 86, 16, 62);
    x.fill();
    x.fillStyle = '#f5c542';
    x.beginPath();
    for (const [px, py] of [[26, 74], [22, 46], [36, 58], [48, 40], [60, 58], [74, 46], [70, 74]]) x.lineTo(px!, py!);
    x.fill();
    for (const [px, py] of [[22, 44], [48, 37], [74, 44]]) {
      x.beginPath();
      x.arc(px!, py!, 4, 0, 7);
      x.fill();
    }
  });
}

function badge(k: Kit, at: THREE.Vector3, color: string) {
  const em = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? 1 : 2.2;
    em.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const star = add(new THREE.ExtrudeGeometry(em, { depth: 0.6, bevelEnabled: false }), standard(color, { metalness: 0.7, roughness: 0.25 }), k.turret);
  star.position.copy(at);
  star.rotation.y = Math.PI / 2;
}

/* ------------------------------------------------------------------ shared parts */

function antennaFlag(k: Kit, at: THREE.Vector3) {
  const antenna = new THREE.Group();
  antenna.position.copy(at);
  k.turret.add(antenna);
  add(new THREE.CylinderGeometry(0.32, 0.5, 26, 6), k.steel, antenna).position.y = 13;
  add(new THREE.SphereGeometry(1, 10, 8), k.accent, antenna).position.y = 26.3;
  const flag = new THREE.PlaneGeometry(10, 6.5, 8, 2);
  const design = k.look.flagDesign ?? 'plain';
  const material = design === 'plain'
    ? new THREE.MeshStandardMaterial({ color: k.look.flag, side: THREE.DoubleSide, roughness: 0.6 })
    : new THREE.MeshStandardMaterial({ map: flagTexture(design, k.look.flag), side: THREE.DoubleSide, roughness: 0.6 });
  const banner = add(flag, material, antenna);
  banner.position.set(5.2, 22.4, 0);
  return { antenna, flag, banner };
}

function flagTexture(design: FlagDesign, color: string): THREE.CanvasTexture {
  return canvasTexture(80, 52, (x, w, h) => {
    x.fillStyle = color;
    x.fillRect(0, 0, w, h);
    x.fillStyle = '#ffffff';
    if (design === 'checker') {
      x.fillStyle = '#16161c';
      for (let i = 0; i < 8; i++) for (let j = 0; j < 5; j++) if ((i + j) % 2) x.fillRect(i * 10, j * 10.4, 10, 10.4);
      return;
    }
    x.beginPath();
    if (design === 'star') {
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 ? 8 : 19;
        x.lineTo(w / 2 + Math.cos(a) * r, h / 2 + 2 + Math.sin(a) * r);
      }
    } else if (design === 'wave') {
      x.strokeStyle = '#ffffff';
      x.lineWidth = 5;
      for (const y of [18, 34]) {
        x.beginPath();
        for (let px = 0; px <= w; px += 4) x.lineTo(px, y + Math.sin(px * 0.16) * 5);
        x.stroke();
      }
      return;
    } else if (design === 'bolt') {
      for (const [px, py] of [[46, 4], [26, 28], [38, 28], [30, 48], [56, 20], [43, 20], [52, 4]]) x.lineTo(px!, py!);
    } else {
      for (const [px, py] of [[18, 38], [14, 14], [28, 26], [40, 8], [52, 26], [66, 14], [62, 38]]) x.lineTo(px!, py!);
    }
    x.fill();
  });
}

function windUpKey(root: THREE.Group, at: THREE.Vector3) {
  const key = new THREE.Group();
  key.position.copy(at);
  root.add(key);
  const gold = new THREE.MeshPhysicalMaterial({ color: '#f2c14e', metalness: 1, roughness: 0.22, clearcoat: 0.5 });
  const shaft = add(new THREE.CylinderGeometry(1, 1, 6, 12), gold, key);
  shaft.rotation.z = Math.PI / 2;
  shaft.position.x = -3;
  for (const s of [-1, 1]) add(new THREE.TorusGeometry(3.7, 1.15, 12, 30), gold, key).position.set(-7.6, s * 4.7, 0);
  add(new THREE.SphereGeometry(1.7, 14, 10), gold, key).position.x = -6;
}
