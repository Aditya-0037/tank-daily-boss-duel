import { act, isAction, replayDuel } from '../engine/game.ts';
import type { Side } from '../engine/state.ts';
import type { Room, RoomView } from '../shared/protocol.ts';
import { duelFinished, HttpError, skinOf, type Deps } from './service.ts';

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TTL = 86_400_000;
const key = (code: string) => `room:${code}`;
const expiry = () => ({ expiration: new Date(Date.now() + TTL) });

export async function roomCreate(d: Deps): Promise<RoomView> {
  const user = signedIn(d);
  const host = { ...user, skin: await skinOf(d, user) };
  for (let tries = 0; tries < 8; tries++) {
    const code = Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
    const room: Room = { code, seed: Math.floor(Math.random() * 2 ** 31), host, guest: null, actions: [] };
    if ((await d.store.set(key(code), JSON.stringify(room), { nx: true, ...expiry() })) === 'OK') return view(d, room);
  }
  throw new HttpError(503, 'Could not create a room, try again');
}

export async function roomGet(d: Deps, code: string): Promise<RoomView> {
  return view(d, await load(d, code));
}

export async function roomJoin(d: Deps, code: string): Promise<RoomView> {
  const user = signedIn(d);
  const room = await load(d, code);
  if (room.host.id === user.id || room.guest?.id === user.id) return view(d, room);
  if (room.guest) throw new HttpError(409, 'This room is full');
  room.guest = { ...user, skin: await skinOf(d, user) };
  await d.store.set(key(code), JSON.stringify(room), expiry());
  return view(d, room);
}

export async function roomAct(d: Deps, code: string, body: unknown, notify: (n: number) => Promise<unknown>): Promise<RoomView> {
  signedIn(d);
  const { index, action } = (body ?? {}) as { index?: unknown; action?: unknown };
  const room = await load(d, code);
  const side = sideOf(d, room);
  if (!room.guest) throw new HttpError(409, 'Waiting for your friend to join');
  if (side === null) throw new HttpError(403, 'You are not in this duel');
  if (index !== room.actions.length || !isAction(action)) throw new HttpError(409, 'The duel moved on, refresh');
  const game = replayDuel(room.seed, room.actions);
  if (game.outcome || game.turn !== side) throw new HttpError(409, 'Not your turn');
  try {
    act(game, side, action);
  } catch {
    throw new HttpError(400, 'Invalid move');
  }
  room.actions.push(action);
  await d.store.set(key(code), JSON.stringify(room), expiry());
  if (game.outcome) for (const player of [room.host, room.guest]) await duelFinished({ ...d, user: player });
  await notify(room.actions.length).catch(() => undefined);
  return view(d, room);
}

async function load(d: Deps, code: string): Promise<Room> {
  const raw = await d.store.get(key(code));
  if (!raw) throw new HttpError(404, 'No room with that code');
  return JSON.parse(raw) as Room;
}

function sideOf(d: Deps, room: Room): Side | null {
  if (d.user?.id === room.host.id) return 0;
  return d.user && d.user.id === room.guest?.id ? 1 : null;
}

function view(d: Deps, room: Room): RoomView {
  return { ...room, you: sideOf(d, room) };
}

function signedIn(d: Deps) {
  if (!d.user) throw new HttpError(401, 'Log in to play a friend');
  return d.user;
}
