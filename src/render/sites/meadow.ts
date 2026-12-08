import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { BACK, FRONT } from '../land.ts';
import { pineGeo, treeGeo } from '../models.ts';
import { birdGeo, iron, lantern, post, windsock, woodMaterial } from '../props.ts';
import { canvasTexture, instanced, mesh, paint, standard, V3, vertexColored, type Placement } from '../util.ts';
import type { Site, SiteContext, Swayer } from './index.ts';

const DEPTH = FRONT - BACK;

/** Monday to Wednesday: a swamp pit under a rope bridge, a stone tower with a drawbridge, a windmill and a cottage. */
export const MEADOW: Site = {
  trees: [
    [-404, -60, 3, 1], [-382, -112, 3, 1.2], [-350, -138, 1, 1.1], [-292, -96, 1, 1.25], [-262, -60, 2, 0.85], [-236, -128, 3, 1.15],
    [-196, -80, 1, 1.35], [-170, -40, 2, 0.8], [-150, -122, 3, 1], [-212, -138, 1, 0.9], [36, -100, 0, 1], [44, -136, 1, 1.1],
    [174, -60, 2, 0.9], [168, -132, 3, 1], [244, -70, 4, 1.05], [262, -130, 2, 1.2], [272, -40, 0, 0.8], [330, -96, 1, 1.15],
    [356, -140, 0, 1], [392, -60, 3, 1.15], [410, -120, 4, 1.1], [300, -136, 2, 0.9],
  ],
  rocks: [[-200, -6, 13], [-188, 12, 6], [-150, 14, 7], [-146, -30, 9], [44, 29, 6], [97, 27, 7], [157, 14, 10], [161, -14, 12],
    [171, 12, 5], [-410, 10, 7], [414, 12, 8], [258, 12, 6], [300, -30, 9]],
  perched: [[113, 150, 10, 13], [133, 151, -12, 15], [119, 153, -44, 14], [109, 150, -90, 13], [131, 150, -122, 12], [147, 122, 20, 11],
    [125, 160, 6, 8], [113, 158, -64, 10], [141, 156, -30, 9], [153, 110, -70, 12], [149, 136, -100, 11], [121, 150, 26, 7]],
  sign: { text: 'SWAMP!', x: -162, z: 22 },

  build(ctx) {
    addPool(ctx);
    addFlowers(ctx);
    const planks = addBridge(ctx);
    const sock = addDrawbridge(ctx);
    const sails = addWindmill(ctx);
    addCottage(ctx);
    return {
      planks,
      sock,
      animate: (dt, wind) => void (sails.rotation.z -= dt * (0.4 + Math.abs(wind) * 2.4) * Math.sign(wind || 1)),
    };
  },

  island(g) {
    const mat = vertexColored({ roughness: 0.85 });
    const tree = mesh(treeGeo(11, 1), mat, g, false, false);
    tree.scale.setScalar(0.7);
    tree.position.set(-8, 4, 0);
    const pine = mesh(pineGeo(5, 1), mat, g, false, false);
    pine.scale.setScalar(0.6);
    pine.position.set(14, 4, -4);
  },

  sky(ctx) {
    const flock = Array.from({ length: 7 }, (_, i) => ({ x: -260 + i * 22 + ctx.r() * 14, y: 260 + Math.abs(i - 3) * 9 + ctx.r() * 6, z: -260, s: 2.2, rz: (ctx.r() - 0.5) * 0.3 }));
    instanced(birdGeo(), new THREE.MeshBasicMaterial({ color: '#3a4462', side: THREE.DoubleSide }), flock, ctx.group, { cast: false, receive: false });
  },

  paintFront(c, toPx, inside) {
    for (const [X, Y] of [[-300, 20], [370, 22], [-190, -8]] as const) {
      if (!inside(X, Y, 12)) continue;
      const [a, b] = toPx(X, Y);
      c.lineWidth = 3;
      c.strokeStyle = 'rgba(244,226,190,.8)';
      c.beginPath();
      for (let t = 0; t < 15; t += 0.2) c.lineTo(a + Math.cos(t) * t * 1.6, b + Math.sin(t) * t * 1.6);
      c.stroke();
    }
    for (const [X, Y, rot] of [[-240, 6, 0.4], [300, 28, -0.3]] as const) {
      if (!inside(X, Y, 12)) continue;
      const [a, b] = toPx(X, Y);
      c.save();
      c.translate(a, b);
      c.rotate(rot);
      c.fillStyle = 'rgba(246,234,208,.92)';
      c.fillRect(-16, -3.5, 32, 7);
      for (const sx of [-1, 1]) {
        c.beginPath();
        c.arc(sx * 17, -4, 5, 0, 7);
        c.arc(sx * 17, 4, 5, 0, 7);
        c.fill();
      }
      c.restore();
    }
    const [a, b] = toPx(-360, -12);
    c.save();
    c.translate(a, b);
    c.rotate(-0.12);
    c.fillStyle = '#6b3d1e';
    c.fillRect(-22, -12, 44, 26);
    c.fillStyle = '#8a5229';
    c.beginPath();
    c.ellipse(0, -12, 22, 10, 0, Math.PI, 0);
    c.fill();
    c.fillStyle = '#e7b53c';
    c.fillRect(-22, -3, 44, 4);
    c.fillRect(-3, -14, 6, 12);
    c.strokeStyle = '#3a200e';
    c.lineWidth = 2;
    c.strokeRect(-22, -12, 44, 26);
    c.restore();
    // The tower's door, opening onto the ledge.
    const [l, t] = toPx(113, 106);
    const [r, base] = toPx(133, 82);
    const radius = (r - l) / 2;
    c.fillStyle = '#241812';
    c.beginPath();
    c.moveTo(l, base);
    c.lineTo(l, t + radius);
    c.arc(l + radius, t + radius, radius, Math.PI, 0);
    c.lineTo(r, base);
    c.fill();
  },
};

