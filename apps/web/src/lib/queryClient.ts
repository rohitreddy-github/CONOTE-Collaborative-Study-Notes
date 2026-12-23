import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './api';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      refetchOnWindowFocus: true,
      // Don't retry client errors (403, 404…); retry network blips a couple of times.
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
    },
    mutations: { retry: false },
  },
});

/** Query keys in one place, so invalidation is consistent. */
export const qk = {
  me: ['me'] as const,
  groups: ['groups'] as const,
  group: (id: string) => ['group', id] as const,
  members: (id: string) => ['members', id] as const,
  invites: (id: string) => ['invites', id] as const,
  notebooks: (groupId: string) => ['notebooks', groupId] as const,
  pages: (notebookId: string, sort: string, tag?: string) => ['pages', notebookId, sort, tag ?? ''] as const,
  page: (id: string) => ['page', id] as const,
  recent: ['recent'] as const,
  friendsRecent: ['friends-recent'] as const,
  trash: ['trash'] as const,
  versions: (pageId: string) => ['versions', pageId] as const,
  threads: (pageId: string) => ['threads', pageId] as const,
  notifications: ['notifications'] as const,
  search: (params: string) => ['search', params] as const,
  switcher: (q: string) => ['switcher', q] as const,
  flashcards: (notebookId: string) => ['flashcards', notebookId] as const,
  due: (notebookId: string) => ['due', notebookId] as const,
  dueSummary: ['due-summary'] as const,
};
