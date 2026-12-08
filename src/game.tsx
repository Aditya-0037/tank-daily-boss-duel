import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api } from './api.ts';
import { editionByNumber, editionFor } from './engine/scenarios.ts';
import type { InitResponse } from './shared/protocol.ts';
import { DailyGame } from './ui/Game.tsx';
import { Replay } from './ui/Replay.tsx';

/** Today's fight, or yesterday's champion run when the player asks to watch it. */
function App({ first }: { first: InitResponse | null }) {
  const [init, setInit] = useState(first);
  const [watching, setWatching] = useState(false);
  const today = init ? editionByNumber(init.edition) : editionFor(Date.now());
  if (watching) return <Replay edition={editionByNumber(today.number - 1)} onBack={() => setWatching(false)} />;
  return (
    <DailyGame edition={today} init={init} onWatch={() => setWatching(true)}
      onProfile={profile => setInit(current => current && { ...current, profile })} />
  );
}

createRoot(document.getElementById('root')!).render(<App first={await api.init().catch(() => null)} />);
