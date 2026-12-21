'use client';
/**
 * Key moments timeline: wickets, fifties, hundreds, partnerships, team
 * milestones, hat-tricks and big overs, newest first, as a scrollable strip.
 * Every moment is derived on the server from the stored balls.
 */
import { AnimatePresence, motion } from 'framer-motion';
import { Award, Crown, Flag, Flame, Handshake, Sparkles, TrendingUp, Zap } from 'lucide-react';
import { useMoments } from '@/hooks';
import { cn } from '@/lib/format';
import { usePlayerSheet } from '@/lib/store';
import type { Moment, MomentType } from '@/lib/types';

const STYLE: Record<MomentType, { icon: typeof Award; color: string; label: string }> = {
  WICKET: { icon: Zap, color: '#FF5C7A', label: 'Wicket' },
  FIFTY: { icon: Award, color: '#B794FF', label: 'Fifty' },
  HUNDRED: { icon: Crown, color: '#FFC857', label: 'Hundred' },
  PARTNERSHIP: { icon: Handshake, color: '#35A7FF', label: 'Stand' },
  TEAM: { icon: TrendingUp, color: '#00E5A8', label: 'Team' },
  HAT_TRICK: { icon: Sparkles, color: '#FFC857', label: 'Hat-trick' },
  BIG_OVER: { icon: Flame, color: '#FF9F43', label: 'Big over' },
  INNINGS_END: { icon: Flag, color: '#94A3B8', label: 'Innings' },
};

export function KeyMoments({ matchId, lastSeq }: { matchId: string; lastSeq: number }) {
  const { data, isLoading } = useMoments(matchId, lastSeq);
  const open = usePlayerSheet((s) => s.open);
  const moments = [...(data ?? [])].reverse();

  return (
    <section aria-label="Key moments" className="border-b border-line px-4 py-3 sm:px-5">
      <div className="mb-2 flex items-center justify-between">
        <span className="label">Key moments</span>
        {moments.length > 0 && <span className="tnum text-[11px] text-ink-faint">{moments.length}</span>}
      </div>
      {isLoading ? (
        <div className="flex gap-2">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-[74px] w-56 shrink-0 rounded-xl" />)}</div>
      ) : moments.length === 0 ? (
        <p className="py-3 text-xs text-ink-muted">Wickets, fifties and big partnerships will appear here as the match unfolds.</p>
      ) : (
        <ol className="scrollbar-thin -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          <AnimatePresence initial={false}>
            {moments.map((m) => (
              <MomentCard key={`${m.seq}-${m.type}-${m.title}`} m={m} onPlayer={open} />
            ))}
          </AnimatePresence>
        </ol>
      )}
    </section>
  );
}

function MomentCard({ m, onPlayer }: { m: Moment; onPlayer: (id: string) => void }) {
  const s = STYLE[m.type];
  const Icon = s.icon;
  const player = m.playerIds[0];
  return (
    <motion.li
      layout
      initial={{ opacity: 0, scale: 0.85, x: -20 }}
      animate={{ opacity: 1, scale: 1, x: 0 }}
      transition={{ type: 'spring', stiffness: 380, damping: 28 }}
      className="shrink-0"
    >
      <button
        type="button"
        disabled={!player}
        onClick={() => player && onPlayer(player)}
        className={cn('group relative flex w-60 items-start gap-2.5 overflow-hidden rounded-xl border border-white/5 bg-black/20 p-2.5 text-left transition', player && 'hover:border-white/15 hover:bg-white/[0.04]')}
        aria-label={`${s.label} at ${m.label}: ${m.title}. ${m.text}`}
      >
        <span className="absolute inset-y-0 left-0 w-[3px]" style={{ background: s.color }} />
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg" style={{ background: `${s.color}1f`, color: s.color }}>
          <Icon className="h-4 w-4" />
        </span>
        <span className="min-w-0">
          <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider" style={{ color: s.color }}>
            {s.label}<span className="tnum text-ink-faint">· {m.label}</span>
          </span>
          <span className="block truncate text-sm font-semibold text-ink">{m.title}</span>
          <span className="line-clamp-2 block text-[11px] leading-snug text-ink-muted">{m.text}</span>
        </span>
      </button>
    </motion.li>
  );
}
