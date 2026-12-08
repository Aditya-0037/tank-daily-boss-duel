import { decide } from './boss.ts';
import { launch, type Impact } from './flight.ts';
import { MAP, plankSlot, plankX } from './map.ts';
import { noise } from './math.ts';
import {
  AIM, BARREL_BLAST, FUEL_COST, MOVE, PLANK_BREAK, REPAIR, ROUNDS, STUN_DAMAGE, TANK, WEAPON_IDS, WEAPONS,
  priceOf, type Blast, type KitItem, type WeaponId,
} from './rules.ts';
import { DUEL, type Scenario } from './scenarios.ts';
import {
  cloneGame, createGame, flooded, SIDES, support,
  type Action, type Game, type GameEvent, type Outcome, type Side,
} from './state.ts';

export type Mark = 'hit' | 'miss' | 'ko' | 'shield' | 'skip';

const CRATE_REACH = 20;
const FUEL_CRATE = 3;
const TANK_GAP = 50;
const PROP_CENTER = 12;
/** The farthest a tank can drive in one turn. */
const REACH = MOVE.cell * MOVE.cells;

/** Starts round one; returns the events to show before the first move. */
export function start(game: Game): GameEvent[] {
  const events: GameEvent[] = [];
  nextRound(game, events);
  return events;
}

/** Boss mode: your move, then the boss fires the shot it announced, then the next round begins. */
export function play(game: Game, action: Action, marks?: Mark[]): GameEvent[] {
  if (game.mode !== 'boss' || game.outcome || !game.intent) throw new Error('The game is not waiting for a move');
  const events: GameEvent[] = [];
  const bossHp = game.tanks[1].hp;
  perform(game, 0, action, events);
  marks?.push(markFor(game, action, bossHp));
  if (!game.outcome) {
    const boss = game.tanks[1];
    if (boss.stunned) {
      boss.stunned = false;
      events.push({ t: 'dazed' });
    } else {
      perform(game, 1, { kind: 'fire', move: 0, ...game.intent }, events);
    }
  }
  if (!game.outcome) nextRound(game, events);
  return events;
}

/** Duel mode: one player's turn. */
export function act(game: Game, side: Side, action: Action): GameEvent[] {
  if (game.mode !== 'duel' || game.outcome || game.turn !== side) throw new Error('Not your turn');
  const events: GameEvent[] = [];
  perform(game, side, action, events);
  if (game.outcome) return events;
  game.turn = side === 0 ? 1 : 0;
  if (game.turn === 0) nextRound(game, events);
  else beginTurn(game, events);
  return events;
}

/** One side's act alone, on a copy of the game: previews queued moves and lets the bot think. */
export function trial(game: Game, action: Action, side: Side = 0): Game {
  const copy = cloneGame(game);
  perform(copy, side, action, []);
  return copy;
}

export function replay(scenario: Scenario, seed: number, actions: unknown[], reserve = 0): { game: Game; marks: Mark[] } {
  const game = createGame(scenario, seed, 'boss', reserve);
  const marks: Mark[] = [];
  start(game);
  for (const action of actions) {
    if (game.outcome || !isAction(action)) throw new Error('Invalid move list');
    play(game, action, marks);
  }
  return { game, marks };
}

/** Rebuilds a friend duel from its move list; both phones and the server reach the same state. */
export function replayDuel(seed: number, actions: Action[]): Game {
  const game = createGame(DUEL, seed, 'duel');
  start(game);
  for (const action of actions) act(game, game.turn, action);
  return game;
}

export function isAction(value: unknown): value is Action {
  if (!value || typeof value !== 'object') return false;
  const a = value as Record<string, unknown>;
  if (!Number.isInteger(a.move) || Math.abs(a.move as number) > REACH) return false;
  if (a.kind === 'skip' || a.kind === 'shield') return true;
  const angle = a.angle as number;
  const power = a.power as number;
  return a.kind === 'fire' && typeof a.weapon === 'string' && Object.hasOwn(WEAPONS, a.weapon)
    && Number.isInteger(angle * 2) && angle >= 0 && angle <= 180
    && Number.isInteger(power) && power >= AIM.minPower && power <= AIM.maxPower;
}

/** Coins an item costs right now: zero while the free kit still has one. */
export function costOf(game: Game, side: Side, item: KitItem | 'fuel'): number {
  const purse = game.purses[side];
  if (!purse) return 0;
  if (item === 'fuel') return purse.fuel > 0 ? 0 : FUEL_COST;
  return purse.kit[item] > 0 ? 0 : priceOf(item);
}

