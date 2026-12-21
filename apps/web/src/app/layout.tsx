import type { Metadata, Viewport } from 'next';
import './globals.css';
import { Footer, Navbar } from '@/components/Navbar';
import { Providers } from './providers';

export const metadata: Metadata = {
  title: 'KRIKBUZZ LIVE — Every Ball. Every Moment. Every Fan.',
  description: 'Real-time cricket match centre with ball-by-ball AI commentary, predictions, fan chat and a grounded AI match assistant.',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icons/icon.svg', apple: '/icons/icon.svg' },
  appleWebApp: { capable: true, title: 'KRIKBUZZ', statusBarStyle: 'black-translucent' },
};

export const viewport: Viewport = { themeColor: '#080B12', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="font-sans">
        <Providers>
          <a href="#main" className="sr-only z-50 rounded-xl bg-accent px-4 py-2 font-semibold text-bg focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
          <Navbar />
          <main id="main" tabIndex={-1} className="mx-auto max-w-7xl px-4 pb-10 pt-6 outline-none sm:px-6">{children}</main>
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
