/** The slab every arena is cut from, shared by physics and rendering. Units: x right, y up; the play plane is z = 0. */
export const MAP = {
  minX: -420,
  maxX: 420,
  /** Base of the diorama slab: craters never dig below it. */
  floor: -30,
} as const;

export type LayoutId = 'meadow' | 'canyon' | 'peaks';

/** Planks over flooded ground: a rope bridge, a trestle or a sheet of ice. */
export interface Deck { y: number; first: number; step: number; count: number }

/** One arena's ground: its outline, water table, hard rock and breakable deck. */
export interface Layout {
  id: LayoutId;
  /** Every column whose ground drops below this floods. */
  water: number;
  profile: readonly (readonly [x: number, y: number])[];
  /** Columns of rock that craters bite into only partly: `hardness` is the share they remove. */
  rock: readonly { from: number; to: number; hardness: number }[];
  deck: Deck;
}

export const LAYOUTS: Record<LayoutId, Layout> = {
  /** Monday to Wednesday: a swamp pit under a rope bridge, then a ledge at the foot of a stone tower. */
  meadow: {
    id: 'meadow',
    water: 12,
    profile: [
      [-420, 80], [-262, 80], [-240, 70], [-214, 60], [-160, 58], [-144, 53], [-131, 41], [-124, -30],
      [-2, -30], [4, 40], [16, 54], [22, 57], [30, 81], [103, 82], [107, 150], [139, 150], [151, 104], [163, 88],
      [186, 108], [228, 106], [250, 86], [268, 70], [300, 70], [318, 78], [420, 78],
    ],
    rock: [{ from: 103, to: 157, hardness: 0.25 }],
    deck: { y: 52, first: -140, step: 8.4, count: 9 },
  },
  /** Thursday and Friday: low desert, a butte, a quicksand gorge under a mine trestle, then the boss's mesa. */
  canyon: {
    id: 'canyon',
    water: 12,
    profile: [
      [-420, 50], [-404, 54], [-388, 52], [-360, 45], [-330, 44], [-296, 45], [-268, 48],
      [-256, 50], [-250, 58], [-244, 64], [-236, 66], [-224, 66],
      [-216, 70], [-204, 88], [-196, 96], [-176, 98], [-168, 94], [-162, 80], [-156, 68],
      [-146, 66], [-136, 64], [-128, 56], [-122, -30],
      [-14, -30], [-8, 56], [-2, 64], [20, 66], [36, 66],
      [42, 92], [48, 124], [56, 138], [70, 142], [110, 140], [160, 137], [200, 139], [250, 141], [290, 138],
      [306, 132], [318, 116], [330, 104], [356, 100], [420, 102],
    ],
    rock: [{ from: -200, to: -166, hardness: 0.4 }, { from: 38, to: 66, hardness: 0.35 }],
    deck: { y: 60, first: -121.7, step: 8.6, count: 14 },
  },
  /** Saturday and Sunday: a snowfield, a frozen lake, a mountain in the middle and the boss's valley behind it. */
  peaks: {
    id: 'peaks',
    water: 12,
    profile: [
      [-420, 78], [-392, 80], [-360, 76], [-330, 72], [-300, 72], [-282, 70],
      [-270, 64], [-258, 46], [-248, 24], [-240, 8], [-226, 4], [-190, 2], [-160, 5],
      [-150, 16], [-138, 34], [-120, 60], [-100, 88], [-84, 110], [-68, 128],
      [-56, 140], [-44, 148], [-34, 152], [-24, 148], [-12, 140], [6, 126], [30, 112], [56, 104], [84, 100],
      [110, 98], [140, 97], [170, 98], [196, 95], [214, 88], [240, 82],
      [280, 82], [320, 84], [360, 82], [392, 84], [420, 82],
    ],
    rock: [{ from: -62, to: -6, hardness: 0.3 }],
    deck: { y: 14, first: -241.2, step: 9.6, count: 10 },
  },
};

export const plankX = (deck: Deck, index: number) => deck.first + index * deck.step;

/** Index of the plank slot covering x, or -1 off the deck. */
export function plankSlot(deck: Deck, x: number): number {
  const i = Math.round((x - deck.first) / deck.step);
  return i >= 0 && i < deck.count ? i : -1;
}
