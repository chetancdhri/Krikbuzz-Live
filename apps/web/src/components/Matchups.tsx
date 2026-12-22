'use client';
/**
 * Batter vs bowler matchups for an innings, as a heatmap: each cell is the
 * runs a batter scored off a bowler, coloured by strike rate, with a red ring
 * where the bowler dismissed them. Built from the stored ball records.
 */
import { AnimatePresence, motion } from 'framer-motion';
import { Crosshair, Swords } from 'lucide-react';
import { useMemo, useState } from 'react';
import { cn } from '@/lib/format';
import { matchups, strikeRate, type Matchup } from '@/lib/insights';
import type { BallEvent, Team } from '@/lib/types';
import { PlayerLink } from './PlayerCard';
import { EmptyState, LoadingSkeleton } from './ui';

function cellColor(m: Matchup) {
  const sr = m.balls ? (m.runs * 100) / m.balls : 0;
  const base = sr >= 175 ? '#FFC857' : sr >= 125 ? '#00E5A8' : sr >= 75 ? '#35A7FF' : '#64748B';
  const alpha = Math.min(0.85, 0.18 + m.balls * 0.06);
  return { base, alpha };
}
const last = (n?: string) => n?.split(' ').slice(-1)[0] ?? '?';

export function Matchups({ balls, teams, innings, loading }: { balls: BallEvent[]; teams: Team[]; innings: Array<{ number: number; team: string }>; loading?: boolean }) {
  const names = useMemo(() => new Map(teams.flatMap((t) => t.players.map((p) => [p.id, p.name] as const))), [teams]);
  const [inn, setInn] = useState<number>(innings[innings.length - 1]?.number ?? 1);
  const data = useMemo(() => matchups(balls, inn), [balls, inn]);
  const [sel, setSel] = useState<{ bat: string; bowl: string } | null>(null);
  const selected = sel ? data.get(sel.bat, sel.bowl) : null;

  if (loading) return <LoadingSkeleton lines={6} className="p-6" />;

  return (
    <div className="space-y-5 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold"><Swords className="h-5 w-5 text-accent" />Batter vs bowler</h2>
        {innings.length > 1 && (
          <div className="flex gap-1 rounded-full border border-line p-0.5 text-xs" role="group" aria-label="Innings">
            {innings.map((i) => (
              <button key={i.number} type="button" aria-pressed={inn === i.number} onClick={() => { setInn(i.number); setSel(null); }} className={cn('rounded-full px-3 py-1 font-semibold transition', inn === i.number ? 'bg-accent text-bg' : 'text-ink-muted hover:text-ink')}>
                {i.team} batting
              </button>
            ))}
          </div>
        )}
      </div>

      {data.all.length === 0 ? (
        <EmptyState icon={<Crosshair className="h-6 w-6" />} title="No deliveries yet" message="Matchups fill in ball by ball." />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Duel title="Batter on top" tone="#FFC857" m={data.best.batter} names={names} />
            <Duel title="Bowler on top" tone="#35A7FF" m={data.best.bowler} names={names} />
          </div>

          <div className="scrollbar-none overflow-x-auto rounded-2xl border border-line">
            <table className="w-full border-separate border-spacing-1 p-2 text-xs">
              <caption className="sr-only">Runs (balls) each batter scored off each bowler</caption>
              <thead>
                <tr>
                  <th scope="col" className="sticky left-0 z-10 bg-surface/95 px-2 text-left font-semibold text-ink-faint backdrop-blur">Batter ↓ · Bowler →</th>
                  {data.bowlers.map((b) => <th key={b} scope="col" className="min-w-[64px] px-1 pb-1 text-center font-semibold text-ink-muted">{last(names.get(b))}</th>)}
                </tr>
              </thead>
              <tbody>
                {data.batters.map((bat, r) => (
                  <tr key={bat}>
                    <th scope="row" className="sticky left-0 z-10 max-w-[140px] truncate bg-surface/95 px-2 text-left font-semibold text-ink backdrop-blur">{names.get(bat)}</th>
                    {data.bowlers.map((bowl, c) => {
                      const m = data.get(bat, bowl);
                      if (!m) return <td key={bowl} className="h-11 rounded-lg bg-white/[.02]" />;
                      const { base, alpha } = cellColor(m);
                      const active = sel?.bat === bat && sel?.bowl === bowl;
                      return (
                        <td key={bowl} className="p-0">
                          <motion.button
                            type="button"
                            initial={{ opacity: 0, scale: 0.8 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={{ delay: (r + c) * 0.015 }}
                            whileHover={{ scale: 1.06 }}
                            onClick={() => setSel(active ? null : { bat, bowl })}
                            aria-label={`${names.get(bat)} against ${names.get(bowl)}: ${m.runs} runs off ${m.balls} balls${m.out ? ', dismissed' : ''}`}
                            className={cn('tnum relative grid h-11 w-full place-items-center rounded-lg font-bold text-ink transition', active && 'ring-2 ring-white')}
                            style={{ background: `color-mix(in srgb, ${base} ${Math.round(alpha * 100)}%, transparent)`, boxShadow: m.out ? 'inset 0 0 0 2px #FF5C7A' : undefined }}
                          >
                            <span className="leading-none">{m.runs}<span className="ml-0.5 text-[10px] font-medium text-ink/70">({m.balls})</span></span>
                            {m.out && <span className="absolute right-1 top-0.5 text-[9px] font-black text-[#FF5C7A]">W</span>}
                          </motion.button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-ink-muted">
            <span>Strike rate:</span>
            {[['#64748B', '< 75'], ['#35A7FF', '75–125'], ['#00E5A8', '125–175'], ['#FFC857', '175+']].map(([c, l]) => (
              <span key={l} className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded" style={{ background: c }} />{l}</span>
            ))}
            <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded ring-2 ring-inset ring-[#FF5C7A]" />dismissed</span>
          </div>

          <AnimatePresence>
            {selected && (
              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} className="rounded-2xl border border-line bg-white/[.03] p-4">
                <div className="mb-3 flex flex-wrap items-center gap-1.5 text-sm">
                  <PlayerLink id={selected.batterId} name={names.get(selected.batterId) ?? ''} className="font-bold text-ink" />
                  <span className="text-ink-faint">vs</span>
                  <PlayerLink id={selected.bowlerId} name={names.get(selected.bowlerId) ?? ''} className="font-bold text-ink" />
                </div>
                <div className="grid grid-cols-3 gap-3 text-center sm:grid-cols-6">
                  {[
                    ['Runs', selected.runs], ['Balls', selected.balls], ['SR', strikeRate(selected.runs, selected.balls)],
                    ['Dots', selected.dots], ['4s', selected.fours], ['6s', selected.sixes],
                  ].map(([l, v]) => (
                    <div key={l as string}><div className="tnum text-xl font-black">{v}</div><div className="text-[10px] uppercase tracking-wider text-ink-faint">{l}</div></div>
                  ))}
                </div>
                {selected.out && <p className="mt-3 text-xs font-semibold text-[#FF5C7A]">Dismissed: {selected.dismissal?.replace('_', ' ').toLowerCase()}</p>}
              </motion.div>
            )}
          </AnimatePresence>
        </>
      )}
    </div>
  );
}

function Duel({ title, tone, m, names }: { title: string; tone: string; m: Matchup | null; names: Map<string, string> }) {
  return (
    <div className="relative overflow-clip rounded-2xl border border-line p-4" style={{ background: `linear-gradient(135deg, ${tone}14, transparent 60%)` }}>
      <div className="label" style={{ color: tone }}>{title}</div>
      {m ? (
        <>
          <div className="mt-1 truncate font-semibold text-ink">{last(names.get(m.batterId))} <span className="text-ink-faint">v</span> {last(names.get(m.bowlerId))}</div>
          <div className="tnum mt-0.5 text-sm text-ink-muted">{m.runs} off {m.balls} · SR {strikeRate(m.runs, m.balls)}{m.out ? ' · out' : ''}</div>
        </>
      ) : (
        <div className="mt-1 text-sm text-ink-muted">Not enough balls yet</div>
      )}
    </div>
  );
}
