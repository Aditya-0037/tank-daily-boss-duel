import { MAP, type Layout } from './map.ts';

/** Ground height sampled every world unit; craters lower it, nothing raises it. */
export class Terrain {
  readonly layout: Layout;
  readonly heights: Float64Array;

  constructor(layout: Layout, heights?: Float64Array) {
    this.layout = layout;
    this.heights = heights ? heights.slice() : baseHeights(layout.profile);
  }

  clone(): Terrain {
    return new Terrain(this.layout, this.heights);
  }

  height(x: number): number {
    const f = Math.min(this.heights.length - 1.001, Math.max(0, x - MAP.minX));
    const i = Math.floor(f);
    const t = f - i;
    return this.heights[i]! * (1 - t) + this.heights[i + 1]! * t;
  }

  /** Removes soil inside an ellipse; soil above the hole falls in, so heights only shift down. */
  carve(cx: number, cy: number, rx: number, ry: number): boolean {
    let changed = false;
    const from = Math.max(0, Math.ceil(cx - rx - MAP.minX));
    const to = Math.min(this.heights.length - 1, Math.floor(cx + rx - MAP.minX));
    for (let i = from; i <= to; i++) {
      const x = MAP.minX + i;
      const dx = (x - cx) / rx;
      const half = ry * Math.sqrt(Math.max(0, 1 - dx * dx));
      const h = this.heights[i]!;
      const removed = h > cy + half ? 2 * half : Math.max(0, h - (cy - half));
      const hardness = this.layout.rock.find(r => x >= r.from && x <= r.to)?.hardness ?? 1;
      const next = Math.max(MAP.floor, h - removed * hardness);
      if (next < h) {
        this.heights[i] = next;
        changed = true;
      }
    }
    return changed;
  }
}

function baseHeights(profile: Layout['profile']): Float64Array {
  const raw = new Float64Array(MAP.maxX - MAP.minX + 1);
  let k = 1;
  for (let i = 0; i < raw.length; i++) {
    const x = MAP.minX + i;
    while (x > profile[k]![0]) k++;
    const [x0, y0] = profile[k - 1]!;
    const [x1, y1] = profile[k]!;
    raw[i] = y0 + ((y1 - y0) * (x - x0)) / (x1 - x0 || 1);
  }
  // Soften gentle slopes but keep cliffs crisp.
  const out = raw.slice();
  for (let i = 6; i < raw.length - 6; i++) {
    let steep = false;
    for (let j = -6; j < 6; j++) if (Math.abs(raw[i + j + 1]! - raw[i + j]!) > 1.6) steep = true;
    if (steep) continue;
    let sum = 0;
    for (let j = -6; j <= 6; j++) sum += raw[i + j]!;
    out[i] = sum / 13;
  }
  return out;
}
