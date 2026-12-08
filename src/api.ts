import type { AttemptRequest, AttemptResponse, BoardResponse, InitResponse, Profile, ReplayResponse } from './shared/protocol.ts';
import type { ShopItem, SkinId } from './shared/skins.ts';

async function call<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, body === undefined ? undefined : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json() as Promise<T>;
}

export const api = {
  init: () => call<InitResponse>('/api/init'),
  attempt: (request: AttemptRequest) => call<AttemptResponse>('/api/attempt', request),
  board: () => call<BoardResponse>('/api/board'),
  share: (text: string) => call<{ ok: boolean }>('/api/share', { text }),
  replay: (edition: number) => call<ReplayResponse>(`/api/replay?edition=${edition}`),
  skin: (skin: SkinId) => call<{ skin: SkinId }>('/api/skin', { skin }),
  buy: (item: ShopItem) => call<Profile>('/api/buy', { item }),
};
