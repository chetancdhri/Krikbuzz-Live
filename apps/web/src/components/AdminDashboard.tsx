'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Bot, Cpu, Database, Gauge, ListOrdered, Pause, Play, RotateCcw, ShieldBan, SkipForward, Square, Target, Users, Zap } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { clock, cn } from '@/lib/format';
import type { BallEvent } from '@/lib/types';
import { EmptyState, ErrorState, LoadingSkeleton } from './ui';

interface Lat { count: number; avg: number; p50: number; p95: number; p99: number; max: number }
interface Overview {
  health: { api: string; database: string; databaseLatencyMs: number; redis: string; redisLatencyMs: number };
  simulatorLeader: string | null;
  connectedFans: { total: number; byMatch: Record<string, number>; thisInstance: number };
  matches: Array<{ id: string; title: string; status: string; simStatus: string; lastSeq: number; edition: number; isDemo: boolean }>;
  users: number;
  chatBlocked: number;
  commentaryFallbacks: number;
  queues: { commentary: Record<string, number>; summary: Record<string, number> } | null;
  metrics: {
    uptimeSec: number;
    http: { requests: number; errors4xx: number; errors5xx: number; latencyMs: Lat; topRoutes: Array<{ route: string; count: number }> };
    ws: { connections: number; socketio: number; native: number; messagesSent: number; replayedBalls: number; gapFills: number; duplicatesDropped: number; broadcastLatencyMs: Lat };
    sim: { ballsGenerated: number; lastBallAt: number; tickErrors: number; isLeader: boolean };
    ai: { commentaryOk: number; commentaryFallback: number; askCalls: number; moderationBlocks: number };
    memoryMb: number;
  };
}

const TABS = [
  { id: 'overview', label: 'Overview', icon: Gauge },
  { id: 'balls', label: 'Ball history', icon: ListOrdered },
  { id: 'predictions', label: 'Predictions', icon: Target },
  { id: 'moderation', label: 'Moderation', icon: ShieldBan },
  { id: 'ai', label: 'AI failures', icon: Bot },
  { id: 'audit', label: 'Audit log', icon: Activity },
] as const;

function Health({ ok, label, detail }: { ok: boolean; label: string; detail?: string }) {
  return (
    <div className="flex items-center justify-between rounded-xl border border-line bg-black/20 px-4 py-3">
      <span className="flex items-center gap-2 text-sm font-semibold"><span className={cn('h-2.5 w-2.5 rounded-full', ok ? 'bg-accent shadow-[0_0_12px_#00E5A8]' : 'bg-danger')} />{label}</span>
      <span className="tnum text-xs text-ink-muted">{ok ? detail ?? 'healthy' : 'down'}</span>
    </div>
  );
}

function Metric({ label, value, sub, icon }: { label: string; value: React.ReactNode; sub?: string; icon?: React.ReactNode }) {
  return (
    <div className="panel p-4">
      <div className="label flex items-center gap-1.5">{icon}{label}</div>
      <div className="tnum mt-1.5 font-display text-2xl font-black">{value}</div>
      {sub && <div className="tnum mt-0.5 text-xs text-ink-muted">{sub}</div>}
    </div>
  );
}

function SimControls({ m }: { m: Overview['matches'][number] }) {
  const qc = useQueryClient();
  const [msg, setMsg] = useState<string | null>(null);
  const act = useMutation({
    mutationFn: (action: string) => api<{ simStatus: string; lastSeq: number }>(`/api/matches/${m.id}/simulate`, { method: 'POST', json: { action } }),
    onSuccess: (r, action) => {
      setMsg(`${action} ✓ · seq ${r.lastSeq}`);
      qc.invalidateQueries({ queryKey: ['admin'] });
    },
    onError: (e: Error) => setMsg(e.message),
  });
  const btn = (action: string, icon: React.ReactNode, label: string, disabled = false) => (
    <button key={action} onClick={() => act.mutate(action)} disabled={act.isPending || disabled} className="btn-ghost h-8 !px-2.5 text-xs" title={label}>{icon}<span className="hidden sm:inline">{label}</span></button>
  );
  const done = m.status === 'COMPLETED';
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-black/20 p-4 md:flex-row md:items-center md:justify-between">
      <div className="min-w-0">
        <div className="truncate font-semibold">{m.title} {m.isDemo && <span className="ml-1 rounded bg-accent/15 px-1.5 py-0.5 text-[10px] font-bold text-accent">DEMO · ed {m.edition}</span>}</div>
        <div className="tnum text-xs text-ink-muted">{m.id} · {m.status} · sim {m.simStatus} · seq {m.lastSeq} {msg && <span className="ml-2 text-accent">{msg}</span>}</div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {btn('start', <Play className="h-3.5 w-3.5" />, 'Start', done || m.simStatus === 'RUNNING')}
        {btn('pause', <Pause className="h-3.5 w-3.5" />, 'Pause', done || m.simStatus !== 'RUNNING')}
        {btn('resume', <Play className="h-3.5 w-3.5" />, 'Resume', done || m.simStatus !== 'PAUSED')}
        {btn('stop', <Square className="h-3.5 w-3.5" />, 'Stop', m.simStatus === 'STOPPED')}
        {btn('step', <SkipForward className="h-3.5 w-3.5" />, 'Step', done)}
        {m.isDemo && btn('restart', <RotateCcw className="h-3.5 w-3.5" />, 'New edition')}
      </div>
    </div>
  );
}

