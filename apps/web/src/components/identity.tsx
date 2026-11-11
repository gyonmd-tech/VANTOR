'use client';

import { IDENTITY_COLORS, initials, type IdentityColor, type Motif, type WorkStatus } from '@vantor/contracts';
import clsx from 'clsx';

/**
 * Employee identity (design 07): banner = motif × color, avatar = photo or monogram in the
 * person's color. Motifs sit on the right so the left stays clear for the avatar.
 */
function MotifArt({ motif, line }: { motif: Motif; line: string }) {
  const s = { stroke: line, strokeOpacity: 0.4, strokeWidth: 1.5, fill: 'none' } as const;
  switch (motif) {
    case 'RAK':
      return (
        <g transform="translate(560 30)" {...s}>
          <rect width="500" height="160" rx="6" />
          <path d="M0 53h500M0 106h500M100 0v160M200 0v160M300 0v160M400 0v160" />
          <rect x="12" y="10" width="26" height="34" rx="3" />
          <rect x="44" y="18" width="22" height="26" rx="3" />
          <rect x="118" y="63" width="60" height="34" rx="3" />
          <rect x="214" y="10" width="20" height="34" rx="3" />
          <rect x="240" y="10" width="30" height="34" rx="3" />
          <rect x="318" y="116" width="70" height="34" rx="3" />
          <rect x="12" y="116" width="68" height="34" rx="3" />
          <rect x="410" y="63" width="78" height="34" rx="3" />
        </g>
      );
    case 'JALUR':
      return (
        <g {...s} strokeLinecap="round">
          <path d="M560 200C680 200 700 70 820 70S960 160 1110 120" />
          <path d="M600 240C720 240 740 120 860 120S1000 200 1150 160" strokeDasharray="5 8" />
          <path d="M680 30c80 0 120 50 200 50s120-40 220-40" />
          <circle cx="820" cy="70" r="7" fill={line} fillOpacity="0.4" />
          <circle cx="1060" cy="132" r="7" fill={line} fillOpacity="0.4" />
          <circle cx="560" cy="200" r="7" fill={line} fillOpacity="0.4" />
        </g>
      );
    case 'KONTUR':
      return (
        <g transform="translate(900 110)" {...s}>
          {[40, 80, 124, 170, 220, 274, 330].map((r) => (
            <ellipse key={r} rx={r} ry={r * 0.6} />
          ))}
        </g>
      );
    case 'TITIK':
      return (
        <g>
          {Array.from({ length: 13 }, (_, i) =>
            Array.from({ length: 9 }, (_, j) => <circle key={`${i}-${j}`} cx={620 + i * 38} cy={20 + j * 24} r="3" fill={line} fillOpacity="0.38" />),
          )}
          <circle cx="880" cy="110" r="70" fill="none" stroke={line} strokeOpacity="0.45" strokeWidth="1.5" />
        </g>
      );
    case 'KEMASAN':
      return (
        <g {...s} strokeLinejoin="round">
          {[
            [700, 60],
            [840, 110],
            [960, 40],
          ].map(([x, y]) => (
            <g key={`${x}`} transform={`translate(${x} ${y})`}>
              <path d="M0 30l52-26 52 26-52 26z" />
              <path d="M0 30v60l52 26V56M104 30v60l-52 26" />
            </g>
          ))}
        </g>
      );
    case 'GELOMBANG':
      return (
        <g {...s}>
          {[30, 70, 110, 150, 190].map((y) => (
            <path key={y} d={`M560 ${y}c45-24 90-24 135 0s90 24 135 0 90-24 135 0 90 24 135 0`} />
          ))}
        </g>
      );
  }
}

export function UserBanner({ motif, color, photoUrl, className, rounded }: { motif: Motif; color: IdentityColor; photoUrl?: string | null; className?: string; rounded?: string }) {
  const c = IDENTITY_COLORS[color];
  return (
    <div className={clsx('relative overflow-hidden', rounded, className)} style={{ background: c.base }} aria-hidden="true">
      {photoUrl ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photoUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
          <span className="absolute inset-0 bg-black/12" />
        </>
      ) : (
        <svg className="absolute inset-0 h-full w-full" viewBox="0 0 1100 220" preserveAspectRatio="xMaxYMid slice">
          <MotifArt motif={motif} line={c.line} />
        </svg>
      )}
    </div>
  );
}

const STATUS_DOT: Record<WorkStatus, string> = { ON_DUTY: '#1A8147', BREAK: '#A35F00', LEAVE: '#9097A6' };

export function UserAvatar({
  name,
  color,
  photoUrl,
  size = 40,
  ring,
  status,
  className,
  decorative,
}: {
  name: string;
  color: IdentityColor;
  photoUrl?: string | null;
  size?: number;
  ring?: boolean;
  status?: WorkStatus;
  className?: string;
  /** Next to the visible name (e.g. a card): hide from screen readers so the name isn't read twice. */
  decorative?: boolean;
}) {
  const c = IDENTITY_COLORS[color];
  const dot = Math.max(10, Math.round(size / 6));
  return (
    <span
      aria-hidden={decorative || undefined}
      className={clsx('relative inline-flex shrink-0 items-center justify-center rounded-full font-semibold select-none', className)}
      style={{ width: size, height: size, background: c.base, color: color === 'MALAM' ? '#A3D30F' : c.ink, fontSize: Math.round(size * 0.36), boxShadow: ring ? '0 0 0 4px var(--surface, #fff)' : undefined }}
    >
      {photoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photoUrl} alt={name} className="h-full w-full rounded-full object-cover" />
      ) : (
        <span aria-label={name}>{initials(name)}</span>
      )}
      {status && size >= 56 ? <span title={status} className="absolute rounded-full border-[3px] border-surface" style={{ width: dot + 6, height: dot + 6, right: size * 0.04, bottom: size * 0.04, background: STATUS_DOT[status] }} /> : null}
    </span>
  );
}

export const MOTIF_ICON: Record<Motif, string> = {
  RAK: 'M1 1h26v14H1zM1 8h26M10 1v14M19 1v14',
  JALUR: 'M1 14C8 14 9 3 16 3s8 8 11 6',
  KONTUR: 'M9 8a5 3 0 1 0 10 0a5 3 0 1 0-10 0M4 8a10 6 0 1 0 20 0a10 6 0 1 0-20 0',
  TITIK: 'M4 4h.01M11 4h.01M18 4h.01M25 4h.01M4 12h.01M11 12h.01M18 12h.01M25 12h.01',
  KEMASAN: 'M7 4l7-3 7 3-7 3zM7 4v8l7 3V7M21 4v8l-7 3',
  GELOMBANG: 'M1 5c4-3 9-3 13 0s9 3 13 0M1 11c4-3 9-3 13 0s9 3 13 0',
};