function addPool({ still, group, layout, r, track }: SiteContext): void {
  const water = layout.water;
  const pad = canvasTexture(128, 128, x => {
    x.fillStyle = '#5cb84a';
    x.beginPath();
    x.arc(64, 64, 62, 0, 7);
    x.fill();
    x.strokeStyle = 'rgba(30,90,30,.6)';
    x.lineWidth = 2;
    for (let a = 0; a < 6.2; a += 0.55) {
      x.beginPath();
      x.moveTo(64, 64);
      x.lineTo(64 + Math.cos(a) * 60, 64 + Math.sin(a) * 60);
      x.stroke();
    }
    x.fillStyle = 'rgba(160,230,120,.5)';
    x.beginPath();
    x.arc(52, 50, 30, 0, 7);
    x.fill();
  });
  const padMat = new THREE.MeshStandardMaterial({ map: pad, roughness: 0.5, side: THREE.DoubleSide });
  for (const [x, z, rad] of [[-96, 10, 7.5], [-60, -18, 9], [-34, 8, 7], [-20, -36, 6]] as const) {
    const lily = mesh(new THREE.CircleGeometry(rad, 24, 0.35, Math.PI * 2 - 0.7), padMat, still, false, true);
    lily.rotation.x = -Math.PI / 2;
    lily.position.set(x, water + 0.35, z);
  }
  const petal = new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  petal.scale(1.2, 2.4, 0.5);
  const lotus = new THREE.Group();
  lotus.position.set(-96, water + 0.5, 10);
  still.add(lotus);
  const pink = standard('#ffb3d1', { roughness: 0.45 });
  for (let i = 0; i < 8; i++) {
    const p = mesh(petal, pink, lotus, false, false);
    p.rotation.set(-0.5, (i * Math.PI) / 4, 0);
    p.position.set(Math.sin((i * Math.PI) / 4) * 1.2, 0, Math.cos((i * Math.PI) / 4) * 1.2);
  }
  mesh(new THREE.SphereGeometry(1.2, 12, 8), standard('#ffd23f'), lotus, false, false).position.y = 0.8;
  const frog = new THREE.Group();
  frog.position.set(-34, water + 0.4, 8);
  frog.rotation.y = 0.5;
  still.add(frog);
  const skin = standard('#5fbf4a', { roughness: 0.45 });
  mesh(new THREE.SphereGeometry(3.2, 20, 14), skin, frog).scale.set(1.15, 0.72, 1);
  for (const s of [-1, 1]) {
    mesh(new THREE.SphereGeometry(1.25, 14, 10), skin, frog).position.set(1.6, 2.2, s * 1.4);
    mesh(new THREE.SphereGeometry(0.9, 12, 8), standard('#ffffff', { roughness: 0.3 }), frog).position.set(2.3, 2.5, s * 1.45);
    mesh(new THREE.SphereGeometry(0.45, 10, 8), standard('#111111', { roughness: 0.2 }), frog).position.set(3.0, 2.55, s * 1.5);
  }
  mesh(new THREE.SphereGeometry(2.2, 14, 10), standard('#d7f2a0'), frog).position.set(1.2, 0.1, 0);
  const reeds: Swayer[] = [];
  const heads: Swayer[] = [];
  for (let i = 0; i < 26; i++) {
    const side = i % 2;
    const x = side ? -2 - r() * 14 : -124 + r() * 14;
    const z = BACK + 6 + r() * (DEPTH - 8);
    const h = 10 + r() * 9;
    reeds.push({ x, y: water - 2 + h / 2, z, sy: h / 16, rz: (r() - 0.5) * 0.25, lean: 0.12 });
    if (r() > 0.35) heads.push({ x, y: water - 2 + h, z, s: 1, lean: 0.12 });
  }
  track(instanced(new THREE.CylinderGeometry(0.32, 0.45, 16, 5), standard('#4c8a3a'), reeds, group, { cast: false }), reeds, { sink: false });
  track(instanced(new THREE.CapsuleGeometry(0.95, 3.6, 4, 8), standard('#7a4a2a', { roughness: 0.9 }), heads, group, { cast: false }), heads, { sink: false });
}

