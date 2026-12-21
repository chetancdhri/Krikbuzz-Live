'use client';
/**
 * Top-down cricket ground used by the ball tracker and wagon wheels:
 * mowing stripes, the 30-yard ring, pitch, creases and stumps, under
 * floodlight glow. Children are drawn in the same 200×200 space.
 */
import { useId, type ReactNode } from 'react';
import { FIELD } from '@/lib/cricket';

export function Ground({ children, className, labels = true }: { children?: ReactNode; className?: string; labels?: boolean }) {
  const id = useId().replace(/:/g, '');
  const { cx, cy, rope, ring } = FIELD;
  return (
    <svg viewBox="0 0 200 200" className={className} role="img" aria-label="Cricket field">
      <defs>
        <radialGradient id={`turf-${id}`} cx="50%" cy="45%" r="55%">
          <stop offset="0%" stopColor="#1f7a4a" />
          <stop offset="70%" stopColor="#14583a" />
          <stop offset="100%" stopColor="#0d3f2a" />
        </radialGradient>
        <pattern id={`stripes-${id}`} width="16" height="200" patternUnits="userSpaceOnUse">
          <rect width="8" height="200" fill="#ffffff" fillOpacity="0.035" />
        </pattern>
        <radialGradient id={`light-${id}`} cx="50%" cy="0%" r="80%">
          <stop offset="0%" stopColor="#fff8e1" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#fff8e1" stopOpacity="0" />
        </radialGradient>
        <clipPath id={`clip-${id}`}>
          <circle cx={cx} cy={cy} r={rope + 3} />
        </clipPath>
      </defs>

      {/* stands */}
      <circle cx={cx} cy={cy} r={98} fill="#0b1220" stroke="rgba(148,163,184,.14)" strokeWidth="0.6" />
      <circle cx={cx} cy={cy} r={93} fill="none" stroke="rgba(148,163,184,.08)" strokeWidth="5" strokeDasharray="1.2 1.6" />

      <g clipPath={`url(#clip-${id})`}>
        <circle cx={cx} cy={cy} r={rope + 3} fill={`url(#turf-${id})`} />
        <rect x="0" y="0" width="200" height="200" fill={`url(#stripes-${id})`} />
        <ellipse cx={30} cy={10} rx={80} ry={70} fill={`url(#light-${id})`} />
        <ellipse cx={170} cy={10} rx={80} ry={70} fill={`url(#light-${id})`} />
      </g>

      {/* rope + ring */}
      <circle cx={cx} cy={cy} r={rope} fill="none" stroke="#e2f7ee" strokeOpacity="0.55" strokeWidth="0.9" />
      <circle cx={cx} cy={cy} r={ring} fill="none" stroke="#e2f7ee" strokeOpacity="0.28" strokeWidth="0.5" strokeDasharray="2 2" />

      {/* pitch */}
      <rect x={cx - 4.2} y={cy - 17} width="8.4" height="34" rx="0.8" fill="#c9b07a" fillOpacity="0.85" />
      <rect x={cx - 4.2} y={cy - 17} width="8.4" height="34" rx="0.8" fill="none" stroke="#000" strokeOpacity="0.12" strokeWidth="0.3" />
      <line x1={cx - 5.5} x2={cx + 5.5} y1={cy - 12.5} y2={cy - 12.5} stroke="#fff" strokeOpacity="0.8" strokeWidth="0.35" />
      <line x1={cx - 5.5} x2={cx + 5.5} y1={cy + 12.5} y2={cy + 12.5} stroke="#fff" strokeOpacity="0.8" strokeWidth="0.35" />
      {[-1, 0, 1].map((i) => (
        <g key={i}>
          <circle cx={cx + i * 0.9} cy={cy - 15} r="0.35" fill="#fff" />
          <circle cx={cx + i * 0.9} cy={cy + 15} r="0.35" fill="#fff" />
        </g>
      ))}

      {labels && (
        <g fontSize="5" fill="#e2f7ee" fillOpacity="0.35" fontWeight="700" textAnchor="middle" letterSpacing="0.6">
          <text x={cx + 66} y={cy + 2}>OFF</text>
          <text x={cx - 66} y={cy + 2}>LEG</text>
        </g>
      )}
      {children}
    </svg>
  );
}
