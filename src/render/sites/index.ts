import type * as THREE from 'three';
import type { Layout, LayoutId } from '../../engine/map.ts';
import type { Biome } from '../biomes.ts';
import type { Land } from '../land.ts';
import type { Placement } from '../util.ts';
import { CANYON } from './canyon.ts';
import { MEADOW } from './meadow.ts';
import { PEAKS } from './peaks.ts';

export type Quality = 'high' | 'medium' | 'low';
export type Swayer = Placement & { lean: number };

/** What a map's builder gets to place its scenery with. */
export interface SiteContext {
  scene: THREE.Scene;
  /** Animated and anchored props; never merged. */
  group: THREE.Group;
  /** Fixed scenery, merged into a few draw calls once everything is built. */
  still: THREE.Group;
  land: Land;
  layout: Layout;
  biome: Biome;
  quality: Quality;
  r: () => number;
  /** Instances that sway with the wind and vanish when the ground under them is blown away. */
  track(mesh: THREE.InstancedMesh, items: Swayer[], o?: { sway?: boolean; sink?: boolean }): void;
  /** A prop in `group` that vanishes once the ground under its base is blown away. */
  anchor(prop: THREE.Object3D): void;
  /** True where nothing grows: flooded ground and hard rock. */
  bare(x: number): boolean;
}

/** The parts of a map the decor drives every frame. */
export interface Landmarks {
  /** One instance per deck plank; the decor places them. */
  planks: THREE.InstancedMesh;
  /** Its segments stretch and swing with the wind. */
  sock: THREE.Group;
  /** Wind cues beyond the sock: sails, smoke, flags. */
  wind?(wind: number): void;
  animate?(dt: number, wind: number): void;
}

/** One map's scenery: where its plants and rocks go, its landmarks, its sky and the art on its cut face. */
export interface Site {
  /** [x, z, kind, scale]: kinds 0–2 are the map's trees, 3–4 its smaller plants. */
  trees: readonly (readonly [number, number, number, number])[];
  /** [x, z, size] boulders sitting on the ground. */
  rocks: readonly (readonly [number, number, number])[];
  /** [x, y, z, size] boulders at a fixed height, like a tower top. */
  perched?: readonly (readonly [number, number, number, number])[];
  sign: { text: string; x: number; z: number };
  build(ctx: SiteContext): Landmarks;
  /** What stands on the far floating islands. */
  island(g: THREE.Group, seed: number): void;
  sky?(ctx: SiteContext): void;
  /** Extra art on the cut front face; `toPx` maps world to canvas pixels, `inside` tests for solid soil. */
  paintFront?(c: CanvasRenderingContext2D, toPx: (X: number, Y: number) => readonly [number, number], inside: (X: number, Y: number, margin: number) => boolean): void;
}

const SITES: Record<LayoutId, Site> = { meadow: MEADOW, canyon: CANYON, peaks: PEAKS };

export const siteFor = (map: LayoutId): Site => SITES[map];
