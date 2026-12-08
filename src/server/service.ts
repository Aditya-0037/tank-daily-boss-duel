import { solve } from '../engine/bot.ts';
import { replay } from '../engine/game.ts';
import { editionByNumber, editionStart, type Edition } from '../engine/scenarios.ts';
import {
  benchFor, loginReward, medalFor, rankKey, streakBonus, summarize, tasksFor, type Bench, type Summary,
} from '../engine/score.ts';
import type {
  AttemptResponse, BoardResponse, BoardRow, CardResponse, InitResponse, Profile, ReplayResponse, TaskState, Visit,
} from '../shared/protocol.ts';
import { isSkin, MEDAL_SKIN, SHIELD, SKINS, type SkinId } from '../shared/skins.ts';

/** The slice of Devvit's Redis client the game uses, so tests and the local server can stand in. */
export interface Store {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string, options?: { nx?: boolean; expiration?: Date }): Promise<string>;
  hGet(key: string, field: string): Promise<string | undefined>;
  hGetAll(key: string): Promise<Record<string, string>>;
  hSet(key: string, fields: Record<string, string>): Promise<number>;
  hSetNX(key: string, field: string, value: string): Promise<number>;
  hIncrBy(key: string, field: string, value: number): Promise<number>;
  zAdd(key: string, ...members: { member: string; score: number }[]): Promise<number>;
  zScore(key: string, member: string): Promise<number | undefined>;
  zRank(key: string, member: string): Promise<number | undefined>;
  zCard(key: string): Promise<number>;
  zRange(key: string, start: number, stop: number, options?: { by: 'rank' | 'score' }): Promise<{ member: string; score: number }[]>;
}

export interface User { id: string; name: string | null }

export interface Deps {
  store: Store;
  now: number;
  edition: number;
  user: User | null;
  /** Posts a comment on the game post as the player. */
  comment?(text: string): Promise<void>;
  setFlair?(username: string, text: string): Promise<void>;
}

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const DAY = 86_400_000;
const LOSS = 1e11;
const MAX_ACTIONS = 8;
const BUCKETS = 11;
/** Below this many players a percentile is noise, so it is left out. */
const PERCENTILE_FROM = 10;

const keys = {
  board: (n: number) => `duel:${n}:board`,
  runs: (n: number) => `duel:${n}:runs`,
  moves: (n: number) => `duel:${n}:moves`,
  names: (n: number) => `duel:${n}:names`,
  played: (n: number) => `duel:${n}:played`,
  stats: (n: number) => `duel:${n}:stats`,
  tries: (n: number) => `duel:${n}:tries`,
  bench: (n: number) => `duel:${n}:bench`,
  user: (id: string) => `user:${id}`,
  tasks: (id: string, n: number) => `user:${id}:tasks:${n}`,
};

export async function init(d: Deps): Promise<InitResponse> {
  const edition = editionByNumber(d.edition);
  const [bench, profile, stats, yesterday] = await Promise.all([
    benchOf(d.store, edition),
    d.user ? visit(d, d.user, edition) : guest(edition),
    d.store.hGetAll(keys.stats(d.edition)),
    ace(d.store, d.edition - 1),
  ]);
  return { edition: d.edition, bench, profile, today: { players: Number(stats.players ?? 0), winners: Number(stats.winners ?? 0) }, yesterday };
}

/** What the feed card needs, without counting a visit. */
export async function card(d: Deps): Promise<CardResponse> {
  const edition = editionByNumber(d.edition);
  const [stats, yesterday, streak] = await Promise.all([
    d.store.hGetAll(keys.stats(d.edition)),
    ace(d.store, d.edition - 1),
    d.user ? d.store.hGet(keys.user(d.user.id), 'streak') : undefined,
  ]);
  return {
    edition: d.edition, date: edition.date, boss: edition.scenario.boss, taunt: edition.scenario.taunt,
    players: Number(stats.players ?? 0), winners: Number(stats.winners ?? 0), yesterday, streak: Number(streak ?? 0),
  };
}

