import type { CSSProperties, PointerEvent, RefObject } from 'react';
import { affordable, costOf, fuelCells } from '../engine/game.ts';
import { FUEL_COST, MOVE, WEAPONS, type KitItem } from '../engine/rules.ts';
import type { Game, Side } from '../engine/state.ts';
import type { Throttle } from './drive.ts';
import { Arrow, Coin, ItemIcon } from './icons.tsx';

export const ITEMS: KitItem[] = ['shell', 'skipper', 'splitter', 'digger', 'mega', 'shield'];

interface Props {
  game: Game;
  side: Side;
  item: KitItem;
  /** The drive planned this turn, in world units. */
  move: number;
  gauge: RefObject<HTMLDivElement | null>;
  enabled: boolean;
  releaseToFire: boolean;
  onItem(item: KitItem): void;
  onDrive(dir: Throttle): void;
  onFire(): void;
  onMoveOnly(): void;
}

function stats(item: KitItem) {
  if (item === 'shield') return { damage: 'BLOCK', area: 0 };
  const w = WEAPONS[item];
  return { damage: item === 'splitter' ? `3×${w.damage}` : String(w.damage), area: w.radius < 28 ? 1 : w.radius < 40 ? 2 : 3 };
}

export function Dock({ game, side, item, move, gauge, enabled, releaseToFire, onItem, onDrive, onFire, onMoveOnly }: Props) {
  const purse = game.purses[side]!;
  const { damage, area } = stats(item);
  const price = costOf(game, side, item);
  const cells = fuelCells(game, side);
  const freeLeft = Math.max(0, purse.fuel - Math.ceil(Math.abs(move) / MOVE.cell));
  const needsButton = !releaseToFire || item === 'shield';
  /** Press and hold; letting go anywhere, or losing the finger, lifts the throttle. */
  const pedal = (dir: -1 | 1) => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      onDrive(dir);
    },
    onPointerUp: () => onDrive(0),
    onPointerCancel: () => onDrive(0),
    onLostPointerCapture: () => onDrive(0),
    onContextMenu: (e: { preventDefault(): void }) => e.preventDefault(),
  });
  return (
    <div className={`dock${enabled ? '' : ' off'}`}>
      <div className="wpinfo">
        <div>
          <h3 className="stroke">{item === 'shield' ? 'Shield' : WEAPONS[item].name}</h3>
          <div className="st">
            <span className="k">{item === 'shield' ? 'NEXT HIT' : 'DMG'} <b>{damage}</b></span>
            {area > 0 && <span className="k">AREA <span className="radius">{[0, 1, 2].map(i => <i key={i} className={i < area ? '' : 'o'} />)}</span></span>}
            <span className={`k price${price ? '' : ' free'}`}>{price ? <><Coin size={12} /><b>{price}</b></> : <b>FREE</b>}</span>
          </div>
        </div>
        <div className="mover">
          <button type="button" className="move" disabled={!enabled} {...pedal(-1)} aria-label="Hold to drive left"><Arrow dir={-1} /></button>
          <div className="fuel">
            <b>HOLD</b>
            <div className="gauge" ref={gauge}>
              {Array.from({ length: MOVE.cells }, (_, i) => (
                <i key={i} className={i >= cells ? 'dry' : i < purse.fuel ? 'free' : 'paid'} style={{ '--i': i } as CSSProperties} />
              ))}
            </div>
            <small>{freeLeft > 0 ? `${freeLeft} free` : <><Coin size={10} />{FUEL_COST} a cell</>}</small>
          </div>
          <button type="button" className="move" disabled={!enabled} {...pedal(1)} aria-label="Hold to drive right"><Arrow dir={1} /></button>
        </div>
      </div>
      <div className="tray">
        {ITEMS.map((id, i) => {
          const count = purse.kit[id];
          const can = affordable(game, side, id);
          return (
            <button key={id} type="button" className={`wb${id === item ? ' on' : ''}${can ? '' : ' none'}`} disabled={!enabled || !can}
              onClick={() => onItem(id)} aria-label={`${id} (${i + 1})`}>
              <ItemIcon item={id} />
              <span className={`am${count ? '' : ' paid'}`}>{count ? count : costOf(game, side, id)}</span>
            </button>
          );
        })}
      </div>
      <div className="actions">
        {move !== 0 && <button type="button" className="btn2" disabled={!enabled} onClick={onMoveOnly}>MOVE ONLY</button>}
        {needsButton && (
          <button type="button" className="cta" disabled={!enabled || !affordable(game, side, item)} onClick={onFire}>
            {item === 'shield' ? 'RAISE SHIELD' : 'FIRE'}
          </button>
        )}
      </div>
    </div>
  );
}
