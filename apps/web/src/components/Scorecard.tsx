'use client';
import { PlayerLink } from './PlayerCard';
import { useState } from 'react';
import { cn } from '@/lib/format';
import type { ScorecardInnings } from '@/lib/types';
import { EmptyState } from './ui';

export function Scorecard({ innings }: { innings: ScorecardInnings[] }) {
  const [sel, setSel] = useState(innings.length - 1);
  const inn = innings[Math.min(sel, innings.length - 1)];
  if (!inn) return <EmptyState title="No scorecard yet" />;
  return (
    <div className="p-4 sm:p-5">
      <div className="mb-4 flex gap-2">
        {innings.map((i, idx) => (
          <button key={i.number} onClick={() => setSel(idx)} className={cn('rounded-xl border px-3.5 py-2 text-sm font-semibold transition', idx === sel ? 'border-accent/40 bg-accent/10 text-accent' : 'border-line text-ink-muted hover:text-ink')}>
            {i.battingTeam.shortName} <span className="tnum">{i.runs}/{i.wickets}</span> <span className="text-xs font-normal">({i.overs})</span>
          </button>
        ))}
      </div>

      <div className="overflow-x-auto rounded-2xl border border-line">
        <table className="w-full min-w-[480px] text-sm">
          <thead className="bg-white/[0.03] text-[11px] uppercase tracking-wider text-ink-muted">
            <tr>
              <th className="px-4 py-2.5 text-left font-semibold">{inn.battingTeam.name} — Batting</th>
              <th className="px-2 text-right">R</th><th className="px-2 text-right">B</th><th className="px-2 text-right">4s</th><th className="px-2 text-right">6s</th><th className="px-4 text-right">SR</th>
            </tr>
          </thead>
          <tbody className="tnum divide-y divide-line">
            {inn.batting.map((b) => (
              <tr key={b.id} className={cn(b.atCrease && 'bg-accent/[0.04]')}>
                <td className="px-4 py-2.5">
                  <div className="font-semibold"><PlayerLink id={b.id} name={b.name} />{b.onStrike && <span className="text-accent"> *</span>}</div>
                  <div className={cn('text-xs', b.isOut ? 'text-ink-muted' : 'text-accent')}>{b.isOut ? b.dismissal : b.atCrease ? 'batting' : 'not out'}</div>
                </td>
                <td className="px-2 text-right font-bold">{b.runs}</td>
                <td className="px-2 text-right text-ink-muted">{b.balls}</td>
                <td className="px-2 text-right text-ink-muted">{b.fours}</td>
                <td className="px-2 text-right text-ink-muted">{b.sixes}</td>
                <td className="px-4 text-right text-ink-muted">{b.strikeRate.toFixed(1)}</td>
              </tr>
            ))}
            <tr className="bg-white/[0.02]">
              <td className="px-4 py-2.5 text-ink-muted">Extras <span className="text-xs">(w {inn.extras.wides}, nb {inn.extras.noBalls}, b {inn.extras.byes}, lb {inn.extras.legByes})</span></td>
              <td className="px-2 text-right font-semibold" colSpan={5}>{inn.extras.total}</td>
            </tr>
            <tr className="bg-white/[0.04]">
              <td className="px-4 py-3 font-bold">Total</td>
              <td className="px-4 text-right font-black" colSpan={5}>{inn.runs}/{inn.wickets} <span className="text-xs font-normal text-ink-muted">({inn.overs} ov, RR {inn.runRate.toFixed(2)})</span></td>
            </tr>
          </tbody>
        </table>
      </div>
      {inn.didNotBat.length > 0 && <p className="mt-2 text-xs text-ink-muted"><span className="font-semibold text-ink">Yet to bat:</span> {inn.didNotBat.map((p) => p.name).join(', ')}</p>}

      <div className="mt-5 overflow-x-auto rounded-2xl border border-line">
        <table className="w-full min-w-[480px] text-sm">
          <thead className="bg-white/[0.03] text-[11px] uppercase tracking-wider text-ink-muted">
            <tr>
              <th className="px-4 py-2.5 text-left font-semibold">{inn.bowlingTeam.name} — Bowling</th>
              <th className="px-2 text-right">O</th><th className="px-2 text-right">M</th><th className="px-2 text-right">R</th><th className="px-2 text-right">W</th><th className="px-2 text-right">Econ</th><th className="px-2 text-right">0s</th><th className="px-4 text-right">Wd/Nb</th>
            </tr>
          </thead>
          <tbody className="tnum divide-y divide-line">
            {inn.bowling.map((b) => (
              <tr key={b.id}>
                <td className="px-4 py-2.5 font-semibold"><PlayerLink id={b.id} name={b.name} /></td>
                <td className="px-2 text-right">{b.overs}</td>
                <td className="px-2 text-right text-ink-muted">{b.maidens}</td>
                <td className="px-2 text-right">{b.runs}</td>
                <td className="px-2 text-right font-bold text-accent">{b.wickets}</td>
                <td className="px-2 text-right text-ink-muted">{b.economy.toFixed(2)}</td>
                <td className="px-2 text-right text-ink-muted">{b.dots}</td>
                <td className="px-4 text-right text-ink-muted">{b.wides}/{b.noBalls}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-line p-4">
          <div className="label mb-3">Fall of wickets</div>
          {inn.fallOfWickets.length ? (
            <ol className="tnum space-y-1.5 text-sm">
              {inn.fallOfWickets.map((f) => (
                <li key={f.wicketNumber} className="flex justify-between gap-2"><span><span className="font-bold">{f.runs}-{f.wicketNumber}</span> <span className="text-ink-muted">{f.name}</span></span><span className="text-ink-muted">{f.overs} ov</span></li>
              ))}
            </ol>
          ) : <p className="text-sm text-ink-faint">No wickets yet</p>}
        </div>
        <div className="rounded-2xl border border-line p-4">
          <div className="label mb-3">Partnerships</div>
          <ol className="tnum space-y-2 text-sm">
            {inn.partnerships.filter((p) => p.balls > 0 || p.isActive).map((p) => {
              const max = Math.max(...inn.partnerships.map((x) => x.runs), 1);
              return (
                <li key={p.wicketNumber}>
                  <div className="flex justify-between gap-2"><span className="truncate text-ink-muted">{p.batter1} & {p.batter2}</span><span className="font-bold">{p.runs} <span className="text-xs font-normal text-ink-muted">({p.balls})</span></span></div>
                  <div className="mt-1 h-1.5 rounded-full bg-white/5"><div className={cn('h-full rounded-full', p.isActive ? 'bg-accent' : 'bg-sky/60')} style={{ width: `${(p.runs / max) * 100}%` }} /></div>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </div>
  );
}
