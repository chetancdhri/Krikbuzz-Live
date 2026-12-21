import path from 'node:path';
import type { Config } from 'tailwindcss';

export default {
  content: [path.join(__dirname, 'src/**/*.{ts,tsx}')],
  theme: {
    extend: {
      colors: {
        bg: { DEFAULT: '#080B12', 2: '#101725' },
        surface: { DEFAULT: '#151E2D', 2: '#1B2638', 3: '#22304A' },
        line: 'rgba(148,163,184,0.12)',
        accent: { DEFAULT: '#00E5A8', dim: '#00B386' },
        sky: { DEFAULT: '#35A7FF' },
        gold: { DEFAULT: '#FFC857' },
        danger: '#FF5C7A',
        ink: { DEFAULT: '#F5F7FA', muted: '#94A3B8', faint: '#64748B' },
      },
      fontFamily: {
        sans: ['ui-sans-serif', '-apple-system', 'BlinkMacSystemFont', '"SF Pro Text"', '"Segoe UI"', 'Inter', 'Roboto', 'Helvetica', 'Arial', 'sans-serif'],
        display: ['"SF Pro Display"', 'ui-sans-serif', '-apple-system', '"Segoe UI"', 'Inter', 'Roboto', 'sans-serif'],
        mono: ['ui-monospace', '"SF Mono"', 'Menlo', 'Consolas', 'monospace'],
      },
      boxShadow: {
        glow: '0 0 0 1px rgba(0,229,168,0.25), 0 10px 40px -10px rgba(0,229,168,0.35)',
        card: '0 1px 0 0 rgba(255,255,255,0.04) inset, 0 20px 50px -20px rgba(0,0,0,0.6)',
      },
      keyframes: {
        pulseDot: { '0%,100%': { opacity: '1', transform: 'scale(1)' }, '50%': { opacity: '.4', transform: 'scale(.8)' } },
        ring: { '0%': { transform: 'scale(.8)', opacity: '.8' }, '100%': { transform: 'scale(2.4)', opacity: '0' } },
        shimmer: { '0%': { backgroundPosition: '-400px 0' }, '100%': { backgroundPosition: '400px 0' } },
        floodlight: { '0%,100%': { transform: 'rotate(-8deg)' }, '50%': { transform: 'rotate(8deg)' } },
        ballBounce: { '0%,100%': { transform: 'translateY(-10px)' }, '50%': { transform: 'translateY(4px)' } },
        ballShadow: { '0%,100%': { transform: 'scaleX(.6)', opacity: '.25' }, '50%': { transform: 'scaleX(1)', opacity: '.55' } },
      },
      animation: {
        pulseDot: 'pulseDot 1.4s ease-in-out infinite',
        ring: 'ring 1.6s cubic-bezier(0,0,.2,1) infinite',
        shimmer: 'shimmer 1.6s linear infinite',
        floodlight: 'floodlight 9s ease-in-out infinite',
        ballBounce: 'ballBounce .9s ease-in-out infinite',
        ballShadow: 'ballShadow .9s ease-in-out infinite',
      },
    },
  },
  plugins: [],
} satisfies Config;
