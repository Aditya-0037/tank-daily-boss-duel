import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { BACK, FRONT } from '../land.ts';
import { pineGeo, rockGeo } from '../models.ts';
import { iron, lantern, windsock, woodMaterial } from '../props.ts';
import { canvasTexture, mesh, paint, radialTexture, random, standard, V3, vertexColored } from '../util.ts';
import type { Site, SiteContext } from './index.ts';

const C = (h: string) => new THREE.Color(h);

/** Saturday and Sunday: a snowfield, a frozen lake, a mountain in the middle and the boss's valley behind it. */
export const PEAKS: Site = {
  trees: [
    [-404, -64, 0, 1.1], [-388, -128, 1, 1.25], [-352, -104, 2, 1], [-302, -134, 3, 1.2], [-292, -84, 4, 0.9], [-410, 4, 3, 0.8],
    [-132, -112, 1, 0.9], [-108, -138, 2, 1], [-92, -86, 0, 0.85], [-62, -132, 4, 0.9],
    [22, -118, 3, 0.95], [52, -78, 1, 1], [72, -134, 4, 1.1], [124, -52, 2, 0.9], [150, -126, 0, 1.1],
    [226, -96, 0, 1.15], [258, -54, 1, 1], [330, -140, 2, 1.2], [392, -128, 3, 1.1], [410, -60, 4, 1.2],
  ],
  rocks: [[-410, 14, 8], [-352, -24, 10], [-272, 16, 7], [-266, -34, 11], [-146, 12, 8], [84, 14, 9], [110, -26, 12],
    [232, 14, 8], [214, -40, 10], [414, 12, 8]],
  sign: { text: 'THIN ICE!', x: -142, z: 26 },

  build(ctx) {
    const planks = addIce(ctx);
    addCairn(ctx);
    const sock = addWindPole(ctx);
    const smoke = addCabin(ctx);
    const lift = addLift(ctx);
    addSnowman(ctx);
    addIgloo(ctx);
    return {
      planks,
      sock,
      animate: (dt, wind) => {
        smoke(dt, wind);
        lift(dt);
      },
    };
  },

  island(g, seed) {
    const r = random(seed);
    const peak = new THREE.CylinderGeometry(0.6, 13, 24, 7, 5);
    mesh(paint(peak, (p, n, c) => void c.set(p.y > 1 - r() * 4 || n.y > 0.75 ? '#f6f9ff' : '#8a97ad')), vertexColored({ flatShading: true }), g, false, false)
      .position.set(-6, 15, -2);
    const mat = vertexColored({ roughness: 0.85 });
    for (const [x, z, s] of [[13, 4, 0.55], [18, -5, 0.45]] as const) {
      const pine = mesh(pineGeo(9, 1, true), mat, g, false, false);
      pine.scale.setScalar(s);
      pine.position.set(x, 4, z);
    }
  },

  paintFront(c, toPx, inside) {
    // An ice cave in the heart of the mountain.
    if (inside(-70, 104, 8) && inside(-12, 104, 8)) {
      const [x0, top] = toPx(-72, 104);
      const [x1, floor] = toPx(-12, 62);
      const g = c.createLinearGradient(0, top, 0, floor);
      g.addColorStop(0, '#0f2440');
      g.addColorStop(1, '#2a5a8a');
      c.fillStyle = g;
      c.beginPath();
      c.ellipse((x0 + x1) / 2, (top + floor) / 2, (x1 - x0) / 2, (floor - top) / 2, 0, 0, 7);
      c.fill();
      const glow = c.createRadialGradient((x0 + x1) / 2, floor - 30, 4, (x0 + x1) / 2, floor - 30, 110);
      glow.addColorStop(0, 'rgba(140,230,255,.5)');
      glow.addColorStop(1, 'rgba(140,230,255,0)');
      c.fillStyle = glow;
      c.fill();
      c.fillStyle = 'rgba(235,250,255,.95)';
      for (let k = 0; k < 9; k++) {
        const a = x0 + 30 + k * ((x1 - x0 - 60) / 8);
        const len = 18 + ((k * 37) % 26);
        const b = top + 14 + Math.abs(k - 4) * 5;
        c.beginPath();
        c.moveTo(a - 6, b);
        c.lineTo(a + 6, b);
        c.lineTo(a, b + len);
        c.fill();
      }
      for (const [dx, h, color] of [[60, 34, '#7fe3ff'], [80, 48, '#b9a3ff'], [96, 30, '#7fe3ff'], [150, 40, '#b9a3ff'], [168, 26, '#d6f6ff']] as const) {
        const a = x0 + dx;
        c.fillStyle = color;
        c.beginPath();
        c.moveTo(a - 8, floor - 10);
        c.lineTo(a, floor - 10 - h);
        c.lineTo(a + 8, floor - 10);
        c.fill();
        c.fillStyle = 'rgba(255,255,255,.55)';
        c.beginPath();
        c.moveTo(a - 2, floor - 12);
        c.lineTo(a, floor - 8 - h);
        c.lineTo(a + 3, floor - 12);
        c.fill();
      }
    }
    // Fish frozen in the ground under the lake.
    for (const [X, Y, s] of [[-206, -14, 1], [-176, -22, 0.8]] as const) {
      if (!inside(X, Y, 6)) continue;
      const [a, b] = toPx(X, Y);
      c.save();
      c.translate(a, b);
      c.scale(s, s);
      c.strokeStyle = 'rgba(236,246,255,.9)';
      c.fillStyle = 'rgba(236,246,255,.9)';
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(-34, 0);
      c.lineTo(26, 0);
      c.stroke();
      for (let i = 0; i < 7; i++) {
        c.beginPath();
        c.moveTo(-24 + i * 7, -10 + Math.abs(i - 3));
        c.lineTo(-24 + i * 7, 10 - Math.abs(i - 3));
        c.stroke();
      }
      c.beginPath();
      c.moveTo(26, 0);
      c.lineTo(42, -12);
      c.lineTo(38, 0);
      c.lineTo(42, 12);
      c.fill();
      c.beginPath();
      c.ellipse(-40, 0, 9, 8, 0, 0, 7);
      c.fill();
      c.fillStyle = 'rgba(30,50,80,.9)';
      c.beginPath();
      c.arc(-42, -2, 2.4, 0, 7);
      c.fill();
      c.restore();
    }
    // Crystal clusters in the rock.
    for (const [X, Y] of [[-384, 14], [300, 22], [150, 34]] as const) {
      if (!inside(X, Y, 10)) continue;
      const [a, b] = toPx(X, Y);
      for (const [dx, h, w, color] of [[-12, 30, 8, '#b9a3ff'], [0, 44, 10, '#8f7ae8'], [12, 26, 7, '#d4c8ff']] as const) {
        c.fillStyle = color;
        c.beginPath();
        c.moveTo(a + dx - w, b);
        c.lineTo(a + dx - w * 0.7, b - h * 0.75);
        c.lineTo(a + dx, b - h);
        c.lineTo(a + dx + w * 0.7, b - h * 0.75);
        c.lineTo(a + dx + w, b);
        c.fill();
        c.fillStyle = 'rgba(255,255,255,.45)';
        c.fillRect(a + dx - 1.5, b - h * 0.9, 3, h * 0.8);
      }
    }
  },
};

