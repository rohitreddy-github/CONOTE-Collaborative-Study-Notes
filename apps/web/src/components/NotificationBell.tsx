import { IconBell } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { Notification } from '@conote/shared';
import { useApiMutation, useNotifications } from '../features/queries';
import { api } from '../lib/api';
import { timeAgo } from '../lib/format';
import { qk } from '../lib/queryClient';

export function notificationText(n: Notification): string {
  const p = n.payload;
  if (n.type === 'mention') return `${p.actorName} mentioned you in “${p.pageTitle ?? p.groupName}”`;
  if (n.type === 'reply') return `${p.actorName} replied on “${p.pageTitle ?? p.groupName}”`;
  return `You were added to ${p.groupName} (invited by ${p.actorName})`;
}

export function notificationHref(n: Notification): string {
  return n.payload.pageId ? `/g/${n.payload.groupId}/p/${n.payload.pageId}` : `/g/${n.payload.groupId}`;
}

export function NotificationBell() {
  const { data } = useNotifications();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const markRead = useApiMutation((id: string) => api(`/notifications/${id}/read`, { method: 'POST', body: {} }), () => [qk.notifications]);
  const markAll = useApiMutation(() => api('/notifications/read-all', { method: 'POST', body: {} }), () => [qk.notifications]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const unread = data?.unreadCount ?? 0;
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        className="icon-btn relative"
        aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        data-testid="notification-bell"
      >
        <IconBell size={19} />
        {unread > 0 && (
          <span data-testid="unread-count" className="absolute right-1 top-1 min-w-[16px] rounded-full bg-accent px-1 text-center text-[10px] font-bold leading-4 text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="menu fade-in absolute right-0 z-40 mt-1 w-[min(92vw,360px)] p-0">
          <div className="flex items-center justify-between border-b border-hairline px-3 py-2">
            <span className="text-sm font-semibold">Notifications</span>
            <button type="button" className="text-xs text-accent hover:underline disabled:opacity-50" disabled={!unread} onClick={() => markAll.mutate(undefined)}>
              Mark all read
            </button>
          </div>
          <ul className="max-h-80 overflow-y-auto py-1">
            {(data?.items ?? []).slice(0, 8).map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  className="menu-item items-start rounded-none px-3 py-2"
                  onClick={() => {
                    if (!n.readAt) markRead.mutate(n.id);
                    setOpen(false);
                    navigate(notificationHref(n));
                  }}
                >
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.readAt ? 'bg-transparent' : 'bg-accent'}`} aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block text-sm">{notificationText(n)}</span>
                    {n.payload.excerpt && <span className="block truncate text-xs text-text-2">“{n.payload.excerpt}”</span>}
                    <span className="block text-xs text-text-2">{timeAgo(n.createdAt)}</span>
                  </span>
                </button>
              </li>
            ))}
            {!data?.items.length && <li className="px-3 py-6 text-center text-sm text-text-2">Nothing yet.</li>}
          </ul>
          <Link to="/notifications" className="block border-t border-hairline px-3 py-2 text-center text-sm text-accent hover:underline" onClick={() => setOpen(false)}>
            See all
          </Link>
        </div>
      )}
    </div>
  );
}