export async function attempt(d: Deps, body: unknown): Promise<AttemptResponse> {
  const { edition: number, actions, reserve } = (body ?? {}) as { edition?: unknown; actions?: unknown; reserve?: unknown };
  if (number !== d.edition) throw new HttpError(409, "This run is for a different day's boss");
  if (!Array.isArray(actions) || actions.length > MAX_ACTIONS || !Number.isInteger(reserve) || (reserve as number) < 0) {
    throw new HttpError(400, 'Invalid run');
  }
  const edition = editionByNumber(d.edition);
  const user = d.user;
  const bank = user ? Number(await d.store.hGet(keys.user(user.id), 'bank') ?? 0) : 0;
  if ((reserve as number) > bank) throw new HttpError(400, 'Not enough coins in the bank');
  let run: ReturnType<typeof replay>;
  try {
    run = replay(edition.scenario, edition.seed, actions, reserve as number);
  } catch {
    throw new HttpError(400, 'Invalid run');
  }
  if (!run.game.outcome) throw new HttpError(400, 'Unfinished run');
  const summary = summarize(run.game, run.marks);
  const bench = await benchOf(d.store, edition);
  const medal = medalFor(summary, bench);
  if (!user) {
    return { summary, medal, improved: false, rank: 0, total: 0, top: 0, tries: 0, earned: 0, profile: await guest(edition) };
  }
  const board = keys.board(d.edition);
  const tries = await d.store.hIncrBy(keys.tries(d.edition), user.id, 1);
  const key = rankKey(summary, (d.now - editionStart(d.edition)) / DAY);
  const previous = await d.store.zScore(board, user.id);
  const improved = previous === undefined || key < previous;
  if (improved) {
    await d.store.zAdd(board, { member: user.id, score: key });
    await d.store.hSet(keys.runs(d.edition), { [user.id]: JSON.stringify(summary) });
    if (summary.win) await d.store.hSet(keys.moves(d.edition), { [user.id]: JSON.stringify({ actions, reserve }) });
    if (user.name) await d.store.hSet(keys.names(d.edition), { [user.id]: user.name });
  }
  if (await d.store.hSetNX(keys.played(d.edition), user.id, '1')) await d.store.hIncrBy(keys.stats(d.edition), 'players', 1);
  if (summary.win && (previous === undefined || previous >= LOSS)) await d.store.hIncrBy(keys.stats(d.edition), 'winners', 1);
  if (summary.reserveUsed) await d.store.hIncrBy(keys.user(user.id), 'bank', -summary.reserveUsed);
  const earned = await claimTasks(d, user, edition, summary, bench);
  const fresh = medal === 'gold' && await d.store.hSetNX(keys.user(user.id), `has:${MEDAL_SKIN}`, '1') ? [MEDAL_SKIN] : [];
  const [rank, total] = await Promise.all([d.store.zRank(board, user.id), d.store.zCard(board)]);
  const profile = await profileOf(d, user, edition, QUIET, fresh);
  if (profile.streak > 1 && user.name) await d.setFlair?.(user.name, `🔥 ${profile.streak}-day streak`).catch(() => undefined);
  const place = (rank ?? 0) + 1;
  const top = total >= PERCENTILE_FROM ? Math.max(1, Math.ceil((place / total) * 100)) : 0;
  return { summary, medal, improved, rank: place, total, top, tries, earned, profile };
}

export async function board(d: Deps): Promise<BoardResponse> {
  const key = keys.board(d.edition);
  const [top, names, runs, all] = await Promise.all([
    d.store.zRange(key, 0, 9),
    d.store.hGetAll(keys.names(d.edition)),
    d.store.hGetAll(keys.runs(d.edition)),
    d.store.zRange(key, 0, -1),
  ]);
  const row = (member: string, score: number, rank: number): BoardRow => {
    const run = JSON.parse(runs[member] ?? 'null') as Summary | null;
    return { rank, name: names[member] ?? 'redditor', spent: run?.spent ?? 0, hp: run?.hp ?? 0, win: score < LOSS };
  };
  const rows = top.map((r, i) => row(r.member, r.score, i + 1));
  let me: BoardRow | null = null;
  if (d.user) {
    const rank = await d.store.zRank(key, d.user.id);
    const score = await d.store.zScore(key, d.user.id);
    if (rank !== undefined && score !== undefined) me = row(d.user.id, score, rank + 1);
  }
  const histogram = Array<number>(BUCKETS).fill(0);
  for (const r of all) {
    if (r.score >= LOSS) continue;
    const spent = Math.floor(r.score / 1e7);
    histogram[Math.min(BUCKETS - 1, Math.floor(spent / 100))]!++;
  }
  return { rows, me, histogram };
}

