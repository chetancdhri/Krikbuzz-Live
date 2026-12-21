'use client';
/**
 * Player card: a slide-over with one player's match so far, built only from
 * this match's scorecard and ball records. Batting line and shot map,
 * scoring breakdown, bowling figures with a runs-per-over spell, and the key
 * moments they were part of. Escape or the backdrop closes it.
 */
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { useMoments } from '@/hooks';
import { FIELD, SHOT_COLORS, hasShot, shotKind, shotPoint } from '@/lib/cricket';
import { initials } from '@/lib/format';
import { usePlayerSheet } from '@/lib/store';
import type { BallEvent, ScorecardInnings, Team } from '@/lib/types';
import { Ground } from './Ground';

const ROLE: Record<string, string> = { BAT: 'Batter', BOWL: 'Bowler', AR: 'All-rounder', WK: 'Wicket-keeper' };

export function PlayerCard({ matchId, teams, scorecard, balls, lastSeq }: { matchId: string; teams: Team[]; scorecard: ScorecardInnings[]; balls: BallEvent[]; lastSeq: number }) {
  const { playerId, close } = usePlayerSheet();
  const closeRef = useRef<HTMLButtonElement>(null);
  const { data: moments } = useMoments(matchId, lastSeq);

  useEffect(() => {
    if (!playerId) return;
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [playerId, close]);

  const info = useMemo(() => {
    if (!playerId) return null;
    const team = teams.find((t) => t.players.some((p) => p.id === playerId));
    const player = team?.players.find((p) => p.id === playerId);
    if (!team || !player) return null;
    const bat = scorecard.map((i) => ({ inn: i, line: i.batting.find((b) => b.id === playerId) })).find((x) => x.line);
    const bowl = scorecard.map((i) => ({ inn: i, line: i.bowling.find((b) => b.id === playerId) })).find((x) => x.line);
    const faced = balls.filter((b) => b.strikerId === playerId && b.extraType !== 'WIDE');
    const breakdown = { dots: 0, ones: 0, twos: 0, threes: 0, fours: 0, sixes: 0 };
    for (const b of faced) {
      if (b.extraType === 'BYE' || b.extraType === 'LEG_BYE' || b.batRuns === 0) breakdown.dots++;
      else if (b.isSix) breakdown.sixes++;
      else if (b.isBoundary) breakdown.fours++;
      else if (b.batRuns === 1) breakdown.ones++;
      else if (b.batRuns === 2) breakdown.twos++;
      else breakdown.threes++;
    }
    const bowled = balls.filter((b) => b.bowlerId === playerId);
    const spell = new Map<string, { label: string; runs: number; wickets: number }>();
    for (const b of bowled) {
      const k = `${b.innings}:${b.over}`;
      const s = spell.get(k) ?? { label: `${b.over + 1}`, runs: 0, wickets: 0 };
      if (b.extraType !== 'BYE' && b.extraType !== 'LEG_BYE') s.runs += b.runs;
      if (b.wicket && b.dismissalType !== 'RUN_OUT') s.wickets++;
      spell.set(k, s);
    }
    return { team, player, bat, bowl, faced, breakdown, spell: [...spell.values()] };
  }, [playerId, teams, scorecard, balls]);

  const mine = (moments ?? []).filter((m) => playerId && m.playerIds.includes(playerId) && m.type !== 'WICKET').slice(-4);
  const maxSpell = Math.max(10, ...(info?.spell.map((s) => s.runs) ?? []));

  return (
    <AnimatePresence>
      {playerId && info && (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={`${info.player.name} player card`}>
          <motion.div className="absolute inset-0 bg-black/60 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close} />
          <motion.aside
            className="scrollbar-thin absolute inset-y-0 right-0 flex w-full max-w-md flex-col overflow-y-auto border-l border-line bg-bg-2 shadow-2xl"
            initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={{ type: 'spring', stiffness: 320, damping: 34 }}
          >
            {/* header */}
            <div className="relative overflow-hidden p-5" style={{ background: `linear-gradient(135deg, ${info.team.color}40, transparent 70%)` }}>
              <button ref={closeRef} onClick={close} className="absolute right-4 top-4 rounded-full bg-black/30 p-2 text-ink-muted transition hover:text-ink" aria-label="Close player card">
                <X className="h-4 w-4" />
              </button>
              <div className="flex items-center gap-4">
                <motion.span
                  initial={{ scale: 0.6, rotate: -8 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 16 }}
                  className="flex h-16 w-16 items-center justify-center rounded-2xl font-display text-xl font-black text-bg shadow-lg"
                  style={{ background: `linear-gradient(140deg, ${info.team.color}, ${info.team.color}aa)` }}
                >
                  {initials(info.player.name)}
                </motion.span>
                <div>
                  <div className="font-display text-xl font-black">{info.player.name}</div>
                  <div className="text-xs text-ink-muted">{ROLE[info.player.role] ?? info.player.role} · {info.team.name}</div>
                </div>
              </div>
            </div>

            <div className="space-y-5 p-5">
              {/* batting */}
              <section>
                <div className="label mb-2">Batting</div>
                {info.bat?.line ? (
                  <>
                    <div className="flex items-end justify-between rounded-2xl border border-line bg-black/20 p-4">
                      <div>
                        <div className="tnum font-display text-4xl font-black">
                          {info.bat.line.runs}<span className="text-lg text-ink-muted">{info.bat.line.isOut ? '' : '*'} ({info.bat.line.balls})</span>
                        </div>
                        <div className="mt-1 text-xs text-ink-muted">{info.bat.line.isOut ? info.bat.line.dismissal : info.bat.line.atCrease ? 'not out · at the crease' : 'not out'}</div>
                      </div>
                      <div className="grid grid-cols-3 gap-3 text-center">
                        {[['4s', info.bat.line.fours], ['6s', info.bat.line.sixes], ['SR', info.bat.line.strikeRate.toFixed(1)]].map(([l, v]) => (
                          <div key={l as string}><div className="tnum text-base font-black">{v}</div><div className="text-[10px] uppercase tracking-wider text-ink-faint">{l}</div></div>
                        ))}
                      </div>
                    </div>
                    <div className="mt-3 grid grid-cols-[minmax(0,1fr)_120px] items-center gap-3">
                      <div className="aspect-square w-full max-w-[220px]">
                        <Ground className="h-full w-full" labels={false}>
                          {info.faced.filter(hasShot).filter((b) => b.batRuns > 0 || b.wicket).map((b, i) => {
                            const p = shotPoint(b.shotAngle!, b.shotDistance!);
                            return (
                              <motion.line key={b.seq} x1={FIELD.batter.x} y1={FIELD.batter.y} x2={p.x} y2={p.y} stroke={SHOT_COLORS[shotKind(b)]} strokeWidth="0.9" strokeLinecap="round"
                                initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.45, delay: 0.2 + i * 0.03 }} />
                            );
                          })}
                        </Ground>
                      </div>
                      <ul className="space-y-1.5 text-xs">
                        {([['Dots', info.breakdown.dots, '#64748B'], ['1s', info.breakdown.ones, '#35A7FF'], ['2s', info.breakdown.twos, '#35A7FF'], ['3s', info.breakdown.threes, '#35A7FF'], ['4s', info.breakdown.fours, '#00E5A8'], ['6s', info.breakdown.sixes, '#FFC857']] as const).map(([l, v, c]) => (
                          <li key={l} className="flex items-center justify-between"><span className="flex items-center gap-1.5 text-ink-muted"><span className="h-2 w-2 rounded-full" style={{ background: c }} />{l}</span><span className="tnum font-bold">{v}</span></li>
                        ))}
                      </ul>
                    </div>
                  </>
                ) : (
                  <p className="rounded-xl bg-black/20 p-3 text-xs text-ink-muted">Has not batted in this match.</p>
                )}
              </section>

              {/* bowling */}
              <section>
                <div className="label mb-2">Bowling</div>
                {info.bowl?.line ? (
                  <>
                    <div className="grid grid-cols-5 gap-2 rounded-2xl border border-line bg-black/20 p-3 text-center">
                      {[['O', info.bowl.line.overs], ['M', info.bowl.line.maidens], ['R', info.bowl.line.runs], ['W', info.bowl.line.wickets], ['Econ', info.bowl.line.economy.toFixed(2)]].map(([l, v]) => (
                        <div key={l as string}><div className={l === 'W' ? 'tnum text-lg font-black text-danger' : 'tnum text-lg font-black'}>{v}</div><div className="text-[10px] uppercase tracking-wider text-ink-faint">{l}</div></div>
                      ))}
                    </div>
                    <div className="mt-3 flex h-24 items-end gap-1.5" aria-label="Runs per over in this spell">
                      {info.spell.map((s, i) => (
                        <div key={i} className="flex flex-1 flex-col items-center gap-1">
                          <span className="tnum text-[10px] text-ink-muted">{s.runs}</span>
                          <motion.span className="relative w-full rounded-t-md" style={{ background: s.runs >= 12 ? '#FF9F43' : s.runs <= 4 ? '#00E5A8' : '#35A7FF' }}
                            initial={{ height: 0 }} animate={{ height: `${(s.runs / maxSpell) * 64 + 4}px` }} transition={{ delay: 0.15 + i * 0.05, type: 'spring', stiffness: 200, damping: 20 }}>
                            {s.wickets > 0 && <span className="absolute -top-1 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-danger ring-2 ring-bg-2" />}
                          </motion.span>
                          <span className="text-[9px] text-ink-faint">ov {s.label}</span>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="rounded-xl bg-black/20 p-3 text-xs text-ink-muted">Has not bowled in this match.</p>
                )}
              </section>

              {mine.length > 0 && (
                <section>
                  <div className="label mb-2">Moments</div>
                  <ul className="space-y-2">
                    {mine.map((m) => (
                      <li key={`${m.seq}-${m.type}`} className="rounded-xl border border-white/5 bg-black/20 p-3 text-xs"><span className="font-semibold text-ink">{m.title}</span> <span className="tnum text-ink-faint">· {m.label}</span><div className="mt-0.5 text-ink-muted">{m.text}</div></li>
                    ))}
                  </ul>
                </section>
              )}
              <p className="text-[11px] text-ink-faint">Figures for this match only, from the recorded ball-by-ball data.</p>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}

/** A player name that opens their card. */
export function PlayerLink({ id, name, className }: { id: string; name: string; className?: string }) {
  const open = usePlayerSheet((s) => s.open);
  return (
    <button type="button" onClick={() => open(id)} className={`truncate text-left underline-offset-4 transition hover:text-accent hover:underline ${className ?? ''}`}>
      {name}
    </button>
  );
}
