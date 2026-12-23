import clsx from 'clsx';
import { IconCheck, IconRefresh, IconX } from '@tabler/icons-react';
import { useRef, useState } from 'react';
import type { MemberUser, Thread } from '@conote/shared';
import { Avatar } from '../../components/Avatars';
import { api, ApiError } from '../../lib/api';
import { timeAgo } from '../../lib/format';
import { qk } from '../../lib/queryClient';
import { toast } from '../../lib/uiStore';
import { useAuth } from '../auth/authStore';
import { useApiMutation } from '../queries';

export interface CommentDraft {
  quote: string;
  anchorStart: string;
  anchorEnd: string;
}

/** Textarea with @mention autocomplete. Mentioned member ids are reported alongside the text. */
function MentionInput(props: {
  members: MemberUser[];
  placeholder: string;
  onSubmit(body: string, mentionIds: string[]): Promise<unknown>;
  autoFocus?: boolean;
  testId?: string;
}) {
  const [text, setText] = useState('');
  const [mentions, setMentions] = useState<MemberUser[]>([]);
  const [query, setQuery] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const matches = query === null ? [] : props.members.filter((m) => m.name.toLowerCase().startsWith(query.toLowerCase())).slice(0, 5);

  const onChange = (value: string) => {
    setText(value);
    const caret = ref.current?.selectionStart ?? value.length;
    const m = /(?:^|\s)@([\p{L}\p{N}_-]*)$/u.exec(value.slice(0, caret));
    setQuery(m ? m[1]! : null);
  };
  const pick = (member: MemberUser) => {
    const caret = ref.current?.selectionStart ?? text.length;
    const before = text.slice(0, caret).replace(/@[\p{L}\p{N}_-]*$/u, `@${member.name.split(' ')[0]} `);
    setText(before + text.slice(caret));
    setMentions((ms) => (ms.some((x) => x.id === member.id) ? ms : [...ms, member]));
    setQuery(null);
    ref.current?.focus();
  };
  const submit = async () => {
    const body = text.trim();
    if (!body) return;
    // Only keep mentions whose @name is still in the text.
    const ids = mentions.filter((m) => body.includes(`@${m.name.split(' ')[0]}`)).map((m) => m.id);
    setBusy(true);
    try {
      await props.onSubmit(body, ids);
      setText('');
      setMentions([]);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not send', 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="relative">
      <textarea
        ref={ref}
        className="input min-h-[64px] resize-y"
        placeholder={props.placeholder}
        value={text}
        maxLength={2000}
        autoFocus={props.autoFocus}
        data-testid={props.testId}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (matches.length && (e.key === 'Enter' || e.key === 'Tab')) {
            e.preventDefault();
            pick(matches[0]!);
          } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void submit();
          } else if (e.key === 'Escape') setQuery(null);
        }}
        aria-label={props.placeholder}
      />
      {matches.length > 0 && (
        <ul className="menu absolute bottom-full left-0 z-10 mb-1 w-56" role="listbox" aria-label="Mention a member">
          {matches.map((m) => (
            <li key={m.id}>
              <button type="button" className="menu-item" onMouseDown={(e) => (e.preventDefault(), pick(m))}>
                <Avatar user={m} size={20} /> {m.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 flex justify-end">
        <button type="button" className="btn-primary py-1.5" disabled={busy || !text.trim()} onClick={() => void submit()}>
          Send
        </button>
      </div>
    </div>
  );
}

/** Renders comment text, showing @mentions in the accent colour. Text only, never HTML. */
function CommentBody({ body }: { body: string }) {
  const parts = body.split(/(@[\p{L}\p{N}_-]+)/u);
  return (
    <p className="whitespace-pre-wrap break-words text-sm">
      {parts.map((part, i) => (part.startsWith('@') ? <span key={i} className="font-medium text-accent">{part}</span> : part))}
    </p>
  );
}

export function CommentsPanel(props: {
  pageId: string;
  threads: Thread[];
  members: MemberUser[];
  draft: CommentDraft | null;
  activeId: string | null;
  onActivate(thread: Thread): void;
  onDraftDone(): void;
  onClose(): void;
}) {
  const me = useAuth((s) => s.user);
  const [showResolved, setShowResolved] = useState(false);
  const inv = () => [qk.threads(props.pageId)];
  const createThread = useApiMutation((body: object) => api(`/pages/${props.pageId}/threads`, { method: 'POST', body }), inv);
  const reply = useApiMutation((v: { id: string; body: string; mentionIds: string[] }) => api(`/threads/${v.id}/comments`, { method: 'POST', body: { body: v.body, mentionIds: v.mentionIds } }), inv);
  const resolve = useApiMutation((v: { id: string; resolved: boolean }) => api(`/threads/${v.id}/${v.resolved ? 'resolve' : 'reopen'}`, { method: 'POST', body: {} }), inv);
  const edit = useApiMutation((v: { id: string; body: string }) => api(`/comments/${v.id}`, { method: 'PATCH', body: { body: v.body } }), inv);
  const remove = useApiMutation((id: string) => api(`/comments/${id}`, { method: 'DELETE' }), inv);
  const visible = props.threads.filter((t) => showResolved || !t.resolvedAt);

  return (
    <aside className="slide-in no-print flex h-full w-full flex-col border-l border-hairline bg-panel sm:w-80" aria-label="Comments">
      <div className="flex items-center justify-between border-b border-hairline px-4 py-3">
        <h2 className="font-serif text-lg font-semibold">Comments</h2>
        <div className="flex items-center gap-1">
          <label className="flex items-center gap-1.5 text-xs text-text-2">
            <input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} /> Resolved
          </label>
          <button type="button" className="icon-btn" onClick={props.onClose} aria-label="Close comments"><IconX size={18} /></button>
        </div>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        {props.draft && (
          <div className="card border-accent p-3">
            <blockquote className="mb-2 border-l-2 border-warning pl-2 text-xs italic text-text-2">“{props.draft.quote}”</blockquote>
            <MentionInput
              autoFocus
              testId="comment-input"
              members={props.members}
              placeholder="Add a comment… (@ to mention)"
              onSubmit={async (body, mentionIds) => {
                await createThread.mutateAsync({ ...props.draft, body, mentionIds });
                props.onDraftDone();
              }}
            />
            <button type="button" className="mt-1 text-xs text-text-2 hover:text-text" onClick={props.onDraftDone}>Cancel</button>
          </div>
        )}
        {visible.map((t) => (
          <article
            key={t.id}
            data-testid="thread"
            className={clsx('card p-3 transition-colors', t.id === props.activeId && 'border-warning', t.resolvedAt && 'opacity-70')}
            onClick={() => props.onActivate(t)}
          >
            <div className="mb-2 flex items-start justify-between gap-2">
              <blockquote className="line-clamp-2 border-l-2 border-warning pl-2 text-xs italic text-text-2">“{t.quote}”</blockquote>
              <button
                type="button"
                className="icon-btn h-7 w-7 shrink-0"
                aria-label={t.resolvedAt ? 'Reopen thread' : 'Resolve thread'}
                onClick={(e) => (e.stopPropagation(), resolve.mutate({ id: t.id, resolved: !t.resolvedAt }))}
              >
                {t.resolvedAt ? <IconRefresh size={15} /> : <IconCheck size={15} />}
              </button>
            </div>
            <ul className="space-y-3">
              {t.comments.map((c) => (
                <li key={c.id} className="flex gap-2">
                  <Avatar user={c.author} size={22} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span className="text-xs font-semibold">{c.author.name}</span>
                      <span className="text-[11px] text-text-2">{timeAgo(c.createdAt)}{c.editedAt && ' · edited'}</span>
                    </div>
                    {c.deleted ? <p className="text-sm italic text-text-2">Comment deleted</p> : <CommentBody body={c.body} />}
                    {!c.deleted && c.author.id === me?.id && (
                      <div className="mt-0.5 flex gap-3 text-[11px] text-text-2">
                        <button
                          type="button"
                          className="hover:text-text"
                          onClick={(e) => {
                            e.stopPropagation();
                            const body = prompt('Edit comment', c.body);
                            if (body?.trim()) edit.mutate({ id: c.id, body: body.trim() });
                          }}
                        >
                          Edit
                        </button>
                        <button type="button" className="hover:text-danger" onClick={(e) => (e.stopPropagation(), confirm('Delete this comment?') && remove.mutate(c.id))}>
                          Delete
                        </button>
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            {t.id === props.activeId && !t.resolvedAt && (
              <div className="mt-3" onClick={(e) => e.stopPropagation()}>
                <MentionInput members={props.members} placeholder="Reply…" onSubmit={(body, mentionIds) => reply.mutateAsync({ id: t.id, body, mentionIds })} />
              </div>
            )}
            {t.resolvedAt && <p className="mt-2 text-[11px] text-text-2">Resolved by {t.resolvedBy?.name ?? 'someone'}</p>}
          </article>
        ))}
        {!visible.length && !props.draft && (
          <p className="px-2 py-8 text-center text-sm text-text-2">No comments. Select text and choose “Comment”.</p>
        )}
      </div>
    </aside>
  );
}
