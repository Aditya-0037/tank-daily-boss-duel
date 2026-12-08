import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MAP } from '../../engine/map.ts';
import { cactusGeo, rockGeo, taperTube } from '../models.ts';
import { birdGeo, iron, lantern, windsock, woodMaterial } from '../props.ts';
import { bare, canvasTexture, mesh, paint, random, standard, V3, vertexColored } from '../util.ts';
import type { Site, SiteContext } from './index.ts';

const C = (h: string) => new THREE.Color(h);
const WOOD = '#7a5233';
const BONE = 'rgba(246,234,208,.92)';

/** Thursday and Friday: low desert, a butte, a quicksand gorge under a mine trestle, and the boss's mesa. */
export const CANYON: Site = {
  trees: [
    [-404, -70, 0, 1.1], [-380, -126, 1, 1], [-350, -40, 4, 0.9], [-300, -110, 3, 1.2], [-280, -60, 2, 0.8], [-262, -132, 0, 0.9],
    [-228, -96, 1, 1.1], [-186, -60, 4, 0.8], [-150, -122, 3, 1], [-146, -74, 2, 0.9],
    [92, -60, 0, 1], [118, -136, 1, 1.2], [160, -84, 2, 0.8], [214, -56, 3, 1.1], [236, -136, 0, 1], [282, -98, 1, 0.9], [270, -36, 4, 0.8],
    [340, -70, 0, 1], [372, -120, 3, 1.15], [396, -48, 2, 0.8], [410, -136, 1, 1],
  ],
  rocks: [[-410, 12, 7], [-366, -20, 10], [-250, 14, 8], [-244, -30, 12], [-140, 14, 7], [-146, -36, 10], [24, 16, 6],
    [76, 16, 9], [84, -26, 12], [300, 14, 8], [330, -30, 11], [414, 10, 8]],
  perched: [[-188, 100, -26, 12]],
  sign: { text: 'QUICKSAND!', x: -152, z: 22 },

  build(ctx) {
    const planks = addTrestle(ctx);
    const sock = addShelf(ctx);
    addWaterTower(ctx);
    addWagon(ctx);
    addAdobe(ctx);
    addSkull(ctx);
    for (const [x, z, seed] of [[-338, -140, 3], [-196, -132, 8], [262, -146, 13]] as const) addStack(ctx, x, z, seed);
    const weeds = addTumbleweeds(ctx);
    const vultures = addVultures(ctx);
    let time = 0;
    return {
      planks,
      sock,
      animate: (dt, wind) => {
        time += dt;
        weeds(dt, wind, time);
        vultures(time);
      },
    };
  },

  island(g, seed) {
    const r = random(seed);
    const butte = new THREE.CylinderGeometry(9, 12, 20, 7, 4);
    const bands = ['#c8693a', '#e09a5c', '#f2c48a', '#b45a30'].map(C);
    mesh(paint(butte, (p, _n, c) => void c.copy(bands[Math.floor((p.y + 10) / 4) % 4]!).multiplyScalar(0.92 + 0.12 * r())), vertexColored({ flatShading: true }), g, false, false)
      .position.set(-8, 13, -2);
    const cactus = mesh(cactusGeo(11, 1), vertexColored({ roughness: 0.85 }), g, false, false);
    cactus.scale.setScalar(0.6);
    cactus.position.set(14, 4, 4);
  },

  paintFront(c, toPx, inside) {
    // The mine: a tunnel into the mesa at the level of the shelf, timbered, with rails, a cart and a lantern.
    if (inside(44, 88, 4) && inside(160, 88, 4)) {
      const [x0, top] = toPx(44, 86);
      const [x1, floor] = toPx(160, 66);
      const g = c.createLinearGradient(0, top, 0, floor);
      g.addColorStop(0, '#1a0e08');
      g.addColorStop(1, '#3a2414');
      c.fillStyle = g;
      c.beginPath();
      c.roundRect(x0, top, x1 - x0, floor - top, 12);
      c.fill();
      const glow = c.createRadialGradient(...toPx(100, 80), 2, ...toPx(100, 80), 90);
      glow.addColorStop(0, 'rgba(255,200,110,.55)');
      glow.addColorStop(1, 'rgba(255,170,70,0)');
      c.fillStyle = glow;
      c.fillRect(x0, top, x1 - x0, floor - top);
      c.fillStyle = '#6e4626';
      c.fillRect(x0 + 6, top, x1 - x0 - 12, 6);
      for (let X = 50; X < 160; X += 22) {
        const [a, b] = toPx(X, 86);
        const [, d] = toPx(X, 66);
        c.fillStyle = '#8a5a30';
        c.fillRect(a - 3, b, 6, d - b);
        c.fillRect(a - 6, b, 12, 9);
        c.fillStyle = 'rgba(40,20,10,.5)';
        c.fillRect(a + 1.5, b + 9, 1.5, d - b - 9);
      }
      c.fillStyle = '#6b4428';
      for (let X = 46; X < 158; X += 4) {
        const [a, b] = toPx(X, 67.4);
        c.fillRect(a, b, 6, 4);
      }
      c.strokeStyle = '#c9ced6';
      c.lineWidth = 2.5;
      for (const Y of [68, 67.2]) {
        c.beginPath();
        c.moveTo(...toPx(46, Y));
        c.lineTo(...toPx(158, Y));
        c.stroke();
      }
      const [cx, cy] = toPx(128, 69);
      c.fillStyle = '#5a5f6b';
      c.beginPath();
      c.moveTo(cx - 26, cy - 26);
      c.lineTo(cx + 26, cy - 26);
      c.lineTo(cx + 20, cy);
      c.lineTo(cx - 20, cy);
      c.fill();
      c.fillStyle = '#f2c14e';
      for (const [dx, dy, rr] of [[-14, -30, 7], [-2, -33, 8], [11, -30, 7], [4, -27, 5]] as const) {
        c.beginPath();
        c.arc(cx + dx, cy + dy, rr, 0, 7);
        c.fill();
      }
      c.fillStyle = '#20232a';
      for (const dx of [-13, 13]) {
        c.beginPath();
        c.arc(cx + dx, cy + 2, 5, 0, 7);
        c.fill();
      }
      const [lx, ly] = toPx(100, 80);
      c.fillStyle = '#ffd27a';
      c.beginPath();
      c.arc(lx, ly, 5, 0, 7);
      c.fill();
    }
    // A buried dinosaur under the desert floor.
    if (inside(-336, 10, 10)) {
      const [a, b] = toPx(-336, 2);
      c.save();
      c.translate(a, b);
      c.fillStyle = BONE;
      c.strokeStyle = BONE;
      c.lineCap = 'round';
      c.beginPath();
      c.ellipse(-62, -18, 22, 13, -0.2, 0, 7);
      c.fill();
      c.beginPath();
      c.moveTo(-82, -12);
      c.lineTo(-44, -6);
      c.lineTo(-46, 2);
      c.lineTo(-80, -2);
      c.fill();
      c.fillStyle = 'rgba(60,30,15,.85)';
      c.beginPath();
      c.arc(-58, -22, 4.5, 0, 7);
      c.fill();
      c.fillStyle = BONE;
      for (let i = 0; i < 6; i++) c.fillRect(-80 + i * 6, -7, 2.5, 5);
      c.lineWidth = 5;
      c.beginPath();
      for (let i = 0; i <= 12; i++) c.lineTo(-40 + i * 9, -16 - Math.sin(i * 0.4) * 10 + i * 1.6);
      c.stroke();
      for (let i = 0; i <= 12; i++) {
        c.beginPath();
        c.arc(-40 + i * 9, -16 - Math.sin(i * 0.4) * 10 + i * 1.6, 4, 0, 7);
        c.fill();
      }
      c.lineWidth = 3;
      for (let i = 1; i < 6; i++) {
        c.beginPath();
        c.arc(-30 + i * 9, -6 - Math.sin(i * 0.4) * 8, 12, 0.2, 2.6);
        c.stroke();
      }
      c.lineWidth = 4.5;
      for (const [x0, y0, x1, y1] of [[10, -6, 4, 18], [4, 18, 14, 30], [30, -2, 36, 22], [36, 22, 28, 32]] as const) {
        c.beginPath();
        c.moveTo(x0, y0);
        c.lineTo(x1, y1);
        c.stroke();
      }
      c.restore();
    }
    // Gold seams in the mesa's lower layers.
    c.lineCap = 'round';
    for (const [X, Y, n] of [[206, 30, 7], [252, 52, 6], [292, 22, 5]] as const) {
      if (!inside(X, Y, 14)) continue;
      const [a, b] = toPx(X, Y);
      c.strokeStyle = 'rgba(242,193,78,.85)';
      c.lineWidth = 3;
      c.beginPath();
      for (let k = 0; k < n; k++) c.lineTo(a + k * 12, b + (k % 2 ? -7 : 6));
      c.stroke();
      c.fillStyle = '#ffe08a';
      for (let k = 0; k < n; k += 2) {
        c.beginPath();
        c.arc(a + k * 12, b + (k % 2 ? -7 : 6), 4, 0, 7);
        c.fill();
      }
    }
    // A clay pot in the terrace.
    if (inside(-176, 34, 10)) {
      const [a, b] = toPx(-176, 34);
      c.fillStyle = 'rgba(190,96,52,.95)';
      c.beginPath();
      c.ellipse(a, b, 17, 14, 0, 0, 7);
      c.fill();
      c.fillRect(a - 9, b - 22, 18, 10);
      c.strokeStyle = 'rgba(250,236,210,.8)';
      c.lineWidth = 2.5;
      c.beginPath();
      for (let k = 0; k <= 8; k++) c.lineTo(a - 15 + k * 3.75, b - 2 + (k % 2 ? -5 : 0));
      c.stroke();
    }
  },
};

