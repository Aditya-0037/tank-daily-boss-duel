import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { driveRange } from '../engine/game.ts';
import { MOVE } from '../engine/rules.ts';
import type { Game, Side } from '../engine/state.ts';
import { push, settle, stopsAt, type Motion } from '../render/motion.ts';
import type { Arena } from '../render/view.ts';
import { buzz, sound } from '../sound.ts';

export type Throttle = -1 | 0 | 1;

interface Driver {
  /** Hold the throttle one way, or let go with 0. */
  press(dir: Throttle): void;
  /** Lets go if needed and resolves with the move once the tank has come to rest. */
  park(): Promise<number>;
  /** Starts a turn from where the tank stands, with nothing driven yet. */
  reset(): void;
}

interface State extends Motion { origin: number; left: number; right: number; dir: Throttle; target: number | null; bumped: boolean; raf: number; last: number }

/**
 * Press and hold to drive. The tank picks up speed while you hold, coasts to a stop when you let go and always
 * rests on a whole world unit: that distance is the move the engine replays, so where it stops is where it plays from.
 * `gauge` gets the share of a turn's driving used, for the fuel bar, without a React render every frame.
 */
export function useDrive(arena: RefObject<Arena | null>, game: RefObject<Game>, side: Side, onMove: (move: number) => void, gauge: RefObject<HTMLElement | null>): Driver {
  const state = useRef<State>({ origin: 0, left: 0, right: 0, d: 0, v: 0, dir: 0, target: null, bumped: false, raf: 0, last: 0 });
  const moved = useRef(onMove);
  moved.current = onMove;
  const waiting = useRef<((move: number) => void)[]>([]);

  const frame = useCallback((now: number) => {
    const s = state.current;
    const dt = Math.min(0.05, (now - (s.last || now)) / 1000);
    s.last = now;
    let resting = false;
    if (s.dir) {
      push(s, s.dir, dt);
      const end = s.dir > 0 ? s.right : -s.left;
      if (s.d * s.dir >= end * s.dir) {
        s.d = end;
        s.v = 0;
        if (!s.bumped) {
          s.bumped = true;
          sound.bump();
          buzz(18);
        }
      }
    } else {
      resting = settle(s, s.target ?? Math.round(s.d), dt);
    }
    arena.current?.steer(side, s.origin + s.d, s.dir !== 0);
    gauge.current?.style.setProperty('--used', String(Math.abs(s.d) / (MOVE.cell * MOVE.cells)));
    if (!resting) {
      s.raf = requestAnimationFrame(frame);
      return;
    }
    s.raf = 0;
    s.last = 0;
    moved.current(s.d);
    for (const done of waiting.current.splice(0)) done(s.d);
  }, [arena, gauge, side]);

  const press = useCallback((dir: Throttle) => {
    const s = state.current;
    if (dir === s.dir) return;
    s.dir = dir;
    s.bumped = false;
    s.target = dir ? null : Math.min(s.right, Math.max(-s.left, Math.round(stopsAt(s))));
    if (dir) buzz(8);
    if (!s.raf) s.raf = requestAnimationFrame(frame);
  }, [frame]);

  const park = useCallback(() => new Promise<number>(resolve => {
    const s = state.current;
    if (!s.raf) return resolve(s.d);
    waiting.current.push(resolve);
    press(0);
  }), [press]);

  const reset = useCallback(() => {
    const s = state.current;
    const g = game.current;
    cancelAnimationFrame(s.raf);
    for (const done of waiting.current.splice(0)) done(Math.round(s.d));
    Object.assign(s, { origin: g.tanks[side].x, left: driveRange(g, side, -1), right: driveRange(g, side, 1), d: 0, v: 0, dir: 0, target: null, raf: 0, last: 0 });
    gauge.current?.style.setProperty('--used', '0');
  }, [game, gauge, side]);

  useEffect(() => () => cancelAnimationFrame(state.current.raf), []);
  return { press, park, reset };
}