function addFlowers({ still, group, land, r, track, bare }: SiteContext): void {
  const top = (x: number, z = 0) => land.heightAt(x, z);
  const slope = (x: number) => (top(x + 1.5) - top(x - 1.5)) / 3;
  const petal = new THREE.CircleGeometry(1, 6);
  petal.rotateX(-Math.PI / 2);
  const palette = ['#ffffff', '#ffe066', '#ff9ec7', '#ffb35c', '#b9a3ff'].map(c => new THREE.Color(c));
  const flowers: (Swayer & { c: number })[] = [];
  const centers: Swayer[] = [];
  for (let k = 0; k < 18; k++) {
    const cx = -410 + r() * 820;
    if (bare(cx) || Math.abs(slope(cx)) > 0.5) continue;
    const cz = BACK + 6 + r() * (DEPTH - 12);
    const color = Math.floor(r() * 5);
    for (let i = 0; i < 9; i++) {
      const x = cx + (r() - 0.5) * 16;
      const z = cz + (r() - 0.5) * 14;
      if (bare(x)) continue;
      const y = top(x, z) + 2.4 + r();
      flowers.push({ x, y, z, s: 1.1 + r() * 0.5, ry: r() * 6, lean: 0, c: color });
      centers.push({ x, y: y + 0.2, z, s: 0.45, lean: 0 });
    }
  }
  track(instanced(petal, standard('#ffffff', { roughness: 0.6, side: THREE.DoubleSide }), flowers, group, { cast: false, colors: i => palette[flowers[i]!.c]! }), flowers, { sway: false });
  track(instanced(new THREE.SphereGeometry(1, 8, 6), standard('#ffcc33', { roughness: 0.5 }), centers, group, { cast: false }), centers, { sway: false });

  const cap = canvasTexture(128, 64, x => {
    x.fillStyle = '#e8402e';
    x.fillRect(0, 0, 128, 64);
    x.fillStyle = '#ffffff';
    for (const [a, b, rr] of [[20, 20, 7], [60, 14, 6], [100, 22, 8], [40, 44, 5], [84, 46, 6]] as const) {
      x.beginPath();
      x.arc(a, b, rr, 0, 7);
      x.fill();
    }
  });
  const stem = standard('#f4ead2');
  const capMat = new THREE.MeshStandardMaterial({ map: cap, roughness: 0.5 });
  for (const [x, z, s] of [[-206, -26, 1.2], [-200, -20, 0.8], [-214, -18, 0.9], [256, -22, 1], [262, -28, 0.7]] as const) {
    const y = top(x, z);
    mesh(new THREE.CylinderGeometry(0.9 * s, 1.2 * s, 4 * s, 10), stem, still).position.set(x, y + 2 * s, z);
    const head = mesh(new THREE.SphereGeometry(3 * s, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), capMat, still);
    head.position.set(x, y + 3.6 * s, z);
    head.scale.y = 0.7;
  }
}

