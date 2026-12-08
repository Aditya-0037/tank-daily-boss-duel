import assert from 'node:assert/strict';
import test from 'node:test';
import { solve } from '../src/engine/bot.ts';
import { launch, preview } from '../src/engine/flight.ts';
import { blastDamage, costOf, driveRange, isAction, play, replay, start, trial } from '../src/engine/game.ts';
import { LAYOUTS, plankX } from '../src/engine/map.ts';
import { direction } from '../src/engine/math.ts';
import { BARREL_BLAST, CHEST, FUEL_COST, TANK, WEAPONS } from '../src/engine/rules.ts';
import { editionByNumber, editionFor, SCENARIOS } from '../src/engine/scenarios.ts';
import { rankKey, shareText, summarize, tasksFor } from '../src/engine/score.ts';
import { createGame, flooded, support } from '../src/engine/state.ts';

const scenario = (id, patch = {}) => ({ ...SCENARIOS.find(s => s.id === id), ...patch });
const fresh = (id, patch) => {
  const game = createGame(scenario(id, patch), 42);
  start(game);
  return game;
};
const skip = { kind: 'skip', move: 0 };

/** A calm-air shot from the player whose impact satisfies the test. */
function findShot(game, weapon, wanted) {
  game.wind = 0;
  for (let angle = 10; angle <= 80; angle += 0.5) {
    for (let power = 30; power <= 100; power++) {
      if (wanted(launch(game, 0, angle, power, 0, 'plain').impact)) return { kind: 'fire', move: 0, weapon, angle, power };
    }
  }
  throw new Error('No such shot');
}

test('trigonometry matches Math within 1e-7 without using it', () => {
  for (let a = 0; a <= 180; a += 0.5) {
    const [c, s] = direction(a);
    assert.ok(Math.abs(c - Math.cos(a * Math.PI / 180)) < 1e-7);
    assert.ok(Math.abs(s - Math.sin(a * Math.PI / 180)) < 1e-7);
  }
});

test('the same moves always replay to the same result', () => {
  const run = solve(SCENARIOS[0], 7);
  const again = replay(SCENARIOS[0], 7, run.actions);
  assert.deepEqual(summarize(again.game, again.marks), summarize(run.game, run.marks));
  assert.deepEqual([...again.game.terrain.heights], [...run.game.terrain.heights]);
});

test('the aim guide ignores wind and shows 60% of the path', () => {
  const calm = fresh('crumb');
  const windy = fresh('crumb');
  windy.wind = 1.4;
  const guide = preview(windy, 0, 45, 80);
  assert.deepEqual(guide, preview(calm, 0, 45, 80));
  const full = preview(calm, 0, 45, 80, 1);
  assert.equal(guide.length / 2, Math.round(full.length / 2 * 0.6));
});

test('wind bends the real shot away from the guide', () => {
  const shots = [0, 1.2].map(wind => {
    const game = fresh('crumb');
    game.wind = wind;
    const events = play(game, { kind: 'fire', move: 0, weapon: 'shell', angle: 45, power: 70 });
    return events.find(e => e.t === 'flight').path;
  });
  assert.ok(shots[1].at(-2) - shots[0].at(-2) > 30);
});

test('damage falls off with distance from the blast', () => {
  const shell = WEAPONS.shell;
  assert.equal(blastDamage(shell, 0), shell.damage);
  assert.equal(blastDamage(shell, shell.radius / 2), Math.round(shell.damage / 2));
  assert.equal(blastDamage(shell, shell.radius), 0);
});

test('a direct hit does full damage', () => {
  const game = fresh('crumb', { barrels: [] });
  const shot = findShot(game, 'shell', impact => impact.kind === 'tank' && impact.index === 1);
  const events = play(game, shot);
  assert.ok(events.some(e => e.t === 'hit' && e.side === 1 && e.damage === WEAPONS.shell.damage));
});

test('free kit is used before coins, then the chest, then the reserve', () => {
  const game = createGame(scenario('crumb'), 42, 'boss', 100);
  start(game);
  const purse = game.purses[0];
  assert.equal(costOf(game, 0, 'shell'), 0);
  purse.kit.shell = 0;
  assert.equal(costOf(game, 0, 'shell'), WEAPONS.shell.cost);
  purse.chest = 250;
  play(game, { kind: 'fire', move: 0, weapon: 'mega', angle: 30, power: 10 });
  assert.equal(purse.chest, 0);
  assert.equal(purse.reserveUsed, 50);
  assert.equal(purse.spent, 300);
  assert.equal(purse.chest + purse.spent - purse.reserveUsed, 250);
  assert.equal(CHEST, 1000);
});

