import { useEffect, useRef, useState } from 'react';
import { api } from '../api.ts';
import { preview } from '../engine/flight.ts';
import { play, start, trial } from '../engine/game.ts';
import type { Edition } from '../engine/scenarios.ts';
import { createGame, type Game } from '../engine/state.ts';
import { sound } from '../sound.ts';
import type { ReplayResponse } from '../shared/protocol.ts';
import { IntentBadge, TopBar } from './Hud.tsx';
import { useArena, useFeedback } from './hooks.ts';
import { Coin } from './icons.tsx';
import { Popups } from './Panels.tsx';

const AIM_PAUSE = 700;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Plays back the winning run at the top of an earlier day's board, shot by shot. */
export function Replay({ edition, onBack }: { edition: Edition; onBack(): void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useRef<Game>(createGame(edition.scenario, edition.seed));
  const { arena, avatars, ready, dress } = useArena(canvas, game);
  const { popups, banner, cue, shown, hold, release } = useFeedback(arena, game);
  const [run, setRun] = useState<ReplayResponse | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    api.replay(edition.number).then(setRun, () => setError('Nobody beat that boss, so there is nothing to watch.'));
  }, [edition]);

  useEffect(() => {
    const a = arena.current;
    if (!ready || !run || !a) return;
    let stopped = false;
    const watch = async () => {
      sound.scene('battle');
      const g = createGame(edition.scenario, edition.seed, 'boss', run.reserve);
      game.current = g;
      dress(0, run.skin);
      a.show(g);
      hold();
      await a.play(start(g), g, cue);
      release();
      for (const action of run.actions) {
        if (stopped || !g.intent) return;
        a.telegraph(g.intent, preview(g, 1, g.intent.angle, g.intent.power, g.scenario.preview));
        await a.scout();
        if (action.kind === 'fire') {
          const moved = action.move ? trial(g, { kind: 'skip', move: action.move }) : g;
          await a.drive(0, moved.tanks[0].x);
          a.aim(0, action.angle, action.power, preview(moved, 0, action.angle, action.power));
          await wait(AIM_PAUSE);
        }
        hold();
        const events = play(g, action);
        await a.play(events, g, cue);
        release();
      }
      if (!stopped) setDone(true);
    };
    watch().catch(() => setError('This replay was recorded on an older version of the game.'));
    return () => {
      stopped = true;
    };
  }, [arena, cue, dress, edition, hold, ready, release, run]);

  const g = game.current;
  return (
    <div className="game">
      <canvas ref={canvas} className="arena" />
      <div className="ui">
        <TopBar game={g} shown={shown} avatars={avatars} names={[run ? `u/${run.name}` : 'Champion', g.scenario.boss]} />
        <div className="replaytag">REPLAY · DAY {edition.number}</div>
        {!done && <IntentBadge game={g} onPeek={() => arena.current?.scout()} />}
        <Popups popups={popups} banner={banner} />
        <button type="button" className="btn2 back" onClick={onBack}>BACK TO TODAY</button>
      </div>
      {(done || error) && (
        <div className="sheet result">
          <div className="card win">
            <div className="ribbon stroke">{error ? 'NO REPLAY' : 'CHAMPION'}</div>
            {run && !error ? (
              <>
                <div className="score stroke"><small>COINS SPENT</small><Coin size={34} />{run.spent}</div>
                <p className="muted">u/{run.name} beat {edition.scenario.boss} on day {edition.number}.</p>
              </>
            ) : <p className="muted">{error}</p>}
            <button type="button" className="cta" onClick={onBack}>BACK TO TODAY'S BOSS</button>
          </div>
        </div>
      )}
    </div>
  );
}
