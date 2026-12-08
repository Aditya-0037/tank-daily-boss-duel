// The simulation must give identical results on every JS engine (players' phones and the server
// replay), so it avoids Math.sin/cos, whose precision is implementation-defined.

const RAD = Math.PI / 180;

/** sin(x) for |x| <= PI/2 by Taylor series; error below 1e-7. */
function sinSmall(x: number): number {
  const x2 = x * x;
  return x * (1 - (x2 / 6) * (1 - (x2 / 20) * (1 - (x2 / 42) * (1 - (x2 / 72) * (1 - x2 / 110)))));
}

/** [cos, sin] of an angle in degrees between 0 and 180. */
export function direction(degrees: number): [number, number] {
  const fold = degrees <= 90 ? degrees : 180 - degrees;
  return [sinSmall((90 - degrees) * RAD), sinSmall(fold * RAD)];
}

export function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** Deterministic value in [-1, 1] for a seed and index. */
export function noise(seed: number, index: number): number {
  let t = (seed + Math.imul(index + 1, 0x9e3779b9)) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (((t ^ (t >>> 14)) >>> 0) % 2001) / 1000 - 1;
}