test('on every map a boss stands on the deck until its plank breaks, then falls and loses', () => {
  for (const [map, layout] of Object.entries(LAYOUTS)) {
    const slot = Math.floor(layout.deck.count / 2);
    const game = fresh('baron', { map, rival: plankX(layout.deck, slot) });
    assert.equal(game.tanks[1].y, layout.deck.y, map);
    game.planks[slot] = false;
    const events = play(game, skip);
    assert.ok(events.some(e => e.t === 'fate' && e.side === 1 && e.fate === 'fell'), map);
    assert.deepEqual(game.outcome, { winner: 0, reason: 'fell' });
  }
});

test('a tank whose ground is dug below the water table sinks', () => {
  const game = fresh('swamp');
  const boss = game.tanks[1];
  game.terrain.carve(boss.x, boss.y, 30, boss.y - game.layout.water + 4);
  play(game, skip);
  assert.equal(boss.fate, 'sank');
  assert.equal(game.outcome.winner, 0);
});

test('a big hit dazes the boss so it skips its announced shot', () => {
  const game = fresh('crumb', { barrels: [] });
  const events = play(game, findShot(game, 'mega', impact => impact.kind === 'tank' && impact.index === 1));
  assert.ok(events.some(e => e.t === 'stun'));
  assert.ok(events.some(e => e.t === 'dazed'));
  assert.ok(!events.some(e => e.t === 'fire' && e.side === 1));
});

test('the boss fires exactly the shot it announced, even after you move', () => {
  const game = fresh('crumb');
  const announced = { ...game.intent };
  const events = play(game, { kind: 'skip', move: -24 });
  const shot = events.find(e => e.t === 'fire' && e.side === 1);
  assert.deepEqual({ weapon: shot.weapon, angle: shot.angle, power: shot.power }, announced);
});

test('barrels chain their blasts', () => {
  const game = fresh('anvil');
  const [a, b] = game.barrels;
  assert.ok(Math.abs(a.x - b.x) < BARREL_BLAST.radius);
  const events = play(game, findShot(game, 'shell', impact => impact.kind === 'barrel'));
  assert.equal(events.filter(e => e.t === 'barrel').length, 2);
});

test('move lists are validated before replay', () => {
  assert.ok(isAction({ kind: 'fire', move: 1, weapon: 'shell', angle: 45.5, power: 70 }));
  assert.ok(!isAction({ kind: 'fire', move: 0, weapon: 'toString', angle: 45, power: 70 }));
  assert.ok(!isAction({ kind: 'fire', move: 0, weapon: 'shell', angle: 45.25, power: 70 }));
  assert.ok(!isAction({ kind: 'skip', move: 49 }));
  assert.ok(!isAction({ kind: 'skip', move: 1.5 }));
  const run = solve(SCENARIOS[1], 3);
  assert.throws(() => replay(SCENARIOS[1], 3, [...run.actions, skip]));
});

/** The first five weeks of editions, so every boss is checked on several seeds it will really get. */
const EDITIONS = Array.from({ length: 35 }, (_, i) => editionByNumber(i + 1));

test('the free kit can never beat a boss on its own', () => {
  const maxDamage = { shell: 15, skipper: 20, splitter: 42, digger: 6, mega: 45, shield: 0 };
  for (const s of SCENARIOS) {
    const budget = Object.entries(s.kit).reduce((sum, [item, n]) => sum + maxDamage[item] * n, 0)
      + s.barrels.length * BARREL_BLAST.damage;
    assert.ok(budget < s.hp, `${s.id}: free damage ${budget} >= ${s.hp}`);
    assert.equal(s.kit.mega, 0);
  }
  for (const e of EDITIONS) assert.equal(solve(e.scenario, e.seed, { spend: false }).win, false, `#${e.number} won with the free kit`);
});

test('every edition can be beaten within the chest', () => {
  for (const e of EDITIONS) {
    const run = solve(e.scenario, e.seed);
    assert.ok(run.win, `#${e.number} not beaten`);
    assert.ok(run.spent <= CHEST, `#${e.number} cost ${run.spent}`);
  }
});

