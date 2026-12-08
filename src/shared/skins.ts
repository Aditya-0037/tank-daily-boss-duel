/** The garage: tanks a player can drive, all cosmetic so every run stays comparable on the board. */
export type SkinId = 'blue' | 'shark' | 'tiger' | 'cyber' | 'royal';

/** `price` is in bank coins; a tank with none is earned the way `earn` says. */
export const SKINS: readonly { id: SkinId; name: string; price?: number; earn?: string }[] = [
  { id: 'blue', name: 'Classic Blue', price: 0 },
  { id: 'shark', name: 'Shark Bite', price: 400 },
  { id: 'tiger', name: 'Tiger', price: 1200 },
  { id: 'cyber', name: 'Cyber Hover', earn: 'Win a Bot Beater medal' },
  { id: 'royal', name: 'Royal Gold', price: 2500 },
];

/** Earned with the first gold medal and never sold. */
export const MEDAL_SKIN: SkinId = 'cyber';

/** A Streak Shield keeps a streak alive through one missed day. */
export const SHIELD = { price: 150, max: 2 };

export type ShopItem = SkinId | 'shield';

export const isSkin = (value: unknown): value is SkinId => SKINS.some(s => s.id === value);
export const skinName = (id: SkinId) => SKINS.find(s => s.id === id)!.name;
