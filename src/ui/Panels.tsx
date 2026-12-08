import { useState } from 'react';
import type { Edition } from '../engine/scenarios.ts';
import { MEDAL_NAMES, type Bench, type Medal, type Summary } from '../engine/score.ts';
import type { BoardResponse, InitResponse, Profile } from '../shared/protocol.ts';
import { SHIELD, SKINS, skinName, type ShopItem, type SkinId } from '../shared/skins.ts';
import { ITEMS } from './Dock.tsx';
import { Coin, ItemIcon } from './icons.tsx';

const LEVEL = ['Easy', 'Steady', 'Tricky', 'Tough', 'Sneaky', 'Hardest', 'Big boss'];
const WEEKDAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function Briefing({ edition, avatar, profile, bench, yesterday, ready, onFight, onHelp, onBoard, onWatch, onGarage }: {
  edition: Edition; avatar: string; profile: Profile | null; bench: Bench | null; yesterday: InitResponse['yesterday']; ready: boolean;
  onFight(): void; onHelp(): void; onBoard(): void; onWatch(): void; onGarage(): void;
}) {
  const s = edition.scenario;
  const day = (new Date(edition.date + 'T00:00:00Z').getUTCDay() + 6) % 7;
  return (
    <div className="sheet briefing">
      <div className="card">
        <button type="button" className="help" aria-label="How to play" onClick={onHelp}>?</button>
        <div className="bosshead">
          <img src={avatar} alt="" />
          <div>
            <small>{WEEKDAY[day]} · {LEVEL[day]} · #{edition.number}</small>
            <h2 className="stroke">{s.boss}</h2>
            <p>“{s.taunt}”</p>
          </div>
        </div>
        <div className="kit">
          <small>TODAY'S FREE KIT</small>
          <div className="kitrow">
            {ITEMS.filter(i => s.kit[i] > 0).map(i => <span key={i} className="kititem"><ItemIcon item={i} /><b>×{s.kit[i]}</b></span>)}
            <span className="kititem fuel"><b>{s.fuel}</b><small>fuel</small></span>
          </div>
          <p className="rule">Then every shot costs coins from your <Coin /> 1,000 chest. <b>Win spending the least.</b></p>
          {bench && <p className="par">Par <Coin /> {bench.par} · Our bot spent <Coin /> {bench.bot}</p>}
        </div>
        {profile && (
          <div className="tasks">
            <small>DAILY TASKS · BANK <Coin /> {profile.bank}</small>
            {profile.tasks.map(t => (
              <div key={t.id} className={`task${t.done ? ' done' : ''}`}><span>{t.done ? '✓' : '○'}</span>{t.text}<b>+{t.reward}</b></div>
            ))}
          </div>
        )}
        {!!profile?.loginReward && <div className="earned">Daily login +{profile.loginReward} <Coin /> · {profile.streak}-day streak</div>}
        {!!profile?.streakBonus && <div className="earned">🎉 {profile.streak}-day streak bonus +{profile.streakBonus} <Coin /></div>}
        {!!profile?.shielded && <div className="earned">🛡️ A Streak Shield kept your streak alive</div>}
        {!!profile?.fresh.length && <div className="earned">New tank unlocked: <b>{profile.fresh.map(skinName).join(', ')}</b></div>}
        {yesterday && (
          <button type="button" className="ace" onClick={onWatch}>
            <span>Yesterday's champion <b>u/{yesterday.ace}</b> · <Coin /> {yesterday.spent}</span><b>WATCH ▶</b>
          </button>
        )}
        <button type="button" className="cta" onClick={onFight} disabled={!ready}>{ready ? 'FIGHT!' : 'LOADING…'}</button>
        <div className="row2">
          {profile?.name ? (
            <button type="button" className={`btn2${profile.fresh.length || affordable(profile) ? ' dot' : ''}`} onClick={onGarage}>GARAGE</button>
          ) : <button type="button" className="btn2" onClick={onHelp}>HOW TO PLAY</button>}
          <button type="button" className="btn2" onClick={onBoard}>LEADERBOARD</button>
        </div>
      </div>
    </div>
  );
}

export interface ResultInfo {
  summary: Summary;
  medal: Medal | null;
  rank?: number;
  total?: number;
  top?: number;
  tries?: number;
  earned?: number;
  improved?: boolean;
  offline?: boolean;
}

