'use client';
import { AnimatePresence, motion } from 'framer-motion';
import { MapPin, Target, Users } from 'lucide-react';
import { cn } from '@/lib/format';
import type { ReactNode } from 'react';
import type { MatchListItem, Scoreboard as SB } from '@/lib/types';
import { CurrentBatsmen } from './CurrentBatsmen';
import { CurrentBowler } from './CurrentBowler';
import { OverProgress } from './OverProgress';
import { BallTimeline } from './BallTimeline';
import { LiveIndicator, TeamBadge } from './ui';

function AnimatedNumber({ value, className }: { value: number | string; className?: string }) {
  return (
    <span className={cn('relative inline-flex overflow-hidden', className)}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={String(value)} initial={{ y: '60%', opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: '-60%', opacity: 0 }} transition={{ type: 'spring', stiffness: 380, damping: 30 }}>
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

export function Scoreboard({ sb, match, online, overlay, actions }: { sb: SB; match: MatchListItem; online: number; overlay?: ReactNode; actions?: ReactNode }) {
  const live = sb.status === 'LIVE';
  const other = sb.innings.find((i) => i.number !== sb.currentInnings);

  return (
    <section className="glass relative overflow-clip rounded-3xl" aria-label="Scoreboard">
      <div className="pointer-events-none absolute inset-0 opacity-60" style={{ background: `radial-gradient(600px 240px at 0% 0%, ${sb.battingTeam.color}22, transparent 60%), radial-gradient(500px 220px at 100% 0%, ${sb.bowlingTeam.color}1a, transparent 60%)` }} />
      {/* stadium floodlights */}
      <div className="pointer-events-none absolute -left-24 -top-32 h-80 w-80 animate-floodlight rounded-full opacity-40" style={{ background: 'conic-gradient(from 140deg at 50% 50%, transparent 0deg, rgba(255,248,225,.16) 20deg, transparent 50deg)' }} />
      <div className="pointer-events-none absolute -right-24 -top-32 h-80 w-80 animate-floodlight rounded-full opacity-40 [animation-delay:-4s]" style={{ background: 'conic-gradient(from 170deg at 50% 50%, transparent 0deg, rgba(255,248,225,.16) 20deg, transparent 50deg)' }} />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-[repeating-linear-gradient(90deg,rgba(0,229,168,.035)_0_28px,transparent_28px_56px)] [mask-image:linear-gradient(to_top,black,transparent)]" />
      {overlay}

      <div className="relative p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {live ? <LiveIndicator /> : sb.status === 'PAUSED' ? <LiveIndicator label="PAUSED" tone="paused" /> : <LiveIndicator label={sb.status === 'COMPLETED' ? 'RESULT' : 'UPCOMING'} tone="done" />}
            <span className="text-xs text-ink-muted">{match.format} · Innings {sb.currentInnings} of 2</span>
          </div>
          <div className="flex items-center gap-4 text-xs text-ink-muted">
            <span className="hidden items-center gap-1.5 sm:flex"><MapPin className="h-3.5 w-3.5" />{match.venue}</span>
            <span className="flex items-center gap-1.5"><Users className="h-3.5 w-3.5 text-accent" /><span className="tnum">{online.toLocaleString()}</span> watching</span>
            {actions}
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-end">
          <div className="flex items-center gap-4 sm:gap-5">
            <TeamBadge team={sb.battingTeam} size="xl" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm font-semibold text-ink-muted">
                {sb.battingTeam.name}
                <span className="rounded-md bg-accent/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-accent">Batting</span>
              </div>
              <div className="tnum mt-1 flex flex-wrap items-baseline gap-x-3 font-display">
                <span className="whitespace-nowrap text-5xl font-black tracking-tighter sm:text-6xl">
                  <AnimatedNumber value={sb.runs} />
                  <span className="text-ink-faint">/</span>
                  <AnimatedNumber value={sb.wickets} />
                </span>
                <span className="whitespace-nowrap text-xl font-semibold text-ink-muted">
                  (<AnimatedNumber value={sb.overs} /> <span className="text-sm">/ {sb.oversPerInnings} ov</span>)
                </span>
              </div>
              {other && (
                <div className="mt-1.5 text-sm text-ink-muted">
                  {other.battingTeam.shortName} <span className="tnum font-semibold text-ink">{other.runs}/{other.wickets}</span> ({other.overs})
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 rounded-2xl border border-line bg-black/20 p-4">
            <div>
              <div className="label">CRR</div>
              <div className="tnum mt-1 text-2xl font-bold">{sb.runRate.toFixed(2)}</div>
            </div>
            <div>
              <div className="label">RRR</div>
              <div className={cn('tnum mt-1 text-2xl font-bold', sb.requiredRunRate != null && sb.requiredRunRate > sb.runRate ? 'text-danger' : 'text-accent')}>
                {sb.requiredRunRate != null ? sb.requiredRunRate.toFixed(2) : '—'}
              </div>
            </div>
            <div>
              <div className="label flex items-center gap-1"><Target className="h-3 w-3" />Target</div>
              <div className="tnum mt-1 text-2xl font-bold text-gold">{sb.target ?? '—'}</div>
            </div>
          </div>
        </div>

        <div className={cn('mt-5 rounded-xl px-4 py-2.5 text-sm font-semibold', sb.status === 'COMPLETED' ? 'bg-gold/10 text-gold' : 'bg-white/[0.04] text-ink')}>
          {sb.statusText}
          <span className="ml-2 text-xs font-normal text-ink-muted">vs {sb.bowlingTeam.name}</span>
        </div>

        {sb.status !== 'COMPLETED' && (
          <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <CurrentBatsmen sb={sb} />
            <CurrentBowler sb={sb} />
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
          <BallTimeline chips={sb.lastSix} />
          <OverProgress sb={sb} />
        </div>
      </div>
    </section>
  );
}
