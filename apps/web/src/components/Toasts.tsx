import clsx from 'clsx';
import { IconX } from '@tabler/icons-react';
import { useUi } from '../lib/uiStore';

export function Toasts() {
  const { toasts, dismiss, waking } = useUi();
  return (
    <div className="pointer-events-none fixed bottom-4 left-1/2 z-[60] flex w-[min(92vw,420px)] -translate-x-1/2 flex-col gap-2 no-print" aria-live="polite">
      {waking && (
        <div className="fade-in pointer-events-auto rounded-lg border border-hairline bg-panel px-4 py-3 text-sm text-text shadow-xl">
          Waking up the server… (free hosting sleeps when idle, this takes up to a minute)
        </div>
      )}
      {toasts.map((t) => (
        <div
          key={t.id}
          className={clsx(
            'fade-in pointer-events-auto flex items-start justify-between gap-3 rounded-lg border bg-panel px-4 py-3 text-sm shadow-xl',
            t.tone === 'error' ? 'border-danger' : t.tone === 'success' ? 'border-success' : 'border-hairline',
          )}
        >
          <span>{t.message}</span>
          <button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss" className="text-text-2 hover:text-text">
            <IconX size={16} />
          </button>
        </div>
      ))}
    </div>
  );
}