test('leaderboard keys rank wins by coins, then health, and every win above every loss', () => {
  const base = { win: true, spent: 300, hp: 50, rounds: 4, bossHp: 0 };
  assert.ok(rankKey({ ...base, spent: 200 }, 0.9) < rankKey(base, 0.1));
  assert.ok(rankKey({ ...base, hp: 80 }, 0.9) < rankKey(base, 0.1));
  assert.ok(rankKey(base, 0.1) < rankKey(base, 0.2));
  assert.ok(rankKey({ ...base, spent: 2000 }, 0.5) < rankKey({ ...base, win: false, bossHp: 1 }, 0));
});

test('editions rotate one boss per weekday and pick three tasks', () => {
  const monday = editionFor(Date.UTC(2026, 11, 7, 15));
  assert.equal(monday.scenario.id, 'crumb');
  assert.equal(editionByNumber(monday.number).date, '2026-12-07');
  assert.equal(editionFor(Date.UTC(2026, 11, 12)).scenario.id, 'gale');
  const tasks = tasksFor(monday);
  assert.equal(tasks.length, 3);
  assert.equal(tasks[0].id, 'win');
  assert.equal(new Set(tasks.map(t => t.id)).size, 3);
});

test('the share text has no spoilers', () => {
  const run = solve(SCENARIOS[0], 5);
  const text = shareText(editionByNumber(7), summarize(run.game, run.marks), 'silver', 12);
  assert.match(text, /Tank Daily Boss Duel #7/);
  for (const weapon of Object.values(WEAPONS)) assert.ok(!text.includes(weapon.name));
});

/** A fresh game with the player's tank placed at x. */
function standing(id, x) {
  const game = fresh(id);
  game.tanks[0].x = x;
  game.tanks[0].y = support(game, x);
  return game;
}

test('driving goes a world unit at a time and pays a whole cell when it starts one', () => {
  const game = fresh('crumb');
  const nudge = trial(game, { kind: 'skip', move: 5 });
  assert.equal(nudge.tanks[0].x, game.tanks[0].x + 5);
  assert.equal(game.purses[0].fuel - nudge.purses[0].fuel, 1);
  game.purses[0].fuel = 0;
  const paid = trial(game, { kind: 'skip', move: -25 });
  assert.equal(paid.tanks[0].x, game.tanks[0].x - 25);
  assert.equal(paid.purses[0].spent, 3 * FUEL_COST);
});

test('a planned drive stops short of water and at the foot of a wall too tall to climb', () => {
  const swamp = standing('crumb', -100);
  const shore = -100 + driveRange(swamp, 0, 1);
  assert.ok(!flooded(swamp, shore) && flooded(swamp, shore + 1));
  const canyon = standing('mortar', 20);
  const foot = 20 + driveRange(canyon, 0, 1);
  assert.ok(Math.abs(support(canyon, foot) - support(canyon, 20)) < 2, 'stops below the mesa, not on its face');
  assert.equal(trial(canyon, { kind: 'skip', move: 40 }).tanks[0].x, foot);
});

test('every bridge can be driven across both ways', () => {
  for (const id of ['crumb', 'mortar', 'gale']) {
    const { deck } = createGame(scenario(id), 1).layout;
    for (let x = plankX(deck, 0) - 30; x <= plankX(deck, deck.count - 1) + 30; x += 6) {
      const game = standing(id, Math.round(x));
      if (flooded(game, game.tanks[0].x)) continue;
      for (const dir of [1, -1]) {
        const ahead = game.tanks[0].x + dir * 6;
        if (!flooded(game, ahead)) assert.ok(driveRange(game, 0, dir) >= 6, `${id} stuck at ${game.tanks[0].x} going ${dir}`);
      }
    }
  }
});

test('a tank in a deep crater never stops halfway up its wall', () => {
  const game = fresh('crumb');
  const tank = game.tanks[0];
  game.terrain.carve(tank.x, tank.y, 40, 80);
  tank.y = support(game, tank.x);
  for (const dir of [1, -1]) {
    const x = tank.x + dir * driveRange(game, 0, dir);
    assert.ok(support(game, x) - support(game, x - dir) <= TANK.wall, `stopped on the wall face at ${x}`);
  }
});
