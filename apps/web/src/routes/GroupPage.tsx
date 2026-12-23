import clsx from 'clsx';
import {
  IconCards,
  IconDotsVertical,
  IconLayoutGrid,
  IconLink,
  IconList,
  IconPlus,
  IconSettings,
  IconUsers,
} from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  PAGE_TEMPLATES,
  TEMPLATE_TITLES,
  inviteSchema,
  notebookSchema,
  pageSummarySchema,
  type Group,
  type Invite,
  type PageTemplate,
} from '@conote/shared';
import { Avatar, AvatarStack, GroupBadge } from '../components/Avatars';
import { Page, TopBar } from '../components/AppShell';
import { Menu } from '../components/Menu';
import { Modal } from '../components/Modal';
import { PaperThumbnail } from '../components/PaperThumbnail';
import { useAuth } from '../features/auth/authStore';
import { useApiMutation, useGroup, useInvites, useMembers, useNotebooks, usePages } from '../features/queries';
import { api, ApiError } from '../lib/api';
import { dateTime, formatDay, timeAgo } from '../lib/format';
import { qk } from '../lib/queryClient';
import { toast } from '../lib/uiStore';
import { Empty } from './Home';
import { NotFound } from './NotFound';

const TEMPLATE_HINTS: Record<PageTemplate, string> = {
  blank: 'Empty grid paper',
  lecture: 'Topic / Key points / Questions / Summary',
  cornell: 'Cues and notes columns + summary row',
  lab: 'Aim, apparatus, procedure, observations, result',
  todo: 'A checklist',
};