export function Result({ info, profile, onShare, onRetry, onBoard, onGarage, shared }: {
  info: ResultInfo; profile: Profile | null; shared: boolean;
  onShare(): void; onRetry(): void; onBoard(): void; onGarage(): void;
}) {
  const s = info.summary;
  return (
    <div className="sheet result">
      <div className={`card${s.win ? ' win' : ' lose'}`}>
        <div className="ribbon stroke">{s.win ? 'VICTORY!' : 'DEFEATED'}</div>
        {s.win ? (
          <div className="score stroke"><small>COINS SPENT</small><Coin size={34} />{s.spent}</div>
        ) : (
          <div className="score stroke"><small>BOSS HP LEFT</small>{s.bossHp}</div>
        )}
        {info.medal && <div className={`medal ${info.medal}`}>{MEDAL_NAMES[info.medal]}</div>}
        <div className="rank">
          {info.offline ? 'Offline practice run' : info.rank === undefined ? 'Checking the leaderboard…'
            : `#${info.rank} of ${info.total}${info.top ? ` · Top ${info.top}%` : ''}${info.improved === false ? ' · best run kept' : ''}`}
        </div>
        <div className="stats">
          <div className="stat"><b>{s.rounds}</b><small>ROUNDS</small></div>
          <div className="stat"><b>{s.hp}</b><small>HP LEFT</small></div>
          <div className="stat"><b>{s.stats.hits}</b><small>HITS</small></div>
        </div>
        {!!info.earned && <div className="earned">+{info.earned} <Coin /> to your bank{profile ? ` · ${profile.bank} total` : ''}</div>}
        {!!profile?.fresh.length && (
          <button type="button" className="ace" onClick={onGarage}>
            <span>New tank: <b>{profile.fresh.map(skinName).join(', ')}</b></span><b>GARAGE ▶</b>
          </button>
        )}
        {profile && profile.streak > 1 && <div className="streak"><span className="f">🔥 {profile.streak}</span> DAY STREAK</div>}
        <button type="button" className="cta" onClick={onShare} disabled={shared || info.offline}>{shared ? 'SHARED ✓' : 'SHARE TO COMMENTS'}</button>
        <div className="row2">
          <button type="button" className="btn2" onClick={onRetry}>RETRY</button>
          <button type="button" className="btn2" onClick={onBoard}>LEADERBOARD</button>
        </div>
      </div>
    </div>
  );
}

export function Board({ board, onClose }: { board: BoardResponse | null; onClose(): void }) {
  const peak = Math.max(1, ...(board?.histogram ?? [1]));
  return (
    <div className="sheet board" onClick={onClose}>
      <div className="card" onClick={e => e.stopPropagation()}>
        <h2 className="stroke">Today's leaderboard</h2>
        {!board ? <p className="muted">Loading…</p> : (
          <>
            <div className="lb">
              {board.rows.map(r => <Row key={r.rank} row={r} me={board.me?.rank === r.rank} />)}
              {board.me && !board.rows.some(r => r.rank === board.me!.rank) && <Row row={board.me} me />}
              {!board.rows.length && <p className="muted">No one has beaten the boss yet. Be first!</p>}
            </div>
            {board.histogram.some(Boolean) && (
              <div className="histo" aria-label="Coins spent by winners">
                {board.histogram.map((n, i) => <i key={i} style={{ height: `${(n / peak) * 100}%` }} />)}
                <small>fewer coins ← winners → more coins</small>
              </div>
            )}
          </>
        )}
        <button type="button" className="btn2" onClick={onClose}>CLOSE</button>
      </div>
    </div>
  );
}

function Row({ row, me }: { row: BoardResponse['rows'][number]; me: boolean }) {
  return (
    <div className={`lr${me ? ' me' : ''}`}>
      <span className="n">{row.rank}</span><b>{row.name}</b>
      <span className="s">{row.win ? <><Coin />{row.spent}</> : 'lost'}</span>
    </div>
  );
}

const TIPS = [
  <>Pull back anywhere to aim · <b>let go to fire</b><br /><small>Dots show the first part of the path, without wind</small></>,
  <>The <b>red dots</b> are the boss's next shot<br /><small>Read the windsock and trees, then hold ◀ ▶ to drive clear</small></>,
  <>Free kit first, then <b>every shot costs coins</b><br /><small>Win while spending the least to top the board</small></>,
];

