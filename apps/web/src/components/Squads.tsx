'use client';
/**
 * Squads: both playing XIs in batting order, with each player's role, live
 * status (batting, out, yet to bat) and their figures so far in this match.
 */
import { motion } from 'framer-motion';
import { Users } from 'lucide-react';
import { cn } from '@/lib/format';
import type { ScorecardInnings, Team } from '@/lib/types';
import { PlayerLink } from './PlayerCard';
import { TeamBadge } from './ui';

const ROLE: Record<string, { label: string; color: string }> = {
  BAT: { label: 'Batter', color: '#35A7FF' },
  BOWL: { label: 'Bowler', color: '#FF5C7A' },
  AR: { label: 'All-rounder', color: '#FFC857' },
  WK: { label: 'Keeper', color: '#00E5A8' },
};

export function Squads({ teams, scorecard }: { teams: Team[]; scorecard: ScorecardInnings[] }) {
  return (
    <div className="grid gap-4 p-4 sm:p-5 md:grid-cols-2">
      {teams.map((team, ti) => {
        const batInn = scorecard.find((i) => i.battingTeam.id === team.id);
        const bowlInn = scorecard.find((i) => i.bowlingTeam.id === team.id);
        const players = [...team.players].sort((a, b) => a.battingOrder - b.battingOrder);
        return (
          <section key={team.id} aria-label={`${team.name} squad`} className="overflow-clip rounded-3xl border border-line">
            <header className="relative flex items-center gap-3 px-4 py-3.5" style={{ background: `linear-gradient(110deg, ${team.color}33, transparent 70%)` }}>
              <TeamBadge team={team} />
              <div className="min-w-0">
                <h3 className="truncate font-display font-bold">{team.name}</h3>
                <p className="text-xs text-ink-muted">{batInn ? `${batInn.runs}/${batInn.wickets} (${batInn.overs})` : 'Yet to bat'}</p>
              </div>
              <Users className="ml-auto h-4 w-4 text-ink-faint" />
            </header>
            <ol>
              {players.map((p, i) => {
                const bat = batInn?.batting.find((b) => b.id === p.id);
                const bowl = bowlInn?.bowling.find((b) => b.id === p.id);
                const role = ROLE[p.role] ?? ROLE.BAT;
                const status = bat?.atCrease ? (bat.onStrike ? 'On strike' : 'Batting') : bat?.isOut ? bat.dismissal : bat ? 'Not out' : batInn?.completed ? 'Did not bat' : 'Yet to bat';
                return (
                  <motion.li
                    key={p.id}
                    initial={{ opacity: 0, x: ti ? 12 : -12 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: i * 0.025, duration: 0.25 }}
                    className={cn('flex items-center gap-3 border-t border-line/60 px-4 py-2.5', bat?.atCrease && 'bg-accent/[.06]')}
                  >
                    <span className="tnum w-5 text-right text-xs text-ink-faint">{p.battingOrder}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <PlayerLink id={p.id} name={p.name} className="text-sm font-semibold text-ink" />
                        {bat?.atCrease && <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-60" /><span className="relative inline-flex h-2 w-2 rounded-full bg-accent" /></span>}
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px]">
                        <span className="shrink-0 whitespace-nowrap rounded px-1.5 py-px font-semibold" style={{ color: role.color, background: `${role.color}1a` }}>{role.label}</span>
                        <span className={cn('truncate', bat?.atCrease ? 'text-accent' : 'text-ink-faint')}>{status}</span>
                      </div>
                    </div>
                    <div className="tnum shrink-0 text-right text-xs leading-tight">
                      {bat && <div className="font-bold text-ink">{bat.runs}<span className="font-normal text-ink-muted"> ({bat.balls})</span></div>}
                      {bowl && <div className="text-ink-muted">{bowl.wickets}/{bowl.runs} <span className="text-ink-faint">({bowl.overs})</span></div>}
                      {!bat && !bowl && <span className="text-ink-faint">—</span>}
                    </div>
                  </motion.li>
                );
              })}
            </ol>
          </section>
        );
      })}
    </div>
  );
}
