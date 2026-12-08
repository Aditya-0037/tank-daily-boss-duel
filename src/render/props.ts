import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { canvasTexture, mesh, radialTexture, standard } from './util.ts';

/** Small pieces of scenery shared by every map. */

export const iron = () => standard('#4a4f5c', { metalness: 0.7, roughness: 0.4 });

/** A flat V of a bird seen from afar. */
export function birdGeo(): THREE.BufferGeometry {
  const bird = new THREE.BufferGeometry();
  bird.setAttribute('position', new THREE.Float32BufferAttribute([-4, 1.2, 0, 0, 0, 0, 0, 0, 0, -0.6, -0.2, 0, 4, 1.2, 0, 0, 0, 0, 0, 0, 0, 0.6, -0.2, 0], 3));
  bird.setIndex([0, 1, 3, 2, 4, 5, 1, 2, 3, 2, 3, 5]);
  bird.computeVertexNormals();
  return bird;
}

export function woodMaterial(tone = '#c88e57'): THREE.MeshStandardMaterial {
  const map = canvasTexture(128, 48, x => {
    x.fillStyle = tone;
    x.fillRect(0, 0, 128, 48);
    for (let i = 0; i < 9; i++) {
      x.strokeStyle = i % 2 ? 'rgba(120,70,35,.45)' : 'rgba(240,190,130,.35)';
      x.lineWidth = 1 + (i % 3);
      x.beginPath();
      x.moveTo(0, 4 + i * 5);
      for (let k = 0; k <= 8; k++) x.lineTo(k * 16, 4 + i * 5 + Math.sin(k + i) * 1.6);
      x.stroke();
    }
    x.fillStyle = 'rgba(80,45,20,.6)';
    x.beginPath();
    x.ellipse(90, 22, 5, 3, 0, 0, 7);
    x.fill();
  });
  return new THREE.MeshStandardMaterial({ map, roughness: 0.7 });
}

export function lantern(parent: THREE.Object3D, x: number, y: number, z: number): void {
  const metal = iron();
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.scale.setScalar(1.45);
  parent.add(g);
  mesh(new THREE.ConeGeometry(2.6, 2.4, 4), metal, g, false).position.y = 4.6;
  for (const [dx, dz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]] as const) mesh(new THREE.BoxGeometry(0.4, 5, 0.4), metal, g, false).position.set(dx, 1.4, dz);
  mesh(new THREE.SphereGeometry(1.5, 12, 10), new THREE.MeshBasicMaterial({ color: '#ffd27a' }), g, false, false).position.y = 1.4;
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: radialTexture([[0, 'rgba(255,220,140,.9)'], [0.4, 'rgba(255,190,90,.35)'], [1, 'rgba(255,170,60,0)']]),
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  glow.position.y = 1.4;
  glow.scale.set(22, 22, 1);
  g.add(glow);
}

export function post(parent: THREE.Object3D, x: number, y: number, z: number, h: number, wood: THREE.Material, rope: THREE.Material): void {
  mesh(new THREE.CylinderGeometry(1.6, 2, h, 9), wood, parent).position.set(x, y + h / 2 - 4, z);
  for (const k of [0.45, 0.75]) {
    const ring = mesh(new THREE.TorusGeometry(2, 0.45, 6, 14), rope, parent);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(x, y - 4 + h * k, z);
  }
}

/** The red and white windsock on its ring. Decor stretches and swings the returned segments with the wind. */
export function windsock(still: THREE.Object3D, moving: THREE.Object3D, x: number, y: number, z: number): THREE.Group {
  mesh(new THREE.TorusGeometry(4.6, 0.5, 6, 16), iron(), still).position.set(x, y, z);
  const sock = new THREE.Group();
  sock.position.set(x, y, z);
  moving.add(sock);
  for (let i = 0; i < 6; i++) {
    mesh(new THREE.CylinderGeometry(4.6 - (i + 1) * 0.5, 4.6 - i * 0.5, 7.8, 16, 1, true),
      new THREE.MeshStandardMaterial({ color: i % 2 ? '#ffffff' : '#ff4d3d', roughness: 0.7, side: THREE.DoubleSide }), sock, true, false);
  }
  return sock;
}

/** A yellow warning board on a post. */
export function signpost(parent: THREE.Object3D, text: string, x: number, y: number, z: number): void {
  const face = canvasTexture(256, 128, c => {
    c.fillStyle = '#ffd23f';
    c.fillRect(0, 0, 256, 128);
    c.strokeStyle = '#1d1d28';
    c.lineWidth = 10;
    c.strokeRect(5, 5, 246, 118);
    c.fillStyle = '#1d1d28';
    c.font = `900 ${text.length > 8 ? 40 : 52}px "Lilita One", Impact, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, 128, 68);
  });
  const dark = standard('#6b4428', { roughness: 0.8 });
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.set(0, 0.25, -0.08);
  g.scale.setScalar(1.5);
  parent.add(g);
  mesh(new THREE.CylinderGeometry(1, 1.2, 18, 8), dark, g).position.y = 9;
  mesh(new RoundedBoxGeometry(18, 9, 1.4, 1, 0.5), [dark, dark, dark, dark, new THREE.MeshStandardMaterial({ map: face, roughness: 0.6 }), dark], g).position.y = 15;
}
