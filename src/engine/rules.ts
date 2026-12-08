export type WeaponId = 'shell' | 'skipper' | 'splitter' | 'digger' | 'mega';
export type KitItem = WeaponId | 'shield';
export type Flight = 'plain' | 'skip' | 'split';

export interface Blast { damage: number; radius: number; rx: number; ry: number }
export interface Weapon extends Blast { name: string; cost: number; flight: Flight }

export const WEAPONS: Record<WeaponId, Weapon> = {
  shell: { name: 'Shell', cost: 40, damage: 15, radius: 30, rx: 22, ry: 18, flight: 'plain' },
  skipper: { name: 'Skipper', cost: 70, damage: 20, radius: 32, rx: 20, ry: 16, flight: 'skip' },
  splitter: { name: 'Splitter', cost: 110, damage: 14, radius: 26, rx: 17, ry: 14, flight: 'split' },
  digger: { name: 'Digger', cost: 60, damage: 6, radius: 20, rx: 14, ry: 34, flight: 'plain' },
  mega: { name: 'Mega Bomb', cost: 300, damage: 45, radius: 64, rx: 44, ry: 30, flight: 'plain' },
};
export const WEAPON_IDS = Object.keys(WEAPONS) as WeaponId[];

const SHIELD_COST = 120;
export const FUEL_COST = 15;
export const CHEST = 1000;

export function priceOf(item: KitItem): number {
  return item === 'shield' ? SHIELD_COST : WEAPONS[item].cost;
}

export const BARREL_BLAST: Blast = { damage: 35, radius: 56, rx: 30, ry: 24 };

export const PHYSICS = {
  gravity: 0.16,
  /** Launch speed per point of power. */
  speed: 0.115,
  /** Horizontal acceleration per tick at wind 1. */
  wind: 0.02,
  maxTicks: 900,
  /** Ticks during which a shell cannot hit the tank that fired it. */
  muzzleGrace: 12,
};

/** Tank geometry in world units (the 3D model is drawn at 1.3x). */
export const TANK = { pivotX: 17.55, pivotY: 35.6, barrel: 40.3, hitY: 18, hitR: 24, climb: 34, edge: 30, footprint: 20, maxSlope: 0.35, wall: 2.5 };

/** Driving is paid for in cells of 12 world units, up to 4 cells a turn; a started cell costs a whole one. */
export const MOVE = { cell: 12, cells: 4 };
export const PLAYER_HP = 100;
/** Health a repair crate restores. */
export const REPAIR = 20;
/** One explosion dealing at least this much to the boss dazes it for the round. */
export const STUN_DAMAGE = 30;
/** Share of a blast radius that breaks bridge planks. */
export const PLANK_BREAK = 0.45;
export const PREVIEW = 0.6;
export const ROUNDS = { boss: 8, duel: 12 };
export const AIM = { minPower: 10, maxPower: 100 };
