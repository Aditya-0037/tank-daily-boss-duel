import type { Medal, Summary, Bench } from '../engine/score.ts';
import type { Action, Side } from '../engine/state.ts';
import type { SkinId } from './skins.ts';

export interface TaskState { id: string; text: string; reward: number; done: boolean }

/** What today's first visit paid: the login reward, any streak milestone bonus, and Streak Shields used up to keep the streak. */
export interface Visit { loginReward: number; streakBonus: number; shielded: number }

export interface Profile extends Visit {
  name: string | null;
  bank: number;
  streak: number;
  /** Streak Shields held. */
  shields: number;
  tasks: TaskState[];
  best: Summary | null;
  /** The tank the player drives, the ones they own, and any earned by this request. */
  skin: SkinId;
  skins: SkinId[];
  fresh: SkinId[];
}

export interface InitResponse {
  edition: number;
  bench: Bench;
  profile: Profile;
  today: { players: number; winners: number };
  yesterday: { ace: string; spent: number } | null;
}

export interface CardResponse {
  edition: number;
  date: string;
  boss: string;
  taunt: string;
  players: number;
  winners: number;
  yesterday: { ace: string; spent: number } | null;
  streak: number;
}

export interface AttemptRequest { edition: number; actions: Action[]; reserve: number }

export interface AttemptResponse {
  summary: Summary;
  medal: Medal | null;
  improved: boolean;
  rank: number;
  total: number;
  /** Percentile of today's board, or 0 while too few have played for it to mean much. */
  top: number;
  /** Which attempt today this run was. */
  tries: number;
  earned: number;
  profile: Profile;
}

export interface BoardRow { rank: number; name: string; spent: number; hp: number; win: boolean }

/** The winning run at the top of a finished day's board, to watch move by move. */
export interface ReplayResponse { edition: number; name: string; skin: SkinId; spent: number; actions: Action[]; reserve: number }

export interface BoardResponse { rows: BoardRow[]; me: BoardRow | null; histogram: number[] }

export interface Player { id: string; name: string | null; skin?: SkinId }

export interface Room {
  code: string;
  seed: number;
  host: Player;
  guest: Player | null;
  actions: Action[];
}

/** A room as one player sees it: `you` is their side, or null for onlookers. */
export interface RoomView extends Room { you: Side | null }
