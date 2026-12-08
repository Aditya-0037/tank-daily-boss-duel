import { affordable, costOf, play, start, trial, type Mark } from './game.ts';
import { noise } from './math.ts';
import { MOVE, WEAPON_IDS, type WeaponId } from './rules.ts';
import type { Scenario } from './scenarios.ts';
import { cloneGame, createGame, type Action, type Game } from './state.ts';

export interface Skill { windRead: number; angleError: number; powerError: number }
const PERFECT: Skill = { windRead: 1, angleError: 0, powerError: 0 };

const KO_BONUS = 500;
const COIN_WEIGHT = 0.12;
const DODGE_WEIGHT = 1.5;

/**
 * A strong but greedy player: reads the wind perfectly, dodges the announced shot when that is
 * cheap, and buys weapons only when they pay for themselves. Sets each day's par.
 */
export function solve(scenario: Scenario, seed: number, { spend = true, skill = PERFECT } = {}) {
  const game = createGame(scenario, seed);
  const marks: Mark[] = [];
  const actions: Action[] = [];
  start(game);
  while (!game.outcome) {
    const view = cloneGame(game);
    view.wind = game.wind * skill.windRead;
    const action = wobble(chooseAction(view, spend), skill, seed + game.round * 7919);
    actions.push(action);
    play(game, action, marks);
  }
  return { game, actions, marks, win: game.outcome!.winner === 0, spent: game.purses[0]!.spent };
}

/** Human-like aim error, deterministic per seed. */
function wobble(action: Action, skill: Skill, seed: number): Action {
  if (action.kind !== 'fire' || (!skill.angleError && !skill.powerError)) return action;
  const angle = Math.round((action.angle + noise(seed, 1) * skill.angleError) * 2) / 2;
  const power = Math.round(action.power + noise(seed, 2) * skill.powerError);
  return { ...action, angle: Math.min(180, Math.max(0, angle)), power: Math.min(100, Math.max(10, power)) };
}

function chooseAction(game: Game, spend: boolean): Action {
  const move = chooseMove(game, spend);
  const moved = move ? trial(game, { kind: 'skip', move }) : game;
  const roundsLeft = 9 - game.round;
  const weight = spend ? COIN_WEIGHT * Math.min(1, roundsLeft / 6) : Infinity;
  let best: { action: Action; value: number } = { action: { kind: 'skip', move }, value: 0 };
  for (const weapon of WEAPON_IDS) {
    if (!affordable(moved, 0, weapon)) continue;
    const coins = costOf(moved, 0, weapon);
    if (coins > 0 && !spend) continue;
    const aim = bestAim(moved, weapon);
    const value = aim.value - (coins ? coins * weight : 0);
    if (value > best.value) best = { action: { kind: 'fire', move, weapon, angle: aim.angle, power: aim.power }, value };
  }
  return best.action;
}

function chooseMove(game: Game, spend: boolean): number {
  let best = { move: 0, value: -threat(game, 0) * DODGE_WEIGHT };
  for (let cells = -2; cells <= 2; cells++) {
    if (!cells || (!spend && Math.abs(cells) > game.purses[0]!.fuel)) continue;
    const move = cells * MOVE.cell;
    let moved: Game;
    try { moved = trial(game, { kind: 'skip', move }); } catch { continue; }
    if (moved.tanks[0].fate || moved.tanks[0].x === game.tanks[0].x) continue;
    const coins = moved.purses[0]!.spent - game.purses[0]!.spent;
    const value = -threat(moved, 0) * DODGE_WEIGHT - coins * COIN_WEIGHT;
    if (value > best.value) best = { move, value };
  }
  return best.move;
}

/** Damage the boss's announced shot would do to you where you stand. */
function threat(game: Game, _side: 0): number {
  if (!game.intent) return 0;
  const copy = cloneGame(game);
  const before = copy.tanks[0].hp;
  play(copy, { kind: 'skip', move: 0 });
  return copy.tanks[0].fate ? 200 : before - copy.tanks[0].hp;
}

function bestAim(game: Game, weapon: WeaponId) {
  let best = { angle: 45, power: 60, value: -Infinity };
  const consider = (angle: number, power: number) => {
    if (angle < 5 || angle > 175 || power < 10 || power > 100) return;
    const value = shotValue(game, { kind: 'fire', move: 0, weapon, angle, power });
    if (value > best.value) best = { angle, power, value };
  };
  const toward = game.tanks[1].x > game.tanks[0].x ? 1 : -1;
  for (let e = 15; e <= 80; e += 3) for (let p = 30; p <= 100; p += 3) consider(toward > 0 ? e : 180 - e, p);
  const { angle, power } = best;
  for (let da = -2; da <= 2; da += 0.5) for (let dp = -3; dp <= 3; dp++) consider(angle + da, power + dp);
  return best;
}

function shotValue(game: Game, action: Action): number {
  const after = trial(game, action);
  const dealt = game.tanks[1].hp - after.tanks[1].hp;
  const self = game.tanks[0].hp - after.tanks[0].hp;
  if (after.tanks[0].fate) return -KO_BONUS;
  return dealt - self + (after.tanks[1].fate ? KO_BONUS : 0) + after.stats[0].stuns * 12;
}

