'use client';
/**
 * Moment celebrations over the scoreboard, raised only for balls that arrive
 * live: a lofted ball and gold confetti for a SIX, a ball racing to the rope
 * for a FOUR, stumps and flying bails for a WICKET, and a trophy for the win.
 * Respects reduced-motion (text only, no particles).
 */
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Trophy } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { sixMetres } from '@/lib/cricket';
import type { Flash } from '@/lib/live';
import type { Team } from '@/lib/types';

const COLORS = { six: '#FFC857', four: '#00E5A8', wicket: '#FF5C7A', win: '#FFC857', milestone: '#B794FF' } as const;
const DURATION = { six: 2400, four: 2000, wicket: 2400, win: 4200, milestone: 3200 } as const;

function CricketBall({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <defs>
        <radialGradient id="cb" cx="35%" cy="30%" r="70%"><stop offset="0%" stopColor="#ff6b6b" /><stop offset="60%" stopColor="#c81e1e" /><stop offset="100%" stopColor="#6b0d0d" /></radialGradient>
      </defs>
      <circle cx="12" cy="12" r="11" fill="url(#cb)" />
      <path d="M5 4.5c3 3 3 12 0 15M19 4.5c-3 3-3 12 0 15" stroke="#fde6d0" strokeWidth="0.9" strokeDasharray="1.2 1.1" fill="none" />
    </svg>
  );
}

function Confetti({ color, count = 28, multi = false }: { color: string; count?: number; multi?: boolean }) {
  const parts = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
        const r = 120 + Math.random() * 160;
        const palette = ['#FFC857', '#00E5A8', '#35A7FF', '#FF5C7A', '#F5F7FA'];
        return { x: Math.cos(a) * r, y: Math.sin(a) * r * 0.7 - 30, rot: Math.random() * 720 - 360, w: 4 + Math.random() * 6, c: multi ? palette[i % palette.length] : i % 3 === 0 ? '#F5F7FA' : color, d: Math.random() * 0.15 };
      }),
    [color, count, multi],
  );
  return (
    <div className="absolute left-1/2 top-1/2">
      {parts.map((p, i) => (
        <motion.span
          key={i}
          className="absolute block rounded-[2px]"
          style={{ width: p.w, height: p.w * 0.45, background: p.c }}
          initial={{ x: 0, y: 0, opacity: 1, rotate: 0, scale: 0.6 }}
          animate={{ x: p.x, y: [0, p.y, p.y + 140], opacity: [1, 1, 0], rotate: p.rot, scale: 1 }}
          transition={{ duration: 1.9, delay: 0.15 + p.d, ease: [0.15, 0.6, 0.4, 1], times: [0, 0.45, 1] }}
        />
      ))}
    </div>
  );
}

function Stumps({ color }: { color: string }) {
  return (
    <div className="relative mb-2 h-20 w-16">
      {/* bails */}
      <motion.span className="absolute left-[10px] top-0 h-1.5 w-5 rounded-full bg-[#f3d9a4]" initial={{ x: 0, y: 0, rotate: 0 }} animate={{ x: -46, y: [-0, -40, 30], rotate: -400, opacity: [1, 1, 0] }} transition={{ delay: 0.32, duration: 1.1, ease: 'easeOut' }} />
      <motion.span className="absolute right-[10px] top-0 h-1.5 w-5 rounded-full bg-[#f3d9a4]" initial={{ x: 0, y: 0, rotate: 0 }} animate={{ x: 50, y: [-0, -52, 26], rotate: 380, opacity: [1, 1, 0] }} transition={{ delay: 0.32, duration: 1.1, ease: 'easeOut' }} />
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="absolute bottom-0 h-[72px] w-2 rounded-t-full bg-gradient-to-b from-[#f7e7c4] to-[#c9a86a]"
          style={{ left: 8 + i * 20, transformOrigin: 'bottom center' }}
          initial={{ rotate: 0 }}
          animate={{ rotate: i === 1 ? [0, -16, -12] : i === 0 ? [0, -5, -4] : [0, 6, 5] }}
          transition={{ delay: 0.3, duration: 0.5, ease: 'easeOut' }}
        />
      ))}
      {/* the ball arrives */}
      <motion.span className="absolute bottom-3 left-1/2" initial={{ x: -160, y: 10, opacity: 0 }} animate={{ x: -11, y: 0, opacity: [0, 1, 1, 0] }} transition={{ duration: 0.32, ease: 'easeIn', times: [0, 0.2, 0.9, 1] }}>
        <CricketBall size={20} />
      </motion.span>
      <motion.span className="absolute inset-x-0 bottom-6 mx-auto h-16 w-16 rounded-full" style={{ background: `radial-gradient(circle, ${color}88, transparent 70%)` }} initial={{ scale: 0, opacity: 0 }} animate={{ scale: [0, 2.4], opacity: [0.9, 0] }} transition={{ delay: 0.3, duration: 0.8 }} />
    </div>
  );
}

