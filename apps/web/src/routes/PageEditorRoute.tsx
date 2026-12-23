import {
  IconChevronRight,
  IconDots,
  IconHistory,
  IconMessage,
  IconShare,
} from '@tabler/icons-react';
import type { Editor as TiptapEditor } from '@tiptap/react';
import clsx from 'clsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  attachmentUploadSchema,
  attachmentUrlSchema,
  canEdit as roleCanEdit,
  pageSummarySchema,
  type ControlMessage,
  type PmNode,
} from '@conote/shared';
import { Avatar } from '../components/Avatars';
import { TopBar } from '../components/AppShell';
import { ConnectionBadge } from '../components/ConnectionBadge';
import { Menu } from '../components/Menu';
import { PaperFrame } from '../components/PaperFrame';
import { Editor } from '../editor/Editor';
import { fromAnchor, fromRelativeJson, toAnchor } from '../editor/anchors';
import { useAuth } from '../features/auth/authStore';
import { CommentsPanel, type CommentDraft } from '../features/comments/CommentsPanel';
import { FlashcardPopover } from '../features/flashcards/FlashcardPopover';
import { HistoryPanel } from '../features/history/HistoryPanel';
import { MoveDialog, PageSettingsDialog, ShareDialog } from '../features/pages/PageDialogs';
import { useMeta, usePageDoc } from '../features/pages/usePageDoc';
import { useApiMutation, useMembers, usePage, useThreads } from '../features/queries';
import { api, ApiError } from '../lib/api';
import { formatDay, readingMinutes } from '../lib/format';
import { toMarkdown } from '../lib/markdown';
import { cachedPage, rememberPage } from '../lib/offlineCache';
import { qk, queryClient } from '../lib/queryClient';
import { toast } from '../lib/uiStore';
import type { SyncProvider } from '../sync/SyncProvider';
import { useSyncStatus } from '../sync/statusStore';
import { NotFound, OfflineNoCache } from './NotFound';

interface PeerUser {
  clientId: number;
  name: string;
  color: string;
}

/** Everyone else on the page, from awareness. */
function usePeers(provider: SyncProvider | undefined): PeerUser[] {
  const [peers, setPeers] = useState<PeerUser[]>([]);
  useEffect(() => {
    if (!provider) return;
    const update = () => {
      const list: PeerUser[] = [];
      const seen = new Set<string>();
      provider.awareness.getStates().forEach((state, clientId) => {
        const user = (state as { user?: { name: string; color: string } }).user;
        if (clientId === provider.doc.clientID || !user) return;
        const key = `${user.name}|${user.color}`;
        if (seen.has(key)) return;
        seen.add(key);
        list.push({ clientId, ...user });
      });
      setPeers(list);
    };
    provider.awareness.on('change', update);
    update();
    return () => provider.awareness.off('change', update);
  }, [provider]);
  return peers;
}

const attachmentUrls = new Map<string, { url: string; expires: number }>();
async function resolveAttachment(id: string): Promise<string> {
  const hit = attachmentUrls.get(id);
  if (hit && hit.expires > Date.now()) return hit.url;
  const res = await api(`/attachments/${id}`, { schema: attachmentUrlSchema });
  attachmentUrls.set(id, { url: res.url, expires: new Date(res.expiresAt).getTime() - 5 * 60_000 });
  return res.url;
}

