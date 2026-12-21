import { Award, Flame, Sparkles, TrendingUp } from 'lucide-react';
import type { InningsSummaryAI } from '@/lib/types';

export function InningsSummary({ s }: { s: InningsSummaryAI }) {
  return (
    <div className="rounded-2xl border border-gold/25 bg-gradient-to-br from-gold/10 via-transparent to-transparent p-5">
      <div className="flex items-center justify-between">
        <div className="label flex items-center gap-1.5 text-gold"><Sparkles className="h-3.5 w-3.5" />AI innings summary · Innings {s.innings}</div>
        <span className="tnum text-sm font-bold">{s.team} {s.total}</span>
      </div>
      {s.narrative && <p className="mt-3 text-sm leading-relaxed">{s.narrative}</p>}
      <ul className="mt-3 space-y-1.5 text-sm text-ink-muted">
        {s.highlights.map((h) => <li key={h} className="flex gap-2"><Flame className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gold" />{h}</li>)}
      </ul>
      <div className="mt-4 grid gap-2 text-xs sm:grid-cols-3">
        {s.topBatting && <div className="rounded-xl bg-black/20 p-3"><div className="label mb-1 flex items-center gap-1"><Award className="h-3 w-3" />Top bat</div>{s.topBatting.text}</div>}
        {s.bestBowling && <div className="rounded-xl bg-black/20 p-3"><div className="label mb-1 flex items-center gap-1"><Award className="h-3 w-3" />Best bowling</div>{s.bestBowling.text}</div>}
        {s.turningPoint && <div className="rounded-xl bg-black/20 p-3"><div className="label mb-1 flex items-center gap-1"><TrendingUp className="h-3 w-3" />Turning point</div>{s.turningPoint.text}</div>}
      </div>
    </div>
  );
}
