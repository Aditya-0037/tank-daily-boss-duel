import type { LayoutId } from '../engine/map.ts';

type Stops = [number, string][];

/** Each map's palette and wording; plain data, so the HUD can read it without loading the 3D code. */
export interface Biome {
  id: LayoutId;
  /** Top skin: four ground tones, slope dirt, tower rock, what covers tower rock, the swamp bank and crater scorch. */
  ground: { tones: [string, string, string, string]; dirt: string; rock: string; cover: string; bank: string; scorch: string };
  /** The cut front face: soil bands from the surface down, deep rock, the wet base and the stone of hard rock columns. */
  face: {
    humus: string; top: string; topLight: string; clay: string; sand: string; rock: string; rockDark: string; wet: string;
    stone: [string, string, string];
    /** Hard rock columns are built of stone blocks, like the meadow's tower. */
    masonry: boolean;
    /** Horizontal rock layers instead of soil that follows the surface. */
    layers?: string[];
    roots: boolean;
  };
  lip: [dark: string, light: string];
  icicles: boolean;
  swamp: { stops: Stops; glow: string };
  water: { front: Stops; top: string; glow: string; opacity: number; roughness: number };
  under: { rock: [string, string, string]; soil: string; cover: string; roots: string; vines: string | null; fall: [string, string] };
  cliff: string;
  rocks: { base: string; light: string; cover: string };
  plants: 'leafy' | 'cactus' | 'snowy';
  bush: [string, string];
  blades: { root: string; tip: string; tints: string[]; density: number };
  island: { rock: [string, string]; cap: [top: string, side: string] };
  /** Wind-blown bits: leaves, sand grains or snowflakes. */
  drift: string[];
  snow: boolean;
  /** Minimap colours. */
  map: [water: string, land: string, ridge: string];
  /** What the banner says when a tank goes under, and when it drops through the deck. */
  sunk: string;
  fell: string;
  /** How the deck gives under a tank: dip at the tank, how far along it spreads, and a floating slab's idle bob. */
  deck: { give: number; spread: number; bob: number };
  /** What a driving tank's tracks kick up. */
  dust: string;
}

const MEADOW: Biome = {
  id: 'meadow',
  ground: { tones: ['#6fbf4f', '#57a743', '#8fcf5e', '#b2d66a'], dirt: '#8a5f40', rock: '#8f879c', cover: '#86ad62', bank: '#4a4a2c', scorch: '#5b3a26' },
  face: {
    humus: '#4e3122', top: '#8c5b3b', topLight: '#a06a45', clay: '#b97641', sand: '#d29b5e', rock: '#6e5c5e', rockDark: '#5a4a50', wet: '#334530',
    stone: ['#8f879c', '#7b7389', '#a39bb0'], masonry: true, roots: true,
  },
  lip: ['#3a7f33', '#7fcf5a'],
  icicles: false,
  swamp: { stops: [[0, '#7fcf8c'], [0.06, '#3f8f5d'], [0.4, '#245e44'], [1, '#0f3426']], glow: '#0a3a22' },
  water: { front: [[0, '#a6f5dc'], [0.08, '#5fd2b0'], [0.5, '#2fa486'], [1, '#14604c']], top: '#5ccfae', glow: '#0b5a44', opacity: 0.88, roughness: 0.08 },
  under: { rock: ['#8d7a86', '#6f5f6c', '#a48e8a'], soil: '#6b4a35', cover: '#6f9a4a', roots: '#6b4a35', vines: '#4f8a3a', fall: ['rgba(160,245,200,1)', 'rgba(210,255,232,.6)'] },
  cliff: '#a4785a',
  rocks: { base: '#8b8297', light: '#b3abbd', cover: '#7ea85a' },
  plants: 'leafy',
  bush: ['#3f8a3a', '#8fd062'],
  blades: { root: '#2c6526', tip: '#b5e37e', tints: ['#ffffff', '#d8f0c0', '#c8e6a8', '#f4ffd8'], density: 1 },
  island: { rock: ['#7d6c80', '#9a879a'], cap: ['#79c257', '#7a5a40'] },
  drift: ['#7cc35a', '#f0b53a', '#5aa83f'],
  snow: false,
  map: ['#3fbf9a', '#4f9a3c', '#9fe07a'],
  sunk: 'SWALLOWED BY THE SWAMP!',
  fell: 'OFF THE BRIDGE!',
  deck: { give: 2.6, spread: 16, bob: 0 },
  dust: '#a07c52',
};

