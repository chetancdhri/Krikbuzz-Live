'use client';
import { BarChart3, ListOrdered, MessageCircle, Mic2, Target, Trophy } from 'lucide-react';
import { motion } from 'framer-motion';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { AskTheMatch } from '@/components/AskTheMatch';
import { Celebration } from '@/components/Celebration';
import { FanReactions, FloatingReactions } from '@/components/FanReactions';
import { FieldView } from '@/components/FieldView';
import { WinPredictor } from '@/components/WinPredictor';
import { KeyMoments } from '@/components/KeyMoments';
import { PlayerCard } from '@/components/PlayerCard';
import { ShareMenu } from '@/components/ShareMenu';
import type { BallEvent, Team } from '@/lib/types';
import { CricketBallLoader } from '@/components/ui';
import { CommentaryFeed } from '@/components/CommentaryFeed';
import { FanChat } from '@/components/FanChat';
import { InningsSummary } from '@/components/InningsSummary';
import { LeaderboardTable } from '@/components/LeaderboardTable';
import { MatchStatistics } from '@/components/MatchStatistics';
import { PredictionPanel } from '@/components/PredictionPanel';
import { Scoreboard } from '@/components/Scoreboard';
import { Scorecard } from '@/components/Scorecard';
import { ErrorState } from '@/components/ui';
import { useBallFeed, useLiveScore, useLiveScorecard, useMatch, useMatchRealtime } from '@/hooks';
import type { MatchDetail } from '@/lib/types';
import { cn } from '@/lib/format';

const TABS = [
  { id: 'commentary', label: 'Commentary', icon: Mic2 },
  { id: 'scorecard', label: 'Scorecard', icon: ListOrdered },
  { id: 'stats', label: 'Stats', icon: BarChart3 },
  { id: 'predictions', label: 'Predictions', icon: Target },
  { id: 'leaderboard', label: 'Leaderboard', icon: Trophy },
  { id: 'fanzone', label: 'Fan Zone', icon: MessageCircle },
] as const;
type Tab = (typeof TABS)[number]['id'];

export default function MatchPage() {
  const { id } = useParams<{ id: string }>();
  const [tab, setTab] = useState<Tab>('commentary');
  const { data, isLoading, error, refetch } = useMatch(id);
  useMatchRealtime(id, data);
  const sb = useLiveScore(id, data?.scoreboard);
  const { balls, flash, online, loading } = useBallFeed(id);

  if (isLoading)
    return (
      <div className="space-y-6">
        <div className="relative">
          <div className="skeleton h-[420px] rounded-3xl" />
          <CricketBallLoader className="absolute inset-0 m-auto" label="Walking out to the middle…" />
        </div>
        <div className="skeleton h-12 rounded-2xl" />
        <div className="skeleton h-96 rounded-2xl" />
      </div>
    );
  if (error || !data || !sb) return <ErrorState title="Could not load this match" message={(error as Error)?.message ?? 'The match may not exist.'} onRetry={() => refetch()} />;

  return (
    <div className="space-y-6">
      {/* screen readers hear each delivery as it happens */}
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {balls.length ? `${balls[balls.length - 1].label}: ${balls[balls.length - 1].description}` : ''}
      </p>
      <Scoreboard sb={sb} match={data.match} online={online || data.online} overlay={<Celebration flash={flash} teams={data.teams} />} actions={<ShareMenu sb={sb} match={data.match} />} />
      <PlayerCardHost matchId={id} lastSeq={sb.lastSeq} initial={data.scorecard} teams={data.teams} balls={balls} />

      <div className="relative grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <FloatingReactions matchId={id} />
        <FieldView balls={balls} teams={data.teams} />
        <WinPredictor sb={sb} balls={balls} />
        <div className="md:col-span-2 xl:col-span-1"><FanReactions matchId={id} live={sb.status === 'LIVE'} /></div>
      </div>

      {data.summaries.length > 0 && (
        <div className={cn('grid gap-4', data.summaries.length > 1 && 'md:grid-cols-2')}>{data.summaries.map((s) => <InningsSummary key={s.innings} s={s} />)}</div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0">
          <div role="tablist" aria-label="Match sections" className="scrollbar-none panel mb-4 flex gap-1 overflow-x-auto p-1.5">
            {TABS.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={cn('relative flex shrink-0 items-center sm:flex-1 justify-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 py-2 text-[13px] font-semibold transition', tab === t.id ? 'text-bg' : 'text-ink-muted hover:text-ink')}
              >
                {tab === t.id && <motion.span layoutId="tab-pill" className="absolute inset-0 rounded-xl bg-accent" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
                <t.icon className="relative hidden h-4 w-4 shrink-0 sm:block lg:hidden xl:block" />
                <span className="relative">{t.label}</span>
              </button>
            ))}
          </div>
          <div className="panel overflow-hidden" role="tabpanel">
            {tab === 'commentary' && (
              <>
                <KeyMoments matchId={id} lastSeq={sb.lastSeq} />
                <CommentaryFeed balls={balls} teams={data.teams} loading={loading} />
              </>
            )}
            {tab === 'scorecard' && <LiveScorecard matchId={id} lastSeq={sb.lastSeq} initial={data.scorecard} />}
            {tab === 'stats' && <MatchStatistics matchId={id} lastSeq={sb.lastSeq} balls={balls} teams={data.teams} innings={sb.innings.map((i) => ({ number: i.number, team: i.battingTeam.shortName }))} />}
            {tab === 'predictions' && <PredictionPanel matchId={id} sb={sb} />}
            {tab === 'leaderboard' && <LeaderboardTable matchId={id} />}
            {tab === 'fanzone' && (
              <div className="grid lg:grid-cols-1">
                <FanChat matchId={id} online={online || data.online} />
              </div>
            )}
          </div>
        </div>
        <aside className="space-y-6">
          <div className="panel overflow-hidden lg:sticky lg:top-24"><AskTheMatch matchId={id} compact /></div>
        </aside>
      </div>
    </div>
  );
}

function LiveScorecard({ matchId, lastSeq, initial }: { matchId: string; lastSeq: number; initial: MatchDetail['scorecard'] }) {
  const { data } = useLiveScorecard(matchId, lastSeq, initial);
  return <Scorecard innings={data ?? initial} />;
}

function PlayerCardHost({ matchId, lastSeq, initial, teams, balls }: { matchId: string; lastSeq: number; initial: MatchDetail['scorecard']; teams: Team[]; balls: BallEvent[] }) {
  const { data } = useLiveScorecard(matchId, lastSeq, initial);
  return <PlayerCard matchId={matchId} teams={teams} scorecard={data ?? initial} balls={balls} lastSeq={lastSeq} />;
}
