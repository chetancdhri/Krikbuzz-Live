import Link from 'next/link';
import { CalendarClock, ChevronRight, MapPin } from 'lucide-react';
import { cn } from '@/lib/format';
import type { MatchListItem } from '@/lib/types';
import { LiveIndicator, TeamBadge } from './ui';

export function MatchCard({ m }: { m: MatchListItem }) {
  const score = (teamId: string) => m.innings.find((i) => i.battingTeamId === teamId);
  const row = (t: MatchListItem['homeTeam']) => {
    const s = score(t.id);
    const won = m.winnerTeamId === t.id;
    return (
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <TeamBadge team={t} size="sm" />
          <span className={cn('truncate text-sm font-semibold', m.status === 'COMPLETED' && !won && 'text-ink-muted')}>{t.name}</span>
        </div>
        {s && (s.overs !== '0.0' || s.runs > 0) ? (
          <span className="tnum shrink-0 text-sm font-bold">{s.runs}/{s.wickets} <span className="text-xs font-normal text-ink-muted">({s.overs})</span></span>
        ) : (
          <span className="text-xs text-ink-faint">{m.status === 'UPCOMING' ? '' : 'Yet to bat'}</span>
        )}
      </div>
    );
  };
  return (
    <Link href={`/matches/${m.id}`} className="group panel block p-4 transition hover:-translate-y-0.5 hover:border-white/20 hover:bg-surface/80">
      <div className="mb-3 flex items-center justify-between">
        {m.status === 'LIVE' ? <LiveIndicator /> : m.status === 'PAUSED' ? <LiveIndicator label="PAUSED" tone="paused" /> : m.status === 'COMPLETED' ? <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-ink-muted">Result</span> : <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-sky">Upcoming</span>}
        <span className="text-[11px] text-ink-muted">{m.format}{m.isDemo ? ' · Demo' : ''}</span>
      </div>
      <div className="space-y-2.5">{row(m.homeTeam)}{row(m.awayTeam)}</div>
      <div className="mt-3.5 flex items-center justify-between border-t border-line pt-3 text-xs text-ink-muted">
        {m.status === 'COMPLETED' ? (
          <span className="truncate font-medium text-gold">{m.result}</span>
        ) : m.status === 'UPCOMING' ? (
          <span className="flex items-center gap-1.5"><CalendarClock className="h-3.5 w-3.5" />{new Date(m.startTime).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
        ) : (
          <span className="flex items-center gap-1.5 truncate"><MapPin className="h-3.5 w-3.5" />{m.venue}</span>
        )}
        <ChevronRight className="h-4 w-4 shrink-0 transition group-hover:translate-x-0.5 group-hover:text-accent" />
      </div>
    </Link>
  );
}
