import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { ticketResponseSchema, type UserEvent } from '@conote/shared';
import { api, wsBase } from '../../lib/api';
import { qk } from '../../lib/queryClient';
import { toast } from '../../lib/uiStore';
import { backoffDelay } from '../../sync/backoff';
import { useAuth } from '../auth/authStore';

/**
 * Keeps a /user-events WebSocket open while logged in: live notifications and "page list changed"
 * events. Reconnects with backoff and a fresh ticket.
 */
export function useUserEvents(): void {
  const client = useQueryClient();
  const authed = useAuth((s) => s.status === 'authenticated');
  useEffect(() => {
    if (!authed) return;
    let ws: WebSocket | null = null;
    let stopped = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const handle = (event: UserEvent) => {
      if (event.type === 'notification') {
        void client.invalidateQueries({ queryKey: qk.notifications });
        const n = event.notification;
        const who = n.payload.actorName;
        toast(
          n.type === 'mention'
            ? `${who} mentioned you in ${n.payload.pageTitle ?? n.payload.groupName}`
            : n.type === 'reply'
              ? `${who} replied in ${n.payload.pageTitle ?? n.payload.groupName}`
              : `You joined ${n.payload.groupName}`,
        );
      } else if (event.type === 'pages-changed') {
        for (const key of [['pages'], qk.recent, qk.friendsRecent, qk.notebooks(event.groupId), qk.groups, qk.trash]) {
          void client.invalidateQueries({ queryKey: key });
        }
      } else if (event.type === 'groups-changed') {
        void client.invalidateQueries({ queryKey: qk.groups });
        void client.invalidateQueries({ queryKey: ['group'] });
        void client.invalidateQueries({ queryKey: ['members'] });
      }
    };

    const connect = async () => {
      if (stopped) return;
      try {
        const { ticket } = await api('/user-ticket', { method: 'POST', body: {}, schema: ticketResponseSchema });
        if (stopped) return;
        ws = new WebSocket(`${wsBase()}/user-events?ticket=${encodeURIComponent(ticket)}`);
        ws.onopen = () => (attempt = 0);
        ws.onmessage = (e) => handle(JSON.parse(String(e.data)) as UserEvent);
        ws.onclose = () => retry();
      } catch {
        retry();
      }
    };
    const retry = () => {
      if (stopped || timer) return;
      timer = setTimeout(() => {
        timer = null;
        void connect();
      }, backoffDelay(attempt++));
    };
    void connect();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      ws?.close();
    };
  }, [authed, client]);
}