/** The deck here is the lake's ice: slabs that hold a tank until a blast cracks them. */
function addIce({ group, layout }: SiteContext): THREE.InstancedMesh {
  const { deck } = layout;
  const map = canvasTexture(128, 256, (c, w, h) => {
    const r = random(41);
    const g = c.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#dff4ff');
    g.addColorStop(1, '#a9dcf5');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(255,255,255,.9)';
    c.lineWidth = 1.6;
    for (let i = 0; i < 7; i++) {
      let x = r() * w;
      let y = r() * h;
      c.beginPath();
      c.moveTo(x, y);
      for (let k = 0; k < 5; k++) {
        x += (r() - 0.5) * 50;
        y += (r() - 0.5) * 60;
        c.lineTo(x, y);
      }
      c.stroke();
    }
    c.fillStyle = 'rgba(255,255,255,.5)';
    for (let i = 0; i < 60; i++) c.fillRect(r() * w, r() * h, 2, 2);
  });
  // Each slab runs the lake's whole depth, so a broken one opens a lane of dark water.
  const slab = new RoundedBoxGeometry(deck.step - 0.2, 2.2, FRONT - BACK - 2, 1, 0.35).translate(0, 0, (FRONT + BACK) / 2);
  const ice = new THREE.MeshPhysicalMaterial({ map, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.08, transparent: true, opacity: 0.9 });
  const planks = new THREE.InstancedMesh(slab, ice, deck.count);
  planks.receiveShadow = true;
  group.add(planks);
  return planks;
}

