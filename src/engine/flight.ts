import { MAP } from './map.ts';
import { direction } from './math.ts';
import { PHYSICS, PREVIEW, TANK, type Flight } from './rules.ts';
import { plankAt, SIDES, support, type Game, type Side, type Tank } from './state.ts';

export type ImpactKind = 'ground' | 'tank' | 'plank' | 'barrel' | 'crate' | 'water' | 'out' | 'split';
export interface Impact { kind: ImpactKind; x: number; y: number; index: number }
export interface Trajectory { path: number[]; bounces: number[]; impact: Impact; split?: Trajectory[] }

const BARREL_R = 13;
const CRATE_R = 13;
const PROP_CENTER = 12;
const SKIP = { bounces: 2, keepY: 0.55, keepX: 0.85 };
const SPLIT_SPREAD = 1.6;

/** Ground slope under a tank, which tilts it (clamped to keep the toy upright). */
export function slopeUnder(game: Game, x: number): number {
  const s = (support(game, x + TANK.footprint) - support(game, x - TANK.footprint)) / (2 * TANK.footprint);
  return Math.max(-TANK.maxSlope, Math.min(TANK.maxSlope, s));
}

export function muzzle(game: Game, tank: Tank, angle: number) {
  const facing = angle <= 90 ? 1 : -1;
  const [cos, sin] = direction(angle);
  const slope = slopeUnder(game, tank.x);
  const tc = 1 / Math.sqrt(1 + slope * slope);
  const ts = slope * tc;
  const ox = facing * TANK.pivotX;
  return {
    x: tank.x + ox * tc - TANK.pivotY * ts + cos * TANK.barrel,
    y: tank.y + ox * ts + TANK.pivotY * tc + sin * TANK.barrel,
    cos, sin, facing,
  };
}

export function launch(game: Game, side: Side, angle: number, power: number, wind: number, flight: Flight): Trajectory {
  const m = muzzle(game, game.tanks[side], angle);
  const v = power * PHYSICS.speed;
  return fly(game, side, m.x, m.y, m.cos * v, m.sin * v, wind, flight, 0);
}

/** The aim guide: the first part of the no-wind path. */
export function preview(game: Game, side: Side, angle: number, power: number, fraction = PREVIEW): number[] {
  const { path } = launch(game, side, angle, power, 0, 'plain');
  const points = Math.max(2, Math.round((path.length / 2) * fraction));
  return path.slice(0, points * 2);
}

function fly(game: Game, shooter: Side, x: number, y: number, vx: number, vy: number,
  wind: number, flight: Flight, startTick: number): Trajectory {
  const path = [x, y];
  const bounces: number[] = [];
  for (let tick = startTick; tick < PHYSICS.maxTicks; tick++) {
    const py = y;
    x += vx;
    y += vy;
    vy -= PHYSICS.gravity;
    vx += wind * PHYSICS.wind;
    path.push(x, y);
    if (flight === 'split' && vy <= 0 && tick > 3) {
      const split = [-SPLIT_SPREAD, 0, SPLIT_SPREAD].map(d => fly(game, shooter, x, y, vx + d, vy, wind, 'plain', tick));
      return { path, bounces, impact: { kind: 'split', x, y, index: -1 }, split };
    }
    const impact = collide(game, shooter, x, y, py, tick);
    if (!impact) continue;
    path[path.length - 2] = impact.x;
    path[path.length - 1] = impact.y;
    const bounce = flight === 'skip' && bounces.length < SKIP.bounces && (impact.kind === 'ground' || impact.kind === 'plank');
    if (!bounce) return { path, bounces, impact };
    bounces.push(path.length / 2 - 1);
    y = impact.y + 0.5;
    vy = Math.abs(vy) * SKIP.keepY;
    vx *= SKIP.keepX;
  }
  return { path, bounces, impact: { kind: 'out', x, y, index: -1 } };
}

function collide(game: Game, shooter: Side, x: number, y: number, py: number, tick: number): Impact | null {
  if (x < MAP.minX - 60 || x > MAP.maxX + 60 || y < MAP.floor - 20) return { kind: 'out', x, y, index: -1 };
  for (const side of SIDES) {
    const t = game.tanks[side];
    if (t.fate || (side === shooter && tick < PHYSICS.muzzleGrace)) continue;
    if (near(x, y, t.x, t.y + TANK.hitY, TANK.hitR)) return { kind: 'tank', x, y, index: side };
  }
  const barrel = game.barrels.findIndex(b => b.live && near(x, y, b.x, b.y + PROP_CENTER, BARREL_R));
  if (barrel >= 0) return { kind: 'barrel', x, y, index: barrel };
  const crate = game.crates.findIndex(c => c.live && near(x, y, c.x, c.y + PROP_CENTER, CRATE_R));
  if (crate >= 0) return { kind: 'crate', x, y, index: crate };
  const { deck, water } = game.layout;
  const plank = plankAt(game, x);
  if (plank >= 0 && y <= deck.y && py > deck.y) return { kind: 'plank', x, y: deck.y, index: plank };
  const ground = game.terrain.height(x);
  if (ground < water && y <= water && plank < 0) return { kind: 'water', x, y: water, index: -1 };
  if (y <= ground) return { kind: 'ground', x, y: ground, index: -1 };
  return null;
}

function near(x: number, y: number, cx: number, cy: number, r: number): boolean {
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy < r * r;
}
