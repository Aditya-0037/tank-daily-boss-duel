import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { bare, canvasTexture, fbm, mesh, n3, paint, random, standard, V3, vertexColored } from './util.ts';

const C = (h: string) => new THREE.Color(h);
const clamp = THREE.MathUtils.clamp;

function noisySphere(detail: number): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  return mergeVertices(g);
}

export function rockGeo(seed: number, { flat = 0.72, moss = 0.55, base = '#8b8297', light = '#b3abbd', mossC = '#7ea85a', detail = 3 } = {}) {
  const g = noisySphere(detail);
  const p = g.attributes.position!;
  const v = V3();
  const o = seed * 3.17;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const big = fbm(v.x * 1.15 + o, v.y * 1.15 + o, v.z * 1.15 - o, 3);
    const ridge = 1 - Math.abs(n3(v.x * 2.7 + o, v.y * 2.7 - o, v.z * 2.7));
    v.multiplyScalar(1 + 0.34 * big + 0.09 * ridge * ridge);
    v.y *= flat;
    if (v.y < -0.28) v.y = -0.28 + (v.y + 0.28) * 0.2;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  const b = C(base);
  const l = C(light);
  const mc = C(mossC);
  return paint(g, (pos, nrm, c) => {
    const t = fbm(pos.x * 2.2 + o, pos.y * 2.2, pos.z * 2.2, 3);
    c.copy(b).lerp(l, clamp(0.5 + 0.9 * t, 0, 1));
    if (nrm.y > 0.45) c.lerp(mc, clamp((nrm.y - 0.45) * 2.4, 0, 1) * moss * (0.55 + 0.6 * (t + 0.5)));
    c.multiplyScalar(0.55 + 0.45 * clamp((pos.y + 0.3) * 1.7, 0, 1));
  });
}