export function affordable(game: Game, side: Side, item: KitItem | 'fuel'): boolean {
  const purse = game.purses[side];
  return !purse || costOf(game, side, item) <= purse.chest + purse.reserve;
}

/** Cells of driving this side can still pay for this turn. */
export function fuelCells(game: Game, side: Side): number {
  const purse = game.purses[side];
  if (!purse) return MOVE.cells;
  return Math.min(MOVE.cells, purse.fuel + Math.floor((purse.chest + purse.reserve) / FUEL_COST));
}

/** How far a tank can drive one way this turn without being blocked, running dry or ending up in water. */
export function driveRange(game: Game, side: Side, dir: 1 | -1): number {
  const path = route(game, side, dir, fuelCells(game, side) * MOVE.cell);
  return path.length && flooded(game, path[path.length - 1]!) ? path.length - 1 : path.length;
}

function perform(game: Game, side: Side, action: Action, events: GameEvent[]): void {
  drive(game, side, action.move, events);
  if (!game.tanks[side].fate) {
    if (action.kind === 'shield') {
      pay(game, side, 'shield');
      game.tanks[side].shield = true;
      events.push({ t: 'shield', side });
    } else if (action.kind === 'fire') {
      fire(game, side, action.weapon, action.angle, action.power, events);
    }
  }
  settle(game, events);
  judge(game, events);
}

function nextRound(game: Game, events: GameEvent[]): void {
  game.round++;
  game.turn = 0;
  if (game.round > ROUNDS[game.mode]) return finish(game, events, game.mode === 'boss' ? { winner: 1, reason: 'time' } : byHealth(game));
  beginTurn(game, events);
  if (game.outcome || game.mode !== 'boss') return;
  if (game.scenario.personality.crates) huntCrate(game, events);
  game.intent = decide(game);
  events.push({ t: 'intent', intent: game.intent });
}

function beginTurn(game: Game, events: GameEvent[]): void {
  const index = game.mode === 'boss' ? game.round : game.round * 2 + game.turn;
  game.wind = Math.round(noise(game.seed, index) * game.scenario.windScale * 100) / 100;
  events.push({ t: 'round', round: game.round, wind: game.wind });
  if (game.turn === 0) dropCrates(game, events);
  if (!WEAPON_IDS.some(w => affordable(game, game.turn, w))) {
    finish(game, events, { winner: game.turn === 0 ? 1 : 0, reason: 'broke' });
  }
}

function dropCrates(game: Game, events: GameEvent[]): void {
  game.crates.forEach((crate, index) => {
    if (crate.round !== game.round || flooded(game, crate.x)) return;
    crate.live = true;
    crate.y = support(game, crate.x);
    events.push({ t: 'crate', index, state: 'drop' });
  });
}

function huntCrate(game: Game, events: GameEvent[]): void {
  const boss = game.tanks[1];
  const crate = game.crates.find(c => c.live && Math.abs(c.x - boss.x) <= REACH);
  if (crate) drive(game, 1, Math.round((crate.x - boss.x) / MOVE.cell) * MOVE.cell, events);
}

/** The ground a tank would cover, one world unit at a time: it stops at the map edge, short of the other tank,
 * at the foot of anything that climbs more than TANK.climb within one cell of travel, and on the first unit under water. */
function route(game: Game, side: Side, dir: 1 | -1, units: number): number[] {
  const tank = game.tanks[side];
  const other = game.tanks[side === 0 ? 1 : 0];
  const heights = [tank.y];
  const path: number[] = [];
  for (let x = tank.x + dir; path.length < units; x += dir) {
    if (x < MAP.minX + TANK.edge || x > MAP.maxX - TANK.edge || Math.abs(x - other.x) < TANK_GAP) break;
    const y = support(game, x);
    if (y - heights[Math.max(0, heights.length - MOVE.cell)]! > TANK.climb) {
      // Too tall to climb: back down off any wall face rather than stopping halfway up it.
      while (path.length && heights[heights.length - 1]! - heights[heights.length - 2]! > TANK.wall) {
        path.pop();
        heights.pop();
      }
      break;
    }
    path.push(x);
    heights.push(y);
    if (flooded(game, x)) break;
  }
  return path;
}

