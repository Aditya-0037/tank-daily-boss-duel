import assert from 'node:assert/strict';
import test from 'node:test';
import { memoryStore } from '../scripts/memory-store.mjs';
import { solve } from '../src/engine/bot.ts';
import { play, replay, start } from '../src/engine/game.ts';
import { editionByNumber, editionStart } from '../src/engine/scenarios.ts';
import { benchFor, tasksFor } from '../src/engine/score.ts';
import { createGame } from '../src/engine/state.ts';
import { roomAct, roomCreate, roomJoin } from '../src/server/rooms.ts';
import { attempt, board, buy, chooseSkin, init, replayOf, share } from '../src/server/service.ts';

const HOUR = 3_600_000;
const deps = (store, edition, name, extra = {}) => ({
  store, edition, now: editionStart(edition) + HOUR, user: name ? { id: `t2_${name}`, name } : null, ...extra,
});
const rejects = (promise, status) => assert.rejects(promise, error => error.status === status);

/** Sitting still every round until the boss wins. */
function losingRun(edition) {
  const skip = { kind: 'skip', move: 0 };
  const game = createGame(edition.scenario, edition.seed);
  start(game);
  const actions = [];
  while (!game.outcome) {
    actions.push(skip);
    play(game, skip);
  }
  return actions;
}

test('daily login pays once per day and grows with the streak', async () => {
  const store = memoryStore();
  const day = n => init(deps(store, n, 'alice')).then(r => r.profile);
  assert.deepEqual(await day(3).then(p => [p.loginReward, p.streak, p.bank]), [50, 1, 50]);
  assert.deepEqual(await day(3).then(p => [p.loginReward, p.bank]), [0, 50]);
  assert.deepEqual(await day(4).then(p => [p.loginReward, p.streak, p.bank]), [75, 2, 125]);
  assert.deepEqual(await day(6).then(p => [p.loginReward, p.streak]), [50, 1]);
});

test('runs are replayed on the server and the best one stays on the board', async () => {
  const store = memoryStore();
  const n = 5;
  const edition = editionByNumber(n);
  const bot = solve(edition.scenario, edition.seed);
  const d = deps(store, n, 'alice');

  const won = await attempt(d, { edition: n, actions: bot.actions, reserve: 0 });
  assert.equal(won.summary.win, true);
  assert.equal(won.summary.spent, bot.spent);
  assert.deepEqual([won.rank, won.total, won.tries, won.medal], [1, 1, 1, 'gold']);
  assert.equal(won.top, 0, 'no percentile while the board is tiny');
  const paid = tasksFor(edition).filter(t => t.done?.(won.summary, benchFor(bot.spent)));
  assert.equal(won.earned, paid.reduce((sum, t) => sum + t.reward, 0));

  const lost = await attempt(d, { edition: n, actions: losingRun(edition), reserve: 0 });
  assert.equal(lost.summary.win, false);
  assert.deepEqual([lost.improved, lost.rank, lost.tries, lost.earned], [false, 1, 2, 0]);
  assert.equal(lost.profile.best.spent, bot.spent);

  await rejects(attempt(d, { edition: n + 1, actions: bot.actions, reserve: 0 }), 409);
  await rejects(attempt(d, { edition: n, actions: [{ kind: 'fire', weapon: 'nuke', angle: 45, power: 50, move: 0 }], reserve: 0 }), 400);
  await rejects(attempt(d, { edition: n, actions: bot.actions.slice(0, 1), reserve: 0 }), 400);
  await rejects(attempt(d, { edition: n, actions: bot.actions, reserve: 999_999 }), 400);
});

test('the board ranks winners by coins spent and counts them in the histogram', async () => {
  const store = memoryStore();
  const n = 5;
  const edition = editionByNumber(n);
  const bot = solve(edition.scenario, edition.seed);
  await attempt(deps(store, n, 'loser'), { edition: n, actions: losingRun(edition), reserve: 0 });
  await attempt(deps(store, n, 'winner'), { edition: n, actions: bot.actions, reserve: 0 });
  const view = await board(deps(store, n, 'loser'));
  assert.deepEqual(view.rows.map(r => [r.name, r.win]), [['winner', true], ['loser', false]]);
  assert.equal(view.me.rank, 2);
  assert.equal(view.histogram.reduce((a, b) => a + b, 0), 1);
});

test("a day's best winning run can be watched from the next day on, never on the day itself", async () => {
  const store = memoryStore();
  const n = 5;
  const edition = editionByNumber(n);
  const bot = solve(edition.scenario, edition.seed);
  await attempt(deps(store, n, 'loser'), { edition: n, actions: losingRun(edition), reserve: 0 });
  await attempt(deps(store, n, 'ace'), { edition: n, actions: bot.actions, reserve: 0 });
  await rejects(replayOf(deps(store, n, 'viewer'), n), 404);
  const run = await replayOf(deps(store, n + 1, 'viewer'), n);
  assert.deepEqual([run.name, run.spent, run.reserve], ['ace', bot.spent, 0]);
  assert.equal(replay(edition.scenario, edition.seed, run.actions, run.reserve).game.outcome.winner, 0);
  await rejects(replayOf(deps(store, n + 1, 'viewer'), n - 1), 404);
});

