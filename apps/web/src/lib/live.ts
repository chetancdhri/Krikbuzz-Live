'use client';
/**
 * Client-side live state + Socket.IO sync.
 *
 * Every match keeps `lastSeq`, the last ball applied. Incoming balls:
 *   seq <= lastSeq      → duplicate, ignored
 *   seq == lastSeq + 1  → applied
 *   seq >  lastSeq + 1  → gap: missing balls are fetched from REST first
 * so a sequence number is never silently skipped. On (re)connect we
 * subscribe with since=lastSeq and the server replays what we missed.
 */
import type { QueryClient } from '@tanstack/react-query';
import { io, type Socket } from 'socket.io-client';
import { create } from 'zustand';
import { api } from './api';
import { API_URL } from './config';
import { useAuth, useUi } from './store';
import type { BallEvent, ChatMessage, LeaderboardResponse, Moment, PollView, ReactionId, Scoreboard } from './types';

/** A celebration moment. Only raised for balls that arrive live, never on page load or replay. */
export interface Flash {
  kind: 'four' | 'six' | 'wicket' | 'win' | 'milestone';
  seq: number;
  text: string;
  at: number;
  ball?: BallEvent;
  detail?: string;
}

export interface FloatingReaction { id: number; emoji: ReactionId; x: number }

interface LiveMatch {
  balls: BallEvent[];
  lastSeq: number;
  scoreboard: Scoreboard | null;
  online: number;
  flash: Flash | null;
  initialised: boolean;
  floating: FloatingReaction[];
  reactionTotals: Partial<Record<ReactionId, number>>;
}

interface LiveState {
  matches: Record<string, LiveMatch>;
  get: (id: string) => LiveMatch;
  patch: (id: string, p: Partial<LiveMatch> | ((m: LiveMatch) => Partial<LiveMatch>)) => void;
}

const empty = (): LiveMatch => ({ balls: [], lastSeq: 0, scoreboard: null, online: 0, flash: null, initialised: false, floating: [], reactionTotals: {} });

export const useLive = create<LiveState>()((set, get) => ({
  matches: {},
  get: (id) => get().matches[id] ?? empty(),
  patch: (id, p) =>
    set((s) => {
      const cur = s.matches[id] ?? empty();
      const next = typeof p === 'function' ? p(cur) : p;
      return { matches: { ...s.matches, [id]: { ...cur, ...next } } };
    }),
}));

const MAX_BALLS = 600;

function applyBalls(matchId: string, incoming: BallEvent[], live = false) {
  useLive.getState().patch(matchId, (m) => {
    let { lastSeq } = m;
    const add: BallEvent[] = [];
    for (const b of [...incoming].sort((a, z) => a.seq - z.seq)) {
      if (b.seq <= lastSeq) continue;
      add.push(b);
      lastSeq = b.seq;
    }
    if (!add.length) return {};
    const balls = [...m.balls, ...add].slice(-MAX_BALLS);
    const last = add[add.length - 1];
    const at = Date.now();
    const bat = last.extraType === 'NONE' || last.extraType === 'NO_BALL';
    const flash: Flash | null = !live
      ? m.flash
      : last.wicket
        ? { kind: 'wicket', seq: last.seq, text: 'WICKET!', at, ball: last }
        : last.isSix && bat
          ? { kind: 'six', seq: last.seq, text: 'SIX!', at, ball: last }
          : last.isBoundary && bat
            ? { kind: 'four', seq: last.seq, text: 'FOUR!', at, ball: last }
            : m.flash;
    return { balls, lastSeq, flash };
  });
}

/**
 * After a long absence (laptop asleep, tab suspended) the demo may have played many
 * matches. The page only shows the current one, so load that instead of having the
 * server replay everything in between.
 */
async function catchUp(matchId: string) {
  const { initialised, balls } = useLive.getState().get(matchId);
  const last = balls[balls.length - 1];
  if (!initialised || !last || Date.now() - new Date(last.timestamp).getTime() < 120_000) return;
  try {
    const res = await api<{ balls: BallEvent[] }>(`/api/matches/${matchId}/balls?since=0`);
    if (!res.balls.length || res.balls[0].seq <= last.seq) return; // same match: the normal replay is enough
    useLive.getState().patch(matchId, { balls: [], scoreboard: null, flash: null, lastSeq: res.balls[0].seq - 1 });
    applyBalls(matchId, res.balls);
  } catch {
    /* fall back to the full replay */
  }
}

