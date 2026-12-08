import { useCallback, useEffect, useRef, useState } from 'react';
import { connectRealtime, disconnectRealtime } from '@devvit/web/client';
import { act, affordable, replayDuel } from '../engine/game.ts';
import type { Action, Game, Side } from '../engine/state.ts';
import type { RoomView } from '../shared/protocol.ts';
import { sound } from '../sound.ts';
import { AimPad } from './Aim.tsx';
import { Dock } from './Dock.tsx';
import { EdgeMarker, MiniMap, SoundToggle, TopBar } from './Hud.tsx';
import { stored, useAim, useArena, useFeedback, useKeys } from './hooks.ts';
import { Popups } from './Panels.tsx';

const POLL_MS = 2500;
const REASON = { destroyed: 'Knocked out', sank: 'Sunk in the swamp', fell: 'Off the bridge', broke: 'Out of coins', time: 'Out of rounds: most health wins' };

async function call(path: string, body?: unknown): Promise<RoomView> {
  const response = await fetch(path, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await response.json() as RoomView & { error?: string };
  if (!response.ok) throw new Error(data.error ?? 'Something went wrong');
  return data;
}

/** Create or join a room; the duel starts once both players are in. */
export function FriendLobby() {
  const [room, setRoom] = useState<RoomView | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const run = (task: Promise<RoomView>) => task.then(setRoom, (e: Error) => setError(e.message));
  if (room?.guest) return <FriendDuel room={room} onLeave={() => setRoom(null)} />;
  return (
    <div className="sheet lobby">
      <div className="card">
        <h2 className="stroke">Play a Friend</h2>
        {room ? <WaitingRoom room={room} onReady={setRoom} /> : (
          <>
            <p className="muted">Same arena and free kit, 1,000 coins each. Knock your friend out, sink them, or drop them off the bridge.</p>
            <button type="button" className="cta" onClick={() => run(call('/api/room', {}))}>CREATE A ROOM</button>
            <div className="join">
              <input value={code} maxLength={4} placeholder="CODE" aria-label="Room code"
                onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z2-9]/g, ''))} />
              <button type="button" className="btn2" disabled={code.length !== 4} onClick={() => run(call(`/api/room/${code}/join`, {}))}>JOIN</button>
            </div>
          </>
        )}
        {error && <p className="error">{error}</p>}
      </div>
    </div>
  );
}

function WaitingRoom({ room, onReady }: { room: RoomView; onReady(room: RoomView): void }) {
  useRoomSync(room.code, useCallback(async () => {
    const latest = await call(`/api/room/${room.code}`);
    if (latest.guest) onReady(latest);
  }, [onReady, room.code]));
  return (
    <>
      <p className="muted">Ask your friend to open this post, tap <b>Play a Friend</b> and join with:</p>
      <div className="code stroke">{room.code}</div>
      <p className="muted">Waiting for them…</p>
    </>
  );
}