export function PageEditorRoute() {
  const { groupId = '', pageId = '' } = useParams();
  const navigate = useNavigate();
  const user = useAuth((s) => s.user);
  const authStatus = useAuth((s) => s.status);
  const pageQuery = usePage(pageId);
  const networkDown = authStatus === 'offline' || (pageQuery.error instanceof ApiError && pageQuery.error.isNetwork);
  const page = pageQuery.data ?? (networkDown ? cachedPage(pageId) : null);
  useEffect(() => {
    if (pageQuery.data) rememberPage(pageQuery.data);
  }, [pageQuery.data]);

  const onControl = useCallback(
    (m: ControlMessage) => {
      if (m.type === 'VERSION_RESTORED') {
        toast(`${m.by} restored an earlier version`);
        void queryClient.invalidateQueries({ queryKey: qk.versions(pageId) });
      }
      if (m.type === 'COMMENTS_CHANGED') void queryClient.invalidateQueries({ queryKey: qk.threads(pageId) });
      if (m.type === 'PERMISSION_CHANGED') void queryClient.invalidateQueries({ queryKey: qk.page(pageId) });
    },
    [pageId],
  );
  const me = useMemo(() => (user ? { name: user.name, color: user.cursorColor } : null), [user]);
  const pd = usePageDoc(pageId, me, onControl);
  const sync = useSyncStatus();
  const role = sync.role ?? page?.myRole ?? null;
  const unusable = sync.status === 'forbidden' || sync.status === 'deleted';
  const editable = roleCanEdit(role) && !unusable;
  const canComment = !!role && !unusable && !networkDown;
  const meta = useMeta(pd?.doc);
  const peers = usePeers(pd?.provider);

  const editorRef = useRef<TiptapEditor | null>(null);
  const [panel, setPanel] = useState<'history' | 'comments' | null>(null);
  const [dialog, setDialog] = useState<'share' | 'settings' | 'move' | null>(null);
  const [draft, setDraft] = useState<CommentDraft | null>(null);
  const [flashFront, setFlashFront] = useState<string | null>(null);
  const [activeThread, setActiveThread] = useState<string | null>(null);
  const [following, setFollowing] = useState<number | null>(null);
  const [words, setWords] = useState(0);
  const threads = useThreads(pageId);
  const members = useMembers(groupId, canComment);
  const openThreads = useMemo(() => (threads.data ?? []).filter((t) => !t.resolvedAt), [threads.data]);

  const saveVersion = useApiMutation((name: string) => api(`/pages/${pageId}/versions`, { method: 'POST', body: { name } }), () => [qk.versions(pageId)]);

  // Ctrl/Cmd + S saves a named version.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!editable) return;
        const name = prompt('Name this version (optional)', '');
        if (name !== null) saveVersion.mutate(name, { onSuccess: () => toast('Version saved', 'success') });
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [editable, saveVersion]);

  // Follow mode: keep the followed user's caret in view.
  useEffect(() => {
    const provider = pd?.provider;
    if (!provider || following === null) return;
    const follow = () => {
      const editor = editorRef.current;
      const state = provider.awareness.getStates().get(following) as { cursor?: { head?: unknown } } | undefined;
      if (!editor || !state?.cursor?.head) return;
      const pos = fromRelativeJson(editor.state, state.cursor.head);
      if (pos === null) return;
      const { node } = editor.view.domAtPos(Math.min(pos, editor.state.doc.content.size));
      const el = node instanceof HTMLElement ? node : node.parentElement;
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    };
    provider.awareness.on('change', follow);
    follow();
    return () => provider.awareness.off('change', follow);
  }, [pd?.provider, following]);
  useEffect(() => {
    if (following !== null && !peers.some((p) => p.clientId === following)) setFollowing(null);
  }, [peers, following]);

  const startComment = () => {
    const editor = editorRef.current;
    if (!editor || !canComment) return;
    const { from, to } = editor.state.selection;
    if (from === to) return toast('Select some text to comment on');
    const anchorStart = toAnchor(editor.state, from);
    const anchorEnd = toAnchor(editor.state, to);
    if (!anchorStart || !anchorEnd) return;
    setDraft({ anchorStart, anchorEnd, quote: editor.state.doc.textBetween(from, to, ' ').slice(0, 1000) });
    setPanel('comments');
  };
  const startFlashcard = () => {
    const editor = editorRef.current;
    if (!editor || !editable || !page) return;
    const { from, to } = editor.state.selection;
    setFlashFront(editor.state.doc.textBetween(from, to, ' ').slice(0, 1000));
  };
  const scrollToThread = (id: string) => {
    setActiveThread(id);
    const editor = editorRef.current;
    const t = threads.data?.find((x) => x.id === id);
    if (!editor || !t) return;
    const pos = fromAnchor(editor.state, t.anchorStart);
    if (pos === null) return;
    const { node } = editor.view.domAtPos(pos);
    (node instanceof HTMLElement ? node : node.parentElement)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  const uploadImage = async (file: File) => {
    const up = await api(`/pages/${pageId}/attachments`, { method: 'POST', body: { mimeType: file.type, sizeBytes: file.size }, schema: attachmentUploadSchema });
    const res = await fetch(up.uploadUrl, { method: 'PUT', headers: up.headers, body: file });
    if (!res.ok) throw new Error('Upload failed');
    return up.attachmentId;
  };

  const exportMarkdown = () => {
    const editor = editorRef.current;
    if (!editor) return;
    const md = toMarkdown(editor.getJSON() as PmNode, { title: meta.title, subject: meta.subject, date: formatDay(meta.pageDate) });
    const url = URL.createObjectURL(new Blob([md], { type: 'text/markdown' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(meta.title || 'page').replace(/[^\w\- ]+/g, '').trim() || 'page'}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const duplicate = useApiMutation(() => api(`/pages/${pageId}/duplicate`, { method: 'POST', body: {}, schema: pageSummarySchema }), () => [['pages']]);
  const trash = useApiMutation(() => api(`/pages/${pageId}`, { method: 'DELETE' }), () => [['pages'], qk.trash, qk.recent]);

  if (pageQuery.error instanceof ApiError && [403, 404].includes(pageQuery.error.status)) return <NotFound what="page" />;
  if (networkDown && !page) return <OfflineNoCache />;

  return (
    <>
      <TopBar
        right={
          <>
            <div className="hidden items-center -space-x-1 md:flex" aria-label="People on this page">
              {peers.slice(0, 5).map((p) => (
                <Avatar key={p.clientId} user={p} size={28} active={following === p.clientId} onClick={() => setFollowing(following === p.clientId ? null : p.clientId)} />
              ))}
            </div>
            <ConnectionBadge status={sync.status} readOnly={!editable} />
            <button type="button" className={clsx('icon-btn', panel === 'history' && 'bg-panel-2 text-text')} aria-label="History" aria-pressed={panel === 'history'} onClick={() => setPanel(panel === 'history' ? null : 'history')} data-testid="open-history">
              <IconHistory size={19} />
            </button>
            <button type="button" className={clsx('icon-btn relative', panel === 'comments' && 'bg-panel-2 text-text')} aria-label="Comments" aria-pressed={panel === 'comments'} onClick={() => setPanel(panel === 'comments' ? null : 'comments')}>
              <IconMessage size={19} />
              {openThreads.length > 0 && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-warning" aria-hidden="true" />}
            </button>
            {page && roleCanEdit(page.myRole) && (
              <button type="button" className="icon-btn hidden sm:inline-flex" aria-label="Share" onClick={() => setDialog('share')}>
                <IconShare size={19} />
              </button>
            )}
            <Menu label="More actions" trigger={<IconDots size={19} />}>
              {(close) => (
                <>
                  {editable && (
                    <>
                      <MenuItem onClick={() => (close(), setDialog('settings'))}>Page settings</MenuItem>
                      <MenuItem onClick={() => (close(), duplicate.mutate(undefined, { onSuccess: (p) => navigate(`/g/${groupId}/p/${p.id}`) }))}>Duplicate</MenuItem>
                      <MenuItem onClick={() => (close(), setDialog('move'))}>Move to…</MenuItem>
                    </>
                  )}
                  {page && roleCanEdit(page.myRole) && <MenuItem className="sm:hidden" onClick={() => (close(), setDialog('share'))}>Share</MenuItem>}
                  <MenuItem onClick={() => (close(), window.print())}>Export PDF</MenuItem>
                  <MenuItem onClick={() => (close(), exportMarkdown())}>Export Markdown</MenuItem>
                  {editable && (
                    <MenuItem
                      className="text-danger"
                      onClick={() => {
                        close();
                        if (confirm('Move this page to the trash? You can restore it for 30 days.')) trash.mutate(undefined, { onSuccess: () => navigate(`/g/${groupId}`) });
                      }}
                    >
                      Delete
                    </MenuItem>
                  )}
                </>
              )}
            </Menu>
          </>
        }
      >
        <nav className="flex min-w-0 items-center gap-1 text-sm" aria-label="Breadcrumb">
          <Link to={`/g/${groupId}`} className="hidden truncate text-text-2 hover:text-text sm:block">{page?.groupName ?? 'Group'}</Link>
          <IconChevronRight size={14} className="hidden shrink-0 text-text-2 sm:block" aria-hidden="true" />
          <Link to={`/g/${groupId}?notebook=${page?.notebookId ?? ''}`} className="hidden truncate text-text-2 hover:text-text md:block">{page?.notebookName ?? ''}</Link>
          <IconChevronRight size={14} className="hidden shrink-0 text-text-2 md:block" aria-hidden="true" />
          <TitleInput value={meta.title} editable={editable} onCommit={(v) => meta.set('title', v)} />
        </nav>
      </TopBar>

      <div className="flex min-h-0 flex-1">
        <main className="app-main min-w-0 flex-1 overflow-y-auto">
          <div className="print-area mx-auto w-full max-w-[860px] px-2 py-4 sm:px-6 sm:py-8">
            {unusable && (
              <div className="no-print mb-4 rounded-lg border border-danger px-4 py-3 text-sm">
                {sync.status === 'deleted' ? 'This page was deleted.' : 'You no longer have access to this page.'}{' '}
                <Link to="/" className="text-accent underline">Go home</Link>
              </div>
            )}
            {page && pd?.localReady ? (
              <PaperFrame
                subject={meta.subject}
                date={meta.pageDate}
                paperStyle={page.paperStyle}
                font={page.font}
                readOnly={!editable}
                onSubjectChange={(v) => meta.set('subject', v)}
                onDateChange={(v) => meta.set('pageDate', v)}
                footerRight={`${words} words · ${readingMinutes(words)} min read`}
              >
                <Editor
                  doc={pd.doc}
                  provider={pd.provider}
                  user={me ?? { name: 'Me', color: 'var(--accent)' }}
                  editable={editable}
                  canComment={canComment}
                  threads={openThreads}
                  activeThreadId={activeThread}
                  resolveAttachment={resolveAttachment}
                  uploadImage={uploadImage}
                  onReady={(e) => (editorRef.current = e)}
                  onComment={startComment}
                  onFlashcard={startFlashcard}
                  onThreadClick={(id) => (setActiveThread(id), setPanel('comments'))}
                  onWordCount={setWords}
                />
              </PaperFrame>
            ) : (
              <div className="paper-frame animate-pulse" aria-label="Loading page"><div className="paper h-[600px]" data-paper="grid" /></div>
            )}
          </div>
        </main>
        {panel && (
          <div className="fixed inset-0 z-30 sm:static sm:z-auto">
            {panel === 'history' ? (
              <HistoryPanel
                pageId={pageId}
                canEdit={editable}
                paperStyle={page?.paperStyle ?? 'grid'}
                font={page?.font ?? 'serif'}
                onClose={() => setPanel(null)}
                resolveAttachment={resolveAttachment}
              />
            ) : (
              <CommentsPanel
                pageId={pageId}
                threads={threads.data ?? []}
                members={(members.data ?? []).filter((m) => m.id !== user?.id)}
                draft={draft}
                activeId={activeThread}
                onActivate={(t) => scrollToThread(t.id)}
                onDraftDone={() => setDraft(null)}
                onClose={() => setPanel(null)}
              />
            )}
          </div>
        )}
      </div>
      {page && dialog === 'share' && <ShareDialog page={page} onClose={() => setDialog(null)} />}
      {page && dialog === 'settings' && <PageSettingsDialog page={page} onClose={() => setDialog(null)} />}
      {page && dialog === 'move' && <MoveDialog page={page} onClose={() => setDialog(null)} />}
      {page && flashFront !== null && <FlashcardPopover front={flashFront} notebookId={page.notebookId} pageId={page.id} onClose={() => setFlashFront(null)} />}
    </>
  );
}

function MenuItem({ children, onClick, className }: { children: React.ReactNode; onClick(): void; className?: string }) {
  return (
    <button type="button" role="menuitem" className={clsx('menu-item', className)} onClick={onClick}>
      {children}
    </button>
  );
}

function TitleInput({ value, editable, onCommit }: { value: string; editable: boolean; onCommit(v: string): void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  if (!editable) return <h1 className="truncate font-serif text-base font-semibold" data-testid="page-title">{value || 'Untitled page'}</h1>;
  return (
    <input
      aria-label="Page title"
      data-testid="page-title"
      className="min-w-0 flex-1 truncate rounded-md bg-transparent px-1 py-0.5 font-serif text-base font-semibold outline-none hover:bg-panel focus:bg-panel"
      value={draft}
      maxLength={200}
      placeholder="Untitled page"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onCommit(draft.trim())}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}