function OverviewTab() {
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['admin', 'overview'], queryFn: () => api<Overview>('/api/admin/overview'), refetchInterval: 3000 });
  if (isLoading) return <LoadingSkeleton lines={8} />;
  if (error || !data) return <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />;
  const mtx = data.metrics;
  return (
    <div className="space-y-6">
      <div className="grid gap-3 md:grid-cols-4">
        <Health ok={data.health.api === 'ok'} label="API" detail={`up ${Math.floor(mtx.uptimeSec / 60)}m`} />
        <Health ok={data.health.database === 'ok'} label="PostgreSQL" detail={`${data.health.databaseLatencyMs} ms`} />
        <Health ok={data.health.redis === 'ok'} label="Redis" detail={`${data.health.redisLatencyMs} ms`} />
        <Health ok={!!data.simulatorLeader} label="Simulator leader" detail={data.simulatorLeader ?? undefined} />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric icon={<Users className="h-3 w-3" />} label="Connected fans" value={data.connectedFans.total} sub={`this instance ${data.connectedFans.thisInstance} · sio ${mtx.ws.socketio} · ws ${mtx.ws.native}`} />
        <Metric icon={<Zap className="h-3 w-3" />} label="Broadcast latency p95" value={`${mtx.ws.broadcastLatencyMs.p95} ms`} sub={`avg ${mtx.ws.broadcastLatencyMs.avg} · max ${mtx.ws.broadcastLatencyMs.max} ms`} />
        <Metric icon={<Activity className="h-3 w-3" />} label="HTTP p95" value={`${mtx.http.latencyMs.p95} ms`} sub={`${mtx.http.requests} req · ${mtx.http.errors4xx} 4xx · ${mtx.http.errors5xx} 5xx`} />
        <Metric icon={<Cpu className="h-3 w-3" />} label="Memory" value={`${mtx.memoryMb} MB`} sub={`${data.users} users`} />
        <Metric label="WS messages sent" value={mtx.ws.messagesSent.toLocaleString()} sub={`replayed ${mtx.ws.replayedBalls} · gap-fills ${mtx.ws.gapFills} · dups dropped ${mtx.ws.duplicatesDropped}`} />
        <Metric label="Balls generated" value={mtx.sim.ballsGenerated} sub={`leader: ${mtx.sim.isLeader ? 'this instance' : 'other'} · errors ${mtx.sim.tickErrors}`} />
        <Metric icon={<Bot className="h-3 w-3" />} label="AI commentary" value={`${mtx.ai.commentaryOk} / ${mtx.ai.commentaryFallback}`} sub={`LLM / template this instance · LLM failures stored ${data.commentaryFallbacks}`} />
        <Metric icon={<ShieldBan className="h-3 w-3" />} label="Chat blocked" value={data.chatBlocked} sub={`ask calls ${mtx.ai.askCalls}`} />
      </div>
      <div>
        <div className="label mb-3">Match & simulator control</div>
        <div className="space-y-2">{data.matches.map((m) => <SimControls key={m.id} m={m} />)}</div>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="panel p-4">
          <div className="label mb-3">Job queues</div>
          {data.queues ? (
            <table className="tnum w-full text-sm"><tbody>
              {(['commentary', 'summary'] as const).map((q) => (
                <tr key={q} className="border-b border-line last:border-0"><td className="py-2 font-semibold capitalize">{q}</td>{['waiting', 'active', 'completed', 'failed'].map((k) => <td key={k} className="py-2 text-right text-xs text-ink-muted">{k} <span className="font-bold text-ink">{data.queues![q][k] ?? 0}</span></td>)}</tr>
              ))}
            </tbody></table>
          ) : <p className="text-sm text-ink-muted">Unavailable</p>}
        </div>
        <div className="panel p-4">
          <div className="label mb-3">Top API routes</div>
          <ul className="tnum space-y-1 text-xs">{mtx.http.topRoutes.map((r) => <li key={r.route} className="flex justify-between gap-2"><span className="truncate font-mono text-ink-muted">{r.route}</span><span className="font-bold">{r.count}</span></li>)}</ul>
        </div>
      </div>
    </div>
  );
}