/** The mine railway's trestle across the gorge: each plank is a tie with its stretch of rail, so it breaks as one. */
function addTrestle({ still, group, layout }: SiteContext): THREE.InstancedMesh {
  const { deck, water } = layout;
  const tie = (w: number, h: number, d: number, x: number, y: number, z: number, color: string) =>
    bare(paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), (_p, n, c) => void c.set(color).multiplyScalar(0.85 + 0.15 * Math.max(0, n.y))));
  const piece = mergeGeometries([
    tie(deck.step - 1, 2.2, 44, 0, 0, 0, '#8a5a36'),
    tie(deck.step + 0.2, 2.6, 2.8, 0, -2.4, 12, '#5c3b24'),
    tie(deck.step + 0.2, 2.6, 2.8, 0, -2.4, -12, '#5c3b24'),
    tie(deck.step + 0.2, 1.6, 1.4, 0, 1.9, 8, '#9aa3ad'),
    tie(deck.step + 0.2, 1.6, 1.4, 0, 1.9, -8, '#9aa3ad'),
  ])!;
  const planks = new THREE.InstancedMesh(piece, vertexColored({ roughness: 0.7, metalness: 0.12 }), deck.count);
  planks.castShadow = planks.receiveShadow = true;
  group.add(planks);

  const wood = standard(WOOD, { roughness: 0.85 });
  const left = deck.first - deck.step / 2 - 1;
  const right = deck.first + (deck.count - 0.5) * deck.step + 1;
  const bents = 8;
  const xs = Array.from({ length: bents }, (_, i) => left + ((right - left) * i) / (bents - 1));
  const base = water - 4;
  const capY = deck.y - 3.8;
  const beam = (x0: number, y0: number, x1: number, y1: number, z: number, t = 1) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const b = mesh(new THREE.BoxGeometry(t, len, t), wood, still);
    b.position.set((x0 + x1) / 2, (y0 + y1) / 2, z);
    b.rotation.z = Math.atan2(x0 - x1, y1 - y0);
  };
  const tiers = [base, 28, 44, capY];
  for (const z of [17, -17]) {
    for (const x of xs) beam(x, base, x, capY, z, 2.4);
    for (let i = 0; i < bents - 1; i++) {
      const [a, b] = [xs[i]!, xs[i + 1]!];
      for (let t = 0; t < tiers.length - 1; t++) {
        beam(a, tiers[t]!, b, tiers[t + 1]!, z);
        beam(a, tiers[t + 1]!, b, tiers[t]!, z);
        if (t > 0) beam(a, tiers[t]!, b, tiers[t]!, z, 1.4);
      }
    }
  }
  for (const x of xs) mesh(new THREE.BoxGeometry(2.6, 2.6, 42), wood, still).position.set(x, capY, 0);
  lantern(still, left + 2, deck.y + 20, 22);
  mesh(new THREE.CylinderGeometry(1.2, 1.4, 26, 8), wood, still).position.set(left + 2, deck.y + 7, 22);
  return planks;
}