const CANYON: Biome = {
  id: 'canyon',
  ground: { tones: ['#e6b878', '#d9a466', '#efc68a', '#f5d7a1'], dirt: '#b5643a', rock: '#c47a45', cover: '#e3ac6c', bank: '#8a6a3a', scorch: '#5b3a26' },
  face: {
    humus: '#b3602f', top: '#c8743e', topLight: '#d98a4e', clay: '#e3a062', sand: '#f0c27f', rock: '#a64e2a', rockDark: '#8a3f22', wet: '#6b4a2a',
    stone: ['#d08c55', '#b8703f', '#e3a86e'], masonry: false, roots: false,
    layers: ['#c8693a', '#e09a5c', '#f2c48a', '#d57d45', '#b45a30', '#eab070', '#c97342', '#f5d29c', '#a9502c'],
  },
  lip: ['#c98f52', '#f2d29c'],
  icicles: false,
  swamp: { stops: [[0, '#e3b673'], [0.08, '#b07f45'], [0.45, '#77502c'], [1, '#3e2a18']], glow: '#2a1a0a' },
  water: { front: [[0, '#c9965a'], [0.08, '#a8743f'], [0.5, '#7d5530'], [1, '#4a301a']], top: '#9a6a3c', glow: '#2a1608', opacity: 0.97, roughness: 0.85 },
  under: { rock: ['#b4613a', '#8e4a2c', '#d48a5a'], soil: '#9a5a34', cover: '#e0aa6a', roots: '#7a4a2a', vines: null, fall: ['rgba(242,206,150,1)', 'rgba(240,214,170,.5)'] },
  cliff: '#c98652',
  rocks: { base: '#b86a40', light: '#dd9e6a', cover: '#e8b97a' },
  plants: 'cactus',
  bush: ['#7a7a3a', '#c2bc72'],
  blades: { root: '#8a6a2a', tip: '#f2d88c', tints: ['#ffffff', '#f2e2b8', '#e8d49e', '#fff1cc'], density: 0.35 },
  island: { rock: ['#a8603a', '#c9844f'], cap: ['#e6b878', '#b5643a'] },
  drift: ['#e8c48a', '#c9935a', '#f2dcae'],
  snow: false,
  map: ['#9a6a3c', '#d08a4e', '#f5d29c'],
  sunk: 'SWALLOWED BY THE QUICKSAND!',
  fell: 'OFF THE TRESTLE!',
  deck: { give: 0.5, spread: 26, bob: 0 },
  dust: '#ecc890',
};

const PEAKS: Biome = {
  id: 'peaks',
  ground: { tones: ['#f3f7ff', '#e2eaf7', '#ffffff', '#d9e4f4'], dirt: '#9aa7bd', rock: '#a9b6cb', cover: '#ffffff', bank: '#9fb3c8', scorch: '#4a4038' },
  face: {
    humus: '#5a6478', top: '#76839a', topLight: '#8e9bb2', clay: '#a7b4c9', sand: '#c4d2e6', rock: '#4e5a70', rockDark: '#3e4860', wet: '#2f3f55',
    stone: ['#b9c6da', '#9eabc2', '#d4def0'], masonry: false, roots: false,
  },
  lip: ['#b9c9e2', '#ffffff'],
  icicles: true,
  swamp: { stops: [[0, '#e8f8ff'], [0.06, '#9fd0ee'], [0.4, '#4f86b4'], [1, '#183a62']], glow: '#0a2a4a' },
  water: { front: [[0, '#eefaff'], [0.08, '#b4e2f6'], [0.5, '#6aaed6'], [1, '#24527e']], top: '#86c8ea', glow: '#1a4a6a', opacity: 0.93, roughness: 0.04 },
  under: { rock: ['#7f8ea6', '#65728a', '#9fb0c8'], soil: '#5a6478', cover: '#ffffff', roots: '#7a6a5e', vines: null, fall: ['rgba(225,246,255,1)', 'rgba(205,236,255,.7)'] },
  cliff: '#b9c6da',
  rocks: { base: '#8a97ad', light: '#b9c6da', cover: '#ffffff' },
  plants: 'snowy',
  bush: ['#5f7f6a', '#ffffff'],
  blades: { root: '#6a7a5a', tip: '#eef4ff', tints: ['#ffffff', '#e8eef8', '#dfe8f4', '#f6f9ff'], density: 0.25 },
  island: { rock: ['#7f8ea6', '#9fb0c8'], cap: ['#f3f7ff', '#8a97ad'] },
  drift: ['#ffffff', '#eef6ff', '#dfeeff'],
  snow: true,
  map: ['#7fc4e6', '#8a97ad', '#ffffff'],
  sunk: 'INTO THE ICY LAKE!',
  fell: 'THROUGH THE ICE!',
  deck: { give: 1.6, spread: 6.5, bob: 0.22 },
  dust: '#ffffff',
};

const BIOMES: Record<LayoutId, Biome> = { meadow: MEADOW, canyon: CANYON, peaks: PEAKS };

export const biomeFor = (map: LayoutId): Biome => BIOMES[map];