/** The best winning run of an earlier day. Today's stays hidden so nobody can copy it. */
export async function replayOf(d: Deps, number: number): Promise<ReplayResponse> {
  if (!Number.isInteger(number) || number < 1 || number >= d.edition) throw new HttpError(404, 'No replay for that day');
  const [first] = await d.store.zRange(keys.board(number), 0, 0);
  const moves = first && first.score < LOSS ? await d.store.hGet(keys.moves(number), first.member) : undefined;
  if (!first || !moves) throw new HttpError(404, 'Nobody beat that boss');
  const { actions, reserve } = JSON.parse(moves) as Pick<ReplayResponse, 'actions' | 'reserve'>;
  const name = (await d.store.hGet(keys.names(number), first.member)) ?? 'redditor';
  const skin = await skinOf(d, { id: first.member, name });
  return { edition: number, name, skin, spent: Math.floor(first.score / 1e7), actions, reserve };
}

export async function share(d: Deps, body: unknown): Promise<{ ok: true }> {
  const text = (body as { text?: unknown } | null)?.text;
  if (!d.user || typeof text !== 'string' || !text.startsWith('Tank Daily Boss Duel #') || text.length > 400) throw new HttpError(400, 'Nothing to share');
  if (!d.comment) throw new HttpError(503, 'Sharing is unavailable');
  await d.comment(text);
  const task = tasksFor(editionByNumber(d.edition)).find(t => t.id === 'share');
  if (task) await claim(d, d.user, d.edition, task.id, task.reward);
  return { ok: true };
}

/** Credits the friend-duel task when a duel finishes. */
export async function duelFinished(d: Deps): Promise<void> {
  if (!d.user) return;
  const task = tasksFor(editionByNumber(d.edition)).find(t => t.id === 'friend');
  if (task) await claim(d, d.user, d.edition, task.id, task.reward);
}

async function benchOf(store: Store, edition: Edition): Promise<Bench> {
  const cached = await store.get(keys.bench(edition.number));
  if (cached) return JSON.parse(cached) as Bench;
  const bench = benchFor(solve(edition.scenario, edition.seed).spent);
  await store.set(keys.bench(edition.number), JSON.stringify(bench), { expiration: new Date(Date.now() + 3 * DAY) });
  return bench;
}

const QUIET: Visit = { loginReward: 0, streakBonus: 0, shielded: 0 };

/**
 * Daily login, once per day: the streak grows on consecutive days and pays more each day, with a bonus on milestones.
 * Missed days are covered by Streak Shields when the player holds enough of them; otherwise the streak starts over.
 */
async function visit(d: Deps, user: User, edition: Edition): Promise<Profile> {
  const key = keys.user(user.id);
  const row = await d.store.hGetAll(key);
  const seen = Number(row.seen ?? 0);
  if (seen === edition.number) return profileOf(d, user, edition, QUIET);
  const missed = seen ? edition.number - seen - 1 : 0;
  const shielded = missed > 0 && missed <= Number(row.shields ?? 0) ? missed : 0;
  const streak = seen && (missed === 0 || shielded) ? Number(row.streak ?? 0) + 1 : 1;
  const first = await d.store.hSetNX(key, `login:${edition.number}`, '1');
  if (!first) return profileOf(d, user, edition, QUIET);
  if (shielded) await d.store.hIncrBy(key, 'shields', -shielded);
  const paid: Visit = { loginReward: loginReward(streak), streakBonus: streakBonus(streak), shielded };
  await d.store.hSet(key, { seen: String(edition.number), streak: String(streak), ...(user.name ? { name: user.name } : {}) });
  await d.store.hIncrBy(key, 'bank', paid.loginReward + paid.streakBonus);
  return profileOf(d, user, edition, paid);
}

async function profileOf(d: Deps, user: User, edition: Edition, paid: Visit, fresh: SkinId[] = []): Promise<Profile> {
  const [row, done, best] = await Promise.all([
    d.store.hGetAll(keys.user(user.id)),
    d.store.hGetAll(keys.tasks(user.id, edition.number)),
    d.store.hGet(keys.runs(edition.number), user.id),
  ]);
  const tasks: TaskState[] = tasksFor(edition).map(t => ({ id: t.id, text: t.text, reward: t.reward, done: !!done[t.id] }));
  return {
    name: user.name, bank: Number(row.bank ?? 0), streak: Number(row.streak ?? 0), shields: Number(row.shields ?? 0), ...paid, tasks,
    best: best ? (JSON.parse(best) as Summary) : null,
    skin: isSkin(row.skin) ? row.skin : 'blue', skins: owned(row), fresh,
  };
}

