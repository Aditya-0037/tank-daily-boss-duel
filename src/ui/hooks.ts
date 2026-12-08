import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { preview } from '../engine/flight.ts';
import { affordable, trial } from '../engine/game.ts';
import { REPAIR, WEAPON_IDS, WEAPONS, type KitItem, type WeaponId } from '../engine/rules.ts';
import type { Game, Side } from '../engine/state.ts';
import { biomeFor } from '../render/biomes.ts';
import type { Arena, Cue } from '../render/view.ts';
import type { SkinId } from '../shared/skins.ts';
import { plankX } from '../engine/map.ts';
import { buzz, sound, surfaceAt } from '../sound.ts';
import { ITEMS } from './Dock.tsx';
import { useDrive, type Throttle } from './drive.ts';
import type { Popup } from './Panels.tsx';

/** Loads the 3D arena in its own chunk so the HUD can paint first. */
export function useArena(canvas: RefObject<HTMLCanvasElement | null>, game: RefObject<Game>, mySide: Side = 0, skins: [SkinId, SkinId] = ['blue', 'blue']) {
  const arena = useRef<Arena | null>(null);
  const [avatars, setAvatars] = useState<[string, string]>(['', '']);
  const [ready, setReady] = useState(false);
  const firstSkins = useRef(skins);
  /** Repaints a tank and its HUD portrait. */
  const dress = useCallback((side: Side, skin: SkinId) => {
    const a = arena.current;
    if (!a) return;
    a.dress(side, skin);
    requestAnimationFrame(() => setAvatars(av => (side ? [av[0], a.portrait(1)] : [a.portrait(0), av[1]])));
  }, []);
  useEffect(() => {
    let disposed = false;
    import('../render/view.ts').then(({ Arena }) => {
      if (disposed || !canvas.current) return;
      const a = new Arena(canvas.current, game.current, undefined, mySide, firstSkins.current);
      arena.current = a;
      a.onMotion = (side, motion) => sound.motion(side, motion);
      a.onShell = (id, at) => sound.shell(id, at);
      sound.stage(game.current.layout, game.current.scenario.id, x => a.hear(x));
      sound.wind(game.current.wind);
      requestAnimationFrame(() => setAvatars([a.portrait(0), a.portrait(1)]));
      setReady(true);
    });
    const resize = () => arena.current?.resize();
    addEventListener('resize', resize);
    return () => {
      disposed = true;
      removeEventListener('resize', resize);
      arena.current?.dispose();
    };
  }, [canvas, game, mySide]);
  return { arena, avatars, ready, dress };
}

/** Health and round as far as the animation has got; the game itself is already resolved. */
export interface Shown { hp: [number, number]; round: number }

/** Sounds, haptics, damage numbers, banners and HUD numbers, in step with the animation. */
export function useFeedback(arena: RefObject<Arena | null>, game: RefObject<Game>, mySide: Side = 0) {
  const [popups, setPopups] = useState<Popup[]>([]);
  const [banner, setBanner] = useState<string | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  /** Call before resolving a move, so the HUD waits for each hit to land. */
  const hold = useCallback(() => {
    const { tanks, round } = game.current;
    setShown({ hp: [tanks[0].hp, tanks[1].hp], round });
  }, [game]);
  const release = useCallback(() => setShown(null), []);
  /** What the current shot has done so far: the last blast's source and hits on the rival. */
  const shot = useRef<{ source: WeaponId | 'barrel'; hits: number }>({ source: 'shell', hits: 0 });
  const pop = useCallback((side: Side, text: string, kind: Popup['kind'], lift = 0) => {
    const p = arena.current?.tankScreen(side);
    if (!p) return;
    const id = Math.random();
    setPopups(list => [...list, { id, side, x: p.x, y: p.y - lift - list.filter(o => o.side === side).length * 30, text, kind }]);
    setTimeout(() => setPopups(list => list.filter(item => item.id !== id)), 1400);
  }, [arena]);
  const announce = useCallback((text: string) => {
    setBanner(text);
    setTimeout(() => setBanner(b => (b === text ? null : b)), 1300);
  }, []);
  const cue = useCallback((c: Cue) => {
    const g = game.current;
    const setHp = (side: Side, hp: (now: number) => number) =>
      setShown(s => s && { ...s, hp: side ? [s.hp[0], hp(s.hp[1])] : [hp(s.hp[0]), s.hp[1]] });
    switch (c.t) {
      case 'round':
        setShown(s => s && { ...s, round: c.round });
        sound.wind(c.wind);
        return sound.round();
      case 'fire':
        shot.current = { source: c.weapon, hits: 0 };
        sound.fire(c.weapon, g.tanks[c.side].x);
        return buzz(c.weapon === 'mega' ? 60 : 25);
      case 'bounce': return sound.bounce(c.x);
      case 'split': return sound.split(c.x);
      case 'boom':
        shot.current.source = c.source;
        sound.boom(c.source, c.x, c.radius, surfaceAt(g.layout, c.x, c.y));
        return buzz(c.radius > 50 ? [40, 30, 80] : 35);
      case 'splash': return sound.splash(c.x);
      case 'hit': {
        setHp(c.side, () => c.hp);
        sound.hit(c.blocked, g.tanks[c.side].x);
        const { source } = shot.current;
        const label = source === 'barrel' ? ' BARREL' : c.damage < WEAPONS[source].damage ? ' EDGE' : '';
        pop(c.side, c.blocked ? 'BLOCKED' : `−${c.damage}${label}`, c.blocked ? 'info' : 'dmg');
        if (c.blocked || c.side === mySide) return;
        const hits = ++shot.current.hits;
        if (hits > 1) announce(`COMBO ×${hits}!`);
        else if (!label) announce('DIRECT HIT!');
        return;
      }
      case 'plank': return sound.plank(plankX(g.layout.deck, c.index));
      case 'crate': {
        const crate = g.crates[c.index]!;
        sound.crate(c.state, crate.kind, crate.x);
        if (c.state === 'take' && c.side !== undefined) {
          const max = g.tanks[c.side].maxHp;
          if (crate.kind === 'repair') setHp(c.side, hp => Math.min(max, hp + REPAIR));
          pop(c.side, { repair: '+20 HP', shield: 'SHIELD', fuel: '+3 FUEL', ammo: '+1 SPLITTER' }[crate.kind], 'heal', 30);
        }
        return;
      }
      case 'stun':
        sound.stun(g.tanks[1].x);
        return announce('DAZED!');
      case 'dazed': return pop(1, 'Dazed · skips its shot', 'info', 20);
      case 'shield': return sound.shield(g.tanks[c.side].x);
      case 'fate': {
        setHp(c.side, () => 0);
        sound.fate(c.fate, g.tanks[c.side].x);
        const biome = biomeFor(g.layout.id);
        return announce(c.fate === 'fell' ? biome.fell : c.fate === 'sank' ? biome.sunk : 'KNOCKED OUT!');
      }
      case 'end':
        if (c.outcome.winner === mySide) sound.win();
        else sound.lose();
    }
  }, [announce, game, mySide, pop]);
  return { popups, banner, cue, shown, hold, release };
}

