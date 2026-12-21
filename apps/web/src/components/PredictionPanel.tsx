'use client';
import { motion } from 'framer-motion';
import { CheckCircle2, Lock, Target, Timer, TrendingUp, XCircle } from 'lucide-react';
import Link from 'next/link';
import { usePredictions } from '@/hooks';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/format';
import { useAuth } from '@/lib/store';
import type { Bucket, Scoreboard } from '@/lib/types';
import { EmptyState, ErrorState, LoadingSkeleton } from './ui';

const BUCKETS: Array<{ id: Bucket; label: string; hint: string }> = [
  { id: '0-5', label: '0–5', hint: 'Tight over' },
  { id: '6-10', label: '6–10', hint: 'Par over' },
  { id: '11+', label: '11+', hint: 'Big over' },
];

export function PredictionPanel({ matchId, sb }: { matchId: string; sb: Scoreboard | null }) {
  const { user } = useAuth();
  const { data, isLoading, error, refetch, submit } = usePredictions(matchId);
  if (isLoading) return <LoadingSkeleton lines={5} className="p-6" />;
  if (error || !data) return <div className="p-5"><ErrorState message={(error as Error)?.message} onRetry={() => refetch()} /></div>;

  const t = data.target;
  const mine = t ? data.mine.find((m) => m.innings === t.innings && m.over === t.over) : undefined;
  const total = Object.values(data.distribution).reduce((a, b) => a + b, 0);
  const ballsLeftInOver = sb ? 6 - sb.thisOver.legalBalls : 6;
  const err = submit.error as ApiError | null;

  return (
    <div className="space-y-5 p-4 sm:p-5">
      {t ? (
        <div className="relative overflow-hidden rounded-2xl border border-accent/25 bg-gradient-to-br from-accent/10 via-transparent to-sky/10 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="label text-accent">Predict the over</div>
              <div className="mt-1 font-display text-2xl font-black">Innings {t.innings} · Over {t.over + 1}</div>
              <div className="mt-1 text-sm text-ink-muted">How many runs (incl. extras) will be scored?</div>
            </div>
            <div className="flex items-center gap-2 rounded-xl border border-line bg-black/30 px-3 py-2 text-sm">
              {data.window?.currentOverStarted && data.window.innings === t.innings ? (
                <><Timer className="h-4 w-4 text-gold" /><span>Locks in <span className="tnum font-bold text-gold">~{ballsLeftInOver}</span> ball{ballsLeftInOver === 1 ? '' : 's'}</span></>
              ) : (
                <><Timer className="h-4 w-4 text-accent" /><span>Locks at the first ball of the over</span></>
              )}
            </div>
          </div>

          <div className="mt-5 grid grid-cols-3 gap-3">
            {BUCKETS.map((b) => {
              const pct = total ? Math.round((data.distribution[b.id] / total) * 100) : 0;
              const picked = mine?.bucket === b.id;
              return (
                <motion.button
                  key={b.id}
                  whileTap={{ scale: 0.97 }}
                  disabled={!user || !!mine || submit.isPending}
                  onClick={() => submit.mutate({ innings: t.innings, over: t.over, bucket: b.id })}
                  className={cn(
                    'group relative overflow-hidden rounded-2xl border p-4 text-left transition',
                    picked ? 'border-accent bg-accent/15 shadow-glow' : 'border-line bg-black/20 hover:border-accent/40 hover:bg-accent/5',
                    (!user || (mine && !picked)) && 'opacity-60',
                  )}
                  aria-pressed={picked}
                >
                  <div className="absolute inset-x-0 bottom-0 bg-accent/10 transition-all" style={{ height: `${pct}%` }} />
                  <div className="relative">
                    <div className="tnum font-display text-3xl font-black">{b.label}</div>
                    <div className="text-xs text-ink-muted">{b.hint}</div>
                    <div className="tnum mt-3 text-xs"><span className="font-bold">{pct}%</span> <span className="text-ink-faint">of fans</span></div>
                    {picked && <CheckCircle2 className="absolute right-0 top-0 h-5 w-5 text-accent" />}
                  </div>
                </motion.button>
              );
            })}
          </div>
          <div className="mt-3 text-xs text-ink-muted">
            {!user ? (
              <span><Link href={`/login?next=/matches/${matchId}`} className="font-semibold text-accent hover:underline">Log in</Link> to make predictions and join the leaderboard.</span>
            ) : mine ? (
              <span className="text-accent">Your pick is locked in: {mine.bucket} runs. Scored when the over ends.</span>
            ) : (
              <span>10 points for the exact bucket, 3 for an adjacent bucket. One pick per over.</span>
            )}
            {err && <span role="alert" className="ml-2 font-semibold text-danger">{err.message}</span>}
          </div>
        </div>
      ) : (
        <EmptyState icon={<Lock className="h-6 w-6" />} title="Predictions are closed" message="There are no upcoming overs to predict right now." />
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-line p-4"><div className="label flex items-center gap-1"><Target className="h-3 w-3" />Your points</div><div className="tnum mt-1 text-2xl font-black text-accent">{data.myStats?.points ?? 0}</div></div>
        <div className="rounded-2xl border border-line p-4"><div className="label">Your accuracy</div><div className="tnum mt-1 text-2xl font-black">{data.myStats ? `${data.myStats.accuracy}%` : '—'}</div><div className="text-xs text-ink-muted">{data.myStats ? `${data.myStats.correct}/${data.myStats.scored} correct` : 'No picks yet'}</div></div>
        <div className="rounded-2xl border border-line p-4"><div className="label flex items-center gap-1"><TrendingUp className="h-3 w-3" />Community</div><div className="tnum mt-1 text-2xl font-black">{data.community.correctRate}%</div><div className="text-xs text-ink-muted">correct across {data.community.scored} scored picks</div></div>
      </div>

      {user && data.mine.length > 0 && (
        <div className="rounded-2xl border border-line">
          <div className="label border-b border-line px-4 py-3">Your predictions</div>
          <ul className="divide-y divide-line text-sm">
            {data.mine.slice(0, 12).map((m) => (
              <li key={m.id} className="tnum flex items-center justify-between px-4 py-2.5">
                <span>Inn {m.innings} · Over {m.over + 1} · <span className="font-semibold">{m.bucket}</span></span>
                {m.result ? (
                  <span className={cn('flex items-center gap-1.5 font-semibold', m.result.points === 10 ? 'text-accent' : m.result.points === 3 ? 'text-gold' : 'text-ink-muted')}>
                    {m.result.points ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
                    {m.result.actualRuns} runs · +{m.result.points}
                  </span>
                ) : (
                  <span className="text-xs text-ink-faint">pending</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
