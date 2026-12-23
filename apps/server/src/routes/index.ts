import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context';
import { attachmentRoutes } from './attachments';
import { authRoutes } from './auth';
import { commentRoutes } from './comments';
import { flashcardRoutes } from './flashcards';
import { groupRoutes } from './groups';
import { inviteRoutes } from './invites';
import { notebookRoutes } from './notebooks';
import { notificationRoutes } from './notifications';
import { pageRoutes } from './pages';
import { searchRoutes } from './search';
import { systemRoutes } from './system';
import { versionRoutes } from './versions';

export function registerRoutes(api: FastifyInstance, ctx: AppContext): void {
  authRoutes(api, ctx);
  groupRoutes(api, ctx);
  inviteRoutes(api, ctx);
  notebookRoutes(api, ctx);
  pageRoutes(api, ctx);
  versionRoutes(api, ctx);
  commentRoutes(api, ctx);
  notificationRoutes(api, ctx);
  searchRoutes(api, ctx);
  flashcardRoutes(api, ctx);
  attachmentRoutes(api, ctx);
  systemRoutes(api, ctx);
}
