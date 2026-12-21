'use client';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '@/lib/api';
import type { BallEvent, Team } from '@/lib/types';
import { ErrorState, LoadingSkeleton } from './ui';
import { WagonWheel } from './WagonWheel';

interface Stats {
  breakdown: Array<{ innings: number; team: string; dots: number; singles: number; twos: number; threes: number; fours: number; sixes: number; wickets: number; extras: number }>;
  overs: Array<{ innings: number; team: string; color: string; overs: Array<{ over: number; runs: number; wickets: number; cumulative: number; runRate: number }> }>;
}

const tooltip = { contentStyle: { background: '#101725', border: '1px solid rgba(148,163,184,.2)', borderRadius: 12, fontSize: 12 }, labelStyle: { color: '#94A3B8' } };

export function MatchStatistics({ matchId, lastSeq, balls, teams, innings }: { matchId: string; lastSeq: number; balls: BallEvent[]; teams: Team[]; innings: Array<{ number: number; team: string }> }) {
  const bucket = Math.floor(lastSeq / 6); // refetch roughly every over
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['stats', matchId, bucket], queryFn: () => api<Stats>(`/api/matches/${matchId}/stats`), placeholderData: (p) => p });
  if (isLoading) return <LoadingSkeleton lines={6} className="p-6" />;
  if (error || !data) return <div className="p-5"><ErrorState message={(error as Error)?.message} onRetry={() => refetch()} /></div>;

  const maxOvers = Math.max(0, ...data.overs.map((o) => o.overs.length));
  const merged = Array.from({ length: maxOvers }, (_, i) => {
    const row: Record<string, number> = { over: i + 1 };
    for (const inn of data.overs) {
      const o = inn.overs[i];
      if (o) {
        row[`${inn.team} runs`] = o.runs;
        row[`${inn.team}`] = o.cumulative;
        row[`${inn.team} rr`] = o.runRate;
      }
    }
    return row;
  });

  return (
    <div className="space-y-6 p-4 sm:p-5">
      {innings.length > 0 && <WagonWheel balls={balls} teams={teams} innings={innings} />}
      <div className="grid gap-3 sm:grid-cols-2">
        {data.breakdown.map((b) => {
          const items = [
            ['Dots', b.dots, '#64748B'], ['1s', b.singles, '#35A7FF'], ['2s', b.twos, '#35A7FF'], ['4s', b.fours, '#00E5A8'], ['6s', b.sixes, '#FFC857'], ['Extras', b.extras, '#A78BFA'],
          ] as const;
          return (
            <div key={b.innings} className="rounded-2xl border border-line p-4">
              <div className="mb-3 flex items-center justify-between"><span className="font-semibold">{b.team} · Innings {b.innings}</span><span className="text-xs text-ink-muted">{b.wickets} wkts</span></div>
              <div className="grid grid-cols-6 gap-2 text-center">
                {items.map(([l, v, c]) => (
                  <div key={l}><div className="tnum text-lg font-black" style={{ color: c }}>{v}</div><div className="text-[10px] uppercase tracking-wider text-ink-faint">{l}</div></div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <div className="rounded-2xl border border-line p-4">
        <div className="label mb-3">Manhattan · runs per over</div>
        <div className="h-56">
          <ResponsiveContainer>
            <BarChart data={merged}>
              <CartesianGrid stroke="rgba(148,163,184,.08)" vertical={false} />
              <XAxis dataKey="over" stroke="#64748B" fontSize={11} tickLine={false} />
              <YAxis stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} width={28} />
              <Tooltip {...tooltip} cursor={{ fill: 'rgba(255,255,255,.03)' }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              {data.overs.map((inn) => <Bar key={inn.team} dataKey={`${inn.team} runs`} fill={inn.color} radius={[4, 4, 0, 0]} maxBarSize={18} />)}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="rounded-2xl border border-line p-4">
        <div className="label mb-3">Worm · cumulative runs</div>
        <div className="h-56">
          <ResponsiveContainer>
            <LineChart data={merged}>
              <CartesianGrid stroke="rgba(148,163,184,.08)" vertical={false} />
              <XAxis dataKey="over" stroke="#64748B" fontSize={11} tickLine={false} />
              <YAxis stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} width={32} />
              <Tooltip {...tooltip} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              {data.overs.map((inn) => <Line key={inn.team} type="monotone" dataKey={inn.team} stroke={inn.color} strokeWidth={2.5} dot={false} />)}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
