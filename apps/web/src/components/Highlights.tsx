'use client';
/**
 * Highlights: every four, six and wicket, with an auto-playing reel that
 * replays each shot on the ground. Filters by kind and innings.
 */
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Clapperboard, Pause, Play } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { FIELD, SHOT_COLORS, hasShot, regionName, shotKind, shotPoint, sixMetres } from '@/lib/cricket';
import { cn } from '@/lib/format';
import { highlightKind, highlights, type HighlightFilter } from '@/lib/insights';
import type { BallEvent, Team } from '@/lib/types';
import { arcPath } from './FieldView';
import { Ground } from './Ground';
import { PlayerLink } from './PlayerCard';
import { EmptyState, LoadingSkeleton } from './ui';

const FILTERS: Array<{ id: HighlightFilter; label: string; color: string }> = [
  { id: 'all', label: 'All', color: '#F5F7FA' },
  { id: 'six', label: 'Sixes', color: SHOT_COLORS.six },
  { id: 'four', label: 'Fours', color: SHOT_COLORS.four },
  { id: 'wicket', label: 'Wickets', color: SHOT_COLORS.wicket },
];
const STEP_MS = 2800;

export function Highlights({ balls, teams, innings, loading }: { balls: BallEvent[]; teams: Team[]; innings: Array<{ number: number; team: string }>; loading?: boolean }) {
  const reduce = useReducedMotion();
  const names = useMemo(() => new Map(teams.flatMap((t) => t.players.map((p) => [p.id, p.name] as const))), [teams]);
  const [filter, setFilter] = useState<HighlightFilter>('all');
  const [inn, setInn] = useState<number | 0>(0);
  const list = useMemo(() => highlights(balls, filter, inn || undefined), [balls, filter, inn]);
  const counts = useMemo(() => {
    const scoped = highlights(balls, 'all', inn || undefined);
    return { all: scoped.length, six: scoped.filter((b) => highlightKind(b) === 'six').length, four: scoped.filter((b) => highlightKind(b) === 'four').length, wicket: scoped.filter((b) => b.wicket).length };
  }, [balls, inn]);

  // `null` follows the newest highlight as balls arrive; a number is a pick
  const [picked, setPicked] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const idx = picked === null ? Math.max(0, list.length - 1) : Math.min(picked, Math.max(0, list.length - 1));
  const setIdx = (f: number | ((i: number) => number)) => setPicked(typeof f === 'function' ? f(idx) : f);
  useEffect(() => {
    setPicked(null);
    setPlaying(false);
  }, [filter, inn]);
  useEffect(() => {
    if (!playing || list.length < 2) return;
    const t = setInterval(() => setPicked((i) => ((i ?? list.length - 1) + 1) % list.length), STEP_MS);
    return () => clearInterval(t);
  }, [playing, list.length]);

  if (loading) return <LoadingSkeleton lines={6} className="p-6" />;
  const current = list[idx];

  return (
    <div className="space-y-5 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Highlight type">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={cn('flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition', filter === f.id ? 'border-transparent bg-white/10 text-ink' : 'border-line text-ink-muted hover:text-ink')}
            >
              <span className="h-2 w-2 rounded-full" style={{ background: f.color }} />
              {f.label}
              <span className="tnum rounded bg-black/30 px-1.5 text-[10px] text-ink-muted">{counts[f.id]}</span>
            </button>
          ))}
        </div>
        {innings.length > 1 && (
          <div className="flex gap-1 rounded-full border border-line p-0.5 text-xs" role="group" aria-label="Innings">
            {[{ number: 0, team: 'Both' }, ...innings].map((i) => (
              <button key={i.number} type="button" aria-pressed={inn === i.number} onClick={() => setInn(i.number)} className={cn('rounded-full px-2.5 py-1 font-semibold transition', inn === i.number ? 'bg-accent text-bg' : 'text-ink-muted hover:text-ink')}>
                {i.team}
              </button>
            ))}
          </div>
        )}
      </div>

      {list.length === 0 ? (
        <EmptyState icon={<Clapperboard className="h-6 w-6" />} title="No highlights yet" message="Fours, sixes and wickets appear here as they happen." />
      ) : (
        <>
          {/* the reel */}
          <div className="grid gap-4 overflow-clip rounded-3xl border border-line bg-gradient-to-br from-[#0d1a17] via-bg-2 to-bg-2 p-4 md:grid-cols-[260px_minmax(0,1fr)]">
            <div className="relative mx-auto aspect-square w-full max-w-[260px]">
              <Ground className="h-full w-full drop-shadow-[0_16px_32px_rgba(0,0,0,.45)]" labels={false}>
                <AnimatePresence mode="wait">
                  {current && hasShot(current) && (() => {
                    const p = shotPoint(current.shotAngle, current.shotDistance);
                    const c = SHOT_COLORS[shotKind(current)];
                    return (
                      <motion.g key={current.seq} initial={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.2 } }}>
                        <motion.path d={arcPath(p.x, p.y, current.isSix || current.wicket)} fill="none" stroke={c} strokeWidth="1.6" strokeLinecap="round" style={{ filter: `drop-shadow(0 0 4px ${c})` }} initial={{ pathLength: reduce ? 1 : 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9, ease: [0.2, 0.7, 0.3, 1] }} />
                        <motion.circle cx={p.x} cy={p.y} r="3" fill={c} stroke="#fff" strokeWidth="0.6" initial={{ scale: reduce ? 1 : 0 }} animate={{ scale: 1 }} transition={{ delay: reduce ? 0 : 0.8, type: 'spring', stiffness: 500, damping: 16 }} style={{ transformOrigin: `${p.x}px ${p.y}px` }} />
                        {!reduce && <motion.circle cx={p.x} cy={p.y} r="2" fill="none" stroke={c} strokeWidth="0.8" initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: [0.4, 3.4], opacity: [0.9, 0] }} transition={{ delay: 0.85, duration: 1.1 }} style={{ transformOrigin: `${p.x}px ${p.y}px` }} />}
                      </motion.g>
                    );
                  })()}
                </AnimatePresence>
                {current && current.wicket && !hasShot(current) && (
                  <motion.g key={`w${current.seq}`} initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} style={{ transformOrigin: `${FIELD.batter.x}px ${FIELD.batter.y}px` }}>
                    <circle cx={FIELD.batter.x} cy={FIELD.batter.y - 3} r="9" fill={SHOT_COLORS.wicket} fillOpacity="0.18" stroke={SHOT_COLORS.wicket} strokeWidth="0.8" />
                    <text x={FIELD.batter.x} y={FIELD.batter.y - 0.5} textAnchor="middle" fontSize="7" fontWeight="900" fill={SHOT_COLORS.wicket}>W</text>
                  </motion.g>
                )}
                <circle cx={FIELD.batter.x} cy={FIELD.batter.y} r="1.9" fill="#F5F7FA" stroke="#080B12" strokeWidth="0.5" />
              </Ground>
            </div>

            <div className="flex min-w-0 flex-col justify-between gap-4">
              <AnimatePresence mode="wait">
                {current && (
                  <motion.div key={current.seq} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.25 }} className="min-w-0">
                    <div className="flex items-center gap-2">
                      <KindBadge b={current} />
                      <span className="tnum text-sm font-semibold text-ink-muted">{current.label}</span>
                      <span className="tnum ml-auto text-xs text-ink-faint">{current.score.runs}/{current.score.wickets} ({current.score.overs})</span>
                    </div>
                    <p className="mt-3 font-display text-lg font-bold leading-snug text-ink sm:text-xl">{current.commentary ?? current.description}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-x-1.5 text-sm text-ink-muted">
                      <PlayerLink id={current.bowlerId} name={names.get(current.bowlerId) ?? 'Bowler'} /> <span>to</span>
                      <PlayerLink id={current.strikerId} name={names.get(current.strikerId) ?? 'Batter'} className="font-semibold text-ink" />
                      {hasShot(current) && <span className="text-ink-faint">· {regionName(current.shotAngle)}{current.isSix ? ` · est. ${sixMetres(current.shotDistance)} m` : ''}</span>}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <div>
                <div className="mb-3 flex gap-0.5" aria-hidden>
                  {list.map((b, i) => (
                    <button key={b.seq} type="button" tabIndex={-1} onClick={() => setIdx(i)} className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                      {i < idx && <span className="block h-full w-full" style={{ background: SHOT_COLORS[shotKind(b)] }} />}
                      {i === idx && (
                        <motion.span key={`${b.seq}-${playing}`} className="block h-full" style={{ background: SHOT_COLORS[shotKind(b)] }} initial={{ width: playing ? '0%' : '100%' }} animate={{ width: '100%' }} transition={{ duration: playing ? STEP_MS / 1000 : 0, ease: 'linear' }} />
                      )}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" aria-label="Previous highlight" onClick={() => setIdx((i) => (i - 1 + list.length) % list.length)} className="grid h-9 w-9 place-items-center rounded-full border border-line text-ink-muted transition hover:text-ink"><ChevronLeft className="h-4 w-4" /></button>
                  <button type="button" aria-label={playing ? 'Pause reel' : 'Play reel'} onClick={() => { if (!playing && idx === list.length - 1) setIdx(0); setPlaying((p) => !p); }} className="flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-accent px-4 text-sm font-bold text-bg shadow-[0_0_24px_rgba(0,229,168,.35)] transition hover:brightness-110">
                    {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                    {playing ? 'Pause' : 'Play reel'}
                  </button>
                  <button type="button" aria-label="Next highlight" onClick={() => setIdx((i) => (i + 1) % list.length)} className="grid h-9 w-9 place-items-center rounded-full border border-line text-ink-muted transition hover:text-ink"><ChevronRight className="h-4 w-4" /></button>
                  <span className="tnum ml-auto text-xs text-ink-faint">{idx + 1} / {list.length}</span>
                </div>
              </div>
            </div>
          </div>

          {/* the list, newest first */}
          <ol className="grid gap-2 sm:grid-cols-2" aria-label="Highlights list">
            <AnimatePresence initial={false}>
              {[...list].reverse().slice(0, 40).map((b) => {
                const i = list.indexOf(b);
                return (
                  <motion.li key={b.seq} layout initial={{ opacity: 0, y: 10, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
                    <button type="button" onClick={() => { setIdx(i); setPlaying(false); }} className={cn('group flex w-full items-center gap-3 rounded-2xl border px-3 py-2.5 text-left transition', i === idx ? 'border-accent/50 bg-accent/5' : 'border-line hover:border-white/20 hover:bg-white/[.03]')}>
                      <KindBadge b={b} compact />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-ink">{names.get(b.strikerId) ?? 'Batter'}{b.wicket && b.dismissalType ? ` · ${b.dismissalType.replace('_', ' ').toLowerCase()}` : ''}</div>
                        <div className="tnum truncate text-xs text-ink-muted">{b.label} · {names.get(b.bowlerId)?.split(' ').pop()} · {b.score.runs}/{b.score.wickets}</div>
                      </div>
                      <Play className="h-3.5 w-3.5 shrink-0 text-ink-faint transition group-hover:text-accent" />
                    </button>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ol>
        </>
      )}
    </div>
  );
}

function KindBadge({ b, compact }: { b: BallEvent; compact?: boolean }) {
  const k = highlightKind(b) ?? 'four';
  const c = SHOT_COLORS[k];
  const text = k === 'six' ? '6' : k === 'four' ? '4' : 'W';
  return (
    <span className={cn('tnum grid shrink-0 place-items-center rounded-full border font-black', compact ? 'h-8 w-8 text-sm' : 'h-9 w-9 text-base')} style={{ color: c, borderColor: `${c}66`, background: `${c}1a`, boxShadow: `0 0 18px ${c}33` }}>
      {text}
    </span>
  );
}
