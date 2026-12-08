import { LAYOUTS, plankSlot, type Layout } from './map.ts';
import { CHEST, PLAYER_HP, type KitItem, type WeaponId } from './rules.ts';
import type { CrateKind, Scenario } from './scenarios.ts';
import { Terrain } from './terrain.ts';

export type Side = 0 | 1;
export const SIDES: readonly Side[] = [0, 1];
export type Fate = 'destroyed' | 'sank' | 'fell';
export type Mode = 'boss' | 'duel';

export type Action =
  | { kind: 'fire'; move: number; weapon: WeaponId; angle: number; power: number }
  | { kind: 'shield'; move: number }
  | { kind: 'skip'; move: number };

export interface Intent { weapon: WeaponId; angle: number; power: number }

export interface Tank {
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  facing: 1 | -1;
  shield: boolean;
  stunned: boolean;
  fate: Fate | null;
}

export interface Purse {
  chest: number;
  /** Bank coins the player allowed for this attempt, spent only after the chest is empty. */
  reserve: number;
  spent: number;
  reserveUsed: number;
  kit: Record<KitItem, number>;
  fuel: number;
}

export interface Prop { x: number; y: number; live: boolean }
export interface Crate extends Prop { kind: CrateKind; round: number }

export interface Stats {
  shots: number;
  hits: number;
  stuns: number;
  crates: number;
  planks: number;
  barrels: number;
  taken: number;
}

export interface Outcome { winner: Side | null; reason: Fate | 'time' | 'broke' }

export interface Game {
  mode: Mode;
  scenario: Scenario;
  layout: Layout;
  seed: number;
  terrain: Terrain;
  planks: boolean[];
  barrels: Prop[];
  crates: Crate[];
  tanks: [Tank, Tank];
  /** The boss has no purse: its ammo is unlimited. */
  purses: [Purse, Purse | null];
  round: number;
  turn: Side;
  wind: number;
  intent: Intent | null;
  stats: [Stats, Stats];
  outcome: Outcome | null;
}

export type GameEvent =
  | { t: 'round'; round: number; wind: number }
  | { t: 'intent'; intent: Intent }
  | { t: 'move'; side: Side; from: number; to: number }
  | { t: 'shield'; side: Side }
  | { t: 'fire'; side: Side; weapon: WeaponId; angle: number; power: number }
  | { t: 'flight'; weapon: WeaponId; path: number[]; bounces: number[]; split?: number[][] }
  | { t: 'boom'; x: number; y: number; radius: number; source: WeaponId | 'barrel' }
  | { t: 'splash'; x: number; y: number }
  | { t: 'hit'; side: Side; damage: number; blocked: boolean; hp: number }
  | { t: 'carve'; x: number; y: number; rx: number; ry: number }
  | { t: 'plank'; index: number }
  | { t: 'barrel'; index: number }
  | { t: 'crate'; index: number; state: 'drop' | 'take' | 'lost'; side?: Side }
  | { t: 'stun' }
  | { t: 'dazed' }
  | { t: 'fate'; side: Side; fate: Fate }
  | { t: 'end'; outcome: Outcome };

export function createGame(scenario: Scenario, seed: number, mode: Mode = 'boss', reserve = 0): Game {
  const layout = LAYOUTS[scenario.map];
  const terrain = new Terrain(layout);
  const tank = (x: number, hp: number, facing: 1 | -1): Tank =>
    ({ x, y: terrain.height(x), hp, maxHp: hp, facing, shield: false, stunned: false, fate: null });
  const purse = (bank: number): Purse =>
    ({ chest: CHEST, reserve: bank, spent: 0, reserveUsed: 0, kit: { ...scenario.kit }, fuel: scenario.fuel });
  const stats = (): Stats => ({ shots: 0, hits: 0, stuns: 0, crates: 0, planks: 0, barrels: 0, taken: 0 });
  const game: Game = {
    mode, scenario, layout, seed, terrain,
    planks: Array.from({ length: layout.deck.count }, () => true),
    barrels: scenario.barrels.map(x => ({ x, y: terrain.height(x), live: true })),
    crates: scenario.crates.map(c => ({ ...c, y: 0, live: false })),
    tanks: [tank(scenario.player, PLAYER_HP, 1), tank(scenario.rival, mode === 'boss' ? scenario.hp : PLAYER_HP, -1)],
    purses: [purse(reserve), mode === 'duel' ? purse(0) : null],
    round: 0, turn: 0, wind: 0, intent: null,
    stats: [stats(), stats()], outcome: null,
  };
  for (const t of game.tanks) t.y = support(game, t.x);
  return game;
}

/** Live plank index under x, or -1. */
export function plankAt(game: Game, x: number): number {
  const i = plankSlot(game.layout.deck, x);
  return i >= 0 && game.planks[i] ? i : -1;
}

/** A tank or prop stays on the deck while its plank and at least one neighbour hold. */
function deckAt(game: Game, x: number): boolean {
  const i = plankAt(game, x);
  return i >= 0 && ((game.planks[i - 1] ?? true) || (game.planks[i + 1] ?? true));
}

export function support(game: Game, x: number): number {
  const h = game.terrain.height(x);
  return deckAt(game, x) ? Math.max(h, game.layout.deck.y) : h;
}

export function flooded(game: Game, x: number): boolean {
  return !deckAt(game, x) && game.terrain.height(x) < game.layout.water;
}

export function cloneGame(game: Game): Game {
  return {
    ...game,
    terrain: game.terrain.clone(),
    planks: [...game.planks],
    barrels: game.barrels.map(b => ({ ...b })),
    crates: game.crates.map(c => ({ ...c })),
    tanks: [{ ...game.tanks[0] }, { ...game.tanks[1] }],
    purses: [clonePurse(game.purses[0]), game.purses[1] && clonePurse(game.purses[1])],
    stats: [{ ...game.stats[0] }, { ...game.stats[1] }],
    intent: game.intent && { ...game.intent },
  };
}

function clonePurse(p: Purse): Purse {
  return { ...p, kit: { ...p.kit } };
}