function Table<T>({ q, cols, empty }: { q: { data?: T[]; isLoading: boolean; error: unknown }; cols: Array<[string, (r: T) => React.ReactNode, string?]>; empty: string }) {
  if (q.isLoading) return <LoadingSkeleton lines={6} />;
  if (q.error) return <ErrorState message={(q.error as Error).message} />;
  if (!q.data?.length) return <EmptyState title={empty} />;
  return (
    <div className="overflow-x-auto rounded-2xl border border-line">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="bg-white/[0.03] text-[11px] uppercase tracking-wider text-ink-muted"><tr>{cols.map(([h, , cls]) => <th key={h} className={cn('px-3 py-2.5 text-left', cls)}>{h}</th>)}</tr></thead>
        <tbody className="tnum divide-y divide-line">{q.data.map((r, i) => <tr key={i}>{cols.map(([h, f, cls]) => <td key={h} className={cn('px-3 py-2 align-top', cls)}>{f(r)}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

export function AdminDashboard() {
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('overview');
  const [matchId, setMatchId] = useState('demo');
  const balls = useQuery({ queryKey: ['admin', 'balls', matchId], queryFn: () => api<{ balls: BallEvent[] }>(`/api/admin/balls?matchId=${matchId}&limit=100`).then((r) => r.balls), enabled: tab === 'balls', refetchInterval: 3000 });
  const preds = useQuery({ queryKey: ['admin', 'preds', matchId], queryFn: () => api<{ predictions: Array<{ id: string; user: string; email: string; innings: number; over: number; bucket: string; createdAt: string; points: number | null; actualRuns: number | null }> }>(`/api/admin/predictions?matchId=${matchId}&limit=100`).then((r) => r.predictions), enabled: tab === 'predictions', refetchInterval: 5000 });
  const mod = useQuery({ queryKey: ['admin', 'mod'], queryFn: () => api<{ events: Array<{ id: string; matchId: string; user: string; email: string; text: string; reason: string; source: string; createdAt: string }> }>('/api/admin/moderation?limit=100').then((r) => r.events), enabled: tab === 'moderation', refetchInterval: 5000 });
  const ai = useQuery({ queryKey: ['admin', 'ai'], queryFn: () => api<{ failures: Array<{ id: string; matchId: string; seq: number; text: string; error: string | null; provider: string | null; createdAt: string }>; bySource: Record<string, number> }>('/api/admin/commentary-failures?limit=100'), enabled: tab === 'ai', refetchInterval: 5000 });
  const audit = useQuery({ queryKey: ['admin', 'audit'], queryFn: () => api<{ logs: Array<{ id: string; user: string | null; action: string; matchId: string | null; details: unknown; createdAt: string }> }>('/api/admin/audit?limit=100').then((r) => r.logs), enabled: tab === 'audit', refetchInterval: 5000 });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="label text-gold">Control room</span>
          <h1 className="font-display text-3xl font-black tracking-tight">Admin dashboard</h1>
        </div>
        {(tab === 'balls' || tab === 'predictions') && (
          <label className="flex items-center gap-2 text-sm text-ink-muted">Match <input className="input w-44 !py-1.5" value={matchId} onChange={(e) => setMatchId(e.target.value.replace(/[^a-zA-Z0-9_-]/g, ''))} /></label>
        )}
      </div>
      <div className="scrollbar-none panel flex gap-1 overflow-x-auto p-1.5">
        {TABS.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} className={cn('flex items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-sm font-semibold transition', tab === t.id ? 'bg-gold text-bg' : 'text-ink-muted hover:text-ink')}>
            <t.icon className="h-4 w-4" />{t.label}
          </button>
        ))}
      </div>
      {tab === 'overview' && <OverviewTab />}
      {tab === 'balls' && (
        <Table q={balls} empty="No balls yet" cols={[
          ['Seq', (b) => <span className="font-bold">{b.seq}</span>],
          ['Inn', (b) => b.innings],
          ['Ball', (b) => b.label],
          ['Event', (b) => (b.wicket ? <span className="font-bold text-danger">W {b.dismissalType}</span> : b.extraType !== 'NONE' ? `${b.extraType} +${b.extras}` : `${b.batRuns}`)],
          ['Legal', (b) => (b.legalDelivery ? 'yes' : <span className="text-gold">no</span>)],
          ['Score', (b) => `${b.score.runs}/${b.score.wickets} (${b.score.overs})`],
          ['Commentary', (b) => <span className="line-clamp-2 max-w-md text-xs text-ink-muted">{b.commentarySource && <span className="mr-1 rounded bg-white/10 px-1 text-[10px] font-bold">{b.commentarySource}</span>}{b.commentary ?? '—'}</span>],
          ['Time', (b) => <span className="text-xs text-ink-muted">{clock(b.timestamp)}</span>],
        ]} />
      )}
      {tab === 'predictions' && (
        <Table q={preds} empty="No predictions yet" cols={[
          ['Fan', (p) => <div><div className="font-semibold">{p.user}</div><div className="text-xs text-ink-muted">{p.email}</div></div>],
          ['Inn · Over', (p) => `${p.innings} · ${p.over + 1}`],
          ['Bucket', (p) => <span className="font-bold">{p.bucket}</span>],
          ['Actual', (p) => (p.actualRuns ?? '—')],
          ['Points', (p) => (p.points == null ? <span className="text-xs text-ink-faint">pending</span> : <span className="font-bold text-accent">+{p.points}</span>)],
          ['Placed', (p) => <span className="text-xs text-ink-muted">{clock(p.createdAt)}</span>],
        ]} />
      )}
      {tab === 'moderation' && (
        <Table q={mod} empty="No blocked messages" cols={[
          ['When', (e) => <span className="text-xs text-ink-muted">{new Date(e.createdAt).toLocaleString()}</span>],
          ['User', (e) => <div><div className="font-semibold">{e.user}</div><div className="text-xs text-ink-muted">{e.email}</div></div>],
          ['Message', (e) => <span className="text-danger/90">{e.text}</span>],
          ['Reason', (e) => e.reason],
          ['By', (e) => <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold uppercase">{e.source}</span>],
        ]} />
      )}
      {tab === 'ai' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-3">{Object.entries(ai.data?.bySource ?? {}).map(([k, v]) => <span key={k} className="panel px-3 py-2 text-sm"><Database className="mr-1.5 inline h-3.5 w-3.5 text-ink-muted" />{k}: <span className="tnum font-bold">{v}</span></span>)}</div>
          <Table q={{ data: ai.data?.failures, isLoading: ai.isLoading, error: ai.error }} empty="No AI commentary failures 🎉" cols={[
            ['Seq', (f) => f.seq],
            ['Match', (f) => f.matchId],
            ['Provider', (f) => f.provider ?? '—'],
            ['Error', (f) => <span className="line-clamp-2 max-w-sm text-xs text-danger">{f.error}</span>],
            ['Fallback used', (f) => <span className="line-clamp-2 max-w-sm text-xs text-ink-muted">{f.text}</span>],
          ]} />
        </div>
      )}
      {tab === 'audit' && (
        <Table q={audit} empty="No admin actions yet" cols={[
          ['When', (l) => <span className="text-xs text-ink-muted">{new Date(l.createdAt).toLocaleString()}</span>],
          ['Admin', (l) => l.user ?? '—'],
          ['Action', (l) => <span className="font-mono text-xs">{l.action}</span>],
          ['Match', (l) => l.matchId ?? '—'],
          ['Details', (l) => <span className="font-mono text-[11px] text-ink-muted">{JSON.stringify(l.details)}</span>],
        ]} />
      )}
    </div>
  );
}
