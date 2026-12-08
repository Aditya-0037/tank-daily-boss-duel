import { launch } from './flight.ts';
import type { Game, Intent } from './state.ts';

const ARCS = { low: [34, 42, 50], high: [58, 64, 70] };
const LEAD = 36;
const FRONT = 10;

/** Picks this round's shot. It is announced before your move and fired after it, unchanged. */
export function decide(game: Game): Intent {
  const p = game.scenario.personality;
  const boss = game.tanks[1];
  const target = game.tanks[0];
  const toward = Math.sign(target.x - boss.x) || -1;
  const offset = p.aim === 'lead' ? toward * LEAD : p.aim === 'front' ? -toward * FRONT : 0;
  const turn = game.round - 1;
  const goal = target.x + offset + p.misses[turn % p.misses.length]!;
  const wind = game.wind * p.windSkill;
  let best = { angle: 90, power: 50, error: Infinity };
  for (const elevation of ARCS[p.arc]) {
    const angle = toward < 0 ? 180 - elevation : elevation;
    for (let power = 20; power <= 100; power++) {
      const { impact } = launch(game, 1, angle, power, wind, 'plain');
      const error = Math.abs(impact.x - goal);
      if (impact.kind !== 'out' && error < best.error) best = { angle, power, error };
    }
  }
  return { weapon: p.weapons[turn % p.weapons.length]!, angle: best.angle, power: best.power };
}
