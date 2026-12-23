import { IconPlus, IconUsers } from '@tabler/icons-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { AvatarStack, GroupBadge } from '../components/Avatars';
import { Page, TopBar } from '../components/AppShell';
import { PaperThumbnail } from '../components/PaperThumbnail';
import { NewGroupDialog } from '../components/Sidebar';
import { useAuth } from '../features/auth/authStore';
import { useFriendsRecent, useGroups, useRecent } from '../features/queries';

export function Home() {
  const user = useAuth((s) => s.user);
  const offline = useAuth((s) => s.status === 'offline');
  const recent = useRecent();
  const groups = useGroups();
  const friends = useFriendsRecent();
  const [creating, setCreating] = useState(false);

  return (
    <>
      <TopBar>
        <h1 className="truncate font-serif text-lg font-semibold">Home</h1>
      </TopBar>
      <Page wide>
        <p className="mb-8 text-text-2">Welcome back{user ? `, ${user.name.split(' ')[0]}` : ''}.</p>
        {offline && (
          <div className="mb-6 rounded-lg border border-warning px-4 py-3 text-sm">
            You're offline. Pages you opened before still work; changes sync when you reconnect.
          </div>
        )}

        <Section title="Continue where you left off">
          {recent.data?.length ? (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {recent.data.map((p) => <PaperThumbnail key={p.id} page={p} subtitle={p.groupName} />)}
            </div>
          ) : (
            <Empty>Pages you open will show up here.</Empty>
          )}
        </Section>

        <Section
          title="My groups"
          action={
            <button type="button" className="btn-outline" onClick={() => setCreating(true)}>
              <IconPlus size={16} /> New group
            </button>
          }
        >
          {groups.data?.length ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {groups.data.map((g) => (
                <Link key={g.id} to={`/g/${g.id}`} className="card block p-4 transition-colors hover:border-text-2" data-testid="group-card">
                  <div className="flex items-center gap-3">
                    <GroupBadge name={g.name} size={36} />
                    <div className="min-w-0">
                      <div className="truncate font-serif text-lg font-semibold">{g.name}</div>
                      <div className="text-xs text-text-2">
                        {g.pageCount} {g.pageCount === 1 ? 'page' : 'pages'} · {g.myRole}
                      </div>
                    </div>
                  </div>
                  <div className="mt-4 flex items-center justify-between">
                    <AvatarStack users={g.members} />
                    <span className="flex items-center gap-1.5 text-xs text-text-2">
                      <span className={`h-2 w-2 rounded-full ${g.onlineCount ? 'bg-success' : 'bg-muted'}`} aria-hidden="true" />
                      {g.onlineCount} online
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <Empty>
              <IconUsers className="mx-auto mb-2 text-text-2" aria-hidden="true" />
              Create a group and invite your friends with a link.
            </Empty>
          )}
        </Section>

        <Section title="Recently edited by friends">
          {friends.data?.length ? (
            <ul className="divide-y divide-hairline rounded-xl border border-hairline">
              {friends.data.map((p) => (
                <li key={p.id}>
                  <Link to={`/g/${p.groupId}/p/${p.id}`} className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-panel">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{p.title || 'Untitled page'}</span>
                      <span className="block truncate text-xs text-text-2">{p.groupName}</span>
                    </span>
                    {p.lastEditedBy && <span className="shrink-0 text-xs text-text-2">by {p.lastEditedBy.name}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>When friends edit pages in your groups, you'll see them here.</Empty>
          )}
        </Section>
      </Page>
      {creating && <NewGroupDialog onClose={() => setCreating(false)} />}
    </>
  );
}

export function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mb-10">
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 className="font-serif text-xl font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="rounded-xl border border-dashed border-hairline px-4 py-8 text-center text-sm text-text-2">{children}</div>;
}
