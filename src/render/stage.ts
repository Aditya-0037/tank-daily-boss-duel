import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Quality } from './decor.ts';

export interface Stage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  sun: THREE.DirectionalLight;
  quality: Quality;
}

/** Picks a starting quality from the device; the view lowers it if frames run slow. */
export function detectQuality(): Quality {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const cores = nav.hardwareConcurrency ?? 4;
  const memory = nav.deviceMemory ?? 4;
  if (cores <= 2 || memory <= 2) return 'low';
  if (cores <= 4 || memory <= 4 || Math.min(screen.width, screen.height) < 500) return 'medium';
  return 'high';
}

export const PIXEL_RATIO: Record<Quality, number> = { high: 2, medium: 1.5, low: 1 };

/** The day's light: sky gradient from top to horizon, fog, hemisphere sky/ground and sun. */
interface Mood { sky: [number, string][]; fog: [string, number, number]; hemi: [string, string, number]; sun: [string, number] }

const CLEAR: Mood = {
  sky: [[0, '#2753c2'], [0.3, '#5f93ec'], [0.52, '#a9c9f5'], [0.66, '#ffe0bf'], [0.8, '#ffcdb0'], [1, '#f4b9b4']],
  fog: ['#f2d8c8', 1800, 6200], hemi: ['#cfe3ff', '#7a5644', 0.75], sun: ['#ffe2bb', 2.7],
};

/** Hot, hazy light over the canyon. */
const DESERT: Mood = {
  sky: [[0, '#2f63b8'], [0.32, '#6f9fe0'], [0.55, '#b7d0ec'], [0.7, '#ffe0ad'], [0.86, '#ffcf96'], [1, '#f5b98a']],
  fog: ['#f4d6b4', 1700, 6000], hemi: ['#e6efff', '#9c6a44', 0.8], sun: ['#fff0d0', 2.9],
};

/** Clear skies most days; the swamp, the canyon, the gale and Sunday's showdown each bring their own weather. */
const MOODS: Record<string, Mood> = {
  swamp: {
    sky: [[0, '#3e7590'], [0.32, '#7eaab3'], [0.55, '#bcd5cc'], [0.72, '#e2e7d2'], [1, '#e8dcc4']],
    fog: ['#d9e1d0', 1100, 4600], hemi: ['#dcebe2', '#5e6a48', 0.85], sun: ['#fff0d2', 2.3],
  },
  gale: {
    sky: [[0, '#2b3b63'], [0.32, '#566b96'], [0.56, '#97a7c2'], [0.75, '#c2c6d2'], [1, '#d3c9c8']],
    fog: ['#c1c6d2', 1500, 5600], hemi: ['#c9d3e6', '#4f4b4b', 0.8], sun: ['#eef2ff', 2.2],
  },
  mortar: DESERT,
  crate: DESERT,
  anvil: {
    sky: [[0, '#33408f'], [0.3, '#8a6bb6'], [0.52, '#f09a8c'], [0.68, '#ffbe7c'], [0.84, '#ffd59c'], [1, '#ffb48c']],
    fog: ['#f7c7a0', 1700, 6000], hemi: ['#ffdcc6', '#6b4a58', 0.7], sun: ['#ffbd7d', 2.9],
  },
};

export function createStage(canvas: HTMLCanvasElement, quality: Quality, scenario: string): Stage {
  const mood = MOODS[scenario] ?? CLEAR;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, PIXEL_RATIO[quality]));
  renderer.shadowMap.enabled = quality !== 'low';
  renderer.shadowMap.type = THREE.VSMShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.42;
  pmrem.dispose();
  scene.background = skyTexture(mood.sky);
  scene.fog = new THREE.Fog(...mood.fog);

  scene.add(new THREE.HemisphereLight(...mood.hemi));
  const sun = new THREE.DirectionalLight(...mood.sun);
  sun.position.set(-380, 560, 520);
  sun.castShadow = quality !== 'low';
  const size = quality === 'high' ? 2048 : 1024;
  sun.shadow.mapSize.set(size, size);
  Object.assign(sun.shadow.camera, { left: -470, right: 470, top: 330, bottom: -300, near: 80, far: 1900 });
  sun.shadow.radius = 5;
  sun.shadow.blurSamples = 12;
  sun.shadow.bias = -0.0006;
  scene.add(sun, sun.target);
  const rim = new THREE.DirectionalLight('#a6ccff', 1.0);
  rim.position.set(300, 220, -520);
  const fill = new THREE.DirectionalLight('#ffd2b0', 0.35);
  fill.position.set(520, 80, 700);
  scene.add(rim, fill);

  const camera = new THREE.PerspectiveCamera(30, 1, 5, 9000);
  return { renderer, scene, camera, sun, quality };
}

function skyTexture(stops: [number, string][]): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 512;
  const x = canvas.getContext('2d')!;
  const g = x.createLinearGradient(0, 0, 0, 512);
  for (const [o, c] of stops) g.addColorStop(o, c);
  x.fillStyle = g;
  x.fillRect(0, 0, 4, 512);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