/** The shelf at the foot of the mesa: rails into the rock, an ore cart and the signal post with the windsock. */
function addShelf({ still, group, land, anchor }: SiteContext): THREE.Group {
  const y = land.heightAt(16, 0);
  const steel = standard('#9aa3ad', { metalness: 0.6, roughness: 0.4 });
  const dark = iron();
  const ties = standard('#6b4428', { roughness: 0.9 });
  for (const z of [8, -8]) mesh(new THREE.BoxGeometry(40, 1.6, 1.4), steel, still).position.set(16, y + 2.4, z);
  for (let x = -2; x <= 34; x += 6) mesh(new THREE.BoxGeometry(3, 1.6, 24), ties, still).position.set(x, y + 0.9, 0);
  const cart = new THREE.Group();
  cart.position.set(22, y + 3.2, 0);
  group.add(cart);
  const body = new THREE.CylinderGeometry(9, 7, 8, 4, 1).rotateY(Math.PI / 4);
  body.scale(1.1, 1, 1.25);
  mesh(body, standard('#6d4c3a', { metalness: 0.5, roughness: 0.55 }), cart).position.y = 5.6;
  for (const s of [-1, 1]) mesh(new THREE.BoxGeometry(15.6, 1.2, 1.2), dark, cart).position.set(0, 9.6, s * 9.4);
  const gold = new THREE.MeshPhysicalMaterial({ color: '#f2c14e', metalness: 1, roughness: 0.25, clearcoat: 0.6 });
  for (const [x, z, s] of [[-3, -3, 2.6], [2, 2, 2.9], [4, -4, 2.2], [-2, 4, 2.4], [0, 0, 3.1]] as const) {
    mesh(new THREE.IcosahedronGeometry(s, 0), gold, cart).position.set(x, 10.4 + s * 0.3, z);
  }
  for (const x of [-5, 5]) for (const z of [-8, 8]) {
    const wheel = mesh(new THREE.CylinderGeometry(2.2, 2.2, 1.4, 14), dark, cart);
    wheel.rotation.x = Math.PI / 2;
    wheel.position.set(x, 1, z);
  }
  anchor(cart);
  const post = standard(WOOD, { roughness: 0.85 });
  mesh(new THREE.CylinderGeometry(1.1, 1.5, 40, 8), post, still).position.set(2, y + 18, -22);
  mesh(new THREE.BoxGeometry(7, 1.2, 1.2), post, still).position.set(4, y + 30, -22);
  return windsock(still, group, 3.4, y + 37, -22);
}

