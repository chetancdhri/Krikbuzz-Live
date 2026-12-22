'use client';
/**
 * Match info: venue, format, toss and status, plus phase-by-phase splits
 * (powerplay, middle, death) for each innings from the stored balls.
 */
import { motion } from 'framer-motion';
import { CalendarClock, Coins, Flag, Gauge, Info, MapPin, Repeat } from 'lucide-react';
import { useMemo } from 'react';
import { cn } from '@/lib/format';
import { phaseSplits } from '@/lib/insights';
import type { BallEvent, MatchListItem, Scoreboard, Team } from '@/lib/types';
import { TeamBadge } from './ui';

export function MatchInfo({ match, teams, sb, balls }: { match: MatchListItem; teams: Team[]; sb: Scoreboard; balls: BallEvent[] }) {
  const team = (id: string) => teams.find((t) => t.id === id);
  const toss = team(match.toss.winnerId);
  const phases = useMemo(() => sb.innings.map((i) => ({ inn: i, splits: phaseSplits(balls, i.number, sb.oversPerInnings) })), [balls, sb.innings, sb.oversPerInnings]);
  const maxRuns = Math.max(1, ...phases.flatMap((p) => p.splits.map((s) => s.runs)));

  const facts = [
    { icon: MapPin, label: 'Venue', value: match.venue },
    { icon: Flag, label: 'Format', value: `${match.format} · ${match.oversPerInnings} overs a side` },
    { icon: Coins, label: 'Toss', value: toss ? `${toss.name} won and chose to ${match.toss.decision}` : '—' },
    { icon: CalendarClock, label: 'Started', value: new Date(match.startTime).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) },
    { icon: Gauge, label: 'Status', value: sb.result ?? sb.statusText },
    ...(match.isDemo ? [{ icon: Repeat, label: 'Demo match', value: `Edition ${match.edition}: a new match starts automatically when this one ends` }] : []),
  ];

  return (
    <div className="space-y-6 p-4 sm:p-5">
      <div className="relative overflow-clip rounded-3xl border border-line bg-gradient-to-br from-surface-2 to-bg-2 p-5">
        <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-accent/10 blur-3xl" />
        <div className="flex items-center justify-center gap-4 sm:gap-8">
          {[match.homeTeam, match.awayTeam].map((t, i) => (
            <motion.div key={t.id} initial={{ opacity: 0, x: i ? 20 : -20 }} animate={{ opacity: 1, x: 0 }} className={cn('flex min-w-0 flex-1 items-center gap-3', i ? 'flex-row-reverse text-right' : '')}>
              <TeamBadge team={t} size="lg" />
              <div className="min-w-0">
                <div className="truncate font-display font-bold">{t.name}</div>
                <div className="text-xs text-ink-muted">{i ? 'Away' : 'Home'}</div>
              </div>
            </motion.div>
          ))}
        </div>
        <div className="pointer-events-none absolute inset-x-0 top-1/2 mx-auto w-fit -translate-y-1/2 font-display text-sm font-black text-ink-faint">VS</div>
      </div>

      <dl className="grid gap-2 sm:grid-cols-2">
        {facts.map((f, i) => (
          <motion.div key={f.label} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }} className="flex items-start gap-3 rounded-2xl border border-line px-4 py-3">
            <f.icon className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
            <div className="min-w-0">
              <dt className="label">{f.label}</dt>
              <dd className="mt-0.5 text-sm text-ink">{f.value}</dd>
            </div>
          </motion.div>
        ))}
      </dl>

      <section aria-label="Phase splits">
        <h2 className="mb-3 flex items-center gap-2 font-display text-lg font-bold"><Info className="h-5 w-5 text-accent" />Phase by phase</h2>
        {phases.length === 0 && <p className="text-sm text-ink-muted">Splits appear once the first ball is bowled.</p>}
        <div className="grid gap-4 md:grid-cols-2">
          {phases.map(({ inn, splits }) => (
            <div key={inn.number} className="rounded-2xl border border-line p-4">
              <div className="mb-3 flex items-center justify-between">
                <span className="font-semibold">{inn.battingTeam.name}</span>
                <span className="tnum text-xs text-ink-muted">{inn.runs}/{inn.wickets} ({inn.overs})</span>
              </div>
              <div className="space-y-3">
                {splits.map((s, i) => (
                  <div key={s.id} className={cn(!s.started && 'opacity-40')}>
                    <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
                      <span className="font-semibold text-ink">{s.label} <span className="font-normal text-ink-faint">· overs {s.overs}</span></span>
                      <span className="tnum shrink-0 text-ink-muted">{s.started ? <><b className="text-ink">{s.runs}/{s.wickets}</b> · RR {s.runRate.toFixed(1)}</> : 'Not started'}</span>
                    </div>
                    <div className="h-2.5 overflow-hidden rounded-full bg-white/5">
                      <motion.div
                        className="h-full rounded-full"
                        style={{ background: `linear-gradient(90deg, ${inn.battingTeam.color}, ${['#00E5A8', '#35A7FF', '#FFC857'][i]})` }}
                        initial={{ width: 0 }}
                        animate={{ width: `${(s.runs / maxRuns) * 100}%` }}
                        transition={{ duration: 0.8, delay: i * 0.1, ease: 'easeOut' }}
                      />
                    </div>
                    {s.started && <div className="tnum mt-1 text-[11px] text-ink-faint">{s.boundaries} boundaries · {s.dots} dots{!s.complete && inn.number === sb.currentInnings && !inn.completed ? ' · in progress' : ''}</div>}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