function addBridge({ still, group, layout }: SiteContext): THREE.InstancedMesh {
  const y = layout.deck.y;
  const dark = standard('#6b4428', { roughness: 0.8 });
  const rope = standard('#dcbc8e', { roughness: 1 });
  const planks = new THREE.InstancedMesh(new RoundedBoxGeometry(8.2, 2.8, 46, 1, 0.8), woodMaterial(), layout.deck.count);
  planks.castShadow = planks.receiveShadow = true;
  group.add(planks);
  for (const z of [-20, 20]) mesh(new THREE.BoxGeometry(76, 2, 2.4), dark, still).position.set(-104, y - 2, z);
  for (const z of [-24, 24]) {
    post(still, -144, y, z, 30, dark, rope);
    post(still, -66, y, z, 30, dark, rope);
    const curve = new THREE.CatmullRomCurve3([V3(-144, y + 19, z), V3(-122, y + 11, z), V3(-100, y + 9, z), V3(-80, y + 12, z), V3(-66, y + 19, z)]);
    mesh(new THREE.TubeGeometry(curve, 30, 0.8, 6), rope, still);
    for (let k = 1; k < 8; k++) {
      const p = curve.getPointAt(k / 8);
      mesh(new THREE.CylinderGeometry(0.22, 0.22, p.y - y, 4), rope, still, false).position.set(p.x, (p.y + y) / 2, z);
    }
  }
  lantern(still, -144, y + 27, 24);
  lantern(still, -66, y + 27, 24);
  return planks;
}

/** The raised drawbridge with its chains; the windsock sits on top of its post. */
function addDrawbridge({ still, group }: SiteContext): THREE.Group {
  const wood = woodMaterial();
  const metal = iron();
  const dark = standard('#6b4428', { roughness: 0.8 });
  const length = 78;
  const draw = new THREE.Group();
  draw.position.set(12, 54, 0);
  draw.rotation.z = -1.08;
  still.add(draw);
  const plank = new RoundedBoxGeometry(8.2, 2.8, 46, 1, 0.8);
  for (let i = 0; i < 9; i++) mesh(plank, wood, draw).position.set(-4.4 - i * 8.4, 0, 0);
  for (const z of [-18, 18]) mesh(new THREE.BoxGeometry(length, 1.4, 2.4), metal, draw).position.set(-length / 2, 1.6, z);
  const tip = V3(-length + 2, 0, 0);
  draw.updateMatrixWorld();
  draw.localToWorld(tip);
  post(still, 18, 54, -4, 66, dark, standard('#dcbc8e', { roughness: 1 }));
  const links: Placement[] = [];
  for (const z of [-20, 20]) {
    const a = V3(tip.x, tip.y, z);
    const d = V3(18, 113, -4).sub(a);
    const n = Math.floor(d.length() / 2.2);
    const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(V3(1, 0, 0), d.clone().normalize()));
    for (let k = 0; k < n; k++) {
      const p = a.clone().addScaledVector(d, k / n);
      links.push({ x: p.x, y: p.y, z: p.z, rx: e.x + (k % 2 ? Math.PI / 2 : 0), ry: e.y, rz: e.z });
    }
  }
  instanced(new THREE.TorusGeometry(1.3, 0.38, 6, 12), metal, links, group);
  lantern(still, 18, 118, -4);
  return windsock(still, group, 20, 114, -4);
}

