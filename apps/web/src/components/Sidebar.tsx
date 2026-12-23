import clsx from 'clsx';
import {
  IconCards,
  IconHome,
  IconMoon,
  IconPlus,
  IconSearch,
  IconSettings,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import { useState } from 'react';
import { NavLink, useNavigate } from 'react-router';
import { createGroupSchema, groupSchema } from '@conote/shared';
import { useAuth } from '../features/auth/authStore';
import { useApiMutation, useDueSummary, useGroups } from '../features/queries';
import { api, ApiError } from '../lib/api';
import { qk } from '../lib/queryClient';
import { useUi } from '../lib/uiStore';
import { Avatar, GroupBadge } from './Avatars';
import { Modal } from './Modal';

const navClass = ({ isActive }: { isActive: boolean }) =>
  clsx(
    'flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors',
    isActive ? 'bg-panel-2 text-text' : 'text-text-2 hover:bg-panel hover:text-text',
  );

export function Sidebar() {
  const { sidebarOpen, setSidebarOpen } = useUi();
  const user = useAuth((s) => s.user);
  const groups = useGroups();
  const due = useDueSummary();
  const [creating, setCreating] = useState(false);
  const dueTotal = (due.data ?? []).reduce((a, d) => a + d.due, 0);
  const close = () => setSidebarOpen(false);

  return (
    <>
      {sidebarOpen && <div className="fixed inset-0 z-30 bg-black/50 lg:hidden" onClick={close} aria-hidden="true" />}
      <aside
        className={clsx(
          'no-print fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-hairline bg-sidebar transition-transform duration-200 lg:static lg:translate-x-0',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full',
        )}
        aria-label="Sidebar"
      >
        <div className="flex items-center justify-between px-4 py-4">
          <NavLink to="/" className="flex items-center gap-2.5" onClick={close}>
            <IconMoon size={24} stroke={1.7} className="text-frame-text" aria-hidden="true" />
            <span className="font-serif text-xl font-bold tracking-tight">CoNote</span>
          </NavLink>
          <button type="button" className="icon-btn lg:hidden" onClick={close} aria-label="Close sidebar">
            <IconX size={18} />
          </button>
        </div>
        <nav className="flex flex-col gap-0.5 px-2" onClick={close}>
          <NavLink to="/" end className={navClass}>
            <IconHome size={18} /> Home
          </NavLink>
          <NavLink to="/search" className={navClass}>
            <IconSearch size={18} /> Search
          </NavLink>
          <NavLink to="/flashcards" className={navClass}>
            <IconCards size={18} /> Flashcards due
            {dueTotal > 0 && <span className="ml-auto rounded-full bg-accent px-1.5 text-xs font-semibold text-white">{dueTotal}</span>}
          </NavLink>
          <NavLink to="/trash" className={navClass}>
            <IconTrash size={18} /> Trash
          </NavLink>
        </nav>
        <div className="mt-6 flex items-center justify-between px-5 text-xs font-semibold uppercase tracking-wider text-text-2">
          <span>My groups</span>
        </div>
        <nav className="mt-1 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2" onClick={close} aria-label="Groups">
          {(groups.data ?? []).map((g) => (
            <NavLink key={g.id} to={`/g/${g.id}`} className={navClass}>
              <GroupBadge name={g.name} size={22} />
              <span className="truncate">{g.name}</span>
              {g.onlineCount > 0 && <span className="ml-auto h-2 w-2 rounded-full bg-success" aria-label={`${g.onlineCount} online`} />}
            </NavLink>
          ))}
          <button
            type="button"
            className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-text-2 hover:bg-panel hover:text-text"
            onClick={(e) => {
              e.stopPropagation();
              setCreating(true);
            }}
          >
            <IconPlus size={18} /> New group
          </button>
        </nav>
        {user && (
          <div className="flex items-center gap-3 border-t border-hairline px-4 py-3">
            <Avatar user={user} size={30} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{user.name}</div>
              <div className="truncate text-xs text-text-2">{user.email}</div>
            </div>
            <NavLink to="/settings" className="icon-btn" aria-label="Settings" onClick={close}>
              <IconSettings size={18} />
            </NavLink>
          </div>
        )}
      </aside>
      {creating && <NewGroupDialog onClose={() => setCreating(false)} />}
    </>
  );
}

export function NewGroupDialog({ onClose }: { onClose(): void }) {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const create = useApiMutation(
    (body: { name: string; description?: string }) => api('/groups', { method: 'POST', body, schema: groupSchema }),
    () => [qk.groups],
  );
  return (
    <Modal title="New study group" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const parsed = createGroupSchema.safeParse({ name, description });
          if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Invalid');
          create.mutate(parsed.data, {
            onSuccess: (g) => {
              onClose();
              navigate(`/g/${g.id}`);
            },
            onError: (err) => setError(err instanceof ApiError ? err.message : 'Could not create the group'),
          });
        }}
      >
        <div>
          <label className="label" htmlFor="group-name">Name</label>
          <input id="group-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Semester 5 CS" maxLength={80} />
        </div>
        <div>
          <label className="label" htmlFor="group-desc">Description (optional)</label>
          <textarea id="group-desc" className="input" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} />
        </div>
        {error && <p className="text-sm text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-outline" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={create.isPending}>Create group</button>
        </div>
      </form>
    </Modal>
  );
}