function drive(game: Game, side: Side, distance: number, events: GameEvent[]): void {
  if (!distance) return;
  const tank = game.tanks[side];
  const dir = distance > 0 ? 1 : -1;
  const from = tank.x;
  tank.facing = dir;
  for (const [i, x] of route(game, side, dir, Math.abs(distance)).entries()) {
    if (i % MOVE.cell === 0) pay(game, side, 'fuel');
    tank.x = x;
    if (flooded(game, x)) break;
    tank.y = support(game, x);
    game.crates.forEach((crate, index) => {
      if (crate.live && Math.abs(crate.x - x) < CRATE_REACH) take(game, index, side, events);
    });
  }
  if (tank.x !== from) events.push({ t: 'move', side, from, to: tank.x });
}

function fire(game: Game, side: Side, weapon: WeaponId, angle: number, power: number, events: GameEvent[]): void {
  pay(game, side, weapon);
  const spec = WEAPONS[weapon];
  game.tanks[side].facing = angle <= 90 ? 1 : -1;
  game.stats[side].shots++;
  events.push({ t: 'fire', side, weapon, angle, power });
  const shot = launch(game, side, angle, power, game.wind, spec.flight);
  events.push({
    t: 'flight', weapon, path: shot.path, bounces: shot.bounces,
    ...(shot.split && { split: shot.split.map(s => s.path) }),
  });
  for (const impact of shot.split ? shot.split.map(s => s.impact) : [shot.impact]) {
    detonate(game, side, impact, spec, weapon, events);
  }
}

function detonate(game: Game, attacker: Side, impact: Impact, blast: Blast, source: WeaponId, events: GameEvent[]): void {
  if (impact.kind === 'out' || impact.kind === 'split') return;
  if (impact.kind === 'water') {
    events.push({ t: 'splash', x: impact.x, y: impact.y });
    return;
  }
  if (impact.kind === 'crate') take(game, impact.index, attacker, events);
  const queue: Explosion[] = [{ x: impact.x, y: impact.y, blast, source, direct: impact.kind === 'tank' ? impact.index : -1 }];
  if (impact.kind === 'barrel') queue.push(breakBarrel(game, impact.index, attacker, events));
  explode(game, attacker, queue, events);
}

interface Explosion { x: number; y: number; blast: Blast; source: WeaponId | 'barrel'; direct: number }

/** Resolves blasts and every barrel they set off, in order. */
function explode(game: Game, attacker: Side, queue: Explosion[], events: GameEvent[]): void {
  for (let e = queue.shift(); e; e = queue.shift()) {
    events.push({ t: 'boom', x: e.x, y: e.y, radius: e.blast.radius, source: e.source });
    hurt(game, attacker, e, events);
    if (game.terrain.carve(e.x, e.y, e.blast.rx, e.blast.ry)) {
      events.push({ t: 'carve', x: e.x, y: e.y, rx: e.blast.rx, ry: e.blast.ry });
    }
    const reach = e.blast.radius * PLANK_BREAK;
    const { deck } = game.layout;
    game.planks.forEach((live, index) => {
      if (!live || distance(e.x, e.y, plankX(deck, index), deck.y) >= reach) return;
      game.planks[index] = false;
      game.stats[attacker].planks++;
      events.push({ t: 'plank', index });
    });
    game.barrels.forEach((barrel, index) => {
      if (!barrel.live || distance(e.x, e.y, barrel.x, barrel.y + PROP_CENTER) >= e.blast.radius) return;
      queue.push(breakBarrel(game, index, attacker, events));
    });
    game.crates.forEach((crate, index) => {
      if (crate.live && distance(e.x, e.y, crate.x, crate.y + PROP_CENTER) < e.blast.radius) take(game, index, attacker, events);
    });
  }
}

function breakBarrel(game: Game, index: number, attacker: Side, events: GameEvent[]): Explosion {
  const barrel = game.barrels[index]!;
  barrel.live = false;
  game.stats[attacker].barrels++;
  events.push({ t: 'barrel', index });
  return { x: barrel.x, y: barrel.y + PROP_CENTER, blast: BARREL_BLAST, source: 'barrel', direct: -1 };
}

function hurt(game: Game, attacker: Side, e: Explosion, events: GameEvent[]): void {
  for (const side of SIDES) {
    const tank = game.tanks[side];
    if (tank.fate) continue;
    const damage = blastDamage(e.blast, e.direct === side ? 0 : distance(e.x, e.y, tank.x, tank.y + TANK.hitY));
    if (damage <= 0) continue;
    if (tank.shield) {
      tank.shield = false;
      events.push({ t: 'hit', side, damage, blocked: true, hp: tank.hp });
      continue;
    }
    tank.hp = Math.max(0, tank.hp - damage);
    game.stats[side].taken += damage;
    if (side !== attacker) game.stats[attacker].hits++;
    events.push({ t: 'hit', side, damage, blocked: false, hp: tank.hp });
    if (game.mode === 'boss' && side === 1 && attacker === 0 && damage >= STUN_DAMAGE && !tank.stunned) {
      tank.stunned = true;
      game.stats[0].stuns++;
      events.push({ t: 'stun' });
    }
    if (tank.hp === 0) {
      tank.fate = 'destroyed';
      events.push({ t: 'fate', side, fate: 'destroyed' });
    }
  }
}

