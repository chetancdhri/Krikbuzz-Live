'use client';
/**
 * Crowd: one-tap fan reactions shared live with everyone watching. Reactions
 * float up the screen, a crowd-noise meter shows how loud the stadium is
 * right now, and running totals sit under each button. Fixed set of emoji,
 * so there is nothing to moderate; the server rate-limits each connection.
 */
import { AnimatePresence, motion } from 'framer-motion';
import { Megaphone } from 'lucide-react';
import { useState } from 'react';
import { useFanReactions } from '@/hooks';
import { cn } from '@/lib/format';
import type { ReactionId } from '@/lib/types';

export const REACTION_EMOJI: Record<ReactionId, { glyph: string; label: string }> = {
  fire: { glyph: '🔥', label: 'On fire' },
  clap: { glyph: '👏', label: 'Applause' },
  six: { glyph: '🚀', label: 'Maximum' },
  wicket: { glyph: '☝️', label: 'Howzat' },
  wow: { glyph: '😮', label: 'Wow' },
  heart: { glyph: '💚', label: 'Love it' },
};

/** Emoji drifting up over the parent (which must be `relative`). */
export function FloatingReactions({ matchId }: { matchId: string }) {
  const { floating } = useFanReactions(matchId);
  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden" aria-hidden>
      <AnimatePresence>
        {floating.map((f) => (
          <motion.span
            key={f.id}
            className="absolute bottom-0 text-3xl drop-shadow-[0_6px_10px_rgba(0,0,0,.5)]"
            style={{ left: `${f.x}%` }}
            initial={{ y: 20, opacity: 0, scale: 0.4 }}
            animate={{ y: -320, opacity: [0, 1, 1, 0], scale: [0.4, 1.25, 1, 0.9], x: [0, f.id % 2 ? 18 : -18, f.id % 2 ? -10 : 10, 0] }}
            exit={{ opacity: 0 }}
            transition={{ duration: 2.6, ease: 'easeOut', times: [0, 0.15, 0.7, 1] }}
          >
            {REACTION_EMOJI[f.emoji].glyph}
          </motion.span>
        ))}
      </AnimatePresence>
    </div>
  );
}

const MOOD_COLOR: Record<ReactionId, string> = {
  fire: '#FF8A3D', clap: '#FFC857', six: '#35A7FF', wicket: '#FF5C7A', wow: '#B794F6', heart: '#00E5A8',
};

/** Share of every reaction this match, as one stacked bar, with the crowd's favourite called out. */
function CrowdMood({ totals }: { totals: Partial<Record<ReactionId, number>> }) {
  const ids = Object.keys(REACTION_EMOJI) as ReactionId[];
  const sum = ids.reduce((a, id) => a + (totals[id] ?? 0), 0);
  const top = ids.reduce((best, id) => ((totals[id] ?? 0) > (totals[best] ?? 0) ? id : best), ids[0]);
  return (
    <div className="mt-auto pt-4">
      <div className="mb-1.5 flex items-center justify-between text-[10px] uppercase tracking-wider text-ink-faint">
        <span>Crowd mood</span>
        <span className="tnum">{sum.toLocaleString()} reactions</span>
      </div>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-white/5" role="img" aria-label={sum ? `Most used reaction: ${REACTION_EMOJI[top].label}` : 'No reactions yet'}>
        {sum > 0 && ids.map((id) => (
          <motion.span key={id} className="h-full" style={{ background: MOOD_COLOR[id] }} initial={false} animate={{ width: `${((totals[id] ?? 0) / sum) * 100}%` }} transition={{ type: 'spring', stiffness: 120, damping: 20 }} />
        ))}
      </div>
      <p className="mt-2 text-xs text-ink-muted">
        {sum ? <>The crowd is mostly <span className="font-semibold text-ink">{REACTION_EMOJI[top].glyph} {REACTION_EMOJI[top].label.toLowerCase()}</span></> : 'Be the first to react'}
      </p>
    </div>
  );
}

export function FanReactions({ matchId, live }: { matchId: string; live: boolean }) {
  const { floating, totals, send } = useFanReactions(matchId);
  const [pressed, setPressed] = useState<ReactionId | null>(null);
  const level = Math.min(1, floating.length / 14);
  const loudness = level > 0.7 ? 'Deafening' : level > 0.4 ? 'Roaring' : level > 0.1 ? 'Buzzing' : 'Quiet';

  const tap = (id: ReactionId) => {
    send(id);
    setPressed(id);
    setTimeout(() => setPressed((p) => (p === id ? null : p)), 180);
  };

  return (
    <div className="relative flex h-full flex-col overflow-hidden rounded-3xl border border-line bg-surface/50 p-4">
      <div className="mb-3 flex items-center justify-between">
        <span className="label flex items-center gap-1.5"><Megaphone className="h-3.5 w-3.5 text-sky" />Crowd</span>
        <span className="text-[11px] font-semibold text-ink-muted">{loudness}</span>
      </div>

      {/* crowd noise meter */}
      <div className="flex h-10 items-end gap-[3px]" aria-label={`Crowd noise: ${loudness}`}>
        {Array.from({ length: 24 }, (_, i) => {
          const base = 0.12 + 0.88 * level;
          const h = Math.max(0.1, Math.min(1, base * (0.55 + 0.45 * Math.abs(Math.sin(i * 1.7)))));
          return (
            <motion.span
              key={i}
              className="flex-1 rounded-sm"
              style={{ background: i > 18 ? '#FF5C7A' : i > 12 ? '#FFC857' : '#00E5A8', opacity: i / 24 < level + 0.15 ? 0.95 : 0.18 }}
              animate={{ height: `${h * 100}%` }}
              transition={{ type: 'spring', stiffness: 200, damping: 12, delay: i * 0.008 }}
            />
          );
        })}
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2">
        {(Object.keys(REACTION_EMOJI) as ReactionId[]).map((id) => (
          <motion.button
            key={id}
            type="button"
            onClick={() => tap(id)}
            disabled={!live}
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.88 }}
            className={cn('group flex flex-col items-center justify-center gap-0.5 rounded-2xl border border-white/5 bg-black/20 py-2 transition hover:border-white/15 hover:bg-white/[0.05] disabled:opacity-40', pressed === id && 'border-accent/50 bg-accent/10')}
            aria-label={`React: ${REACTION_EMOJI[id].label}`}
            title={REACTION_EMOJI[id].label}
          >
            <span className="text-2xl transition-transform group-hover:scale-110">{REACTION_EMOJI[id].glyph}</span>
            <span className="tnum text-[10px] font-semibold text-ink-faint">{(totals[id] ?? 0).toLocaleString()}</span>
          </motion.button>
        ))}
      </div>
      <CrowdMood totals={totals} />
      {!live && <p className="mt-2 text-center text-[11px] text-ink-faint">Reactions open while the match is live</p>}
    </div>
  );
}