/** A wooden water tower on the shelf. */
function addWaterTower({ still, land }: SiteContext): void {
  const x = 16;
  const z = -62;
  const y = land.heightAt(x, z) - 0.5;
  const t = new THREE.Group();
  t.position.set(x, y, z);
  t.scale.setScalar(1.15);
  still.add(t);
  const wood = standard(WOOD, { roughness: 0.85 });
  for (const lx of [-11, 11]) for (const lz of [-11, 11]) mesh(new THREE.CylinderGeometry(1.3, 1.7, 46, 8), wood, t).position.set(lx, 23, lz);
  const brace = (x0: number, y0: number, x1: number, y1: number, z0: number, alongZ: boolean) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const b = mesh(new THREE.BoxGeometry(0.9, len, 0.9), wood, t);
    if (alongZ) {
      b.position.set(z0, (y0 + y1) / 2, (x0 + x1) / 2);
      b.rotation.x = Math.atan2(x1 - x0, y1 - y0);
    } else {
      b.position.set((x0 + x1) / 2, (y0 + y1) / 2, z0);
      b.rotation.z = Math.atan2(x0 - x1, y1 - y0);
    }
  };
  for (const side of [-11, 11]) {
    for (const [y0, y1] of [[4, 24], [24, 44]] as const) {
      brace(-11, y0, 11, y1, side, false);
      brace(-11, y1, 11, y0, side, false);
      brace(-11, y0, 11, y1, side, true);
      brace(-11, y1, 11, y0, side, true);
    }
  }
  mesh(new THREE.CylinderGeometry(15, 15, 1.6, 22), wood, t).position.y = 46;
  const staves = canvasTexture(256, 64, c => {
    for (let i = 0; i < 32; i++) {
      c.fillStyle = ['#9a6a3e', '#8a5c34', '#a8744a'][i % 3]!;
      c.fillRect(i * 8, 0, 8, 64);
      c.fillStyle = 'rgba(40,20,10,.35)';
      c.fillRect(i * 8, 0, 1, 64);
    }
  });
  mesh(new THREE.CylinderGeometry(13, 13.6, 22, 32, 1), new THREE.MeshStandardMaterial({ map: staves, roughness: 0.8 }), t).position.y = 58;
  const hoop = iron();
  for (const hy of [50, 58, 66]) {
    const ring = mesh(new THREE.TorusGeometry(13.5, 0.5, 6, 36), hoop, t);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = hy;
  }
  mesh(new THREE.ConeGeometry(15.5, 10, 32), standard('#7a3a26', { roughness: 0.7 }), t).position.y = 74;
  mesh(taperTube([V3(13, 54, 0), V3(17, 52, 0), V3(19, 46, 0), V3(19, 40, 0)], 1.2, 1.1, 10, 8), hoop, t);
  for (const lx of [-3, 3]) mesh(new THREE.BoxGeometry(0.7, 48, 0.7), wood, t).position.set(lx, 24, 12.2);
  for (let ry = 3; ry < 46; ry += 4) mesh(new THREE.BoxGeometry(6, 0.6, 0.6), wood, t).position.set(0, ry, 12.2);
  mesh(new THREE.SphereGeometry(1.4, 10, 8), iron(), t).position.y = 80;
}

