'use client';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { User } from './types';

interface AuthState {
  token: string | null;
  user: User | null;
  setAuth: (token: string, user: User) => void;
  logout: () => void;
}

export const useAuth = create<AuthState>()(
  persist(
    (set) => ({
      token: null,
      user: null,
      setAuth: (token, user) => set({ token, user }),
      logout: () => set({ token: null, user: null }),
    }),
    { name: 'krikbuzz-auth' },
  ),
);

interface UiState {
  notifications: boolean;
  setNotifications: (v: boolean) => void;
  connection: 'idle' | 'connecting' | 'live' | 'offline' | 'reconnecting';
  setConnection: (c: UiState['connection']) => void;
}

export const useUi = create<UiState>()(
  persist(
    (set) => ({
      notifications: false,
      setNotifications: (notifications) => set({ notifications }),
      connection: 'idle',
      setConnection: (connection) => set({ connection }),
    }),
    { name: 'krikbuzz-ui', partialize: (s) => ({ notifications: s.notifications }) as UiState },
  ),
);

/** Which player's card is open (null = closed). */
export const usePlayerSheet = create<{ playerId: string | null; open: (id: string) => void; close: () => void }>()((set) => ({
  playerId: null,
  open: (playerId) => set({ playerId }),
  close: () => set({ playerId: null }),
}));