test('sharing posts the spoiler-free text and pays the share task once', async () => {
  const store = memoryStore();
  const n = [...Array(14).keys()].map(i => i + 1).find(i => tasksFor(editionByNumber(i)).some(t => t.id === 'share'));
  const posted = [];
  const d = deps(store, n, 'alice', { comment: async text => posted.push(text) });
  await rejects(share(d, { text: 'buy my stuff' }), 400);
  await share(d, { text: `Tank Daily Boss Duel #${n} · test` });
  await share(d, { text: `Tank Daily Boss Duel #${n} · again` });
  assert.equal(posted.length, 2);
  const { profile } = await init(d);
  assert.equal(profile.tasks.find(t => t.id === 'share').done, true);
  assert.equal(profile.bank, 50 + 50);
});

test('tanks are bought with bank coins, the medal tank is earned, and only owned tanks can be driven', async () => {
  const store = memoryStore();
  const as = n => deps(store, n, 'alice');
  const visit = n => init(as(n)).then(r => r.profile);
  assert.deepEqual(await visit(1).then(p => [p.skin, p.skins, p.bank]), ['blue', ['blue'], 50]);
  await rejects(buy(as(1), { item: 'shark' }), 400);
  await rejects(buy(as(1), { item: 'cyber' }), 400);
  await rejects(buy(as(1), { item: 'blue' }), 400);
  await rejects(chooseSkin(as(1), { skin: 'shark' }), 400);
  for (const n of [2, 3, 4, 5]) await visit(n);
  const bought = await buy(as(5), { item: 'shark' });
  assert.deepEqual([bought.skin, bought.skins, bought.bank], ['shark', ['blue', 'shark'], 50 + 75 + 100 + 125 + 150 - 400]);
  await chooseSkin(as(5), { skin: 'blue' });
  await chooseSkin(as(5), { skin: 'shark' });

  // A double tap pays once.
  await store.hIncrBy('user:t2_alice', 'bank', 1200);
  const taps = await Promise.allSettled([buy(as(5), { item: 'tiger' }), buy(as(5), { item: 'tiger' })]);
  assert.deepEqual(taps.map(t => t.status).sort(), ['fulfilled', 'rejected']);
  assert.equal((await visit(5)).bank, bought.bank);

  const n = 5;
  const edition = editionByNumber(n);
  const bot = solve(edition.scenario, edition.seed);
  const won = await attempt(as(n), { edition: n, actions: bot.actions, reserve: 0 });
  assert.equal(won.medal, 'gold');
  assert.deepEqual(won.profile.fresh, ['cyber']);
  assert.ok(won.profile.skins.includes('cyber'));
  assert.equal((await roomCreate(as(n))).host.skin, 'tiger');
  assert.equal((await replayOf(deps(store, n + 1, 'bob'), n)).skin, 'tiger');
});

test('Streak Shields carry a streak over missed days, and milestones pay a bonus', async () => {
  const store = memoryStore();
  const as = n => deps(store, n, 'alice');
  const visit = n => init(as(n)).then(r => r.profile);
  for (const n of [1, 2, 3, 4, 5, 6]) await visit(n);
  await buy(as(6), { item: 'shield' });
  const two = await buy(as(6), { item: 'shield' });
  assert.deepEqual([two.shields, two.bank], [2, 50 + 75 + 100 + 125 + 150 + 175 - 300]);
  await rejects(buy(as(6), { item: 'shield' }), 409);
  assert.equal((await visit(6)).bank, two.bank);

  const kept = await visit(8);
  assert.deepEqual([kept.streak, kept.shielded, kept.shields, kept.loginReward, kept.streakBonus], [7, 1, 1, 200, 300]);
  const broken = await visit(11);
  assert.deepEqual([broken.streak, broken.shielded, broken.shields], [1, 0, 1]);
});

test('friend rooms take turns and refuse strangers and stale moves', async () => {
  const store = memoryStore();
  const as = name => deps(store, 1, name);
  const fire = { kind: 'fire', move: 0, weapon: 'shell', angle: 45, power: 60 };
  const notified = [];
  const notify = async n => notified.push(n);
  const room = await roomCreate(as('host'));
  await rejects(roomAct(as('host'), room.code, { index: 0, action: fire }, notify), 409);
  const joined = await roomJoin(as('guest'), room.code);
  assert.equal(joined.you, 1);
  await rejects(roomJoin(as('third'), room.code), 409);
  await rejects(roomAct(as('guest'), room.code, { index: 0, action: fire }, notify), 409);
  await rejects(roomAct(as('third'), room.code, { index: 0, action: fire }, notify), 403);
  const after = await roomAct(as('host'), room.code, { index: 0, action: fire }, notify);
  assert.equal(after.actions.length, 1);
  await rejects(roomAct(as('guest'), room.code, { index: 0, action: { ...fire, angle: 135 } }, notify), 409);
  await roomAct(as('guest'), room.code, { index: 1, action: { ...fire, angle: 135 } }, notify);
  assert.deepEqual(notified, [1, 2]);
});