/** A cairn and a flag pole on the summit. */
function addCairn({ still, land, biome }: SiteContext): void {
  const x = -34;
  const z = -10;
  const y = land.heightAt(x, z);
  const mat = vertexColored({ roughness: 0.9 });
  [[0, 7.5], [5.4, 5.6], [9.6, 4.2]].forEach(([dy, s], i) => {
    const stone = mesh(rockGeo(60 + i, { flat: 0.6, moss: 0.9, base: biome.rocks.base, light: biome.rocks.light, mossC: '#ffffff' }), mat, still);
    stone.scale.setScalar(s!);
    stone.position.set(x, y + dy! + 1, z);
  });
  mesh(new THREE.CylinderGeometry(0.5, 0.7, 22, 6), iron(), still).position.set(x, y + 20, z);
  const flag = new THREE.PlaneGeometry(9, 5.4).translate(4.5, 0, 0);
  mesh(flag, new THREE.MeshStandardMaterial({ color: '#e8402e', roughness: 0.6, side: THREE.DoubleSide }), still, true, false).position.set(x, y + 28, z);
}

/** The windsock on a marker pole up the mountain's west face, where the HUD never covers it. */
function addWindPole({ still, group, land }: SiteContext): THREE.Group {
  const x = -116;
  const z = -6;
  const y = land.heightAt(x, z);
  mesh(new THREE.CylinderGeometry(1, 1.4, 40, 8), standard('#e8402e', { roughness: 0.6 }), still).position.set(x, y + 18, z);
  for (const k of [8, 20, 32]) mesh(new THREE.CylinderGeometry(1.12, 1.12, 3, 8), standard('#ffffff', { roughness: 0.6 }), still).position.set(x, y + k, z);
  return windsock(still, group, x + 1.4, y + 37, z);
}

/** A log cabin with a snowy roof; its chimney smoke drifts with the wind. */
function addCabin({ still, group, land }: SiteContext): (dt: number, wind: number) => void {
  const x = 300;
  const z = -114;
  const y = land.heightAt(x, z) - 0.5;
  const S = 1.7;
  const cab = new THREE.Group();
  cab.position.set(x, y, z);
  cab.rotation.y = -0.3;
  cab.scale.setScalar(S);
  still.add(cab);
  const log = woodMaterial('#8a5a34');
  for (let i = 0; i < 6; i++) {
    const ly = 1.6 + i * 3;
    for (const s of [-1, 1]) {
      const front = mesh(new THREE.CylinderGeometry(1.6, 1.6, 31, 10), log, cab);
      front.rotation.z = Math.PI / 2;
      front.position.set(0, ly + (s > 0 ? 0 : 1.5), s * 10);
      const side = mesh(new THREE.CylinderGeometry(1.6, 1.6, 23, 10), log, cab);
      side.rotation.x = Math.PI / 2;
      side.position.set(s * 14, ly + (s > 0 ? 1.5 : 0), 0);
    }
  }
  mesh(new THREE.PlaneGeometry(5.5, 10), standard('#4a2e1c'), cab).position.set(-5, 5.2, 11.7);
  mesh(new THREE.PlaneGeometry(6, 5), new THREE.MeshBasicMaterial({ color: '#ffd27a' }), cab).position.set(6, 9, 11.7);
  for (const [w, h, px, py] of [[6.6, 0.7, 6, 9], [0.7, 5.6, 6, 9]] as const) mesh(new THREE.BoxGeometry(w, h, 0.5), standard('#4a2e1c'), cab).position.set(px, py, 11.9);
  const roof = new THREE.Shape();
  roof.moveTo(-18.5, 0);
  roof.lineTo(0, 11);
  roof.lineTo(18.5, 0);
  roof.lineTo(-18.5, 0);
  const rg = new THREE.ExtrudeGeometry(roof, { depth: 27, bevelEnabled: false }).translate(0, 0, -13.5);
  mesh(rg, standard('#5a3a24', { roughness: 0.8 }), cab).position.y = 18.5;
  const snow = new THREE.ExtrudeGeometry(roof, { depth: 28, bevelEnabled: true, bevelSize: 0.9, bevelThickness: 0.9, bevelSegments: 2 }).translate(0, 0, -14);
  const cap = mesh(snow, standard('#f6f9ff', { roughness: 0.95 }), cab);
  cap.position.y = 19.6;
  cap.scale.set(1.02, 0.92, 1);
  mesh(new RoundedBoxGeometry(4.4, 14, 4.4, 1, 0.6), standard('#8a8f9a', { roughness: 0.9 }), cab).position.set(9, 27, -4);
  for (let i = 0; i < 5; i++) {
    const w = mesh(new THREE.CylinderGeometry(1.2, 1.2, 9, 8), log, cab);
    w.rotation.x = Math.PI / 2;
    w.position.set(-18.5 - (i % 3) * 2.5, 1.2 + Math.floor(i / 3) * 2.2, 2);
  }
  lantern(cab, -9.5, 10, 12.5);

  const puff = radialTexture([[0, 'rgba(236,238,244,.85)'], [0.6, 'rgba(220,224,232,.45)'], [1, 'rgba(220,224,232,0)']], 64);
  const top = new THREE.Vector3(9, 34, -4).applyEuler(cab.rotation).multiplyScalar(S).add(cab.position);
  const puffs = Array.from({ length: 8 }, (_, i) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, transparent: true, depthWrite: false }));
    group.add(sp);
    return { sp, age: i / 8 };
  });
  return (dt, wind) => {
    for (const p of puffs) {
      p.age = (p.age + dt * 0.28) % 1;
      const a = p.age;
      p.sp.position.set(top.x + wind * 46 * a + Math.sin(a * 9) * 2, top.y + a * 44, top.z);
      p.sp.scale.setScalar(6 + a * 20);
      p.sp.material.opacity = 0.9 * (1 - a);
    }
  };
}