/** Full damage at the centre, falling off linearly to nothing at the blast radius. */
export function blastDamage(blast: Blast, distance: number): number {
  return distance < blast.radius ? Math.round(blast.damage * (1 - distance / blast.radius)) : 0;
}

function take(game: Game, index: number, side: Side, events: GameEvent[]): void {
  const crate = game.crates[index]!;
  if (!crate.live) return;
  crate.live = false;
  const tank = game.tanks[side];
  const purse = game.purses[side];
  if (crate.kind === 'repair') tank.hp = Math.min(tank.maxHp, tank.hp + REPAIR);
  if (crate.kind === 'shield') tank.shield = true;
  if (crate.kind === 'fuel' && purse) purse.fuel += FUEL_CRATE;
  if (crate.kind === 'ammo' && purse) purse.kit.splitter++;
  game.stats[side].crates++;
  events.push({ t: 'crate', index, state: 'take', side });
}

/** Drops everything onto what is left below it; whatever ends up over water sinks. */
function settle(game: Game, events: GameEvent[]): void {
  for (const side of SIDES) {
    const tank = game.tanks[side];
    if (tank.fate) continue;
    if (!flooded(game, tank.x)) {
      tank.y = support(game, tank.x);
      continue;
    }
    const { deck } = game.layout;
    tank.fate = plankSlot(deck, tank.x) >= 0 && tank.y >= deck.y - 1 ? 'fell' : 'sank';
    tank.hp = 0;
    events.push({ t: 'fate', side, fate: tank.fate });
  }
  for (const barrel of game.barrels) {
    if (!barrel.live) continue;
    if (flooded(game, barrel.x)) barrel.live = false;
    else barrel.y = support(game, barrel.x);
  }
  game.crates.forEach((crate, index) => {
    if (!crate.live) return;
    if (!flooded(game, crate.x)) {
      crate.y = support(game, crate.x);
      return;
    }
    crate.live = false;
    events.push({ t: 'crate', index, state: 'lost' });
  });
}

function judge(game: Game, events: GameEvent[]): void {
  const [a, b] = game.tanks;
  if (game.mode === 'boss') {
    if (a.fate) finish(game, events, { winner: 1, reason: a.fate });
    else if (b.fate) finish(game, events, { winner: 0, reason: b.fate });
    return;
  }
  if (a.fate && b.fate) finish(game, events, { winner: null, reason: a.fate });
  else if (a.fate || b.fate) finish(game, events, { winner: a.fate ? 1 : 0, reason: (a.fate ?? b.fate)! });
}

function finish(game: Game, events: GameEvent[], outcome: Outcome): void {
  game.outcome = outcome;
  game.intent = null;
  events.push({ t: 'end', outcome });
}

function byHealth(game: Game): Outcome {
  const [a, b] = game.tanks;
  return { winner: a.hp === b.hp ? null : a.hp > b.hp ? 0 : 1, reason: 'time' };
}

function pay(game: Game, side: Side, item: KitItem | 'fuel'): void {
  const purse = game.purses[side];
  if (!purse) return;
  if (item === 'fuel' && purse.fuel > 0) return void purse.fuel--;
  if (item !== 'fuel' && purse.kit[item] > 0) return void purse.kit[item]--;
  const coins = costOf(game, side, item);
  if (coins > purse.chest + purse.reserve) throw new RangeError('Not enough coins');
  const fromChest = Math.min(purse.chest, coins);
  purse.chest -= fromChest;
  purse.reserve -= coins - fromChest;
  purse.reserveUsed += coins - fromChest;
  purse.spent += coins;
}

function markFor(game: Game, action: Action, bossHpBefore: number): Mark {
  if (action.kind !== 'fire') return action.kind;
  if (game.tanks[1].fate) return 'ko';
  return game.tanks[1].hp < bossHpBefore ? 'hit' : 'miss';
}

function distance(ax: number, ay: number, bx: number, by: number): number {
  return Math.sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by));
}
