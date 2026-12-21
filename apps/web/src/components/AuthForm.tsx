'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2, Zap } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/store';
import type { User } from '@/lib/types';

const loginSchema = z.object({ email: z.string().email('Enter a valid email'), password: z.string().min(1, 'Password is required') });
const signupSchema = z.object({
  name: z.string().trim().min(2, 'At least 2 characters').max(40),
  email: z.string().email('Enter a valid email'),
  password: z.string().min(8, 'At least 8 characters').regex(/[A-Za-z]/, 'Include a letter').regex(/\d/, 'Include a number'),
});
type Values = { name?: string; email: string; password: string };

export function AuthForm({ mode }: { mode: 'login' | 'signup' }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get('next');
  const safeNext = next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
  const setAuth = useAuth((s) => s.setAuth);
  const [serverError, setServerError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<Values>({ resolver: zodResolver(mode === 'login' ? loginSchema : signupSchema) as never });

  const onSubmit = handleSubmit(async (v) => {
    setServerError(null);
    try {
      const res = await api<{ token: string; user: User }>(`/api/auth/${mode}`, { method: 'POST', json: v });
      setAuth(res.token, res.user);
      router.push(safeNext);
    } catch (e) {
      setServerError((e as Error).message);
    }
  });

  return (
    <div className="mx-auto mt-6 max-w-md">
      <div className="glass rounded-3xl p-7 sm:p-8">
        <div className="mb-6 flex flex-col items-center text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-accent to-sky shadow-glow"><Zap className="h-6 w-6 text-bg" /></span>
          <h1 className="mt-4 font-display text-2xl font-black">{mode === 'login' ? 'Welcome back' : 'Join the stands'}</h1>
          <p className="mt-1 text-sm text-ink-muted">{mode === 'login' ? 'Log in to predict, chat and climb the leaderboard.' : 'Create a free fan account in seconds.'}</p>
        </div>
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          {mode === 'signup' && (
            <label className="block">
              <span className="label">Display name</span>
              <input {...register('name')} className="input mt-1.5" placeholder="Cricket Fan" autoComplete="nickname" />
              {formState.errors.name && <span className="mt-1 block text-xs text-danger">{formState.errors.name.message}</span>}
            </label>
          )}
          <label className="block">
            <span className="label">Email</span>
            <input {...register('email')} type="email" className="input mt-1.5" placeholder="fan@example.com" autoComplete="email" />
            {formState.errors.email && <span className="mt-1 block text-xs text-danger">{formState.errors.email.message}</span>}
          </label>
          <label className="block">
            <span className="label">Password</span>
            <input {...register('password')} type="password" className="input mt-1.5" placeholder="••••••••" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
            {formState.errors.password && <span className="mt-1 block text-xs text-danger">{formState.errors.password.message}</span>}
          </label>
          {serverError && <div role="alert" className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">{serverError}</div>}
          <button type="submit" className="btn-primary w-full" disabled={formState.isSubmitting}>
            {formState.isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === 'login' ? 'Log in' : 'Create account'}
          </button>
        </form>
        <p className="mt-6 text-center text-sm text-ink-muted">
          {mode === 'login' ? "New here? " : 'Already have an account? '}
          <Link href={`/${mode === 'login' ? 'signup' : 'login'}${next ? `?next=${encodeURIComponent(next)}` : ''}`} className="font-semibold text-accent hover:underline">
            {mode === 'login' ? 'Create an account' : 'Log in'}
          </Link>
        </p>
      </div>
    </div>
  );
}