/** A chairlift from the valley up to the summit, chairs moving on the cable. */
function addLift({ still, group, land }: SiteContext): (dt: number) => void {
  const z = -128;
  const steel = standard('#5a6272', { metalness: 0.5, roughness: 0.45 });
  const tops: THREE.Vector3[] = [];
  const pylon = (x: number, h: number) => {
    const y = land.heightAt(x, z);
    mesh(new THREE.BoxGeometry(2.4, h, 2.4), steel, still).position.set(x, y + h / 2, z);
    mesh(new THREE.BoxGeometry(2, 2, 16), steel, still).position.set(x, y + h, z);
    for (const s of [-1, 1]) mesh(new THREE.CylinderGeometry(1.2, 1.2, 1.4, 10), iron(), still).position.set(x, y + h - 1.4, z + s * 7);
    tops.push(V3(x, y + h - 1.4, z));
  };
  const station = (x: number, color: string) => {
    const y = land.heightAt(x, z);
    const hut = new THREE.Group();
    hut.position.set(x, y - 0.5, z);
    still.add(hut);
    mesh(new RoundedBoxGeometry(18, 12, 16, 1, 1), standard(color, { roughness: 0.7 }), hut).position.y = 6;
    mesh(new RoundedBoxGeometry(21, 2.6, 19, 1, 1), standard('#f6f9ff', { roughness: 0.95 }), hut).position.y = 13;
    const wheel = mesh(new THREE.TorusGeometry(7, 0.8, 6, 24), iron(), hut);
    wheel.rotation.x = Math.PI / 2;
    wheel.position.y = 18;
    tops.push(V3(x, y + 18, z));
  };
  station(240, '#c0392b');
  pylon(176, 32);
  pylon(104, 34);
  pylon(34, 30);
  station(-28, '#c0392b');
  // The cable dips between supports.
  const line: THREE.Vector3[] = [];
  for (let i = 0; i < tops.length - 1; i++) {
    const [a, b] = [tops[i]!, tops[i + 1]!];
    for (let k = 0; k < 10; k++) {
      const t = k / 10;
      line.push(a.clone().lerp(b, t).add(V3(0, -Math.sin(t * Math.PI) * 5, 0)));
    }
  }
  line.push(tops.at(-1)!.clone());
  const cable = standard('#2a2e37', { roughness: 0.5 });
  for (const s of [-1, 1]) {
    const path = new THREE.CatmullRomCurve3(line.map(p => p.clone().add(V3(0, 0, s * 7))));
    mesh(new THREE.TubeGeometry(path, 120, 0.35, 4), cable, still, false, false);
  }
  const curve = new THREE.CatmullRomCurve3(line);
  const chairs = Array.from({ length: 8 }, (_, i) => {
    const chair = new THREE.Group();
    group.add(chair);
    const paintC = standard(i % 2 ? '#ffc93c' : '#e8402e', { roughness: 0.5 });
    mesh(new THREE.BoxGeometry(0.5, 8, 0.5), cable, chair).position.y = -4;
    mesh(new RoundedBoxGeometry(7, 1.2, 4, 1, 0.4), paintC, chair).position.y = -8;
    mesh(new RoundedBoxGeometry(7, 4, 0.8, 1, 0.3), paintC, chair).position.set(0, -6, -2);
    return { chair, s: i / 8, side: i % 2 ? 1 : -1 };
  });
  return dt => {
    for (const c of chairs) {
      c.s = (c.s + dt * 0.018) % 1;
      const t = c.side > 0 ? c.s : 1 - c.s;
      const p = curve.getPointAt(t);
      c.chair.position.set(p.x, p.y, p.z + c.side * 7);
    }
  };
}

