// Local playtest server: the built client plus the real game service on an in-memory store.
// Pick a player with ?user=name on the page URL (each name gets its own bank and runs),
// and an earlier edition with ?day=N.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { editionFor } from '../src/engine/scenarios.ts';
import { roomAct, roomCreate, roomGet, roomJoin } from '../src/server/rooms.ts';
import { attempt, board, buy, card, chooseSkin, HttpError, init, replayOf, share } from '../src/server/service.ts';
import { memoryStore } from './memory-store.mjs';

const root = join(process.env.DUEL_OUT_DIR ?? 'dist', 'client');
const store = memoryStore();
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.webp': 'image/webp', '.mp3': 'audio/mpeg' };

async function body(request) {
  let text = '';
  for await (const chunk of request) text += chunk;
  return text ? JSON.parse(text) : {};
}

async function api(request, path, query) {
  const page = new URL(request.headers.referer ?? 'http://x/').searchParams;
  const name = page.get('user') ?? 'player';
  const edition = Number(page.get('day')) || editionFor(Date.now()).number;
  const d = { store, now: Date.now(), edition, user: { id: `t2_${name}`, name },
    comment: async text => console.log(`[comment by u/${name}]\n${text}`), setFlair: async (u, t) => console.log(`[flair] u/${u}: ${t}`) };
  const room = /^\/api\/room\/([A-Z2-9]{4})(\/join|\/act)?$/.exec(path);
  if (path === '/api/card') return card(d);
  if (path === '/api/init') return init(d);
  if (path === '/api/attempt') return attempt(d, await body(request));
  if (path === '/api/board') return board(d);
  if (path === '/api/replay') return replayOf(d, Number(query.get('edition')));
  if (path === '/api/share') return share(d, await body(request));
  if (path === '/api/skin') return chooseSkin(d, await body(request));
  if (path === '/api/buy') return buy(d, await body(request));
  if (path === '/api/room') return roomCreate(d);
  if (room && !room[2]) return roomGet(d, room[1]);
  if (room?.[2] === '/join') return roomJoin(d, room[1]);
  if (room?.[2] === '/act') return roomAct(d, room[1], await body(request), async () => {});
  throw new HttpError(404, 'Not found');
}

async function serveApi(request, response, path, query) {
  let status = 200;
  let body;
  try {
    body = await api(request, path, query);
  } catch (error) {
    status = error.status ?? 500;
    body = { error: error.message };
  }
  response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
}

async function serveFile(response, path) {
  const file = normalize(path === '/' ? '/splash.html' : path).replace(/^(\.\.[/\\])+/, '');
  const data = await readFile(join(root, file)).catch(() => null);
  if (data) response.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' }).end(data);
  else response.writeHead(404).end();
}

const server = createServer((request, response) => {
  const { pathname, searchParams } = new URL(request.url, 'http://x');
  return pathname.startsWith('/api/') ? serveApi(request, response, pathname, searchParams) : serveFile(response, pathname);
});
server.listen(Number(process.env.PORT ?? 8787), '127.0.0.1', () => console.log(`http://127.0.0.1:${server.address().port}/`));
