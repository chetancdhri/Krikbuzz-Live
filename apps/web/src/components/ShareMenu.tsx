'use client';
/**
 * Share the live score: native share sheet where available (phones), copy
 * link, or download a branded score-card image drawn on a canvas from the
 * current scoreboard.
 */
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Download, Link2, Share2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { MatchListItem, Scoreboard } from '@/lib/types';

function scoreLine(sb: Scoreboard) {
  return `${sb.battingTeam.shortName} ${sb.runs}/${sb.wickets} (${sb.overs} ov)`;
}

function shareText(sb: Scoreboard, match: MatchListItem) {
  const other = sb.innings.find((i) => i.number !== sb.currentInnings);
  return `${match.title} · ${scoreLine(sb)}${other ? ` · ${other.battingTeam.shortName} ${other.runs}/${other.wickets}` : ''} · ${sb.statusText} — live on KRIKBUZZ LIVE`;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** 1200×630 score card (social preview size). */
export function drawScoreCard(sb: Scoreboard, match: MatchListItem): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 1200;
  c.height = 630;
  const ctx = c.getContext('2d')!;
  const font = (w: number, s: number) => `${w} ${s}px -apple-system, "Segoe UI", Inter, Roboto, sans-serif`;

  const bg = ctx.createLinearGradient(0, 0, 1200, 630);
  bg.addColorStop(0, '#080B12');
  bg.addColorStop(1, '#101725');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1200, 630);
  const glow = ctx.createRadialGradient(150, 80, 0, 150, 80, 600);
  glow.addColorStop(0, `${sb.battingTeam.color}55`);
  glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1200, 630);
  // pitch stripes
  ctx.fillStyle = 'rgba(0,229,168,0.04)';
  for (let x = 0; x < 1200; x += 80) ctx.fillRect(x, 470, 40, 160);

  ctx.fillStyle = '#00E5A8';
  ctx.font = font(800, 30);
  ctx.fillText('KRIKBUZZ', 70, 90);
  const w = ctx.measureText('KRIKBUZZ ').width;
  ctx.fillStyle = '#F5F7FA';
  ctx.fillText('LIVE', 70 + w, 90);
  if (sb.status === 'LIVE') {
    roundRect(ctx, 1030, 60, 100, 40, 20);
    ctx.fillStyle = '#FF5C7A';
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = font(800, 18);
    ctx.fillText('● LIVE', 1048, 87);
  }

  ctx.fillStyle = '#94A3B8';
  ctx.font = font(600, 24);
  ctx.fillText(`${match.title} · ${match.venue}`, 70, 150);

  // badge
  roundRect(ctx, 70, 200, 150, 150, 32);
  ctx.fillStyle = sb.battingTeam.color;
  ctx.fill();
  ctx.fillStyle = '#080B12';
  ctx.font = font(900, 48);
  ctx.textAlign = 'center';
  ctx.fillText(sb.battingTeam.shortName, 145, 293);
  ctx.textAlign = 'left';

  ctx.fillStyle = '#F5F7FA';
  ctx.font = font(900, 130);
  ctx.fillText(`${sb.runs}/${sb.wickets}`, 260, 330);
  ctx.fillStyle = '#94A3B8';
  ctx.font = font(600, 40);
  ctx.fillText(`(${sb.overs} / ${sb.oversPerInnings} ov)`, 265, 385);

  const stats: Array<[string, string, string]> = [
    ['CRR', sb.runRate.toFixed(2), '#F5F7FA'],
    ['RRR', sb.requiredRunRate != null ? sb.requiredRunRate.toFixed(2) : '—', '#FF5C7A'],
    ['TARGET', sb.target != null ? String(sb.target) : '—', '#FFC857'],
  ];
  stats.forEach(([l, v, col], i) => {
    const x = 830 + (i % 3) * 120;
    ctx.fillStyle = '#64748B';
    ctx.font = font(700, 16);
    ctx.fillText(l, x, 250);
    ctx.fillStyle = col;
    ctx.font = font(800, 40);
    ctx.fillText(v, x, 295);
  });

  roundRect(ctx, 70, 430, 1060, 70, 18);
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  ctx.fill();
  ctx.fillStyle = sb.status === 'COMPLETED' ? '#FFC857' : '#F5F7FA';
  ctx.font = font(700, 28);
  ctx.fillText(sb.statusText, 95, 475);

  const batters = [sb.striker, sb.nonStriker].filter(Boolean).map((b) => `${b!.name} ${b!.runs} (${b!.balls})`).join('   ·   ');
  if (batters && sb.status !== 'COMPLETED') {
    ctx.fillStyle = '#94A3B8';
    ctx.font = font(600, 24);
    ctx.fillText(batters, 70, 565);
  }
  ctx.fillStyle = '#64748B';
  ctx.font = font(600, 18);
  ctx.textAlign = 'right';
  ctx.fillText('Every Ball. Every Moment. Every Fan.', 1130, 600);
  return c;
}

export function ShareMenu({ sb, match }: { sb: Scoreboard; match: MatchListItem }) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const flash = (msg: string) => {
    setDone(msg);
    setTimeout(() => setDone(null), 1800);
  };
  const url = typeof window !== 'undefined' ? window.location.href.split('#')[0] : '';

  const share = async () => {
    const text = shareText(sb, match);
    if (navigator.share) {
      try {
        await navigator.share({ title: match.title, text, url });
        setOpen(false);
        return;
      } catch {
        /* cancelled: fall through to copy */
      }
    }
    await navigator.clipboard?.writeText(`${text}\n${url}`).catch(() => {});
    flash('Score copied');
  };
  const copyLink = async () => {
    await navigator.clipboard?.writeText(url).catch(() => {});
    flash('Link copied');
  };
  const download = () => {
    const c = drawScoreCard(sb, match);
    const a = document.createElement('a');
    a.download = `krikbuzz-${match.id}-${sb.runs}-${sb.wickets}.png`;
    a.href = c.toDataURL('image/png');
    a.click();
    flash('Score card saved');
  };

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" className="flex items-center gap-1.5 rounded-full border border-white/10 bg-black/30 px-2.5 py-1 font-semibold text-ink transition hover:bg-white/10">
        <Share2 className="h-3.5 w-3.5" /> Share
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            initial={{ opacity: 0, y: -6, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: 0.96 }} transition={{ duration: 0.15 }}
            className="absolute right-0 top-9 z-30 w-56 overflow-hidden rounded-2xl border border-line bg-bg-2/95 p-1.5 shadow-card backdrop-blur-xl"
          >
            {[
              { icon: Share2, label: 'Share live score', run: share },
              { icon: Link2, label: 'Copy link', run: copyLink },
              { icon: Download, label: 'Download score card', run: download },
            ].map((it) => (
              <button key={it.label} role="menuitem" type="button" onClick={it.run} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm text-ink transition hover:bg-white/[0.06]">
                <it.icon className="h-4 w-4 text-ink-muted" /> {it.label}
              </button>
            ))}
            <AnimatePresence>
              {done && (
                <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-accent" role="status">
                  <Check className="h-3.5 w-3.5" /> {done}
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
