/**
 * The show runs at this share of the game's clock, slow enough for the eye to follow every burst. The sounds keep
 * to it too, so this lives apart from the show: the sound code loads first, before the 3D code it would drag in.
 */
export const PACE = 0.65;
