'use client';
import { motion } from 'framer-motion';
import { ArrowDownUp, Bot, Mic2, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { clock, cn } from '@/lib/format';
import type { BallEvent, Team } from '@/lib/types';
import { EmptyState, LoadingSkeleton } from './ui';

function chipFor(b: BallEvent) {
  if (b.wicket) return { label: 'W', cls: 'bg-danger text-white' };
  if (b.extraType === 'WIDE') return { label: `${b.extras}wd`, cls: 'bg-white/10 text-ink' };
  if (b.extraType === 'NO_BALL') return { label: `nb${b.batRuns ? '+' + b.batRuns : ''}`, cls: 'bg-white/10 text-ink' };
  if (b.extraType === 'BYE') return { label: `${b.extras}b`, cls: 'bg-white/10 text-ink' };
  if (b.extraType === 'LEG_BYE') return { label: `${b.extras}lb`, cls: 'bg-white/10 text-ink' };
  if (b.isSix) return { label: '6', cls: 'bg-gold text-bg' };
  if (b.isBoundary) return { label: '4', cls: 'bg-accent text-bg' };
  if (b.batRuns === 0) return { label: '•', cls: 'bg-white/5 text-ink-muted' };
  return { label: String(b.batRuns), cls: 'bg-sky/20 text-sky' };
}

export function CommentaryFeed({ balls, teams, loading }: { balls: BallEvent[]; teams: Team[]; loading?: boolean }) {
  const [latestFirst, setLatestFirst] = useState(true);
  const [limit, setLimit] = useState(60);
  // Only rows that arrive after the first paint animate in.
  const fresh = useRef(false);
  useEffect(() => { if (!loading) fresh.current = true; }, [loading]);
  const names = useMemo(() => new Map(teams.flatMap((t) => t.players.map((p) => [p.id, p.name] as const))), [teams]);

  const ordered = useMemo(() => {
    const list = latestFirst ? [...balls].reverse() : balls;
    return latestFirst ? list.slice(0, limit) : list.slice(Math.max(0, list.length - limit));
  }, [balls, latestFirst, limit]);

  if (loading) return <LoadingSkeleton lines={6} className="p-6" />;
  if (!balls.length) return <EmptyState icon={<Mic2 className="h-6 w-6" />} title="Waiting for the first ball" message="Ball-by-ball commentary appears here the moment play starts." />;

  return (
    <div>
      <div className="flex items-center justify-between border-b border-line px-4 py-3 sm:px-5">
        <span className="text-xs text-ink-muted"><span className="tnum font-semibold text-ink">{balls.length}</span> deliveries</span>
        <button onClick={() => setLatestFirst((v) => !v)} className="btn-ghost h-8 !px-3 text-xs" aria-label="Toggle order">
          <ArrowDownUp className="h-3.5 w-3.5" /> {latestFirst ? 'Latest first' : 'Chronological'}
        </button>
      </div>
      {!latestFirst && balls.length > limit && (
        <button className="w-full py-3 text-xs font-semibold text-accent hover:underline" onClick={() => setLimit((l) => l + 120)}>Show earlier deliveries</button>
      )}
      <ol className="divide-y divide-line">
          {ordered.map((b, i) => {
            const chip = chipFor(b);
            const big = b.wicket || (b.isBoundary && b.extraType === 'NONE');
            const prev = ordered[i - 1];
            const overBreak = latestFirst && prev && (prev.over !== b.over || prev.innings !== b.innings);
            return (
              <motion.li
                key={b.seq}
                initial={fresh.current ? { opacity: 0, x: big ? -8 : 0 } : false}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.35, ease: 'easeOut' }}
                className={cn(
                  'relative flex gap-3 px-4 py-3.5 sm:gap-4 sm:px-5',
                  b.wicket && 'bg-danger/[0.07]',
                  b.isSix && b.extraType === 'NONE' && 'bg-gold/[0.06]',
                  b.isBoundary && !b.isSix && b.extraType === 'NONE' && 'bg-accent/[0.05]',
                  overBreak && 'border-t-2 border-t-white/10',
                )}
              >
                {big && <span className={cn('absolute inset-y-0 left-0 w-1', b.wicket ? 'bg-danger' : b.isSix ? 'bg-gold' : 'bg-accent')} />}
                <div className="flex w-12 shrink-0 flex-col items-center gap-1.5">
                  <span className="tnum text-xs font-bold text-ink-muted">{b.label}</span>
                  <span className={cn('tnum flex h-8 min-w-8 items-center justify-center rounded-full px-1.5 text-xs font-black', chip.cls)}>{chip.label}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                    <span className="font-semibold">{names.get(b.bowlerId) ?? 'Bowler'} to {names.get(b.strikerId) ?? 'Batter'}</span>
                    {b.wicket && <span className="text-xs font-black tracking-wider text-danger">WICKET</span>}
                    {b.isSix && b.extraType === 'NONE' && <span className="text-xs font-black tracking-wider text-gold">SIX</span>}
                    {b.isBoundary && !b.isSix && b.extraType === 'NONE' && <span className="text-xs font-black tracking-wider text-accent">FOUR</span>}
                    <span className="tnum ml-auto text-[11px] text-ink-faint">{clock(b.timestamp)}</span>
                  </div>
                  {b.commentary ? (
                    <p className="mt-1 text-[15px] leading-relaxed text-ink">
                      {b.commentarySource === 'AI' && <Sparkles className="mr-1 inline h-3.5 w-3.5 -translate-y-px text-accent" aria-label="AI commentary" />}
                      {b.commentary}
                    </p>
                  ) : (
                    <p className="mt-1 flex items-center gap-2 text-sm text-ink-muted">
                      <Bot className="h-3.5 w-3.5 animate-pulse text-accent" /> <span className="skeleton inline-block h-3 w-48" />
                    </p>
                  )}
                  {b.commentary !== b.description && <p className="mt-1 text-xs text-ink-muted">{b.description}</p>}
                  <div className="tnum mt-1.5 text-[11px] text-ink-faint">
                    Score {b.score.runs}/{b.score.wickets} ({b.score.overs}) · {b.runs} run{b.runs === 1 ? '' : 's'}{b.extras ? ` · ${b.extras} extra${b.extras === 1 ? '' : 's'}` : ''}{!b.legalDelivery ? ' · not a legal delivery' : ''}
                  </div>
                </div>
              </motion.li>
            );
          })}
      </ol>
      {latestFirst && balls.length > limit && (
        <button className="w-full border-t border-line py-3 text-xs font-semibold text-accent hover:underline" onClick={() => setLimit((l) => l + 120)}>Show earlier deliveries</button>
      )}
    </div>
  );
}