/** A covered wagon parked on the desert floor. */
function addWagon({ still, land }: SiteContext): void {
  const w = new THREE.Group();
  const x = -388;
  const z = -100;
  w.position.set(x, land.heightAt(x, z) - 0.5, z);
  w.rotation.y = -0.35;
  w.scale.setScalar(1.45);
  still.add(w);
  const wood = woodMaterial('#9a6a3e');
  mesh(new RoundedBoxGeometry(28, 6, 13, 1, 0.6), wood, w).position.y = 10;
  for (const s of [-1, 1]) mesh(new THREE.BoxGeometry(28, 2, 0.8), standard('#6b4428'), w).position.set(0, 13.6, s * 6.6);
  const rim = standard('#5a3a22', { roughness: 0.8 });
  const steel = iron();
  for (const wx of [-10, 10]) for (const s of [-1, 1]) {
    const wheel = new THREE.Group();
    wheel.position.set(wx, 6, s * 7.6);
    w.add(wheel);
    mesh(new THREE.TorusGeometry(5.6, 0.75, 6, 22), rim, wheel);
    mesh(new THREE.TorusGeometry(5.9, 0.3, 4, 22), steel, wheel);
    for (let k = 0; k < 6; k++) mesh(new THREE.BoxGeometry(0.55, 10.4, 0.55), rim, wheel).rotation.z = (k * Math.PI) / 6;
    const hub = mesh(new THREE.CylinderGeometry(1.2, 1.2, 1.6, 10), steel, wheel);
    hub.rotation.x = Math.PI / 2;
  }
  const cover = new THREE.CylinderGeometry(8, 8, 25, 18, 1, true, 0, Math.PI).rotateZ(Math.PI / 2);
  cover.scale(1, 1.15, 1);
  mesh(cover, standard('#f3ead8', { roughness: 0.9, side: THREE.DoubleSide }), w).position.y = 13;
  for (const hx of [-11, 0, 11]) {
    const hoop = mesh(new THREE.TorusGeometry(8.2, 0.45, 6, 20, Math.PI), standard('#6b4428'), w);
    hoop.rotation.y = Math.PI / 2;
    hoop.scale.set(1, 1.15, 1);
    hoop.position.set(hx, 13, 0);
  }
  const tongue = mesh(new THREE.BoxGeometry(14, 1.2, 1.2), standard('#6b4428'), w);
  tongue.position.set(-20, 5, 0);
  tongue.rotation.z = 0.3;
  const keg = mesh(new THREE.CylinderGeometry(2.4, 2.4, 5, 12), wood, w);
  keg.position.set(7, 10, 8.4);
  keg.rotation.x = Math.PI / 2;
}

