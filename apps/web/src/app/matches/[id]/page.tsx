'use client';
import { BarChart3, Clapperboard, Info, ListOrdered, MessageCircle, Mic2, Swords, Target, Trophy, Users } from 'lucide-react';
import { motion } from 'framer-motion';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { AskTheMatch } from '@/components/AskTheMatch';
import { Celebration } from '@/components/Celebration';
import { FanReactions, FloatingReactions } from '@/components/FanReactions';
import { FieldView } from '@/components/FieldView';
import { WinPredictor } from '@/components/WinPredictor';
import { FanPoll } from '@/components/FanPoll';
import { Highlights } from '@/components/Highlights';
import { MatchInfo } from '@/components/MatchInfo';
import { Matchups } from '@/components/Matchups';
import { Squads } from '@/components/Squads';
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
  { id: 'highlights', label: 'Highlights', icon: Clapperboard },
  { id: 'scorecard', label: 'Scorecard', icon: ListOrdered },
  { id: 'squads', label: 'Squads', icon: Users },
  { id: 'stats', label: 'Stats', icon: BarChart3 },
  { id: 'matchups', label: 'Matchups', icon: Swords },
  { id: 'predictions', label: 'Predictions', icon: Target },
  { id: 'leaderboard', label: 'Leaderboard', icon: Trophy },
  { id: 'fanzone', label: 'Fan Zone', icon: MessageCircle },
  { id: 'info', label: 'Info', icon: Info },
] as const;
type Tab = (typeof TABS)[number]['id'];
const isTab = (v: string | null): v is Tab => TABS.some((t) => t.id === v);

/** Active tab, kept in the URL (?tab=squads) so it can be shared and survives reloads. */
function useTab() {
  const [tab, setTabState] = useState<Tab>('commentary');
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    if (isTab(t)) setTabState(t);
  }, []);
  const setTab = useCallback((t: Tab) => {
    setTabState(t);
    const url = new URL(window.location.href);
    if (t === 'commentary') url.searchParams.delete('tab');
    else url.searchParams.set('tab', t);
    window.history.replaceState(window.history.state, '', url);
  }, []);
  return [tab, setTab] as const;
}

export default function MatchPage() {
  const { id } = useParams<{ id: string }>();
  const [tab, setTab] = useTab();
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

  const inningsTabs = sb.innings.map((i) => ({ number: i.number, team: i.battingTeam.shortName }));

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
          <TabBar tab={tab} onChange={setTab} />
          <div className="panel overflow-hidden" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
            {tab === 'commentary' && (
              <>
                <KeyMoments matchId={id} lastSeq={sb.lastSeq} />
                <CommentaryFeed balls={balls} teams={data.teams} loading={loading} />
              </>
            )}
            {tab === 'highlights' && <Highlights balls={balls} teams={data.teams} loading={loading} innings={inningsTabs} />}
            {tab === 'scorecard' && <LiveScorecard matchId={id} lastSeq={sb.lastSeq} initial={data.scorecard} />}
            {tab === 'squads' && <LiveSquads matchId={id} lastSeq={sb.lastSeq} initial={data.scorecard} teams={data.teams} />}
            {tab === 'matchups' && <Matchups balls={balls} teams={data.teams} loading={loading} innings={inningsTabs} />}
            {tab === 'info' && <MatchInfo match={data.match} teams={data.teams} sb={sb} balls={balls} />}
            {tab === 'stats' && <MatchStatistics matchId={id} lastSeq={sb.lastSeq} balls={balls} teams={data.teams} innings={inningsTabs} />}
            {tab === 'predictions' && <PredictionPanel matchId={id} sb={sb} />}
            {tab === 'leaderboard' && <LeaderboardTable matchId={id} />}
            {tab === 'fanzone' && (
              <div>
                <FanPoll matchId={id} />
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

function LiveSquads({ matchId, lastSeq, initial, teams }: { matchId: string; lastSeq: number; initial: MatchDetail['scorecard']; teams: Team[] }) {
  const { data } = useLiveScorecard(matchId, lastSeq, initial);
  return <Squads teams={teams} scorecard={data ?? initial} />;
}

/** Scrollable tab strip: arrow keys move between tabs, and the active tab is kept in view. */
function TabBar({ tab, onChange }: { tab: Tab; onChange: (t: Tab) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const measure = useCallback(() => {
    const el = ref.current;
    if (el) setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  }, []);
  useEffect(() => {
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure]);
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>(`#tab-${tab}`);
    const strip = ref.current;
    if (el && strip) strip.scrollTo({ left: el.offsetLeft - strip.clientWidth / 2 + el.clientWidth / 2, behavior: 'smooth' });
  }, [tab]);
  const onKey = (e: KeyboardEvent) => {
    const i = TABS.findIndex((t) => t.id === tab);
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const t = TABS[(next + TABS.length) % TABS.length].id;
    onChange(t);
    ref.current?.querySelector<HTMLElement>(`#tab-${t}`)?.focus();
  };
  return (
    <div className="panel relative mb-4 p-1.5">
      <div ref={ref} role="tablist" aria-label="Match sections" onScroll={measure} onKeyDown={onKey} className="scrollbar-none relative flex gap-1 overflow-x-auto">
        {TABS.map((t) => (
          <button
            key={t.id}
            id={`tab-${t.id}`}
            role="tab"
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => onChange(t.id)}
            className={cn('relative flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 text-[13px] font-semibold transition 2xl:flex-1', tab === t.id ? 'text-bg' : 'text-ink-muted hover:bg-white/[.04] hover:text-ink')}
          >
            {tab === t.id && <motion.span layoutId="tab-pill" className="absolute inset-0 rounded-xl bg-accent shadow-[0_0_20px_rgba(0,229,168,.35)]" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
            <t.icon className="relative hidden h-4 w-4 shrink-0 sm:block" />
            <span className="relative">{t.label}</span>
          </button>
        ))}
      </div>
      <div aria-hidden className={cn('pointer-events-none absolute inset-y-1.5 left-1.5 w-8 rounded-l-xl bg-gradient-to-r from-surface to-transparent transition-opacity', edges.left ? 'opacity-100' : 'opacity-0')} />
      <div aria-hidden className={cn('pointer-events-none absolute inset-y-1.5 right-1.5 w-8 rounded-r-xl bg-gradient-to-l from-surface to-transparent transition-opacity', edges.right ? 'opacity-100' : 'opacity-0')} />
    </div>
  );
}
