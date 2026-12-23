'use client';
/**
 * Win predictor: a tug-of-war bar between the two sides, a probability worm
 * through the chase, and projected totals in the first innings. A simple,
 * transparent model of runs, balls and wickets — labelled as an estimate.
 */
import { AnimatePresence, motion } from 'framer-motion';
import { Gauge, Info } from 'lucide-react';
import { useMemo } from 'react';
import { chaseWorm, firstInningsWorm, winEstimate } from '@/lib/cricket';
import type { BallEvent, Scoreboard } from '@/lib/types';
import { TeamBadge } from './ui';

function Pct({ value, color }: { value: number; color: string }) {
  return (
    <span className="tnum relative inline-flex overflow-hidden font-display text-3xl font-black tracking-tight" style={{ color }}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={value} initial={{ y: '70%', opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: '-70%', opacity: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 28 }}>
          {value}
        </motion.span>
      </AnimatePresence>
      <span className="ml-0.5 text-lg">%</span>
    </span>
  );
}

function Worm({ points, total, batColor, bowlColor, label }: { points: ReturnType<typeof chaseWorm>; total: number; batColor: string; bowlColor: string; label: string }) {
  const W = 280;
  const H = 72;
  const x = (lb: number) => (lb / total) * W;
  const y = (p: number) => H - (p / 100) * H;
  const d = points.map((p, i) => `${i ? 'L' : 'M'} ${x(p.legalBalls).toFixed(1)} ${y(p.pct).toFixed(1)}`).join(' ');
  const last = points[points.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full overflow-visible" role="img" aria-label={label}>
      <defs>
        <linearGradient id="worm-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={batColor} stopOpacity="0.35" />
          <stop offset="50%" stopColor={batColor} stopOpacity="0.02" />
          <stop offset="50%" stopColor={bowlColor} stopOpacity="0.02" />
          <stop offset="100%" stopColor={bowlColor} stopOpacity="0.35" />
        </linearGradient>
      </defs>
      <line x1="0" x2={W} y1={H / 2} y2={H / 2} stroke="rgba(148,163,184,.25)" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
      <path d={`${d} L ${x(last.legalBalls)} ${H / 2} L 0 ${H / 2} Z`} fill="url(#worm-fill)" />
      <motion.path d={d} fill="none" stroke="#F5F7FA" strokeWidth="1.6" vectorEffect="non-scaling-stroke" initial={false} animate={{ d }} transition={{ duration: 0.5 }} />
      {points.filter((p) => p.wicket).map((p) => (
        <circle key={p.seq} cx={x(p.legalBalls)} cy={y(p.pct)} r="2.6" fill="#FF5C7A" stroke="#080B12" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      ))}
      <circle cx={x(last.legalBalls)} cy={y(last.pct)} r="3.2" fill="#F5F7FA">
        <animate attributeName="r" values="3;5;3" dur="1.6s" repeatCount="indefinite" />
      </circle>
    </svg>
  );
}

