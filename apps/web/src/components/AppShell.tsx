import { IconMenu2 } from '@tabler/icons-react';
import { useEffect, type ReactNode } from 'react';
import { Outlet } from 'react-router';
import { useUserEvents } from '../features/notifications/useUserEvents';
import { useUi } from '../lib/uiStore';
import { CommandPalette } from './CommandPalette';
import { NotificationBell } from './NotificationBell';
import { ShortcutsSheet } from './ShortcutsSheet';
import { Sidebar } from './Sidebar';

/** Global shortcuts: Ctrl/Cmd+K opens the switcher, ? opens the shortcuts sheet. */
function useGlobalShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ui = useUi.getState();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        ui.setPaletteOpen(!ui.paletteOpen);
        return;
      }
      const target = e.target as HTMLElement;
      const typing = target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
      if (e.key === '?' && !typing) {
        e.preventDefault();
        ui.setShortcutsOpen(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
}

export function AppShell() {
  useUserEvents();
  useGlobalShortcuts();
  return (
    <div className="flex h-full">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Outlet />
      </div>
      <CommandPalette />
      <ShortcutsSheet />
    </div>
  );
}

/** The top bar used by every screen inside the shell. */
export function TopBar({ children, right }: { children?: ReactNode; right?: ReactNode }) {
  const setSidebarOpen = useUi((s) => s.setSidebarOpen);
  return (
    <header className="no-print sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b border-hairline bg-bg px-3 sm:px-5">
      <button type="button" className="icon-btn lg:hidden" onClick={() => setSidebarOpen(true)} aria-label="Open sidebar">
        <IconMenu2 size={19} />
      </button>
      <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
      <div className="flex shrink-0 items-center gap-1">
        {right}
        <NotificationBell />
      </div>
    </header>
  );
}

export function Page({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <main className="app-main flex-1 overflow-y-auto">
      <div className={`mx-auto w-full px-4 py-6 sm:px-8 sm:py-8 ${wide ? 'max-w-6xl' : 'max-w-4xl'}`}>{children}</div>
    </main>
  );
}