export function GroupPage() {
  const { groupId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const group = useGroup(groupId);
  const notebooks = useNotebooks(groupId);
  const [view, setView] = useState<'grid' | 'list'>(() => (localStorage.getItem('conote:view') as 'grid' | 'list') ?? 'grid');
  const [sort, setSort] = useState('updated');
  const [dialog, setDialog] = useState<'members' | 'invite' | 'settings' | 'new-page' | 'new-notebook' | null>(null);
  const notebookId = params.get('notebook') ?? notebooks.data?.[0]?.id;
  const tag = params.get('tag') ?? undefined;
  const pages = usePages(notebookId, sort, tag);
  useEffect(() => localStorage.setItem('conote:view', view), [view]);

  if (group.error instanceof ApiError && [403, 404].includes(group.error.status)) return <NotFound what="group" />;
  const g = group.data;
  const canEdit = g?.myRole === 'owner' || g?.myRole === 'editor';
  const tags = [...new Set((pages.data ?? []).flatMap((p) => p.tags))].sort();
  const notebook = notebooks.data?.find((n) => n.id === notebookId);

  return (
    <>
      <TopBar
        right={
          g && (
            <>
              <button type="button" className="btn-ghost hidden sm:inline-flex" onClick={() => setDialog('members')}>
                <AvatarStack users={g.members} size={22} /> <span className="sr-only">Members</span>
              </button>
              <button type="button" className="icon-btn sm:hidden" onClick={() => setDialog('members')} aria-label="Members">
                <IconUsers size={19} />
              </button>
              {canEdit && (
                <button type="button" className="btn-outline hidden sm:inline-flex" onClick={() => setDialog('invite')}>
                  <IconLink size={16} /> Invite
                </button>
              )}
              {g.myRole === 'owner' && (
                <button type="button" className="icon-btn" onClick={() => setDialog('settings')} aria-label="Group settings">
                  <IconSettings size={19} />
                </button>
              )}
            </>
          )
        }
      >
        {g && <GroupBadge name={g.name} size={26} />}
        <h1 className="truncate font-serif text-lg font-semibold">{g?.name ?? '…'}</h1>
      </TopBar>
      <Page wide>
        {g?.description && <p className="-mt-2 mb-6 text-text-2">{g.description}</p>}
        <div className="flex flex-col gap-6 md:flex-row">
          <nav className="flex shrink-0 gap-1 overflow-x-auto md:w-52 md:flex-col" aria-label="Notebooks">
            {(notebooks.data ?? []).map((n) => (
              <button
                type="button"
                key={n.id}
                onClick={() => setParams({ notebook: n.id })}
                className={clsx(
                  'flex shrink-0 items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm',
                  n.id === notebookId ? 'bg-panel-2 text-text' : 'text-text-2 hover:bg-panel hover:text-text',
                )}
                aria-current={n.id === notebookId ? 'page' : undefined}
              >
                <span className="truncate">{n.name}</span>
                <span className="text-xs text-text-2">{n.pageCount}</span>
              </button>
            ))}
            {canEdit && (
              <button type="button" className="flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm text-text-2 hover:bg-panel hover:text-text" onClick={() => setDialog('new-notebook')}>
                <IconPlus size={16} /> Notebook
              </button>
            )}
          </nav>

          <div className="min-w-0 flex-1">
            <div className="mb-5 flex flex-wrap items-center gap-2">
              <h2 className="mr-auto font-serif text-xl font-semibold">{notebook?.name ?? ''}</h2>
              {notebook && (
                <Link to={`/g/${groupId}/n/${notebook.id}/review`} className="btn-ghost">
                  <IconCards size={16} /> Review flashcards
                </Link>
              )}
              <select className="input w-auto py-1.5" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort pages">
                <option value="updated">Last updated</option>
                <option value="title">Title</option>
                <option value="date">Date field</option>
              </select>
              {tags.length > 0 && (
                <select
                  className="input w-auto py-1.5"
                  value={tag ?? ''}
                  onChange={(e) => setParams(e.target.value ? { notebook: notebookId ?? '', tag: e.target.value } : { notebook: notebookId ?? '' })}
                  aria-label="Filter by tag"
                >
                  <option value="">All tags</option>
                  {tags.map((t) => <option key={t} value={t}>#{t}</option>)}
                </select>
              )}
              <div className="flex rounded-lg border border-hairline" role="group" aria-label="View">
                <button type="button" className={clsx('icon-btn rounded-r-none', view === 'grid' && 'bg-panel-2 text-text')} onClick={() => setView('grid')} aria-label="Grid view" aria-pressed={view === 'grid'}>
                  <IconLayoutGrid size={17} />
                </button>
                <button type="button" className={clsx('icon-btn rounded-l-none', view === 'list' && 'bg-panel-2 text-text')} onClick={() => setView('list')} aria-label="List view" aria-pressed={view === 'list'}>
                  <IconList size={17} />
                </button>
              </div>
              {canEdit && notebook && (
                <button type="button" className="btn-primary" onClick={() => setDialog('new-page')} data-testid="new-page">
                  <IconPlus size={16} /> New page
                </button>
              )}
              {canEdit && notebook && <NotebookMenu groupId={groupId} notebookId={notebook.id} name={notebook.name} onDeleted={() => setParams({})} />}
            </div>

            {pages.data && pages.data.length === 0 && <Empty>No pages yet{canEdit ? ' — start one with “New page”.' : '.'}</Empty>}
            {view === 'grid' ? (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
                {(pages.data ?? []).map((p) => <PaperThumbnail key={p.id} page={p} />)}
              </div>
            ) : (
              <ul className="divide-y divide-hairline rounded-xl border border-hairline">
                {(pages.data ?? []).map((p) => (
                  <li key={p.id}>
                    <Link to={`/g/${groupId}/p/${p.id}`} className="flex items-center gap-4 px-4 py-3 hover:bg-panel">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{p.title || 'Untitled page'}</span>
                        <span className="block truncate text-xs text-text-2">
                          {[p.subject, formatDay(p.pageDate), ...p.tags.map((t) => `#${t}`)].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                      <span className="hidden shrink-0 text-xs text-text-2 sm:block">{timeAgo(p.updatedAt)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Page>
      {g && dialog === 'members' && <MembersDialog group={g} onClose={() => setDialog(null)} />}
      {g && dialog === 'invite' && <InviteDialog group={g} onClose={() => setDialog(null)} />}
      {g && dialog === 'settings' && <GroupSettingsDialog group={g} onClose={() => setDialog(null)} />}
      {dialog === 'new-page' && notebookId && <NewPageDialog groupId={groupId} notebookId={notebookId} onClose={() => setDialog(null)} />}
      {dialog === 'new-notebook' && <NewNotebookDialog groupId={groupId} onCreated={(id) => setParams({ notebook: id })} onClose={() => setDialog(null)} />}
    </>
  );
}

function NewPageDialog({ groupId, notebookId, onClose }: { groupId: string; notebookId: string; onClose(): void }) {
  const navigate = useNavigate();
  const create = useApiMutation(
    (template: PageTemplate) => api(`/notebooks/${notebookId}/pages`, { method: 'POST', body: { template }, schema: pageSummarySchema }),
    () => [['pages'], qk.notebooks(groupId)],
  );
  return (
    <Modal title="New page" onClose={onClose} wide>
      <div className="grid gap-3 sm:grid-cols-2">
        {PAGE_TEMPLATES.map((t) => (
          <button
            type="button"
            key={t}
            data-testid={`template-${t}`}
            disabled={create.isPending}
            className="card flex flex-col items-start gap-1 p-4 text-left transition-colors hover:border-accent"
            onClick={() =>
              create.mutate(t, {
                onSuccess: (page) => {
                  onClose();
                  navigate(`/g/${groupId}/p/${page.id}`);
                },
                onError: (e) => toast(e.message, 'error'),
              })
            }
          >
            <span className="font-serif font-semibold">{TEMPLATE_TITLES[t]}</span>
            <span className="text-xs text-text-2">{TEMPLATE_HINTS[t]}</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

function NewNotebookDialog({ groupId, onClose, onCreated }: { groupId: string; onClose(): void; onCreated(id: string): void }) {
  const [name, setName] = useState('');
  const create = useApiMutation(
    (n: string) => api(`/groups/${groupId}/notebooks`, { method: 'POST', body: { name: n }, schema: notebookSchema }),
    () => [qk.notebooks(groupId)],
  );
  return (
    <Modal title="New notebook" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) create.mutate(name.trim(), { onSuccess: (nb) => (onCreated(nb.id), onClose()) });
        }}
      >
        <input className="input" aria-label="Notebook name" placeholder="e.g. Compiler Design" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-outline" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={!name.trim()}>Create</button>
        </div>
      </form>
    </Modal>
  );
}

function NotebookMenu({ groupId, notebookId, name, onDeleted }: { groupId: string; notebookId: string; name: string; onDeleted(): void }) {
  const rename = useApiMutation((n: string) => api(`/groups/${groupId}/notebooks/${notebookId}`, { method: 'PATCH', body: { name: n } }), () => [qk.notebooks(groupId)]);
  const remove = useApiMutation(() => api(`/groups/${groupId}/notebooks/${notebookId}`, { method: 'DELETE' }), () => [qk.notebooks(groupId), ['pages'], qk.trash]);
  return (
    <Menu label="Notebook actions" trigger={<IconDotsVertical size={18} />}>
      {(close) => (
        <>
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => {
              close();
              const n = prompt('Rename notebook', name);
              if (n?.trim()) rename.mutate(n.trim());
            }}
          >
            Rename notebook
          </button>
          <button
            type="button"
            role="menuitem"
            className="menu-item text-danger"
            onClick={() => {
              close();
              if (confirm(`Delete “${name}”? Its pages go to the trash for 30 days.`)) remove.mutate(undefined, { onSuccess: onDeleted });
            }}
          >
            Delete notebook
          </button>
        </>
      )}
    </Menu>
  );
}

function MembersDialog({ group, onClose }: { group: Group; onClose(): void }) {
  const me = useAuth((s) => s.user);
  const navigate = useNavigate();
  const members = useMembers(group.id);
  const isOwner = group.myRole === 'owner';
  const invalidate = () => [qk.members(group.id), qk.group(group.id), qk.groups];
  const setRole = useApiMutation((v: { userId: string; role: string }) => api(`/groups/${group.id}/members/${v.userId}`, { method: 'PATCH', body: { role: v.role } }), invalidate);
  const remove = useApiMutation((userId: string) => api(`/groups/${group.id}/members/${userId}`, { method: 'DELETE' }), invalidate);
  const leave = useApiMutation(() => api(`/groups/${group.id}/leave`, { method: 'POST', body: {} }), () => [qk.groups]);
  return (
    <Modal title={`Members of ${group.name}`} onClose={onClose}>
      <ul className="divide-y divide-hairline">
        {(members.data ?? []).map((m) => (
          <li key={m.id} className="flex items-center gap-3 py-2.5">
            <Avatar user={m} online={m.online} size={32} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{m.name}{m.id === me?.id && ' (you)'}</div>
              <div className="text-xs text-text-2">{m.online ? 'Online now' : `Joined ${timeAgo(m.joinedAt)}`}</div>
            </div>
            {isOwner && m.role !== 'owner' ? (
              <>
                <select
                  className="input w-auto py-1 text-xs"
                  aria-label={`Role of ${m.name}`}
                  value={m.role}
                  onChange={(e) => setRole.mutate({ userId: m.id, role: e.target.value })}
                >
                  <option value="editor">Editor</option>
                  <option value="viewer">Viewer</option>
                </select>
                <button type="button" className="text-xs text-danger hover:underline" onClick={() => confirm(`Remove ${m.name}?`) && remove.mutate(m.id)}>
                  Remove
                </button>
              </>
            ) : (
              <span className="chip capitalize">{m.role}</span>
            )}
          </li>
        ))}
      </ul>
      {!isOwner && (
        <button
          type="button"
          className="btn-danger mt-4 w-full"
          onClick={() => confirm(`Leave ${group.name}?`) && leave.mutate(undefined, { onSuccess: () => navigate('/') })}
        >
          Leave group
        </button>
      )}
    </Modal>
  );
}

function InviteDialog({ group, onClose }: { group: Group; onClose(): void }) {
  const [role, setRole] = useState<'editor' | 'viewer'>('editor');
  const [expiresIn, setExpiresIn] = useState<'1d' | '7d' | 'never'>('7d');
  const [maxUses, setMaxUses] = useState('');
  const [created, setCreated] = useState<Invite | null>(null);
  const invites = useInvites(group.id, true);
  const create = useApiMutation(
    () =>
      api(`/groups/${group.id}/invites`, {
        method: 'POST',
        body: { role, expiresIn, maxUses: maxUses ? Number(maxUses) : null },
        schema: inviteSchema,
      }),
    () => [qk.invites(group.id)],
  );
  const revoke = useApiMutation((id: string) => api(`/invites/${id}`, { method: 'DELETE' }), () => [qk.invites(group.id)]);
  return (
    <Modal title="Invite friends" onClose={onClose}>
      <div className="grid grid-cols-3 gap-2">
        <label className="text-xs text-text-2">
          Role
          <select className="input mt-1" value={role} onChange={(e) => setRole(e.target.value as 'editor' | 'viewer')}>
            <option value="editor">Editor</option>
            <option value="viewer">Viewer</option>
          </select>
        </label>
        <label className="text-xs text-text-2">
          Expires
          <select className="input mt-1" value={expiresIn} onChange={(e) => setExpiresIn(e.target.value as '1d' | '7d' | 'never')}>
            <option value="1d">1 day</option>
            <option value="7d">7 days</option>
            <option value="never">Never</option>
          </select>
        </label>
        <label className="text-xs text-text-2">
          Max uses
          <input className="input mt-1" inputMode="numeric" placeholder="∞" value={maxUses} onChange={(e) => setMaxUses(e.target.value.replace(/\D/g, ''))} />
        </label>
      </div>
      <button type="button" className="btn-primary mt-4 w-full" onClick={() => create.mutate(undefined, { onSuccess: setCreated })} data-testid="create-invite">
        Create invite link
      </button>
      {created?.url && (
        <div className="mt-4 rounded-lg border border-success p-3">
          <div className="mb-2 text-xs text-text-2">Share this link (shown once):</div>
          <div className="flex gap-2">
            <input className="input font-mono text-xs" readOnly value={created.url} data-testid="invite-url" onFocus={(e) => e.target.select()} aria-label="Invite link" />
            <button type="button" className="btn-outline" onClick={() => void navigator.clipboard.writeText(created.url!).then(() => toast('Link copied', 'success'))}>
              Copy
            </button>
          </div>
        </div>
      )}
      {!!invites.data?.length && (
        <div className="mt-6">
          <h3 className="mb-2 text-sm font-semibold text-text-2">Active links</h3>
          <ul className="divide-y divide-hairline text-sm">
            {invites.data.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-3 py-2">
                <span className="text-text-2">
                  <span className="capitalize text-text">{i.role}</span> · {i.uses}/{i.maxUses ?? '∞'} uses · {i.expiresAt ? `expires ${dateTime(i.expiresAt)}` : 'never expires'}
                </span>
                <button type="button" className="text-xs text-danger hover:underline" onClick={() => revoke.mutate(i.id)}>Revoke</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  );
}

function GroupSettingsDialog({ group, onClose }: { group: Group; onClose(): void }) {
  const navigate = useNavigate();
  const [name, setName] = useState(group.name);
  const [description, setDescription] = useState(group.description ?? '');
  const [newOwner, setNewOwner] = useState('');
  const members = useMembers(group.id);
  const save = useApiMutation(() => api(`/groups/${group.id}`, { method: 'PATCH', body: { name, description } }), () => [qk.group(group.id), qk.groups]);
  const transfer = useApiMutation(() => api(`/groups/${group.id}/transfer`, { method: 'POST', body: { userId: newOwner } }), () => [qk.group(group.id), qk.groups, qk.members(group.id)]);
  const remove = useApiMutation(() => api(`/groups/${group.id}`, { method: 'DELETE' }), () => [qk.groups]);
  return (
    <Modal title="Group settings" onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => (e.preventDefault(), save.mutate(undefined, { onSuccess: () => toast('Saved', 'success') }))}>
        <div>
          <label className="label" htmlFor="gs-name">Name</label>
          <input id="gs-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        </div>
        <div>
          <label className="label" htmlFor="gs-desc">Description</label>
          <textarea id="gs-desc" className="input" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} />
        </div>
        <button type="submit" className="btn-primary">Save</button>
      </form>
      <div className="mt-6 border-t border-hairline pt-4">
        <h3 className="mb-2 text-sm font-semibold">Transfer ownership</h3>
        <div className="flex gap-2">
          <select className="input" value={newOwner} onChange={(e) => setNewOwner(e.target.value)} aria-label="New owner">
            <option value="">Choose a member…</option>
            {(members.data ?? []).filter((m) => m.role !== 'owner').map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <button type="button" className="btn-outline" disabled={!newOwner} onClick={() => confirm('Transfer ownership? You become an editor.') && transfer.mutate(undefined, { onSuccess: onClose })}>
            Transfer
          </button>
        </div>
      </div>
      <div className="mt-6 border-t border-hairline pt-4">
        <button type="button" className="btn-danger w-full" onClick={() => confirm(`Delete ${group.name} for everyone?`) && remove.mutate(undefined, { onSuccess: () => navigate('/') })}>
          Delete group
        </button>
      </div>
    </Modal>
  );
}
