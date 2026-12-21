'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { AnimatePresence, motion } from 'framer-motion';
import { MessageCircle, Send, Shield, Users } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useFanChat } from '@/hooks';
import type { ApiError } from '@/lib/api';
import { clock, cn } from '@/lib/format';
import { useAuth } from '@/lib/store';
import { EmptyState, ErrorState, LoadingSkeleton } from './ui';

const schema = z.object({ text: z.string().trim().min(1, 'Type a message').max(280, 'Max 280 characters') });

export function FanChat({ matchId, online }: { matchId: string; online: number }) {
  const { user } = useAuth();
  const { data, isLoading, error, refetch, send } = useFanChat(matchId);
  const listRef = useRef<HTMLDivElement>(null);
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { text: '' } });
  const text = form.watch('text');

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [data?.length]);

  const onSubmit = form.handleSubmit(async ({ text }) => {
    try {
      await send.mutateAsync(text);
      form.reset();
    } catch {
      /* error rendered below */
    }
  });
  const err = send.error as ApiError | null;

  return (
    <div className="flex h-[560px] flex-col">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <span className="flex items-center gap-2 text-sm font-semibold"><MessageCircle className="h-4 w-4 text-accent" />Fan Zone</span>
        <span className="flex items-center gap-1.5 text-xs text-ink-muted"><span className="h-2 w-2 animate-pulseDot rounded-full bg-accent" /><Users className="h-3.5 w-3.5" /><span className="tnum">{online}</span> online</span>
      </div>
      <div ref={listRef} className="scrollbar-thin flex-1 space-y-3 overflow-y-auto px-4 py-4" aria-live="polite">
        {isLoading ? (
          <LoadingSkeleton lines={5} />
        ) : error ? (
          <ErrorState message={(error as Error).message} onRetry={() => refetch()} />
        ) : !data?.length ? (
          <EmptyState icon={<MessageCircle className="h-6 w-6" />} title="No messages yet" message="Start the conversation. Be kind: messages are moderated." />
        ) : (
          <AnimatePresence initial={false}>
            {data.map((m) => {
              const mine = m.user.id === user?.id;
              return (
                <motion.div key={m.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={cn('flex gap-2.5', mine && 'flex-row-reverse')}>
                  <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-bold text-bg', m.user.role === 'admin' ? 'bg-gold' : 'bg-gradient-to-br from-sky to-accent')}>{m.user.name[0]}</span>
                  <div className={cn('max-w-[78%]', mine && 'text-right')}>
                    <div className="flex items-center gap-1.5 text-[11px] text-ink-muted" style={{ justifyContent: mine ? 'flex-end' : undefined }}>
                      <span className="font-semibold text-ink">{m.user.name}</span>
                      {m.user.role === 'admin' && <span className="flex items-center gap-0.5 rounded bg-gold/15 px-1 text-[9px] font-bold uppercase text-gold"><Shield className="h-2.5 w-2.5" />admin</span>}
                      <span className="tnum">{clock(m.createdAt)}</span>
                    </div>
                    {/* React escapes text content: user input is never rendered as HTML */}
                    <div className={cn('mt-1 inline-block whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm', mine ? 'rounded-tr-md bg-accent/20 text-ink' : 'rounded-tl-md bg-white/[0.06]')}>{m.text}</div>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        )}
      </div>
      <div className="border-t border-line p-3">
        {user ? (
          <form onSubmit={onSubmit} className="space-y-1.5">
            <div className="flex gap-2">
              <input {...form.register('text')} maxLength={280} placeholder="Cheer your team…" className="input" aria-label="Chat message" autoComplete="off" />
              <button type="submit" className="btn-primary !px-3.5" disabled={send.isPending || !text?.trim()} aria-label="Send message"><Send className="h-4 w-4" /></button>
            </div>
            <div className="flex justify-between text-[11px]">
              <span role="alert" className="text-danger">{form.formState.errors.text?.message ?? (err ? (err.status === 429 ? err.message : err.status === 422 ? `🚫 ${err.message}` : err.message) : '')}</span>
              <span className="tnum text-ink-faint">{text?.length ?? 0}/280</span>
            </div>
          </form>
        ) : (
          <p className="py-2 text-center text-sm text-ink-muted"><Link href={`/login?next=/matches/${matchId}`} className="font-semibold text-accent hover:underline">Log in</Link> to join the conversation.</p>
        )}
      </div>
    </div>
  );
}
