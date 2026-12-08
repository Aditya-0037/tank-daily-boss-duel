import type { Mark } from './game.ts';
import { CHEST } from './rules.ts';
import { hash } from './math.ts';
import type { Edition } from './scenarios.ts';
import type { Game, Outcome, Stats } from './state.ts';

export interface Summary {
  win: boolean;
  reason: Outcome['reason'];
  spent: number;
  reserveUsed: number;
  hp: number;
  rounds: number;
  bossHp: number;
  stats: Stats;
  marks: Mark[];
}

export type Medal = 'gold' | 'silver' | 'bronze';

export function summarize(game: Game, marks: Mark[]): Summary {
  const purse = game.purses[0]!;
  const outcome = game.outcome!;
  return {
    win: outcome.winner === 0, reason: outcome.reason, spent: purse.spent, reserveUsed: purse.reserveUsed,
    hp: game.tanks[0].hp, rounds: game.round, bossHp: game.tanks[1].hp, stats: game.stats[0], marks,
  };
}

/**
 * Leaderboard key, lower is better. Wins rank by coins spent, then HP left, then rounds,
 * then who got there first; losses rank below every win by the boss HP left.
 */
export function rankKey(s: Summary, dayFraction: number): number {
  const first = Math.min(0.999, Math.max(0, dayFraction));
  if (!s.win) return 1e11 + s.bossHp * 1e7 + first;
  return s.spent * 1e7 + (100 - s.hp) * 1e4 + s.rounds * 1e2 + first;
}

/** What the solver bot spent on today's edition, and the par derived from it. */
export interface Bench { bot: number; par: number }

export function benchFor(botSpent: number): Bench {
  const generous = Math.max(botSpent + 40, Math.ceil((botSpent * 1.25) / 10) * 10);
  return { bot: botSpent, par: Math.max(botSpent, Math.min(CHEST, generous)) };
}

export function medalFor(s: Summary, bench: Bench): Medal | null {
  if (!s.win) return null;
  if (s.spent <= bench.bot) return 'gold';
  return s.spent <= bench.par ? 'silver' : 'bronze';
}

export const MEDAL_NAMES: Record<Medal, string> = { gold: 'Bot Beater', silver: 'Under par', bronze: 'Boss down' };

export interface Task { id: string; text: string; reward: number; social?: boolean; done?(s: Summary, bench: Bench): boolean }

export const TASKS: Task[] = [
  { id: 'win', text: "Beat today's boss", reward: 100, done: s => s.win },
  { id: 'stun', text: 'Daze the boss with one big hit', reward: 80, done: s => s.stats.stuns > 0 },
  { id: 'crate', text: 'Grab a supply crate', reward: 60, done: s => s.stats.crates > 0 },
  { id: 'barrel', text: 'Set off a BOOM barrel', reward: 60, done: s => s.stats.barrels > 0 },
  { id: 'planks', text: 'Break 3 bridge planks', reward: 60, done: s => s.stats.planks >= 3 },
  { id: 'quick', text: 'Win within 5 rounds', reward: 100, done: s => s.win && s.rounds <= 5 },
  { id: 'unhurt', text: 'Win with 70+ HP left', reward: 120, done: s => s.win && s.hp >= 70 },
  { id: 'thrifty', text: 'Win without going over par', reward: 120, done: (s, bench) => s.win && s.spent <= bench.par },
  { id: 'share', text: 'Share your result in the comments', reward: 50, social: true },
  { id: 'friend', text: 'Finish a duel with a friend', reward: 80, social: true },
];

/** Today's three tasks: always the win, plus two that suit today's arena. */
export function tasksFor(edition: Edition): Task[] {
  const { scenario } = edition;
  const fits = (t: Task) => t.id !== 'win'
    && (t.id !== 'crate' || scenario.crates.length > 0)
    && (t.id !== 'barrel' || scenario.barrels.length > 0);
  const pool = TASKS.filter(fits);
  const first = hash(edition.date) % pool.length;
  const second = (first + 1 + (hash(edition.date + '+') % (pool.length - 1))) % pool.length;
  return [TASKS[0]!, pool[first]!, pool[second]!];
}

export function loginReward(streak: number): number {
  return 50 + 25 * Math.min(Math.max(streak, 1) - 1, 6);
}

/** Extra coins on streak milestones: one week, two weeks, then every 30 days. */
export function streakBonus(streak: number): number {
  return streak === 7 ? 300 : streak === 14 ? 600 : streak > 0 && streak % 30 === 0 ? 1500 : 0;
}

const MARK_EMOJI: Record<Mark, string> = { hit: '🎯', miss: '💨', ko: '💥', shield: '🛡️', skip: '⏸️' };

export function shareText(edition: Edition, s: Summary, medal: Medal | null, top?: number, tries?: number): string {
  const head = `Tank Daily Boss Duel #${edition.number} · ${edition.scenario.boss}`;
  const attempt = tries === 1 ? ' · ⭐ first try' : tries ? ` · try ${tries}` : '';
  const shots = `${s.marks.map(m => MARK_EMOJI[m]).join('')}  ${s.rounds} ${s.rounds === 1 ? 'round' : 'rounds'}${attempt}`;
  const tail = s.win
    ? `💰 ${s.spent} coins · ❤️ ${s.hp}${medal ? ` · ${medal === 'gold' ? '🥇' : medal === 'silver' ? '🥈' : '🥉'} ${MEDAL_NAMES[medal]}` : ''}`
    : `☠️ Boss left on ${s.bossHp} HP`;
  return [head, shots, tail, ...(top ? [`Top ${top}% today`] : [])].join('\n');
}
