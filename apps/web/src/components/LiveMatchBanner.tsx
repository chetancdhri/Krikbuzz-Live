'use client';
import { motion } from 'framer-motion';
import { ArrowRight, Radio, Users } from 'lucide-react';
import Link from 'next/link';
import { useBallFeed, useLiveScore, useMatch, useMatchRealtime } from '@/hooks';
import { BallTimeline } from './BallTimeline';
import { ErrorState, LiveIndicator, TeamBadge } from './ui';

export function LiveMatchBanner({ matchId = 'demo' }: { matchId?: string }) {
  const { data, isLoading, error, refetch } = useMatch(matchId);
  useMatchRealtime(matchId, data);
  const sb = useLiveScore(matchId, data?.scoreboard);
  const { balls, online } = useBallFeed(matchId);
  const latest = balls[balls.length - 1];

  if (isLoading) return <div className="skeleton h-[340px] rounded-3xl" />;
  if (error || !data || !sb) return <ErrorState title="Live match unavailable" message={(error as Error)?.message} onRetry={() => refetch()} />;
  const other = sb.innings.find((i) => i.number !== sb.currentInnings);

  return (
    <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="glass relative overflow-hidden rounded-3xl">
      <div className="pointer-events-none absolute inset-0" style={{ background: `radial-gradient(700px 300px at 10% 0%, ${sb.battingTeam.color}30, transparent 60%), radial-gradient(600px 300px at 100% 100%, ${sb.bowlingTeam.color}22, transparent 60%)` }} />
      <div className="relative grid gap-8 p-6 sm:p-8 lg:grid-cols-[1.3fr_1fr]">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            {sb.status === 'LIVE' ? <LiveIndicator /> : <LiveIndicator label={sb.status} tone={sb.status === 'PAUSED' ? 'paused' : 'done'} />}
            <span className="label">Featured match · {data.match.venue}</span>
          </div>
          <h1 className="mt-4 font-display text-3xl font-black tracking-tight sm:text-4xl">{data.match.title}</h1>
          <div className="mt-6 flex items-center gap-5">
            <TeamBadge team={sb.battingTeam} size="lg" />
            <div>
              <div className="text-sm text-ink-muted">{sb.battingTeam.name}</div>
              <div className="tnum font-display text-5xl font-black tracking-tighter">{sb.runs}/{sb.wickets} <span className="text-xl font-semibold text-ink-muted">({sb.overs})</span></div>
              {other && <div className="tnum text-sm text-ink-muted">{other.battingTeam.shortName} {other.runs}/{other.wickets} ({other.overs})</div>}
            </div>
          </div>
          <p className="mt-4 text-sm font-semibold text-accent">{sb.statusText}</p>
          <div className="mt-5"><BallTimeline chips={sb.lastSix} /></div>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href={`/matches/${matchId}`} className="btn-primary">Enter Live Centre <ArrowRight className="h-4 w-4" /></Link>
            <span className="flex items-center gap-1.5 text-sm text-ink-muted"><Users className="h-4 w-4 text-accent" /><span className="tnum">{online}</span> {online === 1 ? "fan" : "fans"} watching</span>
          </div>
        </div>
        <div className="flex flex-col gap-3">
          <div className="rounded-2xl border border-line bg-black/25 p-4">
            <div className="label mb-2 flex items-center gap-1.5"><Radio className="h-3 w-3 text-danger" />Latest ball</div>
            {latest ? (
              <motion.div key={latest.seq} initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }}>
                <div className="tnum text-xs text-ink-muted">{latest.label} · seq {latest.seq}</div>
                <p className="mt-1 text-sm leading-relaxed">{latest.commentary ?? latest.description}</p>
              </motion.div>
            ) : <p className="text-sm text-ink-muted">Waiting for the first ball…</p>}
          </div>
          <div className="grid grid-cols-3 gap-3">
            {[
              ['CRR', sb.runRate.toFixed(2)],
              ['RRR', sb.requiredRunRate != null ? sb.requiredRunRate.toFixed(2) : '—'],
              ['Target', sb.target ?? '—'],
            ].map(([l, v]) => (
              <div key={l} className="rounded-2xl border border-line bg-black/25 p-3"><div className="label">{l}</div><div className="tnum mt-1 text-xl font-black">{v}</div></div>
            ))}
          </div>
          {sb.striker && (
            <div className="rounded-2xl border border-line bg-black/25 p-4 text-sm">
              <div className="flex justify-between"><span className="font-semibold">{sb.striker.name} *</span><span className="tnum font-bold">{sb.striker.runs} ({sb.striker.balls})</span></div>
              {sb.nonStriker && <div className="mt-1 flex justify-between text-ink-muted"><span>{sb.nonStriker.name}</span><span className="tnum">{sb.nonStriker.runs} ({sb.nonStriker.balls})</span></div>}
              {sb.bowler && <div className="mt-2 flex justify-between border-t border-line pt-2 text-ink-muted"><span>{sb.bowler.name}</span><span className="tnum">{sb.bowler.wickets}-{sb.bowler.runs} ({sb.bowler.overs})</span></div>}
            </div>
          )}
        </div>
      </div>
    </motion.section>
  );
}
