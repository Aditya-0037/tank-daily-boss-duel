import { useRef, useState, type PointerEvent } from 'react';
import { AIM } from '../engine/rules.ts';
import { sound } from '../sound.ts';

const TAP = 12;

export interface AimValue { angle: number; power: number }

/** Pull back anywhere to aim, slingshot style; letting go fires when release-to-fire is on. */
export function AimPad({ enabled, onAim, onRelease, onPull, onLetGo }: {
  enabled: boolean; onAim(v: AimValue): void; onRelease(): void; onPull(): void; onLetGo(): void;
}) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const tenth = useRef(0);
  const angle = useRef<number | null>(null);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x: number; y: number; v: AimValue } | null>(null);

  const read = (e: PointerEvent): AimValue | null => {
    if (!start.current) return null;
    const dx = e.clientX - start.current.x;
    const dy = e.clientY - start.current.y;
    const length = Math.hypot(dx, dy);
    if (length < TAP) return null;
    let angle = (Math.atan2(dy, -dx) * 180) / Math.PI;
    if (angle < 0) angle = angle < -90 ? 180 : 0;
    const reach = Math.min(innerWidth, innerHeight) * 0.42;
    const power = Math.round(AIM.minPower + (AIM.maxPower - AIM.minPower) * Math.min(1, length / reach));
    return { angle: Math.round(angle * 2) / 2, power };
  };

  return (
    <div
      className="aimpad"
      onPointerDown={e => {
        if (!enabled) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, y: e.clientY };
        onPull();
      }}
      onPointerMove={e => {
        const v = read(e);
        if (!v || !start.current) return;
        if (Math.floor(v.power / 10) !== tenth.current) {
          tenth.current = Math.floor(v.power / 10);
          sound.stretch(v.power);
        }
        if (angle.current !== null && v.angle !== angle.current) sound.turret(v.angle - angle.current);
        angle.current = v.angle;
        onAim(v);
        setDrag({ x0: start.current.x, y0: start.current.y, x: e.clientX, y: e.clientY, v });
      }}
      onPointerUp={e => {
        const v = read(e);
        if (!start.current) return;
        start.current = null;
        angle.current = null;
        setDrag(null);
        onLetGo();
        if (v && enabled) onRelease();
      }}
      onPointerCancel={() => {
        if (!start.current) return;
        start.current = null;
        angle.current = null;
        setDrag(null);
        onLetGo();
      }}
    >
      {drag && (
        <>
          <svg className="pull" aria-hidden>
            <line x1={drag.x0} y1={drag.y0} x2={drag.x} y2={drag.y} />
            <circle cx={drag.x0} cy={drag.y0} r="5" className="anchor" />
            <circle cx={drag.x} cy={drag.y} r="30" className="halo" />
            <circle cx={drag.x} cy={drag.y} r="15" className="finger" />
            <circle cx={drag.x} cy={drag.y} r="5" className="dot" />
          </svg>
          <div className="aimchip" style={{ left: Math.min(innerWidth - 66, Math.max(66, drag.x)), top: Math.min(innerHeight - 64, drag.y + 46) }}>
            <div><small>ANGLE</small>{drag.v.angle}°</div>
            <div><small>POWER</small><span>{drag.v.power}%</span></div>
          </div>
        </>
      )}
    </div>
  );
}
