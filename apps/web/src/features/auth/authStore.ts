import { create } from 'zustand';
import type { User } from '@conote/shared';

const PROFILE_KEY = 'conote:profile';

export type AuthStatus = 'loading' | 'authenticated' | 'anonymous' | 'offline';

interface AuthState {
  status: AuthStatus;
  user: User | null;
  /** Kept in memory only, never in localStorage. */
  accessToken: string | null;
  setSession(accessToken: string, user: User): void;
  setUser(user: User): void;
  setAccessToken(token: string): void;
  clear(): void;
  goOffline(): void;
}

/** The non-secret profile is cached so the app shell can open offline. */
function cachedProfile(): User | null {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

export const useAuth = create<AuthState>((set) => ({
  status: 'loading',
  user: null,
  accessToken: null,
  setSession(accessToken, user) {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(user));
    set({ status: 'authenticated', accessToken, user });
  },
  setUser(user) {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(user));
    set({ user });
  },
  setAccessToken(accessToken) {
    set({ accessToken });
  },
  clear() {
    localStorage.removeItem(PROFILE_KEY);
    set({ status: 'anonymous', accessToken: null, user: null });
  },
  goOffline() {
    const user = cachedProfile();
    set(user ? { status: 'offline', user } : { status: 'anonymous', user: null });
  },
}));
