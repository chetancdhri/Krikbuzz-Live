'use client';
import { AnimatePresence, motion } from 'framer-motion';
import type { BallChip } from '@/lib/types';
import { BallChipView } from './ui';

export function BallTimeline({ chips, title = 'Last 6 balls' }: { chips: BallChip[]; title?: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className="label hidden sm:inline">{title}</span>
      <div className="flex items-center gap-1.5">
        <AnimatePresence initial={false} mode="popLayout">
          {chips.map((c) => (
            <motion.span key={c.seq} layout initial={{ scale: 0.3, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.3, opacity: 0 }} transition={{ type: 'spring', stiffness: 500, damping: 28 }}>
              <BallChipView chip={c} />
            </motion.span>
          ))}
        </AnimatePresence>
        {chips.length === 0 && <span className="text-xs text-ink-faint">No deliveries yet</span>}
      </div>
    </div>
  );
}