/** Initial REST hydration (balls + scoreboard). */
export async function hydrate(matchId: string, scoreboard: Scoreboard | null) {
  const res = await api<{ balls: BallEvent[]; lastSeq: number }>(`/api/matches/${matchId}/balls?since=0`);
  useLive.getState().patch(matchId, (m) => (m.initialised ? {} : { balls: [], lastSeq: 0, initialised: true }));
  applyBalls(matchId, res.balls);
  if (scoreboard) setScoreboard(matchId, scoreboard);
}

function setScoreboard(matchId: string, sb: Scoreboard) {
  useLive.getState().patch(matchId, (m) => (!m.scoreboard || sb.lastSeq >= m.scoreboard.lastSeq || sb.edition !== m.scoreboard.edition ? { scoreboard: sb } : {}));
}

// serialise gap fills per match
const chains = new Map<string, Promise<void>>();
function onBall(matchId: string, b: BallEvent) {
  const prev = chains.get(matchId) ?? Promise.resolve();
  const next = prev.then(async () => {
    const { lastSeq, initialised } = useLive.getState().get(matchId);
    if (!initialised) return;
    if (b.seq <= lastSeq) return;
    if (b.seq > lastSeq + 1) {
      try {
        const res = await api<{ balls: BallEvent[] }>(`/api/matches/${matchId}/balls?since=${lastSeq}&limit=1000`);
        applyBalls(matchId, res.balls.filter((x) => x.seq < b.seq));
      } catch {
        /* the next reconnect replay will fill it */
      }
    }
    // replayed balls (reconnect catch-up) are older than a few seconds: no celebration
    applyBalls(matchId, [b], Date.now() - new Date(b.timestamp).getTime() < 8000);
  });
  chains.set(matchId, next.catch(() => {}));
}

function notify(title: string, body: string) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (!useUi.getState().notifications || Notification.permission !== 'granted') return;
  try {
    navigator.serviceWorker?.ready
      .then((reg) => reg.showNotification(title, { body, icon: '/icons/icon.svg', tag: `krik-${title}` }))
      .catch(() => new Notification(title, { body }));
  } catch {
    /* ignore */
  }
}

let socket: Socket | null = null;
let socketToken: string | null = null;
let current: string | null = null;
let qc: QueryClient | null = null;

