import type { LayoutId } from './map.ts';
import { hash } from './math.ts';
import type { KitItem, WeaponId } from './rules.ts';

export type CrateKind = 'repair' | 'shield' | 'fuel' | 'ammo';

export interface Personality {
  /** Weapon used each round, cycled. */
  weapons: WeaponId[];
  /** stand: where you are; lead: where you would retreat to; front: the ground just in front of you. */
  aim: 'stand' | 'lead' | 'front';
  /** Share of the wind the boss corrects for (0 = ignores it). */
  windSkill: number;
  /** Aim error per round in world units, cycled. */
  misses: number[];
  arc: 'low' | 'high';
  /** Drives to crates within reach. */
  crates: boolean;
}

export interface Scenario {
  id: string;
  boss: string;
  taunt: string;
  /** The arena this boss fights in. */
  map: LayoutId;
  hp: number;
  player: number;
  rival: number;
  personality: Personality;
  kit: Record<KitItem, number>;
  fuel: number;
  barrels: number[];
  crates: { round: number; x: number; kind: CrateKind }[];
  windScale: number;
  /** Share of the boss's no-wind path shown as its warning. */
  preview: number;
}

const kit = (shell: number, skipper: number, splitter: number, digger: number, shield: number) =>
  ({ shell, skipper, splitter, digger, mega: 0, shield });

/** One boss per UTC weekday: Monday easiest, Saturday hardest (tuned with noisy solver runs). */
export const SCENARIOS: Scenario[] = [
  {
    id: 'crumb', boss: 'Colonel Crumb', taunt: 'Stay still. I like easy targets.', map: 'meadow', hp: 105,
    player: -322, rival: 344,
    personality: { weapons: ['shell'], aim: 'stand', windSkill: 0, misses: [26, -18, 34, -8], arc: 'low', crates: false },
    kit: kit(3, 1, 0, 0, 0), fuel: 6, barrels: [318], crates: [{ round: 2, x: 40, kind: 'repair' }],
    windScale: 0.7, preview: 0.6,
  },
  {
    id: 'swamp', boss: 'Sergeant Swamp', taunt: 'The swamp is hungry today.', map: 'meadow', hp: 165,
    player: -322, rival: 50,
    personality: { weapons: ['digger', 'shell'], aim: 'front', windSkill: 0.5, misses: [10, -14, 6], arc: 'high', crates: false },
    kit: kit(3, 1, 0, 0, 0), fuel: 6, barrels: [-190], crates: [{ round: 3, x: -230, kind: 'fuel' }],
    windScale: 0.8, preview: 0.6,
  },
  {
    id: 'baron', boss: 'Bridge Baron', taunt: 'My bridge, my rules.', map: 'meadow', hp: 150,
    player: -322, rival: -98,
    personality: { weapons: ['splitter', 'shell'], aim: 'lead', windSkill: 0.5, misses: [12, -10, 16], arc: 'low', crates: false },
    kit: kit(0, 0, 0, 0, 1), fuel: 6, barrels: [], crates: [{ round: 2, x: -210, kind: 'shield' }],
    windScale: 0.8, preview: 0.55,
  },
  {
    id: 'mortar', boss: 'Major Mortar', taunt: 'Run left. I dare you.', map: 'canyon', hp: 170,
    player: -322, rival: 180,
    personality: { weapons: ['shell', 'mega'], aim: 'lead', windSkill: 0.7, misses: [8, -12, 14, 0], arc: 'high', crates: false },
    kit: kit(4, 1, 1, 0, 0), fuel: 6, barrels: [-240], crates: [{ round: 3, x: 300, kind: 'ammo' }],
    windScale: 0.9, preview: 0.5,
  },
  {
    id: 'crate', boss: 'Captain Crate', taunt: 'Finders keepers.', map: 'canyon', hp: 165,
    player: -322, rival: 252,
    personality: { weapons: ['skipper', 'shell'], aim: 'stand', windSkill: 0.8, misses: [10, -6, 12], arc: 'low', crates: true },
    kit: kit(3, 1, 0, 0, 0), fuel: 8, barrels: [200],
    crates: [{ round: 1, x: 284, kind: 'repair' }, { round: 3, x: 228, kind: 'shield' }, { round: 5, x: 300, kind: 'ammo' }],
    windScale: 0.9, preview: 0.5,
  },
  {
    id: 'gale', boss: 'General Gale', taunt: 'Feel that breeze? I do.', map: 'peaks', hp: 165,
    player: -322, rival: 344,
    personality: { weapons: ['shell', 'splitter', 'mega'], aim: 'lead', windSkill: 1, misses: [6, -4, 8], arc: 'low', crates: false },
    kit: kit(3, 1, 0, 0, 0), fuel: 4, barrels: [], crates: [{ round: 4, x: 40, kind: 'ammo' }],
    windScale: 1.4, preview: 0.4,
  },
  {
    id: 'anvil', boss: 'Admiral Anvil', taunt: 'Bring everything you have.', map: 'peaks', hp: 150,
    player: -322, rival: 170,
    personality: { weapons: ['shell', 'skipper', 'mega'], aim: 'stand', windSkill: 0.6, misses: [14, -10, 18, -6], arc: 'low', crates: false },
    kit: kit(3, 1, 0, 0, 0), fuel: 6, barrels: [194, 214],
    crates: [{ round: 2, x: 40, kind: 'ammo' }, { round: 4, x: -290, kind: 'repair' }],
    windScale: 1, preview: 0.55,
  },
];

/** Friend duels: the same arena, a balanced kit for both players, no boss. */
export const DUEL: Scenario = {
  id: 'duel', boss: 'Friend', taunt: '', map: 'meadow', hp: 100, player: -322, rival: 344,
  personality: { weapons: ['shell'], aim: 'stand', windSkill: 0, misses: [0], arc: 'low', crates: false },
  kit: kit(6, 2, 1, 1, 1), fuel: 8, barrels: [-240, 300],
  crates: [{ round: 2, x: 40, kind: 'repair' }, { round: 4, x: 200, kind: 'ammo' }],
  windScale: 1, preview: 0.6,
};

const DAY = 86_400_000;
const EPOCH = Date.UTC(2026, 11, 1);

export interface Edition { number: number; date: string; scenario: Scenario; seed: number }

export function editionFor(time: number): Edition {
  const number = Math.floor((time - EPOCH) / DAY) + 1;
  const date = new Date(EPOCH + (number - 1) * DAY);
  const weekday = (date.getUTCDay() + 6) % 7;
  return { number, date: date.toISOString().slice(0, 10), scenario: SCENARIOS[weekday]!, seed: hash('tank-duel:' + number) };
}

/** When an edition's day starts (UTC midnight). */
export function editionStart(number: number): number {
  return EPOCH + (number - 1) * DAY;
}

export function editionByNumber(number: number): Edition {
  return editionFor(editionStart(number));
}
