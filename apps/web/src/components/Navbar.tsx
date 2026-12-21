'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Bell, BellOff, LogOut, Shield, Wifi, WifiOff, Zap } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/format';
import { useAuth, useUi } from '@/lib/store';

export function Logo() {
  return (
    <Link href="/" className="group flex items-center gap-2.5" aria-label="KRIKBUZZ LIVE home">
      <span className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-accent to-sky shadow-glow">
        <Zap className="h-5 w-5 text-bg" strokeWidth={2.5} />
      </span>
      <span className="font-display text-[17px] font-black tracking-tight">
        KRIKBUZZ<span className="ml-1 text-accent">LIVE</span>
      </span>
    </Link>
  );
}

export function Navbar() {
  const { user, logout } = useAuth();
  const { notifications, setNotifications, connection } = useUi();
  const pathname = usePathname();
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  async function toggleNotifications() {
    if (!('Notification' in window)) return alert('Notifications are not supported in this browser.');
    if (notifications) return setNotifications(false);
    const p = await Notification.requestPermission();
    setNotifications(p === 'granted');
  }

  const links = [
    { href: '/', label: 'Home' },
    { href: '/matches/demo', label: 'Live Centre' },
    ...(mounted && user?.role === 'admin' ? [{ href: '/admin', label: 'Admin' }] : []),
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-bg/75 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-4 sm:px-6">
        <Logo />
        <nav className="hidden items-center gap-1 md:flex">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className={cn(
                'rounded-lg px-3 py-2 text-sm font-medium text-ink-muted transition hover:bg-white/5 hover:text-ink',
                (pathname === l.href || (l.href !== '/' && pathname?.startsWith(l.href))) && 'bg-white/[0.06] text-ink',
              )}
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          {mounted && connection !== 'idle' && (
            <span
              className={cn('hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold sm:inline-flex', connection === 'live' ? 'text-accent' : connection === 'offline' ? 'text-danger' : 'text-gold')}
              title={`Realtime: ${connection}`}
            >
              {connection === 'offline' ? <WifiOff className="h-3.5 w-3.5" /> : <Wifi className="h-3.5 w-3.5" />}
              {connection === 'live' ? 'Connected' : connection === 'offline' ? 'Offline' : 'Connecting'}
            </span>
          )}
          {mounted && (
            <button onClick={toggleNotifications} className="btn-ghost h-9 w-9 !px-0" aria-label={notifications ? 'Disable wicket alerts' : 'Enable wicket alerts'} title={notifications ? 'Wicket alerts on' : 'Enable wicket alerts'}>
              {notifications ? <Bell className="h-4 w-4 text-accent" /> : <BellOff className="h-4 w-4" />}
            </button>
          )}
          {mounted && user ? (
            <div className="flex items-center gap-2">
              <Link href="/me" aria-label="My profile" className="flex items-center gap-2 rounded-xl border border-line bg-white/[0.03] p-1 text-sm transition hover:bg-white/[0.07] sm:pr-3">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-sky to-accent text-xs font-bold text-bg">{user.name[0]}</span>
                <span className="hidden max-w-[120px] truncate font-medium sm:inline">{user.name}</span>
                {user.role === 'admin' && <Shield className="hidden h-3.5 w-3.5 text-gold sm:block" />}
              </Link>
              <button
                onClick={() => {
                  logout();
                  router.refresh();
                }}
                className="btn-ghost h-9 w-9 !px-0"
                aria-label="Log out"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : mounted ? (
            <div className="flex items-center gap-2">
              <Link href={`/login?next=${encodeURIComponent(pathname ?? '/')}`} className="btn-ghost h-9">
                Log in
              </Link>
              <Link href={`/signup?next=${encodeURIComponent(pathname ?? '/')}`} className="btn-primary hidden h-9 sm:inline-flex">
                Join free
              </Link>
            </div>
          ) : null}
        </div>
      </div>
      <nav className="flex gap-1 overflow-x-auto border-t border-line px-4 py-1.5 md:hidden scrollbar-none">
        {links.map((l) => (
          <Link key={l.href} href={l.href} className={cn('whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium text-ink-muted', pathname === l.href && 'bg-white/[0.06] text-ink')}>
            {l.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="mt-20 border-t border-line">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-4">
        <div className="md:col-span-2">
          <Logo />
          <p className="mt-3 max-w-sm text-sm text-ink-muted">Every Ball. Every Moment. Every Fan. A real-time cricket match centre with AI commentary and grounded match insights.</p>
        </div>
        <div className="text-sm">
          <div className="label mb-3">Product</div>
          <ul className="space-y-2 text-ink-muted">
            <li><Link className="hover:text-ink" href="/matches/demo">Live Centre</Link></li>
            <li><Link className="hover:text-ink" href="/signup">Predictions League</Link></li>
          </ul>
        </div>
        <div className="text-sm text-ink-muted">
          <div className="label mb-3">About</div>
          <p>Demo teams and players are fictional. Match data is generated by the KRIKBUZZ simulator.</p>
        </div>
      </div>
      <div className="border-t border-line py-5 text-center text-xs text-ink-faint">© {new Date().getFullYear()} KRIKBUZZ LIVE</div>
    </footer>
  );
}