function FriendDuel({ room, onLeave }: { room: RoomView; onLeave(): void }) {
  const side: Side = room.you ?? 0;
  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useRef<Game>(replayDuel(room.seed, room.actions));
  const applied = useRef(room.actions.length);
  const busy = useRef(false);
  const { arena, avatars, ready } = useArena(canvas, game, side, [room.host.skin ?? 'blue', room.guest?.skin ?? 'blue']);
  const { popups, banner, cue, shown, hold, release } = useFeedback(arena, game, side);
  const gauge = useRef<HTMLDivElement>(null);
  const { aim, change, pick, reset, press, park } = useAim(arena, game, side, gauge);
  const [error, setError] = useState('');
  const releaseToFire = stored('duel-release', '1') === '1';
  const g = game.current;
  const myTurn = room.you !== null && !g.outcome && g.turn === side;

  /** Animates any moves we have not shown yet, in order. */
  const catchUp = useCallback(async (latest: RoomView) => {
    const a = arena.current;
    if (!a || busy.current) return;
    busy.current = true;
    while (applied.current < latest.actions.length) {
      hold();
      const events = act(game.current, game.current.turn, latest.actions[applied.current]!);
      applied.current++;
      await a.play(events, game.current, cue);
      release();
    }
    busy.current = false;
    if (!game.current.outcome && game.current.turn === side) reset();
  }, [arena, cue, hold, release, reset, side]);

  useRoomSync(room.code, useCallback(async () => {
    if (!busy.current) await catchUp(await call(`/api/room/${room.code}`));
  }, [catchUp, room.code]));

  useEffect(() => {
    if (ready && myTurn) reset();
  }, [ready, myTurn, reset]);

  const send = useCallback(async (action: Action) => {
    if (!myTurn || busy.current) return;
    sound.unlock();
    sound.scene('battle');
    arena.current?.clearAim();
    try {
      await catchUp(await call(`/api/room/${room.code}/act`, { index: applied.current, action }));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [arena, catchUp, myTurn, room.code]);

  const fire = useCallback(async () => {
    if (!affordable(game.current, side, aim.item)) return;
    const move = await park();
    if (aim.item === 'shield') send({ kind: 'shield', move });
    else send({ kind: 'fire', move, weapon: aim.item, angle: aim.angle, power: aim.power });
  }, [aim, park, send, side]);

  const moveOnly = useCallback(async () => send({ kind: 'skip', move: await park() }), [park, send]);

  useKeys(myTurn, aim, change, pick, press, fire);
  const names: [string, string] = [`u/${room.host.name ?? 'host'}`, `u/${room.guest?.name ?? 'guest'}`];
  const rival = names[side === 0 ? 1 : 0];
  const outcome = g.outcome;
  return (
    <div className="game">
      <canvas ref={canvas} className="arena" />
      <AimPad enabled={myTurn && aim.item !== 'shield'} onAim={change} onRelease={() => releaseToFire && fire()}
        onPull={() => arena.current?.overview()} onLetGo={() => arena.current?.focusTurn()} />
      <div className="ui">
        <TopBar game={g} shown={shown} avatars={avatars} names={names} side={side} />
        <MiniMap game={g} arena={arena.current} />
        <EdgeMarker game={g} arena={arena.current} name={rival} avatar={avatars[side === 0 ? 1 : 0]} side={side} />
        <Popups popups={popups} banner={banner} />
        <SoundToggle />
        {!outcome && !myTurn && <div className="waiting">{room.you === null ? 'Watching the duel' : `Waiting for ${rival}…`}</div>}
        {!outcome && room.you !== null && (
          <Dock game={g} side={side} item={aim.item} move={aim.move} gauge={gauge} enabled={myTurn} releaseToFire={releaseToFire}
            onItem={pick} onDrive={press} onFire={fire} onMoveOnly={moveOnly} />
        )}
        {error && <button type="button" className="error toast" onClick={() => setError('')}>{error}</button>}
      </div>
      {outcome && (
        <div className="sheet result">
          <div className={`card${outcome.winner === side ? ' win' : ' lose'}`}>
            <div className="ribbon stroke">{outcome.winner === null ? 'DRAW' : outcome.winner === side ? 'YOU WIN!' : 'YOU LOST'}</div>
            <p className="muted">{outcome.reason === 'time' ? REASON.time : `${outcome.winner === side ? rival : 'You'} · ${REASON[outcome.reason]}`}</p>
            <button type="button" className="cta" onClick={onLeave}>NEW DUEL</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Refreshes on every realtime ping and every few seconds, whichever comes first. */
function useRoomSync(code: string, refresh: () => Promise<void>) {
  useEffect(() => {
    const channel = `room_${code}`;
    const tick = () => void refresh().catch(() => undefined);
    try {
      connectRealtime({ channel, onMessage: tick });
    } catch { /* Outside Reddit there is no realtime; polling keeps the duel moving. */ }
    const id = setInterval(tick, POLL_MS);
    tick();
    return () => {
      clearInterval(id);
      try { disconnectRealtime(channel); } catch { /* Never connected. */ }
    };
  }, [code, refresh]);
}
