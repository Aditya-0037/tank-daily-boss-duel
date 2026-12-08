import type { IncomingMessage, ServerResponse } from 'node:http';
import { context, createServer, getServerPort, realtime, reddit, redis, scheduler } from '@devvit/web/server';
import { editionByNumber, editionFor } from '../engine/scenarios.ts';
import { roomAct, roomCreate, roomGet, roomJoin } from './rooms.ts';
import { attempt, board, buy, card, chooseSkin, HttpError, init, replayOf, share, type Deps, type Store } from './service.ts';

const store = redis as unknown as Store;

function deps(): Deps {
  const pinned = (context.postData as { edition?: unknown } | undefined)?.edition;
  const now = Date.now();
  return {
    store, now,
    edition: Number.isInteger(pinned) ? (pinned as number) : editionFor(now).number,
    user: context.userId ? { id: context.userId, name: context.username ?? null } : null,
    comment: async text => {
      if (!context.postId) throw new HttpError(400, 'No post to comment on');
      await reddit.submitComment({ id: context.postId, text, runAs: 'USER' });
    },
    setFlair: async (username, text) => {
      if (context.subredditName) await reddit.setUserFlair({ subredditName: context.subredditName, username, text });
    },
  };
}

/** Posts each new edition at 00:05 UTC: one cron job per install, replaced on every upgrade. */
async function scheduleDailyPost(): Promise<{ id: string }> {
  for (const job of await scheduler.listJobs()) if (job.name === 'daily-post') await scheduler.cancelJob(job.id);
  return { id: await scheduler.runJob({ name: 'daily-post', cron: '5 0 * * *' }) };
}

/** Creates today's post (once per subreddit per day) with the boss taunting from a pinned comment. */
async function createDailyPost(): Promise<string> {
  const subredditName = context.subredditName;
  if (!subredditName) throw new HttpError(400, 'No subreddit');
  const edition = editionFor(Date.now());
  const lock = `post:${subredditName}:${edition.number}`;
  const existing = await redis.get(lock);
  if (existing && existing !== 'pending') return existing;
  if ((await redis.set(lock, 'pending', { nx: true, expiration: new Date(Date.now() + 3 * 86_400_000) })) !== 'OK') {
    throw new HttpError(409, "Today's post is already being created");
  }
  const { boss, taunt } = editionByNumber(edition.number).scenario;
  let post: Awaited<ReturnType<typeof reddit.submitCustomPost>>;
  try {
    post = await reddit.submitCustomPost({
      subredditName,
      title: `Tank Daily Boss Duel #${edition.number} · ${boss}`,
      entry: 'default',
      postData: { edition: edition.number },
      textFallback: { text: `Today's boss is ${boss}. Open the post to play.` },
    });
  } catch (error) {
    await redis.del(lock);
    throw error;
  }
  await redis.set(lock, post.id, { expiration: new Date(Date.now() + 3 * 86_400_000) });
  const comment = await reddit.submitComment({ id: post.id, text: `**${boss}:** “${taunt}” Beat me while spending fewer coins than everyone else.`, runAs: 'APP' });
  await comment.distinguish(true).catch(() => undefined);
  return post.id;
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 20_000) throw new HttpError(413, 'Request too large');
  }
  try {
    return body ? JSON.parse(body) : {};
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
}

async function route(request: IncomingMessage): Promise<unknown> {
  const url = new URL(request.url ?? '/', 'http://localhost');
  const path = url.pathname;
  const method = request.method ?? 'GET';
  const room = /^\/api\/room\/([A-Z2-9]{4})(\/join|\/act)?$/.exec(path);
  if (method === 'GET' && path === '/api/card') return card(deps());
  if (method === 'GET' && path === '/api/init') return init(deps());
  if (method === 'POST' && path === '/api/attempt') return attempt(deps(), await readJson(request));
  if (method === 'GET' && path === '/api/board') return board(deps());
  if (method === 'GET' && path === '/api/replay') return replayOf(deps(), Number(url.searchParams.get('edition')));
  if (method === 'POST' && path === '/api/skin') return chooseSkin(deps(), await readJson(request));
  if (method === 'POST' && path === '/api/buy') return buy(deps(), await readJson(request));
  if (method === 'POST' && path === '/api/share') return share(deps(), await readJson(request));
  if (method === 'POST' && path === '/api/room') return roomCreate(deps());
  if (room && method === 'GET' && !room[2]) return roomGet(deps(), room[1]!);
  if (room && method === 'POST' && room[2] === '/join') return roomJoin(deps(), room[1]!);
  if (room && method === 'POST' && room[2] === '/act') {
    return roomAct(deps(), room[1]!, await readJson(request), n => realtime.send(`room_${room[1]}`, { n }));
  }
  if (method === 'POST' && path === '/internal/menu/post-today') {
    const id = await createDailyPost();
    return { navigateTo: `https://www.reddit.com/comments/${id.slice(3)}` };
  }
  if (method === 'POST' && path === '/internal/scheduler/daily-post') return { id: await createDailyPost() };
  if (method === 'POST' && path === '/internal/triggers/schedule') return scheduleDailyPost();
  throw new HttpError(404, 'Not found');
}

createServer(async (request: IncomingMessage, response: ServerResponse) => {
  response.setHeader('Content-Type', 'application/json');
  response.setHeader('Cache-Control', 'no-store');
  try {
    response.end(JSON.stringify(await route(request)));
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    if (status === 500) console.error(error);
    const message = error instanceof HttpError ? error.message : 'Something went wrong';
    response.writeHead(status).end(JSON.stringify(request.url?.startsWith('/internal/menu') ? { showToast: message } : { error: message }));
  }
}).listen(getServerPort());
