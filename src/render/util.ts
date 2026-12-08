import * as THREE from 'three';
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

const NOISE = new ImprovedNoise();
export const n3 = (x: number, y: number, z: number) => NOISE.noise(x, y, z);
export function fbm(x: number, y: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let f = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * n3(x * f, y * f, z * f);
    f *= 2.03;
    amp *= 0.5;
  }
  return sum;
}

/** Seeded random numbers so the scenery looks the same on every visit. */
export function random(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const standard = (color: THREE.ColorRepresentation, o: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...o });
export const vertexColored = (o: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, ...o });

export function mesh(geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], parent: THREE.Object3D,
  cast = true, receive = true): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast;
  m.receiveShadow = receive;
  parent.add(m);
  return m;
}

type Painter = (p: THREE.Vector3, n: THREE.Vector3, c: THREE.Color, i: number) => void;

/** Bakes per-vertex colour, so most scenery needs no textures. */
export function paint<G extends THREE.BufferGeometry>(geo: G, fn: Painter): G {
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const p = geo.attributes.position!;
  const n = geo.attributes.normal!;
  const colors = new Float32Array(p.count * 3);
  const v = V3();
  const nn = V3();
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    nn.fromBufferAttribute(n, i);
    fn(v, nn, c, i);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/** Non-indexed copy with only position, normal and colour, ready to merge. */
export function bare(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const key of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(key)) g.deleteAttribute(key);
  return g;
}

export function canvasTexture(w: number, h: number, draw: (x: CanvasRenderingContext2D, w: number, h: number) => void,
  { repeat = false } = {}): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function radialTexture(stops: [number, string][], size = 256): THREE.CanvasTexture {
  return canvasTexture(size, size, x => {
    const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    for (const [o, c] of stops) g.addColorStop(o, c);
    x.fillStyle = g;
    x.fillRect(0, 0, size, size);
  });
}

export interface Placement {
  x: number; y: number; z: number;
  s?: number; sx?: number; sy?: number; sz?: number;
  rx?: number; ry?: number; rz?: number;
}

const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler();
const sv = V3();
const pv = V3();

export function placementMatrix(o: Placement, target = m4): THREE.Matrix4 {
  e.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0);
  q.setFromEuler(e);
  sv.set(o.sx ?? o.s ?? 1, o.sy ?? o.s ?? 1, o.sz ?? o.s ?? 1);
  pv.set(o.x, o.y, o.z);
  return target.compose(pv, q, sv);
}

export function instanced(geo: THREE.BufferGeometry, mat: THREE.Material, list: Placement[], parent: THREE.Object3D,
  { cast = true, receive = true, colors }: { cast?: boolean; receive?: boolean; colors?: (i: number) => THREE.Color } = {}) {
  const im = new THREE.InstancedMesh(geo, mat, list.length);
  list.forEach((o, i) => {
    im.setMatrixAt(i, placementMatrix(o));
    if (colors) im.setColorAt(i, colors(i));
  });
  im.castShadow = cast;
  im.receiveShadow = receive;
  parent.add(im);
  return im;
}

/** Merges static meshes that share a material, cutting draw calls by an order of magnitude. */
export function mergeStatic(root: THREE.Object3D, keep: (o: THREE.Object3D) => boolean = () => false): void {
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const buckets = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[]; cast: boolean; receive: boolean }>();
  const merged: THREE.Mesh[] = [];
  root.traverse(o => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh || Array.isArray(m.material) || m.material.transparent) return;
    for (let p: THREE.Object3D | null = m; p && p !== root; p = p.parent) if (keep(p)) return;
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    for (const key of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(key)) g.deleteAttribute(key);
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, m.matrixWorld));
    const key = `${m.material.uuid}|${Object.keys(g.attributes).sort().join()}|${+m.castShadow}${+m.receiveShadow}`;
    if (!buckets.has(key)) buckets.set(key, { mat: m.material, geos: [], cast: m.castShadow, receive: m.receiveShadow });
    buckets.get(key)!.geos.push(g);
    merged.push(m);
  });
  for (const m of merged) m.removeFromParent();
  for (const b of buckets.values()) {
    const geo = mergeGeometries(b.geos, false);
    if (geo) mesh(geo, b.mat, root, b.cast, b.receive);
  }
}
