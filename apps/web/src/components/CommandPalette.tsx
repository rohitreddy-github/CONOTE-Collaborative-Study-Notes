import { IconBook, IconFileText, IconSearch, IconUsersGroup } from '@tabler/icons-react';
import clsx from 'clsx';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { useSwitcher } from '../features/queries';
import { useUi } from '../lib/uiStore';

const ICONS = { page: IconFileText, notebook: IconBook, group: IconUsersGroup };

/** Ctrl/Cmd + K: jump to a page, notebook or group. Arrow keys + Enter. */
export function CommandPalette() {
  const { paletteOpen, setPaletteOpen } = useUi();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [index, setIndex] = useState(0);
  const navigate = useNavigate();
  const { data = [] } = useSwitcher(debounced, paletteOpen);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 120);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => setIndex(0), [debounced]);
  useEffect(() => {
    if (!paletteOpen) setQ('');
  }, [paletteOpen]);

  if (!paletteOpen) return null;
  const close = () => setPaletteOpen(false);
  const go = (href: string) => {
    close();
    navigate(href);
  };
  const searchAll = { kind: 'search' as const, title: `Search all pages for “${q}”`, href: `/search?q=${encodeURIComponent(q)}` };
  const items = [...data.map((d) => ({ ...d, kindLabel: d.kind })), ...(q.trim() ? [{ ...searchAll, id: 'search', subtitle: 'Full-text search', kindLabel: 'search' }] : [])];

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-4 pt-[12vh]" onMouseDown={close}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Quick switcher"
        className="fade-in w-full max-w-lg overflow-hidden rounded-2xl border border-hairline bg-panel shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-hairline px-4">
          <IconSearch size={18} className="text-text-2" aria-hidden="true" />
          <input
            autoFocus
            className="w-full bg-transparent py-3.5 text-sm outline-none placeholder:text-muted"
            placeholder="Jump to a page, notebook or group…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Search"
            role="combobox"
            aria-expanded="true"
            aria-controls="switcher-list"
            aria-activedescendant={items[index] ? `sw-${index}` : undefined}
            onKeyDown={(e) => {
              if (e.key === 'Escape') close();
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setIndex((i) => Math.min(items.length - 1, i + 1));
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setIndex((i) => Math.max(0, i - 1));
              }
              if (e.key === 'Enter' && items[index]) go(items[index]!.href);
            }}
          />
        </div>
        <ul id="switcher-list" role="listbox" className="max-h-80 overflow-y-auto p-1.5">
          {items.map((item, i) => {
            const Icon = item.kindLabel === 'search' ? IconSearch : ICONS[item.kindLabel as keyof typeof ICONS];
            return (
              <li key={`${item.kindLabel}-${item.id}`} id={`sw-${i}`} role="option" aria-selected={i === index}>
                <button
                  type="button"
                  className={clsx('flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left', i === index ? 'bg-panel-2' : 'hover:bg-panel-2')}
                  onMouseEnter={() => setIndex(i)}
                  onClick={() => go(item.href)}
                >
                  <Icon size={17} className="shrink-0 text-text-2" aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm">{item.title}</span>
                    <span className="block truncate text-xs text-text-2">{item.subtitle}</span>
                  </span>
                </button>
              </li>
            );
          })}
          {!items.length && <li className="px-3 py-6 text-center text-sm text-text-2">Type to search your pages.</li>}
        </ul>
      </div>
    </div>,
    document.body,
  );
}
