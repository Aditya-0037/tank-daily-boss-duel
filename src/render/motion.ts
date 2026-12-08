/** How a driving tank feels, in world units and seconds; plain numbers, so the HUD and the 3D view share them. */
export const DRIVE = { creep: 14, accel: 64, top: 34, brake: 105, coast: 3 };

/** Distance driven so far and the speed now; negative is leftwards. */
export interface Motion { d: number; v: number }

/** One frame of a held throttle: rolls off at creep speed and builds to top speed, braking first if rolling the other way. */
export function push(m: Motion, dir: 1 | -1, dt: number): void {
  if (m.v * dir < 0) {
    m.v += dir * DRIVE.brake * dt;
    if (m.v * dir >= 0) m.v = dir * DRIVE.creep;
  } else {
    m.v = dir * Math.min(DRIVE.top, Math.max(DRIVE.creep, Math.abs(m.v) + DRIVE.accel * dt));
  }
  m.d += m.v * dt;
}

/** One frame of braking to rest exactly on target; true once it is there. */
export function settle(m: Motion, target: number, dt: number): boolean {
  const rest = target - m.d;
  const speed = Math.min(Math.max(Math.abs(m.v), DRIVE.coast), Math.sqrt(2 * DRIVE.brake * Math.abs(rest)));
  m.v = Math.sign(rest) * speed;
  m.d += m.v * dt;
  if (Math.abs(rest) > 0.02 && Math.sign(target - m.d) === Math.sign(rest)) return false;
  m.d = target;
  m.v = 0;
  return true;
}

/** Where a tank comes to rest if the throttle is let go now. */
export function stopsAt(m: Motion): number {
  return m.d + (m.v * Math.abs(m.v)) / (2 * DRIVE.brake);
}
