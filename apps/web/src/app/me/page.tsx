'use client';
/**
 * Fan profile: points, accuracy, live rank, achievement badges (with
 * progress), and recent predictions with their results.
 */
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { Award, Check, Flame, Lock, Medal, MessageCircle, Target, Ticket, Trophy, UserRound, X, Zap } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/components/ui';
import { api } from '@/lib/api';
import { cn, timeAgo } from '@/lib/format';
import { useAuth } from '@/lib/store';
import type { Bucket } from '@/lib/types';

interface Badge { id: string; label: string; description: string; earned: boolean; progress: number; target: number }
interface Profile {
  user: { id: string; name: string; email: string; role: string; createdAt: string };
  stats: { predictions: number; scored: number; correct: number; points: number; bestStreak: number; chatMessages: number; matchesPlayed: number; demoRank: number | null; accuracy: number };
  demo: { rank: number; points: number } | null;
  badges: Badge[];
  recent: Array<{ id: string; matchId: string; matchTitle: string; innings: number; over: number; bucket: Bucket; createdAt: string; result: { actualRuns: number; actualBucket: Bucket; points: number; correct: boolean } | null }>;
}

const BADGE_ICON: Record<string, typeof Award> = {
  'first-call': Target, 'sharp-eye': Zap, 'hot-streak': Flame, 'half-century': Award, century: Trophy, regular: Check, globetrotter: Ticket, voice: MessageCircle, podium: Medal,
};

export default function ProfilePage() {
  const { user } = useAuth();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['profile', user?.id], queryFn: () => api<Profile>('/api/me/profile'), enabled: !!user });

  if (!mounted) return <div className="skeleton h-96 rounded-3xl" />;
  if (!user)
    return (
      <div className="panel mx-auto max-w-lg">
        <EmptyState icon={<UserRound className="h-6 w-6 text-accent" />} title="Your fan profile" message="Log in to see your points, badges and prediction history." action={<Link href="/login?next=/me" className="btn-primary mt-3">Log in</Link>} />
      </div>
    );
  if (isLoading) return <LoadingSkeleton lines={8} className="panel p-6" />;
  if (error || !data) return <ErrorState message={(error as Error)?.message} onRetry={() => refetch()} />;

  const s = data.stats;
  const earned = data.badges.filter((b) => b.earned).length;
  const tiles = [
    { label: 'Points', value: s.points, color: '#00E5A8' },
    { label: 'Live rank', value: s.demoRank ? `#${s.demoRank}` : '—', color: '#FFC857' },
    { label: 'Accuracy', value: `${s.accuracy}%`, color: '#35A7FF' },
    { label: 'Best streak', value: s.bestStreak, color: '#FF9F43' },
  ];

  return (
    <div className="space-y-6">
      <section className="glass relative overflow-clip rounded-3xl p-6 sm:p-8">
        <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-accent/10 blur-3xl" />
        <div className="relative flex flex-wrap items-center gap-5">
          <motion.span initial={{ scale: 0.6, rotate: -10 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 14 }}
            className="flex h-20 w-20 items-center justify-center rounded-3xl bg-gradient-to-br from-sky to-accent font-display text-3xl font-black text-bg shadow-glow">
            {data.user.name[0]}
          </motion.span>
          <div className="min-w-0">
            <h1 className="font-display text-3xl font-black tracking-tight">{data.user.name}</h1>
            <p className="text-sm text-ink-muted">{data.user.role === 'admin' ? 'Admin' : 'Fan'} · joined {timeAgo(data.user.createdAt)} · {earned}/{data.badges.length} badges</p>
          </div>
        </div>
        <div className="relative mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {tiles.map((t, i) => (
            <motion.div key={t.label} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 * i }} className="rounded-2xl border border-line bg-black/20 p-4">
              <div className="label">{t.label}</div>
              <div className="tnum mt-1 font-display text-3xl font-black" style={{ color: t.color }}>{t.value}</div>
            </motion.div>
          ))}
        </div>
        <p className="relative mt-3 text-xs text-ink-muted">{s.predictions} predictions · {s.scored} scored · {s.correct} correct · {s.matchesPlayed} {s.matchesPlayed === 1 ? 'match' : 'matches'} · {s.chatMessages} chat messages</p>
      </section>

      <section className="panel p-5 sm:p-6">
        <h2 className="mb-4 font-display text-lg font-bold">Badges</h2>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {data.badges.map((b, i) => {
            const Icon = BADGE_ICON[b.id] ?? Award;
            return (
              <motion.li key={b.id} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.03 * i }}
                className={cn('relative overflow-hidden rounded-2xl border p-4', b.earned ? 'border-gold/40 bg-gold/[0.06]' : 'border-line bg-black/20')}>
                {b.earned && <motion.span className="pointer-events-none absolute inset-0 bg-[linear-gradient(110deg,transparent_30%,rgba(255,200,87,.18)_50%,transparent_70%)]" initial={{ x: '-100%' }} animate={{ x: '100%' }} transition={{ duration: 1.6, delay: 0.3 + 0.08 * i }} />}
                <span className={cn('flex h-10 w-10 items-center justify-center rounded-xl', b.earned ? 'bg-gold/20 text-gold' : 'bg-white/5 text-ink-faint')}>
                  {b.earned ? <Icon className="h-5 w-5" /> : <Lock className="h-4 w-4" />}
                </span>
                <div className={cn('mt-3 text-sm font-bold', !b.earned && 'text-ink-muted')}>{b.label}</div>
                <div className="text-[11px] leading-snug text-ink-faint">{b.description}</div>
                {!b.earned && b.target > 1 && (
                  <div className="mt-2.5" aria-label={`${b.progress} of ${b.target}`}>
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/5"><motion.div className="h-full bg-sky" initial={{ width: 0 }} animate={{ width: `${(b.progress / b.target) * 100}%` }} transition={{ delay: 0.2, duration: 0.6 }} /></div>
                    <div className="tnum mt-1 text-[10px] text-ink-faint">{b.progress}/{b.target}</div>
                  </div>
                )}
              </motion.li>
            );
          })}
        </ul>
      </section>

      <section className="panel overflow-hidden">
        <h2 className="border-b border-line px-5 py-4 font-display text-lg font-bold">Recent predictions</h2>
        {data.recent.length === 0 ? (
          <EmptyState icon={<Target className="h-6 w-6 text-accent" />} title="No predictions yet" message="Call the runs in the next over from the Predictions tab." action={<Link href="/matches/demo" className="btn-primary mt-3">Go to the live match</Link>} />
        ) : (
          <ul className="divide-y divide-line">
            {data.recent.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                <div className="min-w-0">
                  <div className="truncate font-semibold">Over {p.over + 1}, innings {p.innings} · picked <span className="text-accent">{p.bucket}</span></div>
                  <div className="truncate text-xs text-ink-muted">{p.matchTitle} · {timeAgo(p.createdAt)}</div>
                </div>
                {p.result ? (
                  <span className={cn('flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold', p.result.correct ? 'bg-accent/15 text-accent' : p.result.points ? 'bg-sky/15 text-sky' : 'bg-white/5 text-ink-muted')}>
                    {p.result.correct ? <Check className="h-3.5 w-3.5" /> : p.result.points ? null : <X className="h-3.5 w-3.5" />}
                    +{p.result.points} · {p.result.actualRuns} runs
                  </span>
                ) : (
                  <span className="shrink-0 rounded-full bg-white/5 px-2.5 py-1 text-xs text-ink-muted">Pending</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
