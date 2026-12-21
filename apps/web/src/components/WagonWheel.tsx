'use client';
/**
 * Wagon wheel: every scoring shot of an innings drawn from the batter's
 * crease to where it went, filterable by batter and shot type, with an
 * off/leg split and the busiest scoring zone.
 */
import { motion, useReducedMotion } from 'framer-motion';
import { Crosshair } from 'lucide-react';
import { useMemo, useState } from 'react';
import { FIELD, SHOT_COLORS, hasShot, isOffSide, regionName, shotKind, shotPoint, type ShotKind } from '@/lib/cricket';
import { cn } from '@/lib/format';
import type { BallEvent, Team } from '@/lib/types';
import { Ground } from './Ground';

const FILTERS: Array<{ id: ShotKind; label: string }> = [
  { id: 'run', label: '1s 2s 3s' },
  { id: 'four', label: 'Fours' },
  { id: 'six', label: 'Sixes' },
  { id: 'wicket', label: 'Catches' },
];

export function WagonWheel({ balls, teams, innings: inningsOptions }: { balls: BallEvent[]; teams: Team[]; innings: Array<{ number: number; team: string }> }) {
  const reduce = useReducedMotion();
  const [innings, setInnings] = useState(inningsOptions[inningsOptions.length - 1]?.number ?? 1);
  const [batter, setBatter] = useState<string>('all');
  const [kinds, setKinds] = useState<Set<ShotKind>>(new Set(['run', 'four', 'six', 'wicket']));
  const names = useMemo(() => new Map(teams.flatMap((t) => t.players.map((p) => [p.id, p.name] as const))), [teams]);

  const inInnings = useMemo(() => balls.filter((b) => b.innings === innings && hasShot(b)), [balls, innings]);
  const batters = useMemo(() => {
    const runs = new Map<string, number>();
    for (const b of balls) if (b.innings === innings && b.extraType !== 'BYE' && b.extraType !== 'LEG_BYE' && b.extraType !== 'WIDE') runs.set(b.strikerId, (runs.get(b.strikerId) ?? 0) + b.batRuns);
    return [...runs.entries()].sort((a, z) => z[1] - a[1]);
  }, [balls, innings]);

  const shots = inInnings.filter((b) => (batter === 'all' || b.strikerId === batter) && kinds.has(shotKind(b)));
  const scoring = shots.filter((b) => b.batRuns > 0);
  const off = scoring.filter((b) => isOffSide(b.shotAngle!)).reduce((s, b) => s + b.batRuns, 0);
  const leg = scoring.filter((b) => !isOffSide(b.shotAngle!)).reduce((s, b) => s + b.batRuns, 0);
  const zones = new Map<string, number>();
  for (const b of scoring) zones.set(regionName(b.shotAngle!), (zones.get(regionName(b.shotAngle!)) ?? 0) + b.batRuns);
  const topZone = [...zones.entries()].sort((a, z) => z[1] - a[1])[0];
  const offPct = off + leg ? Math.round((off / (off + leg)) * 100) : 50;

  const toggle = (k: ShotKind) =>
    setKinds((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n.size ? n : s;
    });

  return (
    <div className="rounded-2xl border border-line p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <span className="label flex items-center gap-1.5"><Crosshair className="h-3.5 w-3.5 text-accent" />Wagon wheel</span>
        <div className="flex gap-1 rounded-xl bg-black/20 p-1">
          {inningsOptions.map((o) => (
            <button key={o.number} onClick={() => { setInnings(o.number); setBatter('all'); }} className={cn('rounded-lg px-2.5 py-1 text-xs font-semibold transition', innings === o.number ? 'bg-white/10 text-ink' : 'text-ink-muted hover:text-ink')}>
              {o.team}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_200px]">
        <div className="relative mx-auto aspect-square w-full max-w-[360px]">
          <Ground className="h-full w-full">
            {shots.map((b, i) => {
              const p = shotPoint(b.shotAngle!, b.shotDistance!);
              const c = SHOT_COLORS[shotKind(b)];
              return (
                <g key={`${batter}-${b.seq}`}>
                  <motion.line
                    x1={FIELD.batter.x} y1={FIELD.batter.y} x2={p.x} y2={p.y}
                    stroke={c} strokeWidth={b.isSix ? 1 : 0.7} strokeOpacity={0.85} strokeLinecap="round"
                    initial={{ pathLength: reduce ? 1 : 0 }} animate={{ pathLength: 1 }}
                    transition={{ duration: 0.5, delay: reduce ? 0 : Math.min(i * 0.012, 1.2) }}
                  />
                  {(b.isSix || b.wicket) && <circle cx={p.x} cy={p.y} r="1.4" fill={c} />}
                </g>
              );
            })}
            <circle cx={FIELD.batter.x} cy={FIELD.batter.y} r="1.6" fill="#F5F7FA" />
          </Ground>
          {shots.length === 0 && <div className="absolute inset-0 flex items-center justify-center text-sm text-ink-muted">No shots to show yet</div>}
        </div>

        <div className="space-y-4">
          <label className="block">
            <span className="label mb-1.5 block">Batter</span>
            <select value={batter} onChange={(e) => setBatter(e.target.value)} className="input py-2 text-xs">
              <option value="all">All batters</option>
              {batters.map(([id, runs]) => <option key={id} value={id}>{names.get(id) ?? id} ({runs})</option>)}
            </select>
          </label>

          <div className="flex flex-wrap gap-1.5">
            {FILTERS.map((f) => (
              <button
                key={f.id} onClick={() => toggle(f.id)} aria-pressed={kinds.has(f.id)}
                className={cn('flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition', kinds.has(f.id) ? 'border-white/15 bg-white/[0.06] text-ink' : 'border-white/5 text-ink-faint line-through')}
              >
                <span className="h-2 w-2 rounded-full" style={{ background: SHOT_COLORS[f.id] }} />{f.label}
              </button>
            ))}
          </div>

          <div>
            <div className="mb-1.5 flex justify-between text-[11px] font-semibold"><span className="text-ink-muted">Leg <span className="tnum text-ink">{leg}</span></span><span className="text-ink-muted">Off <span className="tnum text-ink">{off}</span></span></div>
            <div className="flex h-2.5 overflow-hidden rounded-full bg-white/5">
              <motion.div className="bg-sky" animate={{ width: `${100 - offPct}%` }} transition={{ type: 'spring', stiffness: 120, damping: 20 }} />
              <motion.div className="bg-accent" animate={{ width: `${offPct}%` }} transition={{ type: 'spring', stiffness: 120, damping: 20 }} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-center">
            <div className="rounded-xl bg-black/20 p-2.5"><div className="tnum text-lg font-black">{scoring.reduce((s, b) => s + b.batRuns, 0)}</div><div className="text-[10px] uppercase tracking-wider text-ink-faint">Runs shown</div></div>
            <div className="rounded-xl bg-black/20 p-2.5"><div className="truncate text-sm font-black text-gold">{topZone?.[0] ?? '—'}</div><div className="text-[10px] uppercase tracking-wider text-ink-faint">Busiest zone{topZone ? ` · ${topZone[1]}` : ''}</div></div>
          </div>
          <p className="text-[11px] leading-relaxed text-ink-faint">Shot directions are simulated tracking data recorded with each ball.</p>
        </div>
      </div>
    </div>
  );
}
