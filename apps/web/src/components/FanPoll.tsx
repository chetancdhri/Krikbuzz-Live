'use client';
/**
 * Live "Who will win?" poll. Bars animate as votes arrive from every fan in
 * the room; a fan can switch sides until the match ends.
 */
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Trophy, Vote } from 'lucide-react';
import Link from 'next/link';
import { usePoll } from '@/hooks';
import type { ApiError } from '@/lib/api';
import { cn } from '@/lib/format';
import { useAuth } from '@/lib/store';
import { TeamBadge } from './ui';

export function FanPoll({ matchId }: { matchId: string }) {
  const user = useAuth((s) => s.user);
  const { data: poll, isLoading, vote } = usePoll(matchId);
  if (isLoading || !poll) return <div className="skeleton m-4 h-36 rounded-2xl" />;
  const leader = poll.total ? [...poll.options].sort((a, b) => b.votes - a.votes)[0] : null;
  const err = vote.error as ApiError | null;

  return (
    <section aria-label="Fan poll" className="border-b border-line p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-display font-bold"><Vote className="h-4 w-4 text-gold" />{poll.question}</h3>
        <span className="tnum text-xs text-ink-muted" aria-live="polite">{poll.total} {poll.total === 1 ? 'vote' : 'votes'}</span>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {poll.options.map((o) => {
          const mine = poll.mine === o.id;
          const won = poll.winnerTeamId === o.id;
          return (
            <motion.button
              key={o.id}
              type="button"
              whileTap={{ scale: 0.97 }}
              disabled={!user || !poll.open || vote.isPending}
              aria-pressed={mine}
              onClick={() => !mine && vote.mutate(o.id)}
              className={cn(
                'relative overflow-hidden rounded-2xl border px-3 py-3 text-left transition disabled:cursor-default',
                mine ? 'border-transparent ring-2' : 'border-line hover:border-white/25',
              )}
              style={mine ? ({ '--tw-ring-color': o.color } as React.CSSProperties) : undefined}
            >
              <motion.span
                aria-hidden
                className="absolute inset-y-0 left-0"
                style={{ background: `linear-gradient(90deg, ${o.color}55, ${o.color}22)` }}
                initial={false}
                animate={{ width: `${o.pct}%` }}
                transition={{ type: 'spring', stiffness: 120, damping: 20 }}
              />
              <span className="relative flex items-center gap-2.5">
                <TeamBadge team={{ ...o, name: o.label }} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-ink">{o.label}</span>
                  <span className="tnum text-[11px] text-ink-muted">{o.votes} {o.votes === 1 ? 'fan' : 'fans'}</span>
                </span>
                <AnimatePresence>{mine && <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} className="grid h-5 w-5 place-items-center rounded-full bg-accent text-bg"><Check className="h-3 w-3" /></motion.span>}</AnimatePresence>
                {won && <Trophy className="h-4 w-4 text-gold" aria-label="Winner" />}
                <motion.span key={o.pct} initial={{ y: -6, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="tnum w-10 text-right font-display text-lg font-black text-ink">{o.pct}%</motion.span>
              </span>
            </motion.button>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-ink-muted">
        {!poll.open
          ? poll.winnerTeamId && leader ? (leader.id === poll.winnerTeamId ? 'Voting closed. The crowd called it right!' : 'Voting closed. The crowd got this one wrong.') : 'Voting closed.'
          : !user ? <><Link href="/login" className="font-semibold text-accent hover:underline">Log in</Link> to vote. You can switch sides until the last ball.</>
          : poll.mine ? 'You can switch sides until the last ball.' : 'Pick a side. Results update live.'}
        {err && <span className="ml-1 text-danger">{err.message}</span>}
      </p>
    </section>
  );
}
