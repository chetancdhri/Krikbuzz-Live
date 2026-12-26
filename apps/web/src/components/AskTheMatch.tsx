'use client';
import { AnimatePresence, motion } from 'framer-motion';
import { Bot, Database, Mic, MicOff, Send, ShieldCheck, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAskTheMatch } from '@/hooks';
import { cn } from '@/lib/format';

const SUGGESTED = [
  'Who is the top scorer?',
  'How many wickets have fallen?',
  'What is the current run rate?',
  'Who is bowling?',
  'How many sixes have been hit?',
  'What is the highest partnership?',
  'How many overs are remaining?',
  'What happened in the last over?',
  'Who scored the most boundaries?',
];

type Recognition = { start: () => void; stop: () => void; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; onerror: () => void; lang: string; interimResults: boolean };

export function AskTheMatch({ matchId, compact }: { matchId: string; compact?: boolean }) {
  const { turns, ask, pending } = useAskTheMatch(matchId);
  const [q, setQ] = useState('');
  const [listening, setListening] = useState(false);
  const [voiceOk, setVoiceOk] = useState(false);
  const recRef = useRef<Recognition | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    setVoiceOk(!!(w.SpeechRecognition ?? w.webkitSpeechRecognition));
  }, []);
  // scroll this box only: scrollIntoView would drag the whole page past the scoreboard
  useEffect(() => { if (turns.length) listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }); }, [turns]);

  function submit(text: string, voice = false) {
    const t = text.trim();
    if (!t || pending) return;
    ask(t, voice);
    setQ('');
  }

  function toggleVoice() {
    const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) return;
    if (listening) return recRef.current?.stop();
    const rec = new Ctor();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.onresult = (e) => {
      const transcript = e.results[0]?.[0]?.transcript ?? '';
      if (transcript) submit(transcript, true);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    rec.start();
  }

  return (
    <div className={cn('flex flex-col', compact ? 'h-[520px]' : 'h-[600px]')}>
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <span className="flex items-center gap-2 text-sm font-semibold"><Sparkles className="h-4 w-4 text-accent" />Ask the Match</span>
        <span className="flex items-center gap-1 text-[11px] text-ink-muted" title="Answers come only from recorded match data"><ShieldCheck className="h-3.5 w-3.5 text-accent" />Grounded in match data</span>
      </div>
      <div ref={listRef} className="scrollbar-thin flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {turns.length === 0 && (
          <div className="text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-accent/20 to-sky/20"><Bot className="h-6 w-6 text-accent" /></div>
            <p className="mt-3 text-sm font-semibold">Ask anything about this match</p>
            <p className="mt-1 text-xs text-ink-muted">Every answer is computed from the stored ball-by-ball record.</p>
          </div>
        )}
        <AnimatePresence initial={false}>
          {turns.map((t) => (
            <motion.div key={t.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-2">
              <div className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-tr-md bg-sky/20 px-3.5 py-2 text-sm">
                  {t.voice && <Mic className="mr-1 inline h-3 w-3 text-sky" aria-label="spoken" />}
                  {t.q}
                </div>
              </div>
              <div className="flex gap-2">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent/15"><Bot className="h-4 w-4 text-accent" /></span>
                <div className="max-w-[85%] rounded-2xl rounded-tl-md bg-white/[0.06] px-3.5 py-2 text-sm">
                  {t.a ? (
                    <>
                      <p>{t.a.answer}</p>
                      <div className="mt-1.5 flex items-center gap-1 text-[10px] uppercase tracking-wider text-ink-faint">
                        <Database className="h-3 w-3" />{t.a.supported ? `verified · ${t.a.intent.replace(/_/g, ' ')}` : 'not available'}
                      </div>
                    </>
                  ) : t.error ? (
                    <p className="text-danger">{t.error}</p>
                  ) : (
                    <span className="flex gap-1 py-1"><span className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-muted" /><span className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-muted [animation-delay:120ms]" /><span className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-muted [animation-delay:240ms]" /></span>
                  )}
                </div>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
      <div className="border-t border-line p-3">
        <div className="scrollbar-none mb-2.5 flex gap-1.5 overflow-x-auto">
          {SUGGESTED.map((s) => (
            <button key={s} onClick={() => submit(s)} disabled={pending} className="whitespace-nowrap rounded-full border border-line bg-white/[0.03] px-3 py-1.5 text-xs text-ink-muted transition hover:border-accent/40 hover:text-ink">{s}</button>
          ))}
        </div>
        <form onSubmit={(e) => { e.preventDefault(); submit(q); }} className="flex gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} placeholder={listening ? 'Listening…' : 'Ask about scores, players, overs…'} className="input" aria-label="Question" />
          {voiceOk && (
            <button type="button" onClick={toggleVoice} className={cn('btn-ghost !px-3', listening && 'border-danger/50 text-danger')} aria-label={listening ? 'Stop voice input' : 'Ask by voice'}>
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
          )}
          <button type="submit" className="btn-primary !px-3.5" disabled={pending || !q.trim()} aria-label="Ask"><Send className="h-4 w-4" /></button>
        </form>
      </div>
    </div>
  );
}