function addWindmill({ still, group, land }: SiteContext): THREE.Group {
  const top = land.heightAt(206, -112);
  const wm = new THREE.Group();
  wm.position.set(206, top - 1, -112);
  wm.scale.setScalar(1.9);
  still.add(wm);
  const tower = new THREE.LatheGeometry([[13, 0], [12.4, 10], [11.2, 24], [10, 38], [9.2, 46], [0, 46.2]].map(([a, b]) => new THREE.Vector2(a, b)), 8);
  paint(tower, (p, n, c) => void c.set(Math.floor(p.y / 3.2) % 2 ? '#efe2c4' : '#e3d2ae').multiplyScalar(0.92 + 0.08 * Math.max(0, n.x)));
  mesh(tower, vertexColored({ roughness: 0.8, flatShading: true }), wm);
  mesh(new THREE.ConeGeometry(12.5, 15, 8), standard('#b5482e', { flatShading: true, roughness: 0.7 }), wm).position.y = 53.5;
  mesh(new THREE.PlaneGeometry(5, 8), standard('#6b4428'), wm, false).position.set(0, 4, 12.6);
  for (const y of [18, 31]) mesh(new THREE.PlaneGeometry(3.4, 3.4), standard('#3a4a6a', { roughness: 0.3 }), wm, false).position.set(0, y, 11.4 - (y - 18) * 0.1);
  const axle = mesh(new THREE.CylinderGeometry(2.4, 2.4, 6, 12), iron(), wm);
  axle.rotation.x = Math.PI / 2;
  axle.position.set(0, 44, 11);
  const sail = canvasTexture(64, 192, x => {
    x.fillStyle = '#f6efe0';
    x.fillRect(0, 0, 64, 192);
    x.strokeStyle = '#8a6a4a';
    x.lineWidth = 3;
    x.strokeRect(2, 2, 60, 188);
    for (let i = 1; i < 8; i++) {
      x.beginPath();
      x.moveTo(0, i * 24);
      x.lineTo(64, i * 24);
      x.stroke();
    }
    x.beginPath();
    x.moveTo(32, 0);
    x.lineTo(32, 192);
    x.stroke();
  });
  const hub = new THREE.Group();
  hub.position.set(206, top - 1 + 44 * 1.9, -112 + 14.5 * 1.9);
  hub.scale.setScalar(1.9);
  group.add(hub);
  const sailMat = new THREE.MeshStandardMaterial({ map: sail, roughness: 0.8, side: THREE.DoubleSide });
  const dark = standard('#6b4428', { roughness: 0.8 });
  for (let k = 0; k < 4; k++) {
    const arm = new THREE.Group();
    arm.rotation.z = (k * Math.PI) / 2;
    hub.add(arm);
    mesh(new THREE.BoxGeometry(1.4, 34, 1.2), dark, arm).position.y = 17;
    const s = mesh(new THREE.PlaneGeometry(7.5, 27), sailMat, arm);
    s.position.set(4.6, 20, 0.4);
    s.rotation.y = 0.18;
  }
  mesh(new THREE.SphereGeometry(2.6, 14, 10), standard('#ffc93c', { metalness: 0.4, roughness: 0.3 }), hub);
  return hub;
}

function addCottage({ still, land }: SiteContext): void {
  const ck = new THREE.Group();
  ck.position.set(268, land.heightAt(268, -118) - 0.5, -118);
  ck.rotation.y = -0.35;
  ck.scale.setScalar(1.75);
  still.add(ck);
  const wall = canvasTexture(128, 64, x => {
    x.fillStyle = '#f1e4c8';
    x.fillRect(0, 0, 128, 64);
    x.strokeStyle = '#8a5a3a';
    x.lineWidth = 5;
    x.strokeRect(2, 2, 124, 60);
    x.beginPath();
    x.moveTo(0, 32);
    x.lineTo(128, 32);
    x.stroke();
    x.fillStyle = '#3a4a6a';
    x.fillRect(20, 14, 18, 14);
    x.fillRect(90, 14, 18, 14);
    x.fillStyle = '#6b4428';
    x.fillRect(56, 26, 16, 38);
  });
  mesh(new THREE.BoxGeometry(30, 18, 22), new THREE.MeshStandardMaterial({ map: wall, roughness: 0.85 }), ck).position.y = 9;
  const roof = new THREE.Shape();
  roof.moveTo(-18, 0);
  roof.lineTo(0, 14);
  roof.lineTo(18, 0);
  roof.lineTo(-18, 0);
  const rg = new THREE.ExtrudeGeometry(roof, { depth: 26, bevelEnabled: true, bevelSize: 0.8, bevelThickness: 0.8, bevelSegments: 2 });
  rg.translate(0, 0, -13);
  mesh(rg, standard('#c4553a', { roughness: 0.7 }), ck).position.y = 18;
  mesh(new THREE.BoxGeometry(4, 9, 4), standard('#9a8f8a'), ck).position.set(8, 30, -4);
}
