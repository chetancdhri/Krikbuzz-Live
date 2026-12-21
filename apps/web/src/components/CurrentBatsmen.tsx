import { PlayerLink } from './PlayerCard';
import type { Scoreboard } from '@/lib/types';
import { cn } from '@/lib/format';

export function CurrentBatsmen({ sb }: { sb: Scoreboard }) {
  const rows = [
    { b: sb.striker, strike: true },
    { b: sb.nonStriker, strike: false },
  ];
  return (
    <div className="rounded-2xl border border-line bg-black/20 p-4">
      <div className="mb-2 flex items-center justify-between">
        <span className="label">Batters</span>
        {sb.partnership && (
          <span className="text-xs text-ink-muted">
            Partnership <span className="tnum font-semibold text-ink">{sb.partnership.runs}</span> ({sb.partnership.balls})
          </span>
        )}
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-[11px] text-ink-faint">
            <th className="py-1 text-left font-medium" />
            <th className="w-10 text-right font-medium">R</th>
            <th className="w-10 text-right font-medium">B</th>
            <th className="w-9 text-right font-medium">4s</th>
            <th className="w-9 text-right font-medium">6s</th>
            <th className="w-14 text-right font-medium">SR</th>
          </tr>
        </thead>
        <tbody className="tnum">
          {rows.map(({ b, strike }, i) =>
            b ? (
              <tr key={b.id} className={cn(i === 0 && 'border-b border-line')}>
                <td className="py-1.5 font-semibold">
                  <PlayerLink id={b.id} name={b.name} />
                  {strike && <span className="ml-1 text-accent" aria-label="on strike">*</span>}
                </td>
                <td className="text-right font-bold">{b.runs}</td>
                <td className="text-right text-ink-muted">{b.balls}</td>
                <td className="text-right text-ink-muted">{b.fours}</td>
                <td className="text-right text-ink-muted">{b.sixes}</td>
                <td className="text-right text-ink-muted">{b.strikeRate.toFixed(1)}</td>
              </tr>
            ) : (
              <tr key={i}><td className="py-1.5 text-ink-faint" colSpan={6}>—</td></tr>
            ),
          )}
        </tbody>
      </table>
    </div>
  );
}
