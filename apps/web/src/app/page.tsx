'use client';
import { useQuery } from '@tanstack/react-query';
import { Activity, CalendarClock, CheckCircle2, Flame, MessageSquare, Newspaper, Radio, Sparkles, Trophy } from 'lucide-react';
import Link from 'next/link';
import { LiveMatchBanner } from '@/components/LiveMatchBanner';
import { MatchCard } from '@/components/MatchCard';
import { EmptyState, ErrorState, SectionTitle } from '@/components/ui';
import { useMatches } from '@/hooks';
import { api } from '@/lib/api';
import { timeAgo } from '@/lib/format';

/** "17.4" overs → 106 legal balls. */
const ballsFromOvers = (overs: string) => {
  const [o, b = '0'] = overs.split('.');
  return Number(o) * 6 + Number(b);
};

interface Feed {
  updates: Array<{ id: string; kind: string; title: string; body: string; matchId: string; at: string }>;
  trending: { matches: Array<{ matchId: string; messages: number }>; messages: Array<{ id: string; matchId: string; text: string; user: string; role: string; createdAt: string }> };
}

export default function HomePage() {
  const matches = useMatches();
  const feed = useQuery({ queryKey: ['feed'], queryFn: () => api<Feed>('/api/feed'), refetchInterval: 20000 });
  const list = matches.data ?? [];
  const live = list.filter((m) => m.status === 'LIVE' || m.status === 'PAUSED');
  const upcoming = list.filter((m) => m.status === 'UPCOMING');
  const done = list.filter((m) => m.status === 'COMPLETED');
  const titleOf = (id: string) => list.find((m) => m.id === id)?.title ?? id;

  const kindIcon = (k: string) => (k === 'wicket' ? <Radio className="h-4 w-4 text-danger" /> : k === 'milestone' ? <Flame className="h-4 w-4 text-gold" /> : <Trophy className="h-4 w-4 text-accent" />);

  return (
    <div className="space-y-12">
      <div className="flex flex-col gap-1">
        <span className="label text-accent">Every Ball. Every Moment. Every Fan.</span>
      </div>
      <LiveMatchBanner />

      {matches.error && <ErrorState message={(matches.error as Error).message} onRetry={() => matches.refetch()} />}

      <div className="grid gap-10 lg:grid-cols-[1fr_360px]">
        <div className="space-y-12">
          <section>
            <SectionTitle icon={<Activity className="h-5 w-5 text-danger" />}>Live now</SectionTitle>
            {matches.isLoading ? <div className="grid gap-4 sm:grid-cols-2">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-40 rounded-2xl" />)}</div> : live.length ? (
              <div className="grid gap-4 sm:grid-cols-2">{live.map((m) => <MatchCard key={m.id} m={m} />)}</div>
            ) : <div className="panel"><EmptyState title="No live matches" message="Check upcoming fixtures below." /></div>}
          </section>
          <section>
            <SectionTitle icon={<CalendarClock className="h-5 w-5 text-sky" />}>Upcoming</SectionTitle>
            {upcoming.length ? <div className="grid gap-4 sm:grid-cols-2">{upcoming.map((m) => <MatchCard key={m.id} m={m} />)}</div> : <div className="panel"><EmptyState title="No fixtures scheduled" /></div>}
          </section>
          <section>
            <SectionTitle icon={<CheckCircle2 className="h-5 w-5 text-gold" />}>Completed</SectionTitle>
            {done.length ? <div className="grid gap-4 sm:grid-cols-2">{done.slice(0, 6).map((m) => <MatchCard key={m.id} m={m} />)}</div> : <div className="panel"><EmptyState title="No completed matches yet" /></div>}
          </section>
          <section>
            <SectionTitle icon={<Sparkles className="h-5 w-5 text-accent" />}>Match statistics</SectionTitle>
            <div className="panel grid grid-cols-2 gap-4 p-5 sm:grid-cols-4">
              {[
                ['Matches', list.length],
                ['Live', live.length],
                ['Balls bowled', list.reduce((s, m) => s + m.innings.reduce((a, i) => a + ballsFromOvers(i.overs), 0), 0).toLocaleString()],
                ['Runs scored', list.reduce((s, m) => s + m.innings.reduce((a, i) => a + i.runs, 0), 0).toLocaleString()],
              ].map(([l, v]) => (
                <div key={l as string}><div className="label">{l}</div><div className="tnum mt-1 font-display text-3xl font-black">{v}</div></div>
              ))}
            </div>
          </section>
        </div>

        <aside className="space-y-8">
          <section className="panel p-5">
            <SectionTitle icon={<Newspaper className="h-5 w-5 text-sky" />}>Latest updates</SectionTitle>
            {feed.isLoading ? <div className="space-y-3">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-14" />)}</div> : feed.data?.updates.length ? (
              <ul className="space-y-4">
                {feed.data.updates.map((u) => (
                  <li key={u.id}>
                    <Link href={`/matches/${u.matchId}`} className="group flex gap-3">
                      <span className="mt-0.5 rounded-lg border border-line bg-white/[0.03] p-1.5">{kindIcon(u.kind)}</span>
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold group-hover:text-accent">{u.title}</span>
                        <span className="line-clamp-2 block text-xs text-ink-muted">{u.body}</span>
                        <span className="text-[11px] text-ink-faint">{timeAgo(u.at)}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <EmptyState title="No updates yet" />}
          </section>
          <section className="panel p-5">
            <SectionTitle icon={<MessageSquare className="h-5 w-5 text-accent" />}>Trending fan discussions</SectionTitle>
            {feed.data?.trending.messages.length ? (
              <ul className="space-y-3">
                {feed.data.trending.messages.map((m) => (
                  <li key={m.id}>
                    <Link href={`/matches/${m.matchId}`} className="block rounded-xl border border-line bg-white/[0.02] p-3 transition hover:border-accent/30">
                      <p className="text-sm">“{m.text}”</p>
                      <p className="mt-1.5 text-[11px] text-ink-muted"><span className="font-semibold text-ink">{m.user}</span> · {titleOf(m.matchId)} · {timeAgo(m.createdAt)}</p>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <EmptyState title="Quiet in the stands" message="Be the first to start a discussion." />}
          </section>
        </aside>
      </div>
    </div>
  );
}
