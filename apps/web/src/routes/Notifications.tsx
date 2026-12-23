import clsx from 'clsx';
import { Link } from 'react-router';
import { Page, TopBar } from '../components/AppShell';
import { notificationHref, notificationText } from '../components/NotificationBell';
import { useApiMutation, useNotifications } from '../features/queries';
import { api } from '../lib/api';
import { timeAgo } from '../lib/format';
import { qk } from '../lib/queryClient';
import { Empty } from './Home';

export function NotificationsRoute() {
  const list = useNotifications();
  const readAll = useApiMutation(() => api('/notifications/read-all', { method: 'POST', body: {} }), () => [qk.notifications]);
  const readOne = useApiMutation((id: string) => api(`/notifications/${id}/read`, { method: 'POST', body: {} }), () => [qk.notifications]);
  return (
    <>
      <TopBar>
        <h1 className="font-serif text-lg font-semibold">Notifications</h1>
      </TopBar>
      <Page>
        <div className="mb-4 flex justify-end">
          <button type="button" className="btn-outline" disabled={!list.data?.unreadCount} onClick={() => readAll.mutate(undefined)}>
            Mark all as read
          </button>
        </div>
        {list.data?.items.length === 0 && <Empty>Nothing yet. Mentions and replies show up here.</Empty>}
        <ul className="space-y-2">
          {list.data?.items.map((n) => (
            <li key={n.id}>
              <Link
                to={notificationHref(n)}
                onClick={() => !n.readAt && readOne.mutate(n.id)}
                className={clsx('card flex items-start gap-3 p-4 hover:border-accent', !n.readAt && 'border-l-4 border-l-accent')}
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm">{notificationText(n)}</p>
                  {n.payload.excerpt && <p className="mt-1 line-clamp-2 text-sm text-text-2">“{n.payload.excerpt}”</p>}
                </div>
                <span className="shrink-0 text-xs text-text-2">{timeAgo(n.createdAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Page>
    </>
  );
}
