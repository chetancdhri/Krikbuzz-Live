'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { connectMatch, hydrate, seedReactionTotals, sendReaction, useLive, type FloatingReaction } from '@/lib/live';
import { useAuth } from '@/lib/store';
import type { AskResponse, Bucket, ChatMessage, LeaderboardResponse, MatchDetail, MatchListItem, Moment, PollView, PredictionOverview } from '@/lib/types';

export function useMatches() {
  return useQuery({ queryKey: ['matches'], queryFn: () => api<{ matches: MatchListItem[] }>('/api/matches').then((r) => r.matches), refetchInterval: 15000 });
}

/** REST match detail (teams, scorecard, summaries). */
export function useMatch(matchId: string) {
  return useQuery({ queryKey: ['match', matchId], queryFn: () => api<MatchDetail>(`/api/matches/${matchId}`), staleTime: 1000 });
}

/** Scorecard that follows the live feed: refetched whenever a new ball is processed. */
export function useLiveScorecard(matchId: string, lastSeq: number, initial: MatchDetail['scorecard']) {
  return useQuery({
    queryKey: ['scorecard', matchId, lastSeq],
    queryFn: () => api<MatchDetail>(`/api/matches/${matchId}`).then((r) => r.scorecard),
    placeholderData: (prev) => prev ?? initial,
    staleTime: 60_000,
  });
}

/** Wire REST + WebSocket for a match: hydrate, then subscribe with since=lastSeq. */
export function useMatchRealtime(matchId: string, detail: MatchDetail | undefined) {
  const qc = useQueryClient();
  const token = useAuth((s) => s.token);
  const started = useRef<string | null>(null);
  useEffect(() => {
    if (!detail) return;
    let cleanup: (() => void) | undefined;
    let cancelled = false;
    const key = `${matchId}:${token ?? ''}`;
    if (started.current === key) return;
    started.current = key;
    (async () => {
      if (!useLive.getState().get(matchId).initialised) await hydrate(matchId, detail.scoreboard).catch(() => {});
      if (!cancelled) cleanup = connectMatch(matchId, qc);
    })();
    useLive.getState().patch(matchId, (m) => ({ online: m.online || detail.online }));
    seedReactionTotals(matchId, detail.reactions);
    return () => {
      cancelled = true;
      started.current = null;
      cleanup?.();
    };
  }, [matchId, detail, qc, token]);
}

export function useLiveScore(matchId: string, fallback?: MatchDetail['scoreboard']) {
  const sb = useLive((s) => s.matches[matchId]?.scoreboard);
  return sb ?? fallback ?? null;
}

export function useBallFeed(matchId: string) {
  const balls = useLive((s) => s.matches[matchId]?.balls);
  const flash = useLive((s) => s.matches[matchId]?.flash ?? null);
  const online = useLive((s) => s.matches[matchId]?.online ?? 0);
  const initialised = useLive((s) => s.matches[matchId]?.initialised ?? false);
  return { balls: balls ?? [], flash, online, loading: !initialised };
}

export function usePredictions(matchId: string) {
  const qc = useQueryClient();
  const token = useAuth((s) => s.token);
  const query = useQuery({ queryKey: ['predictions', matchId, token], queryFn: () => api<PredictionOverview>(`/api/matches/${matchId}/predictions`), refetchInterval: 10000 });
  const submit = useMutation({
    mutationFn: (p: { innings: number; over: number; bucket: Bucket }) => api(`/api/matches/${matchId}/predictions`, { method: 'POST', json: p }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['predictions', matchId] }),
  });
  return { ...query, submit };
}

export function useLeaderboard(matchId: string, page: number, pageSize = 10, scope: 'match' | 'all' = 'match') {
  const token = useAuth((s) => s.token);
  return useQuery({
    queryKey: ['leaderboard', matchId, scope, page, pageSize, token],
    queryFn: () => api<LeaderboardResponse>(`/api/matches/${matchId}/leaderboard?page=${page}&pageSize=${pageSize}&scope=${scope}`),
    placeholderData: (prev) => prev,
  });
}

export function useFanChat(matchId: string) {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ['chat', matchId], queryFn: () => api<{ messages: ChatMessage[] }>(`/api/matches/${matchId}/chat?limit=60`).then((r) => r.messages) });
  const send = useMutation({
    mutationFn: (text: string) => api<{ message: ChatMessage }>(`/api/matches/${matchId}/chat`, { method: 'POST', json: { text } }),
    onSuccess: (r) => qc.setQueryData<ChatMessage[]>(['chat', matchId], (old) => (old && !old.some((m) => m.id === r.message.id) ? [...old, r.message] : old)),
  });
  return { ...query, send };
}

export interface AskTurn { id: string; q: string; a?: AskResponse; error?: string; voice?: boolean }

export function useAskTheMatch(matchId: string) {
  const [turns, setTurns] = useState<AskTurn[]>([]);
  const sessionId = useMemo(() => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Math.random())).slice(0, 32), []);
  const ask = useMutation({
    mutationFn: (v: { q: string; id: string }) => api<AskResponse>(`/api/matches/${matchId}/ask`, { method: 'POST', json: { question: v.q, sessionId } }),
    onSuccess: (a, v) => setTurns((t) => t.map((x) => (x.id === v.id ? { ...x, a } : x))),
    onError: (e: Error, v) => setTurns((t) => t.map((x) => (x.id === v.id ? { ...x, error: e.message } : x))),
  });
  return {
    turns,
    pending: ask.isPending,
    ask: (q: string, voice = false) => {
      const id = Math.random().toString(36).slice(2);
      setTurns((t) => [...t, { id, q, voice }]);
      ask.mutate({ q, id });
    },
  };
}

const NO_FLOATING: FloatingReaction[] = [];
export function useFanReactions(matchId: string) {
  const floating = useLive((s) => s.matches[matchId]?.floating ?? NO_FLOATING);
  const totals = useLive((s) => s.matches[matchId]?.reactionTotals);
  return { floating, totals: totals ?? {}, send: sendReaction };
}

/** Key moments, refetched when a milestone event arrives (and every over as a fallback). */
export function useMoments(matchId: string, lastSeq: number) {
  return useQuery({
    queryKey: ['moments', matchId, Math.floor(lastSeq / 6)],
    queryFn: () => api<{ moments: Moment[] }>(`/api/matches/${matchId}/moments`).then((r) => r.moments),
    placeholderData: (p) => p,
  });
}

/** "Who will win?" poll; totals stay live through `poll_update` socket events. */
export function usePoll(matchId: string) {
  const qc = useQueryClient();
  const token = useAuth((s) => s.token);
  const query = useQuery({ queryKey: ['poll', matchId, token], queryFn: () => api<{ poll: PollView }>(`/api/matches/${matchId}/poll`).then((r) => r.poll) });
  const vote = useMutation({
    mutationFn: (choice: string) => api<{ poll: PollView }>(`/api/matches/${matchId}/poll`, { method: 'POST', json: { choice } }).then((r) => r.poll),
    onSuccess: (poll) => qc.setQueryData(['poll', matchId, token], poll),
  });
  return { ...query, vote };
}
