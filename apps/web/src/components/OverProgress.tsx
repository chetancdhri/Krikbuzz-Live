import type { Scoreboard } from '@/lib/types';
import { cn } from '@/lib/format';

/** Six slots for the legal deliveries of the current over. */
export function OverProgress({ sb }: { sb: Scoreboard }) {
  const done = sb.thisOver.legalBalls;
  return (
    <div className="flex items-center gap-3" aria-label={`Over ${sb.thisOver.over + 1}: ${done} of 6 legal balls`}>
      <span className="label">Over {Math.min(sb.thisOver.over + 1, sb.oversPerInnings)}</span>
      <div className="flex gap-1">
        {Array.from({ length: 6 }).map((_, i) => (
          <span key={i} className={cn('h-1.5 w-5 rounded-full transition-colors duration-500', i < done ? 'bg-accent' : 'bg-white/10')} />
        ))}
      </div>
      <span className="tnum text-xs text-ink-muted">{sb.thisOver.runs} runs</span>
    </div>
  );
}
