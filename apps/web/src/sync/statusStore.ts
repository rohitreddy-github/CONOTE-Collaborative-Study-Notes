import { create } from 'zustand';
import type { ProviderState } from './SyncProvider';

/** The open page's connection status, exposed to React (connection badge, read-only state). */
export const useSyncStatus = create<ProviderState & { set(s: ProviderState): void; reset(): void }>((set) => ({
  status: 'connecting',
  role: null,
  set: (s) => set({ status: s.status, role: s.role }),
  reset: () => set({ status: 'connecting', role: null }),
}));
