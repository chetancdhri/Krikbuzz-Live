'use client';
/**
 * Live ball tracker: the current over's shots on a top-down field. The latest
 * delivery flies out along an arc (lofted for sixes and catches), lands with a
 * ripple, and earlier balls of the over stay as faint markers.
 */
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Radar } from 'lucide-react';
import { useMemo } from 'react';
import { FIELD, SHOT_COLORS, hasShot, regionName, shotKind, shotPoint, sixMetres } from '@/lib/cricket';
import type { BallEvent, Team } from '@/lib/types';
import { Ground } from './Ground';

export function arcPath(x: number, y: number, lofted: boolean) {
  const { x: bx, y: by } = FIELD.batter;
  const mx = (bx + x) / 2;
  const my = (by + y) / 2;
  // lift the control point perpendicular to the shot, more for lofted shots
  const dx = x - bx;
  const dy = y - by;
  const len = Math.hypot(dx, dy) || 1;
  const lift = lofted ? Math.min(34, len * 0.45) : Math.min(8, len * 0.12);
  return `M ${bx} ${by} Q ${mx - (dy / len) * lift * 0.35} ${my - lift} ${x} ${y}`;
}

export function FieldView({ balls, teams }: { balls: BallEvent[]; teams: Team[] }) {
  const reduce = useReducedMotion();
  const names = useMemo(() => new Map(teams.flatMap((t) => t.players.map((p) => [p.id, p.name] as const))), [teams]);
  const last = balls[balls.length - 1];
  const over = useMemo(() => (last ? balls.filter((b) => b.innings === last.innings && b.over === last.over) : []), [balls, last]);
  const earlier = over.filter((b) => b.seq !== last?.seq && hasShot(b));

  const latest = last && hasShot(last) ? last : null;
  const kind = last ? shotKind(last) : 'dot';
  const color = SHOT_COLORS[kind];
  const p = latest ? shotPoint(latest.shotAngle, latest.shotDistance) : null;
  const lofted = !!latest && (latest.isSix || latest.wicket);

  const caption = !last
    ? 'Waiting for the first ball'
    : last.extraType === 'WIDE'
      ? 'Wide — no shot played'
      : last.extraType === 'BYE' || last.extraType === 'LEG_BYE'
        ? `${last.extras} ${last.extraType === 'BYE' ? 'bye' : 'leg bye'}${last.extras > 1 ? 's' : ''}`
        : last.wicket && !latest
          ? `${last.dismissalType?.replace('_', ' ').toLowerCase() ?? 'out'}`
          : latest
            ? `${last.wicket ? `${last.dismissalType?.replace('_', ' ').toLowerCase()} · ` : ''}${regionName(latest.shotAngle)}${last.isSix ? ` · est. ${sixMetres(latest.shotDistance)} m` : ''}`
            : 'Defended / left alone';

  return (
    <div className="relative flex h-full flex-col overflow-hidden rounded-3xl border border-line bg-gradient-to-b from-[#0d1a17] to-bg-2/80 p-4">
      <div className="mb-2 flex items-center justify-between">
        <span className="label flex items-center gap-1.5"><Radar className="h-3.5 w-3.5 text-accent" />Ball tracker</span>
        {last && <span className="tnum rounded-md bg-white/5 px-2 py-0.5 text-[11px] font-semibold text-ink-muted">Over {last.over + 1}</span>}
      </div>

      <div className="relative mx-auto aspect-square w-full max-w-[300px]">
        <Ground className="h-full w-full drop-shadow-[0_20px_40px_rgba(0,0,0,.45)]">
          {/* earlier shots this over */}
          {earlier.map((b) => {
            const q = shotPoint(b.shotAngle!, b.shotDistance!);
            const c = SHOT_COLORS[shotKind(b)];
            return (
              <g key={b.seq} opacity={0.55}>
                <line x1={FIELD.batter.x} y1={FIELD.batter.y} x2={q.x} y2={q.y} stroke={c} strokeOpacity="0.35" strokeWidth="0.6" strokeDasharray="1.5 1.5" />
                <circle cx={q.x} cy={q.y} r="1.8" fill={c} />
              </g>
            );
          })}

          {/* the latest delivery */}
          <AnimatePresence>
            {latest && p && (
              <motion.g key={latest.seq} initial={{ opacity: 1 }} exit={{ opacity: 0 }}>
                {/* ground shadow of the ball path */}
                <motion.line
                  x1={FIELD.batter.x} y1={FIELD.batter.y} x2={p.x} y2={p.y}
                  stroke="#000" strokeOpacity="0.35" strokeWidth="1.2" strokeLinecap="round"
                  initial={{ pathLength: reduce ? 1 : 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9, ease: 'easeOut' }}
                />
                <motion.path
                  d={arcPath(p.x, p.y, lofted)} fill="none" stroke={color} strokeWidth="1.4" strokeLinecap="round"
                  style={{ filter: `drop-shadow(0 0 3px ${color})` }}
                  initial={{ pathLength: reduce ? 1 : 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9, ease: [0.2, 0.7, 0.3, 1] }}
                />
                {/* landing ripple */}
                {!reduce &&
                  [0, 0.25].map((d) => (
                    <motion.circle
                      key={d} cx={p.x} cy={p.y} r="2" fill="none" stroke={color} strokeWidth="0.8"
                      initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: [0.4, 3.2], opacity: [0.9, 0] }}
                      transition={{ delay: 0.85 + d, duration: 1.1, ease: 'easeOut' }}
                      style={{ transformOrigin: `${p.x}px ${p.y}px` }}
                    />
                  ))}
                <motion.circle
                  cx={p.x} cy={p.y} r="2.6" fill={color} stroke="#fff" strokeWidth="0.6"
                  initial={{ scale: reduce ? 1 : 0 }} animate={{ scale: 1 }} transition={{ delay: reduce ? 0 : 0.8, type: 'spring', stiffness: 500, damping: 18 }}
                  style={{ transformOrigin: `${p.x}px ${p.y}px` }}
                />
              </motion.g>
            )}
          </AnimatePresence>

          {/* batter */}
          <circle cx={FIELD.batter.x} cy={FIELD.batter.y} r="1.9" fill="#F5F7FA" stroke="#080B12" strokeWidth="0.5" />
        </Ground>
      </div>

      <AnimatePresence mode="wait">
        {last && (
          <motion.div
            key={last.seq}
            initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.25 }}
            className="mt-3 flex items-center gap-3 rounded-xl border border-white/5 bg-black/25 px-3 py-2"
          >
            <span className="tnum flex h-9 min-w-9 items-center justify-center rounded-full border font-black" style={{ color, borderColor: `${color}66`, background: `${color}1a` }}>
              {last.wicket ? 'W' : last.extraType === 'WIDE' ? 'wd' : last.runs}
            </span>
            <div className="min-w-0 text-xs">
              <div className="truncate font-semibold text-ink">
                <span className="tnum text-ink-muted">{last.label}</span> · {names.get(last.bowlerId)?.split(' ').pop()} to {names.get(last.strikerId)?.split(' ').pop()}
              </div>
              <div className="truncate text-ink-muted">{caption.charAt(0).toUpperCase() + caption.slice(1)}</div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
