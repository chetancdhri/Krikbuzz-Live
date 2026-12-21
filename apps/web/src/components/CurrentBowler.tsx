import { PlayerLink } from './PlayerCard';
import type { Scoreboard } from '@/lib/types';

export function CurrentBowler({ sb }: { sb: Scoreboard }) {
  const b = sb.bowler;
  return (
    <div className="rounded-2xl border border-line bg-black/20 p-4">
      <div className="label mb-2">Bowler</div>
      {b ? (
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <PlayerLink id={b.id} name={b.name} className="block max-w-full font-semibold" />
            <div className="text-xs text-ink-muted">{sb.bowlingTeam.name}</div>
          </div>
          <div className="tnum text-right">
            <div className="text-2xl font-black">{b.wickets}-{b.runs}</div>
            <div className="text-xs text-ink-muted">{b.overs} ov · Econ {b.economy.toFixed(2)}{b.maidens ? ` · ${b.maidens}M` : ''}</div>
          </div>
        </div>
      ) : (
        <div className="text-sm text-ink-faint">Yet to bowl</div>
      )}
    </div>
  );
}