export interface Aim { item: KitItem; angle: number; power: number; move: number }

/** Your aim and the drive you have planned, previewed from where the tank will be; `gauge` is the fuel bar. */
export function useAim(arena: RefObject<Arena | null>, game: RefObject<Game>, side: Side, gauge: RefObject<HTMLElement | null>) {
  const [aim, setAim] = useState<Aim>({ item: 'shell', angle: side === 0 ? 45 : 135, power: 70, move: 0 });
  const show = useCallback((next: Aim) => {
    const a = arena.current;
    const g = game.current;
    if (!a || g.outcome) return;
    const moved = next.move ? trial(g, { kind: 'skip', move: next.move }, side) : g;
    if (next.item === 'shield') a.clearAim();
    else a.aim(side, next.angle, next.power, preview(moved, side, next.angle, next.power));
  }, [arena, game, side]);
  const change = useCallback((patch: Partial<Aim>) => {
    setAim(prev => {
      const next = { ...prev, ...patch };
      show(next);
      return next;
    });
  }, [show]);
  const { press, park, reset: restart } = useDrive(arena, game, side, move => change({ move }), gauge);
  const reset = useCallback(() => {
    restart();
    setAim(prev => {
      const g = game.current;
      const next = { ...prev, move: 0, item: affordable(g, side, prev.item) ? prev.item : cheapest(g, side) };
      show(next);
      return next;
    });
  }, [game, restart, show, side]);
  const pick = useCallback((item: KitItem) => {
    if (!affordable(game.current, side, item)) return;
    sound.select();
    change({ item });
  }, [change, game, side]);
  return { aim, change, pick, reset, press, park };
}

/** Laptop controls: arrows fine-tune, hold A or D to drive, 1-6 weapons, Space fires. */
export function useKeys(active: boolean, aim: Aim, change: (p: Partial<Aim>) => void, pick: (item: KitItem) => void, press: (dir: Throttle) => void, fire: () => void) {
  useEffect(() => {
    if (!active) return;
    const held = { a: -1, d: 1 } as const;
    const down = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'a' || k === 'd') press(held[k]);
      else if (k === ' ' || k === 'enter') fire();
      else if (k === 'arrowleft' || k === 'arrowright') {
        change({ angle: Math.min(180, Math.max(0, aim.angle + (k === 'arrowleft' ? 0.5 : -0.5))) });
        sound.turret(0.5);
      }
      else if (k === 'arrowup') change({ power: Math.min(100, aim.power + 1) });
      else if (k === 'arrowdown') change({ power: Math.max(10, aim.power - 1) });
      else if (/^[1-6]$/.test(k)) pick(ITEMS[+k - 1]!);
      else return;
      e.preventDefault();
    };
    const up = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'a' || k === 'd') press(0);
    };
    addEventListener('keydown', down);
    addEventListener('keyup', up);
    return () => {
      removeEventListener('keydown', down);
      removeEventListener('keyup', up);
      press(0);
    };
  }, [active, aim, change, fire, pick, press]);
}

export function stored(key: string, fallback: string): string {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}

export function store(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* Private browsing: the setting lasts for this visit. */ }
}

/** The free weapon to fall back on, else the cheapest one you can afford. */
function cheapest(game: Game, side: Side): KitItem {
  const kit = game.purses[side]!.kit;
  return WEAPON_IDS.find(w => kit[w] > 0)
    ?? WEAPON_IDS.filter(w => affordable(game, side, w)).sort((a, b) => WEAPONS[a].cost - WEAPONS[b].cost)[0]
    ?? 'shell';
}