export function connectMatch(matchId: string, queryClient: QueryClient) {
  qc = queryClient;
  current = matchId;
  const token = useAuth.getState().token;
  if (socket && socketToken !== token) {
    socket.disconnect();
    socket = null;
  }
  if (!socket) {
    socketToken = token;
    // empty API_URL = same origin (behind the load balancer)
    socket = io(API_URL || undefined, { transports: ['websocket', 'polling'], auth: token ? { token } : {}, reconnectionDelayMax: 5000 });
    const s = socket;
    useUi.getState().setConnection('connecting');
    s.on('connect', () => {
      useUi.getState().setConnection('live');
      const id = current;
      if (!id) return;
      void catchUp(id).then(() => {
        if (s.connected && current === id) s.emit('subscribe', { matchId: id, since: useLive.getState().get(id).lastSeq });
      });
    });
    s.on('disconnect', () => useUi.getState().setConnection('reconnecting'));
    s.io.on('reconnect_attempt', () => useUi.getState().setConnection('reconnecting'));
    s.on('connect_error', () => useUi.getState().setConnection(navigator.onLine ? 'reconnecting' : 'offline'));

    s.on('ball', (b: BallEvent) => onBall(b.matchId, b));
    s.on('score_update', (e: { matchId: string; scoreboard: Scoreboard }) => {
      setScoreboard(e.matchId, e.scoreboard);
      qc?.invalidateQueries({ queryKey: ['match', e.matchId], refetchType: 'none' });
      scheduleDetailRefresh(e.matchId);
    });
    s.on('commentary_update', (e: { matchId: string; seq: number; text: string; source: string }) => {
      useLive.getState().patch(e.matchId, (m) => ({
        balls: m.balls.map((b) => (b.seq === e.seq ? { ...b, commentary: e.text, commentarySource: e.source } : b)),
      }));
    });
    s.on('chat_message', (e: ChatMessage & { message: ChatMessage }) => {
      qc?.setQueryData<ChatMessage[]>(['chat', e.matchId], (old) => (old && !old.some((m) => m.id === e.id) ? [...old, e.message].slice(-200) : old));
    });
    s.on('leaderboard_update', (e: LeaderboardResponse & { matchId: string; entries: LeaderboardResponse['leaderboard'] }) => {
      qc?.invalidateQueries({ queryKey: ['leaderboard', e.matchId] });
    });
    s.on('prediction_update', (e: { matchId: string }) => {
      qc?.invalidateQueries({ queryKey: ['predictions', e.matchId] });
    });
    s.on('wicket_alert', (e: { description: string }) => notify('Wicket!', e.description));
    s.on('innings_end', (e: { matchId: string; innings: number; runs: number; wickets: number; overs: string }) => {
      notify(`Innings ${e.innings} complete`, `${e.runs}/${e.wickets} in ${e.overs} overs`);
      scheduleDetailRefresh(e.matchId);
    });
    s.on('innings_summary', (e: { matchId: string }) => qc?.invalidateQueries({ queryKey: ['match', e.matchId] }));
    s.on('match_status', (e: { matchId: string; status: string; result?: string }) => {
      if (e.status === 'COMPLETED') {
        notify('Match finished', e.result ?? 'Full time');
        useLive.getState().patch(e.matchId, (m) => ({ flash: { kind: 'win', seq: m.lastSeq, text: 'MATCH WON', at: Date.now(), detail: e.result ?? undefined } }));
      }
      if (e.status === 'RESET') {
        // new demo edition: seq continues, but the scorecard starts over
        useLive.getState().patch(e.matchId, { balls: [], scoreboard: null, flash: null });
      }
      qc?.invalidateQueries({ queryKey: ['match', e.matchId] });
      qc?.invalidateQueries({ queryKey: ['matches'] });
      qc?.invalidateQueries({ queryKey: ['poll', e.matchId] });
    });
    s.on('milestone', (e: Moment & { matchId: string; moment: Moment['type'] }) => {
      qc?.invalidateQueries({ queryKey: ['moments', e.matchId] });
      if (!e.celebrate) return;
      const text = e.moment === 'FIFTY' ? 'FIFTY!' : e.moment === 'HUNDRED' ? 'HUNDRED!' : 'HAT-TRICK!';
      // shown just after the ball's own celebration
      setTimeout(() => useLive.getState().patch(e.matchId, { flash: { kind: 'milestone', seq: e.seq, text, at: Date.now(), detail: e.text } }), 1600);
      notify(e.title, e.text);
    });
    s.on('reaction', (e: { matchId: string; emoji: ReactionId }) => addFloating(e.matchId, e.emoji));
    s.on('poll_update', (e: { matchId: string; poll: Omit<PollView, 'mine'> }) => {
      // totals are shared; keep this fan's own pick from their last fetch
      qc?.setQueriesData<PollView>({ queryKey: ['poll', e.matchId] }, (old) => (old ? { ...e.poll, mine: old.mine } : old));
    });
    s.on('presence', (e: { matchId: string; online: number }) => useLive.getState().patch(e.matchId, { online: e.online }));
  } else if (socket.connected) {
    socket.emit('subscribe', { matchId, since: useLive.getState().get(matchId).lastSeq });
  }
  return () => {
    if (current === matchId) current = null;
  };
}

const refreshTimers = new Map<string, ReturnType<typeof setTimeout>>();
function scheduleDetailRefresh(matchId: string) {
  if (refreshTimers.has(matchId)) return;
  refreshTimers.set(
    matchId,
    setTimeout(() => {
      refreshTimers.delete(matchId);
      qc?.invalidateQueries({ queryKey: ['match', matchId] });
    }, 1500),
  );
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => socket?.connect());
  window.addEventListener('offline', () => useUi.getState().setConnection('offline'));
}

// ------------------------------------------------------------------ reactions
let floatId = 0;
function addFloating(matchId: string, emoji: ReactionId) {
  const id = ++floatId;
  useLive.getState().patch(matchId, (m) => ({
    floating: [...m.floating, { id, emoji, x: 8 + Math.random() * 84 }].slice(-40),
    reactionTotals: { ...m.reactionTotals, [emoji]: (m.reactionTotals[emoji] ?? 0) + 1 },
  }));
  setTimeout(() => useLive.getState().patch(matchId, (m) => ({ floating: m.floating.filter((f) => f.id !== id) })), 2800);
}

/** Send a fan reaction; it comes back to everyone (including us) through the room. */
export function sendReaction(emoji: ReactionId) {
  if (socket?.connected) socket.emit('reaction', { emoji });
}

export function seedReactionTotals(matchId: string, totals: Partial<Record<ReactionId, number>> | undefined) {
  if (!totals) return;
  useLive.getState().patch(matchId, (m) => (Object.keys(m.reactionTotals).length ? {} : { reactionTotals: { ...totals } }));
}
