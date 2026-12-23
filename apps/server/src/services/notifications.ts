import type { Notification as NotificationRow, NotificationType } from '@prisma/client';
import type { Notification, NotificationPayload, UserEvent } from '@conote/shared';
import type { Config } from '../config';
import type { Db } from '../lib/db';
import type { Mailer } from '../lib/email';
import type { RedisBridge } from '../sync/redisBridge';

export function notificationDto(n: NotificationRow): Notification {
  return {
    id: n.id,
    type: n.type,
    payload: n.payload as unknown as NotificationPayload,
    readAt: n.readAt?.toISOString() ?? null,
    createdAt: n.createdAt.toISOString(),
  };
}

/** Creates notifications, pushes them live over /user-events (via Redis) and optionally emails. */
export class Notifier {
  constructor(
    private readonly db: Db,
    private readonly bridge: RedisBridge,
    private readonly mailer: Mailer,
    private readonly config: Config,
  ) {}

  async notify(userIds: Iterable<string>, type: NotificationType, payload: NotificationPayload): Promise<void> {
    for (const userId of new Set(userIds)) {
      const row = await this.db.notification.create({
        data: { userId, type, payload: payload as object },
      });
      await this.bridge.publishUserEvent(userId, { type: 'notification', notification: notificationDto(row) });
      if (type === 'mention') await this.emailMention(userId, payload);
    }
  }

  private async emailMention(userId: string, payload: NotificationPayload): Promise<void> {
    const user = await this.db.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt || !user.emailNotifications) return;
    const link = payload.pageId ? `${this.config.WEB_ORIGIN}/g/${payload.groupId}/p/${payload.pageId}` : this.config.WEB_ORIGIN;
    await this.mailer.send({
      to: user.email,
      subject: `${payload.actorName} mentioned you in ${payload.pageTitle ?? payload.groupName}`,
      text: `${payload.actorName} mentioned you:\n\n"${payload.excerpt ?? ''}"\n\nOpen the page: ${link}`,
    });
  }

  /** Tells every member of a group that its page list changed (Home and Group screens refresh). */
  async pagesChanged(groupId: string): Promise<void> {
    const members = await this.db.groupMember.findMany({ where: { groupId }, select: { userId: true } });
    await Promise.all(members.map((m) => this.event(m.userId, { type: 'pages-changed', groupId })));
  }

  event(userId: string, event: UserEvent): Promise<void> {
    return this.bridge.publishUserEvent(userId, event);
  }
}