/** A small adobe house with poking roof beams, a ladder and a string of chillies. */
function addAdobe({ still, land }: SiteContext): void {
  const a = new THREE.Group();
  const x = 140;
  const z = -120;
  a.position.set(x, land.heightAt(x, z) - 1, z);
  a.rotation.y = -0.25;
  a.scale.setScalar(1.6);
  still.add(a);
  const mud = standard('#d9925a', { roughness: 0.95 });
  mesh(new RoundedBoxGeometry(30, 16, 20, 3, 2.4), mud, a).position.y = 8;
  mesh(new RoundedBoxGeometry(16, 10, 14, 3, 2), mud, a).position.set(-5, 20, -2);
  const beam = standard('#6b4428', { roughness: 0.85 });
  for (let i = 0; i < 6; i++) {
    const v = mesh(new THREE.CylinderGeometry(0.75, 0.75, 4, 8), beam, a);
    v.rotation.x = Math.PI / 2;
    v.position.set(-12 + i * 4.8, 13.6, 10.8);
  }
  for (let i = 0; i < 3; i++) {
    const v = mesh(new THREE.CylinderGeometry(0.65, 0.65, 3.4, 8), beam, a);
    v.rotation.x = Math.PI / 2;
    v.position.set(-10 + i * 5, 23, 5.4);
  }
  mesh(new THREE.PlaneGeometry(6, 10), standard('#3a2416'), a).position.set(-6, 5, 10.05);
  mesh(new THREE.BoxGeometry(7.4, 1, 1), beam, a).position.set(-6, 10.4, 10.3);
  mesh(new THREE.PlaneGeometry(5, 5), standard('#2b5f8a', { roughness: 0.4 }), a).position.set(7, 9, 10.05);
  mesh(new THREE.PlaneGeometry(3.4, 3.4), standard('#14202e'), a).position.set(7, 9, 10.1);
  for (const lx of [4.5, 8.5]) {
    const rail = mesh(new THREE.BoxGeometry(0.6, 22, 0.6), beam, a);
    rail.position.set(lx, 11, 12.6);
    rail.rotation.x = -0.18;
  }
  for (let ry = 2; ry < 21; ry += 3.4) {
    const rung = mesh(new THREE.BoxGeometry(4.4, 0.5, 0.5), beam, a);
    rung.position.set(6.5, ry, 12.6 - (ry - 11) * 0.18);
  }
  const chilli = standard('#d8342c', { roughness: 0.5 });
  for (let i = 0; i < 7; i++) {
    const p = mesh(new THREE.ConeGeometry(0.7, 2.4, 6), chilli, a);
    p.position.set(-1.6 + (i % 2) * 0.8, 11 - i * 1.4, 10.8);
    p.rotation.z = Math.PI + (i % 2 ? 0.3 : -0.3);
  }
  const pot = new THREE.LatheGeometry([[0, 0], [2.4, 0.2], [3.4, 2.4], [2.8, 4.6], [1.6, 5.4], [1.9, 6]].map(([u, v]) => new THREE.Vector2(u, v)), 16);
  mesh(pot, standard('#b8603a', { roughness: 0.7 }), a).position.set(-14, 0, 13);
}

/** A bleached cow skull by the gorge. */
function addSkull({ still, land }: SiteContext): void {
  const s = new THREE.Group();
  const x = -176;
  const z = 28;
  s.position.set(x, land.heightAt(x, z) + 1.2, z);
  s.rotation.set(-0.15, 0.35, 0);
  s.scale.setScalar(1.6);
  still.add(s);
  const bone = standard('#efe6d2', { roughness: 0.7 });
  mesh(new THREE.SphereGeometry(2.4, 14, 10), bone, s).scale.set(1, 0.8, 1.05);
  const snout = mesh(new THREE.CylinderGeometry(1.1, 1.8, 4.2, 10), bone, s);
  snout.rotation.x = Math.PI / 2;
  snout.position.set(0, -0.6, 2.6);
  const hole = standard('#2a1c14', { roughness: 1 });
  for (const sx of [-1, 1]) {
    mesh(new THREE.SphereGeometry(0.7, 8, 6), hole, s).position.set(sx * 1.1, 0.4, 2);
    mesh(taperTube([V3(sx * 2, 0.8, 0), V3(sx * 4.4, 1.6, 0.2), V3(sx * 5.6, 3.6, 0.6), V3(sx * 5.4, 5.4, 1.2)], 0.7, 0.18, 12, 6), standard('#d8c8a4', { roughness: 0.6 }), s);
  }
}

