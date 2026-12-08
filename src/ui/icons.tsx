import type { KitItem } from '../engine/rules.ts';

const stroke = { stroke: '#0b1226', strokeWidth: 2.4 };

export function ItemIcon({ item }: { item: KitItem }) {
  switch (item) {
    case 'shell':
      return (
        <svg viewBox="0 0 40 40" aria-hidden>
          <defs><radialGradient id="i-shell" cx=".35" cy=".3"><stop offset="0" stopColor="#fff6c8" /><stop offset=".45" stopColor="#ffc93c" /><stop offset="1" stopColor="#d67a00" /></radialGradient></defs>
          <circle cx="20" cy="22" r="12.5" fill="url(#i-shell)" {...stroke} />
          <path d="M14 17q3-4 7-4" stroke="#fff" strokeWidth="2.4" fill="none" strokeLinecap="round" />
          <path d="M20 9.5V5" {...stroke} />
          <circle cx="20" cy="4.5" r="2.4" fill="#ff4d3d" stroke="#0b1226" strokeWidth="1.6" />
        </svg>
      );
    case 'skipper':
      return (
        <svg viewBox="0 0 40 40" aria-hidden>
          <defs><linearGradient id="i-skip" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#a8fbff" /><stop offset="1" stopColor="#14a3c7" /></linearGradient></defs>
          <path d="M5 15h19q12 0 12 5t-12 5H5q-2.5 0-2.5-5T5 15z" fill="url(#i-skip)" {...stroke} />
          <path d="M8 18h14" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M2 31h10M6 9h8" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" opacity=".8" />
        </svg>
      );
    case 'splitter':
      return (
        <svg viewBox="0 0 40 40" aria-hidden>
          <defs><radialGradient id="i-split" cx=".35" cy=".3"><stop offset="0" stopColor="#ffd8f2" /><stop offset="1" stopColor="#d9338f" /></radialGradient></defs>
          <circle cx="20" cy="11" r="7" fill="url(#i-split)" stroke="#0b1226" strokeWidth="2.2" />
          <circle cx="10" cy="28" r="6" fill="url(#i-split)" stroke="#0b1226" strokeWidth="2.2" />
          <circle cx="30" cy="28" r="6" fill="url(#i-split)" stroke="#0b1226" strokeWidth="2.2" />
          <path d="M16 17l-3 5m11-5 3 5" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'digger':
      return (
        <svg viewBox="0 0 40 40" aria-hidden>
          <defs><linearGradient id="i-dig" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#b9c4d4" /><stop offset=".45" stopColor="#ffffff" /><stop offset="1" stopColor="#7d8ca3" /></linearGradient></defs>
          <path d="M13 5h14v13l-7 17-7-17z" fill="url(#i-dig)" {...stroke} strokeLinejoin="round" />
          <path d="M13 11l14 4M13 16l14-3" stroke="#0b1226" strokeWidth="1.8" />
          <path d="M8 34h24" stroke="#a8683e" strokeWidth="3" strokeLinecap="round" />
        </svg>
      );
    case 'mega':
      return (
        <svg viewBox="0 0 40 40" aria-hidden>
          <defs><radialGradient id="i-mega" cx=".35" cy=".3"><stop offset="0" stopColor="#8a93a8" /><stop offset=".5" stopColor="#3a4258" /><stop offset="1" stopColor="#141824" /></radialGradient></defs>
          <circle cx="18" cy="23" r="13" fill="url(#i-mega)" {...stroke} />
          <path d="M12 18q3-4 7-4" stroke="#fff" strokeWidth="2.4" fill="none" strokeLinecap="round" opacity=".8" />
          <path d="M26 12q4-6 9-4" stroke="#c98a3a" strokeWidth="2.6" fill="none" strokeLinecap="round" />
          <path d="M35 4l1.5 3.5L40 9l-3.5 1.5L35 14l-1.5-3.5L30 9l3.5-1.5z" fill="#ffd23f" stroke="#ff7a1a" strokeWidth="1" />
        </svg>
      );
    case 'shield':
      return (
        <svg viewBox="0 0 40 40" aria-hidden>
          <defs><linearGradient id="i-shield" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#bff3ff" /><stop offset="1" stopColor="#2b8fe0" /></linearGradient></defs>
          <path d="M20 4l13 5v9c0 9-6 15-13 18C13 33 7 27 7 18V9z" fill="url(#i-shield)" {...stroke} strokeLinejoin="round" />
          <path d="M14 13l6-2 6 2" stroke="#fff" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        </svg>
      );
  }
}

export function Coin({ size = 14 }: { size?: number }) {
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden className="coin">
      <circle cx="10" cy="10" r="8.5" fill="#ffc93c" stroke="#a86200" strokeWidth="2" />
      <path d="M10 5.5v9M7.5 8h4a1.6 1.6 0 010 3.2h-3a1.6 1.6 0 000 3.2h4" stroke="#a86200" strokeWidth="1.6" fill="none" strokeLinecap="round" />
    </svg>
  );
}

export function Arrow({ dir }: { dir: -1 | 1 }) {
  return (
    <svg viewBox="0 0 26 18" aria-hidden style={{ transform: dir < 0 ? 'scaleX(-1)' : undefined }}>
      <path d="M2 9h18M14 3l7 6-7 6" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