function addSnowman({ group, land, anchor }: SiteContext): void {
  const x = -378;
  const z = -46;
  const man = new THREE.Group();
  man.position.set(x, land.heightAt(x, z) - 1, z);
  man.rotation.y = 0.4;
  man.scale.setScalar(1.5);
  group.add(man);
  const snow = standard('#f6f9ff', { roughness: 0.95 });
  for (const [r, y] of [[6, 5.4], [4.6, 14], [3.4, 21]] as const) mesh(new THREE.SphereGeometry(r, 20, 14), snow, man).position.y = y;
  const coal = standard('#1d1d24', { roughness: 0.6 });
  for (const s of [-1, 1]) mesh(new THREE.SphereGeometry(0.5, 8, 6), coal, man).position.set(s * 1.2, 22, 3.1);
  for (const y of [10.8, 13.8, 16.8]) mesh(new THREE.SphereGeometry(0.55, 8, 6), coal, man).position.set(0, y, 4.5 - Math.abs(y - 14) * 0.25);
  const nose = mesh(new THREE.ConeGeometry(0.6, 4, 8), standard('#ff8a1f', { roughness: 0.5 }), man);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, 21, 5.2);
  const scarf = mesh(new THREE.TorusGeometry(3.3, 0.9, 8, 20), standard('#e8402e', { roughness: 0.7 }), man);
  scarf.rotation.x = Math.PI / 2;
  scarf.position.y = 18;
  mesh(new THREE.CylinderGeometry(2.8, 2.4, 3.6, 14), standard('#3a4a6a', { metalness: 0.4, roughness: 0.4 }), man).position.y = 25.6;
  const twig = standard('#5a3a24');
  for (const s of [-1, 1]) {
    const arm = mesh(new THREE.CylinderGeometry(0.3, 0.4, 9, 5), twig, man);
    arm.position.set(s * 7.4, 16, 0);
    arm.rotation.z = s * -1.05;
  }
  anchor(man);
}

function addIgloo({ still, land }: SiteContext): void {
  const x = 384;
  const z = -72;
  const g = new THREE.Group();
  g.position.set(x, land.heightAt(x, z) - 0.6, z);
  g.rotation.y = -0.2;
  g.scale.setScalar(1.5);
  still.add(g);
  const ice = C('#f2f8ff');
  const seam = C('#b9cfe6');
  const dome = paint(new THREE.SphereGeometry(12, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2), (p, _n, c) => {
    const row = (p.y / 2.6) % 1;
    const col = ((Math.atan2(p.z, p.x) / (Math.PI * 2)) * 18 + (Math.floor(p.y / 2.6) % 2) * 0.5) % 1;
    c.copy(row < 0.12 || Math.abs(col) < 0.06 ? seam : ice);
  });
  mesh(dome, vertexColored({ roughness: 0.6 }), g);
  const tunnel = new THREE.CylinderGeometry(4.6, 4.6, 8, 14, 1, true, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2);
  mesh(tunnel, standard('#f2f8ff', { roughness: 0.6, side: THREE.DoubleSide }), g).position.set(0, 0, 13);
  const door = mesh(new THREE.CircleGeometry(3.6, 16, 0, Math.PI), standard('#1c2c44'), g);
  door.position.set(0, 0, 17.05);
}