async function guest(edition: Edition): Promise<Profile> {
  return {
    name: null, bank: 0, streak: 0, shields: 0, ...QUIET, best: null, skin: 'blue', skins: ['blue'], fresh: [],
    tasks: tasksFor(edition).map(t => ({ id: t.id, text: t.text, reward: t.reward, done: false })),
  };
}

/** Free tanks plus the ones a player has bought or earned, kept for good (one `has:<tank>` field each). */
const owned = (row: Record<string, string>) => SKINS.filter(s => s.price === 0 || row[`has:${s.id}`]).map(s => s.id);

/** The tank a player drives, for their friend rooms and replays. */
export async function skinOf(d: Deps, user: User): Promise<SkinId> {
  const skin = await d.store.hGet(keys.user(user.id), 'skin');
  return isSkin(skin) ? skin : 'blue';
}

export async function chooseSkin(d: Deps, body: unknown): Promise<{ skin: SkinId }> {
  if (!d.user) throw new HttpError(401, 'Log in to use the garage');
  const { skin } = (body ?? {}) as { skin?: unknown };
  if (!isSkin(skin) || !owned(await d.store.hGetAll(keys.user(d.user.id))).includes(skin)) throw new HttpError(400, 'That tank is not yours yet');
  await d.store.hSet(keys.user(d.user.id), { skin });
  return { skin };
}

/**
 * Spends bank coins on a tank, which the player then drives, or on a Streak Shield.
 * Coins are taken first with an atomic decrement and handed back if the purchase cannot stand, so double taps never pay twice.
 */
export async function buy(d: Deps, body: unknown): Promise<Profile> {
  if (!d.user) throw new HttpError(401, 'Log in to use the shop');
  const { item } = (body ?? {}) as { item?: unknown };
  const tank = SKINS.find(s => s.id === item && s.price);
  if (!tank && item !== 'shield') throw new HttpError(400, 'That is not for sale');
  const key = keys.user(d.user.id);
  const price = tank?.price ?? SHIELD.price;
  const refund = () => d.store.hIncrBy(key, 'bank', price);
  if (await d.store.hIncrBy(key, 'bank', -price) < 0) {
    await refund();
    throw new HttpError(400, 'Not enough coins in the bank');
  }
  if (tank) {
    if (!await d.store.hSetNX(key, `has:${tank.id}`, '1')) {
      await refund();
      throw new HttpError(409, 'You already own that tank');
    }
    await d.store.hSet(key, { skin: tank.id });
  } else if (await d.store.hIncrBy(key, 'shields', 1) > SHIELD.max) {
    await d.store.hIncrBy(key, 'shields', -1);
    await refund();
    throw new HttpError(409, `You can hold ${SHIELD.max} shields at most`);
  }
  return profileOf(d, d.user, editionByNumber(d.edition), QUIET);
}

async function claimTasks(d: Deps, user: User, edition: Edition, summary: Summary, bench: Bench): Promise<number> {
  let earned = 0;
  for (const task of tasksFor(edition)) {
    if (task.done?.(summary, bench) && await claim(d, user, edition.number, task.id, task.reward)) earned += task.reward;
  }
  return earned;
}

async function claim(d: Deps, user: User, edition: number, task: string, reward: number): Promise<boolean> {
  const fresh = await d.store.hSetNX(keys.tasks(user.id, edition), task, '1');
  if (fresh) await d.store.hIncrBy(keys.user(user.id), 'bank', reward);
  return fresh === 1;
}

/** Yesterday's best player, shown on today's card. */
async function ace(store: Store, edition: number): Promise<{ ace: string; spent: number } | null> {
  if (edition < 1) return null;
  const [first] = await store.zRange(keys.board(edition), 0, 0);
  if (!first || first.score >= LOSS) return null;
  const name = await store.hGet(keys.names(edition), first.member);
  return { ace: name ?? 'redditor', spent: Math.floor(first.score / 1e7) };
}