/** A tank for sale that the player could buy right now. */
const affordable = (p: Profile) => SKINS.some(s => s.price && !p.skins.includes(s.id) && p.bank >= s.price);

/** The player's tanks and the shop: owned tanks are picked with a tap, the rest are bought with bank coins (tap twice) or earned. */
export function Garage({ profile, preview, onPick, onBuy, onClose }: {
  profile: Profile; preview(skin: SkinId): string; onPick(skin: SkinId): void; onBuy(item: ShopItem): Promise<void>; onClose(): void;
}) {
  const [shots] = useState(() => new Map(SKINS.map(s => [s.id, preview(s.id)])));
  const [armed, setArmed] = useState<ShopItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const purchase = async (item: ShopItem) => {
    if (armed !== item) return setArmed(item);
    setBusy(true);
    setError('');
    try {
      await onBuy(item);
    } catch {
      setError('That did not go through. Your coins are safe; try again.');
    }
    setArmed(null);
    setBusy(false);
  };
  const priceTag = (item: ShopItem, price: number) => {
    const short = price - profile.bank;
    return short > 0 ? <>NEED <Coin /> {short} MORE</> : armed === item ? 'TAP AGAIN TO BUY' : <>BUY <Coin /> {price}</>;
  };
  const shieldsFull = profile.shields >= SHIELD.max;
  return (
    <div className="sheet garage" onClick={onClose}>
      <div className="card" onClick={e => e.stopPropagation()}>
        <h2 className="stroke">GARAGE</h2>
        <p className="muted">Buy tanks with your bank coins from logins, streaks and daily tasks. They are just for looks, so the board stays fair.</p>
        <div className="bankline">BANK <Coin /> {profile.bank}</div>
        <div className="skins">
          {SKINS.map(s => {
            const owned = profile.skins.includes(s.id);
            const on = s.id === profile.skin;
            const forSale = !owned && !!s.price;
            const canBuy = forSale && profile.bank >= s.price!;
            const label = owned ? (on ? 'DRIVING' : profile.fresh.includes(s.id) ? 'NEW!' : 'TAP TO DRIVE') : forSale ? priceTag(s.id, s.price!) : s.earn;
            return (
              <button key={s.id} type="button" disabled={busy || (!owned && !canBuy)}
                className={`skin${on ? ' on' : ''}${canBuy ? ' sale' : owned ? '' : ' locked'}${armed === s.id ? ' armed' : ''}`}
                onClick={() => (owned ? onPick(s.id) : purchase(s.id))}>
                <img src={shots.get(s.id)} alt="" />
                <b>{s.name}</b>
                <small>{label}</small>
              </button>
            );
          })}
        </div>
        <button type="button" className={`shieldrow${armed === 'shield' ? ' armed' : ''}`} disabled={busy || shieldsFull || profile.bank < SHIELD.price} onClick={() => purchase('shield')}>
          <span className="ico">🛡️</span>
          <span><b>STREAK SHIELD</b><small>Keeps your streak if you miss a day · you hold {profile.shields}/{SHIELD.max}</small></span>
          <span className="tag">{shieldsFull ? 'FULL' : priceTag('shield', SHIELD.price)}</span>
        </button>
        {error && <p className="muted err">{error}</p>}
        <button type="button" className="cta" onClick={onClose}>DONE</button>
      </div>
    </div>
  );
}

export function Coach({ step, onNext }: { step: number; onNext(): void }) {
  if (step >= TIPS.length) return null;
  return (
    <button type="button" className="coach" onClick={onNext}>
      {TIPS[step]}
      <span className="next">{step + 1}/{TIPS.length} · tap</span>
    </button>
  );
}

export interface Popup { id: number; side: 0 | 1; x: number; y: number; text: string; kind: 'dmg' | 'heal' | 'info' }

export function Popups({ popups, banner }: { popups: Popup[]; banner: string | null }) {
  return (
    <>
      {popups.map(p => <div key={p.id} className={`pop ${p.kind} stroke`} style={{ left: p.x, top: p.y }}>{p.text}</div>)}
      {banner && <div key={banner} className="banner stroke">{banner}</div>}
    </>
  );
}