export function WinPredictor({ sb, balls }: { sb: Scoreboard; balls: BallEvent[] }) {
  const est = winEstimate(sb);
  const worm = useMemo(
    () => (sb.target != null ? chaseWorm(balls, sb.target, sb.oversPerInnings) : firstInningsWorm(balls, sb.oversPerInnings)),
    [balls, sb.target, sb.oversPerInnings],
  );
  if (!est) return null;
  const bat = sb.battingTeam;
  const bowl = sb.bowlingTeam;

  return (
    <div className="relative flex h-full flex-col overflow-hidden rounded-3xl border border-line bg-surface/50 p-4">
      <div className="mb-3 flex items-center justify-between">
        <span className="label flex items-center gap-1.5"><Gauge className="h-3.5 w-3.5 text-gold" />Win predictor</span>
        <span className="group relative">
          <Info className="h-3.5 w-3.5 cursor-help text-ink-faint" />
          <span className="pointer-events-none absolute right-0 top-5 z-20 w-56 rounded-xl border border-line bg-bg-2 p-2.5 text-[11px] leading-relaxed text-ink-muted opacity-0 shadow-card transition group-hover:opacity-100">
            Statistical estimate from runs, balls and wickets in hand against a T20 par. Early in the first innings it stays close to even. Not an AI prediction and not betting advice.
          </span>
        </span>
      </div>

      <div className="flex items-end justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <TeamBadge team={bat} size="sm" />
          <div><div className="text-[11px] font-semibold text-ink-muted">{bat.shortName}</div><Pct value={est.battingPct} color={bat.color} /></div>
        </div>
        <div className="flex items-center gap-2.5 text-right">
          <div><div className="text-[11px] font-semibold text-ink-muted">{bowl.shortName}</div><Pct value={est.bowlingPct} color={bowl.color} /></div>
          <TeamBadge team={bowl} size="sm" />
        </div>
      </div>

      {/* tug of war */}
      <div className="relative mt-3 flex h-3 overflow-hidden rounded-full bg-white/5">
        <motion.div className="h-full" style={{ background: `linear-gradient(90deg, ${bat.color}, ${bat.color}cc)` }} initial={false} animate={{ width: `${est.battingPct}%` }} transition={{ type: 'spring', stiffness: 90, damping: 18 }} />
        <motion.div className="h-full flex-1" style={{ background: `linear-gradient(90deg, ${bowl.color}cc, ${bowl.color})` }} />
        <motion.span className="absolute top-1/2 h-5 w-1 -translate-y-1/2 rounded-full bg-white shadow-[0_0_10px_white]" initial={false} animate={{ left: `calc(${est.battingPct}% - 2px)` }} transition={{ type: 'spring', stiffness: 90, damping: 18 }} />
      </div>

      <div className="mt-4 flex-1">
        {est.mode === 'chase' && worm && worm.length > 1 ? (
          <>
            <div className="mb-1 flex justify-between text-[10px] uppercase tracking-wider text-ink-faint"><span>{bat.shortName} chase</span><span>{sb.runsNeeded} off {sb.ballsRemaining}</span></div>
            <Worm points={worm} total={sb.oversPerInnings * 6} batColor={bat.color} bowlColor={bowl.color} label={`${bat.shortName} win probability through the chase`} />
          </>
        ) : est.mode === 'first' && est.projected ? (
          <>
            <div className="mb-2 text-[10px] uppercase tracking-wider text-ink-faint">Projected total</div>
            <div className="grid grid-cols-4 gap-1.5">
              {est.projected.map((p, i) => (
                <motion.div key={p.label} layout className={i === 0 ? 'rounded-xl border border-accent/30 bg-accent/10 p-2 text-center' : 'rounded-xl bg-black/20 p-2 text-center'}>
                  <div className="tnum text-base font-black">{p.runs}</div>
                  <div className="text-[9px] font-semibold uppercase tracking-wide text-ink-faint">{p.label}</div>
                </motion.div>
              ))}
            </div>
            {worm.length > 1 && (
              <div className="mt-3">
                <div className="mb-1 flex justify-between text-[10px] uppercase tracking-wider text-ink-faint"><span>{bat.shortName} win % by ball</span><span>{bowl.shortName} ↓</span></div>
                <Worm points={worm} total={sb.oversPerInnings * 6} batColor={bat.color} bowlColor={bowl.color} label={`${bat.shortName} win probability through the first innings`} />
              </div>
            )}
          </>
        ) : (
          <div className="rounded-xl bg-black/20 p-3 text-xs text-ink-muted">{sb.result ?? sb.statusText}</div>
        )}
      </div>

      {est.mode !== 'done' && (
        <div className="mt-4 grid grid-cols-4 gap-1.5 border-t border-white/5 pt-3 text-center">
          {(est.mode === 'chase'
            ? [['Need', sb.runsNeeded], ['Balls', sb.ballsRemaining], ['Wkts left', 10 - sb.wickets], ['RRR', sb.requiredRunRate?.toFixed(2)]]
            : [['Runs', sb.runs], ['Balls left', sb.ballsRemaining], ['Wkts left', 10 - sb.wickets], ['CRR', sb.runRate.toFixed(2)]]
          ).map(([l, v]) => (
            <div key={l as string}>
              <div className="tnum text-sm font-black text-ink">{v ?? '—'}</div>
              <div className="text-[9px] font-semibold uppercase tracking-wide text-ink-faint">{l}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
