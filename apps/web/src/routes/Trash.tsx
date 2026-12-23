import { Page, TopBar } from '../components/AppShell';
import { useApiMutation, useTrash } from '../features/queries';
import { api, ApiError } from '../lib/api';
import { timeAgo } from '../lib/format';
import { qk } from '../lib/queryClient';
import { toast } from '../lib/uiStore';
import { Empty } from './Home';

const onError = (err: unknown) => toast(err instanceof ApiError ? err.message : 'Something went wrong', 'error');

export function TrashRoute() {
  const trash = useTrash();
  const restore = useApiMutation((id: string) => api(`/pages/${id}/restore`, { method: 'POST', body: {} }), () => [qk.trash, ['pages'], qk.recent]);
  // Deleting forever is owner-only; the server refuses others and we show its message.
  const destroy = useApiMutation((id: string) => api(`/pages/${id}/forever`, { method: 'DELETE' }), () => [qk.trash]);
  return (
    <>
      <TopBar>
        <h1 className="font-serif text-lg font-semibold">Trash</h1>
      </TopBar>
      <Page>
        <p className="mb-4 text-sm text-text-2">Deleted pages stay here for 30 days, then they are removed for good.</p>
        {trash.data?.length === 0 && <Empty>The trash is empty.</Empty>}
        <ul className="space-y-2">
          {trash.data?.map((p) => (
            <li key={p.id} className="card flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <div className="truncate font-serif font-semibold">{p.title || 'Untitled page'}</div>
                <div className="text-xs text-text-2">
                  {p.groupName}
                  {p.deletedAt && ` · deleted ${timeAgo(p.deletedAt)}`}
                </div>
              </div>
              <button type="button" className="btn-outline" onClick={() => restore.mutate(p.id, { onSuccess: () => toast('Page restored', 'success'), onError })}>
                Restore
              </button>
              <button
                type="button"
                className="btn-danger"
                onClick={() => confirm('Delete this page forever? This cannot be undone.') && destroy.mutate(p.id, { onError })}
              >
                Delete forever
              </button>
            </li>
          ))}
        </ul>
      </Page>
    </>
  );
}
