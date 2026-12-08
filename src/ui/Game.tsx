import { useCallback, useRef, useState } from 'react';
import { api } from '../api.ts';
import { preview } from '../engine/flight.ts';
import { affordable, play, start, type Mark } from '../engine/game.ts';
import type { Edition } from '../engine/scenarios.ts';
import { medalFor, shareText, summarize } from '../engine/score.ts';
import { createGame, type Action, type Game } from '../engine/state.ts';
import type { BoardResponse, InitResponse, Profile } from '../shared/protocol.ts';
import type { ShopItem, SkinId } from '../shared/skins.ts';
import { sound } from '../sound.ts';
import { AimPad } from './Aim.tsx';
import { Dock } from './Dock.tsx';
import { EdgeMarker, IntentBadge, MiniMap, SoundToggle, TopBar } from './Hud.tsx';
import { store, stored, useAim, useArena, useFeedback, useKeys } from './hooks.ts';
import { Board, Briefing, Coach, Garage, Popups, Result, type ResultInfo } from './Panels.tsx';

type Phase = 'briefing' | 'aim' | 'busy' | 'result';
const TIPS = 3;

/** Today's boss fight: announce, aim, resolve, repeat, then rank the run on the server. */
export function DailyGame({ edition, init, onWatch, onProfile }: {
  edition: Edition; init: InitResponse | null; onWatch(): void; onProfile(profile: Profile): void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useRef<Game>(newGame(edition, init?.profile.bank ?? 0));
  const marks = useRef<Mark[]>([]);
  const actions = useRef<Action[]>([]);
  const { arena, avatars, ready, dress } = useArena(canvas, game, 0, [init?.profile.skin ?? 'blue', 'blue']);
  const { popups, banner, cue, shown, hold, release } = useFeedback(arena, game);
  const gauge = useRef<HTMLDivElement>(null);
  const { aim, change, pick, reset, press, park } = useAim(arena, game, 0, gauge);
  const [phase, setPhase] = useState<Phase>('briefing');
  const [result, setResult] = useState<ResultInfo | null>(null);
  const [profile, setProfile] = useState<Profile | null>(init?.profile ?? null);
  const [board, setBoard] = useState<BoardResponse | null>(null);
  const [showBoard, setShowBoard] = useState(false);
  const [shared, setShared] = useState(false);
  const [coach, setCoach] = useState(stored('duel-coach', '') === 'done' ? TIPS : 0);
  const [releaseToFire, setReleaseToFire] = useState(stored('duel-release', '1') === '1');
  const [warning, setWarning] = useState<number[] | undefined>();
  const [peeking, setPeeking] = useState(false);
  const [garage, setGarage] = useState(false);

  const pickSkin = useCallback((skin: SkinId) => {
    if (!profile || skin === profile.skin) return;
    const before = profile.skin;
    const next = { ...profile, skin };
    setProfile(next);
    onProfile(next);
    dress(0, skin);
    sound.select();
    api.skin(skin).catch(() => {
      setProfile(p => p && { ...p, skin: before });
      dress(0, before);
    });
  }, [dress, onProfile, profile]);

  /** Buys a tank (and drives it straight away) or a Streak Shield; the server's answer is the new profile. */
  const buy = useCallback(async (item: ShopItem) => {
    const next = await api.buy(item);
    setProfile(next);
    onProfile(next);
    if (item !== 'shield') dress(0, item);
    sound.buy();
  }, [dress, onProfile]);

  /** Closing the garage marks any new tanks as seen. */
  const closeGarage = useCallback(() => {
    setGarage(false);
    setProfile(p => p && { ...p, fresh: [] });
  }, []);

  /** Camera visit to the boss's warning; on short landscape screens the controls step aside meanwhile. */
  const peek = useCallback(async () => {
    setPeeking(true);
    await arena.current?.scout();
    setPeeking(false);
  }, [arena]);

  const beginTurn = useCallback(async () => {
    const a = arena.current;
    const g = game.current;
    if (!a || !g.intent) return;
    const path = preview(g, 1, g.intent.angle, g.intent.power, g.scenario.preview);
    a.telegraph(g.intent, path);
    sound.warn();
    setWarning(path);
    await peek();
    reset();
    setPhase('aim');
  }, [arena, peek, reset]);

  const fight = useCallback(async () => {
    const a = arena.current;
    if (!a) return;
    sound.unlock();
    sound.scene('battle');
    const g = newGame(edition, profile?.bank ?? 0);
    game.current = g;
    marks.current = [];
    actions.current = [];
    setResult(null);
    setShared(false);
    setPhase('busy');
    a.show(g);
    a.focusTurn();
    hold();
    await a.play(start(g), g, cue);
    release();
    await beginTurn();
  }, [arena, beginTurn, cue, edition, hold, profile, release]);

  const finish = useCallback(async () => {
    const g = game.current;
    const summary = summarize(g, marks.current);
    setResult({ summary, medal: init ? medalFor(summary, init.bench) : summary.win ? 'bronze' : null, offline: !init });
    setPhase('result');
    sound.scene('result');
    if (!init) return;
    try {
      const purse = g.purses[0]!;
      const r = await api.attempt({ edition: edition.number, actions: actions.current, reserve: purse.reserve + purse.reserveUsed });
      setResult({ summary: r.summary, medal: r.medal, rank: r.rank, total: r.total, top: r.top, tries: r.tries, earned: r.earned, improved: r.improved });
      setProfile(r.profile);
      onProfile(r.profile);
      if (r.earned) sound.reward();
    } catch {
      setResult(prev => prev && { ...prev, offline: true });
    }
  }, [edition, init, onProfile]);

  const commit = useCallback(async (action: Action) => {
    const a = arena.current;
    const g = game.current;
    if (!a || phase !== 'aim') return;
    setPhase('busy');
    setWarning(undefined);
    a.clearAim();
    hold();
    const spent = g.purses[0]!.spent;
    const events = play(g, action, marks.current);
    if (g.purses[0]!.spent > spent) sound.coin();
    actions.current.push(action);
    await a.play(events, g, cue);
    release();
    if (g.outcome) await finish();
    else await beginTurn();
  }, [arena, beginTurn, cue, finish, hold, phase, release]);

  const fire = useCallback(async () => {
    if (!affordable(game.current, 0, aim.item)) return;
    const move = await park();
    if (aim.item === 'shield') commit({ kind: 'shield', move });
    else commit({ kind: 'fire', move, weapon: aim.item, angle: aim.angle, power: aim.power });
  }, [aim, commit, park]);

  const moveOnly = useCallback(async () => commit({ kind: 'skip', move: await park() }), [commit, park]);

  useKeys(phase === 'aim', aim, change, pick, press, fire);

  const openBoard = useCallback(async () => {
    setShowBoard(true);
    if (init) setBoard(await api.board().catch(() => null));
  }, [init]);

  const share = useCallback(async () => {
    if (!result) return;
    setShared(await api.share(shareText(edition, result.summary, result.medal, result.top, result.tries)).then(() => true, () => false));
  }, [edition, result]);

  const nextTip = () => {
    setCoach(coach + 1);
    if (coach + 1 >= TIPS) store('duel-coach', 'done');
  };

  const g = game.current;
  const playing = phase === 'aim' || phase === 'busy';
  return (
    <div className={`game${peeking ? ' peeking' : ''}`}>
      <canvas ref={canvas} className="arena" />
      {playing && (
        <AimPad enabled={phase === 'aim' && aim.item !== 'shield'} onAim={change} onRelease={() => releaseToFire && fire()}
          onPull={() => arena.current?.overview()} onLetGo={() => arena.current?.focusTurn()} />
      )}
      <div className="ui">
        <TopBar game={g} shown={shown} avatars={avatars} names={[profile?.name ? `u/${profile.name}` : 'You', g.scenario.boss]} />
        {playing && <MiniMap game={g} arena={arena.current} warning={warning} />}
        {playing && <IntentBadge game={g} onPeek={peek} />}
        {playing && <EdgeMarker game={g} arena={arena.current} name={g.scenario.boss} avatar={avatars[1]} onPeek={peek} />}
        <Popups popups={popups} banner={banner} />
        {playing && (
          <Dock game={g} side={0} item={aim.item} move={aim.move} gauge={gauge} enabled={phase === 'aim'} releaseToFire={releaseToFire}
            onItem={pick} onDrive={press} onFire={fire} onMoveOnly={moveOnly} />
        )}
        {playing && (
          <button type="button" className="toggle" onClick={() => {
            store('duel-release', releaseToFire ? '0' : '1');
            setReleaseToFire(!releaseToFire);
          }}>Release to fire: {releaseToFire ? 'ON' : 'OFF'}</button>
        )}
        {playing && <SoundToggle />}
        {phase === 'aim' && coach < TIPS && <Coach step={coach} onNext={nextTip} />}
      </div>
      {phase === 'briefing' && (
        <Briefing edition={edition} avatar={avatars[1]} profile={profile} bench={init?.bench ?? null} yesterday={init?.yesterday ?? null}
          ready={ready} onFight={fight} onHelp={() => setCoach(0)} onBoard={openBoard} onGarage={() => setGarage(true)}
          onWatch={() => {
            sound.unlock();
            onWatch();
          }} />
      )}
      {phase === 'result' && result && (
        <Result info={result} profile={profile} shared={shared} onShare={share} onRetry={fight} onBoard={openBoard} onGarage={() => setGarage(true)} />
      )}
      {showBoard && <Board board={board} onClose={() => setShowBoard(false)} />}
      {garage && profile && <Garage profile={profile} preview={skin => arena.current?.preview(skin) ?? ''} onPick={pickSkin} onBuy={buy} onClose={closeGarage} />}
    </div>
  );
}

function newGame(edition: Edition, bank: number): Game {
  return createGame(edition.scenario, edition.seed, 'boss', bank);
}