export function blobGeo(seed: number, amp = 0.17, detail = 2) {
  const g = noisySphere(detail);
  const p = g.attributes.position!;
  const v = V3();
  const o = seed * 5.3;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    v.multiplyScalar(1 + amp * fbm(v.x * 1.8 + o, v.y * 1.8 + o, v.z * 1.8, 3));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

export function taperTube(points: THREE.Vector3[], r0: number, r1: number, segs = 12, radial = 8) {
  const curve = new THREE.CatmullRomCurve3(points);
  const g = new THREE.TubeGeometry(curve, segs, 1, radial, false);
  const p = g.attributes.position!;
  const v = V3();
  for (let k = 0; k < p.count; k++) {
    const t = Math.floor(k / (radial + 1)) / segs;
    const c0 = curve.getPointAt(t);
    v.fromBufferAttribute(p, k).sub(c0).multiplyScalar(r0 + (r1 - r0) * t).add(c0);
    p.setXYZ(k, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

export function treeGeo(seed: number, s = 1) {
  const r = random(seed);
  const parts: THREE.BufferGeometry[] = [];
  const h = 18 * s;
  const bx = (r() - 0.5) * 7 * s;
  const bz = (r() - 0.5) * 4 * s;
  const bark1 = C('#7b5236');
  const bark2 = C('#5c3b26');
  const trunk = taperTube([V3(0, -2, 0), V3(bx * 0.2, h * 0.35, 0), V3(bx * 0.7, h * 0.75, bz * 0.5), V3(bx, h, bz)], 3.1 * s, 1.3 * s);
  parts.push(bare(paint(trunk, (p, _n, c) => void c.copy(bark1).lerp(bark2, 0.5 + 0.5 * n3(p.x * 0.4, p.y * 1.3, p.z * 0.4)))));
  for (const [dx, dz, up] of [[1, 0.4, 0.62], [-1, -0.3, 0.72]] as const) {
    const at = (k: number, y: number, z: number) => V3(bx * up + dx * k * s, h * up + y * s, bz * up + dz * z * s);
    parts.push(bare(paint(taperTube([at(0, 0, 0), at(6, 5, 5), at(9, 9, 7)], 1.3 * s, 0.5 * s, 6, 6), (_p, _n, c) => void c.copy(bark1))));
  }
  const dark = C('#2f6d2f');
  const mid = C('#4f9a3c');
  const top = C('#9fd468');
  const warm = C('#c5d65e');
  const cy = h + 4 * s;
  [[0, 8, 0, 11.5], [8, 3, 3, 8.5], [-8, 4, -2, 8.8], [2, 14, -2, 8.4], [-4, 2, 7, 7.4], [5, 7, -7, 7.2], [-6, 11, 4, 6.4]].forEach(([x, y, z, rr], k) => {
    const g = blobGeo(seed * 13 + k, 0.2);
    g.scale(rr! * s, rr! * s * 0.92, rr! * s);
    g.translate(bx + x! * s, cy + y! * s, bz + z! * s);
    parts.push(bare(paint(g, (p, n, c) => {
      const t = clamp((p.y - cy + 6 * s) / (24 * s), 0, 1);
      c.copy(dark).lerp(mid, Math.min(1, t * 1.6)).lerp(top, Math.max(0, t - 0.45) * 1.6);
      c.lerp(warm, Math.max(0, n.y) * 0.18 + Math.max(0, n3(p.x * 0.15, p.y * 0.15, p.z * 0.15)) * 0.25);
      c.multiplyScalar(0.82 + 0.3 * Math.max(0, n.x * -0.3 + n.y * 0.6 + n.z * 0.3));
    })));
  });
  return mergeGeometries(parts);
}

export function pineGeo(seed: number, s = 1, snow = false) {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(1.2 * s, 2.2 * s, 14 * s, 8);
  trunk.translate(0, 7 * s, 0);
  parts.push(bare(paint(trunk, (_p, _n, c) => void c.set('#6a4630'))));
  const d = C('#1f5634');
  const m = C('#3d8a45');
  const l = C('#7cc160');
  const white = C('#f6faff');
  [[13, 16, 9], [10.5, 14, 18], [8, 12, 26], [5.5, 10, 33]].forEach(([rad, hh, y], k) => {
    const g = new THREE.ConeGeometry(rad! * s, hh! * s, 14, 3, false);
    const p = g.attributes.position!;
    const v = V3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const rr = Math.hypot(v.x, v.z);
      if (rr > 0.1) {
        const a = Math.atan2(v.z, v.x);
        const w = 1 + 0.16 * Math.sin(a * 7 + seed + k) + 0.08 * n3(v.x * 0.3, v.y * 0.3, k);
        v.x *= w;
        v.z *= w;
        v.y -= (rr / (rad! * s)) ** 2 * 2.2 * s;
      }
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    g.translate(0, (y! + hh! / 2) * s, 0);
    parts.push(bare(paint(g, (pp, n, c) => {
      const t = clamp((pp.y - y! * s) / (hh! * s), 0, 1);
      c.copy(d).lerp(m, t * 1.3).lerp(l, Math.max(0, t - 0.55) * 1.4 + Math.max(0, n.y) * 0.15);
      if (snow) c.lerp(white, clamp((n.y - 0.2) * 1.8, 0, 1) * (0.6 + 0.4 * t));
    })));
  });
  return mergeGeometries(parts);
}

/** A ribbed saguaro with one or two arms, or a squat barrel cactus with a flower on top. */
export function cactusGeo(seed: number, s = 1, barrel = false) {
  const r = random(seed);
  const dark = C('#3f7a34');
  const light = C('#86c05a');
  const ribbed = (geo: THREE.BufferGeometry, ribs: number) => {
    const p = geo.attributes.position!;
    const v = V3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const a = Math.atan2(v.z, v.x);
      const w = 1 + 0.09 * Math.cos(a * ribs);
      p.setXYZ(i, v.x * w, v.y, v.z * w);
    }
    geo.computeVertexNormals();
    return bare(paint(geo, (q, n, c) => {
      const groove = 0.5 + 0.5 * Math.cos(Math.atan2(q.z, q.x) * ribs);
      c.copy(dark).lerp(light, 0.35 + groove * 0.45 + Math.max(0, n.y) * 0.2);
    }));
  };
  const parts: THREE.BufferGeometry[] = [];
  if (barrel) {
    const body = new THREE.SphereGeometry(5 * s, 22, 14);
    body.scale(1, 0.82, 1);
    body.translate(0, 3.6 * s, 0);
    parts.push(ribbed(body, 14));
    const bloom = new THREE.SphereGeometry(1.5 * s, 10, 8);
    bloom.translate(0, 7.6 * s, 0);
    parts.push(bare(paint(bloom, (_p, _n, c) => void c.set('#ffcf3f'))));
    return mergeGeometries(parts);
  }
  const h = (22 + r() * 10) * s;
  const trunk = new THREE.CapsuleGeometry(3.2 * s, h, 6, 22);
  trunk.translate(0, h / 2 + 2 * s, 0);
  parts.push(ribbed(trunk, 10));
  const arms = 1 + Math.floor(r() * 2);
  for (let k = 0; k < arms; k++) {
    const side = k ? -1 : 1;
    const y = h * (0.38 + r() * 0.2);
    const reach = (6 + r() * 2) * s;
    const elbow = new THREE.CapsuleGeometry(2.1 * s, reach, 4, 16);
    elbow.rotateZ(Math.PI / 2);
    elbow.translate((side * reach) / 2, y, 0);
    parts.push(ribbed(elbow, 8));
    const up = (8 + r() * 6) * s;
    const arm = new THREE.CapsuleGeometry(2.1 * s, up, 4, 16);
    arm.translate(side * reach, y + up / 2, 0);
    parts.push(ribbed(arm, 8));
  }
  if (r() > 0.5) {
    const bloom = new THREE.SphereGeometry(1.4 * s, 10, 8);
    bloom.translate(0, h + 5 * s, 0);
    parts.push(bare(paint(bloom, (_p, _n, c) => void c.set('#ff7fb0'))));
  }
  return mergeGeometries(parts);
}

export function makeBarrel(): THREE.Group {
  const g = new THREE.Group();
  const iron = standard('#4a4f5c', { metalness: 0.7, roughness: 0.4 });
  const profile = [[0, 0], [8, 0], [8.8, 2.5], [9.4, 11], [8.8, 19.5], [8, 22], [0, 22]].map(([a, b]) => new THREE.Vector2(a, b));
  mesh(new THREE.LatheGeometry(profile, 28), new THREE.MeshPhysicalMaterial({ color: '#e8402e', roughness: 0.35, clearcoat: 0.7 }), g);
  for (const y of [3.5, 18.5]) {
    const ring = mesh(new THREE.TorusGeometry(9, 0.9, 8, 32), iron, g);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = y;
  }
  const band = canvasTexture(512, 64, x => {
    x.fillStyle = '#ffd23f';
    x.fillRect(0, 0, 512, 64);
    x.fillStyle = '#1d1d28';
    for (let i = -2; i < 40; i++) {
      x.beginPath();
      x.moveTo(i * 26, 64);
      x.lineTo(i * 26 + 13, 64);
      x.lineTo(i * 26 + 33, 0);
      x.lineTo(i * 26 + 20, 0);
      x.fill();
    }
    x.fillStyle = '#ffd23f';
    x.fillRect(176, 6, 160, 52);
    x.fillStyle = '#1d1d28';
    x.font = '900 40px "Lilita One", Impact, sans-serif';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText('BOOM', 256, 34);
  });
  mesh(new THREE.CylinderGeometry(9.45, 9.45, 7.5, 40, 1, true), new THREE.MeshStandardMaterial({ map: band, roughness: 0.5 }), g, false).position.y = 11;
  mesh(new THREE.CylinderGeometry(7.6, 7.6, 0.8, 24), standard('#b8301f'), g).position.y = 22.2;
  g.rotation.y = Math.PI;
  g.scale.setScalar(1.3);
  return g;
}

export function makeCrate(color = '#22c55e'): { root: THREE.Group; chute: THREE.Group } {
  const root = new THREE.Group();
  const face = canvasTexture(128, 128, x => {
    x.fillStyle = '#d9a35f';
    x.fillRect(0, 0, 128, 128);
    x.strokeStyle = '#9c6a34';
    x.lineWidth = 3;
    for (let i = 1; i < 4; i++) {
      x.beginPath();
      x.moveTo(6, i * 32);
      x.lineTo(122, i * 32);
      x.stroke();
    }
    x.strokeStyle = '#7a4f24';
    x.lineWidth = 10;
    x.strokeRect(5, 5, 118, 118);
    x.fillStyle = '#ffffff';
    x.beginPath();
    x.roundRect(36, 36, 56, 56, 12);
    x.fill();
    x.fillStyle = color;
    x.fillRect(56, 42, 16, 44);
    x.fillRect(42, 56, 44, 16);
  });
  mesh(new RoundedBoxGeometry(18, 16, 18, 2, 1.6), new THREE.MeshStandardMaterial({ map: face, roughness: 0.7 }), root).position.y = 8;
  const chute = new THREE.Group();
  root.add(chute);
  const canopy = new THREE.SphereGeometry(26, 32, 10, 0, Math.PI * 2, 0, Math.PI * 0.42);
  const white = C('#ffffff');
  const red = C('#ff5a4a');
  paint(canopy, (p, _n, c) => {
    const a = Math.atan2(p.z, p.x);
    c.copy(Math.floor((a + Math.PI) / (Math.PI / 5)) % 2 ? white : red).multiplyScalar(0.85 + 0.15 * Math.cos(a * 5) ** 2);
  });
  mesh(canopy, vertexColored({ roughness: 0.55, side: THREE.DoubleSide }), chute).position.y = 25;
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    const top = V3(Math.cos(a) * 18.4, 43, Math.sin(a) * 18.4);
    const bottom = V3(Math.cos(a) * 6, 16, Math.sin(a) * 6);
    const d = top.clone().sub(bottom);
    const line = mesh(new THREE.CylinderGeometry(0.22, 0.22, d.length(), 4), standard('#f4f4f4'), chute, false);
    line.position.copy(bottom).addScaledVector(d, 0.5);
    line.quaternion.setFromUnitVectors(V3(0, 1, 0), d.normalize());
  }
  root.scale.setScalar(1.3);
  return { root, chute };
}
