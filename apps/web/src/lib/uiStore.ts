import { create } from 'zustand';

export interface Toast {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'error';
}

interface UiState {
  waking: boolean;
  sidebarOpen: boolean;
  paletteOpen: boolean;
  shortcutsOpen: boolean;
  toasts: Toast[];
  setWaking(v: boolean): void;
  setSidebarOpen(v: boolean): void;
  setPaletteOpen(v: boolean): void;
  setShortcutsOpen(v: boolean): void;
  toast(message: string, tone?: Toast['tone']): void;
  dismiss(id: number): void;
}

let nextId = 1;

/** Small UI state that isn't server data (TanStack Query holds that). */
export const useUi = create<UiState>((set, get) => ({
  waking: false,
  sidebarOpen: false,
  paletteOpen: false,
  shortcutsOpen: false,
  toasts: [],
  setWaking: (waking) => set({ waking }),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
  toast(message, tone = 'info') {
    const id = nextId++;
    set({ toasts: [...get().toasts, { id, message, tone }] });
    setTimeout(() => get().dismiss(id), 4000);
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
}));

export const toast = (message: string, tone?: Toast['tone']) => useUi.getState().toast(message, tone);