export function Celebration({ flash, teams }: { flash: Flash | null; teams: Team[] }) {
  const reduce = useReducedMotion();
  const [visible, setVisible] = useState<Flash | null>(null);
  const names = useMemo(() => new Map(teams.flatMap((t) => t.players.map((p) => [p.id, p.name] as const))), [teams]);

  useEffect(() => {
    // only fresh moments: never replay an old flash when the page remounts
    if (!flash || Date.now() - flash.at > 2500) return;
    setVisible(flash);
    const t = setTimeout(() => setVisible((v) => (v === flash ? null : v)), DURATION[flash.kind]);
    return () => clearTimeout(t);
  }, [flash]);

  const color = visible ? COLORS[visible.kind] : '#fff';
  const b = visible?.ball;
  const detail =
    visible?.kind === 'wicket' && b
      ? `${names.get(b.dismissedPlayerId ?? '') ?? 'Batter'} · ${(b.dismissalType ?? 'out').replace('_', ' ').toLowerCase()}`
      : visible?.kind === 'six' && b?.shotDistance
        ? `${names.get(b.strikerId)?.split(' ').pop() ?? ''} · est. ${sixMetres(b.shotDistance)} m`
        : visible?.kind === 'four' && b
          ? `${names.get(b.strikerId) ?? ''}`
          : visible?.detail;

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key={`${visible.kind}-${visible.seq}`}
          className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center overflow-hidden"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.4 } }}
          aria-live="polite"
        >
          <motion.div className="absolute inset-0 backdrop-blur-[2px]" style={{ background: `radial-gradient(circle at 50% 50%, ${color}38, rgba(8,11,18,.72) 70%)` }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} />
          {visible.kind === 'wicket' && !reduce && <motion.div className="absolute inset-0" style={{ boxShadow: `inset 0 0 120px ${color}` }} animate={{ opacity: [0, 1, 0.3, 0.8, 0] }} transition={{ duration: 1.4 }} />}

          {/* SIX: ball lofted across the stadium with a trail */}
          {visible.kind === 'six' && !reduce && (
            <motion.div className="absolute left-[8%] top-[85%]" initial={{ x: 0, y: 0 }} animate={{ x: ['0vw', '35vw', '80vw'], y: [0, -260, -40] }} transition={{ duration: 1.2, ease: 'easeOut' }}>
              <motion.div animate={{ rotate: 720 }} transition={{ duration: 1.2, ease: 'linear' }}><CricketBall size={26} /></motion.div>
              <span className="absolute left-1/2 top-1/2 -z-10 h-3 w-40 -translate-y-1/2 -translate-x-full rounded-full" style={{ background: `linear-gradient(90deg, transparent, ${color}aa)` }} />
            </motion.div>
          )}
          {/* FOUR: ball races along the turf to the rope */}
          {visible.kind === 'four' && !reduce && (
            <>
              {[0, 1, 2, 3].map((i) => (
                <motion.span key={i} className="absolute h-[2px] rounded-full" style={{ top: `${58 + i * 5}%`, width: 120 + i * 40, background: `linear-gradient(90deg, transparent, ${color})` }} initial={{ left: '-30%', opacity: 0 }} animate={{ left: '110%', opacity: [0, 1, 0] }} transition={{ duration: 0.7, delay: i * 0.06, ease: 'easeIn' }} />
              ))}
              <motion.div className="absolute top-[64%]" initial={{ left: '-5%' }} animate={{ left: '105%' }} transition={{ duration: 0.75, ease: 'easeIn' }}>
                <motion.div animate={{ rotate: 900 }} transition={{ duration: 0.75, ease: 'linear' }}><CricketBall size={22} /></motion.div>
              </motion.div>
            </>
          )}
          {(visible.kind === 'six' || visible.kind === 'win' || visible.kind === 'milestone') && !reduce && <Confetti color={color} count={visible.kind === 'six' ? 30 : 48} multi={visible.kind !== 'six'} />}
          {visible.kind === 'milestone' && !reduce && (
            <motion.span className="absolute h-64 w-64 rounded-full border-2" style={{ borderColor: `${color}88` }} initial={{ scale: 0.2, opacity: 1 }} animate={{ scale: 2.4, opacity: 0 }} transition={{ duration: 1.4, ease: 'easeOut' }} />
          )}

          <div className="relative flex flex-col items-center text-center">
            {visible.kind === 'wicket' && !reduce && <Stumps color={color} />}
            {visible.kind === 'win' && (
              <motion.div className="relative mb-3" initial={{ scale: 0, rotate: -20 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 14 }}>
                <motion.span className="absolute inset-[-28px] rounded-full" style={{ background: `conic-gradient(from 0deg, transparent, ${color}55, transparent 30%, ${color}55, transparent 60%)` }} animate={{ rotate: 360 }} transition={{ duration: 6, repeat: Infinity, ease: 'linear' }} />
                <Trophy className="relative h-16 w-16 drop-shadow-[0_0_24px_rgba(255,200,87,.8)]" style={{ color }} />
              </motion.div>
            )}
            <motion.div
              className="flex font-display text-6xl font-black italic tracking-tighter sm:text-8xl"
              style={{ color, textShadow: `0 0 50px ${color}, 0 4px 0 rgba(0,0,0,.4)` }}
              initial={{ scale: reduce ? 1 : 2.2, opacity: 0, skewX: visible.kind === 'four' ? -14 : 0 }}
              animate={{ scale: 1, opacity: 1, skewX: visible.kind === 'four' ? -8 : 0 }}
              transition={{ type: 'spring', stiffness: 340, damping: 16, delay: visible.kind === 'wicket' ? 0.35 : visible.kind === 'four' ? 0.3 : 0.1 }}
            >
              {visible.text.split('').map((ch, i) => (
                <motion.span key={i} initial={{ y: reduce ? 0 : 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.12 + i * 0.04 + (visible.kind === 'wicket' ? 0.35 : 0) }}>
                  {ch === ' ' ? '\u00A0' : ch}
                </motion.span>
              ))}
            </motion.div>
            {detail && (
              <motion.div className="mt-2 rounded-full border border-white/10 bg-black/40 px-4 py-1.5 text-sm font-semibold text-ink" initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.55 }}>
                {detail}
              </motion.div>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export { CricketBall };
