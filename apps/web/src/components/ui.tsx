'use client';
import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn, initials } from '@/lib/format';
import type { BallChip, TeamRef } from '@/lib/types';

export function LiveIndicator({ label = 'LIVE', tone = 'live', className }: { label?: string; tone?: 'live' | 'paused' | 'done'; className?: string }) {
  const color = tone === 'live' ? 'bg-danger' : tone === 'paused' ? 'bg-gold' : 'bg-ink-faint';
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/30 px-2.5 py-1 text-[10px] font-bold tracking-[0.16em]', className)}>
      <span className="relative flex h-2 w-2">
        {tone === 'live' && <span className={cn('absolute inline-flex h-full w-full rounded-full animate-ring', color)} />}
        <span className={cn('relative inline-flex h-2 w-2 rounded-full', color, tone === 'live' && 'animate-pulseDot')} />
      </span>
      {label}
    </span>
  );
}

export function TeamBadge({ team, size = 'md' }: { team: TeamRef; size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  const s = { sm: 'h-7 w-7 text-[10px]', md: 'h-10 w-10 text-xs', lg: 'h-14 w-14 text-base', xl: 'h-20 w-20 text-xl' }[size];
  return (
    <span
      className={cn('relative inline-flex shrink-0 items-center justify-center rounded-2xl font-black tracking-tight text-bg shadow-lg', s)}
      style={{ background: `linear-gradient(140deg, ${team.color}, ${team.color}AA)`, boxShadow: `0 10px 30px -12px ${team.color}` }}
      aria-label={team.name}
    >
      {team.shortName ?? initials(team.name)}
    </span>
  );
}

const chipStyle: Record<BallChip['kind'], string> = {
  dot: 'bg-white/5 text-ink-muted border-white/10',
  run: 'bg-sky/10 text-sky border-sky/30',
  four: 'bg-accent/15 text-accent border-accent/40',
  six: 'bg-gold/15 text-gold border-gold/50',
  wicket: 'bg-danger/20 text-danger border-danger/50',
  extra: 'bg-white/5 text-ink border-white/15',
};

export function BallChipView({ chip, size = 'md' }: { chip: BallChip; size?: 'sm' | 'md' }) {
  return (
    <span
      title={`seq ${chip.seq}`}
      className={cn(
        'tnum inline-flex items-center justify-center rounded-full border font-bold',
        size === 'md' ? 'h-9 min-w-9 px-1.5 text-xs' : 'h-7 min-w-7 px-1 text-[10px]',
        chipStyle[chip.kind],
      )}
    >
      {chip.label === '0' ? '•' : chip.label}
    </span>
  );
}

export function LoadingSkeleton({ className, lines = 3 }: { className?: string; lines?: number }) {
  return (
    <div className={cn('space-y-3', className)} aria-busy="true" aria-label="Loading">
      {Array.from({ length: lines }).map((_, i) => (
        <div key={i} className="skeleton h-4" style={{ width: `${90 - i * 12}%` }} />
      ))}
    </div>
  );
}

export function ErrorState({ title = 'Something went wrong', message, onRetry }: { title?: string; message?: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 rounded-2xl border border-danger/20 bg-danger/5 px-6 py-10 text-center">
      <AlertTriangle className="h-7 w-7 text-danger" />
      <div className="font-semibold">{title}</div>
      {message && <p className="max-w-sm text-sm text-ink-muted">{message}</p>}
      {onRetry && (
        <button onClick={onRetry} className="btn-ghost mt-1">
          <RefreshCw className="h-4 w-4" /> Try again
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title, message, icon, action }: { title: string; message?: string; icon?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
      <div className="mb-1 rounded-2xl border border-line bg-white/[0.03] p-3 text-ink-muted">{icon ?? <Inbox className="h-6 w-6" />}</div>
      <div className="font-semibold">{title}</div>
      {message && <p className="max-w-sm text-sm text-ink-muted">{message}</p>}
      {action}
    </div>
  );
}

export function Stat({ label, value, accent, sub }: { label: string; value: ReactNode; accent?: string; sub?: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="label">{label}</div>
      <div className={cn('tnum mt-1 text-lg font-bold', accent)}>{value}</div>
      {sub && <div className="text-xs text-ink-muted">{sub}</div>}
    </div>
  );
}

export function SectionTitle({ children, right, icon }: { children: ReactNode; right?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 font-display text-lg font-bold tracking-tight">
        {icon}
        {children}
      </h2>
      {right}
    </div>
  );
}

/** Spinning cricket ball, for loading states. */
export function CricketBallLoader({ className, label = 'Loading' }: { className?: string; label?: string }) {
  return (
    <div className={cn('flex h-fit w-fit flex-col items-center gap-3', className)} role="status" aria-label={label}>
      <div className="relative h-14 w-14">
        <span className="absolute inset-x-1 -bottom-2 h-2 animate-ballShadow rounded-full bg-black/50 blur-[3px]" />
        <svg viewBox="0 0 48 48" className="h-14 w-14 animate-ballBounce">
          <defs>
            <radialGradient id="ldr" cx="35%" cy="30%" r="70%"><stop offset="0%" stopColor="#ff6b6b" /><stop offset="60%" stopColor="#c81e1e" /><stop offset="100%" stopColor="#5c0b0b" /></radialGradient>
          </defs>
          <g className="origin-center animate-spin [animation-duration:1.1s]">
            <circle cx="24" cy="24" r="21" fill="url(#ldr)" />
            <path d="M10 9c6 6 6 24 0 30M38 9c-6 6-6 24 0 30" stroke="#fde6d0" strokeWidth="1.6" strokeDasharray="2.2 2" fill="none" />
          </g>
        </svg>
      </div>
      <span className="text-xs font-semibold text-ink-muted">{label}</span>
    </div>
  );
}
