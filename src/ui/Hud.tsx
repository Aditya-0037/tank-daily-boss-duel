import { useEffect, useState } from 'react';
import { MAP } from '../engine/map.ts';
import { ROUNDS, WEAPONS } from '../engine/rules.ts';
import type { Game } from '../engine/state.ts';
import { biomeFor } from '../render/biomes.ts';
import type { Arena } from '../render/view.ts';
import { sound } from '../sound.ts';
import type { Shown } from './hooks.ts';
import { Coin, ItemIcon } from './icons.tsx';

interface Plate { name: string; tag: string; hp: number; maxHp: number; avatar: string; shield: boolean }

function HealthPlate({ plate, rival }: { plate: Plate; rival?: boolean }) {
  const pct = Math.max(0, (plate.hp / plate.maxHp) * 100);
  return (
    <div className={`plate${rival ? ' rv' : ''}`}>
      <div className="ava">{plate.avatar && <img src={plate.avatar} alt="" />}<span className="lv">{plate.tag}</span></div>
      <div className="box">
        <div className="nm"><span>{plate.name}</span></div>
        <div className="hp">
          <i className={`fill${pct < 40 ? ' low' : ''}`} style={{ width: `calc(${pct}% - 4px)` }} />
          <b className="stroke">{plate.hp}</b>
        </div>
        {plate.shield && <div className="tags"><span className="tag shield">SHIELD UP</span></div>}
      </div>
    </div>
  );
}

export function TopBar({ game, shown, avatars, names, side = 0 }: {
  game: Game; shown: Shown | null; avatars: [string, string]; names: [string, string]; side?: 0 | 1;
}) {
  const [you, boss] = game.tanks;
  const purse = game.purses[side];
  const limit = ROUNDS[game.mode];
  const round = shown?.round ?? game.round;
  return (
    <div className="top">
      <HealthPlate plate={{ name: names[0], tag: side === 0 ? 'YOU' : 'P1', hp: shown?.hp[0] ?? you.hp, maxHp: you.maxHp, avatar: avatars[0], shield: you.shield }} />
      <div className="mid">
        <div className="turn">ROUND {Math.max(1, Math.min(round, limit))}/{limit}</div>
        {purse && (
          <div className={`chest${purse.chest === 0 ? ' empty' : ''}`}>
            <Coin size={15} /> <b>{purse.chest}</b>
            {purse.reserve > 0 && purse.chest === 0 && <small>bank {purse.reserve}</small>}
          </div>
        )}
      </div>
      <HealthPlate rival plate={{ name: names[1], tag: game.mode === 'boss' ? 'BOSS' : side === 1 ? 'YOU' : 'P2', hp: shown?.hp[1] ?? boss.hp, maxHp: boss.maxHp, avatar: avatars[1], shield: boss.shield }} />
    </div>
  );
}

export function SoundToggle() {
  const [muted, setMuted] = useState(sound.muted);
  return (
    <button type="button" className="mute" aria-label={muted ? 'Turn sound on' : 'Turn sound off'}
      onClick={() => { sound.toggleMute(); setMuted(sound.muted); }}>{muted ? '🔇' : '🔊'}</button>
  );
}

/** What the boss announced for this round; tap it to look at the warning path again. */
export function IntentBadge({ game, onPeek }: { game: Game; onPeek(): void }) {
  if (!game.intent) return null;
  return (
    <button type="button" className="intent" onClick={onPeek}>
      <ItemIcon item={game.intent.weapon} />
      <div><small>NEXT BOSS SHOT</small><b>{WEAPONS[game.intent.weapon].name}</b></div>
    </button>
  );
}

const X = (x: number) => ((x - MAP.minX) / (MAP.maxX - MAP.minX)) * 100;
const Y = (y: number) => 30 - ((y + 40) / 200) * 26;
const dotted = (path: number[]) => {
  const points: string[] = [];
  for (let i = 0; i < path.length; i += 6) points.push(`${X(path[i]!).toFixed(2)},${Math.max(0.5, Y(path[i + 1]!)).toFixed(2)}`);
  return points.join(' ');
};

/** Map strip with both tanks, the boss's warning path and the part of the arena on screen. */
export function MiniMap({ game, arena, warning }: { game: Game; arena: Arena | null; warning?: number[] }) {
  const [range, setRange] = useState<[number, number]>([MAP.minX, MAP.maxX]);
  useEffect(() => {
    if (!arena) return;
    const id = setInterval(() => setRange(arena.visibleRange()), 120);
    return () => clearInterval(id);
  }, [arena]);
  const points: string[] = [];
  for (let x = MAP.minX; x <= MAP.maxX; x += 6) points.push(`${X(x).toFixed(2)},${Y(game.terrain.height(x)).toFixed(2)}`);
  const [from, to] = range;
  const [water, land, ridge] = biomeFor(game.layout.id).map;
  return (
    <div className="mini">
      <svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden>
        <rect x="0" y={Y(game.layout.water)} width="100" height="30" fill={water} />
        <polygon points={`0,30 ${points.join(' ')} 100,30`} fill={land} />
        <polyline points={points.join(' ')} fill="none" stroke={ridge} strokeWidth=".6" />
        {game.tanks.map((t, i) => !t.fate && (
          <circle key={i} cx={X(t.x)} cy={Y(t.y) - 2} r="1.8" fill={i ? '#ff5b3a' : '#2f8cff'} stroke="#fff" strokeWidth=".5" />
        ))}
        {game.crates.map((c, i) => c.live && <rect key={i} x={X(c.x) - 0.8} y={Y(c.y) - 4} width="1.6" height="2" fill="#ffc93c" />)}
        {warning && <polyline points={dotted(warning)} fill="none" stroke="#ff4d3d" strokeWidth="1" strokeDasharray="1 1.4" vectorEffect="non-scaling-stroke" />}
      </svg>
      <div className="view" style={{ left: `${Math.max(0, X(from))}%`, width: `${Math.min(100, X(to)) - Math.max(0, X(from))}%` }} />
    </div>
  );
}

/** Points to the rival when it is off screen; tap it to look over there. */
export function EdgeMarker({ arena, game, name, avatar, side = 0, onPeek }: {
  arena: Arena | null; game: Game; name: string; avatar: string; side?: 0 | 1; onPeek?(): void;
}) {
  const [pos, setPos] = useState<{ y: number; right: boolean } | null>(null);
  useEffect(() => {
    if (!arena) return;
    const id = setInterval(() => {
      const rival = game.tanks[side === 0 ? 1 : 0];
      if (rival.fate) return setPos(null);
      const p = arena.screen(rival.x, rival.y + 30);
      const width = innerWidth;
      setPos(p.x > width - 10 || p.x < 10 ? { y: Math.min(innerHeight - 220, Math.max(140, p.y)), right: p.x > width } : null);
    }, 120);
    return () => clearInterval(id);
  }, [arena, game]);
  if (!pos) return null;
  const distance = Math.round(Math.abs(game.tanks[1].x - game.tanks[0].x));
  return (
    <div className={`edge${pos.right ? '' : ' left'}`} style={{ top: pos.y }} onClick={onPeek} role={onPeek ? 'button' : undefined}>
      <div><b>{name}</b><small>{distance} m {pos.right ? '→' : '←'}</small></div>
      {avatar && <img src={avatar} alt="" />}
    </div>
  );
}