/** A pillar of balanced stones behind the play line. */
function addStack({ still, land, biome }: SiteContext, x: number, z: number, seed: number): void {
  const mat = vertexColored({ roughness: 0.9 });
  let y = land.heightAt(x, z) - 2;
  const sizes = [15, 12, 9.5, 11.5];
  sizes.forEach((s, i) => {
    const rock = mesh(rockGeo(seed * 7 + i, { flat: i === sizes.length - 1 ? 0.45 : 0.62, moss: 0, base: biome.rocks.base, light: biome.rocks.light }), mat, still);
    rock.scale.set(s, s * 0.9, s);
    rock.position.set(x + (i % 2 ? 1.5 : -1), y + s * 0.3, z);
    rock.rotation.y = seed + i;
    y += s * 0.82;
  });
}

function tumbleweedGeo(seed: number): THREE.BufferGeometry {
  const r = random(seed);
  const tan = C('#b48c56');
  const dark = C('#7a5a32');
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 16; i++) {
    const axis = V3(r() - 0.5, r() - 0.5, r() - 0.5).normalize();
    const start = V3(r() - 0.5, r() - 0.5, r() - 0.5).normalize();
    const radius = 4.4 + r() * 1.2;
    const points = [0, 1, 2, 3, 4].map(k => start.clone().applyAxisAngle(axis, k * 0.6).multiplyScalar(radius));
    const shade = r() * 0.6;
    parts.push(bare(paint(taperTube(points, 0.34, 0.2, 10, 4), (_p, _n, c) => void c.copy(tan).lerp(dark, shade))));
  }
  return mergeGeometries(parts)!;
}

/** Tumbleweeds rolling across the arena with the wind: the canyon's second wind cue. */
function addTumbleweeds({ group, land, layout }: SiteContext): (dt: number, wind: number, time: number) => void {
  const mat = vertexColored({ roughness: 0.9 });
  const weeds = [[-300, 26, 1], [40, -20, 2], [250, 20, 3]].map(([x, z, seed]) => {
    const m = mesh(tumbleweedGeo(seed!), mat, group, true, false);
    m.scale.setScalar(1.5);
    m.position.set(x!, 0, z!);
    return m;
  });
  const span = MAP.maxX - MAP.minX + 60;
  return (dt, wind, time) => {
    weeds.forEach((m, i) => {
      const speed = wind * 58;
      m.position.x += speed * dt;
      if (m.position.x > MAP.maxX + 30) m.position.x -= span;
      if (m.position.x < MAP.minX - 30) m.position.x += span;
      const ground = Math.max(land.heightAt(m.position.x, m.position.z), layout.water);
      m.position.y = ground + 7.6 + Math.abs(Math.sin(time * 4 + i * 2)) * 4 * Math.min(1, Math.abs(wind));
      m.rotation.z -= (speed * dt) / 7.6;
    });
  };
}

/** Vultures circling high over the mesa. */
function addVultures({ group }: SiteContext): (time: number) => void {
  const mat = new THREE.MeshBasicMaterial({ color: '#3b2a22', side: THREE.DoubleSide });
  const birds = [0, 1, 2].map(() => {
    const b = mesh(birdGeo(), mat, group, false, false);
    b.scale.setScalar(3.4);
    return b;
  });
  return time => {
    birds.forEach((b, i) => {
      const a = time * 0.22 + (i * Math.PI * 2) / 3;
      b.position.set(120 + Math.cos(a) * (70 + i * 12), 250 + Math.sin(a * 2) * 8, -240 + Math.sin(a) * 60);
      b.scale.y = 3.4 * (1 + 0.18 * Math.sin(time * 3 + i));
    });
  };
}
