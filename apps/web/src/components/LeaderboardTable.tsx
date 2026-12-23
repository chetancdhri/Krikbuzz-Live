'use client';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Crown, Medal, Trophy } from 'lucide-react';
import { useState } from 'react';
import { useLeaderboard } from '@/hooks';
import { cn } from '@/lib/format';
import { useAuth } from '@/lib/store';
import type { LeaderboardRow } from '@/lib/types';
import { EmptyState, ErrorState, LoadingSkeleton } from './ui';

function Podium({ rows, me }: { rows: LeaderboardRow[]; me?: string }) {
  const order = [rows[1], rows[0], rows[2]];
  const heights = ['h-20', 'h-28', 'h-16'];
  const colors = ['#C0C7D2', '#FFC857', '#D58B5A'];
  return (
    <div className="grid grid-cols-3 items-end gap-3 px-2 pt-4">
      {order.map((r, i) =>
        r ? (
          <motion.div key={r.userId} layout className="flex flex-col items-center gap-2 text-center">
            {i === 1 ? <Crown className="h-6 w-6 text-gold" /> : <Medal className="h-5 w-5" style={{ color: colors[i] }} />}
            <div className={cn('flex h-12 w-12 items-center justify-center rounded-2xl text-lg font-black text-bg', r.userId === me && 'ring-2 ring-accent ring-offset-2 ring-offset-bg')} style={{ background: colors[i] }}>
              {r.name[0]}
            </div>
            <div className="w-full truncate text-sm font-semibold">{r.name}</div>
            <div className={cn('flex w-full flex-col items-center justify-start rounded-t-2xl border border-b-0 border-line bg-gradient-to-b from-white/[0.07] to-transparent pt-2', heights[i])}>
              <span className="tnum text-xl font-black">{r.points}</span>
              <span className="text-[10px] uppercase tracking-wider text-ink-muted">pts</span>
            </div>
          </motion.div>
        ) : (
          <div key={i} />
        ),
      )}
    </div>
  );
}

type Scope = 'match' | 'all';

function ScopeSwitch({ scope, onChange }: { scope: Scope; onChange: (s: Scope) => void }) {
  const opts: Array<[Scope, string]> = [['match', 'This match'], ['all', 'All-time']];
  return (
    <div className="flex justify-center">
      <div role="radiogroup" aria-label="Leaderboard scope" className="relative inline-flex rounded-full border border-line bg-black/20 p-1 text-xs font-semibold">
        {opts.map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={scope === id} onClick={() => onChange(id)} className={cn('relative z-10 rounded-full px-4 py-1.5 transition-colors', scope === id ? 'text-bg' : 'text-ink-muted hover:text-ink')}>
            {scope === id && <motion.span layoutId="lb-scope" className="absolute inset-0 -z-10 rounded-full bg-accent" transition={{ type: 'spring', stiffness: 380, damping: 30 }} />}
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function LeaderboardTable({ matchId }: { matchId: string }) {
  const [page, setPage] = useState(1);
  const [scope, setScope] = useState<Scope>('match');
  const { user } = useAuth();
  const { data, isLoading, error, refetch, isFetching } = useLeaderboard(matchId, page, 10, scope);
  const pick = (s: Scope) => { setScope(s); setPage(1); };
  const head = <div className="px-4 pt-4 sm:px-5"><ScopeSwitch scope={scope} onChange={pick} /></div>;
  if (isLoading) return <>{head}<LoadingSkeleton lines={6} className="p-6" /></>;
  if (error || !data) return <>{head}<div className="p-5"><ErrorState message={(error as Error)?.message} onRetry={() => refetch()} /></div></>;
  if (data.total === 0) {
    return (
      <>
        {head}
        <EmptyState
          icon={<Trophy className="h-6 w-6" />}
          title="No predictions yet"
          message={scope === 'match' ? 'Make a prediction to be the first on this match’s leaderboard.' : 'Make a prediction to be the first on the leaderboard.'}
          action={scope === 'match' ? <button type="button" onClick={() => pick('all')} className="btn-ghost text-xs">See the all-time table</button> : undefined}
        />
      </>
    );
  }

  return (
    <div className="p-4 sm:p-5">
      <ScopeSwitch scope={scope} onChange={pick} />
      {page === 1 && <Podium rows={data.leaderboard.slice(0, 3)} me={user?.id} />}
      {data.me && (
        <div className="mt-5 flex items-center justify-between rounded-xl border border-accent/30 bg-accent/10 px-4 py-2.5 text-sm">
          <span>Your rank</span>
          <span className="tnum font-bold">#{data.me.rank} · {data.me.points} pts · {data.me.accuracy}%</span>
        </div>
      )}
      <div className="mt-5 overflow-x-auto rounded-2xl border border-line">
        <table className="w-full min-w-[480px] text-sm">
          <thead className="bg-white/[0.03] text-[11px] uppercase tracking-wider text-ink-muted">
            <tr><th className="w-14 px-4 py-2.5 text-left">Rank</th><th className="text-left">Fan</th><th className="px-2 text-right">Points</th><th className="px-2 text-right">Correct</th><th className="px-2 text-right">Picks</th><th className="px-4 text-right">Accuracy</th></tr>
          </thead>
          <tbody className={cn('tnum divide-y divide-line transition-opacity', isFetching && 'opacity-70')}>
            <AnimatePresence initial={false}>
              {data.leaderboard.map((r) => (
                <motion.tr key={r.userId} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className={cn(r.userId === user?.id && 'bg-accent/[0.08]')}>
                  <td className="px-4 py-2.5 font-black text-ink-muted">{r.rank <= 3 ? <span style={{ color: ['#FFC857', '#C0C7D2', '#D58B5A'][r.rank - 1] }}>#{r.rank}</span> : `#${r.rank}`}</td>
                  <td className="font-semibold">{r.name}{r.userId === user?.id && <span className="ml-2 rounded bg-accent/20 px-1.5 py-0.5 text-[10px] font-bold text-accent">YOU</span>}</td>
                  <td className="px-2 text-right font-black text-accent">{r.points}</td>
                  <td className="px-2 text-right">{r.correct}</td>
                  <td className="px-2 text-right text-ink-muted">{r.total}</td>
                  <td className="px-4 text-right text-ink-muted">{r.accuracy}%</td>
                </motion.tr>
              ))}
            </AnimatePresence>
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex items-center justify-between text-xs text-ink-muted">
        <span>Ties: points → correct picks → accuracy → earliest first pick</span>
        <div className="flex items-center gap-2">
          <button className="btn-ghost h-8 w-8 !px-0" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></button>
          <span className="tnum">{page} / {data.totalPages}</span>
          <button className="btn-ghost h-8 w-8 !px-0" disabled={page >= data.totalPages} onClick={() => setPage((p) => p + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></button>
        </div>
      </div>
    </div>
  );
}
