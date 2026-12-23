import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  dueSummarySchema,
  flashcardSchema,
  groupSchema,
  inviteSchema,
  memberSchema,
  notebookSchema,
  notificationListSchema,
  pageDetailSchema,
  pageSummarySchema,
  recentPageSchema,
  searchResponseSchema,
  switcherItemSchema,
  threadSchema,
  versionSchema,
} from '@conote/shared';
import { api } from '../lib/api';
import { qk } from '../lib/queryClient';
import { useAuth } from './auth/authStore';

/** Queries only run once we have a session. */
const useEnabled = () => useAuth((s) => s.status === 'authenticated');

export function useGroups() {
  return useQuery({ queryKey: qk.groups, enabled: useEnabled(), queryFn: () => api('/groups', { schema: z.array(groupSchema) }) });
}
export function useGroup(id: string) {
  return useQuery({ queryKey: qk.group(id), enabled: useEnabled(), queryFn: () => api(`/groups/${id}`, { schema: groupSchema }) });
}
export function useMembers(groupId: string, enabled = true) {
  return useQuery({
    queryKey: qk.members(groupId),
    enabled: useEnabled() && enabled,
    queryFn: () => api(`/groups/${groupId}/members`, { schema: z.array(memberSchema) }),
  });
}
export function useInvites(groupId: string, enabled: boolean) {
  return useQuery({
    queryKey: qk.invites(groupId),
    enabled: useEnabled() && enabled,
    queryFn: () => api(`/groups/${groupId}/invites`, { schema: z.array(inviteSchema) }),
  });
}
export function useNotebooks(groupId: string) {
  return useQuery({
    queryKey: qk.notebooks(groupId),
    enabled: useEnabled(),
    queryFn: () => api(`/groups/${groupId}/notebooks`, { schema: z.array(notebookSchema) }),
  });
}
export function usePages(notebookId: string | undefined, sort: string, tag?: string) {
  return useQuery({
    queryKey: qk.pages(notebookId ?? '', sort, tag),
    enabled: useEnabled() && !!notebookId,
    queryFn: () =>
      api(`/notebooks/${notebookId}/pages?sort=${sort}${tag ? `&tag=${encodeURIComponent(tag)}` : ''}`, {
        schema: z.array(pageSummarySchema),
      }),
  });
}
export function usePage(pageId: string) {
  return useQuery({
    queryKey: qk.page(pageId),
    enabled: useAuth((s) => s.status === 'authenticated' || s.status === 'offline'),
    queryFn: () => api(`/pages/${pageId}`, { schema: pageDetailSchema }),
    retry: false,
  });
}
export function useRecent() {
  return useQuery({ queryKey: qk.recent, enabled: useEnabled(), queryFn: () => api('/me/recent-pages', { schema: z.array(recentPageSchema) }) });
}
export function useFriendsRecent() {
  return useQuery({
    queryKey: qk.friendsRecent,
    enabled: useEnabled(),
    queryFn: () => api('/me/friends-recent', { schema: z.array(recentPageSchema) }),
  });
}
export function useTrash() {
  return useQuery({ queryKey: qk.trash, enabled: useEnabled(), queryFn: () => api('/me/trash', { schema: z.array(recentPageSchema) }) });
}
export function useVersions(pageId: string, enabled: boolean) {
  return useQuery({
    queryKey: qk.versions(pageId),
    enabled: useEnabled() && enabled,
    queryFn: () => api(`/pages/${pageId}/versions`, { schema: z.array(versionSchema) }),
  });
}
export function useThreads(pageId: string) {
  return useQuery({
    queryKey: qk.threads(pageId),
    enabled: useEnabled(),
    queryFn: () => api(`/pages/${pageId}/threads`, { schema: z.array(threadSchema) }),
  });
}
export function useNotifications() {
  return useQuery({
    queryKey: qk.notifications,
    enabled: useEnabled(),
    queryFn: () => api('/notifications', { schema: notificationListSchema }),
  });
}
export function useSearch(params: URLSearchParams) {
  const key = params.toString();
  return useQuery({
    queryKey: qk.search(key),
    enabled: useEnabled() && !!params.get('q'),
    queryFn: () => api(`/search?${key}`, { schema: searchResponseSchema }),
  });
}
export function useSwitcher(q: string, enabled: boolean) {
  return useQuery({
    queryKey: qk.switcher(q),
    enabled: useEnabled() && enabled,
    queryFn: () => api(`/switcher?q=${encodeURIComponent(q)}`, { schema: z.array(switcherItemSchema) }),
    staleTime: 5000,
  });
}
export function useFlashcards(notebookId: string) {
  return useQuery({
    queryKey: qk.flashcards(notebookId),
    enabled: useEnabled(),
    queryFn: () => api(`/notebooks/${notebookId}/flashcards`, { schema: z.array(flashcardSchema) }),
  });
}
export function useDueCards(notebookId: string) {
  return useQuery({
    queryKey: qk.due(notebookId),
    enabled: useEnabled(),
    queryFn: () => api(`/notebooks/${notebookId}/flashcards/due`, { schema: z.array(flashcardSchema) }),
    staleTime: Infinity,
  });
}
export function useDueSummary() {
  return useQuery({ queryKey: qk.dueSummary, enabled: useEnabled(), queryFn: () => api('/me/flashcards-due', { schema: z.array(dueSummarySchema) }) });
}

/** A mutation that invalidates the given query keys afterwards. */
export function useApiMutation<TVars, TResult = unknown>(
  fn: (vars: TVars) => Promise<TResult>,
  invalidate: (vars: TVars, result: TResult) => readonly (readonly unknown[])[] = () => [],
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (result, vars) => {
      await Promise.all(invalidate(vars, result).map((queryKey) => client.invalidateQueries({ queryKey })));
    },
  });
}
